// Plan and inspect timing for existing recorded game cues. No game calls,
// dispatch, file reads, transcription or inference of the audible line.
import { isProxy } from 'node:util/types';
import { joaat } from '../../natives.mjs';

const tags = ['dialogue','speech','recorded cue','turn taking','rehearsal','audio','timeline','evidence'];
const example = 'const p=dialogue.plan({durationMs:2600,turns:[{id:"greet",role:"host",cue:"0x080AD4ED",voice:"jason",atMs:300,startByMs:750,endByMs:1200},{id:"reply",role:"guest",cue:"0x3780E306",voice:"lucia",atMs:1500,startByMs:1900,endByMs:2350}]}); ';
export const api = [{
  name: 'dialogue.plan', sig: 'dialogue.plan({durationMs, turns, quietMs=120, maxGapMs=240})',
  returns: '{state:"planned"|"blocked", turns, blockers, executed:false, audioVerdict:null}',
  required: ['state','turns','blockers','executed'],
  tags,
  summary: 'Offline slate for 1–8 recorded game-cue turns. Each {id,role,cue,voice,variant?,atMs,startByMs,endByMs} names requested data, a send/start deadline and a release deadline relative to one take. Require ordered, separated windows and room for both boundary reads. No cast binding, cue availability check, playback, custom text or audio verdict.',
  example: example + 'return p',
},{
  name: 'dialogue.audit', sig: 'dialogue.audit(plan, {clock, receipts, samples})',
  returns: '{state, source:"supplied", turns, coverage, quietWindows, unexpected, manualWindows, audioVerdict:null, executed:false}',
  required: ['state','source','turns','coverage','executed'],
  tags,
  summary: 'Offline. Compare an original same-script dialogue.plan with explicitly bound cue/voice/variant dispatch receipts and independent per-role speaking samples on one host clock. Preserve observed quiet gaps, missed witnesses, already-active speech and extra activity. Candidate windows are for listening to original audio. Neither an acknowledgement nor an activity flag identifies the audible line, actor, words, lip sync, or motion between reads. See docs/dialogue.md.',
  example: example + 'return dialogue.audit(p,{clock:{startMs:10000,endMs:12600},receipts:[],samples:[]})',
}];

const int = (n,l,h) => Number.isSafeInteger(n) && n>=l && n<=h;
const ms = n => Number.isFinite(n) && n>=0 && n<=1e12;
const label = x => typeof x === 'string' && /^[a-z][a-z0-9_-]{0,31}$/.test(x) && !(x in Object.prototype);
const names = new Set(['jason','lucia']);
const activity = v => v === null || typeof v === 'boolean';
const common = { executed:false, audioVerdict:null, semanticVerdict:null };
const bounds = (startMs,endMs) => ({startMs,endMs});
const limits = 'Caller-supplied clock and role bindings only; runtime identity is not authenticated. Observed activity is not a transcript or continuous timing evidence. Listen to the original audio for the audible speaker, cue, words and overlap.';

function hashKey(x) {
  if (typeof x === 'string') {
    if (/^0x[0-9a-f]{1,8}$/i.test(x)) x = Number(x);
    else if (/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(x)) x = joaat(x);
    else return null;
  }
  return int(x,1,0xffffffff) ? '0x' + x.toString(16).toUpperCase() : null;
}
function voiceKey(x) {
  if (typeof x === 'string' && names.has(x.toLowerCase())) return hashKey(x.toLowerCase());
  if (typeof x === 'number' || typeof x === 'string' && /^0x[0-9a-f]{1,8}$/i.test(x)) return hashKey(x);
  return null; // No guessed/default voice or custom speaking text.
}

