import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {crc32,deflateSync,inflateSync} from 'node:zlib';
import {install} from '../../mcp/lang/modules/depth_survey.mjs';

const make=opts=>{
  const s={images:[]};return {s,tool:install({GtaError:Error,s,...opts}).globals.depthSurvey};
};
const w=22,h=16,Q=65535,focal=22;
const c=(x)=>({pos:[x,0,0],rotDeg:[0,0,0],imageSize:[w,h],intrinsics:[focal,focal,w/2,h/2]});
const yDepth=(cam,x)=>{
  const d=(x+.5-w/2)/focal;
  if(cam.pos[0]+d*5<0)return 5;
  return cam.pos[0]+d*8>0?8:0;
};
const raster=(cam,fn=yDepth)=>{
  const src=Buffer.alloc(w*h*2);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++)
    src.writeUInt16LE(Math.round(fn(cam,x,y)*1000),(y*w+x)*2);
  return src;
};
const src=(cam,fn)=>({view:cam,unitM:.001,depth16le:raster(cam,fn).toString('base64')});
const fixture=extra=>({reference:src(c(0)),witnesses:[src(c(.4))],minPixels:12,...extra});
const approx=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<tol,JSON.stringify({a,b,tol}));
function chunk(t,d){
  const b=Buffer.alloc(d.length+12);
  b.writeUInt32BE(d.length);b.write(t,4,4,'ascii');d.copy(b,8);
  b.writeUInt32BE(crc32(b.subarray(4,-4)),b.length-4);return b;
}
function encode(buf,extra=[],markInvalid=null){
  const hd=Buffer.alloc(13),row=Buffer.alloc(h*(w*8+1));
  hd.writeUInt32BE(w);hd.writeUInt32BE(h,4);hd[8]=16;hd[9]=6;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=y*w+x,z=buf.readUInt16LE(i*2),o=y*(w*8+1)+x*8+1;
    for(let k=0;k<3;k++)row.writeUInt16BE(z,o+k*2);
    row.writeUInt16BE(z&&(!markInvalid||!markInvalid(x,y))?Q:0,o+6);
  }
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',hd),...extra,
    chunk('IDAT',deflateSync(row)),chunk('IEND',Buffer.alloc(0))]).toString('base64');
}
function decode(s){
  const b=Buffer.from(s,'base64'),w=b.readUInt32BE(16),h=b.readUInt32BE(20),bits=b[24],c=b[25]===6?4:3,d=[];
  assert.equal(b.toString('hex',0,8),'89504e470d0a1a0a');
  for(let i=8;i<b.length;){
    const n=b.readUInt32BE(i),t=b.toString('ascii',i+4,i+8),e=i+8+n;
    assert.equal(crc32(b.subarray(i+4,e)),b.readUInt32BE(e));
    if(t==='IDAT')d.push(b.subarray(i+8,e));i=e+4;
  }
  const bytes=bits/8,stride=w*c*bytes+1,rows=inflateSync(Buffer.concat(d));
  assert.equal(rows.length,h*stride);
  return {w,h,c,bits,pixel:(x,y)=>Array.from({length:c},(_,i)=>rows[y*stride+1+x*c+i])};
}

test('discovers and witnesses two vertical planes; every exported triangle preserves its world patch and orientation',()=>{
  const {s,tool}=make(),fit=tool.solve(fixture());
  assert.equal(fit.state,'partial',JSON.stringify(fit));assert.equal(fit.patches.length,2);
  assert.ok(fit.counts.witnessed>180);assert.equal(fit.counts.witness_conflict,0);
  assert.equal(fit.visualConfirmed,null);assert.equal(fit.worldClearance,null);
  const a=tool.point(fit,[[6,8],[17,8],[11,8]]).points;
  assert.equal(a[0].point[1],5);assert.equal(a[1].point[1],8);assert.equal(a[2].status,'unreliable_neighborhood');
  assert.equal(a[0].independentWitnesses,1);assert.equal(a[2].point,null);
  for(const p of fit.patches){
    assert.equal(p.kind,'near_vertical');assert.deepEqual(p.normal,[0,-1,0]);assert.ok(p.triangles>100);
    const pg=tool.patch(fit,p.id,{limit:12}),z=p.center[1];
    assert.equal(pg.total,p.triangles);assert.equal(pg.next,12);
    pg.vertices.forEach(v=>approx(v[1],z));
    const [A,B,C]=pg.triangles[0].map(i=>pg.vertices[i]);
    const dy=(B[2]-A[2])*(C[0]-A[0])-(B[0]-A[0])*(C[2]-A[2]);
    assert.ok(dy<0);
  }
  const mask=decode(s.images[fit.evidenceImage-1].data);
  assert.deepEqual([mask.w,mask.h,mask.bits,mask.c],[w,h,8,3]);
  assert.equal(Buffer.from(mask.pixel(6,8)).toString('hex'),fit.patchColors[Number(a[0].patch.slice(1))-1]);
});

test('nearer depth is instead an occluded observation while deeper depth contradicts the supplied plane',()=>{
  const {tool}=make(),f=fixture({witnesses:[src(c(.4),(cam,x,y)=>x===3&&y===8?3:x===6&&y===8?8:yDepth(cam,x))]});
  const p=tool.solve(f),r=tool.point(p,[[5,8],[8,8],[7,8]]).points;
  assert.deepEqual(r.map(q=>q.status),['occluded_in_witness','witness_conflict','witnessed']);
  assert.equal(r[0].point,null);assert.equal(r[1].point,null);
  assert.ok(p.counts.occluded_in_witness>=1&&p.counts.witness_conflict>=1);
  assert.equal(p.patches.length,2);
});

