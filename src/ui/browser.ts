/** The connected screen: the project and the server side by side, and what is being copied. */

import type { ConflictChoice, Entry, Transfer } from '../types.js';
import { showDialog } from './dialog.js';
import { formatSize, h, icon, iconButton } from './dom.js';
import type { IconName } from './dom.js';
import { RpcError, downloadToDevice } from './host.js';
import type { HostApi, Rpc } from './host.js';
import { Pane, isFolder } from './pane.js';
import { uploadFiles } from './upload.js';

const POLL_MS = 600;

export interface Session { connectionId: string; serverId: string; name: string; path: string }

export interface BrowserOptions {
  root: HTMLElement;
  api: HostApi;
  rpc: Rpc;
  session: Session;
  /** The session changed: another folder is open. */
  remember: (session: Session) => void;
  toast: (message: string) => void;
  /** Signs in again after the connection was lost. */
  reconnect: () => void;
  leave: () => void;
}

/** A transfer in the list: the plugin server's, or an upload this page is doing. */
type Shown = Transfer & { fromDevice?: AbortController };

const isActive = ({ state }: Transfer): boolean => state === 'waiting' || state === 'scanning' || state === 'running';

export function createBrowser({ root, api, rpc, session, remember, toast, reconnect, leave }: BrowserOptions): { element: HTMLElement; destroy: () => void } {
  const { connectionId } = session;
  const project = () => api.context.project?.path ?? '';
  const deviceUploads: Shown[] = [];
  let serverTransfers: Transfer[] = [];
  let pollTimer: ReturnType<typeof setTimeout> | null = null;
  let isDestroyed = false;
  let isLost = false;

  const lose = () => {
    if (isLost || isDestroyed) return;
    isLost = true;
    element.classList.add('sx-lost');
    notice.hidden = false;
  };
  /** Every call that names the connection, noticing when it is gone. */
  const ask: Rpc = async <T>(path: string, input: Record<string, unknown> = {}): Promise<T> => {
    try {
      return await rpc<T>(path, { connectionId, ...input });
    } catch (error) {
      if (error instanceof RpcError && error.code === 'DISCONNECTED') lose();
      throw error;
    }
  };
  const attempt = async (work: () => Promise<unknown>) => {
    try {
      await work();
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error));
    }
  };

  // ── What the panes can do ──

  const askConflict = async (names: string[], place: string): Promise<ConflictChoice | null> => {
    const result = await showDialog(root, {
      title: names.length === 1 ? `${names[0]} is already there` : `${names.length} of these are already there`,
      text: [
        `In ${place}${names.length > 1 ? `: ${names.slice(0, 5).join(', ')}${names.length > 5 ? '…' : ''}` : '.'}`,
        'Folders are merged: Replace overwrites files with the same name, Skip keeps the ones that are there.',
      ],
      actions: [{ id: 'skip', label: 'Skip those' }, { id: 'replace', label: 'Replace', look: 'primary' }],
    });
    return result ? result.action as ConflictChoice : null;
  };

  const copy = (from: Pane, to: Pane, direction: Transfer['direction'], place: string) => (selected: Entry[]) => void attempt(async () => {
    if (!project()) throw new Error('Open a project first');
    const input = {
      root: project(), direction, destination: to.path, sources: selected.map(({ name }) => from.full(name)),
    };
    let answer = await ask<{ conflicts?: string[] }>('transfer/start', input);
    if (answer.conflicts) {
      const conflict = await askConflict(answer.conflicts, place);
      if (!conflict) return;
      answer = await ask('transfer/start', { ...input, conflict });
    }
    from.clearSelection();
    void poll();
  });

  const makeFolder = (pane: () => Pane, side: 'project' | 'server') => async () => {
    const target = pane();
    if (!target.path) return;
    const result = await showDialog(root, {
      title: 'New folder',
      fields: [{ name: 'name', label: 'Name' }],
      actions: [{ id: 'make', label: 'Create', look: 'primary' }],
      submit: async (_action, { name }) => { await ask('mkdir', { side, root: project(), path: target.path, name }); },
    });
    if (result) await target.refresh();
  };

  const rename = async ([entry]: Entry[]) => {
    const result = await showDialog(root, {
      title: `Rename ${entry.name}`,
      fields: [{ name: 'name', label: 'New name', value: entry.name }],
      actions: [{ id: 'rename', label: 'Rename', look: 'primary' }],
      submit: async (_action, { name }) => { if (name !== entry.name) await ask('rename', { path: serverPane.full(entry.name), name }); },
    });
    if (result) await serverPane.refresh();
  };

  const remove = async (selected: Entry[]) => {
    const folders = selected.some(({ kind }) => kind === 'dir');
    await showDialog(root, {
      title: selected.length === 1 ? `Delete ${selected[0].name}?` : `Delete ${selected.length} items?`,
      text: [`From ${session.name}${folders ? ', with everything inside' : ''}. This cannot be undone.`],
      actions: [{ id: 'delete', label: 'Delete', look: 'danger' }],
      submit: async () => { await ask('remove', { paths: selected.map(({ name }) => serverPane.full(name)) }); },
    });
    // Whatever the answer: a delete that failed halfway has still removed something.
    await serverPane.refresh();
  };

  const download = (selected: Entry[]) => void attempt(async () => {
    for (const { name } of selected) await downloadToDevice(ask, connectionId, serverPane.full(name));
    serverPane.clearSelection();
  });

  const upload = (files: File[]) => {
    if (files.length === 0 || !serverPane.path) return;
    const abort = new AbortController();
    const shown: Shown = {
      id: `device-${Math.random().toString(36).slice(2)}`, direction: 'toServer', fromDevice: abort, state: 'running',
      title: files.length === 1 ? files[0].name : `${files[0].name} and ${files.length - 1} more`,
      filesTotal: files.length, filesDone: 0, bytesTotal: files.reduce((sum, { size }) => sum + size, 0), bytesDone: 0,
      skipped: 0, errorCount: 0, errors: [],
    };
    const finished = () => files.slice(0, shown.filesDone + shown.skipped + shown.errorCount).reduce((sum, { size }) => sum + size, 0);
    let choice: ConflictChoice | null = null;
    deviceUploads.push(shown);
    drawTransfers();
    void uploadFiles({
      connectionId, directory: serverPane.path, files, signal: abort.signal,
      onProgress: (_file, sent) => {
        shown.bytesDone = finished() + sent;
        drawTransfers();
      },
      onFileDone: (file, outcome) => {
        if (outcome === 'done') shown.filesDone += 1;
        else if (outcome === 'skipped') shown.skipped += 1;
        else {
          shown.errorCount += 1;
          shown.errors.push({ path: file.name, message: outcome.message });
        }
        drawTransfers();
      },
      // One answer for the rest of them.
      onExists: async (name) => {
        choice ??= await askConflict([name], serverPane.path);
        if (!choice) abort.abort();
        return choice ?? 'skip';
      },
    }).then(() => { shown.state = shown.errorCount > 0 ? 'failed' : 'done'; }, (error: unknown) => {
      shown.state = abort.signal.aborted ? 'cancelled' : 'failed';
      if (!abort.signal.aborted) {
        shown.errorCount += 1;
        shown.errors.push({ path: shown.title, message: error instanceof Error ? error.message : String(error) });
      }
    }).then(() => {
      if (isDestroyed) return;
      drawTransfers();
      if (!isLost) void serverPane.refresh();
    });
  };

  const picker = h('input', {
    type: 'file', multiple: true, hidden: true, onchange: () => {
      upload([...(picker.files ?? [])]);
      picker.value = '';
    },
  });

  const disconnect = async () => {
    if (!isLost && [...serverTransfers, ...deviceUploads].some(isActive)) {
      const result = await showDialog(root, {
        title: 'Files are still being copied',
        text: ['Disconnecting cancels that. What has been copied so far stays.'],
        actions: [{ id: 'leave', label: 'Disconnect', look: 'danger' }],
      });
      if (!result) return;
    }
    void rpc('disconnect', { connectionId }).catch(() => undefined);
    leave();
  };

  // ── Layout ──

  const projectPane: Pane = new Pane({
    title: 'This project',
    load: (path) => ask('list', { side: 'project', root: project(), path }),
    tools: [iconButton('folderPlus', 'New folder in the project', () => void makeFolder(() => projectPane, 'project')())],
    top: project,
    topLabel: () => project().split('/').filter(Boolean).pop() ?? 'Project',
    actions: [{ icon: 'right', label: 'Copy to server', look: 'primary', run: (selected) => copy(projectPane, serverPane, 'toServer', session.name)(selected) }],
  });
  const serverPane: Pane = new Pane({
    title: session.name,
    load: (path) => ask('list', { path }),
    tools: [
      iconButton('upload', 'Upload from this device', () => picker.click()),
      iconButton('folderPlus', 'New folder on the server', () => void makeFolder(() => serverPane, 'server')()),
    ],
    top: () => '/',
    topLabel: () => '/',
    onPath: (path) => remember({ ...session, path }),
    onDrop: upload,
    actions: [
      { icon: 'left', label: 'Copy to project', look: 'primary', run: (selected) => copy(serverPane, projectPane, 'toProject', 'the project')(selected) },
      { icon: 'download', label: 'Download', fits: (selected) => selected.every((entry) => !isFolder(entry)), run: download },
      { icon: 'pencil', label: 'Rename', fits: (selected) => selected.length === 1, run: (selected) => void rename(selected) },
      { icon: 'trash', label: 'Delete', look: 'danger', run: (selected) => void remove(selected) },
    ],
  });

  const panes = h('div', { class: 'sx-panes', 'data-side': 'server' }, projectPane.element, serverPane.element);
  const sides = (['project', 'server'] as const).map((side) => h('button', {
    type: 'button', 'aria-pressed': String(side === 'server'), onclick: () => {
      panes.dataset.side = side;
      sides.forEach((button, index) => button.setAttribute('aria-pressed', String((index === 0) === (side === 'project'))));
    },
  }, side === 'project' ? 'Project' : 'Server'));
  const notice = h('div', { class: 'sx-notice', role: 'alert', hidden: true },
    h('p', {}, `The connection to ${session.name} was closed.`),
    h('button', { type: 'button', class: 'sx-button sx-primary', onclick: reconnect }, 'Reconnect'));
  const transferRows = h('div', {});
  const transferPanel = h('section', { class: 'sx-transfers', 'aria-label': 'Transfers', hidden: true },
    h('header', {}, 'Transfers', h('button', {
      type: 'button', onclick: () => {
        for (let i = deviceUploads.length - 1; i >= 0; i -= 1) if (!isActive(deviceUploads[i])) deviceUploads.splice(i, 1);
        serverTransfers = serverTransfers.filter(isActive);
        drawTransfers();
        void ask('transfers/clear').catch(() => undefined);
      },
    }, 'Clear finished')), transferRows);
  const element = h('div', { class: 'sx-root-inner', style: 'display:contents' },
    h('div', { class: 'sx-top' },
      h('div', { class: 'sx-where' }, h('span', { class: 'sx-dot' }), h('span', {}, session.name)),
      h('div', { class: 'sx-switch', role: 'group', 'aria-label': 'Side' }, ...sides),
      h('button', { type: 'button', class: 'sx-button', onclick: () => void disconnect() }, 'Disconnect')),
    notice, panes, transferPanel, picker);

  // ── Transfers ──

  const rows = new Map<string, { element: HTMLElement; update: (shown: Shown) => void }>();

  const createRow = (first: Shown) => {
    const name: IconName = first.fromDevice ? 'upload' : first.direction === 'toServer' ? 'right' : 'left';
    const state = h('span', { class: 'sx-transfer-state' });
    const fill = h('div', {});
    const bar = h('div', { class: 'sx-bar' }, fill);
    const errors = h('ul', { hidden: true });
    const cancel = iconButton('close', `Cancel ${first.title}`, () => {
      if (first.fromDevice) first.fromDevice.abort();
      else void attempt(() => ask('transfer/cancel', { id: first.id }));
    });
    const row = h('div', { class: 'sx-transfer' },
      h('div', { class: 'sx-transfer-line' }, icon(name), h('span', { class: 'sx-transfer-title', title: first.title }, first.title), state, cancel), bar, errors);
    return {
      element: row,
      update: (shown: Shown) => {
        state.textContent = describe(shown);
        const part = shown.bytesTotal > 0 ? shown.bytesDone / shown.bytesTotal : shown.filesTotal > 0 ? shown.filesDone / shown.filesTotal : 0;
        fill.style.transform = `scaleX(${Math.min(1, part)})`;
        bar.hidden = !isActive(shown);
        cancel.hidden = !isActive(shown);
        row.classList.toggle('sx-bad', shown.state === 'failed');
        errors.hidden = shown.errors.length === 0;
        if (errors.childElementCount !== shown.errors.length) {
          errors.replaceChildren(...shown.errors.map(({ path, message }) => h('li', {}, `${path}: ${message}`)));
        }
      },
    };
  };

  const drawTransfers = () => {
    const all: Shown[] = [...serverTransfers, ...deviceUploads];
    transferPanel.hidden = all.length === 0;
    const ids = new Set(all.map(({ id }) => id));
    for (const [id, row] of rows) {
      if (!ids.has(id)) {
        row.element.remove();
        rows.delete(id);
      }
    }
    for (const shown of all) {
      let row = rows.get(shown.id);
      if (!row) {
        row = createRow(shown);
        rows.set(shown.id, row);
        transferRows.prepend(row.element);
      }
      row.update(shown);
    }
  };

  const poll = async () => {
    if (pollTimer) clearTimeout(pollTimer);
    pollTimer = null;
    try {
      const before = new Set(serverTransfers.filter(isActive).map(({ id }) => id));
      const known = new Set(serverTransfers.map(({ id }) => id));
      serverTransfers = await ask<Transfer[]>('transfers');
      if (isDestroyed) return;
      drawTransfers();
      const ended = serverTransfers.filter((transfer) => !isActive(transfer) && (before.has(transfer.id) || !known.has(transfer.id)));
      if (ended.some(({ direction }) => direction === 'toServer')) void serverPane.refresh();
      if (ended.some(({ direction }) => direction === 'toProject') && project()) void projectPane.refresh();
    } catch {
      if (isLost) {
        serverTransfers = serverTransfers.map((transfer) => (isActive(transfer) ? { ...transfer, state: 'failed' } : transfer));
        drawTransfers();
        return;
      }
    }
    if (!isDestroyed && !pollTimer && serverTransfers.some(isActive)) pollTimer = setTimeout(() => void poll(), POLL_MS);
  };

  // ── Start ──

  const openProject = () => {
    if (project()) void projectPane.open(project());
    else projectPane.say('Open a project to copy files to and from it.');
  };
  let shownProject = project();
  const stopWatching = api.onContextChange(() => {
    if (project() === shownProject) return;
    shownProject = project();
    openProject();
  });
  const onHidden = () => {
    projectPane.redraw();
    serverPane.redraw();
  };
  element.addEventListener('sx-hidden', onHidden);
  openProject();
  void serverPane.open(session.path);
  void poll();

  return {
    element,
    destroy: () => {
      isDestroyed = true;
      if (pollTimer) clearTimeout(pollTimer);
      stopWatching();
      for (const { fromDevice } of deviceUploads) fromDevice?.abort();
    },
  };
}

function describe(shown: Transfer): string {
  const files = shown.filesTotal > 1 ? `${shown.filesDone} of ${shown.filesTotal} files, ` : '';
  const skipped = shown.skipped > 0 ? `, ${shown.skipped} skipped` : '';
  switch (shown.state) {
    case 'waiting': return 'Waiting';
    case 'scanning': return 'Looking through the files…';
    case 'running': return `${files}${formatSize(shown.bytesDone)} of ${formatSize(shown.bytesTotal)}`;
    case 'cancelled': return 'Cancelled';
    case 'failed': return `${shown.errorCount === 1 ? '1 error' : `${shown.errorCount} errors`}, ${shown.filesDone} copied${skipped}`;
    default: return shown.filesDone === 1 && !skipped ? `Done, ${formatSize(shown.bytesDone)}` : `Done, ${shown.filesDone} files${skipped}`;
  }
}
