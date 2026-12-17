// Plan a small exact-frame RGB10 DPX lab turnover and genuinely editable shot-owned handles.
import { isProxy } from 'node:util/types';
import { portablePath } from './delivery_bag.mjs';
import { install as makeClock } from './timecode_ingest.mjs';

export const api=[{
  name:'filmLab.plan',tags:['DPX','film lab','image sequence','VFX turnover','editorial','handles','SMPTE timecode','offline'],
  sig:'filmLab.plan({format,title,clock,origin,raster,packing,shots:[{id,startNumber,head,tail,frames:[{file,sha256}]}]})',
  returns:'{state:"planned",clock,raster,programme,shots,filesRead:false,verified:null,gameVerified:null}',
  summary:'Offline. Plan native 10-bit DPX image sequences from exact already-prepared PNG16 frame codes, keeping each shot’s head/tail handles alongside a separate editable OTIO visible cut. No I/O, cadence or color conversion in the planner.',
  example:'const f=(id,c)=>({file:"plates/"+id+".png",sha256:c.repeat(64)});return filmLab.plan({format:"auteur.film-lab/1",title:"Night arrival",clock:{rate:"30000/1001",dropFrame:true},origin:"00:00:59;29",raster:[1240,720],packing:"left-justified-10",shots:[{id:"gate",startNumber:1001,head:1,tail:1,frames:[f("w0","a"),f("w1","b"),f("w2","c"),f("w3","d")]},{id:"room",startNumber:2030,head:1,tail:0,frames:[f("t0","e"),f("t1","f"),f("t2","0")]}]});',
}];

const int=(x,a,b)=>Number.isSafeInteger(x)&&x>=a&&x<=b;
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const key=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,20}$/.test(x);
const cap=440*1024*1024;
export const sequenceName=(id,n)=>'seq/'+id+'/'+id+'.'+String(n).padStart(6,'0')+'.dpx';
export function install({GtaError}){
  const time=makeClock({GtaError}).globals.timecodeIngest,plans=new WeakMap(),
    need=(ok,s)=>{if(!ok)throw new GtaError('filmLab: '+s);};
  function value(o,k){const d=Object.getOwnPropertyDescriptor(o,k);need(d?.enumerable&&Object.hasOwn(d,'value'),'require own data fields');return d.value;}
  function rec(o,keys){
    need(o&&typeof o==='object'&&!Array.isArray(o)&&!isProxy(o),'expected own data record');
    const p=Object.getPrototypeOf(o),k=Reflect.ownKeys(o);
    need((p===null||p&&!isProxy(p)&&Object.getPrototypeOf(p)===null)&&k.every(x=>typeof x==='string'&&keys.includes(x)),
      'invalid manifest field');
    return Object.fromEntries(k.map(x=>[x,value(o,x)]));
  }
  function list(o,min,max){
    need(Array.isArray(o)&&!isProxy(o)&&int(o.length,min,max)&&Reflect.ownKeys(o).length===o.length+1,'expected dense bounded array');
    return Array.from({length:o.length},(_,i)=>value(o,i));
  }
  function plan(x){
    const o=rec(x,['format','title','clock','origin','raster','packing','shots']),clock=rec(o.clock,['rate','dropFrame']);
    const {format,title,origin,packing}=o,[w,h]=list(o.raster,2,2);
    need(format==='auteur.film-lab/1'&&typeof title==='string'&&/^[A-Za-z0-9][A-Za-z0-9 _.(),-]{0,59}$/.test(title)&&
      typeof origin==='string'&&int(w,16,2048)&&int(h,16,1152)&&['left-justified-10','bit-replicated-10'].includes(packing),
      'invalid image-turnover manifest, native frame clock, raster, or integer packing choice');
    const a=time.frame(clock,[{code:origin,day:0}]),start=a.rows[0].absoluteFrame,
      rate=a.clock.num/a.clock.den,boundary=a.clock.dayFrames;
    const ids=new Set(),paths=new Set();
    let at=0,total=0;
    const shots=list(o.shots,1,16).map(y=>{
      const s=rec(y,['id','startNumber','head','tail','frames']);
      const {id,startNumber,head,tail}=s,items=list(s.frames,1,144),n=items.length;
      need(key(id)&&portablePath(sequenceName(id,1))&&!ids.has(id.toLowerCase())&&int(startNumber,1,999999-n)&&int(head,0,Math.min(n-1,24))&&
        int(tail,0,Math.min(n-head-1,24)),'provide a distinct shot, valid sequence numbers and separate bounded handles');
      ids.add(id.toLowerCase());
      const mark=at,trim={start:head,end:n-tail};
      at+=n-head-tail;total+=n;
      const base=start+mark-head;
      need(base>=0&&base+n-1<boundary,'programme plus handles must fit in one DPX timecode day');
      const times=[];
      for(let j=0;j<n;j+=48)times.push(...time.label(clock,Array.from({length:Math.min(48,n-j)},(_,i)=>base+i+j)).rows);
      const media=items.map((v,i)=>{
        const m=rec(v,['file','sha256']),{file,sha256}=m;
        need(typeof file==='string'&&portablePath(file)&&/\.png$/i.test(file)&&digest(sha256),'each picture needs a relative PNG and known digest');
        const prior=paths.has(file.toLowerCase());
        need(!prior,'use a single explicit source entry per pathname, no implicit duplicate/hold');
        paths.add(file.toLowerCase());
        return {file,sha256,timecode:times[i].code,programmeFrame:mark-head+i,sequenceNumber:startNumber+i,relativeDPX:sequenceName(id,startNumber+i),
          role:i<head?'head-handle':i>=n-tail?'tail-handle':'picture'};
      });
      return {id,startNumber,head,tail,trim,atFrame:mark,endFrame:at,length:n,media};
    });
    need(total<=144&&at+start<=boundary&&total*(4*w*h+2048)<=cap,'turnover exceeds the exact-frame/DPX size or day limit');
    const raster=[w,h],programme={origin,absoluteOrigin:start,visibleFrames:at,handleFrames:total-at,deliveredFrames:total};
    const cfg={format,title,clock:{...clock,rateNumber:rate},packing,raster,programme,shots};
    const out={state:'planned',title,clock,raster,packing,programme,
      shots:shots.map(s=>({id:s.id,sourceFrames:s.length,editorial:[s.atFrame,s.endFrame],exposedMediaTrim:[s.trim.start,s.trim.end],
        mediaNumber:[s.startNumber,s.startNumber+s.length],handleLengths:[s.head,s.tail]})),
      filesRead:false,verified:null,gameVerified:null};
    plans.set(out,structuredClone(cfg));
    return out;
  }
  function local(o){need(plans.has(o),'use the original film lab plan');return structuredClone(plans.get(o));}
  return {globals:{filmLab:{plan}},local};
}
