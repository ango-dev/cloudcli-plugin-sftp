/**
 * The plugin's server, started by CloudCLI and reached only through it: RPCs
 * at /api/plugins/sftp/rpc/…, and uploads from the user's device over
 * /plugin-ws/sftp, since the host passes on nothing but JSON in an RPC.
 *
 * It listens on 127.0.0.1, which other programs of this machine can reach too.
 * So a request that names a connection must know its random id, no endpoint
 * lists those ids, and requests made by a web page are refused.
 */

import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';

import { WebSocketServer } from 'ws';
import type { WebSocket } from 'ws';

import { Attempt } from './connection.js';
import type { Connection } from './connection.js';
import { ParallelWriter, readAhead, removeTree, writeFile } from './copy.js';
import { UserError, describeError, errorCode } from './errors.js';
import { LocalFiles, isPlainName, requirePlainName } from './files.js';
import type { FileSystem } from './files.js';
import { deleteServer, findServer, listServers, saveServer } from './servers.js';
import { findConflicts } from './transfers.js';
import type { ConnectStep, UploadClientMessage, UploadServerMessage } from './types.js';

const MAX_BODY_BYTES = 1024 * 1024;
const MAX_ATTEMPTS = 8;
const MAX_CONNECTIONS = 16;
const TICKET_LIFETIME_MS = 2 * 60_000;
/** The tab stops sending when this much is not acknowledged; see src/ui/upload.ts. */
const MAX_UPLOAD_FRAME = 1024 * 1024;

const attempts = new Map<string, Attempt>();
const connections = new Map<string, Connection>();
const tickets = new Map<string, { connectionId: string; path: string; expires: number }>();

type Input = Record<string, unknown>;

function connectionOf(input: Input): Connection {
  const connection = connections.get(String(input.connectionId ?? ''));
  if (!connection) throw new UserError('Not connected any more', 'DISCONNECTED');
  return connection.touch();
}

/** An absolute path on the server, tidied. */
function remotePath(value: unknown): string {
  if (typeof value !== 'string' || !value.startsWith('/') || value.includes('\0')) throw new UserError('That is not a full path');
  return path.posix.normalize(value).replace(/(.)\/$/, '$1');
}

async function sideOf(input: Input): Promise<{ files: FileSystem; target: string }> {
  if (input.side === 'project') {
    const files = await LocalFiles.at(input.root);
    const target = typeof input.path === 'string' && input.path ? input.path : files.rootPath;
    return { files, target };
  }
  return { files: connectionOf(input).files, target: remotePath(input.path) };
}

async function withStep(attempt: Attempt, step: Promise<ConnectStep>): Promise<{ attemptId: string; step: ConnectStep }> {
  return { attemptId: attempt.id, step: await step };
}

