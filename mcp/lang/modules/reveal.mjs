// Orthogonal to camera-drive or render tools. Clip candidate silhouettes in
// screen space and bound which layers could actually precede the target.
import {axesFromRotation,obbCorners,toLocal} from './spatial.mjs';

const ex='const subject={min:[-.5,-.5,-.5],max:[.5,.5,.5]}; const screen={...subject,opacity:"opaque"}; '+
  'const boxes={subject,screen}; const poses=(x)=>({subject:{pos:[0,8,1]},screen:{pos:[x,4,1]}}); '+
  'const keys=[{at:0,poses:poses(0)},{at:1,poses:poses(0)},{at:2,poses:poses(3)}]; '+
  'const view={pos:[0,0,1],target:[0,8,1],fov:50}; const cameras=[{name:"wide",keys:[{at:0,...view},{at:2,...view}]}]; '+
  'const p=reveal.plan({subject:"subject",boxes,keys,cameras,beats:[{from:0,to:.7,minCovered:.9},{from:1.75,to:2,maxCovered:.1}]}); ';
export const api=[{
  name:'reveal.plan',sig:'reveal.plan({subject,boxes,keys,cameras,beats,fps=16,aspect=16/9,margin=0.05})',
  returns:'{state:"planned"|"blocked",picked,sequence?,candidates,executed:false,visibility:null}',
  required:['state','picked','candidates','executed','visibility'],
  tags:['reveal','hide','foreground','occlusion','silhouette','camera','curtain','previsualization'],
  summary:'Offline. Design a foreground hide/reveal for a moving subject that must stay framed. Give one subject and 1–3 foreground boxes with local min/max and opacity:"opaque"|"unknown", shared world pose stations {at,poses:{role:{pos,yawDeg?}}}, and 1–6 candidate linear look-at camera tracks. Timed beats set minCovered/maxCovered and minInFrame. Compare exact projected hull union where an opaque layer is wholly ahead; bound ambiguity when depths interleave or opacity is unknown. A crop is not a hide. No map, runtime, pixels, or visibility claims. See docs/reveal.md.',
  example:ex+'return p',
},{
  name:'reveal.frame',sig:'reveal.frame(plan,candidate,at)',
  returns:'{state:"predicted"|"unknown",at,inFrame,covered,layers,executed:false,visibility:null}',
  required:['state','executed','visibility'],
  tags:['reveal','occlusion','silhouette','foreground','scrub','framing'],
  summary:'Offline. Use an original reveal.plan report from this script, including blocked ones. Scrub a candidate index and time. The covered range is among the in-frame points of the subject’s projected box silhouette, not rendered visibility. Reports front, behind, interleaved or at-lens for each declared layer; no game calls.',
  example:ex+'return reveal.frame(p,0,.4)',
}];

const eps=1e-10, depthEps=1e-6, near=.05, deg=180/Math.PI;
const common={source:'supplied',executed:false,visibility:null,worldClearance:null,semanticVerdict:null};
const limits='Authored upright boxes and linear look-at camera at sampled times. Occlusion bounds concern supplied silhouettes and opacity only; do not infer the game, meshes, lighting, transparency or pixels.';
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const within=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const vec=(x,lo=-1e5,hi=1e5)=>Array.isArray(x)&&x.length===3&&Array.from(x).every(n=>within(n,lo,hi));
const role=x=>typeof x==='string'&&/^[A-Za-z][\w-]{0,31}$/.test(x)&&!(x in Object.prototype);
const lerp=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);
const degrees=(a,b)=>((b-a+180)%360+360)%360-180;
const cross=(a,b,q)=>(b[0]-a[0])*(q[1]-a[1])-(b[1]-a[1])*(q[0]-a[0]);
const clamp=n=>Math.max(0,Math.min(1,n));
const clean=n=>+n.toFixed(5);

