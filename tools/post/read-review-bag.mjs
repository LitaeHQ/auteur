// Read the restricted Auteur BagIt USTAR profile without extracting any path.
import { createHash } from 'node:crypto';
import { portablePath,roles } from '../../mcp/lang/modules/delivery_bag.mjs';

export const sha=b=>createHash('sha256').update(b).digest('hex');
export const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
export const requireThat=(p,msg)=>{if(!p)throw new Error('Review Desk: '+msg);};
export const maxArchive=193*1024*1024;
const tags=['auteur-graph.json','bag-info.txt','bagit.txt','manifest-sha256.txt'];
const knownTags=new Set([...tags,'tagmanifest-sha256.txt']);
const id=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(x);
const allZero=b=>b.every(x=>x===0);
const bytesToString=b=>new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(b);
function ascii(b) {
  requireThat(b.every(x=>x>=32&&x<=126),'non-ASCII archive control field');
  return b.toString('ascii');
}
function zstring(b){
  const at=b.indexOf(0);
  requireThat(at>=0&&allZero(b.subarray(at)),'malformed archive pathname field');
  return ascii(b.subarray(0,at));
}
function numeric(b){
  requireThat(b.at(-1)===0&&b.subarray(0,-1).every(x=>x>=48&&x<=55),'not a canonical bounded tar size');
  return parseInt(b.subarray(0,-1).toString('ascii'),8);
}
function payloadName(n){return n.startsWith('data/')&&portablePath(n.slice(5));}
function validatePath(n){return knownTags.has(n)||payloadName(n);}

function readTar(bytes){
  requireThat(Buffer.isBuffer(bytes)&&bytes.length>=1024&&bytes.length<=maxArchive&&bytes.length%512===0,
    'not a bounded Auteur archive');
  const files=new Map(),casePaths=new Set(),folders=new Map();
  let at=0;
  while(at+1024<=bytes.length) {
    const h=bytes.subarray(at,at+512);
    if(allZero(h)) {
      requireThat(bytes.length===at+1024&&allZero(bytes.subarray(at+512)), 'expected an exact archive terminator');
      return files;
    }
    const name=zstring(h.subarray(0,100)),fold=name.toLowerCase(),length=numeric(h.subarray(124,136));
    const chk=h.toString('latin1',148,156);
    const sum=h.reduce((n,x,i)=>n+(i>=148&&i<156?32:x),0);
    requireThat(/^[0-7]{6}\x00 $/.test(chk)&&parseInt(chk,8)===sum,'archive header checksum mismatch');
    requireThat(h[156]===48&&h.subarray(257,265).equals(Buffer.from('ustar\0'+'00'))&&
      allZero(h.subarray(157,257))&&allZero(h.subarray(265))&&numeric(h.subarray(100,108))===0o644&&
      numeric(h.subarray(108,116))===0&&numeric(h.subarray(116,124))===0&&numeric(h.subarray(136,148))===0,
      'archive member is not a plain authored USTAR file');
    requireThat(validatePath(name)&&!casePaths.has(fold)&&files.size<37,'duplicate or unsupported archive pathname');
    const parts=name.split('/');
    for(let i=1;i<parts.length;i++){
      const part=parts.slice(0,i).join('/'),p=part.toLowerCase();
      requireThat(!casePaths.has(p)&&(!folders.has(p)||folders.get(p)===part),'archive directory collides with another path');
      folders.set(p,part);
    }
    requireThat(!folders.has(fold),'archive file collides with a directory');
    const start=at+512,end=start+length,padded=start+Math.ceil(length/512)*512;
    requireThat(length>0&&length<=128*1024*1024&&padded+1024<=bytes.length&&allZero(bytes.subarray(end,padded)),
      'invalid bounded archive member length or padding');
    files.set(name,bytes.subarray(start,end));casePaths.add(fold);at=padded;
  }
  throw new Error('Review Desk: incomplete archive');
}
const jsonBudget=1024*1024;
export function decodeReviewJSON(b){
  requireThat(Buffer.isBuffer(b)&&b.length<=jsonBudget,'missing or oversized archive JSON');
  let o;
  try{o=JSON.parse(bytesToString(b));}catch{throw new Error('Review Desk: malformed archive JSON');}
  requireThat(o&&typeof o==='object'&&!Array.isArray(o),'expected an archive JSON record');
  return o;
}
function exactManifest(bytes,files,expected){
  requireThat(bytes&&bytes.length<=6144,'missing or oversized archive manifest');
  const value=bytesToString(bytes),rows=value.split('\n');
  requireThat(rows.pop()===''&&rows.length===expected.length,'manifest does not enumerate its whole namespace');
  const verified=new Map(),target=new Set(expected);
  for(const s of rows){
    const row=/^([a-f0-9]{64})  (\S+)$/.exec(s);
    requireThat(row&&target.has(row[2])&&!verified.has(row[2]),'invalid or repeated manifest entry');
    requireThat(row[1]===sha(files.get(row[2])),'manifest digest mismatch at '+row[2]);
    verified.set(row[2],row[1]);
  }
  return verified;
}
function checkGraph(g,hashes){
  requireThat(g.format==='auteur.delivery-bag-graph/1'&&g.intent==='technical-review'&&g.provenance?.gameVerified===null&&
    typeof g.title==='string'&&/^[A-Za-z0-9][A-Za-z0-9 _.(),-]{0,55}$/.test(g.title)&&id(g.revision)&&
    Array.isArray(g.order)&&Array.isArray(g.files)&&g.files.length===hashes.size&&Array.isArray(g.evidence)&&
    Array.isArray(g.timelines)&&Array.isArray(g.requiredRoles)&&g.requiredRoles.length<=9,'not a bounded authored review graph');
  const byId=new Map(),byPath=new Map(),caseIDs=new Set();
  for(const x of g.files){
    requireThat(x&&id(x.id)&&!caseIDs.has(x.id.toLowerCase())&&portablePath(x.path)&&!byPath.has(x.path)&&
      Object.hasOwn(roles,x.role)&&roles[x.role].ext.includes(x.path.split('.').at(-1).toLowerCase())&&
      hashes.get('data/'+x.path)===x.sha256&&Array.isArray(x.dependsOn)&&x.dependsOn.length<=16&&
      new Set(x.dependsOn).size===x.dependsOn.length&&(x.evidence===null||id(x.evidence)),
      'invalid graph path, type or hash binding');
    byPath.set(x.path,x);byId.set(x.id,x);caseIDs.add(x.id.toLowerCase());
  }
  requireThat(g.requiredRoles.every(r=>g.files.some(x=>x.role===r))&&g.order.length===byId.size&&
    new Set(g.order).size===g.order.length,'incomplete artifact graph');
  const seen=new Set(),witness=new Map();
  for(const x of g.order){
    const n=byId.get(x);
    requireThat(n&&n.dependsOn.every(d=>seen.has(d)&&byId.get(d)?.role!=='technical-receipt'),'unordered or missing graph dependency');
    seen.add(x);
    if(n.evidence) {
      requireThat(byId.get(n.evidence)?.role==='technical-receipt'&&roles[n.role].spec,'unbound graph proof');
      witness.set(x,n.evidence);
    }
    requireThat(!roles[n.role].spec||n.evidence,'technical artifact has no proof');
  }
  requireThat(g.evidence.length===witness.size&&new Set(g.evidence.map(e=>e?.entry)).size===g.evidence.length,'missing or repeated proof');
  for(const e of g.evidence){
    const n=byId.get(e?.entry),w=n&&witness.get(n.id);
    requireThat(w&&e.receipt===w&&e.subjectSha256===n.sha256&&typeof e.claim==='string'&&
      Array.isArray(e.boundInputSha256)&&e.boundInputSha256.length<=16&&
      e.boundInputSha256.every(d=>digest(d)&&n.dependsOn.some(k=>byId.get(k).sha256===d)), 'technical proof is not bound to its inputs');
  }
  return {byId,byPath};
}

