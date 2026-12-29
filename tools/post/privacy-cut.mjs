#!/usr/bin/env node
// Produce a new canonical silent picture stream from exact opaque replacements only.
import { readFileSync,writeFileSync,mkdirSync,mkdtempSync,statSync,rmSync,realpathSync,existsSync,openSync,readSync,writeSync,closeSync } from 'node:fs';
import { join,resolve,dirname,relative,isAbsolute,sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { install as makeCut } from '../../mcp/lang/modules/privacy_cut.mjs';
import { videoShape,sourceCheck } from './reopen-review-bag.mjs';
import { movColor } from './review-press.mjs';
import { decodeReviewJSON,sha } from './read-review-bag.mjs';

const need=(x,msg)=>{if(!x)throw new Error('Privacy Cut: '+msg);};
class Rejection extends Error{constructor(reason,details){super(reason);this.details=details;}}
const gate=(ok,reason,details)=>{if(!ok)throw new Rejection(reason,details);};
const headers=['-hide_banner','-v','error','-nostdin'],
  mov=['-protocol_whitelist','file,pipe','-f','mov','-enable_drefs','0','-use_absolute_path','0'],
  inputLimit=86*1024*1024,outputLimit=124*1024*1024,
  tags={srgb:'iec61966-2-1',rec709:'bt709'};
function cmd(c,args,label,budget=2<<20){
  const r=spawnSync(c,args,{timeout:300000,maxBuffer:budget,windowsHide:true});
  need(!r.error&&r.status===0,label+' failed: '+String(r.error??r.stderr??'').trim().slice(0,600));return r.stdout;
}
function bytes(p,max,which){
  const s=statSync(p);need(s.isFile()&&s.size>=1&&s.size<=max,which+' is missing, empty, or too large');return readFileSync(p);
}
function inventory(p,label){
  return JSON.parse(cmd('ffprobe',['-v','error',...mov,'-show_streams','-show_format','-show_chapters',
    '-of','json',p],label).toString('utf8'));
}
function cleanDelivery(p){
  const j=inventory(p,'independent delivered stream inventory'),s=j.streams?.[0];
  const formatKeys=Object.keys(j.format?.tags??{}),streamKeys=Object.keys(s?.tags??{});
  const inFormat=new Set(['major_brand','minor_version','compatible_brands','encoder']);
  const inStream=new Set(['language','handler_name','vendor_id','encoder']);
  gate(j.streams?.length===1&&s.codec_type==='video'&&s.codec_name==='png'&&s.pix_fmt==='rgb24'&&
    j.chapters?.length===0&&!s.side_data_list?.length&&!s.disposition?.attached_pic&&
    formatKeys.every(k=>inFormat.has(k))&&streamKeys.every(k=>inStream.has(k)),
    'received-movie-has-extra-streams-metadata-or-does-not-use-the-opaque-profile',{
      streams:j.streams?.map(x=>x.codec_type),chapters:j.chapters?.length,
      unexpectedFormatTagNames:formatKeys.filter(k=>!inFormat.has(k)),unexpectedStreamTagNames:streamKeys.filter(k=>!inStream.has(k)),
    });
}
function readFrame(fd,b,pos){
  for(let n=0;n<b.length;){
    const c=readSync(fd,b,n,b.length-n,pos+n);need(c>0,'short decoded RGB frame');n+=c;
  }
}
function writeFrame(fd,b){
  for(let n=0;n<b.length;){
    const c=writeSync(fd,b,n,b.length-n,null);need(c>0,'short opaque RGB frame');n+=c;
  }
}
function rawDecode(path,raw,cfg,label){
  const [w,h]=cfg.raster;
  cmd('ffmpeg',[...headers,...mov,'-noautorotate','-i',path,'-map','0:v:0','-an','-sn','-dn','-fps_mode','passthrough',
    '-pix_fmt','rgb24','-threads:v','1','-f','rawvideo',raw],label);
  gate(statSync(raw).size===w*h*3*cfg.clock.frames,'decoded-native-frame-count-or-raster-differs',{role:label});
}
function localSource(cfg,s,role,path,load){
  const b=load(s.file,inputLimit);
  gate(Buffer.isBuffer(b)&&b.length>0&&b.length<=inputLimit&&sha(b)===s.sha256,
    'source-or-witness-digest-mismatch',{role});
  const f=path(role+'.mov'),raw=path(role+'.rgb');
  writeFileSync(f,b,{flag:'wx',mode:0o600});
  const i=inventory(f,'source/witness track inventory');
  if(role==='witness')gate(i.streams?.length===1&&i.streams[0].codec_type==='video'&&i.chapters?.length===0,
    'witness-must-be-single-native-picture-track',{roles:i.streams?.map(x=>x.codec_type)});
  const q=videoShape(f,cfg.clock.rate,cfg.clock.frames,cfg.raster,role);
  gate(q.codec==='png'&&q.pixelFormat==='rgb24','source-or-witness-must-be-native-lossless-rgb24-png',{role,codec:q.codec,pix:q.pixelFormat});
  sourceCheck(q,'full-rgb',cfg.transfer);
  rawDecode(f,raw,cfg,role+' native RGB decode');
  return {raw,identity:{...s,bytes:b.length},inputStreamKinds:i.streams.map(x=>x.codec_type),inputChapters:i.chapters?.length??0};
}
function activeRects(cfg,frame){
  const [w,h]=cfg.raster,out=[];
  for(const [j,t] of cfg.tracks.entries()){
    if(frame<t.fromFrame||frame>=t.toFrame)continue;
    const k=t.keys,hi=k.findIndex(x=>x.frame>=frame),
      after=k[hi],before=hi===0?k[0]:k[hi-1],span=Math.max(1,after.frame-before.frame),
      step=frame-before.frame,p=t.paddingPx*span,
      d=before.rect.map((a,i)=>a*(span-step)+after.rect[i]*step);
    // Integer numerator/denominator edges avoid a false extra pixel on integral interpolants.
    const left=Math.max(0,Math.floor((d[0]-p)/span)),top=Math.max(0,Math.floor((d[1]-p)/span)),
      right=Math.min(w,Math.ceil((d[2]+p)/span)),bottom=Math.min(h,Math.ceil((d[3]+p)/span));
    out.push({j,id:t.id,rect:[left,top,right,bottom]});
  }
  return out;
}
function compileMask(cfg,frame,mask,integral){
  const [w,h]=cfg.raster,who=activeRects(cfg,frame);
  mask.fill(0);
  integral.fill(0);
  for(const o of who){
    const [l,t,r,b]=o.rect,k=1<<o.j;
    for(let y=t;y<b;y++)for(let x=l;x<r;x++)mask[y*w+x]|=k;
  }
  let covered=0;
  const stride=w+1;
  for(let y=0;y<h;y++){
    let count=0;
    for(let x=0;x<w;x++){
      if(mask[y*w+x]){count++;covered++;}
      integral[(y+1)*stride+x+1]=integral[y*stride+x+1]+count;
    }
  }
  gate(100*covered<=cfg.policy.maxRedactionPct*w*h,'authored-opaque-cover-exceeds-area-budget',
    {frame,covered,raster:cfg.raster,maxRedactionPct:cfg.policy.maxRedactionPct});
  return {covered,who};
}
function within(i,w,h,border,integral){
  const x=i%w,y=Math.floor(i/w),l=Math.max(0,x-border),r=Math.min(w,x+border+1),
    t=Math.max(0,y-border),b=Math.min(h,y+border+1),n=w+1;
  return integral[b*n+r]-integral[b*n+l]-integral[t*n+r]+integral[t*n+l]===(b-t)*(r-l);
}
function apply(cfg,source,witness,raw){
  const [w,h]=cfg.raster,n=w*h,size=3*n,F=cfg.policy.fillCode,sourceRGB=Buffer.alloc(size),flags=Buffer.alloc(size),
    mask=new Uint16Array(n),integral=new Uint32Array((w+1)*(h+1)),frames=[];
  let needPixels=0,protectPixels=0,changedPixels=0;
  const fa=openSync(source,'r');
  try{
    const fb=openSync(witness,'r');
    try{
      const out=openSync(raw,'wx',0o600);
      try{
        for(let f=0;f<cfg.clock.frames;f++){
          const {covered,who}=compileMask(cfg,f,mask,integral);
          readFrame(fa,sourceRGB,f*size);readFrame(fb,flags,f*size);
          const supported=new Int32Array(cfg.tracks.length);let must=0,safe=0,changed=0;
          for(let p=0;p<n;p++){
            const j=3*p,r=flags[j],g=flags[j+1],b=flags[j+2],z=mask[p];
            const info=()=>({frame:f,pixel:[p%w,Math.floor(p/w)]});
            if((r!==0&&r!==255)||(g!==0&&g!==255)||(b!==0&&b!==255))
              throw new Rejection('witness-is-not-native-binary-role-rgb',info());
            if(b)throw new Rejection('spatial-witness-marks-unresolved-content',info());
            if(r&&g)throw new Rejection('witness-requires-both-preserving-and-removing-a-pixel',info());
            if(r){
              must++;
              if(!z)throw new Rejection('required-pixel-escapes-opaque-track',info());
              if(!within(p,w,h,cfg.policy.borderPx,integral))
                throw new Rejection('covered-witness-pixel-lacks-required-border',info());
              for(const q of who)if(z&(1<<q.j))supported[q.j]++;
            }
            if(g){
              safe++;
              if(z)throw new Rejection('opaque-track-covers-protected-pixel',info());
            }
            if(z){
              if(sourceRGB[j]!==F||sourceRGB[j+1]!==F||sourceRGB[j+2]!==F)changed++;
              sourceRGB[j]=F;sourceRGB[j+1]=F;sourceRGB[j+2]=F;
            }
          }
          gate(safe>=32,'insufficient-protected-control-witness-at-frame',{frame:f,protectedPixels:safe});
          for(const q of who)gate(supported[q.j]>=4,'active-zone-has-no-matching-required-witness',
            {frame:f,track:q.id,matchingPixels:supported[q.j]});
          needPixels+=must;protectPixels+=safe;changedPixels+=changed;
          frames.push({frame:f,opaquePixels:covered,requiredWitnessPixels:must,protectedWitnessPixels:safe,changedPixels:changed,sha256RGB:sha(sourceRGB)});
          writeFrame(out,sourceRGB);
        }
      }finally{closeSync(out);}
    }finally{closeSync(fb);}
  }finally{closeSync(fa);}
  gate(needPixels>0,'no-required-witness-was-present',{});
  return {frames,needPixels,protectPixels,changedPixels};
}
function render(cfg,raw,p){
  const [w,h]=cfg.raster,[rateScale]=cfg.clock.rate.split('/');
  cmd('ffmpeg',[...headers,'-f','rawvideo','-pixel_format','rgb24','-video_size',w+'x'+h,'-framerate',cfg.clock.rate,
    '-i',raw,'-map','0:v:0','-an','-sn','-dn','-map_metadata','-1','-map_chapters','-1','-fps_mode','passthrough',
    '-fflags','+bitexact','-flags:v','+bitexact','-vf','setparams=range=pc:color_primaries=bt709:colorspace=gbr:color_trc='+tags[cfg.transfer],'-c:v','png','-pix_fmt','rgb24','-threads:v','1',
    '-color_range','pc','-color_primaries','bt709','-colorspace','rgb','-color_trc',tags[cfg.transfer],
    '-movflags','+write_colr','-video_track_timescale',rateScale,'-fs',String(outputLimit),'-f','mov',p],'canonical silent opaque MOV render');
  movColor(p,cfg.transfer);
}
function verifyDecode(cfg,proposal,opened,raw){
  cleanDelivery(proposal);
  const a=videoShape(proposal,cfg.clock.rate,cfg.clock.frames,cfg.raster,'actual redacted MOV');
  gate(a.codec==='png'&&a.pixelFormat==='rgb24'&&a.transfer===tags[cfg.transfer]&&a.primaries==='bt709',
    'delivered-opaque-rgb-or-sdr-tag-is-not-exact',{codec:a.codec,pixels:a.pixelFormat,transfer:a.transfer});
  sourceCheck(a,'full-rgb',cfg.transfer);
  rawDecode(proposal,opened,cfg,'independent clean carrier RGB decode');
  const [w,h]=cfg.raster,n=3*w*h,U=Buffer.alloc(n),V=Buffer.alloc(n),mask=new Uint16Array(w*h),S=new Uint32Array((w+1)*(h+1));
  const fa=openSync(raw,'r');
  try{
    const fb=openSync(opened,'r');
    try{
      for(let f=0;f<cfg.clock.frames;f++){
        readFrame(fa,U,f*n);readFrame(fb,V,f*n);
        if(!U.equals(V)){
          compileMask(cfg,f,mask,S);
          const idx=U.findIndex((v,i)=>V[i]!==v),p=Math.floor(idx/3);
          throw new Rejection(mask[p]?'delivered-picture-has-nonopaque-fill-or-residual-source-pixels':'delivered-picture-modifies-unmasked-context',
            {frame:f,pixel:[p%w,Math.floor(p/w)]});
        }
      }
    }finally{closeSync(fb);}
  }finally{closeSync(fa);}
}
export function privacyCut(spec,load,received){
  const li=makeCut({GtaError:Error}),plan=li.globals.privacyCut.plan(spec),cfg=li.local(plan);
  need(typeof load==='function','use an explicitly scoped local source loader');
  const work=mkdtempSync(join(tmpdir(),'auteur-privacy-cut-')),p=n=>join(work,n);
  try{
    const original=localSource(cfg,cfg.source,'source',p,load),witness=localSource(cfg,cfg.witness,'witness',p,load);
    const raw=p('plan.rgb'),auth=apply(cfg,original.raw,witness.raw,raw),movie=p('new.mov');
    render(cfg,raw,movie);
    const canonical=bytes(movie,outputLimit,'actual canonical redacted MOV'),d=received??canonical;
    const incoming=received?p('received.mov'):movie;
    if(received){
      gate(Buffer.isBuffer(received)&&received.length>0&&received.length<=outputLimit,'received-movie-size-is-outside-scope',{});
      writeFileSync(incoming,received,{flag:'wx',mode:0o600});
    }
    verifyDecode(cfg,incoming,p('reopened.rgb'),raw);
    gate(d.equals(canonical),'received-movie-is-not-canonical-even-though-visible-picture-matches',
      {canonicalSHA256:sha(canonical),receivedSHA256:sha(d)});
    return {pass:true,movie:d,report:{format:'auteur.privacy-cut-proof/1',status:'verified-local',title:cfg.title,clock:cfg.clock,raster:cfg.raster,
      policy:cfg.policy,original:original.identity,spatialWitness:witness.identity,
      droppedSourceStreamTypes:original.inputStreamKinds.filter(x=>x!=='video'),droppedSourceChapters:original.inputChapters,
      checks:{knownRequiredPixels:auth.needPixels,protectedWitnessPixels:auth.protectPixels,changedPixels:auth.changedPixels,
        nativeFramesCompared:auth.frames.length,frameEvidence:auth.frames,opaqueReplacementExact:true,
        unchangedOutsideMask:true,oneSilentRGBTrack:true,receivedContainerCanonical:true},
      output:{file:'for-review/silent-redacted.mov',sha256:sha(d),bytes:d.length,transfer:cfg.transfer},
      unmarkedSensitiveContentVerified:null,spokenContentVerified:null,gameVerified:null}};
  }catch(e){
    if(e instanceof Rejection)return {pass:false,report:{format:'auteur.privacy-cut-proof/1',status:'blocked',reason:e.message,details:e.details,
      output:null,unmarkedSensitiveContentVerified:null,gameVerified:null}};
    throw e;
  }finally{rmSync(work,{force:true,recursive:true});}
}
function main(){
  const av=process.argv.slice(2);
  need(av.length===4&&av[0]==='--spec'&&['--out','--verify'].includes(av[2]),
    'usage: node tools/post/privacy-cut.mjs --spec manifest.json --out fresh-directory | --verify received.mov');
  const manifest=realpathSync(av[1]),root=dirname(manifest),out=resolve(av[3]),verify=av[2]==='--verify';
  need(verify||!existsSync(out),'output must be a new directory');
  const spec=decodeReviewJSON(bytes(manifest,256*1024,'manifest')),received=verify?bytes(out,outputLimit,'received MOV'):undefined;
  const r=privacyCut(spec,(name,max)=>{
    const p=realpathSync(join(root,...name.split('/'))),scope=relative(root,p);
    need(scope&&!isAbsolute(scope)&&scope!=='..'&&!scope.startsWith('..'+sep),'source resolves outside its manifest directory');
    return bytes(p,max,'local source MOV');
  },received);
  if(!r.pass||verify){
    console.log(JSON.stringify(r.report,null,2));if(!r.pass)process.exitCode=2;return;
  }
  mkdirSync(out,{mode:0o700});
  try{
    mkdirSync(join(out,'for-review'),{mode:0o700});
    writeFileSync(join(out,...r.report.output.file.split('/')),r.movie,{flag:'wx',mode:0o600});
    writeFileSync(join(out,'keep-local-proof.json'),JSON.stringify(r.report,null,2)+'\n',{flag:'wx',mode:0o600});
  }catch(e){rmSync(out,{recursive:true,force:true});throw e;}
  console.log(JSON.stringify({status:r.report.status,output:r.report.output,proof:'keep-local-proof.json'}));
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  try{main();}catch(e){console.error(e.message);process.exitCode=1;}
}
