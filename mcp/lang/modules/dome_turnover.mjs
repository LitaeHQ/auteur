// Plan a bound OpenEXR light-probe transfer from actual, separate local plates.
import { isProxy } from 'node:util/types';
import { portablePath } from './delivery_bag.mjs';

export const domeFaces=['front','right','back','left','up','down'];
export const api=[{
  name:'domeTurnover.plan',tags:['environment map','HDRI','cubemap','OpenEXR','panorama','IBL','spherical plate','offline'],
  sig:'domeTurnover.plan({format,title,color,faceSize,faceFovDeg,outputWidth,faces,witnesses,gate?})',
  returns:'{state:"planned",projection,raster,faces,witnesses,requiredFaceSeams:12,filesRead:false,verified:null,gameVerified:null}',
  summary:'Offline. Plan conversion of six independently identified co-centered overscanned HDR EXR faces to actual OpenEXR lat-long, requiring measured agreement on all seams and independent rectilinear witness plates before an export. No file reads in MCP, no calibration or live claims.',
  example:'const media=(file,c)=>({file:file+".exr",sha256:c.repeat(64)});const f=["front","right","back","left","up","down"];const faces={};for(let i=0;i<6;i++)faces[f[i]]=media(f[i],"abcdef"[i]);const w=(id,hash,yawDeg,pitchDeg)=>({id,...media(id,hash),view:{yawDeg,pitchDeg,rollDeg:0,fovDeg:84,raster:[128,90]}});return domeTurnover.plan({format:"auteur.dome-turnover/1",title:"Night arrival",color:"linear-rec709",faceSize:192,faceFovDeg:108,outputWidth:512,faces,witnesses:[w("frontUp","1",30,29),w("rearUp","2",210,29),w("leftDown","3",300,-28),w("rightDown","4",125,-28)]});',
}];

const int=(x,a,b)=>Number.isSafeInteger(x)&&x>=a&&x<=b;
const num=(x,a,b)=>typeof x==='number'&&Number.isFinite(x)&&x>=a&&x<=b;
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const key=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,20}$/.test(x);
const axes='world [X,Y,Z] -> OpenEXR [-X,Z,Y]; +Y world is front, +Z world is up';
export function install({GtaError}){
  const plans=new WeakMap(),need=(ok,s)=>{if(!ok)throw new GtaError('domeTurnover: '+s);};
  function value(o,k){const d=Object.getOwnPropertyDescriptor(o,k);need(d?.enumerable&&Object.hasOwn(d,'value'),'require own data fields');return d.value;}
  function rec(o,keys){
    need(o&&typeof o==='object'&&!Array.isArray(o)&&!isProxy(o),'expected own data record');
    const p=Object.getPrototypeOf(o),k=Reflect.ownKeys(o);
    need((p===null||p&&!isProxy(p)&&Object.getPrototypeOf(p)===null)&&k.every(x=>typeof x==='string'&&keys.includes(x)),
      'invalid manifest field');
    return Object.fromEntries(k.map(x=>[x,value(o,x)]));
  }
  function list(o,min,max){
    need(Array.isArray(o)&&!isProxy(o)&&int(o.length,min,max)&&Reflect.ownKeys(o).length===o.length+1,'expected dense bounded array');
    return Array.from({length:o.length},(_,i)=>value(o,i));
  }
  function media(file,sha256){
    need(typeof file==='string'&&portablePath(file)&&/\.exr$/i.test(file)&&hash(sha256),'need relative EXR and known lowercase digest');
    return {file,sha256};
  }
  function plan(x){
    const o=rec(x,['format','title','color','faceSize','faceFovDeg','outputWidth','faces','witnesses','gate']);
    const {format,title,color,faceSize,faceFovDeg,outputWidth}=o;
    need(format==='auteur.dome-turnover/1'&&typeof title==='string'&&/^[A-Za-z0-9][A-Za-z0-9 _.(),-]{0,59}$/.test(title)&&
      color==='linear-rec709'&&int(faceSize,72,768)&&num(faceFovDeg,100,118)&&int(outputWidth,192,2048)&&outputWidth%2===0,
      'need declared linear Rec.709, square bound overscan faces, and 2:1 atlas width');
    const box=rec(o.faces,domeFaces),faces=Object.fromEntries(domeFaces.map(n=>{
      const v=rec(box[n],['file','sha256']);return [n,media(v.file,v.sha256)];
    }));
    const ids=new Set(),witnesses=list(o.witnesses,3,8).map(x=>{
      const q=rec(x,['id','file','sha256','view']),v=rec(q.view,['yawDeg','pitchDeg','rollDeg','fovDeg','raster']);
      const {id,file,sha256}=q,{yawDeg,pitchDeg,rollDeg=0,fovDeg}=v,[w,h]=list(v.raster,2,2);
      need(key(id)&&!ids.has(id)&&num(yawDeg,-360,360)&&num(pitchDeg,-88,88)&&num(rollDeg,-180,180)&&num(fovDeg,45,106)&&
        int(w,48,384)&&int(h,40,384)&&h/w>=.55&&h/w<=1.25,
        'each witness needs a distinct id, valid wide known orientation and bounded raster');
      ids.add(id);
      return {id,...media(file,sha256),view:{yawDeg,pitchDeg,rollDeg,fovDeg,raster:[w,h]}};
    });
    const all=[...Object.values(faces),...witnesses],wseen=new Set(witnesses.map(v=>[(v.view.yawDeg%360+360)%360,v.view.pitchDeg].join()));
    need(new Set(all.map(v=>v.file.toLowerCase())).size===all.length&&new Set(all.map(v=>v.sha256)).size===all.length&&
      wseen.size===witnesses.length,'dome emits no result without distinct pinned faces and independent observed views');
    const g=rec(o.gate??{},['seamP95','seamWorst','witnessP95','witnessWorst']),
      gate={seamP95:g.seamP95??.04,seamWorst:g.seamWorst??.12,witnessP95:g.witnessP95??.055,witnessWorst:g.witnessWorst??.17};
    need(num(gate.seamP95,.005,.075)&&num(gate.seamWorst,gate.seamP95,.18)&&num(gate.witnessP95,.007,.08)&&num(gate.witnessWorst,gate.witnessP95,.2),
      'acceptance limits outside bounded radiance disagreement');
    const projection={kind:'OpenEXR latlong',axisTransform:axes,longitude:'left +180°, center 0°, right −180°',
      poles:'first row +90°, final row −90°',color};
    const raster=[outputWidth,outputWidth/2],cfg={format,title,color,faceSize,faceFovDeg,raster,faces,witnesses,gate,projection};
    const r={state:'planned',title,projection,raster,faces:domeFaces.slice(),witnesses:witnesses.map(w=>w.id),requiredFaceSeams:12,
      filesRead:false,verified:null,gameVerified:null};
    plans.set(r,structuredClone(cfg));
    return r;
  }
  function local(o){need(plans.has(o),'use the original dome turnover plan');return structuredClone(plans.get(o));}
  return {globals:{domeTurnover:{plan}},local};
}
