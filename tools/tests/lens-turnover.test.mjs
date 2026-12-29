import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,existsSync,rmSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {crc32,deflateSync} from 'node:zlib';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash,randomUUID} from 'node:crypto';
import {install} from '../../mcp/lang/modules/lens_turnover.mjs';
import {decodeSuppliedRGB} from '../../mcp/lang/supplied-raster.mjs';

const tool=install({GtaError:Error}),sha=b=>createHash('sha256').update(b).digest('hex');
const [w,h]=[320,256],opticalCenter=[.52,.47],center=[w*opticalCenter[0],h*opticalCenter[1]],rad=Math.PI/180,
  fov=62,f=h/(2*Math.tan(fov*rad/2)),r=Math.hypot(w,h)/2,K=[-.22,.075];
const known=[[-.78,-.76],[.71,-.79],[-.74,.77],[.76,.72],[-.43,-.15],[.42,.27],[-.2,.36],[.22,-.36],
  [-.83,-.65],[.66,-.81],[-.64,.83],[.84,.63]];
const withheld=[[-.80,-.69],[.76,-.77],[-.73,.79],[.81,.69],[-.34,.24],[.31,-.27]];
const palette=[[237,36,149],[22,213,74],[31,103,236],[238,218,58],[175,65,20],[209,105,234],
  [73,227,221],[225,115,91],[115,173,254],[221,74,46],[133,232,69],[113,49,221]];
const cameras=[
  {id:'near',role:'calibration',pos:[-1.6,.2,.4],rotDeg:[4,0,-12]},
  {id:'turn',role:'calibration',pos:[1.5,-.4,.8],rotDeg:[0,0,13]},
  {id:'offset',role:'withheld',pos:[.13,-1.7,1.3],rotDeg:[-7,0,2]}];
const plus=(a,b)=>a.map((v,j)=>v+b[j]),dif=(a,b)=>a.map((v,j)=>v-b[j]),mul=(a,n)=>a.map(v=>v*n);
function world(cam,xy,y){
  const [a,z]=[cam.rotDeg[0]*rad,cam.rotDeg[2]*rad],s=Math.sin,t=Math.cos,
    right=[t(z),s(z),0],fw=[-s(z)*t(a),t(z)*t(a),s(a)],up=[s(z)*s(a),-t(z)*s(a),t(a)];
  return plus(cam.pos,plus(mul(fw,y),plus(mul(right,(xy[0]-center[0])*y/f),mul(up,(center[1]-xy[1])*y/f))));
}
function lens(xy,k=K){
  const d=dif(xy,center),rho=(Math.hypot(...d)/r)**2;
  return plus(center,mul(d,1+k[0]*rho+k[1]*rho*rho));
}
function chunk(t,b){const x=Buffer.alloc(b.length+12);x.writeUInt32BE(b.length);x.write(t,4,'ascii');b.copy(x,8);
  x.writeUInt32BE(crc32(x.subarray(4,-4)),x.length-4);return x;}
