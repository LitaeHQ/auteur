import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {crc32,inflateSync} from 'node:zlib';
import {install} from '../../mcp/lang/modules/ripple_preview.mjs';

const make=(opts={})=>{const s={images:[]};return {s,water:install({GtaError:Error,s,...opts}).globals.ripplePreview};};
const base={
  view:{pos:[0,-6,3],target:[0,1,.6],fov:48,aspect:16/9},
  water:{bounds:[-5,-2,5,8],level:0,tint:'#152f3c',
    waves:[{amplitudeM:.11,wavelengthM:2.6,angleDeg:90,speedMps:.9}]},
  props:{sign:{min:[-1,2,1],max:[1,2.4,2.8],colour:'#f58c54'}},
};
const flat={...base,water:{...base.water,waves:[]}};
function decode(data) {
  const b=Buffer.from(data,'base64');
  assert.equal(b.toString('hex',0,8),'89504e470d0a1a0a');
  const w=b.readUInt32BE(16),h=b.readUInt32BE(20),a=[];
  assert.equal(b[25],2);
  for(let i=8;i<b.length;) {
    const n=b.readUInt32BE(i),type=b.toString('ascii',i+4,i+8),end=i+8+n;
    assert.equal(crc32(b.subarray(i+4,end)),b.readUInt32BE(end));
    if(type==='IDAT') a.push(b.subarray(i+8,end));
    i=end+4;
  }
  const raw=inflateSync(Buffer.concat(a)),stride=w*3+1;
  assert.equal(raw.length,h*stride);
  for(let y=0;y<h;y++) assert.equal(raw[y*stride],0);
  return {w,h,pixel:(x,y)=>[...raw.subarray(y*stride+1+x*3,y*stride+1+(x+1)*3)]};
}

test('flat finite water gives an exact mirror normal and only reflects where the patch exists',()=>{
  const {water}=make(), p=water.plan(flat);
  const a=water.probe(p,{atS:0,points:[[.5,.4],[.5,.67],[.5,.95]]});
  assert.deepEqual(a.rows.map(v=>v.kind),['direct','water_prop','sky']);
  assert.deepEqual(a.rows[1].normal,[0,0,1]);
  assert.equal(a.rows[1].surface[2],0);
  assert.equal(a.rows[1].id,'sign');
  assert.equal(a.rows[1].at[1],2);
  assert.equal(a.visualConfirmed,null);
  assert.equal(a.executed,false);
  const b=water.plan({...flat,water:{...flat.water,bounds:[-5,1,5,8]}});
  assert.equal(water.probe(b,{atS:0,points:[[.5,.67]]}).rows[0].kind,'sky');
});

test('moving ripple changes one proven reflection and matches the supplied analytic surface',()=>{
  const {water}=make(),p=water.plan(base);
  const q=(atS)=>water.probe(p,{atS,points:[[.5,.67]]}).rows[0];
  const a=q(.5),b=q(.65);
  assert.equal(a.kind,'water_prop');
  assert.equal(a.id,'sign');
  assert.notDeepEqual(a.surface,b.surface);
  assert.notDeepEqual(a.reflection,b.reflection);
  const k=2*Math.PI/2.6,z=.11*Math.sin(k*(a.surface[1]-.9*.5));
  assert.ok(Math.abs(a.surface[2]-z)<1e-6);
  assert.ok(Math.abs(Math.hypot(...a.normal)-1)<1e-6);
  assert.ok(Math.abs(Math.hypot(...a.reflection)-1)<1e-6);
});

test('near props hide both real and proxy reflected backgrounds as appropriate',()=>{
  const {water}=make();
  const front={...flat,props:{...flat.props,
    frame:{min:[-.4,-4.5,2],max:[.4,-4,2.5],colour:'#62cc72'}}};
  const a=water.probe(water.plan(front),{atS:0,points:[[.5,.67]]}).rows[0];
  assert.equal(a.kind,'direct');
  assert.equal(a.id,'frame');
  const reflected={...flat,props:{...flat.props,
    panel:{min:[-.3,.95,.45],max:[.3,1.05,.75],colour:'#62cc72'}}};
  const b=water.probe(water.plan(reflected),{atS:0,points:[[.5,.67]]}).rows[0];
  assert.equal(b.kind,'water_prop');
  assert.equal(b.id,'panel');
});

test('grazing waves and possible second hits are unresolved rather than absent',()=>{
  const {water}=make();
  const narrow={...base,view:{...base.view,pos:[0,-6,1.2],target:[0,12,1.2]},
    water:{...base.water,bounds:[-30,-2,30,50],
      waves:[{amplitudeM:.35,wavelengthM:2.6,angleDeg:90,speedMps:.9}]}};
  const q=water.probe(water.plan(narrow),{atS:.5,points:[[.5,.67]]}).rows[0];
  assert.equal(q.kind,'unknown');
  assert.equal(q.why,'incident_grazing');
  const r=water.probe(water.plan(base),{atS:.5,points:[[.5,.75]]}).rows[0];
  assert.equal(r.kind,'unknown');
  assert.equal(r.why,'reflected_grazing');
  assert.ok(r.surface);
});

