// Orthogonal regularized solid modeling for authored fictional sets only.
import { createHash } from 'node:crypto';
import { isProxy } from 'node:util/types';

const tags=['scenic massing','virtual set','boolean mesh','lightwell','recess','opening','watertight OBJ','section SVG','offline'];
const sample='const s={name:"gallery",solids:[{id:"shell",minMm:[0,0,0],maxMm:[4000,3000,3500]}],subtract:[{id:"hall",minMm:[500,500,250],maxMm:[3500,2500,3000]},{id:"entry",minMm:[1500,-100,250],maxMm:[2500,600,2450]}],sections:[{id:"entry_cut",axis:"x",atMm:2000,side:"positive"}]};const witnesses=[{id:"opening",gaugeMm:{minMm:[1650,-200,350],maxMm:[2350,800,2300]},expect:"clear"}];';
export const api=[
  {name:'scenicVolume.plan',sig:'scenicVolume.plan(spec,{witnesses?}?)',tags,
    returns:'{state,reason?,mass,voids,sections,witnesses,manifest?,executed:false,visualConfirmed:null}',
    summary:'Offline: union authored axis-aligned scenic masses, subtract 3D voids, and report volumes, enclosed vs exterior-connected air, sided SVG sections, and independent supplied point/gauge checks. Export a checked watertight editable OBJ. Not real structural design or game evidence. See docs/scenic-volume.md.',
    example:sample+'const p=scenicVolume.plan(s,{witnesses}); return {state:p.state,mass:p.mass,voids:p.voids,witnesses:p.witnesses,manifest:p.manifest};'},
  {name:'scenicVolume.page',sig:'scenicVolume.page(original,{id="mesh",offset=0,length=4608}?)',tags,
    returns:'{state,id,format,offset,next,total,sha256,base64,executed:false,visualConfirmed:null}',
    summary:'Read exact bytes of the editable OBJ or an authored SVG section. Use a produced in-process plan; concatenate decoded pages and verify digest, or use tools/export/export-scenic-volume.mjs.',
    example:sample+'const p=scenicVolume.plan(s,{witnesses}); return scenicVolume.page(p,{id:"entry_cut",length:128});'},
  {name:'scenicVolume.check',sig:'scenicVolume.check(spec,manifest,{witnesses?}?)',tags,
    returns:'{state,reason?,mass,voids,witnesses,manifest?,executed:false,visualConfirmed:null}',
    summary:'Rebuild exact topology and asset bytes from the authored source and compare a portable manifest; optional separately supplied gauges/points may refuse a matching design. A hash is not an observation or approval.',
    example:sample+'const p=scenicVolume.plan(s); return scenicVolume.check(s,p.manifest,{witnesses});'},
];

const offline={source:'authored_orthogonal_volume',executed:false,visualConfirmed:null,worldClearance:null};
const sha=b=>createHash('sha256').update(b).digest('hex');
const canonical=x=>Array.isArray(x)? '['+x.map(canonical).join(',')+']':x!==null&&typeof x==='object'?'{' + Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}':JSON.stringify(x);
const axes='xyz';
const meshId='mesh';
const maxCoordinate=1_000_000;
const maxCells=80_000;
const maxFaces=38_000;
const maxBytes=4_000_000;
const maxBoxes=72;
const maxSections=8;
const maxWitnesses=24;
const pointKinds=['solid','exterior_void','enclosed_void','boundary'];
const gaugeKinds=['clear','blocked'];
const name=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,39}$/.test(x);
const object=x=>x!==null&&typeof x==='object'&&!isProxy(x)&&!Array.isArray(x);
const integer=(x,min=-maxCoordinate,max=maxCoordinate)=>Number.isInteger(x)&&x>=min&&x<=max;
const exact=(x,y)=>canonical(x)===canonical(y);
const compare=(a,b)=>a.id<b.id?-1:a.id>b.id?1:0;
const decimal=mm=>(mm/1000).toFixed(3).replace(/\.?0+$/,'');
const brickVolume=(a,b)=>a.reduce((p,n,i)=>p*BigInt(b[i]-n),1n);
const volume=n=>n.toString();

