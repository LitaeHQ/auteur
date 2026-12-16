// An explicitly fictional direct-path stereo model, not the game's audio mixer.
import {isProxy} from 'node:util/types';

const tags=['foley','spatial audio','sound staging','stereo balance','pan','ducking','headroom','quiet dialogue'];
const ex=`const spec={durationMs:2000,listener:[{atMs:0,pos:[0,0,1]}],sources:[
 {id:"guide",path:[{atMs:0,pos:[-2,2,1]}],cues:[{fromMs:200,toMs:1800,bodyDb:-24,peakDb:-18}]},
 {id:"trolley",path:[{atMs:0,pos:[1,2,1]},{atMs:2000,pos:[3,2,1]}],maxTrimDb:18,
  cues:[{fromMs:0,toMs:2000,bodyDb:-21,peakDb:-12}]}
],focus:[{id:"guide",fromMs:300,toMs:1500,minBodyDb:-36,advantageDb:6,pan:[-1,-.2]}]};
const plan=foley.plan(spec);`;
export const api=[{
  name:'foley.plan',tags,sig:'foley.plan({durationMs,listener,sources,focus?,quiet?,screens?,peakCeilingDb?,stepMs?,trimStepDb?})',
  returns:'{state:"planned"|"blocked",source,executed:false,summary,trim?,failure?,audioVerified:null}',
  required:['state','source','executed','summary','audioVerified'],
  summary:'Offline direct-path stereo rehearsal. Specify a listener, up to 4 supplied emitter paths, timed peak/body envelopes, optional fictional screening loss, focus/pan/quiet bands and per-ear peak headroom. Search discrete per-source gain trims conservatively over the authored sample grid. No sound asset lookup, audio generation/playback, game calls, or audio verdict. See docs/foley.md.',
  example:ex+'\nreturn plan',
},{
  name:'foley.gains',tags,sig:'foley.gains(plan,atMs)',
  returns:'{state:"modeled",source,executed:false,atMs,sources:[{id,left,right,screenUncertain}],audioVerified:null}',
  required:['state','source','executed','sources','audioVerified'],
  summary:'Offline. Read linear left/right multipliers for raw mono sample values from the original successful Foley plan. Uses upper direct-path gain at uncertain screen edges; body and peak envelopes are not gain multipliers. No audio read or playback.',
  example:ex+'\nreturn foley.gains(plan,950)',
},{
  name:'foley.at',tags,sig:'foley.at(plan,atMs)',
  returns:'{state:"modeled",source,executed:false,atMs,gains,earPeakDb,sounds,checks,audioVerified:null}',
  required:['state','source','executed','sounds','checks','audioVerified'],
  summary:'Offline. Scrub the original same-script Foley plan for fictional direct sound at a given time: projected pan, body/peak ranges, numeric focus and limits. A blocked plan can be inspected with untrimmed inputs; no draft for that plan. Values never certify actual audio, audibility or temporal coverage between planned samples.',
  example:ex+'\nreturn foley.at(plan,950)',
}];
export const checks=[{name:'a quieter trolley protects the moving scene’s foreground cue',
  code:ex+'\nconst s=foley.at(plan,950); return plan.state==="planned" && plan.trim.trolley>0 && s.sounds.guide.pan<0 && s.audioVerified===null;',
}];

