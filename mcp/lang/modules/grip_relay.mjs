// A prop relay is one continuous hold per performer. The hand, grip
// and pair of transfer windows must agree across the whole line.
import {isProxy} from 'node:util/types';
import {install as installLimb} from './limb_design.mjs';

const tags=['prop handoff','prop relay','pass a prop','transfer','grasp','hands','ensemble choreography'];
const example=`const arm={offset:[0,0,0],pole:[0,0,-1],lengthsM:[.46,.45]};
const role=(id,x)=>({id,body:[[0,[x,-.4,1]],[3000,[x,-.4,1]]],
  hands:{right:arm},choices:[["right","west"],["right","east"]]});
const p=gripRelay.plan({
  prop:{keys:[[0,[-1,0,1]],[3000,[1,0,1]]],grips:{west:[-.12,0,0],east:[.12,0,0]}},
  cast:[role("first",-1),role("middle",0),role("last",1)],
  transfers:[{receiveMs:[500,900],overlapMs:200},{receiveMs:[1900,2300],overlapMs:200}]
});`;
const flags={source:'provided',executed:false,visualConfirmed:null,runtimeContact:null};
export const api=[{
  name:'gripRelay.plan',tags,
  sig:'gripRelay.plan({prop:{keys,grips},cast:[{id,body,hands,choices}],transfers:[{receiveMs:[lo,hi],overlapMs,preferMs?}],stepMs?,soloMs?,separationM?})',
  returns:'{state:"planned"|"blocked",holds?,transfers?,cost?,frontier?,executed:false,runtimeContact:null,visualConfirmed:null}',
  required:['state','executed','runtimeContact','visualConfirmed'],
  example:example+'\nreturn p',
  summary:'Offline. Choreograph passing one moving prop through 2–6 actors. Choose one hand/grip per actor and synchronized overlap windows with continuous two-link reach, pole and flex checks, distinct shared grips and solo holds. World XYZ metres, fixed grip offsets and integer ms from shot start. Supplied geometry only. See docs/grip-relay.md.',
},{
  name:'gripRelay.at',tags,
  sig:'gripRelay.at(originalPlan,atMs)',
  returns:'{state:"modeled",atMs,prop,contacts,executed:false,runtimeContact:null,visualConfirmed:null}',
  required:['state','prop','contacts','runtimeContact'],
  example:example+'\nreturn p.state==="planned"?gripRelay.at(p,p.transfers[0].receiveMs+100):p',
  summary:'Offline. Inspect the prop and active modeled shoulders, elbows and fingertips at one millisecond timestamp on an original gripRelay.plan. At receive and release instants both grips are active. No free-hand motion or execution.',
},{
  name:'gripRelay.audit',tags,
  sig:'gripRelay.audit(originalPlan,frames:[{atMs,prop?,tips?:{actor:{hand:pos}}}],{maxGapMs?,pathTolM?,gripTolM?,clearM?}?)',
  returns:'{state:"contradicted"|"inconclusive"|"sampled",phases,firstMismatch,executed:false,runtimeContact:null,visualConfirmed:null}',
  required:['state','phases','firstMismatch','runtimeContact'],
  example:example+'\nreturn p.state==="planned"?gripRelay.audit(p,[{atMs:90,prop:[-.94,0,1]}]):p',
  summary:'Offline. Compare independently supplied shot-relative samples with the relay path, fingertips relative to the measured prop, adjacent hand withdrawals and temporal coverage. Missing phase data is not a pass. Cannot establish identity, contact, possession, evidence origin, clock sync or visibility.',
}];
export const checks=[{name:'relay: both moving grips are reachable during the first handoff; one lone read is not proof',
  code:example+'\nreturn p.state==="planned" && gripRelay.at(p,p.transfers[0].receiveMs+50).contacts.length===2 && gripRelay.audit(p,[{atMs:50}]).state==="inconclusive";'}];

const number=(x,lo,hi)=>Number.isFinite(x)&&x>=lo&&x<=hi;
const whole=(x,lo,hi)=>Number.isInteger(x)&&number(x,lo,hi);
const id=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,23}$/i.test(x)&&!(x in Object.prototype)&&x!=='then';
const tuple=(x,n,lo,hi)=>Array.isArray(x)&&x.length===n&&x.every(v=>number(v,lo,hi));
const vec=(x,cap=10000)=>tuple(x,3,-cap,cap);
const dist=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
const plus=(a,b)=>a.map((v,i)=>v+b[i]);
function point(keys,t) {
  const i=keys.findIndex(([at])=>at>=t);
  const [tb,b]=keys[i];
  if(t===tb)return [...b];
  const [ta,a]=keys[i-1];
  return a.map((v,j)=>v+(b[j]-v)*((t-ta)/(tb-ta)));
}
const seconds=keys=>keys.map(([t,p])=>[t/1000,p]);
function clipped(keys,grip,start,end) {
  const inside=keys.filter(([t])=>t>start&&t<end);
  return seconds([[start,point(keys,start)],...inside,[end,point(keys,end)]])
    .map(([t,q])=>[t,plus(q,grip)]);
}

