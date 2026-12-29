import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {crc32,deflateSync,inflateSync} from 'node:zlib';
import {install} from '../../mcp/lang/modules/relief_sheet.mjs';

const make=opts=>{
  const s={images:[]};return {s,tool:install({GtaError:Error,s,...opts}).globals.reliefSheet};
};
const w=12,h=10,Q=65535,step=.5;
const X=(x)=>x*step,Y=(y)=>(h-1-y)*step;
const height=(x,y)=>1+.21*X(x)-.11*Y(y)+.025*X(x)**2+.022*Y(y)**2+.017*X(x)*Y(y);
const slopes=(x,y)=>[.21+.05*X(x)+.017*Y(y),-.11+.044*Y(y)+.017*X(x)];
function raster(fn=slopes,mask=()=>false){
  const b=Buffer.alloc(w*h*8);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    if(mask(x,y))continue;
    const [a,d]=fn(x,y),n=[-a,-d,1],l=Math.hypot(...n),at=(y*w+x)*8;
    for(let i=0;i<3;i++)b.writeUInt16BE(Math.round(Q*(n[i]/l+1)/2),at+2*i);
    b.writeUInt16BE(Q,at+6);
  }
  return b;
}
const file=b=>({size:[w,h],rgba16:b.toString('base64')});
const pin=(id,role,x,y,heightM=height(x,y))=>({id,role,pixel:[x,y],heightM});
const fixture=extra=>({normal:file(raster()),originXY:[10,20],stepM:step,heightOriginM:0,heightSpanM:8,
  pins:[pin('ref','datum',0,9),pin('unused','witness',10,0)],...extra});
const approx=(a,b,tol)=>assert.ok(Math.abs(a-b)<tol,JSON.stringify({a,b,tol}));

function chunk(t,d){
  const b=Buffer.alloc(d.length+12);
  b.writeUInt32BE(d.length);b.write(t,4,4,'ascii');d.copy(b,8);
  b.writeUInt32BE(crc32(b.subarray(4,-4)),b.length-4);return b;
}
function encode(buf,extra=[]){
  const hd=Buffer.alloc(13),row=Buffer.alloc(h*(w*8+1));
  hd.writeUInt32BE(w);hd.writeUInt32BE(h,4);hd[8]=16;hd[9]=6;
  for(let y=0;y<h;y++){
    row[y*(w*8+1)]=2;
    for(let i=0;i<w*8;i++)row[y*(w*8+1)+i+1]=buf[y*w*8+i]-(y?buf[(y-1)*w*8+i]:0);
  }
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',hd),...extra,
    chunk('IDAT',deflateSync(row)),chunk('IEND',Buffer.alloc(0))]).toString('base64');
}
function decode(s){
  const b=Buffer.from(s,'base64'),w=b.readUInt32BE(16),h=b.readUInt32BE(20),bits=b[24],c=b[25]===6?4:3,d=[],tags=[];
  assert.equal(b.toString('hex',0,8),'89504e470d0a1a0a');
  for(let i=8;i<b.length;){
    const n=b.readUInt32BE(i),t=b.toString('ascii',i+4,i+8),e=i+8+n;
    assert.equal(crc32(b.subarray(i+4,e)),b.readUInt32BE(e));
    if(t==='IDAT')d.push(b.subarray(i+8,e));
    tags.push(t);i=e+4;
  }
  const bytes=bits/8,stride=w*c*bytes+1,rows=inflateSync(Buffer.concat(d));
  assert.equal(rows.length,h*stride);
  return {w,h,c,bits,tags,pixel:(x,y)=>Array.from({length:c},(_,i)=>{
    const at=y*stride+1+(x*c+i)*bytes;
    return bits===16?rows.readUInt16BE(at):rows[at];
  })};
}
const img=(s,i)=>decode(s.images[i-1].data);

