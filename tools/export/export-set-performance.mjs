#!/usr/bin/env node
// Portable custody for an authored contact transfer. No renderer, game call or release action here.
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { install as stage } from '../../mcp/lang/modules/stage_match.mjs';
import { install as pose } from '../../mcp/lang/modules/pose_pins.mjs';
import { install as bridge, performanceDigest } from '../../mcp/lang/modules/performance_bridge.mjs';
import { install as transfer } from '../../mcp/lang/modules/set_performance.mjs';

const format='auteur.contact-transfer-review/1';
const purpose='Authored proxy transfer, exact modeled frames only. No actual game, contact, between-frame clearance or visual acceptance evidence.';
const scope=()=>({source:'supplied-offline-set-performance',runtimeContact:null,liveEvidence:null,betweenFrames:null,visualConfirmed:null,executed:false});
const need=(ok,why)=>{if(!ok)throw Error('export set performance: '+why);};
const sha=b=>createHash('sha256').update(b).digest('hex');
const hex=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const allowed=/^(transfer\.json|frame-evidence\.json|retargeted-keys\.json|recipe\.json|source\.png|target-\d{2}-(?:failed|accepted)\.png)$/;
const data=x=>Buffer.from(JSON.stringify(x,null,2)+'\n');
const file=(path,kind,b)=>({path,kind,buffer:b,sha256:sha(b),bytes:b.length});
const unique=arr=>[...new Set(arr)];
const uint=(n,max)=>Number.isInteger(n)&&n>=0&&n<=max;
const same=(a,b)=>a!==undefined&&b!==undefined&&performanceDigest(a)===performanceDigest(b);
const sorted=arr=>unique(arr).sort((a,b)=>a-b);
function tagged(x) {
  const {sha256,...payload}=x;return hex(sha256)&&performanceDigest(payload)===sha256;
}
function jsonLocal(path,limit=6*1024*1024) {
  const s=lstatSync(path);need(s.isFile()&&s.size>0&&s.size<=limit,'expected bounded regular file: '+path);
  return JSON.parse(readFileSync(path,'utf8'));
}
function make() {
  const globals={},s={images:[]};
  for(const install of [stage,pose,bridge,transfer])Object.assign(globals,install({globals,s,GtaError:Error}).globals);
  return {tool:globals.setPerformance,images:s.images};
}
function requested(report,override) {
  const {firstFrame,endFrame}=report.clock;
  if(override===undefined){
    const witnesses=report.attempts.flatMap(a=>a.witnesses.slice(0,1).map(w=>w.frame));
    return sorted([firstFrame,endFrame-1,...report.repairKeys,...witnesses].filter(Number.isInteger).slice(0,6));
  }
  need(Array.isArray(override)&&override.length>=1&&override.length<=6&&
    override.every((f,i)=>Number.isInteger(f)&&f>=firstFrame&&f<endFrame&&(!i||f>override[i-1])),
    'review frames must be sorted distinct integers in the exact performance span (maximum six)');
  return [...override];
}
function compared(report,sections){
  if(!report.destinationPackage||!report.repairKeys.length)return [];
  const baseline=sections.find(s=>s.attemptKind==='retargeted-key-contacts');
  const final=sections.find(s=>s.imageState==='proxy-reviewed'&&s.side==='destination'&&s.packageSha256===report.destinationPackage.sha256);
  if(!baseline||!final)return [];
  const rows=[];
  for(const n of report.repairKeys){
    const a=baseline.frames.find(q=>q.frame===n),b=final.frames.find(q=>q.frame===n);
    if(!a||!b)continue;
    for(const g of a.guards){
      const x=b.guards.find(u=>u.id===g.id);
      if(!x)continue;
      rows.push({frame:n,guard:g.id,joint:g.joint,
        beforePositionM:g.positionErrorM,afterPositionM:x.positionErrorM,
        beforeAngleDeg:g.angleErrorDeg,afterAngleDeg:x.angleErrorDeg,
        beforePassed:g.passed,afterPassed:x.passed});
    }
  }
  return rows;
}
function validateFrameCoverage(s,c,expectPose) {
  need(s.frames.length===c.frames,'incomplete frame witness coverage');
  for(const [i,f] of s.frames.entries()){
    need(f.frame===c.firstFrame+i,'nonexact frame witness index');
    need(f.clock.presentation.timeNumerator===i*c.den&&f.clock.presentation.timeDenominator===c.num,
      'nonexact presentation timestamp');
    need(f.clock.editorial.timeNumerator===f.frame*c.den&&f.clock.editorial.timeDenominator===c.num,
      'nonexact editorial timestamp');
    need(f.poseSha256===null?!expectPose:hex(f.poseSha256),'missing or invalid pose receipt');
    need(Array.isArray(f.guards),'missing guard witnesses');
    for(const g of f.guards)need(g.frame===f.frame&&typeof g.passed==='boolean','guard detached from its authored frame');
  }
}
function verifyProxyTiles(s,entry,p,expected) {
  const proof=s.proxyEvidence, keys=['projected','visible','behind','depthTied'];
  need(Array.isArray(proof?.palette)&&proof.palette.length>=1&&proof.palette.length<=12&&same(proof.counts,keys)&&
    proof.visibility==='supplied box pixels from the selected exact-frame cameras only','missing or incompatible proxy role palette');
  const {palette,viewport:{width,height}={}}=proof;
  need(palette.every(t=>Array.isArray(t)&&t.length===2&&typeof t[0]==='string'&&/^[a-z][a-z0-9_-]{0,31}$/i.test(t[0])&&
    typeof t[1]==='string'&&/^#[a-f0-9]{6}$/.test(t[1])), 'invalid proxy role palette');
  const roleIds=palette.map(([id])=>id), roleKeys=sortedNames(roleIds);
  need(unique(roleIds).length===roleIds.length&&(!p||same(roleKeys,sortedNames(p.roles.map(k=>k.id))))&&
    (!expected||same(proof,expected)), 'proxy role palette is detached from the performance package or reviewed attempt');
  const cols=Math.min(s.tiles.length,3),rowCount=Math.ceil(s.tiles.length/cols),b=entry.buffer;
  need(uint(width,320)&&width>=96&&uint(height,180)&&height>=64&&b?.subarray(0,8).toString('hex')==='89504e470d0a1a0a'&&
    b.length>=33&&b.readUInt32BE(16)===4+cols*(width+4)&&b.readUInt32BE(20)===4+rowCount*(height+17), 'proxy tile geometry does not match image');
  const all=width*height;
  for(const [i,tile] of s.tiles.entries()){
    need(same(tile.xy,[4+(i%cols)*(width+4),17+Math.floor(i/cols)*(height+17)])&&tile.counts&&
      same(sortedNames(Object.keys(tile.counts)),roleKeys), 'proxy tile counts are detached from exact tile geometry or named roles');
    let visible=0;
    for(const id of roleIds){
      const a=tile.counts[id];
      need(Array.isArray(a)&&a.length===keys.length&&a.every(n=>uint(n,all))&&a[0]===a[1]+a[2]+a[3], 'inconsistent proxy role counts');
      visible+=a[1];
    }
    need(visible<=all, 'proxy role visible counts exceed tile pixels');
  }
}
function verifySection(s,c,entry,report,expectedPalette) {
  const src=s.side==='source';
  const p=src?report.sourcePackage:
    report.destinationPackage?.sha256===s.packageSha256?report.destinationPackage:null;
  need(s.side==='source'||s.side==='destination','invalid set side');
  const a=src?null:report.attempts[s.attempt];
  const digest=src?p.sha256:a?.packageSha256;
  need(hex(digest)&&s.packageSha256===digest,'incorrect performance package link');
  if(!src)need(a.index===s.attempt&&a.kind===s.attemptKind,'incorrect destination attempt');
  const expected=src?report.reason==='source-performance-guard-failed'?'failed-review':'proxy-reviewed':
    a?.state==='planned'?'proxy-reviewed':'failed-review';
  need(s.imageState===expected,'negative media must not be presented as accepted evidence');
  need(entry?.sha256===s.imageSha256&&entry.kind===expected,'image bytes not bound to the reviewed transfer');
  validateFrameCoverage(s,c,expected==='proxy-reviewed');
  const fMap=new Map(s.frames.map(q=>[q.frame,q]));
  need(s.tiles.length>0&&s.tiles.length<=6,'invalid tile witness count');
  for(const [i,t] of s.tiles.entries())need(hex(t.poseSha256)&&t.poseSha256===fMap.get(t.frame)?.poseSha256&&(!i||t.frame>s.tiles[i-1].frame),
    'review tile does not match its exact pose witness');
  verifyProxyTiles(s,entry,p,expectedPalette);
  const checks=s.frames.flatMap(f=>f.guards),failed=checks.filter(q=>!q.passed).length;
  if(p){
    need(tagged(p)&&p.clock.fps===c.fps&&p.clock.frames===c.frames&&p.clock.firstFrame===c.firstFrame,'invalid performance package/clock');
    const poseDig=performanceDigest(s.frames.map(f=>({frame:f.frame,poseSha256:f.poseSha256})));
    need(p.frameEvidenceSha256===poseDig,'exact frame poses do not bind into performance package');
    need(p.verification.checkedGuardFrames===checks.length&&p.verification.failedGuards===failed,'incorrect guard counts');
  }
  if(a)need(a.failedGuards===failed,'incorrect destination guard failures');
  if(expected==='proxy-reviewed')need(!failed,'passing review includes a failed frame guard');
  return checks.length;
}

export function prepareSetTransferBundle(spec,{inspectFailed=false,reviewFrames,includeRecipe=false}={}) {
  const {tool,images}=make(),report=tool.plan(spec),ok=report.state==='planned';
  if(!ok&&!inspectFailed)return {state:'blocked',reason:report.reason,report};
  need(tagged(report)&&report.format==='auteur.set-performance/1','invalid replayable transfer digest');
  const frames=requested(report,reviewFrames),entries=[file('transfer.json','transfer-receipt',data(report))];
  const sections=[];
  const sides=[{side:'source',name:'source.png',kind:'source',index:null},
    ...report.attempts.map(a=>({side:'destination',name:'target-'+String(a.index).padStart(2,'0')+
      (a.state==='planned'?'-accepted.png':'-failed.png'),kind:a.kind,index:a.index}))];
  for(const s of sides) {
    const selector={side:s.side,...(s.index===null?{}:{attempt:s.index})};
    const evidence=Array.from({length:report.clock.frames},(_,i)=>{
      const f=tool.frame(report,report.clock.firstFrame+i,selector);
      need(f.transferSha256===report.sha256,'frame belongs to a different transfer');
      return {frame:f.frame,clock:f.clock,poseSha256:f.poseSha256,guards:f.guards};
    });
    const present=new Set(evidence.filter(f=>hex(f.poseSha256)).map(f=>f.frame));
    const pick=frames.filter(f=>present.has(f));
    // A very narrow failure can leave none of the preferred samples
    // present; retain an explicit uncovered proof record instead of
    // substituting a later frame for the requested image.
    need(pick.length>0,'none of the requested exact frames has a model image on '+s.name);
    const r=tool.review(report,{...selector,frames:pick,reviewFailed:true});
    const image=images[r.image-1];
    need(image?.mimeType==='image/png','expected authored review PNG');
    const bytes=Buffer.from(image.data,'base64'),e=file(s.name,r.state,bytes);
    need(e.sha256===r.sheetSha256&&r.transferSha256===report.sha256,'render byte receipt mismatch');
    entries.push(e);
    const section={side:s.side,attempt:s.index,attemptKind:s.kind,imagePath:s.name,imageState:r.state,imageSha256:r.sheetSha256,
      packageSha256:r.packageSha256,proxyEvidence:r.proxyEvidence,tiles:r.tiles,frames:evidence};
    verifySection(section,report.clock,e,report,s.side==='destination'?sections[1]?.proxyEvidence:undefined);
    sections.push(section);
  }
  if(ok){
    const accepted=tool.handoff(report);
    const keys=accepted.retargetedKeys,total=keys.totalFrames;
    const all=[...keys.frames];
    for(let i=keys.nextIndex;i!==null;){
      const page=tool.handoff(report,{fromIndex:i,limit:6}).retargetedKeys;
      all.push(...page.frames);i=page.nextIndex;
    }
    need(total===all.length&&accepted.transferSha256===report.sha256&&accepted.destinationPackage.sha256===report.destinationPackage.sha256,
      'incomplete or detached retargeted key export');
    entries.push(file('retargeted-keys.json','accepted-authored-keys',data({...accepted,
      retargetedKeys:{...keys,frames:all,nextIndex:null}})));
  }
  const exact={format:'auteur.contact-transfer-exact-frames/1',transferSha256:report.sha256,clock:report.clock,
    sections,repairs:compared(report,sections),...scope()};
  entries.push(file('frame-evidence.json','exact-frame-witnesses',data(exact)));
  if(includeRecipe)entries.push(file('recipe.json','supplied-replay-input',data(spec)));
  const state=ok?'authored-proxy-transfer-ready':'failed-transfer-review';
  const manifest={format,state,reason:report.reason,transferSha256:report.sha256,
    sourcePackageSha256:report.sourcePackage.sha256,destinationPackageSha256:report.destinationPackage?.sha256??null,
    exactClock:report.clock,requestedReviewFrames:frames,repairFrames:report.repairKeys,
    recipeSha256:performanceDigest(spec),files:entries.map(({path,kind,sha256,bytes})=>({path,kind,sha256,bytes})),
    proofScope:purpose,...scope()};
  manifest.sha256=performanceDigest(manifest);
  return {state,manifest,entries};
}

export function verifySetTransferBundle(directory,{replay=false}={}) {
  const root=resolve(directory);need(lstatSync(root).isDirectory(),'expected regular bundle directory');
  const manifest=jsonLocal(join(root,'manifest.json'));
  need(manifest.format===format&&tagged(manifest)&&manifest.proofScope===purpose&&manifest.liveEvidence===null&&manifest.executed===false,'invalid manifest');
  const entries=manifest.files;
  need(Array.isArray(entries)&&entries.length>=3&&entries.length<=14&&unique(entries.map(f=>f.path)).length===entries.length,
    'invalid bundle file inventory');
  const map=new Map(entries.map(e=>[e.path,e])),names=sortedNames([...map.keys(),'manifest.json']);
  need(JSON.stringify(sortedNames(readdirSync(root)))===JSON.stringify(names),'bundle directory contents differ from manifest');
  const reviewedBytes=new Map();
  for(const e of entries){
    need(allowed.test(e.path)&&hex(e.sha256)&&Number.isInteger(e.bytes)&&e.bytes>0&&e.bytes<=6*1024*1024,'unexpected or oversized bundle entry');
    const p=join(root,e.path),s=lstatSync(p);need(s.isFile()&&s.size===e.bytes,'entry missing or size changed: '+e.path);
    const b=readFileSync(p);need(sha(b)===e.sha256,'entry digest changed: '+e.path);
    if(/\.png$/.test(e.path))reviewedBytes.set(e.path,b);
  }
  if(map.has('recipe.json'))need(performanceDigest(jsonLocal(join(root,'recipe.json')))===manifest.recipeSha256,'replay recipe digest changed');
  const T=jsonLocal(join(root,'transfer.json')),A=jsonLocal(join(root,'frame-evidence.json'));
  need(T.format==='auteur.set-performance/1'&&tagged(T)&&T.sha256===manifest.transferSha256&&A.transferSha256===T.sha256,
    'transfer and witness digests are unbound');
  need(A.format==='auteur.contact-transfer-exact-frames/1'&&performanceDigest(A.clock)===performanceDigest(T.clock)&&
    performanceDigest(A.clock)===performanceDigest(manifest.exactClock)&&manifest.sourcePackageSha256===T.sourcePackage.sha256&&
    manifest.destinationPackageSha256===(T.destinationPackage?.sha256??null),'incorrect exact frame clock or package links');
  need(A.sections.length===T.attempts.length+1&&A.sections[0].side==='source'&&
    A.sections.slice(1).every((s,i)=>s.side==='destination'&&s.attempt===i),'missing, repeated, or detached media attempt');
  for(const s of A.sections){
    const e=map.get(s.imagePath);
    need(e&&/\.png$/.test(e.path),'missing review PNG entry');
    verifySection(s,A.clock,{...e,buffer:reviewedBytes.get(e.path)},T,s.side==='destination'?A.sections[1]?.proxyEvidence:undefined);
  }
  need(performanceDigest(A.repairs)===performanceDigest(compared(T,A.sections)),'repair deltas do not match exact frame witnesses');
  if(manifest.state==='authored-proxy-transfer-ready'){
    need(T.state==='planned'&&T.destinationPackage&&map.has('retargeted-keys.json'),'ready transfer lacks accepted keys');
    const K=jsonLocal(join(root,'retargeted-keys.json'));
    need(K.transferSha256===T.sha256&&K.destinationPackage.sha256===T.destinationPackage.sha256&&tagged(K.destinationPackage)&&
      K.retargetedKeys.frames.length===K.retargetedKeys.totalFrames,'repaired keys do not match transfer');
  }else{
    need(manifest.state==='failed-transfer-review'&&T.state==='blocked'&&!map.has('retargeted-keys.json'),'failed bundle exposed or mislabeled approved keys');
  }
  if(replay){
    need(map.has('recipe.json'),'independent replay requires the explicit included recipe');
    const again=prepareSetTransferBundle(jsonLocal(join(root,'recipe.json')),{inspectFailed:manifest.state==='failed-transfer-review',
      reviewFrames:manifest.requestedReviewFrames,includeRecipe:true});
    need(again.manifest?.sha256===manifest.sha256&&again.entries.length===entries.length&&
      again.entries.every(e=>map.get(e.path)?.sha256===e.sha256),'offline replay did not reproduce the package and bytes');
  }
  return {state:'verified-authored-bundle',packageState:manifest.state,replayed:replay,sha256:manifest.sha256,
    transferSha256:manifest.transferSha256,artifacts:entries.length,proofScope:purpose,...scope()};
}
const sortedNames=x=>[...x].sort();

function main(args) {
  if(args[0]==='--verify') {
    need(args.length===2||args.length===3&&args[2]==='--replay','usage: node tools/export/export-set-performance.mjs --verify bundle-directory [--replay]');
    process.stdout.write(JSON.stringify(verifySetTransferBundle(args[1],{replay:args[2]==='--replay'}),null,2)+'\n');return;
  }
  const flags=Object.create(null), allowedFlags=new Set(['--spec','--out','--review-frames','--inspect-failed','--include-recipe']);
  for(let i=0;i<args.length;i++){
    const k=args[i];need(allowedFlags.has(k)&&!Object.hasOwn(flags,k),'unknown or repeated option');
    if(k==='--inspect-failed'||k==='--include-recipe')flags[k]=true;
    else{need(i+1<args.length&&!args[i+1].startsWith('--'),'missing option value');flags[k]=args[++i];}
  }
  need(flags['--spec']&&flags['--out'],'usage: node tools/export/export-set-performance.mjs --spec transfer.json --out NEW-directory [--review-frames 0,6,12] [--inspect-failed] [--include-recipe]');
  const f=flags['--review-frames'];
  if(f!==undefined)need(/^\d+(?:,\d+)*$/.test(f),'review frames use a comma-separated integer list');
  const p=prepareSetTransferBundle(jsonLocal(flags['--spec'],2*1024*1024),{inspectFailed:flags['--inspect-failed']===true,
    includeRecipe:flags['--include-recipe']===true,reviewFrames:f?.split(',').map(Number)});
  if(!p.manifest){process.stdout.write(JSON.stringify(p,null,2)+'\n');process.exitCode=2;return;}
  const out=resolve(flags['--out']);mkdirSync(out);
  for(const e of p.entries){need(allowed.test(e.path),'unexpected artifact path');writeFileSync(join(out,e.path),e.buffer,{flag:'wx'});}
  writeFileSync(join(out,'manifest.json'),data(p.manifest),{flag:'wx'});
  process.stdout.write(JSON.stringify(verifySetTransferBundle(out),null,2)+'\n');
  if(p.state==='failed-transfer-review')process.exitCode=2;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{main(process.argv.slice(2));}catch(e){process.stderr.write(String(e?.message??e)+'\n');process.exitCode=1;}
}
