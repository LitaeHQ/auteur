// Moving editorial crop across authored 2D screen tracks with exact interval reachability.
import {isProxy} from 'node:util/types';

const tags=['editorial reframe','moving crop','vertical video','portrait','look ahead','safe areas','off-axis preview'];
const ex=`const a=reframeTrack.plan({
  sourceAspect:16/9,outputAspect:9/16,retained:[1,.8],maxPanUVPerS:[.14,.14],
  shots:[{id:"walk",protect:{sign:[.18,.15,.82,.85]},keys:[
    {atS:0,prefer:[.2,.5],boxes:{sign:[.22,.35,.34,.65]}},
    {atS:2,boxes:{sign:[.45,.32,.56,.64]}},
    {atS:4,boxes:{sign:[.6,.33,.72,.69]}}
  ]}]
});`;
export const api=[{
  name:'reframeTrack.plan',sig:'reframeTrack.plan({sourceAspect,outputAspect,retained=[1],maxPanUVPerS,shots,ease="smooth"})',
  returns:'{state:"planned"|"blocked",reason?,attempts,cropSize?,shots?,durationS?,visualConfirmed:null,executed:false}',
  required:['state','source','attempts','visualConfirmed'],tags,example:ex+'return a',
  summary:'Offline. Follow moving supplied image boxes with a single-size editorial crop per edit, exact interpolated safe bands, per-axis pan caps and look-ahead against future keys. Reframe resets only at declared cuts. Does not read images or change the camera. See docs/reframe-track.md.',
},{
  name:'reframeTrack.frame',sig:'reframeTrack.frame(originalPlan,atS,side="right")',
  returns:'{state:"modeled",shot,rect,center,boxes,atS,panUVPerS,visualConfirmed:null}',
  required:['state','rect','visualConfirmed'],tags,example:ex+'return reframeTrack.frame(a,1)',
  summary:'Offline. Get continuous crop and protected boxes at a time; right/left selects the side at an authored cut. No automatic detection or pixel editing.',
},{
  name:'reframeTrack.view',sig:'reframeTrack.view(originalPlan,atS,sourceView,side="right")',
  returns:'{state:"modeled"|"refused",reason?,view?,aspect,rect,visualConfirmed:null}',
  required:['state','rect','visualConfirmed'],tags,
  example:ex+'return reframeTrack.view(a,1,{pos:[0,0,1.3],rotDeg:[0,0,0],fov:48})',
  summary:'Offline. For a virtual pinhole camera, convert the crop exactly to an off-axis playblast view when representable. It does not re-aim the camera to fake a crop. Camera optics or actual image stays untouched.',
}];

const flags={source:'authored-editorial-reframe',executed:false,visualConfirmed:null,runtimeCamera:null,
  limits:'Supplied rectilinear image tracks only, shared interpolation of crop and boxes, no detection, pixels, meshes, visual continuity or physical camera behavior.'};
const own=(x,k)=>Object.getOwnPropertyDescriptor(x,k),data=d=>d&&Object.hasOwn(d,'value');
const copy=x=>Array.from({length:x.length},(_,i)=>own(x,i)?.value);
const num=(x,lo,hi)=>Number.isFinite(x)&&lo<=x&&x<=hi;
const range=(x,lo,hi)=>!isProxy(x)&&Array.isArray(x)&&num(x.length,lo,hi)&&
  Array.from({length:x.length},(_,i)=>own(x,i)).every(data);
const tuple=(x,n,lo,hi)=>range(x,n,n)&&copy(x).every(a=>num(a,lo,hi));
const nm=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,31}$/i.test(x)&&!(x in Object.prototype)&&x!=='then';
const values=(ids,fn)=>Object.fromEntries(ids.map((id,i)=>[id,fn(id,i)]));
const rad=Math.PI/180,eps=1e-10;
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
const between=(a,b,u)=>a+(b-a)*u;
const mix=(a,b,u)=>a.map((v,i)=>between(v,b[i],u));
const widen=([a,b],d)=>[a-d,b+d];
const meet=([a,b],[c,d])=>[Math.max(a,c),Math.min(b,d)];
const invalid=([a,b])=>a>b+eps;
function feasible(a){return a[0]<=a[1]?a:[(a[0]+a[1])/2,(a[0]+a[1])/2];}

