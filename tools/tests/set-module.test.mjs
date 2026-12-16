import test from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { api,install } from '../../mcp/lang/modules/set_module.mjs';
import { install as layoutInstall } from '../../mcp/lang/modules/set_layout.mjs';

const ctx={GtaError:Error};
const {setModule}=install(ctx).globals,{setLayout}=layoutInstall(ctx).globals;
const copy=o=>structuredClone(o),near=(a,b)=>a.forEach((v,i)=>assert.ok(Math.abs(v-b[i])<1e-7,v+' != '+b[i]));
const origin={anchors:{deck:{pos:[10,20,3],yawDeg:90},other:{from:'deck',offset:[0,0,0],yawDeg:-90}},
  assets:{
    base:{model:'plinth',source:'model',box:{min:[-.4,-.35,0],max:[.4,.35,1]}},
    vase:{model:'vase',source:'estimate',box:{min:[-.07,-.07,-.1],max:[.07,.07,.45]}},
  },
  props:{
    plinth:{asset:'base',anchor:'deck',offset:[0,0,0],yawDeg:25},
    urn:{asset:'vase',anchor:'other',offset:[-.1,.1,0],on:'plinth',insetM:.01},
    cup:{asset:'vase',anchor:'deck',offset:[-.15,-.1,0],on:'plinth',scale:.5},
    unrelated:{asset:'base',anchor:'deck',offset:[-4,0,0]},
  },
  keepOut:{
    aisle:{anchor:'other',offset:[-1,0,0],yawDeg:15,box:{min:[-.1,-.1,0],max:[.1,.1,2]}},
    fixed:{pos:[8,20,3],yawDeg:45,box:{min:[-.1,-.1,0],max:[.1,.1,1]}},
  },
};
function destAt(pos=[50,60,2],yawDeg=35){
  return {anchors:{base:{pos,yawDeg}},assets:{base:copy(origin.assets.base)},
    props:{still:{asset:'base',anchor:'base',offset:[-4,0,0]}}};
}
const extract=(o={})=>setModule.capture(origin,{anchor:'deck',roles:['urn'],scope:'stack',...o});

test('capture an entire touched support stack explicitly, omitting unrelated props and masks',()=>{
  const exact=setModule.capture(origin,{anchor:'deck',roles:['urn']});
  assert.equal(exact.state,'blocked');
  assert.equal(exact.reason,'missingSupports');
  assert.deepEqual(exact.missing,[{role:'urn',support:'plinth'}]);
  const a=extract({keepOut:['aisle']});
  assert.equal(a.state,'captured');
  assert.deepEqual(a.scope.added,['plinth','cup']);
  assert.deepEqual(a.omitted,{roles:['unrelated'],keepOut:['fixed']});
  const m=setLayout.plan(a.module.spec).marks;
  near(m.urn.pos,[.1,.1,1.1]);
  assert.equal(m.plinth.headingDeg,25);
  assert.equal(m.cup.scale,.5);
  assert.equal(a.worldClearance,null);assert.equal(a.visualConfirmed,null);assert.equal(a.executed,false);
  const c=setModule.capture(origin,{anchor:'deck',roles:['plinth']});
  assert.deepEqual(c.omitted.roles,['urn','cup','unrelated']);
});

test('selected world-fixed reserves require explicit consent before becoming portable',()=>{
  const no=extract({keepOut:['fixed']});
  assert.equal(no.reason,'fixedMaskNeedsConsent');
  const yes=extract({keepOut:['fixed'],freezeFixed:true});
  assert.deepEqual(yes.frozenFixed,['fixed']);
  const fence=yes.module.spec.keepOut.fixed;
  assert.equal(fence.anchor,'module');
  near(fence.offset,[0,2,0]);
  const appear=setModule.mount(yes.module,destAt(),{mounts:[{id:'one',anchor:'base'}]});
  assert.equal(appear.state,'mounted');
  assert.equal(appear.copies[0].masks.fixed,'one-fixed');
  near(appear.spec.keepOut['one-fixed'].offset,[0,2,0]);
});

test('two copies rotate both parent and local masks, reuse stock, and preserve the original set',()=>{
  const {module}=extract({keepOut:['aisle']});
  const dest=destAt();
  const r=setModule.mount(module,dest,{mounts:[{id:'show',anchor:'base',offset:[-1,0,0]},
    {id:'turn',anchor:'base',offset:[2,0,1],yawDeg:90}]});
  assert.equal(r.state,'mounted');
  assert.deepEqual(r.stock,{base:'base',vase:'vase'});
  assert.equal(Object.keys(r.spec.props).length,7);
  assert.equal(Object.keys(r.spec.anchors).length,1);
  assert.deepEqual(r.spec.props['turn-vase'],undefined);
  assert.equal(r.spec.props['turn-urn'].on,'turn-plinth');
  assert.equal(r.spec.props['turn-plinth'].yawDeg,115);
  assert.deepEqual(r.copies[1].masks,{aisle:'turn-aisle'});
  const old=setLayout.plan(dest),all=setLayout.plan(r.spec);
  near(old.marks.still.pos,all.marks.still.pos);
  near(r.spec.props['turn-urn'].offset,[1.9,.1,0]);
  near(r.spec.keepOut['turn-aisle'].offset,[1,0,1]);
  assert.equal(setLayout.export(r.spec,{anchor:'base',allowEstimates:true}).spec.parts.length,7);
  r.spec.assets.base.box.max[0]=10;
  assert.equal(dest.assets.base.box.max[0],.4);
  assert.equal(module.spec.assets.base.box.max[0],.4);
});

