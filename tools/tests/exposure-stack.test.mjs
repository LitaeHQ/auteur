import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {crc32,deflateSync,inflateSync} from 'node:zlib';
import {install} from '../../mcp/lang/modules/exposure_stack.mjs';

const w=12,h=10,controls=[[0,0,4,8]],crop=[0,0,w,h];
const ev=[-2.5,-1.5,.5,2,-2,1.25],p=(x,y)=>(y*w+x)*3;
const make=opts=>{
  const s={images:[]};
  return {s,tool:install({GtaError:Error,s,...opts}).globals.exposureStack};
};
const code=(x,e)=>Math.round(255*Math.max(0,Math.min(1,e==='linear8'?x:x<=.0031308?12.92*x:1.055*x**(1/2.4)-.055)));
const colors={dim:[.075,.095,.07],bright:[1.36,.98,1.14],middle:[.4,.51,.28],extreme:[.001,.002,.001]};
const model=(x,y)=>x<4?(x+y)%2?[.27,.38,.35]:[.37,.20,.24]:x<6?colors.dim:x<9?colors.bright:colors.middle;
const raster=(gain,encoding,fn=model)=>{
  const raw=Buffer.alloc(w*h*3);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++)raw.set(fn(x,y).map(v=>code(v*gain,encoding)),p(x,y));
  return raw;
};
function fixture(encoding='linear8',fn=model){
  return {width:w,height:h,crop,controls,encoding,mapWhite:2,fitTol8:1,witnessTol8:2,
    frames:ev.map((v,i)=>({id:'s'+i,role:i<4?'build':'witness',ev:v,image:{rgb8:raster(2**v,encoding,fn).toString('base64')}}))};
}
function rawChunk(t,d){
  const b=Buffer.alloc(d.length+12);
  b.writeUInt32BE(d.length);b.write(t,4,4,'ascii');d.copy(b,8);
  b.writeUInt32BE(crc32(b.subarray(4,-4)),b.length-4);return b;
}
function encode(buf,extra=[]){
  const hd=Buffer.alloc(13),row=Buffer.alloc(h*(w*3+1));
  hd.writeUInt32BE(w);hd.writeUInt32BE(h,4);hd[8]=8;hd[9]=2;
  for(let y=0;y<h;y++)buf.copy(row,y*(w*3+1)+1,y*w*3,(y+1)*w*3);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),rawChunk('IHDR',hd),...extra,
    rawChunk('IDAT',deflateSync(row)),rawChunk('IEND',Buffer.alloc(0))]).toString('base64');
}
function decode(s){
  const b=Buffer.from(s,'base64'),w=b.readUInt32BE(16),h=b.readUInt32BE(20),c=b[25]===6?4:3,bits=b[24],d=[],tags=[];
  assert.equal(b.toString('hex',0,8),'89504e470d0a1a0a');
  for(let i=8;i<b.length;){
    const n=b.readUInt32BE(i),t=b.toString('ascii',i+4,i+8),e=i+8+n;
    assert.equal(crc32(b.subarray(i+4,e)),b.readUInt32BE(e));
    if(t==='IDAT')d.push(b.subarray(i+8,e));
    tags.push(t);i=e+4;
  }
  const bytes=bits/8,stride=w*c*bytes+1,rows=inflateSync(Buffer.concat(d));
  assert.equal(rows.length,h*stride);
  return {bits,w,h,c,tags,pixel:(x,y)=>Array.from({length:c},(_,i)=>{
    const at=y*stride+1+(x*c+i)*bytes;
    return bits===16?rows.readUInt16BE(at):rows[at];
  })};
}
const img=(s,i)=>decode(s.images[i-1].data);
function change(f,a,x,y,rgb){
  const b=Buffer.from(f.frames[a].image.rgb8,'base64');
  b.set(rgb,p(x,y));f.frames[a].image={rgb8:b.toString('base64')};
}

