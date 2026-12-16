// Pick a bounded set of exact visual animation clips. No cast, playback, load or game observation.
const ex=`const spec={duration:4,actors:["lead","guest"],maxDictionaries:1,cues:[
  {id:"raise",actor:"lead",window:[.25,2.25],accentAt:1.25,candidates:[
    {dict:"shared_gestures",clip:"lead_raise",seconds:1.6,accentPhase:.5}
  ]},
  {id:"answer",actor:"guest",window:[.5,2.5],accentAt:1.25,candidates:[
    {dict:"shared_gestures",clip:"guest_answer",seconds:1.5,accentPhase:.4}
  ]}
]};`;
export const api=[{
  name:'anim.fitClips',
  sig:'await anim.fitClips({duration,actors,cues,minRate=.75,maxRate=1.25,maxDictionaries=6,blendS=.08})',
  returns:'{state:"planned"|"blocked",source,executed:false,visualConfirmed:null,assets,choices,draft?,rehearsal?,reason?}',
  required:['state','executed','assets','choices','visualConfirmed'],
  tags:['animation','clip search','gesture','rehearsal','accent','synchrony','choreography','asset selection','timing'],
  summary:'Offline. Choose one exact visual clip for each named role cue so modeled playback fits its authored time window, optionally ending on the boundary or aligning a caller-known clip accent on a shared beat. Use 1–6 supplied candidate clips per cue with durations, or a bounded local anim.clips search. Choose the combination with least speed changes under a dictionary budget; check the resulting draft through anim.rehearse. Name matches and authored accent phases are not game evidence. No load or playback. See docs/animation-clip-fit.md.',
  example:ex+'\nreturn await anim.fitClips(spec)',
}];
export const checks=[{name:'two different clip accents meet at one beat without loading an asset',
  code:ex+'\nconst r=await anim.fitClips(spec); return r.state==="planned" && r.choices.every(c=>c.accentAt===1.25) && r.rehearsal.state==="planned" && !r.executed',
}];

const plain=o=>o!==null&&typeof o==='object'&&!Array.isArray(o);
const num=(n,l,h)=>Number.isFinite(n)&&n>=l&&n<=h;
const tag=s=>typeof s==='string'&&/^[A-Za-z][A-Za-z0-9_]{0,23}$/.test(s)&&!(s in Object.prototype)&&s!=='then';
const hash=/^0x[\da-f]{1,8}$/i;
const asset=s=>typeof s==='string'&&s.length>0&&s.length<=128&&s.trim()===s&&
  (/^0x/i.test(s) ? hash.test(s)&&Number(s)>0 : /^[A-Za-z0-9_. @:/-]+$/.test(s));
const requestId=s=>hash.test(s)?('0x'+Number(s).toString(16)):s.toLowerCase();
const eps=1e-8;
const limits=()=>[
  'Durations are supplied or reported by the local clip index. Words are a name search, not a match to the intended action.',
  'Rate, phase and duration are a rehearsal model. The game may blend, ignore a rate, cut a clip short or use a different rig.',
  'A planned accent comes only from the caller’s clip-phase annotation. A playback check cannot establish the accent, contact, gaze or visibility.',
];

