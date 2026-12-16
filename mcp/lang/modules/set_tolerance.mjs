// Robust supplied-box checks. Uncertainty is authored, not measured here.
import {isProxy} from 'node:util/types';
import {install as layoutInstall} from './set_layout.mjs';

const tags=['placement tolerances','robust layout','calibration error','support','clearance','spatial uncertainty','offline'];
const demo='const s={anchors:{deck:{pos:[0,0,0]}},assets:{stock:{model:"ceramic",source:"model",box:{min:[-.25,-.2,0],max:[.25,.2,.4]}}},props:{left:{asset:"stock",anchor:"deck",offset:[0,0,0]},right:{asset:"stock",anchor:"deck",offset:[.8,0,0]}},clearanceM:.1};const b={anchor:"deck",roles:{left:{translationM:[.2,0,0]},right:{translationM:[.2,0,0]}}};';
export const api=[
  {name:'setTolerance.audit',sig:'setTolerance.audit(layout,{anchor,groups?,roles?,clearanceM?,contactM?})',tags,
    returns:'{state:"certified"|"unproven"|"blocked",certificate,critical,failCount,scaleIssues,executed:false,visualConfirmed:null}',
    summary:'Offline. Conservatively certify supplied static scenery boxes across bounded independent pose/scale errors and shared rigid calibration groups. Inspect robust pair spacing, top-contact error, supports and reserves without mistake of counting a common transform twice. Unproven is not a collision.',
    example:demo+'return setTolerance.audit(s,b);'},
  {name:'setTolerance.fit',sig:'setTolerance.fit(layout,brief)',tags,
    returns:'{state:"fitted"|"blocked",safeFactor,unprovenAbove,critical,certificate,executed:false,visualConfirmed:null}',
    summary:'Offline. Find a conservative common multiplier of the authored error limits that can be certified without moving any draft marks. A larger multiplier failing this bound is not proved impossible.',
    example:demo+'return setTolerance.fit(s,b);'},
  {name:'setTolerance.probe',sig:'setTolerance.probe(layout,brief,{groups?,roles?})',tags,
    returns:'{state:"passed"|"counterexample"|"blocked",poses,failCount,critical,scaleIssues,executed:false,visualConfirmed:null}',
    summary:'Offline. Evaluate a concrete in-budget perturbation directly, without snapping supported props to the original layout. A collision, lost inset or contact error disproves that budget; a passing probe does not establish robustness.',
    example:demo+'return setTolerance.probe(s,b,{roles:{left:{translationM:[.2,0,0]},right:{translationM:[-.2,0,0]}}});'},
];

const E=1e-8, RAD=Math.PI/180;
const offline={source:'supplied',executed:false,visualConfirmed:null,worldClearance:null};
const arr0=[0,0,0];
const dict=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const own=(o,k)=>Object.hasOwn(o,k);
const finite=(x,l,h)=>Number.isFinite(x)&&x>=l&&x<=h;
const tag=x=>typeof x==='string'&&/^[a-zA-Z][\w-]{0,31}$/.test(x)&&!(x in Object.prototype)&&x!=='then';
const vec=(x,k,cap)=>Array.isArray(x)&&x.length===k&&x.every(y=>finite(y,-cap,cap));
const flat=x=>Math.hypot(x[0],x[1]);
const add=(a,b)=>a.map((v,k)=>v+b[k]);
const sub=(a,b)=>a.map((v,k)=>v-b[k]);
const mul=(a,f)=>a.map(v=>v*f);
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1];
const spin=([x,y,z=0],d)=>[x*Math.cos(d*RAD)-y*Math.sin(d*RAD),x*Math.sin(d*RAD)+y*Math.cos(d*RAD),z];
const turnDisplacement=(yaw)=>2*Math.sin(Math.min(180,yaw)*RAD/2);
const status=(state,x={})=>({...offline,state,...x});
const maxabs=(a,b)=>Math.max(Math.abs(a),Math.abs(b));
const span1=(a,b)=>Math.max(a[0]-b[1],b[0]-a[1]);
const absDot=(p,u)=>Math.abs(u[0])*p[0]+Math.abs(u[1])*p[1];

