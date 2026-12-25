// Static authored set dressing. Seeded finite arrangement, no observed
// surfaces, camera decisions, actor paths, game placement or physical loads.
import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';
import {install as makeLayout} from './set_layout.mjs';
import {install as makeProxy} from './proxy_glb.mjs';

const format='auteur.set-dress/1',E=1e-8,R=Math.PI/180;
const tags=['seeded set dressing','irregular scenic patches','finite stock assignment','reserve modeled aisle','editable GLB','offline'];
const demo='const s={anchors:{deck:{pos:[0,0,0]}},assets:{stock:{model:"crate",source:"model",box:{min:[-.18,-.15,0],max:[.18,.15,.4]}}},props:{control:{asset:"stock",anchor:"deck",offset:[-2,0,0]}}};const b={anchor:"deck",seed:"window-stage",grid:{stepM:.45,jitter:.28},zones:{bay:{polygon:[[0,.6],[2,.6],[2,2],[0,2]],z:0,count:3,uses:["crate"]}},stocks:{crate:{asset:"stock",headings:[0,45],maxCount:3}},lanes:{service:{path:[[0,0],[2,0]],radiusM:.41,z:[0,1.8]}}};';
export const api=[
  {name:'setDress.plan',sig:'setDress.plan(layout,{anchor,seed,grid,zones,stocks,lanes?,clearanceM?,spacingM?,maxCatalogue?,maxStates?,maxPairChecks?})',tags,
    returns:'{state,reason?,zones?,stocks?,lanes?,sha256?,visualConfirmed:null,runtime:"blocked"}',
    summary:'Offline. Dress irregular authored areas from a repeatable jittered stock catalogue. Match hard counts, density and shared inventory without moving existing scenery (a stock\'s scale: 0.01 to 20; 2 to 5 are proven in the game, 10 and 20 were tried once) or invading a continuous reserved aisle. Export editable props.',
    example:demo+'return setDress.plan(s,b);'},
  {name:'setDress.handoff',sig:'setDress.handoff(original)',tags,
    returns:'auteur.set-dress/1 authored arrangement',
    summary:'Offline. Return exact seeded placement addresses, verified decorated SetLayout, aisle margins and editable proxy digest. Does not stage the game.',
    example:demo+'return setDress.handoff(setDress.plan(s,b));'},
  {name:'setDress.check',sig:'setDress.check(layout,brief,handoff)',tags,
    returns:'{state:"checked"|"blocked",reason?,sha256?,glbSha256?,visualConfirmed:null}',
    summary:'Offline. Independently rebuild the seeded catalogue and verify the submitted choices, fixed props, exact counts, allowed fill, aisle exclusion and artifact bytes rather than re-running search or trusting a displayed count.',
    example:demo+'const p=setDress.plan(s,b);return setDress.check(s,b,setDress.handoff(p));'},
];
const evidence={source:'supplied-model',runtime:'blocked',executed:false,visualConfirmed:null,worldClearance:null,physicalSupport:null};
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x), own=(x,k)=>Object.hasOwn(x,k);
const finite=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b, int=(x,a,b)=>Number.isInteger(x)&&finite(x,a,b);
const id=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,28}$/i.test(x)&&!(x in Object.prototype)&&x!=='then'&&x!=='prototype';
const vec=(x,k,a,b)=>Array.isArray(x)&&x.length===k&&x.every(y=>finite(y,a,b));
const sum=(a,b)=>a.map((v,k)=>v+b[k]),sub=(a,b)=>a.map((v,k)=>v-b[k]),mul=(a,k)=>a.map(v=>v*k);
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0),mag=v=>Math.hypot(...v),dist=(a,b)=>mag(sub(a,b));
const xy=v=>v.slice(0,2),wrap=x=>(x%360+360)%360,clamp=(v,a,b)=>Math.max(a,Math.min(v,b));
const compare=(a,b)=>a<b?-1:a>b?1:0;
const rot=([x,y],a)=>[x*Math.cos(a*R)-y*Math.sin(a*R),x*Math.sin(a*R)+y*Math.cos(a*R)];
const cross=([x,y],[a,b])=>x*b-y*a;
const edges=p=>p.map((a,i)=>[a,p[(i+1)%p.length]]);
const area=p=>edges(p).reduce((s,[u,v])=>s+cross(u,v),0)/2;
const stable=x=>Array.isArray(x)?x.map(stable):obj(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
const fingerprint=x=>createHash('sha256').update(JSON.stringify(stable(x))).digest('hex');
const digest=b=>createHash('sha256').update(b).digest('hex');
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const result=(state,x={})=>({...evidence,state,...x});
const clone=x=>JSON.parse(JSON.stringify(x));
function data(raw,need){
  let nodes=85000,chars=360000;
  function one(x,depth){
    need(--nodes>=0&&depth<=24,'bounded acyclic input required');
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

function convex(poly){
  const ccw=area(poly)<0?[...poly].reverse():poly;
  const half=edges(ccw).map(([a,b])=>{
    const v=sub(b,a),n=mul([v[1],-v[0]],1/mag(v));return {n,h:dot(n,a),length:dist(a,b)};
  });
  return {poly:ccw,area:area(ccw),half,valid:half.every(({n,h,length},i)=>length>=.01&&
    cross(half[(i+half.length-1)%half.length].n,n)>1e-9&&ccw.every(x=>dot(n,x)<=h+E))};
}
function span(poly,axis){const a=poly.map(p=>dot(p,axis));return [Math.min(...a),Math.max(...a)];}
function lateral(a,b,axes){
  let gap=-Infinity;
  for(const u of axes){
    const [x,y]=span(a,u),[j,k]=span(b,u);
    gap=Math.max(gap,x-k,j-y);
  }
  return gap;
}
function solid(at,yaw,b){
  const {min,max}=b;
  const poly=[[min[0],min[1]],[max[0],min[1]],[max[0],max[1]],[min[0],max[1]]].map(p=>sum(xy(at),rot(p,yaw)));
  return {poly,axes:[rot([1,0],yaw),rot([0,1],yaw)],z:[at[2]+min[2],at[2]+max[2]]};
}
function separate(a,b,pad){
  const z=Math.max(a.z[0]-b.z[1],b.z[0]-a.z[1]);
  return z>=pad+E||lateral(a.poly,b.poly,[...a.axes,...b.axes])>=pad+E;
}
const pointSeg=(p,a,b)=>{
  const v=sub(b,a),z=dot(v,v),t=z?clamp(dot(sub(p,a),v)/z,0,1):0;return dist(p,sum(a,mul(v,t)));
};
function segDist(a,b,x,y){
  const u=sub(b,a),v=sub(y,x),w=sub(x,a),k=cross(u,v);
  if(k!==0){
    const t=cross(w,v)/k,q=cross(w,u)/k;
    if(t>=-E&&t<=1+E&&q>=-E&&q<=1+E)return 0;
  }
  return Math.min(pointSeg(a,x,y),pointSeg(b,x,y),pointSeg(x,a,b),pointSeg(y,a,b));
}
function aisle(piece,lane,pad){
  if(Math.max(piece.z[0]-lane.z[1],lane.z[0]-piece.z[1])>=pad+E)return null;
  let gap=Infinity,segment=null;
  const inner=p=>piece.axes.every(u=>{const [a,b]=span(piece.poly,u),t=dot(p,u);return t>=a-E&&t<=b+E;});
  for(let i=1;i<lane.path.length;i++){
    const a=lane.path[i-1],b=lane.path[i];
    let d=inner(a)||inner(b)?0:Infinity;
    for(const [x,y] of edges(piece.poly))d=Math.min(d,segDist(a,b,x,y));
    if(d<gap){gap=d;segment=i-1;}
  }
  return {gapM:gap,marginM:gap-lane.radiusM-pad,segment};
}
function random(seed,...parts){
  return parseInt(fingerprint([seed,...parts]).slice(0,13),16)/0x10000000000000;
}

export function install({GtaError}){
  const L=makeLayout({GtaError}).globals.setLayout,E3=makeProxy({GtaError}),P=E3.globals.proxyGlb,H=new WeakMap();
  const need=(x,msg)=>{if(!x)throw new GtaError('setDress: '+msg);};
  const fields=(o,ks,label)=>need(obj(o)&&Object.keys(o).every(k=>ks.includes(k)),'unexpected '+label+' fields');
  function named(x,min,max,what){
    const l=obj(x)?Object.entries(x):[];
    need(obj(x)&&int(l.length,min,max)&&l.every(([k])=>id(k))&&new Set(l.map(([k])=>k.toLowerCase())).size===l.length,
      'need '+min+'–'+max+' distinct '+what+' names');
    return l;
  }
  function bind(raw,r){
    const layout=data(raw,need),brief=data(r,need),old=L.plan(layout);
    fields(brief,['anchor','seed','grid','zones','stocks','lanes','clearanceM','spacingM','maxCatalogue','maxStates','maxPairChecks'],'brief');
    const {anchor,seed,grid,zones,stocks,lanes={},spacingM=0,maxCatalogue=10000,maxStates=7500,maxPairChecks=80000}=brief;
    fields(grid,['stepM','origin','jitter'],'grid');
    const {stepM:step,origin=[0,0],jitter=.27}=grid,pad=brief.clearanceM??Math.max(.015,old.clearanceM);
    need(id(anchor)&&own(old.anchors,anchor)&&typeof seed==='string'&&/^[A-Za-z0-9_.-]{1,48}$/.test(seed)&&finite(step,.12,8)&&vec(origin,2,-200,200)&&
      finite(jitter,0,.40)&&finite(pad,Math.max(old.clearanceM,.001),2)&&finite(spacingM,0,5)&&
      int(maxCatalogue,1,30000)&&int(maxStates,1,18000)&&int(maxPairChecks,1,250000),'invalid datum, seed, spacing, lattice or search budget');
    const palette=named(stocks,1,8,'stock').map(([name,s])=>{
      fields(s,['asset','scale','headings','minCount','maxCount','colour'],name+' stock');
      const {scale=1,minCount=0,maxCount=12}=s, angles=s.headings??[0];
      need(typeof s.asset==='string'&&own(layout.assets,s.asset)&&finite(scale,.01,20)&&int(minCount,0,12)&&int(maxCount,minCount,12)&&
        Array.isArray(angles)&&int(angles.length,1,8)&&angles.every(x=>finite(x,-360,360))&&
        new Set(angles.map(wrap)).size===angles.length&&(!own(s,'colour')||typeof s.colour==='string'&&/^#[a-fA-F0-9]{6}$/.test(s.colour)),
        'invalid exact asset, scale, inventory or headings for '+name);
      const x=layout.assets[s.asset].box, box={min:mul(x.min,scale),max:mul(x.max,scale)};
      return [name,{name,asset:s.asset,scale,headings:angles.map(wrap),minCount,maxCount,box,
        area:(box.max[0]-box.min[0])*(box.max[1]-box.min[1]),colour:s.colour??'#cda36e'}];
    });
    const by=Object.fromEntries(palette);
    const plots=named(zones,1,6,'zone').map(([name,q])=>{
      fields(q,['polygon','z','count','uses','fill'],name+' zone');
      const f=q.fill??[0,1];
      need(Array.isArray(q.polygon)&&int(q.polygon.length,3,14)&&q.polygon.every(x=>vec(x,2,-100,100))&&finite(q.z,-30,30)&&
        int(q.count,1,8)&&Array.isArray(q.uses)&&int(q.uses.length,1,palette.length)&&new Set(q.uses).size===q.uses.length&&
        q.uses.every(x=>own(by,x))&&vec(f,2,0,1)&&f[0]<=f[1],'invalid zone, stock offers or fill '+name);
      const g=convex(q.polygon);
      need(g.valid&&g.area>=.03,'zone needs an exact convex authored polygon: '+name);
      const x=g.poly.map(p=>p[0]),y=g.poly.map(p=>p[1]),lo=[Math.min(...x),Math.min(...y)],hi=[Math.max(...x),Math.max(...y)];
      return {id:name,...g,lo,hi,z:q.z,count:q.count,uses:q.uses,minFill:f[0],maxFill:f[1]};
    });
    const total=plots.reduce((s,q)=>s+q.count,0);
    need(total<=12&&total+Object.keys(old.marks).length<=16,'a portable draft supports twelve new or sixteen total props');
    for(const [i,a] of plots.entries())for(const b of plots.slice(i+1))
      need(lateral(a.poly,b.poly,[...a.half.map(p=>p.n),...b.half.map(p=>p.n)])>=-E,'zones overlap in projection');
    if(!old.ok)return {stop:result('blocked',{reason:'sourceLayout',conflicts:old.conflicts})};
    if(palette.reduce((s,[,q])=>s+q.minCount,0)>total||palette.reduce((s,[,q])=>s+q.maxCount,0)<total)
      return {stop:result('blocked',{reason:'inventoryCapacity',total})};
    const space=named(lanes,0,8,'lane').map(([id,q])=>{
      fields(q,['path','radiusM','z'],id+' lane');
      need(Array.isArray(q.path)&&int(q.path.length,2,16)&&q.path.every((v,i)=>vec(v,2,-100,100)&&
        (!i||dist(q.path[i-1],v)>=.004))&&finite(q.radiusM,.05,8)&&vec(q.z,2,-50,60)&&q.z[1]-q.z[0]>=.02,
        'lane needs a continuous polyline, radius and vertical band '+id);
      return {id,...q};
    });
    const frame=old.anchors[anchor],local=p=>[...rot(sub(xy(p),xy(frame.pos)),-frame.yawDeg),p[2]-frame.pos[2]], fixed=[];
    for(const [name,v] of Object.entries(old.marks)){
      const at=local(v.pos),yaw=wrap(v.headingDeg-frame.yawDeg);
      fixed.push({name,kind:'fixedProp',at,yaw,box:{min:v.box.min,max:v.box.max},solid:solid(at,yaw,v.box)});
    }
    const reserves=[];
    for(const [name,q] of Object.entries(layout.keepOut??{})){
      const f=q.anchor===undefined?null:old.anchors[q.anchor],origin=f?
        [...sum(xy(f.pos),rot(xy(q.offset),f.yawDeg)),f.pos[2]+q.offset[2]]:q.pos;
      reserves.push({name,kind:'keepOut',solid:solid(local(origin),(f?.yawDeg??0)+(q.yawDeg??0)-frame.yawDeg,q.box)});
    }
    for(const p of fixed)for(const lane of space){
      const a=aisle(p.solid,lane,pad);
      if(a&&a.marginM<E)return {stop:result('blocked',{reason:'existingPropBlocksReservedLane',role:p.name,lane:lane.id,witness:a})};
    }
    return {layout,brief,old,anchor,frame,seed,step,origin,jitter,pad,spacingM,palette,by,plots,space,fixed,reserves,total,maxCatalogue,maxStates,maxPairChecks,
      inputSha256:fingerprint({layout,brief})};
  }

  function catalogue(c){
    const rejections={outsidePlot:0,fixedInterference:0,laneInterference:0,volumeUnsupported:0}, per=new Map(),table=new Map();
    const counts=c.plots.map(q=>{
      const a=q.lo.map((v,k)=>Math.floor((v-c.origin[k])/c.step)),b=q.hi.map((v,k)=>Math.floor((v-c.origin[k])/c.step));
      const size=(b[0]-a[0]+1)*(b[1]-a[1]+1)*q.uses.reduce((s,id)=>s+c.by[id].headings.length,0);
      return {a,b,size,q};
    });
    const size=counts.reduce((s,x)=>s+x.size,0);
    if(size>c.maxCatalogue)return {fail:'catalogueBudget',count:size};
    const walls=[...c.fixed,...c.reserves];
    for(const {a,b,q} of counts){
      const use=[];
      for(let i=a[0];i<=b[0];i++)for(let j=a[1];j<=b[1];j++){
        const at=[i,j].map((v,k)=>c.origin[k]+c.step*(v+.5+(2*random(c.seed,q.id,i,j,k)-1)*c.jitter));
        for(const s of q.uses)for(const h of c.by[s].headings){
          const stock=c.by[s];
          if(stock.maxCount===0)continue;
          const p=[...at,q.z-stock.box.min[2]],body=solid(p,h,stock.box);
          if(!body.poly.every(v=>q.half.every(x=>dot(x.n,v)<=x.h-c.pad-E))){rejections.outsidePlot++;continue;}
          if(walls.some(x=>!separate(body,x.solid,c.pad))){rejections.fixedInterference++;continue;}
          const lane=c.space.map(r=>aisle(body,r,c.pad));
          if(lane.some(x=>x&&x.marginM<E)){rejections.laneInterference++;continue;}
          if(!vec(stock.box.min,3,-100,100)||!vec(stock.box.max,3,-100,100)||stock.box.min.some((v,i)=>stock.box.max[i]-v<.001)){
            rejections.volumeUnsupported++;continue;
          }
          const addr={zone:q.id,stock:s,cell:[i,j],yawDeg:h},id=q.id+':'+i+':'+j+':'+s+':'+h;
          const v={addr,id,at:p,body,rank:random(c.seed,'rank',id),lane,area:stock.area};
          use.push(v);table.set(id,v);
        }
      }
      use.sort((a,b)=>a.rank-b.rank||compare(a.id,b.id));
      for(const [i,x] of use.entries())x.order=i;
      per.set(q.id,use);
    }
    return {per,table,rejections,count:size};
  }

  function pair(c,a,b){
    return dist(xy(a.at),xy(b.at))>=Math.max(E,c.spacingM)+E&&separate(a.body,b.body,c.pad);
  }
  function search(c,v){
    let states=0,pairs=0,cut=null;
    const history=Object.fromEntries(c.plots.map(q=>[q.id,{chosen:[],fill:0}]));
    const count=Object.fromEntries(c.palette.map(([k])=>[k,0])),stack=[],memo=new Map();
    function allows(a,b){
      const k=compare(a.id,b.id)<0?a.id+'|'+b.id:b.id+'|'+a.id;
      if(memo.has(k))return memo.get(k);
      if(++pairs>c.maxPairChecks){cut='pairBudget';return false;}
      const p=pair(c,a,b);memo.set(k,p);return p;
    }
    function walk(){
      if(states>=c.maxStates){cut='stateBudget';return null;}
      states++;
      if(stack.length===c.total){
        if(c.palette.some(([n,s])=>count[n]<s.minCount))return null;
        return [...stack];
      }
      if(c.palette.reduce((s,[n,q])=>s+Math.max(0,q.minCount-count[n]),0)>c.total-stack.length)return null;
      let next=null;
      for(const q of c.plots){
        const h=history[q.id],need=q.count-h.chosen.length;
        if(!need){if(h.fill<q.minFill*q.area-E)return null;continue;}
        const last=h.chosen.at(-1)?.order??-1,mx=q.maxFill*q.area;
        const eligible=[];
        for(const x of v.per.get(q.id)){
          if(x.order<=last||count[x.addr.stock]===c.by[x.addr.stock].maxCount||h.fill+x.area>mx+E)continue;
          if(stack.every(p=>allows(x,p)))eligible.push(x);
          if(cut)return null;
        }
        if(new Set(eligible.map(x=>x.addr.cell.join(':'))).size<need||
          h.fill+need*Math.max(...eligible.map(x=>x.area))<q.minFill*q.area-E)return null;
        if(next===null||eligible.length/need<next.options.length/next.remaining)
          next={q,h,remaining:need,options:eligible};
      }
      for(const x of next.options){
        const key=x.addr.stock,h=next.h;
        h.chosen.push(x);h.fill+=x.area;stack.push(x);count[key]++;
        const y=walk();
        count[key]--;h.chosen.pop();h.fill-=x.area;stack.pop();
        if(y||cut)return y;
      }
      return null;
    }
    const picks=walk();return {picks,cut,stats:{states,pairChecks:Math.min(pairs,c.maxPairChecks)}};
  }
  function resolve(c,v,choices){
    if(!Array.isArray(choices)||choices.length!==c.total)return {fail:'choiceCountChanged'};
    const selected=[],stock={},plots=Object.fromEntries(c.plots.map(q=>[q.id,{count:0,area:0}]));
    for(const a of choices){
      if(!obj(a)||!id(a.zone)||!id(a.stock)||!vec(a.cell,2,-5000,5000)||!a.cell.every(Number.isInteger)||!finite(a.yawDeg,0,360))
        return {fail:'badCatalogueAddress'};
      const key=a.zone+':'+a.cell[0]+':'+a.cell[1]+':'+a.stock+':'+a.yawDeg, v0=v.table.get(key);
      if(!v0)return {fail:'choiceOutsideSeededCatalogue',choice:a};
      const collision=selected.find(x=>!pair(c,x,v0));
      if(collision)return {fail:'chosenPiecesIntersect',choice:a,against:collision.addr};
      selected.push(v0);stock[a.stock]=(stock[a.stock]??0)+1;plots[a.zone].count++;plots[a.zone].area+=v0.area;
    }
    for(const [k,s] of c.palette)if((stock[k]??0)<s.minCount||(stock[k]??0)>s.maxCount)return {fail:'stockInventoryChanged',stock:k};
    for(const q of c.plots){
      const x=plots[q.id];
      if(x.count!==q.count||x.area<q.area*q.minFill-E||x.area>q.area*q.maxFill+E)return {fail:'zoneTargetChanged',zone:q.id};
    }
    const d=clone(c.layout),used=new Set(Object.keys(d.props).map(k=>k.toLowerCase())),placements=[];
    let n=1;
    selected.sort((a,b)=>compare(a.id,b.id));
    for(const x of selected){
      while(used.has('dress'+n))n++;
      const role='dress'+n++,s=c.by[x.addr.stock];used.add(role);
      d.props[role]={asset:s.asset,anchor:c.anchor,offset:x.at,yawDeg:x.addr.yawDeg,scale:s.scale};
      placements.push({role,...x.addr,at:x.at,footprintM2:x.area});
    }
    const proof=L.plan(d);
    if(!proof.ok)return {fail:'combinedSetLayoutBlocked',conflicts:proof.conflicts};
    if(c.fixed.some(x=>fingerprint(proof.marks[x.name])!==fingerprint(c.old.marks[x.name])))
      return {fail:'fixedPropChanged'};
    const lanes=c.space.map((q,i)=>{
      const candidates=[...selected.flatMap((x,k)=>x.lane[i]?[{role:placements[k].role,...x.lane[i]}]:[]),
        ...c.fixed.flatMap(x=>{const a=aisle(x.solid,q,c.pad);return a?[{role:x.name,...a}]:[];})];
      return {lane:q.id,path:q.path,radiusM:q.radiusM,z:q.z,clearanceM:c.pad,
        witness:candidates.reduce((a,b)=>a===null||b.marginM<a.marginM?b:a,null)};
    });
    const shapes=new Map(),assets={},props=[];
    const color=new Map(placements.map(x=>[x.role,c.by[x.stock].colour]));
    for(const [role,p] of Object.entries(proof.marks)){
      const box={min:p.box.min,max:p.box.max,colour:color.get(role)??'#7992a2'},code=fingerprint(box);
      if(!vec(box.min,3,-100,100)||!vec(box.max,3,-100,100)||box.min.some((v,i)=>box.max[i]-v<.001))
        return {fail:'proxyGeometryOutsideEncoderRange'};
      const at=[...rot(sub(xy(p.pos),xy(c.frame.pos)),-c.frame.yawDeg),p.pos[2]-c.frame.pos[2]];
      if(!vec(at,3,-10000,10000))return {fail:'proxyGeometryOutsideEncoderRange'};
      if(!shapes.has(code)){const n='shape'+(shapes.size+1);shapes.set(code,n);assets[n]=box;}
      props.push({id:role,asset:shapes.get(code),keys:[{atS:0,pos:at,rotDeg:[0,0,wrap(p.headingDeg-c.frame.yawDeg)]}]});
    }
    const scene={format:'auteur.proxy-scene/1',name:'Authored seeded set dressing',assets,props};
    const bytes=E3.binary(P.plan(scene));
    const payload={format,evidence,inputSha256:c.inputSha256,seed:c.seed,frame:{anchor:c.anchor,...c.frame},
      choices:selected.map(x=>x.addr),placements,layout:d,proxyScene:scene,glbSha256:digest(bytes),
      zones:c.plots.map(q=>({zone:q.id,count:plots[q.id].count,areaM2:q.area,coveredM2:plots[q.id].area,
        fill:plots[q.id].area/q.area,requiredFill:[q.minFill,q.maxFill]})),
      stocks:c.palette.map(([key,q])=>({stock:key,count:stock[key]??0,min:q.minCount,max:q.maxCount})),
      lanes,untouchedFixed:c.fixed.map(x=>x.name).sort(),scope:'Finite supplied cells and upright boxes only. No path routing, support or live verification.'};
    return {receipt:{...payload,sha256:fingerprint(payload)},bytes};
  }

  function plan(layout,brief){
    const c=bind(layout,brief);if(c.stop)return c.stop;
    const v=catalogue(c);if(v.fail)return result('inconclusive',{reason:v.fail,count:v.count});
    const s=search(c,v);
    if(!s.picks)return result(s.cut?'inconclusive':'blocked',{reason:s.cut??'noCompleteFiniteArrangement',
      stats:s.stats,catalogue:v.count,rejections:v.rejections,viable:Object.fromEntries(c.plots.map(q=>[q.id,v.per.get(q.id).length]))});
    const p=resolve(c,v,s.picks.map(x=>x.addr));if(p.fail)return result('inconclusive',{reason:p.fail,detail:p});
    const h=p.receipt,r=result('planned',{zones:h.zones,stocks:h.stocks,lanes:h.lanes,placements:h.placements,
      sha256:h.sha256,glbSha256:h.glbSha256,stats:s.stats,catalogue:v.count,rejections:v.rejections});
    H.set(r,p);return r;
  }
  function held(p){const v=H.get(p);need(!!v,'use the original setDress.plan');return v;}
  function handoff(p){return clone(held(p).receipt);}
  function bytes(p){return Buffer.from(held(p).bytes);}
  function check(layout,brief,raw){
    const h=data(raw,need);need(obj(h)&&h.format===format&&hash(h.sha256),'exact set dress receipt required');
    const {sha256,...payload}=h;if(fingerprint(payload)!==sha256)return result('blocked',{reason:'receiptChanged'});
    const c=bind(layout,brief);if(c.stop)return c.stop;
    if(c.inputSha256!==h.inputSha256)return result('blocked',{reason:'originalInputChanged'});
    const v=catalogue(c);if(v.fail)return result('inconclusive',{reason:v.fail,count:v.count});
    const p=resolve(c,v,h.choices);
    if(p.fail)return result('blocked',{reason:p.fail,detail:p});
    if(p.receipt.sha256!==sha256)return result('blocked',{reason:'dressDoesNotReplay'});
    return result('checked',{sha256,glbSha256:p.receipt.glbSha256,placements:p.receipt.placements.length});
  }
  return {globals:{setDress:{plan,handoff,check}},bytes};
}
