// Three-way merge of authored scenery data. No Git operation, game queries,
// entity binding, installation access, or automatic conflict overrides.
import { createHash } from 'node:crypto';
import { install as layoutInstall } from './set_layout.mjs';

const tags=['set layout','three way merge','branch comparison','geometry diff','scope','offline','collaboration'];
const demo='const b={anchors:{deck:{pos:[10,20,3]}},assets:{rack:{model:"rack",source:"model",box:{min:[-.4,-.3,0],max:[.4,.3,1]}}},props:{left:{asset:"rack",anchor:"deck",offset:[-1,0,0]},right:{asset:"rack",anchor:"deck",offset:[1,0,0]}}}; const a={...b,props:{...b.props,left:{...b.props.left,offset:[-2,0,0]}}}; const c={...b,props:{...b.props,right:{...b.props.right,offset:[2,0,0]}}}; ';
export const api=[
  {name:'setMerge.diff',sig:'setMerge.diff(original,edited,{start=0,limit=24}={})',tags,
    returns:'{state,identities,authoredCount,resolvedCount,changes,next,visualConfirmed:null,worldClearance:null}',
    summary:'Offline: compare canonical authored setLayout records and independently resolved anchor/prop/keep-out geometry. Includes inherited changes even when a prop record is byte-for-byte unchanged.',
    example:demo+'return setMerge.diff(b,a)'},
  {name:'setMerge.plan',sig:'setMerge.plan(base,left,right,{resolve=[],expect?}={})',tags,
    returns:'{state:"merged"|"blocked",reason,spec,identities,conflicts,conflictCount,decisions,visualConfirmed:null,worldClearance:null}',
    summary:'Offline: three-way merge independently authored valid sets. Guard direct edits, inherited pose disagreements, new interactions and complete set clearance. Explicit branch choices require exact base/left/right fingerprints. Returns a plain draft, never merges a repository or touches a live game.',
    example:demo+'return setMerge.plan(b,a,c)'},
];

const evidence={source:'supplied',executed:false,visualConfirmed:null,worldClearance:null};
const rad=Math.PI/180,EPS=1e-8,SUMMARY=24;
const tables=['anchors','assets','props','keepOut'];
const effects=['anchors','props','keepOut'];
const own=(o,k)=>Object.hasOwn(o,k);
const dict=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const near=(a,b)=>Math.abs(a-b)<=EPS;
const add=(a,b)=>[a[0]+b[0],a[1]+b[1]];
const spin=([x,y],a)=>[x*Math.cos(a*rad)-y*Math.sin(a*rad),x*Math.sin(a*rad)+y*Math.cos(a*rad)];
const yaw=x=>((x%360)+360)%360;
const keys=(...maps)=>[...new Set(maps.flatMap(m=>Object.keys(m)))].sort();
function stable(v){
  if(Array.isArray(v))return v.map(stable);
  if(!dict(v))return v;
  return Object.fromEntries(Object.keys(v).sort().map(k=>[k,stable(v[k])]));
}
const digest=v=>createHash('sha256').update(JSON.stringify(stable(v))).digest('hex');
function same(a,b){
  if(a===b)return true;
  if(typeof a==='number'&&typeof b==='number')return near(a,b);
  if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
  const ks=Object.keys(a);
  return ks.length===Object.keys(b).length&&ks.every(k=>own(b,k)&&same(a[k],b[k]));
}
function kind(a,b){return a===undefined?'added':b===undefined?'removed':'changed';}
function concise(m){
  return m?{pos:m.pos,headingDeg:m.headingDeg,...(m.model?{model:m.model}:{}),
    ...(m.scale!==undefined?{scale:m.scale}:{}),...(m.on!==undefined?{on:m.on}:{}),
    ...(m.box?{min:m.box.min,max:m.box.max}:{})}:null;
}
function diffResolved(a,b,key,id){
  const before=a[key][id],after=b[key][id];
  return {path:'pose.'+key+'.'+id,kind:kind(before,after),before:concise(before),after:concise(after)};
}

