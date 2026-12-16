// Author-offered offline placement alternatives against one frozen SetBrief.
// No generated camera, process, game mutation, renderer, or archive custody.
import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';
import {install as makeBrief} from './set_brief.mjs';
import {install as makeScreen} from './set_screen.mjs';
import {install as makeJourney} from './set_journey.mjs';
import {install as makeLayout} from './set_layout.mjs';

const format='auteur.set-retake/1';
const tags=['set repair alternatives','comparative control','same-shot retake','route preservation','offline'];
const demo='const p=setRetake.plan({comparison,receipt,selection,card,offers:{moveAside:{moves:{baffle:[.65,0]}}}});';
export const api=[
  {name:'setRetake.plan',sig:'setRetake.plan({comparison,receipt,selection,card,offers,policy?})',tags,
    returns:'{state,reason?,view,choices,runtime:"blocked",visualConfirmed:null}',
    summary:'Offline. Replay the diagnostic SetBrief and test only explicitly offered XY shifts on owned authored prop stacks at the exact same camera. Refuse target/control regressions and route or scope compromises; never execute or select automatically.',
    example:demo+'return p;'},
  {name:'setRetake.handoff',sig:'setRetake.handoff(original,choice)',tags,
    returns:'auteur.set-retake/1 selected repair receipt',
    summary:'Offline. Select one proven offered alternative explicitly and receive its immutable scope/route/SetBrief proof. Failed alternatives remain diagnostic and cannot produce a handoff.',
    example:demo+'return setRetake.handoff(p,"moveAside");'},
  {name:'setRetake.firstTake',sig:'setRetake.firstTake(original,choice)',tags,
    returns:'auteur.first-take/1 input',
    summary:'Offline. Retrieve the selected variant at the exact frozen view for ordinary FirstTake rehearsal. This does not edit the source or produce game pixels.',
    example:demo+'return setRetake.firstTake(p,"moveAside");'},
  {name:'setRetake.check',sig:'setRetake.check(input,receipt)',tags,
    returns:'{state:"checked"|"blocked",reason?,choice?,sha256?,visualConfirmed:null}',
    summary:'Offline. Independently redo the supplied diagnostic, offered move, independent placement/route and comparative proof before accepting a portable repair handoff.',
    example:'const p=setRetake.plan(input);return setRetake.check(input,setRetake.handoff(p,"moveAside"));'},
];
const evidence={source:'authored-proxy-pixels',runtime:'blocked',executed:false,visualConfirmed:null,worldClearance:null,humanReview:null};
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
const E=1e-7;
const spin=([x,y,z=0],d)=>[x*Math.cos(d*Math.PI/180)-y*Math.sin(d*Math.PI/180),x*Math.sin(d*Math.PI/180)+y*Math.cos(d*Math.PI/180),z];
const norm=v=>Math.hypot(...v);
const sub=(a,b)=>a.map((v,k)=>v-b[k]);
function copy(raw,need){
  let nodes=145000,chars=680000;
  function one(x,depth){
    need(--nodes>=0&&depth<=29,'bounded acyclic input required');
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

export function install({GtaError}){
  const B=makeBrief({GtaError}).globals.setBrief,S=makeScreen({GtaError}).globals.setScreen,
    J=makeJourney({GtaError}).globals.setJourney,L=makeLayout({GtaError}).globals.setLayout,H=new WeakMap();
  const need=(x,why)=>{if(!x)throw new GtaError('setRetake: '+why);};
  const fields=(x,keys,label)=>need(obj(x)&&Object.keys(x).every(k=>keys.includes(k)),'unexpected '+label+' fields');
  function keys(x,min,max,label){
    const l=obj(x)?Object.keys(x):[];
    need(obj(x)&&int(l.length,min,max)&&l.every(id)&&new Set(l.map(k=>k.toLowerCase())).size===l.length,
      'need '+min+'–'+max+' distinct '+label+' names');
    return l;
  }
  function parse(raw){
    const q=copy(raw,need),p=q?.policy??{};
    fields(q,['comparison','receipt','selection','card','offers','policy'],'retake');
    fields(p,['maxShiftM','minControlRecoveryPermille','route'],'policy');
    const route=p.route??{kind:'exact'};
    fields(route,['kind','maxExtraM'],'route policy');
    const policy={maxShiftM:p.maxShiftM??1.5,minControlRecoveryPermille:p.minControlRecoveryPermille??25,route};
    need(finite(policy.maxShiftM,.01,3)&&int(policy.minControlRecoveryPermille,1,1000)&&
      (route.kind==='exact'&&route.maxExtraM===undefined||route.kind==='same-openings'&&finite(route.maxExtraM,0,2)),
      'invalid shift, recovery or route limit');
    for(const k of keys(q.offers,1,6,'offer')){
      const x=q.offers[k];fields(x,['moves'],k);
      for(const root of keys(x.moves,1,3,k+' root')){
        const v=x.moves[root];
        need(Array.isArray(v)&&v.length===2&&v.every(y=>finite(y,-policy.maxShiftM,policy.maxShiftM))&&
          norm(v)>E&&norm(v)<=policy.maxShiftM+E,'offer '+k+' needs nonzero bounded stage-local XY root offsets');
      }
    }
    return {q,policy};
  }
  function qualities(old,fresh,policy){
    const losses=[],gains=[];
    for(const [role,a] of Object.entries(old.roles)){
      const b=fresh.roles[role];
      need(b&&a.kind===b.kind&&eq(a.thresholds,b.thresholds)&&eq(a.originalRoles,b.originalRoles)&&
        a.frames.length===b.frames.length,'retake altered the witness roles');
      for(const [i,r] of a.frames.entries()){
        const s=b.frames[i];need(r.frame===s.frame&&eq(r.baseline,s.baseline),'baseline pixels or observation clock changed');
        const x=r.selected,y=s.selected;
        const loss=(!y.pass&&x.pass)||y.visible<x.visible||y.visiblePermille<x.visiblePermille;
        if(loss)losses.push({role,frame:r.frame,kind:a.kind,oldVisible:x.visible,newVisible:y.visible,
          oldPermille:x.visiblePermille,newPermille:y.visiblePermille});
        const improved=(!x.pass&&y.pass)||(a.kind==='control'&&r.issues.some(t=>
          t==='control-lost-visible-fraction'&&y.visiblePermille-x.visiblePermille>=policy.minControlRecoveryPermille||
          t==='control-visible-centre-shifted'&&s.deltas.visibleCenterShiftPx!==null&&r.deltas.visibleCenterShiftPx-s.deltas.visibleCenterShiftPx>=.5||
          t==='control-projection-size-changed'&&s.deltas.projectedChangePermille!==null&&r.deltas.projectedChangePermille-s.deltas.projectedChangePermille>=25));
        if(improved)gains.push({role,frame:r.frame,kind:a.kind,wasHardFailure:!x.pass,visibleDelta:y.visible-x.visible,
          visiblePermilleDelta:y.visiblePermille-x.visiblePermille,closedIssues:r.issues.filter(k=>!s.issues.includes(k))});
      }
    }
    return {losses,gains};
  }
  function plan(raw){
    const {q,policy}=parse(raw), prior=B.check(q.comparison,q.receipt,q.selection,q.card);
    if(prior.state!=='checked')return blocked('diagnosticDoesNotReplay',{cause:prior.reason});
    const old=q.card,c=q.comparison,k=old.selected,oldCase=c.cases[k],view=old.view;
    if(old.state!=='diagnostic-only')return blocked('originalIsNotDiagnostic',{view});
    if(old.proofs[old.baseline].verdict!=='hard-proxy-pass')return blocked('baselineFailedAtLockedView',{view});
    const fixed=oldCase.placement, source=L.plan(oldCase.brief.author.layout), pre=L.plan(fixed.layout);
    need(source.ok&&pre.ok,'original authored geometry did not replay');
    const deck=source.anchors[oldCase.brief.author.anchor], roots={};
    for(const name of Object.keys(source.marks)){
      let r=name;
      while(source.marks[r].on!==undefined)r=source.marks[r].on;
      roots[name]=r;
    }
    const choices={}, summaries=[];
    const inputSha256=fingerprint(q);
    for(const [choice,{moves}] of Object.entries(q.offers)){
      const row={choice,moves};
      const fail=(reason,x={})=>summaries.push({...row,...x,state:'diagnostic-only',reason});
      if(Object.keys(moves).some(name=>!own(roots,name)||roots[name]!==name)){
        fail('notOwnedAuthoredRoot');continue;
      }
      const b=clone(oldCase.brief),props=b.author.layout.props;
      for(const [name,prop] of Object.entries(props)){
        const r=roots[name];
        if(!own(fixed.repair.moves,r)&&!own(moves,r))continue;
        // Bake the old elected correction, then the offered displacement.
        // No other original alternative may be re-selected for convenience.
        const initial=fixed.repair.moves[r]??[0,0], add=moves[r]??[0,0];
        const delta=spin(initial.map((v,i)=>v+add[i]),deck.yawDeg-source.anchors[prop.anchor].yawDeg);
        prop.offset=prop.offset.map((v,i)=>v+delta[i]);
      }
      b.repairs=[];
      const j=J.plan(b);
      if(j.state!=='planned'){
        fail('placementBlocked',{placementReason:j.reason,attempts:j.attempts?.map(x=>({stage:x.stage,reason:x.reason}))??[]});continue;
      }
      const current=J.handoff(j), after=L.plan(current.layout);
      if(!after.ok||!eq(current.frame,fixed.frame)||!eq(Object.keys(after.marks),Object.keys(pre.marks))||
        !eq(current.scope.surveyRows,fixed.scope.surveyRows)){
        fail('assemblyScopeChanged');continue;
      }
      const movedRoles=[], mismatch=Object.entries(pre.marks).find(([name,a])=>{
        const m=after.marks[name], delta=moves[roots[name]], expected=delta===undefined?[0,0,0]:spin(delta,fixed.frame.yawDeg);
        const shape=(v)=>({asset:v.asset,source:v.source,model:v.model??null,label:v.label??null,on:v.on??null,
          scale:v.scale,yaw:v.headingDeg,min:v.box.min,max:v.box.max,anchor:v.anchor});
        if(!eq(shape(a),shape(m))||norm(sub(sub(m.pos,a.pos),expected))>E)return true;
        if(delta!==undefined)movedRoles.push({role:name,root:roots[name],worldDelta:expected});
        return false;
      });
      if(mismatch){fail('assemblyMismatch',{role:mismatch[0]});continue;}
      const next={...c,cases:{...c.cases,[k]:{...oldCase,brief:b,placement:current}}}, sp=S.plan(next);
      if(sp.state==='blocked'){fail('comparisonBlocked',{cause:sp.reason});continue;}
      const sth=S.handoff(sp);
      const oldRoute=old.spatial.selectedRoute,newRoute=sth.variants[k].route;
      const preserved=oldRoute.sha256===newRoute.sha256;
      if(policy.route.kind==='exact'&&!preserved||policy.route.kind==='same-openings'&&
        (!eq([...oldRoute.open].sort(),[...newRoute.open].sort())||newRoute.lengthM>oldRoute.lengthM+policy.route.maxExtraM+E)){
        fail('modeledRouteNotPreserved',{oldRoute,newRoute});continue;
      }
      if(old.spatial.selectedPrefab==='ready'&&sth.variants[k].prefab!=='ready'){fail('prefabGateRegressed');continue;}
      const selection={...q.selection,view}, bp=B.plan(next,sth,selection);
      if(bp.state==='blocked'){fail('pairedWitnessBlocked',{cause:bp.reason});continue;}
      const card=B.card(bp);
      need(eq(card.rig.clock,old.rig.clock)&&eq(card.rig.local,old.rig.local)&&eq(card.rig.world,old.rig.world)&&
        card.stageSha256===old.stageSha256&&eq(card.proofs[old.baseline],old.proofs[old.baseline]),'baseline, stage, clock or camera changed');
      const {losses,gains}=qualities(old,card,policy);
      const witness={old:old.sha256,next:card.sha256,newVerdict:card.state,reason:card.reason,losses,gains};
      if(losses.length){fail('targetOrControlRegressed',{witness});continue;}
      if(card.state!=='ready-for-proxy-review'){fail('pairedWitnessStillDiagnostic',{witness});continue;}
      if(!gains.length){fail('noMeasuredRecovery',{witness});continue;}
      const payload={format,evidence,inputSha256,choice,view,selected:k,moves,movedRoles,
        frozenStageSha256:old.stageSha256,baselineAttemptSha256:old.proofs[old.baseline].attemptSha256,
        oldPlacementSha256:fixed.sha256,newPlacementSha256:current.sha256,oldRepair:fixed.repair.id,
        route:{preserved,old:oldRoute,next:newRoute},witness,screenSha256:sth.sha256,
        firstTakeAttemptSha256:card.proofs[k].attemptSha256,policy};
      const handoff={...payload,sha256:fingerprint(payload)};
      choices[choice]={handoff,comparison:next,screenReceipt:sth,selection,brief:card,firstTake:S.firstTake(sp,k,view)};
      summaries.push({...row,state:'eligible-for-offline-review',sha256:handoff.sha256,
        moved:movedRoles.map(x=>x.role),routePreserved:preserved,gains});
    }
    const p={...evidence,state:Object.keys(choices).length?'choices-ready':'no-eligible-choice',view,inputSha256,
      originalDiagnostic:old.sha256,choices:summaries,selected:null};
    H.set(p,choices);
    return p;
  }
  function lookup(p,choice){
    const c=H.get(p);
    need(!!c,'use the original setRetake.plan in this invocation');
    need(id(choice)&&own(c,choice),'explicitly choose an eligible offered repair');
    return c[choice];
  }
  const handoff=(p,k)=>clone(lookup(p,k).handoff);
  const firstTake=(p,k)=>clone(lookup(p,k).firstTake);
  const bundle=(p,k)=>clone(lookup(p,k));
  function check(input,raw){
    const h=copy(raw,need);
    need(obj(h)&&h.format===format&&id(h.choice)&&hash(h.sha256),'exact retake receipt required');
    const {sha256,...payload}=h;
    if(fingerprint(payload)!==sha256)return blocked('receiptChanged');
    const p=plan(input);
    if(!H.has(p))return p;
    const c=H.get(p);
    if(!own(c,h.choice)||c[h.choice].handoff.sha256!==sha256)return blocked('repairDoesNotReplay');
    return {...evidence,state:'checked',choice:h.choice,view:h.view,sha256};
  }
  return {globals:{setRetake:{plan,handoff,firstTake,check}},bundle};
}
