/** What CloudCLI hands the tab, and the calls to the plugin's server made through it. */

import type { RpcResult } from '../types.js';

export interface HostContext {
  theme: 'dark' | 'light';
  project: { name: string; path: string } | null;
}

export interface HostApi {
  readonly context: HostContext;
  onContextChange(callback: (context: HostContext) => void): () => void;
  rpc(method: string, path: string, body?: unknown): Promise<unknown>;
}

export class RpcError extends Error {
  constructor(message: string, readonly code: string) {
    super(message);
  }
}

export type Rpc = <T = unknown>(path: string, input?: Record<string, unknown>) => Promise<T>;

export const createRpc = (api: HostApi): Rpc => async <T>(path: string, input: Record<string, unknown> = {}): Promise<T> => {
  let result: RpcResult<T>;
  try {
    result = await api.rpc('POST', path, input) as RpcResult<T>;
  } catch {
    // The host's own failure: it was restarted, or this page is offline.
    throw new RpcError('CloudCLI could not be reached', 'UNREACHABLE');
  }
  if (!result.ok) throw new RpcError(result.message, result.code);
  return result.data;
};

const authToken = (): string => {
  try {
    return localStorage.getItem('auth-token') ?? '';
  } catch {
    return '';
  }
};

/** Another module of the plugin. Fetched, since the host wants its login on every request, which an import cannot carry. */
const assets = new Map<string, Promise<unknown>>();
export function loadAsset<T>(file: string): Promise<T> {
  let loaded = assets.get(file);
  if (!loaded) {
    loaded = (async () => {
      const response = await fetch(`/api/plugins/sftp/assets/${file}`, { headers: { Authorization: `Bearer ${authToken()}` } });
      if (!response.ok) throw new Error('The editor could not be loaded');
      const url = URL.createObjectURL(new Blob([await response.text()], { type: 'application/javascript' }));
      try {
        return await import(/* @vite-ignore */ url) as unknown;
      } finally {
        URL.revokeObjectURL(url);
      }
    })();
    loaded.catch(() => assets.delete(file));
    assets.set(file, loaded);
  }
  return loaded as Promise<T>;
}

export const uploadSocketUrl = (): string => {
  const token = authToken();
  return `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/plugin-ws/sftp${token ? `?token=${encodeURIComponent(token)}` : ''}`;
};

/** Handed to the browser in pieces this large, which it can keep out of the page's memory. */
const PIECE_BYTES = 16 * 1024 * 1024;

export class TooLargeError extends Error {}

/**
 * Fetches a file's contents. It is fetched here rather than opened as a link,
 * which would need CloudCLI's login token in its address and so in the
 * browser's history. `limit` refuses larger files before a byte is read.
 */
export async function fetchFile(
  rpc: Rpc, target: Record<string, unknown>,
  { signal, type = 'application/octet-stream', limit = Infinity, onProgress = () => {} }: {
    signal: AbortSignal; type?: string; limit?: number; onProgress?: (received: number) => void;
  },
): Promise<{ blob: Blob; name: string }> {
  const { ticket, name, size: expected } = await rpc<{ ticket: string; name: string; size: number }>('download/ticket', target);
  if (expected > limit) throw new TooLargeError('It is too large to show here');
  const response = await fetch(`/api/plugins/sftp/rpc/download/${ticket}`, { headers: { Authorization: `Bearer ${authToken()}` }, signal });
  if (!response.ok || !response.body) {
    const failure = await response.json().catch(() => null) as { message?: string } | null;
    throw new Error(failure?.message ?? 'The download failed');
  }
  const pieces: Blob[] = [];
  let chunks: BlobPart[] = [];
  let waiting = 0;
  let received = 0;
  const reader = response.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (value) {
      chunks.push(value as BlobPart);
      waiting += value.length;
      received += value.length;
      onProgress(received);
    }
    if (waiting >= PIECE_BYTES || (done && waiting > 0)) {
      pieces.push(new Blob(chunks, { type }));
      chunks = [];
      waiting = 0;
    }
    if (done) break;
  }
  const size = Number(response.headers.get('content-length'));
  if (size && received !== size) throw new Error('The download was cut off');
  return { blob: new Blob(pieces, { type }), name };
}

/** Hands contents to the browser to save as a file. */
export function saveBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
