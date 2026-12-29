import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {crc32,deflateSync,inflateSync} from 'node:zlib';
import {install} from '../../mcp/lang/modules/bokeh_stage.mjs';

const w=32,h=24,pos=(x,y,n=4)=>(y*w+x)*n;
const make=opts=>{
  const s={images:[]};
  return {s,tool:install({GtaError:Error,s,...opts}).globals.bokehStage};
};
const fixture=(extra={})=>({width:w,height:h,sensorWidthMm:8,focalMm:80,fNumber:1.6,focusM:1,
  crop:[7,7,25,17],layers:[{id:'far',depthM:4},{id:'front',depthM:1}],...extra});
const raw=(b,c=4)=>({[c===4?'rgba8':'rgb8']:b.toString('base64')});
const plate=(pieces=[],init=[0,0,0,0])=>{
  const b=Buffer.alloc(w*h*4);
  for(let i=0;i<b.length;i+=4)b.set(init,i);
  for(const [x,y,t] of pieces)b.set(t,pos(x,y));
  return b;
};
const srgbLin=x=>(x/=255)<=.04045?x/12.92:((x+.055)/1.055)**2.4;
function chunk(t,d){
  const b=Buffer.alloc(d.length+12);
  b.writeUInt32BE(d.length);b.write(t,4,4,'ascii');d.copy(b,8);
  b.writeUInt32BE(crc32(b.subarray(4,-4)),b.length-4);return b;
}
function encode(b,pass=[]){
  const head=Buffer.alloc(13),stride=w*4,rows=Buffer.alloc(h*(stride+1));
  head.writeUInt32BE(w);head.writeUInt32BE(h,4);head[8]=8;head[9]=6;
  for(let y=0;y<h;y++){
    // Sub on even rows, Up on odd rows. Test real decoder reconstruction on alpha too.
    rows[y*(stride+1)]=y%2?2:1;
    for(let i=0;i<stride;i++) {
      const current=b[y*stride+i], prior=y%2?b[(y-1)*stride+i]:i>=4?b[y*stride+i-4]:0;
      rows[y*(stride+1)+i+1]=current-prior;
    }
  }
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',head),...pass,
    chunk('IDAT',deflateSync(rows)),chunk('IEND',Buffer.alloc(0))]).toString('base64');
}
function decode(s){
  const b=Buffer.from(s,'base64'),w=b.readUInt32BE(16),h=b.readUInt32BE(20),c=b[25]===6?4:3,d=[];
  assert.equal(b.toString('hex',0,8),'89504e470d0a1a0a');
  for(let i=8;i<b.length;){
    const n=b.readUInt32BE(i),t=b.toString('ascii',i+4,i+8),e=i+8+n;
    assert.equal(crc32(b.subarray(i+4,e)),b.readUInt32BE(e));
    if(t==='IDAT')d.push(b.subarray(i+8,e));
    i=e+4;
  }
  const stride=w*c+1,rows=inflateSync(Buffer.concat(d));
  assert.equal(rows.length,h*stride);
  return {w,h,c,pixel:(x,y)=>[...rows.subarray(y*stride+1+x*c,y*stride+1+(x+1)*c)]};
}
const img=(s,i)=>decode(s.images[i-1].data);
const label=(s,i,x,y)=>Buffer.from(img(s,i).pixel(x,y)).toString('hex');

test('analytical thin-lens radius and sharp bypass; transparent RGB cannot bleed into a foreground',()=>{
  const {s,tool}=make(), p=tool.plan(fixture({crop:[7,7,25,17]})),
    far=plate([[16,12,[255,255,255,255]]],[0,0,0,255]),
    front=plate([[9,10,[200,20,40,255]]],[0,255,0,0]);
  assert.equal(p.state,'planned');
  assert.deepEqual(p.layers.map(q=>q.id),['far','front']);
  assert.ok(Math.abs(p.layers[0].radiusPx-6.5217391304)<1e-5);
  assert.deepEqual(p.layers[1].requiredPadding,[0,0,0,0]);
  assert.equal(p.layers[1].taps,1);
  const a=tool.render(p,{far:raw(far),front:raw(front)});
  assert.equal(a.state,'rendered');assert.equal(a.counts.opaque,180);
  assert.equal(a.visualConfirmed,null);assert.equal(a.executed,false);
  const d=img(s,a.image);
  assert.deepEqual([d.w,d.h,d.c],[18,10,4]);
  assert.deepEqual(d.pixel(2,3),[200,20,40,255]);
  const spark=d.pixel(9,5);
  assert.ok(spark[0]>0&&spark[0]<50);
  assert.deepEqual(spark,[spark[0],spark[0],spark[0],255]);
});

