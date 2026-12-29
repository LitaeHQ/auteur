import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {api,install} from '../../mcp/lang/modules/ground_fit.mjs';
import {install as makeLayout} from '../../mcp/lang/modules/set_layout.mjs';

const setLayout=makeLayout({GtaError:Error}).globals.setLayout;
const G=install({globals:{setLayout},GtaError:Error}).globals.groundFit;
const example=()=>Function('groundFit',api[0].example.replace('return p','return {terrain,layout}'))(G);
const flat=(w=5,stepM=1)=>({origin:[0,0],stepM,heights:Array.from({length:w},()=>Array(w).fill(0))});
const lowDeck=()=>({
  terrain:flat(),layout:{
    anchors:{deck:{pos:[0,0,0]}},
    assets:{base:{model:'platform_example',source:'model',box:{min:[-.35,-.35,0],max:[.35,.35,.15]}}},
    props:{platform:{asset:'base',anchor:'deck',offset:[0,0,0]}},clearanceM:.02,
  },anchor:'deck',candidates:[{xy:[2,2],yawDeg:0}],worldKeepOut:{},
  feet:{pad:{of:'platform',min:[-.04,-.04],max:[.04,.04],maxShimM:.5}},
});
const sloping=()=>{
  const ex=example();
  return {...ex,anchor:'deck',candidates:[{xy:[1.5,1.5],yawDeg:0},{xy:[1.5,1.5],yawDeg:90}],worldKeepOut:{},
    feet:{left:{of:'platform',min:[-.58,-.06],max:[-.48,.06],maxShimM:.3},
      right:{of:'platform',min:[.48,-.06],max:[.58,.06],maxShimM:.3}},
  };
};

test('reuses sample triangles to select a level cross-slope pose and ordinary set export',()=>{
  const s=sloping(), before=structuredClone(s);
  const p=G.plan(s);
  assert.equal(p.state,'planned');
  assert.equal(p.pick,1);
  assert.deepEqual(p.candidates.map(c=>c.datumZ),[.235,.21]);
  assert.deepEqual(p.candidates.map(c=>c.worstShimM),[.153,.084]);
  assert.deepEqual(p.footings[0].shimM,[.044,.084]);
  assert.equal(p.visualConfirmed,null);
  assert.deepEqual(s,before);
  const draft=G.layout(p);
  const pos=setLayout.plan(draft.spec).marks.platform.pos;
  assert.deepEqual(pos.slice(0,2),[1.5,1.5]);
  assert.ok(Math.abs(pos[2]-.21)<1e-8);
  assert.equal(setLayout.export(draft.spec).state,'ready');
  assert.throws(()=>G.layout({...p}),/original planned/);
  draft.spec.anchors.deck.pos[2]=8;
  assert.ok(Math.abs(G.layout(p).spec.anchors.deck.pos[2]-.21)<1e-8);
});

test('clips entire footprint, catching a rock beneath a clear row of four feet',()=>{
  const s=lowDeck();
  s.terrain=flat(9,.5);
  s.terrain.heights[4][4]=.42;
  s.layout.assets.base.box={min:[-1.2,-.6,0],max:[1.2,.6,.16]};
  s.feet=Object.fromEntries([[-1,-.28],[-1,.28],[1,-.28],[1,.28]].map(([x,y],i)=>['pad'+i,
    {of:'platform',min:[x-.05,y-.05],max:[x+.05,y+.05],maxShimM:.1}]));
  const r=G.plan(s);
  assert.equal(r.state,'blocked');
  assert.equal(r.candidates[0].reason,'incompatible-deck-band');
  assert.equal(r.candidates[0].minCause,'body:platform');
  assert.deepEqual(r.candidates[0].band,[.44,.09]);
  const keep=structuredClone(s);
  for(const f of Object.values(keep.feet)) f.maxShimM=.65;
  const repaired=G.plan(keep);
  assert.equal(repaired.candidates[0].datumZ,.44);
  assert.equal(repaired.footings[0].shimM[1],.45);
});

test('rotated, off-pivot scaled bounds meet an independently evaluated planar maximum',()=>{
  const s=lowDeck();
  s.terrain.heights=s.terrain.heights.map((row,y)=>row.map((_,x)=>.5+.04*x-.03*y));
  s.layout.assets.base.box={min:[-.4,-.3,-.08],max:[.6,.5,.15]};
  Object.assign(s.layout.props.platform,{scale:1.2,yawDeg:13});
  s.candidates[0].yawDeg=27;
  const r=G.plan(s);
  assert.equal(r.state,'planned');
  const radians=40*Math.PI/180;
  const projected=[[-.48,-.36],[-.48,.6],[.72,-.36],[.72,.6]].map(([x,y])=>{
    const wx=2+x*Math.cos(radians)-y*Math.sin(radians);
    const wy=2+x*Math.sin(radians)+y*Math.cos(radians);
    return .5+.04*wx-.03*wy;
  });
  const expected=Math.max(...projected)+.02+.096;
  assert.ok(Math.abs(r.candidates[0].datumZ-expected)<1e-8);
  assert.equal(r.pick,0);
});

