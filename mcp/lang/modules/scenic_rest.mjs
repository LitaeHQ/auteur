// Static authored scenery rehearsal. Convex support footprint is a geometric
// screen of a marked point. No load estimate, adhesive support or actual contact.
import { install as layoutInstall } from './set_layout.mjs';

const tags=['scenic support','plinth','display','balanced set','contact','geometry','offline','set layout'];
const demo='const s={anchors:{deck:{pos:[10,20,3],yawDeg:35}},assets:{base:{model:"plinth",source:"model",box:{min:[-.4,-.4,0],max:[.4,.4,1]}}},props:{left:{asset:"base",anchor:"deck",offset:[-1,0,0]},right:{asset:"base",anchor:"deck",offset:[1,0,0]}}}; const b={anchor:"deck",supports:["left","right"],piece:{name:"display",assetName:"artistStock",model:"artwork",source:"model",box:{min:[-1.6,-.3,-.05],max:[1.6,.3,.2]},balance:[0,0]},poses:[{at:[0,0]},{at:[.6,0]}]}; ';
export const api=[
  {name:'scenicRest.plan',sig:'scenicRest.plan(layout,{anchor,supports,piece,poses,minSupports=2,minAreaM2=0.02,insetM=0.05,contactBandM=0.001})',tags,
    returns:'{ok,state:"screened"|"blocked",spec,pieceSpec,selection,screen,tried,visualConfirmed:null,worldClearance:null}',
    summary:'Offline: screen authored poses for a fictional one-piece display on multiple supplied plinth tops, respecting transformed footprints, contact-area thresholds, and signed balance-point margin. No attaching, spawning, or claims about stability. Returns combined review layout and isolated new-piece layout. See docs/scenic-rest.md.',
    example:demo+'return scenicRest.plan(s,b)'},
  {name:'scenicRest.check',sig:'scenicRest.check(layout,brief)',tags,
    returns:'{ok,state:"screened"|"blocked",contacts,footprint,balanceMarginM,supportCount,violations,visualConfirmed:null,worldClearance:null}',
    summary:'Offline: independently reproject a supplied static layout, check non-overlapping top contact patches and a balance point against their convex hull. Clear only within the given box and near-contact model; no runtime or structural guarantee.',
    example:demo+'const p=scenicRest.plan(s,b); return scenicRest.check(p.spec,b)'},
];
const rad=Math.PI/180,EPS=1e-8;
const evidence={source:'supplied',executed:false,visualConfirmed:null,worldClearance:null};
const dict=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const finite=(v,min,max)=>Number.isFinite(v)&&v>=min&&v<=max;
const norm=d=>(d%360+360)%360;
const near=(a,b)=>Math.abs(a-b)<=EPS;
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1]];
const add=(a,b)=>[a[0]+b[0],a[1]+b[1]];
const cross=(a,b)=>a[0]*b[1]-a[1]*b[0];
const side=(p,a,b)=>cross(sub(b,a),sub(p,a));
const spin=([x,y],a)=>[x*Math.cos(a*rad)-y*Math.sin(a*rad),x*Math.sin(a*rad)+y*Math.cos(a*rad)];
const area=(p)=>p.length<3?0:Math.abs(p.reduce((a,v,i)=>a+cross(sub(v,p[0]),sub(p[(i+1)%p.length],p[0])),0))/2;
const nameOK=k=>typeof k==='string'&&/^[A-Za-z][\w-]{0,31}$/.test(k)&&!(k in Object.prototype)&&k!=='then';

function hull(points){
  function half(list){
    const stack=[];
    for(const p of list){
      while(stack.length>=2&&side(p,stack.at(-2),stack.at(-1))<=EPS)stack.pop();
      stack.push(p);
    }
    return stack.slice(0,-1);
  }
  points.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
  return half(points).concat(half(points.reverse()));
}

