// Author an editable curved virtual scenery skin. These analytic shapes
// do not model cloth mechanics, load-bearing structures, or game geometry.
import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';

const format='auteur.scenic-canopy/1';
const tags=['virtual scenic canopy','curved stage skin','analytic headroom','cut apertures','editable panel OBJ','offline'];
const demo='const b={frame:{pos:[20,30,1],yawDeg:25},y:[0,4],knots:[{x:0,frontZ:3.1,backZ:3.3,sagM:.7},{x:8,frontZ:3.5,backZ:3.2,sagM:.9}],panels:{west:[0,4],east:[4,8]},openings:{skylight:[3,1,5,3]},regions:{pass:{rect:[.5,.4,2.4,3.8],kind:"clearance",minZ:2.1},hole:{rect:[3.2,1.2,4.8,2.8],kind:"open"}}};';
export const api=[
  {name:'scenicCanopy.plan',sig:'scenicCanopy.plan({frame,y,knots,panels,openings?,regions?,fit?,meshToleranceM?,maxCells?})',tags,
    returns:'{state,reason?,scale?,regions?,mesh?,sha256?,visualConfirmed:null,runtime:"blocked"}',
    summary:'Offline. Create curved virtual stage panels between two authored rails. Cut real apertures, analytically certify covered/open regions and headroom including interior sag, and tessellate to an explicit geometric error. No game calls or cloth physics.',
    example:demo+'return scenicCanopy.plan(b);'},
  {name:'scenicCanopy.sample',sig:'scenicCanopy.sample(original,[x,y])',tags,
    returns:'{state,local?,world?,panel?,boundary?,visualConfirmed:null}',
    summary:'Offline. Inspect an analytic authored canopy point in local coordinates and exact world datum, or report enumerated aperture interior.',
    example:demo+'const p=scenicCanopy.plan(b);return scenicCanopy.sample(p,[2,2]);'},
  {name:'scenicCanopy.handoff',sig:'scenicCanopy.handoff(original)',tags,
    returns:'auteur.scenic-canopy/1 portable authoring receipt',
    summary:'Offline. Transfer exact analytic clearance witnesses, panel/seam/aperture geometry and editable OBJ file digest without implying world or rendered evidence.',
    example:demo+'return scenicCanopy.handoff(scenicCanopy.plan(b));'},
  {name:'scenicCanopy.check',sig:'scenicCanopy.check(brief,handoff)',tags,
    returns:'{state:"checked"|"blocked",reason?,sha256?,objSha256?,visualConfirmed:null}',
    summary:'Offline. Recompute the analytic surface, clipped checks and actual editable mesh artifact; altered receipts and impossible authored clearance are rejected.',
    example:demo+'const p=scenicCanopy.plan(b);return scenicCanopy.check(b,scenicCanopy.handoff(p));'},
];
const E=1e-8,R=Math.PI/180;
const evidence={source:'supplied-model',runtime:'blocked',executed:false,visualConfirmed:null,worldClearance:null,physicalFabric:null};
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x), own=(x,k)=>Object.hasOwn(x,k);
const finite=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b, int=(x,a,b)=>Number.isInteger(x)&&finite(x,a,b);
const id=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,28}$/i.test(x)&&!(x in Object.prototype)&&x!=='then'&&x!=='prototype';
const vec=(x,k,a,b)=>Array.isArray(x)&&x.length===k&&x.every(y=>finite(y,a,b));
const stable=x=>Array.isArray(x)?x.map(stable):obj(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
const fingerprint=x=>createHash('sha256').update(JSON.stringify(stable(x))).digest('hex');
const digest=b=>createHash('sha256').update(b).digest('hex');
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const result=(state,x={})=>({...evidence,state,...x});
const clone=x=>JSON.parse(JSON.stringify(x));
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
const mid=(a,b)=>a+(b-a)/2;
const mix=(a,b,t)=>a+(b-a)*t;
const inside=(r,x,y)=>x>r[0]&&y>r[1]&&x<r[2]&&y<r[3];
const cover=(r,x,y)=>x>=r[0]&&y>=r[1]&&x<=r[2]&&y<=r[3];
const area=r=>(r[2]-r[0])*(r[3]-r[1]);
const order=rows=>[...new Set(rows)].sort((a,b)=>a-b);
function copy(raw,need){
  let nodes=45000,chars=210000;
  function one(x,depth){
    need(--nodes>=0&&depth<=20,'bounded acyclic input required');
    if(x===null||typeof x==='boolean'||Number.isFinite(x))return x;
    if(typeof x==='string'){need(x.length<=180&&(chars-=x.length)>=0,'text budget exceeded');return x;}
    need(typeof x==='object'&&!isProxy(x),'expected only inert JSON');
    const arr=Array.isArray(x),proto=Object.getPrototypeOf(x),keys=Reflect.ownKeys(x);
    need(arr||proto===null||(!isProxy(proto)&&Object.getPrototypeOf(proto)===null),'expected a plain record');
    if(arr)need(keys.pop()==='length'&&keys.length===x.length&&x.length<=128,'bounded dense array required');
    const out=arr?[]:Object.create(null);
    for(const [i,k] of keys.entries()){
      const q=Object.getOwnPropertyDescriptor(x,k);
      need(typeof k==='string'&&k.length<=64&&(chars-=k.length)>=0&&(!arr||k===String(i))&&
        q.enumerable&&own(q,'value'),'expected own data, not getters');
      out[k]=one(q.value,depth+1);
    }
    return out;
  }
  return stable(one(raw,0));
}
function columns(c,x){
  const n=c.knots.findIndex(k=>x<=k.x),i=Math.max(1,n<0?c.knots.length-1:n);
  const a=c.knots[i-1],b=c.knots[i],t=clamp((x-a.x)/(b.x-a.x),0,1);
  return [mix(a.frontZ,b.frontZ,t),mix(a.backZ,b.backZ,t),mix(a.sagM,b.sagM,t)];
}
const tOf=(c,y)=>(y-c.y[0])/(c.y[1]-c.y[0]);
const height=([a,b,s],t,k)=>mix(a,b,t)-4*s*k*t*(1-t);
function z(c,x,y,k){return height(columns(c,x),tOf(c,y),k);}
function world(c,[x,y,z]){
  const {pos,yawDeg}=c.frame,a=yawDeg*R;
  return [pos[0]+x*Math.cos(a)-y*Math.sin(a),pos[1]+x*Math.sin(a)+y*Math.cos(a),pos[2]+z];
}
// At fixed t, the height is affine in x inside a knot interval,
// so an x endpoint attains every cell minimum. On that rail section
// the y profile is quadratic with a possible exact interior stationary point.
function minCell(c,rect,k){
  const [x0,y0,x1,y1]=rect,t0=tOf(c,y0),t1=tOf(c,y1);
  let low=null;
  for(const x of [x0,x1]){
    const [a,b,s]=columns(c,x),K=s*k, stationary=K>0?(4*K-(b-a))/(8*K):null;
    const ends=[t0,t1, ...(stationary!==null&&stationary>t0&&stationary<t1?[stationary]:[])];
    for(const t of ends){
      const zz=height([a,b,s],t,k), reason=t===stationary?'interior-sag':'cell-boundary';
      if(low===null||zz<low.z)low={x,y:mix(c.y[0],c.y[1],t),z:zz,reason};
    }
  }
  return low;
}
function cells(c,xs,ys,fn){
  for(let i=1;i<xs.length;i++)for(let j=1;j<ys.length;j++){
    const r=[xs[i-1],ys[j-1],xs[i],ys[j]],x=mid(r[0],r[2]),y=mid(r[1],r[3]);
    const opening=c.openings.find(([,q])=>inside(q,x,y))?.[0]??null;
    const panel=c.panels.find(([,q])=>x>=q[0]&&x<=q[1])?.[0];
    fn(r,x,y,panel,opening);
  }
}
function inspect(c,k){
  const rows=c.requirements.map(([name,q])=>({name,kind:q.kind,rect:q.rect,
    requestedMinZ:q.minZ??null,coveredM2:0,openM2:0,lowest:null,passes:false,reason:null}));
  for(const cell of c.audit){
    const measured=!cell.opening&&cell.scopes.length?minCell(c,cell.r,k):null;
    for(const j of cell.scopes){
      const row=rows[j];
      if(cell.opening){row.openM2+=cell.size;continue;}
      row.coveredM2+=cell.size;
      if(row.lowest===null||measured.z<row.lowest.z)row.lowest={...measured,panel:cell.panel};
    }
  }
  for(const row of rows){
    if(row.kind==='cover'&&row.openM2>0)row.reason='coverageHasAperture';
    else if(row.kind==='open'&&row.coveredM2>0)row.reason='apertureHasSurface';
    else if(row.kind==='clearance'&&row.lowest!==null&&row.lowest.z<row.requestedMinZ+E)
      row.reason='interiorClearanceBelowTarget';
    row.passes=row.reason===null;
    if(row.lowest)row.lowest.world=world(c,[row.lowest.x,row.lowest.y,row.lowest.z]);
  }
  return rows;
}
function geometry(c,k){
  let xs=[...c.xs],ys=[...c.ys],worst=Infinity;
  // Within a cell the bilinear interpolation error is at most
  // max(sag)*dyNormalized². Replacing the bilinear patch with two
  // linear triangles adds at most a quarter of its corner cross term.
  for(let iter=0;iter<12;iter++){
    if((xs.length-1)*(ys.length-1)>c.maxCells)return {fail:'meshCellBudget',cells:(xs.length-1)*(ys.length-1)};
    const nx=new Set(),ny=new Set();
    worst=0;
    cells(c,xs,ys,(r,_x,_y,_p,o)=>{
      if(o)return;
      const [x0,y0,x1,y1]=r;
      const e0=columns(c,x0)[2],e1=columns(c,x1)[2],t=tOf(c,y1)-tOf(c,y0);
      const parabolic=Math.max(e0,e1)*k*t*t,
        mixed=Math.abs(z(c,x0,y0,k)-z(c,x0,y1,k)-z(c,x1,y0,k)+z(c,x1,y1,k))/4;
      const bound=parabolic+mixed;worst=Math.max(worst,bound);
      if(bound+2e-9>c.tolerance){
        if(mixed>parabolic)nx.add(mid(x0,x1));
        else ny.add(mid(y0,y1));
      }
    });
    if(!nx.size&&!ny.size)break;
    xs=order([...xs,...nx]);ys=order([...ys,...ny]);
  }
  if(worst+2e-9>c.tolerance||!Number.isFinite(worst))return {fail:'meshToleranceUnproven',boundM:worst};
  if([xs,ys].some(a=>a.some((x,i)=>i>0&&Math.fround(x)===Math.fround(a[i-1]))))return {fail:'meshCoordinatePrecision'};
  const v=[],uv=[],faces={},vertex=new Map(),texture=new Map(),panelCounts={},meshRows=c.requirements.map(()=>null);
  const fixed=x=>Object.is(x,-0)?0:x;
  const key=(x,y)=>x+':'+y;
  const point=(x,y)=>{
    const k0=key(x,y);if(vertex.has(k0))return vertex.get(k0);
    const j=v.length+1;v.push([fixed(x),fixed(y),fixed(z(c,x,y,k))]);vertex.set(k0,j);return j;
  };
  const uvPoint=(name,x,y)=>{
    const p0=name+':'+key(x,y);if(texture.has(p0))return texture.get(p0);
    const [l,h]=c.panelMap[name],j=uv.length+1;
    uv.push([fixed((x-l)/(h-l)),fixed(tOf(c,y))]);texture.set(p0,j);return j;
  };
  for(const [name] of c.panels){faces[name]=[];panelCounts[name]={triangles:0,projectedM2:0};}
  let triangleCount=0,coveredM2=0;
  cells(c,xs,ys,(r,x,y,p,o)=>{
    if(o)return;
    const [x0,y0,x1,y1]=r, corners=[[x0,y0],[x1,y0],[x1,y1],[x0,y1]],ids=corners.map(([x,y])=>point(x,y)),
      vt=corners.map(([x,y])=>uvPoint(p,x,y)),meshMin=Math.min(...ids.map(i=>v[i-1][2]));
    for(const ix of [[0,1,2],[0,2,3]])faces[p].push(ix.map(i=>ids[i]+'/'+vt[i]).join(' '));
    for(const [i,[_n,q]] of c.requirements.entries())if(inside(q.rect,x,y))meshRows[i]=Math.min(meshRows[i]??Infinity,meshMin);
    const a=area(r);coveredM2+=a;triangleCount+=2;panelCounts[p].triangles+=2;panelCounts[p].projectedM2+=a;
  });
  const lines=['# Auteur offline authored canopy; local right-handed XYZ metres',
    '# Actual triangular skin, not cloth physics or observed world clearance.',
    ...v.map(p=>'v '+p.join(' ')),...uv.map(p=>'vt '+p.join(' '))];
  for(const [p,data] of Object.entries(faces))if(data.length)lines.push('o '+p,'g '+p,'s 1',...data.map(f=>'f '+f));
  return {bytes:Buffer.from(lines.join('\n')+'\n'),meshRows,mesh:{vertices:v.length,uvVertices:uv.length,triangles:triangleCount,
    gridCells:(xs.length-1)*(ys.length-1),coveredM2,exactAnalyticToTriangleBoundM:worst+2e-9,panels:panelCounts,
    uv:'panel-local U, rail-to-rail normalized V, shared XYZ vertices on seams'}};
}

export function install({GtaError}){
  const held=new WeakMap(),need=(x,msg)=>{if(!x)throw new GtaError('scenicCanopy: '+msg);};
  const fields=(o,ks,label)=>need(obj(o)&&Object.keys(o).every(k=>ks.includes(k)),'unexpected '+label+' fields');
  function named(x,min,max,what){
    const l=obj(x)?Object.entries(x):[];
    need(obj(x)&&int(l.length,min,max)&&l.every(([k])=>id(k))&&new Set(l.map(([k])=>k.toLowerCase())).size===l.length,
      'need '+min+'–'+max+' distinct '+what+' names');
    return l;
  }
  function bind(raw){
    const b=copy(raw,need);
    fields(b,['frame','y','knots','panels','openings','regions','fit','meshToleranceM','maxCells'],'canopy');
    const {frame,y,knots,panels,openings={},regions={},fit,meshToleranceM:tolerance=.006,maxCells=4800}=b;
    fields(frame,['pos','yawDeg'],'frame');
    need(vec(frame.pos,3,-99999,99999)&&finite(frame.yawDeg,-360,360)&&vec(y,2,-200,200)&&y[1]-y[0]>=.1&&
      Array.isArray(knots)&&int(knots.length,2,14)&&finite(tolerance,.0001,.08)&&int(maxCells,64,10000),'invalid rails, stage datum, tolerance or cell budget');
    for(const [i,k] of knots.entries()){
      fields(k,['x','frontZ','backZ','sagM'],'rail knot');
      need(finite(k.x,-200,200)&&finite(k.frontZ,-100,100)&&finite(k.backZ,-100,100)&&finite(k.sagM,0,20)&&
        (!i||k.x-knots[i-1].x>=.025),'ordered authored rail knots require both rail elevations and nonnegative sag');
    }
    const x=[knots[0].x,knots.at(-1).x], rect=[x[0],y[0],x[1],y[1]], cuts=named(openings,0,8,'opening'),
      patches=named(panels,1,8,'panel'), checks=named(regions,0,12,'region');
    need(patches.every(([,q])=>vec(q,2,x[0],x[1])&&q[1]-q[0]>=.02),'panel spans must fit between outer rails');
    patches.sort((a,b)=>a[1][0]-b[1][0]);
    need(patches[0][1][0]===x[0]&&patches.at(-1)[1][1]===x[1]&&patches.every(([,p],i)=>!i||patches[i-1][1][1]===p[0]),
      'panels must exactly tile x with no overlaps or unassigned strips');
    const valid=q=>vec(q,4,-200,200)&&q[2]-q[0]>=.004&&q[3]-q[1]>=.004&&cover(rect,q[0],q[1])&&cover(rect,q[2],q[3]);
    for(const [i,[name,r]] of cuts.entries()){
      need(valid(r)&&[r[0]-x[0],r[1]-y[0],x[1]-r[2],y[1]-r[3]].every(v=>v>=.004),'opening '+name+' must stay strictly inside the sheet');
      need(!cuts.slice(0,i).some(([,q])=>Math.max(r[0]-q[2],q[0]-r[2],r[1]-q[3],q[1]-r[3])<.004),
        'openings must be separated; do not infer a joined aperture');
    }
    for(const [name,q] of checks){
      fields(q,['rect','kind','minZ'],name+' region');
      need(valid(q.rect)&&['cover','open','clearance'].includes(q.kind)&&
        (q.kind==='clearance'?finite(q.minZ,-110,110):q.minZ===undefined),'invalid '+name+' region');
    }
    if(fit!==undefined){
      fields(fit,['minScale'],'fit');
      need(finite(fit.minScale,0,1),'fit requires an explicit minimum fraction of authored sag');
    }
    const rects=[...cuts.map(q=>q[1]),...checks.map(q=>q[1].rect)],
      xs=order([...knots.map(q=>q.x),...patches.flatMap(([,q])=>q),...rects.flatMap(q=>[q[0],q[2]])]),
      ys=order([...y,...rects.flatMap(q=>[q[1],q[3]])]);
    // Bound close-but-not-equal geometry, including decimals that would
    // become aliased in the transferable OBJ precision.
    need(xs.every((v,i)=>!i||v-xs[i-1]>=1e-6)&&ys.every((v,i)=>!i||v-ys[i-1]>=1e-6),'distinct partition boundaries too close to encode');
    const c={frame,y,x,rect,knots,panels:patches,panelMap:panels,openings:cuts,requirements:checks,xs,ys,tolerance,maxCells,
      fit,inputSha256:fingerprint(b),audit:[]};
    cells(c,xs,ys,(r,x,y,panel,opening)=>c.audit.push({r,size:area(r),panel,opening,
      scopes:checks.flatMap(([,q],i)=>inside(q.rect,x,y)?[i]:[])}));
    return c;
  }
  function plan(raw){
    const c=bind(raw);
    let scale=1,rows=inspect(c,1),fit={mode:'exact-authored-sag',scale:1};
    const has=(q)=>q.some(r=>!r.passes);
    if(has(rows)){
      if(rows.some(r=>r.reason==='coverageHasAperture'||r.reason==='apertureHasSurface'))
        return result('blocked',{reason:'projectedCoverageConflict',regions:rows});
      if(!c.fit)return result('blocked',{reason:'analyticClearanceFailed',regions:rows});
      let lo=c.fit.minScale,hi=1;
      const low=inspect(c,lo);
      if(has(low))return result('blocked',{reason:'clearanceFailsAtAuthorizedSagFloor',minScale:lo,regions:low});
      for(let i=0;i<42;i++){
        const a=mid(lo,hi);if(has(inspect(c,a)))hi=a;else lo=a;
      }
      scale=lo;fit={mode:'bounded-uniform-sag-fit',scale,authorizedMinScale:c.fit.minScale,rejectedAbove:hi,exactAuthoredPass:false};
      rows=inspect(c,scale);
    }
    const d=geometry(c,scale);
    if(d.fail)return result('inconclusive',{reason:d.fail,regions:rows,detail:d});
    const meshCheck=rows.map((r,i)=>{
      const proxyMinZ=d.meshRows[i];
      return {...r,proxyMinZ,proxyClearancePassed:r.kind==='clearance'?proxyMinZ===null||proxyMinZ>=r.requestedMinZ:null};
    });
    if(meshCheck.some(q=>q.proxyClearancePassed===false))return result('inconclusive',{reason:'meshClearanceNotReproduced',regions:meshCheck});
    const payload={format,evidence,inputSha256:c.inputSha256,frame:c.frame,frameConvention:'OBJ XYZ local metres; yaw rotates XY into world',
      rails:{y:c.y,knots:c.knots},panels:Object.fromEntries(c.panels),openings:Object.fromEntries(c.openings),
      fit,regions:meshCheck,mesh:d.mesh,objSha256:digest(d.bytes),
      limitations:'Virtual quadratic skin of supplied rails. Cut edges have zero projected area. No loads, cloth mechanics, photos or world geometry assessed.'};
    const v={...payload,sha256:fingerprint(payload)},out=result('planned',{scale,fit,regions:meshCheck,mesh:d.mesh,sha256:v.sha256,objSha256:v.objSha256});
    held.set(out,{c,scale,receipt:v,bytes:d.bytes});
    return out;
  }
  function get(p){const v=held.get(p);need(!!v,'use the original scenicCanopy.plan');return v;}
  function handoff(p){return clone(get(p).receipt);}
  function bytes(p){return Buffer.from(get(p).bytes);}
  function sample(p,at){
    const {c,scale}=get(p),a=copy(at,need);
    need(vec(a,2,-200,200)&&cover(c.rect,...a),'sample is outside authored rail rectangle');
    const [x,y]=a, opening=c.openings.find(([,r])=>inside(r,x,y));
    if(opening)return result('open',{opening:opening[0],at:a});
    const loc=[x,y,z(c,x,y,scale)],onCut=c.openings.some(([,r])=>cover(r,x,y)),panels=c.panels.filter(([,r])=>x>=r[0]&&x<=r[1]).map(q=>q[0]);
    return result('modeled',{local:loc,world:world(c,loc),panel:panels[0],panels,boundary:onCut||panels.length>1||x===c.x[0]||x===c.x[1]||y===c.y[0]||y===c.y[1]});
  }
  function check(brief,raw){
    const h=copy(raw,need);
    need(obj(h)&&h.format===format&&hash(h.sha256),'exact canopy receipt required');
    const {sha256,...payload}=h;
    if(fingerprint(payload)!==sha256)return result('blocked',{reason:'receiptChanged'});
    const fresh=plan(brief);
    if(fresh.state!=='planned')return fresh;
    const v=get(fresh).receipt;
    if(v.sha256!==sha256)return result('blocked',{reason:'canopyDoesNotReplay'});
    return result('checked',{sha256,objSha256:v.objSha256,triangles:v.mesh.triangles});
  }
  return {globals:{scenicCanopy:{plan,sample,handoff,check}},bytes};
}
