// Author measured fictional rows/rings from upright stock. No world probing,
// model acquisition, spawning or claim about navigability or rendered fences.
import { install as layoutInstall } from './set_layout.mjs';

const tags=['scenic row','array','arc distance','pattern','ring','fence','display','spacing','offline','set layout'];
const demo='const s={frame:{pos:[10,20,3],yawDeg:30},path:[[0,0],[4,0],[4,3]],stock:{post:{model:"post",source:"model",box:{min:[-.1,-.15,0],max:[.1,.15,1]}},rail:{model:"rail",source:"model",box:{min:[-.1,-.35,0],max:[.1,.35,1]}}},pattern:["post","rail"],runs:[{fromM:0,toM:3,repeats:[1,2]},{fromM:4.7,toM:7,repeats:[1,2]}],protected:[{fromM:3,toM:4.7,halfWidthM:.25,heightM:2}]}; ';
export const api=[
  {name:'scenicRow.plan',sig:'scenicRow.plan({frame,path,closed=false,stock,pattern,runs,protected=[],gapM=0.15,preferGapM?,clearanceM=0,maxChecks=1024})',tags,
    returns:'{ok,state:"planned"|"candidate"|"inconclusive"|"blocked",spec,runs,stats,visualConfirmed:null,worldClearance:null}',
    summary:'Offline: arrange mixed upright scenery along a level polyline or loop. Fit measured forward spans between bends, search repeat counts/gaps/phase, and check full boxes and reserved corridor volumes. Output checked setLayout draft, never movement or actual clearance.',
    example:demo+'return scenicRow.plan(s)'},
  {name:'scenicRow.check',sig:'scenicRow.check(requirement,layout)',tags,
    returns:'{ok,state:"checked"|"blocked",runs,issues,visualConfirmed:null,worldClearance:null}',
    summary:'Offline: resolve actual draft poses, recover each panel station on the supplied path, and recheck stock sequence, tangent, gaps, corner containment and regenerated keep-outs. Does not trust a cached placement manifest or measure loaded scenery.',
    example:demo+'const p=scenicRow.plan(s); return scenicRow.check(s,p.spec)'},
];
const rad=Math.PI/180,TOL=1e-7;
const evidence={source:'supplied',executed:false,visualConfirmed:null,worldClearance:null};
const own=(o,k)=>Object.hasOwn(o,k);
const finite=(v,min,max)=>Number.isFinite(v)&&v>=min&&v<=max;
const dict=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const near=(a,b,t=TOL)=>Math.abs(a-b)<=t;
const norm=d=>(d%360+360)%360;
const scalar=(p,s)=>p.map(v=>v*s);
const add=(a,b)=>[a[0]+b[0],a[1]+b[1]];
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1]];
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1];
const rotate=([x,y],a)=>[x*Math.cos(a*rad)-y*Math.sin(a*rad),x*Math.sin(a*rad)+y*Math.cos(a*rad)];
const isName=n=>typeof n==='string'&&/^[A-Za-z][\w-]{0,31}$/.test(n)&&!(n in Object.prototype)&&n!=='then';
const boxCorners=({min,max})=>[[min[0],min[1]],[max[0],min[1]],[max[0],max[1]],[min[0],max[1]]];
const len=(a,b)=>Math.hypot(...sub(a,b));
const part=(r,i)=>'run'+(r+1)+'p'+(i+1);

