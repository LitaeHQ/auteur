import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {crc32,inflateSync} from 'node:zlib';
import {install} from '../../mcp/lang/modules/planar_insert.mjs';

const make=(opts={})=>{const s={images:[]};return {s,tool:install({GtaError:Error,s,...opts}).globals.planarInsert};};
const w=32,h=24;
const small={
  frame:[w,h],texture:[4,4],corners:[[8,6],[24,6],[24,18],[8,18]],
  witnesses:[{id:'centre',uv:[.5,.5],pixel:[16,12]}],
};
const image=(w,h,color,c=3)=>Buffer.from(Array.from({length:w*h*c},(_,i)=>color[i%c]));
const rgb=b=>({rgb8:b.toString('base64')});
const rgba=b=>({rgba8:b.toString('base64')});
const alpha=b=>b.toString('base64');
const pixel=(x,y)=>(y*w+x)*3;
const s8=x=>Math.round(255*(x<=.0031308?12.92*x:1.055*x**(1/2.4)-.055));
const linear=x=>x<=.04045*255?x/3294.6:((x/255+.055)/1.055)**2.4;
function blend(a,b,t){return a.map((q,c)=>s8(linear(q)*(1-t)+linear(b[c])*t));}
function decode(s) {
  const b=Buffer.from(s,'base64'),w=b.readUInt32BE(16),h=b.readUInt32BE(20),id=[];
  assert.equal(b.toString('hex',0,8),'89504e470d0a1a0a');
  assert.equal(b[25],2);
  for(let i=8;i<b.length;) {
    const n=b.readUInt32BE(i),t=b.toString('ascii',i+4,i+8),end=i+8+n;
    assert.equal(crc32(b.subarray(i+4,end)),b.readUInt32BE(end));
    if(t==='IDAT') id.push(b.subarray(i+8,end));
    i=end+4;
  }
  const raw=inflateSync(Buffer.concat(id)),stride=w*3+1;
  assert.equal(raw.length,h*stride);
  return {w,h,pixel:(x,y)=>[...raw.subarray(y*stride+1+x*3,y*stride+1+(x+1)*3)]};
}

test('reconstruct a known oblique projective map and independently test two inner controls',()=>{
  const {tool}=make(), H=(u,v)=>{const a=1+.3*u+.1*v;return [(20+100*u+12*v)/a,(13+7*u+60*v)/a];};
  const spec={frame:[160,96],texture:[8,4],corners:[[0,0],[1,0],[1,1],[0,1]].map(a=>H(...a)),witnesses:[
    {id:'alpha',uv:[.35,.2],pixel:H(.35,.2)},{id:'beta',uv:[.65,.8],pixel:H(.65,.8)},
  ],tolerancePx:.15};
  const p=tool.fit(spec);
  assert.equal(p.state,'fitted');
  assert.equal(p.visualConfirmed,null);
  assert.equal(p.executed,false);
  assert.ok(p.witnesses.every(r=>r.errorPx===0));
  const shifted=tool.fit({...spec,witnesses:[{...spec.witnesses[0],pixel:[52,29]},spec.witnesses[1]]});
  assert.equal(shifted.state,'blocked');
  assert.equal(shifted.reason,'witness_mismatch');
  assert.throws(()=>tool.render(shifted,{}),/witness-accepted/);
});

test('reject folded, backwards and degenerate quadrilaterals; do not accept duplicate controls',()=>{
  const {tool}=make();
  const a=tool.fit({...small,corners:[small.corners[0],small.corners[2],small.corners[1],small.corners[3]]});
  assert.equal(a.reason,'folded_or_degenerate_quad');
  const b=tool.fit({...small,corners:[...small.corners].reverse()});
  assert.equal(b.reason,'folded_or_degenerate_quad');
  const c=tool.fit({...small,corners:[[8,6],[8.2,6],[8.2,18],[8,18]]});
  assert.equal(c.reason,'folded_or_degenerate_quad');
  assert.throws(()=>tool.fit({...small,witnesses:[...small.witnesses,{...small.witnesses[0],id:'repeat'}]}),/repeat/);
  let ran=0;
  assert.throws(()=>tool.fit({...small,get corners(){ran++;return small.corners;}}),/unexpected fit field/);
  assert.equal(ran,0);
});

test('draw sharp texture orientation and unchanged pixels outside the quad',()=>{
  const {s,tool}=make(), p=tool.fit(small);
  const texture=Buffer.alloc(4*4*3);
  for(let y=0;y<4;y++)for(let x=0;x<4;x++) {
    texture.set(y<2?(x<2?[255,0,0]:[0,255,0]):[0,0,255],(y*4+x)*3);
  }
  const r=tool.render(p,{base:rgb(image(w,h,[11,22,33])),texture:rgb(texture)});
  assert.equal(r.state,'composited');
  assert.equal(r.counts.inserted,192);
  const C=decode(s.images[r.image-1].data);
  assert.deepEqual([C.w,C.h],[w,h]);
  assert.deepEqual(C.pixel(9,7),[255,0,0]);
  assert.deepEqual(C.pixel(22,7),[0,255,0]);
  assert.deepEqual(C.pixel(10,16),[0,0,255]);
  assert.deepEqual(C.pixel(2,2),[11,22,33]);
});

