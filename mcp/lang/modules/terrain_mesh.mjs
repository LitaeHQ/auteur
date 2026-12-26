// Piecewise-linear terrain mesh with exact overlap checks on a trusted supplied grid.
import {isProxy} from 'node:util/types';
import {createHash} from 'node:crypto';

const tags=['terrain LOD','mesh export','OBJ','adaptive mesh','ground grid','terrain relief','geometry','offline'];
export const api=[{
  name:'terrainMesh.plan',
  sig:'terrainMesh.plan({terrain,witnesses,maxErrorM?,maxWitnessErrorM?})',
  returns:'{state,vertices,triangles,sourceTriangles,maxDeviationM,witnesses,bytes,sha256,executed:false,visualConfirmed:null}',
  required:['state','triangles','sourceTriangles','witnesses','executed','visualConfirmed'],
  tags,
  summary:'Offline: export an editable stitched OBJ from a 2^k+1 square authored height grid. Check full piecewise-linear deviation after seam stitching, use authored refinement probes if present, and reserve independent height observations for verification only. Unknown source triangles remain holes. See docs/terrain-mesh.md.',
  example:'return terrainMesh.plan({terrain,witnesses:[{id:"check",xy:[1.25,2.4],heightM:.82}]})',
},{
  name:'terrainMesh.page',
  sig:'terrainMesh.page(original,{offset?,length?}={})',
  returns:'{state,offset,next,total,sha256,base64,executed:false,visualConfirmed:null}',
  required:['state','offset','next','total','sha256','base64','executed'],
  tags,
  summary:'Read bounded exact OBJ bytes in order from an original certified plan. Concatenate decoded pages and verify the included SHA-256, or use tools/export/export-terrain-mesh.mjs with the same spec.',
  example:'const p=terrainMesh.plan(spec);return terrainMesh.page(p,{offset:0,length:1024})',
}];

