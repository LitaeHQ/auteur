// Plan a static set from supplied object boxes. Never resolve a model in the game,
// attach a prop, or turn a geometric layer into visual or physical evidence.
import { hex, modelKey } from '../../natives.mjs';

const tags = ['set layout','stage','props','anchor','scenery','footprint','prefab','keep out','static'];
const example = 'const spec={anchors:{floor:{pos:[10,20,1],yawDeg:90},table:{from:"floor",offset:[0,2,0]}},assets:{plinth:{model:"stand_model",source:"model",box:{min:[-.5,-.5,0],max:[.5,.5,1]}},display:{label:"mock light",source:"placeholder",box:{min:[-.1,-.1,0],max:[.1,.1,.4]}}},props:{base:{asset:"plinth",anchor:"table",offset:[0,0,0]},light:{asset:"display",anchor:"table",offset:[0,0,0],on:"base"}}}; ';
export const api = [{
  name: 'setLayout.plan', sig: 'setLayout.plan({anchors, assets, props, keepOut={}, clearanceM=0})', tags,
  returns: '{ok,state:"planned"|"blocked",anchors,marks,conflictCount,conflicts,visualConfirmed:null,worldClearance:null}',
  summary: 'Offline static prop layout. World anchors {pos,yawDeg?} or chained {from,offset,yawDeg?}. Assets {model?,label?,source:"model"|"estimate"|"placeholder",box:{min,max}} use UNSCALED local model metres around the pivot. Props {asset,anchor,offset,yawDeg?,scale?,on?,insetM?}; on puts the lower face on another prop and checks containment, not physical support. Keep-out boxes are anchored {anchor,offset,yawDeg?,box} or world {pos,yawDeg?,box}. Check upright rotated solid boxes and 3D clearances. No native calls or visual proof. See docs/set-layout.md.',
  example: example+'return setLayout.plan(spec)',
}, {
  name: 'setLayout.rebase', sig: 'setLayout.rebase(spec,{anchor,at,yawDeg,worldKeepOut?})', tags,
  returns: '{spec,plan,transform:{from,to,turnDeg}}',
  summary: 'Offline. Move the entire rigid set onto a new world pose for one named anchor. Recompute the layout instead of copying a position delta; relative anchors, props and local keep-outs move together. Replace any world-fixed keep-outs explicitly with worldKeepOut, even if the new list is empty. Returns a portable plain spec plus a new geometry verdict.',
  example: example+'return setLayout.rebase(spec,{anchor:"table",at:[100,60,2],yawDeg:0})',
}, {
  name: 'setLayout.export', sig: 'setLayout.export(spec,{anchor,name?,omitPlaceholders=false,allowEstimates=false}={})', tags,
  returns: '{ok,state:"ready"|"blocked",spec:prefab build input or null,omitted,reasons,visualConfirmed:null}',
  summary: 'Offline. Revalidate the original layout and make a plain input for prefab.build on one invisible anchor. Flattens all object pivots, headings and scales, preserving their world pose. Placeholder shapes are omitted only with consent; no real part may rest on an omitted placeholder. Estimated boxes require allowEstimates:true. Ready means the request is representable, not that any model, attachment, collision or visibility is verified.',
  example: example+'return setLayout.export(spec,{anchor:"floor",omitPlaceholders:true})',
}];

const eps = 1e-8, maxCoord = 100000;
const rad = Math.PI/180;
const obj = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const within = (n,lo,hi) => Number.isFinite(n) && n>=lo && n<=hi;
const uniform = (xs,cap) => Array.isArray(xs) && xs.length===3 && [...xs].every(n=>within(n,-cap,cap));
const norm = d => (d%360+360)%360;
const signed = d => (norm(d+180)-180);
const add = (a,b) => a.map((n,k)=>n+b[k]);
const sub = (a,b) => a.map((n,k)=>n-b[k]);
function rotate([x,y,z],yaw) {
  const c=Math.cos(yaw*rad),s=Math.sin(yaw*rad);
  return [x*c-y*s,x*s+y*c,z];
}
const dot = (a,b) => a[0]*b[0]+a[1]*b[1];

