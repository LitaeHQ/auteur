// Timed single-take camera routing through a supplied moving proxy set.
import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';
import {axesFromRotation,toLocal,toWorld} from './spatial.mjs';
import {sightBoxChord} from './actor_sight.mjs';

const tags=['timed chase route','moving camera','moving occluders','continuous sightline','native playblast','timed dolly','authored framing'];
const demo='const b={name:"Handoff walk",fps:24,frames:24,boxes:{parcel:{pos:[0,0,1.3],min:[-.25,-.2,-.25],max:[.25,.2,.25]}},motion:{parcel:[{frame:0,pos:[0,0,1.3]},{frame:24,pos:[.6,.3,1.3]}]},gates:[{frame:0,eyes:{a:{pos:[-1,-5,1.4]}}},{frame:12,eyes:{b:{pos:[0,-5,1.5]},rise:{pos:[0,-5,2]}}},{frame:24,eyes:{c:{pos:[1,-5,1.4]}}}],aim:{weights:{parcel:1}},sight:{center:{role:"parcel",local:[0,0,0]}},formats:{wide:{raster:[160,90]}},fovs:[45]};const p=chaseRoute.plan(b);';
export const api=[
  {name:'chaseRoute.plan',sig:'chaseRoute.plan({name,fps,frames,boxes,motion?,gates,aim,sight,formats,fovs,cues?,limits?})',tags,
    returns:'{state,reason?,routeKey?,draft?,clearanceModel,visibilityModel,work,visualConfirmed:null}',
    required:['state','work','visualConfirmed'],example:demo+'return p;',
    summary:'Offline. Choose permitted camera marks at timed gates, preserving continuous swept eye/ray clearance, independent moving framing and exact native-frame proxy ownership in each format. Geometry is authored; no world, mesh, motion smoothing or game certification.'},
  {name:'chaseRoute.check',sig:'chaseRoute.check(brief,draft)',tags,
    returns:'{state,routeKey?,draft?,visualConfirmed:null}',required:['state','visualConfirmed'],
    example:demo+'return chaseRoute.check(b,p.draft);',
    summary:'Offline. Independently re-submit each exact camera mark on the unchanged supplied tracks and verify native raster and continuous geometry; never accept a copied result as proof.'},
  {name:'chaseRoute.edge',sig:'chaseRoute.edge(brief,{fromFrame,from,to,fov,format?,samples?})',tags,
    returns:'{state,reason?,fractionWitness?,image?,samples?,visualConfirmed:null}',required:['state','visualConfirmed'],
    example:demo+'return chaseRoute.edge(b,{fromFrame:0,from:"a",to:"b",fov:45,format:"wide",samples:[0,6,12]});',
    summary:'Offline. Inspect any authored offered single edge, including subframe blockers, and optionally attach actual proxy diagnostic frames. A rejected edge is never an approved route.'},
  {name:'chaseRoute.frame',sig:'chaseRoute.frame(original,atFrame)',tags,returns:'{state,atFrame,view,poses,routeKey,visualConfirmed:null}',
    required:['state','view','poses','visualConfirmed'],example:demo+'return chaseRoute.frame(p,10);',
    summary:'Offline. Read the actual camera and box pose in the verified modeled shot at a native frame coordinate. Fractional authored geometry, not an interpolated view of a real recording.'},
  {name:'chaseRoute.preview',sig:'chaseRoute.preview(original,{format,fromFrame?,toFrame?,previewFps?,strip?})',tags,
    returns:'{state,routeKey,artifacts,visualConfirmed:null}',required:['state','routeKey','visualConfirmed'],
    example:demo+'return chaseRoute.preview(p,{format:"wide",previewFps:8});',
    summary:'Offline. Render a real timed APNG/strip on the single moving native take with marked cues. Preview uses the verified camera route and authored scene, not an external camera.'},
  {name:'chaseRoute.handoff',sig:'chaseRoute.handoff(original)',tags,returns:'{format,routeKey,clock,draft,route,turnover,visualConfirmed:null}',
    required:['format','routeKey','clock','draft','turnover','visualConfirmed'],example:demo+'return chaseRoute.handoff(p);',
    summary:'Offline. Export exact named gates, native clock and motion-scope receipts plus an editable MissingReference draft turnover. Recheck the route against the original authorship; no live camera support or linked proxy passed as footage.'}
];
const R=Math.PI/180,EPS=1e-8,MAX_FRAMES=120,MAX_RASTER=720,
  numeric=(v,a,b)=>Number.isFinite(v)&&v>=a&&v<=b,int=(v,a,b)=>Number.isInteger(v)&&numeric(v,a,b),
  id=v=>typeof v==='string'&&/^[a-z][a-z0-9_-]{0,22}$/i.test(v)&&!(v in Object.prototype)&&v!=='then',
  vec=(v,n,a,b)=>Array.isArray(v)&&v.length===n&&v.every(x=>numeric(x,a,b)),
  add=(a,b)=>a.map((v,i)=>v+b[i]),sub=(a,b)=>a.map((v,i)=>v-b[i]),mul=(a,n)=>a.map(v=>v*n),
  mix=(a,b,t)=>add(a,mul(sub(b,a),t)),norm=a=>Math.hypot(...a),micro=n=>Math.round(n*1e6)||0,
  hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const flags={source:'authored-timed-chase-proxy',executed:false,visualConfirmed:null,worldClearance:null,runtimeCamera:null,
  clearanceModel:'Piecewise affine camera center and fixed-orientation moving OBBs, conservatively inflated in the local box axes.',
  visibilityModel:'Required point sight rays certified across those affine intervals; independent nearest-solid proxy ownership sampled at each integer native frame.',
  limits:'Only the supplied virtual boxes and finite offered camera gates; no real mesh, light, collision, camera capability, game, or smooth-acceleration claim. Velocity is piecewise constant, with explicit join delta caps.'};