export function install({GtaError}) {
  const plans = new WeakMap();
  const need = (v, why) => { if (!v) throw new GtaError('dialogue: '+why); };
  function field(o,k) {
    const d = Object.getOwnPropertyDescriptor(o,k);
    need(d && Object.hasOwn(d,'value'),'plain value fields required');
    return d.value;
  }
  function record(o, keys, what) {
    need(o && typeof o === 'object' && !Array.isArray(o) && !isProxy(o),what+' must be a plain record');
    const proto = Object.getPrototypeOf(o);
    need(proto===null || !isProxy(proto) && Object.getPrototypeOf(proto)===null,what+' must be a plain record');
    const ks = Reflect.ownKeys(o);
    need(ks.every(k=>typeof k==='string' && keys.includes(k)),what+' has unknown fields');
    return Object.fromEntries(ks.map(k=>[k,field(o,k)]));
  }
  function list(xs,min,max,what) {
    need(Array.isArray(xs) && !isProxy(xs) && int(xs.length,min,max),what+' needs '+min+'–'+max+' rows');
    return Array.from({length:xs.length},(_,i)=>field(xs,i));
  }

  function plan(input) {
    const {durationMs,turns,quietMs=120,maxGapMs=240} = record(input,['durationMs','turns','quietMs','maxGapMs'],'slate');
    need(int(durationMs,500,30000) && int(quietMs,50,1000) && int(maxGapMs,50,1500),'duration 500–30000, quiet 50–1000 and max gap 50–1500 ms');
    const rows = list(turns,1,8,'turns').map(row=>{
      const {id,role,cue,voice,variant=1,atMs,startByMs,endByMs} =
        record(row,['id','role','cue','voice','variant','atMs','startByMs','endByMs'],'turn');
      const cueKey=hashKey(cue), voiceHash=voiceKey(voice);
      need(label(id) && label(role) && cueKey && voiceHash && int(variant,0,255),'require bounded turn and role labels, a recorded cue, explicit voice and variant 0–255');
      need(int(atMs,0,durationMs) && int(startByMs,0,durationMs) && int(endByMs,0,durationMs) &&
        startByMs-atMs>=40 && endByMs-startByMs>=40,'give increasing send/start/release deadlines with at least 40 ms per phase');
      return {id,role,cue:cueKey,voice:voiceHash,variant,atMs,startByMs,endByMs};
    });
    const roles = [...new Set(rows.map(t=>t.role))];
    need(roles.length<=6 && new Set(rows.map(r=>r.id)).size===rows.length,'use at most six roles and unique turn IDs');
    const blockers = [];
    if (rows[0].atMs<quietMs || durationMs-rows.at(-1).endByMs<quietMs) blockers.push({reason:'missing-boundary-quiet-window'});
    for (let i=1;i<rows.length;i++)
      if (rows[i].atMs-rows[i-1].endByMs<quietMs) blockers.push({turn:rows[i].id, reason:'ordered-turns-lack-quiet-gap'});
    if (Math.ceil(durationMs/maxGapMs)+1>240) blockers.push({reason:'sample-budget-too-small'});
    const result={...common,state:blockers.length?'blocked':'planned',durationMs,quietMs,maxGapMs,roles,
      turns:blockers.length?[]:rows.map(r=>({...r})),blockers,limits};
    if (!blockers.length) plans.set(result,{rows,roles,durationMs,quietMs,maxGapMs});
    return result;
  }

  function audit(original,input) {
    const p = plans.get(original);
    need(p,'use an original planned slate from this script');
    const {clock,receipts,samples} = record(input,['clock','receipts','samples'],'audit');
    const {startMs:base,endMs} = record(clock,['startMs','endMs'],'take clock');
    need(ms(base) && ms(endMs) && endMs-base>0 && endMs-base<=60000,'use one bounded take clock');
    const end=base+p.durationMs, contained=(r,lo,hi)=>r.startMs>=lo && r.endMs<=hi;
    const window=(r,lo,hi)=>r.startMs<=hi && r.endMs>=lo;
    const stamp=(r,what)=>need(ms(r.startMs) && ms(r.endMs) && r.startMs>=base && r.endMs<=endMs &&
      r.endMs>r.startMs,what+' needs increasing interval bounds inside the take');

    let prior=base;
    const read = list(samples,0,240,'samples').map(v=>{
      const r=record(v,['startMs','endMs','speaking'],'sample');
      stamp(r,'sample');
      need(r.startMs>=prior,'sample intervals must be ordered and non-overlapping');
      prior=r.endMs;
      r.speaking=record(r.speaking,p.roles,'speaking states');
      need(Object.values(r.speaking).every(activity),'speaking fields must be true, false or null');
      return r;
    });
    const byId = new Map(p.rows.map(t=>[t.id,[]]));
    for (const v of list(receipts,0,16,'receipts')) {
      const r=record(v,['id','role','cue','voice','variant','startMs','endMs','before','accepted'],'receipt');
      stamp(r,'receipt');
      need(byId.has(r.id) && label(r.role) && int(r.variant,0,255) && activity(r.before) && activity(r.accepted) &&
        hashKey(r.cue) && voiceKey(r.voice),'receipt needs planned turn ID, explicit role/cue/voice/variant and before/accepted states');
      r.cue=hashKey(r.cue); r.voice=voiceKey(r.voice);
      byId.get(r.id).push(r);
    }

    const coverage=[], unexpected=[];
    const trajectories = new Map();
    for (const role of p.roles) {
      const own=read.filter(r=>r.endMs<=end && r.endMs-r.startMs<=p.maxGapMs && typeof r.speaking[role]==='boolean');
      trajectories.set(role,own);
      const points=[[base,base], ...own.map(r=>[r.startMs,r.endMs]), [end,end]];
      const gaps=[];
      for (let i=1;i<points.length;i++)
        if (points[i][1]-points[i-1][0]>p.maxGapMs) gaps.push(bounds(points[i-1][0],points[i][1]));
      coverage.push({role,known:own.length,unknown:read.length-own.length,gapCount:gaps.length,firstGap:gaps[0]??null});
      const spans=p.rows.filter(t=>t.role===role).map(t=>[base+t.atMs,base+t.endByMs]);
      const stray=own.find(r=>r.speaking[role] && !spans.some(([a,b])=>window(r,a,b)));
      if (stray) unexpected.push({role,reason:'speaking-outside-its-turn',at:bounds(stray.startMs,stray.endMs)});
    }

    const quiet = [];
    let lastRelease=0;
    for (const t of p.rows) {
      quiet.push([lastRelease,t.atMs]);
      lastRelease=t.endByMs;
    }
    quiet.push([lastRelease,p.durationMs]);
    const quietWindows=quiet.map(([fromMs,toMs])=>{
      const readback=read.filter(r=>r.endMs-r.startMs<=p.maxGapMs && contained(r,base+fromMs,base+toMs));
      const spill=readback.find(r=>p.roles.some(role=>r.speaking[role]===true));
      const idle=readback.find(r=>p.roles.every(role=>r.speaking[role]===false));
      const witness=spill??idle;
      return {fromMs,toMs,state:spill?'contradicted':idle?'sampled':'inconclusive',
        witness:witness?bounds(witness.startMs,witness.endMs):null};
    });

    const turns=[], manualWindows=[];
    for (const t of p.rows) {
      const send=base+t.atMs, startBy=base+t.startByMs, release=base+t.endByMs;
      const rs=byId.get(t.id), has=rs.length===1, r=rs[0];
      const same=has && r.role===t.role && r.cue===t.cue && r.voice===t.voice && r.variant===t.variant;
      const rec = !rs.length ? 'missing' : rs.length!==1 ? 'ambiguous' : !same ? 'mismatch' :
        r.startMs<send || r.startMs>=startBy || r.endMs>release ? 'outside-window' :
        r.accepted===false ? 'declined' : r.before===true ? 'already-speaking' :
        r.accepted===true && r.before===false ? 'accepted' : 'unconfirmed';
      const own=trajectories.get(t.role), speaking=x=>x.speaking[t.role]===true;
      const idleRows=own.filter(x=>contained(x,send-p.quietMs,send));
      const onsetRows=own.filter(x=>contained(x,same?Math.max(send,r.startMs):send,startBy));
      const closingRows=own.filter(x=>contained(x,startBy,release));
      const idle=idleRows.findLast(x=>!speaking(x));
      const first=onsetRows.find(speaking);
      const last=own.findLast(x=>speaking(x) && contained(x,first?.startMs??send,release));
      const stop=last && own.find(x=>!speaking(x) && contained(x,last.endMs,release));
      const pre=rec==='accepted' && own.find(x=>speaking(x) && contained(x,send,r.startMs));
      const witnesses=Object.fromEntries(Object.entries({idle,first,last,stop}).map(([k,v])=>[k,v?bounds(v.startMs,v.endMs):null]));
      const bad=['mismatch','outside-window','declined','already-speaking'].includes(rec);
      const dense=coverage.find(x=>x.role===t.role).gapCount===0;
      const local=idleRows.length && onsetRows.length && (closingRows.length || first && stop);
      const complete=dense && endMs>=end && !!local;
      const reason=bad ? rec : pre ? 'activity-before-dispatch' : rec!=='accepted' ? 'missing-or-unconfirmed-receipt' :
        !complete ? 'incomplete-take-sampling' : !idle ? 'quiet-baseline-not-observed' :
        !first ? 'start-not-observed-by-deadline' : !stop ? 'release-not-observed-by-deadline' : null;
      const state=bad || pre?'contradicted': !reason?'sampled':
        rec==='accepted' && complete?'not-observed':'inconclusive';
      turns.push({id:t.id,role:t.role,state,receipt:rec,reason,witnesses});
      // This merely indexes the interval to inspect in the original audio.
      // No audio bytes, file path, exact onset or listening verdict is returned.
      manualWindows.push({turn:t.id,role:t.role,fromMs:t.atMs-p.quietMs,toMs:t.endByMs,review:'required'});
    }
    const judged=[...turns,...quietWindows].map(r=>r.state);
    const state=unexpected.length || judged.includes('contradicted')?'contradicted':
      judged.includes('inconclusive')?'inconclusive':judged.includes('not-observed')?'not-observed':'sampled';
    return {...common,state,source:'supplied',runtimeTrusted:false,turns,coverage,quietWindows,unexpected,manualWindows,limits};
  }
  return {globals:{dialogue:{plan,audit}}};
}