export function install({GtaError}) {
  const setLayout=layoutInstall({GtaError}).globals.setLayout;
  const need=(valid,message)=>{if(!valid)throw new GtaError('setMerge: '+message);};
  function fields(o,opts,what){
    need(dict(o)&&Object.keys(o).every(k=>opts.includes(k)),what+' has unknown fields or is not an object');
  }

  function snapshot(layout){
    const checked=setLayout.plan(layout);
    const [anchor]=Object.keys(checked.anchors),{pos,yawDeg}=checked.anchors[anchor];
    const worldKeepOut=Object.fromEntries(Object.entries(layout.keepOut??{}).filter(([,q])=>q.anchor===undefined));
    const s=setLayout.rebase(layout,{anchor,at:pos,yawDeg,worldKeepOut}).spec;
    const anchors=Object.fromEntries(Object.entries(checked.anchors).map(([k,p])=>
      [k,{pos:p.pos,headingDeg:p.yawDeg}]));
    const props=Object.fromEntries(Object.entries(checked.marks).map(([k,m])=>[k,{
      pos:m.pos,headingDeg:m.headingDeg,box:{min:m.box.min,max:m.box.max},asset:m.asset,model:m.model,source:m.source,
      scale:m.scale,...(m.on===undefined?{}:{on:m.on}),
    }]));
    const keepOut=Object.fromEntries(Object.entries(s.keepOut).map(([k,p])=>{
      const a=p.anchor===undefined?null:checked.anchors[p.anchor];
      const pos=a?[...add(a.pos,spin(p.offset,a.yawDeg)),a.pos[2]+p.offset[2]]:p.pos;
      return [k,{pos,headingDeg:yaw((a?.yawDeg??0)+p.yawDeg),box:p.box}];
    }));
    return {checked,s,id:digest(s),resolved:{anchors,props,keepOut}};
  }

  function diff(original,edited,options={}){
    fields(options,['start','limit'],'diff options');
    const {start=0,limit=24}=options;
    need(Number.isInteger(start)&&start>=0&&Number.isInteger(limit)&&limit>=1&&limit<=50,'invalid diff cursor');
    const a=snapshot(original),b=snapshot(edited),authored=[],resolved=[];
    for(const k of tables)for(const id of keys(a.s[k],b.s[k])){
      const x=a.s[k][id],y=b.s[k][id];
      if(!same(x,y))authored.push({path:k+'.'+id,kind:kind(x,y)});
    }
    if(!same(a.s.clearanceM,b.s.clearanceM))
      authored.push({path:'clearanceM',kind:'changed',before:a.s.clearanceM,after:b.s.clearanceM});
    for(const k of effects)for(const id of keys(a.resolved[k],b.resolved[k]))
      if(!same(a.resolved[k][id],b.resolved[k][id]))resolved.push(diffResolved(a.resolved,b.resolved,k,id));
    const items=[...authored,...resolved];
    return {...evidence,state:'compared',identities:{original:a.id,edited:b.id},
      layoutStates:{original:a.checked.state,edited:b.checked.state},authoredCount:authored.length,resolvedCount:resolved.length,
      changes:items.slice(start,start+limit),next:start+limit<items.length?start+limit:null};
  }

  function plan(b,l,r,options={}){
    fields(options,['resolve','expect'],'merge options');
    const {resolve=[],expect}=options;
    need(Array.isArray(resolve)&&resolve.length<=32,'resolve needs 0–32 decisions');
    const pattern=/^(?:clearanceM|(?:anchors|assets|props|keepOut)\.[A-Za-z][\w-]{0,31}|pose\.(?:anchors|props|keepOut)\.[A-Za-z][\w-]{0,31})$/;
    const picks=new Map();
    for(const p of resolve){
      fields(p,['path','take'],'decision');
      need(typeof p.path==='string'&&pattern.test(p.path)&&!picks.has(p.path)&&['base','left','right'].includes(p.take),
        'invalid or repeated decision');
      picks.set(p.path,p.take);
    }
    if(expect!==undefined){
      fields(expect,['base','left','right'],'expected identities');
      need(['base','left','right'].every(k=>typeof expect[k]==='string'&&/^[a-f0-9]{64}$/.test(expect[k])),
        'expect needs all three SHA-256 identities');
    }
    need(!picks.size||expect!==undefined,'pin all three identities before choosing branches');

    const sides={base:snapshot(b),left:snapshot(l),right:snapshot(r)};
    const I=Object.fromEntries(Object.entries(sides).map(([k,v])=>[k,v.id]));
    const used=new Map(),direct=[];
    function fail(reason,issues=[],extra={}){
      return {...evidence,state:'blocked',reason,spec:null,identities:I,conflictCount:issues.length,
        conflicts:issues.slice(0,SUMMARY),truncated:issues.length>SUMMARY,decisions:[...used].map(([path,take])=>({path,take})),...extra};
    }
    if(expect!==undefined&&!same(I,expect))return fail('staleIdentities');
    for(const [side,s] of Object.entries(sides))
      if(!s.checked.ok)return fail('inputLayout',[{kind:'inputLayout',side,first:s.checked.conflicts[0],count:s.checked.conflictCount}]);

    function mergeRecord(path,x,y,z){
      if(same(y,z))return y;
      if(same(x,y))return z;
      if(same(x,z))return y;
      const take=picks.get(path);
      if(take!==undefined){used.set(path,take);return {base:x,left:y,right:z}[take];}
      direct.push({kind:'direct',path,left:kind(x,y),right:kind(x,z)});
      return undefined;
    }
    const candidate={};
    for(const k of tables){
      const {base,left,right}=sides, a=base.s[k],e=left.s[k],f=right.s[k];
      const records=[];
      for(const id of keys(a,e,f)){
        const value=mergeRecord(k+'.'+id,a[id],e[id],f[id]);
        if(value!==undefined)records.push([id,value]);
      }
      candidate[k]=Object.fromEntries(records);
    }
    candidate.clearanceM=mergeRecord('clearanceM',sides.base.s.clearanceM,sides.left.s.clearanceM,sides.right.s.clearanceM);
    if(direct.length)return fail('authoredConflict',direct);
    let next;
    try{next=snapshot(candidate);}
    catch(e){return fail('invalidCombinedLayout',[{kind:'invalidCombinedLayout',detail:String(e?.message??e).slice(0,240)}]);}

    const changed=[];
    for(const k of effects)for(const id of keys(...Object.values(sides).map(s=>s.resolved[k]),next.resolved[k])){
      const row=k+'.'+id,path='pose.'+row;
      const [x,y,z]=['base','left','right'].map(side=>sides[side].resolved[k][id]);
      const combined=next.resolved[k][id], bySide={base:x,left:y,right:z};
      let wanted,has=true;
      if(used.has(row))wanted=bySide[used.get(row)];
      else if(same(y,z))wanted=y;
      else if(same(x,y))wanted=z;
      else if(same(x,z))wanted=y;
      else has=false;
      const needs=!has||!same(combined,wanted);
      if(!needs)continue;
      const explicit=picks.get(path);
      if(explicit!==undefined&&same(combined,bySide[explicit])){
        used.set(path,explicit);continue;
      }
      changed.push({kind:has?'novelResolvedPose':'inheritedDisagreement',path,
        expected:has?concise(wanted):null,base:concise(x),left:concise(y),right:concise(z),
        combined:concise(combined),matchingBranches:['base','left','right'].filter(k=>same(combined,bySide[k]))});
    }
    if(changed.length)return fail('resolvedConflict',changed,{layoutConflictCount:next.checked.conflictCount});
    if(!next.checked.ok)
      return fail('geometryConflict',next.checked.conflicts.map(c=>({kind:'layout',conflict:c})),
        {layoutConflictCount:next.checked.conflictCount});
    const unused=[...picks.keys()].filter(k=>!used.has(k));
    if(unused.length)return fail('unusedDecisions',unused.map(path=>({kind:'unusedDecision',path})));
    return {...evidence,state:'merged',reason:null,spec:next.s,identities:{...I,merged:next.id},conflicts:[],
      conflictCount:0,truncated:false,decisions:[...used].map(([path,take])=>({path,take}))};
  }

  return {globals:{setMerge:{diff,plan}}};
}