test('integrates an analytic quadratic sheet with real 16-bit output and exact outward coordinate orientation',()=>{
  const {s,tool}=make(),fit=tool.solve(fixture());
  assert.equal(fit.state,'solved',JSON.stringify(fit));assert.equal(fit.counts.supported,120);
  assert.equal(fit.components[0].state,'supported');
  assert.ok(fit.components[0].maxWitnessErrorM<.0002);
  assert.equal(fit.visualConfirmed,null);assert.equal(fit.executed,false);
  const a=tool.probe(fit,[[0,9],[9,0],[4,2]]).points,output=img(s,fit.heightImage);
  assert.deepEqual([output.w,output.h,output.bits,output.c],[w,h,16,4]);assert.ok(!output.tags.includes('sRGB'));
  a.forEach(q=>{
    const [x,y]=q.pixel;
    assert.deepEqual(q.worldXY,[10+X(x),20+Y(y)]);approx(q.heightM,height(x,y),.00024);
    assert.deepEqual(output.pixel(x,y),[q.code16,q.code16,q.code16,Q]);
  });
});

test('supplied mask splits the sheet; one component cannot borrow another component’s height witness',()=>{
  const {s,tool}=make(),f=fixture({normal:file(raster(slopes,x=>x===5)),
    pins:[pin('left0','datum',0,9),pin('left1','witness',4,0),pin('right0','datum',6,9)]});
  const fit=tool.solve(f);
  assert.equal(fit.state,'partial');assert.equal(fit.counts.supported,50);assert.equal(fit.counts.masked,10);
  assert.equal(fit.counts.weak_height_witness,60);
  const p=tool.probe(fit,[[4,2],[5,4],[8,3]]).points;
  assert.equal(p[0].status,'supported');assert.equal(p[1].heightM,null);assert.equal(p[2].status,'weak_height_witness');
  assert.deepEqual(img(s,fit.heightImage).pixel(5,4),[0,0,0,0]);assert.deepEqual(img(s,fit.heightImage).pixel(8,3),[0,0,0,0]);
  const terrain=tool.terrain(fit,{sourceRect:[0,0,7,10]});
  assert.equal(terrain.state,'drafted');
  assert.equal(terrain.missing,20);assert.equal(terrain.supportedTriangles,72);
  assert.deepEqual(terrain.terrain.origin,[10,20]);assert.equal(terrain.terrain.stepM,.5);
  assert.equal(terrain.terrain.heights[0][5],null);
  approx(terrain.terrain.heights[9][4],height(4,0),.0002);
});

test('nonintegrable slope cells and withheld height disagreement are distinguished from exported height range',()=>{
  const {tool}=make();
  const bad=tool.solve(fixture({normal:file(raster((x,y)=>y>4?[.75,0]:[-.75,0]))}));
  assert.equal(bad.state,'blocked');assert.equal(bad.counts.edge_conflict,120);assert.ok(bad.components[0].maxEdgeErrorM>.1);
  const wrong=tool.solve(fixture({pins:[pin('p','datum',0,9),pin('q','witness',10,0,height(10,0)+.2)]}));
  assert.equal(wrong.counts.witness_conflict,120);
  assert.ok(wrong.components[0].maxEdgeErrorM<.0002);
  const clip=tool.solve(fixture({heightSpanM:1.9}));
  assert.equal(clip.counts.height_range,120);assert.equal(clip.heightImage,null);
});

test('bad normals, no absolute datum, weak topology, too-close witnesses and unavailable pins are disjoint cases',()=>{
  const {tool}=make();
  const no=tool.solve(fixture({normal:file(raster(slopes,x=>x===5)),
    pins:[pin('placed','datum',0,9),pin('masked','witness',5,0),pin('other','witness',10,0)]}));
  assert.deepEqual(no.unavailablePins,['masked']);assert.equal(no.counts.no_datum,60);
  const close=tool.solve(fixture({pins:[pin('fixed','datum',0,9),pin('near','witness',1,9)],minWitnessPixels:2}));
  assert.equal(close.counts.weak_height_witness,120);
  const line=tool.solve(fixture({normal:file(raster(slopes,(x,y)=>y!==9)),
    pins:[pin('a','datum',0,9),pin('b','witness',10,9)]}));
  assert.equal(line.counts.weak_topology,12);
  const q=raster();q.writeUInt16BE(0,0);q.writeUInt16BE(0,2);q.writeUInt16BE(0,4);
  assert.equal(tool.solve(fixture({normal:file(q)})).counts.invalid_normal,1);
});

