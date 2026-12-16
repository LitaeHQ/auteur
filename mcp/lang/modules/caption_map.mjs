// Project supplied text through an authored edit; no audio, pixel or game access.
import { isProxy } from 'node:util/types';
import { install as makeEdit } from './edit_time.mjs';

const ex='const c=captionMap.plan({edit:{fps:24,sources:{wide:{fps:24,frames:25}},segments:[{id:"opening",source:"wide",outputFrames:12,pins:[{at:0,frame:0},{at:12,frame:12}]}]},sourceCues:[{id:"greeting",source:"wide",from:1,to:12,text:"Welcome."}]}); ';
const tags=['subtitles','captions','accessibility','caption conform','editorial','retime','freeze frame','source time'];
export const api=[{
  name:'captionMap.plan',
  sig:'captionMap.plan({edit, sourceCues?, editCues?})',
  returns:'{state:"projected"|"blocked", fps, outputFrames, projectedEvents, suppressedHolds, unusedCues, transcriptVerified:null}',
  tags,summary:'Offline. Project supplied take-space speech, sound and visible text through an edit-time plan, including repeated uses, speed ramps, hard cuts and held frames. Spoken and sound cues never appear on a modeled silent hold. This does not transcribe, style or verify media. See docs/caption-conform.md.',
  example:ex+'return c',
},{
  name:'captionMap.layoutInput',
  sig:'captionMap.layoutInput(plan,{fromFrame=0,toFrame?,overlap="block"}={})',
  returns:'{state:"ready"|"empty"|"blocked", inputs:{cues,cuts}|null, provenance, range, transcriptVerified:null}',
  tags,summary:'Offline. Turn a bounded excerpt of the original caption projection into caption layout cues on the absolute edit clock. Never drop or silently combine conflicting captions; optional overlap:"join" visibly joins their text. Output is layout input, not a styled or exported subtitle track.',
  example:ex+'return captionMap.layoutInput(c)',
}];

