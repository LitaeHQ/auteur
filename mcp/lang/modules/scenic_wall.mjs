// Tile a virtual wall from exact-size stock, reserving openings. This is
// upright supplied-box geometry only, not a loaded scene or building design.
import { install as layoutInstall } from './set_layout.mjs';

const tags=['scenic wall','set build','wall panels','doorway','window','backdrop','prefab','tiling','offline'];
const sample='const f={frame:{pos:[10,20,3],yawDeg:35},cellM:.5,widthCells:6,heightCells:4,coreM:.08,maxDepthM:.2,openings:{door:{x:2,z:0,w:2,h:3}},stock:{flat:{model:"flat",source:"model",box:{min:[0,-.05,0],max:[1,.05,1]},limit:4},rail:{model:"rail",source:"model",box:{min:[0,-.05,0],max:[1,.05,.5]},limit:4}}}; ';
export const api=[
  {name:'scenicWall.plan',sig:'scenicWall.plan({frame,cellM,widthCells,heightCells,coreM,maxDepthM,openings={},stock,maxStates=16000})',tags,
    returns:'{ok,state:"optimal"|"candidate"|"infeasible"|"inconclusive",spec,panels,portals,checks,stats,visualConfirmed:null,worldClearance:null}',
    summary:'Offline: tile an upright X/Z scenic wall from supplied fixed-size model boxes and explicit uniform scales. Leave exact door and window cell rectangles empty, respect inventory across scales and a common box-depth band. Return checked setLayout input, not a build. See docs/scenic-wall.md.',
    example:sample+'return scenicWall.plan(f)'},
  {name:'scenicWall.check',sig:'scenicWall.check(requirement,layout)',tags,
    returns:'{ok,state:"covered"|"contradicted",solidCells,coveredCells,violations,portals,visualConfirmed:null,worldClearance:null}',
    summary:'Offline: independently reproject a supplied static layout to the declared wall plane. Verify stock identity, inventory, heading, aligned panel edges, continuity, depth, and exact open doors/windows. This is not a visual or usable-portal claim.',
    example:sample+'const p=scenicWall.plan(f); return scenicWall.check(f,p.spec)'},
];

const rad=Math.PI/180, sizeTol=1e-9, poseTol=1e-7, maxParts=32;
const evidence={source:'supplied',executed:false,visualConfirmed:null,worldClearance:null};
const dict=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const finite=(v,min,max)=>Number.isFinite(v)&&v>=min&&v<=max;
const norm=d=>(d%360+360)%360;
const near=(a,b,t=poseTol)=>Math.abs(a-b)<=t;
const spin=([x,y],a)=>[x*Math.cos(a*rad)-y*Math.sin(a*rad),x*Math.sin(a*rad)+y*Math.cos(a*rad)];
const world=(p,o)=>{
  const [x,y]=spin(p,o.yawDeg);
  return [o.pos[0]+x,o.pos[1]+y,o.pos[2]+p[2]];
};
const local=(p,o)=>{
  const [x,y]=spin([p[0]-o.pos[0],p[1]-o.pos[1]],-o.yawDeg);
  return [x,y,p[2]-o.pos[2]];
};

