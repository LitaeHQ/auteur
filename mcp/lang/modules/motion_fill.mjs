// Bounded translational fixed-camera interpolation from supplied, explicitly separated opaque layers.
import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';
import {decodeSuppliedRGB,opaqueRGBA} from '../supplied-raster.mjs';
import {markerComponents} from '../marker-components.mjs';
import {encodeDepthRGBA} from './depth_plate.mjs';

export const FORMAT='auteur.witnessed-motion-fill/1';
const KIND='auteur.witnessed-motion-fill-brief/1',TAG='AUTEUR OFFLINE FIXED-CAMERA MOTION FILL; NOT GAME CAPTURE.';
const tags=['fixed-camera','native gap','motion fill','opaque masks','occlusion','disocclusion','withheld frames','offline'];
export const api=[
  {name:'motionFill.plan',sig:'motionFill.plan({format,size,rate,background,layers,anchors,witnesses,controls,policy?,expectedKey?})',
    returns:'{state,reason?,fillKey?,clock?,frames?,executed:false,visualConfirmed:null}',
    required:['state','source','executed','visualConfirmed'],tags,
    summary:'Offline. Remeasure two marks per supplied rigid actor, validate authored opaque templates against actual endpoint masks, and move only same-local-pixel observed textures through a fixed camera with an independent clean background. Check one genuinely withheld intermediate image in every interval. Refuse visible double-hidden holes, contradictory texture, bad observed trajectories or stale proofs.',
    example:'return motionFill.plan(spec)'},
  {name:'motionFill.frame',sig:'motionFill.frame(original,sourceFrame,{attach?})',
    returns:'{state,sourceFrame,frames?,witness?,images?,executed:false,visualConfirmed:null}',
    required:['state','source','executed','visualConfirmed'],tags,
    summary:'Read modeled pose and actual witness errors or preserved source bytes at one dense-grid native address. Unknown/conflicting visible samples are transparent in a diagnostic, not invented colors.',
    example:'const p=motionFill.plan(spec); return motionFill.frame(p,spec.witnesses[0].sourceFrame)'},
  {name:'motionFill.handoff',sig:'motionFill.handoff(original)',
    returns:'{state,fillKey,clock,frames,executed:false,visualConfirmed:null}',
    required:['state','source','executed','visualConfirmed'],tags,
    summary:'Return the frozen native sequence map only after all endpoint and withheld checks pass and every intermediate pixel has actual source support. Keeps original anchors, generated-and-witness-checked and generated-unobserved frames distinct.',
    example:'const p=motionFill.plan(spec); return motionFill.handoff(p)'},
];

const MAX=5*1024*1024,OUT=8*1024*1024,EPS=1e-8,MAXWORK=3e6;
const sha=x=>createHash('sha256').update(x).digest('hex'),isHash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const num=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b,int=(x,a,b)=>Number.isSafeInteger(x)&&num(x,a,b);
const id=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,20}$/.test(x)&&!(x in Object.prototype)&&x!=='then';
const R=x=>+x.toFixed(7)||0,own=(x,k)=>Object.getOwnPropertyDescriptor(x,k),data=d=>d?.enumerable&&Object.hasOwn(d,'value');
const scope=()=>({format:FORMAT,source:'supplied-fixed-camera-masks-endpoints-and-independent-stills',executed:false,visualConfirmed:null,
  acquisitionVerified:null,worldGeometryConfirmed:null,realMotionBetweenFramesVerified:null});
