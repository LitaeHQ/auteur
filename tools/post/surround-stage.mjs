#!/usr/bin/env node
// Render exact local PCM stems to actual 5.1(side) WAVE plus checked stereo fallback.
import { readFileSync,writeFileSync,mkdirSync,mkdtempSync,statSync,rmSync,realpathSync,existsSync } from 'node:fs';
import { join,resolve,dirname,basename,relative,isAbsolute,sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { install as makeSurround,channels,knee,sourceMix } from '../../mcp/lang/modules/surround_stage.mjs';
import { parseMonoPCM16 } from './render-foley.mjs';
import { decodeStereoPCM16 } from './mux-proxy-preview.mjs';
import { stableReviewJSON } from '../../mcp/lang/modules/review_press.mjs';
import { portablePath } from '../../mcp/lang/modules/delivery_bag.mjs';
import { decodeReviewJSON,sha } from './read-review-bag.mjs';

const hz=48000,pcm24=8388608,maxCompressedInputs=24*1024*1024;
const need=(x,msg)=>{if(!x)throw new Error('Surround Stage: '+msg);};
const int=(x,a,b)=>Number.isSafeInteger(x)&&x>=a&&x<=b;
const json=o=>Buffer.from(JSON.stringify(o,null,2)+'\n');
const gain=db=>10**(db/20);
const minLog=1e-12;
const dbPower=x=>10*Math.log10(Math.max(minLog,x));
const rounded=x=>+x.toFixed(7);
const guid=Buffer.from('0100000000001000800000aa00389b71','hex');

function wave24(raw,n,mask){
  const align=3*n,header=Buffer.alloc(68);
  need(raw.length>0&&raw.length%align===0,'invalid materialized 24-bit sample count');
  header.write('RIFF',0);header.writeUInt32LE(raw.length+60,4);header.write('WAVEfmt ',8);
  header.writeUInt32LE(40,16);header.writeUInt16LE(0xfffe,20);header.writeUInt16LE(n,22);
  header.writeUInt32LE(hz,24);header.writeUInt32LE(hz*align,28);header.writeUInt16LE(align,32);
  header.writeUInt16LE(24,34);header.writeUInt16LE(22,36);header.writeUInt16LE(24,38);header.writeUInt32LE(mask,40);
  guid.copy(header,44);header.write('data',60);header.writeUInt32LE(raw.length,64);
  return Buffer.concat([header,raw]);
}
function lowPass(cut){
  // Two equal second-order Butterworth sections: LR4 low-pass.
  const omega=2*Math.PI*cut/hz,c=Math.cos(omega),a=Math.sin(omega)/Math.sqrt(2),
    b0=(1-c)/(2*(1+a)),b1=2*b0,b2=b0,a1=-2*c/(1+a),a2=(1-a)/(1+a);
  function stage(){
    let z1=0,z2=0;
    return x=>{
      const y=x*b0+z1;
      z1=b1*x-a1*y+z2;z2=b2*x-a2*y;return y;
    };
  }
  const aFirst=stage(),second=stage();
  return x=>second(aFirst(x));
}
function quant(x,cap){
  const y=Math.round(x*pcm24);
  return int(y,-pcm24,pcm24-1)&&Math.abs(y)<=cap?y:null;
}
function stereoFold(fl,fr,fc,sl,sr,g){
  return [Math.round(g*(fl+knee*(fc+sl))),Math.round(g*(fr+knee*(fc+sr)))];
}
function decode(file,n,count,expectedMask,format){
  const base=['-hide_banner','-v','error','-nostdin','-protocol_whitelist','file,pipe','-f','wav','-i',file];
  const info=spawnSync('ffprobe',['-v','error','-protocol_whitelist','file,pipe','-f','wav','-i',file,
    '-show_entries','stream=codec_name,channels,sample_rate,channel_layout,bits_per_sample,time_base,duration_ts','-of','json'],
    {encoding:'utf8',timeout:300000,maxBuffer:512*1024,windowsHide:true});
  need(!info.error&&info.status===0,'independent '+format+' WAVE reader failed: '+String(info.error??info.stderr??'').trim().slice(0,480));
  const result=JSON.parse(info.stdout)?.streams,stream=result?.[0];
  need(result?.length===1&&stream.codec_name==='pcm_s24le'&&stream.channels===n&&Number(stream.sample_rate)===hz&&
    stream.channel_layout===format&&stream.bits_per_sample===24&&stream.time_base==='1/48000'&&stream.duration_ts===count,
    'decoded WAVE channel mask, layout or sample clock differs: '+JSON.stringify(stream));
  const header=readFileSync(file).subarray(0,68);
  need(header.readUInt32LE(40)===expectedMask&&header.subarray(44,60).equals(guid),'written PCM channel mask or subformat differs');
  const raw=spawnSync('ffmpeg',[...base,'-map','0:a:0','-c:a','pcm_s24le','-f','s24le','pipe:1'],
    {timeout:300000,maxBuffer:17*1024*1024,windowsHide:true});
  need(!raw.error&&raw.status===0&&raw.stdout.length===3*n*count,'independent '+format+' PCM decoded sample count differs');
  return raw.stdout;
}
function assess(multi,stereo,cfg){
  const foldGain=gain(cfg.foldGainDb),checks=[];
  for(const window of cfg.checks){
    const s=Array(6).fill(0);
    let unchanged=0,actualFold=0,expectedIncoherent=0,mono=0;
    for(let i=window.from;i<window.to;i++){
      const m=18*i,l=stereo.readIntLE(6*i,3)/pcm24,r=stereo.readIntLE(6*i+3,3)/pcm24;
      const fl=multi.readIntLE(m,3)/pcm24,fr=multi.readIntLE(m+3,3)/pcm24,
        fc=multi.readIntLE(m+6,3)/pcm24,lf=multi.readIntLE(m+9,3)/pcm24,
        sl=multi.readIntLE(m+12,3)/pcm24,sr=multi.readIntLE(m+15,3)/pcm24;
      s[0]+=fl*fl;s[1]+=fr*fr;s[2]+=fc*fc;s[3]+=lf*lf;s[4]+=sl*sl;s[5]+=sr*sr;
      actualFold+=l*l+r*r;mono+=(l+r)**2/2;
      expectedIncoherent+=fl*fl+fr*fr+fc*fc+(sl*sl+sr*sr)/2;
      unchanged++;
    }
    const total=s.reduce((p,x)=>p+x,0),selected=window.channels.reduce((p,k)=>p+s[channels.indexOf(k)],0);
    const share=total?selected/total:0,active=dbPower(total/(window.to-window.from));
    const fold=expectedIncoherent>0?dbPower(actualFold/(expectedIncoherent*foldGain**2)):null,
      monoDb=actualFold>0?dbPower(mono/actualFold):null;
    const reasons=[];
    if(active<window.minActiveDb)reasons.push('inactive-channel-witness');
    if(share<window.minShare-1e-9)reasons.push('wrong-decoded-channel-share');
    if(window.minFoldDb!==undefined&&(fold===null||fold<window.minFoldDb))reasons.push('destructive-stereo-fold');
    if(window.minMonoDb!==undefined&&(monoDb===null||monoDb<window.minMonoDb))reasons.push('destructive-mono-fold');
    checks.push({id:window.id,samples:[window.from,window.to],decodedSamples:unchanged,channels:window.channels,
      channelEnergyShare:rounded(share),energyDb:rounded(active),foldRetentionDb:fold===null?null:rounded(fold),
      monoRetentionDb:monoDb===null?null:rounded(monoDb),state:reasons.length?'blocked':'verified',reasons});
  }
  return checks;
}

export function renderSurround(raw,load){
  const host=makeSurround({GtaError:Error}),plan=host.globals.surroundStage.plan(raw),cfg=host.local(plan);
  need(typeof load==='function','need an explicit local WAV loader');
  const count=cfg.clock.samples,work=mkdtempSync(join(tmpdir(),'auteur-surround-stage-')),
    signal=new Float64Array(count*6),sources=[],cache=new Map();
  let total=0;
  function take(a){
    if(cache.has(a.file)){
      const b=cache.get(a.file);need(sha(b)===a.sha256,'shared WAV pin changed');return b;
    }
    const b=load(a.file,Math.min(4*1024*1024,maxCompressedInputs-total));
    need(Buffer.isBuffer(b)&&b.length>0&&b.length<=4*1024*1024&&total+b.length<=maxCompressedInputs&&sha(b)===a.sha256,
      'input stem bytes or expected digest differs: '+a.file);
    cache.set(a.file,b);total+=b.length;return b;
  }
  const stop=(reason,info)=>({files:null,report:{format:'auteur.surround-stage-proof/1',state:'blocked',reason,...info,gameVerified:null}});
  try{
    for(const s of cfg.stems){
      const b=take(s.asset),front=s.role==='front-bed',a=s.asset,n=a.samples,end=s.at+n;
      const data=front?decodeStereoPCM16(b):{pcm:parseMonoPCM16(b,hz),rate:hz};
      const {pcm}=data,width=front?4:2;
      need(data.rate===hz&&a.from+n<=pcm.length/width,'stem WAV does not cover its exact authored source trim');
      const filter=s.role==='lfe'?lowPass(s.lfeHz):null,tail=filter?Math.min(count-end,5760):0;
      let lfeIn=0,lfeOut=0,last=0;
      for(let j=0;j<n+tail;j++){
        const at=6*(s.at+j),read=width*(a.from+j),a0=j<n?pcm.readInt16LE(read)/32768:0,q=sourceMix(s,j);
        const left=filter?filter(a0):a0;
        signal[at+q.l]+=q.left*left;
        if(q.r!==null){
          const right=front?pcm.readInt16LE(read+2)/32768:a0;
          signal[at+q.r]+=q.right*right;
        }
        if(filter){lfeIn+=a0*a0;lfeOut+=left*left;last=q.left*left;}
      }
      if(filter&&Math.abs(last)>gain(-64))return stop('LFE-tail-does-not-decay-before-delivery-end',{stem:s.id,lastSample:rounded(last)});
      sources.push({id:s.id,role:s.role,sha256:a.sha256,fromSample:a.from,samples:n,atSample:s.at,endSample:end,
        ...(filter?{lfe:{cutoffHz:s.lfeHz,renderedTailSamples:tail,inputPower:rounded(lfeIn/n),renderedPower:rounded(lfeOut/(n+tail))}}:{})});
    }
    const six=Buffer.alloc(18*count),pair=Buffer.alloc(6*count),g=gain(cfg.foldGainDb),
      cap=Math.min(pcm24,Math.round(pcm24*gain(cfg.peakCeilingDb))),peaks=Array(6).fill(0),foldPeaks=[0,0];
    const q=Array(6);
    for(let i=0;i<count;i++){
      for(let k=0;k<6;k++){
        q[k]=quant(signal[i*6+k],cap);
        if(q[k]===null)return stop('surround-peak-ceiling-exceeded',{sample:i,channel:channels[k]});
        six.writeIntLE(q[k],18*i+3*k,3);peaks[k]=Math.max(peaks[k],Math.abs(q[k]));
      }
      const fold=stereoFold(q[0],q[1],q[2],q[4],q[5],g);
      for(let k=0;k<2;k++){
        if(!int(fold[k],-pcm24,pcm24-1)||Math.abs(fold[k])>cap)return stop('stereo-peak-ceiling-exceeded',{sample:i,channel:k+1});
        pair.writeIntLE(fold[k],6*i+3*k,3);foldPeaks[k]=Math.max(foldPeaks[k],Math.abs(fold[k]));
      }
    }
    const multi=wave24(six,6,0x60f),stereo=wave24(pair,2,3),multifile=join(work,'surround.wav'),stereofile=join(work,'stereo.wav');
    writeFileSync(multifile,multi,{flag:'wx',mode:0o600});writeFileSync(stereofile,stereo,{flag:'wx',mode:0o600});
    const independent=decode(multifile,6,count,0x60f,'5.1(side)'),independentFold=decode(stereofile,2,count,3,'stereo');
    need(independent.equals(six)&&independentFold.equals(pair),'decoded output PCM differs from authored mix');
    for(let i=0;i<count;i++){
      const m=18*i,q=[0,3,6,12,15].map(x=>independent.readIntLE(m+x,3));
      const [l,r]=stereoFold(...q,g);
      need(l===independentFold.readIntLE(6*i,3)&&r===independentFold.readIntLE(6*i+3,3),
        'decoded stereo is not the stated fold of the actual 5.1 (excluding LFE)');
    }
    const checks=assess(independent,independentFold,cfg);
    const failed=checks.filter(q=>q.state==='blocked');
    if(failed.length)return stop('decoded-channel-or-phase-check-failed',{failed});
    const report={format:'auteur.surround-stage-proof/1',state:'verified-digital-mix',title:cfg.title,clock:cfg.clock,
      channelOrder:channels,channelMaskHex:'0x60f',bits:24,peakCeilingDb:cfg.peakCeilingDb,foldGainDb:cfg.foldGainDb,
      peakDb:peaks.map(x=>rounded(dbPower((x/pcm24)**2))),stereoPeakDb:foldPeaks.map(x=>rounded(dbPower((x/pcm24)**2))),
      decodedSurroundPCMSha256:sha(independent),decodedFoldPCMSha256:sha(independentFold),stems:sources,checks,
      independentPCMReadback:true,sampleExactFoldFromDecode:true,lfeExcludedFromFold:true,
      artifacts:[{path:'surround.wav',role:'production-surround-wave',sha256:sha(multi),bytes:multi.length},
        {path:'stereo.wav',role:'stereo-fold-wave',sha256:sha(stereo),bytes:stereo.length}],
      listeningVerified:null,roomVerified:null,truePeakVerified:null,sourceSyncVerified:null,gameVerified:null};
    return {files:[['surround.wav',multi],['stereo.wav',stereo]],report:{...report,mixKey:sha(Buffer.from(stableReviewJSON(report)))}};
  }finally{rmSync(work,{recursive:true,force:true});}
}
function local(file,max){
  const p=realpathSync(file),s=statSync(p);
  need(s.isFile()&&s.size>0&&s.size<=max,'need explicit bounded WAV/JSON file');
  const b=readFileSync(p);need(b.length===s.size,'source changed while reading');return b;
}
function main(args){
  need(args.length===4&&args[0]==='--spec'&&args[2]==='--out',
    'usage: node tools/post/surround-stage.mjs --spec surround.json --out new-surround-folder');
  const spec=realpathSync(args[1]),root=dirname(spec),out=resolve(args[3]),name=basename(out);
  need(portablePath(name)&&!name.includes('/')&&!existsSync(out),'output must be a new local surround directory');
  const x=renderSurround(decodeReviewJSON(local(spec,65536)),(p,max)=>{
    const f=realpathSync(resolve(root,p)),r=relative(root,f);
    need(r&&r!=='..'&&!r.startsWith('..'+sep)&&!isAbsolute(r),'isolated media must stay in the specification directory');
    return local(f,max);
  });
  if(x.files){
    const target=join(realpathSync(dirname(out)),name);
    mkdirSync(target,{mode:0o700});
    for(const [p,b] of x.files)writeFileSync(join(target,p),b,{flag:'wx',mode:0o600});
    writeFileSync(join(target,'surround-proof.json'),json(x.report),{flag:'wx',mode:0o600});
  }else process.exitCode=2;
  process.stdout.write(JSON.stringify(x.report,null,2)+'\n');
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{main(process.argv.slice(2));}
  catch(e){process.stderr.write(String(e?.message??e)+'\n');process.exitCode=1;}
}
