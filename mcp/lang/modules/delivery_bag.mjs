// Plan a portable production delivery without touching files, sharing or claiming readiness.
import { isProxy } from 'node:util/types';

const tags=['production handoff','editorial turnover','artifact package','delivery manifest','BagIt','lineage','technical review','checksums'];
const sample='return deliveryBag.plan({format:"auteur.delivery-bag/1",title:"Night arrival",revision:"cut-02",intent:"draft",requiredRoles:["production-notes"],entries:[{id:"notes",role:"production-notes",file:"notes.md",sha256:"a".repeat(64)}]});';
export const api=[{
  name:'deliveryBag.plan',tags,sig:'deliveryBag.plan({format,title,revision,intent,requiredRoles,entries})',
  returns:'{state:"planned"|"blocked",order,entries,issues,integrityVerified:null,authorshipVerified:null,gameVerified:null,executed:false}',
  summary:'Offline. Plan a portable, reproducible production bag over separately named artefacts, dependencies and optional role-specific receipts. This function checks only supplied manifest geometry; tools/post/pack-delivery-bag.mjs verifies actual bytes, references and technical receipts before writing a BagIt tar. No upload, sharing or game readiness claim. See docs/delivery-bag.md.',
  example:sample,
}];
export const roles=Object.freeze({
  'source-media':Object.freeze({ext:['wav','mov','mkv','mp4','mxf','webm','png','exr','jpg','jpeg'],spec:null}),
  'production-notes':Object.freeze({ext:['md','txt','json'],spec:null}),
  'editorial-timeline':Object.freeze({ext:['otio'],spec:null}),
  'sdr-preview':Object.freeze({ext:['png'],spec:'hdr-preview'}),
  'score-midi':Object.freeze({ext:['mid','midi'],spec:'score-sync'}),
  'lens-stmap':Object.freeze({ext:['exr'],spec:'lens-stmap'}),
  'binaural-wave':Object.freeze({ext:['wav'],spec:'binaural-preview'}),
  'photometric-ies':Object.freeze({ext:['ies'],spec:'photometry'}),
  'review-video':Object.freeze({ext:['mov','mkv','mp4','webm'],spec:'clip-cadence'}),
  'subtitle-track':Object.freeze({ext:['vtt'],spec:'review-press-captions'}),
  'technical-receipt':Object.freeze({ext:['json'],spec:null}),
});
export const portablePath=x=>typeof x==='string'&&x.length<=88&&x.split('/').every(p=>
  /^[A-Za-z0-9][A-Za-z0-9._-]{0,62}$/.test(p)&&!p.endsWith('.')&&!/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(p));
export const portableOrder=(a,b)=>a<b?-1:a>b?1:0;
const id=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(x);
const tag=x=>typeof x==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9 _.(),-]{0,55}$/.test(x);
const sha=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
const extension=s=>s.split('/').at(-1).match(/\.([A-Za-z0-9]+)$/)?.[1]?.toLowerCase();
const scope={source:'supplied-production-manifest',executed:false,integrityVerified:null,authorshipVerified:null,gameVerified:null,
  limits:'Manifest structure only. Local packaging can bind a technical report to bytes; it does not authenticate report authorship, independently repeat a test, verify a creative outcome or approve release.'};

