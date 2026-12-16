import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {api,install} from '../../mcp/lang/modules/force_frame.mjs';
import {axesFromRotation,toLocal,toWorld} from '../../mcp/lang/modules/spatial.mjs';

const F=install({GtaError:Error}).globals.forceFrame,rad=Math.PI/180;
const near=(x,y,tol=1e-8)=>assert.ok(Math.abs(x-y)<tol,x+' != '+y);
const vecNear=(a,b,tol)=>a.forEach((v,i)=>near(v,b[i],tol));
const pair=(n,k,eye)=>({near:n,far:n.map((x,i)=>eye[i]+k*(x-eye[i]))});
function spec(t=.5){
  const rail={start:[-.4,-1.7,1.3],end:[2.6,.1,1.3]},interpolate=(a,b)=>a.map((x,i)=>x+t*(b[i]-x)),
    eye=interpolate(rail.start,rail.end);
  return {rail,camera:{rotDeg:[0,0,0],fov:48,raster:[1920,1080]},pairs:{
    sill:pair([.5,4.2,1.2],3,eye),lintel:pair([-.3,4.3,1.7],3,eye),flag:pair([1.5,4.6,2.1],2.65,eye)
  },tolerancePx:[1.5,1.5]};
}

test('aligns a three-marker foreground and backdrop at a single eye with measurable depth order',()=>{
  const p=F.solve(spec()),s=F.frame(p);
  assert.equal(p.state,'planned');near(p.best.t,.5);assert.ok(p.best.score<1e-8);
  vecNear(p.best.pos,[1.1,-.8,1.3]);assert.equal(p.matchingRail.length,1);
  assert.ok(p.matchingRail[0][1]-p.matchingRail[0][0]<.006);
  for(const z of Object.values(s.pairs)){
    vecNear(z.nearUV,z.farUV);assert.ok(z.depthM[1]-z.depthM[0]>8);
  }
  assert.equal(s.visualConfirmed,null);assert.equal(s.executed,false);
});

test('solves a tiny interior alignment band that every ordinary 1% rail probe misses',()=>{
  const truth=.381234567,o=spec(truth);o.preferT=0;o.tolerancePx=[.02,.02];
  const p=F.solve(o);
  assert.equal(p.state,'planned');near(p.best.t,truth,1e-9);
  const [[a,b]]=p.matchingRail;
  assert.ok(b-a<.00008&&a<truth&&b>truth);
  assert.ok(Math.ceil(a*100)>Math.floor(b*100));
  assert.ok(F.frame(p,a).score<=1+1e-7&&F.frame(p,b).score<=1+1e-7);
  assert.ok(F.frame(p,a-.00001).score>1&&F.frame(p,b+.00001).score>1);
});

test('an allowed rail gap forbids an otherwise perfect alignment without bridging',()=>{
  const o=spec();o.rail.allowed=[[0,.35],[.6,1]];
  const p=F.solve(o);
  assert.equal(p.state,'blocked');assert.equal(p.reason,'pixel-tolerances-do-not-intersect');
  assert.deepEqual(p.validRail,[[0,.35],[.6,1]]);assert.deepEqual(p.matchingRail,[]);
  near(p.best.t,.6,1e-8);assert.ok(p.best.score>25);
  assert.throws(()=>F.frame(p,.5),/outside/);
  o.rail.allowed=[[.5,.5]];const q=F.solve(o);
  assert.equal(q.state,'planned');assert.deepEqual(q.matchingRail,[[.5,.5]]);near(q.best.t,.5);
});

test('joint minimax compromise matches an independent dense oracle when near/far pairs conflict',()=>{
  const o=spec(),second=spec(.69).pairs.lintel;o.pairs.lintel=second;
  const p=F.solve(o);
  assert.equal(p.state,'blocked');assert.ok(p.best.t>.5&&p.best.t<.69&&p.best.score>1);
  const [w,h]=o.camera.raster,slope=Math.tan(o.camera.fov*rad/2);
  function oracle(t){
    const C=o.rail.start.map((x,i)=>x+(o.rail.end[i]-x)*t);
    const out=v=>[(v[0]-C[0])*h/(2*slope*(v[1]-C[1])),(C[2]-v[2])*h/(2*slope*(v[1]-C[1]))];
    assert.equal(w,1920);
    return Math.max(...Object.values(o.pairs).flatMap(q=>out(q.near).map((v,i)=>Math.abs(v-out(q.far)[i])/1.5)));
  }
  let best=Infinity;
  for(let i=0;i<=10000;i++)best=Math.min(best,oracle(i/10000));
  near(p.best.score,oracle(p.best.t));assert.ok(p.best.score<=best+1e-8);
  assert.ok(p.best.score>best-.03);
});

