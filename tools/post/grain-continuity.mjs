#!/usr/bin/env node
// Reference-supported film-grain preview on real local lossless RGB24 picture.
import { readFileSync,writeFileSync,mkdirSync,mkdtempSync,statSync,rmSync,realpathSync,existsSync,openSync,readSync,writeSync,closeSync } from 'node:fs';
import { join,resolve,dirname,relative,isAbsolute,sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { install as makeContinuity } from '../../mcp/lang/modules/grain_continuity.mjs';
import { videoShape,sourceCheck,frameHashes } from './reopen-review-bag.mjs';
import { movColor } from './review-press.mjs';
import { decodeReviewJSON,sha } from './read-review-bag.mjs';

const need=(x,msg)=>{if(!x)throw new Error('Grain Continuity: '+msg);};
class Rejection extends Error{constructor(reason,details){super(reason);this.details=details;}}
const gate=(ok,reason,details)=>{if(!ok)throw new Rejection(reason,details);};
const headers=['-hide_banner','-v','error','-nostdin'],
  mov=['-protocol_whitelist','file,pipe','-f','mov','-enable_drefs','0','-use_absolute_path','0'],
  inputLimit=72*1024*1024,outputLimit=124*1024*1024,
  tags={srgb:'iec61966-2-1',rec709:'bt709'};
const clamp=(v,l,h)=>Math.max(l,Math.min(h,v)),R=x=>+x.toFixed(5)||0;
const y3=(r,g,b)=>.2126*r+.7152*g+.0722*b;
const yAt=(b,p)=>y3(b[p],b[p+1],b[p+2]);
const lags=['x1','y1','t1','x2','y2','t2'];
const newPair=()=>({n:0,a:0,b:0,aa:0,bb:0,ab:0});
function add(q,a,b){q.n++;q.a+=a;q.b+=b;q.aa+=a*a;q.bb+=b*b;q.ab+=a*b;}
function corr(q){
  if(q.n<500)return null;
  const ab=q.ab-q.a*q.b/q.n,aa=q.aa-q.a*q.a/q.n,bb=q.bb-q.b*q.b/q.n;
  return aa>1e-8&&bb>1e-8?ab/Math.sqrt(aa*bb):null;
}
function proc(c,args,name){
  const r=spawnSync(c,args,{timeout:300000,maxBuffer:4<<20,windowsHide:true});
  need(!r.error&&r.status===0,name+' failed: '+String(r.error??r.stderr??'').trim().slice(0,600));return r.stdout;
}
function localFile(p,max,label){
  const s=statSync(p);need(s.isFile()&&s.size>0&&s.size<=max,label+' file is missing, empty, or too large');return readFileSync(p);
}
function decode(src,raw,frames,raster){
  proc('ffmpeg',[...headers,...mov,'-noautorotate','-i',src,'-map','0:v:0','-an','-sn','-dn','-fps_mode','passthrough',
    '-pix_fmt','rgb24','-threads:v','1','-f','rawvideo',raw],'lossless RGB decode');
  need(statSync(raw).size===frames*raster[0]*raster[1]*3,'decoded byte length differs from the exact declared raster/count');
}
function source(spec,name,frames,cfg,get,path){
  const b=get(spec.file,inputLimit);
  gate(Buffer.isBuffer(b)&&b.length>0&&b.length<=inputLimit&&sha(b)===spec.sha256,'source-digest-mismatch',{role:name,file:spec.file});
  const p=path(name+'.mov'),raw=path(name+'.rgb');
  writeFileSync(p,b,{flag:'wx',mode:0o600});
  const all=JSON.parse(proc('ffprobe',['-v','error',...mov,'-show_entries','stream=codec_type','-of','json',p],'input stream count').toString());
  gate(all.streams?.length===1&&all.streams[0].codec_type==='video','source-not-silent-picture-only',{role:name});
  const q=videoShape(p,cfg.clock.rate,frames,cfg.raster,name);
  gate(q.codec==='png'&&q.pixelFormat==='rgb24','source-not-lossless-rgb24-png',{role:name,codec:q.codec,format:q.pixelFormat});
  sourceCheck(q,'full-rgb',cfg.transfer);
  decode(p,raw,frames,cfg.raster);
  return {raw,identity:{...spec,bytes:b.length}};
}
function readFrame(fd,b,pos){
  for(let n=0;n<b.length;){
    const l=readSync(fd,b,n,b.length-n,pos+n);need(l>0,'short decoded RGB frame');n+=l;
  }
}
function writeFrame(fd,b){
  for(let n=0;n<b.length;){
    const l=writeSync(fd,b,n,b.length-n,null);need(l>0,'short RGB output frame write');n+=l;
  }
}
function bucket(y,levels){
  for(let i=0;i<levels.length;i++)if(Math.abs(y-levels[i])<=10)return i;
  return -1;
}
function measurements(a,b,cfg,witness,cuts){
  const [w,h]=cfg.raster,[x0,y0,wx,hy]=witness.box,total=wx*hy,size=w*h*3;
  const bins=cfg.levels.map(y=>({y,n:0,sum:0,square:0,chroma:0,edge:newPair(),lag:Object.fromEntries(lags.map(k=>[k,newPair()]))}));
  const q=Array.from({length:3},()=>({row:new Int8Array(total),value:new Float32Array(total)})),
    input=Buffer.alloc(size),output=Buffer.alloc(size),vert=w*3;
  const fa=openSync(a,'r');
  try{
    const fb=openSync(b,'r');
    try{
      const [from,to]=witness.span;
      let lastReset=from;
      for(let f=from;f<to;f++){
        if(cuts.has(f))lastReset=f;
        readFrame(fa,input,f*size);readFrame(fb,output,f*size);
        const here=q[(f-from)%3],prior=q[(f-from+2)%3],second=q[(f-from+1)%3];
        for(let y=0;y<hy;y++)for(let x=0;x<wx;x++){
          const s=y*wx+x,p=(y0+y)*vert+3*(x0+x),yIn=yAt(input,p),i=bucket(yIn,cfg.levels);
          here.row[s]=i;
          if(i<0)continue;
          const a0=output[p]-input[p],a1=output[p+1]-input[p+1],a2=output[p+2]-input[p+2],z=y3(a0,a1,a2);
          here.value[s]=z;
          const g=bins[i];
          g.n++;g.sum+=z;g.square+=z*z;g.chroma+=((a0-z)**2+(a1-z)**2+(a2-z)**2)/3;
          if(x0+x>0&&x0+x<w-1&&y0+y>0&&y0+y<h-1){
            const edge=4*yIn-yAt(input,p-3)-yAt(input,p+3)-yAt(input,p-vert)-yAt(input,p+vert);
            add(g.edge,z,edge);
          }
          if(x&&here.row[s-1]===i)add(g.lag.x1,z,here.value[s-1]);
          if(y&&here.row[s-wx]===i)add(g.lag.y1,z,here.value[s-wx]);
          if(x>1&&here.row[s-2]===i)add(g.lag.x2,z,here.value[s-2]);
          if(y>1&&here.row[s-2*wx]===i)add(g.lag.y2,z,here.value[s-2*wx]);
          if(f>lastReset&&prior.row[s]===i)add(g.lag.t1,z,prior.value[s]);
          if(f>lastReset+1&&second.row[s]===i)add(g.lag.t2,z,second.value[s]);
        }
      }
    }finally{closeSync(fb);}
  }finally{closeSync(fa);}
  return bins.map(b=>{
    const avg=b.n?b.sum/b.n:0,rms=b.n?Math.sqrt(Math.max(0,b.square/b.n-avg**2)):0;
    return {y:b.y,n:b.n,rms,avg,chroma:b.n?Math.sqrt(b.chroma/b.n):0,edge:corr(b.edge),
      counts:Object.fromEntries(lags.map(k=>[k,b.lag[k].n])),lag:Object.fromEntries(lags.map(k=>[k,corr(b.lag[k])]))};
  });
}
function displayStat(a){return {y:a.y,n:a.n,rms:R(a.rms),bias:R(a.avg),chromaRms:R(a.chroma),
  edgeCorrelation:a.edge===null?null:R(a.edge),correlations:Object.fromEntries(lags.map(k=>[k,a.lag[k]===null?null:R(a.lag[k])])),
  pairs:a.counts};}
function basics(measured,label){
  for(const a of measured){
    gate(a.n>=1500&&lags.every(l=>a.lag[l]!==null),label+'-missing-informative-luma-samples',{band:displayStat(a)});
    gate(a.rms>=1.55&&a.rms<=14&&Math.abs(a.avg)<=Math.max(.35,.085*a.rms),label+'-not-bounded-zero-mean-noise',{band:displayStat(a)});
    gate(a.chroma<=Math.max(.38,.17*a.rms)&&(a.edge===null||Math.abs(a.edge)<=.16),
      label+'-chroma-or-image-structure-contaminates-residual',{band:displayStat(a)});
  }
}
function fit(est){
  basics(est,'training');
  const axes=['x1','y1','t1'].map(k=>est.reduce((a,b)=>a+b.lag[k],0)/est.length);
  gate(axes.every(x=>x>=-.07&&x<=.65),'training-is-not-supported-bounded-ar-grain',{axis:axes.map(R)});
  const model={axes:axes.map(x=>Math.max(0,x)),levels:est.map(x=>x.y),strength:est.map(x=>x.rms)};
  verify(est,model,'training');
  return model;
}
function verify(actual,model,label){
  basics(actual,label);
  for(const [i,a] of actual.entries()){
    const rms=model.strength[i];
    gate(Math.abs(a.rms-rms)<=Math.max(.36,.14*rms),label+'-tone-strength-disagrees',{expected:R(rms),band:displayStat(a)});
    const want=[...model.axes,...model.axes.map(r=>r*r)];
    for(const [j,l] of lags.entries())gate(Math.abs(a.lag[l]-want[j])<=(j<3?.145:.16),
      label+'-spatial-or-temporal-grain-disagrees',{lag:l,expected:R(want[j]),band:displayStat(a)});
  }
}
function rng(seed){
  let x=seed>>>0,spare;
  function uniform(){x=(Math.imul(x,1664525)+1013904223)>>>0;return (x+.5)/4294967296;}
  return ()=>{
    if(spare!==undefined){const y=spare;spare=undefined;return y;}
    const r=Math.sqrt(-2*Math.log(uniform())),t=2*Math.PI*uniform();
    spare=r*Math.sin(t);return r*Math.cos(t);
  };
}
function gain(y,model){
  const {levels,strength}=model;
  if(y<=levels[0])return strength[0];
  for(let i=1;i<levels.length;i++)if(y<=levels[i]){
    const f=(y-levels[i-1])/(levels[i]-levels[i-1]);
    return (1-f)*strength[i-1]+f*strength[i];
  }
  return strength.at(-1);
}
function matte(cfg){
  const [w,h]=cfg.raster,m=new Float32Array(w*h);m.fill(1);
  for(const [x,y,a,b] of cfg.target.protect){
    for(let j=Math.max(0,y-3);j<Math.min(h,y+b+3);j++)for(let i=Math.max(0,x-3);i<Math.min(w,x+a+3);i++){
      const d=Math.hypot(Math.max(0,x-i,i-x-a+1),Math.max(0,y-j,j-y-b+1)),p=Math.min(1,d/4),at=j*w+i;
      m[at]=Math.min(m[at],p*p*(3-2*p));
    }
  }
  return m;
}
function synthesize(inRaw,outRaw,cfg,model,alpha){
  const [w,h]=cfg.raster,length=w*h,size=length*3,buffer=Buffer.alloc(size);
  const smooth=new Float32Array(w),prior=new Float32Array(length),random=rng(cfg.seed);
  const [rx,ry,rt]=model.axes,[vx,vy,vt]=model.axes.map(x=>Math.sqrt(1-x*x));
  const cadence=new Set(cfg.target.cuts),hashes=[];let clipped=0,painted=0;
  const s=openSync(inRaw,'r');
  try{
    const dst=openSync(outRaw,'wx',0o600);
    try{
      for(let f=0;f<cfg.target.frames;f++){
        const reset=cadence.has(f);
        readFrame(s,buffer,f*size);
        let horizontal;
        for(let n=0;n<length;n++){
          const x=n%w,white=random();
          horizontal=x?rx*horizontal+vx*white:white;
          const vertical=smooth[x]=n>=w?ry*smooth[x]+vy*horizontal:horizontal;
          const t=prior[n]=reset?vertical:rt*prior[n]+vt*vertical;
          if(!alpha[n])continue;
          const j=3*n,r=buffer[j],g=buffer[j+1],b=buffer[j+2],
            wanted=Math.round(alpha[n]*gain(y3(r,g,b),model)*t),
            d=clamp(wanted,-Math.min(r,g,b),255-Math.max(r,g,b));
          painted++;if(d!==wanted)clipped++;
          buffer[j]+=d;buffer[j+1]+=d;buffer[j+2]+=d;
        }
        hashes.push(sha(buffer));writeFrame(dst,buffer);
      }
    }finally{closeSync(dst);}
  }finally{closeSync(s);}
  gate(clipped/painted<=.001,'target-channel-headroom-would-alter-grain',{clipped,painted});
  return {hashes,clipped};
}
function verifyProtected(original,opened,cfg,alpha){
  const size=cfg.raster[0]*cfg.raster[1]*3,L=Buffer.alloc(size),Rr=Buffer.alloc(size);
  const a=openSync(original,'r');
  let protectedPixels=0,changedPixels=0;
  try{
    const b=openSync(opened,'r');
    try{
      for(let t=0;t<cfg.target.frames;t++){
        readFrame(a,L,t*size);readFrame(b,Rr,t*size);
        for(let p=0;p<alpha.length;p++){
          const i=3*p,d=Rr[i]-L[i];
          if(!alpha[p]){
            gate(d===0&&Rr[i+1]===L[i+1]&&Rr[i+2]===L[i+2],'protected-pixel-changed-after-reopen',{frame:t,pixel:p});protectedPixels++;
          }else{
            gate(Rr[i+1]-L[i+1]===d&&Rr[i+2]-L[i+2]===d,'reopened-grain-changed-channel-differences',{frame:t,pixel:p});
            if(d)changedPixels++;
          }
        }
      }
    }finally{closeSync(b);}
  }finally{closeSync(a);}
  gate(changedPixels>0,'output-is-not-a-grained-target',{});
  return {protectedPixels,changedPixels,verifiedChannelDifferences:true};
}

export function grainContinuity(spec,load){
  const li=makeContinuity({GtaError:Error}),plan=li.globals.grainContinuity.plan(spec),cfg=li.local(plan);
  need(typeof load==='function','use an explicitly scoped local source loader');
  const dir=mkdtempSync(join(tmpdir(),'auteur-grain-')),file=n=>join(dir,n);
  try{
    const A=source(cfg.reference.clean,'reference-clean',cfg.reference.frames,cfg,load,file),
      B=source(cfg.reference.grain,'reference-grain',cfg.reference.frames,cfg,load,file);
    const training=measurements(A.raw,B.raw,cfg,cfg.learn,new Set()),model=fit(training);
    const withheld=measurements(A.raw,B.raw,cfg,cfg.heldOut,new Set());
    verify(withheld,model,'held-out-reference');
    const target=source(cfg.target.clean,'target-clean',cfg.target.frames,cfg,load,file),m=matte(cfg);
    const built=synthesize(target.raw,file('rendered.rgb'),cfg,model,m),
      [w,h]=cfg.raster,[n]=cfg.clock.rate.split('/'),outName='grained.mov',p=file(outName);
    proc('ffmpeg',[...headers,'-f','rawvideo','-pixel_format','rgb24','-video_size',w+'x'+h,'-framerate',cfg.clock.rate,
      '-i',file('rendered.rgb'),'-map','0:v:0','-an','-sn','-dn','-map_metadata','-1','-fps_mode','passthrough',
      '-vf','setparams=range=pc:color_primaries=bt709:colorspace=gbr:color_trc='+tags[cfg.transfer],'-c:v','png','-pix_fmt','rgb24','-threads:v','1','-color_range','pc','-color_primaries','bt709','-colorspace','rgb',
      '-color_trc',tags[cfg.transfer],'-movflags','+write_colr','-video_track_timescale',n,
      '-fs',String(outputLimit),'-f','mov',p],'lossless grained MOV');
    movColor(p,cfg.transfer);
    const q=videoShape(p,cfg.clock.rate,cfg.target.frames,cfg.raster,'actual grained MOV');
    gate(q.codec==='png'&&q.pixelFormat==='rgb24'&&q.transfer===tags[cfg.transfer]&&q.primaries==='bt709',
      'output-color-or-pixel-format-differs',{});
    const rows=frameHashes(p,cfg.raster,'independent RGB decode after MOV reopen');
    gate(rows.length===built.hashes.length&&rows.every((h,i)=>h===built.hashes[i]),'actual-output-rgb-differs-from-render',{});
    const reopened=file('reopened.rgb');
    decode(p,reopened,cfg.target.frames,cfg.raster);
    const targetStats=measurements(target.raw,reopened,cfg,cfg.target.check,new Set(cfg.target.cuts));
    verify(targetStats,model,'reopened-target');
    const preserved=verifyProtected(target.raw,reopened,cfg,m),movie=localFile(p,outputLimit,'actual grained movie');
    return {pass:true,movie,report:{format:'auteur.grain-continuity-proof/1',status:'verified-local',title:cfg.title,
      source:{cleanReference:A.identity,grainReference:B.identity,cleanTarget:target.identity},
      model:{family:'separable-luma-only-ar1-in-rgb-code-values',strengthAtLuma:model.levels.map((y,i)=>[y,R(model.strength[i])]),
        correlationX:R(model.axes[0]),correlationY:R(model.axes[1]),correlationTime:R(model.axes[2]),seed:cfg.seed},
      proof:{learn:{window:cfg.learn,observed:training.map(displayStat)},heldOut:{window:cfg.heldOut,observed:withheld.map(displayStat)},
        actualTarget:{window:cfg.target.check,observed:targetStats.map(displayStat)},...preserved,limitedChannelHeadroomPixels:built.clipped},
      temporalResetFrames:cfg.target.cuts,protectedBoxes:cfg.target.protect,
      output:{file:outName,sha256:sha(movie),bytes:movie.length,rate:cfg.clock.rate,frames:cfg.target.frames,raster:cfg.raster,
        encoding:'full-rgb',transfer:cfg.transfer,frameListSha256:sha(Buffer.from(rows.join('\n')+'\n'))},
      visualQualityVerified:null,gameVerified:null}};
  }catch(e){
    if(e instanceof Rejection)return {pass:false,report:{format:'auteur.grain-continuity-proof/1',status:'blocked',reason:e.message,details:e.details,
      output:null,visualQualityVerified:null,gameVerified:null}};
    throw e;
  }finally{rmSync(dir,{force:true,recursive:true});}
}

function run(){
  const av=process.argv.slice(2);
  need(av.length===4&&av[0]==='--spec'&&av[2]==='--out',
    'usage: node tools/post/grain-continuity.mjs --spec grain.json --out fresh-directory');
  const settings=realpathSync(av[1]),root=dirname(settings),out=resolve(av[3]);
  need(!existsSync(out),'output must be a new directory');
  const spec=decodeReviewJSON(localFile(settings,256*1024,'manifest')),r=grainContinuity(spec,(name,max)=>{
    const p=realpathSync(join(root,...name.split('/'))),scope=relative(root,p);
    need(scope&&!isAbsolute(scope)&&scope!=='..'&&!scope.startsWith('..'+sep),'source resolves outside manifest directory');
    return localFile(p,max,'local source MOV');
  });
  if(!r.pass){console.log(JSON.stringify(r.report,null,2));process.exitCode=2;return;}
  mkdirSync(out,{mode:0o700});
  try{
    writeFileSync(join(out,r.report.output.file),r.movie,{flag:'wx',mode:0o600});
    writeFileSync(join(out,'grain-proof.json'),JSON.stringify(r.report,null,2)+'\n',{flag:'wx',mode:0o600});
  }catch(e){rmSync(out,{recursive:true,force:true});throw e;}
  console.log(JSON.stringify({status:r.report.status,output:r.report.output}));
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{run();}catch(e){console.error(e.message);process.exitCode=1;}
}