test('padded preview preserves a spark’s linear energy and gives major-axis anamorphic spread',()=>{
  const {s,tool}=make(), spec=fixture({crop:[2,2,30,22],fNumber:2.5,aperture:{blades:0,squeeze:1.5},
    layers:[{id:'far',depthM:4}]}),p=tool.plan(spec);
  assert.ok(p.layers[0].requiredPadding[0]>p.layers[0].requiredPadding[1]);
  // Use only known samples when summing. The centered light footprint is wholly inside the supported output.
  const a=tool.render(p,{far:raw(plate([[16,12,[255,255,255,255]]],[0,0,0,255]))}),d=img(s,a.image);
  let energy=0,light=0;
  for(let y=0;y<d.h;y++)for(let x=0;x<d.w;x++) {
    const [v,,,alpha]=d.pixel(x,y);
    if(v>0&&alpha) {energy+=srgbLin(v);light++;}
  }
  // The wide crop contains unsupported outer pixels, but the center spark has full padding.
  assert.equal(a.state,'partial');assert.ok(Math.abs(energy-1)<.025,energy);assert.ok(light>50);
  const clean=tool.plan(fixture({crop:[5,5,27,19],layers:[{id:'one',depthM:2.5}]}));
  const b=tool.render(clean,{one:raw(plate([[16,12,[255,255,255,255]]],[0,0,0,255]))}),q=img(s,b.image);
  let mass=0;
  for(let y=0;y<q.h;y++)for(let x=0;x<q.w;x++)mass+=srgbLin(q.pixel(x,y)[0]);
  assert.ok(Math.abs(mass-1)<.025,mass);
});

test('odd-blade aperture flips near vs far and rotates with authored orientation',()=>{
  const {s,tool}=make(), far=4,near=4/7; // equal absolute 1/depth minus 1/focus
  const p=focusLayer=>tool.plan(fixture({aperture:{blades:3,squeeze:1,rotationDeg:0},layers:[{id:'lamp',depthM:focusLayer}]}));
  const a=p(near),b=p(far);
  assert.equal(a.layers[0].radiusPx,b.layers[0].radiusPx);
  assert.notDeepEqual(a.layers[0].requiredPadding,b.layers[0].requiredPadding);
  const bulb=raw(plate([[16,12,[255,255,255,255]]],[0,0,0,255]));
  const aa=img(s,tool.render(a,{lamp:bulb}).image),bb=img(s,tool.render(b,{lamp:bulb}).image);
  assert.ok(aa.pixel(14,5)[0]>0);assert.equal(bb.pixel(14,5)[0],0);
  assert.ok(bb.pixel(4,5)[0]>0);assert.equal(aa.pixel(4,5)[0],0);
  const flipped=tool.plan(fixture({aperture:{blades:3,rotationDeg:180},layers:[{id:'lamp',depthM:near}]}));
  const q=img(s,tool.render(flipped,{lamp:bulb}).image);
  assert.deepEqual(q.pixel(4,5),bb.pixel(4,5));assert.deepEqual(q.pixel(14,5),bb.pixel(14,5));
});

test('invalid support stays transparent and is distinguishable from actual transparency; opaque foreground can resolve a missing far edge',()=>{
  const {s,tool}=make(),p=tool.plan(fixture({crop:[2,2,16,14],layers:[
    {id:'far',depthM:4,known:[8,3,28,21]},{id:'front',depthM:1}]}));
  const far=raw(plate()),front=raw(plate([[3,4,[80,190,20,255]],[4,4,[100,110,120,128]]]));
  const a=tool.render(p,{far,front}),d=img(s,a.image);
  assert.equal(a.state,'partial');
  assert.equal(a.counts.opaqueRescue,1);assert.ok(a.counts.unknown>100);assert.ok(a.counts.transparent>0);
  assert.deepEqual(d.pixel(1,2),[80,190,20,255]);
  assert.deepEqual(d.pixel(2,2),[0,0,0,0]); // partial front opacity cannot fill absent backing
  assert.deepEqual(d.pixel(13,10),[0,0,0,0]); // fully known authored transparency has same RGBA but different evidence
  assert.equal(label(s,a.evidenceImage,2,2),a.legend.unknown);
  assert.equal(label(s,a.evidenceImage,13,10),a.legend.transparent);
  assert.equal(label(s,a.evidenceImage,1,2),a.legend.opaqueRescue);
});

