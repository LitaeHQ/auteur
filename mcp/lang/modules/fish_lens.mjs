// Central fisheye models and source-limited virtual rectilinear extraction.
import {isProxy} from 'node:util/types';
import {crc32,deflateSync} from 'node:zlib';
import {axesFromRotation,toLocal} from './spatial.mjs';
import {tracePanoProxyBoxes} from './pano_scout.mjs';

const tags=['fisheye','equisolid','equidistant','hemisphere','virtual extraction','lens angle','source coverage','wide lens'];
const demo=`const lens=fishLens.model({family:"equisolid",raster:[512,512],
  centerPx:[251,263],focalPx:133,halfAngleDeg:112});`;
export const api=[
  {name:'fishLens.model',sig:'fishLens.model({family,raster,centerPx,focalPx,halfAngleDeg})',
    returns:'{state:"authored",family,supportDeg,source,visualConfirmed:null}',
    required:['state','family','supportDeg','visualConfirmed'],tags,example:demo+'return lens',
    summary:'Offline. Declare a true central fisheye model (equisolid, equidistant, stereographic or monotone orthographic), including rays beyond the pinhole hemisphere. No footage or game evidence. See docs/fish-lens.md.'},
  {name:'fishLens.fit',sig:'fishLens.fit({raster,training,holdout,families?,halfAngleDeg,minSupportedDeg?,tolerancePx?})',
    returns:'{state:"calibrated"|"blocked",reason?,family?,supportDeg?,fit?,visualConfirmed:null}',
    required:['state','source','visualConfirmed'],tags,example:'return fishLens.fit({raster:[512,512],training,holdout,halfAngleDeg:112})',
    summary:'Offline. Select a projection family using training bearings only, then validate held-out residuals and four-quadrant support. Restrict usable cap rather than extrapolating beyond measured angles.'},
  {name:'fishLens.project',sig:'fishLens.project(original,[right,forward,up])',
    returns:'{state:"mapped"|"blocked",angleDeg,pixel?,uv?,forwardHemisphere,visualConfirmed:null}',
    required:['state','angleDeg','visualConfirmed'],tags,example:demo+'return fishLens.project(lens,[1,-.2,.1])',
    summary:'Offline. Convert a source-camera local 3D ray to fisheye pixels, treating rear-hemisphere rays, sensor crop, and unvalidated field separately.'},
  {name:'fishLens.direction',sig:'fishLens.direction(original,[uPx,vPx])',
    returns:'{state:"mapped"|"blocked",ray?,angleDeg?,visualConfirmed:null}',
    required:['state','visualConfirmed'],tags,example:demo+'return fishLens.direction(lens,[456,263])',
    summary:'Offline. Convert a sensor pixel to an exact local unit ray over the original model’s monotone authored or validated field.'},
  {name:'fishLens.extract',sig:'fishLens.extract(original,{rotDeg,fov,aspect,points,guardPx?})',
    returns:'{state:"modeled",samples:[{outputUV,state,sourcePx?,ray}],visualConfirmed:null}',
    required:['state','samples','visualConfirmed'],tags,
    example:demo+'return fishLens.extract(lens,{rotDeg:[0,0,-103],fov:28,aspect:1,points:[[.5,.5],[1,.5]]})',
    summary:'Offline. Build exact rectilinear output-to-fisheye source correspondences with explicit no-source samples. The virtual viewpoint is rotated, never translated or filled.'},
  {name:'fishLens.preview',sig:'fishLens.preview(original,{camera,rect,boxes,raster?,focus?,attach?})',
    returns:'{state:"proxy_rendered",review,order,visualConfirmed:null}',
    required:['state','review','order','visualConfirmed'],tags,
    example:demo+'return fishLens.preview(lens,{camera:{pos:[0,0,1.4],rotDeg:[0,0,0]},rect:{rotDeg:[0,0,-103],fov:28},boxes:{panel:{pos:[5.84,-1.35,1.4],min:[-.25,-.25,-.35],max:[.25,.25,.35]}},focus:["panel"]})',
    summary:'Offline. Render a fisheye model and virtual rectilinear extraction with source coverage masks and nearest opaque-box depth. Not real media or game visibility.'}
];
const flags={source:'authored-central-fisheye',executed:false,visualConfirmed:null,runtimeCamera:null,
  limits:'Ideal rotationally symmetric central fisheye. No tangential distortion, actual optical/media resampling, focal-state variation, game or real visibility evidence.'};
