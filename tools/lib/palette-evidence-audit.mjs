// Compare supplied operator notes, pinned focused receipts and local JPEG bytes.
// This code never starts a launcher, game, worker, capture or MCP connection.
import { createHash } from 'node:crypto';
import { checks as readyChecks } from '../../mcp/lang/modules/readiness.mjs';
import { checks as paletteChecks } from '../../mcp/lang/modules/palette.mjs';
import { selectOne } from './verify-selection.mjs';

export const READY_SELECTOR='readiness: distinguish simulator';
export const PALETTE_SELECTOR='palette: game:';
export const IMAGE_ORDER=Object.freeze(['before','applied','restored']);
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const hex=(text,n)=>typeof text==='string'&&text.length===n&&/^[0-9a-f]+$/.test(text);
const dict=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const time=s=>{
  if(typeof s!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(s))return NaN;
  const n=Date.parse(s);
  return Number.isFinite(n)&&new Date(n).toISOString()===s?n:NaN;
};
const sane=(x,min,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(x)&&x>=min&&x<=max;

export function paletteChecksIdentity(){
  const checks=[
    ...readyChecks.map(c=>({...c,name:'readiness: '+c.name})),
    ...paletteChecks.map(c=>({...c,name:'palette: '+c.name})),
  ];
  return Object.fromEntries([['readiness',READY_SELECTOR],['palette',PALETTE_SELECTOR]].map(([key,only])=>{
    const c=selectOne(checks,[],{only:[only],one:'game',all:key==='palette'});
    return [key,{check:c.name,scriptSha256:digest(c.code)}];
  }));
}

function receiptLooksPinned(r,expected,check){
  return dict(r)&&r.schema==='auteur.focused-check/1'&&r.revision===expected&&r.check===check.check&&
    r.scriptSha256===check.scriptSha256&&typeof r.id==='string'&&
    /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(r.id)&&
    r.expectedRuntime==='game'&&r.storyModeConfirmed===null&&r.visualConfirmed===null&&r.cleanupConfirmed===null;
}
function receiptPassed(r){
  return r.runtime==='game'&&r.stage==='checked'&&r.boundariesMatched===true&&r.passed===true&&
    r.reason===null&&sane(r.build,1)&&sane(r.protocol,4)&&time(r.started)<=time(r.ended);
}
const allowedReasons=new Set(['wrong-or-unavailable-runtime','player-not-confirmed','identity-unconfirmed','session-changed','check-or-attachment-failed','unknown']);
function reason(r){return allowedReasons.has(r?.reason)?r.reason:'unreported';}
function ids(a){
  return Array.isArray(a)&&a.length<=64&&new Set(a).size===a.length&&
    [...a].every(x=>typeof x==='string'&&/^[a-z0-9:_-]{1,96}$/i.test(x));
}
function sameIds(a,b){return a.length===b.length&&a.every(k=>b.includes(k));}
function status(s,b){
  return dict(s)&&s.simulator===false&&s.build===b.build&&s.protocol===b.protocol&&
    typeof s.session==='string'&&/^[a-z0-9:_-]{1,128}$/i.test(s.session);
}
function idle(s){
  const c=s.camera;
  return s.complete===true&&c?.leaseHeld===false&&c.active===false&&c.rendering===false&&
    c.ownedCamCount===0&&s.runningJobs===0&&s.activeOverrides===0&&ids(s.panelIds);
}
function jpeg(bytes){
  return Buffer.isBuffer(bytes)&&bytes.length>=8&&bytes.length<=24*1024*1024&&
    bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff&&bytes.at(-2)===0xff&&bytes.at(-1)===0xd9;
}
function stills(expected,images){
  if(!Array.isArray(expected)||expected.length!==3||!Array.isArray(images)||images.length!==3)return 'missing-triplet';
  const hashes=[];
  for(const [i,name] of IMAGE_ORDER.entries()){
    if(images[i]?.stage!==name)return 'stage-order';
    const b=images[i].bytes,e=expected[i];
    if(!jpeg(b))return 'not-jpeg-marked';
    if(e?.bytes!==b.length||!hex(e.sha256,64)||digest(b)!==e.sha256)return 'attachment-mismatch';
    hashes.push(e.sha256);
  }
  return new Set(hashes).size===3?null:'duplicate-attachment';
}

export function auditPaletteEvidence(input,{revision,images=[]}={}){
  if(!hex(revision,40))throw Error('Need an independently selected full review revision');
  if(!dict(input)||input.schema!=='auteur.palette-evidence/1')throw Error('Invalid palette evidence input schema');
  const summary={schema:'auteur.palette-audit/1',source:'supplied',expectedRevision:revision,
    launcher:'not-established',bridge:'not-established',scene:'not-established',
    fileIntegrity:'not-established',restoration:'not-established',reportedVisual:'unconfirmed',
    storyModeConfirmed:null,visualConfirmed:null,cleanupConfirmed:null,mergeAuthorized:false};
  const result=(stage,issues=[])=>({...summary,stage,consistent:stage==='review-ready',issues});
  const {launch,readiness,readinessExit,palette,paletteExit,before,after,visual,cleanup}=input;
  // Do not infer the loader, game world, or root cause from a silent pipe.
  if(!dict(launch)||launch.witness!=='operator-visible'||launch.offlineStoryMode!==true||
    launch.visibleResponsive!==true||launch.paused!==false||launch.onlyController!==true||
    !Number.isFinite(time(launch.at)))return result('launcher-world-unproven',['playable-offline-story-mode-witness-missing']);
  summary.launcher='reported-playable';
  const identity=paletteChecksIdentity();
  if(!receiptLooksPinned(readiness,revision,identity.readiness))
    return result('bridge-unproven',['readiness-receipt-missing-or-unpinned']);
  if(readinessExit!==0||!receiptPassed(readiness)||!Array.isArray(readiness.attachments)||readiness.attachments.length!==0||
    !(time(launch.at)<=time(readiness.started)))
    return result('bridge-unproven',[reason(readiness)==='unreported'?'readiness-chronology-or-shape':reason(readiness)]);
  summary.bridge='matching-focused-receipt';
  summary.build=readiness.build;
  if(!status(before,readiness)||!idle(before)||!(time(readiness.ended)<=time(before.at)))
    return result('pre-scene-hold',['independent-idle-baseline-missing-or-mismatched']);
  if(!receiptLooksPinned(palette,revision,identity.palette)||palette.id===readiness.id)
    return result('scene-unproven',['palette-receipt-missing-or-unpinned']);
  if(!(time(before.at)<=time(palette.started)&&time(palette.started)<=time(palette.ended)))
    return result('scene-unproven',['palette-chronology-gap']);
  if(paletteExit===1&&palette.stage==='before'&&palette.passed===false&&palette.boundariesMatched===false&&
    palette.runtime===null&&Array.isArray(palette.attachments)&&!palette.attachments.length)
    return result('scene-unproven',['focused-pre-dispatch-gate',reason(palette)]);
  const issues=[];
  if(!status(after,readiness)||!idle(after)||after.session!==before.session||
    !(time(palette.ended)<=time(after.at))||!sameIds(before.panelIds,after.panelIds)||
    cleanup?.ownedDeletions!==2||cleanup?.undoRestored!==true)issues.push('restoration-or-session-gap');
  else summary.restoration='matching-reported-ledger';
  if(paletteExit!==0||!receiptPassed(palette)||palette.build!==readiness.build||palette.protocol!==readiness.protocol)
    issues.push('focused-scene-check-failed');
  else summary.scene='matching-focused-receipt';
  const broken=stills(palette.attachments,images);
  if(broken)issues.push(broken);
  else summary.fileIntegrity='matching-ordered-jpeg-bytes';
  if(visual?.reviewer!=='operator-observed-triplet'||visual.onlyTargetPink!==true||
    visual.controlUnchanged!==true||visual.restoredAppearance!==true)issues.push('visual-review-missing-or-inconclusive');
  else summary.reportedVisual='operator-reported-match';
  return result(issues.includes('restoration-or-session-gap')?'restoration-hold':
    issues.includes('focused-scene-check-failed')?'scene-unproven':broken?'media-unproven':
    issues.length?'visual-review-unproven':'review-ready',issues);
}
