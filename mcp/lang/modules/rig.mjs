// Predict the geometry of a jointed prop rig. No entity identities, engine calls or camera state.
import {axesFromRotation,obbCorners,relationOf} from './spatial.mjs';

const ex=`const spec={
  anchor:{origin:[10,20,2],headingDeg:90},
  parts:{
    gate:{model:"gate_model",offset:[1,0,0],box:{min:[-1,-.1,0],max:[1,.1,2]},
      joint:{kind:"hinge",axis:[0,0,1],pivot:[0,0,0]}},
    handle:{model:"handle_model",parent:"gate",offset:[.8,-.1,1],
      box:{min:[-.1,-.1,-.05],max:[.1,.1,.05]}},
  },
  keys:[{at:0,values:{gate:0}},{at:2,values:{gate:90}}],
};`;
const tags=['prop rig','hinge','slider','articulated','gate','door','crank','turntable','sweep','prop motion'];
export const api=[{
  name:'rig.plan', tags,
  sig:'rig.plan({anchor,parts,keys,keepOut={},clearanceM=0,sweepHz=6})',
  returns:'{state:"planned"|"blocked",source:"provided",executed:false,durationS,samples,sweep,firstConflict,worldClearance:null,visualConfirmed:null}',
  required:['state','executed','samples','worldClearance','visualConfirmed'],
  summary:'Offline. Author an anchored 1–4 part hierarchy with fixed children, hinges and sliders. Each joint acts on the part and its children in its parent frame. Supply unscaled model-local boxes and linear key times for every joint, with degrees for hinges and metres for sliders. Sample intermediate swept boxes against supplied static keep-outs. No dispatchable timeline, game lookup, physical clearance or imagery. Scrub with rig.at. See docs/prop-rig.md.',
  example:ex+'\nreturn rig.plan(spec)',
},{
  name:'rig.at', tags,
  sig:'rig.at(plan,atS)',
  returns:'{state:"predicted",source:"provided",executed:false,atS,parts,joints,conflicts,worldClearance:null,visualConfirmed:null}',
  required:['state','executed','parts','visualConfirmed'],
  summary:'Offline. Scrub the original same-script rig.plan receipt at any second in its keys. Compute new world origins, orthonormal part axes and joint pivots (not interpolated world positions), and recheck supplied keep-outs at that instant. Blocked rigs can be inspected. No motion, ownership, mesh or live evidence inferred.',
  example:ex+'\nreturn rig.at(rig.plan(spec),1)',
}];

export const checks=[{
  name:'a gate follows its hinge instead of spinning around its model pivot',
  code:ex+'\nconst r=rig.at(rig.plan(spec),2); return r.parts.gate.pos[0]===9 && r.parts.gate.pos[1]===20 && r.joints.gate.pivot[0]===10 && r.executed===false',
}];

