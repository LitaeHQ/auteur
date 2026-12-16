import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {api,install} from '../../mcp/lang/modules/polar_fit.mjs';

const pf=install({GtaError:Error}).globals.polarFit;
const z=[0,0,0],rad=Math.PI/180,pi=Math.PI,b=Math.atan(1.5),a=1/Math.hypot(1,1.5),normal=[1.5*a,-a,0];
const near=(x,y,e=1e-8)=>assert.ok(Math.abs(x-y)<e,x+' != '+y);
const dot=(x,y)=>x.reduce((s,v,i)=>s+v*y[i],0),norm=x=>Math.hypot(...x);
const sc=(v,n)=>v.map(x=>n*x),sub=(a,b)=>a.map((v,i)=>v-b[i]),unit=x=>sc(x,1/norm(x));
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const patch=(pos=[0,5,0],n=normal,indices=[1,1.5])=>({pos,normal:n,indices,view:'one',reflected:1,through:1});
const spec=()=>({views:{one:{pos:z,rotDeg:z}},patches:{glass:patch()},targets:{glass:{glare:[0,.015],detail:[.46,.55]}}});
const opened=(p,theta,id='glass')=>pf.sample(p,theta).patches[id];
const circularDiff=(x,y)=>((x-y+270)%180)-90;

test('Brewster-case exact continuous arc straddles the angle equivalence seam',()=>{
  const p=pf.plan(spec()),q=p.choice.patches.glass,rs=((1-1.5**2)/(1+1.5**2))**2;
  const half=Math.asin(Math.sqrt(.03/rs))/rad;
  assert.equal(p.state,'planned');near(p.choice.angleDeg,0);near(p.choice.reserveDeg,half);
  assert.deepEqual(p.arcs.map(a=>a.wraps),[true]);
  near(p.arcs[0].spanDeg,half*2);near(q.rs,rs);near(q.rp,0);near(q.incidenceDeg,b/rad);
  near(q.glare,0);near(q.detail,.5);near(p.open.glass.glare,rs/2);
  assert.equal(pf.sample(p,half-1e-4).withinTargets,true);
  assert.equal(pf.sample(p,half+1e-4).withinTargets,false);
  assert.equal(p.visualConfirmed,null);assert.equal(p.executed,false);
});

test('orthogonal incident planes can rule out a single shared analyzer across cuts',()=>{
  const s=spec();
  s.patches.other=patch([0,5,0],[0,-a,1.5*a]);
  s.targets.other={glare:[0,.015]};
  const p=pf.plan(s);
  assert.equal(p.state,'blocked');assert.deepEqual(p.arcs,[]);
  assert.equal(p.conflict.field,'glare');assert.equal(p.conflict.patch,'other');
  const at0=pf.sample(p,0),at90=pf.sample(p,90);
  assert.equal(at0.failures[0].patch,'other');assert.equal(at90.failures[0].patch,'glass');
});

test('normal incidence keeps analyzer rotation irrelevant while inserting the expected open loss',()=>{
  const s=spec();s.patches.glass=patch([0,5,0],[0,-1,0]);s.filterTransmission=.6;
  s.targets.glass={glare:[.011,.013],detail:[.287,.289]};
  const p=pf.plan(s);
  assert.equal(p.state,'planned');near(p.arcs[0].spanDeg,180);
  near(p.choice.reserveDeg,90);near(p.open.glass.total,1);
  for(const a of [-33,0,51,119,180]){
    const q=opened(p,a);near(q.rs,.04);near(q.rp,.04);near(q.glare,.012);near(q.detail,.288);
    near(q.total,.3);
  }
});

test('total internal reflection supplies no fabricated transmitted ray or usable detail',()=>{
  const s=spec(),theta=60*rad;
  s.patches.glass=patch([0,5,0],[Math.sin(theta),-Math.cos(theta),0],[1.5,1]);
  s.targets.glass={detail:[.01,.8]};
  const p=pf.plan(s),q=opened(p,0);
  assert.equal(p.state,'blocked');assert.equal(q.critical,true);
  assert.deepEqual([q.rs,q.rp],[1,1]);assert.equal(q.transmittedRay,null);near(q.glare,.5);near(q.detail,0);
  near(norm(q.reflectedRay),1);
});

