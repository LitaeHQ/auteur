// An editorial handoff over exact SetScreen and FirstTake evidence.
// No new renderer, evidence acquisition, file access or approval authority.
import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';
import {install as makeScreen} from './set_screen.mjs';
import {inspectFirstTake} from './first_take.mjs';

const format='auteur.set-brief/1';
const tags=['editorial handoff','variant evidence','first take review','comparative control','offline'];
const example='const s=setScreen.plan(comparison);const h=setScreen.handoff(s);const b=setBrief.plan(comparison,h,{caseId:"blue"});';
export const api=[
  {name:'setBrief.plan',sig:'setBrief.plan(comparison,receipt,{caseId,view?,policy?})',tags,
    returns:'{state,reason,view,sha256,targets,controls,runtime:"blocked",visualConfirmed:null}',
    summary:'Offline. Replay the selected SetScreen pair, align actual FirstTake witness rows by authored camera, role, clock and edit frame, and test comparative parity of unchanged controls. No visual or live approval.',
    example:example+'return b;'},
  {name:'setBrief.inspect',sig:'setBrief.inspect(original,role)',tags,
    returns:'{role,kind,frames,links,thresholds}',
    summary:'Offline. Inspect aligned baseline/selected frame evidence for one exact target or control, with its source observation and byte digest.',
    example:example+'return setBrief.inspect(b,"hero");'},
  {name:'setBrief.card',sig:'setBrief.card(original)',tags,
    returns:'auteur.set-brief/1 decision card',
    summary:'Offline. Return the portable scoped editorial brief. Reference existing FirstTake JSON/PNG and editable GLB without copying, accepting, or moving original media.',
    example:example+'return setBrief.card(b);'},
  {name:'setBrief.check',sig:'setBrief.check(comparison,receipt,selection,card)',tags,
    returns:'{state:"checked"|"blocked",reason?,sha256?,visualConfirmed:null}',
    summary:'Offline. Independently rebuild the decision card from the exact authored alternatives and proxy renders. Authored layout, audit thresholds, original frame witnesses and artifact references cannot be swapped.',
    example:example+'return setBrief.check(comparison,h,{caseId:"blue"},setBrief.card(b));'},
];
const evidence={source:'authored-proxy-pixels',runtime:'blocked',executed:false,visualConfirmed:null,worldClearance:null,
  humanReview:null,localMediaChecked:false,betweenFrames:null};
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const own=(x,k)=>Object.hasOwn(x,k);
const finite=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b;
const int=(x,a,b)=>Number.isInteger(x)&&finite(x,a,b);
const id=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,27}$/i.test(x)&&!(x in Object.prototype)&&x!=='prototype'&&x!=='then';
const hash=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
const stable=x=>Array.isArray(x)?x.map(stable):obj(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
const fingerprint=x=>createHash('sha256').update(JSON.stringify(stable(x))).digest('hex');
const eq=(a,b)=>fingerprint(a)===fingerprint(b);
const clone=x=>JSON.parse(JSON.stringify(x));
const blocked=(reason,extra={})=>({...evidence,state:'blocked',reason,...extra});
const diff=(a,b)=>b-a;
const show=x=>x===null?'unmeasured':x;
function copy(raw,need){
  let nodes=60000,chars=360000;
  function one(x,depth){
    need(--nodes>=0&&depth<=24,'bounded acyclic input required');
    if(x===null||typeof x==='boolean'||Number.isFinite(x))return x;
    if(typeof x==='string'){need(x.length<=200&&(chars-=x.length)>=0,'text budget exceeded');return x;}
    need(typeof x==='object'&&!isProxy(x),'expected only inert JSON');
    const arr=Array.isArray(x), proto=Object.getPrototypeOf(x),keys=Reflect.ownKeys(x);
    need(arr||proto===null||(!isProxy(proto)&&Object.getPrototypeOf(proto)===null),'expected a plain record');
    if(arr)need(keys.pop()==='length'&&keys.length===x.length&&x.length<=256,'bounded dense array required');
    const out=arr?[]:Object.create(null);
    for(const [i,k] of keys.entries()){
      const d=Object.getOwnPropertyDescriptor(x,k);
      need(typeof k==='string'&&k.length<=64&&(chars-=k.length)>=0&&(!arr||k===String(i))&&
        d.enumerable&&own(d,'value'),'expected own data, not getters');
      out[k]=one(d.value,depth+1);
    }
    return out;
  }
  return stable(one(raw,0));
}
function metrics(r,t){
  const {projected,visible,behind,tied,visiblePermille,rect,reason,pass}=r;
  return {projected,visible,behind,tied,visiblePermille,rect,reason,pass,
    pixelMargin:projected?visible-t.minPixels:null,fractionMargin:projected?visiblePermille-t.minVisiblePermille:null};
}
function pair(base,sel,t,policy,[width,height]){
  const a=metrics(base,t),b=metrics(sel,t),known=a.projected>0&&b.projected>0;
  const projectedChangePermille=known?Math.ceil(Math.abs(diff(a.projected,b.projected))*1000/a.projected):null;
  const visibilityDelta=known?diff(a.visiblePermille,b.visiblePermille):null;
  const center=(q)=>[(q[0]+q[2])*width/2,(q[1]+q[3])*height/2];
  const shift=a.rect&&b.rect?Math.hypot(...center(a.rect).map((v,i)=>v-center(b.rect)[i])):null;
  const issues=[];
  if(base.type==='control'){
    if(!base.pass||!sel.pass)issues.push('hard-control-witness-failed');
    if(!known||shift===null)issues.push('unmeasured-control');
    if(known&&visibilityDelta < -policy.maxControlLossPermille)issues.push('control-lost-visible-fraction');
    if(known&&projectedChangePermille>policy.maxControlSizeChangePermille)issues.push('control-projection-size-changed');
    if(shift!==null&&shift>policy.maxControlCenterShiftPx+1e-8)issues.push('control-visible-centre-shifted');
  }
  let signal;
  if(!known)signal='not-comparable';
  else if(base.pass!==sel.pass)signal=sel.pass?'hard-check-recovered':'hard-check-regressed';
  else if(Math.abs(visibilityDelta)>=policy.minTargetShiftPermille&&visibilityDelta!==0)
    signal=visibilityDelta>0?'more-visible-proxy-fraction':'less-visible-proxy-fraction';
  else if(Math.abs(diff(a.visible,b.visible))>=policy.minTargetPixelDelta&&a.visible!==b.visible)
    signal='pixel-count-changed-without-fraction-signal';
  else signal='no-material-proxy-change';
  return {frame:base.frame,baseline:a,selected:b,deltas:{projectedPx:diff(a.projected,b.projected),visiblePx:diff(a.visible,b.visible),
    visiblePermille:visibilityDelta,projectedChangePermille,visibleCenterShiftPx:shift},signal,issues};
}
const describe={
  'matched-proxy-witnesses':'Take these exact authored review inputs into editorial. Proxy thresholds and comparative controls passed. Obtain visual judgement separately.',
  'control-parity-failed':'Do not infer a better set from these paired pixels. Inspect the unchanged control and the variant blockers, or replan another common camera.',
  'hard-witness-rejected':'At least one selected shot fails its declared checks. Inspect the named failing frame/role; keep both inputs and fix or choose another authored view.',
  'no-view-selected':'No all-variant passing view was found; explicitly choose a view for diagnosis, or author a revised shared rig.',
};

export function install({GtaError}){
  const screen=makeScreen({GtaError}).globals.setScreen, held=new WeakMap();
  const need=(x,why)=>{if(!x)throw new GtaError('setBrief: '+why);};
  const fields=(x,keys,label)=>need(obj(x)&&Object.keys(x).every(k=>keys.includes(k)),'unexpected '+label+' fields');
  function choose(raw){
    const q=copy(raw,need);
    fields(q,['caseId','view','policy'],'selection');
    need(id(q.caseId)&&(q.view===undefined||id(q.view)),'select named candidate and optional view');
    const p=q.policy??{};
    fields(p,['maxControlLossPermille','maxControlSizeChangePermille','maxControlCenterShiftPx','minTargetShiftPermille','minTargetPixelDelta'],'policy');
    const policy={maxControlLossPermille:70,maxControlSizeChangePermille:120,maxControlCenterShiftPx:2.5,
      minTargetShiftPermille:50,minTargetPixelDelta:4,...p};
    need(int(policy.maxControlLossPermille,0,500)&&int(policy.maxControlSizeChangePermille,0,1000)&&
      finite(policy.maxControlCenterShiftPx,0,20)&&int(policy.minTargetShiftPermille,1,1000)&&int(policy.minTargetPixelDelta,1,10000),
      'invalid control parity bounds or target change thresholds');
    return {...q,policy};
  }
  function compile(comparison,receipt,selection){
    const q=choose(selection), r=copy(receipt,need);
    need(obj(r)&&r.format==='auteur.set-screen/1'&&hash(r.sha256),'need the exact original SetScreen receipt');
    const p=screen.plan(comparison);
    if(p.state==='blocked')return {result:blocked('setScreenBlocked',{cause:p.reason})};
    const h=screen.handoff(p);
    if(h.sha256!==r.sha256||!eq(r,h))return {result:blocked('screenReceiptDoesNotReplay')};
    if(!own(h.variants,q.caseId)||q.caseId===h.baseline)return {result:blocked('differentKnownVariantRequired')};
    const view=q.view??h.commonView;
    if(view===null)return {result:blocked('no-view-selected',{available:h.rig.order,next:describe['no-view-selected']})};
    if(!h.rig.order.includes(view))return {result:blocked('viewNotInSharedRig')};
    const L=h.baseline,R=q.caseId, left=screen.firstTake(p,L,view),right=screen.firstTake(p,R,view);
    // Compare the actual rendered witnesses, not a parsed prose answer or
    // a user-supplied checksum. Static exposures use two integer samples
    // of the same authored shared edit clock, never wall time or capture.
    need(eq(left.clock,right.clock)&&eq(left.scene.frames,right.scene.frames)&&eq(left.checks,right.checks)&&
      eq(left.size,right.size)&&eq(left.views[view],right.views[view]),'shared observation context did not reproduce');
    const x=inspectFirstTake(left,need),y=inspectFirstTake(right,need), proofs={};
    for(const [k,s,replay] of [[L,left,x],[R,right,y]]){
      const v=h.variants[k].views[view], a=replay.baseline;
      need(a.artifact.sha256===v.pngSha256&&a.attemptSha256===v.standaloneAttemptSha256&&a.pass===v.pass,
        'the camera observation did not reproduce');
      const files=[k+'.'+view+'.take.json',k+'.'+view+'.proxy.png',k+'.editable.glb',k+'.placement.json',k+'.brief.json'];
      const artifacts=h.artifacts.filter(a=>files.includes(a.name));
      need(artifacts.length===5&&artifacts.some(q=>q.name.endsWith('.proxy.png')&&q.sha256===a.artifact.sha256),'expected exact upstream file labels');
      proofs[k]={placementSha256:h.variants[k].placementSha256,specSha256:replay.m.specSha256,
        attemptSha256:a.attemptSha256,pngSha256:a.artifact.sha256,artifacts,
        verdict:a.pass?'hard-proxy-pass':'hard-proxy-rejected'};
    }
    const rows=x.baseline.rows, second=y.baseline.rows, dimensions=left.size;
    need(rows.length===second.length&&rows.length===left.scene.frames.length*left.checks.length,'missing paired witnesses');
    const roles={};
    for(let i=0;i<rows.length;i++){
      const a=rows[i],b=second[i];
      need(a.role===b.role&&a.frame===b.frame&&a.type===b.type&&a.check===b.check,'mismatched frame or role evidence');
      const t=left.checks.find(q=>q.id===a.check), role=a.role;
      if(a.type==='control')need(eq(left.scene.boxes[role],right.scene.boxes[role]),'control geometry changed');
      (roles[role]??={role,kind:a.type,thresholds:{minPixels:t.minPixels,minVisiblePermille:t.minVisiblePermille,safe:t.safe??null},
        originalRoles:a.type==='control'?{suppliedWithheldRow:h.rig.controlRows[role]}:
          {baseline:h.variants[L].roleBindings[role],selected:h.variants[R].roleBindings[role]},frames:[]}).frames.push(pair(a,b,t,q.policy,dimensions));
    }
    const all=Object.values(roles), controls=all.filter(r=>r.kind==='control'),targets=all.filter(r=>r.kind==='target');
    const issue=controls.flatMap(r=>r.frames.filter(f=>f.issues.length).map(f=>({role:r.role,frame:f.frame,issues:f.issues})));
    const hard=x.baseline.pass&&y.baseline.pass;
    const qualifies=hard&&!issue.length;
    const reason=!hard?'hard-witness-rejected':issue.length?'control-parity-failed':'matched-proxy-witnesses';
    const state=qualifies?'ready-for-proxy-review':'diagnostic-only';
    const world=h.rig.worldViews[view];
    const payload={format,state,reason,baseline:L,selected:R,view,
      evidence,screenSha256:h.sha256,stageSha256:h.stageSha256,screenCommonView:h.commonView,policy:q.policy,
      rig:{frame:h.frame,clock:x.m.clock,dimensions,local:h.rig.localViews[view],world,
        allCandidatePass:Object.values(h.variants).every(k=>k.views[view].pass),
        unrenderedSurveyRows:h.rig.unrenderedSurveyRows},proofs,roles,
      spatial:{baselineRoute:h.variants[L].route,selectedRoute:h.variants[R].route,
        delta:h.variants[R].delta,baselineRepair:h.variants[L].repair,selectedRepair:h.variants[R].repair,
        baselinePrefab:h.variants[L].prefab,selectedPrefab:h.variants[R].prefab},
      comparativeControl:{state:issue.length?'changed':'within-policy',issues:issue},next:describe[reason]};
    const card={...payload,sha256:fingerprint(payload)};
    const result={...evidence,state,reason,view,sha256:card.sha256,
      targets:targets.map(r=>({role:r.role,signals:r.frames.map(f=>f.signal)})),controls:payload.comparativeControl};
    return {result,card};
  }
  function plan(...args){const c=compile(...args);if(c.card)held.set(c.result,c.card);return c.result;}
  function lookup(p){const c=held.get(p);need(!!c,'use the original setBrief.plan');return c;}
  function card(p){return clone(lookup(p));}
  function inspect(p,role){
    const c=lookup(p);
    need(id(role)&&own(c.roles,role),'choose an exact role in this card');
    return clone({...c.roles[role],view:c.view,clock:c.rig.clock,
      links:{baseline:c.proofs[c.baseline],selected:c.proofs[c.selected]},source:c.evidence.source});
  }
  function check(comparison,receipt,selection,raw){
    const h=copy(raw,need);
    need(obj(h)&&h.format===format&&hash(h.sha256),'expected an exact set brief card');
    const {sha256,...data}=h;
    if(fingerprint(data)!==sha256)return blocked('cardChanged');
    const c=compile(comparison,receipt,selection);
    if(!c.card)return c.result;
    if(c.card.sha256!==sha256)return blocked('cardDoesNotReplay');
    return {...evidence,state:'checked',sha256,verdict:c.card.state,view:c.card.view};
  }
  return {globals:{setBrief:{plan,inspect,card,check}}};
}

export function asMarkdown(c){
  const lines=['# Set review: '+c.baseline+' and '+c.selected,'','**'+c.state+'** · '+c.reason,
    '',c.next,'','## Same authored camera',
    '', 'View: '+c.view+' · edit rate '+c.rig.clock.num+'/'+c.rig.clock.den+' · two held frames, starting at '+c.rig.clock.firstFrame+'.',
    'This is a modeled static proxy review. Existing files are references, not newly checked files. No live or human review.', '',
    '| Role / frame | Baseline visible / projected | Selected visible / projected | Visible fraction Δ (‰) | Control issues |',
    '|---|---:|---:|---:|---|'];
  for(const r of Object.values(c.roles))for(const f of r.frames)lines.push('| '+r.role+' / '+f.frame+
    ' | '+f.baseline.visible+' / '+f.baseline.projected+' | '+f.selected.visible+' / '+f.selected.projected+
    ' | '+show(f.deltas.visiblePermille)+' | '+(f.issues.join(', ')||'none')+' |');
  const {delta,selectedRoute,baselineRoute}=c.spatial;
  lines.push('','## Set and route effect','',
    'Added: '+(delta.added.join(', ')||'none')+' · Removed: '+(delta.removed.join(', ')||'none')+
    ' · Changed: '+(delta.changed.map(x=>x.role+' ('+x.changes.join(', ')+')').join('; ')||'none')+'.',
    'Authored route: '+baselineRoute.lengthM.toFixed(2)+' m → '+selectedRoute.lengthM.toFixed(2)+' m; '+
    (selectedRoute.sameAsBaseline?'same exact route.':'different modeled route.'),'','## Upstream review files','');
  for(const [k,v] of Object.entries(c.proofs)){
    lines.push('### '+k,'','FirstTake attempt SHA-256: '+v.attemptSha256,'');
    for(const a of v.artifacts)lines.push('- '+a.name+' · SHA-256 '+a.sha256);
    lines.push('');
  }
  lines.push('SetScreen SHA-256: '+c.screenSha256,'','Decision card SHA-256: '+c.sha256,'');
  return lines.join('\n');
}
