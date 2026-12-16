#!/usr/bin/env node
// Assemble a local, deterministic RFC 8493 BagIt payload inside a plain USTAR archive.
import { readFileSync,realpathSync,statSync,writeFileSync } from 'node:fs';
import { dirname,isAbsolute,posix,relative,resolve,sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { install,portableOrder,portablePath,roles } from '../mcp/lang/modules/delivery_bag.mjs';

const sha=b=>createHash('sha256').update(b).digest('hex');
const check=(ok,msg)=>{if(!ok)throw new Error('pack delivery bag: '+msg);};
const maxFile=128*1024*1024,maxBytes=192*1024*1024,maxJson=1024*1024;
const encoded=(b,n,kind)=>b.length>=n&&b.toString('ascii',0,n)===kind;
const wave=b=>encoded(b,4,'RIFF')&&b.toString('ascii',8,12)==='WAVE';
const formatOk=(role,b)=>{
  switch(role){
    case 'sdr-preview':return b.length>32&&b.subarray(0,8).toString('hex')==='89504e470d0a1a0a'&&b[24]===16&&b[25]===2;
    case 'score-midi':return encoded(b,4,'MThd')&&b.length>=14&&b.readUInt32BE(4)===6&&b.readUInt16BE(8)===1;
    case 'lens-stmap':return b.length>32&&b.readUInt32LE(0)===20000630;
    case 'binaural-wave':return wave(b);
    case 'photometric-ies':return encoded(b,16,'IESNA:LM-63-2002');
    case 'review-video':return b.length>=16&&(b.subarray(0,4).toString('hex')==='1a45dfa3'||b.toString('ascii',4,8)==='ftyp');
    default:return true;
  }
};
const text=s=>Buffer.from(s,'utf8');
const json=o=>text(JSON.stringify(o,null,2)+'\n');
const digest=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
function parseJson(b){
  if(b.length>maxJson)return null;
  try {const x=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(b));return x&&typeof x==='object'&&!Array.isArray(x)?x:null;}
  catch{return null;}
}

function receipt(q,data){
  if(!q||!Object.hasOwn(roles,data.role))return null;
  switch(roles[data.role].spec){
    case 'hdr-preview':
      if(q.state==='encoded'&&q.output==='sRGB-16bit-reference-100nit'&&q.displayVerified===null&&digest(q.sha256Source))
        return {subject:q.sha256,inputs:[q.sha256Source],technicalClaim:'tagged-sdr-code-values'};
      break;
    case 'score-sync':
      if(q.state==='encoded'&&q.musicalTimingVerified===null&&q.executed===false&&
        ['supplied-edit-plan','supplied-picture-frames'].includes(q.source)&&Array.isArray(q.tempo)&&q.tempo.length>0)
        return {subject:q.sha256,inputs:[],technicalClaim:'score-midi-clock'};
      break;
    case 'lens-stmap':
      if(q.state==='encoded'&&q.format==='openexr-float32-RGB'&&q.visualConfirmed===null&&
        ['undistort','redistort'].includes(q.mode)&&q.coverage)
        return {subject:q.sha256,inputs:[],technicalClaim:'radial-coordinate-map'};
      break;
    case 'binaural-preview':
      if(q.state==='rendered'&&q.sampleRate===48000&&q.hearingVerified===null&&q.gameVerified===null&&
        Array.isArray(q.sources)&&q.sources.length>0&&q.sources.length<=4&&q.sources.every(a=>digest(a?.sourceSha256)))
        return {subject:q.sha256,inputs:[...new Set(q.sources.map(a=>a.sourceSha256))].sort(portableOrder),technicalClaim:'synthetic-ear-response'};
      break;
    case 'photometry':
      if(q.state==='encoded'&&q.format==='IESNA:LM-63-2002-Type-C'&&q.fixtureVerified===null&&
        Number.isFinite(q.totalLumens)&&q.totalLumens>0)
        return {subject:q.sha256,inputs:[],technicalClaim:'modeled-candela-distribution'};
      break;
    case 'clip-cadence':
      if(q.state==='within-bounds'&&q.source==='ffmpeg-decoded-luma-and-matched-timestamps'&&q.presentation&&
        Array.isArray(q.windows)&&q.windows.length>0&&Array.isArray(q.failures)&&q.failures.length===0&&
        q.engineFpsVerified===null&&q.speedVerified===null&&q.frameGenerationVerified===null)
        return {subject:q.sha256Source,inputs:[],technicalClaim:'file-presentation-and-regional-luma'};
      break;
  }
  return null;
}

