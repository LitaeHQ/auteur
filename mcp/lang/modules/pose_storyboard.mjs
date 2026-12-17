// Author a protected rig against fixed storyboard pixels, not actual tracked footage.
import {isProxy} from 'node:util/types';
import {createHash} from 'node:crypto';
import {performanceDigest as digest} from './performance_bridge.mjs';
import {install as makePoseRead} from './pose_read.mjs';
import {decodeStill} from './capture.mjs';
const tags=['dual authored storyboard','inverse character blocking','hand screen mark','held-out drawing','skeletal rehearsal','offline'];
const example='const p=poseStoryboard.plan(acceptedStoryAudition,authoredStoryboardBrief); ';
export const api=[
  {name:'poseStoryboard.plan',tags,sig:'poseStoryboard.plan(originalStoryCastingAudition,{name,venue,range,edit,views,heldOut,frameSize,markers,controls,protect,boards,proxy,limits?})',
    required:['state','reason','executed'],returns:'{state,reason,chosen,boards,verification,sha256,executed:false}',
    summary:'Offline. Fit an original character performance to paired handwritten pixel marks from fixed ideal views. A separate authored view is never used to fit, and actual modeled color pixels must verify visibility. See docs/pose-storyboard.md.',example:example+'return p;'},
  {name:'poseStoryboard.inspect',tags,sig:'poseStoryboard.inspect(originalStoryboard,{board?}={})',
    required:['state','executed'],returns:'{state,reason,fitMarkSha256,failures,counts,executed:false}',
    summary:'Offline. Distinguish unreliable ray geometry, incompatible skeleton key constraints, failed withheld projection, or marker colors hidden in the actual proxy raster.',example:example+'return poseStoryboard.inspect(p,{board:"alternate"});'},
  {name:'poseStoryboard.frame',tags,sig:'poseStoryboard.frame(originalStoryboard,{frame,board?,joints?})',
    required:['state','executed'],returns:'{state,frame,clock,joints,marks,poseSha256,frameSha256,violations,executed:false}',
    summary:'Offline. Inspect one exact sampled fitted or master pose, frozen channels and any authored screen or decoded pixel witnesses there.',example:example+'return poseStoryboard.frame(p,{frame:p.clock.firstFrame+5,joints:["heel","hand"]});'},
  {name:'poseStoryboard.review',tags,sig:'poseStoryboard.review(originalStoryboard,{view,board?,reviewFailed=false})',
    required:['state','executed'],returns:'{state,image,tiles,sheetSha256,viewSha256,storyboardSha256,executed:false}',
    summary:'Offline. Attach the exact synthetic review bytes already independently decoded in the gate. Explicit approval is required to review an unselected or refused drawing. No imagery from the game.',example:example+'if(p.state!=="rehearsed")return p; return poseStoryboard.review(p,{view:"witness"});'},
  {name:'poseStoryboard.handoff',tags,sig:'poseStoryboard.handoff(originalStoryboard,{fromIndex?,limit?}={})',
    required:['state','executed'],returns:'{state,take,clock,replayProxy,performanceSha256,keysSha256,sha256,executed:false}',
    summary:'Offline. Export precise portable authored root and local orientation keys only for the storyboard that passed fitting, independent authored checks and real synthetic pixels. No playback action.',example:example+'if(p.state!=="rehearsed")return p; return poseStoryboard.handoff(p,{limit:2});'},
];
const E=1e-8,R=Math.PI/180,I=[0,0,0,1],ax=[[1,0,0],[0,1,0],[0,0,1]];
const id=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,20}$/i.test(x)&&!(x in Object.prototype)&&x!=='then',
  obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x),own=(x,k)=>Object.hasOwn(x,k),ids=x=>Object.keys(x).sort();
const round=x=>Math.round(x*1e8)/1e8||0,norm=x=>Math.hypot(...x),dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0),
  add=(a,b)=>a.map((v,i)=>v+b[i]),sub=(a,b)=>a.map((v,i)=>v-b[i]),mul=(a,n)=>a.map(v=>v*n),
  mix=(a,b,u)=>add(a,mul(sub(b,a),u)),unit=x=>mul(x,1/norm(x)),clip=(v,a,b)=>Math.max(a,Math.min(v,b));
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const scope=()=>({source:'supplied-offline-pose-storyboard',executed:false,visualConfirmed:null,runtimeVisibility:null,
  realFilmEvidence:null,betweenFrames:null,inheritedStoryAuthority:false});
