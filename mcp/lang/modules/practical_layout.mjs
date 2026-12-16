// Geometric leads for one practical prop light. No renderer, ray or game call.
import { types } from 'node:util';
import { axesFromRotation, obbCorners, toLocal } from './spatial.mjs';

const ex = 'const patch=(x)=>({center:[x,10,1.5],right:[1,0,0],up:[0,0,1],sizeM:[2,2]}); const spec={view:{pos:[0,0,1.5],target:[0,10,1.5],fov:48,width:640,height:360},target:patch(-2.5),control:patch(3),fixture:{min:[-.2,-.2,-.3],max:[.2,.2,.3]},colour:[255,0,128]}; ';
export const api = [{
  name: 'practicalLayout.plan',
  sig: 'practicalLayout.plan({view,target,control,fixture,colour,offsets?,keepOut?,framePadPx=8,minControlGapM=0.25,maxTargetM=8,limit=6})',
  returns: '{ok,state,source,fixture,view,regions,candidates,summary,recommendation,unresolved,visualConfirmed:null}',
  tags: ['practical','place a lamp','receiving surface','lighting rig','control patch','measurement','fixed frame','out of frame'],
  summary: 'Offline. Supply a camera {pos,target,fov,width,height}, two matte patches {center,right,up,sizeM:[w,h]}, and a conservative fixture pivot box {min,max}. Test up to 24 offsets [right,outward,up] from the target patch. Reject bounds interfering with the frame, keep-outs and inadequate pivot distance separation from the control. Get interior screen regions and suggested practical.take parameters, without setting a camera or touching the game. This cannot predict illumination, shadows or visibility, and distance does not guarantee an untouched control.',
  example: ex+'return practicalLayout.plan(spec)',
}];

const MODEL = 'mint_light_hangingbulb_01b';
const coords = 1e5, eps = 1e-7;
const defaultOffsets = [[-1.6,.65,1.1],[1.6,.65,1.1],[-2.8,.65,1.1],[2.8,.65,1.1],
  [-3.6,1.2,1.6],[3.6,1.2,1.6],[-5.5,1.2,1.6],[5.5,1.2,1.6],
  [0,1.2,4.6],[0,1.2,-4.6]];
const sub = (a,b) => a.map((n,i)=>n-b[i]);
const add = (a,b) => a.map((n,i)=>n+b[i]);
const mul = (a,k) => a.map(n=>n*k);
const dot = (a,b) => a.reduce((n,x,i)=>n+x*b[i],0);
const norm = v => Math.hypot(...v);
const unit = v => mul(v,1/norm(v));
const clamp = (x,l,h) => Math.min(h,Math.max(l,x));
const rounded = n => Number(n.toFixed(3));
const cross = (a,b) => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const signed2 = ([ax,ay],[bx,by],[x,y]) => (bx-ax)*(y-ay)-(by-ay)*(x-ax);
const span = xs => [Math.min(...xs),Math.max(...xs)];
const overlaps = (a,b,margin=0) => a[0]<b[2]+margin && a[2]+margin>b[0] && a[1]<b[3]+margin && a[3]+margin>b[1];
const containedBox = (lo,hi) => ({min:lo,max:hi});
function overlapConvex(a,b) {
  const edges=[a,b].flatMap(p=>p.map((q,i)=>sub(p[(i+1)%p.length],q)));
  return !edges.some(([x,y])=>{
    const axis=[-y,x];
    const [al,ah]=span(a.map(p=>dot(p,axis)));
    const [bl,bh]=span(b.map(p=>dot(p,axis)));
    return ah+eps<bl || bh+eps<al;
  });
}
const intersects = (a,b) => a.min.every((x,k)=>x <= b.max[k]+eps && a.max[k]+eps >= b.min[k]);
const boxDistance = (p,b) => norm(p.map((x,k)=>x-clamp(x,b.min[k],b.max[k])));
const frameProjection = (p,c) => {
  const [x,y,z] = toLocal(c,p);
  return {depth:y, pixel:y > .05 ? [c.width*(.5+x/(2*c.tx*y)),c.height*(.5-z/(2*c.ty*y))] : null};
};
const roiToPixels = ([l,u,r,d],c) => [Math.floor(l*c.width),Math.floor(u*c.height),Math.ceil(r*c.width),Math.ceil(d*c.height)];