function timelineRefs(e,bytes,byPath,intent,issues) {
  function fail(reason,more={}){issues.push({reason,entry:e.id,...more});}
  const doc=parseJson(bytes);if(doc?.OTIO_SCHEMA!=='Timeline.1'){fail('unsupported-or-invalid-editorial-timeline');return [];}
  const targets=new Set();let nodes=0,invalid=false;
  function walk(x,depth) {
    if(invalid)return;
    if(++nodes>40000||depth>32){invalid=true;return;}
    if(x===null||typeof x!=='object')return;
    if(Array.isArray(x)){for(const a of x)walk(a,depth+1);return;}
    if(x.OTIO_SCHEMA==='ExternalReference.1'){
      const url=x.target_url;
      if(!portablePath(url)){fail('unsupported-external-timeline-reference');return;}
      const path=posix.join(posix.dirname(e.path),url),ref=byPath.get(path);
      if(!ref){fail('timeline-reference-not-in-bag',{path});return;}
      if(!e.dependsOn.includes(ref.id)||!['source-media','review-video','binaural-wave'].includes(ref.role))
        fail('timeline-reference-not-declared-media-input',{path});
      else targets.add(ref.id);
    }else if(x.OTIO_SCHEMA==='MissingReference.1'){
      if(intent==='technical-review')fail('timeline-has-unresolved-placeholder');
    }else if(typeof x.OTIO_SCHEMA==='string'&&x.OTIO_SCHEMA.includes('Reference.')&&x.OTIO_SCHEMA!=='ExternalReference.1'){
      fail('unsupported-timeline-reference-type');
    }
    for(const v of Object.values(x))walk(v,depth+1);
  }
  walk(doc,0);
  if(invalid)fail('timeline-complexity-bound');
  if(intent==='technical-review'&&!targets.size)fail('timeline-has-no-bundled-media-reference');
  return [...targets].sort(portableOrder);
}

// Restricted deterministic USTAR: regular, non-executable files only, no
// timestamps or host metadata. Names are ASCII and fit the native header.
function header(path,size){
  check(Buffer.byteLength(path,'ascii')<100,'USTAR pathname exceeds safe header limit');
  const h=Buffer.alloc(512);
  const octal=(v,off,len)=>{const a=v.toString(8);check(a.length<len,'USTAR number out of bounds');h.write(a.padStart(len-1,'0')+'\0',off,len,'ascii');};
  h.write(path,0,100,'ascii');octal(0o644,100,8);octal(0,108,8);octal(0,116,8);octal(size,124,12);octal(0,136,12);
  h.fill(32,148,156);h.write('0',156,1,'ascii');h.write('ustar\0',257,6,'ascii');h.write('00',263,2,'ascii');
  const sum=h.reduce((a,b)=>a+b,0);h.write(sum.toString(8).padStart(6,'0')+'\0 ',148,8,'ascii');
  return h;
}
function archive(entries){
  let bytes=1024;
  for(const [,d] of entries)bytes+=512+Math.ceil(d.length/512)*512;
  const b=Buffer.alloc(bytes);let at=0;
  for(const [name,d] of entries){
    header(name,d.length).copy(b,at);d.copy(b,at+512);at+=512+Math.ceil(d.length/512)*512;
  }
  return b;
}

