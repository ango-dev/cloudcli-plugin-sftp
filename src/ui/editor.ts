/**
 * The text editor, built as a file of its own (dist/editor.js) and loaded the
 * first time a file is opened: it is many times the size of the rest.
 */

import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { css } from '@codemirror/lang-css';
import { html } from '@codemirror/lang-html';
import { javascript } from '@codemirror/lang-javascript';
import { json } from '@codemirror/lang-json';
import { markdown } from '@codemirror/lang-markdown';
import { python } from '@codemirror/lang-python';
import { yaml } from '@codemirror/lang-yaml';
import { HighlightStyle, StreamLanguage, bracketMatching, indentOnInput, syntaxHighlighting } from '@codemirror/language';
import { dockerFile } from '@codemirror/legacy-modes/mode/dockerfile';
import { nginx } from '@codemirror/legacy-modes/mode/nginx';
import { properties } from '@codemirror/legacy-modes/mode/properties';
import { shell } from '@codemirror/legacy-modes/mode/shell';
import { toml } from '@codemirror/legacy-modes/mode/toml';
import { highlightSelectionMatches, openSearchPanel, search, searchKeymap } from '@codemirror/search';
import { EditorState, Text } from '@codemirror/state';
import type { Extension } from '@codemirror/state';
import { EditorView, drawSelection, highlightActiveLine, highlightSpecialChars, keymap, lineNumbers } from '@codemirror/view';
import { tags } from '@lezer/highlight';

function languageOf(name: string): Extension {
  const lower = name.toLowerCase();
  if (/^dockerfile|\.dockerfile$/.test(lower)) return StreamLanguage.define(dockerFile);
  if (/^\.env/.test(lower)) return StreamLanguage.define(properties);
  if (/^\.(bash|zsh|profile)/.test(lower)) return StreamLanguage.define(shell);
  switch (lower.split('.').pop()) {
    case 'js': case 'mjs': case 'cjs': case 'jsx': return javascript({ jsx: true });
    case 'ts': case 'mts': case 'cts': return javascript({ typescript: true });
    case 'tsx': return javascript({ jsx: true, typescript: true });
    case 'json': case 'jsonc': return json();
    case 'css': case 'scss': return css();
    case 'html': case 'htm': case 'vue': case 'svg': case 'xml': return html();
    case 'md': case 'markdown': return markdown();
    case 'py': return python();
    case 'yml': case 'yaml': return yaml();
    case 'sh': case 'bash': case 'zsh': return StreamLanguage.define(shell);
    case 'toml': return StreamLanguage.define(toml);
    case 'ini': case 'cfg': case 'service': case 'properties': case 'env': return StreamLanguage.define(properties);
    case 'conf': return StreamLanguage.define(nginx);
    default: return [];
  }
}

const colors = HighlightStyle.define([
  { tag: [tags.keyword, tags.operatorKeyword, tags.modifier, tags.tagName], color: 'var(--sx-primary)' },
  { tag: [tags.string, tags.special(tags.string), tags.regexp], color: 'var(--sx-green)' },
  { tag: [tags.number, tags.bool, tags.null, tags.atom, tags.link, tags.url], color: 'var(--sx-link)' },
  { tag: [tags.propertyName, tags.attributeName, tags.definition(tags.variableName)], color: 'var(--sx-link)' },
  { tag: tags.comment, color: 'var(--sx-muted)', fontStyle: 'italic' },
  { tag: tags.heading, fontWeight: '600' },
  { tag: tags.strong, fontWeight: '600' },
  { tag: tags.emphasis, fontStyle: 'italic' },
]);

export interface Editor { text(): string; find(): void; focus(): void; destroy(): void }

export function createEditor({ parent, name, text, onChange, onSave }: {
  parent: HTMLElement; name: string; text: string; onChange: () => void; onSave: () => void;
}): Editor {
  // Line ends are kept as they are: a file wholly in the Windows style is
  // edited in it, and a stray one in any other file stays where it is.
  const isWindows = text.includes('\r\n') && !/(^|[^\r])\n/.test(text);
  const lineEnd = isWindows ? '\r\n' : '\n';
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: Text.of(text.split(lineEnd)),
      extensions: [
        EditorState.lineSeparator.of(lineEnd),
        lineNumbers(), highlightSpecialChars(), history(), drawSelection(), indentOnInput(), bracketMatching(),
        highlightActiveLine(), highlightSelectionMatches(), search({ top: true }), syntaxHighlighting(colors), languageOf(name),
        EditorView.lineWrapping,
        EditorView.contentAttributes.of({ autocorrect: 'off', autocapitalize: 'off', spellcheck: 'false', 'aria-label': `Contents of ${name}` }),
        keymap.of([
          { key: 'Mod-s', preventDefault: true, run: () => { onSave(); return true; } },
          indentWithTab, ...defaultKeymap, ...historyKeymap, ...searchKeymap,
        ]),
        EditorView.updateListener.of((update) => { if (update.docChanged) onChange(); }),
      ],
    }),
  });
  return {
    text: () => view.state.sliceDoc(),
    find: () => { openSearchPanel(view); },
    focus: () => view.focus(),
    destroy: () => view.destroy(),
  };
}