export function install({GtaError}) {
  const limb=installLimb({GtaError}).globals.limb, originals=new WeakMap();
  const need=(x,why)=>{if(!x)throw new GtaError('gripRelay: '+why);};
  const list=(x,lo,hi)=>Array.isArray(x)&&x.length>=lo&&x.length<=hi;
  const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
  const fields=(x,allowed,what)=>need(object(x)&&Object.keys(x).every(k=>allowed.includes(k)),what+' has unexpected fields or is not an object');
  function names(x,max,what) {
    need(object(x),what+' must be a named map');
    const ks=Object.keys(x);
    need(ks.length>=1&&ks.length<=max&&ks.every(id)&&new Set(ks.map(k=>k.toLowerCase())).size===ks.length,what+' needs 1..'+max+' distinct simple names');
    return ks;
  }
  // Snapshot plain, bounded cross-realm data. Repeated references are OK;
  // no getters, proxy traps, holes or user conversion methods are run.
  function snapshot(input) {
    let budget=18000;
    function copy(x,depth) {
      need(depth<12&&--budget>=0,'input too large or deeply nested');
      if(['number','string'].includes(typeof x))return x;
      need(x!==null&&typeof x==='object'&&!isProxy(x),'expected plain data');
      const arr=Array.isArray(x),keys=Reflect.ownKeys(x);
      need(keys.length<=401&&(!arr||keys.length===x.length+1),'expected bounded dense data');
      const out=arr?[]:Object.create(null);
      for(const k of keys) {
        if(arr&&k==='length')continue;
        const d=Object.getOwnPropertyDescriptor(x,k);
        need(d.enumerable&&'value' in d&&typeof k==='string'&&(!arr||k===String(out.length)),'expected plain values');
        out[k]=copy(d.value,depth+1);
      }
      return out;
    }
    return copy(input,0);
  }
  function track(keys,count,cap,what,duration) {
    need(list(keys,2,count),what+' needs 2..'+count+' [atMs,position] keys');
    let t=-1;
    for(const k of keys) {
      need(list(k,2,2)&&whole(k[0],t+1,30000)&&vec(k[1],cap),what+' needs increasing integer milliseconds and world XYZ metres');
      t=k[0];
    }
    need(keys[0][0]===0&&t===(duration??t)&&t>=150,what+' must span the shot (150..30000 ms)');
    return t;
  }
  function parse(input) {
    const {cast,prop,transfers,stepMs=50,soloMs=100,separationM=.08}=input;
    fields(input,['cast','prop','transfers','stepMs','soloMs','separationM'],'plan');
    fields(prop,['keys','grips'],'prop');
    const durationMs=track(prop.keys,8,9990,'prop');
    const grips=names(prop.grips,6,'grips');
    for(const k of grips)need(vec(prop.grips[k],10),k+' grip must be a fixed world offset in metres');
    need(whole(stepMs,25,1000)&&whole(soloMs,20,30000)&&number(separationM,.001,5),'invalid stepMs, soloMs or separationM');
    need(list(cast,2,6)&&list(transfers,cast.length-1,cast.length-1),'choose 2..6 actors with a transfer between each consecutive pair');
    const seen=new Set();
    for(const a of cast) {
      fields(a,['id','body','hands','choices'],'actor');
      need(id(a.id)&&!seen.has(a.id.toLowerCase()),'actors need distinct short names');seen.add(a.id.toLowerCase());
      track(a.body,12,10000,a.id+' body',durationMs);
      const handNames=names(a.hands,2,a.id+' hands');
      for(const name of handNames) {
        const h=a.hands[name];
        fields(h,['offset','lengthsM','pole','flexDeg','minPoleAngleDeg'],name);
        // Validate even unused choices against the same geometry contract.
        limb.plan({durationS:durationMs/1000,bodyTracks:[{id:a.id,keys:seconds(a.body)}],
          limbs:{[name]:{...h,holds:[{id:'check',fromS:0,toS:durationMs/1000,target:prop.keys[0][1]}]}}});
      }
      need(list(a.choices,1,4),a.id+' needs 1..4 ordered [hand,grip] choices');
      const pairs=new Set();
      for(const pair of a.choices) {
        need(list(pair,2,2)&&handNames.includes(pair[0])&&grips.includes(pair[1])&&!pairs.has(pair.join('/')),a.id+' needs distinct declared hand and grip pairs');
        pairs.add(pair.join('/'));
      }
    }
    const windows=transfers.map(t=>{
      fields(t,['receiveMs','overlapMs','preferMs'],'transfer');
      need(list(t.receiveMs,2,2)&&whole(t.overlapMs,20,durationMs),'each transfer needs a receive window and overlap of at least 20 ms');
      const [lo,hi]=t.receiveMs, prefer=t.preferMs??Math.round((lo+hi)/2);
      need(whole(lo,0,durationMs)&&whole(hi,lo,durationMs-t.overlapMs)&&whole(prefer,lo,hi),'transfer window and preferred time must fit the shot');
      const count=Math.ceil((hi-lo)/stepMs)+1;
      need(count<=16,'more than 16 choices in a transfer window; narrow it or increase stepMs');
      return Array.from({length:count},(_,i)=>{
        const receiveMs=Math.min(hi,lo+i*stepMs);
        return {receiveMs,releaseMs:receiveMs+t.overlapMs,miss:Math.abs(receiveMs-prefer)};
      });
    });
    return {durationMs,cast,prop,windows,separationM,soloMs};
  }

  function plan(input) {
    const {cast,prop,durationMs,windows,separationM,soloMs}=parse(snapshot(input));
    // At a given outgoing window and selected hand/grip, all future options
    // are identical. Keep the lowest timing error, then choice cost, then
    // best worst reach slack. No locally cheap exchange can force a dead end.
    const better=(a,b)=>!b||a.miss<b.miss||a.miss===b.miss&&
      (a.rank<b.rank||a.rank===b.rank&&a.margin>b.margin);
    let states=[{win:{receiveMs:0,releaseMs:0},miss:0,rank:0,margin:Infinity}];
    for(const [i,a] of cast.entries()) {
      const next=[],counts={},examples={};
      const fail=(why,detail)=>{
        counts[why]=(counts[why]??0)+1;
        examples[why]??=detail;
      };
      const outs=windows[i]??[{receiveMs:durationMs,releaseMs:durationMs,miss:0}];
      const bodyTracks=[{id:a.id,keys:seconds(a.body)}];
      for(const win of outs) for(const [rank,[hand,grip]] of a.choices.entries()) {
        const offset=prop.grips[grip];
        // Several prefixes can give the same contact interval. Don't rerun
        // the analytic test for every preceding hand on that window.
        const memo=new Map();
        let best;
        for(const prev of states) {
          const start=prev.win.receiveMs,end=win.releaseMs;
          const solo=win.receiveMs-prev.win.releaseMs;
          if(solo<soloMs) {
            fail('soloTooShort',{soloMs:solo,requiredMs:soloMs});
            continue;
          }
          if(i&&dist(prev.offset,offset)<separationM) {
            fail('gripsTooClose',{other:prev.grip,grip,separationM:dist(prev.offset,offset),requiredM:separationM});
            continue;
          }
          if(!memo.has(start)) {
            const holds=[{id:'carry',fromS:start/1000,toS:end/1000,target:{keys:clipped(prop.keys,offset,start,end)}}];
            memo.set(start,limb.plan({durationS:durationMs/1000,bodyTracks,limbs:{[hand]:{...a.hands[hand],holds}}}));
          }
          const trial=memo.get(start);
          if(trial.state!=='planned') {
            const {why,actual,bound,atS}=trial.candidates[0].counterexample;
            fail(why,{hand,grip,actual,bound,atMs:atS*1000});
            continue;
          }
          const candidate={role:a.id,hand,grip,offset,win,prev,trial,
            miss:prev.miss+win.miss,rank:prev.rank+rank,
            margin:Math.min(prev.margin,trial.roles[0].smallestReachMarginM)};
          if(better(candidate,best))best=candidate;
        }
        if(best)next.push(best);
      }
      if(!next.length)return {...flags,state:'blocked',frontier:{role:a.id,prefixes:states.length,counts,examples}};
      states=next;
    }
    const best=states.reduce((x,y)=>better(y,x)?y:x);
    const path=[];
    for(let s=best;s.prev;s=s.prev)path.unshift(s);
    const holds=path.map(s=>({role:s.role,hand:s.hand,grip:s.grip,fromMs:s.prev.win.receiveMs,toMs:s.win.releaseMs}));
    const transfers=path.slice(0,-1).map((s,i)=>({from:s.role,to:path[i+1].role,
      receiveMs:s.win.receiveMs,releaseMs:s.win.releaseMs}));
    const out={...flags,state:'planned',durationMs,holds,transfers,
      cost:{timingErrorMs:best.miss,choicePenalty:best.rank,minReachMarginM:best.margin}};
    originals.set(out,{durationMs,path,keys:prop.keys});
    return out;
  }

  function original(p) {
    const data=originals.get(p);
    need(data,'use the original successful gripRelay.plan in this run');
    return data;
  }
  const active=(s,t)=>s.prev.win.receiveMs<=t&&t<=s.win.releaseMs;
  function at(p,t) {
    const {durationMs,path,keys}=original(p);
    need(whole(t,0,durationMs),'atMs must be an integer within the shot');
    const contacts=path.filter(s=>active(s,t)).map(s=>{
      const {root,joint,tip,flexDeg}=limb.pose(s.trial,[t/1000]).frames[0].contacts[0];
      return {actor:s.role,hand:s.hand,grip:s.grip,root,joint,tip,flexDeg};
    });
    return {...flags,state:'modeled',atMs:t,prop:point(keys,t),contacts};
  }

  function audit(p,rows,opts={}) {
    const {durationMs,path,keys}=original(p);
    const frames=snapshot(rows), options=snapshot(opts);
    fields(options,['maxGapMs','pathTolM','gripTolM','clearM'],'options');
    const {maxGapMs=150,pathTolM=.06,gripTolM=.045,clearM=.10}=options;
    need(whole(maxGapMs,10,2000)&&number(pathTolM,0,1)&&number(gripTolM,0,1)&&number(clearM,.001,3)&&clearM>gripTolM,'invalid audit limits; clearM must exceed gripTolM');
    need(list(frames,0,360),'expected at most 360 frame rows');
    const phases=[];
    for(const [i,s] of path.entries()) {
      const solo={fromMs:s.prev.win.releaseMs,toMs:s.win.receiveMs,actors:[s.role]};
      phases.push(solo);
      if(i+1<path.length)phases.push({fromMs:s.win.receiveMs,toMs:s.win.releaseMs,actors:[s.role,path[i+1].role]});
    }
    let firstMismatch=null,last=-1,missingRows=0;
    function mismatch(test,t,actual,bound,s) {
      firstMismatch??={test,atMs:t,actualM:actual,boundM:bound,...(s?{actor:s.role,hand:s.hand}:{})};
    }
    const sampled=phases.map(()=>[]);
    for(const frame of frames) {
      fields(frame,['atMs','prop','tips'],'frame');
      const {atMs:t,prop,tips={}}=frame;
      need(whole(t,last+1,durationMs)&&object(tips)&&(prop===undefined||vec(prop)),'need ordered frame times, optional XYZ prop and named tip maps');
      last=t;
      for(const [actor,hands] of Object.entries(tips)) {
        const s=path.find(x=>x.role===actor);
        need(s&&object(hands)&&Object.keys(hands).every(k=>k===s.hand&&vec(hands[k],10020)),'tips require the selected actor, hand and XYZ');
      }
      if(!prop){missingRows++;continue;}
      const pathError=dist(prop,point(keys,t));
      if(pathError>pathTolM)mismatch('prop-track',t,pathError,pathTolM);
      // Shared endpoints belong to both grips; they are checked but never
      // used to prove an interior observation of a phase.
      const k=phases.findIndex(x=>x.fromMs<t&&t<x.toMs);
      const phase=phases[k];
      const middle=phase&&4*(t-phase.fromMs)>=phase.toMs-phase.fromMs&&4*(phase.toMs-t)>=phase.toMs-phase.fromMs;
      let complete=true;
      for(const [j,s] of path.entries()) {
        const held=active(s,t);
        const adjacent=middle&&k%2===0&&Math.abs(k/2-j)===1;
        if(!held&&!adjacent)continue;
        const tip=tips[s.role]?.[s.hand];
        if(!tip){complete=false;continue;}
        const error=dist(tip,plus(prop,s.offset));
        if(held&&error>gripTolM)mismatch('grip-offset',t,error,gripTolM,s);
        if(adjacent&&error<clearM)mismatch('not-clear-of-grip',t,error,clearM,s);
      }
      if(!complete)missingRows++;
      else if(k!==-1)sampled[k].push({t,middle});
    }
    for(const [i,f] of phases.entries()) {
      const basis=sampled[i],times=[f.fromMs,...basis.map(r=>r.t),f.toMs];
      f.samples=basis.length;
      f.middle=basis.some(r=>r.middle);
      f.maxGapMs=Math.max(...times.slice(1).map((t,j)=>t-times[j]));
    }
    const sparse=missingRows||phases.some(x=>!x.middle||x.maxGapMs>maxGapMs);
    return {...flags,state:firstMismatch?'contradicted':sparse?'inconclusive':'sampled',phases,missingRows,firstMismatch};
  }
  return {globals:{gripRelay:{plan,at,audit}}};
}