export function packDeliveryBag(spec,load) {
  check(typeof load==='function','missing local explicit file loader');
  const module=install({GtaError:Error}),p=module.globals.deliveryBag.plan(spec);
  if(p.state!=='planned')return {data:null,report:p};
  const m=module.localManifest(p),actual=new Map(),byPath=new Map(m.nodes.map(n=>[n.path,n])),
    byId=new Map(m.nodes.map(n=>[n.id,n])),issues=[],evidence=[],timelines=[];
  let bytes=0;
  for(const n of m.nodes){
    const data=load(n.file,maxBytes-bytes);
    check(Buffer.isBuffer(data)&&data.length>0&&data.length<=maxFile&&bytes+data.length<=maxBytes,'bounded nonempty payload bytes required');
    bytes+=data.length;actual.set(n.id,data);
    if(sha(data)!==n.sha256)issues.push({reason:'supplied-source-hash-mismatch',entry:n.id});
    if(!formatOk(n.role,data))issues.push({reason:'role-file-header-mismatch',entry:n.id,role:n.role});
  }
  if(issues.length)return {data:null,report:{...p,state:'blocked',issues}};
  for(const n of m.nodes){
    if(n.role==='editorial-timeline')timelines.push({id:n.id,media:timelineRefs(n,actual.get(n.id),byPath,m.intent,issues)});
    if(!n.evidence)continue;
    const att=receipt(parseJson(actual.get(n.evidence)),n);
    if(!att||!digest(att.subject)){issues.push({reason:'invalid-or-failed-technical-receipt',entry:n.id,receipt:n.evidence});continue;}
    if(att.subject!==n.sha256){issues.push({reason:'stale-receipt-subject',entry:n.id,receipt:n.evidence});continue;}
    const sourceHashes=n.dependsOn.map(x=>byId.get(x).sha256);
    if(!att.inputs.every(input=>sourceHashes.includes(input))){
      issues.push({reason:'receipt-input-not-bound-to-declared-source',entry:n.id,receipt:n.evidence});continue;
    }
    evidence.push({entry:n.id,receipt:n.evidence,claim:att.technicalClaim,subjectSha256:att.subject,boundInputSha256:att.inputs});
  }
  if(issues.length)return {data:null,report:{...p,state:'blocked',issues}};
  const graph={format:'auteur.delivery-bag-graph/1',title:m.title,revision:m.revision,intent:m.intent,requiredRoles:m.requiredRoles,
    order:m.order,files:m.nodes.map(({file,...n})=>n),timelines,evidence,
    provenance:{gameVerified:null,authorshipVerified:null,technicalEvidence:'hash-bound supplied receipts; no validation rerun'}};
  const payloadEntries=m.nodes.map(n=>['data/'+n.path,actual.get(n.id),n.sha256]).sort((a,b)=>portableOrder(a[0],b[0]));
  const manifest=xs=>text(xs.map(([name,data,hash])=>(hash??sha(data))+'  '+name+'\n').join(''));
  const tags=[['bagit.txt',text('BagIt-Version: 1.0\nTag-File-Character-Encoding: UTF-8\n')],
    ['bag-info.txt',text('External-Identifier: '+m.revision+'\nBag-Group-Identifier: '+m.title+'\nPayload-Oxum: '+bytes+'.'+m.nodes.length+'\n')],
    ['auteur-graph.json',json(graph)],['manifest-sha256.txt',manifest(payloadEntries)]].sort((a,b)=>portableOrder(a[0],b[0]));
  const data=archive([...tags,['tagmanifest-sha256.txt',manifest(tags)],...payloadEntries]);
  return {data,report:{...p,state:'packed',integrityVerified:true,payloadBytes:bytes,archiveBytes:data.length,
    evidence,timelines,sha256:sha(data),limits:'Bag checks actual named bytes and binds provided technical receipts to those bytes. It neither authenticates receipts, repeats their tests, opens media in an editor, shares files, nor verifies live game behavior.'}};
}
function main(args){
  check(args.length===4&&args[0]==='--spec'&&args[2]==='--out',
    'usage: node tools/pack-delivery-bag.mjs --spec delivery.json --out review.tar');
  const f=realpathSync(args[1]),out=resolve(args[3]),root=dirname(f),q=statSync(f);
  check(q.isFile()&&q.size>0&&q.size<=256*1024&&out.toLowerCase().endsWith('.tar'),'need bounded JSON and .tar output');
  const r=packDeliveryBag(JSON.parse(readFileSync(f,'utf8')),(name,remaining)=>{
    const filename=realpathSync(resolve(root,name)),rel=relative(root,filename),s=statSync(filename);
    check(rel!==''&&rel!=='..'&&!rel.startsWith('..'+sep)&&!isAbsolute(rel)&&s.isFile()&&s.size>0&&s.size<=Math.min(maxFile,remaining),
      'payload must be a bounded regular file inside the specification directory');
    return readFileSync(filename);
  });
  if(r.data)writeFileSync(out,r.data,{flag:'wx'});
  else process.exitCode=2;
  process.stdout.write(JSON.stringify(r.report,null,2)+'\n');
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  try{main(process.argv.slice(2));}
  catch(e) {process.stderr.write(String(e?.message??e)+'\n');process.exitCode=1;}
}
