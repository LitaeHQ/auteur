// Compare independent supplied camera and cast streams. Matching poses are not matching pixels.
import {axesFromRotation,obbCorners,toLocal} from './spatial.mjs';

const ex='const spec={lead:"van",boxes:{van:{min:[-1,-1,0],max:[1,1,2]}},keys:[{at:0,poses:{van:{pos:[0,0,0],yawDeg:0}}},{at:2,poses:{van:{pos:[0,4,0],yawDeg:35}}}],offsets:[[0,-7,3]],lenses:[45]}; ';
export const api=[{
  name:'tracking.auditTake', sig:'tracking.auditTake(spec,{camera,final,cast,maxPairMs=60,maxGapMs=250,maxLagMs=50,tolM=0.1,tolDeg=2,tolFov=1,screenTol=0.04,start=0,limit=8})',
  returns:'{state,source:"provided",complete,camera,cast,framing,pairGaps,rows,next,executed:false,visibility:null}',
  required:['state','source','camera','cast','framing','executed','visibility'],
  tags:['moving shot','tracking','independent camera','cast','projection','framing','timing','evidence'],
  summary:'Offline. Replay the original tracking.plan inputs, then compare an independently collected camera stream (chronological timeline.status results and normal completion) to a cast stream ({takeId,rows} where rows are continuity.frames on the same host clock). Match each camera read to a distinct tight pose interval containing its playhead and host timestamps. Reports camera deviation, observed cast under the intended camera, and combined observed projection separately. No interpolation of evidence, identity check, game request, footage or visual proof. See docs/tracking-audit.md.',
  example:ex+'return tracking.auditTake(spec,{camera:[],final:null,cast:{takeId:null,rows:[]}})',
}];

const eps=1e-8, deg=180/Math.PI;
const inside=(n,lo,hi)=>Number.isFinite(n)&&n>=lo&&n<=hi;
const vector=v=>Array.isArray(v)&&v.length===3&&Array.from(v).every(n=>inside(n,-1e6,1e6));
const dict=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const time=x=>inside(x,0,Number.MAX_SAFE_INTEGER);
const round=x=>+x.toFixed(5);
const short = (x,k) => Object.hasOwn(x,k) ? x[k] : undefined;
const common={source:'provided',executed:false,visibility:null,semanticVerdict:null,worldClearance:null};
const limits='Caller supplied scope, clocks, camera, bindings and model extents. A matched pair bounds timing only; poses need not be simultaneous or describe rendered action. No dimensions, identities, cleanup, occlusion, pixels or runtime verified.';

function viewOf(pos,rot,fov) { return {pos,axes:axesFromRotation(rot),fov}; }
function intended({pos,target,fov}) {
  const [x,y,z]=target.map((n,i)=>n-pos[i]);
  return viewOf(pos,[deg*Math.atan2(z,Math.hypot(x,y)),0,deg*Math.atan2(-x,y)],fov);
}
function viewError(a,b) {
  return {
    metres:Math.hypot(...a.pos.map((v,i)=>v-b.pos[i])),
    degrees:2*deg*Math.asin(Math.min(1,Math.hypot(...['right','forward','up'].flatMap(k=>
      a.axes[k].map((n,i)=>n-b.axes[k][i])))/Math.sqrt(8))),
    fov:Math.abs(a.fov-b.fov),
  };
}
function project(camera,corners,aspect) {
  const half=Math.tan(camera.fov/(2*deg));
  const frame={pos:camera.pos,...camera.axes};
  let l=Infinity,r=-Infinity,t=Infinity,b=-Infinity,nearest=Infinity;
  for (const p of corners) {
    const [x,y,z]=toLocal(frame,p);
    nearest=Math.min(nearest,y);
    if(y<.05) continue;
    const u=.5+x/(2*half*y*aspect),v=.5-z/(2*half*y);
    l=Math.min(l,u);r=Math.max(r,u);t=Math.min(t,v);b=Math.max(b,v);
  }
  return nearest<.05?{depthM:round(nearest)}:{box:[l,t,r,b]};
}
function diagnose(view,subjects,planned,model,tol) {
  let first=null,priority=0,worstEdgeDelta=0;
  const issue=(row,n)=>{ if (n>priority) { first=row; priority=n; } };
  let smallestEdge=Infinity;
  for(const {role,corners} of subjects) {
    const p=project(view,corners,model.aspect);
    if(!p.box) {issue({role,reason:'corner-behind-near-plane',depthM:p.depthM},4);continue;}
    const [l,t,r,b]=p.box, height=b-t, edge=Math.min(l,t,1-r,1-b);
    smallestEdge=Math.min(smallestEdge,edge);
    const ref=planned.find(s=>s.role===role), ideal=[ref.left,ref.top,ref.right,ref.bottom];
    const delta=Math.max(...p.box.map((v,i)=>Math.abs(v-ideal[i])));
    worstEdgeDelta=Math.max(worstEdgeDelta,delta);
    const reason=edge<model.margin-eps?'outside-safe-frame':
      height<model.minHeight-eps?'subject-too-small':height>model.maxHeight+eps?'subject-too-large':
      delta>tol+eps?'projected-composition-drift':null;
    if(reason) issue({role,reason,edge:round(edge),height:round(height),edgeDelta:round(delta)},
      reason==='outside-safe-frame'?3:reason==='projected-composition-drift'?1:2);
  }
  return {state:first?'mismatch':'match',firstIssue:first,worstEdgeDelta:round(worstEdgeDelta),
    smallestEdge:Number.isFinite(smallestEdge)?round(smallestEdge):null};
}