const rpcs: Record<string, (input: Input) => Promise<unknown>> = {
  servers: () => listServers(),
  'servers/save': (input) => saveServer(input.server),
  'servers/delete': async (input) => { await deleteServer(input.id); },

  async connect(input) {
    const server = await findServer(input.id);
    if (attempts.size >= MAX_ATTEMPTS || connections.size >= MAX_CONNECTIONS) throw new UserError('Too many connections are open; disconnect one first');
    const attempt: Attempt = new Attempt(server, (connection) => {
      connections.set(connection.id, connection);
      connection.onClosed = () => connections.delete(connection.id);
    }, () => attempts.delete(attempt.id));
    attempts.set(attempt.id, attempt);
    return withStep(attempt, attempt.next());
  },
  async 'connect/answer'(input) {
    const attempt = attempts.get(String(input.attemptId ?? ''));
    if (!attempt) throw new UserError('That sign-in is not open any more; connect again');
    return withStep(attempt, attempt.answer(input));
  },
  async 'connect/cancel'(input) { attempts.get(String(input.attemptId ?? ''))?.cancel(); },
  async disconnect(input) {
    connections.get(String(input.connectionId ?? ''))?.close();
  },

  async list(input) {
    const { files, target } = await sideOf(input);
    return { path: target, entries: await files.list(target) };
  },
  async mkdir(input) {
    const { files, target } = await sideOf(input);
    const place = files.join(target, requirePlainName(input.name));
    if (await files.lookUp(place)) throw new UserError('Something with that name is already there');
    await files.mkdir(place);
  },
  /** Renaming and deleting are for the server only; the project has the Files tab. */
  async rename(input) {
    const { files } = connectionOf(input);
    const from = remotePath(input.path);
    await files.rename(from, files.join(files.parent(from), requirePlainName(input.name)));
  },
  async remove(input) {
    const connection = connectionOf(input);
    const targets = (Array.isArray(input.paths) ? input.paths : []).map(remotePath);
    for (const target of targets) {
      if (target === '/' || target === connection.home || connection.home.startsWith(`${target}/`)) {
        throw new UserError('The home folder and the folders above it are not deleted here');
      }
    }
    for (const target of targets) await removeTree(connection.files, target);
  },

  /** Answers with the names already there when no choice about them was made. */
  async 'transfer/start'(input) {
    const connection = connectionOf(input);
    const project = await LocalFiles.at(input.root);
    const toServer = input.direction === 'toServer';
    const given = (Array.isArray(input.sources) ? input.sources : []).map(String);
    const sources = toServer ? given : given.map(remotePath);
    if (sources.length === 0) throw new UserError('Nothing is selected');
    const [from, to] = toServer ? [project, connection.files] : [connection.files, project];
    const destination = toServer ? remotePath(input.destination) : String(input.destination || project.rootPath);
    if (sources.some((source) => !isPlainName(source.split(/[\\/]/).pop() ?? ''))) throw new UserError('That cannot be copied');
    const conflict = input.conflict === 'replace' || input.conflict === 'skip' ? input.conflict : null;
    if (!conflict) {
      const conflicts = await findConflicts({ to, sources, destination });
      if (conflicts.length > 0) return { conflicts };
    }
    return {
      transfer: connection.transfers.start({
        direction: toServer ? 'toServer' : 'toProject', from, to, sources, destination, conflict: conflict ?? 'skip',
      }),
    };
  },
  async transfers(input) { return connectionOf(input).transfers.list(); },
  async 'transfer/cancel'(input) { connectionOf(input).transfers.cancel(String(input.id)); },
  async 'transfers/clear'(input) { connectionOf(input).transfers.clearFinished(); },

  /** A short-lived link to one file, so that a download needs no connection id in its address. */
  async 'download/ticket'(input) {
    const connection = connectionOf(input);
    const target = remotePath(input.path);
    const info = await connection.files.follow(target);
    if (info?.kind !== 'file') throw new UserError('Only files can be downloaded');
    for (const [id, { expires }] of tickets) if (expires < Date.now()) tickets.delete(id);
    const ticket = crypto.randomBytes(24).toString('base64url');
    tickets.set(ticket, { connectionId: connection.id, path: target, expires: Date.now() + TICKET_LIFETIME_MS });
    return { ticket, size: info.size, name: path.posix.basename(target) };
  },
};

// ── HTTP ──────────────────────────────────────────────────────────────────────

const reply = (response: http.ServerResponse, body: unknown, status = 200): void => {
  response.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  response.end(JSON.stringify(body));
};

async function readInput(request: http.IncomingMessage): Promise<Input> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new UserError('That request is too large');
    chunks.push(chunk);
  }
  const input: unknown = size > 0 ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
  return typeof input === 'object' && input !== null && !Array.isArray(input) ? input as Input : {};
}

async function sendDownload(ticketId: string, response: http.ServerResponse): Promise<void> {
  const ticket = tickets.get(ticketId);
  if (!ticket || ticket.expires < Date.now()) throw new UserError('This download link has expired', 'GONE');
  const connection = connectionOf({ connectionId: ticket.connectionId });
  const abort = new AbortController();
  response.on('close', () => abort.abort());
  connection.streams += 1;
  try {
    const file = await connection.files.open(ticket.path, 'read');
    try {
      const { size } = await file.info();
      const name = encodeURIComponent(path.posix.basename(ticket.path)).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
      response.writeHead(200, {
        // Never shown by the browser, whatever the file claims to be.
        'content-type': 'application/octet-stream',
        'content-disposition': `attachment; filename*=UTF-8''${name}`,
        'content-length': size,
        'x-content-type-options': 'nosniff',
        'cache-control': 'no-store',
      });
      for await (const chunk of readAhead(file, size, abort.signal)) {
        if (!response.write(chunk)) {
          await new Promise<void>((resolve) => {
            const go = () => {
              response.off('drain', go);
              response.off('close', go);
              resolve();
            };
            response.on('drain', go);
            response.on('close', go);
          });
        }
      }
      response.end();
    } finally {
      await file.close().catch(() => undefined);
    }
  } finally {
    connection.streams -= 1;
  }
}

/** The host sends neither header; a page reaching for this port sends the first, or a name of its own as the second. */
const isFromPage = (request: http.IncomingMessage): boolean => (
  request.headers.origin !== undefined || !/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(request.headers.host ?? '')
);

