// Make a portable module from explicit authored scenery, not a game snapshot.
// Mount copies into another static set without building or binding anything.
import { createHash } from 'node:crypto';
import { install as layoutInstall } from './set_layout.mjs';

const tags=['reusable set','scenic motif','module','support closure','mount','prefab','offline'];
const demo='const s={anchors:{deck:{pos:[10,20,3],yawDeg:90}},assets:{rack:{model:"rack",source:"model",box:{min:[-.4,-.3,0],max:[.4,.3,1]}}},props:{left:{asset:"rack",anchor:"deck",offset:[-1,0,0]},right:{asset:"rack",anchor:"deck",offset:[1,0,0]}}}; ';
export const api=[
  {name:'setModule.capture',sig:'setModule.capture(layout,{anchor,roles,scope="exact",keepOut=[],freezeFixed=false,name?})',tags,
    returns:'{state:"captured"|"blocked",module,scope,omitted,visualConfirmed:null,worldClearance:null}',
    summary:'Offline: extract selected supplied scenery at a portable local frame. Exact scope blocks missing support ancestors; stack scope explicitly captures every part of each touched support stack. Freeze a selected world-fixed reserve only by consent. No observed geometry.',
    example:demo+'return setModule.capture(s,{anchor:"deck",roles:["left"]})'},
  {name:'setModule.mount',sig:'setModule.mount(module,destination,{mounts})',tags,
    returns:'{state:"mounted"|"blocked",spec,copies,stock,conflicts,visualConfirmed:null,worldClearance:null}',
    summary:'Offline: mount up to four namespaced copies of a captured motif at supplied destination anchors. Reuse matching stock, preserve all original marks, transform local reserve masks, and check full cross-copy geometry. No live build, undo, or permissions.',
    example:demo+'const p=setModule.capture(s,{anchor:"deck",roles:["left"]}); return setModule.mount(p.module,s,{mounts:[{id:"far",anchor:"deck",offset:[4,0,0]}]})'},
];

const evidence={source:'supplied',executed:false,visualConfirmed:null,worldClearance:null};
const rad=Math.PI/180,TOL=1e-7;
const own=(o,k)=>Object.hasOwn(o,k);
const finite=(v,min,max)=>Number.isFinite(v)&&v>=min&&v<=max;
const dict=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const nameOK=k=>typeof k==='string'&&/^[A-Za-z][\w-]{0,31}$/.test(k)&&!(k in Object.prototype)&&k!=='then';
const norm=d=>(d%360+360)%360;
const near=(a,b)=>Math.abs(a-b)<=TOL;
const equalPlaces=(a,b)=>a.length===b.length&&a.every((v,i)=>near(v,b[i]));
const equalYaw=(a,b)=>near(norm(a-b+180)-180,0);
const spin=([x,y],a)=>[x*Math.cos(a*rad)-y*Math.sin(a*rad),x*Math.sin(a*rad)+y*Math.cos(a*rad)];
const add=(a,b)=>[a[0]+b[0],a[1]+b[1]];
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1]];
function stable(v){
  if(Array.isArray(v))return v.map(stable);
  if(!dict(v))return v;
  return Object.fromEntries(Object.keys(v).sort().map(k=>[k,stable(v[k])]));
}
const canonicalJSON=x=>JSON.stringify(stable(x));
const signature=x=>createHash('sha256').update(canonicalJSON(x)).digest('hex');
const nameClash=(o,k)=>Object.keys(o).some(n=>n.toLowerCase()===k.toLowerCase());
function local(pos,frame){
  return [...spin(sub(pos,frame.pos),-frame.yawDeg),pos[2]-frame.pos[2]];
}
function world(o,frame){
  return [...add(frame.pos,spin(o,frame.yawDeg)),frame.pos[2]+o[2]];
}
function maskPose(p,anchors){
  const a=p.anchor===undefined?null:anchors[p.anchor];
  return {pos:a?world(p.offset,a):p.pos,yawDeg:norm((a?.yawDeg??0)+p.yawDeg)};
}

