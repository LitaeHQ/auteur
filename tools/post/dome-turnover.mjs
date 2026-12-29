#!/usr/bin/env node
// Assemble actual co-centered overscan EXRs; test source overlaps and withheld pixels before delivery.
import { readFileSync,writeFileSync,mkdirSync,mkdtempSync,statSync,rmSync,realpathSync,existsSync } from 'node:fs';
import { join,resolve,dirname,relative,isAbsolute,sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { install as makeDome,domeFaces } from '../../mcp/lang/modules/dome_turnover.mjs';
import { createFloat32Scanlines } from './float32-openexr.mjs';
import { decodeReviewJSON,sha } from './read-review-bag.mjs';

const need=(x,msg)=>{if(!x)throw new Error('Dome Turnover: '+msg);};
class Rejection extends Error{constructor(reason,details){super(reason);this.details=details;}}
const gate=(ok,reason,details)=>{if(!ok)throw new Rejection(reason,details);};
const rad=Math.PI/180,clamp=(x,l,h)=>Math.max(l,Math.min(h,x)),R=x=>+x.toFixed(7)||0;
const C709=[.64,.33,.30,.60,.15,.06,.3127,.3290];
const sourceLimit=20*1024*1024;
const input=['-protocol_whitelist','file,pipe','-f','exr_pipe'];
// Each triple is [optical forward, raster right, raster up]. World +Y is front.
const basis={
  front:[[0,1,0],[1,0,0],[0,0,1]],right:[[1,0,0],[0,-1,0],[0,0,1]],
  back:[[0,-1,0],[-1,0,0],[0,0,1]],left:[[-1,0,0],[0,1,0],[0,0,1]],
  up:[[0,0,1],[1,0,0],[0,-1,0]],down:[[0,0,-1],[1,0,0],[0,1,0]],
};
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const names=domeFaces.map(n=>basis[n]);
const pair=(a,b)=>a*6+b;
function fileBytes(p,max,label){
  const s=statSync(p);need(s.isFile()&&s.size>=1&&s.size<=max,label+' file is missing, empty, or too large');return readFileSync(p);
}
function command(which,args,label,maxBuffer=2<<20){
  const r=spawnSync(which,args,{timeout:300000,maxBuffer,windowsHide:true});
  need(!r.error&&r.status===0,label+' failed: '+String(r.error??r.stderr??'').trim().slice(0,600));return r.stdout;
}
function header(b,dims,role,output=false){
  const ok=(x,detail)=>gate(x,'unsupported-or-contradictory-openexr-header',{role,detail});
  ok(b.length>=65&&b.readUInt32LE(0)===20000630&&[2,0x402].includes(b.readUInt32LE(4)),'need ordinary single-part scanline OpenEXR v2');
  let at=8;
  const attrs=new Map(),length=Math.min(b.length,65536),[w,h]=dims;
  function z(){
    const end=b.indexOf(0,at);
    ok(end>=at&&end<length&&end-at<=255,'attribute name/type length');
    const s=b.toString('ascii',at,end);at=end+1;return s;
  }
  while(at<length&&b[at]!==0){
    const name=z(),type=z();
    ok(at+4<=length,'short attribute length');
    const n=b.readUInt32LE(at);at+=4;
    ok(n<=length-at&&!attrs.has(name),'invalid attribute data or duplicate');
    attrs.set(name,{type,a:b.subarray(at,at+n)});at+=n;
  }
  ok(at<length,'missing header terminator');
  for(const name of ['dataWindow','displayWindow']){
    const t=attrs.get(name);
    ok(t?.type==='box2i'&&t.a.length===16&&[0,0,w-1,h-1].every((v,i)=>t.a.readInt32LE(i*4)===v),
      'unexpected or displaced '+name);
  }
  const pa=attrs.get('pixelAspectRatio');
  ok(pa?.type==='float'&&pa.a.length===4&&pa.a.readFloatLE()===1,'need square pixels');
  const colored=attrs.get('chromaticities');
  if(colored){
    ok(colored.type==='chromaticities'&&colored.a.length===32&&C709.every((s,i)=>Math.abs(s-colored.a.readFloatLE(i*4))<=.001),
      'source primaries/white point disagree with declared linear Rec.709');
  }
  const env=attrs.get('envmap');
  ok(output?env?.type==='envmap'&&env.a.length===1&&env.a[0]===0&&!!colored:!env,
    output?'export requires typed color and latitude-longitude metadata':'inputs are flat rectilinear pictures, not previously tagged environment maps');
  const a=attrs.get('channels')?.a,chs=new Map();
  ok(attrs.get('channels')?.type==='chlist'&&a?.length>=55&&a.length<=85,'need only full-resolution RGB');
  let base=0;
  while(base<a.length&&a[base]!==0){
    const end=a.indexOf(0,base);
    ok(end===base+1&&end+17<=a.length,'only single-letter full-resolution RGB channels allowed');
    const n=String.fromCharCode(a[base]),data=end+1,kind=a.readInt32LE(data);
    ok(['R','G','B'].includes(n)&&!chs.has(n)&&[1,2].includes(kind)&&a.readInt32LE(data+8)===1&&a.readInt32LE(data+12)===1,
      'need declared full-resolution HALF/FLOAT RGB without alpha, YRYBY or extra channels');
    chs.set(n,kind);base=end+17;
  }
  ok(chs.size===3&&base===a.length-1&&a[base]===0&&(!output||[...chs.values()].every(v=>v===2)),'incomplete channel declaration');
  return !!colored;
}
function floatDecode(p,dims,role){
  const [w,h]=dims,size=w*h;
  // The EXR decoder already returns linear float. Older FFmpeg also accepted -apply_trc linear / -gamma 1 (identity
  // either way); FFmpeg 9 removed both options and refuses the command, so they are left out.
  const b=command('ffmpeg',['-hide_banner','-v','error','-nostdin',...input,'-i',p,
    '-map','0:v:0','-frames:v','1','-pix_fmt','gbrpf32le','-threads:v','1','-f','rawvideo','pipe:1'],'linear RGB decode for '+role,12*size+1048576);
  gate(b.length===size*12,'decoded-rgb-raster-mismatch',{role,expectedBytes:size*12,actualBytes:b.length});
  const rgb=[new Float32Array(size),new Float32Array(size),new Float32Array(size)];
  let peak=0;
  for(let i=0;i<size;i++)for(let j=0;j<3;j++){
    const v=b.readFloatLE((i+size*[2,0,1][j])*4);
    if(!(v>=0&&v<=65504))throw new Rejection('radiance-nonfinite-negative-or-outside-supported-hdr-range',{role,pixel:i,channel:'RGB'[j]});
    rgb[j][i]=v;peak=Math.max(peak,v);
  }
  return {rgb,peak,bytes:b,dimensions:dims};
}
function loadPlate(dir,name,spec,dims,load){
  const b=load(spec.file,sourceLimit);
  gate(Buffer.isBuffer(b)&&b.length>0&&b.length<=sourceLimit&&sha(b)===spec.sha256,'source-digest-mismatch',{role:name,file:spec.file});
  const tagged=header(b,dims,name),p=join(dir,name+'.exr');
  writeFileSync(p,b,{flag:'wx',mode:0o600});
  const a=floatDecode(p,dims,name);
  return {...a,identity:{...spec,bytes:b.length,linearRec709Tag:tagged,peakLinear:R(a.peak)}};
}
function sample(im,x,y){
  const [w,h]=im.dimensions;
  const a=Math.floor(x),b=Math.floor(y),xi=Math.min(a+1,w-1),yi=Math.min(b+1,h-1),p=x-a,q=y-b;
  return im.rgb.map(s=>(1-q)*((1-p)*s[b*w+a]+p*s[b*w+xi])+q*((1-p)*s[yi*w+a]+p*s[yi*w+xi]));
}
function dirAt(x,y,w,h){
  if(y===0||y===h-1)return [0,0,y===0?1:-1];
  const lon=Math.PI*(1-2*x/(w-1)),lat=Math.PI*(.5-y/(h-1)),c=Math.cos(lat);
  if(x===0||x===w-1)return [0,-c,Math.sin(lat)];
  return [-Math.sin(lon)*c,Math.cos(lon)*c,Math.sin(lat)];
}
function readAtlas(im,d){
  const [w,h]=im.dimensions;
  return sample(im,clamp((.5-Math.atan2(-d[0],d[1])/(2*Math.PI))*(w-1),0,w-1),
    clamp((.5-Math.asin(clamp(d[2],-1,1))/Math.PI)*(h-1),0,h-1));
}
function facePoints(d,F,n){
  const ref=[],A=n-1;
  for(let k=0;k<6;k++){
    const [f,r,u]=names[k],z=dot(f,d);
    if(z<=0)continue;
    const x=(.5+.5*dot(r,d)/(z*F))*n-.5,y=(.5-.5*dot(u,d)/(z*F))*n-.5,
      inside=Math.min(x,y,A-x,A-y);
    if(inside>=0)ref.push({i:k,x,y,inside,z});
  }
  return ref;
}
function error(a,b){
  return Math.max(...a.map((v,i)=>Math.abs(v-b[i])/Math.max(.15,v,b[i])));
}
function stat(){
  return {n:0,list:[],worst:0,at:null};
}
function collect(m,a,b,point){
  const e=error(a,b);
  m.n++;m.list.push(e);
  if(e>m.worst){m.worst=e;m.at=point;}
}
function reportStat(o){
  o.list.sort((a,b)=>a-b);
  return {samples:o.n,p95Relative:R(o.list[Math.max(0,Math.ceil(o.n*.95)-1)]??0),worstRelative:R(o.worst),worstAt:o.at};
}
function atlas(cfg,faces){
  const [w,h]=cfg.raster,limit=cfg.gate,F=Math.tan(cfg.faceFovDeg*rad/2);
  const links=new Map();
  for(let i=0;i<6;i++)for(let j=i+1;j<6;j++)if(dot(names[i][0],names[j][0])===0)links.set(pair(i,j),[i,j,stat()]);
  const {data,scanlineStart,offsets}=createFloat32Scanlines(w,h,['R','G','B'],{
    comments:'Scene-linear Rec.709. +Y world goes to +Z OpenEXR; +Z world goes to +Y OpenEXR; +X world points along -X OpenEXR (proper rotation).',
  },{chromaticities:C709,envmap:'latlong'});
  const expected=Buffer.alloc(w*h*12),stride=Math.max(1,Math.ceil(w/480));
  let singles=0,multiples=0;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const d=dirAt(x,y,w,h),owner=facePoints(d,F,cfg.faceSize);
    if(!owner.length)throw new Rejection('a-true-sphere-ray-is-outside-source-support',{atlasPixel:[x,y]});
    if(owner.length>1)multiples++;else singles++;
    const vals=owner.map(o=>sample(faces[o.i],o.x,o.y));
    if((x%stride===0||x===w-1)&&(y%stride===0||y===h-1)){
      for(let j=0;j<owner.length;j++)for(let k=j+1;k<owner.length;k++){
        if(Math.min(owner[j].inside,owner[k].inside)<1.5)continue;
        const rec=links.get(pair(owner[j].i,owner[k].i));
        collect(rec[2],vals[j],vals[k],[x,y]);
      }
    }
    const rgb=[0,0,0];
    let norm=0;
    for(const [j,o] of owner.entries()){
      // Smoothly feather from each measured texel support boundary, not a crop-fill mask.
      const feather=clamp(o.inside/(cfg.faceSize*.13),0,1),p=feather*feather*(3-2*feather)*o.z*o.z;
      norm+=p;
      for(let c=0;c<3;c++)rgb[c]+=p*vals[j][c];
    }
    if(!norm)throw new Rejection('no-usable-feather-support',{atlasPixel:[x,y]});
    const line=scanlineStart(y)+4*x;
    for(let c=0;c<3;c++){
      const v=rgb[c]/norm;
      data.writeFloatLE(v,line+offsets['RGB'[c]]);
      expected.writeFloatLE(v,4*(y*w+x+[2,0,1][c]*w*h));
    }
  }
  const seams=[...links.values()].map(([a,b,stats])=>{
    const v={faces:[domeFaces[a],domeFaces[b]],...reportStat(stats)};
    gate(v.samples>=28,'insufficient-independent-seam-samples',{seam:v});
    gate(v.p95Relative<=limit.seamP95&&v.worstRelative<=limit.seamWorst,'decoded-face-overlap-disagrees',{seam:v,limits:limit});
    return v;
  });
  return {data,expected,seams,coverage:{oneFace:singles,overlap:multiples,total:w*h}};
}
function witnessRay(v,x,y){
  const [w,h]=v.raster, yaw=v.yawDeg*rad,pitch=v.pitchDeg*rad,roll=v.rollDeg*rad,F=Math.tan(v.fovDeg*rad/2);
  const fy=Math.cos(pitch),s=Math.sin(pitch),cu=Math.cos(yaw),su=Math.sin(yaw);
  const rx=((x+.5)/w*2-1)*F,uy=(1-(y+.5)/h*2)*F*h/w,
    a=rx*Math.cos(roll)-uy*Math.sin(roll),b=rx*Math.sin(roll)+uy*Math.cos(roll);
  const len=Math.hypot(1,a,b);
  return [(su*fy+a*cu-b*s*su)/len,(cu*fy-a*su-b*s*cu)/len,(s+b*fy)/len];
}
function most(d){
  let j=0;
  for(let i=1;i<6;i++)if(dot(names[i][0],d)>dot(names[j][0],d))j=i;
  return j;
}
function witnesses(cfg,reopened,observed){
  const aggregate=names.map(()=>({n:0,min:Infinity,max:-Infinity}));
  const reports=cfg.witnesses.map((w,i)=>{
    const meter=stat(),counts=Array(6).fill(0),[W,H]=w.view.raster,actual=observed[i];
    for(let y=0;y<H;y++)for(let x=0;x<W;x++){
      const at=y*W+x,d=witnessRay(w.view,x,y),k=most(d),p=actual.rgb.map(c=>c[at]),q=readAtlas(reopened,d),
        z=aggregate[k],l=.2126*p[0]+.7152*p[1]+.0722*p[2];
      z.n++;z.min=Math.min(z.min,l);z.max=Math.max(z.max,l);counts[k]++;
      collect(meter,p,q,[x,y]);
    }
    const m={id:w.id,view:w.view,faceSamples:Object.fromEntries(domeFaces.map((n,k)=>[n,counts[k]])),...reportStat(meter)};
    gate(counts.filter(n=>n>=44).length>=2,'independent-view-does-not-span-two-faces',{witness:m});
    gate(m.p95Relative<=cfg.gate.witnessP95&&m.worstRelative<=cfg.gate.witnessWorst,'reopened-dome-disagrees-with-independent-rectilinear-witness',
      {witness:m,limits:cfg.gate});
    return m;
  });
  const heldOutFaceSupport=Object.fromEntries(domeFaces.map((n,i)=>{
    const a=aggregate[i],d={samples:a.n,lumaRange:a.n?R(a.max-a.min):0};
    gate(d.samples>=180&&d.lumaRange>=.08,'independent-plates-do-not-witness-all-face-interiors-with-variation',{face:n,support:d});
    return [n,d];
  }));
  return {reports,heldOutFaceSupport};
}
function lightReadback(im){
  const [w,h]=im.dimensions,c=[0,0,0],E=names.map(()=>[0,0,0]),angles=Math.PI/(h-1),lon=2*Math.PI/(w-1);
  let measure=0;
  for(let y=0;y<h;y++){
    const p=Math.PI/2-y*angles,zone=lon*(Math.sin(Math.min(Math.PI/2,p+angles/2))-Math.sin(Math.max(-Math.PI/2,p-angles/2)));
    for(let x=0;x<w;x++){
      const d=dirAt(x,y,w,h),omega=zone*(x===0||x===w-1?.5:1),i=y*w+x;
      measure+=omega;
      for(let j=0;j<3;j++)c[j]+=im.rgb[j][i]*omega;
      for(let k=0;k<6;k++){
        const dcos=Math.max(0,dot(names[k][0],d))*omega;
        for(let j=0;j<3;j++)E[k][j]+=im.rgb[j][i]*dcos;
      }
    }
  }
  return {steradians:R(measure),peakLinear:R(im.peak),meanLinearRGB:c.map(x=>R(x/measure)),
    relativeDiffuseIntegralRGB:Object.fromEntries(domeFaces.map((n,k)=>[n,E[k].map(R)]))};
}
export function buildDome(spec,load){
  const li=makeDome({GtaError:Error}),plan=li.globals.domeTurnover.plan(spec),cfg=li.local(plan);
  need(typeof load==='function','use an explicitly scoped local EXR loader');
  const dir=mkdtempSync(join(tmpdir(),'auteur-dome-'));
  try{
    const faces=domeFaces.map(n=>loadPlate(dir,'face-'+n,cfg.faces[n],[cfg.faceSize,cfg.faceSize],load)),
      a=atlas(cfg,faces),name='dome.exr',file=join(dir,name);
    header(a.data,cfg.raster,'actual output',true);
    writeFileSync(file,a.data,{flag:'wx',mode:0o600});
    const reopened=floatDecode(file,cfg.raster,'rendered dome');
    gate(reopened.bytes.equals(a.expected),'independent-atlas-rgb-decode-differs-from-rendered-floats',{});
    const holdouts=cfg.witnesses.map(w=>loadPlate(dir,'hold-'+w.id,w,w.view.raster,load)),
      verified=witnesses(cfg,reopened,holdouts),light=lightReadback(reopened);
    return {pass:true,data:a.data,report:{format:'auteur.dome-turnover-proof/1',status:'verified-local',title:cfg.title,
      projection:cfg.projection,
      sourceFaces:Object.fromEntries(domeFaces.map((n,i)=>[n,{...faces[i].identity,forward:basis[n][0],right:basis[n][1],up:basis[n][2]}])),
      sourceWitnesses:cfg.witnesses.map((w,i)=>({id:w.id,view:w.view,...holdouts[i].identity})),
      faceHorizontalAndVerticalFOVDeg:cfg.faceFovDeg,output:{
        file:name,sha256:sha(a.data),bytes:a.data.length,decodedFloatSHA256:sha(reopened.bytes),raster:cfg.raster,
        codec:'OpenEXR scanline float32 RGB',envmap:'latlong',color:'linear-rec709',
      },coverage:a.coverage,overlaps:a.seams,independentRectilinear:verified.reports,heldOutFaceSupport:verified.heldOutFaceSupport,
      decodedLightingSummary:light,absPhysicalLightUnitsVerified:null,gameVerified:null}};
  }catch(e){
    if(e instanceof Rejection)return {pass:false,report:{format:'auteur.dome-turnover-proof/1',status:'blocked',reason:e.message,details:e.details,
      output:null,absPhysicalLightUnitsVerified:null,gameVerified:null}};
    throw e;
  }finally{rmSync(dir,{force:true,recursive:true});}
}
function main(){
  const av=process.argv.slice(2);
  need(av.length===4&&av[0]==='--spec'&&av[2]==='--out',
    'usage: node tools/post/dome-turnover.mjs --spec dome.json --out fresh-directory');
  const manifest=realpathSync(av[1]),root=dirname(manifest),out=resolve(av[3]);
  need(!existsSync(out),'output must be a new directory');
  const spec=decodeReviewJSON(fileBytes(manifest,256*1024,'manifest'));
  const r=buildDome(spec,(name,max)=>{
    const p=realpathSync(join(root,...name.split('/'))),scope=relative(root,p);
    need(scope&&!isAbsolute(scope)&&scope!=='..'&&!scope.startsWith('..'+sep),'source resolves outside its manifest directory');
    return fileBytes(p,max,'local source EXR');
  });
  if(!r.pass){console.log(JSON.stringify(r.report,null,2));process.exitCode=2;return;}
  mkdirSync(out,{mode:0o700});
  try{
    writeFileSync(join(out,r.report.output.file),r.data,{flag:'wx',mode:0o600});
    writeFileSync(join(out,'dome-proof.json'),JSON.stringify(r.report,null,2)+'\n',{flag:'wx',mode:0o600});
  }catch(e){rmSync(out,{recursive:true,force:true});throw e;}
  console.log(JSON.stringify({status:r.report.status,output:r.report.output}));
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{main();}catch(e){console.error(e.message);process.exitCode=1;}
}
