import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {crc32,deflateSync,inflateSync} from 'node:zlib';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {install} from '../../mcp/lang/modules/clean_plate.mjs';

const w=16,h=16;
const make=()=>{const s={images:[]};return {s,plate:install({GtaError:Error,s}).globals.cleanPlate};};
const raw=()=>Buffer.from(new Uint8Array(w*h*3).map((_,i)=>Math.floor(i/3)%2?55:172));
function paint(raw,[l,t,r,b],value) {
  for(let y=t;y<b;y++) for(let x=l;x<r;x++) for(let c=0;c<3;c++)
    raw[(y*w+x)*3+c]=typeof value==='number'?value:value[c];
  return raw;
}
function source(id,role,object,value) {
  return {id,role,rgb8:paint(raw(),object,value).toString('base64'),exclude:[object]};
}
const background={
  width:w,height:h,region:[4,4,16,16],controls:[[0,0,4,4]],
  frames:[
    source('a','build',[4,6,6,8],13),
    source('b','build',[6,6,8,8],174),
    source('c','build',[8,6,10,8],220),
    source('held','check',[10,6,12,8],79),
  ],
};
const hole=[11,11,13,13];
const buildMismatch=[10,10,11,11],checkMismatch=[9,10,10,11],checkMissing=[10,11,11,12];
const append=(a,b)=>a.frames.map((v,i)=>b[i]?{...v,...b[i](v)}:v);
const shapes=()=>{
  const base={...background,frames:background.frames.map(f=>({...f,exclude:[...f.exclude,hole]}))};
  return {...base,frames:append(base,[
    f=>({rgb8:paint(Buffer.from(f.rgb8,'base64'),buildMismatch,0).toString('base64')}),
    null,null,
    f=>({rgb8:paint(Buffer.from(f.rgb8,'base64'),checkMismatch,255).toString('base64'),
      exclude:[...f.exclude,checkMissing]}),
  ])};
};

function decode(data) {
  const b=Buffer.from(data,'base64');
  assert.equal(b.toString('hex',0,8),'89504e470d0a1a0a');
  const w=b.readUInt32BE(16),h=b.readUInt32BE(20),c=b[25]===6?4:3, arr=[];
  for(let i=8;i<b.length;) {
    const n=b.readUInt32BE(i), type=b.toString('ascii',i+4,i+8), end=i+8+n;
    assert.equal(crc32(b.subarray(i+4,end)),b.readUInt32BE(end));
    if(type==='IDAT') arr.push(b.subarray(i+8,end));
    i=end+4;
  }
  const raw=inflateSync(Buffer.concat(arr)), stride=w*c+1;
  assert.equal(raw.length,h*stride);
  for(let i=0;i<h;i++) assert.equal(raw[i*stride],0);
  return {w,h,c,pixel:(x,y)=>[...raw.subarray(y*stride+1+x*c,y*stride+1+x*c+c)]};
}
function actualPng(rgb,width=w,height=h) {
  const chunk=(type,data)=>{
    const p=Buffer.alloc(data.length+12);
    p.writeUInt32BE(data.length); p.write(type,4); data.copy(p,8);
    p.writeUInt32BE(crc32(p.subarray(4,-4)),p.length-4);return p;
  };
  const ih=Buffer.alloc(13);ih.writeUInt32BE(width);ih.writeUInt32BE(height,4);ih[8]=8;ih[9]=2;
  const rows=Buffer.alloc(height*(width*3+1));
  for(let i=0;i<height;i++) rgb.copy(rows,(width*3+1)*i+1,i*width*3,(i+1)*width*3);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',ih),
    chunk('IDAT',deflateSync(rows,{level:1})),chunk('IEND',Buffer.alloc(0))]).toString('base64');
}

test('reconstruct the hidden synthetic pixels with multiple builds and a withheld view',()=>{
  const {s,plate}=make(), p=plate.build(background);
  // One holdout masks its own foreground: those four have no independent check.
  assert.equal(p.state,'partial');
  assert.equal(p.counts.supported,140);
  assert.equal(p.counts.check_short,4);
  assert.deepEqual(p.regions.check_short,[10,6,12,8]);
  const image=decode(s.images[p.image-1].data);
  assert.equal(image.c,4);
  assert.deepEqual([image.w,image.h],[12,12]);
  // x=4..9 was seen occupied in just one frame. Copy exact clean background there.
  for(let x=4;x<10;x++) for(let y=6;y<8;y++)
    assert.deepEqual(image.pixel(x-4,y-4),[...raw().subarray((y*w+x)*3,(y*w+x)*3+3),255]);
  assert.deepEqual(image.pixel(6,2),[0,0,0,0]);
  assert.equal(p.visualConfirmed,null);
  assert.equal(p.executed,false);
});

