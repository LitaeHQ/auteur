// Facade geometry is offline supplied data. Run through setLayout and real MCP,
// not an imitation placement engine or a game.
import test from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { install as makeFacade, api } from '../../mcp/lang/modules/facade.mjs';
import { install as makeSet } from '../../mcp/lang/modules/set_layout.mjs';

const setLayout=makeSet({GtaError:Error}).globals.setLayout;
const facade=makeFacade({GtaError:Error,globals:{setLayout}}).globals.facade;
const model=(model,min,max)=>({model,source:'model',box:{min,max}});
const stone=model('stone_panel',[-.7,-.02,-.15],[1.3,.16,2.25]);
const glass=model('glass_panel',[-.8,-.08,-.2],[.7,.08,2.2]);
const beam=model('lintel_panel',[-.7,-.1,-.1],[1.7,.14,.35]);
const fixture={
  origin:[100,200,2],headingDeg:90,path:[[0,0],[12,0],[12,7]],
  assets:{stone,glass,beam},runs:[{
    pattern:['stone','glass'],endM:.3,heightBandM:[1.7,3.8],
    openings:[{name:'entry',fromM:4,widthM:2.4,heightM:2.35,depthM:1.8,lintel:['beam']}],
  },{pattern:['glass','stone'],startM:.3}],jointM:.05,clearanceM:.02,
};
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-8, a+' != '+b);

test('tiling preserves exact seams and portals, handles asymmetric pivots and exports portable rotated scenery',()=>{
  const r=facade.plan(fixture);
  assert.equal(r.state,'planned',JSON.stringify(r.set?.conflicts));
  assert.equal(r.set.state,'planned');
  assert.equal(r.visualConfirmed,null);
  assert.equal(r.worldClearance,null);
  assert.equal(r.executed,false);
  assert.equal(r.partCount,Object.keys(r.spec.props).length);
  for(const s of r.spans) {
    close(s.bays[0].fromM,s.fromM);
    close(s.bays.at(-1).toM,s.toM);
    s.bays.slice(1).forEach((v,i)=>close(v.fromM-s.bays[i].toM,fixture.jointM));
  }
  const header=r.spans.find(x=>x.kind==='lintel');
  close(header.bottomM,2.37);
  const a=r.set.marks[header.bays[0].name];
  close(a.pos[2]+a.box.min[2],4.37);
  const first=r.spans[0].bays[0], row=r.set.marks[first.name];
  close(row.pos[1]+row.box.min[0],200);
  const later=r.spans.find(s=>s.run===1).bays[0], corner=r.set.marks[later.name];
  close(corner.headingDeg,180);
  close(r.openings[0].toM,6.4);
  const portion=r.spec.keepOut[r.openings[0].keepOut];
  assert.deepEqual(portion.box.min,[0,-.9,0]);
  assert.deepEqual(portion.box.max,[2.4,.9,2.35]);
  const exported=setLayout.export(JSON.parse(JSON.stringify(r.spec)),{anchor:'facadeOrigin'});
  assert.equal(exported.ok,true,exported.reasons);
  const transferred=setLayout.rebase(r.spec,{anchor:'facadeOrigin',at:[300,450,9],yawDeg:0});
  assert.equal(transferred.plan.state,'planned');
  assert.equal(transferred.plan.marks[header.bays[0].name].headingDeg,0);
});

test('a repeating pattern continues past openings unless the scene author chooses a new phase',()=>{
  const p={origin:[0,0,0],path:[[0,0],[4.5,0]],jointM:0,clearanceM:0,
    assets:{stone,glass},runs:[{pattern:['stone','glass'],scaleRange:[1,1],
      openings:[{name:'gap',fromM:2,widthM:1,heightM:5}]}]};
  const a=facade.plan(p);
  assert.equal(a.state,'planned');
  assert.deepEqual(a.spans.map(s=>s.phase),[0,1]);
  assert.deepEqual(a.spans.map(s=>s.bays.map(b=>b.asset)),[['stone'],['glass']]);
  const restart=structuredClone(p);
  restart.runs[0].restartAfterOpening=true;
  const b=facade.plan(restart);
  assert.equal(b.state,'blocked');
  assert.equal(b.phase,'fill');
  assert.equal(b.failed.span,1);
  assert.equal(b.spec,null);
});

test('global part budget trades scale across spans rather than using the greedy counts',()=>{
  const p={origin:[0,0,0],path:[[0,0],[8.42,0]],assets:{stone},runs:[{pattern:['stone'],scaleRange:[.8,1.9],
    openings:[{name:'break',fromM:3.52,widthM:1.38,heightM:5}]}]};
  assert.equal(facade.plan(p).partCount,4);
  const small=facade.plan({...p,maxParts:3});
  assert.equal(small.partCount,3);
  assert.equal(small.state,'planned');
  assert.ok(small.spans.some(s=>s.n===1 && s.scale>1.5));
  const tooSmall=facade.plan({...p,maxParts:1});
  assert.equal(tooSmall.state,'blocked');
  assert.equal(tooSmall.phase,'fill');
});

