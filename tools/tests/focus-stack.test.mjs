import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {crc32,inflateSync,deflateSync} from 'node:zlib';
import {install} from '../../mcp/lang/modules/focus_stack.mjs';

const make=(opts={})=>{const s={images:[]};return {s,tool:install({GtaError:Error,s,...opts}).globals.focusStack};};
const w=32,h=24, region=[4,8,28,24], controls=[[0,0,8,8]];
const fixture=()=>({width:w,height:h,region,controls,grid:[2,1],frames:
  [{id:'near',focalM:1,rgb8:pixels('near').toString('base64')},
    {id:'far',focalM:5,rgb8:pixels('far').toString('base64')}],
});
const pixel=(x,y)=>(y*w+x)*3;
const sharp=x=>Math.floor(x/4)%2?212:36;
const smooth=x=>Math.round((sharp(x-1)+2*sharp(x)+sharp(x+1))/4);
function pixels(which) {
  const b=Buffer.alloc(w*h*3,104);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    let q;
    if(x<8&&y<8) q=x<4?55:175;
    else if(y>=8) q=(x<16)===(which==='near')?sharp(x):smooth(x);
    if(q!==undefined) b.fill(q,pixel(x,y),pixel(x,y)+3);
  }
  return b;
}
function encodeRGB(buf) {
  const H=Buffer.alloc(13),row=Buffer.alloc(h*(w*3+1));
  H.writeUInt32BE(w);H.writeUInt32BE(h,4);H[8]=8;H[9]=2;
  for(let y=0;y<h;y++)buf.copy(row,y*(w*3+1)+1,y*w*3,(y+1)*w*3);
  function C(t,d) {
    const b=Buffer.alloc(d.length+12);
    b.writeUInt32BE(d.length);b.write(t,4);d.copy(b,8);
    b.writeUInt32BE(crc32(b.subarray(4,-4)),b.length-4);return b;
  }
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),C('IHDR',H),C('IDAT',deflateSync(row)),C('IEND',Buffer.alloc(0))]).toString('base64');
}
function decode(s) {
  const b=Buffer.from(s,'base64'),w=b.readUInt32BE(16),h=b.readUInt32BE(20),c=b[25]===6?4:3, id=[];
  assert.equal(b.toString('hex',0,8),'89504e470d0a1a0a');
  for(let i=8;i<b.length;) {
    const n=b.readUInt32BE(i),t=b.toString('ascii',i+4,i+8),end=i+8+n;
    assert.equal(crc32(b.subarray(i+4,end)),b.readUInt32BE(end));
    if(t==='IDAT') id.push(b.subarray(i+8,end));
    i=end+4;
  }
  const raw=inflateSync(Buffer.concat(id)),stride=w*c+1;
  assert.equal(raw.length,h*stride);
  return {w,h,c,pixel:(x,y)=>[...raw.subarray(y*stride+1+x*c,y*stride+1+(x+1)*c)]};
}
const edit=(g,fn)=>{const a=Buffer.from(g.rgb8,'base64');fn(a);return {...g,rgb8:a.toString('base64')};};

test('choose matching two-scale winners in each tile and preserve exact selected pixels',()=>{
  const {s,tool}=make(), p=tool.build(fixture());
  assert.equal(p.state,'partial'); // a seam is deliberately inconsistent
  assert.equal(p.counts.seam,32);
  assert.equal(p.counts.selected,352);
  assert.equal(p.visualConfirmed,null);
  assert.equal(p.executed,false);
  const a=tool.inspect(p,{limit:1}),b=tool.inspect(p,{from:a.next});
  assert.equal(a.tiles[0].chosen,'near');
  assert.equal(b.tiles[0].chosen,'far');
  for(const t of [...a.tiles,...b.tiles]) {
    const yes=t.scores.find(r=>r.id===t.chosen),no=t.scores.find(r=>r.id!==t.chosen);
    assert.ok(yes.fine>no.fine);
    assert.ok(yes.wide>no.wide);
  }
  const im=decode(s.images[p.image-1].data),mask=decode(s.images[p.maskImage-1].data);
  assert.deepEqual([im.w,im.h,im.c],[24,16,4]);
  assert.deepEqual(im.pixel(4,4),[36,36,36,255]);
  assert.deepEqual(im.pixel(16,4),[212,212,212,255]);
  assert.deepEqual(im.pixel(11,4),[0,0,0,0]);
  assert.equal('#'+Buffer.from(mask.pixel(11,4)).toString('hex'),p.legend.seam);
});

test('bad controls prevent all image output independently of region scores',()=>{
  const {s,tool}=make(),f=fixture(),[a,b]=f.frames;
  const drift=edit(b,raw=>raw.fill(255,0,4*3));
  const p=tool.build({...f,frames:[a,drift],controlTol8:1});
  assert.deepEqual(p.issues,['control_drift']);
  const weak=[a,b].map(g=>edit(g,raw=>{for(let y=0;y<8;y++)raw.fill(90,pixel(0,y),pixel(8,y));}));
  assert.deepEqual(tool.build({...f,frames:weak}).issues,['control_weak_texture']);
  assert.equal(s.images.length,0);
});