export function install({globals,GtaError}) {
  const fail=why=>{throw new GtaError('tracking.auditTake: '+why);};
  const need=(x,why)=>{if(!x) fail(why);};
  const exact=(obj,ks)=>dict(obj)&&Object.keys(obj).every(k=>ks.includes(k));
  function auditTake(input,options) {
    need(exact(options,['camera','final','cast','maxPairMs','maxGapMs','maxLagMs','tolM','tolDeg','tolFov','screenTol','start','limit']),
      'expected camera, final, cast and bounded options');
    const {camera,final,cast,maxPairMs=60,maxGapMs=250,maxLagMs=50,tolM=.1,tolDeg=2,tolFov=1,screenTol=.04,start=0,limit=8}=options;
    need(Array.isArray(camera)&&camera.length<=120&&exact(cast,['takeId','rows'])&&
      Array.isArray(cast.rows)&&cast.rows.length<=120,'supply at most 120 camera and 120 cast rows');
    need(inside(maxPairMs,1,250)&&inside(maxGapMs,10,5000)&&inside(maxLagMs,1,250)&&
      inside(tolM,0,3)&&inside(tolDeg,0,45)&&inside(tolFov,0,45)&&inside(screenTol,0,.5),'invalid max interval or tolerance');
    need(Number.isInteger(start)&&inside(start,0,camera.length)&&Number.isInteger(limit)&&inside(limit,1,12),'invalid result page');

    const p=globals.tracking.plan(input);
    const counts=()=>({matched:0,mismatched:0,unresolved:0,firstMismatch:null});
    const result={...common,state:'inconclusive',complete:false,camera:counts(),cast:counts(),framing:counts(),
      pairGaps:null,firstIssue:null,issues:[],rows:[],next:null,limits};
    if (p.state!=='planned') return {...result,state:'blocked',blocked:p.blocked};
    const names=Object.keys(input.boxes), model=p.constraints;
    const duration=p.sequence.duration, durationMs=duration*1000;
    const rows=Array.from(cast.rows);
    let lastEnd=-1;
    for(const r of rows) {
      need(dict(r)&&time(r.startMs)&&time(r.endMs)&&r.startMs>lastEnd&&r.endMs>=r.startMs,
        'cast intervals must be finite, ordered and non-overlapping');
      lastEnd=r.endMs;
    }
    const {requestedMs,playingMs,endedMs,nowMs}=final?.clock ?? {};
    const stable=r=>r?.id===final?.id&&r.loop===false&&r.cycles===0&&
      Number.isFinite(r.duration)&&Math.abs(r.duration*1000-durationMs)<=1;
    const validClock=typeof final?.id==='string'&&final.id.length>0&&final.id.length<=96&&
      [requestedMs,playingMs,endedMs].every(time)&&requestedMs<=playingMs&&endedMs>playingMs;
    const declaredScope=validClock&&cast.takeId===final.id;
    result.complete=!!(validClock&&stable(final)&&final.state==='verified'&&final.ok===true&&
      final.playback==='completed'&&final.endedBy==='completed'&&time(nowMs)&&nowMs>=endedMs&&
      Number.isFinite(final.seconds)&&Math.abs(final.seconds*1000-durationMs)<=1&&
      inside(endedMs-playingMs,durationMs-1,durationMs+maxLagMs));
    let lastAt=-1,lastTime=-1,camId,previousPairMs=0,maxSeenGap=0,pairs=0,gapCount=0;
    const usedPose=new Set();
    function tally(key,v,row) {
      const o=result[key];
      if(v.state==='match') o.matched++;
      else if(v.state==='mismatch') {
        o.mismatched++;
        o.firstMismatch??={index:row.index,at:row.at,...v};
      } else {
        o.unresolved++;
        result.firstIssue??={index:row.index,at:row.at,reason:v.reason};
      }
    }
    function gap(at) {
      const dt=at-previousPairMs;
      if(dt>maxSeenGap) maxSeenGap=dt;
      if(dt>maxGapMs+eps) gapCount++;
      previousPairMs=at;
    }
    const out=Array.from(camera,(st,index)=>{
      const at=st?.seconds, c=st?.camera, host=st?.clock?.nowMs;
      const row={index,at:Number.isFinite(at)?at:null};
      const skipped=reason=>{
        if(!row.camera) row.camera={state:'unknown',reason};
        row.cast=row.framing={state:'unknown',reason};
        result.firstIssue??={index,at:row.at,reason};
        return row;
      };
      if(!validClock) return skipped('no-bounded-take-clock');
      if(!stable(st)||st.clock?.playingMs!==playingMs||st.clock?.requestedMs!==requestedMs) return skipped('different-camera-take');
      if(st.playback!=='playing'||!inside(at,0,duration)||!time(host)||host>=endedMs||host<playingMs)
        return skipped('not-an-in-window-playback-sample');
      const targetMs=playingMs+at*1000;
      if(at<=lastAt||host<=lastTime) return skipped('repeated-or-unordered-camera-sample');
      lastAt=at;lastTime=host;
      if(!inside(host-targetMs,-1,maxLagMs)) return skipped('stale-camera-playhead');
      if(st.state!=='verified'||st.ok!==true||c?.exists!==true||c.rendering!==true||
        c.leaseHeld!==true||c.leaseOwner!==final.id||!Number.isSafeInteger(c.camId)||c.camId<0||
        !vector(c.pos)||!vector(c.rot)||!inside(c.fov,1,179))
        return skipped('unverified-camera-readback');
      if(camId!==undefined&&camId!==c.camId) return skipped('camera-identity-changed');
      camId=c.camId;

      const forecast=globals.tracking.frame(p,at);
      if(forecast.state!=='predicted') return skipped('authored-framing-fails-at-this-read');
      const expected=intended(forecast.view), observed=viewOf(c.pos,c.rot,c.fov);
      const err=viewError(expected,observed);
      const differs=err.metres>tolM+eps||err.degrees>tolDeg+eps||err.fov>tolFov+eps;
      row.camera={state:differs?'mismatch':'match',error:Object.fromEntries(Object.entries(err).map(([k,v])=>[k,round(v)]))};
      if(!declaredScope) return skipped('different-declared-cast-take');
      const lo=Math.min(targetMs,host), hi=Math.max(targetMs,host);
      const i=rows.findIndex(r=>r.startMs<=lo&&r.endMs>=hi);
      if(i<0) return skipped('no-pose-bracket-for-camera-read');
      const r=rows[i];
      if(r.endMs-r.startMs>maxPairMs||r.startMs<playingMs||r.endMs>=endedMs) return skipped('pose-bracket-wide-or-outside-take');
      if(usedPose.has(i)) return skipped('pose-bracket-already-used');
      if(!dict(r.poses)||!names.every(n=>{const s=short(r.poses,n);return vector(s?.pos)&&vector(s?.rotDeg);}))
        return skipped('incomplete-cast-pose');

      const geometry=names.map(role=>{
        const {pos,rotDeg}=r.poses[role], {min,max}=input.boxes[role];
        return {role,corners:obbCorners({pos,...axesFromRotation(rotDeg)},min,max)};
      });
      usedPose.add(i);
      pairs++;
      gap(Math.min(durationMs,Math.max(0,at*1000)));
      row.pair={poseIndex:i,spanMs:round(r.endMs-r.startMs),lagMs:round(host-targetMs)};
      row.cast=diagnose(expected,geometry,forecast.subjects,model,screenTol);
      row.framing=diagnose(observed,geometry,forecast.subjects,model,screenTol);
      return row;
    });
    for(const row of out) for(const key of ['camera','cast','framing']) tally(key,row[key],row);
    gap(durationMs);
    result.pairGaps={count:gapCount,maxSeenMs:round(maxSeenGap),limitMs:maxGapMs,pairs};
    const anyBad=['camera','cast','framing'].some(k=>result[k].mismatched>0);
    const anyUnknown=['camera','cast','framing'].some(k=>result[k].unresolved>0);
    if(!validClock) result.issues.push('no-bounded-take-clock');
    else if(!result.complete) result.issues.push('take-completion-unconfirmed');
    if(validClock&&!declaredScope) result.issues.push('different-declared-cast-take');
    if(pairs<2) result.issues.push('too-few-distinct-paired-reads');
    if(gapCount) result.issues.push('paired-read-gap');
    if(anyUnknown) result.issues.push('unusable-samples');
    result.state=anyBad?'contradicted':result.issues.length?'inconclusive':'sampled';
    result.rows=out.slice(start,start+limit);
    result.next=start+limit<out.length?start+limit:null;
    return result;
  }
  return {into:{tracking:{auditTake}}};
}

export const checks=[{name:'missing independent streams fail closed without contacting the game',
  code:ex+'const r=tracking.auditTake(spec,{camera:[],final:null,cast:{takeId:null,rows:[]}});return r.state==="inconclusive" && r.source==="provided" && !r.executed && r.visibility===null'}];
