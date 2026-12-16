// Author virtual local skeletal blends and inspect the resulting world
// chain. This is not a game bone API, installed asset or native animator.
import {isProxy} from 'node:util/types';

const tags=['pose layers','additive gesture','upper body','partial-body mask','joint hierarchy','protect a planted limb'];
const example='const lift={id:"wave",mode:"add",window:[160,360,760,960],joints:{upper:{keys:[[160,[0,0,40]],[960,[0,0,40]]]}}};\n'+
  'const handLift={id:"wave",mode:"add",window:[160,360,760,960],joints:{fore:{keys:[[160,[0,0,40]],[960,[0,0,40]]]}}};\n'+
  'const p=poseLayers.plan({durationMs:1200,joints:{root:{offset:[0,0,0]},\n'+
  ' upper:{parent:"root",offset:[0,0,1]}, fore:{parent:"upper",offset:[.4,0,0]},\n'+
  ' tip:{parent:"fore",offset:[.35,0,0]}},\n'+
  ' guards:[{id:"keep-elbow",joint:"fore",fromMs:200,toMs:950,maxShiftM:.02}],\n'+
  ' candidates:[{id:"broad",layers:[lift]},{id:"small",layers:[handLift]}]});';
const flags={source:'provided',executed:false,visualConfirmed:null,runtimePose:null};
export const api=[{
  name:'poseLayers.plan',tags,
  sig:'poseLayers.plan({durationMs,joints,body?,base?,candidates,guards?,limits?,stepMs?})',
  returns:'{state:"planned"|"blocked"|"inconclusive",picked?,alternatives,source,executed:false,runtimePose:null,visualConfirmed:null}',
  required:['state','source','alternatives','runtimePose'],
  summary:'Offline. Evaluate ordered additive and override pose layers on a supplied joint hierarchy, including parent motion of guarded descendants. Screen only explicit modeled samples for guarded world drift, local rotation and rate. No native layers, bones, skinning, animation or observed contact. See docs/pose-layers.md.',
  example:example+'\nreturn p',
},{
  name:'poseLayers.at',tags,
  sig:'poseLayers.at(originalPlan,atMs,selection?)',
  returns:'{state:"modeled"|"inconclusive",atMs,sampledInPlan?,joints?,weights?,source,executed:false,runtimePose:null}',
  required:['state','atMs','source','runtimePose'],
  summary:'Offline. Evaluate authored quaternion composition and parent-relative offsets at a rehearsal clock coordinate. A scrub outside the checked sample list is not a new verification or measured pose.',
  example:example+'\nreturn p.state==="planned"?poseLayers.at(p,420,["fore","tip"]):p',
}];
export const checks=[{name:'poseLayers: protect an elbow even when the broad layer only touches its parent',
  code:example+'\nreturn p.state==="planned"&&p.picked==="small"&&p.alternatives[0].witness.kind==="guard-position";'}];

const RAD=Math.PI/180,DEG=1/RAD,EPS=1e-8;
const n=(x,lo,hi)=>Number.isFinite(x)&&x>=lo&&x<=hi;
const whole=(x,lo,hi)=>Number.isInteger(x)&&n(x,lo,hi);
const id=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,23}$/i.test(x)&&!(x in Object.prototype)&&x!=='then';
const list=(x,n,m)=>Array.isArray(x)&&x.length>=n&&x.length<=m;
const vec=(x,k,lo,hi)=>list(x,k,k)&&x.every(v=>n(v,lo,hi));
const add=(a,b)=>a.map((v,i)=>v+b[i]),sub=(a,b)=>a.map((v,i)=>v-b[i]),mul=(a,d)=>a.map(v=>v*d);
const norm=a=>Math.hypot(...a),dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0),unit=a=>mul(a,1/norm(a));
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const Q0=[0,0,0,1],smooth=u=>u*u*(3-2*u);
const qangle=(a,b)=>2*Math.acos(clamp(Math.abs(dot(a,b)),0,1))*DEG;
function qmul([x,y,z,w],[a,b,c,d]) {
  return [w*a+x*d+y*c-z*b,w*b-x*c+y*d+z*a,w*c+x*b-y*a+z*d,w*d-x*a-y*b-z*c];
}
function qvec(q,v) {
  const b=q.slice(0,3),t=mul(cross(b,v),2);
  return add(v,add(mul(t,q[3]),cross(b,t)));
}
function quat([x,y,z]) {
  const a=.5*x*RAD,b=.5*y*RAD,c=.5*z*RAD;
  return unit(qmul(qmul([0,0,Math.sin(c),Math.cos(c)],[0,Math.sin(b),0,Math.cos(b)]),
    [Math.sin(a),0,0,Math.cos(a)]));
}
function slerp(a,b,u) {
  if(u===0)return a;
  if(u===1)return b;
  let d=dot(a,b);
  if(d<0){d=-d;b=mul(b,-1);}
  if(d>1-1e-7)return unit(add(mul(a,1-u),mul(b,u)));
  const th=Math.acos(clamp(d,0,1)),v=Math.sin(th);
  return unit(add(mul(a,Math.sin((1-u)*th)/v),mul(b,Math.sin(u*th)/v)));
}
function span(keys,t) {
  const j=keys.findIndex(k=>k[0]>=t);
  if(keys[j][0]===t)return [keys[j],keys[j],0];
  const a=keys[j-1],b=keys[j];
  return [a,b,(t-a[0])/(b[0]-a[0])];
}
function weight([a,b,c,d],t) {
  if(t<=a||t>=d)return 0;
  if(t<b)return smooth((t-a)/(b-a));
  if(t>c)return smooth((d-t)/(d-c));
  return 1;
}

