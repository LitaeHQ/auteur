// Real language registration, plans, status decoding and survey. All addon answers
// below are synthetic, including the positive non-simulator branch. No game required.
import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Engine } from '../../mcp/lang/engine.mjs';
import { GameError } from '../../mcp/bridge.mjs';

const idle = () => ({ok:true,state:'verified',value:{active:false,exists:false,rendering:false,ownedCamCount:0,leaseHeld:false}});
const capture = () => ({built:true,running:false,clips:[],helper:'PRIVATE',outDir:'PRIVATE'});
const ids = () => ({protocol:4,instance:'PRIVATE',build:123,simulator:false});
function saved() {
  return {
    status:{...ids(),clock:'07:08'},
    survey:{schema:'auteur.survey/1',source:{op:'world.discover',build:123,runtime:'game'},
      me:{kind:'ped',pos:[4,5,6]},coverage:{complete:false}},
    camera:idle(), capture:capture(),
    capabilities:{...ids(),providers:{
      materials:{available:true,ops:['materials.inspect','materials.overrides','materials.set','materials.restore']},
      camera:{available:true,level:'experimental',ops:['camera.status']},
      timeline:{available:true,ops:['timeline.start','timeline.control']},
    }},
  };
}

function harness({simulator=false,offline=false}={}) {
  // The test learner has no disk state. Release only this constructor's save-on-exit listener.
  const previous = new Set(process.listeners('exit'));
  const ops = [], engine = new Engine();
  for (const fn of process.listeners('exit')) if (!previous.has(fn)) process.off('exit',fn);
  const h = {protocol:4,pid:7,instance:'PRIVATE',game_build:123,simulator,player:'0x1:0xA'};
  const data = { h, status:{...h}, camera:idle(), caps:saved().capabilities, blocked:new Set(),
    survey:{ok:true,state:'verified',value:{
      me:{handle:h.player,kind:'ped',exists:true,pos:[0,1,2]},peds:[],vehicles:[],objects:[],
      counts:{found:{peds:0,vehicles:0,objects:0}}, coverage:{complete:false,truncated:true,nearbyListsCapped:false},
      query:{center:[0,1,2],radius:{applied:5},clamped:[]},
    }} };
  data.caps.simulator = simulator;
  engine.bridge.hello = h;
  engine.hello = async () => {
    if (offline) throw Object.assign(new GameError('PRIVATE'),{silent:offline === 'silent'});
    return h;
  };
  engine.natives.load = () => false;
  engine.bridge.connect = async () => {};
  engine.learned = {ran:()=>{},endings:()=>null};
  engine.natives.find = name => ({name,id:name === 'GET_CLOCK_HOURS' ? '0x1' : '0x2',ret:'int',params:null});
  engine.bridge.request = async (op,params,{onSend}) => {
    ops.push(op);
    onSend(null);
    if (op === data.rollover) engine.bridge.hello = {...h,instance:'other'};
    if (data.blocked.has(op)) throw Error('PRIVATE');
    if (op === 'batch') return {results:[{ok:true,result:data.status},{ok:true,result:{cells:[12]}},{ok:true,result:{cells:[7]}}]};
    if (op === 'world.discover') return data.survey;
    if (op === 'camera.status') return data.camera;
    if (op === 'capabilities') return data.caps;
    throw Error('unexpected operation');
  };
  async function run(code) {
    const r = await engine.run(code);
    assert.equal(r.ok,true,r.error);
    assert.equal(r.value.executed,false);
    assert.doesNotMatch(JSON.stringify(r.value),/PRIVATE/);
    assert.ok(JSON.stringify(r.value,null,2).length < 13000);
    return r.value;
  }
  async function check(input,opts) {
    return run('return await game.readiness(' + (input === undefined ? 'undefined' : JSON.stringify(input)) + ',' + JSON.stringify(opts) + ')');
  }
  return {engine,data,ops,check,run};
}
const codes = r => r.issues.map(i => i.code);
const samples = r => Object.fromEntries(r.evidence.standalone.checks.map(x => [x.name,x.sample]));
const held = () => ({ok:true,state:'verified',value:{active:true,exists:true,rendering:true,ownedCamCount:1,
  leaseHeld:true,leaseOwner:'PRIVATE',camId:7,pos:[0,1,2],rot:[0,0,90],fov:43}});
