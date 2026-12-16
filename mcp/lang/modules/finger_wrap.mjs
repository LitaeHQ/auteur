// Static fictional three-link digits wrapped around a supplied cylindrical handle.
import {isProxy} from 'node:util/types';
const tags=['finger wrap','opposed thumb','cylindrical prop','virtual grip','three link finger','finger contact sector','offline performance'];
const example='const p=fingerWrap.plan({handle:{radiusM:.10,lengthM:.45},digits:{index:{axialM:.055,root:[.27,.09],lengthsM:[.09,.08,.05],anglesDeg:[0,20],padM:.016},middle:{axialM:0,root:[.275,.07],lengthsM:[.09,.08,.05],anglesDeg:[0,22],padM:.016},thumb:{axialM:-.06,root:[-.27,-.09],lengthsM:[.09,.08,.05],anglesDeg:[180,160],padM:.019}},opposition:[{a:"index",b:"thumb",minDeg:145}]});';
export const api=[
  {name:'fingerWrap.plan',tags,sig:'fingerWrap.plan({handle,digits,opposition=[],edgeM=.01,betweenM=.006,budget=18000})',required:['state','search','executed'],
    returns:'{state,reason?,choice?,search,executed:false,runtimeContact:null,visualConfirmed:null}',
    summary:'Offline. Choose contact sectors and three-link joint branches for fictional digit capsules around a finite cylindrical prop. Checks handle non-penetration, axial fit, digit-to-digit separation and declared opposed contact ranges. Static geometry only, not a physical grasp, rig or animation. See docs/finger-wrap.md.',example:example+'\nreturn p;'},
  {name:'fingerWrap.inspect',tags,sig:'fingerWrap.inspect(originalPlan)',required:['state','digits','executed'],
    returns:'{state,digits,minimumInterDigitGapM,handle,executed:false,runtimeContact:null,visualConfirmed:null}',
    summary:'Offline. Return modeled world digit roots, joints, tip pad centres and cylinder-surface touch targets from the same original plan.',example:example+'\nreturn p.state==="planned"?fingerWrap.inspect(p):p;'}
];
export const checks=[{name:'a virtual clasp opposing thumb and fingers meets the modeled handle without overlap',
  code:example+'\nconst a=fingerWrap.inspect(p); return p.state==="planned" && p.choice.thumb.angleDeg===-180 && a.minimumInterDigitGapM>=.006 && !a.executed;'}];

