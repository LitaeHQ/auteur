// Plan a small, discriminating evidence package; nothing here collects a
// read, resolves an actor, schedules a capture, or authorizes a live test.
import {isProxy} from 'node:util/types';

const tags=['acceptance evidence','choose checks','diagnostic controls','evidence budget','alternative explanations','verification plan'];
const example='const p=witnessSet.plan({durationMs:2300,wanted:"carry",rivals:["frozen","wrong"],familyLosses:1,budget:8,\n'+
  ' probes:[{id:"pose",family:"geometry",window:[750,1050],cost:3,kind:"number",error:.05,\n'+
  '    predicts:{carry:[.9,1.1],frozen:[0,.12],wrong:[0,.16]}},\n'+
  ' {id:"frame",family:"picture",window:[800,1150],cost:4,kind:"label",\n'+
  '    predicts:{carry:["correct-handoff"],frozen:["still"],wrong:["other-actor"]}},\n'+
  ' {id:"extra",family:"geometry",window:[1500,1650],cost:2,kind:"number",error:.05,\n'+
  '    predicts:{carry:[.7,.9],frozen:[0,.12],wrong:[.7,.9]}}]});';
const flags={source:'provided',executed:false,visualConfirmed:null,runtimeVerified:null,semanticVerdict:null};
export const api=[{
  name:'witnessSet.plan',tags,
  sig:'witnessSet.plan({durationMs,wanted,rivals,probes,familyLosses?,budget?,maxNodes?})',
  returns:'{state:"planned"|"blocked"|"inconclusive",picked?,coverage?,reason?,search,source,executed:false,runtimeVerified:null}',
  required:['state','search','source','runtimeVerified'],
  summary:'Offline. Pick minimum-cost scheduled read probes that separate the intended modeled outcome from every named rival after uncertainty. Require distinct authored families resilient to a missing family, and do not double-book an exclusive read resource. No collection or game calls. See docs/witness-set.md.',
  example:example+'\nreturn p',
},{
  name:'witnessSet.audit',tags,
  sig:'witnessSet.audit(originalPlan,reads:[{id,startMs,endMs,value}])',
  returns:'{state:"compatible"|"contradicted"|"inconclusive",reads,rivals,reason?,source,executed:false,runtimeVerified:null}',
  required:['state','reads','rivals','source','runtimeVerified'],
  summary:'Offline. Review later supplied read brackets from the original planned probes, eliminating a named rival only with an in-window observation compatible with the intended prediction and outside that rival. Missing, stale or unknown predictions do not eliminate anything. No provenance, clock or game proof.',
  example:example+'\nreturn p.state==="planned"?witnessSet.audit(p,[{id:"pose",startMs:820,endMs:860,value:1}]):p',
}];
export const checks=[{name:'witnessSet: plan two independent authored families, and lose one without pretending it was observed',
  code:example+'\nconst a=witnessSet.audit(p,[{id:"pose",startMs:820,endMs:860,value:1}]);return p.picked.length===2&&a.state==="compatible"&&a.reads.some(r=>r.state==="missing");'}];

const n=(x,lo,hi)=>Number.isFinite(x)&&x>=lo&&x<=hi;
const whole=(x,lo,hi)=>Number.isInteger(x)&&n(x,lo,hi);
const id=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,23}$/i.test(x)&&!(x in Object.prototype)&&x!=='then';
const list=(x,n,m)=>Array.isArray(x)&&x.length>=n&&x.length<=m;
const count=bits=>{
  let out=0;
  for(let b=bits;b;b&=b-1)out++;
  return out;
};
const EPS=1e-9;
const between=(a,b)=>a[0]<=b[1]&&b[0]<=a[1];
function separate(p,a,b) {
  if(a===null||b===null)return false;
  return p.kind==='number'?(a[1]+EPS<b[0]||b[1]+EPS<a[0]):a.every(k=>!b.includes(k));
}
function supports(p,pred,v) {
  if(pred===null)return null;
  return p.kind==='number'?pred[0]-EPS<=v&&v<=pred[1]+EPS:pred.includes(v);
}

