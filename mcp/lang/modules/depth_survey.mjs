// Connected depth evidence from supplied calibrated pinholes, not a world query.
import {isProxy} from 'node:util/types';
import {createHash} from 'node:crypto';
import {crc32,deflateSync,inflateSync} from 'node:zlib';
import {axesFromRotation} from './spatial.mjs';

const tags=['depth survey','plane discovery','stage geometry','axial depth','surface patches','occlusion evidence','offline'];
export const api=[{
  name:'depthSurvey.solve',
  sig:'depthSurvey.solve({reference,witnesses,maxPlanes?,minPixels?,normalTolDeg?,planeTolM?,witnessTolM?,maxDepthJumpM?,maxDepthJumpFrac?,minBaselineM?,minWitnessAngleDeg?})',
  returns:'{state,patches,counts,evidenceImage,executed:false,visualConfirmed:null,worldClearance:null}',
  required:['state','patches','counts','evidenceImage','executed','visualConfirmed'],
  tags,
  summary:'Offline: find connected approximately planar regions in a supplied axial-depth raster and recheck each sample against displaced withheld depth views. Distinguish foreground occlusion from inconsistent depth, leave holes explicit, and expose checked patches only. No acquisition or collision claim. See docs/depth-survey.md.',
  example:'return depthSurvey.solve({reference:{view,depth16le,unitM:.001},witnesses:[heldOutDepthView]})',
},{
  name:'depthSurvey.patch',
  sig:'depthSurvey.patch(original,patchID,{offset?,limit?}={})',
  returns:'{state,patch,triangles,vertices,offset,total,next,executed:false,worldClearance:null}',
  required:['state','patch','triangles','vertices','executed','worldClearance'],
  tags,
  summary:'Read a bounded page of measured world triangles only where all vertices survived independent witness views and belong to that same planar component. No extrapolation across depth discontinuities or holes.',
  example:'const p=depthSurvey.solve(spec);return depthSurvey.patch(p,"P1",{limit:8})',
},{
  name:'depthSurvey.point',
  sig:'depthSurvey.point(original,[[x,y],...])',
  returns:'{state,points:[{pixel,status,point?,patch?}],executed:false,visualConfirmed:null}',
  required:['state','points','executed','visualConfirmed'],
  tags,
  summary:'Read exact reference sample coordinates and patch affiliation, or why that pixel is unavailable as checked geometry.',
  example:'const p=depthSurvey.solve(spec);return depthSurvey.point(p,[[12,10]])',
}];

const meta=()=>({source:'supplied-calibrated-axial-depth-and-held-out-views',executed:false,visualConfirmed:null,worldClearance:null});
const num=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const int=(n,a,b)=>Number.isInteger(n)&&n>=a&&n<=b;
const pref=Buffer.from('89504e470d0a1a0a','hex'),pi=Math.PI,Q=65535,maxPix=16000,maxText=3*1024*1024,maxAttachments=12,maxOutput=8*1024*1024;
const R=x=>Number(x.toFixed(7));
const RV=a=>a.map(R);
const dot=(a,b)=>a.reduce((n,x,i)=>n+x*b[i],0);
const norm=x=>Math.hypot(...x);
const mul=(a,n)=>a.map(v=>v*n);
const add=(a,b)=>a.map((v,i)=>v+b[i]);
const sub=(a,b)=>a.map((v,i)=>v-b[i]);
const unit=x=>mul(x,1/norm(x));
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const legend=Object.freeze({invalid_depth:'535868',unreliable_neighborhood:'4f6984',small_region:'657655',
  region_budget:'685b7d',nonplanar:'b47b50',no_independent_witness:'858f58',occluded_in_witness:'476780',
  witness_conflict:'c34972',weak_patch:'9a7969',witnessed:'e2ecd9'});
