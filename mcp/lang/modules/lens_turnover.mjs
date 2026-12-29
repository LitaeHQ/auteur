// Plan a bounded real-image radial lens calibration and physical-media
// turnover. Renderer owns image access; planning never queries the game.
import {isProxy} from 'node:util/types';
import {portablePath} from './delivery_bag.mjs';
import {witnessDigest} from './take_witness.mjs';

export const api=[{
  name:'lensTurnover.plan',sig:'lensTurnover.plan({format,title,imageSize,transfer,verticalFovDeg,opticalCenter,plates,detector?,gates?})',
  returns:'{state,inputSha256,imageSize,plates,filesRead:false,verified:null,gameVerified:null}',
  summary:'Offline. Plan actual pinned surveyed RGB lens plates, fit only distinct calibration views, and hold entire physical viewpoints out. Local turnover re-detects saved rectified pixels and delivers reciprocal float STMaps. See lensTurnover.schema().',
  example:'return lensTurnover.plan(originalSurveyedLensPlateSpec);',
  tags:['source optical calibration','actual lens chart PNG','radial rectification','independent withheld pose','measured EXR STMap','offline'],
},{
  name:'lensTurnover.schema',sig:'lensTurnover.schema()',returns:'{format,plates,detector,gates,local,scope}',
  summary:'Read exact file-byte pins, known camera geometry, reserved and independently held-out lens chart marks, optical transfer, and CLI tags. No image access or game control.',
  example:'return lensTurnover.schema();',
  tags:['physical chart workflow','native undistort schema','lens STMap handoff','offline'],
}];
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const label=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(x)&&!(x in Object.prototype);
const num=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b,int=(x,a,b)=>Number.isSafeInteger(x)&&x>=a&&x<=b;
const distance=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
const format='auteur.lens-turnover/1';
const detectorDefaults={tolerance8:7,minPixels:7,maxPixels:140,maxDiameter:23,minFill:.43};
const gateDefaults={fitPx:.65,reservedPx:.85,externalPx:1.05,rectifiedPx:1.15,minWitnessRadius:.53,minBaselineM:.25};
const scope='Bounded supplied opaque SDR lens plates, calibrated radial correspondence conditional on declared surveyed 3D geometry, camera poses, vertical FOV and optical center. No camera pose/intrinsic estimation or game calls. No claim for tangential optics, crop, other lenses/settings, dynamic scenes, or radii outside measured support.';

