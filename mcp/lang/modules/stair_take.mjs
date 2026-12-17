// Fit alternating planted and moving soles of an accepted actor to an authored uneven stage.
import {isProxy} from 'node:util/types';
import {performanceDigest as digest} from './performance_bridge.mjs';
const tags=['uneven-stage blocking','character locomotion','authored footsteps','whole-foot sweep','articulated lower body','offline rehearsal'];
const example='const p=stairTake.plan(acceptedStoryAudition,authoredStairBrief); ';
export const api=[
  {name:'stairTake.plan',tags,sig:'stairTake.plan(originalStoryCastingAudition,{name,venue,range,terrain,feet,initial,moves,rootTrack,controls,proxy,limits?})',
    required:['state','reason','executed'],returns:'{state,reason,chosen,passes,attempts,verification,sha256,executed:false}',
    summary:'Offline. Rehearse alternating virtual steps over uneven supplied pads: continuously check each intended whole-shoe trajectory, then refit a real authored rig to both soles on every exact frame without replacing its untouched local channels. See docs/stair-take.md.',example:example+'return p;'},
  {name:'stairTake.inspect',tags,sig:'stairTake.inspect(originalStairTake,{attempt?})',
    required:['state','executed'],returns:'{state,reason,search,failures,stepSweeps,verification,executed:false}',
    summary:'Offline. Separate clearance refusals, bounded kinematic fitting, failed sampled rig checks, and accepted combinations. An intended shoe trajectory is not proof about the fitted rig between samples.',example:example+'return stairTake.inspect(p,{attempt:0});'},
  {name:'stairTake.frame',tags,sig:'stairTake.frame(originalStairTake,{frame,attempt?,joints?})',
    required:['state','executed'],returns:'{state,frame,clock,feet,support,root,joints,breaches,frameSha256,executed:false}',
    summary:'Offline. Read both realized whole shoes, intended pose and geometric support at a specified exact frame of the selected or explicitly requested fitted attempt.',example:example+'if(p.state!=="rehearsed")return p; return stairTake.frame(p,{frame:p.clock.firstFrame+5,joints:["heel","root"]});'},
  {name:'stairTake.review',tags,sig:'stairTake.review(originalStairTake,{frames,attempt?,reviewFailed=false})',
    required:['state','executed'],returns:'{state,image,sheetSha256,tiles,stairTakeSha256,executed:false}',
    summary:'Offline. Attach an existing PerformanceBridge proxy strip of accepted or expressly failed fitted character poses under the original supplied view. No game capture or observed collision.',example:example+'if(p.state!=="rehearsed")return p; return stairTake.review(p,{frames:[p.clock.firstFrame,p.clock.firstFrame+5]});'},
  {name:'stairTake.handoff',tags,sig:'stairTake.handoff(originalStairTake,{fromIndex?,limit?}={})',
    required:['state','executed'],returns:'{state,take,clock,sha256,performanceSha256,keysSha256,verification,executed:false}',
    summary:'Offline. Export precise paged root/local keys only after both foot tracks and all sampled rig and terrain witnesses pass. Keeps intent-only continuous clearance separate. No animation dispatch.',example:example+'if(p.state!=="rehearsed")return p; return stairTake.handoff(p,{limit:2});'}
];
const R=Math.PI/180,E=1e-8,I=[0,0,0,1],ax=[[1,0,0],[0,1,0],[0,0,1]],sides=['left','right'];
const key=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,30}$/i.test(x)&&!(x in Object.prototype)&&x!=='then',
  obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x),own=(x,k)=>Object.hasOwn(x,k),ids=x=>Object.keys(x).sort();
