// Sample-accurate picture/sound split edit from supplied sources. No capture, audio synthesis or game calls.
import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';
import {decodeSuppliedRGB,opaqueRGBA} from '../supplied-raster.mjs';
import {encodeDepthRGBA} from './depth_plate.mjs';
import {exportEditorialOtio} from './turnover.mjs';

export const FORMAT='auteur.witnessed-split-edit/1';
const KIND='auteur.witnessed-split-edit-brief/1',TAG='AUTEUR OFFLINE SUPPLIED PICTURE AND SAMPLE-EXACT PCM EDIT; NOT GAME CAPTURE.';
const SAMPLE_RATE=48000,MAX=5*1024*1024,OUT=8*1024*1024;
const tags=['J cut','L cut','split edit','native PCM','audio seam','picture holdout','editorial'];
export const api=[
  {name:'splitEdit.plan',sig:'splitEdit.plan({format,name?,kind,size,output,picture,out,in,options,cues,room,pictureGuards,fit?,expectedKey?})',
    returns:'{state,reason?,editKey?,clock?,selected?,audition?,independent?,executed:false,visualConfirmed:null}',
    required:['state','source','executed','visualConfirmed'],tags,
    summary:'Offline. Hold the native picture cut fixed and move only the authorized J/L stereo PCM splice over exact original handles. Freeze the fit-only candidate before separately measured protected audio windows, held-out room/seam and source picture guards.',
    example:'return splitEdit.plan(spec)'},
  {name:'splitEdit.inspect',sig:'splitEdit.inspect(original,{frame?,attach?})',
    returns:'{state,editKey,seam,picture,cues,room,images?,executed:false,visualConfirmed:null}',
    required:['state','source','executed','visualConfirmed'],tags,
    summary:'Show the exact frozen audio endpoints, actual fitted and withheld signal measurements, and optionally the original decoded picture around the cut. Failed diagnostics are not an editable handoff.',
    example:'const p=splitEdit.plan(spec); return splitEdit.inspect(p,{frame:spec.output.pictureCut})'},
  {name:'splitEdit.handoff',sig:'splitEdit.handoff(original)',
    returns:'{state,editKey?,clock?,selected?,picture?,sound?,executed:false,visualConfirmed:null}',
    required:['state','source','executed','visualConfirmed'],tags,
    summary:'Return the independently checked native picture spans and two exact original stereo PCM spans for separate editable tracks. No fade, silence padding, resample, retime, synthesis or semantic speech claim.',
    example:'const p=splitEdit.plan(spec); return splitEdit.handoff(p)'},
];
const sha=x=>createHash('sha256').update(x).digest('hex'),isHash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const num=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b,int=(x,a,b)=>Number.isSafeInteger(x)&&num(x,a,b);
const id=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,20}$/.test(x)&&!(x in Object.prototype)&&x!=='then';
const R=x=>+x.toFixed(5)||0,own=(x,k)=>Object.getOwnPropertyDescriptor(x,k),data=d=>d?.enumerable&&Object.hasOwn(d,'value');
const scope=()=>({format:FORMAT,source:'supplied-contiguous-native-picture-and-stereo-pcm',executed:false,visualConfirmed:null,
  acquisitionVerified:null,editorImportVerified:null,lipSyncVerified:null,speechIdentityVerified:null});
