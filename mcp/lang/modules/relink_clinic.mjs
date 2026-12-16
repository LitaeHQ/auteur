// Plan a bounded, explicit relink; no timeline files or footage are read here.
import { isProxy } from 'node:util/types';
import { portablePath } from './delivery_bag.mjs';

const tags=['editorial repair','relink','broken media','preflight','restore clips','recipient','OpenTimelineIO','source frames'];
export const api=[{
  name:'relinkClinic.plan',tags,sig:'relinkClinic.plan({format,archiveSha256,currentSha256,packageKey?,requireOtio?,bindings})',
  returns:'{state:"planned",bindings,expected,filesRead:false,approvalKey:null,gameVerified:null}',
  summary:'Offline. Scope a recipient’s explicit repair of stale or missing OTIO links without editing any media. A local proposal must prove each destination from the accepted package and decoded frames; applying requires its exact fresh proposal key and writes a new editable folder. See docs/relink-clinic.md.',
  example:'return relinkClinic.plan({format:"auteur.relink-clinic/1",archiveSha256:"a".repeat(64),currentSha256:"b".repeat(64),bindings:[{clip:"arrival",mode:"bundled"}]});',
}];

const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
export function install({GtaError}) {
  const hidden=new WeakMap(),need=(x,msg)=>{if(!x)throw new GtaError('relinkClinic: '+msg);};
  function value(o,k){const d=Object.getOwnPropertyDescriptor(o,k);need(d?.enumerable&&Object.hasOwn(d,'value'),'plain own fields only');return d.value;}
  function rec(o,keys){
    need(o&&typeof o==='object'&&!Array.isArray(o)&&!isProxy(o),'expected own data record');
    const p=Object.getPrototypeOf(o),ks=Reflect.ownKeys(o);
    need((p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null)&&ks.every(k=>typeof k==='string'&&keys.includes(k)),
      'invalid relink fields');
    return Object.fromEntries(ks.map(k=>[k,value(o,k)]));
  }
  function plan(x){
    const d=rec(x,['format','archiveSha256','currentSha256','packageKey','requireOtio','bindings']);
    const {format,archiveSha256,currentSha256,packageKey,requireOtio=true,bindings}=d;
    need(format==='auteur.relink-clinic/1'&&hash(archiveSha256)&&hash(currentSha256)&&
      (!Object.hasOwn(d,'packageKey')||hash(packageKey))&&typeof requireOtio==='boolean',
      'need exact known archive and current editor document digests');
    need(Array.isArray(bindings)&&!isProxy(bindings)&&bindings.length>=1&&bindings.length<=9&&
      Reflect.ownKeys(bindings).length===bindings.length+1,'use 1–9 explicit relink targets');
    const seen=new Set(),rows=Array.from({length:bindings.length},(_,i)=>{
      const b=rec(value(bindings,i),['clip','mode','file','sha256']),{clip,mode,file,sha256}=b;
      need(typeof clip==='string'&&(clip==='@mix'||/^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(clip))&&!seen.has(clip)&&
        ['bundled','exact-copy','native-handles'].includes(mode),'relink targets must be uniquely named with an explicit mode');
      seen.add(clip);
      if(mode==='bundled'){
        need(!Object.hasOwn(b,'file')&&!Object.hasOwn(b,'sha256'),'bundled restore cannot silently substitute a separate file');
        return {clip,mode};
      }
      need(portablePath(file)&&(/\.(mov|mp4)$/i.test(file)&&clip!=='@mix'||/\.wav$/i.test(file)&&clip==='@mix')&&
        hash(sha256)&&(clip!=='@mix'||mode!=='native-handles'),'need exact digest and supported separate replacement media');
      return {clip,mode,file,sha256};
    }).sort((a,b)=>a.clip<b.clip?-1:a.clip>b.clip?1:0);
    const expected={archiveSha256,currentSha256,...(packageKey?{packageKey}:{})};
    const r={state:'planned',expected,bindings:rows.map(b=>({...b})),requireOtio,filesRead:false,approvalKey:null,gameVerified:null};
    hidden.set(r,{format,archiveSha256,currentSha256,packageKey,requireOtio,bindings:rows});return r;
  }
  function local(r){
    const p=hidden.get(r);need(p,'use the original relink scope');return structuredClone(p);
  }
  return {globals:{relinkClinic:{plan}},local};
}
