// Whose work a call ends: two clients at one game. Without a name trace.stop, hook.unwatch, hook.clear and capture.stop
// touch only what their own client began; what is of the other is refused, with its name, unless force: true; and what a
// client began ends when it leaves.
//   node tools/check/check-owners.mjs trace | hook | capture     (all three without a word; the capture part films the game)
// The trace and hook parts also run in the simulator: tools/tests/whose-work.test.mjs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

const NATIVE = '0x6C660BB25792A0F9';  // GET_ENTITY_COORDS: scripts call it all the time

export async function client(name) {
  const { Bridge } = await import('../../mcp/bridge.mjs');
  const before = process.env.AUTEUR_CLIENT, bridge = new Bridge();
  process.env.AUTEUR_CLIENT = name;
  try { await bridge.connect(); } finally { if (before === undefined) delete process.env.AUTEUR_CLIENT; else process.env.AUTEUR_CLIENT = before; }
  return { name, close: () => bridge.close(),
    ask: (op, params = {}) => bridge.request(op, params).then(r => ({ state: r.state, value: r.value ?? {}, reason: r.reason ?? '' }), e => ({ state: 'error', value: {}, reason: e.message })) };
}
const done = (r, what) => { assert.equal(r.state, 'verified', `${what}: ${JSON.stringify(r).slice(0, 400)}`); return r.value; };
const refused = (r, owner, what) => {
  assert.equal(r.state, 'refused', `${what} was not refused: ${JSON.stringify(r).slice(0, 400)}`);
  assert.ok(r.reason.includes(`"${owner}"`) && r.reason.includes('force: true'), `${what}: ${r.reason}`);
};
const eventually = async (what, f) => { for (let i = 0; i < 40; i++) { if (await f()) return; await sleep(100); } assert.fail(what); };

export async function traceOwners(tag = 'owners' + process.pid) {
  const a = await client(tag + '-a'), b = await client(tag + '-b');
  try {
    done(await a.ask('trace.start', { duration: 60000 }), 'trace.start');
    await a.ask('camera.status');
    refused(await b.ask('trace.stop'), a.name, "trace.stop of another client's trace");
    const s = done(await b.ask('trace.status'), 'trace.status');
    assert.deepEqual([s.active, s.mine], [true, false]);
    const own = done(await a.ask('trace.stop'), 'trace.stop of its own');
    assert.ok(own.events.some(e => e.op === 'camera.status'), 'the trace lost what it had recorded');
    assert.equal(own.count, own.events.length);
    done(await a.ask('trace.start', { duration: 60000 }), 'trace.start again');
    assert.equal((await b.ask('trace.stop', { force: 'yes' })).state, 'error');
    done(await b.ask('trace.stop', { force: true }), 'trace.stop with force');
    assert.equal(done(await a.ask('trace.status'), 'trace.status').active, false);
    const c = await client(tag + '-c');
    try { done(await c.ask('trace.start', { duration: 60000 }), 'trace.start of a third'); } finally { c.close(); }
    await eventually('the trace of a client that left goes on', async () => !(await a.ask('trace.status')).value.active);
    return { refused: 1, forced: 1, leftEnds: true };
  } finally { for (const x of [a, b]) { await x.ask('trace.stop'); x.close(); } }
}

