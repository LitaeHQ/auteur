// Check a virtual wrist orientation and material grip on authored prop motion.
import {isProxy} from 'node:util/types';
const tags=['wrist orientation','virtual grasp','palm twist','swing twist','moving prop','forearm','contact rehearsal','offline'];
const example='const p=graspFrame.plan({durationS:2,arm:{elbow:[[0,[0,0,1]],[2,[.2,.3,1]]],wrist:[[0,[.4,0,1]],[2,[.6,.3,1]]],up:[0,0,1],maxSwingDeg:28,maxTwistDeg:55},prop:[[0,[.4,0,1],[0,0,0,1]],[2,[.6,.3,1],[.2588190451,0,0,.9659258263]]],grips:[{id:"inverted",offset:[0,0,0],quatXYZW:[1,0,0,0]},{id:"level",offset:[0,0,0],quatXYZW:[0,0,0,1]}]});';
export const api=[
  {name:'graspFrame.plan',tags,sig:'graspFrame.plan({durationS,arm,prop,grips,positionM=.035,budget=15000})',
    required:['state','search','executed'],returns:'{state,reason?,grip?,search,executed:false,runtimeContact:null,visualConfirmed:null}',
    summary:'Offline. Choose an authored virtual grip orientation and offset that follows the prop and stays within forearm-relative wrist swing/twist plus positional tolerance across the full hold. No game, actual bones, contact or animation. See docs/grasp-frame.md.',example:example+'\nreturn p;'},
  {name:'graspFrame.at',tags,sig:'graspFrame.at(originalPlan,atS)',required:['state','wrist','grip','executed'],
    returns:'{state,wrist,grip,errorM,swingDeg,twistDeg,executed:false,runtimeContact:null,visualConfirmed:null}',
    summary:'Offline. Scrub the authored wrist, calculated virtual grip frame and relative swing/twist during the chosen hold.',example:example+'\nreturn p.state==="planned"?graspFrame.at(p,1):p;'}
];
export const checks=[{name:'a virtual clasp selects the usable palm orientation at a shared position',
  code:example+'\nconst a=graspFrame.at(p,1); return p.state==="planned" && p.grip==="level" && a.twistDeg===15 && !a.executed;'}];