function solid(pos,yawDeg,box,scale) {
  const min=box.min.map(n=>n*scale), max=box.max.map(n=>n*scale);
  const corners=[[min[0],min[1],0],[max[0],min[1],0],[max[0],max[1],0],[min[0],max[1],0]]
    .map(p=>add(pos,rotate(p,yawDeg)).slice(0,2));
  return {pos,yawDeg,min,max,corners,z:[pos[2]+min[2],pos[2]+max[2]]};
}
function gap1(a,b) { return Math.max(a[0]-b[1],b[0]-a[1]); }
function span(corners,axis,origin) {
  const s=corners.map(v=>dot(sub(v,origin),axis));
  return [Math.min(...s),Math.max(...s)];
}
function pointEdge(p,a,b) {
  const d=sub(b,a), s=sub(p,a);
  const f=Math.max(0,Math.min(1,dot(d,s)/dot(d,d)));
  return Math.hypot(s[0]-d[0]*f,s[1]-d[1]*f);
}
function distanceXY(a,b) {
  const axes=[a,b].flatMap(q=>[rotate([1,0,0],q.yawDeg),rotate([0,1,0],q.yawDeg)]);
  const origin=a.corners[0];
  const sat=Math.max(...axes.map(axis=>gap1(span(a.corners,axis,origin),span(b.corners,axis,origin))));
  if (sat<=0) return sat;
  let gap=Infinity;
  for (const [p,q] of [[a,b],[b,a]]) for (const v of p.corners) for (let i=0;i<4;i++)
    gap=Math.min(gap, pointEdge(v,q.corners[i],q.corners[(i+1)%4]));
  return gap;
}
function clearance(a,b) {
  const xy=distanceXY(a,b), z=gap1(a.z,b.z);
  return xy>0 || z>0 ? Math.hypot(Math.max(0,xy),Math.max(0,z)) : Math.max(xy,z);
}
function inset(child, base) {
  return Math.min(...child.corners.map(([x,y])=>{
    const [u,v]=rotate(sub([x,y,base.pos[2]],base.pos),-base.yawDeg);
    return Math.min(u-base.min[0],base.max[0]-u,v-base.min[1],base.max[1]-v);
  }));
}

