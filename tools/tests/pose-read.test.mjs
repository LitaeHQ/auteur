import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {crc32,inflateSync} from 'node:zlib';
import {api,install,checks} from '../../mcp/lang/modules/pose_read.mjs';

const fixture=()=>{const s={images:[]};return {s,plan:install({s,GtaError:Error}).globals.poseRead.plan};};
const front={id:'front',pos:[0,-4,1.3],target:[0,0,1.3],fov:48};
const side={id:'side',pos:[4,0,1.3],target:[0,0,1.3],fov:48};
const first={atMs:0,points:{hip:[0,0,.8],chest:[0,0,1.55],hand:[0,-.48,1.4]}};
function scene(){
  return {pieces:{torso:{a:'hip',b:'chest',radiusM:.28,colour:'#52a0e0'},hand:{a:'hand',b:'hand',radiusM:.13,colour:'#ffc06a'}},
    frames:[structuredClone(first)],views:[structuredClone(front),structuredClone(side)],
    focus:[{part:'hand',apart:['torso'],minGapPx:1}]};
}
function decoded(im){
  const b=Buffer.from(im.data,'base64'),chunks={};
  assert.equal(b.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  for(let i=8;i<b.length;) {
    const n=b.readUInt32BE(i),k=b.toString('ascii',i+4,i+8),end=i+n+8;
    assert.equal(crc32(b.subarray(i+4,end)),b.readUInt32BE(end)); chunks[k]=b.subarray(i+8,end);i=end+4;
  }
  assert.ok(chunks.IEND);
  const W=chunks.IHDR.readUInt32BE(0),H=chunks.IHDR.readUInt32BE(4),raw=inflateSync(chunks.IDAT);
  assert.equal(raw.length,(3*W+1)*H);
  return {W,H,pixel:(x,y)=>raw.subarray(y*(3*W+1)+x*3+1,y*(3*W+1)+x*3+4).toString('hex'),marker:chunks.tEXt.toString()};
}

test('moved camera reveals negative space even though the hand is already in front and highly visible',()=>{
  const {plan}=fixture(),s=scene();s.attach=false;
  const r=plan(s);
  assert.equal(r.state,'planned');
  assert.equal(r.picked,'side');
  assert.equal(r.choices[0].witness.why,'screen-gap');
  assert.equal(r.choices[0].witness.actual,0);
  assert.ok(r.frames[0].focus[0].gapPx>1);
  assert.equal(r.visualConfirmed,null);
  assert.equal(r.runtimeVisibility,null);
  s.focus[0].apart=[];s.views=[front];
  const a=plan(s);
  assert.equal(a.state,'planned');
  assert.equal(a.frames[0].focus[0].visibleFraction,1);
});

test('actual proxy PNG pixel masks reproduce the returned Euclidean screen gap',()=>{
  const {plan,s}=fixture(),q=plan(scene()),im=decoded(s.images[0]);
  assert.match(im.marker,/OFFLINE POSE PROXY/);
  assert.equal(s.images[0].via,'supplied-proxy');
  assert.deepEqual([im.W,im.H],[q.sheet.width,q.sheet.height]);
  assert.equal(im.pixel(3,2),'f3f0d3'); // fixed PROXY banner
  const A=[],B=[];
  for(let y=13;y<im.H;y++)for(let x=0;x<im.W;x++) {
    const p=im.pixel(x,y);
    if(p==='ffc06a')A.push([x,y]);
    if(p==='52a0e0')B.push([x,y]);
  }
  let gap=Infinity;
  for(const [x,y] of A)for(const [a,b] of B)gap=Math.min(gap,Math.hypot(x-a,y-b));
  assert.equal(A.length,q.frames[0].focus[0].visible);
  assert.equal(gap,q.frames[0].focus[0].gapPx);
});

test('a later pose can fail the only apparently useful camera, with no interpolation or hidden substitute',()=>{
  const {plan}=fixture(),s=scene();
  s.frames.push({atMs:700,points:{...first.points,hand:[.48,0,1.4]}});
  const p=plan(s);
  assert.equal(p.state,'blocked');
  assert.equal(p.picked,undefined);
  assert.equal(p.renderedView,'front');
  assert.equal(p.frames.length,2);
  assert.equal(p.choices[0].witness.atMs,0);
  assert.equal(p.choices[1].witness.atMs,700);
  assert.ok(p.image);
});

test('a modeled stage box hides the hand which reappears when the camera changes sides',()=>{
  const {plan}=fixture(),s=scene();
  s.focus[0].apart=[];
  s.boxes={wall:{min:[-.22,-1.15,1.05],max:[.22,-1.05,1.72]}};
  const p=plan(s);
  assert.equal(p.picked,'side');
  assert.equal(p.choices[0].witness.why,'insufficient-visible-pixels');
  s.views=[front];
  const a=plan(s),m=a.frames[0].focus[0];
  assert.ok(m.projected>0);
  assert.equal(m.behind,m.projected);
  assert.equal(m.tied,0);
});

test('identical opaque capsule surfaces remain ambiguous rather than crediting first declaration',()=>{
  const {plan,s}=fixture(),v=scene();
  v.pieces.copy={a:'hand',b:'hand',radiusM:.13,colour:'#ffaaff'};
  v.focus[0].apart=[];
  v.views=[front];
  const p=plan(v),m=p.frames[0].focus[0];
  assert.equal(p.state,'blocked');
  assert.ok(m.projected>0);
  assert.equal(m.visible,0);
  assert.equal(m.behind,0);
  assert.equal(m.tied,m.projected);
  const png0=s.images[0].data;
  v.pieces={copy:v.pieces.copy,hand:v.pieces.hand,torso:v.pieces.torso};
  const q=plan(v);
  assert.deepEqual(q.frames,p.frames);
  assert.equal(s.images[1].data,png0);
});

test('the cylinder between endpoints contributes visible foreground pixels when both caps lie outside',()=>{
  const {plan}=fixture(),s=scene();
  s.pieces={arm:{a:'a',b:'b',radiusM:.13}};
  s.frames=[{atMs:0,points:{a:[-5,0,1.3],b:[5,0,1.3]}}];
  s.focus=[{part:'arm'}];s.views=[front];
  const r=plan(s),x=r.frames[0].focus[0];
  assert.equal(r.state,'planned');
  assert.ok(x.visible>=128);
  assert.equal(x.behind,0);
  assert.equal(x.visible,x.projected);
  assert.equal(x.gapPx,null);
});

test('a camera placed inside a capsule is rejected even though its exit surface can be pictured',()=>{
  const {plan}=fixture(),s=scene();
  s.views=[{id:'inside',pos:[0,-.48,1.4],target:[0,.52,1.4],fov:70}];
  s.focus[0].apart=[];
  const p=plan(s);
  assert.equal(p.state,'blocked');
  assert.equal(p.choices[0].witness.why,'camera-inside-proxy');
  assert.deepEqual(p.frames[0].cameraInside,['hand']);
  assert.ok(p.frames[0].focus[0].projected>0);
});

test('invalid landmark/labels or a getter fail before attachments, and image cap preserves numerical evidence',()=>{
  const {plan,s}=fixture(),a=scene();
  let called=false;
  Object.defineProperty(a.frames[0].points,'hand',{get(){called=true;}});
  assert.throws(()=>plan(a),/plain values/);
  assert.equal(called,false);
  assert.equal(s.images.length,0);
  a.frames=[{atMs:0,points:{hip:[0,0,.8],chest:[0,0,1.55]}}];
  assert.throws(()=>plan(a),/all marked/);
  const b=scene();b.views=[{...front,target:[0,-4,3]}];
  assert.throws(()=>plan(b),/another authored up/);
  while(s.images.length<12)s.images.push({data:''});
  const p=plan(scene());
  assert.equal(p.image,null);
  assert.equal(p.issue,'attachment_count_budget');
  assert.equal(p.picked,'side');
});

test('real disconnected MCP delivers one labeled pose proxy image and camera decision with zero game requests',async()=>{
  const key='auteur-pose-read-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+key:join(tmpdir(),key);
  process.env.AUTEUR_DATA=join(tmpdir(),key+'-missing');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs?pose-read');
  async function run(code) {
    const r=await call('run',{code});
    const tx=r.content.find(c=>c.type==='text').text;
    assert.ok(!r.isError,tx);
    assert.equal(r._meta.requests,0);
    assert.doesNotMatch(tx,/nested too deep|\(cut:/);
    return {parsed:JSON.parse(tx.slice(tx.indexOf('=> ')+3,tx.lastIndexOf('\n('))),content:r.content};
  }
  try {
    const h=await call('help',{goal:'poseRead.plan'});
    assert.match(h.content[0].text,/negative space from named silhouettes/);
    assert.equal((await run(checks[0].code)).parsed,true);
    const q=await run(api[0].example),images=q.content.filter(c=>c.type==='image');
    assert.equal(q.parsed.picked,'side');
    assert.equal(images.length,1);
    assert.match(decoded(images[0]).marker,/NOT GAME CAPTURE/);
  } finally { close(); }
});