export function install({GtaError}) {
  const originals=new WeakMap(),need=(ok,why)=>{if(!ok)throw new GtaError('witnessSet: '+why);};
  function fields(x,keys,what) {
    need(x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).every(k=>keys.includes(k)),
      what+' has unexpected fields or is not an object');
  }
  function snapshot(root) {
    let count=0;
    function copy(x,depth) {
      need(depth<12&&++count<=4800,'input too large or deeply nested');
      if(x===null||['number','string'].includes(typeof x))return x;
      need(typeof x==='object'&&!isProxy(x),'expected plain data');
      const arr=Array.isArray(x),keys=Reflect.ownKeys(x),out=arr?[]:Object.create(null);
      need(keys.length<=120&&(!arr||keys.length===x.length+1),'expected bounded dense data');
      for(const k of keys) {
        if(arr&&k==='length')continue;
        const d=Object.getOwnPropertyDescriptor(x,k);
        need(d.enumerable&&'value' in d&&typeof k==='string'&&(!arr||k===String(out.length)),'expected plain values');
        out[k]=copy(d.value,depth+1);
      }
      return out;
    }
    return copy(root,0);
  }

  function parse(input) {
    fields(input,['durationMs','wanted','rivals','probes','familyLosses','budget','maxNodes'],'plan');
    const {durationMs,wanted,rivals,probes,familyLosses=0,budget=500,maxNodes=60000}=input;
    need(whole(durationMs,50,60000)&&whole(familyLosses,0,2)&&whole(budget,1,500)&&whole(maxNodes,1,180000),
      'invalid horizon, family loss count, cost ceiling or node budget');
    need(id(wanted)&&list(rivals,1,8)&&rivals.every(id)&&new Set([wanted,...rivals].map(x=>x.toLowerCase())).size===rivals.length+1&&
      list(probes,1,20),'supply one wanted hypothesis, 1..8 distinct rivals and 1..20 probes');
    const seen=new Set(),families=[],hypotheses=[wanted,...rivals];
    const rows=probes.map((p,index)=>{
      fields(p,['id','family','window','cost','kind','error','predicts','exclusive','maxReadMs'],'probe');
      const {id:key,family,window,cost,kind,error=0,predicts,exclusive,maxReadMs=Math.min(500,durationMs)}=p;
      need(id(key)&&!seen.has(key.toLowerCase())&&id(family)&&(exclusive===undefined||id(exclusive))&&
        list(window,2,2)&&whole(window[0],0,durationMs-1)&&whole(window[1],window[0]+1,durationMs)&&whole(cost,1,100)&&
        whole(maxReadMs,1,Math.min(durationMs,5000)),'invalid probe id, family, window, cost, resource or read width');
      need((kind==='number'&&n(error,0,10000))||(kind==='label'&&error===0),'numeric probes need bounded error; label probes cannot use error');
      seen.add(key.toLowerCase());
      if(!families.includes(family)) {
        need(!families.some(x=>x.toLowerCase()===family.toLowerCase()),'family names cannot differ in case only');
        families.push(family);
      }
      fields(predicts,hypotheses,'predictions');
      const pred=Object.fromEntries(hypotheses.map(h=>{
        const v=predicts[h];
        if(v===null||v===undefined)return [h,null];
        if(kind==='number') {
          need(list(v,2,2)&&n(v[0],-100000,100000)&&n(v[1],v[0],100000),'numeric predictions need a bounded interval');
          return [h,[v[0]-error,v[1]+error]];
        }
        need(list(v,1,8)&&v.every(id)&&new Set(v).size===v.length,'label predictions need distinct literal labels');
        return [h,v];
      }));
      need(pred[wanted]!==null,'the wanted hypothesis needs a prediction at every candidate probe');
      const mask=1<<families.indexOf(family);
      const covers=rivals.map(rival=>separate({kind},pred[wanted],pred[rival])?mask:0);
      return {id:key,index,family,window,cost,kind,pred,exclusive:exclusive?.toLowerCase(),maxReadMs,covers};
    });
    need(list(families,1,12),'use at most twelve evidence families');
    return {durationMs,wanted,rivals,rows,families,needFamilies:familyLosses+1,budget,maxNodes};
  }

  function plan(input) {
    const m=parse(snapshot(input)),{durationMs,wanted,rivals,rows,families,needFamilies,budget,maxNodes}=m;
    const search={nodes:0,budget,maxNodes,candidates:rows.length};
    const byFamilies=bits=>families.filter((_,i)=>Boolean(bits&(1<<i)));
    const full=rivals.map((_,j)=>rows.reduce((b,p)=>b|p.covers[j],0));
    const short=rivals.flatMap((id,i)=>count(full[i])<needFamilies?[{rival:id,available:byFamilies(full[i]),required:needFamilies}]:[]);
    if(short.length)return {...flags,state:'blocked',reason:'insufficient-distinguishing-families',short,search};
    // Keep determinism after sorting, including ties on equally cheap
    // complete schedules. Probe order is not permitted to change cost.
    const probes=rows.slice().sort((a,b)=>{
      const gain=x=>x.covers.filter(Boolean).length;
      return gain(b)*a.cost-gain(a)*b.cost||a.index-b.index;
    });
    const suffix=[rivals.map(()=>0)];
    for(let i=probes.length-1;i>=0;i--)suffix.unshift(probes[i].covers.map((x,j)=>x|suffix[0][j]));
    let best=null,exhausted=false;
    const rank=chosen=>chosen.map(x=>x.index).sort((a,b)=>a-b);
    const earlier=(a,b)=>a.some((x,i)=>x<b[i]&&a.slice(0,i).every((v,k)=>v===b[k]));
    function dfs(i,chosen,masks,cost) {
      if(search.nodes>=maxNodes){exhausted=true;return;}
      search.nodes++;
      if(cost>budget||best&&cost>best.cost)return;
      if(masks.every(b=>count(b)>=needFamilies)) {
        const picks=rank(chosen);
        if(!best||cost<best.cost||cost===best.cost&&(picks.length<best.rank.length||
          picks.length===best.rank.length&&earlier(picks,best.rank)))best={chosen,cost,masks,rank:picks};
        return;
      }
      if(i===probes.length||best&&cost===best.cost||masks.some((b,j)=>count(b|suffix[i][j])<needFamilies))return;
      const p=probes[i];
      if(p.covers.some((gain,j)=>gain&&count(masks[j])<needFamilies&&!(masks[j]&gain))&&
        (!p.exclusive||chosen.every(q=>q.exclusive!==p.exclusive||!between(q.window,p.window)))) {
        dfs(i+1,[...chosen,p],masks.map((b,j)=>b|p.covers[j]),cost+p.cost);
      }
      if(!exhausted)dfs(i+1,chosen,masks,cost);
    }
    dfs(0,[],rivals.map(()=>0),0);
    if(exhausted)return {...flags,state:'inconclusive',reason:'search-budget',search};
    if(!best)return {...flags,state:'blocked',reason:'cost-or-exclusive-windows',search};
    const schedule=best.chosen.slice().sort((a,b)=>a.window[0]-b.window[0]||a.index-b.index);
    const picked=schedule.map(p=>({id:p.id,family:p.family,window:p.window.slice(),cost:p.cost,kind:p.kind,
      maxReadMs:p.maxReadMs,excludes:rivals.filter((_,i)=>Boolean(p.covers[i]))}));
    const coverage=rivals.map((id,i)=>({rival:id,families:byFamilies(best.masks[i]),required:needFamilies}));
    const out={...flags,state:'planned',durationMs,wanted,familyLosses:needFamilies-1,totalCost:best.cost,picked,coverage,search};
    originals.set(out,{wanted,rivals,schedule,durationMs});
    return out;
  }

  function audit(p,input) {
    const q=originals.get(p);
    need(q,'use the original successful witnessSet.plan in this run');
    const array=snapshot(input);
    need(list(array,0,q.schedule.length),'audit accepts no more than one read per selected probe');
    const seen=new Map();
    for(const r of array) {
      fields(r,['id','startMs','endMs','value'],'read');
      const probe=q.schedule.find(x=>x.id===r.id);
      need(probe&&!seen.has(r.id)&&whole(r.startMs,-60000,120000)&&whole(r.endMs,r.startMs,120000)&&
        (r.value===null||(probe.kind==='number'?n(r.value,-120000,120000):id(r.value))),
        'each supplied read needs one scheduled probe, a clock bracket and a matching value or null');
      seen.set(r.id,r);
    }
    let contradictions=0,accepted=0;
    const rivals=q.rivals.map(id=>({id,excludedBy:[],families:[]}));
    const reads=q.schedule.map(p=>{
      const r=seen.get(p.id),base={id:p.id,family:p.family};
      if(!r)return {...base,state:'missing'};
      const clock={bracketMs:[r.startMs,r.endMs],value:r.value};
      if(r.startMs<p.window[0]||r.endMs>p.window[1])return {...base,...clock,state:'outside-window'};
      if(r.endMs-r.startMs>p.maxReadMs)return {...base,...clock,state:'too-wide'};
      if(r.value===null)return {...base,...clock,state:'unread'};
      if(!supports(p,p.pred[q.wanted],r.value)) {
        contradictions++;
        return {...base,...clock,state:'contradicts-wanted',compatibleRivals:rivals.filter(rival=>supports(p,p.pred[rival.id],r.value)===true).map(rival=>rival.id)};
      }
      accepted++;
      const excludes=[];
      for(const h of rivals)if(supports(p,p.pred[h.id],r.value)===false) {
        h.excludedBy.push(p.id);
        if(!h.families.includes(p.family))h.families.push(p.family);
        excludes.push(h.id);
      }
      return {...base,...clock,state:'consistent-with-wanted',excludes};
    });
    const compatible=accepted>0&&rivals.every(r=>r.excludedBy.length);
    return {...flags,state:contradictions?'contradicted':compatible?'compatible':'inconclusive',reads,rivals};
  }
  return {globals:{witnessSet:{plan,audit}}};
}
