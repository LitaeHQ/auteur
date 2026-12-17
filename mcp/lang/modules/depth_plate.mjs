// Reproject explicitly supplied RGB and optical-axis depth into an authored virtual camera.
import {isProxy} from 'node:util/types';
import {crc32,deflateSync} from 'node:zlib';
import {axesFromRotation,toLocal,toWorld} from './spatial.mjs';

const tags=['depth plate','novel view','2.5d camera','rgb depth','parallax','disocclusion','depth buffer','view synthesis'];
export const api=[
  {name:'depthPlate.render',sig:'depthPlate.render({sources,target,maxJumpM?,maxJumpFrac?,maxEdgePx?,depthTieM?,maxColorDiff?,attach?})',
    returns:'{state:"rendered"|"partial"|"unresolved"|"blocked",reason?,review?,visualConfirmed:null}',
    required:['state','source','visualConfirmed'],tags,
    example:'return depthPlate.render({sources:{left:{view:leftCamera,rgb8:leftRGB,depth16le:leftDepth},right:{view:rightCamera,rgb8:rightRGB,depth16le:rightDepth}},target:virtualCamera})',
    summary:'Offline. Renders a new pinhole view from bounded supplied RGB8 and axial-depth grids with depth-discontinuity checks, perspective-correct interpolation, inter-source depth/colour disagreements and transparent holes. See docs/depth-plate.md.'},
  {name:'depthPlate.pick',sig:'depthPlate.pick(original,[xIndex,yIndex])',
    returns:'{state:"owned"|"uncovered"|"conflict",id?,sourcePx?,depthM?,world?,visualConfirmed:null}',
    required:['state','source','visualConfirmed'],tags,
    example:'const r=depthPlate.render(spec);return depthPlate.pick(r,[12,8])',
    summary:'Offline. Read which supplied view and interpolated source position supports an output pixel center, or report a hole/conflict without inventing scene depth.'}
];
const flags={source:'supplied-rgb-axial-depth',executed:false,visualConfirmed:null,runtimeCamera:null,
  limits:'Ideal calibrated pinhole, explicitly supplied RGB and axial depth, static opaque grid-mesh patches only. No acquisition, inferred depth, dynamic or view-dependent media, hole fill or game evidence.'};
const own=(x,k)=>Object.getOwnPropertyDescriptor(x,k),data=d=>d&&Object.hasOwn(d,'value');
const arr=(x,a,b)=>!isProxy(x)&&Array.isArray(x)&&x.length>=a&&x.length<=b&&
  Array.from({length:x.length},(_,i)=>own(x,i)).every(data);
