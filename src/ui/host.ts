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

/**
 * Saves a server file on the user's device. It is fetched here rather than
 * opened as a link, which would need CloudCLI's login token in its address and
 * so in the browser's download history.
 */
export async function downloadToDevice(
  rpc: Rpc, connectionId: string, path: string, signal: AbortSignal, onProgress: (received: number) => void,
): Promise<void> {
  const { ticket, name } = await rpc<{ ticket: string; name: string }>('download/ticket', { connectionId, path });
  const response = await fetch(`/api/plugins/sftp/rpc/download/${ticket}`, { headers: { Authorization: `Bearer ${authToken()}` }, signal });
  if (!response.ok || !response.body) {
    const failure = await response.json().catch(() => null) as { message?: string } | null;
    throw new Error(failure?.message ?? 'The download failed');
  }
  const type = 'application/octet-stream';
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
  const url = URL.createObjectURL(new Blob(pieces, { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
