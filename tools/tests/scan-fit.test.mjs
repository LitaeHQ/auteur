import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {inflateSync} from 'node:zlib';
import {axesFromRotation,toLocal,toWorld} from '../../mcp/lang/modules/spatial.mjs';
import {install} from '../../mcp/lang/modules/scan_fit.mjs';

const make=()=>{const s={images:[]};return {s,tool:install({GtaError:Error,s}).globals.scanFit};};
const rad=Math.PI/180,near=(x,y,t=1e-8)=>assert.ok(Math.abs(x-y)<t,x+' != '+y);
const vecNear=(a,b,t)=>a.forEach((v,i)=>near(v,b[i],t));
const camera=()=>({origin:[0,0,1.4],rotDeg:[0,0,0],velocityMps:[12,.6,.35],imageSize:[800,600],fov:64});
const model=()=>({camera:camera(),rangeS:[-.2,.8],signedReadoutUs:42000,offsetUs:6500});
function oracle(c,world,frameS,scan=.042,off=.0065) {
  const basis=axesFromRotation(c.rotDeg),[w,h]=c.imageSize,f=h/(2*Math.tan(c.fov*rad/2));
  function project(t){
    const pos=c.origin.map((x,i)=>x+c.velocityMps[i]*t),[x,d,z]=toLocal({pos,...basis},world);
    return {p:[w/2+f*x/d,h/2-f*z/d],d};
  }
  let t=frameS+off;
  for(let i=0;i<80;i++)t=frameS+off+scan*(project(t).p[1]/h-.5);
  const a=project(t),b=project(frameS+off);
  return {pixel:a.p,global:b.p,depth:a.d,t};
}
function calibration(scan=.042,off=.0065,c=camera(),map=v=>v){
  const u=[[-.8,7.2,4.7],[.2,6.6,-1.7],[.5,8,2],[-1,7.3,3.8],[.9,6.3,-1.2],[1.1,8.2,.7],[1.2,7.6,4.8]];
  const v=[[.4,6.5,4.4],[.9,7.9,-2.1],[-.2,7.5,3.9],[1.4,6.8,-1.1],[2,8.1,2.1]];
  const mark=(world,frameS)=>({world,frameS,pixel:oracle(c,world,frameS,scan,off).pixel});
  return {camera:c,rangeS:[-.2,.8],tolerancePx:.8,
    training:u.map((w,i)=>mark(map(w),-.025+.038*i)),holdout:v.map((w,i)=>mark(map(w),.02+.045*i))};
}
const box=(pos,min,max,colour)=>({pos,min,max,...(colour?{colour}:{})});
const scene=()=>({
  near:box([1.88,3.6,1.4],[-.052,-.015,-.95],[.052,.015,.95],'#f57138'),
  far:box([3.9,8,1.4],[-.11,-.015,-2.05],[.11,.015,2.05],'#57d95c')
});

test('independent static projection fit recovers signed readout and absolute center offset in both directions',()=>{
  const {tool}=make();
  for(const [s,b,dir] of [[.042,.0065,'top-to-bottom'],[-.028,-.009,'bottom-to-top'],[0,.011,'global-like']]){
    const p=tool.calibrate(calibration(s,b));
    assert.equal(p.state,'calibrated');assert.equal(p.signedReadoutUs,Math.round(s*1e6));
    assert.equal(p.offsetUs,Math.round(b*1e6));assert.equal(p.direction,dir);
    assert.ok(p.fit.training.worst.pixelError<1e-8&&p.fit.holdout.worst.pixelError<1e-8);
  }
  const u=calibration();u.holdout[0].pixel[0]+=13;
  assert.equal(tool.calibrate(u).reason,'holdout-residual');
  assert.equal(tool.calibrate({...calibration(),maxReadoutMs:30}).reason,'calibration-outside-time-bounds');
});

test('row coverage, stationary camera and duplicate observations do not calibrate',()=>{
  const {tool}=make(),x=calibration();
  x.holdout=x.training.slice(0,4);
  assert.throws(()=>tool.calibrate(x),/new positions or frame times/);
  const c=camera();c.velocityMps=[0,0,0];
  assert.equal(tool.calibrate(calibration(.042,.0065,c)).reason,'insufficient-time-observability');
  const g=calibration();
  g.holdout.forEach(row=>row.pixel[1]=270);
  assert.equal(tool.calibrate(g).reason,'holdout-row-coverage');
});

test('self-consistent scanline and declared-depth correction round trip through rotated known motion',()=>{
  const {tool}=make(),c=camera(),F={pos:[20,-3,6],...axesFromRotation([8,-14,31])},
    transform=x=>toWorld(F,[x[0],x[1],x[2]-1.4]);
  c.origin=F.pos;c.rotDeg=[8,-14,31];c.velocityMps=toWorld({...F,pos:[0,0,0]},c.velocityMps);
  const p=tool.calibrate(calibration(.042,.0065,c,transform));
  assert.equal(p.state,'calibrated');
  for(let i=0;i<40;i++){
    const world=transform([1.1+.018*i,6+.013*i,-.6+.11*i]),frameS=.11;
    const direct=oracle(c,world,frameS),q=tool.predict(p,{frameS,world});
    assert.equal(q.state,'modeled');vecNear(q.rollingPx,direct.pixel);vecNear(q.globalPx,direct.global);
    assert.equal(q.rowTimeUs,Math.round(direct.t*1e6));
    const r=tool.correct(p,{frameS,pixel:q.rollingPx,depthM:q.depthM});
    assert.equal(r.state,'mapped');vecNear(r.world,world);vecNear(r.globalPx,q.globalPx);
  }
});