function qMul([a,b,c,d],[x,y,z,t]){
  return [d*x+a*t+b*z-c*y,d*y-a*z+b*t+c*x,d*z+a*y-b*x+c*t,d*t-a*x-b*y-c*z];
}
const inv=x=>[-x[0],-x[1],-x[2],x[3]];
function turn(q0,p){const q=unit(q0),u=q.slice(0,3),t=mul(cross(u,p),2);return add(add(p,mul(t,q[3])),cross(u,t));}
function qDiff(a,b){return Math.min(norm(sub(unit(a),unit(b))),norm(add(unit(a),unit(b))));}
const qDeg=(a,b)=>4*Math.asin(Math.min(1,qDiff(a,b)/2))/R;
function slerp(a0,b0,t){
  const a=unit(a0),b1=unit(b0),d=dot(a,b1),c=Math.abs(d),b=d<0?mul(b1,-1):b1;
  if(t===0)return a;if(t===1)return b;
  if(c<1e-9)return null;
  if(c>1-1e-13)return unit(mix(a,b,t));
  const w=Math.acos(clip(c,-1,1));return unit(add(mul(a,Math.sin((1-t)*w)),mul(b,Math.sin(t*w))));
}
function localTree(rig,root,local){
  const tree={};
  function at(k){
    if(own(tree,k))return tree[k];
    const j=rig[k],p=j.parent===null?null:at(j.parent),q=unit(qMul(j.restQuat??I,local[k]));
    return tree[k]={position:p?add(p.position,turn(p.quatXYZW,j.offset)):root,quatXYZW:p?unit(qMul(p.quatXYZW,q)):q};
  }
  for(const k of ids(rig))at(k);return tree;
}
function basis(v,h){
  const forward=unit(sub(v.target,v.pos)),right=unit(cross(forward,ax[2]));
  return {...v,forward,right,up:cross(right,forward),f:h/(2*Math.tan(v.fov*R/2))};
}
function project(c,[w,h],p,max){
  const d=sub(p,c.pos),z=dot(d,c.forward);
  if(z<.05||z>max)return {depthM:round(z),pixel:null};
  return {depthM:round(z),pixel:[w/2+c.f*dot(d,c.right)/z,h/2-c.f*dot(d,c.up)/z]};
}
const atPoint=(p,offset)=>add(p.position,turn(p.quatXYZW,offset));
const imgHash=b=>createHash('sha256').update(b).digest('hex');
const rgb=k=>[1,3,5].map(i=>parseInt(k.slice(i,i+2),16));
export function install({globals,s,GtaError}){
  const plans=new WeakMap(),need=(ok,y)=>{if(!ok)throw new GtaError('poseStoryboard: '+y);};
  function clone(x,d=0,b={left:30000}){
    need(--b.left>=0&&d<=12,'brief exceeds inert data limits');
    if(x===null||typeof x==='boolean'||typeof x==='string'&&x.length<=1000||typeof x==='number'&&Number.isFinite(x))return x;
    need(typeof x==='object'&&!isProxy(x)&&!Object.getOwnPropertySymbols(x).length,'brief accessors and proxies are not data');
    const D=Object.getOwnPropertyDescriptors(x);
    if(Array.isArray(x)){
      need(x.length<=100&&Object.keys(D).length===x.length+1,'bounded dense list required');
      return Array.from({length:x.length},(_,i)=>{need(D[i]&&own(D[i],'value'),'array accessor or gap');return clone(D[i].value,d+1,b);});
    }
    const p=Object.getPrototypeOf(x);need(p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null,'plain authored object required');
    const out=Object.create(null);
    for(const [k,v] of Object.entries(D)){need(id(k)&&own(v,'value'),'non-data field '+k);out[k]=clone(v.value,d+1,b);}
    return out;
  }
  function fields(x,a,label){need(obj(x)&&ids(x).every(k=>a.includes(k)),'unexpected '+label+' fields');}
  function num(v,a,b,label){need(Number.isFinite(v)&&v>=a&&v<=b,'invalid '+label);return v;}
  function int(v,a,b,label){need(Number.isInteger(v),'integer '+label+' required');return num(v,a,b,label);}
  function tuple(v,n,a,b,label){need(Array.isArray(v)&&v.length===n,'invalid '+label);return v.map(x=>num(x,a,b,label));}
  function span(v,a,b,min,label){
    need(Array.isArray(v)&&v.length===2,'range required for '+label);
    const f=int(v[0],a,b-min,label),t=int(v[1],f+min,b,label);return [f,t];
  }
  const time=(m,f)=>(f-m.first)*m.den/m.num;
  function parse(q,H){
    const c=H.performance.clock,rig=H.retargetedKeys.rig,names=ids(rig),root=names.find(k=>rig[k].parent===null);
    fields(q,['name','venue','range','edit','views','heldOut','frameSize','markers','controls','protect','boards','proxy','limits'],'storyboard brief');
    need(typeof q.name==='string'&&q.name.length>=1&&q.name.length<=54&&q.name.trim()===q.name&&!/[\p{Cc}\p{Cs}]/u.test(q.name)&&id(q.venue),'named brief and venue required');
    const [first,end]=span(q.range,c.firstFrame,c.endFrame,7,'editorial');
    need(end-first<=32&&names.length<=18,'use at most 32 frames and 18 original rig joints');
    const [f0,f1]=span(q.edit,first+1,end-1,3,'released edit');
    need(Array.isArray(q.frameSize)&&q.frameSize.length===2,'authored raster required');
    const W=int(q.frameSize[0],64,160,'storyboard width'),Z=int(q.frameSize[1],48,100,'storyboard height');
    need(obj(q.views)&&ids(q.views).length===3&&own(q.views,q.heldOut),'exactly two fixed fit views and one named withheld view required');
    const viewIds=ids(q.views),V={},cal={};
    need(new Set(viewIds.map(k=>k.toLowerCase())).size===3,'authored view IDs must be case-distinct');
    for(const k of viewIds){
      const o=q.views[k];fields(o,['pos','target','fov'],'fixed view');
      const v={pos:tuple(o.pos,3,-250,250,'camera position'),target:tuple(o.target,3,-250,250,'camera aim'),
        fov:num(o.fov,15,115,'vertical field of view')},d=sub(v.target,v.pos);
      need(norm(d)>.01&&norm(cross(unit(d),ax[2]))>=1e-4,'need an upright, nonvertical fixed view');
      V[k]=v;cal[k]=basis(v,Z);
    }
    const fitIds=viewIds.filter(k=>k!==q.heldOut),limit=q.limits??{};
    fields(limit,['fitPx','heldOutPx','actualPx','paintedPx','minVisiblePixels','minVisibleFraction','minBaselineM','minAngleDeg','maxDepthM',
      'maxMPerPx','pinM','localRateDegS'],'evidence thresholds');
    const L={fit:num(limit.fitPx??.7,.05,4,'paired ray reprojection pixels'),held:num(limit.heldOutPx??1.4,.08,6,'independent sketch pixels'),
      actual:num(limit.actualPx??1.4,.15,6,'actual pose projected pixels'),paint:num(limit.paintedPx??2,.6,8,'painted nearest pixel distance'),
      min:int(limit.minVisiblePixels??4,2,90,'visible marker pixels'),vis:num(limit.minVisibleFraction??.6,.15,1,'visible marker fraction'),
      baseline:num(limit.minBaselineM??.28,.05,5,'camera baseline'),angle:num(limit.minAngleDeg??3,1,40,'ray parallax'),
      depth:num(limit.maxDepthM??35,1,100,'camera depth'),sensitivity:num(limit.maxMPerPx??.16,.005,1,'ray sensitivity'),
      pin:num(limit.pinM??.008,.001,.04,'world fitted pin tolerance'),rate:num(limit.localRateDegS??1000,10,2000,'exact-frame local angular rate')};
    for(const [i,k] of viewIds.entries())for(const j of viewIds.slice(0,i))
      need(norm(sub(V[k].pos,V[j].pos))>=L.baseline,'withheld or fitting views cannot reuse one optical center');
    const markerNames=obj(q.markers)?ids(q.markers):[],colours=new Set(['#1f1d2c','#f853cf','#f3f0d3']);
    need(markerNames.length>=1&&markerNames.length<=3&&!markerNames.some(k=>k.length>19||own(rig,'m_'+k)),'choose one to three named screen markers distinct from rig aliases');
    function colour(v){need(typeof v==='string'&&/^#[a-f0-9]{6}$/i.test(v)&&!colours.has(v.toLowerCase()),'all authored proxy colours must be unique');colours.add(v.toLowerCase());return v.toLowerCase();}
    const markers={};
    for(const k of markerNames){
      const o=q.markers[k];fields(o,['joint','offset','radiusM','colour'],'joint marker');
      need(id(o.joint)&&own(rig,o.joint),'markers need existing rig joints');
      markers[k]={joint:o.joint,offset:tuple(o.offset??[0,0,0],3,-.6,.6,'marker local offset'),
        radiusM:num(o.radiusM??.055,.019,.14,'marker sphere radius'),colour:colour(o.colour)};
    }
    need(obj(q.controls)&&ids(q.controls).length>=1&&ids(q.controls).length<=10,'explicit released local controls required');
    const controls=ids(q.controls),K=structuredClone(rig);
    for(const k of controls){
      const A=q.controls[k];
      need(k!==root&&own(rig,k)&&Array.isArray(A)&&A.length>=1&&A.length<=3,'only separately approved non-root local corrections are allowed');
      K[k].axes=A.map(x=>{
        fields(x,['axis','minDeg','maxDeg','preferDeg'],'released axis');
        const d=tuple(x.axis,3,-2,2,'joint local axis');need(norm(d)>.01,'nonzero axis required');
        const lo=num(x.minDeg,-160,160,'lower axis limit'),hi=num(x.maxDeg,lo,160,'upper axis limit');
        return {axis:unit(d),minDeg:lo,maxDeg:hi,preferDeg:num(x.preferDeg??clip(0,lo,hi),lo,hi,'preferred axis change')};
      });
    }
    need(controls.reduce((acc,k)=>acc+K[k].axes.length,0)<=24,'axis budget exceeded');
    need(Array.isArray(q.protect)&&q.protect.length>=1&&q.protect.length<=4,'protect one to four world joints');
    const protect=q.protect.map(v=>{
      fields(v,['joint','positionM','angleDeg'],'protected world joint');
      need(id(v.joint)&&own(rig,v.joint),'known protected world joint required');
      return {joint:v.joint,pos:num(v.positionM??.006,.001,.06,'protected position'),ang:num(v.angleDeg??2,.1,12,'protected orientation')};
    });
    need(new Set(protect.map(x=>x.joint)).size===protect.length,'repeat protected landmark');
    fields(q.proxy,['parts','boxes'],'appearance proxies');
    const parts={},boxes={},read=new Set();
    need(obj(q.proxy.parts)&&ids(q.proxy.parts).length<=10,'choose 0–10 articulated pieces');
    for(const k of ids(q.proxy.parts)){
      const a=q.proxy.parts[k];fields(a,['a','b','radiusM','colour'],'proxy part');
      need(!own(markers,k)&&id(a.a)&&id(a.b)&&own(rig,a.a)&&own(rig,a.b),'proxy parts need existing joints, not marker names');
      parts[k]={a:a.a,b:a.b,radiusM:num(a.radiusM,.008,.6,'part radius'),colour:colour(a.colour)};
      read.add(a.a);read.add(a.b);
    }
    const B=q.proxy.boxes??{};
    need(obj(B)&&ids(B).length<=5&&ids(B).length+markerNames.length+ids(parts).length<=18,'proxy box budget exceeded');
    for(const k of ids(B)){
      need(!own(parts,k)&&!own(markers,k),'proxy role IDs must be unique');
      const a=B[k];fields(a,['min','max','colour'],'opaque authored box');
      const lo=tuple(a.min,3,-250,250,'box lower bound'),hi=tuple(a.max,3,-250,250,'box upper bound');
      need(lo.every((x,i)=>hi[i]-x>.002),'positive opaque box required');
      boxes[k]={min:lo,max:hi,colour:colour(a.colour)};
    }
    const renderNames=[...markerNames,...ids(parts),...ids(boxes)];
    need(new Set(renderNames.map(k=>k.toLowerCase())).size===renderNames.length,'authored raster role IDs must be case-distinct');
    const boards=q.boards,seen=[],sameClock=[];
    need(Array.isArray(boards)&&boards.length>=1&&boards.length<=3,'choose one to three authored storyboard variations');
    for(const [j,g] of boards.entries()){
      fields(g,['id','marks'],'storyboard variation');
      need(id(g.id)&&!seen.includes(g.id.toLowerCase()),'distinct storyboard variant name required');seen.push(g.id.toLowerCase());
      need(Array.isArray(g.marks)&&g.marks.length>=2&&g.marks.length<=4,'choose two to four exact authored beats');
      for(const [i,b] of g.marks.entries()){
        fields(b,['frame','points'],'drawn beat');
        const f=int(b.frame,i?g.marks[i-1].frame+1:f0,f1-1,'beat sample frame');
        if(!j)sameClock.push(f);else need(sameClock.length===g.marks.length&&sameClock[i]===f,'all storyboards must use the same exact beats');
        need(obj(b.points)&&ids(b.points).join(' ')===markerNames.join(' '),'every beat needs all named markers');
        for(const k of markerNames){
          const xy=b.points[k];need(obj(xy)&&ids(xy).join(' ')===viewIds.join(' '),'need corresponding author mark in every fixed view');
          for(const n of viewIds){
            const pix=tuple(xy[n],2,0,160,'pixel mark');
            need(pix[0]>=.5&&pix[0]<=W-.5&&pix[1]>=.5&&pix[1]<=Z-.5,'marks must lie within the uncropped raster');
          }
        }
      }
    }
    const replayProxy={roles:{root:{joint:root,min:[-.08,-.08,-.08],max:[.08,.08,.08]}},view:V[fitIds[0]]};
    return {q,clock:{fps:c.fps,frames:end-first,firstFrame:first,sourceStartS:0},source:c,first,end,f0,f1,num:c.num,den:c.den,
      size:[W,Z],V,cal,viewIds,fitIds,held:q.heldOut,markers,markerNames,rig,names,root,K,controls,protect,parts,boxes,read:[...read],boards,L,replayProxy};
  }
  function baseline(m,o,H){
    const C=globals.storyCasting,frames=[...H.retargetedKeys.frames];let j=H.retargetedKeys.nextIndex;
    while(j!==null){
      const h=C.handoff(o,{venue:H.venue,fromIndex:j,limit:6});need(h.recheckSha256===H.recheckSha256&&h.performance.sha256===H.performance.sha256,'source custody changed between key pages');
      frames.push(...h.retargetedKeys.frames);j=h.retargetedKeys.nextIndex;
    }
    need(frames.length===H.retargetedKeys.totalFrames,'full original key track needed');
    const A=[];
    for(let f=m.first;f<m.end;f++){
      const c=m.source,S=c.sourceStartS+(f-c.firstFrame)*m.den/m.num,i=frames.findIndex(x=>x.atS>=S-E),b=frames[i];
      need(i>=0,'original rehearsal coverage expired');
      const a=i===0||Math.abs(b.atS-S)<=E?b:frames[i-1],u=a===b?0:(S-a.atS)/(b.atS-a.atS),
        rotations=Object.fromEntries(m.names.map(k=>[k,slerp(a.rotations[k]??I,b.rotations[k]??I,u)])),root=mix(a.root,b.root,u);
      need(!Object.values(rotations).includes(null),'source local half-turn must be explicitly keyed');
      const world=localTree(m.rig,root,rotations),v=C.motion(o,{take:H.take,venue:H.venue,frame:f,joints:m.names});
      need(v.state==='modeled'&&v.comparisonState==='rechecked'&&v.recheckSha256===H.recheckSha256&&
        v.clock.editorial.timeNumerator===f*m.den&&v.clock.editorial.timeDenominator===m.num&&
        m.names.every(k=>norm(sub(world[k].position,v.joints[k].position))<4e-7&&qDiff(world[k].quatXYZW,v.joints[k].quatXYZW)<4e-7),
        'original source did not independently reconstruct at frame '+f);
      A.push({frame:f,root,rotations,world,originalPoseSha256:v.replayPoseSha256});
    }
    return A;
  }
  function infer(m,B){
    const V=Object.fromEntries(m.fitIds.map(k=>[k,{...m.V[k],imageSize:m.size}])),G=m.L;
    const records=[],failures=[];
    for(const r of B.marks){
      const marks=Object.fromEntries(m.markerNames.map(k=>[k,Object.fromEntries(m.fitIds.map(v=>[v,r.points[k][v]]))]));
      const f=globals.landmarks.triangulate({views:V,marks,maxErrorPx:G.fit,minBaselineM:G.baseline,minAngleDeg:G.angle,
        maxDepthM:G.depth,maxMPerPx:G.sensitivity,maxOutliers:0});
      for(const k of m.markerNames)if(f.points[k].state!=='fitted')failures.push({frame:r.frame,marker:k,code:'fit-rays-refused',diagnostic:f.points[k]});
      records.push({frame:r.frame,fitPixels:marks,targets:Object.fromEntries(m.markerNames.map(k=>[k,f.points[k].pos??null]))});
    }
    return {records,failures,fitMarkSha256:digest({V,records})};
  }
  function refit(m,A,F){
    const P=globals.posePins,B=F.records.map(v=>{
      const a=A[v.frame-m.first],pins=m.markerNames.map(k=>({id:'m_'+k,joint:m.markers[k].joint,offset:m.markers[k].offset,position:v.targets[k],positionM:m.L.pin}));
      for(const [i,g] of m.protect.entries()){
        const z=a.world[g.joint];
        pins.push({id:'guard_p'+i,joint:g.joint,position:z.position,positionM:g.pos*.8,localDirection:ax[0],toward:turn(z.quatXYZW,ax[0]),angleDeg:g.ang*.65},
          {id:'guard_u'+i,joint:g.joint,localDirection:ax[2],toward:turn(z.quatXYZW,ax[2]),angleDeg:g.ang*.65});
      }
      return {atS:time(m,v.frame),root:a.root,rotations:a.rotations,pins};
    });
    const h=P.rehearse({rig:m.K,frames:B,iterations:82,starts:5,budget:4000});
    if(h.state!=='planned')return {failures:h.frames.flatMap((f,i)=>f.state==='planned'?[]:[{...f,frame:F.records[i].frame,code:'protected-rig-cannot-reach-the-drawing'}])};
    const keys=[];let j=0;
    do{
      const k=P.keys(h,{fromIndex:j,limit:4});keys.push(...k.frames);j=k.nextIndex;
    }while(j!==null);
    const identity=()=>Object.fromEntries(m.controls.map(k=>[k,I])),knots=[{frame:m.f0-1,delta:identity()}];
    for(const [i,v] of F.records.entries()){
      const a=A[v.frame-m.first],x=keys[i];
      knots.push({frame:v.frame,delta:Object.fromEntries(m.controls.map(k=>[k,unit(qMul(inv(a.rotations[k]),x.rotations[k]))]))});
    }
    knots.push({frame:m.f1,delta:identity()});
    const frames=[],failures=[];
    for(const a of A){
      const n=a.frame,out=n<m.f0||n>=m.f1,rotations={...a.rotations};
      if(!out){
        const i=knots.findIndex(x=>x.frame>=n),b=knots[i],x=knots[i-1],t=(n-x.frame)/(b.frame-x.frame);
        for(const k of m.controls){
          const d=slerp(x.delta[k],b.delta[k],t);
          if(!d)failures.push({frame:n,code:'between-keys-ambiguous-local-correction',joint:k});
          else rotations[k]=unit(qMul(a.rotations[k],d));
        }
      }
      frames.push({atS:time(m,a.frame),root:a.root,rotations});
    }
    return {frames,failures};
  }
  function proof(m,A,T,B,fit){
    const P=globals.performanceBridge,rows=[],failures=[],q=fit?.records??[],by=new Map(q.map(v=>[v.frame,v])),
      drawings=new Map((B?.marks??[]).map(v=>[v.frame,v.points]));
    const out=P.plan({name:m.q.name,take:{rig:m.rig,frames:T},clock:m.clock,proxy:m.replayProxy});
    need(out.state==='planned','cannot independently rebuild portable authored rig');
    let preserved=0,local=0,beats=0,projected=0;
    for(const [i,a] of A.entries()){
      const f=a.frame,k=T[i],read=P.frame(out,f,{joints:m.names}),world=localTree(m.rig,k.root,k.rotations),violations=[],marks={};
      const fail=(code,z)=>violations.push({frame:f,code,...z});
      need(read.state==='modeled'&&read.frame===f&&read.clock.editorial.timeNumerator===f*m.den&&read.clock.editorial.timeDenominator===m.num&&
        m.names.every(k=>norm(sub(world[k].position,read.joints[k].position))<4e-7&&qDiff(world[k].quatXYZW,read.joints[k].quatXYZW)<4e-7),
        'independent pose replay disagrees at exact frame '+f);
      for(const k0 of m.names){
        const outside=f<m.f0||f>=m.f1,authorized=m.controls.includes(k0);
        if(outside||!authorized){local++;if(qDiff(k.rotations[k0],a.rotations[k0])>4e-7)fail('frozen-channel-edited',{joint:k0});}
        if(authorized&&i>0){
          const rate=qDeg(k.rotations[k0],T[i-1].rotations[k0])*m.num/m.den;
          if(rate>m.L.rate+E)fail('sampled-local-rate-limit',{joint:k0,rateDegS:round(rate),allowed:m.L.rate});
        }
      }
      for(const g of m.protect){
        const u=world[g.joint],v=a.world[g.joint],d=norm(sub(u.position,v.position)),e=qDeg(u.quatXYZW,v.quatXYZW);
        preserved++;if(d>g.pos+E||e>g.ang+E)fail('protected-world-pose-drift',{joint:g.joint,errorM:round(d),angleDeg:round(e)});
      }
      if(drawings.has(f)){
        beats++;
        for(const k of m.markerNames){
          const g=m.markers[k],x=atPoint(world[g.joint],g.offset),source=drawings.get(f)[k],a=by.get(f)?.targets[k]??null;
          const views={};
          for(const v of m.viewIds){
            const p=project(m.cal[v],m.size,x,m.L.depth),expected=source[v],d=p.pixel?norm(sub(expected,p.pixel)):null,
              limit=v===m.held?m.L.held:m.L.actual;
            if(d===null||d>limit+E)fail(v===m.held?'withheld-storyboard-view-disagrees':'fitted-view-projection-missed',{view:v,marker:k,errorPx:d===null?null:round(d),allowed:limit});
            views[v]={pixel:p.pixel?.map(round)??null,targetPx:expected,errorPx:d===null?null:round(d),depthM:p.depthM};projected++;
          }
          marks[k]={world:x.map(round),triangulated:a,views};
        }
      }
      failures.push(...violations);
      rows.push({frame:f,clock:read.clock,world,marks,violations,originalPoseSha256:a.originalPoseSha256,poseSha256:read.poseSha256});
    }
    return {out,rows,failures,counts:{exactFrames:A.length,independentWorldJointReads:A.length*m.names.length,protectedWorldReads:preserved,
      frozenLocalReads:local,drawnFrames:beats,projectedMarks:projected,decodedMarkers:0}};
  }
  function raster(m,B,record){
    const [W,H]=m.size,parts={...m.parts};
    for(const k of m.markerNames){
      const g=m.markers[k];parts[k]={a:'m_'+k,b:'m_'+k,radiusM:g.radiusM,colour:g.colour};
    }
    const views={},failures=[];
    const rows=B.marks.map(v=>record.rows[v.frame-m.first]);
    const frames=rows.map((r,i)=>{
      const points=Object.fromEntries(m.read.map(j=>[j,r.world[j].position]));
      for(const k of m.markerNames)points['m_'+k]=atPoint(r.world[m.markers[k].joint],m.markers[k].offset);
      return {atMs:Math.round(time(m,r.frame)*1000),points};
    });
    for(const v of m.viewIds){
      const sink={images:[]},P=makePoseRead({s:sink,GtaError}).globals.poseRead,
        po=P.plan({pieces:parts,boxes:m.boxes,frames,views:[{id:v,...m.V[v]}],width:W,height:H,
          focus:m.markerNames.map(k=>({part:k,minPixels:m.L.min,minVisible:m.L.vis}))});
      const a=sink.images[0];
      need(po.image===1&&a?.via==='supplied-proxy'&&po.sheet,'did not render bounded actual synthetic pixels');
      const b=Buffer.from(a.data,'base64'),pic=decodeStill({data:a.data,mimeType:'image/png',bytes:b.length,width:po.sheet.width,height:po.sheet.height},320);
      need(pic.channels===3,'expected opaque RGB authored raster');
      const tiles=[];
      for(const [i,row] of rows.entries()){
        const x=i%po.sheet.columns*W,y=Math.floor(i/po.sheet.columns)*(H+13)+13,marks={};
        for(const k of m.markerNames){
          const expected=B.marks[i].points[k][v],C=rgb(m.markers[k].colour);
          let n=0,U=0,V=0,near=Infinity;
          for(let l=0;l<H;l++)for(let j=0;j<W;j++){
            const o=3*((y+l)*po.sheet.width+x+j);
            if(pic.px[o]!==C[0]||pic.px[o+1]!==C[1]||pic.px[o+2]!==C[2])continue;
            n++;U+=j+.5;V+=l+.5;near=Math.min(near,Math.hypot(j+.5-expected[0],l+.5-expected[1]));
          }
          const stats=po.frames[i].focus.find(p=>p.part===k);
          need(n===stats.visible,'decoded role pixel count disagrees with renderer receipt');
          const passed=n>=m.L.min&&(stats.visibleFraction??0)>=m.L.vis-E&&near<=m.L.paint+E&&!po.frames[i].cameraInside.length;
          const r={frame:row.frame,view:v,marker:k,visiblePixels:n,projectedPixels:stats.projected,nearestMarkPx:n?round(near):null,
            centroidPx:n?[round(U/n),round(V/n)]:null,passed};
          record.counts.decodedMarkers++;
          if(!passed){const miss={code:'painted-marker-not-verifiable',...r};failures.push(miss);row.violations.push(miss);}
          row.marks[k].views[v].raster=r;
          marks[k]=r;
        }
        tiles.push({frame:row.frame,xy:[x,y],poseSha256:row.poseSha256,marks});
      }
      views[v]={a,tiles,sheetSha256:imgHash(b),viewSha256:digest(m.V[v])};
    }
    return {views,failures};
  }
  function plan(p,raw){
    const q=clone(raw),C=globals.storyCasting,H=C.handoff(p,{venue:q.venue,limit:6}),m=parse(q,H),A=baseline(m,p,H),
      master=A.map(a=>({atS:time(m,a.frame),root:a.root,rotations:a.rotations})),base=proof(m,A,master,null,null);
    const cases={};let chosen=null;
    for(const g of m.boards){
      const target=infer(m,g);
      if(target.failures.length){cases[g.id]={state:'blocked',reason:'unreliable-fit-view-geometry',target,failures:target.failures};continue;}
      const fit=refit(m,A,target);
      if(fit.failures.length){cases[g.id]={state:'blocked',reason:'bounded-articulated-refit-refused',target,failures:fit.failures};continue;}
      const P=proof(m,A,fit.frames,g,target),r=raster(m,g,P),failures=[...P.failures,...r.failures];
      const result={state:failures.length?'blocked':'rehearsed',reason:P.failures.length?'independent-pose-or-storyboard-audit-failed':
        r.failures.length?'actual-authored-raster-audit-failed':null,target,fit,P,r,failures};
      cases[g.id]=result;
      if(!failures.length&&chosen===null)chosen=g.id;
    }
    const chosenCase=chosen===null?null:cases[chosen],ver=chosenCase?.P,frameHashes=ver?.rows.map(r=>digest(r))??null;
    const doc={format:'auteur.pose-storyboard/1',state:ver?'rehearsed':'blocked',reason:ver?null:'no-authored-storyboard-passed',
      chosen,clock:m.clock,edit:[m.f0,m.f1],fittedViews:m.fitIds,heldOutView:m.held,originalPerformanceSha256:H.performance.sha256,
      authoredSha256:digest(q),boards:m.boards.map(g=>({id:g.id,state:cases[g.id].state,reason:cases[g.id].reason,failures:cases[g.id].failures.length})),
      verification:ver?{counts:ver.counts,fitMarkSha256:chosenCase.target.fitMarkSha256,frameEvidenceSha256:digest(frameHashes),
        keysSha256:digest(chosenCase.fit.frames),performanceSha256:ver.out.package.sha256,
        sheetSha256:Object.fromEntries(m.viewIds.map(k=>[k,chosenCase.r.views[k].sheetSha256]))}:null,...scope()};
    doc.sha256=digest(doc);const h=structuredClone(doc);plans.set(h,{m,A,base,cases,doc});return h;
  }
  function get(p){const a=plans.get(p);need(a,'original PoseStoryboard plan required in this invocation');return a;}
  function pick(a,o){
    const k=o.board??a.doc.chosen??a.m.boards[0].id;
    need(id(k)&&own(a.cases,k),'unknown storyboard variation');
    return [k,a.cases[k]];
  }
  function inspect(p,raw={}){
    const a=get(p),o=clone(raw);fields(o,['board'],'inspection');
    const [k,v]=pick(a,o);
    return structuredClone({state:v.state,board:k,reason:v.reason,fitMarkSha256:v.target.fitMarkSha256,failures:v.failures.slice(0,12),
      counts:v.P?.counts??null,storyboardSha256:a.doc.sha256,...scope()});
  }
  function frame(p,raw){
    const a=get(p),o=clone(raw);fields(o,['frame','board','joints','master'],'frame display');
    need(o.master===undefined||typeof o.master==='boolean','master selector must be boolean');
    need(!o.master||o.board===undefined,'choose master or a variation, not both');
    const f=int(o.frame,a.m.first,a.m.end-1,'frame'),[b,v]=o.master?[null,{P:a.base,reason:null}]:pick(a,o);
    if(!v.P)return {state:'blocked',reason:v.reason,frame:f,storyboardSha256:a.doc.sha256,...scope()};
    const {world,...x}=v.P.rows[f-a.m.first],q=o.joints??[a.m.root];
    need(Array.isArray(q)&&q.length>=1&&q.length<=10&&new Set(q).size===q.length&&q.every(k=>id(k)&&own(world,k)),'choose 1–10 known joints');
    return structuredClone({state:x.violations.length?'blocked':'modeled',board:b,...x,joints:Object.fromEntries(q.map(k=>[k,world[k]])),
      frameSha256:digest(v.P.rows[f-a.m.first]),storyboardSha256:a.doc.sha256,...scope()});
  }
  function review(p,raw){
    const a=get(p),o=clone(raw);fields(o,['view','board','reviewFailed'],'review');
    need(o.reviewFailed===undefined||typeof o.reviewFailed==='boolean','reviewFailed must be boolean');
    const [k,v]=pick(a,o),n=o.view;need(id(n)&&a.m.viewIds.includes(n),'choose a frozen view');
    need(v.r,'refused variant has no preview geometry');
    const ok=k===a.doc.chosen;need(ok||o.reviewFailed===true,'nonselected review requires explicit reviewFailed approval');
    const {a:pic,...r}=v.r.views[n];
    need(Array.isArray(s?.images)&&s.images.length<12&&s.images.reduce((t,x)=>t+(x.data?.length??0),0)+pic.data.length<=8*1024*1024,'image attachment budget exhausted');
    s.images.push({...pic,note:ok?'AUTHOR-SUPPLIED STORYBOARD PROXY. Not game footage.':'UNCLEARED STORYBOARD VARIANT ONLY. Not game footage.'});
    return structuredClone({state:ok?'rehearsed-storyboard-review':'refused-storyboard-review',board:k,view:n,image:s.images.length,
      storyboardSha256:a.doc.sha256,...r,...scope()});
  }
  function handoff(p,raw={}){
    const a=get(p),o=clone(raw);fields(o,['fromIndex','limit'],'handoff');
    need(a.doc.chosen!==null,'the complete storyboard proof must pass before handoff');
    const v=a.cases[a.doc.chosen],all=v.fit.frames,start=int(o.fromIndex??0,0,all.length-1,'first key'),
      frames=all.slice(start,start+int(o.limit??3,1,6,'page key count'));
    const out={format:'auteur.pose-storyboard-handoff/1',state:'authored',storyboardSha256:a.doc.sha256,clock:a.m.clock,
      replayProxy:a.m.replayProxy,performanceSha256:a.doc.verification.performanceSha256,keysSha256:a.doc.verification.keysSha256,
      verification:a.doc.verification,take:{state:'authored',rig:a.m.rig,frames,totalFrames:all.length,nextIndex:start+frames.length<all.length?start+frames.length:null},...scope()};
    return structuredClone({...out,sha256:digest(out)});
  }
  return {globals:{poseStoryboard:{plan,inspect,frame,review,handoff}}};
}
