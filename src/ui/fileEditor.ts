/** Opens a text file over the panes, and saves it back. */

import { showDialog } from './dialog.js';
import { h, icon, iconButton } from './dom.js';
import type { Editor } from './editor.js';
import { RpcError, loadAsset } from './host.js';
import type { Rpc } from './host.js';

/** Which file, as the plugin's server is asked for it. */
export interface EditTarget { path: string; side?: 'project'; root?: string }

interface Opened { text: string; hash: string }

/**
 * Unsaved text of this browser tab. CloudCLI takes the plugin off the page
 * whenever another of its tabs is shown, and an iPad reloads pages it has put
 * aside; neither may cost the user what they typed.
 */
interface Draft { serverId: string; target: EditTarget; text: string; hash: string }
const DRAFT_KEY = 'sftp-draft';

export function readDraft(serverId: string): Draft | null {
  try {
    const draft = JSON.parse(sessionStorage.getItem(DRAFT_KEY) ?? 'null') as Draft | null;
    return draft && draft.serverId === serverId && typeof draft.text === 'string' ? draft : null;
  } catch {
    return null;
  }
}

function writeDraft(draft: Draft | null): void {
  try {
    if (draft) sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    else sessionStorage.removeItem(DRAFT_KEY);
  } catch { /* full, or private mode: the text is still in the editor */ }
}

export interface FileEditor { destroy(): void }

export async function openFileEditor({ root, ask, serverId, target, draft, onSaved, onClosed, toast }: {
  root: HTMLElement;
  ask: Rpc;
  serverId: string;
  target: EditTarget;
  draft: Draft | null;
  onSaved: () => void;
  onClosed: () => void;
  toast: (message: string) => void;
}): Promise<FileEditor> {
  const name = target.path.split('/').pop() ?? target.path;
  const [opened, { createEditor }] = await Promise.all([
    draft ? Promise.resolve<Opened>({ text: draft.text, hash: draft.hash }) : ask<Opened>('read', { ...target }),
    loadAsset<typeof import('./editor.js')>('dist/editor.js'),
  ]);

  let { hash } = opened;
  let isDirty = draft !== null;
  let isSaving = false;
  let draftTimer: ReturnType<typeof setTimeout> | undefined;
  const keepDraft = () => {
    clearTimeout(draftTimer);
    writeDraft(isDirty ? { serverId, target, text: editor.text(), hash } : null);
  };

  const state = h('span', { class: 'sx-edit-state', role: 'status' });
  const saveButton = h('button', { type: 'button', class: 'sx-button sx-primary', onclick: () => void save() }, 'Save');
  const show = () => {
    state.textContent = isSaving ? 'Saving…' : isDirty ? 'Not saved' : '';
    saveButton.disabled = isSaving || !isDirty;
  };

  const save = async (overwrite = false): Promise<boolean> => {
    if (isSaving || (!isDirty && !overwrite)) return !isDirty;
    const text = editor.text();
    isSaving = true;
    show();
    try {
      ({ hash } = await ask<{ hash: string }>('write', { ...target, text, hash: overwrite ? null : hash }));
      // Typed while it was being saved: that part is still unsaved.
      isDirty = editor.text() !== text;
      keepDraft();
      onSaved();
      return !isDirty;
    } catch (error) {
      if (error instanceof RpcError && error.code === 'CHANGED') {
        isSaving = false;
        show();
        return await resolveChange();
      }
      toast(`Not saved: ${error instanceof Error ? error.message : String(error)}`);
      return false;
    } finally {
      isSaving = false;
      show();
    }
  };

  /** Someone else, an agent perhaps, wrote the file while it was open here. */
  const resolveChange = async (): Promise<boolean> => {
    const result = await showDialog(root, {
      title: `${name} has changed`,
      text: ['It was changed, moved or deleted by something else since you opened it. Saving puts your version in its place.'],
      actions: [{ id: 'overwrite', label: 'Save mine anyway', look: 'danger' }],
    });
    return result ? save(true) : false;
  };

  const close = async () => {
    if (isDirty) {
      const result = await showDialog(root, {
        title: `Save ${name}?`,
        text: ['You have changes that are not saved.'],
        actions: [{ id: 'discard', label: 'Discard', look: 'danger' }, { id: 'save', label: 'Save', look: 'primary' }],
      });
      if (!result || (result.action === 'save' && !await save())) return;
    }
    isDirty = false;
    keepDraft();
    destroy();
    onClosed();
  };

  const body = h('div', { class: 'sx-edit-body' });
  const element = h('section', { class: 'sx-edit', 'aria-label': `Editing ${name}` },
    h('header', { class: 'sx-top' },
      iconButton('close', 'Close', () => void close()),
      h('div', { class: 'sx-where' }, icon('file'), h('span', { title: target.path }, name)),
      state,
      iconButton('search', 'Find', () => editor.find()),
      saveButton),
    body);
  const editor: Editor = createEditor({
    parent: body, name, text: opened.text,
    onChange: () => {
      isDirty = true;
      show();
      clearTimeout(draftTimer);
      draftTimer = setTimeout(keepDraft, 400);
    },
    onSave: () => void save(),
  });
  const destroy = () => {
    if (isDirty) keepDraft();
    clearTimeout(draftTimer);
    window.removeEventListener('pagehide', keepDraft);
    editor.destroy();
    element.remove();
  };
  window.addEventListener('pagehide', keepDraft);
  root.append(element);
  show();
  if (!matchMedia('(pointer: coarse)').matches) editor.focus();
  if (draft) toast('Your unsaved changes are back');
  return { destroy };
}