const eps=1e-8, maxSamples=128;
const num=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const int=(n,a,b)=>Number.isInteger(n)&&num(n,a,b);
const id=s=>typeof s==='string'&&/^[a-z][\w-]{0,23}$/i.test(s)&&!(s in Object.prototype)&&s!=='then';
const lin=db=>10**(db/20), db=x=>x>0?20*Math.log10(x):null;
const r=n=>n===null?null:+n.toFixed(5)||0;
const blend=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);
const sub=(a,b)=>a.map((v,i)=>v-b[i]);
const cross=(a,b)=>a[0]*b[1]-a[1]*b[0];
const dot=(a,b)=>a.reduce((s,n,i)=>s+n*b[i],0);
const short=d=>((d+540)%360+360)%360-180;
const env=(t,c)=>Math.min(1,c.attackMs?(t-c.fromMs)/c.attackMs:1,c.releaseMs?(c.toMs-t)/c.releaseMs:1);
const overlap=(t,w)=>t>=w.fromMs&&t<w.toMs;
const base=()=>({source:'provided',executed:false,audioVerified:null,semanticVerdict:null});
function sample(path,t) {
  if(path.length===1) return path[0];
  const j=path.findIndex(k=>k.atMs>=t);
  if(j===0) return path[0];
  const a=path[j-1],b=path[j],u=(t-a.atMs)/(b.atMs-a.atMs);
  return {pos:blend(a.pos,b.pos,u),headingDeg:a.headingDeg+short(b.headingDeg-a.headingDeg)*u};
}
// loss can be definite through an interior direct line of sight, or
// possible at an edge/graze. Collinear cases use an XY parameter range.
function crossing(listener,source,w) {
  const d=sub(source,listener), e=sub(w.b,w.a), delta=sub(w.a,listener);
  const c=cross(d,e), dlen=Math.hypot(d[0],d[1]), elen=Math.hypot(e[0],e[1]);
  if(dlen<eps) {
    const t=((listener[0]-w.a[0])*e[0]+(listener[1]-w.a[1])*e[1])/(elen*elen);
    return Math.abs(cross(delta,e))/elen<=.001&&num(t,0,1)&&
      Math.max(listener[2],source[2])>=w.z[0]&&Math.min(listener[2],source[2])<=w.z[1]?'edge':null;
  }
  if(Math.abs(c)<=eps*dlen*elen) {
    if(Math.abs(cross(delta,d))/dlen>.001) return null;
    const ta=(delta[0]*d[0]+delta[1]*d[1])/(dlen*dlen);
    const tb=ta+(e[0]*d[0]+e[1]*d[1])/(dlen*dlen);
    const lo=Math.max(0,Math.min(ta,tb)),hi=Math.min(1,Math.max(ta,tb));
    if(lo>hi) return null;
    const z=[listener[2]+d[2]*lo,listener[2]+d[2]*hi];
    return Math.max(...z)>=w.z[0]&&Math.min(...z)<=w.z[1]?'edge':null;
  }
  const t=cross(delta,e)/c,u=cross(delta,d)/c,z=listener[2]+d[2]*t;
  if(!num(t,-eps,1+eps)||!num(u,-eps,1+eps)||!num(z,w.z[0]-eps,w.z[1]+eps)) return null;
  if(t*dlen<=.001||(1-t)*dlen<=.001||u*elen<=.001||(1-u)*elen<=.001||
    z-w.z[0]<=.001||w.z[1]-z<=.001) return 'edge';
  return 'interior';
}

