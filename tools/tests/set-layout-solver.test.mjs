import assert from 'node:assert/strict';
import test from 'node:test';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { install as layout } from '../../mcp/lang/modules/set_layout.mjs';
import { install } from '../../mcp/lang/modules/set_layout_solver.mjs';

const setLayout=layout({GtaError:Error}).globals.setLayout;
Object.assign(setLayout,install({GtaError:Error,globals:{setLayout}}).into.setLayout);
const solve=setLayout.solve;
const box=(model,h=.5,w=.5)=>({model,source:'model',box:{min:[-w,-w,0],max:[w,w,h]}});
const scene={anchors:{floor:{pos:[0,0,1]}},assets:{
  inset:box('thin_stand',.75,.3),wide:box('wide_stand',1.25,.8),shell:box('display_shell'),
  blue:box('blue_panel'),amber:box('amber_panel'),
},clearanceM:.1};
const p=(asset,x,y=0,more={})=>({asset,anchor:'floor',offset:[x,y,0],...more});
const c=(id,prop,cost=0)=>({id,prop,cost});
const paired={choices:{
  relief:[c('preferred',p('shell',0)),c('alternate',p('shell',3),4)],
  prop:[c('preferred',p('blue',0)),c('alternative',p('amber',.2),1)],
}};

test('find a full set after the cheapest first prop blocks every next option',()=>{
  const r=solve(scene,paired);
  assert.equal(r.state,'planned');
  assert.equal(r.cost,4);
  assert.deepEqual(Object.fromEntries(Object.entries(r.selection).map(([k,v])=>[k,v.id])),
    {relief:'alternate',prop:'preferred'});
  assert.equal(r.proof.optimal,true);
  assert.ok(r.proof.geometryRejected>0);
  assert.equal(setLayout.plan(r.spec).ok,true);
  assert.equal(r.worldClearance,null);
  assert.equal(r.visualConfirmed,null);
  assert.deepEqual(Object.keys(r.spec.assets).sort(),['blue','shell']);
  assert.deepEqual(solve(scene,{choices:Object.fromEntries(Object.entries(paired.choices).reverse())}).selection,r.selection);
});

test('inventory counts fixed props and alternate models; support is solved parent before child',()=>{
  const fixed={...scene,props:{existing:p('blue',8)}};
  const result=solve(fixed,{choices:{
    base:[c('narrow',p('inset',0)),c('broad',p('wide',0),2)],
    vessel:[c('preferred',p('blue',0,0,{on:'base',insetM:.1})),c('replacement',p('amber',0,0,{on:'base',insetM:.1}),1)],
  },inventory:{blue:1}});
  assert.equal(result.state,'planned',result.reason);
  assert.equal(result.cost,3);
  assert.equal(result.selection.base.id,'broad');
  assert.equal(result.selection.vessel.id,'replacement');
  assert.equal(result.proof.stockRejected>0,true);
  assert.equal(setLayout.plan(result.spec).marks.vessel.pos[2],2.25);
  const none=solve(fixed,{...paired,inventory:{blue:0}});
  assert.equal(none.reason,'fixed_inventory_exceeded');
  assert.equal(none.spec,null);
});

test('bounded work differentiates a partial winner, no examined solution, and a proved miss',()=>{
  const request={choices:{
    a:[c('near',p('blue',0)),c('far',p('blue',3),1)],
    b:[c('near',p('amber',0)),c('far',p('amber',7),10)],
  }};
  const partial=solve(scene,{...request,maxChecks:3});
  assert.equal(partial.state,'partial');
  assert.equal(partial.cost,10);
  assert.equal(partial.proof.optimal,false);
  assert.equal(setLayout.plan(partial.spec).ok,true);
  const exhausted=solve(scene,{...request,maxChecks:1});
  assert.equal(exhausted.state,'budget_exhausted');
  assert.equal(exhausted.spec,null);
  const optimum=solve(scene,request);
  assert.equal(optimum.cost,1);
  assert.equal(optimum.proof.optimal,true);
  const impossible=solve(scene,{choices:{a:[request.choices.a[0]],b:[request.choices.b[0]]}});
  assert.equal(impossible.state,'blocked');
  assert.equal(impossible.spec,null);
  assert.equal(impossible.proof.exhausted,false);
});