export function install({GtaError}) {
  const originals=new WeakMap(),need=(ok,why)=>{if(!ok)throw new GtaError('poseLayers: '+why);};
  function fields(x,keys,what) {
    need(x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).every(k=>keys.includes(k)),
      what+' has unexpected fields or is not an object');
  }
  function names(x,min,max,what) {
    need(x!==null&&typeof x==='object'&&!Array.isArray(x),what+' must be a named map');
    const ns=Object.keys(x);
    need(list(ns,min,max)&&ns.every(id)&&new Set(ns.map(k=>k.toLowerCase())).size===ns.length,what+' needs distinct short names');
    return ns;
  }
  function snapshot(root) {
    let count=0;
    function copy(x,depth) {
      need(depth<15&&++count<=14000,'input too large or deeply nested');
      if(['number','string'].includes(typeof x))return x;
      need(x!==null&&typeof x==='object'&&!isProxy(x),'expected plain data');
      const arr=Array.isArray(x),keys=Reflect.ownKeys(x),out=arr?[]:Object.create(null);
      need(keys.length<=120&&(!arr||keys.length===x.length+1),'expected bounded dense data');
      for(const k of keys) {
        if(arr&&k==='length')continue;
        const d=Object.getOwnPropertyDescriptor(x,k);
        need(d.enumerable&&'value' in d&&typeof k==='string'&&(!arr||k===String(out.length)),'expected plain values');
        out[k]=copy(d.value,depth+1);
      }
      return out;
    }
    return copy(root,0);
  }

  function parse(input) {
    fields(input,['durationMs','joints','body','base','candidates','guards','limits','stepMs'],'plan');
    const {durationMs,joints,body,base={},candidates,guards=[],limits={},stepMs=100}=input;
    need(whole(durationMs,100,12000)&&whole(stepMs,25,250),'choose a 100–12000 ms horizon and 25–250 ms sample step');
    const ids=names(joints,2,14,'joints'),roots=[];
    for(const k of ids) {
      const j=joints[k];
      fields(j,['parent','offset'],k);
      need(vec(j.offset,3,-4,4)&&(j.parent===undefined||ids.includes(j.parent)&&j.parent!==k),'joint needs authored local offset and valid parent');
      if(j.parent===undefined)roots.push(k);
    }
    need(roots.length===1&&joints[roots[0]].offset.every(x=>x===0),'need one root with zero offset');
    const ordered=[],seen=new Set(),pending=new Set();
    function visit(k) {
      if(seen.has(k))return;
      need(!pending.has(k),'joint hierarchy contains a cycle');pending.add(k);
      const j=joints[k];
      if(j.parent!==undefined)visit(j.parent);
      pending.delete(k);seen.add(k);ordered.push({id:k,...j});
    }
    ids.forEach(visit);
    const allTimes=new Set([0,durationMs]);
    for(let t=stepMs;t<durationMs;t+=stepMs)allTimes.add(t);
    function keys(rows,a,b,{isBody=false,isAdd=false}={}) {
      need(list(rows,2,12),'rotation track needs 2..12 keys');
      let prev=a-20,qPrev;
      const out=rows.map(k=>{
        need(list(k,isBody?3:2,isBody?3:2)&&whole(k[0],prev+20,b)&&vec(k[1],3,isBody?-100:-360,isBody?100:360)&&
          (!isBody||vec(k[2],3,-360,360)),'key needs increasing ms (minimum 20 ms), finite XYZ or authored Euler degrees');
        let q=quat(k[isBody?2:1]);
        if(isAdd) {
          if(q[3]<0)q=mul(q,-1);
          need(q[3]>EPS,'additive local delta cannot be a 180-degree branch');
        }
        if(qPrev)need((isAdd?dot(qPrev,q):Math.abs(dot(qPrev,q)))>EPS,'adjacent rotation keys disagree by an ambiguous 180 degrees or cross an additive branch');
        qPrev=q;prev=k[0];allTimes.add(prev);
        return isBody?[prev,q,k[1]]:[prev,q];
      });
      need(out[0][0]===a&&prev===b,'key track must cover both declared endpoints');
      return out;
    }
    const root=keys(body??[[0,[0,0,0],[0,0,0]],[durationMs,[0,0,0],[0,0,0]]],0,durationMs,{isBody:true});
    fields(base,ids,'base tracks');
    const baseTracks=Object.fromEntries(Object.entries(base).map(([k,v])=>[k,keys(v,0,durationMs)]));
    need(list(candidates,1,6),'supply 1..6 alternative layer stacks');
    const used=new Set();
    const paths=candidates.map(c=>{
      fields(c,['id','layers'],'candidate');
      need(id(c.id)&&!used.has(c.id.toLowerCase())&&list(c.layers,0,6),'candidate needs distinct id and at most six layers');
      used.add(c.id.toLowerCase());
      const layerNames=new Set(),layers=c.layers.map(l=>{
        fields(l,['id','mode','window','joints'],'layer');
        need(id(l.id)&&!layerNames.has(l.id.toLowerCase())&&['add','override'].includes(l.mode)&&
          list(l.window,4,4)&&l.window.every(t=>whole(t,0,durationMs)),'layer needs a distinct id, valid mode and four timing marks');
        layerNames.add(l.id.toLowerCase());
        const [a,b,c,d]=l.window;
        need(b-a>=25&&c>=b&&d-c>=25,'layer requires ordered full interval and >=25 ms entry/exit ramps');
        [a,b,c,d].forEach(t=>allTimes.add(t));
        const affected=names(l.joints,1,ids.length,'layer mask');
        need(affected.every(k=>ids.includes(k)),'layer mask names an unknown joint');
        const tracks=Object.fromEntries(affected.map(k=>{
          const x=l.joints[k];fields(x,['gain','keys'],'layer channel');
          const gain=x.gain??1;
          need(n(gain,0,1),'joint gain must be 0..1');
          return [k,{gain,keys:keys(x.keys,a,d,{isAdd:l.mode==='add'})}];
        }));
        return {id:l.id,mode:l.mode,window:l.window,tracks};
      });
      return {id:c.id,layers};
    });
    fields(limits,ids,'joint limits');
    for(const lim of Object.values(limits)) {
      fields(lim,['maxLocalDeg','maxRateDegPerS'],'joint limit');
      need((lim.maxLocalDeg===undefined||n(lim.maxLocalDeg,0,179.75))&&
        (lim.maxRateDegPerS===undefined||n(lim.maxRateDegPerS,1,1440)),'invalid joint local angle or sampled rate');
    }
    need(list(guards,0,8),'use at most eight guards');
    const guardNames=new Set();
    for(const g of guards) {
      fields(g,['id','joint','fromMs','toMs','maxShiftM','maxTurnDeg','point'],'guard');
      need(id(g.id)&&!guardNames.has(g.id.toLowerCase())&&ids.includes(g.joint)&&whole(g.fromMs,0,durationMs)&&
        whole(g.toMs,g.fromMs,durationMs)&&(g.maxShiftM!==undefined||g.maxTurnDeg!==undefined)&&
        (g.maxShiftM===undefined||n(g.maxShiftM,0,6))&&(g.maxTurnDeg===undefined||n(g.maxTurnDeg,0,179.75))&&
        (g.point===undefined||(g.maxShiftM!==undefined&&vec(g.point,3,-110,110))),
        'guard needs a known joint, interval, and at least one valid shift or turn limit');
      guardNames.add(g.id.toLowerCase());allTimes.add(g.fromMs);allTimes.add(g.toMs);
    }
    need(allTimes.size<=180,'too many sample times across all alternatives; use a larger step or split the take');
    return {durationMs,ordered,root,baseTracks,paths,limits,guards,times:[...allTimes].sort((a,b)=>a-b)};
  }

  function sample(m,t,layers) {
    const [a,b,f]=span(m.root,t),body={q:slerp(a[1],b[1],f),pos:add(a[2],mul(sub(b[2],a[2]),f))};
    const rotations={};
    const read=keys=>{const [a,b,f]=span(keys,t);return slerp(a[1],b[1],f);};
    for(const j of m.ordered)rotations[j.id]=Object.hasOwn(m.baseTracks,j.id)?read(m.baseTracks[j.id]):Q0;
    const weights={};
    for(const layer of layers) {
      const w=weight(layer.window,t);
      weights[layer.id]=w;
      if(w===0)continue;
      for(const [j,l] of Object.entries(layer.tracks)) {
        const g=w*l.gain;
        if(g===0)continue;
        const pose=read(l.keys),old=rotations[j];
        if(layer.mode==='override') {
          if(g<1&&Math.abs(dot(old,pose))<=EPS)return {conflict:{kind:'ambiguous-override',layer:layer.id,joint:j,atMs:t}};
          rotations[j]=slerp(old,pose,g);
        } else rotations[j]=unit(qmul(old,slerp(Q0,pose,g)));
      }
    }
    const joints={};
    for(const {id,parent,offset} of m.ordered) {
      const P=parent===undefined?body:joints[parent],L=rotations[id];
      joints[id]={pos:add(P.pos,qvec(P.q,offset)),q:unit(qmul(P.q,L)),local:L};
    }
    return {joints,weights};
  }

  function plan(input) {
    const m=parse(snapshot(input)),{paths,times,durationMs,guards,limits}=m;
    const base=times.map(t=>sample(m,t,[]));
    const alternatives=[];
    let picked;
    for(const path of paths) {
      let witness=null,previous;
      let maxGuardShiftM=0,maxGuardTurnDeg=0,maxLocalDeg=0,maxLocalRateDegPerS=0;
      for(const [i,t] of times.entries()) {
        const frame=sample(m,t,path.layers);
        if(frame.conflict){witness=frame.conflict;break;}
        for(const g of guards)if(g.fromMs<=t&&t<=g.toMs) {
          const A=frame.joints[g.joint],B=base[i].joints[g.joint];
          if(g.maxShiftM!==undefined) {
            const actual=norm(sub(A.pos,g.point??B.pos));
            maxGuardShiftM=Math.max(maxGuardShiftM,actual);
            if(actual>g.maxShiftM+EPS){witness={kind:'guard-position',guard:g.id,joint:g.joint,atMs:t,actual,limit:g.maxShiftM};break;}
          }
          if(g.maxTurnDeg!==undefined) {
            const actual=qangle(A.q,B.q);
            maxGuardTurnDeg=Math.max(maxGuardTurnDeg,actual);
            if(actual>g.maxTurnDeg+1e-5){witness={kind:'guard-orientation',guard:g.id,joint:g.joint,atMs:t,actual,limit:g.maxTurnDeg};break;}
          }
        }
        if(witness)break;
        for(const [joint,limit] of Object.entries(limits)) {
          const rot=frame.joints[joint].local;
          if(limit.maxLocalDeg!==undefined) {
            const actual=qangle(Q0,rot);
            maxLocalDeg=Math.max(maxLocalDeg,actual);
            if(actual>limit.maxLocalDeg+1e-5){witness={kind:'local-angle',joint,atMs:t,actual,limit:limit.maxLocalDeg};break;}
          }
          if(previous&&limit.maxRateDegPerS!==undefined) {
            const actual=1000*qangle(previous.joints[joint].local,rot)/(t-times[i-1]);
            maxLocalRateDegPerS=Math.max(maxLocalRateDegPerS,actual);
            if(actual>limit.maxRateDegPerS+1e-5){witness={kind:'sampled-local-rate',joint,atMs:t,actual,limit:limit.maxRateDegPerS};break;}
          }
        }
        if(witness)break;
        previous=frame;
      }
      if(witness)alternatives.push({id:path.id,state:witness.kind==='ambiguous-override'?'inconclusive':'blocked',witness});
      else {
        alternatives.push({id:path.id,state:'compatible',maxGuardShiftM,maxGuardTurnDeg,maxLocalDeg,maxLocalRateDegPerS});
        picked??=path;
      }
    }
    if(!picked)return {...flags,state:alternatives.some(x=>x.state==='inconclusive')?'inconclusive':'blocked',
      durationMs,samples:times.length,alternatives};
    const out={...flags,state:'planned',picked:picked.id,durationMs,samples:times.length,alternatives};
    originals.set(out,{m,picked});
    return out;
  }

  function at(p,t,selection) {
    const q=originals.get(p);
    need(q,'use the original successful poseLayers.plan in this run');
    const {m,picked}=q;
    need(n(t,0,m.durationMs),'atMs must lie in the authored take');
    const names=m.ordered.map(j=>j.id);
    if(selection===undefined)selection=names;
    else selection=snapshot(selection);
    need(list(selection,1,names.length)&&selection.every(k=>names.includes(k))&&new Set(selection).size===selection.length,'select distinct named joints');
    const part=sample(m,t,picked.layers);
    if(part.conflict)return {...flags,state:'inconclusive',atMs:t,reason:part.conflict};
    return {...flags,state:'modeled',atMs:t,sampledInPlan:m.times.includes(t),weights:part.weights,
      joints:Object.fromEntries(selection.map(k=>[k,{pos:part.joints[k].pos,quatXYZW:part.joints[k].q,localQuatXYZW:part.joints[k].local.slice()}]))};
  }
  return {globals:{poseLayers:{plan,at}}};
}
