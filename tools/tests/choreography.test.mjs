// node --test tools/tests/choreography.test.mjs
// No game, simulator, native catalogue or local assets.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Engine } from '../../mcp/lang/engine.mjs';
import { GameError } from '../../mcp/bridge.mjs';
import { api, checks, install } from '../../mcp/lang/modules/animation.mjs';

test('the language runs the help example and preflight checks with no game', async () => {
  const engine = new Engine();
  engine.hello = async () => { throw new GameError('Offline fixture'); };
  engine.natives.load = () => false;
  const example = await engine.run(api.find(x => x.name === 'anim.rehearse').example);
  assert.equal(example.ok, true, example.error);
  assert.ok(example.invoked.includes('anim.rehearse'));
  assert.equal(example.calls, 0);
  assert.deepEqual(example.value.batches.map(b => b.cues.length), [2, 2, 2]);
  for (const prefix of ['rehearsal batches', 'preflight rejects', 'cue failure waits']) {
    const r = await engine.run(checks.find(x => x.name.startsWith(prefix)).code);
    assert.equal(r.value, true, r.error);
    assert.equal(r.calls, 0);
  }
});

const verified = value => ({ ok: true, state: 'verified', value });
const timeline = { tracks: [{ name: 'shot', kind: 'camera', pos: [1, 2, 3] }] };
const wave = { at: 0, actor: 'host', dict: 'welcome', clip: 'wave' };
const wait = { at: 0, actor: 'guest', scenario: 'wait', options: { atPosition: true } };

// Exercise the installed language methods. Only I/O and the wall clock are substitutes.
function stage(t) {
  let ms = 0;
  t.mock.method(performance, 'now', () => ms);
  const calls = [], playing = new Map();
  class Ped {
    constructor(handle) { this.handle = handle; }
    async scenario(name, options) {
      calls.push(['scenario', this.handle, name, options]);
      this.active = true;
      return verified({ active: true });
    }
    async stop() { calls.push(['clear', this.handle]); this.active = false; }
    async scenarioState() {
      calls.push(['active', this.handle]);
      return verified({ active: this.active, hasTask: this.active });
    }
  }
  const track = {
    async status() {
      calls.push(['camera']);
      return { state: 'verified', ok: true, playback: 'playing', seconds: ms / 1000, camera: { rendering: true } };
    },
    async stop() {
      calls.push(['end']);
      return { state: 'verified', ok: true, playback: 'stopped', holding: false };
    },
  };
  const globals = {
    anim: {
      async dictionary(dict, action) {
        calls.push([action, dict]);
        // Letting go is answered as the game answers it: there is nothing to read back.
        return action === 'load' ? verified({ loaded: true, waitedMs: 0 }) : { ok: true, state: 'dispatched', value: { loaded: false } };
      },
    },
    timeline: {
      async start(opts) { calls.push(['start', opts.duration]); return track; },
    },
  };
  const stage = {
    actors: { host: new Ped('a'), guest: new Ped('b') }, calls, track, playing,
    async request({ ped, action, dict, clip }) {
      calls.push([action, ped, dict, clip]);
      if (action === 'play') playing.set(ped, [dict, clip]);
      if (action === 'stop') playing.delete(ped);
      const pair = playing.get(ped);
      return verified({ playing: pair?.[0] === dict && pair?.[1] === clip });
    },
    advance(n) { ms += n; },
  };
  const out = install({
    globals, GtaError: Error, Ped, sleep: stage.advance, handleOf: p => p.handle,
    req(op, body) { assert.equal(op, 'anim.play'); return stage.request(body); },
  });
  stage.anim = Object.assign(globals.anim, out.into.anim);
  return stage;
}