test('each failure class remains transparent and its evidence mask has the advertised colour',()=>{
  const {s,plate}=make(), p=plate.build(shapes());
  assert.deepEqual(p.counts,{supported:133,build_short:4,build_disagree:1,check_short:5,check_disagree:1});
  assert.equal(p.state,'partial');
  const im=decode(s.images[p.image-1].data),mask=decode(s.images[p.maskImage-1].data);
  for(const [x,y,kind] of [
    [11,11,'build_short'],[10,10,'build_disagree'],[10,11,'check_short'],[9,10,'check_disagree'],[14,14,'supported'],
  ]) {
    assert.equal(im.pixel(x-4,y-4)[3],kind==='supported'?255:0);
    assert.equal('#'+Buffer.from(mask.pixel(x-4,y-4)).toString('hex'),p.legend[kind]);
  }
});

test('representative RGB comes from one actual build; a central match does not erase divergent endpoints',()=>{
  const {s,plate}=make(), q=[14,14,15,15];
  const frames=append(background,[[100,102,100],[102,100,100],[100,100,102],[100,100,100]].map(values=>
    f=>({rgb8:paint(Buffer.from(f.rgb8,'base64'),q,values).toString('base64')})));
  const p=plate.build({...background,frames,tol8:2,checkTol8:2});
  const im=decode(s.images[p.image-1].data);
  assert.deepEqual(im.pixel(10,10),[100,102,100,255]);
  const f2=append({frames},[[100,100,100],[103,100,100],[106,100,100],[103,100,100]].map(values=>
    f=>({rgb8:paint(Buffer.from(f.rgb8,'base64'),q,values).toString('base64')})));
  const r=plate.build({...background,frames:f2,tol8:6,checkTol8:2});
  assert.equal(r.counts.check_disagree,1);
  assert.equal(decode(s.images[r.image-1].data).pixel(10,10)[3],0);
});

test('duplicate pixels cannot stand in for a withheld frame, even when recoded or differently masked',()=>{
  const {s,plate}=make();
  const a=background.frames[0], frames=background.frames.slice(0,3);
  frames.push({id:'clone',role:'check',png:actualPng(Buffer.from(a.rgb8,'base64')),exclude:[]});
  const p=plate.build({...background,frames});
  assert.equal(p.state,'blocked');
  assert.deepEqual(p.issues,['repeated_rgb_pixels']);
  assert.deepEqual(p.repeats,[['a','clone']]);
  assert.equal(s.images.length,0);
});

test('controls reject weak texture or pairwise drift before exporting any pixels',()=>{
  const {s,plate}=make();
  const patch=background.controls[0], q=[0,0,1,1];
  const gray=append(background,background.frames.map(_=>f=>
    ({rgb8:paint(Buffer.from(f.rgb8,'base64'),patch,110).toString('base64')})));
  assert.deepEqual(plate.build({...background,frames:gray}).issues,['control_weak_texture']);
  const sequence=append(background,[110,106,114,110].map(v=>f=>
    ({rgb8:paint(Buffer.from(f.rgb8,'base64'),q,v).toString('base64')})));
  const p=plate.build({...background,frames:sequence,controlChangePct:0,controlTol8:4});
  assert.deepEqual(p.issues,['control_drift']);
  assert.deepEqual(p.controls[0].worst.frames,['b','c']);
  assert.equal(p.controls[0].worst.peak8,8);
  assert.equal(s.images.length,0);
});

test('accept existing same-script opaque PNGs but reject nonimage references or exclusions of controls',()=>{
  const {s,plate}=make();
  s.images.push({mimeType:'image/png',data:actualPng(Buffer.from(background.frames[0].rgb8,'base64'))});
  const {rgb8,...a}=background.frames[0];
  const frames=[{...a,image:1},...background.frames.slice(1)];
  assert.equal(plate.build({...background,frames,mask:false}).image,2);
  assert.throws(()=>plate.build({...background,frames:[{...a,image:3},...background.frames.slice(1)]}),/same-script PNG/);
  const excluded=append(background,[f=>({exclude:[...f.exclude,background.controls[0]]})]);
  assert.throws(()=>plate.build({...background,frames:excluded}),/overlaps/);
});