const copy=x=>Array.from({length:x.length},(_,i)=>own(x,i).value);
const num=(x,lo,hi)=>Number.isFinite(x)&&lo<=x&&x<=hi;
const tuple=(x,n,lo,hi)=>arr(x,n,n)&&copy(x).every(a=>num(a,lo,hi));
const nm=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,31}$/i.test(x)&&!(x in Object.prototype)&&x!=='then';
const rad=Math.PI/180,eps=1e-8,MAXWORK=75e5;
const linear=Array.from({length:256},(_,i)=>i/255<=.04045?i/255/12.92:((i/255+.055)/1.055)**2.4);
const srgb=x=>Math.round(255*Math.max(0,Math.min(1,x<=.0031308?12.92*x:1.055*x**(1/2.4)-.055)));
const sides=[[[0,1,2],[0,2,3]],[[0,1,3],[1,2,3]]];
function unproject(c,x,y,depth){
  return toWorld(c,[(x-c.cx)*depth/c.fx,depth,(c.cy-y)*depth/c.fy]);
}
function project(c,[x,d,z]){
  if(d<c.near||d>c.far)return null;
  return {x:c.cx+c.fx*x/d,y:c.cy-c.fy*z/d,z:d,inv:1/d};
}
function cross(a,b,x,y){return (b.x-a.x)*(y-a.y)-(b.y-a.y)*(x-a.x);}
export function encodeDepthRGBA(w,h,rgba,label='AUTEUR OFFLINE DEPTH-PLATE SYNTHESIS FROM SUPPLIED PIXELS; NOT GAME CAPTURE.'){
  function chunk(type,bytes){
    const b=Buffer.alloc(bytes.length+12);
    b.writeUInt32BE(bytes.length);b.write(type,4);bytes.copy(b,8);
    b.writeUInt32BE(crc32(b.subarray(4,-4)),b.length-4);return b;
  }
  const header=Buffer.alloc(13),row=w*4,scan=Buffer.alloc((row+1)*h);
  header.writeUInt32BE(w);header.writeUInt32BE(h,4);header[8]=8;header[9]=6;
  for(let y=0;y<h;y++)rgba.copy(scan,y*(row+1)+1,y*row,(y+1)*row);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),chunk('sRGB',Buffer.from([0])),chunk('tEXt',
    Buffer.from('Comment\x00'+label)),
    chunk('IDAT',deflateSync(scan)),chunk('IEND',Buffer.alloc(0))]);
}
export function rasterizeDepthSource(s,target,config,work){
  const count=target.w*target.h,depth=new Float64Array(count).fill(Infinity),
    rgb=new Uint8Array(count*3),sampleUV=new Float64Array(count*2),surface=new Uint8Array(count),points=[];
  const stats={validVertices:0,triangles:0,depthOrSurfaceRejectedCells:0,degenerateOrStretched:0,backfaceRejected:0,targetClipped:0,
    sampleCandidates:0,uniqueSamples:0};
  for(let y=0;y<s.view.h;y++)for(let x=0;x<s.view.w;x++){
    const i=y*s.view.w+x,axial=s.depth.readUInt16LE(i*2)*s.unitM,id=s.surfaces?.[i]??1;
    if(axial<s.view.near||axial>s.view.far||!id){points.push(null);continue;}
    const X=x+.5,Y=y+.5,d=project(target,toLocal(target,unproject(s.view,X,Y,axial)));
    if(d)stats.validVertices++;
    points.push({axial,id,X,Y,d,i});
  }
  function admissible(a){
    if(a.some(x=>x===null)||!a.every(x=>x.id===a[0].id))return false;
    const zs=a.map(x=>x.axial),low=Math.min(...zs),high=Math.max(...zs);
    return high-low<=config.jump+config.frac*low+eps;
  }
  function draw(rows){
    if(!rows.every(x=>x.d)){stats.targetClipped++;return;}
    const [a,b,c]=rows.map(x=>x.d),det=cross(a,b,c.x,c.y);
    // Compare stretch in destination pixels. Never bridge a giant triangle
    // introduced by a near-plane or extremely grazing camera change.
    const maxEdge=Math.max(Math.hypot(a.x-b.x,a.y-b.y),Math.hypot(a.x-c.x,a.y-c.y),Math.hypot(c.x-b.x,c.y-b.y));
    if(det < -eps){stats.backfaceRejected++;return;}
    if(Math.abs(det)<eps||maxEdge>config.edge){stats.degenerateOrStretched++;return;}
    const lx=Math.max(0,Math.ceil(Math.min(a.x,b.x,c.x)-.5-eps)),hx=Math.min(target.w-1,Math.floor(Math.max(a.x,b.x,c.x)-.5+eps)),
      ly=Math.max(0,Math.ceil(Math.min(a.y,b.y,c.y)-.5-eps)),hy=Math.min(target.h-1,Math.floor(Math.max(a.y,b.y,c.y)-.5+eps));
    if(lx>hx||ly>hy){stats.targetClipped++;return;}
    work.used+=(hx-lx+1)*(hy-ly+1);
    if(work.used>MAXWORK){work.exceeded=true;return;}
    stats.triangles++;
    const colors=rows.map(({i})=>[linear[s.rgb[3*i]],linear[s.rgb[3*i+1]],linear[s.rgb[3*i+2]]]);
    for(let y=ly;y<=hy;y++)for(let x=lx;x<=hx;x++){
      const X=x+.5,Y=y+.5,q=cross(b,c,X,Y)/det,r=cross(c,a,X,Y)/det,u=1-q-r;
      if(q<-eps||r<-eps||u<-eps)continue;
      stats.sampleCandidates++;
      const l=q*a.inv,m=r*b.inv,n=u*c.inv,Z=1/(l+m+n),j=y*target.w+x;
      if(Z>depth[j]-eps)continue;
      if(!Number.isFinite(depth[j]))stats.uniqueSamples++;
      depth[j]=Z;surface[j]=rows[0].id;
      for(let d=0;d<3;d++)rgb[j*3+d]=srgb(Z*(l*colors[0][d]+m*colors[1][d]+n*colors[2][d]));
      sampleUV[j*2]=Z*(l*rows[0].X+m*rows[1].X+n*rows[2].X);
      sampleUV[j*2+1]=Z*(l*rows[0].Y+m*rows[1].Y+n*rows[2].Y);
    }
  }
  for(let y=0;y<s.view.h-1&&!work.exceeded;y++)for(let x=0;x<s.view.w-1&&!work.exceeded;x++){
    const i=y*s.view.w+x,j=i+s.view.w,cell=[points[i],points[i+1],points[j+1],points[j]];
    const choices=sides.map(split=>split.map(tri=>tri.map(k=>cell[k])).filter(admissible));
    const jump=[cell[0]&&cell[2]?Math.abs(cell[0].axial-cell[2].axial):Infinity,
      cell[1]&&cell[3]?Math.abs(cell[1].axial-cell[3].axial):Infinity];
    const d=choices[0].length!==choices[1].length?+(choices[1].length>choices[0].length):+(jump[1]<jump[0]);
    if(choices[d].length<2)stats.depthOrSurfaceRejectedCells++;
    for(const a of choices[d]){draw(a);if(work.exceeded)break;}
  }
  return {name:s.name,depth,rgb,sampleUV,surface,stats};
}
function combine(plates,target,config){
  const n=target.w*target.h,RGBA=Buffer.alloc(n*4),owner=new Int8Array(n).fill(-1),
    z=new Float64Array(n),coords=new Float64Array(n*2);
  const counts={owned:0,uncovered:0,conflict:0,compatibleOverlap:0,occludedCandidatePixels:0,recoveredWithoutPrimary:0};
  const sourceOwners=Object.fromEntries(plates.map(p=>[p.name,0]));
  for(let i=0;i<n;i++){
    let best=-1,nearest=Infinity,farther=false,overlap=0;
    for(let k=0;k<plates.length;k++){
      const d=plates[k].depth[i];
      if(d<nearest-eps){nearest=d;best=k;}
    }
    if(best===-1){counts.uncovered++;continue;}
    const min=[255,255,255],max=[0,0,0];
    for(const row of plates){
      if(!Number.isFinite(row.depth[i]))continue;
      if(row.depth[i]-nearest>config.tie+eps){farther=true;continue;}
      overlap++;
      for(let j=0;j<3;j++){const v=row.rgb[i*3+j];min[j]=Math.min(min[j],v);max[j]=Math.max(max[j],v);}
    }
    if(farther)counts.occludedCandidatePixels++;
    if(max.some((v,j)=>v-min[j]>config.colour)){
      counts.conflict++;owner[i]=-2;continue;
    }
    if(overlap>1)counts.compatibleOverlap++;
    if(!Number.isFinite(plates[0].depth[i]))counts.recoveredWithoutPrimary++;
    owner[i]=best;z[i]=nearest;counts.owned++;sourceOwners[plates[best].name]++;
    const w=plates[best];
    [RGBA[4*i],RGBA[4*i+1],RGBA[4*i+2],RGBA[4*i+3]]=[w.rgb[3*i],w.rgb[3*i+1],w.rgb[3*i+2],255];
    [coords[2*i],coords[2*i+1]]=[w.sampleUV[2*i],w.sampleUV[2*i+1]];
  }
  return {RGBA,owner,z,coords,counts,sourceOwners};
}

