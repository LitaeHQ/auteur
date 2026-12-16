// Author an offline focus pull with a fixed optical axis and caller-supplied depth bounds.
// All output is an ideal-lens design, never a camera command or evidence of game blur.
import {axesFromRotation,obbCorners} from './spatial.mjs';

const tags=['focus','rack focus','focus pull','depth of field','bokeh','lens','creative planning'];
const example='const d=focus.plan({durationS:4,camera:{pos:[0,0,1.2],target:[0,1,1.2]},lens:{focalMm:50,fNumbers:[8,2],minM:1,maxM:20,maxPullPerS:.25,startM:2},subjects:{label:{depthM:[1.98,2.02]},performer:{depthM:[6.8,7.2]}},beats:[{id:"label",fromS:0,toS:1,goals:{label:{maxBlurUm:25},performer:{minBlurUm:150}}},{id:"performer",fromS:3,toS:4,goals:{label:{minBlurUm:150},performer:{maxBlurUm:25}}}]});';
export const api=[{
  name:'focus.plan',sig:'focus.plan({durationS,camera:{pos,target},lens:{focalMm,fNumbers,minM,maxM,maxPullPerS,startM?,endM?},subjects,beats})',
  returns:'{state:"planned"|"blocked"|"unresolved",source:"authored-ideal-lens",fNumber?,keys?,beats?,candidates?,executed:false,visualConfirmed:null,runtimeFocus:null}',
  required:['state','source','visualConfirmed'],
  tags,example:example+'return d',
  summary:'Offline. Design an ideal-lens focus pull with a fixed optical axis. Test aperture alternatives in order; hold specified subjects sharp or soft across their complete supplied axial depths, while honoring focus range, rate, timing and optional start/end. Use setLayout marks’ boxes, static depth ranges, or explicit per-beat envelopes. No renderer, lens setter, camera change, or evidence the game supports focus. See docs/focus-design.md.',
},{
  name:'focus.sample',sig:'focus.sample(originalPlan,[atS,...])',
  returns:'{state:"predicted",frames:[{atS,distanceM,active,roles}],executed:false,visualConfirmed:null,runtimeFocus:null}',
  required:['state','frames','visualConfirmed'],
  tags,example:example+'return focus.sample(d,[0,1,2,3,4])',
  summary:'Offline. Interpolate the original focus.plan on the same invocation, and report modeled blur bounds for every active beat role. Times in unconstrained gaps have no depth result. Model values are not pixels or visual evidence.',
}];

const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const named=x=>typeof x==='string'&&/^[a-z][\w-]{0,31}$/i.test(x)&&!(x in Object.prototype)&&x!=='then';
const num=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const count=(a,lo,hi)=>Array.isArray(a)&&a.length>=lo&&a.length<=hi;
const tuple=(a,n,lo,hi)=>Array.isArray(a)&&a.length===n&&[...a].every(x=>num(x,lo,hi));
const sub=(a,b)=>a.map((x,i)=>x-b[i]);
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
const pad=1e-12;
const publicFlags={source:'authored-ideal-lens',executed:false,visualConfirmed:null,runtimeFocus:null};
const limits='Fixed authored axis and ideal thin lens; no focus breathing, lens effects, framing, occlusion, pixels, actual focus control, or validation of supplied depths.';
const closest=(x,[lo,hi])=>Math.max(lo,Math.min(x,hi));

function combine(xs) {
  const out=[];
  for(const [a,b] of xs.sort((x,y)=>x[0]-y[0])) {
    if(a>b) continue;
    if(out.length&&a<=out.at(-1)[1]) out.at(-1)[1]=Math.max(out.at(-1)[1],b);
    else out.push([a,b]);
  }
  return out;
}
function intersect(a,b) {
  const hits=[];
  for(const x of a) for(const y of b) {
    const lo=Math.max(x[0],y[0]),hi=Math.min(x[1],y[1]);
    if(lo<=hi) hits.push([lo,hi]);
  }
  return combine(hits);
}
const expand=(xs,d)=>combine(xs.map(([lo,hi])=>[lo-d,hi+d]));
function travelTime(xs,ys,rate) {
  const gap=Math.min(...xs.flatMap(([a,b])=>ys.map(([c,d])=>Math.max(0,c-b,a-d))));
  return rate>0?gap/rate:null;
}
function nearest(xs,x) {
  let best;
  for(const band of xs) {
    const y=closest(x,band);
    if(best===undefined||Math.abs(x-y)<Math.abs(x-best)) best=y;
  }
  return best;
}