function rec(x,keys,need,name){
  need(x!==null&&typeof x==='object'&&!isProxy(x)&&!Array.isArray(x),'use a JSON '+name+' record');
  const p=Object.getPrototypeOf(x),ks=Reflect.ownKeys(x),v=Object.create(null);
  need((!p||!isProxy(p)&&Object.getPrototypeOf(p)===null)&&ks.length<=keys.length,'invalid '+name+' record');
  for(const k of ks){const d=own(x,k);need(typeof k==='string'&&keys.includes(k)&&data(d),'unexpected '+name+' field');v[k]=d.value;}
  return v;
}
function list(x,lo,hi,need,name){
  need(!isProxy(x)&&Array.isArray(x)&&int(x.length,lo,hi),'invalid '+name+' count');
  const ks=Reflect.ownKeys(x);need(ks.pop()==='length'&&ks.length===x.length,'use dense '+name+' array');
  return ks.map((k,i)=>{const d=own(x,k);need(k===String(i)&&data(d),'unexpected '+name+' entry');return d.value;});
}
function tuple(x,n,lo,hi,need,label,fn=num){
  const v=list(x,n,n,need,label);need(v.every(a=>fn(a,lo,hi)),'invalid '+label+' range');return v;
}
function rational(x,need){
  const [num,den]=tuple(x,2,1,100000,need,'source rational rate',int);
  need(num/den>=8&&num/den<=120,'native rate must be 8–120 fps');
  let a=num,b=den;while(b)[a,b]=[b,a%b];
  return {num:num/a,den:den/a};
}
function sampleNumerator(rate,f){return BigInt(f)*BigInt(SAMPLE_RATE)*BigInt(rate.den);}
const sample=(rate,f)=>Number(sampleNumerator(rate,f)/BigInt(rate.num));
function pcm(f,need,budget){
  need(f.sampleRate===SAMPLE_RATE&&int(f.sample0,0,5000000000),'require an explicit 48 kHz absolute stereo source clock');
  const s=f.pcm16le;
  need(typeof s==='string'&&s.length>0&&s.length%4===0&&s.length<=budget.left&&/^[a-zA-Z0-9+/]+={0,2}$/.test(s),'invalid 48 kHz PCM base64 or budget');
  budget.left-=s.length;
  const b=Buffer.from(s,'base64');
  need(b.toString('base64')===s&&b.length%4===0&&int(b.length/4,128,400000),'require bounded interleaved stereo signed 16-bit samples');
  return {sample0:f.sample0,sampleRate:SAMPLE_RATE,sampleEnd:f.sample0+b.length/4,bytes:b,pcmSha256:sha(b)};
}
function read(raw,need){
  const q=rec(raw,['format','name','kind','size','output','picture','out','in','options','cues','room','pictureGuards','fit','expectedKey'],need,'split edit brief'),
    {name='Supplied split edit',kind}=q;
  need(q.format===KIND&&(q.expectedKey===undefined||isHash(q.expectedKey))&&
    typeof name==='string'&&name.length>0&&name.length<=90&&name.trim()===name&&!/[\x00-\x1f\x7f]/.test(name)&&['j','l'].includes(kind),
    'unsupported split edit brief, name, kind or original key');
  const size=tuple(q.size,2,16,480,need,'native raster',int),[w,h]=size,budget={left:MAX},sides={};
  need(w*h<=76800,'native raster exceeds offline scope');
  for(const s of ['out','in']){
    const v=rec(q[s],['rate','frames','sound'],need,'supplied '+s+' take'),rate=rational(v.rate,need);
    const frames=list(v.frames,2,36,need,s+' source frames').map(f=>{
      const o=rec(f,['sourceFrame','png','rgb8'],need,'source frame');
      need(int(o.sourceFrame,0,2100000),'invalid '+s+' source frame number');
      const p=decodeSuppliedRGB(o,w,h,budget,need);
      return {sourceFrame:o.sourceFrame,...p,rgbSha256:sha(p.rgb)};
    });
    const first=frames[0].sourceFrame,last=first+frames.length;
    need(frames.every((x,k)=>x.sourceFrame===first+k),s+' requires all ordered consecutive original photos');
    const sound=pcm(rec(v.sound,['sampleRate','sample0','pcm16le'],need,s+' 48 kHz stereo'),need,budget);
    sides[s]={rate,frames,first,last,sound};
  }
  const rate=sides.out.rate;
  need(rate.num===sides.in.rate.num&&rate.den===sides.in.rate.den,'native source picture clocks differ; conform separately before a split');
  const {startFrame,exclusiveEnd,pictureCut}=rec(q.output,['startFrame','exclusiveEnd','pictureCut'],need,'authored output clock');
  need(int(startFrame,0,50000000)&&int(exclusiveEnd,startFrame+4,startFrame+48)&&
    int(pictureCut,startFrame+1,exclusiveEnd-1),'invalid output range or fixed picture cut');
  need(sampleNumerator(rate,startFrame)%BigInt(rate.num)===0n&&sampleNumerator(rate,exclusiveEnd)%BigInt(rate.num)===0n,
    'output bookends must be exact 48 kHz sample boundaries to deliver a native picture/PCM interval');
  const {outStart,inStart}=rec(q.picture,['outStart','inStart'],need,'frozen picture trims'),
    before=pictureCut-startFrame,after=exclusiveEnd-pictureCut;
  need(int(outStart,sides.out.first,sides.out.last-before)&&int(inStart,sides.in.first,sides.in.last-after),'declared picture trims need original native handles');
  const picture={outStart,inStart,before,after},sample0=sample(rate,startFrame),sampleEnd=sample(rate,exclusiveEnd),
    pictureCutSample=sample(rate,pictureCut),sampleCount=sampleEnd-sample0,
    clock={...rate,startFrame,exclusiveEnd,pictureCut,sampleRate:SAMPLE_RATE,sample0,sampleEnd,pictureCutSample};
  const fixedOffset={out:sample(rate,outStart)-sample0,in:sample(rate,inStart)-pictureCutSample};
  const pictures=Array.from({length:before+after},(_,i)=>{
    const side=i<before?'out':'in',sourceFrame=i<before?outStart+i:inStart+i-before,
      a=sides[side],f=a.frames[sourceFrame-a.first],native=startFrame+i,offset=fixedOffset[side];
    need(sample(rate,sourceFrame)-sample(rate,native)===offset&&sample(rate,sourceFrame+1)-sample(rate,native+1)===offset,
      'source and output sample phases differ on native picture frame '+native);
    return {side,frame:native,native:f};
  });
  const options=list(q.options,1,10,need,'authorized sample cuts').map(o=>{
    const f=rec(o,['id','offsetSamples','preference'],need,'sample cut candidate'),{id:k,offsetSamples,preference=0}=f;
    const seam=pictureCutSample+offsetSamples;
    need(id(k)&&int(offsetSamples,-SAMPLE_RATE,SAMPLE_RATE)&&(kind==='j'?offsetSamples<0:offsetSamples>0)&&
      int(preference,-1000,1000)&&int(seam,sample0+4,sampleEnd-4),'candidate changes direction or exceeds authorized sample clock');
    return {id:k,offsetSamples,preference,seam};
  });
  need(new Set(options.map(a=>a.id)).size===options.length&&new Set(options.map(a=>a.seam)).size===options.length,'duplicate split choices');
  const options0=rec(q.fit??{},['window','maxJump16','maxSlopeDelta16','maxLevelDeltaDb','minRms16'],need,'fit splice guard'),
    {window=24,maxJump16=180,maxSlopeDelta16=150,maxLevelDeltaDb=10,minRms16=10}=options0;
  need(int(window,8,128)&&num(maxJump16,1,5000)&&num(maxSlopeDelta16,1,5000)&&num(maxLevelDeltaDb,0,18)&&num(minRms16,2,500),'bad splice guards');
  const fit={window,maxJump16,maxSlopeDelta16,maxLevelDeltaDb,minRms16};
  const cues=list(q.cues,1,12,need,'measured protected cues').map(o=>{
    const a=rec(o,['id','side','phase','sourceSamples','allowedOutput','minRms16','minPeak16','pcmSha256'],need,'protected sample cue'),
      {id:k,side,phase,minRms16=100,minPeak16=180,pcmSha256}=a;
    need(id(k)&&['out','in'].includes(side)&&['fit','witness'].includes(phase)&&num(minRms16,10,15000)&&
      num(minPeak16,10,31000)&&(pcmSha256===undefined||isHash(pcmSha256)),'invalid cue scope or amplitude/hash claim');
    const ownSound=sides[side].sound,
      src=tuple(a.sourceSamples,2,ownSound.sample0,ownSound.sampleEnd,need,'original cue samples',int),
      allowed=tuple(a.allowedOutput,2,0,sampleCount,need,'relative output audio permissions',int);
    need(src[1]-src[0]>=12&&allowed[0]<allowed[1]&&allowed[1]-allowed[0]>=src[1]-src[0],'invalid native cue or authorized output window');
    return {id:k,side,phase,sourceSamples:src,allowedOutput:allowed,minRms16,minPeak16,pcmSha256:pcmSha256??null};
  });
  need(new Set(cues.map(x=>x.id)).size===cues.length,'duplicate cue names');
  const overlaps=(a,b)=>a[0]<b[1]&&b[0]<a[1];
  need(!cues.some((x,i)=>cues.slice(0,i).some(b=>x.side===b.side&&overlaps(x.sourceSamples,b.sourceSamples))),
    'use separate original audio cue evidence windows');
  const room=list(q.room,1,5,need,'independent room windows').map(o=>{
    const v=rec(o,['id','before','after','maxLevelDeltaDb','maxBalanceDeltaDb','maxDcStep16','minRms16'],need,'room holdout'),
      {id:k,maxLevelDeltaDb=3,maxBalanceDeltaDb=4,maxDcStep16=180,minRms16=12}=v;
    need(id(k)&&num(maxLevelDeltaDb,.1,12)&&num(maxBalanceDeltaDb,.1,12)&&num(maxDcStep16,1,1500)&&num(minRms16,2,500),'invalid withheld room limits');
    const a=tuple(v.before,2,-9600,-window,need,'room before span',int),
      b=tuple(v.after,2,window,9600,need,'room after span',int);
    need(a[1]-a[0]>=24&&b[1]-b[0]>=24,'held-out room windows need enough distinct samples outside near-seam fit');
    return {id:k,before:a,after:b,maxLevelDeltaDb,maxBalanceDeltaDb,maxDcStep16,minRms16};
  });
  need(new Set(room.map(r=>r.id)).size===room.length&&
    !room.some((r,i)=>room.slice(0,i).some(a=>overlaps(r.before,a.before)||overlaps(r.after,a.after))),
    'held-out room windows must themselves be disjoint');
  const pictureGuards=list(q.pictureGuards,2,8,need,'actual source picture witnesses').map(o=>{
    const p=rec(o,['id','outputFrame','side','rect','rgb','tolerance8','minPixels'],need,'picture cue'),
      {id:k,outputFrame,side,tolerance8=8,minPixels=8}=p,rect=list(p.rect,4,4,need,'picture cue rectangle');
    need(id(k)&&int(outputFrame,startFrame,exclusiveEnd-1)&&['out','in'].includes(side)&&int(tolerance8,0,25)&&
      int(minPixels,3,2000)&&rect.every((a,i)=>int(a,0,i%2?h:w))&&rect[0]<rect[2]&&rect[1]<rect[3]&&
      (rect[2]-rect[0])*(rect[3]-rect[1])>=minPixels,'invalid picture check');
    return {id:k,outputFrame,side,rect,rgb:tuple(p.rgb,3,0,255,need,'picture RGB signal',int),tolerance8,minPixels};
  });
  need(new Set(pictureGuards.map(g=>g.id)).size===pictureGuards.length&&
    new Set(pictureGuards.map(g=>g.side)).size===2,'need independent picture holds on both sides of the cut');
  return {name,kind,w,h,size,sides,rate,clock,picture,pictures,pictureGuards,fixedOffset,fit,room,cues,options,expectedKey:q.expectedKey};
}
const db=(a,b)=>20*Math.log10(a/b);
function local(a,start,count){
  return a.bytes.subarray(4*(start-a.sample0),4*(start-a.sample0+count));
}
function inspectPcm(b){
  const frames=b.length/4,sum=[0,0],sq=[0,0],peak=[0,0];
  for(let i=0;i<frames;i++)for(let c=0;c<2;c++){
    const x=b.readInt16LE(4*i+2*c);sum[c]+=x;sq[c]+=x*x;peak[c]=Math.max(peak[c],Math.abs(x));
  }
  return {rms:sq.map(x=>Math.sqrt(x/frames)),dc:sum.map(x=>x/frames),peak};
}
function clipAudio(q,c){
  const a=q.clock,offsets=q.fixedOffset,names=['out','in'],splits=[a.sample0,c.seam,a.sampleEnd],spans=[];
  for(let i=0;i<2;i++){
    const side=names[i],start=splits[i]+offsets[side],end=splits[i+1]+offsets[side],b=q.sides[side].sound,n=end-start;
    if(start<b.sample0||end>b.sampleEnd)return null;
    spans.push({side,source:[start,end],output:[splits[i]-a.sample0,splits[i+1]-a.sample0],
      file:[start-b.sample0,end-b.sample0],pcmSha256:sha(local(b,start,n))});
  }
  const out=Buffer.concat(spans.map(x=>local(q.sides[x.side].sound,x.source[0],x.source[1]-x.source[0])));
  return {spans,out,seam:c.seam-a.sample0};
}
function roundedPcm(o){return {rms:o.rms.map(R),dc:o.dc.map(R),peak:o.peak};}
function fitSeam(q,clip){
  const {out,seam}=clip,n=out.length/4,{window}=q.fit;
  if(seam-window<0||seam+window>n)return {state:'refused',reason:'near_seam_support_absent'};
  const before=inspectPcm(out.subarray(4*(seam-window),4*seam)),after=inspectPcm(out.subarray(4*seam,4*(seam+window))),
    jump=[],slope=[];
  for(let c=0;c<2;c++){
    const g=i=>out.readInt16LE(4*(seam+i)+2*c);
    jump.push(Math.abs(g(0)-g(-1)));slope.push(Math.abs((g(1)-g(0))-(g(-1)-g(-2))));
  }
  const loud=Math.min(...before.rms,...after.rms)>=q.fit.minRms16,
    level=loud?before.rms.map((x,i)=>Math.abs(db(x,after.rms[i]))):null;
  const reason=!loud?'near_seam_room_too_weak':Math.max(...jump)>q.fit.maxJump16?'native_pcm_jump':
    Math.max(...slope)>q.fit.maxSlopeDelta16?'native_pcm_slope_jump':Math.max(...level)>q.fit.maxLevelDeltaDb?'near_seam_level_delta':null;
  return {state:reason?'refused':'passed',reason,jump16:jump,slopeDelta16:slope,levelDeltaDb:level?.map(R)??null,
    before:roundedPcm(before),after:roundedPcm(after)};
}
function cueAudit(q,clip,phase){
  return q.cues.filter(c=>c.phase===phase).map(c=>{
    const sp=clip.spans.find(x=>x.side===c.side),[a,b]=c.sourceSamples,shown=[a-q.fixedOffset[c.side]-q.clock.sample0,b-q.fixedOffset[c.side]-q.clock.sample0];
    const full=a>=sp.source[0]&&b<=sp.source[1],permitted=shown[0]>=c.allowedOutput[0]&&shown[1]<=c.allowedOutput[1];
    let audit=null,digest=null,reason=!full?'protected_original_cue_truncated':!permitted?'protected_cue_outside_output_permission':null;
    if(!reason){
      const o=clip.out.subarray(4*shown[0],4*shown[1]),m=inspectPcm(o);
      const original=local(q.sides[c.side].sound,a,b-a);
      digest=sha(o);audit=roundedPcm(m);
      if(!o.equals(original)||c.pcmSha256!==null&&digest!==c.pcmSha256)reason='protected_cue_digest_mismatch';
      else if(Math.min(...m.rms)<c.minRms16||Math.min(...m.peak)<c.minPeak16)reason='protected_signal_unobserved';
    }
    return {id:c.id,side:c.side,phase,state:reason?'refused':'passed',reason,sourceSamples:[a,b],projectedOutput:shown,pcmSha256:digest,signal:audit};
  });
}
function roomAudit(q,clip){
  const {out,seam}=clip,span=out.length/4;
  return q.room.map(c=>{
    const before=c.before.map(d=>seam+d),after=c.after.map(d=>seam+d);
    let reason=before[0]<0||after[1]>span?'withheld_room_outside_original_audio':null;
    const overheard=q.cues.some(x=>{
      const p=x.sourceSamples.map(s=>s-q.fixedOffset[x.side]-q.clock.sample0);
      return [before,after].some(z=>p[0]<z[1]&&z[0]<p[1]);
    });
    if(overheard)reason='withheld_room_overlaps_protected_cue';
    if(reason)return {id:c.id,state:'refused',reason,before,after};
    const a=inspectPcm(out.subarray(4*before[0],4*before[1])),b=inspectPcm(out.subarray(4*after[0],4*after[1]));
    const strong=Math.min(...a.rms,...b.rms)>=c.minRms16,level=strong?a.rms.map((v,k)=>Math.abs(db(v,b.rms[k]))):null,
      balance=strong?Math.abs(db(a.rms[0],a.rms[1])-db(b.rms[0],b.rms[1])):null,dc=a.dc.map((v,i)=>Math.abs(v-b.dc[i]));
    reason=!strong?'withheld_room_signal_unobserved':Math.max(...level)>c.maxLevelDeltaDb?'withheld_room_level_delta':
      balance>c.maxBalanceDeltaDb?'withheld_room_stereo_balance_delta':Math.max(...dc)>c.maxDcStep16?'withheld_room_dc_step':null;
    return {id:c.id,state:reason?'refused':'passed',reason,before,after,
      beforeSignal:roundedPcm(a),afterSignal:roundedPcm(b),levelDeltaDb:level?.map(R)??null,balanceDeltaDb:balance===null?null:R(balance),dcStep16:dc.map(R)};
  });
}
function pictureAudit(q){
  return q.pictureGuards.map(g=>{
    const p=q.pictures[g.outputFrame-q.clock.startFrame],rgb=p.native.rgb,[l,t,r,b]=g.rect;
    let count=0;
    for(let y=t;y<b;y++)for(let x=l;x<r;x++){
      const i=3*(y*q.w+x);if(g.rgb.every((v,c)=>Math.abs(v-rgb[i+c])<=g.tolerance8))count++;
    }
    const reason=p.side!==g.side?'picture_cue_on_wrong_side':count<g.minPixels?'picture_cue_not_observed':null;
    return {id:g.id,state:reason?'refused':'passed',reason,outputFrame:g.outputFrame,originalSourceFrame:p.native.sourceFrame,side:p.side,pixelCount:count};
  });
}
const T=(value,rate)=>({OTIO_SCHEMA:'RationalTime.1',value,rate});
const range=(start,duration)=>({OTIO_SCHEMA:'TimeRange.1',start_time:T(start,SAMPLE_RATE),duration:T(duration,SAMPLE_RATE)});
function editorial(q,m,checkedCues){
  const fps=q.rate.num/q.rate.den,P=q.picture,
    tab=(id,source,start,n)=>({id,source,outputFrames:n,pins:[{at:0,frame:start},{at:n,frame:start+n}]});
  const data={format:'auteur.editorial-turnover/1',name:q.name,globalStartFrame:q.clock.startFrame,
    edit:{fps,sources:{outgoing:{fps,frames:q.sides.out.last},incoming:{fps,frames:q.sides.in.last}},
      segments:[tab('outgoing-picture','outgoing',P.outStart,P.before),tab('incoming-picture','incoming',P.inStart,P.after)]},
    media:{outgoing:{file:'outgoing-picture.mov',sourceFrame0:q.sides.out.first,frames:q.sides.out.frames.length},
      incoming:{file:'incoming-picture.mov',sourceFrame0:q.sides.in.first,frames:q.sides.in.frames.length}}};
  const edit=exportEditorialOtio(data);
  if(edit.report.state!=='exported')return null;
  const main=m.spans.map(x=>{
    const available=q.sides[x.side].sound,track=x.side==='out'?'outgoing':'incoming';
    return {OTIO_SCHEMA:'Clip.2',name:track+' PCM',source_range:range(x.file[0],x.file[1]-x.file[0]),
      metadata:{auteur:{sourceAbsoluteSamples:x.source,outputRelativeSamples:x.output,pcmSha256:x.pcmSha256}},
      effects:[],markers:[],enabled:true,color:null,active_media_reference_key:'DEFAULT_MEDIA',
      media_references:{DEFAULT_MEDIA:{OTIO_SCHEMA:'ExternalReference.1',name:track+' original stereo PCM',
        available_range:range(0,available.bytes.length/4),available_image_bounds:null,metadata:{},target_url:track+'-sound.wav'}}};
  });
  const marker=(name,color,marked_range,metadata)=>({OTIO_SCHEMA:'Marker.2',name,color,comment:'',marked_range,metadata:{auteur:metadata}});
  const at=q.clock.pictureCut-q.clock.startFrame;
  edit.otio.tracks.children[0].markers.push(marker('picture-cut','BLUE',{OTIO_SCHEMA:'TimeRange.1',start_time:T(at,fps),duration:T(0,fps)},
    {nativePictureFrame:q.clock.pictureCut}));
  const markers=[marker('audio-cut','BLUE',range(m.seam,0),{relativeSample:m.seam}),
    ...checkedCues.map(c=>marker(c.id,'GREEN',range(c.projectedOutput[0],c.projectedOutput[1]-c.projectedOutput[0]),
      {side:c.side,sourceSamples:c.sourceSamples,pcmSha256:c.pcmSha256}))];
  edit.otio.tracks.children.push({OTIO_SCHEMA:'Track.1',name:'Native signed stereo PCM split',kind:'Audio',children:main,
    source_range:null,effects:[],markers,enabled:true,color:null,metadata:{auteur:{sampleRate:SAMPLE_RATE,seamRelativeSamples:m.seam}}});
  return edit;
}
function image(s,q,p){
  const b=encodeDepthRGBA(q.w,q.h,opaqueRGBA(p.native.rgb,q.w*q.h),TAG+' Exact source picture; not an audio or lip-sync witness.');
  const v=b.toString('base64'),sha256=sha(b);
  if(!Array.isArray(s?.images)||s.images.length>=12||s.images.reduce((a,x)=>a+(x.data?.length??0),0)+v.length>OUT)
    return {image:null,sha256,issue:'attachment_budget'};
  s.images.push({mimeType:'image/png',data:v,via:'supplied-split-edit',note:TAG});
  return {image:s.images.length,sha256};
}
export function createSplitEdit({GtaError,s}){
  const need=(v,why)=>{if(!v)throw new GtaError('splitEdit: '+why);},saved=new WeakMap();
  function plan(raw){
    const q=read(raw,need),audition=[];
    for(const c of [...q.options].sort((a,b)=>a.preference-b.preference||(a.id<b.id?-1:1))){
      const m=clipAudio(q,c),a=m?fitSeam(q,m):{state:'refused',reason:'insufficient_native_pcm_handles'},
        cues=m?cueAudit(q,m,'fit'):[];
      audition.push({candidate:c,pass:a.state==='passed'&&cues.every(o=>o.state==='passed'),near:a,cues});
    }
    const winner=audition.find(a=>a.pass),m=winner?clipAudio(q,winner.candidate):null;
    // Evaluate the room, held-out cues and picture guards only after selecting
    // the fit-only winner. Do not select another cut when a holdout vetoes.
    const cues=m?cueAudit(q,m,'witness'):[],room=m?roomAudit(q,m):[],frames=m?pictureAudit(q):[];
    const invalid=[...cues,...room,...frames].find(x=>x.state==='refused'),edit=m&&!invalid?editorial(q,m,[...winner.cues,...cues]):null;
    const reason=!winner?'no_authorized_sample_splice_passed_fit':invalid?'frozen_splice_failed_independent_witnesses':!edit?'native_turnover_refused':null,
      state=reason?'blocked':'checked';
    const bindings=q.pictures.map(row=>({outputFrame:row.frame,side:row.side,sourceFrame:row.native.sourceFrame,
      sourceSha256:row.native.sourceSha256,pictureRgbSha256:row.native.rgbSha256}));
    const editKey=sha(JSON.stringify({format:FORMAT,kind:q.kind,clock:q.clock,fit:q.fit,room:q.room,cues:q.cues,
      options:q.options,picture:q.picture,pictureGuards:q.pictureGuards,
      sources:Object.fromEntries(Object.entries(q.sides).map(([k,a])=>[k,{sample0:a.sound.sample0,pcmSha256:a.sound.pcmSha256,allStills:a.frames.map(b=>b.sourceSha256)}])),
      audition,selected:winner?.candidate??null,bindings,audio:m?.spans??null,
      finalPcmSha256:m?sha(m.out):null,independent:{cues,room,frames},delivered:edit!==null}));
    if(q.expectedKey!==undefined&&q.expectedKey!==editKey)return {...scope(),state:'blocked',reason:'edit_key_mismatch',editKey};
    const audit=audition.map(x=>({id:x.candidate.id,offsetSamples:x.candidate.offsetSamples,passedFit:x.pass,nearReason:x.near.reason,
      firstCueFailure:x.cues.find(z=>z.state==='refused')?.reason??null}));
    const p={...scope(),state,reason,editKey,kind:q.kind,clock:{...q.clock},selected:winner?.candidate.id??null,audition:audit,
      independent:{testedCandidate:winner?.candidate.id??null,cues:cues.length,room:room.length,picture:frames.length,firstFailure:invalid?.reason??null}};
    saved.set(p,{q,edit,bindings,winner,m,cues,room,frames,state,editKey});
    return p;
  }
  function inspect(p,options={}){
    const o=saved.get(p);need(o,'expected original same-script split edit report');
    const {frame=o.q.clock.pictureCut,attach=true}=rec(options,['frame','attach'],need,'diagnostic options'),
      {startFrame,exclusiveEnd}=o.q.clock;
    need(int(frame,startFrame,exclusiveEnd-1)&&typeof attach==='boolean','invalid original picture frame');
    const j=frame-startFrame,x=o.q.pictures[j],p0=o.bindings[j];
    return {...scope(),state:o.state==='checked'?'checked_edit':'diagnostic_refusal',editKey:o.editKey,
      seam:o.winner?{...o.winner.candidate,relativeSample:o.m.seam,near:structuredClone(o.winner.near)}:null,
      picture:{...p0},cues:structuredClone([...(o.winner?.cues??[]),...o.cues]),
      room:structuredClone(o.room),pictureGuards:structuredClone(o.frames),images:attach?image(s,o.q,x):null};
  }
  function handoff(p){
    const o=saved.get(p);need(o,'expected original same-script split edit report');
    if(o.state!=='checked')return {...scope(),state:'blocked',reason:'no_complete_checked_split_edit',editKey:o.editKey};
    return {...scope(),state:'verified',kind:o.q.kind,editKey:o.editKey,selected:o.winner.candidate.id,clock:{...o.q.clock},size:[...o.q.size],
      picture:o.bindings.map(x=>({...x})),sound:{spans:structuredClone(o.m.spans),seamRelativeSample:o.m.seam,
        sampleFrames:o.m.out.length/4,pcmSha256:sha(o.m.out),cues:structuredClone([...o.winner.cues,...o.cues])},rateNoConversion:true};
  }
  function payload(p){
    const o=saved.get(p);need(o?.state==='checked','only an independently checked native split edit can produce render bytes');
    return {picture:o.q.pictures.map(x=>Buffer.from(x.native.rgb)),pcm:Buffer.from(o.m.out),otio:structuredClone(o.edit.otio),
      sources:Object.fromEntries(Object.entries(o.q.sides).map(([k,a])=>[k,{picture:a.frames.map(x=>Buffer.from(x.rgb)),pcm:Buffer.from(a.sound.bytes)}]))};
  }
  return {api:{plan,inspect,handoff},payload};
}
export function install({GtaError,s}){return {globals:{splitEdit:createSplitEdit({GtaError,s}).api}};}
