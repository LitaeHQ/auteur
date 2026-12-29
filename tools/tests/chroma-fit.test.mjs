import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {inflateSync} from 'node:zlib';
import {install} from '../../mcp/lang/modules/chroma_fit.mjs';

const make=()=>{const s={images:[]};return {s,tool:install({GtaError:Error,s}).globals.chromaFit};};
const near=(x,y,t=1e-8)=>assert.ok(Math.abs(x-y)<t,x+' != '+y);
const vecNear=(a,b,t)=>a.forEach((v,i)=>near(v,b[i],t));
const params=()=>({raster:[64,64],centerPx:[32,32],supportRadiusPx:34,
 channels:{red:{offsetPx:[.45,-.28],a:.06,b:.04},blue:{offsetPx:[-.55,.37],a:-.045,b:-.035}}});
function mapping(p,id,u){
  if(id==='green')return u;
  const c=p.channels[id],d=u.map((x,i)=>x-p.centerPx[i]),Q=(d[0]**2+d[1]**2)/2048;
  return u.map((x,i)=>x+c.offsetPx[i]+d[i]*(c.a+c.b*Q));
}
function mark(p,r,a){
  const t=a*Math.PI/180,u=[p.centerPx[0]+r*Math.cos(t),p.centerPx[1]+r*Math.sin(t)];
  return {green:u,red:mapping(p,'red',u),blue:mapping(p,'blue',u)};
}
const chart=()=>({raster:[64,64],centerPx:[32,32],tolerancePx:.15,
  training:[[8,10],[13,130],[22,250],[18,305],[25,50],[30,145],[29,225],[35,310],[23,40]].map(x=>mark(params(),...x)),
  holdout:[[35,38],[34,133],[36,224],[34,318]].map(x=>mark(params(),...x))});
const grey=(x,y)=>Math.round(128+53*Math.sin(.28*x)+46*Math.sin(.33*y));
function plate(){
  const m=params(),out=Buffer.alloc(64*64*3);
  function inverse(id,p){
    if(id==='green')return p;
    const c=m.channels[id],v=p.map((x,i)=>x-32-c.offsetPx[i]),t=Math.hypot(...v);
    if(!t)return [32,32];
    let a=0,b=80;
    for(let i=0;i<60;i++){
      const n=(a+b)/2,r=n*(1+c.a+c.b*n*n/2048);
      if(r<t)a=n;else b=n;
    }
    const r=(a+b)/2;
    return v.map(d=>32+d*r/t);
  }
  for(let y=0;y<64;y++)for(let x=0;x<64;x++)['red','green','blue'].forEach((k,i)=>{
    const p=inverse(k,[x+.5,y+.5]);out[(y*64+x)*3+i]=grey(...p);
  });
  return out;
}
function decode(b64){
  const bytes=Buffer.from(b64,'base64'),w=bytes.readUInt32BE(16),h=bytes.readUInt32BE(20);
  assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');assert.equal(bytes[25],6);
  let i=8;const idat=[];
  while(i<bytes.length){
    const size=bytes.readUInt32BE(i),type=bytes.subarray(i+4,i+8).toString();
    if(type==='IDAT')idat.push(bytes.subarray(i+8,i+8+size));i+=12+size;
  }
  const raw=inflateSync(Buffer.concat(idat));
  return {w,h,bytes,pixel:(x,y)=>[...raw.subarray(y*(w*4+1)+1+x*4,y*(w*4+1)+5+x*4)]};
}