function copy(raw,need){
  let limit=17000;
  function one(o,depth){
    need(--limit>0&&depth<=11,'bounded acyclic own data required');
    if(o===null||typeof o==='number'||typeof o==='boolean'||typeof o==='string')return o;
    need(o!==null&&typeof o==='object'&&!isProxy(o),'plain records or dense arrays required');
    const arr=Array.isArray(o),p=Object.getPrototypeOf(o),keys=Reflect.ownKeys(o);
    need(arr||p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null,'plain records required');
    if(arr)need(keys.pop()==='length'&&keys.length===o.length&&keys.length<=96,'bounded arrays required');
    const entries=keys.map((k,i)=>{
      need(typeof k==='string'&&k.length<=40&&(!arr||k===String(i)),'unexpected property');
      const d=Object.getOwnPropertyDescriptor(o,k);
      need(Object.hasOwn(d,'value'),'no accessors in authored camera paths');
      return [k,one(d.value,depth+1)];
    });
    return arr?entries.map(k=>k[1]):Object.fromEntries(entries);
  }
  return one(raw,0);
}
function at(K,t){
  if(K.length===1)return K[0].pos;
  const i=K.findIndex(q=>q.frame>=t);
  if(i<0)return K.at(-1).pos;
  if(i===0)return K[0].pos;
  const a=K[i-1],b=K[i];
  return mix(a.pos,b.pos,(t-a.frame)/(b.frame-a.frame));
}
function center(box){return box.min.map((x,i)=>(x+box.max[i])*.5);}
function gateTrack(c,id,frame){return {pos:at(c.motion[id],frame),...c.axes[id]};}
function aimAt(c,frame){
  return add(c.aim.offset,c.aim.items.reduce((v,[k,w])=>add(v,mul(toWorld(gateTrack(c,k,frame),center(c.boxes[k])),w)),[0,0,0]));
}
function modeled(c,pos,frame,fov){
  const [x,y,z]=sub(aimAt(c,frame),pos),flat=Math.hypot(x,y);
  if(flat<=1e-6)return null;
  return {view:{pos,rotDeg:[Math.atan2(z,flat)/R,0,Math.atan2(-x,y)/R],fov},
    poses:Object.fromEntries(c.roles.map(k=>[k,{pos:at(c.motion[k],frame),rotDeg:c.boxes[k].rotDeg}]))};
}
export function install({globals,GtaError,s}){
  const originals=new WeakMap(),tokens=new WeakMap(),need=(v,why)=>{if(!v)throw new GtaError('chaseRoute: '+why);};
  function fields(x,keys,label){
    need(x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).every(k=>keys===null||keys.includes(k)),
      'invalid '+label+' fields');return x;
  }
  function names(x,m,M,label){
    const l=Object.entries(fields(x,null,label));
    need(int(l.length,m,M)&&l.every(([k])=>id(k))&&new Set(l.map(([k])=>k.toLowerCase())).size===l.length,
      label+' needs '+m+'..'+M+' distinct names');return l;
  }
  function declaration(raw){
    const input=fields(copy(raw,need),['name','fps','frames','boxes','motion','gates','aim','sight','formats','fovs','cues','limits'],'brief'),
      {name,fps,frames}=input;
    need(typeof name==='string'&&name.length&&name.length<=72&&name===name.trim()&&!/[\u0000-\u001f\u007f]/.test(name)&&
      int(fps,12,60)&&int(frames,4,MAX_FRAMES),'name the shot and native frame clock');
    const B=Object.fromEntries(names(input.boxes,1,12,'boxes').map(([k,b])=>{
      fields(b,['pos','rotDeg','min','max','colour'],k+' box');
      const {pos,min,max,rotDeg=[0,0,0],colour}=b;
      need(vec(pos,3,-4000,4000)&&vec(rotDeg,3,-360,360)&&vec(min,3,-39,39)&&vec(max,3,-39,39)&&
        min.every((v,i)=>max[i]-v>=.005)&&(colour===undefined||typeof colour==='string'&&/^#[a-f0-9]{6}$/i.test(colour)),k+' invalid box');
      return [k,{pos,min,max,rotDeg,...(colour===undefined?{}:{colour})}];
    })),roles=Object.keys(B),axes=Object.fromEntries(roles.map(k=>[k,axesFromRotation(B[k].rotDeg)]));
    const tracks=fields(input.motion??{},roles,'motion'),motion=Object.fromEntries(roles.map(k=>{
      if(!Object.hasOwn(tracks,k))return [k,[{frame:0,pos:B[k].pos}]];
      const list=tracks[k];
      need(Array.isArray(list)&&int(list.length,2,14),k+' native positions need 2..14 keys');
      let last=-1;
      const K=list.map((v,i)=>{
        const x=fields(v,['frame','pos'],k+' motion key');
        need(int(x.frame,0,frames)&&(i?x.frame>last:x.frame===0)&&vec(x.pos,3,-4000,4000),k+' invalid motion key');
        last=x.frame;return x;
      });
      need(last===frames,k+' motion needs a terminal key at the native shot end');
      return [k,K];
    }));
    need(Array.isArray(input.gates)&&int(input.gates.length,2,10),'use 2..10 timed camera gates');
    let last=-1,offers=0;
    const gates=input.gates.map((q,i)=>{
      const x=fields(q,['frame','eyes'],'gate');
      need(int(x.frame,0,frames)&&(i?x.frame-last>=Math.ceil(fps*.05):x.frame===0),
        'gates need strictly increasing native frames, 50 ms apart, starting at zero');
      last=x.frame;
      const eyes=names(x.eyes,1,6,'gate eyes').map(([id,y])=>{
        const a=fields(y,['pos','penaltyM'],'eye'),{pos,penaltyM=0}=a;
        need(vec(pos,3,-4000,4000)&&numeric(penaltyM,0,20),'invalid offered camera position or penalty');
        return {id,pos,penaltyM};
      });
      offers+=eyes.length;return {frame:x.frame,eyes};
    });
    need(last===frames&&offers<=40,'end camera gates at native shot end and offer at most 40 positions total');
    const A=fields(input.aim,['weights','offset'],'aim'), W=names(A.weights,1,4,'aim roles'), aimRoles=W.map(([k])=>k);
    const {offset=[0,0,0]}=A;
    need(aimRoles.every(k=>Object.hasOwn(B,k))&&W.every(([,v])=>numeric(v,.005,40))&&vec(offset,3,-10,10),
      'aim uses supplied positive role weights and a finite offset');
    const total=W.reduce((a,[,w])=>a+w,0),aim={items:W.map(([k,w])=>[k,w/total]),offset};
    const sight=names(input.sight,1,8,'protected sight marks').map(([id,q])=>{
      const v=fields(q,['role','local'],'mark'),b=Object.hasOwn(B,v.role)?B[v.role]:null;
      need(b&&aimRoles.includes(v.role)&&vec(v.local,3,-40,40)&&v.local.every((x,j)=>numeric(x,b.min[j],b.max[j])),
        'sight must name a watched subject and in-box local mark');
      return {id,role:v.role,local:v.local};
    });
    need(aimRoles.every(k=>sight.some(q=>q.role===k)),'each watched role needs at least one protected sight mark');
    const formats=names(input.formats,1,3,'screen formats').map(([id,q])=>{
      const x=fields(q,['raster','safe','minProjectedPx','minVisible'],'format'),
        {raster,safe=[.05,.05,.95,.95],minProjectedPx=20,minVisible=.65}=x;
      need(vec(raster,2,64,240)&&int(raster[0],96,240)&&int(raster[1],64,180)&&raster[0]*raster[1]<=32400&&
        numeric(raster[0]/raster[1],.4,4)&&vec(safe,4,0,1)&&safe[2]-safe[0]>=.01&&safe[3]-safe[1]>=.01&&
        int(minProjectedPx,1,6000)&&numeric(minVisible,.05,1),'invalid format, raster or protected image thresholds');
      return {id,raster,aspect:raster[0]/raster[1],safe,minProjectedPx,minVisible};
    });
    const fovs=input.fovs;
    need(Array.isArray(fovs)&&int(fovs.length,1,4)&&fovs.every((x,i)=>numeric(x,10,130)&&(!i||x-fovs[i-1]>=.1)),
      'offer up to four increasing fixed vertical fields of view');
    const cues=input.cues??[];
    need(Array.isArray(cues)&&int(cues.length,0,12),'at most 12 native cue markers');
    const marks=cues.map(x=>{
      const v=fields(x,['id','frame'],'cue');
      need(id(v.id)&&int(v.frame,0,frames-1),'invalid native cue');return v;
    });
    need(new Set(marks.map(k=>k.id.toLowerCase())).size===marks.length,'duplicate cue id');
    const L=fields(input.limits??{},['radiusM','speedMps','climbMps','joinDeltaMps','panDegS','tiltDegS','edgeBudget','rasterBudget'],'limits'),
      {radiusM=.18,speedMps=4,climbMps=2.5,joinDeltaMps=4,panDegS=80,tiltDegS=65,edgeBudget=200,rasterBudget=MAX_RASTER}=L;
    need(numeric(radiusM,.01,2)&&numeric(speedMps,.05,40)&&numeric(climbMps,.05,15)&&numeric(joinDeltaMps,.01,80)&&
      numeric(panDegS,.05,500)&&numeric(tiltDegS,.05,500)&&int(edgeBudget,1,400)&&int(rasterBudget,1,MAX_RASTER),'invalid camera or search limits');
    return {name,fps,frames,boxes:B,roles,aimRoles,axes,motion,gates,aim,sight,formats,fovs,cues:marks,
      limits:{radiusM,speedMps,climbMps,joinDeltaMps,panDegS,tiltDegS,edgeBudget,rasterBudget},
      key:hash(input)};
  }
  function checkDeps(){need(globals.framingFollow?.audit&&globals.playblast?.sheet,'framingFollow and Playblast must be installed');}
  const fpsAt=(c,f0,f)=> (f-f0)/c.fps;
  function makeEdge(c,i,L,H){
    const A=c.gates[i],B=c.gates[i+1],start=A.frame,end=B.frame,span=end-start,dt=span/c.fps,d=sub(H.pos,L.pos);
    return {A,B,L,H,start,end,span,dt,length:norm(d),velocity:mul(d,1/dt),eye:f=>mix(L.pos,H.pos,(f-start)/span)};
  }
  function geometry(c,e,fov){
    const {L,H,start,end,dt,velocity}=e,limit=c.limits;
    const base={fromFrame:start,toFrame:end,from:L.id,to:H.id,fov},refuse=(reason,w)=>({...base,state:'blocked',reason,witness:w});
    const speed=e.length/dt,climb=Math.abs(velocity[2]);
    if(speed>limit.speedMps+EPS||climb>limit.climbMps+EPS)return refuse('camera-speed-or-climb',{speedUmS:micro(speed),climbUmS:micro(climb)});
    const knots=[...new Set([start,end,...c.roles.flatMap(k=>c.motion[k].map(p=>p.frame).filter(f=>f>start&&f<end))])].sort((a,b)=>a-b);
    for(let i=1;i<knots.length;i++){
      const lo=knots[i-1],hi=knots[i],Ea=e.eye(lo),Eb=e.eye(hi);
      for(const k of c.roles){
        const O0=gateTrack(c,k,lo),O1=gateTrack(c,k,hi),E0=toLocal(O0,Ea),E1=toLocal(O1,Eb),b=c.boxes[k],
          loBody=b.min.map(x=>x-limit.radiusM),hiBody=b.max.map(x=>x+limit.radiusM);
        const body=sightBoxChord(E0,E0,E1,E1,loBody,hiBody)[0];
        const witness=(v,x={})=>{
          const atFrame=lo+v.from*(hi-lo),exitFrame=lo+v.through*(hi-lo);
          return {blocker:k,piece:[lo,hi],atFrame,exitFrame,atMicroFrame:micro(atFrame),exitMicroFrame:micro(exitFrame),
            interiorOnly:v.from>0&&v.through<1,closedLo:v.closedLo,closedHi:v.closedHi,...x};
        };
        if(body)return refuse('moving-eye-clearance',witness(body));
        for(const target of c.sight){
          if(target.role===k)continue;
          const p=toLocal(O0,toWorld(gateTrack(c,target.role,lo),target.local)),
            q=toLocal(O1,toWorld(gateTrack(c,target.role,hi),target.local));
          const hit=sightBoxChord(E0,p,E1,q,b.min,b.max)[0];
          if(hit)return refuse('moving-sight-obstruction',witness(hit,{target:target.id,role:target.role}));
        }
      }
    }
    const subjects=Object.fromEntries(c.aimRoles.map(k=>{
      const b=c.boxes[k],K=[start,...c.motion[k].map(p=>p.frame).filter(f=>f>start&&f<end),end];
      return [k,{min:b.min,max:b.max,rotDeg:b.rotDeg,keys:K.map(f=>[fpsAt(c,start,f),at(c.motion[k],f)])}];
    }));
    const normalized=[...new Set(Object.values(subjects).flatMap(q=>q.keys.map(k=>k[0])))].sort((a,b)=>a-b),
      eye={keys:[[0,L.pos],[dt,H.pos]]},checked={};
    for(const f of c.formats){
      const input={durationS:dt,eye,subjects,presets:{lock:{weights:Object.fromEntries(c.aim.items),offset:c.aim.offset}},
        fovs:[fov],beats:{watch:{fromS:0,toS:dt,subjects:c.aimRoles,safe:f.safe}},aspect:f.aspect,
        limits:{panDegS:c.limits.panDegS,tiltDegS:c.limits.tiltDegS,maxDepth:8,maxWork:6000}};
      const r=globals.framingFollow.audit(input,{fov,aims:normalized.map(()=> 'lock')});
      if(r.state!=='checked'){
        const v=r.failure;
        return {...base,state:r.state==='blocked'?'blocked':'inconclusive',reason:'continuous-framing',
          witness:{format:f.id,detail:v?.reason??r.reason??null,atFrame:v?start+v.atS*c.fps:null,role:v?.subject??v?.id??null}};
      }
      checked[f.id]=r.work;
    }
    return {...base,state:'checked',nativePieces:knots.length-1,checked,
      speedUmS:micro(speed),climbUmS:micro(climb),lengthUm:micro(e.length)};
  }
  function picture(c,e,fov,f,times,attach){
    const rows=times.map(atFrame=>{
      const model=modeled(c,e.eye(atFrame),atFrame,fov);
      need(model,'view crosses a vertical aim pole');
      return {atS:atFrame/c.fps,view:model.view,poses:model.poses};
    });
    return globals.playblast.sheet({boxes:c.boxes,frames:rows,focus:c.aimRoles,width:f.raster[0],height:f.raster[1],attach});
  }
  function raster(c,e,fov,work){
    const proofs={};
    for(const F of c.formats){
      const rows=Object.fromEntries(c.aimRoles.map(k=>[k,{minProjectedPx:Infinity,minVisiblePermille:1000,
        atProjected:e.start,atVisible:e.start}]));
      for(let f=e.start;f<e.end;f+=6){
        const N=Math.min(6,e.end-f);
        if(work.tiles+N>c.limits.rasterBudget)return {state:'inconclusive',reason:'raster-budget'};
        work.tiles+=N;
        const q=picture(c,e,fov,F,Array.from({length:N},(_,i)=>f+i),false);
        for(const [j,g] of q.frames.entries()){
          const t=f+j;
          if(g.cameraInside.length)return {state:'blocked',reason:'proxy-camera-inside',atFrame:t,format:F.id,box:g.cameraInside[0]};
          for(const role of c.aimRoles){
            const [projectedPx,visiblePx,occludedPx,tiedPx]=g.stats[q.palette.findIndex(k=>k[0]===role)],ratio=projectedPx?visiblePx/projectedPx:0,R=rows[role];
            if(projectedPx<F.minProjectedPx||ratio+EPS<F.minVisible)return {state:'blocked',reason:
              projectedPx<F.minProjectedPx?'proxy-too-small':'proxy-occluded-or-tied',atFrame:t,format:F.id,role,projectedPx,visiblePx,occludedPx,tiedPx};
            if(projectedPx<R.minProjectedPx){R.minProjectedPx=projectedPx;R.atProjected=t;}
            const p=Math.floor(ratio*1000+EPS);
            if(p<R.minVisiblePermille){R.minVisiblePermille=p;R.atVisible=t;}
          }
        }
      }
      proofs[F.id]={nativeFrames:e.span,roles:rows};
    }
    return {state:'checked',proofs};
  }
  const workInit=()=>({testedEdges:0,tiles:0,routesRechecked:0,joinRefusals:0,rasterRefusals:0,unknownEdges:0});
  function issue(report,issues,tally){
    const reason=report.reason;
    tally[reason]=(tally[reason]??0)+1;
    if(issues.length<12&&!issues.some(x=>x.reason===reason&&x.fromFrame===report.fromFrame&&x.from===report.from&&x.to===report.to))
      issues.push(report);
  }
  function mint(c,result,fov,work,issues,rejections,optimal){
    const clocks={fps:c.fps,frames:c.frames,sourceFrameZero:0},
      edges=result.map(k=>({geometry:k.result,raster:k.read.proofs})),choices=[result[0].edge.L.id,...result.map(k=>k.edge.H.id)],
      draft={fov,choices},route=[{frame:0,id:choices[0],xyzUm:result[0].edge.L.pos.map(micro)},
        ...result.map(k=>({frame:k.edge.end,id:k.edge.H.id,xyzUm:k.edge.H.pos.map(micro)}))];
    const routeKey=hash({briefKey:c.key,draft,edgeProofs:edges,clock:clocks});
    const lengthUm=micro(result.reduce((q,k)=>q+k.edge.length,0)),
      preferenceUm=micro(result[0].edge.L.penaltyM+result.reduce((q,k)=>q+k.edge.H.penaltyM,0)),
      joinDeltaUmS=result.slice(1).map((k,i)=>micro(norm(sub(k.edge.velocity,result[i].edge.velocity))));
    const report=structuredClone({...flags,state:'planned',routeKey,briefKey:c.key,clock:clocks,draft,route,proofs:edges,work,
      issues,rejections,objectiveProven:optimal,completeNativeRaster:true,lengthUm,preferenceUm,joinDeltaUmS});
    originals.set(report,{c,result,fov,routeKey,draft,route,clocks});
    return report;
  }
  const failed=(work,issues,rejections,state,reason)=>structuredClone({...flags,state,reason,routeKey:null,work,issues,rejections});
  function plan(raw){
    checkDeps();
    const c=declaration(raw),work=workInit(),issues=[],rejections={},cache=new Map();
    let budget=null;
    for(const fov of c.fovs){
      for(let attempt=0;attempt<=c.limits.edgeBudget;attempt++){
        let paths=c.gates[0].eyes.map(L=>({L,previous:null,step:null,cost:L.penaltyM,maxChange:0}));
        for(let i=0;i<c.gates.length-1;i++){
          const next=new Map();
          for(const p of paths)for(const H of c.gates[i+1].eyes){
            const L=p.step?p.step.edge.H:p.L,k=[fov,i,L.id,H.id].join('/');let v=cache.get(k);
            if(!v){
              if(work.testedEdges>=c.limits.edgeBudget){budget='edge-budget';break;}
              work.testedEdges++;
              const e=makeEdge(c,i,L,H),result=geometry(c,e,fov);
              v={edge:e,result,read:null};cache.set(k,v);
              if(result.state!=='checked'){issue(result,issues,rejections);if(result.state==='inconclusive')work.unknownEdges++;}
            }
            if(v.result.state!=='checked'||v.read?.state==='blocked')continue;
            const d=p.step?norm(sub(v.edge.velocity,p.step.edge.velocity)):0;
            if(d>c.limits.joinDeltaMps+EPS){
              work.joinRefusals++;
              issue({state:'blocked',reason:'join-velocity-delta',fromFrame:v.edge.start,from:L.id,to:H.id,previous:p.step.edge.L.id,
                witnessedUmS:micro(d),limitUmS:micro(c.limits.joinDeltaMps)},issues,rejections);continue;
            }
            const n={step:v,previous:p,cost:p.cost+v.edge.length+H.penaltyM,maxChange:Math.max(p.maxChange,d)},
              slot=L.id+'/'+H.id,old=next.get(slot);
            if(!old||n.cost<old.cost-EPS||Math.abs(n.cost-old.cost)<=EPS&&n.maxChange<old.maxChange)next.set(slot,n);
          }
          paths=[...next.values()];
          if(!paths.length||budget)break;
        }
        if(budget)return failed(work,issues,rejections,'inconclusive',budget);
        const best=paths.sort((a,b)=>a.cost-b.cost||a.maxChange-b.maxChange)[0];
        if(!best||best.step?.edge.end!==c.frames)break;
        const route=[];
        for(let p=best;p.step;p=p.previous)route.push(p.step);
        route.reverse();
        work.routesRechecked++;
        let bad=false;
        for(const e of route){
          if(!e.read)e.read=raster(c,e.edge,fov,work);
          if(e.read.state==='inconclusive')return failed(work,issues,rejections,'inconclusive',e.read.reason);
          if(e.read.state==='blocked'){
            work.rasterRefusals++;issue({...e.read,fromFrame:e.edge.start,from:e.edge.L.id,to:e.edge.H.id},issues,rejections);
            bad=true;break;
          }
        }
        if(!bad)return mint(c,route,fov,work,issues,rejections,work.unknownEdges===0);
      }
    }
    return failed(work,issues,rejections,work.unknownEdges?'inconclusive':'blocked',
      work.unknownEdges?'no-certified-route-within-enclosure':'no-qualified-camera-route');
  }
  function check(raw,d){
    checkDeps();
    const c=declaration(raw),v=fields(copy(d,need),['fov','choices'],'route draft');
    need(c.fovs.includes(v.fov)&&Array.isArray(v.choices)&&v.choices.length===c.gates.length,'draft requires one offered eye at every native gate');
    const eyes=c.gates.map((g,i)=>g.eyes.find(q=>q.id===v.choices[i]));
    need(eyes.every(Boolean),'draft names an unoffered camera eye');
    const work=workInit(),route=[],issues=[],tally={};
    for(let i=0;i<eyes.length-1;i++){
      if(work.testedEdges>=c.limits.edgeBudget)return failed(work,issues,tally,'inconclusive','edge-budget');
      work.testedEdges++;
      const e=makeEdge(c,i,eyes[i],eyes[i+1]),result=geometry(c,e,v.fov),previous=route.at(-1);
      const change=previous?norm(sub(e.velocity,previous.edge.velocity)):0;
      if(change>c.limits.joinDeltaMps+EPS){
        work.joinRefusals++;
        issue({state:'blocked',reason:'join-velocity-delta',fromFrame:e.start,from:e.L.id,to:e.H.id,witnessedUmS:micro(change)},issues,tally);
        return failed(work,issues,tally,'blocked','join-velocity-delta');
      }
      if(result.state!=='checked'){issue(result,issues,tally);return failed(work,issues,tally,result.state,result.reason);}
      const read=raster(c,e,v.fov,work);
      if(read.state!=='checked'){issue({...read,...{fromFrame:e.start,from:e.L.id,to:e.H.id}},issues,tally);return failed(work,issues,tally,read.state,read.reason);}
      route.push({edge:e,result,read});
    }
    work.routesRechecked=1;
    return mint(c,route,v.fov,work,issues,tally,false);
  }
  function proofArtifact(image,kind){
    const data=Number.isInteger(image)?s?.images?.[image-1]?.data:null;
    return typeof data==='string'?{kind,image,proxyOnly:true,sha256:createHash('sha256').update(Buffer.from(data,'base64')).digest('hex')}:null;
  }
  function edge(raw,cmd){
    checkDeps();
    const c=declaration(raw),d=fields(copy(cmd,need),['fromFrame','from','to','fov','format','samples'],'edge probe'),
      i=c.gates.findIndex(k=>k.frame===d.fromFrame),A=c.gates[i],K=c.gates[i+1],F=c.formats.find(k=>k.id===d.format);
    need(i>=0&&K&&c.fovs.includes(d.fov),'pick one authorized edge start and field of view');
    const L=A.eyes.find(k=>k.id===d.from),H=K.eyes.find(k=>k.id===d.to);
    need(L&&H,'unknown offered camera eye');
    const E=makeEdge(c,i,L,H),r=geometry(c,E,d.fov);
    if(d.samples===undefined)return structuredClone({...flags,...r});
    need(F&&Array.isArray(d.samples)&&int(d.samples.length,1,6)&&d.samples.every((t,i)=>numeric(t,E.start,E.end)&&(!i||t>=d.samples[i-1])),
      'choose a format and up to 6 ordered native/fractional intervals within the edge');
    const q=picture(c,E,d.fov,F,d.samples,true),samples=q.frames.map((v,i)=>({
      frame:d.samples[i],tile:v.tile,stats:Object.fromEntries(c.aimRoles.map(k=>{
        const [projectedPx,visiblePx,occludedPx,tiedPx]=v.stats[q.palette.findIndex(x=>x[0]===k)];
        return [k,{projectedPx,visiblePx,occludedPx,tiedPx}];
      }))
    }));
    return structuredClone({...flags,...r,samples,image:q.image,artifact:proofArtifact(q.image,'authored-camera-edge-proxy'),format:F.id,attachmentIssue:q.issue});
  }
  function record(p){
    const t=originals.get(p);need(t,'expected original verified moving-camera route');return t;
  }
  function frameAt(T,f){
    need(numeric(f,-EPS,T.c.frames+EPS),'native frame coordinate outside route');
    const t=Math.max(0,Math.min(T.c.frames,f)),q=T.result.find(x=>t<x.edge.end)??T.result.at(-1),
      v=modeled(T.c,q.edge.eye(t),t,T.fov);
    need(v,'camera not representable');
    return structuredClone({...flags,state:'modeled',routeKey:T.routeKey,atFrame:t,...v});
  }
  const frame=(p,f)=>frameAt(record(p),f);
  function sourceFrame(token,seconds){
    const T=tokens.get(token);need(T,'Animatic requires the original chaseRoute preview source binding');
    return frameAt(T,seconds*T.c.fps);
  }
  function handoff(p){
    const T=record(p),{c}=T,edit={fps:c.fps,sources:{moving_take:{fps:c.fps,frames:c.frames}},
      segments:[{id:'moving_take',source:'moving_take',outputFrames:c.frames,pins:[{at:0,frame:0},{at:c.frames,frame:c.frames}]}],
      beats:c.cues.map(k=>({id:k.id,segment:'moving_take',atFrame:k.frame,sourceFrame:k.frame}))};
    return structuredClone({...flags,format:'auteur.chase-route/1',routeKey:T.routeKey,briefKey:c.key,clock:T.clocks,
      draft:T.draft,route:T.route,edit,turnover:{format:'auteur.editorial-turnover/1',name:c.name,edit,placeholders:true}});
  }
  function preview(p,options){
    const T=record(p),o=fields(copy(options,need),['format','fromFrame','toFrame','previewFps','strip'],'preview'),
      F=T.c.formats.find(k=>k.id===o.format),{fromFrame=0,toFrame=T.c.frames,strip=true}=o;
    const previewFps=o.previewFps??Array.from({length:13},(_,i)=>16-i).find(n=>T.c.fps%n===0);
    need(F&&int(fromFrame,0,T.c.frames-1)&&int(toFrame,fromFrame+1,T.c.frames)&&typeof strip==='boolean','invalid preview trim or format');
    if(!int(previewFps,4,16)||T.c.fps%previewFps!==0)return {...flags,state:'blocked',reason:'preview-fps-must-divide-native',routeKey:T.routeKey};
    need(globals.editTime?.plan&&globals.animatic?.render,'Animatic and Edit Time must be installed');
    const edit=globals.editTime.plan(handoff(p).edit),token={};tokens.set(token,T);
    const r=globals.animatic.render(edit,{moving_take:{boxes:T.c.boxes,camera:{kind:'chaseRoute',plan:token}}},
      {fromFrame,toFrame,fps:previewFps,width:F.raster[0],height:F.raster[1],strip,cueFrames:T.c.cues.map(k=>k.frame)});
    const artifacts=[proofArtifact(r.image,'timed-camera-apng'),proofArtifact(r.stripImage,'camera-contact-strip')].filter(Boolean);
    return {...r,...flags,routeKey:T.routeKey,format:F.id,artifacts};
  }
  return {globals:{chaseRoute:{plan,check,edge,frame,sourceFrame,handoff,preview}}};
}
