// Author virtual haze in supplied static volumes. Model only: no renderer or game effects.
const tags=['haze','fog layer','atmosphere','depth layers','volumetric','attenuation','creative lighting'];
const example='const a=atmosphere.plan({views:{camera:[0,0,1.3]},subjects:{near:{points:[{pos:[0,2,1.3],rgb:[.45,.42,.4]}]},far:{points:[{pos:[0,9,1.3],rgb:[.45,.42,.4]}]}},volumes:{haze:{center:[0,6,1.3],half:[2,2,1],levels:[0,.18,.4],veil:[.55,.63,.74]}},goals:[{id:"depth",view:"camera",targets:{near:{transmission:[.95,1]},far:{transmission:[.35,.65]}}}]});';
export const api=[{
  name:'atmosphere.plan',sig:'atmosphere.plan({views,subjects:{role:{points:[{pos,rgb}]}},volumes:{id:{center,half,yawDeg?,levels,veil,weight?}},goals:[{id,view,targets?,relations?}]})',
  returns:'{state:"planned"|"blocked"|"unresolved",source:"authored-haze-model",levels?,failure?,searched,executed:false,visualConfirmed:null,runtimeAtmosphere:null}',
  required:['state','source','visualConfirmed','runtimeAtmosphere'],
  tags,example:example+'return a',
  summary:'Offline. Choose density levels in supplied rotated haze boxes to preserve foreground and contrast while adding separation at named sampled depth layers. Integrates attenuation and colored veil over finite, possibly overlapping ray intervals. No raycast against scene, game weather, image processing, exposure proof, or rendering. See docs/atmosphere-design.md.',
},{
  name:'atmosphere.inspect',sig:'atmosphere.inspect(originalPlan,{view,roles})',
  returns:'{state:"modeled",rows:[{role,point,transmission,luma,rgb,opticalDepth,pathM}],executed:false,visualConfirmed:null,runtimeAtmosphere:null}',
  required:['state','rows','runtimeAtmosphere'],
  tags,example:example+'return atmosphere.inspect(a,{view:"camera",roles:["near","far"]})',
  summary:'Offline. Inspect named, already modeled rays from the original successful plan, including per-volume intersected path lengths. Requires original same-invocation result, not a reconstruction from rounded keys. Only supplied points are evaluated.',
}];

const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const named=x=>typeof x==='string'&&/^[a-z][\w-]{0,31}$/i.test(x)&&!(x in Object.prototype)&&x!=='then';
const valid=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const count=(a,lo,hi)=>Array.isArray(a)&&a.length>=lo&&a.length<=hi;
const tuple=(a,n,lo,hi)=>Array.isArray(a)&&a.length===n&&[...a].every(x=>valid(x,lo,hi));
const sub=(a,b)=>a.map((n,i)=>n-b[i]);
const norm=x=>Math.hypot(...x);
const luma=([r,g,b])=>.2126*r+.7152*g+.0722*b;
const eps=1e-10,numTol=1e-9, r=Math.PI/180, budget=1024;
const flags={source:'authored-haze-model',executed:false,visualConfirmed:null,runtimeAtmosphere:null};
const limits='Authored homogeneous boxes, independent input RGB, and declared point rays only. No obstruction, volumetric lighting, multiple scattering, exposure, game fog support, pixels, appearance or proof between rays.';

function slab(from,to,v) {
  function local(w) {
    const [x,y,z]=sub(w,v.center);
    return [v.c*x+v.s*y,-v.s*x+v.c*y,z];
  }
  const a=local(from),d=sub(local(to),a);
  let lo=0,hi=1,boundary=false;
  for(let i=0;i<3;i++) {
    if(Math.abs(d[i])<eps) {
      if(Math.abs(a[i])>v.half[i]+eps) return null;
      if(Math.abs(Math.abs(a[i])-v.half[i])<=eps) boundary=true;
    } else {
      const t0=(-v.half[i]-a[i])/d[i],t1=(v.half[i]-a[i])/d[i];
      lo=Math.max(lo,Math.min(t0,t1));
      hi=Math.min(hi,Math.max(t0,t1));
    }
    if(hi-lo<=eps) return null;
  }
  return {lo,hi,boundary};
}

function prepare(from,sample,volumes) {
  const full=norm(sub(from,sample.pos));
  const intersections=volumes.map(v=>slab(from,sample.pos,v));
  const marks=[...new Set(intersections.flatMap(w=>w?[w.lo,w.hi]:[]))].sort((a,b)=>b-a);
  const chunks=[];
  for(let i=1;i<marks.length;i++) {
    const t=(marks[i-1]+marks[i])/2,len=(marks[i-1]-marks[i])*full;
    const active=intersections.flatMap((w,j)=>w&&w.lo<t&&t<w.hi?[j]:[]);
    if(active.length) chunks.push({len,active});
  }
  return {chunks,intersections,full,rgb:sample.rgb};
}