test('independent held-out chart recovers both colour-plane maps without conflating them',()=>{
  const {tool}=make(),x=chart(),p=tool.calibrate(x);
  assert.equal(p.state,'calibrated');near(p.supportRadiusPx,34);
  assert.ok(p.holdout.worst.errorPx<1e-8);
  for(const k of ['red','blue']){
    vecNear(p.channels[k].offsetPx,params().channels[k].offsetPx);
    near(p.channels[k].a,params().channels[k].a);near(p.channels[k].b,params().channels[k].b);
  }
  const q=tool.sources(p,[[32,32],[50,32],[17,38]]).points;
  q.forEach(x=>{
    assert.equal(x.state,'mapped');
    vecNear(x.redPx,mapping(params(),'red',x.targetPx));vecNear(x.bluePx,mapping(params(),'blue',x.targetPx));
    assert.deepEqual(x.greenPx,x.targetPx);
  });
  x.holdout[0].red[0]+=.9;
  const b=tool.calibrate(x);
  assert.equal(b.reason,'holdout-residual');assert.equal(b.holdout.worst.channel,'red');
  assert.throws(()=>tool.sources(b,[[32,32]]),/original/);
});

test('missing heldout quadrant, reused mark and degenerate radial series are rejected',()=>{
  const {tool}=make();const x=chart(),m=params();
  x.holdout[2]=mark(m,33,45);
  assert.equal(tool.calibrate(x).reason,'insufficient-heldout-radius');
  x.holdout[2]=x.training[1];
  assert.throws(()=>tool.calibrate(x),/independent/);
  const a=chart();a.training=[0,24,57,81,114,156,182,239,286,320].map(t=>mark(m,27,t));
  assert.equal(tool.calibrate(a).reason,'rank-deficient-calibration');
});

test('authored profile refuses folding or excessive motion; supported radius and sensor are separate',()=>{
  const {tool}=make(),p=params();
  p.channels.red.b=-.8;
  assert.equal(tool.model(p).reason,'non-monotone-channel');
  const q=params();q.maxShiftPx=1;
  assert.equal(tool.model(q).reason,'shift-exceeds-limit');
  const x=params();x.supportRadiusPx=44;
  const m=tool.model(x),rows=tool.sources(m,[[61,34],[.5,.5],[32,32]]).points;
  assert.equal(rows[0].reason,'channel-footprint-outside-sensor');
  assert.deepEqual(rows[0].missing,['red']);assert.equal(rows[1].reason,'outside-validated-radius');
  assert.equal(rows[2].state,'mapped');
});

test('whole safe crop extrema include edge interior values and agree with independent dense points',()=>{
  const {tool}=make(),x=params();x.supportRadiusPx=43.5;
  x.channels.red={offsetPx:[2.8,.4],a:.14,b:-.10};const m=tool.model(x);
  const q=tool.crop(m,{aspect:1.55,guardPx:.3,centerPx:[35,30]});
  assert.equal(q.state,'planned');const [l,t,r,b]=q.region;
  assert.ok(q.footprint.projected.red[2]>mapping(x,'red',[r-.5,t+.5])[0]);
  for(let iy=0;iy<=100;iy++)for(let ix=0;ix<=100;ix++){
    const uv=[l+.5+(r-l-1)*ix/100,t+.5+(b-t-1)*iy/100];
    for(const k of ['red','green','blue']){
      const p=mapping(x,k,uv),e=q.footprint.projected[k];
      assert.ok(p.every((v,i)=>v>=e[i]-1e-10&&v<=e[i+2]+1e-10&&v>=.8-1e-10&&v<=63.2+1e-10));
    }
  }
  const row=tool.sources(m,[[r-.5,32]],{guardPx:.3}).points[0];
  assert.equal(row.state,'mapped');near(row.redPx[0],q.footprint.projected.red[2]);
});

test('full unknown corner pixels stay transparent and strict complete operation refuses before attachments',()=>{
  const {tool,s}=make(),m=tool.model(params()),rgb8=plate().toString('base64');
  const q=tool.apply(m,{rgb8,requireComplete:true});
  assert.equal(q.state,'blocked');assert.equal(q.footprint.reason,'outside-validated-radius');assert.equal(s.images.length,0);
  const a=tool.apply(m,{rgb8});
  assert.equal(a.state,'partial');assert.ok(a.review.counts.missingRadius>0);
  const image=decode(s.images[0].data);
  assert.deepEqual(image.pixel(0,0),[0,0,0,0]);assert.equal(image.pixel(32,32)[3],255);
  assert.equal(a.visualConfirmed,null);assert.equal(a.executed,false);
});