test('no plane bridges depth edges and a zero-depth band remains absent from every adjacent triangle',()=>{
  const {tool}=make(),missing=(a,x)=>x===5?0:yDepth(a,x),
    p=tool.solve(fixture({reference:src(c(0),missing)}));
  assert.equal(p.counts.invalid_depth,h);
  const bad=tool.point(p,[[5,8],[4,8],[6,8]]).points;
  assert.deepEqual(bad.map(q=>q.status),['invalid_depth','unreliable_neighborhood','unreliable_neighborhood']);
  for(const a of p.patches){
    let off=0;
    while(off!==null){
      const q=tool.patch(p,a.id,{offset:off,limit:24});
      for(const row of q.triangles){
        const xs=row.map(i=>q.vertices[i]).map(([X,Y])=>focal*X/Y+w/2);
        assert.ok(Math.max(...xs)<5.5||Math.min(...xs)>5.5);
      }
      off=q.next;
    }
  }
});

test('genuine displaced compatible data checks samples; copied, absent and same-origin maps never certify',()=>{
  const {tool}=make(),r=src(c(0)),fake={...r,view:c(.4)};
  const a=tool.solve(fixture({witnesses:[fake]}));
  assert.deepEqual(a.issues,['no_independent_displaced_depth_map']);
  const b=tool.solve(fixture({witnesses:[src(c(0),(a,x)=>x<2?0:yDepth(a,x))]}));
  assert.deepEqual(b.issues,['no_independent_displaced_depth_map']);
  const empty=tool.solve(fixture({witnesses:[src(c(.4),()=>0)]}));
  assert.equal(empty.state,'blocked');assert.equal(empty.patches.length,0);
  assert.ok(empty.counts.no_independent_witness>200);
  assert.equal(tool.point(empty,[[8,5]]).points[0].point,null);
});

test('Stereo Plate-compatible RGBA16 depth PNG is accepted; repeated profiles and spoofed receipts fail',()=>{
  let session={};
  const {s,tool}=make({E:{als:{getStore:()=>session}}});
  s.images.push({data:encode(raster(c(0)),[],(x,y)=>x===6&&y===8),mimeType:'image/png'});
  const f=tool.solve(fixture({reference:{view:c(0),unitM:.001,image:1}}));
  assert.equal(f.state,'partial');assert.equal(tool.point(f,[[6,8]]).points[0].status,'invalid_depth');
  const bad=encode(raster(c(0)),[chunk('sRGB',Buffer.from([0]))]);
  assert.throws(()=>tool.solve(fixture({reference:{view:c(0),unitM:.001,png:bad}})),/must not have color profile/);
  assert.throws(()=>tool.point({...f},[[6,8]]),/original depth survey/);
  session={};
  assert.throws(()=>tool.patch(f,'P1'),/this script/);
});

test('bad pose numbers or flipped view cannot be treated as surface evidence',()=>{
  const {tool}=make(),f=fixture();
  f.witnesses[0].view.rotDeg=[0,0,180];
  const a=tool.solve(f);
  assert.equal(a.state,'blocked');assert.equal(a.patches.length,0);
  const bad=fixture();bad.reference.view.intrinsics=[0,focal,11,8];
  assert.throws(()=>tool.solve(bad),/invalid \[fx/);
});

test('public disconnected workflow discovers two real-world-coordinate proxy patches and emits a valid evidence PNG',{timeout:300000},async()=>{
  const token='offline-depth-survey-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+token:join(tmpdir(),token);
  process.env.AUTEUR_DATA=join(tmpdir(),token+'-missing');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try{
    const help=await call('help',{goal:'depthSurvey.solve'});
    assert.match(help.content[0].text,/depthSurvey\.solve/);
    const r=await call('run',{code:'const m=depthSurvey.solve('+JSON.stringify(fixture())+');'
      +' const a=depthSurvey.point(m,[[6,8],[17,8]]).points;const q=depthSurvey.patch(m,a[1].patch,{limit:2});'
      +' return {ready:m.state,checked:m.counts.witnessed,patches:m.patches.length,points:a,mesh:q,clear:m.worldClearance};'});
    const t=r.content.find(v=>v.type==='text').text;
    assert.ok(!r.isError,t);
    assert.equal(r._meta.requests,0);assert.match(t,/0 request\(s\) to the game carrying 0 native call\(s\)/);
    const v=JSON.parse(t.slice(t.indexOf('=> ')+3,t.lastIndexOf('\n(')));
    assert.equal(v.ready,'partial');assert.ok(v.checked>180);assert.equal(v.patches,2);assert.equal(v.clear,null);
    assert.equal(v.points[0].point[1],5);assert.equal(v.points[1].point[1],8);assert.equal(v.mesh.triangles.length,2);
    const pics=r.content.filter(q=>q.type==='image').map(q=>decode(q.data));
    assert.equal(pics.length,1);assert.equal(pics[0].bits,8);assert.equal(pics[0].c,3);
  } finally { close(); }
});
