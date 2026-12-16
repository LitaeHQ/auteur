// Offline choreography with a fictional, unlocked, vertical hinged scenic panel.
import {isProxy} from 'node:util/types';
const tags=['scenic hinge','swing arc','moving handle','contact choreography','display panel','hinged prop','continuous clearance','offline'];
const example='const p=panelTurn.plan({durationS:3,panel:{pivot:[0,0,0],widthM:1.1,thicknessM:.08,heightM:1.8,grip:[1.02,-.08,1.1]},swings:[{id:"inward",startS:.6,moveS:1.5,deltaDeg:-75}],bodyTracks:[{id:"outside",keys:[[0,[1.36,-.28,0]],[.6,[1.36,-.28,0]],[1.35,[1.05,-.97,0]],[2.1,[.28,-1.38,0]],[3,[.28,-1.38,0]]]}],hand:{lengthsM:[.46,.43],offset:[0,0,1.15],pole:[0,0,1]}});';
export const api=[
  {name:'panelTurn.plan',tags,sig:'panelTurn.plan({durationS,panel,swings,bodyTracks,hand,leadS=.1,tailS=.1,body={},columns={},clearanceM=.035})',required:['state','search','executed'],
    returns:'{state,reason?,swing?,bodyTrack?,contactS?,search,executed:false,runtimeContact:null,visualConfirmed:null}',
    summary:'Offline. Select a signed, timed swing of a supplied fictional prop panel plus an actor track. Certifies modeled panel/column and body/leaf clearance and continuous grip reach and bend limits before, during and immediately after the swing. Does not act on a game or a real fixture. See docs/panel-turn.md.',example:example+'\nreturn p;'},
  {name:'panelTurn.at',tags,sig:'panelTurn.at(originalPlan,atS)',required:['state','panel','body','executed'],
    returns:'{state,atS,panel,body,hand?,executed:false,runtimeContact:null,visualConfirmed:null}',
    summary:'Offline. Scrub the authored virtual panel pose, world handle, actor pivot, and optional two-link joint in the chosen contact window.',example:example+'\nreturn p.state==="planned"?panelTurn.at(p,1.35):p;'},
];
export const checks=[{name:'a virtual panel tracks the authored handle through an offset swing',
  code:example+'\nconst a=panelTurn.at(p,1.35); return p.state==="planned" && a.panel.angleDeg===-37.5 && a.hand.tip[0]===a.panel.handle[0] && !a.executed;'}];

