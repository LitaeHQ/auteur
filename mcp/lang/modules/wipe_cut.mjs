// Author a motivated cut from two separate source slates. No media or game reads.
import {isProxy} from 'node:util/types';
import {axesFromRotation,modelScreenFootprint,obbCorners,toLocal} from './spatial.mjs';

const ex='const take=(id)=>({id,frames:25,trim:[0,25],box:{min:[-2.5,-.05,-1.5],max:[2.5,.05,1.5]},view:{pos:[0,0,1.4],target:[0,8,1.4],fov:48},opacity:"opaque",backgroundDepthM:8,rows:Array.from({length:25},(_,frame)=>({frame,pos:[(frame-12)*.38,2,1.4]}))}); return wipeCut.plan({fps:24,outgoing:take("a"),incoming:take("b"),direction:"right"});';
export const api=[{name:'wipeCut.plan',sig:'wipeCut.plan({fps, outgoing, incoming, aspect?, region?, direction?, guardFrames?, lookFrames?, minCovered?, maxOpenCovered?, minTravelUV?, maxCrossDriftUV?, maxBackstepUV?, maxJumpUV?, maxSpeedRatio?, depthGapM?})',
  returns:'{state:"planned"|"blocked",source:"supplied",scope,selected,alternatives,edit,diagnostics,visualVerdict:null,executed:false}',
  tags:['hidden cut','invisible cut','foreground wipe','editorial','cut','occlusion','rear plate','normal speed','separate takes','animatic'],
  summary:'Offline. Find a frame-grid cut between two separate authored takes where declared opaque foreground coverage protects the seam, stays complete through adjacent frames and moves consistently before and after. Export a checked editTime draft at normal speed. Supplied geometry only, not a cut or visibility claim about game footage. See docs/wipe-cut.md.',example:ex,
}];

const E=1e-8, near=.05, D=Math.PI/180;
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const n=(x,l,h)=>Number.isFinite(x)&&l<=x&&x<=h;
const int=(x,l,h)=>Number.isInteger(x)&&l<=x&&x<=h;
const v=(x,k,cap=1e5)=>Array.isArray(x)&&x.length===k&&x.every(y=>n(y,-cap,cap));
const id=x=>typeof x==='string'&&/^[a-zA-Z][\w-]{0,31}$/.test(x)&&!Object.hasOwn(Object.prototype,x)&&x!=='then';
const sub=(a,b)=>a.map((x,k)=>x-b[k]);
const norm=a=>Math.hypot(...a);
const clamp=(x,l,h)=>Math.max(l,Math.min(x,h));

function copy(v,need) {
  let left=9200;
  function read(x,k) {
    need(--left>0&&k<=9,'bounded acyclic data required');
    if(typeof x==='number'||typeof x==='string')return x;
    need(x!==null&&typeof x==='object'&&!isProxy(x),'expected only plain data');
    const ar=Array.isArray(x), proto=Object.getPrototypeOf(x);
    need(ar||proto===null||(!isProxy(proto)&&Object.getPrototypeOf(proto)===null),'expected a plain record');
    const keys=Reflect.ownKeys(x);
    if(ar)need(keys.pop()==='length'&&keys.length===x.length&&x.length<=80,'expected a dense bounded array');
    const out=ar?[]:Object.create(null);
    for(const [i,key] of keys.entries()) {
      const p=Object.getOwnPropertyDescriptor(x,key);
      need(typeof key==='string'&&key.length<=32&&(!ar||key===String(i))&&p.enumerable&&'value' in p,
        'expected own enumerable data, not getters');out[key]=read(p.value,k+1);
    }
    return out;
  }
  return read(v,0);
}

// Clip a convex silhouette to the requested image patch. Work with the polygon
// rather than aligned screen bounds so a rolled wipe cannot fill empty corners.
function clippedCoverage(points,region) {
  if(!points?.length)return 0;
  let poly=points;
  for(const [k,hi] of [[0,false],[0,true],[1,false],[1,true]]) {
    const edge=region[k+(hi?2:0)], inside=p=>hi?p[k]<=edge:p[k]>=edge, out=[];
    let a=poly.at(-1);
    for(const b of poly) {
      if(inside(a)!==inside(b)) {
        const u=(edge-a[k])/(b[k]-a[k]);out.push(a.map((x,j)=>x+(b[j]-x)*u));
      }
      if(inside(b))out.push(b);a=b;
    }
    if(out.length<3)return 0;poly=out;
  }
  const area=Math.abs(poly.reduce((sum,p,i)=>{const q=poly[(i+1)%poly.length];return sum+p[0]*q[1]-p[1]*q[0];},0))*.5;
  return clamp(area/((region[2]-region[0])*(region[3]-region[1])),0,1);
}
const sense=(axis,sign)=>axis===0?(sign>0?'right':'left'):(sign>0?'down':'up');