const R=Math.PI/180, E=1e-8;
const number=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const id=k=>typeof k==='string'&&/^[a-z][a-z0-9_-]{0,30}$/i.test(k)&&!(k in Object.prototype)&&k!=='then';
const round=n=>Math.round(n*1e8)/1e8||0,rv=v=>v.map(round);
const move=(a,b,u)=>a.map((v,i)=>v+(b[i]-v)*u), add=(a,b)=>a.map((v,i)=>v+b[i]), sub=(a,b)=>a.map((v,i)=>v-b[i]), mul=(a,s)=>a.map(v=>v*s);
const dot=(a,b)=>a.reduce((z,x,i)=>z+x*b[i],0),norm=v=>Math.hypot(...v),unit=v=>mul(v,1/norm(v)),clamp=(v,l,h)=>Math.max(l,Math.min(h,v));
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const cross2=(a,b)=>a[0]*b[1]-a[1]*b[0];
const wrap=v=>((v+180)%360+360)%360-180;
const scope=()=>({source:'provided-virtual-digit-rig',executed:false,visualConfirmed:null,runtimeContact:null,graspStability:null});
const angular=(a,b)=>Math.atan2(Math.abs(cross2(a,b)),dot(a,b))/R;
function pointSegment(p,a,b){
  const u=sub(b,a),n=dot(u,u),t=n?clamp(dot(sub(p,a),u)/n,0,1):0;
  return norm(sub(p,move(a,b,t)));
}
function segmentGap(a,b,c,d){
  const u=sub(b,a),v=sub(d,c),s=sub(c,a),n=cross2(u,v);
  // When parallel, an overlapping projection is seen by a closest endpoint;
  // otherwise the intersection of interiors is the only missed case.
  if(Math.abs(n)>1e-14){
    const t=cross2(s,v)/n,w=cross2(s,u)/n;
    if(t>=0&&t<=1&&w>=0&&w<=1)return 0;
  }
  return Math.min(pointSegment(a,c,d),pointSegment(b,c,d),pointSegment(c,a,b),pointSegment(d,a,b));
}
function pointsWorld(m,flat,z) {
  return add(m.origin,add(mul(m.N,z),add(mul(m.U,flat[0]),mul(m.V,flat[1]))));
}
function candidates(m,d) {
  const valid=[],reasons=Object.create(null),check=k=>{reasons[k]=(reasons[k]??0)+1;};
  for(const [j,deg] of d.angles.entries())for(const [k,tilt] of d.tilts.entries())for(const [l,sign] of d.branches.entries()){
    const n=[Math.cos(deg*R),Math.sin(deg*R)],tangent=[-n[1],n[0]],v=add(mul(n,-Math.cos(tilt*R)),mul(tangent,Math.sin(tilt*R))),
      tip=mul(n,m.radius+d.pad),j2=sub(tip,mul(v,d.links[2])),q=sub(j2,d.root),L=norm(q),[a,b]=d.links;
    if(L<1e-8||L<=Math.abs(a-b)+1e-10||L>=a+b-1e-10){check('unreachable-middle-joint');continue;}
    const direction=unit(q),bend=[-direction[1]*sign,direction[0]*sign],along=(a*a-b*b+L*L)/(2*L),
      j1=add(d.root,add(mul(direction,along),mul(bend,Math.sqrt(Math.max(0,a*a-along*along)))));
    const root=d.root,points=[root,j1,j2,tip],
      flex1=angular(sub(j1,root),sub(j2,j1)),flex2=angular(sub(j2,j1),sub(tip,j2));
    const flex=[flex1,flex2];
    if(flex.some((theta,i)=>theta<d.flex[i][0]-E||theta>d.flex[i][1]+E)){check('joint-flex');continue;}
    const worst=Math.min(...points.slice(1).map((p,i)=>pointSegment([0,0],points[i],p)))-m.radius-d.pad;
    if(worst<-E){check('digit-penetrates-cylinder');continue;}
    valid.push({name:d.name,deg,tilt,sign,points,cost:j*d.tilts.length*d.branches.length+k*d.branches.length+l,
      touch:mul(n,m.radius),pad:d.pad,z:d.z,flex,cylinderGap:worst});
  }
  return {valid,reasons};
}
function pairGap(a,b) {
  const A=a.points,B=b.points;
  let m=Infinity;
  for(let i=1;i<A.length;i++)for(let j=1;j<B.length;j++)m=Math.min(m,segmentGap(A[i-1],A[i],B[j-1],B[j]));
  return Math.hypot(m,a.z-b.z)-a.pad-b.pad;
}
function solve(m,v){
  const choices=v.map(x=>x.valid), order=choices.map((_,i)=>i).sort((a,b)=>choices[a].length-choices[b].length||a-b);
  const local=new Map(), reports={tested:0,intersections:0,oppositionFailures:0,boundsPruned:0};
  let best=null,limited=false;
  const picked=Array(choices.length).fill(null), mins=Array(order.length+1).fill(0);
  for(let i=order.length-1;i>=0;i--)mins[i]=mins[i+1]+Math.min(...choices[order[i]].map(c=>c.cost));
  function cached(i,j,gi,gj){
    if(i>j)return cached(j,i,gj,gi);
    const key=i+':'+j+':'+gi+':'+gj;if(local.has(key))return local.get(key);
    const a=choices[i][gi],b=choices[j][gj],o=m.opposition.find(q=>q.a===i&&q.b===j);
    const opposition=Math.abs(wrap(a.deg-b.deg));let t=null;
    if(o&&(opposition<o.min-E||opposition>o.max+E))t={state:'opposition'};
    else t={state:'geometry',gap:pairGap(a,b)};
    local.set(key,t);return t;
  }
  function visit(depth,cost,minGap) {
    if(limited)return;
    if(best&&cost+mins[depth]>=best.cost){reports.boundsPruned++;return;}
    if(depth===order.length){best={cost,minGap,selected:picked.map((k,i)=>choices[i][k])};return;}
    const i=order[depth];
    for(const [j,o] of choices[i].entries()){
      if(reports.tested>=m.budget){limited=true;return;}
      reports.tested++;
      let good=true,gap=minGap;
      for(const [k,a] of picked.entries())if(a!==null){
        const e=cached(i,k,j,a);
        if(e.state==='opposition'){reports.oppositionFailures++;good=false;break;}
        if(e.gap<m.between-E){reports.intersections++;good=false;break;}
        gap=Math.min(gap,e.gap);
      }
      if(!good)continue;
      picked[i]=j;
      visit(depth+1,cost+o.cost,gap);
      picked[i]=null;
      if(limited)return;
    }
  }
  visit(0,0,Infinity);
  return {best,limited,reports};
}