test('arbitrary world rotation yields the same exact intervals and projected protected-box clips',()=>{
  const s=spec(.46),base=F.solve(s),rot=[14,27,-55],basis={pos:[12,-9,4],...axesFromRotation(rot)},
    T=v=>toWorld(basis,v);
  s.rail={start:T(s.rail.start),end:T(s.rail.end)};s.camera.rotDeg=rot;
  for(const p of Object.values(s.pairs)){p.near=T(p.near);p.far=T(p.far);}
  const q=F.solve(s);
  near(q.best.t,base.best.t);q.matchingRail.forEach((r,i)=>vecNear(r,base.matchingRail[i]));
  const frame=F.frame(q),a=frame.pairs.lintel;
  const [x,y,z]=toLocal({pos:frame.view.pos,...axesFromRotation(rot)},s.pairs.lintel.near);
  near(a.nearUV[0],.5+x/(y*2*16/9*Math.tan(24*rad)));
  near(a.nearUV[1],.5-z/(y*2*Math.tan(24*rad)));
});

test('rejects reversed layers and a protected box whose centre would otherwise pass',()=>{
  const s=spec();
  [s.pairs.flag.near,s.pairs.flag.far]=[s.pairs.flag.far,s.pairs.flag.near];
  assert.equal(F.solve(s).reason,'layer-depth-order');
  const q=spec();
  q.protect={arch:{pos:[1,6,1.3],min:[-.1,-.02,-.1],max:[.1,.02,.1],safe:[.4,.4,.6,.6]}};
  assert.equal(F.solve(q).state,'planned');
  q.protect.arch.max[2]=4;
  const p=F.solve(q);assert.equal(p.reason,'protected-box-safe-frame-or-depth');assert.equal(p.witness,'arch');
  const clip=spec();clip.depthM=[2,10];
  assert.equal(F.solve(clip).reason,'marker-safe-frame-or-depth');
});

test('no forged original, stale input mutation or untrusted accessor enables an inspection',()=>{
  const q=spec(),p=F.solve(q),a=F.frame(p);
  q.pairs.lintel.far[2]=50;p.best.t=.9;
  assert.deepEqual(F.frame(p),a);
  assert.throws(()=>F.frame({...p}),/original solve/);
  const x=spec();let ran=false;
  Object.defineProperty(x.pairs.lintel,'near',{get(){ran=true;return [0,4,0];}});
  assert.throws(()=>F.solve(x),/own data/);assert.equal(ran,false);
});

test('public disconnected workflow attaches real isolated plates whose solved proxy centers coincide',async()=>{
  const id='auteur-force-frame-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    const src=api.find(x=>x.name==='forceFrame.preview').example.replace('return forceFrame.preview','const q=forceFrame.preview')+`;
      return {order:q.order, proxy:q.review.frames.map((f,i)=>f.focusRects[i%2]),t:q.t,
        score:p.best.score,first:forceFrame.frame(p,q.t[0]).pairs.lintel.offsetPx,
        image:q.review.image,visual:q.visualConfirmed};
    `;
    const r=await call('run',{code:src}),msg=r.content.find(c=>c.type==='text').text;
    assert.ok(!r.isError,msg);assert.equal(r._meta.requests,0);
    const v=/^=> ([\s\S]*)\n\(\d+ ms; 0 request\(s\) to the game carrying 0 native call\(s\)\)$/.exec(msg);
    assert.ok(v,msg);
    const q=JSON.parse(v[1]);assert.equal(q.visual,null);assert.equal(q.image,1);
    assert.deepEqual(q.order,['reference near','reference far','solved near','solved far']);
    assert.ok(Math.abs(q.first[0])>200);assert.ok(q.score<1e-8);near(q.t[1],.5);
    const centre=b=>[(b[0]+b[2])/2,(b[1]+b[3])/2];
    assert.ok(Math.abs(centre(q.proxy[0])[0]-centre(q.proxy[1])[0])>.1);
    vecNear(centre(q.proxy[2]),centre(q.proxy[3]),1/144+.001);
    const images=r.content.filter(c=>c.type==='image');assert.equal(images.length,1);
    const bytes=Buffer.from(images[0].data,'base64');assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
    assert.equal(bytes.readUInt32BE(16),524);assert.equal(bytes.readUInt32BE(20),326);
    assert.ok(bytes.includes(Buffer.from('AUTEUR OFFLINE PROXY ONLY; NOT GAME CAPTURE')));
  } finally {close();}
});
