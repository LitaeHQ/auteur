// Discrete normal-gradient integration; masks, datums and withheld heights matter.
import {isProxy} from 'node:util/types';
import {crc32,deflateSync,inflateSync} from 'node:zlib';

const tags=['height map','normal integration','relief','terrain grid','slope','height witness','offline'];
export const api=[{
  name:'reliefSheet.solve',
  sig:'reliefSheet.solve({normal,originXY?,stepM,heightOriginM,heightSpanM,pins,minNz?,maxSlope?,edgeTolM?,pinTolM?,witnessTolM?,minWitnessPixels?})',
  returns:'{state,heightImage,evidenceImage,counts,components,executed:false,visualConfirmed:null}',
  required:['state','heightImage','evidenceImage','counts','executed','visualConfirmed'],
  tags,
  summary:'Offline: integrate supplied linear16 signed normal data into a metric single-layer height lattice, preserving mask holes. Constrain absolute datums, reject nonintegrable gradients and withheld height failures on each component, and emit 16-bit data/evidence PNGs. See docs/relief-sheet.md.',
  example:'return reliefSheet.solve({normal:{size:[16,16],image:normalData},stepM:.4,heightOriginM:-1,heightSpanM:4,pins})',
},{
  name:'reliefSheet.probe',
  sig:'reliefSheet.probe(original,[[x,y],...])',
  returns:'{state,points:[{pixel,status,worldXY,heightM?,code16?}],executed:false,visualConfirmed:null}',
  required:['state','points','executed','visualConfirmed'],
  tags,
  summary:'Read exact accepted encoded height and source XY or an explicit unknown reason. Does not infer interpolation or current game ground.',
  example:'const r=reliefSheet.solve(spec);return reliefSheet.probe(r,[[2,2],[8,7]])',
},{
  name:'reliefSheet.terrain',
  sig:'reliefSheet.terrain(original,{sourceRect})',
  returns:'{state,terrain,missing,executed:false,visualConfirmed:null,worldClearance:null}',
  required:['state','terrain','missing','executed','visualConfirmed'],
  tags,
  summary:'Export one authored square-spacing 2–17 vertex terrain chunk in groundFit-compatible ascending world-Y order. Preserve unknown vertices as null; refuse chunks without a supported triangle. No floor/hardware claims.',
  example:'const r=reliefSheet.solve(spec);return reliefSheet.terrain(r,{sourceRect:[0,0,9,9]})',
}];

const meta=()=>({source:'supplied-normal-gradients-and-height-datums',executed:false,visualConfirmed:null,worldClearance:null});
const num=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const int=(n,a,b)=>Number.isInteger(n)&&n>=a&&n<=b;
const id=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(x);
const pref=Buffer.from('89504e470d0a1a0a','hex'),Q=65535,maxPix=24000,maxText=2*1024*1024,
  maxAttachments=12,maxOutput=8*1024*1024,workBudget=30_000_000;
const R=x=>Number(x.toFixed(7));
const RV=a=>a.map(R);
const legend=Object.freeze({masked:'616977',invalid_normal:'844971',grazing_normal:'365f88',weak_topology:'657655',
  no_datum:'925b51',weak_height_witness:'858f58',work_limit:'585089',height_range:'95649d',
  edge_conflict:'be7644',pin_conflict:'b44f3d',witness_conflict:'c34972',supported:'e2ecd9'});
