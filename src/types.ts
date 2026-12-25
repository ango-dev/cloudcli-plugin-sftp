/** What the tab and the plugin server say to each other. */

/** A server the user saved. Passwords and passphrases are never part of it. */
export interface SavedServer {
  id: string;
  name: string;
  host: string;
  port: number;
  user: string;
  /** Private key on the CloudCLI machine; empty tries the usual ones in ~/.ssh. */
  identityFile: string;
  /** Folder to open first; empty opens the login folder. */
  startPath: string;
}

/** A `Host` from ~/.ssh/config, offered without saving it. */
export interface ConfigServer extends SavedServer {
  /** Why it cannot be used here, or empty. */
  unsupported: string;
}

export type EntryKind = 'dir' | 'file' | 'link' | 'other';

export interface Entry {
  name: string;
  kind: EntryKind;
  /** For a link: what it points at; `other` when that is gone or unreadable. */
  targetKind?: EntryKind;
  size: number;
  /** Epoch ms. */
  mtime: number;
  /** Permission bits. */
  mode: number;
}

/** Where a connection attempt stands: finished, or waiting for the user. */
export type ConnectStep =
  | { type: 'connected'; connectionId: string; name: string; path: string }
  | { type: 'failed'; message: string }
  | { type: 'hostKey'; host: string; keyType: string; fingerprint: string }
  | { type: 'password'; account: string; retry: boolean }
  | { type: 'passphrase'; key: string; retry: boolean }
  | { type: 'prompts'; title: string; instructions: string; prompts: { prompt: string; echo: boolean }[] };

/** `delete` is a job like the copies: it can take as long, and be cancelled. */
export type TransferDirection = 'toServer' | 'toProject' | 'delete';
export type ConflictChoice = 'replace' | 'skip';

export interface Transfer {
  id: string;
  direction: TransferDirection;
  title: string;
  state: 'waiting' | 'scanning' | 'running' | 'done' | 'failed' | 'cancelled';
  /** For a delete 0: they are counted as they go. */
  filesTotal: number;
  filesDone: number;
  bytesTotal: number;
  bytesDone: number;
  /** Files left alone: already there, or not something that can be copied. */
  skipped: number;
  errorCount: number;
  /** The first few errors. */
  errors: { path: string; message: string }[];
}

/** Every RPC answers one of these with HTTP 200: the host drops the body of any other status. */
export type RpcResult<T> = { ok: true; data: T } | { ok: false; code: string; message: string };

/** Upload from the user's device over the socket: what the tab sends as JSON. */
export type UploadClientMessage =
  | { type: 'start'; connectionId: string; directory: string; name: string; size: number; conflict?: ConflictChoice }
  | { type: 'end' }
  | { type: 'cancel' };
/** …and what the server answers. Binary frames after `ready` are the file. */
export type UploadServerMessage =
  | { type: 'hello' }
  | { type: 'ready' }
  | { type: 'exists' }
  | { type: 'ack'; received: number }
  | { type: 'done' }
  | { type: 'error'; message: string };
