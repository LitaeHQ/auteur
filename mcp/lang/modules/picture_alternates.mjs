// Plan a silent, exclusive, native-clock QuickTime picture alternate group.
import { isProxy } from 'node:util/types';
import { portablePath } from './delivery_bag.mjs';

export const api=[{
  name:'pictureAlternates.plan',tags:['QuickTime alternate group','picture variants','default viewing track','synchronized comparison','editorial','offline'],
  sig:'pictureAlternates.plan({format,title,clock,raster,transfer,defaultId,tracks:[{id,file,sha256}],pins:[{frame,rect,sha256RGB}]})',
  returns:'{state:"planned",clock,raster,defaultId,trackOrder,pinFrames,filesRead:false,verified:null,gameVerified:null}',
  summary:'Offline. Plan one native clock for a silent MOV with an enabled default and explicitly selectable picture alternatives. The local master checks actual synchronized shared regions, every track packet and reopened RGB frame, and the receiving default selection. No file I/O in this plan.',
  example:'const m=(id,c)=>({id,file:"renders/"+id+".mov",sha256:c.repeat(64)});return pictureAlternates.plan({format:"auteur.picture-alternates/1",title:"Night arrival variants",clock:{rate:"24000/1001",frames:24},raster:[640,360],transfer:"srgb",defaultId:"wide",tracks:[m("detail","a"),m("wide","b")],pins:[{frame:2,rect:[12,12,34,24],sha256RGB:"1".repeat(64)},{frame:12,rect:[12,12,34,24],sha256RGB:"2".repeat(64)},{frame:22,rect:[12,12,34,24],sha256RGB:"3".repeat(64)}]});',
}];

const int=(x,a,b)=>Number.isSafeInteger(x)&&x>=a&&x<=b;
const id=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,20}$/.test(x);
const rates=new Set(['24000/1001','24/1','25/1','30000/1001','30/1','48/1','50/1','60000/1001','60/1']);
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
export function install({GtaError}){
  const plans=new WeakMap(),need=(ok,s)=>{if(!ok)throw new GtaError('pictureAlternates: '+s);};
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
  function plan(x){
    const o=rec(x,['format','title','clock','raster','transfer','defaultId','tracks','pins']),
      {format,title,transfer,defaultId}=o,[w,h]=list(o.raster,2,2),clock=rec(o.clock,['rate','frames']);
    need(format==='auteur.picture-alternates/1'&&typeof title==='string'&&/^[A-Za-z0-9][A-Za-z0-9 _.(),-]{0,59}$/.test(title)&&
      ['srgb','rec709'].includes(transfer)&&int(w,32,1920)&&int(h,24,1080)&&rates.has(clock.rate)&&int(clock.frames,10,160)&&id(defaultId),
      'invalid exact rate, alternate profile, raster or explicit default');
    const paths=new Set(),ids=new Set(),files=new Set();
    const tracks=list(o.tracks,2,4).map(x=>{
      const a=rec(x,['id','file','sha256']);
      need(id(a.id)&&!ids.has(a.id.toLowerCase())&&typeof a.file==='string'&&portablePath(a.file)&&/\.mov$/i.test(a.file)&&
        !paths.has(a.file.toLowerCase())&&hash(a.sha256)&&!files.has(a.sha256),'tracks need distinct bounded names, relative MOV bytes and pinned digests');
      ids.add(a.id.toLowerCase());paths.add(a.file.toLowerCase());files.add(a.sha256);return a;
    });
    need(tracks.some(a=>a.id===defaultId)&&w*h*3*clock.frames*tracks.length<=288*1024*1024,
      'default must belong to this group; combined native decoded picture budget is bounded');
    const pins=list(o.pins,3,14).map(t=>{
      const a=rec(t,['frame','rect','sha256RGB']),[l,k,r,b]=list(a.rect,4,4);
      need(int(a.frame,1,clock.frames-2)&&int(l,0,w-6)&&int(k,0,h-4)&&int(r,l+6,Math.min(w,l+128))&&
        int(b,k+4,Math.min(h,k+96))&&hash(a.sha256RGB),
        'each shared native picture pin needs a bounded half-open ROI and known hash, both neighboring frames must exist');
      return {frame:a.frame,rect:[l,k,r,b],sha256RGB:a.sha256RGB};
    });
    const tail=clock.frames-1;
    need(pins.every((p,i)=>!i||p.frame>pins[i-1].frame)&&pins[0].frame<=tail*.24&&pins.at(-1).frame>=tail*.76&&
      pins.some(p=>p.frame>=tail*.29&&p.frame<=tail*.71)&&new Set(pins.map(p=>p.sha256RGB)).size===pins.length,
      'shared control pins must span head, interior, and tail and be distinctive');
    const cfg={format,title,clock,raster:[w,h],transfer,defaultId,tracks,pins};
    const out={state:'planned',title,clock,raster:cfg.raster,defaultId,trackOrder:tracks.map(a=>a.id),pinFrames:pins.map(a=>a.frame),
      filesRead:false,verified:null,gameVerified:null};
    plans.set(out,structuredClone(cfg));
    return out;
  }
  function local(o){need(plans.has(o),'use the original picture alternatives plan');return structuredClone(plans.get(o));}
  return {globals:{pictureAlternates:{plan}},local};
}
