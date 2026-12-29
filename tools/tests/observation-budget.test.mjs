import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { install as cache } from '../../mcp/lang/modules/observations.mjs';
import { install } from '../../mcp/lang/modules/observations_budget.mjs';

function fresh() {
  const ctx = { GtaError:Error, globals:cache({GtaError:Error}).globals };
  return Object.assign(ctx.globals.observations,install(ctx).into.observations);
}
const { budget } = fresh();
const corner = { side:7, from:[0,0], to:[6,6], rayBudget:90 };

test('separate a lower bound for success from a ceiling on requests and scheduled sleep', () => {
  const b = budget({ surveys:2, scout:corner, watch:{samples:6,everyMs:150} });
  assert.equal(b.executed,false);
  assert.equal(b.state,'blocked');
  assert.deepEqual(b.blockers,['insufficient-route-rays']);
  assert.equal(b.requested.minRequestsForFullSample,165);
  assert.equal(b.requested.requestCeiling,147);
  assert.equal(b.sleepMs,750);
  assert.deepEqual(b.alternatives.map(g => [g.scout.side,g.scout.stepM,g.scout.rayBudget,g.requestCeiling]),
    [[7,1,108,165],[5,1.5,72,105],[3,3,36,53]]);
  const automatic = budget({scout:{side:7,from:[0,0],to:[6,6]}});
  assert.equal(automatic.state,'fits');
  assert.equal(automatic.requested.scout.rayBudget,108);
  assert.equal(budget({scout:corner,maxRequests:44}).alternatives.length,0);
  assert.equal(budget({scout:{side:3}}).requested.requestCeiling,9);
  assert.equal(budget({scout:{to:[0,0]}}).requested.minRays,36);
  assert.equal(budget({surveys:1,watch:{}}).requested.requestCeiling,13);
  assert.equal(budget({watch:{samples:120,everyMs:2000}}).sleepMs,238000);
  assert.equal(budget({surveys:1,maxRequests:0}).state,'blocked');
  assert.deepEqual(budget({scout:{side:7,stepM:2.5,to:[6,6],rayBudget:54}}).alternatives,[]);
  for (const bad of [{},{watch:new Date()},{surveys:1.5},{survey:1},{scout:{to:[1,1],side:3}},{scout:{to:[7,7]}},
    {watch:{samples:0}}, {scout:{stepM:1.0001}}, {scout:{from:[0,2]}}, {scout:{rayBudget:8}}, {maxRequests:NaN}])
    assert.throws(() => budget(bad), /observations:/);
});

test('every suggested grid preserves both world XY endpoints and footprint without rounding indices', () => {
  for (const side of [3,5,7]) for (let a = 0; a < side**2; a++) for (let b = 0; b < a; b++) {
    const cell = i => [i % side, Math.floor(i/side)];
    const original = { side, from:cell(a), to:cell(b), stepM:1 };
    const plan = budget({scout:original,maxRequests:120});
    for (const {scout,requestCeiling} of plan.alternatives) {
      assert.ok(requestCeiling <= 120);
      assert.equal((scout.side-1)*scout.stepM,side-1);
      assert.ok(scout.rayBudget >= 9 && scout.rayBudget <= 144);
      for (const k of ['from','to']) {
        assert.ok(scout[k].every(Number.isInteger));
        assert.deepEqual(scout[k].map(i => i*scout.stepM),original[k]);
      }
    }
  }
});

test('a preview preserves exact values and fails closed on missing or oversized required context', async () => {
  const obs = fresh(), data = { coverage:null, rows:[{x:1.123456}], large:'x'.repeat(16000), labels:Array(302).fill(0) };
  const { snapshot } = await obs.open(data);
  const p = await obs.preview(snapshot,{keep:[['coverage']],prefer:[['large'],['rows',0],['absent'],['labels']]});
  assert.equal(p.state,'projection');
  assert.equal(p.records[0].value,null);
  assert.deepEqual(JSON.parse(p.records[1].json),data.rows[0]);
  assert.deepEqual(JSON.parse(p.records[2].json),data.labels);
  assert.deepEqual(p.omitted,[1]);
  assert.deepEqual(p.missing,[3]);
  for (const k of ['absent','toString','large']) {
    const r = await obs.preview(snapshot,{keep:[[k]],prefer:[['rows']]});
    assert.equal(r.state,'blocked');
    assert.deepEqual(r.blockedBy,{index:0,why:k === 'large' ? 'does-not-fit' : 'missing'});
    assert.deepEqual(r.records,[]);
  }
  const keep = [['large']];
  const pending = obs.preview(snapshot,{keep,prefer:[['coverage']]});
  keep.length = 0;
  assert.equal((await pending).state,'blocked');
  const short = await obs.preview(snapshot,{prefer:Array(24).fill(['large']),maxChars:768});
  assert.equal(short.omitted.length,24);
  assert.ok(JSON.stringify(short,null,1).length <= 768);
  for (const opts of [{}, {prefer:[['large']],maxChars:14000}, {keep:['rows']}, {keep:[[null]]}])
    await assert.rejects(() => obs.preview(snapshot,opts), /observations:/);
  assert.deepEqual(obs.read(snapshot),data);
});

