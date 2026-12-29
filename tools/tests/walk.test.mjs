import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { install as continuity } from '../../mcp/lang/modules/continuity.mjs';
import { install as walk } from '../../mcp/lang/modules/walk.mjs';

const leg = opts => ({role:'lead',from:[0,0,1],to:[3,0,1],...opts});
const trace = (points = [0,.5,1,1.5,2,2.5,2.98,3.02,3.01], step = 250, latency = 20) =>
  points.map((point,i) => ({startMs:step*i,endMs:step*i+latency,
    poses:{lead:{pos:Array.isArray(point)?point:[point,0,1],rotDeg:[0,0,0]}}}));
const wire = ({globals} = continuity({GtaError:Error})) => walk({GtaError:Error,globals}).into.blocking;
const {walkPlan,walkCheck} = wire();

test('walking plans validate disjoint 3D marks and remain blocked without a provider', () => {
  const x = leg();
  const p = walkPlan(x);
  assert.equal(p.state,'blocked');
  assert.equal(p.provider.state,'unsupported');
  assert.equal(p.executed,false);
  assert.equal(p.visualConfirmed,null);
  assert.equal(p.geometry.legM,3);
  assert.deepEqual(p.spec.to,[3,0,1]);
  x.to[0]=300;
  assert.deepEqual(p.spec.to,[3,0,1]);
  for (const opts of [{role:'constructor'}, {from:[0,0,,]}, {to:[NaN,0,1]}, {to:[1e60,0,1]},
    {to:[0,0,3]}, {to:[13,0,1]}, {to:[1,0,1],radiusM:0.6}, {corridorM:0.2},
    {holdM:.4}, {maxGapMs:1000}, {dwellMs:2000,timeoutMs:1000}, {provider:'pretend'}, {task:'run'}]) {
    assert.throws(() => walkPlan(leg(opts)),/blocking\.walk:/);
  }
});

test('same-clock pose evidence measures independent start, middle and settled arrival without promoting the source', () => {
  const fixture = trace();
  fixture.source = 'game'; // Not a same-script receipt.
  const got = walkCheck(walkPlan(leg()).spec,fixture);
  assert.equal(got.state,'observed');
  assert.equal(got.source,'provided');
  assert.deepEqual(got.witnesses,{start:0,progress:2,hold:{from:6,to:8,spanMs:{min:480,max:520}},invalid:null});
  assert.ok(Math.abs(got.measured.maxOffM-0.02)<1e-8);
  assert.ok(got.measured.maxSpeedLowerBoundMps < 3.5);
  assert.equal(got.executed,false);
  assert.equal(got.provider.state,'unsupported');
  assert.equal(got.visualConfirmed,null);
});

test('starting outside the allowed zone, a mid-leg detour and a too-fast jump are counterexamples', () => {
  for (const [points,reason,index] of [
    [[.5,1,1.5,2,2.5,3], 'wrong_start', 0],
    [[0,.5,1,[1.5,.7,1],2,2.5,3], 'left_corridor', 3],
    [[0,3,3,3], 'too_fast_for_walk', 1],
  ]) {
    const row = walkCheck(leg(),trace(points));
    assert.deepEqual([row.state,row.reason,row.witnesses.invalid],['contradicted',reason,index]);
  }
});

test('a visit is not a terminal hold; merely staying in a larger arrival zone is insufficient', () => {
  const drift = walkCheck(leg(),trace([0,.5,1,1.5,2,2.5,2.8,2.98,3.08]));
  assert.deepEqual([drift.state,drift.reason,drift.witnesses.hold.from],['not_observed','dwell_too_short',7]);
  const visit = walkCheck(leg(),trace([0,.5,1,1.5,2,2.5,3,3,3,2.5]));
  assert.deepEqual([visit.state,visit.reason,visit.witnesses.hold],['not_observed','not_on_final_mark',null]);
  const stat = walkCheck(leg(),trace([0,0,0,0]));
  assert.deepEqual([stat.state,stat.reason],['not_observed','no_sample_in_middle']);
  // A slow-looking interpolation across only endpoints does not count: the
  // broadest permitted gap still leaves no actual sample in the middle half.
  const noMid = walkCheck(leg({maxGapMs:750}),trace([0,.6,2.4,3,3,3],560,20));
  assert.deepEqual([noMid.state,noMid.reason],['not_observed','no_sample_in_middle']);
});