export function install({GtaError,globals}) {
  function plan(input) {
    const need=(x,why)=>{if(!x)throw new GtaError('wipeCut.plan: '+why);};
    const fields=(o,ks,where)=>need(obj(o)&&Object.keys(o).every(k=>ks.includes(k)),'invalid '+where+' fields');
    const s=copy(input,need);
    fields(s,['fps','outgoing','incoming','aspect','region','direction','guardFrames','lookFrames','minCovered','maxOpenCovered',
      'minTravelUV','maxCrossDriftUV','maxBackstepUV','maxJumpUV','maxSpeedRatio','depthGapM'],'plan');
    const {fps,outgoing,incoming,aspect=16/9,region=[0,0,1,1],direction='auto',guardFrames=2,lookFrames=14,minCovered=1,
      maxOpenCovered=.25,minTravelUV=.25,maxCrossDriftUV=.25,maxBackstepUV=.025,maxJumpUV=.22,maxSpeedRatio=1.8,depthGapM=.10}=s;
    need(n(fps,1,240)&&n(aspect,.25,4)&&v(region,4,1)&&region.every(x=>x>=0)&&region[2]-region[0]>=.02&&region[3]-region[1]>=.02&&
      ['auto','right','left','up','down'].includes(direction)&&int(guardFrames,1,8)&&int(lookFrames,2,30)&&
      n(minCovered,.52,1)&&n(maxOpenCovered,0,minCovered-.15)&&n(minTravelUV,.01,2)&&n(maxCrossDriftUV,0,1)&&
      n(maxBackstepUV,0,.2)&&n(maxJumpUV,.001,1)&&n(maxSpeedRatio,1,8)&&n(depthGapM,.01,20),'invalid frame, viewport, guard, direction or coverage limits');
    need(typeof globals.editTime?.plan==='function','missing editTime planner');
    const diagnostics={outgoing:{},incoming:{},pairs:{tried:0,eligible:0,reasons:{},first:{}},cutPolicy:'one source frame per output frame; source trims are half-open'};
    const reject=(r,k,over)=>{r.reasons[k]=(r.reasons[k]??0)+1;r.first[k]??=over;};
    function camera(o) {
      fields(o,['pos','target','fov'],'camera');need(v(o.pos,3)&&v(o.target,3)&&n(o.fov,10,130),'invalid camera');
      const [x,y,z]=sub(o.target,o.pos),h=Math.hypot(x,y);
      need(h>E,'view cannot aim vertically or at its own position');
      const ty=Math.tan(o.fov*D/2),tx=ty*aspect;
      return {pos:o.pos,ty,tx,vfov:o.fov,hfov:2*Math.atan(tx)/D,...axesFromRotation([Math.atan2(z,h)/D,0,Math.atan2(-x,y)/D])};
    }
    function take(t) {
      fields(t,['id','frames','trim','cuts','window','box','view','opacity','backgroundDepthM','rows'],'source');
      const {id:name,frames,trim,window,cuts=[],box,view,opacity,backgroundDepthM,rows}=t;
      need(id(name)&&int(frames,2,2_160_000)&&Array.isArray(trim)&&trim.length===2&&int(trim[0],0,frames-2)&&int(trim[1],trim[0]+2,frames),
        'source needs a distinct ID, total frame count and nonempty half-open trim');
      const bounds=window??[trim[0],trim[1]-1];
      need(Array.isArray(bounds)&&bounds.length===2&&int(bounds[0],trim[0],trim[1]-1)&&int(bounds[1],bounds[0],trim[1]-1),'search window must be within its trim');
      need(Array.isArray(cuts)&&cuts.length<=24&&cuts.every((x,i)=>int(x,1,frames-1)&&(!i||x>cuts[i-1])),
        'source cut boundaries must be ascending first-frame indices');
      need(['opaque','unknown','translucent'].includes(opacity)&&n(backgroundDepthM,.06,500),
        'declare material opacity and an authored background minimum optical depth');
      fields(box,['min','max'],'box');need(v(box.min,3,100)&&v(box.max,3,100)&&box.min.every((x,k)=>box.max[k]-x>=.005),'invalid blocking proxy box');
      const base=view===undefined?null:camera(view);
      need(Array.isArray(rows)&&int(rows.length,3,64),'need 3–64 ordered source pose rows');
      let previous=-1;
      const observed=new Map();
      for(const row of rows) {
        fields(row,['frame','pos','rotDeg','view','backgroundDepthM'],'source row');
        need(int(row.frame,trim[0],trim[1]-1)&&row.frame>previous&&v(row.pos,3)&&v(row.rotDeg??[0,0,0],3,360),
          'source rows must be distinct increasing trim frame indices with supplied poses');previous=row.frame;
        const c=row.view===undefined?base:camera(row.view);
        need(c,'use a default camera or an explicit camera on every row');
        const background=row.backgroundDepthM??backgroundDepthM;
        need(n(background,.06,500),'invalid background optical depth');
        const world=obbCorners({pos:row.pos,...axesFromRotation(row.rotDeg??[0,0,0])},box.min,box.max);
        const local=world.map(p=>toLocal(c,p)),depths=local.map(p=>p[1]);
        const nearDepth=Math.min(...depths),far=Math.max(...depths),gap=background-far;
        if(nearDepth<=near||far>500){observed.set(row.frame,{state:'unknown',reason:'proxy crosses projection depth limits'});continue;}
        if(gap+E<depthGapM){observed.set(row.frame,{state:'unknown',reason:'proxy not wholly ahead of declared background'});continue;}
        const points=local.map(([x,y,z])=>[.5+x/(2*y*c.tx),.5-z/(2*y*c.ty)]);
        const centre=[0,1].map(k=>{const a=points.map(p=>p[k]);return (Math.min(...a)+Math.max(...a))/2;});
        const fp=modelScreenFootprint(world,c.pos,c), geom=clippedCoverage(fp?.polygon,region);
        observed.set(row.frame,{state:'modeled',frame:row.frame,geometricCovered:geom,lower:opacity==='opaque'?geom:0,upper:geom,centre,depthGapM:gap});
      }
      return {name,frames,trim,bounds,cuts,opacity,observed};
    }
    const a=take(outgoing),b=take(incoming);
    need(a.name.toLowerCase()!==b.name.toLowerCase(),'use distinct source IDs for the two takes');
    const scope=region.every((x,k)=>x===[0,0,1,1][k])?'canvas':'region';
    const base={source:'supplied',executed:false,visualVerdict:null,scope,region,fps,diagnostics,
      limits:['Supplied geometry on discrete source frames only; no interpolation through missing rows, media read, camera lease or game action.',
        'Coverage uses a convex solid proxy and declared opacity ahead of a supplied background depth; actual textures, transparency, nearer occluders, motion blur, audio and cuts are not established.',
        'A region-only or partial threshold cannot certify that the rest of the picture is protected. Review actual footage and visual continuity separately.']};
    const absent=reason=>({...base,state:'blocked',reason,selected:null,alternatives:[],edit:null});
    function side(t,which) {
      const info=diagnostics[which]={tested:0,eligible:0,reasons:{},first:{},opacity:t.opacity};
      const out=which==='outgoing',sign=out?-1:1, ok=[];
      for(const [frame,row] of t.observed) {
        if(frame<t.bounds[0]||frame>t.bounds[1])continue;
        info.tested++;
        if(t.cuts.some(x=>out?x>t.trim[0]&&x<frame+1:x>frame&&x<t.trim[1])){reject(info,'sourceCut',{frame});continue;}
        const guard=Array.from({length:guardFrames},(_,i)=>t.observed.get(frame+sign*i));
        if(guard.some(q=>!q)){reject(info,'missingGuard',{frame});continue;}
        if(guard.some(q=>q.state!=='modeled')){reject(info,'unknownGuard',{frame,reason:guard.find(q=>q.state!=='modeled').reason});continue;}
        const cover=Math.min(...guard.map(q=>q.lower));
        if(cover<minCovered-E){reject(info,'insufficientOpaqueCover',{frame,cover,geometric:row.geometricCovered});continue;}
        let mark=null,issue='noOpenWitness';
        for(let i=guardFrames;i<guardFrames+lookFrames;i++) {
          const near=frame+sign*i, q=t.observed.get(near);
          if(!q||q.state!=='modeled'){issue='missingTransition';break;}
          if(q.upper>maxOpenCovered+E)continue;
          const [first,end]=out?[q,row]:[row,q];
          const v=sub(end.centre,first.centre),axis=Math.abs(v[0])>=Math.abs(v[1])?0:1,dir=Math.sign(v[axis]), moved=Math.abs(v[axis]);
          if(moved<minTravelUV){issue='motionTooShort';continue;}
          const move=sense(axis,dir);
          if(direction!=='auto'&&direction!==move){issue='sweepDirection';continue;}
          const path=Array.from({length:i+1},(_,j)=>t.observed.get(first.frame+j));
          const cross=path.map(q=>q.centre[1-axis]);
          if(Math.max(...cross)-Math.min(...cross)>maxCrossDriftUV+E||path.some((q,i)=>i&&dir*(q.centre[axis]-path[i-1].centre[axis])< -maxBackstepUV-E)){
            issue='sweepBacktrackOrDrift';continue;
          }
          mark={frame,openFrame:near,openCovered:q.upper,guard:guard.map(q=>q.frame).sort((a,b)=>a-b),cover,
            centre:row.centre,direction:move,speedUVps:moved*fps/i,depthGapM:Math.min(...guard.map(q=>q.depthGapM))};break;
        }
        if(mark){ok.push(mark);info.eligible++;}else reject(info,issue,{frame});
      }
      return ok;
    }
    const aa=side(a,'outgoing'),bb=side(b,'incoming');
    if(!aa.length||!bb.length)return absent('a take lacks frame-adjacent coverage and a continuous supplied open-to-wipe or wipe-to-open witness');
    const pairs=[];
    for(const x of aa)for(const y of bb) {
      diagnostics.pairs.tried++;
      const f={outgoing:x.frame,incoming:y.frame};
      if(x.direction!==y.direction){reject(diagnostics.pairs,'directionMismatch',f);continue;}
      const delta=sub(y.centre,x.centre),axis=['left','right'].includes(x.direction)?0:1,sign=['right','down'].includes(x.direction)?1:-1;
      const jump=norm(delta);
      if(jump>maxJumpUV+E||sign*delta[axis]<-maxBackstepUV-E){reject(diagnostics.pairs,'screenJumpOrReset',f);continue;}
      const speedRatio=Math.max(x.speedUVps,y.speedUVps)/Math.min(x.speedUVps,y.speedUVps);
      if(speedRatio>maxSpeedRatio+E){reject(diagnostics.pairs,'speedRatio',f);continue;}
      const cutFrame=x.frame-a.trim[0]+1, len=b.trim[1]-y.frame;
      if((cutFrame+len)/fps>180+E){reject(diagnostics.pairs,'editDuration',f);continue;}
      diagnostics.pairs.eligible++;
      pairs.push({outgoing:x,incoming:y,cutFrame,jumpUV:jump,speedRatio,direction:x.direction});
    }
    if(!pairs.length)return absent('the guarded takes cannot be joined without reversing, jumping or abruptly changing the modeled screen sweep');
    pairs.sort((a,b)=>Math.min(b.outgoing.cover,b.incoming.cover)-Math.min(a.outgoing.cover,a.incoming.cover)||
      a.jumpUV-b.jumpUV||a.speedRatio-b.speedRatio||a.cutFrame-b.cutFrame);
    const chosen=pairs[0], cut=chosen.cutFrame, inAt=chosen.incoming.frame, len=b.trim[1]-inAt;
    const edit={fps,sources:Object.fromEntries([a,b].map(t=>[t.name,{fps,frames:t.frames,cuts:t.cuts}])),segments:[
      {id:'outgoing',source:a.name,outputFrames:cut,pins:[{at:0,frame:a.trim[0],rate:1},{at:cut,frame:chosen.outgoing.frame+1,rate:1}]},
      {id:'incoming',source:b.name,join:'cut',outputFrames:len,pins:[{at:0,frame:inAt,rate:1},{at:len,frame:b.trim[1],rate:1}]},
    ]};
    const validated=globals.editTime.plan(edit);
    if(validated.state!=='planned')return absent('editorial source validation did not accept the selected trims');
    return {...base,state:'planned',selected:chosen,alternatives:pairs.slice(1,4),edit,outputFrames:cut+len,
      fullCanvasThreshold:scope==='canvas'&&minCovered===1};
  }
  return {globals:{wipeCut:{plan}}};
}