const classes=Object.keys(legend),codes=Object.fromEntries(classes.map((q,i)=>[q,i]));
const colors=classes.map(q=>Buffer.from(legend[q],'hex'));
const regionRGB=['e2ecd9','7ed4b9','c4b2ef','f1d995','8ec4ef','c4df91'].map(q=>Buffer.from(q,'hex'));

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
function vec(v,d,cap,need,name){
  const n=list(v,d,d,need,name);
  need(n.every(x=>num(x,-cap,cap)),'unbounded '+name);return n;
}
function chunk(t,d){
  const b=Buffer.alloc(d.length+12);
  b.writeUInt32BE(d.length);b.write(t,4,4,'ascii');d.copy(b,8);
  b.writeUInt32BE(crc32(b.subarray(4,-4)),b.length-4);return b;
}
function png(w,h,b){
  const stride=w*3,rows=Buffer.alloc(h*(stride+1)),ih=Buffer.alloc(13);
  ih.writeUInt32BE(w);ih.writeUInt32BE(h,4);ih[8]=8;ih[9]=2;
  for(let y=0;y<h;y++)b.copy(rows,y*(stride+1)+1,y*stride,(y+1)*stride);
  return Buffer.concat([pref,chunk('IHDR',ih),chunk('sRGB',Buffer.from([0])),chunk('IDAT',deflateSync(rows)),
    chunk('IEND',Buffer.alloc(0))]).toString('base64');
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
    need(++nChunks<=2048&&e<=bytes.length&&crc32(bytes.subarray(i+4,e-4))===bytes.readUInt32BE(e-4),'invalid depth PNG chunk');
    need(i!==8||t==='IHDR','missing first PNG header');
    if(t==='IHDR'){
      need(i===8&&n===13&&p.readUInt32BE(0)===w&&p.readUInt32BE(4)===h&&p[8]===16&&p[9]===6&&
        p[10]===0&&p[11]===0&&p[12]===0,'need noninterlaced RGBA16 depth data PNG');
    }else if(t==='IDAT'){
      need(!after,'noncontiguous PNG data');parts.push(p);
    }else if(t==='IEND'){
      need(n===0&&e===bytes.length,'invalid PNG ending');ended=true;break;
    }else {
      need(['pHYs','tEXt','zTXt','iTXt','tIME'].includes(t),'depth PNG must not have color profile, gamma, palette or animation');
      if(parts.length)after=true;
    }
    i=e;
  }
  need(parts.length&&ended,'incomplete depth PNG');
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
  const out=Buffer.alloc(w*h*2);
  for(let i=0;i<w*h;i++){
    const at=i*8;
    if(b.readUInt16BE(at+6)!==Q)continue;
    const k=b.readUInt16BE(at);
    need(b.readUInt16BE(at+2)===k&&b.readUInt16BE(at+4)===k,'depth data PNG RGB words must match');
    out.writeUInt16LE(k,i*2);
  }
  return out;
}
function view(raw,need){
  const q=rec(raw,['pos','rotDeg','imageSize','fov','intrinsics','clipDepthM'],6,need,'calibrated view');
  const pos=vec(q.pos,3,100000,need,'view position'),rot=vec(q.rotDeg,3,3600,need,'view rotation'),
    [w,h]=list(q.imageSize,2,2,need,'view image size'),clip=list(q.clipDepthM??[.05,500],2,2,need,'axial clip range');
  need(int(w,8,192)&&int(h,8,192)&&w*h<=maxPix&&(q.fov===undefined)!==(q.intrinsics===undefined)&&
    num(clip[0],.02,10)&&num(clip[1],clip[0]+.1,1500),'invalid dimensions, axial clip range, or calibration inputs');
  let fx,fy,cx,cy;
  if(q.intrinsics===undefined){
    need(num(q.fov,8,145),'invalid vertical FOV');
    fx=fy=h/(2*Math.tan(q.fov*pi/360));cx=w/2;cy=h/2;
  }else{
    [fx,fy,cx,cy]=list(q.intrinsics,4,4,need,'view intrinsics');
    need(num(fx,5,6000)&&num(fy,5,6000)&&num(cx,-w,2*w)&&num(cy,-h,2*h),'invalid [fx,fy,cx,cy]');
  }
  return {...axesFromRotation(rot),pos,w,h,fx,fy,cx,cy,near:clip[0],far:clip[1]};
}
function source(raw,s,need,budget){
  const a=rec(raw,['view','unitM','depth16le','png','image'],5,need,'calibrated depth source'),
    v=view(a.view,need),keys=['depth16le','png','image'].filter(k=>Object.hasOwn(a,k)),k=keys[0],unitM=a.unitM??.001;
  need(keys.length===1&&num(unitM,.0001,.05),'supply one depth raster and valid unitM');
  need(k!=='image'||int(a.image,1,s.images.length)&&s.images[a.image-1]?.mimeType==='image/png','invalid current PNG attachment');
  const z=k==='image'?s.images[a.image-1].data:a[k];
  need(typeof z==='string'&&z.length&&z.length%4===0&&(budget.left-=z.length)>=0&&/^[A-Za-z0-9+/]+={0,2}$/.test(z),
    'invalid base64 or depth raster size exceeded');
  const rawData=Buffer.from(z,'base64');
  need(rawData.length&&rawData.toString('base64')===z,'noncanonical depth data');
  if(k==='depth16le')need(rawData.length===v.w*v.h*2,'raw depth data does not match the declared raster');
  const bytes=k==='depth16le'?rawData:unpack(rawData,v.w,v.h,need);
  const zMap=Float64Array.from({length:v.w*v.h},(_,i)=>{
    const inMetres=bytes.readUInt16LE(i*2)*unitM;
    return inMetres>=v.near&&inMetres<=v.far?inMetres:0;
  });
  const sha=createHash('sha256').update(bytes).digest('hex');
  return {...v,zMap,sha,unitM};
}
function direction(c,x,y){return add(c.forward,add(mul(c.right,(x-c.cx)/c.fx),mul(c.up,(c.cy-y)/c.fy)));}
function unproject(c,i){
  const z=c.zMap[i];if(!z)return null;
  return add(c.pos,mul(direction(c,i%c.w+.5,Math.floor(i/c.w)+.5),z));
}
function project(c,q){
  const d=sub(q,c.pos),f=dot(d,c.forward);
  if(f<c.near||f>c.far)return null;
  const x=c.cx+c.fx*dot(d,c.right)/f,y=c.cy-c.fy*dot(d,c.up)/f;
  return x>=0&&x<c.w&&y>=0&&y<c.h?[x,y,f]:null;
}
function indices(i,w,h){
  const x=i%w,y=Math.floor(i/w);
  return [x>0?i-1:-1,x+1<w?i+1:-1,y>0?i-w:-1,y+1<h?i+w:-1];
}
function jump(p,z,d){return Math.abs(z-d)<=p.maxDepthJumpM+p.maxDepthJumpFrac*Math.min(z,d);}
function gradients(p) {
  const q=p.ref,pts=Array.from(q.zMap,(_,i)=>unproject(q,i)),N=Array(pts.length),status=new Uint8Array(pts.length);
  for(let i=0;i<pts.length;i++){
    if(!pts[i]){status[i]=codes.invalid_depth;continue;}
    const idx=indices(i,q.w,q.h);
    if(idx.some(k=>k<0||!pts[k]||!jump(p,q.zMap[i],q.zMap[k]))){status[i]=codes.unreliable_neighborhood;continue;}
    const n=cross(sub(pts[idx[1]],pts[idx[0]]),sub(pts[idx[3]],pts[idx[2]])),l=norm(n);
    if(l<1e-10){status[i]=codes.unreliable_neighborhood;continue;}
    const U=mul(n,(dot(n,sub(q.pos,pts[i]))<0?-1:1)/l);
    // Extremely grazing reference normals are not a conditioned piece of stage geometry.
    if(dot(U,unit(sub(q.pos,pts[i])))<.15){status[i]=codes.unreliable_neighborhood;continue;}
    N[i]=U;
  }
  return {pts,N,status,group:new Int32Array(pts.length).fill(-1)};
}
function cluster(p,g){
  const {w,h,zMap}=p.ref,cos=Math.cos(p.normalTolDeg*pi/180),regions=[];
  for(let i=0;i<g.pts.length;i++){
    if(!g.N[i]||g.group[i]>=0)continue;
    const J=regions.length,component=[i];
    g.group[i]=J;
    const seed=g.pts[i],normal=g.N[i];
    for(let k=0;k<component.length;k++){
      const a=component[k];
      for(const b of indices(a,w,h)){
        if(b<0||!g.N[b]||g.group[b]>=0||!jump(p,zMap[a],zMap[b]))continue;
        if(dot(normal,g.N[b])<cos||Math.abs(dot(normal,sub(g.pts[b],seed)))>p.planeTolM)continue;
        g.group[b]=J;component.push(b);
      }
    }
    const N=unit(component.map(q=>g.N[q]).reduce(add,[0,0,0]));
    const P=add(seed,mul(component.map(q=>sub(g.pts[q],seed)).reduce(add,[0,0,0]),1/component.length));
    const worst=Math.max(...component.map(j=>Math.abs(dot(N,sub(g.pts[j],P)))));
    regions.push({key:J,component,N,P,worst});
  }
  return regions.sort((a,b)=>b.component.length-a.component.length||a.key-b.key);
}
function checkWitnesses(p,g,region,i) {
  const X=g.pts[i],{P,N}=region,r=p.ref;
  let confirmed=0,nearer=false,against=false,maxError=0;
  for(const w of p.witnesses){
    const a=unit(sub(X,w.pos)),b=unit(sub(X,r.pos));
    if(norm(cross(a,b))<p.minWitnessSin||Math.abs(dot(N,a))<.15)continue;
    const q=project(w,X);
    if(!q)continue;
    const x=Math.floor(q[0]),y=Math.floor(q[1]),z=w.zMap[y*w.w+x];
    if(!z)continue;
    const c=direction(w,x+.5,y+.5),n=dot(c,N);
    if(Math.abs(n)<.12)continue;
    const expected=dot(sub(P,w.pos),N)/n;
    if(expected<w.near||expected>w.far)continue;
    const onPlane=add(w.pos,mul(c,expected)),back=project(r,onPlane);
    if(!back||Math.hypot(back[0]-(i%r.w+.5),back[1]-(Math.floor(i/r.w)+.5))>1.6||
      g.group[Math.floor(back[1])*r.w+Math.floor(back[0])]!==region.key)continue;
    const e=z-expected,tol=p.witnessTolM+(r.unitM+w.unitM)*.5;
    if(e>tol)against=true;
    else if(e<-tol)nearer=true;
    else {confirmed++;maxError=Math.max(maxError,Math.abs(e));}
  }
  if(against)return {state:codes.witness_conflict,confirmed:0};
  if(confirmed)return {state:codes.witnessed,confirmed,maxError};
  return {state:nearer?codes.occluded_in_witness:codes.no_independent_witness,confirmed:0};
}
function triangles(p,g,r,verified,limit){
  const {w,h}=p.ref,out=[];
  const pointOK=i=>g.status[i]===codes.witnessed&&g.group[i]===r.key&&verified.has(i);
  for(let y=0;y<h-1;y++)for(let x=0;x<w-1;x++){
    const a=y*w+x,b=a+1,d=a+w,e=d+1;
    for(const t of [[a,b,e],[a,e,d]]){
      if(!t.every(pointOK)||t.some((q,i)=>t.slice(i+1).some(l=>!jump(p,p.ref.zMap[q],p.ref.zMap[l]))))continue;
      let [u,v,z]=t.map(i=>g.pts[i]);
      const n=cross(sub(v,u),sub(z,u)),area=norm(n)*.5;
      if(area<1e-10)continue;
      const order=dot(n,r.N)<0?[t[0],t[2],t[1]]:t;
      out.push({idx:order,area});
      if(limit&&out.length>limit)return out;
    }
  }
  return out;
}
function attach(s,items) {
  if(s.images.length+items.length>maxAttachments||s.images.reduce((n,q)=>n+Math.ceil((q.data?.length??0)*.75),0)+
      items.reduce((n,q)=>n+Math.ceil(q.data.length*.75),0)>maxOutput)return null;
  const ids=[];
  for(const q of items){s.images.push({...q,mimeType:'image/png',via:'supplied-depth-survey'});ids.push(s.images.length);}
  return ids;
}

