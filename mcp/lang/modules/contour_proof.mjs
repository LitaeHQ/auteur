// Geometric tracing of a supplied 2D numeric coverage matte. Each shape
// retains signed ring topology; unchecked edit candidates never issue SVG.
import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';
import {readCoveragePng,writeCoveragePng} from './matte_ledger.mjs';

const tags=['matte vectorization','editable SVG','contours','holes','thin bridges','held-out raster','offline'];
export const api=[
  {name:'contourProof.schema',sig:'contourProof.schema()',returns:'{format,brief,workflow,limits}',tags,
    summary:'Offline. Read the actual untinted coverage PNG to bounded editable SVG contour and independently witnessed raster contract.',
    example:'return contourProof.schema()'},
  {name:'contourProof.plan',sig:'contourProof.plan(brief)',returns:'{state,topology,choice,attempts,failed,executed:false}',tags,
    summary:'Offline. Trace pixel-edge rings, accept only authored simplification preserving native topology/protections, then verify held-out coverage at separate supplied sizes.',
    example:'return contourProof.plan(contourBrief)'},
  {name:'contourProof.inspect',sig:'contourProof.inspect(original,reference)',returns:'{state,topology,coverage,marks,executed:false}',tags,
    summary:'Offline. Inspect measured contour replay, the first withheld failure and exact reference/preview identities.',
    example:'const c=contourProof.plan(contourBrief); return contourProof.inspect(c,contourBrief.heldout[0].id)'},
  {name:'contourProof.render',sig:'contourProof.render(original,reference)',returns:'{state,image,sha256,diagnosticOnly,executed:false}',tags,
    summary:'Offline. Attach exact untinted grayscale proof raster derived from the chosen vector candidate. Failed sequences remain diagnostics only.',
    example:'const c=contourProof.plan(contourBrief); return contourProof.render(c,contourBrief.heldout[0].id)'},
  {name:'contourProof.svgPage',sig:'contourProof.svgPage(original,{offset?,length?}={})',returns:'{state,next,total,sha256,base64,executed:false}',tags,
    summary:'Offline. Transfer exact independently witnessed editable SVG bytes; refused if native or held-out constraints failed.',
    example:'const c=contourProof.plan(contourBrief); return contourProof.svgPage(c,{offset:0,length:1200})'},
  {name:'contourProof.handoff',sig:'contourProof.handoff(original)',returns:'{state,artifact?,reason?,executed:false}',tags,
    summary:'Offline. Seal original mask evidence, signed ring tree, actual editable SVG identity and all held-out raster comparisons.',
    example:'const c=contourProof.plan(contourBrief); return contourProof.handoff(c)'},
  {name:'contourProof.wirePage',sig:'contourProof.wirePage(original,{offset?,length?}={})',returns:'{state,next,total,sha256,base64,executed:false}',tags,
    summary:'Offline. Transfer exact proof JSON including editor path coordinates, references and expected SVG identity.',
    example:'const c=contourProof.plan(contourBrief); return contourProof.wirePage(c,{offset:0,length:1200})'},
  {name:'contourProof.check',sig:'contourProof.check(brief,artifact)',returns:'{state,sha256?,reason?,executed:false}',tags,
    summary:'Offline. Re-decode original source and independent references, rebuild ring topology and all PNG/SVG bytes, then replay proof.',
    example:'const c=contourProof.plan(contourBrief);const h=contourProof.handoff(c);return h.artifact?contourProof.check(contourBrief,h.artifact):h'}
];
const format='auteur.contour-proof/1',proof='auteur.contour-proof-handoff/1';
const limits='Authored same-aperture untinted grayscale coverage and a fixed threshold only. No subject discovery, alpha/depth reconstruction, semantic shape or font identity, arbitrary transforms, continuous optical accuracy, engine/real-time install or human artwork approval.';
const method='Native binary pixel-edge rings, even-odd rule, simple closed paths only; output coverage uses fixed 4×4 pixel-center sampling in native viewBox coordinates and rounds coverage once to a grayscale8 mask.';
const meta=()=>({source:'supplied-untinted-coverage-and-independent-scaled-references',identityInferred:false,
  liveConfirmed:null,mediaVerified:null,otherRenderersCertified:null,humanReview:null,visualConfirmed:null,promoted:false,executed:false});