export function install({GtaError}) {
  const plans=new WeakMap();
  const need=(ok,why)=>{if(!ok) throw new GtaError('foley: '+why);};
  function value(o,key) {
    const d=Object.getOwnPropertyDescriptor(o,key);
    need(!d||Object.hasOwn(d,'value'),'plain value fields required');return d?.value;
  }
  function record(o,names,where) {
    need(o&&typeof o==='object'&&!Array.isArray(o)&&!isProxy(o),'need a plain '+where+' record');
    const p=Object.getPrototypeOf(o);
    need(p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null,'need a plain '+where+' record');
    const ks=Reflect.ownKeys(o);
    need(ks.every(k=>typeof k==='string'&&names.includes(k)),'unexpected '+where+' fields');
    return Object.fromEntries(ks.map(k=>[k,value(o,k)]));
  }
  function array(o,lo,hi,why) {
    need(Array.isArray(o)&&!isProxy(o)&&int(o.length,lo,hi),why);
    return Array.from({length:o.length},(_,i)=>value(o,i));
  }
  function vec(v,n,lim,why) {
    const p=array(v,n,n,why);
    need(p.every(x=>num(x,-lim,lim)),why);return p;
  }
  function compile(raw) {
    const {durationMs:d,listener:l,sources:s,focus:f=[],quiet:q=[],screens:b=[],peakCeilingDb=-2,stepMs=100,trimStepDb=3}=
      record(raw,['durationMs','listener','sources','focus','quiet','screens','peakCeilingDb','stepMs','trimStepDb'],'spec');
    need(int(d,100,12000)&&int(stepMs,20,500)&&num(peakCeilingDb,-40,0)&&[2,3,4,6].includes(trimStepDb),
      'set duration 100–12000 ms, grid 20–500 ms, peak ceiling -40..0 dBFS and trim step 2/3/4/6 dB');
    const instants=new Set([0,d-1]), mark=t=>{if(int(t,0,d-1)) instants.add(t);};
    for(let i=0;i<d;i+=stepMs) mark(i);
    function path(o,label,turns=false) {
      let last=-1, heading=0;
      const keys=array(o,1,16,'use 1..16 pose keys').map((raw,i)=>{
        const {atMs,pos,headingDeg=0}=record(raw,turns?['atMs','pos','headingDeg']:['atMs','pos'],label+' key');
        need(int(atMs,last+1,d)&&(i>0||atMs===0)&&num(headingDeg,-360,360),'paths start at zero with increasing bounded timestamps and yaw');
        need(!i||Math.abs(short(headingDeg-heading))<179,'add an intermediate yaw key before a half-turn');
        last=atMs;heading=headingDeg;mark(atMs);mark(atMs-1);
        return {atMs,pos:vec(pos,3,1e6,'pose requires bounded XYZ'),headingDeg};
      });
      need(keys.length===1||last===d,'a moving path needs an end key at durationMs');
      return keys;
    }
    function windows(w,lo,hi,keys,label,fn) {
      let prior=0;
      return array(w,lo,hi,'incorrect number of '+label+' windows').map(raw=>{
        const w=record(raw,['fromMs','toMs',...keys],label);
        need(int(w.fromMs,prior,d-1)&&int(w.toMs,w.fromMs+5,d),label+' windows must be ordered, disjoint and at least 5 ms');
        prior=w.toMs;
        mark(w.fromMs);mark(w.fromMs-1);mark(w.toMs-1);mark(w.toMs);
        return {...fn(w),fromMs:w.fromMs,toMs:w.toMs};
      });
    }
    const listener=path(l,'listener',true);
    const names=new Set();
    function unique(n) {
      need(id(n)&&!names.has(n),'use unique short emitter and screen IDs');names.add(n);return n;
    }
    const sources=array(s,1,4,'use 1..4 emitters').map(raw=>{
      const {id,path:p,cues:c,referenceM=1,maxTrimDb=0}=record(raw,['id','path','cues','referenceM','maxTrimDb'],'emitter');
      need(num(referenceM,.05,30)&&int(maxTrimDb,0,24),'invalid emitter reference distance or trim limit');
      return {id:unique(id),p:path(p,'emitter'),referenceM,maxTrimDb,cues:windows(c,1,4,['bodyDb','peakDb','attackMs','releaseMs'],'cue',w=>{
        const {bodyDb,peakDb,attackMs=0,releaseMs=0}=w,duration=w.toMs-w.fromMs;
        need(num(bodyDb,-90,0)&&num(peakDb,bodyDb,0)&&int(attackMs,0,duration)&&int(releaseMs,0,duration-attackMs),
          'cue needs body <= peak dBFS, and fades within the cue');
        mark(w.fromMs+attackMs);mark(w.toMs-releaseMs);
        return {body:lin(bodyDb),peak:lin(peakDb),attackMs,releaseMs};
      })};
    });
    const attention=windows(f,0,8,['id','minBodyDb','advantageDb','pan'],'focus',w=>{
      const index=sources.findIndex(s=>s.id===w.id);
      const {minBodyDb=-50,advantageDb=6,pan}=w;
      need(index>=0&&num(minBodyDb,-90,0)&&num(advantageDb,0,24),'invalid focus emitter, body floor or advantage');
      const p=pan===undefined?null:vec(pan,2,1,'pan needs a left/right range within -1..1');
      need(!p||p[0]<=p[1],'span pan from lower to upper');
      return {id:sources[index].id,index,minBodyDb,advantageDb,pan:p};
    });
    const quiet=windows(q,0,8,['maxPeakDb'],'quiet',w=>{
      const {maxPeakDb=-48}=w;
      need(num(maxPeakDb,-90,0),'invalid quiet per-ear peak threshold');
      return {maxPeakDb};
    });
    const screens=array(b,0,8,'use up to eight screens').map(raw=>{
      const {id,a,b,z,lossDb}=record(raw,['id','a','b','z','lossDb'],'screen');
      need(num(lossDb,0,60),'screen loss must be 0..60 dB');
      const u=vec(a,2,1e6,'screen needs two XY endpoints'),v=vec(b,2,1e6,'screen needs two XY endpoints'),
        height=vec(z,2,1e6,'screen needs low and high Z bounds');
      need(Math.hypot(...sub(u,v))>=.05&&height[1]-height[0]>=.05,'screen needs a nondegenerate span');
      return {id:unique(id),a:u,b:v,z:height,lossDb};
    });
    need(instants.size<=maxSamples,'sample budget exceeded: use a shorter plan, fewer keys or a coarser authored grid');
    return {duration:d,stepMs,listener,sources,attention,quiet,screens,peakCeilingDb,trimStepDb,
      times:[...instants].sort((a,b)=>a-b)};
  }
  function geometry(s,atMs) {
    const ear=sample(s.listener,atMs), phi=ear.headingDeg*Math.PI/180;
    return s.sources.map(o=>{
      const src=sample(o.p,atMs),v=sub(src.pos,ear.pos),dist=Math.hypot(...v),xy=Math.hypot(v[0],v[1]);
      const pan=xy>.0001?Math.max(-1,Math.min(1,(v[0]*Math.cos(phi)+v[1]*Math.sin(phi))/xy)):null;
      // An undefined direction doesn't silently certify either ear headroom.
      const ears=pan===null?[1,1]:[Math.sqrt((1-pan)/2),Math.sqrt((1+pan)/2)];
      const cue=o.cues.find(c=>overlap(atMs,c)), fade=cue?env(atMs,cue):0;
      let certain=0, possible=0;
      for(const w of s.screens) {
        const c=crossing(ear.pos,src.pos,w);
        if(c==='interior') certain+=w.lossDb;
        else if(c==='edge') possible+=w.lossDb;
      }
      const hi=Math.min(1,o.referenceM/Math.max(.00001,dist))*lin(-certain)*fade;
      const lo=hi*lin(-possible);
      return {active:fade>0,pan,distanceM:dist,ears,directGain:hi,loss:[certain,certain+possible],
        body:[lo*(cue?.body??0),hi*(cue?.body??0)],peak:[lo*(cue?.peak??0),hi*(cue?.peak??0)]};
    });
  }
  function constraints(s,t,line) {
    const list=[];
    function limit(kind,coeff,constant,label={}){list.push({kind,t,coeff,constant,...label});}
    for(const ear of [0,1]) {
      const coeff=line.map(x=>x.peak[1]*x.ears[ear]);
      limit('headroom',coeff,lin(s.peakCeilingDb),{ear,thresholdDb:s.peakCeilingDb});
      const w=s.quiet.find(w=>overlap(t,w));
      if(w) limit('quiet',coeff,lin(w.maxPeakDb),{ear,thresholdDb:w.maxPeakDb});
    }
    const f=s.attention.find(w=>overlap(t,w));
    if(f) {
      const v=line[f.index];
      if(f.pan&&(v.pan===null||!num(v.pan,f.pan[0]-eps,f.pan[1]+eps)))
        list.push({kind:'focus-pan',t,id:f.id,pan:v.pan,required:f.pan,certain:true});
      limit('focus-body',line.map((x,i)=>i===f.index?-x.body[0]:0),-lin(f.minBodyDb),{id:f.id,thresholdDb:f.minBodyDb});
      const k=lin(f.advantageDb);
      limit('focus-advantage',line.map((x,i)=>i===f.index?-v.body[0]:x.body[1]*k),0,{id:f.id,thresholdDb:f.advantageDb});
    }
    return list;
  }
  const violated=(c,g)=>c.certain||dot(c.coeff,g)>c.constant+eps;
  function compact(c,g) {
    if(!c) return null;
    const {kind,t,id,ear,thresholdDb}=c;
    if(c.certain) return {kind,atMs:t,id,pan:r(c.pan),required:c.required};
    const value=dot(c.coeff,g);
    return {kind,atMs:t,...(id===undefined?{}:{id}),...(ear===undefined?{}:{ear:ear===0?'left':'right'}),
      thresholdDb, ...(kind==='focus-advantage'?{amplitudeDeficit:r(Math.max(0,value))}:
        {modeledDb:r(db(kind==='focus-body'?-value:value))})};
  }

  function plan(raw) {
    const s=compile(raw);
    const lines=s.times.flatMap(t=>constraints(s,t,geometry(s,t)));
    const zero=s.sources.map(()=>0), ones=zero.map(()=>1), opts=s.sources.map(o=>{
      const v=Array.from({length:Math.floor(o.maxTrimDb/s.trimStepDb)+1},(_,i)=>i*s.trimStepDb);
      if(v.at(-1)!==o.maxTrimDb) v.push(o.maxTrimDb);
      return v;
    });
    const min=opts.map(v=>lin(-v.at(-1)));
    const bestGainFor=c=>c.coeff?.map((v,i)=>v<0?1:min[i])??ones;
    const fixed=lines.find(c=>violated(c,bestGainFor(c)));
    let best=null, leaves=0;
    // Search all possible bounded discrete trims unless a branch cannot
    // beat the winner or cannot satisfy a constraint even with best gains.
    function search(g,dbs,total) {
      if(best&&total>best.total) return;
      const j=g.length;
      if(j===opts.length) {
        leaves++;
        if(lines.some(c=>violated(c,g))) return;
        const max=Math.max(...dbs);
        if(!best||total<best.total||total===best.total&&max<best.max) best={g,dbs,total,max};
        return;
      }
      for(const loss of opts[j]) {
        const prefix=[...g,lin(-loss)];
        if(lines.some(c=>{
          const score=c.coeff.reduce((sum,v,i)=>sum+v*(i<prefix.length?prefix[i]:v<0?1:min[i]),0);
          return score>c.constant+eps;
        })) continue;
        search(prefix,[...dbs,loss],total+loss);
      }
    }
    if(!fixed) search([],[],0);
    const failure=best?null:fixed?
      {reason:'individual-limit',finding:compact(fixed,bestGainFor(fixed))}:
      {reason:'incompatible-fixed-trims',untrimmedFinding:compact(lines.find(c=>violated(c,ones)),ones)};
    const result={...base(),state:best?'planned':'blocked',
      summary:{durationMs:s.duration,gridMs:s.stepMs,samples:s.times.length,emitters:s.sources.length,
        focusWindows:s.attention.length,quietWindows:s.quiet.length,screenCount:s.screens.length,
        gainCombinations:opts.reduce((n,k)=>n*k.length,1),solutionsChecked:leaves,model:'direct-stereo-amplitude-envelope'},
      ...(best?{trim:Object.fromEntries(s.sources.map((v,i)=>[v.id,best.dbs[i]]))}:{failure})};
    plans.set(result,{s,g:best?.g??ones,dbs:best?.dbs??zero,planned:!!best});
    return result;
  }

  function at(receipt,atMs) {
    const p=plans.get(receipt);
    need(p,'use the original Foley plan in this script');
    const {s,g,dbs,planned}=p;
    need(num(atMs,0,s.duration-eps),'scrub inside the half-open show duration');
    const line=geometry(s,atMs);
    const checks=constraints(s,atMs,line);
    const failures=checks.filter(c=>violated(c,g)).map(c=>compact(c,g));
    const sounds=Object.fromEntries(line.map((x,i)=>[s.sources[i].id,{
      active:x.active,distanceM:r(x.distanceM),pan:x.active?r(x.pan):null,
      screeningLossDb:x.loss,bodyDb:x.body.map(n=>r(db(n*g[i]))),peakDb:x.peak.map(n=>r(db(n*g[i]))),
    }]));
    const earPeakDb=[0,1].map(ear=>r(db(line.reduce((n,x,i)=>n+x.peak[1]*x.ears[ear]*g[i],0))));
    return {...base(),state:'modeled',atMs,gains:planned?'proposed-static-trims':'untrimmed-blocked',
      trim:Object.fromEntries(s.sources.map((v,i)=>[v.id,dbs[i]])),earPeakDb,sounds,
      checks:{applicable:checks.length,violations:failures},
    };
  }
  function gains(receipt,atMs) {
    const p=plans.get(receipt);
    need(p?.planned,'raw multipliers need the original successful Foley plan');
    const {s,g}=p;
    need(num(atMs,0,s.duration-eps),'scrub inside the half-open show duration');
    return {...base(),state:'modeled',atMs,sources:geometry(s,atMs).map((x,i)=>({
      id:s.sources[i].id,left:x.directGain*x.ears[0]*g[i],right:x.directGain*x.ears[1]*g[i],
      screenUncertain:x.active&&x.loss[1]>x.loss[0],
    }))};
  }
  return {globals:{foley:{plan,at,gains}}};
}
