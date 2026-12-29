import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {crc32,deflateSync,inflateSync} from 'node:zlib';
import {install} from '../../mcp/lang/modules/shadow_catcher.mjs';

const w=12,h=10,region=[4,2,12,10],controls=[[0,0,4,8]],p=(x,y)=>(y*w+x)*3;
const neutral=[128,128,128],color=[121,147,180],identity=[255,255,255];
const clip=x=>Math.round(Math.max(0,Math.min(x,255)));
const lin=n=>(n/=255)<=.04045?n/12.92:((n+.055)/1.055)**2.4;
const srgb=a=>clip(255*(a<=.0031308?12.92*a:1.055*a**(1/2.4)-.055));
const pixel=(n,t,encoding)=>encoding==='srgb8'?srgb(lin(n)*t/255):clip(n*t/255);
const tone=[[112,128,144],[208,216,224],[152,165,185],[172,180,190],[235,239,240]];
const base64=b=>({rgb8:b.toString('base64')});
const raster=(scene,shade=false,encoding='linear8')=>{
  const b=Buffer.alloc(w*h*3);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    let rgb;
    if(x>=4&&y>=2) {
      const t=x<6?color:x<10?neutral:identity;
      rgb=tone[scene].map((n,c)=>shade?pixel(n,t[c],encoding):n);
    }else{
      const k=(x+y)%2?90:180;
      rgb=[k,k+6,k-4];
    }
    b.set(rgb,p(x,y));
  }
  return b;
};
const fixture=(encoding='linear8')=>({width:w,height:h,encoding,region,controls,
  pairs:[0,1,2].map(n=>({id:['low','high','middle'][n],role:n===2?'witness':'build',
    lit:base64(raster(n,false,encoding)),occluded:base64(raster(n,true,encoding))})),
});
const make=opts=>{
  const s={images:[]};
  return {s,tool:install({GtaError:Error,s,...opts}).globals.shadowCatcher};
};
function rawChunk(t,d) {
  const b=Buffer.alloc(d.length+12);
  b.writeUInt32BE(d.length);b.write(t,4,4,'ascii');d.copy(b,8);
  b.writeUInt32BE(crc32(b.subarray(4,-4)),b.length-4);return b;
}
function encode(buf,extra=[],channels=3) {
  const head=Buffer.alloc(13),rows=Buffer.alloc(h*(w*channels+1));
  head.writeUInt32BE(w);head.writeUInt32BE(h,4);head[8]=8;head[9]=channels===3?2:6;
  for(let y=0;y<h;y++)buf.copy(rows,y*(w*channels+1)+1,y*w*channels,(y+1)*w*channels);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),rawChunk('IHDR',head),...extra,
    rawChunk('IDAT',deflateSync(rows)),rawChunk('IEND',Buffer.alloc(0))]).toString('base64');
}
function decode(s) {
  const b=Buffer.from(s,'base64'),w=b.readUInt32BE(16),h=b.readUInt32BE(20),c=b[25]===6?4:3,d=[],tags=[];
  assert.equal(b.toString('hex',0,8),'89504e470d0a1a0a');
  for(let i=8;i<b.length;) {
    const n=b.readUInt32BE(i),t=b.toString('ascii',i+4,i+8),e=i+8+n;
    assert.equal(crc32(b.subarray(i+4,e)),b.readUInt32BE(e));
    if(t==='IDAT')d.push(b.subarray(i+8,e));
    tags.push(t);i=e+4;
  }
  const stride=w*c+1,rows=inflateSync(Buffer.concat(d));
  assert.equal(rows.length,h*stride);
  return {c,tags,pixel:(x,y)=>[...rows.subarray(y*stride+1+x*c,y*stride+1+(x+1)*c)]};
}
const img=(s,i)=>decode(s.images[i-1].data);
const tag=(i,x,y)=>Buffer.from(i.pixel(x,y)).toString('hex');
const change=(f,n,kind,x,y,rgb)=>{
  const b=Buffer.from(f.pairs[n][kind].rgb8,'base64');b.set(rgb,p(x,y));f.pairs[n][kind]=base64(b);
};

