import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {inflateSync} from 'node:zlib';
import {install} from '../../mcp/lang/modules/fish_lens.mjs';

const make=()=>{const s={images:[]};return {s,lens:install({GtaError:Error,s}).globals.fishLens};};
const rad=Math.PI/180;
const near=(x,y,tol=1e-8)=>assert.ok(Math.abs(x-y)<tol,x+' != '+y);
const vecNear=(a,b,tol)=>a.forEach((v,i)=>near(v,b[i],tol));
const ray=(deg,az)=>[Math.sin(deg*rad)*Math.cos(az*rad),Math.cos(deg*rad),-Math.sin(deg*rad)*Math.sin(az*rad)];
const optics=()=>({family:'equisolid',raster:[512,512],centerPx:[251,263],focalPx:133,halfAngleDeg:112});
const mark=(a,b)=>{const rho=266*Math.sin(a*rad/2);
  return {ray:ray(a,b),pixel:[251+rho*Math.cos(b*rad),263+rho*Math.sin(b*rad)]};};
const chart=()=>({raster:[512,512],halfAngleDeg:112,minSupportedDeg:104,tolerancePx:1,
  training:[[16,10],[28,100],[52,205],[70,290],[86,19],[91,145],[101,248],[74,340]].map(q=>mark(...q)),
  holdout:[[112,38],[108,133],[111,229],[109,310]].map(q=>mark(...q))});
const source=()=>({pos:[0,0,1.4],rotDeg:[0,0,0]});
const panel=()=>({pos:[5.84,-1.35,1.4],min:[-.25,-.25,-.35],max:[.25,.25,.35],colour:'#ef9f51'});

test('central projection round trips above 90° in all azimuths and keeps orthographic on one branch',()=>{
  const {lens}=make();
  for(const family of ['equisolid','equidistant','stereographic','orthographic']){
    const cap=family==='orthographic'?90:114,m=lens.model({...optics(),family,halfAngleDeg:cap,focalPx:82});
    for(let i=0;i<96;i++){
      const a=i/95*cap,b=i*23,r=ray(a,b),q=lens.project(m,r);
      assert.equal(q.state,'mapped');near(q.angleDeg,a);
      assert.equal(q.forwardHemisphere,a<=90);
      vecNear(lens.direction(m,q.pixel).ray,r,1e-7);
    }
    assert.equal(lens.project(m,ray(cap+1,19)).reason,'outside-supported-angle');
  }
  assert.throws(()=>lens.model({...optics(),family:'orthographic',halfAngleDeg:94}),/monotone/);
});

test('holdout checks bound angular support and never select the training family',()=>{
  const {lens}=make(),x=chart(),p=lens.fit(x);
  assert.equal(p.state,'calibrated');assert.equal(p.family,'equisolid');
  near(p.focalPx,133);vecNear(p.centerPx,[251,263]);near(p.supportDeg,108);
  vecNear(p.quadrantHoldoutDeg,[112,108,111,109]);assert.ok(p.fit.holdout.worst.errorPx<1e-8);
  assert.equal(lens.project(p,ray(106,14)).state,'mapped');
  assert.equal(lens.project(p,ray(110,14)).reason,'outside-supported-angle');
  x.holdout[0].pixel[0]+=.025*512;
  const q=lens.fit(x);
  assert.equal(q.state,'blocked');assert.equal(q.reason,'holdout-residual');assert.equal(q.family,'equisolid');
  assert.deepEqual(q.fit.candidates,p.fit.candidates);
  assert.throws(()=>lens.project(q,ray(30,0)),/accepted fit/);
});

test('training and validation angles must be independent and each edge quadrant witnessed',()=>{
  const {lens}=make(),x=chart();
  x.holdout[2]=mark(100,30);
  const a=lens.fit(x);
  assert.equal(a.state,'blocked');assert.equal(a.reason,'insufficient-quadrant-angle-support');
  x.holdout[2]=x.training[1];
  assert.throws(()=>lens.fit(x),/differ from training/);
  const y=chart();y.families=['orthographic'];
  assert.equal(lens.fit(y).reason,'invalid-or-non-monotone-family');
  const z=chart();z.training=[[61,3],[63,6],[66,8],[67,10],[70,14],[71,16]].map(q=>mark(...q));
  assert.equal(lens.fit(z).reason,'insufficient-training-angular-spread');
});

test('same angular support can still be cropped by rectangular sensor and guard',()=>{
  const {lens}=make(),m=lens.model({...optics(),raster:[256,512],centerPx:[128,256]});
  const right=lens.project(m,ray(103,0)),up=lens.project(m,ray(103,270));
  assert.equal(right.reason,'outside-sensor');assert.equal(up.state,'mapped');
  assert.equal(lens.direction(m,right.pixel).reason,'outside-sensor');
  const alpha=2*Math.asin((128-.2)/(266))/rad;
  const rect={rotDeg:[0,0,-alpha],fov:40,aspect:1,points:[[.5,.5]]};
  assert.equal(lens.extract(m,rect).samples[0].reason,'outside-sensor');
  const q=lens.extract(m,{...rect,guardPx:0}).samples[0];assert.equal(q.state,'mapped');near(q.sourcePx[0],255.8);
});

