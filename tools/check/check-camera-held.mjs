// What a script is told while another client has the camera: who, and how to go on. Then that it can go on.
//   node tools/check/check-camera-held.mjs          against the running game
//   node tools/check/check-camera-held.mjs --sim    against the simulator
import assert from 'node:assert/strict';

const sim = process.argv.includes('--sim') ? await (await import('../sim/session.mjs')).startSim() : null;
const { client } = await import('./check-owners.mjs');
const { LanguageHost } = await import('../../mcp/lang/host.mjs');
let bad = 0;
const other = await client('camera-holder');
try {
  const took = await other.ask('camera.acquire', { owner: 'a long shot' });
  assert.notEqual(took.state, 'refused', took.reason); assert.notEqual(took.state, 'error', took.reason);
  const host = new LanguageHost();
  const r = await host.run('const a = await cam.acquire(), l = await cam.lookAt(me, { distance: 5 }), s = await cam.status(); return [a, l, s.value.leaseHeld, s.value.heldBy, a.reason]', { timeoutMs: 30000 });
  assert.ok(r.ok, r.error);
  const [a, l, held, by, why] = r.value;
  assert.equal(a.state, 'refused'); assert.equal(l.state, 'refused');
  assert.match(why, /camera-holder/); assert.match(why, /until\(/);
  assert.equal(held, true); assert.match(by, /camera-holder/);
  assert.ok(r.logs.some(x => /camera\.\w+ did nothing/.test(x) && /camera-holder/.test(x)), 'nothing in the log: ' + r.logs.join('\n'));
  console.log('PASS refused:', why);
  // The advice, followed to the letter: it waits, the other lets go, and the camera is this client's.
  const waiting = host.run('await until(async () => !(await cam.status()).value.leaseHeld); const a = await cam.acquire(); await cam.release(); return a.state', { timeoutMs: 30000 });
  setTimeout(() => other.ask('camera.release'), 1000);
  const w = await waiting;
  assert.ok(w.ok, w.error); assert.notEqual(w.value, 'refused');
  console.log('PASS free again:', w.value);
} catch (e) { bad = 1; console.log('FAIL', e.message); } finally { await other.ask('camera.release'); other.close(); await sim?.stop(); }
process.exit(bad);