test('filter in premultiplied linear light without a hidden RGB fringe',()=>{
  const {s,tool}=make(), p=tool.fit({...small,texture:[2,2],corners:[[8.5,6],[24.5,6],[24.5,18],[8.5,18]],
    witnesses:[{id:'centre',uv:[.5,.5],pixel:[16.5,12]}]});
  const t=Buffer.from([255,0,0,255,0,0,255,0,255,0,0,255,0,0,255,0]);
  const r=tool.render(p,{base:rgb(image(w,h,[0,0,0])),texture:rgba(t),subsamples:1});
  const C=decode(s.images[r.image-1].data);
  assert.deepEqual(C.pixel(16,12),[s8(.5),0,0]);
  assert.deepEqual(C.pixel(23,12),[0,0,0]);
  assert.ok(r.counts.transparent>0);
});

test('binary mask preserves exact bytes but does not silently accept soft values',()=>{
  const {s,tool}=make(),p=tool.fit(small),m=Buffer.alloc(w*h);m[12*w+16]=255;
  const args={base:rgb(image(w,h,[60,100,150])),texture:rgb(image(4,4,[220,12,100]))};
  const r=tool.render(p,{...args,protect8:alpha(m)});
  const c=decode(s.images[r.image-1].data),mask=decode(s.images[r.maskImage-1].data);
  assert.deepEqual(c.pixel(16,12),[60,100,150]);
  assert.deepEqual(c.pixel(17,12),[220,12,100]);
  assert.equal('#'+Buffer.from(mask.pixel(16,12)).toString('hex'),r.legend.protected);
  m[12*w+16]=127;
  assert.throws(()=>tool.render(p,{...args,protect8:alpha(m)}),/binary mask/);
});

test('soft protection preserves a legitimate overlaid edge and withholds inconsistent pixels',()=>{
  const {s,tool}=make(),p=tool.fit(small),a=Buffer.alloc(w*h),
    old=[90,110,130], front=[50,80,240], replacement=[220,90,25],
    b=image(w,h,old),clean=rgb(image(w,h,old));
  a[12*w+16]=128;
  b.set(blend(old,front,128/255),pixel(16,12));
  a[12*w+17]=52;
  b.set([255,255,255],pixel(17,12)); // cannot be this foreground alpha over the supplied old clean plate
  const r=tool.render(p,{base:rgb(b),texture:rgb(image(4,4,replacement)),soft:{alpha8:alpha(a),clean}});
  assert.equal(r.state,'partial');
  assert.equal(r.counts.inconsistent,1);
  const c=decode(s.images[r.image-1].data),actual=c.pixel(16,12),expected=blend(replacement,front,128/255);
  assert.ok(actual.every((x,i)=>Math.abs(x-expected[i])<=1));
  assert.deepEqual(c.pixel(17,12),[255,255,255]);
  assert.deepEqual(c.pixel(18,12),replacement);
  assert.equal('#'+Buffer.from(decode(s.images[r.maskImage-1].data).pixel(17,12)).toString('hex'),r.legend.inconsistent);
});

test('immutable map and attachment budgets never deliver a composite without mask',()=>{
  let session={};
  const {s,tool}=make({E:{als:{getStore:()=>session}}}),p=tool.fit(small),
    input={base:rgb(image(w,h,[0,0,0])),texture:rgb(image(4,4,[190,50,180]))};
  p.map[0]=1000;
  p.witnesses[0].projected[0]=1700;
  assert.equal(tool.render(p,input).counts.inserted,192);
  assert.throws(()=>tool.render({...p},input),/original/);
  s.images.length=0;s.images.push(...Array(11).fill({data:'small',mimeType:'image/jpeg'}));
  const r=tool.render(p,input);
  assert.equal(r.image,null);
  assert.equal(r.maskImage,null);
  assert.deepEqual(r.issues,['attachment_budget']);
  session={};
  assert.throws(()=>tool.render(p,input),/this script/);
});

test('real disconnected MCP produces a perspective composite and a separate diagnostic PNG',{timeout:300000},async()=>{
  const token='offline-planar-insert-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+token:join(tmpdir(),token);
  process.env.AUTEUR_DATA=join(tmpdir(),token+'-missing');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    const help=await call('help',{goal:'planarInsert.fit'});
    assert.match(help.content[0].text,/planarInsert\.fit/);
    const input={base:rgb(image(w,h,[11,22,33])),texture:rgb(image(4,4,[199,150,55]))};
    const r=await call('run',{code:`const p=planarInsert.fit(${JSON.stringify(small)});
return {fit:p.state,proof:p.witnesses,result:planarInsert.render(p,${JSON.stringify(input)})};`});
    const text=r.content.find(x=>x.type==='text').text;
    assert.ok(!r.isError,text);
    assert.equal(r._meta.requests,0);
    assert.match(text,/0 request\(s\) to the game carrying 0 native call\(s\)/);
    assert.doesNotMatch(text,/nested too deep|\(cut:/);
    const v=JSON.parse(text.slice(text.indexOf('=> ')+3,text.lastIndexOf('\n(')));
    assert.equal(v.fit,'fitted');
    assert.equal(v.proof[0].errorPx,0);
    assert.equal(v.result.counts.inserted,192);
    assert.equal(v.result.visualConfirmed,null);
    const pics=r.content.filter(x=>x.type==='image');
    assert.equal(pics.length,2);
    const photo=decode(pics[0].data);
    assert.deepEqual(photo.pixel(16,12),[199,150,55]);
    assert.deepEqual(photo.pixel(2,2),[11,22,33]);
  } finally { close(); }
});