const own=(x,k)=>Object.getOwnPropertyDescriptor(x,k),data=d=>d&&Object.hasOwn(d,'value');
const arr=(x,a,b)=>!isProxy(x)&&Array.isArray(x)&&x.length>=a&&x.length<=b&&
  Array.from({length:x.length},(_,i)=>own(x,i)).every(data);
const copy=x=>Array.from({length:x.length},(_,i)=>own(x,i).value);
const num=(x,lo,hi)=>Number.isFinite(x)&&lo<=x&&x<=hi;
const tuple=(x,n,lo,hi)=>arr(x,n,n)&&copy(x).every(a=>num(a,lo,hi));
const nm=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,31}$/i.test(x)&&!(x in Object.prototype)&&x!=='then';
const rad=Math.PI/180,epsilon=1e-10,tau=2*Math.PI,clamp=(x,lo,hi)=>Math.max(lo,Math.min(x,hi));
const dot=(a,b)=>a.reduce((s,n,i)=>s+n*b[i],0),mul=(a,n)=>a.map(x=>x*n),sub=(a,b)=>a.map((x,i)=>x-b[i]);
const mag=x=>Math.hypot(...x),unit=x=>mul(x,1/mag(x));
const F={
  equidistant:{max:150,f:a=>a,g:r=>r},
  equisolid:{max:150,f:a=>2*Math.sin(a/2),g:r=>2*Math.asin(clamp(r/2,-1,1))},
  stereographic:{max:150,f:a=>2*Math.tan(a/2),g:r=>2*Math.atan(r/2)},
  orthographic:{max:90,f:a=>Math.sin(a),g:r=>Math.asin(clamp(r,-1,1))}
};
const raw=(r)=>({theta:Math.atan2(Math.hypot(r[0],r[2]),r[1]),phi:Math.atan2(-r[2],r[0])});
const grid=(F,r)=>{const a=raw(r),rho=F.f(a.theta);return [rho*Math.cos(a.phi),rho*Math.sin(a.phi)];};
const inRaster=(p,S,guard=0)=>p.every((x,i)=>num(x,guard-epsilon,S[i]-guard+epsilon));
function project(m,r,guard=0){
  const {theta}=raw(r),base={angleDeg:theta/rad,forwardHemisphere:r[1]>=0};
  if(theta>m.support+epsilon)return {...base,state:'blocked',reason:'outside-supported-angle'};
  const p=grid(m.family,r).map((x,i)=>m.center[i]+m.focal*x);
  const domain=inRaster(p,m.raster,guard);
  return {...base,state:domain?'mapped':'blocked',...(domain?{}:{reason:'outside-sensor'}),
    pixel:p,uv:p.map((x,i)=>x/m.raster[i])};
}
function direction(m,p){
  if(!inRaster(p,m.raster))return {state:'blocked',reason:'outside-sensor'};
  const x=p[0]-m.center[0],y=p[1]-m.center[1],r=Math.hypot(x,y)/m.focal;
  if(r>m.family.f(m.support)+epsilon)return {state:'blocked',reason:'outside-supported-angle'};
  const theta=m.family.g(Math.min(r,m.family.f(m.support))),pAngle=Math.atan2(y,x);
  return {state:'mapped',angleDeg:theta/rad,ray:[Math.sin(theta)*Math.cos(pAngle),Math.cos(theta),-Math.sin(theta)*Math.sin(pAngle)]};
}
function orient(frame,r){
  return [0,1,2].map(i=>frame.right[i]*r[0]+frame.forward[i]*r[1]+frame.up[i]*r[2]);
}
function rectRay(b,tan,aspect,uv){
  return orient(b,unit([(2*uv[0]-1)*tan*aspect,1,(1-2*uv[1])*tan]));
}
function regress(f,S,list) {
  const x=list.map(y=>grid(f,y.ray)),n=x.length;
  const avg=m=>[0,1].map(i=>m.reduce((v,p)=>v+p[i],0)/n),a=avg(x),b=avg(list.map(t=>t.pixel));
  const xc=x.map(p=>sub(p,a)),variance=xc.reduce((s,q)=>s+dot(q,q),0);
  if(variance<.001)return null;
  const focal=xc.reduce((s,q,i)=>s+dot(q,sub(list[i].pixel,b)),0)/variance,center=b.map((y,i)=>y-focal*a[i]);
  if(!num(focal,3,20000)||!inRaster(center,S))return null;
  return {family:f,focal,center};
}
function residual(m,list){
  const rows=list.map(({ray,pixel},i)=>{
    const y=grid(m.family,ray).map((v,j)=>m.center[j]+m.focal*v);
    return {i,errorPx:mag(sub(y,pixel))};
  });
  return {rmsPx:Math.sqrt(rows.reduce((a,x)=>a+x.errorPx**2,0)/rows.length),
    worst:rows.reduce((a,b)=>a.errorPx>=b.errorPx?a:b)};
}
const sector=(theta,phi)=>theta<1e-8?null:Math.floor(((phi+tau)%(tau))/(Math.PI/2));
function encode(w,h,rgb){
  function chunk(type,bytes){
    const b=Buffer.alloc(bytes.length+12);
    b.writeUInt32BE(bytes.length);b.write(type,4);bytes.copy(b,8);
    b.writeUInt32BE(crc32(b.subarray(4,-4)),b.length-4);return b;
  }
  const header=Buffer.alloc(13),row=w*3,scan=Buffer.alloc((row+1)*h);
  header.writeUInt32BE(w);header.writeUInt32BE(h,4);header[8]=8;header[9]=2;
  for(let y=0;y<h;y++)rgb.copy(scan,y*(row+1)+1,y*row,(y+1)*row);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),chunk('tEXt',
    Buffer.from('Comment\x00AUTEUR OFFLINE FISHEYE PROXY ONLY; NOT GAME CAPTURE. LEFT FISHEYE; RIGHT SUPPORTED RECTILINEAR EXTRACTION.')),
    chunk('IDAT',deflateSync(scan)),chunk('IEND',Buffer.alloc(0))]);
}
const palette=['#56b2f6','#ef9f51','#a4db8b','#de86c8','#f0ab67','#82dada','#ab9df7','#f88183'];
const shades=[.88,1,.77,.94,.71,.83],mask=[24,27,42],bg=[35,46,64],tie=[247,97,181];

