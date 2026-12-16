// Author virtual two-link contacts on supplied linear body/target tracks.
// No skeleton lookup, joint limits from a model, animation, runtime reads, or side effects.
const tags=['contact','foot plant','step','handhold','character posing','limb reach','inverse kinematics','contact blocking'];
const example='const p=limb.plan({durationS:2,bodyTracks:[{id:"low",keys:[[0,[0,0,1]],[2,[.3,0,1]]]}],limbs:{heel:{lengthsM:[.55,.55],offset:[-.15,0,0],pole:[0,1,0],holds:[{id:"step",fromS:0,toS:2,target:[-.1,.1,.25]}]}}});';
export const api=[{
  name:'limb.plan',sig:'limb.plan({durationS,bodyTracks:[{id,keys:[[atS,pos],...]}],limbs:{role:{lengthsM,offset,pole,flexDeg?,minPoleAngleDeg?,holds:[{id,fromS,toS,target:pos|{keys}}]}}})',
  returns:'{state:"planned"|"blocked",source:"authored-two-link-model",track?,roles?,candidates,executed:false,visualConfirmed:null,runtimeContact:null}',
  required:['state','source','runtimeContact','visualConfirmed'],
  tags,example:example+'return p',
  summary:'Offline. Plan continuous virtual hand or foot contacts over authored 3D body and target tracks. Tests 1–6 body alternatives against all reach, bend, and stable-pole requirements, including between every pair of supplied keys. First feasible track wins. No engine control, joint lookup, collision, appearance or contact evidence. See docs/limb-contacts.md.',
},{
  name:'limb.pose',sig:'limb.pose(originalPlan,[atS,...])',
  returns:'{state:"modeled",frames:[{atS,body,contacts:[{role,hold,root,joint,tip,flexDeg,poleAngleDeg}]}],executed:false,visualConfirmed:null,runtimeContact:null}',
  required:['state','frames','runtimeContact','visualConfirmed'],
  tags,example:example+'return limb.pose(p,[0,1,2])',
  summary:'Offline. Inspect root/joint/tip of authored contact solutions at up to eight times. During a contact gap no pose is specified for that role. Requires the original successful limb.plan within the same invocation; no engine-side pose export or runtime evidence.',
}];

const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const named=x=>typeof x==='string'&&/^[a-z][\w-]{0,31}$/i.test(x)&&!(x in Object.prototype)&&x!=='then';
const valid=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const count=(a,lo,hi)=>Array.isArray(a)&&a.length>=lo&&a.length<=hi;
const tuple=(a,n,lo,hi)=>Array.isArray(a)&&a.length===n&&[...a].every(x=>valid(x,lo,hi));
const add=(a,b)=>a.map((n,i)=>n+b[i]);
const sub=(a,b)=>a.map((n,i)=>n-b[i]);
const mul=(a,s)=>a.map(n=>n*s);
const dot=(a,b)=>a.reduce((s,n,i)=>s+n*b[i],0);
const norm=a=>Math.hypot(...a);
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
const radians=Math.PI/180,deg=1/radians;
const epsM=1e-9,epsDeg=1e-8;
const flags={source:'authored-two-link-model',executed:false,visualConfirmed:null,runtimeContact:null};
const limits='Authored piecewise-linear body and target translation, fixed world root offsets and bend poles. No engine skeleton, balance, collision, surface normals, rotation, joint speed, independent runtime evidence or rendering.';

function interp(keys,t) {
  const i=keys.findIndex(([s])=>s>=t);
  const [tb,b]=keys[i];
  if(t===tb) return b;
  const [ta,a]=keys[i-1];
  return add(a,mul(sub(b,a),(t-ta)/(tb-ta)));
}
const tip=(h,t)=>h.target??interp(h.keys,t);
const root=(track,l,t)=>add(interp(track.keys,t),l.offset);
const ratio=(r,p)=>clamp(Math.abs(dot(r,p))/norm(r),0,1);
const blend=(a,d,t)=>add(a,mul(d,t));