const plus=(a,b)=>a.map((v,i)=>v+b[i]),sub=(a,b)=>a.map((v,i)=>v-b[i]),mul=(a,n)=>a.map(v=>v*n),
  dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0),norm=x=>Math.hypot(...x),unit=x=>mul(x,1/norm(x)),
  mix=(a,b,u)=>plus(a,mul(sub(b,a),u)),clip=(v,a,b)=>Math.max(a,Math.min(v,b)),r=x=>Math.round(x*1e8)/1e8||0;
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const directionError=(a,b)=>Math.atan2(norm(cross(a,b)),dot(a,b))/R;
const qDiff=(a,b)=>Math.min(norm(sub(unit(a),unit(b))),norm(plus(unit(a),unit(b))));
const qAngle=(a,b)=>4*Math.asin(Math.min(1,qDiff(a,b)/2))/R;
function qRotate(q0,p){const q=unit(q0),u=q.slice(0,3),t=mul(cross(u,p),2);return plus(plus(p,mul(t,q[3])),cross(u,t));}
function qMul([a,b,c,d],[x,y,z,t]){
  return [d*x+a*t+b*z-c*y,d*y-a*z+b*t+c*x,d*z+a*y-b*x+c*t,d*t-a*x-b*y-c*z];
}
function sourceWorld(rig,root,local){
  const tree={};
  function at(k){
    if(own(tree,k))return tree[k];
    const j=rig[k],p=j.parent===null?null:at(j.parent),q=unit(qMul(j.restQuat??I,local[k]));
    return tree[k]={position:p?plus(p.position,qRotate(p.quat,j.offset)):root,quat:p?unit(qMul(p.quat,q)):q};
  }
  for(const k of ids(rig))at(k);
  return tree;
}
function qMix(a0,b0,f){
  const a=unit(a0),b1=unit(b0),d=dot(a,b1),b=d<0?mul(b1,-1):b1,c=Math.abs(d);
  if(c<1e-9)return null;
  if(c>1-1e-13)return unit(mix(a,b,f));
  const w=Math.acos(clip(c,-1,1));return unit(plus(mul(a,Math.sin((1-f)*w)),mul(b,Math.sin(f*w))));
}
function shoeAxes(yaw,pitch){
  const c=Math.cos(yaw*R),s=Math.sin(yaw*R),p=Math.cos(pitch*R),t=Math.sin(pitch*R);
  return [[c*p,s*p,t],[-s,c,0],[-c*t,-s*t,p]];
}
const corners=(centre,A,half,L)=>[-1,1].flatMap(a=>[-1,1].flatMap(b=>L.map(c=>
  plus(centre,plus(plus(mul(A[0],a*half[0]),mul(A[1],b*half[1])),mul(A[2],c*half[2]))))));
function boxFromCorners(a){
  return {min:ax.map((_,i)=>Math.min(...a.map(v=>v[i]))),max:ax.map((_,i)=>Math.max(...a.map(v=>v[i])))};
}
function foot(sole,A,half){
  const centre=plus(sole,mul(A[2],half[2]));
  return {sole,centre,A,half,soleCorners:corners(centre,A,half,[-1]),vertices:corners(centre,A,half,[-1,1])};
}
// Independent separating-axis implementation: project all vertices, not
// the intended sweep's centre/radius formula. Negative means intersection.
export function authoredSolidGap(a,b){
  const axes=[...a.A,...b.A,...a.A.flatMap(v=>b.A.map(w=>cross(v,w)))];
  let best=-Infinity;
  for(const u of axes){
    if(norm(u)<1e-10)continue;
    const A=unit(u),p=a.vertices.map(x=>dot(A,x)),q=b.vertices.map(x=>dot(A,x));
    best=Math.max(best,Math.min(...p)-Math.max(...q),Math.min(...q)-Math.max(...p));
  }
  return best;
}
function solid(v){
  const c=mix(v.min,v.max,.5),h=mul(sub(v.max,v.min),.5);return {A:ax,vertices:corners(c,ax,h,[-1,1])};
}
function unfreeze(f,track){
  const i=track.findIndex(x=>x[0]>=f);
  if(i===0||track[i][0]===f)return track[i][1];
  const a=track[i-1],b=track[i];return mix(a[1],b[1],(f-a[0])/(b[0]-a[0]));
}
const scope=()=>({source:'supplied-offline-stair-take',executed:false,visualConfirmed:null,runtimeContact:null,worldClearance:null,
  physicalStability:null,realizedBetweenFrames:null,inheritedStoryAuthority:false});
