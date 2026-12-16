// Plan a moving look-at camera without driving it. Static world boxes,
// authored path, unknown lenses. No addon, scene, capture or entity reads.
import { axesFromRotation, obbCorners, toLocal } from './spatial.mjs';

const tags = ['dolly', 'zoom', 'lens', 'spline', 'camera motion', 'keyframes', 'framing', 'previsualization'];
const example = 'const move = dolly.plan({boxes:{lead:{min:[-.3,-.3,0],max:[.3,.3,2],frame:{pos:[0,0,0],rot:[0,0,0]}}},keys:[{at:0,pos:[0,-8,1],target:[0,0,1]},{at:3,pos:[0,-4,1],target:[0,0,1],ease:"smooth"}],minHeight:.4,maxHeight:.7}); ';
export const api = [{
  name: 'dolly.plan', tags,
  sig: 'dolly.plan({boxes, keys, spline?, fps?, aspect?, margin?, minHeight?, maxHeight?, preferredFov?, maxZoomDegSec?, maxSpeedMps?, maxTurnDegSec?})',
  returns: '{state:"planned"|"blocked", sequence?, segments?, blocked?, executed:false, visibility:null}',
  required: ['state', 'executed', 'visibility'],
  summary: 'Offline continuous camera move. Supply 1..6 stationary spatial.box results by role, and 2..16 timeline keys {at,pos,target,ease?,fov?} starting at zero seconds. Solve missing vertical FOVs together, preserving pinned lenses. Project all box corners throughout the move at a bounded sampling rate, including Catmull-Rom overshoot. Limit projected height fractions, movement, turn and zoom rates. Return a candidate for timeline.probe, or a conflict with time and segment. No clearance or visual proof. See docs/dolly.md.',
  example: example + 'return move',
}, {
  name: 'dolly.frame', tags,
  sig: 'dolly.frame(move, at)',
  returns: '{state:"predicted"|"blocked", view?, subjects?, blocked?, executed:false, visibility:null}',
  required: ['state', 'executed', 'visibility'],
  summary: 'Offline. Scrub an original planned dolly.plan move in the same script at any second, including between grid samples. Get a look-at view, predicted unclipped screen rectangles, movement and lens rates. Does not read the camera or infer visibility.',
  example: example + 'return dolly.frame(move,1.5)',
}, {
  name: 'dolly.audit', tags:[...tags,'verify motion','timeline status','camera readback','timed evidence'],
  sig: 'dolly.audit(move, {samples, final, maxGapMs=250, maxLagMs=100, tolM=0.05, tolDeg=1, tolFov=0.5, start=0, limit=12})',
  returns: '{state:"sampled"|"contradicted"|"inconclusive",source:"provided",matched,mismatched,unresolved,gaps,largestGap,firstMismatch,firstIssue,rows,next,executed:false,visibility:null}',
  required: ['state','executed','visibility'],
  summary: 'Offline. Compare up to 120 supplied chronological timeline.status results to the original dolly move at each reported playhead. Supply the same timeline completed normally as final. Compare position m, orientation and vertical lens degrees. Stale, paused, mixed or out-of-window readings do not count; a partial reply cannot earn a match. Require bounded gaps including both ends. Never infer timing from later capture timestamps. Return one bounded page of rows and totals over all reads. No motion between samples, capture, visibility, or clearance verdict. See docs/dolly.md.',
  example: example + 'return dolly.audit(move,{samples:[],final:null})',
}];

const deg = 180 / Math.PI;
const between = (x,lo,hi) => Number.isFinite(x) && x >= lo && x <= hi;
const object = x => x && typeof x === 'object' && !Array.isArray(x);
const vector = x => Array.isArray(x) && x.length === 3 && Array.from(x).every(n => between(n,-1e6,1e6));
const clamp = (x,lo,hi) => Math.min(hi,Math.max(lo,x));
const scope = {
  source:'supplied', executed:false, visibility:null, clearance:null, semanticVerdict:null,
  limits:'Predicted stationary box geometry at samples only. Check gaps, motion, clearance, occlusion and actual images separately.',
};
const fail = (segment,at,reason,detail) => ({ ...scope, state:'blocked', blocked:{ segment,at,reason,...detail } });
const peak = ease => ease === 'smooth' ? 1.5 : ease === 'linear' ? 1 : 2;

