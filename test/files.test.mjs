/** Everything after signing in, against a real OpenSSH server. */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import WebSocket from 'ws';

import { hasSshd, startPlugin, startSshd, temporaryFolder, waitFor } from './helpers.mjs';

const skip = hasSshd ? false : 'needs OpenSSH\'s sshd';

/** A plugin connected to a server, with a project folder and a folder on the server. */
async function connected(t) {
  const folder = temporaryFolder(t);
  const [home, project, remote] = ['home', 'project', 'remote'].map((name) => path.join(folder, name));
  for (const place of [home, project, remote]) fs.mkdirSync(place);
  const sshd = await startSshd(t, folder, home);
  const plugin = await startPlugin(t, home);
  const { id } = await plugin.rpc('servers/save', {
    server: { name: 'Test', host: '127.0.0.1', port: sshd.port, user: os.userInfo().username, startPath: remote },
  });
  let { attemptId, step } = await plugin.rpc('connect', { id });
  assert.equal(step.type, 'hostKey');
  ({ step } = await plugin.rpc('connect/answer', { attemptId, accept: true }));
  assert.equal(step.type, 'connected', step.message);
  assert.equal(step.path, remote);
  const { connectionId } = step;
  const rpc = (route, input = {}) => plugin.rpc(route, { connectionId, root: project, ...input });
  const transfer = async (input) => {
    const { transfer: started, conflicts } = await rpc('transfer/start', input);
    if (conflicts) return { conflicts };
    return waitFor(async () => (await rpc('transfers')).find(({ id: other, state }) => (
      other === started.id && !['waiting', 'scanning', 'running'].includes(state)
    )), 'the transfer');
  };
  return { ...plugin, rpc, transfer, connectionId, project, remote, folder, sshd };
}

const write = (file, content, mode) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
  if (mode) fs.chmodSync(file, mode);
};
const read = (...parts) => fs.readFileSync(path.join(...parts));
const leftovers = (folder) => fs.readdirSync(folder, { recursive: true }).filter((name) => String(name).endsWith('.part'));

test('a folder goes to the server and back unchanged', { skip }, async (t) => {
  const { transfer, project, remote, rpc } = await connected(t);
  const big = crypto.randomBytes(5 * 1024 * 1024 + 17);
  write(path.join(project, 'site', 'big.bin'), big);
  write(path.join(project, 'site', 'empty'), '');
  write(path.join(project, 'site', 'bin', 'run.sh'), '#!/bin/sh\n', 0o755);
  write(path.join(project, 'site', 'naïve – file\'s "name".txt'), 'text');
  for (let i = 0; i < 60; i += 1) write(path.join(project, 'site', 'many', `${i}.txt`), String(i));

  const up = await transfer({ direction: 'toServer', sources: [path.join(project, 'site')], destination: remote });
  assert.deepEqual([up.state, up.filesDone, up.filesTotal, up.errors], ['done', 64, 64, []]);
  assert.equal(up.bytesDone, up.bytesTotal);
  assert.ok(read(remote, 'site', 'big.bin').equals(big));
  assert.equal(fs.statSync(path.join(remote, 'site', 'bin', 'run.sh')).mode & 0o777, 0o755);

  fs.renameSync(path.join(project, 'site'), path.join(project, 'original'));
  const down = await transfer({ direction: 'toProject', sources: [path.join(remote, 'site')], destination: project });
  assert.equal(down.state, 'done');
  assert.ok(read(project, 'site', 'big.bin').equals(big));
  assert.equal(String(read(project, 'site', 'many', '59.txt')), '59');
  assert.deepEqual([...leftovers(project), ...leftovers(remote)], []);

  const { entries } = await rpc('list', { path: path.join(remote, 'site') });
  assert.deepEqual(entries.map(({ name, kind }) => [name, kind]).sort(), [
    ['big.bin', 'file'], ['bin', 'dir'], ['empty', 'file'], ['many', 'dir'], ['naïve – file\'s "name".txt', 'file'],
  ]);
});

test('names already there are asked about; replacing keeps the mode, skipping keeps the file', { skip }, async (t) => {
  const { transfer, project, remote } = await connected(t);
  write(path.join(project, 'a.txt'), 'new');
  write(path.join(remote, 'a.txt'), 'old', 0o600);
  const input = { direction: 'toServer', sources: [path.join(project, 'a.txt')], destination: remote };

  assert.deepEqual(await transfer(input), { conflicts: ['a.txt'] });
  assert.equal(String(read(remote, 'a.txt')), 'old');
  assert.equal((await transfer({ ...input, conflict: 'skip' })).skipped, 1);
  assert.equal(String(read(remote, 'a.txt')), 'old');
  assert.equal((await transfer({ ...input, conflict: 'replace' })).state, 'done');
  assert.equal(String(read(remote, 'a.txt')), 'new');
  assert.equal(fs.statSync(path.join(remote, 'a.txt')).mode & 0o777, 0o600);
});

