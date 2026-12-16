// Deterministic pinned-cloth proxy for fictional costume and set dressing.
// Positions are authored metres; the solver does not access the game or
// identify any real garment, material, body or load.
import {isProxy} from 'node:util/types';

const tags=['cloth','fabric follow-through','scarf','cape proxy','banner','secondary motion','costume'];
const example='const p=fabric.plan({durationMs:1800,stepMs:20,size:[.48,.65],grid:[5,6],\n'+
  ' anchor:[[0,[0,0,1.5],0],[400,[0,0,1.5],0],[1000,[0,.9,1.5],75],[1800,[0,.9,1.5],75]],\n'+
  ' air:[[0,[0,0,0]],[800,[0,2.4,.15]],[1800,[0,0,0]]]});';
const flags={source:'provided',executed:false,visualConfirmed:null,runtimeCloth:null,worldClearance:null};
export const api=[{
  name:'fabric.plan',tags,
  sig:'fabric.plan({durationMs,stepMs?,size,grid?,anchor,air?,drag?,flex?,iterations?,floorZ?,keepOut?,radiusM?,maxStretch?})',
  returns:'{state:"modeled"|"blocked"|"inconclusive",steps,grid,summary,firstConflict?,source,executed:false,runtimeCloth:null,visualConfirmed:null,worldClearance:null}',
  required:['state','steps','source','runtimeCloth','worldClearance'],
  summary:'Offline. Rehearse a pinned cloth patch moving with an authored anchor XYZ/yaw track, soft bend, gravity and supplied acceleration wind proxy. Screens distance error and chords of vertex positions against modeled keep-outs. Not real fabric, swept triangles, a rig, or game motion. See docs/fabric.md.',
  example:example+'\nreturn p',
},{
  name:'fabric.mesh',tags,
  sig:'fabric.mesh(originalPlan,atMs)',
  returns:'{state:"proxy",atMs,vertices,triangles,source,executed:false,runtimeCloth:null,visualConfirmed:null}',
  required:['state','atMs','vertices','triangles','runtimeCloth'],
  summary:'Offline. Get positions and triangle indices at one exact grid time on the original fabric.plan. Blocked proxies can be inspected without claiming clearance. No game asset output or actual evidence.',
  example:example+'\nreturn fabric.mesh(p,1320)',
},{
  name:'fabric.draw',tags,
  sig:'fabric.draw(originalPlan,atMs,view?)',
  returns:'{state:"proxy",atMs,view,svg,source,executed:false,runtimeCloth:null,visualConfirmed:null}',
  required:['state','atMs','svg','runtimeCloth'],
  summary:'Offline. Make a vector schematic of the modeled deformed patch at a grid time. Same view framing across the take. Optional front, side or oblique. Not a game screenshot.',
  example:example+'\nreturn fabric.draw(p,1320,"oblique")',
}];
export const checks=[{name:'fabric: pinned edge follows the acting mark while the free edge trails',
  code:example+'\nconst a=fabric.mesh(p,1000);return p.state==="modeled"&&a.vertices[0][1]>.6&&a.vertices.at(-1)[1]<a.vertices[4][1]-.12&&p.runtimeCloth===null;'}];

const n=(x,lo,hi)=>Number.isFinite(x)&&x>=lo&&x<=hi;
const whole=(x,lo,hi)=>Number.isInteger(x)&&n(x,lo,hi);
const id=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,23}$/i.test(x)&&!(x in Object.prototype)&&x!=='then';
const list=(x,n,m)=>Array.isArray(x)&&x.length>=n&&x.length<=m;
const vec=(x,k,lo,hi)=>list(x,k,k)&&x.every(v=>n(v,lo,hi));
const add=(a,b)=>a.map((v,i)=>v+b[i]),sub=(a,b)=>a.map((v,i)=>v-b[i]),mul=(a,d)=>a.map(v=>v*d);
const norm=a=>Math.hypot(...a);
const blend=(a,b,u)=>add(a,mul(sub(b,a),u));
function yawPos(p,yaw,x){const t=yaw*Math.PI/180;return [p[0]+x*Math.cos(t),p[1]+x*Math.sin(t),p[2]];}
function sample(keys,t) {
  const b=keys.findIndex(row=>row[0]>=t);
  if(keys[b][0]===t)return keys[b].slice(1);
  const [tb,pb,yb]=keys[b],[ta,pa,ya]=keys[b-1],u=(t-ta)/(tb-ta);
  return [blend(pa,pb,u),ya===undefined?undefined:ya+(yb-ya)*u];
}
function hit(a,b,box,r) {
  let lo=0,hi=1;
  for(let i=0;i<3;i++) {
    const min=box.min[i]-r,max=box.max[i]+r,d=b[i]-a[i];
    if(d===0) {
      if(a[i]<min||a[i]>max)return null;
    } else {
      const t=(min-a[i])/d,u=(max-a[i])/d;
      lo=Math.max(lo,Math.min(t,u));hi=Math.min(hi,Math.max(t,u));
      if(lo>hi)return null;
    }
  }
  return lo;
}