const EPS=1e-8, RAD=Math.PI/180, MIN_TIME=.00045, MAX_SPANS=16000;
const number=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b;
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const id=k=>typeof k==='string'&&/^[a-z][a-z0-9_-]{0,23}$/i.test(k)&&!(k in Object.prototype)&&k!=='then';
const add=(a,b)=>a.map((v,i)=>v+b[i]), sub=(a,b)=>a.map((v,i)=>v-b[i]);
const mul=(a,s)=>a.map(v=>v*s), dot=(a,b)=>a.reduce((z,v,i)=>z+v*b[i],0), norm=a=>Math.hypot(...a);
const clamp=(v,l,h)=>Math.max(l,Math.min(h,v)), unit=a=>mul(a,1/norm(a));
const rotate=([x,y,z],yaw)=>[x*Math.cos(yaw)-y*Math.sin(yaw),x*Math.sin(yaw)+y*Math.cos(yaw),z];
const round=n=>Math.round(n*1e8)/1e8||0, vec=a=>a.map(round);
const scope=()=>({source:'provided-kinematic-panel',executed:false,runtimeContact:null,worldClearance:null,visualConfirmed:null});
const smoother=u=>u*u*u*(10+u*(-15+6*u));
const deriv=u=>30*u*u*(1-u)*(1-u);
function leaf(m,s,t) {
  const u=clamp((t-s.start)/s.move,0,1), yaw=m.from+s.delta*smoother(u), speed=s.delta*deriv(u)/s.move;
  return {yaw,speed,grip:add(m.pivot,rotate(m.grip,yaw))};
}
function maxOmega(s,a,b) {
  const u=clamp((a-s.start)/s.move,0,1), v=clamp((b-s.start)/s.move,0,1);
  return Math.abs(s.delta)*deriv(clamp(.5,u,v))/s.move;
}
function bodyAt(tr,t) {
  const i=tr.keys.findIndex((k,i)=>i>0&&k[0]>=t);
  const [tb,b]=tr.keys[i],[ta,a]=tr.keys[i-1];
  return add(a,mul(sub(b,a),(t-ta)/(tb-ta)));
}
function boxDistance(m,angle,p) {
  const [x,y]=rotate([p[0]-m.pivot[0],p[1]-m.pivot[1],0],-angle);
  return Math.hypot(Math.max(-x,x-m.width,0),Math.max(Math.abs(y)-m.halfT,0));
}
function inspectWorld(m,s,tr,t,hold) {
  const panel=leaf(m,s,t), body=bodyAt(tr,t);
  const corridors=[{why:'body-panel-approach',key:'body',gap:boxDistance(m,panel.yaw,body)-m.bodyRadius-m.clearance}];
  for(const c of m.columns)corridors.push({why:'panel-column-approach',key:c.id,gap:boxDistance(m,panel.yaw,c.xy)-c.r-m.clearance});
  const reach=[];
  if(hold){
    const shoulder=add(body,tr.offset), aim=sub(panel.grip,shoulder), d=norm(aim);
    reach.push({why:'handle-too-far',gap:m.maxReach-d},{why:'handle-too-close',gap:d-m.minReach},
      {why:'unstable-bend-pole',gap:m.align*d-Math.abs(dot(aim,tr.pole))});
  }
  return {panel,body,corridors,reach};
}
function examine(m,s,tr,total) {
  const cutoff=Math.min(m.duration,s.end+m.tail), lead=s.start-m.lead;
  const handMoves=Math.abs(s.delta)*1.875/s.move*m.gripRadius;
  if(handMoves>m.maxHandSpeed+EPS)return {state:'blocked',reason:'handle-travel-rate',valueMps:round(handMoves),limitMps:m.maxHandSpeed};
  const omega=Math.abs(s.delta)*1.875/s.move;
  if(omega>m.maxOmega+EPS)return {state:'blocked',reason:'panel-turn-rate',valueDegPerS:round(omega/RAD),limitDegPerS:m.maxOmega/RAD};
  for(let i=1;i<tr.keys.length;i++){
    const [a,p]=tr.keys[i-1],[b,q]=tr.keys[i], speed=norm(sub(q,p))/(b-a);
    if(speed>m.maxRootSpeed+EPS)return {state:'blocked',reason:'body-track-speed',atS:a,valueMps:round(speed),limitMps:m.maxRootSpeed};
  }
  const knots=[...new Set([0,m.duration,lead,s.start,s.end,cutoff,...tr.keys.map(k=>k[0])])].sort((a,b)=>a-b);
  let uncertain=null;
  function verify(t,hold,rates) {
    const {corridors,reach}=inspectWorld(m,s,tr,t,hold);
    const checks=[
      ...corridors.map((q,i)=>({...q,L:i===0?rates.bodyXY+rates.leaf:rates.leaf})),
      ...reach.map((q,i)=>({...q,L:i===2?rates.rel*(1+m.align):rates.rel})),
    ];
    const hit=checks.find(q=>q.gap< -EPS);
    if(hit)return {failure:{state:'blocked',reason:hit.why,subject:hit.key??'handle',atS:round(t),marginM:round(hit.gap)}};
    return {checks};
  }
  for(const t of knots) {
    const v=verify(t,t>=lead&&t<=cutoff,{bodyXY:0,leaf:0,rel:0});
    if(v.failure)return v.failure;
  }
  for(let i=1;i<knots.length;i++){
    const b=knots[i],a=knots[i-1],len=b-a;
    if(len<=0)continue;
    const hold=(a+b)/2>=lead&&(a+b)/2<=cutoff,delta=sub(bodyAt(tr,b),bodyAt(tr,a));
    const bodySpeed=norm(delta)/len, bodyXY=Math.hypot(delta[0],delta[1])/len;
    const stack=[[a,b]];
    while(stack.length) {
      if(++total.spans>MAX_SPANS)return {state:'inconclusive',reason:'certification-budget'};
      const [x,y]=stack.pop(), mid=(x+y)/2,w=maxOmega(s,x,y);
      const q=verify(mid,hold,{bodyXY,leaf:w*m.panelRadius,rel:bodySpeed+w*m.gripRadius});
      if(q.failure)return q.failure;
      const border=q.checks.find(k=>k.gap+EPS<k.L*(y-x)/2);
      if(!border)continue;
      if(y-x<MIN_TIME){uncertain={state:'inconclusive',reason:'near-limit-between-samples',check:border.why,atS:round(mid)};continue;}
      stack.push([mid,y],[x,mid]);
    }
  }
  return uncertain??{state:'planned'};
}

