// Plan fictional attention blocking from modeled points. No eyes, bones,
// game motion providers, capture, camera acquisition or other side effects.
const tags=['gaze','attention','look at','mutual gaze','eyeline','choreography','reaction','heads','blocking'];
const ex=`const p=gazeScore.plan({
  durationS:3,
  cast:{host:{eye:[0,0,1.6]},guest:{eye:[0,2,1.6],bodyYawDeg:180}},
  targets:{parcel:[.8,1,1.2]},
  beats:[
    {id:"notice",fromS:0,toS:1,looks:{host:["guest"],guest:["host"]},mutual:[["host","guest"]]},
    {id:"reveal",fromS:1.75,toS:2.5,looks:{host:["parcel"],guest:["parcel"]}},
  ],
});`;
export const api=[{
  name:'gazeScore.plan',
  sig:'gazeScore.plan({durationS,cast,targets={},beats,obstacles={},sightPadM=0,minDistanceM=0.1})',
  returns:'{state:"planned"|"blocked",source,beats,choices?,transitions?,failure?,executed:false,visualConfirmed:null}',
  required:['state','source','beats','executed'],
  tags,example:ex+'return p',
  summary:'Offline. Design connected, synchronized virtual gaze cues at moving supplied points or another role’s modeled eyes. Choose named attention alternatives with mutual-look rules, check exact angular bounds/rates during holds, conservatively rule out supplied sight fan obstacles, and budget shortest-arc turns between holds. No gaze, body, camera or world control. See docs/gaze-score.md.',
},{
  name:'gazeScore.at',sig:'gazeScore.at(plan,atS)',tags,example:ex+'return gazeScore.at(p,1.4)',
  returns:'{state:"predicted"|"unassigned",atS,phase,gazes,executed:false,visualConfirmed:null}',
  required:['state','phase','gazes','executed'],
  summary:'Offline. Scrub virtual eye-to-target directions during authored holds and planned angular turns between them, using the original gazeScore.plan. Actual anatomy, rendered eyes, movement and line of sight are not verified.',
}];

const eps=1e-8,rad=Math.PI/180,unitAxes=[[1,0,0],[0,1,0],[0,0,1]];
const source={source:'supplied-vision-model',executed:false,visualConfirmed:null,gazeVerdict:null};
const lim='Supplied eye/target points, constant level torso frames, and virtual angular limits only. No actual anatomy, watch direction, world occlusion, head motion, socket, camera, or game evidence.';
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const named=s=>typeof s==='string'&&/^[a-z][\w-]{0,31}$/i.test(s)&&!(s in Object.prototype)&&s!=='then';
const n=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b;
const int=(x,a,b)=>Number.isInteger(x)&&n(x,a,b);
const pos=x=>Array.isArray(x)&&x.length===3&&[...x].every(v=>n(v,-100000,100000));
const sub=(a,b)=>a.map((v,k)=>v-b[k]);
const mix=(a,b,u)=>a.map((v,k)=>v+(b[k]-v)*u);
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const norm=v=>Math.hypot(...v);
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
const round=x=>+x.toFixed(7);
const namedVec=x=>x.map(round);
const unit=v=>v.map(x=>x/norm(v));
const spin=([x,y,z],yaw)=>{const a=yaw*rad,c=Math.cos(a),s=Math.sin(a);return [x*c-y*s,x*s+y*c,z];};
const ang=(a,b)=>Math.atan2(norm(cross(a,b)),dot(a,b))/rad;
const pitch=(a)=>Math.atan2(a[2],Math.hypot(a[0],a[1]))/rad;
const heading=(a)=>Math.atan2(-a[0],a[1])/rad;