function fields(x,allowed,label,need) {
  need(x!==null&&typeof x==='object'&&!isProxy(x)&&!Array.isArray(x),label+' needs a plain record');
  const p=Object.getPrototypeOf(x),keys=Reflect.ownKeys(x);
  need((p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null)&&keys.every(k=>
    typeof k==='string'&&(!allowed||allowed.includes(k))&&data(own(x,k))),label+' needs own data fields and no unexpected keys');
  return Object.fromEntries(keys.map(k=>[k,own(x,k).value]));
}
function vec(v,n,lo,hi,label,need){
  need(tuple(v,n,lo,hi),label+' needs '+n+' bounded numbers');return copy(v);
}
export function parseDepthCamera(input,need){
  const x=fields(input,['pos','rotDeg','imageSize','fov','intrinsics','clipDepthM'],'camera',need),
    pos=vec(x.pos,3,-10000,10000,'camera position',need),rot=vec(x.rotDeg,3,-360,360,'camera rotation',need),
    [w,h]=vec(x.imageSize,2,8,320,'imageSize',need),[near,far]=vec(x.clipDepthM??[.05,500],2,.01,1000,'clipDepthM',need);
  need(Number.isInteger(w)&&Number.isInteger(h)&&w*h<=76800&&near<far&&
    (x.fov!==undefined)!==(x.intrinsics!==undefined),'invalid raster, clipping or use of both fov and intrinsics');
  let fx,fy,cx,cy;
  if(x.intrinsics!==undefined){
    [fx,fy,cx,cy]=vec(x.intrinsics,4,-640,2000,'intrinsics',need);
    need(num(fx,5,2000)&&num(fy,5,2000)&&num(cx,-w,2*w)&&num(cy,-h,2*h),'invalid pinhole intrinsics');
  }else{
    need(num(x.fov,8,130),'vertical fov outside 8..130°');
    fx=fy=h/(2*Math.tan(x.fov*rad/2));cx=w/2;cy=h/2;
  }
  return {pos,...axesFromRotation(rot),w,h,fx,fy,cx,cy,near,far};
}

