// Bind authored virtual rig keys to an exact-frame capture-free review package.
// Reuses playblast for every PNG and markerBvh for the optional BVH; no encoders here.
import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';
import {axesFromRotation} from './spatial.mjs';
import {install as makePlayblast} from './playblast.mjs';
import {install as makeMarkerBvh} from './marker_bvh.mjs';

const tags=['performance handoff','editorial source','pose keys','frame sequence','authored evidence','proxy rehearse','BVH','offline'];
const example='const d={parent:"root",offset:[0,0,.4]}; const p=performanceBridge.plan({name:"Proxy arm",take:{rig:{root:{parent:null},tip:d},frames:[{atS:0,root:[0,0,1]},{atS:.5,root:[.3,0,1],rotations:{root:[0,.3826834324,0,.9238795325]}}]},clock:{fps:"24/1",firstFrame:0,frames:13},resample:"linear-slerp",proxy:{roles:{performer:{joint:"root",min:[-.1,-.1,-.25],max:[.1,.1,.25]},hand:{joint:"tip",min:[-.07,-.07,-.07],max:[.07,.07,.07]}},view:{pos:[1,-4,2],target:[0,0,1],fov:48}}});';
export const api=[
  {name:'performanceBridge.plan',tags,sig:'performanceBridge.plan({name,take,clock,resample="exact-keys",guards=[],proxy,bvh?})',
    required:['state','package','executed'],returns:'{state,reason?,package,failedGuards?,bvh?,executed:false,visualConfirmed:null,runtimeContact:null}',
    summary:'Offline. Bind authored/PosePins rig keys to an exact rational editorial frame span, reconstruct world poses, validate protected position/orientation at every export frame and prepare hashed proxy/optional BVH evidence. No capture, render-time game access, or between-frame/liveness verdict. See docs/performance-bridge.md.',example:example+'\nreturn p;'},
  {name:'performanceBridge.frame',tags,sig:'performanceBridge.frame(originalPlan,editorialFrame,{joints}={})',
    required:['frame','clock','guards','executed'],returns:'{state,frame,clock,poseSha256,joints,guards,executed:false,runtimeContact:null}',
    summary:'Offline. Inspect one exact editorial frame, its authored source coordinate, world landmark pose and all active guard outcomes. Inspectable even if a guard blocks export.',example:example+'\nreturn performanceBridge.frame(p,6);'},
  {name:'performanceBridge.sheet',tags,sig:'performanceBridge.sheet(originalPlan,{frames,views?,reviewFailed=false})',
    required:['state','image','packageSha256','executed'],returns:'{state,image,packageSha256,sheetSha256,tiles,proxyEvidence,executed:false,visualConfirmed:null}',
    summary:'Offline. Ask existing playblast to render a 1–6-frame PNG review strip from exact performance frames. Formats the selected evidence separately from pose guards; a failed take requires explicit failed-review mode.',example:example+'\nreturn performanceBridge.sheet(p,{frames:[0,6,12]});'},
  {name:'performanceBridge.editorialSheet',tags,sig:'performanceBridge.editorialSheet(originalPlan,originalCameraEditorialPlan,{format,frames,performanceStartFrame?})',
    required:['state','executed'],returns:'{state,reason?,image?,editorialBindingSha256?,sourceFrames?,executed:false,visualConfirmed:null}',
    summary:'Offline. Resolve the real authored camera-edit receipt at each exact selected frame, including cuts, and render articulated proxy tiles through existing Playblast. Does not inherit a fixed-box visibility proof.',example:example+'\nreturn p;'},
  {name:'performanceBridge.bind',tags,sig:'performanceBridge.bind(originalPlan,cameraEditorialHandoff,{performanceStartFrame?}={})',
    required:['state','executed'],returns:'{state,reason?,binding?,executed:false,visualConfirmed:null}',
    summary:'Offline. Bind the performance package to the portable camera-editorial source IDs and exact half-open frame spans, with an explicit nonzero offset if used. Does not inherit the fixed-box camera proof as a proof of articulated visibility.',example:example+'\nreturn p;'}
];
export const checks=[{name:'a virtual performance binds authored motion to exact integer review frames',
  code:example+'\nconst a=performanceBridge.frame(p,6); return p.state==="planned" && a.clock.presentation.timeNumerator===6 && a.clock.presentation.timeDenominator===24 && !a.executed;'}];

