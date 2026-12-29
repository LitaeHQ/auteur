#!/usr/bin/env node
// Bounded stereo correction and independent held-out picture checks on actual local videos.
import { readFileSync,writeFileSync,mkdirSync,mkdtempSync,statSync,rmSync,realpathSync,existsSync,openSync,readSync,writeSync,closeSync } from 'node:fs';
import { join,resolve,dirname,basename,relative,isAbsolute,sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { install as makeFinish } from '../../mcp/lang/modules/stereo_finish.mjs';
import { videoShape,sourceCheck,frameHashes } from './reopen-review-bag.mjs';
import { stableReviewJSON } from '../../mcp/lang/modules/review_press.mjs';
import { movColor } from './review-press.mjs';
import { portablePath } from '../../mcp/lang/modules/delivery_bag.mjs';
import { decodeReviewJSON,sha } from './read-review-bag.mjs';

const need=(x,msg)=>{if(!x)throw new Error('Stereo Finish: '+msg);};
const mov=['-protocol_whitelist','file,pipe','-f','mov','-enable_drefs','0','-use_absolute_path','0'];
const ff=['-hide_banner','-v','error','-nostdin'];
const trc={srgb:'iec61966-2-1',rec709:'bt709'};
const maxEyeBytes=48*1024*1024,outputLimit=124*1024*1024;
const json=o=>Buffer.from(JSON.stringify(o,null,2)+'\n');
const same=(a,b)=>stableReviewJSON(a)===stableReviewJSON(b);
const R=x=>+x.toFixed(5)||0;

function exec(c,args,label){
  const r=spawnSync(c,args,{timeout:300000,maxBuffer:4<<20,windowsHide:true});
  need(!r.error&&r.status===0,label+' failed: '+String(r.error??r.stderr??'').trim().slice(0,600));return r.stdout;
}
function decode(src,raw,frames,w,h,selection=[]){
  const args=selection.length?['-filter_threads','1','-vf','select='+selection.map(x=>'eq(n\\,'+x+')').join('+')]:[];
  exec('ffmpeg',[...ff,...mov,'-noautorotate','-i',src,'-map','0:v:0','-an','-sn','-dn',...args,
    '-fps_mode','passthrough','-pix_fmt','rgb24','-threads:v','1','-f','rawvideo',raw],'eye RGB decode');
  need(statSync(raw).size===frames*w*h*3,'actual decoded eye RGB length differs');
}
function frameRead(fd,b,at){
  for(let j=0;j<b.length;){
    const n=readSync(fd,b,j,b.length-j,at+j);
    need(n>0,'short decoded eye frame');j+=n;
  }
}
function frameWrite(fd,b){
  for(let i=0;i<b.length;){
    const n=writeSync(fd,b,i,b.length-i,null);
    need(n>0,'short stereo RGB assembly write');i+=n;
  }
}
class EvidenceFailure extends Error {
  constructor(reason,details){super(reason);this.details=details;}
}
function fail(reason,details){throw new EvidenceFailure(reason,details);}
function findMarker(bytes,stride,xOffset,box,m,context){
  const [x0,y0,w,h]=box,r=m.rgb,cap=m.tolerance**2,n=w*h;
  const seen=new Uint8Array(n),components=[],queue=new Int16Array(n);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=3*((y0+y)*stride+xOffset+x0+x),
      delta=(bytes[i]-r[0])**2+(bytes[i+1]-r[1])**2+(bytes[i+2]-r[2])**2;
    if(delta<=cap)seen[y*w+x]=1;
  }
  for(let i=0;i<n;i++)if(seen[i]===1){
    let u=0,v=1,sx=0,sy=0,loX=w,loY=h,hiX=-1,hiY=-1;queue[0]=i;seen[i]=2;
    while(u<v){
      const k=queue[u++],x=k%w,y=Math.floor(k/w);
      sx+=x;sy+=y;loX=Math.min(loX,x);loY=Math.min(loY,y);hiX=Math.max(hiX,x);hiY=Math.max(hiY,y);
      const put=j=>{if(seen[j]===1){seen[j]=2;queue[v++]=j;}};
      if(x)put(k-1);if(x+1<w)put(k+1);if(y)put(k-w);if(y+1<h)put(k+w);
    }
    if(v>=4)components.push({x:x0+sx/v,y:y0+sy/v,w:hiX-loX+1,h:hiY-loY+1,n:v,
      clipped:loX===0||loY===0||hiX===w-1||hiY===h-1});
  }
  if(components.length!==1)fail(components.length?'ambiguous-actual-marker':'missing-actual-marker',
    {...context,id:m.id,qualifiedComponents:components.length});
  const c=components[0];
  if(c.clipped||c.w>24||c.h>24||c.n/(c.w*c.h)<.4)fail('clipped-or-incoherent-actual-marker',{...context,id:m.id,area:c.n});
  return c;
}
function both(left,right,cfg,m,frame){
  return [findMarker(left,cfg.size.eye[0],0,m.left,m,{frame,eye:'left'}),
    findMarker(right,cfg.size.eye[0],0,m.right,m,{frame,eye:'right'})];
}
function corrected(model,w,h,r){
  const ux=(r.x-(w-1)/2)/w,uy=(r.y-(h-1)/2)/h;
  return r.y+model[0]+model[1]*ux+model[2]*uy;
}
function solver(rows,w,h){
  const xx=rows.map(k=>k.r.x),yy=rows.map(k=>k.r.y);
  if(Math.max(...xx)-Math.min(...xx)<.28*w||Math.max(...yy)-Math.min(...yy)<.28*h)
    fail('training-markers-do-not-span-the-image',{});
  const N=Array.from({length:3},()=>Array(4).fill(0));
  for(const a of rows){
    const t=[1,(a.r.x-(w-1)/2)/w,(a.r.y-(h-1)/2)/h],d=a.l.y-a.r.y;
    for(let i=0;i<3;i++){for(let j=0;j<3;j++)N[i][j]+=t[i]*t[j];N[i][3]+=t[i]*d;}
  }
  for(let i=0;i<3;i++){
    let p=i;
    for(let j=i+1;j<3;j++)if(Math.abs(N[j][i])>Math.abs(N[p][i]))p=j;
    if(Math.abs(N[p][i])<.025)fail('training-fit-is-collinear-or-ill-conditioned',{});
    [N[i],N[p]]=[N[p],N[i]];
    const k=N[i][i];for(let j=i;j<4;j++)N[i][j]/=k;
    for(let j=0;j<3;j++)if(j!==i){
      const g=N[j][i];for(let u=i;u<4;u++)N[j][u]-=g*N[i][u];
    }
  }
  return N.map(x=>x[3]);
}
function convergence(keys,frame){
  let i=1;
  while(frame>keys[i].frame)i++;
  const a=keys[i-1],b=keys[i],t=(frame-a.frame)/(b.frame-a.frame);
  return a.px+t*(b.px-a.px);
}
function inverseY(y,x,model,w,h){
  return (y-model[0]-model[1]*(x-(w-1)/2)/w+model[2]*(h-1)/(2*h))/(1+model[2]/h);
}
function cropSupport(cfg,model,shift,frame){
  const [x,y,a,b]=cfg.size.crop,[w,h]=cfg.size.eye;
  for(const px of [x,x+a-1])for(const py of [y,y+b-1]){
    const L=px+shift/2,R=px-shift/2,ry=inverseY(py,R,model,w,h);
    if(L<0||R<0||L>w-1||R>w-1||ry<0||ry>h-1)
      fail('crop-would-invent-unsupported-source-pixels',{frame,crop:cfg.size.crop,at:{leftX:L,rightX:R,rightY:ry}});
  }
}
function pixel(src,w,h,x,y,dst,at){
  const xi=Math.floor(x),yi=Math.floor(y),p=x-xi,q=y-yi,
    a=3*(yi*w+xi),b=3*(yi*w+Math.min(xi+1,w-1)),c=3*(Math.min(yi+1,h-1)*w+xi),
    d=3*(Math.min(yi+1,h-1)*w+Math.min(xi+1,w-1));
  for(let i=0;i<3;i++)dst[at+i]=Math.round((1-q)*((1-p)*src[a+i]+p*src[b+i])+q*((1-p)*src[c+i]+p*src[d+i]));
}
function renderEyes(L,Rt,out,cfg,model,shift){
  const [xx,yy,a,b]=cfg.size.crop,[w,h]=cfg.size.eye;
  for(let y=0;y<b;y++)for(let x=0;x<a;x++){
    const q=3*(y*2*a+x),globalX=xx+x,globalY=yy+y,lx=globalX+shift/2,rx=globalX-shift/2;
    pixel(L,w,h,lx,globalY,out,q);
    pixel(Rt,w,h,rx,inverseY(globalY,rx,model,w,h),out,q+3*a);
  }
}
function checkPair(l,r,m,frame,maxVertical,kind){
  const vy=l.y-r.y,d=l.x-r.x;
  if(Math.abs(vy)>maxVertical)fail(kind+'-vertical-disagreement',{frame,id:m.id,verticalPx:R(vy),limitPx:maxVertical});
  if(d<m.disparity[0]||d>m.disparity[1])fail(kind+'-signed-disparity-rejected',
    {frame,id:m.id,observedPx:R(d),rangePx:m.disparity});
  return {frame,id:m.id,verticalPx:R(vy),disparityPx:R(d),declaredRangePx:m.disparity};
}
function outputBox(p,w,h,frame,id){
  const dw=Math.ceil(p.w/2)+4,dh=Math.ceil(p.h/2)+4,x=Math.floor(p.x)-dw,y=Math.floor(p.y)-dh,a=2*dw+2,b=2*dh+2;
  if(x<0||y<0||x+a>w||y+b>h)fail('held-out-marker-too-close-to-delivered-crop',{frame,id});
  return [x,y,a,b];
}
export function finishStereo(spec,load){
  const host=makeFinish({GtaError:Error}),plan=host.globals.stereoFinish.plan(spec),cfg=host.local(plan);
  need(typeof load==='function','need an explicit local eye-movie loader');
  const work=mkdtempSync(join(tmpdir(),'auteur-stereo-finish-')),readers=[];
  const path=n=>join(work,n);
  try{
    const [w,h]=cfg.size.eye,[cw,ch]=cfg.size.sbs,[cropX,cropY,eyeWidth]=cfg.size.crop;
    const inputs=[cfg.eyes.left,cfg.eyes.right],eyes=[];
    for(const [i,t] of inputs.entries()){
      const b=load(t.file,maxEyeBytes);
      need(Buffer.isBuffer(b)&&b.length>0&&b.length<=maxEyeBytes&&sha(b)===t.sha256,'eye movie differs from the declared file digest');
      const movie=path('eye-'+i+'.mov'),raw=path('eye-'+i+'.rgb');
      writeFileSync(movie,b,{flag:'wx',mode:0o600});
      const s=videoShape(movie,cfg.clock.rate,cfg.clock.frames,[w,h],'supplied eye '+i);
      sourceCheck(s,'full-rgb',cfg.transfer);
      decode(movie,raw,cfg.clock.frames,w,h);
      const f=openSync(raw,'r');readers.push(f);eyes.push({fd:f,sha256:t.sha256,bytes:b.length});
    }
    const l=Buffer.alloc(w*h*3),r=Buffer.alloc(l.length);
    let at=-1;
    function frame(i){
      if(at===i)return;
      frameRead(eyes[0].fd,l,i*l.length);frameRead(eyes[1].fd,r,i*r.length);at=i;
    }
    const training=cfg.fit.map(m=>{
      frame(m.frame);const [L,Rt]=both(l,r,cfg,m,m.frame);return {id:m.id,frame:m.frame,l:L,r:Rt};
    });
    const model=solver(training,w,h),error=training.map(a=>Math.abs(corrected(model,w,h,a.r)-a.l.y));
    if(Math.abs(model[0])>12||Math.abs(model[1]/w)>.04||Math.abs(model[2]/h)>.04||Math.max(...error)>.8)
      fail('bounded-vertical-fit-rejected',{parameters:model.map(R),maxFitError:R(Math.max(...error))});
    const actualWitness=[],expected=[];
    for(const group of cfg.checks){
      const i=group.frame,shift=convergence(cfg.convergence,i);
      frame(i);
      const checks=[];
      for(const m of group.marks){
        const [L,Rt]=both(l,r,cfg,m,i);
        const a={...L,x:L.x-shift/2-cropX,y:L.y-cropY},b={...Rt,x:Rt.x+shift/2-cropX,y:corrected(model,w,h,Rt)-cropY};
        const pre=checkPair(a,b,m,i,cfg.maxVerticalPx,'input-held-out');
        actualWitness.push(pre);
        checks.push({m,a,b});
      }
      expected.push({i,checks});
    }
    const out=Buffer.alloc(3*cw*ch),rawPath=path('sbs.rgb'),moviePath=path('stereo-sbs.mov'),fd=openSync(rawPath,'wx',0o600),hashes=[];
    try{
      for(let i=0;i<cfg.clock.frames;i++){
        frame(i);
        const shift=convergence(cfg.convergence,i);
        cropSupport(cfg,model,shift,i);
        renderEyes(l,r,out,cfg,model,shift);
        hashes.push(sha(out));frameWrite(fd,out);
      }
    }finally{closeSync(fd);}
    const num=cfg.clock.rate.split('/')[0];
    exec('ffmpeg',[...ff,'-protocol_whitelist','file,pipe','-f','rawvideo','-pixel_format','rgb24','-video_size',cw+'x'+ch,
      '-framerate',cfg.clock.rate,'-i',rawPath,'-map','0:v:0','-an','-sn','-dn','-c:v','png','-threads:v','1','-pix_fmt','rgb24',
      '-video_track_timescale',num,'-movflags','+write_colr','-fflags','+bitexact','-fs',String(outputLimit),'-f','mov',moviePath],
    'lossless SBS encode');
    const movie=movColor(moviePath,cfg.transfer),meta=videoShape(moviePath,cfg.clock.rate,cfg.clock.frames,[cw,ch],'finished stereo');
    need(meta.codec==='png'&&meta.pixelFormat==='rgb24'&&meta.transfer===trc[cfg.transfer]&&meta.primaries==='bt709'&&movie.length<=outputLimit,
      'finished movie lost exact intended RGB signal and color tags');
    need(same(frameHashes(moviePath,[cw,ch],'independent SBS readback'),hashes),'side-by-side RGB changed during encoding');
    const witnessRaw=path('reopened-witness.rgb'),rendered=[];
    decode(moviePath,witnessRaw,expected.length,cw,ch,expected.map(x=>x.i));
    const witnessFD=openSync(witnessRaw,'r');readers.push(witnessFD);
    for(const [k,{i,checks}] of expected.entries()){
      frameRead(witnessFD,out,k*out.length);
      for(const {m,a,b} of checks){
        const L=findMarker(out,cw,0,outputBox(a,eyeWidth,ch,i,m.id),m,{frame:i,eye:'reopened-left'}),
          Rt=findMarker(out,cw,eyeWidth,outputBox(b,eyeWidth,ch,i,m.id),m,{frame:i,eye:'reopened-right'});
        rendered.push(checkPair(L,Rt,m,i,cfg.maxVerticalPx,'reopened-held-out'));
      }
    }
    const report={format:'auteur.stereo-finish-proof/1',state:'verified-stereo-preview',title:cfg.title,clock:cfg.clock,size:cfg.size,
      eyes:eyes.map(({fd,...x},i)=>({...x,slot:i===0?'left':'right'})),outputOrder:['left','right'],packing:'full-width-side-by-side',
      transfer:cfg.transfer,sourceSyncVerified:null,displayComfortVerified:null,sceneDepthVerified:null,gameVerified:null,
      fittedVertical:{coefficients:model.map(R),maxFitErrorPx:R(Math.max(...error)),fitCount:training.length},
      independentlyChecked:{fitAndHeldOutDisjoint:true,cropSupportedAtAllFrames:true,losslessRGBFrames:hashes.length,
        sourceHeldOut:actualWitness,reopenedHeldOut:rendered,frameListSha256:sha(Buffer.from(hashes.join('\n')+'\n'))},
      artifact:{path:'stereo-sbs.mov',role:'stereo-preview',sha256:sha(movie),bytes:movie.length}};
    return {data:movie,report:{...report,previewKey:sha(Buffer.from(stableReviewJSON(report)))}};
  }catch(e){
    if(e instanceof EvidenceFailure)return {data:null,report:{format:'auteur.stereo-finish-proof/1',state:'blocked',
      reason:e.message,details:e.details,gameVerified:null}};
    throw e;
  }finally{for(const r of readers)closeSync(r);rmSync(work,{recursive:true,force:true});}
}
function local(file,max){
  const p=realpathSync(file),s=statSync(p);
  need(s.isFile()&&s.size>0&&s.size<=max,'need explicit bounded local input');
  const b=readFileSync(p);need(b.length===s.size,'source changed while reading');return b;
}
function main(args){
  need(args.length===4&&args[0]==='--spec'&&args[2]==='--out',
    'usage: node tools/post/stereo-finish.mjs --spec pair.json --out new-stereo-folder');
  const spec=realpathSync(args[1]),root=dirname(spec),out=resolve(args[3]),name=basename(out);
  need(portablePath(name)&&!name.includes('/')&&!existsSync(out),'output must be a new local stereo directory');
  const x=finishStereo(decodeReviewJSON(local(spec,128*1024)),(p,max)=>{
    const f=realpathSync(resolve(root,p)),r=relative(root,f);
    need(r&&r!=='..'&&!r.startsWith('..'+sep)&&!isAbsolute(r),'eye clips must stay inside the specification directory');
    return local(f,max);
  });
  if(x.data){
    const target=join(realpathSync(dirname(out)),name);
    mkdirSync(target,{mode:0o700});
    writeFileSync(join(target,'stereo-sbs.mov'),x.data,{flag:'wx',mode:0o600});
    writeFileSync(join(target,'stereo-proof.json'),json(x.report),{flag:'wx',mode:0o600});
  }else process.exitCode=2;
  process.stdout.write(JSON.stringify(x.report,null,2)+'\n');
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{main(process.argv.slice(2));}
  catch(e){process.stderr.write(String(e?.message??e)+'\n');process.exitCode=1;}
}