export function install({GtaError}) {
  const records=new WeakMap();
  const fail=why=>{throw new GtaError('panelTurn: '+why);};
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
  function unique(a,max,label) {
    if(!Array.isArray(a)||a.length<1||a.length>max||a.some(v=>!plain(v)||!id(v.id))||new Set(a.map(v=>v.id.toLowerCase())).size!==a.length)
      fail('invalid '+label+' entries or names');
    return a;
  }
  function parse(raw){
    const q=clone(raw),{panel:p,hand:h,body:b={},columns:col={}}=q;
    fields(q,['durationS','panel','swings','bodyTracks','hand','leadS','tailS','body','columns','clearanceM'],'spec');
    fields(p,['pivot','widthM','thicknessM','heightM','grip','fromDeg','maxTurnDegPerS'],'panel');
    fields(h,['lengthsM','offset','pole','flexDeg','minPoleAngleDeg','maxHandleSpeedMps'],'hand');
    fields(b,['radiusM','maxRootSpeedMps'],'body');
    const duration=bounded(q.durationS,.4,20,'durationS'),lead=bounded(q.leadS??.1,0,2,'leadS'),tail=bounded(q.tailS??.1,0,2,'tailS'),
      pivot=tuple(p.pivot,3,-250,250,'hinge pivot'),width=bounded(p.widthM,.16,3,'panel width'),
      halfT=bounded(p.thicknessM,.012,.3,'panel thickness')/2,height=bounded(p.heightM,.2,4,'panel height'),grip=tuple(p.grip,3,-4,4,'grip XYZ');
    if(grip[0]<.05||grip[0]>width-.01||grip[2]<.06||grip[2]>height-.03||
      Math.abs(grip[1])<halfT||Math.abs(grip[1])>halfT+.35)fail('grip must be on or outside a declared panel face, away from hinge');
    if(!plain(col)||Object.keys(col).length>12)fail('choose up to twelve named columns');
    const columns=Object.entries(col).map(([id,c])=>{
      fields(c,['xy','radiusM'],'column '+id);
      return {id,xy:tuple(c.xy,2,-250,250,'column centre'),r:bounded(c.radiusM,.025,4,'column radius')};
    });
    const from=bounded(p.fromDeg??0,-360,360,'closed heading')*RAD,
      maxOmega=bounded(p.maxTurnDegPerS??140,5,320,'panel turn cap')*RAD,
      lengths=tuple(h.lengthsM,2,.03,2,'hand links'), off=tuple(h.offset,3,-3,3,'shoulder offset'),
      pole=tuple(h.pole,3,-5,5,'bend pole'),flex=tuple(h.flexDeg??[5,155],2,.25,179.75,'flex range');
    if(norm(pole)<1e-8||flex[0]>flex[1])fail('invalid hinge-performance bend geometry');
    const swings=unique(q.swings,10,'swing').map(s=>{
      fields(s,['id','startS','moveS','deltaDeg'],'swing '+s.id);
      const start=bounded(s.startS,lead,duration,'swing start'),move=bounded(s.moveS,.15,8,'moveS'),delta=bounded(s.deltaDeg,-165,165,'signed swing');
      if(Math.abs(delta)<5||start+move+tail>duration+EPS)fail('declared contact window exceeds shot, or swing below 5 degrees');
      const end=Math.min(duration,start+move);
      return {id:s.id,start,move:end-start,delta:delta*RAD,end};
    });
    const tracks=unique(q.bodyTracks,6,'body track').map(tr=>{
      fields(tr,['id','keys','yawDeg'],'track '+tr.id);
      const yaw=bounded(tr.yawDeg??0,-360,360,'body yaw')*RAD;
      if(!Array.isArray(tr.keys)||tr.keys.length<2||tr.keys.length>12)fail('choose 2–12 body keys');
      let last=-1;
      const keys=tr.keys.map(k=>{
        if(!Array.isArray(k)||k.length!==2)fail('invalid body key');
        const t=bounded(k[0],0,duration,'body key time');
        if(last>=0&&t-last<.003-EPS)fail('body key times need 3 ms separation');last=t;
        return [t,tuple(k[1],3,-250,250,'body key XYZ')];
      });
      if(keys[0][0]!==0||keys.at(-1)[0]!==duration)fail('body track must cover shot endpoints');
      return {id:tr.id,yaw,keys,offset:rotate(off,yaw),pole:rotate(unit(pole),yaw)};
    });
    const reach=ang=>Math.hypot(lengths[0]-lengths[1],2*Math.sqrt(lengths[0]*lengths[1])*Math.cos(.5*ang*RAD));
    return {duration,lead,tail,pivot,width,halfT,height,grip,columns,from,maxOmega,swings,tracks,lengths,
      panelRadius:Math.hypot(width,halfT),gripRadius:Math.hypot(grip[0],grip[1]),minReach:reach(flex[1]),maxReach:reach(flex[0]),
      align:Math.cos(bounded(h.minPoleAngleDeg??8,1,89,'minimum pole angle')*RAD),
      clearance:bounded(q.clearanceM??.035,0,.7,'clearance'),bodyRadius:bounded(b.radiusM??.19,.04,.8,'body radius'),
      maxRootSpeed:bounded(b.maxRootSpeedMps??3,.1,8,'body speed'),maxHandSpeed:bounded(h.maxHandleSpeedMps??2.3,.1,8,'handle speed')};
  }
  function plan(raw){
    const m=parse(raw),work={spans:0}, search={tested:0,blocked:0,unresolved:0,spans:0},reasons=[];
    for(const s of m.swings)for(const tr of m.tracks){
      if(work.spans>MAX_SPANS)break;
      search.tested++;
      const r=examine(m,s,tr,work);
      search.spans=Math.min(work.spans,MAX_SPANS);
      if(r.state==='planned'){
        const r0={state:'planned',swing:s.id,bodyTrack:tr.id,signedDegrees:round(s.delta/RAD),
          contactS:[round(s.start-m.lead),round(Math.min(m.duration,s.end+m.tail))],moveS:[round(s.start),round(s.end)],search,reasons,
          firstByProvidedOrder:search.unresolved===0,...scope()};
        records.set(r0,{m,s,tr});return r0;
      }
      if(r.state==='inconclusive')search.unresolved++;else search.blocked++;
      if(reasons.length<8)reasons.push({swing:s.id,track:tr.id,...r});
    }
    return {state:search.unresolved?'inconclusive':'blocked',
      reason:search.unresolved?'bounded-certification-incomplete':'no-authored-combination-passed',search,reasons,...scope()};
  }
  function at(p,t){
    const g=records.get(p);if(!g)fail('use the original successful result in one invocation');
    const {m,s,tr}=g;
    bounded(t,0,m.duration,'scrub time');
    const hold=t>=s.start-m.lead&&t<=Math.min(m.duration,s.end+m.tail),{panel,body,corridors}=inspectWorld(m,s,tr,t,hold);
    let hand=null;
    if(hold) {
      const root=add(body,tr.offset),d=sub(panel.grip,root), dist=norm(d),ax=unit(d);
      const bend=unit(sub(tr.pole,mul(ax,dot(ax,tr.pole)))),[a,b]=m.lengths;
      const along=(a*a-b*b+dist*dist)/(2*dist), out=Math.sqrt(Math.max(0,a*a-along*along));
      hand={root:vec(root),joint:vec(add(root,add(mul(ax,along),mul(bend,out)))),tip:vec(panel.grip),
        remainingReachM:round(Math.min(dist-m.minReach,m.maxReach-dist))};
    }
    return {state:'predicted',atS:t,phase:t<s.start?'before-swing':t<s.end?'swing':'after-swing',
      panel:{hinge:vec(m.pivot),angleDeg:round(panel.yaw/RAD),turnDegPerS:round(panel.speed/RAD),handle:vec(panel.grip),
        widthM:m.width,thicknessM:m.halfT*2,heightM:m.height},body:{position:vec(body),yawDeg:round(tr.yaw/RAD)},hand,
      minimumProxyClearanceM:round(Math.min(...corridors.map(c=>c.gap))),...scope()};
  }
  return {globals:{panelTurn:{plan,at}}};
}