export function install({GtaError}) {
  const saved=new WeakMap();
  const need=(ok,msg)=>{if(!ok)throw new GtaError('deliveryBag: '+msg);};
  function value(o,k){const d=Object.getOwnPropertyDescriptor(o,k);need(d?.enumerable&&Object.hasOwn(d,'value'),'plain own data fields required');return d.value;}
  function rec(o,keys,where){
    need(o&&typeof o==='object'&&!Array.isArray(o)&&!isProxy(o),'expected '+where+' record');
    const p=Object.getPrototypeOf(o), xs=Reflect.ownKeys(o);
    need((p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null)&&xs.every(k=>typeof k==='string'&&keys.includes(k)),
      'invalid '+where+' fields');
    return Object.fromEntries(xs.map(k=>[k,value(o,k)]));
  }
  function list(o,min,max,where){
    need(Array.isArray(o)&&!isProxy(o)&&Number.isInteger(o.length)&&o.length>=min&&o.length<=max&&Reflect.ownKeys(o).length===o.length+1,
      'expected dense bounded '+where+' array');
    return Array.from({length:o.length},(_,i)=>value(o,i));
  }
  function plan(raw){
    const {format,title,revision,intent,requiredRoles,entries}=rec(raw,['format','title','revision','intent','requiredRoles','entries'],'delivery');
    need(format==='auteur.delivery-bag/1'&&tag(title)&&id(revision)&&
      ['draft','technical-review'].includes(intent),'provide a stable revision, portable title and supported intent');
    const required=list(requiredRoles,1,9,'required roles');
    need(required.every(x=>typeof x==='string'&&Object.hasOwn(roles,x)&&x!=='technical-receipt')&&
      new Set(required).size===required.length,'required roles must be distinct deliverable roles');
    required.sort(portableOrder);
    const files=new Set(),paths=new Set(),ids=new Set(),directoryCases=new Map();
    const nodes=list(entries,1,32,'entries').map(o=>{
      const {id:name,role,file,path=file,sha256,dependsOn=[],evidence}=rec(o,['id','role','file','path','sha256','dependsOn','evidence'],'entry');
      need(id(name)&&!ids.has(name.toLowerCase())&&typeof role==='string'&&Object.hasOwn(roles,role),
        'entry IDs must be case-distinct, with supported roles');
      need(portablePath(file)&&portablePath(path)&&sha(sha256)&&roles[role].ext.includes(extension(path))&&
        extension(path)===extension(file),'invalid explicit local/package path, role extension or SHA-256');
      const lo=file.toLowerCase(),dest=path.toLowerCase();
      need(!files.has(lo)&&!paths.has(dest),'local and package paths must not collide, even ignoring case');
      need([...paths].every(p=>!dest.startsWith(p+'/')&&!p.startsWith(dest+'/')),'file/directory path collision');
      const folders=path.split('/').slice(0,-1);
      for(let j=1;j<=folders.length;j++){
        const prefix=folders.slice(0,j).join('/'),fold=prefix.toLowerCase();
        need(!directoryCases.has(fold)||directoryCases.get(fold)===prefix,'directory casing must be consistent across file paths');
        directoryCases.set(fold,prefix);
      }
      ids.add(name.toLowerCase());files.add(lo);paths.add(dest);
      const deps=list(dependsOn,0,16,'dependencies');
      need(deps.every(id)&&new Set(deps).size===deps.length,'dependencies must be distinct IDs');
      if(evidence!==undefined)need(id(evidence)&&roles[role].spec,'evidence references a technical receipt supported for that role');
      return {id:name,role,file,path,sha256,dependsOn:deps.sort(portableOrder),evidence:evidence??null};
    }).sort((a,b)=>portableOrder(a.id,b.id));
    const byId=new Map(nodes.map(x=>[x.id,x])),issues=[];
    for(const role of required)if(!nodes.some(e=>e.role===role))issues.push({reason:'missing-required-role',role});
    if(intent==='technical-review'&&!nodes.some(e=>roles[e.role].spec))
      issues.push({reason:'technical-review-needs-a-verified-artifact-role'});
    for(const n of nodes){
      for(const d of n.dependsOn)if(!byId.has(d)||byId.get(d).role==='technical-receipt')
        issues.push({reason:'unknown-or-invalid-provenance-dependency',entry:n.id,dependency:d});
      if(n.evidence&&byId.get(n.evidence)?.role!=='technical-receipt')
        issues.push({reason:'unknown-technical-receipt',entry:n.id,receipt:n.evidence});
      if(intent==='technical-review'&&roles[n.role].spec&&!n.evidence)
        issues.push({reason:'missing-required-technical-receipt',entry:n.id});
      if(n.role==='technical-receipt'&&n.dependsOn.length)
        issues.push({reason:'receipt-is-a-witness-not-a-production-input',entry:n.id});
    }
    const waiting=new Set(nodes.map(x=>x.id)),got=new Set(),order=[];
    while(waiting.size){
      const next=[...waiting].find(k=>byId.get(k).dependsOn.every(d=>got.has(d)||!byId.has(d)));
      if(next===undefined){issues.push({reason:'dependency-cycle',unresolved:[...waiting]});break;}
      waiting.delete(next);got.add(next);order.push(next);
    }
    const report={...scope,state:issues.length?'blocked':'planned',title,revision,intent,requiredRoles:required.slice(),order:order.slice(),issues,
      entries:nodes.map(n=>({id:n.id,role:n.role,path:n.path,sha256:n.sha256,dependsOn:n.dependsOn.slice(),evidence:n.evidence}))};
    if(!issues.length)saved.set(report,{title,revision,intent,requiredRoles:required,order,nodes});
    return report;
  }
  function localManifest(r){const x=saved.get(r);need(x,'use the original valid delivery plan');return structuredClone(x);}
  return {globals:{deliveryBag:{plan}},localManifest};
}
