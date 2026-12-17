// Author a volumetric virtual arch/reveal around explicit geometry.
// No fabricated-world dimensions, loads, media evidence, game or machine access.
import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';

const format='auteur.scenic-reveal/1',E=1e-8,R=Math.PI/180;
const tags=['virtual scenic portal','volumetric trim','arch opening','depth throat gauge','watertight OBJ','offline'];
const demo='const b={frame:{pos:[20,30,1],yawDeg:25},outline:{kind:"arch",centerU:0,bottomZ:0,springZ:1.8,halfWidthM:1.8,riseM:1.1,toleranceM:.004},layers:{frame:[[-.02,-.20],[.18,-.20],[.18,-.08],[-.02,-.08]],lip:[[-.16,.10],[.06,.10],[.06,.24],[-.16,.24]]},gauges:{pass:{rect:[-1.48,.25,1.48,1.55],depth:[-.22,.26],marginM:.025}}};';
export const api=[
  {name:'scenicReveal.plan',sig:'scenicReveal.plan({frame,outline,layers,gauges?,layerGapM?,maxMiterFactor?})',tags,
    returns:'{state,reason?,gauges?,mesh?,sha256?,visualConfirmed:null,runtime:"blocked"}',
    summary:'Offline. Sweep separate closed trim profiles around a convex modeled opening or a bounded-facet elliptical arch. Verify every depth of a perpendicular opening gauge, including a hidden inward lip. Export an editable watertight OBJ.',
    example:demo+'return scenicReveal.plan(b);'},
  {name:'scenicReveal.gauge',sig:'scenicReveal.gauge(original,name)',tags,
    returns:'{state,gauge,visualConfirmed:null,runtime:"blocked"}',
    summary:'Offline. Retrieve a named rectangular authored gauge proof, its recess-limiting profile point and margins, without presenting it as measured game clearance.',
    example:demo+'const p=scenicReveal.plan(b);return scenicReveal.gauge(p,"pass");'},
  {name:'scenicReveal.handoff',sig:'scenicReveal.handoff(original)',tags,
    returns:'auteur.scenic-reveal/1 volumetric authoring receipt',
    summary:'Offline. Return exact offset loops, authored throat checks, panel-local UV seams, and portable mesh digest. No renderer or permission to build.',
    example:demo+'return scenicReveal.handoff(scenicReveal.plan(b));'},
  {name:'scenicReveal.check',sig:'scenicReveal.check(brief,handoff)',tags,
    returns:'{state:"checked"|"blocked",reason?,sha256?,objSha256?,visualConfirmed:null}',
    summary:'Offline. Regenerate the exact layer separation, offset rings, gauges at every supplied depth and editable OBJ bytes. A newly hashed incorrect throat or mesh report does not transfer.',
    example:demo+'const p=scenicReveal.plan(b);return scenicReveal.check(b,scenicReveal.handoff(p));'},
];
const evidence={source:'supplied-model',runtime:'blocked',executed:false,visualConfirmed:null,worldClearance:null,physicalFabrication:null};
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x), own=(x,k)=>Object.hasOwn(x,k);
const finite=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b, int=(x,a,b)=>Number.isInteger(x)&&finite(x,a,b);
const id=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,28}$/i.test(x)&&!(x in Object.prototype)&&x!=='then'&&x!=='prototype';
const vec=(x,k,a,b)=>Array.isArray(x)&&x.length===k&&x.every(y=>finite(y,a,b));
const sub=(a,b)=>a.map((v,k)=>v-b[k]), sum=(a,b)=>a.map((v,k)=>v+b[k]),mul=(a,k)=>a.map(v=>v*k);
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0),mag=v=>Math.hypot(...v),dist=(a,b)=>mag(sub(a,b));
const cross=([x,y],[a,b])=>x*b-y*a;
const cross3=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const clamp=(v,a,b)=>Math.max(a,Math.min(v,b));
const area=p=>p.reduce((s,v,i)=>s+cross(v,p[(i+1)%p.length]),0)/2;
const stable=x=>Array.isArray(x)?x.map(stable):obj(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
const fingerprint=x=>createHash('sha256').update(JSON.stringify(stable(x))).digest('hex');
const digest=b=>createHash('sha256').update(b).digest('hex');
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const result=(state,x={})=>({...evidence,state,...x});
const clone=x=>JSON.parse(JSON.stringify(x));
function data(raw,need){
  let nodes=90000,chars=330000;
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
function pointSeg(p,a,b){
  const u=sub(b,a),d=dot(u,u);
  return dist(p,sum(a,mul(u,d?clamp(dot(sub(p,a),u)/d,0,1):0)));
}
function crossing(a,b,c,d){
  const u=sub(b,a),v=sub(d,c),w=sub(c,a),k=cross(u,v);
  if(k===0)return false;
  const x=cross(w,v)/k,y=cross(w,u)/k;
  return x>=-E&&x<=1+E&&y>=-E&&y<=1+E;
}
const edges=p=>p.map((a,i)=>[a,p[(i+1)%p.length]]);
function edgeGap(a,b,c,d){
  return crossing(a,b,c,d)?0:Math.min(pointSeg(a,c,d),pointSeg(b,c,d),pointSeg(c,a,b),pointSeg(d,a,b));
}
function inside(p,poly){
  let yes=false;
  for(const [a,b] of edges(poly)){
    if(pointSeg(p,a,b)<=E)return true;
    if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<a[0]+(p[1]-a[1])*(b[0]-a[0])/(b[1]-a[1]))yes=!yes;
  }
  return yes;
}
function sectionGap(a,b){
  if(inside(a[0],b)||inside(b[0],a))return 0;
  let gap=Infinity;
  for(const [x,y] of edges(a))for(const [u,v] of edges(b))gap=Math.min(gap,edgeGap(x,y,u,v));
  return gap;
}
function uvDistance(p){
  let n=0;
  const all=[0];
  for(let i=0;i<p.length;i++){n+=dist(p[i],p[(i+1)%p.length]);all.push(n);}
  return all.map(x=>x/n);
}
function world(f,[x,y,z]){
  const a=f.yawDeg*R;
  return [f.pos[0]+x*Math.cos(a)-y*Math.sin(a),f.pos[1]+x*Math.sin(a)+y*Math.cos(a),f.pos[2]+z];
}
function lip(profile,depth){
  const candidates=profile.filter(p=>p[1]>=depth[0]-E&&p[1]<=depth[1]+E);
  for(const [a,b] of edges(profile))for(const y of depth){
    if(y<Math.min(a[1],b[1])||y>Math.max(a[1],b[1])||Math.abs(a[1]-b[1])<E)continue;
    const t=(y-a[1])/(b[1]-a[1]);candidates.push([a[0]+t*(b[0]-a[0]),y]);
  }
  return candidates.reduce((r,p)=>r===null||p[0]<r[0]?p:r,null);
}
function clear(c){
  return c.gauges.map(([name,q])=>{
    const candidates=c.layers.flatMap(([label,profile])=>{
      const v=lip(profile,q.depth);return v?[{layer:label,offsetM:v[0],depthM:v[1]}]:[];
    }).sort((a,b)=>a.offsetM-b.offsetM);
    const throat=candidates[0]??null;
    const base={name,rect:q.rect,depth:q.depth,requiredMarginM:q.marginM??0,scopedLayers:candidates.map(x=>x.layer)};
    if(throat===null)return {...base,state:'noModeledLayerInSlice',passes:true,throat:null,marginM:null};
    const [a,b,x,y]=q.rect,points=[[a,b],[x,b],[x,y],[a,y]];
    let witness=null;
    for(const [i,e] of c.support.entries())for(const p of points){
      const offset=dot(e.n,p)-e.h, margin=throat.offsetM-offset;
      if(witness===null||margin<witness.marginM)
        witness={marginM:margin,outlineEdge:i,gaugeCorner:p,worldCorner:world(c.frame,[p[0],throat.depthM,p[1]])};
    }
    return {...base,state:witness.marginM>=(q.marginM??0)+E?'modeledClear':'throatTooNarrow',
      passes:witness.marginM>=(q.marginM??0)+E,throat,...witness};
  });
}
function mesh(c){
  let vertex=0,uvBase=0;
  const rows=['# Auteur offline authored scenic reveal; local [opening U, depth, Z] metres',
    '# Closed trim solids surrounding an aperture, not observed geometry.'],summaries={};
  const u=uvDistance(c.loop), n=c.loop.length;
  for(const [name,q] of c.layers){
    const p=[],uv=[],faces=[],m=q.length,v=uvDistance(q);
    const point=(i,j)=>(i%n)*m+(j%m),tex=(i,j)=>i*(m+1)+j;
    for(let i=0;i<n;i++)for(const [offset,depth] of q){
      const [x,z]=sum(c.loop[i],mul(c.delta[i],offset));p.push([x,depth,z]);
    }
    for(let i=0;i<=n;i++)for(let j=0;j<=m;j++)uv.push([u[i],v[j]]);
    for(let i=0;i<n;i++)for(let j=0;j<m;j++){
      const a=[point(i,j),tex(i,j)],b=[point(i+1,j),tex(i+1,j)],z=[point(i+1,j+1),tex(i+1,j+1)],d=[point(i,j+1),tex(i,j+1)];
      faces.push([a,b,z],[a,z,d]);
    }
    const o=p[0];let volume=0;
    for(const f of faces){
      const [a,b,d]=f.map(k=>sub(p[k[0]],o));volume+=dot(a,cross3(b,d))/6;
    }
    if(!Number.isFinite(volume)||Math.abs(volume)<1e-9)return {fail:'meshVolumeCollapsed',layer:name};
    if(volume<0)faces.forEach(f=>f.reverse());
    rows.push('o '+name,'g '+name,'s off',...p.map(q=>'v '+q.join(' ')),...uv.map(q=>'vt '+q.join(' ')),
      ...faces.map(q=>'f '+q.map(([a,b])=>(a+vertex+1)+'/'+(b+uvBase+1)).join(' ')));
    summaries[name]={vertices:p.length,uvVertices:uv.length,triangles:faces.length,modeledVolumeM3:Math.abs(volume),
      outerOffsetM:Math.max(...q.map(k=>k[0])),innerOffsetM:Math.min(...q.map(k=>k[0])),
      depth:[Math.min(...q.map(k=>k[1])),Math.max(...q.map(k=>k[1]))]};
    vertex+=p.length;uvBase+=uv.length;
  }
  return {bytes:Buffer.from(rows.join('\n')+'\n'),summary:{vertices:vertex,uvVertices:uvBase,
    triangles:Object.values(summaries).reduce((a,b)=>a+b.triangles,0),layers:summaries,
    uv:'nominal outline arclength U, closed profile arclength V, seams split in UV only'}};
}

export function install({GtaError}){
  const held=new WeakMap(),need=(x,msg)=>{if(!x)throw new GtaError('scenicReveal: '+msg);};
  const fields=(o,ks,label)=>need(obj(o)&&Object.keys(o).every(k=>ks.includes(k)),'unexpected '+label+' fields');
  function named(x,min,max,what){
    const l=obj(x)?Object.entries(x):[];
    need(obj(x)&&int(l.length,min,max)&&l.every(([k])=>id(k))&&new Set(l.map(([k])=>k.toLowerCase())).size===l.length,
      'need '+min+'–'+max+' distinct '+what+' names');
    return l;
  }
  function bind(raw){
    const b=data(raw,need),{frame,outline,layers,gauges={},layerGapM=.002,maxMiterFactor=6}=b;
    fields(b,['frame','outline','layers','gauges','layerGapM','maxMiterFactor'],'reveal');
    fields(frame,['pos','yawDeg'],'frame');
    need(vec(frame.pos,3,-99999,99999)&&finite(frame.yawDeg,-360,360)&&finite(layerGapM,.0001,.15)&&
      finite(maxMiterFactor,1.01,25),'invalid stage datum or bounded trim controls');
    need(obj(outline)&&['arch','polygon'].includes(outline.kind),'select authored arch or convex polygon');
    let loop=[],arc={kind:'exact-authored-polygon',facets:0,nominalCurveErrorM:0};
    if(outline.kind==='arch'){
      fields(outline,['kind','centerU','bottomZ','springZ','halfWidthM','riseM','toleranceM'],'arch');
      const {centerU:x,bottomZ:z,springZ:s,halfWidthM:w,riseM:h,toleranceM:t=.003}=outline;
      need(finite(x,-60,60)&&finite(z,-60,60)&&finite(s,-60,60)&&s-z>=.025&&
        finite(w,.06,30)&&finite(h,.03,30)&&finite(t,.0001,.08),'invalid elliptical arch or facet tolerance');
      const radius=Math.max(w,h),n=Math.max(6,Math.ceil(Math.PI/(2*Math.acos(1-t/radius))));
      if(n>116)return {stop:result('inconclusive',{reason:'archFacetBudget',requiredArcFacets:n})};
      loop=[[x-w,z],[x+w,z],[x+w,s]];
      for(let i=1;i<n;i++)loop.push([x+w*Math.cos(Math.PI*i/n),s+h*Math.sin(Math.PI*i/n)]);
      loop.push([x-w,s]);
      arc={kind:'inscribed-elliptical-arch',facets:n,nominalCurveErrorM:radius*(1-Math.cos(Math.PI/(2*n)))};
    }else{
      fields(outline,['kind','points'],'polygon');
      need(Array.isArray(outline.points)&&int(outline.points.length,3,36)&&outline.points.every(q=>vec(q,2,-100,100)),
        'convex polygon needs bounded opening-plane vertices');
      loop=outline.points;
    }
    if(area(loop)<0)loop=[...loop].reverse();
    const support=edges(loop).map(([a,b])=>{
      const [x,y]=sub(b,a),n=mul([y,-x],1/Math.hypot(x,y));return {n,h:dot(n,a),length:dist(a,b)};
    });
    const good=support.every((x,i)=>x.length>=.004&&cross(support[(i+support.length-1)%support.length].n,x.n)>1e-9&&
      loop.every(p=>dot(x.n,p)<=x.h+E));
    if(!good)return {stop:result('blocked',{reason:'outlineNotStrictConvex'})};
    const delta=support.map(({n},i)=>{
      const prev=support[(i+support.length-1)%support.length].n;
      return mul(sum(n,prev),1/(1+dot(n,prev)));
    });
    const actualMiter=Math.max(...delta.map(mag));
    if(actualMiter>maxMiterFactor+E)return {stop:result('blocked',{reason:'miterLimit',actualMiter,maxMiterFactor})};
    const layer=named(layers,1,6,'layer').map(([name,p])=>{
      need(Array.isArray(p)&&int(p.length,3,14)&&p.every(q=>vec(q,2,-4,6))&&Math.abs(area(p))>=1e-6,
        name+' needs a closed nondegenerate cross-section without a repeated final point');
      const a=edges(p);need(a.every(([a,b])=>dist(a,b)>=.001),name+' has duplicate or tiny section edges');
      for(const [i,[x,y]] of a.entries())for(let j=i+2;j<a.length;j++){
        if(i===0&&j===a.length-1)continue;
        need(edgeGap(x,y,...a[j])>E,name+' section is self-intersecting or touches itself');
      }
      need(a.every(([x,y],i)=>{const prev=a[(i+a.length-1)%a.length][0];
        return Math.abs(cross(sub(x,prev),sub(y,x)))>1e-10;}),name+' has a collinear or retraced section vertex');
      return [name,area(p)>0?p:[...p].reverse()];
    });
    const gaps=[];
    for(const [i,[a,x]] of layer.entries())for(const [b,y] of layer.slice(i+1)){
      const gap=sectionGap(x,y);
      if(gap<layerGapM+E)return {stop:result('blocked',{reason:'layersInterfere',layers:[a,b],sectionGapM:gap,requiredM:layerGapM})};
      gaps.push({layers:[a,b],gapM:gap});
    }
    const os=layer.flatMap(([,p])=>p.map(x=>x[0])),limits=[Math.min(...os),Math.max(...os)];
    for(const offset of limits){
      const ring=loop.map((p,i)=>sum(p,mul(delta[i],offset)));
      if(ring.some((p,i)=>dot(sub(ring[(i+1)%ring.length],p),sub(loop[(i+1)%loop.length],loop[i]))<=.001*support[i].length||
        support.some(e=>dot(e.n,p)>e.h+offset+E)))
        return {stop:result('blocked',{reason:'offsetLoopCollapsed',offset})};
    }
    const checks=named(gauges,0,14,'gauge');
    for(const [name,q] of checks){
      fields(q,['rect','depth','marginM'],name+' gauge');
      need(vec(q.rect,4,-140,140)&&q.rect[2]-q.rect[0]>=.01&&q.rect[3]-q.rect[1]>=.01&&
        vec(q.depth,2,-10,10)&&q.depth[1]-q.depth[0]>=.001&&(q.marginM===undefined||finite(q.marginM,0,3)),'invalid '+name+' gauge bounds');
    }
    return {frame,loop,support,delta,actualMiter,arc,layers:layer,gaps,limits,gauges:checks,inputSha256:fingerprint(b)};
  }
  function plan(brief){
    const c=bind(brief);if(c.stop)return c.stop;
    const gauges=clear(c),failed=gauges.find(q=>!q.passes);
    if(failed)return result('blocked',{reason:'depthGaugeBlocked',first:failed,gauges});
    const v=mesh(c);
    if(v.fail)return result('inconclusive',{reason:v.fail,layer:v.layer});
    const payload={format,evidence,inputSha256:c.inputSha256,frame:c.frame,frameConvention:'OBJ local X=open U, Y=depth, Z=up',
      outline:c.loop,arc:c.arc,offsetRangeM:c.limits,miterFactor:c.actualMiter,layerProfiles:Object.fromEntries(c.layers),
      sectionGaps:c.gaps,gauges,mesh:v.summary,objSha256:digest(v.bytes),
      limitations:'Virtual closed trim geometry and perpendicular gauges of the faceted opening only. No site, materials, loads, camera or world assessed.'};
    const h={...payload,sha256:fingerprint(payload)},out=result('planned',{gauges,arc:c.arc,miterFactor:c.actualMiter,
      mesh:v.summary,sha256:h.sha256,objSha256:h.objSha256});
    held.set(out,{receipt:h,bytes:v.bytes});return out;
  }
  function get(p){const v=held.get(p);need(!!v,'use the original scenicReveal.plan');return v;}
  function handoff(p){return clone(get(p).receipt);}
  function bytes(p){return Buffer.from(get(p).bytes);}
  function gauge(p,name){
    const h=get(p).receipt;
    need(id(name),'name a supplied exact gauge');
    const v=h.gauges.find(x=>x.name===name);
    need(!!v,'unknown authored gauge');
    return result('modeled',{gauge:clone(v)});
  }
  function check(brief,raw){
    const h=data(raw,need);need(obj(h)&&h.format===format&&hash(h.sha256),'exact scenic reveal receipt required');
    const {sha256,...payload}=h;if(fingerprint(payload)!==sha256)return result('blocked',{reason:'receiptChanged'});
    const p=plan(brief);if(p.state!=='planned')return p;
    const v=get(p).receipt;
    if(v.sha256!==sha256)return result('blocked',{reason:'revealDoesNotReplay'});
    return result('checked',{sha256,objSha256:v.objSha256,triangles:v.mesh.triangles});
  }
  return {globals:{scenicReveal:{plan,gauge,handoff,check}},bytes};
}
