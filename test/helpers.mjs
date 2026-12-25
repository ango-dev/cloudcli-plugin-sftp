/** Shared by the tests: the plugin server as CloudCLI starts it, and SSH servers to talk to. */

import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import * as esbuild from 'esbuild';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SSHD = ['/usr/sbin/sshd', '/usr/local/sbin/sshd', '/opt/homebrew/sbin/sshd'].find((file) => fs.existsSync(file));
export const hasSshd = Boolean(SSHD);

export const temporaryFolder = (t) => {
  const folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sftp-plugin-')));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  return folder;
};

/** Imports a TypeScript file of the plugin. */
export async function importTs(file) {
  const { outputFiles } = await esbuild.build({
    entryPoints: [path.join(ROOT, file)], bundle: true, format: 'esm', platform: 'node', write: false, external: ['ssh2', 'ws'],
  });
  return import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`);
}

/** dist/server.js with the environment CloudCLI gives a plugin, and a home folder of its own. */
export async function startPlugin(t, home) {
  fs.mkdirSync(path.join(home, '.ssh'), { recursive: true, mode: 0o700 });
  const child = spawn(process.execPath, [path.join(ROOT, 'dist', 'server.js')], {
    cwd: ROOT, env: { PATH: process.env.PATH, HOME: home, NODE_ENV: 'production', PLUGIN_NAME: 'sftp' }, stdio: ['ignore', 'pipe', 'inherit'],
  });
  t.after(() => child.kill('SIGKILL'));
  const line = await new Promise((resolve, reject) => {
    child.stdout.once('data', (data) => resolve(String(data)));
    child.once('exit', (code) => reject(new Error(`the plugin exited with ${code}`)));
  });
  const { port } = JSON.parse(line);
  const rpc = async (route, input = {}) => {
    const response = await fetch(`http://127.0.0.1:${port}/${route}`, { method: 'POST', body: JSON.stringify(input) });
    const result = await response.json();
    if (!result.ok) throw Object.assign(new Error(result.message), { code: result.code });
    return result.data;
  };
  return { port, rpc, child };
}

const freePort = () => new Promise((resolve) => {
  const server = net.createServer().listen(0, '127.0.0.1', () => {
    const { port } = server.address();
    server.close(() => resolve(port));
  });
});

export function makeKey(file, passphrase = '', type = 'ed25519') {
  execFileSync('ssh-keygen', ['-q', '-t', type, '-N', passphrase, '-f', file, '-C', 'test']);
}

/** A real OpenSSH server for this user, taking the key made at `<home>/.ssh/id_ed25519`. */
export async function startSshd(t, folder, home, passphrase = '', extra = []) {
  const port = await freePort();
  const hostKey = path.join(folder, 'host_key');
  makeKey(hostKey);
  fs.mkdirSync(path.join(home, '.ssh'), { recursive: true, mode: 0o700 });
  const clientKey = path.join(home, '.ssh', 'id_ed25519');
  makeKey(clientKey, passphrase);
  const config = path.join(folder, 'sshd_config');
  fs.writeFileSync(config, [
    `Port ${port}`, 'ListenAddress 127.0.0.1', `HostKey ${hostKey}`, `AuthorizedKeysFile ${clientKey}.pub`, 'StrictModes no',
    'PermitRootLogin yes', 'PasswordAuthentication no', 'KbdInteractiveAuthentication no', 'UsePAM no', 'PidFile none',
    'Subsystem sftp internal-sftp', ...extra, '',
  ].join('\n'));
  if (process.getuid?.() === 0) fs.mkdirSync('/run/sshd', { recursive: true });
  const child = spawn(SSHD, ['-D', '-e', '-f', config], { stdio: ['ignore', 'ignore', 'pipe'] });
  t.after(() => child.kill('SIGKILL'));
  await new Promise((resolve, reject) => {
    let log = '';
    child.stderr.on('data', (data) => {
      log += data;
      if (log.includes('Server listening')) resolve();
    });
    child.once('exit', () => reject(new Error(`sshd did not start: ${log}`)));
  });
  return { port, child, hostKey };
}

export async function waitFor(check, what = 'it') {
  const end = Date.now() + 10_000;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw new Error(`${what} did not happen in time`);
    await new Promise((resolve) => { setTimeout(resolve, 20); });
  }
}