function localLimits(shot,key,size) {
  const ranges=size.map(w=>[w/2,1-w/2]),edges=ranges.map(()=>['source-low','source-high']);
  for(const role of shot.roles) {
    const b=key.boxes[role],s=shot.protect[role];
    for(let i=0;i<2;i++){
      const lo=b[i+2]+(.5-s[i+2])*size[i],hi=b[i]+(.5-s[i])*size[i];
      if(lo>ranges[i][0]){ranges[i][0]=lo;edges[i][0]=role+'-far';}
      if(hi<ranges[i][1]){ranges[i][1]=hi;edges[i][1]=role+'-near';}
    }
  }
  if(key.pin)for(let i=0;i<2;i++){
    if(key.pin[i]>ranges[i][0]){ranges[i][0]=key.pin[i];edges[i][0]='pin';}
    if(key.pin[i]<ranges[i][1]){ranges[i][1]=key.pin[i];edges[i][1]='pin';}
  }
  return {ranges,edges};
}
function track(shot,size,speeds,ease) {
  const K=shot.keys,local=K.map(k=>localLimits(shot,k,size)),forward=[],back=[],center=[];
  const vel=ease==='smooth'?1/1.5:1;
  const step=i=>speeds.map(v=>v*(K[i].atS-K[i-1].atS)*vel);
  const witness=(i,axis,why,details)=>({shot:shot.id,atS:K[i].atS,axis:axis===0?'x':'y',why,...details});
  for(let i=0;i<K.length;i++){
    const current=[];
    const d=i>0?step(i):null;
    for(let j=0;j<2;j++){
      const a=local[i].ranges[j],why=local[i].edges[j];
      if(invalid(a))return {fail:witness(i,j,'incompatible-frame',{required:a,edges:why})};
      const prev=i?widen(forward[i-1][j],d[j]):a,next=meet(a,prev);
      if(invalid(next))return {fail:witness(i,j,'pan-speed',{required:a,reachable:prev,edges:why,previousS:K[i-1].atS})};
      current.push(feasible(next));
    }
    forward.push(current);
  }
  for(let i=K.length-1;i>=0;i--){
    const d=i+1<K.length?step(i+1):null;
    back[i]=forward[i].map((r,j)=>feasible(d?meet(r,widen(back[i+1][j],d[j])):r));
  }
  for(let i=0;i<K.length;i++) {
    const d=i?step(i):null;
    center[i]=back[i].map((r,j)=>{
      const [a,b]=feasible(i?meet(r,widen([center[i-1][j],center[i-1][j]],d[j])):r);
      return clamp(K[i].prefer[j],a,b);
    });
  }
  for(let i=0;i<K.length;i++)for(let j=0;j<2;j++){
    const [a,b]=local[i].ranges[j],c=center[i][j],d=i?step(i)[j]:null;
    if(c<a-eps||c>b+eps||i&&Math.abs(c-center[i-1][j])>d+eps)
      return {fail:witness(i,j,'numeric-recheck',{center:c,required:[a,b]})};
  }
  return {center};
}
function rectAt(v,size){
  return [v[0]-size[0]/2,v[1]-size[1]/2,v[0]+size[0]/2,v[1]+size[1]/2];
}
function sizeFor(ar,aspect,retain){
  return [Math.min(1,ar/aspect)*retain,Math.min(1,aspect/ar)*retain];
}