function planePatch(center,right,up,size) {
  const dx = mul(right,size[0]/2), dy = mul(up,size[1]/2);
  const corners = [[-1,-1],[1,-1],[1,1],[-1,1]].map(([x,y])=>add(center,add(mul(dx,x),mul(dy,y))));
  const min = [], max = [];
  for (let k=0;k<3;k++) [min[k],max[k]]=span(corners.map(p=>p[k]));
  return {center,right,up,normal:cross(right,up),corners,box:containedBox(min,max),size};
}
const nearestPatch = (p,s) => {
  const d = sub(p,s.center), [x,y] = [dot(d,s.right),dot(d,s.up)];
  return Math.hypot(x-clamp(x,-s.size[0]/2,s.size[0]/2),y-clamp(y,-s.size[1]/2,s.size[1]/2),dot(d,s.normal));
};

// Do not use the enclosing screen rectangle as a sampling mask. A yawed/pitched
// surface leaves background triangles inside it. Inscribe a conservative ROI using
// convex half-planes and recheck it after the actual analyzer's integer crop rules.
function region(s,c,pad) {
  if (dot(sub(c.pos,s.center),s.normal) <= eps) return {state:'back-face'};
  const corners = s.corners.map(p=>frameProjection(p,c));
  if (corners.some(p=>!p.pixel)) return {state:'near-plane'};
  const quad = corners.map(p=>p.pixel);
  if (quad.some(([x,y])=>x<pad || y<pad || x>c.width-pad || y>c.height-pad)) return {state:'clipped-or-too-close-to-frame'};
  const center=frameProjection(s.center,c).pixel;
  if (!center) return {state:'near-plane'};
  const [lx,hx]=span(quad.map(p=>p[0])), [ly,hy]=span(quad.map(p=>p[1]));
  const dx=Math.min(center[0]-lx,hx-center[0]),dy=Math.min(center[1]-ly,hy-center[1]);
  const edges=quad.map((a,i)=>{
    const b=quad[(i+1)%4], d=sub(b,a), m=signed2(a,b,center);
    return {a,b,sign: Math.sign(m),distance:Math.abs(m),size:norm(d),spread:Math.abs(d[1])*dx+Math.abs(d[0])*dy};
  });
  const factor=Math.min(1,...edges.map(e=>e.spread>eps ? (e.distance-3*e.size)/e.spread : -1));
  if (!(factor>0 && dx>0 && dy>0)) return {state:'insufficient-interior'};
  // Results passing through run() round numbers to three decimals. Round inward
  // before validating the expanded pixel sample rectangle after that round-trip.
  const roi=[Math.ceil((center[0]-dx*factor)/c.width*1000)/1000,
    Math.ceil((center[1]-dy*factor)/c.height*1000)/1000,
    Math.floor((center[0]+dx*factor)/c.width*1000)/1000,
    Math.floor((center[1]+dy*factor)/c.height*1000)/1000];
  const [l,u,r,d]=roiToPixels(roi,c);
  if (roi[0]>=roi[2] || roi[1]>=roi[3] || r-l<4 || d-u<4 ||
      [[l,u],[r,u],[r,d],[l,d]].some(p=>edges.some(e=>signed2(e.a,e.b,p)*e.sign<e.size)))
    return {state:'insufficient-interior'};
  return {state:'sample-region',roi,pixels:[l,u,r,d],areaPx:(r-l)*(d-u),screenOutlinePx:quad};
}
function fixtureFrame(a,c,pad) {
  const points = obbCorners({pos:[0,0,0],...axesFromRotation([0,0,0])},a.min,a.max).map(p=>frameProjection(p,c));
  if (points.every(q=>q.depth<-.05)) return 'behind-lens';
  if (points.some(q=>!q.pixel)) return 'near-plane-uncertain';
  const [lx,hx]=span(points.map(q=>q.pixel[0])), [ly,hy]=span(points.map(q=>q.pixel[1]));
  return hx < -pad || hy < -pad || lx > c.width+pad || ly > c.height+pad ? 'outside-frame' : 'in-or-near-frame';
}