function hull(points) {
  const sorted=[...points].sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
  const half=order=>{
    const out=[];
    for(const p of order) {
      while(out.length>=2&&cross(out.at(-2),out.at(-1),p)<=0) out.pop();
      out.push(p);
    }
    out.pop();return out;
  };
  return [...half(sorted),...half(sorted.reverse())];
}
function area(poly) {
  if(poly.length<3)return 0;
  let sum=0;
  // Fan triangulation about a true vertex avoids loss from huge screen offsets.
  for(let i=1;i<poly.length-1;i++)sum+=cross(poly[0],poly[i],poly[i+1]);
  return Math.abs(sum)*.5;
}
function intersect(poly,mask) {
  let out=poly;
  for(let j=0;j<mask.length&&out.length;j++) {
    const p=mask[j],q=mask[(j+1)%mask.length],old=out;
    out=[];
    let a=old.at(-1),da=cross(p,q,a);
    for(const b of old) {
      const db=cross(p,q,b);
      if((da>=0)!==(db>=0)) {
        const t=da/(da-db);
        out.push([a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])]);
      }
      if(db>=0)out.push(b);
      a=b;da=db;
    }
  }
  return out;
}
function union(masks) {
  // At most three convex masks. Inclusion/exclusion prevents counting an
  // intersection twice; clipping each subset keeps the geometry bounded.
  let a=0;
  function go(i,p,sign) {
    for(let j=i;j<masks.length;j++) {
      const q=p===null?masks[j]:intersect(p,masks[j]), n=area(q);
      if(n>0) {a+=sign*n;go(j+1,q,-sign);}
    }
  }
  go(0,null,1);
  return a;
}
function segment(keys,at) {
  const i=Math.min(keys.findLastIndex(k=>k.at<=at),keys.length-2),a=keys[i],b=keys[i+1];
  return {a,b,t:(at-a.at)/(b.at-a.at)};
}
function evaluate(model,camera,at) {
  const path=segment(model.keys,at),view=segment(camera.keys,at);
  const pos=lerp(view.a.pos,view.b.pos,view.t), aim=lerp(view.a.target,view.b.target,view.t);
  const [x,y,z]=aim.map((k,i)=>k-pos[i]), h=Math.hypot(x,y);
  const unknown=reason=>({state:'unknown',at,inFrame:null,covered:null,layers:[],reason});
  if(h<.001)return unknown('vertical-or-coincident-aim');
  const fov=view.a.fov+(view.b.fov-view.a.fov)*view.t;
  const ty=Math.tan(fov/(2*deg)),tx=model.aspect*ty;
  const cf={pos,...axesFromRotation([deg*Math.atan2(z,h),0,deg*Math.atan2(-x,y)])};
  const geometry=b=>{
    const a=path.a.poses[b.name],c=path.b.poses[b.name];
    const frame={pos:lerp(a.pos,c.pos,path.t),...axesFromRotation([0,0,a.yawDeg+degrees(a.yawDeg,c.yawDeg)*path.t])};
    const points=obbCorners(frame,b.min,b.max).map(p=>toLocal(cf,p));
    const depths=points.map(p=>p[1]), min=Math.min(...depths), max=Math.max(...depths);
    const poly=min>near?hull(points.map(([x0,y0,z0])=>[.5+x0/(2*y0*tx),.5-z0/(2*y0*ty)])):null;
    return {min,max,poly};
  };
  const b=geometry(model.target);
  if(b.max<=near)return {state:'predicted',at,inFrame:0,covered:null,layers:[],reason:'subject-behind-camera'};
  if(!b.poly)return unknown('subject-crosses-near-plane');
  const total=area(b.poly);
  if(total<eps)return unknown('subject-silhouette-too-small');
  const m=model.margin, screen=[[m,m],[1-m,m],[1-m,1-m],[m,1-m]];
  const inside=intersect(b.poly,screen), part=area(inside), inFrame=clamp(part/total);
  if(part<eps)return {state:'predicted',at,inFrame,covered:null,layers:[],reason:'subject-outside-frame'};
  const known=[],possible=[],layers=[];
  for(const f of model.foreground) {
    const q=geometry(f);
    let relation, overlap=null;
    if(q.max<=near)relation='behind-lens';
    else if(q.min>b.max+depthEps)relation='behind-subject';
    else if(!q.poly) {relation='crosses-near-plane';possible.push(inside);}
    else if(area(q.poly)<eps) {relation='foreground-silhouette-too-small';possible.push(inside);}
    else {
      const mask=intersect(inside,q.poly), ar=area(mask);
      overlap=clamp(ar/part);
      if(ar<=0)relation='no-silhouette-overlap';
      else if(q.max<b.min-depthEps) {
        relation='ahead';
        possible.push(mask);
        if(f.opacity==='opaque')known.push(mask);
      } else {
        relation='depth-interleaved';
        possible.push(mask);
      }
    }
    layers.push({role:f.name,relation,opacity:f.opacity,overlap});
  }
  const lower=clamp(union(known)/part),upper=Math.max(lower,clamp(union(possible)/part));
  return {state:'predicted',at,inFrame,covered:[lower,upper],layers};
}
function verdict(row,b) {
  const {inFrame,covered}=row;
  if(inFrame!==null&&inFrame<b.minInFrame-eps)return {state:'contradicted',reason:'subject-not-kept-in-frame'};
  if(!covered)return {state:'inconclusive',reason:row.reason??'coverage-unavailable'};
  const [lower,upper]=covered;
  if(upper<b.minCovered-eps)return {state:'contradicted',reason:'too-little-cover'};
  if(lower>b.maxCovered+eps)return {state:'contradicted',reason:'too-much-cover'};
  if(lower<b.minCovered-eps||upper>b.maxCovered+eps)return {state:'inconclusive',reason:'cover-bounds-straddle-requirement'};
  const slack=Math.min(inFrame-b.minInFrame,b.minCovered>0?lower-b.minCovered:1,b.maxCovered<1?b.maxCovered-upper:1);
  return {state:'sampled',slack};
}
const boundedRow=r=>({...r,at:clean(r.at),inFrame:r.inFrame===null?null:clean(r.inFrame),
  covered:r.covered?.map(clean)??null,layers:r.layers.map(x=>({...x,overlap:x.overlap===null?null:clean(x.overlap)}))});