const combo = ['materials.palette','cam.orbit'];

test('a current answer and valid pose establish only a readable player in the same game', async () => {
  const {check,ops} = harness();
  const r = await check();
  assert.equal(r.phase,'player-readable');
  assert.equal(r.state,'observed');
  assert.equal(r.liveWorldObserved,true);
  assert.equal(r.evidence.world.sampleComplete,false);
  assert.equal(r.evidence.status.clock,'12:07');
  assert.deepEqual(ops,['batch','world.discover']);
  assert.match(r.limits,/No proof of offline Story Mode/);
  assert.equal(r.plan,null);
});

test('silent or absent process endpoint: no invented crash, game load, or additional game reads', async () => {
  for (const offline of [true,'silent']) {
    const {check,ops} = harness({offline});
    const r = await check('world.survey');
    assert.equal(r.source,'unavailable');
    assert.equal(r.state,'blocked');
    assert.equal(r.phase,offline === true ? 'unreachable' : 'silent');
    assert.equal(r.liveWorldObserved,false);
    assert.match(r.next,/Process state is unknown/);
    assert.deepEqual(ops,[]);
  }
});

test('the simulator never proves live support and cannot supply actual footage', async () => {
  const {ops,check} = harness({simulator:true});
  const r = await check('world.survey');
  assert.equal(r.source,'simulator');
  assert.equal(r.phase,'player-readable');
  assert.equal(r.state,'rehearsal');
  assert.match(r.next,/^Simulator only; no live game was checked/);
  assert.equal(r.liveWorldObserved,false);
  assert.deepEqual(ops,['batch','world.discover']);
  const c = await check('capture.observe');
  assert.equal(c.state,'blocked');
  assert.ok(codes(c).includes('no-window'));
  assert.match(c.next,/^Simulator only;.*cannot supply a game window/);
  assert.ok(ops.every(o => o === 'batch' || o === 'world.discover'));
});

test('status failures, old protocol, missing player and mismatched identity do not promote partial observations', async () => {
  for (const [change,reason,reads] of [
    [d => d.blocked.add('batch'),'status-unconfirmed',1],
    [d => d.status.instance = 'other','identity-unconfirmed',1],
    [d => delete d.h.simulator,'identity-unconfirmed',1],
    [d => d.h.protocol = d.status.protocol = 3,'protocol',1],
    [d => d.blocked.add('world.discover'),'player-unconfirmed',2],
    [d => delete d.survey.value.me.pos,'player-unconfirmed',2],
    [d => d.survey.value.me.isPlayer = false,'player-unconfirmed',2],
    [d => d.rollover = 'world.discover','session-lost',2],
  ]) {
    const {check,ops,data} = harness();
    change(data);
    const r = await check();
    assert.ok(codes(r).includes(reason),JSON.stringify(r));
    assert.equal(ops.length,reads);
    assert.equal(r.liveWorldObserved,false);
    assert.ok(!r.evidence.world);
    assert.ok(['partial','blocked'].includes(r.state));
  }
});

test('busy camera and unavailable providers surface separately. Nothing is acquired or released', async () => {
  const {check,ops,data} = harness();
  data.camera.value.leaseHeld = true;
  data.caps.providers.camera.available = false;
  data.caps.providers.camera.reason = 'PRIVATE';
  const r = await check('cam.inspect');
  assert.equal(r.liveWorldObserved,true);
  assert.equal(r.state,'blocked');
  assert.ok(codes(r).includes('camera-busy'));
  assert.ok(codes(r).includes('provider-unavailable'));
  assert.deepEqual(r.evidence.providers.unavailable,['camera.status']);
  assert.ok(r.evidence.providers.unknown.includes('camera.acquire'));
  assert.deepEqual(ops,['batch','world.discover','capabilities','camera.status']);
  assert.equal(r.evidence.camera,'busy');
});