// Match timeline.cpp Curve::sample on the supported subset. Ease belongs to
// the arriving key; only position is splined. Also evaluate du/dt and dpos/dt
// to detect high speed even when two consecutive samples are close together.
function pose({ keys,spline }, i, fraction) {
  const a = keys[i], b = keys[i+1];
  const t = fraction, dt = b.at-a.at;
  let u = t, slope = 1;
  if (b.ease === 'in') { u = t*t; slope = 2*t; }
  if (b.ease === 'out') { u = t*(2-t); slope = 2-2*t; }
  if (b.ease === 'smooth') { u = t*t*(3-2*t); slope = 6*t*(1-t); }
  const du = slope/dt;
  const pos = [], vel = [], target = [], delta = [], rate = [];
  for (let k=0;k<3;k++) {
    const x = a.pos[k], y = b.pos[k];
    if (spline) {
      const p = (keys[i-1] ?? a).pos[k], q = (keys[i+2] ?? b).pos[k];
      const m = y-p, n = 2*p-5*x+4*y-q, r = 3*(x-y)+q-p;
      pos.push(x + 0.5*u*(m+u*(n+u*r)));
      vel.push(0.5*du*(m+u*(2*n+3*u*r)));
    } else {
      pos.push(x+u*(y-x)); vel.push(du*(y-x));
    }
    const change = b.target[k]-a.target[k];
    target.push(a.target[k]+u*change);
    delta.push(target[k]-pos[k]);
    rate.push(du*change-vel[k]);
  }
  const [x,y,z] = delta, [dx,dy,dz] = rate;
  const h = Math.hypot(x,y);
  if (h < 1e-6) return null;
  const yawRate = (x*dy-y*dx)/(h*h);
  const pitchRate = (h*dz-z*(x*dx+y*dy)/h)/(h*h+z*z);
  return { pos,target,u,du, speedMps:Math.hypot(...vel), turnDegSec:deg*Math.hypot(yawRate,pitchRate),
    ...axesFromRotation([deg*Math.atan2(z,h),0,deg*Math.atan2(-x,y)]) };
}

// Unclipped normalized offsets from frame centre at tan(FOV/2)=1.
// Widening the lens shrinks every offset by the same positive factor.
function project(scene, i, fraction) {
  const a = scene.keys[i], b = scene.keys[i+1];
  const at = fraction === 1 ? b.at : a.at+(b.at-a.at)*fraction;
  const camera = pose(scene,i,fraction);
  if (!camera) return fail(i,at,'vertical or coincident aim');
  const { speedMps,turnDegSec,u } = camera;
  for (const [metric,value,limit] of [['speedMps',speedMps,scene.maxSpeedMps],['turnDegSec',turnDegSec,scene.maxTurnDegSec]]) {
    if (value > limit+1e-8) return fail(i,at,'motion limit',{ metric,value,limit,secondsAtLeast:(b.at-a.at)*value/limit });
  }
  let lo = 10, hi = 130, lowerBy = 'lens minimum', upperBy = 'lens maximum';
  let edge = 0, shortest = Infinity, tallest = 0;
  const bounds = [];
  for (const { role,corners } of scene.cast) {
    let l = Infinity, r = -Infinity, t = Infinity, btm = -Infinity;
    for (const corner of corners) {
      const [x,y,z] = toLocal(camera,corner);
      if (y < 0.05) return fail(i,at,'corner behind near plane',{ role,depthM:y });
      const dx = x/(2*y*scene.aspect), dy = -z/(2*y);
      l = Math.min(l,dx); r = Math.max(r,dx);
      t = Math.min(t,dy); btm = Math.max(btm,dy);
    }
    const extent = Math.max(-l,r,-t,btm), height = btm-t;
    const min = 2*deg*Math.atan(Math.max(extent/(0.5-scene.margin),height/scene.maxHeight));
    const max = scene.minHeight ? 2*deg*Math.atan(height/scene.minHeight) : 130;
    if (min > lo) { lo = min; lowerBy = role; }
    if (max < hi) { hi = max; upperBy = role; }
    edge = Math.max(edge,extent);
    shortest = Math.min(shortest,height);
    tallest = Math.max(tallest,height);
    bounds.push({ role,l,r,t,btm });
  }
  if (lo > hi+1e-9) return fail(i,at,'no lens fits this frame',{ minFov:lo,maxFov:hi,lowerBy,upperBy });
  return { at,u,lo,hi,edge,shortest,tallest,camera,bounds };
}

