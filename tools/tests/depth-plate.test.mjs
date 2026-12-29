import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {inflateSync} from 'node:zlib';
import {install} from '../../mcp/lang/modules/depth_plate.mjs';

const make=()=>{const s={images:[]};return {s,tool:install({GtaError:Error,s}).globals.depthPlate};};
const rad=Math.PI/180,near=(x,y,t=1e-8)=>assert.ok(Math.abs(x-y)<t,x+' != '+y);
const vecNear=(a,b,t)=>a.forEach((v,i)=>near(v,b[i],t));
const c=(x=0,w=40,h=32)=>({pos:[x,0,0],rotDeg:[0,0,0],imageSize:[w,h],fov:60});
function plane(view,fn,{surface=false}={}){
  const [w,h]=view.imageSize,N=w*h,raw=Buffer.alloc(N*3),depth=Buffer.alloc(N*2),sid=Buffer.alloc(N),f=h/(2*Math.tan(view.fov*rad/2));
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=y*w+x,a=(x+.5-w/2)/f,b=(h/2-y-.5)/f,q=fn({x,y,a,b,pos:view.pos});
    if(!q)continue;
    const [z,r,g,v,id=1]=q;
    depth.writeUInt16LE(Math.round(z*1000),i*2);
    [raw[i*3],raw[i*3+1],raw[i*3+2]]=[r,g,v];sid[i]=id;
  }
  return {view,rgb8:raw.toString('base64'),depth16le:depth.toString('base64'),...(surface?{surface8:sid.toString('base64')}:{})};
}
const room=(view)=>plane(view,({a,b,pos})=>Math.abs(pos[0]+a*2)<.33&&Math.abs(pos[2]+b*2)<.38
  ?[2,238,71,45,2]:[6,57,117,185,1],{surface:true});
const mono=(view,bytes,z=4)=>plane(view,()=>[z,...bytes]);
function decode(data){
  const a=Buffer.from(data,'base64'),w=a.readUInt32BE(16),h=a.readUInt32BE(20);
  assert.equal(a.subarray(0,8).toString('hex'),'89504e470d0a1a0a');assert.equal(a[25],6);
  let i=8;const idat=[];
  while(i<a.length){
    const len=a.readUInt32BE(i),k=a.subarray(i+4,i+8).toString();
    if(k==='IDAT')idat.push(a.subarray(i+8,i+8+len));i+=12+len;
  }
  const raw=inflateSync(Buffer.concat(idat)),pix=(x,y)=>[...raw.subarray(y*(w*4+1)+1+x*4,y*(w*4+1)+5+x*4)];
  return {w,h,bytes:a,pix};
}

test('identity reprojection preserves all supplied pixel centers, depth and encoded colors',()=>{
  const {tool,s}=make(),view=c(0,18,14),src=plane(view,({x,y})=>[4,20+x*7,30+y*9,x+y]);
  const p=tool.render({sources:{only:src},target:view});
  assert.equal(p.state,'rendered');assert.equal(p.review.counts.owned,18*14);
  const a=decode(s.images[0].data);
  for(let y=0;y<14;y++)for(let x=0;x<18;x++){
    assert.deepEqual(a.pix(x,y),[20+x*7,30+y*9,x+y,255]);
    const q=tool.pick(p,[x,y]);
    assert.equal(q.state,'owned');assert.equal(q.id,'only');near(q.depthM,4);
    vecNear(q.sourcePx,[x+.5,y+.5]);
  }
});

test('perspective-correct depth and source centers hold across a sampled sloping world plane',()=>{
  const {tool}=make(),view=c(0,28,22),target=c(.16,42,33);
  const src=plane(view,({a})=>[5/(1-.36*a),90,150,210]);
  const q=tool.render({sources:{only:src},target,maxJumpM:.4,attach:false});
  assert.ok(q.review.counts.owned>900);
  const f=target.imageSize[1]/(2*Math.tan(target.fov*rad/2));
  for(let y=4;y<29;y+=5)for(let x=5;x<37;x+=3){
    const p=tool.pick(q,[x,y]),a=(x+.5-target.imageSize[0]/2)/f;
    const expected=(5+.36*target.pos[0])/(1-.36*a);
    assert.equal(p.state,'owned');near(p.depthM,expected,.001);
    near(p.world[1],5+.36*p.world[0],.001);
  }
});

test('a separated second view covers real disocclusion rather than painting a depth discontinuity',()=>{
  const {tool}=make(),A=room(c(-.5)),B=room(c(.26)),target=c(.4);
  const q=tool.render({sources:{left:A},target,attach:false}),p=tool.render({sources:{left:A,right:B},target,attach:false});
  assert.equal(q.state,'partial');assert.ok(q.review.counts.uncovered>80);assert.ok(p.review.counts.owned>q.review.counts.owned+50);
  assert.ok(p.review.counts.recoveredWithoutPrimary>50&&p.review.counts.occludedCandidatePixels>0);
  assert.ok(p.review.sources[0].stats.depthOrSurfaceRejectedCells>0);
  let restored=0;
  for(let y=7;y<25;y++)for(let x=5;x<34;x++){
    const a=tool.pick(q,[x,y]),b=tool.pick(p,[x,y]);
    if(a.state==='uncovered'&&b.state==='owned'&&b.depthM>5){assert.equal(b.id,'right');restored++;}
    if(b.state==='owned')assert.ok(Math.abs(b.depthM-(b.depthM<3?2:6))<1e-7);
  }
  assert.ok(restored>20);
});