// Ideal geometric blur circle in micrometres, for reciprocal setting u=1/(focus_m-focal_m):
// signed c(D,u) = (focal_mm^2 / N) * ((1-focal_m/D)*u - 1/D).
// For D>focal_m, c is increasing in both D and u. Test the nearer/farther endpoints;
// a lower magnitude bound on the entire interval admits two disjoint branches.
function optics(focalMm,fNumber) {
  const fm=focalMm/1000,k=focalMm*focalMm/fNumber;
  const uFor=(d,c)=>(1+c/k*d)/(d-fm);
  const cFor=(d,u)=>k*((1-fm/d)*u-1/d);
  function range([near,far], min, max) {
    const soft=min>0?[[-Infinity,uFor(far,-min)],[uFor(near,min),Infinity]]:[[-Infinity,Infinity]];
    return max===undefined?soft:intersect(soft,[[uFor(near,-max),uFor(far,max)]]);
  }
  function blur([near,far],u) {
    const a=cFor(near,u), b=cFor(far,u);
    return [a<=0&&b>=0?0:Math.min(Math.abs(a),Math.abs(b)),Math.max(Math.abs(a),Math.abs(b))];
  }
  return {range,blur};
}

export function install({GtaError}) {
  const originals=new WeakMap();
  const need=(x,why)=>{if(!x) throw new GtaError('focus: '+why);};
  function fields(x,allowed,label) {
    need(plain(x)&&Object.keys(x).every(k=>allowed.includes(k)),label+' has unexpected fields or is not an object');
  }
  function names(x,max,label) {
    need(plain(x),label+' needs a named map');
    const ns=Object.keys(x);
    need(ns.length>=1&&ns.length<=max&&ns.every(named)&&new Set(ns.map(n=>n.toLowerCase())).size===ns.length,
      label+' needs 1..'+max+' distinct simple names');
    return ns.sort();
  }
  function vr(v,label,cap=100000) {
    need(tuple(v,3,-cap,cap),label+' needs three bounded finite numbers');
    return v;
  }
  function depth(d,label) {
    need(tuple(d,2,-1000,1000)&&d[0]<=d[1],label+' needs an ordered two-number depth range within ±1000 metres');
    return [...d];
  }
  function plan(input) {
    fields(input,['durationS','camera','lens','subjects','beats'],'plan');
    const {durationS,camera,lens,subjects,beats}=input;
    need(num(durationS,.05,120),'durationS must be 0.05..120 seconds');
    fields(camera,['pos','target'],'camera');
    const pos=vr(camera.pos,'camera pos'),dir=sub(vr(camera.target,'camera target'),pos), length=Math.hypot(...dir);
    need(length>1e-6,'camera target must differ from its position');
    const forward=dir.map(n=>n/length);
    fields(lens,['focalMm','fNumbers','minM','maxM','maxPullPerS','startM','endM'],'lens');
    const {focalMm,fNumbers,minM,maxM,maxPullPerS,startM,endM}=lens;
    need(num(focalMm,8,300),'focalMm must be 8..300');
    const fm=focalMm/1000,uOf=d=>1/(d-fm),dOf=u=>1/u+fm;
    need(num(minM,fm+.02,1000)&&num(maxM,minM,1000),'lens focus distances must be at least focal length plus 0.02 m and no more than 1000 m');
    need(count(fNumbers,1,8)&&[...fNumbers].every(x=>num(x,.7,64))&&new Set(fNumbers).size===fNumbers.length,
      'choose 1..8 distinct fNumbers from 0.7..64 in preferred order');
    need(num(maxPullPerS,0,100)&&[startM,endM].every(x=>x===undefined||num(x,minM,maxM)),
      'invalid startM, endM, or maxPullPerS (0..100 reciprocal metres per second)');
    const span=[uOf(maxM),uOf(minM)];
    const rangeOf=new Map();
    const beatIds=new Set(), depthUses=[];
    for(const role of names(subjects,8,'subjects')) {
      const row=subjects[role];
      need(plain(row),'invalid subject '+role);
      if(Object.hasOwn(row,'depthM')) {
        fields(row,['depthM'],role);const d=depth(row.depthM,role);
        rangeOf.set(role,()=>({d,source:'supplied-depth'}));
      } else if(Object.hasOwn(row,'beatDepths')) {
        fields(row,['beatDepths'],role);
        const ds=new Map(names(row.beatDepths,8,role+' beatDepths').map(id=>[id,depth(row.beatDepths[id],role+' '+id)]));
        depthUses.push([role,ds]);
        rangeOf.set(role,id=>({d:ds.get(id),source:'supplied-beat-envelope'}));
      } else {
        fields(row,['min','max','frame'],role);
        fields(row.frame,['pos','rot'],role+' box frame');
        const min=vr(row.min,role+' min',100), max=vr(row.max,role+' max',100);
        need(min.every((v,i)=>v<=max[i]),role+' box min must not exceed max');
        const frame={pos:vr(row.frame.pos,role+' frame pos'),...axesFromRotation(vr(row.frame.rot,role+' frame rot',360))};
        const cover=obbCorners(frame,min,max).map(p=>dot(sub(p,pos),forward));
        const d=[Math.min(...cover),Math.max(...cover)];
        rangeOf.set(role,()=>({d,source:'authored-oriented-box'}));
      }
    }
    need(count(beats,1,8),'supply 1..8 beats');
    let after=0;
    const B=[...beats].map(b=>{
      fields(b,['id','fromS','toS','goals'],'beat');
      const {id,fromS,toS,goals}=b;
      need(named(id)&&!beatIds.has(id.toLowerCase()),'duplicate or invalid beat id');
      beatIds.add(id.toLowerCase());
      need(num(fromS,after,durationS)&&num(toS,fromS+.02-pad,durationS),
        id+' needs ordered disjoint beats of at least 0.02 s, within the shot');
      after=toS;
      return {id,fromS,toS,roles:names(goals,8,id+' goals').map(role=>{
        need(rangeOf.has(role),'unknown role '+role+' in '+id);
        const g=goals[role];
        fields(g,['minBlurUm','maxBlurUm'],id+' '+role);
        const {minBlurUm=0,maxBlurUm}=g;
        need(num(minBlurUm,0,10000)&&(maxBlurUm!==undefined?num(maxBlurUm,minBlurUm,10000):minBlurUm>0),
          id+' '+role+' needs a non-vacuous ordered blur limit within 0..10000 µm');
        const {d,source}=rangeOf.get(role)(id);
        return {role,d,source,minBlurUm,maxBlurUm};
      })};
    });
    for(const [role,ds] of depthUses) for(const id of ds.keys())
      need(B.some(b=>b.id===id&&b.roles.some(g=>g.role===role)),role+' depth envelope supplied for unused beat '+id);
    const unresolved=B.flatMap(b=>b.roles.filter(g=>!g.d||g.d[0]<=fm+.001||g.d[1]>1000)
      .map(g=>({beat:b.id,role:g.role,reason:!g.d?'no-depth-envelope':'outside-forward-optical-domain'})));
    if(unresolved.length) return {...publicFlags,state:'unresolved',unresolved,limits};

    const home=startM===undefined?[span]:[[uOf(startM),uOf(startM)]];
    const end=endM===undefined?[span]:[[uOf(endM),uOf(endM)]];
    function solve(fNumber) {
      const {range,blur}=optics(focalMm,fNumber), clock=[];
      let reached=home, t=0;
      for(const b of B) {
        let admissible=[span];
        const perRole=b.roles.map(g=>intersect([span],range(g.d,g.minBlurUm,g.maxBlurUm)));
        for(const row of perRole) admissible=intersect(admissible,row);
        if(!admissible.length) return {fNumber,state:'blocked',reason:'optical-conflict',beat:b.id,
          impossibleAlone:b.roles.filter((_,i)=>!perRole[i].length).map(g=>g.role)};
        const availableS=b.fromS-t;
        const starts=intersect(admissible,expand(reached,maxPullPerS*availableS));
        if(!starts.length) return {fNumber,state:'blocked',reason:'slew-before-beat',beat:b.id,
          availableS,requiredS:travelTime(reached,admissible,maxPullPerS)};
        // Expansion stays inside each connected allowed band. A subject required soft never
        // crosses its sharp depth even if e.g. both edges of a long hold would be admissible.
        const delta=maxPullPerS*(b.toS-b.fromS);
        const ends=combine(admissible.flatMap(band=>intersect([band],expand(intersect(starts,[band]),delta))));
        clock.push({b,admissible,starts,ends,dt:availableS,delta});
        reached=ends;t=b.toS;
      }
      const lastGap=maxPullPerS*(durationS-t);
      const possibleEnd=intersect(end,expand(reached,lastGap));
      if(!possibleEnd.length) return {fNumber,state:'blocked',reason:'end-slew',beat:B.at(-1).id,
        availableS:durationS-t,requiredS:travelTime(reached,end,maxPullPerS)};

      // Deterministic witness, not a global aesthetic optimum. Anchor the free terminal
      // pose to the centre emphasis of the final beat, then minimize required backtracking.
      const lastGoal=B.at(-1).roles;
      const best=lastGoal.find(g=>g.maxBlurUm!==undefined)??lastGoal[0];
      const tail=nearest(possibleEnd,uOf((best.d[0]+best.d[1])/2));
      function backwards(xs,target,delta) {
        const exact=nearest(intersect(xs,[[target-delta,target+delta]]),target);
        return exact!==undefined||delta===0?exact:nearest(intersect(xs,[[target-delta-pad,target+delta+pad]]),target);
      }
      const numerical=()=>({fNumber,state:'blocked',reason:'numeric-witness'});
      let u=backwards(reached,tail,lastGap);
      const keys=[[durationS,tail]];
      for(let i=clock.length-1;i>=0;i--) {
        const {b,admissible,starts,dt,delta}=clock[i];
        const band=admissible.find(([a,z])=>u>=a&&u<=z);
        if(!band) return numerical();
        const from=backwards(intersect(starts,[band]),u,delta);
        if(from===undefined||[from,u].some(q=>b.roles.some(g=>{
          const [lo,hi]=blur(g.d,q);
          return lo+1e-8<g.minBlurUm||(g.maxBlurUm!==undefined&&hi>g.maxBlurUm+1e-8);
        }))) return numerical();
        keys.push([b.toS,u],[b.fromS,from]);
        const tdelta=dt*maxPullPerS;
        u=backwards(i?clock[i-1].ends:home,from,tdelta);
      }
      keys.push([0,u]);
      keys.reverse();
      const uniq=keys.filter(([s],i)=>!i||s!==keys[i-1][0]);
      // Reject any lossy numerical witness instead of emitting a possibly invalid curve.
      const valid=keys.every(([t1,u1],i)=>Number.isFinite(u1)&&(!i||Math.abs(u1-keys[i-1][1])<=maxPullPerS*(t1-keys[i-1][0])+2*pad));
      if(!valid) return numerical();
      return {fNumber,state:'planned',keys:uniq,blur};
    }
    const tried=[...fNumbers].map(solve);
    const result=tried.find(a=>a.state==='planned');
    const candidates=tried.map(({fNumber,state,reason,beat,impossibleAlone,availableS,requiredS})=>({fNumber,state,
      ...(reason?{reason}:{}),...(beat?{beat}:{}),...(impossibleAlone?{impossibleAlone}:{}),...(availableS!==undefined?{availableS,requiredS}:{})}));
    // Output the verdict and scope, not full interval search tables. Sample can inspect near/far results.
    if(!result) return {...publicFlags,state:'blocked',candidates,limits};
    const out={...publicFlags,state:'planned',focalMm,fNumber:result.fNumber,durationS,
      interpolation:'linear-in-reciprocal-focus',keys:result.keys.map(([atS,reciprocalM])=>({atS,distanceM:dOf(reciprocalM),reciprocalM})),
      beats:B.map(({id,fromS,toS,roles})=>({id,fromS,toS,roles:roles.map(g=>g.role)})),candidates,limits};
    originals.set(out,{durationS,keys:result.keys,B,blur:result.blur,dOf});
    return out;
  }

  function sample(plan,at) {
    const p=originals.get(plan);
    need(p,'sample requires the original successful focus.plan in the same invocation');
    need(count(at,1,8)&&[...at].every(t=>num(t,0,p.durationS)),'sample needs 1..8 times within the shot');
    const holds=[...at].map(atS=>p.B.filter(x=>x.fromS<=atS&&atS<=x.toS));
    need(holds.flat().reduce((n,b)=>n+b.roles.length,0)<=32,'sample result would exceed 32 role rows; use fewer times per call');
    return {...publicFlags,state:'predicted',frames:[...at].map((atS,j)=>{
      const i=p.keys.findIndex(k=>k[0]>=atS);
      const [b,v]=p.keys[i], [a,u]=p.keys[Math.max(0,i-1)],f=a===b?0:(atS-a)/(b-a);
      const q=u+(v-u)*f, active=holds[j];
      return {atS,distanceM:p.dOf(q),active:active.map(b=>b.id),roles:active.flatMap(x=>x.roles.map(g=>{
        const [nearM,farM]=g.d, [minBlurUm,maxBlurUm]=p.blur(g.d,q);
        return {beat:x.id,role:g.role,source:g.source,nearM,farM,minBlurUm,maxBlurUm};
      }))};
    })};
  }
  return {globals:{focus:{plan,sample}}};
}
