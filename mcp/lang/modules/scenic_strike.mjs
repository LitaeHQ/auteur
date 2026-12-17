// Plan a complete reversible virtual set strike. Each removal is a leaf
// transfer into an authored slot. No machinery, actors, game or real loads.
import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';
import {install as makeLayout} from './set_layout.mjs';
import {install as makeLift} from './lift_stage.mjs';
import {install as makeProxy} from './proxy_glb.mjs';

const format='auteur.scenic-strike/1';
const tags=['virtual set teardown','slot assignment','support dependency','reversible staging','editable proxy','offline'];
const demo='const b={min:[-.55,-.5,0],max:[.55,.5,.75]}; const s={anchors:{deck:{pos:[0,0,0]}},assets:{plinth:{model:"plinth",source:"model",box:b},case:{model:"case",source:"model",box:{min:[-.25,-.2,0],max:[.25,.2,.45]}}},props:{left:{asset:"plinth",anchor:"deck",offset:[-2,0,0]},right:{asset:"plinth",anchor:"deck",offset:[2,0,0]},display:{asset:"case",anchor:"deck",offset:[-2,0,0],on:"left"}}}; const q={anchor:"deck",volume:{min:[-3,-2,0],max:[3,2,2.4]},items:{display:{slots:["rack"]}},slots:{rack:{support:"right",at:[2,0]}}};';
export const api=[
  {name:'scenicStrike.plan',sig:'scenicStrike.plan(layout,{anchor,volume,items,slots,clearanceM?,travelMps?,pauseS?,turnaroundS?,maxStates?,maxTrials?,maxBands?})',tags,
    returns:'{state,reason?,assignments?,sequence?,stats,sha256?,visualConfirmed:null,runtime:"blocked"}',
    summary:'Offline. Assign authored display pieces to offered parking slots and find a reversible, support-safe extraction order. Independently validate each whole-scene LiftStage transition with the actual changing occupancy. No game calls.',
    example:demo+'return scenicStrike.plan(s,q);'},
  {name:'scenicStrike.step',sig:'scenicStrike.step(original,index)',tags,
    returns:'{role,slot,beforeSha256,afterSha256,path,reverse,transferSha256,runtime:"blocked"}',
    summary:'Offline. Read one zero-based verified leaf extraction and inverse path, without expanding the entire transfer evidence in chat.',
    example:demo+'const p=scenicStrike.plan(s,q);return scenicStrike.step(p,0);'},
  {name:'scenicStrike.handoff',sig:'scenicStrike.handoff(original)',tags,
    returns:'auteur.scenic-strike/1 authored whole-scene handoff',
    summary:'Offline. Export exact successive layout/transfer evidence, authored parking result and one editable forward/hold/inverse proxy. Does not stage, record or build a game scene.',
    example:demo+'return scenicStrike.handoff(scenicStrike.plan(s,q));'},
  {name:'scenicStrike.check',sig:'scenicStrike.check(layout,brief,handoff)',tags,
    returns:'{state:"checked"|"blocked",reason?,direction?,step?,sha256?,visualConfirmed:null}',
    summary:'Offline. Independently replay the saved order and named slot assignments, forward placement/paths and exact reverse snapshot chain plus proxy bytes.',
    example:demo+'const p=scenicStrike.plan(s,q);return scenicStrike.check(s,q,scenicStrike.handoff(p));'},
];
const E=1e-8,R=Math.PI/180;
const evidence={source:'supplied-model',runtime:'blocked',executed:false,visualConfirmed:null,worldClearance:null,physicalSupport:null};
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x), own=(x,k)=>Object.hasOwn(x,k);
const finite=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b, int=(x,a,b)=>Number.isInteger(x)&&finite(x,a,b);
const id=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,30}$/i.test(x)&&!(x in Object.prototype)&&x!=='then'&&x!=='prototype';
const vec=(x,k,a,b)=>Array.isArray(x)&&x.length===k&&x.every(y=>finite(y,a,b));
const sub=(a,b)=>a.map((v,k)=>v-b[k]), d=(a,b)=>Math.hypot(...sub(a,b));
const spin=([x,y,z],a)=>[x*Math.cos(a*R)-y*Math.sin(a*R),x*Math.sin(a*R)+y*Math.cos(a*R),z];
const wrap=x=>(x%360+360)%360, close=(a,b)=>d(a,b)<=E;
const stable=x=>Array.isArray(x)?x.map(stable):obj(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
const fingerprint=x=>createHash('sha256').update(JSON.stringify(stable(x))).digest('hex');
const hash=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
const clone=x=>JSON.parse(JSON.stringify(x));
const compareName=(a,b)=>a<b?-1:a>b?1:0;
const result=(state,x={})=>({...evidence,state,...x});
function data(raw,need){
  let nodes=185000,chars=950000;
  function one(x,depth){
    need(--nodes>=0&&depth<=27,'bounded acyclic input required');
    if(x===null||typeof x==='boolean'||Number.isFinite(x))return x;
    if(typeof x==='string'){need(x.length<=180&&(chars-=x.length)>=0,'text budget exceeded');return x;}
    need(typeof x==='object'&&!isProxy(x),'expected only inert JSON');
    const arr=Array.isArray(x),proto=Object.getPrototypeOf(x),keys=Reflect.ownKeys(x);
    need(arr||proto===null||(!isProxy(proto)&&Object.getPrototypeOf(proto)===null),'expected a plain record');
    if(arr)need(keys.pop()==='length'&&keys.length===x.length&&x.length<=128,'bounded dense array required');
    const out=arr?[]:Object.create(null);
    for(const [i,k] of keys.entries()){
      const q=Object.getOwnPropertyDescriptor(x,k);
      need(typeof k==='string'&&k.length<=64&&(chars-=k.length)>=0&&(!arr||k===String(i))&&
        q.enumerable&&own(q,'value'),'expected own data, not getters');
      out[k]=one(q.value,depth+1);
    }
    return out;
  }
  return stable(one(raw,0));
}

export function install({GtaError}){
  const L=makeLayout({GtaError}).globals.setLayout,T=makeLift({GtaError}).globals.liftStage,
    E3=makeProxy({GtaError}),P=E3.globals.proxyGlb,H=new WeakMap();
  const need=(x,msg)=>{if(!x)throw new GtaError('scenicStrike: '+msg);};
  const fields=(o,ks,label)=>need(obj(o)&&Object.keys(o).every(k=>ks.includes(k)),'unexpected '+label+' fields');
  function keys(x,min,max,what){
    const l=obj(x)?Object.keys(x):[];
    need(obj(x)&&int(l.length,min,max)&&l.every(id)&&new Set(l.map(k=>k.toLowerCase())).size===l.length,
      'need '+min+'–'+max+' distinct '+what+' names');
    return l;
  }
  function bind(raw,r){
    const layout=data(raw,need),b=data(r,need), old=L.plan(layout);
    fields(b,['anchor','volume','items','slots','clearanceM','travelMps','pauseS','turnaroundS','maxStates','maxTrials','maxBands'],'strike');
    const {anchor,volume,items,slots,travelMps=.85,pauseS=.25,turnaroundS=.75,maxStates=96,maxTrials=175,maxBands=44}=b;
    fields(volume,['min','max'],'volume');
    need(id(anchor)&&own(old.anchors,anchor)&&vec(volume.min,3,-500,500)&&vec(volume.max,3,-500,500)&&
      volume.max.every((v,k)=>v>volume.min[k]+.03)&&finite(travelMps,.1,8)&&finite(pauseS,.05,8)&&finite(turnaroundS,.05,8)&&
      int(maxStates,1,300)&&int(maxTrials,1,500)&&int(maxBands,1,80),'invalid stage bounds or search and clock limits');
    const pad=b.clearanceM??Math.max(.02,old.clearanceM);
    need(finite(pad,Math.max(old.clearanceM,.001),2),'clearance cannot weaken original layout');
    if(!old.ok)return {stop:result('blocked',{reason:'sourceLayout',conflicts:old.conflicts})};
    const names=keys(items,1,6,'item'), bays=keys(slots,names.length,9,'slot'), ready={};
    if(Object.keys(old.marks).length>16)return {stop:result('inconclusive',{reason:'proxyGeometryCapacity'})};
    for(const name of names){
      const x=items[name];fields(x,['slots','after'],name+' item');
      const q=x.after??[];
      need(own(old.marks,name)&&Array.isArray(x.slots)&&x.slots.length>=1&&x.slots.length<=bays.length&&
        new Set(x.slots).size===x.slots.length&&x.slots.every(k=>bays.includes(k))&&Array.isArray(q)&&
        q.length<=names.length-1&&new Set(q).size===q.length&&q.every(k=>k!==name&&names.includes(k)),'invalid slot offers or finite after prerequisites for '+name);
      if(old.marks[name].on===undefined)return {stop:result('blocked',{reason:'itemNotOnAuthoredSupport',role:name})};
      ready[name]=new Set(q);
    }
    for(const mark of Object.keys(old.marks)){
      let parent=old.marks[mark].on;
      while(parent!==undefined){
        if(names.includes(parent)){
          if(!names.includes(mark))return {stop:result('blocked',{reason:'unassignedSupportedDescendant',role:parent,descendant:mark})};
          ready[parent].add(mark);
        }
        parent=old.marks[parent].on;
      }
    }
    for(const [name,q] of Object.entries(slots)){
      fields(q,['support','at','insetM'],name+' slot');
      need(id(q.support)&&own(old.marks,q.support)&&vec(q.at,2,-500,500)&&(q.insetM===undefined||finite(q.insetM,0,5)),
        'slot needs an exact modeled support and stage XY');
      if(names.includes(q.support))return {stop:result('blocked',{reason:'slotSupportIsBeingStruck',slot:name,support:q.support})};
    }
    for(let i=0;i<bays.length;i++)for(let j=i+1;j<bays.length;j++){
      const a=slots[bays[i]],z=slots[bays[j]];
      if(a.support===z.support&&close(a.at,z.at))return {stop:result('blocked',{reason:'aliasedParkingSlots',slots:[bays[i],bays[j]]})};
    }
    const seen=new Set();
    while(seen.size<names.length){
      const n=names.find(k=>!seen.has(k)&&[...ready[k]].every(x=>seen.has(x)));
      if(n===undefined)return {stop:result('blocked',{reason:'supportOrRequiredOrderCycle',roles:names.filter(k=>!seen.has(k))})};
      seen.add(n);
    }
    const frame=old.anchors[anchor],local=p=>spin(sub(p,frame.pos),-frame.yawDeg);
    return {layout,b,old,anchor,volume,items,slots,names,bays,ready,pad,travelMps,pauseS,turnaroundS,maxStates,maxTrials,maxBands,
      frame,local,inputSha256:fingerprint({layout,brief:b})};
  }

  const briefFor=(c,name,s)=>({anchor:c.anchor,role:name,volume:c.volume,to:c.slots[s],clearanceM:c.pad,travelMps:c.travelMps,
    holdS:.1,maxBands:c.maxBands});
  function leaf(l,name){return !Object.values(l.props).some(x=>x.on===name);}
  function search(c){
    const stats={states:0,trials:0,backtracks:0,localInconclusive:0}, tried=[], memo=new Set();
    let cutoff=null;
    function walk(layout,done,used,all){
      if(done.size===c.names.length)return all;
      if(stats.states>=c.maxStates){cutoff='stateBudget';return null;}
      const stamp=fingerprint([layout,[...done].sort(),[...used].sort()]);
      if(memo.has(stamp))return null;
      memo.add(stamp);stats.states++;
      // A candidate may have one plausible slot or an impending
      // dependency. Try it first, but backtrack both assignment and order.
      const options=c.names.filter(k=>!done.has(k)&&[...c.ready[k]].every(q=>done.has(q))&&leaf(layout,k))
        .map(name=>({name,slots:c.items[name].slots.filter(q=>!used.has(q))}))
        .sort((a,b)=>a.slots.length-b.slots.length||compareName(a.name,b.name));
      if(options.some(o=>o.slots.length===0)){
        stats.backtracks++;return null;
      }
      for(const row of options)for(const slot of row.slots){
        if(stats.trials>=c.maxTrials){cutoff='transferBudget';return null;}
        stats.trials++;
        const p=T.plan(layout,briefFor(c,row.name,slot));
        if(p.state!=='planned'){
          if(p.state==='inconclusive')stats.localInconclusive++;
          if(tried.length<18)tried.push({role:row.name,slot,state:p.state,reason:p.reason,
            first:p.attempts?.[0]?.obstruction??p.conflicts?.[0]??null});
          continue;
        }
        const t=T.handoff(p);
        if(t.movedRoles.length!==1||t.movedRoles[0]!==row.name)throw new GtaError('scenicStrike: leaf path unexpectedly carried another role');
        if(t.path.length>13){stats.localInconclusive++;continue;}
        const edge={role:row.name,slot,beforeSha256:fingerprint(layout),afterSha256:fingerprint(t.destination),transfer:t};
        const found=walk(t.destination,new Set([...done,row.name]),new Set([...used,slot]),[...all,edge]);
        if(found)return found;
        if(cutoff)return null;
      }
      stats.backtracks++;
      return null;
    }
    return {operations:walk(c.layout,new Set(),new Set(),[]),stats,tried,cutoff};
  }
  function replay(c,ops){
    if(!Array.isArray(ops)||ops.length!==c.names.length)return {fail:{reason:'operationCountChanged'}};
    const done=new Set(),used=new Set(),chain=[c.layout],inverse=[];
    let before=c.layout;
    for(const [i,o] of ops.entries()){
      if(!obj(o)||!c.names.includes(o.role)||done.has(o.role)||!c.items[o.role].slots.includes(o.slot)||
        used.has(o.slot)||![...c.ready[o.role]].every(k=>done.has(k))||!leaf(before,o.role))
        return {fail:{reason:'unofferedOrNonLeafMove',step:i,direction:'forward'}};
      if(o.beforeSha256!==fingerprint(before))return {fail:{reason:'forwardSnapshotChanged',step:i,direction:'forward'}};
      const h=o.transfer;
      if(!obj(h)||!hash(h.sha256)||!Array.isArray(h.path)||!int(h.path.length,4,13)||
        !Array.isArray(h.movedRoles)||h.movedRoles.length!==1||h.movedRoles[0]!==o.role)
        return {fail:{reason:'invalidLeafTransfer',step:i,direction:'forward'}};
      const t=T.check(before,briefFor(c,o.role,o.slot),h);
      if(t.state!=='checked')return {fail:{reason:'leafTransferDoesNotReplay',step:i,direction:'forward',
        detail:t.reason,obstruction:t.obstruction??null}};
      if(o.afterSha256!==fingerprint(h.destination))return {fail:{reason:'destinationSnapshotChanged',step:i,direction:'forward'}};
      before=h.destination;chain.push(before);done.add(o.role);used.add(o.slot);
    }
    let parked=before;
    for(let i=ops.length-1;i>=0;i--){
      const o=ops[i],h=o.transfer,source=chain[i];
      if(fingerprint(parked)!==o.afterSha256)return {fail:{reason:'inverseSnapshotChanged',step:i,direction:'reverse'}};
      // LiftStage checks the literal saved reverse against static solids
      // and the new contact. Its exact source/destination hashes prove
      // that this is the same occupancy now that later leaves are back.
      const t=T.check(source,briefFor(c,o.role,o.slot),h);
      if(t.state!=='checked'||t.reverse!=='checked')return {fail:{reason:'inverseTransferDoesNotReplay',step:i,direction:'reverse',detail:t.reason??null}};
      if(fingerprint(source)!==o.beforeSha256)return {fail:{reason:'inverseSourceChanged',step:i,direction:'reverse'}};
      inverse.push({role:o.role,slot:o.slot,fromSha256:o.afterSha256,toSha256:o.beforeSha256,
        transferSha256:h.sha256,path:h.reverse});
      parked=source;
    }
    if(fingerprint(parked)!==fingerprint(c.layout))return {fail:{reason:'originalSetNotRestored'}};
    return {destination:before,inverse};
  }
  function animation(c,ops,inverse){
    const tracks={},assets={},byShape=new Map(),fixed=[];
    for(const [name,m] of Object.entries(c.old.marks)){
      const box={min:m.box.min,max:m.box.max,colour:c.names.includes(name)?'#e0ad5b':'#718da5'},token=fingerprint(box);
      if(!vec(box.min,3,-100,100)||!vec(box.max,3,-100,100)||box.min.some((v,i)=>box.max[i]-v<.001))
        return {fail:'proxyGeometryOutsideEncoderRange'};
      if(!byShape.has(token)){
        const key='shape'+(byShape.size+1);byShape.set(token,key);assets[key]=box;
      }
      const value={id:name,asset:byShape.get(token),keys:[{atS:0,pos:c.local(m.pos),rotDeg:[0,0,wrap(m.headingDeg-c.frame.yawDeg)]}]};
      if(c.names.includes(name))tracks[name]=value;else fixed.push(value);
    }
    let at=0;const timeline=[];
    const hold=(duration)=>{const t=Math.fround(at+duration);if(t<=at||t>179.5)return false;at=t;return true;};
    function key(track,pos){
      const last=track.keys.at(-1);
      if(close(pos,last.pos)&&last.atS===at)return true;
      if(last.atS>=at||track.keys.length>=32)return false;
      track.keys.push({pos,atS:at,rotDeg:last.rotDeg});return true;
    }
    function run(action,dir,path){
      const track=tracks[action.role],start=at;
      if(!close(path[0],track.keys.at(-1).pos)||!key(track,path[0]))return false;
      for(let i=1;i<path.length;i++){
        if(!hold(d(path[i],path[i-1])/c.travelMps)||!key(track,path[i]))return false;
      }
      timeline.push({role:action.role,slot:action.slot,direction:dir,atS:start,endS:at});
      return true;
    }
    for(let i=0;i<ops.length;i++)if(!run(ops[i],'park',ops[i].transfer.path)||i<ops.length-1&&!hold(c.pauseS))return {fail:'proxyTimelineBudget'};
    const parkedAtS=at;
    if(!hold(c.turnaroundS))return {fail:'proxyTimelineBudget'};
    const inverseAtS=at;
    for(let i=0;i<inverse.length;i++)if(!run(inverse[i],'restore',inverse[i].path)||i<inverse.length-1&&!hold(c.pauseS))return {fail:'proxyTimelineBudget'};
    for(const name of c.names){
      const track=tracks[name];
      if(!close(track.keys[0].pos,track.keys.at(-1).pos)||!key(track,track.keys[0].pos))return {fail:'proxyClosureOrKeyBudget'};
    }
    const scene={format:'auteur.proxy-scene/1',name:'Virtual scenic strike and restore',
      assets,props:[...fixed,...Object.values(tracks)].sort((a,b)=>compareName(a.id,b.id))};
    const p=P.plan(scene),bytes=E3.binary(p);
    return {bytes,scene,timeline,parkedAtS,inverseAtS,durationS:at};
  }
  function finish(c,operations){
    const r=replay(c,operations);if(r.fail)return r;
    const a=animation(c,operations,r.inverse);if(a.fail)return {fail:{reason:a.fail}};
    const payload={format,evidence,inputSha256:c.inputSha256,stage:{anchor:c.anchor,...c.frame},operations,inverse:r.inverse,
      assignments:Object.fromEntries(operations.map(({role,slot})=>[role,slot])),
      prerequisites:Object.fromEntries(c.names.map(role=>[role,[...c.ready[role]].sort()])),
      sourceSha256:fingerprint(c.layout),destination:r.destination,destinationSha256:fingerprint(r.destination),
      timeline:a.timeline,parkedAtS:a.parkedAtS,inverseAtS:a.inverseAtS,durationS:a.durationS,proxyScene:a.scene,
      proxySha256:createHash('sha256').update(a.bytes).digest('hex')};
    return {receipt:{...payload,sha256:fingerprint(payload)},bytes:a.bytes};
  }
  function plan(layout,brief){
    const c=bind(layout,brief);if(c.stop)return c.stop;
    const s=search(c);
    if(!s.operations)return result(s.cutoff||s.stats.localInconclusive?'inconclusive':'blocked',
      {reason:s.cutoff??(s.stats.localInconclusive?'localTransferSearchUnresolved':'noCompleteAssignmentAndOrder'),
        stats:s.stats,attempts:s.tried});
    const v=finish(c,s.operations);
    if(v.fail)return result('inconclusive',v.fail);
    const h=v.receipt,p=result('planned',{assignments:h.assignments,sequence:h.operations.map(x=>({role:x.role,slot:x.slot})),
      stats:s.stats,attempts:s.tried,sha256:h.sha256,proxySha256:h.proxySha256,durationS:h.durationS});
    H.set(p,v);return p;
  }
  function get(p){const v=H.get(p);need(!!v,'use the original scenicStrike.plan');return v;}
  function handoff(p){return clone(get(p).receipt);}
  function bytes(p){return Buffer.from(get(p).bytes);}
  function step(p,k){
    const h=get(p).receipt;
    need(int(k,0,h.operations.length-1),'unknown exact zero-based strike step');
    const o=h.operations[k];return clone({...evidence,role:o.role,slot:o.slot,beforeSha256:o.beforeSha256,afterSha256:o.afterSha256,
      transferSha256:o.transfer.sha256,path:o.transfer.path,reverse:o.transfer.reverse});
  }
  function check(layout,brief,raw){
    const h=data(raw,need);
    need(obj(h)&&h.format===format&&hash(h.sha256),'exact scenic strike receipt required');
    const {sha256,...payload}=h;
    if(fingerprint(payload)!==sha256)return result('blocked',{reason:'receiptChanged'});
    const c=bind(layout,brief);if(c.stop)return c.stop;
    if(c.inputSha256!==h.inputSha256)return result('blocked',{reason:'sourceChanged'});
    const v=finish(c,h.operations);
    if(v.fail)return result('blocked',v.fail);
    if(v.receipt.sha256!==sha256)return result('blocked',{reason:'receiptDoesNotReplay'});
    return result('checked',{sha256,proxySha256:h.proxySha256,forward:'checked',reverse:'checked',steps:h.operations.length});
  }
  return {globals:{scenicStrike:{plan,step,handoff,check}},bytes};
}
