// A sampled geometric trail for existing pose reads, not a movement provider.
const tags = ['motion evidence','route','waypoint','travel','arrival','dwell','corridor','walk','drive','prop'];
const example = 'const spec={role:"lead",marks:[{id:"start",at:[0,0,1]},{id:"turn",at:[3,0,1]},{id:"end",at:[3,3,1]}]}; ';
export const api = [{
  name:'trail.plan',sig:'trail.plan({role, marks, corridorM = 0.35, radiusM = 0.3, holdM = 0.12, maxSpeedMps = 6, maxGapMs = 500, backtrackM = 0.25})',tags,
  returns:'{state:"planned"|"blocked",source:"provided",spec,legs,problems,executed:false,visualConfirmed:null}',
  required:['state','source','spec','legs','problems'],
  summary:'Offline. Plan an auditable 3D polyline over 2–12 named subject origins. Each mark is {id,at:[x,y,z],dwellMs?}. A separated centre corridor allows independent midpoint and ordered arrival checks. Reject tight hairpins, overlapping marks or crossing corridors; simplify or split the plan. No route finding, task dispatch, floor, obstacle or safety check. See docs/trail-evidence.md.',
  example:example+'return trail.plan(spec)',
},{
  name:'trail.audit',sig:'trail.audit(spec, watchOrFrames)',tags,
  returns:'{state:"blocked"|"observed"|"not_observed"|"inconclusive"|"contradicted",source,reason,marks,legs,measured,executed:false,visualConfirmed:null}',
  required:['state','source','marks','legs','reason'],
  summary:'Offline readback audit. Reuse an original same-script continuity.watch result or supplied timed pose rows. Require a definite midpoint on each leg before reaching its next ordered mark and any requested dwell. Check the sampled corridor, lower bounds on abrupt movement and definite reverse progress, missing reads and gaps. No continuous path, gait, clearance, task or visual verdict.',
  example:example+'return trail.audit(spec,[0,1].map((x,i)=>({startMs:i*250,endMs:i*250+10,poses:{lead:{pos:[x,0,1],rotDeg:[0,0,0]}}})))',
}];

const eps=1e-8;
const xyz=v=>Array.isArray(v) && v.length===3 && [...v].every(n=>Number.isFinite(n) && Math.abs(n)<=100000);
const finite=(n,lo,hi)=>Number.isFinite(n) && n>=lo && n<=hi;
const named=s=>typeof s==='string' && /^[a-z][a-z0-9_]{0,31}$/i.test(s) && !(s in Object.prototype) && s!=='then';
const plain=(o,keys)=>!!o && typeof o==='object' && !Array.isArray(o) && Object.keys(o).every(k=>keys.includes(k));
const diff=(a,b)=>a.map((n,i)=>n-b[i]);
const norm=v=>Math.hypot(...v);
const distance=(a,b)=>norm(diff(a,b));
const dot=(a,b)=>a.reduce((n,x,i)=>n+x*b[i],0);
const on=(a,d,t)=>a.map((n,i)=>n+d[i]*t);
const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
const round=n=>+n.toFixed(5);
const limits='Provided geometry and sampled origins only. No path between reads, floor, obstacles, gait, continuous hold, task ownership, or visual result.';
const span=(rows,a,b)=>a===b ? {min:0,max:0} : {
  min:rows[b].startMs-rows[a].endMs,max:rows[b].endMs-rows[a].startMs,
};

function segmentDistance(a,b) {
  function from(p,s) {
    return distance(p,on(s.at,s.axis,clamp(dot(diff(p,s.at),s.axis),0,s.length)));
  }
  let best=Math.min(from(a.at,b),from(a.to,b),from(b.at,a),from(b.to,a));
  // Boundary minima are covered above; also test an interior closest pair.
  const w=diff(a.at,b.at), c=dot(a.axis,b.axis), det=1-c*c;
  if (det>eps) {
    const d=dot(a.axis,w), e=dot(b.axis,w);
    const u=(c*e-d)/det, v=(e-c*d)/det;
    if (finite(u,0,a.length) && finite(v,0,b.length))
      best=Math.min(best,distance(on(a.at,a.axis,u),on(b.at,b.axis,v)));
  } else {
    // At an almost parallel interior minimum use a conservative buffer
    // instead of dividing by a near-zero determinant.
    best=Math.max(0,best-Math.min(a.length,b.length)*Math.sqrt(Math.max(0,det)));
  }
  return best;
}

