import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {crc32,deflateSync,inflateSync} from 'node:zlib';
import {install} from '../../mcp/lang/modules/mirror_probe.mjs';

const make=opts=>{
  const s={images:[]};return {s,tool:install({GtaError:Error,s,...opts}).globals.mirrorProbe};
};
const Q=65535,w=24,h=24,r=9,cx=11.5,cy=11.5;
const environment=([x,y,z])=>[1.22+.24*x+.15*y,.52+.21*y+.10*z,.79+.14*z-.14*x];
const axes=[
  ['south',[0,-1,0],[1,0,0],[0,0,1]],
  ['east',[1,0,0],[0,1,0],[0,0,1]],
  ['zenith',[0,0,1],[1,0,0],[0,1,0]],
  ['north',[0,1,0],[-1,0,0],[0,0,1]],
  ['west',[-1,0,0],[0,-1,0],[0,0,1]],
  ['nadir',[0,0,-1],[1,0,0],[0,-1,0]],
];
function image(axis,offset=0){
  const [,N,U,V]=axis,b=Buffer.alloc(w*h*8);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const u=(x-cx)/r,v=(cy-y)/r,z2=1-u*u-v*v;
    if(z2<=0)continue;
    const z=Math.sqrt(z2),n=N.map((k,i)=>z*k+u*U[i]+v*V[i]),d=n.map((k,i)=>2*z*k-N[i]),
      L=environment(d).map(q=>Math.min(2,q+offset)),at=(y*w+x)*8;
    for(let i=0;i<3;i++)b.writeUInt16BE(Math.round(Q*L[i]/2),at+i*2);
    b.writeUInt16BE(Q,at+6);
  }
  return b;
}
const file=(a,i,offset=0)=>({id:a[0],role:i<3?'build':'witness',imageSize:[w,h],circle:[cx,cy,r],toCamera:a[1],upHint:a[3],
  encoding:'linear16',mapWhite:2,raster:{rgba16:image(a,offset).toString('base64')}});
const fixture=()=>({output:[32,16],frames:axes.map((a,i)=>file(a,i)),mapWhite:2,minCos:.39,absTol:.03,relativeTol:.08});
function chunk(t,d){
  const b=Buffer.alloc(d.length+12);
  b.writeUInt32BE(d.length);b.write(t,4,4,'ascii');d.copy(b,8);
  b.writeUInt32BE(crc32(b.subarray(4,-4)),b.length-4);return b;
}
function encode(buf,extra=[]){
  const hd=Buffer.alloc(13),row=Buffer.alloc(h*(w*8+1));
  hd.writeUInt32BE(w);hd.writeUInt32BE(h,4);hd[8]=16;hd[9]=6;
  for(let y=0;y<h;y++){
    row[y*(w*8+1)]=1;
    for(let i=0;i<w*8;i++)row[y*(w*8+1)+i+1]=buf[y*w*8+i]-(i>=8?buf[y*w*8+i-8]:0);
  }
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',hd),...extra,
    chunk('IDAT',deflateSync(row)),chunk('IEND',Buffer.alloc(0))]).toString('base64');
}
function decode(s){
  const b=Buffer.from(s,'base64'),w=b.readUInt32BE(16),h=b.readUInt32BE(20),bits=b[24],c=b[25]===6?4:3,d=[],tags=[];
  assert.equal(b.toString('hex',0,8),'89504e470d0a1a0a');
  for(let i=8;i<b.length;){
    const n=b.readUInt32BE(i),t=b.toString('ascii',i+4,i+8),e=i+8+n;
    assert.equal(crc32(b.subarray(i+4,e)),b.readUInt32BE(e));
    if(t==='IDAT')d.push(b.subarray(i+8,e));
    tags.push(t);i=e+4;
  }
  const bytes=bits/8,stride=w*c*bytes+1,rows=inflateSync(Buffer.concat(d));
  assert.equal(rows.length,h*stride);
  return {w,h,c,bits,tags,pixel:(x,y)=>Array.from({length:c},(_,i)=>{
    const at=y*stride+1+(x*c+i)*bytes;
    return bits===16?rows.readUInt16BE(at):rows[at];
  })};
}
const img=(s,i)=>decode(s.images[i-1].data);
function near(q,tol=.03) {
  const values=environment(q.direction);
  assert.ok(q.radiance.every((v,i)=>Math.abs(values[i]-v)<tol),JSON.stringify({q,values}));
}