const rad=Math.PI/180;
const obj=o=>o!==null&&typeof o==='object'&&!Array.isArray(o);
const number=(n,lo,hi)=>Number.isFinite(n)&&n>=lo&&n<=hi;
const xyz=(p,cap)=>Array.isArray(p)&&p.length===3&&[...p].every(n=>number(n,-cap,cap));
const label=s=>typeof s==='string'&&/^[A-Za-z][A-Za-z0-9_]{0,23}$/.test(s)&&!(s in Object.prototype)&&s!=='then';
const model=s=>typeof s==='string'&&(/^0x[\da-f]{1,16}$/i.test(s)?BigInt(s)!==0n:!/^0x/i.test(s)&&/^[\w-]{1,128}$/.test(s));
const add=(a,b)=>a.map((v,i)=>v+b[i]);
const sub=(a,b)=>a.map((v,i)=>v-b[i]);
const mul=(a,s)=>a.map(v=>v*s);
const dot=(a,b)=>a.reduce((z,v,i)=>z+v*b[i],0);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const round=n=>Math.round(n*1e6)/1e6 || 0;
const outVec=v=>v.map(round);
const attributes=['right','forward','up'];
const vectorIn=(f,v)=>add(mul(f.right,v[0]),add(mul(f.forward,v[1]),mul(f.up,v[2])));
const inFrame=(f,pos,axes)=>({pos:add(f.pos,vectorIn(f,pos)),...Object.fromEntries(attributes.map(k=>[k,vectorIn(f,axes[k])]))});
const rotateAbout=(x,axis)=>v=>add(add(mul(v,Math.cos(x)),mul(cross(axis,v),Math.sin(x))),mul(axis,dot(axis,v)*(1-Math.cos(x))));
// Invert order 2 (Rz Rx Ry). At a vertical forward vector, yaw and roll
// are not independently determined; set roll to zero for an equivalent basis.
function angles(f) {
  const pitch=Math.asin(Math.max(-1,Math.min(1,f.forward[2])));
  const poles=Math.hypot(f.forward[0],f.forward[1])<1e-8;
  const yaw=poles?Math.atan2(f.right[1],f.right[0]):Math.atan2(-f.forward[0],f.forward[1]);
  const roll=poles?0:Math.atan2(-f.right[2],f.up[2]);
  return outVec([pitch/rad,roll/rad,yaw/rad]);
}
const base=()=>({source:'provided',executed:false,worldClearance:null,visualConfirmed:null});
const limits=()=>[
  'Angles are right-handed about the stated parent-frame axis. Bounds are supplied model-local boxes.',
  'Only sampled part-versus-keep-out geometry is screened. No world, self-collision, dynamic obstruction, continuous clearance or appearance verdict.',
  'This is a numerical rehearsal, not a timeline, executable attachment plan or a claim that the models load.',
];

