// Geometric camera composition over authored tracks. No control, visibility,
// raw image, game observation, or optical claims.
import {isProxy} from 'node:util/types';
import {axesFromRotation,obbCorners} from './spatial.mjs';

const tags=['cinematography','virtual camera','continuous framing','pan tilt','composition','moving cast','offline'];
const demo='const b={durationS:2,eye:{pos:[0,0,1.3]},subjects:{lead:{keys:[[0,[-2,5,1.3]],[1,[0,5,1.3]],[2,[2,5,1.3]]],min:[-.25,-.2,-.6],max:[.25,.2,.6]}},presets:{lead:{weights:{lead:1}}},fovs:[30,44],beats:{walk:{fromS:0,toS:2,subjects:["lead"],safe:[.2,.15,.8,.85]}}};';
export const api=[
  {name:'framingFollow.plan',sig:'framingFollow.plan({durationS,eye,subjects,presets,fovs,beats,aspect?,nearM?,farM?,limits?})',tags,
    returns:'{state:"planned"|"blocked"|"inconclusive",draft,fov,choices,stats,visualConfirmed:null,executed:false}',
    summary:'Offline. Choose the narrowest offered fixed lens with a certified authored sequence of normalized camera aim presets. Keep every modeled moving box corner inside each beat’s safe frame and enforce pan and tilt rate limits continuously. Counts uncertain intervals separately; no mesh occlusion, pixels or runtime camera control.',
    example:demo+'return framingFollow.plan(b);'},
  {name:'framingFollow.audit',sig:'framingFollow.audit(brief,{fov,aims})',tags,
    returns:'{state:"checked"|"blocked"|"inconclusive",fov,failure,work,visualConfirmed:null}',
    summary:'Offline. Rebuild and recheck all between-key framing/rate constraints for portable fixed-lens and aim choices. Refuses changed, unsupported or unverifiable candidate schedules rather than trusting a prior report.',
    example:demo+'const p=framingFollow.plan(b);return framingFollow.audit(b,p.draft);'},
  {name:'framingFollow.at',sig:'framingFollow.at(original,atS)',tags,
    returns:'{state:"modeled",view:{pos,rotDeg,fov},aspect,aim,active,executed:false,visualConfirmed:null}',
    summary:'Offline. Sample the normalized aim trajectory of an original successful plan in this invocation. Produces a separate preview view in world degrees and metres, not an executable camera command.',
    example:demo+'const p=framingFollow.plan(b);return framingFollow.at(p,1);'},
];