test('recoded or duplicated samples are rejected, but an opaque same-script attachment is usable',()=>{
  const {s,tool}=make(),f=fixture(),[a,b]=f.frames;
  const aPng=encodeRGB(Buffer.from(a.rgb8,'base64')), bPng=encodeRGB(Buffer.from(b.rgb8,'base64'));
  const r=tool.build({...f,frames:[a,{id:'copy',png:aPng}]});
  assert.deepEqual(r.issues,['repeated_frame']);
  s.images.push({data:bPng,mimeType:'image/png'});
  const p=tool.build({...f,frames:[a,{id:'new',image:1}]});
  assert.equal(p.state,'partial');
  assert.equal(p.image,2);
  assert.equal(p.maskImage,3);
  assert.equal(tool.inspect(p).tiles[1].chosen,'new');
});

test('coarse drift and unchanged detail can withhold an entire tile without hiding why',()=>{
  const {tool}=make(),f=fixture(),[a,b]=f.frames;
  const tie=edit(b,raw=>{
    const donor=Buffer.from(a.rgb8,'base64');
    for(let y=8;y<h;y++) donor.copy(raw,pixel(4,y),pixel(4,y),pixel(16,y));
  });
  const drift=edit(tie,raw=>{
    for(let y=12;y<16;y++)raw.fill(255,pixel(20,y),pixel(24,y));
  });
  const p=tool.build({...f,frames:[a,drift]});
  assert.equal(p.state,'blocked');
  assert.equal(p.counts.coarse_drift,192);
  assert.equal(p.counts.ambiguous,192);
  assert.equal(p.image,null);
  assert.equal(p.maskImage,1);
  assert.deepEqual(tool.inspect(p).tiles.map(q=>q.status),['ambiguous','coarse_drift']);
});

test('when fine and softened detail disagree, do not call the higher-frequency tile clear',()=>{
  const {tool}=make(), f=fixture(),[a,b]=f.frames;
  const noise=edit(a,raw=>{
    for(let y=8;y<h;y++)for(let x=4;x<16;x++)
      raw.fill((x+y)%2?218:34,pixel(x,y),pixel(x,y)+3);
  });
  const broad=edit(b,raw=>{
    for(let y=8;y<h;y++)for(let x=4;x<16;x++)
      raw.fill(Math.floor(x/4)%2?155:97,pixel(x,y),pixel(x,y)+3);
  });
  const p=tool.build({...f,frames:[noise,broad],coarseTol8:50});
  assert.equal(tool.inspect(p).tiles[0].status,'scale_disagree');
  assert.equal(p.counts.scale_disagree,192);
});

test('weak targets, record copies, invalid geometry and attachment budgets report separately',()=>{
  let session={};
  const {s,tool}=make({E:{als:{getStore:()=>session}}}),f=fixture(),[a,b]=f.frames;
  const flat=[a,b].map((q,i)=>edit(q,raw=>{
    for(let y=8;y<h;y++)raw.fill(120,pixel(4,y),pixel(28,y));raw[pixel(29,20)]=i;
  }));
  const r=tool.build({...f,frames:flat});
  assert.equal(r.counts.low_detail,384);
  assert.equal(r.image,null);
  assert.equal(r.issues[0],'no_selected_pixels');
  assert.throws(()=>tool.inspect({...r}),/original/);
  assert.throws(()=>tool.build({...f,controls:[[0,1,16,9]]}),/outside region/);
  assert.throws(()=>tool.build({...f,grid:[4,4]}),/each tile/);
  s.images.length=0;s.images.push(...Array(11).fill({data:'small',mimeType:'image/jpeg'}));
  const p=tool.build(f);
  assert.deepEqual(p.issues,['attachment_budget']);
  assert.equal(p.maskImage,null);
  assert.equal(p.image,null);
  session={};
  assert.throws(()=>tool.inspect(p),/this script/);
});

test('disconnected MCP selects two detail winners and attaches an actual diagnostic mask',{timeout:300000},async()=>{
  const token='offline-focus-stack-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+token:join(tmpdir(),token);
  process.env.AUTEUR_DATA=join(tmpdir(),token+'-missing');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    const help=await call('help',{goal:'focusStack.build'});
    assert.match(help.content[0].text,/focusStack\.build/);
    const r=await call('run',{code:`const p=focusStack.build(${JSON.stringify(fixture())});
return {stack:p,tile:focusStack.inspect(p).tiles.map(x=>[x.chosen,x.seamPixels])};`});
    const text=r.content.find(x=>x.type==='text').text;
    assert.ok(!r.isError,text);
    assert.equal(r._meta.requests,0);
    assert.match(text,/0 request\(s\) to the game carrying 0 native call\(s\)/);
    assert.doesNotMatch(text,/nested too deep|\(cut:/);
    const v=JSON.parse(text.slice(text.indexOf('=> ')+3,text.lastIndexOf('\n(')));
    assert.deepEqual(v.tile,[['near',16],['far',16]]);
    assert.equal(v.stack.counts.selected,352);
    assert.equal(v.stack.visualConfirmed,null);
    const pictures=r.content.filter(x=>x.type==='image');
    assert.equal(pictures.length,2);
    assert.deepEqual(decode(pictures[0].data).pixel(11,4),[0,0,0,0]);
    assert.deepEqual(decode(pictures[0].data).pixel(16,4),[212,212,212,255]);
  } finally { close(); }
});
