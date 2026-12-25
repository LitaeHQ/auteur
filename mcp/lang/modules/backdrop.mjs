// A finite upright backdrop over several authored images; nothing is built or filmed.
import { isProxy } from 'node:util/types';
import { axesFromRotation, obbCorners, toLocal, toWorld, modelScreenFootprint } from './spatial.mjs';

const ex='const subject={min:[-.4,-.2,0],max:[.4,.2,2],frame:{pos:[0,0,0],rot:[0,0,0]}}; const p=backdrop.plan({panel:{model:"fabric_wall",source:"model",box:{min:[-2,-.08,-2],max:[2,.08,2]}},planes:[{id:"rear",pos:[0,3,1],envelope:[-5,-4,5,4]}],shots:[{id:"wide",view:{pos:[0,-5,1],target:[0,0,1],fov:48},subjects:{subject}}]}); return {state:p.state, panel:p.panel, shots:p.shots};';
export const api=[{name:'backdrop.plan',
  sig:'backdrop.plan({panel, planes, shots, scales?, depthGapM?, clearanceM?, keepOut?, maxChecks?})',
  returns:'{state:"planned"|"blocked",source:"supplied",spec,panel,shots,diagnostics,visualConfirmed:null,worldClearance:null,executed:false}',
  tags:['backdrop','matte','flat','stage','scene','screen background','negative space','set layout','plate','framing','virtual production','panel'],
  summary:'Offline. Design one real-size upright backdrop from a supplied model box and several authored shots. Cover padded subject boxes and extra picture rectangles behind their depth while protecting explicit open screen windows and supplied set keep-outs. scales: 1 to 8 sizes to try, 0.01 to 20 (2 to 5 are proven in the game, 10 and 20 were tried once). Pick a model pivot and return checked setLayout input suitable for independent prefab export. Nothing is spawned or visually verified. See docs/backdrop.md.',example:ex,
}];

const eps=1e-8, ne=.05, d=Math.PI/180;
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const n=(x,l,h)=>Number.isFinite(x)&&l<=x&&x<=h;
const v=(x,k,cap=1e5)=>Array.isArray(x)&&x.length===k&&x.every(y=>n(y,-cap,cap));
const label=x=>typeof x==='string'&&/^[a-zA-Z][\w-]{0,31}$/.test(x)&&!Object.hasOwn(Object.prototype,x)&&x!=='then';
const add=(a,b)=>a.map((x,k)=>x+b[k]);
const sub=(a,b)=>a.map((x,k)=>x-b[k]);
const mul=(a,s)=>a.map(x=>x*s);
const dot=(a,b)=>a.reduce((s,x,k)=>s+x*b[k],0);
const clamp=(x,l,h)=>Math.max(l,Math.min(x,h));
const corners=([l,b,r,t])=>[[l,b],[r,b],[r,t],[l,t]];
const range=(ps,k)=>[Math.min(...ps.map(p=>p[k])),Math.max(...ps.map(p=>p[k]))];
const hullRect=ps=>{const x=range(ps,0), y=range(ps,1);return [x[0],y[0],x[1],y[1]];};

function copy(v,need) {
  let left=4200;
  function read(x,k) {
    need(--left>0&&k<=9,'bounded acyclic data required');
    if (typeof x==='number'||typeof x==='string') return x;
    need(x!==null&&typeof x==='object'&&!isProxy(x),'expected only plain data');
    const ar=Array.isArray(x), proto=Object.getPrototypeOf(x);
    need(ar||proto===null||(!isProxy(proto)&&Object.getPrototypeOf(proto)===null),'expected a plain record');
    const keys=Reflect.ownKeys(x);
    if (ar) need(keys.pop()==='length'&&keys.length===x.length&&x.length<=32,'expected a dense bounded array');
    const out=ar?[]:Object.create(null);
    for (const [i,key] of keys.entries()) {
      const p=Object.getOwnPropertyDescriptor(x,key);
      need(typeof key==='string'&&key.length<=32&&(!ar||key===String(i))&&p.enumerable&&'value' in p,
        'expected own enumerable data, not getters');
      out[key]=read(p.value,k+1);
    }
    return out;
  }
  return read(v,0);
}