export function install({GtaError,s}) {
  const saved=new WeakMap(),need=(ok,why)=>{if(!ok)throw new GtaError('depthPlate: '+why);};
  function bytes(input,n,label){
    need(typeof input==='string'&&input.length===4*Math.ceil(n/3)&&/^[A-Za-z0-9+/]+={0,2}$/.test(input),
      label+' needs canonical base64 for the complete declared raster');
    const b=Buffer.from(input,'base64');
    need(b.length===n&&b.toString('base64')===input,label+' byte count or encoding mismatch');return b;
  }
  function render(input){
    const q=fields(input,['sources','target','maxJumpM','maxJumpFrac','maxEdgePx','depthTieM','maxColorDiff','attach'],'render',need),
      target=parseDepthCamera(q.target,need),raw=fields(q.sources,null,'sources',need),names=Object.keys(raw);
    need(num(names.length,1,3)&&names.every(nm)&&new Set(names.map(x=>x.toLowerCase())).size===names.length,'use 1..3 distinct source IDs');
    const {maxJumpM:jump=.12,maxJumpFrac:frac=.035,maxEdgePx:edge=12,depthTieM:tie=.025,maxColorDiff:colour=20,attach=true}=q;
    need(num(jump,0,10)&&num(frac,0,.4)&&num(edge,1,64)&&num(tie,0,.5)&&Number.isInteger(colour)&&num(colour,0,255)&&typeof attach==='boolean',
      'invalid geometry/consistency bounds or attach switch');
    const cfg={jump,frac,edge,tie,colour};
    let all=0;
    const sources=names.map(name=>{
      const x=fields(raw[name],['view','rgb8','depth16le','unitM','surface8'],name+' source',need),view=parseDepthCamera(x.view,need),n=view.w*view.h;
      all+=n;need(all<=130000,'too many supplied source samples');
      const unitM=x.unitM??.001;
      need(num(unitM,.0001,.05),'depth unitM must be .0001..05 m');
      return {name,view,unitM,rgb:bytes(x.rgb8,n*3,'rgb8'),depth:bytes(x.depth16le,n*2,'depth16le'),
        surfaces:x.surface8===undefined?null:bytes(x.surface8,n,'surface8')};
    });
    const plates=[],work={used:0,exceeded:false};
    for(const src of sources){
      const o=rasterizeDepthSource(src,target,cfg,work);
      if(work.exceeded)return {...flags,state:'blocked',reason:'raster-work-budget',testedSamples:work.used};
      plates.push(o);
    }
    const a=combine(plates,target,cfg);
    let image=null,issue=null;
    if(attach){
      need(Array.isArray(s?.images),'image attachment unavailable');
      const data=encodeDepthRGBA(target.w,target.h,a.RGBA).toString('base64');
      if(s.images.length>=12)issue='attachment_count_budget';
      else if(s.images.reduce((n,x)=>n+(x.data?.length??0),0)+data.length>8*1024*1024)issue='attachment_bytes_budget';
      else{
        s.images.push({data,mimeType:'image/png',via:'supplied-proxy',note:'OFFLINE RGB/AXIAL DEPTH SYNTHESIS from supplied data, not game capture.'});
        image=s.images.length;
      }
    }
    const out={...flags,state:a.counts.owned===target.w*target.h?'rendered':a.counts.owned?'partial':'unresolved',
      review:{image,issue,width:target.w,height:target.h,counts:a.counts,sourceOwners:a.sourceOwners,
        sources:plates.map(p=>({name:p.name,stats:p.stats})),work:work.used,
        alpha:'transparent for both uncovered and conflicting pixels; use pick to distinguish'}};
    saved.set(out,{target,names,owner:a.owner,z:a.z,coords:a.coords});return out;
  }
  function pick(p,input){
    const a=saved.get(p);
    need(a,'expected original depth plate result');
    const [x,y]=vec(input,2,0,320,'pixel index',need);
    need(Number.isInteger(x)&&Number.isInteger(y)&&x<a.target.w&&y<a.target.h,'pixel index outside target viewport');
    const i=y*a.target.w+x,j=a.owner[i],pixel=[x+.5,y+.5];
    if(j<0)return {...flags,state:j===-1?'uncovered':'conflict',pixel};
    return {...flags,state:'owned',pixel,id:a.names[j],sourcePx:[a.coords[2*i],a.coords[2*i+1]],
      depthM:a.z[i],world:unproject(a.target,...pixel,a.z[i])};
  }
  return {globals:{depthPlate:{render,pick}}};
}