function copy(input,need){
  let limit=19000;
  function one(x,depth){
    need(--limit>0&&depth<=14,'bounded acyclic input required');
    if(x===null||['number','string','boolean','undefined'].includes(typeof x))return x;
    need(typeof x==='object'&&!isProxy(x),'expected only plain data');
    const arr=Array.isArray(x), proto=Object.getPrototypeOf(x);
    need(arr||proto===null||(!isProxy(proto)&&Object.getPrototypeOf(proto)===null),'expected a plain record');
    const keys=Reflect.ownKeys(x);
    if(arr)need(keys.pop()==='length'&&keys.length===x.length&&x.length<=96,'dense bounded array required');
    const out=arr?[]:Object.create(null);
    for(const [i,k] of keys.entries()){
      const d=Object.getOwnPropertyDescriptor(x,k);
      need(typeof k==='string'&&k.length<=64&&(!arr||k===String(i))&&d.enumerable&&'value' in d,'expected own data, not getters');
      out[k]=one(d.value,depth+1);
    }
    return out;
  }
  return one(input,0);
}

function box(pos,yawDeg,min,max,base={}){
  const axes=[spin([1,0,0],yawDeg),spin([0,1,0],yawDeg)];
  const corners=[[min[0],min[1]],[max[0],min[1]],[max[0],max[1]],[min[0],max[1]]]
    .map(p=>add(pos,spin(p,yawDeg)));
  return {...base,pos,yawDeg,min,max,axes,corners,z:[pos[2]+min[2],pos[2]+max[2]],
    radius:Math.hypot(maxabs(min[0],max[0]),maxabs(min[1],max[1]))};
}
function span(corners,origin,u){
  const v=corners.map(p=>dot(sub(p,origin),u));
  return [Math.min(...v),Math.max(...v)];
}
function pointEdge(p,a,b){
  const d=sub(b,a), s=sub(p,a), t=Math.max(0,Math.min(1,dot(d,s)/dot(d,d)));
  return flat(sub(p,add(a,mul(d,t))));
}
function xySpacing(a,b){
  const scores=[...a.axes,...b.axes].map(u=>({u,gap:span1(span(a.corners,a.pos,u),span(b.corners,a.pos,u))}));
  const sat=Math.max(...scores.map(x=>x.gap));
  let distance=sat;
  if(sat>0){
    distance=Infinity;
    for(const [p,q] of [[a,b],[b,a]])for(const v of p.corners)for(let j=0;j<4;j++)
      distance=Math.min(distance,pointEdge(v,q.corners[j],q.corners[(j+1)%4]));
  }
  return {scores,distance};
}
const combine=(xy,z)=>xy>0||z>0?Math.hypot(Math.max(0,xy),Math.max(0,z)):Math.max(xy,z);

const zero={translationM:arr0,yawDeg:0,scaleFraction:0};
function uncertainty(q,group,f,point,shared=false){
  const d=q.error??zero,g=shared?null:group, radius=point?q.radius:0;
  const T=mul(d.translationM,f),G=g?mul(g.translationM,f):arr0,
    turn=d.yawDeg*f,common=(g?.yawDeg??0)*f,qScale=d.scaleFraction*f;
  const groupRadius=g?point?Math.max(...q.corners.map(p=>flat(sub(p,g.center)))):flat(sub(q.pos,g.center)):0;
  const arc=radius*(qScale+turnDisplacement(turn))+groupRadius*turnDisplacement(common);
  const localRadius=flat(T);
  return {circle:arc+localRadius+flat(G),yawDeg:turn+common,scale:qScale,z:T[2]+G[2],
    // Add a correction for rotation of a local translation within its
    // uncertain group frame, capped by its full vector radius.
    directional:u=>arc+Math.min(localRadius,absDot(T,u)+localRadius*turnDisplacement(common))+absDot(G,u)};
}
function insetEdges(child,parent){
  return parent.axes.flatMap((u,k)=>{
    const [lo,hi]=span(child.corners,parent.pos,u);
    return [
      {edge:k===0?'left':'back',side:parent.min[k],nominal:lo-parent.min[k],u},
      {edge:k===0?'right':'front',side:parent.max[k],nominal:parent.max[k]-hi,u},
    ];
  });
}
function keep(q,k,stage,frames){
  const ref=q.anchor===undefined?null:frames[q.anchor];
  const p=ref?add(ref.pos,spin(q.offset,ref.yawDeg)):q.pos;
  const angle=(ref?.yawDeg??0)+(q.yawDeg??0);
  return box(spin(sub(p,stage.pos),-stage.yawDeg),angle-stage.yawDeg,q.box.min,q.box.max,{kind:'keepOut',id:k});
}

