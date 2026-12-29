// Fictional relative weights on supplied boxes; no game, actual material or environment data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { planBalance as plan } from '../../mcp/lang/modules/balance.mjs';

const slot='auteur-balance-'+randomUUID();
process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+slot:join(tmpdir(),slot);
process.env.AUTEUR_DATA=join(tmpdir(),slot+'-absent');
process.env.AUTEUR_BENCH='1';
const floor={z:0,rect:[-5,-5,5,5]};
const body=(x,y,z,half=.5,weight=1,yaw=0)=>({weight,box:{
  min:[-half,-.5,-.5],max:[half,.5,.5],frame:{pos:[x,y,z],rot:[0,0,yaw]},
}});
const two=()=>({
  floor,
  bodies:{base:body(0,0,.5),top:body(0,0,1.5)},
  supports:[['base','floor'],['top','base']],
  alternatives:[{id:'overhang',shifts:{top:[.6,0,0]}},{id:'centered',shifts:{}}],
});
const caveats=r=>{
  assert.equal(r.source,'supplied-fictional');
  assert.equal(r.executed,false);
  assert.equal(r.visualConfirmed,null);
  assert.equal(r.physicsConfirmed,null);
};

test('a contact can exist while the declared mass center has no equilibrium there',()=>{
  const s=two(),r=plan(s);
  assert.equal(r.state,'planned');
  assert.equal(r.chosen,'centered');
  assert.deepEqual(r.candidates,[
    {id:'overhang',state:'no-equilibrium',reason:'incompatible-contact-reactions'},
    {id:'centered',state:'balanced-model'},
  ]);
  assert.equal(r.reactions.find(x=>x.above==='top').loadFraction,.5);
  assert.equal(r.reactions.find(x=>x.above==='base').loadFraction,1);
  assert.deepEqual(s.bodies.top.box.frame.pos,[0,0,1.5]);
  caveats(r);
});

test('solve one shared reaction set across two supports instead of testing each support separately',()=>{
  const s={floor,
    bodies:{left:body(-1.4,0,.5,.4),right:body(1.4,0,.5,.4),bridge:body(0,0,1.5,2,2)},
    supports:[['left','floor'],['right','floor'],['bridge','left'],['bridge','right']]};
  const r=plan(s);
  assert.equal(r.state,'planned');
  const top=r.reactions.filter(x=>x.above==='bridge');
  assert.ok(top.every(x=>x.at && x.loadFraction>0));
  assert.ok(Math.abs(top.reduce((s,x)=>s+x.loadFraction,0)-.5)<1e-5);
  assert.ok(Math.abs(top.reduce((s,x)=>s+x.loadFraction*x.at[0],0))<1e-4);
  const a=plan({...s,supports:s.supports.slice(0,3)});
  assert.equal(a.state,'blocked');
  assert.equal(a.candidates[0].state,'no-equilibrium');
  assert.equal(Object.hasOwn(a,'reactions'),false);
});

test('a centered item and supporting platform can conflict globally once reactions reach a narrow base',()=>{
  const s={floor:{z:0,rect:[-.3,-1,.3,1]},
    bodies:{shelf:body(0,0,.5,1,1),statue:body(.8,0,1.5,.15,5)},
    supports:[['shelf','floor'],['statue','shelf']]};
  assert.equal(plan({...s,bodies:{shelf:s.bodies.shelf},supports:[s.supports[0]]}).state,'planned');
  const r=plan({...s,alternatives:[{id:'ornament-on-edge',shifts:{}},{id:'move-inward',shifts:{statue:[-.75,0,0]}}]});
  assert.equal(r.candidates[0].state,'no-equilibrium');
  assert.equal(r.chosen,'move-inward');
  assert.equal(r.reactions.find(x=>x.above==='statue').loadFraction,.83333);
  assert.ok(Math.abs(r.reactions.find(x=>x.below==='floor').at[0]-(.05*5/6))<1e-5);
});

test('geometric vetoes remain distinguishable from an infeasible load calculation',()=>{
  const s=two();
  const r=plan({...s,alternatives:[{id:'hovering',shifts:{top:[0,0,.02]}},
    {id:'through-base',shifts:{top:[0,0,-.3]}},{id:'no-patch',shifts:{top:[.99,0,0]}}]});
  assert.equal(r.state,'blocked');
  assert.deepEqual(r.candidates.map(c=>c.reason),['separated-support-planes','box-overlap','no-contact-after-inset']);
  assert.throws(()=>plan({...s,supports:[['base','floor'],['base','floor']]}),/duplicate support/);
  const a=two();a.bodies.top.box.frame.rot=[0,5,0];
  assert.throws(()=>plan(a),/yaw-only/);
});