test('incomplete camera, stale or conflicting advertisements, and change during last probe cannot yield observed', async () => {
  for (const [change,reason] of [
    [d => delete d.camera.value.active,'camera-unknown'],
    [d => d.camera.state = 'partial','camera-unknown'],
    [d => d.caps.build++,'provider-unknown'],
    [d => d.caps.providers.other = d.caps.providers.camera,'provider-unknown'],
    [d => d.rollover = 'camera.status','session-lost'],
  ]) {
    const {data,check} = harness();
    change(data);
    const r = await check('cam.inspect');
    assert.ok(codes(r).includes(reason));
    assert.notEqual(r.state,'observed');
    if (reason === 'session-lost') assert.equal(r.liveWorldObserved,false);
  }
});

test('a fixture is always replay, even with live-looking data and a connected host', async () => {
  const {ops,check} = harness();
  const fixture = saved();
  fixture.capture.clips = [{path:'PRIVATE',running:false}];
  const r = await check(combo,{fixture});
  assert.equal(r.evidence.capture.clips,0);
  assert.equal(r.source,'fixture');
  assert.equal(r.state,'rehearsal');
  assert.equal(r.liveWorldObserved,false);
  assert.deepEqual(r.probes,[]);
  assert.deepEqual(ops,[]);
  assert.deepEqual(r.evidence.providers.experimental,['camera.status']);
  assert.deepEqual(r.plan.requiresHelperFor,['capture.observe']);
  assert.equal(r.evidence.camera,'idle');
  assert.match(r.plan.steps[0].need,/Preview/);
  assert.match(r.plan.steps[1].proof,/playback/);
});

test('no fixture values fall back to live methods; missing helper differs from running, busy or unknown', async () => {
  const {ops,check} = harness();
  for (const [change,reason] of [
    [f => f.capture.built = false,'helper-missing'],
    [f => delete f.capture,'helper-unknown'],
    [f => f.capture.clips = 'unknown: PRIVATE','helper-unknown'],
    [f => f.capture.clips = [{path:'PRIVATE'}],'helper-unknown'],
    [f => f.capture.clips = [{path:'PRIVATE',running:true}],'recording-busy'],
    [f => delete f.status,'status-unconfirmed'],
    [f => f.status.clock = '27:68','status-unconfirmed'],
    [f => f.survey.me.pos = [0,null,0],'player-unconfirmed'],
    [f => f.survey.me.dead = true,'player-dead'],
  ]) {
    const fixture = saved();
    change(fixture);
    const r = await check('game.lightStudy',{fixture});
    assert.ok(codes(r).includes(reason),JSON.stringify(r));
    assert.equal(r.liveWorldObserved,false);
    assert.deepEqual(r.probes,[]);
  }
  assert.deepEqual(ops,[]);
});

test('an offline plan, policy refusal, missing method, or unreviewed route performs no game probes', async () => {
  const {check,run,ops} = harness();
  const a = await check(['journey.plan','game.lightPlan']);
  assert.equal(a.state,'offline-plan');
  assert.equal(a.liveWorldObserved,false);
  const b = await check('capture.start',{requireUndo:true});
  assert.ok(codes(b).includes('plan-blocked'));
  assert.deepEqual(b.plan.steps,[]);
  const c = await check('materials.palette',{readOnly:true});
  assert.match(c.plan.blockers.join(' '),/not read-only/);
  const d = await check(['cam.inspect','notListed.act']);
  assert.ok(codes(d).includes('not-listed'));
  const e = await run('delete materials.undoPalette; return await game.readiness("materials.palette")');
  assert.deepEqual(e.missing,['materials.undoPalette']);
  assert.deepEqual(codes(e),['not-installed']);
  assert.deepEqual(ops,[]);
});

