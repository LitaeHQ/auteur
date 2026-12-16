// Opaque box proxies -> ordered object-ID coverage. Never a real capture or semantic mask.
import { isProxy } from 'node:util/types';
import { axesFromRotation } from './spatial.mjs';

const tags=['Cryptomatte','object ID','VFX matte','proxy visibility','occlusion pass','depth pass','OpenEXR','compositing'];
const ex='const p=proxyMatte.plan({format:"auteur.proxy-matte/1",size:[64,48],camera:{pos:[0,0,0],rotDeg:[0,0,0],verticalFov:90},boxes:[{name:"Shell",center:[0,3,0],size:[2,1,1]},{name:"Wall",center:[0,6,0],size:[8,1,7]}]}); ';
export const api=[
  {name:'proxyMatte.plan',tags,sig:'proxyMatte.plan({format,size,camera,boxes,samples?,ranks?,witnesses?})',
    returns:'{state:"planned"|"blocked",manifest,size,samples,ranks,witnesses,visualVerified:null,executed:false}',
    summary:'Offline. Plan an occlusion-aware camera pass for supplied opaque oriented boxes, with stable Cryptomatte IDs and optional explicit pixel witness checks. Local export-proxy-matte.mjs writes actual float OpenEXR with ordered ID/coverage pairs and proxy depth. No screenshot or actual render confirmation. See docs/proxy-matte.md.',
    example:ex+'return p;'},
  {name:'proxyMatte.pixel',tags,sig:'proxyMatte.pixel(originalPlan,[[x,y],...])',
    returns:'{state:"modeled",rows:[{pixel,depthM,pairs,ambiguousSubpixels,overflow}],visualVerified:null,executed:false}',
    summary:'Offline. Inspect anti-aliased ranked object or background coverage for up to 32 modeled pixels. Reports unresolved coplanar rays and insufficient rank budgets. Never treats proxy occlusion as real game image evidence.',
    example:ex+'return proxyMatte.pixel(p,[[31,23],[8,8]]);'},
];

const int=(x,a,b)=>Number.isInteger(x)&&x>=a&&x<=b;
const finite=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b;
const label=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_ .:-]{0,47}$/.test(x);
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const sub=(a,b)=>a.map((x,i)=>x-b[i]);
const order=(a,b)=>a<b?-1:a>b?1:0;
const scope={source:'supplied-opaque-oriented-boxes',visualVerified:null,gameVerified:null,executed:false,
  limits:'Pixel samples of virtual opaque boxes only, not mesh/silhouette accuracy, transparency, motion blur, camera capture, or verification of actual objects in game.'};
const hex=n=>n.toString(16).padStart(8,'0');
const rot=(x,n)=>(x<<n)|(x>>>(32-n));

export function matteBits(name) {
  const b=Buffer.from(name,'utf8');
  let h=0,i=0;
  const word=x=>Math.imul(rot(Math.imul(x,0xcc9e2d51),15),0x1b873593);
  for(;i+4<=b.length;i+=4)h=(Math.imul(rot(h^word(b.readUInt32LE(i)),13),5)+0xe6546b64)|0;
  let tail=0;
  for(let j=b.length-1;j>=i;j--)tail=(tail<<8)|b[j];
  if(i<b.length)h^=word(tail);
  h^=b.length;h=Math.imul(h^(h>>>16),0x85ebca6b);h=Math.imul(h^(h>>>13),0xc2b2ae35);h^=h>>>16;
  const exp=(h>>>23)&255;
  if(exp===0||exp===255)h^=1<<23;
  return h>>>0;
}

