// C² rest-to-rest virtual camera blocking, analytic duration bounds and route clearance.
import {isProxy} from 'node:util/types';
import {axesFromRotation,toLocal} from './spatial.mjs';

const tags=['cinematic camera motion','hold on mark','camera settle','minimum jerk','pan tilt roll','quaternion','lens timing'];
const ex=`const p=cameraSettle.plan({
  keys:[
    {id:"open",view:{pos:[0,-6,1.3],rotDeg:[0,0,0],fov:48},holdS:[.2,.6]},
    {id:"move",view:{pos:[1,-5,1.5],rotDeg:[2,0,12],fov:55},arriveS:[2.2,2.4],holdS:[.3,.5]},
    {id:"finish",view:{pos:[1.5,-4,1.5],rotDeg:[0,0,22],fov:60},arriveS:[4.6,4.6],holdS:[.5,.5]}
  ],
  limits:{translation:[2,5,20],rotation:[30,90,600],zoom:[1,3,20]},
});`;
export const api=[{
  name:'cameraSettle.plan',sig:'cameraSettle.plan({keys,limits,blockers?,clearanceM=0})',
  returns:'{state:"planned"|"blocked",reason?,keys?,legs?,durationS?,visualConfirmed:null,executed:false}',
  required:['state','source','visualConfirmed'],tags,example:ex+'return p',
  summary:'Offline. Schedule virtual camera pose arrivals and holds with analytic speed/acceleration/jerk limits on straight travel, shortest quaternion turns and log-focal pulls. Continuous optional padded box clearance; no game, actual camera, framing or footage. See docs/camera-settle.md.',
},{
  name:'cameraSettle.frame',sig:'cameraSettle.frame(originalPlan,atS)',
  returns:'{state:"modeled",view,phase,rates,atS,visualConfirmed:null,executed:false}',
  required:['state','view','phase','visualConfirmed'],tags,example:ex+'return cameraSettle.frame(p,1.2)',
  summary:'Offline. Scrub that virtual camera at a time; use the view in playblast. Returns modeled speed/acceleration along the authored axes. No camera movement or pixels.',
}];

const flags={source:'authored-camera-settle',visualConfirmed:null,executed:false,runtimeCamera:null,
  limits:'Straight authored position segments, C² minimum-jerk scaling, shortest quaternion rotations and logarithmic focal lengths. Supplied box clearance only, not framing, occlusion, physical camera or game capability.'};
const own=(x,k)=>Object.getOwnPropertyDescriptor(x,k),data=d=>d&&Object.hasOwn(d,'value');
const copy=x=>Array.from({length:x.length},(_,i)=>own(x,i)?.value);
const num=(x,lo,hi)=>Number.isFinite(x)&&lo<=x&&x<=hi;
const range=(x,lo,hi)=>!isProxy(x)&&Array.isArray(x)&&num(x.length,lo,hi)&&
  Array.from({length:x.length},(_,i)=>own(x,i)).every(data);
const tuple=(x,n,lo,hi)=>range(x,n,n)&&copy(x).every(a=>num(a,lo,hi));
const nm=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,31}$/i.test(x)&&!(x in Object.prototype)&&x!=='then';
const values=(ids,fn)=>Object.fromEntries(ids.map((id,i)=>[id,fn(id,i)]));
const norm=x=>Math.hypot(...x),rad=Math.PI/180,edgeTol=1e-10;
const sub=(a,b)=>a.map((v,i)=>v-b[i]),mix=(a,b,s)=>a.map((v,i)=>v+(b[i]-v)*s);
const dimensions=['translation','rotation','zoom'],orders=['speed','acceleration','jerk'];
const peaks=[15/8,10/Math.sqrt(3),60];
const fixed=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));

