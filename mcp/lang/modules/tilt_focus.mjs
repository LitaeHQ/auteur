// Invert an authored sharp-focus plane into a bounded ideal tilted thin lens.
import {isProxy} from 'node:util/types';
import {crc32,deflateSync} from 'node:zlib';
import {axesFromRotation,obbCorners,toLocal} from './spatial.mjs';

const tags=['tilted focus plane','Scheimpflug','tilt lens','product focus','foreground background','optical blur','focus wedge'];
const demo=`const p=tiltFocus.solve({
  camera:{pos:[0,0,1.2],rotDeg:[0,0,0]},
  plane:[[-1,2.4,0],[1,2.4,0],[0,9,0]],
  lens:{focalMm:45,fNumbers:[2.8,5.6,8],maxTiltDeg:7,baselineFocusM:5},
  subjects:{
    tray:{pos:[0,2.5,0],min:[-.25,-.1,-.018],max:[.25,.25,.018],maxBlurUm:7},
    backdrop:{pos:[0,8,1.15],min:[-.4,-.08,-.06],max:[.4,.08,.08],minBlurUm:18}
  }
});`;
export const api=[
  {name:'tiltFocus.solve',sig:'tiltFocus.solve({camera,plane,lens,subjects})',
    returns:'{state:"planned"|"blocked"|"unresolved",tilt?,checks?,apertures?,executed:false,visualConfirmed:null}',
    required:['state','source','visualConfirmed'],tags,example:demo+'return p',
    summary:'Offline. Invert three world marks into an ideal tilted lens and focus-plane setting; accept a declared f-number only if all whole subject sharp/soft bounds are supported. See docs/tilt-focus.md.'},
  {name:'tiltFocus.probe',sig:'tiltFocus.probe(originalPlan,[worldPoint,...])',
    returns:'{state:"modeled",points:[{tilted,untilted}],visualConfirmed:null}',
    required:['state','points','visualConfirmed'],tags,example:demo+'return tiltFocus.probe(p,[[0,2.8,0],[0,9,0],[0,7,1.2]])',
    summary:'Offline. Read geometric blur diameter bounds for new world points under the solved and conventional reference settings; invalid rays are explicit. Not a game or image blur measurement.'},
  {name:'tiltFocus.slice',sig:'tiltFocus.slice(originalPlan,{rightM?,forwardM,upM,thresholdUm,width?,height?,attach?})',
    returns:'{state:"proxy_rendered",image,order,samples,visualConfirmed:null}',
    required:['state','order','samples','visualConfirmed'],tags,
    example:demo+'return tiltFocus.slice(p,{forwardM:[1,15],upM:[-1.6,.6],thresholdUm:12})',
    summary:'Offline. Attach synthetic depth/elevation focus maps comparing an untilted baseline to the solved tilt; separately marks uncertain and out-of-model pixels. No imagery, rendering evidence or camera calls.'}
];
const flags={source:'authored-tilted-thin-lens',executed:false,visualConfirmed:null,runtimeLens:null,
  limits:'Ideal paraxial, flat-field thin lens with a circular aperture in the lens plane; no diffraction, optical distortion, real blur, image rendering, focus motor or game evidence.'};
const own=(x,k)=>Object.getOwnPropertyDescriptor(x,k),data=d=>d&&Object.hasOwn(d,'value');
const arr=(x,a,b)=>!isProxy(x)&&Array.isArray(x)&&x.length>=a&&x.length<=b&&
  Array.from({length:x.length},(_,i)=>own(x,i)).every(data);
