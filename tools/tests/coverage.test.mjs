import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { api, install } from '../../mcp/lang/modules/coverage.mjs';

const fresh = () => install({ GtaError:Error }).globals.coverage;
const { edit,samplePlan,audit } = fresh();
const box = x => ({ min:[-0.3,-0.3,0], max:[0.3,0.3,2], frame:{ pos:[x,0,0],rot:[0,0,0] } });
const pose = x => ({ pos:[x,0,0], rotDeg:[0,0,0] });
const camera = (x,y) => ({ pos:[x,y,1], target:[x,0,1], fov:45, clearance:{ clear:true } });
const near = camera(-2,-4), wide = camera(0,-8), reverse = camera(0,8);
const base = { duration:2, boxes:{ a:box(-2), b:box(2) }, views:[near,wide,reverse] };
const a = { at:0, roles:['a'] }, both = { at:1, roles:['a','b'] };

test('choose the best complete edit, not the best first shot; hard holds and real cuts', () => {
  const request = { ...base, beats:[a,both] };
  const draft = edit(request);
  assert.deepEqual(draft.beats.map(b => b.view), [0,1]);
  assert.deepEqual(draft.cuts,[1]);
  assert.equal(draft.executed,false);
  assert.equal(draft.semanticVerdict,null);
  assert.deepEqual(edit({ ...request, cutCost:1 }).beats.map(b => b.view), [1,1]);
  assert.deepEqual(edit({ ...base, beats:[a,{ ...both,join:'hold' }] }).beats.map(b => b.view), [1,1]);
  const duplicate = edit({ ...base, views:[near,near], beats:[a,{ ...a,at:1,join:'cut' }] });
  assert.equal(duplicate.state,'blocked');
  assert.equal(duplicate.blocked.beat,1);
  assert.deepEqual(duplicate.beats,[]);
  assert.match(duplicate.blocked.failures[0].reject,/distinct/);
});

test('preserve the action line across singles until explicit reset; reject a flip inside a beat', () => {
  const scene = { ...base,axis:['a','b'] };
  const forced = { at:1,roles:['b'],view:2 };
  assert.deepEqual(edit({ ...scene,beats:[a,forced] }).beats.map(b => b.view),[2,2]);
  const first = { ...a,view:0 };
  assert.equal(edit({ ...scene,beats:[first,forced] }).blocked.failures[0].reject,'axis reversal');
  assert.deepEqual(edit({ ...scene,beats:[first,{ ...forced,resetAxis:true }] }).cuts,[1]);
  const poses = [{a:pose(-1),b:pose(1)},{a:pose(2),b:pose(-2)}];
  const attempt = seq => edit({ ...scene,beats:[{ ...a,view:1,poses:seq }] }).blocked.failures[0];
  assert.deepEqual(attempt(poses),{ view:1,reject:'axis flips within beat',sample:1 });
  assert.equal(attempt([{a:pose(0),b:pose(0)}]).reject,'ambiguous axis');
  assert.throws(() => attempt([{a:pose(0)}]),/pose of b/);
});

test('evaluate the entire pose sample set and bound pair overlap, not just endpoint centres', () => {
  const run = opts => edit({ ...base,beats:[{ ...both,at:0,view:1,...opts }] });
  const snapshots = [-2,1.9,-2].map(x => ({ a:pose(x),b:pose(2) }));
  assert.equal(run({ poses:snapshots }).beats[0].samples,3);
  assert.equal(run({ poses:snapshots,maxOverlap:0.25 }).blocked.failures[0].sample,1);
  snapshots[1].a.pos[0] = 9;
  assert.equal(run({ poses:snapshots }).blocked.failures[0].reject,'outside safe frame');
  assert.equal(run({ minHeight:0.8 }).blocked.failures[0].reject,'too small');
  const behind = { ...near,target:[-2,-9,1] };
  assert.match(edit({ ...base,views:[behind],beats:[a] }).blocked.failures[0].reject,/lens/);
  const turned = { ...base,boxes:{ a:{ min:[-0.1,-0.2,0],max:[0.1,5,2] } },views:[near] };
  const rotating = { a:pose(-2) };
  assert.equal(edit({ ...turned,beats:[{ ...a,poses:[rotating] }] }).state,'planned');
  rotating.a.rotDeg[2] = 90;
  assert.equal(edit({ ...turned,beats:[{ ...a,poses:[rotating] }] }).state,'blocked');
});

