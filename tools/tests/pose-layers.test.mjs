import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {api,install,checks} from '../../mcp/lang/modules/pose_layers.mjs';

const ctx=new Proxy({GtaError:Error},{get(o,k){
  assert.equal(k,'GtaError');return o[k];
}});
const {poseLayers:{plan,at}}=install(ctx).globals;
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-8,x+' != '+y);
function scene(){
  const wave=joint=>({id:'wave',mode:'add',window:[160,360,760,960],
    joints:{[joint]:{keys:[[160,[0,0,40]],[960,[0,0,40]]]}}});
  return {durationMs:1200,joints:{
    root:{offset:[0,0,0]},upper:{parent:'root',offset:[0,0,1]},
    fore:{parent:'upper',offset:[.4,0,0]},tip:{parent:'fore',offset:[.35,0,0]},
  },guards:[{id:'keep-elbow',joint:'fore',fromMs:200,toMs:950,maxShiftM:.02}],
  candidates:[{id:'broad',layers:[wave('upper')]},{id:'small',layers:[wave('fore')]}]};
}
function layer(id,mode,angles,joint='root',gain=1,window=[0,200,1000,1200]){
  return {id,mode,window,joints:{[joint]:{gain,keys:[[window[0],angles],[window[3],angles]]}}};
}

test('a mask targeting only a parent can still violate a protected elbow position',()=>{
  const p=plan(scene());
  assert.equal(p.state,'planned');assert.equal(p.picked,'small');
  assert.equal(p.alternatives[0].witness.kind,'guard-position');
  assert.equal(p.alternatives[0].witness.joint,'fore');
  const a=at(p,420,['fore','tip']);
  assert.deepEqual(a.joints.fore.pos,[.4,0,1]);
  near(a.joints.tip.pos[0],.4+.35*Math.cos(40*Math.PI/180));
  near(a.joints.tip.pos[1],.35*Math.sin(40*Math.PI/180));
  assert.equal(a.sampledInPlan,false);
  assert.equal(at(p,360).sampledInPlan,true);
  assert.equal(p.runtimePose,null);
  assert.equal(p.visualConfirmed,null);
});

test('additive editing composes in declared order and overrides blend relative to the already-composited local pose',()=>{
  const s=scene();s.guards=[];
  s.candidates=[{id:'A',layers:[layer('pitch','add',[90,0,0]),layer('yaw','add',[0,0,90])]}];
  const a=at(plan(s),600).joints.tip.pos;
  s.candidates[0].layers.reverse();
  const b=at(plan(s),600).joints.tip.pos;
  near(a[0],0);near(a[1],-1);near(a[2],.75);
  near(b[0],1);near(b[1],.75);near(b[2],0);
  s.base={root:[[0,[0,0,45]],[1200,[0,0,45]]]};
  s.candidates[0].layers=[layer('blend','override',[0,0,-45],'root',.5)];
  const c=at(plan(s),600).joints.tip;
  near(c.pos[0],.75);near(c.pos[1],0);
  s.candidates[0].layers[0].mode='add';
  const d=at(plan(s),600).joints.tip;
  near(d.pos[0],.75*Math.cos(22.5*Math.PI/180));
  near(d.pos[1],.75*Math.sin(22.5*Math.PI/180));
});

test('position-only protection is intentionally different from orientation protection',()=>{
  const s=scene();
  s.candidates.shift();
  const a=plan(s);
  assert.equal(a.state,'planned');
  s.guards[0].maxTurnDeg=3;
  const b=plan(s);
  assert.equal(b.state,'blocked');
  assert.equal(b.alternatives[0].witness.kind,'guard-orientation');
});

test('an absolute world marker catches base body drift even with an empty overlay stack',()=>{
  const s=scene();s.guards=[{id:'keep',joint:'fore',fromMs:0,toMs:1200,maxShiftM:.04,point:[.4,0,1]}];
  s.body=[[0,[0,0,0],[0,0,0]],[1200,[.4,0,0],[0,0,0]]];
  s.candidates=[{id:'base',layers:[]}];
  const p=plan(s);
  assert.equal(p.state,'blocked');
  assert.equal(p.alternatives[0].witness.kind,'guard-position');
  delete s.guards[0].point;
  assert.equal(plan(s).state,'planned'); // only screens shifts caused by layers
});

