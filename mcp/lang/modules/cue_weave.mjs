// Joint scheduling of authored virtual scenery. No actuators, game session,
// measured collision, physics or capture.
import {isProxy} from 'node:util/types';
import {install as layoutInstall} from './set_layout.mjs';

const tags=['scenic cues','timing interlock','moving scenery','box sweeps','scene rehearsal','continuous clearance','offline'];
const demo='const s={anchors:{deck:{pos:[0,0,0]}},assets:{flat:{model:"flat",source:"model",box:{min:[-.25,-.25,0],max:[.25,.25,1]}}},props:{west:{asset:"flat",anchor:"deck",offset:[-2,0,0]},south:{asset:"flat",anchor:"deck",offset:[0,-2,0]}}};const b={anchor:"deck",durationMs:3100,cues:{cross:{roots:["west"],startsMs:[0],keys:[[0,[0,0,0],0],[2000,[4,0,0],0]]},pass:{roots:["south"],startsMs:[0,850],keys:[[0,[0,0,0],0],[2000,[0,4,0],0]]}}};';
export const api=[
  {name:'cueWeave.plan',sig:'cueWeave.plan(layout,{anchor,durationMs,cues,links?,clearanceM?,limits?})',tags,
    returns:'{state:"planned"|"blocked"|"inconclusive",draft,firstByPreference,diagnostics,visualConfirmed:null,executed:false}',
    summary:'Offline. Jointly choose allowed start times for translating and yawing supplied scenery stacks. Screen fixed and moving geometry, beginning and ending holds, and cue-order timing. Exact constant-heading relative sweeps and conservative continuous rotation proof. No machinery, game commands or real clearance.',
    example:demo+'return cueWeave.plan(s,b);'},
  {name:'cueWeave.check',sig:'cueWeave.check(layout,brief,{startsMs})',tags,
    returns:'{state:"checked"|"blocked"|"inconclusive",startsMs,failure,work,visualConfirmed:null}',
    summary:'Offline. Rebuild and recheck a portable cue timing draft under the current set geometry, offered starts and timing links. Retains parked positions before and after each move; an old receipt is not a pass.',
    example:demo+'const p=cueWeave.plan(s,b);return cueWeave.check(s,b,p.draft);'},
  {name:'cueWeave.at',sig:'cueWeave.at(original,atMs)',tags,
    returns:'{state:"modeled",poses,phases,visualConfirmed:null,executed:false}',
    summary:'Offline. Scrub an original certified scenery schedule in this invocation. Returns authored world proxy poses and waiting/moving/cueHold/held phase tags, not execution or actual readback.',
    example:demo+'const p=cueWeave.plan(s,b);return cueWeave.at(p,1350);'},
];

const rad=Math.PI/180,E=1e-8, VE=1e-12,budgetHit=Symbol('cueWeave work');
const offline={source:'supplied',executed:false,visualConfirmed:null,worldClearance:null};
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const own=(o,k)=>Object.hasOwn(o,k);
const finite=(x,l,h)=>Number.isFinite(x)&&x>=l&&x<=h;
const tag=x=>typeof x==='string'&&/^[A-Za-z][\w-]{0,31}$/.test(x)&&!(x in Object.prototype)&&x!=='then';
const vec=(x,k,cap)=>Array.isArray(x)&&x.length===k&&x.every(y=>finite(y,-cap,cap));
const int=(x,l,h)=>Number.isInteger(x)&&finite(x,l,h);
const sub=(a,b)=>a.map((v,k)=>v-b[k]);
const sum=(a,b)=>a.map((v,k)=>v+b[k]);
const mul=(a,f)=>a.map(v=>v*f);
const dot=(a,b)=>a.reduce((s,v,k)=>s+v*b[k],0);
const spin=([x,y,z=0],d)=>[x*Math.cos(d*rad)-y*Math.sin(d*rad),x*Math.sin(d*rad)+y*Math.cos(d*rad),z];
const angleArc=d=>2*Math.sin(Math.min(180,Math.abs(d))*rad/2);
const status=(state,x={})=>({...offline,state,...x});
const xyz=[[1,0,0],[0,1,0],[0,0,1]];
const still={pos:[0,0,0],yaw:0};

