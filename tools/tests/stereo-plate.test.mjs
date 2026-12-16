import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {crc32,deflateSync,inflateSync} from 'node:zlib';
import {install} from '../../mcp/lang/modules/stereo_plate.mjs';

const make=opts=>{
  const s={images:[]};return {s,tool:install({GtaError:Error,s,...opts}).globals.stereoPlate};
};
const w=40,h=20,Q=65535;
const salt=(x,y,k)=>(Math.imul(x+52,0x45d9f3b)^Math.imul(y+35,0x27d4eb2d)^Math.imul(k+20,0x119de1f3))|0;
const pattern=(x,y)=>[0,1,2].map(k=>32+((salt(x,y,k)^salt(x,y,k)>>>16)>>>0)%190);
const raster=(d=0,fn=pattern)=>{
  const b=Buffer.alloc(w*h*3);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++)b.set(fn(x+d,y),(y*w+x)*3);
  return b;
};
const base=b=>({rgb8:b.toString('base64')});
const fixture=extra=>({width:w,height:h,focalPx:50,unitM:.001,reference:base(raster()),primary:{offsetM:.24,raster:base(raster(4))},
  witnesses:[{offsetM:-.36,raster:base(raster(-6))},{offsetM:.48,raster:base(raster(8))}],disparityPx:[1,12],...extra});