const R=Math.PI/180,E=1e-8,identity=[0,0,0,1],formats=new Set(['24/1','25/1','30/1','50/1','60/1','24000/1001','30000/1001','60000/1001']);
const valid=(v,a,b)=>Number.isFinite(v)&&v>=a&&v<=b;
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const id=k=>typeof k==='string'&&/^[a-z][a-z0-9_-]{0,30}$/i.test(k)&&!(k in Object.prototype)&&k!=='then';
const round=n=>Math.round(n*1e8)/1e8||0,rv=v=>v.map(round);
const move=(a,b,u)=>a.map((v,i)=>v+(b[i]-v)*u),add=(a,b)=>a.map((v,i)=>v+b[i]),sub=(a,b)=>a.map((v,i)=>v-b[i]),mul=(a,s)=>a.map(v=>v*s);
const dot=(a,b)=>a.reduce((z,x,i)=>z+x*b[i],0),norm=v=>Math.hypot(...v),unit=v=>mul(v,1/norm(v)),clamp=(v,l,h)=>Math.max(l,Math.min(h,v));
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const scope=()=>({source:'supplied-offline-performance',executed:false,visualConfirmed:null,runtimeContact:null,liveEvidence:null,betweenFrames:null});
const conj=q=>[-q[0],-q[1],-q[2],q[3]];
function qm(a,b) {
  const x=a.slice(0,3),y=b.slice(0,3),w=a[3],v=b[3];
  return [...add(add(mul(y,w),mul(x,v)),cross(x,y)),w*v-dot(x,y)];
}
const turn=(q,v)=>qm(qm(q,[...v,0]),conj(q)).slice(0,3);
function slerp(a,b,u) {
  let d=qm(conj(a),b);if(d[3]<0)d=mul(d,-1);
  const x=d.slice(0,3), n=norm(x);if(n<1e-14)return [...a];
  const w=Math.atan2(n,d[3])*u;
  return unit(qm(a,[...mul(x,Math.sin(w)/n),Math.cos(w)]));
}
const canonical=q=>Array.isArray(q)?q.map(canonical):plain(q)?Object.fromEntries(Object.keys(q).sort().map(k=>[k,canonical(q[k])])):q;
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
export const performanceDigest=x=>hash(JSON.stringify(canonical(x)));
const angle=(x,y)=>Math.atan2(norm(cross(x,y)),dot(x,y))/R;
function rotFromQuat(q) {
  const right=turn(q,[1,0,0]),forward=turn(q,[0,1,0]),up=turn(q,[0,0,1]);
  const pitch=Math.asin(clamp(forward[2],-1,1)),nearPole=Math.hypot(forward[0],forward[1])<1e-8;
  const yaw=nearPole?Math.atan2(right[1],right[0]):Math.atan2(-forward[0],forward[1]),
    roll=nearPole?0:Math.atan2(-right[2],up[2]), a=[pitch/R,roll/R,yaw/R];
  const mat=axesFromRotation(a);
  if(norm(sub(mat.right,right))>5e-8||norm(sub(mat.forward,forward))>5e-8||norm(sub(mat.up,up))>5e-8)
    throw Error('performanceBridge: quaternion to renderer basis mismatch');
  return a;
}
function fk(joints,root,local) {
  const out=Object.create(null);
  for(const j of joints) {
    const p=j.parent===null?null:out[j.parent];
    out[j.id]={position:p?add(p.position,turn(p.quat,j.offset)):root,quat:unit(qm(p?.quat??identity,qm(j.bind,local[j.id]??identity)))};
  }
  return out;
}
function samplePose(m,t){
  const k=m.frames.findIndex(v=>Math.abs(v.atS-t)<=E);
  if(k>=0){const f=m.frames[k];return {tree:fk(m.joints,f.root,f.local),sampleKind:'authored-key',bracket:[k,k]};}
  if(m.resample!=='linear-slerp')return null;
  const i=m.frames.findIndex(v=>v.atS>t);
  if(i<=0)return null;
  const a=m.frames[i-1],b=m.frames[i],f=(t-a.atS)/(b.atS-a.atS);
  const local=Object.fromEntries(m.joints.map(k=>[k.id,slerp(a.local[k.id]??identity,b.local[k.id]??identity,f)]));
  return {tree:fk(m.joints,move(a.root,b.root,f),local),sampleKind:'authored-linear-slerp',bracket:[i-1,i]};
}
function goal(g,frame) {
  if(g.target)return g.target;
  const i=g.track.findIndex(x=>x[0]>=frame);
  if(g.track[i][0]===frame)return g.track[i][1];
  const [tb,b]=g.track[i],[ta,a]=g.track[i-1];
  return move(a,b,(frame-ta)/(tb-ta));
}
function sampleGuards(m,tree,frame) {
  return m.guards.filter(g=>frame>=g.from&&frame<g.to).map(g=>{
    const j=tree[g.joint],p=add(j.position,turn(j.quat,g.offset)),target=g.target||g.track?goal(g,frame):null;
    const posError=target?norm(sub(p,target)):null,d=g.toward?turn(j.quat,g.localDirection):null,e=g.toward?angle(d,g.toward):null;
    return {id:g.id,joint:g.joint,frame,position:rv(p),goal:target?rv(target):null,positionErrorM:posError===null?null:round(posError),
      positionM:target?g.tol:null,direction:d?rv(d):null,toward:g.toward?rv(g.toward):null,angleErrorDeg:e===null?null:round(e),angleDeg:d?g.angle:null,
      passed:(posError===null||posError<=g.tol+E)&&(e===null||e<=g.angle+E)};
  });
}
function frameMeta(m,i,t){
  return {frame:m.clock.firstFrame+i,index:i,sourceS:t,presentation:{timeNumerator:i*m.clock.den,timeDenominator:m.clock.num},
    editorial:{timeNumerator:(m.clock.firstFrame+i)*m.clock.den,timeDenominator:m.clock.num}};
}
function bake(m){
  const frames=[],failed=[],missing=[];let guardsChecked=0;
  for(let i=0;i<m.clock.frames;i++){
    const t=m.clock.sourceStartS+i*m.clock.den/m.clock.num,meta=frameMeta(m,i,t),p=samplePose(m,t);
    if(!p){missing.push(meta.frame);frames.push({...meta,missing:true});continue;}
    const guards=sampleGuards(m,p.tree,meta.frame);guardsChecked+=guards.length;
    failed.push(...guards.filter(x=>!x.passed));
    const poseSha256=performanceDigest({frame:meta.frame,tree:p.tree,guards});
    frames.push({...meta,...p,guards,poseSha256});
  }
  return {frames,failed,missing,guardsChecked};
}
function encodeBvh(m,rehearsal,GtaError){
  if(!m.bvh)return {state:'not-requested',artifact:null};
  try {
    const B=m.bvh,rest=fk(m.joints,[0,0,0],{}),
      joints=m.joints.map(j=>{
        const offset=j.parent===null?[0,0,0]:sub(rest[j.id].position,rest[j.parent].position);
        const x={id:j.id,offset};
        if(j.parent!==null)x.parent=j.parent;
        if(B.twists[j.id])x.basis={aim:B.twists[j.id].aim,up:turn(rest[j.id].quat,B.twists[j.id].local)};
        else x.end=turn(rest[j.id].quat,B.ends[j.id]);
        return x;
      });
    if(joints.some(j=>j.parent!==undefined&&norm(j.offset)<.001))
      return {state:'blocked',reason:'bvh-needs-nonzero-rest-marker-offsets',joint:joints.find(j=>j.parent!==undefined&&norm(j.offset)<.001).id,artifact:null};
    const frames=rehearsal.frames.map(f=>({points:Object.fromEntries(m.joints.map(j=>[j.id,f.tree[j.id].position])),
      twist:Object.fromEntries(Object.entries(B.twists).map(([id,t])=>[id,turn(f.tree[id].quat,t.local)]))}));
    const h=makeMarkerBvh({GtaError}),spec={format:'auteur.marker-bvh/1',name:m.name,frameRate:m.clock.fps,joints,frames,toleranceM:B.toleranceM};
    const plan=h.globals.markerBvh.plan(spec);
    if(plan.state!=='planned')return {state:'blocked',reason:'marker-bvh-refused',encoder:plan,artifact:null};
    let maxPosition=0;
    for(const [i,f] of rehearsal.frames.entries()) {
      const probe=h.globals.markerBvh.pose(plan,i);
      for(const j of m.joints)maxPosition=Math.max(maxPosition,norm(sub(f.tree[j.id].position,probe.points[j.id])));
    }
    if(maxPosition>B.toleranceM+E)return {state:'blocked',reason:'bvh-frame-landmark-recheck',maxPositionM:round(maxPosition),artifact:null};
    const bytes=Buffer.from(h.text(plan));
    return {state:'encoded',artifact:bytes,sha256:hash(bytes),bytes:bytes.length,maxPositionM:round(maxPosition),
      source:'markerBvh',frames:rehearsal.frames.length,nominalFrameSeconds:plan.frameSeconds,
      unobservedLeafOrientation:plan.unobservedLeafOrientation};
  }catch(e){return {state:'blocked',reason:'marker-bvh-input-refused',message:String(e?.message??e).slice(0,240),artifact:null};}
}
const portableBvh=({artifact,...r})=>r;
export function install({globals={},s={images:[]},GtaError=Error}){
  const plans=new WeakMap(), bindings=new WeakMap();
  const fail=why=>{throw new GtaError('performanceBridge: '+why);};
  function clone(v,b={left:30000},d=0) {
    if(--b.left<0||d>12)fail('input too large');
    if(v===null||typeof v==='boolean')return v;
    if(typeof v==='number'){if(!Number.isFinite(v))fail('nonfinite authored number');return v;}
    if(typeof v==='string'&&v.length<=2048)return v;
    if(typeof v!=='object'||isProxy(v))fail('input must be inert data');
    if(Object.getOwnPropertySymbols(v).length)fail('symbol fields not allowed');
    const desc=Object.getOwnPropertyDescriptors(v);
    if(Array.isArray(v)){
      if(v.length>256||Object.keys(desc).length!==v.length+1)fail('expected bounded dense array');
      return Array.from({length:v.length},(_,i)=>{
        if(!desc[i]||!('value' in desc[i]))fail('invalid array element');return clone(desc[i].value,b,d+1);
      });
    }
    const proto=Object.getPrototypeOf(v);
    if(proto!==null&&(isProxy(proto)||Object.getPrototypeOf(proto)!==null))fail('expected plain record');
    const out=Object.create(null);
    for(const [k,q] of Object.entries(desc)){
      if(!id(k)||!('value' in q))fail('invalid field '+k);out[k]=clone(q.value,b,d+1);
    }
    return out;
  }
  function fields(v,keys,label){if(!plain(v)||Object.keys(v).some(k=>!keys.includes(k)))fail('unexpected '+label+' fields');}
  function bounded(v,a,b,label){if(!valid(v,a,b))fail('invalid '+label);return v;}
  function integer(v,a,b,label){const x=bounded(v,a,b,label);if(!Number.isInteger(x))fail('integer '+label+' required');return x;}
  function tuple(v,d,a,b,label){if(!Array.isArray(v)||v.length!==d||v.some(x=>!valid(x,a,b)))fail('invalid '+label);return v;}
  function q4(v,label){const q=tuple(v,4,-1.01,1.01,label),n=norm(q);if(Math.abs(n-1)>.014)fail('provide a unit XYZW quaternion');return mul(q,1/n);}
  function dir(v,label){const d=tuple(v,3,-2,2,label);if(norm(d)<.01)fail('need a nonzero '+label);return unit(d);}
  function view(o) {
    fields(o,['pos','target','rotDeg','rollDeg','fov','opticalCenter'],'view');
    if((o.target===undefined)===(o.rotDeg===undefined))fail('view needs exactly one target or rotation');
    tuple(o.pos,3,-250,250,'camera position');bounded(o.fov,10,130,'camera FOV');
    if(o.target!==undefined){
      tuple(o.target,3,-250,250,'camera target');if(Math.hypot(o.target[0]-o.pos[0],o.target[1]-o.pos[1])<1e-7)fail('vertical or coincident aim needs explicit camera rotation');
      if(o.rollDeg!==undefined)bounded(o.rollDeg,-180,180,'camera roll');
    }else{
      tuple(o.rotDeg,3,-360,360,'camera rotation');if(o.rollDeg!==undefined)fail('explicit camera rotation cannot also have roll');
    }
    if(o.opticalCenter!==undefined)tuple(o.opticalCenter,2,0,1,'optical center');
    return o;
  }
  function parse(raw){
    const q=clone(raw),{take:k,clock:c,proxy:p,guards:G=[]}=q;
    fields(q,['name','take','clock','resample','guards','proxy','bvh'],'spec');
    if(typeof q.name!=='string'||q.name.trim()!==q.name||q.name.length<1||q.name.length>80||/[\p{Cc}\p{Cs}]/u.test(q.name))fail('invalid package name');
    if(!plain(k)||!plain(k.rig)||!Array.isArray(k.frames)||(k.state!==undefined&&k.state!=='authored'))fail('take needs authored rig and frames, not a plan summary');
    if(k.totalFrames!==undefined&&k.totalFrames!==k.frames.length)fail('join all keyed export pages before rehearsal');
    fields(c,['fps','firstFrame','frames','sourceStartS'],'clock');
    if(!formats.has(c.fps))fail('use a supported exact rational fps string');
    const [num,den]=c.fps.split('/').map(Number),firstFrame=integer(c.firstFrame??0,0,100000,'first frame'),
      count=integer(c.frames,2,120,'frame count');
    const names=Object.keys(k.rig).sort();
    if(names.length<2||names.length>24||new Set(names.map(x=>x.toLowerCase())).size!==names.length)fail('use 2–24 distinct joints');
    const all=Object.fromEntries(names.map(id=>{
      const j=k.rig[id];fields(j,['parent','offset','restQuat'],'joint '+id);
      if(j.parent!==null&&(!names.includes(j.parent)||j.parent===id))fail('invalid parent of '+id);
      const offset=tuple(j.offset??[0,0,0],3,-4,4,'bind offset');
      if(j.parent===null&&norm(offset)>E)fail('root bind offset must be zero');
      if(j.parent!==null&&j.offset===undefined)fail('nonroot joints require bind offsets');
      return [id,{id,parent:j.parent,offset,bind:q4(j.restQuat??identity,'bind rotation')}];
    }));
    if(names.filter(k=>all[k].parent===null).length!==1)fail('joint tree needs one root');
    const joints=[],done=new Set();
    function visit(k,anc=new Set()){
      if(done.has(k))return;if(anc.has(k))fail('joint tree is cyclic');
      anc.add(k);const j=all[k];if(j.parent!==null)visit(j.parent,anc);
      joints.push(j);done.add(k);anc.delete(k);
    }
    names.forEach(k=>visit(k));
    if(k.frames.length<2||k.frames.length>60)fail('use 2–60 source pose keys');
    let prior=-1;
    const frames=k.frames.map(f=>{
      fields(f,['atS','root','rotations'],'pose key');
      const t=bounded(f.atS,0,180,'source key time');if(t-prior<.0001)fail('source keys must be distinct and increasing');prior=t;
      const r=f.rotations??{};if(!plain(r)||Object.keys(r).some(x=>!names.includes(x)))fail('unknown pose rotation joint');
      return {atS:t,root:tuple(f.root,3,-250,250,'world root'),local:Object.fromEntries(Object.entries(r).map(([k,q])=>[k,q4(q,'local rotation')]))};
    });
    const first=c.sourceStartS??frames[0].atS,last=first+(count-1)*den/num;
    if(!valid(first,frames[0].atS-E,frames.at(-1).atS+E)||last>frames.at(-1).atS+E)fail('source poses do not cover the requested frame range');
    const resample=q.resample??'exact-keys';
    if(!['exact-keys','linear-slerp'].includes(resample))fail('choose exact-keys or explicit linear-slerp');
    // Without an authored intermediate, an exact half-turn has two
    // equally short interpolation branches; don't invent a branch.
    if(resample==='linear-slerp')for(let i=1;i<frames.length;i++)for(const n of names)
      if(Math.abs(dot(frames[i-1].local[n]??identity,frames[i].local[n]??identity))<1e-9)fail('split ambiguous 180 degree local rotation with an intermediate key');
    const clock={fps:c.fps,num,den,firstFrame,frames:count,endFrame:firstFrame+count,sourceStartS:first};
    if(!Array.isArray(G)||G.length>12||G.some(g=>!plain(g)||!id(g.id))||new Set(G.map(g=>g.id.toLowerCase())).size!==G.length)fail('provide up to 12 distinct guards');
    const guards=G.map(g=>{
      fields(g,['id','joint','offset','fromFrame','endFrame','target','track','positionM','localDirection','toward','angleDeg'],'guard '+g.id);
      if(!names.includes(g.joint)||(g.target!==undefined&&g.track!==undefined)||(g.target===undefined&&g.track===undefined&&g.toward===undefined))fail('guard needs a known joint and target or direction');
      const from=integer(g.fromFrame??firstFrame,firstFrame,clock.endFrame-1,'guard first frame'),
        to=integer(g.endFrame??clock.endFrame,from+1,clock.endFrame,'guard end frame');
      if(g.track!==undefined&&!Array.isArray(g.track))fail('guard track must be an array');
      const track=g.track===undefined?null:g.track.map(r=>{
        if(!Array.isArray(r)||r.length!==2)fail('invalid world guard track row');
        return [integer(r[0],firstFrame,clock.endFrame-1,'guard track frame'),tuple(r[1],3,-250,250,'guard target point')];
      });
      if(track&&(track.length<2||track.length>48||track[0][0]>from||track.at(-1)[0]<to-1||
        track.some((x,i)=>i>0&&x[0]<=track[i-1][0])))fail('guard track must cover its active frame span and increase in order');
      return {id:g.id,joint:g.joint,offset:tuple(g.offset??[0,0,0],3,-4,4,'guard local offset'),from,to,
        target:g.target===undefined?null:tuple(g.target,3,-250,250,'guard point'),track,tol:bounded(g.positionM??.025,.0001,.9,'guard position tolerance'),
        localDirection:dir(g.localDirection??[1,0,0],'guard local direction'),toward:g.toward===undefined?null:dir(g.toward,'guard target direction'),
        angle:bounded(g.angleDeg??4,.1,90,'guard angle tolerance')};
    });
    fields(p,['roles','view','width','height','background','focus'],'proxy');
    if(!plain(p.roles)||Object.keys(p.roles).length<1||Object.keys(p.roles).length>12)fail('need 1–12 stable proxy roles');
    const roles=Object.fromEntries(Object.entries(p.roles).sort(([a],[b])=>a.localeCompare(b)).map(([id,r])=>{
      fields(r,['joint','min','max','offset','colour'],'proxy role '+id);
      if(r.joint!==undefined&&!names.includes(r.joint))fail('unknown proxy joint');
      const min=tuple(r.min,3,-12,12,'box minimum'),max=tuple(r.max,3,-12,12,'box maximum');
      if(min.some((p,i)=>max[i]-p<.001))fail('proxy box needs positive dimensions');
      if(r.colour!==undefined&&!(typeof r.colour==='string'&&/^#[a-f\d]{6}$/i.test(r.colour)))fail('proxy colour must be #RRGGBB');
      return [id,{joint:r.joint??null,min,max,offset:tuple(r.offset??[0,0,0],3,-250,250,'proxy offset'),colour:r.colour??null}];
    }));
    const focus=p.focus??[];
    if(!Array.isArray(focus)||focus.length>4||new Set(focus).size!==focus.length||focus.some(r=>!Object.hasOwn(roles,r)))fail('invalid focus roles');
    if(p.background!==undefined&&!(typeof p.background==='string'&&/^#[a-f\d]{6}$/i.test(p.background)))fail('background must be #RRGGBB');
    const proxy={roles,view:view(p.view),width:integer(p.width??160,96,320,'proxy width'),height:integer(p.height??90,64,180,'proxy height'),
      background:p.background??'#202940',focus};
    let bvh=null;
    if(q.bvh!==undefined){
      const o=q.bvh;fields(o,['basis','ends','toleranceM'],'BVH');
      if(!plain(o.basis)||!plain(o.ends))fail('BVH requires explicit joint basis/leaf end maps');
      const child=Object.fromEntries(names.map(k=>[k,joints.filter(j=>j.parent===k).map(j=>j.id)]));
      if(Object.keys(o.basis).some(k=>!child[k]?.length)||Object.keys(o.ends).some(k=>!child[k]||child[k].length))fail('unrecognized BVH basis/end role');
      const twists={},ends={};
      for(const [k,ch] of Object.entries(child)) {
        if(ch.length){const a=o.basis[k];fields(a,['aim','localUp'],'BVH basis '+k);
          if(!ch.includes(a.aim))fail('BVH aims must be direct children');twists[k]={aim:a.aim,local:dir(a.localUp,'BVH local up')};}
        else {ends[k]=tuple(o.ends[k],3,-4,4,'authored BVH End Site');if(norm(ends[k])<.001)fail('nonzero BVH end offset required');}
      }
      bvh={twists,ends,toleranceM:bounded(o.toleranceM??.004,.00001,.03,'BVH tolerance')};
    }
    return {name:q.name,joints,frames,clock,resample,guards,proxy,bvh};
  }
  function plan(raw){
    const m=parse(raw),b=bake(m), k=(b.missing.length||b.failed.length)?{state:'not-run',artifact:null}:encodeBvh(m,b,GtaError);
    const reason=b.missing.length?'missing-exact-source-frame':b.failed.length?'protected-frame-witnesses-failed':k.state==='blocked'?k.reason:null;
    const frameDigest=performanceDigest(b.frames.map(f=>({frame:f.frame,poseSha256:f.poseSha256??null})));
    const manifest={format:'auteur.performance-review/1',name:m.name,
      clock:m.clock,axes:{position:'right +X, forward +Y, up +Z',units:'metres',localRotation:'parent * bindLocal * localDelta (XYZW)'},
      roles:Object.entries(m.proxy.roles).map(([id,r])=>({id,joint:r.joint})),sampling:m.resample,
      sourceSha256:performanceDigest({rig:m.joints,frames:m.frames,resample:m.resample}),
      authoredGeometrySha256:performanceDigest(m.proxy),frameEvidenceSha256:frameDigest,
      guardsSha256:performanceDigest(m.guards),bvh:portableBvh(k),
      verification:{allFramePosesPresent:b.missing.length===0,checkedGuardFrames:b.guardsChecked,failedGuards:b.failed.length,betweenFrames:null},
      evidence:scope()};
    manifest.sha256=performanceDigest(manifest);
    const r=structuredClone({state:reason?'blocked':'planned',reason,package:manifest,failedGuards:b.failed.slice(0,8),missingFrames:b.missing.slice(0,12),...scope()});
    plans.set(r,{m,b,k,manifest,reason});
    return r;
  }
  function get(p){const v=plans.get(p);if(!v)fail('use the original performance plan in one invocation');return v;}
  function frame(p,n,raw={}){
    const {m,b}=get(p),o=clone(raw);fields(o,['joints'],'inspect');
    const i=integer(n,m.clock.firstFrame,m.clock.endFrame-1,'editorial frame')-m.clock.firstFrame,f=b.frames[i],
      names=o.joints??m.joints.map(j=>j.id);
    if(!Array.isArray(names)||names.length<1||new Set(names).size!==names.length||names.some(k=>!m.joints.some(j=>j.id===k)))fail('invalid joint selection');
    return {state:f.missing?'missing-source-pose':'modeled',frame:n,clock:{presentation:{...f.presentation},editorial:{...f.editorial},sourceS:f.sourceS},
      sampleKind:f.sampleKind??null,sourceBracket:f.bracket??null,poseSha256:f.poseSha256??null,
      joints:f.missing?null:Object.fromEntries(names.map(n=>[n,{position:rv(f.tree[n].position),quatXYZW:rv(f.tree[n].quat)}])),
      guards:structuredClone(f.guards??[]),...scope()};
  }
  function render(z,ids,views={}){
    const {m,b}=z,boxes=Object.fromEntries(Object.entries(m.proxy.roles).map(([id,r])=>[id,{min:r.min,max:r.max,pos:r.joint===null?r.offset:[0,0,0],
      ...(r.colour===null?{}:{colour:r.colour})}]));
    const frames=ids.map(n=>{
      const f=b.frames[n-m.clock.firstFrame];if(f.missing)fail('cannot render a missing source pose');
      const poses=Object.fromEntries(Object.entries(m.proxy.roles).filter(([,r])=>r.joint!==null).map(([id,r])=>{
        const x=f.tree[r.joint];return [id,{pos:add(x.position,turn(x.quat,r.offset)),rotDeg:rotFromQuat(x.quat)}];
      }));
      return {atS:f.presentation.timeNumerator/f.presentation.timeDenominator,poses,...(views[n]?{view:views[n]}:{})};
    });
    const state={images:[]},renderer=makePlayblast({globals,s:state,GtaError}).globals.playblast.sheet;
    const receipt=renderer({boxes,frames,view:m.proxy.view,width:m.proxy.width,height:m.proxy.height,background:m.proxy.background,focus:m.proxy.focus});
    if(receipt.image!==1||state.images[0]?.via!=='supplied-proxy')fail('existing playblast did not produce its scoped image');
    const bytes=Buffer.from(state.images[0].data,'base64');
    return {bytes,picture:state.images[0],receipt,tiles:ids.map((n,i)=>({frame:n,
      poseSha256:b.frames[n-m.clock.firstFrame].poseSha256,xy:receipt.frames[i].tile,
      counts:Object.fromEntries(receipt.palette.map(([id],j)=>[id,receipt.frames[i].stats[j]]))}))};
  }
  function selected(z,input,max=6){
    if(!Array.isArray(input)||input.length<1||input.length>max||input.some((n,i)=>!Number.isInteger(n)||
      n<z.m.clock.firstFrame||n>=z.m.clock.endFrame||i>0&&n<=input[i-1]))fail('choose sorted distinct exact editorial frames');
    return input;
  }
  function sheet(p,raw){
    const z=get(p),o=clone(raw);
    fields(o,['frames','views','reviewFailed'],'sheet options');
    if(o.reviewFailed!==undefined&&typeof o.reviewFailed!=='boolean')fail('reviewFailed must be boolean');
    if(z.reason&&o.reviewFailed!==true)fail('failed take requires explicit reviewFailed mode');
    const ids=selected(z,o.frames),views={};
    if(o.views!==undefined){
      if(!Array.isArray(o.views)||o.views.length!==ids.length)fail('supply exactly one optional view per selected frame');
      ids.forEach((f,i)=>{views[f]=view(o.views[i]);});
    }
    const a=render(z,ids,views),used=s.images.reduce((n,x)=>n+(x.data?.length??0),0);
    if(s.images.length>=12||used+a.picture.data.length>8*1024*1024)fail('image attachment budget exhausted');
    s.images.push({...a.picture,note:z.reason?'FAILED TAKE INSPECTION ONLY. Supplied proxy, not game capture.':a.picture.note});
    const sha256=hash(a.bytes),proof={counts:a.receipt.counts,palette:a.receipt.palette,viewport:a.receipt.viewport,
      visibility:'supplied box pixels from the selected exact-frame cameras only'};
    return {state:z.reason?'failed-review':'proxy-reviewed',image:s.images.length,packageSha256:z.manifest.sha256,sheetSha256:sha256,tiles:a.tiles,
      proxyEvidence:proof,viewSha256:performanceDigest({base:z.m.proxy.view,overrides:views}),...scope()};
  }
  function bind(p,raw,opts={}){
    const z=get(p),h=clone(raw),o=clone(opts);fields(o,['performanceStartFrame'],'binding');
    const refuse=reason=>({state:'blocked',reason,...scope()});
    if(z.reason)return refuse('performance-failed');
    if(!plain(h)||h.format!=='auteur.camera-editorial/1'||typeof h.packageKey!=='string'||!/^[a-f0-9]{64}$/i.test(h.packageKey)||
      !plain(h.clock)||!Array.isArray(h.shots)||!plain(h.edit)||!plain(h.edit.sources))return refuse('invalid-editorial-handoff');
    const c=z.m.clock, start=o.performanceStartFrame??0;
    if(!Number.isInteger(start)||start!==c.firstFrame||h.clock.sourceFrameZero!==0||h.clock.frames!==c.frames||
      (typeof h.clock.fps==='number'?h.clock.fps+'/1':h.clock.fps)!==c.fps)return refuse('clock-mismatch');
    let prior=0;const shots=[],ids=new Set();
    for(const b of h.shots){
      if(!plain(b)||!id(b.id)||ids.has(b.id)||!id(b.source)||!id(b.camera)||!Object.hasOwn(h.edit.sources,b.source)||
        b.atFrame!==prior||!Number.isInteger(b.endFrame)||b.endFrame<=prior||b.endFrame>c.frames||
        !Array.isArray(b.roles)||!b.roles.length||new Set(b.roles).size!==b.roles.length||b.roles.some(k=>!Object.hasOwn(z.m.proxy.roles,k)))
        return refuse('shot-span-source-or-role-mismatch');
      const x=h.edit.sources[b.source];
      if(!plain(x)||x.frames!==c.frames||(typeof x.fps==='number'?x.fps+'/1':x.fps)!==c.fps)return refuse('source-clock-mismatch');
      ids.add(b.id);shots.push({id:b.id,source:b.source,camera:b.camera,sourceSpan:[b.atFrame,b.endFrame],performanceSpan:[start+b.atFrame,start+b.endFrame],roles:[...b.roles]});
      prior=b.endFrame;
    }
    if(prior!==c.frames)return refuse('incomplete-shot-coverage');
    if((typeof h.edit.fps==='number'?h.edit.fps+'/1':h.edit.fps)!==c.fps||!Array.isArray(h.edit.segments)||h.edit.segments.length!==shots.length||
      h.edit.segments.some((x,i)=>!plain(x)||x.id!==shots[i].id||x.source!==shots[i].source||x.outputFrames!==shots[i].sourceSpan[1]-shots[i].sourceSpan[0]||
        !Array.isArray(x.pins)||x.pins.length!==2||x.pins[0]?.at!==0||x.pins[1]?.at!==x.outputFrames||
        x.pins[0]?.frame!==shots[i].sourceSpan[0]||x.pins[1]?.frame!==shots[i].sourceSpan[1]))
      return refuse('nonidentity-editorial-source-mapping');
    const binding={format:'auteur.performance-editorial-binding/1',performanceSha256:z.manifest.sha256,cameraPackageKey:h.packageKey,
      cameraHandoffSha256:performanceDigest(h),clock:c,shots,cameraProofInherited:false,sourceMap:'source frames + performanceStartFrame'};
    binding.sha256=performanceDigest(binding);
    const r={state:'bound',binding,...scope()};bindings.set(r,{package:z.manifest.sha256,binding:structuredClone(binding)});return r;
  }
  function editorialSheet(p,camera,raw){
    const z=get(p),o=clone(raw),C=globals.cameraEditorial;
    fields(o,['format','frames','performanceStartFrame'],'editorial sheet options');
    const refuse=reason=>({state:'blocked',reason,...scope()});
    if(!C||typeof C.handoff!=='function'||typeof C.frame!=='function')return refuse('camera-editorial-unavailable');
    const handoff=C.handoff(camera),options=o.performanceStartFrame===undefined?{}:{performanceStartFrame:o.performanceStartFrame};
    const b=bind(p,handoff,options);
    if(b.state!=='bound')return b;
    const fmt=handoff.formats?.find(f=>f.id===o.format);
    if(!fmt||fmt.raster[0]!==z.m.proxy.width||fmt.raster[1]!==z.m.proxy.height)return refuse('authored-camera-raster-mismatch');
    const ids=selected(z,o.frames),views=[],sourceFrames=[];
    for(const n of ids){
      const offset=n-z.m.clock.firstFrame,shot=b.binding.shots.find(k=>offset>=k.sourceSpan[0]&&offset<k.sourceSpan[1]);
      const f=C.frame(camera,offset,{format:o.format,side:'right'});
      if(f.atFrame!==offset||f.shot!==shot.id||!f.view)return refuse('camera-frame-resolution-mismatch');
      views.push(f.view);sourceFrames.push({frame:n,source:shot.source,sourceFrame:offset,shot:shot.id,camera:shot.camera});
    }
    const result=sheet(p,{frames:ids,views});
    return {...result,editorialBindingSha256:b.binding.sha256,sourceFrames,format:o.format,cameraProofInherited:false};
  }
  // Local artifact writer reuses this private host API; no file I/O exposed in MCP.
  function artifacts(p,{reviewFailed=false,binding}={}){
    const z=get(p),bindState=binding===undefined?null:bindings.get(binding);
    if(binding!==undefined&&bindState?.package!==z.manifest.sha256)fail('use the original binding for this exact performance');
    if(z.reason&&reviewFailed!==true)return {state:'blocked',reason:z.reason,package:z.manifest,artifacts:[]};
    const files=[], evidence=[];
    if(!z.reason){
      for(const f of z.b.frames){
        const shot=render(z,[f.frame]),path='frames/'+String(f.frame).padStart(6,'0')+'.png';
        const digest=hash(shot.bytes);
        files.push({path,bytes:shot.bytes,sha256:digest});
        evidence.push({frame:f.frame,presentation:f.presentation,editorial:f.editorial,sourceS:f.sourceS,sourceBracket:f.bracket,
          poseSha256:f.poseSha256,framePath:path,imageSha256:digest,guards:f.guards,tile:shot.tiles[0]});
      }
      if(z.k.artifact)files.push({path:'performance.bvh',bytes:z.k.artifact,sha256:z.k.sha256});
    }
    const available=z.b.frames.filter(f=>!f.missing).map(f=>f.frame);
    const distributed=(rows,max)=>rows.length<=max?[...rows]:Array.from({length:max},(_,i)=>rows[Math.round(i*(rows.length-1)/(max-1))]);
    const failed=[...new Set(z.b.failed.map(x=>x.frame))].sort((a,b)=>a-b);
    const severity=q=>Math.max(q.positionErrorM===null?0:q.positionErrorM/q.positionM,q.angleErrorDeg===null?0:q.angleErrorDeg/q.angleDeg);
    const worst=z.b.failed.slice().sort((a,b)=>severity(b)-severity(a)||a.frame-b.frame)[0]?.frame;
    const stripIds=z.reason?[...new Set([...(worst===undefined?[]:[worst]),...distributed(failed,5),...distributed(available,6)])].slice(0,6).sort((a,b)=>a-b):
      distributed(available,6);
    let reviewTiles=[];
    if(stripIds.length){
      const strip=render(z,stripIds),path=z.reason?'failed-review.png':'review.png';
      files.push({path,bytes:strip.bytes,sha256:hash(strip.bytes)});
      reviewTiles=strip.tiles;
    }
    const manifest={format:'auteur.performance-artifacts/1',state:z.reason?'failed-review':'authored-proxy-artifacts',package:z.manifest,
      ...(bindState?{editorialBinding:bindState.binding}:{}),reason:z.reason,missingFrames:z.b.missing,failedGuards:z.b.failed,
      files:files.map(f=>({path:f.path,sha256:f.sha256,bytes:f.bytes.length})),exactFrameEvidence:evidence,
      reviewFrames:stripIds,reviewTiles,...scope()};
    manifest.sha256=performanceDigest(manifest);
    return {state:manifest.state,package:z.manifest,manifest,artifacts:files};
  }
  return {globals:{performanceBridge:{plan,frame,sheet,bind,editorialSheet}},artifacts};
}
