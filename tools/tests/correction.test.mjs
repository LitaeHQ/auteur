// node --test tools/tests/correction.test.mjs
// No game, pipe or catalogue. Test the real installed intent API; fake only observations and writes.
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { Engine } from '../../mcp/lang/engine.mjs';
import { GameError } from '../../mcp/bridge.mjs';
import { checks, install } from '../../mcp/lang/modules/correct.mjs';

const guard = { keepBest: true, settleMs: 0 };
const api = (globals = {}, E = {}) => install({ globals, GtaError: Error, E }).globals.intent;

test('guarded and existing script checks through the language VM with the bridge disabled', async () => {
  const engine = new Engine();
  engine.hello = async () => { throw new GameError('offline test'); };
  engine.natives.load = () => false;
  const scripts = checks.filter(c => !c.image && !c.changes);
  assert.ok(scripts.some(c => c.code.includes('keepBest')));
  for (const script of scripts) {
    const run = await engine.run(script.code);
    assert.equal(run.calls, 0);
    assert.equal(run.ok, true, run.error?.message);
    assert.equal(run.value, true, script.name);
  }
});

function scene() {
  const panel = { handle: 'panel', pos: [0, 0, 1], heading: 350 };
  const writes = [];
  const native = {
    GET_ENTITY_COORDS: e => [...e.pos],
    GET_ENTITY_HEADING: e => e.heading * (Math.PI / 180),
    SET_ENTITY_COORDS_NO_OFFSET(e, pos) {
      writes.push(pos[0]);
      if (!e.stuck) e.pos = [...pos];
    },
    GET_ENTITY_ROTATION: e => [0, 0, e.heading * (Math.PI / 180)],
    SET_ENTITY_ROTATION(e, rot) { e.heading = rot[2] / (Math.PI / 180); },
    SET_ENTITY_HEADING(e, angle) { e.heading = angle / (Math.PI / 180); },
    batch: calls => calls.map(([name, ...args]) => native[name](...args)),
  };
  return { panel, writes, intent: api({ native }) };
}

test('do not trade away a passing check for two gains; retry from the best scene, then undo once', async () => {
  const { panel, intent, writes } = scene();
  const starts = [];
  const r = await intent.correct([
    { name: 'position', read: intent.reads.pos(panel), want: { near: [10, 0], tol: 0.1 },
      async fix(got, n, { journal }) {
        starts.push(got[0]);
        await journal.entity(panel);
        await journal.entity(panel);
        await intent.place(panel, [n === 1 ? 6 : 10, 0, 1], n === 2 ? 110 : 359);
      } },
    { name: 'distance', read: () => panel.pos[0], want: { min: 9, max: 11 } },
    { name: 'facing camera', read: intent.reads.heading(panel), want: { angle: 0, tol: 10 } },
  ], guard);
  assert.equal(r.state, 'verified', r.wrong);
  assert.deepEqual(starts, [0, 6, 6]);
  assert.deepEqual(r.rounds.map(t => t.accepted), [true, false, true]);
  assert.deepEqual(r.rounds[1].gained, ['position', 'distance']);
  assert.deepEqual(r.rounds[1].lost, ['facing camera']);
  assert.equal(r.rounds[1].rollback.ok, true);
  assert.deepEqual(writes, [6, 10, 6, 10]);
  assert.equal(r.bestAttempt, 3);
  assert.deepEqual(r.changes, ['place of panel']);
  assert.equal((await intent.undo(r.undo)).ok, true);
  assert.deepEqual(writes, [6, 10, 6, 10, 0]);
  assert.equal(panel.heading, 350);
  assert.deepEqual(intent.journals(), []);
});