function read(path,t) {
  if(path.length===1) return path[0].pos;
  const i=path.findIndex((k,i)=>i>0&&k.atS>=t),a=path[i-1],b=path[i];
  return mix(a.pos,b.pos,(t-a.atS)/(b.atS-a.atS));
}
function near(a,b) {
  const d=sub(b,a), m=dot(d,d), f=m>0?clamp(-dot(a,d)/m,0,1):0;
  return {d,f,value:norm(mix(a,b,f))};
}
function rotate(a,b,f) {
  const w=Math.atan2(norm(cross(a,b)),dot(a,b));
  // Stable normalization for numerically indistinguishable directions.
  if(w<1e-7) return unit(mix(a,b,f));
  const sin=Math.sin(w),u=Math.sin(w*(1-f))/sin,v=Math.sin(w*f)/sin;
  return a.map((n,k)=>u*n+v*b[k]);
}

function angular(a,b,C) {
  const u=spin(a,-C.bodyYawDeg),v=spin(b,-C.bodyYawDeg);
  // A forward wedge strictly narrower than a half-circle is convex, so no
  // extra horizontal extrema are needed between these linear endpoints.
  for(const [f,x] of [[0,u],[1,v]]) {
    const d=heading(x);
    if(d<C.yawDeg[0]-eps||d>C.yawDeg[1]+eps) return {f,why:'yaw',value:d,limits:C.yawDeg};
  }
  const w=sub(v,u), A=dot(w,w),B=dot(u,w),C0=dot(u,u);
  // Derivative of z/|p| has linear numerator. Its only possible interior
  // zero plus the endpoints covers pitch, even when endpoints both fit.
  const denominator=w[2]*B-u[2]*A;
  const apex=denominator!==0?(u[2]*B-w[2]*C0)/denominator:null;
  for(const f of [0,1,...(apex!==null&&apex>0&&apex<1?[apex]:[])]) {
    const d=pitch(mix(u,v,f));
    if(d<C.pitchDeg[0]-eps||d>C.pitchDeg[1]+eps) return {f,why:'pitch',value:d,limits:C.pitchDeg};
  }
  return null;
}

function fanOverlaps(points,obstacle,pad) {
  // For two moving endpoints, the ruled sight fan is contained by the
  // convex hull of its four corner points, including a nonplanar twist.
  // Tetrahedron-vs-AABB separating axes: box axes, hull faces, edge crosses.
  const [a,b,c,d]=points;
  const edges=[[a,b],[a,c],[a,d],[b,c],[b,d],[c,d]].map(([p,q])=>sub(q,p));
  const faces=[[a,b,c],[a,b,d],[a,c,d],[b,c,d]].map(([p,q,r])=>cross(sub(q,p),sub(r,p)));
  const axes=[...unitAxes,...faces,...edges.flatMap(e=>unitAxes.map(x=>cross(e,x)))];
  const center=obstacle.min.map((x,k)=>(x+obstacle.max[k])/2),half=obstacle.min.map((x,k)=>(obstacle.max[k]-x)/2+pad);
  const local=points.map(p=>sub(p,center));
  for (const raw of axes) {
    const l=norm(raw);
    if(l<1e-12) continue;
    const axis=raw.map(x=>x/l), q=local.map(p=>dot(p,axis));
    const r=half.reduce((s,n,i)=>s+n*Math.abs(axis[i]),0);
    if(Math.min(...q)>r+eps||Math.max(...q)<-r-eps) return false;
  }
  return true; // Potential obstruction, not a claimed occlusion time.
}