function copy(input,need){
  let limit=19000;
  function one(x,depth){
    need(--limit>0&&depth<=14,'bounded acyclic input required');
    if(x===null||['number','string','boolean','undefined'].includes(typeof x))return x;
    need(typeof x==='object'&&!isProxy(x),'expected only plain data');
    const arr=Array.isArray(x), proto=Object.getPrototypeOf(x);
    need(arr||proto===null||(!isProxy(proto)&&Object.getPrototypeOf(proto)===null),'expected a plain record');
    const keys=Reflect.ownKeys(x);
    if(arr)need(keys.pop()==='length'&&keys.length===x.length&&x.length<=96,'dense bounded array required');
    const out=arr?[]:Object.create(null);
    for(const [i,k] of keys.entries()){
      const d=Object.getOwnPropertyDescriptor(x,k);
      need(typeof k==='string'&&k.length<=64&&(!arr||k===String(i))&&d.enumerable&&'value' in d,'expected own data, not getters');
      out[k]=one(d.value,depth+1);
    }
    return out;
  }
  return one(input,0);
}
function shape(id,kind,pos,yaw,min,max,pad){
  const center=min.map((x,k)=>(x+max[k])/2);
  const half=min.map((x,k)=>(max[k]-x)/2+pad);
  const homeCenter=sum(pos,spin(center,yaw));
  return {id,kind,pos,yaw,center,half,homeCenter,
    corners:[-1,1].flatMap(x=>[-1,1].map(y=>sum(homeCenter,spin([x*half[0],y*half[1],0],yaw))))};
}
function at(action,start,t){
  if(!action)return still;
  const ms=t-start, K=action.keys;
  if(ms<=0)return still;
  const i=K.findIndex(q=>q[0]>=ms);
  if(i<0){const [,pos,yaw]=K.at(-1);return {pos,yaw};}
  const [tb,b,yawB]=K[i],[ta,a,yawA]=K[i-1],u=(ms-ta)/(tb-ta);
  return {pos:sum(a,mul(sub(b,a),u)),yaw:yawA+(yawB-yawA)*u};
}
function model(q,m,pivot){
  const pos=pivot?sum(sum(pivot,m.pos),spin(sub(q.pos,pivot),m.yaw)):q.pos;
  const yaw=q.yaw+m.yaw, axes=xyz.map(u=>spin(u,yaw));
  return {pos,yaw,axes,center:sum(pos,spin(q.center,yaw)),half:q.half};
}
const extent=(q,u)=>q.axes.reduce((s,v,k)=>s+q.half[k]*Math.abs(dot(v,u)),0);
function axes(a,b){return [...a.axes.slice(0,2),...b.axes.slice(0,2),[0,0,1]];}
function sats(a,b){
  const d=sub(a.center,b.center);
  return axes(a,b).map(u=>({u,gap:Math.abs(dot(d,u))-extent(a,u)-extent(b,u)}));
}
function positive(interval,a,b){
  if(!interval)return null;
  if(a>E&&b>E)return interval;
  if(a<=E&&b<=E)return null;
  const t=(E-a)/(b-a);
  const lo=a>E?interval[0]:Math.max(interval[0],t), hi=a>E?Math.min(interval[1],t):interval[1];
  return hi>lo?[lo,hi]:null;
}
function linearSweep(a,b,A,B){
  let range=[0,1];
  const d0=sub(a.center,b.center),d1=sub(A.center,B.center);
  for(const u of axes(a,b)){
    const h=extent(a,u)+extent(b,u),v=dot(d0,u),w=dot(d1,u);
    range=positive(positive(range,h-v,h-w),h+v,h+w);
    if(!range)return null;
  }
  return range;
}
function roomTest(c,A,ac,as,B,bc,bs,work){
  const cuts=[0,c.durationMs];
  if(ac)for(const [t] of ac.keys)cuts.push(t+as);
  if(bc)for(const [t] of bc.keys)cuts.push(t+bs);
  const knots=[...new Set(cuts)].sort((a,b)=>a-b);
  const pair={a:A.id,b:B.id,bKind:B.kind};
  const radius=(q,c)=>c?Math.max(...q.corners.map(p=>{
    const d=sub(p,c.pivot);return Math.hypot(d[0],d[1]);
  })):0;
  const rA=radius(A,ac),rB=radius(B,bc);
  const ta=t=>at(ac,as,t),tb=t=>at(bc,bs,t);
  const solid=(role,draft,p)=>model(role,draft,p?.pivot);
  const pairGeometry=t=>[solid(A,ta(t),ac),solid(B,tb(t),bc)];
  function collision(t,span){
    const gap=Math.max(...sats(...pairGeometry(t)).map(x=>x.gap));
    return {state:'blocked',reason:'envelopeOverlap',...pair,atMs:t,spanMs:span,axisGapM:gap};
  }
  function test(l,h,depth){
    work.spend();
    const al=ta(l),ah=ta(h),bl=tb(l),bh=tb(h);
    if(al.yaw===ah.yaw&&bl.yaw===bh.yaw){
      const f=linearSweep(solid(A,al,ac),solid(B,bl,bc),solid(A,ah,ac),solid(B,bh,bc));
      if(!f)return {state:'certified'};
      const times=f.map(t=>l+(h-l)*t);
      return collision((times[0]+times[1])/2,times);
    }
    const mid=(l+h)/2,[a,b]=pairGeometry(mid), s=sats(a,b);
    // Endpoints are checked as well; contact without positive volume is
    // allowed under the modeled numerical tolerance, not declared all-clear.
    for(const t of [l,mid,h]){
      const q=t===mid?s:sats(...pairGeometry(t));
      if(q.every(x=>x.gap < -E))return collision(t,[l,h]);
    }
    const dtA=mul(sub(ah.pos,al.pos),.5),dtB=mul(sub(bh.pos,bl.pos),.5);
    const arcA=rA*angleArc((ah.yaw-al.yaw)/2),arcB=rB*angleArc((bh.yaw-bl.yaw)/2);
    // Relative translation, not two translations summed in opposite
    // conservative directions. The actors may move together exactly.
    const delta=sub(dtA,dtB);
    if(s.some(q=>q.gap-Math.abs(dot(delta,q.u))-
      (q.u[2]===0?arcA+arcB:0)>=-E))return {state:'certified'};
    if(depth>=c.maxDepth||h-l<VE)return {state:'unproven',reason:'rotationEnclosure',...pair,spanMs:[l,h]};
    const left=test(l,mid,depth+1);
    if(left.state==='blocked')return left;
    const right=test(mid,h,depth+1);
    if(right.state==='blocked')return right;
    return left.state==='unproven'?left:right;
  }
  let unknown=null;
  for(let i=1;i<knots.length;i++){
    const r=test(knots[i-1],knots[i],0);
    if(r.state==='blocked')return r;
    if(r.state==='unproven'&&unknown===null)unknown=r;
  }
  return unknown??{state:'certified'};
}