test('blocked clearance never picked; unknown clearance is explicit or disallowed', () => {
  const views = [{ ...near,clearance:{ clear:false } },{ ...wide,clearance:{ clear:null } }];
  const scene = { ...base,views,beats:[a] };
  assert.equal(edit(scene).beats[0].clearance,null);
  assert.deepEqual(edit({ ...scene,requireClear:true }).blocked.failures.map(f => f.reject),
    ['blocked clearance','unknown clearance']);
  assert.equal(edit({ ...scene,views:[...views,reverse] }).beats[0].view,2);
});

test('validate schedules, sparse lists and snapshot limits; bounded result fits the MCP reply', () => {
  for (const bad of [{ beats:[,] },{ beats:[a,a] },{ beats:[both] },{ beats:[{ ...a,join:'cut' }] },
    { beats:[{ ...a,role:['a'] }] }, { beats:[{ at:0,roles:['constructor'] }] },{ beats:[{ ...a,poses:[null] }] },
    { views:[{ ...near,fov:NaN }] }, { views:[{ ...near,roll:30 }] }, { views:[{ ...near,target:near.pos }] },{ axis:['a','a'] },
    { aspect:0 },{ cutCost:-1 },{ margin:0.6 },{ duration:0 },{ execute:true },
    { rehearsal:{ state:'planned',duration:3,batches:[] } },{ beats:[{ ...a,poses:Array(121).fill({a:pose(0)}) }] }])
    assert.throws(() => edit({ ...base,beats:[a],...bad }),/coverage:/);
  const roles = Array.from({length:6},(_,i) => 'lead'.padEnd(31,'_')+i);
  const boxes = Object.fromEntries(roles.map((name,i) => [name,box(i-2)]));
  const beats = Array.from({length:12},(_,i) => ({ at:i,roles,view:i%2+1 }));
  const r = edit({ ...base,boxes,beats,duration:12 });
  assert.equal(r.cuts.length,11);
  assert.ok(JSON.stringify(r,null,1).length < 14000);
});

const clock = { playingMs:1000,endedMs:3000 };
const frame = (image,clockMs,view = near) => ({
  image, index:10+image, clockMs, requestedMs:clockMs-10, receivedMs:clockMs+5, ageMs:2,
  window:{hwnd:10,minimized:false}, sourceWidth:1920,sourceHeight:1080,crop:'client',fresh:true,issues:[],
  camera:{status:'verified',camId:3,rendering:true,exists:true,pos:[...view.pos],rot:[0,0,view.pos[1]>0?180:0],fov:view.fov}
});
const report = (...frames) => ({ state:'captured', via:'helper', process:{pid:12,build:10},settings:{maxAgeMs:250},
  requested:frames.length,attached:frames.length,frames });
const take = () => edit({ ...base,beats:[a,{ ...both,view:2 }] });

test('pose audit is tied to the original edit, never a visual claim; wrapped angles agree', () => {
  const e = take();
  const second = frame(2,2100,reverse);
  second.camera.rot[2] = -180;
  const args = { clock,observation:[report(frame(1,1100)),report(second)] };
  e.beats[1].view = 0;
  const result = audit(e,args);
  assert.equal(result.state,'sampled');
  assert.equal(result.source,'provided');
  assert.equal(result.semanticVerdict,null);
  assert.deepEqual(result.beats.map(b => b.view),[0,2]);
  assert.throws(() => audit(structuredClone(e),args),/original/);
  assert.throws(() => fresh().audit(e,args),/original/);
  second.camera.rot[1] = 12;
  const failure = audit(e,args);
  assert.equal(failure.state,'inconclusive');
  assert.equal(failure.frames[1].error.rightDeg,12);
  assert.deepEqual(failure.beats[1].images,[]);
});

test('partial, late, stale, reordered, wrong-lens and cross-cut captures cannot pass', () => {
  for (const alter of [
    (f,r) => { r.state = 'partial'; }, f => { f.fresh = false; }, f => { f.repeated = true; },
    f => { f.issues.push('missing'); }, f => { f.camera.pos[0] += 0.1; }, f => { f.camera.fov += 1; },
    f => { f.camera.rendering = false; }, f => { f.camera.rot[0] = 5; }, f => { f.image = 1; },
    f => { f.index = 4; }, f => { f.requestedMs = 1999; },f => { f.window.hwnd = 11; },
    f => { f.sourceWidth = 1440; },f => { f.ageMs = 500; }, f => { f.ageMs = 7; },f => { f.receivedMs += 250; },
    f => Object.assign(f,frame(2,3000,reverse)),f => Object.assign(f,frame(2,2000,reverse)),
  ]) {
    const observation = report(frame(1,1100),frame(2,2100,reverse));
    alter(observation.frames[1],observation);
    assert.equal(audit(take(),{ clock,observation }).state,'inconclusive',String(alter));
  }
  const observation = report(frame(1,1100),frame(2,2100,reverse));
  assert.equal(audit(take(),{clock:{...clock,endedMs:2999},observation}).state,'inconclusive');
});