test('linear-light exposure merge reconstructs dim and >1 reference radiance and 16-bit exported words match the probe',()=>{
  const {s,tool}=make(),fit=tool.solve(fixture());
  assert.equal(fit.state,'merged');
  assert.equal(fit.counts.supported,120);assert.ok(fit.maxDelivered>1.3);
  assert.equal(fit.visualConfirmed,null);assert.equal(fit.executed,false);
  const a=tool.probe(fit,[[4,3],[7,4],[10,5]]).points,output=img(s,fit.radianceImage);
  assert.deepEqual([output.w,output.h,output.c,output.bits],[w,h,4,16]);
  assert.ok(!output.tags.includes('sRGB'));
  a.forEach((q,i)=>{
    const rgb=[colors.dim,colors.bright,colors.middle][i];
    assert.ok(q.radiance.every((v,c)=>Math.abs(v-rgb[c])<.009));
    assert.deepEqual(output.pixel(...q.px),[...q.code16,65535]);
    assert.ok(q.radiance.every((v,c)=>q.admissible[c][0]<=v&&v<=q.admissible[c][1]));
  });
  const preview=img(s,fit.previewImage);
  assert.equal(preview.bits,8);assert.ok(preview.tags.includes('sRGB'));
  assert.ok(preview.pixel(7,4)[0]<255&&preview.pixel(7,4)[0]>preview.pixel(4,3)[0]);
});

test('withheld exposures cannot change a fit; their biased stationary pixel becomes unknown and stays masked',()=>{
  const {s,tool}=make(),f=fixture('srgb8'),g=fixture('srgb8');
  change(g,4,7,3,[175,170,165]);
  const a=tool.solve(f),b=tool.solve(g);
  assert.equal(a.state,'merged');assert.equal(b.state,'partial');assert.equal(b.counts.witness_error,1);
  const q=tool.probe(b,[[7,3],[7,4]]).points;
  assert.equal(q[0].radiance,null);
  assert.deepEqual(q[1],tool.probe(a,[[7,4]]).points[0]);
  assert.deepEqual(img(s,b.radianceImage).pixel(7,3),[0,0,0,0]);
  assert.equal(Buffer.from(img(s,b.evidenceImage).pixel(7,3)).toString('hex'),b.legend.witness_error);
});

test('too few build or witness observations, incompatible brackets, and clipping thresholds are not darkness',()=>{
  const {tool}=make();
  const f=fixture('linear8',(x,y)=>x===4&&y===4?colors.extreme:model(x,y));
  // A deliberately closed small radiance bracket: enough low builds, low witness clipped, high witness clipped.
  const weak=fixture('linear8',(x,y)=>x===5&&y===4?[1.98,1.98,1.98]:model(x,y));
  weak.frames[4].ev=-6; // new gain gives no useful observation there
  weak.frames[4].image={rgb8:raster(2**-6,'linear8',(x,y)=>x===5&&y===4?[1.98,1.98,1.98]:model(x,y)).toString('base64')};
  // Keep the dim/control pixels supported via the stronger witness. Lower witness not needed for those.
  change(f,1,6,4,[248,248,248]);
  const a=tool.solve(f);
  assert.ok(a.counts.weak_build>=1);assert.equal(a.counts.build_conflict,1);
  assert.equal(tool.probe(a,[[4,4],[6,4]]).points[0].radiance,null);
  const b=tool.solve(weak);
  assert.ok(b.counts.weak_witness>=1);assert.equal(b.state,'partial');
  assert.equal(tool.probe(b,[[5,4]]).points[0].status,'weak_witness');
});

test('reject over-range data-map values instead of clipping; controls gate all attached color data',()=>{
  const {s,tool}=make(), over=fixture();over.mapWhite=1;
  const a=tool.solve(over);
  assert.equal(a.state,'partial');assert.equal(a.counts.export_range,30);
  assert.deepEqual(img(s,a.radianceImage).pixel(7,4),[0,0,0,0]);
  const flat=fixture('linear8',(x,y)=>x<4?[.3,.3,.3]:model(x,y)), b=tool.solve(flat);
  assert.equal(b.state,'blocked');assert.deepEqual(b.issues,['control_not_independently_supported']);
  assert.equal(b.previewImage,null);assert.equal(b.radianceImage,null);assert.ok(b.evidenceImage);
});