test('does not fill missing triangles or grids outside supplied coverage',()=>{
  const s=lowDeck();
  s.terrain.heights[2][2]=null;
  assert.equal(G.plan(s).state,'inconclusive');
  assert.equal(G.plan(s).candidates[0].reason,'missing-terrain');
  assert.ok(G.plan(s).candidates[0].triangle);
  s.candidates.push({xy:[1,3],yawDeg:0});
  const withOther=G.plan(s);
  assert.equal(withOther.state,'planned');
  assert.equal(withOther.pick,1);
  assert.equal(withOther.complete,false);
  s.candidates=[{xy:[.2,.2],yawDeg:0}];
  const outside=G.plan(s);
  assert.equal(outside.state,'inconclusive');
  assert.equal(outside.candidates[0].reason,'outside-grid');
});

test('chooses the lowest feasible elevation above an absolute obstruction when allowed by shims',()=>{
  const s=lowDeck();
  s.worldKeepOut.pipe={pos:[2,2,.12],box:{min:[-.12,-.12,0],max:[.12,.12,.12]}};
  const p=G.plan(s);
  assert.equal(p.state,'planned');
  assert.equal(p.candidates[0].datumZ,.26);
  assert.ok(setLayout.plan(G.layout(p).spec).ok);
  s.worldKeepOut.nearby={pos:[2,2,.3],box:{min:[-.12,-.12,0],max:[.12,.12,.08]}};
  const more=G.plan(s);
  assert.equal(more.candidates[0].datumZ,.4);
  s.feet.pad.maxShimM=.30;
  const blocked=G.plan(s);
  assert.equal(blocked.state,'blocked');
  assert.equal(blocked.candidates[0].reason,'destination-obstacles');
  assert.equal(blocked.candidates[0].firstExclusion.keepOut,'pipe');
});

test('uses actual diagonal XY distance and vertical separation together for a nearby box',()=>{
  const s=lowDeck();
  s.layout.clearanceM=.05;
  s.worldKeepOut.bolt={pos:[2.38,2,-.15],box:{min:[0,-.05,0],max:[.05,.05,.22]}};
  const p=G.plan(s);
  assert.equal(p.state,'planned');
  assert.equal(p.candidates[0].datumZ,.11); // top .07 + sqrt(.05²-.03²)
  assert.ok(setLayout.plan(G.layout(p).spec).ok);
  s.terrain.heights=s.terrain.heights.map((row,i)=>row.map((_,j)=>j*.5+i*.1));
  assert.equal(G.plan(s).candidates[0].reason,'foot-relief-or-slope');
});

test('rejects invented ground feet on components supported by another prop, and explicit old keep-outs are replaced',()=>{
  const s=lowDeck();
  s.layout.keepOut={old:{pos:[0,0,0],box:{min:[-.3,-.3,0],max:[.3,.3,1]}}};
  assert.equal(setLayout.plan(s.layout).ok,false);
  const p=G.plan(s);
  assert.equal(p.state,'planned');
  assert.deepEqual(G.layout(p).spec.keepOut,{});
  assert.throws(()=>G.plan({...s,worldKeepOut:undefined}),/explicitly supply/);
  const invalid=lowDeck();
  invalid.layout.assets.lamp={source:'placeholder',box:{min:[-.15,-.15,0],max:[.15,.15,.22]}};
  invalid.layout.props.light={asset:'lamp',anchor:'deck',offset:[0,0,0],on:'platform'};
  invalid.feet.pad.of='light';
  assert.throws(()=>G.plan(invalid),/unsupported layout prop/);
  const sparse=lowDeck();
  sparse.terrain.heights[2]=[0,0,,0,0];
  assert.throws(()=>G.plan(sparse),/rectangular scout-style/);
});

test('normal disconnected MCP imports scout rows and exports a checked modeled prefab draft',{timeout:300000},async()=>{
  const name='auteur-ground-fit-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+name:join(tmpdir(),name);
  process.env.AUTEUR_DATA=join(tmpdir(),name+'-absent');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    assert.match((await call('help',{goal:'groundFit.plan'})).content[0].text,/groundFit\.plan/);
    const r=await call('run',{code:`
      const s=${JSON.stringify(sloping())};
      const scoutData=scout.plan(s.terrain.heights,{origin:s.terrain.origin,stepM:s.terrain.stepM});
      const p=groundFit.plan({...s,terrain:{origin:scoutData.origin,stepM:scoutData.stepM,heights:scoutData.heights}});
      if(p.state!=='planned') return p;
      const model=groundFit.layout(p);
      const exported=setLayout.export(model.spec);
      return {fit:p.state,patches:scoutData.patches.length,pick:p.pick,export:exported.state,
        at:exported.spec.at,heading:exported.spec.heading,proof:model.worldClearance};
    `});
    const text=r.content[0].text;
    assert.equal(!!r.isError,false,text);
    assert.equal(r._meta.requests,0);
    const o=JSON.parse(text.slice(text.indexOf('=> ')+3,text.lastIndexOf('\n(')));
    assert.deepEqual({...o,patches:o.patches>0},{fit:'planned',patches:true,pick:1,export:'ready',
      at:[1.5,1.5,.21],heading:90,proof:null});
  } finally { close(); }
});