const R=Math.PI/180,E=1e-8,DT=.00045;
const number=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const id=k=>typeof k==='string'&&/^[a-z][a-z0-9_-]{0,30}$/i.test(k)&&!(k in Object.prototype)&&k!=='then';
const round=n=>Math.round(n*1e8)/1e8||0,rv=v=>v.map(round);
const move=(a,b,u)=>a.map((v,i)=>v+(b[i]-v)*u), add=(a,b)=>a.map((v,i)=>v+b[i]), sub=(a,b)=>a.map((v,i)=>v-b[i]), mul=(a,s)=>a.map(v=>v*s);
const dot=(a,b)=>a.reduce((z,x,i)=>z+x*b[i],0),norm=v=>Math.hypot(...v),unit=v=>mul(v,1/norm(v)),clamp=(v,l,h)=>Math.max(l,Math.min(h,v));
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const scope=()=>({source:'provided-virtual-grasp-frame',executed:false,visualConfirmed:null,runtimeContact:null,rigBound:null});
const conj=q=>[-q[0],-q[1],-q[2],q[3]];
function qm(a,b) {
  const x=a.slice(0,3),y=b.slice(0,3),w=a[3],v=b[3];
  return [...add(add(mul(y,w),mul(x,v)),cross(x,y)),w*v-dot(x,y)];
}
const uq=(axis,theta)=>[...mul(axis,Math.sin(theta/2)),Math.cos(theta/2)];
const turn=(q,v)=>qm(qm(q,[...v,0]),conj(q)).slice(0,3);
function qStep(a,b){
  let x=qm(conj(a),b);if(x[3]<0)x=mul(x,-1);
  const v=x.slice(0,3),d=norm(v);return {angle:2*Math.atan2(d,x[3]),axis:d>1e-13?mul(v,1/d):[1,0,0]};
}
function matrixQuat(x,y,z){
  const [m00,m10,m20]=x,[m01,m11,m21]=y,[m02,m12,m22]=z, tr=m00+m11+m22;
  let q;
  if(tr>0){const s=2*Math.sqrt(tr+1);q=[(m21-m12)/s,(m02-m20)/s,(m10-m01)/s,s/4];}
  else if(m00>m11&&m00>m22){const s=2*Math.sqrt(1+m00-m11-m22);q=[s/4,(m01+m10)/s,(m02+m20)/s,(m21-m12)/s];}
  else if(m11>m22){const s=2*Math.sqrt(1+m11-m00-m22);q=[(m01+m10)/s,s/4,(m12+m21)/s,(m02-m20)/s];}
  else{const s=2*Math.sqrt(1+m22-m00-m11);q=[(m02+m20)/s,(m12+m21)/s,s/4,(m10-m01)/s];}
  return unit(q);
}
const wrap=r=>((r+Math.PI)%(2*Math.PI)+2*Math.PI)%(2*Math.PI)-Math.PI;
function poseAt(m,s,g,t) {
  const u=(t-s.a)/s.dt,elbow=move(s.e0,s.e1,u),wrist=move(s.w0,s.w1,u),prop=move(s.p0,s.p1,u);
  const q=unit(qm(s.q0,uq(s.rot.axis,s.rot.angle*u))),target=add(prop,turn(q,g.offset)),grip=unit(qm(q,g.q));
  const arm=sub(wrist,elbow),len=norm(arm);
  if(len<1e-12)return {error:'forearm-collapse',elbow,wrist,target,len};
  const F=mul(arm,1/len),pro=sub(m.up,mul(F,dot(F,m.up))),pLen=norm(pro);
  if(pLen<1e-12)return {error:'forearm-up-singularity',elbow,wrist,target,len,pLen};
  const U=unit(pro),Y=cross(U,F),fore=matrixQuat(F,Y,U), rel=qm(conj(fore),grip);
  const swung=turn(grip,[1,0,0]),swing=Math.atan2(norm(cross(F,swung)),dot(F,swung)),
    twist=wrap(2*Math.atan2(rel[0],rel[3]));
  return {elbow,wrist,target,len,pLen,F,grip,prop,propQ:q,fore,swing,twist,gap:norm(sub(wrist,target))};
}
function verifyEdge(m,s,g,work) {
  const angular=s.rot.angle/s.dt, posRate=s.relativeGripRate+angular*norm(g.offset);
  const lo=sub(s.w0,s.e0),hi=sub(s.w1,s.e1),vel=norm(sub(hi,lo))/s.dt,
    d=sub(hi,lo),dd=dot(d,d),where=dd?clamp(-dot(lo,d)/dd,0,1):0, L=norm(move(lo,hi,where));
  if(L<m.minLen-E)return {state:'blocked',reason:'forearm-collapse',atS:round(s.a+s.dt*where)};
  const armRate=vel/L;
  function verify(t){
    const p=poseAt(m,s,g,t);let q;
    if(p.error)q=p.error;
    else if(p.pLen<m.minProj-E)q='forearm-up-singularity';
    else if(p.gap>m.position+E)q='wrist-misses-grip';
    else if(p.swing>m.swing+E)q='wrist-swing';
    else if(Math.abs(p.twist)>m.twist+E)q='wrist-twist';
    if(q)return {failure:{state:'blocked',reason:q,atS:round(t),positionErrorM:p.gap===undefined?null:round(p.gap),
      swingDeg:p.swing===undefined?null:round(p.swing/R),twistDeg:p.twist===undefined?null:round(p.twist/R)}};
    return {p};
  }
  for(const t of [s.a,s.b]){
    const q=verify(t);if(q.failure)return q.failure;
  }
  let unresolved=null;
  const stack=[[s.a,s.b]];
  while(stack.length){
    if(++work.spans>m.budget)return {state:'inconclusive',reason:'certification-budget'};
    const [a,b]=stack.pop(),dt=(b-a)/2,t=(a+b)/2,q=verify(t);
    if(q.failure)return q.failure;
    const p=q.p,proj=p.pLen-2*armRate*dt,swingUpper=p.swing+(angular+armRate)*dt;
    let ok=proj>=m.minProj-E&&p.gap+posRate*dt<=m.position+E&&swingUpper<=m.swing+E;
    if(ok){
      // For a unit relative quaternion, twist = 2*arg(w+i*x).
      // Its derivative is bounded by the relative orientation speed divided
      // by the projection length, cos(swing/2). The neutral up-axis bound
      // arises from differentiating a normalized projection of the fixed hint.
      const relativeRate=angular+armRate*(1+2/Math.max(proj,m.minProj-E));
      ok=Math.abs(p.twist)+dt*relativeRate/Math.cos(swingUpper/2)<=m.twist+E;
    }
    if(ok)continue;
    if(b-a<DT){unresolved={state:'inconclusive',reason:'near-limit-between-samples',atS:round(t)};continue;}
    stack.push([t,b],[a,t]);
  }
  return unresolved??{state:'planned'};
}