export function install({GtaError}) {
  const receipts=new WeakMap();
  const need=(ok,why)=>{if(!ok) throw new GtaError('gazeScore: '+why);};
  const fields=(x,ks,label)=>need(obj(x)&&Object.keys(x).every(k=>ks.includes(k)),'unexpected '+label+' fields');
  function keys(value,min,max,label) {
    need(obj(value),label+' needs a named map');
    const ids=Object.keys(value).sort();
    need(int(ids.length,min,max)&&ids.every(named),label+' needs '+min+'..'+max+' distinct names');
    return ids;
  }
  function plan(input) {
    fields(input,['durationS','cast','targets','beats','obstacles','sightPadM','minDistanceM'],'score');
    const {durationS,cast,targets={},beats,obstacles={},sightPadM=0,minDistanceM=.1}=structuredClone(input);
    need(n(durationS,.1,120)&&n(sightPadM,0,2)&&n(minDistanceM,.05,5),'duration, sight pad or minimum distance outside bounds');
    const actors=keys(cast,1,4,'cast'),marks=keys(targets,0,8,'targets');
    need(marks.every(x=>!actors.includes(x)),'a target and cast role cannot share a name');
    function path(spec,label) {
      if(pos(spec)) return [{atS:0,pos:spec}];
      fields(spec,['keys'],label+' path');
      need(Array.isArray(spec.keys)&&int(spec.keys.length,2,12),label+' needs 2..12 path keys');
      let last=-1;
      const out=[...spec.keys].map((r,i)=>{
        fields(r,['atS','pos'],label+' key');
        need(n(r.atS,0,durationS)&&(!i?r.atS===0:r.atS-last>=.01-eps)&&pos(r.pos),label+' path keys need bounded XYZ and increasing times starting at zero');
        last=r.atS;
        return r;
      });
      need(last===durationS,label+' path must cover the full duration');
      return out;
    }
    const C=new Map(),table=new Map();
    function band(x,lo,hi) {
      return Array.isArray(x)&&x.length===2&&[...x].every(v=>n(v,lo,hi))&&x[0]<=x[1];
    }
    for(const id of actors) {
      const o=cast[id];
      fields(o,['eye','bodyYawDeg','yawDeg','pitchDeg','maxTurnDegPerS'],id+' actor');
      const {bodyYawDeg=0,yawDeg=[-70,70],pitchDeg=[-45,45],maxTurnDegPerS=160}=o;
      need(n(bodyYawDeg,-360,360)&&band(yawDeg,-85,85)&&band(pitchDeg,-80,80)&&n(maxTurnDegPerS,1,720),
        id+' needs bounded torso yaw, yaw/pitch fans and turn speed');
      const eye=path(o.eye,id+' eye');
      C.set(id,{eye,bodyYawDeg,yawDeg,pitchDeg,maxTurnDegPerS});
      table.set(id,eye);
    }
    for(const id of marks) table.set(id,path(targets[id],id));
    const blockers=keys(obstacles,0,12,'obstacles').map(id=>{
      const q=obstacles[id];
      fields(q,['min','max'],id+' obstacle');
      need(pos(q.min)&&pos(q.max)&&q.min.every((x,j)=>x<q.max[j]),id+' needs positive box bounds');
      return {id,...q};
    });
    need(Array.isArray(beats)&&int(beats.length,1,8),'use 1..8 attention beats');
    const unique=new Set();
    let last=0;
    const B=[...beats].map(o=>{
      fields(o,['id','fromS','toS','looks','mutual','distinctTargets'],'beat');
      const {id,fromS,toS,looks,mutual=[],distinctTargets=false}=o;
      need(named(id)&&!unique.has(id)&&n(fromS,last,durationS)&&n(toS,fromS+.02-eps,durationS),
        'beats need distinct names and ordered holds of at least 0.02 s');
      unique.add(id);last=toS;
      need(typeof distinctTargets==='boolean','distinctTargets is boolean');
      fields(looks,actors,id+' look map');
      need(actors.every(r=>Object.hasOwn(looks,r)),id+' must name a look domain for every cast role');
      const pairs=new Map();
      need(Array.isArray(mutual)&&mutual.length<=2,'mutual accepts up to two cast pairs');
      for(const pair of mutual) {
        need(Array.isArray(pair)&&pair.length===2&&[...pair].every(x=>C.has(x)&&!pairs.has(x))&&pair[0]!==pair[1],
          'mutual entries need distinct, singly paired cast roles');
        pairs.set(pair[0],pair[1]);pairs.set(pair[1],pair[0]);
      }
      const options=actors.map(role=>{
        const wants=looks[role];
        need(Array.isArray(wants)&&int(wants.length,1,3),id+' '+role+' needs 1..3 targets');
        const seen=new Set();
        const all=[...wants].map((w,i)=>{
          const o=typeof w==='string'?{target:w}:w;
          fields(o,['target','cost'],id+' target option');
          const {target,cost=i}=o;
          need(table.has(target)&&target!==role&&!seen.has(target)&&int(cost,0,10000),
            id+' '+role+' needs distinct valid other targets and bounded preference cost');
          seen.add(target);
          return {target,cost};
        });
        need(!pairs.has(role)||seen.has(pairs.get(role)),id+' mutual request absent from allowed looks for '+role);
        return all.filter(w=>!pairs.has(role)||w.target===pairs.get(role)).sort((a,b)=>a.cost-b.cost);
      });
      return {id,fromS,toS,options,distinctTargets};
    });

    function hold(role,opt,beat) {
      const c=C.get(role),p=table.get(opt.target);
      const start=beat.fromS,end=beat.toS, times=new Set([start,end]);
      for(const k of [...p,...c.eye]) if(k.atS>start&&k.atS<end) times.add(k.atS);
      const T=[...times].sort((a,b)=>a-b);
      let maxRate=0,minGap=Infinity;
      for(let j=1;j<T.length;j++) {
        const a=T[j-1],b=T[j],e0=read(c.eye,a),e1=read(c.eye,b),q0=read(p,a),q1=read(p,b);
        const u=sub(q0,e0),v=sub(q1,e1),nearby=near(u,v),gap=nearby.value;
        const fail=(why,facts)=>({why,role,target:opt.target,...facts});
        if(gap<minDistanceM-eps) return fail('target_too_close',{atS:round(a+(b-a)*nearby.f),distanceM:round(gap),limit:minDistanceM});
        minGap=Math.min(minGap,gap);
        const cone=angular(u,v,c);
        if(cone) return fail(cone.why,{atS:round(a+cone.f*(b-a)),value:round(cone.value),limits:cone.limits});
        const actual=norm(cross(u,nearby.d))/((b-a)*gap*gap*rad);
        if(actual>c.maxTurnDegPerS+eps) return fail('tracking_rate',{atS:round(a+(b-a)*nearby.f),value:round(actual),limit:c.maxTurnDegPerS});
        maxRate=Math.max(maxRate,actual);
        const obstacle=blockers.find(o=>fanOverlaps([e0,e1,q0,q1],o,sightPadM));
        if(obstacle) return fail('sight_fan_overlap',{fromS:a,toS:b,obstacle:obstacle.id});
      }
      return {...opt,role,path:p,begin:unit(sub(read(p,start),read(c.eye,start))),end:unit(sub(read(p,end),read(c.eye,end))),
        maxRate:round(maxRate),minGap:round(minGap)};
    }
    const summaries=[];
    const block=(phase,id,counter)=>({...source,state:'blocked',beats:summaries,failure:{phase,id,counter},limits:lim});
    function transition(a,b,dt) {
      const grouped=[], next=a.targets.map((x,i)=>{
        const y=b.targets[i], c=C.get(x.role),angle=ang(x.end,y.begin);
        if(dt===0&&angle>eps||dt>0&&angle>c.maxTurnDegPerS*dt+eps)
          return {why:'transition_rate',role:x.role,angleDeg:round(angle),availableS:round(dt),minimumS:round(angle/c.maxTurnDegPerS)};
        const cone=angular(x.end,y.begin,c);
        if(cone) return {why:'transition_'+cone.why,role:x.role,value:round(cone.value),limits:cone.limits};
        grouped.push({role:x.role,from:x.target,to:y.target,angleDeg:round(angle),rateDegPerS:round(dt>0?angle/dt:0)});
        return null;
      });
      return {counter:next.find(Boolean),grouped,score:grouped.reduce((n,r)=>n+r.angleDeg,0)};
    }

    let layer=null;
    for(const [i,b] of B.entries()) {
      const tested=b.options.map((x,j)=>x.map(q=>hold(actors[j],q,b)));
      const opts=tested.map(x=>x.filter(q=>!q.why));
      const beatSummary={id:b.id,fromS:b.fromS,toS:b.toS,choices:0,reachable:0};
      summaries.push(beatSummary);
      const lost=opts.findIndex(x=>x.length===0);
      if(lost>=0) return block('hold',b.id,tested[lost][0]);
      const distinct=new Set(), configs=[], current=[];
      (function combine(j,cost) {
        if(j===actors.length){configs.push({targets:[...current],cost});return;}
        for(const target of opts[j]) {
          if(b.distinctTargets&&distinct.has(target.target)) continue;
          distinct.add(target.target);current.push(target);
          combine(j+1,cost+target.cost);
          current.pop();distinct.delete(target.target);
        }
      })(0,0);
      beatSummary.choices=configs.length;
      if(!configs.length) return block('ensemble',b.id,{why:'no_distinct_combination'});
      let failed=null;
      const after=i?b.fromS-B[i-1].toS:0;
      const next=[];
      for(const candidate of configs) {
        if(!layer){
          next.push({candidate,cost:candidate.cost,effort:0,prior:null,shift:null});continue;
        }
        let best=null;
        for(const old of layer) {
          const hop=transition(old.candidate,candidate,after);
          if(hop.counter){failed??=hop.counter;continue;}
          const cost=old.cost+candidate.cost,effort=old.effort+hop.score;
          if(!best||cost<best.cost||cost===best.cost&&effort<best.effort-eps)
            best={candidate,cost,effort,prior:old,shift:hop.grouped};
        }
        if(best) next.push(best);
      }
      beatSummary.reachable=next.length;
      if(!next.length) return block('transition',b.id,failed);
      layer=next;
    }
    const lastCandidate=layer.reduce((a,b)=>b.cost<a.cost||b.cost===a.cost&&b.effort<a.effort-eps?b:a);
    const chosen=[];
    for(let x=lastCandidate;x;x=x.prior) chosen.unshift(x);
    const choices=chosen.map((x,i)=>({id:B[i].id,looks:Object.fromEntries(x.candidate.targets.map(t=>
      [t.role,{target:t.target,maxTrackingDegPerS:t.maxRate,minDistanceM:t.minGap}]))}));
    const transitions=chosen.slice(1).map((x,i)=>({fromS:B[i].toS,toS:B[i+1].fromS,turns:x.shift}));
    const result={...source,state:'planned',durationS,beats:summaries,choices,transitions,cost:lastCandidate.cost,limits:lim};
    receipts.set(result,{chosen,B,C,durationS});
    return result;
  }

  function at(receipt,atS) {
    const p=receipts.get(receipt);
    need(p,'use the original successful gazeScore.plan result from this script');
    need(n(atS,0,p.durationS),'scrub time outside the planned scene');
    const i=p.B.findIndex(b=>atS>=b.fromS&&atS<b.toS);
    const j=i<0?p.B.findIndex((b,j)=>j>0&&atS>=p.B[j-1].toS&&atS<b.fromS):-1;
    if(i<0&&j<0) return {...source,state:'unassigned',atS,phase:'unassigned',gazes:{},limits:lim};
    const T=p.chosen[Math.max(i,j)].candidate.targets;
    const gazes=Object.fromEntries(T.map((t,k)=>{
      const actor=p.C.get(t.role),eye=read(actor.eye,atS);
      const from=j>=0?p.chosen[j-1].candidate.targets[k]:null;
      const point=from?null:read(t.path,atS);
      const vector=from?rotate(from.end,t.begin,(atS-p.B[j-1].toS)/(p.B[j].fromS-p.B[j-1].toS)):unit(sub(point,eye));
      const local=spin(vector,-actor.bodyYawDeg);
      return [t.role,{eye:namedVec(eye),direction:namedVec(vector),headYawDeg:round(heading(local)),
        headPitchDeg:round(pitch(local)),target:from?null:t.target,
        ...(from?{turnsFrom:from.target,turnsToward:t.target}:{point:namedVec(point)})}];
    }));
    return {...source,state:'predicted',atS,phase:i>=0?'hold':'turn',beat:i>=0?p.B[i].id:null,gazes,limits:lim};
  }
  return {globals:{gazeScore:{plan,at}}};
}