export function install({GtaError,E,s}) {
  const need=(x,msg)=>{if(!x)throw new GtaError('depthSurvey: '+msg);};
  const originals=new WeakMap(),session=()=>E?.als?.getStore?.()??s;
  function solve(raw){
    const q=rec(raw,['reference','witnesses','maxPlanes','minPixels','normalTolDeg','planeTolM','witnessTolM','maxDepthJumpM',
      'maxDepthJumpFrac','minBaselineM','minWitnessAngleDeg'],11,need,'survey');
    const {maxPlanes=6,minPixels=16,normalTolDeg=11,planeTolM=.04,witnessTolM=.045,maxDepthJumpM=.15,maxDepthJumpFrac=.025,
      minBaselineM=.05,minWitnessAngleDeg=.4}=q,budget={left:maxText};
    need(int(maxPlanes,1,6)&&int(minPixels,8,256)&&num(normalTolDeg,3,28)&&num(planeTolM,.003,.2)&&num(witnessTolM,.003,.25)&&
      num(maxDepthJumpM,.01,.5)&&num(maxDepthJumpFrac,0,.12)&&num(minBaselineM,.01,8)&&num(minWitnessAngleDeg,.1,10),'invalid patch or evidence guard');
    const ref=source(q.reference,s,need,budget),extra=list(q.witnesses,1,2,need,'withheld views').map(a=>source(a,s,need,budget));
    const witness=extra.filter(v=>norm(sub(v.pos,ref.pos))>=minBaselineM&&v.sha!==ref.sha&&
      extra.filter(q=>q!==v).every(q=>q.sha!==v.sha&&norm(sub(q.pos,v.pos))>=minBaselineM));
    const base={...meta(),size:[ref.w,ref.h],legend,independentViewCandidates:witness.length};
    if(!witness.length)return {...base,state:'blocked',issues:['no_independent_displaced_depth_map'],counts:null,patches:[],evidenceImage:null};
    const p={ref,witnesses:witness,maxPlanes,minPixels,normalTolDeg,planeTolM,witnessTolM,maxDepthJumpM,maxDepthJumpFrac,
      minWitnessSin:Math.sin(minWitnessAngleDeg*pi/180)};
    const g=gradients(p),regions=cluster(p,g),patches=[],map=new Map(),W=new Uint8Array(g.pts.length),owner=new Uint8Array(g.pts.length);
    let used=0;
    for(const r of regions){
      let reject=r.component.length<minPixels?codes.small_region:r.worst>planeTolM?codes.nonplanar:
        used>=maxPlanes?codes.region_budget:null;
      if(reject!==null){for(const i of r.component)g.status[i]=reject;continue;}
      used++;
      const supported=new Set();let maxErr=0,occluded=0,conflict=0;
      for(const i of r.component){
        const q=checkWitnesses(p,g,r,i);
        g.status[i]=q.state;W[i]=q.confirmed;
        if(q.confirmed){supported.add(i);maxErr=Math.max(maxErr,q.maxError);}
        if(q.state===codes.occluded_in_witness)occluded++;
        if(q.state===codes.witness_conflict)conflict++;
      }
      const tr=triangles(p,g,r,supported);
      if(supported.size<minPixels||!tr.length){
        for(const i of supported)g.status[i]=codes.weak_patch;
        continue;
      }
      const id='P'+(patches.length+1),area=tr.reduce((n,q)=>n+q.area,0);
      for(const i of supported)owner[i]=patches.length+1;
      const kind=Math.abs(r.N[2])>.9659?'near_horizontal':Math.abs(r.N[2])<.2588?'near_vertical':'sloped';
      const box=[0,1,2].map(k=>{
        const values=[...supported].map(i=>g.pts[i][k]);return [Math.min(...values),Math.max(...values)].map(R);
      });
      patches.push({id,kind,normal:RV(r.N),center:RV(r.P),worldBounds:box,points:supported.size,candidates:r.component.length,
        triangles:tr.length,sampledTriangleAreaM2:R(area),maxPlaneErrorM:R(r.worst),maxWitnessErrorM:R(maxErr),occluded,conflict});
      map.set(id,{tr,supported});
    }
    const counts=Object.fromEntries(classes.map(k=>[k,0])),D=Buffer.alloc(ref.w*ref.h*3);
    for(let i=0;i<g.status.length;i++){
      const k=g.status[i];counts[classes[k]]++;
      (owner[i]?regionRGB[owner[i]-1]:colors[k]).copy(D,i*3);
    }
    const im=attach(s,[{data:png(ref.w,ref.h,D),note:'Checked depth-patch owners and rejected sample classes. Not game footage or clearance.'}]);
    if(!im)return {...base,state:'blocked',issues:['attachment_budget'],counts,patches,evidenceImage:null};
    const v={...base,state:!patches.length?'blocked':counts.witnessed===ref.w*ref.h?'surveyed':'partial',
      issues:patches.length?[]:['no_independently_supported_patch'],counts,patches,
      patchColors:regionRGB.slice(0,patches.length).map(q=>q.toString('hex')),evidenceImage:im[0]};
    originals.set(v,{session:session(),p,g,W,owner,map});return v;
  }
  function model(p){
    const a=p&&originals.get(p);
    need(a&&a.session===session(),'use the original depth survey from this script');return a;
  }
  function patch(receipt,id,options={}){
    const a=model(receipt),m=a.map.get(id),q=rec(options,['offset','limit'],2,need,'triangle page'),
      {offset=0,limit=8}=q;
    need(m&&int(offset,0,m.tr.length)&&int(limit,1,24),'unknown witnessed patch or invalid triangle page');
    const t=m.tr.slice(offset,offset+limit),ids=[],lookup=new Map(),vertices=[];
    const triangles=t.map(row=>row.idx.map(i=>{
      if(!lookup.has(i)){lookup.set(i,ids.length);ids.push(i);vertices.push(RV(a.g.pts[i]));}
      return lookup.get(i);
    }));
    return {...meta(),state:'reported',patch:id,offset,total:m.tr.length,next:offset+t.length<m.tr.length?offset+t.length:null,vertices,triangles};
  }
  function point(receipt,raw){
    const a=model(receipt),{w,h}=a.p.ref;
    const points=list(raw,1,8,need,'probe pixels').map(q=>{
      const pixel=list(q,2,2,need,'probe pixel'),[x,y]=pixel;
      need(int(x,0,w-1)&&int(y,0,h-1),'probe outside reference frame');
      const i=y*w+x,status=classes[a.g.status[i]],patch=a.owner[i]?'P'+a.owner[i]:null;
      return {pixel,status,patch,point:patch?RV(a.g.pts[i]):null,independentWitnesses:patch?a.W[i]:0};
    });
    return {...meta(),state:'sampled',points};
  }
  return {globals:{depthSurvey:{solve,patch,point}}};
}