test('a later numerical regression cannot replace partial progress, even if neither value passed', async () => {
  const E = {}, intent = api({}, E);
  let angle = 300;
  const j = intent.journal('whole scene');
  j.add('camera', () => { angle = 270; });
  const result = await intent.correct([
    { name: 'heading', read: () => angle, want: { angle: 1, tol: 1 },
      fix(got, n) { j.add('camera', () => { angle = got; }); angle = n === 1 ? 355 : 330; } },
    { name: 'missing panel', read: () => false, want: true },
  ], { ...guard, journal: j, maxAttempts: 2 });
  assert.equal(result.state, 'partial');
  assert.equal(result.bestAttempt, 1);
  assert.deepEqual(result.rounds[1].lost, ['heading']);
  assert.equal(angle, 355);
  assert.match(result.wrong, /6° off/);
  assert.match(result.wrong, /no fix/);
  assert.deepEqual(result.changes, ['camera']);
  assert.equal((await api({}, E).undo(result.undo)).ok, true);
  assert.equal(angle, 270);
});

test('a passing picture must survive even when its associated numerical check used to fail', async t => {
  // Synthetic bytes exercise transport and the supplied callback, not a visual classifier.
  let distance = 10;
  const frames = [];
  const intent = api({
    shot({ fresh, save }) {
      assert.equal(fresh, true);
      fs.writeFileSync(save, String(distance));
      t.after(() => fs.unlinkSync(save));
      frames.push(distance);
      return { via: 'helper', saved: save, frame: { clockMs: frames.length } };
    },
  });
  const r = await intent.correct([{
    name: 'framing', read: () => distance, want: { near: 4, tol: 0 },
    look: picture => Number(Buffer.from(picture.data, 'base64')) >= 4 || { ok: false, why: 'cropped' },
    fix(got, n, { journal }) { journal.add('view', () => { distance = got; }); distance = n === 1 ? 3 : 4; },
  }], guard);
  assert.equal(r.ok, true, r.wrong);
  assert.deepEqual(frames, [10, 3, 10, 4]);
  assert.equal(r.rounds[0].before[0].ok, false);
  assert.equal(r.rounds[0].after[0].ok, false);
  assert.deepEqual(r.rounds[0].lost, ['framing']);
  assert.equal(r.rounds[0].rollback.after[0].lookOK, true);
  assert.ok(r.pictures.every(p => !('data' in p)));
  assert.equal((await intent.undo(r.undo)).ok, true);
  assert.equal(distance, 10);
});

test('missing evidence, a stale frame and invalid look verdicts never authorize a fix', async t => {
  let fixes = 0;
  const fix = () => { fixes++; };
  for (const [result, reason] of [[{}, /no image/], [{ window: { minimized: true } }, /minimized/],
    [{ via: 'helper', frame: { clockMs: 1 }, freshNote: 'old' }, /no fresh frame/],
    [{ via: 'powershell' }, /no fresh frame/], [{ via: 'helper' }, /no fresh frame/],
    [{ via: 'helper', frame: { clockMs: 1 } }, /look must give/]]) {
    const intent = api({ shot({ save }) {
      if (Object.keys(result).length) {
        fs.writeFileSync(save, 'frame');
        t.after(() => fs.unlinkSync(save));
      }
      return result;
    } });
    const r = await intent.correct([{ name: 'visible', look: () => ({ guessed: true }), fix }], guard);
    assert.equal(r.ok, false);
    assert.match(r.wrong, reason);
    assert.equal(r.attempts, 0);
  }
  const spatial = api({ spatial: { inShot: () => [] } });
  const r = await spatial.correct([{ name: 'offscreen', read: spatial.reads.inShot(1), want: false, fix }], guard);
  assert.match(r.wrong, /no on-screen verdict/);
  assert.equal(fixes, 0);
});

test('the simulator picture exercises transport, never authorizes a guarded edit', async t => {
  const engine = new Engine();
  engine.hello = async () => ({ simulator: true });
  engine.bridge.connect = async () => {};
  engine.bridge.request = async () => { throw Error('unexpected bridge call'); };
  const run = await engine.run(`
    let edited = false, looked = false;
    const r = await intent.correct([{
      name: "visible", look() { looked = true; return edited; },
      fix(got, n, { journal }) { journal.add("edit", () => { edited = false; }); edited = true; }
    }], { keepBest: true, settleMs: 0 });
    return { edited, looked, r };
  `);
  assert.equal(run.ok, true, run.error?.message);
  const { edited, looked, r } = run.value;
  for (const p of r.pictures) if (p.saved) t.after(() => fs.unlinkSync(p.saved));
  assert.equal(run.images.length, 1);
  assert.equal(r.pictures[0].via, 'simulator');
  assert.match(r.pictures[0].error, /no fresh frame/);
  assert.equal(r.state, 'partial');
  assert.equal(r.attempts, 0);
  assert.equal(looked, false);
  assert.equal(edited, false);
});

