// Allocate editorial frame marks on an explicitly supplied musical pulse.
// No media, tempo recognition, live synchronization or command execution.
import {isProxy} from 'node:util/types';

const tags=['beat grid','rhythm','tempo map','swing','downbeat','edit to music','choreography','frame timing','cue scheduling'];
const ex=`return rhythm.plan({
 fps:24,durationFrames:100,subdivision:2,swing:[2,3],
 tempo:[{beat:0,atUs:0},{beat:4,atUs:2000000},{beat:8,atUs:3600000}],
 cues:[{id:"reveal",align:"downbeat",window:[36,60],prefer:46},
 {id:"turn",align:"offbeat",window:[50,68],prefer:54}],
 links:[{id:"hold",from:"reveal",to:"turn",frameGap:[10,16]}]
});`;
export const api=[{
  name:'rhythm.plan',tags,sig:'rhythm.plan({fps,durationFrames,tempo,meter?,subdivision?,swing?,cues,links?,maxSnapUs?,maxNodes?})',
  returns:'{state:"planned"|"blocked"|"budget",source,executed:false,summary,cues,links,failure?,audioVerified:null}',
  required:['state','source','executed','cues','links','summary','audioVerified'],
  summary:'Offline. Fit all cue and cut marks together against a supplied tempo/downbeat grid with meter changes, optional swing, exact rational frame time, per-cue windows and pairwise dependencies. Searches finite assignments without snapping each cue independently. No media, beat extraction, edits, timelines or game/audio verification. See docs/rhythm.md.',
  example:ex,
},{
  name:'rhythm.grid',tags,sig:'rhythm.grid(plan,{start=0,limit=12}={})',
  returns:'{state:"supplied-grid",source,executed:false,ticks,next,audioVerified:null}',
  required:['state','source','executed','ticks','audioVerified'],
  summary:'Offline. Read a page of the original same-script plan’s ideal beat/subdivision times and nearest in-range editorial frame; the nearest frame need not meet any cue tolerance. Blocked plans can still show the supplied grid. No waveform or actual beat timing.',
  example:ex.replace('return rhythm.plan','const r=rhythm.plan')+'\nreturn rhythm.grid(r,{start:7,limit:5});',
}];
export const checks=[{name:'a tempo change and dependency choose a later swung offbeat globally',
  code:ex.replace('return rhythm.plan','const r=rhythm.plan')+
    '\nreturn r.state==="planned" && r.cues[0].frame===48 && r.cues[1].frame===64 && r.executed===false;',
}];

const eps=1e-8, maxDomain=128,maxTotal=1200,maxSupportTests=1500000;
const finite=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b;
const int=(x,a,b)=>Number.isInteger(x)&&finite(x,a,b);
const id=s=>typeof s==='string'&&/^[a-z][\w-]{0,23}$/i.test(s)&&!(s in Object.prototype)&&s!=='then';
const round=n=>+n.toFixed(5)||0;
const shared=()=>({source:'provided',executed:false,audioVerified:null,semanticVerdict:null});
const B=BigInt, div=(a,b)=>a/b, ceil=(a,b)=>a<=0n?a/b:(a+b-1n)/b;
const binaryAbs=x=>x<0n?-x:x;
const gcd=(a,b)=>b?gcd(b,a%b):a;
const ratio=(a,b)=>Number(a)/Number(b);
const bit=(x,j)=>Boolean(x[j>>>5]&(1<<(j&31)));
const put=(x,j)=>{x[j>>>5]|=1<<(j&31);};
const drop=(x,j)=>{x[j>>>5]&=~(1<<(j&31));};
const arrMask=n=>new Uint32Array(Math.ceil(n/32));
const full=n=>{const a=arrMask(n);for(let i=0;i<n;i++)put(a,i);return a;};
const singleton=(n,j)=>{const a=arrMask(n);put(a,j);return a;};
const meets=(x,y)=>x.some((z,k)=>Boolean(z&y[k]));
const actualUs=(frame,fps)=>[B(frame)*1000000n*B(fps.den),B(fps.num)];
function errorUs(frame,fps,grid) {
  const [a,b]=actualUs(frame,fps),[u,v]=grid.time;
  return ratio(a*v-u*b,b*v);
}
const isBetter=(a,b)=>!b||a.shift<b.shift||a.shift===b.shift&&a.snap<b.snap-eps;
const order=(a,b)=>a.shift-b.shift||a.snap-b.snap||a.frame-b.frame||a.tick-b.tick;

