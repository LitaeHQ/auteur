import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { api } from '../../mcp/lang/modules/dome_turnover.mjs';
import { createFloat32Scanlines } from '../float32-openexr.mjs';

const ffmpeg=spawnSync('ffmpeg',['-version']).status===0,blender=spawnSync('blender',['--version']).status===0;
const FACES={front:[0,1,0],right:[1,0,0],back:[0,-1,0],left:[-1,0,0],up:[0,0,1],down:[0,0,-1]};
const N=152,ang=109,W=384,H=192,rad=Math.PI/180;
const tags=[.64,.33,.30,.60,.15,.06,.3127,.3290];
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0),norm=a=>Math.hypot(...a),unit=a=>a.map(v=>v/norm(a));
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const sha=x=>createHash('sha256').update(x).digest('hex');
const hot=unit([.34,.72,.68]),warm=unit([-.61,.24,-.28]);
function scene(v){
  const [x,y,z]=v,h0=Math.exp(14*(dot(hot,v)-1)),h1=Math.exp(6*(dot(warm,v)-1));
  return [.4+.12*x+.09*y+18*h0+.9*h1,.47+.10*y+.1*z+8*h0+.22*h1,.6+.16*z-.1*x+3*h0+1.6*h1];
}
function orient(yaw,pitch){
  const a=yaw*rad,b=pitch*rad;
  return [Math.sin(a)*Math.cos(b),Math.cos(a)*Math.cos(b),Math.sin(b)];
}
function opticalImage(dir,name,view,facename,alter='none'){
  const [w,h]=view.raster,a=view.forward??orient(view.yawDeg,view.pitchDeg),
    sky=facename==='up'?[0,-1,0]:facename==='down'?[0,1,0]:[0,0,1],
    r=unit(cross(a,sky)),u=cross(r,a),roll=(view.rollDeg??0)*rad,
    right=r.map((v,i)=>Math.cos(roll)*v+Math.sin(roll)*u[i]),up=unit(cross(right,a)),
    focal=w/(2*Math.tan(view.fovDeg*rad/2));
  // Generate source plates independently in perspective camera pixel coordinates, not through the atlas sampler.
  const ex=createFloat32Scanlines(w,h,['R','G','B'],{}, {chromaticities:alter==='foreign-color'?[.68,.32,.27,.68,.15,.05,.3127,.3290]:tags});
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const dx=(x+.5-w/2)/focal,dy=(h/2-y-.5)/focal,ray=unit(a.map((f,i)=>f+dx*right[i]+dy*up[i]));
    const rgb=scene(ray),p=ex.scanlineStart(y)+4*x;
    if(alter==='center'&&(x-w/2)**2+(y-h/2)**2<(.155*w)**2)rgb[0]+=1.7;
    if(alter==='seam')for(let k=0;k<3;k++)rgb[k]+=.7;
    for(let k=0;k<3;k++)ex.data.writeFloatLE(rgb[k],p+ex.offsets['RGB'[k]]);
  }
  writeFileSync(join(dir,name),ex.data);
  return {file:name,sha256:sha(ex.data)};
}
const views=[
  {id:'frontTop',yawDeg:25,pitchDeg:24,rollDeg:9,fovDeg:88,raster:[102,89]},
  {id:'backTop',yawDeg:212,pitchDeg:30,rollDeg:-6,fovDeg:90,raster:[104,89]},
  {id:'leftBelow',yawDeg:308,pitchDeg:-27,rollDeg:-11,fovDeg:94,raster:[111,92]},
  {id:'rightBelow',yawDeg:115,pitchDeg:-29,rollDeg:8,fovDeg:91,raster:[108,92]},
];
function fixture(dir){
  const faces=Object.fromEntries(Object.entries(FACES).map(([k,forward])=>[k,opticalImage(dir,k+'.exr',
    {forward,raster:[N,N],fovDeg:ang},k)]));
  const witnesses=views.map(v=>({id:v.id,view:{yawDeg:v.yawDeg,pitchDeg:v.pitchDeg,rollDeg:v.rollDeg,fovDeg:v.fovDeg,raster:v.raster},
    ...opticalImage(dir,v.id+'.exr',v,null)}));
  return {format:'auteur.dome-turnover/1',title:'Night arrival light probe',color:'linear-rec709',
    faceSize:N,faceFovDeg:ang,outputWidth:W,faces,witnesses};
}
function invoke(dir,s,folder){
  const p=join(dir,folder+'.json'),out=join(dir,folder);writeFileSync(p,JSON.stringify(s));
  const q=spawnSync(process.execPath,['tools/dome-turnover.mjs','--spec',p,'--out',out],{encoding:'utf8',timeout:85000,maxBuffer:4<<20});
  if(q.error)throw q.error;return {q,out};
}
function run(c,a,maxBuffer=10<<20){
  const q=spawnSync(c,a,{encoding:null,maxBuffer,timeout:85000});
  assert.equal(q.status,0,String(q.error??q.stderr));return q.stdout;
}
function ffRead(p){
  return run('ffmpeg',['-hide_banner','-v','error','-nostdin','-f','exr_pipe','-apply_trc','linear',
    '-i',p,'-frames:v','1','-pix_fmt','gbrpf32le','-threads:v','1','-f','rawvideo','pipe:1']);
}
function decode(b,w,h,x,y){
  const at=y*w+x,n=w*h;
  return [2,0,1].map(k=>b.readFloatLE((at+k*n)*4));
}
function report(out){return JSON.parse(readFileSync(join(out,'dome-proof.json'),'utf8'));}
function expectRefused(dir,s,folder,reason){
  const {q,out}=invoke(dir,s,folder);
  assert.equal(q.status,2,q.stderr||q.stdout);
  const a=JSON.parse(q.stdout);assert.equal(a.reason,reason);
  assert.equal(a.output,null);assert.equal(existsSync(out),false);return a;
}
function readHeader(b){
  let p=8,a={};
  while(b[p]){
    let z=b.indexOf(0,p),n=b.toString('ascii',p,z);p=z+1;
    z=b.indexOf(0,p);const t=b.toString('ascii',p,z);p=z+1;
    const c=b.readUInt32LE(p);p+=4;
    a[n]={type:t,data:b.subarray(p,p+c)};p+=c;
  }
  return a;
}
test('real HDR EXR cube turnover proves 12 seams and distinct external perspective views, preserving hot lights in the reopened sphere', {skip:!ffmpeg},t=>{
  const dir=mkdtempSync(join(tmpdir(),'dome-turnover-proof-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const s=fixture(dir),{q,out}=invoke(dir,s,'dome');
  assert.equal(q.status,0,q.stderr||q.stdout);
  const p=join(out,'dome.exr'),bytes=readFileSync(p),f=ffRead(p),a=report(out);
  const header=readHeader(bytes);
  assert.equal(header.envmap.type,'envmap');assert.deepEqual([...header.envmap.data],[0]);
  assert.equal(header.chromaticities.type,'chromaticities');
  assert.ok(tags.every((v,i)=>Math.abs(v-header.chromaticities.data.readFloatLE(i*4))<1e-7));
  assert.deepEqual([a.output.bytes,a.output.sha256,a.output.decodedFloatSHA256],[bytes.length,sha(bytes),sha(f)]);
  assert.match(a.projection.axisTransform,/\[-X,Z,Y\]/,'deliverable uses a proper rotation rather than a mirror');
  assert.deepEqual(a.output.raster,[W,H]);assert.equal(f.length,W*H*12);
  assert.equal(a.overlaps.length,12);assert.ok(a.overlaps.every(s=>s.samples>100&&s.p95Relative<.013));
  assert.equal(a.independentRectilinear.length,4);assert.ok(a.independentRectilinear.every(w=>w.worstRelative<.05));
  assert.ok(Object.values(a.heldOutFaceSupport).every(x=>x.samples>180&&x.lumaRange>=.08));
  assert.equal(a.coverage.total,W*H);assert.ok(a.coverage.overlap>2000);
  assert.ok(Math.abs(a.decodedLightingSummary.steradians-4*Math.PI)<1e-6);
  assert.ok(a.decodedLightingSummary.peakLinear>18,'unclamped HDR spike survives');
  const lighting=a.decodedLightingSummary.relativeDiffuseIntegralRGB;
  assert.ok(lighting.front[0]>2*lighting.back[0]&&lighting.up[0]>2*lighting.down[0]);

  // Compare third-system pixel positions against the manufacturer's published OpenEXR endpoint convention.
  for(const [x,y] of [[0,0],[W-1,0],[0,H-1],[W-1,H-1],[W>>1,H>>1],[95,70],[285,70],[206,33],[0,71],[W-1,71]]){
    const lon=(1-2*x/(W-1))*Math.PI,lat=(.5-y/(H-1))*Math.PI;
    const probe=[-Math.sin(lon)*Math.cos(lat),Math.cos(lon)*Math.cos(lat),Math.sin(lat)];
    const rgb=decode(f,W,H,x,y),want=scene(probe);
    assert.ok(rgb.every((x,i)=>Math.abs(x-want[i])<.045),JSON.stringify({x,y,rgb,want}));
  }
  assert.deepEqual(decode(f,W,H,0,70),decode(f,W,H,W-1,70),'identical rear edge directions');
  assert.deepEqual(decode(f,W,H,0,0),decode(f,W,H,W>>1,0),'pole is a single direction');
  assert.equal(a.absPhysicalLightUnitsVerified,null);assert.equal(a.gameVerified,null);
  assert.equal(invoke(dir,s,'dome').q.status,1);
});

test('a changed face interior passes unchanged edge overlaps but fails the independent reopened view', {skip:!ffmpeg},t=>{
  const dir=mkdtempSync(join(tmpdir(),'dome-turnover-refuse-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const s=fixture(dir),f={forward:FACES.front,raster:[N,N],fovDeg:ang};
  s.faces.front=opticalImage(dir,'center-altered.exr',f,'front','center');
  const failure=expectRefused(dir,s,'no-interior-out','reopened-dome-disagrees-with-independent-rectilinear-witness');
  assert.ok(failure.details.witness.worstRelative>.27);
  s.faces.front=opticalImage(dir,'seam-altered.exr',f,'front','seam');
  const seam=expectRefused(dir,s,'no-seam-out','decoded-face-overlap-disagrees');
  assert.ok(seam.details.seam.faces.includes('front')&&seam.details.seam.samples>100);
  s.faces.front=opticalImage(dir,'foreign-color.exr',f,'front','foreign-color');
  expectRefused(dir,s,'no-wrong-primaries','unsupported-or-contradictory-openexr-header');
  s.faces.front.sha256='f'.repeat(64);
  expectRefused(dir,s,'no-stale-plate','source-digest-mismatch');
});

test('Blender independently opens the actual linear HDR environment EXR without clipping measured floats',
  {skip:!ffmpeg||!blender},t=>{
    const dir=mkdtempSync(join(tmpdir(),'dome-turnover-native-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
    const {q,out}=invoke(dir,fixture(dir),'accepted');
    assert.equal(q.status,0,q.stderr||q.stdout);
    const p=join(out,'dome.exr'),raw=ffRead(p),a=report(out);
    const py='import bpy,sys,json; im=bpy.data.images.load(sys.argv[-1]); w,h=im.size; '+
      'px=im.pixels; ind=[(0,h-1),(w-1,h-1),(w//2,h//2),(93,61)]; '+
      'print("DOMEJSON:"+json.dumps([[w,h],im.is_float,im.colorspace_settings.name,[[x,y,list(px[(y*w+x)*4:(y*w+x)*4+3])] for x,y in ind]]))';
    const b=run('blender',['-b','--factory-startup','-t','1','--python-expr',py,'--',p]).toString(),
      line=b.split('\n').find(x=>x.startsWith('DOMEJSON:'));
    assert.ok(line,b);
    const [size,flt,space,pts]=JSON.parse(line.slice(9));
    assert.deepEqual(size,a.output.raster);assert.equal(flt,true);assert.match(space,/Linear/i);
    for(const [x,y,pixel] of pts){
      const ext=decode(raw,W,H,x,H-1-y);assert.ok(pixel.every((v,i)=>Math.abs(v-ext[i])<.0001),JSON.stringify({x,y,pixel,ext}));
    }
});

test('public disconnected MCP offers a plan without pretending it opened plates',t=>{
  const dir=mkdtempSync(join(tmpdir(),'dome-turnover-mcp-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const code=api[0].example.replace('return domeTurnover.plan','const a=domeTurnover.plan')+
    'return [a.state,a.raster,a.witnesses,a.requiredFaceSeams,a.filesRead,a.verified,a.gameVerified];';
  const bridge="import {call,close} from './tools/mcp-call.mjs';const r=await call('run',{code:process.argv[1]});console.log(JSON.stringify(r));close();";
  const pipe='dome-turnover-disconnected-'+process.pid;
  const q=spawnSync(process.execPath,['--input-type=module','-e',bridge,code],
    {env:{...process.env,AUTEUR_PIPE:process.platform==='win32'?'\\\\.\\pipe\\'+pipe:join(dir,pipe),
      AUTEUR_DATA:join(dir,'missing'),AUTEUR_BENCH:'1'},encoding:'utf8',timeout:25000});
  assert.equal(q.status,0,q.stderr||q.stdout);
  const result=JSON.parse(q.stdout);
  assert.equal(!!result.isError,false,JSON.stringify(result));assert.equal(result._meta.requests,0);
  assert.match(result.content[0].text,/=> \["planned",\[512,256\],\["frontUp","rearUp","leftDown","rightDown"\],12,false,null,null\]/);
});