test('strict PNG/source encoding, duplicate frames, repeated EVs and private probe identities are checked',()=>{
  let session={};
  const {s,tool}=make({E:{als:{getStore:()=>session}}}),a=fixture('srgb8');
  s.images.push({mimeType:'image/png',data:encode(raster(2**ev[0],'srgb8'),[rawChunk('sRGB',Buffer.from([0]))])});
  a.frames[0].image={image:1};
  const b=tool.solve(a);
  assert.equal(b.state,'merged');
  assert.throws(()=>tool.probe({...b},[[2,2]]),/original usable merge/);
  session={};
  assert.throws(()=>tool.probe(b,[[2,2]]),/this script/);
  const dupe=fixture('srgb8');dupe.frames[4].image={png:encode(raster(2**ev[0],'srgb8'))};
  assert.deepEqual(tool.solve(dupe).issues,['repeated_decoded_frame']);
  const repeated=fixture();repeated.frames[4].ev=repeated.frames[0].ev;
  assert.throws(()=>tool.solve(repeated),/must not reuse/);
  const unsupported=fixture();unsupported.frames[0].image={png:encode(raster(2**ev[0],'linear8'),[rawChunk('sRGB',Buffer.from([0]))])};
  assert.throws(()=>tool.solve(unsupported),/contradicts/);
});

test('crop preserves absolute probe coordinates and attachments are atomic under a shared image limit',()=>{
  const {s,tool}=make(),f=fixture();f.crop=[5,2,11,8];
  const a=tool.solve(f);
  assert.equal(a.counts.supported,36);
  assert.deepEqual(img(s,a.radianceImage).pixel(2,2),[...tool.probe(a,[[7,4]]).points[0].code16,65535]);
  assert.throws(()=>tool.probe(a,[[0,0]]),/outside exported crop/);
  s.images.push(...Array(7).fill({data:'small',mimeType:'image/jpeg'}));
  const b=tool.solve(f);assert.deepEqual(b.issues,['attachment_budget']);assert.equal(s.images.length,10);
});

test('public disconnected MCP produces SDR/data/evidence PNGs and a verified above-reference radiance value',{timeout:300000},async()=>{
  const token='offline-exposure-stack-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+token:join(tmpdir(),token);
  process.env.AUTEUR_DATA=join(tmpdir(),token+'-missing');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    const help=await call('help',{goal:'exposureStack.solve'});
    assert.match(help.content[0].text,/exposureStack\.solve/);
    const r=await call('run',{code:'const m=exposureStack.solve('+JSON.stringify(fixture('srgb8'))+');'
      +' return {state:m.state,pts:exposureStack.probe(m,[[7,4]]).points,checked:m.counts.supported,visualConfirmed:m.visualConfirmed};'});
    const t=r.content.find(v=>v.type==='text').text;
    assert.ok(!r.isError,t);
    assert.equal(r._meta.requests,0);assert.match(t,/0 request\(s\) to the game carrying 0 native call\(s\)/);
    const v=JSON.parse(t.slice(t.indexOf('=> ')+3,t.lastIndexOf('\n(')));
    assert.equal(v.state,'merged');assert.equal(v.checked,120);assert.equal(v.visualConfirmed,null);
    assert.ok(Math.abs(v.pts[0].radiance[0]-1.36)<.009);
    const images=r.content.filter(q=>q.type==='image').map(q=>decode(q.data));
    assert.equal(images.length,3);assert.equal(images[1].bits,16);
    assert.deepEqual(images[1].pixel(7,4),[...v.pts[0].code16,65535]);
  } finally { close(); }
});