test('conservative host-clock bounds withhold a result on ambiguous dwell, gaps or deadline', () => {
  const ambDwell = walkCheck(leg({dwellMs:500}),trace());
  assert.deepEqual([ambDwell.state,ambDwell.reason],['inconclusive','clock_bounds']);
  const ambDeadline = walkCheck(leg({timeoutMs:2000}),trace());
  assert.deepEqual([ambDeadline.state,ambDeadline.reason],['inconclusive','clock_bounds']);
  const late = walkCheck(leg({timeoutMs:1900}),trace());
  assert.deepEqual([late.state,late.reason],['not_observed','deadline_exceeded']);
  const gap = walkCheck(leg({maxGapMs:260}),trace());
  assert.deepEqual([gap.state,gap.reason,gap.gaps],['inconclusive','sampling_gap',[1,2,3,4,5,6,7,8]]);
  const broken = trace([0,1]); broken[1].startMs=10;
  assert.throws(() => walkCheck(leg(),broken),/non-overlapping/);
  assert.throws(() => walkCheck(leg(),{source:'game',rows:trace()}),/original watch result/);
});

test('authentic watch preserves its simulator provenance; checking is read-only and refuses lost samples', async () => {
  class Entity { constructor(handle) { this.handle=handle; } }
  const h={instance:'test',pid:42,game_build:10,simulator:true};
  const ctx={GtaError:Error,Entity,E:{bridge:{hello:h}},s:{h,controller:{}},
    handleOf:async e => e.handle};
  let reads=0, clock=0, lose=false;
  const points=trace().map(r => r.poses.lead.pos);
  ctx.calls=async () => {
    const n=reads++ % points.length;
    clock+=20;
    return [!(lose && n===7),17,points[n],[0,0,0]];
  };
  ctx.sleep=async n => { clock+=n; };
  const env=continuity(ctx,()=>clock);
  const {watch,frames}=env.globals.continuity;
  const {walkCheck:verify}=wire(env);
  const watchLeg=()=>watch({lead:new Entity('0x1:0xA')},{samples:points.length,everyMs:230});
  const receipt=await watchLeg();
  receipt.source='game';
  assert.equal(verify(leg(),receipt).state,'observed');
  assert.equal(verify(leg(),receipt).source,'simulator');
  assert.equal(verify(leg(),frames(receipt,{limit:120})).source,'provided');
  assert.equal(reads,9);

  lose=true;
  const partial=await watchLeg();
  const report=verify(leg(),partial);
  assert.deepEqual([report.source,report.state,report.reason],['simulator','inconclusive','lead: missing']);
  assert.equal(reads,17);

  ctx.s.offline=true;
  const offline=verify(leg(),await watchLeg());
  assert.deepEqual([offline.source,offline.state,offline.reason],['unavailable','inconclusive','offline']);
  assert.equal(reads,17);
});

test('real MCP stdio exposes plan and measured replay without any game request', {timeout:300000}, async () => {
  const name='auteur-walk-' + randomUUID();
  process.env.AUTEUR_PIPE = process.platform === 'win32' ? '\\\\.\\pipe\\' + name : join(tmpdir(), name);
  process.env.AUTEUR_DATA = join(tmpdir(), name + '-absent');
  process.env.AUTEUR_BENCH = '1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    const help=await call('help',{goal:'blocking.walkPlan'});
    assert.match(help.content[0].text,/No reviewed arbitrary-mark NPC task provider/);
    const code='const p=blocking.walkPlan('+JSON.stringify(leg())+'); const r=blocking.walkCheck(p.spec,'+JSON.stringify(trace())+
      '); return [p.state,r.provider.state,r.state,r.source,r.witnesses.hold.spanMs.min,r.executed,r.visualConfirmed]';
    const result=await call('run',{code});
    const output=result.content[0].text;
    assert.equal(!!result.isError,false,output);
    assert.equal(result._meta.requests,0);
    assert.deepEqual(JSON.parse(output.slice(output.indexOf('=> ')+3,output.lastIndexOf('\n('))),
      ['blocked','unsupported','observed','provided',480,false,null]);
  } finally { close(); }
});