test('same-script map input retains alpha, refuses non-data profiles and prevents forged or stale receipts',()=>{
  let session={};
  const {s,tool}=make({E:{als:{getStore:()=>session}}});
  s.images.push({data:encode(raster()),mimeType:'image/png'});
  const a=tool.solve(fixture({normal:{size:[w,h],image:1}}));
  assert.equal(a.state,'solved');
  assert.throws(()=>tool.probe({...a},[[1,1]]),/original relief sheet/);
  assert.throws(()=>tool.terrain(a,{sourceRect:[0,0,1,1]}),/2–17 vertices/);
  const f=fixture({normal:{size:[w,h],png:encode(raster(),[chunk('sRGB',Buffer.from([0]))])}});
  assert.throws(()=>tool.solve(f),/must not have color profile/);
  session={};
  assert.throws(()=>tool.probe(a,[[1,1]]),/this script/);
});

test('physical XY spacing can be anisotropic without falsely offering an ordinary groundFit grid',()=>{
  const {tool}=make(),stepM=[.4,.62],X=x=>stepM[0]*x,Y=y=>stepM[1]*(h-1-y);
  const f=(x,y)=>.5+.2*X(x)+.1*Y(y);
  const a=tool.solve(fixture({normal:file(raster(()=>[.2,.1])),stepM,
    pins:[pin('baseline','datum',0,9,f(0,9)),pin('check','witness',11,0,f(11,0))]}));
  assert.equal(a.state,'solved');
  const q=tool.probe(a,[[7,4]]).points[0];
  assert.deepEqual(q.worldXY,[12.8,23.1]);approx(q.heightM,f(7,4),.00021);
  assert.throws(()=>tool.terrain(a,{sourceRect:[0,0,6,6]}),/exact square/);
});

test('public disconnected workflow emits terrain and two valid data/evidence PNGs with zero game traffic',{timeout:300000},async()=>{
  const token='offline-relief-sheet-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+token:join(tmpdir(),token);
  process.env.AUTEUR_DATA=join(tmpdir(),token+'-missing');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try{
    const help=await call('help',{goal:'reliefSheet.solve'});
    assert.match(help.content[0].text,/reliefSheet\.solve/);
    const r=await call('run',{code:'const m=reliefSheet.solve('+JSON.stringify(fixture())+');'
      +' const a=reliefSheet.probe(m,[[7,4]]).points[0]; const t=reliefSheet.terrain(m,{sourceRect:[0,2,5,9]});'
      +' const g=groundFit.plan({terrain:t.terrain,anchor:"deck",'
      +' layout:{anchors:{deck:{pos:[0,0,0]}},assets:{base:{model:"platform_example",source:"model",box:{min:[-.15,-.15,0],max:[.15,.15,.15]}}},'
      +' props:{platform:{asset:"base",anchor:"deck",offset:[0,0,0]}}},'
      +' worldKeepOut:{},candidates:[{xy:[11,21.5],yawDeg:0}],feet:{front:{of:"platform",min:[-.07,-.07],max:[.07,.07]}}});'
      +' return {ready:m.state,checked:m.counts.supported,probe:a,terrain:t.state,faces:t.supportedTriangles,ground:g.state,visual:m.visualConfirmed};'});
    const t=r.content.find(v=>v.type==='text').text;
    assert.ok(!r.isError,t);
    assert.equal(r._meta.requests,0);assert.match(t,/0 request\(s\) to the game carrying 0 native call\(s\)/);
    const v=JSON.parse(t.slice(t.indexOf('=> ')+3,t.lastIndexOf('\n(')));
    assert.equal(v.ready,'solved');assert.equal(v.checked,120);assert.equal(v.visual,null);
    assert.equal(v.terrain,'drafted');assert.equal(v.faces,48);assert.equal(v.ground,'planned');
    approx(v.probe.code16*8/Q,height(7,4),.00024);
    const pics=r.content.filter(q=>q.type==='image').map(q=>decode(q.data));
    assert.equal(pics.length,2);assert.equal(pics[0].bits,16);
    assert.deepEqual(pics[0].pixel(7,4),[v.probe.code16,v.probe.code16,v.probe.code16,Q]);
  } finally { close(); }
});
