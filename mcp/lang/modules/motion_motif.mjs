// Discover a modeled motion motif in supplied local landmark traces. The
// alignment never sees withheld landmarks and does not infer a semantics.
import {isProxy} from 'node:util/types';

const tags=['gesture motif','find movement','rehearsal comparison','time warp','mirrored performance','landmark motion'];
const example='const xs=[-.24,-.04,.24,.31,.02];\n'+
  'const tpl=xs.map((x,i)=>({atMs:i*120,body:{pos:[0,0,0],yawDeg:0},markers:{hand:[x,.46,1],wrist:[x*.8,.4,.95]}}));\n'+
  'const seen=tpl.map((r,i)=>({atMs:[100,240,395,560,780][i],body:{pos:[i*.25,2,1],yawDeg:90},'+
  'markers:{hand:[i*.25-.46,2+r.markers.hand[0],2],wrist:[i*.25-.4,2+r.markers.wrist[0],1.95]}}));\n'+
  'const p=motionMotif.find({template:tpl,trace:seen,fit:["hand"],holdout:["wrist"]});';
const flags={source:'provided',executed:false,visualConfirmed:null,runtimeRecognition:null,semanticVerdict:null};
export const api=[{
  name:'motionMotif.find',tags,
  sig:'motionMotif.find({template,trace,fit,holdout?,mirror?,scale?,timeRatio?,tolM?,holdoutTolM?,maxGapMs?,maxDirDeg?,minMotionM?,maxMatches?,maxWork?})',
  returns:'{state:"matched"|"not-found"|"inconclusive",windows,search,source,executed:false,semanticVerdict:null}',
  required:['state','windows','search','source','semanticVerdict'],
  summary:'Offline. Search supplied landmark sequences for geometric excerpts in translating/turning body frames with a bounded monotone time map, optional explicit mirror and independent held-out marker checks after training alignment is frozen. Tests all supplied interior reads. No semantic recognition or runtime calls. See docs/motion-motif.md.',
  example:example+'\nreturn p',
},{
  name:'motionMotif.map',tags,
  sig:'motionMotif.map(originalResult,windowIndex,traceMs)',
  returns:'{state:"mapped",window,traceMs,templateMs,anchors,source,executed:false,semanticVerdict:null}',
  required:['state','traceMs','templateMs','anchors','source'],
  summary:'Offline. Invert one sampled, accepted monotone alignment at a coordinate within its supplied trace window. This maps timing only, never interpolates observed body poses or media.',
  example:example+'\nreturn p.state==="matched"?motionMotif.map(p,0,450):p',
}];
export const checks=[{name:'motionMotif: changed pace and body turn preserve sampled motif with a withheld wrist',
  code:example+'\nreturn p.state==="matched"&&p.windows[0].holdout.state==="sampled"&&motionMotif.map(p,0,395).templateMs===240;'}];

const n=(x,lo,hi)=>Number.isFinite(x)&&x>=lo&&x<=hi;
const whole=(x,lo,hi)=>Number.isInteger(x)&&n(x,lo,hi);
const id=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,23}$/i.test(x)&&!(x in Object.prototype)&&x!=='then';
const list=(x,n,m)=>Array.isArray(x)&&x.length>=n&&x.length<=m;
const vec=(x,k,lo,hi)=>list(x,k,k)&&x.every(v=>n(v,lo,hi));
const add=(a,b)=>a.map((v,i)=>v+b[i]),sub=(a,b)=>a.map((v,i)=>v-b[i]),mul=(a,d)=>a.map(v=>v*d);
const norm=a=>Math.hypot(...a),dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0),unit=a=>mul(a,1/norm(a));
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
const interp=(a,b,u)=>add(a,mul(sub(b,a),u));
function yaw([x,y,z],deg){const t=deg*Math.PI/180,c=Math.cos(t),s=Math.sin(t);return [c*x-s*y,s*x+c*y,z];}
const overlap=(a,b)=>Math.max(0,Math.min(a[1],b[1])-Math.max(a[0],b[0]));
const duration=s=>s[1]-s[0];

