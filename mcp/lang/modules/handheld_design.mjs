// Author virtual handheld/stabilized offsets while protecting authored screen regions.
// Geometric evidence only: no camera dispatch, renderer, or path-clearance claim.
import {axesFromRotation,obbCorners} from './spatial.mjs';

const tags=['handheld','camera shake','stabilization','roll lock','composition reserve','retained motion','safe framing'];
const example='const d=handheld.plan({durationS:2,camera:{pos:[0,0,1],target:[0,1,1],vfovDeg:45,aspect:1.75},shake:[[0,[0,0,0],[0,0,0]],[1,[.15,0,0],[8,2,4]],[2,[0,0,0],[0,0,0]]],styles:[{id:"raw",translate:1,rotate:1},{id:"held",translate:.3,rotate:[.3,.3,0]}],subjects:{sign:{pos:[0,5,1]}},windows:[{id:"read",fromS:0,toS:2,targets:{sign:{rect:[.36,.34,.64,.66]}}}]});';
export const api=[{
  name:'handheld.plan',sig:'handheld.plan({durationS,camera:{pos,target,up?,vfovDeg,aspect},track?,shake,styles,subjects,windows})',
  returns:'{state:"planned"|"blocked"|"unresolved",source:"authored-camera-envelope",style?,certified?,attempts,tested,executed:false,visualConfirmed:null,runtimeCamera:null}',
  required:['state','source','visualConfirmed','runtimeCamera'],
  tags,example:example+'return d',
  summary:'Offline. Choose the first authored procedural-motion gain that keeps every protected point or posed box in its screen region continuously, not just at camera keys. Keeps base camera moves independent of shake gains; separately attenuate translation, yaw, pitch and roll. Does not stabilize image pixels, observe or steer a game camera, or establish visibility. See docs/handheld-design.md.',
},{
  name:'handheld.sample',sig:'handheld.sample(originalPlan,[atS,...])',
  returns:'{state:"modeled",frames:[{atS,pos,yawPitchRollDeg,forward,up,regions}],executed:false,visualConfirmed:null,runtimeCamera:null}',
  required:['state','frames','runtimeCamera'],
  tags,example:example+'return handheld.sample(d,[0,1,2])',
  summary:'Offline. Scrub camera geometry and protected screen bounds from the original successful plan, using unrounded model values. These are geometric projections, never the appearance of the subject or clearance of the camera path.',
}];

const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const named=x=>typeof x==='string'&&/^[a-z][\w-]{0,31}$/i.test(x)&&!(x in Object.prototype)&&x!=='then';
const valid=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const count=(a,lo,hi)=>Array.isArray(a)&&a.length>=lo&&a.length<=hi;
const tuple=(a,n,lo,hi)=>Array.isArray(a)&&a.length===n&&[...a].every(x=>valid(x,lo,hi));
const add=(a,b)=>a.map((v,i)=>v+b[i]),sub=(a,b)=>a.map((v,i)=>v-b[i]),mul=(a,n)=>a.map(v=>v*n);
const times=(a,b)=>a.map((v,i)=>v*b[i]);
const dot=(a,b)=>a.reduce((s,n,i)=>s+n*b[i],0),norm=a=>Math.hypot(...a);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const rad=Math.PI/180,eps=1e-10;
const flags={source:'authored-camera-envelope',executed:false,visualConfirmed:null,runtimeCamera:null};
const limits='Authored box/point projections through a fixed rectilinear lens. No occlusion, lens distortion, world camera clearance, body tracking, image stabilization, game camera support or pixels.';
const cap=26000;
const min=(rows,f)=>Math.min(...rows.map(f));
const max=(rows,f)=>Math.max(...rows.map(f));

