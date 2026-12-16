import test from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { api,install } from '../../mcp/lang/modules/set_mirror.mjs';
import { install as layoutInstall } from '../../mcp/lang/modules/set_layout.mjs';

const ctx={GtaError:Error};
const {setMirror}=install(ctx).globals,{setLayout}=layoutInstall(ctx).globals;
const clone=x=>structuredClone(x),near=(a,b)=>a.forEach((v,i)=>assert.ok(Math.abs(v-b[i])<1e-7,v+' != '+b[i]));
const scene={anchors:{deck:{pos:[10,20,3],yawDeg:90},other:{from:'deck',offset:[0,0,0],yawDeg:-90}},
  assets:{
    base:{model:'leftPlinth',source:'model',box:{min:[-.2,-.4,0],max:[1,.4,1]}},
    vase:{model:'vase',source:'estimate',box:{min:[-.07,-.07,-.1],max:[.07,.07,.45]}},
  },
  props:{
    stand:{asset:'base',anchor:'deck',offset:[-1,0,0],yawDeg:20,scale:1.2},
    urn:{asset:'vase',anchor:'other',offset:[-.15,-.7,0],on:'stand',insetM:.01},
  },
  keepOut:{local:{anchor:'other',offset:[-2,0,0],yawDeg:17,
    box:{min:[-.1,-.1,0],max:[.2,.1,2]}}},
};
const options={anchor:'deck',stock:{
  base:{counterpart:{model:'rightPlinth',source:'model',box:{min:[-1,-.4,0],max:[.2,.4,1]}}},
  vase:{symmetric:true},
}};

test('mirrors rotated anchors, proper yaw, carried reserve geometry and support without negative scale',()=>{
  const r=setMirror.plan(scene,options);
  assert.equal(r.state,'mirrored');
  assert.equal(r.visualConfirmed,null);assert.equal(r.worldClearance,null);assert.equal(r.executed,false);
  const old=setLayout.plan(scene),mirrored=setLayout.plan(r.spec);
  near(mirrored.marks.stand.pos,[10,21,3]);
  near(mirrored.marks.urn.pos,[9.85,20.7,4.3]);
  assert.equal(mirrored.marks.stand.headingDeg,70);
  assert.equal(mirrored.marks.stand.scale,1.2);
  assert.equal(mirrored.marks.stand.model,'rightPlinth');
  assert.equal(mirrored.marks.urn.on,'stand');
  assert.equal(mirrored.marks.urn.headingDeg,180);
  assert.equal(r.spec.keepOut.local.yawDeg,343);
  near(r.spec.keepOut.local.box.min,[-.2,-.1,0]);
  assert.equal(setMirror.check(scene,options,r.spec).state,'checked');
  assert.equal(setLayout.export(r.spec,{anchor:'deck',allowEstimates:true}).spec.parts.length,2);
  assert.equal(old.marks.stand.model,scene.assets.base.model);
});

test('supplied handed counterpart may have an off-centre pivot only when explicitly aligned',()=>{
  const q=clone(options);
  q.stock.base.counterpart.box={min:[-.6,-.4,-.15],max:[.6,.4,.85]};
  const a=setMirror.plan(scene,q);
  assert.equal(a.state,'blocked');
  assert.ok(a.issues.some(i=>i.kind==='cornerDrift'||i.kind==='layout'));
  q.stock.base.pivot='alignBounds';
  const b=setMirror.plan(scene,q);
  assert.equal(b.state,'mirrored');
  const role=b.roles.find(r=>r.name==='stand');
  assert.ok(Math.abs(role.pivotShiftM-1.2*Math.hypot(.4,.15))<1e-7);
  assert.ok(role.maxCornerM<1e-7);
  near(setLayout.plan(b.spec).marks.urn.pos,[9.85,20.7,4.3]);
});

test('double mirror using reverse stock recovers original world boxes and preserves support graph',()=>{
  const a=clone(options);a.stock.base.pivot='alignBounds';
  a.stock.base.counterpart.box={min:[-.6,-.4,-.15],max:[.6,.4,.85]};
  const x=setMirror.plan(scene,a);
  const reverse=clone(options);reverse.stock.base={counterpart:scene.assets.base,pivot:'alignBounds'};
  const y=setMirror.plan(x.spec,reverse);
  assert.equal(y.state,'mirrored');
  const before=setLayout.plan(scene),after=setLayout.plan(y.spec);
  for(const name of Object.keys(before.marks)){
    near(after.marks[name].pos,before.marks[name].pos);
    near(after.marks[name].box.min,before.marks[name].box.min);
    assert.equal(after.marks[name].headingDeg,before.marks[name].headingDeg);
    assert.equal(after.marks[name].on,before.marks[name].on);
  }
  near(y.spec.keepOut.local.offset,scene.keepOut.local.offset);
});