test('rehearsal and playback share a sorted sheet for concurrent cast, camera and callback cues', async t => {
  const { anim, actors, calls, playing } = stage(t);
  let ran = 0;
  const scene = { duration: 2, timeline, actors, cues: [
    { at: 1, checkCamera: true }, { ...wave, checkAt: [1, .5] }, { ...wait, checkAt: 1 },
    { at: .25, run: cast => { assert.equal(cast, actors); ran++; } },
  ] };
  const plan = anim.rehearse(scene);
  assert.equal(plan.state, 'planned');
  assert.deepEqual(plan, anim.rehearse({ ...scene, actors: ['host', 'guest'] }));
  assert.deepEqual(plan.dictionaries, ['welcome']);
  assert.deepEqual(plan.batches.map(b => b.at), [0, .25, .5, 1]);
  assert.deepEqual(plan.batches.at(-1).cues.map(c => c.kind), ['checkCamera', 'checkClip', 'checkScenario']);
  assert.equal(ran, 0);
  assert.deepEqual(calls, []);
  const r = await anim.sequence(scene);
  assert.equal(r.state, 'completed', r.reason);
  assert.deepEqual(r.skipped, []);
  assert.equal(ran, 1);
  assert.deepEqual(r.cues.map(({ result, lateMs, ...event }) => event), plan.batches.flatMap(b => b.cues));
  assert.ok(r.cues.every(c => c.lateMs === 0));
  assert.equal(r.cues.find(c => c.kind === 'checkCamera').result.seconds, 1);
  assert.deepEqual(calls.slice(0, 2), [['load', 'welcome'], ['start', 2]]);
  assert.ok(calls.some(([op,,, opts]) => op === 'scenario' && opts.atPosition));
  assert.equal(calls.filter(([op]) => op === 'status').length, 2);
  assert.equal(r.cleanup[0].kind, 'timeline');
  assert.equal(r.cleanup.at(-1).kind, 'dictionary');
  assert.equal(playing.size, 0);
  assert.equal(actors.guest.active, false);
});

test('both entry points reject invalid schedules before any effect, even for aliased actors', async t => {
  const { anim, actors, calls } = stage(t);
  actors.alias = new actors.host.constructor(actors.host.handle);
  const invalid = [
    [{ cues: [wave, { ...wait, actor: 'alias' }] }, /conflict/i],
    [{ cues: [{ ...wait, actor: 'alias', at: .7 }, { ...wave, checkAt: 1 }] }, /replacement/],
    [{ cues: [{ ...wave, checkAt: [.4, .4] }] }, /conflict/i],
    [{ cues: [{ ...wave, checkAt: [.4, 2] }] }, /checkAt/],
    [{ cues: [{ ...wave, checkAt: [] }] }, /checkAt/],
    [{ cues: [{ ...wait, checkAt: [NaN] }] }, /checkAt/],
    [{ cues: [{ ...wait, options: { ped: 'b' } }] }, /override/],
    [{ cues: [{ at: .3, checkCamera: true }] }, /camera/],
    [{ timeline: { ...timeline, sheet: 4 }, cues: [wave] }, /sheet/],
    [{ cues: [{ at: 0, run() {}, checkAt: 1 }] }, /checkAt/],
    [{ cues: [wave, { ...wait, actor: 'missing' }] }, /Unknown ped role/],
  ];
  for (const [spec, message] of invalid) {
    const scene = { actors, duration: 2, ...spec };
    assert.throws(() => anim.rehearse(scene), message);
    await assert.rejects(anim.sequence(scene), message);
  }
  assert.throws(() => anim.rehearse({ actors: ['host', 'host'], duration: 1, cues: [wave] }), /distinct/);
  await assert.rejects(anim.sequence({ actors: ['host'], duration: 1, cues: [wave] }), /map/);
  assert.deepEqual(calls, []);
});

test('an interrupted clip fails at its second check, drains peers and reports skipped tasks', async t => {
  const { anim, actors, playing, calls } = stage(t);
  const scene = { duration: 3, timeline, actors, cues: [
    { ...wave, checkAt: [.5, 1, 2] }, { ...wave, actor: 'guest', checkAt: 1 },
    { at: .75, run: () => { playing.set('a', ['welcome', 'other']); } },
    { at: 1, run: async () => { await Promise.resolve(); calls.push(['peer']); } },
    { at: 2.5, run: () => assert.fail('skipped callback') },
  ] };
  const r = await anim.sequence(scene);
  assert.equal(r.state, 'failed');
  assert.match(r.reason, /Cue 0 at 1s: host stopped playing wave/);
  assert.deepEqual(r.cues.filter(c => c.at === 1).map(c => c.kind), ['checkClip', 'checkClip', 'run']);
  assert.equal(r.cues.find(c => c.at === 1 && c.actor === 'guest').result.value.playing, true);
  assert.deepEqual(r.skipped.map(c => [c.index, c.at, c.kind]), [[0, 2, 'checkClip'], [4, 2.5, 'run']]);
  assert.deepEqual(calls.map(([op]) => op).filter(op => op === 'peer' || op === 'end'), ['peer', 'end']);
  assert.deepEqual(calls.filter(([op]) => op === 'load' || op === 'remove'), [['load', 'welcome'], ['remove', 'welcome']]);
  assert.equal(r.cleanup.filter(c => c.kind === 'clip').length, 2);
});