const eps=1e-8;
const evidence={source:'supplied-caption-text-and-authored-edit',executed:false,transcriptVerified:null,mediaSyncVerified:null};
const limits='Authored coordinate mapping only. No transcript, heard dialogue, rendered visibility, styling, or captured media verified.';
const isRecord=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const named=s=>typeof s==='string'&&/^[a-z][a-z0-9_-]{0,31}$/i.test(s)&&!Object.hasOwn(Object.prototype,s);
const number=(n,lo,hi)=>Number.isFinite(n)&&n>=lo&&n<=hi;
const whole=(n,lo,hi)=>Number.isInteger(n)&&number(n,lo,hi);
const blankOrUnsafe=s=>typeof s!=='string'||s.length>240||!s.trim()||/[\p{Cc}\p{Cs}\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/u.test(s);
const lexical=(a,b)=>a<b?-1:a>b?1:0;
const sortedUnique=xs=>[...new Set(xs)].sort((a,b)=>a-b);

function copy(value,need) {
  let left=5400;
  function read(x,depth) {
    need(--left>0&&depth<=9,'spec exceeds its plain-data budget');
    if(typeof x==='string') {need(x.length<=240,'bounded plain strings required');return x;}
    if(typeof x==='number'||typeof x==='boolean') return x;
    need(x!==null && typeof x==='object'&&!isProxy(x),'expected only plain data');
    const arr=Array.isArray(x),proto=Object.getPrototypeOf(x);
    need(arr||proto===null||!isProxy(proto)&&Object.getPrototypeOf(proto)===null,'expected plain records');
    const keys=Reflect.ownKeys(x),v=arr?[]:Object.create(null);
    if(arr) need(keys.pop()==='length'&&keys.length===x.length&&keys.length<=96,'expected a dense bounded array');
    for(const [i,key] of keys.entries()) {
      need(typeof key==='string'&&key.length<=40&&(!arr||key===String(i)),'unexpected plain-data keys');
      const p=Object.getOwnPropertyDescriptor(x,key);
      need(p.enumerable&&'value' in p,'getters and setters are not supported');
      v[key]=read(p.value,depth+1);
    }
    return v;
  }
  return read(value,0);
}

export function install({GtaError}) {
  const plans=new WeakMap(),{editTime}=makeEdit({GtaError}).globals;
  const need=(ok,why)=>{if(!ok) throw new GtaError('captionMap: '+why);};
  const fields=(o,ks,label)=>need(isRecord(o)&&Object.keys(o).every(k=>ks.includes(k)),'invalid '+label+' fields');

  function plan(input) {
    const d=copy(input,need);
    fields(d,['edit','sourceCues','editCues'],'spec');
    const {edit,sourceCues=[],editCues=[]}=d;
    need(Array.isArray(sourceCues)&&Array.isArray(editCues)&&sourceCues.length+editCues.length>0&&
      sourceCues.length+editCues.length<=96,'use 1–96 total source and editorial cues');
    const p=editTime.plan(edit);
    if(p.state!=='planned') return {...evidence,state:'blocked',reason:p.reason,failure:p.failure,limits};
    const ids=new Set();
    function cue(x,onEdit) {
      fields(x,onEdit?['id','from','to','text','kind']:['id','source','from','to','text','kind'],'cue');
      const {id,source,from,to,text,kind=onEdit?'editorial':'speech'}=x;
      need(named(id)&&!ids.has(id),'each cue needs a unique ID');
      ids.add(id);
      const n=onEdit?p.outputFrames:Object.hasOwn(edit.sources,source)?edit.sources[source].frames:null;
      const kinds=onEdit?['speech','sound','visual','editorial']:['speech','sound','visual'];
      need(n!==null&&number(from,0,n)&&number(to,0,n)&&from<to&&kinds.includes(kind),'invalid cue source, range or kind for '+id);
      need(!blankOrUnsafe(text),'use ordinary single-line text for '+id);
      return {id,source,kind,text:text.trim(),from,to};
    }

    const tracks=sourceCues.map(c=>cue(c,false)),direct=editCues.map(c=>cue(c,true));
    const events=[],unused=[],suppressed=[];
    const lookup=new Map();
    function inverse(s,x) {
      if(x===s.sourceRange[0]) return s.atFrame;
      if(x===s.sourceRange[1]) return s.endFrame;
      const key=s.source+':'+x;
      if(!lookup.has(key)) lookup.set(key,new Map(editTime.find(p,s.source,x).matches.map(q=>[q.segment,q.atFrame])));
      const f=lookup.get(key).get(s.id);
      need(number(f,s.atFrame,s.endFrame),'cannot locate an authored endpoint in '+s.id);
      return f;
    }
    for(const c of tracks) {
      const appearances=[];
      for(const s of p.segments) {
        if(s.source!==c.source) continue;
        let a,b,lo,hi;
        if(s.kind==='freeze') {
          const frame=s.sourceRange[0];
          if(frame<c.from||frame>=c.to) continue;
          if(c.kind!=='visual') {
            suppressed.push({id:c.id,segment:s.id,atFrame:s.atFrame,endFrame:s.endFrame});
            continue;
          }
          a=s.atFrame;b=s.endFrame;lo=hi=frame;
        } else {
          lo=Math.max(c.from,s.sourceRange[0]);hi=Math.min(c.to,s.sourceRange[1]);
          if(lo>=hi) continue;
          a=inverse(s,lo);b=inverse(s,hi);
        }
        need(b>a,'nonpositive output caption span for '+c.id);
        const part={segment:s.id,kind:s.kind,atFrame:a,endFrame:b,sourceFrom:lo,sourceTo:hi,clipStart:lo>c.from,clipEnd:hi<c.to};
        const previous=appearances.at(-1),end=previous?.parts.at(-1);
        // Keep cuts separate, even when the words at either side happen
        // to be the same. A flow can carry one source cue unchanged.
        if(previous&&end.kind===s.kind&&s.join==='flow'&&Math.abs(previous.endFrame-a)<=eps) {
          previous.endFrame=b;previous.parts.push(part);
        } else appearances.push({...c,atFrame:a,endFrame:b,parts:[part]});
      }
      if(!appearances.length) unused.push(c.id);
      events.push(...appearances);
    }
    events.push(...direct.map(c=>({...c,atFrame:c.from,endFrame:c.to,parts:[]})));
    events.sort((a,b)=>a.atFrame-b.atFrame||a.endFrame-b.endFrame||lexical(a.id,b.id));
    const result={...evidence,state:'projected',fps:p.fps,outputFrames:p.outputFrames,projectedEvents:events.length,
      suppressedHolds:suppressed.length,unusedCues:unused,limits};
    plans.set(result,{fps:p.fps,outputFrames:p.outputFrames,events,suppressed,cuts:p.cuts.map(x=>x.atFrame)});
    return result;
  }

  function layoutInput(receipt,options={}) {
    const p=plans.get(receipt);
    need(p,'use the original projected caption plan from this run');
    const d=copy(options,need);
    fields(d,['fromFrame','toFrame','overlap'],'layout excerpt');
    const {fromFrame=0,toFrame=p.outputFrames,overlap='block'}=d;
    need(whole(fromFrame,0,p.outputFrames-1)&&whole(toFrame,fromFrame+1,p.outputFrames)&&
      ['block','join'].includes(overlap),'choose whole excerpt bounds and block or join overlaps');
    const ms=f=>Math.round(f*1000/p.fps);
    const range={fromFrame,toFrame,fromMs:ms(fromFrame),toMs:ms(toFrame)};
    const cuts=sortedUnique(p.cuts.filter(x=>x>fromFrame&&x<toFrame).map(ms));
    const suppressedHolds=p.suppressed.filter(x=>x.atFrame<toFrame&&x.endFrame>fromFrame).map(x=>({...x}));
    const base={...evidence,range,suppressedHolds:suppressedHolds.slice(0,24),suppressedHoldCount:suppressedHolds.length,rendered:false,limits};
    const occurrences=p.events.filter(x=>x.atFrame<toFrame&&x.endFrame>fromFrame).map((x,i)=>({
      ...x,index:i,fromMs:ms(Math.max(fromFrame,x.atFrame)),toMs:ms(Math.min(toFrame,x.endFrame))}));
    const block=(reason,diagnostic)=>({...base,state:'blocked',inputs:null,provenance:null,reason,diagnostic});
    const collapse=occurrences.find(x=>x.fromMs>=x.toMs);
    if(collapse) return block('a caption span falls below this excerpt’s whole-millisecond resolution',{
      id:collapse.id,atFrame:collapse.atFrame,endFrame:collapse.endFrame});
    if(!occurrences.length) return {...base,state:'empty',inputs:null,provenance:[]};

    const boundaries=sortedUnique(occurrences.flatMap(x=>[x.fromMs,x.toMs]));
    const pieces=[];
    for(const [i,a] of boundaries.slice(0,-1).entries()) {
      const b=boundaries[i+1];
      const active=occurrences.filter(c=>c.fromMs<=a&&b<=c.toMs);
      if(!active.length) continue;
      if(overlap==='block'&&active.length>1) return block('overlapping supplied captions; resolve them or explicitly join their text',{
        fromMs:a,toMs:b,ids:active.map(x=>x.id)});
      const text=active.map(x=>x.text).join(' / ');
      if(blankOrUnsafe(text)) return block('joined caption text exceeds the layout input bound',{
        fromMs:a,toMs:b,ids:active.map(x=>x.id)});
      const last=pieces.at(-1);
      if(last&&last.toMs===a&&last.active.length===active.length&&
        last.active.every((x,j)=>x.index===active[j].index)) last.toMs=b;
      else pieces.push({fromMs:a,toMs:b,active,text});
    }
    if(pieces.length>24) return block('too many caption cues for one layout excerpt; select a shorter range',{
      required:pieces.length,limit:24});
    const cues=[],provenance=[];
    for(const [i,x] of pieces.entries()) {
      const id='cc'+String(i+1).padStart(3,'0');
      cues.push({id,fromMs:x.fromMs,toMs:x.toMs,text:x.text});
      provenance.push({id,joined:x.active.length>1,events:x.active.map(c=>({
        id:c.id,source:c.source??null,kind:c.kind,atFrame:c.atFrame,endFrame:c.endFrame,
        parts:c.parts.filter(k=>ms(k.atFrame)<x.toMs&&ms(k.endFrame)>x.fromMs).map(k=>({...k})),
        excerptClipped:c.atFrame<fromFrame||c.endFrame>toFrame,
      }))});
    }
    return {...base,state:'ready',inputs:{cues,cuts},provenance};
  }
  return {globals:{captionMap:{plan,layoutInput}}};
}
