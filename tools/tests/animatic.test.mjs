import test from 'node:test';
import assert from 'node:assert/strict';
import { inflateSync,crc32 } from 'node:zlib';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { install as makeEdit } from '../../mcp/lang/modules/edit_time.mjs';
import { install as makeRig } from '../../mcp/lang/modules/rig.mjs';
import { install as makeMotion } from '../../mcp/lang/modules/motion_score.mjs';
import { install as makeTracking } from '../../mcp/lang/modules/tracking.mjs';
import { install } from '../../mcp/lang/modules/animatic.mjs';

const cfg={GtaError:Error};
const globals={...makeEdit(cfg).globals,...makeRig(cfg).globals,...makeMotion(cfg).globals,...makeTracking(cfg).globals};
const fixture=()=>{const s={images:[]};return {s,render:install({...cfg,globals,s}).globals.animatic.render};};
const timeline={
  fps:24,sources:{wide:{fps:24,frames:25},close:{fps:24,frames:25}},rates:{minRate:0,maxRate:3,maxAccel:100},
  segments:[{id:'move',source:'wide',outputFrames:9,pins:[{at:0,frame:0,rate:1},{at:9,frame:9,rate:0}]},
    {id:'stay',source:'wide',outputFrames:4,holdFrame:9,join:'flow'},
    {id:'detail',source:'close',outputFrames:11,pins:[{at:0,frame:0},{at:11,frame:11}],join:'cut'}],
};
const view={pos:[0,-6,1],target:[0,0,1],fov:48};
const box=(colour,pos=[0,0,1])=>({pos,min:[-.4,-.4,-.4],max:[.4,.4,.4],colour});
const sources={wide:{boxes:{crate:box('#ff8c28')},view},
  close:{boxes:{orb:box('#2450ff')},view}};
