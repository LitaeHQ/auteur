import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {api,install} from '../../mcp/lang/modules/orbit_sweep.mjs';
import {axesFromRotation} from '../../mcp/lang/modules/spatial.mjs';

const O=install({GtaError:Error}).globals.orbitSweep,rad=Math.PI/180,z=[0,0,0];
const near=(x,y,e=1e-8)=>assert.ok(Math.abs(x-y)<e,x+' != '+y);
const dot=(a,b)=>a.reduce((s,n,i)=>s+n*b[i],0),N=v=>Math.hypot(...v);
const sub=(a,b)=>a.map((v,i)=>v-b[i]),unit=v=>v.map(x=>x/N(v));
const ring=(o={})=>({radiusM:6,heightM:0,fov:50,aspect:16/9,startDeg:0,sweepDeg:360,...o});
const box=(pos,min=[-.1,-.5,-.5],max=[.1,.5,.5],rot=z)=>({frame:{pos,rot},min,max});
const seed=()=>({subject:{pos:[0,0,0],radiusM:0},rings:{wide:ring()}});
const equalPair=(x,y,e)=>x.forEach((v,i)=>near(v,y[i],e));

test('simple opaque slab has an independently exact angular shadow about the centre ray',()=>{
  const p=O.plan({...seed(),blockers:{screen:box([3,0,0])}}),a=Math.atan(.5/2.9)/rad+.02;
  assert.equal(p.state,'planned');near(p.choice.startDeg,a,1e-7);
  near(p.choice.spanDeg,360-2*a,1e-7);
  assert.equal(p.rings[0].blockedWitness.type,'sight-envelope');
  assert.equal(p.choice.crossesAuthoredSeam,false);
  const x=O.frame(p,.5);near(x.thetaDeg,180);
  equalPair(x.view.pos,[-6,0,0]);
  assert.equal(x.visualConfirmed,null);assert.equal(x.executed,false);
});

test('one continuous safe arc wraps across the authored seam in either sweep direction',()=>{
  const s=seed();s.blockers={screen:box([-3,0,0])};
  const a=O.plan(s);s.rings.wide.sweepDeg=-360;
  const b=O.plan(s);
  for(const p of [a,b]){
    assert.equal(p.choice.crossesAuthoredSeam,true);
    near(p.choice.spanDeg,360-2*(Math.atan(.5/2.9)/rad+.02),1e-7);
    assert.ok(p.choice.fraction[1]>1);
    const f=O.frame(p,.5);near(f.view.pos[0],6);
    assert.ok(Math.abs(f.view.pos[1])<1e-7);
  }
  assert.equal(b.choice.direction,'cw');assert.equal(a.choice.direction,'ccw');
});

test('a tiny box catches a circular path between every ordinary sampled angle',()=>{
  const s=seed(),theta=17.357*rad;
  s.rings.wide.sweepDeg=30;s.minArcDeg=1;s.trimDeg=.00002;
  s.blockers={needle:box([6*Math.cos(theta),6*Math.sin(theta),0],[-.003,-.003,-.003],[.003,.003,.003],[0,0,27])};
  const p=O.plan(s),a=O.arcs(p,'wide').clear;
  assert.equal(p.state,'planned');assert.equal(a.length,2);
  assert.ok(a[0].fraction[1]<17.357/30&&a[1].fraction[0]>17.357/30);
  for(const angle of [0,5,10,15,20,25,30])assert.ok(a.some(x=>x.fraction[0]<=angle/30&&x.fraction[1]>=angle/30));
  assert.ok(a.some(q=>q.fromBoundary==='camera-box'||q.toBoundary==='camera-box'));
});

test('a centre ray may clear while the protected sphere envelope hits an elevated blocker',()=>{
  const s=seed();
  s.rings.wide.sweepDeg=20;s.minArcDeg=19;
  s.blockers={high:box([3,0,.4],[-.1,-.7,-.15],[.1,.7,.15])};
  assert.equal(O.plan(s).state,'planned');
  s.subject.radiusM=.35;
  const p=O.plan(s);
  assert.equal(p.state,'blocked');assert.equal(p.rings[0].blockedWitness.type,'sight-envelope');
});

test('analytic sphere projection and clipping can refuse before any path search',()=>{
  const s=seed();s.subject.radiusM=.5;
  s.rings.wide={...s.rings.wide,heightM:2,fov:55};
  const p=O.plan(s);
  assert.equal(p.state,'planned');
  near(.5-p.choice.sphereRect[1],.5/Math.sqrt(40-.25)/(2*Math.tan(55*rad/2)));
  s.safe=[.47,.47,.53,.53];
  assert.equal(O.plan(s).rings[0].blockedWitness.type,'sphere-frame');
  s.subject.radiusM=7;
  assert.equal(O.plan(s).rings[0].blockedWitness.type,'sphere-depth');
});

