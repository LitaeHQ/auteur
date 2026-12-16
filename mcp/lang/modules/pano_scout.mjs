// Authored 360-degree scout: ray samples through supplied opaque box proxies.
import {crc32,deflateSync} from 'node:zlib';
import {isProxy} from 'node:util/types';
import {axesFromRotation,toLocal} from './spatial.mjs';

const tags=['360 panorama','equirectangular','virtual location scout','spherical visibility','camera bearing','seam','shot scout'];
const example=`const a=pano.render({origin:[0,0,1.3],boxes:{
  entrance:{min:[-1,-.15,-.6],max:[1,.15,.6],frame:{pos:[0,5,1.3],rot:[0,0,15]},colour:"#49bdf0"},
  display:{min:[-.8,-.2,-.6],max:[.8,.2,.6],frame:{pos:[0,8,1.3],rot:[0,0,0]},colour:"#f0ab67"},
  mural:{min:[-.9,-.15,-.4],max:[.9,.15,.4],frame:{pos:[0,-6,1.6],rot:[0,0,0]},colour:"#b482ed"}
}});`;
export const api=[{
  name:'pano.render',sig:'pano.render({origin,headingDeg=0,boxes,width=384,background?,attach=true})',
  returns:'{state:"proxy_rendered",source:"supplied-pano-boxes",image,viewport,roles,steradians,visualConfirmed:null,executed:false}',
  required:['state','source','image','viewport','roles','visualConfirmed'],tags,example:example+'return a',
  summary:'Offline. Generate a labelled spherical proxy map of stationary authored boxes. Use radial depth and count visible/hidden/tied rays and solid angles independently. Bearing spans can cross the panorama seam. No mesh, actual world, capture, game or file calls. See docs/pano-scout.md.',
},{
  name:'pano.focus',sig:'pano.focus(original,{role,fov=55})',
  returns:'{state:"modeled"|"blocked",reason?,bearingDeg?,elevationDeg?,uv?,view?,role,visualConfirmed:null}',
  required:['state','role','visualConfirmed'],tags,example:example+'return pano.focus(a,{role:"mural"})',
  summary:'Offline. Choose a representative ray among those visibly owned by the requested modeled role, not the box center (which may be hidden). Returns a same-origin rectilinear playblast view. An occluded, tied-only or unsampled role cannot return a view.',
},{
  name:'pano.pick',sig:'pano.pick(original,[u,v],{fov=55}={})',
  returns:'{state:"modeled",hit,bearingDeg,elevationDeg,view,point?,visualConfirmed:null}',
  required:['state','hit','bearingDeg','elevationDeg','view','visualConfirmed'],tags,
  example:example+'return pano.pick(a,[.5,.5])',
  summary:'Offline. Resolve an exact bearing on the original spherical model, reporting a nearest hit, a depth tie or no hit (not image-based identification). Normalized UV refers to the 2:1 atlas viewport, excluding its permanent proxy banner.',
}];

const flags={source:'supplied-pano-boxes',executed:false,visualConfirmed:null,runtimeCamera:null,
  limits:'Finite sampled rays through supplied stationary opaque boxes. No game, physical clearance, material appearance, real occlusion, continuous visibility or camera dispatch.'};