test('world-fixed constraints must be explicitly replaced, not silently reflected or discarded',()=>{
  const q=clone(scene);
  q.keepOut.absolute={pos:[20,20,3],yawDeg:45,box:{min:[-.1,-.1,0],max:[.1,.1,1]}};
  assert.equal(setMirror.plan(q,options).reason,'worldMasksNeedReplacement');
  const b={...options,worldKeepOut:{absolute:q.keepOut.absolute}};
  const p=setMirror.plan(q,b);
  assert.equal(p.state,'mirrored');
  near(p.spec.keepOut.absolute.pos,[20,20,3]);
  const c={...options,worldKeepOut:{hit:{pos:[10,21,3.2],box:{min:[-.1,-.1,0],max:[.1,.1,.3]}}}};
  const r=setMirror.plan(q,c);
  assert.equal(r.state,'blocked');
  assert.ok(r.conflicts.some(x=>x.keepOut==='hit'));
  assert.equal(setMirror.plan(q,{...options,worldKeepOut:{}}).replacedWorldMasks[0],'absolute');
});

test('stock declaration and independent corner checks catch unsafe reuse, rotations and stale reserves',()=>{
  const missing=setMirror.plan(scene,{...options,stock:{vase:{symmetric:true}}});
  assert.equal(missing.reason,'stockMissing');
  const symmetric=setMirror.plan(scene,{...options,stock:{base:{symmetric:true},vase:{symmetric:true}}});
  assert.equal(symmetric.state,'blocked');
  assert.ok(symmetric.issues.some(x=>x.kind==='cornerDrift'));
  const ready=setMirror.plan(scene,options);
  const moved=clone(ready.spec);moved.props.stand.offset[0]+=.01;
  const r=setMirror.check(scene,options,moved);
  assert.ok(r.issues.some(x=>x.kind==='scope'));
  assert.ok(r.issues.some(x=>x.kind==='cornerDrift'));
  const noReserve=clone(ready.spec);delete noReserve.keepOut.local;
  assert.equal(setMirror.check(scene,options,noReserve).state,'blocked');
  assert.throws(()=>setMirror.check(scene,options),/proposed layout/);
});

test('counterpart tolerance gates a similar but differently sized stock box',()=>{
  const b=clone(options);
  b.stock.base.counterpart.box.max[0]+=.012;
  const a=setMirror.plan(scene,b);
  assert.equal(a.state,'blocked');
  assert.ok(a.issues.some(x=>x.kind==='cornerDrift'));
  b.tolM=.02;
  const c=setMirror.plan(scene,b);
  assert.equal(c.state,'mirrored');
  assert.ok(c.roles[0].maxCornerM>.014&&c.roles[0].maxCornerM<.015);
});

test('malformed handedness, extra mapping, and invalid reserve declarations fail closed',()=>{
  for(const f of [
    q=>q.stock.base.symmetric=true,q=>q.stock.other={symmetric:true},
    q=>q.stock.base.counterpart.box.min=[3,0,0],q=>q.stock.base.pivot='stretch',
    q=>q.anchor='missing',q=>q.tolM=1,q=>q.worldKeepOut={local:{pos:[0,0,0],box:{min:[0,0,0],max:[1,1,1]}}},
  ]){
    const q=clone(options);f(q);
    assert.throws(()=>setMirror.plan(scene,q),/setMirror/);
  }
});

test('real disconnected MCP builds, rechecks and exports a mirrored supplied set',{timeout:45_000},async()=>{
  const id='auteur-set-mirror-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try{
    for(const {name,sig} of api){
      const h=(await call('help',{goal:name})).content[0].text;
      assert.ok(h.includes(sig),h.slice(0,500));
    }
    const r=await call('run',{code:'const s='+JSON.stringify(scene)+',o='+JSON.stringify(options)+';\n'+
      'const p=setMirror.plan(s,o),c=setMirror.check(s,o,p.spec); const e=setLayout.export(p.spec,{anchor:"deck",allowEstimates:true});'+
      'return {mode:p.state,verified:c.state,model:c.roles[0].model,parts:e.spec.parts.length,visual:p.visualConfirmed};'});
    const msg=r.content[0].text;
    assert.ok(!r.isError,msg);
    assert.equal(r._meta.requests,0);
    const out=JSON.parse(msg.slice(msg.indexOf('=> ')+3,msg.lastIndexOf('\n(')));
    assert.deepEqual(out,{mode:'mirrored',verified:'checked',model:'rightPlinth',parts:2,visual:null});
  }finally{close();}
});
