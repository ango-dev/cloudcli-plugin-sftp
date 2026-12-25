/** The copies of one connection: queued one after another, each with its own progress and cancel. */

import crypto from 'node:crypto';

import { copyFile } from './copy.js';
import { UserError, describeError, errorCode } from './errors.js';
import { eachLimit } from './files.js';
import type { FileSystem } from './files.js';
import type { ConflictChoice, Transfer, TransferDirection } from './types.js';

/** Many small files are slow because of the waiting, not the bytes. */
const FILES_AT_ONCE = 4;
const KEPT_ERRORS = 20;
const KEPT_TRANSFERS = 30;

export interface TransferRequest {
  direction: TransferDirection;
  from: FileSystem;
  to: FileSystem;
  sources: string[];
  /** The folder they are copied into. */
  destination: string;
  conflict: ConflictChoice;
}

interface Job { transfer: Transfer; request: TransferRequest; abort: AbortController }

const baseName = (target: string): string => target.split(/[\\/]/).filter(Boolean).pop() ?? target;

/** The names of `sources` that are already in `destination`. */
export async function findConflicts(request: Pick<TransferRequest, 'to' | 'sources' | 'destination'>): Promise<string[]> {
  const taken: string[] = [];
  await eachLimit(request.sources, 8, async (source) => {
    const name = baseName(source);
    if (await request.to.lookUp(request.to.join(request.destination, name))) taken.push(name);
  });
  return taken.sort();
}

export class Transfers {
  private readonly jobs: Job[] = [];
  private isWorking = false;

  list(): Transfer[] { return this.jobs.map(({ transfer }) => transfer); }

  get isBusy(): boolean { return this.jobs.some(({ transfer }) => ['waiting', 'scanning', 'running'].includes(transfer.state)); }

  start(request: TransferRequest): Transfer {
    const first = baseName(request.sources[0]);
    const transfer: Transfer = {
      id: crypto.randomUUID(),
      direction: request.direction,
      title: request.sources.length === 1 ? first : `${first} and ${request.sources.length - 1} more`,
      state: 'waiting',
      filesTotal: 0, filesDone: 0, bytesTotal: 0, bytesDone: 0, skipped: 0, errorCount: 0, errors: [],
    };
    this.jobs.push({ transfer, request, abort: new AbortController() });
    this.clearFinished(KEPT_TRANSFERS);
    void this.work();
    return transfer;
  }

  cancel(id: string): void {
    const job = this.jobs.find(({ transfer }) => transfer.id === id);
    if (!job) return;
    job.abort.abort();
    if (job.transfer.state === 'waiting') job.transfer.state = 'cancelled';
  }

  cancelAll(): void {
    for (const { transfer } of this.jobs) this.cancel(transfer.id);
  }

  /** Forgets finished transfers, oldest first, down to `keep` in all. */
  clearFinished(keep = 0): void {
    for (let i = 0; i < this.jobs.length && this.jobs.length > keep;) {
      if (['done', 'failed', 'cancelled'].includes(this.jobs[i].transfer.state)) this.jobs.splice(i, 1);
      else i += 1;
    }
  }

  private async work(): Promise<void> {
    if (this.isWorking) return;
    this.isWorking = true;
    try {
      for (let job = this.next(); job; job = this.next()) await this.run(job);
    } finally {
      this.isWorking = false;
    }
  }

  private next(): Job | undefined { return this.jobs.find(({ transfer }) => transfer.state === 'waiting'); }

  private async run({ transfer, request, abort }: Job): Promise<void> {
    const { from, to } = request;
    const { signal } = abort;
    const report = (target: string, error: unknown) => {
      transfer.errorCount += 1;
      if (transfer.errors.length < KEPT_ERRORS) transfer.errors.push({ path: target, message: describeError(error, 'It could not be copied') });
    };
    /** Rethrows what ends the whole transfer rather than one file. */
    const endsTransfer = (error: unknown) => {
      if (signal.aborted || errorCode(error) === 'DISCONNECTED') throw error;
    };

    const copies: { source: string; target: string }[] = [];
    const scan = async (source: string, target: string, isChosen: boolean): Promise<void> => {
      signal.throwIfAborted();
      try {
        let info = await from.lookUp(source);
        // A link to a file is copied as that file. One to a folder is followed
        // only when it was picked itself: inside a tree it can lead in circles.
        if (info?.kind === 'link') {
          info = await from.follow(source);
          if (info?.kind === 'dir' && !isChosen) info = null;
        }
        if (!info || (info.kind !== 'dir' && info.kind !== 'file')) {
          transfer.skipped += 1;
          return;
        }
        const there = await to.follow(target);
        if (info.kind === 'file') {
          if (there && request.conflict === 'skip') {
            transfer.skipped += 1;
            return;
          }
          copies.push({ source, target });
          transfer.filesTotal += 1;
          transfer.bytesTotal += info.size;
          return;
        }
        if (there && there.kind !== 'dir') throw new UserError('A file with that name is already there');
        if (!there) await to.mkdir(target);
        const entries = await from.list(source);
        await eachLimit(entries, FILES_AT_ONCE, (entry) => (
          scan(from.join(source, entry.name), to.join(target, entry.name), false)
        ));
      } catch (error) {
        endsTransfer(error);
        report(source, error);
      }
    };

    try {
      transfer.state = 'scanning';
      for (const source of request.sources) await scan(source, to.join(request.destination, baseName(source)), true);
      transfer.state = 'running';
      await eachLimit(copies, FILES_AT_ONCE, async ({ source, target }) => {
        signal.throwIfAborted();
        try {
          await copyFile(from, source, to, target, signal, (bytes) => { transfer.bytesDone += bytes; });
          transfer.filesDone += 1;
        } catch (error) {
          endsTransfer(error);
          report(source, error);
        }
      });
      transfer.state = transfer.errorCount > 0 ? 'failed' : 'done';
    } catch (error) {
      if (signal.aborted) {
        transfer.state = 'cancelled';
        return;
      }
      report(transfer.title, error);
      transfer.state = 'failed';
    }
  }
}
