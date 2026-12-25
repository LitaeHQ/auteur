// Plan a static set from supplied object boxes. Never resolve a model in the game,
// attach a prop, or turn a geometric layer into visual or physical evidence.
import { hex, modelKey } from '../../natives.mjs';

const tags = ['set layout','stage','props','anchor','scenery','footprint','prefab','keep out','static'];
const example = 'const spec={anchors:{floor:{pos:[10,20,1],yawDeg:90},table:{from:"floor",offset:[0,2,0]}},assets:{plinth:{model:"stand_model",source:"model",box:{min:[-.5,-.5,0],max:[.5,.5,1]}},display:{label:"mock light",source:"placeholder",box:{min:[-.1,-.1,0],max:[.1,.1,.4]}}},props:{base:{asset:"plinth",anchor:"table",offset:[0,0,0]},light:{asset:"display",anchor:"table",offset:[0,0,0],on:"base"}}}; ';
export const api = [{
  name: 'setLayout.plan', sig: 'setLayout.plan({anchors, assets, props, keepOut={}, clearanceM=0})', tags,
  returns: '{ok,state:"planned"|"blocked",anchors,marks,conflictCount,conflicts,visualConfirmed:null,worldClearance:null}',
  summary: 'Offline static prop layout. World anchors {pos,yawDeg?} or chained {from,offset,yawDeg?}. Assets {model?,label?,source:"model"|"estimate"|"placeholder",box:{min,max}} use UNSCALED local model metres around the pivot. Props {asset,anchor,offset,yawDeg?,scale?,on?,insetM?}; scale: 0.01 to 20 (2 to 5 are proven in the game, 10 and 20 were tried once). on puts the lower face on another prop and checks containment, not physical support. Keep-out boxes are anchored {anchor,offset,yawDeg?,box} or world {pos,yawDeg?,box}. Check upright rotated solid boxes and 3D clearances. No native calls or visual proof. See docs/set-layout.md.',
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
}, {
  name: 'setLayout.check', sig: 'setLayout.check(spec,{bindings,observation,tolM=0.05,tolDeg=2,tolScale=0.05,tolBoundsM=0.02,tolSupportM=0.025,start=0,limit=8})', tags:[...tags,'verify mark','identity','static readback'],
  returns: '{ok,state:"sampled"|"contradicted"|"inconclusive",source:"supplied",roles,firstMismatch,posedSolids,observedConflicts,next,visualConfirmed:null,worldClearance:null}',
  summary: 'Offline. Compare independently supplied, explicitly bound object poses against absolute authored prop marks. Bind {session,roles:{name:{handle,id}}}; supply {session,sample,rows:[{handle,id,kind,model,exists,pos,rotDeg,baseBox,scaleEvidence}]}. Missing/aliased bindings, inferred dimensions and requested scale cannot pass. With same-sample identity-matched collision-top reads, recompute support/inset and clearances over observed solids. Supplied geometry only, never evidence of pixels, runtime identity or motion. See docs/set-layout.md.',
  example: example+'return setLayout.check(spec,{bindings:{session:"fixture",roles:{}},observation:{session:"fixture",sample:"start",rows:[]}})',
}, {
  name: 'setLayout.rehearse', sig: 'setLayout.rehearse(spec,{anchor?,name?,probePadM=0.04}={})', tags:[...tags,'rehearsal','owned props','cleanup'],
  returns: '{state:"planned"|"blocked",draft,execution:"blocked",blockers,roles,witnessPlan,executed:false,visualConfirmed:null}',
  summary: 'Offline. Rehearse a bounded owned set (one to three modeled props), preserving the exact prefab candidate, required pivot/scale/contact reads and cleanup responsibilities. Computes support order and padded geometric first-hit windows for independent scale probes; fully covered tops need review. No actor, existing root or environment changes. Always blocks execution: current assembly.build cannot recover a lost multi-part creation receipt and assembly.delete can drop its record before every part is gone. This is a draft and evidence contract, not a way to build or delete.',
  example: example+'return setLayout.rehearse(spec)',
}, {
  name: 'setLayout.auditTake', sig: 'setLayout.auditTake(rehearsal,{before,build,staged,after})', tags:[...tags,'independent readback','cleanup','evidence'],
  returns: '{state:"sampled"|"contradicted"|"inconclusive",source:"supplied",scope,marks,cleanup,executed:false,visualConfirmed:null}',
  summary: 'Offline. Compare one supplied build receipt and staged/checkpoint/after readbacks to an original setLayout.rehearse candidate. Requires staged identities to agree with the receipt and pre-stage ledger; validates each absolute mark and role-specific scale plus support. After must report root and every part absent individually. Does not grant cleanup authority, run the assembly, verify runtime identity, or infer visuals.',
  example: example+'const t=setLayout.rehearse({...spec,props:{base:spec.props.base}}); return setLayout.auditTake(t,{before:null,build:null,staged:null,after:null})',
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
const validStamp = s => typeof s==='string' && s.length>0 && s.length<=96 && s.trim()===s;
const handleKey = h => {
  if (typeof h!=='string' || !/^0x[\da-f]{1,16}:0x[\da-f]{1,16}$/i.test(h)) return null;
  const key=h.split(':').map(hex).join(':');
  return key==='0x0:0x0'?null:key;
};
const ledgerId = id => typeof id==='string' && /^obj:[1-9]\d{0,15}$/.test(id);
const observedModel = m => typeof m==='string' && (/^0x[\da-f]{1,16}$/i.test(m) ? BigInt(m)!==0n : !/^0x/i.test(m) && /^[\w-]{1,128}$/.test(m));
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


function polyArea(p) {
  return Math.abs(p.reduce((a,v,i)=>{
    const w=p[(i+1)%p.length];
    return a+v[0]*w[1]-v[1]*w[0];
  },0))/2;
}
// Disjoint convex fragments outside a convex blocker, up to four per input.
// Polygon boundaries may be shared; they have zero area.
function excludePoly(poly,faces) {
  const exposed=[];
  for (const face of faces) {
    if (!poly.length) break;
    const kept=[], cut=[];
    let a=poly.at(-1), da=face(a);
    for (const b of poly) {
      const db=face(b);
      if ((da<0)!==(db<0)) {
        const f=da/(da-db);
        const v=a.map((n,k)=>n+f*(b[k]-n));
        kept.push(v);
        cut.push(v);
      }
      (db<0?cut:kept).push(b);
      a=b;
      da=db;
    }
    if (polyArea(cut)>eps) exposed.push(cut);
    poly=kept;
  }
  return exposed;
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
        const offset=vec(p.offset,k+' offset'), scale=number(p.scale===undefined?1:p.scale,.01,20,k+' scale');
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

  function resolveKeepOut(spec, anchor) {
    return Object.entries(spec.keepOut).map(([name,q])=>{
      const a=q.anchor===undefined?null:anchor(q.anchor);
      const pos=a?add(a.pos,rotate(q.offset,a.yawDeg)):q.pos;
      vec(pos,name+' keep-out resolved pos');
      return [name,solid(pos,norm((a?.yawDeg??0)+q.yawDeg),q.box,1)];
    });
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
    const obstacles=resolveKeepOut(spec,anchor);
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

  function markCheck(input,evidence) {
    fields(evidence,['bindings','observation','tolM','tolDeg','tolScale','tolBoundsM','tolSupportM','start','limit'],'check');
    const {bindings,observation,tolM=.05,tolDeg=2,tolScale=.05,tolBoundsM=.02,tolSupportM=.025,start=0,limit=8}=evidence;
    const source=normalize(input), draft=compile(source);
    const names=Object.keys(draft.marks).filter(name=>draft.marks[name].source!=='placeholder');
    fields(bindings,['session','roles'],'bindings');
    fields(observation,['session','sample','rows'],'observation');
    need(validStamp(bindings.session) && validStamp(observation.session) && validStamp(observation.sample),
      'bind one named session and observe one named sample');
    need(obj(bindings.roles) && Object.keys(bindings.roles).every(k=>names.includes(k)),
      'bind only modeled props by name');
    need(Array.isArray(observation.rows) && observation.rows.length<=64,'supply at most 64 observed rows');
    need(Number.isInteger(start) && within(start,0,names.length) &&
      Number.isInteger(limit) && within(limit,1,16),'invalid check page');
    for (const [label,v,max] of [['tolM',tolM,2],['tolDeg',tolDeg,20],['tolScale',tolScale,.3],
      ['tolBoundsM',tolBoundsM,.5],['tolSupportM',tolSupportM,.25]]) number(v,0,max,label);
    const bound={};
    for (const [name,b] of Object.entries(bindings.roles)) {
      fields(b,['handle','id'],name+' binding');
      need(handleKey(b.handle) && ledgerId(b.id),name+' needs a concrete handle and object ledger ID');
      bound[name]={handle:handleKey(b.handle),id:b.id};
    }
    const ids=Object.values(bound);
    const validSession=bindings.session===observation.session;
    const roles={}, measured={}, problems=[], conflicts=[];
    let uncertain=0,mismatches=0;
    const note=(role,kind,reason)=>problems.push({role,kind,reason});
    const unknown=(r,name,kind,why)=>{
      r[kind]='unconfirmed';
      uncertain++;
      note(name,kind,why);
    };
    const differ=(r,name,kind,why)=>{
      r[kind]='mismatch';
      mismatches++;
      note(name,kind,why);
    };
    for (const name of names) {
      const expected=draft.marks[name], r=roles[name]={expected:{pos:expected.pos,yawDeg:expected.headingDeg,scale:expected.scale},
        identity:'unconfirmed',mark:'unconfirmed',scale:'unconfirmed',bounds:'unconfirmed'};
      const b=bound[name];
      if (!validSession || !b || ids.some(x=>x!==b && (x.handle===b.handle || x.id===b.id))) {
        unknown(r,name,'identity',!validSession?'snapshot session differs from bindings':!b?'missing independent binding':'aliased binding');
        continue;
      }
      const rows=observation.rows.filter(x=>x && (handleKey(x.handle)===b.handle || x.id===b.id));
      if (rows.length!==1) {
        unknown(r,name,'identity',rows.length?'ambiguous snapshot identity':'no observation of bound object');
        continue;
      }
      const row=rows[0];
      if (row.error || row.ok===false || row.session!==undefined && row.session!==observation.session ||
          row.sample!==undefined && row.sample!==observation.sample) {
        unknown(r,name,'identity','observation row failed or belongs to a different sample/session');
        continue;
      }
      if (!handleKey(row.handle) || !ledgerId(row.id) || !observedModel(row.model) || typeof row.exists!=='boolean') {
        // An explicit absence from a complete identity row is contrary evidence.
        // A nil or stale pose does not establish an absence.
        if (row.exists===false && handleKey(row.handle)===b.handle && row.id===b.id)
          differ(r,name,'identity','bound object reported gone');
        else unknown(r,name,'identity','existence, object ID, handle or model unconfirmed');
        continue;
      }
      if (row.exists===false || handleKey(row.handle)!==b.handle || row.id!==b.id ||
          typeof row.kind==='string' && row.kind!=='object' || modelId(row.model)!==modelId(expected.model)) {
        differ(r,name,'identity','observed object, model, or identifier differs from binding');
        continue;
      }
      if (row.kind!=='object') {
        unknown(r,name,'identity','the entity type is not known');
        continue;
      }
      r.identity='match';
      const validPose=uniform(row.pos,maxCoord) && uniform(row.rotDeg,maxCoord);
      if (!validPose) {
        unknown(r,name,'mark','observed pivot or rotation is missing');
      } else {
        const [pitch,roll,yawDeg]=row.rotDeg.map(signed);
        const posErrorM=Math.hypot(...sub(row.pos,expected.pos));
        const yawErrorDeg=Math.abs(signed(yawDeg-expected.headingDeg));
        const tiltErrorDeg=Math.max(Math.abs(pitch),Math.abs(roll));
        r.actual={pos:[...row.pos],rotDeg:[...row.rotDeg]};
        r.errors={posErrorM,yawErrorDeg,tiltErrorDeg};
        if (posErrorM>tolM+eps || yawErrorDeg>tolDeg+eps || tiltErrorDeg>tolDeg+eps)
          differ(r,name,'mark','pivot or rotation differs from authored mark');
        else r.mark='match';
      }
      const base=row.baseBox;
      const baseValid=obj(base) && base.scale===undefined && base.scaleSource===undefined &&
        uniform(base.min,500) && uniform(base.max,500) && base.min.every((x,k)=>base.max[k]-x>=.001) &&
        observedModel(base.model) && modelId(base.model)===modelId(row.model);
      if (!baseValid) unknown(r,name,'bounds','need independent, unscaled model bounds for this object');
      else {
        const {box}=source.assets[expected.asset];
        const maxBoundsErrorM=Math.max(...sub(base.min,box.min).map(Math.abs),...sub(base.max,box.max).map(Math.abs));
        (r.errors??={}).maxBoundsErrorM=maxBoundsErrorM;
        if (maxBoundsErrorM>tolBoundsM+eps) differ(r,name,'bounds','observed model extents differ from authored asset');
        else r.bounds='match';
      }
      const scale=row.scaleEvidence;
      let used=null;
      if (validPose && baseValid && scale?.method==='collision-top' && scale.sample===observation.sample &&
          handleKey(scale.hit)===b.handle && uniform(scale.point,maxCoord) &&
          Math.max(...row.rotDeg.slice(0,2).map(d=>Math.abs(signed(d))))<=.001 && base.max[2]>=.2) {
        // An upright collision-top readback is a proxy for uniform scale,
        // never the mesh size or an acknowledgement of the requested scale.
        const m=(scale.point[2]-row.pos[2])/base.max[2];
        const local=rotate(sub(scale.point,row.pos),-row.rotDeg[2]);
        if (within(m,.001,21) && local.slice(0,2).every((x,k)=>x>=base.min[k]*m-.002 && x<=base.max[k]*m+.002))
          used=m;
      }
      if (used===null)
        unknown(r,name,'scale','need a same-sample collision-top hit on this upright object, not requested or estimated scale');
      else {
        r.actual.scale=used;
        r.scaleBasis='collision-top proxy';
        r.errors.scaleError=Math.abs(used-expected.scale);
        if (r.errors.scaleError>tolScale+eps) differ(r,name,'scale','collision-top scale proxy differs from authored scale');
        else r.scale='match';
        measured[name]=solid(row.pos, row.rotDeg[2], base, used);
      }
    }
    for (const n of names) {
      const o=source.props[n], r=roles[n];
      if (o.on===undefined) continue;
      const a=measured[n], b=measured[o.on];
      if (!a || !b) {
        unknown(r,n,'support','cannot measure both bound support solids; placeholders are not physical supports');
        continue;
      }
      const gapM=a.z[0]-b.z[1], insetM=inset(a,b);
      r.contact={on:o.on,gapM,insetM};
      if (Math.abs(gapM)>tolSupportM+eps || insetM<o.insetM-tolSupportM-eps)
        differ(r,n,'support','the supplied solids do not meet at the requested top contact');
      else r.support='match';
    }
    let comparedGaps=0, minObservedGapM=null;
    const obstacles=resolveKeepOut(source,name=>draft.anchors[name]);
    function measuredGap(a,b,against) {
      const gapM=clearance(measured[a],b);
      comparedGaps++;
      minObservedGapM=minObservedGapM===null?gapM:Math.min(minObservedGapM,gapM);
      if (gapM<source.clearanceM-eps) conflicts.push({prop:a,...against,gapM,shortM:source.clearanceM-gapM});
    }
    for (const [i,a] of names.entries()) if (measured[a]) {
      for (const b of names.slice(i+1)) {
        if (measured[b] && source.props[a].on!==b && source.props[b].on!==a) measuredGap(a,measured[b],{against:b});
      }
      for (const [k,o] of obstacles) measuredGap(a,o,{keepOut:k});
    }
    if (!draft.ok) note(null,'plan','the original plan has geometry conflicts');
    if (!names.length) note(null,'identity','no modeled props to check');
    const state=mismatches || conflicts.length?'contradicted':!draft.ok || uncertain || !names.length?'inconclusive':'sampled';
    const page=Object.fromEntries(names.slice(start,start+limit).map(n=>[n,roles[n]]));
    const firstMismatch=problems.find(p=>p.role && roles[p.role]?.[p.kind]==='mismatch')??null;
    return {ok:state==='sampled',state,source:'supplied',runtimeTrusted:false,sample:observation.sample,
      roles:page,next:start+limit<names.length?start+limit:null,modeled:names.length,mismatches,uncertain,firstMismatch,
      problems:problems.slice(0,12),problemCount:problems.length,posedSolids:Object.keys(measured).length,
      excludedPlaceholders:draft.placeholders,comparedGaps,minObservedGapM,observedConflictCount:conflicts.length,
      observedConflicts:conflicts.slice(0,12),visualConfirmed:null,worldClearance:null,executed:false};
  }

  const rehearsals=new WeakMap();
  const gate = [
    'Lost assembly.build replies do not preserve per-part creation receipts for safe reconciliation.',
    'assembly.delete removes its own record before checking every part disappeared; scoped retry is not guaranteed.',
  ];
  const offline={source:'supplied',runtimeTrusted:false,executed:false,visualConfirmed:null,worldClearance:null};

  // Find a first-hit witness window in supplied box geometry. Work in the
  // target's local XY plane so pivots and distant world coordinates do not
  // amplify clipping error. These are geometry leads, not collision probes.
  function witnessPlan(spec,layout,padM) {
    const names=Object.keys(spec.props), depths={};
    const depth=n=>depths[n] ??= spec.props[n].on===undefined ? 0 : 1+depth(spec.props[n].on);
    const order=names.map(depth);
    const supportOrder=Array.from({length:Math.max(...order)+1},(_,i)=>names.filter(n=>depth(n)===i));
    const modeled=names.map(n=>{
      const r=layout.marks[n], box=spec.assets[r.asset].box;
      return [n,solid(r.pos,r.headingDeg,box,r.scale)];
    });
    const constraints=resolveKeepOut(spec,n=>layout.anchors[n]);
    const entries=[];
    for (const [role,q] of modeled) {
      const dependsOn=spec.props[role].on??null, support=dependsOn && modeled.find(([n])=>n===dependsOn)?.[1];
      const row={role,dependsOn,layer:depth(role),requiredInsetM:dependsOn?spec.props[role].insetM:null,
        expectedInsetM:support?inset(q,support):null,expectedTopZ:q.z[1],mode:'first-hit-from-above',
        state:'no-window',point:null,usableAreaM2:0,occluders:[],budgetHit:false};
      entries.push(row);
      const l=q.min[0]+padM, r=q.max[0]-padM, b=q.min[1]+padM, t=q.max[1]-padM;
      if (r-l<=eps || t-b<=eps) continue;
      let windows=[[[l,b],[r,b],[r,t],[l,t]]];
      const occluders=[...modeled.filter(([n])=>n!==role).map(([n,s])=>[n,s,'prop']),
        ...constraints.map(([n,s])=>[n,s,'keep-out'])];
      for (const [name,box,kind] of occluders) {
        if (box.z[1] < q.z[1]-eps || windows.length===0) continue;
        const before=windows.reduce((sum,p)=>sum+polyArea(p),0);
        const relative=rotate(sub(box.pos,q.pos),-q.yawDeg);
        const c=rotate([1,0,0],box.yawDeg-q.yawDeg), d=rotate([0,1,0],box.yawDeg-q.yawDeg);
        const u=p=>dot(sub(p,relative),c), v=p=>dot(sub(p,relative),d);
        const faces=[p=>u(p)-box.min[0]+padM,p=>box.max[0]+padM-u(p),
          p=>v(p)-box.min[1]+padM,p=>box.max[1]+padM-v(p)];
        windows=windows.flatMap(p=>excludePoly(p,faces));
        const retained=windows.reduce((sum,p)=>sum+polyArea(p),0);
        if (retained < before-1e-8) row.occluders.push({name,kind});
        if (windows.length>128) { row.budgetHit=true; row.state='sampling-budget'; break; }
      }
      if (!windows.length || row.budgetHit) continue;
      windows.sort((a,b)=>polyArea(b)-polyArea(a));
      const p=windows[0], local=p.reduce((sum,v)=>sum.map((x,k)=>x+v[k]/p.length),[0,0]);
      row.point=add(q.pos,rotate([...local,q.max[2]],q.yawDeg));
      row.usableAreaM2=windows.reduce((sum,p)=>sum+polyArea(p),0);
      row.state='candidate';
    }
    return {
      state:entries.every(e=>e.state==='candidate')?'candidates':'needs-review',padM,supportOrder,roles:entries,
      evidence:[
        {at:'before',need:'complete same-session ledger including gone identities'},
        {at:'after-build',need:'full receipt for the new anchor, all parts and each requested scale'},
        {at:'staged',need:'independent absolute marks, relations and identity-matched collision-top hits in the same settled sample'},
        {at:'after-teardown',need:'later individual same-session absence for anchor and parts'},
      ],
      visualConfirmed:null,worldClearance:null,executed:false,
      limits:'Computed only for a first vertical hit in supplied upright boxes with padding. Keep-outs are conservative masks, not measured occluders. Missing windows do not rule out other independent methods. No earlier pre-cover read proves final scale.',
    };
  }

  function rehearse(input,options={}) {
    fields(options,['anchor','name','probePadM'],'rehearse');
    const {anchor,name='set-rehearsal',probePadM=.04}=options;
    number(probePadM,.005,.3,'probePadM');
    const spec=normalize(input), plan=compile(spec);
    const exported=asPrefab(spec,{anchor,name});
    const roles=Object.keys(plan.marks);
    const reasons=[...exported.reasons];
    if (roles.length>3) reasons.push('this rehearsal is bounded to one to three objects');
    for (const n of roles) if (spec.assets[spec.props[n].asset].box.max[2]<.2)
      reasons.push(n+' has no usable collision-top height for scale readback');
    const stage = { ...offline,state:'blocked',draft:null,execution:'blocked',blockers:[...gate],roles,reasons };
    if (reasons.length) return stage;
    const draft=exported.spec;
    // The existing addon only probes scale if a scale was explicitly asked for.
    for (const part of draft.parts) part.scale=plan.marks[part.name].scale;
    rehearsals.set(stage,{spec,request:structuredClone(draft)});
    return Object.assign(stage,{state:'planned',draft,witnessPlan:witnessPlan(spec,plan,probePadM)});
  }

  const clock=t=>within(t,0,1e12);
  const ownTag=(row,wanted)=>Array.isArray(row.tags) && wanted.every(t=>row.tags.includes(t));
  const liveRow=(rows, id, handle) => rows.filter(r=>r && (r.id===id || handleKey(r.handle)===handle));
  const anyLedgerId = s => typeof s==='string' && /^(obj|veh|ped|ent):[1-9]\d{0,15}$/.test(s);
  function auditTake(rehearsal,evidence) {
    fields(evidence,['before','build','staged','after'],'auditTake');
    const {before,build,staged,after}=evidence, original=rehearsals.get(rehearsal);
    const out={...offline,state:'inconclusive',scope:{state:'unconfirmed'},marks:null,
      cleanup:{state:'inconclusive',reason:'complete fresh scope and individual absence not yet established'},
      execution:'blocked',blockers:[...gate]};
    const unconfirmed=reason=>{ out.scope.reason=reason; return out; };
    if (!original) return unconfirmed('need an original unblocked rehearsal from this script');
    const {spec,request}=original, session=before?.session;
    if (!validStamp(session) || !clock(before?.atMs) || before?.complete!==true ||
        before?.basis!=='whole-ledger-including-gone' || !Array.isArray(before.rows) ||
        before.rows.length>8192 || !Array.from(before.rows).every(r=>anyLedgerId(r?.id) && handleKey(r?.handle)))
      return unconfirmed('complete supplied prior ledger including gone identities is required');
    if (!Array.isArray(build?.parts) || build.session!==session || !clock(build.atMs) || build.atMs<=before.atMs ||
        build.name!==request.name || !/^asm[1-9]\d{0,15}$/.test(build.assembly) ||
        !['verified','partial'].includes(build.state) || build.ofParts!==request.parts.length+1 ||
        build.parts.length!==build.ofParts || build.made!==build.ofParts || build.attached!==request.parts.length)
      return unconfirmed('exact full build receipt is missing, from a different take, or incomplete');
    const priorHandles=new Set(before.rows.map(r=>handleKey(r.handle))), priorIds=new Set(before.rows.map(r=>r.id));
    const retained=new Map(), hset=new Set(), iset=new Set();
    function retain(name, kind, expected) {
      const match=build.parts.filter(r=>r?.name===name);
      if (match.length!==1) return false;
      const item=match[0], h=handleKey(item.handle);
      if (!h || !ledgerId(item.id) || !observedModel(item.model) || item.kind!==kind ||
          item.made!==true || item.exists!==true || item.error || priorHandles.has(h) ||
          priorIds.has(item.id) || hset.has(h) || iset.has(item.id)) return false;
      if (expected ? modelId(item.model)!==modelId(expected.model) || item.parent!==request.root.name :
        item.parent!==null || h!==handleKey(build.root)) return false;
      hset.add(h);
      iset.add(item.id);
      retained.set(name,{h,id:item.id,model:item.model,receipt:item});
      return true;
    }
    const rootName=request.root.name;
    if (!retain(rootName,'anchor') || !request.parts.every(p=>retain(p.name,'object',p)))
      return unconfirmed('one or more receipt identities are stale, ambiguous, missing or different');
    if (!validStamp(staged?.sample) || staged?.session!==session || !clock(staged?.atMs) ||
        staged.atMs<=build.atMs || !Array.isArray(staged.rows) || staged.rows.length>64)
      return unconfirmed('need later independent staged readbacks for all identities');
    const root=retained.get(rootName), stagedRows=[];
    for (const [name,n] of retained) {
      const matches=liveRow(staged.rows,n.id,n.h);
      const row=matches.length===1?matches[0]:null;
      const isRoot=name===rootName, tags=['assembly:'+build.assembly,'assemblyName:'+request.name,'part:'+name,
        ...(isRoot?['assemblyRoot']:['root:'+root.id,'parent:'+rootName])];
      if (!row || row.id!==n.id || handleKey(row.handle)!==n.h || row.exists!==true || row.error || row.ok===false ||
          row.owner!=='auteur' || row.source!=='assembly' || row.kind!=='object' ||
          row.session!==undefined && row.session!==session || row.sample!==undefined && row.sample!==staged.sample ||
          !observedModel(row.model) || modelId(row.model)!==modelId(n.model) || !ownTag(row,tags))
        return unconfirmed(name+' did not independently match the full receipt identity');
      stagedRows.push(row);
    }
    out.scope={state:'sampled',objects:retained.size,assembly:build.assembly};

    const anchor=stagedRows[0], off=anchor.pos && uniform(anchor.pos,maxCoord)
      ? Math.hypot(...sub(anchor.pos,request.at)) : null;
    const upright=uniform(anchor.rotDeg,maxCoord)?Math.max(...anchor.rotDeg.slice(0,2).map(d=>Math.abs(signed(d)))):null;
    const heading=uniform(anchor.rotDeg,maxCoord)?Math.abs(signed(anchor.rotDeg[2]-request.heading)):null;
    const wantsFalse=x=>x?.asked===false && x?.read===false && x?.confirmed===true;
    const rootUnknown=off===null || upright===null || heading===null || !wantsFalse(root.receipt.settings?.visible) ||
      !wantsFalse(root.receipt.settings?.collision) || anchor.visible!==false || anchor.attached!==false;
    const rootContradiction=off!==null && off>.05+eps || upright!==null && upright>2+eps ||
      heading!==null && heading>2+eps || anchor.visible===true || anchor.attached===true;
    out.anchor={state:rootContradiction?'contradicted':rootUnknown?'inconclusive':'sampled',posErrorM:off,
      tiltErrorDeg:upright,yawErrorDeg:heading,frozen:null};
    const settings=[];
    const binding=Object.fromEntries(request.parts.map(p=>[p.name,{handle:retained.get(p.name).h,id:retained.get(p.name).id}]));
    const check=markCheck(spec,{bindings:{session,roles:binding},
      observation:{session,sample:staged.sample,rows:stagedRows.slice(1)}});
    for (const [i,part] of request.parts.entries()) {
      const item=retained.get(part.name).receipt, row=stagedRows[i+1];
      const scale=item.settings?.scale;
      const seenScale=check.roles[part.name].actual?.scale;
      const scaleLook=Number.isFinite(seenScale) && Number.isFinite(scale?.read);
      const parentOK=row.attached===true && (row.attachedTo===root.id || handleKey(row.attachedTo)===root.h) &&
        item.attach?.attached===true && item.attach?.toParent===true;
      const scaleMismatch=Number.isFinite(scale?.read) && Math.abs(scale.read-part.scale)>.05+eps ||
        scaleLook && Math.abs(seenScale-scale.read)>.05+eps || scale?.confirmed===false;
      const issue=scaleMismatch || row.attached===false || row.attachedTo!=null &&
        row.attachedTo!==root.id && handleKey(row.attachedTo)!==root.h;
      settings.push({role:part.name,state:issue?'contradicted':scaleLook && scale.confirmed===true &&
        Math.abs(scale.asked-part.scale)<=eps && parentOK?'sampled':'inconclusive'});
    }
    out.settings=settings;
    out.marks={state:check.state,firstMismatch:check.firstMismatch,roles:check.roles,contactKind:'supplied box geometry'};
    if (after?.session===session && validStamp(after.sample) && after.sample!==staged.sample &&
        clock(after.atMs) && after.atMs>staged.atMs &&
        Array.isArray(after.rows) && after.rows.length<=64) {
      const checked=[];
      for (const [name,id] of retained) {
        const rows=liveRow(after.rows,id.id,id.h), row=rows.length===1?rows[0]:null;
        const valid=row?.id===id.id && handleKey(row?.handle)===id.h && !row.error && row.ok!==false &&
          (row.session===undefined || row.session===session) && (row.sample===undefined || row.sample===after.sample);
        checked.push({role:name,state:!valid?'unknown':row.exists===false?'absent':row.exists===true?'present':'unknown'});
      }
      out.cleanup={state:checked.some(x=>x.state==='present')?'contradicted':
        checked.every(x=>x.state==='absent')?'sampled':'inconclusive',checked,ambientRestoration:null};
    }
    const phases=[out.anchor.state,out.marks.state,out.cleanup.state,...settings.map(s=>s.state)];
    out.state=phases.includes('contradicted')?'contradicted':phases.every(x=>x==='sampled')?'sampled':'inconclusive';
    return out;
  }

  return {globals:{setLayout:{plan,rebase,export:asPrefab,check:markCheck,rehearse,auditTake}}};
}