test('reconstruct composed nonuniform environment in multiple directions, preserving above-reference values and exact data words',()=>{
  const {s,tool}=make(),fit=tool.solve(fixture());
  assert.ok(fit.state==='mapped'||fit.state==='partial',JSON.stringify(fit));
  assert.ok(fit.counts.supported>400);assert.ok(fit.maxDelivered>1.45);
  assert.ok(fit.solidAngleCoverage>.8&&fit.solidAngleCoverage<=1);
  const a=tool.probe(fit,[[16,7],[7,7],[24,7],[14,2],[14,13],[0,7],[31,7]]).points;
  const H=img(s,fit.radianceImage),S=img(s,fit.previewImage);
  assert.deepEqual([H.w,H.h,H.bits,H.c],[32,16,16,4]);assert.ok(!H.tags.includes('sRGB'));assert.ok(S.tags.includes('sRGB'));
  a.forEach(q=>{
    assert.equal(q.status,'supported');
    assert.ok(q.buildSamples>=2&&q.independentWitnesses>0);
    near(q);
    assert.deepEqual(H.pixel(...q.pixel),[...q.code16,65535]);
  });
  assert.ok(a[0].direction[1]>.95);assert.ok(a[2].direction[0]>.95);
  assert.ok(Math.abs(a[5].radiance[0]-a[6].radiance[0])<.055);
  assert.equal(fit.visualConfirmed,null);assert.equal(fit.executed,false);
});

test('withheld inputs cannot change delivered fits; contradictory witness directions are unknown and stay alpha zero',()=>{
  const {s,tool}=make(),bad=fixture();
  bad.frames[3]=file(axes[3],3,.23); // independently oriented but incompatible exposure
  const a=tool.solve(fixture()),b=tool.solve(bad);
  assert.equal(b.state,'partial');assert.ok(b.counts.witness_conflict>300);
  const q=tool.probe(b,[[16,7]]).points[0];
  assert.equal(q.status,'witness_conflict');assert.equal(q.radiance,null);
  assert.deepEqual(img(s,b.radianceImage).pixel(16,7),[0,0,0,0]);
  assert.equal(Buffer.from(img(s,b.evidenceImage).pixel(16,7)).toString('hex'),b.legend.witness_conflict);
  const ok=tool.probe(a,[[16,7]]).points[0];
  assert.equal(ok.status,'supported');near(ok);
});

test('limited view geometry, unavailable witness and insufficient output range stay separate',()=>{
  const {tool}=make(),f=fixture();
  f.frames=[...f.frames.slice(0,3),f.frames[3]];
  const cropped=tool.solve(f);
  assert.equal(cropped.state,'partial');assert.ok(cropped.counts.weak_witness>0);
  assert.equal(tool.probe(cropped,[[0,7]]).points[0].status,'weak_witness');
  const restrained=tool.solve({...fixture(),mapWhite:1.02});
  assert.equal(restrained.state,'partial');assert.ok(restrained.counts.export_range>250);
  const copy=fixture();
  copy.frames[0].toCamera=[1,0,0];copy.frames[1].toCamera=[1,0,0];copy.frames[2].toCamera=[1,0,0];
  copy.frames[2].upHint=[0,0,1];
  const d=tool.solve(copy);
  assert.equal(d.state,'blocked');assert.ok(d.counts.insufficient_view_angle>100);
});