const server = http.createServer((request, response) => {
  void (async () => {
    if (isFromPage(request)) {
      reply(response, { ok: false, code: 'FORBIDDEN', message: 'Forbidden' }, 403);
      return;
    }
    const route = new URL(request.url ?? '/', 'http://localhost').pathname.slice(1);
    const download = /^download\/([\w-]+)$/.exec(route);
    if (request.method === 'GET' && download) {
      await sendDownload(download[1], response);
      return;
    }
    const rpc = Object.hasOwn(rpcs, route) ? rpcs[route] : null;
    if (request.method !== 'POST' || !rpc) {
      reply(response, { ok: false, code: 'NOT_FOUND', message: 'Not found' }, 404);
      return;
    }
    reply(response, { ok: true, data: (await rpc(await readInput(request))) ?? null });
  })().catch((error) => {
    if (response.headersSent) {
      // Cut off, so that the browser reports a failed download, not a short file.
      response.destroy();
      return;
    }
    const code = errorCode(error);
    reply(response, { ok: false, code: typeof code === 'string' ? code : 'ERROR', message: describeError(error) }, code === 'GONE' ? 410 : 200);
  });
});

// ── Uploads from the user's device ────────────────────────────────────────────

/** Frames of one socket, waited for one at a time; null once it has closed. */
function frameReader(socket: WebSocket): () => Promise<Buffer | UploadClientMessage | null> {
  const queue: (Buffer | UploadClientMessage | null)[] = [];
  let wake: (() => void) | null = null;
  const push = (item: Buffer | UploadClientMessage | null) => {
    queue.push(item);
    wake?.();
    wake = null;
  };
  socket.on('message', (data: Buffer, isBinary: boolean) => {
    if (isBinary) {
      push(data);
      return;
    }
    try {
      push(JSON.parse(data.toString()) as UploadClientMessage);
    } catch {
      socket.close();
    }
  });
  socket.on('close', () => push(null));
  socket.on('error', () => push(null));
  return async () => {
    while (queue.length === 0) await new Promise<void>((resolve) => { wake = resolve; });
    // The close stays in the queue, for whoever reads next.
    return queue[0] === null ? null : queue.shift()!;
  };
}

async function receiveUpload(
  start: Extract<UploadClientMessage, { type: 'start' }>,
  read: () => Promise<Buffer | UploadClientMessage | null>,
  say: (message: UploadServerMessage) => void,
): Promise<void> {
  const connection = connectionOf({ connectionId: start.connectionId });
  const { files } = connection;
  const target = files.join(remotePath(start.directory), requirePlainName(start.name));
  if (start.conflict !== 'replace' && await files.lookUp(target)) {
    say({ type: 'exists' });
    return;
  }
  connection.streams += 1;
  try {
    await writeFile(files, target, 0o644, async (file) => {
      let received = 0;
      const writer = new ParallelWriter(file, (bytes) => {
        received += bytes;
        say({ type: 'ack', received });
      });
      say({ type: 'ready' });
      try {
        for (;;) {
          const frame = await read();
          if (frame === null) throw new UserError('The upload was cut off');
          if (Buffer.isBuffer(frame)) {
            await writer.write(frame);
          } else if (frame.type === 'end') {
            break;
          } else {
            throw new UserError('Cancelled');
          }
        }
      } finally {
        await writer.finish();
      }
      if (writer.position !== start.size) throw new UserError('The upload is incomplete');
    });
    say({ type: 'done' });
  } finally {
    connection.streams -= 1;
  }
}

const sockets = new WebSocketServer({
  server, path: '/ws', maxPayload: MAX_UPLOAD_FRAME,
  verifyClient: ({ req }: { req: http.IncomingMessage }) => !isFromPage(req),
});
sockets.on('connection', (socket) => {
  const read = frameReader(socket);
  const say = (message: UploadServerMessage) => {
    if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
  };
  // The host drops what the browser sends before it has reached this server,
  // so the tab waits for this.
  say({ type: 'hello' });
  void (async () => {
    for (;;) {
      const frame = await read();
      if (frame === null) return;
      // Left over from an upload that has already failed.
      if (Buffer.isBuffer(frame) || frame.type !== 'start') continue;
      try {
        await receiveUpload(frame, read, say);
      } catch (error) {
        say({ type: 'error', message: describeError(error) });
      }
    }
  })();
});

// ── Lifetime ──────────────────────────────────────────────────────────────────

setInterval(() => {
  for (const connection of [...connections.values()]) {
    if (connection.isIdle) connection.close();
  }
}, 60_000).unref();

const stop = () => {
  for (const connection of [...connections.values()]) connection.close();
  process.exit(0);
};
process.on('SIGTERM', stop);
process.on('SIGINT', stop);

server.listen(0, '127.0.0.1', () => {
  const address = server.address();
  // The line CloudCLI waits for.
  console.log(JSON.stringify({ ready: true, port: typeof address === 'object' && address ? address.port : 0 }));
});
