import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash,randomUUID } from 'node:crypto';
import { mkdtemp,readFile,writeFile,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { auditPaletteEvidence,paletteChecksIdentity,IMAGE_ORDER } from '../lib/palette-evidence-audit.mjs';
import { verifyOne } from '../lib/verify-selection.mjs';
import { checks as readyChecks } from '../../mcp/lang/modules/readiness.mjs';
import { checks as paletteChecks } from '../../mcp/lang/modules/palette.mjs';

const revision='c7796b958851362e0404dec15128bafc373f59c5';
const pinned=paletteChecksIdentity(),sha=b=>createHash('sha256').update(b).digest('hex');
const at=n=>new Date(Date.UTC(2026,11,16,20,0,n)).toISOString();
const jpeg=n=>Buffer.from([255,216,255,1,n,0,9,255,217]); // marker controls only, no claim of decoded pixels
function fixture(){
  const images=IMAGE_ORDER.map((stage,i)=>({stage,bytes:jpeg(i+1)}));
  const snapshot={session:'private-2026-blind',build:1794606036,protocol:4,simulator:false,complete:true,
    camera:{leaseHeld:false,active:false,rendering:false,ownedCamCount:0},runningJobs:0,activeOverrides:0,
    panelIds:['private-old-a','private-old-b']};
  function receipt(name,start,end){
    return {schema:'auteur.focused-check/1',...pinned[name],id:randomUUID(),revision,started:at(start),ended:at(end),
      expectedRuntime:'game',runtime:'game',stage:'checked',boundariesMatched:true,passed:true,reason:null,
      build:snapshot.build,protocol:snapshot.protocol,storyModeConfirmed:null,visualConfirmed:null,cleanupConfirmed:null,
      attachments:name==='palette'?images.map(x=>({bytes:x.bytes.length,sha256:sha(x.bytes)})):[]};
  }
  const input={schema:'auteur.palette-evidence/1',
    launch:{witness:'operator-visible',at:at(1),offlineStoryMode:true,visibleResponsive:true,paused:false,onlyController:true},
    readiness:receipt('readiness',2,3),readinessExit:0,before:{...structuredClone(snapshot),at:at(4)},palette:receipt('palette',5,10),paletteExit:0,
    after:{...structuredClone(snapshot),at:at(11)},cleanup:{ownedDeletions:2,undoRestored:true},
    visual:{reviewer:'operator-observed-triplet',onlyTargetPink:true,controlUnchanged:true,restoredAppearance:true}};
  return {input,images,run:()=>auditPaletteEvidence(input,{revision,images})};
}

test('consistent supplied packet is review-ready, never independent confirmation or merge authorization',()=>{
  const f=fixture(),a=f.run();
  assert.equal(a.stage,'review-ready');assert.equal(a.consistent,true);
  assert.equal(a.launcher,'reported-playable');
  assert.equal(a.fileIntegrity,'matching-ordered-jpeg-bytes');
  assert.equal(a.reportedVisual,'operator-reported-match');
  assert.equal(a.storyModeConfirmed,null);assert.equal(a.cleanupConfirmed,null);assert.equal(a.visualConfirmed,null);
  assert.equal(a.mergeAuthorized,false);
  assert.doesNotMatch(JSON.stringify(a),/private-/);
});

test('visible process, reachable pipe, fixtures or simulator cannot stand in for the required observations',()=>{
  for(const f of [
    i=>i.launch.witness='process-started',i=>i.launch.paused=true,i=>i.launch.visibleResponsive=false,
    i=>i.launch.offlineStoryMode=false,i=>i.launch.onlyController=false,
  ]){
    const c=fixture();f(c.input);
    assert.equal(c.run().stage,'launcher-world-unproven');
  }
  for(const f of [
    i=>i.readiness.runtime='sim',i=>i.readiness.runtime='fixture',i=>i.readiness.revision='a'.repeat(40),
    i=>i.readiness.scriptSha256='a'.repeat(64),i=>i.readiness.check=i.palette.check,
    i=>i.readiness.started=at(0),i=>i.readiness.storyModeConfirmed=true,i=>i.readinessExit=1,
  ]){
    const c=fixture();f(c.input);
    assert.equal(c.run().stage,'bridge-unproven');
  }
  const c=fixture();
  c.input.readiness.reason='player-not-confirmed';c.input.readiness.passed=false;
  assert.deepEqual(c.run().issues,['player-not-confirmed']);
});

test('independent idle baseline and exact chronology prevent taking credit for another run',()=>{
  for(const f of [
    i=>i.before.camera.leaseHeld=true,i=>i.before.runningJobs=1,i=>i.before.activeOverrides=1,
    i=>i.before.at=at(2),i=>i.before.complete=false,i=>i.before.simulator=true,
    i=>i.before.panelIds.push(i.before.panelIds[0]),
  ]){
    const c=fixture();f(c.input);
    assert.equal(c.run().stage,'pre-scene-hold');
  }
  for(const f of [i=>i.palette.id=i.readiness.id,i=>i.palette.revision='a'.repeat(40),
    i=>i.palette.started=at(3),i=>i.palette.visualConfirmed=true]){
    const c=fixture();f(c.input);
    assert.equal(c.run().stage,'scene-unproven');
  }
});

test('failed pre-dispatch gate is not a dirty session claim; ambiguous post-dispatch errors require cleanup',()=>{
  const f=fixture();
  Object.assign(f.input.palette,{stage:'before',passed:false,boundariesMatched:false,
    runtime:null,build:null,protocol:null,attachments:[],reason:'wrong-or-unavailable-runtime'});
  f.input.paletteExit=1;
  delete f.input.after;
  assert.deepEqual(f.run().issues,['focused-pre-dispatch-gate','wrong-or-unavailable-runtime']);
  f.input.palette.stage='after';
  assert.equal(f.run().stage,'restoration-hold');
  assert.ok(f.run().issues.includes('restoration-or-session-gap'));
});

test('stale media, wrong order, duplicate bytes or truncated/missing files are not credited',()=>{
  const tests=[
    c=>c.images.reverse(), c=>c.images.pop(), c=>{c.images[1].bytes=jpeg(9);},
    c=>{c.images[2].bytes=Buffer.from('not-jpeg-data');},
    c=>{c.images[2].bytes=c.images[1].bytes;c.input.palette.attachments[2]=c.input.palette.attachments[1];},
    c=>{c.input.palette.attachments[2].bytes=17;},
  ];
  for(const change of tests){
    const c=fixture();change(c);
    assert.equal(c.run().stage,'media-unproven');
  }
});

test('independent cleanup holds a positive focused check; matching images cannot prove color',()=>{
  for(const f of [
    i=>i.after.session='another-private-session',i=>i.after.build++,i=>i.after.camera.active=true,
    i=>i.after.camera.ownedCamCount=1,i=>i.after.activeOverrides=1,i=>i.after.panelIds.pop(),
    i=>i.after.at=at(6),i=>i.after.complete=false,i=>i.cleanup.ownedDeletions=1,
  ]){
    const c=fixture();f(c.input);
    assert.equal(c.run().stage,'restoration-hold');
  }
  const c=fixture();c.input.visual.onlyTargetPink=false;
  assert.equal(c.run().stage,'visual-review-unproven');
  assert.equal(c.run().fileIntegrity,'matching-ordered-jpeg-bytes');
});

test('the offline audit accepts real verifyOne receipt shape, exact check names and exact byte hashes',async()=>{
  const f=fixture();
  const host={run:async()=>({ok:true,checks:[],images:[],value:{
    stage:'checked',build:f.input.before.build,protocol:f.input.before.protocol,returnedTrue:true,
  }})};
  const r=readyChecks.find(c=>c.name.includes('distinguish simulator'));
  const r1=await verifyOne(host,{...r,name:'readiness: '+r.name},{one:'game',expect:revision},null);
  const p=paletteChecks.find(c=>c.name.includes('one glass panel'));
  host.run=async()=>({ok:true,checks:[],images:f.images.map(x=>({data:x.bytes.toString('base64')})),value:{
    stage:'checked',build:f.input.before.build,protocol:f.input.before.protocol,returnedTrue:true,
  }});
  const p1=await verifyOne(host,{...p,name:'palette: '+p.name},{one:'game',expect:revision},null);
  f.input.readiness={...r1,started:at(2),ended:at(3)};
  f.input.palette={...p1,started:at(5),ended:at(10)};
  assert.equal(f.run().stage,'review-ready');
});

test('CLI validates actual explicit file bytes, strips private session information, and returns a hold code',async()=>{
  const folder=await mkdtemp(join(tmpdir(),'auteur-palette-audit-'));
  const cli=fileURLToPath(new URL('../post/audit-palette-evidence.mjs',import.meta.url));
  const run=promisify(execFile),f=fixture(),packet=join(folder,'bundle.json');
  try{
    await writeFile(packet,JSON.stringify(f.input));
    const files=f.images.map(x=>join(folder,x.stage+'.jpg'));
    await Promise.all(files.map((file,i)=>writeFile(file,f.images[i].bytes)));
    const args=[cli,revision,packet,...files];
    const a=await run(process.execPath,args);
    assert.equal(JSON.parse(a.stdout).stage,'review-ready');
    assert.doesNotMatch(a.stdout,/private-/);
    await writeFile(files[1],jpeg(9));
    await assert.rejects(run(process.execPath,args),e=>e.code===1&&JSON.parse(e.stdout).stage==='media-unproven');
    await assert.rejects(run(process.execPath,[cli,revision,'absent.json']),e=>e.code===2&&!e.stderr.includes('absent.json'));
    assert.equal(JSON.parse(await readFile(packet,'utf8')).schema,'auteur.palette-evidence/1');
  }finally{await rm(folder,{recursive:true,force:true});}
});