export function install({globals,GtaError}) {
  const need=(ok,why)=>{if(!ok) throw new GtaError('animation clip fit: '+why);};
  const fields=(o,keys,where)=>need(plain(o)&&Object.keys(o).every(k=>keys.includes(k)),'unexpected '+where+' fields');

  async function fitClips(input) {
    fields(input,['duration','actors','cues','minRate','maxRate','maxDictionaries','blendS'],'score');
    const {duration,actors,cues,minRate=.75,maxRate=1.25,maxDictionaries=6,blendS=.08}=input;
    need(num(duration,.3,60)&&num(minRate,.5,2)&&num(maxRate,minRate,2)&&num(blendS,0,.35)&&
      Number.isSafeInteger(maxDictionaries)&&num(maxDictionaries,1,6),'invalid duration, rate, blend or dictionary limit');
    need(Array.isArray(actors)&&actors.length>=1&&actors.length<=6&&[...actors].every(tag)&&new Set(actors).size===actors.length,
      'choose 1–6 distinct actor roles');
    need(Array.isArray(cues)&&cues.length>=1&&cues.length<=6,'choose 1–6 cues');
    const ids=new Set();
    function candidate(o) {
      fields(o,['dict','clip','seconds','accentPhase'],'candidate');
      need(asset(o.dict)&&asset(o.clip),'each candidate needs an exact dictionary and clip name or uint32 hex hash');
      need(o.seconds===undefined||o.seconds===null||num(o.seconds,.05,30),'candidate seconds must be 0.05–30, or omitted if unknown');
      need(o.accentPhase===undefined||num(o.accentPhase,.01,.99),'accentPhase is a known normalized interior clip phase (.01–.99)');
      return {dict:requestId(o.dict),clip:requestId(o.clip),seconds:o.seconds??null,
        ...(o.accentPhase===undefined?{}:{accentPhase:o.accentPhase})};
    }
    const normalized=[...cues].map(c=>{
      fields(c,['id','actor','window','align','accentAt','query','candidates'],'cue');
      const {id,actor,window,accentAt,query,align='start'}=c;
      need(tag(id)&&!ids.has(id)&&actors.includes(actor),'need a unique cue ID and known actor');
      ids.add(id);
      need(Array.isArray(window)&&window.length===2&&[...window].every(t=>num(t,0,duration))&&window[1]-window[0]>=.25-eps,
        id+' needs a window of at least .25 s within the scene');
      need(['start','end'].includes(align)&&(accentAt===undefined||c.align===undefined&&num(accentAt,window[0]+.01,window[1]-.01)),
        id+' needs start/end alignment or an accent strictly inside the window');
      need((query===undefined)!==(c.candidates===undefined),id+' must choose either a query or explicit candidates');
      if(query!==undefined) {
        need(typeof query==='string'&&query.trim()===query&&query.length>=2&&query.length<=96,id+' needs a short local catalogue query');
        return {id,actor,window:[...window],align,accentAt,query};
      }
      need(Array.isArray(c.candidates)&&c.candidates.length>=1&&c.candidates.length<=6,id+' needs one to six explicit candidates');
      const candidates=[...c.candidates].map(candidate);
      need(new Set(candidates.map(x=>JSON.stringify([x.dict,x.clip]))).size===candidates.length,id+' repeats a clip candidate');
      return {id,actor,window:[...window],align,accentAt,candidates};
    });
    for(const role of actors) {
      const act=normalized.filter(c=>c.actor===role).sort((a,b)=>a.window[0]-b.window[0]);
      need(act.every((c,i)=>!i||c.window[0]>=act[i-1].window[1]-eps),
        role+' has overlapping windows; retime them before choosing clips');
    }

    async function assets(c) {
      if(c.candidates) return {source:'supplied',candidates:c.candidates};
      // anim.clips uses only the local extracted clip index, including with the game closed.
      const r=await globals.anim.clips(c.query,{limit:6,clipsPerDict:6});
      if(r?.available!==true) return {source:'local-index',candidates:[],issue:'local clip index unavailable'};
      const rows=Array.isArray(r.dicts)?r.dicts.slice(0,6):[];
      const seen=new Set(), candidates=[];
      for(let j=0;j<6&&candidates.length<6;j++) for(const d of rows) {
        const a=d?.clips?.[j];
        if(!a||!asset(d.dict)||!asset(a.clip)||[d.dict,a.clip].some(n=>/^hash_/i.test(n))) continue;
        const dict=requestId(d.dict), clip=requestId(a.clip), key=JSON.stringify([dict,clip]);
        if(seen.has(key)) continue;
        seen.add(key);
        candidates.push({dict,clip,seconds:num(a.duration,.05,30)?a.duration:null});
        if(candidates.length>=6) break;
      }
      return {source:'local-index',candidates,...(candidates.length?{}:{issue:'no bounded named clip candidates for this query'})};
    }

    function fit(c,v) {
      const {seconds,accentPhase}=v, [from,to]=c.window, accent=c.accentAt;
      if(seconds===null) return {reason:'clip duration is unknown'};
      if(accent!==undefined&&accentPhase===undefined) return {reason:'clip accent phase is not annotated'};
      const pre=seconds*(accentPhase??0), post=seconds-pre;
      // Preserve whole-clip play time (rather than chopping the asset to the window)
      // and leave a measurable interval outside the authored blend envelopes.
      let lo=Math.max(minRate,seconds/(to-from)), hi=Math.min(maxRate,seconds/(2*blendS+.15));
      if(accent!==undefined) {
        lo=Math.max(lo,pre/(accent-from),post/(to-accent));
        hi=Math.min(hi,pre/(blendS+.045),post/(blendS+.045));
      }
      if(lo>hi+eps) return {reason:'scale, accent or blend cannot fit this window at permitted rates'};
      const rate=Math.min(hi,Math.max(1,lo));
      const play=seconds/rate;
      const rawAt=accent!==undefined ? accent-pre/rate : c.align==='end' ? to-play : from;
      const at=Math.max(from,rawAt), end=at+play, durationMs=Math.floor(play*1000+eps);
      const effectiveEnd=at+durationMs/1000;
      if(rawAt<from-eps||end>to+eps||effectiveEnd-at<2*blendS+.149)
        return {reason:'native millisecond duration would not leave an interior playback check'};
      const middle=(at+effectiveEnd)/2;
      const checkAt=accent===undefined ? [middle] : Math.abs(accent-middle)<.035 ? [accent] : [middle,accent];
      return {fit:{...v,rate,at,end:effectiveEnd,durationMs,checkAt:checkAt.sort((a,b)=>a-b),
        ...(accent===undefined?{}:{accentAt:accent}),rateInterval:[lo,hi]},
        cost:Math.round(Math.abs(rate-1)*1e6)};
    }

    // Globally fit the shared bank budget. With 6×6 candidates this examines
    // at most 6^6 full combinations, not a greedy clip per actor.
    const rows=[];
    for(const c of normalized) {
      const a=await assets(c), options=a.candidates.map((v,i)=>({i,v,...fit(c,v)}));
      rows.push({cue:c,source:a.source,issue:a.issue,options});
    }
    const evidence=rows.map(({cue,source,issue,options})=>({id:cue.id,actor:cue.actor,source,
      ...(issue?{issue}:{}),options:options.map(({v,fit,reason})=>({...v,
        ...(fit?{rate:fit.rate,at:fit.at,end:fit.end}: {reason})}))}));
    const sources=new Set(rows.map(r=>r.source));
    const source=sources.size>1?'mixed':rows[0].source;
    const common={source,executed:false,visualConfirmed:null,assets:evidence,limits:limits()};
    const missing=rows.filter(r=>!r.options.some(x=>x.fit)).map(r=>r.cue.id);
    if(missing.length) return {...common,state:'blocked',reason:'some cues have no fitting clip candidate',missing,choices:[]};
    let best=null, feasible=0;
    const dicts=new Set(), chosen=[];
    function choose(i,cost) {
      if(i===rows.length) {
        feasible++;
        if(!best||cost<best.cost||cost===best.cost&&dicts.size<best.count) best={cost,count:dicts.size,choices:[...chosen]};
        return;
      }
      for(const row of rows[i].options) {
        if(!row.fit) continue;
        const {dict}=row.fit, had=dicts.has(dict);
        if(!had&&dicts.size>=maxDictionaries) continue;
        if(!had) dicts.add(dict);
        chosen.push(row.fit); choose(i+1,cost+row.cost); chosen.pop();
        if(!had) dicts.delete(dict);
      }
    }
    choose(0,0);
    if(!best) return {...common,state:'blocked',reason:'no joint selection of clips fits the dictionary budget',feasible,choices:[]};
    const choices=best.choices.map((x,i)=>({id:rows[i].cue.id,actor:rows[i].cue.actor,...x}));
    const draft={duration,actors:[...actors],cues:choices.map(x=>({actor:x.actor,at:x.at,dict:x.dict,clip:x.clip,
      durationMs:x.durationMs,rate:x.rate,blendIn:blendS,blendOut:blendS,checkAt:[...x.checkAt]}))};
    return {...common,state:'planned',feasible,choices,draft,rehearsal:globals.anim.rehearse(draft)};
  }

  return {into:{anim:{fitClips}}};
}
