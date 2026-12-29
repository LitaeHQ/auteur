// Fit explicit fixed-length rotations from supplied joint centers, not from game actors.
import { isProxy } from 'node:util/types';

const tags=['BVH','skeletal motion','joint markers','motion interchange','Blender','articulation','performance handoff'];
const meta={source:'supplied-joint-marker-trajectory',executed:false,gameVerified:null,motionCaptureVerified:null,visualConfirmed:null};
const limits='Authored joint centers and supplied twist directions only. No person fit, live motion capture, skinning, dynamics, game pose, interpolation between samples or appearance verified.';
const demo='const p=markerBvh.plan({format:"auteur.marker-bvh/1",name:"Nod rig",frameRate:"24/1",joints:[{id:"Base",offset:[0,0,0],basis:{aim:"Tip",up:[1,0,0]}},{id:"Tip",parent:"Base",offset:[0,0,1],end:[0,0,.2]}],frames:[{points:{Base:[0,0,1],Tip:[0,0,2]},twist:{Base:[1,0,0]}},{points:{Base:[0,0,1],Tip:[0,.6,1.8]},twist:{Base:[1,0,0]}}]}); ';
export const api=[{
  name:'markerBvh.plan',tags,sig:'markerBvh.plan({format:"auteur.marker-bvh/1",name,frameRate,joints,frames,toleranceM?,maxJointStepDeg?,minAxisAngleDeg?})',
  returns:'{state:"planned"|"blocked",joints,frames,frameRate,maxReconstructionErrorM,maxOrientationErrorDeg,unobservedLeafOrientation,gameVerified:null}',
  summary:'Offline. Recover fixed-length articulated BVH motion from supplied joint centers and labelled secondary axes, then check the quantized export reconstructs every frame. No game actors, raw motion capture extraction or playback. Use tools/export/export-marker-bvh.mjs to write the actual file.',
  example:demo+'return p',
},{
  name:'markerBvh.pose',tags,sig:'markerBvh.pose(originalPlan, frameIndex)',
  returns:'{frame,atS,points,rotationsZyxDeg,gameVerified:null}',
  summary:'Offline. Inspect one reconstructed sample from the actual quantized BVH channels in Auteur world axes. Does not verify interpolated poses or a game actor.',
  example:demo+'return markerBvh.pose(p,1)',
}];

const eps=1e-8,rad=Math.PI/180;
const number=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b;
const int=(x,a,b)=>Number.isInteger(x)&&number(x,a,b);
const vec=(x,extent)=>Array.isArray(x)&&x.length===3&&x.every(k=>number(k,-extent,extent));
const obj=o=>o!==null&&typeof o==='object'&&!Array.isArray(o);
const ident=x=>typeof x==='string'&&/^[a-z][a-z0-9_]{0,31}$/i.test(x)&&!(x in Object.prototype);
const sub=(a,b)=>a.map((x,i)=>x-b[i]);
const sum=(a,b)=>a.map((x,i)=>x+b[i]);
const scale=(a,k)=>a.map(x=>x*k);
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const mag=a=>Math.hypot(...a);
const unit=a=>scale(a,1/mag(a));
const clip=x=>Math.max(-1,Math.min(1,x));
const trans=a=>a[0].map((_,i)=>a.map(x=>x[i]));
const mul=(a,b)=>{const c=trans(b);return a.map(r=>c.map(x=>dot(r,x)));};
const mv=(a,x)=>a.map(r=>dot(r,x));
const I=[[1,0,0],[0,1,0],[0,0,1]],C=[[1,0,0],[0,0,1],[0,-1,0]],Ci=trans(C);
const q7=x=>+x.toFixed(7)||0,q6=x=>+x.toFixed(6)||0;
const eulerAngle=(a,b)=>{const x=mul(trans(a),b);return Math.acos(clip((x[0][0]+x[1][1]+x[2][2]-1)/2))/rad;};
const fpsValues=['24/1','25/1','30/1','50/1','60/1','24000/1001','30000/1001','60000/1001'];