const classes=Object.keys(legend),codes=Object.fromEntries(classes.map((q,i)=>[q,i]));
const colors=classes.map(q=>Buffer.from(legend[q],'hex'));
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
function rect(raw,w,h,need,name){
  const r=list(raw,4,4,need,name);
  need(r.every((v,i)=>int(v,0,i%2?h:w))&&r[0]<r[2]&&r[1]<r[3],'invalid '+name);
  return r;
}
function chunk(t,d){
  const b=Buffer.alloc(d.length+12);
  b.writeUInt32BE(d.length);b.write(t,4,4,'ascii');d.copy(b,8);
  b.writeUInt32BE(crc32(b.subarray(4,-4)),b.length-4);return b;
}
function png(w,h,b,data){
  const stride=w*(data?8:3),rows=Buffer.alloc(h*(stride+1)),ih=Buffer.alloc(13);
  ih.writeUInt32BE(w);ih.writeUInt32BE(h,4);ih[8]=data?16:8;ih[9]=data?6:2;
  for(let y=0;y<h;y++)b.copy(rows,y*(stride+1)+1,y*stride,(y+1)*stride);
  return Buffer.concat([pref,chunk('IHDR',ih),...(data?[]:[chunk('sRGB',Buffer.from([0]))]),
    chunk('IDAT',deflateSync(rows)),chunk('IEND',Buffer.alloc(0))]).toString('base64');
}
function paeth(a,b,c) {
  const p=a+b-c,da=Math.abs(p-a),db=Math.abs(p-b),dc=Math.abs(p-c);
  return da<=db&&da<=dc?a:db<=dc?b:c;
}
function unpack(bytes,w,h,need){
  need(bytes.subarray(0,8).equals(pref),'invalid PNG');
  let ended=false,after=false,nChunks=0;
  const parts=[];
  for(let i=8;i+12<=bytes.length;){
    const n=bytes.readUInt32BE(i),e=i+n+12,t=bytes.toString('ascii',i+4,i+8),p=bytes.subarray(i+8,e-4);
    need(++nChunks<=2048&&e<=bytes.length&&crc32(bytes.subarray(i+4,e-4))===bytes.readUInt32BE(e-4),'invalid normal PNG chunk');
    need(i!==8||t==='IHDR','missing first PNG header');
    if(t==='IHDR'){
      need(i===8&&n===13&&p.readUInt32BE(0)===w&&p.readUInt32BE(4)===h&&p[8]===16&&p[9]===6&&
        p[10]===0&&p[11]===0&&p[12]===0,'need a noninterlaced 16-bit RGBA normal data PNG');
    }else if(t==='IDAT'){
      need(!after,'noncontiguous PNG data');parts.push(p);
    }else if(t==='IEND'){
      need(n===0&&e===bytes.length,'invalid PNG ending');ended=true;break;
    }else{
      need(['pHYs','tEXt','zTXt','iTXt','tIME'].includes(t),'normal data PNG must not have color profile, gamma, palette or animation');
      if(parts.length)after=true;
    }
    i=e;
  }
  need(parts.length&&ended,'incomplete normal PNG');
  const stride=w*8,size=h*(stride+1);
  let rows;
  try { rows=inflateSync(Buffer.concat(parts),{maxOutputLength:size}); }
  catch { need(false,'cannot inflate exact bounded PNG'); }
  need(rows.length===size,'incomplete PNG rows');
  const b=Buffer.alloc(w*h*8);
  for(let y=0,i=0,j=0;y<h;y++){
    const f=rows[i++];need(f<=4,'unsupported PNG row filter');
    for(let x=0;x<stride;x++,j++){
      const left=x>=8?b[j-8]:0,above=y?b[j-stride]:0,corner=y&&x>=8?b[j-stride-8]:0;
      const add=f===0?0:f===1?left:f===2?above:f===3?(left+above)>>1:paeth(left,above,corner);
      b[j]=rows[i++]+add;
    }
  }
  return b;
}
function source(raw,s,need){
  const a=rec(raw,['size','rgba16','png','image'],4,need,'normal raster'),[w,h]=list(a.size,2,2,need,'image size'),
    keys=['rgba16','png','image'].filter(k=>Object.hasOwn(a,k)),k=keys[0];
  need(int(w,4,192)&&int(h,4,192)&&w*h<=maxPix&&keys.length===1,'need 4–192 pixels per side, ≤24000 normals and one image source');
  need(k!=='image'||int(a.image,1,s.images.length)&&s.images[a.image-1]?.mimeType==='image/png','invalid current PNG attachment');
  const b=k==='image'?s.images[a.image-1].data:a[k];
  need(typeof b==='string'&&b.length&&b.length<=maxText&&b.length%4===0&&/^[A-Za-z0-9+/]+={0,2}$/.test(b),
    'invalid base64 or raster size exceeded');
  const rawData=Buffer.from(b,'base64');
  need(rawData.length&&rawData.toString('base64')===b,'noncanonical source data');
  if(k==='rgba16')need(rawData.length===w*h*8,'raw samples do not match big-endian RGBA16 dimensions');
  return {w,h,bytes:k==='rgba16'?rawData:unpack(rawData,w,h,need)};
}
function scan(p,bytes){
  const n=p.w*p.h,status=new Uint8Array(n),slope=new Float64Array(n*2),known=new Uint8Array(n);
  for(let i=0;i<n;i++){
    const k=8*i;
    if(bytes.readUInt16BE(k+6)!==Q){status[i]=codes.masked;continue;}
    const v=[0,2,4].map(q=>bytes.readUInt16BE(k+q)*2/Q-1),len=Math.hypot(...v);
    if(!num(len,.97,1.03)){status[i]=codes.invalid_normal;continue;}
    const gx=-v[0]/v[2],gy=-v[1]/v[2];
    if(v[2]/len<p.minNz||Math.hypot(gx,gy)>p.maxSlope){status[i]=codes.grazing_normal;continue;}
    slope[i*2]=gx;slope[i*2+1]=gy;known[i]=1;
  }
  return {known,status,slope};
}
function adjacency(p,src){
  const n=p.w*p.h,adj=Array.from({length:n},()=>[]),edges=[];
  for(let a=0;a<n;a++){
    if(!src.known[a])continue;
    for(const [b,k] of [[a%p.w+1<p.w?a+1:-1,0],[a+p.w<n?a+p.w:-1,1]]){
      if(b<0||!src.known[b])continue;
      const d=(src.slope[a*2+k]+src.slope[b*2+k])*.5*p.step[k]*(k?-1:1);
      const e={a,b,d};edges.push(e);adj[a].push({next:b,edge:e});adj[b].push({next:a,edge:e});
    }
  }
  return {adj,edges};
}
function groups(p,src,g){
  const n=p.w*p.h,group=new Int32Array(n).fill(-1),components=[];
  for(let i=0;i<n;i++){
    if(!src.known[i]||group[i]>=0)continue;
    const k=components.length,points=[i];
    group[i]=k;
    for(let j=0;j<points.length;j++)for(const a of g.adj[points[j]]){
      if(group[a.next]>=0)continue;
      group[a.next]=k;points.push(a.next);
    }
    components.push({id:k+1,points,edges:[],pins:[]});
  }
  for(const e of g.edges)components[group[e.a]].edges.push(e);
  const unavailablePositions=[];
  for(const q of p.pins){
    const k=group[q.index];
    if(k<0)unavailablePositions.push(q.id);else components[k].pins.push(q);
  }
  return {group,components,unavailablePositions};
}
function integrateGraph(gr,anchors,adj,slot,budget){
  const unknown=gr.points.filter(i=>!anchors.has(i)),len=unknown.length;
  if(!len)return {found:new Map(anchors),iterations:0};
  unknown.forEach((v,k)=>slot[v]=k);
  // Center integration on a pinned datum to avoid large common world-Z offsets.
  const ref=anchors.values().next().value;
  const X=new Float64Array(len),b=new Float64Array(len),diag=new Float64Array(len),neighbors=[];
  for(let i=0;i<len;i++){
    const a=unknown[i],nn=[];
    for(const {next,edge:e} of adj[a]) {
      b[i]+=a===e.a?-e.d:e.d;
      if(anchors.has(next))b[i]+=anchors.get(next)-ref;else nn.push(slot[next]);
    }
    diag[i]=adj[a].length;neighbors.push(nn);
  }
  const r=b.slice(),z=Float64Array.from(r,(q,k)=>q/diag[k]),d=z.slice(),T=new Float64Array(len);
  let rr=0,rb=0,cost=0,it=0;
  for(let i=0;i<len;i++){rr+=r[i]*z[i];rb+=b[i]*b[i];cost+=neighbors[i].length+5;}
  const target=Math.max(1e-20,rb*1e-18);
  let converged=rb<=target;
  for(;!converged&&it<2400;it++){
    if((budget.left-=cost)<0)break;
    let den=0;
    for(let i=0;i<len;i++){
      let m=d[i]*diag[i];
      for(const q of neighbors[i])m-=d[q];
      T[i]=m;den+=d[i]*m;
    }
    if(!Number.isFinite(den)||den<=1e-35)break;
    const alpha=rr/den;
    let rNext=0,rSquares=0;
    for(let i=0;i<len;i++){
      X[i]+=alpha*d[i];r[i]-=alpha*T[i];z[i]=r[i]/diag[i];
      rNext+=r[i]*z[i];rSquares+=r[i]*r[i];
    }
    if(rSquares<=target){converged=true;break;}
    const beta=rNext/rr;rr=rNext;
    for(let i=0;i<len;i++)d[i]=z[i]+beta*d[i];
  }
  unknown.forEach(v=>slot[v]=-1);
  if(!converged)return null;
  const found=new Map(anchors);
  unknown.forEach((v,i)=>found.set(v,X[i]+ref));
  return {found,iterations:it+1};
}
function score(p,g,component,slot,budget) {
  const {points,edges,pins}=component,N=points.length,M=edges.length,A=pins.filter(a=>a.role==='datum'),W=pins.filter(a=>a.role==='witness');
  const base={component:component.id,pixels:N,edges:M,datums:A.length,witnesses:W.length},
    refuse=(kind,more={})=>({...base,state:classes[kind],kind,...more});
  if(N<4||M<N)return refuse(codes.weak_topology);
  if(!A.length)return refuse(codes.no_datum);
  if(!W.length||W.some(w=>A.some(a=>Math.hypot(w.pixel[0]-a.pixel[0],w.pixel[1]-a.pixel[1])<p.minWitnessPixels)))
    return refuse(codes.weak_height_witness);
  const anchors=new Map(A.map(q=>[q.index,q.heightM])),fit=integrateGraph(component,anchors,g.adj,slot,budget);
  if(!fit)return refuse(codes.work_limit);
  const bounds=[p.heightOriginM,p.heightOriginM+p.heightSpanM],q=new Map(),h=new Map();
  for(const [i,v] of fit.found){
    if(!num(v,bounds[0]-1e-9,bounds[1]+1e-9))return refuse(codes.height_range);
    const code=Math.max(0,Math.min(Q,Math.round((v-p.heightOriginM)*Q/p.heightSpanM)));
    q.set(i,code);h.set(i,height(p,code));
  }
  let worst=0,maxPin=0,maxCheck=0;
  for(const e of edges)worst=Math.max(worst,Math.abs((h.get(e.b)-h.get(e.a))-e.d));
  for(const a of A)maxPin=Math.max(maxPin,Math.abs(h.get(a.index)-a.heightM));
  for(const w of W)maxCheck=Math.max(maxCheck,Math.abs(h.get(w.index)-w.heightM));
  const stats={iterations:fit.iterations,maxEdgeErrorM:R(worst),maxDatumErrorM:R(maxPin),maxWitnessErrorM:R(maxCheck)};
  if(worst>p.edgeTolM)return refuse(codes.edge_conflict,stats);
  if(maxPin>p.pinTolM)return refuse(codes.pin_conflict,stats);
  if(maxCheck>p.witnessTolM||W.some(w=>Math.abs(h.get(w.index)-w.heightM)>Math.min(w.errorM??Infinity,p.witnessTolM)))
    return refuse(codes.witness_conflict,stats);
  return {...base,state:'supported',kind:codes.supported,...stats,q};
}
function height(p,code){return p.heightOriginM+code*p.heightSpanM/Q;}
function xy(p,x,y){return [p.origin[0]+x*p.step[0],p.origin[1]+(p.h-1-y)*p.step[1]];}
function attach(s,items) {
  if(s.images.length+items.length>maxAttachments||s.images.reduce((n,q)=>n+Math.ceil((q.data?.length??0)*.75),0)+
      items.reduce((n,q)=>n+Math.ceil(q.data.length*.75),0)>maxOutput)return null;
  const ids=[];
  for(const q of items){s.images.push({...q,mimeType:'image/png',via:'supplied-normal-and-height-datums'});ids.push(s.images.length);}
  return ids;
}