test('phase I matches an independent two-contact centroid interval across many fictional COMs',()=>{
  for(let i=0;i<27;i++) {
    const x=-1.95+i*.15;
    const s={floor,
      bodies:{left:body(-1.25,0,.5,.45),right:body(1.25,0,.5,.45),beam:{...body(0,0,1.5,2,2),com:[x,0,0]}},
      supports:[['left','floor'],['right','floor'],['beam','left'],['beam','right']]};
    // An isolated top beam can assign nonnegative reactions anywhere in the
    // convex span of the two top contacts; the posts' whole feet are supported.
    const expected=Math.abs(x)<=1.25+.45-.02+1e-9;
    const r=plan(s);
    assert.equal(r.state,expected?'planned':'blocked','COM '+x);
    if(expected) assert.ok(r.maxEquationResidual<1e-6);
  }
  const massive=two(), a=plan(massive), p=[85000,-80000,77000];
  massive.floor={z:p[2],rect:floor.rect.map((x,i)=>x+p[i%2])};
  for(const b of Object.values(massive.bodies))b.box.frame.pos=b.box.frame.pos.map((v,k)=>v+p[k]);
  const b=plan(massive);
  assert.equal(b.state,a.state);
  assert.deepEqual(b.reactions.map(r=>r.loadFraction),a.reactions.map(r=>r.loadFraction));
});

test('reject unbounded or active data, and use only authored contacts',()=>{
  let called=0;
  assert.throws(()=>plan({get floor(){called++;return{};}}),/enumerable data/);
  assert.throws(()=>plan(new Proxy({},{ownKeys(){called++;return[];}})),/plain data/);
  assert.equal(called,0);
  const s=two();
  assert.throws(()=>plan({...s,alternatives:Array(9).fill({id:'all',shifts:{}})}),/1–8 authored/);
  assert.equal(plan({...s,supports:[['base','floor']]}).state,'blocked'); // the other prop's contact is not declared
});

test('MCP: a transferred double pedestal arrangement needs independent modeled reactions', {timeout:300000}, async()=>{
  const {call,close}=await import('../mcp-call.mjs');
  try {
    const help=await call('help',{goal:'balance.plan'});
    assert.match(help.content[0].text,/fictional props only/);
    const r=await call('run',{code:[
      'const toBox=m=>({source:"model",model:"stage-proxy",box:{min:[-m,-.5,-.5],max:[m,.5,.5]}})',
      'const spec={anchors:{deck:{pos:[10,20,3]}},assets:{ped:toBox(.4),wide:toBox(2)},props:{',
      'left:{asset:"ped",anchor:"deck",offset:[-1.4,0,.5]},right:{asset:"ped",anchor:"deck",offset:[1.4,0,.5]},',
      'bridge:{asset:"wide",anchor:"deck",offset:[0,0,1.5]}},clearanceM:0}',
      'const turn=setLayout.rebase(spec,{anchor:"deck",at:[50,60,3],yawDeg:90})',
      'const bodies=Object.fromEntries(Object.entries(turn.plan.marks).map(([id,m])=>[id,{weight:id==="bridge"?2:1,box:m.box}]))',
      'const supports=[["left","floor"],["right","floor"],["bridge","left"],["bridge","right"]]',
      'const a=balance.plan({floor:{z:3,rect:[45,55,55,65]},bodies,supports})',
      'const b=balance.plan({floor:{z:3,rect:[45,55,55,65]},bodies,supports:supports.slice(0,3)})',
      'return {layout:turn.plan.state,marks:turn.plan.marks.right.pos,two:a.state,one:b.state,',
      'crossbeam:a.reactions?.filter(x=>x.above==="bridge").map(x=>x.below),physics:a.physicsConfirmed,executed:a.executed}',
    ].join('\n')});
    const message=r.content.find(c=>c.type==='text').text;
    assert.ok(!r.isError,message);
    assert.equal(r._meta?.requests,0);
    const m=/^=> ([\s\S]*)\n\(\d+ ms; 0 request\(s\) to the game carrying 0 native call\(s\)\)$/.exec(message);
    assert.ok(m,message);
    assert.deepEqual(JSON.parse(m[1]),{layout:'planned',marks:[50,61.4,3.5],two:'planned',one:'blocked',
      crossbeam:['left','right'],physics:null,executed:false});
  } finally { close(); }
});