test('a fallback midway through a guarded round rejects the edit and rechecks the rollback', async t => {
  for (const rollbackClock of [3, 1]) {
    let frame = 0, x = 0;
    const intent = api({ shot({ save }) {
      fs.writeFileSync(save, 'fixture');
      t.after(() => fs.unlinkSync(save));
      if (++frame === 2) return { via: 'powershell' };
      return { via: 'helper', frame: { clockMs: frame === 1 ? 1 : rollbackClock } };
    } });
    const r = await intent.correct([{
      name: 'mark', look: () => x === 1,
      fix(got, n, { journal }) { journal.add('mark', () => { x = 0; }); x = 1; },
    }], { ...guard, maxAttempts: 1 });
    assert.equal(r.state, 'partial');
    assert.deepEqual(r.rounds[0].missing, ['mark']);
    assert.equal(r.rounds[0].rollback.ok, rollbackClock > 1);
    assert.equal(x, 0);
    assert.equal(frame, 3);
  }
});

test('a failed post-write read rejects the candidate; rollback must re-read every check', async () => {
  let x = 0, reads = 0;
  const intent = api();
  const r = await intent.correct([
    { name: 'target', read: () => x, want: 1, fix(got, _, { journal }) {
      journal.add('x', () => { x = got; });
      x = 1;
    } },
    { name: 'attachment', read() { if (++reads === 2) throw Error('lost frame'); return true; }, want: true },
  ], { ...guard, maxAttempts: 1 });
  assert.equal(reads, 3);
  assert.deepEqual(r.rounds[0].missing, ['attachment']);
  assert.equal(r.rounds[0].rollback.ok, true);
  assert.equal(r.undo, null);
  assert.deepEqual(r.passed, ['attachment']);
  assert.equal(x, 0);
});

test('a restore acknowledgement that did not move the entity stays retryable', async () => {
  const { intent, panel } = scene();
  const r = await intent.correct([{
    name: 'position', read: intent.reads.pos(panel), want: { near: [5, 0, 1] },
    async fix(got, n, { journal }) {
      await journal.entity(panel);
      await intent.place(panel, [-8, 0, 1]);
      panel.stuck = true;
    },
  }], guard);
  assert.equal(r.state, 'partial');
  assert.equal(r.attempts, 1);
  assert.equal(r.bestAttempt, 0);
  assert.equal(r.rounds[0].rollback.ok, false);
  assert.match(r.wrong, /restore not confirmed/);
  assert.match(r.failed[0].got, /-8/);
  assert.equal((await intent.undo(r.undo)).ok, false);
  assert.equal(intent.journals().length, 1);
  panel.stuck = false;
  assert.equal((await intent.undo(r.undo)).ok, true);
  assert.deepEqual(panel.pos, [0, 0, 1]);
});

test('rollback compares raw values, not mutable aliases, rounded text or just pass counts', async () => {
  const intent = api();
  const pos = [0, 1, 2];
  let stuck = true;
  const r = await intent.correct([{
    name: 'offset', read: () => pos, want: { near: [10, 1, 2] },
    fix(got, n, { journal }) {
      journal.add('offset', () => { if (!stuck) pos[0] = 0; });
      got[0] = -0.001;
    },
  }], guard);
  assert.equal(r.attempts, 1);
  assert.equal(r.rounds[0].rollback.ok, false);
  assert.match(r.wrong, /"offset" not restored/);
  stuck = false;
  assert.equal((await intent.undo(r.undo)).ok, true);
  assert.equal(pos[0], 0);
});