// The unknowns in a segment are its start and end FOV (x,y). Each sample
// contributes two half-planes, lo <= (1-u)x + uy <= hi. Clip a convex polygon
// so we don't commit to a lens before learning what the next segments need.
function clip(poly, a, b, limit) {
  const out = [];
  let p = poly.at(-1);
  for (const q of poly) {
    const d = a*p[0]+b*p[1]-limit, e = a*q[0]+b*q[1]-limit;
    if ((d > 1e-10) !== (e > 1e-10)) {
      const t = clamp(d/(d-e),0,1);
      out.push([p[0]+t*(q[0]-p[0]), p[1]+t*(q[1]-p[1])]);
    }
    if (e <= 1e-10) out.push(q);
    p = q;
  }
  return out;
}

const lensRange = key => key.fov === undefined ? [10,130] : [key.fov,key.fov];
const interval = (poly,k) => {
  const values = poly.map(p => p[k]);
  return [Math.min(...values),Math.max(...values)];
};

function solve(scene) {
  const { keys,spline,steps,maxZoomDegSec,preferredFov } = scene;
  const regions = [], rows = [];
  let [lo,hi] = lensRange(keys[0]);
  for (const [i,n] of steps.entries()) {
    const a = keys[i], b = keys[i+1];
    const [min,max] = lensRange(b);
    let polygon = [[lo,min],[hi,min],[hi,max],[lo,max]];
    const jump = maxZoomDegSec*(b.at-a.at)/peak(b.ease);
    polygon = clip(clip(polygon,1,-1,jump),-1,1,jump);
    if (!polygon.length) return fail(i,b.at,'zoom limit cannot reach pinned lens',{ startFov:[lo,hi],endFov:b.fov,maxChange:jump });
    const samples = [];
    for (let j=0;j<=n;j++) {
      const sample = project(scene,i,j/n);
      if (sample.blocked) return sample;
      const { at,u,lo:minFov,hi:maxFov,edge,shortest,tallest,camera } = sample;
      const { speedMps,turnDegSec } = camera;
      polygon = clip(clip(polygon,1-u,u,maxFov),u-1,-u,-minFov);
      if (!polygon.length) return fail(i,at,'no compatible lens interpolation',{
        minFov,maxFov,startFov:[lo,hi],endFov:[min,max],maxChange:Math.min(120,jump),
        hint:'Check pinned lenses or zoom rate, or insert another key and replan the entire path.',
      });
      samples.push({ at,u,minFov,maxFov,edge,shortest,tallest,speedMps,turnDegSec });
    }
    regions.push(polygon);
    rows.push(samples);
    // Any end value in the projection has a feasible prefix, by convexity.
    [lo,hi] = interval(polygon,1);
  }

  // Pick a feasible final lens, then prefer no zoom on the way back.
  const lenses = [];
  lenses[steps.length] = keys.at(-1).fov ?? clamp(preferredFov,lo,hi);
  for (let i=steps.length-1;i>=0;i--) {
    const end = lenses[i+1];
    const slice = clip(clip(regions[i],0,1,end),0,-1,-end);
    if (!slice.length) return fail(i,keys[i].at,'numerically unstable lens fit');
    lenses[i] = keys[i].fov ?? clamp(end,...interval(slice,0));
  }
  // Check the actual chosen track, not just its individual feasible intervals.
  const segments = [];
  for (const [i,samples] of rows.entries()) {
    const a = keys[i], b = keys[i+1], delta = lenses[i+1]-lenses[i];
    const zoomDegSec = Math.abs(delta)*peak(b.ease)/(b.at-a.at);
    let margin = 1, minHeight = Infinity, maxHeight = 0, speedMps = 0, turnDegSec = 0, tightestAt;
    for (const s of samples) {
      const fov = lenses[i]+s.u*delta, scale = Math.tan(fov/(2*deg));
      if (!between(fov,s.minFov-1e-8,s.maxFov+1e-8) || zoomDegSec > maxZoomDegSec+1e-8)
        return fail(i,s.at,'numerically unstable lens fit');
      const space = 0.5-s.edge/scale;
      if (space < margin) { margin = space; tightestAt = s.at; }
      minHeight = Math.min(minHeight,s.shortest/scale);
      maxHeight = Math.max(maxHeight,s.tallest/scale);
      speedMps = Math.max(speedMps,s.speedMps);
      turnDegSec = Math.max(turnDegSec,s.turnDegSec);
    }
    segments.push({ samples:samples.length,margin,tightestAt,minHeight,maxHeight,speedMps,turnDegSec,zoomDegSec });
  }
  const track = { name:'dolly',kind:'camera',spline,keys:keys.map((k,i) => ({...k,pos:[...k.pos],target:[...k.target],fov:lenses[i]})) };
  return { ...scope,state:'planned', sequence:{ duration:keys.at(-1).at, tracks:[track] }, segments,
    samples:1+steps.reduce((a,b) => a+b,0) };
}

