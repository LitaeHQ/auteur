// Correspondences between actual local proxy-box surface points in two authored views.
import {crc32,deflateSync} from 'node:zlib';
import {isProxy} from 'node:util/types';
import {axesFromRotation,toLocal,toWorld} from './spatial.mjs';

const tags=['optical flow','parallax','surface correspondence','motion vectors','disocclusion','reprojection','occlusion'];
const ex=`const a=flowProxy.compare({
  views:[{pos:[0,0,1],rotDeg:[0,0,0],fov:55},{pos:[.3,0,1],rotDeg:[0,0,0],fov:55}],
  boxes:{sign:{min:[-.5,-.05,-.4],max:[.5,.05,.4],
    from:{pos:[-.25,5,1],rot:[0,0,0]},to:{pos:[.5,5,1],rot:[0,0,10]}},
    wall:{min:[-2,-.1,-1],max:[2,.1,1],from:{pos:[0,8,1],rot:[0,0,0]}}}
});`;
export const api=[{
  name:'flowProxy.compare',sig:'flowProxy.compare({views:[before,after],boxes,width=192,height=108,reverse=true,displayUV=.12,attach=true})',
  returns:'{state:"proxy_rendered",image,viewport,forward,reverse,legend,executed:false,visualConfirmed:null}',
  required:['state','image','forward','reverse','visualConfirmed'],tags,example:ex+'return a',
  summary:'Offline. Track sampled local box surface points between two authored views. Images are diagnostic proxies: matched motion vectors, self-hide, new occlusion, crop and ties are reported separately. Reverse direction probes newly exposed target surfaces. No real optical flow, image input, camera dispatch or game call. See docs/flow-proxy.md.',
},{
  name:'flowProxy.pick',sig:'flowProxy.pick(original,{uv,leg="forward"})',
  returns:'{state,sourceRole?,localPoint?,beforePoint?,afterPoint?,toUV?,vectorUV?,cameraUV?,sceneUV?,blocker?,visualConfirmed:null}',
  required:['state','visualConfirmed'],tags,example:ex+'return flowProxy.pick(a,{uv:[.48,.5]})',
  summary:'Offline. Cast one exact continuous UV ray on the original detached proxy model. Follow its material point and classify destination evidence, optionally separating camera-first motion from residual object motion. No game, actual image or capture called.',
}];

const flags={source:'authored-flow-proxy',visualConfirmed:null,executed:false,runtimeCamera:null,
  limits:'Finite rays through authored opaque boxes, rigid local points, two supplied poses only. Not measured optical flow, live visibility, dynamics, clearances or game/camera control.'};
