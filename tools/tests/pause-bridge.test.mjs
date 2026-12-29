// The client's side of a pause of the game (mcp/bridge.mjs), against a pipe that behaves as the addon does.
import test from 'node:test'; import assert from 'node:assert/strict'; import net from 'node:net';
const name = `\\\\.\\pipe\\auteur-pause-test-${process.pid}`;
process.env.AUTEUR_PIPE = name;
const { Bridge } = await import('../../mcp/bridge.mjs');
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function game(hello = {}) {
  const g = { got: [], sock: null };
  g.server = net.createServer(s => {
    g.sock = s; s.setEncoding('utf8'); s.on('error', () => {}); let buf = '';
    s.on('data', d => { buf += d; for (let i; (i = buf.indexOf('\n')) >= 0;) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); g.got.push(m); if (m.op === 'hello') g.send({ id: m.id, ok: true, result: { protocol: 4, pid: 1, ...hello } }); } });
  });
  g.send = o => g.sock.write(JSON.stringify(o) + '\n');
  g.pause = (paused, why = 'the pause menu') => g.send({ event: 'pause', pause: paused ? { paused, why, forMs: 0 } : { paused, lastedMs: 1 } });
  await new Promise(r => g.server.listen(name, r));
  g.end = b => { b.close(); g.sock?.destroy(); return new Promise(r => g.server.close(r)); };
  return g;
}
test('a request that would time out waits through a pause, is sent once and gets its answer', async t => {
  const g = await game(), b = new Bridge(); t.after(() => g.end(b)); await b.connect();
  // Long enough that the pause is there before the time is over, also on a busy computer; the pause lasts longer than it.
  const r = b.request('until', {}, { timeout: 2000 });
  await sleep(150); g.pause(true); await sleep(2600);
  assert.equal(b.paused.why, 'the pause menu');
  g.pause(false); await sleep(100);
  const asked = g.got.filter(m => m.op === 'until');
  assert.equal(asked.length, 1); assert.equal(g.got.filter(m => m.op === 'cancel').length, 0);
  g.send({ id: asked[0].id, ok: true, result: { fired: 0 } });
  assert.deepEqual(await r, { fired: 0 }); assert.ok(b.pausedMs > 700); assert.equal(b.paused, null);
});
test('control: without a pause the same request does time out, and after one the rest of its time still counts', async t => {
  const g = await game(), b = new Bridge(); t.after(() => g.end(b)); await b.connect();
  let from = Date.now(); await assert.rejects(b.request('until', {}, { timeout: 300 }), /didn't answer/); assert.ok(Date.now() - from < 30000);
  from = Date.now(); const r = assert.rejects(b.request('until', {}, { timeout: 2000 }), /didn't answer/);
  await sleep(100); g.pause(true); await sleep(1500); g.pause(false); await r;
  // Its own two seconds and the pause, and then it does end. (The pause alone, or its time alone, would be less.)
  const took = Date.now() - from; assert.ok(took > 3300 && took < 60000, `took ${took}`);
});
test('a client that connects during a pause knows it, is answered, and its clock starts there', async t => {
  const g = await game({ paused: { paused: true, why: 'a dialog ("Save")', forMs: 60000 } }), b = new Bridge(); t.after(() => g.end(b)); await b.connect();
  assert.equal(b.paused.why, 'a dialog ("Save")');
  const c = b.clock(); await sleep(200); assert.equal(b.clock(), c);
  g.pause(false); await sleep(100); assert.ok(b.pausedMs < 30000);  // not the minute the game stood still before
  await sleep(100); assert.ok(b.clock() > c);
});
