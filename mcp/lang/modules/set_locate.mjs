// Locate authored scenery patterns in supplied rows. No runtime identity,
// observation collection, game connection, or mutating action.
import {isProxy} from 'node:util/types';
import {hex,modelKey} from '../../natives.mjs';
import {install as layoutInstall} from './set_layout.mjs';

const tags=['scenic motif','anonymous survey','landmark correspondence','layout registration','repeat ambiguity','offline'];
const sample='const box={min:[-.09,-.08,0],max:[.11,.1,.4]};const s={anchors:{deck:{pos:[0,0,0]}},assets:{stock:{model:"ceramic",source:"model",box}},props:{west:{asset:"stock",anchor:"deck",offset:[0,0,0]},east:{asset:"stock",anchor:"deck",offset:[2,0,0]},north:{asset:"stock",anchor:"deck",offset:[0,1.3,0]},seal:{asset:"stock",anchor:"deck",offset:[2.4,1.7,.32]}}};const b={anchor:"deck",fit:["west","east","north"],witness:["seal"]};const q={sample:"rehearsal",rows:[[0,0,0],[2,0,0],[0,1.3,0],[2.4,1.7,.32]].map(([x,y,z],i)=>({id:"row"+i,model:"ceramic",box,pos:[30-y,20+x,4+z],yawDeg:90,scale:1}))};';
export const api=[
  {name:'setLocate.plan',sig:'setLocate.plan(layout,{anchor,fit,witness,yawPeriodDeg?,limits?},{sample,rows})',tags,
    returns:'{state:"matched"|"ambiguous"|"notLocated"|"inconclusive"|"blocked",match,scope,stats,executed:false,visualConfirmed:null}',
    summary:'Offline. Discover unlabelled correspondences for a supplied upright set motif with repeated stock. Fit proper yaw+translation using only fit roles; require disjoint withheld roles with matching model box, scale, pose and heading. Reject indistinguishable copies or incomplete search. No live identity, environment or clearance claims.',
    example:sample+'return setLocate.plan(s,b,q);'},
  {name:'setLocate.rebase',sig:'setLocate.rebase(layout,brief,survey,{worldKeepOut?}={})',tags,
    returns:'{state:"drafted"|"blocked"|search status,match,spec,conflicts,visualConfirmed:null}',
    summary:'Offline. Re-run the complete supplied motif search and rebase the author layout only at a unique matched anchor. Replace world-fixed keep-outs explicitly and revalidate the modeled layout. This is a draft placement reference, never a request to build over or touch observed objects.',
    example:sample+'return setLocate.rebase(s,b,q);'},
];
const E=1e-8, RAD=Math.PI/180;
const offline={source:'supplied',executed:false,visualConfirmed:null,worldClearance:null};
const dict=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const own=(o,k)=>Object.hasOwn(o,k);
const finite=(x,l,h)=>Number.isFinite(x)&&x>=l&&x<=h;
const tag=x=>typeof x==='string'&&/^[a-zA-Z][\w-]{0,31}$/.test(x)&&!(x in Object.prototype)&&x!=='then';
const label=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,63}$/.test(x);
const vec=(x,k,cap)=>Array.isArray(x)&&x.length===k&&x.every(y=>finite(y,-cap,cap));
const norm=x=>Math.hypot(...x);
const flat=(x)=>Math.hypot(x[0],x[1]);
const add=(a,b)=>a.map((v,k)=>v+b[k]);
const sub=(a,b)=>a.map((v,k)=>v-b[k]);
const distance=(a,b)=>norm(sub(a,b));
const yaw=x=>((x%360)+360)%360;
const wrap=(x,p)=>((x+p/2)%p+p)%p-p/2;
const model=x=>/^0x/i.test(x)?(/^0x[\da-f]{1,16}$/i.test(x)&&BigInt(x)!==0n?hex(x):null):
  (/^[\w-]{1,128}$/.test(x)?hex(modelKey(x)):null);
const shapeDiff=(a,b)=>Math.max(...Object.keys(a).flatMap(k=>a[k].map((x,i)=>Math.abs(x-b[k][i]))));
const cross=(a,b)=>a[0]*b[1]-a[1]*b[0];
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1];
const spin=([x,y,z],h)=>[h.c*x-h.s*y,h.s*x+h.c*y,z];
const tform=(p,h)=>add(spin(p,h),h.at);
const span=(a,b)=>flat(sub(a,b));
const result=(state,x={})=>({...offline,state,...x});
const stop=(state,reason,x={})=>result(state,{match:null,reason,...x});
const lex=(a,b)=>a<b?-1:a>b?1:0;