export function install({GtaError,E,s}) {
  const need=(x,msg)=>{if(!x)throw new GtaError('reliefSheet: '+msg);};
  const originals=new WeakMap(),session=()=>E?.als?.getStore?.()??s;
  function solve(raw){
    const a=rec(raw,['normal','originXY','stepM','heightOriginM','heightSpanM','pins','minNz','maxSlope','edgeTolM','pinTolM',
      'witnessTolM','minWitnessPixels'],12,need,'sheet');
    const {w,h,bytes}=source(a.normal,s,need),origin=list(a.originXY??[0,0],2,2,need,'XY origin'),
      step=typeof a.stepM==='number'?[a.stepM,a.stepM]:list(a.stepM,2,2,need,'step size');
    const {heightOriginM,heightSpanM,minNz=.2,maxSlope=4,edgeTolM=.015,pinTolM=.004,witnessTolM=.035,minWitnessPixels=2}=a;
    need(origin.every(q=>num(q,-100000,100000))&&step.every(v=>num(v,.01,8))&&num(heightOriginM,-100000,100000)&&
      num(heightSpanM,.05,200)&&num(minNz,.08,.8)&&num(maxSlope,.25,12)&&num(edgeTolM,.0002,.12)&&num(pinTolM,.0002,.05)&&
      num(witnessTolM,.0002,.2)&&num(minWitnessPixels,1,16),'invalid coordinate scale, normal limits or height tolerances');
    const seen=new Set(),ids=new Set(),pins=list(a.pins,2,24,need,'height pins').map(x=>{
      const q=rec(x,['id','role','pixel','heightM','errorM'],5,need,'height pin'),pixel=list(q.pixel,2,2,need,'pin pixel'),
        [x0,y0]=pixel;
      need(id(q.id)&&!ids.has(q.id)&&(q.role==='datum'||q.role==='witness')&&int(x0,0,w-1)&&int(y0,0,h-1)&&
        num(q.heightM,-100000,100000)&&(q.errorM===undefined||q.role==='witness'&&num(q.errorM,.0002,.2)), 'invalid pin');
      const index=y0*w+x0;
      need(!seen.has(index),'height pin pixels must be distinct');seen.add(index);ids.add(q.id);
      return {...q,pixel,index};
    });
    need(pins.some(q=>q.role==='datum')&&pins.some(q=>q.role==='witness'),'supply at least one absolute datum and one withheld height');
    const p={w,h,origin,step,heightOriginM,heightSpanM,minNz,maxSlope,edgeTolM,pinTolM,witnessTolM,minWitnessPixels,pins};
    const src=scan(p,bytes),g=adjacency(p,src),G=groups(p,src,g),codes16=new Uint16Array(w*h),audit=[],
      slot=new Int32Array(w*h).fill(-1),budget={left:workBudget};
    // Larger patches first so many isolated slivers cannot exhaust a useful surface's solve.
    const C=[...G.components].sort((a,b)=>b.points.length-a.points.length||a.id-b.id);
    for(const c of C){
      const {kind,q,...a}=score(p,g,c,slot,budget);
      if(audit.length<16)audit.push(a);
      for(const i of c.points){
        src.status[i]=kind;
        if(q)codes16[i]=q.get(i);
      }
    }
    const H=Buffer.alloc(w*h*8),D=Buffer.alloc(w*h*3),counts=Object.fromEntries(classes.map(k=>[k,0]));
    for(let i=0;i<w*h;i++){
      const kind=src.status[i];counts[classes[kind]]++;colors[kind].copy(D,i*3);
      if(kind!==codes.supported)continue;
      for(let j=0;j<3;j++)H.writeUInt16BE(codes16[i],i*8+j*2);
      H.writeUInt16BE(Q,i*8+6);
    }
    const have=counts.supported>0,items=[];
    if(have)items.push({data:png(w,h,H,true),note:'16-bit height data RGBA. Decode using heightOriginM + code / 65535 × heightSpanM; alpha indicates support.'});
    items.push({data:png(w,h,D,false),note:'Known/unknown and independently witnessed height-component status.'});
    const im=attach(s,items),report={...meta(),heightOriginM,heightSpanM,originXY:[...origin],stepM:[...step],size:[w,h],counts,
      components:audit,unreportedComponents:Math.max(0,C.length-audit.length),unavailablePins:G.unavailablePositions,legend};
    if(!im)return {...report,state:'blocked',issues:['attachment_budget'],heightImage:null,evidenceImage:null};
    const v={...report,state:!have?'blocked':counts.supported===w*h?'solved':'partial',
      issues:have?[]:['no_independently_witnessed_height_component'],heightImage:have?im[0]:null,evidenceImage:im.at(-1)};
    originals.set(v,{session:session(),p,status:src.status,group:G.group,codes16});return v;
  }
  function model(p){
    const m=p&&originals.get(p);
    need(m&&m.session===session(),'use the original relief sheet from this script');return m;
  }
  function probe(receipt,raw) {
    const m=model(receipt),p=m.p;
    const points=list(raw,1,8,need,'probe pixels').map(q=>{
      const pixel=list(q,2,2,need,'probe pixel'),[x,y]=pixel;
      need(int(x,0,p.w-1)&&int(y,0,p.h-1),'probe outside relief raster');
      const i=y*p.w+x,kind=m.status[i],base={pixel,status:classes[kind],worldXY:RV(xy(p,x,y)),component:m.group[i]>=0?m.group[i]+1:null};
      if(kind!==codes.supported)return {...base,heightM:null};
      return {...base,code16:m.codes16[i],heightM:R(height(p,m.codes16[i]))};
    });
    return {...meta(),state:'sampled',points};
  }
  function terrain(receipt,raw){
    const m=model(receipt),p=m.p,a=rec(raw,['sourceRect'],1,need,'terrain export'),
      [l,t,r,b]=rect(a.sourceRect,p.w,p.h,need,'source rectangle');
    need(int(r-l,2,17)&&int(b-t,2,17)&&p.step[0]===p.step[1]&&num(p.step[0],.25,3),
      'groundFit export needs exact square .25–3 m spacing and 2–17 vertices per side');
    const heights=[],masks=[];
    const origin=xy(p,l,b-1);
    let missing=0,supportedTriangles=0;
    for(let y=b-1;y>=t;y--){
      const row=[],flags=[];
      for(let x=l;x<r;x++){
        const i=y*p.w+x,ok=m.status[i]===codes.supported;
        if(!ok)missing++;
        row.push(ok?height(p,m.codes16[i]):null);flags.push(ok?m.group[i]:-1);
      }
      heights.push(row);masks.push(flags);
    }
    for(let y=0;y<heights.length-1;y++)for(let x=0;x<r-l-1;x++){
      const a=masks[y][x],q=masks[y][x+1],d=masks[y+1][x],e=masks[y+1][x+1];
      if(a>=0&&a===e){if(q===a)supportedTriangles++;if(d===a)supportedTriangles++;}
    }
    const inDomain=origin.every(v=>num(v,-100000,100000))&&heights.every(row=>row.every(v=>v===null||num(v,-100000,100000)));
    const ready=supportedTriangles>0&&inDomain;
    return {...meta(),state:ready?'drafted':'blocked',reason:ready?null:inDomain?'no_supported_triangle':'outside_terrain_domain',
      missing,supportedTriangles,terrain:ready?{origin,stepM:p.step[0],heights}:null};
  }
  return {globals:{reliefSheet:{solve,probe,terrain}}};
}