test('virtual rectilinear camera may look past the old hemisphere but cannot invent missing source rays',()=>{
  const {lens}=make(),m=lens.fit(chart());
  const r=lens.extract(m,{rotDeg:[0,0,-103],fov:28,aspect:1,points:[[0,.5],[.5,.5],[1,.5]]});
  assert.equal(r.supported,2);const [lo,mid,hi]=r.samples;
  assert.equal(lo.state,'mapped');assert.equal(mid.state,'mapped');
  assert.equal(hi.reason,'outside-supported-angle');assert.equal(hi.sourceUV,undefined);
  near(mid.ray[1],Math.cos(103*rad));
  vecNear(mid.sourcePx,mark(103,0).pixel);
  vecNear(lens.direction(m,mid.sourcePx).ray,mid.ray);
});

test('same spherical proxy depth ordering and masked edges, including rear-side near/far boxes',()=>{
  const {lens}=make(),m=lens.model(optics()),p=panel();
  const extra={pos:p.pos.map((v,i)=>source().pos[i]+2*(v-source().pos[i])),
    min:p.min.map(x=>2*x),max:p.max.map(x=>2*x)};
  const q=lens.preview(m,{camera:source(),rect:{rotDeg:[0,0,-103],fov:36},
    boxes:{panel:p,back:extra},focus:['panel','back'],raster:[96,96],attach:false});
  assert.equal(q.review.image,null);
  assert.ok(q.review.frames[0].counts.validRearHemisphere>0&&q.review.frames[1].counts.validRearHemisphere>0);
  assert.ok(q.review.frames[1].counts.unsupported>0);
  for(const frame of q.review.frames){
    assert.ok(frame.stats[0][0]>0);assert.equal(frame.stats[0][1],0);
    assert.ok(frame.stats[1][1]>0);assert.ok(frame.focusRects[0]);assert.equal(frame.focusRects[1],null);
  }
  assert.equal(q.visualConfirmed,null);assert.equal(q.runtimeCamera,null);assert.equal(q.executed,false);
});

test('authored lens receipts are immutable and input accessors are rejected',()=>{
  const {lens}=make(),data=optics(),m=lens.model(data),p=lens.project(m,ray(75,12));
  data.centerPx[0]=0;m.centerPx[0]=500;
  assert.deepEqual(lens.project(m,ray(75,12)),p);
  assert.throws(()=>lens.project({...m},ray(75,12)),/original fisheye/);
  const x=chart();let ran=false;
  Object.defineProperty(x.holdout[1],'pixel',{get(){ran=true;return [0,0];}});
  assert.throws(()=>lens.fit(x),/own data/);assert.equal(ran,false);
});

test('public disconnected workflow attaches actual covered rearward view while masking crop outside the measured source',{timeout:300000},async()=>{
  const id='auteur-fish-lens-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    const src='const f=fishLens.fit('+JSON.stringify(chart())+');const q=fishLens.preview(f,'+
      JSON.stringify({camera:source(),rect:{rotDeg:[0,0,-103],fov:28},boxes:{panel:panel()},focus:['panel']})+
      '); return {state:f.state,support:f.supportDeg,order:q.order,frames:q.review.frames,mask:q.review.mask,image:q.review.image,visual:q.visualConfirmed};';
    const r=await call('run',{code:src}),msg=r.content.find(c=>c.type==='text').text;
    assert.ok(!r.isError,msg);assert.equal(r._meta.requests,0);
    const v=/^=> ([\s\S]*)\n\(\d+ ms; 0 request\(s\) to the game carrying 0 native call\(s\)\)$/.exec(msg);
    assert.ok(v,msg);
    const q=JSON.parse(v[1]);assert.equal(q.state,'calibrated');near(q.support,108);
    assert.deepEqual(q.order,['fisheye source','source-limited rectilinear extraction']);
    assert.equal(q.image,1);assert.equal(q.visual,null);
    assert.ok(q.frames[1].counts.unsupported>6000);
    assert.ok(q.frames[1].counts.validRearHemisphere>10000);
    assert.ok(q.frames[0].stats[0][1]>0&&q.frames[1].stats[0][1]>500);
    assert.ok(q.frames[0].focusRects[0][0]>.84);
    const images=r.content.filter(c=>c.type==='image');assert.equal(images.length,1);
    const bytes=Buffer.from(images[0].data,'base64'),W=bytes.readUInt32BE(16),H=bytes.readUInt32BE(20);
    assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');assert.equal(W,324);assert.equal(H,160);
    assert.ok(bytes.includes(Buffer.from('NOT GAME CAPTURE')));
    let i=8;const idat=[];
    while(i<bytes.length){
      const size=bytes.readUInt32BE(i),type=bytes.subarray(i+4,i+8).toString();
      if(type==='IDAT')idat.push(bytes.subarray(i+8,i+8+size));i+=12+size;
    }
    const raw=inflateSync(Buffer.concat(idat)),pixel=(x,y)=>[...raw.subarray(y*(W*3+1)+1+x*3,y*(W*3+1)+4+x*3)];
    assert.deepEqual(pixel(322,80),q.mask);
    assert.ok(pixel(244,80)[0]>140);
  } finally {close();}
});