const approx=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<tol,JSON.stringify({a,b,tol}));
function chunk(t,d){
  const b=Buffer.alloc(d.length+12);
  b.writeUInt32BE(d.length);b.write(t,4,4,'ascii');d.copy(b,8);
  b.writeUInt32BE(crc32(b.subarray(4,-4)),b.length-4);return b;
}
function encode(buf){
  const hd=Buffer.alloc(13),row=Buffer.alloc(h*(w*3+1));
  hd.writeUInt32BE(w);hd.writeUInt32BE(h,4);hd[8]=8;hd[9]=2;
  for(let y=0;y<h;y++)buf.copy(row,y*(w*3+1)+1,y*w*3,(y+1)*w*3);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',hd),chunk('sRGB',Buffer.from([0])),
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

test('dense rectified signal produces exact metric axial depth, same-view RGB and both independent witnesses',()=>{
  const {s,tool}=make(),fit=tool.solve(fixture());
  assert.equal(fit.state,'partial');assert.ok(fit.counts.supported>400);
  const a=tool.probe(fit,[[18,10],[24,4],[25,14]]).points;
  const depth=img(s,fit.depthImage),adapter=tool.plate(fit),LE=Buffer.from(adapter.depth16le,'base64');
  assert.deepEqual([depth.w,depth.h,depth.bits,depth.c],[w,h,16,4]);assert.ok(!depth.tags.includes('sRGB'));
  a.forEach(q=>{
    const [x,y]=q.pixel;
    assert.equal(q.status,'supported');assert.equal(q.disparityPx,4);assert.equal(q.depthM,3);
    assert.ok(q.samplingDepthRangeM[0]<3&&q.samplingDepthRangeM[1]>3);
    assert.equal(q.primaryCost8,0);assert.equal(q.maxWitnessCost8,0);assert.equal(q.witnesses,2);
    assert.deepEqual(depth.pixel(x,y),[3000,3000,3000,Q]);
    assert.equal(LE.readUInt16LE((y*w+x)*2),3000);
  });
  assert.equal(LE.readUInt16LE(0),0);assert.equal(adapter.rgb8,base(raster()).rgb8);
  assert.equal(fit.visualConfirmed,null);assert.equal(fit.executed,false);
});

test('withheld misalignment rejects a good primary fit instead of treating a wrong held-out view as missing',()=>{
  const {s,tool}=make(),f=fixture();
  f.witnesses[1].raster=base(raster(10));
  const p=tool.solve(f);
  assert.ok(p.counts.witness_conflict>400);
  const q=tool.probe(p,[[18,10]]).points[0];
  assert.equal(q.status,'witness_conflict');
  assert.equal(q.depthM,null);
  assert.equal(Buffer.from(img(s,p.evidenceImage).pixel(18,10)).toString('hex'),p.legend.witness_conflict);
});

test('repeating horizontal texture and a missing withheld observation are distinct refusal paths',()=>{
  const {tool}=make(),stripe=(x,y)=>pattern(((x%3)+3)%3,y);
  const f=fixture({reference:base(raster(0,stripe)),primary:{offsetM:.24,raster:base(raster(4,stripe))},
    witnesses:[{offsetM:-.42,raster:base(raster(-7,stripe))}],disparityPx:[2,9]});
  const p=tool.solve(f);
  assert.ok(p.counts.ambiguous>300);
  const a=tool.probe(p,[[18,10]]).points[0];
  assert.equal(a.status,'ambiguous');
  const g=fixture({witnesses:[{offsetM:-.36,raster:{rgba8:Buffer.alloc(w*h*4).toString('base64')}}]});
  const no=tool.solve(g);
  assert.equal(no.state,'blocked');assert.ok(no.counts.weak_witness>400);
  assert.equal(tool.probe(no,[[18,10]]).points[0].status,'weak_witness');
});

test('repeated reference patch makes reverse correspondence ambiguous even with good forward matching',()=>{
  const {tool}=make(),f=fixture(),left=raster(),right=raster(4);
  // Two non-overlapping left patches (x=13 and x=19) contain the same 5x5 patch
  // as right x=9. Left13 and left19 each have one low-cost forward candidate.
  for(let y=8;y<=12;y++)for(let x=17;x<=21;x++){
    const i=(y*w+x)*3,j=(y*w+x-10)*3;right.copy(left,i,j,j+3);
  }
  f.reference=base(left);
  const a=tool.solve(f),r=tool.probe(a,[[13,10],[19,10]]).points;
  assert.deepEqual(r.map(q=>q.status),['reverse_disagrees','reverse_disagrees']);
});

test('raw alpha holes, geometry guards and unknown zero depth remain explicit',()=>{
  const {tool}=make(),f=fixture(),L=Buffer.alloc(w*h*4),rgb=raster();
  for(let i=0;i<w*h;i++){rgb.copy(L,i*4,i*3,i*3+3);L[i*4+3]=255;}
  L[(10*w+18)*4+3]=128;
  f.reference={rgba8:L.toString('base64')};
  const a=tool.solve(f),m=tool.plate(a),z=Buffer.from(m.depth16le,'base64');
  assert.equal(tool.probe(a,[[18,10]]).points[0].depthM,null);assert.equal(z.readUInt16LE((10*w+18)*2),0);
  const d=fixture({focalPx:8,unitM:.05,primary:{offsetM:.01,raster:base(raster(4))},
    witnesses:[{offsetM:-.02,raster:base(raster(-8))}]});
  const b=tool.solve(d);
  assert.equal(b.state,'blocked');assert.ok(b.counts.encoded_range>400);
  assert.throws(()=>tool.plate(b),/supported source pixels/);
  const wrong=fixture();wrong.witnesses[0].offsetM=.24;
  assert.throws(()=>tool.solve(wrong),/distinct/);
});

test('opaque PNG attachments are understood but recoded duplicate views and forged receipts do not validate',()=>{
  let session={};
  const {s,tool}=make({E:{als:{getStore:()=>session}}}),f=fixture();
  s.images.push({data:encode(raster()),mimeType:'image/png'});
  f.reference={image:1};
  const p=tool.solve(f);
  assert.equal(tool.probe(p,[[18,10]]).points[0].depthM,3);
  assert.throws(()=>tool.plate({...p}),/original solved/);
  session={};
  assert.throws(()=>tool.probe(p,[[20,8]]),/this script/);
  const x=fixture();x.witnesses[0].raster={png:encode(raster(4))};
  assert.deepEqual(tool.solve(x).issues,['repeated_decoded_view']);
});

test('public disconnected workflow emits two real PNGs and a verified axial-depth adapter with zero game traffic',{timeout:30000},async()=>{
  const token='offline-stereo-plate-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+token:join(tmpdir(),token);
  process.env.AUTEUR_DATA=join(tmpdir(),token+'-missing');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try{
    const help=await call('help',{goal:'stereoPlate.solve'});
    assert.match(help.content[0].text,/stereoPlate\.solve/);
    const r=await call('run',{code:'const m=stereoPlate.solve('+JSON.stringify(fixture())+');'
      +' const a=stereoPlate.probe(m,[[18,10]]).points[0], k=stereoPlate.plate(m);'
      +' return {ready:m.state,checked:m.counts.supported,probe:a,encodedSize:k.depth16le.length,visual:m.visualConfirmed};'});
    const t=r.content.find(v=>v.type==='text').text;
    assert.ok(!r.isError,t);
    assert.equal(r._meta.requests,0);assert.match(t,/0 request\(s\) to the game carrying 0 native call\(s\)/);
    const v=JSON.parse(t.slice(t.indexOf('=> ')+3,t.lastIndexOf('\n(')));
    assert.equal(v.ready,'partial');assert.ok(v.checked>400);assert.equal(v.visual,null);
    assert.equal(v.probe.code16,3000);assert.equal(v.probe.witnesses,2);
    assert.equal(v.encodedSize,Math.ceil(w*h*2/3)*4);
    const pics=r.content.filter(q=>q.type==='image').map(q=>decode(q.data));
    assert.equal(pics.length,2);assert.equal(pics[0].bits,16);
    assert.deepEqual(pics[0].pixel(18,10),[3000,3000,3000,Q]);
  } finally { close(); }
});
