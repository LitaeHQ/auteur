// Make a world layout from a supplied fixed camera, not a camera from a layout.
// No model lookup, native call, camera lease, playback or visibility assertion.
import { axesFromRotation, toWorld } from './spatial.mjs';

const ex='const a={model:"plinth_model",source:"model",box:{min:[-.4,-.4,-.1],max:[.6,.4,1.9]}}; const s={camera:{pos:[0,-9,1],target:[0,0,1],fov:48},assets:{plinth:a},subjects:{statue:{asset:"plinth",uv:[.33,.55],height:[.25,.42],depthM:[4,14]},echo:{asset:"plinth",uv:[.72,.47],height:[.13,.25],depthM:[9,20]}}}; ';
export const api=[{
  name:'screenStage.plan',sig:'screenStage.plan({camera,assets,subjects,layers=[],keepOut={},margin=0.05,clearanceM=0.02,maxNodes=12000})',
  tags:['reverse framing','screen composition','stage','screen marks','depth','foreground','background','set layout','blocking','occlusion geometry'],
  returns:'{state:"planned"|"blocked",spec,subjects,layers,tested,limits,visualConfirmed:null,worldClearance:null}',
  summary:'Offline. Keep one supplied look-at camera fixed. Give each named model box a target UV centre, screen height band and depth range. Solve upright prop pivots with exact inverse box projection, optional floor height, supplied scale choices, layered screen rectangles and world clearances. Reuse resulting spec in setLayout. Bounded search, no camera movement, entity lookup, pixels, or occlusion proof. See docs/screen-stage.md.',
  example:ex+'const p=screenStage.plan(s); return {state:p.state, subjects:p.subjects}',
}];

const eps=1e-8, maxCoord=1e5, deg=180/Math.PI;
const isObj=o=>!!o&&typeof o==='object'&&!Array.isArray(o);
const within=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const coords=(v,n,lim=maxCoord)=>Array.isArray(v)&&v.length===n&&[...v].every(x=>within(x,-lim,lim));
const nameOf=s=>typeof s==='string'&&/^[A-Za-z][\w-]{0,31}$/.test(s)&&!(s in Object.prototype)&&s!=='then';
const dot=(a,b)=>a.reduce((tot,n,k)=>tot+n*b[k],0);
const offset=(a,b)=>a.map((n,k)=>n-b[k]);
const wrap=r=>(r%360+360)%360;
const bounds=(xs)=>[Math.min(...xs),Math.max(...xs)];
const scope={source:'supplied',executed:false,visualConfirmed:null,worldClearance:null,
  limits:'Predicted upright model-box rectangles only. Depth order and screen overlap do not prove occlusion, visibility, contact or a clear world.'};

function relativeCorners(box,scale,heading,camera) {
  const turn=heading/deg,c=Math.cos(turn),s=Math.sin(turn),pts=[];
  for(const z of [box.min[2],box.max[2]]) for(const y of [box.min[1],box.max[1]]) for(const x of [box.min[0],box.max[0]]) {
    const off=[x*c-y*s,x*s+y*c,z].map(n=>n*scale);
    pts.push([dot(off,camera.right),dot(off,camera.forward),dot(off,camera.up)]);
  }
  return pts;
}

// Each extremum is monotone in the horizontal or vertical pivot shift.
// A pivot outside these bounds puts every corner on one side of the mark.
function pivotAxis(points,axis,depth,wanted) {
  let [lo,hi]=bounds(points.map(p=>wanted*(depth+p[1])-p[axis]));
  for(let i=0;i<42;i++) {
    const mid=(lo+hi)/2, [a,b]=bounds(points.map(p=>(mid+p[axis])/(depth+p[1])));
    if((a+b)/2<wanted) lo=mid; else hi=mid;
  }
  return (lo+hi)/2;
}

// At the depth where a centred box has exact height, both requested
// angular endpoints are tight. Each is a straight constraint in the pivot.
function depthForHeight(points,centre,height,ty) {
  const low=centre-height*ty, high=centre+height*ty;
  return (Math.max(...points.map(p=>low*p[1]-p[2]))-
    Math.min(...points.map(p=>high*p[1]-p[2])))/(high-low);
}
function rect(points,x,y,z,c) {
  const [left,right]=bounds(points.map(p=>.5+(x+p[0])/(2*c.tx*(y+p[1]))));
  const [top,bottom]=bounds(points.map(p=>.5-(z+p[2])/(2*c.ty*(y+p[1]))));
  return {left,right,top,bottom,height:bottom-top};
}
const overlap=(a,b)=>Math.max(0,Math.min(a.right,b.right)-Math.max(a.left,b.left))*
  Math.max(0,Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top))/((b.right-b.left)*b.height);