export async function hookOwners({ calls = false, tag = 'owners' + process.pid } = {}) {
  const a = await client(tag + '-a'), b = await client(tag + '-b'), A = tag + '-A', B = tag + '-B', S = tag + '-S';
  const mine = async () => done(await a.ask('hook.list'), 'hook.list').watches.filter(w => w.name.startsWith(tag));
  const running = async () => (await mine()).filter(w => w.running).map(w => w.name).sort();
  const events = async name => done(await a.ask('hook.events', { name, limit: 50 }), 'hook.events').events.map(e => e.seq);
  try {
    done(await a.ask('hook.watch', { name: S, natives: [NATIVE], for_ms: 1000 }), 'hook.watch');
    await eventually('the short watch goes on', async () => !(await running()).includes(S));
    const had = await events(S);
    if (calls) assert.ok(had.length > 0, 'the watch recorded no call');
    done(await a.ask('hook.watch', { name: A, natives: [NATIVE], for_ms: 60000 }), 'hook.watch');
    done(await b.ask('hook.watch', { name: B, natives: [NATIVE], for_ms: 60000 }), 'hook.watch');
    assert.deepEqual(await running(), [A, B]);

    done(await b.ask('hook.clear'), 'hook.clear');
    assert.ok((await mine()).some(w => w.name === S), "hook.clear dropped another client's ended watch");
    assert.deepEqual(await events(S), had, "hook.clear took another client's records");
    refused(await b.ask('hook.clear', { name: S }), a.name, "hook.clear of another client's watch");
    refused(await b.ask('hook.unwatch', { name: A }), a.name, "hook.unwatch of another client's watch");
    refused(await b.ask('hook.watch', { name: A, natives: [NATIVE], for_ms: 1000 }), a.name, "hook.watch under another client's name");
    assert.deepEqual(await running(), [A, B]);
    done(await b.ask('hook.unwatch', { all: true }), 'hook.unwatch all');
    assert.deepEqual(await running(), [A], 'all: true reached past its own client');
    if (calls) await eventually('the watch that was left records nothing more', async () => (await events(A)).length > 0);
    done(await a.ask('hook.clear', { name: S }), 'hook.clear of its own');
    assert.deepEqual(await events(S), []);
    done(await b.ask('hook.unwatch', { name: A, force: true }), 'hook.unwatch with force');
    assert.deepEqual(await running(), []);

    const c = await client(tag + '-c');
    try { done(await c.ask('hook.watch', { name: tag + '-C', natives: [NATIVE], for_ms: 60000 }), 'hook.watch of a third'); assert.deepEqual(await running(), [tag + '-C']); } finally { c.close(); }
    await eventually('the watch of a client that left goes on', async () => !(await running()).length);
    return { recorded: had.length, refused: 3, forced: 1, leftEnds: true };
  } finally { for (const x of [a, b]) { await x.ask('hook.unwatch', { all: true }); x.close(); } }
}

// Each client films with a helper process of its own, so the other client here is another node process.
async function captureOwners() {
  const { run } = await language('owners-film-a');
  const clip = await run(`return await capture.start({ maxSeconds: 60, maxWidth: 640, audio: false })`);
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), '--other', JSON.stringify(clip)], { stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true });
  let out = ''; child.stdout.on('data', d => { out += d; });
  const code = await new Promise(r => child.once('close', r));
  assert.equal(code, 0, 'the other client: ' + out);
  const other = JSON.parse(out.trim().split('\n').pop());
  const took = await run(`return await capture.stop(undefined, {}).then(() => 'taken', e => e.message)`);
  assert.match(took, /names nothing/);
  const film = await run(`return await capture.stop()`);
  assert.equal(film.path, clip.path);
  assert.ok(film.file.videoFrames > 30, JSON.stringify(film.file));
  assert.notEqual(other.path, clip.path);
  return { clip: clip.clip, path: clip.path, frames: film.file.videoFrames, other };
}
async function otherClient(clip) {
  const { run } = await language('owners-film-b');
  const stop = `await capture.stop(input).then(() => 'taken', e => e.message)`, with_ = code => `const input = ${JSON.stringify(clip)}; ${code}`;
  const without = await run(`return await capture.stop().then(() => 'taken', e => e.message)`);
  assert.match(without, /records no clip/);
  const theirs = await run(with_(`return ${stop}`));
  assert.match(theirs, /"owners-film-a"/);
  const own = await run(`return await capture.start({ maxSeconds: 30, maxWidth: 640, audio: false })`);
  assert.equal(own.clip, clip.clip, 'both clips carry the same number, which is the case that went wrong');
  assert.match(await run(with_(`return ${stop}`)), /"owners-film-a"/);
  await sleep(1500);
  const film = await run(`return await capture.stop()`);
  assert.equal(film.path, own.path);
  fs.writeSync(1, JSON.stringify({ path: film.path, number: own.clip, without, theirs }) + '\n');  // at once: the process ends next
}
async function language(name) {
  process.env.AUTEUR_CLIENT = name;  // read by the bridge and by the capture module as they load
  const { LanguageHost } = await import('../../mcp/lang/host.mjs');
  const host = new LanguageHost();
  return { run: async code => { const r = await host.run(code, { timeoutMs: 60000 }); assert.ok(r.ok, r.error); return r.value; } };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  let bad = 0;
  if (process.argv[2] === '--other') await otherClient(JSON.parse(process.argv[3]));
  else for (const [name, f] of Object.entries({ trace: () => traceOwners(), hook: () => hookOwners({ calls: true }), capture: captureOwners })) {
    if (process.argv[2] && process.argv[2] !== name) continue;
    try { console.log('PASS', name, JSON.stringify(await f())); } catch (e) { bad++; console.log('FAIL', name, e.message); }
  }
  process.exit(bad ? 1 : 0);
}