export function install({GtaError}) {
  const plans=new WeakMap();
  const fail=why=>{throw new GtaError('fingerWrap: '+why);};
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
  function combos(v,lo,hi,label,limit) {
    if(!Array.isArray(v)||v.length<1||v.length>limit||v.some(x=>!number(x,lo,hi))||new Set(v).size!==v.length)
      fail('invalid '+label);
    return v;
  }
  function parse(raw){
    const q=clone(raw),{handle:h,digits:d,opposition:opp=[]}=q;
    fields(q,['handle','digits','opposition','edgeM','betweenM','budget'],'spec');
    fields(h,['radiusM','lengthM','origin','axis','right'],'handle');
    const radius=bounded(h.radiusM,.015,.6,'handle radius'),length=bounded(h.lengthM,.05,2,'handle length'),
      origin=tuple(h.origin??[0,0,0],3,-250,250,'handle origin'),
      rawN=tuple(h.axis??[0,0,1],3,-2,2,'handle axis'),rawU=tuple(h.right??[1,0,0],3,-2,2,'handle right');
    if(norm(rawN)<.01||norm(rawU)<.01)fail('need nonzero handle directions');
    const N=unit(rawN),tmp=sub(unit(rawU),mul(N,dot(N,unit(rawU))));
    if(norm(tmp)<.05)fail('right direction must differ from axis');
    const U=unit(tmp),V=unit(cross(N,U)),names=plain(d)?Object.keys(d):[];
    if(names.length<2||names.length>6||new Set(names.map(x=>x.toLowerCase())).size!==names.length)fail('provide 2–6 distinct digits');
    const digits=names.map(name=>{
      const x=d[name];fields(x,['root','axialM','lengthsM','padM','anglesDeg','tiltsDeg','branches','flexDeg'],'digit '+name);
      const root=tuple(x.root,2,-2,2,'digit root'),z=bounded(x.axialM,-1,1,'axial offset'),
        links=tuple(x.lengthsM,3,.006,.42,'digit link lengths'),pad=bounded(x.padM??.014,.003,.085,'digit pad radius'),
        angles=combos(x.anglesDeg,-360,360,'contact angles',12).map(wrap),tilts=combos(x.tiltsDeg??[0],-65,65,'tip approach angles',5);
      if(new Set(angles.map(round)).size!==angles.length)fail('duplicate wrapped contact angles');
      const branches=combos(x.branches??[1,-1],-1,1,'bend branches',2);if(branches.includes(0)||branches.some(k=>!Number.isInteger(k)))fail('bend branches must be ±1');
      const flex=x.flexDeg??[[2,160],[0,150]];
      if(!Array.isArray(flex)||flex.length!==2)fail('declare two flex ranges');
      for(const k of flex){const [a,b]=tuple(k,2,0,175,'flex range');if(a>b)fail('flex range order');}
      return {name,root,z,links,pad,angles,tilts,branches,flex};
    });
    if(!Array.isArray(opp)||opp.length>12)fail('choose up to 12 opposition pairs');
    const seen=new Set(),opposition=opp.map(x=>{
      fields(x,['a','b','minDeg','maxDeg'],'opposition');
      if(!id(x.a)||!id(x.b)||x.a===x.b||!names.includes(x.a)||!names.includes(x.b))fail('opposition needs two known distinct digits');
      const [a,b]=[names.indexOf(x.a),names.indexOf(x.b)].sort((a,b)=>a-b),key=a+':'+b;
      if(seen.has(key))fail('duplicate opposition pair');seen.add(key);
      const min=bounded(x.minDeg,0,180,'minimum opposition angle'),max=bounded(x.maxDeg??180,min,180,'maximum opposition angle');
      return {a,b,min,max};
    });
    const budget=bounded(q.budget??18000,1,60000,'budget');if(!Number.isInteger(budget))fail('budget must be integer');
    return {radius,length,origin,N,U,V,names,digits,opposition,budget,
      edge:bounded(q.edgeM??.01,0,.2,'handle end margin'),between:bounded(q.betweenM??.006,0,.25,'interdigit clearance')};
  }
  function plan(raw){
    const m=parse(raw);
    const edge=m.digits.find(d=>Math.abs(d.z)+d.pad+m.edge>m.length/2+E);
    if(edge)return {state:'blocked',reason:'digit-outside-padded-handle-length',digit:edge.name,search:{tested:0},...scope()};
    const choices=m.digits.map(d=>candidates(m,d)), i=choices.findIndex(x=>!x.valid.length);
    if(i>=0)return {state:'blocked',reason:'no-safe-local-digit-candidate',digit:m.names[i],rejected:choices[i].reasons,search:{tested:0},...scope()};
    const r=solve(m,choices),search={...r.reports,candidates:Object.fromEntries(m.names.map((n,j)=>[n,choices[j].valid.length]))};
    if(!r.best)return {state:r.limited?'inconclusive':'blocked',
      reason:r.limited?'search-budget':'no-joint-compatible-wrap',search,...scope()};
    const out={state:'planned',
      choice:Object.fromEntries(r.best.selected.map(c=>[c.name,{angleDeg:c.deg,distalTiltDeg:c.tilt,bendBranch:c.sign}])),
      preferenceCost:r.best.cost,optimalAmongSuppliedChoices:!r.limited,search,...scope()};
    plans.set(out,{m,best:r.best});return out;
  }
  function inspect(p){
    const v=plans.get(p);if(!v)fail('use the original successful result in one invocation');
    const {m,best}=v;
    const digits=Object.fromEntries(best.selected.map(d=>{
      const [root,joint1,joint2,tipPadCentre]=d.points.map(x=>rv(pointsWorld(m,x,d.z)));
      return [d.name,{root,joint1,joint2,tipPadCentre,modeledSurfacePoint:rv(pointsWorld(m,d.touch,d.z)),
        axialM:d.z,flexDeg:rv(d.flex),cylinderGapM:round(d.cylinderGap),padRadiusM:d.pad}];
    }));
    return {state:'modeled',digits,minimumInterDigitGapM:round(best.minGap),
      handle:{origin:rv(m.origin),axis:rv(m.N),radiusM:m.radius,lengthM:m.length},...scope()};
  }
  return {globals:{fingerWrap:{plan,inspect}}};
}
