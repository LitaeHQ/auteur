#!/usr/bin/env node
// Restore only fully witnessed hard 3:2 cycles. Never blend, guess, deinterlace, or interpolate rows.
import { readFileSync,writeFileSync,mkdirSync,mkdtempSync,statSync,rmSync,realpathSync,existsSync,openSync,readSync,writeSync,closeSync } from 'node:fs';
import { join,resolve,dirname,relative,isAbsolute,sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { install as makeDesk } from '../../mcp/lang/modules/pulldown_desk.mjs';
import { videoShape,sourceCheck,frameHashes } from './reopen-review-bag.mjs';
import { movColor } from './review-press.mjs';
import { decodeReviewJSON,sha } from './read-review-bag.mjs';

const need=(x,msg)=>{if(!x)throw new Error('Pulldown Desk: '+msg);};
const headers=['-hide_banner','-v','error','-nostdin'],
  mov=['-protocol_whitelist','file,pipe','-f','mov','-enable_drefs','0','-use_absolute_path','0'],
  inputLimit=128*1024*1024,outputLimit=124*1024*1024,
  terms={srgb:'iec61966-2-1',rec709:'bt709'};
const sameArray=(a,b)=>a.length===b.length&&a.every((x,i)=>x===b[i]);
class Reject extends Error{
  constructor(reason,details){super(reason);this.details=details;}
}
const gate=(ok,reason,details)=>{if(!ok)throw new Reject(reason,details);};

function proc(which,args,label){
  const r=spawnSync(which,args,{timeout:300000,maxBuffer:4<<20,windowsHide:true});
  need(!r.error&&r.status===0,label+' failed: '+String(r.error??r.stderr??'').trim().slice(0,600));return r.stdout;
}
function boundedFile(path,max,label){
  const st=statSync(path);need(st.isFile()&&st.size>0&&st.size<=max,label+' file is missing, empty or over its byte budget');return readFileSync(path);
}
const ratio=x=>typeof x==='string'&&/^[1-9]\d{0,8}\/[1-9]\d{0,8}$/.test(x)?x.split('/').map(BigInt):null;
function srcProbe(file,cfg){
  const pv=JSON.parse(proc('ffprobe',['-v','error',...mov,'-show_streams','-of','json',file],'source header').toString('utf8'));
  gate(pv.streams?.length===1,'source-is-not-one-silent-picture-track',{streams:pv.streams?.map(q=>q.codec_type)});
  const s=pv.streams[0],[w,h]=cfg.raster,n=cfg.clock.source.frames;
  const want=ratio(cfg.clock.source.rate),actual=ratio(s.avg_frame_rate),tb=ratio(s.time_base);
  const ownSAR=x=>x==null||['0:1','1:1','N/A'].includes(x);
  const zero=x=>String(x)==='0',exact=(pts,k)=>/^\d{1,15}$/.test(String(pts))&&
    BigInt(pts)*tb[0]*want[0]===BigInt(k)*want[1]*tb[1];
  gate(s.codec_type==='video'&&s.codec_name==='png'&&s.pix_fmt==='rgb24'&&s.width===w&&s.height===h&&ownSAR(s.sample_aspect_ratio)&&
    s.disposition?.attached_pic!==1&&!s.tags?.rotate&&!(s.side_data_list?.length),
    'source-is-not-upright-square-opaque-rgb8-png-in-mov',{codec:s.codec_name,pixels:s.pix_fmt,raster:[s.width,s.height]});
  gate(actual&&tb&&actual[0]*want[1]===actual[1]*want[0]&&Number(s.nb_frames)===n&&zero(s.start_pts)&&exact(s.duration_ts,n),
    'source-exact-clock-contradiction',{expected:cfg.clock.source,rate:s.avg_frame_rate,declaredFrames:s.nb_frames,first:s.start_pts});
  const order=s.field_order??'unknown',woven=cfg.source.mode==='woven-fields';
  gate(['unknown','progressive',...(woven?['tt','bb']:[])].includes(order),'unsupported-input-field-signaling',{fieldOrder:order});
  const entries='frame=best_effort_timestamp,pkt_duration,duration,width,height,pix_fmt,sample_aspect_ratio,interlaced_frame,repeat_pict,color_transfer,color_primaries,color_space,color_range,side_data_list';
  const p=JSON.parse(proc('ffprobe',['-v','error',...mov,'-select_streams','v','-show_frames','-show_entries',entries,'-of','json',file],
    'decoded source sample clock').toString('utf8'));
  const fields=p.frames;
  gate(Array.isArray(fields)&&fields.length===n,'decoded-source-clock-count-mismatch',{expected:n,decoded:fields?.length});
  for(const [i,f] of fields.entries()){
    gate(exact(f.best_effort_timestamp,i)&&exact(f.duration??f.pkt_duration,1),
      'non-cfr-source-sample',{sample:i,pts:f.best_effort_timestamp,duration:f.duration??f.pkt_duration});
    gate(f.width===w&&f.height===h&&f.pix_fmt===s.pix_fmt&&ownSAR(f.sample_aspect_ratio)&&f.repeat_pict===0&&
      (woven?f.interlaced_frame===0||f.interlaced_frame===1:f.interlaced_frame===0)&&!f.side_data_list?.length,
      'source-sample-format-changed-or-unmaterialized-repeat',{sample:i});
  }
  const colors=f=>[f.color_transfer??null,f.color_primaries??null,f.color_space??null,f.color_range??null];
  const [transfer,primaries,matrix,range]=colors(s);
  try{sourceCheck({pixelFormat:s.pix_fmt,transfer,primaries,matrix,range,frameColors:fields.map(colors)},'full-rgb',cfg.source.transfer);}
  catch{throw new Reject('source-color-signaling-contradicts-declared-sdr-transfer',{transfer,primaries,matrix,range});}
  return order==='tt'?'top-first':order==='bb'?'bottom-first':null;
}
function frameRead(fd,b,at){
  for(let i=0;i<b.length;){
    const n=readSync(fd,b,i,b.length-i,at+i);need(n>0,'short offline raw RGB read');i+=n;
  }
}
function frameWrite(fd,b){
  for(let i=0;i<b.length;){
    const n=writeSync(fd,b,i,b.length-i,null);need(n>0,'short temporary RGB write');i+=n;
  }
}
function hashFields(frame,width,height,part){
  const row=3*width;
  for(let y=0;y<height;y++)frame.copy(part[y%2],Math.floor(y/2)*row,y*row,(y+1)*row);
  return part.map(sha);
}

function topology(woven,firstLong,parity){
  let at=0;
  const groups=Array.from({length:4},(_,i)=>{
    const count=((i%2===0)===firstLong)?3:2;
    return Array.from({length:count},()=>{
      const u=at++;
      return woven?{sample:Math.floor(u/2),field:(parity+u)%2===0?'top':'bottom'}:{sample:u,field:'whole'};
    });
  });
  return {pattern:firstLong?'3:2':'2:3',fieldOrder:woven?(parity===0?'top-first':'bottom-first'):null,groups};
}
const parityIndex={top:0,bottom:1,whole:0};
const proofModel=m=>({pattern:m.pattern,fieldOrder:m.fieldOrder});
function trial(m,readbacks,range,step){
  let repeats=0;
  for(let offset=range[0];offset<range[1];offset+=step){
    for(const units of m.groups){
      const seen=new Map();
      for(const u of units){
        const index=u.sample+offset, h=readbacks[index][parityIndex[u.field]];
        if(seen.has(u.field)){
          const [i,previous]=seen.get(u.field);
          if(h!==previous)return {match:false,firstConflict:{earlier:i,later:index,field:u.field}};
          repeats++;
        }else seen.set(u.field,[index,h]);
      }
    }
  }
  return {match:true,checkedRepeatedUnits:repeats};
}
function prove(cfg,readbacks,flag){
  const woven=cfg.source.mode==='woven-fields',step=cfg.clock.sourceCycleFrames;
  const candidates=[false,true].flatMap(first=>(woven?[0,1]:[0]).map(parity=>topology(woven,first,parity)));
  const runs=[];
  for(const r of cfg.runs){
    const a=r.source[0],mid=a+step*r.learnCycles,b=r.source[1],learn=candidates.map(model=>({model,trial:trial(model,readbacks,[a,mid],step)})),
      fits=learn.filter(c=>c.trial.match);
    gate(fits.length===1,fits.length?'ambiguous-learning-phase':'no-exact-learning-phase',
      {run:r.id,source:[a,mid],candidates:learn.map(x=>({...proofModel(x.model),...x.trial}))});
    const pick=fits[0];
    gate(!flag||flag===pick.model.fieldOrder,'header-field-order-contradicts-decoded-repeat-evidence',
      {run:r.id,header:flag,actual:pick.model.fieldOrder});
    const held=trial(pick.model,readbacks,[mid,b],step);
    gate(held.match,'fixed-phase-failed-on-held-out-source',
      {run:r.id,source:[mid,b],...proofModel(pick.model),...held});
    const rivals=candidates.filter(m=>m!==pick.model).map(m=>({...proofModel(m),...trial(m,readbacks,[mid,b],step)}));
    gate(rivals.every(r=>!r.match),'held-out-source-cannot-distinguish-fixed-phase',
      {run:r.id,source:[mid,b],fixed:proofModel(pick.model),rivals});
    runs.push({r,model:pick.model,evidence:{id:r.id,...proofModel(pick.model),source:r.source,picture:r.picture,
      learn:{source:[a,mid],cycles:r.learnCycles,repeatChecks:pick.trial.checkedRepeatedUnits},
      heldOut:{source:[mid,b],cycles:r.validationCycles,repeatChecks:held.checkedRepeatedUnits,rivals},
      rejectedTrainingRivals:learn.filter(x=>x!==pick).map(x=>({...proofModel(x.model),...x.trial})),
    }});
  }
  return runs;
}
function owners(runs,cfg){
  const step=cfg.clock.sourceCycleFrames,out=[];
  for(const {r,model} of runs)for(let k=0;k<r.cycles;k++)for(const g of model.groups){
    const consumed=g.map(u=>({sample:r.source[0]+k*step+u.sample,field:u.field}));
    const first=new Map();
    for(const u of consumed)if(!first.has(u.field))first.set(u.field,u.sample);
    out.push({frame:out.length,run:r.id,owners:Object.fromEntries(first),consumed});
  }
  return out;
}
function assemble(from,raw,recs,cfg){
  const [w,h]=cfg.raster,row=3*w,sz=row*h,left=Buffer.alloc(sz),right=Buffer.alloc(sz);
  const f=openSync(from,'r');
  try{
    const o=openSync(raw,'wx',0o600);
    try{
      for(const ll of recs){
        const a=ll.owners.whole??ll.owners.top,b=ll.owners.bottom??a;
        frameRead(f,left,a*sz);
        if(b!==a){
          frameRead(f,right,b*sz);
          for(let y=1;y<h;y+=2)right.copy(left,y*row,y*row,(y+1)*row);
        }
        ll.sha256RGB=sha(left);frameWrite(o,left);
      }
    }finally{closeSync(o);}
  }finally{closeSync(f);}
}

export function restorePulldown(spec,load){
  const li=makeDesk({GtaError:Error}),plan=li.globals.pulldownDesk.plan(spec),cfg=li.local(plan);
  need(typeof load==='function','use an explicitly scoped local source loader');
  const work=mkdtempSync(join(tmpdir(),'auteur-pulldown-')),file=n=>join(work,n);
  try{
    const b=load(cfg.source.file,inputLimit);
    gate(Buffer.isBuffer(b)&&b.length>0&&b.length<=inputLimit&&sha(b)===cfg.source.sha256,
      'source-bytes-do-not-match-declared-identity',{source:cfg.source.file});
    writeFileSync(file('source.mov'),b,{flag:'wx',mode:0o600});
    const fieldFlag=srcProbe(file('source.mov'),cfg),N=cfg.clock.source.frames,[w,h]=cfg.raster,
      hz=cfg.clock.picture.rate,sz=w*h*3,whole=cfg.source.mode==='held-frames';
    proc('ffmpeg',[...headers,...mov,'-noautorotate','-i',file('source.mov'),'-map','0:v:0','-an','-sn','-dn','-fps_mode','passthrough',
      '-pix_fmt','rgb24','-threads:v','1','-f','rawvideo',file('source.rgb')],'opaque RGB source decode');
    gate(statSync(file('source.rgb')).size===N*sz,'source-rgb-size-mismatch',{expectedBytes:N*sz});
    const fd=openSync(file('source.rgb'),'r'),readbacks=[];
    try{
      const data=Buffer.alloc(sz),parts=whole?null:[Buffer.alloc(sz/2),Buffer.alloc(sz/2)];
      for(let i=0;i<N;i++){
        frameRead(fd,data,i*sz);readbacks.push(whole?[sha(data)]:hashFields(data,w,h,parts));
      }
    }finally{closeSync(fd);}
    const accepted=prove(cfg,readbacks,fieldFlag),lineage=owners(accepted,cfg);
    assemble(file('source.rgb'),file('frames.rgb'),lineage,cfg);
    const media='restored.mov',p=file(media);
    proc('ffmpeg',[...headers,'-f','rawvideo','-pixel_format','rgb24','-video_size',w+'x'+h,'-framerate',hz,
      '-i',file('frames.rgb'),'-map','0:v:0','-an','-sn','-dn','-map_metadata','-1','-fps_mode','passthrough',
      '-vf','setparams=range=pc:color_primaries=bt709:colorspace=gbr:color_trc='+terms[cfg.source.transfer],'-c:v','png','-pix_fmt','rgb24','-threads:v','1','-color_range','pc','-color_primaries','bt709','-colorspace','rgb',
      '-color_trc',terms[cfg.source.transfer],'-movflags','+write_colr','-video_track_timescale','24000',
      '-fs',String(outputLimit),'-f','mov',p],'restored PNG-in-MOV encode');
    movColor(p,cfg.source.transfer);
    const q=videoShape(p,hz,lineage.length,cfg.raster,'actual restored output');
    gate(q.codec==='png'&&q.pixelFormat==='rgb24'&&q.transfer===terms[cfg.source.transfer]&&q.primaries==='bt709',
      'restored-output-lost-its-rgb-or-transfer-tag',{codec:q.codec,pix:q.pixelFormat,transfer:q.transfer});
    sourceCheck(q,'full-rgb',cfg.source.transfer);
    const reopened=frameHashes(p,cfg.raster,'restored output independent RGB decode');
    gate(sameArray(reopened,lineage.map(l=>l.sha256RGB)),'restored-output-rgb-readback-does-not-match-row-ownership',{});
    for(const x of cfg.witnesses)gate(reopened[x.frame]===x.sha256RGB,'withheld-reference-rgb-contradicts-restored-picture',
      {frame:x.frame,observed:reopened[x.frame],expected:x.sha256RGB});
    const movie=boundedFile(p,outputLimit,'restored movie');
    return {pass:true,movie,report:{format:'auteur.pulldown-proof/1',status:'verified-local',title:cfg.title,
      source:{...cfg.source,bytes:b.length,fieldFlag},output:{
        file:media,sha256:sha(movie),bytes:movie.length,rate:hz,frames:lineage.length,raster:cfg.raster,
        encoding:'full-rgb',transfer:cfg.source.transfer,startFrame:0,endFrame:lineage.length,
      },
      clock:cfg.clock,runs:accepted.map(x=>x.evidence),lineage,
      decodedSource:true,decodedOutput:true,referenceComparisons:cfg.witnesses.map(x=>({...x,matched:true})),
      noInventedRows:true,noFrameBlending:true,noDeinterlace:true,silentSourceOnly:true,gameVerified:null}};
  }catch(e){
    if(e instanceof Reject)return {pass:false,report:{format:'auteur.pulldown-proof/1',status:'blocked',reason:e.message,details:e.details,
      output:null,gameVerified:null}};
    throw e;
  }finally{rmSync(work,{force:true,recursive:true});}
}
function cli(){
  const av=process.argv.slice(2);
  need(av.length===4&&av[0]==='--spec'&&av[2]==='--out',
    'usage: node tools/post/pulldown-desk.mjs --spec pulldown.json --out fresh-folder');
  const manifest=realpathSync(av[1]),root=dirname(manifest),target=resolve(av[3]);
  need(!existsSync(target),'output must be a new directory');
  const spec=decodeReviewJSON(boundedFile(manifest,256*1024,'manifest'));
  const run=restorePulldown(spec,(name,max)=>{
    const file=realpathSync(join(root,...name.split('/'))),scope=relative(root,file);
    need(scope&&!isAbsolute(scope)&&scope!=='..'&&!scope.startsWith('..'+sep),'source resolves outside manifest directory');
    return boundedFile(file,max,'local source');
  });
  if(!run.pass){
    console.log(JSON.stringify(run.report,null,2));process.exitCode=2;return;
  }
  mkdirSync(target,{mode:0o700});
  try{
    writeFileSync(join(target,run.report.output.file),run.movie,{flag:'wx',mode:0o600});
    writeFileSync(join(target,'pulldown-proof.json'),JSON.stringify(run.report,null,2)+'\n',{flag:'wx',mode:0o600});
  }catch(e){rmSync(target,{recursive:true,force:true});throw e;}
  console.log(JSON.stringify({status:run.report.status,output:run.report.output,runs:run.report.runs.map(r=>r.id)}));
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{cli();}catch(e){console.error(e.message);process.exitCode=1;}
}
