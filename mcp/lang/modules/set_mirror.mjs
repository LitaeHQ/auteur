// Reflect authored upright scenery across a stage plane. Positive scale only;
// counterpart geometry is supplied, not inferred from a model or image.
import { install as layoutInstall } from './set_layout.mjs';

const tags=['left right variant','mirrored scenery','handed stock','layout','pivot','support','offline'];
const demo='const s={anchors:{deck:{pos:[10,20,3],yawDeg:90}},assets:{rack:{model:"rack",source:"model",box:{min:[-.4,-.3,0],max:[.4,.3,1]}}},props:{left:{asset:"rack",anchor:"deck",offset:[-1,0,0],yawDeg:25}}}; const b={anchor:"deck",stock:{rack:{symmetric:true}}}; ';
export const api=[
  {name:'setMirror.plan',sig:'setMirror.plan(layout,{anchor,stock,tolM=0.005,worldKeepOut?})',
    tags,returns:'{state:"mirrored"|"blocked",spec,roles,plane,conflicts,visualConfirmed:null,worldClearance:null}',
    summary:'Offline: reflect a supplied setLayout across the anchor’s forward/up plane, keeping proper yaw and positive scales. Require declared symmetric or handed counterpart stock, handle off-centre pivots and verify all reflected bound corners, supports and reserves. No game model or appearance claims.',
    example:demo+'return setMirror.plan(s,b)'},
  {name:'setMirror.check',sig:'setMirror.check(original,brief,proposed)',
    tags,returns:'{state:"checked"|"blocked",roles,issues,plane,visualConfirmed:null,worldClearance:null}',
    summary:'Offline: independently compare an edited mirror draft with the exact authored counterparts and reflected geometry. Retain active mask and support checks and reject unrelated edits.',
    example:demo+'const p=setMirror.plan(s,b); return setMirror.check(s,b,p.spec)'},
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
const distance=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
const centre=({min,max})=>min.map((v,i)=>(v+max[i])/2);
const flip=({min,max})=>({min:[-max[0],min[1],min[2]],max:[-min[0],max[1],max[2]]});
function reflect(p,f){
  const [x,y]=spin(sub(p,f.pos),-f.yawDeg);
  return [...add(f.pos,spin([-x,y],f.yawDeg)),p[2]];
}
const heading=(y,f)=>norm(2*f.yawDeg-y);
function point(m,v){
  return [...add(m.pos,spin(v,m.headingDeg)),m.pos[2]+v[2]];
}
function same(a,b){
  if(typeof a==='number'&&typeof b==='number')return near(a,b);
  if(a===b)return true;
  if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
  const keys=Object.keys(a);
  return keys.length===Object.keys(b).length&&keys.every(k=>own(b,k)&&same(a[k],b[k]));
}

export function install({GtaError}) {
  const setLayout=layoutInstall({GtaError}).globals.setLayout;
  const need=(valid,message)=>{if(!valid)throw new GtaError('setMirror: '+message);};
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
  function canonical(layout,plan){
    const [anchor]=Object.keys(plan.anchors),{pos,yawDeg}=plan.anchors[anchor];
    const worldKeepOut=Object.fromEntries(Object.entries(layout.keepOut??{}).filter(([,k])=>k.anchor===undefined));
    return setLayout.rebase(layout,{anchor,at:pos,yawDeg,worldKeepOut}).spec;
  }
  function asset(input,label){
    fields(input,['source','model','label','box'],label);
    const {source,model}=input,note=input.label;
    need(['model','estimate','placeholder'].includes(source),label+' requires a geometry source');
    const real=typeof model==='string'&&(/^0x[\da-f]{6,16}$/i.test(model)?BigInt(model)!==0n:
      !/^0x/i.test(model)&&/^[\w-]{1,128}$/.test(model));
    need(source==='placeholder'?model===undefined:real,label+' model must match source type');
    need(note===undefined||typeof note==='string'&&note.length>0&&note.length<=80&&note.trim()===note,label+' invalid label');
    fields(input.box,['min','max'],label+' box');
    const min=vec(input.box.min,500,label+' min'),max=vec(input.box.max,500,label+' max');
    need(min.every((v,i)=>max[i]-v>=.001),'degenerate '+label);
    return {source,box:{min,max},...(model===undefined?{}:{model}),...(note===undefined?{}:{label:note})};
  }

  function build(original,brief){
    fields(brief,['anchor','stock','tolM','worldKeepOut'],'brief');
    const {anchor,stock,tolM=.005,worldKeepOut}=brief;
    num(tolM,0,.1,'tolM');
    need(dict(stock),'stock needs explicit handedness choices');
    const source=setLayout.plan(original);
    need(typeof anchor==='string'&&own(source.anchors,anchor),'choose a mirror-plane anchor');
    const frame=source.anchors[anchor],plane={anchor,pos:[...frame.pos],yawDeg:frame.yawDeg,description:'anchor forward/up plane'};
    const fail=(reason,extra={})=>({...evidence,state:'blocked',spec:null,roles:[],plane,reason,...extra});
    if(!source.ok)return {stop:fail('sourceLayout',{conflicts:source.conflicts,conflictCount:source.conflictCount})};
    const s=canonical(original,source),used=[...new Set(Object.values(s.props).map(p=>p.asset))];
    need(Object.keys(stock).every(n=>used.includes(n)),'stock entry not used by source roles');
    const missing=used.filter(n=>!own(stock,n));
    if(missing.length)return {stop:fail('stockMissing',{missing})};
    const replacement={},assets={...s.assets};
    for(const n of used){
      const o=stock[n];
      fields(o,['symmetric','counterpart','pivot'],n+' stock choice');
      need((o.symmetric===true&&o.counterpart===undefined)||(o.symmetric===undefined&&o.counterpart!==undefined),
        n+' needs symmetric:true or an explicit counterpart');
      const pivot=o.pivot===undefined?'keep':o.pivot;
      need(['keep','alignBounds'].includes(pivot),n+' pivot must be keep or alignBounds');
      const a=o.counterpart===undefined?s.assets[n]:asset(o.counterpart,n+' counterpart');
      const old=s.assets[n];
      // A modeled reservation cannot become buildable stock implicitly.
      need(old.source!=='placeholder'||a.source==='placeholder',n+' cannot promote a placeholder to a model');
      const expected=flip(old.box),eu=centre(expected),av=centre(a.box);
      const correction=pivot==='keep'?[0,0,0]:eu.map((v,i)=>v-av[i]);
      replacement[n]={mode:o.symmetric===true?'symmetric':'counterpart',pivot,correction};
      assets[n]=a;
    }
    const fixed=Object.entries(s.keepOut).filter(([,o])=>o.anchor===undefined).map(([n])=>n);
    if(fixed.length&&worldKeepOut===undefined)return {stop:fail('worldMasksNeedReplacement',{fixed})};
    const masks=worldKeepOut===undefined?{}:worldKeepOut;
    need(dict(masks)&&Object.entries(masks).every(([k,o])=>nameOK(k)&&dict(o)&&
      o.pos!==undefined&&o.anchor===undefined&&o.offset===undefined),'worldKeepOut needs named world boxes');
    const anchors=Object.fromEntries(Object.entries(source.anchors).map(([n,p])=>
      [n,{pos:reflect(p.pos,frame),yawDeg:heading(p.yawDeg,frame)}]));
    const props={},reserve={};
    for(const [n,p] of Object.entries(s.props)){
      const m=source.marks[n],turned=heading(m.headingDeg,frame),expected=reflect(m.pos,frame);
      const correction=replacement[m.asset].correction.map(v=>v*m.scale),xy=spin(correction,turned);
      const pos=[...add(expected,xy),expected[2]+correction[2]],a=anchors[p.anchor];
      const offset=[...spin(sub(pos,a.pos),-a.yawDeg),p.on===undefined?pos[2]-a.pos[2]:0];
      if(![...pos,...offset,...Object.values(anchors).flatMap(a=>a.pos)].every(v=>Math.abs(v)<=100000))
        return {stop:fail('mirrorBounds',{role:n})};
      props[n]={...p,offset,yawDeg:norm(turned-a.yawDeg)};
    }
    for(const [n,k] of Object.entries(s.keepOut))if(k.anchor!==undefined){
      reserve[n]={...k,offset:[-k.offset[0],k.offset[1],k.offset[2]],yawDeg:norm(-k.yawDeg),box:flip(k.box)};
    }
    const names=[...Object.keys(reserve),...Object.keys(masks)];
    need(names.length<=24&&new Set(names.map(k=>k.toLowerCase())).size===names.length,
      'merged local and replacement world masks exceed limits or share names');
    const output={anchors,assets,props,keepOut:{...reserve,...masks},clearanceM:s.clearanceM};
    let expected;
    try{expected=setLayout.plan(output);}
    catch(e){return {stop:fail('invalidMirrorLayout',{detail:String(e?.message??e).slice(0,240)})};}
    return {frame,plane,tolM,replacement,source,desired:canonical(output,expected),expected,fixed};
  }

  function review(q,actual){
    if(q.stop)return q.stop;
    const run=actual===undefined?q.expected:setLayout.plan(actual),notes=[];
    const canonicalActual=actual===undefined?q.desired:canonical(actual,run);
    if(!same(q.desired,canonicalActual))notes.push({kind:'scope'});
    const roles=[];
    for(const [name,before] of Object.entries(q.source.marks)){
      const after=run.marks[name];
      if(!after){notes.push({kind:'missingRole',role:name});continue;}
      if(after.scale<=0||!near(before.scale,after.scale)||before.on!==after.on)
        notes.push({kind:'scaleOrSupport',role:name});
      const normalYaw=heading(before.headingDeg,q.frame);
      if(!near(norm(after.headingDeg-normalYaw+180)-180,0))
        notes.push({kind:'heading',role:name});
      let maxCornerM=0;
      for(const x of ['min','max'])for(const y of ['min','max'])for(const z of ['min','max']){
        const candidate=point(after,[after.box[x==='min'?'max':'min'][0],after.box[y][1],after.box[z][2]]);
        const target=reflect(point(before,[before.box[x][0],before.box[y][1],before.box[z][2]]),q.frame);
        maxCornerM=Math.max(maxCornerM,distance(candidate,target));
      }
      const pivotShiftM=distance(after.pos,reflect(before.pos,q.frame)),choice=q.replacement[before.asset];
      roles.push({name,mode:choice.mode,pivot:choice.pivot,pivotShiftM,maxCornerM,
        model:after.model??null,source:after.source});
      if(maxCornerM>q.tolM+EPS)notes.push({kind:'cornerDrift',role:name,maxCornerM,tolM:q.tolM});
    }
    if(!run.ok)notes.push({kind:'layout',first:run.conflicts[0],count:run.conflictCount});
    return {...evidence,state:notes.length?'blocked':'checked',issues:notes,roles,plane:q.plane,
      conflicts:run.conflicts,conflictCount:run.conflictCount,replacedWorldMasks:q.fixed};
  }

  function plan(layout,o){
    const q=build(layout,o);
    if(q.stop)return q.stop;
    const r=review(q);
    return {...r,state:r.state==='checked'?'mirrored':'blocked',spec:r.state==='checked'?q.desired:null};
  }
  return {globals:{setMirror:{plan,check:(original,brief,proposed)=>{
    need(dict(proposed),'check needs a supplied proposed layout');
    return review(build(original,brief),proposed);
  }}}};
}