const own=(x,k)=>Object.getOwnPropertyDescriptor(x,k),data=d=>d&&Object.hasOwn(d,'value');
const copy=x=>Array.from({length:x.length},(_,i)=>own(x,i)?.value);
const num=(x,lo,hi)=>Number.isFinite(x)&&lo<=x&&x<=hi;
const tuple=(x,n,lo,hi)=>!isProxy(x)&&Array.isArray(x)&&x.length===n&&copy(x).every(a=>num(a,lo,hi));
const nm=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,31}$/i.test(x)&&!(x in Object.prototype)&&x!=='then';
const rad=Math.PI/180,near=.05,far=500,pad=14,gap=4;
const d2=(a,b)=>a.map((x,i)=>x-b[i]);
const norm=x=>Math.hypot(...x);
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const round=(x,p=8)=>+x.toFixed(p);
const tieTol=d=>Math.max(1e-7,d*2e-9);
const colorBy={
  'source-empty':[22,29,44],'source-tied':[235,70,226],
  'target-cropped':[243,152,42],'target-depth':[220,68,64],
  'target-self-hidden':[60,95,170],'target-occluded':[35,156,182],
  'target-tied':[183,70,216],'target-unresolved':[244,223,191],
};
const statuses=['matched',...Object.keys(colorBy)];
const glyphs={
  P:[30,17,17,30,16,16,16],R:[30,17,17,30,20,18,17],O:[14,17,17,17,17,17,14],X:[17,17,10,4,10,17,17],
  Y:[17,17,10,4,4,4,4],F:[31,16,16,30,16,16,16],W:[17,17,17,21,21,21,10],D:[30,17,17,17,17,17,30],
  E:[31,16,16,30,16,16,31],V:[17,17,17,17,17,10,4],' ':[0,0,0,0,0,0,0],
};
function png(w,h,rgb) {
  const size=Buffer.alloc(13),stride=w*3,scan=Buffer.alloc((stride+1)*h);
  size.writeUInt32BE(w);size.writeUInt32BE(h,4);size[8]=8;size[9]=2;
  for(let y=0;y<h;y++)rgb.copy(scan,y*(stride+1)+1,y*stride,(y+1)*stride);
  const chunk=(tag,bytes)=>{
    const out=Buffer.alloc(bytes.length+12);
    out.writeUInt32BE(bytes.length);out.write(tag,4);bytes.copy(out,8);
    out.writeUInt32BE(crc32(out.subarray(4,-4)),out.length-4);return out;
  };
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',size),
    chunk('tEXt',Buffer.from('Comment\x00AUTEUR OFFLINE FLOW PROXY; NOT GAME CAPTURE')),
    chunk('IDAT',deflateSync(scan)),chunk('IEND',Buffer.alloc(0))]);
}
function caption(img,W,offset,txt){
  [...txt].forEach((ch,j)=>glyphs[ch].forEach((bits,y)=>{
    for(let x=0;x<5;x++) if(bits&(16>>x)){
      const i=((y+3)*W+offset+j*6+x+4)*3;
      img[i]=238;img[i+1]=235;img[i+2]=208;
    }
  }));
}
function ray(camera,u,v){
  const x=(u-camera.optical[0])*camera.dx,y=(camera.optical[1]-v)*camera.dy;
  return camera.forward.map((k,i)=>k+x*camera.right[i]+y*camera.up[i]);
}
function uv(camera,point){
  const [x,z,y]=toLocal(camera,point);
  if(z<near||z>far)return null;
  return [camera.optical[0]+x/(camera.dx*z),camera.optical[1]-y/(camera.dy*z),z];
}
function build(camera,body){
  const at=toLocal(body.frame,camera.pos);
  return {...body,min:d2(body.min,at),max:d2(body.max,at),basis:[body.frame.right,body.frame.forward,body.frame.up]};
}
function depth(B,d){
  let lo=-Infinity,hi=Infinity;
  for(let i=0;i<3;i++){
    const t=dot(d,B.basis[i]);
    if(Math.abs(t)<1e-12){
      if(B.min[i]>0||B.max[i]<0)return Infinity;
    }else{
      const a=B.min[i]/t,b=B.max[i]/t;
      lo=Math.max(lo,Math.min(a,b));hi=Math.min(hi,Math.max(a,b));
      if(lo>hi)return Infinity;
    }
  }
  if(lo>=near&&lo<=far)return lo;
  return lo<near&&hi>=near&&hi<=far?hi:Infinity;
}
function hits(boxes,d,slot){
  let t=Infinity,first=-1;
  for(let i=0;i<boxes.length;i++){
    slot[i]=depth(boxes[i],d);
    if(slot[i]<t){t=slot[i];first=i;}
  }
  const tied=first>=0&&slot.some((z,i)=>i!==first&&Math.abs(z-t)<=tieTol(t));
  return {t,first,tied};
}
function outcome(geometry,leg,u,readback) {
  const now=geometry.cams[leg],later=geometry.cams[1-leg],src=geometry.bodies[leg],dst=geometry.bodies[1-leg];
  const d=ray(now,...u),s=hits(src,d,readback);
  if(s.first<0)return {state:'source-empty'};
  if(s.tied)return {state:'source-tied',sourceTies:src.filter((_,i)=>Math.abs(readback[i]-s.t)<=tieTol(s.t)).map(b=>b.id)};
  const id=s.first,body=src[id],before=now.pos.map((v,i)=>v+d[i]*s.t),local=toLocal(body.frame,before),
    after=toWorld(dst[id].frame,local),projected=uv(later,after);
  const r={sourceRole:body.id,beforePoint:before,localPoint:local,afterPoint:after,fromUV:[...u]};
  if(!projected)return {...r,state:'target-depth'};
  const [x,y,t]=projected,toUV=[x,y],vectorUV=d2(toUV,u);
  if(x< -1e-10||x>1+1e-10||y< -1e-10||y>1+1e-10)
    return {...r,state:'target-cropped',toUV,vectorUV};
  const b=hits(dst,ray(later,...toUV),readback),q={...r,toUV,vectorUV};
  if(b.first<0||b.t>t+tieTol(t))return {...q,state:'target-unresolved'};
  if(b.tied&&Math.abs(b.t-t)<=tieTol(t))
    return {...q,state:'target-tied',targetTies:dst.filter((_,i)=>Math.abs(readback[i]-b.t)<=tieTol(b.t)).map(B=>B.id)};
  if(b.t<t-tieTol(t)){
    if(b.tied) return {...q,state:'target-occluded',blockerTies:dst.filter((_,i)=>Math.abs(readback[i]-b.t)<=tieTol(b.t)).map(B=>B.id)};
    return {...q,state:b.first===id?'target-self-hidden':'target-occluded',blocker:dst[b.first].id};
  }
  if(b.first!==id)return {...q,state:'target-unresolved'};
  const stationary=uv(later,before);
  return {...q,state:'matched',cameraUV:stationary?d2(stationary.slice(0,2),u):null,
    sceneUV:stationary?d2(toUV,stationary.slice(0,2)):null};
}
function gather(g,leg,display,img,W,w,h,offset) {
  const totals=Object.fromEntries(statuses.map(k=>[k,0])),newRow=()=>({counts:{},sum:[0,0],camera:[0,0],scene:[0,0],n:0,sq:0,peak:0});
  const roleStats=new Map(g.bodies[0].map(b=>[b.id,newRow()])),slot=new Float64Array(g.bodies[0].length);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const target=outcome(g,leg,[(x+.5)/w,(y+.5)/h],slot),{state,sourceRole,vectorUV,cameraUV,sceneUV}=target;
    totals[state]++;
    if(sourceRole){
      const R=roleStats.get(sourceRole);
      R.counts[state]=(R.counts[state]??0)+1;
      if(state==='matched'){
        const speed=norm(vectorUV);
        R.peak=Math.max(R.peak,speed);R.sq+=speed**2;
        for(let i=0;i<2;i++)R.sum[i]+=vectorUV[i];
        if(cameraUV){
          R.n++;
          for(let i=0;i<2;i++){R.camera[i]+=cameraUV[i];R.scene[i]+=sceneUV[i];}
        }
      }
    }
    if(img){
      const rgb=state==='matched'?[...vectorUV.map(n=>128+Math.round(Math.max(-1,Math.min(1,n/display))*114)),128]:colorBy[state];
      const i=((y+pad)*W+x+offset)*3;
      img[i]=rgb[0];img[i+1]=rgb[1];img[i+2]=rgb[2];
    }
  }
  const roles=[...roleStats].map(([id,S])=>{
    const n=S.counts.matched??0,mean=(s,k)=>s.map(v=>round(v/k));
    return {id,samples:S.counts,meanUV:n?mean(S.sum,n):null,rmsUV:n?round(Math.sqrt(S.sq/n)):null,
      peakUV:n?round(S.peak):null,decomposition:S.n?{count:S.n,meanCameraUV:mean(S.camera,S.n),meanSceneUV:mean(S.scene,S.n)}:null};
  });
  return {samples:totals,roles,tile:[offset,pad]};
}

