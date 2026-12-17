// Plan a technical review attestation check, without reading archives, keys,
// signatures, current machine time, or any running game.
import {isProxy} from 'node:util/types';
import {portablePath} from './delivery_bag.mjs';
import {witnessDigest} from './take_witness.mjs';

export const api=[{
  name:'reviewSeal.plan',
  sig:'reviewSeal.plan({format,caseId,edition,archive:{file,archiveSha256,packageKey},policy:{file,sha256},asOf,attestations})',
  returns:'{state,inputSha256,requestedCase,requestedEdition,asOf,filesRead:false,signaturesVerified:null,approval:null,gameVerified:null}',
  summary:'Offline. Plan an independent review archive acceptance and detached role-attestation check under a separately pinned recipient policy. Never authorize publishing or treat evidence hashes as human identities.',
  example:'return reviewSeal.plan({format:"auteur.review-seal/1",caseId:"museum-cut",edition:"preview-07",archive:{file:"preview.tar",archiveSha256:"a".repeat(64),packageKey:"b".repeat(64)},policy:{file:"recipient-policy.json",sha256:"c".repeat(64)},asOf:"2027-01-10T12:00:00Z",attestations:["technical.json","editorial.json"]});',
  tags:['recipient review approvals','signed detached attestation','independent role quorum','technical archive acceptance','pinned policy','offline'],
}];
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
export const reviewToken=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,47}$/.test(x);
export function reviewInstant(x){
  if(typeof x!=='string'||!/^20\d\d-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(x))return null;
  const n=Date.parse(x);return Number.isFinite(n)&&new Date(n).toISOString()===x.replace(/Z$/,'.000Z')?n:null;
}
export function install({GtaError}){
  const saves=new WeakMap(),need=(v,msg)=>{if(!v)throw new GtaError('reviewSeal: '+msg);};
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
  function list(o){
    need(Array.isArray(o)&&!isProxy(o)&&o.length<=16&&Reflect.ownKeys(o).length===o.length+1,'bounded detached attestation paths required');
    return Array.from({length:o.length},(_,i)=>own(o,i));
  }
  function plan(x){
    const q=rec(x,['format','caseId','edition','archive','policy','asOf','attestations']),{caseId,edition,asOf}=q;
    need(q.format==='auteur.review-seal/1'&&reviewToken(caseId)&&reviewToken(edition)&&reviewInstant(asOf)!==null,
      'need stable case, exact edition, and explicitly supplied UTC evaluation instant in seconds');
    const archive=rec(q.archive,['file','archiveSha256','packageKey']),policy=rec(q.policy,['file','sha256']),attestations=list(q.attestations);
    need(portablePath(archive.file)&&/\.tar$/i.test(archive.file)&&hex(archive.archiveSha256)&&hex(archive.packageKey),
      'declare separately expected archive SHA-256, package key and relative .tar');
    need(portablePath(policy.file)&&/\.json$/i.test(policy.file)&&hex(policy.sha256)&&
      attestations.every(x=>portablePath(x)&&/\.json$/i.test(x))&&new Set([policy.file,...attestations].map(x=>x.toLowerCase())).size===1+attestations.length,
      'provide an independently trusted policy JSON digest and distinct bounded envelope paths');
    const m={format:q.format,caseId,edition,archive,policy,asOf,attestations},r={state:'planned',
      inputSha256:witnessDigest(m),requestedCase:caseId,requestedEdition:edition,asOf,
      filesRead:false,signaturesVerified:null,approval:null,publishingAuthorized:false,gameVerified:null,
      scope:'Exact archive and policy evidence, and separate provisioned Ed25519 keys. No identity validation, playback or publishing authority.'};
    const out=structuredClone(r);saves.set(out,{m,r});return out;
  }
  function local(out){const x=saves.get(out);need(x,'use original reviewSeal plan');return structuredClone(x);}
  return {globals:{reviewSeal:{plan}},local};
}
