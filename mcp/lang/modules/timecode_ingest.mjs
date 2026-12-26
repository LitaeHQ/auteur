// Homogeneous picture timecode and editable angle alignment; no camera or game I/O.
import { isProxy } from 'node:util/types';

const tags=['timecode','SMPTE','drop frame','tmcd','multi-camera sync','edit ingest','media metadata','OpenTimelineIO','midnight rollover'];
const profileExample='const cfg={rate:"30000/1001",dropFrame:true};';
const alignExample='const p=timecodeIngest.plan({format:"auteur.timecode-ingest/1",title:"Night arrival",clock:{rate:"30000/1001",dropFrame:true},origin:{code:"23:59:59;27",day:0},frames:12,minSharedFrames:5,clips:[{id:"wide",file:"wide.mov",start:{code:"23:59:59;25",day:0},frames:20},{id:"close",file:"close.mov",start:{code:"00:00:00;00",day:1},frames:12}]}); ';
export const api=[
  {name:'timecodeIngest.frame',tags,sig:'timecodeIngest.frame({rate,dropFrame},[{code,day},...])',
    returns:'{state:"mapped",rows:[{code,day,absoluteFrame,frameOfDay}],clock,externalSyncVerified:null,executed:false}',
    summary:'Offline. Read valid supplied SMPTE-address-style labels at one exact supported fractional or integer picture rate, with explicit day number. Reject illegal drop-frame labels instead of silently shifting footage. No clock, movie or game read.',
    example:profileExample+'return timecodeIngest.frame(cfg,[{code:"00:01:00;02",day:0}]);'},
  {name:'timecodeIngest.label',tags,sig:'timecodeIngest.label({rate,dropFrame},[absoluteFrame,...])',
    returns:'{state:"mapped",rows:[{code,day,absoluteFrame,frameOfDay}],clock,externalSyncVerified:null,executed:false}',
    summary:'Offline. Convert monotonic frame indices to the supported picture-label clock. Explicitly emits the day across midnight rollover; never claims calendar or wall time.',
    example:profileExample+'return timecodeIngest.label(cfg,[1799,1800,17982,2589408]);'},
  {name:'timecodeIngest.plan',tags,sig:'timecodeIngest.plan({format,title,clock,origin,frames,clips,minSharedFrames?})',
    returns:'{state:"planned"|"blocked",angles,commonSpan,origin,exclusiveEnd,externalSyncVerified:null,executed:false}',
    summary:'Offline. Lay native clip ranges on parallel angle tracks using supplied start labels and explicit day epochs. Preserve relative gaps, handles and shared overlap without inventing subframes or camera sync. CLI tools/post/ingest-timecode.mjs verifies MOV timecode metadata and actual contiguous PTS before emitting an editable OTIO stack.',
    example:alignExample+'return p;'},
  {name:'timecodeIngest.framesAt',tags,sig:'timecodeIngest.framesAt(originalPlan,[editFrame,...])',
    returns:'{state:"mapped",rows:[{editFrame,code,day,angles}],externalSyncVerified:null,executed:false}',
    summary:'Offline. From the original angle-plan receipt, return the native source frame inside each available angle, and gaps where a source never covered that timeline frame.',
    example:alignExample+'return timecodeIngest.framesAt(p,[0,3,11]);'},
];

const clocks=new Map([['24000/1001',[24000,1001,24]],['24/1',[24,1,24]],['25/1',[25,1,25]],['30000/1001',[30000,1001,30]],['30/1',[30,1,30]]]);
const int=(x,a,b)=>Number.isInteger(x)&&x>=a&&x<=b;
const id=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(x);
const titleOk=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9 _.,()-]{0,63}$/.test(x);
const pad=x=>String(x).padStart(2,'0');
const scope={source:'supplied-timecode-addresses',executed:false,externalSyncVerified:null,gameVerified:null,
  limits:'Picture addresses and native clip ranges only. No jam sync, real wall clock, overlapping performance, drift or synchronized sound asserted.'};
export const clipPath=x=>typeof x==='string'&&x.length<=96&&/\.mov$/i.test(x)&&x.split('/').every(s=>
  /^[A-Za-z0-9][A-Za-z0-9_.-]{0,47}$/.test(s)&&!s.endsWith('.')&&!/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(s));
const TC=/^(\d\d):(\d\d):(\d\d)([:;])(\d\d)$/;