test('errors after mutation roll back newest first; negative restore results are not success', async () => {
  const intent = api();
  const order = [];
  let x = 0, y = 0, refused = true;
  const r = await intent.correct([{
    name: 'pose', read: () => [x, y], want: [2, 4],
    fix(got, n, { journal }) {
      journal.add('x', () => { order.push('x'); x = 0; });
      journal.add('y', () => {
        order.push('y');
        if (refused) return { ok: false, reason: 'busy' };
        y = 0;
      });
      x = 2; y = 4;
      throw new Error('dropped reply');
    },
  }], guard);
  assert.equal(r.ok, false);
  assert.equal(r.attempts, 1);
  assert.deepEqual(order, ['y', 'x']);
  assert.match(r.rounds[0].errors[0], /dropped reply/);
  assert.match(r.wrong, /busy/);
  refused = false;
  assert.equal((await intent.undo(r.undo)).ok, true);
  assert.deepEqual([x, y], [0, 0]);
  assert.deepEqual(order, ['y', 'x', 'y']);
});

test('unrecorded edits stop with the actual scene and no invented undo; the opt-in preserves legacy fixes', async () => {
  const intent = api();
  let x = 0;
  const spec = [{ name: 'position', read: () => x, want: 1, fix() { x = 1; } }];
  const guarded = await intent.correct(spec, guard);
  assert.equal(guarded.ok, false);
  assert.deepEqual(guarded.passed, ['position']);
  assert.match(guarded.wrong, /no journal record/);
  assert.equal(guarded.undo, null);
  x = 0;
  assert.equal((await intent.correct(spec, { settleMs: 0 })).ok, true);
});

test('a hanging predicate cannot consume the rollback reserve', { timeout: 300000 }, async () => {
  const intent = api();
  let x = 0;
  const r = await intent.correct([{
    name: 'ready', read: () => x, want: v => v === 1 ? new Promise(() => {}) : false,
    fix(got, n, { journal }) { journal.add('x', () => { x = got; }); x = 1; },
  }], { ...guard, budgetMs: 200, maxAttempts: 1 });
  assert.equal(r.ok, false);
  assert.deepEqual(r.rounds[0].missing, ['ready']);
  assert.equal(r.rounds[0].rollback.ok, true);
  assert.equal(x, 0);
});

test('never race undo against an in-flight timed-out writer', { timeout: 300000 }, async () => {
  const intent = api();
  let x = 0;
  const gate = Promise.withResolvers();
  const r = await intent.correct([{
    name: 'target', read: () => x, want: 1,
    async fix(got, n, { journal }) {
      journal.add('x', () => { x = got; });
      await gate.promise;
      x = 1;
    },
  }], { ...guard, budgetMs: 100 });
  assert.equal(r.ok, false);
  assert.match(r.wrong, /still write/);
  assert.deepEqual(r.changes, ['x']);
  assert.equal((await intent.undo(r.undo)).ok, false);
  gate.resolve();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(x, 1);
  assert.equal((await intent.undo(r.undo)).ok, true);
  assert.equal(x, 0);
});

test('pose verification runs after all undo callbacks and retries only what failed', async () => {
  const { intent, panel } = scene();
  const j = intent.journal();
  j.add('older change', () => { panel.heading = 20; });
  await j.entity(panel);
  await intent.place(panel, [8, 0, 1], 120);
  const first = await intent.undo(j.token);
  assert.equal(first.ok, false);
  assert.deepEqual(first.undone, ['older change']);
  assert.deepEqual(first.checked, []);
  assert.deepEqual(j.entries(), ['place of panel']);
  const retry = await intent.undo(j.token);
  assert.deepEqual(retry.checked, ['place of panel']);
  assert.equal(retry.ok, true);
  assert.equal(panel.heading, 350);
});

test('missing baseline readback does not trigger a write', async () => {
  let fixes = 0;
  for (const v of [undefined, NaN, Infinity]) {
    const r = await api().correct([{ name: 'distance', read: () => v, want: 5, fix: () => { fixes++; } }], guard);
    assert.equal(r.state, 'partial');
    assert.match(r.wrong, /no usable value/);
  }
  assert.equal(fixes, 0);
});
