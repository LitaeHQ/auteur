// Sampled virtual motion transfer. Free motion preserves source-local bone
// directions; only authored contacts solve a new two-link chain. No engine
// landmark access, animation dispatch or continuous-between-rows claim.
import {isProxy} from 'node:util/types';

const tags=['retarget limb','performance transfer','different proportions','plant contact','reaching','arm pose','leg pose'];
const example='const trace=Array.from({length:11},(_,i)=>{const t=i*100,x=.57+i*.012;'+
  'return {atMs:t,pos:[0,0,0],yawDeg:0,limbs:{arm:[[0,0,0],[x/2,0,Math.sqrt(.25-x*x/4)],[x,0,0]]}};});\n'+
  'const target=(id,y)=>({id,keys:[[0,[2,y,1],90],[1000,[2,y,1],90]]});\n'+
  'const p=limbRetarget.plan({trace,targetTracks:[target("back",2.4),target("near",3)],\n'+
  ' limbs:{arm:{sourceLengthsM:[.5,.5],lengthsM:[.55,.5],offset:[0,0,0],\n'+
  ' contacts:[{id:"rail",acquireMs:100,fromMs:300,toMs:700,releaseMs:900,point:[2,3.8,1.05]}]}}});';
const flags={source:'provided',executed:false,visualConfirmed:null,runtimeContact:null};
export const api=[{
  name:'limbRetarget.plan',tags,
  sig:'limbRetarget.plan({trace,targetTracks,limbs,timeScale?,maxGapMs?,sourceTolM?,sourceRootTolM?})',
  returns:'{state:"planned"|"blocked"|"inconclusive",picked?,alternatives,source,executed:false,runtimeContact:null,visualConfirmed:null}',
  required:['state','source','alternatives','runtimeContact'],
  summary:'Offline. Retime and relocate supplied three-point limb samples onto new segment lengths and body marks. Preserve body-local bone directions in free motion; acquire, lock and release named world contacts with the supplied bend branch. Sample-only motion and rate screen; not an avatar, engine, measured pose or collision proof. See docs/limb-retarget.md.',
  example:example+'\nreturn p',
},{
  name:'limbRetarget.at',tags,
  sig:'limbRetarget.at(originalPlan,sourceMs)',
  returns:'{state:"modeled",sourceMs,atMs,body,limbs,source,executed:false,runtimeContact:null,visualConfirmed:null}',
  required:['state','sourceMs','atMs','limbs','runtimeContact'],
  summary:'Offline. Scrub one original source-row time on the selected modeled transfer, returning exact calculated XYZ and acquisition weight. Does not interpolate missing rows.',
  example:example+'\nreturn p.state==="planned"?limbRetarget.at(p,400):p',
},{
  name:'limbRetarget.track',tags,
  sig:'limbRetarget.track(originalPlan,role,firstRow?,count?)',
  returns:'{state:"modeled",role,totalRows,rows:[{sourceMs,atMs,root,joint,tip,contact,weight}],source,executed:false,runtimeContact:null,visualConfirmed:null}',
  required:['state','role','totalRows','rows','runtimeContact'],
  summary:'Offline. Export up to twelve modeled samples for one named limb. Rows are not curve keys or evidence of any unobserved motion.',
  example:example+'\nreturn p.state==="planned"?limbRetarget.track(p,"arm",1,5):p',
}];
export const checks=[{name:'limbRetarget: a differently proportioned turn acquires the rail only on the compatible body path',
  code:example+'\nconst a=limbRetarget.at(p,400);return p.state==="planned"&&p.picked==="near"&&a.limbs.arm.weight===1&&a.limbs.arm.tip[1]===3.8;'}];

