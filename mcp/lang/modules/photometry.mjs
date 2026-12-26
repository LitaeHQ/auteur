// Bounded authored/supplied Type C candela grid and direct far-field illuminance.
// No instrument, host, game, electrical or regulator access.
import { isProxy } from 'node:util/types';

const tags=['photometry','candela','IES fixture','light photometrics','lux','stage lighting','lamp throw','light profile','lighting interchange'];
const ex='const p=photometry.profile({format:"auteur.photometry/1",title:"Rehearsal key",verticalDeg:[0,30,60,90,120,150,180],horizontalDeg:[0],candelaCd:[[900,700,400,0,0,0,0]],checks:[{id:"near",verticalDeg:15,horizontalDeg:0,candelaCd:800,toleranceCd:1},{id:"edge",verticalDeg:75,horizontalDeg:0,candelaCd:200,toleranceCd:1}]}); ';
export const api=[
  {name:'photometry.profile',tags,sig:'photometry.profile({format,title,verticalDeg,horizontalDeg,candelaCd,checks,expectedFlux?,openingM?,inputWatts?})',
    returns:'{state:"modeled"|"blocked",totalLumens,downwardLumens,checks,reason?,executed:false,fixtureVerified:null}',
    summary:'Offline. Validate a full Type C angular candela web with held-out intermediate angles; analytically integrate modeled total/downward lumens and optionally gate on a supplied lumen measurement. Export a real IES distribution via tools/export/export-photometry-ies.mjs. No luminaire measurement, certification, or render/live control. See docs/photometry.md.',
    example:ex+'return p;'},
  {name:'photometry.intensity',tags,sig:'photometry.intensity(originalProfile,[[verticalDeg,horizontalDeg],...])',
    returns:'{state:"modeled",rows:[{verticalDeg,horizontalDeg,candelaCd}],executed:false,fixtureVerified:null}',
    summary:'Offline. Query the declared angular domain of an original successful profile using bounded bilinear candela interpolation. This does not read a physical fixture.',example:ex+'return photometry.intensity(p,[[25,0],[53,120]]);'},
  {name:'photometry.lux',tags,sig:'photometry.lux(originalProfile,{origin,axis,azimuthZero,level?,minDistanceM?},[{id,pos,normal},...])',
    returns:'{state:"modeled",rows:[{id,state,verticalDeg?,horizontalDeg?,distanceM,candelaCd?,predictedLux?}],executed:false,fixtureVerified:null}',
    summary:'Offline. Project supplied candela into modeled direct illuminance using aim, azimuth, inverse-square falloff and receiver incidence. Withhold near-field estimates. Does not account for occlusion, bounce, camera response, or real fixture dimmer curves.',
    example:ex+'return photometry.lux(p,{origin:[0,0,3],axis:[0,0,-1],azimuthZero:[1,0,0]},[{id:"stage",pos:[0,0,1],normal:[0,0,1]}]);'},
];

const rad=Math.PI/180,deg=180/Math.PI,finite=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b;
const int=(x,a,b)=>Number.isInteger(x)&&finite(x,a,b);
const id=s=>typeof s==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(s);
const titleOk=s=>typeof s==='string'&&/^[A-Za-z0-9][A-Za-z0-9 ._(),-]{0,55}$/.test(s);
const norm=p=>Math.hypot(...p),dot=(a,b)=>a.reduce((s,x,k)=>s+x*b[k],0);
const scale=(a,k)=>a.map(v=>v*k),sub=(a,b)=>a.map((x,i)=>x-b[i]);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const clamp=x=>Math.min(1,Math.max(-1,x));
const round=(x,p=6)=>+x.toFixed(p)||0;
const scope={source:'supplied-candela-web',executed:false,fixtureVerified:null,
  limits:'Authored point-source angular photometry with supplied witness data. No independently measured fixture, optics, spectral response, shadows, bounce or actual game lighting.'};

