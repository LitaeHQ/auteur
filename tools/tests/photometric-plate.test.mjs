import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {crc32,deflateSync,inflateSync} from 'node:zlib';
import {install} from '../../mcp/lang/modules/photometric_plate.mjs';

const make=opts=>{
  const s={images:[]};return {s,tool:install({GtaError:Error,s,...opts}).globals.photometricPlate};
};
const w=12,h=10,Q=65535;
const unit=v=>v.map(x=>x/Math.hypot(...v));
const dot=(a,b)=>a.reduce((n,x,i)=>n+x*b[i],0);
const E=[.025,.035,.02],baseNormal=[0,0,1],lean=unit([.27,-.23,.93]),rise=unit([-.25,.12,.95]);
const color=x=>x<4?[.41,.56,.63]:x<8?[.59,.34,.18]:[.22,.55,.44];
const normal=x=>x<4?baseNormal:x<8?lean:rise;
const fronts=[
  {id:'right',role:'build',direction:[.6,0,.8],power:[.82,.9,.71]},
  {id:'left',role:'build',direction:[-.6,0,.8],power:[.94,.76,.82]},
  {id:'up',role:'build',direction:[0,.6,.8],power:[.71,.82,.88]},
  {id:'down',role:'build',direction:[0,-.6,.8],power:[.72,.92,.78]},
  {id:'check',role:'witness',direction:unit([.28,.32,.88]),power:[.95,.86,.92]},
];
const code=x=>Math.round(Q*Math.max(0,Math.min(1,x)));
function pixels(light,model=(x,y,j)=>normal(x)){
  const b=Buffer.alloc(w*h*8);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const at=(y*w+x)*8;
    for(let i=0;i<3;i++){
      const n=model(x,y,i),L=light?dot(n,light.direction):0;
      b.writeUInt16BE(code(E[i]+(light?Math.max(0,L)*light.power[i]*color(x)[i]:0)),at+2*i);
    }
    b.writeUInt16BE(Q,at+6);
  }
  return b;
}
const file=b=>({rgba16:b.toString('base64')});
const fixture=()=>({width:w,height:h,ambient:file(pixels(null)),frames:fronts.map(l=>({...l,image:file(pixels(l))})),
  controls:[{id:'flat',rect:[0,0,4,8],normal:baseNormal,toleranceDeg:2}]});
const assertVec=(a,b,tol)=>a.forEach((v,i)=>assert.ok(Math.abs(v-b[i])<tol,JSON.stringify({a,b,tol})));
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
function change(f,n,x,y,rgb){
  const b=Buffer.from(f.frames[n].image.rgba16,'base64'),at=(y*w+x)*8;
  rgb.forEach((v,i)=>b.writeUInt16BE(code(v),at+i*2));f.frames[n].image=file(b);
}

test('reconstructs normals and per-channel albedo under nonuniform calibrated lamps; actual data words match',()=>{
  const {s,tool}=make(),fit=tool.solve(fixture());
  assert.equal(fit.state,'solved',JSON.stringify(fit));assert.equal(fit.counts.supported,120);
  assert.equal(fit.controls[0].valid,true);assert.ok(fit.controls[0].worstNormalDeg<.01);
  const a=tool.probe(fit,[[2,2],[5,4],[10,7]]).points;
  const N=img(s,fit.normalImage),A=img(s,fit.albedoImage);
  assert.deepEqual([N.w,N.h,N.bits,N.c],[w,h,16,4]);assert.ok(!A.tags.includes('sRGB'));
  a.forEach(q=>{
    assert.equal(q.status,'supported');
    assertVec(q.normal,normal(q.pixel[0]),.00015);assertVec(q.albedo,color(q.pixel[0]),.00015);
    assert.deepEqual(N.pixel(...q.pixel),[...q.normalCode16,Q]);assert.deepEqual(A.pixel(...q.pixel),[...q.albedoCode16,Q]);
    assert.equal(q.builds,4);assert.equal(q.witnesses,1);
  });
  assert.equal(fit.visualConfirmed,null);assert.equal(fit.executed,false);
});

test('withheld conflict, chromatic disagreement and inadequate lit build samples remain explicit holes',()=>{
  const {s,tool}=make(),f=fixture();
  const model=(x,y,i)=>x===6&&y===4&&i===0?unit([-.54,.26,.81]):normal(x);
  f.frames=fronts.map(l=>({...l,image:file(pixels(l,model))}));
  change(f,4,9,4,[.85,.85,.85]); // independently illuminated frame contradicts its fit
  change(f,0,10,4,E); // not enough positively lit independent builds
  const p=tool.solve(f);
  assert.equal(p.state,'partial');assert.equal(p.counts.mixed_normals,1);
  assert.equal(p.counts.witness_conflict,1);assert.equal(p.counts.weak_build,1);
  const q=tool.probe(p,[[6,4],[9,4],[10,4]]).points;
  assert.deepEqual(q.map(a=>a.status),['mixed_normals','witness_conflict','weak_build']);
  for(const a of q){
    assert.equal(a.normal,null);assert.deepEqual(img(s,p.albedoImage).pixel(...a.pixel),[0,0,0,0]);
    assert.equal(Buffer.from(img(s,p.evidenceImage).pixel(...a.pixel)).toString('hex'),p.legend[a.status]);
  }
});