// Shared exact kinematic geometry for rig.plan and bounded inverse authoring.
export function rigGeometry(GtaError) {
  const need=(ok,why)=>{if(!ok) throw new GtaError('rig: '+why);};
  const fields=(o,keys,where)=>need(obj(o)&&Object.keys(o).every(k=>keys.includes(k)),'unexpected '+where+' fields');
  function box(b,where) {
    fields(b,['min','max'],where+' box');
    need(xyz(b.min,20)&&xyz(b.max,20)&&b.min.every((v,i)=>b.max[i]-v>=.001),
      where+' needs increasing local box endpoints within ±20 m');
    return {min:[...b.min],max:[...b.max]};
  }
  function frame(pos,rot,where) {
    need(xyz(pos,100000)&&xyz(rot,360),where+' needs finite XYZ and rotation degrees');
    return {pos:[...pos],...axesFromRotation(rot)};
  }
  function geometry(input) {
    fields(input,['anchor','parts','keys','keepOut','clearanceM','sweepHz'],'spec');
    const {anchor,parts,keepOut={},clearanceM=0,sweepHz=6}=input;
    fields(anchor,['origin','headingDeg'],'anchor');
    const {origin,headingDeg=0}=anchor;
    const root=frame(origin,[0,0,headingDeg],'anchor');
    need(number(clearanceM,0,1)&&Number.isSafeInteger(sweepHz)&&number(sweepHz,2,12),
      'clearanceM must be 0–1 and sweepHz an integer from 2 to 12');
    need(obj(parts),'parts must be a named map');
    const ids=Object.keys(parts).sort();
    need(ids.length>0&&ids.length<=4&&ids.every(label),'need one to four named parts');
    const defs={};
    for(const id of ids) {
      const o=parts[id];
      fields(o,['model','parent','offset','rotDeg','box','joint'],'part '+id);
      const {parent,offset,rotDeg=[0,0,0],joint}=o;
      need(model(o.model)&&xyz(offset,20)&&xyz(rotDeg,360),'model and local pose required for '+id);
      need(parent===undefined||ids.includes(parent)&&id!==parent,'invalid parent for '+id);
      let j;
      if(joint!==undefined) {
        const hinge=joint?.kind==='hinge';
        fields(joint,hinge?['kind','axis','pivot']:['kind','axis'],'joint '+id);
        need((hinge||joint.kind==='slider')&&xyz(joint.axis,10)&&Math.hypot(...joint.axis)>1e-6,
          'joint '+id+' needs hinge/slider and a nonzero parent-space axis');
        need(!hinge||xyz(joint.pivot,20),'hinge '+id+' needs a parent-space pivot');
        j={kind:joint.kind,axis:mul(joint.axis,1/Math.hypot(...joint.axis)),...(hinge?{pivot:[...joint.pivot]}:{})};
      }
      defs[id]={model:o.model,parent,rest:frame(offset,rotDeg,id),box:box(o.box,id),joint:j};
    }
    const order=[], visiting=new Set();
    function visit(id) {
      if(order.includes(id)) return;
      need(!visiting.has(id),'part parent cycle at '+id);
      visiting.add(id);
      if(defs[id].parent!==undefined) visit(defs[id].parent);
      order.push(id);
      visiting.delete(id);
    }
    ids.forEach(visit);
    const moving=ids.filter(id=>defs[id].joint);
    need(moving.length>0,'author at least one moving joint');
    need(obj(keepOut)&&Object.keys(keepOut).length<=8&&Object.keys(keepOut).every(label),'choose at most eight named keep-outs');
    const blockers=Object.keys(keepOut).sort().map(id=>{
      const o=keepOut[id];
      fields(o,['space','pos','rotDeg','box'],'keep-out '+id);
      need(o.space==='stage'||o.space==='world','keep-out needs stage or world space: '+id);
      const local=frame(o.pos,o.rotDeg===undefined?[0,0,0]:o.rotDeg,id);
      const f=o.space==='stage'?inFrame(root,local.pos,local):local, b=box(o.box,id);
      return {id,frame:f,...b,corners:obbCorners(f,b.min,b.max)};
    });
    return {root,defs,order,moving,blockers,clearanceM,sweepHz};
  }

  function intervals(r,a,b) {
    let hingeTravel=0, slideTravel=0;
    for(const id of r.moving) {
      const d=Math.abs(b.values[id]-a.values[id]);
      if(r.defs[id].joint.kind==='hinge') hingeTravel+=d;
      else slideTravel+=d;
    }
    return Math.max(2,Math.ceil((b.at-a.at)*r.sweepHz-1e-9),Math.ceil(hingeTravel/8-1e-9),Math.ceil(slideTravel/.1-1e-9));
  }

  function make(input) {
    const r=geometry(input), {moving}=r, {keys}=input;
    need(Array.isArray(keys)&&keys.length>=2&&keys.length<=12,'need two to twelve keys');
    let t=-1, changed=false;
    const sheets=[...keys].map((k,i)=>{
      fields(k,['at','values'],'key '+i);
      need(number(k.at,0,20)&&(i ? k.at-t>=.05-1e-9 : k.at===0),'keys start at zero and advance by at least 0.05 s, up to 20 s');
      fields(k.values,moving,'joint values');
      need(moving.every(id=>{
        const m=r.defs[id].joint.kind==='hinge'?360:5;
        return Object.hasOwn(k.values,id)&&number(k.values[id],-m,m);
      }),'each key needs bounded values for every joint (±360° hinge or ±5 m slider)');
      t=k.at;
      return {at:t,values:Object.fromEntries(moving.map(id=>[id,k.values[id]]))};
    });
    let count=1;
    const steps=sheets.slice(1).map((b,i)=>{
      const a=sheets[i];
      changed ||= moving.some(id=>Math.abs(b.values[id]-a.values[id])>1e-8);
      const n=intervals(r,a,b);
      count+=n;
      return n;
    });
    need(changed,'key values do not move any joint');
    need(count<=160,'the sweep needs more than 160 samples; shorten the move or split the rig into takes');
    return {...r,sheets,steps,count,durationS:t};
  }

  const between=(r,a,b,u)=>Object.fromEntries(r.moving.map(id=>[id,a.values[id]+(b.values[id]-a.values[id])*u]));
  function poses(r,values,at) {
    const states={}, joints={}, conflicts=[];
    for(const id of r.order) {
      const p=r.defs[id], parent=p.parent===undefined?r.root:states[p.parent].frame;
      let pos=p.rest.pos, axes=p.rest;
      if(p.joint) {
        const j=p.joint, value=values[id];
        joints[id]={kind:j.kind,value:round(value),axis:outVec(vectorIn(parent,j.axis))};
        if(j.kind==='hinge') {
          const rotate=rotateAbout(value*rad,j.axis);
          pos=add(j.pivot,rotate(sub(pos,j.pivot)));
          axes=Object.fromEntries(attributes.map(k=>[k,rotate(axes[k])]));
          joints[id].pivot=outVec(add(parent.pos,vectorIn(parent,j.pivot)));
        } else pos=add(pos,mul(j.axis,value));
      }
      const f=inFrame(parent,pos,axes), {min,max}=p.box, corners=obbCorners(f,min,max);
      states[id]={frame:f,corners,model:p.model};
      for(const k of r.blockers) {
        const {separationM}=relationOf({corners},k,{touchM:0});
        // SAT separation is a conservative lower bound when separated; the helper rounds to mm.
        if(separationM<=r.clearanceM+.0005) conflicts.push({
          part:id,keepOut:k.id,atS:round(at),separationM,
          reason:separationM<0?'supplied boxes overlap':'supplied clearance margin not established',
        });
      }
    }
    return {states,joints,conflicts};
  }

  return {geometry,make,intervals,between,poses};
}