test('a later cue cannot cover an earlier one, even inside its timing tolerance', () => {
  const batches = [0,0.1,1].map(at => ({at,cues:[{at,kind:'clip',actor:'a'}]}));
  const e = edit({ ...base, beats:[{at:0},{at:1}],rehearsal:{state:'planned',duration:2,batches} });
  const sample = (...frames) => audit(e,{ clock,observation:report(...frames) });
  const missing = sample(frame(1,1120),frame(2,2100));
  assert.equal(missing.state,'inconclusive');
  assert.deepEqual(missing.beats[0].cues.map(c => c.image),[null,1]);
  assert.equal(sample(frame(1,1050),frame(2,1120),frame(3,2201)).state,'inconclusive');
  assert.equal(sample(frame(1,1050),frame(2,1120),frame(3,2200)).state,'sampled');
});


const dense = (count=13) => ({
  ...base, duration:5, beats:[{ at:0, view:0 },{ at:4, roles:['a'],view:0 }],
  rehearsal:{ state:'planned',duration:5,
    batches:Array.from({length:count},(_,i) => ({ at:i/10, cues:[{ at:i/10,kind:'clip',actor:'a' }] })) }
});
const denseClock = { playingMs:1000,endedMs:6000 };
const byFour = frames => Array.from({length:Math.ceil(frames.length/4)},(_,i) => report(...frames.slice(i*4,i*4+4)));
const framesFor = (pass, c=denseClock) => pass.windows.map((w,i) => frame(i+1,c.playingMs+w.fromMs+35));

test('partition exact evidence windows, including cue-free beats; expose a dense full audit as unsatisfiable', () => {
  const e = edit(dense());
  assert.equal(e.state,'planned');
  assert.deepEqual(e.evidence,{ minImages:14,maxImages:12,needsPasses:true });
  const s = samplePlan(e);
  assert.deepEqual(s.passes.map(p => p.windows.length),[12,2]);
  assert.deepEqual(s.passes[0].windows.map(w => w.cueAt),Array.from({length:12},(_,i) => i/10));
  assert.deepEqual(s.passes[0].windows[0],{ beat:0,view:0,cueAt:0,fromMs:0,beforeMs:100 });
  assert.deepEqual(s.passes[1].windows[1],{ beat:1,view:0,cueAt:null,fromMs:4000,beforeMs:5000 });
  for (const maxImages of [1,3,7,12]) {
    const other = samplePlan(e,{maxImages});
    assert.deepEqual(other.passes.flatMap(p => p.windows),s.passes.flatMap(p => p.windows));
    assert.equal(other.passes.length,Math.ceil(14/maxImages));
    assert.ok(other.passes.every(p => p.windows.length <= maxImages));
  }
  const whole = audit(e,{ clock:denseClock,observation:byFour(framesFor(s.passes[0])) });
  assert.equal(whole.state,'inconclusive');
  assert.equal(whole.scope,'whole');
  assert.match(whole.reason,/attachment budget/);
  assert.deepEqual(whole.evidence,{minImages:14,matchedWindows:12,maxImages:12});
  for (const [index,p] of s.passes.entries()) {
    // Separate retake, separate timestamps and per-script image ordinals.
    const clock = {playingMs:denseClock.playingMs+index*10000,endedMs:denseClock.endedMs+index*10000};
    const args = { clock,observation:byFour(framesFor(p,clock)),pass:p };
    const r = audit(e,args);
    assert.equal(r.state,'pass_sampled');
    assert.equal(r.scope,'pass');
    assert.equal(r.passIndex,index);
    assert.equal(r.passCount,2);
    assert.equal(r.evidence.matchedWindows,p.windows.length);
    assert.equal(r.continuity,'not_assessed');
    assert.equal(r.semanticVerdict,null);
    assert.equal(r.source,'provided');
    assert.equal(r.beats.reduce((n,b) => n+b.cues.length,0),index ? 1 : 12);
  }
  const p = s.passes[1], good = framesFor(p);
  assert.equal(audit(e,{ clock:denseClock,observation:report(frame(1,1400),good[1]),pass:p }).state,'inconclusive');
  assert.equal(audit(e,{ clock:{...denseClock,endedMs:5001},observation:report(...good),pass:p }).state,'inconclusive');
});

