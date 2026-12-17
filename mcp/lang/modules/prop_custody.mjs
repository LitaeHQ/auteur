// Sampled modeled custody of an ordinary theatrical prop, from accepted ensemble grips.
import {isProxy} from 'node:util/types';
import {createHash} from 'node:crypto';
import {performanceDigest} from './performance_bridge.mjs';
import {axesFromRotation} from './spatial.mjs';
const tags=['prop custody','exhibit handoff','prop docking','rigid grip basis','ensemble performance','offline rehearsal'];
const example='const p=propCustody.audit(stagedEnsemble,{name:"Gallery plaque",range:[20,28],sockets:plaqueSockets,claims:plaqueClaims,phases:handoffPhases,markers:plaqueMarkers,withdrawals:releaseWitnesses}); ';
export const api=[
  {name:'propCustody.audit',tags,sig:'propCustody.audit(originalStagedEnsemble,{name,range?,sockets,claims,phases,markers,withdrawals?,witnesses?,limits?})',
    required:['state','reason','executed'],returns:'{state,reason,ensembleSha256,phases,switches,withdrawals,firstFailure,evidenceSha256,sha256,executed:false}',
    summary:'Offline. Reconstruct one rigid ordinary prop independently from each authored holder and mount frame. Require measured agreement during authority changes and explicit measured actor withdrawal. See docs/prop-custody.md.',
    example:example+'return p;'},
  {name:'propCustody.frame',tags,sig:'propCustody.frame(originalCustody,frame)',
    required:['state','executed'],returns:'{state,frame,clock,primary,claims,prop,withdrawals,witnesses,breaches,frameSha256,executed:false}',
    summary:'Offline. Inspect the modeled holder claims, chosen rigid pose, exact source actor digests and release/witness measurements, including rejected frames.',
    example:example+'return propCustody.frame(p,p.clock.firstFrame);'},
  {name:'propCustody.review',tags,sig:'propCustody.review(originalCustody,{frames,proxy,reviewFailed=false})',
    required:['state','executed'],returns:'{state,image,sheetSha256,custodySha256,tiles,executed:false}',
    summary:'Offline. Render exact authored prop-pose boxes and optional source hand anchors with existing Playblast. Negative custody is never labeled an accepted picture.',
    example:example+'return propCustody.review(p,{frames:[20,23,26],proxy:comparisonProps,reviewFailed:p.state!=="custody-checked"});'},
  {name:'propCustody.handoff',tags,sig:'propCustody.handoff(originalCustody,{fromFrame?,limit=6})',
    required:['state','executed'],returns:'{state,custodySha256,clock,frames,nextFrame,executed:false}',
    summary:'Offline. Handoff a passing exact-frame rigid prop track, paged with holder and pose receipt identity. Not actual grip, fastening, physics or game state.',
    example:example+'if(p.state!=="custody-checked")return p; return propCustody.handoff(p,{limit:6});'}
];
const R=Math.PI/180,E=1e-8,proofE=2e-6,I=[0,0,0,1];
const id=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,30}$/i.test(x)&&!(x in Object.prototype)&&x!=='then';
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const within=(a,l,h)=>Number.isFinite(a)&&a>=l&&a<=h,uniq=x=>[...new Set(x)],ids=x=>Object.keys(x).sort();
const sub=(a,b)=>a.map((v,i)=>v-b[i]),add=(a,b)=>a.map((v,i)=>v+b[i]),mul=(a,n)=>a.map(v=>v*n);
const dot=(a,b)=>a.reduce((z,x,i)=>z+x*b[i],0),norm=x=>Math.hypot(...x),unit=x=>mul(x,1/norm(x));
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const conj=q=>[-q[0],-q[1],-q[2],q[3]],round=x=>Math.round(x*1e8)/1e8||0,rv=x=>x.map(round);
const digest=b=>createHash('sha256').update(b).digest('hex');
const angle=(a,b)=>4*Math.asin(Math.min(1,Math.min(norm(sub(unit(a),unit(b))),norm(add(unit(a),unit(b))))*.5))/R;
const scope=()=>({source:'supplied-offline-prop-custody',executed:false,visualConfirmed:null,runtimeContact:null,liveEvidence:null,betweenFrames:null,physicalSupport:null});
function qm(a,b) {
  const x=a.slice(0,3),y=b.slice(0,3),w=a[3],v=b[3],c=cross(x,y);
  return [...c.map((d,i)=>d+y[i]*w+x[i]*v),w*v-dot(x,y)];
}
const turn=(q,v)=>qm(qm(unit(q),[...v,0]),conj(unit(q))).slice(0,3);
const point=(p,x)=>add(p.position,turn(p.quatXYZW,x));
const combine=(a,b)=>({position:point(a,b.position),quatXYZW:unit(qm(a.quatXYZW,b.quatXYZW))});
export function propFromGrip(anchor,socket){
  const q=unit(qm(anchor.quatXYZW,conj(unit(socket.quatXYZW))));
  return {position:sub(anchor.position,turn(q,socket.position)),quatXYZW:q};
}
function euler(q,fail){
  const rr=turn(q,[1,0,0]),f=turn(q,[0,1,0]),u=turn(q,[0,0,1]);
  const pitch=Math.asin(Math.max(-1,Math.min(1,f[2]))),pole=Math.hypot(f[0],f[1])<1e-8;
  const a=[pitch/R,pole?0:Math.atan2(-rr[2],u[2])/R,(pole?Math.atan2(rr[1],rr[0]):Math.atan2(-f[0],f[1]))/R];
  const b=axesFromRotation(a);
  if(norm(sub(b.right,rr))>proofE||norm(sub(b.forward,f))>proofE||norm(sub(b.up,u))>proofE)fail('proxy orientation cannot reconstruct recorded pose');
  return a;
}
function sample(keys,f){
  const i=keys.findIndex(x=>x[0]>=f);
  if(keys[i][0]===f)return keys[i][1];
  const [tb,b]=keys[i],[ta,a]=keys[i-1];
  return a.map((v,j)=>v+(b[j]-v)*(f-ta)/(tb-ta));
}
export function install({globals,s,GtaError}){
  const plans=new WeakMap();
  const fail=why=>{throw new GtaError('propCustody: '+why);};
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
  function named(x,lo,hi,label){
    need(obj(x)&&within(ids(x).length,lo,hi)&&uniq(ids(x).map(k=>k.toLowerCase())).length===ids(x).length,'invalid '+label);return ids(x);
  }
  function basis(raw,label,cap){
    fields(raw,['position','quatXYZW'],label);
    const position=tpl(raw.position??[0,0,0],3,-cap,cap,label+' position'),q=tpl(raw.quatXYZW??I,4,-1.01,1.01,label+' XYZW');
    need(Math.abs(norm(q)-1)<=.012,label+' must be a unit rotation');
    return {position,quatXYZW:unit(q)};
  }
  function parse(raw,h){
    const q=clone(raw),c=h.clock,roles=h.clipMap.map(x=>x.id);
    fields(q,['name','range','sockets','claims','phases','markers','withdrawals','witnesses','limits'],'custody spec');
    need(typeof q.name==='string'&&within(q.name.length,1,56)&&q.name.trim()===q.name&&!/[\p{Cc}\p{Cs}]/u.test(q.name),'invalid prop name');
    const range=q.range??[c.firstFrame,c.endFrame];
    need(Array.isArray(range)&&range.length===2,'range must be an exact half-open frame pair');
    const first=int(range[0],c.firstFrame,c.endFrame-2,'first frame'),end=int(range[1],first+2,Math.min(c.endFrame,first+64),'exclusive end frame');
    const socketIDs=named(q.sockets,2,8,'prop sockets'),claimIDs=named(q.claims,2,8,'custody claims'),
      markIDs=named(q.markers,3,8,'independent rigid-marker geometry');
    const sockets=Object.fromEntries(socketIDs.map(k=>[k,basis(q.sockets[k],'prop socket',4)]));
    const markers=Object.fromEntries(markIDs.map(k=>[k,tpl(q.markers[k],3,-6,6,'prop marker')]));
    const [pivot,...others]=markIDs.map(k=>markers[k]);
    need(others.some((a,i)=>others.slice(i+1).some(b=>norm(cross(sub(a,pivot),sub(b,pivot)))>.0004)),
      'supply a noncollinear prop marker triangle');
    const claims=Object.fromEntries(claimIDs.map(k=>{
      const v=q.claims[k];fields(v,['actor','joint','local','mount','socket'],'custody claim');
      need(socketIDs.includes(v.socket),'unknown prop socket');
      if(v.mount!==undefined){
        need(v.actor===undefined&&v.joint===undefined&&v.local===undefined,'mount claim cannot also use a body joint');
        need(obj(v.mount)&&v.mount.position!==undefined,'mount needs its explicit world position');
        return [k,{socket:v.socket,mount:basis(v.mount,'fixed world mount',300),actor:null}];
      }
      need(roles.includes(v.actor)&&id(v.joint),'hand claim needs a staged actor and witnessed joint');
      return [k,{socket:v.socket,mount:null,actor:v.actor,joint:v.joint,local:basis(v.local??{},'local body grip',2)}];
    }));
    need(Array.isArray(q.phases)&&within(q.phases.length,1,12),'supply consecutive exact custody phases');
    let prior=first;
    const phaseIDs=[];
    const phases=q.phases.map(p=>{
      fields(p,['id','fromFrame','endFrame','primary','holders'],'phase');
      need(id(p.id)&&!phaseIDs.includes(p.id.toLowerCase()),'invalid or repeated phase identity');
      phaseIDs.push(p.id.toLowerCase());
      need(p.fromFrame===prior,'custody phases must cover the range with no gaps or overlaps');
      const to=int(p.endFrame,prior+1,end,'phase exclusive end');
      need(Array.isArray(p.holders)&&within(p.holders.length,1,4)&&p.holders.includes(p.primary)&&
        p.holders.every(k=>claimIDs.includes(k))&&uniq(p.holders).length===p.holders.length,
        'each phase needs a primary claim and distinct simultaneous holders');
      need(uniq(p.holders.map(k=>claims[k].socket)).length===p.holders.length,'simultaneous holders must bind distinct prop sockets');
      const points=p.holders.map(k=>sockets[claims[k].socket].position);
      need(points.every((x,i)=>points.slice(i+1).every(y=>norm(sub(x,y))>.001)),
        'simultaneous socket aliases must not mark the same local point');
      const hands=p.holders.filter(k=>claims[k].actor!==null).map(k=>claims[k].actor+':'+claims[k].joint);
      need(uniq(hands).length===hands.length,'the same actor joint cannot provide two independent claims');
      prior=to;
      return {id:p.id,from:p.fromFrame,to,primary:p.primary,holders:p.holders};
    });
    need(prior===end,'custody phases must cover the full range');
    const wd=q.withdrawals??[];
    need(Array.isArray(wd)&&wd.length<=12,'invalid withdrawal list');
    const withdrawals=wd.map((w,i)=>{
      fields(w,['id','claim','fromFrame','endFrame','minM'],'withdrawal');
      need(id(w.id)&&!wd.slice(0,i).some(x=>x.id.toLowerCase()===w.id.toLowerCase())&&claimIDs.includes(w.claim)&&claims[w.claim].actor!==null,
        'withdrawal must name one released actor grip');
      const from=int(w.fromFrame,first,end-1,'withdrawal start'),to=int(w.endFrame,from+1,end,'withdrawal exclusive end');
      need(phases.every(p=>p.to<=from||p.from>=to||!p.holders.includes(w.claim)),'withdrawal cannot overlap an asserted hold');
      return {id:w.id,claim:w.claim,from,to,minM:num(w.minM??.15,.005,3,'minimum measured withdrawal')};
    });
    const wdChecks=[];
    for(const [i,p] of phases.entries())if(i>0)for(const k of phases[i-1].holders)if(claims[k].actor!==null&&!p.holders.includes(k)){
      const until=phases.slice(i+1).find(x=>x.holders.includes(k))?.from??end;
      wdChecks.push({frame:p.from,claim:k,declared:withdrawals.some(x=>x.claim===k&&x.from>=p.from&&x.to<=until)});
    }
    const wi=q.witnesses??[];
    need(Array.isArray(wi)&&wi.length<=8,'invalid authored witness list');
    const witnesses=wi.map((w,i)=>{
      fields(w,['id','marker','keys','maxM'],'separate marker track');
      need(id(w.id)&&!wi.slice(0,i).some(x=>x.id.toLowerCase()===w.id.toLowerCase())&&markIDs.includes(w.marker)&&
        Array.isArray(w.keys)&&within(w.keys.length,2,64),'invalid separately supplied marker trajectory');
      const keys=w.keys.map((x,j)=>{
        need(Array.isArray(x)&&x.length===2,'invalid marker key');const f=int(x[0],first,end-1,'marker key frame');
        need(!j||f>w.keys[j-1][0],'marker track must strictly increase');return [f,tpl(x[1],3,-300,300,'marker world point')];
      });
      return {id:w.id,marker:w.marker,keys,maxM:num(w.maxM??.04,.001,1,'maximum independent marker residual')};
    });
    const v=q.limits??{};fields(v,['positionM','angleDeg','markerM','sharedFrames','speedMps','spinDegps'],'agreement limits');
    const limits={positionM:num(v.positionM??.025,.001,.20,'translation agreement'),angleDeg:num(v.angleDeg??4,.1,30,'orientation agreement'),
      markerM:num(v.markerM??.04,.001,.3,'rigid marker agreement'),sharedFrames:int(v.sharedFrames??2,1,8,'consecutive prior shared frames'),
      speedMps:num(v.speedMps??4,.05,12,'maximum sampled prop speed'),spinDegps:num(v.spinDegps??180,.5,1080,'maximum sampled prop angular speed')};
    const [numF,den]=c.fps.split('/').map(Number);
    return {q,clock:{fps:c.fps,firstFrame:first,endFrame:end,frames:end-first},first,end,rate:numF/den,socketIDs,sockets,claims,
      phases,markers,markIDs,claimIDs,withdrawals,wdChecks,witnesses,limits};
  }
  function actorClaim(m,frame,k){
    const a=m.claims[k];
    if(a.mount)return {anchor:a.mount,actor:null,sourcePoseSha256:null,sourceFrame:null,constraint:'authored-fixed-mount'};
    const w=frame.actors[a.actor];
    if(w.phase!=='active')return {anchor:null,actor:a.actor,sourcePoseSha256:null,sourceFrame:null,constraint:'actor-not-present'};
    need(Object.hasOwn(w.joints,a.joint),'claim joint was not declared as an EnsembleCue witness: '+k);
    return {anchor:combine(w.joints[a.joint],a.local),actor:a.actor,sourcePoseSha256:w.poseSha256,sourceFrame:w.sourceFrame,constraint:'authored-actor-grip'};
  }
  function audit(ensemble,raw){
    const E0=globals.ensembleCue;
    need(E0?.frame&&E0?.handoff,'EnsembleCue is required');
    const h=E0.handoff(ensemble),m=parse(raw,h),frames=[];
    const compact=p=>p&&({position:rv(p.position),quatXYZW:rv(p.quatXYZW)});
    let prev=null;
    const note=(f,x)=>f.breaches.push(x);
    for(let n=m.first;n<m.end;n++){
      const frame=E0.frame(ensemble,{frame:n}),phase=m.phases.find(p=>n>=p.from&&n<p.to);
      need(frame.clock.frame===n&&frame.ensembleSha256===h.ensembleSha256,'ensemble clock or source digest disagreement');
      const wr=m.withdrawals.filter(w=>n>=w.from&&n<w.to);
      const active=uniq([...phase.holders,...wr.map(w=>w.claim)]),A=Object.fromEntries(active.map(k=>[k,actorClaim(m,frame,k)]));
      const poses=Object.fromEntries(phase.holders.map(k=>[k,A[k].anchor?propFromGrip(A[k].anchor,m.sockets[m.claims[k].socket]):null]));
      const q=poses[phase.primary];
      const prop=q&&prev&&dot(prev.quatXYZW,q.quatXYZW)<0?{position:q.position,quatXYZW:mul(q.quatXYZW,-1)}:q;
      const out={frame:n,clock:frame.clock,ensembleFrameSha256:frame.frameSha256,phase:phase.id,primary:phase.primary,
        active:phase.holders,prop:compact(prop),claims:{},withdrawals:[],witnesses:[],motion:null,breaches:[]};
      for(const k of phase.holders){
        const x=A[k],guess=poses[k];
        const hold={actor:x.actor,socket:m.claims[k].socket,anchor:compact(x.anchor),estimate:compact(guess),poseSha256:x.sourcePoseSha256,
          sourceFrame:x.sourceFrame,kind:x.constraint,positionM:null,angleDeg:null,markerM:null,agrees:false};
        if(!guess)note(out,{code:'active-claim-unobserved',claim:k});
        else if(prop){
          const p=norm(sub(prop.position,guess.position)),a=angle(prop.quatXYZW,guess.quatXYZW),
            markers=m.markIDs.map(j=>[j,norm(sub(point(prop,m.markers[j]),point(guess,m.markers[j])))]).sort((a,b)=>b[1]-a[1]),
            [largest,error]=markers[0];
          const agrees=p<=m.limits.positionM+E&&a<=m.limits.angleDeg+E&&error<=m.limits.markerM+E;
          Object.assign(hold,{positionM:round(p),angleDeg:round(a),markerM:round(error),largestMarker:largest,agrees});
          if(!agrees)note(out,{code:'independent-holder-pose-disagrees',claim:k,positionM:hold.positionM,angleDeg:hold.angleDeg,markerM:hold.markerM});
        }
        out.claims[k]=hold;
      }
      if(prop&&prev){
        const speed=norm(sub(prop.position,prev.position))*m.rate,spin=angle(prop.quatXYZW,prev.quatXYZW)*m.rate;
        out.motion={speedMps:round(speed),spinDegps:round(spin)};
        if(speed>m.limits.speedMps+E||spin>m.limits.spinDegps+E)note(out,{code:'sampled-prop-pose-jump',...out.motion});
      }
      prev=prop;
      for(const w of wr){
        const H=A[w.claim],mapped=prop?combine(prop,m.sockets[m.claims[w.claim].socket]):null,
          d=H.anchor&&mapped?norm(sub(H.anchor.position,mapped.position)):null,ok=d!==null&&d+E>=w.minM;
        out.withdrawals.push({id:w.id,claim:w.claim,distanceM:d===null?null:round(d),minimumM:w.minM,passed:ok,poseSha256:H.sourcePoseSha256});
        if(!ok)note(out,{code:d===null?'withdrawal-unobserved':'released-hand-remained-on-socket',claim:w.claim,witness:w.id});
      }
      for(const w of m.witnesses)if(n>=w.keys[0][0]&&n<=w.keys.at(-1)[0]){
        const actual=prop?point(prop,m.markers[w.marker]):null,expected=sample(w.keys,n),e=actual?norm(sub(actual,expected)):null,
          ok=e!==null&&e<=w.maxM+E;
        out.witnesses.push({id:w.id,marker:w.marker,position:actual?.map(round)??null,expected:expected.map(round),errorM:e===null?null:round(e),limitM:w.maxM,passed:ok});
        if(!ok)note(out,{code:e===null?'prop-marker-unobserved':'separate-marker-track-disagrees',marker:w.marker,witness:w.id});
      }
      frames.push(out);
    }
    const switches=[];
    for(const [i,p] of m.phases.entries())if(i>0&&p.primary!==m.phases[i-1].primary){
      const old=m.phases[i-1].primary,witnesses=[];
      for(let f=p.from-1;f>=m.first;f--){
        const q=frames[f-m.first];
        if(!q.claims[old]?.agrees||!q.claims[p.primary]?.agrees)break;
        witnesses.unshift(f);
      }
      const passed=witnesses.length>=m.limits.sharedFrames;
      switches.push({frame:p.from,giving:old,receiving:p.primary,sharedFrames:witnesses,required:m.limits.sharedFrames,passed});
      if(!passed)note(frames[p.from-m.first],{code:'authority-switch-without-shared-witness',giving:old,receiving:p.primary});
    }
    for(const x of m.wdChecks)if(!x.declared)note(frames[x.frame-m.first],{code:'released-actor-has-no-withdrawal-window',claim:x.claim});
    for(const f of frames)f.frameSha256=performanceDigest(f);
    // Order final failures by editorial frame even if they were discovered
    // during the transition/withdrawal pass.
    const rejected=frames.find(f=>f.breaches.length);
    const firstFailure=rejected?{frame:rejected.frame,...rejected.breaches[0]}:null;
    const receipt={format:'auteur.prop-custody/1',name:m.q.name,state:firstFailure?'blocked':'custody-checked',reason:firstFailure?.code??null,
      ensembleSha256:h.ensembleSha256,blockingSha256:h.sha256,clock:m.clock,firstFailure,
      phases:m.phases.map(p=>({id:p.id,fromFrame:p.from,endFrame:p.to,primary:p.primary,holders:p.holders,
        checked:p.to-p.from,failed:frames.slice(p.from-m.first,p.to-m.first).filter(f=>f.breaches.length).length})),
      switches,withdrawals:m.wdChecks,authoredSha256:performanceDigest(m.q),
      verification:{exactFrames:frames.length,holderEstimates:frames.reduce((n,f)=>n+ids(f.claims).length,0),
        markerReads:frames.reduce((n,f)=>n+f.witnesses.length,0),withdrawalReads:frames.reduce((n,f)=>n+f.withdrawals.length,0)},
      evidenceSha256:performanceDigest(frames.map(f=>f.frameSha256)),...scope()};
    receipt.sha256=performanceDigest(receipt);
    const out=structuredClone(receipt);plans.set(out,{m,receipt,frames});return out;
  }
  function original(p){
    const z=plans.get(p);need(z,'use original PropCustody audit in one invocation');return z;
  }
  function frame(p,n){
    const z=original(p),f=int(n,z.m.first,z.m.end-1,'frame'),r=z.frames[f-z.m.first];
    return structuredClone({state:r.breaches.length?'blocked':'modeled',...r,custodySha256:z.receipt.sha256,...scope()});
  }
  function review(p,raw){
    const z=original(p),o=clone(raw);fields(o,['frames','proxy','reviewFailed'],'proxy review');
    need(o.reviewFailed===undefined||typeof o.reviewFailed==='boolean','reviewFailed must be boolean');
    const bad=z.receipt.state!=='custody-checked';
    need(!bad||o.reviewFailed===true,'failed custody needs explicit reviewFailed approval');
    need(Array.isArray(o.frames)&&within(o.frames.length,1,6)&&o.frames.every((f,i)=>Number.isInteger(f)&&f>=z.m.first&&f<z.m.end&&
      (!i||f>o.frames[i-1])),'choose one to six ordered distinct shared frames');
    fields(o.proxy,['view','roles','width','height','background'],'fixed proxy');
    const P=o.proxy,names=named(P.roles,1,12,'authored prop or grip preview boxes'),boxes={};
    for(const id of names){
      const x=P.roles[id];fields(x,['claim','offset','min','max','colour'],'proxy box');
      need(x.claim===undefined||z.m.claimIDs.includes(x.claim),'proxy uses unknown holder claim');
      boxes[id]={pos:[0,0,0],min:x.min,max:x.max,...(x.colour===undefined?{}:{colour:x.colour})};
    }
    const rows=o.frames.map(n=>z.frames[n-z.m.first]),frames=rows.map(f=>{
      const poses={};
      for(const k of names){
        const r=P.roles[k],x=r.claim===undefined?f.prop:f.claims[r.claim]?.anchor;
        need(x,'cannot render an unobserved prop/holder frame; select only available claims');
        const offset=tpl(r.offset??[0,0,0],3,-6,6,'preview box local offset');
        poses[k]={pos:point(x,offset),rotDeg:euler(x.quatXYZW,fail)};
      }
      const t=f.clock.presentation;return {atS:t.timeNumerator/t.timeDenominator,poses};
    });
    need(globals.playblast?.sheet&&Array.isArray(s?.images),'Playblast proxy renderer is required');
    const im=globals.playblast.sheet({boxes,frames,view:P.view,width:P.width??192,height:P.height??108,background:P.background??'#202940'});
    const pic=s.images[im.image-1];need(pic?.via==='supplied-proxy','did not attach a scoped proxy preview');
    if(bad)pic.note='FAILED PROP CUSTODY ONLY. Supplied proxy, not game capture.';
    return {state:bad?'failed-custody-review':'checked-custody-review',image:im.image,sheetSha256:digest(Buffer.from(pic.data,'base64')),
      custodySha256:z.receipt.sha256,tiles:rows.map((r,i)=>({frame:r.frame,frameSha256:r.frameSha256,xy:im.frames[i].tile,primary:r.primary})),...scope()};
  }
  function handoff(p,raw={}){
    const z=original(p),o=clone(raw);fields(o,['fromFrame','limit'],'handoff options');
    need(z.receipt.state==='custody-checked','verify every custody phase before handoff');
    const start=int(o.fromFrame??z.m.first,z.m.first,z.m.end-1,'first track frame'),limit=int(o.limit??6,1,12,'track page size'),
      frames=z.frames.slice(start-z.m.first,start-z.m.first+limit).map(f=>({frame:f.frame,clock:f.clock,primary:f.primary,holders:f.active,prop:f.prop,frameSha256:f.frameSha256}));
    const r={format:'auteur.prop-custody-handoff/1',state:'authored',custodySha256:z.receipt.sha256,ensembleSha256:z.receipt.ensembleSha256,clock:z.receipt.clock,
      frames,nextFrame:start+frames.length<z.m.end?start+frames.length:null,evidenceSha256:z.receipt.evidenceSha256,...scope()};
    r.sha256=performanceDigest(r);return structuredClone(r);
  }
  return {globals:{propCustody:{audit,frame,review,handoff}}};
}