test('replacing a link writes the file it points at', { skip }, async (t) => {
  const { transfer, project, remote } = await connected(t);
  write(path.join(project, 'current'), 'new');
  write(path.join(remote, 'releases', '1'), 'old');
  fs.symlinkSync('releases/1', path.join(remote, 'current'));
  await transfer({ direction: 'toServer', sources: [path.join(project, 'current')], destination: remote, conflict: 'replace' });
  assert.ok(fs.lstatSync(path.join(remote, 'current')).isSymbolicLink());
  assert.equal(String(read(remote, 'releases', '1')), 'new');
});

test('a download never leaves the project, whatever links are in the way', { skip }, async (t) => {
  const { transfer, rpc, project, remote, folder } = await connected(t);
  write(path.join(folder, 'outside', 'secret'), 'secret');
  fs.symlinkSync(path.join(folder, 'outside'), path.join(project, 'way-out'));
  fs.symlinkSync(path.join(folder, 'outside', 'secret'), path.join(project, 'file-out'));
  write(path.join(remote, 'way-out', 'secret'), 'overwritten');
  write(path.join(remote, 'file-out'), 'overwritten');

  const result = await transfer({
    direction: 'toProject', sources: [path.join(remote, 'way-out'), path.join(remote, 'file-out')], destination: project, conflict: 'replace',
  });
  assert.equal(result.state, 'failed');
  assert.match(result.errors[0].message, /outside the project/);
  assert.equal(String(read(folder, 'outside', 'secret')), 'secret');
  await assert.rejects(rpc('list', { side: 'project', path: path.join(project, '..') }), /outside the project/);
  await assert.rejects(rpc('list', { side: 'project', path: path.join(project, 'way-out') }), /outside the project/);
  await assert.rejects(rpc('mkdir', { side: 'project', path: project, name: '../escaped' }), /name cannot be used/);
});

test('links inside a copied folder: files are copied, folders and dead links are skipped', { skip }, async (t) => {
  const { transfer, project, remote } = await connected(t);
  write(path.join(remote, 'tree', 'real.txt'), 'x');
  fs.symlinkSync('real.txt', path.join(remote, 'tree', 'to-file'));
  fs.symlinkSync('.', path.join(remote, 'tree', 'circle'));
  fs.symlinkSync('nowhere', path.join(remote, 'tree', 'dead'));
  const result = await transfer({ direction: 'toProject', sources: [path.join(remote, 'tree')], destination: project });
  assert.deepEqual([result.state, result.filesDone, result.skipped], ['done', 2, 2]);
  assert.deepEqual(fs.readdirSync(path.join(project, 'tree')).sort(), ['real.txt', 'to-file']);
});

test('a cancelled transfer leaves the old file and no temporary one', { skip }, async (t) => {
  const { rpc, project, remote } = await connected(t);
  fs.writeFileSync(path.join(project, 'huge'), Buffer.alloc(300 * 1024 * 1024, 1));
  write(path.join(remote, 'huge'), 'old');
  const { transfer } = await rpc('transfer/start', { direction: 'toServer', sources: [path.join(project, 'huge')], destination: remote, conflict: 'replace' });
  await waitFor(async () => (await rpc('transfers'))[0].bytesDone > 0, 'the first bytes');
  await rpc('transfer/cancel', { id: transfer.id });
  await waitFor(async () => (await rpc('transfers'))[0].state === 'cancelled', 'the cancel');
  assert.equal(String(read(remote, 'huge')), 'old');
  assert.deepEqual(leftovers(remote), []);
});

test('rename and delete: never over a file, never through a link, never the home folder', { skip }, async (t) => {
  const { rpc, remote, folder } = await connected(t);
  write(path.join(remote, 'a'), 'a');
  write(path.join(remote, 'b'), 'b');
  await assert.rejects(rpc('rename', { path: path.join(remote, 'a'), name: 'b' }), /already there/);
  await rpc('rename', { path: path.join(remote, 'a'), name: 'c' });
  assert.equal(String(read(remote, 'c')), 'a');

  write(path.join(folder, 'kept', 'file'), 'kept');
  write(path.join(remote, 'gone', 'deep', 'file'), 'x');
  fs.symlinkSync(path.join(folder, 'kept'), path.join(remote, 'gone', 'link'));
  await rpc('remove', { paths: [path.join(remote, 'gone')] });
  assert.equal(fs.existsSync(path.join(remote, 'gone')), false);
  assert.equal(String(read(folder, 'kept', 'file')), 'kept');
  for (const target of ['/', os.userInfo().homedir, `${os.userInfo().homedir}/x/..`]) {
    await assert.rejects(rpc('remove', { paths: [target] }), /home folder/);
  }
});

