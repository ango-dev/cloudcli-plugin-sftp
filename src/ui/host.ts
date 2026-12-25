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

const withToken = (path: string): string => {
  const token = authToken();
  return token ? `${path}?token=${encodeURIComponent(token)}` : path;
};

export const uploadSocketUrl = (): string => (
  `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}${withToken('/plugin-ws/sftp')}`
);

/** Above this a download goes to the browser as a link, so that it is not held in memory. */
const MAX_BLOB_BYTES = 50 * 1024 * 1024;

function clickLink(href: string, name: string): void {
  const link = document.createElement('a');
  link.href = href;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
}

/** Saves a server file on the user's device. */
export async function downloadToDevice(rpc: Rpc, connectionId: string, path: string): Promise<void> {
  const { ticket, size, name } = await rpc<{ ticket: string; size: number; name: string }>('download/ticket', { connectionId, path });
  const address = `/api/plugins/sftp/rpc/download/${ticket}`;
  if (size > MAX_BLOB_BYTES) {
    clickLink(withToken(address), name);
    return;
  }
  const response = await fetch(address, { headers: { Authorization: `Bearer ${authToken()}` } });
  if (!response.ok) throw new Error('The download failed');
  const url = URL.createObjectURL(new Blob([await response.blob()], { type: 'application/octet-stream' }));
  clickLink(url, name);
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