export function readReviewBag(bytes,archiveSha256){
  requireThat(Buffer.isBuffer(bytes)&&digest(archiveSha256)&&bytes.length<=maxArchive&&sha(bytes)===archiveSha256,
    'archive SHA-256 disagrees with recipient expectation');
  const files=readTar(bytes);
  requireThat([...knownTags].every(k=>files.has(k))&&files.get('bagit.txt').equals(
    Buffer.from('BagIt-Version: 1.0\nTag-File-Character-Encoding: UTF-8\n')),'unsupported bag tags');
  const payload=[...files.keys()].filter(payloadName);
  requireThat(payload.length>=5&&payload.length<=32,'missing or too many payload files');
  exactManifest(files.get('tagmanifest-sha256.txt'),files,tags);
  const hashes=exactManifest(files.get('manifest-sha256.txt'),files,payload);
  const g=decodeReviewJSON(files.get('auteur-graph.json')),{byId,byPath}=checkGraph(g,hashes);
  const total=payload.reduce((n,k)=>n+files.get(k).length,0);
  const info='External-Identifier: '+g.revision+'\nBag-Group-Identifier: '+g.title+'\nPayload-Oxum: '+total+'.'+payload.length+'\n';
  requireThat(files.get('bag-info.txt').equals(Buffer.from(info)),'payload oxum, revision or title mismatch');
  function open(path,role){
    const n=byPath.get(path);
    requireThat(n&&(!role||role===n.role),'missing expected '+(role??'artifact')+' at '+path);
    return {entry:n,bytes:files.get('data/'+path)};
  }
  return {g,byId,byPath,open,payload:payload.map(p=>p.slice(5)),payloadBytes:total,archiveBytes:bytes.length};
}