export function install({ GtaError }) {
  const planned = new WeakMap();
  function need(ok,why) { if (!ok) throw new GtaError('dolly: '+why); }
  function options(o,allowed) {
    need(object(o),'expected an object');
    for (const k of Object.keys(o)) need(allowed.includes(k),'unknown key: '+k);
  }

  function plan(input) {
    options(input,['boxes','keys','spline','fps','aspect','margin','minHeight','maxHeight','preferredFov',
      'maxZoomDegSec','maxSpeedMps','maxTurnDegSec']);
    const { boxes, keys, spline = false, fps = 30, aspect = 16/9, margin = 0.05, minHeight = 0, maxHeight = 1,
      preferredFov = 50, maxZoomDegSec, maxSpeedMps, maxTurnDegSec } = input;
    need(typeof spline === 'boolean' && Number.isInteger(fps) && between(fps,1,120),'check spline and fps');
    need(between(aspect,0.25,4) && between(margin,0,0.45) && between(preferredFov,10,130),'check aspect, margin and preferredFov');
    need(between(minHeight,0,1) && between(maxHeight,0.001,1) && minHeight <= maxHeight,'check minHeight and maxHeight');
    need(maxZoomDegSec === undefined || between(maxZoomDegSec,0,1e6),'invalid maxZoomDegSec');
    for (const rate of [maxSpeedMps,maxTurnDegSec])
      need(rate === undefined || between(rate,0.001,1e6),'maxSpeedMps and maxTurnDegSec must be positive');
    need(object(boxes) && between(Object.keys(boxes).length,1,6),'supply 1..6 stationary boxes by role');
    const cast = Object.keys(boxes).map(role => {
      need(/^[a-zA-Z][\w-]{0,31}$/.test(role) && !Object.hasOwn(Object.prototype,role),'invalid role');
      const box = boxes[role];
      need(vector(box?.min) && vector(box.max) && box.min.every((x,k) => x < box.max[k]) &&
        vector(box.frame?.pos) && vector(box.frame.rot),role+' needs min, max and frame:{pos,rot}');
      const f = { pos:box.frame.pos, ...axesFromRotation(box.frame.rot) };
      return { role,corners:obbCorners(f,box.min,box.max) };
    });
    need(Array.isArray(keys) && between(keys.length,2,16),'supply 2..16 keys');
    const steps = [];
    let last = 0;
    const path = Array.from(keys,(key,i) => {
      options(key,['at','pos','target','fov','ease']);
      const { at,pos,target,fov,ease = 'linear' } = key;
      need(between(at,0,60) && (i === 0 ? at === 0 : at-last >= 0.001-1e-12),'start at 0 and increase by at least 1 ms, up to 60 s');
      need(vector(pos) && vector(target),'each key needs world pos and target vectors');
      need(fov === undefined || between(fov,10,130),'invalid fov');
      need(['linear','smooth','in','out'].includes(ease),'invalid ease');
      if (i) steps.push(Math.max(4,2*Math.ceil((at-last)*fps/2)));
      last = at;
      return { at,pos:[...pos],target:[...target],fov,ease };
    });
    need(steps.reduce((a,b) => a+b,0) <= 1800,'over 1800 intervals; reduce fps or shorten the move');
    const scene = { cast,keys:path,spline,steps,aspect,margin,minHeight,maxHeight,preferredFov,
      maxZoomDegSec:maxZoomDegSec ?? Infinity,maxSpeedMps:maxSpeedMps ?? Infinity,maxTurnDegSec:maxTurnDegSec ?? Infinity };
    const result = solve(scene);
    if (!result.blocked) {
      scene.lenses = result.sequence.tracks[0].keys.map(k => k.fov);
      planned.set(result,scene);
    }
    return result;
  }

  function frame(move,at) {
    const scene = planned.get(move);
    need(scene,'supply an original planned move from this script');
    const { keys,lenses } = scene;
    need(between(at,0,keys.at(-1).at),'time outside the move');
    const i = Math.min(keys.findLastIndex(k => k.at <= at),keys.length-2);
    const sample = project(scene,i,(at-keys[i].at)/(keys[i+1].at-keys[i].at));
    if (sample.blocked) return sample;
    const { pos,target,du,speedMps,turnDegSec } = sample.camera;
    const change = lenses[i+1]-lenses[i], fov = lenses[i]+sample.u*change;
    const view = { pos,target,fov };
    if (!between(fov,sample.lo-1e-8,sample.hi+1e-8))
      return fail(i,at,'lens misses framing between samples',{ view,minFov:sample.lo,maxFov:sample.hi });
    const scale = Math.tan(fov/(2*deg));
    const subjects = sample.bounds.map(({ role,l,r,t,btm }) => ({
      role,left:0.5+l/scale,right:0.5+r/scale,top:0.5+t/scale,bottom:0.5+btm/scale,height:(btm-t)/scale,
    }));
    return { ...scope,state:'predicted',at,segment:i,view,subjects,speedMps,turnDegSec,zoomDegSec:Math.abs(change)*du };
  }


  // Compare clocked engine camera replies, not the command's channel values
  // or the timestamp of a later image. Never interpolate a missing observation.
  function audit(move,input) {
    const scene = planned.get(move);
    need(scene,'supply an original planned move from this script');
    options(input,['samples','final','maxGapMs','maxLagMs','tolM','tolDeg','tolFov','start','limit']);
    const {samples,final,maxGapMs=250,maxLagMs=100,tolM=.05,tolDeg=1,tolFov=.5,start=0,limit=12} = input;
    need(Array.isArray(samples) && samples.length<=120,'supply up to 120 chronological status samples');
    need(between(maxGapMs,1,5000) && between(maxLagMs,1,500) &&
      between(tolM,0,2) && between(tolDeg,0,45) && between(tolFov,0,45),'invalid timing or error limits');
    need(Number.isInteger(start) && between(start,0,samples.length) &&
      Number.isInteger(limit) && between(limit,1,16),'invalid sample page');
    const durationMs = scene.keys.at(-1).at * 1000;
    const time = t => between(t,0,1e12);
    const {requestedMs,playingMs,endedMs,nowMs} = final?.clock ?? {};
    const stable = st => st?.id === final?.id && st.loop === false && st.cycles === 0 &&
      Number.isFinite(st.duration) && Math.abs(1000*st.duration-durationMs)<=1;
    const hasClock = typeof final?.id === 'string' && final.id.length>0 && final.id.length<=96 &&
      [requestedMs,playingMs,endedMs].every(time) && requestedMs <= playingMs && endedMs > playingMs;
    const complete = !!(hasClock && stable(final) && final.state === 'verified' && final.ok === true &&
      final.playback === 'completed' && final.endedBy === 'completed' &&
      Number.isFinite(final.seconds) && Math.abs(final.seconds*1000-durationMs)<=1 &&
      time(nowMs) && nowMs>=endedMs && endedMs-playingMs>=durationMs-1 && endedMs-playingMs<=durationMs+maxLagMs);
    const reasons = [];
    if (!hasClock) reasons.push('no bounded host-clock window from a single take');
    else if (!complete) reasons.push('normal completion of the planned move is unconfirmed');
    let matched = 0, mismatched = 0, unresolved = 0, firstMismatch = null, firstIssue = null;
    let lastAt = -1, lastClock = -1, camId, previous = {index:null,atMs:0};
    let gaps = 0, maxObservedGapMs = 0, largestGap = null;
    function observeGap(next) {
      const ms = next.atMs - previous.atMs;
      if (ms > maxGapMs + 1e-8) gaps++;
      if (ms > maxObservedGapMs) {
        maxObservedGapMs = ms;
        largestGap = {fromMs:previous.atMs,toMs:next.atMs,ms,after:previous.index,before:next.index};
      }
      previous = next;
    }
    const rows = Array.from(samples,(st,index) => {
      const at = st?.seconds, sampleMs = st?.clock?.nowMs, c = st?.camera;
      const row = {index,at:Number.isFinite(at)?at:null,status:'unknown'};
      const issue = why => {
        row.issue = why;
        unresolved++;
        firstIssue ??= row;
        return row;
      };
      if (!hasClock) return issue('unknown take window');
      if (!stable(st) || st.clock?.playingMs !== playingMs || st.clock?.requestedMs !== requestedMs)
        return issue('different timeline, clock, duration or loop');
      if (!between(at,0,durationMs/1000) || !time(sampleMs) ||
          sampleMs < playingMs || sampleMs >= endedMs)
        return issue('outside take');
      if (st.playback !== 'playing') return issue('not an active playback observation');
      if (at<=lastAt || sampleMs<=lastClock) return issue('repeated or out-of-order observation');
      lastAt=at;
      lastClock=sampleMs;
      const lagMs = sampleMs-playingMs-at*1000;
      if (lagMs < -1 || lagMs > maxLagMs) {
        row.lagMs = lagMs;
        return issue('playhead and host clock disagree or read is stale');
      }
      if (!['verified','partial'].includes(st.state) || !c || c.exists !== true || c.rendering !== true ||
          c.leaseHeld !== true || c.leaseOwner !== final.id || !Number.isSafeInteger(c.camId) || c.camId<0 ||
          !vector(c.pos) || !vector(c.rot) || !between(c.fov,1,179))
        return issue('scripted camera pose not confirmed');
      camId ??= c.camId;
      if (c.camId!==camId) return issue('rendering camera identity changed');
      const predicted = frame(move,at);
      if (predicted.state !== 'predicted') {
        row.conflict = predicted.blocked?.reason;
        return issue('draft framing fails at this timestamp');
      }
      const {pos,target,fov} = predicted.view, [x,y,z] = target.map((n,k) => n-pos[k]);
      const want = axesFromRotation([deg*Math.atan2(z,Math.hypot(x,y)),0,deg*Math.atan2(-x,y)]);
      const got = axesFromRotation(c.rot);
      const metres = Math.hypot(...pos.map((n,k) => n-c.pos[k]));
      const radians = 2*Math.asin(Math.min(1,Math.hypot(...['right','forward','up'].flatMap(a =>
        want[a].map((n,k) => n-got[a][k]))) / Math.sqrt(8)));
      row.error = {m:metres,deg:radians*deg,fov:Math.abs(c.fov-fov)};
      if (row.error.m > tolM+1e-8 || row.error.deg > tolDeg+1e-8 || row.error.fov > tolFov+1e-8) {
        row.status = 'mismatch';
        mismatched++;
        firstMismatch ??= row;
      } else {
        if (st.state!=='verified' || st.ok!==true) return issue('timeline readback was partial');
        row.status = 'match';
        matched++;
      }
      observeGap({index,atMs:at*1000});
      return row;
    });
    observeGap({index:null,atMs:durationMs});
    if (matched+mismatched<2) reasons.push('fewer than two usable camera observations');
    if (gaps) reasons.push('at least one observation gap exceeds maxGapMs');
    if (unresolved) reasons.push('at least one observation is unusable');
    const state = mismatched ? 'contradicted' : reasons.length ? 'inconclusive' : 'sampled';
    return { ...scope,source:'provided',state,complete,durationMs,matched,mismatched,unresolved,
      limits:'Supplied timeline status and camera readbacks only. No claim between samples, no independent identity, clearance, occlusion or footage proof.',
      maxGapMs,gaps,largestGap,firstMismatch,firstIssue,reasons,rows:rows.slice(start,start+limit),
      next:start+limit<rows.length?start+limit:null };
  }

  return { globals:{ dolly:{ plan,frame,audit } } };
}