test('surface IDs and depth jumps prevent invented bridges even when reprojecting to a larger frame',()=>{
  const {tool}=make(),source=c(0,16,16),target=c(0,32,32);
  const withID=plane(source,({x})=>[4,80,120,190,x<8?1:2],{surface:true});
  const withJump=plane(source,({x})=>[x<8?2:6,80,120,190]);
  for(const src of [withID,withJump]){
    const p=tool.render({sources:{source:src},target,attach:false});
    assert.ok(p.review.sources[0].stats.depthOrSurfaceRejectedCells>=15);
    assert.equal(tool.pick(p,[15,16]).state,'uncovered');assert.equal(tool.pick(p,[16,16]).state,'uncovered');
    assert.equal(tool.pick(p,[14,16]).state,'owned');assert.equal(tool.pick(p,[17,16]).state,'owned');
  }
});

test('same-depth disagreement is withheld; true nearer geometry takes priority over farther colors',()=>{
  const {tool}=make(),view=c(0,20,16),A=mono(view,[230,20,20],3),B=mono(view,[20,20,230],3);
  const blank=tool.render({sources:{first:A,second:B},target:view,attach:false});
  assert.equal(blank.state,'unresolved');assert.equal(blank.review.counts.conflict,320);
  assert.equal(tool.pick(blank,[8,7]).state,'conflict');
  const C=mono(view,[20,20,230],5),foreground=tool.render({sources:{first:C,second:A},target:view,attach:false});
  assert.equal(foreground.state,'rendered');assert.equal(foreground.review.counts.occludedCandidatePixels,320);
  assert.equal(tool.pick(foreground,[8,7]).id,'second');
  const D=mono(view,[225,24,21],3.01),compatible=tool.render({sources:{first:A,second:D},target:view,attach:false});
  assert.equal(compatible.review.counts.compatibleOverlap,320);
  assert.equal(tool.pick(compatible,[8,7]).id,'first');
});

test('back-facing and excessively stretched patches are withheld rather than made two-sided',()=>{
  const {tool}=make(),view=c(0,24,20),plate=mono(view,[145,180,210]);
  const behind=tool.render({sources:{first:plate},target:{...view,pos:[0,8,0],rotDeg:[0,0,180]},attach:false});
  assert.equal(behind.state,'unresolved');
  assert.ok(behind.review.sources[0].stats.backfaceRejected>0);
  const tight=tool.render({sources:{first:plate},target:{...view,pos:[0,3.8,0]},maxEdgePx:4,attach:false});
  assert.equal(tight.state,'unresolved');assert.ok(tight.review.sources[0].stats.degenerateOrStretched>0);
});

test('invalid depth values, plate payloads and editable receipts cannot produce ownership claims',()=>{
  const {tool}=make(),view=c(0,12,10),x=mono(view,[100,120,140]);
  const p=tool.render({sources:{first:x},target:view,attach:false});
  p.review.sourceOwners.first=0;
  assert.equal(tool.pick(p,[3,3]).id,'first');
  assert.throws(()=>tool.pick({...p},[3,3]),/original/);
  const bad={...x,depth16le:Buffer.alloc(120*2).toString('base64')};
  const q=tool.render({sources:{first:bad},target:view,attach:false});
  assert.equal(q.state,'unresolved');assert.equal(q.review.counts.uncovered,120);
  assert.throws(()=>tool.render({sources:{first:{...x,rgb8:'AAAA'}},target:view}),/complete declared raster/);
  let ran=false;
  Object.defineProperty(x,'depth16le',{get(){ran=true;return 'AA==';}});
  assert.throws(()=>tool.render({sources:{first:x},target:view}),/own data/);assert.equal(ran,false);
});

test('public disconnected workflow attaches actual covered pixels and reports where the secondary source helped',{timeout:300000},async()=>{
  const id='auteur-depth-plate-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    const src='const q=depthPlate.render('+JSON.stringify({sources:{left:room(c(-.5)),right:room(c(.26))},target:c(.4)})+');'+
      ' return {counts:q.review.counts,mask:q.review.alpha,image:q.review.image,visual:q.visualConfirmed,pixel:depthPlate.pick(q,[22,16])};';
    const r=await call('run',{code:src}),msg=r.content.find(c=>c.type==='text').text;
    assert.ok(!r.isError,msg);assert.equal(r._meta.requests,0);
    const v=/^=> ([\s\S]*)\n\(\d+ ms; 0 request\(s\) to the game carrying 0 native call\(s\)\)$/.exec(msg);
    assert.ok(v,msg);
    const q=JSON.parse(v[1]);assert.equal(q.visual,null);assert.equal(q.image,1);
    assert.ok(q.counts.recoveredWithoutPrimary>50);assert.equal(q.counts.conflict,0);
    assert.equal(q.pixel.state,'owned');assert.equal(q.pixel.id,'right');near(q.pixel.depthM,6);
    const images=r.content.filter(c=>c.type==='image');assert.equal(images.length,1);
    const a=decode(images[0].data);assert.equal(a.w,40);assert.equal(a.h,32);
    assert.ok(a.bytes.includes(Buffer.from('NOT GAME CAPTURE')));
    let owned=0,holes=0,wall=0,front=0;
    for(let y=0;y<a.h;y++)for(let x=0;x<a.w;x++){
      const n=a.pix(x,y);
      if(n[3]===0)holes++;else {owned++;if(n[0]===57)wall++;if(n[0]===238)front++;}
    }
    assert.equal(owned,q.counts.owned);assert.equal(holes,q.counts.uncovered);
    assert.ok(wall>700&&front>30&&holes>0);
  } finally {close();}
});