function read(input,need){
  let limit=19000;
  function one(x,depth){
    need(--limit>0&&depth<=14,'bounded acyclic input required');
    if(x===null||['number','string','boolean','undefined'].includes(typeof x))return x;
    need(typeof x==='object'&&!isProxy(x),'expected only plain data');
    const arr=Array.isArray(x), proto=Object.getPrototypeOf(x);
    need(arr||proto===null||(!isProxy(proto)&&Object.getPrototypeOf(proto)===null),'expected a plain record');
    const keys=Reflect.ownKeys(x);
    if(arr)need(keys.pop()==='length'&&keys.length===x.length&&x.length<=96,'dense bounded array required');
    const out=arr?[]:Object.create(null);
    for(const [i,k] of keys.entries()){
      const d=Object.getOwnPropertyDescriptor(x,k);
      need(typeof k==='string'&&k.length<=64&&(!arr||k===String(i))&&d.enumerable&&'value' in d,'expected own data, not getters');
      out[k]=one(d.value,depth+1);
    }
    return out;
  }
  return one(input,0);
}

function spanWidth(rows){
  let longest=0,width=0;
  for(let i=0;i<rows.length;i++)for(let j=i+1;j<rows.length;j++){
    const a=rows[i].pos,b=rows[j].pos,L=span(a,b);
    longest=Math.max(longest,L);
    for(let k=j+1;k<rows.length;k++){
      const c=rows[k].pos, base=Math.max(L,span(a,c),span(b,c));
      if(base>E)width=Math.max(width,Math.abs(cross(sub(b,a),sub(c,a)))/base);
    }
  }
  return {longest,width};
}
function mean(p){
  return p[0].map((v,k)=>v+p.reduce((s,x)=>s+x[k]-v,0)/p.length);
}
function fitYaw(s,picked){
  const from=mean(s.map(a=>a.pos)), to=mean(s.map(a=>picked.get(a.role).pos));
  let x=0,y=0;
  for(const a of s){
    const u=sub(a.pos,from), v=sub(picked.get(a.role).pos,to);
    x+=dot(u,v);y+=cross(u,v);
  }
  const d=Math.hypot(x,y);
  if(d<E)return null;
  const h={c:x/d,s:y/d,turnDeg:Math.atan2(y,x)/RAD};
  return {...h,at:sub(to,spin(from,h))};
}
function error(a,r,h){
  return {row:r.id,posM:distance(tform(a.pos,h),r.pos),
    yawDeg:Math.abs(wrap(r.yawDeg-a.headingDeg-h.turnDeg,a.period)),
    scale:Math.abs(r.scale-a.scale),boundsM:shapeDiff(a.box,r.box)};
}
function good(e,dist,yaw){
  return e.posM<=dist+E&&e.yawDeg<=yaw+E;
}