test('reject foreign or copied pass tokens, budget overruns and impossible cue windows', () => {
  const e = edit(dense()), f = edit(dense());
  const s = samplePlan(e,{ maxImages:2,cueWindowMs:40 });
  const pass = s.passes[3];
  const frames = framesFor(pass);
  const a = { clock:denseClock,observation:report(...frames),pass };
  assert.equal(audit(e,a).state,'pass_sampled');
  assert.throws(() => audit(f,a),/original samplePlan pass/);
  assert.throws(() => audit(e,{ ...a,pass:structuredClone(pass) }),/original samplePlan pass/);
  assert.throws(() => audit(e,{ ...a,cueWindowMs:50 }),/set by this pass/);
  assert.throws(() => audit(e,{ ...a,observation:report(...frames,frame(3,1800)) }),/at most 2 images/);
  assert.throws(() => samplePlan(structuredClone(e)),/original planned edit/);
  for (const bad of [{ maxImages:0 },{ maxImages:13 },{ maxImages:1.5 },{ cueWindowMs:-1 },{ sample:true }])
    assert.throws(() => samplePlan(e,bad),/coverage:/);
  const zero = samplePlan(e,{cueWindowMs:0});
  assert.equal(zero.state,'blocked');
  assert.deepEqual(zero.passes,[]);
  assert.equal(samplePlan(take(),{cueWindowMs:0}).state,'planned');
  assert.equal(audit(e,{...a,pass:undefined,cueWindowMs:0}).state,'inconclusive');
  const late = framesFor(pass);
  late[1] = frame(2,denseClock.playingMs+pass.windows[1].fromMs+41);
  assert.equal(audit(e,{ ...a,observation:report(...late) }).evidence.matchedWindows,1);
  // Printed windows are indexes and guidance, never authoritative receipts.
  pass.windows.splice(0);
  assert.equal(audit(e,a).evidence.matchedWindows,2);
});

test('a budget-one preview of the densest edit fits the transport without dropping windows', () => {
  const opts = dense(24);
  opts.duration = opts.rehearsal.duration = 20;
  opts.beats = [{ at:0,view:0 },...Array.from({length:11},(_,i) => ({ at:5+i,roles:['a'],view:0 }))];
  const p = samplePlan(edit(opts),{maxImages:1});
  assert.equal(p.minImages,35);
  assert.equal(p.passes.length,35);
  assert.ok(JSON.stringify(p,null,2).length < 14000);
});

test('real MCP: discover the coverage calls and audit both full and scoped takes without requests', {timeout:300000}, async () => {
  const name = 'auteur-coverage-' + randomUUID();
  process.env.AUTEUR_PIPE = process.platform === 'win32' ? '\\\\.\\pipe\\' + name : join(tmpdir(), name);
  process.env.AUTEUR_DATA = join(tmpdir(),name+'-absent');
  process.env.AUTEUR_BENCH = '1';
  const { call,close } = await import('../mcp-call.mjs');
  try {
    async function run(code) {
      const r = await call('run',{code});
      const text = r.content.find(x => x.type === 'text').text;
      assert.ok(!r.isError,text);
      assert.equal(r._meta.requests,0);
      return JSON.parse(text.slice(text.indexOf('=> ')+3,text.lastIndexOf('\n(')));
    }
    for (const entry of api) {
      const r = await call('help',{goal:entry.name});
      assert.ok(r.content[0].text.includes(entry.sig),r.content[0].text);
      const result = await run(entry.example);
      assert.equal(result.semanticVerdict,null);
    }
    const demo = readFileSync(new URL('../../docs/coverage.md',import.meta.url),'utf8').split('```js')[1].split('```')[0];
    assert.deepEqual((await run(demo)).map(b => b.view),[1,1,3]);
    const observation = report(frame(1,1050),frame(2,2100,wide));
    const code = 'const rehearsal = anim.rehearse({actors:["a","b"],duration:2,cues:[' +
      '{at:0,actor:"a",scenario:"one",checkAt:1},{at:1,actor:"b",scenario:"two"}]});' +
      'const e = coverage.edit({...'+JSON.stringify(base)+',beats:[{at:0},{at:1}],rehearsal});' +
      'return [e.beats.map(b=>[b.view,b.roles]),coverage.audit(e,'+JSON.stringify({clock,observation})+').state]';
    assert.deepEqual(await run(code),[[[0,['a']],[1,['a','b']]],'sampled']);
    const e = edit(dense());
    const p = samplePlan(e).passes[1];
    const args = {clock:denseClock,observation:report(...framesFor(p))};
    const denseRun = 'const e = coverage.edit('+JSON.stringify(dense())+');' +
      'const s = coverage.samplePlan(e); const a = coverage.audit(e,{...'+JSON.stringify(args)+',pass:s.passes[1]});' +
      'return [e.evidence.minImages,s.passes.map(p=>p.windows.length),a.state,a.source,a.semanticVerdict]';
    assert.deepEqual(await run(denseRun),[14,[12,2],'pass_sampled','provided',null]);
  } finally { close(); }
});
