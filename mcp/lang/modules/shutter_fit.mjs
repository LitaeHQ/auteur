// Authored linear exposure and sinusoidal shutter averaging. No camera, game or file I/O.
import {isProxy} from 'node:util/types';

const tags=['shutter angle','rolling shutter','practical flicker','exposure','dimmer banding','motion smear','camera settings'];
const ex=`const p=shutterFit.plan({
  fps:30,frames:8,readoutS:.007,
  reference:{shutterS:1/60,fNumber:4,iso:200},
  ambient:{sign:[.1,.1,.1]},
  pulses:{lamp:{hz:120,depth:.8,mean:{sign:[.5,.4,.3]}}},
  settings:[
    {id:"sharp",angle:45,fNumber:4,iso:800},
    {id:"steady",angle:90,fNumber:4,iso:400},
    {id:"long",angle:180,fNumber:4,iso:200}
  ],
  targets:{sign:{min:[.58,.48,.38],max:[.62,.52,.42],maxBand:.02,maxStep:.02}},
  motion:{sign:{speedPxS:120,maxSmearPx:1.2,maxSkewPx:1.0}}
});`;
export const api=[{
  name:'shutterFit.plan',sig:'shutterFit.plan({fps,frames,readoutS=0,reference,ambient,pulses,settings,targets,motion?,direction="down"})',
  returns:'{state:"planned"|"blocked",source,choice?,attempts,sampleCount,executed:false,visualConfirmed:null}',
  required:['state','source','attempts','visualConfirmed'],tags,example:ex+'return p',
  summary:'Offline. Compare authored shutter/aperture/gain settings under sinusoidal practicals. Analytic exposure averaging separates row banding from adjacent-frame variation; enforce modeled RGB, smear and rolling-skew limits. Missing phase is treated as unknown, not zero. No real footage, sensor calibration, game or settings changes. See docs/shutter-fit.md.',
},{
  name:'shutterFit.row',sig:'shutterFit.row(originalPlan,settingId,frame,row01)',
  returns:'{state:"modeled",range,openS,closeS,exactWithinModel,executed:false,visualConfirmed:null}',
  required:['state','range','visualConfirmed'],tags,example:ex+'return shutterFit.row(p,"steady",3,.75)',
  summary:'Offline. Inspect exact modeled row timing and RGB bounds for either an accepted or rejected setting. Known phases can give a point value, while unknown phases retain uncertainty. Not measured output.',
}];

const flags={source:'authored-sinusoidal-shutter',executed:false,visualConfirmed:null,runtimeCamera:null,
  limits:'Ideal linear exposure and uniform sinusoidal emitters only. No PWM, clipping/tone map, actual sensor readout, noise, real shutter settings, measured light or game claims.'};
const own=(x,k)=>Object.getOwnPropertyDescriptor(x,k),data=d=>d&&Object.hasOwn(d,'value');
const copy=x=>Array.from({length:x.length},(_,i)=>own(x,i)?.value);
const num=(x,lo,hi)=>Number.isFinite(x)&&lo<=x&&x<=hi;
const range=(x,lo,hi)=>!isProxy(x)&&Array.isArray(x)&&num(x.length,lo,hi)&&
  Array.from({length:x.length},(_,i)=>own(x,i)).every(data);
const vec=(x,lo,hi)=>range(x,3,3)&&copy(x).every(a=>num(a,lo,hi));
const nm=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,31}$/i.test(x)&&!(x in Object.prototype)&&x!=='then';
const values=(ids,fn)=>Object.fromEntries(ids.map((id,i)=>[id,fn(id,i)]));
const tau=2*Math.PI,eps=1e-10,slices=8,zero=[0,0,0],rad=Math.PI/180;
function sinc(x){
  if(x===0)return 1;
  const s=Math.sin(x)/x;return Math.abs(s)<1e-14?0:s;
}
function sinRange(theta,span){
  if(span>=tau)return [-1,1];
  const a=theta%tau,b=a+span,lo=Math.sin(a),hi=Math.sin(b);
  const hits=x=>Math.ceil((a-x)/tau)<=Math.floor((b-x)/tau);
  return [hits(-Math.PI/2)?-1:Math.min(lo,hi),hits(Math.PI/2)?1:Math.max(lo,hi)];
}
const multiply=([a,b],n)=>n<0?[b*n,a*n]:[a*n,b*n];
const scaler=(lo,hi,scale)=>[lo.map(v=>Math.max(0,scale*v)),hi.map(v=>Math.max(0,scale*v))];