export function install({GtaError}) {
  const need=(v,why)=>{ if (!v) throw new GtaError('setLayout: '+why); };
  function fields(x, keys, label) {
    need(obj(x), label+' needs an object');
    for (const k of Object.keys(x)) need(keys.includes(k),'unknown '+label+' field '+k);
  }
  function map(x, min,max,label,f) {
    need(obj(x),label+' needs a named map');
    const names=Object.keys(x), normalized=new Set(names.map(s=>s.toLowerCase()));
    need(names.length>=min && names.length<=max && names.length===normalized.size,
      label+' needs '+min+'–'+max+' distinct names (case-insensitive)');
    return Object.fromEntries(names.map(k=>{
      need(/^[A-Za-z][\w-]{0,31}$/.test(k) && !(k in Object.prototype) && k!=='then',
        'invalid '+label+' name '+k);
      return [k,f(x[k],k)];
    }));
  }
  function vec(v,label,cap=maxCoord) {
    need(uniform(v,cap),label+' needs finite [x,y,z] metres within ±'+cap);
    return [...v];
  }
  function number(n,min,max,label) {
    need(within(n,min,max),label+' must be '+min+'..'+max);
    return n;
  }
  const yaw=(value=0)=>norm(number(value,-maxCoord,maxCoord,'yawDeg'));
  const modelText=s=>typeof s==='string' && (/^0x[\da-f]{6,16}$/i.test(s) ? BigInt(s)!==0n : !/^0x/i.test(s) && /^[\w-]{1,128}$/.test(s));
  const modelId=s=>hex(/^0x[\da-f]+$/i.test(s)?s:modelKey(s));
  function bounds(box,label,model) {
    need(obj(box), label+' needs box {min,max}');
    need(box.scale===undefined && box.scaleSource===undefined,label+' needs UNSCALED base dimensions (no scale estimate)');
    const min=vec(box.min,label+' min',500), max=vec(box.max,label+' max',500);
    need(min.every((v,k)=>max[k]-v>=.001),label+' needs nondegenerate box extents');
    if (model) {
      need(box.kind===undefined || box.kind==='object',label+' snapshot must be an object');
      if (box.model!==undefined)
        need(typeof box.model==='string' && (/^0x[\da-f]{1,16}$/i.test(box.model) || modelText(box.model)) &&
          modelId(box.model)===modelId(model),label+' box model differs from its asset');
    }
    return {min,max};
  }
  function normalize(input) {
    fields(input,['anchors','assets','props','keepOut','clearanceM'],'layout');
    const {anchors,assets,props,keepOut={},clearanceM=0}=input;
    return {
      anchors:map(anchors,1,8,'anchors',(a,k)=>{
        fields(a,['pos','from','offset','yawDeg'],k);
        const relative=a.from!==undefined;
        need(relative ? a.pos===undefined && typeof a.from==='string' : a.offset===undefined,
          k+' needs pos or from + offset');
        return {...(relative?{from:a.from,offset:vec(a.offset,k+' offset')}:{pos:vec(a.pos,k+' pos')}),yawDeg:yaw(a.yawDeg)};
      }),
      assets:map(assets,1,32,'assets',(a,k)=>{
        fields(a,['model','source','label','box'],k);
        const {model,source,label}=a;
        need(['model','estimate','placeholder'].includes(source),k+' needs source model, estimate or placeholder');
        need(source==='placeholder'?model===undefined:modelText(model),k+' needs an object model (only placeholders omit it)');
        need(label===undefined || typeof label==='string' && label.trim()===label && label.length>0 && label.length<=80,
          k+' invalid label');
        return {source,...(model?{model}:{}),...(label?{label}:{}),box:bounds(a.box,k,model)};
      }),
      props:map(props,1,32,'props',(p,k)=>{
        fields(p,['asset','anchor','offset','yawDeg','scale','on','insetM'],k);
        need(typeof p.asset==='string' && typeof p.anchor==='string',k+' needs asset and anchor names');
        const offset=vec(p.offset,k+' offset'), scale=number(p.scale===undefined?1:p.scale,.01,1.99,k+' scale');
        const on=p.on!==undefined;
        need(on ? typeof p.on==='string' && offset[2]===0 : p.insetM===undefined,
          k+' on needs a prop name and zero Z offset; insetM needs on');
        return {asset:p.asset,anchor:p.anchor,offset,yawDeg:yaw(p.yawDeg),scale,
          ...(on?{on:p.on,insetM:number(p.insetM===undefined?0:p.insetM,0,30,k+' insetM')}:{})};
      }),
      keepOut:map(keepOut,0,24,'keepOut',(q,k)=>{
        fields(q,['anchor','offset','pos','yawDeg','box'],k);
        const relative=q.anchor!==undefined;
        need(relative ? typeof q.anchor==='string' && q.pos===undefined : q.offset===undefined,
          k+' needs pos or anchor + offset');
        return {...(relative?{anchor:q.anchor,offset:vec(q.offset,k+' offset')}:{pos:vec(q.pos,k+' pos')}),
          yawDeg:yaw(q.yawDeg),box:bounds(q.box,k)};
      }),
      clearanceM:number(clearanceM,0,30,'clearanceM'),
    };
  }

  function compile(spec) {
    const anchors={}, stage=new Set();
    function anchor(name) {
      need(Object.hasOwn(spec.anchors,name),'unknown anchor '+name);
      if (Object.hasOwn(anchors,name)) return anchors[name];
      need(!stage.has(name),'anchor reference cycle at '+name);
      stage.add(name);
      const a=spec.anchors[name], b=a.from===undefined?null:anchor(a.from);
      const ff=b?{pos:add(b.pos,rotate(a.offset,b.yawDeg)),yawDeg:norm(b.yawDeg+a.yawDeg)}:{pos:a.pos,yawDeg:a.yawDeg};
      vec(ff.pos,name+' resolved pos');
      stage.delete(name);
      return (anchors[name]=ff);
    }
    for (const n of Object.keys(spec.anchors)) anchor(n);
    const all={}, waiting=new Set(), marks={}, conflicts=[];
    let minGapM=null;
    function prop(name) {
      need(Object.hasOwn(spec.props,name),'unknown support prop '+name);
      if (Object.hasOwn(all,name)) return all[name];
      need(!waiting.has(name),'support reference cycle at '+name);
      waiting.add(name);
      const q=spec.props[name], f=anchor(q.anchor), asset=spec.assets[q.asset];
      need(Object.hasOwn(spec.assets,q.asset),'unknown asset '+q.asset+' at '+name);
      const pos=add(f.pos,rotate(q.offset,f.yawDeg));
      const base=q.on===undefined?null:prop(q.on);
      if (base) pos[2]=base.z[1]-asset.box.min[2]*q.scale;
      vec(pos,name+' resolved pos');
      const s=solid(pos,norm(f.yawDeg+q.yawDeg),asset.box,q.scale);
      if (base) {
        const overhangM=inset(s,base);
        if (overhangM<q.insetM-eps)
          conflicts.push({kind:'support',prop:name,on:q.on,actualInsetM:overhangM,requiredInsetM:q.insetM});
      }
      marks[name]={
        anchor:q.anchor,asset:q.asset,source:asset.source,scale:q.scale,
        ...(asset.model?{model:asset.model}:{}),...(asset.label?{label:asset.label}:{}),
        ...(base?{on:q.on}:{}),pos,headingDeg:s.yawDeg,
        // Plain supplied boxes can go straight to dolly, coverage or sightlines.
        box:{min:s.min,max:s.max,frame:{pos,rot:[0,0,s.yawDeg]}},
      };
      waiting.delete(name);
      return (all[name]=s);
    }
    const names=Object.keys(spec.props);
    for (const name of names) prop(name);
    const obstacles=Object.entries(spec.keepOut).map(([name,q])=>{
      const a=q.anchor===undefined?null:anchor(q.anchor);
      const pos=a?add(a.pos,rotate(q.offset,a.yawDeg)):q.pos;
      vec(pos,name+' keep-out resolved pos');
      return [name,solid(pos,norm((a?.yawDeg??0)+q.yawDeg),q.box,1)];
    });
    function check(a,b,other) {
      const gapM=clearance(all[a],b);
      minGapM=minGapM===null?gapM:Math.min(gapM,minGapM);
      if (gapM<spec.clearanceM-eps)
        conflicts.push({kind:'clearance',prop:a,...other,gapM,shortM:spec.clearanceM-gapM});
    }
    for (const [i,a] of names.entries()) {
      for (const b of names.slice(i+1)) {
        // Only the directly supported pair is exempt and only its exact top
        // contact: recheck inset separately and never exempt other neighbours.
        if (spec.props[a].on!==b && spec.props[b].on!==a) check(a,all[b],{against:b});
      }
      for (const [name,obstacle] of obstacles) check(a,obstacle,{keepOut:name});
    }
    conflicts.sort((a,b)=>a.kind===b.kind ?
      (b.shortM??b.requiredInsetM-b.actualInsetM)-(a.shortM??a.requiredInsetM-a.actualInsetM) : a.kind==='support'?-1:1);
    const ok=conflicts.length===0;
    return {ok,state:ok?'planned':'blocked',source:'supplied',anchors,marks,clearanceM:spec.clearanceM,minGapM,
      conflictCount:conflicts.length,conflicts:conflicts.slice(0,12),conflictsTruncated:conflicts.length>12,
      estimateNames:names.filter(n=>marks[n].source==='estimate'),placeholders:names.filter(n=>marks[n].source==='placeholder'),
      visualConfirmed:null,worldClearance:null,executed:false};
  }

  const plan=spec=>compile(normalize(spec));
  function rebase(input,options) {
    fields(options,['anchor','at','yawDeg','worldKeepOut'],'rebase');
    const spec=normalize(input), old=compile(spec), {anchor,at,yawDeg,worldKeepOut}=options;
    need(Object.hasOwn(old.anchors,anchor),'choose a named anchor for rebase');
    const pos=vec(at,'destination pos'), heading=yaw(number(yawDeg,-maxCoord,maxCoord,'destination yawDeg'));
    const from=old.anchors[anchor], turnDeg=signed(heading-from.yawDeg);
    const haveFixed=Object.values(spec.keepOut).some(o=>o.anchor===undefined);
    need(!haveFixed || worldKeepOut!==undefined,'replace world keepOuts explicitly (an empty map means none supplied)');
    const carried=Object.entries(spec.keepOut).filter(([,o])=>o.anchor!==undefined);
    const newFixed=Object.entries(map(worldKeepOut===undefined?{}:worldKeepOut,0,24,'worldKeepOut',(o,k)=>{
      fields(o,['pos','yawDeg','box'],k);
      return {pos:vec(o.pos,k+' pos'),yawDeg:yaw(o.yawDeg),box:bounds(o.box,k)};
    }));
    need(new Set([...carried,...newFixed].map(([n])=>n.toLowerCase())).size===carried.length+newFixed.length,
      'worldKeepOut duplicates an anchored keep-out name');
    spec.keepOut=Object.fromEntries([...carried,...newFixed]);
    need(Object.keys(spec.keepOut).length<=24,'too many carried and replacement keep-outs');
    for (const a of Object.values(spec.anchors)) if (a.from===undefined) {
      a.pos=add(pos,rotate(sub(a.pos,from.pos),turnDeg));
      a.yawDeg=norm(a.yawDeg+turnDeg);
    }
    return {spec,plan:compile(spec),transform:{from,to:{pos,yawDeg:heading},turnDeg}};
  }

  function asPrefab(input,options={}) {
    fields(options,['anchor','name','omitPlaceholders','allowEstimates'],'export');
    const source=normalize(input), r=compile(source);
    const {anchor=Object.keys(source.anchors)[0],name,omitPlaceholders=false,allowEstimates=false}=options;
    need(Object.hasOwn(r.anchors,anchor),'choose a known export anchor');
    need(typeof omitPlaceholders==='boolean' && typeof allowEstimates==='boolean','export flags must be booleans');
    need(name===undefined || typeof name==='string' && /^[A-Za-z][\w-]{0,47}$/.test(name),'invalid assembly name');
    const reasons=[];
    if (!r.ok) reasons.push(r.conflictCount+' unresolved geometry conflict(s)');
    if (!omitPlaceholders && r.placeholders.length) reasons.push('placeholders lack models; explicitly omit or resolve them');
    if (!allowEstimates && r.estimateNames.length) reasons.push('estimated bounds; confirm them or explicitly allow estimates');
    const named=Object.entries(r.marks).filter(([,p])=>p.source!=='placeholder');
    if (!named.length) reasons.push('no modeled props');
    for (const [n,p] of named) if (p.on && r.marks[p.on].source==='placeholder')
      reasons.push(n+' rests on placeholder '+p.on);
    const failure={ok:false,state:'blocked',spec:null,omitted:[],estimateNames:r.estimateNames,reasons,visualConfirmed:null,worldClearance:null,executed:false};
    if (reasons.length) return failure;
    const frame=r.anchors[anchor], existing=new Set(named.map(([n])=>n.toLowerCase()));
    let rootName='set-anchor', suffix=0;
    while (existing.has(rootName)) rootName='set-anchor-'+(++suffix);
    const parts=named.map(([name,p])=>({
      name,kind:'object',model:p.model,offset:rotate(sub(p.pos,frame.pos),-frame.yawDeg),
      rot:[0,0,signed(p.headingDeg-frame.yawDeg)],...(p.scale===1?{}:{scale:p.scale}),
    }));
    return {...failure,ok:true,state:'ready',spec:{root:{anchor:true,name:rootName},parts,at:frame.pos,heading:frame.yawDeg,
      ...(name?{name}:{})},omitted:r.placeholders};
  }
  return {globals:{setLayout:{plan,rebase,export:asPrefab}}};
}