function integrate(ray,levels,volumes) {
  if(ray.intersections.some((x,i)=>x?.boundary&&levels[i]>0)) return null;
  let rgb=[...ray.rgb],depth=0;
  // Process back to front so a warm near interval and a blue far one don't
  // become a single scene-wide color. In an overlap, rates and source terms add.
  for(const {len,active} of ray.chunks) {
    let extinction=0;
    const source=[0,0,0];
    for(const i of active) {
      const k=levels[i];
      extinction+=k;
      for(let j=0;j<3;j++) source[j]+=k*volumes[i].veil[j];
    }
    if(extinction===0) continue;
    const d=len*extinction,t=Math.exp(-d),a=-Math.expm1(-d)/extinction;
    rgb=rgb.map((v,i)=>t*v+a*source[i]);
    depth+=d;
  }
  return {rgb,transmission:Math.exp(-depth),luma:luma(rgb),opticalDepth:depth,
    shift:Math.max(...rgb.map((x,i)=>Math.abs(x-ray.rgb[i])))};
}

export function install({GtaError}) {
  const originals=new WeakMap();
  const need=(x,why)=>{if(!x) throw new GtaError('atmosphere: '+why);};
  function fields(x,allowed,label) {
    need(plain(x)&&Object.keys(x).every(k=>allowed.includes(k)),label+' has unexpected fields or is not an object');
  }
  function names(x,max,label,min=1) {
    need(plain(x),label+' needs a named map');
    const ns=Object.keys(x).sort();
    need(ns.length>=min&&ns.length<=max&&ns.every(named)&&new Set(ns.map(n=>n.toLowerCase())).size===ns.length,
      label+' needs '+min+'..'+max+' distinct simple names');
    return ns;
  }
  const value=(x,lo,hi,label)=>{need(tuple(x,3,lo,hi),label+' needs three bounded finite numbers');return [...x];};
  function band(x,lo,hi,label) {
    if(x===undefined) return null;
    need(tuple(x,2,lo,hi)&&x[0]<=x[1],label+' needs an ordered two-number band');
    return [...x];
  }

  function plan(input) {
    fields(input,['views','subjects','volumes','goals'],'plan');
    const {views,subjects,volumes,goals}=input;
    const cams=new Map(names(views,4,'views').map(k=>[k,value(views[k],-1000,1000,k+' view')]));
    const targets=new Map(names(subjects,8,'subjects').map(name=>{
      const t=subjects[name];
      fields(t,['points'],name+' subject');
      need(count(t.points,1,4),name+' needs 1..4 points');
      return [name,[...t.points].map(p=>{
        fields(p,['pos','rgb'],name+' point');
        return {pos:value(p.pos,-1000,1000,name+' point position'),rgb:value(p.rgb,0,2,name+' linear RGB')};
      })];
    }));
    const V=names(volumes,6,'volumes').map(id=>{
      const box=volumes[id];
      fields(box,['center','half','yawDeg','levels','veil','weight'],id+' volume');
      const {center,half,yawDeg=0,levels,veil,weight=1}=box;
      need(valid(yawDeg,-360,360)&&count(levels,1,5)&&[...levels].every((v,i)=>valid(v,0,4)&&(!i||v>levels[i-1]))
        &&valid(weight,.01,100),id+' needs valid yaw/weight and 1..5 increasing distinct extinction rates within 0..4 per metre');
      return {id,center:value(center,-1000,1000,id+' volume center'),half:value(half,.01,100,id+' half extents'),
        c:Math.cos(yawDeg*r),s:Math.sin(yawDeg*r),levels:[...levels],veil:value(veil,0,2,id+' veil RGB'),weight};
    });
    const planned=V.reduce((n,v)=>n*v.levels.length,1);
    need(planned<=budget,'extinction level combinations may not exceed 1024');
    need(count(goals,1,8),'supply 1..8 named goals');
    const ids=new Set(),rays=new Map();
    const key=(view,role)=>view+'/'+role;
    function trace(view,role) {
      need(cams.has(view)&&targets.has(role),'goal refers to unknown view or subject '+view+'/'+role);
      const k=key(view,role);
      if(!rays.has(k)) {
        const eye=cams.get(view);
        rays.set(k,targets.get(role).map(x=>{
          need(norm(sub(eye,x.pos))>1e-5,'cannot trace a subject point at the camera position');
          return prepare(eye,x,V);
        }));
      }
      return k;
    }
    const G=[...goals].map(g=>{
      fields(g,['id','view','targets','relations'],'goal');
      const {id,view,targets:rules={},relations=[]}=g;
      need(named(id)&&!ids.has(id.toLowerCase())&&cams.has(view),'goals need distinct simple IDs and known views');ids.add(id.toLowerCase());
      need(count(relations,0,4),id+' needs an array of at most four relations');
      const compared=[...relations].map(rel=>{
        fields(rel,['roles','transmissionDelta','lumaDelta'],id+' relation');
        const {roles,transmissionDelta,lumaDelta}=rel;
        need(count(roles,2,2)&&roles[0]!==roles[1]&&(transmissionDelta!==undefined||lumaDelta!==undefined),
          id+' relation needs two distinct roles and a difference band');
        return {roles:[...roles],keys:roles.map(role=>trace(view,role)),td:band(transmissionDelta,-1,1,'transmission delta'),
          ld:band(lumaDelta,-2,2,'luma delta')};
      });
      const direct=names(rules,8,id+' targets',0).map(role=>{
        const a=rules[role];
        fields(a,['transmission','luma','maxChannelShift'],id+' '+role);
        const {transmission,luma,maxChannelShift}=a;
        need((transmission!==undefined||luma!==undefined||maxChannelShift!==undefined)
          &&(maxChannelShift===undefined||valid(maxChannelShift,0,2)),id+' '+role+' must specify a valid band or channel-shift cap');
        return {role,key:trace(view,role),trans:band(transmission,0,1,'transmission'),light:band(luma,0,2,'luma'),maxChannelShift};
      });
      need(compared.length||direct.length,id+' needs at least one target or relation');
      return {id,view,compared,direct};
    });
    need([...rays.values()].reduce((s,a)=>s+a.length,0)<=48,'use at most 48 distinct authored point rays across the requested goals');

    const range=(rows,k)=>[Math.min(...rows.map(x=>x[k])),Math.max(...rows.map(x=>x[k]))];
    const delta=([a,b],[c,d])=>[a-d,b-c];
    const stats={total:0,planned:0,unresolved:0,blocked:0};
    let best=null,nearMiss=null,unknown=null;
    function examine(levels,cost) {
      stats.total++;
      const results=new Map([...rays].map(([k,rs])=>[k,rs.map(ray=>integrate(ray,levels,V))]));
      let covered=null,first=null,deficit=0;
      function check(g,roles,metric,observed,wanted) {
        const amount=Math.max(0,wanted[0]-observed[0],observed[1]-wanted[1]);
        if(amount<=numTol) return;
        first??={goal:g.id,view:g.view,roles,metric,observed,wanted};
        deficit+=amount;
      }
      for(const g of G) {
        for(const x of g.direct) {
          const rows=results.get(x.key);
          const known=rows.filter(Boolean);
          if(known.length!==rows.length) covered??={goal:g.id,view:g.view,roles:[x.role],reason:'ray-on-active-box-boundary'};
          if(!known.length) continue;
          if(x.trans) check(g,[x.role],'transmission',range(known,'transmission'),x.trans);
          if(x.light) check(g,[x.role],'luma',range(known,'luma'),x.light);
          if(x.maxChannelShift!==undefined) check(g,[x.role],'channel-shift',range(known,'shift'),[0,x.maxChannelShift]);
        }
        for(const x of g.compared) {
          const rows=x.keys.map(k=>results.get(k));
          const [a,b]=rows.map(z=>z.filter(Boolean));
          if(a.length!==rows[0].length||b.length!==rows[1].length)
            covered??={goal:g.id,view:g.view,roles:x.roles,reason:'ray-on-active-box-boundary'};
          if(!a.length||!b.length) continue;
          if(x.td) check(g,x.roles,'transmission-delta',delta(range(a,'transmission'),range(b,'transmission')),x.td);
          if(x.ld) check(g,x.roles,'luma-delta',delta(range(a,'luma'),range(b,'luma')),x.ld);
        }
      }
      if(first) {
        stats.blocked++;
        if(!nearMiss||deficit<nearMiss.deficit-eps) nearMiss={deficit,failure:first};
      } else if(covered) {stats.unresolved++;unknown??=covered;}
      else {stats.planned++;if(!best||cost<best.cost-eps) best={levels,cost,results};}
    }
    function enumerate(j,prefix,cost) {
      if(j===V.length) {examine(prefix,cost);return;}
      for(const sigma of V[j].levels) enumerate(j+1,[...prefix,sigma],cost+sigma*V[j].weight);
    }
    enumerate(0,[],0);
    if(!best) return {...flags,state:unknown?'unresolved':'blocked',failure:unknown??nearMiss.failure,searched:stats,limits};
    const out={...flags,state:'planned',levels:Object.fromEntries(V.map((v,i)=>[v.id,best.levels[i]])),
      score:best.cost,searched:stats,goals:G.map(({id,view})=>({id,view})),limits};
    originals.set(out,{rays,results:best.results,V,key});
    return out;
  }

  function inspect(p,options) {
    const x=originals.get(p);
    need(x,'inspect requires the original successful atmosphere.plan in the same invocation');
    fields(options,['view','roles'],'inspect');
    const {view,roles}=options;
    need(count(roles,1,4)&&new Set(roles).size===roles.length&&[...roles].every(role=>x.rays.has(x.key(view,role))),
      'inspect 1..4 distinct, already modeled roles for one known view');
    const rows=[...roles].flatMap(role=>{
      const k=x.key(view,role),rays=x.rays.get(k),pred=x.results.get(k);
      return rays.map((ray,i)=>({role,point:i+1,transmission:pred[i].transmission,luma:pred[i].luma,rgb:[...pred[i].rgb],
        opticalDepth:pred[i].opticalDepth,pathM:Object.fromEntries(ray.intersections.flatMap((w,j)=>w&&!w.boundary?
          [[x.V[j].id,(w.hi-w.lo)*ray.full]]:[]))}));
    });
    return {...flags,state:'modeled',view,rows};
  }
  return {globals:{atmosphere:{plan,inspect}}};
}
