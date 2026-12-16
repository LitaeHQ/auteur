// Exercise the real run wrapper, scene and callback APIs. Only the game replies are scripted.
import test from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { Engine } from '../../mcp/lang/engine.mjs';
import { configure } from '../../mcp/knowledge/scripts_index.mjs';
import { joaatExact } from '../../mcp/lang/method_names.mjs';

const offline = join(tmpdir(), 'auteur-absent-' + randomUUID());
configure({ dir: offline });
const engine = new Engine();
const player = '0xABCDEF1110000000:0x1';
const active = GetPhase => ({ GetPhase, IsRunning: true, IsFinished: false, IsAborted: false });
const ended = { GetPhase: 1, IsRunning: false, IsFinished: true, IsAborted: false };
const ok = value => ({ ok: true, state: 'verified', value });
engine.hello = async () => ({ game_build: 1, mods_dir: offline, player });
engine.bridge.connect = async () => {};

function stage(states, { casts, stop = false, changeGame, failAt } = {}) {
  const calls = [];
  let i = 0, c = 0;
  engine._helloKey = 'fixture';
  engine.bridge.request = async (op, args) => {
    calls.push(op);
    switch (op) {
      case 'animscene.create': return ok({ objectId: 'scene:17' });
      case 'animscene.bind':
        assert.equal(args.ped, player);
        return ok({ readBackMatches: true });
      case 'animscene.start': return ok({ running: true });
      case 'animscene.state':
        if (changeGame === i) engine._helloKey = 'another';
        if (failAt === i) throw Error('state lost');
        if (i >= states.length) throw Error('unexpected state read');
        return ok(states[i++]);
      case 'object.methods': return ok({ methods: [{ hash: '0x' + joaatExact('GetPed').toString(16), argCells: 2, resultCells: 2 }] });
      case 'call': return { cells: (casts?.[c++] ?? player).split(':') };
      case 'animscene.stop': return ok({ aborted: true, running: stop });
      case 'object.release': return ok({ released: true, unpinned: true });
      default: throw Error('unexpected request ' + op);
    }
  };
  return {
    calls,
    async play(options) {
      const r = await engine.run('return await anim.scene.play("rehearsal", { origin: false, roles: { host: me }, ' + options + ' })');
      assert.equal(r.ok, true, r.error);
      assert.ok(r.invoked.includes('anim.scene.play'));
      return r.value;
    },
  };
}

test('phase cues sample the bound actor at each beat and pass the observed phase into callbacks', async () => {
  const { play, calls } = stage([active(0), active(.21), active(.23), active(.62), active(.63), ended]);
  const r = await play('checkCast: true, beats: [{phase:.2}, {phase:.6, run: ({actors, phase}) => [actors.host === me, phase]}]');
  assert.equal(r.state, 'completed', r.reason);
  assert.deepEqual(r.beats.map(b => [b.state, b.observed, b.cast.state]), [
    ['reached', .23, 'verified'], ['reached', .63, 'verified'],
  ]);
  assert.deepEqual([...r.beats[1].result], [true, .63]);
  assert.equal(r.cast.roles[0].actual, player);
  assert.equal(calls.filter(op => op === 'call').length, 2);
  assert.equal(r.released, true);
  assert.equal(calls.at(-1), 'object.release');
});

test('bad beat sheets fail before scene creation', async () => {
  const { calls } = stage([]);
  for (const options of ['beats:[]', 'beats:[,]', 'beats:[{phase:1}]', 'beats:[{phase:NaN}]',
    'beats:[{phase:.2},{phase:.2}]', 'beats:[{phase:.5},{phase:.3}]', 'beats:[{phase:0,run:true}]',
    'beats:[{phase:0}], wait:"start"', 'beats:[{phase:0}], checkCast:true', 'beats:[{phase:0}], timeoutMs:Infinity']) {
    const r = await engine.run('try { await anim.scene.play("rehearsal", {' + options + '}) } catch(e) { return e.message }');
    assert.match(r.value, /beat|timeoutMs/i, options);
  }
  assert.deepEqual(calls, []);
});

test('a later cast swap fails before the callback and drains playback before release', async () => {
  const { play, calls } = stage([active(.2), active(.21), active(.5), active(.52)], {
    casts: [player, '0xABCDEF1110000001:0x1'],
  });
  const r = await play('checkCast:true, beats:[{phase:.2}, {phase:.5,run:()=>42}, {phase:.8}]');
  assert.equal(r.state, 'failed');
  assert.deepEqual(r.beats.map(x => x.state), ['reached', 'failed', 'skipped']);
  assert.ok(!('result' in r.beats[1]));
  assert.equal(r.beats[0].cast.state, 'verified');
  assert.equal(r.cast.state, 'mismatch');
  assert.deepEqual(calls.slice(-2), ['animscene.stop', 'object.release']);
});

