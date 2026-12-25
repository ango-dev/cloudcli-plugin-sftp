/** What the tab makes of a file: its preview, its editor settings and how its details are written. */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { ROOT, importTs, startPlugin, temporaryFolder } from './helpers.mjs';

test('a Markdown preview runs nothing the file brings', async () => {
  const { renderMarkdown } = await import(path.join(ROOT, 'dist', 'editor.js'));
  const html = renderMarkdown([
    '# Title', '<img src=x onerror=alert(1)>', '<script>alert(1)</script>', '[a](javascript:alert(1))', '[b](JaVaScRiPt&#58;alert(1))',
    '![c](data:text/html;base64,PHNjcmlwdD4=)', '[d](vbscript:x)', '[e](https://example.com "\\" onclick=alert(1)")',
    '```js"><img/src=x>', 'const a = "<b>";', '```', '```js', 'const c = "<i>";', '```',
  ].join('\n\n'));
  assert.match(html, /<h1>Title<\/h1>/);
  assert.match(html, /<a href="https:\/\/example\.com"[^>]* rel="noopener noreferrer"/);
  // Every tag left is one that Markdown itself makes, with none of the file's attributes on it.
  const tags = [...html.matchAll(/<([a-z0-9]+)([^>]*)>/g)];
  assert.deepEqual([...new Set(tags.map(([, name]) => name))].sort(), ['a', 'code', 'h1', 'p', 'pre', 'span']);
  for (const [, , attributes] of tags) {
    const names = [...attributes.replace(/"[^"]*"/g, '""').matchAll(/([\w-]+)=/g)].map(([, name]) => name);
    assert.ok(names.every((name) => ['href', 'title', 'target', 'rel', 'class'].includes(name)), attributes);
  }
  assert.ok(!/href="\s*(javascript|vbscript|data)/i.test(html));
});

test('sizes, ages and permissions read as in the Files tab', async () => {
  const { formatAge, formatMode, formatSize } = await importTs('src/ui/dom.ts');
  assert.deepEqual([0, 20, 1024, 1536, 1024 * 1024 - 1, 5 * 1024 ** 3].map(formatSize), ['0 B', '20 B', '1 KB', '1.5 KB', '1 MB', '5 GB']);
  assert.equal(formatMode(0o100754), 'rwxr-xr--');
  const minute = 60_000;
  assert.deepEqual([0, 5, 60, 180, 24 * 60, 29 * 24 * 60].map((minutes) => formatAge(Date.now() - minutes * minute)),
    ['just now', '5 min ago', '1 hour ago', '3 hours ago', '1 day ago', '29 days ago']);
});

test('the editor follows the settings of the Files tab\'s', async (t) => {
  const { readEditorPreferences } = await importTs('src/ui/preferences.ts');
  let stored = null;
  let isTouch = false;
  globalThis.localStorage = { getItem: (key) => (key === 'user-preferences' ? stored : null) };
  globalThis.matchMedia = () => ({ matches: isTouch });
  t.after(() => { delete globalThis.localStorage; delete globalThis.matchMedia; });
  const usual = { wordWrap: false, lineNumbers: true, fontSize: 12 };
  for (stored of [null, 'null', 'broken{', '{}', '{"codeEditorSettings":{"fontSize":"huge"}}']) assert.deepEqual(readEditorPreferences(), usual);
  stored = JSON.stringify({ codeEditorSettings: { wordWrap: 'true', lineNumbers: false, fontSize: '14' } });
  assert.deepEqual(readEditorPreferences(), { wordWrap: true, lineNumbers: false, fontSize: 14 });
  isTouch = true;
  assert.equal(readEditorPreferences().fontSize, 16);
});

test('files that are not text say so, and can be fetched from either side', async (t) => {
  const home = temporaryFolder(t);
  const project = path.join(home, 'project');
  fs.mkdirSync(project);
  fs.writeFileSync(path.join(project, 'a.bin'), Buffer.from([1, 0, 2]), { mode: 0o640 });
  fs.chmodSync(path.join(project, 'a.bin'), 0o640);
  fs.writeFileSync(path.join(project, 'big.txt'), 'x'.repeat(2 * 1024 * 1024 + 1));
  fs.writeFileSync(path.join(home, 'outside.txt'), 'no');
  const { rpc: call, port } = await startPlugin(t, home);
  const { connectionId } = await call('connect/host');
  const rpc = (route, input) => call(route, { connectionId, side: 'project', root: project, ...input });
  const { entries } = await rpc('list', { path: project });
  assert.equal(entries.find(({ name }) => name === 'a.bin').mode & 0o777, 0o640);
  const codeOf = (promise) => promise.then(() => null, ({ code }) => code);
  assert.equal(await codeOf(rpc('read', { path: path.join(project, 'a.bin') })), 'BINARY');
  assert.equal(await codeOf(rpc('read', { path: path.join(project, 'big.txt') })), 'TOO_LARGE');
  const { ticket, name, size } = await rpc('download/ticket', { path: path.join(project, 'a.bin') });
  assert.deepEqual([name, size], ['a.bin', 3]);
  const response = await fetch(`http://127.0.0.1:${port}/download/${ticket}`);
  assert.equal(response.headers.get('content-type'), 'application/octet-stream');
  assert.deepEqual([...new Uint8Array(await response.arrayBuffer())], [1, 0, 2]);
  await assert.rejects(rpc('download/ticket', { path: path.join(home, 'outside.txt') }), /outside the project/);
});