// Count only omitted label numbers; no media frames are omitted.
const firstMinute=(minute,p)=>minute*60*p.nominal-p.drop*(minute-Math.floor(minute/10)-(minute%10?1:0));
function decodeClock(clock,code,day,need) {
  const x=typeof code==='string'?TC.exec(code):null;
  need(x&&int(day,0,1000),'need HH:MM:SS:FF or HH:MM:SS;FF and an explicit day 0..1000');
  const h=+x[1],m=+x[2],s=+x[3],f=+x[5];
  need(int(h,0,23)&&int(m,0,59)&&int(s,0,59)&&int(f,0,clock.nominal-1)&&x[4]===(clock.drop?';':':'),
    'wrong timecode field or unexpected drop/non-drop separator');
  need(!(clock.drop&&m%10&&s===0&&f<clock.drop),'drop-frame label does not exist in this minute');
  const minute=60*h+m,frameOfDay=(minute*60+s)*clock.nominal+f-clock.drop*(minute-Math.floor(minute/10));
  return {code,day,absoluteFrame:day*clock.dayFrames+frameOfDay,frameOfDay};
}
function encodeClock(clock,absoluteFrame,need) {
  need(int(absoluteFrame,0,1001*clock.dayFrames-1),'absolute frame outside known day range');
  const day=Math.floor(absoluteFrame/clock.dayFrames),f=absoluteFrame%clock.dayFrames;
  let lo=0,hi=1440;
  while(hi-lo>1){const mid=(lo+hi)>>1;if(firstMinute(mid,clock)<=f)lo=mid;else hi=mid;}
  const label=f-firstMinute(lo,clock)+(lo%10?clock.drop:0);
  const h=Math.floor(lo/60),m=lo%60,s=Math.floor(label/clock.nominal),tail=label%clock.nominal;
  return {code:pad(h)+':'+pad(m)+':'+pad(s)+(clock.drop?';':':')+pad(tail),day,absoluteFrame,frameOfDay:f};
}