test('stale same-session player readings cannot pass and outstanding work requires review before edits', async () => {
  const {run,check,data} = harness();
  data.status.jobs = 2;
  const r = await check('game.weather');
  assert.equal(r.state,'partial');
  assert.deepEqual(codes(r),['work-in-flight']);
  const a = await run('const survey = world.survey; world.survey = async opts => {const w = await survey(opts); w.source.receivedAtMs = 1; return w}; return await game.readiness()');
  assert.equal(a.liveWorldObserved,false);
  assert.deepEqual(codes(a),['player-unconfirmed']);
});

test('an idle take checks real language installation and provider coverage, never the proposed methods', async () => {
  const {run,ops} = harness();
  const r = await run('capture.status = async () => ('+JSON.stringify(capture())+'); return await game.readiness(["materials.palette","cam.orbit"])');
  assert.equal(r.state,'observed');
  assert.deepEqual(r.evidence.providers.unknown,[]);
  assert.ok(r.evidence.providers.advertised.includes('materials.restore'));
  assert.ok(r.evidence.providers.advertised.includes('timeline.control'));
  assert.deepEqual(ops,['batch','world.discover','capabilities','camera.status']);
  assert.deepEqual(r.probes,['capture.status','game.status','world.survey','game.capabilities','cam.status']);
});

test('an installed standalone stage needs idle camera but not capture; zero running jobs is inconclusive', async () => {
  const {check,ops} = harness();
  const details = saved();
  details.capture.built = false;
  details.status.gameSideJobs = 0;
  const r = await check(['stage.motionTake'],{fixture:details});
  assert.deepEqual(samples(r),{camera:'fits',jobs:'unknown',capture:'not-required',stage:'unknown'});
  assert.equal(r.source,'fixture');
  assert.equal(r.evidence.standalone.sampleSource,'fixture');
  assert.ok(codes(r).includes('plan-blocked'));
  assert.deepEqual(r.plan.steps,[]);
  assert.equal(r.phase,'not-probed');
  assert.equal(r.liveWorldObserved,false);
  assert.deepEqual(r.probes,[]);
  details.camera = held();
  details.status.gameSideJobs = 1;
  assert.deepEqual(samples(await check('stage.motionTake',{fixture:details})),
    {camera:'conflicts',jobs:'conflicts',capture:'not-required',stage:'unknown'});
  assert.deepEqual(ops,[]);
});

test('standalone lamp needs a held view and night; no fixture makes camera, window or helper live evidence', async () => {
  const {check,ops,data} = harness();
  data.camera = held(); // the ignored runtime could look suitable; no live probes are allowed
  const noFixture = await check('practical.take');
  assert.equal(noFixture.state,'blocked');
  assert.equal(noFixture.evidence.standalone.sampleSource,'none');
  assert.deepEqual(samples(noFixture),{camera:'unknown',clock:'unknown','capture-helper':'unknown',window:'unknown'});
  const fixture = saved();
  fixture.capture.built = false;
  const daylight = await check('practical.take',{fixture});
  assert.deepEqual(samples(daylight),{camera:'conflicts',clock:'conflicts','capture-helper':'conflicts',window:'unknown'});
  fixture.camera = held();
  fixture.capture.built = true;
  for (const [clock,want] of [['04:59','fits'],['05:00','conflicts'],['20:59','conflicts'],['21:00','fits'],['27:00','unknown']]) {
    fixture.status.clock = clock;
    const r = await check('practical.take',{fixture});
    assert.deepEqual(samples(r),{camera:'fits',clock:want,'capture-helper':'fits',window:'unknown'});
    assert.equal(r.state,'blocked');
    assert.equal(r.liveWorldObserved,false);
    assert.deepEqual(r.probes,[]);
  }
  fixture.status.simulator = true;
  delete fixture.camera.value.pos;
  const simulator = await check('practical.take',{fixture});
  assert.equal(samples(simulator).camera,'unknown');
  assert.equal(samples(simulator).window,'conflicts');
  assert.deepEqual(ops,[]);
});