const named=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,31}$/i.test(x)&&!(x in Object.prototype)&&x!=='then';
const number=(x,lo,hi)=>Number.isFinite(x)&&lo<=x&&x<=hi;
const own=(x,k)=>Object.getOwnPropertyDescriptor(x,k);
const data=d=>d&&Object.hasOwn(d,'value');
const copy=x=>Array.from({length:x.length},(_,i)=>own(x,i)?.value);
const tuple=(x,n,lo,hi)=>!isProxy(x)&&Array.isArray(x)&&x.length===n&&copy(x).every(a=>number(a,lo,hi));
const rad=Math.PI/180,tau=2*Math.PI,near=.05,far=500,pad=14;
const colours=['#56b2f6','#ef9f51','#a4db8b','#de86c8','#f0d26f','#82dada','#ab9df7','#f88183'];
const tie=[245,90,220],shades=[.84,.76,1,.8,.67,.94];
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const round=(x,p=6)=>+x.toFixed(p);
const directions=(heading,bear,elev)=>{
  const a=heading-bear,c=Math.cos(elev);
  return [-Math.sin(a)*c,Math.cos(a)*c,Math.sin(elev)];
};
function color(hex) {
  return typeof hex==='string'&&/^#[a-f\d]{6}$/i.test(hex)?
    [1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)):null;
}
const glyphs={
  P:[30,17,17,30,16,16,16],R:[30,17,17,30,20,18,17],O:[14,17,17,17,17,17,14],
  X:[17,17,10,4,10,17,17],Y:[17,17,10,4,4,4,4],
  3:[30,1,1,14,1,1,30],6:[14,16,16,30,17,17,14],0:[14,17,19,21,25,17,14],
  ' ':[0,0,0,0,0,0,0],
};
function png(w,h,rgb) {
  const size=Buffer.alloc(13),stride=w*3,scan=Buffer.alloc((stride+1)*h);
  size.writeUInt32BE(w);size.writeUInt32BE(h,4);size[8]=8;size[9]=2;
  for(let y=0;y<h;y++) rgb.copy(scan,y*(stride+1)+1,y*stride,(y+1)*stride);
  const chunk=(tag,bytes)=>{
    const out=Buffer.alloc(bytes.length+12);
    out.writeUInt32BE(bytes.length);out.write(tag,4);bytes.copy(out,8);
    out.writeUInt32BE(crc32(out.subarray(4,-4)),out.length-4);return out;
  };
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',size),
    chunk('tEXt',Buffer.from('Comment\x00AUTEUR OFFLINE 360 PROXY; NOT GAME CAPTURE')),
    chunk('IDAT',deflateSync(scan)),chunk('IEND',Buffer.alloc(0))]);
}
function header(image,w) {
  const write=(offset,c)=>{image[offset]=c[0];image[offset+1]=c[1];image[offset+2]=c[2];};
  for(let i=0;i<pad*w;i++)write(i*3,[34,43,59]);
  [...'PROXY 360'].forEach((ch,i)=>glyphs[ch].forEach((bits,y)=>{
    for(let x=0;x<5;x++) if(bits&(16>>x)) write(((y+3)*w+i*6+x+4)*3,[238,235,208]);
  }));
}
function distance(B,d,faces,k) {
  let lo=-Infinity,hi=Infinity,enter=0,exit=0;
  for(let i=0;i<3;i++){
    const t=dot(d,B.axes[i]);
    if(Math.abs(t)<1e-12){
      if(B.min[i]>0||B.max[i]<0) return Infinity;
    } else {
      const a=B.min[i]/t,b=B.max[i]/t,swap=a>b;
      const x=swap?b:a,y=swap?a:b;
      if(x>lo){lo=x;enter=2*i+(swap?1:0);}
      if(y<hi){hi=y;exit=2*i+(swap?0:1);}
      if(lo>hi)return Infinity;
    }
  }
  if(lo>=near&&lo<=far){faces[k]=enter;return lo;}
  if(lo<near&&hi>=near&&hi<=far){faces[k]=exit;return hi;}
  return Infinity;
}
function hits(boxes,d,hit,faces) {
  let t=Infinity,first=-1;
  for(let i=0;i<boxes.length;i++){
    hit[i]=distance(boxes[i],d,faces,i);
    if(hit[i]<t){t=hit[i];first=i;}
  }
  if(first<0)return {t,first,tied:false};
  for(let i=0;i<boxes.length;i++)
    if(i!==first&&Math.abs(hit[i]-t)<=tieTol(t))return {t,first,tied:true};
  return {t,first,tied:false};
}
export const tracePanoProxyBoxes=hits;
const tieTol=t=>Math.max(1e-8,t*1e-9);
function bearing(cols,w) {
  const pos=[];
  for(let i=0;i<w;i++) if(cols[i])pos.push(i);
  if(!pos.length)return null;
  let gap=0,start=0;
  for(let i=0;i<pos.length;i++){
    const from=pos[i],to=i+1<pos.length?pos[i+1]:pos[0]+w,g=to-from-1;
    if(g>gap){gap=g;start=to%w;}
  }
  const span=w-gap,deg=360/w;
  return {startDeg:round(-180+start*deg),spanDeg:round(span*deg),wraps:start+span>w};
}
function tileAngle(u,v){return [(u-.5)*tau,(.5-v)*Math.PI];}
const uvAt=(x,y,w,h)=>[(x+.5)/w,(y+.5)/h];

