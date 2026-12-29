#!/usr/bin/env node
// Native picture variants in an exclusive QuickTime track group, with actual receiver proof.
import { readFileSync,writeFileSync,mkdirSync,mkdtempSync,statSync,rmSync,realpathSync,existsSync,openSync,readSync,closeSync } from 'node:fs';
import { join,resolve,dirname,relative,isAbsolute,sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { install as makePlan } from '../../mcp/lang/modules/picture_alternates.mjs';
import { decodeReviewJSON,sha } from './read-review-bag.mjs';

const need=(x,msg)=>{if(!x)throw new Error('Picture Alternates: '+msg);};
class Rejection extends Error{constructor(reason,details){super(reason);this.details=details;}}
const gate=(ok,reason,details)=>{if(!ok)throw new Rejection(reason,details);};
const headers=['-hide_banner','-v','error','-nostdin'],
  mov=['-protocol_whitelist','file,pipe','-f','mov','-enable_drefs','0','-use_absolute_path','0'],
  inputLimit=84*1024*1024,outputLimit=124*1024*1024,
  tags={srgb:'iec61966-2-1',rec709:'bt709'};
const same=(a,b)=>a.length===b.length&&a.every((x,i)=>x===b[i]);
const json=o=>Buffer.from(JSON.stringify(o,null,2)+'\n');
const digest=x=>typeof x==='string'&&/^SHA256:[a-f0-9]{64}$/.test(x);
function cmd(c,args,label,budget=2<<20){
  const r=spawnSync(c,args,{timeout:300000,maxBuffer:budget,windowsHide:true});
  need(!r.error&&r.status===0,label+' failed: '+String(r.error??r.stderr??'').trim().slice(0,600));return r.stdout;
}
function bytes(p,max,which){
  const s=statSync(p);need(s.isFile()&&s.size>=1&&s.size<=max,which+' is missing, empty, or too large');return readFileSync(p);
}
function ratio(x){return typeof x==='string'&&/^[1-9]\d{0,8}\/[1-9]\d{0,8}$/.test(x)?x.split('/').map(BigInt):null;}
function inv(p,count,label){
  const j=JSON.parse(cmd('ffprobe',['-v','error',...mov,'-show_streams','-show_format','-show_chapters',
    '-of','json',p],label+' stream inventory').toString('utf8'));
  gate(j.streams?.length===count&&j.streams.every(s=>s.codec_type==='video'&&s.codec_name==='png'&&s.pix_fmt==='rgb24'&&
    !s.side_data_list?.length&&!s.disposition?.attached_pic)&&j.chapters?.length===0,
    'not-exact-silent-png-picture-track-inventory',{role:label,types:j.streams?.map(x=>x.codec_type),expectedTracks:count});
  return j.streams;
}
const allowedSAR=x=>x==null||['0:1','1:1','N/A'].includes(x);
function exactTrack(p,s,idx,cfg,label,requireTags){
  const r=ratio(cfg.clock.rate),tb=ratio(s.time_base),av=ratio(s.avg_frame_rate),n=cfg.clock.frames,[w,h]=cfg.raster;
  const rat=(pts,f)=>/^\d{1,15}$/.test(String(pts))&&BigInt(pts)*tb[0]*r[0]===BigInt(f)*tb[1]*r[1];
  gate(av&&tb&&av[0]*r[1]===av[1]*r[0]&&rat(s.start_pts,0)&&rat(s.duration_ts,n)&&
    Number(s.nb_frames)===n&&s.width===w&&s.height===h&&allowedSAR(s.sample_aspect_ratio),
    'picture-track-native-clock-or-raster-disagrees',{role:label,rate:s.avg_frame_rate,presentFrames:s.nb_frames,raster:[s.width,s.height]});
  const unknown=x=>x==null||['unknown','unspecified','reserved'].includes(x),okColor=(f,strict)=>
    (f.color_transfer===tags[cfg.transfer]||!strict&&unknown(f.color_transfer))&&
    (f.color_primaries==='bt709'||!strict&&unknown(f.color_primaries))&&
    (['gbr','rgb'].includes(f.color_space)||unknown(f.color_space))&&(f.color_range==='pc'||unknown(f.color_range));
  gate(okColor(s,requireTags),'picture-track-color-signaling-disagrees',{role:label});
  const report=JSON.parse(cmd('ffprobe',['-v','error',...mov,'-select_streams','v:'+idx,
    '-show_frames','-show_entries','frame=best_effort_timestamp,duration,pkt_duration,width,height,pix_fmt,interlaced_frame,repeat_pict,sample_aspect_ratio,color_transfer,color_primaries,color_space,color_range',
    '-of','json',p],label+' native decoded timeline').toString('utf8'));
  gate(Array.isArray(report.frames)&&report.frames.length===n,'actual picture count disagrees for track '+label,{});
  for(const [i,f] of report.frames.entries())gate(rat(f.best_effort_timestamp,i)&&rat(f.duration??f.pkt_duration,1)&&
    f.width===w&&f.height===h&&f.pix_fmt===s.pix_fmt&&f.interlaced_frame===0&&f.repeat_pict===0&&allowedSAR(f.sample_aspect_ratio)&&okColor(f,false),
    'picture-track-variable-gap-or-decoded-format-change',{role:label,frame:i,pts:f.best_effort_timestamp});
  const ps=JSON.parse(cmd('ffprobe',['-v','error',...mov,'-select_streams','v:'+idx,
    '-show_packets','-show_data_hash','SHA256','-show_entries','packet=pts,dts,duration,data_hash,size','-of','json',p],
    label+' exact PNG sample hashes').toString('utf8')).packets;
  gate(ps?.length===n&&ps.every((f,i)=>rat(f.pts,i)&&rat(f.dts,i)&&rat(f.duration,1)&&digest(f.data_hash)&&Number(f.size)>0),
    'picture-packet-clock-or-sample-shape-disagrees',{role:label});
  return ps.map(f=>f.data_hash.slice(7));
}
function packetEq(a,b,label){
  gate(same(a,b),'mux-changed-a-picture-sample-or-its-ownership',{role:label});
}
function rawDecode(path,raw,cfg,label,idx){
  const [w,h]=cfg.raster;
  cmd('ffmpeg',[...headers,...mov,'-noautorotate','-i',path,'-map','0:v:'+idx,'-an','-sn','-dn','-fps_mode','passthrough',
    '-pix_fmt','rgb24','-threads:v','1','-f','rawvideo',raw],label+' external RGB decode');
  gate(statSync(raw).size===w*h*3*cfg.clock.frames,'decoded-picture-rgb-length-does-not-match-native-clock',{role:label});
}
function readFrame(fd,b,pos){
  for(let n=0;n<b.length;){
    const c=readSync(fd,b,n,b.length-n,pos+n);need(c>0,'short native alternate picture read');n+=c;
  }
}
function frameProof(path,cfg,label){
  const [w,h]=cfg.raster,size=w*h*3,N=cfg.clock.frames,frames=[],checks=[];
  const data=Buffer.alloc(size),fd=openSync(path,'r');
  const pinWant=new Map();
  for(const [k,p] of cfg.pins.entries())for(const delta of [-1,0,1]){
    const f=p.frame+delta;
    if(!pinWant.has(f))pinWant.set(f,[]);
    pinWant.get(f).push([k,p,delta]);
  }
  try{
    for(let i=0;i<N;i++){
      readFrame(fd,data,i*size);frames.push(sha(data));
      for(const [k,p,delta] of pinWant.get(i)??[]){
        const [l,t,r,b]=p.rect,rw=3*(r-l),n=Buffer.alloc(rw*(b-t));
        for(let y=t;y<b;y++)data.copy(n,(y-t)*rw,3*(y*w+l),3*(y*w+r));
        checks[k]??={frame:p.frame,rect:p.rect};
        const got=sha(n);
        checks[k][delta===0?'matchedSHA256':delta<0?'previousSHA256':'nextSHA256']=got;
        if(delta===0)gate(got===p.sha256RGB,'shared-visual-timing-pin-does-not-match-native-frame',
          {role:label,frame:i,rect:p.rect,expected:p.sha256RGB,observed:got});
        else gate(got!==p.sha256RGB,'shared-visual-timing-pin-is-not-distinct-from-neighbor',
          {role:label,frame:p.frame,unsafeNeighbor:i,rect:p.rect});
      }
    }
  }finally{closeSync(fd);}
  return {frames,checks};
}

// Limit metadata changes to recognized fields in a freshly generated movie. No unknown atom is rewritten.
function trackAtoms(b,cfg,kinds,rewrite){
  function box(a,z){const out=[];while(a<z){
    need(a+8<=z,'short scoped movie atom');
    const n=b.readUInt32BE(a),k=b.toString('latin1',a+4,a+8);
    need(n>=8&&a+n<=z&&out.length<512,'invalid scoped atom envelope');
    out.push({k,p:a+8,z:a+n});a+=n;
  }return out;}
  const kids=x=>box(x.p,x.z),one=(a,k)=>{
    const l=a.filter(x=>x.k===k);need(l.length===1,'expected one scoped '+k+' atom');return l[0];
  };
  const top=box(0,b.length),m=kids(one(top,'moov')),trak=m.filter(x=>x.k==='trak'),mv=one(m,'mvhd');
  const readWide=x=>x>BigInt(Number.MAX_SAFE_INTEGER)?-1:Number(x);
  const dur=(x,v0,v1)=>{
    if(b[x.p]===0){need(x.p+v0+4<=x.z,'short v0 media header');return b.readUInt32BE(x.p+v0);}
    need(b[x.p]===1&&x.p+v1+8<=x.z,'unsupported or short v1 media header');return readWide(b.readBigUInt64BE(x.p+v1));
  };
  const timescaleAt=mv.p+(b[mv.p]===1?20:12),[n,d]=cfg.clock.rate.split('/').map(Number),ticks=d*cfg.clock.frames;
  gate(trak.length===kinds.length&&timescaleAt+4<=mv.z&&b.readUInt32BE(timescaleAt)===n&&dur(mv,16,24)===ticks,
    'whole-movie-clock-or-alternate-track-count-differs',{expectedTicks:ticks,tracks:trak.length});
  return trak.map((a,i)=>{
    const t=kids(a),h=one(t,'tkhd'),mdia=kids(one(t,'mdia')),hdlr=one(mdia,'hdlr'),wide=b[h.p]===1,
      idOffset=h.p+(wide?20:12),groupAt=h.p+(wide?46:34);
    need(h.p+1+3<=h.z&&groupAt+6<=h.z&&[0,1].includes(b[h.p])&&hdlr.p+12<=hdlr.z&&b.toString('ascii',hdlr.p+8,hdlr.p+12)==='vide',
      'unsupported bounded video tkhd or handler');
    const matrixAt=h.p+(wide?52:40),fixed16=65536,[W,H]=cfg.raster;
    const identityMatrix=[fixed16,0,0,0,fixed16,0,0,0,0x40000000];
    gate(matrixAt+44<=h.z&&b.readInt16BE(groupAt-2)===0&&b.readUInt16BE(groupAt+2)===0&&
      identityMatrix.every((v,j)=>b.readUInt32BE(matrixAt+4*j)===v)&&
      b.readUInt32BE(matrixAt+36)===W*fixed16&&b.readUInt32BE(matrixAt+40)===H*fixed16,
      'alternate-track-has-unapproved-presentation-transform',{role:kinds[i].id});
    const trackId=b.readUInt32BE(idOffset),k=kinds[i],flags=k.enabled?3:2;
    const stsd=one(kids(one(kids(one(mdia,'minf')),'stbl')),'stsd');
    need(stsd.p+8<=stsd.z&&b.readUInt32BE(stsd.p+4)===1,'need one actual native image sample description');
    const sample=one(box(stsd.p+8,stsd.z),'png ');
    need(sample.p+78<=sample.z,'short png video description');
    const colr=one(box(sample.p+78,sample.z),'colr');
    need(colr.z-colr.p===10&&b.toString('ascii',colr.p,colr.p+4)==='nclc','unsupported authored QuickTime nclc shape');
    if(rewrite){
      b.writeUIntBE(flags,h.p+1,3);b.writeUInt16BE(k.group,groupAt);
      b.writeUInt16BE(1,colr.p+4);b.writeUInt16BE(cfg.transfer==='srgb'?13:1,colr.p+6);b.writeUInt16BE(0,colr.p+8);
    }
    const actual={id:k.id,trackId,group:b.readUInt16BE(groupAt),flags:b.readUIntBE(h.p+1,3),enabled:!!(b.readUIntBE(h.p+1,3)&1),
      durationTicks:dur(h,20,28)};
    gate(trackId>0&&actual.flags===flags&&actual.group===k.group&&actual.durationTicks===ticks,
      'enabled-default-flag-or-quicktime-alternate-group-is-not-the-approved-policy',{track:actual,approvedDefault:k.enabled,group:k.group});
    return actual;
  });
}
function mux(cfg,specs,p){
  const [rateScale]=cfg.clock.rate.split('/'),input=specs.flatMap(s=>[...mov,'-i',s.path]),
    map=specs.flatMap((s,i)=>['-map',s.select===undefined?i+':v:0':i+':v:'+s.select]),
    metadata=specs.flatMap((s,i)=>['-metadata:s:v:'+i,'handler_name='+s.id,'-disposition:v:'+i,s.enabled?'default':'0']);
  cmd('ffmpeg',[...headers,...input,...map,'-an','-sn','-dn','-c:v','copy','-map_metadata','-1','-map_chapters','-1','-fflags','+bitexact',
    ...metadata,'-video_track_timescale',rateScale,'-movie_timescale',rateScale,
    '-movflags','+write_colr','-fs',String(outputLimit),'-f','mov',p],'native alternate group mux');
  const b=bytes(p,outputLimit,'actual authored MOV');
  trackAtoms(b,cfg,specs,true);
  writeFileSync(p,b);
  return b;
}
function proveDefault(file,cfg,hashes,raw){
  cmd('ffmpeg',[...headers,...mov,'-noautorotate','-i',file,'-an','-sn','-dn','-fps_mode','passthrough',
    '-pix_fmt','rgb24','-threads:v','1','-f','rawvideo',raw],'automatic receiver picture selection');
  const [w,h]=cfg.raster;
  gate(statSync(raw).size===3*w*h*cfg.clock.frames,'automatic-receiver-picture-count-differs',{});
  const proof=frameProof(raw,cfg,'automatic-default-selection');
  gate(same(proof.frames,hashes),'independent-automatic-receiver-did-not-choose-authorized-default',{});
}
function proveMovie(file,data,cfg,assignments,work,label){
  const native=trackAtoms(data,cfg,assignments,false),streams=inv(file,assignments.length,label),trackIds=new Set(),proven=[];
  for(const [i,t] of assignments.entries()){
    const s=streams[i],a=native[i],pure=label+'-'+t.id,raw=work(pure+'.rgb');
    gate(Number(s.id)===a.trackId&&!trackIds.has(a.trackId)&&s.tags?.handler_name===t.id&&!!s.disposition?.default===t.enabled,
      'independent-track-order-identifier-or-default-disposition-differs',{role:t.id,expected:a,observed:s.id});
    trackIds.add(a.trackId);
    packetEq(exactTrack(file,s,i,cfg,pure,true),t.packetHashes,pure);
    rawDecode(file,raw,cfg,pure,i);
    const proof=frameProof(raw,cfg,pure);
    gate(same(proof.frames,t.proof.frames),'reopened-track-rgb-does-not-match-source',{role:t.id});
    rmSync(raw,{force:true});
    proven.push({...a,position:i,source:t.identity,pins:proof.checks,frameListSha256:sha(Buffer.from(proof.frames.join('\n')+'\n')),
      packetListSha256:sha(Buffer.from(t.packetHashes.join('\n')+'\n'))});
    if(t.enabled){
      const auto=work(label+'-automatic-default.rgb');
      proveDefault(file,cfg,proof.frames,auto);rmSync(auto,{force:true});
    }
  }
  return proven;
}
export function pictureAlternates(spec,load,received,extract){
  const li=makePlan({GtaError:Error}),plan=li.globals.pictureAlternates.plan(spec),cfg=li.local(plan);
  need(typeof load==='function','use an explicitly scoped local source loader');
  const dir=mkdtempSync(join(tmpdir(),'auteur-picture-alternates-')),p=n=>join(dir,n);
  try{
    if(extract)gate(received&&cfg.tracks.some(t=>t.id===extract),'choose-an-existing-authorized-picture-alternative',{});
    const assignments=[],knownPictures=new Set();let consumed=0;
    for(const t of cfg.tracks){
      const b=load(t.file,inputLimit);
      gate(Buffer.isBuffer(b)&&b.length>0&&b.length<=inputLimit&&sha(b)===t.sha256,'source-alternate-digest-mismatch',{role:t.id});
      consumed+=b.length;
      gate(consumed<=outputLimit-262144,'combined-picture-sources-exceed-output-budget',{});
      const path=p('original-'+t.id+'.mov'),raw=p('original-'+t.id+'.rgb');
      writeFileSync(path,b,{flag:'wx',mode:0o600});
      const s=inv(path,1,t.id)[0],packetHashes=exactTrack(path,s,0,cfg,t.id,false);
      rawDecode(path,raw,cfg,t.id,0);
      const proof=frameProof(raw,cfg,t.id);
      rmSync(raw,{force:true});
      const pictureKey=sha(Buffer.from(proof.frames.join('\n')+'\n'));
      gate(!knownPictures.has(pictureKey),'whole-picture-variants-are-indistinguishable',{role:t.id});
      knownPictures.add(pictureKey);
      assignments.push({path,id:t.id,enabled:t.id===cfg.defaultId,group:1,identity:{...t,bytes:b.length},packetHashes,proof});
    }
    let file=p('master.mov'),data;
    if(received){
      gate(Buffer.isBuffer(received)&&received.length>0&&received.length<=outputLimit,'received-picture-master-size-outside-scope',{});
      writeFileSync(file,received,{flag:'wx',mode:0o600});data=received;
    }else data=mux(cfg,assignments,file);
    const proof=proveMovie(file,data,cfg,assignments,p,'master');
    let use=proof,outName='picture-alternates.mov',groupMovieSHA256=sha(data);
    if(extract){
      const select=assignments.findIndex(q=>q.id===extract),one={...assignments[select],path:file,select,enabled:true,group:0};
      file=p('selected.mov');data=mux(cfg,[one],file);
      use=proveMovie(file,data,cfg,[one],p,'selected');
      outName='selected-picture.mov';
    }
    return {pass:true,data,report:{format:'auteur.picture-alternates-proof/1',status:'verified-local',title:cfg.title,clock:cfg.clock,raster:cfg.raster,
      groupMovieSHA256,defaultId:cfg.defaultId,selectedId:extract??null,alternateGroupTracks:proof,deliveredTracks:use,automaticReceiverDefaultProved:true,
      exactNativePicturePackets:true,sharedPinsOnly:true,captureSyncVerified:null,destinationPlayerSupportVerified:null,gameVerified:null,
      output:{file:outName,sha256:sha(data),bytes:data.length,transfer:cfg.transfer}}};
  }catch(e){
    if(e instanceof Rejection)return {pass:false,report:{format:'auteur.picture-alternates-proof/1',status:'blocked',reason:e.message,details:e.details,
      output:null,captureSyncVerified:null,gameVerified:null}};
    throw e;
  }finally{rmSync(dir,{force:true,recursive:true});}
}
function main(){
  const av=process.argv.slice(2);
  const simple=av.length===4&&['--out','--verify'].includes(av[2]),
    extract=av.length===8&&av[2]==='--from'&&av[4]==='--extract'&&av[6]==='--out';
  need(av[0]==='--spec'&&(simple||extract),'usage: node tools/post/picture-alternates.mjs --spec manifest.json --out fresh-directory | --verify received.mov | --from received.mov --extract id --out fresh-directory');
  const manifest=realpathSync(av[1]),root=dirname(manifest),verify=simple&&av[2]==='--verify',
    out=resolve(extract?av[7]:av[3]);
  need(verify||!existsSync(out),'output must be a new directory');
  const spec=decodeReviewJSON(bytes(manifest,256*1024,'manifest'));
  const r=pictureAlternates(spec,(name,max)=>{
    const p=realpathSync(join(root,...name.split('/'))),scope=relative(root,p);
    need(scope&&!isAbsolute(scope)&&scope!=='..'&&!scope.startsWith('..'+sep),'alternate source resolves outside manifest directory');
    return bytes(p,max,'local source MOV');
  },verify||extract?bytes(verify?out:av[3],outputLimit,'received alternate master'):undefined,extract?av[5]:undefined);
  if(!r.pass||verify){
    console.log(JSON.stringify(r.report,null,2));if(!r.pass)process.exitCode=2;return;
  }
  mkdirSync(out,{mode:0o700});
  try{
    writeFileSync(join(out,r.report.output.file),r.data,{flag:'wx',mode:0o600});
    writeFileSync(join(out,'alternate-proof.json'),json(r.report),{flag:'wx',mode:0o600});
  }catch(e){rmSync(out,{recursive:true,force:true});throw e;}
  console.log(JSON.stringify({status:r.report.status,defaultId:r.report.defaultId,selectedId:r.report.selectedId,output:r.report.output}));
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{main();}catch(e){console.error(String(e.message));process.exitCode=1;}
}