test('PNG alpha from same-script attachment is usable, invalid color metadata and identity changes fail closed',()=>{
  let session={};
  const {s,tool}=make({E:{als:{getStore:()=>session}}}),p=tool.plan(fixture({layers:[{id:'front',depthM:1}]})),
    layer=plate([[9,10,[201,100,54,123]]],[0,100,255,0]);
  const data=encode(layer,[chunk('sRGB',Buffer.from([0]))]);
  s.images.push({data,mimeType:'image/png'});
  const a=tool.render(p,{front:{image:1}});
  assert.deepEqual(img(s,a.image).pixel(2,3),[201,100,54,123]);
  assert.deepEqual(img(s,a.image).pixel(3,3),[0,0,0,0]);
  assert.equal(a.counts.translucent,1);
  assert.throws(()=>tool.render(p,{front:{png:encode(layer,[chunk('gAMA',Buffer.alloc(4))])}}),/unsupported PNG/);
  const broken=Buffer.from(data,'base64');broken[30]^=1;
  assert.throws(()=>tool.render(p,{front:{png:broken.toString('base64')}}),/invalid PNG chunk/);
  assert.throws(()=>tool.render({...p},{front:{image:1}}),/original usable plan/);
  session={};
  assert.throws(()=>tool.render(p,{front:{image:1}}),/this script/);
});

test('refuse over-budget/unbounded optics; blocked support still emits evidence and attachment limits do not partially write',()=>{
  const {s,tool}=make(),radius=tool.plan(fixture({focusM:.35,layers:[{id:'far',depthM:30}]}));
  assert.equal(radius.state,'blocked');assert.equal(radius.issues[0].kind,'aperture_radius_limit');
  assert.throws(()=>tool.render(radius,{}),/original usable plan/);
  const budget=tool.plan({width:400,height:192,sensorWidthMm:100,focalMm:100,fNumber:1.2,focusM:1,
    layers:[{id:'far',depthM:4}]});
  assert.equal(budget.state,'blocked');assert.equal(budget.issues[0].kind,'aperture_sample_budget');
  const p=tool.plan(fixture({layers:[{id:'one',depthM:4,known:[0,0,1,1]}]}));
  const a=tool.render(p,{one:raw(plate())});
  assert.equal(a.image,null);assert.ok(a.evidenceImage);assert.equal(a.counts.unknown,180);
  const p2=tool.plan(fixture({layers:[{id:'one',depthM:1}]}));
  s.images.push(...Array(10).fill({data:'small',mimeType:'image/jpeg'}));
  const b=tool.render(p2,{one:raw(plate())});
  assert.equal(b.state,'blocked');assert.deepEqual(b.issues,['attachment_budget']);assert.equal(s.images.length,11);
});

test('zero-game public MCP aperture workflow renders image and mask with opaque foreground verified by decoded bytes',{timeout:300000},async()=>{
  const token='offline-bokeh-stage-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+token:join(tmpdir(),token);
  process.env.AUTEUR_DATA=join(tmpdir(),token+'-missing');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    const help=await call('help',{goal:'bokehStage.plan'});
    assert.match(help.content[0].text,/bokehStage\.plan/);
    const input=fixture({aperture:{blades:3}}),
      far=plate([[16,12,[255,255,255,255]]],[0,0,0,255]),
      front=plate([[9,10,[200,20,40,255]]]);
    const r=await call('run',{code:'const p=bokehStage.plan('+JSON.stringify(input)+');'
      +' const b=bokehStage.render(p,'+JSON.stringify({far:raw(far),front:raw(front)})+');'
      +' return {ready:p.state,result:b.state,counts:b.counts,visualConfirmed:b.visualConfirmed};'});
    const t=r.content.find(v=>v.type==='text').text;
    assert.ok(!r.isError,t);
    assert.equal(r._meta.requests,0);assert.match(t,/0 request\(s\) to the game carrying 0 native call\(s\)/);
    const v=JSON.parse(t.slice(t.indexOf('=> ')+3,t.lastIndexOf('\n(')));
    assert.equal(v.ready,'planned');assert.equal(v.result,'rendered');assert.equal(v.counts.opaque,180);assert.equal(v.visualConfirmed,null);
    const pics=r.content.filter(q=>q.type==='image').map(q=>decode(q.data));
    assert.equal(pics.length,2);assert.deepEqual(pics[0].pixel(2,3),[200,20,40,255]);
    assert.ok(pics[0].pixel(9,5)[0]>0);assert.deepEqual(pics[1].pixel(2,3),[228,238,208]);
  } finally { close(); }
});