test('author key times and envelope boundaries are checked even on a coarse regular grid',()=>{
  const s=scene();s.guards=[];s.stepMs=250;
  s.base={root:[[0,[0,0,0]],[130,[0,0,45]],[200,[0,0,0]],[1200,[0,0,0]]]};
  s.limits={root:{maxLocalDeg:30}};
  s.candidates=[{id:'base',layers:[]}];
  const p=plan(s);
  assert.equal(p.state,'blocked');
  assert.deepEqual(p.alternatives[0].witness.kind,'local-angle');
  assert.equal(p.alternatives[0].witness.atMs,130);
  near(p.alternatives[0].witness.actual,45);
  s.limits.root={maxRateDegPerS:280};
  const r=plan(s);
  assert.equal(r.alternatives[0].witness.kind,'sampled-local-rate');
});

test('ambiguous override has no arbitrary turn direction; an unscreened scrub may independently encounter it',()=>{
  const s=scene();s.guards=[];
  s.candidates=[{id:'ambiguous',layers:[layer('turn','override',[0,0,180])]}];
  const p=plan(s);
  assert.equal(p.state,'inconclusive');
  assert.equal(p.alternatives[0].witness.kind,'ambiguous-override');
  s.stepMs=250;s.candidates[0].layers[0].window=[0,25,1175,1200];
  const q=plan(s);
  assert.equal(q.state,'planned'); // no checked sample inside the short fades
  assert.equal(at(q,12.5).state,'inconclusive');
  assert.equal(at(q,25).state,'modeled');
});

test('reject invalid tracks, cycles and additive rotations crossing a quaternion branch',()=>{
  const s=scene();s.joints.upper.parent='fore';
  assert.throws(()=>plan(s),/cycle/);
  const a=scene();a.candidates[0].layers[0].joints.upper.keys=[[160,[0,0,170]],[960,[0,0,190]]];
  assert.throws(()=>plan(a),/additive branch/);
  const p=scene();p.candidates[0].layers[0].joints.head={keys:[[160,[0,0,0]],[960,[0,0,0]]]};
  assert.throws(()=>plan(p),/unknown joint/);
  let called=false;
  const x=scene();Object.defineProperty(x.joints.fore,'offset',{get(){called=true;}});
  assert.throws(()=>plan(x),/plain values/);
  assert.equal(called,false);
});

test('pose output remains measured only within the model and cannot change an original draft',()=>{
  const s=scene(),p=plan(s),a=at(p,430),x=a.joints.tip.pos[0];
  s.joints.tip.offset[0]=4;p.picked='broad';a.joints.tip.pos[0]=40;
  a.joints.fore.localQuatXYZW[3]=0;
  near(at(p,430).joints.tip.pos[0],x);
  assert.equal(at(p,430).state,'modeled');
  assert.equal(at(p,430).runtimePose,null);
  assert.throws(()=>at({...p},430),/original successful/);
  assert.throws(()=>at(p,430,['tip','tip']),/distinct/);
});

test('real disconnected MCP builds a protected virtual layer stack and scrubs an exact joint frame',async()=>{
  const key='auteur-pose-layers-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+key:join(tmpdir(),key);
  process.env.AUTEUR_DATA=join(tmpdir(),key+'-missing');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs?pose-layers');
  async function run(code) {
    const r=await call('run',{code});
    const tx=r.content.find(c=>c.type==='text').text;
    assert.ok(!r.isError,tx);
    assert.equal(r._meta.requests,0);
    assert.doesNotMatch(tx,/nested too deep|\(cut:/);
    return JSON.parse(tx.slice(tx.indexOf('=> ')+3,tx.lastIndexOf('\n(')));
  }
  try {
    const h=await call('help',{goal:'poseLayers.plan'});
    assert.match(h.content[0].text,/including parent motion/);
    assert.equal(await run(checks[0].code),true);
    const out=await run(api[1].example);
    assert.deepEqual(out.joints.fore.pos,[.4,0,1]);
    assert.ok(out.joints.tip.pos[1]>.22);
    assert.equal(out.sampledInPlan,false);
    assert.equal(out.runtimePose,null);
  } finally { close(); }
});