function legacyHit(box,from,to,pad) {
  const B=axesFromRotation(box.frame.rot),axes=[B.right,B.forward,B.up],u=sub(from,box.frame.pos),v=sub(to,from);
  let min=0,max=1;
  for(let k=0;k<3;k++){
    const a=dot(u,axes[k]),m=dot(v,axes[k]),lo=box.min[k]-pad,hi=box.max[k]+pad;
    if(Math.abs(m)<1e-12){if(a<lo||a>hi)return false;continue;}
    const ts=[(lo-a)/m,(hi-a)/m].sort((a,b)=>a-b);
    min=Math.max(min,ts[0]);max=Math.min(max,ts[1]);
  }
  return min<=max;
}
test('dense independent ray checks validate candidate arcs with rotated boxes and both sweep signs',()=>{
  let rng=391827;
  const rand=()=>((rng=Math.imul(rng,1664525)+1013904223>>>0)/2**32);
  const rnd=(a,b)=>a+(b-a)*rand();
  let yes=0,no=0;
  for(let k=0;k<10;k++){
    const s=seed(),R=s.rings.wide;
    R.startDeg=rnd(-280,280);R.sweepDeg=(k%2?1:-1)*rnd(240,360);R.heightM=rnd(-1,1);
    s.subject.radiusM=.16;s.minArcDeg=.5;s.trimDeg=.001;s.cameraClearanceM=.15;s.sightPadM=.07;
    s.blockers=Object.fromEntries(Array.from({length:5},(_,i)=>['wall'+i,box(
      [rnd(-4,4),rnd(-4,4),rnd(-.7,.7)],[-.3,-.24,-.2],[.3,.24,.2],[rnd(-60,60),rnd(-90,90),rnd(-45,45)]
    )]));
    const p=O.plan(s),arcs=O.arcs(p,'wide').clear;
    for(let i=0;i<1000;i++){
      const t=i/1000,d=(R.startDeg+R.sweepDeg*t)*rad,
        from=[R.radiusM*Math.cos(d),R.radiusM*Math.sin(d),R.heightM],
        safe=!Object.values(s.blockers).some(q=>legacyHit(q,from,from,.15)||legacyHit(q,from,z,.23));
      const a=arcs.some(v=>t>v.fraction[0]+1e-8&&t<v.fraction[1]-1e-8);
      if(a){yes++;assert.ok(safe,'false clear '+k+' '+i);}else if(!safe)no++;
    }
    if(p.state==='planned'){
      const f=O.frame(p,.43),view=axesFromRotation(f.view.rotDeg);
      equalPair(view.forward,unit(sub(z,f.view.pos)));
    }
  }
  assert.ok(yes>1000&&no>400);
});

test('frames depend on original modeled ring, not an edited report or accessors',()=>{
  const s=seed(),p=O.plan(s),f=O.frame(p,.4);
  s.rings.wide.radiusM=99;p.choice.fraction[1]=0;
  assert.deepEqual(O.frame(p,.4),f);
  assert.throws(()=>O.frame({...p},.4),/original/);
  let ran=false;
  const trap=seed();Object.defineProperty(trap.rings,'wide',{get(){ran=true;return ring();}});
  assert.throws(()=>O.plan(trap),/data fields/);assert.equal(ran,false);
});

test('public disconnected MCP uses a modeled orbit to render a real proxy contact sheet',async()=>{
  const n='auteur-orbit-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+n:join(tmpdir(),n);
  process.env.AUTEUR_DATA=join(tmpdir(),n+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    const src=api.find(x=>x.name==='orbitSweep.plan').example.replace('return p','');
    const r=await call('run',{code:src+`
      const at=[0,.5,1].map(t=>orbitSweep.frame(p,t));
      const q=playblast.sheet({boxes:{subject:{min:[-.25,-.25,-.35],max:[.25,.25,.35],pos:[0,0,1.3]},
        screen:{min:[-.18,-.75,-.6],max:[.18,.75,.6],pos:[3,0,1.9],rotDeg:[0,0,10]}},
        frames:at.map(f=>({atS:f.progress01,view:f.view})),width:128,height:72,focus:["subject"]});
      return {angle:p.choice.spanDeg, type:p.rings[0].blockedWitness.type,
        counts:q.frames.map(t=>t.stats[1][1]),image:q.image,visual:p.visualConfirmed};
    `});
    const msg=r.content.find(c=>c.type==='text').text;
    assert.ok(!r.isError,msg);assert.equal(r._meta.requests,0);
    const m=/^=> ([\s\S]*)\n\(\d+ ms; 0 request\(s\) to the game carrying 0 native call\(s\)\)$/.exec(msg);
    assert.ok(m,msg);
    const q=JSON.parse(m[1]);assert.equal(q.visual,null);
    assert.equal(q.type,'sight-envelope');assert.ok(q.angle>301&&q.angle<302);
    assert.ok(q.counts.every(n=>n>20));assert.equal(q.image,1);
    const images=r.content.filter(c=>c.type==='image');assert.equal(images.length,1);
    assert.equal(Buffer.from(images[0].data,'base64').subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  } finally {close();}
});