const parse=im=>{
  const b=Buffer.from(im.data,'base64'),chunks=[];
  assert.equal(b.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  for(let i=8;i<b.length;) {
    const n=b.readUInt32BE(i), k=b.toString('ascii',i+4,i+8), end=i+8+n;
    assert.equal(crc32(b.subarray(i+4,end)),b.readUInt32BE(end));
    chunks.push([k,b.subarray(i+8,end)]);
    i=end+4;
  }
  assert.equal(chunks.at(-1)[0],'IEND');
  return chunks;
};
function decoded(im) {
  const chunks=parse(im), h=chunks.find(x=>x[0]==='IHDR')[1],w=h.readUInt32BE(0),H=h.readUInt32BE(4);
  const a=chunks.find(x=>x[0]==='acTL')?.[1], seq=[], frames=[];
  const idat=[];
  let k=null;
  for(const [type,body] of chunks) {
    if(type==='fcTL') {
      assert.equal(body.readUInt32BE(4),w);assert.equal(body.readUInt32BE(8),H);
      assert.equal(body.readUInt32BE(12),0);assert.equal(body.readUInt32BE(16),0);
      assert.equal(body[24],0);assert.equal(body[25],0);
      seq.push(body.readUInt32BE(0));
      k={delay:body.readUInt16BE(20)/body.readUInt16BE(22),data:[]};
      frames.push(k);
    }
    if(type==='fdAT') {seq.push(body.readUInt32BE(0));k.data.push(body.subarray(4));}
    if(type==='IDAT') {idat.push(body);if(k) k.data.push(body);}
  }
  assert.deepEqual(seq,seq.map((_,i)=>i));
  if(a){assert.equal(a.readUInt32BE(0),frames.length);assert.equal(a.readUInt32BE(4),1);}
  if(!a) frames.push({delay:null,data:idat});
  const all=frames.map(({data,delay})=>{
    const scan=inflateSync(Buffer.concat(data)),stride=1+3*w;
    assert.equal(scan.length,stride*H);
    return {delay,scan,pixel:(x,y)=>[...scan.subarray(y*stride+1+3*x,y*stride+4+3*x)]};
  });
  return {all,w,H,mark:chunks.find(x=>x[0]==='tEXt')[1].toString(),animated:!!a};
}
test('encode exact author cuts off the preview grid and preserve an identical freeze frame',()=>{
  const {s,render}=fixture(), p=globals.editTime.plan(timeline);
  assert.equal(p.state,'planned',p.reason);
  const b=render(p,sources,{fps:8,width:96,height:64});
  assert.equal(b.state,'proxy_rendered');
  assert.equal(b.image,1);assert.equal(b.stripImage,2);
  assert.equal(b.visualConfirmed,null);assert.equal(b.executed,false);
  assert.equal(b.encodedDurationS,1);
  const a=decoded(s.images[0]);
  assert.match(a.mark,/NOT GAME CAPTURE/);
  assert.equal(a.animated,true);
  assert.equal(a.all.length,b.samples.length);
  assert.ok(Math.abs(a.all.reduce((v,k)=>v+k.delay,0)-1)<1e-10);
  assert.ok(a.all.every((r,i)=>r.delay===b.samples[i].delayS));
  const freeze=b.samples.findIndex(x=>x.frame===9), after=b.samples.findIndex(x=>x.frame===13);
  assert.deepEqual(b.samples.slice(freeze,after).map(r=>[r.frame,r.renderedFrame,r.mode]),[[9,9,'freeze'],[12,9,'freeze']]);
  assert.ok(a.all[freeze].scan.equals(a.all[freeze+1].scan));
  assert.equal(b.samples[after].marker,'cut');
  assert.equal(b.samples[after].source,'close');
  assert.equal(b.samples[after].renderedFrame,0);
  assert.deepEqual(a.all[after-1].pixel(52,49),[255,140,40]);
  assert.deepEqual(a.all[after].pixel(52,49),[36,80,255]);
  assert.ok(Math.abs(a.all[after-1].delay-1/24)<.00003);
  const strip=decoded(s.images[1]);
  assert.equal(strip.animated,false);
  assert.ok(b.stripFrames.includes(13));
  assert.ok(strip.w>a.w);
});

test('fractional source sampling obeys the prior-only source edge instead of borrowing the cut frame',()=>{
  const {render}=fixture();
  const p=globals.editTime.plan(timeline);
  const a=render(p,sources,{fromFrame:8,toFrame:15,fps:7,width:96,height:64,strip:false});
  assert.equal(a.samples[0].mode,'prior-only');
  assert.ok(a.samples[0].sourceFrame>8&&a.samples[0].sourceFrame<9);
  assert.equal(a.samples[0].renderedFrame,8);
  assert.ok(a.samples.some(r=>r.frame===13&&r.source==='close'));
  assert.ok(Math.abs(a.encodedDurationS-7/24)<.00003);
  assert.equal(a.stripImage,null);
});

test('external changes to the public edit summary cannot erase its original cut or clocks',()=>{
  const {render}=fixture(), p=globals.editTime.plan(timeline);
  p.segments=[];p.cuts=[];p.fps=999;p.outputFrames=2;
  const a=render(p,sources,{fps:8,width:96,height:64,strip:false});
  assert.equal(a.encodedDurationS,1);
  assert.equal(a.outputFps,24);
  assert.ok(a.samples.some(r=>r.frame===13&&r.marker==='cut'&&r.source==='close'));
  assert.throws(()=>render({...p},sources),/original planned edit/);
});

test('a modeled pose score and a camera plan can be sampled at the remapped source coordinate',()=>{
  const {s,render}=fixture();
  const p=globals.editTime.plan({fps:24,sources:{move:{fps:24,frames:49}},
    segments:[{id:'fast',source:'move',outputFrames:24,pins:[{at:0,frame:0},{at:24,frame:48}]}]});
  const motion=globals.motionScore.place({format:'auteur.motion-score/1',roles:[{id:'crate',radiusM:.25}],
    keys:[{atMs:0,values:[[0,0,1,0,0,0]]},{atMs:2000,values:[[4,0,1,0,0,90]]}]},
    {anchor:{origin:[0,0,0]}});
  const boxes={crate:box('#ff4aaa')};
  const camera=globals.tracking.plan({lead:'crate',boxes:{crate:{min:boxes.crate.min,max:boxes.crate.max}},
    offsets:[[0,-7,1]],lenses:[48],minHeight:0,keys:[
      {at:0,poses:{crate:{pos:[0,0,1],yawDeg:0}}},
      {at:2,poses:{crate:{pos:[4,0,1],yawDeg:0}}},
    ]});
  const r=render(p,{move:{boxes,camera:{kind:'tracking',plan:camera},motion}},{
    fps:4,width:96,height:64,strip:false});
  assert.equal(r.state,'proxy_rendered');
  assert.deepEqual(r.samples.map(x=>[x.frame,x.renderedFrame]),[[0,0],[6,12],[12,24],[18,36]]);
  const a=decoded(s.images[0]);
  assert.ok(!a.all[0].scan.equals(a.all.at(-1).scan));
  assert.throws(()=>render(p,{move:{boxes,view,motion:{...motion}}}),/original placement/);
  assert.throws(()=>render(p,{move:{boxes:{other:boxes.crate},view,motion}}),/supplied proxy boxes/);
});

test('an articulated source renders exact poses, not the midpoint of two radii',()=>{
  const {s,render}=fixture();
  const p=globals.editTime.plan({fps:24,sources:{gate:{fps:24,frames:25}},
    segments:[{id:'turn',source:'gate',outputFrames:24,pins:[{at:0,frame:0},{at:24,frame:24}]}]});
  const rig={anchor:{origin:[0,0,0]},parts:{gate:{model:'gate_fake',offset:[1.2,0,1],
    box:{min:[-.45,-.08,-.4],max:[.45,.08,.4]},joint:{kind:'hinge',axis:[0,0,1],pivot:[0,0,0]}}},
    keys:[{at:0,values:{gate:0}},{at:1,values:{gate:90}}]};
  const a=render(p,{gate:{rig,view,rigColours:{gate:'#c486ef'}}},{fps:4,width:96,height:64,strip:false});
  assert.equal(a.image,1);
  const q=decoded(s.images[0]).all;
  assert.ok(!q[0].scan.equals(q[2].scan));
});

test('bounded frames and attachment limits never report a delivered animation when none exists',()=>{
  const {s,render}=fixture();
  const long=globals.editTime.plan({fps:24,sources:{wide:{fps:24,frames:145}},
    segments:[{id:'freeze',source:'wide',outputFrames:144,holdFrame:0}]});
  const no=render(long,sources,{fps:16});
  assert.equal(no.state,'blocked');
  assert.equal(no.neededFrames,96);
  assert.equal(no.image,null);
  assert.equal(s.images.length,0);
  const p=globals.editTime.plan(timeline);
  assert.throws(()=>render(p,{wide:sources.wide}),/missing proxy source close/);
  assert.throws(()=>render(p,{...sources,wide:{...sources.wide,rig:null}}),/supplied maps/);
  for(let i=0;i<12;i++) s.images.push({data:''});
  const short=render(p,sources,{fps:4,width:96,height:64});
  assert.equal(short.state,'proxy_partial');
  assert.equal(short.image,null);
  assert.equal(short.stripImage,null);
});

test('real disconnected MCP returns an actual timing-bearing APNG and a normal PNG strip',{timeout:300000},async()=>{
  const n='animatic-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+n:join(tmpdir(),n);
  process.env.AUTEUR_DATA=join(tmpdir(),n+'-absent');process.env.AUTEUR_BENCH='1';
  const client=await import('../mcp-call.mjs');
  try {
    assert.match((await client.call('help',{goal:'animatic.render'})).content[0].text,/animated PNG/);
    const r=await client.call('run',{code:`
    const edit=editTime.plan(${JSON.stringify(timeline)});
    const p=animatic.render(edit,${JSON.stringify(sources)},{fps:4,width:96,height:64});
    return [p.state,p.samples.find(r=>r.marker==="cut").frame,p.image,p.stripImage,p.visualConfirmed];`});
    const message=r.content.find(c=>c.type==='text').text;
    assert.equal(!!r.isError,false,message);
    assert.equal(r._meta.requests,0);
    assert.match(message,/=> \["proxy_rendered",13,1,2,null\]/);
    const pictures=r.content.filter(c=>c.type==='image'&&c.mimeType==='image/png');
    assert.equal(pictures.length,2);
    assert.ok(decoded(pictures[0]).animated);
    assert.equal(decoded(pictures[1]).animated,false);
  } finally {client.close();}
});