export function install({GtaError}) {
  const saved=new WeakMap();
  const need=(ok,msg)=>{if(!ok)throw new GtaError('timecodeIngest: '+msg);};
  function value(o,k){const d=Object.getOwnPropertyDescriptor(o,k);need(d?.enumerable&&Object.hasOwn(d,'value'),'plain own data fields required');return d.value;}
  function rec(o,keys,where){
    need(o&&typeof o==='object'&&!Array.isArray(o)&&!isProxy(o),'expected '+where+' record');
    const p=Object.getPrototypeOf(o), xs=Reflect.ownKeys(o);
    need((p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null)&&xs.every(k=>typeof k==='string'&&keys.includes(k)),
      'invalid '+where+' fields');
    return Object.fromEntries(xs.map(k=>[k,value(o,k)]));
  }
  function list(o,min,max,where){
    need(Array.isArray(o)&&!isProxy(o)&&int(o.length,min,max)&&Reflect.ownKeys(o).length===o.length+1,
      'expected dense bounded '+where+' array');
    return Array.from({length:o.length},(_,i)=>value(o,i));
  }
  function cfg(raw) {
    const {rate,dropFrame}=rec(raw,['rate','dropFrame'],'clock');
    need(typeof rate==='string'&&clocks.has(rate)&&typeof dropFrame==='boolean'&&(!dropFrame||rate==='30000/1001'),
      'supported 23.976, 24, 25, 29.97 or 30 exact clocks; drop only at 30000/1001');
    const [num,den,nominal]=clocks.get(rate),drop=dropFrame?2:0;
    return {rate,num,den,nominal,dropFrame,drop,dayFrames:nominal*86400-drop*(1440-144)};
  }
  function labelInfo(o,p) {
    const {code,day}=rec(o,['code','day'],'address');
    return decodeClock(p,code,day,need);
  }
  function frame(spec,marks) {
    const clock=cfg(spec);
    return {...scope,state:'mapped',clock,rows:list(marks,1,48,'addresses').map(o=>labelInfo(o,clock))};
  }
  function label(spec,numbers) {
    const clock=cfg(spec);
    return {...scope,state:'mapped',clock,rows:list(numbers,1,48,'absolute frames').map(n=>encodeClock(clock,n,need))};
  }
  function plan(raw){
    const {format,title,clock,origin,frames,clips,minSharedFrames=1}=rec(raw,
      ['format','title','clock','origin','frames','clips','minSharedFrames'],'angle plan');
    need(format==='auteur.timecode-ingest/1'&&titleOk(title)&&int(frames,1,18000)&&int(minSharedFrames,0,frames),
      'invalid version, title, preview length or minimum common coverage');
    const c=cfg(clock),o=labelInfo(origin,c),p=o.absoluteFrame,z=p+frames,end=encodeClock(c,z,need);
    const names=new Set();
    const angles=list(clips,2,8,'angles').map(o=>{
      const {id:name,file,start,frames:n}=rec(o,['id','file','start','frames'],'angle');
      need(id(name)&&!names.has(name.toLowerCase())&&clipPath(file)&&int(n,1,216000),'need distinct angle IDs, local MOV references and native frame counts');
      names.add(name.toLowerCase());
      const a=labelInfo(start,c),startFrame=a.absoluteFrame,endFrame=startFrame+n;
      const lo=Math.max(p,startFrame),hi=Math.min(z,endFrame),l=Math.max(0,hi-lo);
      encodeClock(c,endFrame,need);
      return {id:name,file,mediaStart:startFrame,mediaFrames:n,start:a,frames:l,firstEditFrame:l?lo-p:null,
        firstSourceFrame:l?lo-startFrame:null,gapBefore:l?lo-p:frames,gapAfter:l?z-hi:0};
    });
    const overlapStart=Math.max(p,...angles.map(a=>a.mediaStart)),overlapEnd=Math.min(z,...angles.map(a=>a.mediaStart+a.mediaFrames));
    const shared=Math.max(0,overlapEnd-overlapStart),commonSpan=shared?{startFrame:overlapStart-p,endFrame:overlapEnd-p,frames:shared}:null;
    const r={...scope,state:'planned',title,clock:{...c},origin:{...o},exclusiveEnd:end,frames,
      angles:angles.map(a=>({...a,start:{...a.start}})),commonSpan};
    if(shared<minSharedFrames)return {...r,state:'blocked',reason:'insufficient-common-coded-frame-overlap',minSharedFrames};
    saved.set(r,{title,clock:c,origin:o,frames,angles});
    return r;
  }
  function localPlan(p) {
    const savedPlan=saved.get(p);
    need(savedPlan,'use the original successful angle plan from this run');
    return structuredClone(savedPlan);
  }
  function framesAt(p,numbers){
    const v=localPlan(p);
    return {...scope,state:'mapped',rows:list(numbers,1,32,'edit frames').map(editFrame=>{
      need(int(editFrame,0,v.frames-1),'edit frame outside exclusive plan span');
      const f=v.origin.absoluteFrame+editFrame;
      const t=encodeClock(v.clock,f,need);
      return {editFrame,code:t.code,day:t.day,angles:v.angles.map(a=>{
        const offset=f-a.mediaStart;
        return {id:a.id,sourceFrame:int(offset,0,a.mediaFrames-1)?offset:null};
      })};
    })};
  }
  function otio(p) {
    const v=localPlan(p),fps=v.clock.num/v.clock.den;
    const rt=value=>({OTIO_SCHEMA:'RationalTime.1',rate:fps,value});
    const range=(start,frames)=>({OTIO_SCHEMA:'TimeRange.1',start_time:rt(start),duration:rt(frames)});
    const item=(type,name,source_range=null,metadata={})=>({OTIO_SCHEMA:type,name,source_range,metadata,effects:[],markers:[],enabled:true});
    const tracks=v.angles.map(a=>{
      const children=[];
      if(a.gapBefore)children.push(item('Gap.1','Missing head',range(0,a.gapBefore)));
      if(a.frames){
        const reference={OTIO_SCHEMA:'ExternalReference.1',name:a.id,metadata:{},available_range:range(a.mediaStart,a.mediaFrames),
          available_image_bounds:null,target_url:a.file};
        children.push({...item('Clip.2',a.id,range(a.mediaStart+a.firstSourceFrame,a.frames),
          {auteur:{sourceStartCode:a.start.code,sourceStartDay:a.start.day,firstSourceFrame:a.firstSourceFrame}}),
          media_references:{DEFAULT_MEDIA:reference},active_media_reference_key:'DEFAULT_MEDIA'});
      }
      if(a.gapAfter)children.push(item('Gap.1','Missing tail',range(0,a.gapAfter)));
      return {...item('Track.1',a.id),kind:'Video',children};
    });
    return {OTIO_SCHEMA:'Timeline.1',name:v.title,global_start_time:rt(v.origin.absoluteFrame),
      metadata:{auteur:{format:'auteur.timecode-angle-stack/1',rate:v.clock.rate,dropFrame:v.clock.dropFrame,
        origin:v.origin,externalSyncVerified:null,gameVerified:null}},
      tracks:{...item('Stack.1','Candidate angles'),children:tracks}};
  }
  return {globals:{timecodeIngest:{frame,label,plan,framesAt}},otio};
}