function analytic(a,b,pole) {
  const d=sub(b,a),dd=dot(d,d),rr=dot(a,a),rd=dot(a,d);
  // Distance extrema: a convex quadratic under a square root.
  const inside=dd>0?clamp(-rd/dd,0,1):0;
  const near=norm(blend(a,d,inside)), na=norm(a), nb=norm(b);
  const far=na>=nb?[na,0]:[nb,1];
  // Worst pole alignment is max |(ar+br*t)/sqrt(rr+2*rd*t+dd*t^2)|.
  // Apart from zeroes (the best separation), its derivative has at most one root.
  const ar=dot(a,pole),br=dot(d,pole),slope=br*rd-ar*dd;
  const critical=slope!==0?(ar*rd-br*rr)/slope:-1;
  let p=ratio(a,pole), at=0;
  for(const t of critical>0&&critical<1?[critical,1]:[1]) {
    const v=ratio(blend(a,d,t),pole);
    if(v>p){p=v;at=t;}
  }
  return {near:[near,inside],far,poleAngleDeg:[Math.acos(p)*deg,at]};
}

export function install({GtaError}) {
  const originals=new WeakMap();
  const need=(x,why)=>{if(!x) throw new GtaError('limb: '+why);};
  function fields(x,allowed,label) {
    need(plain(x)&&Object.keys(x).every(k=>allowed.includes(k)),label+' has unexpected fields or is not an object');
  }
  function vector(v,label,cap=10000) {
    need(tuple(v,3,-cap,cap),label+' needs three bounded finite coordinates');
    return [...v];
  }
  function keys(x,from,to,cap,label) {
    need(count(x,2,cap),label+' needs 2..'+cap+' position keys');
    let t=-1;
    const k=[...x].map(row=>{
      need(count(row,2,2)&&valid(row[0],from,to)&&row[0]>t,label+' key times must increase strictly within the interval');
      t=row[0];
      return [t,vector(row[1],label+' position')];
    });
    need(k[0][0]===from&&k.at(-1)[0]===to,label+' keys must cover both interval endpoints');
    return k;
  }
  const timeId=(names,id,label)=>{
    need(named(id)&&!names.has(id.toLowerCase()),label+' needs a distinct short id');
    names.add(id.toLowerCase());
  };

  function plan(input) {
    fields(input,['durationS','bodyTracks','limbs'],'plan');
    const {durationS,bodyTracks,limbs}=input;
    need(valid(durationS,.05,120),'durationS must be 0.05..120 seconds');
    need(count(bodyTracks,1,6),'supply 1..6 alternative body tracks');
    const trackNames=new Set();
    const tracks=[...bodyTracks].map(t=>{
      fields(t,['id','keys'],'body track');
      timeId(trackNames,t.id,'body track');
      return {id:t.id,keys:keys(t.keys,0,durationS,12,t.id+' body')};
    });
    need(plain(limbs),'limbs needs a named map');
    const limbNames=Object.keys(limbs).sort();
    need(limbNames.length>=1&&limbNames.length<=4&&limbNames.every(named)&&new Set(limbNames.map(n=>n.toLowerCase())).size===limbNames.length,
      'choose 1..4 distinct limb names');
    const L=limbNames.map(role=>{
      const l=limbs[role];
      fields(l,['lengthsM','offset','pole','flexDeg','minPoleAngleDeg','holds'],role);
      const {lengthsM,flexDeg=[5,155],minPoleAngleDeg=8}=l;
      need(tuple(lengthsM,2,.02,5),role+' link lengths must be 0.02..5 m');
      need(tuple(flexDeg,2,.25,179.75)&&flexDeg[0]<=flexDeg[1],role+' needs ordered 0.25..179.75 degree flex bounds');
      need(valid(minPoleAngleDeg,1,89),role+' minPoleAngleDeg must be 1..89');
      const pole=vector(l.pole,role+' pole'),len=norm(pole);
      need(len>1e-6,role+' pole must be a nonzero direction');
      const offset=vector(l.offset,role+' root offset',10);
      need(count(l.holds,1,6),role+' needs 1..6 holds');
      let last=null;
      const holdNames=new Set(),holds=[...l.holds].map(h=>{
        fields(h,['id','fromS','toS','target'],role+' hold');
        const {id,fromS,toS,target}=h;
        timeId(holdNames,id,role+' hold');
        need(valid(fromS,last?.toS??0,durationS)&&valid(toS,fromS+.02-1e-12,durationS),
          role+' holds must be ordered, disjoint, and at least 0.02 s');
        const H={id,fromS,toS};
        if(Array.isArray(target)) H.target=vector(target,id+' target');
        else {
          fields(target,['keys'],id+' target');
          H.keys=keys(target.keys,fromS,toS,8,id+' target');
        }
        if(last&&fromS===last.toS) {
          const a=tip(last,fromS),b=tip(H,fromS);
          need(a.every((n,i)=>n===b[i]),role+' touching holds have different targets; leave an explicit motion gap or join the marks');
        }
        last=H;
        return H;
      });
      const [a,b]=lengthsM;
      // Flex from straight; smooth lower distance form avoids cancellation near fully folded.
      const reach=angle=>Math.hypot(a-b,2*Math.sqrt(a*b)*Math.cos(.5*angle*radians));
      return {role,lengths:[a,b],offset,pole:mul(pole,1/len),minPoleAngleDeg,holds,
        minReach:reach(flexDeg[1]),maxReach:reach(flexDeg[0])};
    });

    function inspect(track) {
      const roles=[];
      for(const l of L) {
        let smallestReachMarginM=Infinity,smallestPoleAngleDeg=Infinity;
        for(const h of l.holds) {
          const edges=[...new Set([h.fromS,h.toS,...track.keys.map(k=>k[0]),...(h.keys??[]).map(k=>k[0])])]
            .filter(t=>h.fromS<=t&&t<=h.toS).sort((a,b)=>a-b);
          for(let i=1;i<edges.length;i++) {
            const fromS=edges[i-1],toS=edges[i];
            const a=sub(tip(h,fromS),root(track,l,fromS)),b=sub(tip(h,toS),root(track,l,toS));
            const {near,far,poleAngleDeg}=analytic(a,b,l.pole);
            const reject=(why,[actual,u],bound)=>({track:track.id,state:'blocked',
              counterexample:{why,role:l.role,hold:h.id,atS:fromS+u*(toS-fromS),actual,bound}});
            if(near[0]<l.minReach-epsM) return reject('too-folded',near,l.minReach);
            if(far[0]>l.maxReach+epsM) return reject('overreach',far,l.maxReach);
            if(poleAngleDeg[0]<l.minPoleAngleDeg-epsDeg) return reject('bend-pole-singularity',poleAngleDeg,l.minPoleAngleDeg);
            smallestPoleAngleDeg=Math.min(smallestPoleAngleDeg,poleAngleDeg[0]);
            smallestReachMarginM=Math.min(smallestReachMarginM,near[0]-l.minReach,l.maxReach-far[0]);
          }
        }
        roles.push({role:l.role,holds:l.holds.map(h=>h.id),smallestReachMarginM,smallestPoleAngleDeg});
      }
      return {track:track.id,state:'planned',roles};
    }
    const tried=tracks.map(inspect), pick=tried.findIndex(x=>x.state==='planned');
    const candidates=tried.map(({track,state,counterexample})=>({track,state,...(counterexample?{counterexample}:{})}));
    if(pick===-1) return {...flags,state:'blocked',candidates,limits};
    const out={...flags,state:'planned',durationS,track:tracks[pick].id,roles:tried[pick].roles,candidates,limits};
    originals.set(out,{track:tracks[pick],durationS,limbs:L});
    return out;
  }

  function pose(plan,at) {
    const p=originals.get(plan);
    need(p,'pose needs the original successful limb.plan within the same invocation');
    need(count(at,1,8)&&[...at].every(t=>valid(t,0,p.durationS)),'pose needs 1..8 valid times in the shot');
    return {...flags,state:'modeled',frames:[...at].map(atS=>{
      const contacts=p.limbs.flatMap(l=>{
        const active=l.holds.filter(h=>h.fromS<=atS&&atS<=h.toS);
        if(!active.length) return [];
        const base=root(p.track,l,atS),target=tip(active[0],atS),axis=sub(target,base),r=norm(axis);
        const dir=mul(axis,1/r), perp=sub(l.pole,mul(dir,dot(l.pole,dir))),ortho=mul(perp,1/norm(perp));
        const [a,b]=l.lengths;
        const x=(r*r+(a-b)*(a+b))/(2*r),height=Math.sqrt(Math.max(0,(a-x)*(a+x)));
        return [{role:l.role,hold:active.map(h=>h.id).join('/'),root:base,joint:add(base,add(mul(dir,x),mul(ortho,height))),
          tip:[...target],flexDeg:Math.acos(clamp((r*r-a*a-b*b)/(2*a*b),-1,1))*deg,
          poleAngleDeg:Math.acos(ratio(axis,l.pole))*deg}];
      });
      return {atS,body:[...interp(p.track.keys,atS)],contacts};
    })};
  }
  return {globals:{limb:{plan,pose}}};
}
