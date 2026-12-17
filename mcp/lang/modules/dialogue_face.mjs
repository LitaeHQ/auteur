// Sample-clock-authored facial performance on an already reviewed body ensemble.
import {isProxy} from 'node:util/types';
import {performanceDigest} from './performance_bridge.mjs';
const tags=['dialogue animation','sample-clock face','sub-frame closure','listening reaction','blendshapes','offline rehearsal'];
const example='const p=dialogueFace.plan(mouthScorePlan,stagedEnsemble,{sampleRange:[0,12000],roles:authoredFaceRoles,extraFitKeys:4}); ';
export const api=[
  {name:'dialogueFace.plan',tags,sig:'dialogueFace.plan(originalMouthScore,originalStagedEnsemble,{sampleRange,audioAtSceneFirst=0,roles,extraFitKeys=4})',
    required:['state','reason','executed'],returns:'{state,reason,clock,actors,evidenceSha256,sha256,executed:false}',
    summary:'Offline. Fit authored speech sample cues and listener expressions to modeled FaceRig landmarks, independently audit exported linear control curves against full cubic mouth intervals and exact body/editorial timing. See docs/dialogue-face.md.',
    example:example+'return p;'},
  {name:'dialogueFace.sample',tags,sig:'dialogueFace.sample(originalDialogueFace,{actor,sample})',
    required:['state','executed'],returns:'{state,actor,sample,weights,featuresMm,expectedMm,markerMm,active,executed:false}',
    summary:'Offline. Scrub a modeled face at any exact audio-sample boundary, even when no editorial frame shows that closure.',
    example:example+'return dialogueFace.sample(p,{actor:"guide",sample:6000});'},
  {name:'dialogueFace.frame',tags,sig:'dialogueFace.frame(originalDialogueFace,{actor,frame})',
    required:['state','executed'],returns:'{state,actor,frame,audio,sourceBodyPoseSha256,head,weights,worldMarkers,executed:false}',
    summary:'Offline. Read the exact rational audio coordinate on an authored editorial frame and the corresponding world face-marker overlay on the frozen accepted body. No camera or engine side effects.',
    example:example+'return dialogueFace.frame(p,{actor:"guide",frame:p.clock.firstEditorialFrame});'},
  {name:'dialogueFace.handoff',tags,sig:'dialogueFace.handoff(originalDialogueFace,{actor,fromIndex=0,limit=6})',
    required:['state','executed'],returns:'{state,actor,clock,rig,keys,nextIndex,mouthCurveSha256,evidenceSha256,executed:false}',
    summary:'Offline. Return only fully verified local blendshape key pages and the sample-to-editorial clock binding. Preserve linear interpolation; no transcription, recording, real facial binding or render approval.',
    example:example+'if(p.state!=="authored")return p; return dialogueFace.handoff(p,{actor:"guide",limit:6});'}
];
const edge=1e-8,proofE=2e-6,I=[0,0,0];
const id=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,30}$/i.test(x)&&!(x in Object.prototype)&&x!=='then';
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x),within=(a,l,h)=>Number.isFinite(a)&&a>=l&&a<=h;
const ids=x=>Object.keys(x).sort(),uniq=x=>[...new Set(x)],round=x=>Math.round(x*1e8)/1e8||0;
const dot=(a,b)=>a.reduce((z,x,i)=>z+x*b[i],0),sub=(a,b)=>a.map((v,i)=>v-b[i]),add=(a,b)=>a.map((v,i)=>v+b[i]),mul=(a,n)=>a.map(v=>v*n);
const norm=x=>Math.hypot(...x),unit=x=>mul(x,1/norm(x)),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const scope=()=>({source:'supplied-offline-dialogue-face',executed:false,visualConfirmed:null,runtimeSpeech:null,runtimeBinding:null,liveEvidence:null});
const conj=q=>[-q[0],-q[1],-q[2],q[3]];
function qm(a,b) {
  const x=a.slice(0,3),y=b.slice(0,3),w=a[3],v=b[3],c=cross(x,y);
  return [...c.map((d,i)=>d+y[i]*w+x[i]*v),w*v-dot(x,y)];
}
const turn=(q,v)=>qm(qm(unit(q),[...v,0]),conj(unit(q))).slice(0,3);
const ease=u=>u*u*(3-2*u);
function fitWeights(keys,t){
  const n=keys.findIndex(x=>x.atS>=t-edge);
  if(n<0)return keys.at(-1).weights;
  const b=keys[n];
  if(n===0||Math.abs(b.atS-t)<=edge)return b.weights;
  const a=keys[n-1],u=(t-a.atS)/(b.atS-a.atS);
  return Object.fromEntries(ids(a.weights).map(k=>[k,a.weights[k]+(b.weights[k]-a.weights[k])*u]));
}
function featureFromMarkers(f,M){return dot(sub(M[f.a],M[f.b]),unit(f.axis));}
function independent(r,w){
  const markers=Object.fromEntries(ids(r.markers).map(k=>[k,
    ids(r.controls).reduce((p,l)=>add(p,mul(r.controls[l].deltas[k]??I,w[l])),r.markers[k])]));
  return {markers,features:Object.fromEntries(ids(r.features).map(k=>[k,featureFromMarkers(r.features[k],markers)]))};
}
function authoredGoal(m,q,shape){return q.baseMm+dot(q.gainMm,shape);}
function mouthAt(curve,sample){
  const p=curve.segments.find(x=>sample<x.toFrame)??curve.segments.at(-1);
  const x=Math.max(0,Math.min(1,(sample-p.fromFrame)/(p.toFrame-p.fromFrame))),a=ease(x);
  return {pose:p.fromPose.map((v,i)=>v+(p.toPose[i]-v)*a),phase:p.phase,cue:p.cue??null};
}
// Exact stationary points of one linear exported feature minus one
// scalar cubic smoothstep feature, on an arbitrary subinterval.
export function maxMouthDeviation(u0,u1,v0,v1,expectedFrom,expectedTo) {
  const slopes=(v1-v0)/(u1-u0),delta=expectedTo-expectedFrom;
  const w=[u0,u1];
  if(Math.abs(delta)>1e-12){
    const d=1-2*slopes/(3*delta);
    if(d>=0)for(const u of [(1-Math.sqrt(d))*.5,(1+Math.sqrt(d))*.5])if(u>u0&&u<u1)w.push(u);
  }
  let out=null;
  for(const u of w){
    const actual=v0+slopes*(u-u0),expected=expectedFrom+delta*ease(u),errorMm=Math.abs(actual-expected);
    if(!out||errorMm>out.errorMm)out={u,actualMm:actual,expectedMm:expected,errorMm};
  }
  return out;
}
export function install({globals,GtaError}){
  const plans=new WeakMap();
  const fail=why=>{throw new GtaError('dialogueFace: '+why);};
  const need=(x,why)=>{if(!x)fail(why);};
  function clone(v,b={left:30000},d=0){
    need(--b.left>=0&&d<=12,'input too large');
    if(v===null||typeof v==='boolean')return v;
    if(typeof v==='number'){need(Number.isFinite(v),'nonfinite authored number');return v;}
    if(typeof v==='string'&&v.length<=2048)return v;
    need(typeof v==='object'&&!isProxy(v),'input must be inert data');
    need(!Object.getOwnPropertySymbols(v).length,'symbol fields not allowed');
    const desc=Object.getOwnPropertyDescriptors(v);
    if(Array.isArray(v)){
      need(v.length<=256&&Object.keys(desc).length===v.length+1,'expected dense bounded array');
      return Array.from({length:v.length},(_,i)=>{need(desc[i]&&'value' in desc[i],'invalid array cell');return clone(desc[i].value,b,d+1);});
    }
    const p=Object.getPrototypeOf(v);
    need(p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null,'expected plain input');
    const out=Object.create(null);
    for(const [k,q] of Object.entries(desc)){need(id(k)&&'value' in q,'invalid field '+k);out[k]=clone(q.value,b,d+1);}
    return out;
  }
  function fields(x,keys,label){need(obj(x)&&Object.keys(x).every(k=>keys.includes(k)),'unexpected '+label+' fields');}
  function int(x,lo,hi,label){need(Number.isInteger(x)&&within(x,lo,hi),'invalid '+label);return x;}
  function num(x,lo,hi,label){need(within(x,lo,hi),'invalid '+label);return x;}
  function tpl(v,N,lo,hi,label){need(Array.isArray(v)&&v.length===N&&v.every(q=>within(q,lo,hi)),'invalid '+label);return v;}
  function band(v,label){
    const x=tpl(v,2,-200,200,label);need(x[0]<=x[1],'invalid '+label+' order');return x;
  }
  function parse(mouth,body,raw){
    const q=clone(raw),C=globals.mouthScore,H=globals.ensembleCue.handoff(body);
    fields(q,['sampleRange','audioAtSceneFirst','roles','extraFitKeys'],'face brief');
    const roles=q.roles;need(obj(roles)&&within(ids(roles).length,1,3),'choose one to three staged face roles');
    const names=ids(roles),available=H.clipMap.map(x=>x.id);
    need(names.every(k=>available.includes(k)),'face roles must use staged body actor IDs');
    const roleNames=names.filter(k=>obj(roles[k])&&id(roles[k].mouthRole));need(roleNames.length>=1,'supply an original authored mouth curve for at least one actor');
    const curves=Object.fromEntries(roleNames.map(k=>[k,C.curve(mouth,roles[k].mouthRole)]));
    const rate=curves[roleNames[0]].sampleRate,count=curves[roleNames[0]].frames;
    need(roleNames.every(k=>curves[k].sampleRate===rate&&curves[k].frames===count),'mouth curves must share one sample clock');
    const sel=q.sampleRange??[0,count];
    need(Array.isArray(sel)&&sel.length===2,'sampleRange is an exact audio sample boundary pair');
    const from=int(sel[0],0,count-1,'range start sample'),to=int(sel[1],from+1,count,'range end sample'),
      duration=num((to-from)/rate,.12,15,'modeled face duration');
    const [numF,den]=H.clock.fps.split('/').map(Number),origin=int(q.audioAtSceneFirst??0,-count,count,'audio sample at first editorial frame');
    const frac=n=>origin*numF+(n-H.clock.firstFrame)*rate*den;
    const frames=Array.from({length:H.clock.frames},(_,i)=>H.clock.firstFrame+i).filter(n=>frac(n)>=from*numF&&frac(n)<to*numF);
    const source={sampleRate:rate,fromSample:from,toSample:to,audioAtSceneFirst:origin,fps:H.clock.fps,firstEditorialFrame:H.clock.firstFrame,
      editorialEndFrame:H.clock.endFrame,audioNumeratorPerFrame:rate*den,audioDenominator:numF};
    need(frames.length>0&&frac(H.clock.firstFrame)<=from*numF&&frac(H.clock.endFrame)>=to*numF,'audio range falls outside the accepted shared body clock');
    const actors={};
    for(const k of names){
      const o=roles[k];fields(o,['headJoint','mouthRole','rig','mapping','closure','protected'],'face role');
      need(id(o.headJoint),'face role needs an existing witnessed head joint');
      const r=o.rig;fields(r,['markers','features','controls','mixBudget','neutralEnds'],'facial rig');
      need(obj(r.markers)&&obj(r.features)&&obj(r.controls),'rig needs authored markers, controls and feature definitions');
      const s=H.clipMap.find(x=>x.id===k),presence=frac(s.sharedSpan[0])<=from*numF&&frac(s.sharedSpan[1])>=to*numF;
      const curve=curves[k]??null;
      need(o.mouthRole===undefined||Boolean(curve),'invalid authored mouth role');
      const mapList=o.mapping??[];
      need(Array.isArray(mapList)&&within(mapList.length,curve?1:0,curve?4:0),'mouth role needs 1–4 mapped landmarks (none for listener-only)');
      const maps=mapList.map(x=>{
        fields(x,['feature','baseMm','gainMm','toleranceMm','fitToleranceMm'],'mouth feature map');
        need(id(x.feature)&&Object.hasOwn(r.features,x.feature),'mouth map names unknown facial feature');
        const toleranceMm=num(x.toleranceMm??.4,.02,8,'allowed continuous tracking error');
        return {feature:x.feature,baseMm:num(x.baseMm??0,-80,80,'mapped feature base'),
          gainMm:tpl(x.gainMm,4,-35,35,'opening, spread, purse, bite gain'),toleranceMm,
          fitToleranceMm:num(x.fitToleranceMm??Math.min(.06,toleranceMm*.18),.001,toleranceMm*.8,'fit margin')};
      });
      need(uniq(maps.map(x=>x.feature)).length===maps.length,'duplicate mouth feature maps');
      const protect=o.protected??[];
      need(Array.isArray(protect)&&within(protect.length,curve?0:1,8),'listener-only faces need at least one authored feature protection');
      const guards=protect.map((g,i)=>{
        fields(g,['id','fromSample','toSample','bands'],'protected face beat');
        need(id(g.id)&&!protect.slice(0,i).some(x=>x.id.toLowerCase()===g.id.toLowerCase())&&obj(g.bands)&&within(ids(g.bands).length,1,8),'invalid protected face beat');
        const a=int(g.fromSample,from,to,'protected first sample'),b=int(g.toSample,a,to,'protected last sample');
        return {id:g.id,from:a,to:b,bands:Object.fromEntries(ids(g.bands).map(l=>{
          need(Object.hasOwn(r.features,l),'unknown protected feature');return [l,band(g.bands[l],'protected band')];
        }))};
      });
      const clips=curve?.segments.filter(x=>x.toFrame>from&&x.fromFrame<to)??[];
      const hard=clips.filter(x=>x.phase==='cue');
      need(!curve||hard.length>0,'selected speaker range must contain an authored mouth cue');
      const closed=hard.filter(x=>x.shape==='closed');
      const close=o.closure;
      if(closed.length){
        fields(close,['feature','bandMm'],'phoneme closure');
        need(Object.hasOwn(r.features,close.feature),'closed cue needs independently named physical landmark band');
        band(close.bandMm,'closure band');
      }else need(close===undefined,'closure band declared without matching authored closed cue');
      actors[k]={head:o.headJoint,rig:r,curve,clips,hard,closed,close,maps,guards,presence,span:s.sharedSpan,bodyPackage:s.packageSha256};
    }
    return {q,clock:source,rate,from,to,duration,frames,frac,numF,den,names,actors,extra:int(q.extraFitKeys??4,0,7,'extra adaptive face keys')};
  }
  const time=(m,s)=>(s-m.from)/m.rate;
  const atS=(m,t)=>m.from+t*m.rate;
  function fitTarget(m,s,a,tolerance='fitToleranceMm'){
    const shape=mouthAt(a.curve,s).pose;
    return Object.fromEntries(a.maps.map(x=>{
      const v=authoredGoal(m,x,shape),d=x[tolerance];return [x.feature,[v-d,v+d]];
    }));
  }
  function baseTargets(m,a){
    const T=[];
    if(a.curve){
      for(const q of a.hard){
        const f=Math.max(m.from,q.fromFrame),t=Math.min(m.to,q.toFrame);
        T.push({kind:'mouth-hold',cue:q.cue,from:f,to:t,bands:fitTarget(m,(f+t)/2,a)});
      }
      for(const s of [m.from,m.to])if(!T.some(x=>x.from<=s&&s<=x.to))T.push({kind:'audio-boundary',from:s,to:s,bands:fitTarget(m,s,a)});
    }
    for(const x of a.closed)T.push({kind:'closure',cue:x.cue,from:Math.max(m.from,x.fromFrame),to:Math.min(m.to,x.toFrame),bands:{[a.close.feature]:a.close.bandMm}});
    for(const g of a.guards)T.push({kind:'protected',cue:g.id,from:g.from,to:g.to,bands:g.bands});
    return T;
  }
  function examine(m,a,keys,T){
    const failures=[],K=keys.map(k=>({s:atS(m,k.atS),v:independent(a.rig,k.weights).features})),channels={};
    const values=s=>independent(a.rig,fitWeights(keys,time(m,s))).features;
    const protectedBands=[];
    let testedIntervals=0,protectedReads=0,coveredSamples=0;
    for(const x of T.filter(w=>w.kind==='closure'||w.kind==='protected')){
      const set=[x.from,...K.filter(k=>k.s>x.from+edge&&k.s<x.to-edge).map(k=>k.s),x.to];
      for(const [id,b] of Object.entries(x.bands)){
        const rows=uniq(set).map(s=>[s,values(s)[id]]);
        for(const [s,v] of rows){
          protectedReads++;
          if(v<b[0]-proofE||v>b[1]+proofE)failures.push({kind:x.kind,cue:x.cue,feature:id,sample:s,actualMm:v,expectedBandMm:b,errorMm:Math.max(b[0]-v,v-b[1]),ratio:1e10});
        }
        protectedBands.push({kind:x.kind,cue:x.cue,feature:id,fromSample:x.from,throughSample:x.to,
          allowedMm:b,minMm:round(Math.min(...rows.map(y=>y[1]))),maxMm:round(Math.max(...rows.map(y=>y[1])))});
      }
    }
    for(const p of a.clips){
      const span=p.toFrame-p.fromFrame;
      for(let j=0;j<K.length-1;j++){
        const s0=Math.max(p.fromFrame,K[j].s,m.from),s1=Math.min(p.toFrame,K[j+1].s,m.to);
        if(s1-s0<edge)continue;
        coveredSamples+=s1-s0;
        const u=(s0-p.fromFrame)/span,v=(s1-p.fromFrame)/span,F=values(s0),G=values(s1);
        for(const x of a.maps){
          const y=maxMouthDeviation(u,v,F[x.feature],G[x.feature],authoredGoal(m,x,p.fromPose),authoredGoal(m,x,p.toPose)),
            s=p.fromFrame+y.u*span,g={...y,sample:s,phase:p.phase,cue:p.cue??null,feature:x.feature,toleranceMm:x.toleranceMm,ratio:y.errorMm/x.toleranceMm};
          testedIntervals++;
          if(!channels[x.feature]||channels[x.feature].errorMm<g.errorMm)channels[x.feature]=g;
          if(y.errorMm>x.toleranceMm+proofE)failures.push({kind:'continuous-mouth-tracking',...g});
        }
      }
    }
    if(a.curve&&Math.abs(coveredSamples-(m.to-m.from))>proofE)
      failures.push({kind:'independent-mouth-curve-coverage',sample:m.from,ratio:1e10,coveredSamples});
    failures.sort((a,b)=>b.ratio-a.ratio||a.sample-b.sample);
    const keySha256=performanceDigest(keys.map(x=>({audioSample:atS(m,x.atS),weights:x.weights})));
    return {failures,channels,testedIntervals,protectedReads,protectedBands,keySha256,
      evidenceSha256:performanceDigest({channels,testedIntervals,protectedReads,coveredSamples,protectedBands,keySha256})};
  }
  function fit(m,a){
    const T=baseTargets(m,a),trials=[];
    let last=null;
    for(let i=0;i<=m.extra;i++){
      const knots=[...new Set([m.from,m.to,...T.flatMap(x=>[x.from,x.to])])].sort((a,b)=>a-b);
      if(T.length>12||knots.length>16||knots.some((x,i)=>i>0&&x-knots[i-1]<.002*m.rate-edge))
        return {...last,state:'blocked',reason:'face-constraint-knot-budget',trials};
      const P=globals.faceRig;
      const p=P.plan({...a.rig,durationS:m.duration,targets:T.map((x,j)=>({id:'c'+j,withinS:[time(m,x.from),time(m,x.to)],bands:x.bands}))});
      if(p.state!=='planned'){
        trials.push({state:'blocked',reason:p.reason??'facial-rig-refused',obstruction:p.obstruction??null,search:p.search});
        return {...last,state:'blocked',reason:p.reason??'facial-rig-refused',trials};
      }
      const keys=P.curve(p).keys;
      const checked=examine(m,a,keys,T),worst=checked.failures[0]??null;
      last={keys,checked};
      trials.push({state:worst?'blocked':'verified',keys:keys.length,worst,addedSample:i?T.at(-1).from:null,
        testedIntervals:checked.testedIntervals,protectedReads:checked.protectedReads,evidenceSha256:checked.evidenceSha256});
      if(!worst)return {state:'verified',reason:null,keys,checked,trials};
      if(worst.kind!=='continuous-mouth-tracking')return {state:'blocked',reason:'independent-protected-face-check-refused',keys,checked,trials};
      if(i===m.extra)break;
      const spacing=.002*m.rate;
      const fix=checked.failures.find(x=>knots.every(f=>Math.abs(f-x.sample)>=spacing-edge));
      if(!fix)return {state:'blocked',reason:'continuous-error-at-unrepairable-knot',keys,checked,trials};
      T.push({kind:'adaptive',from:fix.sample,to:fix.sample,bands:fitTarget(m,fix.sample,a)});
    }
    return {...last,state:'blocked',reason:'continuous-mouth-fit-budget-exhausted',trials};
  }
  function plan(mouth,ensemble,raw){
    const E=globals.ensembleCue;
    need(globals.mouthScore?.curve&&globals.faceRig?.plan&&E?.handoff&&E?.frame,'MouthScore, FaceRig and EnsembleCue are required');
    const m=parse(mouth,ensemble,raw),body={},fits={},H=E.handoff(ensemble);
    for(const k of m.names)body[k]={};
    for(const f of m.frames){
      const s=E.frame(ensemble,{frame:f});
      need(s.clock.frame===f&&s.ensembleSha256===H.ensembleSha256,'frozen ensemble frame identity disagreement');
      for(const k of m.names){
        const a=m.actors[k],w=s.actors[k];
        if(w.phase!=='active')continue;
        need(Object.hasOwn(w.joints,a.head),'face head joint must be an explicit EnsembleCue witness');
        body[k][f]={head:w.joints[a.head],poseSha256:w.poseSha256,sourceFrame:w.sourceFrame,stageSha256:s.frameSha256,
          evidence:w.replayPoseSha256,packageSha256:w.packageSha256};
      }
    }
    const roles=[];
    for(const k of m.names){
      const a=m.actors[k],p=a.presence&&Object.keys(body[k]).length===m.frames.length?fit(m,a):
        {state:'blocked',reason:'face-interval-outside-accepted-body-presence',trials:[]};
      roles.push({actor:k,state:p.state,reason:p.reason,trials:p.trials,mouthCurveSha256:a.curve?performanceDigest(a.curve):null,
        bodyPackageSha256:a.bodyPackage,editorialFrames:Object.keys(body[k]).length,protectedBands:p.checked?.protectedBands??null,
        curveKeysSha256:p.checked?.keySha256??null,closures:a.closed.map(x=>({cue:x.cue,
          fromSample:Math.max(m.from,x.fromFrame),throughSample:Math.min(m.to,x.toFrame),feature:a.close.feature,bandMm:a.close.bandMm})),
        continuousMaxErrorsMm:p.checked?Object.fromEntries(ids(p.checked.channels).map(k=>[k,round(p.checked.channels[k].errorMm)])):null});
      fits[k]=p;
    }
    const bad=roles.find(r=>r.state!=='verified');
    const receipt={format:'auteur.dialogue-face/1',state:bad?'blocked':'authored',reason:bad?.reason??null,clock:m.clock,actors:roles,
      ensembleSha256:H.ensembleSha256,bodyFrameEvidenceSha256:H.frameEvidenceSha256,
      evidenceSha256:performanceDigest({roles,body}),authoredSha256:performanceDigest(m.q),...scope()};
    receipt.sha256=performanceDigest(receipt);
    const out=structuredClone(receipt);plans.set(out,{m,receipt,fits,body});return out;
  }
  function original(p){
    const z=plans.get(p);need(z,'use original DialogueFace plan in one invocation');return z;
  }
  function actor(z,k){
    need(z.m.names.includes(k),'unknown face actor');
    const a=z.m.actors[k],p=z.fits[k];
    need(p.keys,'no authored face curve for this actor');
    return [a,p];
  }
  function sampleData(z,k,s){
    const [a,p]=actor(z,k),weights=fitWeights(p.keys,time(z.m,s)),v=independent(a.rig,weights),mouth=a.curve?mouthAt(a.curve,s):null;
    return {state:p.state==='verified'?'modeled':'failed-fit',actor:k,sample:s,sampleRate:z.m.rate,
      weights:Object.fromEntries(ids(weights).map(x=>[x,round(weights[x])])),featuresMm:Object.fromEntries(ids(v.features).map(x=>[x,round(v.features[x])])),
      markersMm:Object.fromEntries(ids(v.markers).map(x=>[x,v.markers[x].map(round)])),mouthPhase:mouth?.phase??null,mouthCue:mouth?.cue??null,
      expectedMm:mouth?Object.fromEntries(a.maps.map(x=>[x.feature,round(authoredGoal(z.m,x,mouth.pose))])):{},
      active:a.guards.filter(x=>s>=x.from&&s<=x.to).map(x=>x.id),dialogueSha256:z.receipt.sha256,...scope()};
  }
  function sample(p,raw){
    const z=original(p),o=clone(raw);fields(o,['actor','sample'],'sample options');
    const s=int(o.sample,z.m.from,z.m.to,'audio sample');
    return sampleData(z,o.actor,s);
  }
  function frame(p,raw){
    const z=original(p),o=clone(raw);fields(o,['actor','frame'],'editorial frame options');
    need(z.m.names.includes(o.actor)&&z.m.frames.includes(o.frame),'frame outside the authored body/audio alignment');
    const body=z.body[o.actor][o.frame];
    need(body,'no accepted body sample at that frame');
    const n=z.m.frac(o.frame),den=z.m.numF,s=n/den,v=sampleData(z,o.actor,s);
    const world=Object.fromEntries(ids(v.markersMm).map(k=>[k,add(body.head.position,turn(body.head.quatXYZW,mul(v.markersMm[k],.001))).map(round)]));
    return {...v,frame:o.frame,audio:{sampleNumerator:n,sampleDenominator:den,integral:n%den===0},sourceBodyPoseSha256:body.poseSha256,
      sourceBodyFrame:body.sourceFrame,stageFrameSha256:body.stageSha256,head:body.head,worldMarkers:world};
  }
  function handoff(p,raw){
    const z=original(p),o=clone(raw);fields(o,['actor','fromIndex','limit'],'handoff options');
    need(z.receipt.state==='authored','complete every actor facial check before handoff');
    const [a,p0]=actor(z,o.actor),from=int(o.fromIndex??0,0,p0.keys.length-1,'first key'),
      count=int(o.limit??6,1,12,'key page size'),keys=p0.keys.slice(from,from+count).map(w=>({audioSample:atS(z.m,w.atS),weights:w.weights}));
    const proof=z.receipt.actors.find(x=>x.actor===o.actor);
    const r={format:'auteur.dialogue-face-handoff/1',state:'authored',actor:o.actor,clock:z.receipt.clock,interpolation:'linear',
      rig:a.rig,keys,nextIndex:from+keys.length<p0.keys.length?from+keys.length:null,mouthCurveSha256:a.curve?performanceDigest(a.curve):null,
      curveKeysSha256:p0.checked.keySha256,closures:proof.closures,protectedBands:proof.protectedBands,
      continuousMaxErrorsMm:proof.continuousMaxErrorsMm,
      dialogueSha256:z.receipt.sha256,ensembleSha256:z.receipt.ensembleSha256,evidenceSha256:z.receipt.evidenceSha256,...scope()};
    r.sha256=performanceDigest(r);return structuredClone(r);
  }
  return {globals:{dialogueFace:{plan,sample,frame,handoff}}};
}