export function install({GtaError}){
  const layout=layoutInstall({GtaError}).globals.setLayout;
  const need=(x,why)=>{if(!x)throw new GtaError('setLocate: '+why);};
  const fields=(o,ks,label)=>need(dict(o)&&Object.keys(o).every(k=>ks.includes(k)),'invalid '+label+' fields');
  function search(authored,args,packet){
    const source=read(authored,need), brief=read(args,need), survey=read(packet,need);
    fields(brief,['anchor','fit','witness','yawPeriodDeg','limits'],'brief');
    fields(survey,['sample','rows'],'survey');
    const {anchor,fit,witness,yawPeriodDeg={},limits={}}=brief;
    fields(limits,['fitM','witnessM','yawDeg','scale','boxM','maxWork'],'limits');
    const {fitM=.06,witnessM=.09,yawDeg=5,scale=.035,boxM=.015,maxWork=8192}=limits;
    need(finite(fitM,.001,.3)&&finite(witnessM,.001,.5)&&finite(yawDeg,.1,20)&&finite(scale,.0001,.15)&&
      finite(boxM,.0001,.1)&&Number.isInteger(maxWork)&&finite(maxWork,1,50000),'invalid thresholds or work budget');
    const draft=layout.plan(source);
    need(typeof anchor==='string'&&own(draft.anchors,anchor),'choose a named source layout anchor');
    const {pos:sourceAnchor,yawDeg:sourceYaw}=draft.anchors[anchor];
    need(Array.isArray(fit)&&finite(fit.length,3,8)&&Array.isArray(witness)&&finite(witness.length,1,4),'need 3–8 fitting and 1–4 withheld roles');
    const all=[...fit,...witness];
    need(all.every(k=>tag(k)&&own(draft.marks,k))&&new Set(all).size===all.length,'role names must be distinct authored props');
    fields(yawPeriodDeg,all,'yawPeriodDeg');
    const roles=all.map(role=>{
      const r=draft.marks[role], group=source.assets[r.asset];
      need(r.source==='model'&&typeof r.model==='string','matching roles require explicit model geometry, not estimates/placeholders: '+role);
      const period=yawPeriodDeg[role]??360;
      need([90,180,360].includes(period),'yaw period must be 90, 180 or 360 degrees for '+role);
      const {min,max}=group.box;
      return {role,pos:sub(r.pos,sourceAnchor),headingDeg:r.headingDeg,model:model(r.model),period,scale:r.scale,box:{min,max}};
    });
    need(label(survey.sample)&&Array.isArray(survey.rows)&&survey.rows.length<=64,'supply a named sample and at most 64 rows');
    const seen=new Set(), rows=survey.rows.map(q=>{
      fields(q,['id','model','box','pos','yawDeg','scale'],'survey row');
      need(label(q.id)&&!seen.has(q.id.toLowerCase()),'row IDs must be unique (case-insensitive)');
      seen.add(q.id.toLowerCase());
      fields(q.box,['min','max'],'survey box '+q.id);
      need(typeof q.model==='string'&&model(q.model)!==null&&vec(q.pos,3,100000)&&finite(q.scale,.01,1.99)&&
        finite(q.yawDeg,-100000,100000)&&vec(q.box.min,3,500)&&vec(q.box.max,3,500)&&q.box.min.every((v,k)=>q.box.max[k]-v>=.001),
        'invalid upright row '+q.id+' model, unscaled box, scale or pose');
      return {...q,model:model(q.model)};
    }).sort((a,b)=>lex(a.id,b.id));
    const scope={sample:survey.sample,rows:rows.length};
    if(!draft.ok)return stop('blocked','sourceGeometry',{scope,conflicts:draft.conflicts});
    const training=roles.slice(0,fit.length), held=roles.slice(fit.length), geometry=spanWidth(training);
    const minimumWidth=Math.max(.2,4*fitM), minimumBaseline=Math.max(.65,6*fitM);
    if(geometry.width<minimumWidth-E||geometry.longest<minimumBaseline-E)
      return stop('blocked','weakFitGeometry',{scope,geometry,minimumWidth,minimumBaseline});
    const witnessSeparation=Math.max(.15,2*witnessM);
    for(const [i,h] of held.entries())if([...training,...held.slice(0,i)].some(a=>span(a.pos,h.pos)<witnessSeparation-E))
      return stop('blocked','nonIndependentWitness',{scope,role:h.role,witnessSeparation});
    const options=new Map(roles.map(a=>[a.role,rows.filter(r=>r.model===a.model&&
      Math.abs(r.scale-a.scale)<=scale+E&&shapeDiff(a.box,r.box)<=boxM+E)]));
    const empty=roles.filter(a=>options.get(a.role).length===0).map(a=>a.role);
    if(empty.length)return stop('notLocated','missingStock',{scope,empty});
    const pairs=training.flatMap((a,i)=>training.slice(i+1).map(b=>({a,b,L:span(a.pos,b.pos),
      pairs:options.get(a.role).length*options.get(b.role).length})))
      .filter(x=>x.L>=minimumBaseline-E).sort((a,b)=>a.pairs-b.pairs||b.L-a.L);
    const {a,b,L}=pairs[0], delta=sub(b.pos,a.pos);
    const stats={work:0,seed:[a.role,b.role],viableSeeds:0,fitAssignments:0,witnessRejected:0,maxWork};
    const picks=new Map(), used=new Set(), approved=[];
    let exhausted=false;
    const complete=()=>approved.length<2&&!exhausted;
    const spend=()=>{
      if(stats.work>=maxWork){exhausted=true;return false;}
      stats.work++;return true;
    };
    const seenMatches=new Set();
    function addMatch(h,fitRows,heldRows){
      const ids=[...fitRows,...heldRows].map(([,r])=>r.row), code=JSON.stringify(ids);
      if(seenMatches.has(code))return;
      seenMatches.add(code);
      approved.push({anchor,at:h.at,yawDeg:yaw(sourceYaw+h.turnDeg),turnDeg:h.turnDeg,
        fit:Object.fromEntries(fitRows),witness:Object.fromEntries(heldRows),
        fitRmsM:Math.sqrt(fitRows.reduce((s,[,r])=>s+r.posM**2,0)/fitRows.length)});
    }
    function independent(h,fitRows){
      const w=held.map(a=>[a,options.get(a.role).map(r=>[r,error(a,r,h)])
        .filter(([r,e])=>!used.has(r.id)&&good(e,witnessM,yawDeg))]);
      if(w.some(([,choices])=>choices.length===0)){stats.witnessRejected++;return;}
      const collected=new Map();
      function check(i){
        if(!complete()||!spend())return;
        if(i===w.length){addMatch(h,fitRows,held.map(a=>[a.role,collected.get(a.role)]));return;}
        const [role,choices]=w[i];
        for(const [row,e] of choices)if(!used.has(row.id)){
          used.add(row.id);collected.set(role.role,e);
          check(i+1);
          used.delete(row.id);collected.delete(role.role);
          if(!complete())break;
        }
      }
      check(0);
    }
    // Any assignment accepted after least squares is within fitM at each
    // anchor. The pair difference has at most 2*fitM perturbation. Its
    // bearing deviates at most asin(2*fitM/L) from that final yaw. Use
    // that angle plus two endpoint errors to build conservative seed gates.
    const deltaAngle=Math.asin(Math.min(1,(2*(fitM+E))/L));
    const rayFactor=2*Math.sin(deltaAngle/2);
    function implied(a,b,p,q){
      return Math.abs(span(a.pos,b.pos)-span(p.pos,q.pos))<=2*(fitM+E)&&
        Math.abs((a.pos[2]-b.pos[2])-(p.pos[2]-q.pos[2]))<=2*(fitM+E);
    }
    outer: for(const A of options.get(a.role))for(const B of options.get(b.role)){
      if(!complete()||!spend())break outer;
      if(A.id===B.id||!implied(a,b,A,B))continue;
      const right=sub(B.pos,A.pos), z=Math.atan2(cross(delta,right),dot(delta,right));
      const seed={c:Math.cos(z),s:Math.sin(z),turnDeg:z/RAD};
      seed.at=sub(A.pos,spin(a.pos,seed));
      const lists=training.filter(x=>x!==a&&x!==b).map(x=>{
        const slack=2*(fitM+E)+rayFactor*span(a.pos,x.pos), point=tform(x.pos,seed);
        return [x,options.get(x.role).filter(r=>r.id!==A.id&&r.id!==B.id&&distance(point,r.pos)<=slack+E)];
      }).sort((a,b)=>a[1].length-b[1].length||lex(a[0].role,b[0].role));
      if(lists.some(([,p])=>p.length===0))continue;
      stats.viableSeeds++;
      picks.set(a.role,A);picks.set(b.role,B);used.add(A.id);used.add(B.id);
      function assign(i){
        if(!complete()||!spend())return;
        if(i===lists.length){
          stats.fitAssignments++;
          const h=fitYaw(training,picks);
          if(!h)return;
          const values=training.map(a=>[a.role,error(a,picks.get(a.role),h)]);
          if(values.every(([,e])=>good(e,fitM,yawDeg)))independent(h,values);
          return;
        }
        const [x,list]=lists[i];
        for(const row of list)if(!used.has(row.id)&&training.every(t=>!picks.has(t.role)||implied(t,x,picks.get(t.role),row))){
          picks.set(x.role,row);used.add(row.id);
          assign(i+1);
          picks.delete(x.role);used.delete(row.id);
          if(!complete())break;
        }
      }
      assign(0);
      picks.clear();used.clear();
    }
    const info={scope,stats:{...stats,searchComplete:!exhausted&&approved.length<2}};
    if(approved.length>=2)return stop('ambiguous','multipleCorrespondences',{...info,examples:approved});
    if(exhausted)return stop('inconclusive','searchBudget',{...info,candidateCount:approved.length});
    if(approved.length===0)return stop('notLocated','noWitnessedCorrespondence',info);
    return result('matched',{...info,match:approved[0]});
  }
  function rebase(authored,brief,survey,options={}){
    const o=read(options,need);
    fields(o,['worldKeepOut'],'rebase options');
    const p=search(authored,brief,survey);
    if(p.state!=='matched')return {...p,spec:null};
    const {anchor,at,yawDeg}=p.match;
    if(!vec(at,3,100000))return {...p,state:'blocked',spec:null,reason:'anchorRange'};
    const source=read(authored,need);
    const next=layout.rebase(source,{anchor,at,yawDeg,worldKeepOut:o.worldKeepOut});
    if(!next.plan.ok)return {...p,state:'blocked',spec:null,reason:'destinationGeometry',
      conflicts:next.plan.conflicts,conflictCount:next.plan.conflictCount};
    return {...p,state:'drafted',spec:next.spec};
  }
  return {globals:{setLocate:{plan:search,rebase}}};
}
