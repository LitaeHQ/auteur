// How long a session without a game waits for one: once in full, then a single look, and always in full after a game answered.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

const PIPE = process.platform === 'win32' ? '\\\\.\\pipe\\auteur-absent-' + randomUUID() : path.join(os.tmpdir(), 'auteur-absent-' + randomUUID() + '.sock');
process.env.AUTEUR_PIPE = PIPE;
delete process.env.AUTEUR_OFFLINE;
const { Bridge } = await import('../../mcp/bridge.mjs');
afterEach(() => { delete process.env.AUTEUR_OFFLINE; });

// How often it looked: what the test is about. The time it took also says how busy the computer is.
let looks = 0;
const connect = net.connect;
net.connect = (...a) => { looks++; return connect(...a); };
const looked = async f => { const n = looks; await f(); return looks - n; };
const timed = async f => { const t = performance.now(); await f(); return performance.now() - t; };
const refused = b => timed(() => assert.rejects(b.connect(), /the game is not running/));

// The least of a game: answers hello on the pipe.
async function game() {
  const socks = new Set();
  const server = net.createServer(s => {
    socks.add(s); s.setEncoding('utf8'); s.on('error', () => {});
    s.on('data', d => { for (const l of d.split('\n').filter(Boolean)) s.write(JSON.stringify({ id: JSON.parse(l).id, ok: true, result: { pid: 1, instance: 'x' } }) + '\n'); });
  });
  await new Promise(r => server.listen(PIPE, r));
  return { stop: () => new Promise(r => { for (const s of socks) s.destroy(); server.close(r); }) };
}

test('the first request waits out a reload; the next ones look once', async () => {
  const b = new Bridge();
  assert.ok(await refused(b) >= 1900, 'a full round first');
  assert.equal(await looked(() => refused(b)), 1, 'then one look');
});

test('AUTEUR_OFFLINE=1 looks once from the start', async () => {
  process.env.AUTEUR_OFFLINE = '1';
  assert.equal(await looked(() => refused(new Bridge())), 1);
});

test('a game that starts later is found, and after it answered a reload is waited out again', async () => {
  const b = new Bridge();
  await refused(b);
  let g = await game();
  await b.connect();
  assert.equal(b.connected(), true);
  await g.stop();
  while (b.connected()) await new Promise(r => setTimeout(r, 10));
  const back = b.connect();
  await new Promise(r => setTimeout(r, 500));
  g = await game();
  await back;
  assert.equal(b.connected(), true, 'the pipe came back during the wait');
  b.sock.destroy();
  await g.stop();
});
