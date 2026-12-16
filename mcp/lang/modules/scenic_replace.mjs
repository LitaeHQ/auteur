// Fit known alternate scenic stock to existing authored marks. No engine
// lookup, observed geometry, attachment, runtime replacement or deletion.
import { install as layoutInstall } from './set_layout.mjs';

const tags=['scenic replacement','substitute','reskin geometry','stock','volume overlap','layout','offline'];
const demo='const s={anchors:{deck:{pos:[10,20,3],yawDeg:30}},assets:{base:{model:"platform",source:"model",box:{min:[-.5,-.4,0],max:[.5,.4,1]}}},props:{display:{asset:"base",anchor:"deck",offset:[0,0,0]}}}; const b={stock:{near:{model:"other_platform",source:"model",box:{min:[-.45,-.4,0],max:[.45,.4,1]}}},roles:{display:{choices:[{asset:"near"}]}}}; ';
export const api=[
  {name:'scenicReplace.plan',sig:'scenicReplace.plan(layout,{stock,roles,minIoU=0.7,maxFaceDriftM=0.3,followerTolM=0.001,maxChecks=1024})',tags,
    returns:'{ok,state:"planned"|"candidate"|"blocked"|"inconclusive",spec,roles,followers,stats,visualConfirmed:null,worldClearance:null}',
    summary:'Offline: substitute supplied alternate assets at existing scenery marks. Match actual oriented model-box overlap and per-face bounds, honor authored alignment, stock counts, clearance and untouched supported followers. Return a checked layout, never replace an existing object.',
    example:demo+'return scenicReplace.plan(s,b)'},
  {name:'scenicReplace.check',sig:'scenicReplace.check(original,brief,proposed)',tags,
    returns:'{ok,state:"checked"|"blocked",roles,followers,issues,visualConfirmed:null,worldClearance:null}',
    summary:'Offline: independently recover a proposed set’s declared substitutions; verify scope, candidate alignment, shared inventory, complete set clearance and exact supplied-box metrics. No game or material identity claim.',
    example:demo+'const p=scenicReplace.plan(s,b); return scenicReplace.check(s,b,p.spec)'},
];
const evidence={source:'supplied',executed:false,visualConfirmed:null,worldClearance:null};
const rad=Math.PI/180,EPS=1e-8;
const norm=d=>(d%360+360)%360;
const near=(a,b)=>Math.abs(a-b)<=EPS;
const finite=(v,min,max)=>Number.isFinite(v)&&v>=min&&v<=max;
const own=(o,k)=>Object.hasOwn(o,k);
const dict=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const nameOK=k=>typeof k==='string'&&/^[A-Za-z][\w-]{0,31}$/.test(k)&&!(k in Object.prototype)&&k!=='then';
const add=(a,b)=>[a[0]+b[0],a[1]+b[1]];
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1]];
const spin=([x,y],a)=>[x*Math.cos(a*rad)-y*Math.sin(a*rad),x*Math.sin(a*rad)+y*Math.cos(a*rad)];
const area=p=>Math.abs(p.reduce((a,x,i)=>{
  const y=p[(i+1)%p.length]; return a+x[0]*y[1]-x[1]*y[0];
},0))/2;
const rect=({min,max})=>[[min[0],min[1]],[max[0],min[1]],[max[0],max[1]],[min[0],max[1]]];
const volume=({min,max})=>max.reduce((p,x,i)=>p*(x-min[i]),1);
const centre=(a,b,where)=>where==='min'?a:where==='max'?b:(a+b)/2;

