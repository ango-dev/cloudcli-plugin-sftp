#!/usr/bin/env node
/**
 * Bundles the tab (src/index.ts) and the plugin server (src/server.ts) into
 * dist/. CloudCLI runs it as `npm run build` right after installing the plugin.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import * as esbuild from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shared = { bundle: true, format: 'esm', legalComments: 'none', logLevel: 'warning' };

await Promise.all([
  esbuild.build({
    ...shared,
    // The editor is a file of its own, loaded when it is first needed.
    entryPoints: { index: path.join(root, 'src', 'index.ts'), editor: path.join(root, 'src', 'ui', 'editor.ts') },
    outdir: path.join(root, 'dist'),
    platform: 'browser',
    target: ['es2020'],
    minify: true,
  }),
  esbuild.build({
    ...shared,
    entryPoints: [path.join(root, 'src', 'server.ts')],
    outfile: path.join(root, 'dist', 'server.js'),
    platform: 'node',
    target: ['node20'],
    // CommonJS packages with optional native parts: loaded from node_modules.
    external: ['ssh2', 'ws'],
  }),
]);
console.log('[build] done');