// Sutherland-Hodgman clip against a convex CCW footprint.
function clipped(subject,poly){
  let out=subject;
  for(const [i,a] of poly.entries()){
    if(!out.length)return [];
    const b=poly[(i+1)%poly.length],before=out;
    out=[];
    let p=before.at(-1),d=side(p,a,b);
    for(const q of before){
      const e=side(q,a,b);
      if((d>=0)!==(e>=0)){
        const t=d/(d-e);
        out.push([p[0]+(q[0]-p[0])*t,p[1]+(q[1]-p[1])*t]);
      }
      if(e>=0)out.push(q);
      p=q;d=e;
    }
  }
  return out;
}

export function install({GtaError}) {
  const setLayout=layoutInstall({GtaError}).globals.setLayout;
  const need=(valid,message)=>{if(!valid)throw new GtaError('scenicRest: '+message);};
  function fields(o,opts,what){
    need(dict(o)&&Object.keys(o).every(k=>opts.includes(k)),what+' has unknown fields or is not an object');
  }
  function num(v,min,max,what){
    need(finite(v,min,max),what+' must be '+min+'..'+max);
    return v;
  }
  function vec(v,len,cap,what){
    need(Array.isArray(v)&&v.length===len,what+' needs '+len+' coordinates');
    return [...v].map(x=>num(x,-cap,cap,what));
  }
  function parse(layout,brief){
    fields(brief,['anchor','supports','piece','poses','minSupports','minAreaM2','insetM','contactBandM'],'brief');
    const {anchor,supports,piece,poses,minSupports=2,minAreaM2=.02,insetM=.05,contactBandM=.001}=brief;
    need(dict(layout)&&(layout.clearanceM===undefined||layout.clearanceM===0),
      'setLayout clearanceM must be zero for deliberate multi-support contact');
    const base=setLayout.plan(layout);
    need(typeof anchor==='string'&&Object.hasOwn(base.anchors,anchor),'unknown frame');
    need(Array.isArray(supports)&&supports.length>=1&&supports.length<=8&&
      new Set(supports).size===supports.length&&[...supports].every(n=>nameOK(n)&&Object.hasOwn(base.marks,n)),
      'supply 1–8 distinct existing support roles');
    need(Number.isInteger(minSupports)&&minSupports>=1&&minSupports<=supports.length,
      'minSupports must be a whole number within supplied support count');
    num(minAreaM2,.00001,10000,'minAreaM2');
    num(insetM,0,20,'insetM');
    num(contactBandM,0,.02,'contactBandM');
    fields(piece,['name','assetName','model','source','box','scale','balance'],'piece');
    need(nameOK(piece.name)&&nameOK(piece.assetName),'piece needs valid name and assetName');
    need(['model','estimate'].includes(piece.source),'piece source must be model or estimate');
    need(typeof piece.model==='string'&&(/^0x[\da-f]{6,16}$/i.test(piece.model)?BigInt(piece.model)!==0n:
      !/^0x/i.test(piece.model)&&/^[\w-]{1,128}$/.test(piece.model)),'piece needs an object model');
    fields(piece.box,['min','max'],'piece box');
    const min=vec(piece.box.min,3,200,'box min'),max=vec(piece.box.max,3,200,'box max');
    need(min.every((v,i)=>max[i]-v>=.001),'piece has degenerate box dimensions');
    const scale=num(piece.scale===undefined?1:piece.scale,.01,1.99,'scale');
    const balance=vec(piece.balance,2,200,'balance');
    need(balance.every((v,i)=>v>=min[i]&&v<=max[i]),'balance is a point in unscaled piece-local bounds');
    need(!supports.includes(piece.name),'piece cannot support itself');
    const choices=[];
    if(poses!==undefined){
      need(Array.isArray(poses)&&poses.length>=1&&poses.length<=64,'supply 1–64 candidate poses');
      for(const row of poses){
        fields(row,['at','yawDeg'],'pose');
        choices.push({at:vec(row.at,2,500,'pose at'),yawDeg:norm(num(row.yawDeg===undefined?0:row.yawDeg,-360,360,'pose yawDeg'))});
      }
      need(new Set(choices.map(o=>[...o.at,o.yawDeg].join(','))).size===choices.length,'repeated pose');
    }
    return {anchor,frame:base.anchors[anchor],base,layout,supports:[...supports],poses:choices,
      piece:{...piece,box:{min,max},scale,balance},minSupports,minAreaM2,insetM,contactBandM};
  }

  function model(p,frame){
    const [x,y]=spin(sub(p.pos,frame.pos),-frame.yawDeg);
    const z=p.pos[2]-frame.pos[2];
    const a=p.headingDeg-frame.yawDeg,{min,max}=p.box;
    const poly=[[min[0],min[1]],[max[0],min[1]],[max[0],max[1]],[min[0],max[1]]]
      .map(v=>add([x,y],spin(v,a)));
    return {xy:[x,y],poly,heading:a,bottom:z+min[2],top:z+max[2]};
  }
  function ghost(s,pose,bottom){
    const p=s.piece;
    const [wx,wy]=add(s.frame.pos,spin(pose.at,s.frame.yawDeg));
    return {pos:[wx,wy,s.frame.pos[2]+bottom-p.box.min[2]*p.scale],
      headingDeg:norm(s.frame.yawDeg+pose.yawDeg),
      box:{min:p.box.min.map(v=>v*p.scale),max:p.box.max.map(v=>v*p.scale)}};
  }
  function world(p,frame,z){
    return [...add(frame.pos,spin(p,frame.yawDeg)),frame.pos[2]+z];
  }
  function footprint(q,marks,piece){
    const d=model(piece,q.frame),contacts=[],violations=[];
    for(const id of q.supports){
      const s=model(marks[id],q.frame);
      const poly=clipped(d.poly,s.poly),areaM2=area(poly);
      if(areaM2<=EPS)continue;
      const gapM=d.bottom-s.top;
      if(gapM<-EPS&&s.bottom<d.top-EPS){
        violations.push({kind:'penetration',support:id,gapM});continue;
      }
      if(gapM< -EPS||gapM>q.contactBandM+EPS||areaM2<q.minAreaM2-EPS)continue;
      contacts.push({id,gapM,areaM2,poly,world:poly.map(v=>world(v,q.frame,s.top))});
    }
    for(const [i,c] of contacts.entries()) for(const d of contacts.slice(i+1))
      if(area(clipped(c.poly,d.poly))>EPS)violations.push({kind:'ambiguousContact',supports:[c.id,d.id]});
    const poly=hull(contacts.flatMap(x=>x.poly));
    const point=add(d.xy,spin(q.piece.balance.map(v=>v*q.piece.scale),d.heading));
    const rim=poly.length>=3&&area(poly)>EPS?Math.min(...poly.map((a,i)=>{
      const b=poly[(i+1)%poly.length],u=sub(b,a);
      return side(point,a,b)/Math.hypot(...u);
    })):null;
    if(contacts.length<q.minSupports) violations.push({kind:'contactCount',need:q.minSupports,got:contacts.length});
    if(rim===null||rim<q.insetM-EPS) violations.push({kind:'balanceInset',need:q.insetM,got:rim});
    const ok=!violations.length;
    return {...evidence,ok,state:ok?'screened':'blocked',
      supportCount:contacts.length,contacts,
      footprint:poly,worldFootprint:poly.map(p=>world(p,q.frame,d.bottom)),
      balancePoint:point,worldBalancePoint:world(point,q.frame,d.bottom),
      balanceMarginM:rim,violations};
  }

  function pieceMatches(q,m){
    const p=q.piece;
    return m&&m.on===undefined&&m.asset===p.assetName&&m.source===p.source&&m.model===p.model&&near(m.scale,p.scale)&&
      m.box.min.every((x,i)=>near(x,p.box.min[i]*p.scale)&&near(m.box.max[i],p.box.max[i]*p.scale));
  }
  function audit(q){
    const p=q.base.marks[q.piece.name];
    if(!pieceMatches(q,p)) return {...evidence,ok:false,state:'blocked',contacts:[],footprint:[],
      supportCount:0,balanceMarginM:null,violations:[{kind:'pieceMismatch'}]};
    const f=footprint(q,q.base.marks,p);
    if(!q.base.ok){
      f.ok=false;f.state='blocked';
      f.violations.push({kind:'layout',first:q.base.conflicts[0],count:q.base.conflictCount});
    }
    return f;
  }

  function plan(layout,brief){
    const q=parse(layout,brief),p=q.piece;
    need(q.poses.length,'plan needs candidate poses');
    const matching=(n,table)=>Object.keys(table).some(k=>k.toLowerCase()===n.toLowerCase());
    need(!matching(p.name,layout.props)&&!matching(p.assetName,layout.assets),'choose fresh piece and asset names');
    need(Object.keys(layout.props).length<32&&Object.keys(layout.assets).length<32,'setLayout has no slot left for piece');
    const fail=(first,tried)=>({...evidence,ok:false,state:'blocked',spec:null,pieceSpec:null,screen:null,tried,first});
    if(!q.base.ok)return fail({kind:'baseLayout',first:q.base.conflicts[0]},0);
    // Canonical data, not a shallow reference to caller-owned nested input.
    const worldKeepOut=Object.fromEntries(Object.entries(layout.keepOut??{}).filter(([,k])=>k.anchor===undefined));
    const base=setLayout.rebase(layout,{anchor:q.anchor,at:q.frame.pos,yawDeg:q.frame.yawDeg,worldKeepOut}).spec;
    const levels=[];
    for(const n of q.supports){
      const z=model(q.base.marks[n],q.frame).top;
      if(!levels.some(h=>near(h,z)))levels.push(z);
    }
    let best=null,first=null,tried=0;
    const asset={model:p.model,source:p.source,box:p.box};
    for(const [i,pose] of q.poses.entries())for(const z of levels){
      tried++;
      const g=ghost(q,pose,z);
      const offset=[...pose.at,z-p.box.min[2]*p.scale];
      if(![...g.pos,...offset].every(d=>Math.abs(d)<=100000)){
        first??={kind:'outOfBounds'};continue;
      }
      const f=footprint(q,q.base.marks,g);
      if(!f.ok){first??=f.violations[0];continue;}
      if(best&&best.screen.balanceMarginM>=f.balanceMarginM-EPS)continue;
      const prop={asset:p.assetName,scale:p.scale,anchor:q.anchor,offset,yawDeg:pose.yawDeg};
      const draft={...base,assets:{...base.assets,[p.assetName]:asset},props:{...base.props,[p.name]:prop}};
      const exact=setLayout.plan(draft);
      if(!exact.ok){first??={kind:'layout',first:exact.conflicts[0]};continue;}
      const verified=audit({...q,base:exact});
      if(!verified.ok){first??=verified.violations[0];continue;}
      const pieceSpec={anchors:{[q.anchor]:{pos:[...q.frame.pos],yawDeg:q.frame.yawDeg}},
        assets:{[p.assetName]:{...asset,box:{min:[...p.box.min],max:[...p.box.max]}}},
        props:{[p.name]:{...prop,offset:[...offset]}}};
      best={spec:draft,pieceSpec,screen:verified,selection:{pose:i,bottomM:z,at:pose.at,yawDeg:pose.yawDeg}};
    }
    return best?{...evidence,ok:true,state:'screened',...best,tried}:fail(first,tried);
  }
  return {globals:{scenicRest:{plan,check:(layout,brief)=>audit(parse(layout,brief))}}};
}