export function install({globals,GtaError}) {
  const need=(condition,why)=>{ if (!condition) throw new GtaError('trail: '+why); };

  function compile(input) {
    need(plain(input,['role','marks','corridorM','radiusM','holdM','maxSpeedMps','maxGapMs','backtrackM']), 'expected a trail spec');
    const {role,marks,corridorM=.35,radiusM=.3,holdM=.12,maxSpeedMps=6,maxGapMs=500,backtrackM=.25}=input;
    need(named(role),'role needs a named subject, not a handle');
    need(finite(corridorM,.05,5) && finite(radiusM,.05,corridorM) && finite(holdM,.01,radiusM),
      'require corridorM 0.05..5, radiusM 0.05..corridorM, and holdM 0.01..radiusM');
    need(finite(maxSpeedMps,.1,80) && Number.isInteger(maxGapMs) && finite(maxGapMs,50,3000) && finite(backtrackM,0,5),
      'use maxSpeedMps 0.1..80, whole maxGapMs 50..3000, backtrackM 0..5');
    need(Array.isArray(marks) && marks.length>=2 && marks.length<=12,'use 2..12 named marks');
    const names=new Set();
    const points=[...marks].map((m,i)=>{
      need(plain(m,['id','at','dwellMs']) && named(m.id) && !names.has(m.id) && xyz(m.at),
        'each mark needs a unique id and bounded XYZ in world metres');
      const dwellMs=m.dwellMs===undefined ? (i===marks.length-1 ? 400 : 0) : m.dwellMs;
      need(Number.isInteger(dwellMs) && finite(dwellMs,0,3000) && (i!==0 || dwellMs===0),
        'dwellMs needs 0..3000 integer milliseconds, with no dwell on the first mark');
      names.add(m.id);
      return {id:m.id,at:[...m.at],dwellMs};
    });
    let total=0;
    const problems=[];
    const segments=points.slice(1).map((next,i)=>{
      const at=points[i].at, to=next.at, v=diff(to,at), length=norm(v), fromM=total;
      total+=length;
      if (length<.5 || length<=4*corridorM+eps || length>100)
        problems.push({reason:'leg needs room for a definite midpoint',leg:i,lengthM:round(length)});
      return {at,to,length,axis:length>eps ? v.map(n=>n/length) : [0,0,0],fromM};
    });
    if (total>500) problems.push({reason:'total length exceeds 500 m'});
    for (let i=0;i<points.length;i++) for (let j=i+1;j<points.length;j++)
      if (distance(points[i].at,points[j].at)<=2*radiusM+eps)
        problems.push({reason:'mark zones overlap',marks:[i,j]});
    for (let i=0;i<segments.length;i++) {
      if (i && dot(segments[i-1].axis,segments[i].axis)<=-.5+eps)
        problems.push({reason:'tight reversal',legs:[i-1,i]});
      for (let j=i+2;j<segments.length;j++)
        if (segmentDistance(segments[i],segments[j])<=2*corridorM+eps)
          problems.push({reason:'non-neighbour corridors touch',legs:[i,j]});
    }
    const spec={role,marks:points,corridorM,radiusM,holdM,maxSpeedMps,maxGapMs,backtrackM};
    const legs=segments.map(({fromM,length},i)=>({from:points[i].id,to:points[i+1].id,
      lengthM:round(length),midM:[round(fromM+length*.25),round(fromM+length*.75)]}));
    return {spec,legs,segments,problems:problems.slice(0,20),problemCount:problems.length};
  }

  function plan(input) {
    const {spec,legs,problems,problemCount}=compile(input);
    return {state:problems.length ? 'blocked' : 'planned',source:'provided',spec,legs,problems,problemCount,
      executed:false,visualConfirmed:null,limits};
  }

  function audit(input, evidence) {
    const {spec,segments,problems,problemCount}=compile(input);
    const {role,marks,corridorM,radiusM,holdM,maxSpeedMps,maxGapMs,backtrackM}=spec;
    const hits=[],legs=[],gaps=new Set();
    const out=(state,reason,source='provided',extra={})=>({state,reason,source,marks:hits,legs,
      gaps:[...gaps].sort((a,b)=>a-b),executed:false,visualConfirmed:null,limits,...extra});
    if (problems.length) return out('blocked','route_geometry','provided',{problems,problemCount});
    const C=globals.continuity;
    need(C,'continuity evidence reader is unavailable');
    const meta=C.analyse(evidence,{always:[{role,metric:'distanceM',relativeTo:marks[0].at,min:0}],
      ...(Array.isArray(evidence) && {maxGapMs})});
    const rows=Array.isArray(evidence) ? evidence : C.frames(evidence,{limit:120});
    for (const i of meta.gaps) gaps.add(i);
    const poses=rows.map(r=>r.poses[role].pos);
    let farthest=0, fastest=0, reverse=0, peak=-Infinity, counter=null;
    const progress=poses.map((p,i)=>{
      if ((i ? span(rows,i-1,i).max : rows[0].endMs-rows[0].startMs)>maxGapMs) gaps.add(i);
      if (i) {
        const lower=1000*distance(p,poses[i-1])/span(rows,i-1,i).max;
        fastest=Math.max(fastest,lower);
        if (!counter && lower>maxSpeedMps+eps) counter={reason:'speed_lower_bound',sample:i};
      }
      let lo=Infinity,hi=-Infinity,nearest=Infinity;
      for (const seg of segments) {
        const {at,axis,length,fromM}=seg;
        const u=dot(diff(p,at),axis);
        const offAxis=distance(p,on(at,axis,u));
        nearest=Math.min(nearest,distance(p,on(at,axis,clamp(u,0,length))));
        if (offAxis>corridorM+eps) continue;
        // Exact intersection of the ball around an observed point with this
        // centre line segment. Use the whole arclength interval, not a guessed
        // nearest branch at a turn.
        const half=Math.sqrt(Math.max(0,corridorM**2-offAxis**2));
        if (u+half<0 || u-half>length) continue;
        lo=Math.min(lo,fromM+Math.max(0,u-half));
        hi=Math.max(hi,fromM+Math.min(length,u+half));
      }
      farthest=Math.max(farthest,nearest);
      if (lo>hi) {
        if (!counter) counter={reason:'outside_corridor',sample:i};
        return null;
      }
      peak=Math.max(peak,lo);
      reverse=Math.max(reverse,peak-hi);
      if (!counter && reverse>backtrackM+eps) counter={reason:'definite_reverse_progress',sample:i};
      return {lo,hi};
    });
    const measured={samples:rows.length,maxOffM:rows.length?round(farthest):null,
      maxSpeedLowerBoundMps:rows.length>1?round(fastest):null,maxReverseLowerBoundM:round(reverse)};
    const reply=(state,reason,extra)=>out(state,reason,meta.source,{measured,...extra});
    if (poses.length && distance(poses[0],marks[0].at)>radiusM+eps)
      return reply('contradicted','wrong_start',{counter:{sample:0}});
    if (counter) return reply('contradicted',counter.reason,{counter:{sample:counter.sample}});
    if (meta.reason || gaps.size || meta.sampled<meta.requested || rows.length<2)
      return reply('inconclusive',meta.reason || (gaps.size?'sampling_gap':'incomplete_trace'));

    hits.push({id:marks[0].id,first:0,last:0,dwellMs:{min:0,max:0}});
    for (const [i,seg] of segments.entries()) {
      const m=marks[i+1], final=i===segments.length-1, prev=hits.at(-1).last;
      const inside=(p)=>distance(p,m.at)<=radiusM+eps;
      const first=poses.findIndex((p,j)=>j>prev && inside(p));
      const row={from:marks[i].id,to:m.id,midpoint:null,arrival:first<0?null:first};
      legs.push(row);
      if (first<0) return reply('not_observed','missing_mark',{leg:i});
      const mid=progress.findIndex((x,j)=>j>prev && j<first &&
        x.lo>=seg.fromM+seg.length*.25-eps && x.hi<=seg.fromM+seg.length*.75+eps);
      if (mid<0) return reply('not_observed','missing_definite_midpoint',{leg:i});
      row.midpoint=mid;
      let a=first,b=first;
      if (final) {
        b=poses.length-1;
        if (!inside(poses[b])) return reply('not_observed','not_on_final_mark',{leg:i});
        a=b;
        while (a>first && inside(poses[a-1]) && distance(poses[a-1],poses[b])<=holdM+eps) a--;
      } else {
        while (span(rows,a,b).min<m.dwellMs && b+1<poses.length &&
            inside(poses[b+1]) && distance(poses[b+1],poses[a])<=holdM+eps) b++;
      }
      const time=span(rows,a,b);
      hits.push({id:m.id,first:a,last:b,dwellMs:time});
      if (time.max<m.dwellMs) return reply('not_observed','dwell_too_short',{leg:i});
      if (time.min<m.dwellMs) return reply('inconclusive','dwell_clock_bounds',{leg:i});
    }
    return reply('observed','sampled_ordered_legs_and_dwell');
  }

  return {globals:{trail:{plan,audit}}};
}