const rad=Math.PI/180, E=1e-8, NUM=1e-11, budgetHit=Symbol('framingFollow work');
const evidence={source:'supplied',executed:false,visualConfirmed:null,worldClearance:null};
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const own=(o,k)=>Object.hasOwn(o,k);
const finite=(x,l,h)=>Number.isFinite(x)&&x>=l&&x<=h;
const tag=x=>typeof x==='string'&&/^[A-Za-z][\w-]{0,31}$/.test(x)&&!(x in Object.prototype)&&x!=='then';
const vec=(x,k,cap)=>Array.isArray(x)&&x.length===k&&x.every(y=>finite(y,-cap,cap));
const sum=(a,b)=>a.map((v,k)=>v+b[k]);
const sub=(a,b)=>a.map((v,k)=>v-b[k]);
const mul=(a,f)=>a.map(v=>v*f);
const norm=a=>Math.hypot(...a);
const dot=(a,b)=>a.reduce((s,v,k)=>s+v*b[k],0);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const clamp=(x,l,h)=>Math.max(l,Math.min(h,x));
const interp=(a,b,u)=>sum(a,mul(sub(b,a),u));
const status=(state,x={})=>({...evidence,state,...x});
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
function at(keys,t){
  if(keys.length===1)return keys[0][1];
  const i=keys.findIndex(q=>q[0]>=t);
  if(i<=0)return keys[0][1];
  const [tb,b]=keys[i], [ta,a]=keys[i-1];
  return interp(a,b,(t-ta)/(tb-ta));
}
function minimum(a,d,lo,hi){
  const q=dot(d,d);
  const u=q?clamp(-dot(a,d)/q,lo,hi):lo;
  return {u,len:norm(sum(a,mul(d,u)))};
}
function basis([x,y,z]){
  const h=Math.hypot(x,y), pitch=Math.atan2(z,h)/rad,yaw=Math.atan2(-x,y)/rad;
  return {rotDeg:[pitch,0,yaw],...axesFromRotation([pitch,0,yaw])};
}
function constraints(safe,tx,ty,nearM,farM){
  const [l,h,r,b]=safe;
  // Plane tests apply to [right,forward,up] camera coordinates. Depth
  // is kept positive separately, so screen division never certifies it.
  return [
    {edge:'near',axis:[0,1,0],c:-nearM},{edge:'far',axis:[0,-1,0],c:farM},
    {edge:'left',axis:[1,-(l-.5)*2*tx,0],c:0},{edge:'right',axis:[-1,(r-.5)*2*tx,0],c:0},
    {edge:'top',axis:[0,(.5-h)*2*ty,-1],c:0},{edge:'bottom',axis:[0,-(.5-b)*2*ty,1],c:0},
  ];
}
function analyze(c,segment,A,B,lens,work){
  const {lo:t0,hi:t1,eye0,eye1}=segment, dt=t1-t0;
  const F0=sub(A,eye0), F1=sub(B,eye1), D=sub(F1,F0), V=mul(D,1/dt);
  const F=u=>sum(F0,mul(D,u)), theta=Math.abs(F0[0]*V[1]-F0[1]*V[0]);
  const tiltNumerator=([x,y,z])=>(x*x+y*y)*V[2]-z*(x*V[0]+y*V[1]);
  const angular=norm(cross(F0,V));
  const ty=Math.tan(lens*rad/2),tx=ty*c.aspect;
  const targets=segment.review.map(q=>({...q,planes:constraints(q.safe,tx,ty,c.nearM,c.farM)}));
  const time=u=>u===0?t0:u===1?t1:t0+u*dt;
  const failure=(reason,u,x={})=>({state:'blocked',reason,atS:time(u),...x});
  function verify(lo,hi,depth){
    work.spend();
    const H=minimum(F0.slice(0,2),D.slice(0,2),lo,hi), L=minimum(F0,D,lo,hi);
    if(H.len<c.headingM-E)return failure('aimPole',H.u,{horizontalM:H.len,limitM:c.headingM});
    if(L.len<c.aimM-E)return failure('aimRange',L.u,{rangeM:L.len,limitM:c.aimM});
    const pan=theta/(H.len*H.len);
    if(pan>c.panRate+NUM)return failure('panRate',H.u,{actualDegS:pan/rad,limitDegS:c.panRate/rad});
    const mid=(lo+hi)/2, half=(hi-lo)*dt/2;
    const minL2=L.len*L.len;
    const tilt=Math.max(Math.abs(tiltNumerator(F(lo))),Math.abs(tiltNumerator(F(hi))))/(H.len*minL2);
    const forwards=Math.min(2,angular/minL2*half), rights=Math.min(2,pan*half), upward=Math.min(2,rights+forwards);
    let unknown=tilt>c.tiltRate+NUM;
    const samples=[lo,mid,hi].map(u=>[u,F(u),basis(F(u))]);
    for(const [u,f] of samples){
      const xy=Math.hypot(f[0],f[1]), r=Math.abs(tiltNumerator(f))/(xy*dot(f,f));
      if(r>c.tiltRate+NUM)return failure('tiltRate',u,{actualDegS:r/rad,limitDegS:c.tiltRate/rad});
    }
    for(const q of targets){
      for(const [u,,s] of samples){
        const p=interp(q.r0,q.r1,u), v=[dot(p,s.right),dot(p,s.forward),dot(p,s.up)];
        const spread=norm(sub(q.r1,q.r0))*(hi-lo)/2, R=norm(p);
        for(const plane of q.planes){
          const h=dot(v,plane.axis)+plane.c;
          if(h < -E)return failure('frame',u,{beat:q.beat,subject:q.id,corner:q.corner,edge:plane.edge,
            planeSlackM:h,uv:v[1]>0?[.5+v[0]/(2*tx*v[1]),.5-v[2]/(2*ty*v[1])]:null});
          if(u===mid){
            const pad=dot(plane.axis.map(Math.abs),[spread+rights*R,spread+forwards*R,spread+upward*R]);
            if(h-pad < -E)unknown=true;
          }
        }
      }
    }
    if(!unknown)return {state:'certified'};
    if(depth>=c.maxDepth)return {state:'unproven',reason:'enclosure',span:[time(lo),time(hi)]};
    const a=verify(lo,mid,depth+1);
    if(a.state==='blocked')return a;
    const b=verify(mid,hi,depth+1);
    if(b.state==='blocked')return b;
    return a.state==='unproven'?a:b;
  }
  return verify(0,1,0);
}