export function install({GtaError}) {
  const originals=new WeakMap(),need=(ok,why)=>{if(!ok)throw new GtaError('motionMotif: '+why);};
  function fields(x,keys,what) {
    need(x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).every(k=>keys.includes(k)),
      what+' has unexpected fields or is not an object');
  }
  function snapshot(root) {
    let count=0;
    function copy(x,depth) {
      need(depth<12&&++count<=12000,'input too large or deeply nested');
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
    fields(input,['template','trace','fit','holdout','mirror','scale','timeRatio','tolM','holdoutTolM','maxGapMs','maxDirDeg','minMotionM','maxMatches','maxWork'],'plan');
    const {template,trace,fit,holdout=[],mirror,scale=1,timeRatio=[.55,2.1],tolM=.085,holdoutTolM=tolM,
      maxGapMs=240,maxDirDeg=40,minMotionM=.11,maxMatches=4,maxWork=120000}=input;
    need(list(template,4,16)&&list(trace,4,100)&&list(fit,1,6)&&list(holdout,0,4)&&fit.length+holdout.length<=8,
      'need 4..16 template rows, 4..100 trace rows, and up to eight fit and held-out landmarks overall');
    need(n(scale,.4,2.5)&&vec(timeRatio,2,.25,4)&&timeRatio[0]<=timeRatio[1]&&n(tolM,.005,.5)&&n(holdoutTolM,.005,.5)&&
      whole(maxGapMs,10,500)&&n(maxDirDeg,1,85)&&n(minMotionM,.025,2)&&whole(maxMatches,1,8)&&whole(maxWork,100,240000),
      'invalid scale, timing, position, direction or work limit');
    const names=[...fit,...holdout];
    need(names.every(id)&&new Set(names.map(x=>x.toLowerCase())).size===names.length,'landmarks must have distinct simple names across both partitions');
    const swaps=new Map();
    if(mirror!==undefined) {
      fields(mirror,['pairs'],'mirror');
      const {pairs=[]}=mirror;
      need(list(pairs,0,4),'need up to four explicit left/right pairs');
      for(const pair of pairs) {
        need(list(pair,2,2)&&pair[0]!==pair[1]&&pair.every(k=>names.includes(k)&&!swaps.has(k))&&
          fit.includes(pair[0])===fit.includes(pair[1]),'mirror swaps must be disjoint, declared and within one evidence partition');
        swaps.set(pair[0],pair[1]);swaps.set(pair[1],pair[0]);
      }
    }
    function rows(rows,isTemplate) {
      let prev=-10;
      return rows.map((r,i)=>{
        fields(r,['atMs','body','markers'],'sample');
        fields(r.body,['pos','yawDeg'],'sample body');
        fields(r.markers,names,'sample markers');
        need(whole(r.atMs,prev+10,60000)&&vec(r.body.pos,3,-250,250)&&n(r.body.yawDeg,-1080,1080),
          'sample needs increasing integer milliseconds, bounded body XYZ and upright yaw');
        if(isTemplate&&i===0)need(r.atMs===0,'template starts at zero');
        if(isTemplate&&i===rows.length-1)need(r.atMs<=30000,'template duration must fit within 30 seconds');
        prev=r.atMs;
        const markers=Object.fromEntries(names.map(k=>{
          const p=r.markers[k];
          if(!isTemplate&&(p===null||p===undefined))return [k,null];
          need(vec(p,3,-260,260),'missing or invalid landmark '+k);
          const local=yaw(sub(p,r.body.pos),-r.body.yawDeg);
          need(norm(local)<=30,'landmark must be within 30 m of its body reference');
          return [k,local];
        }));
        return {atMs:r.atMs,markers};
      });
    }
    return {T:rows(template,true),R:rows(trace,false),fit,holdout,mirror:mirror!==undefined,swaps,scale,timeRatio,tolM,
      holdoutTolM,maxGapMs,maxDirDeg,minMotionM,maxMatches,maxWork};
  }

  function find(input) {
    const m=parse(snapshot(input)),{T,R,fit,holdout,mirror,swaps,scale,timeRatio,tolM,holdoutTolM,maxGapMs,
      maxDirDeg,minMotionM,maxMatches,maxWork}=m;
    const search={work:0,trainedWindows:0,suppressedWindows:0,overLimit:0,
      missingFitRows:R.filter(r=>fit.some(k=>!r.markers[k])).length,
      missingHoldoutRows:R.filter(r=>holdout.some(k=>!r.markers[k])).length,
      traceGaps:R.slice(1).filter((r,i)=>r.atMs-R[i].atMs>maxGapMs).length};
    let travel=0;
    for(const k of fit)for(let i=0;i<T.length;i++)for(let j=i+1;j<T.length;j++)
      travel=Math.max(travel,norm(sub(T[j].markers[k],T[i].markers[k]))*scale);
    if(travel<minMotionM)return {...flags,state:'inconclusive',reason:'template-nearly-static-in-fit-landmarks',windows:[],search};
    const bad=Symbol('work budget');
    const spend=()=>{if(++search.work>maxWork)throw bad;};
    const modeNames=mirror?['direct','mirrored']:['direct'],training=[];
    let windows,built;
    const firstGap=R.map((r,i)=>i>0&&r.atMs-R[i-1].atMs>maxGapMs);
    function oriented(mode) {
      return T.map(r=>Object.fromEntries(Object.keys(r.markers).map(k=>{
        const x=mul(r.markers[mode==='mirrored'?swaps.get(k)??k:k],scale);
        if(mode==='mirrored')x[0]=-x[0];
        return [k,x];
      })));
    }
    const local=Object.fromEntries(modeNames.map(x=>[x,oriented(x)])),cos=Math.cos(maxDirDeg*Math.PI/180);

    function edge(markers,parts,tol,k,a,b) {
      const dt=R[b].atMs-R[a].atMs,p=markers[k],q=markers[k+1];
      // Mark any available contradiction even if another withheld marker
      // is unread; only absence without a contradiction is inconclusive.
      let missing=null,sum=0;
      for(let j=a;j<=b;j++) {
        const u=(R[j].atMs-R[a].atMs)/dt;
        for(const role of parts) {
          spend();
          const obs=R[j].markers[role];
          if(!obs){missing??={why:'missing-landmark',row:j,role};continue;}
          const e=norm(sub(obs,interp(p[role],q[role],u)));
          if(e>tol+1e-9)return {why:'sample-position',row:j,role,actualM:e,limitM:tol};
          if(j!==a)sum+=e*e;
        }
      }
      for(const role of parts) {
        const s=R[a].markers[role],e=R[b].markers[role];
        if(!s||!e)continue;
        const expected=sub(q[role],p[role]),actual=sub(e,s),len=norm(expected),d=norm(actual);
        if(len>=.035&&d<.30*len-1e-9)return {why:'insufficient-directed-motion',role,row:b,actualM:d,limitM:.30*len};
        if(len>=.035&&d>0&&dot(unit(expected),unit(actual))<cos-1e-9)
          return {why:'opposite-or-off-angle-motion',role,row:b,maxDirDeg};
      }
      if(missing)return missing;
      return {sum};
    }

    try {
      for(const name of modeNames) {
        const M=local[name];
        const memo=T.slice(1).map(()=>new Map());
        function transition(k,a,b) {
          const key=a*R.length+b,c=memo[k];
          if(c.has(key))return c.get(key);
          const out=edge(M,fit,tolM,k,a,b);
          c.set(key,out);
          return out;
        }
        for(const [a,anchor] of R.entries()) {
          let sum=0,startGood=true;
          for(const role of fit) {
            const v=anchor.markers[role];
            if(!v){startGood=false;break;}
            const e=norm(sub(v,M[0][role]));
            if(e>tolM){startGood=false;break;}
            sum+=e*e;
          }
          if(!startGood)continue;
          let prev=new Map([[a,{row:a,sum,prev:null}]]);
          for(const [k,t] of T.slice(1).entries()) {
            const d=t.atMs-T[k].atMs,next=new Map();
            for(const q of prev.values())for(let b=q.row+1;b<R.length;b++) {
              spend();
              if(firstGap[b])break;
              const elapsed=R[b].atMs-R[q.row].atMs,ratio=elapsed/d;
              if(ratio>timeRatio[1]+1e-9)break;
              if(ratio<timeRatio[0]-1e-9)continue;
              const e=transition(k,q.row,b);
              if(e.why)continue;
              const score=q.sum+e.sum;
              if(!next.has(b)||score<next.get(b).sum)next.set(b,{row:b,sum:score,prev:q});
            }
            prev=next;
            if(!prev.size)break;
          }
          for(const end of prev.values()) {
            if(end.row===a)continue;
            const mapping=[];
            for(let q=end;q;q=q.prev)mapping.push(q.row);
            mapping.reverse();
            if(mapping.length!==T.length)continue;
            const span=[anchor.atMs,R[end.row].atMs];
            training.push({mode:name,span,mapping,score:Math.sqrt(end.sum/((end.row-a+1)*fit.length))});
          }
        }
      }
      search.trainedWindows=training.length;
      training.sort((a,b)=>a.score-b.score||Math.abs(duration(a.span)-T.at(-1).atMs)-Math.abs(duration(b.span)-T.at(-1).atMs)||
        a.span[0]-b.span[0]||a.mode.localeCompare(b.mode,'en'));
      // Freeze training winners before reading comparable held-out geometry.
      const chosen=[];
      for(const a of training) {
        const b=chosen.find(b=>overlap(a.span,b.span)>.55*Math.min(duration(a.span),duration(b.span)));
        if(b){
          search.suppressedWindows++;
          if(a.mode!==b.mode&&Math.abs(a.score-b.score)<=1e-8)b.mirrorAmbiguous=true;
        } else if(chosen.length<maxMatches)chosen.push(a);
        else search.overLimit++;
      }
      windows=chosen.map(a=>{
        let bad=null,missing=null;
        if(holdout.length)for(let k=0;k<T.length-1;k++) {
          const e=edge(local[a.mode],holdout,holdoutTolM,k,a.mapping[k],a.mapping[k+1]);
          if(!e.why)continue;
          if(e.why==='missing-landmark')missing??=e;
          else {bad=e;break;}
        }
        const held=bad?{state:'contradicted',witness:bad}:missing?{state:'inconclusive',witness:missing}:
          {state:holdout.length?'sampled':'not-requested'};
        return {mode:a.mode,orientationAmbiguous:a.mirrorAmbiguous??false,spanMs:a.span.slice(),fitRmsM:a.score,
          state:bad?'contradicted':missing||a.mirrorAmbiguous?'inconclusive':'matched',holdout:held,
          traceRows:a.mapping.slice()};
      });
      built=chosen;
    } catch(e) {
      if(e!==bad)throw e;
      return {...flags,state:'inconclusive',reason:'work-budget',windows:[],search};
    }

    const state=windows.some(w=>w.state==='matched')?'matched':
      (windows.some(w=>w.state==='inconclusive')||search.missingFitRows||search.missingHoldoutRows||search.traceGaps||search.overLimit)?
        'inconclusive':'not-found';
    const out={...flags,state,windows,search};
    originals.set(out,{T,R,usable:windows.map(w=>w.state==='matched'),built});
    return out;
  }

  function map(p,i,t) {
    const q=originals.get(p);
    need(q&&whole(i,0,q.built.length-1)&&q.usable[i],'map needs a matched window from the original motionMotif.find in this run');
    const w=q.built[i];
    need(n(t,...w.span),'traceMs lies outside the matched span');
    let k=w.mapping.findIndex(j=>q.R[j].atMs>=t);
    if(k===0)k=1;
    const a=w.mapping[k-1],b=w.mapping[k],x=q.R[a].atMs,y=q.R[b].atMs,u=(t-x)/(y-x);
    const m=q.T[k-1].atMs,z=q.T[k].atMs;
    return {...flags,state:'mapped',window:i,traceMs:t,templateMs:m+u*(z-m),
      anchors:{traceRows:[a,b],traceMs:[x,y],templateMs:[m,z]}};
  }
  return {globals:{motionMotif:{find,map}}};
}