test('full support, stricter sample requirements and attachment budgets report differently',()=>{
  const {s,plate}=make(), crop={...background,region:[14,14,16,16]};
  const complete=plate.build({...crop,mask:false});
  assert.equal(complete.state,'complete');
  assert.equal(complete.supportedPct,100);
  assert.equal(complete.maskImage,null);
  const conflict=plate.build({...background,minBuild:3,region:[4,6,6,8]});
  assert.equal(conflict.state,'blocked');
  assert.deepEqual(conflict.issues,['no_supported_pixels']);
  assert.equal(conflict.image,null);
  assert.ok(conflict.maskImage>0);
  s.images.length=0;
  s.images.push(...Array(11).fill({data:'small',mimeType:'image/jpeg'}));
  const capped=plate.build(crop);
  assert.equal(capped.state,'complete');
  assert.deepEqual(capped.issues,['attachment_budget']);
  assert.equal(capped.image,null);
  assert.equal(capped.maskImage,null);
  assert.equal(s.images.length,11);
});

test('invalid plain-data fields, extra or noncanonical rasters and unsafe output dimensions refuse',()=>{
  const {s,plate}=make();
  let called=0;
  const b=[background.frames[0],...background.frames.slice(1)];
  const cases=[
    {...background,width:481},{...background,minCheck:0},{...background,region:[0,0,30,30]},
    {...background,frames:[{...b[0],rgb8:b[0].rgb8+'AAAA'},...b.slice(1)]},
    {...background,frames:[{...b[0],image:1},...b.slice(1)]},
    {...background,get controls(){called++;return [[0,0,4,4]];}},
    {...background,frames:new Proxy(b,{ownKeys(){called++;return [];}})},
  ];
  for(const q of cases) assert.throws(()=>plate.build(q),/cleanPlate/);
  assert.equal(s.images.length,0);
  assert.equal(called,0);
});

test('trace checks the original region and values, not mutable display data or an old session',()=>{
  let context={};
  const s={images:[]}, plate=install({GtaError:Error,s,E:{als:{getStore:()=>context}}}).globals.cleanPlate;
  const p=plate.build(shapes());
  p.region[0]=0;
  p.counts.supported=9999;
  const q=plate.trace(p,[[12,8],[11,11],[9,10],[4,6]]);
  assert.deepEqual(q.region,[4,4,16,16]);
  assert.deepEqual(q.rows.map(r=>r.status),['supported','build_short','check_disagree','supported']);
  assert.equal(q.rows[0].selected.id,'a');
  assert.equal(q.rows[1].selected,null);
  assert.deepEqual(q.rows[1].excluded,['a','b','c','held']);
  assert.ok(q.rows[2].maxCheckError8>5);
  assert.deepEqual(q.rows[3].build.map(r=>r.id),['b','c']);
  assert.throws(()=>plate.trace(p,[[0,0]]),/outside/);
  assert.throws(()=>plate.trace({...p},[[12,8]]),/original/);
  context={};
  assert.throws(()=>plate.trace(p,[[12,8]]),/this script/);
});

test('actual disconnected MCP emits both PNGs and no game requests',{timeout:300000},async()=>{
  const token='clean-plate-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+token:join(tmpdir(),token);
  process.env.AUTEUR_DATA=join(tmpdir(),token+'-missing');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    const help=await call('help',{goal:'cleanPlate.build'});
    assert.match(help.content[0].text,/cleanPlate\.build/);
    const r=await call('run',{code:'const p=cleanPlate.build('+JSON.stringify(shapes())+'); return {...p,probe:cleanPlate.trace(p,[[11,11],[12,8]])}'});
    const text=r.content.find(x=>x.type==='text').text;
    assert.ok(!r.isError,text);
    assert.equal(r._meta.requests,0);
    assert.match(text,/0 request\(s\) to the game carrying 0 native call\(s\)/);
    assert.doesNotMatch(text,/nested too deep|\(cut:/);
    const p=JSON.parse(text.slice(text.indexOf('=> ')+3,text.lastIndexOf('\n(')));
    assert.equal(p.counts.supported,133);
    assert.equal(p.visualConfirmed,null);
    assert.equal(p.executed,false);
    assert.deepEqual(p.probe.rows.map(r=>r.status),['build_short','supported']);
    const pictures=r.content.filter(x=>x.type==='image');
    assert.equal(pictures.length,2);
    assert.ok(pictures.every(x=>x.mimeType==='image/png'));
    assert.equal(decode(pictures[0].data).pixel(7,7)[3],0);
    assert.equal(decode(pictures[0].data).pixel(8,4)[3],255);
    assert.deepEqual(decode(pictures[1].data).pixel(7,7),[46,117,209]);
  } finally { close(); }
});
