// Plan a bounded, actual-image multiview reconstruction of sampled authored
// tracking markers. No camera estimation, temporal sync inference or IO.
import {isProxy} from 'node:util/types';
import {portablePath} from './delivery_bag.mjs';
import {witnessDigest} from './take_witness.mjs';

export const api=[{
  name:'motionWitness.plan',
  sig:'motionWitness.plan({format,title,imageSize,rate,views,controls,targets,frames,detector?,gates?})',
  returns:'{state,inputSha256,clock,cameras,markers,frames,filesRead:false,verified:null,gameVerified:null}',
  summary:'Offline. Plan a witnessed sparse 3D track from actual local opaque marker views, fitting only fixed calibrated fit cameras and reserving distinct independent cameras for native reprojection. Local output is editable named STEP keys or no track.',
  example:'return motionWitness.plan(originalFixedCameraMarkerBrief);',
  tags:['multiview moving markers','fixed camera geometry','withheld reprojection','native frame 3D samples','editable gltf','offline'],
}];
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const int=(x,a,b)=>Number.isSafeInteger(x)&&x>=a&&x<=b;
const num=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b;
const label=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(x)&&!(x in Object.prototype);
const gcd=(x,y)=>y?gcd(y,x%y):x;
const scope='Bounded supplied calibrated views and author-declared same-native-frame correspondence. RGB marker observations and sampled modeled XYZ only, not calibration, true acquisition synchronization, identity, continuous motion, clearance, occlusion truth, release or gameplay.';
export function install({GtaError}){
  const saves=new WeakMap(),need=(v,msg)=>{if(!v)throw new GtaError('motionWitness: '+msg);};
  function own(o,k){
    const d=Object.getOwnPropertyDescriptor(o,k);
    need(d?.enumerable&&Object.hasOwn(d,'value'),'plain own fields required');return d.value;
  }
  function rec(o,keys){
    need(o&&typeof o==='object'&&!Array.isArray(o)&&!isProxy(o),'plain own data required');
    const p=Object.getPrototypeOf(o),ks=Reflect.ownKeys(o);
    need((p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null)&&ks.every(k=>typeof k==='string'&&keys.includes(k)),
      'unexpected fields');
    return Object.fromEntries(ks.map(k=>[k,own(o,k)]));
  }
  function list(o,min,max){
    need(Array.isArray(o)&&!isProxy(o)&&o.length>=min&&o.length<=max&&Reflect.ownKeys(o).length===o.length+1,
      'bounded dense lists required');
    return Array.from({length:o.length},(_,i)=>own(o,i));
  }
  function vec(v,b){const x=list(v,3,3);need(x.every(k=>num(k,-b,b)),'invalid bounded three-vector');return x;}
  function plan(x){
    const q=rec(x,['format','title','imageSize','rate','views','controls','targets','frames','detector','gates']);
    const {title}=q,[width,height]=list(q.imageSize,2,2),[rateNum,rateDen]=list(q.rate,2,2);
    need(q.format==='auteur.motion-witness/1'&&typeof title==='string'&&/^[A-Za-z0-9][A-Za-z0-9 .(),_-]{0,63}$/.test(title)&&
      int(width,64,480)&&int(height,64,480)&&width*height<=120000&&num(width/height,.25,4)&&int(rateNum,12,120000)&&int(rateDen,1,1001)&&
      gcd(rateNum,rateDen)===1&&num(rateNum/rateDen,12,120),'need bounded native raster, title and reduced rational sample rate');
    const d=rec(q.detector??{},['tolerance8','minPixels','maxPixels','maxDiameter','minFill']),
      detector={tolerance8:d.tolerance8??4,minPixels:d.minPixels??8,maxPixels:d.maxPixels??80,maxDiameter:d.maxDiameter??18,minFill:d.minFill??0.48};
    need(int(detector.tolerance8,0,16)&&int(detector.minPixels,4,512)&&int(detector.maxPixels,detector.minPixels,1024)&&
      int(detector.maxDiameter,4,48)&&num(detector.minFill,.3,1),'invalid compact marker detector');
    const g=rec(q.gates??{},['fixedErrorPx','fitErrorPx','withheldErrorPx','minBaselineM','minAngleDeg','maxDepthM','maxMPerPx']),
      gates={fixedErrorPx:g.fixedErrorPx??1.4,fitErrorPx:g.fitErrorPx??1.1,withheldErrorPx:g.withheldErrorPx??1.6,
        minBaselineM:g.minBaselineM??.2,minAngleDeg:g.minAngleDeg??3,maxDepthM:g.maxDepthM??80,maxMPerPx:g.maxMPerPx??.4};
    need([gates.fixedErrorPx,gates.fitErrorPx,gates.withheldErrorPx].every(x=>num(x,.15,6))&&num(gates.minBaselineM,.03,10)&&
      num(gates.minAngleDeg,1,60)&&num(gates.maxDepthM,1,200)&&num(gates.maxMPerPx,.001,4),'invalid finite geometry/evidence limits');
    const cameraIDs=new Set();
    const views=list(q.views,3,4).map(v=>{
      const c=rec(v,['id','role','pos','rotDeg','fov']);
      need(label(c.id)&&!cameraIDs.has(c.id)&&['fit','withheld'].includes(c.role)&&num(c.fov,15,115),'need distinct declared camera and role');
      cameraIDs.add(c.id);return {id:c.id,role:c.role,pos:vec(c.pos,1000),rotDeg:vec(c.rotDeg,360),fov:c.fov};
    });
    need(views.filter(x=>x.role==='fit').length>=2&&views.some(x=>x.role==='withheld'),'need at least two fit cameras and one separate withheld camera');
    for(const [i,a] of views.entries())for(const b of views.slice(0,i))
      need(Math.hypot(...a.pos.map((v,k)=>v-b.pos[k]))>=gates.minBaselineM,'a repeated or too-near camera center does not count as an independent view');
    const markerIDs=new Set(),colors=[];
    function marker(c){
      const rgb=list(c.rgb,3,3);
      need(label(c.id)&&!markerIDs.has(c.id)&&rgb.every(n=>int(n,0,255))&&Math.max(...rgb)-Math.min(...rgb)>=45,
        'need unique sufficiently distinct named color signatures');
      need(colors.every(x=>Math.max(...x.map((v,i)=>Math.abs(v-rgb[i])))>2*detector.tolerance8),
        'declared marker color tolerance boxes overlap');
      markerIDs.add(c.id);colors.push(rgb);return {id:c.id,rgb};
    }
    const controls=list(q.controls,2,6).map(k=>{const c=rec(k,['id','rgb','world']);return {...marker(c),world:vec(c.world,1000)};});
    for(const [i,a] of controls.entries())for(const b of controls.slice(0,i))
      need(Math.hypot(...a.world.map((v,k)=>v-b.world[k]))>=.02,'same 3D point does not count as two separate fixed controls');
    const targets=list(q.targets,1,3).map(k=>{
      const t=rec(k,['id','rgb','minTravelM','maxStepM']),minTravelM=t.minTravelM??0,maxStepM=t.maxStepM??10;
      need(num(minTravelM,0,50)&&num(maxStepM,.005,50),'bounded sampled travel and displacement required');
      return {...marker(t),minTravelM,maxStepM};
    });
    let first=null;const files=new Set();
    const frames=list(q.frames,2,32).map((v,i)=>{
      const f=rec(v,['frame','images']);
      if(first===null)first=f.frame;
      need(int(f.frame,0,2160000)&&f.frame===first+i,'all cameras must have contiguous exact shared source frame labels');
      const images=rec(f.images,[...cameraIDs]);
      need(Object.keys(images).length===views.length,'every native frame must supply every named view including withheld');
      return {frame:f.frame,images:Object.fromEntries(views.map(view=>{
        const a=rec(images[view.id],['file','sha256']);
        need(portablePath(a.file)&&/\.png$/i.test(a.file)&&hex(a.sha256)&&!files.has(a.file.toLowerCase()),'declare distinct relative pinned actual PNG files for all samples');
        files.add(a.file.toLowerCase());return [view.id,a];
      }))};
    });
    need(width*height*views.length*frames.length<=16000000,'decoded multiview pixel budget exceeded');
    const cfg={format:q.format,title,imageSize:[width,height],rate:[rateNum,rateDen],views,controls,targets,detector,gates,frames};
    const r={state:'planned',title,inputSha256:witnessDigest(cfg),clock:{num:rateNum,den:rateDen,firstFrame:first,frames:frames.length},
      cameras:views.map(v=>({id:v.id,role:v.role})),markers:targets.map(t=>t.id),frames:frames.length,
      declaredCorrespondence:true,acquisitionSyncVerified:null,filesRead:false,verified:null,gameVerified:null,scope};
    const out=structuredClone(r);saves.set(out,{cfg,r});return out;
  }
  function local(out){const x=saves.get(out);need(x,'use original motionWitness plan');return structuredClone(x);}
  return {globals:{motionWitness:{plan}},local};
}