test('actual RGB and category maps differ over time; probe agrees with exact pixel-center render',()=>{
  const {s,water}=make(),p=water.plan(base),w=96,h=54;
  const v=water.sheet(p,{times:[0,.5],width:w,height:h,mask:true});
  assert.equal(v.state,'rendered');
  assert.equal(v.image,1);
  assert.equal(v.maskImage,2);
  const im=decode(s.images[0].data),mask=decode(s.images[1].data);
  assert.deepEqual([im.w,im.h,mask.w,mask.h],[192,54,192,54]);
  assert.notDeepEqual(v.frames[0].counts,v.frames[1].counts);
  for(const f of v.frames) {
    assert.equal(Object.values(f.counts).reduce((a,b)=>a+b),w*h);
    assert.ok(f.counts.water_prop>0);
    assert.ok(f.counts.unknown>0);
  }
  for(const [x,y,j] of [[48,36,0],[48,36,1],[42,48,1]]) {
    const q=water.probe(p,{atS:v.frames[j].atS,points:[[(x+.5)/w,(y+.5)/h]]}).rows[0];
    assert.deepEqual(im.pixel(x+j*w,y),q.colour);
    assert.equal('#'+Buffer.from(mask.pixel(x+j*w,y)).toString('hex'),v.legend[q.kind]);
  }
});

test('static surfaces reproduce exactly and page bounds never attach a partial sheet silently',()=>{
  const {s,water}=make(),p=water.plan(flat);
  const f=water.sheet(p,{times:[0,1],width:64,height:36});
  const im=decode(s.images[f.image-1].data);
  for(let y=0;y<36;y++) for(let x=0;x<64;x++) assert.deepEqual(im.pixel(x,y),im.pixel(x+64,y));
  s.images.length=0;
  s.images.push(...Array(11).fill({data:'small',mimeType:'image/jpeg'}));
  const result=water.sheet(p,{times:[0],width:64,height:36,mask:true});
  assert.equal(result.state,'not_attached');
  assert.equal(result.image,null);
  assert.equal(result.maskImage,null);
  assert.equal(s.images.length,11);
});

test('invalid inputs and a modified display cannot change an original private scene',()=>{
  let session={}, ran=0;
  const {water}=make({E:{als:{getStore:()=>session}}}),p=water.plan(base);
  const proof=water.probe(p,{atS:.5,points:[[.5,.67]]});
  p.summary.props.length=0;
  p.summary.amplitudeBoundM=0;
  assert.deepEqual(water.probe(p,{atS:.5,points:[[.5,.67]]}),proof);
  assert.throws(()=>water.probe({...p},{atS:.5,points:[[.5,.67]]}),/original/);
  assert.throws(()=>water.sheet(p,{times:[0],width:64,height:64}),/camera aspect/);
  assert.throws(()=>water.sheet(p,{times:[1,0]}),/increasing/);
  for(const b of [
    {...base,view:{...base.view,pos:[0,-6,.05]}},
    {...base,view:{...base.view,up:[0,7,-2.4]}},
    {...base,props:{sign:{...base.props.sign,min:[-1,2,0]}}},
    {...base,water:{...base.water,waves:[{amplitudeM:.45,wavelengthM:.3,angleDeg:90}]}},
    {...base,get water(){ran++;return base.water;}},
  ]) assert.throws(()=>water.plan(b),/ripplePreview/);
  assert.equal(ran,0);
  session={};
  assert.throws(()=>water.probe(p,{atS:.5,points:[[.5,.67]]}),/this script/);
});

test('real disconnected MCP produces a timed proxy sheet and a reusable diagnostic PNG',{timeout:300000},async()=>{
  const token='offline-ripple-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+token:join(tmpdir(),token);
  process.env.AUTEUR_DATA=join(tmpdir(),token+'-missing');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    const h=await call('help',{goal:'ripplePreview.plan'});
    assert.match(h.content[0].text,/ripplePreview\.plan/);
    const r=await call('run',{code:`
const s=${JSON.stringify(base)},p=ripplePreview.plan(s);
return {one:ripplePreview.probe(p,{atS:.5,points:[[.5,.67]]}).rows[0],
  sheet:ripplePreview.sheet(p,{times:[0,.5],width:96,height:54,mask:true})};`});
    const text=r.content.find(x=>x.type==='text').text;
    assert.ok(!r.isError,text);
    assert.equal(r._meta.requests,0);
    assert.match(text,/0 request\(s\) to the game carrying 0 native call\(s\)/);
    assert.doesNotMatch(text,/nested too deep|\(cut:/);
    const v=JSON.parse(text.slice(text.indexOf('=> ')+3,text.lastIndexOf('\n(')));
    assert.equal(v.one.kind,'water_prop');
    assert.equal(v.one.id,'sign');
    assert.equal(v.sheet.visualConfirmed,null);
    assert.equal(v.sheet.frames[1].counts.water_prop,v.sheet.frames[1].reflectedProps.sign);
    const pics=r.content.filter(x=>x.type==='image');
    assert.equal(pics.length,2);
    assert.notEqual(pics[0].data,pics[1].data);
    assert.equal(decode(pics[0].data).w,192);
    assert.equal(decode(pics[1].data).h,54);
  } finally { close(); }
});