test('standalone help does not become a mixed plan, bypass read-only policy or diagnose unknown tools', async () => {
  const {check,ops,run} = harness();
  for (const names of [['stage.motionTake','practical.take'], ['practical.take','unknown.action'], 'practical.notInstalled']) {
    const r = await check(names,{fixture:saved()});
    assert.equal(r.state,'blocked');
    assert.equal(r.evidence.standalone,undefined);
    assert.deepEqual(r.probes,[]);
  }
  const p = await check('practical.take',{readOnly:true,requireUndo:true,fixture:saved()});
  assert.equal(p.plan.state,'blocked');
  assert.deepEqual(p.plan.steps,[]);
  const missing = await run('delete practical.take; return await game.readiness("practical.take")');
  assert.equal(missing.evidence.standalone,undefined);
  assert.deepEqual(ops,[]);
});

test('invalid inputs never trigger runtime or capture probes', async () => {
  const {ops,engine} = harness();
  for (const args of ['"cam.orbit",{fixture:null}', '"cam.orbit",{fixture:{player:true}}', '"cam.orbit",{execute:true}',
    '"cam.orbit",{readOnly:1}', '[]', '["cam.orbit()"]', 'null']) {
    const r = await engine.run('return await game.readiness(' + args + ')');
    assert.equal(r.ok,false);
    assert.match(String(r.error),/game\.(readiness|plan)/);
  }
  assert.deepEqual(ops,[]);
});

test('real MCP stdio: discover readiness and get bounded, parseable disconnected and replay explanations', {timeout:300000}, async () => {
  const name = 'readiness-' + randomUUID();
  process.env.AUTEUR_PIPE = process.platform === 'win32' ? '\\\\.\\pipe\\'+name : join(tmpdir(),name);
  process.env.AUTEUR_DATA = join(tmpdir(),name+'-absent');
  process.env.AUTEUR_BENCH = '1';
  const {call,close} = await import('../mcp-call.mjs');
  try {
    assert.match((await call('help',{goal:'game.readiness'})).content[0].text,/liveWorldObserved/);
    const data = [ ['game.readiness("world.survey")','unavailable','blocked','unreachable',/Process state is unknown/],
      ['game.readiness("world.survey",{fixture:'+JSON.stringify({status:saved().status})+'})',
        'fixture','partial','status-only',/^Supplied fixture only;.*Supply a matching player survey for this fixture/],
      ['game.readiness('+JSON.stringify(Array(8).fill('materials.palette'))+',{fixture:'+JSON.stringify(saved())+'})',
        'fixture','rehearsal','player-readable',/^Supplied fixture only;.*offline Story Mode without fixture/],
      ['game.readiness("practical.take",{fixture:'+JSON.stringify({...saved(),camera:held()})+'})',
        'fixture','blocked','not-probed',/^Supplied fixture only;.*evidence.standalone/],
      ['game.readiness("stage.motionTake")','unavailable','blocked','not-probed',/evidence.standalone/] ];
    for (const [expression,source,state,phase,next] of data) {
      const r = await call('run',{code:'return await '+expression});
      const text = r.content.find(x => x.type === 'text').text;
      assert.equal(!!r.isError,false,text);
      assert.equal(r._meta.requests,0);
      assert.doesNotMatch(text,/PRIVATE/);
      const report = JSON.parse(text.slice(text.indexOf('=> ')+3,text.lastIndexOf('\n(')));
      assert.equal(report.source,source);
      assert.equal(report.state,state);
      assert.equal(report.phase,phase);
      assert.equal(report.liveWorldObserved,false);
      assert.equal(report.executed,false);
      assert.equal(Object.hasOwn(report,'operationReady'),false);
      assert.deepEqual(report.probes,[]);
      assert.match(report.next,next);
      if (phase === 'not-probed') assert.equal(report.evidence.standalone?.sampleSource,source === 'fixture' ? 'fixture' : 'none');
    }
  } finally { close(); }
});