export function install({GtaError,s}) {
  const saved=new WeakMap();
  const need=(x,why)=>{if(!x)throw new GtaError('pano: '+why);};
  function fields(x,allowed,label) {
    need(x!==null&&typeof x==='object'&&!isProxy(x)&&!Array.isArray(x),label+' needs a plain record');
    const proto=Object.getPrototypeOf(x),keys=Reflect.ownKeys(x);
    need((proto===null||!isProxy(proto)&&Object.getPrototypeOf(proto)===null)&&
      keys.every(k=>typeof k==='string'&&(!allowed||allowed.includes(k))&&data(own(x,k))),
      label+' needs own data fields and no unexpected keys');
    return Object.assign(Object.create(null),Object.fromEntries(keys.map(k=>[k,own(x,k).value])));
  }
  function xyz(x,limit,label) {
    need(tuple(x,3,-limit,limit),label+' needs three bounded coordinates');return copy(x);
  }
  function render(input) {
    input=fields(input,['origin','headingDeg','boxes','width','background','attach'],'render');
    const {headingDeg=0,width:w=384,attach=true,background='#202940'}=input;
    need(Number.isInteger(w)&&w%2===0&&number(w,144,640),'width must be even in 144..640');
    need(number(headingDeg,-180,180)&&typeof attach==='boolean','headingDeg must be ±180° and attach boolean');
    const h=w/2,origin=xyz(input.origin,10000,'origin'),heading=headingDeg*rad,bg=color(background);
    need(bg,'background must be #RRGGBB');
    const boxes=fields(input.boxes,null,'boxes');
    const ids=Object.keys(boxes).sort();
    need(ids.length>0&&ids.length<=12&&ids.every(named)&&new Set(ids.map(x=>x.toLowerCase())).size===ids.length,
      'use 1..12 distinct named boxes');
    const B=ids.map((id,i)=>{
      const b=fields(boxes[id],['min','max','frame','colour'],id+' box');
      const frame=fields(b.frame,['pos','rot'],id+' frame');
      const pos=xyz(frame.pos,10000,id+' pos'),rot=xyz(frame.rot,360,id+' rot'),
        min=xyz(b.min,100,id+' min'),max=xyz(b.max,100,id+' max'),rgb=color(b.colour??colours[i%colours.length]);
      need(min.every((v,k)=>max[k]-v>=.001)&&rgb,id+' needs increasing box bounds and #RRGGBB colour');
      const f={pos,...axesFromRotation(rot)},local=toLocal(f,origin),axes=[f.right,f.forward,f.up];
      need(min.some((l,k)=>local[k]<l||local[k]>max[k]),'origin lies in or on '+id);
      return {id,min:min.map((v,k)=>v-local[k]),max:max.map((v,k)=>v-local[k]),axes,rgb};
    });
    const data=attach?Buffer.alloc(w*(h+pad)*3):null;
    if(data)header(data,w);
    const owners=new Int16Array(w*h),readback=new Float64Array(B.length),faces=new Uint8Array(B.length);
    const stats=B.map(()=>({count:[0,0,0,0],area:[0,0,0,0],cols:new Uint8Array(w),
      score:[0,0,0],lo:h,hi:-1,best:-1,bestDot:-Infinity}));
    const angles=Array.from({length:w},(_,x)=>heading-((x+.5)/w-.5)*tau);
    const X=angles.map(a=>-Math.sin(a)),Y=angles.map(a=>Math.cos(a));
    const sum=[0,0,0],samples=[0,0,0],d=[0,0,0];
    const add=(stat,idx,area)=>{stat.count[idx]++;stat.area[idx]+=area;};
    for(let y=0;y<h;y++) {
      const a=(.5-(y+.5)/h)*Math.PI,c=Math.cos(a),e=Math.sin(a);
      const area=tau/w*(Math.sin((.5-y/h)*Math.PI)-Math.sin((.5-(y+1)/h)*Math.PI));
      for(let x=0;x<w;x++){
        d[0]=c*X[x];d[1]=c*Y[x];d[2]=e;
        const {t,first,tied}=hits(B,d,readback,faces),i=y*w+x;
        const category=first<0?0:tied?2:1;
        owners[i]=first<0?-1:tied?-2:first;
        sum[category]+=area;samples[category]++;
        if(first>=0){
          for(let k=0;k<B.length;k++) {
            if(!Number.isFinite(readback[k]))continue;
            const S=stats[k];add(S,0,area);
            if(!tied&&k===first){
              add(S,1,area);S.cols[x]=1;S.lo=Math.min(y,S.lo);S.hi=Math.max(y,S.hi);
              for(let j=0;j<3;j++)S.score[j]+=d[j]*area;
            }else if(tied&&Math.abs(readback[k]-t)<=tieTol(t))add(S,3,area);
            else add(S,2,area);
          }
        }
        if(data){
          const offset=(i+pad*w)*3,rgb=first<0?bg:tied?tie:B[first].rgb;
          const gain=category===1?shades[faces[first]]:1;
          for(let k=0;k<3;k++)data[offset+k]=Math.round(rgb[k]*gain);
        }
      }
    }
    for(let i=0;i<owners.length;i++){
      const n=owners[i];if(n<0)continue;
      const S=stats[n],uv=uvAt(i%w,Math.floor(i/w),w,h),[az,el]=tileAngle(...uv);
      const score=dot(S.score,directions(heading,az,el));
      if(score>S.bestDot+1e-12){S.bestDot=score;S.best=i;}
    }
    let image=null,issue=null;
    if(data){
      need(Array.isArray(s?.images),'image attachment is unavailable');
      if(s.images.length>=12)issue='attachment_count_budget';
      else{
        const b64=png(w,h+pad,data).toString('base64');
        if(s.images.reduce((n,x)=>n+(x.data?.length??0),0)+b64.length>8*1024*1024)issue='attachment_bytes_budget';
        else{
          s.images.push({data:b64,mimeType:'image/png',via:'supplied-pano-boxes',
            note:'AUTEUR OFFLINE 360 PROXY ONLY: supplied boxes, not game capture.'});
          image=s.images.length;
        }
      }
    }
    const roles=B.map((b,i)=>{
      const S=stats[i],coords=S.best<0?null:uvAt(S.best%w,Math.floor(S.best/w),w,h);
      return {id:b.id,swatch:'#'+b.rgb.map(n=>n.toString(16).padStart(2,'0')).join(''),
        samples:[...S.count],steradians:S.area.map(x=>round(x,9)),bearing:bearing(S.cols,w),
        elevationDeg:S.best<0?null:[round(90-180*(S.hi+1)/h),round(90-180*S.lo/h)],peekUV:coords};
    });
    const p={...flags,state:'proxy_rendered',origin:[...origin],headingDeg,image,issue,viewport:{x:0,y:pad,width:w,height:h},
      clipRadialM:[near,far],columns:['projected','visible','behind','depthTied'],
      atlasColumns:['empty','unique','depthTied'],samples,steradians:sum.map(x=>round(x,9)),roles};
    saved.set(p,{B,w,h,origin,headingDeg,stats});
    return p;
  }
  function pick(p,input,options={}) {
    const R=saved.get(p);
    need(R,'pick needs the original pano.render report from this invocation');
    const {fov=55}=fields(options,['fov'],'pick options');
    need(tuple(input,2,0,1)&&number(fov,10,130),'pick needs normalized atlas UV and vertical fov 10..130°');
    const [u,v]=copy(input),uv=[u%1,v],[az,el]=tileAngle(...uv),azDeg=az/rad,elDeg=el/rad,
      yaw=((R.headingDeg-azDeg+540)%360)-180;
    const d=directions(R.headingDeg*rad,az,el),readback=new Float64Array(R.B.length),
      {t,first,tied}=hits(R.B,d,readback,new Uint8Array(R.B.length));
    const hit=first<0?{state:'empty'}:tied?{state:'tied',roles:R.B.filter((_,i)=>Math.abs(readback[i]-t)<=tieTol(t)).map(b=>b.id),depthM:t}:
      {state:'owned',role:R.B[first].id,depthM:t};
    return {...flags,state:'modeled',uv,bearingDeg:azDeg,elevationDeg:elDeg,hit,
      view:{pos:[...R.origin],rotDeg:[elDeg,0,yaw],fov},
      point:hit.state==='owned'?R.origin.map((x,i)=>x+t*d[i]):null};
  }
  function focus(p,intent) {
    const R=saved.get(p);
    need(R,'focus needs the original pano.render report from this invocation');
    const {role,fov=55}=fields(intent,['role','fov'],'focus options'),i=R.B.findIndex(b=>b.id===role);
    need(i>=0&&number(fov,10,130),'focus needs a declared role and vertical fov 10..130°');
    const S=R.stats[i];
    if(S.best<0)return {...flags,role,state:'blocked',
      reason:S.count[0]===0?'not-sampled':S.count[3]?'no-unique-visible-sample':'modeled-occlusion'};
    return {...pick(p,uvAt(S.best%R.w,Math.floor(S.best/R.w),R.w,R.h),{fov}),role};
  }
  return {globals:{pano:{render,pick,focus}}};
}