const copy=x=>Array.from({length:x.length},(_,i)=>own(x,i).value);
const num=(x,lo,hi)=>Number.isFinite(x)&&lo<=x&&x<=hi;
const tuple=(x,n,lo,hi)=>arr(x,n,n)&&copy(x).every(a=>num(a,lo,hi));
const nm=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,31}$/i.test(x)&&!(x in Object.prototype)&&x!=='then';
const rad=Math.PI/180,epsilon=1e-10,microns=1e6;
const dot=(a,b)=>a.reduce((s,n,i)=>s+n*b[i],0),mul=(a,n)=>a.map(x=>x*n),sub=(a,b)=>a.map((x,i)=>x-b[i]);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const extrema=x=>[Math.min(...x),Math.max(...x)];
function optics(n,gap,focal,fNumber,maxField){
  const nXZ=Math.hypot(n[0],n[2]),apertureR=focal/(2*fNumber);
  return {n,gap,focal,fNumber,apertureR,nXZ,aY:apertureR*nXZ,field:Math.tan(maxField*rad),
    Q:[n[0],n[1]-focal/gap,n[2]]};
}
function sample(o,p){
  const [x,y,z]=p,d=dot(o.n,p),slope=Math.hypot(x,z)/y;
  if(y<=.05||d<=o.focal+.002)return {reason:'front-depth'};
  if(slope>o.field+epsilon)return {reason:'outside-field'};
  const ay=o.focal*y/(d-o.focal);
  if(ay<=o.aY+1e-7)return {reason:'aperture-crosses-sensor-projection'};
  return {slope,ay,defocus:(dot(o.Q,p)-o.focal)/y};
}
function bounds(o,points){
  const rows=points.map(p=>sample(o,p)),bad=rows.findIndex(r=>r.reason);
  if(bad>=0)return {state:'outside-model',reason:rows[bad].reason,witness:bad};
  // Axial image and signed defocus are ratios of affine forms with
  // positive denominators: extreme values on a solid OBB are at corners.
  const [a,b]=extrema(rows.map(x=>x.defocus)),minAbs=a<=0&&b>=0?0:Math.min(Math.abs(a),Math.abs(b)),
    maxAbs=Math.max(Math.abs(a),Math.abs(b)),slopeMax=Math.max(...rows.map(r=>r.slope)),
    ayMin=Math.min(...rows.map(r=>r.ay)),factor=2*o.apertureR*o.gap/o.focal*microns;
  const upper=(s,y)=>Math.min(Math.hypot(1,s),1+s*o.nXZ)/(1-o.aY/y);
  // Opposite aperture points with y=0 give an exact chord, hence the lower
  // bound. For any direction the screen-projection operator norm is at
  // most hypot(1,slope), inflated by the worst longitudinal aperture offset.
  return {state:'bounded',lowerUm:minAbs*factor,upperUm:maxAbs*factor*upper(slopeMax,ayMin),
    minUpperUm:minAbs===0?0:Math.min(...rows.map(r=>Math.abs(r.defocus)*factor*upper(r.slope,r.ay))),
    maxLowerUm:maxAbs*factor,sign:a<=0&&b>=0?'crosses-focus':a>0?'positive':'negative'};
}
function verdict(b,goal){
  if(b.state!=='bounded')return 'unknown';
  const low=goal.minBlurUm,high=goal.maxBlurUm;
  if(low!==undefined&&b.minUpperUm<low-epsilon||high!==undefined&&b.maxLowerUm>high+epsilon)return 'fails';
  if((low===undefined||b.lowerUm>=low-epsilon)&&(high===undefined||b.upperUm<=high+epsilon))return 'passes';
  return 'unknown';
}
const palette={sharp:[42,193,142],soft:[100,56,108],uncertain:[235,159,68],outside:[22,27,42]};
function png(w,h,rgb){
  function chunk(type,bytes){
    const b=Buffer.alloc(bytes.length+12);
    b.writeUInt32BE(bytes.length);b.write(type,4);bytes.copy(b,8);
    b.writeUInt32BE(crc32(b.subarray(4,-4)),b.length-4);return b;
  }
  const header=Buffer.alloc(13),row=w*3,scan=Buffer.alloc((row+1)*h);
  header.writeUInt32BE(w);header.writeUInt32BE(h,4);header[8]=8;header[9]=2;
  for(let y=0;y<h;y++)rgb.copy(scan,y*(row+1)+1,y*row,(y+1)*row);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),chunk('tEXt',
    Buffer.from('Comment\x00AUTEUR OFFLINE TILTED THIN LENS DIAGRAM. LEFT UNTILTED; RIGHT TILTED. NOT GAME CAPTURE.')),
    chunk('IDAT',deflateSync(scan)),chunk('IEND',Buffer.alloc(0))]);
}
function classify(o,x,y,z,threshold){
  const r=sample(o,[x,y,z]);
  if(r.reason)return 'outside';
  const low=2*o.apertureR*o.gap/o.focal*microns*Math.abs(r.defocus),
    high=low*Math.min(Math.hypot(1,r.slope),1+r.slope*o.nXZ)/(1-o.aY/r.ay);
  return high<=threshold?'sharp':low>threshold?'soft':'uncertain';
}

