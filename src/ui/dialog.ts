/** Dialogs over the tab: one form shape for every question. */

import { h } from './dom.js';

export interface Field {
  name: string;
  label: string;
  value?: string;
  type?: 'text' | 'password' | 'number';
  placeholder?: string;
  hint?: string;
  autocomplete?: string;
}

export interface DialogOptions {
  title: string;
  /** Paragraphs. */
  text?: (string | HTMLElement)[];
  fields?: Field[];
  /** Left to right; the last is what Enter does. */
  actions: { id: string; label: string; look?: 'primary' | 'danger' }[];
  /** Runs before the dialog closes; what it throws is shown and keeps it open. */
  submit?: (action: string, values: Record<string, string>) => Promise<void>;
}

export interface DialogResult { action: string; values: Record<string, string> }

const open = new Set<() => void>();

/** Closes every dialog as if cancelled; for when the tab goes away. */
export function closeDialogs(): void {
  for (const close of [...open]) close();
}

/** Resolves with the action chosen, or null when the dialog is dismissed. */
export function showDialog(root: HTMLElement, options: DialogOptions): Promise<DialogResult | null> {
  return new Promise((resolve) => {
    const before = document.activeElement as HTMLElement | null;
    const inputs = (options.fields ?? []).map((field) => h('input', {
      name: field.name, type: field.type ?? 'text', value: field.value ?? '', placeholder: field.placeholder ?? '',
      autocomplete: field.autocomplete ?? 'off', autocapitalize: 'off', spellcheck: false, 'autocorrect': 'off',
      ...(field.type === 'number' ? { inputMode: 'numeric' } : {}),
    }));
    const error = h('p', { class: 'sx-error', role: 'alert', hidden: true });
    const finish = (result: DialogResult | null) => {
      open.delete(dismiss);
      overlay.remove();
      document.removeEventListener('keydown', onKey, true);
      before?.focus?.({ preventScroll: true });
      resolve(result);
    };
    const dismiss = () => finish(null);
    const choose = async (action: string) => {
      const values = Object.fromEntries(inputs.map((input) => [input.name, input.value]));
      if (options.submit) {
        buttons.forEach((button) => { button.disabled = true; });
        try {
          await options.submit(action, values);
        } catch (failure) {
          error.textContent = failure instanceof Error ? failure.message : String(failure);
          error.hidden = false;
          buttons.forEach((button) => { button.disabled = false; });
          return;
        }
      }
      finish({ action, values });
    };
    const main = options.actions[options.actions.length - 1];
    const buttons = options.actions.map(({ id, label, look }) => h('button', {
      type: id === main.id ? 'submit' : 'button',
      class: `sx-button ${look ? `sx-${look}` : ''}`,
      onclick: id === main.id ? undefined : () => void choose(id),
    }, label));
    const titleId = `sx-title-${Math.random().toString(36).slice(2)}`;
    const form = h('form', {
      class: 'sx-dialog', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId,
      onsubmit: (event: Event) => {
        event.preventDefault();
        void choose(main.id);
      },
    },
    h('h2', { id: titleId }, options.title),
    ...(options.text ?? []).map((line) => (typeof line === 'string' ? h('p', {}, line) : line)),
    ...(options.fields ?? []).map((field, index) => h('label', { class: 'sx-field' },
      h('span', {}, field.label), inputs[index], field.hint ? h('small', {}, field.hint) : null)),
    error,
    h('div', { class: 'sx-actions' }, h('button', { type: 'button', class: 'sx-button', onclick: dismiss }, 'Cancel'), ...buttons));
    const overlay = h('div', {
      class: 'sx-overlay',
      onpointerdown: (event: Event) => { if (event.target === overlay && inputs.every((input) => !input.value)) dismiss(); },
    }, form);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        dismiss();
      } else if (event.key === 'Tab') {
        const focusable = [...form.querySelectorAll<HTMLElement>('input, button:not(:disabled)')];
        const edge = event.shiftKey ? focusable[0] : focusable[focusable.length - 1];
        if (document.activeElement === edge || !form.contains(document.activeElement)) {
          event.preventDefault();
          (event.shiftKey ? focusable[focusable.length - 1] : focusable[0])?.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey, true);
    open.add(dismiss);
    root.append(overlay);
    (inputs[0] ?? buttons[buttons.length - 1])?.focus({ preventScroll: true });
    inputs[0]?.select();
  });
}