test('transfer RGB and neutral shadow over different destination, with exact unchanged surround and checked integer coefficient bytes',()=>{
  const {s,tool}=make(),fit=tool.solve(fixture()),dst=raster(3),apply=tool.apply(fit,base64(dst));
  assert.equal(fit.state,'fitted');
  assert.equal(fit.counts.measured,48);
  assert.equal(fit.counts.unchanged,16);
  assert.equal(fit.counts.outside,56);
  assert.equal(apply.state,'applied');
  assert.equal(apply.changed,48);
  assert.equal(fit.visualConfirmed,null);assert.equal(apply.visualConfirmed,null);
  assert.equal(fit.executed,false);assert.equal(apply.executed,false);
  const t=img(s,fit.transmissionImage), f=img(s,fit.evidenceImage),d=img(s,apply.image);
  assert.equal(t.c,4);
  assert.deepEqual(t.pixel(0,0),[0,0,0,0]);assert.deepEqual(t.pixel(10,4),[255,255,255,255]);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++) {
    const q=[...dst.subarray(p(x,y),p(x,y)+3)];
    if(x>=4&&x<10&&y>=2) {
      const expect=t.pixel(x,y);
      assert.equal(expect[3],255);
      assert.deepEqual(d.pixel(x,y),q.map((v,c)=>pixel(v,expect[c],'linear8')));
      const target=x<6?color:neutral;
      assert.ok(expect.slice(0,3).every((v,c)=>Math.abs(v-target[c])<=1));
      assert.equal(tag(f,x,y),fit.legend.measured);
    }else assert.deepEqual(d.pixel(x,y),q);
  }
  assert.ok(!t.tags.includes('sRGB'));assert.ok(!d.tags.includes('sRGB'));
});

test('sRGB arithmetic is linear-light and the destination PNG is declared sRGB',()=>{
  const {s,tool}=make(),fit=tool.solve(fixture('srgb8'));
  const r=tool.apply(fit,{png:encode(raster(3,false,'srgb8'),[rawChunk('sRGB',Buffer.from([0]))])});
  const t=img(s,fit.transmissionImage).pixel(7,3),out=img(s,r.image);
  assert.ok(t.slice(0,3).every(v=>Math.abs(v-128)<=2));
  assert.ok(out.pixel(7,3).every((v,c)=>Math.abs(v-tone[3][c]*.5)>20));
  assert.deepEqual(out.pixel(7,3),tone[3].map((v,c)=>pixel(v,t[c],'srgb8')));
  assert.ok(out.tags.includes('sRGB'));
});

test('a witness rejects contradiction, repetition and local lit values too close to either build pair',()=>{
  const {s,tool}=make(),f=fixture();
  change(f,2,'occluded',4,4,[141,154,176]); // plausible darkening, not the fitted shadow
  change(f,2,'lit',5,4,tone[0]); // local replay despite a different entire frame
  change(f,2,'occluded',5,4,tone[0].map((v,c)=>pixel(v,color[c],'linear8')));
  const fit=tool.solve(f),r=tool.apply(fit,base64(raster(3)));
  assert.equal(fit.state,'partial');assert.equal(r.state,'partial');
  assert.equal(fit.counts.witness_error,1);assert.equal(fit.counts.weak_witness,1);
  assert.equal(tag(img(s,fit.evidenceImage),4,4),fit.legend.witness_error);
  assert.deepEqual(img(s,fit.transmissionImage).pixel(4,4),[0,0,0,0]);
  assert.deepEqual(img(s,r.image).pixel(4,4),tone[3]);
  const duplicate=fixture();
  duplicate.pairs[2].lit={png:encode(raster(0))};
  const b=tool.solve(duplicate);
  assert.deepEqual(b.issues,['repeated_lit_plate']);assert.equal(b.evidenceImage,null);
});

test('weak signals, noisy builds and brightening stay distinguishable; none get a coefficient',()=>{
  const {s,tool}=make(),f=fixture();
  change(f,0,'lit',4,2,[10,20,30]);
  change(f,0,'occluded',5,2,[162,178,180]);
  change(f,1,'occluded',6,2,[146,158,160]);
  change(f,1,'lit',7,2,tone[0]); // no independent build bracket
  change(f,1,'occluded',7,2,tone[0].map(v=>pixel(v,128,'linear8')));
  const fit=tool.solve(f);
  assert.equal(fit.counts.weak_signal,1);assert.equal(fit.counts.unphysical,1);
  assert.equal(fit.counts.build_error,1); assert.equal(fit.counts.weak_build,1);
  const d=img(s,fit.transmissionImage);
  for(let x=4;x<8;x++)assert.deepEqual(d.pixel(x,2),[0,0,0,0]);
});