export function install({GtaError}){
  const values=new WeakMap(),need=(v,msg)=>{if(!v)throw new GtaError('lensTurnover: '+msg);};
  function own(o,k){const d=Object.getOwnPropertyDescriptor(o,k);need(d?.enumerable&&Object.hasOwn(d,'value'),'plain own fields required');return d.value;}
  function rec(o,keys,where){
    need(o&&typeof o==='object'&&!Array.isArray(o)&&!isProxy(o),'expected '+where+' record');
    const p=Object.getPrototypeOf(o),ks=Reflect.ownKeys(o);
    need((p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null)&&ks.every(k=>typeof k==='string'&&keys.includes(k)),
      'unexpected '+where+' fields');
    return Object.fromEntries(ks.map(k=>[k,own(o,k)]));
  }
  function list(o,min,max,where){
    need(Array.isArray(o)&&!isProxy(o)&&o.length>=min&&o.length<=max&&Reflect.ownKeys(o).length===o.length+1,
      where+' must be bounded and dense');
    return Array.from({length:o.length},(_,i)=>own(o,i));
  }
  function tuple(o,n,lo,hi,where){
    const v=list(o,n,n,where);need(v.every(x=>num(x,lo,hi)),'invalid bounded '+where);return v;
  }
  function plan(x){
    const q=rec(x,['format','title','transfer','imageSize','verticalFovDeg','opticalCenter','plates','detector','gates'],'lens source'),
      {title,verticalFovDeg,transfer}=q, imageSize=tuple(q.imageSize,2,128,480,'native image size'),
      opticalCenter=tuple(q.opticalCenter,2,.35,.65,'optical center');
    need(q.format===format&&typeof title==='string'&&/^[A-Za-z0-9][A-Za-z0-9 .(),_-]{0,63}$/.test(title)&&transfer==='srgb8'&&
      imageSize.every(n=>Number.isSafeInteger(n))&&imageSize[0]*imageSize[1]<=192000&&num(imageSize[0]/imageSize[1],.5,2.4)&&
      num(verticalFovDeg,15,115),'need bounded native sRGB8 raster, version and declared vertical FOV');
    const detector={...detectorDefaults,...rec(q.detector??{},Object.keys(detectorDefaults),'detector')};
    need(int(detector.tolerance8,0,20)&&int(detector.minPixels,4,256)&&int(detector.maxPixels,detector.minPixels,2048)&&
      int(detector.maxDiameter,4,52)&&num(detector.minFill,.30,1),'invalid compact color marker decoder');
    const gates={...gateDefaults,...rec(q.gates??{},Object.keys(gateDefaults),'lens gates')};
    need([gates.fitPx,gates.reservedPx,gates.externalPx,gates.rectifiedPx].every(x=>num(x,.1,4))&&
      num(gates.minWitnessRadius,.45,.95)&&num(gates.minBaselineM,.06,8),'use bounded pixel/radius/baseline gates');
    const ids=new Set(),paths=new Set(),shas=new Set();
    function unique(set,k){const p=k.toLowerCase();if(set.has(p))return false;set.add(p);return true;}
    const plates=list(q.plates,3,4,'surveyed plates').map(e=>{
      const p=rec(e,['id','role','file','sha256','pos','rotDeg','marks'],'plate');
      need(label(p.id)&&unique(ids,p.id)&&['calibration','withheld'].includes(p.role)&&portablePath(p.file)&&/\.png$/i.test(p.file)&&
        unique(paths,p.file)&&hex(p.sha256)&&unique(shas,p.sha256),'need distinct named views, actual PNG files and source byte digests');
      const pos=tuple(p.pos,3,-1000,1000,'surveyed camera position'),rotDeg=tuple(p.rotDeg,3,-360,360,'surveyed camera rotation'),
        marksSeen=new Set(),colors=[];
      const marks=list(p.marks,p.role==='calibration'?8:4,p.role==='calibration'?16:14,'surveyed marks').map(e=>{
        const m=rec(e,['id','role','world','rgb'],'survey mark'),rgb=tuple(m.rgb,3,0,255,'marker color'),
          world=tuple(m.world,3,-1000,1000,'surveyed world metres');
        need(label(m.id)&&unique(marksSeen,m.id)&&['fit','check'].includes(m.role)&&
          rgb.every(Number.isSafeInteger)&&Math.max(...rgb)-Math.min(...rgb)>=45&&
          colors.every(old=>Math.max(...old.map((v,j)=>Math.abs(v-rgb[j])))>2*detector.tolerance8),
          'within each plate marks must be distinct, use explicit fit/check roles and disjoint color signatures');
        colors.push(rgb);return {id:m.id,role:m.role,world,rgb};
      });
      const fit=marks.filter(m=>m.role==='fit').length;
      need(p.role==='calibration'?fit>=4&&marks.length-fit>=4:fit===0,
        'calibration views must have four fit and four reserved marks; wholly withheld views contain only check marks');
      for(const [i,a] of marks.entries())for(const b of marks.slice(0,i))
        need(distance(a.world,b.world)>=.02,'coincident world positions do not count as separate optical marks');
      return {id:p.id,role:p.role,file:p.file,sha256:p.sha256,pos,rotDeg,marks};
    });
    need(plates.filter(p=>p.role==='calibration').length>=2&&plates.some(p=>p.role==='withheld'),'need two calibration views and one wholly withheld view');
    for(const [i,a] of plates.entries())for(const b of plates.slice(0,i))
      need(distance(a.pos,b.pos)>=gates.minBaselineM,'a repeated or too-near camera center does not count as an independent plate');
    const m={format,title,transfer,imageSize,verticalFovDeg,opticalCenter,detector,gates,plates};
    const r={state:'planned',title,inputSha256:witnessDigest(m),imageSize,transfer,plates:plates.map(p=>({id:p.id,role:p.role,marks:p.marks.length})),
      filesRead:false,verified:null,gameVerified:null,scope};
    const out=structuredClone(r);values.set(out,{m,r});return out;
  }
  function schema(){return {format,transfer:'srgb8',imageSize:['native width 128..480','native height 128..480'],
    verticalFovDeg:'shared known lens FOV; no estimate',opticalCenter:['normalized optical center X','normalized optical center Y (down)'],
    plates:[{id:'portable unique label',role:'calibration or wholly withheld',file:'relative actual opaque PNG',
      sha256:'independently expected PNG file bytes',pos:['camera X','Y','Z'],rotDeg:['pitch X','roll Y','yaw Z'],
      marks:[{id:'name within plate',role:'fit or check',world:['surveyed X','Y','Z'],rgb:['sRGB8 red','green','blue']}]}],
    detector:detectorDefaults,gates:gateDefaults,requires:'3–4 plates at distinct surveyed positions; at least two calibration plates and one wholly withheld viewpoint, nonoverlapping colors per plate, checks in all four image quadrants.',
    local:{build:'node tools/export/export-lens-turnover.mjs --spec LENS.json --out NEW-directory',
      reopen:'node tools/export/export-lens-turnover.mjs --spec LENS.json --verify EXISTING-directory'},scope};}
  function local(out){const x=values.get(out);need(x,'use original lensTurnover plan');return structuredClone(x);}
  return {globals:{lensTurnover:{plan,schema:()=>structuredClone(schema())}},local};
}