function bracket(x,steps) {
  let lo=0,hi=steps.length-1;
  while(hi-lo>1){const mid=(hi+lo)>>1;if(steps[mid]<=x)lo=mid;else hi=mid;}
  return [lo,(x-steps[lo])/(steps[lo+1]-steps[lo])];
}
const mix=(a,b,t)=>a+(b-a)*t;
function candela(p,theta,phi) {
  const [v,s]=bracket(theta,p.v);
  const a=p.values;
  const [h,t]=p.h.length===1?[0,0]:bracket(phi,p.h);
  const l=mix(a[h][v],a[h][v+1],s);
  return t===0?l:mix(l,mix(a[h+1][v],a[h+1][v+1],s),t);
}

function flux(p,cutoff) {
  let total=0;
  // Exact integral of a linearly interpolated intensity, weighted by sin(theta).
  // Azimuth can be integrated first because the model is also linear in phi.
  for(let j=0;j<p.v.length-1&&p.v[j]<cutoff;j++) {
    const a=rad*p.v[j],b=rad*Math.min(cutoff,p.v[j+1]),span=rad*(p.v[j+1]-p.v[j]);
    let begin=0,end=0;
    for(let i=0;i<Math.max(1,p.h.length-1);i++){
      const left=p.values[i],right=p.values[i+1]??left,az=p.h.length===1?2*Math.PI:rad*(p.h[i+1]-p.h[i]);
      begin+=az*(left[j]+right[j])/2;end+=az*(left[j+1]+right[j+1])/2;
    }
    const slope=(end-begin)/span;
    total+=begin*(Math.cos(a)-Math.cos(b))+slope*(Math.sin(b)-Math.sin(a)-(b-a)*Math.cos(b));
  }
  return total;
}

function lines(xs) {
  const rows=[];let current='';
  for(const x of xs) {
    const token=String(x);
    if(current.length&&current.length+token.length+1>75){rows.push(current);current='';}
    current=current?current+' '+token:token;
  }
  if(current)rows.push(current);
  return rows;
}
function ies(p) {
  // Emitting one rotational row lets some legacy cubic readers synthesize
  // only a 0/360 interval and weight it against zero-valued phantom samples.
  // Emit the same data at full Type C planes, with close seam neighbors to
  // confine implementations that treat the upper lookup boundary as exclusive.
  const h=p.h.length===1?[0,.001,90,180,270,359.999,360]:p.h;
  const values=p.h.length===1?h.map(()=>p.values[0]):p.values;
  return ['IESNA:LM-63-2002','[TEST] AUTEUR-SUPPLIED-PROFILE','[TESTLAB] NOT A LAB REPORT',
    '[ISSUEDATE] NOT APPLICABLE','[MANUFAC] NOT SPECIFIED','[LUMCAT] '+p.title,
    '[OTHER] MODELED CANDLEPOWER FROM SUPPLIED DATA','TILT=NONE',
    ['1','-1','1',p.v.length,h.length,1,2,...p.opening].join(' '),
    '1 1 '+p.inputWatts,
    ...lines(p.v),...lines(h),...values.flatMap(lines),''].join('\r\n');
}