export function install({GtaError}) {
  const plans=new WeakMap();
  const fail=why=>{throw new GtaError('graspFrame: '+why);};
  function clone(v,b={left:3000},d=0) {
    if(--b.left<0||d>8)fail('input too large');
    if(v===null||typeof v==='number'||typeof v==='boolean')return v;
    if(typeof v==='string'&&v.length<=80)return v;
    if(typeof v!=='object'||isProxy(v))fail('input must be inert data');
    if(Object.getOwnPropertySymbols(v).length)fail('symbol fields not allowed');
    const desc=Object.getOwnPropertyDescriptors(v);
    if(Array.isArray(v)){
      if(v.length>80||Object.keys(desc).length!==v.length+1)fail('expected bounded dense array');
      return Array.from({length:v.length},(_,i)=>{
        if(!desc[i]||!('value' in desc[i]))fail('invalid array element');
        return clone(desc[i].value,b,d+1);
      });
    }
    if(Object.getPrototypeOf(v)!==null&&Object.getPrototypeOf(Object.getPrototypeOf(v))!==null)fail('expected plain record');
    const out=Object.create(null);
    for(const [k,q] of Object.entries(desc)){
      if(!id(k)||!('value' in q))fail('invalid field '+k);
      out[k]=clone(q.value,b,d+1);
    }
    return out;
  }
  function fields(v,keys,label){if(!plain(v)||Object.keys(v).some(k=>!keys.includes(k)))fail('unexpected '+label+' fields');}
  function bounded(v,a,b,label){if(!number(v,a,b))fail('invalid '+label);return v;}
  function tuple(v,d,a,b,label){
    if(!Array.isArray(v)||v.length!==d||v.some(x=>!number(x,a,b)))fail('invalid '+label);
    return v;
  }
  function quat(v,label){
    const q=tuple(v,4,-1.01,1.01,label),n=norm(q);if(Math.abs(n-1)>.014)fail('provide a unit XYZW quaternion');
    return mul(q,1/n);
  }
  function read(k,t,rotation){
    const i=k.findIndex(x=>x[0]>=t);
    if(k[i][0]===t)return [k[i][1],rotation?k[i][2]:null];
    const [tb,b,qb]=k[i],[ta,a,qa]=k[i-1],v=(t-ta)/(tb-ta);
    if(!rotation)return [move(a,b,v),null];
    const s=qStep(qa,qb);return [move(a,b,v),unit(qm(qa,uq(s.axis,s.angle*v)))];
  }
  function parse(raw){
    const q=clone(raw),{arm:h,grips:G}=q;fields(q,['durationS','arm','prop','grips','positionM','budget'],'spec');
    fields(h,['elbow','wrist','up','minForearmM','minUpAngleDeg','maxSwingDeg','maxTwistDeg'],'arm');
    const duration=bounded(q.durationS,.12,20,'durationS'),budget=bounded(q.budget??15000,1,35000,'budget');
    if(!Number.isInteger(budget))fail('budget must be integer');
    const up=tuple(h.up??[0,0,1],3,-2,2,'forearm up');if(norm(up)<.01)fail('need a nonzero forearm up');
    function path(k,label,rotation=false){
      if(!Array.isArray(k)||k.length<2||k.length>10)fail('provide 2–10 '+label+' keys');
      let last=-1;
      const s=k.map(r=>{
        if(!Array.isArray(r)||r.length!==(rotation?3:2))fail('invalid '+label+' key');
        const t=bounded(r[0],0,duration,label+' key time');
        if(last>=0&&t-last<.004-E)fail('key times need 4 ms separation');last=t;
        return [t,tuple(r[1],3,-250,250,label+' position'),rotation?quat(r[2],label+' orientation'):null];
      });
      if(s[0][0]!==0||s.at(-1)[0]!==duration)fail(label+' must cover both shot boundaries');
      return s;
    }
    const e=path(h.elbow,'elbow'),w=path(h.wrist,'wrist'),p=path(q.prop,'prop',true);
    if(p.some((v,i)=>i>0&&qStep(p[i-1][2],v[2]).angle>=Math.PI-1e-8))fail('split ambiguous 180 degree prop turns with an authored intermediate key');
    const ts=[...new Set([...e,...w,...p].map(r=>r[0]))].sort((a,b)=>a-b);
    if(ts.length>18||ts.some((t,i)=>i>0&&t-ts[i-1]<.004-E))fail('use up to 18 union times, 4 ms apart');
    const spans=ts.slice(1).map((b,i)=>{
      const a=ts[i],dt=b-a, [p0,q0]=read(p,a,true),[p1,q1]=read(p,b,true),
        [e0]=read(e,a,false),[e1]=read(e,b,false),[w0]=read(w,a,false),[w1]=read(w,b,false);
      return {a,b,dt,p0,p1,q0,rot:qStep(q0,q1),e0,e1,w0,w1,relativeGripRate:norm(sub(sub(w1,p1),sub(w0,p0)))/dt};
    });
    if(!Array.isArray(G)||G.length<1||G.length>12||G.some(v=>!plain(v)||!id(v.id))||new Set(G.map(v=>v.id.toLowerCase())).size!==G.length)
      fail('provide 1–12 distinct candidate grips');
    const grips=G.map(g=>{
      fields(g,['id','offset','quatXYZW'],'grip '+g.id);
      return {id:g.id,offset:tuple(g.offset,3,-2,2,'grip offset'),q:quat(g.quatXYZW,'grip orientation')};
    });
    return {duration,budget,spans,grips,up:unit(up),
      position:bounded(q.positionM??.035,.0005,.8,'position tolerance'),
      minLen:bounded(h.minForearmM??.08,.015,2,'minimum forearm length'),
      minProj:Math.sin(bounded(h.minUpAngleDeg??9,1,75,'minimum up angle')*R),
      swing:bounded(h.maxSwingDeg??42,1,155,'maximum swing')*R,
      twist:bounded(h.maxTwistDeg??72,1,170,'maximum twist')*R};
  }
  function plan(raw){
    const m=parse(raw),work={spans:0},search={tested:0,blocked:0,unresolved:0,intervals:0},reasons=[];
    for(const g of m.grips){
      search.tested++;
      let issue=null;
      for(const s of m.spans){
        const q=verifyEdge(m,s,g,work);
        if(q.state==='blocked'){issue=q;break;}
        if(q.state==='inconclusive')issue=q;
        if(work.spans>m.budget)break;
      }
      search.intervals=Math.min(work.spans,m.budget);
      if(!issue){
        const r={state:'planned',grip:g.id,firstByProvidedOrder:search.unresolved===0,search,reasons,...scope()};
        plans.set(r,{m,g});return r;
      }
      if(issue.state==='blocked')search.blocked++;else search.unresolved++;
      if(reasons.length<8)reasons.push({grip:g.id,...issue});
      if(work.spans>m.budget)break;
    }
    return {state:search.unresolved?'inconclusive':'blocked',
      reason:search.unresolved?'bounded-certification-incomplete':'no-authored-grip-passed',search,reasons,...scope()};
  }
  function at(p,t){
    const v=plans.get(p);if(!v)fail('use the original successful result in one invocation');
    const {m,g}=v;bounded(t,0,m.duration,'time');
    const s=m.spans.find(x=>t<x.b)||m.spans.at(-1),q=poseAt(m,s,g,t);
    return {state:'predicted',atS:t,elbow:rv(q.elbow),wrist:rv(q.wrist),forearmQuatXYZW:rv(q.fore),
      prop:{position:rv(q.prop),quatXYZW:rv(q.propQ)},grip:{id:g.id,position:rv(q.target),quatXYZW:rv(q.grip),
        handForward:rv(turn(q.grip,[1,0,0])),handUp:rv(turn(q.grip,[0,0,1]))},errorM:round(q.gap),
      swingDeg:round(q.swing/R),twistDeg:round(q.twist/R),...scope()};
  }
  return {globals:{graspFrame:{plan,at}}};
}