function same(a,b){
  if(typeof a==='number'&&typeof b==='number')return near(a,b);
  if(a===b)return true;
  if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
  const keys=Object.keys(a);
  return keys.length===Object.keys(b).length&&keys.every(k=>own(b,k)&&same(a[k],b[k]));
}
function bounds(box,yaw){
  const poly=rect(box).map(p=>spin(p,yaw));
  return {min:[Math.min(...poly.map(p=>p[0])),Math.min(...poly.map(p=>p[1])),box.min[2]],
    max:[Math.max(...poly.map(p=>p[0])),Math.max(...poly.map(p=>p[1])),box.max[2]]};
}
function clipped(poly,axis,t,sign){
  const out=[];
  if(!poly.length)return out;
  let a=poly.at(-1),d=(a[axis]-t)*sign;
  for(const b of poly){
    const e=(b[axis]-t)*sign;
    if((d>=0)!==(e>=0)){
      const f=d/(d-e);
      out.push(a.map((x,i)=>x+f*(b[i]-x)));
    }
    if(e>=0)out.push(b);
    a=b;d=e;
  }
  return out;
}
function metric(a,b){
  const d=spin(sub(b.pos,a.pos),-a.headingDeg),z=b.pos[2]-a.pos[2];
  const yaw=b.headingDeg-a.headingDeg;
  let p=rect(b.box).map(v=>add(d,spin(v,yaw)));
  const mov=bounds(b.box,yaw),shift=[...d,z];
  const outward=[],inward=[];
  for(let i=0;i<3;i++){
    const low=mov.min[i]+shift[i],high=mov.max[i]+shift[i];
    outward.push(Math.max(0,a.box.min[i]-low,high-a.box.max[i]));
    inward.push(Math.max(0,low-a.box.min[i],a.box.max[i]-high));
    if(i<2)p=clipped(clipped(p,i,a.box.min[i],1),i,a.box.max[i],-1);
  }
  const height=Math.max(0,Math.min(a.box.max[2],z+b.box.max[2])-Math.max(a.box.min[2],z+b.box.min[2]));
  const overlap=area(p)*height;
  const iou=Math.min(1,overlap/(volume(a.box)+volume(b.box)-overlap));
  const driftM=Math.max(...outward,...inward);
  return {iou,driftM,outwardM:outward,inwardM:inward,overlapM3:overlap};
}