function sourceFor(S,common) {
  const pulse=common.pulses.map(p=>{
    const a=p.depth*sinc(Math.PI*p.hz*S.shutterS),w=tau*p.hz,advance=w/common.fps,span=w*common.readoutS;
    return {...p,a,w,advance,span,swing:2*Math.abs(a)*Math.sin(Math.min(Math.PI/2,span/2)),
      step:2*a*Math.sin(advance/2)};
  });
  const base=common.roles.map((id,j)=>common.ambient[id].map((v,c)=>v+pulse.reduce((n,p)=>n+p.mean[j][c],0)));
  const unknown=base.map((_,j)=>{
    const rows=[zero.slice(),zero.slice(),zero.slice()];
    for(const p of pulse)if(p.phase===null)for(let k=0;k<3;k++){
      rows[0][k]+=p.mean[j][k]*Math.abs(p.a);
      rows[1][k]+=p.mean[j][k]*p.swing;
      rows[2][k]+=p.mean[j][k]*Math.abs(p.step);
    }
    return rows;
  });
  // Known equal-frequency waves are coherent. Combine their phasors before
  // taking any interval bound, so opposite phases can genuinely cancel.
  const waves=base.map((_,j)=>zero.map((_,k)=>{
    const sum=new Map();
    for(const p of pulse)if(p.phase!==null&&p.mean[j][k]!==0&&p.a!==0){
      const o=sum.get(p.hz)??{x:0,y:0,w:p.w,advance:p.advance};
      const g=p.a*p.mean[j][k];o.x+=g*Math.cos(p.phase);o.y+=g*Math.sin(p.phase);sum.set(p.hz,o);
    }
    return [...sum.values()].map(({x,y,w,advance})=>{
      const a=Math.hypot(x,y);
      return {a,phase:Math.atan2(y,x),w,advance,step:2*a*Math.sin(advance/2)};
    });
  }));
  return {waves,base,unknown};
}
function waveSum(pulse,openS,spanS,step) {
  let lo=0,hi=0;
  for(const p of pulse){
    const theta=p.w*openS+p.phase;
    const shifted=step?theta+p.advance/2+Math.PI/2:theta;
    const r=multiply(sinRange(shifted,p.w*spanS),step?p.step:p.a);
    lo+=r[0];hi+=r[1];
  }
  return [lo,hi];
}
function inspect(common,S) {
  const {waves,base,unknown}=sourceFor(S,common),n=common.roles.length;
  const R=Array.from({length:n},()=>({lo:[Infinity,Infinity,Infinity],hi:[-Infinity,-Infinity,-Infinity],band:zero.slice(),step:zero.slice()}));
  for(let f=0;f<common.frames;f++) {
    const start=f/common.fps+S.shutterS/2,sub=common.readoutS?slices:1,span=common.readoutS/sub;
    for(let j=0;j<n;j++)for(let k=0;k<3;k++){
      let lo=Infinity,hi=-Infinity,step=0;
      for(let i=0;i<sub;i++){
        const theta=start+i*span,[l,h]=waveSum(waves[j][k],theta,span,false);
        lo=Math.min(lo,l);hi=Math.max(hi,h);
        if(f+1<common.frames) {
          const [a,b]=waveSum(waves[j][k],theta,span,true);
          step=Math.max(step,Math.abs(a),Math.abs(b));
        }
      }
      const t=R[j],u=unknown[j];
      t.lo[k]=Math.min(t.lo[k],lo+base[j][k]-u[0][k]);
      t.hi[k]=Math.max(t.hi[k],hi+base[j][k]+u[0][k]);
      t.band[k]=Math.max(t.band[k],hi-lo+u[1][k]);
      if(f+1<common.frames)t.step[k]=Math.max(t.step[k],step+u[2][k]);
    }
  }
  return {model:{waves,base,unknown},patches:values(common.roles,(_,i)=>{
    const q=R[i];return {signal:scaler(q.lo,q.hi,S.gain),
      band:q.band.map(v=>v*S.gain),step:common.frames>1?q.step.map(v=>v*S.gain):null};
  })};
}

