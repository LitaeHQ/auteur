// Plan a read-only recipient-impact audit across paired actual editions and
// previously authored viewing disclosures. No archive or share file access.
import {isProxy} from 'node:util/types';
import {portablePath} from './delivery_bag.mjs';
import {install as makeGuard} from './edition_guard.mjs';
import {install as makeScreening} from './screening_window.mjs';
import {witnessDigest} from './take_witness.mjs';

export const api=[{
  name:'editionImpact.plan',
  sig:'editionImpact.plan({format,title,editionGuard,editionProof:{file,sha256},windows:[{id,priorFolder,priorProofSha256,from,to,audio?,captions?}]})',
  returns:'{state,reason?,inputSha256?,windows?,filesRead:false,verified:null,gameVerified:null}',
  summary:'Offline. Plan a report-only audit for an actual retake: verify previous lossless screening folders and identify which same-scope windows are byte reusable or need RGB/PCM replacements. A byte match does not inherit approval.',
  example:'return editionImpact.plan({format:"auteur.edition-impact/1",title:"Hallway retake distribution impact",editionGuard:originalEditionGuardSpec,editionProof:{file:"edition-proof.json",sha256:expectedEditionReceiptSHA},windows:[{id:"courtyard",priorFolder:"prior-courtyard",priorProofSha256:trustedLocalScreeningProofSHA,from:818,to:824,audio:"omit",captions:"omit"}]});',
  tags:['retake recheck recipients','sticky disclosure windows','actual screening output evidence','edition impact replacement','offline'],
}];
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const key=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(x);
const scope='Report-only decoded delivery impact under the exact prior viewing modes. No replacement is written, no sharing, and no authority or approval is inherited.';

export function install({GtaError}){
  const guard=makeGuard({GtaError}),screen=makeScreening({GtaError}),saved=new WeakMap();
  const need=(v,msg)=>{if(!v)throw new GtaError('editionImpact: '+msg);};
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
      'declare bounded distinct prior viewing windows');
    return Array.from({length:o.length},(_,i)=>own(o,i));
  }
  function plan(x){
    const q=rec(x,['format','title','editionGuard','editionProof','windows']),E=rec(q.editionProof,['file','sha256']);
    need(q.format==='auteur.edition-impact/1'&&typeof q.title==='string'&&/^[A-Za-z0-9][A-Za-z0-9 .(),_-]{0,63}$/.test(q.title)&&
      portablePath(E.file)&&/\.json$/i.test(E.file)&&hex(E.sha256),'need title, known exact Edition Guard proof digest and local receipt path');
    const g=guard.globals.editionGuard.plan(q.editionGuard),{m:proofSpec}=guard.local(g),seen=new Set(),folders=new Set();
    const fallback={filesRead:false,verified:null,approval:null,publishingAuthorized:false,gameVerified:null,scope};
    const specs=[];
    for(const entry of list(q.windows,1,6)){
      const w=rec(entry,['id','priorFolder','priorProofSha256','from','to','audio','captions']);
      const {id,priorFolder,priorProofSha256,from,to,audio='omit',captions='omit'}=w;
      need(key(id)&&!seen.has(id)&&portablePath(priorFolder)&&!folders.has(priorFolder.toLowerCase())&&hex(priorProofSha256),
        'prior window IDs and directories must be distinct and separately pinned');
      seen.add(id);folders.add(priorFolder.toLowerCase());
      const a={format:'auteur.screening-window/1',archive:proofSpec.baseline,rate:g.clock.rate,globalStartFrame:g.clock.globalStartFrame,
        frames:g.clock.frames,from,to,audio,captions};
      const r=screen.globals.screeningWindow.plan(a);
      if(r.state==='blocked')return {state:'blocked',reason:r.reason,id,next:r.next,...fallback};
      specs.push({id,priorFolder,priorProofSha256,from,to,audio,captions,old:a,next:{...a,archive:proofSpec.candidate},
        frames:r.frames,global:r.global,relative:r.relative});
    }
    const m={format:q.format,title:q.title,editionGuard:structuredClone(q.editionGuard),editionProof:E,
      windows:specs.map(({id,priorFolder,priorProofSha256,from,to,audio,captions})=>({id,priorFolder,priorProofSha256,from,to,audio,captions}))};
    const r={state:'planned',title:q.title,inputSha256:witnessDigest(m),expectedEditionProofSha256:E.sha256,clock:g.clock,
      windows:specs.map(({id,global,relative,audio,captions})=>({id,global,relative,audio,captions})),...fallback};
    const out=structuredClone(r);saved.set(out,{m,r,specs:structuredClone(specs)});return out;
  }
  function local(out){const x=saved.get(out);need(x,'use original editionImpact plan');return structuredClone(x);}
  return {globals:{editionImpact:{plan}},local};
}