const n=(x,lo,hi)=>Number.isFinite(x)&&x>=lo&&x<=hi;
const whole=(x,lo,hi)=>Number.isInteger(x)&&n(x,lo,hi);
const id=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,23}$/i.test(x)&&!(x in Object.prototype)&&x!=='then';
const list=(x,n,m)=>Array.isArray(x)&&x.length>=n&&x.length<=m;
const vec=(x,k,lo,hi)=>list(x,k,k)&&x.every(v=>n(v,lo,hi));
const add=(a,b)=>a.map((v,i)=>v+b[i]),sub=(a,b)=>a.map((v,i)=>v-b[i]),mul=(a,d)=>a.map(v=>v*d);
const norm=a=>Math.hypot(...a),dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0),unit=a=>mul(a,1/norm(a));
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
const smooth=u=>u*u*(3-2*u);
const angle=(a,b)=>Math.acos(clamp(dot(unit(a),unit(b)),-1,1))*180/Math.PI;
const interp=(a,b,u)=>add(a,mul(sub(b,a),u));
function yaw([x,y,z],deg){const t=deg*Math.PI/180,c=Math.cos(t),s=Math.sin(t);return [c*x-s*y,s*x+c*y,z];}
function sample(keys,t) {
  const b=keys.findIndex(row=>row[0]>=t);
  if(keys[b][0]===t)return {pos:keys[b][1],yawDeg:keys[b][2]};
  const [tb,pb,yb]=keys[b],[ta,pa,ya]=keys[b-1],u=(t-ta)/(tb-ta);
  return {pos:interp(pa,pb,u),yawDeg:ya+(yb-ya)*u};
}
function active(rows,t) {
  const c=rows.find(x=>x.acquireMs<=t&&t<=x.releaseMs);
  if(!c)return {contact:null,weight:0};
  const {acquireMs,fromMs,toMs,releaseMs,id,point}=c;
  let weight=1;
  if(t<fromMs)weight=smooth((t-acquireMs)/(fromMs-acquireMs));
  else if(t>toMs)weight=smooth((releaseMs-t)/(releaseMs-toMs));
  return {contact:id,weight,point};
}