export function install({GtaError}) {
  const originals=new WeakMap(),need=(ok,why)=>{if(!ok)throw new GtaError('fabric: '+why);};
  function fields(x,keys,what) {
    need(x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).every(k=>keys.includes(k)),
      what+' has unexpected fields or is not an object');
  }
  function snapshot(root) {
    let count=0;
    function copy(x,depth) {
      need(depth<12&&++count<=1500,'input too large or deeply nested');
      if(['number','string'].includes(typeof x))return x;
      need(x!==null&&typeof x==='object'&&!isProxy(x),'expected plain data');
      const arr=Array.isArray(x),keys=Reflect.ownKeys(x),out=arr?[]:Object.create(null);
      need(keys.length<=120&&(!arr||keys.length===x.length+1),'expected bounded dense data');
      for(const k of keys) {
        if(arr&&k==='length')continue;
        const d=Object.getOwnPropertyDescriptor(x,k);
        need(d.enumerable&&'value' in d&&typeof k==='string'&&(!arr||k===String(out.length)),'expected plain values');
        out[k]=copy(d.value,depth+1);
      }
      return out;
    }
    return copy(root,0);
  }
  function parse(input) {
    fields(input,['durationMs','stepMs','size','grid','anchor','air','drag','flex','iterations','floorZ','keepOut','radiusM','maxStretch'],'plan');
    const {durationMs,stepMs=20,size,grid=[5,6],anchor,air,drag=3.5,flex=.00008,iterations=12,floorZ,
      keepOut=[],radiusM=.012,maxStretch=.12}=input;
    need(whole(stepMs,10,40)&&whole(durationMs,stepMs*4,6000)&&durationMs%stepMs===0&&durationMs/stepMs<=300,
      'choose an exact .01–.04 s step and up to 300 steps (6 s max)');
    need(vec(size,2,.08,4)&&list(grid,2,2)&&grid.every(x=>whole(x,2,8))&&n(drag,0,25)&&n(flex,1e-6,.015)&&
      whole(iterations,4,24)&&n(radiusM,0,.1)&&n(maxStretch,.005,.5)&&(floorZ===undefined||n(floorZ,-100,100)),
      'invalid patch size, grid, drag, flex, iterations, radius, length tolerance or floor');
    function keys(rows,isAnchor) {
      need(list(rows,2,12),'each authored track needs 2..12 keys');
      let prev=-stepMs;
      return rows.map((r,i)=>{
        need(list(r,isAnchor?3:2,isAnchor?3:2)&&whole(r[0],prev+stepMs,durationMs)&&vec(r[1],3,isAnchor?-100:-20,isAnchor?100:20)&&
          (!isAnchor||n(r[2],-1080,1080)),'invalid track key time, position, yaw or approximation acceleration');
        if(i===0)need(r[0]===0,'each track starts at 0 ms');
        if(i===rows.length-1)need(r[0]===durationMs,'each track ends at durationMs');
        if(isAnchor&&i>0) {
          const old=rows[i-1],dt=(r[0]-old[0])/1000;
          need(norm(sub(r[1],old[1]))<=dt*20&&Math.abs(r[2]-old[2])<=600*dt,
            'anchor legs must be at most 20 m/s and 600 deg/s');
        }
        prev=r[0];return r;
      });
    }
    const a=keys(anchor,true),w=keys(air??[[0,[0,0,0]],[durationMs,[0,0,0]]],false);
    need(list(keepOut,0,10),'use at most ten static authored boxes');
    const used=new Set();
    for(const box of keepOut) {
      fields(box,['id','min','max'],'keep-out');
      need(id(box.id)&&!used.has(box.id.toLowerCase())&&vec(box.min,3,-100,100)&&
        vec(box.max,3,-100,100)&&box.min.every((x,j)=>x<box.max[j]),'keep-outs need a distinct id and ordered XYZ min/max');
      used.add(box.id.toLowerCase());
    }
    return {durationMs,stepMs,size,grid,anchor:a,air:w,drag,flex,iterations,floorZ,keepOut,radiusM,maxStretch};
  }

  function plan(input) {
    const p=parse(snapshot(input)),{durationMs,stepMs,grid:[cols,rows],size:[width,length],anchor,air,drag,flex,iterations,
      floorZ,keepOut,radiusM,maxStretch}=p;
    const steps=durationMs/stepMs,dt=stepMs/1000,damp=Math.exp(-drag*dt),dx=width/(cols-1),dz=length/(rows-1),N=cols*rows;
    const pin=(j,pose)=>yawPos(pose[0],pose[1],dx*j-width/2),top=sample(anchor,0);
    let pos=Array.from({length:N},(_,j)=>add(pin(j%cols,top),[0,0,-dz*Math.floor(j/cols)])),velocity=pos.map(()=>[0,0,0]);
    const links=[],triangles=[],structural=[];
    const edge=(a,b,rest,kind,c)=>{
      const e={a,b,rest,kind,alpha:c/(dt*dt)};
      links.push(e);
      if(kind!=='bend')structural.push(e);
    };
    for(let r=0;r<rows;r++)for(let c=0;c<cols;c++) {
      const k=r*cols+c;
      if(c+1<cols)edge(k,k+1,dx,'weft',0);
      if(r+1<rows)edge(k,k+cols,dz,'warp',0);
      if(r+1<rows&&c+1<cols) {
        const d=Math.hypot(dx,dz);
        edge(k,k+cols+1,d,'shear',1e-7);edge(k+1,k+cols,d,'shear',1e-7);
        triangles.push([k,k+cols,k+1],[k+1,k+cols,k+cols+1]);
      }
      if(c+2<cols)edge(k,k+2,2*dx,'bend',flex);
      if(r+2<rows)edge(k,k+2*cols,2*dz,'bend',flex);
    }
    const history=[],floor=floorZ===undefined?undefined:floorZ+radiusM;
    let firstConflict=null,peak={maxErrorFraction:0,atMs:0,edge:null},floorSamples=0,minZ=Infinity;
    function note(why,atMs,detail) {
      if(!firstConflict||atMs<firstConflict.atMs)firstConflict={why,atMs,...detail};
    }
    function evaluate(t,previous) {
      for(const [j,v] of pos.entries()) {
        minZ=Math.min(minZ,v[2]);
        if(floor!==undefined&&v[2]<=floor+1e-9)floorSamples++;
        if(floor!==undefined&&v[2]<floor-1e-9)note('vertex-below-floor',t,{vertex:j});
        for(const box of keepOut) {
          const u=hit(previous?.[j]??v,v,box,radiusM);
          if(u!==null)note('vertex-chord-enters-box',previous?t-stepMs+u*stepMs:t,{vertex:j,box:box.id,stepEndMs:t});
        }
      }
      for(const e of structural) {
        const ratio=norm(sub(pos[e.b],pos[e.a]))/e.rest,error=Math.abs(ratio-1);
        if(error>peak.maxErrorFraction)peak={maxErrorFraction:error,atMs:t,edge:[e.a,e.b],kind:e.kind,ratio};
        if(error>maxStretch+1e-9)note('modeled-edge-length-error',t,{edge:[e.a,e.b],kind:e.kind,ratio,limit:maxStretch});
      }
      history.push(pos);
    }
    // A proposed floor cannot snip the authored upright initial mesh.
    // Keep diagnostics and continue previewing, but do not grant a pass.
    evaluate(0);
    for(let k=1;k<=steps;k++) {
      const t=k*stepMs,previous=pos,pose=sample(anchor,t);
      const accel=add(sample(air,t-stepMs/2)[0],[0,0,-9.81]);
      pos=previous.map((v,i)=>i<cols?pin(i,pose):add(v,mul(add(mul(velocity[i],damp),mul(accel,dt)),dt)));
      const lambda=new Float64Array(links.length);
      for(let j=0;j<iterations;j++) {
        for(let l=0;l<links.length;l++) {
          const i=j%2===0?l:links.length-1-l,e=links[i],a=pos[e.a],b=pos[e.b],d=sub(b,a),len=norm(d);
          const wa=e.a<cols?0:1,wb=e.b<cols?0:1;
          if(wa+wb===0||len<1e-12)continue;
          const dl=(-(len-e.rest)-e.alpha*lambda[i])/(wa+wb+e.alpha);
          lambda[i]+=dl;
          const correction=mul(d,dl/len);
          if(wa)pos[e.a]=sub(a,correction);
          if(wb)pos[e.b]=add(b,correction);
        }
        if(floor!==undefined)for(let i=cols;i<N;i++)if(pos[i][2]<floor)pos[i][2]=floor;
      }
      if(!pos.every(v=>vec(v,3,-1000,1000)))
        return {...flags,state:'inconclusive',steps:k-1,grid:p.grid,summary:{reason:'numerical-limit'}};
      velocity=pos.map((v,i)=>{
        const dv=mul(sub(v,previous[i]),1/dt);
        if(floor!==undefined&&i>=cols&&v[2]<=floor&&dv[2]<0)dv[2]=0;
        return dv;
      });
      evaluate(t,previous);
    }
    const out={...flags,state:firstConflict?'blocked':'modeled',grid:p.grid.slice(),durationMs,stepMs,steps,
      summary:{vertexCount:N,triangles:triangles.length,minZ,floorSamples,peak},
      ...(firstConflict?{firstConflict}:{})};
    originals.set(out,{history,triangles,stepMs,durationMs,cols});
    return out;
  }

  function original(p,t) {
    const q=originals.get(p);
    need(q,'use the original computed fabric.plan in this run');
    need(whole(t,0,q.durationMs)&&t%q.stepMs===0,'atMs must be an exact solver-grid sample');
    return q;
  }
  function mesh(p,t) {
    const q=original(p,t);
    return {...flags,state:'proxy',atMs:t,vertices:q.history[t/q.stepMs].map(x=>x.slice()),triangles:q.triangles.map(x=>x.slice())};
  }
  function draw(p,t,view='front') {
    const q=original(p,t);
    need(['front','side','oblique'].includes(view),'view must be front, side or oblique');
    const project=([x,y,z])=>view==='front'?[x,-z]:view==='side'?[y,-z]:[(x+y)*Math.SQRT1_2,-z+(y-x)*.24];
    let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity;
    for(const vertices of q.history)for(const v of vertices) {
      const [x,y]=project(v);x0=Math.min(x,x0);x1=Math.max(x,x1);y0=Math.min(y,y0);y1=Math.max(y,y1);
    }
    const scale=140/Math.max(.05,x1-x0,y1-y0);
    const pts=q.history[t/q.stepMs].map(v=>{const [x,y]=project(v);return Math.round(84+(x-(x0+x1)/2)*scale)+' '+Math.round(84+(y-(y0+y1)/2)*scale);});
    const faces=q.triangles.map(([a,b,c])=>'M'+pts[a]+'L'+pts[b]+' '+pts[c]+'Z').join('');
    const pins='M'+pts.slice(0,q.cols).join('L');
    return {...flags,state:'proxy',atMs:t,view,svg:'<svg xmlns="http://www.w3.org/2000/svg" width="168" height="168" viewBox="0 0 168 168">'+
      '<rect width="168" height="168" fill="#262438"/><path d="'+faces+'" fill="#d56883" stroke="#f4b4c9" stroke-width=".5" fill-rule="nonzero"/>'+
      '<path d="'+pins+'" stroke="#8bd4e4" stroke-width="2" fill="none"/></svg>'};
  }
  return {globals:{fabric:{plan,mesh,draw}}};
}