test('missing scenario activity and an off-screen timeline camera both fail; cleanup continues after errors', async t => {
  const { anim, actors, track, calls } = stage(t);
  track.status = async () => ({ state: 'verified', playback: 'playing', camera: { rendering: false } });
  track.stop = async () => { throw Error('timeline stop unavailable'); };
  actors.guest.scenarioState = async () => verified({ hasTask: true, active: false });
  const r = await anim.sequence({ actors, timeline, duration: 2, cues: [
    wave, { ...wait, checkAt: 1 }, { at: 1, checkCamera: true },
  ] });
  assert.equal(r.state, 'failed');
  assert.match(r.cues[2].error, /active scenario/);
  assert.match(r.cues[3].error, /camera/);
  assert.match(r.cleanup[0].error, /unavailable/);
  assert.match(r.cleanup.find(c => c.label === 'guest').error, /not confirmed/);
  assert.equal(r.cleanup.find(c => c.label === 'host').result.value.playing, false);
  assert.deepEqual(calls.at(-1), ['remove', 'welcome']);
});

test('dictionary load failure lists all skipped cues and only releases acquired requests', async t => {
  const { anim, actors, calls } = stage(t);
  anim.dictionary = async (dict, action) => {
    calls.push([action, dict]);
    return verified({ loaded: dict !== 'absent', ...(dict !== 'resident' && { waitedMs: 0 }) });
  };
  const r = await anim.sequence({ actors, duration: 3, timeline, cues: [
    wave, { ...wave, at: 1, dict: 'resident' }, { ...wave, at: 2, dict: 'absent', checkAt: 2.5 },
  ] });
  assert.equal(r.state, 'failed');
  assert.match(r.reason, /absent/);
  assert.equal(r.cues.length, 0);
  assert.equal(r.skipped.length, 4);
  assert.deepEqual(calls, [['load', 'welcome'], ['load', 'resident'], ['load', 'absent'],
    ['remove', 'welcome'], ['remove', 'absent']]);
});

test('a late check and unconfirmed clip stop retain the raw reply, not a clean completion', async t => {
  const f = stage(t);
  const request = f.request;
  f.request = body => body.action === 'stop' ? verified({ playing: true }) : request(body);
  const r = await f.anim.sequence({ actors: f.actors, duration: 2, cues: [
    { ...wave, checkAt: 1 }, { at: .5, run: () => f.advance(750) },
  ] });
  assert.equal(r.state, 'partial');
  assert.equal(r.cues[2].lateMs, 250);
  assert.equal(r.cleanup[0].result.value.playing, true);
  assert.match(r.cleanup[0].error, /not confirmed/);
});

test('existing numeric cast and scalar checkAt still play; missing evidence is not an interruption', async t => {
  const f = stage(t);
  const scene = { actors: [f.actors.host], duration: 2, cues: [{ ...wave, actor: 0, checkAt: 1 }] };
  const request = f.request;
  f.request = body => body.action === 'status' ? verified({}) : request(body);
  const r = await f.anim.sequence(scene);
  assert.equal(r.state, 'failed');
  assert.match(r.reason, /No playback readback/);
  assert.equal(r.cleanup[0].result.value.playing, false);
  assert.equal(f.playing.size, 0);
});