test('an isolated allowed angle has zero reserve and a larger reserve correctly refuses',()=>{
  const s=spec();s.targets.glass={glare:[0,0]};
  let p=pf.plan(s);
  assert.equal(p.state,'planned');near(p.choice.reserveDeg,0);
  near(circularDiff(p.choice.angleDeg,0),0);
  p=pf.plan({...s,reserveDeg:1});
  assert.equal(p.state,'blocked');assert.equal(p.conflict.reason,'rotation-reserve');
  near(p.arcs[0].spanDeg,0);
});

test('off-axis transverse projection matches independent continuous samples and Snell checks',()=>{
  const s=spec(),pos=[2.5,6,2.1],n=unit([.8,-1,.3]),eye=unit(sc(pos,-1)),axis=unit(cross(n,eye));
  s.patches.glass=patch(pos,n);
  const c=dot(n,eye),st=Math.sqrt(Math.max(0,1-c*c))/1.5,ct=Math.sqrt(1-st*st);
  const Rs=((c-1.5*ct)/(c+1.5*ct))**2,Rp=((1.5*c-ct)/(1.5*c+ct))**2;
  const hi=(Rs+Rp)/4;
  s.targets.glass={glare:[0,hi]};
  const p=pf.plan(s);
  assert.equal(p.state,'planned');
  for(let i=0;i<720;i++){
    const theta=i*.25,h=[Math.cos(theta*rad),0,Math.sin(theta*rad)],q=opened(p,theta),
      w=dot(unit(sub(h,sc(eye,dot(h,eye)))),axis)**2;
    near(q.weightS,w);
    const reflected=(Rp+(Rs-Rp)*w)/2;
    near(q.glare,reflected);
    near(dot(n,q.transmittedRay),-ct);near(norm(q.transmittedRay),1);
    near(dot(n,q.reflectedRay),c);near(norm(q.reflectedRay),1);
    const inside=p.arcs.some(a=>((theta-a.startDeg+360)%180)<=a.spanDeg+1e-8);
    assert.equal(inside,reflected<=hi+1e-8);
  }
});

test('original plan is isolated from mutable output and authored accessor data',()=>{
  const s=spec(),p=pf.plan(s),a=pf.sample(p,32);
  s.patches.glass.normal[0]=0;p.choice.patches.glass.rp=20;
  assert.deepEqual(pf.sample(p,32),a);
  assert.throws(()=>pf.sample({...p},0),/original/);
  const backside=spec();backside.patches.glass.normal=[0,1,0];
  assert.throws(()=>pf.plan(backside),/must face/);
  let ran=false;
  const trap=spec();Object.defineProperty(trap.patches.glass,'pos',{get(){ran=true;return z;}});
  assert.throws(()=>pf.plan(trap),/data fields/);assert.equal(ran,false);
});

test('real disconnected MCP turns a set mark into a modeled glare-vs-detail choice',async()=>{
  const n='auteur-polar-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+n:join(tmpdir(),n);
  process.env.AUTEUR_DATA=join(tmpdir(),n+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    let c=api.find(x=>x.name==='polarFit.plan').example.replace('return p','').replace('pos:[0,5,0]','pos:set.marks.window.pos');
    c=`
      const set=setLayout.plan({anchors:{stage:{pos:[0,0,0]}},
        assets:{screen:{label:"mock glass",source:"placeholder",box:{min:[-.5,-.05,-.3],max:[.5,.05,.3]}}},
        props:{window:{asset:"screen",anchor:"stage",offset:[0,5,0]}}});
    `+c+`
      const side=polarFit.sample(p,35);
      return {candidate:p.state,seam:p.arcs[0].wraps,angle:p.choice.angleDeg,
        selected:p.choice.patches.window,offAxis:side.failures[0],open:p.open.window,live:p.visualConfirmed};
    `;
    const r=await call('run',{code:c}),msg=r.content.find(c=>c.type==='text').text;
    assert.ok(!r.isError,msg);assert.equal(r._meta.requests,0);
    const m=/^=> ([\s\S]*)\n\(\d+ ms; 0 request\(s\) to the game carrying 0 native call\(s\)\)$/.exec(msg);
    assert.ok(m,msg);
    const q=JSON.parse(m[1]);assert.equal(q.live,null);
    assert.equal(q.candidate,'planned');assert.equal(q.seam,true);assert.equal(q.angle,0);
    assert.equal(q.selected.detail,.5);assert.equal(q.selected.glare,0);
    assert.ok(q.open.glare>.07);assert.equal(q.offAxis.field,'glare');
  } finally {close();}
});