export function install({GtaError}){
  const layout=layoutInstall({GtaError}).globals.setLayout;
  const need=(x,why)=>{if(!x)throw new GtaError('setTolerance: '+why);};
  const fields=(o,ks,label)=>need(dict(o)&&Object.keys(o).every(k=>ks.includes(k)),'invalid '+label+' fields');
  function keys(o,max,label){
    const l=dict(o)?Object.keys(o):[];
    need(dict(o)&&l.length<=max&&l.every(tag)&&new Set(l.map(k=>k.toLowerCase())).size===l.length,label+' needs a bounded named map');
    return l;
  }
  function context(input,args){
    const source=copy(input,need), brief=copy(args,need);
    fields(brief,['anchor','groups','roles','clearanceM','contactM'],'brief');
    const {anchor,groups={},roles={},contactM=.025}=brief;
    const nominal=layout.plan(source);
    need(typeof anchor==='string'&&own(nominal.anchors,anchor),'choose a named layout anchor');
    const clearanceM=brief.clearanceM===undefined?nominal.clearanceM:brief.clearanceM;
    need(finite(clearanceM,nominal.clearanceM,30)&&finite(contactM,0,.5),'clearance may not be reduced; invalid contactM');
    if(!nominal.ok)return {stop:status('blocked',{reason:'sourceGeometry',conflicts:nominal.conflicts})};
    const stage=nominal.anchors[anchor], names=Object.keys(nominal.marks), groupOf=new Map();
    function bounds(q,label,role){
      const {translationM=arr0,yawDeg=0,scaleFraction=0}=q;
      need(vec(translationM,3,8)&&translationM.every(x=>x>=0)&&finite(yawDeg,0,90)&&
        (!role||finite(scaleFraction,0,.6)),'invalid uncertainty limits for '+label);
      return {translationM,yawDeg,scaleFraction};
    }
    const groupBounds=Object.fromEntries(keys(groups,8,'groups').map(k=>{
      const g=groups[k];fields(g,['members','pivot','translationM','yawDeg'],k);
      const {members,pivot=anchor}=g;
      need(typeof pivot==='string'&&own(nominal.anchors,pivot)&&Array.isArray(members)&&members.length>0&&
        members.length<=32&&members.every(r=>typeof r==='string'&&own(nominal.marks,r))&&new Set(members).size===members.length,
        k+' needs distinct existing props and a named pivot anchor');
      for(const r of members){need(!groupOf.has(r),r+' cannot belong to multiple calibration groups');groupOf.set(r,k);}
      return [k,{...bounds(g,k,false),center:spin(sub(nominal.anchors[pivot].pos,stage.pos),-stage.yawDeg)}];
    }));
    const roleBounds=Object.fromEntries(keys(roles,32,'roles').map(k=>{
      need(own(nominal.marks,k),'unknown role '+k);
      const q=roles[k];fields(q,['translationM','yawDeg','scaleFraction'],k);
      return [k,bounds(q,k,true)];
    }));
    const props=Object.fromEntries(names.map(k=>{
      const q=nominal.marks[k], a=source.props[k];
      const position=spin(sub(q.pos,stage.pos),-stage.yawDeg);
      return [k,box(position,q.headingDeg-stage.yawDeg,q.box.min,q.box.max,
        {id:k,kind:'prop',group:groupOf.get(k),error:roleBounds[k]??zero,scale:q.scale,on:a.on,insetM:a.insetM??0})];
    }));
    const reserves=Object.entries(source.keepOut??{}).map(([k,q])=>keep(q,k,stage,nominal.anchors));
    const binds=[], pairs=[];
    for(const [i,k] of names.entries()){
      const a=props[k];
      if(a.on!==undefined)binds.push([a,props[a.on]]);
      for(const b of [...names.slice(i+1).map(n=>props[n]),...reserves]){
        if(b.kind==='prop'&&(a.on===b.id||b.on===a.id))continue;
        pairs.push([a,b]);
      }
    }
    return {props,reserves,pairs,binds,groupBounds,roleBounds,clearanceM,contactM};
  }
  function groupOf(c,q){
    return q.group===undefined?null:c.groupBounds[q.group];
  }
  function calculate(c,f,actual){
    const cases=[], scaleIssues=[];
    const get=a=>actual&&a.kind==='prop'?actual[a.id]:a;
    const share=(a,b)=>a.group!==undefined&&a.group===b.group?a.group:null;
    const edge=(type,p,requiredM,nominalM,lowerM,extra={})=>cases.push({kind:type,prop:p,requiredM,
      ...(actual?{observedM:lowerM}:{nominalM,lowerM}),slackM:lowerM-requiredM,...extra});
    for(const [a,b] of c.pairs){
      const A=get(a),B=get(b), match=share(a,b);
      const xy=xySpacing(A,B),z=span1(A.z,B.z);
      let h=xy.distance,v=z;
      if(!actual){
        const u=uncertainty(A,groupOf(c,A),f,true,!!match), w=uncertainty(B,groupOf(c,B),f,true,!!match);
        h=Math.max(xy.distance-u.circle-w.circle,...xy.scores.map(q=>q.gap-u.directional(q.u)-w.directional(q.u)));
        const zA=Math.max(Math.abs(A.min[2]),Math.abs(A.max[2]))*u.scale+u.z;
        const zB=Math.max(Math.abs(B.min[2]),Math.abs(B.max[2]))*w.scale+w.z;
        v-=zA+zB;
      }
      edge('clearance',a.id,c.clearanceM,combine(xy.distance,z),combine(h,v),
        {...(b.kind==='keepOut'?{keepOut:b.id}:{against:b.id}),...(match?{sharedGroup:match}:{})});
    }
    for(const [a,b] of c.binds){
      const A=get(a),B=get(b),match=share(a,b);
      const edges=insetEdges(A,B), nominalContact=A.z[0]-B.z[1];
      let worstContact=Math.abs(nominalContact);
      let inset=edges.map(x=>({...x,lower:x.nominal}));
      if(!actual){
        const u=uncertainty(A,groupOf(c,A),f,true,!!match), p=uncertainty(B,groupOf(c,B),f,false,!!match);
        const radial=Math.max(...A.corners.map(x=>flat(sub(x,B.pos))))*turnDisplacement(p.yawDeg);
        // Express the child in the perturbed parent frame: unrotate the
        // motion of both pivots, then account for the nominal coordinates'
        // angular drift and for a moving local boundary under scale.
        inset=edges.map(x=>({...x,lower:x.nominal-u.circle-p.circle-radial-Math.abs(x.side)*p.scale}));
        worstContact+=u.z+p.z+Math.abs(A.min[2])*u.scale+Math.abs(B.max[2])*p.scale;
      }
      const limiting=inset.reduce((s,x)=>x.lower<s.lower?x:s);
      const shared=match?{sharedGroup:match}:{};
      edge('supportInset',a.id,a.insetM,limiting.nominal,limiting.lower,{on:b.id,edge:limiting.edge,...shared});
      // This row is an allowed absolute error, rather than a clearance.
      cases.push({kind:'supportContact',prop:a.id,on:b.id,limitM:c.contactM,
        ...(actual?{observedGapM:nominalContact}:{nominalGapM:nominalContact}),worstAbsGapM:worstContact,slackM:c.contactM-worstContact,...shared});
    }
    for(const a of Object.values(c.props)){
      const range=actual?[actual[a.id].scale,actual[a.id].scale]:[a.scale*(1-a.error.scaleFraction*f),a.scale*(1+a.error.scaleFraction*f)];
      if(range[0]<.01-E||range[1]>1.99+E)scaleIssues.push({prop:a.id,range,limit:[.01,1.99]});
    }
    cases.sort((a,b)=>a.slackM-b.slackM);
    const failed=cases.filter(x=>x.slackM < -E).length;
    return {certificate:failed+scaleIssues.length===0,failCount:failed+scaleIssues.length,critical:cases.slice(0,10),
      scaleIssues,totalChecks:cases.length+Object.keys(c.props).length};
  }
  function audit(input,brief){
    const c=context(input,brief);
    if(c.stop)return c.stop;
    const proof=calculate(c,1);
    return status(proof.certificate?'certified':'unproven',proof);
  }
  function fit(input,brief){
    const c=context(input,brief);
    if(c.stop)return c.stop;
    const nominal=calculate(c,0);
    if(!nominal.certificate)return status('blocked',{reason:'nominalBudget',safeFactor:null,...nominal});
    const full=calculate(c,1);
    if(full.certificate)return status('fitted',{safeFactor:1,factorPPM:1000000,unprovenAbove:null,...full});
    let lo=0,hi=1;
    for(let i=0;i<27;i++){
      const m=(lo+hi)/2;
      if(calculate(c,m).certificate)lo=m;
      else hi=m;
    }
    // Preserve a downward-rounded portable factor. The MCP text channel
    // rounds decimals by default, so provide exact integer millionths too.
    const factorPPM=Math.floor(lo*1e6), safeFactor=factorPPM/1e6;
    return status('fitted',{safeFactor,factorPPM,unprovenAbove:hi,
      fullBudget:{failCount:full.failCount,critical:full.critical[0]??null,scaleIssues:full.scaleIssues},...calculate(c,safeFactor)});
  }
  function probe(input,brief,actual){
    const c=context(input,brief);
    if(c.stop)return c.stop;
    const o=copy(actual,need);
    fields(o,['groups','roles'],'probe');
    const {groups={},roles={}}=o;
    function perturb(q,p,label,role){
      fields(q,role?['translationM','yawDeg','scaleFraction']:['translationM','yawDeg'],label);
      const {translationM=arr0,yawDeg=0,scaleFraction=0}=q;
      need(vec(translationM,3,8)&&translationM.every((x,k)=>Math.abs(x)<=p.translationM[k]+E)&&
        finite(yawDeg,-p.yawDeg-E,p.yawDeg+E)&&finite(scaleFraction,-p.scaleFraction-E,p.scaleFraction+E),label+' exceeds the authored budget');
      return {translationM,yawDeg,scaleFraction};
    }
    const G=Object.fromEntries(keys(groups,8,'group errors').map(k=>{
      need(own(c.groupBounds,k),'unknown calibration group '+k);
      return [k,perturb(groups[k],c.groupBounds[k],k,false)];
    }));
    const D=Object.fromEntries(keys(roles,32,'role errors').map(k=>{
      need(own(c.roleBounds,k),'unknown independent error role '+k);
      return [k,perturb(roles[k],c.roleBounds[k],k,true)];
    }));
    const observed=Object.fromEntries(Object.entries(c.props).map(([k,a])=>{
      const d=D[k]??zero, g=a.group===undefined?zero:G[a.group]??zero, center=groupOf(c,a)?.center??arr0;
      const pos=add(add(center,spin(sub(add(a.pos,d.translationM),center),g.yawDeg)),g.translationM);
      const scale=1+d.scaleFraction,angle=a.yawDeg+d.yawDeg+g.yawDeg;
      return [k,box(pos,angle,mul(a.min,scale),mul(a.max,scale),{scale:a.scale*scale})];
    }));
    const tested=calculate(c,0,observed), {certificate,...rest}=tested;
    return status(certificate?'passed':'counterexample',{...rest,
      poses:Object.fromEntries(Object.entries(observed).map(([k,q])=>[k,{localPos:q.pos,yawDeg:q.yawDeg,scale:q.scale}]))});
  }
  return {globals:{setTolerance:{audit,fit,probe}}};
}