export function install({GtaError}) {
  const setLayout=layoutInstall({GtaError}).globals.setLayout;
  const need=(valid,message)=>{if(!valid)throw new GtaError('scenicRow: '+message);};
  function fields(o,opts,what){
    need(dict(o)&&Object.keys(o).every(k=>opts.includes(k)),what+' has unknown fields or is not an object');
  }
  function num(v,min,max,what){
    need(finite(v,min,max),what+' must be '+min+'..'+max);
    return v;
  }
  function vec(v,n,cap,what){
    need(Array.isArray(v)&&v.length===n,what+' needs '+n+' coordinates');
    return [...v].map(x=>num(x,-cap,cap,what));
  }
  function int(v,min,max,what){
    need(Number.isInteger(v),what+' needs a whole number');return num(v,min,max,what);
  }
  function parse(req){
    fields(req,['frame','path','closed','stock','pattern','runs','protected','gapM','preferGapM','clearanceM','maxChecks'],'requirement');
    const {frame,path,closed=false,stock,pattern,runs,protected:open=[],gapM=.15,preferGapM=gapM,clearanceM=0,maxChecks=1024}=req;
    fields(frame,['pos','yawDeg'],'frame');
    const o={pos:vec(frame.pos,3,98500,'frame pos'),yawDeg:norm(num(frame.yawDeg===undefined?0:frame.yawDeg,-360,360,'frame yawDeg'))};
    need(typeof closed==='boolean','closed must be boolean');
    need(Array.isArray(path)&&path.length>=(closed?3:2)&&path.length<=24,'path needs bounded XY vertices');
    const knots=[...path].map(p=>vec(p,2,500,'path vertex'));
    if(closed)knots.push(knots[0]);
    let L=0;
    const segments=knots.slice(0,-1).map((a,i)=>{
      const b=knots[i+1],length=len(a,b);
      need(length>=.05,'duplicate or too-close adjacent path vertices');
      const t=scalar(sub(b,a),1/length),r=[t[1],-t[0]];
      const segment={a,t,r,yawDeg:norm(Math.atan2(-t[0],t[1])/rad),start:L,end:L+length,length};
      L+=length;
      return segment;
    });
    need(L<=3000,'path exceeds 3000 m');
    num(gapM,0,20,'gapM');num(preferGapM,gapM,50,'preferGapM');num(clearanceM,0,10,'clearanceM');
    int(maxChecks,1,2048,'maxChecks');
    need(dict(stock),'stock needs a named map');
    const pairs=Object.entries(stock);
    need(pairs.length>=1&&pairs.length<=12&&pairs.every(([k])=>isName(k))&&
      new Set(pairs.map(([k])=>k.toLowerCase())).size===pairs.length,'need 1–12 distinct stock names');
    const shapes=Object.fromEntries(pairs.map(([name,p])=>{
      fields(p,['source','model','box','scale','yawDeg'],name);
      need(['model','estimate'].includes(p.source),name+' source must be model or estimate');
      need(typeof p.model==='string'&&(/^0x[\da-f]{6,16}$/i.test(p.model)?BigInt(p.model)!==0n:
        !/^0x/i.test(p.model)&&/^[\w-]{1,128}$/.test(p.model)),name+' needs a model');
      fields(p.box,['min','max'],name+' box');
      const min=vec(p.box.min,3,200,name+' box min'),max=vec(p.box.max,3,200,name+' box max');
      need(min.every((v,i)=>max[i]-v>=.001),'degenerate '+name+' box');
      const scale=num(p.scale===undefined?1:p.scale,.01,1.99,name+' scale');
      const yawDeg=norm(num(p.yawDeg===undefined?0:p.yawDeg,-360,360,name+' yawDeg'));
      const corners=boxCorners({min,max}).map(v=>scalar(rotate(v,yawDeg),scale));
      const bx=[0,1].map(i=>[Math.min(...corners.map(p=>p[i])),Math.max(...corners.map(p=>p[i]))]);
      return [name,{name,scale,yawDeg,center:bx.map(([a,b])=>(a+b)/2),size:bx[1][1]-bx[1][0],
        asset:{source:p.source,model:p.model,box:{min,max}}}];
    }));
    need(Array.isArray(pattern)&&pattern.length>=1&&pattern.length<=8&&
      [...pattern].every(n=>isName(n)&&own(shapes,n)),'pattern needs 1–8 names of declared stock');
    const chosen=[...pattern].map(n=>shapes[n]);
    const size=chosen.reduce((n,x)=>n+x.size,0);

    const span=(p,label)=>{
      const a=num(p.fromM,0,L,label+' fromM'),b=num(p.toM,0,L,label+' toM');
      need(b-a>=.001,label+' needs a nonempty increasing arc interval');
      return [a,b];
    };
    need(Array.isArray(runs)&&runs.length>=1&&runs.length<=8,'need 1–8 ordered runs');
    const rowRuns=[...runs].map((p,id)=>{
      fields(p,['fromM','toM','repeats','edgeM','lateralM'],'run');
      const [a,b]=span(p,'run'),range=vec(p.repeats,2,32,'repeat bounds');
      const maximum=Math.floor(32/chosen.length);
      const lo=int(range[0],1,maximum,'minimum repeats'),hi=int(range[1],lo,maximum,'maximum repeats');
      const edge=num(p.edgeM===undefined?0:p.edgeM,0,20,'edgeM'),lateral=num(p.lateralM===undefined?0:p.lateralM,-10,10,'lateralM');
      const cyclic=closed&&runs.length===1&&near(a,0)&&near(b,L);
      need(!cyclic||!edge,'closed full ring does not use edgeM');
      return {id,a,b,lo,hi,edge,lateral,cyclic};
    });
    need(rowRuns.every((p,i)=>!i||rowRuns[i-1].b<=p.a+TOL),'runs overlap or are out of arc order');
    need(Array.isArray(open)&&open.length<=8,'protected needs 0–8 spans');
    const keepOut={};
    for(const entry of open){
      fields(entry,['fromM','toM','halfWidthM','heightM'],'protected span');
      const [a,b]=span(entry,'protected');
      const w=num(entry.halfWidthM,.02,20,'halfWidthM'),h=num(entry.heightM,.02,20,'heightM');
      for(const s of segments){
        let x=Math.max(a,s.start),y=Math.min(b,s.end);
        if(y-x<=TOL)continue;
        // A very short slice at a bend still reserves space. setLayout
        // boxes need at least a millimetre on each side.
        if(y-x<.0011){
          x=Math.max(s.start,Math.min(x,s.end-.0011));
          y=Math.max(y,x+.0011);
        }
        const k=Object.keys(keepOut).length;
        need(k<24,'protected spans exceed 24 segment masks');
        keepOut['scenicVoid'+k]={anchor:'rowFrame',offset:[...add(s.a,scalar(s.t,x-s.start)),0],
          yawDeg:s.yawDeg,box:{min:[-w,0,0],max:[w,y-x,h]}};
      }
    }
    return {o,L,segments,shapes,pattern:chosen,size,rowRuns,keepOut,gapM,preferGapM,clearanceM,maxChecks};
  }

  function boxAt(q,row,v,center){
    const from=center-v.size/2,to=center+v.size/2;
    const s=q.segments.find(s=>from>=s.start-TOL&&to<=s.end+TOL);
    if(!s)return null;
    const p=add(add(s.a,scalar(s.t,center-s.start-v.center[1])),scalar(s.r,row.lateral-v.center[0]));
    return {asset:v.name,anchor:'rowFrame',offset:[...p,-v.asset.box.min[2]*v.scale],
      yawDeg:norm(s.yawDeg+v.yawDeg),scale:v.scale};
  }

  function make(q,props){
    const assets={};
    for(const p of Object.values(props))if(!own(assets,p.asset)){
      const a=q.shapes[p.asset].asset;
      assets[p.asset]={...a,box:{min:[...a.box.min],max:[...a.box.max]}};
    }
    const keepOut=Object.fromEntries(Object.entries(q.keepOut).map(([k,p])=>[k,{...p,offset:[...p.offset],
      box:{min:[...p.box.min],max:[...p.box.max]}}]));
    return {anchors:{rowFrame:{pos:[...q.o.pos],yawDeg:q.o.yawDeg}},assets,props:{...props},keepOut,clearanceM:q.clearanceM};
  }

  function audit(q,layout){
    const raw=setLayout.plan(layout);
    const same=raw.anchors.rowFrame&&raw.anchors.rowFrame.pos.every((v,i)=>near(v,q.o.pos[i]))&&
      near(norm(raw.anchors.rowFrame.yawDeg-q.o.yawDeg+180)-180,0);
    if(!same)return {...evidence,ok:false,state:'blocked',issues:[{kind:'frame'}],runs:[]};
    const filter=Object.fromEntries(Object.entries(layout.keepOut??{}).filter(([k])=>!own(q.keepOut,k)));
    const model=setLayout.plan({...layout,keepOut:{...filter,...q.keepOut},clearanceM:Math.max(raw.clearanceM,q.clearanceM)});
    const issues=[],out=[],known=new Set();
    if(!model.ok)issues.push({kind:'layout',first:model.conflicts[0],count:model.conflictCount});
    for(const row of q.rowRuns){
      const ids=Object.keys(model.marks).filter(n=>n.match(/^run(\d+)p(\d+)$/)?.[1]===String(row.id+1));
      const count=ids.length,min=row.lo*q.pattern.length,max=row.hi*q.pattern.length;
      ids.forEach(n=>known.add(n));
      if(count<min||count>max||count%q.pattern.length!==0){issues.push({kind:'count',run:row.id,count});continue;}
      const found=[];
      for(let j=0;j<count;j++){
        const name=part(row.id,j), m=model.marks[name],v=q.pattern[j%q.pattern.length];
        if(!m||m.on!==undefined||m.asset!==v.name||m.model!==v.asset.model||m.source!==v.asset.source||
          !near(m.scale,v.scale)||!m.box.min.every((x,i)=>near(x,v.asset.box.min[i]*v.scale)&&
            near(m.box.max[i],v.asset.box.max[i]*v.scale))){issues.push({kind:'stock',name});continue;}
        const heading=m.headingDeg-q.o.yawDeg, p=rotate(sub(m.pos,q.o.pos),-q.o.yawDeg);
        if(!near(m.pos[2]+m.box.min[2],q.o.pos[2])){issues.push({kind:'height',name});continue;}
        const poly=boxCorners(m.box).map(c=>add(p,rotate(c,heading)));
        const matches=[];
        for(const s of q.segments){
          if(!near(norm(s.yawDeg+v.yawDeg-heading+180)-180,0))continue;
          const f=poly.map(c=>dot(sub(c,s.a),s.t)+s.start),l=poly.map(c=>dot(sub(c,s.a),s.r));
          const span=[Math.min(...f),Math.max(...f)];
          if(span[0]>=s.start-TOL&&span[1]<=s.end+TOL&&near((Math.min(...l)+Math.max(...l))/2,row.lateral)&&
            span[0]>=row.a+row.edge-TOL&&span[1]<=row.b-row.edge+TOL)matches.push(span);
        }
        if(matches.length!==1){issues.push({kind:'station',name,matches:matches.length});continue;}
        found.push({name,stock:v.name,span:matches[0]});
      }
      if(found.length!==count)continue;
      let minGapM=null,offset=0,end=null;
      for(const [i,p] of found.entries()){
        if(i&&row.cyclic&&offset===0&&p.span[0]<(end??0)-TOL)offset=q.L;
        const start=p.span[0]+offset;
        if(i){
          const gap=start-end;
          minGapM=minGapM===null?gap:Math.min(minGapM,gap);
          if(gap<q.gapM-TOL)issues.push({kind:'arcGap',run:row.id,panel:p.name,gap});
        }
        end=p.span[1]+offset;
      }
      if(row.cyclic){
        const seam=found[0].span[0]+q.L-end;
        minGapM=minGapM===null?seam:Math.min(seam,minGapM);
        if(seam<q.gapM-TOL)issues.push({kind:'ringGap',run:row.id,gap:seam});
      }
      out.push({run:row.id,count,minGapM,panels:found});
    }
    for(const n of Object.keys(model.marks))if(!known.has(n))issues.push({kind:'extra',name:n});
    return {...evidence,ok:!issues.length,state:issues.length?'blocked':'checked',
      issues,runs:out,minBoxGapM:model.minGapM,protectedMasks:Object.keys(q.keepOut).length};
  }

  function offerings(q,row){
    const out=[],phases=[.5,0,.25,.75,1,.125,.375,.625,.875],seen=new Set();
    for(let n=row.hi;n>=row.lo;n--){
      const count=n*q.pattern.length,spaces=row.cyclic?count:count-1;
      const left=row.b-row.a-n*q.size-2*row.edge;
      if(left<spaces*q.gapM-TOL)continue;
      const max=spaces?left/spaces:0;
      const gaps=row.cyclic?[max]:spaces?[Math.min(max,q.preferGapM),max,q.gapM,(max+q.gapM)/2]:[0];
      for(const gap of gaps)for(const phase of phases){
        if(row.cyclic&&phase===1)continue;
        const remainder=Math.max(0,left-gap*spaces);
        let cursor=row.cyclic?phase*(q.L/n):row.a+row.edge+phase*remainder;
        const props={};
        const key=[count,gap.toFixed(7),cursor.toFixed(7)].join(',');
        if(seen.has(key))continue;
        seen.add(key);
        for(let i=0;i<count;i++){
          const v=q.pattern[i%q.pattern.length],at=cursor+v.size/2;
          const pos=row.cyclic?at%q.L:at;
          const p=boxAt(q,row,v,pos);
          if(!p)break;
          props[part(row.id,i)]=p;
          cursor+=v.size+gap;
        }
        if(Object.keys(props).length===count)
          out.push({props,count,error:spaces?Math.abs(gap-q.preferGapM):0});
      }
    }
    return out.sort((a,b)=>b.count-a.count||a.error-b.error);
  }

  function plan(q){
    const group=q.rowRuns.map(r=>offerings(q,r));
    const stats={checked:0,perRun:group.map(g=>g.length),budgetComplete:true};
    const fail=(state,first)=>({...evidence,ok:false,state,spec:null,runs:[],first,stats});
    const empty=group.findIndex(g=>!g.length);
    if(empty!==-1) return fail('blocked',{kind:'bendOrLength',run:empty});
    const remainingMax=[0];
    for(let i=group.length-1;i>=0;i--)remainingMax[i]=(remainingMax[i+1]??0)+group[i][0].count;
    let best=null,first=null;
    function search(i,props,count,error){
      if(i===group.length){best={props,count,error};return;}
      for(const c of group[i]){
        const n=count+c.count,e=error+c.error,upper=Math.min(32,n+(remainingMax[i+1]??0));
        if(n>32||best&&(upper<best.count||upper===best.count&&e>=best.error-TOL))continue;
        if(stats.checked===q.maxChecks){stats.budgetComplete=false;return;}
        stats.checked++;
        const next={...props,...c.props}, check=setLayout.plan(make(q,next));
        if(!check.ok){first??={kind:'layout',run:i,first:check.conflicts[0]};continue;}
        search(i+1,next,n,e);
        if(!stats.budgetComplete)return;
      }
    }
    search(0,{},0,0);
    if(!best)return fail(stats.budgetComplete?'blocked':'inconclusive',first??{kind:'budgetOrCount'});
    const spec=make(q,best.props),verified=audit(q,spec);
    if(!verified.ok)return fail('inconclusive',{kind:'recheck',issues:verified.issues});
    return {...evidence,ok:true,state:stats.budgetComplete?'planned':'candidate',spec,runs:verified.runs,
      count:best.count,minBoxGapM:verified.minBoxGapM,protectedMasks:verified.protectedMasks,stats};
  }
  return {globals:{scenicRow:{plan:req=>plan(parse(req)),check:(req,layout)=>audit(parse(req),layout)}}};
}