export function install({GtaError,globals}) {
  const need=(v,why)=>{ if(!v) throw new GtaError('screenStage: '+why); };
  function allowed(obj,names,where) {
    need(isObj(obj),where+' needs an object');
    for(const k of Object.keys(obj)) need(names.includes(k),'unknown '+where+' field '+k);
  }
  function num(v,a,b,where) {
    need(within(v,a,b),where+' must be '+a+'..'+b);
    return v;
  }
  function boundedList(v,a,b,where) {
    need(Array.isArray(v)&&v.length>=a&&v.length<=b,where+' needs '+a+'–'+b+' entries');
    return [...v];
  }
  function pair(v,lo,hi,where) {
    need(Array.isArray(v)&&v.length===2&&within(v[0],lo,hi)&&within(v[1],v[0],hi),where+' needs [min,max]');
    return [...v];
  }
  function map(v,min,max,where) {
    need(isObj(v),where+' needs a named map');
    const ns=boundedList(Object.keys(v),min,max,where);
    need(ns.every(nameOf)&&new Set(ns.map(n=>n.toLowerCase())).size===ns.length,where+' names must be distinct and valid');
    return ns;
  }

  function plan(input) {
    allowed(input,['camera','assets','subjects','layers','keepOut','margin','clearanceM','maxNodes'],'plan');
    const {camera,assets,subjects,layers=[],keepOut={},margin=.05,clearanceM=.02,maxNodes=12000}=input;
    allowed(camera,['pos','target','fov','aspect'],'camera');
    const {pos,target,fov,aspect=16/9}=camera;
    need(coords(pos,3)&&coords(target,3),'camera needs world pos and target [x,y,z]');
    num(fov,10,130,'vertical fov');
    num(aspect,.25,4,'aspect');
    const [dx,dy,dz]=offset(target,pos), flat=Math.hypot(dx,dy), ty=Math.tan(fov/(2*deg));
    need(flat>1e-6,'camera aim cannot be coincident or vertical');
    const yaw=deg*Math.atan2(-dx,dy), pitch=deg*Math.atan2(dz,flat);
    const cam={pos:pos.slice(),ty,tx:ty*aspect,...axesFromRotation([pitch,0,yaw])};
    num(margin,0,.4,'margin');
    num(clearanceM,0,5,'clearanceM');
    need(Number.isInteger(maxNodes)&&within(maxNodes,1,16000),'maxNodes must be 1..16000');

    const assetNames=map(assets,1,12,'assets'), roles=map(subjects,1,8,'subjects');
    const cleaned=Object.fromEntries(assetNames.map(n=>{
      const a=assets[n];
      allowed(a,['source','model','label','box'],n);
      need(['model','estimate','placeholder'].includes(a.source),n+' needs a bounds source');
      need(a.source==='placeholder'?a.model===undefined:typeof a.model==='string'&&a.model.length>0,n+' needs an object model');
      const box=a.box;
      need(isObj(box)&&coords(box.min,3,500)&&coords(box.max,3,500)&&box.min.every((x,k)=>box.max[k]-x>=.001)&&
        !Object.hasOwn(box,'scale')&&!Object.hasOwn(box,'scaleSource'),n+' needs UNSCALED base dimensions about the pivot');
      return [n,{source:a.source,...(a.model!==undefined?{model:a.model}:{}),...(a.label!==undefined?{label:a.label}:{}),
        box:{min:[...box.min],max:[...box.max],...(box.kind!==undefined?{kind:box.kind}:{}),...(box.model!==undefined?{model:box.model}:{})}}];
    }));
    const keepNames=map(keepOut,0,24,'keepOut');
    const modelKeep=Object.fromEntries(keepNames.map(name=>{
      const k=keepOut[name];
      allowed(k,['pos','yawDeg','box'],'keepOut');
      need(coords(k.pos,3)&&isObj(k.box)&&coords(k.box.min,3,500)&&coords(k.box.max,3,500)&&
        k.box.min.every((x,i)=>k.box.max[i]-x>=.001)&&!Object.hasOwn(k.box,'scale')&&
        !Object.hasOwn(k.box,'scaleSource'),'keepOut requires a world pose and unscaled local box');
      return [name,{pos:[...k.pos],yawDeg:num(k.yawDeg===undefined?0:k.yawDeg,-maxCoord,maxCoord,'keepOut yawDeg'),
        box:{min:[...k.box.min],max:[...k.box.max]}}];
    }));
    const ruleList=boundedList(layers,0,24,'layers').map(rule=>{
      allowed(rule,['front','back','gapM','overlap'],'layer');
      const {front,back,gapM=0,overlap=[0,1]}=rule;
      need(front!==back&&roles.includes(front)&&roles.includes(back),'layer needs two distinct known roles');
      return {front,back,gapM:num(gapM,0,50,'layer gapM'),overlap:pair(overlap,0,1,'overlap fraction of back box')};
    });
    const ordering=new Set(),done=new Set();
    function visit(n) {
      if(done.has(n)) return;
      need(!ordering.has(n),'layer depth cycle at '+n);
      ordering.add(n);
      for(const rule of ruleList) if(rule.front===n) visit(rule.back);
      ordering.delete(n);
      done.add(n);
    }
    for(const name of roles) visit(name);

    const aim={pos:pos.slice(),target:target.slice(),fov,aspect};
    const base={...scope,camera:aim,margin,clearanceM};
    const fail=(phase,reason,detail={})=>({...base,state:'blocked',phase,reason,spec:null,subjects:{},layers:[],...detail});
    const candidates={}, rows={};
    for(const role of roles) {
      const o=subjects[role];
      allowed(o,['asset','uv','height','preferHeight','depthM','yawDeg','scales','floorZ','uvTolerance','depthSamples'],role);
      const {asset,uv,depthM,yawDeg=0,scales=[1],floorZ,uvTolerance=.015,depthSamples=14}=o;
      need(assetNames.includes(asset),role+' needs a known asset');
      need(Array.isArray(uv)&&uv.length===2&&[...uv].every(v=>within(v,0,1)),role+' uv needs fractions from top left');
      num(uvTolerance,0,.15,'uvTolerance');
      need(Number.isInteger(depthSamples)&&within(depthSamples,4,24),'depthSamples must be 4..24');
      const depth=pair(depthM,.06,500,role+' depthM'), band=pair(o.height,.01,.95,role+' height');
      const pref=o.preferHeight===undefined?(band[0]+band[1])/2:num(o.preferHeight,band[0],band[1],'preferHeight');
      const facing=yawDeg==='camera'?wrap(yaw+180):wrap(num(yawDeg,-maxCoord,maxCoord,'yawDeg'));
      const scaleChoices=[...new Set(boundedList(scales,1,6,'scales').map(n=>num(n,.01,1.99,'prop scale')))];
      if(floorZ!==undefined) num(floorZ,-maxCoord,maxCoord,'floorZ');
      const xWant=(uv[0]-.5)*cam.tx*2, zWant=(.5-uv[1])*cam.ty*2;
      const best=[];
      const checks={near:0,height:0,mark:0,edges:0};
      for(const scale of scaleChoices) {
        const a=cleaned[asset], model=a.box;
        const pts=relativeCorners(model,scale,facing,cam);
        const [near,far]=bounds(pts.map(p=>p[1]));
        const [start,end]=depth;
        const validDepth=Math.max(start,.050001-near);
        if(validDepth>end) { checks.near++; continue; }
        const grid=Array.from({length:depthSamples},(_,i)=>
          validDepth*(end/validDepth)**(i/(depthSamples-1)));
        grid[0]=validDepth; grid[grid.length-1]=end;
        const ys=[...grid];
        if(floorZ===undefined) {
          for(const h of [band[0],pref,band[1]]) ys.push(depthForHeight(pts,zWant,h,cam.ty));
        } else {
          need(cam.up[2]>.01,'camera tilt is too close to vertical for a floor constraint');
          const zAt=y=>(floorZ-pos[2]-y*cam.forward[2]-model.min[2]*scale)/cam.up[2];
          const vertical = y=>{
            const z=zAt(y), [v0,v1]=bounds(pts.map(p=>.5-(z+p[2])/(2*cam.ty*(y+p[1]))));
            return [(v0+v1)/2,v1-v0];
          };
          // Candidates where grounded projection crosses a requested eye-line
          // or height limit; a bounded grid also retains useful alternatives.
          for(const [idx,goals] of [[0,[uv[1]-uvTolerance,uv[1],uv[1]+uvTolerance]],[1,[band[0],pref,band[1]]]]) {
            for(const goal of goals) for(let j=1;j<grid.length;j++) {
              let l=grid[j-1],r=grid[j], f=vertical(l)[idx]-goal;
              const g=vertical(r)[idx]-goal;
              if(f*g>=0) continue;
              for(let k=0;k<32;k++){
                const m=(l+r)/2, h=vertical(m)[idx]-goal;
                if(f*h>0){l=m;f=h;}else r=m;
              }
              ys.push((l+r)/2);
            }
          }
        }
        const used=new Set();
        for(const y0 of ys) {
          if(!within(y0,validDepth-eps,end+eps)) continue;
          const y=Math.min(end,Math.max(validDepth,y0)), id=y.toFixed(7);
          if(used.has(id)) continue;
          used.add(id);
          const x=pivotAxis(pts,0,y,xWant);
          const z=floorZ===undefined?pivotAxis(pts,2,y,zWant):
            (floorZ-pos[2]-y*cam.forward[2]-model.min[2]*scale)/cam.up[2];
          const b=rect(pts,x,y,z,cam);
          const cx=(b.left+b.right)/2,cy=(b.top+b.bottom)/2,markError=Math.hypot(cx-uv[0],cy-uv[1]);
          if(b.height<band[0]-eps||b.height>band[1]+eps) { checks.height++;continue; }
          if(markError>uvTolerance+eps) { checks.mark++;continue; }
          if(Math.min(b.left,b.top,1-b.right,1-b.bottom)<margin-eps) { checks.edges++;continue; }
          const pivot=toWorld(cam,[x,y,z]);
          if(!coords(pivot,3)) { checks.edges++;continue; }
          const score=Math.abs(b.height-pref)/pref+4*markError+.025*Math.abs(Math.log(scale));
          best.push({asset,screen:b,centerUV:[cx,cy],markErrorUV:markError,pivot,scale,yawDeg:facing,
            depthM:y,nearM:y+near,farM:y+far,bottomZ:pivot[2]+model.min[2]*scale,score});
        }
      }
      best.sort((a,b)=>a.score-b.score||a.depthM-b.depthM||a.scale-b.scale);
      rows[role]={feasible:best.length,failed:checks};
      if(!best.length) return fail('framing','no candidate meets the supplied frame, height, floor and depth constraints',{
        role,candidates:rows});
      candidates[role]=best.slice(0,96);
    }
    const order=roles.slice().sort((a,b)=>candidates[a].length-candidates[b].length);
    const assigned={}, suffix=Array(order.length+1).fill(0);
    for(let i=order.length-1;i>=0;i--) suffix[i]=suffix[i+1]+candidates[order[i]][0].score;
    const anchor='cameraOrigin';
    const make=()=>({
      anchors:{[anchor]:{pos:pos.slice(),yawDeg:0}},assets:cleaned,keepOut:modelKeep,clearanceM,
      props:Object.fromEntries(roles.map(role=>{
        const r=assigned[role];
        return [role,{anchor,asset:r.asset,offset:offset(r.pivot,pos),yawDeg:r.yawDeg,scale:r.scale}];
      })),
    });
    let best=null,visited=0,setChecks=0,layerRejects=0,firstConflict=null,budgetHit=false;
    const layersNow=(r)=>{
      const a=assigned[r.front],b=assigned[r.back];
      if(!a||!b) return null;
      const gapM=b.nearM-a.farM, overlapFraction=overlap(a.screen,b.screen);
      return {...r,requiredGapM:r.gapM,gapM,overlapFraction,ok:gapM>=r.gapM-eps &&
        overlapFraction>=r.overlap[0]-eps && overlapFraction<=r.overlap[1]+eps};
    };
    function search(i,cost) {
      if(budgetHit||best&&cost+suffix[i]>=best.cost-eps) return;
      if(i===order.length) {
        if(++setChecks>160) {budgetHit=true;return;}
        const spec=make(), set=globals.setLayout.plan(spec);
        if(set.ok) best={spec,set,cost,selected:{...assigned},relations:ruleList.map(layersNow)};
        else firstConflict??=set.conflicts;
        return;
      }
      const role=order[i];
      for(const c of candidates[role]) {
        if(++visited>maxNodes) {budgetHit=true;break;}
        if(best&&cost+c.score+suffix[i+1]>=best.cost-eps) break;
        assigned[role]=c;
        if(ruleList.some(r=>layersNow(r)?.ok===false)) layerRejects++;
        else search(i+1,cost+c.score);
        delete assigned[role];
        if(budgetHit) break;
      }
    }
    search(0,0);
    const tested={visited:Math.min(visited,maxNodes),setChecks:Math.min(setChecks,160),layerRejects,budgetHit,
      prunedCandidates:roles.some(role=>candidates[role].length<rows[role].feasible)};
    if(!best) return fail(budgetHit?'budget':firstConflict?'geometry':'layers',
      budgetHit?'bounded search ran out before finding a compatible set':firstConflict?'candidate boxes conflict in the supplied set':'supplied depth and overlap rules exclude the candidates',
      {tested,candidates:rows,conflicts:firstConflict??[]});
    return {...base,state:'planned',spec:best.spec,subjects:best.selected,layers:best.relations,tested,candidates:rows};
  }
  return {globals:{screenStage:{plan}}};
}