function copy(input,need) {
  let left=56000;
  function get(x,depth) {
    need(--left>0&&depth<=8,'exceeded plain-data budget');
    if(typeof x==='string') {need(x.length<=100,'overlong text');return x;}
    if(typeof x==='number'||typeof x==='boolean') return x;
    need(x!==null&&typeof x==='object'&&!isProxy(x),'expected only plain data');
    const arr=Array.isArray(x),pr=Object.getPrototypeOf(x),keys=Reflect.ownKeys(x);
    need(arr||pr===null||!isProxy(pr)&&Object.getPrototypeOf(pr)===null,'expected plain records');
    if(arr) need(keys.pop()==='length'&&keys.length===x.length&&keys.length<=240,'expected a dense bounded array');
    const o=arr?[]:Object.create(null);
    keys.forEach((k,i)=>{
      need(typeof k==='string'&&k.length<=40&&(!arr||k===String(i)),'unexpected key');
      const p=Object.getOwnPropertyDescriptor(x,k);
      need(p.enumerable&&'value' in p,'only own values, not accessors');
      o[k]=get(p.value,depth+1);
    });
    return o;
  }
  return get(input,0);
}

function frame(aim,up,sinMin) {
  if(mag(aim)<eps||mag(up)<eps) return null;
  const a=unit(aim),u=unit(up),side=sub(u,scale(a,dot(u,a)));
  if(mag(side)<sinMin) return null;
  const b=unit(side);
  return trans([a,b,cross(a,b)]);
}
function rzyx([z,y,x]) {
  const [a,b,c]=[z,y,x].map(v=>Math.cos(v*rad)),[d,e,f]=[z,y,x].map(v=>Math.sin(v*rad));
  return [[a*b,a*e*f-d*c,a*e*c+d*f],
    [d*b,d*e*f+a*c,d*e*c-a*f],[-e,b*f,b*c]];
}
function angles(m,previous) {
  const y=Math.asin(clip(-m[2][0]));
  const k=Math.cos(y),prev=previous??[0,0,0];
  let z,x;
  if(Math.abs(k)>1e-8) {
    z=Math.atan2(m[1][0],m[0][0])/rad;x=Math.atan2(m[2][1],m[2][2])/rad;
  } else {
    x=prev[2];
    z=Math.atan2(-m[0][1],m[1][1])/rad+(y>0?x:-x);
  }
  const link=(x,i)=>x+360*Math.round((prev[i]-x)/360);
  const a=[z,y/rad,x].map(link),b=[z+180,180-y/rad,x+180].map(link);
  const da=mag(sub(a,prev)),db=mag(sub(b,prev));
  return (da<=db?a:b).map(q6);
}

function serialize(root,children,offset,end,rows,dt) {
  const lines=['HIERARCHY'];
  function tree(id,depth) {
    const prefix='  '.repeat(depth),b=prefix+'  ';
    lines.push(prefix+(depth?'JOINT ':'ROOT ')+id,prefix+'{',
      b+'OFFSET '+offset.get(id).map(v=>v.toFixed(7)).join(' '),
      b+(depth?'CHANNELS 3':'CHANNELS 6 Xposition Yposition Zposition')+' Zrotation Yrotation Xrotation');
    const kids=children.get(id);
    if(kids.length) kids.forEach(x=>tree(x,depth+1));
    else lines.push(b+'End Site',b+'{',b+'  OFFSET '+end.get(id).map(v=>v.toFixed(7)).join(' '),b+'}');
    lines.push(prefix+'}');
  }
  tree(root,0);
  lines.push('MOTION','Frames: '+rows.length,'Frame Time: '+dt.toFixed(12));
  rows.forEach(row=>lines.push(row.map(v=>v.toFixed(7)).join(' ')));
  return lines.join('\n')+'\n';
}