export function install({GtaError}){
  const layout=layoutInstall({GtaError}).globals.setLayout, recipes=new WeakMap();
  const need=(x,why)=>{if(!x)throw new GtaError('cueWeave: '+why);};
  const fields=(o,ks,label)=>need(obj(o)&&Object.keys(o).every(k=>ks.includes(k)),'invalid '+label+' fields');
  function keys(o,min,max,label){
    const l=obj(o)?Object.keys(o):[];
    need(obj(o)&&finite(l.length,min,max)&&l.every(tag)&&new Set(l.map(k=>k.toLowerCase())).size===l.length,label+' needs '+min+'–'+max+' distinct names');
    return l;
  }
  function context(input,args){
    const source=copy(input,need),b=copy(args,need);
    fields(b,['anchor','durationMs','cues','links','clearanceM','limits'],'brief');
    const {anchor,durationMs,cues,links=[],limits={}}=b;
    fields(limits,['maxDepth','maxWork'],'limits');
    const {maxDepth=9,maxWork=16000}=limits, frame=layout.plan(source);
    const clearanceM=b.clearanceM===undefined?frame.clearanceM:b.clearanceM;
    need(int(durationMs,100,120000)&&int(maxDepth,0,12)&&int(maxWork,1,60000)&&
      finite(clearanceM,frame.clearanceM,30),'invalid duration, clearance or work limits');
    need(typeof anchor==='string'&&own(frame.anchors,anchor),'choose a named stage anchor');
    if(!frame.ok)return {stop:status('blocked',{draft:null,reason:'invalidLayout',conflicts:frame.conflicts})};
    const base=frame.anchors[anchor], names=Object.keys(frame.marks), sourceProps=source.props;
    const local=p=>spin(sub(p,base.pos),-base.yawDeg);
    const world=p=>sum(base.pos,spin(p,base.yawDeg));
    const pad=clearanceM/2;
    const props=Object.fromEntries(names.map(k=>{
      const q=frame.marks[k];return [k,shape(k,'prop',local(q.pos),q.headingDeg-base.yawDeg,q.box.min,q.box.max,pad)];
    }));
    const root=new Map();
    for(const k of names){
      let n=k;while(sourceProps[n].on!==undefined)n=sourceProps[n].on;
      root.set(k,n);
    }
    const owned=new Map();
    const tasks=keys(cues,1,5,'cues').map(k=>{
      const q=cues[k];fields(q,['roots','pivot','startsMs','keys'],k);
      const {roots,pivot=anchor,startsMs,keys:K}=q;
      need(Array.isArray(roots)&&finite(roots.length,1,8)&&roots.every(x=>typeof x==='string'&&root.get(x)===x)&&
        new Set(roots).size===roots.length&&typeof pivot==='string'&&own(frame.anchors,pivot),
        k+' needs distinct top-level prop roots and a known pivot anchor');
      const moving=names.filter(r=>roots.includes(root.get(r))).map(r=>{
        need(!owned.has(r),r+' cannot belong to multiple cue stacks');owned.set(r,k);return props[r];
      });
      need(Array.isArray(K)&&finite(K.length,2,12),'supply 2–12 motion keys for '+k);
      let last=-1, changed=false;
      for(const row of K){
        need(Array.isArray(row)&&row.length===3&&int(row[0],0,durationMs)&&row[0]>last&&
          vec(row[1],3,100)&&finite(row[2],-540,540),k+' invalid motion key');
        last=row[0];
        changed ||= row[2]!==0||row[1].some(x=>x!==0);
      }
      need(K[0][0]===0&&K[0][1].every(x=>x===0)&&K[0][2]===0&&changed,k+' needs motion from the exact authored starting pose');
      need(Array.isArray(startsMs)&&finite(startsMs.length,1,10)&&startsMs.every(t=>int(t,0,durationMs-last))&&
        new Set(startsMs).size===startsMs.length,k+' needs 1–10 distinct starts whose cue fits inside the shot');
      return {id:k,moving,pivot:local(frame.anchors[pivot].pos),startsMs,keys:K,usesMs:last};
    });
    need(owned.size<=18,'at most 18 prop boxes may be controlled across cues');
    const fixed=[...names.filter(k=>!owned.has(k)).map(k=>props[k]),...Object.entries(source.keepOut??{}).map(([k,q])=>{
      const f=q.anchor===undefined?null:frame.anchors[q.anchor];
      const p=f?sum(f.pos,spin(q.offset,f.yawDeg)):q.pos;
      const yaw=(f?.yawDeg??0)+(q.yawDeg??0);
      return shape(k,'keepOut',local(p),yaw-base.yawDeg,q.box.min,q.box.max,pad);
    })];
    const byId=Object.fromEntries(tasks.map(t=>[t.id,t]));
    need(Array.isArray(links)&&links.length<=16,'supply at most 16 timing links');
    const linked=links.map(q=>{
      fields(q,['before','after','minGapMs','maxGapMs'],'timing link');
      const {before,after,minGapMs=0,maxGapMs=durationMs}=q;
      need(typeof before==='string'&&own(byId,before)&&typeof after==='string'&&own(byId,after)&&before!==after&&
        int(minGapMs,-durationMs,durationMs)&&int(maxGapMs,minGapMs,durationMs),'invalid timing link names or gap');
      return {before,after,minGapMs,maxGapMs};
    });
    return {props,fixed,tasks,byId,linked,clearanceM,pad,maxDepth,maxWork,durationMs,world,base,owned};
  }
  function work(limit){
    return {used:0,spend(){
      if(this.used>=limit)throw budgetHit;
      this.used++;
    }};
  }
  function dependency(c,start){
    for(const q of c.linked){
      if(!own(start,q.before)||!own(start,q.after))continue;
      const gap=start[q.after]-(start[q.before]+c.byId[q.before].usesMs);
      if(gap<q.minGapMs||gap>q.maxGapMs)return {state:'blocked',reason:'timingLink',...q,gapMs:gap};
    }
    return {state:'certified'};
  }
  function collisionGroup(c,a,as,b,bs,w){
    let unknown=null;
    for(const A of a.moving)for(const B of b?.moving??c.fixed){
      const r=roomTest(c,A,a,as,B,b,bs,w);
      if(r.state==='blocked')return r;
      if(r.state==='unproven'&&unknown===null)unknown=r;
    }
    return unknown??{state:'certified'};
  }
  function plan(input,brief){
    const c=context(input,brief);
    if(c.stop)return c.stop;
    const w=work(c.maxWork), cache=new Map(), starts=Object.create(null), diagnostics=[];
    let uncertain=0,tested=0;
    function saved(key,f){
      if(!cache.has(key))cache.set(key,f());
      return cache.get(key);
    }
    function each(i){
      if(i===c.tasks.length)return {...starts};
      const a=c.tasks[i];
      for(const t of a.startsMs){
        w.spend();tested++;starts[a.id]=t;
        let failure=dependency(c,starts), unknown=null;
        if(failure.state!=='blocked'){
          const r=saved(a.id+'@'+t,()=>collisionGroup(c,a,t,null,0,w));
          if(r.state==='blocked')failure=r;
          else if(r.state==='unproven')unknown=r;
        }
        if(failure.state!=='blocked')for(const b of c.tasks.slice(0,i)){
          const u=starts[b.id], r=saved(a.id+'@'+t+'|'+b.id+'@'+u,()=>collisionGroup(c,a,t,b,u,w));
          if(r.state==='blocked'){failure=r;break;}
          if(r.state==='unproven'&&unknown===null)unknown=r;
        }
        if(failure.state==='blocked'||unknown){
          if(failure.state!=='blocked')uncertain++;
          if(diagnostics.length<8)diagnostics.push({candidate:{...starts},...(failure.state==='blocked'?failure:unknown)});
        }else{
          const answer=each(i+1);
          if(answer)return answer;
        }
        delete starts[a.id];
      }
      return null;
    }
    try{
      const answer=each(0);
      if(answer){
        const p=status('planned',{draft:{startsMs:answer},startsMs:answer,clearanceM:c.clearanceM,
          firstByPreference:uncertain===0,uncertain,diagnostics,tested,work:w.used});
        recipes.set(p,{c,answer:{...answer}});
        return p;
      }
    }catch(e){
      if(e!==budgetHit)throw e;
      return status('inconclusive',{draft:null,reason:'searchBudget',uncertain,diagnostics,tested,work:w.used});
    }
    return status(uncertain?'inconclusive':'blocked',
      {draft:null,reason:uncertain?'rotationUnproven':'noOfferedSchedule',uncertain,diagnostics,tested,work:w.used});
  }
  function check(input,brief,draft){
    const c=context(input,brief);
    if(c.stop)return c.stop;
    const d=copy(draft,need);
    fields(d,['startsMs'],'draft');fields(d.startsMs,c.tasks.map(t=>t.id),'startsMs');
    const s=d.startsMs;
    need(c.tasks.every(t=>t.startsMs.includes(s[t.id])),'each cue needs one of its offered start times');
    const dep=dependency(c,s);
    if(dep.state==='blocked')return status('blocked',{startsMs:s,failure:dep,work:0});
    const w=work(c.maxWork);
    let unknown=null;
    try{
      for(const [i,a] of c.tasks.entries())for(const b of [null,...c.tasks.slice(0,i)]){
        const r=collisionGroup(c,a,s[a.id],b,b?s[b.id]:0,w);
        if(r.state==='blocked')return status('blocked',{startsMs:s,failure:r,work:w.used});
        if(r.state==='unproven'&&unknown===null)unknown=r;
      }
    }catch(e){
      if(e!==budgetHit)throw e;
      return status('inconclusive',{startsMs:s,reason:'searchBudget',work:w.used});
    }
    return status(unknown?'inconclusive':'checked',{startsMs:s,failure:unknown,work:w.used});
  }
  function sample(p,t){
    const d=recipes.get(p);
    need(!!d,'use the original certified cueWeave plan in this invocation');
    const {c,answer}=d;
    need(finite(t,0,c.durationMs),'sample outside the authored shot');
    const phases={}, poses={};
    for(const q of Object.values(c.props)){
      const id=c.owned.get(q.id), action=id===undefined?null:c.byId[id], start=action?answer[id]:0;
      const p=model(q,at(action,start,t),action?.pivot);
      poses[q.id]={pos:c.world(p.pos),rotDeg:[0,0,c.base.yawDeg+p.yaw]};
      if(action){
        const u=t-start;
        if(u<0)phases[id]='waiting';
        else if(u>=action.usesMs)phases[id]='held';
        else{
          const n=action.keys.findIndex(k=>k[0]>u), a=action.keys[n-1],b=action.keys[n];
          phases[id]=a[2]===b[2]&&a[1].every((v,k)=>v===b[1][k])?'cueHold':'moving';
        }
      }
    }
    return status('modeled',{atMs:t,poses,phases});
  }
  return {globals:{cueWeave:{plan,check,at:sample}}};
}