test('bilinear red-channel half pixel interpolation is linear-light, not an encoded-sRGB average',()=>{
  const {tool,s}=make(),p=params();
  p.channels={red:{offsetPx:[.5,0],a:0,b:0},blue:{offsetPx:[0,0],a:0,b:0}};
  const m=tool.model(p),a=Buffer.alloc(64*64*3);
  for(let y=0;y<64;y++)a[(y*64+32)*3]=255;
  const q=tool.apply(m,{rgb8:a.toString('base64'),region:[31,31,32,32],requireComplete:true});
  assert.equal(q.state,'aligned');
  const k=decode(s.images[0].data);
  assert.deepEqual(k.pixel(0,0),[188,0,0,255]);
});

test('original calibration is private, input data accessors and malformed plates do not run',()=>{
  const {tool}=make(),x=params(),m=tool.model(x),a=tool.sources(m,[[30,30]]);
  m.channels.red.offsetPx[0]=100;x.channels.red.a=.7;
  assert.deepEqual(tool.sources(m,[[30,30]]),a);
  assert.throws(()=>tool.sources({...m},[[30,30]]),/original/);
  assert.throws(()=>tool.apply(m,{rgb8:'AA=='}),/RGB8 base64/);
  const v=chart();let ran=false;
  Object.defineProperty(v.holdout[1],'red',{get(){ran=true;return [10,10];}});
  assert.throws(()=>tool.calibrate(v),/own data/);assert.equal(ran,false);
});

test('public disconnected workflow really removes synthetic color fringing from supplied RGB8 plate',{timeout:300000},async()=>{
  const id='auteur-chroma-fit-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    const raw=plate();
    const src='const p=chromaFit.calibrate('+JSON.stringify(chart())+'); const crop=chromaFit.crop(p);'+
      ' const q=chromaFit.apply(p,{rgb8:'+JSON.stringify(raw.toString('base64'))+',region:crop.region,requireComplete:true});'+
      ' return {profile:p.state,state:q.state,image:q.review.image,region:crop.region,counts:q.review.counts,visual:q.visualConfirmed};';
    const r=await call('run',{code:src}),msg=r.content.find(c=>c.type==='text').text;
    assert.ok(!r.isError,msg);assert.equal(r._meta.requests,0);
    const v=/^=> ([\s\S]*)\n\(\d+ ms; 0 request\(s\) to the game carrying 0 native call\(s\)\)$/.exec(msg);
    assert.ok(v,msg);
    const q=JSON.parse(v[1]);assert.equal(q.profile,'calibrated');assert.equal(q.state,'aligned');
    assert.equal(q.visual,null);assert.equal(q.image,1);
    const images=r.content.filter(c=>c.type==='image');assert.equal(images.length,1);
    const k=decode(images[0].data),[l,t]=q.region;
    assert.ok(k.bytes.includes(Buffer.from('NOT GAME CAPTURE')));
    assert.equal(q.counts.aligned,k.w*k.h);assert.equal(q.counts.missingRadius,0);assert.equal(q.counts.missingChannel,0);
    let before=0,after=0;
    for(let y=0;y<k.h;y++)for(let x=0;x<k.w;x++){
      const j=((y+t)*64+x+l)*3,n=k.pixel(x,y);
      assert.equal(n[3],255);
      before+=Math.abs(raw[j]-raw[j+1])+Math.abs(raw[j+2]-raw[j+1]);
      after+=Math.abs(n[0]-n[1])+Math.abs(n[2]-n[1]);
    }
    assert.ok(before>35000);assert.ok(after<before*.15,[before,after]);
  } finally {close();}
});