function localTo(basis,[r,f,u]) {
  return add(add(mul(basis.right,r),mul(basis.forward,f)),mul(basis.up,u));
}
function lerpKeys(keys,t) {
  const i=keys.findIndex(k=>k[0]>=t),[b,p,y]=keys[i];
  if(t===b) return [p,y];
  const [a,q,x]=keys[i-1],s=(t-a)/(b-a);
  return [add(q,mul(sub(p,q),s)),add(x,mul(sub(y,x),s))];
}
function planes(rect,near,tx,ty) {
  const [l,t,r,b]=rect;
  return [
    ['near',[0,1,0],near],['left',[1,(1-2*l)*tx,0],0],['right',[-1,(2*r-1)*tx,0],0],
    ['top',[0,(1-2*t)*ty,-1],0],['bottom',[0,(2*b-1)*ty,1],0],
  ].map(([edge,n,bias])=>({edge,n:mul(n,1/norm(n)),bias}));
}

export function install({GtaError}) {
  const originals=new WeakMap();
  const need=(x,why)=>{if(!x) throw new GtaError('handheld: '+why);};
  function fields(x,allowed,label) {
    need(plain(x)&&Object.keys(x).every(k=>allowed.includes(k)),label+' has unexpected fields or is not an object');
  }
  function roles(x,max,label) {
    need(plain(x),label+' needs a named map');
    const ns=Object.keys(x).sort();
    need(ns.length>=1&&ns.length<=max&&ns.every(named)&&new Set(ns.map(n=>n.toLowerCase())).size===ns.length,
      label+' needs 1..'+max+' distinct simple names');
    return ns;
  }
  const v=(x,cap,label)=>{need(tuple(x,3,-cap,cap),label+' needs 3 bounded finite coordinates');return [...x];};
  const u=(x,label)=>{const n=norm(x);need(n>1e-6,label+' must be nonzero and nonparallel');return mul(x,1/n);};

  function plan(input) {
    fields(input,['durationS','camera','track','shake','styles','subjects','windows'],'plan');
    const {durationS,camera,track,shake,styles,subjects,windows}=input;
    need(valid(durationS,.05,120),'durationS must be 0.05..120 seconds');
    fields(camera,['pos','target','up','vfovDeg','aspect'],'camera');
    const pos=v(camera.pos,10000,'camera position'),eye=v(camera.target,10000,'camera target');
    const forward=u(sub(eye,pos),'camera direction'),knob=v(camera.up??[0,0,1],100,'camera up');
    const right=u(cross(forward,knob),'camera up cross direction'),basis={forward,right,up:cross(right,forward)};
    need(valid(camera.vfovDeg,10,120)&&valid(camera.aspect,.4,4),'need bounded vertical FOV and aspect');
    const ty=Math.tan(camera.vfovDeg*rad/2),tx=ty*camera.aspect;
    function keys(rows,maxM,maxY,label) {
      need(count(rows,2,12),label+' needs 2..12 keys');
      let last=-1;
      const ks=[...rows].map(row=>{
        need(count(row,3,3)&&valid(row[0],0,durationS)&&row[0]>last,label+' keys must have strictly ordered times within shot');
        last=row[0];
        return [last,v(row[1],maxM,label+' offset'),v(row[2],maxY,label+' yaw/pitch/roll')];
      });
      need(ks[0][0]===0&&ks.at(-1)[0]===durationS,label+' must cover both shot endpoints');
      return ks;
    }
    const zero=[0,0,0];
    const base=track===undefined?[[0,zero,zero],[durationS,zero,zero]]:keys(track,100,170,'track');
    const wobble=keys(shake,20,90,'shake');
    const edges=[...new Set(base.concat(wobble).map(k=>k[0]))].sort((a,b)=>a-b);
    need(count(styles,1,8),'supply 1..8 styles in preferred order');
    const styleNames=new Set();
    function gain(g,why) {
      const row=typeof g==='number'?[g,g,g]:g;
      need(tuple(row,3,0,1),why+' must be a scalar or 3 gains in 0..1');
      return [...row];
    }
    const S=[...styles].map(s=>{
      fields(s,['id','translate','rotate'],'style');
      const {id,translate,rotate}=s;
      need(named(id)&&!styleNames.has(id.toLowerCase()),'styles need distinct simple IDs');styleNames.add(id.toLowerCase());
      return {id,translate:gain(translate,id+' translation'),rotate:gain(rotate,id+' rotation')};
    });
    const O=new Map(roles(subjects,8,'subjects').map(role=>{
      const s=subjects[role];
      if(plain(s)&&Object.hasOwn(s,'pos')) {
        fields(s,['pos'],role+' point');
        return [role,[v(s.pos,10000,role+' point')]];
      }
      fields(s,['min','max','frame'],role+' box');
      fields(s.frame,['pos','rot'],role+' box frame');
      const lo=v(s.min,100,role+' min'),hi=v(s.max,100,role+' max');
      need(lo.every((x,i)=>x<=hi[i]),role+' box min must not exceed max');
      const f={pos:v(s.frame.pos,10000,role+' pose'),...axesFromRotation(v(s.frame.rot,360,role+' rotation'))};
      return [role,obbCorners(f,lo,hi)];
    }));
    need(count(windows,1,8),'supply 1..8 protection windows');
    const windowNames=new Set();
    const W=[...windows].map(w=>{
      fields(w,['id','fromS','toS','targets'],'window');
      const {id,fromS,toS,targets}=w;
      need(named(id)&&!windowNames.has(id.toLowerCase()),'windows need distinct simple IDs');windowNames.add(id.toLowerCase());
      need(valid(fromS,0,durationS)&&valid(toS,fromS+.02-1e-12,durationS),id+' needs a window of at least .02 s');
      return {id,fromS,toS,test:roles(targets,8,id+' targets').map(role=>{
        need(O.has(role),'unknown role '+role+' in '+id);
        const t=targets[role];
        fields(t,['rect','nearM'],id+' '+role);
        const {rect,nearM=.05}=t;
        need(tuple(rect,4,0,1)&&rect[0]<rect[2]&&rect[1]<rect[3]&&valid(nearM,.01,50),
          id+' '+role+' needs a normalized left/top/right/bottom rectangle and valid nearM');
        return {role,points:O.get(role),planes:planes(rect,nearM,tx,ty)};
      })};
    });

    let tested=0;
    function model(s) {
      const stops=edges.map(t=>{
        const [p,y]=lerpKeys(base,t),[q,z]=lerpKeys(wobble,t);
        return [t,add(p,times(q,s.translate)),add(y,times(z,s.rotate))];
      });
      function at(t) {
        const [shift,e]=lerpKeys(stops,t),[yaw,pitch,roll]=e;
        const b=axesFromRotation([pitch,roll,yaw]);
        return {pos:add(pos,localTo(basis,shift)),angle:e,
          right:localTo(basis,b.right),forward:localTo(basis,b.forward),up:localTo(basis,b.up)};
      }
      let certified=Infinity;
      function cover(w,a,b,level) {
        if(++tested>cap) return {why:'geometry-budget',window:w.id};
        const t=(a+b)/2,c=at(t),from=at(a),to=at(b);
        // Translation is linear in the baseline frame. Each rotated unit normal
        // changes by at most the sum of absolute Euler changes (radians):
        // product of orthogonal rotations cannot magnify each factor's deviation.
        const halfShift=mul(sub(to.pos,from.pos),.5), shift=norm(halfShift);
        const swing=sub(to.angle,from.angle).reduce((s,x)=>s+Math.abs(x),0)*rad/2;
        let least=Infinity;
        for(const target of w.test) {
          const points=target.points.map(p=>sub(p,c.pos));
          const turn=Math.min(2,swing),rotDrift=max(points,norm)*turn;
          for(const {edge,n,bias} of target.planes) {
            const normal=localTo(c,n), actual=min(points,p=>dot(p,normal))-bias;
            const drift=rotDrift+Math.min(shift,Math.abs(dot(halfShift,normal))+shift*turn);
            if(actual< -eps) return {why:'projected-envelope-miss',window:w.id,role:target.role,edge,atS:t,marginM:actual};
            least=Math.min(least,actual-drift);
          }
        }
        if(least>=-eps) {certified=Math.min(certified,least);return null;}
        if(level>=11) return {why:'frame-margin-not-certified',window:w.id,atS:t,marginLowerM:least};
        const l=cover(w,a,t,level+1);
        if(l&&l.why!=='frame-margin-not-certified') return l;
        const h=cover(w,t,b,level+1);
        if(h&&h.why!=='frame-margin-not-certified') return h;
        return l??h;
      }
      // A negative proof may follow an ambiguous close interval; preserve it
      // when another part of the window contains a concrete counterexample.
      let ambiguous=null;
      for(const w of W) {
        const stops=[w.fromS,...edges.filter(t=>w.fromS<t&&t<w.toS),w.toS];
        for(let i=1;i<stops.length;i++) {
          const result=cover(w,stops[i-1],stops[i],0);
          if(result?.why==='projected-envelope-miss') return {state:'blocked',failure:result};
          if(result?.why==='geometry-budget') return {state:'unresolved',failure:result};
          if(result) ambiguous??=result;
        }
      }
      return ambiguous?{state:'unresolved',failure:ambiguous}:{state:'planned',at,marginM:certified};
    }
    const attempts=[];
    for(const s of S) {
      const x=model(s);
      attempts.push({style:s.id,state:x.state,...(x.failure?{failure:x.failure}:{})});
      if(x.state==='planned') {
        const out={...flags,state:'planned',style:s.id,gains:{translate:[...s.translate],rotate:[...s.rotate]},attempts,
          certified:{marginM:x.marginM,windows:W.map(w=>w.id)},tested,limits};
        originals.set(out,{durationS,at:x.at,windows:W,tx,ty});
        return out;
      }
    }
    return {...flags,state:attempts.some(x=>x.state==='unresolved')?'unresolved':'blocked',attempts,tested:Math.min(tested,cap),limits};
  }

  function sample(result,at) {
    const p=originals.get(result);
    need(p,'sample requires the original successful handheld.plan within this invocation');
    need(count(at,1,8)&&[...at].every(t=>valid(t,0,p.durationS)),'sample needs 1..8 valid times in the shot');
    const guards=[...at].map(t=>p.windows.filter(w=>w.fromS<=t&&t<=w.toS));
    need(guards.flat().reduce((s,w)=>s+w.test.length,0)<=32,'sample would exceed 32 role rows; use fewer times per call');
    return {...flags,state:'modeled',frames:[...at].map((atS,i)=>{
      const c=p.at(atS);
      const regions=guards[i].flatMap(w=>w.test.map(x=>{
        const pts=x.points.map(v=>sub(v,c.pos)),depth=pts.map(n=>dot(n,c.forward)),minDepthM=Math.min(...depth);
        // Passing windows have positive depth, but don't divide through an invalid point.
        if(minDepthM<=0) return {window:w.id,role:x.role,minDepthM,left:null,top:null,right:null,bottom:null};
        const a=pts.map((n,k)=>.5+dot(n,c.right)/(2*p.tx*depth[k]));
        const b=pts.map((n,k)=>.5-dot(n,c.up)/(2*p.ty*depth[k]));
        return {window:w.id,role:x.role,minDepthM,left:Math.min(...a),top:Math.min(...b),right:Math.max(...a),bottom:Math.max(...b)};
      }));
      return {atS,pos:c.pos,yawPitchRollDeg:[...c.angle],forward:c.forward,up:c.up,regions};
    })};
  }
  return {globals:{handheld:{plan,sample}}};
}
