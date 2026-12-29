#!/usr/bin/env node
// Recipient-side verification only. No private-key access or production signing.
import {createHash,createPublicKey,verify as verifySignature} from 'node:crypto';
import {lstatSync,readFileSync,realpathSync,writeFileSync} from 'node:fs';
import {dirname,isAbsolute,relative,resolve,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {install,reviewInstant,reviewToken} from '../../mcp/lang/modules/review_seal.mjs';
import {witnessDigest} from '../../mcp/lang/modules/take_witness.mjs';
import {decodeReviewJSON,maxArchive} from './read-review-bag.mjs';
import {reopenReviewDesk} from './reopen-review-bag.mjs';
const T=install({GtaError:Error});
const need=(v,why)=>{if(!v)throw Error('review seal: '+why);};
const sha=b=>createHash('sha256').update(b).digest('hex');
const bytes=x=>Buffer.from(JSON.stringify(x,null,2)+'\n');
const spki=Buffer.from('302a300506032b6570032100','hex');
function exact(o,keys,optional=[]){
  need(o&&typeof o==='object'&&!Array.isArray(o)&&
    Object.keys(o).every(x=>keys.includes(x)||optional.includes(x))&&keys.every(x=>Object.hasOwn(o,x)),'unexpected or missing fields');
  return o;
}
function decoded(s,length){
  need(typeof s==='string'&&s.length===4*Math.ceil(length/3),'invalid canonical Base64');
  const b=Buffer.from(s,'base64');
  need(b.length===length&&b.toString('base64')===s,'invalid canonical Base64');
  return b;
}
// Do not accept non-canonical or small-order keys even if a platform
// verifier can parse their SPKI. Validate membership in the prime-order
// subgroup, then use Node/OpenSSL (not this arithmetic) for all signatures.
const P=(1n<<255n)-19n,L=(1n<<252n)+27742317777372353535851937790883648493n;
const mod=x=>((x%P)+P)%P;
function pow(x,n){let y=1n;for(x=mod(x);n;n>>=1n,x=mod(x*x))if(n&1n)y=mod(x*y);return y;}
const D=mod(-121665n*pow(121666n,P-2n)),I=pow(2n,(P-1n)/4n),identity=[0n,1n,1n,0n];
function add([x,y,z,t],[X,Y,Z,T]){
  const a=mod((y-x)*(Y-X)),b=mod((y+x)*(Y+X)),c=mod(2n*D*t*T),d=mod(2n*z*Z),
    e=b-a,f=d-c,g=d+c,h=b+a;
  return [mod(e*f),mod(g*h),mod(f*g),mod(e*h)];
}
const neutral=([x,y,z])=>z!==0n&&x===0n&&mod(y-z)===0n;
function checkedPublicKey(pk){
  const packed=BigInt('0x'+Buffer.from(pk).reverse().toString('hex')),sign=packed>>255n,y=packed&((1n<<255n)-1n);
  need(y<P,'noncanonical Ed25519 key');
  const yy=mod(y*y),den=mod(D*yy+1n);
  need(den!==0n,'invalid Ed25519 key point');
  const xx=mod((yy-1n)*pow(den,P-2n));
  let x=pow(xx,(P+3n)/8n);
  if(mod(x*x)!==xx)x=mod(x*I);
  need(mod(x*x)===xx&&(x!==0n||sign===0n),'invalid Ed25519 key point');
  if((x&1n)!==sign)x=mod(-x);
  let live=[x,y,1n,mod(x*y)],q=identity;
  need(!neutral(live),'small-order Ed25519 key not allowed');
  for(let n=L;n;n>>=1n,live=add(live,live))if(n&1n)q=add(q,live);
  need(neutral(q),'Ed25519 key is not in the prime-order subgroup');
  return createPublicKey({key:Buffer.concat([spki,pk]),type:'spki',format:'der'});
}
function instant(x){
  const t=reviewInstant(x);need(t!==null,'UTC seconds required');return t;
}
function file(p,max){const s=lstatSync(p);need(s.isFile()&&s.size>0&&s.size<=max,'need bounded regular file');
  const b=readFileSync(p);need(b.length===s.size,'input size changed');return b;}
function localSource(root,name,max){
  const p=resolve(root,name),actual=realpathSync(p),r=relative(root,actual);
  need(p===actual&&r&&r!=='..'&&!r.startsWith('..'+sep)&&!isAbsolute(r),'explicit input must remain inside local spec directory without symlinks');
  return file(actual,max);
}
function roster(v,m){
  const p=exact(v,['format','id','caseId','validFrom','validUntil','maxStatementSeconds','keys','require','vetoRoles'],['requireSubtitles','requireOtio']);
  const start=instant(p.validFrom),end=instant(p.validUntil),check=instant(m.asOf);
  need(p.format==='auteur.review-attestation-policy/1'&&reviewToken(p.id)&&p.caseId===m.caseId&&start<end&&
    check>=start&&check<end&&Number.isSafeInteger(p.maxStatementSeconds)&&p.maxStatementSeconds>=60&&p.maxStatementSeconds<=2678400,
    'policy case or evaluation time invalid, or unsupported statement lifetime');
  need(Array.isArray(p.require)&&p.require.length>=1&&p.require.length<=8&&
    Array.isArray(p.keys)&&p.keys.length>=1&&p.keys.length<=16&&Array.isArray(p.vetoRoles)&&p.vetoRoles.length<=8&&
    [p.requireSubtitles,p.requireOtio].every(v=>v===undefined||typeof v==='boolean'),'unsupported role or key roster');
  const required=new Map();
  for(const x of p.require){
    const q=exact(x,['role','count']);need(reviewToken(q.role)&&!required.has(q.role)&&Number.isSafeInteger(q.count)&&q.count>=1&&q.count<=8,
      'distinct required roles with positive threshold needed');required.set(q.role,q.count);
  }
  const veto=new Set(p.vetoRoles);
  need(veto.size===p.vetoRoles.length&&[...veto].every(reviewToken),'veto roles must be distinct stable IDs');
  const keys=new Map(),fingerprints=new Set();
  for(const x of p.keys){
    const k=exact(x,['id','role','publicKey'],['revokedAt']),pk=decoded(k.publicKey,32),fingerprint=sha(pk),
      revoked=k.revokedAt===undefined?null:instant(k.revokedAt);
    need(reviewToken(k.id)&&!keys.has(k.id)&&!fingerprints.has(fingerprint)&&(required.has(k.role)||veto.has(k.role))&&
      (revoked===null||revoked>=start),'same key material cannot fill distinct identities or unrelated review roles');
    fingerprints.add(fingerprint);
    keys.set(k.id,{...k,revoked,fingerprint,pub:checkedPublicKey(pk)});
  }
  for(const [role,n] of required)need([...keys.values()].filter(k=>k.role===role).length>=n,'quorum cannot be formed from role roster');
  for(const role of veto)need([...keys.values()].some(k=>k.role===role),'veto role has no provisioned key');
  return {p,start,end,check,required,veto,keys};
}
const statementFields=['format','caseId','edition','archiveSha256','packageKey','policySha256','policyId','role','keyId','decision','issuedAt','expiresAt'];
function statementBytes(s){
  const input=exact(s,statementFields);
  return Buffer.from(JSON.stringify(Object.fromEntries(statementFields.map(k=>[k,input[k]])))+'\n');
}
function core(m,p,id,decision,issuedAt,expiresAt){
  const k=p.keys.get(id);
  need(k&&['approve-review','hold-review'].includes(decision),'unknown key or unsupported requested decision');
  return {format:'auteur.review-attestation/1',caseId:m.caseId,edition:m.edition,archiveSha256:m.archive.archiveSha256,
    packageKey:m.archive.packageKey,policySha256:m.policy.sha256,policyId:p.p.id,role:k.role,keyId:k.id,decision,issuedAt,expiresAt};
}
function active(s,p){
  const k=p.keys.get(s.keyId),i=instant(s.issuedAt),e=instant(s.expiresAt);
  need(k&&i>=p.start&&e<=p.end&&e>i&&e-i<=1000*p.p.maxStatementSeconds,'statement dates outside trusted policy bounds');
  need(i<=p.check&&p.check<e,'statement is expired or not yet valid at the declared UTC instant');
  need(k.revoked===null||p.check<k.revoked,'key was revoked by the declared evaluation instant');
  return k;
}
function prepare(input,root){
  root=realpathSync(root);
  const x=T.globals.reviewSeal.plan(input),{m,r}=T.local(x),policy=localSource(root,m.policy.file,90<<10);
  need(sha(policy)===m.policy.sha256,'recipient trust policy bytes disagree with the independently pinned digest');
  const p=roster(decodeReviewJSON(policy),m);
  const {report}=reopenReviewDesk({format:'auteur.review-desk/1',archiveSha256:m.archive.archiveSha256,packageKey:m.archive.packageKey,
    requireSubtitles:p.p.requireSubtitles??false,requireOtio:p.p.requireOtio??false},localSource(root,m.archive.file,maxArchive));
  need(report.state==='accepted'&&report.revision===m.edition&&report.packageKey===m.archive.packageKey,
    'reopened archive does not have the requested exact edition and package key');
  return {m,r,p,root,technical:{archiveSha256:report.archiveSha256,packageKey:report.packageKey,edition:report.revision,archiveReopened:true,
    pictureFrames:report.checked.pictureFrames,stereoSamples:report.checked.stereoSamples,officialOpenTimelineIO:report.checked.openTimelineIO}};
}
function evaluateReviewSeal(t){
  const {m,r,p,root,technical}=t,count=new Map([...p.required].map(([k])=>[k,0])),verified=[],invalid=[],held=[],used=new Set();
  for(const [input,name] of m.attestations.entries()){
    try{
      const data=localSource(root,name,20<<10),e=exact(decodeReviewJSON(data),['format','statement','signature']);
      need(e.format==='auteur.review-attestation-envelope/1','unknown envelope format');
      const s=exact(e.statement,statementFields);
      need(reviewToken(s.keyId)&&!used.has(s.keyId),'one key cannot count twice');
      const expected=core(m,p,s.keyId,s.decision,s.issuedAt,s.expiresAt);
      need(statementBytes(s).equals(statementBytes(expected)),'statement does not bind the exact intended case, edition, archive, role and policy');
      const k=active(s,p),sig=decoded(e.signature,64),body=statementBytes(s);
      const scalar=BigInt('0x'+Buffer.from(sig.subarray(32)).reverse().toString('hex'));
      need(scalar<L,'noncanonical Ed25519 signature scalar');
      need(verifySignature(null,body,k.pub,sig),'invalid detached Ed25519 signature');
      used.add(k.id);
      if(s.decision==='approve-review'&&count.has(k.role))count.set(k.role,count.get(k.role)+1);
      if(s.decision==='hold-review'&&p.veto.has(k.role))held.push({keyId:k.id,role:k.role});
      verified.push({keyId:k.id,role:k.role,fingerprint:k.fingerprint,decision:s.decision,issuedAt:s.issuedAt,expiresAt:s.expiresAt,
        statementSha256:sha(body),envelopeSha256:sha(data)});
    }catch(e){invalid.push({input,why:e?.code?'cannot read or verify declared detached envelope':String(e?.message??e).slice(0,200)});}
  }
  const roles=[...p.required].map(([role,required])=>({role,required,provided:count.get(role),met:count.get(role)>=required}));
  const state=invalid.length||held.length||roles.some(x=>!x.met)?'withheld':'verified-review-policy-threshold';
  const o={format:'auteur.review-seal-receipt/1',state,inputSha256:r.inputSha256,caseId:m.caseId,edition:m.edition,asOf:m.asOf,technical,
    policy:{id:p.p.id,sha256:m.policy.sha256},roles,attestations:verified,invalid,holds:held,approval:null,publishingAuthorized:false,gameVerified:null,
    scope:'Declared UTC instant and exact supplied policy/key custody only. A key proves a signature, not identity, independent people, copyright/creative approval or publishing authority.'};
  return {...o,sha256:witnessDigest(o)};
}
function main(args){
  const mode=args[2],challenge=mode==='--challenge',usage='usage: node tools/post/review-seal.mjs --spec CASE.json --out NEW-result.json | --verify EXISTING-result.json | --challenge REQUEST.json --out NEW-unsigned.json';
  need(args[0]==='--spec'&&(challenge?args.length===6&&args[4]==='--out':args.length===4&&['--out','--verify'].includes(mode)),usage);
  const config=resolve(args[1]),out=resolve(args[challenge?5:3]),v=decodeReviewJSON(file(config,88<<10));
  need(/\.json$/i.test(out),'output or proof must be a named .json file');
  if(mode!=='--verify')need(!lstatSync(out,{throwIfNoEntry:false}),'new output required; existing file never overwritten');
  const t=prepare(v,dirname(config));
  if(challenge){
    const q=exact(decodeReviewJSON(file(resolve(args[3]),8<<10)),['keyId','decision','issuedAt','expiresAt']);
    const s=core(t.m,t.p,q.keyId,q.decision,q.issuedAt,q.expiresAt);active(s,t.p);
    const b=statementBytes(s);writeFileSync(out,b,{flag:'wx',mode:0o600});process.stdout.write(b);return;
  }
  const r=evaluateReviewSeal(t),b=bytes(r);
  if(r.state==='withheld'){process.stdout.write(b);process.exitCode=2;return;}
  if(mode==='--verify')need(file(out,2<<20).equals(b),'stored receipt differs from independent verification');
  else writeFileSync(out,b,{flag:'wx',mode:0o600});
  process.stdout.write(b);
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{main(process.argv.slice(2));}catch(e){process.stderr.write(String(e?.message??e)+'\n');process.exitCode=1;}
}