function rayHit(box,sx,sy,p) {
  let lo=-Infinity,hi=Infinity;
  for(let j=0;j<3;j++){
    const o=box.origin[j],e=box.half[j],u=box.x[j]*sx+box.y[j]*sy+box.z[j];
    if(Math.abs(u)<1e-14){if(o< -e||o>e)return Infinity;continue;}
    const a=(-e-o)/u,b=(e-o)/u;
    lo=Math.max(lo,Math.min(a,b));hi=Math.min(hi,Math.max(a,b));
    if(lo>hi)return Infinity;
  }
  return lo>=p.near&&lo<=p.far?lo:Infinity;
}
function samplePixel(p,x,y) {
  const N=p.samples,N2=N*N,counts=new Map();
  const depths=new Float64Array(p.boxes.length);
  let nearest=Infinity,ambiguous=0;
  for(let j=0;j<N;j++)for(let i=0;i<N;i++){
    const sx=(2*(x+(i+.5)/N)/p.w-1)*p.hfov,sy=(1-2*(y+(j+.5)/N)/p.h)*p.vfov;
    let best=Infinity,owner=-1;
    for(const [k,b] of p.boxes.entries()){
      const z=rayHit(b,sx,sy,p);depths[k]=z;
      if(z<best){best=z;owner=k;}
    }
    const label=owner<0?null:p.boxes[owner].name;
    if(owner>=0&&p.boxes.some((q,k)=>q.name!==label&&depths[k]<=best+1e-6)){
      ambiguous++;continue;
    }
    counts.set(label,1+(counts.get(label)??0));
    nearest=Math.min(nearest,best);
  }
  const pairs=[...counts].sort((a,b)=>b[1]-a[1]||order(a[0]??'',b[0]??''))
    .map(([name,n])=>({name,coverage:n/N2,bits:name===null?0:p.ids.get(name)}));
  return {depthM:nearest===Infinity?null:nearest,pairs,ambiguousSubpixels:ambiguous,overflow:pairs.length>p.ranks};
}