export function install({GtaError,s}) {
  const originals=new WeakMap(),need=(ok,why)=>{if(!ok)throw new GtaError('fishLens: '+why);};
  function fields(x,allowed,label) {
    need(x!==null&&typeof x==='object'&&!isProxy(x)&&!Array.isArray(x),label+' needs a plain record');
    const p=Object.getPrototypeOf(x),keys=Reflect.ownKeys(x);
    need((p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null)&&keys.every(k=>
      typeof k==='string'&&(!allowed||allowed.includes(k))&&data(own(x,k))),label+' needs own data fields and no unexpected keys');
    return Object.fromEntries(keys.map(k=>[k,own(x,k).value]));
  }
  function vector(x,n,lo,hi,label){
    need(tuple(x,n,lo,hi),label+' needs '+n+' bounded numbers');return copy(x);
  }
  function list(x,lo,hi,label){
    need(arr(x,lo,hi),label+' needs '+lo+'..'+hi+' data entries');return copy(x);
  }
  function optical(x){
    const a=vector(x,2,64,16000,'raster');need(a.every(Number.isInteger)&&num(a[0]/a[1],.4,4),'invalid raster');return a;
  }
  function vectorRay(x){
    const a=vector(x,3,-10000,10000,'camera-local ray');
    need(mag(a)>1e-8,'zero ray');return unit(a);
  }
  function save(m,state,extra={}){
    const out=structuredClone({...flags,state,family:m.name,raster:m.raster,centerPx:m.center,focalPx:m.focal,
      supportDeg:m.support/rad,angularDiameterDeg:2*m.support/rad,...extra});
    originals.set(out,m);return out;
  }
  function model(input){
    const q=fields(input,['family','raster','centerPx','focalPx','halfAngleDeg'],'model'),S=optical(q.raster),
      name=q.family,center=vector(q.centerPx,2,0,16000,'centerPx'),focal=q.focalPx;
    need(nm(name)&&Object.hasOwn(F,name)&&num(q.halfAngleDeg,15,F[name].max)&&num(focal,3,20000)&&inRaster(center,S),
      'invalid family, focalPx, centerPx or monotone halfAngleDeg');
    return save({name,family:F[name],raster:S,center,focal,support:q.halfAngleDeg*rad},'authored');
  }
  function fit(input){
    const q=fields(input,['raster','training','holdout','families','halfAngleDeg','minSupportedDeg','tolerancePx'],'fit'),
      S=optical(q.raster),half=q.halfAngleDeg,tol=q.tolerancePx??2,min=q.minSupportedDeg??half*.7;
    need(num(half,25,150)&&num(min,15,half)&&num(tol,.025,30),'invalid halfAngleDeg, minSupportedDeg or tolerancePx');
    const kinds=list(q.families??Object.keys(F),1,4,'families');
    need(new Set(kinds).size===kinds.length&&kinds.every(k=>nm(k)&&Object.hasOwn(F,k)),'invalid candidate family');
    const read=(x,label)=>list(x,label==='training'?6:4,32,label).map(row=>{
      const r=fields(row,['ray','pixel'],label+' mark'),ray=vectorRay(r.ray),pixel=vector(r.pixel,2,0,16000,label+' pixel');
      const p=raw(ray);
      need(inRaster(pixel,S)&&p.theta<=(half*rad+epsilon),label+' row outside declared sensor or angular cap');
      return {ray,pixel,...p};
    });
    const training=read(q.training,'training'),holdout=read(q.holdout,'holdout');
    need(holdout.every(x=>training.every(y=>dot(x.ray,y.ray)<Math.cos(.2*rad))),'holdout bearings must differ from training by at least 0.2 degrees');
    const allTheta=training.map(p=>p.theta);
    if(Math.max(...allTheta)-Math.min(...allTheta)<14*rad||new Set(training.map(p=>sector(p.theta,p.phi)).filter(x=>x!==null)).size<3)
      return {...flags,state:'blocked',reason:'insufficient-training-angular-spread'};
    const models=kinds.filter(k=>half<=F[k].max).map(name=>{
      const o=regress(F[name],S,training);return o?{...o,name,raster:S,training:residual(o,training)}:null;
    }).filter(Boolean).sort((a,b)=>a.training.rmsPx-b.training.rmsPx);
    if(!models.length)return {...flags,state:'blocked',reason:'invalid-or-non-monotone-family'};
    const m=models[0],checked=residual(m,holdout),maxQuad=[0,0,0,0];
    for(const p of holdout){
      const k=sector(p.theta,p.phi);if(k!==null)maxQuad[k]=Math.max(maxQuad[k],p.theta);
    }
    const support=Math.min(half*rad,...maxQuad),details={
      family:m.name,nominalHalfDeg:half,supportDeg:support/rad,quadrantHoldoutDeg:maxQuad.map(t=>t/rad),
      fit:{training:m.training,holdout:checked,candidates:models.map(m=>({family:m.name,trainingRmsPx:m.training.rmsPx}))}};
    const reason=m.training.worst.errorPx>tol?'training-residual':checked.worst.errorPx>tol?'holdout-residual':
      support<min*rad-epsilon?'insufficient-quadrant-angle-support':null;
    return reason?{...flags,state:'blocked',reason,...details}:save({...m,support},'calibrated',details);
  }
  function original(p){
    const m=originals.get(p);need(m,'expected original fisheye model or accepted fit');return m;
  }
  function getRect(value,keys){
    const q=fields(value,keys,'rectilinear view'),rot=vector(q.rotDeg,3,-360,360,'relative extraction rotation');
    need(num(q.fov,10,130),'rectilinear vertical fov must be 10..130°');
    return {q,frame:axesFromRotation(rot),tan:Math.tan(q.fov*rad/2)};
  }
  function map(p,ray){
    return {...flags,...project(original(p),vectorRay(ray))};
  }
  function back(p,pixel){
    return {...flags,...direction(original(p),vector(pixel,2,-16000,32000,'fisheye pixel'))};
  }
  function extract(p,value){
    const m=original(p),{q,frame,tan}=getRect(value,['rotDeg','fov','aspect','points','guardPx']),guard=q.guardPx??.5;
    need(num(q.aspect,.4,4)&&num(guard,0,16),'invalid extraction aspect or source guard');
    const rows=list(q.points,1,80,'output points').map(a=>{
      const outputUV=vector(a,2,0,1,'output UV'),ray=rectRay(frame,tan,q.aspect,outputUV),
        input=project(m,ray,guard);
      return {outputUV,ray,state:input.state,...(input.state==='mapped'?{sourcePx:input.pixel,sourceUV:input.uv}:{reason:input.reason})};
    });
    return {...flags,state:'modeled',samples:rows,supported:rows.filter(x=>x.state==='mapped').length};
  }
  function preview(p,options){
    const m=original(p),x=fields(options,['camera','rect','boxes','raster','focus','attach'],'preview'),
      c=fields(x.camera,['pos','rotDeg'],'source camera'),C=vector(c.pos,3,-10000,10000,'camera position'),
      base=axesFromRotation(vector(c.rotDeg,3,-360,360,'camera rotation')),
      {frame,tan}=getRect(x.rect,['rotDeg','fov']),[w,h]=vector(x.raster??[160,160],2,64,256,'proxy viewport'),
      {attach=true}=x,raw=fields(x.boxes,null,'boxes'),ids=Object.keys(raw).sort(),focus=list(x.focus??ids.slice(0,4),0,4,'focus');
    need(w<=256&&h<=180&&num(w/h,.4,4)&&Number.isInteger(w)&&Number.isInteger(h)&&
      w*m.raster[1]===h*m.raster[0]&&typeof attach==='boolean','proxy viewport must match source aspect and be at most 256×180');
    need(num(ids.length,1,12)&&ids.every(nm)&&new Set(ids.map(k=>k.toLowerCase())).size===ids.length&&
      focus.every(k=>nm(k)&&Object.hasOwn(raw,k))&&new Set(focus).size===focus.length,'invalid proxy boxes or focus selection');
    const B=ids.map((k,i)=>{
      const q=fields(raw[k],['pos','rotDeg','min','max','colour'],k+' proxy'),
        f={pos:vector(q.pos,3,-10000,10000,k+' pos'),...axesFromRotation(vector(q.rotDeg??[0,0,0],3,-360,360,k+' rotDeg'))},
        a=vector(q.min,3,-100,100,k+' min'),b=vector(q.max,3,-100,100,k+' max'),
        colour=q.colour??palette[i%palette.length],r=toLocal(f,C);
      need(a.every((l,j)=>b[j]-l>=.001)&&r.some((v,j)=>v<a[j]||v>b[j])&&
        typeof colour==='string'&&/^#[a-f0-9]{6}$/i.test(colour),k+' invalid box or camera inside proxy');
      return {min:sub(a,r),max:sub(b,r),axes:[f.right,f.forward,f.up],rgb:[1,3,5].map(j=>parseInt(colour.slice(j,j+2),16))};
    });
    const W=w*2+4,bytes=attach?Buffer.alloc(W*h*3,14):null,readback=new Float64Array(B.length),faces=new Uint8Array(B.length);
    const order=['fisheye source','source-limited rectilinear extraction'];
    const frames=order.map((_,k)=>{
      const stats=B.map(()=>[0,0]),c={unsupported:0,empty:0,owned:0,tied:0,validRearHemisphere:0},
        seen=focus.map(()=>[Infinity,Infinity,-Infinity,-Infinity]),index=new Map(focus.map((n,i)=>[ids.indexOf(n),i]));
      for(let y=0;y<h;y++)for(let x=0;x<w;x++){
        const uv=[(x+.5)/w,(y+.5)/h],src=k===0?direction(m,uv.map((a,i)=>a*m.raster[i])):null,
          r=k?rectRay(frame,tan,w/h,uv):src.ray,
          valid=k?project(m,r,.5).state==='mapped':src.state==='mapped';
        let ink=mask;
        if(!valid)c.unsupported++;
        else {
          if(r[1]<0)c.validRearHemisphere++;
          const q=tracePanoProxyBoxes(B,orient(base,r),readback,faces);
          if(q.first<0){ink=bg;c.empty++;}
          else {
            for(let j=0;j<B.length;j++)if(Number.isFinite(readback[j]))stats[j][0]++;
            if(q.tied){ink=tie;c.tied++;}
            else {
              c.owned++;stats[q.first][1]++;
              ink=B[q.first].rgb.map(a=>Math.round(a*shades[faces[q.first]]));
              const j=index.get(q.first);
              if(j!==undefined){
                const b=seen[j];b[0]=Math.min(b[0],x);b[1]=Math.min(b[1],y);
                b[2]=Math.max(b[2],x+1);b[3]=Math.max(b[3],y+1);
              }
            }
          }
        }
        if(bytes){const i=(y*W+x+k*(w+4))*3;[bytes[i],bytes[i+1],bytes[i+2]]=ink;}
      }
      return {counts:c,stats,focusRects:seen.map(r=>r[0]===Infinity?null:[r[0]/w,r[1]/h,r[2]/w,r[3]/h])};
    });
    let image=null,issue=null;
    if(bytes){
      need(Array.isArray(s?.images),'image attachment unavailable');
      const data=encode(W,h,bytes).toString('base64');
      if(s.images.length>=12)issue='attachment_count_budget';
      else if(s.images.reduce((n,x)=>n+(x.data?.length??0),0)+data.length>8*1024*1024)issue='attachment_bytes_budget';
      else{
        s.images.push({data,mimeType:'image/png',via:'supplied-proxy',note:'OFFLINE FISHEYE PROXY ONLY, not game capture.'});
        image=s.images.length;
      }
    }
    return {...flags,state:'proxy_rendered',order,review:{image,issue,frames,focus,roles:ids,sheet:{width:W,height:h},
      tile:{width:w,height:h},stats:['projected','visible'],mask:[...mask]}};
  }
  return {globals:{fishLens:{model,fit,project:map,direction:back,extract,preview}}};
}