export function install({GtaError}) {
  const need=(v,why)=>{ if (!v) throw new GtaError('practicalLayout: '+why); };
  const number=(n,l,h,k)=>{ need(Number.isFinite(n)&&n>=l&&n<=h,k+' must be '+l+'..'+h); return n; };
  function obj(x,keys,label) {
    need(x && typeof x==='object' && !Array.isArray(x) && !types.isProxy(x),label+' must be a plain data object');
    const ks=Reflect.ownKeys(x);
    need(ks.every(k=>typeof k==='string' && keys.includes(k)), 'unknown '+label+' field');
    const out=Object.create(null);
    for (const k of ks) {
      const d=Object.getOwnPropertyDescriptor(x,k);
      need(Object.hasOwn(d,'value'),label+' may not use accessors');
      out[k]=d.value;
    }
    return out;
  }
  function arr(a,lo,hi,label) {
    need(!types.isProxy(a) && Array.isArray(a) && a.length>=lo && a.length<=hi,label+' needs '+lo+'–'+hi+' entries');
    return Array.from({length:a.length},(_,i)=>{
      const d=Object.getOwnPropertyDescriptor(a,i);
      need(d && Object.hasOwn(d,'value'),label+' must be dense data');
      return d.value;
    });
  }
  const tuple=(a,n,l,h,label)=>arr(a,n,n,label).map(v=>number(v,l,h,label));
  const xyz=(a,label)=>tuple(a,3,-coords,coords,label);
  function patch(data,label) {
    const {center,right,up,sizeM}=obj(data,['center','right','up','sizeM'],label);
    const r=xyz(right,label+' right'), u=xyz(up,label+' up');
    need(norm(r)>eps && norm(u)>eps && Math.abs(dot(unit(r),unit(u)))<1e-4,label+' right/up must be perpendicular nonzero axes');
    const ru=unit(r), uu=unit(sub(u,mul(ru,dot(u,ru))));
    return planePatch(xyz(center,label+' center'),ru,uu,tuple(sizeM,2,.03,30,label+' sizeM'));
  }
  function bounds(data,label,limit=coords) {
    const {min,max}=obj(data,['min','max'],label);
    const lo=tuple(min,3,-limit,limit,label+' min'), hi=tuple(max,3,-limit,limit,label+' max');
    need(lo.every((v,k)=>v < hi[k]),label+' needs nonempty min/max bounds');
    return containedBox(lo,hi);
  }
  function camera(data) {
    const {pos,target,fov,width,height}=obj(data,['pos','target','fov','width','height'],'view');
    const p=xyz(pos,'camera pos'), t=xyz(target,'look-at target');
    const [x,y,z]=sub(t,p), h=Math.hypot(x,y);
    need(h>.05, 'use a non-vertical fixed look-at camera');
    number(fov,10,130,'vertical fov');
    need(Number.isInteger(width) && width>=64 && width<=640 && Number.isInteger(height) &&
      height>=64 && height<=720 && width/height>=.25 && width/height<=4,
      'use a capture size 64..640 by 64..720, aspect 0.25..4');
    const ty=Math.tan(fov*Math.PI/360);
    return {pos:p,target:t,fov,width,height,ty,tx:ty*width/height,
      ...axesFromRotation([Math.atan2(z,h)*180/Math.PI,0,Math.atan2(-x,y)*180/Math.PI])};
  }

  function plan(input) {
    const {view,target,control,fixture,colour,offsets,keepOut=[],framePadPx=8,minControlGapM=.25,maxTargetM=8,limit=6} =
      obj(input,['view','target','control','fixture','colour','offsets','keepOut','framePadPx','minControlGapM','maxTargetM','limit'],'plan');
    const c=camera(view), t=patch(target,'target'), cp=patch(control,'control');
    const box=bounds(fixture,'fixture',3);
    const rgb=tuple(colour,3,0,255,'colour');
    need(rgb.every(Number.isInteger) && Math.min(...rgb)<Math.max(...rgb),'colour must be non-grey RGB bytes');
    const keep=arr(keepOut,0,24,'keepOut').map((b,i)=>bounds(b,'keepOut '+i));
    const seeds=arr(offsets===undefined?defaultOffsets:offsets,1,24,'offsets').map(a=>tuple(a,3,-15,15,'offset'));
    need(new Set(seeds.map(String)).size===seeds.length,'offsets must be distinct');
    need(Number.isInteger(framePadPx) && Number.isInteger(limit),'framePadPx and limit must be integers');
    number(framePadPx,2,48,'framePadPx'); number(limit,1,8,'limit');
    number(minControlGapM,0,20,'minControlGapM'); number(maxTargetM,.25,20,'maxTargetM');
    const regions={target:region(t,c,framePadPx),control:region(cp,c,framePadPx)};
    const unresolved=['Confirm the same fixed camera pose, actual capture size and stationary matte regions with fresh pictures.',
      'Check site loading, geometry, occlusion and practical safety independently.',
      'The box and distances describe a supplied prop envelope and pivot, not the emitter, falloff, shadow or a guarantee of isolated light.'];
    const out={ok:false,state:'blocked',source:'supplied-geometry',fixture:MODEL,
      view:{pos:c.pos,target:c.target,fov:c.fov,width:c.width,height:c.height},
      regions,candidates:[],summary:{evaluated:0,eligible:0},problems:[],recommendation:null,unresolved,visualConfirmed:null};
    if (!regions.target.roi) out.problems.push('target: '+regions.target.state);
    if (!regions.control.roi) out.problems.push('control: '+regions.control.state);
    if (!out.problems.length && (overlapConvex(regions.target.screenOutlinePx,regions.control.screenOutlinePx) ||
        overlaps(regions.target.pixels,regions.control.pixels,4)))
      out.problems.push('target and control projections overlap or their witness regions are too close');
    if (out.problems.length) return out;
    const marks=new Set();
    const rows=seeds.map((offset,i)=>{
      const [x,y,z]=offset;
      const at=add(t.center,add(mul(t.right,x),add(mul(t.normal,y),mul(t.up,z)))).map(rounded);
      const a=containedBox(add(at,box.min),add(at,box.max));
      const targetFarM=Math.max(...t.corners.map(c=>norm(sub(c,at))));
      const controlNearM=nearestPatch(at,cp);
      const gap=controlNearM-targetFarM;
      const row={mark:i+1,at,frame:fixtureFrame(a,c,framePadPx),
        targetFarM:rounded(targetFarM),controlNearM:rounded(controlNearM),distanceAdvantageM:rounded(gap),reasons:[]};
      if (marks.has(String(at))) row.reasons.push('duplicate-rounded-mark');
      marks.add(String(at));
      if (y<.25) row.reasons.push('behind-or-too-close-to-target-plane');
      if (targetFarM>maxTargetM) row.reasons.push('far-from-target');
      if (gap<minControlGapM) row.reasons.push('control-not-geometrically-separated');
      if (boxDistance(c.pos,a)<.35 || norm(sub(at,c.pos))>35) row.reasons.push('outside-camera-distance-bounds');
      if (!['outside-frame','behind-lens'].includes(row.frame)) row.reasons.push('fixture-may-enter-frame');
      if (intersects(a,t.box)||intersects(a,cp.box)) row.reasons.push('fixture-envelope-overlaps-a-surface-box');
      const forbidden=keep.findIndex(k=>intersects(a,k));
      if (forbidden!==-1) row.reasons.push('keep-out '+(forbidden+1));
      return row;
    });
    const good=rows.filter(r=>!r.reasons.length).sort((a,b)=>a.targetFarM-b.targetFarM ||
      b.distanceAdvantageM-a.distanceAdvantageM || a.mark-b.mark);
    const misses=rows.filter(r=>r.reasons.length).sort((a,b)=>a.reasons.length-b.reasons.length || a.mark-b.mark);
    out.summary={evaluated:rows.length,eligible:good.length,omitted:Math.max(0,rows.length-limit)};
    out.candidates=[...good,...misses].slice(0,limit);
    if (!good.length) { out.problems.push('no bounded, off-frame mark kept the two supplied patches separate'); return out; }
    out.ok=true; out.state='planned';
    out.recommendation={mark:good[0].mark,takeArguments:{at:good[0].at,colour:rgb,target:regions.target.roi,control:regions.control.roi},
      binds:['fresh leased camera ID','explicit offline Story Mode'],
      compare:['fresh off baseline','fresh colour command sample','fresh off return','independent lamp absence']};
    return out;
  }
  return {globals:{practicalLayout:{plan}}};
}
