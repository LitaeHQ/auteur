import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {install} from '../../mcp/lang/modules/roll_prop.mjs';
const a=install({GtaError:Error}).globals.rollProp;
const near=(x,y,n=1e-6)=>assert.ok(Math.abs(x-y)<n,x+' vs '+y);
function grid(){
  const d=Math.PI/4;
  return {radiusM:.5,marks:{start:[0,0],east:[d,0],north:[0,d],finish:[d,d]},
    links:[['start','east'],['east','finish'],['start','north'],['north','finish']],
    from:'start',to:'finish',speedMps:1,stamp:{local:[0,0,1],toward:[0,1,0],withinDeg:2}};
}
function simple(){
  return {radiusM:.5,marks:{start:[0,0],finish:[1,0]},links:[['start','finish']],
    from:'start',to:'finish',speedMps:1,stamp:{local:[0,0,1],toward:[Math.sin(2),0,Math.cos(2)],withinDeg:2}};
}
function sample(p,t){const {centre,quatXYZW}=a.at(p,t);return {atS:t,centre,quatXYZW};}

test('two equal-distance routes produce different final mark orientation',()=>{
  const s=grid(),p=a.plan(s);assert.equal(p.state,'planned');assert.deepEqual(p.route,['start','north','finish']);
  assert.ok(p.search.orientationRejects>=1);
  const x=a.at(p,p.durationS);near(x.markDirection[1],1);near(x.markDirection[0],0);
  assert.equal(x.runtimeContact,null);assert.equal(x.worldClearance,null);
  s.stamp.toward=[1,0,0];
  const q=a.plan(s);assert.deepEqual(q.route,['start','east','finish']);near(q.travelM,p.travelM);
  near(a.at(q,q.durationS).markDirection[0],1);
});

test('allows an authored return to the same point with a changed sphere orientation',()=>{
  const s=grid();s.to='start';s.links.push(['finish','east'],['east','start']);
  s.via=['north','finish'];s.maxLinks=4;s.stamp.toward=[-1,0,0];
  // The chosen sequence must run north/east/south/west. It moves the mark from +Z to -X.
  const p=a.plan(s);
  assert.equal(p.state,'planned');assert.deepEqual(p.route,['start','north','finish','east','start']);
  const start=a.at(p,0),end=a.at(p,p.durationS);
  assert.deepEqual(end.centre,start.centre);near(end.markDirection[0],-1);
  near(start.markDirection[2],1);
});

test('detects an interior column collision and can reroute without relying on clear endpoints',()=>{
  const s=grid();delete s.stamp;s.radiusM=.23;
  s.columns={display:{min:[.38,-.085],max:[.40,.085]}};
  const p=a.plan(s);assert.equal(p.state,'planned');assert.deepEqual(p.route,['start','north','finish']);
  assert.equal(p.obstructions[0].column,'display');assert.equal(p.obstructions[0].from,'start');
  assert.ok(p.obstructions[0].fraction>.3&&p.obstructions[0].fraction<.7);
});

test('uses actual rounded-corner clearance rather than a square inflated obstacle',()=>{
  const s=simple();delete s.stamp;s.radiusM=.17;s.clearanceM=.005;
  s.marks.start=[0,0];s.marks.finish=[1,1];
  s.columns={corner:{min:[0,.20],max:[.02,.35]}};
  // This route is actually too close (distance ~.127), regardless of the endpoints.
  const p=a.plan(s);assert.equal(p.state,'blocked');
  s.columns.corner.min=[0,.28];s.columns.corner.max=[.02,.4];
  const q=a.plan(s);assert.equal(q.state,'planned');
});

test('tilted plane has the correct sphere height and world-space roll axis',()=>{
  const s=simple();delete s.stamp;s.surface={origin:[0,0,1],normal:[0,-.6,.8],right:[1,0,0]};
  const p=a.plan(s),x=a.at(p,.5);
  assert.deepEqual(x.planeContact,[.5,0,1]);assert.deepEqual(x.centre,[.5,-.3,1.4]);
  const sin=Math.sin(.5),cos=Math.cos(.5);
  near(x.quatXYZW[0],0);near(x.quatXYZW[1],.8*sin);near(x.quatXYZW[2],.6*sin);near(x.quatXYZW[3],cos);
});

test('supplied sample check rejects a translating sphere with frozen rotation',()=>{
  const p=a.plan(simple()), ts=Array.from({length:11},(_,i)=>i/10), rows=ts.map(t=>sample(p,t));
  const ok=a.compare(p,{samples:rows});
  assert.equal(ok.state,'sampled-model-match');assert.equal(ok.source,'supplied-unverified-samples');assert.equal(ok.continuousObservation,null);
  const negativeSign=structuredClone(rows);negativeSign[4].quatXYZW=negativeSign[4].quatXYZW.map(v=>-v);
  assert.equal(a.compare(p,{samples:negativeSign}).state,'sampled-model-match');
  const frozen=rows.map(s=>({...s,quatXYZW:[0,0,0,1]})),wrong=a.compare(p,{samples:frozen});
  assert.equal(wrong.state,'mismatch');near(wrong.maxPositionM,0);assert.ok(wrong.maxAngleDeg>75);
  const sparse=a.compare(p,{samples:[rows[0],rows.at(-1)]});
  assert.equal(sparse.state,'inconclusive');assert.ok(sparse.missing.includes('leg-1-interior'));
});

test('distinguishes a budget cutoff and an impossible final orientation in an acyclic route',()=>{
  const s=grid();s.budget=1;assert.equal(a.plan(s).state,'inconclusive');
  s.budget=5000;s.stamp.toward=[0,0,-1];
  const p=a.plan(s);assert.equal(p.state,'blocked');near(p.search.nearestRejectedStampDeg,90);assert.equal(p.search.orientationRejects,2);
});

test('rejects forged receipts, nonplanar basis, bad clip samples and unexpected fields',()=>{
  const p=a.plan(grid());assert.throws(()=>a.at({...p},.2),/original successful/);
  const s=grid();s.surface={normal:[0,0,1],right:[0,0,2]};
  assert.throws(()=>a.plan(s),/distinct/);
  assert.throws(()=>a.compare(p,{samples:[sample(p,.3),sample(p,.2)]}),/strictly increasing/);
  assert.throws(()=>a.plan(new Proxy(grid(),{ownKeys:()=>{throw new Error('must not run');}})),/inert data/);
});

test('public MCP help, orientation-route planning and scrub execute zero game requests',async()=>{
  process.env.AUTEUR_PIPE='auteur-offline-roll-prop-'+randomUUID();
  process.env.AUTEUR_DATA='/tmp/auteur-offline-roll-data-'+randomUUID();process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs?roll-prop');
  try{
    const help=await call('help',{goal:'rollProp.plan'});
    assert.match(help.content.map(x=>x.text??'').join('\n'),/rollProp\.plan/);
    const code='const p=rollProp.plan('+JSON.stringify(grid())+'); return {p,at:rollProp.at(p,p.durationS)};';
    const out=await call('run',{code});
    assert.equal(out._meta.requests,0);
    const s=out.content.find(c=>c.type==='text').text;
    assert.doesNotMatch(s,/truncated/i);
    assert.match(s,/"state":\s*"planned"/);assert.match(s,/"north"/);
    assert.match(s,/"runtimeContact":\s*null/);
  }finally{close();}
});