const srgb=Array.from({length:256},(_,i)=>i/255<=.04045?i/255/12.92:((i/255+.055)/1.055)**2.4);
const code=x=>Math.round(255*Math.max(0,Math.min(1,x<=.0031308?12.92*x:1.055*x**(1/2.4)-.055)));
const colorDelta=(a,i,b,j)=>Math.max(Math.abs(a[i]-b[j]),Math.abs(a[i+1]-b[j+1]),Math.abs(a[i+2]-b[j+2]));
const classes=['background','two_endpoint','one_endpoint','unobserved','disagreement'];
const legend={background:'404e5d',two_endpoint:'dce9ed',one_endpoint:'449595',unobserved:'ba671d',disagreement:'a83e74'};
const palette=classes.map(x=>Buffer.from(legend[x],'hex'));
function rec(x,keys,need,name){
  need(x!==null&&typeof x==='object'&&!isProxy(x)&&!Array.isArray(x),'use a JSON '+name+' record');
  const p=Object.getPrototypeOf(x),ks=Reflect.ownKeys(x),v=Object.create(null);
  need((!p||!isProxy(p)&&Object.getPrototypeOf(p)===null)&&ks.length<=keys.length,'invalid '+name+' record');
  for(const k of ks){const d=own(x,k);need(typeof k==='string'&&keys.includes(k)&&data(d),'unexpected '+name+' field');v[k]=d.value;}
  return v;
}
function list(x,lo,hi,need,name){
  need(!isProxy(x)&&Array.isArray(x)&&int(x.length,lo,hi),'invalid '+name+' count');
  const ks=Reflect.ownKeys(x);need(ks.pop()==='length'&&ks.length===x.length,'use dense '+name+' array');
  return ks.map((k,i)=>{const d=own(x,k);need(k===String(i)&&data(d),'unexpected '+name+' entry');return d.value;});
}
function tuple(x,n,lo,hi,need,label,fn=num){
  const v=list(x,n,n,need,label);need(v.every(a=>fn(a,lo,hi)),'invalid '+label+' range');return v;
}
function binary(s,n,need,budget,label){
  need(typeof s==='string'&&s.length===4*Math.ceil(n/3)&&s.length<=budget.left&&/^[a-zA-Z0-9+/]+={0,2}$/.test(s),'invalid '+label+' base64 or input budget');
  budget.left-=s.length;
  const b=Buffer.from(s,'base64');
  need(b.toString('base64')===s&&b.length===n&&b.every(x=>x===0||x===255),label+' needs one exact 0/255 byte per pixel');
  return b;
}
function exactRate(x,need){
  const [num,den]=tuple(x,2,1,100000,need,'dense-grid rational rate',int);
  need(num/den>=8&&num/den<=240,'output rate must be 8–240 fps');
  let a=num,b=den;while(b)[a,b]=[b,a%b];
  return {num:num/a,den:den/a};
}
function read(raw,need){
  const q=rec(raw,['format','size','rate','background','layers','anchors','witnesses','controls','policy','expectedKey'],need,'motion fill brief');
  need(q.format===KIND&&(q.expectedKey===undefined||isHash(q.expectedKey)),'unsupported fill brief or expected key');
  const [w,h]=tuple(q.size,2,24,320,need,'dense raster',int),n=w*h,rate=exactRate(q.rate,need),budget={left:MAX};
  need(n<=40000,'native raster exceeds offline scope');
  const v=rec(q.policy??{},['markerTolerance8','anchorMarkerErrorPx','witnessMarkerErrorPx','textureTolerance8','backgroundTolerance8',
    'witnessPixelTolerance8','maxWitnessChangedPct','maxWitnessMean8','maxGapFrames','maxStepPx'],need,'proof policy'),
    {markerTolerance8=7,anchorMarkerErrorPx=.44,witnessMarkerErrorPx=.75,textureTolerance8=2,backgroundTolerance8=2,
      witnessPixelTolerance8=6,maxWitnessChangedPct=.7,maxWitnessMean8=.6,maxGapFrames=8,maxStepPx=12}=v;
  need(int(markerTolerance8,0,25)&&num(anchorMarkerErrorPx,.05,.6)&&num(witnessMarkerErrorPx,.1,2)&&
    int(textureTolerance8,0,12)&&int(backgroundTolerance8,0,10)&&int(witnessPixelTolerance8,0,18)&&
    num(maxWitnessChangedPct,0,4)&&num(maxWitnessMean8,0,3)&&int(maxGapFrames,3,12)&&num(maxStepPx,.1,25),'invalid proof tolerances');
  const policy={markerTolerance8,anchorMarkerErrorPx,witnessMarkerErrorPx,textureTolerance8,backgroundTolerance8,
    witnessPixelTolerance8,maxWitnessChangedPct,maxWitnessMean8,maxGapFrames,maxStepPx};
  const bg=decodeSuppliedRGB(rec(q.background,['png','rgb8'],need,'clean background'),w,h,budget,need),rawMarks=[];
  const layers=list(q.layers,1,4,need,'front-to-back opaque layers').map(o=>{
    const f=rec(o,['id','size','template8','markers'],need,'opaque scene layer'),{id:k}=f,
      [lw,lh]=tuple(f.size,2,8,180,need,'local layer size',int);
    need(id(k)&&lw*lh<=14000,'invalid local layer size or ID');
    const template=binary(f.template8,lw*lh,need,budget,k+' opaque template');
    need(template.filter(x=>x!==0).length>=18,'local layer template lacks an actual opaque region');
    const marks=list(f.markers,2,3,need,'layer marks').map(o=>{
      const a=rec(o,['id','rgb','localCenter'],need,'local tracking mark'),{id:j}=a,
        local=tuple(a.localCenter,2,.5,179.5,need,'local fiducial center'),
        rgb=tuple(a.rgb,3,0,255,need,'fiducial RGB',int);
      need(id(j)&&local.every((x,i)=>x<[lw,lh][i]&&Number.isInteger(x-.5))&&template[Math.floor(local[1])*lw+Math.floor(local[0])]===255,
        'tracking marks must be distinct authored opaque local pixel centers');
      const m={id:j,rgb,local};rawMarks.push(m);return m;
    });
    need(marks.every((m,i)=>marks.slice(0,i).every(a=>Math.hypot(m.local[0]-a.local[0],m.local[1]-a.local[1])>=4)),
      'two separated local markers required per rigid layer');
    return {id:k,w:lw,h:lh,template,templateSha256:sha(template),marks};
  });
  need(new Set(layers.map(l=>l.id)).size===layers.length&&new Set(rawMarks.map(m=>m.id)).size===rawMarks.length&&
    rawMarks.every((m,i)=>rawMarks.slice(0,i).every(a=>colorDelta(m.rgb,0,a.rgb,0)>2*markerTolerance8)),'layer/marker IDs or colors are not distinct');
  const controls=list(q.controls,1,5,need,'fixed reference controls').map(o=>{
    const a=rec(o,['id','rect','minTexture8'],need,'reference control'),{id:k,minTexture8=5}=a,
      r=list(a.rect,4,4,need,'fixed reference region');
    need(id(k)&&r.every((x,i)=>int(x,0,i%2?h:w))&&(r[2]-r[0])*(r[3]-r[1])>=20&&r[0]<r[2]&&r[1]<r[3]&&
      num(minTexture8,3,90),'invalid unchanged textured control');
    return {id:k,rect:r,minTexture8};
  });
  const overlapping=(a,b)=>a[0]<b[2]&&b[0]<a[2]&&a[1]<b[3]&&b[1]<a[3];
  need(new Set(controls.map(c=>c.id)).size===controls.length&&
    !controls.some((a,i)=>controls.slice(0,i).some(b=>overlapping(a.rect,b.rect))),
    'fixed reference controls must be separate, disjoint, and named');
  const fps=rate.num/rate.den;
  const frames=(arr,role)=>list(arr,role==='anchor'?2:1,12,need,role+' images').map(o=>{
    const f=rec(o,role==='anchor'?['sourceFrame','png','rgb8','masks']:['sourceFrame','png','rgb8'],need,role+' frame');
    need(int(f.sourceFrame,0,100000000),'need a nonnegative exact dense-grid frame index');
    const a=decodeSuppliedRGB(f,w,h,budget,need),rgbSha256=sha(a.rgb);
    const masks=f.masks===undefined?null:rec(f.masks,layers.map(l=>l.id),need,'same-raster visible owner masks');
    need(role==='witness'||masks&&Object.keys(masks).length===layers.length,'distinct actual visible endpoint masks required for all layers');
    const packed=masks?layers.map(l=>binary(masks[l.id],n,need,budget,l.id+' visible endpoint mask')):null;
    return {sourceFrame:f.sourceFrame,...a,rgbSha256,masks:packed,maskSha256:packed?.map(sha)??null};
  });
  const anchors=frames(q.anchors,'anchor'),witnesses=frames(q.witnesses,'witness');
  const firstFrame=anchors[0].sourceFrame,exclusiveEnd=anchors.at(-1).sourceFrame+1;
  need(exclusiveEnd-firstFrame<=38&&anchors.every((f,k)=>k===0||int(f.sourceFrame-anchors[k-1].sourceFrame,3,maxGapFrames)),
    'use ordered anchor gaps of 3..maxGapFrames so some between-key frames remain unobserved');
  need(witnesses.every((f,k)=>f.sourceFrame>firstFrame&&f.sourceFrame<exclusiveEnd-1&&
    (k===0||f.sourceFrame>witnesses[k-1].sourceFrame)&&anchors.every(a=>a.sourceFrame!==f.sourceFrame))&&
    new Set([...anchors,...witnesses].map(f=>f.rgbSha256)).size===anchors.length+witnesses.length,
    'withheld frames must be unique actual between-key pictures, not repeat or anchor data');
  for(let i=1;i<anchors.length;i++){
    const a=anchors[i-1].sourceFrame,b=anchors[i].sourceFrame,k=witnesses.filter(j=>a<j.sourceFrame&&b>j.sourceFrame).length;
    need(k>=1&&k<b-a-1,'each interval needs withheld evidence and at least one independently unobserved target');
  }
  return {w,h,n,clock:{num:rate.num,den:rate.den,firstFrame,exclusiveEnd},fps,bg,anchors,witnesses,layers,rawMarks,controls,policy,expectedKey:q.expectedKey};
}
const vertices=([l,t,r,b],w,visit)=>{
  for(let y=t;y<b;y++)for(let x=l;x<r;x++)visit(y*w+x,x,y);
};
function owner(q,origins,X,Y){
  for(let k=0;k<q.layers.length;k++){
    const l=q.layers[k],o=origins[k],u=Math.floor(X-o[0]),v=Math.floor(Y-o[1]);
    if(u<0||v<0||u>=l.w||v>=l.h)continue;
    const i=v*l.w+u;
    if(l.template[i])return {k,i};
  }
  return null;
}
function fixedControls(q,rgb,origins){
  return q.controls.map(c=>{
    const sums=[0,0,0],sq=[0,0,0];let pixels=0,changed=0,covered=0,peak8=0;
    vertices(c.rect,q.w,(i,x,y)=>{
      pixels++;
      if(origins&&owner(q,origins,x+.5,y+.5))covered++;
      const d=colorDelta(q.bg.rgb,3*i,rgb,3*i);
      peak8=Math.max(peak8,d);if(d>q.policy.backgroundTolerance8)changed++;
      for(let j=0;j<3;j++){const v=q.bg.rgb[3*i+j];sums[j]+=v;sq[j]+=v*v;}
    });
    const text=Math.sqrt(Math.max(0,sq.reduce((n,x,k)=>n+x/pixels-(sums[k]/pixels)**2,0)/3));
    const reason=text<c.minTexture8?'weak_fixed_reference':covered?'moving_layer_crossed_fixed_reference':
      changed?'fixed_reference_changed':null;
    return {id:c.id,state:reason?'refused':'checked',reason,pixels,covered,changed,peak8,texture8:R(text)};
  });
}
function observed(q,f){
  return markerComponents(f.rgb,q.rawMarks,f.sourceFrame,q.w,q.h,
    {tolerance8:q.policy.markerTolerance8,minPixels:5,maxPixels:180,maxDiameter:20,minFill:.38});
}
function anchor(q,a){
  const f=observed(q,a),origins=[];
  for(const l of q.layers){
    const pts=l.marks.map(m=>f.points[m.id]);
    if(pts.some(x=>x===null))return {state:'refused',reason:'endpoint_fiducial_not_observed',diagnostic:f.diagnostic};
    const deltas=pts.map((xy,i)=>xy.map((c,k)=>c-l.marks[i].local[k])),
      shift=[0,1].map(k=>Math.round(deltas.reduce((n,m)=>n+m[k],0)/deltas.length));
    if(deltas.some(x=>Math.hypot(x[0]-shift[0],x[1]-shift[1])>q.policy.anchorMarkerErrorPx))
      return {state:'refused',reason:'endpoint_translation_residual',layer:l.id};
    origins.push(shift);
  }
  const controls=fixedControls(q,a.rgb,origins);
  if(controls.some(x=>x.state==='refused'))return {state:'refused',reason:'endpoint_fixed_control',controls};
  const tiles=q.layers.map(l=>({rgb:Buffer.alloc(3*l.w*l.h),owned:new Uint8Array(l.w*l.h)}));
  let backgroundChanged=0,maskChanged=0,visible=0,firstMismatch=null;
  for(let y=0;y<q.h;y++)for(let x=0;x<q.w;x++){
    const i=y*q.w+x,t=owner(q,origins,x+.5,y+.5);
    for(let k=0;k<q.layers.length;k++){
      if((a.masks[k][i]===255)!==(t?.k===k)){maskChanged++;firstMismatch??=[x,y,q.layers[k].id];}
    }
    if(t){const j=t.i*3;a.rgb.copy(tiles[t.k].rgb,j,i*3,i*3+3);tiles[t.k].owned[t.i]=1;visible++;}
    else if(colorDelta(a.rgb,i*3,q.bg.rgb,i*3)>q.policy.backgroundTolerance8)backgroundChanged++;
  }
  if(maskChanged||backgroundChanged)return {state:'refused',reason:maskChanged?'endpoint_visible_masks_disagree':'independent_clean_background_disagrees',
    maskChanged,backgroundChanged,firstMismatch};
  return {state:'checked',origins,tiles,visible,controls,raw:a};
}
function merge(q,a,b){
  return q.layers.map((l,k)=>{
    const A=a.tiles[k],B=b.tiles[k],S=new Uint8Array(A.owned.length),rgb=Buffer.alloc(A.rgb.length);
    for(let i=0;i<S.length;i++){
      const x=A.owned[i],y=B.owned[i];
      if(!x&&!y){S[i]=3;continue;}
      if(x&&y&&colorDelta(A.rgb,i*3,B.rgb,i*3)>q.policy.textureTolerance8){S[i]=4;continue;}
      S[i]=x&&y?1:2;
      (x?A:B).rgb.copy(rgb,i*3,i*3,i*3+3); // deterministic actual endpoint color, no guessed texture
    }
    return {S,rgb};
  });
}
function cuts(origins,k){
  const C=[0,1];
  for(const o of origins){
    const z=o[k]-Math.floor(o[k]);
    if(z>EPS&&z<1-EPS&&!C.some(a=>Math.abs(a-z)<EPS))C.push(z);
  }
  C.sort((a,b)=>a-b);
  return C.slice(1).map((v,i)=>({at:(v+C[i])*.5,length:v-C[i]}));
}
function render(q,sourceFrame,origins,layers,work){
  const xs=cuts(origins,0),ys=cuts(origins,1),c=q.n*xs.length*ys.length;
  if((work.used+=c)>MAXWORK)return null;
  const rgba=Buffer.alloc(4*q.n),mask=Buffer.alloc(q.n*3),status=new Uint8Array(q.n),counts=Object.fromEntries(classes.map(x=>[x,0]));
  for(let y=0;y<q.h;y++)for(let x=0;x<q.w;x++){
    const i=y*q.w+x,base=i*3,out=i*4,sum=[0,0,0];
    let worst=0;
    for(const dy of ys)for(const dx of xs){
      const o=owner(q,origins,x+dx.at,y+dy.at),k=o?layers[o.k].S[o.i]:0;
      worst=Math.max(worst,k);if(k>=3)continue;
      const rgb=o?layers[o.k].rgb:q.bg.rgb,origin=o?o.i*3:base,area=dx.length*dy.length;
      for(let j=0;j<3;j++)sum[j]+=area*srgb[rgb[origin+j]];
    }
    if(worst<3){rgba[out]=code(sum[0]);rgba[out+1]=code(sum[1]);rgba[out+2]=code(sum[2]);rgba[out+3]=255;}
    palette[worst].copy(mask,i*3);status[i]=worst;
    counts[classes[worst]]++;
  }
  const fixedCrossings=q.controls.map(c=>{let samples=0;vertices(c.rect,q.w,i=>{if(status[i]!==0)samples++;});return {id:c.id,samples};}).filter(x=>x.samples);
  return {sourceFrame,origins,rgba,mask,counts,fixedCrossings,subcells:xs.length*ys.length};
}
function compareWitness(q,f,out){
  const markers=observed(q,f),rows=[];
  for(let i=0;i<q.layers.length;i++)for(const m of q.layers[i].marks){
    const predicted=m.local.map((x,k)=>x+out.origins[i][k]),observed=markers.points[m.id],
      e=observed?Math.hypot(predicted[0]-observed[0],predicted[1]-observed[1]):null;
    rows.push({id:m.id,predicted,observed,errorPx:e===null?null:R(e),
      state:e===null?'unobserved':e>q.policy.witnessMarkerErrorPx+EPS?'deviated':'checked'});
  }
  let changed=0,unknown=0,sum=0,peak=0;
  for(let i=0;i<q.n;i++){
    const j=i*4;if(out.rgba[j+3]!==255){unknown++;continue;}
    const d=colorDelta(out.rgba,j,f.rgb,i*3);sum+=d;peak=Math.max(peak,d);
    if(d>q.policy.witnessPixelTolerance8)changed++;
  }
  const controls=fixedControls(q,f.rgb,out.origins),pct=100*changed/q.n,mean=sum/Math.max(1,q.n-unknown);
  const reason=controls.some(c=>c.state==='refused')?'withheld_fixed_reference_failed':
    rows.some(m=>m.state!=='checked')?'withheld_trajectory_disagrees':
    unknown?'withheld_pixel_unobserved':pct>q.policy.maxWitnessChangedPct||mean>q.policy.maxWitnessMean8?'withheld_picture_disagrees':null;
  return {state:reason?'refused':'checked',reason,sourceFrame:f.sourceFrame,sourceSha256:f.sourceSha256,
    rgbSha256:f.rgbSha256,origins:out.origins.map(a=>[...a]),marks:rows,changedPixels:changed,unknown,peak8:peak,
    meanDelta8:R(mean),changedPct:R(pct),controls};
}
function packFrame(q,row,witness,state,s){
  const imgs=[['picture',encodeDepthRGBA(q.w,q.h,row.rgba,TAG+' '+(state==='checked'?'Known source or modeled interpolation.':'Diagnostic only; unsupported alpha transparent.'))]];
  if(row.mask)imgs.push(['coverage',encodeDepthRGBA(q.w,q.h,opaqueRGBA(row.mask,q.n),TAG+' Sample support, not captured texture.')]);
  if(witness)imgs.push(['withheld',encodeDepthRGBA(q.w,q.h,opaqueRGBA(witness.rgb,q.n),TAG+' Actual supplied independent witness, not used to fit.')]);
  const out=Object.fromEntries(imgs.map(([k,b])=>[k,{sha256:sha(b),image:null}]));
  if(!Array.isArray(s?.images)||s.images.length+imgs.length>12||
    [...s.images.map(x=>x.data?.length??0),...imgs.map(x=>4*Math.ceil(x[1].length/3))].reduce((a,b)=>a+b,0)>OUT)
    return {...out,issue:'attachment_budget'};
  for(const [k,b] of imgs){
    s.images.push({mimeType:'image/png',data:b.toString('base64'),via:'supplied-fixed-camera-motion',note:TAG+' '+k});
    out[k].image=s.images.length;
  }
  return out;
}
export function createMotionFill({GtaError,s}){
  const need=(v,why)=>{if(!v)throw new GtaError('motionFill: '+why);},saved=new WeakMap();
  function plan(raw){
    const q=read(raw,need),A=q.anchors.map(a=>anchor(q,a));
    const failed=A.map((a,i)=>({...a,sourceFrame:q.anchors[i].sourceFrame})).filter(x=>x.state==='refused');
    if(failed.length)return {...scope(),state:'blocked',reason:'anchor_evidence_refused',failed};
    const work={used:0},rows=[],witnessRows=new Map(q.witnesses.map(v=>[v.sourceFrame,v])),observations=[],gaps=[];
    for(let k=0;k<A.length;k++){
      const a=A[k],f=a.raw.sourceFrame,b=A[k+1],newAnchor={sourceFrame:f,origins:a.origins,rgba:opaqueRGBA(a.raw.rgb,q.n),
        mask:null,kind:'actual_anchor',sourceSha256:a.raw.sourceSha256,witness:null,reason:null,visible:a.visible};
      rows.push(newAnchor);
      if(!b)continue;
      const end=b.raw.sourceFrame,len=end-f,move=Math.max(...a.origins.map((o,i)=>Math.hypot(o[0]-b.origins[i][0],o[1]-b.origins[i][1])))/len;
      if(move>q.policy.maxStepPx)return {...scope(),state:'blocked',reason:'native_grid_move_exceeds_budget',interval:[f,end],maxObservedStepPx:R(move)};
      const merged=merge(q,a,b);
      gaps.push({from:f,to:end,maxStepPx:R(move),witnesses:q.witnesses.filter(v=>v.sourceFrame>f&&v.sourceFrame<end).map(v=>v.sourceFrame)});
      for(let j=1;j<len;j++){
        const origins=a.origins.map((o,i)=>o.map((v,k)=>(v*(len-j)+b.origins[i][k]*j)/len)),
          row=render(q,f+j,origins,merged,work);
        if(!row)return {...scope(),state:'blocked',reason:'sample_area_work_budget'};
        const withheld=witnessRows.get(f+j),witness=withheld?compareWitness(q,withheld,row):null;
        if(witness)observations.push(witness);
        const reason=row.fixedCrossings.length?'generated_layer_crosses_fixed_reference':witness?.reason??(row.counts.disagreement?'visible_endpoint_texture_disagreement':
          row.counts.unobserved?'visible_double_hidden_disocclusion':null);
        rows.push({...row,anchors:[f,end],kind:witness?'generated_with_independent_witness':'generated_unobserved',reason,witness,sourceSha256:null});
      }
    }
    const blocked=rows.filter(x=>x.reason!==null),state=blocked.length?'blocked':'checked';
    const bindings=rows.map(row=>({sourceFrame:row.sourceFrame,kind:row.kind,sourceSha256:row.sourceSha256,rgbaSha256:sha(row.rgba),
      anchors:row.anchors??null,origins:row.origins.map(v=>v.map(R)),support:row.counts??null,fixedCrossings:row.fixedCrossings??[],reason:row.reason,
      witnessSourceSha256:row.witness?.sourceSha256??null}));
    const fillKey=sha(JSON.stringify({format:FORMAT,clock:q.clock,viewport:[q.w,q.h],background:q.bg.sourceSha256,
      layers:q.layers.map(({id,w,h,templateSha256,marks})=>({id,w,h,templateSha256,marks})),controls:q.controls,policy:q.policy,
      anchors:q.anchors.map(({sourceFrame,sourceSha256,maskSha256})=>({sourceFrame,sourceSha256,maskSha256})),
      observations,bindings}));
    if(q.expectedKey!==undefined&&q.expectedKey!==fillKey)return {...scope(),state:'blocked',reason:'fill_key_mismatch',fillKey};
    const out={...scope(),state,reason:blocked.length?'generated_frames_refused':null,fillKey,clock:{...q.clock},size:[q.w,q.h],
      gaps:structuredClone(gaps),frames:bindings.map(x=>({sourceFrame:x.sourceFrame,kind:x.kind,reason:x.reason,
        unknown:x.support?.unobserved??0,contradicted:x.support?.disagreement??0})),failedFrames:blocked.map(x=>x.sourceFrame),work:work.used};
    saved.set(out,{q,rows,bindings,state,fillKey,witnessRows});
    return out;
  }
  function frame(original,sourceFrame,opts={}){
    const r=saved.get(original);need(r,'expected original same-script motion fill with render evidence');
    const {attach=true}=rec(opts,['attach'],need,'diagnostic options');
    need(int(sourceFrame,r.q.clock.firstFrame,r.q.clock.exclusiveEnd-1)&&typeof attach==='boolean','dense frame unavailable');
    const j=sourceFrame-r.q.clock.firstFrame,row=r.rows[j];
    return {...scope(),state:row.reason?'diagnostic_refusal':'sampled',fillKey:r.fillKey,...structuredClone(r.bindings[j]),
      witness:row.witness?structuredClone(row.witness):null,images:attach?packFrame(r.q,row,r.witnessRows.get(sourceFrame),r.state,s):null};
  }
  function handoff(original){
    const r=saved.get(original);need(r,'expected original same-script motion fill evidence');
    if(r.state!=='checked')return {...scope(),state:'blocked',reason:'all_native_frames_must_be_supported',fillKey:r.fillKey};
    return {...scope(),state:'verified',fillKey:r.fillKey,clock:{...r.q.clock},size:[r.q.w,r.q.h],
      frameBindings:structuredClone(r.bindings),basis:'native integer grid with exact subpixel cell area integration',
      limits:'Witness-checked generated frames are not original source; unwitnessed outputs remain model-only predictions.'};
  }
  function picture(original){
    const r=saved.get(original);need(r?.state==='checked','only a fully supported motion fill can expose opaque delivery bytes');
    return r.rows.map(row=>{
      const b=Buffer.alloc(3*r.q.n);
      for(let i=0;i<r.q.n;i++)row.rgba.copy(b,3*i,4*i,4*i+3);
      return b;
    });
  }
  return {api:{plan,frame,handoff},picture};
}
export function install({GtaError,s}){return {globals:{motionFill:createMotionFill({GtaError,s}).api}};}