// Unit quaternion [w,x,y,z] for the project-wide rotation order Rz Rx Ry.
function product([a,b,c,d],[e,f,g,h]){
  return [a*e-b*f-c*g-d*h,a*f+b*e+c*h-d*g,a*g-b*h+c*e+d*f,a*h+b*g-c*f+d*e];
}
const conjugate=([w,x,y,z])=>[w,-x,-y,-z];
const unit=q=>{const d=norm(q);return q.map(v=>v/d);};
function quat(rot){
  const [x,y,z]=rot.map(v=>v*rad/2);
  return unit(product(product([Math.cos(z),0,0,Math.sin(z)],[Math.cos(x),Math.sin(x),0,0]),[Math.cos(y),0,Math.sin(y),0]));
}
function turn(a,b){
  let r=unit(product(conjugate(a),b));
  if(r[0]<0)r=r.map(v=>-v);
  const sine=norm(r.slice(1)),half=Math.atan2(sine,r[0]);
  return {half,axis:sine>1e-14?r.slice(1).map(v=>v/sine):[1,0,0]};
}
function rotate(a,r,s){
  const t=r.half*s,d=Math.sin(t);
  return unit(product(a,[Math.cos(t),...r.axis.map(v=>v*d)]));
}
function euler(q){
  const right=product(product(q,[0,1,0,0]),conjugate(q)).slice(1),
    forward=product(product(q,[0,0,1,0]),conjugate(q)).slice(1),
    up=product(product(q,[0,0,0,1]),conjugate(q)).slice(1);
  const cz=Math.hypot(forward[0],forward[1]),pitch=Math.atan2(forward[2],cz);
  const yaw=cz<1e-9?Math.atan2(right[1],right[0]):Math.atan2(-forward[0],forward[1]);
  const roll=cz<1e-9?0:Math.atan2(-right[2],up[2]);
  return [pitch,roll,yaw].map(v=>v/rad);
}
function barrier(a,b,box,c){
  const start=toLocal(box.frame,a),end=toLocal(box.frame,b),d=sub(end,start);
  let u0=0,u1=1;
  for(let i=0;i<3;i++){
    const lo=box.min[i]-c,hi=box.max[i]+c;
    if(Math.abs(d[i])<1e-12){
      if(start[i]<lo||start[i]>hi)return null;
    }else{
      const p=(lo-start[i])/d[i],q=(hi-start[i])/d[i];
      u0=Math.max(u0,Math.min(p,q));u1=Math.min(u1,Math.max(p,q));
      if(u0>u1)return null;
    }
  }
  return [u0,u1];
}
function req(distance,limits){
  return peaks.map((v,k)=>(v*distance/limits[k])**(1/(k+1)));
}
function distort(n){return fixed(2*Math.atan(2**(-n))/rad,10,130);}
function coefficient(u) {
  return [u*u*u*(10-15*u+6*u*u),30*u*u*(1-u)*(1-u),60*u*(1-u)*(1-2*u)];
}