export function install({GtaError}) {
  const memory=new WeakMap();
  const fail=why=>{throw new GtaError('reveal: '+why);};
  const need=(x,why)=>{if(!x)fail(why);};
  function shape(obj,allowed,name) {
    need(object(obj)&&Object.keys(obj).every(k=>allowed.includes(k)),'invalid '+name+' fields');
  }
  function path(rows,compile,label) {
    need(Array.isArray(rows)&&within(rows.length,2,12),label+' needs 2–12 keys');
    let previous=-Infinity;
    return Array.from(rows,(r,i)=>{
      need(within(r?.at,0,30)&&(i===0?r.at===0:r.at-previous>=.05-eps),'keys start at zero and increase at least 0.05 s');
      previous=r.at;return {...compile(r),at:r.at};
    });
  }
  function plan(input) {
    shape(input,['subject','boxes','keys','cameras','beats','fps','aspect','margin'],'plan');
    const {subject,boxes,keys,cameras,beats,fps=16,aspect=16/9,margin=.05}=input;
    need(Number.isInteger(fps)&&within(fps,4,60)&&within(aspect,.4,4)&&within(margin,0,.4),'invalid image or sample settings');
    const names=object(boxes)?Object.keys(boxes):[];
    need(within(names.length,2,4)&&names.every(role)&&names.includes(subject),'supply the subject and 1–3 named foreground boxes');
    const bodies=names.map(name=>{
      const b=boxes[name];shape(b,name===subject?['min','max']:['min','max','opacity'],'box');
      need(vec(b.min,-100,100)&&vec(b.max,-100,100)&&b.min.every((v,k)=>v<b.max[k]),'use valid local min/max boxes');
      if(name!==subject)need(['opaque','unknown'].includes(b.opacity),'declare each foreground opacity as opaque or unknown');
      return {name,min:[...b.min],max:[...b.max],opacity:b.opacity};
    });
    const scene=path(keys,k=>{
      shape(k,['at','poses'],'body key');shape(k.poses,names,'poses');
      return {poses:Object.fromEntries(names.map(name=>{
        const p=k.poses[name];shape(p,['pos','yawDeg'],'upright pose');
        const yawDeg=p.yawDeg??0;
        need(vec(p.pos)&&within(yawDeg,-360,360),'expected world position and upright yaw for each role');
        return [name,{pos:[...p.pos],yawDeg}];
      }))};
    },'scene');
    const duration=scene.at(-1).at;
    need(Array.isArray(cameras)&&within(cameras.length,1,6),'supply 1–6 candidate cameras');
    const used=new Set();
    const tracks=Array.from(cameras,c=>{
      shape(c,['name','keys'],'camera');need(role(c.name)&&!used.has(c.name),'unique safe camera names required');
      used.add(c.name);
      const points=path(c.keys,k=>{
        shape(k,['at','pos','target','fov','ease'],'camera key');
        need(vec(k.pos)&&vec(k.target)&&within(k.fov,10,130)&&(k.ease===undefined||k.ease==='linear'),
          'use explicit position, aim, vertical lens and only linear interpolation');
        return {pos:[...k.pos],target:[...k.target],fov:k.fov,ease:'linear'};
      },'camera');
      need(points.at(-1).at===duration,'all cameras must end at the scene duration');
      return {name:c.name,keys:points};
    });
    need(Array.isArray(beats)&&within(beats.length,1,6),'supply 1–6 requested beats');
    let previous=-1;
    const asks=Array.from(beats,b=>{
      shape(b,['from','to','minCovered','maxCovered','minInFrame'],'beat');
      const {from,to,minCovered=0,maxCovered=1,minInFrame=.98}=b;
      need(within(from,0,duration)&&within(to,0,duration)&&to-from>=.05-eps&&from>=previous,'beats must be ordered closed spans of at least .05 s');
      need(within(minCovered,0,1)&&within(maxCovered,minCovered,1)&&within(minInFrame,.1,1),'invalid required coverage or minimum in-frame fraction');
      previous=to;
      return {from,to,minCovered,maxCovered,minInFrame};
    });
    const model={keys:scene,tracks,aspect,margin,duration,target:bodies.find(b=>b.name===subject),foreground:bodies.filter(b=>b.name!==subject)};
    const plans=tracks.map((camera,index)=>{
      let samples=0; const rows=asks.map((b,beat)=>{
        const n=Math.max(2,Math.ceil((b.to-b.from)*fps));
        const times=[...new Set([...Array.from({length:n+1},(_,i)=>i===n?b.to:b.from+(b.to-b.from)*i/n),
          ...[...scene,...camera.keys].map(k=>k.at).filter(t=>t>b.from&&t<b.to)])].sort((a,b)=>a-b);
        samples+=times.length;
        need(samples<=360,'candidate exceeds 360 phase samples; split the shot or lower the requested sample rate');
        let firstBad=null, firstUnknown=null, lower=1, upper=0, inFrame=1, slack=1, usable=0, framed=0;
        for(const at of times) {
          const r=evaluate(model,camera,at), seen=verdict(r,b);
          if(r.inFrame!==null){framed++;inFrame=Math.min(inFrame,r.inFrame);}
          if(r.covered){usable++;lower=Math.min(lower,r.covered[0]);upper=Math.max(upper,r.covered[1]);}
          if(seen.state==='sampled')slack=Math.min(slack,seen.slack);
          else {
            const witness={at:clean(at),reason:seen.reason,inFrame:r.inFrame===null?null:clean(r.inFrame),
              covered:r.covered?.map(clean)??null};
            if(seen.state==='contradicted')firstBad??=witness;else firstUnknown??=witness;
          }
        }
        const state=firstBad?'contradicted':firstUnknown?'inconclusive':'sampled';
        return {beat,state,samples:times.length,coverageExtremes:usable?[clean(lower),clean(upper)]:null,
          minInFrame:framed?clean(inFrame):null,marginSlack:state==='sampled'?clean(slack):null,
          firstIssue:firstBad??firstUnknown};
      });
      const state=rows.some(r=>r.state==='contradicted')?'contradicted':rows.every(r=>r.state==='sampled')?'sampled':'inconclusive';
      return {index,name:camera.name,state,beats:rows};
    });
    const fit=plans.filter(p=>p.state==='sampled').sort((a,b)=>Math.min(...b.beats.map(q=>q.marginSlack))-Math.min(...a.beats.map(q=>q.marginSlack)));
    const picked=fit[0]?.index??null;
    const out={...common,state:picked===null?'blocked':'planned',picked,candidates:plans,limits};
    if(picked!==null) {
      const camera=tracks[picked];
      out.sequence={duration,tracks:[{name:'reveal_cam',kind:'camera',spline:false,
        keys:camera.keys.map(k=>({...k,pos:[...k.pos],target:[...k.target]}))}]};
    }
    // MCP pretty prints and cuts around 14k. Keep every verdict and counterexample;
    // on a dense slate omit only redundant aggregate metrics, never the chosen track.
    if (JSON.stringify(out,null,1).length>12000) {
      out.compact=true;
      for(const row of plans.flatMap(c=>c.beats)) {
        delete row.coverageExtremes;
        delete row.minInFrame;
        delete row.marginSlack;
      }
    }
    memory.set(out,model);
    return out;
  }
  function frame(receipt,candidate,at) {
    const m=memory.get(receipt);
    need(m,'use an original reveal.plan report from this script');
    need(Number.isInteger(candidate)&&within(candidate,0,m.tracks.length-1)&&within(at,0,m.duration),'unknown candidate or out-of-shot time');
    return {...common,...boundedRow(evaluate(m,m.tracks[candidate],at)),limits};
  }
  return {globals:{reveal:{plan,frame}}};
}

export const checks=[{name:'author a foreground conceal and reveal using bounded supplied silhouettes',
  code:ex+'const s=reveal.frame(p,0,.4);return p.state==="planned" && s.covered[0]>.9 && !s.executed && s.visibility===null'}];