export function install({globals,s,GtaError}){
  const plans=new WeakMap(),fail=x=>{throw new GtaError('stairTake: '+x);},need=(x,y)=>{if(!x)fail(y);};
  function clone(x,d=0,b={left:30000}){
    need(--b.left>=0&&d<=12,'brief exceeds inert data limits');
    if(x===null||typeof x==='boolean'||typeof x==='string'&&x.length<=1000||typeof x==='number'&&Number.isFinite(x))return x;
    need(obj(x)||Array.isArray(x),'inert brief required');
    need(!isProxy(x)&&!Object.getOwnPropertySymbols(x).length,'brief accessors and proxies are not data');
    const D=Object.getOwnPropertyDescriptors(x);
    if(Array.isArray(x)){
      need(x.length<=100&&Object.keys(D).length===x.length+1,'bounded dense array required');
      return Array.from({length:x.length},(_,i)=>{need(D[i]&&own(D[i],'value'),'array accessor or gap');return clone(D[i].value,d+1,b);});
    }
    const p=Object.getPrototypeOf(x);need(p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null,'plain authored object required');
    const out=Object.create(null);
    for(const [k,v] of Object.entries(D)){need(key(k)&&own(v,'value'),'non-data field '+k);out[k]=clone(v.value,d+1,b);}
    return out;
  }
  function fields(x,a,label){need(obj(x)&&ids(x).every(k=>a.includes(k)),'unexpected '+label+' fields');}
  function num(v,a,b,label){need(Number.isFinite(v)&&v>=a&&v<=b,'invalid '+label);return v;}
  function int(v,a,b,label){need(Number.isInteger(v),'integer '+label+' required');return num(v,a,b,label);}
  function tuple(p,n,a,b,label){need(Array.isArray(p)&&p.length===n,'invalid '+label);return p.map(v=>num(v,a,b,label));}
  function span(p,a,b,n,label){
    need(Array.isArray(p)&&p.length===2,'range required for '+label);
    const f=int(p[0],a,b-n,label),t=int(p[1],f+n,b,label);return [f,t];
  }
  const time=(m,f)=>(f-m.first)*m.den/m.num;
  function parse(q,h){
    const c=h.performance.clock,G=h.retargetedKeys.rig,names=ids(G),root=names.find(k=>G[k].parent===null);
    fields(q,['name','venue','range','terrain','feet','initial','moves','rootTrack','controls','proxy','limits'],'brief');
    need(typeof q.name==='string'&&q.name.length>=1&&q.name.length<=54&&q.name.trim()===q.name&&!/[\p{Cc}\p{Cs}]/u.test(q.name)&&key(q.venue),'named brief and venue required');
    const [first,end]=span(q.range,c.firstFrame,c.endFrame,10,'editorial');
    need(end-first<=54&&names.length<=18,'use at most 54 exact frames on a 2–18 joint rig');
    need(obj(q.terrain)&&ids(q.terrain).length>=1&&ids(q.terrain).length<=13&&!own(q.terrain,'partner_sole'),'supply 1–13 named stage boxes; partner_sole is reserved');
    const T=Object.fromEntries(ids(q.terrain).map(k=>{
      const a=q.terrain[k];fields(a,['min','max'],'box '+k);const p=tuple(a.min,3,-250,250,'terrain min'),v=tuple(a.max,3,-250,250,'terrain max');
      need(p.every((x,i)=>v[i]-x>.002),'positive stage box volume required');return [k,{min:p,max:v}];
    })),boxes=Object.fromEntries(ids(T).map(k=>[k,solid(T[k])]));
    fields(q.feet,sides,'feet');
    const F=Object.fromEntries(sides.map(k=>{
      const f=q.feet[k];fields(f,['joint','offset','halfM','maxSpeedMps','maxYawRateDegPerS','maxPitchRateDegPerS'],k+' foot');
      need(key(f.joint)&&own(G,f.joint)&&f.joint!==root,'foot needs a known descendant joint');
      return [k,{joint:f.joint,offset:tuple(f.offset??[0,0,0],3,-.25,.25,'sole local offset'),
        shoe:{halfM:tuple(f.halfM,3,.008,.28,'shoe half size'),maxSpeedMps:num(f.maxSpeedMps??7,.15,9,'target shoe speed'),
          maxYawRateDegPerS:num(f.maxYawRateDegPerS??200,5,540,'shoe yaw rate'),maxPitchRateDegPerS:num(f.maxPitchRateDegPerS??180,5,540,'shoe pitch rate')}}];
    }));
    need(F.left.joint!==F.right.joint,'independent sole joints required');
    const chain=k=>{const a=[];while(k!==null){a.push(k);k=G[k].parent;}return a;};
    const chains=Object.fromEntries(sides.map(k=>[k,chain(F[k].joint)]));
    need(obj(q.controls)&&ids(q.controls).length>=2&&ids(q.controls).length<=12,'supply explicit released lower-limb axes');
    const K=structuredClone(G),controls=ids(q.controls);
    for(const k of controls){
      need(sides.filter(s=>chains[s].includes(k)).length===1,'released controls must be exclusive to one leg: '+k);
      const degrees=q.controls[k];need(Array.isArray(degrees)&&degrees.length>=1&&degrees.length<=3,'leg joint needs 1–3 released axes');
      K[k].axes=degrees.map(d=>{
        fields(d,['axis','minDeg','maxDeg','preferDeg'],'released axis');
        const a=tuple(d.axis,3,-2,2,'joint local axis');need(norm(a)>.01,'nonzero joint axis required');
        const lo=num(d.minDeg,-165,165,'minimum correction angle'),hi=num(d.maxDeg,lo,165,'maximum correction angle');
        return {axis:unit(a),minDeg:lo,maxDeg:hi,preferDeg:num(d.preferDeg??clip(0,lo,hi),lo,hi,'preferred correction')};
      });
    }
    need(sides.every(s=>controls.some(k=>chains[s].includes(k)))&&controls.reduce((acc,k)=>acc+K[k].axes.length,0)<=24,'both legs need authorized axes within the 24-axis budget');
    const L=q.limits??{};fields(L,['intendedGapM','realizedGapM','penetrationM','edgeM','poseM','angleDeg','maxRootShiftM','maxRootSpeedMps','jointRateDegS','combinations'],'rehearsal limits');
    const limits={intended:num(L.intendedGapM??.025,.001,.12,'target shoe separating gap'),
      actual:num(L.realizedGapM??.003,0,.08,'actual solid separating gap'),penetration:num(L.penetrationM??.002,0,.012,'permitted target pad penetration tolerance'),
      edge:num(L.edgeM??.012,.003,.08,'whole sole pad inset'),pose:num(L.poseM??.005,.001,.03,'sampled sole placement error'),
      angle:num(L.angleDeg??2,.2,8,'sole forward and normal error'),
      root:num(L.maxRootShiftM??1,.05,1.8,'authorized root displacement'),speed:num(L.maxRootSpeedMps??3,.1,8,'sampled root speed'),
      jointRate:num(L.jointRateDegS??1200,5,2200,'sampled local angular rate'),combos:int(L.combinations??9,1,15,'joint search limits')};
    need(limits.intended>=limits.actual,'desired path clearance cannot be less than the sampled actual requirement');
    function mark(a){
      fields(a,['pad','xy','yawDeg'],'support mark');need(key(a.pad)&&own(T,a.pad),'support mark needs a supplied pad');
      return {pad:a.pad,xy:tuple(a.xy,2,-250,250,'world mark'),yawDeg:num(a.yawDeg??0,-360,360,'world toe yaw')};
    }
    fields(q.initial,sides,'initial support');
    const initial=Object.fromEntries(sides.map(k=>[k,mark(q.initial[k])])),current={...initial};
    need(Array.isArray(q.moves)&&q.moves.length>=1&&q.moves.length<=4,'provide one to four alternating steps');
    const moveIDs=[];
    const moves=q.moves.map((a,i)=>{
      fields(a,['id','foot','fromFrame','landFrame','to','takes'],'step');
      need(key(a.id)&&!moveIDs.includes(a.id.toLowerCase())&&sides.includes(a.foot)&&(!i||a.foot!==q.moves[i-1].foot),'steps must have unique names and alternate feet');
      moveIDs.push(a.id.toLowerCase());
      const f=int(a.fromFrame,i?q.moves[i-1].landFrame+1:first,end-2,'first takeoff frame'),t=int(a.landFrame,f+1,end-1,'landing frame'),
        d=(t-f)*c.den/c.num;
      need(d>=.35&&d<=12,'intended sweep must span at least 0.35 seconds');
      const from=current[a.foot],to=mark(a.to),other=sides.find(k=>k!==a.foot),stay=current[other];
      need(Array.isArray(a.takes)&&a.takes.length>=1&&a.takes.length<=4,'authorize 1–4 swing alternatives per step');
      const used=[],takes=a.takes.map(v=>{
        fields(v,['id','liftM','liftFrames','dropFrames','pitchDeg','viaXY'],'swing option');
        need(key(v.id)&&!used.includes(v.id.toLowerCase()),'unique swing option ID required');used.push(v.id.toLowerCase());
        const liftS=int(v.liftFrames,1,t-f-1,'lift frames')*c.den/c.num,dropS=int(v.dropFrames,1,t-f-1,'landing frames')*c.den/c.num;
        need(liftS>=.06-E&&dropS>=.06-E&&d-liftS-dropS>=.10-E,'swing needs 0.06s lift/land and 0.1s travel');
        return {id:v.id,liftM:num(v.liftM,.012,1.8,'shoe lift'),liftS,dropS,pitchDeg:num(v.pitchDeg??0,-42,42,'peak target toe pitch'),
          ...(v.viaXY===undefined?{}:{viaXY:tuple(v.viaXY,2,-250,250,'swing waypoint')})};
      });
      need(to.pad!==from.pad||norm(sub(to.xy,from.xy))>=.05||Math.abs(to.yawDeg-from.yawDeg)>=5,'avoid steps whose support mark does not change');
      current[a.foot]=to;return {id:a.id,foot:a.foot,from,to,other,stay,f,t,d,takes};
    });
    need(Array.isArray(q.rootTrack)&&q.rootTrack.length>=2&&q.rootTrack.length<=18,'two to eighteen authored pelvis keys required');
    const track=q.rootTrack.map((a,i)=>{
      need(Array.isArray(a)&&a.length===2,'pelvis keys need frame and position');
      const f=int(a[0],i?q.rootTrack[i-1][0]+1:first,end-1,'pelvis key frame');
      return [f,tuple(a[1],3,-250,250,'pelvis world target')];
    });
    need(track[0][0]===first&&track.at(-1)[0]===end-1,'pelvis keys must cover the entire rehearsal');
    return {q,clock:{fps:c.fps,frames:end-first,firstFrame:first,sourceStartS:0},source:c,first,end,root,names,rig:G,K,controls,F,T,boxes,
      moves,initial,track,limits,num:c.num,den:c.den};
  }
  function stationary(m,k,s){
    const A=shoeAxes(s.yawDeg,0),P=foot([...s.xy,m.T[s.pad].max[2]],A,m.F[k].shoe.halfM);
    return {...P,phase:'held',support:s.pad,touchPad:s.pad,step:null};
  }
  function prepare(m){
    const S=globals.soleTransfer,byStep=[];
    for(const v of m.moves){
      // A conservative stationary shoe volume is an independent modeled
      // blocker for the airborne shoe, even if the two use the same pad.
      const partner=stationary(m,v.other,v.stay),terrain={...m.T,partner_sole:boxFromCorners(partner.vertices)},t=[];
      for(const k of v.takes){
        const p=S.plan({durationS:v.d,terrain,from:v.from,to:v.to,shoe:m.F[v.foot].shoe,takes:[k],
          clearanceM:m.limits.intended,edgeM:m.limits.edge});
        t.push({k,p,test:{step:v.id,take:k.id,state:p.state,reason:p.reason??null,
          blockingWitness:p.reasons?.[0]??null,search:p.search}});
      }
      byStep.push({v,t});
    }
    return byStep;
  }
  function baseline(m,p,h){
    const C=globals.storyCasting,frames=[...h.retargetedKeys.frames];let next=h.retargetedKeys.nextIndex;
    while(next!==null){const x=C.handoff(p,{venue:h.venue,fromIndex:next,limit:6});
      need(x.recheckSha256===h.recheckSha256&&x.performance.sha256===h.performance.sha256,'source custody changed between key pages');
      frames.push(...x.retargetedKeys.frames);next=x.retargetedKeys.nextIndex;}
    need(frames.length===h.retargetedKeys.totalFrames,'need all original performer key pages');
    const out=[];
    for(let f=m.first;f<m.end;f++){
      const c=m.source,S=c.sourceStartS+(f-c.firstFrame)*m.den/m.num,xi=frames.findIndex(x=>x.atS>=S-E),b=frames[xi];
      need(xi>=0,'original rehearsal coverage expired');
      const a=xi===0||Math.abs(b.atS-S)<=E?b:frames[xi-1],u=a===b?0:(S-a.atS)/(b.atS-a.atS),
        rotations=Object.fromEntries(m.names.map(k=>[k,u===0?unit(a.rotations[k]??I):qMix(a.rotations[k]??I,b.rotations[k]??I,u)]));
      need(!Object.values(rotations).includes(null),'original local sample has an ambiguous half-turn');
      const w=C.motion(p,{take:h.take,venue:h.venue,frame:f,joints:m.names});
      need(w.state==='modeled'&&w.comparisonState==='rechecked'&&w.recheckSha256===h.recheckSha256&&w.frame===f&&
        w.clock.editorial.timeNumerator===f*m.den&&w.clock.editorial.timeDenominator===m.num,'original source lost exact frame custody');
      const from=mix(a.root,b.root,u),world=sourceWorld(m.rig,from,rotations);
      need(m.names.every(j=>norm(sub(world[j].position,w.joints[j].position))<=4e-7&&qDiff(world[j].quat,w.joints[j].quatXYZW)<=4e-7),
        'independent reconstruction disagrees with original source rig at frame '+f);
      out.push({f,from,rotations,poseSha256:w.replayPoseSha256});
    }
    return out;
  }
  function intent(m,passes,f){
    const marks={...m.initial};
    const out={};
    for(const [i,v] of m.moves.entries()){
      if(f>=v.t){marks[v.foot]=v.to;continue;}
      if(f<=v.f)break;
      const t=globals.soleTransfer.at(passes[i].p,Math.min(v.d,(f-v.f)*m.den/m.num)),
        b=mul(t.soleCorners.reduce((a,x)=>plus(a,x),[0,0,0]),.25),A=shoeAxes(t.yawDeg,t.pitchDeg);
      out[v.foot]={...foot(b,A,m.F[v.foot].shoe.halfM),phase:t.phase,support:null,step:v.id,
        touchPad:t.phase==='lift'?v.from.pad:t.phase==='land'?v.to.pad:null};
      break;
    }
    for(const k of sides)if(!out[k])out[k]=stationary(m,k,marks[k]);
    return out;
  }
  function pins(m,g){
    return sides.flatMap(k=>{
      const f=m.F[k],t=g[k],pos=m.limits.pose*.7,angle=m.limits.angle*.7;
      return [{id:k+'_toe',joint:f.joint,offset:f.offset,position:t.sole,positionM:pos,localDirection:ax[0],toward:t.A[0],angleDeg:angle},
        {id:k+'_normal',joint:f.joint,localDirection:ax[2],toward:t.A[2],angleDeg:angle}];
    });
  }
  function fit(m,A,passes){
    const P=globals.posePins,rows=A.map(a=>({a,target:intent(m,passes,a.f),root:unfreeze(a.f,m.track)}));
    const b=rows.find(q=>norm(sub(q.a.from,q.root))>m.limits.root+E);
    if(b)return {reason:'root-path-exceeds-exclusive-edit',failures:[{frame:b.a.f,displacementM:r(norm(sub(b.a.from,b.root))),allowed:m.limits.root}]};
    const fitted=[],issues=[];
    for(let start=0;start<rows.length;start+=10){
      const batch=rows.slice(start,start+10),h=P.rehearse({rig:m.K,frames:batch.map(u=>({atS:time(m,u.a.f),root:u.root,rotations:u.a.rotations,pins:pins(m,u.target)})),
        starts:4,iterations:76,budget:4000});
      if(h.state!=='planned'){
        for(const [i,v] of h.frames.entries())if(v.state!=='planned'){
          issues.push({...v,frame:batch[i].a.f,code:'simultaneous-two-foot-pins-refused'});
        }
        // Never hand off failed solve seeds. They also cannot become picture proof.
        return {reason:'articulated-two-foot-refit-refused',failures:issues.slice(0,8)};
      }
      let j=0;
      do{const t=P.keys(h,{fromIndex:j,limit:5});fitted.push(...t.frames);j=t.nextIndex;}while(j!==null);
    }
    need(fitted.length===rows.length,'incomplete exact articulated result');
    return {rows,fitted};
  }
  function audit(m,a,p){
    const P=globals.performanceBridge,angleLimit=m.limits.angle,poses=[],failures=[];
    const counts={exactFrames:0,continuousIntendedSweeps:m.moves.length,shoeFrames:0,plantedFrames:0,airborneFrames:0,
      soleTerrainChecks:0,wholeSoleInsideChecks:0,partnerSolidChecks:0,frozenLocalReads:0,releasedRateReads:0};
    for(const [i,b] of a.rows.entries()){
      const f=b.a.f,k=a.fitted[i],prior=a.fitted[i-1],t=b.target,Read=P.frame(p,f,{joints:m.names}),observations={},breaches=[];
      need(Read.state==='modeled'&&Read.frame===f&&Read.clock.editorial.timeNumerator===f*m.den&&
        Read.clock.editorial.timeDenominator===m.num,'portable playback lost exact sample coordinates');
      counts.exactFrames++;
      const bad=(code,bits)=>breaches.push({frame:f,code,...bits});
      if(norm(sub(k.root,Read.joints[m.root].position))>3e-7||norm(sub(k.root,b.root))>3e-7)bad('portable-pelvis-drift',{});
      if(prior){
        const mps=norm(sub(k.root,prior.root))*m.num/m.den;if(mps>m.limits.speed+E)bad('pelvis-rate',{sampledMps:r(mps),limit:m.limits.speed});
      }
      for(const n of m.names){
        if(!m.controls.includes(n)){
          counts.frozenLocalReads++;
          if(qDiff(k.rotations[n],b.a.rotations[n])>4e-7)bad('frozen-channel-drift',{joint:n});
        }else if(prior){
          counts.releasedRateReads++;
          const v=qAngle(k.rotations[n],prior.rotations[n])*m.num/m.den;
          if(v>m.limits.jointRate+E)bad('sampled-released-joint-rate',{joint:n,degS:r(v),limit:m.limits.jointRate});
        }
      }
      const realized={};
      for(const n of sides){
        const H=m.F[n],W=Read.joints[H.joint],A=ax.map(u=>qRotate(W.quatXYZW,u)),
          x=foot(plus(W.position,qRotate(W.quatXYZW,H.offset)),A,H.shoe.halfM);
        realized[n]=x;
        const want=t[n],d=norm(sub(x.sole,want.sole)),y=directionError(A[0],want.A[0]),z=directionError(A[2],want.A[2]);
        counts.shoeFrames++;if(want.support)counts.plantedFrames++;else counts.airborneFrames++;
        if(d>m.limits.pose+E||Math.max(y,z)>angleLimit+E)bad('realized-sole-misses-target',{foot:n,positionErrorM:r(d),toeErrorDeg:r(y),normalErrorDeg:r(z)});
        const gaps=ids(m.boxes).map(box=>{
          counts.soleTerrainChecks++;
          const gap=authoredSolidGap(x,m.boxes[box]),wantGap=box===want.touchPad?-m.limits.penetration:m.limits.actual;
          if(gap+E<wantGap)bad('sampled-shoe-vs-terrain',{foot:n,box,signedSeparationM:r(gap),requiredM:wantGap});
          return {box,signedSeparationM:r(gap)};
        }).sort((a,b)=>a.signedSeparationM-b.signedSeparationM);
        if(want.support){
          const box=m.T[want.support];
          for(const pt of x.soleCorners){
            counts.wholeSoleInsideChecks++;
            const v=Math.min(pt[0]-box.min[0],box.max[0]-pt[0],pt[1]-box.min[1],box.max[1]-pt[1]);
            if(v+E<m.limits.edge||Math.abs(pt[2]-box.max[2])>m.limits.pose+E)bad('planted-sole-corner-outside-pad',{
              foot:n,box:want.support,corner:pt.map(r),insetM:r(v),heightErrorM:r(Math.abs(pt[2]-box.max[2]))});
          }
        }
        observations[n]={phase:want.phase,step:want.step,designatedPad:want.support,desiredSole:want.sole.map(r),realizedSole:x.sole.map(r),
          soleCorners:x.soleCorners.map(p=>p.map(r)),toeErrorDeg:r(y),normalErrorDeg:r(z),positionErrorM:r(d),nearestTerrain:gaps[0]};
      }
      const gap=authoredSolidGap(realized.left,realized.right);counts.partnerSolidChecks++;
      if(gap+E<m.limits.actual)bad('sampled-shoes-intersect',{signedSeparationM:r(gap),requiredM:m.limits.actual});
      failures.push(...breaches);
      const q={frame:f,clock:Read.clock,feet:observations,support:sides.filter(k=>t[k].support),root:k.root,
        sampledShoeGapM:r(gap),originalPoseSha256:b.a.poseSha256,poseSha256:Read.poseSha256,breaches:breaches.slice(0,12)};
      poses.push({...q,joints:Read.joints,frameSha256:digest(q)});
    }
    return {poses,failures,counts};
  }
  function plan(p,raw){
    const q=clone(raw),C=globals.storyCasting,H=C.handoff(p,{venue:q.venue,limit:6}),m=parse(q,H),by=prepare(m),
      passes=by.flatMap(x=>x.t.map(v=>v.test)),fitRecords=[],attempts=[];
    const deck=by.map(x=>x.t.filter(v=>v.p.state==='planned')),stepBlock=deck.findIndex(v=>!v.length);
    let chosen=null,budgetHit=false,plannedCombinations=0;
    if(stepBlock<0){
      const A=baseline(m,p,H), selected=[];
      function search(i){
        if(i<deck.length){
          for(const choice of deck[i]){
            selected.push(choice);search(i+1);selected.pop();
            if(chosen!==null||budgetHit)return;
          }
          return;
        }
        if(plannedCombinations>=m.limits.combos){budgetHit=true;return;}
        plannedCombinations++;
        const actor=fit(m,A,selected),at=attempts.length,choices=selected.map(x=>x.k.id);
        if(!actor.fitted){
          attempts.push({attempt:at,choices,state:'blocked',reason:actor.reason,failures:actor.failures});
          fitRecords.push(null);return;
        }
        const P=globals.performanceBridge,portable=P.plan({name:m.q.name,clock:m.clock,take:{rig:m.rig,frames:actor.fitted},proxy:q.proxy});
        need(portable.state==='planned','exact authored keys could not be independently rebuilt');
        const result=audit(m,actor,portable),ok=!result.failures.length;
        attempts.push({attempt:at,choices,state:ok?'rehearsed':'blocked',reason:ok?null:'realized-pose-audit-refused',
          failures:result.failures.slice(0,10),failureCount:result.failures.length});
        fitRecords.push({portable,actor,result});
        if(ok)chosen=at;
      }
      search(0);
    }
    const A=chosen===null?null:fitRecords[chosen],
      reason=A?null:stepBlock>=0?'step-without-continuous-intent-clearance':budgetHit?'combination-search-budget':'no-authorized-articulated-take-passed',
      auditSummary=A?{counts:A.result.counts,frameEvidenceSha256:digest(A.result.poses.map(x=>x.frameSha256)),
        poseStreamSha256:digest(A.result.poses.map(x=>x.poseSha256)),keysSha256:digest(A.actor.fitted),
        performanceSha256:A.portable.package.sha256,expectedContinuousScope:'intended-whole-shoe-trajectories-only'}:null;
    const receipt={format:'auteur.stair-take/1',state:A?'rehearsed':'blocked',reason,chosen,clock:m.clock,
      stepBlock:stepBlock>=0?m.moves[stepBlock].id:null,authoringSha256:digest(q),originalPerformanceSha256:H.performance.sha256,
      passes:passes.map(t=>({step:t.step,take:t.take,state:t.state,reason:t.reason})),
      attempts:attempts.map(a=>({attempt:a.attempt,choices:a.choices,state:a.state,reason:a.reason})),
      search:{plannedCombinations,budgetHit},verification:auditSummary,...scope()};
    receipt.sha256=digest(receipt);
    const res=structuredClone(receipt);plans.set(res,{m,receipt,passes,attempts,fitRecords});return res;
  }
  function get(p){const a=plans.get(p);need(a,'original StairTake plan required in this invocation');return a;}
  function select(a,i){
    if(!a.attempts.length){need(i===undefined,'no articulated attempt was safe to start');return null;}
    return int(i??a.receipt.chosen??0,0,a.attempts.length-1,'attempt index');
  }
  function inspect(p,raw={}){
    const a=get(p),o=clone(raw);fields(o,['attempt'],'inspection');const i=select(a,o.attempt);
    return structuredClone({state:i===null?a.receipt.state:a.attempts[i].state,reason:i===null?a.receipt.reason:a.attempts[i].reason,
      attempt:i,failures:i===null?[]:a.attempts[i].failures,stepSweeps:a.passes.slice(0,16),search:a.receipt.search,
      verification:a.fitRecords[i]?.result.counts??null,stairTakeSha256:a.receipt.sha256,...scope()});
  }
  function frame(p,raw){
    const a=get(p),o=clone(raw);fields(o,['frame','attempt','joints'],'frame display');
    const i=select(a,o.attempt),f=int(o.frame,a.m.first,a.m.end-1,'frame'),X=a.fitRecords[i];
    if(!X)return {state:'blocked',reason:a.attempts[i]?.reason??a.receipt.reason,frame:f,stairTakeSha256:a.receipt.sha256,...scope()};
    const {joints,...v}=X.result.poses[f-a.m.first],q=o.joints??[a.m.root,...sides.map(k=>a.m.F[k].joint)];
    need(Array.isArray(q)&&q.length>=1&&q.length<=10&&new Set(q).size===q.length&&q.every(k=>key(k)&&own(joints,k)),'choose 1–10 known joints');
    return structuredClone({state:v.breaches.length?'blocked':'modeled',...v,joints:Object.fromEntries(q.map(k=>[k,joints[k]])),
      stairTakeSha256:a.receipt.sha256,...scope()});
  }
  function review(p,raw){
    const a=get(p),o=clone(raw);fields(o,['frames','attempt','reviewFailed'],'review');
    need(o.reviewFailed===undefined||typeof o.reviewFailed==='boolean','reviewFailed must be boolean');
    const i=select(a,o.attempt),X=a.fitRecords[i],ok=i!==null&&i===a.receipt.chosen;
    need(X,'this refusal has no successfully fitted proxy geometry');
    need(ok||o.reviewFailed===true,'nonselected review requires explicit reviewFailed approval');
    const v=globals.performanceBridge.sheet(X.portable,{frames:o.frames});
    need(v.state==='proxy-reviewed'&&s.images[v.image-1]?.via==='supplied-proxy','scoped modeled sheet required');
    if(!ok)s.images[v.image-1].note='FAILED STAIR REHEARSAL ONLY. Supplied geometry, not game capture.';
    return {...v,state:ok?'rehearsed-stair-review':'refused-stair-review',stairTakeSha256:a.receipt.sha256,...scope()};
  }
  function handoff(p,raw={}){
    const a=get(p),o=clone(raw);fields(o,['fromIndex','limit'],'handoff');
    need(a.receipt.chosen!==null,'the complete authored staircase take must pass before handoff');
    const X=a.fitRecords[a.receipt.chosen],all=X.actor.fitted,start=int(o.fromIndex??0,0,all.length-1,'first key'),
      frames=all.slice(start,start+int(o.limit??3,1,6,'page key count'));
    const out={format:'auteur.stair-take-handoff/1',state:'authored',stairTakeSha256:a.receipt.sha256,clock:a.m.clock,
      performanceSha256:a.receipt.verification.performanceSha256,keysSha256:a.receipt.verification.keysSha256,
      verification:a.receipt.verification,take:{state:'authored',rig:a.m.rig,frames,totalFrames:all.length,nextIndex:start+frames.length<all.length?start+frames.length:null},...scope()};
    return structuredClone({...out,sha256:digest(out)});
  }
  return {globals:{stairTake:{plan,inspect,frame,review,handoff}}};
}