export function install({GtaError}) {
  const saved=new WeakMap();
  const need=(ok,msg)=>{if(!ok)throw new GtaError('proxyMatte: '+msg);};
  function value(o,k){const d=Object.getOwnPropertyDescriptor(o,k);need(d?.enumerable&&Object.hasOwn(d,'value'),'plain own data fields required');return d.value;}
  function rec(o,keys,where){
    need(o&&typeof o==='object'&&!Array.isArray(o)&&!isProxy(o),'expected '+where+' record');
    const p=Object.getPrototypeOf(o), xs=Reflect.ownKeys(o);
    need((p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null)&&xs.every(k=>typeof k==='string'&&keys.includes(k)),
      'invalid '+where+' fields');
    return Object.fromEntries(xs.map(k=>[k,value(o,k)]));
  }
  function list(o,min,max,where){
    need(Array.isArray(o)&&!isProxy(o)&&int(o.length,min,max)&&Reflect.ownKeys(o).length===o.length+1,
      'expected dense bounded '+where+' array');
    return Array.from({length:o.length},(_,i)=>value(o,i));
  }
  function tuple(o,n,lo,hi,where){
    const v=list(o,n,n,where);need(v.every(x=>finite(x,lo,hi)),'invalid '+where+' coordinates');return v;
  }
  function pixel(o,w,h){
    const [x,y]=list(o,2,2,'pixel');need(int(x,0,w-1)&&int(y,0,h-1),'pixel outside image');return [x,y];
  }
  function plan(raw){
    const {format,size,camera,boxes,samples=2,ranks=4,witnesses=[]}
      =rec(raw,['format','size','camera','boxes','samples','ranks','witnesses'],'pass');
    const [w,h]=list(size,2,2,'image size');
    need(format==='auteur.proxy-matte/1'&&int(w,16,1024)&&int(h,16,1024)&&[1,2,4].includes(samples)&&[2,4,6,8].includes(ranks),
      'invalid proxy format, size, samples per axis or rank budget');
    const {pos,rotDeg,verticalFov,nearM=.04,farM=150}=rec(camera,['pos','rotDeg','verticalFov','nearM','farM'],'camera');
    need(finite(verticalFov,15,130)&&finite(nearM,.01,1)&&finite(farM,1,500)&&farM>nearM,'invalid camera FOV or depth limits');
    const origin=tuple(pos,3,-10000,10000,'camera position'),
      cam=axesFromRotation(tuple(rotDeg,3,-360,360,'camera rotation')),vfov=Math.tan(verticalFov*Math.PI/360);
    const ids=new Map(),hashes=new Map(),intersect=[];
    const b=list(boxes,1,32,'boxes').map(o=>{
      const {name,center,size,rotDeg=[0,0,0]}=rec(o,['name','center','size','rotDeg'],'proxy box');
      need(label(name),'invalid stable object label');
      if(!ids.has(name)){
        const key=matteBits(name);
        need(!hashes.has(key),'Cryptomatte label hash collision');
        hashes.set(key,name);ids.set(name,key);
      }
      const axes=axesFromRotation(tuple(rotDeg,3,-360,360,'box rotation')),a=[axes.right,axes.forward,axes.up],
        c=tuple(center,3,-10000,10000,'box center'),half=tuple(size,3,.01,250,'box size').map(x=>x/2);
      const depth=dot(sub(c,origin),cam.forward),edge=a.reduce((s,v,i)=>s+half[i]*Math.abs(dot(v,cam.forward)),0);
      if(depth-edge<nearM&&depth+edge>=nearM)intersect.push(name);
      return {name,half,origin:a.map(v=>dot(sub(origin,c),v)),
        x:a.map(v=>dot(cam.right,v)),y:a.map(v=>dot(cam.up,v)),z:a.map(v=>dot(cam.forward,v)),
        canHit:depth+edge>=nearM&&depth-edge<=farM};
    }).filter(o=>o.canHit);
    need(w*h*samples*samples*Math.max(1,b.length)<=24000000,'raster ray budget exceeded');
    const m={w,h,samples,ranks,boxes:b,near:nearM,far:farM,vfov,hfov:vfov*w/h,ids};
    const base={...scope,state:'planned',size:[w,h],samples,ranks,boxesInDepth:b.length,boxCount:boxes.length,
      manifest:Object.fromEntries([...ids.entries()].sort((a,b)=>order(a[0],b[0])).map(([k,v])=>[k,hex(v)])),witnesses:[]};
    if(intersect.length)return {...base,state:'blocked',reason:'proxy-crosses-camera-near-plane',nearPlaneObjects:[...new Set(intersect)]};
    const ws=list(witnesses,0,24,'witnesses').map(o=>{
      const {pixel:pix,name,coverage}=rec(o,['pixel','name','coverage'],'pixel witness');
      const p=pixel(pix,w,h),[lo,hi]=tuple(coverage,2,0,1,'coverage band');
      need((name===null||ids.has(name))&&lo<=hi,'witness references unsupported name or invalid coverage band');
      const r=samplePixel(m,...p),v=r.pairs.find(x=>x.name===name)?.coverage??0;
      return {pixel:p,name,coverage:v,tolerance:[lo,hi],within:!r.ambiguousSubpixels&&!r.overflow&&v>=lo&&v<=hi};
    });
    const answer={...base,witnesses:ws};
    if(ws.some(x=>!x.within))return {...answer,state:'blocked',reason:'pixel-coverage-witness-mismatch'};
    saved.set(answer,m);
    return answer;
  }
  function get(p){const x=saved.get(p);need(x,'use the original successful proxy matte plan');return x;}
  function map(p,pts){
    const q=get(p);
    return {...scope,state:'modeled',rows:list(pts,1,32,'sample pixels').map(x=>{
      const xy=pixel(x,q.w,q.h),r=samplePixel(q,...xy);
      return {...r,pixel:xy,pairs:r.pairs.map(({bits,...p})=>({...p,hexId:hex(bits)}))};
    })};
  }
  function sampler(r){
    const x=get(r);
    return {width:x.w,height:x.h,ranks:x.ranks,at:(a,b)=>samplePixel(x,a,b)};
  }
  return {globals:{proxyMatte:{plan,pixel:map}},sampler};
}