test('only evidenced destination codes change and original receipt identity is required',()=>{
  let session={};
  const {s,tool}=make({E:{als:{getStore:()=>session}}}),fit=tool.solve(fixture()),dst=raster(3);
  dst.set(tone[4],p(4,3));dst[p(5,3)+2]=250; // just one channel outside the evidence
  fit.counts.measured=1000; // the displayed result is not the model
  const r=tool.apply(fit,base64(dst)),result=img(s,r.image);
  assert.equal(r.changed,46);assert.equal(r.counts.destination_out_of_range,2);
  assert.deepEqual(result.pixel(4,3),tone[4]);assert.deepEqual(result.pixel(5,3),[172,180,250]);
  assert.equal(tag(img(s,r.evidenceImage),4,3),r.legend.destination_out_of_range);
  assert.throws(()=>tool.apply({...fit},base64(dst)),/original fitted/);
  session={};
  assert.throws(()=>tool.apply(fit,base64(dst)),/this script/);
});

test('controls reject drift or weak texture; invalid geometry and conditional PNG metadata fail closed',()=>{
  const {s,tool}=make(),drift=fixture();
  change(drift,2,'occluded',1,1,[60,90,90]);
  assert.deepEqual(tool.solve(drift).issues,['control_drift']);
  const weak=fixture();
  for(let n=0;n<3;n++)for(const kind of ['lit','occluded'])for(let y=0;y<8;y++)for(let x=0;x<4;x++)
    change(weak,n,kind,x,y,[82,82,82]);
  assert.deepEqual(tool.solve(weak).issues,['control_weak_texture']);
  assert.throws(()=>tool.solve({...fixture(),controls:[[0,0,8,8]]}),/outside effect/);
  const tagged=fixture();
  tagged.pairs[0].lit={png:encode(raster(0),[rawChunk('sRGB',Buffer.from([0]))])};
  assert.throws(()=>tool.solve(tagged),/contradicts/);
  const gifLike=fixture();
  gifLike.pairs[0].lit={png:encode(raster(0),[rawChunk('acTL',Buffer.alloc(8))])};
  assert.throws(()=>tool.solve(gifLike),/unsupported PNG chunk/);
  const getter={...fixture()};
  Object.defineProperty(getter,'region',{enumerable:true,get(){throw new Error('must not run');}});
  assert.throws(()=>tool.solve(getter),/unexpected spec field/);
  s.images.push(...Array(11).fill({data:'small',mimeType:'image/jpeg'}));
  const b=tool.solve(fixture());assert.deepEqual(b.issues,['attachment_budget']);assert.equal(s.images.length,11);
});

test('public disconnected workflow discovers both tools and emits four CRC-valid PNGs with zero game traffic',{timeout:300000},async()=>{
  const token='offline-shadow-catcher-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+token:join(tmpdir(),token);
  process.env.AUTEUR_DATA=join(tmpdir(),token+'-missing');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    const help=await call('help',{goal:'shadowCatcher.solve shadowCatcher.apply'});
    assert.match(help.content[0].text,/shadowCatcher\.solve/);
    const input=fixture('srgb8'),dest=base64(raster(3,false,'srgb8'));
    const r=await call('run',{code:'const m=shadowCatcher.solve('+JSON.stringify(input)+');'
      +' const a=shadowCatcher.apply(m,'+JSON.stringify(dest)+');'
      +' return {fit:m.state,result:a.state,changed:a.changed,visualConfirmed:a.visualConfirmed};'});
    const t=r.content.find(v=>v.type==='text').text;
    assert.ok(!r.isError,t);
    assert.equal(r._meta.requests,0);assert.match(t,/0 request\(s\) to the game carrying 0 native call\(s\)/);
    const v=JSON.parse(t.slice(t.indexOf('=> ')+3,t.lastIndexOf('\n(')));
    assert.deepEqual(v,{fit:'fitted',result:'applied',changed:48,visualConfirmed:null});
    const pics=r.content.filter(q=>q.type==='image').map(q=>decode(q.data));
    assert.equal(pics.length,4);assert.deepEqual(pics[2].pixel(1,1),[180,186,176]);
    assert.deepEqual(pics[2].pixel(4,3),tone[3].map((v,c)=>pixel(v,pics[0].pixel(4,3)[c],'srgb8')));
  } finally { close(); }
});