test('extreme vertical motion can put a point into two different rows; no fabricated unique mapping',()=>{
  const {tool}=make();
  const c=camera();c.velocityMps=[0,10,4];c.fov=2*Math.atan(.5)/rad;
  const p=tool.model({camera:c,rangeS:[-.2,.2],signedReadoutUs:100000});
  const q=tool.predict(p,{frameS:0,world:[0,.4,1.49]});
  assert.equal(q.state,'blocked');assert.equal(q.reason,'ambiguous-scanline');
  for(const i of [120,480]){
    const off=(i/600-.5)*.1,y=.4-10*off;
    const v=tool.correct(p,{frameS:0,pixel:[400,i],depthM:y});
    vecNear(v.world,[0,.4,1.49]);
  }
});

test('full frame must be bracketed for projection, while correction can use an individually safe row',()=>{
  const {tool}=make(),p=tool.model({...model(),rangeS:[0,.2]});
  const a=tool.predict(p,{frameS:0,world:[0,7,1.4]});
  assert.equal(a.reason,'unbracketed-frame');
  const q=tool.correct(p,{frameS:0,pixel:[350,500],depthM:7});
  assert.equal(q.state,'mapped');
  const r=tool.correct(p,{frameS:0,pixel:[350,10],depthM:7});
  assert.equal(r.reason,'unbracketed-row-or-center');
  assert.equal(tool.preview(p,{frameS:0,boxes:scene(),attach:false}).reason,'unbracketed-frame');
});

test('authored zero-readout is pixel-identical and no profile can be forged by an edited summary',()=>{
  const {tool}=make(),p=tool.model({...model(),signedReadoutUs:0});
  const q=tool.preview(p,{frameS:.15,boxes:scene(),raster:[96,72],attach:false});
  assert.deepEqual(q.review.frames[0],q.review.frames[1]);
  p.offsetUs=120000;
  near(tool.predict(p,{frameS:.15,world:[1.88,3.6,1.4]}).rowTimeUs,156500);
  assert.throws(()=>tool.predict({...p},{frameS:.15,world:[0,4,0]}),/original rolling/);
  const x=model();let ran=false;
  Object.defineProperty(x.camera,'velocityMps',{get(){ran=true;return [10,0,0];}});
  assert.throws(()=>tool.model(x),/own data/);assert.equal(ran,false);
});

test('static near-depth image skew grows faster than a similarly tall far object',()=>{
  const {tool}=make(),r=tool.model(model());
  function offset(y,z){
    const eye=toWorld({pos:[1.878,.0939,1.454775],...axesFromRotation([0,0,0])},[0,y,z]);
    return tool.predict(r,{frameS:.15,world:eye}).shiftPx[0];
  }
  const a=offset(3,.8),b=offset(7,7*.8/3);
  assert.ok(a>8&&b>2&&a/b>2.2);
  const q=tool.preview(r,{frameS:.15,boxes:scene(),raster:[128,96],attach:false});
  assert.equal(q.visualConfirmed,null);assert.equal(q.executed,false);
  assert.ok(q.review.frames[1].focusVisible.every(Boolean));
  assert.ok(q.rowTimeUs[0]<q.rowTimeUs[1]&&q.rowTimeUs[1]<q.rowTimeUs[2]);
});

test('public disconnected workflow emits a real two-panel PNG with a formerly vertical near pole slanted',{timeout:300000},async()=>{
  const id='auteur-scan-fit-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    const src='const p=scanFit.calibrate('+JSON.stringify(calibration())+');const q=scanFit.preview(p,'+
      JSON.stringify({frameS:.15,boxes:scene(),focus:['near','far']})+
      '); return {state:p.state,readout:p.readoutUs,offset:p.offsetUs,order:q.order,counts:q.review.frames.map(f=>f.counts),image:q.review.image,visual:q.visualConfirmed};';
    const r=await call('run',{code:src}),msg=r.content.find(c=>c.type==='text').text;
    assert.ok(!r.isError,msg);assert.equal(r._meta.requests,0);
    const v=/^=> ([\s\S]*)\n\(\d+ ms; 0 request\(s\) to the game carrying 0 native call\(s\)\)$/.exec(msg);
    assert.ok(v,msg);
    const q=JSON.parse(v[1]);assert.equal(q.state,'calibrated');
    assert.equal(q.readout,42000);assert.equal(q.offset,6500);assert.equal(q.image,1);assert.equal(q.visual,null);
    assert.deepEqual(q.order,['global center-time control','rolling scan']);assert.ok(q.counts.every(w=>w.owned>0));
    const images=r.content.filter(c=>c.type==='image');assert.equal(images.length,1);
    const bytes=Buffer.from(images[0].data,'base64'),W=bytes.readUInt32BE(16),H=bytes.readUInt32BE(20);
    assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');assert.equal(W,388);assert.equal(H,144);
    assert.ok(bytes.includes(Buffer.from('NOT GAME CAPTURE')));
    let i=8;const idat=[];
    while(i<bytes.length){
      const size=bytes.readUInt32BE(i),type=bytes.subarray(i+4,i+8).toString();
      if(type==='IDAT')idat.push(bytes.subarray(i+8,i+8+size));i+=12+size;
    }
    const raw=inflateSync(Buffer.concat(idat)),measure=(k,y)=>{
      const xs=[];
      for(let x=0;x<192;x++){
        const j=y*(W*3+1)+1+3*(x+k*196);
        if(raw[j]>160&&raw[j]>raw[j+1]*1.6)xs.push(x);
      }
      assert.ok(xs.length>0);
      return xs.reduce((a,b)=>a+b)/xs.length;
    };
    near(measure(0,49),measure(0,92),1);
    assert.ok(measure(1,49)-measure(1,92)>4);
  } finally {close();}
});