export function install({GtaError}) {
  const saved=new WeakMap();
  const need=(ok,msg)=>{if(!ok)throw new GtaError('photometry: '+msg);};
  function value(o,k) {
    const d=Object.getOwnPropertyDescriptor(o,k);
    need(d?.enumerable&&Object.hasOwn(d,'value'),'plain own data fields required');
    return d.value;
  }
  function rec(o,keys,where) {
    need(o&&typeof o==='object'&&!Array.isArray(o)&&!isProxy(o),'expected '+where+' record');
    const p=Object.getPrototypeOf(o), xs=Reflect.ownKeys(o);
    need((p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null)&&xs.every(k=>typeof k==='string'&&keys.includes(k)),
      'invalid '+where+' fields');
    return Object.fromEntries(xs.map(k=>[k,value(o,k)]));
  }
  function list(o,min,max,where) {
    need(Array.isArray(o)&&!isProxy(o)&&int(o.length,min,max)&&Reflect.ownKeys(o).length===o.length+1,
      'expected dense bounded '+where+' array');
    return Array.from({length:o.length},(_,i)=>value(o,i));
  }
  function triple(v,a,b,where) {
    const x=list(v,3,3,where);need(x.every(y=>finite(y,a,b)),'invalid '+where+' coordinates');return x;
  }
  function unit(v,name) {
    const x=triple(v,-1e4,1e4,name),n=norm(x);need(n>1e-8,name+' must be nonzero');return scale(x,1/n);
  }
  function profile(input) {
    const o=rec(input,['format','title','verticalDeg','horizontalDeg','candelaCd','checks','expectedFlux','openingM','inputWatts'],'profile');
    need(o.format==='auteur.photometry/1'&&titleOk(o.title),'need auteur.photometry/1 and a portable ASCII title');
    const v=list(o.verticalDeg,7,73,'vertical angle').map(ang=>{need(finite(ang,0,180),'vertical angle outside 0..180');return round(ang);});
    const h=list(o.horizontalDeg,1,73,'horizontal angle').map(ang=>{need(finite(ang,0,360),'horizontal angle outside 0..360');return round(ang);});
    const ordered=(a,min,max)=>a.every((x,i)=>!i||finite(x-a[i-1],min,max));
    need(v[0]===0&&v.at(-1)===180&&ordered(v,.05,30),'vertical grid must span 0..180 in ordered increments of .05..30 degrees');
    need(h[0]===0&&(h.length===1||h.at(-1)===360&&ordered(h,.05,90)),'use rotational [0] or a full 0..360 horizontal grid with gaps at most 90 degrees');
    const values=list(o.candelaCd,h.length,h.length,'candela row').map(row=>list(row,v.length,v.length,'candela cell').map(x=>{
      need(finite(x,0,1e7),'candela must be finite and nonnegative');return round(x);
    }));
    need(values.every(r=>r[0]===values[0][0]&&r.at(-1)===values[0].at(-1)),'same vertical pole must have one candela value');
    need(values[0].every((x,i)=>x===values.at(-1)[i]),'0/360 degree seam must close exactly');
    need(values.some(r=>r.some(x=>x>0)),'profile emits no modeled light');
    const opening=triple(o.openingM??[0,0,0],0,10,'luminous opening').map(x=>round(x));
    const inputWatts=o.inputWatts??0;need(finite(inputWatts,0,20000),'invalid input watts declaration');
    const p={v,h,values,opening,inputWatts:round(inputWatts),title:o.title};
    const seen=new Set(), intersections=[];
    const tests=list(o.checks,2,18,'held-out check').map(x=>{
      const {id:name,verticalDeg:t,horizontalDeg:a,candelaCd:expect,toleranceCd:tol}=rec(x,['id','verticalDeg','horizontalDeg','candelaCd','toleranceCd'],'check');
      need(id(name)&&!seen.has(name)&&finite(t,.001,179.999)&&finite(a,0,359.999)&&finite(expect,0,1e7)&&finite(tol,.001,1e5),
        'give unique check IDs, non-pole angles, target candela and tolerances');
      need(v.every(z=>Math.abs(z-t)>.001)&&(h.length===1||h.every(z=>Math.abs(z-a)>.001))&&
        !intersections.some(q=>Math.abs(q[0]-t)<.001&&(h.length===1||Math.abs(q[1]-a)<.001)),
        'checks must be distinct and between grid samples on each measured axis');
      seen.add(name);intersections.push([t,a]);
      const d=candela(p,t,a),error=Math.abs(d-expect);
      return {id:name,verticalDeg:t,horizontalDeg:a,predictedCd:round(d),expectedCd:expect,errorCd:round(error),toleranceCd:tol,withinTolerance:error<=tol+1e-8};
    });
    let fluxCheck=null;
    const total=flux(p,180),down=flux(p,90);
    if(o.expectedFlux!==undefined){
      const {totalLumens,tolerancePercent}=rec(o.expectedFlux,['totalLumens','tolerancePercent'],'flux check');
      need(finite(totalLumens,.001,2e8)&&finite(tolerancePercent,.01,50),'give checked lumen total and positive tolerance percent');
      const error=100*Math.abs(total-totalLumens)/totalLumens;
      fluxCheck={expectedLumens:totalLumens,errorPercent:round(error),tolerancePercent,withinTolerance:error<=tolerancePercent+1e-10};
    }
    const failed=tests.find(x=>!x.withinTolerance);
    const report={...scope,state:'modeled',title:p.title,symmetry:h.length===1?'rotational':'asymmetric-full-azimuth',
      verticalSamples:v.length,horizontalSamples:h.length,totalLumens:round(total),downwardLumens:round(down),
      maxCandela:Math.max(...values.flat()),checks:tests,fluxCheck};
    if(failed)return {...report,state:'blocked',reason:'held-out-candela-mismatch',failedCheck:failed.id};
    if(fluxCheck&&!fluxCheck.withinTolerance)return {...report,state:'blocked',reason:'luminous-flux-mismatch'};
    saved.set(report,p);
    return report;
  }
  function get(r){const p=saved.get(r);need(p,'use the original successful photometry.profile receipt in this run');return p;}
  function intensity(r,pts){
    const p=get(r);
    return {...scope,state:'modeled',rows:list(pts,1,32,'angular sample').map(x=>{
      const [t,a]=list(x,2,2,'angular point');
      need(finite(t,0,180)&&finite(a,0,360),'angles outside 0..180 elevation or 0..360 azimuth');
      return {verticalDeg:t,horizontalDeg:a,candelaCd:round(candela(p,t,a))};
    })};
  }
  function lux(r,v,targets){
    const p=get(r),{origin,axis,azimuthZero,level=1,minDistanceM=Math.max(.25,5*Math.max(...p.opening))}
      =rec(v,['origin','axis','azimuthZero','level','minDistanceM'],'fixture placement');
    const from=triple(origin,-1e4,1e4,'fixture origin'),aim=unit(axis,'aim axis'),zero=unit(azimuthZero,'azimuth zero');
    need(Math.abs(dot(aim,zero))<1e-6&&finite(level,0,1)&&finite(minDistanceM,Math.max(.05,5*Math.max(...p.opening)),1000),
      'give perpendicular aim and azimuth-zero vectors, a level of 0..1, and valid minimum far-field distance');
    // Orthogonalize the tiny accepted input error instead of rotating the azimuth basis.
    const q0=sub(zero,scale(aim,dot(aim,zero))),ref=scale(q0,1/norm(q0));
    const side=cross(aim,ref),seen=new Set();
    return {...scope,state:'modeled',minimumDistanceM:minDistanceM,rows:list(targets,1,32,'receiving patch').map(q=>{
      const {id:name,pos,normal}=rec(q,['id','pos','normal'],'receiving patch'),point=triple(pos,-1e4,1e4,'receiver position'),n=unit(normal,'receiver normal');
      need(id(name)&&!seen.has(name),'receivers need unique names');seen.add(name);
      const d=sub(point,from),len=norm(d),dist=round(len);
      if(len<minDistanceM)return {id:name,state:'near-field-unmodeled',distanceM:dist,predictedLux:null};
      const direction=scale(d,1/len),verticalDeg=Math.acos(clamp(dot(aim,direction)))*deg;
      const x=dot(ref,direction),y=dot(side,direction),horizontalDeg=Math.hypot(x,y)<1e-12?0:(Math.atan2(y,x)*deg+360)%360;
      const value=level*candela(p,verticalDeg,horizontalDeg),cos=Math.max(0,clamp(-dot(direction,n)));
      return {id:name,state:cos>0?'modeled':'receiver-backface',distanceM:dist,verticalDeg:round(verticalDeg),horizontalDeg:round(horizontalDeg),
        receiverCosine:round(cos),candelaCd:round(value),predictedLux:round(value*cos/(len*len))};
    })};
  }
  return {globals:{photometry:{profile,intensity,lux}},text:r=>ies(get(r))};
}