test('reject hidden malformed options, incompatible support references and cyclic choices',()=>{
  assert.throws(()=>solve(scene,{choices:{one:[c('works',p('blue',0)),c('hidden',p('missing',0),100)]}}),/unknown asset/);
  assert.throws(()=>solve(scene,{choices:{one:[c('one',p('blue',0,0,{on:'two'}))],
    two:[c('two',p('shell',0,0,{on:'one'}))]}}),/acyclic/);
  assert.throws(()=>solve(scene,{choices:{one:[c('fixed',p('blue',0)),c('upper',p('blue',0,0,{on:'two'}))],
    two:[c('two',p('shell',0))]}}),/same support/);
  assert.throws(()=>solve(scene,{...paired,inventory:{bad:1}}),/inventory/);
  assert.throws(()=>solve(scene,{choices:{one:[,]}}),/option ids/);
});

test('scores agree with independently enumerating complete layouts and stock',()=>{
  for (let seed=0;seed<25;seed++) {
    const choices=Object.fromEntries(['a','b','c'].map((name,i)=>[name,Array.from({length:3},(_,j)=>
      c('p'+j,p((seed+i+j)%3?'blue':'amber',((seed*13+i*11+j*5)%11)*.4), (i+j*3+seed)%7))]));
    let expected=Infinity;
    for (const a of choices.a) for (const b of choices.b) for (const c of choices.c) {
      if ([a,b,c].filter(o=>o.prop.asset==='blue').length>2) continue;
      const r=setLayout.plan({...scene,props:{a:a.prop,b:b.prop,c:c.prop}});
      if (r.ok) expected=Math.min(expected,a.cost+b.cost+c.cost);
    }
    const result=solve(scene,{choices,inventory:{blue:2}});
    assert.equal(result.state,Number.isFinite(expected)?'planned':'blocked','seed '+seed);
    assert.equal(result.cost,Number.isFinite(expected)?expected:null,'seed '+seed);
  }
});

test('a solver draft never carries clearance past a world keep-out during transfer',()=>{
  const solved=solve(scene,paired);
  const mapped=setLayout.rebase(solved.spec,{anchor:'floor',at:[30,40,2],yawDeg:90});
  assert.equal(mapped.plan.ok,true);
  const blocked=setLayout.rebase(solved.spec,{anchor:'floor',at:[30,40,2],yawDeg:90,
    worldKeepOut:{door:{pos:[30,43,2],box:{min:[-.8,-.8,0],max:[.8,.8,1]}}}});
  assert.equal(blocked.plan.ok,false);
  assert.equal(setLayout.export(blocked.spec,{anchor:'floor'}).state,'blocked');
  assert.equal(solved.worldClearance,null);
});

test('real disconnected MCP transfers the solved set between stages and prepares a prefab input', {timeout:300000}, async()=>{
  const name='set-solver-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+name:join(tmpdir(),name);
  process.env.AUTEUR_DATA=join(tmpdir(),name+'-absent');
  process.env.AUTEUR_BENCH='1';
  const client=await import('../mcp-call.mjs');
  try {
    const help=await client.call('help',{goal:'setLayout.solve'});
    assert.match(help.content[0].text,/maxChecks/);
    const r=await client.call('run',{code:`
      const fit=setLayout.solve(${JSON.stringify(scene)},${JSON.stringify(paired)});
      const moved=setLayout.rebase(fit.spec,{anchor:"floor",at:[30,40,2],yawDeg:90});
      const prefab=setLayout.export(moved.spec,{anchor:"floor",name:"gallery"});
      return [fit.state,fit.proof.optimal,fit.selection.relief.id,moved.plan.marks.relief.pos,
        prefab.state,prefab.spec.parts.length,prefab.visualConfirmed];`});
    const message=r.content[0].text;
    assert.equal(!!r.isError,false,message);
    assert.equal(r._meta.requests,0);
    assert.match(message,/=> \["planned",true,"alternate",\[30,43,2\],"ready",2,null\]/);
  } finally { client.close(); }
});