export function install({GtaError}){
  const saved=new WeakMap();
  const need=(x,why)=>{if(!x)throw new GtaError('framingFollow: '+why);};
  const fields=(o,ks,label)=>need(obj(o)&&Object.keys(o).every(k=>ks.includes(k)),'invalid '+label+' fields');
  function names(o,min,max,label){
    const l=obj(o)?Object.keys(o):[];
    need(obj(o)&&finite(l.length,min,max)&&l.every(tag)&&new Set(l.map(k=>k.toLowerCase())).size===l.length,label+' needs '+min+'–'+max+' distinct names');
    return l;
  }
  function context(input){
    const b=copy(input,need);
    fields(b,['durationS','eye','subjects','presets','fovs','beats','aspect','nearM','farM','limits'],'brief');
    const {durationS,eye,subjects,presets,fovs,beats,aspect=16/9,nearM=.08,farM=300,limits={}}=b;
    fields(limits,['panDegS','tiltDegS','headingM','aimM','maxDepth','maxWork'],'limits');
    const {panDegS=62,tiltDegS=50,headingM=.04,aimM=.15,maxDepth=6,maxWork=16000}=limits;
    need(finite(durationS,.05,120)&&finite(aspect,.25,4)&&finite(nearM,.04,10)&&finite(farM,nearM+.01,8000)&&
      finite(panDegS,.05,500)&&finite(tiltDegS,.05,500)&&finite(headingM,.01,5)&&finite(aimM,.03,10)&&
      Number.isInteger(maxDepth)&&finite(maxDepth,0,10)&&Number.isInteger(maxWork)&&finite(maxWork,1,60000),
      'invalid duration, projection or rate/search limits');
    need(Array.isArray(fovs)&&finite(fovs.length,1,6)&&fovs.every((x,i)=>finite(x,10,130)&&(i===0||x-fovs[i-1]>=.01)),
      'supply 1–6 ascending, distinct offered vertical FOV values');
    function keys({pos,keys},label){
      need((pos===undefined)!==(keys===undefined),label+' needs either pos or keys');
      if(pos!==undefined){need(vec(pos,3,5000),label+' invalid static position');return [[0,pos]];}
      need(Array.isArray(keys)&&finite(keys.length,2,16)&&keys[0]?.[0]===0&&keys.at(-1)?.[0]===durationS,
        label+' track needs 2–16 keys spanning 0 through durationS');
      let last=-1;
      for(const row of keys){
        need(Array.isArray(row)&&row.length===2&&finite(row[0],0,durationS)&&row[0]>last&&vec(row[1],3,5000),label+' invalid position key');
        last=row[0];
      }
      return keys;
    }
    fields(eye,['pos','keys'],'eye');
    const camera=keys(eye,'eye');
    const subject=Object.fromEntries(names(subjects,1,5,'subjects').map(k=>{
      const q=subjects[k];fields(q,['pos','keys','rotDeg','min','max'],k);
      const {rotDeg=[0,0,0],min,max}=q;
      need(vec(rotDeg,3,3600)&&vec(min,3,40)&&vec(max,3,40)&&min.every((x,i)=>max[i]-x>=.005),k+' invalid fixed proxy box');
      const corners=obbCorners({pos:[0,0,0],...axesFromRotation(rotDeg)},min,max);
      const center=mul(corners.reduce(sum,[0,0,0]),1/8);
      return [k,{keys:keys(q,k),corners,center}];
    }));
    const choices=names(presets,1,6,'presets').map(k=>{
      const p=presets[k];fields(p,['weights','offset'],k);
      const {weights,offset=[0,0,0]}=p;
      const names=obj(weights)?Object.keys(weights):[];
      need(names.length>0&&names.length<=5&&names.every(s=>own(subject,s)&&finite(weights[s],.001,40))&&vec(offset,3,30),
        k+' needs positive named subject weights and a bounded world aim offset');
      const total=names.reduce((s,n)=>s+weights[n],0);
      return {id:k,weights:names.map(n=>[n,weights[n]/total]),offset};
    });
    const defined=names(beats,1,10,'beats').map(k=>{
      const q=beats[k];fields(q,['fromS','toS','subjects','safe'],k);
      const {fromS,toS,subjects:s,safe=[.05,.05,.95,.95]}=q;
      need(finite(fromS,0,durationS)&&finite(toS,fromS+.005,durationS)&&Array.isArray(s)&&finite(s.length,1,5)&&
        s.every(k=>typeof k==='string'&&own(subject,k))&&new Set(s).size===s.length&&
        vec(safe,4,1)&&safe.every(x=>x>=0)&&safe[2]-safe[0]>=.01&&safe[3]-safe[1]>=.01,
        k+' invalid beat span, watch roles or safe rectangle');
      return {id:k,fromS,toS,roles:s,safe};
    });
    const times=[...new Set([0,durationS,...camera.map(k=>k[0]),...Object.values(subject).flatMap(s=>s.keys.map(k=>k[0])),
      ...defined.flatMap(b=>[b.fromS,b.toS])])].sort((a,b)=>a-b);
    need(times.length<=44&&times.every((t,i)=>!i||t-times[i-1]>=.001-NUM),'at most 44 merged knots, each at least 1 ms apart');
    function aim(p,t){
      return p.weights.reduce((s,[id,w])=>sum(s,mul(sum(at(subject[id].keys,t),subject[id].center),w)),p.offset);
    }
    const nodes=times.map(t=>choices.map(s=>aim(s,t)));
    const segments=times.slice(1).map((hi,i)=>{
      const lo=times[i],eye0=at(camera,lo),eye1=at(camera,hi);
      const active=defined.filter(b=>b.fromS<hi&&b.toS>lo);
      const review=active.flatMap(b=>b.roles.flatMap(id=>{
        const m=subject[id],U=sub(at(m.keys,lo),eye0),V=sub(at(m.keys,hi),eye1);
        return m.corners.map((q,corner)=>({beat:b.id,id,corner,safe:b.safe,r0:sum(U,q),r1:sum(V,q)}));
      }));
      return {lo,hi,eye0,eye1,review};
    });
    return {nodes,segments,times,choices,fovs,aspect,nearM,farM,headingM,aimM,maxDepth,maxWork,
      panRate:panDegS*rad,tiltRate:tiltDegS*rad,defined,durationS,camera};
  }
  function work(limit){
    return {used:0,spend(){
      if(this.used>=limit)throw budgetHit;
      this.used++;
    }};
  }
  const score=(a,b)=>a.switches-b.switches||a.preference-b.preference;
  function plan(input){
    const c=context(input), w=work(c.maxWork), stats=[], diagnostics=[];
    let narrowerUnproven=false;
    try{
      for(const fov of c.fovs){
        const options=c.choices.length;
        let explored=0,unproven=0;
        let accepted=Array.from({length:options},(_,i)=>({switches:0,preference:i,aims:[i]})),
          maybe=Array(options).fill(true);
        for(const [k,segment] of c.segments.entries()){
          const next=Array(options).fill(null), tentative=Array(options).fill(false);
          for(let a=0;a<options;a++)if(maybe[a])for(let b=0;b<options;b++){
            const r=analyze(c,segment,c.nodes[k][a],c.nodes[k+1][b],fov,w);
            explored++;
            if(r.state==='blocked'){
              if(diagnostics.length<8)diagnostics.push({fov,segment:k,from:c.choices[a].id,to:c.choices[b].id,...r});
              continue;
            }
            tentative[b]=true;
            if(r.state==='unproven'){unproven++;continue;}
            if(!accepted[a])continue;
            const candidate={switches:accepted[a].switches+(a===b?0:1),preference:accepted[a].preference+b,aims:[...accepted[a].aims,b]};
            if(next[b]===null||score(candidate,next[b])<0)next[b]=candidate;
          }
          accepted=next;maybe=tentative;
          if(!maybe.some(Boolean))break;
        }
        const best=accepted.filter(Boolean).sort(score)[0];
        stats.push({fov,explored,unproven,state:best?'certified':maybe.some(Boolean)?'unproven':'blocked'});
        if(best){
          const result=status('planned',{fov,draft:{fov,aims:best.aims.map(i=>c.choices[i].id)},
            choices:best.aims.map((o,i)=>({atS:c.times[i],preset:c.choices[o].id})),
            switches:best.switches,objectiveProven:unproven===0,narrowerUnproven,
            stats,diagnostics,work:w.used});
          saved.set(result,{c,selected:[...best.aims],fov});
          return result;
        }
        narrowerUnproven ||= maybe.some(Boolean);
      }
    }catch(e){
      if(e!==budgetHit)throw e;
      return status('inconclusive',{draft:null,reason:'searchBudget',stats,diagnostics,work:w.used});
    }
    return status(narrowerUnproven?'inconclusive':'blocked',
      {draft:null,reason:narrowerUnproven?'enclosureUnproven':'noOfferedFraming',stats,diagnostics,work:w.used});
  }
  function audit(input,draft){
    const c=context(input), b=copy(draft,need);
    fields(b,['fov','aims'],'draft');
    const {fov,aims}=b;
    need(c.fovs.includes(fov)&&Array.isArray(aims)&&aims.length===c.times.length,'draft needs an offered lens and one choice per merged knot');
    const pick=aims.map(k=>{
      const i=c.choices.findIndex(x=>x.id===k);
      need(i>=0,'unknown aim preset '+k);
      return i;
    });
    const w=work(c.maxWork);
    let unresolved=null;
    try{
      for(const [i,s] of c.segments.entries()){
        const r=analyze(c,s,c.nodes[i][pick[i]],c.nodes[i+1][pick[i+1]],fov,w);
        if(r.state==='blocked')return status('blocked',{fov,failure:{segment:i,...r},work:w.used});
        if(r.state==='unproven'&&unresolved===null)unresolved={segment:i,...r};
      }
    }catch(e){
      if(e!==budgetHit)throw e;
      return status('inconclusive',{fov,reason:'searchBudget',work:w.used});
    }
    return status(unresolved?'inconclusive':'checked',{fov,failure:unresolved,work:w.used});
  }
  function sample(p,t){
    const v=saved.get(p);
    need(!!v,'use a successful original framingFollow.plan in this invocation');
    const {c,selected,fov}=v;
    need(finite(t,0,c.durationS),'sample time outside scene');
    const A=c.times.map((time,i)=>[time,c.nodes[i][selected[i]]]),aim=at(A,t),pos=at(c.camera,t);
    const rotDeg=basis(sub(aim,pos)).rotDeg;
    return status('modeled',{atS:t,view:{pos,rotDeg,fov},aspect:c.aspect,aim,
      active:c.defined.filter(q=>q.fromS<=t&&q.toS>=t).map(q=>q.id)});
  }
  return {globals:{framingFollow:{plan,audit,at:sample}}};
}