export function install({GtaError,s}) {
  const saved=new WeakMap(),need=(ok,why)=>{if(!ok)throw new GtaError('flowProxy: '+why);};
  function fields(x,allowed,label) {
    need(x!==null&&typeof x==='object'&&!isProxy(x)&&!Array.isArray(x),label+' needs a plain record');
    const p=Object.getPrototypeOf(x),keys=Reflect.ownKeys(x);
    need((p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null)&&keys.every(k=>
      typeof k==='string'&&(!allowed||allowed.includes(k))&&data(own(x,k))),label+' needs own data fields and no unexpected keys');
    return Object.assign(Object.create(null),Object.fromEntries(keys.map(k=>[k,own(x,k).value])));
  }
  function xyz(x,limit,label){need(tuple(x,3,-limit,limit),label+' needs three bounded coordinates');return copy(x);}
  function compare(input) {
    const {views,boxes,width:w=192,height:h=108,reverse=true,displayUV=.12,attach=true}=
      fields(input,['views','boxes','width','height','reverse','displayUV','attach'],'compare');
    need(Number.isInteger(w)&&num(w,96,320)&&Number.isInteger(h)&&num(h,64,180)&&num(displayUV,.001,1)&&
      typeof reverse==='boolean'&&typeof attach==='boolean','bounded viewport, displayUV .001..1, reverse and attach booleans required');
    need(!isProxy(views)&&Array.isArray(views)&&views.length===2,'views must have two cameras');
    const cams=copy(views).map((v,i)=>{
      const {pos:p,rotDeg:r,fov,opticalCenter=[.5,.5]}=fields(v,['pos','rotDeg','fov','opticalCenter'],'view '+i);
      need(num(fov,10,130)&&tuple(opticalCenter,2,0,1),'view needs bounded fov and opticalCenter');
      const dy=2*Math.tan(fov*rad/2);
      return {pos:xyz(p,10000,'camera position'),...axesFromRotation(xyz(r,360,'camera rotation')),dx:dy*w/h,dy,optical:copy(opticalCenter)};
    });
    const spec=fields(boxes,null,'boxes'),ids=Object.keys(spec).sort();
    need(ids.length>0&&ids.length<=10&&ids.every(nm)&&new Set(ids.map(x=>x.toLowerCase())).size===ids.length,
      'use 1..10 distinct simple box names');
    const body=[[],[]];
    for(const id of ids){
      const b=fields(spec[id],['min','max','from','to'],id+' box');
      const min=xyz(b.min,100,id+' min'),max=xyz(b.max,100,id+' max');
      need(min.every((v,i)=>max[i]-v>=.001),id+' needs increasing local box endpoints');
      for(const [i,p] of [b.from,b.to??b.from].entries()){
        const {pos,rot}=fields(p,['pos','rot'],id+' pose');
        const frame={pos:xyz(pos,10000,id+' pos'),...axesFromRotation(xyz(rot,360,id+' rot'))};
        const eye=toLocal(frame,cams[i].pos);
        need(min.some((l,j)=>eye[j]<l||eye[j]>max[j]),'camera lies in or on '+id);
        body[i].push(build(cams[i],{frame,min,max,id}));
      }
    }
    const g={cams,bodies:body},W=reverse?2*w+gap:w,H=h+pad,img=attach?Buffer.alloc(W*H*3,39):null;
    if(img){caption(img,W,0,'PROXY FWD');if(reverse)caption(img,W,w+gap,'PROXY REV');}
    const A=gather(g,0,displayUV,img,W,w,h,0),B=reverse?gather(g,1,displayUV,img,W,w,h,w+gap):null;
    let image=null,issue=null;
    if(img){
      need(Array.isArray(s?.images),'image attachment is unavailable');
      if(s.images.length>=12)issue='attachment_count_budget';
      else{
        const out=png(W,H,img).toString('base64');
        if(s.images.reduce((n,x)=>n+(x.data?.length??0),0)+out.length>8*1024*1024)issue='attachment_bytes_budget';
        else{
          s.images.push({data:out,mimeType:'image/png',via:'authored-flow-proxy',
            note:'AUTEUR OFFLINE FLOW PROXY: diagnostic vectors from supplied boxes, not game capture.'});
          image=s.images.length;
        }
      }
    }
    const legend={matched:'Neutral (128,128,128); red increases right, green increases down; blue stays 128',
      unmatched:structuredClone(colorBy)};
    const result={...flags,state:'proxy_rendered',viewport:{width:w,height:h},clipDepthM:[near,far],
      image,issue,displayUV,legend,forward:A,reverse:B};
    saved.set(result,g);return result;
  }

  function pick(p,input) {
    const g=saved.get(p);
    need(g,'pick needs the original flowProxy.compare report from this invocation');
    const {uv:v,leg='forward'}=fields(input,['uv','leg'],'pick');
    need(tuple(v,2,0,1)&&(leg==='forward'||leg==='reverse'),'pick needs normalized UV and forward/reverse leg');
    return {...flags,leg,...outcome(g,leg==='forward'?0:1,copy(v),new Float64Array(g.bodies[0].length))};
  }
  return {globals:{flowProxy:{compare,pick}}};
}
