#!/usr/bin/env node
// Master and independently replay a bounded, exact DF CC1 pop-on SCC stream.
import { readFileSync,writeFileSync,mkdirSync,mkdtempSync,statSync,rmSync,existsSync } from 'node:fs';
import { join,resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { install as makeCaption,ntscCaptionClock,ccControl,ccBasic,pacByRow } from '../../mcp/lang/modules/caption_transmission.mjs';
import { install as makeTimecode } from '../../mcp/lang/modules/timecode_ingest.mjs';
import { decodeReviewJSON,sha } from './read-review-bag.mjs';

const need=(x,msg)=>{if(!x)throw new Error('Caption Transmission: '+msg);};
class Rejection extends Error{constructor(reason,details){super(reason);this.details=details;}}
const gate=(ok,reason,details)=>{if(!ok)throw new Rejection(reason,details);};
const time=makeTimecode({GtaError:Error}).globals.timecodeIngest;
const line0='Scenarist_SCC V1.0',equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function local(p,max,label){
  const s=statSync(p);need(s.isFile()&&s.size>0&&s.size<=max,label+' file is missing, empty, or too large');return readFileSync(p);
}
function command(c,args,name){
  const r=spawnSync(c,args,{timeout:300000,maxBuffer:6<<20,windowsHide:true});
  need(!r.error&&r.status===0,name+' failed: '+String(r.error??r.stderr??'').trim().slice(0,600));return r.stdout;
}
function batch(m,fn){
  const o=[];
  for(let i=0;i<m.length;i+=48)o.push(...fn(m.slice(i,i+48)));
  return o;
}
function hex(word){
  const byte=v=>{
    let parity=1;
    for(let i=0;i<7;i++)parity^=(v>>i)&1;
    return (v|(parity<<7)).toString(16).padStart(2,'0');
  };
  return byte(word>>8)+byte(word&127);
}
function encode(p){
  const abs=batch(p.packets.map(x=>p.start+x.frame),x=>time.label(ntscCaptionClock,x).rows);
  // One explicit address per word: do not inherit an SCC reader's multi-word line timing heuristic.
  return Buffer.from(line0+'\r\n\r\n'+p.packets.map((d,i)=>abs[i].code+'\t'+hex(d.word)).join('\r\n')+'\r\n');
}
function parser(data,cfg){
  gate(Buffer.isBuffer(data)&&data.length>0&&data.length<=320*1024&&data.every(x=>x===9||x===10||x===13||x>=32&&x<127),
    'carrier-is-not-bounded-scc-ascii',{});
  const ls=data.toString('ascii').replace(/\r\n/g,'\n').split('\n');
  gate(ls.shift()===line0,'wrong-scc-header',{});
  const entries=[];
  for(const [i,s] of ls.entries()){
    if(!s.trim())continue;
    const r=/^(\d\d:\d\d:\d\d;\d\d)\s+([0-9a-f]{4}(?: +[0-9a-f]{4})*)$/i.exec(s);
    gate(r,'invalid-scc-line-structure',{line:i+2});
    const words=r[2].split(/ +/);
    gate(words.length<=80,'too-many-packed-words-in-one-line',{line:i+2});
    entries.push({code:r[1],day:0,words});
  }
  let labels;
  try{labels=batch(entries.map(({code,day})=>({code,day})),x=>time.frame(ntscCaptionClock,x).rows);}
  catch{throw new Rejection('carrier-has-illegal-drop-frame-address',{});}
  let last=-1;
  const packets=[];
  for(const [i,e] of entries.entries()){
    const at=labels[i].absoluteFrame-cfg.start;
    for(const [j,h] of e.words.entries()){
      const frame=at+j,bytes=Buffer.from(h,'hex');
      gate(frame>last&&frame>=0&&frame<cfg.clock.frames&&packets.length<12000,
        'overlapping-out-of-order-or-outside-carrier-frames',{code:e.code,frame,last});
      gate(!cfg.holes.some(q=>frame>=q[0]&&frame<q[1]),'carrier-packet-in-reserved-hole',{frame});
      gate([...bytes].every(v=>v.toString(2).replaceAll('0','').length%2===1),'carrier-word-bad-odd-parity',{frame,word:h});
      last=frame;packets.push({frame,bytes,word:(bytes[0]&127)*256+(bytes[1]&127),hex:h.toLowerCase()});
    }
  }
  gate(packets.length>=8,'carrier-has-no-usable-packets',{count:packets.length});
  return packets;
}
function control(word){
  const ci=Object.entries(ccControl).find(([,w])=>w===word);
  if(ci)return {op:ci[0]};
  for(const [row,pac] of Object.entries(pacByRow)){
    const d=word-pac;
    if(d>=0&&d<=8&&d%2===0)return {op:'row',row:+row,column:d*2};
  }
  return null;
}
function visible(screen){
  return [...screen.entries()].sort((a,b)=>a[0]-b[0]).map(([row,x])=>({text:x.text,row,column:x.column}));
}
function audit(cfg,packets){
  gate(packets[0].frame===0&&packets[0].word===ccControl.erase,'carrier-skips-explicit-initial-clear',{});
  let front=new Map(),back=new Map(),cursor,mode=false;
  const actions=[];
  for(let n=0;n<packets.length;n++){
    const p=packets[n],decoded=control(p.word);
    if(decoded){
      const next=packets[n+1];
      gate(next?.frame===p.frame+1&&next.word===p.word,'carrier-control-missing-adjacent-duplicate',{frame:p.frame,op:decoded.op});
      n++;
      switch(decoded.op){
        case 'row':
          gate(mode&&!back.has(decoded.row),'carrier-readdresses-a-loaded-row-or-misses-load-mode',{frame:p.frame,row:decoded.row});
          cursor={column:decoded.column,text:''};back.set(decoded.row,cursor);
          break;
        case 'load':mode=true;cursor=undefined;break;
        case 'clear':back=new Map();cursor=undefined;break;
        case 'erase':
          front=new Map();if(p.frame>0)actions.push({frame:p.frame,lines:[]});
          break;
        case 'show':
          gate(mode&&back.size>0&&[...back.values()].every(s=>s.text.length),'carrier-shows-without-populated-hidden-memory',{frame:p.frame});
          [front,back]=[back,front];cursor=undefined;mode=false;
          actions.push({frame:p.frame,lines:visible(front)});break;
      }
    }else{
      const k=p.word>>8,m=p.word&127;
      gate(mode&&cursor&&ccBasic[k]&&(m===0||ccBasic[m]),'unsupported-or-unaddressed-carrier-word',{frame:p.frame,word:p.hex});
      cursor.text+=ccBasic[k]+(m?ccBasic[m]:'');
      gate(cursor.text.length+cursor.column<=32,'carrier-physical-display-column-overflow',{frame:p.frame,column:cursor.column});
    }
  }
  gate(front.size===0&&back.size===0,'carrier-does-not-end-with-both-memories-empty',{});
  const expected=[];
  for(const [i,c] of cfg.cues.entries()){
    expected.push({frame:c.fromFrame,lines:c.lines});
    if(cfg.cues[i+1]?.fromFrame!==c.toFrame)expected.push({frame:c.toFrame,lines:[]});
  }
  gate(equal(actions,expected),'received-display-transitions-do-not-match-approved-exact-cues',{
    firstMismatch:Array.from({length:Math.max(actions.length,expected.length)},(_,i)=>i).find(i=>!equal(actions[i],expected[i]))??null,
    observedCount:actions.length,expectedCount:expected.length,
  });
  return actions;
}

function clockAt(f){
  let t=Math.floor((f*1001+15)/30);
  const hh=Math.floor(t/3600000);t%=3600000;
  const mm=Math.floor(t/60000);t%=60000;
  const ss=Math.floor(t/1000);t%=1000;
  return [hh,mm,ss].map(x=>String(x).padStart(2,'0')).join(':')+'.'+String(t).padStart(3,'0');
}
function webvtt(actions){
  const text=x=>x.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  const blocks=[];
  for(let i=0;i<actions.length-1;i++){
    const a=actions[i],b=actions[i+1];
    if(!a.lines.length)continue;
    const vertical=Math.round(10+80*(a.lines[0].row-1)/14),horizontal=10+a.lines[0].column*2.5;
    blocks.push(clockAt(a.frame)+' --> '+clockAt(b.frame)+' line:'+vertical+'% position:'+horizontal+'% align:start\n'+a.lines.map(v=>text(v.text)).join('\n'));
  }
  return Buffer.from('WEBVTT\n\n'+blocks.join('\n\n')+'\n');
}
function ffProbe(path,exact){
  const j=JSON.parse(command('ffprobe',['-v','error','-protocol_whitelist','file,pipe','-f','scc',
    '-select_streams','s','-show_packets','-show_streams','-show_data','-show_entries','stream=codec_name:packet=data,size',
    '-of','json',path],'SCC independent demux').toString('utf8'));
  gate(j.streams?.length===1&&j.streams[0].codec_name==='eia_608','independent-reader-does-not-see-a-608-carrier',{});
  const words=[];
  for(const p of j.packets??[]){
    const data=(p.data??'').trim().split('\n').map(l=>l.trim().replace(/^\w{8}:\s*/, '').split(/ {2,}/)[0].replaceAll(' ','')).join('');
    const a=Buffer.from(data,'hex');
    gate(a.length===Number(p.size)&&a.length%3===0,'independent-demux-packet-shape-differs',{});
    for(let i=0;i<a.length;i+=3){
      gate(a[i]===0xfc,'independent-receiver-did-not-identify-field-one',{});
      words.push(a.subarray(i+1,i+3).toString('hex'));
    }
  }
  gate(equal(words,exact.map(p=>p.hex)),'independent-demux-bytes-do-not-match-carrier',{});
  return words.length;
}
function ffText(path,actions,vtt=false){
  const text=command('ffmpeg',['-hide_banner','-v','error','-nostdin','-protocol_whitelist','file,pipe','-f',vtt?'webvtt':'scc','-i',path,
    '-map','0:s:0','-c:s','srt','-f','srt','pipe:1'],'independently decoded '+(vtt?'review WebVTT':'EIA-608')).toString('utf8').trim();
  const blocks=text?text.split(/\r?\n\r?\n+/).map(k=>k.split(/\r?\n/)):[];
  const actual=blocks.map(k=>{
    const hold=k.slice(2).join('\n');
    return vtt?hold:hold.replace(/^<font face="Monospace">(?:\{\\an[1-9]\})?([\s\S]*)<\/font>$/,'$1');
  });
  if(vtt){
    const clocks=actions.flatMap((a,i)=>a.lines.length?[clockAt(a.frame)+' --> '+clockAt(actions[i+1].frame)]:[]);
    gate(equal(blocks.map(q=>q[1]?.replaceAll(',','.')),clocks),
      'independent-review-clock-does-not-match-exact-frame-projection',{observed:blocks.length,expected:clocks.length});
  }
  const wanted=actions.filter(a=>a.lines.length).map(a=>a.lines.map(x=>x.text).join('\n'));
  gate(equal(actual,wanted),'independent-text-decode-does-not-match-approved-words',{carrier:vtt?'webvtt':'scc',observed:actual.length,expected:wanted.length});
  return actual.length;
}

export function captionTransmission(spec,received){
  const host=makeCaption({GtaError:Error}),plan=host.globals.captionTransmission.plan(spec),cfg=host.local(plan);
  let work;
  try{
    if(cfg.blocked)throw new Rejection(cfg.blocked.reason,cfg.blocked.details);
    const data=received??encode(cfg),packets=parser(data,cfg),actions=audit(cfg,packets),review=webvtt(actions);
    work=mkdtempSync(join(tmpdir(),'auteur-caption-transmission-'));
    const carrierPath=join(work,'carrier.scc'),reviewPath=join(work,'review.vtt');
    writeFileSync(carrierPath,data,{flag:'wx',mode:0o600});writeFileSync(reviewPath,review,{flag:'wx',mode:0o600});
    const count=ffProbe(carrierPath,packets),sccClips=ffText(carrierPath,actions),reviewClips=ffText(reviewPath,actions,true);
    const report={format:'auteur.caption-transmission-proof/1',status:'verified-local',title:cfg.title,clock:cfg.clock,
      bounds:{programmeFrames:[0,cfg.clock.frames],transmissionHoles:cfg.holes,oneWordPerFrame:true},
      carrier:{file:'captions.scc',sha256:sha(data),bytes:data.length,packets:count,field:1,service:'CC1'},
      review:{file:'captions-review.vtt',sha256:sha(review),bytes:review.length,origin:'programme-relative',displayTiming:'nearest millisecond'},
      receipt:{visibleTransitions:actions,exactDropFrameReplay:true,independentFFmpegPayloadWords:count,independentSCCTextCues:sccClips,
        independentReviewTextCues:reviewClips,reviewMillisecondClockVerified:true,emptyAtEnd:true},
      receiverCompatibilityVerified:null,spokenAccuracyVerified:null,gameVerified:null};
    return {pass:true,data,review,report};
  }catch(e){
    if(e instanceof Rejection)return {pass:false,report:{format:'auteur.caption-transmission-proof/1',status:'blocked',reason:e.message,details:e.details,
      carrier:null,review:null,gameVerified:null}};
    throw e;
  }finally{if(work)rmSync(work,{force:true,recursive:true});}
}
function main(){
  const av=process.argv.slice(2);
  need(av.length===4&&av[0]==='--spec'&&['--out','--verify'].includes(av[2]),
    'usage: node tools/post/caption-transmission.mjs --spec manifest.json --out fresh-directory | --verify received.scc');
  const target=resolve(av[3]),verify=av[2]==='--verify';
  need(verify||!existsSync(target),'output must be a new directory');
  const spec=decodeReviewJSON(local(av[1],256*1024,'manifest'));
  const r=captionTransmission(spec,verify?local(target,320*1024,'received carrier'):undefined);
  if(!r.pass||verify){
    console.log(JSON.stringify(r.report,null,2));if(!r.pass)process.exitCode=2;return;
  }
  mkdirSync(target,{mode:0o700});
  try{
    writeFileSync(join(target,r.report.carrier.file),r.data,{flag:'wx',mode:0o600});
    writeFileSync(join(target,r.report.review.file),r.review,{flag:'wx',mode:0o600});
    writeFileSync(join(target,'caption-transmission-proof.json'),JSON.stringify(r.report,null,2)+'\n',{flag:'wx',mode:0o600});
  }catch(e){rmSync(target,{force:true,recursive:true});throw e;}
  console.log(JSON.stringify({status:r.report.status,carrier:r.report.carrier,review:r.report.review}));
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{main();}catch(e){console.error(e.message);process.exitCode=1;}
}
