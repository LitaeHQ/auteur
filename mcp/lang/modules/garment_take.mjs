// Bind authored costume cloth to two witnessed performer landmarks; check the whole modeled patch.
import {isProxy} from 'node:util/types';
import {performanceDigest} from './performance_bridge.mjs';
const tags=['costume secondary motion','cape rehearsal','actor garment','body clearance','cloth triangles','offline rehearsal'];
const example='const p=garmentTake.plan(stagedEnsemble,{actor:"guide",pins:{left:{joint:"leftShoulder"},right:{joint:"rightShoulder"}},cloth:{size:[.38,.55]},spheres:{torso:{actor:"guide",joint:"chest",radiusM:.15}}}); ';
export const api=[
  {name:'garmentTake.plan',tags,sig:'garmentTake.plan(originalStagedEnsemble,{actor,pins,range?,cloth,spheres,limits?})',
    required:['state','reason','executed'],returns:'{state,reason,anchor,clock,bodyScreen,fabric,meshEvidenceSha256,sha256,executed:false}',
    summary:'Offline. Bind existing Fabric dynamics to two witnessed actor marks on the editorial clock, and separately screen moving body proxy spheres against every modeled cloth triangle. See docs/garment-take.md.',
    example:example+'return p;'},
  {name:'garmentTake.mesh',tags,sig:'garmentTake.mesh(originalGarment,{editorialFrame}|{gridIndex})',
    required:['state','executed'],returns:'{state,clock,vertices,triangles,vertexSha256,proofSha256,executed:false}',
    summary:'Offline. Scrub an exact cloth solve sample or an explicitly interpolated mesh at an exact rational editorial timestamp. Failed model poses are inspectable.',
    example:example+'return garmentTake.mesh(p,{gridIndex:1});'},
  {name:'garmentTake.review',tags,sig:'garmentTake.review(originalGarment,{gridIndex,view="oblique",reviewFailed=false})',
    required:['state','executed'],returns:'{state,gridIndex,svg,meshSha256,takeSha256,executed:false}',
    summary:'Offline. Reuse the Fabric schematic for accepted or explicitly refused proxy cloth; not rendered game visibility or contact evidence.',
    example:example+'return garmentTake.review(p,{gridIndex:1,reviewFailed:p.state!=="garment-checked"});'},
  {name:'garmentTake.handoff',tags,sig:'garmentTake.handoff(originalGarment,{fromIndex=0,limit=4})',
    required:['state','executed'],returns:'{state,frames,nextIndex,triangles,clock,meshEvidenceSha256,executed:false}',
    summary:'Offline. Return exact cloth solver grid samples and bound triangle topology only after the pin and full moving body-envelope screens pass.',
    example:example+'if(p.state!=="garment-checked")return p; return garmentTake.handoff(p,{limit:4});'}
];
const R=Math.PI/180,edge=1e-8,proofE=2e-6,I=[0,0,0];
const id=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,30}$/i.test(x)&&!(x in Object.prototype)&&x!=='then';
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x),within=(a,l,h)=>Number.isFinite(a)&&a>=l&&a<=h;
const ids=x=>Object.keys(x).sort(),uniq=x=>[...new Set(x)],round=x=>Math.round(x*1e8)/1e8||0,rv=x=>x.map(round);
const dot=(a,b)=>a.reduce((z,x,i)=>z+x*b[i],0),sub=(a,b)=>a.map((v,i)=>v-b[i]),add=(a,b)=>a.map((v,i)=>v+b[i]),mul=(a,n)=>a.map(v=>v*n);
const norm=x=>Math.hypot(...x),unit=x=>mul(x,1/norm(x)),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const mix=(a,b,u)=>a.map((v,i)=>v+(b[i]-v)*u),pose=(v,w,u)=>v.map((a,i)=>mix(a,w[i],u));
const scope=()=>({source:'supplied-offline-garment-take',executed:false,visualConfirmed:null,runtimeCloth:null,liveEvidence:null,actualBodyClearance:null});
const conj=q=>[-q[0],-q[1],-q[2],q[3]];
function qm(a,b) {
  const x=a.slice(0,3),y=b.slice(0,3),w=a[3],v=b[3],c=cross(x,y);
  return [...c.map((d,i)=>d+y[i]*w+x[i]*v),w*v-dot(x,y)];
}
const turn=(q,v)=>qm(qm(unit(q),[...v,0]),conj(unit(q))).slice(0,3);
function nearest(P,T){
  const [a,b,c]=T,u=sub(b,a),v=sub(c,a),w=sub(P,a),normal=cross(u,v),determinant=dot(normal,normal);
  if(determinant>1e-16){
    const x=dot(cross(w,v),normal)/determinant,y=dot(cross(u,w),normal)/determinant;
    if(x>=0&&y>=0&&x+y<=1)return {closest:add(a,add(mul(u,x),mul(v,y))),barycentric:[1-x-y,x,y],roundingMargin:0};
  }
  let best=null,dist=Infinity;
  for(let i=0;i<3;i++){
    const j=(i+1)%3,l=sub(T[j],T[i]),d=dot(l,l),x=d>1e-18?Math.max(0,Math.min(1,dot(sub(P,T[i]),l)/d)):0,
      q=add(T[i],mul(l,x)),e=norm(sub(P,q));
    if(e<dist){
      const b=[0,0,0];b[i]=1-x;b[j]=x;best={closest:q,barycentric:b};dist=e;
    }
  }
  const longest=Math.max(norm(u),norm(v),norm(sub(c,b)));
  const roundingMargin=determinant>1e-16||longest<1e-18?0:Math.sqrt(determinant)/longest;
  return {...best,roundingMargin};
}
// Sound conservative lower bound for moving linearly interpolated proxy
// triangles and sphere centres. Relative-coordinate vertex speeds bound
// the Lipschitz constant of distance to the full triangle.
export function screenGarmentTriangle(A,B,C0,C1,{radiusM,maxDepth=8,budget={left:4096}}){
  const delta=sub(C1,C0),L=Math.max(...A.map((v,i)=>norm(sub(sub(B[i],v),delta))));
  const at=t=>{
    const center=mix(C0,C1,t),r=nearest(center,pose(A,B,t));
    return {t,center,closest:r.closest,barycentric:r.barycentric,distanceM:norm(sub(center,r.closest)),roundingMargin:r.roundingMargin};
  };
  function read(t){if(--budget.left<0)return null;return at(t);}
  const x=read(0),y=read(1);
  if(!x||!y)return {state:'inconclusive',reason:'triangle-screen-work-budget',testedDepth:0};
  if(x.distanceM<=radiusM+edge)return {state:'blocked',reason:'triangle-sphere-overlap',witness:x};
  if(y.distanceM<=radiusM+edge)return {state:'blocked',reason:'triangle-sphere-overlap',witness:y};
  function solve(lo,hi,depth){
    const mid=read((lo+hi)*.5);
    if(!mid)return {state:'inconclusive',reason:'triangle-screen-work-budget',testedDepth:depth};
    if(mid.distanceM<=radiusM+edge)return {state:'blocked',reason:'triangle-sphere-overlap',witness:mid};
    const lower=mid.distanceM-mid.roundingMargin-L*(hi-lo)*.5;
    if(lower>radiusM+edge)return {state:'clear',lowerM:lower};
    if(depth>=maxDepth)return {state:'inconclusive',reason:'triangle-sweep-unresolved',testedDepth:depth,witness:mid,lowerM:lower};
    const a=solve(lo,mid.t,depth+1);
    if(a.state==='blocked'||a.reason==='triangle-screen-work-budget')return a;
    const b=solve(mid.t,hi,depth+1);
    if(b.state==='blocked'||b.reason==='triangle-screen-work-budget')return b;
    if(a.state!=='clear')return a;
    if(b.state!=='clear')return b;
    return {state:'clear',lowerM:Math.min(a.lowerM,b.lowerM)};
  }
  return solve(0,1,0);
}
function getAt(A,t,f){
  const i=A.findIndex(x=>x.t>=t-edge);
  if(i<0)return f(A.at(-1),A.at(-1),0);
  if(i===0||Math.abs(A[i].t-t)<=edge)return f(A[i],A[i],0);
  return f(A[i-1],A[i],(t-A[i-1].t)/(A[i].t-A[i-1].t));
}
function animatedPins(A,t){return getAt(A,t,(a,b,u)=>[mix(a.left,b.left,u),mix(a.right,b.right,u)]);}
function animatedSphere(A,k,t){return getAt(A,t,(a,b,u)=>mix(a.spheres[k],b.spheres[k],u));}
function edgeAt([center,yaw],width){
  const r=yaw*R,d=[Math.cos(r)*width*.5,Math.sin(r)*width*.5,0];
  return [sub(center,d),add(center,d)];
}
function keySample(A,t){return getAt(A,t,(a,b,u)=>[mix(a.center,b.center,u),a.yaw+(b.yaw-a.yaw)*u]);}
function matchTrack(m,A){
  const fit=(t,center,yaw)=>({t,center,yaw});
  const candidates=[fit(0,A[0].center,A[0].yaw)];
  for(const a of A.slice(1)){
    const t=Math.round(a.t);
    if(t>=m.step&&t<=m.duration-m.step&&!candidates.some(x=>x.t===t))candidates.push(fit(t,a.center,a.yaw));
  }
  const last=A.at(-1);candidates.push(fit(m.duration,last.center,last.yaw));
  const probes=uniq([...A.map(x=>x.t),...Array.from({length:m.steps+1},(_,i)=>i*m.step)]).sort((a,b)=>a-b)
    .map(t=>({t,points:animatedPins(A,t)}));
  const best=[{taken:[0],peak:0}];
  let nearestRejected=null;
  for(let j=1;j<candidates.length;j++){
    let winner=null;
    for(let i=0;i<j;i++){
      if(!best[i])continue;
      const a=candidates[i],b=candidates[j],dt=b.t-a.t;
      if(dt<m.step||norm(sub(a.center,b.center))>(dt/1000)*20||Math.abs(a.yaw-b.yaw)>(dt/1000)*600)continue;
      let worst=null;
      for(const x of probes)if(x.t>=a.t-edge&&x.t<=b.t+edge){
        const pins=edgeAt(keySample([a,b],x.t),m.size[0]),err=Math.max(...pins.map((v,i)=>norm(sub(v,x.points[i]))));
        if(!worst||err>worst.errorM)worst={errorM:err,atMs:x.t};
      }
      if(worst&&worst.errorM>m.maxPinError+edge){
        if(!nearestRejected||worst.errorM<nearestRejected.errorM)nearestRejected={...worst,keyTimes:[a.t,b.t]};continue;
      }
      const q={taken:[...best[i].taken,j],peak:Math.max(best[i].peak,worst?.errorM??0)};
      if(!winner||q.taken.length<winner.taken.length||q.taken.length===winner.taken.length&&q.peak<winner.peak)winner=q;
    }
    best[j]=winner;
  }
  const final=best.at(-1);
  if(!final||final.taken.length>12)return {state:'blocked',reason:final?'anchor-key-capacity':'two-pin-fit-refused',
    necessaryKeys:final?.taken.length??null,densestCandidates:candidates.length,nearestRejected,probeCount:probes.length};
  const keys=final.taken.map(i=>candidates[i]);
  return {state:'fitted',keys,maximumErrorM:round(final.peak),checkedPoints:probes.length*2,
    fitWitnessSha256:performanceDigest({pins:probes.map(x=>[x.t,x.points]),keys})};
}
export function install({globals,GtaError}){
  const plans=new WeakMap();
  const fail=why=>{throw new GtaError('garmentTake: '+why);};
  const need=(x,why)=>{if(!x)fail(why);};
  function clone(v,b={left:25000},d=0){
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
  function parse(raw,H){
    const q=clone(raw),c=H.clock,cast=H.clipMap.map(x=>x.id);
    fields(q,['actor','pins','range','cloth','spheres','limits'],'garment direction spec');
    need(cast.includes(q.actor),'garment must belong to a staged role');
    const span=q.range??[c.firstFrame,c.endFrame];
    need(Array.isArray(span)&&span.length===2,'range must be an exact half-open frame pair');
    const first=int(span[0],c.firstFrame,c.endFrame-2,'first editorial frame'),
      end=int(span[1],first+2,Math.min(c.endFrame,first+40),'exclusive editorial end');
    const [numF,den]=c.fps.split('/').map(Number);
    const f=q.cloth;fields(f,['size','grid','stepMs','dampTailMs','airMps2','drag','flex','iterations','floorZ','radiusM','maxStretch'],'cloth model');
    const size=tpl(f.size,2,.08,2,'costume rectangle size'),grid=f.grid??[4,5],step=int(f.stepMs??10,10,20,'cloth grid step'),
      tail=int(f.dampTailMs??0,0,400,'authored fixed-pose tail'),rad=num(f.radiusM??.006,0,.03,'cloth skin margin');
    tpl(grid,2,2,7,'costume mesh grid');need(grid.every(Number.isInteger),'cloth resolution must use integer grid sizes');
    const authoredEnd=(end-first-1)*1000*den/numF,duration=Math.ceil((authoredEnd+tail-edge)/step)*step,steps=duration/step;
    need(within(steps,4,150),'choose a modeled interval producing 4–150 cloth steps');
    const optional={};
    for(const k of ['drag','flex','iterations','floorZ','maxStretch'])if(f[k]!==undefined)optional[k]=f[k];
    const air=f.airMps2===undefined?null:tpl(f.airMps2,3,-15,15,'constant illustrative air acceleration');
    const offset=(o,what)=>tpl(o??I,3,-2,2,what+' local offset');
    fields(q.pins,['left','right'],'shoulder marks');
    const pinList=['left','right'].map(k=>{
      const o=q.pins[k];fields(o,['joint','offset'],'pin '+k);need(id(o.joint),'named costume pin joint required');
      return {id:k,joint:o.joint,offset:offset(o.offset,'pin')};
    });
    need(obj(q.spheres)&&within(ids(q.spheres).length,1,8)&&uniq(ids(q.spheres).map(k=>k.toLowerCase())).length===ids(q.spheres).length,
      'choose one to eight distinct authored body envelope spheres');
    const spheres=Object.fromEntries(ids(q.spheres).map(k=>{
      const s=q.spheres[k];fields(s,['actor','joint','offset','radiusM'],'body sphere '+k);
      need(cast.includes(s.actor)&&id(s.joint),'a body sphere needs a staged actor and joint');
      return [k,{actor:s.actor,joint:s.joint,offset:offset(s.offset,'body sphere'),radiusM:num(s.radiusM,.005,1.3,'body radius')}];
    }));
    need(steps*ids(spheres).length*(grid[0]-1)*(grid[1]-1)*2<=48000,'body by triangle by step work budget exceeded');
    const v=q.limits??{};fields(v,['maxPinErrorM','clearanceM','maxDepth','screenWork'],'proof limits');
    return {q,first,end,numF,den,clock:{fps:c.fps,firstFrame:first,endFrame:end,msNumeratorPerEditorialFrame:1000*den,
      msDenominator:numF,stepMs:step,simulatorEndMs:duration,authoredLastMs:round(authoredEnd),heldPaddingMs:round(duration-authoredEnd),fixedTailRequestedMs:tail},
      duration,step,steps,size,grid,rad,air,optional,pinList,spheres,maxPinError:num(v.maxPinErrorM??.015,.001,.1,'max pin tracking error'),
      clearance:num(v.clearanceM??.005,0,.15,'body clearance margin'),maxDepth:int(v.maxDepth??8,0,10,'triangle subdivision depth'),
      work:int(v.screenWork??140000,100,250000,'triangle proof work budget')};
  }
  function anchors(E,ens,H,m){
    const rows=[];
    for(let n=m.first;n<m.end;n++){
      const p=E.frame(ens,{frame:n});
      need(p.clock.frame===n&&p.ensembleSha256===H.ensembleSha256,'accepted ensemble timing mismatch');
      const body=p.actors[m.q.actor];
      if(body.phase!=='active')return {reason:'costume-pin-actor-absent',frame:n};
      function joint(a,j,offset){
        need(Object.hasOwn(a.joints,j),'costume pin or sphere joint is not a staged witness');
        const x=a.joints[j];return add(x.position,turn(x.quatXYZW,offset));
      }
      const [left,right]=m.pinList.map(k=>joint(body,k.joint,k.offset));const a=sub(right,left);
      if(Math.hypot(a[0],a[1])<.03)return {reason:'pinned-edge-not-horizontal-model',frame:n};
      const delta=Math.atan2(a[1],a[0])/R,last=rows.at(-1);
      const yaw=last?delta+360*Math.round((last.yaw-delta)/360):delta;
      if(last&&Math.abs(yaw-last.yaw)>179.99999)return {reason:'pinned-edge-half-turn-ambiguous',frame:n};
      const spheres={},sourcePoseSha256={pins:body.poseSha256};
      for(const k of ids(m.spheres)){
        const q=m.spheres[k],a=p.actors[q.actor];
        if(a.phase!=='active')return {reason:'body-envelope-actor-absent',frame:n,sphere:k};
        spheres[k]=joint(a,q.joint,q.offset);sourcePoseSha256[k]=a.poseSha256;
      }
      rows.push({frame:n,t:(n-m.first)*1000*m.den/m.numF,left,right,center:mix(left,right,.5),yaw,spheres,sourcePoseSha256,ensembleFrameSha256:p.frameSha256});
    }
    return {rows};
  }
  function bodyScreen(m,A,X,T){
    const budget={left:m.work};let count=0,minMargin=Infinity,unresolved=null;
    for(let i=0;i<m.steps;i++){
      const L=i*m.step,R=L+m.step,times=[L,...A.filter(x=>x.t>L+edge&&x.t<R-edge).map(x=>x.t),R];
      for(let j=0;j<times.length-1;j++){
        const a=times[j],b=times[j+1],V=pose(X[i],X[i+1],(a-L)/m.step),W=pose(X[i],X[i+1],(b-L)/m.step);
        for(const k of ids(m.spheres)){
          const c=animatedSphere(A,k,a),d=animatedSphere(A,k,b),r=m.spheres[k].radiusM+m.rad+m.clearance;
          for(const [n,t] of T.entries()){
            const v=screenGarmentTriangle(t.map(x=>V[x]),t.map(x=>W[x]),c,d,{radiusM:r,maxDepth:m.maxDepth,budget});
            count++;
            if(v.state==='clear'){minMargin=Math.min(minMargin,v.lowerM-r);continue;}
            const w=v.witness;
            const report={state:v.state,reason:v.reason,sphere:k,triangle:n,vertices:t,
              intervalMs:[a,b],radiusIncludingMarginsM:r,
              witness:w?{atMs:round(a+(b-a)*w.t),distanceM:round(w.distanceM),center:rv(w.center),closest:rv(w.closest),barycentric:rv(w.barycentric)}:null};
            if(v.state==='blocked'||v.reason==='triangle-screen-work-budget')return {...report,triangleIntervals:count,workUsed:Math.min(m.work,m.work-budget.left)};
            unresolved??=report;
          }
        }
      }
    }
    const order={triangleIntervals:count,workUsed:Math.min(m.work,m.work-budget.left)};
    return unresolved?{...unresolved,...order}:{state:'clear',reason:null,conservativeMinimumMarginM:round(minMargin),...order};
  }
  function plan(p,raw){
    const E=globals.ensembleCue,F=globals.fabric;
    need(E?.frame&&E?.handoff&&F?.plan&&F?.mesh,'accepted EnsembleCue and Fabric model required');
    const H=E.handoff(p),m=parse(raw,H),a=anchors(E,p,H,m);
    let anchor=null,fabric=null,body=null,frames=null,triangles=null;
    const A=a.rows;
    function finish(reason){
      const state=!reason?'garment-checked':fabric?.state==='blocked'||body?.state==='blocked'?'blocked':
        body?.state==='inconclusive'||fabric?.state==='inconclusive'?'inconclusive':'blocked';
      const out={format:'auteur.garment-take/1',state,reason,actor:m.q.actor,ensembleSha256:H.ensembleSha256,
        clock:m.clock,anchor,bodyScreen:body,fabric:fabric?{state:fabric.state,summary:fabric.summary,firstConflict:fabric.firstConflict??null}:null,
        sourcePinEvidenceSha256:A?performanceDigest(A):null,meshEvidenceSha256:frames?performanceDigest({triangles,frames:frames.map(x=>performanceDigest(x))}):null,
        authoredSha256:performanceDigest(m.q),...(a.reason?{sourceRefusal:a}:{}),...scope()};
      out.sha256=performanceDigest(out);
      const receipt=structuredClone(out);plans.set(receipt,{m,out,fabric,frames,triangles});return receipt;
    }
    if(!A)return finish(a.reason);
    if(A.some(x=>x.center.some(v=>!within(v,-100,100))||!within(x.yaw,-1080,1080)))return finish('pin-track-outside-fabric-domain');
    anchor=matchTrack(m,A);
    if(anchor.state!=='fitted')return finish(anchor.reason);
    const args={durationMs:m.duration,stepMs:m.step,size:m.size,grid:m.grid,radiusM:m.rad,...m.optional,
      anchor:anchor.keys.map(k=>[k.t,k.center,k.yaw]),...(m.air?{air:[[0,m.air],[m.duration,m.air]]}:{})};
    fabric=F.plan(args);
    if(fabric.state==='inconclusive')return finish('fabric-model-inconclusive');
    let topologyHash=null;
    frames=Array.from({length:m.steps+1},(_,i)=>{
      const x=F.mesh(fabric,i*m.step),h=performanceDigest(x.triangles);
      if(triangles===null){
        triangles=x.triangles;topologyHash=h;
        need(triangles.every(t=>Array.isArray(t)&&t.length===3&&uniq(t).length===3&&
          t.every(v=>Number.isInteger(v)&&within(v,0,m.grid[0]*m.grid[1]-1))),'fabric returned invalid triangle indices');
      }
      need(h===topologyHash&&x.vertices.length===m.grid[0]*m.grid[1]&&x.atMs===i*m.step,'fabric mesh topology/time disagreement');
      return x.vertices;
    });
    const pinChecks=frames.map((V,i)=>{
      const ms=i*m.step,expected=animatedPins(A,ms);
      return Math.max(norm(sub(V[0],expected[0])),norm(sub(V[m.grid[0]-1],expected[1])));
    });
    anchor.actualFabricPinMaximumM=round(Math.max(...pinChecks));
    if(pinChecks.some(x=>x>m.maxPinError+proofE))return finish('fabric-pin-export-disagreed');
    body=bodyScreen(m,A,frames,triangles);
    return finish(fabric.state!=='modeled'?'fabric-model-refused':body.state==='blocked'?'body-envelope-contact':
      body.state==='inconclusive'?'body-envelope-clearance-unresolved':null);
  }
  function original(p){
    const z=plans.get(p);need(z,'use original GarmentTake in this invocation');return z;
  }
  function mesh(p,raw){
    const z=original(p),o=clone(raw);fields(o,['gridIndex','editorialFrame'],'mesh options');
    const m=z.m;need(z.frames,'no modeled cloth mesh for this take');
    need((o.gridIndex===undefined)!==(o.editorialFrame===undefined),'choose either an exact solver-grid or editorial frame');
    let t,clock;
    if(o.gridIndex!==undefined){
      const i=int(o.gridIndex,0,m.steps,'cloth grid index');t=i*m.step;clock={gridIndex:i,msNumerator:t,msDenominator:1};
    }else{
      const f=int(o.editorialFrame,m.first,m.end-1,'editorial frame'),n=(f-m.first)*1000*m.den;
      t=n/m.numF;clock={editorialFrame:f,msNumerator:n,msDenominator:m.numF};
    }
    const a=Math.floor(t/m.step),b=Math.min(m.steps,a+1),u=a===b?0:(t-a*m.step)/m.step,
      vertices=pose(z.frames[a],z.frames[b],u);
    return structuredClone({state:'modeled',clock:{...clock,gridBracket:t===a*m.step?[a,a]:[a,b]},vertices,triangles:z.triangles,
      vertexSha256:performanceDigest(vertices),proofSha256:z.out.meshEvidenceSha256,takeSha256:z.out.sha256,...scope()});
  }
  function review(p,raw){
    const z=original(p),o=clone(raw);fields(o,['gridIndex','view','reviewFailed'],'schematic options');
    need(o.reviewFailed===undefined||typeof o.reviewFailed==='boolean','reviewFailed must be boolean');
    const good=z.out.state==='garment-checked';
    need(good||o.reviewFailed===true,'failed garment needs explicit reviewFailed approval');
    const i=int(o.gridIndex,0,z.m.steps,'cloth grid index');
    need(z.frames,'no modeled cloth schematic for this take');
    const r=globals.fabric.draw(z.fabric,i*z.m.step,o.view??'oblique');
    return {...r,state:good?'garment-schematic':'failed-garment-schematic',gridIndex:i,
      meshSha256:performanceDigest(z.frames[i]),takeSha256:z.out.sha256,...scope()};
  }
  function handoff(p,raw={}){
    const z=original(p),o=clone(raw);fields(o,['fromIndex','limit'],'handoff options');
    need(z.out.state==='garment-checked','verify the garment and the body-envelope screen before handoff');
    const start=int(o.fromIndex??0,0,z.m.steps,'first grid index'),limit=int(o.limit??4,1,4,'mesh page size'),
      frames=z.frames.slice(start,start+limit).map((vertices,i)=>({gridIndex:start+i,atMs:(start+i)*z.m.step,
        vertices,vertexSha256:performanceDigest(vertices)}));
    const r={format:'auteur.garment-take-handoff/1',state:'authored',takeSha256:z.out.sha256,ensembleSha256:z.out.ensembleSha256,clock:z.out.clock,
      triangles:z.triangles,frames,nextIndex:start+frames.length<z.frames.length?start+frames.length:null,meshEvidenceSha256:z.out.meshEvidenceSha256,...scope()};
    r.sha256=performanceDigest(r);return structuredClone(r);
  }
  return {globals:{garmentTake:{plan,mesh,review,handoff}}};
}