function images(root,variant){
  const gates={fitPx:.55,reservedPx:.68,externalPx:.80,rectifiedPx:1.13,minWitnessRadius:.52,minBaselineM:.3};
  const plates=cameras.map((cam,i)=>{
    const original=cam.role==='calibration'?known:withheld,
      ideals=original.map(([x,y],j)=>plus(center,[x*w/2+(i===1?((j%3)-1)*1.23:0),y*h/2]));
    const marks=ideals.map((q,j)=>({id:'c'+j,role:cam.role==='calibration'&&j<8?'fit':'check',
      world:world(cam,q,7+(j%3)+i*.1),rgb:palette[j]}));
    const pixels=ideals.map(x=>lens(x,variant==='drift'&&i===2?[-.155,.075]:K));
    if(variant==='reserved'&&i===0)pixels[9][0]+=3;
    if(variant==='missing'&&i===2)pixels[0][0]=2000;
    const raw=Buffer.alloc((3*w+1)*h);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const n=pixels.findIndex(p=>(p[0]-x-.5)**2+(p[1]-y-.5)**2<=4.2**2);
      raw.set(n>=0?marks[n].rgb:[21+(x+i*3)%14,18+y%15,48+(x+y)%11],y*(3*w+1)+3*x+1);
    }
    const hdr=Buffer.alloc(13);hdr.writeUInt32BE(w);hdr.writeUInt32BE(h,4);hdr[8]=8;hdr[9]=2;
    const b=Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',hdr),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]),
      file=cam.id+'.png';writeFileSync(join(root,file),b);return {...cam,file,sha256:sha(b),marks};
  });
  const a={format:'auteur.lens-turnover/1',title:'Board from three surveyed positions',transfer:'srgb8',imageSize:[w,h],verticalFovDeg:fov,
    opticalCenter,plates,gates};
  writeFileSync(join(root,'lens.json'),JSON.stringify(a));return a;
}
function make(t){const d=mkdtempSync(join(tmpdir(),'auteur-lens-turnover-test-'));t.after(()=>rmSync(d,{recursive:true,force:true}));return d;}
function cli(path,mode,name){
  const dest=join(path,name),a=spawnSync(process.execPath,['tools/export/export-lens-turnover.mjs','--spec',join(path,'lens.json'),mode,dest],
    {encoding:'utf8',timeout:300000,maxBuffer:40<<20,windowsHide:true});
  if(a.error)throw a.error;return {...a,dest};
}
function pass(x){let q;try{q=JSON.parse(x.stdout);}catch{}assert.equal(x.status,0,x.stderr+JSON.stringify(q?.failures?.slice(0,8)??x.stdout));return q;}
function decodeEXR(b){
  let i=8,header={};
  function ascii(){const p=i;i=b.indexOf(0,i);const v=b.toString('ascii',p,i);i++;return v;}
  while(b[i]){
    const name=ascii(),type=ascii(),n=b.readUInt32LE(i);i+=4;header[name]={type,data:b.subarray(i,i+n)};i+=n;
  }
  i++;
  assert.equal(b.readUInt32LE(0),20000630);assert.equal(header.channels.type,'chlist');
  assert.equal(header.dataWindow.data.readInt32LE(8),w-1);assert.equal(header.dataWindow.data.readInt32LE(12),h-1);
  return (x,y)=>{const a=Number(b.readBigUInt64LE(i+8*y))+8;
    return [b.readFloatLE(a+8*w+4*x),b.readFloatLE(a+4*w+4*x),b.readFloatLE(a+4*x)];};
}
test('real surveyed calibration photos and whole withheld pose recover output marks, float reciprocal maps and exact local custody',{timeout:300000},t=>{
  const d=make(t);images(d,'good');
  const a=cli(d,'--out','turnover'),r=pass(a);
  assert.equal(r.state,'verified-measured-lens-turnover');assert.equal(r.geometry.poseEstimated,false);assert.equal(r.geometry.gameVerified,null);
  assert.deepEqual(r.calibration.calibrationViews,['near','turn']);assert.deepEqual(r.calibration.withheldViews,['offset']);
  assert.ok(r.measurements.flatMap(x=>x.rows).every(m=>m.encodedToIdealErrorPx<=1.13));
  const held=r.measurements.find(r=>r.role==='withheld');assert.equal(held.rows.length,6);assert.ok(held.rows.filter(m=>m.sourceToIdealErrorPx>2).length>=4);
  const out=readFileSync(join(a.dest,'offset-rectified.png')),analysis=decodeSuppliedRGB({png:out.toString('base64')},w,h,{left:6<<20},(q,e)=>assert.ok(q,e));
  assert.equal(sha(analysis.rgb),held.rectifiedRGBSha256);
  const u=decodeEXR(readFileSync(join(a.dest,'undistort.exr'))),v=decodeEXR(readFileSync(join(a.dest,'redistort.exr')));
  const sample=[233,158],q=u(...sample),ideal=sample.map(x=>x+.5),want=lens(ideal);
  assert.ok(Math.hypot(q[0]*w-want[0],(1-q[1])*h-want[1])<.45, JSON.stringify({q,want,model:r.calibration}));
  assert.ok(Math.hypot(q[0]*w-ideal[0],(1-q[1])*h-ideal[1])>1);
  assert.equal(q[2],1);assert.equal(u(0,0)[2],.5);assert.equal(v(0,0)[2],0);
  assert.ok(r.stmap.direct.witnessed>0&&r.stmap.direct.modeledOnly>0&&r.stmap.inverse.invalid>0);
  assert.deepEqual(pass(cli(d,'--verify','turnover')),r);
  const f=join(a.dest,'redistort.exr'),bytes=readFileSync(f);bytes[bytes.length-1]^=1;writeFileSync(f,bytes);
  assert.match(cli(d,'--verify','turnover').stderr,/independent source replay/);
});
test('withheld-only change cannot select another calibration; missing or changed reserved photo blocks all export',{timeout:300000},t=>{
  const d=make(t);images(d,'good');const baseline=pass(cli(d,'--out','a')).calibration;
  for(const [mode,reason] of [['drift','entirely_withheld_view_disagrees'],['reserved','radial_fit_or_reserved_mark_withheld'],['missing','source_marker_missing_or_ambiguous']]){
    images(d,mode);const a=cli(d,'--out',mode);
    assert.equal(a.status,2,mode+' '+a.stderr+a.stdout.slice(0,800));assert.ok(!existsSync(a.dest));
    const r=JSON.parse(a.stdout);assert.equal(r.artifacts,null);
    assert.ok(r.failures.some(z=>z.reason===reason),JSON.stringify(r.failures));
    if(mode==='drift'){
      assert.deepEqual(r.calibration,baseline);
      assert.ok(r.failures.every(z=>z.plate==='offset'));
    }
  }
  const q=images(d,'good');q.plates[2].sha256='a'.repeat(64);writeFileSync(join(d,'lens.json'),JSON.stringify(q));
  const stale=cli(d,'--out','stale');assert.equal(stale.status,1);assert.match(stale.stderr,/pinned actual lens photograph digest differs/);
  assert.ok(!existsSync(stale.dest));
  const exact=images(d,'good'),f=join(d,exact.plates[2].file),original=readFileSync(f),meta=Buffer.alloc(9);
  meta.writeUInt32BE(11809,0);meta.writeUInt32BE(11811,4);meta[8]=1;
  const nonSquare=Buffer.concat([original.subarray(0,33),chunk('pHYs',meta),original.subarray(33)]);
  writeFileSync(f,nonSquare);exact.plates[2].sha256=sha(nonSquare);writeFileSync(join(d,'lens.json'),JSON.stringify(exact));
  const x=cli(d,'--out','anisotropic');assert.equal(x.status,1);assert.match(x.stderr,/equal horizontal and vertical sample density/);
  assert.ok(!existsSync(x.dest));
});
test('inert public lens planning refuses repeated viewpoints and unsafe roles and routes without runtime',{timeout:300000},async t=>{
  const d=make(t),a=images(d,'good'),s=tool.globals.lensTurnover.plan(a);assert.equal(s.filesRead,false);assert.equal(s.verified,null);
  const q=structuredClone(a);q.plates[2].pos=q.plates[0].pos;assert.throws(()=>tool.globals.lensTurnover.plan(q),/independent plate/);
  const z=structuredClone(a);z.plates[2].marks[0].role='fit';assert.throws(()=>tool.globals.lensTurnover.plan(z),/wholly withheld/);
  const n='offline-physical-lens-turnover-'+randomUUID();process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+n:join(tmpdir(),n);
  process.env.AUTEUR_DATA=join(tmpdir(),n+'-missing');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');t.after(()=>close());
  const goal='From our supplied photographs of the surveyed lens plates, I want to rectify the actual pictures and deliver an EXR distortion map, with one measured view held back.';
  const h=await call('help',{goal});assert.equal(h._meta.requests,0);assert.match(h.content[0].text,/^Offline production leads/);assert.match(h.content[0].text,/lensTurnover\.plan/);
  const p=await call('help',{scope:'supplied',goal,sources:['pinned-distorted-lens-plates']});const r=JSON.parse(p.content[0].text);
  assert.equal(p._meta.requests,0);assert.equal(r.stages[0].route.method,'lensTurnover.plan');assert.deepEqual(r.stages[0].route.missing,['surveyed-lens-controls']);
  const c=await call('run',{code:'return lensTurnover.schema();'});assert.match(c.content[0].text,/wholly withheld/);assert.equal(c._meta.requests,0);
});