export function install({GtaError}) {
  const setLayout=layoutInstall({GtaError}).globals.setLayout;
  const need=(valid,message)=>{if(!valid)throw new GtaError('setModule: '+message);};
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
  function listed(a,min,max,table,what){
    need(Array.isArray(a)&&a.length>=min&&a.length<=max&&new Set(a).size===a.length&&
      [...a].every(n=>nameOK(n)&&own(table,n)),what+' needs '+min+'–'+max+' distinct existing names');
    return [...a];
  }
  function canonical(layout,plan){
    const [anchor]=Object.keys(plan.anchors),{pos,yawDeg}=plan.anchors[anchor];
    const worldKeepOut=Object.fromEntries(Object.entries(layout.keepOut??{}).filter(([,k])=>k.anchor===undefined));
    return setLayout.rebase(layout,{anchor,at:pos,yawDeg,worldKeepOut}).spec;
  }
  const fail=(reason,extra={})=>({...evidence,state:'blocked',reason,module:null,spec:null,...extra});

  function capture(layout,o){
    fields(o,['anchor','roles','scope','keepOut','freezeFixed','name'],'capture options');
    const {anchor,roles,scope='exact',keepOut=[],freezeFixed=false,name='Scenic motif'}=o;
    need(['exact','stack'].includes(scope),'scope must be exact or stack');
    need(typeof freezeFixed==='boolean','freezeFixed must be boolean');
    need(typeof name==='string'&&name.length>0&&name.length<=64&&name.trim()===name&&
      !/[\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u.test(name),'invalid motif name');
    const source=setLayout.plan(layout);
    need(typeof anchor==='string'&&own(source.anchors,anchor),'choose a source anchor');
    const draft=canonical(layout,source),selected=listed(roles,1,32,draft.props,'roles'),
      masks=listed(keepOut,0,24,draft.keepOut,'keepOut');
    const inputScope={mode:scope,requested:selected}, chosen=new Set(selected);
    if(!source.ok)return fail('sourceLayout',{scope:inputScope,conflicts:source.conflicts,conflictCount:source.conflictCount});
    function root(k){
      let r=k;while(draft.props[r].on!==undefined)r=draft.props[r].on;return r;
    }
    if(scope==='stack'){
      const roots=new Set(selected.map(root));
      for(const k of Object.keys(draft.props))if(roots.has(root(k)))chosen.add(k);
    }
    const missing=[];
    for(const n of chosen){
      let current=n;
      while(draft.props[current].on!==undefined){
        current=draft.props[current].on;
        if(!chosen.has(current))missing.push({role:n,support:current});
      }
    }
    if(missing.length)return fail('missingSupports',{scope:inputScope,missing});
    const fixed=masks.filter(n=>draft.keepOut[n].anchor===undefined);
    if(fixed.length&&!freezeFixed)return fail('fixedMaskNeedsConsent',{scope:inputScope,keepOut:fixed});
    const f=source.anchors[anchor],props={},assets={},keep={};
    for(const n of chosen){
      const p=draft.props[n],m=source.marks[n],offset=local(m.pos,f);
      if(!offset.every(v=>Math.abs(v)<=100000))return fail('portableBounds',{role:n});
      if(p.on!==undefined)offset[2]=0;
      props[n]={...p,anchor:'module',offset,yawDeg:norm(m.headingDeg-f.yawDeg)};
      assets[p.asset]=draft.assets[p.asset];
    }
    for(const n of masks){
      const p=draft.keepOut[n],resolved=maskPose(p,source.anchors);
      const offset=local(resolved.pos,f);
      if(!offset.every(v=>Math.abs(v)<=100000))return fail('portableBounds',{keepOut:n});
      keep[n]={anchor:'module',offset,yawDeg:norm(resolved.yawDeg-f.yawDeg),box:p.box};
    }
    const portable={anchors:{module:{pos:[0,0,0],yawDeg:0}},assets,props,keepOut:keep,clearanceM:draft.clearanceM};
    const check=setLayout.plan(portable);
    if(!check.ok)return fail('extractionGeometry',{conflicts:check.conflicts,conflictCount:check.conflictCount});
    for(const n of chosen){
      const expected=source.marks[n],m=check.marks[n];
      if(!equalPlaces(world(m.pos,f),expected.pos)||!equalYaw(m.headingDeg+f.yawDeg,expected.headingDeg))
        return fail('extractionPose',{role:n});
    }
    const body={format:'auteur.scenic-module/1',name,spec:portable};
    return {...evidence,state:'captured',module:{...body,identity:signature(body)},
      scope:{...inputScope,captured:[...chosen],added:[...chosen].filter(n=>!selected.includes(n))},
      omitted:{roles:Object.keys(draft.props).filter(n=>!chosen.has(n)),
        keepOut:Object.keys(draft.keepOut).filter(n=>!masks.includes(n))},frozenFixed:fixed};
  }

  function mount(module,destination,o){
    fields(module,['format','name','spec','identity'],'captured module');
    need(module.format==='auteur.scenic-module/1'&&typeof module.name==='string'&&module.name.length>0&&
      module.name.length<=64&&typeof module.identity==='string'&&/^[a-f0-9]{64}$/.test(module.identity),
      'invalid module format or identity');
    fields(o,['mounts'],'mount options');
    const {mounts}=o;
    need(Array.isArray(mounts)&&mounts.length>=1&&mounts.length<=4,'mounts needs 1–4 entries');
    const src=setLayout.plan(module.spec), moduleSet=canonical(module.spec,src);
    const root=moduleSet.anchors.module;
    need(Object.keys(moduleSet.anchors).length===1&&root&&root.pos.every(v=>v===0)&&root.yawDeg===0&&
      Object.values(moduleSet.keepOut).every(p=>p.anchor==='module'),'module must have one zero frame and local masks');
    need(signature({format:module.format,name:module.name,spec:moduleSet})===module.identity,
      'module identity differs; recapture the edited motif explicitly');
    if(!src.ok)return fail('moduleGeometry',{conflicts:src.conflicts,conflictCount:src.conflictCount});
    const dst=setLayout.plan(destination);
    if(!dst.ok)return fail('destinationLayout',{conflicts:dst.conflicts,conflictCount:dst.conflictCount});
    const to=canonical(destination,dst),props={...to.props},assets={...to.assets},keepOut={...to.keepOut};
    const seen=new Set(), expansion=[...mounts].map(m=>{
      fields(m,['id','anchor','offset','yawDeg'],'mount');
      need(nameOK(m.id)&&m.id.length<=12&&!seen.has(m.id.toLowerCase())&&
        typeof m.anchor==='string'&&own(dst.anchors,m.anchor),'mount needs a distinct short ID and destination anchor');
      seen.add(m.id.toLowerCase());
      return {...m,offset:vec(m.offset===undefined?[0,0,0]:m.offset,500,'mount offset'),
        yawDeg:norm(num(m.yawDeg===undefined?0:m.yawDeg,-360,360,'mount yawDeg'))};
    });
    if(Object.keys(props).length+Object.keys(moduleSet.props).length*expansion.length>32||
      Object.keys(keepOut).length+Object.keys(moduleSet.keepOut).length*expansion.length>24)
      return fail('destinationCapacity',{limits:{props:32,keepOut:24}});
    const stock={},category=new Map(Object.keys(assets).sort().map(n=>[canonicalJSON(assets[n]),n]).reverse());
    let seq=0;
    for(const [k,a] of Object.entries(moduleSet.assets).sort(([a],[b])=>a<b?-1:a>b?1:0)){
      const value=canonicalJSON(a);
      let alias=category.get(value);
      if(!alias){
        alias=k;
        if(nameClash(assets,alias)){
          do {alias='moduleStock'+(++seq);}while(nameClash(assets,alias));
        }
        assets[alias]=a;category.set(value,alias);
      }
      stock[k]=alias;
    }
    if(Object.keys(assets).length>32)return fail('destinationCapacity',{limits:{assets:32}});
    const copies=[];
    for(const m of expansion){
      const parent=dst.anchors[m.anchor],pFrame={pos:world(m.offset,parent),yawDeg:norm(parent.yawDeg+m.yawDeg)};
      const roles={},masks={};
      for(const n of Object.keys(moduleSet.props)){
        const key=m.id+'-'+n;
        if(!nameOK(key)||nameClash(props,key))return fail('roleName',{mount:m.id,role:n});
        roles[n]=key;
      }
      for(const [n,p] of Object.entries(moduleSet.props)){
        const mark=src.marks[n],offset=local(world(mark.pos,pFrame),parent);
        if(!offset.every(v=>Math.abs(v)<=100000))return fail('destinationBounds',{mount:m.id,role:n});
        if(p.on!==undefined)offset[2]=0;
        props[roles[n]]={...p,asset:stock[p.asset],anchor:m.anchor,offset,yawDeg:norm(mark.headingDeg+m.yawDeg),
          ...(p.on===undefined?{}:{on:roles[p.on]})};
      }
      for(const [n,k] of Object.entries(moduleSet.keepOut)){
        const key=m.id+'-'+n;
        if(!nameOK(key)||nameClash(keepOut,key))return fail('maskName',{mount:m.id,keepOut:n});
        const offset=local(world(k.offset,pFrame),parent);
        if(!offset.every(v=>Math.abs(v)<=100000))return fail('destinationBounds',{mount:m.id,keepOut:n});
        masks[n]=key;
        keepOut[key]={...k,anchor:m.anchor,offset,yawDeg:norm(k.yawDeg+m.yawDeg)};
      }
      copies.push({id:m.id,frame:pFrame,roles,masks});
    }
    const clearanceM=Math.max(to.clearanceM,moduleSet.clearanceM);
    const output={...to,clearanceM,assets,props,keepOut};
    let checked;
    try{checked=setLayout.plan(output);}
    catch(e){return fail('invalidCombinedLayout',{detail:String(e?.message??e).slice(0,240)});}
    if(!checked.ok)return fail('mountedGeometry',{clearanceM,copies,stock,conflicts:checked.conflicts,conflictCount:checked.conflictCount});
    for(const [n,p] of Object.entries(dst.marks)){
      const m=checked.marks[n];
      if(!equalPlaces(m.pos,p.pos)||!equalYaw(m.headingDeg,p.headingDeg))
        return fail('destinationPose',{role:n});
    }
    for(const c of copies){
      for(const [name,id] of Object.entries(c.roles)){
        const want=src.marks[name],have=checked.marks[id];
        if(!equalPlaces(world(want.pos,c.frame),have.pos)||!equalYaw(want.headingDeg+c.frame.yawDeg,have.headingDeg))
          return fail('mountedPose',{mount:c.id,role:name});
      }
      for(const [name,id] of Object.entries(c.masks)){
        const want=moduleSet.keepOut[name],have=maskPose(keepOut[id],checked.anchors);
        if(!equalPlaces(world(want.offset,c.frame),have.pos)||!equalYaw(want.yawDeg+c.frame.yawDeg,have.yawDeg))
          return fail('mountedMask',{mount:c.id,keepOut:name});
      }
    }
    return {...evidence,state:'mounted',spec:output,moduleIdentity:module.identity,clearanceM,copies,stock,
      original:{props:Object.keys(dst.marks).length,baseAnchors:Object.keys(dst.anchors).length},
      conflicts:[],conflictCount:0};
  }

  return {globals:{setModule:{capture,mount}}};
}