export function install({GtaError,s}) {
  const saved=new WeakMap(),need=(ok,why)=>{if(!ok)throw new GtaError('tiltFocus: '+why);};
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
  function interval(x,lo,hi,label){
    const q=vector(x,2,lo,hi,label);need(q[0]<q[1],label+' needs an increasing interval');return q;
  }
  function list(x,lo,hi,label){
    need(arr(x,lo,hi),label+' needs '+lo+'..'+hi+' data entries');return copy(x);
  }
  const xyz=(v,label)=>vector(v,3,-10000,10000,label);
  function solve(input){
    const x=fields(input,['camera','plane','lens','subjects'],'solve'),
      {pos,rotDeg}=fields(x.camera,['pos','rotDeg'],'camera');
    const frame={pos:xyz(pos,'camera center'),...axesFromRotation(vector(rotDeg,3,-360,360,'camera rotation'))};
    const lens=fields(x.lens,['focalMm','fNumbers','maxTiltDeg','sensorGapMm','maxFieldDeg','baselineFocusM'],'lens');
    const {focalMm,maxTiltDeg=8,maxFieldDeg=35}=lens;
    need(num(focalMm,12,200)&&num(maxTiltDeg,0,20)&&num(maxFieldDeg,10,45),'invalid focalMm, maxTiltDeg or maxFieldDeg');
    const f=focalMm/1000, apertures=list(lens.fNumbers,1,12,'fNumbers'),
      gapRange=interval(lens.sensorGapMm??[.75*focalMm,2*focalMm],8,500,'sensorGapMm');
    need(new Set(apertures).size===apertures.length&&apertures.every(a=>num(a,.95,64)),'fNumbers must be distinct .95..64');
    const points=list(x.plane,3,3,'plane').map(p=>toLocal(frame,xyz(p,'plane mark'))),[a,b,c]=points;
    const ab=sub(b,a),ac=sub(c,a),n0=cross(ab,ac),norm=Math.hypot(...n0);
    if(norm<1e-6||norm/(Math.hypot(...ab)*Math.hypot(...ac))<.001)
      return {...flags,state:'blocked',reason:'degenerate-plane'};
    let h=mul(n0,1/norm),offset=dot(h,a);
    if(offset<0){h=mul(h,-1);offset=-offset;}
    if(offset<1e-5)return {...flags,state:'blocked',reason:'plane-through-lens'};
    const plane={normalCamera:h,offsetM:offset};
    const X=f/offset*h[0],Z=f/offset*h[2],lateral=Math.hypot(X,Z);
    if(lateral>Math.sin(maxTiltDeg*rad)+epsilon||lateral>=1)
      return {...flags,state:'blocked',reason:'tilt-travel',neededTiltDeg:lateral<=1?Math.asin(lateral)/rad:null,plane};
    const Y=Math.sqrt(1-lateral*lateral),n=[X,Y,Z],g=Y-f/offset*h[1],v=f/g;
    if(g<=0||!num(v*1000,...gapRange))return {...flags,state:'blocked',reason:'sensor-gap-travel',sensorGapMm:g>0?v*1000:null,plane};
    const tilt={degrees:Math.asin(lateral)/rad,
      towardRightUpDeg:lateral>epsilon?Math.atan2(Z,X)/rad:null,
      lensNormalCamera:n,sensorGapMm:v*1000};
    const baselineFocusM=lens.baselineFocusM??points.map(p=>p[1]).sort((a,b)=>a-b)[1];
    need(num(baselineFocusM,f+.055,1000),'baselineFocusM needs a valid object distance');
    const baselineV=f*baselineFocusM/(baselineFocusM-f);
    const groups=fields(x.subjects,null,'subjects'),ids=Object.keys(groups).sort();
    need(num(ids.length,1,12)&&ids.every(nm)&&new Set(ids.map(k=>k.toLowerCase())).size===ids.length,'use 1..12 distinct named subjects');
    const specs=ids.map(id=>{
      const q=fields(groups[id],['pos','min','max','rotDeg','minBlurUm','maxBlurUm','point'],id);
      const {minBlurUm,maxBlurUm}=q;
      need((minBlurUm!==undefined||maxBlurUm!==undefined)&&[minBlurUm,maxBlurUm].every(v=>v===undefined||num(v,0,10000))&&
        (minBlurUm===undefined||maxBlurUm===undefined||minBlurUm<=maxBlurUm),id+' needs ordered sharp/soft blur limits in micrometres');
      const corners=Object.hasOwn(q,'point')?(()=>{
        need(!['pos','min','max','rotDeg'].some(k=>Object.hasOwn(q,k)),id+' choose point or oriented box');
        return [xyz(q.point,id+' point')];
      })():(()=>{
        const lo=vector(q.min,3,-100,100,id+' box min'),hi=vector(q.max,3,-100,100,id+' box max');
        need(lo.every((k,i)=>hi[i]>=k),id+' box min exceeds max');
        return obbCorners({pos:xyz(q.pos,id+' box pos'),
          ...axesFromRotation(vector(q.rotDeg??[0,0,0],3,-360,360,id+' box rotation'))},lo,hi);
      })();
      return {id,local:corners.map(p=>toLocal(frame,p)),minBlurUm,maxBlurUm};
    });
    let accepted;
    const reported=apertures.map(N=>{
      const o=optics(n,v,f,N,maxFieldDeg),base=optics([0,1,0],baselineV,f,N,maxFieldDeg);
      const marks=points.map(p=>sample(o,p)),bad=marks.findIndex(p=>p.reason);
      if(bad>=0)return {fNumber:N,state:'unknown',reason:'plane-mark-outside-model',witness:bad,detail:marks[bad].reason};
      const checks=Object.fromEntries(specs.map(row=>{
        const q=bounds(o,row.local);
        return [row.id,{state:verdict(q,row),tilted:q,untilted:bounds(base,row.local),
          target:{minBlurUm:row.minBlurUm??null,maxBlurUm:row.maxBlurUm??null}}];
      }));
      const values=Object.values(checks),state=values.every(x=>x.state==='passes')?'passes':
        values.some(x=>x.state==='fails')?'fails':'unknown';
      if(state==='passes'&&!accepted)accepted={o,base,checks};
      const witness=ids.find(k=>checks[k].state===state);
      return {fNumber:N,state,subjectStates:Object.fromEntries(ids.map(k=>[k,checks[k].state])),
        ...(state!=='passes'?{witness,limiting:{target:checks[witness].target,modeled:checks[witness].tilted}}:{})};
    });
    const details={...flags,tilt,plane,baselineFocusM,
      referencePlaneErrorM:Math.max(...points.map(p=>Math.abs(dot(h,p)-offset))),apertures:reported};
    if(!accepted)return {...details,state:reported.every(r=>r.state==='fails')?'blocked':'unresolved',reason:'no-verified-aperture'};
    const out=structuredClone({...details,state:'planned',fNumber:accepted.o.fNumber,checks:accepted.checks});
    saved.set(out,{frame,o:accepted.o,base:accepted.base});
    return out;
  }
  function original(p){
    const q=saved.get(p);need(q,'expected original feasible solve result');return q;
  }
  function probe(p,input){
    const {frame,o,base}=original(p);
    const rows=list(input,1,32,'probe points').map(v=>{
      const world=xyz(v,'probe point'),q=toLocal(frame,world);
      return {world,tilted:bounds(o,[q]),untilted:bounds(base,[q])};
    });
    return {...flags,state:'modeled',points:rows};
  }
  function slice(p,options){
    const {o,base}=original(p),q=fields(options,['rightM','forwardM','upM','thresholdUm','width','height','attach'],'slice');
    const {rightM=0,thresholdUm,width=160,height=96,attach=true}=q;
    need(num(rightM,-100,100)&&num(thresholdUm,.1,10000)&&typeof attach==='boolean','invalid slice offset, threshold or attach');
    need(Number.isInteger(width)&&num(width,64,256)&&Number.isInteger(height)&&num(height,48,160),'slice raster must be 64..256 by 48..160');
    const [a,b]=interval(q.forwardM,.051,500,'forwardM'),[l,h]=interval(q.upM,-100,100,'upM');
    const totalW=width*2+4,rgb=Buffer.alloc(totalW*height*3,14),samples=[];
    [base,o].forEach((m,k)=>{
      const count={sharp:0,soft:0,uncertain:0,outside:0};
      for(let y=0;y<height;y++)for(let x=0;x<width;x++){
        const Y=a+(b-a)*(x+.5)/width,Z=h-(h-l)*(y+.5)/height,type=classify(m,rightM,Y,Z,thresholdUm);
        count[type]++;
        const i=(y*totalW+k*(width+4)+x)*3;
        [rgb[i],rgb[i+1],rgb[i+2]]=palette[type];
      }
      samples.push(count);
    });
    let image=null,issue=null;
    if(attach){
      need(Array.isArray(s?.images),'image attachments unavailable');
      const data=png(totalW,height,rgb).toString('base64');
      if(s.images.length>=12)issue='attachment_count_budget';
      else if(s.images.reduce((n,x)=>n+(x.data?.length??0),0)+data.length>8*1024*1024)issue='attachment_bytes_budget';
      else {
        s.images.push({data,mimeType:'image/png',via:'supplied-proxy',note:'OFFLINE OPTICAL DIAGRAM, not game capture.'});
        image=s.images.length;
      }
    }
    return {...flags,state:'proxy_rendered',image,issue,order:['untilted','tilted'],
      frame:'camera-forward and camera-up cross-section at supplied camera-right offset, pixel-centre samples',
      rightM,forwardM:[a,b],upM:[l,h],thresholdUm,fNumber:o.fNumber,palette:structuredClone(palette),samples};
  }
  return {globals:{tiltFocus:{solve,probe,slice}}};
}
