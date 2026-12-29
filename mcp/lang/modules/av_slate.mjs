// Author and audit distinct synthetic picture/tone slate witnesses.
import { isProxy } from 'node:util/types';

const tags=['a/v sync','encoded timing','slate','audio drift','delivery check','verification'];
const ids=[1,2,4,7],tones=[650,910,1330,1730],cueTimes=[.48,1.21,2.29,3.63];
const format='auteur.av-slate/1';
const rates=['24/1','25/1','30/1','24000/1001','30000/1001'];
const info={source:'supplied-synthetic-slate',gameVerified:null,captureLatencyVerified:null,executed:false};
const limits='Synthetic slate signals and supplied encoded presentation coordinates only. No human perception, display, microphone, game, camera transport or live latency verification.';
export const api=[{
  name:'avSlate.plan',tags,sig:'avSlate.plan({frameRate="24/1",offsetMs=0,driftPpm=0}={})',
  returns:'{state:"planned",frames,frameRate,marks:[{id,frame,pictureMs,soundMs,toneHz}],captureLatencyVerified:null}',
  summary:'Offline. Design an irregularly spaced coded picture/tone slate, with optional deliberately injected offset and drift. No image, audio or file access. Use tools/post/av-slate.mjs for actual MOV and encoded-media audit.',
  example:'return avSlate.plan({frameRate:"24000/1001",offsetMs:40,driftPpm:2000})',
},{
  name:'avSlate.audit',tags,sig:'avSlate.audit({picture:[{id,atMs}], sound:[{id,fromMs,toMs}], toleranceMs=2})',
  returns:'{state:"within"|"outside"|"inconclusive",offsets,drift,missing,duplicates,captureLatencyVerified:null}',
  summary:'Offline. Pair unique coded slate witnesses by ID, never by order alone. Bound signed soundtrack offset from encoded frame presentation and audio onset intervals, and distinguish possible drift from measured disagreement.',
  example:'return avSlate.audit({picture:[{id:1,atMs:500}],sound:[{id:1,fromMs:501,toMs:502}]})',
}];
const finite=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b;

function record(o,allowed,need) {
  need(o!==null&&typeof o==='object'&&!Array.isArray(o)&&!isProxy(o),'expected plain data');
  const proto=Object.getPrototypeOf(o);
  need(proto===null||!isProxy(proto)&&Object.getPrototypeOf(proto)===null,'expected a plain record');
  return Object.fromEntries(Reflect.ownKeys(o).map(k=>{
    const d=Object.getOwnPropertyDescriptor(o,k);
    need(allowed.includes(k)&&d.enumerable&&'value' in d,'unexpected fields or accessors');
    return [k,d.value];
  }));
}
function array(input,need) {
  need(Array.isArray(input)&&!isProxy(input)&&input.length<=12,'use a bounded witness array');
  return Array.from({length:input.length},(_,i)=>{
    const d=Object.getOwnPropertyDescriptor(input,String(i));
    need(d?.enumerable&&'value' in d,'witness list must be dense plain data');return d.value;
  });
}
export function install({GtaError}) {
  const need=(ok,why)=>{if(!ok) throw new GtaError('avSlate: '+why);};
  function plan(input={}) {
    const {frameRate='24/1',offsetMs=0,driftPpm=0}=record(input,['frameRate','offsetMs','driftPpm'],need);
    need(rates.includes(frameRate)&&finite(offsetMs,-150,150)&&finite(driftPpm,-20000,20000),
      'invalid slate clock, offset or drift');
    const [a,b]=frameRate.split('/').map(Number),fps=a/b,frames=Math.floor(4.5*fps);
    const st=cueTimes.map(s=>Math.round(s*fps)*1000/fps);
    const marks=st.map((pictureMs,i)=>({id:ids[i],toneHz:tones[i],
      frame:Math.round(pictureMs*fps/1000),pictureMs,soundMs:pictureMs+offsetMs+(pictureMs-st[0])*driftPpm/1e6,
      pictureFrames:3,toneMs:70}));
    return {...info,state:'planned',format,frameRate,fps,frames,width:128,height:64,sampleRate:48000,
      offsetMs,driftPpm,marks,limits};
  }
  function audit(input) {
    const {picture,sound,toleranceMs=2}=record(input,['picture','sound','toleranceMs'],need);
    need(finite(toleranceMs,.1,100),'invalid encoded offset tolerance');
    function list(samples,kind) {
      return array(samples,need).map(x=>{
        const w=record(x,kind==='picture'?['id','atMs']:['id','fromMs','toMs'],need);
        need(ids.includes(w.id),'unknown slate cue ID');
        if(kind==='picture') need(finite(w.atMs,-10000,30000),'invalid frame presentation coordinate');
        else need(finite(w.fromMs,-10000,30000)&&finite(w.toMs,w.fromMs,30000)&&w.toMs-w.fromMs<=10,
          'invalid encoded sound onset interval');
        return w;
      });
    }
    const p=list(picture,'picture'),s=list(sound,'sound'),base={...info,toleranceMs,limits};
    const duplicates=[],missing=[],offsets=[];
    for(const id of ids) {
      const vs=p.filter(x=>x.id===id),as=s.filter(x=>x.id===id);
      if(vs.length>1||as.length>1) duplicates.push({id,picture:vs.length,sound:as.length});
      if(!vs.length||!as.length) missing.push({id,picture:!vs.length,sound:!as.length});
      if(vs.length!==1||as.length!==1) continue;
      const at=vs[0].atMs,earliestMs=as[0].fromMs-at,latestMs=as[0].toMs-at;
      const state=latestMs< -toleranceMs||earliestMs>toleranceMs?'outside':
        earliestMs>=-toleranceMs&&latestMs<=toleranceMs?'within':'inconclusive';
      offsets.push({id,pictureMs:at,earliestMs,latestMs,state});
    }
    const order=xs=>xs.every((x,i)=>!i||xs[i-1]<x);
    const sequential=order(offsets.map(o=>o.pictureMs))&&offsets.every((o,i)=>!i||
      offsets[i-1].pictureMs+offsets[i-1].latestMs<o.pictureMs+o.earliestMs);
    if(duplicates.length||missing.length||!sequential)
      return {...base,state:'inconclusive',reason:'missing, repeated or out-of-sequence coded witnesses',missing,duplicates,offsets,drift:null};
    const a=offsets[0],z=offsets.at(-1),spanMs=z.pictureMs-a.pictureMs;
    const min=(z.earliestMs-a.latestMs)/spanMs*1e6,max=(z.latestMs-a.earliestMs)/spanMs*1e6;
    const drift=spanMs>=1000?{spanMs,earliestPpm:min,latestPpm:max,state:min>0||max<0?'encoded-offset-change':'uncertain-sign'}:null;
    const state=offsets.some(r=>r.state==='outside')?'outside':offsets.every(r=>r.state==='within')?'within':'inconclusive';
    return {...base,state,duplicates,missing,offsets,drift};
  }
  return {globals:{avSlate:{plan,audit}}};
}