test('a late sample, crossing the next beat, or losing time reading the cast never fires a callback', async () => {
  for (const [states, checkCast] of [[[active(.4)], false], [[active(.21), active(.27)], true], [[active(.25)], false]]) {
    const { play } = stage(states);
    const r = await play('checkCast:' + checkCast + ', beats:[{phase:.2,run:()=>42}, {phase:.25}]');
    assert.equal(r.state, 'failed');
    assert.deepEqual(r.beats.map(x => x.state), ['missed', 'skipped']);
    assert.ok(!('result' in r.beats[0]));
    assert.equal(r.released, true);
  }
});

test('missing timing, a rewind, aborted scenes and expired deadlines fail closed', async () => {
  for (const [states, timeout] of [[[active(null)]], [[active(.15), active(.1)]], [[{...active(.2), IsAborted:true}]],
    [[{...active(.2), IsAborted:null}]], [[active(.2)], 0], [[ended]]]) {
    const { play } = stage(states);
    const r = await play('timeoutMs:' + (timeout ?? 5000) + ', beats:[{phase:.2,run:()=>42}]');
    assert.equal(r.state, 'failed');
    assert.ok(!('result' in r.beats[0]));
    assert.equal(r.released, true);
  }
});

test('a reported or thrown cue failure is not caught up later; unknown stop keeps the scene pinned', async () => {
  for (const run of ['()=>false', 'async()=>{throw Error("bad cue")}', '()=>({ok:false})', '()=>({state:"partial"})']) {
    const { play, calls } = stage([active(.2)], { stop: null });
    const r = await play('beats:[{phase:.2,run:' + run + '},{phase:.6}]');
    assert.equal(r.state, 'failed');
    assert.match(r.reason, /Beat 0/);
    assert.deepEqual(r.beats.map(x => x.state), ['failed', 'skipped']);
    assert.equal(calls.at(-1), 'animscene.stop');
    assert.equal(r.sceneObject.objectId, 'scene:17');
    assert.ok(!r.released);
  }
});

test('failed state reads, even without beats, cannot silently release a running scene', async () => {
  for (const failAt of [1, undefined]) {
    const { play, calls } = stage([active(.1), { ...ended, IsRunning: null }], { failAt });
    const r = await play('');
    assert.equal(r.state, 'failed');
    assert.deepEqual(calls.slice(-2), ['animscene.stop', 'object.release']);
  }
  const r = await stage([active(.1), { ...ended, IsAborted: true }]).play('');
  assert.equal(r.state, 'stopped');
});

test('a stale scene id is not reused after a game switch', async () => {
  const { play, calls } = stage([active(.2)], { changeGame: 0 });
  const r = await play('beats:[{phase:.2,run:()=>42}]');
  assert.equal(r.state, 'failed');
  assert.equal(r.released, false);
  assert.match(r.reason, /session changed/);
  assert.ok(!('result' in r.beats[0]));
  assert.equal(calls.at(-1), 'animscene.state');
});

test('a direct contradictory motion report stops a beat before advancing; release depends on confirmed stop', async () => {
  for (const stop of [false,null]) {
    const { play, calls } = stage([active(.2)], { stop });
    const r = await play(`beats:[{phase:.2,run:() => continuity.analyse(
      [0,2,0].map((x,i) => ({startMs:100*i,endMs:100*i,poses:{host:{pos:[x,0,0],rotDeg:[0,0,0]}}})),
      {always:[{role:'host',metric:'travelM',max:.1}]})}, {phase:.6}]`);
    assert.equal(r.state, 'failed');
    assert.match(r.reason, /contradicted/);
    assert.deepEqual(r.beats.map(b => b.state), ['failed','skipped']);
    assert.equal(r.beats[0].result.source, 'provided');
    assert.equal(r.beats[0].result.always[0].value, 2);
    assert.equal(!!r.released, stop === false);
    if (stop === false) assert.deepEqual(calls.slice(-2), ['animscene.stop','object.release']);
    else {
      assert.equal(calls.at(-1), 'animscene.stop');
      assert.equal(r.sceneObject.objectId, 'scene:17');
    }
  }
});

test('phase callbacks treat only direct checks as verdicts', async () => {
  for (const state of ['not_observed','inconclusive','blocked']) {
    const r = await stage([active(.2)]).play('beats:[{phase:.2,run:()=>({state:"'+state+'"})}]');
    assert.equal(r.state, 'failed');
    assert.equal(r.beats[0].result.state, state);
    assert.ok(r.reason.includes(state));
    assert.equal(r.released, true);
  }
  const t = await stage([active(.2),active(.6),ended]).play(
    'beats:[{phase:.2,run:()=>({prior:{state:"contradicted"}})},{phase:.6,run:()=>0}]');
  assert.equal(t.state, 'completed', t.reason);
  assert.equal(t.beats[1].result, 0);
  assert.equal(t.released, true);
});