test('accept same-script 16-bit PNG radiance input, reject recoded duplicate or conflicting sRGB metadata',()=>{
  const {s,tool}=make(),f=fixture();
  s.images.push({data:encode(image(axes[0])),mimeType:'image/png'});
  f.frames[0].raster={image:1};
  const b=tool.solve(f);
  assert.ok(b.counts.supported>400);
  const dup=fixture();
  const changedMatte=image(axes[0]);changedMatte[0]=255;changedMatte[7]=30;
  dup.frames[3].raster={png:encode(changedMatte)};
  assert.deepEqual(tool.solve(dup).issues,['repeated_decoded_probe']);
  const bad=fixture();bad.frames[0].raster={png:encode(image(axes[0]),[chunk('sRGB',Buffer.from([0]))])};
  assert.throws(()=>tool.solve(bad),/contradicts/);
  const broken=Buffer.from(encode(image(axes[0])),'base64');broken[30]^=1;
  bad.frames[0].raster={png:broken.toString('base64')};
  assert.throws(()=>tool.solve(bad),/invalid PNG chunk/);
});

test('masked footprints are not bright/dark samples, and forged or stale receipts do not expand the map',()=>{
  let session={};
  const {s,tool}=make({E:{als:{getStore:()=>session}}}),f=fixture();
  for(const [i,frame] of f.frames.entries()){
    if(i<3)continue;
    const bytes=Buffer.from(frame.raster.rgba16,'base64');
    for(let q=6;q<bytes.length;q+=8)bytes.writeUInt16BE(i+1,q); // a fractional alpha is not known signal
    frame.raster={rgba16:bytes.toString('base64')};
  }
  const a=tool.solve(f);
  assert.equal(a.state,'blocked');assert.equal(a.radianceImage,null);assert.ok(a.evidenceImage);
  assert.equal(tool.probe(a,[[16,7]]).points[0].status,'weak_witness');
  assert.throws(()=>tool.probe({...a},[[16,7]]),/original solved/);
  assert.throws(()=>tool.probe(a,[[32,7]]),/outside angular raster/);
  session={};
  assert.throws(()=>tool.probe(a,[[16,7]]),/this script/);
  s.images.push(...Array(9).fill({data:'small',mimeType:'image/jpeg'}));
  const b=tool.solve(fixture());
  assert.deepEqual(b.issues,['attachment_budget']);
  assert.equal(s.images.length,10);
});

test('continuous source colors are not decoded as display values on the linear16 route',()=>{
  const {tool}=make(),f=fixture();
  f.mapWhite=4; // only output code scale changes
  const a=tool.solve(f),r=tool.probe(a,[[16,7],[8,7]]).points;
  r.forEach(q=>near(q));
  const b=tool.solve(fixture()),same=tool.probe(b,[[16,7],[8,7]]).points;
  for(let i=0;i<r.length;i++)for(let k=0;k<3;k++){
    assert.ok(Math.abs(r[i].radiance[k]-same[i].radiance[k])<.00007);
    assert.ok(Math.abs(r[i].code16[k]*2-same[i].code16[k])<=1);
  }
});

test('public disconnected workflow emits three real PNGs and recovers source luminance above reference with zero traffic',{timeout:300000},async()=>{
  const token='offline-mirror-probe-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+token:join(tmpdir(),token);
  process.env.AUTEUR_DATA=join(tmpdir(),token+'-missing');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try{
    const help=await call('help',{goal:'mirrorProbe.solve'});
    assert.match(help.content[0].text,/mirrorProbe\.solve/);
    const r=await call('run',{code:'const m=mirrorProbe.solve('+JSON.stringify(fixture())+');'
      +' const a=mirrorProbe.probe(m,[[16,7]]).points[0];'
      +' return {ready:m.state,checked:m.counts.supported,probe:a,visual:m.visualConfirmed};'});
    const t=r.content.find(v=>v.type==='text').text;
    assert.ok(!r.isError,t);
    assert.equal(r._meta.requests,0);assert.match(t,/0 request\(s\) to the game carrying 0 native call\(s\)/);
    const v=JSON.parse(t.slice(t.indexOf('=> ')+3,t.lastIndexOf('\n(')));
    assert.ok(v.checked>400);assert.equal(v.probe.status,'supported');assert.ok(v.probe.radiance[0]>1.35);
    near(v.probe);assert.equal(v.visual,null);
    const pics=r.content.filter(q=>q.type==='image').map(q=>decode(q.data));
    assert.equal(pics.length,3);assert.equal(pics[1].bits,16);
    assert.deepEqual(pics[1].pixel(16,7),[...v.probe.code16,65535]);
  } finally { close(); }
});