export function install({GtaError}) {
  const bank=new WeakMap();
  const need=(ok,why)=>{if(!ok) throw new GtaError('markerBvh: '+why);};
  const fields=(o,ks,label)=>need(obj(o)&&Object.keys(o).every(x=>ks.includes(x)),'invalid '+label+' fields');

  function plan(input) {
    const spec=copy(input,need);
    fields(spec,['format','name','frameRate','joints','frames','toleranceM','maxJointStepDeg','minAxisAngleDeg'],'skeleton');
    const {format,name,frameRate,joints,frames,toleranceM=.004,maxJointStepDeg=120,minAxisAngleDeg=8}=spec;
    need(format==='auteur.marker-bvh/1'&&typeof name==='string'&&name.trim()===name&&name.length>0&&
      !/[\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u.test(name)&&fpsValues.includes(frameRate),'invalid skeleton format, name or clock');
    need(Array.isArray(joints)&&int(joints.length,2,24)&&Array.isArray(frames)&&int(frames.length,2,240)&&
      frames.length*joints.length<=4500,'use 2–24 joints, 2–240 frames and at most 4500 supplied centers');
    need(number(toleranceM,.00001,.03)&&number(maxJointStepDeg,5,179)&&number(minAxisAngleDeg,1,45),'invalid reconstruction or twist tolerances');
    const nodes=new Map();
    for(const n of joints) {
      fields(n,['id','parent','offset','basis','end'],'joint');
      need(ident(n.id)&&!nodes.has(n.id)&&vec(n.offset,10),'invalid joint identity or rest offset');
      need(n.parent===undefined?n.offset.every(x=>x===0):ident(n.parent)&&mag(n.offset)>=.001,
        'root offset must be zero and child offsets nonzero');
      nodes.set(n.id,n);
    }
    const root=joints.filter(x=>x.parent===undefined);
    need(root.length===1,'skeleton must have one root');
    const r=root[0].id,kids=new Map(joints.map(j=>[j.id,[]]));
    for(const n of joints) if(n.parent!==undefined) {
      need(kids.has(n.parent)&&n.parent!==n.id,'unknown joint parent');kids.get(n.parent).push(n.id);
    }
    const order=[];
    function visit(id) {order.push(id);kids.get(id).forEach(visit);}
    visit(r);
    need(order.length===joints.length,'joint tree is disconnected or cyclic');
    const rests=new Map(),end=new Map(),offset=new Map(),twists=[];
    const bound=Math.sin(minAxisAngleDeg*rad);
    for(const id of order) {
      const n=nodes.get(id),children=kids.get(id);
      offset.set(id,mv(C,n.offset).map(q7));
      if(!children.length) {
        need(n.basis===undefined&&vec(n.end,10)&&mag(n.end)>=.001,'leaf needs an authored terminal end offset and no inferred orientation');
        end.set(id,mv(C,n.end).map(q7));continue;
      }
      need(n.end===undefined,'only leaves may declare End Site offsets');
      fields(n.basis,['aim','across','up'],'joint orientation basis');
      const {aim,across,up}=n.basis;
      need(children.includes(aim)&&(across===undefined?vec(up,10)&&mag(up)>eps:
        up===undefined&&children.includes(across)&&across!==aim),'orient each branch by named children or a supplied secondary axis');
      const b=frame(nodes.get(aim).offset,across===undefined?up:nodes.get(across).offset,bound);
      need(b,'rest aim and secondary axis are nearly parallel for '+id);
      rests.set(id,{aim,across,m:trans(b)});
      if(across===undefined) twists.push(id);
    }
    const [a,b]=frameRate.split('/').map(Number),dt=+(b/a).toFixed(12);
    const base={...meta,format,name,frameRate,joints:joints.length,frames:frames.length,toleranceM,maxJointStepDeg,minAxisAngleDeg,
      unobservedLeafOrientation:[...end.keys()],limits};
    const block=(reason,failure)=>({...base,state:'blocked',reason,failure});
    const rows=[],verified=[];
    let maxPosition=0,maxRotation=0,last=new Map(),lastA=new Map();
    for(const [index,s] of frames.entries()) {
      fields(s,['points','twist'],'pose sample');
      const {points,twist={}}=s;
      need(obj(points)&&Object.keys(points).length===order.length&&order.every(id=>Object.hasOwn(points,id)&&vec(points[id],10000)),
        'every frame needs an explicit bounded marker for every joint');
      need(obj(twist)&&Object.keys(twist).every(id=>twists.includes(id))&&twists.every(id=>Object.hasOwn(twist,id)&&vec(twist[id],10000)&&mag(twist[id])>eps),
        'every single-link orientation needs its matching world twist direction');
      const global=new Map(),local=new Map(),anglesBy=new Map(),rotationWanted=new Map();
      for(const id of order) {
        const n=nodes.get(id),parent=n.parent===undefined?I:global.get(n.parent);
        if(n.parent!==undefined) {
          const expected=sum(points[n.parent],mv(parent,n.offset)),err=mag(sub(expected,points[id]));
          if(err>toleranceM) return block('supplied fixed-length marker contradicts the parent orientation',{frame:index,id,residualM:err});
        }
        let world=parent;
        if(rests.has(id)) {
          const q=rests.get(id),secondary=q.across===undefined?twist[id]:sub(points[q.across],points[id]);
          const observed=frame(sub(points[q.aim],points[id]),secondary,bound);
          if(!observed) return block('supplied aim and twist are too close to parallel',{frame:index,id});
          world=mul(observed,q.m);
        }
        global.set(id,world);
        rotationWanted.set(id,mul(mul(C,world),Ci));
        const loc=mul(mul(C,mul(trans(parent),world)),Ci);
        const step=last.has(id)?eulerAngle(last.get(id),loc):0;
        if(step>maxJointStepDeg+eps) return block('consecutive authored joint rotations exceed the sample-step limit',{frame:index,id,stepDeg:step});
        local.set(id,loc);
        anglesBy.set(id,angles(loc,lastA.get(id)));
      }
      last=local;lastA=anglesBy;
      const translate=mv(C,points[r]).map(q7),row=[...translate,...order.flatMap(x=>anglesBy.get(x))];
      rows.push(row);
      const Q=new Map(),P=new Map(),shown={};
      for(const id of order) {
        const n=nodes.get(id),parent=n.parent===undefined?I:Q.get(n.parent);
        const world=mul(parent,rzyx(anglesBy.get(id)));
        const point=n.parent===undefined?translate:sum(P.get(n.parent),mv(parent,offset.get(id)));
        const authored=mv(C,points[id]),e=mag(sub(point,authored)),angle=eulerAngle(world,rotationWanted.get(id));
        if(e>toleranceM||angle>.001) return block('formatted BVH reconstruction exceeds tolerance',{frame:index,id,residualM:e,rotationDeg:angle});
        Q.set(id,world);P.set(id,point);shown[id]=mv(Ci,point);
        maxPosition=Math.max(maxPosition,e);maxRotation=Math.max(maxRotation,angle);
      }
      verified.push({points:shown,rotationsZyxDeg:Object.fromEntries(anglesBy)});
    }
    const text=serialize(r,kids,offset,end,rows,dt);
    const result={...base,state:'planned',frameSeconds:dt,durationS:(frames.length-1)*dt,
      maxReconstructionErrorM:maxPosition,maxOrientationErrorDeg:maxRotation,rotationChannels:'Zrotation Yrotation Xrotation',
      axes:'right +X, up +Y, forward -Z; metres; pose readback in Auteur XYZ',bytes:Buffer.byteLength(text)};
    bank.set(result,{text,verified,dt});
    return result;
  }
  function stored(o) {const a=bank.get(o);need(a,'use the original successful skeleton plan');return a;}
  function pose(o,i) {
    const x=stored(o);
    need(int(i,0,x.verified.length-1),'unknown skeleton frame');
    return {...meta,frame:i,atS:i*x.dt,...structuredClone(x.verified[i]),limits};
  }
  const text=o=>stored(o).text;
  return {globals:{markerBvh:{plan,pose}},text};
}