export function install({GtaError}) {
  const plans=new WeakMap();
  const need=(ok,why)=>{if(!ok) throw new GtaError('rhythm: '+why);};
  function value(o,key) {
    const d=Object.getOwnPropertyDescriptor(o,key);
    need(!d||Object.hasOwn(d,'value'),'plain value fields required');return d?.value;
  }
  function record(o,names,where) {
    need(o&&typeof o==='object'&&!Array.isArray(o)&&!isProxy(o),'need a plain '+where+' record');
    const p=Object.getPrototypeOf(o);
    need(p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null,'need a plain '+where+' record');
    const k=Reflect.ownKeys(o);
    need(k.every(s=>typeof s==='string'&&names.includes(s)),'unexpected '+where+' fields');
    return Object.fromEntries(k.map(s=>[s,value(o,s)]));
  }
  function array(o,lo,hi,why) {
    need(Array.isArray(o)&&!isProxy(o)&&int(o.length,lo,hi),why);
    return Array.from({length:o.length},(_,i)=>value(o,i));
  }
  function pair(o,lo,hi,why) {
    const a=array(o,2,2,why);
    need(a.every(x=>int(x,lo,hi))&&a[0]<=a[1],why);return a;
  }
  function rate(v) {
    if(typeof v==='number') {
      need(int(v,12,120),'give integer FPS or exact rational {num,den}');
      return {num:v,den:1};
    }
    const {num,den}=record(v,['num','den'],'frame rate');
    need(int(num,12,120000)&&int(den,1,1001)&&finite(num/den,12,120),'invalid rational frame rate');
    const g=gcd(num,den);
    return {num:num/g,den:den/g};
  }
  function make(raw) {
    const {fps:f,durationFrames:span,tempo, meter=[{beat:0,beatsPerBar:4}],subdivision:sub=2,swing,
      cues,links=[],maxSnapUs=25000,maxNodes=15000}=record(raw,
      ['fps','durationFrames','tempo','meter','subdivision','swing','cues','links','maxSnapUs','maxNodes'],'score');
    const fps=rate(f);
    need(int(span,1,20000)&&span*fps.den/fps.num<=180&&[1,2,3,4].includes(sub)&&
      int(maxSnapUs,0,50000)&&int(maxNodes,1,60000),'invalid duration, subdivision, snap tolerance or search budget');
    const sw=swing===undefined?[1,2]:array(swing,2,2,'swing needs a rational [num,den]');
    need(int(sw[0],1,1000)&&int(sw[1],2,1000)&&finite(sw[0]/sw[1],.5,.8)&&
      (swing===undefined||sub===2||sub===4),'swing requires even subdivisions and a .5.. .8 split');
    let prior=null;
    const steps=array(tempo,2,12,'give 2..12 tempo anchor points').map(o=>{
      const t=record(o,['beat','atUs'],'tempo anchor');
      need(int(t.beat,0,80)&&int(t.atUs,0,180000000)&&
        (prior?t.beat>prior.beat&&t.atUs>prior.atUs:t.beat===0),'tempo anchors start at beat zero and increase');
      if(prior) need(finite((t.atUs-prior.atUs)/(t.beat-prior.beat),200000,1500000),'tempo intervals must be 40..300 beats per minute');
      prior=t;return t;
    });
    const final=steps.at(-1).beat;
    let prev=null;
    const bars=array(meter,1,8,'give 1..8 meter changes').map(o=>{
      const {beat,beatsPerBar}=record(o,['beat','beatsPerBar'],'meter');
      need(int(beat,0,final-1)&&int(beatsPerBar,2,12)&&
        (prev?beat>prev.beat&&(beat-prev.beat)%prev.beatsPerBar===0:beat===0),
        'meter must start at beat 0 and change on a previous barline');
      const p={beat,beatsPerBar,bar:prev?prev.bar+(beat-prev.beat)/prev.beatsPerBar:1};
      prev=p;return p;
    });
    const grid=[];
    let j=0,k=0;
    for(let beat=0;beat<=final;beat++) {
      if(j<steps.length-2&&steps[j+1].beat<=beat)j++;
      if(k<bars.length-1&&bars[k+1].beat<=beat)k++;
      const a=steps[j],b=steps[j+1],m=bars[k],den=B(sub)*B(sw[1]);
      const inBar=(beat-m.beat)%m.beatsPerBar,bar=m.bar+Math.floor((beat-m.beat)/m.beatsPerBar);
      for(let i=0;i<(beat===final?1:sub);i++) {
        const fraction=i%2&&sub%2===0?B(i-1)*B(sw[1])+2n*B(sw[0]):B(i)*B(sw[1]);
        const tden=den*B(b.beat-a.beat), delta=B(beat-a.beat)*den+fraction;
        const tnum=B(a.atUs)*tden+B(b.atUs-a.atUs)*delta;
        grid.push({tick:beat*sub+i,beat,sub:i,bar,beatOfBar:inBar+1,downbeat:i===0&&inBar===0,time:[tnum,tden]});
      }
    }
    const names=new Set();
    function unique(n,who) {need(id(n)&&!names.has(n),'use unique short '+who+' IDs');names.add(n);return n;}
    const cs=array(cues,1,16,'give 1..16 cues').map(o=>{
      const {id,align='grid',window,prefer,beat,sub:subIndex,weight=1,snapUs=maxSnapUs}=
        record(o,['id','align','window','prefer','beat','sub','weight','snapUs'],'cue');
      need(['grid','beat','offbeat','downbeat'].includes(align)&&(beat===undefined||int(beat,0,final))&&
        (subIndex===undefined||int(subIndex,0,sub-1))&&int(weight,1,16)&&int(snapUs,0,maxSnapUs),'invalid cue scope, weight or snap tolerance');
      const w=pair(window,0,span-1,'cue window needs increasing frames inside the half-open show');
      const preferred=prefer===undefined?Math.floor((w[0]+w[1])/2):prefer;
      need(int(preferred,w[0],w[1]),'cue preference must be inside its frame window');
      return {id:unique(id,'cue'),align,window:w,prefer:preferred,beat,subIndex,weight,snapUs};
    });
    const cueIndices=new Map(cs.map((c,i)=>[c.id,i]));
    names.clear();
    const rules=array(links,0,32,'give up to 32 ordered dependency rules').map(o=>{
      const {id,from,to,frameGap,tickGap}=record(o,['id','from','to','frameGap','tickGap'],'link');
      need(cueIndices.has(from)&&cueIndices.has(to)&&from!==to&&
        (frameGap!==undefined||tickGap!==undefined),'link must name distinct cues and constrain frames or grid ticks');
      return {id:unique(id,'link'),from:cueIndices.get(from),to:cueIndices.get(to),
        frames:frameGap===undefined?null:pair(frameGap,-span,span,'invalid signed frame gap'),
        ticks:tickGap===undefined?null:pair(tickGap,-final*sub,final*sub,'invalid signed musical tick gap')};
    });
    return {fps,span,grid,cs,rules,maxNodes,maxSnapUs,sub};
  }

  function choices(s, c) {
    const list=[];
    for(const z of s.grid) {
      if(c.beat!==undefined&&z.beat!==c.beat||c.subIndex!==undefined&&z.sub!==c.subIndex||
         c.align==='downbeat'&&!z.downbeat||c.align==='beat'&&z.sub!==0||c.align==='offbeat'&&z.sub===0)continue;
      const [u,v]=z.time,f=B(s.fps.num), t=B(s.fps.den)*1000000n*v;
      const first=Number(ceil((u-B(c.snapUs)*v)*f,t)), last=Number(div((u+B(c.snapUs)*v)*f,t));
      const a=Math.max(first,c.window[0]),b=Math.min(last,c.window[1]);
      for(let frame=a;frame<=b;frame++) {
        if(list.length===maxDomain) return null;
        const err=errorUs(frame,s.fps,z);
        list.push({z,frame,tick:z.tick,error:err,shift:c.weight*Math.abs(frame-c.prefer),snap:c.weight*Math.abs(err)});
      }
    }
    return list.sort(order);
  }
  function fits(c,a,b) {
    const frame=b.frame-a.frame, tick=b.tick-a.tick;
    return (!c.frames||finite(frame,...c.frames))&&(!c.ticks||finite(tick,...c.ticks));
  }
  function edges(s,domains) {
    const groups=new Map();
    for(const r of s.rules) {
      const i=Math.min(r.from,r.to),j=Math.max(r.from,r.to),key=i+':'+j;
      if(!groups.has(key))groups.set(key,{i,j,rs:[]});
      groups.get(key).rs.push(r);
    }
    const out=[];
    for(const {i,j,rs} of groups.values()) {
      const a=domains[i],b=domains[j];
      const im=a.map(()=>arrMask(b.length)),jm=b.map(()=>arrMask(a.length));
      for(const [x,p] of a.entries())for(const [y,q] of b.entries())
        if(rs.every(r=>r.from===i?fits(r,p,q):fits(r,q,p))){put(im[x],y);put(jm[y],x);}
      out.push({i,j,rows:im,rs},{i:j,j:i,rows:jm,rs});
    }
    return out;
  }

  function solve(s,ds) {
    const es=edges(s,ds);
    const into=ds.map((_,i)=>es.filter(e=>e.j===i));
    const degree=ds.map((_,i)=>into[i].length);
    let visited=0,budget=null,best=null,initialFailure=null,supportTests=0;
    function propagate(d,queue) {
      for(let z=0;z<queue.length;z++) {
        const a=queue[z],x=d[a.i],y=d[a.j];
        let keep=0,changed=false;
        for(let i=0;i<ds[a.i].length;i++)if(bit(x,i)) {
          if(++supportTests>maxSupportTests){budget='support-budget';return null;}
          if(meets(a.rows[i],y))keep++;
          else {drop(x,i);changed=true;}
        }
        if(!keep)return a;
        if(changed)for(const e of into[a.i])if(e.i!==a.j)queue.push(e);
      }
      return null;
    }
    function visit(d,first) {
      if(visited===s.maxNodes){budget='search-budget';return;}
      visited++;
      const failed=propagate(d,first);
      if(budget)return;
      if(failed){
        if(visited===1)initialFailure=failed;
        return;
      }
      const opts=d.map((a,i)=>ds[i].map((_,j)=>j).filter(j=>bit(a,j)));
      const lower=opts.reduce((c,vs,i)=>{
        const x=ds[i][vs[0]];
        return {shift:c.shift+x.shift,snap:c.snap+x.snap};
      },{shift:0,snap:0});
      if(!isBetter(lower,best?.cost))return;
      let pick=-1;
      for(let i=0;i<opts.length;i++) if(opts[i].length>1&&
        (pick<0||opts[i].length<opts[pick].length||opts[i].length===opts[pick].length&&degree[i]>degree[pick]))pick=i;
      if(pick<0){best={cost:lower,chosen:opts.map((a,i)=>ds[i][a[0]])};return;}
      for(const j of opts[pick]) {
        const a=d.map(v=>v.slice());
        a[pick]=singleton(ds[pick].length,j);
        visit(a,[...into[pick]]);
        if(budget)return;
        // A feasible solution met the node's lower bound, so further branches cannot improve it.
        if(!isBetter(lower,best?.cost))return;
      }
    }
    visit(ds.map(c=>full(c.length)),[...es]);
    return {best,budget,visited,initialFailure,supportTests};
  }
  function describe(z) {
    return {tick:z.tick,beat:z.beat,sub:z.sub,bar:z.bar,beatOfBar:z.beatOfBar,downbeat:z.downbeat,
      idealUs:round(ratio(...z.time))};
  }
  function plan(raw) {
    const s=make(raw);
    const ds=s.cs.map(c=>choices(s,c));
    const count=ds.reduce((n,x)=>n+(x?.length??maxDomain+1),0);
    const summary={fps:s.fps,durationFrames:s.span,subdivision:s.sub,ticks:s.grid.length,
      cues:s.cs.length,links:s.rules.length,domainTotal:count,domainTotalCapped:ds.some(d=>d===null),maxSnapUs:s.maxSnapUs};
    const no=(state,failure,extra={})=>{
      const result={...shared(),state,summary:{...summary,...extra},failure,cues:[],links:[]};
      plans.set(result,s);return result;
    };
    if(ds.some(d=>d===null)||count>maxTotal)
      return no('budget',{reason:'candidate-budget',cue:s.cs[ds.findIndex(d=>d===null)]?.id??null,
        maxPerCue:maxDomain,maxTotal});
    if(ds.some(d=>d.length===0))
      return no('blocked',{reason:'no-grid-frame-in-window',cue:s.cs[ds.findIndex(d=>d.length===0)].id});
    const search=solve(s,ds), explored={nodes:search.visited,maxNodes:s.maxNodes,supportTests:Math.min(search.supportTests,maxSupportTests)};
    if(search.budget)return no('budget',{reason:search.budget,feasibleCandidateFound:!!search.best},explored);
    if(!search.best) {
      const d=search.initialFailure;
      return no('blocked',d?{reason:'unsupported-cue-domain',cue:s.cs[d.i].id,
        comparedWith:s.cs[d.j].id,links:d.rs.map(r=>r.id)}:{reason:'no-compatible-global-assignment'},explored);
    }
    const x=search.best.chosen;
    const result={...shared(),state:'planned',
      summary:{...summary,...explored,weightedFrameShift:search.best.cost.shift,weightedSnapUs:round(search.best.cost.snap)},
      cues:x.map((c,i)=>({id:s.cs[i].id,frame:c.frame,frameUs:round(ratio(...actualUs(c.frame,s.fps))),
        errorUs:round(c.error),...describe(c.z)})),
      links:s.rules.map(r=>({id:r.id,frameGap:x[r.to].frame-x[r.from].frame,tickGap:x[r.to].tick-x[r.from].tick}))};
    plans.set(result,s);
    return result;
  }

  function grid(receipt,options={}) {
    const s=plans.get(receipt);
    need(s,'use the original rhythm plan in the same script');
    const {start=0,limit=12}=record(options,['start','limit'],'grid page');
    need(int(start,0,s.grid.length)&&int(limit,1,24),'invalid grid page');
    const ticks=s.grid.slice(start,start+limit).map(z=>{
      const [u,v]=z.time;
      const t=1000000n*B(s.fps.den)*v,p=u*B(s.fps.num),f=div(p,t),after=f+1n;
      const a=f>=B(s.span)?B(s.span-1):f,b=after>=B(s.span)?B(s.span-1):after;
      const best=Number(binaryAbs(a*t-p)<=binaryAbs(b*t-p)?a:b);
      return {...describe(z),inHorizon:p<t*B(s.span),nearestFrame:best,nearestErrorUs:round(errorUs(best,s.fps,z))};
    });
    return {...shared(),state:'supplied-grid',ticks,next:start+ticks.length<s.grid.length?start+ticks.length:null};
  }
  return {globals:{rhythm:{plan,grid}}};
}