test('stock name collisions are aliased without changing existing recipient geometry',()=>{
  const {module}=extract();
  const dest=destAt();
  dest.assets.base.model='other_plinth';
  dest.assets.base.box.min[1]=-.2;
  const r=setModule.mount(module,dest,{mounts:[{id:'one',anchor:'base'}]});
  assert.equal(r.state,'mounted');
  assert.equal(r.stock.base,'moduleStock1');
  assert.equal(r.spec.props['one-plinth'].asset,'moduleStock1');
  assert.equal(r.spec.props.still.asset,'base');
  assert.equal(r.spec.assets.base.model,'other_plinth');
  assert.equal(r.spec.assets.moduleStock1.model,'plinth');
});

test('cross-copy collision and carried protected recess reject a combined draft',()=>{
  const {module}=extract({keepOut:['aisle']});
  const dest=destAt();
  const p=setModule.mount(module,dest,{mounts:[{id:'a',anchor:'base'},{id:'b',anchor:'base',offset:[.3,0,0]}]});
  assert.equal(p.reason,'mountedGeometry');
  assert.equal(p.spec,null);
  assert.ok(p.conflicts.some(c=>c.prop.startsWith('a-')||c.prop.startsWith('b-')));
  dest.props.trespass={asset:'base',anchor:'base',offset:[0,1,0]};
  assert.equal(setLayout.plan(dest).ok,true);
  const q=setModule.mount(module,dest,{mounts:[{id:'c',anchor:'base'}]});
  assert.equal(q.reason,'mountedGeometry');
  assert.ok(q.conflicts.some(c=>c.keepOut==='c-aisle'));
});

test('full portable identity survives JSON and detects a stale edited module',()=>{
  const m=JSON.parse(JSON.stringify(extract({keepOut:['aisle']}).module));
  const options={mounts:[{id:'fresh',anchor:'base'}]};
  assert.equal(setModule.mount(m,destAt(),options).state,'mounted');
  m.spec.props.plinth.offset[0]+=.01;
  assert.throws(()=>setModule.mount(m,destAt(),options),/recapture/);
});

test('module clearance cannot be silently reduced and existing recipient masks remain world-fixed',()=>{
  const s=copy(origin);s.clearanceM=.15;
  const a=setModule.capture(s,{anchor:'deck',roles:['plinth']});
  assert.equal(a.state,'captured');
  const m=a.module;
  const dest=destAt();
  dest.keepOut={worldFixed:{pos:[100,100,3],box:{min:[0,0,0],max:[.1,.1,1]}}};
  const pass=setModule.mount(m,dest,{mounts:[{id:'one',anchor:'base'}]});
  assert.equal(pass.clearanceM,.15);
  near(pass.spec.keepOut.worldFixed.pos,[100,100,3]);
  dest.props.second={...dest.props.still,offset:[-3.1,0,0]};
  assert.equal(setLayout.plan(dest).ok,true);
  const incomplete=setModule.mount(m,dest,{mounts:[{id:'one',anchor:'base'}]});
  assert.equal(incomplete.reason,'mountedGeometry');
  assert.equal(incomplete.clearanceM,.15);
});

test('namespace, author options and capacity limits are guarded conservatively',()=>{
  const m=extract().module;
  const dest=destAt();dest.props['one-plinth']={...dest.props.still,offset:[-8,0,0]};
  const a=setModule.mount(m,dest,{mounts:[{id:'one',anchor:'base'}]});
  assert.equal(a.reason,'roleName');
  assert.throws(()=>setModule.mount(m,dest,{mounts:[{id:'X',anchor:'base'},{id:'x',anchor:'base'}]}),/distinct/);
  assert.throws(()=>setModule.mount(m,dest,{mounts:[{id:'go',anchor:'missing'}]}),/destination anchor/);
  assert.throws(()=>extract({scope:'unsafe'}),/scope/);
  const many=destAt();
  many.props=Object.fromEntries(Array.from({length:31},(_,i)=>['rack'+i,{...many.props.still,offset:[i*2,0,0]}]));
  const large=setModule.mount(m,many,{mounts:[{id:'one',anchor:'base',offset:[-8,0,0]}]});
  assert.equal(large.reason,'destinationCapacity');
});

test('real disconnected MCP captures one supported motif and mounts two copies with no addon requests',{timeout:45_000},async()=>{
  const id='auteur-set-module-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try{
    for(const {name,sig} of api){
      const h=(await call('help',{goal:name})).content[0].text;
      assert.ok(h.includes(sig),h.slice(0,500));
    }
    const r=await call('run',{code:'const s='+JSON.stringify(origin)+',d='+JSON.stringify(destAt())+';\n'+
      'const c=setModule.capture(s,{anchor:"deck",roles:["urn"],scope:"stack",keepOut:["aisle"]});'+
      'const p=setModule.mount(c.module,d,{mounts:[{id:"l",anchor:"base",offset:[-1,0,0]},{id:"r",anchor:"base",offset:[2,0,1],yawDeg:90}]});'+
      'const e=setLayout.export(p.spec,{anchor:"base",allowEstimates:true});'+
      'return {mode:p.state,extra:c.scope.added,copies:p.copies.length,parts:e.spec.parts.length,visual:p.visualConfirmed};'});
    const msg=r.content[0].text;
    assert.ok(!r.isError,msg);
    assert.equal(r._meta.requests,0);
    const out=JSON.parse(msg.slice(msg.indexOf('=> ')+3,msg.lastIndexOf('\n(')));
    assert.deepEqual(out,{mode:'mounted',extra:['plinth','cup'],copies:2,parts:7,visual:null});
  }finally{close();}
});