export function install({GtaError}) {
  const setLayout=layoutInstall({GtaError}).globals.setLayout;
  const need=(valid,message)=>{if(!valid)throw new GtaError('scenicReplace: '+message);};
  function fields(o,opts,what){
    need(dict(o)&&Object.keys(o).every(k=>opts.includes(k)),what+' has unknown fields or is not an object');
  }
  function num(v,min,max,what){
    need(finite(v,min,max),what+' must be '+min+'..'+max);
    return v;
  }
  function vec(v,cap,what){
    need(Array.isArray(v)&&v.length===3,what+' needs three coordinates');
    return [...v].map(x=>num(x,-cap,cap,what));
  }
  function named(o,min,max,what){
    need(dict(o),what+' needs a named map');
    const pairs=Object.entries(o),keys=pairs.map(([k])=>k.toLowerCase());
    need(pairs.length>=min&&pairs.length<=max&&new Set(keys).size===keys.length,
      what+' needs '+min+'–'+max+' distinct names (case-insensitive)');
    need(pairs.every(([k])=>nameOK(k)),'invalid '+what+' name');
    return pairs;
  }
  function canonical(layout,run){
    const [anchor]=Object.keys(run.anchors),{pos,yawDeg}=run.anchors[anchor];
    const worldKeepOut=Object.fromEntries(Object.entries(layout.keepOut??{}).filter(([,q])=>q.anchor===undefined));
    return setLayout.rebase(layout,{anchor,at:pos,yawDeg,worldKeepOut}).spec;
  }
  function parse(layout,brief){
    fields(brief,['stock','roles','minIoU','maxFaceDriftM','followerTolM','maxChecks'],'brief');
    const {stock,roles,minIoU=.7,maxFaceDriftM=.3,followerTolM=.001,maxChecks=1024}=brief;
    num(minIoU,.01,1,'minIoU');num(maxFaceDriftM,0,10,'maxFaceDriftM');num(followerTolM,0,.25,'followerTolM');
    need(Number.isInteger(maxChecks)&&maxChecks>=1&&maxChecks<=2048,'maxChecks must be an integer 1–2048');
    const base=setLayout.plan(layout),orig=canonical(layout,base);
    const oldNames=new Set(Object.keys(orig.assets).map(k=>k.toLowerCase()));
    const alternates=Object.fromEntries(named(stock,1,16,'stock').map(([name,s])=>{
      need(!oldNames.has(name.toLowerCase()),'choose fresh stock names: '+name);
      fields(s,['source','model','label','box','limit'],name);
      need(['model','estimate'].includes(s.source),name+' source must be model or estimate');
      need(typeof s.model==='string'&&(/^0x[\da-f]{6,16}$/i.test(s.model)?BigInt(s.model)!==0n:
        !/^0x/i.test(s.model)&&/^[\w-]{1,128}$/.test(s.model)),name+' needs a model');
      need(s.label===undefined||typeof s.label==='string'&&s.label.trim()===s.label&&s.label.length>0&&s.label.length<=80,
        name+' has invalid label');
      fields(s.box,['min','max'],name+' box');
      const min=vec(s.box.min,500,name+' box min'),max=vec(s.box.max,500,name+' box max');
      need(min.every((v,i)=>max[i]-v>=.001),'degenerate '+name+' box');
      const limit=s.limit===undefined?32:s.limit;
      need(Number.isInteger(limit)&&limit>=1&&limit<=32,'limit must be a whole number 1–32');
      return [name,{limit,asset:{source:s.source,model:s.model,...(s.label===undefined?{}:{label:s.label}),box:{min,max}}}];
    }));
    const pairs=named(roles,1,4,'roles').map(([name,o])=>{
      need(own(orig.props,name),'unknown role '+name);
      fields(o,['choices','align','minIoU','maxFaceDriftM'],name);
      const align=o.align===undefined?['center','center','min']:o.align;
      need(Array.isArray(align)&&align.length===3&&[...align].every(v=>['min','center','max'].includes(v)),
        name+' align requires three min/center/max keys');
      need(Array.isArray(o.choices)&&o.choices.length>=1&&o.choices.length<=12,name+' needs 1–12 choices');
      const choices=[...o.choices].map(c=>{
        fields(c,['asset','scale','yawDeg'],name+' choice');
        need(typeof c.asset==='string'&&own(alternates,c.asset),'unknown alternate stock for '+name);
        const scale=num(c.scale===undefined?1:c.scale,.01,1.99,'scale');
        const yaw=norm(num(c.yawDeg===undefined?0:c.yawDeg,-360,360,'relative yawDeg'));
        return {asset:c.asset,scale,yaw};
      });
      need(new Set(choices.map(c=>[c.asset,c.scale,c.yaw].join(','))).size===choices.length,'repeated choice for '+name);
      return [name,{choices,align:[...align],minIoU:num(o.minIoU===undefined?minIoU:o.minIoU,.01,1,'role minIoU'),
        maxFaceDriftM:num(o.maxFaceDriftM===undefined?maxFaceDriftM:o.maxFaceDriftM,0,10,'role maxFaceDriftM')}];
    });
    return {base,orig,alternates,pairs,byName:Object.fromEntries(pairs),maxChecks,followerTolM};
  }

  function choiceProp(q,name,c){
    const p=q.orig.props[name],a=q.base.marks[name],f=q.base.anchors[p.anchor],old=a.box;
    const asset=q.alternates[c.asset].asset,box={min:asset.box.min.map(v=>v*c.scale),max:asset.box.max.map(v=>v*c.scale)};
    const {align}=q.byName[name],b=bounds(box,c.yaw);
    const d=align.map((v,i)=>centre(old.min[i],old.max[i],v)-centre(b.min[i],b.max[i],v));
    const xy=add(a.pos,spin(d,a.headingDeg)), at=spin(sub(xy,f.pos),-f.yawDeg);
    const pz=a.pos[2]+d[2], offset=[...at,p.on!==undefined?0:pz-f.pos[2]];
    if(![...offset,...xy,pz].every(n=>Math.abs(n)<=100000))return null;
    return {...p,asset:c.asset,scale:c.scale,yawDeg:norm(p.yawDeg+c.yaw),offset};
  }

  function make(q,selected){
    const assets={...q.orig.assets},props={...q.orig.props};
    for(const [name,c] of Object.entries(selected)){
      const prop=choiceProp(q,name,c);
      if(!prop)return null;
      const a=q.alternates[c.asset].asset;
      assets[c.asset]={...a,box:{min:[...a.box.min],max:[...a.box.max]}};
      props[name]=prop;
    }
    if(Object.keys(assets).length>32)return null;
    return {...q.orig,assets,props};
  }

  function audit(q,proposed,exact){
    const current=canonical(proposed,exact),issues=[],selected={},inventory={};
    const reject=(kind,extra)=>issues.push({kind,...extra});
    for(const [name,r] of q.pairs){
      const p=current.props[name];
      const c=p&&r.choices.find(v=>{
        const prop=choiceProp(q,name,v);
        return prop&&same(p,prop);
      });
      if(!c)reject('choiceOrAlignment',{role:name});
      else {
        selected[name]=c;
        inventory[c.asset]=(inventory[c.asset]??0)+1;
      }
    }
    for(const [name,count] of Object.entries(inventory))
      if(count>q.alternates[name].limit)reject('inventory',{stock:name,count,limit:q.alternates[name].limit});
    const expectation=make(q,selected);
    if(!expectation||!same(current,expectation))reject('scope',{});
    if(!exact.ok)reject('layout',{count:exact.conflictCount,first:exact.conflicts[0]});
    const roles=[],followers=[];
    let cost=0;
    for(const [name,r] of q.pairs){
      const next=exact.marks[name],chosen=selected[name];
      if(!next||!chosen)continue;
      const m=metric(q.base.marks[name],next);
      roles.push({name,selected:chosen,...m});
      cost+=1-m.iou+.1*m.driftM;
      if(m.iou<r.minIoU-EPS||m.driftM>r.maxFaceDriftM+EPS)
        reject('metric',{role:name,iou:m.iou,driftM:m.driftM,requiredIoU:r.minIoU,maxFaceDriftM:r.maxFaceDriftM});
    }
    for(const [name,a] of Object.entries(q.base.marks))if(!own(q.byName,name)){
      const b=exact.marks[name];
      if(!b)continue; // complete scope comparison already caught deletion.
      const shiftM=Math.hypot(...a.pos.map((v,i)=>v-b.pos[i]));
      if(shiftM>EPS)followers.push({name,shiftM});
      if(shiftM>q.followerTolM+EPS)reject('follower',{role:name,shiftM,limit:q.followerTolM});
    }
    return {...evidence,ok:!issues.length,state:issues.length?'blocked':'checked',issues,roles,followers,inventory,cost};
  }

  function plan(q){
    const stats={checked:0,rejectedInventory:0,rejectedLayouts:0,rejectedScopeOrFit:0,complete:true};
    const fail=(state,first)=>({...evidence,ok:false,state,spec:null,roles:[],followers:[],first,stats});
    let best=null,first=null;
    const visited={},selected={};
    function search(i){
      if(i===q.pairs.length){
        if(stats.checked===q.maxChecks){stats.complete=false;return;}
        stats.checked++;
        const spec=make(q,selected);
        if(!spec){stats.rejectedScopeOrFit++;first??={kind:'layoutBoundsOrAssetLimit'};return;}
        const exact=setLayout.plan(spec);
        if(!exact.ok){
          stats.rejectedLayouts++;first??={kind:'layout',first:exact.conflicts[0]};return;
        }
        const check=audit(q,spec,exact);
        if(!check.ok){stats.rejectedScopeOrFit++;first??=check.issues[0];return;}
        if(!best||check.cost<best.check.cost-EPS)best={spec,check};
        return;
      }
      const [name,r]=q.pairs[i];
      for(const c of r.choices){
        const left=visited[c.asset]??0;
        if(left===q.alternates[c.asset].limit){
          stats.rejectedInventory++;first??={kind:'inventory',stock:c.asset};continue;
        }
        visited[c.asset]=left+1;selected[name]=c;
        search(i+1);
        delete selected[name];visited[c.asset]=left;
        if(!stats.complete)return;
      }
    }
    search(0);
    if(!best)return fail(stats.complete?'blocked':'inconclusive',first??{kind:'budget'});
    return {...evidence,ok:true,state:stats.complete?'planned':'candidate',spec:best.spec,
      roles:best.check.roles,followers:best.check.followers,inventory:best.check.inventory,cost:best.check.cost,stats};
  }
  return {globals:{scenicReplace:{plan:(layout,brief)=>plan(parse(layout,brief)),
    check:(original,brief,proposed)=>audit(parse(original,brief),proposed,setLayout.plan(proposed))}}};
}