const meta=()=>({source:'supplied-piecewise-linear-grid-and-height-witnesses',visualConfirmed:null,worldClearance:null,executed:false});
const num=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const int=(n,a,b)=>Number.isInteger(n)&&n>=a&&n<=b;
const id=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(x);
const eps=1e-10, workLimit=2_500_000;
const R=x=>Number(x.toFixed(7));
const upper=x=>Math.ceil(Math.max(0,x-1e-12)*1e8)/1e8;
const turn=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
const ext=(vertices,i)=>[Math.min(...vertices.map(v=>v[i])),Math.max(...vertices.map(v=>v[i]))];
function rec(raw,keys,n,need,name) {
  need(raw!==null&&typeof raw==='object'&&!isProxy(raw)&&!Array.isArray(raw),'use a JSON '+name+' record');
  const p=Object.getPrototypeOf(raw);
  need(!p||(!isProxy(p)&&Object.getPrototypeOf(p)===null&&typeof Object.getOwnPropertyDescriptor(p,'constructor')?.value==='function'),
    'use plain objects for '+name);
  const a=Object.create(null),ks=Reflect.ownKeys(raw);
  need(ks.length<=n,'too many '+name+' fields');
  for(const k of ks){
    const d=Object.getOwnPropertyDescriptor(raw,k);
    need(typeof k==='string'&&keys.includes(k)&&d.enumerable&&Object.hasOwn(d,'value'),'unexpected '+name+' field');
    a[k]=d.value;
  }
  return a;
}
function list(raw,min,max,need,name) {
  need(!isProxy(raw)&&Array.isArray(raw)&&int(raw.length,min,max),'invalid '+name+' length');
  const ks=Reflect.ownKeys(raw);
  need(ks.pop()==='length'&&ks.length===raw.length,'use dense '+name+' arrays');
  return ks.map((k,i)=>{
    const d=Object.getOwnPropertyDescriptor(raw,k);
    need(k===String(i)&&d.enumerable&&Object.hasOwn(d,'value'),'unexpected '+name+' element');
    return d.value;
  });
}
function data(raw,need){
  const q=rec(raw,['terrain','witnesses','maxErrorM','maxWitnessErrorM'],4,need,'mesh'),
    d=rec(q.terrain,['origin','stepM','heights'],3,need,'terrain');
  const {stepM:step}=d,origin=list(d.origin,2,2,need,'world origin'),rows=list(d.heights,3,33,need,'height rows'),n=rows.length-1,
    {maxErrorM=.03,maxWitnessErrorM=.045}=q;
  need([2,4,8,16,32].includes(n)&&num(step,.01,8)&&origin.every(v=>num(v,-1e5,1e5))&&num(maxErrorM,.0002,2)&&
    num(maxWitnessErrorM,.0002,2),'use a square 2^k+1 grid (3–33), valid metric origin/step, and bounded tolerances');
  const grid=rows.map(row=>{
    const f=list(row,n+1,n+1,need,'height row');
    need(f.every(v=>v===null||num(v,-1e5,1e5)),'height samples must be finite metres or null');return f;
  });
  const ids=new Set(),witnesses=list(q.witnesses,1,16,need,'withheld height witnesses').map(raw=>{
    const t=rec(raw,['id','xy','heightM','toleranceM','role'],5,need,'witness'),xy=list(t.xy,2,2,need,'witness XY'),
      role=t.role??'verify';
    need(id(t.id)&&!ids.has(t.id)&&xy.every(v=>num(v,-1e6,1e6))&&num(t.heightM,-1e5,1e5)&&
      (role==='verify'||role==='refine')&&(t.toleranceM===undefined||num(t.toleranceM,.0002,maxWitnessErrorM)),
      'invalid witness label, role, height or tolerance');
    ids.add(t.id);
    const xyGrid=xy.map((v,i)=>(v-origin[i])/step);
    need(xyGrid.every(v=>num(v,-eps,n+eps)),'witness outside terrain bounds');
    need(xyGrid.some(v=>Math.abs(v-Math.round(v))>1e-6),'withheld witnesses need non-lattice heights');
    return {id:t.id,xy,xyGrid,role,heightM:t.heightM,tolerance:t.toleranceM??maxWitnessErrorM};
  });
  need(witnesses.some(a=>a.role==='verify')&&witnesses.every((a,i)=>witnesses.slice(i+1).every(b=>
    Math.hypot(a.xyGrid[0]-b.xyGrid[0],a.xyGrid[1]-b.xyGrid[1])>=.01)),
    'require distinct off-lattice observations with at least one verification-only witness');
  return {grid,n,step,origin,maxErrorM,maxWitnessErrorM,witnesses};
}
function vertex(p,x,y){return [x,y,p.grid[y][x]];}
function face(a,b,c) {
  const d=turn(a,b,c);
  return {v:[a,b,c],height:q=>a[2]+(turn(a,q,c)*(b[2]-a[2])+turn(a,b,q)*(c[2]-a[2]))/d};
}
function cell(p,x,y){
  const [a,b,e,d]=[vertex(p,x,y),vertex(p,x+1,y),vertex(p,x+1,y+1),vertex(p,x,y+1)];
  return [[a,b,e],[a,e,d]].filter(v=>v.every(q=>q[2]!==null)).map(t=>face(...t));
}
function overlap(poly,tri){
  let x=poly;
  for(let k=0;k<3;k++){
    const y=[],a=tri[k],b=tri[(k+1)%3];
    for(let i=0;i<x.length;i++){
      const p=x[i],q=x[(i+1)%x.length],c=turn(a,b,p),d=turn(a,b,q);
      if(c>=-eps)y.push(p);
      if((c<0)!==(d<0)){
        const v=c/(c-d);
        y.push([p[0]+(q[0]-p[0])*v,p[1]+(q[1]-p[1])*v]);
      }
    }
    x=y;
  }
  return x;
}
const inside=(f,p)=>f.v.every((a,i)=>turn(a,f.v[(i+1)%3],p)>=-eps);
function certify(p,f,use,budget){
  let worst=0;
  for(const t of f){
    const [xa,xb]=ext(t.v,0),[ya,yb]=ext(t.v,1);
    for(let y=ya;y<yb;y++)for(let x=xa;x<xb;x++)for(const r of p.cells[y][x]){
      if(++budget.use>workLimit)return null;
      const poly=overlap(t.v.map(v=>v.slice(0,2)),r.v);
      for(const q of poly)worst=Math.max(worst,Math.abs(t.height(q)-r.height(q)));
      if(use&&worst>p.maxErrorM+eps)return worst;
    }
  }
  return worst;
}
const children=a=>{
  const d=a.k/2;
  return [{x:a.x,y:a.y,k:d},{x:a.x+d,y:a.y,k:d},{x:a.x,y:a.y+d,k:d},{x:a.x+d,y:a.y+d,k:d}];
};
function fan(p,node,H=null,V=null){
  const {x,y,k}=node,z=x+k,f=y+k,a=[x,y],b=[z,y],c=[z,f],d=[x,f];
  if(k===1)return p.cells[y][x];
  const mid=vertex(p,x+k/2,y+k/2);
  const between=(r,A,B)=>[...(r??[])].filter(q=>q>A&&q<B).sort((a,b)=>a-b);
  const loop=[a,...between(H?.get(y),x,z).map(q=>[q,y]),
    b,...between(V?.get(z),y,f).map(q=>[z,q]),
    c,...between(H?.get(f),x,z).reverse().map(q=>[q,f]),
    d,...between(V?.get(x),y,f).reverse().map(q=>[x,q])];
  return loop.map(([u,v],i)=>face(mid,vertex(p,u,v),vertex(p,...loop[(i+1)%loop.length])));
}
function full(p,a){
  for(let y=a.y;y<=a.y+a.k;y++)for(let x=a.x;x<=a.x+a.k;x++)if(p.grid[y][x]===null)return false;
  return true;
}
function stitch(p,leaves){
  const H=new Map(),V=new Map();
  function add(map,k,v){if(!map.has(k))map.set(k,new Set());map.get(k).add(v);}
  for(const a of leaves){
    for(const x of [a.x,a.x+a.k])for(const y of [a.y,a.y+a.k]){
      add(H,y,x);add(V,x,y);
    }
  }
  return leaves.map(a=>({a,faces:fan(p,a,H,V)}));
}
function encode(p,faces){
  const vertices=[],map=new Map(),refs=[];
  const baseZ=faces[0].v[0][2],worldOrigin=[...p.origin,baseZ];
  const vIndex=v=>{
    const k=v[1]*(p.n+1)+v[0];
    if(!map.has(k)){map.set(k,vertices.length+1);vertices.push(v);}
    return map.get(k);
  };
  for(const f of faces)refs.push(f.v.map(vIndex));
  const rows=['# Auteur supplied offline terrain mesh', '# Y-up local metres [worldX-originX, worldZ-originZ, -(worldY-originY)]',
    '# original world XYZ origin '+worldOrigin.join(' '),'o AuteurTerrain'];
  for(const [x,y,z] of vertices)rows.push('v '+[x*p.step,z-baseZ,-y*p.step].map(v=>String(v===0?0:v)).join(' '));
  for(const [x,y] of vertices)rows.push('vt '+[x/p.n,y/p.n].join(' '));
  rows.push('s off');
  for(const f of refs)rows.push('f '+f.map(a=>a+'/'+a).join(' '));
  const bytes=Buffer.from(rows.join('\n')+'\n','ascii');
  return {bytes,vertices:vertices.length,worldOrigin};
}
export function generateTerrainMesh(raw,need){
  const p=data(raw,need),budget={use:0};
  p.cells=Array.from({length:p.n},(_,y)=>Array.from({length:p.n},(_,x)=>cell(p,x,y)));
  const sourceTriangles=p.cells.reduce((n,r)=>n+r.reduce((k,s)=>k+s.length,0),0),sourceCellCount=p.n*p.n;
  function blocked(reason,witnesses=[]){return {report:{...meta(),state:'blocked',reason,sourceTriangles,triangles:0,vertices:0,witnesses,
    workChecks:budget.use,bytes:null,sha256:null},bytes:null};}
  if(!sourceTriangles)return blocked('no_source_triangles');
  let leaves=[];
  function seed(a){
    if(a.k===1){leaves.push(a);return;}
    if(full(p,a)){
      const e=certify(p,fan(p,a),true,budget);
      if(e===null)return;
      if(e<=p.maxErrorM+eps){leaves.push(a);return;}
    }
    for(const k of children(a))if(budget.use<=workLimit)seed(k);
  }
  seed({x:0,y:0,k:p.n});
  if(budget.use>workLimit)return blocked('geometry_work_budget');
  const initialLeaves=leaves.length;
  let rounds=0,forcedByWitness=0,model=[],witnesses=[],max=0;
  for(;;){
    rounds++;
    model=stitch(p,leaves);max=0;
    const refine=new Set(),witnessRefine=new Set();
    for(const {a,faces} of model){
      if(a.k===1)continue;
      const e=certify(p,faces,true,budget);
      if(e===null)return blocked('geometry_work_budget');
      if(e>p.maxErrorM+eps)refine.add(a);
      else max=Math.max(max,e);
    }
    witnesses=[];
    for(const w of p.witnesses){
      const xy=w.xyGrid,hit=model.filter(t=>xy[0]>=t.a.x-eps&&xy[1]>=t.a.y-eps&&xy[0]<=t.a.x+t.a.k+eps&&xy[1]<=t.a.y+t.a.k+eps)
        .flatMap(t=>t.faces.filter(f=>inside(f,xy)).map(f=>({a:t.a,height:f.height(xy)})));
      if(!hit.length){witnesses.push({id:w.id,role:w.role,state:'unknown_at_hole',xy:w.xy});continue;}
      const lo=Math.min(...hit.map(q=>q.height)),hi=Math.max(...hit.map(q=>q.height)),err=Math.max(Math.abs(lo-w.heightM),Math.abs(hi-w.heightM));
      const ok=err<=w.tolerance+eps;
      witnesses.push({id:w.id,role:w.role,state:ok?'matched':'disagrees',xy:w.xy,observedM:w.heightM,predictedM:lo===hi?R(lo):[R(lo),R(hi)],
        worstErrorM:upper(err),toleranceM:w.tolerance});
      if(!ok&&w.role==='refine')for(const o of hit)if(o.a.k>1)witnessRefine.add(o.a);
    }
    forcedByWitness+=[...witnessRefine].filter(a=>!refine.has(a)).length;
    for(const a of witnessRefine)refine.add(a);
    if(!refine.size)break;
    leaves=leaves.flatMap(a=>refine.has(a)?children(a):[a]);
  }
  if(witnesses.some(q=>q.state==='unknown_at_hole'))return blocked('witness_in_unsupported_area',witnesses);
  if(witnesses.some(q=>q.state!=='matched'))return blocked('withheld_height_disagrees',witnesses);
  const faces=model.flatMap(a=>a.faces);
  const out=encode(p,faces),sha256=createHash('sha256').update(out.bytes).digest('hex');
  return {bytes:out.bytes,report:{...meta(),state:'planned',reason:null,sourceTriangles,sourceCellCount,
    triangles:faces.length,vertices:out.vertices,maxDeviationM:upper(max),worldOrigin:out.worldOrigin,
    holesInSource:sourceTriangles<2*sourceCellCount,witnesses,initialLeaves,leaves:leaves.length,rounds,forcedByWitness,
    bytes:out.bytes.length,sha256,workChecks:budget.use}};
}

export function install({GtaError,E,s}) {
  const need=(x,msg)=>{if(!x)throw new GtaError('terrainMesh: '+msg);};
  const originals=new WeakMap(),session=()=>E?.als?.getStore?.()??s;
  function plan(raw){
    const a=generateTerrainMesh(raw,need);
    if(a.bytes)originals.set(a.report,{bytes:a.bytes,session:session(),sha256:a.report.sha256});
    return a.report;
  }
  function page(receipt,raw={}){
    const a=receipt&&originals.get(receipt);
    need(a&&a.session===session(),'page needs the original usable mesh plan from this script');
    const {offset=0,length=2048}=rec(raw,['offset','length'],2,need,'OBJ page');
    need(int(offset,0,a.bytes.length)&&int(length,1,4096),'invalid OBJ page range');
    const b=a.bytes.subarray(offset,offset+length),next=offset+b.length;
    return {...meta(),state:'encoded',offset,next:next<a.bytes.length?next:null,total:a.bytes.length,sha256:a.sha256,base64:b.toString('base64')};
  }
  return {globals:{terrainMesh:{plan,page}}};
}
