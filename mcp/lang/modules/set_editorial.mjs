// Same-shot adapter from checked SetRetake to native Camera Editorial.
// Two witnessed held samples only, no renderer, footage, or edit authority.
import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';
import {axesFromRotation} from './spatial.mjs';
import {install as makeRetake} from './set_retake.mjs';
import {install as makeScreen} from './set_screen.mjs';
import {install as makeEditorial} from './camera_editorial.mjs';
import {install as makeCoverage} from './coverage.mjs';
import {install as makeReframe} from './reframe_track.mjs';
import {install as makePlayblast} from './playblast.mjs';
import {install as makeEditTime} from './edit_time.mjs';

const format='auteur.set-editorial/1';
const tags=['set retake editorial','same-shot coordinate handoff','source clock','proxy framing','offline'];
const demo='const p=setEditorial.plan({retake,receipt,request});';
export const api=[
  {name:'setEditorial.plan',sig:'setEditorial.plan({retake,receipt,request})',tags,
    returns:'{state,reason?,sourceClock?,nativeClock?,formats?,sha256?,visualConfirmed:null,runtime:"blocked"}',
    summary:'Offline. Replay one explicitly selected SetRetake, rebase the fixed shot and all geometry into a declared editorial datum, and verify an exact two-frame native Camera Editorial handoff. Conflicting output crops never become a like-for-like comparison.',
    example:demo+'return p;'},
  {name:'setEditorial.native',sig:'setEditorial.native(original,side,format="master")',tags,
    returns:'{spec,handoff,frames,scope}',
    summary:'Offline. Retrieve one available native Camera Editorial input, matching handoff, and evidence-bound frame map for the reference or repaired variant. Does not provide footage, runtime camera authority or new comparative approval.',
    example:demo+'return setEditorial.native(p,"repaired");'},
  {name:'setEditorial.handoff',sig:'setEditorial.handoff(original)',tags,
    returns:'auteur.set-editorial/1 coordinate and timing receipt',
    summary:'Offline. Return exact provenance, transforms, mapped clocks, native artifact IDs and delivery-aspect diagnostics. The existing native editorial turnover retains missing-media placeholders.',
    example:demo+'return setEditorial.handoff(p);'},
  {name:'setEditorial.check',sig:'setEditorial.check(input,receipt)',tags,
    returns:'{state:"checked"|"blocked",reason?,sha256?,visualConfirmed:null}',
    summary:'Offline. Independently rerun original Retake and native Camera Editorial, verifying that no source epoch, pose, crop, role or approval status was replaced.',
    example:'const p=setEditorial.plan(input);return setEditorial.check(input,setEditorial.handoff(p));'},
];
const evidence={source:'authored-proxy-pixels',runtime:'blocked',executed:false,visualConfirmed:null,worldClearance:null,humanReview:null,media:null};
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const own=(x,k)=>Object.hasOwn(x,k);
const finite=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b;
const int=(x,a,b)=>Number.isInteger(x)&&finite(x,a,b);
const id=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,24}$/i.test(x)&&!(x in Object.prototype)&&x!=='prototype'&&x!=='then';
const hash=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
const vec=(x,k,a,b)=>Array.isArray(x)&&x.length===k&&x.every(y=>finite(y,a,b));
const stable=x=>Array.isArray(x)?x.map(stable):obj(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
const fingerprint=x=>createHash('sha256').update(JSON.stringify(stable(x))).digest('hex');
const eq=(a,b)=>fingerprint(a)===fingerprint(b);
const clone=x=>JSON.parse(JSON.stringify(x));
const block=(reason,extra={})=>({...evidence,state:'blocked',reason,...extra});
const E=1e-8,rad=Math.PI/180,norm=d=>(d%360+360)%360;
const spin=([x,y,z],d)=>[x*Math.cos(d*rad)-y*Math.sin(d*rad),x*Math.sin(d*rad)+y*Math.cos(d*rad),z];
const sum=(a,b)=>a.map((v,k)=>v+b[k]), sub=(a,b)=>a.map((v,k)=>v-b[k]);
const distance=(a,b)=>Math.hypot(...sub(a,b));
const unit=v=>v.map(x=>x/Math.hypot(...v));
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const gcd=(a,b)=>b?gcd(b,a%b):Math.abs(a);
const rational=(n,d)=>{const a=gcd(n,d);return {num:n/a,den:d/a};};
function copy(raw,need){
  let nodes=160000,chars=780000;
  function one(x,depth){
    need(--nodes>=0&&depth<=31,'bounded acyclic input required');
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
  const RT=makeRetake({GtaError}),T=RT.globals.setRetake,S=makeScreen({GtaError}).globals.setScreen;
  const g={},s={images:[]};
  for(const f of [makeCoverage,makeReframe,makePlayblast,makeEditTime])
    Object.assign(g,f({GtaError,globals:g,s}).globals);
  const C=makeEditorial({GtaError,globals:g,s}).globals.cameraEditorial,H=new WeakMap();
  const need=(x,msg)=>{if(!x)throw new GtaError('setEditorial: '+msg);};
  const fields=(o,ks,label)=>need(obj(o)&&Object.keys(o).every(k=>ks.includes(k)),'unexpected '+label+' fields');
  function parse(raw){
    const q=copy(raw,need),p=q?.request;
    fields(q,['retake','receipt','request'],'source');
    fields(p,['name','expect','datum','retimeFps','formats','cues'],'request');
    need(typeof p.name==='string'&&/^[A-Za-z0-9][A-Za-z0-9 .()_-]{0,55}$/.test(p.name),'short authored editorial name required');
    fields(p.expect,['stageSha256','attemptSha256','epoch'],'exact expected binding');
    need(hash(p.expect.stageSha256)&&hash(p.expect.attemptSha256)&&obj(p.expect.epoch),'pin exact stage, attempt and edit epoch');
    fields(p.datum,['pos','yawDeg'],'editorial datum');
    need(vec(p.datum.pos,3,-99999,99999)&&finite(p.datum.yawDeg,-360,360),'editorial datum is explicit world XYZ plus heading');
    need(p.retimeFps===undefined||int(p.retimeFps,12,60),'retime uses one explicit integer editor rate');
    const formats=p.formats??{};
    need(obj(formats)&&Object.keys(formats).length<=2&&new Set(Object.keys(formats).map(x=>x.toLowerCase())).size===Object.keys(formats).length,
      'up to two extra delivery formats');
    for(const [k,f] of Object.entries(formats)){
      fields(f,['raster','safe','minVisible','minProjectedPx'],k+' format');
      need(id(k)&&k.toLowerCase()!=='master'&&vec(f.raster,2,64,240)&&f.raster.every(Number.isInteger)&&
        int(f.raster[0],96,240)&&int(f.raster[1],64,180)&&f.raster[0]*f.raster[1]<=32400&&
        finite(f.raster[0]/f.raster[1],.4,4)&&(!own(f,'safe')||vec(f.safe,4,0,1)&&f.safe[0]<f.safe[2]&&f.safe[1]<f.safe[3])&&
        (!own(f,'minVisible')||finite(f.minVisible,.05,1))&&(!own(f,'minProjectedPx')||int(f.minProjectedPx,1,8000)),
        'invalid extra delivery format '+k);
    }
    const cues=p.cues??[];
    need(Array.isArray(cues)&&cues.length<=8,'bounded source cues required');
    for(const c of cues){
      fields(c,['id','sourceFrame'],'cue');
      need(id(c.id)&&int(c.sourceFrame,0,100000),'exact source frame and cue ID required');
    }
    need(new Set(cues.map(v=>v.id.toLowerCase())).size===cues.length,'distinct source cue IDs required');
    return {q,p,formats,cues};
  }
  function compile(raw){
    const {q,p,formats,cues}=parse(raw);
    if(!obj(q.receipt)||!id(q.receipt.choice))return {result:block('expectedRetakeChoice')};
    const plan=T.plan(q.retake);
    if(plan.state!=='choices-ready'||!plan.choices.some(x=>x.choice===q.receipt.choice&&x.state==='eligible-for-offline-review'))
      return {result:block('retakeChoiceNotReproduced')};
    const a=RT.bundle(plan,q.receipt.choice),s0=a.brief.rig.clock, h=a.handoff, card=a.brief,
      epoch={source:s0.source,num:s0.num,den:s0.den,firstFrame:s0.firstFrame,exclusiveEnd:s0.exclusiveEnd};
    if(!eq(q.receipt,h))return {result:block('retakeReceiptDoesNotReplay')};
    if(p.expect.stageSha256!==h.frozenStageSha256||p.expect.attemptSha256!==h.firstTakeAttemptSha256||!eq(p.expect.epoch,epoch))
      return {result:block('editorialBindingChanged',{epoch})};
    if(epoch.exclusiveEnd-epoch.firstFrame!==2||cues.some(q=>q.sourceFrame<epoch.firstFrame||q.sourceFrame>=epoch.exclusiveEnd))
      return {result:block('cueOutsideWitnessedHalfOpenEpoch',{epoch})};
    const requested=p.retimeFps??(epoch.den===1?epoch.num:null);
    if(!int(requested,12,60))return {result:block('nativeClockRequiresExplicitRetime',{epoch})};
    const playbackRate=rational(requested*epoch.den,epoch.num);
    if(!finite(playbackRate.num/playbackRate.den,.90,1.10))return {result:block('retimeOutsideSafeAuthoredRatio',{epoch})};
    const rows=[0,1].map(nativeFrame=>({nativeFrame,sourceFrame:epoch.firstFrame+nativeFrame,
      sourceSeconds:rational((epoch.firstFrame+nativeFrame)*epoch.den,epoch.num),nativeSeconds:rational(nativeFrame,requested)}));
    const clock={source:epoch,native:{fps:requested,firstFrame:0,exclusiveEnd:2},
      ratio:playbackRate,mode:playbackRate.num===playbackRate.den?'exact-same-rate':'explicit-frame-preserving-playback',
      exclusiveSourceEndSeconds:rational(epoch.exclusiveEnd*epoch.den,epoch.num),
      exclusiveNativeEndSeconds:rational(2,requested),frames:rows};
    const sc=S.plan(a.comparison);
    need(sc.sha256===a.screenReceipt.sha256,'repaired comparison changed');
    const baseline=S.firstTake(sc,card.baseline,h.view),repaired=a.firstTake;
    if(!eq(baseline.views[h.view],repaired.views[h.view])||!eq(baseline.clock,repaired.clock)||
      !eq(baseline.scene.frames,repaired.scene.frames)||!eq(baseline.scene.frames.map(r=>r.frame),rows.map(r=>r.sourceFrame)))
      return {result:block('sameViewOrSamplesNotReproduced')};
    const original=repaired.views[h.view], baseFrame=card.rig.frame, datum=p.datum;
    if(original.rollDeg!==undefined&&original.rollDeg!==0)return {result:block('authoredRollUnsupportedByNativeCamera')};
    const world=pos=>sum(spin(pos,baseFrame.yawDeg),baseFrame.pos);
    const editorial=pos=>spin(sub(world(pos),datum.pos),-datum.yawDeg);
    const inverse=pos=>sum(spin(pos,datum.yawDeg),datum.pos);
    const transform={stageWorld:{pos:baseFrame.pos,yawDeg:baseFrame.yawDeg},editorialWorld:datum,
      roleAxes:'right-handed XYZ metres; rotations remain around upright local Z',
      mapping:'stage local to world, then inverse editorial datum; positions and heading pushed through same rigid transform'};
    const mapPose=pos=>{
      const t=editorial(pos);
      need(distance(inverse(t),world(pos))<E,'coordinate round trip did not reproduce');
      return t;
    };
    const camera={pos:mapPose(original.pos),target:mapPose(original.target),fov:original.fov};
    const forward=unit(sub(camera.target,camera.pos)),right=unit([forward[1],-forward[0],0]),up=cross(right,forward);
    const view={local:{pos:original.pos,target:original.target,fov:original.fov},
      world:{pos:world(original.pos),target:world(original.target),fov:original.fov},editorial:camera};
    const roles=Object.keys(card.roles);
    const authoredCues=cues.map(x=>({id:x.id,frame:x.sourceFrame-epoch.firstFrame}));
    const full={raster:[...repaired.size],safe:[0,0,1,1],minVisible:.05,minProjectedPx:1};
    const packages={},status={};
    const limited=(r)=>({state:r.state,reason:r.reason??null,first:r.failures?.[0]??null});
    const sameView=(a,b)=>distance(a.pos,b.pos)<E&&Math.abs(a.fov-b.fov)<E&&
      distance(a.opticalCenter,b.opticalCenter)<E&&distance(axesFromRotation(a.rotDeg).forward,axesFromRotation(b.rotDeg).forward)<E&&
      distance(axesFromRotation(a.rotDeg).up,axesFromRotation(b.rotDeg).up)<E;
    function compileSide(side,first,f,opts){
      const boxes=Object.fromEntries(Object.entries(first.scene.boxes).map(([k,b])=>[k,{...b,pos:mapPose(b.pos),
        rotDeg:[0,0,norm(b.rotDeg[2]+baseFrame.yawDeg-datum.yawDeg)]}]));
      const spec={name:p.name+' '+side,fps:requested,frames:2,boxes,cameras:{locked:camera},
        beats:[{id:'set-hold',atFrame:0,roles,cues:authoredCues}],formats:opts,masterMargin:.005};
      if(!Object.values(boxes).every(x=>vec(x.pos,3,-10000,10000))||!vec(camera.pos,3,-10000,10000)||!vec(camera.target,3,-10000,10000))
        return {result:block('editorialDatumOutOfNativeRange')};
      const draft=C.plan(spec);
      if(draft.state!=='planned')return {result:limited(draft)};
      const native=C.handoff(draft), w=C.shot(draft,'set-hold'), frames=rows.map(r=>{
        const m=C.frame(draft,r.nativeFrame,{format:f});
        return {...r,view:m.view,rectUvNano:m.rectUvNano,poses:m.poses};
      });
      const n=native.shots[0], m=native.clock;
      need(native.shots.length===1&&n.camera==='locked'&&n.atFrame===0&&n.endFrame===2&&m.fps===requested&&m.sourceFrameZero===0&&m.frames===2&&
        eq(n.roles,roles)&&eq(n.cues,authoredCues)&&native.turnover.placeholders===true,'native hold did not preserve source role/time metadata');
      for(const row of frames){
        const axes=axesFromRotation(row.view.rotDeg);
        need(distance(row.view.pos,camera.pos)<E&&distance(axes.forward,forward)<E&&distance(axes.up,up)<E,
          'native camera moved or rolled away from the exact authored pinhole');
        for(const [k,b] of Object.entries(boxes))
          need(distance(row.poses[k].pos,b.pos)<E&&eq(row.poses[k].rotDeg,b.rotDeg),'native set geometry moved within a held epoch');
      }
      if(f==='master'){
        const valid=frames.every(x=>eq(x.rectUvNano,[0,0,1000000000,1000000000])&&
          distance(x.view.opticalCenter,[.5,.5])<E&&Math.abs(x.view.fov-original.fov)<E)&&
          roles.every(k=>{
            const rr=card.roles[k].frames.map(x=>side==='baseline'?x.baseline:x.selected),v=w.formats.master.visibility.roles[k];
            return v.minProjectedPx===Math.min(...rr.map(x=>x.projected))&&
              Math.abs(v.minVisible-Math.min(...rr.map(x=>x.visible/x.projected)))<E;
          });
        if(!valid)return {result:block('originalMasterWitnessDidNotReproduce')};
      }
      return {result:{state:'planned',packageKey:native.packageKey},spec,handoff:native,frames};
    }
    for(const [f,d] of [['master',full],...Object.entries(formats)]){
      // Check each extra separately: a rejected portrait does not make
      // the already matched master or another destination invalid.
      const opts=f==='master'?{master:d}:{master:full,[f]:d};
      const x=compileSide('baseline',baseline,f,opts),y=compileSide('repaired',repaired,f,opts);
      const comparable=x.result.state==='planned'&&y.result.state==='planned'&&
        x.frames.every((r,i)=>sameView(r.view,y.frames[i].view)&&eq(r.rectUvNano,y.frames[i].rectUvNano));
      const state=x.result.state!=='planned'||y.result.state!=='planned'?'native-diagnostic':
        comparable?(f==='master'?'original-master-reproduced':'shared-crop-unpaired-evidence'):'different-crops-not-comparable';
      if(f==='master'&&state!=='original-master-reproduced')return {result:block('nativeMasterDidNotReproduce',{baseline:x.result,repaired:y.result})};
      status[f]={state,baseline:x.result,repaired:y.result,
        comparativeParity:f==='master'?'exact-original-retake-only':'not-established-in-extra-format'};
      packages[f]={baseline:x,repaired:y};
    }
    const payload={format,evidence,retakeSha256:h.sha256,stageSha256:h.frozenStageSha256,attemptSha256:h.firstTakeAttemptSha256,
      exactSetBriefSha256:card.sha256,clock,transform,view,roles,formats:status,
      nativeCues:authoredCues,sourceCues:cues,scope:'Two authored held source samples only. Native editorial turnover has no media. Extra crop checks do not inherit comparative approval.'};
    const receipt={...payload,sha256:fingerprint(payload)};
    return {result:{...evidence,state:Object.values(status).every(s=>['original-master-reproduced','shared-crop-unpaired-evidence'].includes(s.state))?
      'ready-for-offline-editorial':'ready-with-delivery-diagnostics',sha256:receipt.sha256,sourceClock:clock.source,nativeClock:clock.native,formats:status},receipt,packages};
  }
  function plan(input){const p=compile(input);if(p.receipt)H.set(p.result,p);return p.result;}
  function lookup(p){const v=H.get(p);need(!!v,'use the original setEditorial.plan');return v;}
  function native(p,side,f='master'){
    const v=lookup(p);
    need(['baseline','repaired'].includes(side)&&id(f)&&own(v.packages,f)&&v.packages[f][side].result.state==='planned','choose an available exact native side and format');
    const {spec,handoff,frames}=v.packages[f][side];
    return clone({spec,handoff,frames,scope:v.receipt.formats[f],receiptSha256:v.receipt.sha256});
  }
  function handoff(p){return clone(lookup(p).receipt);}
  function check(input,raw){
    const h=copy(raw,need);
    need(obj(h)&&h.format===format&&hash(h.sha256),'exact editorial receipt required');
    const {sha256,...payload}=h;
    if(fingerprint(payload)!==sha256)return block('receiptChanged');
    const q=compile(input);
    if(!q.receipt)return q.result;
    if(q.receipt.sha256!==sha256)return block('editorialDoesNotReplay');
    return {...evidence,state:'checked',sha256};
  }
  function bundle(p){
    const v=lookup(p),entries={};
    for(const f of Object.keys(v.packages))for(const side of ['baseline','repaired'])
      if(v.packages[f][side].result.state==='planned'){
        const n=native(p,side,f), prefix=side+'.'+f;
        entries[prefix+'.camera.json']=n.spec;entries[prefix+'.turnover.json']=n.handoff.turnover;
        entries[prefix+'.frame-map.json']={frames:n.frames,scope:n.scope,receiptSha256:n.receiptSha256,packageKey:n.handoff.packageKey};
      }
    entries['handoff.json']=v.receipt;
    return clone(entries);
  }
  return {globals:{setEditorial:{plan,native,handoff,check}},bundle};
}