test('tight corners and another run intruding into a portal fail global geometry',()=>{
  const p={origin:[0,0,0],path:[[0,0],[4,0],[4,4]],assets:{stone},runs:[{pattern:['stone']},{pattern:['stone']}]};
  const r=facade.plan(p);
  assert.equal(r.state,'blocked');
  assert.equal(r.phase,'geometry');
  assert.equal(r.spec,null);
  assert.ok(r.set.conflicts.some(c=>c.against));
  const safe=structuredClone(p);
  safe.runs[0].endM=.3;
  safe.runs[1].startM=.3;
  assert.equal(facade.plan(safe).state,'planned');
  const crossing=structuredClone(fixture);
  crossing.path=[[0,0],[12,0],[12,7],[5,-1]];
  crossing.runs.push({pattern:['stone'],startM:.3});
  const crossed=facade.plan(crossing);
  assert.equal(crossed.state,'blocked');
  assert.ok(crossed.set.conflicts.some(c=>c.keepOut==='portal1'),JSON.stringify(crossed.set.conflicts));
});

test('length, readability and structural assumptions are bounded, never auto-repaired',()=>{
  for(const mutate of [
    s=>{s.path[1]=s.path[0]},
    s=>{s.path[0]=[0,0,0]},
    s=>{s.assets.beam.box.scale=1},
    s=>{s.assets.beam.box.max[0]=s.assets.beam.box.min[0]},
    s=>{s.runs[0].pattern=['unavailable']},
    s=>{s.runs[0].phase=10},
    s=>{s.runs[0].openings[0].widthM=80},
    s=>{s.runs[0].openings.push({...s.runs[0].openings[0],name:'entry2',fromM:5})},
    s=>{s.jointM=0},
    s=>{s.maxParts=33},
  ]) {
    const s=structuredClone(fixture);
    mutate(s);
    assert.throws(()=>facade.plan(s),/facade:/);
  }
  const short=structuredClone(fixture);
  short.runs[0].heightBandM=[.9,1.1];
  assert.equal(facade.plan(short).state,'blocked');
  const estimate=structuredClone(fixture);
  estimate.assets.glass={source:'placeholder',label:'paper void',box:glass.box};
  const a=facade.plan(estimate).spec;
  assert.equal(setLayout.plan(JSON.parse(JSON.stringify(a))).ok,true);
  assert.equal(setLayout.export(a).state,'blocked');
});


test('a different bay count can avoid a corner clash without changing the route, opening or clearances',()=>{
  const thin=model('thin',[-1,-.11,0],[1,.11,2]);
  const thick=model('thick',[-1,-.6,0],[1,.6,2]);
  const r=facade.plan({origin:[0,0,0],path:[[0,0],[4,0],[4,4]],assets:{thin,thick},runs:[
    {pattern:['thin','thick'],scaleRange:[.61,1.99],endM:.05},{pattern:['thin'],startM:.2}]});
  assert.equal(r.state,'planned');
  assert.equal(r.investigated,2);
  assert.deepEqual(r.spans[0].bays.map(b=>b.asset),['thin','thick','thin']);
  assert.equal(r.set.conflictCount,0);
});

test('actual disconnected MCP discovers bent-facade preflight and passes a constructed spec to setLayout', {timeout:45_000},async()=>{
  const id='auteur-facade-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-absent');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    assert.ok((await call('help',{goal:'facade.plan'})).content[0].text.includes(api[0].sig));
    const r=await call('run',{code:'const draft=facade.plan('+JSON.stringify(fixture)+');'+
      'const rebased=setLayout.rebase(draft.spec,{anchor:"facadeOrigin",at:[201,105,4],yawDeg:-45});'+
      'const out=setLayout.export(rebased.spec,{name:"bent-gallery",anchor:"facadeOrigin"});'+
      'return {state:draft.state, rebased:rebased.plan.state, count:out.spec.parts.length, at:out.spec.at,'+
      'height:draft.openings[0].heightM, lintel:draft.openings[0].lintel, optical:draft.visualConfirmed};'});
    const t=r.content[0].text;
    assert.ok(!r.isError,t);
    assert.equal(r._meta.requests,0);
    const out=JSON.parse(t.slice(t.indexOf('=> ')+3,t.lastIndexOf('\n(')));
    assert.equal(out.state,'planned');
    assert.equal(out.rebased,'planned');
    assert.ok(out.count>=6 && out.count<=32);
    assert.equal(out.height,2.35);
    assert.equal(out.lintel,true);
    assert.equal(out.optical,null);
    assert.deepEqual(out.at,[201,105,4]);
  } finally { close(); }
});