test('bad control geometry blocks both data maps without discarding the diagnostic',()=>{
  const {s,tool}=make(),f=fixture();
  f.controls[0].normal=lean;
  const a=tool.solve(f);
  assert.equal(a.state,'blocked');assert.deepEqual(a.issues,['known_normal_controls_failed']);
  assert.equal(a.counts.supported,120);assert.equal(a.normalImage,null);assert.equal(a.albedoImage,null);
  assert.ok(img(s,a.evidenceImage).pixel(1,1).length);
  assert.throws(()=>tool.probe(a,[[1,1]]),/original solved/);
});

test('ill-conditioned lights and ambient alpha holes are not interpreted as smooth surface normals',()=>{
  const {tool}=make(),f=fixture(),xs=[-.65,-.4,.4,.65];
  f.frames=fronts.map((a,i)=>{
    const b={...a,direction:i<4?[xs[i],0,Math.sqrt(1-xs[i]**2)]:[0,.8,.6]};return {...b,image:file(pixels(b))};
  });
  const a=tool.solve(f);
  assert.equal(a.state,'blocked');assert.equal(a.counts.ill_conditioned,120);
  const amb=fixture(),b=pixels(null);b.writeUInt16BE(0,(6*w+9)*8+6);amb.ambient=file(b);
  const q=tool.solve(amb);
  assert.equal(q.state,'partial');assert.equal(q.counts.ambient_unavailable,1);
  assert.equal(tool.probe(q,[[9,6]]).points[0].status,'ambient_unavailable');
});

test('accepts same-script linear16 PNG data, refuses reused or falsely labeled images and stale receipts',()=>{
  let session={};
  const {s,tool}=make({E:{als:{getStore:()=>session}}}),f=fixture();
  s.images.push({data:encode(pixels(null)),mimeType:'image/png'});
  f.ambient={image:1};
  const p=tool.solve(f);
  assert.equal(p.state,'solved');
  assert.throws(()=>tool.probe({...p},[[6,2]]),/original solved/);
  session={};
  assert.throws(()=>tool.probe(p,[[6,2]]),/this script/);
  const d=fixture();d.frames[4].image={png:encode(pixels(fronts[0]))};
  assert.deepEqual(tool.solve(d).issues,['repeated_decoded_plate']);
  const e=fixture();e.ambient={png:encode(pixels(null),[chunk('sRGB',Buffer.from([0]))])};
  assert.throws(()=>tool.solve(e),/without color-profile/);
});

test('absolute probes, alpha validity and attachment limits respect a supplied crop',()=>{
  const {s,tool}=make(),f=fixture();f.crop=[5,2,11,8];
  const p=tool.solve(f),q=tool.probe(p,[[5,2]]).points[0];
  assert.equal(p.counts.supported,36);
  assert.deepEqual(img(s,p.normalImage).pixel(0,0),[...q.normalCode16,Q]);
  assert.throws(()=>tool.probe(p,[[3,2]]),/outside exported crop/);
  s.images.push(...Array(7).fill({data:'small',mimeType:'image/jpeg'}));
  const b=tool.solve(f);assert.deepEqual(b.issues,['attachment_budget']);assert.equal(s.images.length,10);
});

test('public disconnected workflow emits verified normal, albedo and support PNGs without game calls',{timeout:300000},async()=>{
  const token='offline-photometric-plate-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+token:join(tmpdir(),token);
  process.env.AUTEUR_DATA=join(tmpdir(),token+'-missing');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try{
    const help=await call('help',{goal:'photometricPlate.solve'});
    assert.match(help.content[0].text,/photometricPlate\.solve/);
    const r=await call('run',{code:'const m=photometricPlate.solve('+JSON.stringify(fixture())+');'
      +' const a=photometricPlate.probe(m,[[6,4]]).points[0];'
      +' return {ready:m.state,checked:m.counts.supported,probe:a,visual:m.visualConfirmed};'});
    const t=r.content.find(v=>v.type==='text').text;
    assert.ok(!r.isError,t);
    assert.equal(r._meta.requests,0);assert.match(t,/0 request\(s\) to the game carrying 0 native call\(s\)/);
    const v=JSON.parse(t.slice(t.indexOf('=> ')+3,t.lastIndexOf('\n(')));
    assert.equal(v.ready,'solved');assert.equal(v.checked,120);assert.equal(v.visual,null);
    // The public engine formats display floats to three decimals; verify the exact exported codes.
    assertVec(unit(v.probe.normalCode16.map(q=>2*q/Q-1)),lean,.00015);
    assertVec(v.probe.albedoCode16.map(q=>q/Q),color(6),.00015);
    const pics=r.content.filter(q=>q.type==='image').map(q=>decode(q.data));
    assert.equal(pics.length,3);assert.equal(pics[0].bits,16);assert.equal(pics[1].bits,16);
    assert.deepEqual(pics[0].pixel(6,4),[...v.probe.normalCode16,Q]);
  } finally { close(); }
});