const num=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const int=(n,a,b)=>Number.isSafeInteger(n)&&n>=a&&n<=b;
const own=(o,k)=>Object.hasOwn(o,k);
const sha=b=>createHash('sha256').update(b).digest('hex');
const ident=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,20}$/.test(x)&&!(x in Object.prototype)&&x!=='prototype'&&x!=='then'&&x!=='native';
const stable=o=>Array.isArray(o)?o.map(stable):o!==null&&typeof o==='object'?Object.fromEntries(Object.keys(o).sort().map(k=>[k,stable(o[k])])):o;
const canonical=o=>JSON.stringify(stable(o));
const digest=o=>sha(canonical(o));
const uniq=a=>new Set(a).size===a.length;
const r5=v=>Number(v.toFixed(5));
const point=(p,w,h)=>Array.isArray(p)&&p.length===2&&int(p[0],0,w-1)&&int(p[1],0,h-1);
const rect=(a,w,h)=>Array.isArray(a)&&a.length===4&&a.every((v,i)=>int(v,0,i%2?h:w))&&a[0]<a[2]&&a[1]<a[3];
const truth=(a,threshold)=>Uint8Array.from(a,x=>x>=threshold?1:0);

function data(x,need){
  let nodes=26000,chars=14*1024*1024;
  function one(q,d){
    need(--nodes>=0&&d<=17,'JSON budget exceeded');
    if(q===null||typeof q==='boolean'||Number.isFinite(q))return q;
    if(typeof q==='string'){chars-=q.length;need(chars>=0,'encoded input budget exceeded');return q;}
    need(typeof q==='object'&&q!==null&&!isProxy(q),'use plain own JSON data');
    const arr=Array.isArray(q),keys=Reflect.ownKeys(q),p=Object.getPrototypeOf(q);
    need(arr||p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null,'unexpected record prototype');
    if(arr)need(keys.pop()==='length'&&keys.length===q.length&&keys.length<=1000,'use bounded dense arrays');
    else need(keys.length<=120,'too many fields');
    const o=arr?[]:Object.create(null);
    for(const [i,k] of keys.entries()){
      const z=Object.getOwnPropertyDescriptor(q,k);
      need(typeof k==='string'&&k.length<=100&&(!arr||k===String(i))&&z.enumerable&&own(z,'value'),'unexpected key, hole or accessor');
      o[k]=one(z.value,d+1);
    }
    return o;
  }
  return one(x,0);
}
function fields(x,keys,req,need,name){
  need(x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).every(k=>keys.includes(k))&&req.every(k=>own(x,k)),
    'use '+name+' fields '+keys.join(', '));
  return x;
}
function parse(raw,images,need){
  const q=fields(data(raw,need),['format','title','source','threshold','candidates','protected','heldout','limits'],
    ['format','title','source','threshold','candidates','protected','heldout'],need,'contour brief');
  need(q.format===format&&typeof q.title==='string'&&/^[A-Za-z0-9][A-Za-z0-9 _.()-]{0,56}$/.test(q.title),'need exact contour format and a short ASCII title');
  const src=fields(q.source,['size','image'],['size','image'],need,'native coverage source');
  need(Array.isArray(src.size)&&src.size.length===2&&int(src.size[0],16,640)&&int(src.size[1],16,480)&&int(q.threshold,32,224),
    'use a native source 16–640 × 16–480 and fixed threshold 32–224');
  const [w,h]=src.size,originalMask=readCoveragePng(src.image,w,h,images,need),mask=truth(originalMask.bytes,q.threshold);
  need(Array.isArray(q.candidates)&&q.candidates.length>=1&&q.candidates.length<=6&&q.candidates.every(x=>num(x,0,3))&&uniq(q.candidates),
    'give 1–6 distinct authorized simplification tolerances in priority order (0–3 native pixels)');
  const limits0={nativeXorPermille:8,holdoutXorPermille:30,holdoutEdgeMeanMax8:32,
    ...fields(q.limits??{},['nativeXorPermille','holdoutXorPermille','holdoutEdgeMeanMax8'],[],need,'authored tolerances')};
  need(int(limits0.nativeXorPermille,0,60)&&int(limits0.holdoutXorPermille,0,80)&&int(limits0.holdoutEdgeMeanMax8,0,80),'prove bounded exact comparison tolerances');
  need(Array.isArray(q.protected)&&q.protected.length>=2&&q.protected.length<=12,'define native foreground and background protection');
  const guards=q.protected.map(a=>{
    const f=fields(a,['id','rect','kind'],['id','rect','kind'],need,'native protected region');
    need(ident(f.id)&&rect(f.rect,w,h)&&['foreground','background'].includes(f.kind),'protect a named half-open native rectangle of declared class');
    return f;
  });
  need(uniq(guards.map(x=>x.id))&&guards.some(x=>x.kind==='foreground')&&guards.some(x=>x.kind==='background'),'protect nonduplicate foreground and background regions');
  need(Array.isArray(q.heldout)&&q.heldout.length>=2&&q.heldout.length<=5,'provide 2–5 actual independent held-out raster scales');
  const held=[],seen=[src.size.join('/'),originalMask.decodedSha256];
  let total=0;
  for(const a of q.heldout){
    const t=fields(a,['id','size','image','marks'],['id','size','image','marks'],need,'held-out native reference');
    need(ident(t.id)&&Array.isArray(t.size)&&t.size.length===2&&int(t.size[0],8,640)&&int(t.size[1],8,480)&&t.size[0]*h===t.size[1]*w,
      'choose independent reference size with exact same facing, aspect and full source aperture; no crop or translation');
    const [W,H]=t.size,scale=t.size.join('/');
    need(!seen.includes(scale),'held-out references must use distinct sizes different from native');
    seen.push(scale);total+=W*H;need(total<=600_000,'held-out decoded pixel budget exceeded');
    const p=readCoveragePng(t.image,W,H,images,need);need(!seen.includes(p.decodedSha256),'a duplicate decoded reference is not independent size evidence');
    seen.push(p.decodedSha256);
    need(Array.isArray(t.marks)&&t.marks.length>=2&&t.marks.length<=12,'declare 2–12 independent reference coverage marks per scale');
    const marks=t.marks.map(m=>{
      fields(m,['id','at','range'],['id','at','range'],need,'independent coverage mark');
      need(ident(m.id)&&point(m.at,W,H)&&Array.isArray(m.range)&&m.range.length===2&&int(m.range[0],0,255)&&int(m.range[1],m.range[0],255),
        'give independent reference mark at [x,y] with exact allowed 0–255 coverage interval');
      return m;
    });
    need(uniq(marks.map(m=>m.id))&&uniq(marks.map(m=>m.at.join('/')))&&marks.some(m=>m.range[0]>=q.threshold)&&marks.some(m=>m.range[1]<q.threshold),
      'held-out marks need distinct positions and at least one decisively foreground and one decisively background');
    const desc={id:t.id,size:[W,H],sha256:p.sourceSha256,decodedSha256:p.decodedSha256,marks};
    held.push({desc,bytes:p.bytes,binary:truth(p.bytes,q.threshold)});
  }
  need(uniq(held.map(x=>x.desc.id)),'reference names must be distinct');
  const original={format,title:q.title,source:{size:[w,h],sha256:originalMask.sourceSha256,decodedSha256:originalMask.decodedSha256},
    threshold:q.threshold,candidates:q.candidates,protected:guards,limits:limits0,heldout:held.map(r=>r.desc)};
  return {w,h,original,inputSha256:digest(original),mask,originalMask,held,threshold:q.threshold};
}
function topology(bin,w,h){
  const marked=new Uint8Array(bin.length),queue=new Int32Array(bin.length);
  let components=0,holes=0,ink=0;
  for(let i=0;i<bin.length;i++){
    if(marked[i])continue;
    const c=bin[i];marked[i]=1;queue[0]=i;
    let first=0,last=1,touches=false;
    while(first<last){
      const o=queue[first++],x=o%w,y=Math.floor(o/w);
      if(!x||!y||x===w-1||y===h-1)touches=true;
      for(let j=-1;j<=1;j++)for(let k=-1;k<=1;k++){
        if((!j&&!k)||(c&&j&&k)||x+k<0||x+k>=w||y+j<0||y+j>=h)continue;
        const n=o+j*w+k;
        if(!marked[n]&&bin[n]===c){marked[n]=1;queue[last++]=n;}
      }
    }
    if(c){components++;ink+=last;}else if(!touches)holes++;
  }
  return {components,holes,ink,connectivity:{foreground:4,background:8}};
}
function coll(a,b){return a[0]*b[1]-a[1]*b[0];}
function cross(a,b,c){return (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);}
function twiceArea(r){return r.reduce((a,p,i)=>a+coll(p,r[(i+1)%r.length]),0);}
function collinear(r){return r.filter((q,i)=>cross(r[(i+r.length-1)%r.length],q,r[(i+1)%r.length])!==0);}
function nativeRings(mask,w,h){
  const next=new Map(),incoming=new Map(),pitch=w+1,duplicates=[];
  let budget=false;
  const encode=(x,y)=>y*pitch+x;
  function put(x0,y0,x1,y1){
    const a=encode(x0,y0),b=encode(x1,y1);
    if(next.has(a)||incoming.has(b))duplicates.push([x0,y0]);
    if(next.size>=24000){budget=true;return;}
    next.set(a,b);incoming.set(b,a);
  }
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=y*w+x;
    if(!mask[i])continue;
    if(!y||!mask[i-w])put(x,y,x+1,y);
    if(x===w-1||!mask[i+1])put(x+1,y,x+1,y+1);
    if(y===h-1||!mask[i+w])put(x+1,y+1,x,y+1);
    if(!x||!mask[i-1])put(x,y+1,x,y);
  }
  if(budget)return {state:'boundary_budget_exceeded'};
  if(duplicates.length){
    // Report the shared corner actually triggering the local ambiguity.
    for(let y=1;y<h;y++)for(let x=1;x<w;x++){
      const a=mask[(y-1)*w+x-1],b=mask[(y-1)*w+x],c=mask[y*w+x-1],d=mask[y*w+x];
      if(a===d&&b===c&&a!==b)return {state:'ambiguous_diagonal_contact',at:[x,y],incidentForeground:[[a,b],[c,d]]};
    }
    return {state:'ambiguous_boundary_adjacency'};
  }
  if(!next.size)return {state:'empty_source_mask'};
  const used=new Set(),rings=[];
  for(const [i] of next){
    if(used.has(i))continue;
    const p=[];let k=i;
    while(!used.has(k)&&next.has(k)){used.add(k);p.push([k%pitch,Math.floor(k/pitch)]);k=next.get(k);}
    if(k!==i||p.length<4)return {state:'invalid_raster_boundary_loop'};
    rings.push(collinear(p));
  }
  if(rings.length>100||rings.reduce((n,r)=>n+r.length,0)>2600)return {state:'editable_ring_budget_exceeded'};
  return {state:'ready',rings};
}
function dist2(a,b,p){
  const dx=b[0]-a[0],dy=b[1]-a[1],m=dx*dx+dy*dy;
  const u=m?Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/m)):0;
  return (a[0]+u*dx-p[0])**2+(a[1]+u*dy-p[1])**2;
}
function rdp(points,tol){
  const stack=[[0,points.length-1]],keep=new Set([0,points.length-1]),tol2=tol*tol;
  while(stack.length){
    const [a,b]=stack.pop();
    let far=tol2,j=-1;
    for(let i=a+1;i<b;i++){
      const d=dist2(points[a],points[b],points[i]);
      if(d>far){far=d;j=i;}
    }
    if(j>=0){keep.add(j);stack.push([a,j],[j,b]);}
  }
  return [...keep].sort((a,b)=>a-b).map(i=>points[i]);
}
function simplified(r,tol){
  if(tol===0||r.length<4)return r;
  let m=1,far=-1;
  for(let i=1;i<r.length;i++){
    const d=(r[i][0]-r[0][0])**2+(r[i][1]-r[0][1])**2;
    if(d>far){m=i;far=d;}
  }
  return rdp(r.slice(0,m+1),tol).slice(0,-1).concat(rdp([...r.slice(m),r[0]],tol).slice(0,-1));
}
function contains(r,x,y){
  let inside=false;
  for(let i=0;i<r.length;i++){
    const [a,b]=r[i],[c,d]=r[(i+1)%r.length];
    if((b>y)!==(d>y)&&x<(c-a)*(y-b)/(d-b)+a)inside=!inside;
  }
  return inside;
}
function bboxOverlap(a,b,c,d){
  return Math.max(Math.min(a[0],b[0]),Math.min(c[0],d[0]))<=Math.min(Math.max(a[0],b[0]),Math.max(c[0],d[0]))&&
    Math.max(Math.min(a[1],b[1]),Math.min(c[1],d[1]))<=Math.min(Math.max(a[1],b[1]),Math.max(c[1],d[1]));
}
function inter(a,b,c,d){
  return bboxOverlap(a,b,c,d)&&cross(a,b,c)*cross(a,b,d)<=0&&cross(c,d,a)*cross(c,d,b)<=0;
}
function analyzeRings(rings,w,h){
  const areas=rings.map(twiceArea),eps=1/(8*Math.max(w,h)**2),segments=[];
  for(const [ri,r] of rings.entries()){
    if(r.length<3||areas[ri]===0)return {state:'collapsed_ring',ring:ri};
    for(let i=0;i<r.length;i++){
      const a=r[i],b=r[(i+1)%r.length],c=r[(i+2)%r.length];
      if((a[0]===b[0]&&a[1]===b[1])||cross(a,b,c)===0&&(a[0]-b[0])*(c[0]-b[0])+(a[1]-b[1])*(c[1]-b[1])>0)
        return {state:'touching_or_backtracking_segments',ring:ri};
      segments.push({a,b,i,ri,n:r.length});
    }
  }
  for(let i=0;i<segments.length;i++)for(let j=i+1;j<segments.length;j++){
    const s=segments[i],t=segments[j];
    if(s.ri===t.ri&&(t.i-s.i===1||t.i-s.i===s.n-1))continue;
    if(inter(s.a,s.b,t.a,t.b))return {state:'touching_or_self_crossing_segments',rings:[s.ri,t.ri]};
  }
  const parents=rings.map((r,i)=>{
    const a=r[0],b=r[1],sg=Math.sign(areas[i]),dx=b[0]-a[0],dy=b[1]-a[1],len=Math.hypot(dx,dy);
    const x=(a[0]+b[0])/2-dy*eps*sg/len,y=(a[1]+b[1])/2+dx*eps*sg/len;
    if(!contains(r,x,y))return -2;
    let p=-1,z=Infinity;
    for(const [j,g] of rings.entries())if(Math.abs(areas[j])>Math.abs(areas[i])&&Math.abs(areas[j])<z&&contains(g,x,y)){
      p=j;z=Math.abs(areas[j]);
    }
    return p;
  });
  if(parents.includes(-2))return {state:'ring_interior_not_resolvable'};
  if(parents.some((p,i)=>p<0?areas[i]<0:Math.sign(areas[i])===Math.sign(areas[p])))return {state:'ring_winding_conflicts_with_nesting'};
  return {state:'ready',rings:rings.map((points,i)=>({id:i,parent:parents[i],winding:areas[i]>0?'clockwise':'counterclockwise',signedTwiceArea:areas[i],points}))};
}
function render(b,rs,W,H){
  const S=4,X=W*S,Y=H*S,buf=new Uint16Array(W*H),edges=[];
  for(const r of rs)for(let i=0;i<r.length;i++){
    const [a,b0]=r[i],[c,d]=r[(i+1)%r.length];
    if(b0!==d)edges.push({a,b:b0,c,d,lo:Math.min(b0,d),hi:Math.max(b0,d)});
  }
  for(let iy=0;iy<Y;iy++){
    const y=(iy+.5)*b.h/Y,crossings=[],row=Math.floor(iy/S)*W;
    for(const p of edges)if(y>=p.lo&&y<p.hi)crossings.push(p.a+(p.c-p.a)*(y-p.b)/(p.d-p.b));
    crossings.sort((a,b)=>a-b);
    for(let j=0;j+1<crossings.length;j+=2){
      const l=Math.max(0,Math.ceil(crossings[j]*X/b.w-.5-1e-10)),r=Math.min(X,Math.ceil(crossings[j+1]*X/b.w-.5-1e-10));
      for(let ix=l;ix<r;ix++)buf[row+Math.floor(ix/S)]++;
    }
  }
  return Buffer.from(Uint8Array.from(buf,v=>Math.round(v*255/(S*S))));
}
const sameTopo=(a,b)=>a.components===b.components&&a.holes===b.holes;
function compare(w,h,expected,actual,refBin,threshold){
  const actBin=truth(actual,threshold),R=topology(refBin,w,h),A=topology(actBin,w,h);
  let xor=0,union=0,referenceEdge=0,edgeSum=0,edgeMax=0,first=null;
  for(let k=0;k<actual.length;k++){
    const e=expected[k],a=actual[k],c=refBin[k],d=actBin[k];
    if(c||d)union++;
    if(c!==d){xor++;first??={at:[k%w,Math.floor(k/w)],actual8:a,expected8:e};}
    if(c!==d||e>0&&e<255||a>0&&a<255){
      referenceEdge++;edgeSum+=Math.abs(e-a);edgeMax=Math.max(edgeMax,Math.abs(e-a));
    }
  }
  return {bits:actBin,quality:{referenceTopology:R,actualTopology:A,sameTopology:sameTopo(R,A),xor,union,
    xorPermille:union?r5(xor*1000/union):0,edgePixels:referenceEdge,edgeMean8:referenceEdge?r5(edgeSum/referenceEdge):0,edgeWorst8:edgeMax,firstThresholdMismatch:first}};
}
function guard(g,bin,w){
  const [l,t,r,d]=g.rect,v=g.kind==='foreground'?1:0;
  for(let y=t;y<d;y++)for(let x=l;x<r;x++)if(bin[y*w+x]!==v)return {at:[x,y],actual:bin[y*w+x]};
  return null;
}
function makeSvg(b,rs){
  const D=rs.map(r=>'M'+r.map(([x,y])=>x+' '+y).join('L')+'Z').join(' ');
  return Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="'+b.w+'" height="'+b.h+'" viewBox="0 0 '+b.w+' '+b.h+'"><path fill="#ffffff" fill-rule="evenodd" d="'+D+'"/></svg>\n','utf8');
}
function calculate(b){
  const nativeTopology=topology(b.mask,b.w,b.h),base=nativeRings(b.mask,b.w,b.h),blocked=(issue,attempts=[])=>({b,reports:new Map(),
    summary:{state:'native_contour_refused',inputSha256:b.inputSha256,topology:nativeTopology,choice:null,attempts,failed:[],issue,
      next:'Correct or reacquire the original matte or give explicit geometry. Do not silently fill holes, pick diagonal connectivity, or loosen a held-out test.',limits,...meta()}});
  if(base.state!=='ready')return blocked(base);
  for(const g of b.original.protected){
    const err=guard(g,b.mask,b.w);
    if(err)return blocked({id:'protected_region_disagrees_with_original',guard:g.id,...err});
  }
  const baseline=analyzeRings(base.rings,b.w,b.h);
  if(baseline.state!=='ready')return blocked(baseline);
  const old=baseline.rings,attempts=[],reports=new Map();
  let selected=null;
  for(const tol of b.original.candidates){
    const paths=base.rings.map(r=>simplified(r,tol)),geometry=analyzeRings(paths,b.w,b.h),count=paths.reduce((n,r)=>n+r.length,0);
    if(geometry.state!=='ready'){attempts.push({tolerancePx:tol,vertices:count,issues:[geometry]});continue;}
    if(geometry.rings.some((r,i)=>r.winding!==old[i].winding||r.parent!==old[i].parent)){
      attempts.push({tolerancePx:tol,vertices:count,issues:[{id:'ring_tree_changed'}]});continue;
    }
    const a=render(b,paths,b.w,b.h),native=compare(b.w,b.h,b.originalMask.bytes,a,b.mask,b.threshold),issues=[];
    if(!native.quality.sameTopology)issues.push({id:'native_raster_topology_changed'});
    if(native.quality.xor*1000>native.quality.union*b.original.limits.nativeXorPermille)issues.push({id:'native_pixel_disagreement'});
    for(const g of b.original.protected){
      const z=guard(g,native.bits,b.w);
      if(z)issues.push({id:'native_protected_region_changed',guard:g.id,...z});
    }
    attempts.push({tolerancePx:tol,vertices:count,issues,native:native.quality});
    if(!issues.length){selected={tol,paths,geometry,a,native};break;}
  }
  if(!selected)return blocked({id:'no_authored_simplification_passed_native_contract'},attempts);
  const svg=makeSvg(b,selected.paths),failed=[];
  reports.set('native',{report:{id:'native',state:'native_checked',size:[b.w,b.h],sourceSha256:b.original.source.sha256,
    quality:selected.native.quality,issues:[]},rgb:selected.a});
  for(const r of b.held){
    const {id,size,marks}=r.desc,[W,H]=size,a=render(b,selected.paths,W,H),z=compare(W,H,r.bytes,a,r.binary,b.threshold),issues=[];
    if(!z.quality.sameTopology)issues.push({id:'heldout_topology_differs'});
    if(z.quality.xor*1000>z.quality.union*b.original.limits.holdoutXorPermille)issues.push({id:'heldout_threshold_coverage_differs'});
    if(z.quality.edgeMean8>b.original.limits.holdoutEdgeMeanMax8)issues.push({id:'heldout_edge_coverage_differs'});
    const values=marks.map(m=>{
      const i=m.at[1]*W+m.at[0],ref=r.bytes[i],pred=a[i],baselineOk=num(ref,...m.range),actualOk=num(pred,...m.range);
      if(!baselineOk||!actualOk)issues.push({id:!baselineOk?'heldout_witness_does_not_match_original_reference':'heldout_actual_misses_protected_mark',
        mark:m.id,at:m.at,reference8:ref,actual8:pred});
      return {...m,reference8:ref,actual8:pred,referencePass:baselineOk,actualPass:actualOk};
    });
    const report={id,state:issues.length?'heldout_refused':'heldout_checked',size,sourceSha256:r.desc.sha256,quality:z.quality,marks:values,issues};
    reports.set(id,{report,rgb:a});
    if(issues.length)failed.push({reference:id,issues});
  }
  const state=failed.length?'withheld_contour_refused':'editable_svg_ready';
  const summary={state,inputSha256:b.inputSha256,topology:nativeTopology,
    choice:{tolerancePx:selected.tol,vertices:selected.geometry.rings.reduce((n,r)=>n+r.points.length,0),nativeVertices:old.reduce((n,r)=>n+r.points.length,0),
      rings:old.length,provisionalSvgSha256:sha(svg)},attempts,failed,coverage:{checked:b.held.length-failed.length,heldout:b.held.length},
    next:failed.length?'Keep the frozen native contour, inspect the rejected scale, and reacquire an independent matching reference. Do not choose an alternate simplification after seeing the withheld discrepancy.':null,limits,...meta()};
  return {b,reports,summary,svg,rings:selected.geometry.rings,portable:null,assets:new Map()};
}
function output(v,key){
  const z=v.reports.get(key);
  if(!z)return null;
  if(v.assets.has(key))return v.assets.get(key);
  const png=writeCoveragePng(...z.report.size,z.rgb);
  const a={png,desc:{id:key,viewport:z.report.size,sha256:sha(png),decodedCoverageSha256:sha(z.rgb),bytes:png.length}};
  v.assets.set(key,a);return a;
}
function seal(v){
  if(v.summary.state!=='editable_svg_ready')return null;
  if(v.portable)return v.portable;
  const b=v.b,body={format:proof,state:v.summary.state,inputSha256:b.inputSha256,original:b.original,choice:v.summary.choice,
    topology:v.summary.topology,rings:v.rings,coverage:v.summary.coverage,
    svg:{sha256:sha(v.svg),bytes:v.svg.length,viewBox:[0,0,b.w,b.h],fillRule:'evenodd',format:'editable closed line-path SVG and no external assets'},
    previews:[...v.reports.keys()].map(k=>output(v,k).desc),referenceProofs:[...v.reports.values()].map(z=>z.report),method,limits,...meta()};
  v.portable={...body,sha256:digest(body)};return v.portable;
}
export function install({GtaError,E,s}){
  const refs=new WeakMap(),session=()=>E.als.getStore();
  const need=(x,message)=>{if(!x)throw new GtaError(message);};
  function result(raw){return calculate(parse(raw,session()?.images??s?.images??[],need));}
  function get(o){
    const r=refs.get(o);need(r&&r.session===session(),'use the original contourProof.plan receipt from this run');return r.v;
  }
  function which(v,key){need(key==='native'||v.b.held.some(r=>r.desc.id===key),'choose native or an original held-out reference');return v.reports.get(key);}
  function schema(){return {format,brief:{required:['format','title','source','threshold','candidates','protected','heldout'],optional:['limits'],
    title:'Short ASCII production title.',
    source:'{size:[w,h],image:{png OR image,sha256}}. Exact untinted non-interlaced single-channel grayscale8 coverage PNG with no metadata. 16–640 × 16–480 pixels. SHA-256 over original image bytes.',
    threshold:'One frozen 32–224 integer 8-bit threshold, inclusive foreground, used consistently. Native pixel edges, not original subpixel edge reconstruction.',
    candidates:'1–6 author-ordered distinct Douglas–Peucker tolerances, 0–3 native pixels. 0 keeps all non-collinear corners. Reject zero area, intersections/touches, changed ring nesting, winding, protected pixels or native raster topology. First native-passing choice freezes before withheld tests.',
    protected:'2–12 native {id,rect:[L,T,R,B],kind:"foreground"|"background"}, half-open. Require at least one of both. The original source itself must agree with the author-nominated guards.',
    heldout:'2–5 {id,size:[w,h],image:{png OR image,sha256},marks:[{id,at:[x,y],range:[lo8,hi8]}]}. Separate actual untinted grayscale8 references at distinct nonnative exact same-aspect full apertures, 8–640 × 8–480. Each 2–12 marks contains independent foreground and background intervals. No scaling the same reference decode to manufacture independence.',
    limits:'{nativeXorPermille:8,holdoutXorPermille:30,holdoutEdgeMeanMax8:32}. Symmetric difference normalized to foreground union, not the whole source canvas. Held-out edge mean computed over antialias or threshold-mismatch pixels; topology and marks must all match independently.'},
    workflow:['contourProof.plan','contourProof.inspect','contourProof.render','contourProof.svgPage','contourProof.handoff','contourProof.wirePage','contourProof.check'],
    success:'editable_svg_ready. A diagonal corner contact is explicitly unsupported; native 4-connected foreground/8-connected background are reported, not guessed to represent authored topology.',method,limits,...meta()};}
  function plan(raw){
    const v=result(raw),o=structuredClone(v.summary);refs.set(o,{v,session:session()});return o;
  }
  function inspect(o,key){
    const v=get(o),z=which(v,key);
    return z?{...structuredClone(z.report),...meta()}:{state:'blocked',reason:'no_native_contour_passed',...meta()};
  }
  function renderProof(o,key){
    const v=get(o);which(v,key);
    const z=output(v,key);
    if(!z)return {state:'blocked',reason:'no_native_contour_passed',image:null,...meta()};
    const png=z.png.toString('base64'),images=session()?.images??s?.images;
    if(!Array.isArray(images)||images.length>=12||images.reduce((n,u)=>n+(u.data?.length??0),0)+png.length>8*1024*1024)
      return {state:'blocked',reason:'attachment_budget',image:null,...meta()};
    const diagnosticOnly=v.summary.state!=='editable_svg_ready';
    images.push({data:png,mimeType:'image/png',via:'supplied-contour-coverage',note:diagnosticOnly?
      'Untinted diagnostic contour coverage; independent reference failed. This is not approved editable artwork.':
      'Untinted coverage sampled from the sealed vector contour; not a color image or visual approval.'});
    return {state:diagnosticOnly?'diagnostic_only':'editable_svg_ready',image:images.length,...structuredClone(z.desc),diagnosticOnly,...meta()};
  }
  function page(bytes,raw,need){
    const {offset=0,length=1536}=fields(data(raw,need),['offset','length'],[],need,'page range');
    need(int(offset,0,bytes.length)&&int(length,1,4096),'invalid wire page bounds');
    const out=bytes.subarray(offset,offset+length),next=offset+out.length;
    return {state:'encoded',offset,next:next<bytes.length?next:null,total:bytes.length,sha256:sha(bytes),base64:out.toString('base64'),...meta()};
  }
  function svgPage(o,raw={}){
    const v=get(o);
    if(v.summary.state!=='editable_svg_ready')return {state:'blocked',reason:'complete_contour_proof_required',...meta()};
    return page(v.svg,raw,need);
  }
  function handoff(o){
    const a=seal(get(o));
    return a?{state:a.state,artifact:structuredClone(a),...meta()}:{state:'blocked',reason:'complete_contour_proof_required',...meta()};
  }
  function wirePage(o,raw={}){
    const a=seal(get(o));
    if(!a)return {state:'blocked',reason:'complete_contour_proof_required',...meta()};
    return page(Buffer.from(canonical(a),'utf8'),raw,need);
  }
  function check(raw,portable){
    const a=seal(result(raw)),p=data(portable,need);
    return a&&p?.format===proof&&p.sha256===a.sha256&&canonical(p)===canonical(a)?{state:'checked',sha256:a.sha256,...meta()}:
      {state:'blocked',reason:a?'different_frozen_source_and_check_proof':'complete_contour_proof_required',...meta()};
  }
  return {globals:{contourProof:{schema,plan,inspect,render:renderProof,svgPage,handoff,wirePage,check}}};
}