test('a file downloads to the device through a ticket', { skip }, async (t) => {
  const { rpc, port, remote } = await connected(t);
  const content = crypto.randomBytes(3 * 1024 * 1024);
  write(path.join(remote, 'photo "é".jpg'), content);
  const { ticket } = await rpc('download/ticket', { path: path.join(remote, 'photo "é".jpg') });
  const response = await fetch(`http://127.0.0.1:${port}/download/${ticket}`);
  assert.equal(response.headers.get('content-disposition'), 'attachment; filename*=UTF-8\'\'photo%20%22%C3%A9%22.jpg');
  assert.ok(Buffer.from(await response.arrayBuffer()).equals(content));
  assert.equal((await fetch(`http://127.0.0.1:${port}/download/made-up`)).status, 410);
  await assert.rejects(rpc('download/ticket', { path: remote }), /Only files/);
});

test('an upload from the device: asked about a taken name, complete or not at all', { skip }, async (t) => {
  const { port, remote, connectionId } = await connected(t);
  const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  t.after(() => socket.terminate());
  const messages = [];
  socket.on('message', (data) => messages.push(JSON.parse(String(data))));
  const next = async (...types) => {
    const found = await waitFor(() => messages.find(({ type }) => types.includes(type)), types.join(' or '));
    messages.splice(0, messages.indexOf(found) + 1);
    return found;
  };
  const start = (name, size, conflict) => socket.send(JSON.stringify({ type: 'start', connectionId, directory: remote, name, size, conflict }));
  await next('hello');

  const content = crypto.randomBytes(700 * 1024);
  start('photo.jpg', content.length);
  await next('ready');
  for (let at = 0; at < content.length; at += 256 * 1024) socket.send(content.subarray(at, at + 256 * 1024));
  socket.send(JSON.stringify({ type: 'end' }));
  await next('done');
  assert.ok(read(remote, 'photo.jpg').equals(content));

  start('photo.jpg', 3);
  await next('exists');
  start('photo.jpg', 3, 'replace');
  await next('ready');
  socket.send(Buffer.from('ab'));
  socket.send(JSON.stringify({ type: 'end' }));
  assert.match((await next('error')).message, /incomplete/);
  assert.ok(read(remote, 'photo.jpg').equals(content), 'the old one is untouched');

  start('../escaped', 1);
  assert.match((await next('error')).message, /name cannot be used/);

  start('cut-off', 10);
  await next('ready');
  socket.send(Buffer.from('ab'));
  socket.close();
  await waitFor(() => leftovers(remote).length === 0, 'the clean-up');
  assert.equal(fs.existsSync(path.join(remote, 'cut-off')), false);
});

test('a lost connection is reported as such, and a transfer over it ends', { skip }, async (t) => {
  const { rpc, project, remote, sshd } = await connected(t);
  fs.writeFileSync(path.join(project, 'huge'), Buffer.alloc(300 * 1024 * 1024, 1));
  await rpc('transfer/start', { direction: 'toServer', sources: [path.join(project, 'huge')], destination: remote });
  await waitFor(async () => (await rpc('transfers'))[0].bytesDone > 0, 'the first bytes');
  const { execFileSync } = await import('node:child_process');
  // The sessions are children of the listener; end those, as a server going away would.
  for (const pid of execFileSync('pgrep', ['-P', String(sshd.child.pid)]).toString().trim().split('\n')) process.kill(Number(pid), 'SIGKILL');
  await waitFor(() => rpc('list', { path: remote }).then(() => false, ({ code }) => code === 'DISCONNECTED'), 'the loss');
});

test('requests from a web page, and for connections that are not known, are refused', { skip }, async (t) => {
  const { port, remote, rpc } = await connected(t);
  const body = JSON.stringify({});
  assert.equal((await fetch(`http://127.0.0.1:${port}/servers`, { method: 'POST', body, headers: { origin: 'https://example.com' } })).status, 403);
  await assert.rejects(rpc('list', { connectionId: 'guess', path: remote }), { code: 'DISCONNECTED' });
  await assert.rejects(rpc('__proto__'), /Not found/);
  const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`, { origin: 'https://example.com' });
  await assert.rejects(new Promise((resolve, reject) => { socket.on('open', resolve); socket.on('error', reject); }), /401/);
});
