#!/usr/bin/env node
// Render exact native-clock opaque end-credit words, then independently read them back.
import { readFileSync,writeFileSync,mkdirSync,mkdtempSync,statSync,rmSync,realpathSync,existsSync,openSync,readSync,closeSync } from 'node:fs';
import { join,resolve,dirname,relative,isAbsolute,sep } from 'node:path';
import { fileURLToPath,pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { install as makeRoll,eligibleText } from '../../mcp/lang/modules/credit_roll_bench.mjs';
import { videoShape,sourceCheck } from '../post/reopen-review-bag.mjs';
import { movColor } from '../post/review-press.mjs';
import { decodeReviewJSON,sha } from '../post/read-review-bag.mjs';

const need=(x,msg)=>{if(!x)throw new Error('Credit Roll Bench: '+msg);};
class Rejection extends Error{constructor(reason,details){super(reason);this.details=details;}}
const gate=(ok,reason,details)=>{if(!ok)throw new Rejection(reason,details);};
const headers=['-hide_banner','-v','error','-nostdin'],
  mov=['-protocol_whitelist','file,pipe','-f','mov','-enable_drefs','0','-use_absolute_path','0'],
  renderer=fileURLToPath(new URL('./render-credit-roll.py',import.meta.url)),
  outputLimit=124*1024*1024;
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const json=o=>Buffer.from(JSON.stringify(o,null,2)+'\n');
const nfc=x=>x.replace(/\s+/gu,' ').trim().normalize('NFC');
function cmd(c,args,label,budget=2<<20,input){
  const r=spawnSync(c,args,{timeout:85000,maxBuffer:budget,input,windowsHide:true});
  need(!r.error&&r.status===0,label+' failed: '+String(r.error??r.stderr??'').trim().slice(0,600));return r.stdout;
}
function bytes(p,max,which){
  const s=statSync(p);need(s.isFile()&&s.size>=1&&s.size<=max,which+' is missing, empty, or too large');return readFileSync(p);
}
function checkedLoad(spec,which,read,budget){
  const b=read(spec.file,budget);
  gate(Buffer.isBuffer(b)&&b.length>0&&b.length<=budget&&sha(b)===spec.sha256,'font-or-wording-digest-mismatch',{role:which});
  return b;
}
function approval(data,rows){
  const A=decodeReviewJSON(data);
  gate(Object.keys(A).every(k=>['format','rows'].includes(k))&&A.format==='auteur.approved-credit-roster/1'&&Array.isArray(A.rows)&&A.rows.length===rows.length,
    'separate-wording-approval-does-not-cover-every-credit-row',{});
  for(const [i,y] of A.rows.entries()){
    gate(y&&typeof y==='object'&&!Array.isArray(y)&&Object.keys(y).length===3&&
      y.id===rows[i].id&&eligibleText(y.role)&&eligibleText(y.name),'approved-order-or-wording-record-is-invalid',{index:i});
  }
  return A.rows;
}
function readFrame(fd,b,pos){
  for(let n=0;n<b.length;){
    const c=readSync(fd,b,n,b.length-n,pos+n);need(c>0,'short native RGB credit frame');n+=c;
  }
}
function layoutAndPixels(cfg,font,work){
  const input=work('spec.json'),f=work('font.ttf'),raw=work('rendered.rgb'),layout=work('layout.json');
  writeFileSync(input,json(cfg),{flag:'wx',mode:0o600});writeFileSync(f,font,{flag:'wx',mode:0o600});
  const r=spawnSync('python',[renderer,input,f,raw,layout],{timeout:85000,maxBuffer:2<<20,windowsHide:true});
  if(r.status===2){
    let d;
    try{d=JSON.parse(r.stdout.toString('utf8'));}catch{}
    gate(d&&typeof d.reason==='string'&&d.reason.length<=110,'credit-layout-renderer-rejected',{});
    throw new Rejection(d.reason,d.details);
  }
  need(!r.error&&r.status===0,'offline FreeType render failed: '+String(r.error??r.stderr??'').trim().slice(0,600));
  const l=decodeReviewJSON(bytes(layout,256*1024,'actual font layout'));
  need(eq(l.raster,cfg.raster)&&l.frames===cfg.clock.frames&&l.rows.length===cfg.rows.length&&
    l.rows.every((x,i)=>x.id===cfg.rows[i].id&&Array.isArray(x.witnessFrames)&&x.witnessFrames.length===2),'credit layout reader changed exact plan');
  const [w,h]=cfg.raster;
  need(statSync(raw).size===w*h*3*cfg.clock.frames,'actual FreeType RGB render byte count differs');
  return {raw,layout:l};
}
function movie(cfg,raw,p){
  const [w,h]=cfg.raster,[rateScale]=cfg.clock.rate.split('/');
  cmd('ffmpeg',[...headers,'-f','rawvideo','-pixel_format','rgb24','-video_size',w+'x'+h,'-framerate',cfg.clock.rate,
    '-i',raw,'-map','0:v:0','-an','-sn','-dn','-map_metadata','-1','-map_chapters','-1','-fps_mode','passthrough',
    '-fflags','+bitexact','-flags:v','+bitexact','-vf','setparams=range=pc:color_primaries=bt709:colorspace=gbr:color_trc=iec61966-2-1','-c:v','png','-pix_fmt','rgb24','-threads:v','1',
    '-color_range','pc','-color_primaries','bt709','-colorspace','rgb','-color_trc','iec61966-2-1',
    '-movflags','+write_colr','-video_track_timescale',rateScale,'-fs',String(outputLimit),'-f','mov',p],'native opaque credits MOV');
  movColor(p,'srgb');
}
function decode(cfg,rendered,clip,opened){
  const [w,h]=cfg.raster,sz=w*h*3,S=cfg.clock.frames,q=videoShape(clip,cfg.clock.rate,S,cfg.raster,'actual credit roll',560);
  gate(q.codec==='png'&&q.pixelFormat==='rgb24'&&q.transfer==='iec61966-2-1'&&q.primaries==='bt709',
    'delivered-credit-movie-is-not-opaque-native-rgb',{codec:q.codec,pix:q.pixelFormat});
  sourceCheck(q,'full-rgb','srgb');
  cmd('ffmpeg',[...headers,...mov,'-noautorotate','-i',clip,'-map','0:v:0','-an','-sn','-dn','-fps_mode','passthrough',
    '-pix_fmt','rgb24','-threads:v','1','-f','rawvideo',opened],'independent native credit picture decode');
  need(statSync(opened).size===S*sz,'independent credit image byte count changed');
  const A=Buffer.alloc(sz),B=Buffer.alloc(sz),[l,t,r,b]=cfg.safe,hashes=[];
  const from=openSync(rendered,'r');
  try{
    const received=openSync(opened,'r');
    try{
      for(let f=0;f<S;f++){
        readFrame(from,A,f*sz);readFrame(received,B,f*sz);
        gate(B.equals(A),'reopened-credit-picture-differs-from-rendered-pixels',{frame:f});
        const isBlank=f<cfg.design.headBlank||f>=S-cfg.design.tailBlank;
        for(let y=0;y<h;y++)for(let x=0;x<w;x++){
          const p=3*(y*w+x);
          if((isBlank||x<l||x>=r||y<t||y>=b)&&(B[p]||B[p+1]||B[p+2]))
            throw new Rejection('reopened-ink-outside-safe-aperture-or-blank-leader',{frame:f,pixel:[x,y]});
        }
        hashes.push(sha(B));
      }
    }finally{closeSync(received);}
  }finally{closeSync(from);}
  return hashes;
}
function pgm(frame,w,h,box){
  const [x0,y0,x1,y1]=box,pad=6,scale=3,bw=x1-x0,bh=y1-y0,
    ww=(bw+2*pad)*scale,hh=(bh+2*pad)*scale,
    b=Buffer.alloc(ww*hh,255);
  gate(Number.isSafeInteger(bw)&&Number.isSafeInteger(bh)&&x0>=0&&y0>=0&&x1<=w&&y1<=h&&bw>=1&&bh>=1,
    'actual-ocr-crop-does-not-fit-native-raster',{box,raster:[w,h]});
  let n=0,touchedMin=bw;
  for(let j=0;j<bh;j++)for(let i=0;i<bw;i++){
    const p=frame[3*((y0+j)*w+x0+i)];
    if(p){n++;touchedMin=Math.min(touchedMin,i);}
    const x=(i+pad)*scale,y=(j+pad)*scale,value=255-p;
    for(let o=0;o<scale;o++)b.fill(value,(y+o)*ww+x,(y+o)*ww+x+scale);
  }
  gate(n>=14&&touchedMin<bw,'independent-credit-witness-has-no-readable-ink',{box,litPixels:n});
  return Buffer.concat([Buffer.from('P5\n'+ww+' '+hh+'\n255\n'),b]);
}
function evidence(cfg,layout,opened,approved){
  const [w,h]=cfg.raster,sz=w*h*3,R=Buffer.alloc(sz),fd=openSync(opened,'r');
  const evidence=[];
  try{
    for(const [k,row] of layout.rows.entries()){
      const proof={id:row.id,fullyVisible:row.fullyVisible,observations:[]};
      for(const frame of row.witnessFrames){
        gate(frame>=row.fullyVisible[0]&&frame<row.fullyVisible[1],
          'independent-ocr-frame-not-inside-true-safe-dwell',{id:row.id,frame,span:row.fullyVisible});
        const slide=cfg.safe[3]-(frame-cfg.design.headBlank+1)*cfg.design.speedPx;
        readFrame(fd,R,frame*sz);
        const observed={frame};
        for(const field of ['role','name']){
          const [l,t,r,b]=row.inkOnRibbon[field],box=[l,t+slide,r,b+slide],ocr=pgm(R,w,h,box);
          // Independent OCR from the *reopened delivered picture*, not the typesetter text or raw ribbon.
          const text=nfc(cmd('tesseract',['stdin','stdout','-l','eng','--psm','7','--dpi','216'],
            'independent received credit OCR',1<<20,ocr).toString('utf8'));
          gate(text===approved[k][field],'independent-rendered-credit-disagrees-with-approved-wording',
            {id:row.id,frame,field,expected:approved[k][field],observed:text,crop:box});
          observed[field]={receivedText:text,nativeInk:box};
        }
        proof.observations.push(observed);
      }
      gate(cfg.rows[k].role===approved[k].role&&cfg.rows[k].name===approved[k].name,
        'authored-credit-text-differs-even-though-ocr-cannot-distinguish-it',{id:row.id});
      evidence.push(proof);
    }
  }finally{closeSync(fd);}
  return evidence;
}
function timeline(cfg,textChecks){
  const [n,d]=cfg.clock.rate.split('/').map(Number),fps=n/d,rt=x=>({OTIO_SCHEMA:'RationalTime.1',rate:fps,value:x});
  const range=(from,length)=>({OTIO_SCHEMA:'TimeRange.1',start_time:rt(from),duration:rt(length)});
  const base=(type,name,source_range=null,metadata={})=>({OTIO_SCHEMA:type,name,source_range,metadata,effects:[],markers:[],enabled:true});
  const whole=range(0,cfg.clock.frames),ref={OTIO_SCHEMA:'ExternalReference.1',name:'Native opaque credit roll',available_range:whole,
    available_image_bounds:null,metadata:{},target_url:'credit-roll.mov'};
  const clip={...base('Clip.2','Credits',whole),media_references:{DEFAULT_MEDIA:ref},active_media_reference_key:'DEFAULT_MEDIA'};
  clip.markers=textChecks.map(x=>({OTIO_SCHEMA:'Marker.2',name:x.id,comment:'Full measured credit visibility window',color:'GREEN',
    marked_range:range(x.fullyVisible[0],x.fullyVisible[1]-x.fullyVisible[0]),metadata:{auteur:{readFrames:x.observations.map(o=>o.frame)}}}));
  const track={...base('Track.1','Native call-out review'),kind:'Video',children:[clip]};
  return {OTIO_SCHEMA:'Timeline.1',name:cfg.title,global_start_time:rt(0),
    metadata:{auteur:{format:'auteur.credit-roll-review/1',rate:cfg.clock.rate,frames:cfg.clock.frames,measuredTextReadback:true}},
    tracks:{...base('Stack.1','Credit roll review'),children:[track]}};
}
export function creditRollBench(spec,load){
  const lib=makeRoll({GtaError:Error}),plan=lib.globals.creditRollBench.plan(spec),cfg=lib.local(plan);
  need(typeof load==='function','use an explicitly scoped local font/approval reader');
  const dir=mkdtempSync(join(tmpdir(),'auteur-credit-roll-')),p=n=>join(dir,n);
  try{
    const font=checkedLoad(cfg.font,'font',load,16*1024*1024),approved=approval(checkedLoad(cfg.approved,'wording-approval',load,256*1024),cfg.rows);
    const generated=layoutAndPixels(cfg,font,p),path=p('roll.mov'),opened=p('opened.rgb');
    movie(cfg,generated.raw,path);
    const hashes=decode(cfg,generated.raw,path,opened);
    const text=evidence(cfg,generated.layout,opened,approved),media=bytes(path,outputLimit,'actual credit roll');
    const doc=json(timeline(cfg,text));
    return {pass:true,media,doc,report:{format:'auteur.credit-roll-proof/1',status:'verified-local',title:cfg.title,clock:cfg.clock,safe:cfg.safe,raster:cfg.raster,
      sourceFont:cfg.font,sourceApprovedWording:cfg.approved,letterReadback:text,
      proof:{exactNativeRGBFrames:hashes.length,nativeFrameListSHA256:sha(Buffer.from(hashes.join('\n')+'\n')),
        allPixelsOutsideSafeApertureBlack:true,blackLeader:cfg.design.headBlank,blackTail:cfg.design.tailBlank},
      output:{film:{file:'credit-roll.mov',sha256:sha(media),bytes:media.length},review:{file:'credits-review.otio',sha256:sha(doc),bytes:doc.length}},
      recipientCreditAttributionVerified:null,subjectiveReadabilityVerified:null,gameVerified:null}};
  }catch(e){
    if(e instanceof Rejection)return {pass:false,report:{format:'auteur.credit-roll-proof/1',status:'blocked',reason:e.message,details:e.details,
      output:null,recipientCreditAttributionVerified:null,subjectiveReadabilityVerified:null,gameVerified:null}};
    throw e;
  }finally{rmSync(dir,{force:true,recursive:true});}
}
function main(){
  const av=process.argv.slice(2);
  need(av.length===4&&av[0]==='--spec'&&av[2]==='--out',
    'usage: node tools/bench/credit-roll-bench.mjs --spec credits.json --out fresh-directory');
  const manifest=realpathSync(av[1]),root=dirname(manifest),out=resolve(av[3]);
  need(!existsSync(out),'output must be a new directory');
  const s=decodeReviewJSON(bytes(manifest,256*1024,'manifest'));
  const r=creditRollBench(s,(name,max)=>{
    const p=realpathSync(join(root,...name.split('/'))),scope=relative(root,p);
    need(scope&&!isAbsolute(scope)&&scope!=='..'&&!scope.startsWith('..'+sep),'font or wording resolves outside manifest directory');
    return bytes(p,max,'local source asset');
  });
  if(!r.pass){console.log(JSON.stringify(r.report,null,2));process.exitCode=2;return;}
  mkdirSync(out,{mode:0o700});
  try{
    writeFileSync(join(out,r.report.output.film.file),r.media,{flag:'wx',mode:0o600});
    writeFileSync(join(out,r.report.output.review.file),r.doc,{flag:'wx',mode:0o600});
    writeFileSync(join(out,'credit-proof.json'),json(r.report),{flag:'wx',mode:0o600});
  }catch(e){rmSync(out,{recursive:true,force:true});throw e;}
  console.log(JSON.stringify({status:r.report.status,output:r.report.output,receivedRows:r.report.letterReadback.length}));
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{main();}catch(e){console.error(e.message);process.exitCode=1;}
}
