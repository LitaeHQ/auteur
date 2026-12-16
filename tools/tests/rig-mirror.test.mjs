import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {install} from '../../mcp/lang/modules/rig_mirror.mjs';
const a=install({GtaError:Error}).globals.rigMirror;
const near=(x,y,n=1e-6)=>assert.ok(Math.abs(x-y)<n,x+' vs '+y);
const ax=(i,d)=>{const a=d*Math.PI/360,q=[0,0,0,Math.cos(a)];q[i]=Math.sin(a);return q;};
const eqQuat=(a,b)=>{near(Math.abs(a.reduce((z,x,i)=>z+x*b[i],0)),1);};
function spec(){
  return {rig:{pelvis:{parent:null},left:{parent:'pelvis',offset:[-.2,0,0],restQuat:ax(2,45)},
    right:{parent:'pelvis',offset:[.2,0,0]},leftTip:{parent:'left',offset:[-.3/Math.sqrt(2),.3/Math.sqrt(2),0]},
    rightTip:{parent:'right',offset:[.3,0,0]}},
    pairs:[['left','right'],['leftTip','rightTip']],
    frames:[{atS:0,root:[1,0,0],rotations:{}},{atS:1,root:[1,0,0],rotations:{left:ax(1,45)}}]};
}

test('reflects both sides through distinct bind axes and audits actual reconstructed FK',()=>{
  const s=spec(),p=a.plan(s);assert.equal(p.state,'planned');near(p.audit.maxPositionErrorM,0);
  const x=a.at(p,1);near(x.root[0],-1);assert.equal(x.targets.rightTip.sourceJoint,'leftTip');
  const C=Math.cos(Math.PI/4),dst=x.targets.rightTip.worldPosition;
  near(dst[0],-.8+.15*(1+C));near(dst[1],.15*(1-C));near(dst[2],.15);
  assert.equal(x.runtimeContact,null);assert.equal(p.audit.betweenKeys,null);
  assert.notDeepEqual(x.targets.right.localDeltaXYZW,s.frames[1].rotations.left);
});

test('mirrors an axial vector rather than incorrectly reflecting quaternion components as polar vectors',()=>{
  const s=spec();s.frames=[{atS:0,root:[2,1,0],rotations:{pelvis:ax(2,30)}}];
  const p=a.plan(s);assert.equal(p.state,'planned');
  const x=a.keys(p).frames[0];assert.deepEqual(x.root,[-2,1,0]);eqQuat(x.rotations.pelvis,ax(2,-30));
});

test('a translated diagonal reflection plane is independent of root-neutral rig dimensions',()=>{
  const s={rig:{root:{parent:null},left:{parent:'root',offset:[-.2,-.2,0]},right:{parent:'root',offset:[.2,.2,0]}},
    pairs:[['left','right']],plane:{origin:[1,1,0],normal:[1,1,0]},
    frames:[{atS:0,root:[3,2,1],rotations:{root:ax(2,35)}}]};
  const p=a.plan(s);assert.equal(p.state,'planned');
  const x=a.at(p,0);assert.deepEqual(x.root,[0,-1,1]);eqQuat(x.targets.root.worldQuatXYZW,ax(2,-35));
});

test('asymmetric bind lengths block export of protected feet but still diagnose the key',()=>{
  const s=spec();s.rig.rightTip.offset[0]=.31;s.protected={rightTip:.002,leftTip:.002};
  const p=a.plan(s);assert.equal(p.state,'needs-retarget');assert.ok(p.audit.failedJointKeys>=2);
  assert.equal(p.audit.violations[0].joint,'rightTip');near(p.audit.maxPositionErrorM,.01);
  const x=a.at(p,1,{joints:['rightTip']});
  assert.equal(x.targets.rightTip.withinLimit,false);near(x.targets.rightTip.errorM,.01);
  assert.throws(()=>a.keys(p),/retarget before export/);
});

test('mirroring twice restores authored motion even with different symmetric bind axes',()=>{
  const s=spec();s.frames[1].rotations.right= ax(0,-29);s.frames[1].rotations.pelvis=ax(2,-47);
  const p=a.plan(s);assert.equal(p.state,'planned');
  const q=a.plan({...s,frames:a.keys(p).frames});
  assert.equal(q.state,'planned');
  const final=a.keys(q).frames;
  const joints=Object.keys(s.rig);
  for(const [i,f] of final.entries()){
    f.root.forEach((v,j)=>near(v,s.frames[i].root[j]));
    for(const k of joints)eqQuat(f.rotations[k],s.frames[i].rotations[k]??[0,0,0,1]);
  }
});

test('keeps mirrored quaternion sign continuity and supplies exact separate export pages',()=>{
  const s=spec();
  s.frames=[170,175,180,185,190].map((deg,i)=>({atS:i/2,root:[1,0,0],rotations:{pelvis:ax(2,deg).map(x=>i%2?-x:x)}}));
  const p=a.plan(s);assert.equal(p.state,'planned');
  const x=a.keys(p,{limit:2});assert.equal(x.nextIndex,2);assert.equal(x.totalFrames,5);
  const y=a.keys(p,{fromIndex:2,limit:3});assert.equal(y.nextIndex,null);
  const frames=[...x.frames,...y.frames];
  for(let i=1;i<frames.length;i++) {
    const l=frames[i-1].rotations.pelvis,r=frames[i].rotations.pelvis;
    assert.ok(l.reduce((z,x,i)=>z+x*r[i],0)>.99);
  }
  assert.deepEqual(frames.map(f=>f.atS),s.frames.map(f=>f.atS));
});

test('rejects invalid counterpart topology, duplicate assignment and cycles',()=>{
  const x=spec();x.pairs=[['left','right']];assert.throws(()=>a.plan(x),/preserve the parent/);
  const bad=spec();bad.pairs.push(['left','leftTip']);assert.throws(()=>a.plan(bad),/disjoint/);
  const cycle=spec();cycle.rig.left.parent='leftTip';assert.throws(()=>a.plan(cycle),/cyclic rig/);
  const p=a.plan(spec());assert.throws(()=>a.at({...p},0),/original mirrored/);
});

test('forwards only inert input with explicit bind definitions',()=>{
  const s=spec();delete s.rig.right.offset;
  assert.throws(()=>a.plan(s),/explicit bind offset/);
  assert.throws(()=>a.plan(new Proxy(spec(),{ownKeys:()=>{throw new Error('must not run');}})),/inert data/);
});

test('public MCP help and disconnected plan/export verify mirrored FK with zero game requests',async()=>{
  process.env.AUTEUR_PIPE='auteur-offline-rig-mirror-'+randomUUID();
  process.env.AUTEUR_DATA='/tmp/auteur-offline-rig-mirror-data-'+randomUUID();process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs?rig-mirror');
  try{
    const help=await call('help',{goal:'rigMirror.plan'});
    assert.match(help.content.map(x=>x.text??'').join('\n'),/rigMirror\.plan/);
    const code='const p=rigMirror.plan('+JSON.stringify(spec())+'); return {p,at:rigMirror.at(p,1,{joints:["rightTip"]}),keys:rigMirror.keys(p)};';
    const out=await call('run',{code});
    assert.equal(out._meta.requests,0);
    const s=out.content.find(c=>c.type==='text').text;
    assert.doesNotMatch(s,/truncated/i);
    assert.match(s,/"state":\s*"planned"/);assert.match(s,/"sourceJoint":\s*"leftTip"/);
    assert.match(s,/"runtimeContact":\s*null/);
  }finally{close();}
});