export function install({GtaError}) {
  const results=new WeakMap();
  const fail=(state,reason,detail={})=>({...offline,state,reason,...detail});
  const must=(ok,why)=>{if(!ok)throw new GtaError('scenicVolume: '+why);};
  const known=(v,keys,kind)=>{
    must(object(v),kind+' must be a plain record');
    for(const k of Object.keys(v))must(keys.includes(k)&&Object.hasOwn(Object.getOwnPropertyDescriptor(v,k),'value'),kind+' has unsupported or computed field '+k);
  };
  const array=(xs,max,kind,min=0)=>{
    must(!isProxy(xs)&&Array.isArray(xs)&&xs.length>=min&&xs.length<=max,kind+' must have '+min+'..'+max+' rows');
    return Array.from({length:xs.length},(_,i)=>{const d=Object.getOwnPropertyDescriptor(xs,String(i));must(d&&Object.hasOwn(d,'value'),kind+' must be dense');return d.value;});
  };
  const xyz=(x,kind)=>{
    const a=array(x,3,kind,3);
    must(a.every(n=>integer(n)),kind+' must use integer millimetres in ±1000000'); return a.map(n=>n===0?0:n);
  };
  function extents(v,kind) {
    const min=xyz(v.minMm,kind+' minMm'),max=xyz(v.maxMm,kind+' maxMm');
    must(min.every((v,i)=>v<max[i]),kind+' needs positive extent in all three axes');
    return {minMm:min,maxMm:max};
  }
  function unique(rows,kind){
    must(new Set(rows.map(r=>r.id)).size===rows.length,kind+' ids must be unique');
    return rows;
  }
  function input(spec) {
    known(spec,['name','solids','subtract','sections'],'spec');
    must(name(spec.name),'name must be a short ASCII identifier');
    const boxes=(v,kind,lo)=>array(v,maxBoxes,kind,lo).map((b,i)=>{
      known(b,['id','minMm','maxMm'],kind+' '+i);
      must(name(b.id),kind+' id must be a short ASCII identifier');
      return {id:b.id,...extents(b,kind+' '+b.id)};
    }).sort(compare);
    const solids=boxes(spec.solids,'solid',1),subtract=boxes(spec.subtract??[],'subtract',0);
    must(solids.length+subtract.length<=maxBoxes,'combined limit is '+maxBoxes+' boxes');
    unique([...solids,...subtract],'all boxes');
    const sections=unique(array(spec.sections??[],maxSections,'sections').map(s=>{
      known(s,['id','axis','atMm','side'],'section');
      must(name(s.id)&&s.id!==meshId,'section id must be a short ASCII identifier other than mesh');
      must(typeof s.axis==='string'&&s.axis.length===1&&axes.includes(s.axis),'section axis must be x, y or z');
      must(integer(s.atMm)&&['negative','positive'].includes(s.side),'section needs an integer plane plus a negative or positive side');
      return {id:s.id,axis:s.axis,atMm:s.atMm===0?0:s.atMm,side:s.side};
    }).sort(compare),'section');
    return {name:spec.name,solids,subtract,sections};
  }
  function options(opts) {
    known(opts,['witnesses'],'options');
    return unique(array(opts.witnesses??[],maxWitnesses,'witnesses').map(w=>{
      known(w,['id','pointMm','gaugeMm','expect'],'witness');
      must(name(w.id),'witness id must be a short ASCII identifier');
      must(Object.hasOwn(w,'pointMm')!==Object.hasOwn(w,'gaugeMm'),'witness needs exactly one pointMm or gaugeMm');
      if(Object.hasOwn(w,'pointMm')){
        must(pointKinds.includes(w.expect),'point expect must be '+pointKinds.join(', '));
        return {id:w.id,pointMm:xyz(w.pointMm,'witness pointMm'),expect:w.expect};
      }
      known(w.gaugeMm,['minMm','maxMm'],'gauge');
      must(gaugeKinds.includes(w.expect),'gauge expect must be clear or blocked');
      return {id:w.id,gaugeMm:extents(w.gaugeMm,'witness gaugeMm'),expect:w.expect};
    }).sort(compare),'witness');
  }

  function build(spec){
    const set=[0,1,2].map(k=>new Set([...spec.solids,...spec.subtract].flatMap(b=>[b.minMm[k],b.maxMm[k]])));
    const grid=set.map(s=>{const a=[...s].sort((a,b)=>a-b);return [a[0]-1,...a,a.at(-1)+1];});
    const dim=grid.map(a=>a.length-1);
    const budget=dim[0]*dim[1]*dim[2];
    if(budget>maxCells) return {error:'cell_budget',diagnostic:{cells:budget,limit:maxCells}};
    const step=[dim[1]*dim[2],dim[2],1];
    const addr=(x,y,z)=>x*step[0]+y*step[1]+z;
    const indexes=grid.map(a=>new Map(a.map((x,i)=>[x,i])));
    const occupied=new Uint8Array(budget);
    const ijk=n=>[Math.floor(n/step[0]),Math.floor(n/step[1])%dim[1],n%step[1]];
    const cell=(x,y,z)=>({minMm:[grid[0][x],grid[1][y],grid[2][z]],maxMm:[grid[0][x+1],grid[1][y+1],grid[2][z+1]]});
    for(const [boxes,value] of [[spec.solids,1],[spec.subtract,0]]){
      for(const b of boxes){
        const lo=b.minMm.map((x,i)=>indexes[i].get(x)),hi=b.maxMm.map((x,i)=>indexes[i].get(x));
        for(let x=lo[0];x<hi[0];x++) for(let y=lo[1];y<hi[1];y++)
          occupied.fill(value,addr(x,y,lo[2]),addr(x,y,hi[2]));
      }
    }
    const group=new Int32Array(budget).fill(-1),components=[],queue=new Int32Array(budget);
    for(let start=0;start<budget;start++){
      if(group[start]>=0) continue;
      const i=components.length,solid=occupied[start]===1;
      const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
      let total=0n,exterior=false,head=0,tail=1;
      queue[0]=start; group[start]=i;
      for(;head<tail;head++){
        const n=queue[head],at=ijk(n);
        const box=cell(...at);
        total+=brickVolume(box.minMm,box.maxMm);
        for(let ax=0;ax<3;ax++){
          min[ax]=Math.min(min[ax],box.minMm[ax]); max[ax]=Math.max(max[ax],box.maxMm[ax]);
          if(at[ax]===0||at[ax]===dim[ax]-1)exterior=true;
          for(const d of [-1,1]){
            const j=at[ax]+d, nn=n+step[ax]*d;
            if(j<0||j>=dim[ax]||group[nn]>=0||occupied[nn]!==occupied[start]) continue;
            group[nn]=i; queue[tail++]=nn;
          }
        }
      }
      components.push({type:solid?'solid':exterior?'exterior_void':'enclosed_void',volumeMm3:volume(total),cells:tail,boundsMm:{minMm:min,maxMm:max}});
    }
    const solids=components.filter(c=>c.type==='solid');
    if(solids.length===0)return {error:'empty_solid',diagnostic:{cells:budget}};
    const mass={volumeMm3:volume(solids.reduce((sum,c)=>sum+BigInt(c.volumeMm3),0n)),components:solids.length};
    const voids=components.filter(c=>c.type==='enclosed_void');
    return {grid,dim,step,addr,ijk,cell,indexes,group,components,occupied,mass,voids,budget};
  }

  function mesh(v,name){
    const {occupied,grid,dim,step,ijk}=v,verts=[],quads=[],ids=new Map();
    const vertex=(a)=>{const k=a.join(',');if(!ids.has(k)){ids.set(k,verts.length);verts.push(a);}return ids.get(k);};
    for(let n=0;n<occupied.length;n++){
      if(!occupied[n]) continue;
      const at=ijk(n);
      for(let ax=0;ax<3;ax++)for(const d of [-1,1]){
        const idx=at[ax]+d;
        if(idx>=0&&idx<dim[ax]&&occupied[n+d*step[ax]])continue;
        if(quads.length>=maxFaces)return {error:'face_budget',diagnostic:{limit:maxFaces}};
        const u=(ax+1)%3,w=(ax+2)%3;
        const face=[[0,0],[1,0],[1,1],[0,1]].map(([i,j])=>{
          const p=[0,0,0];p[ax]=grid[ax][at[ax]+(d===1?1:0)];p[u]=grid[u][at[u]+i];p[w]=grid[w][at[w]+j];
          return vertex(p);
        });
        quads.push(d===1?face:[face[0],face[3],face[2],face[1]]);
      }
    }
    // A closed oriented surface must have two oppositely directed half-edges
    // per edge and one closed link per vertex, including corner-only contacts.
    const edges=new Map(),fans=verts.map(()=>new Map());
    for(const f of quads) for(let j=0;j<4;j++){
      const a=f[j],b=f[(j+1)%4],previous=f[(j+3)%4],k=a<b?a+','+b:b+','+a;
      const e=edges.get(k)??{a,b,count:0,sign:0};
      e.count++; e.sign+=a<b?1:-1; edges.set(k,e);
      fans[a].set(previous,b);
    }
    for(const e of edges.values())if(e.count!==2||e.sign!==0)
      return {error:'non_manifold_edge',diagnostic:{edgeMm:[verts[e.a],verts[e.b]],incidentFaces:e.count}};
    for(let i=0;i<fans.length;i++){
      const fan=fans[i],n0=fan.keys().next().value;
      let n=n0,count=0;
      do {n=fan.get(n);count++;} while(n!==undefined&&n!==n0&&count<=fan.size);
      if(n!==n0||count!==fan.size)return {error:'non_manifold_vertex',diagnostic:{pointMm:verts[i],incidentFaces:fan.size}};
    }
    const payload=Buffer.from(['# Auteur authored set; metres; +Z up','o '+name,'s off',
      ...verts.map(a=>'v '+a.map(decimal).join(' ')),...quads.map(f=>'f '+f.map(i=>i+1).join(' ')),''].join('\n'),'utf8');
    return {payload,stats:{vertices:verts.length,quads:quads.length,edges:edges.size}};
  }

  // At a plane breakpoint inspect both incident cells. A mixed point is a
  // material boundary, not empty air; interval interiors have a single index.
  function adjacent(v,k,m){
    const a=v.grid[k];if(m<a[0]||m>a.at(-1))return [];
    const exact=v.indexes[k].get(m);
    if(exact!==undefined)return [exact-1,exact].filter(i=>i>=0&&i<v.dim[k]);
    let lo=0,hi=a.length-1;
    while(hi-lo>1){const i=(lo+hi)>>1;if(a[i]<m)lo=i;else hi=i;}
    return [lo];
  }
  function witness(v,w){
    if(w.pointMm){
      const ids=w.pointMm.map((x,k)=>adjacent(v,k,x)),kinds=new Set();
      for(const x of ids[0])for(const y of ids[1])for(const z of ids[2])kinds.add(v.components[v.group[v.addr(x,y,z)]].type);
      const measured=kinds.size===0?'exterior_void':kinds.size===1?[...kinds][0]:'boundary';
      return {...w,measured,agrees:measured===w.expect};
    }
    const g=w.gaugeMm,overlaps=v.grid.map((a,k)=>a.slice(0,-1).flatMap((lo,i)=>lo<=g.maxMm[k]&&a[i+1]>=g.minMm[k]?[i]:[]));
    let dimension=-1,solidContactMm=null;
    for(const x of overlaps[0])for(const y of overlaps[1])for(const z of overlaps[2]){
      if(!v.occupied[v.addr(x,y,z)])continue;
      const b=v.cell(x,y,z);
      const lo=b.minMm.map((m,k)=>Math.max(m,g.minMm[k])),hi=b.maxMm.map((m,k)=>Math.min(m,g.maxMm[k]));
      const d=lo.filter((m,k)=>m<hi[k]).length;
      if(d>dimension){dimension=d;solidContactMm={minMm:lo,maxMm:hi};}
    }
    const measured=dimension<0?'clear':'blocked';
    return {...w,measured,agrees:measured===w.expect,contactDimension:dimension<0?null:dimension,solidContactMm};
  }
  function section(v,s,name){
    const ax=axes.indexOf(s.axis),[u,w]=[0,1,2].filter(k=>k!==ax);
    const us=v.grid[u],ws=v.grid[w],aa=adjacent(v,ax,s.atMm);
    const on=v.indexes[ax].get(s.atMm);
    const plane=on===undefined?aa[0]:s.side==='negative'?on-1:on;
    const masses=[],sealed=[];
    const low=[us[1],ws[1]],high=[us.at(-2),ws.at(-2)];
    let massArea=0n,voidArea=0n;
    if(plane!==undefined&&plane>=0&&plane<v.dim[ax]){
      const key=(a,b)=>{
        const coord=[0,0,0];coord[ax]=plane;coord[u]=a;coord[w]=b;
        return v.components[v.group[v.addr(...coord)]].type;
      };
      for(let j=1;j<v.dim[w]-1;j++)for(let i=1;i<v.dim[u]-1;){
        const kind=key(i,j);let end=i+1;
        while(end<v.dim[u]-1&&key(end,j)===kind)end++;
        if(kind!=='exterior_void'){
          const width=us[end]-us[i],height=ws[j+1]-ws[j];
          const elem='<rect x="'+(us[i]-low[0])+'" y="'+(high[1]-ws[j+1])+'" width="'+width+'" height="'+height+'"/>';
          const area=BigInt(width)*BigInt(height);
          if(kind==='solid'){masses.push(elem);massArea+=area;}else{sealed.push(elem);voidArea+=area;}
        }
        i=end;
      }
    }
    const asset=Buffer.from(['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+(high[0]-low[0])+' '+(high[1]-low[1])+'" data-axis="'+s.axis+'" data-at-mm="'+s.atMm+'" data-side="'+s.side+'">',
      '<title>'+name+' / '+s.id+' / '+s.axis+'='+s.atMm+' mm ('+s.side+' side)</title>',
      '<g id="solid" fill="#222935">'+masses.join('')+'</g>','<g id="enclosed-void" fill="#9ad7d0">'+sealed.join('')+'</g>','</svg>',''].join('\n'),'utf8');
    return {payload:asset,record:{...s,horizontal:axes[u],up:axes[w],minMm:low,maxMm:high,solidAreaMm2:volume(massArea),enclosedAreaMm2:volume(voidArea)}};
  }

  function plan(spec,opts={}){
    const source=input(spec),given=options(opts),model=build(source);
    if(model.error)return fail(model.error.endsWith('_budget')?'inconclusive':'blocked',model.error,model.diagnostic);
    const tri=mesh(model,source.name);
    if(tri.error)return fail(tri.error.endsWith('_budget')?'inconclusive':'blocked',tri.error,tri.diagnostic);
    const test=given.map(w=>witness(model,w)),cuts=source.sections.map(s=>section(model,s,source.name));
    const details={mass:{...model.mass,...tri.stats},voids:model.voids,sections:cuts.map(c=>c.record),witnesses:test};
    if(test.some(t=>!t.agrees))return fail('blocked','witness_disagrees',details);
    const assets=new Map([[meshId,{format:'obj',payload:tri.payload}],...cuts.map(c=>[c.record.id,{format:'svg',payload:c.payload}])]);
    if([...assets.values()].some(a=>a.payload.length>maxBytes))return fail('inconclusive','asset_budget',{...details,limit:maxBytes});
    const manifest={format:'auteur.scenic-volume/1',sourceSha256:sha(canonical(source)),assets:[...assets.entries()].map(([id,a])=>({id,format:a.format,bytes:a.payload.length,sha256:sha(a.payload)}))};
    const p={...offline,state:'authored',witnessVerdict:test.length?'agrees':'not_supplied',...details,manifest};
    results.set(p,assets);
    return p;
  }
  function page(original, opts={}){
    known(opts,['id','offset','length'],'page options');
    const {id=meshId,offset=0,length=4608}=opts;
    must(name(id)&&integer(offset,0,maxBytes)&&integer(length,1,4608),'invalid asset id or byte window (max 4608)');
    const a=results.get(original)?.get(id);
    must(a&&offset<=a.payload.length,'expected an accepted original plan, available asset and valid offset');
    const bytes=a.payload.subarray(offset,offset+length);
    return { ...offline,state:'page',id,format:a.format,offset,next:offset+bytes.length<a.payload.length?offset+bytes.length:null,total:a.payload.length,sha256:sha(a.payload),base64:bytes.toString('base64') };
  }
  function check(spec,manifest,opts={}){
    known(manifest,['format','sourceSha256','assets'],'manifest');
    must(manifest.format==='auteur.scenic-volume/1'&&typeof manifest.sourceSha256==='string'&&/^[0-9a-f]{64}$/.test(manifest.sourceSha256),'expected a ScenicVolume manifest and SHA-256');
    const compact={format:manifest.format,sourceSha256:manifest.sourceSha256,assets:array(manifest.assets,maxSections+1,'manifest assets',1).map(a=>{
      known(a,['id','format','bytes','sha256'],'manifest asset');
      must(name(a.id)&&['obj','svg'].includes(a.format)&&integer(a.bytes,1,maxBytes)&&typeof a.sha256==='string'&&/^[0-9a-f]{64}$/.test(a.sha256),'invalid asset receipt');
      return {id:a.id,format:a.format,bytes:a.bytes,sha256:a.sha256};
    })};
    const r=plan(spec,opts);
    if(r.state!=='authored')return r;
    if(!exact(compact,r.manifest))return fail('blocked','manifest_mismatch',{sourceMatches:compact.sourceSha256===r.manifest.sourceSha256});
    return {...r,state:'reproduced'};
  }
  function asset(original,id){const a=results.get(original)?.get(id);return a?Buffer.from(a.payload):null;}
  return {globals:{scenicVolume:{plan,page,check}},scenicVolumeAsset:asset};
}