export function install({GtaError}) {
  const saved=new WeakMap(),need=(ok,why)=>{if(!ok)throw new GtaError('reframeTrack: '+why);};
  function fields(x,allowed,label) {
    need(x!==null&&typeof x==='object'&&!isProxy(x)&&!Array.isArray(x),label+' needs a plain record');
    const p=Object.getPrototypeOf(x),keys=Reflect.ownKeys(x);
    need((p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null)&&keys.every(k=>
      typeof k==='string'&&(!allowed||allowed.includes(k))&&data(own(x,k))),label+' needs own data fields and no unexpected keys');
    return Object.assign(Object.create(null),Object.fromEntries(keys.map(k=>[k,own(x,k).value])));
  }
  function rect(v,label) {
    need(tuple(v,4,0,1),label+' needs [left,top,right,bottom] in normalized frame');
    const a=copy(v);need(a[0]<a[2]&&a[1]<a[3],label+' rectangle must be ordered');return a;
  }
  function parseShots(shots){
    need(range(shots,1,6),'supply 1..6 shots');
    const ids=new Set();
    let cursor=0,count=0;
    return copy(shots).map(s=>{
      const {id,protect,keys}=fields(s,['id','protect','keys'],'shot');
      need(nm(id)&&!ids.has(id.toLowerCase()),'shots need unique simple names');ids.add(id.toLowerCase());
      const P=fields(protect,null,id+' protect'),roles=Object.keys(P).sort();
      need(num(roles.length,1,8)&&roles.every(nm)&&new Set(roles.map(v=>v.toLowerCase())).size===roles.length,
        id+' needs 1..8 protected roles');
      const requirements=values(roles,k=>rect(P[k],id+' '+k+' safe region'));
      need(range(keys,2,16),id+' needs 2..16 box keys');
      count+=keys.length;need(count<=48,'up to 48 keys across all shots');
      let last=-1;
      const K=copy(keys).map((k,i)=>{
        const {atS,boxes,prefer,pin}=fields(k,['atS','boxes','prefer','pin'],id+' key');
        need(num(atS,0,120)&&(i===0?atS===cursor:atS>last),
          id+' keys must meet previous cut exactly (first starts at zero), then strictly increase');
        last=atS;
        const b=fields(boxes,roles,id+' key boxes'),s=values(roles,r=>rect(b[r],id+' '+r+' track'));
        if(prefer!==undefined)need(tuple(prefer,2,0,1),id+' prefer needs normalized coordinates');
        if(pin!==undefined)need(tuple(pin,2,0,1),id+' pin needs normalized coordinates');
        const mean=[0,1].map(j=>roles.reduce((n,r)=>n+(s[r][j]+s[r][j+2])/2,0)/roles.length);
        return {atS,boxes:s,prefer:prefer?copy(prefer):mean,pin:pin?copy(pin):null};
      });
      const fromS=cursor;
      cursor=last;
      return {id,roles,protect:requirements,keys:K,fromS,toS:last};
    });
  }
  function plan(input) {
    const {sourceAspect:AR,outputAspect:ar,retained=[1],maxPanUVPerS,ease='smooth',shots}=
      fields(input,['sourceAspect','outputAspect','retained','maxPanUVPerS','ease','shots'],'plan');
    need(num(AR,.4,4)&&num(ar,.4,4)&&tuple(maxPanUVPerS,2,0,5)&&
      (ease==='smooth'||ease==='linear')&&range(retained,1,8),'need bounded aspects, x/y pan caps, ease and 1..8 sizes');
    const sizes=copy(retained),speed=copy(maxPanUVPerS);
    need(sizes.every(r=>num(r,.05,1))&&new Set(sizes).size===sizes.length,'retained sizes must be distinct .05..1 fractions');
    const S=parseShots(shots),durationS=S.at(-1).toS,attempts=[];
    for(const scale of sizes){
      const size=sizeFor(ar,AR,scale),path=S.map(s=>track(s,size,speed,ease));
      const fail=path.find(a=>a.fail)?.fail;
      attempts.push({retained:scale,state:fail?'blocked':'planned',...(fail?{witness:fail}:{})});
      if(!fail){
        const p={...flags,state:'planned',retained:scale,cropSize:[...size],sourceAspect:AR,outputAspect:ar,ease,
          durationS,attempts,shots:S.map((s,i)=>({id:s.id,fromS:s.fromS,toS:s.toS,
            keys:s.keys.map((k,j)=>({atS:k.atS,center:[...path[i].center[j]]}))}))};
        saved.set(p,{S,path,size,ease,ar,AR,durationS});return p;
      }
    }
    return {...flags,state:'blocked',reason:'no-crop-track',attempts};
  }

  function frame(original,atS,side='right'){
    const q=saved.get(original);need(q,'frame requires the original successful reframeTrack plan');
    need(num(atS,0,q.durationS)&&(side==='right'||side==='left'),'time/side outside the authored cut schedule');
    const i=q.S.findIndex((s,j)=>atS<s.toS||atS===s.toS&&(side==='left'||j===q.S.length-1)),
      s=q.S[i],K=s.keys,P=q.path[i],idx=K.findIndex(a=>a.atS>=atS),b=K[idx],a=K[Math.max(0,idx-1)],
      u=idx===0?0:(atS-a.atS)/(b.atS-a.atS),v=q.ease==='smooth'?u*u*(3-2*u):u;
    const ca=P.center[Math.max(0,idx-1)],cb=P.center[idx],center=mix(ca,cb,v),crop=rectAt(center,q.size);
    const inverse=[crop[0],crop[1]],boxes=values(s.roles,r=>mix(a.boxes[r],b.boxes[r],v).map((n,j)=>(n-inverse[j%2])/q.size[j%2]));
    const atCut=i>0&&atS===s.fromS||i+1<q.S.length&&atS===s.toS;
    const atInternalKey=atS===b.atS&&idx>0&&idx<K.length-1;
    const factor=q.ease==='smooth'?6*u*(1-u):1;
    const firstRate=q.ease==='smooth'?[0,0]:P.center[0].map((n,j)=>(P.center[1][j]-n)/(K[1].atS-K[0].atS));
    return {...flags,state:'modeled',shot:s.id,atS,atCut,side,center,rect:crop,boxes,
      panUVPerS:atCut||q.ease==='linear'&&atInternalKey?null:idx===0?firstRate:ca.map((n,j)=>(cb[j]-n)*factor/(b.atS-a.atS))};
  }
  function view(original,atS,v,side='right'){
    const q=saved.get(original),f=frame(original,atS,side);
    const {pos,rotDeg,fov,opticalCenter=[.5,.5]}=fields(v,['pos','rotDeg','fov','opticalCenter'],'source view');
    need(tuple(pos,3,-100000,100000)&&tuple(rotDeg,3,-360,360)&&num(fov,10,130)&&tuple(opticalCenter,2,0,1),
      'need bounded source pinhole camera and normalized optical centre');
    const cx=copy(opticalCenter).map((v,i)=>(v-f.rect[i])/q.size[i]),vFov=2*Math.atan(Math.tan(fov*rad/2)*q.size[1])/rad;
    const meta={...flags,atS,shot:f.shot,rect:[...f.rect],aspect:q.ar};
    if(cx.some(v=>!num(v,-eps,1+eps)))return {...meta,state:'refused',reason:'optical-center-outside-renderer-range'};
    if(vFov<10-1e-10)return {...meta,state:'refused',reason:'crop-fov-below-renderer-range'};
    return {...meta,state:'modeled',view:{pos:copy(pos),rotDeg:copy(rotDeg),fov:Math.max(10,vFov),opticalCenter:cx.map(v=>clamp(v,0,1))}};
  }
  return {globals:{reframeTrack:{plan,frame,view}}};
}