export function install({GtaError}) {
  const saved=new WeakMap(),need=(ok,why)=>{if(!ok)throw new GtaError('cameraSettle: '+why);};
  function fields(x,allowed,label) {
    need(x!==null&&typeof x==='object'&&!isProxy(x)&&!Array.isArray(x),label+' needs a plain record');
    const p=Object.getPrototypeOf(x),keys=Reflect.ownKeys(x);
    need((p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null)&&keys.every(k=>
      typeof k==='string'&&(!allowed||allowed.includes(k))&&data(own(x,k))),label+' needs own data fields and no unexpected keys');
    return Object.assign(Object.create(null),Object.fromEntries(keys.map(k=>[k,own(x,k).value])));
  }
  function xyz(v,l,h,label){need(tuple(v,3,l,h),label+' needs bounded XYZ');return copy(v);}
  function bounded(v,label){
    need(tuple(v,2,0,120)&&own(v,0).value<=own(v,1).value,label+' needs [min,max] in 0..120 seconds');
    return copy(v);
  }
  function plan(input) {
    const {keys,limits,blockers={},clearanceM=0}=fields(input,['keys','limits','blockers','clearanceM'],'plan');
    need(num(clearanceM,0,10)&&range(keys,2,12),'need 2..12 marks and model clearance 0..10 m');
    const l=fields(limits,dimensions,'limits'),
      L=values(dimensions,d=>xyz(l[d],.001,10000,d+' speed/acceleration/jerk limits'));
    const bk=fields(blockers,null,'blockers'),names=Object.keys(bk).sort();
    need(names.length<=12&&names.every(nm)&&new Set(names.map(x=>x.toLowerCase())).size===names.length,'use up to 12 simple named blockers');
    const B=names.map(id=>{
      const b=fields(bk[id],['min','max','frame'],id+' blocker'),f=fields(b.frame,['pos','rot'],id+' frame');
      const min=xyz(b.min,-100,100,id+' min'),max=xyz(b.max,-100,100,id+' max');
      need(min.every((v,k)=>max[k]-v>=.001),id+' needs increasing local box extents');
      return {id,min,max,frame:{pos:xyz(f.pos,-10000,10000,id+' pos'),...axesFromRotation(xyz(f.rot,-360,360,id+' rot'))}};
    });
    const IDs=new Set(),K=copy(keys).map((k,i)=>{
      const {id,view,arriveS=i===0?[0,0]:[0,120],holdS=[0,0],moveS}=fields(k,['id','view','arriveS','holdS','moveS'],'key');
      need(nm(id)&&!IDs.has(id.toLowerCase()),'keys need distinct simple IDs');IDs.add(id.toLowerCase());
      need(i<keys.length-1||moveS===undefined,'last key must not declare another move');
      const {pos,rotDeg,fov}=fields(view,['pos','rotDeg','fov'],id+' view');
      need(num(fov,10,130),'vertical fov must be 10..130°');
      return {id,pos:xyz(pos,-10000,10000,id+' pos'),q:quat(xyz(rotDeg,-360,360,id+' rotDeg')),
        zoom:Math.log2(1/Math.tan(fov*rad/2)),arrive:bounded(arriveS,id+' arrival'),
        hold:bounded(holdS,id+' hold'),move:bounded(moveS??[0,120],id+' move')};
    });
    need(K[0].arrive[0]===0,'first key must permit arrival at zero');
    const block=(reason,witness)=>({...flags,state:'blocked',reason,witness});
    const reach=[[0,0]],legs=[];
    for(let i=0;i<K.length-1;i++){
      const a=K[i],b=K[i+1],rotation=turn(a.q,b.q),delta={
        translation:norm(sub(a.pos,b.pos)),rotation:2*rotation.half/rad,zoom:Math.abs(b.zoom-a.zoom),
      };
      for(const o of B){
        const hit=barrier(a.pos,b.pos,o,clearanceM);
        if(hit)return block('modeled-box-path',{from:a.id,to:b.id,blocker:o.id,fraction:hit,clearanceM});
      }
      const requirements=dimensions.flatMap(axis=>req(delta[axis],L[axis]).map((minimumS,j)=>({axis,rate:orders[j],minimumS})));
      const limiting=requirements.reduce((a,b)=>b.minimumS>a.minimumS?b:a);
      const minMove=Math.max(a.move[0],limiting.minimumS),maxMove=a.move[1],
        limit=a.move[0]>limiting.minimumS?{axis:'authored',rate:'minimum-move',minimumS:a.move[0]}:limiting;
      if(minMove>maxMove+edgeTol)return block('move-cap',{from:a.id,to:b.id,minMove,maxMove,limit});
      const last=reach.at(-1),arrival=[last[0]+a.hold[0]+minMove,last[1]+a.hold[1]+maxMove],
        w=[b.arrive[0],Math.min(b.arrive[1],i+1===K.length-1?120-b.hold[0]:120)],
        lo=Math.max(w[0],arrival[0]),hi=Math.min(w[1],arrival[1]);
      if(lo>hi+edgeTol)return block('arrival-window',{from:a.id,to:b.id,window:w,reachable:arrival,limit});
      reach.push(lo<=hi?[lo,hi]:[(lo+hi)/2,(lo+hi)/2]);
      legs.push({from:i,to:i+1,minMove,maxMove,delta,rotation,limit});
    }
    const arrive=new Array(K.length),holds=new Array(K.length);
    arrive[K.length-1]=reach.at(-1)[0];holds[K.length-1]=K.at(-1).hold[0];
    for(let i=K.length-2;i>=0;i--){
      const a=K[i],p=legs[i],next=arrive[i+1],lo=Math.max(reach[i][0],next-a.hold[1]-p.maxMove),
        hi=Math.min(reach[i][1],next-a.hold[0]-p.minMove);
      if(lo>hi+edgeTol)return block('numeric-schedule',{from:a.id,to:K[i+1].id});
      arrive[i]=lo<=hi?lo:(lo+hi)/2;
      const span=next-arrive[i],h=fixed(Math.max(a.hold[0],span-p.maxMove),a.hold[0],a.hold[1]);
      holds[i]=h;
      const t=span-h;
      p.startS=arrive[i]+h;p.endS=next;p.durationS=Math.max(0,t);
      if(t<p.minMove-edgeTol||t>p.maxMove+edgeTol)return block('numeric-duration',{from:a.id,to:K[i+1].id});
      p.peaks=values(dimensions,d=>p.durationS>edgeTol?peaks.map((v,k)=>v*p.delta[d]/p.durationS**(k+1)):peaks.map(()=>0));
    }
    const durationS=arrive.at(-1)+holds.at(-1);
    const out={...flags,state:'planned',durationS,clearanceM,
      keys:K.map((a,i)=>({id:a.id,arriveS:arrive[i],holdS:holds[i],arriveUs:Math.round(arrive[i]*1e6),holdUs:Math.round(holds[i]*1e6),window:reach[i]})),
      legs:legs.map(a=>({from:K[a.from].id,to:K[a.to].id,minMoveS:a.minMove,maxMoveS:a.maxMove,
        startS:a.startS,endS:a.endS,durationS:a.durationS,change:{...a.delta},limit:{...a.limit},peaks:structuredClone(a.peaks)}))};
    saved.set(out,{keys:K,legs,arrive,holds,durationS});
    return out;
  }

  function frame(original,atS) {
    const p=saved.get(original);need(p,'frame needs the original successful cameraSettle plan');
    need(num(atS,0,p.durationS),'atS outside authored camera duration');
    let i=p.arrive.findIndex(t=>t>atS+edgeTol)-1;
    if(i<0)i=p.keys.length-1;
    const a=p.keys[i],l=p.legs[i],hold=a.id;
    if(!l||atS<=l.startS+edgeTol||l.durationS<=edgeTol)
      return {...flags,state:'modeled',atS,phase:'hold',key:hold,
        view:{pos:[...a.pos],rotDeg:euler(a.q),fov:distort(a.zoom)},
        rates:values(dimensions,()=>[0,0])};
    const b=p.keys[i+1],u=fixed((atS-l.startS)/l.durationS,0,1),[s,du,ddu]=coefficient(u);
    return {...flags,state:'modeled',atS,phase:'move',from:a.id,to:b.id,u,
      view:{pos:mix(a.pos,b.pos,s),rotDeg:euler(rotate(a.q,l.rotation,s)),fov:distort(a.zoom+(b.zoom-a.zoom)*s)},
      rates:values(dimensions,d=>[l.delta[d]*du/l.durationS,l.delta[d]*ddu/l.durationS**2])};
  }
  return {globals:{cameraSettle:{plan,frame}}};
}