function project([x,y,z],c) {return [.5+x/(2*c.tx*y),.5-z/(2*c.ty*y)];}
// Directions have unit *optical depth*, not unit world-ray length. For a
// rectangle, the ray's plane denominator is affine in UV; same-sign corner
// denominators ensure every interior ray hits the same forward plane.
function intersect(c,p,uv,face) {
  const rays=corners(uv).map(([x,y])=>add(c.forward,add(mul(c.right,(2*x-1)*c.tx),mul(c.up,(1-2*y)*c.ty))));
  const at=toLocal(p,c.pos)[1], signed=face-at;
  const ds=rays.map(r=>dot(p.forward,r));
  if (ds.some(a=>Math.abs(a)<1e-8||Math.sign(a)!==Math.sign(signed))) return null;
  const values=ds.map(a=>signed/a);
  if (values.some(a=>a<=ne||a>500)) return null;
  const local=rays.map((r,k)=>toLocal(p,add(c.pos,mul(r,values[k])))).map(([x,,z])=>[x,z]);
  return {local:hullRect(local),minDepth:Math.min(...values)};
}

// Closed separation of a projected convex model footprint and a rectangular
// screen reservation. Contact is conservatively considered an intrusion.
function meets(poly,rect) {
  const other=corners(rect), axes=[[1,0],[0,1]];
  for (const [i,a] of poly.entries()) {
    const b=poly[(i+1)%poly.length], dx=b[0]-a[0],dy=b[1]-a[1],len=Math.hypot(dx,dy);
    if (len>eps) axes.push([-dy/len,dx/len]);
  }
  return !axes.some(a=>{
    const l=poly.map(p=>dot(p,a)), r=other.map(p=>dot(p,a));
    return Math.max(...l)<Math.min(...r)-eps || Math.max(...r)<Math.min(...l)-eps;
  });
}