export function install({GtaError}) {
  const saved=new WeakMap(),need=(ok,why)=>{if(!ok)throw new GtaError('shutterFit: '+why);};
  function fields(x,allowed,label) {
    need(x!==null&&typeof x==='object'&&!isProxy(x)&&!Array.isArray(x),label+' needs a plain record');
    const p=Object.getPrototypeOf(x),keys=Reflect.ownKeys(x);
    need((p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null)&&keys.every(k=>
      typeof k==='string'&&(!allowed||allowed.includes(k))&&data(own(x,k))),label+' needs own data fields and no unexpected keys');
    return Object.assign(Object.create(null),Object.fromEntries(keys.map(k=>[k,own(x,k).value])));
  }
  function names(x,lo,hi,label){
    const o=fields(x,null,label),ids=Object.keys(o).sort();
    need(num(ids.length,lo,hi)&&ids.every(nm)&&new Set(ids.map(k=>k.toLowerCase())).size===ids.length,
      label+' needs '+lo+'..'+hi+' distinct simple names');
    return {o,ids};
  }
  function rgb(v,lo,hi,label){need(vec(v,lo,hi),label+' needs bounded linear RGB');return copy(v);}
  function plan(input) {
    const {fps,frames,readoutS=0,reference,ambient,pulses,settings,targets,motion={},direction='down'}=
      fields(input,['fps','frames','readoutS','reference','ambient','pulses','settings','targets','motion','direction'],'plan');
    need(num(fps,1,240)&&Number.isInteger(frames)&&num(frames,1,120)&&num(readoutS,0,.2)&&
      (direction==='down'||direction==='up'),'need fps 1..240, frames 1..120, readout 0..0.2 s, and down/up direction');
    const ref=fields(reference,['shutterS','fNumber','iso'],'reference');
    need(num(ref.shutterS,1e-5,1)&&num(ref.fNumber,.5,64)&&num(ref.iso,25,1000000),'reference exposure is out of modeled range');
    const A=names(ambient,1,6,'ambient'),P=names(pulses,0,8,'pulses'),T=names(targets,1,6,'targets'),M=names(motion,0,8,'motion');
    const roles=A.ids,base=values(roles,id=>rgb(A.o[id],0,16,id+' ambient'));
    const oscill=P.ids.map(id=>{
      const {hz,depth,phaseDeg,mean}=fields(P.o[id],['hz','depth','phaseDeg','mean'],id+' pulse');
      need(num(hz,.01,20000)&&num(depth,0,1)&&(phaseDeg===undefined||num(phaseDeg,-360,360)),
        id+' needs bounded positive hz, depth 0..1, and an optional phaseDeg');
      const B=fields(mean,roles,id+' mean');
      return {id,hz,depth,phase:phaseDeg===undefined?null:phaseDeg*rad,
        mean:roles.map(r=>Object.hasOwn(B,r)?rgb(B[r],0,16,id+' '+r+' pulse mean'):zero.slice())};
    });
    const limits=T.ids.map(id=>{
      need(roles.includes(id),id+' target must name an ambient patch');
      const {min:m,max:x,maxBand,maxStep}=fields(T.o[id],['min','max','maxBand','maxStep'],id+' target');
      const min=rgb(m,0,64,id+' min'),max=rgb(x,0,64,id+' max');
      need(min.every((v,i)=>v<=max[i])&&(maxBand===undefined||num(maxBand,0,64))&&
        (maxStep===undefined||frames>1&&num(maxStep,0,64)),id+' needs ordered bands and adjacent-frame tests need more than one frame');
      return {id,min,max,maxBand,maxStep};
    });
    const moves=M.ids.map(id=>{
      const {speedPxS,maxSmearPx,maxSkewPx}=fields(M.o[id],['speedPxS','maxSmearPx','maxSkewPx'],id+' motion');
      need(num(speedPxS,0,100000)&&num(maxSmearPx,0,10000)&&
        (maxSkewPx===undefined||num(maxSkewPx,0,10000)),id+' needs bounded speed and smear/skew limits');
      return {id,speedPxS,maxSmearPx,maxSkewPx};
    });
    need(range(settings,1,24),'supply 1..24 settings');
    const IDs=new Set(),specs=copy(settings).map(s=>{
      const {id,angle,fNumber,iso,ndStops=0}=fields(s,['id','angle','fNumber','iso','ndStops'],'setting');
      need(nm(id)&&!IDs.has(id.toLowerCase()),'settings need distinct simple IDs');IDs.add(id.toLowerCase());
      need(num(angle,1,360)&&num(fNumber,.5,64)&&num(iso,25,1000000)&&num(ndStops,0,18),id+' invalid setting values');
      const shutterS=angle/360/fps,gain=shutterS/ref.shutterS*(iso/ref.iso)*(ref.fNumber/fNumber)**2*2**(-ndStops);
      need(num(gain,1e-8,100000),id+' modeled exposure gain is out of bounds');
      return {id,angle,fNumber,iso,ndStops,shutterS,shutterUs:Math.round(shutterS*1e6),gain};
    });
    const common={fps,frames,readoutS,direction,roles,ambient:base,pulses:oscill},catalog=new Map(),attempts=[];
    let choice=null;
    for(const S of specs){
      const {model,patches}=inspect(common,S);
      const failures=[],motionMetrics=values(moves.map(m=>m.id),(_,i)=>{
        const m=moves[i];return {smearPx:m.speedPxS*S.shutterS,skewPx:m.speedPxS*readoutS};
      });
      const limit=(v,min,max,role,edge,channel)=>{
        if(v<min-eps)failures.push({role,edge,channel,found:v,limit:min,side:'min'});
        if(v>max+eps)failures.push({role,edge,channel,found:v,limit:max,side:'max'});
      };
      for(const {id,min,max,maxBand,maxStep} of limits){
        const p=patches[id];
        for(let k=0;k<3;k++){
          limit(p.signal[0][k],min[k],Infinity,id,'signal',k);
          limit(p.signal[1][k],-Infinity,max[k],id,'signal',k);
          if(maxBand!==undefined)limit(p.band[k],-Infinity,maxBand,id,'row-band',k);
          if(maxStep!==undefined)limit(p.step[k],-Infinity,maxStep,id,'frame-step',k);
        }
      }
      for(const m of moves){
        const d=motionMetrics[m.id];limit(d.smearPx,-Infinity,m.maxSmearPx,m.id,'smear');
        if(m.maxSkewPx!==undefined)limit(d.skewPx,-Infinity,m.maxSkewPx,m.id,'readout-skew');
      }
      const state=failures.length?'blocked':'planned';
      attempts.push({id:S.id,state,failures:failures.slice(0,2),failureCount:failures.length});
      if(!choice&&state==='planned')choice={...S,patches,motion:motionMetrics};
      catalog.set(S.id,{S,model});
    }
    const p={...flags,state:choice?'planned':'blocked',attempts,sampleCount:{frames,rowIntervals:readoutS?slices:1},
      ...(choice?{choice}:{})};
    saved.set(p,{common,catalog});return p;
  }
  function row(p,id,frame,row01){
    const q=saved.get(p),V=q?.catalog.get(id);
    need(V,'row needs the original plan and specified setting');
    const {common:c}=q,{S,model:m}=V;
    need(Number.isInteger(frame)&&num(frame,0,c.frames-1)&&num(row01,0,1),'frame and normalized row outside authored shot');
    const y=c.direction==='down'?row01:1-row01,openS=frame/c.fps+y*c.readoutS,closeS=openS+S.shutterS;
    const report=values(c.roles,(_,i)=>{
      const base=m.base[i],u=m.unknown[i][0],l=[],h=[];
      for(let k=0;k<3;k++){
        const [a,b]=waveSum(m.waves[i][k],openS+S.shutterS/2,0,false);
        l.push(a+base[k]-u[k]);h.push(b+base[k]+u[k]);
      }
      return scaler(l,h,S.gain);
    });
    const exactWithinModel=m.unknown.every(a=>a[0].every(v=>v===0));
    return {...flags,state:'modeled',id,frame,row01,openS,closeS,openUs:Math.round(openS*1e6),closeUs:Math.round(closeS*1e6),
      gain:S.gain,range:report,exactWithinModel};
  }
  return {globals:{shutterFit:{plan,row}}};
}