test('a paused camera is not a playing shot; incomplete timeline release stays partial', async t => {
  const { anim, track } = stage(t);
  const scene = { timeline, duration: 2, cues: [{ at: 1, checkCamera: true }] };
  track.stop = async () => ({ state: 'verified', playback: 'completed', holding: true });
  const held = await anim.sequence(scene);
  assert.equal(held.state, 'partial');
  assert.match(held.cleanup[0].error, /Timeline stop/);
  track.status = async () => ({ state: 'verified', playback: 'paused', camera: { rendering: true } });
  const paused = await anim.sequence(scene);
  assert.equal(paused.state, 'failed');
  assert.match(paused.reason, /camera/);
});

test('a direct negative cue drains its peers, skips the next batch and preserves cleanup failures', async t => {
  const { anim, actors, track, playing, calls } = stage(t);
  track.stop = async () => { calls.push(['end']); throw Error('unconfirmed release'); };
  for (const state of ['contradicted','not_observed','inconclusive','partial','blocked']) {
    calls.length = 0;
    const r = await anim.sequence({ actors, timeline, duration: 2, cues: [
      wave, { at: .25, run: () => ({state}) },
      { at: .25, run: async () => { await Promise.resolve(); calls.push(['peer']); } },
      { at: .5, run: () => calls.push(['later']) },
    ] });
    assert.equal(r.state, 'failed');
    assert.equal(r.cues[1].result.state, state);
    assert.ok(r.reason.includes(state));
    assert.deepEqual(r.skipped.map(c => c.index), [3]);
    assert.match(r.cleanup[0].error, /unconfirmed release/);
    assert.deepEqual(calls.map(c => c[0]), ['load','start','play','peer','end','stop','remove']);
    assert.equal(playing.size, 0);
  }
});

test('opaque callback telemetry does not abort later cues or promote unverified responses', async t => {
  const { anim } = stage(t);
  for (const [result, expected] of [[{history:[{state:'contradicted'}]},'completed'], [undefined,'completed'],
    [{state:'sampled',semanticVerdict:null},'partial']]) {
    const r = await anim.sequence({ duration: 1, cues: [
      {at:0,run:() => result}, {at:.5,run:() => 'reached'},
    ] });
    assert.equal(r.state, expected);
    assert.equal(r.cues[1].result, 'reached');
    assert.deepEqual(r.skipped, []);
  }
});

test('a real missed rollback baseline stops later cues even after a clean undo receipt', async () => {
  const engine = new Engine();
  engine.hello = async () => { throw new GameError('Offline fixture'); };
  engine.natives.load = () => false;
  const r = await engine.run(`
    const poses = [0,2].map((x,i) => ({startMs:i*100,endMs:i*100,
      poses:{lead:{pos:[x,0,0],rotDeg:[0,0,0]}}}));
    const move = continuity.analyse(poses,{sequence:[{role:'lead',metric:'travelM',min:2}]});
    async function replay(restore) {
      let control = 'original';
      const journal = intent.journal('offline comparison');
      journal.add('control', () => { if (restore) control = 'original'; });
      control = 'drifted';
      const p = recovery.assess({move:{use:'continuity.analyse',report:move}},{
        watch:{control:{before:'original',now:control}},journal:{token:journal.token,changes:journal.entries()}
      });
      const undo = await intent.undo(journal.token);
      return recovery.verify(p,{undo,readings:{control}});
    }
    const outcomes = [];
    for (const restore of [false,true]) {
      let later = false;
      const r = await anim.sequence({duration:.6,cues:[{at:0,run:()=>replay(restore)},
        {at:.05,run:()=>{later=true}}]});
      outcomes.push({state:r.state,result:r.cues[0].result.state,decision:r.cues[0].result.decision,
        replay:r.cues[0].result.replay,later,skipped:r.skipped.map(c=>c.index),cleanup:r.cleanup});
    }
    return outcomes;
  `);
  assert.equal(r.ok,true,r.error);
  assert.equal(r.calls,0);
  assert.deepEqual(structuredClone(r.value),[
    {state:'failed',result:'baseline_missed',decision:'stop',replay:true,later:false,skipped:[1],cleanup:[]},
    {state:'partial',result:'baseline_matched',decision:'stop',replay:true,later:true,skipped:[],cleanup:[]},
  ]);
});