export function install({GtaError}) {
  const rigs=new WeakMap();
  const need=(ok,why)=>{if(!ok) throw new GtaError('rig: '+why);};
  const {make,between,poses:atValues}=rigGeometry(GtaError);
  function poses(r,at) {
    const i=Math.max(0,r.sheets.findIndex(k=>k.at>=at)-1), a=r.sheets[i], b=r.sheets[i+1];
    const values=at===a.at?a.values:at===b.at?b.values:between(r,a,b,(at-a.at)/(b.at-a.at));
    return atValues(r,values,at);
  }

  function plan(input) {
    const r=make(input), results={}, conflicts=[];
    let conflictCount=0;
    for(const id of r.order) results[id]={min:[Infinity,Infinity,Infinity],max:[-Infinity,-Infinity,-Infinity]};
    function check(t) {
      const p=poses(r,t);
      for(const [id,s] of Object.entries(p.states)) for(const v of s.corners) {
        for(let i=0;i<3;i++) {
          results[id].min[i]=Math.min(results[id].min[i],v[i]);
          results[id].max[i]=Math.max(results[id].max[i],v[i]);
        }
      }
      conflictCount+=p.conflicts.length;
      for(const row of p.conflicts) if(conflicts.length<12) conflicts.push(row);
    }
    check(0);
    for(const [i,n] of r.steps.entries()) {
      const a=r.sheets[i].at,b=r.sheets[i+1].at;
      for(let j=1;j<=n;j++) check(j===n?b:a+(b-a)*j/n);
    }
    const sweep=Object.fromEntries(r.order.map(id=>[id,{min:results[id].min.map(v=>Math.floor(v*1e6)/1e6 || 0),max:results[id].max.map(v=>Math.ceil(v*1e6)/1e6 || 0)}]));
    const out={...base(),state:conflictCount?'blocked':'planned',durationS:r.durationS,samples:r.count,
      sweep,conflictCount,conflicts,firstConflict:conflicts[0]??null,limits:limits()};
    rigs.set(out,r);
    return out;
  }

  function at(receipt,atS) {
    const r=rigs.get(receipt);
    need(r,'use the original rig.plan result from this script');
    need(number(atS,0,r.durationS),'scrub time must be inside the planned keys');
    const p=poses(r,atS), parts={};
    for(const [id,s] of Object.entries(p.states)) {
      parts[id]={model:s.model,pos:outVec(s.frame.pos),rotDeg:angles(s.frame),...Object.fromEntries(attributes.map(k=>[k,outVec(s.frame[k])]))};
    }
    return {...base(),state:'predicted',atS,parts,joints:p.joints,conflicts:p.conflicts};
  }
  return {globals:{rig:{plan,at}}};
}