export function install({GtaError}) {
  const originals=new WeakMap(),need=(ok,why)=>{if(!ok)throw new GtaError('limbRetarget: '+why);};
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
      need(depth<12&&++count<=6400,'input too large or deeply nested');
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
    fields(input,['trace','targetTracks','limbs','timeScale','maxGapMs','sourceTolM','sourceRootTolM'],'plan');
    const {trace,targetTracks,limbs,timeScale=1,maxGapMs=180,sourceTolM=.025,sourceRootTolM=.075}=input;
    need(list(trace,3,80)&&list(targetTracks,1,6),'supply 3..80 source rows and 1..6 alternative target body tracks');
    need(n(timeScale,.25,4)&&whole(maxGapMs,20,500)&&n(sourceTolM,.0001,.15)&&n(sourceRootTolM,.001,.4),'invalid timeScale, gap or source tolerance');
    const ids=names(limbs,1,3,'limbs').sort(),points=new Set();
    let prev=-10;
    for(const r of trace) {
      fields(r,['atMs','pos','yawDeg','limbs'],'source row');
      need(whole(r.atMs,prev+10,30000)&&vec(r.pos,3,-250,250)&&n(r.yawDeg,-1080,1080),
        'source row needs increasing integer milliseconds, bounded body XYZ and yaw degrees');
      prev=r.atMs;
      points.add(r.atMs);
      fields(r.limbs,ids,'source limbs');
      for(const k of ids)need(list(r.limbs[k],3,3)&&r.limbs[k].every(p=>vec(p,3,-260,260)),
        'every source row needs exact root, middle and tip for '+k);
    }
    const durationMs=trace.at(-1).atMs;
    need(trace[0].atMs===0&&durationMs>=100&&durationMs*timeScale<=60000,'trace starts at zero and placed duration must fit .1–60 s');
    const used=new Set();
    for(const t of targetTracks) {
      fields(t,['id','keys'],'target body track');
      need(id(t.id)&&!used.has(t.id.toLowerCase())&&list(t.keys,2,16),'each body track needs a distinct short name and 2..16 keys');
      used.add(t.id.toLowerCase());
      let last=-10;
      for(const r of t.keys) {
        need(list(r,3,3)&&whole(r[0],last+10,durationMs)&&vec(r[1],3,-250,250)&&n(r[2],-1080,1080),
          'target body keys need increasing milliseconds, bounded XYZ and unwrapped yaw');
        last=r[0];
      }
      need(t.keys[0][0]===0&&last===durationMs,'target body keys must span the source clock');
    }
    const roles=ids.map(role=>{
      const l=limbs[role];
      fields(l,['sourceLengthsM','lengthsM','offset','contacts','flexDeg','maxJointRateDegPerS','maxTipSpeedMps','minBendDeg'],role);
      const {sourceLengthsM,lengthsM,offset,contacts=[],flexDeg=[3,165],maxJointRateDegPerS=450,maxTipSpeedMps=5,minBendDeg=6}=l;
      need(vec(sourceLengthsM,2,.05,3)&&vec(lengthsM,2,.05,3)&&vec(offset,3,-5,5)&&vec(flexDeg,2,.25,179.75)&&
        flexDeg[0]<=flexDeg[1]&&n(maxJointRateDegPerS,15,1440)&&n(maxTipSpeedMps,.1,20)&&n(minBendDeg,1,40),
        role+' has an invalid length, body offset, bend, flex or sampled speed');
      need(list(contacts,0,8),role+' uses at most eight placed contacts');
      let last=-1;
      const used=new Set();
      for(const c of contacts) {
        fields(c,['id','acquireMs','fromMs','toMs','releaseMs','point'],'contact');
        need(id(c.id)&&!used.has(c.id.toLowerCase())&&whole(c.acquireMs,last+1,durationMs)&&
          whole(c.fromMs,c.acquireMs,durationMs)&&whole(c.toMs,c.fromMs+10,durationMs)&&
          whole(c.releaseMs,c.toMs,durationMs)&&[c.acquireMs,c.fromMs,c.toMs,c.releaseMs].every(t=>points.has(t))&&
          vec(c.point,3,-260,260),'contact windows must be disjoint, use source rows and have an exact world marker');
        need(c.fromMs===c.acquireMs||trace.some(r=>c.acquireMs<r.atMs&&r.atMs<c.fromMs),
          'a nonzero acquisition needs an interior source sample');
        need(c.releaseMs===c.toMs||trace.some(r=>c.toMs<r.atMs&&r.atMs<c.releaseMs),
          'a nonzero release needs an interior source sample');
        last=c.releaseMs;used.add(c.id.toLowerCase());
      }
      return {role,sourceLengthsM,lengthsM,offset,contacts,flexDeg,maxJointRateDegPerS,maxTipSpeedMps,minBendDeg};
    });
    return {durationMs,timeScale,maxGapMs,sourceTolM,sourceRootTolM,trace,roles,targetTracks};
  }

  function plan(input) {
    const {durationMs,timeScale,maxGapMs,sourceTolM,sourceRootTolM,trace,roles,targetTracks}=parse(snapshot(input));
    const gap=trace.findIndex((r,i)=>i>0&&r.atMs-trace[i-1].atMs>maxGapMs);
    if(gap!==-1)return {...flags,state:'inconclusive',reason:'source-gap',intervalMs:[trace[gap-1].atMs,trace[gap].atMs],alternatives:[]};
    for(const [i,r] of trace.entries())for(const l of roles) {
      const [a,b,c]=r.limbs[l.role],d=[norm(sub(b,a)),norm(sub(c,b))];
      for(const [j,x] of d.entries()) {
        const expected=l.sourceLengthsM[j];
        if(x<.01||Math.abs(x-expected)>sourceTolM+1e-9)return {...flags,state:'blocked',
          reason:'source-length-mismatch',witness:{row:i,sourceMs:r.atMs,role:l.role,bone:j,actualM:x,expectedM:expected},alternatives:[]};
      }
      const root=yaw(sub(a,r.pos),-r.yawDeg),anchor=trace[0];
      const reference=yaw(sub(anchor.limbs[l.role][0],anchor.pos),-anchor.yawDeg);
      const drift=norm(sub(root,reference));
      if(drift>sourceRootTolM+1e-9)return {...flags,state:'blocked',reason:'source-root-drift',
        witness:{row:i,sourceMs:r.atMs,role:l.role,actualM:drift,limitM:sourceRootTolM},alternatives:[]};
    }

    function inspect(candidate) {
      const rows=[],prev=new Map(),stats=Object.fromEntries(roles.map(l=>[l.role,{contactRows:0,maxTipSpeedMps:0,maxJointRateDegPerS:0}]));
      for(const [i,r] of trace.entries()) {
        const body=sample(candidate.keys,r.atMs),limbs={};
        const reject=(why,l,detail)=>({summary:{id:candidate.id,state:'blocked',witness:{why,role:l.role,
          sourceMs:r.atMs,row:i,...detail}}});
        for(const l of roles) {
          const [a,b,c]=r.limbs[l.role],d1=unit(sub(b,a)),d2=unit(sub(c,b)),
            turn=body.yawDeg-r.yawDeg,[u,v]=l.lengthsM,
            root=add(body.pos,yaw(l.offset,body.yawDeg));
          let joint=add(root,mul(yaw(d1,turn),u)),tip=add(joint,mul(yaw(d2,turn),v));
          const {contact,weight,point}=active(l.contacts,r.atMs);
          if(weight>0) {
            tip=weight===1?point:interp(tip,point,weight);
            const d=sub(tip,root),len=norm(d),min=Math.abs(u-v),max=u+v;
            if(len<=min+1e-8||len>=max-1e-8)return reject('locked-target-outside-nonsingular-reach',l,{contact,actualM:len,rangeM:[min,max]});
            const sourceAxis=sub(c,a),bend=norm(sourceAxis)>.01?sub(d1,mul(unit(sourceAxis),dot(d1,unit(sourceAxis)))):[0,0,0];
            const sine=Math.sin(l.minBendDeg*Math.PI/180);
            if(norm(bend)<sine)return reject('source-bend-ambiguous',l,{contact,minBendDeg:l.minBendDeg});
            const dir=unit(d),p=yaw(unit(bend),turn),side=sub(p,mul(dir,dot(p,dir)));
            if(norm(side)<sine)return reject('transferred-bend-ambiguous',l,{contact,minBendDeg:l.minBendDeg});
            const axial=(len*len+u*u-v*v)/(2*len),height=Math.sqrt(Math.max(0,u*u-axial*axial));
            joint=add(root,add(mul(dir,axial),mul(unit(side),height)));
          }
          const upper=sub(joint,root),lower=sub(tip,joint),flexDeg=angle(upper,lower);
          if(flexDeg<l.flexDeg[0]-1e-7||flexDeg>l.flexDeg[1]+1e-7)
            return reject('flex-outside-limit',l,{contact,actualDeg:flexDeg,rangeDeg:l.flexDeg});
          const curr={upper:yaw(upper,-body.yawDeg),lower:yaw(lower,-body.yawDeg),tip};
          const stat=stats[l.role],previous=prev.get(l.role);
          if(previous) {
            const dt=(r.atMs-trace[i-1].atMs)*timeScale/1000;
            const rate=Math.max(angle(previous.upper,curr.upper),angle(previous.lower,curr.lower))/dt;
            const speed=norm(sub(tip,previous.tip))/dt;
            if(rate>l.maxJointRateDegPerS+1e-7)return reject('sampled-local-bone-turn-rate',l,{actualDegPerS:rate,limit:l.maxJointRateDegPerS});
            if(speed>l.maxTipSpeedMps+1e-9)return reject('sampled-world-tip-speed',l,{actualMps:speed,limit:l.maxTipSpeedMps});
            stat.maxJointRateDegPerS=Math.max(stat.maxJointRateDegPerS,rate);
            stat.maxTipSpeedMps=Math.max(stat.maxTipSpeedMps,speed);
          }
          prev.set(l.role,curr);
          if(weight===1)stat.contactRows++;
          limbs[l.role]={root,joint,tip,contact,weight,flexDeg};
        }
        rows.push({sourceMs:r.atMs,atMs:r.atMs*timeScale,body,limbs});
      }
      return {summary:{id:candidate.id,state:'compatible',roles:stats},rows};
    }
    const tried=targetTracks.map(inspect),result=tried.find(x=>x.rows);
    const alternatives=tried.map(x=>x.summary);
    if(!result)return {...flags,state:'blocked',reason:'no-compatible-target-track',alternatives};
    const out={...flags,state:'planned',sourceDurationMs:durationMs,durationMs:durationMs*timeScale,
      rows:trace.length,picked:result.summary.id,alternatives};
    originals.set(out,result.rows);
    return out;
  }

  function original(p){
    const x=originals.get(p);
    need(x,'use the original successful limbRetarget.plan in this run');
    return x;
  }
  function cloned({root,joint,tip,contact,weight,flexDeg}) {
    return {root:root.slice(),joint:joint.slice(),tip:tip.slice(),contact,weight,flexDeg};
  }
  function at(p,t) {
    const rows=original(p),r=rows.find(x=>x.sourceMs===t);
    need(r,'sourceMs must select an exact source row');
    return {...flags,state:'modeled',sourceMs:r.sourceMs,atMs:r.atMs,
      body:{pos:r.body.pos.slice(),yawDeg:r.body.yawDeg},limbs:Object.fromEntries(Object.entries(r.limbs).map(([k,v])=>[k,cloned(v)]))};
  }
  function track(p,role,firstRow=0,count=12) {
    const rows=original(p);
    need(typeof role==='string'&&Object.hasOwn(rows[0].limbs,role)&&whole(firstRow,0,rows.length-1)&&whole(count,1,12),
      'track needs a planned role, valid first row, and count of 1..12');
    return {...flags,state:'modeled',role,totalRows:rows.length,
      rows:rows.slice(firstRow,firstRow+count).map(r=>({sourceMs:r.sourceMs,atMs:r.atMs,...cloned(r.limbs[role])}))};
  }
  return {globals:{limbRetarget:{plan,at,track}}};
}