export function install({GtaError,globals}) {
  function plan(input) {
    const need=(x,why)=>{if (!x) throw new GtaError('backdrop.plan: '+why);};
    const fields=(o,ks,where)=>need(obj(o)&&Object.keys(o).every(k=>ks.includes(k)),'invalid '+where+' fields');
    const sane=(o,lo,hi,what)=>{
      need(obj(o)&&n(Object.keys(o).length,lo,hi)&&Object.keys(o).every(label)&&
        new Set(Object.keys(o).map(s=>s.toLowerCase())).size===Object.keys(o).length,'invalid '+what+' labels/count');
      return Object.entries(o);
    };
    const between=(list,lo,hi,what)=>need(Array.isArray(list)&&n(list.length,lo,hi),'invalid '+what+' count');
    const box=(o,cap)=>{
      fields(o,['min','max'],'box');
      need(v(o.min,3,cap)&&v(o.max,3,cap)&&o.min.every((x,k)=>o.max[k]-x>=.005),'expected ordered model box');
      return o;
    };
    const rect=(o,lo,hi,what)=>{
      need(Array.isArray(o)&&o.length===4&&o.every(x=>n(x,lo,hi))&&o[0]+eps<o[2]&&o[1]+eps<o[3],what+' needs a nonempty rectangle');
      return o;
    };
    const declared=copy(input,need);
    fields(declared,['panel','planes','shots','scales','depthGapM','clearanceM','keepOut','maxChecks'],'plan');
    const {panel,planes,shots,scales=[.5,.75,1,1.25,1.5,1.8],depthGapM=.15,clearanceM=.02,keepOut={},maxChecks=1800}=declared;
    need(globals.setLayout?.plan,'missing setLayout planner');
    fields(panel,['source','model','box'],'panel');
    need(['model','estimate'].includes(panel.source)&&typeof panel.model==='string'&&/^[\w-]{1,128}$/.test(panel.model)&&
      (!/^0x/i.test(panel.model)||/^0x[\da-f]{1,16}$/i.test(panel.model)&&BigInt(panel.model)!==0n),'panel needs an exact supplied model label or hash');
    const base=box(panel.box,60);
    need(n(depthGapM,.01,20)&&n(clearanceM,0,5)&&Number.isInteger(maxChecks)&&n(maxChecks,64,8000),'invalid depth gap, clearance or search budget');
    between(scales,1,8,'scale');
    need(scales.every(x=>n(x,.01,20))&&new Set(scales).size===scales.length,'use distinct panel scales from 0.01 to 20');
    const obstacle=sane(keepOut,0,12,'world keep-out').map(([key,o])=>{
      fields(o,['pos','yawDeg','box'],'keep-out');
      need(v(o.pos,3)&&n(o.yawDeg??0,-360,360),'expected keep-out world pose');
      box(o.box,60); return [key,o];
    });
    const bboxCentre=base.min.map((x,k)=>(x+base.max[k])/2);
    const size=sub(base.max,base.min);
    between(planes,1,8,'plane');const used=new Set();
    const sites=planes.map(p=>{
      fields(p,['id','pos','yawDeg','envelope','bottomM','face'],'plane');
      const {id,pos,yawDeg=0,envelope,bottomM,face='same'}=p;
      need(label(id)&&!used.has(id.toLowerCase())&&v(pos,3)&&n(yawDeg,-360,360)&&['same','positive','negative','either'].includes(face),
        'invalid or duplicate plane ID, pose or face');
      used.add(id.toLowerCase()); rect(envelope,-100,100,'plane envelope');
      need(bottomM===undefined||v(bottomM,2,100)&&bottomM[0]<=bottomM[1],'bottomM is a local [min,max] height');
      return {id,pos,yawDeg,envelope,bottomM,face,...axesFromRotation([0,0,yawDeg])};
    });
    between(shots,1,6,'shot');used.clear();
    const proofShots=shots.map(s=>{
      fields(s,['id','view','subjects','padUV','include','preserve'],'shot');
      const {id,view,subjects,padUV=.025,include={},preserve={}}=s;
      need(label(id)&&!used.has(id.toLowerCase())&&n(padUV,0,.15),'invalid or duplicate shot ID or padding'); used.add(id.toLowerCase());
      fields(view,['pos','target','fov','aspect'],'camera');
      const {pos,target,fov,aspect=16/9}=view;
      need(v(pos,3)&&v(target,3)&&n(fov,10,130)&&n(aspect,.25,4),'invalid camera');
      const [x,y,z]=sub(target,pos), flat=Math.hypot(x,y);
      need(flat>eps,'camera aim cannot be coincident or vertical');
      const ty=Math.tan(fov*d/2),tx=aspect*ty;
      const c={pos,ty,tx,vfov:fov,hfov:2*Math.atan(tx)/d,...axesFromRotation([Math.atan2(z,flat)/d,0,Math.atan2(-x,y)/d])};
      const want=[];let far=0, miss=null;
      for (const [role,b] of sane(subjects,1,6,'subject')) {
        fields(b,['frame','min','max'],'subject');
        fields(b.frame,['pos','rot'],'subject frame');
        need(v(b.frame.pos,3)&&v(b.frame.rot,3,360),'expected supplied subject frame'); box({min:b.min,max:b.max},60);
        const local=obbCorners({pos:b.frame.pos,...axesFromRotation(b.frame.rot)},b.min,b.max).map(w=>toLocal(c,w));
        const [near,depth]=range(local,1);
        if (near<=ne||depth>500) {miss??={shot:id,subject:role,reason:'subject outside camera-depth bounds'};continue;}
        far=Math.max(far,depth);
        const uv=hullRect(local.map(p=>project(p,c))).map((x,k)=>x+(k<2?-padUV:padUV));
        if (uv.some(x=>x<0||x>1)) {miss??={shot:id,subject:role,reason:'padded subject extends outside viewport'};continue;}
        want.push({id:role,kind:'subject',uv,far:depth});
      }
      for (const [name,r] of sane(include,0,4,'include')) want.push({id:name,kind:'include',uv:rect(r,0,1,'include'),far});
      const clear=sane(preserve,0,4,'preserve').map(([name,r])=>({id:name,uv:rect(r,0,1,'preserve')}));
      return {id,c,want,clear,miss};
    });
    const limits=['Finite supplied upright solid box and authored camera snapshots only. No path, floor, world collision, live model or scale readback.',
      'Depth is pinhole optical depth. Behind and covered mean required rays hit the modeled near rectangular face, not that any mesh, light, reflection or colour was seen.',
      'Protected screen windows reject even geometrically intersecting backdrop footprints, regardless of possible foreground occluders.',
      'Only supplied scales, bounded centres and explicitly supplied keep-outs are searched. A blocked draft does not rule out a different set.'];
    const diagnostics={optionsTried:0,centresChecked:0,layoutChecks:0,searchTruncated:false,counts:{},examples:[]};
    const common={source:'supplied',executed:false,visualConfirmed:null,worldClearance:null,limits,diagnostics};
    const block=(reason,failure)=>({...common,state:'blocked',reason,failure,spec:null,panel:null,shots:null});
    const malformed=proofShots.find(s=>s.miss);
    if (malformed) return block(malformed.miss.reason,malformed.miss);
    for (const s of proofShots) for (const a of s.want) for (const b of s.clear) {
      const [l,t,r,bot]=a.uv,[x,y,z,w]=b.uv;
      if (Math.min(r,z)>=Math.max(l,x)-eps&&Math.min(bot,w)>=Math.max(t,y)-eps)
        return block('one required region also has to remain clear',{shot:s.id,region:a.id,window:b.id});
    }
    function failed(state,why,extra) {
      diagnostics.counts[why]=(diagnostics.counts[why]??0)+1;
      if (!state.rejected && diagnostics.examples.length<12) diagnostics.examples.push({plane:state.plane,scale:state.scale,why,...extra});
      state.rejected=true;
    }
    for (const scale of [...scales].sort((a,b)=>a-b)) for (const p of sites) {
      const rec={plane:p.id,scale,rejected:false}; diagnostics.optionsTried++;
      const [hw,ht,hz]=mul(size,scale/2), [l,b,r,t]=p.envelope;
      const area={left:l+hw,right:r-hw,bottom:Math.max(b+hz,(p.bottomM?.[0]??-Infinity)+hz),top:Math.min(t-hz,(p.bottomM?.[1]??Infinity)+hz)};
      const witnesses=[], suggestions=[]; let stop=false, side0=null;
      for (const s of proofShots) {
        const y=toLocal(p,s.c.pos)[1], sign=Math.sign(y);
        if (Math.abs(y)<=ht+ne||sign===-1&&p.face==='positive'||sign===1&&p.face==='negative'||p.face==='same'&&side0!==null&&side0!==sign) {
          failed(rec,'wrongFace',{shot:s.id});stop=true;break;
        }
        side0??=sign;
        const targets=[];
        for (const a of s.want) {
          const q=intersect(s.c,p,a.uv,sign*ht);
          if (!q) {failed(rec,'rayMiss',{shot:s.id,region:a.id});stop=true;break;}
          const gap=q.minDepth-a.far;
          if (gap<depthGapM+eps) {failed(rec,'depthOrder',{shot:s.id,region:a.id,requiredGapM:depthGapM,predictedGapM:gap});stop=true;break;}
          const [i,j,k,m]=q.local;
          area.left=Math.max(area.left,k-hw+eps); area.right=Math.min(area.right,i+hw-eps);
          area.bottom=Math.max(area.bottom,m-hz+eps); area.top=Math.min(area.top,j+hz-eps);
          targets.push({id:a.id,kind:a.kind,uv:a.uv,chart:q.local,depthGapM:gap});
        }
        if (stop) break;
        for (const w of s.clear) {
          const a=intersect(s.c,p,w.uv,ht), b=intersect(s.c,p,w.uv,-ht);
          if (a&&b) suggestions.push([Math.min(a.local[0],b.local[0])-hw-.002,Math.min(a.local[1],b.local[1])-hz-.002,
            Math.max(a.local[2],b.local[2])+hw+.002,Math.max(a.local[3],b.local[3])+hz+.002]);
        }
        witnesses.push({id:s.id,face:sign>0?'positive':'negative',targets});
      }
      if (stop) continue;
      if (area.left>area.right || area.bottom>area.top) {failed(rec,'tooSmallOrOutsideEnvelope',{allowed:area});continue;}
      // Feasible interval is continuous for coverage/depth. Centre search also
      // samples around window silhouettes and inside the interval for arbitrary
      // rotated keep-outs; not a claim of continuous world-space feasibility.
      const enumerate=(lo,hi,extra)=>[...new Set([.5,0,1,.25,.75,.125,.875,.375,.625].map(a=>lo+a*(hi-lo))
        .concat(extra.map(x=>clamp(x,lo,hi))))];
      const xs=enumerate(area.left,area.right,suggestions.flatMap(x=>[x[0],x[2]]));
      const zs=enumerate(area.bottom,area.top,suggestions.flatMap(x=>[x[1],x[3]]));
      const mid=[(area.left+area.right)/2,(area.bottom+area.top)/2];
      const candidates=xs.flatMap(x=>zs.map(z=>[x,z])).sort((a,b)=>Math.hypot(...sub(a,mid))-Math.hypot(...sub(b,mid)));
      for (const [x,z] of candidates) {
        if (diagnostics.centresChecked>=maxChecks) {
          diagnostics.searchTruncated=true;return block('centre search reached its explicit budget',{plane:p.id,scale});
        }
        diagnostics.centresChecked++;
        const offset=sub([x,0,z],mul(bboxCentre,scale)), pivot=toWorld(p,offset);
        const corners3=obbCorners({...p,pos:pivot},mul(base.min,scale),mul(base.max,scale));
        const projected=[];let obstruction=null;
        for (const s of proofShots) {
          const depths=corners3.map(q=>toLocal(s.c,q)[1]);
          if (Math.min(...depths)<=ne||Math.max(...depths)>500) {obstruction={why:'panelDepth',shot:s.id};break;}
          const fp=modelScreenFootprint(corners3,s.c.pos,s.c);
          if (!fp) {obstruction={why:'panelOutside',shot:s.id};break;}
          const w=s.clear.find(w=>meets(fp.polygon,w.uv));
          if (w) {obstruction={why:'screenWindow',shot:s.id,window:w.id};break;}
          projected.push({screen:fp.screenBox,clear:s.clear.map(w=>w.id)});
        }
        if (obstruction) {failed(rec,obstruction.why,obstruction);continue;}
        const spec={anchors:{backdropPlane:{pos:p.pos,yawDeg:p.yawDeg}},assets:{panel},props:{backdrop:{asset:'panel',anchor:'backdropPlane',offset,scale}},
          keepOut:Object.fromEntries(obstacle),clearanceM};
        diagnostics.layoutChecks++;
        const test=globals.setLayout.plan(spec);
        if (!test.ok) {failed(rec,'worldKeepOut',{conflicts:test.conflicts.slice(0,3)});continue;}
        return {...common,state:'planned',plane:p.id,spec,panel:{scale,pivot,yawDeg:p.yawDeg,chartCentre:[x,z],
          chartBounds:[x-hw,z-hz,x+hw,z+hz],bottomM:z-hz,thicknessM:2*ht},
          proxy:{pos:pivot,rotDeg:[0,0,p.yawDeg],min:mul(base.min,scale),max:mul(base.max,scale)},
          shots:witnesses.map((s,i)=>({...s,...projected[i]}))};
      }
    }
    return block('no supplied plane, scale and centre combination meets every shot and reservation',null);
  }
  return {globals:{backdrop:{plan}}};
}