export function install({GtaError}) {
  const setLayout=layoutInstall({GtaError}).globals.setLayout;
  const need=(valid,message)=>{if(!valid)throw new GtaError('scenicWall: '+message);};
  function fields(o,opts,what){
    need(dict(o)&&Object.keys(o).every(k=>opts.includes(k)),what+' has unknown fields or is not an object');
  }
  function num(v,min,max,what){
    need(finite(v,min,max),what+' must be '+min+'..'+max);
    return v;
  }
  function int(v,min,max,what){
    need(Number.isInteger(v),what+' needs a whole number');
    return num(v,min,max,what);
  }
  function names(o,min,max,what){
    need(dict(o),what+' needs a named map');
    const pairs=Object.entries(o),keys=pairs.map(([k])=>k.toLowerCase());
    need(pairs.length>=min&&pairs.length<=max&&new Set(keys).size===keys.length,
      what+' needs '+min+'–'+max+' distinct names (case-insensitive)');
    need(pairs.every(([k])=>/^[A-Za-z][\w-]{0,31}$/.test(k)&&!(k in Object.prototype)&&k!=='then'),
      'invalid '+what+' name');
    return pairs;
  }
  function vec(v,cap,what){
    need(Array.isArray(v)&&v.length===3,what+' needs three coordinates');
    return [...v].map(p=>num(p,-cap,cap,what));
  }
  function parse(req){
    fields(req,['frame','cellM','widthCells','heightCells','coreM','maxDepthM','openings','stock','maxStates'],'requirement');
    const {frame,cellM,widthCells,heightCells,coreM,maxDepthM,openings={},stock,maxStates=16000}=req;
    fields(frame,['pos','yawDeg'],'frame');
    const o={pos:vec(frame.pos,99500,'frame pos'),yawDeg:norm(num(frame.yawDeg===undefined?0:frame.yawDeg,-360,360,'frame yawDeg'))};
    const W=int(widthCells,1,24,'widthCells'),H=int(heightCells,1,24,'heightCells'),N=W*H;
    need(N<=288,'wall grid exceeds 288 cells');
    num(cellM,.05,4,'cellM');
    num(coreM,.005,4,'coreM');
    num(maxDepthM,coreM,8,'maxDepthM');
    int(maxStates,1,32000,'maxStates');
    const bit=i=>1n<<BigInt(i);
    const mask=(x,z,w,h)=>{
      let out=0n;
      const row=(1n<<BigInt(w))-1n;
      for(let j=z;j<z+h;j++)out|=row<<BigInt(j*W+x);
      return out;
    };
    let holeMask=0n,solid=N;
    const portals=names(openings,0,16,'openings').map(([id,a])=>{
      fields(a,['x','z','w','h'],id);
      const x=int(a.x,0,W-1,id+' x'),z=int(a.z,0,H-1,id+' z');
      const w=int(a.w,1,W-x,id+' w'),h=int(a.h,1,H-z,id+' h');
      const bits=mask(x,z,w,h);
      need(!(holeMask&bits),'overlapping opening '+id);
      holeMask|=bits;
      solid-=w*h;
      const x0=x*cellM,z0=z*cellM,x1=(x+w)*cellM,z1=(z+h)*cellM;
      return {id,x,z,w,h,widthM:w*cellM,heightM:h*cellM,
        floorOpening:z===0,corners:[[x0,0,z0],[x1,0,z0],[x1,0,z1],[x0,0,z1]].map(p=>world(p,o))};
    });
    need(solid>=1,'openings consume the entire wall');
    const variants=[],ignored=[];
    let declared=0;
    const catalog=Object.fromEntries(names(stock,1,16,'stock').map(([name,s],index)=>{
      fields(s,['model','source','box','limit','scales'],name);
      need(['model','estimate'].includes(s.source),name+' source must be model or estimate');
      need(typeof s.model==='string'&&(/^0x[\da-f]{6,16}$/i.test(s.model)?BigInt(s.model)!==0n:
        !/^0x/i.test(s.model)&&/^[\w-]{1,128}$/.test(s.model)),name+' needs a named object model');
      fields(s.box,['min','max'],name+' box');
      const min=vec(s.box.min,100,name+' box min'),max=vec(s.box.max,100,name+' box max');
      need(min.every((v,i)=>max[i]-v>=.001),name+' needs nondegenerate stock dimensions');
      const limit=int(s.limit===undefined?32:s.limit,1,32,name+' limit');
      const scales=s.scales===undefined?[1]:s.scales;
      need(Array.isArray(scales)&&scales.length>=1&&scales.length<=6&&new Set(scales).size===scales.length,
        name+' needs 1–6 distinct scales');
      declared+=scales.length;
      const chosen=[];
      for(const scale of scales){
        num(scale,.01,1.99,name+' scale');
        const size=max.map((v,i)=>(v-min[i])*scale);
        const w=Math.round(size[0]/cellM),h=Math.round(size[2]/cellM);
        const err=!near(w*cellM,size[0],sizeTol)||!near(h*cellM,size[2],sizeTol)||w<1||h<1?'offGrid':
          w>W||h>H?'oversize':size[1]<coreM-sizeTol||size[1]>maxDepthM+sizeTol?'depth':null;
        if(err){ignored.push({stock:name,scale,reason:err});continue;}
        const v={stock:name,index,scale,w,h,size,area:w*h,min,max};
        chosen.push(v);
        variants.push(v);
      }
      return [name,{name,index,model:s.model,source:s.source,box:{min,max},limit,chosen}];
    }));
    need(declared<=48,'stock exceeds 48 size choices');
    return {o,cellM,W,H,N,coreM,maxDepthM,maxStates,portals,holeMask,solid,mask,bit,variants,catalog,ignored};
  }

  function cellRect(m,frame,v,cellM){
    if (!near(norm(m.headingDeg-frame.yawDeg+180)-180,0)) return null;
    const p=local(m.pos,frame);
    const min=m.box.min.map((q,i)=>q+p[i]),max=m.box.max.map((q,i)=>q+p[i]);
    if(!near(min[1],-v.size[1]/2)||!near(max[1],v.size[1]/2)) return null;
    const [x,z]=[Math.round(min[0]/cellM),Math.round(min[2]/cellM)];
    if(!near(min[0],x*cellM)||!near(max[0],(x+v.w)*cellM)||
      !near(min[2],z*cellM)||!near(max[2],(z+v.h)*cellM))return null;
    return {x,z,w:v.w,h:v.h};
  }

  function audit(q,layout){
    const checked=setLayout.plan(layout),violations=[],panels=[],used={};
    const counts=new Uint8Array(q.N);
    if(!checked.ok) violations.push({kind:'layout',first:checked.conflicts[0],count:checked.conflictCount});
    for(const [name,m] of Object.entries(checked.marks)){
      const s=Object.hasOwn(q.catalog,m.asset)?q.catalog[m.asset]:null;
      if(!s||s.model!==m.model||s.source!==m.source||m.on!==undefined){
        violations.push({kind:'stock',panel:name});continue;
      }
      const v=s.chosen.find(v=>m.scale===v.scale&&v.min.every((x,i)=>near(x*v.scale,m.box.min[i],sizeTol)&&
        near(v.max[i]*v.scale,m.box.max[i],sizeTol)));
      if(!v){violations.push({kind:'stockGeometry',panel:name});continue;}
      used[s.name]=(used[s.name]??0)+1;
      const rect=cellRect(m,q.o,v,q.cellM);
      if(!rect){violations.push({kind:'pose',panel:name});continue;}
      const {x,z,w,h}=rect;
      if(x<0||z<0||x+w>q.W||z+h>q.H){violations.push({kind:'outside',panel:name});continue;}
      panels.push({name,stock:s.name,scale:v.scale,...rect});
      for(let a=x;a<x+w;a++)for(let b=z;b<z+h;b++) counts[b*q.W+a]++;
    }
    for(const [name,count] of Object.entries(used))
      if(count>q.catalog[name].limit)violations.push({kind:'inventory',stock:name,count,limit:q.catalog[name].limit});
    const byKind={};
    let coverage=0;
    for(let i=0;i<q.N;i++){
      const n=counts[i],hole=!!(q.holeMask&q.bit(i));
      if(!hole&&n===1)coverage++;
      const kind=hole?(n?'openingBlocked':null):n===0?'missing':n>1?'overlap':null;
      if(kind){
        byKind[kind]??={kind,count:0,first:{x:i%q.W,z:Math.floor(i/q.W)}};
        byKind[kind].count++;
      }
    }
    violations.push(...Object.values(byKind));
    return {...evidence,ok:!violations.length,state:violations.length?'contradicted':'covered',
      solidCells:q.solid,coveredCells:coverage,used,panels,portals:q.portals,violations};
  }

  function make(q,path){
    const keys=new Set(path.map(x=>x.stock));
    const assets=Object.fromEntries([...keys].map(n=>{
      const s=q.catalog[n];
      return [n,{model:s.model,source:s.source,box:{min:[...s.box.min],max:[...s.box.max]}}];
    }));
    const props=Object.fromEntries(path.map((v,i)=>['flat'+String(i+1).padStart(2,'0'),{
      asset:v.stock,anchor:'wallPlane',scale:v.scale,
      offset:[v.x*q.cellM-v.min[0]*v.scale,-(v.min[1]+v.max[1])/2*v.scale,v.z*q.cellM-v.min[2]*v.scale],
    }]));
    return {anchors:{wallPlane:{pos:[...q.o.pos],yawDeg:q.o.yawDeg}},assets,props};
  }

  function plan(req){
    const q=parse(req), variants=[...q.variants].sort((a,b)=>b.area-a.area);
    const stats={visited:0,memoHits:0,boundPruned:0,exhaustive:true,activeSizes:variants.length,ignored:q.ignored};
    const full=(1n<<BigInt(q.N))-1n, remaining=Object.values(q.catalog).map(s=>s.limit);
    const table=Array.from({length:q.N},(_,i)=>{
      const x=i%q.W,z=Math.floor(i/q.W);
      if(q.holeMask&q.bit(i))return [];
      return variants.flatMap(v=>{
        if(x+v.w>q.W||z+v.h>q.H)return [];
        const bits=q.mask(x,z,v.w,v.h);
        if(bits&q.holeMask)return [];
        return [{...v,x,z,bits}];
      });
    });
    const coveredBy=Array(q.N).fill(false);
    for(const options of table)for(const {x,z,w,h} of options)
      for(let b=z;b<z+h;b++)for(let a=x;a<x+w;a++)coveredBy[b*q.W+a]=true;
    const absent=coveredBy.findIndex((v,i)=>!v&&!(q.holeMask&q.bit(i)));
    const fail=(state,first)=>({...evidence,ok:false,state,spec:null,panels:[],portals:q.portals,first,stats});
    if(absent!==-1) return fail('infeasible',{kind:'uncoverableCell',x:absent%q.W,z:Math.floor(absent/q.W)});
    const path=[],memo=new Map();
    let best=null,first=null;
    function search(used,filled,start){
      if(used===full){best=[...path];return;}
      const cap=best?best.length-1:maxParts;
      const bestSize=variants.find(v=>remaining[v.index]>0)?.area??1;
      if(path.length+Math.ceil((q.solid-filled)/bestSize)>cap){stats.boundPruned++;return;}
      const key=used.toString(36)+':'+remaining.join(',');
      const earlier=memo.get(key);
      if(earlier!==undefined&&earlier<=path.length){stats.memoHits++;return;}
      if(stats.visited===q.maxStates){stats.exhaustive=false;return;}
      stats.visited++;
      memo.set(key,path.length);
      let i=start;
      while(used&q.bit(i))i++;
      // A rectangle containing the first missing row-major cell must start
      // at that cell: otherwise its earlier lower-left cell overlaps used.
      let moved=false;
      for(const v of table[i]){
        if(!remaining[v.index] || used&v.bits)continue;
        if(best&&path.length+1>=best.length)continue;
        moved=true;
        path.push(v);remaining[v.index]--;
        search(used|v.bits,filled+v.area,i+1);
        remaining[v.index]++;path.pop();
        if(!stats.exhaustive)return;
      }
      if(!moved)first??={kind:'noPanelAt',x:i%q.W,z:Math.floor(i/q.W)};
    }
    search(q.holeMask,0,0);
    if(!best)return fail(stats.exhaustive?'infeasible':'inconclusive',first??{kind:'inventoryOrPartBound'});
    const spec=make(q,best),checks=audit(q,spec);
    if(!checks.ok)return fail('inconclusive',{kind:'independentRecheck',violations:checks.violations});
    return {...evidence,ok:true,state:stats.exhaustive?'optimal':'candidate',spec,panels:checks.panels,
      portals:q.portals,checks:{solidCells:checks.solidCells,coveredCells:checks.coveredCells,used:checks.used},stats};
  }
  return {globals:{scenicWall:{plan,check:(req,layout)=>audit(parse(req),layout)}}};
}