// Supply synthetic replies at Engine.bridge.request. No pipe or game assets.
// The unmodified stdio server below replays the resulting full-precision JSON.
const ok = value => ({ok:true,state:'verified',value});
const natives = {
  DOES_ENTITY_EXIST:{id:'0x1',params:['entity'],args:2,ret:'bool'},
  GET_ENTITY_MODEL:{id:'0x2',params:['entity'],args:2,ret:'uint'},
  GET_ENTITY_COORDS:{id:'0x3',params:['entity','bool'],args:3,ret:'vector3'},
  GET_ENTITY_ROTATION:{id:'0x4',params:['entity','int'],args:3,ret:'vector3'},
};
function answer(q) {
  if (q.op === 'hello') return {protocol:4,game_build:1,pid:1,instance:'synthetic',player:'0x1:0xA',simulator:true};
  if (q.op === 'world.discover') {
    const row = (i,kind) => ({kind,handle:'0x'+i+':0xA',model:'0x5',exists:true,pos:[i/10,i/20,0],headingDeg:30,
      owner:'ambient',attached:false,inAir:false,dead:false,speedKmh:1.2});
    const rows = (start,kind) => Array.from({length:q.max},(_,i) => row(start+i,kind));
    return ok({me:row(1,'ped'),peds:rows(10,'ped'),vehicles:rows(22,'vehicle'),objects:rows(34,'object'),
      counts:{found:{peds:30,vehicles:30,objects:30}},coverage:{complete:false,truncated:true,nearbyListsCapped:true},
      query:{center:[0,0,0],radius:{applied:q.radius},clamped:[]}});
  }
  const normal = [0,0,1];
  if (q.op === 'world.surfaces') return ok({collisionLoaded:true,probe:{capped:false},
    layers:[{normal,z:0,kind:'ground',standable:true,headroomM:4}]});
  if (q.op === 'world.raycast') return ok(q.flags === 'all' ? {collisionLoaded:true,hit:false}
    : {collisionLoaded:true,hit:true,normal,pos:q.from.map((v,i) => (v+q.to[i])/2)});
  if (q.op === 'batch') return {results:q.steps.map(s => ({ok:true,result:{cells:[s.id === '0x1' ? 1 : s.id === '0x2' ? 5 : 0,0]}}))};
  throw Error('unexpected operation ' + q.op);
}

async function collect(scout) {
  const { Engine } = await import('../../mcp/lang/engine.mjs');
  const e = new Engine(), ops = [];
  e.bridge.hello = answer({op:'hello'});
  e.hello = async () => e.bridge.hello;
  e.learned = { ran(){}, isStopped(){}, endings(){} };
  e.natives.list = Object.entries(natives).map(([name,n]) => ({...n,name,cells:n.args}));
  e.natives.byName = new Map(e.natives.list.map(n => [n.name,n]));
  e.bridge.connect = async () => {};
  e.bridge.request = async (op,body,{onSend}) => {
    ops.push(op);
    onSend(null);
    return answer({op,...body});
  };
  const r = await e.run(`
    const survey=await world.survey({limit:12});
    const site=await scout.scan([0,0,0],${JSON.stringify(scout)});
    const take=await continuity.watch({lead:entity("0x10:0xA"),other:entity("0x11:0xA")},{samples:12,everyMs:50,maxGapMs:10000});
    const frames=continuity.frames(take,{limit:12});
    return JSON.stringify({survey,site,take,frames}).match(/.{1,4096}/g);
  `);
  assert.ok(r.ok,r.error);
  assert.equal(ops.length,r.calls);
  assert.equal(r.natives,12*2*4);
  return {data:JSON.parse(r.value.join('')),requests:r.calls};
}
