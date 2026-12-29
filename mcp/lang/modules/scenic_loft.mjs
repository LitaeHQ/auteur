// Exact authored convex profile lofts. No runtime, structural or physics assumptions.
import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';

const tags=['scenic loft','virtual set','taper','convex stations','through core','throat gauge','editable OBJ','offline'];
const demo='const s={name:"taper",axis:"x",minSkinMm:100,stations:[{atMm:0,outerMm:[[-600,-500],[600,-500],[600,500],[-600,500]],coreMm:[[-400,-300],[400,-300],[400,300],[-400,300]]},{atMm:1500,outerMm:[[-750,-600],[750,-600],[750,600],[-750,600]],coreMm:[[0,-430],[460,0],[0,430],[-460,0]]}]};const a={witnesses:[{id:"cart",fromMm:25,toMm:1475,minUvMm:[-150,-150],maxUvMm:[150,150],expect:"clear"}]};';
export const api=[
  {name:'scenicLoft.plan',sig:'scenicLoft.plan(spec,{witnesses?}?)',tags,
    returns:'{state,reason?,mesh?,volumeMm3?,witnesses,manifest?,executed:false,visualConfirmed:null}',
    summary:'Offline: loft different strict convex polygons in parallel authored millimetre planes, even with different edge counts and twist. Optional inner profiles produce an open through-core with a continuous in-plane skin bound; rectangular gauges check all intersected spans. Editable OBJ. See docs/scenic-loft.md.',
    example:demo+'const p=scenicLoft.plan(s,a);return {state:p.state,mesh:p.mesh,witnesses:p.witnesses,volume:p.volumeMm3};'},
  {name:'scenicLoft.slice',sig:'scenicLoft.slice(original,atMm)',tags,
    returns:'{state,atMm,axes,outer,core,materialAreaMm2,executed:false,visualConfirmed:null}',
    summary:'Read an exact planar section of the emitted solid, including exact fractional coordinates and difference of two hull areas. Not a game or camera observation.',
    example:demo+'return scenicLoft.slice(scenicLoft.plan(s,a),750);'},
  {name:'scenicLoft.page',sig:'scenicLoft.page(original,{offset=0,length=4608}?)',tags,
    returns:'{state,offset,next,total,sha256,base64,executed:false,visualConfirmed:null}',
    summary:'Read original authored mesh in bounded exact OBJ windows. Concatenate decoded pages and verify digest; use tools/export/export-scenic-loft.mjs for the whole file.',
    example:demo+'return scenicLoft.page(scenicLoft.plan(s,a),{length:128});'},
  {name:'scenicLoft.check',sig:'scenicLoft.check(spec,manifest,{witnesses?}?)',tags,
    returns:'{state,reason?,mesh?,witnesses,manifest?,executed:false,visualConfirmed:null}',
    summary:'Rebuild exact topology and replay manifest, optionally refusing separately supplied dimensional witnesses; matching bytes are not a visual or live claim.',
    example:demo+'return scenicLoft.check(s,scenicLoft.plan(s).manifest,a);'},
];
const E={source:'authored_convex_profiles',executed:false,visualConfirmed:null,worldClearance:null};
const id=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,39}$/.test(x);
const M=1_000_000;
const limit=(v,min=-M,max=M)=>Number.isInteger(v)&&v>=min&&v<=max;
const sha=x=>createHash('sha256').update(x).digest('hex');
const canonical=x=>Array.isArray(x)?'['+x.map(canonical).join(',')+']':x!==null&&typeof x==='object'?'{' + Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}':JSON.stringify(x);
const xyz='xyz';
const B=BigInt;
const abs=x=>x<0n?-x:x;
function gcd(a,b){ a=abs(a);b=abs(b);while(b)[a,b]=[b,a%b];return a; }
function ratio(n,d){const k=gcd(n,d);return {num:(n/k).toString(),den:(d/k).toString()};}
const norm=v=>v===0?0:v;
const delta=(a,b)=>a.map((x,k)=>x-b[k]);
const orient=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
const area=p=>p.reduce((s,[x,y],i)=>{const j=p[(i+1)%p.length];return s+B(x)*B(j[1])-B(y)*B(j[0]);},0n);
const right=(a,b)=>a.map((x,k)=>a[(k+1)%3]*b[(k+2)%3]-a[(k+2)%3]*b[(k+1)%3]);
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0n);
const det=(a,b,c)=>dot(a,right(b,c));
const rotate=(v,i)=>[...v.slice(i),...v.slice(0,i)];

export function install({GtaError}){
  const originals=new WeakMap();
  const need=(v,msg)=>{if(!v)throw new GtaError('scenicLoft: '+msg);};
  const refuse=(reason,rest={})=>({...E,state:'blocked',reason,...rest});
  function record(v,allowed,kind){
    need(v!==null&&typeof v==='object'&&!isProxy(v)&&!Array.isArray(v),kind+' must be a plain record');
    for(const k of Object.keys(v))need(allowed.includes(k)&&Object.hasOwn(Object.getOwnPropertyDescriptor(v,k),'value'),kind+' has unsupported or computed field '+k);
  }
  function list(v,min,max,kind){
    need(Array.isArray(v)&&!isProxy(v)&&v.length>=min&&v.length<=max,kind+' requires '+min+'..'+max+' rows');
    return Array.from({length:v.length},(_,i)=>{const d=Object.getOwnPropertyDescriptor(v,String(i));need(d&&Object.hasOwn(d,'value'),kind+' must be dense');return d.value;});
  }
  function uv(v,kind){const a=list(v,2,2,kind);need(a.every(x=>limit(x)),kind+' must be exact integer millimetres');return a.map(norm);}
  function ring(v,kind){
    let r=list(v,3,24,kind).map(a=>uv(a,kind+' vertex'));
    if(area(r)<0n)r.reverse();
    for(let i=0;i<r.length;i++){
      const n=(i+1)%r.length;
      for(let j=0;j<r.length;j++)if(j!==i&&j!==n)need(orient(r[i],r[n],r[j])>0,kind+' must be a strict convex perimeter in order');
    }
    const a=r.reduce((best,p,i)=>p[1]<r[best][1]||p[1]===r[best][1]&&p[0]<r[best][0]?i:best,0);
    return rotate(r,a);
  }
  function read(spec,opts){
    record(spec,['name','axis','stations','minSkinMm'],'spec');
    record(opts,['witnesses'],'options');
    need(id(spec.name)&&typeof spec.axis==='string'&&spec.axis.length===1&&xyz.includes(spec.axis),'name and x/y/z axis required');
    const stations=list(spec.stations,2,12,'stations').map((s,i)=>{
      record(s,['atMm','outerMm','coreMm'],'station');
      need(limit(s.atMm),'station needs an integer atMm');
      return {atMm:norm(s.atMm),outerMm:ring(s.outerMm,'station '+i+' outerMm'),...(Object.hasOwn(s,'coreMm')?{coreMm:ring(s.coreMm,'station '+i+' coreMm')}:{})};
    });
    need(stations.every((r,i)=>!i||r.atMm>stations[i-1].atMm),'stations must be in strict depth order');
    const hollow=Object.hasOwn(stations[0],'coreMm');
    need(stations.every(s=>Object.hasOwn(s,'coreMm')===hollow),'core must be present at every station or none');
    const m=Object.hasOwn(spec,'minSkinMm')?spec.minSkinMm:25;
    need(hollow?limit(m,1,M):!Object.hasOwn(spec,'minSkinMm'),'minSkinMm is a positive integer only for a hollow loft');
    const ww=list(opts.witnesses??[],0,16,'witnesses').map(w=>{
      record(w,['id','fromMm','toMm','minUvMm','maxUvMm','expect'],'gauge');
      need(id(w.id)&&['clear','blocked'].includes(w.expect),'gauge requires an id and clear/blocked expectation');
      need(hollow&&limit(w.fromMm,stations[0].atMm,stations.at(-1).atMm)&&limit(w.toMm,stations[0].atMm,stations.at(-1).atMm)&&w.fromMm<w.toMm,'gauge needs a hollow core and positive in-range depth');
      const lo=uv(w.minUvMm,'gauge minUvMm'),hi=uv(w.maxUvMm,'gauge maxUvMm');
      need(lo.every((x,k)=>x<hi[k]),'gauge needs a positive-width rectangle');
      return {id:w.id,fromMm:norm(w.fromMm),toMm:norm(w.toMm),minUvMm:lo,maxUvMm:hi,expect:w.expect};
    }).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
    need(new Set(ww.map(w=>w.id)).size===ww.length,'duplicate gauge id');
    return {shape:{name:spec.name,axis:spec.axis,stations,...(hollow?{minSkinMm:m}:{})},ww,hollow};
  }

  function skin(shape){
    for(const st of shape.stations){
      const o=st.outerMm, c=st.coreMm;
      for(let i=0;i<o.length;i++){
        const a=o[i],b=o[(i+1)%o.length],d=delta(b,a).map(B),l2=d[0]**2n+d[1]**2n;
        for(const p of c){
          const c0=B(orient(a,b,p));
          if(c0<=0n||c0**2n<B(shape.minSkinMm)**2n*l2)return {atMm:st.atMm,coreVertexUvMm:p,outerEdgeUvMm:[a,b]};
        }
      }
    }
    return null;
  }

  // Every face between two sections is an exposed support of the convex hull.
  // Advancing perimeter edges in angular order also merges unequal edge counts.
  const half=([x,y])=>y>0||y===0&&x>0?0:1;
  function order(a,b){
    const ha=half(a),hb=half(b);
    if(ha!==hb)return ha-hb;
    return Math.sign(a[1]*b[0]-a[0]*b[1]);
  }
  function sides(a,b){
    const out=[];let i=0,j=0;
    while(i<a.length||j<b.length){
      const p=a[i%a.length],q=b[j%b.length],pn=a[(i+1)%a.length],qn=b[(j+1)%b.length];
      const cmp=i===a.length?1:j===b.length?-1:order(delta(pn.uv,p.uv),delta(qn.uv,q.uv));
      if(cmp<=0){out.push(cmp===0?[p,pn,qn,q]:[p,pn,q]);i++;}
      else out.push([p,qn,q]);
      if(cmp>=0)j++;
    }
    return out;
  }

  // At a hollow end triangulate the plane annulus using visible radial bridges.
  // A positive chain has winding one in the annulus and zero in the hole.
  function cap(out,core){
    if(!core)return out.slice(1,-1).map((v,i)=>[out[0],v,out[i+2]]);
    const n=out.length,m=core.length;
    const co=(i,j)=>out[i%n].uv,ci=(i,j)=>core[j%m].uv;
    const visible=(i,j)=>orient(ci(i,j+m-1),ci(i,j),co(i,j))<0||orient(ci(i,j),ci(i,j+1),co(i,j))<0;
    const ou=Array.from({length:n},(_,i)=>Array.from({length:m},(_,j)=>{
      const a=co(i,j),b=co(i+1,j),c=ci(i,j);
      return visible(i,j)&&visible(i+1,j)&&core.every((p,k)=>k===j||orient(a,b,p.uv)<0||orient(b,c,p.uv)<0||orient(c,a,p.uv)<0);
    }));
    const inn=Array.from({length:n},(_,i)=>Array.from({length:m},(_,j)=>orient(ci(i,j),ci(i,j+1),co(i,j))<0));
    for(let a=0;a<n;a++)for(let b=0;b<m;b++){
      if(!visible(a,b))continue;
      const seen=Array.from({length:n+1},()=>new Int8Array(m+1));
      seen[0][0]=3;
      for(let i=0;i<=n;i++)for(let j=0;j<=m;j++){
        if(!seen[i][j])continue;
        const x=(a+i)%n,y=(b+j)%m;
        if(i<n&&!(i+1===n&&j===0)&&ou[x][y]&&!seen[i+1][j])seen[i+1][j]=1;
        if(j<m&&!(j+1===m&&i===0)&&inn[x][y]&&!seen[i][j+1])seen[i][j+1]=2;
      }
      if(!seen[n][m])continue;
      let i=n,j=m;const faces=[];
      while(i||j){
        if(seen[i][j]===1){i--;faces.push([out[(a+i)%n],out[(a+i+1)%n],core[(b+j)%m]]);}
        else{j--;faces.push([out[(a+i)%n],core[(b+j+1)%m],core[(b+j)%m]]);}
      }
      faces.reverse();
      const sum=faces.reduce((s,f)=>s+B(orient(f[0].uv,f[1].uv,f[2].uv)),0n);
      if(sum===area(out.map(p=>p.uv))-area(core.map(p=>p.uv)))return faces;
    }
    return null;
  }

  function build(shape,hollow){
    const vertices=[],ss=shape.stations.map(s=>{
      const v=a=>a.map(uv=>{const p={uv,p:[...uv,s.atMm],i:vertices.length};vertices.push(p);return p;});
      return {atMm:s.atMm,outer:v(s.outerMm),core:hollow?v(s.coreMm):null};
    });
    const slabs=[],faces=[];
    for(let i=1;i<ss.length;i++){
      const a=ss[i-1],b=ss[i],outer=sides(a.outer,b.outer),core=hollow?sides(a.core,b.core):null;
      slabs.push({fromMm:a.atMm,toMm:b.atMm,outer,core});
      faces.push(...outer,...(core?.map(f=>[...f].reverse())??[]));
    }
    for(const [a,reverse] of [[ss[0],true],[ss.at(-1),false]]){
      const f=cap(a.outer,a.core);
      if(!f)return {reason:'annulus_not_certified',atMm:a.atMm};
      faces.push(...(reverse?f.map(z=>[...z].reverse()):f));
    }
    const edges=new Map(),fans=vertices.map(()=>new Map());
    let mass6=0n;
    for(const f of faces){
      for(let i=1;i<f.length-1;i++)mass6+=det(f[0].p.map(B),f[i].p.map(B),f[i+1].p.map(B));
      for(let j=0;j<f.length;j++){
        const a=f[j].i,b=f[(j+1)%f.length].i,previous=f[(j+f.length-1)%f.length].i,k=a<b?a+','+b:b+','+a;
        const e=edges.get(k)??{count:0,sign:0};
        e.count++;e.sign+=a<b?1:-1;edges.set(k,e);fans[a].set(previous,b);
      }
    }
    if([...edges.values()].some(e=>e.count!==2||e.sign!==0))return {reason:'unclosed_mesh'};
    for(const fan of fans){
      const start=fan.keys().next().value;let n=start,count=0;
      do {n=fan.get(n);count++;} while(n!==undefined&&n!==start&&count<=fan.size);
      if(n!==start||count!==fan.size)return {reason:'disconnected_vertex'};
    }
    if(mass6<=0n)return {reason:'nonpositive_mass'};
    const axes={depth:shape.axis,u:xyz[(xyz.indexOf(shape.axis)+1)%3],v:xyz[(xyz.indexOf(shape.axis)+2)%3]};
    const order=[axes.u,axes.v,axes.depth];
    const dec=mm=>(mm/1000).toFixed(3).replace(/\.?0+$/,'');
    const obj=Buffer.from(['# Auteur authored convex loft; metres, +Z up','o '+shape.name,'s off',
      ...vertices.map(v=>'v '+[...xyz].map(d=>dec(v.p[order.indexOf(d)])).join(' ')),
      ...faces.map(f=>'f '+f.map(v=>v.i+1).join(' ')),''].join('\n'),'utf8');
    return {slabs,ss,axes,obj,mesh:{vertices:vertices.length,faces:faces.length,edges:edges.size,hollow},volumeMm3:ratio(mass6,6n)};
  }

  function gauge(slabs,w){
    let witness=null;
    for(const slab of slabs){
      const a=Math.max(slab.fromMm,w.fromMm),b=Math.min(slab.toMm,w.toMm);
      if(a>b)continue;
      for(const f of slab.core){
        const p=f[0].p.map(B),q=f[1].p.map(B),r=f[2].p.map(B),n=right(delta(q,p),delta(r,p));
        for(const u of [w.minUvMm[0],w.maxUvMm[0]])for(const v of [w.minUvMm[1],w.maxUvMm[1]])for(const at of [a,b]){
          const value=dot(n,delta([B(u),B(v),B(at)],p));
          if(value>=0n&&(!witness||witness.relation==='touch'&&value>0n))
            witness={relation:value===0n?'touch':'outside',pointUvMm:[u,v],atMm:at,spanMm:[slab.fromMm,slab.toMm],face:f.slice(0,3).map(x=>x.p)};
        }
      }
    }
    const measured=witness?'blocked':'clear';
    return {...w,measured,agrees:w.expect===measured,witness};
  }

  function hull(raw){
    const pts=[...new Map(raw.map(p=>[p.join(','),p])).values()].sort((a,b)=>a[0]===b[0]?a[1]<b[1]?-1:a[1]>b[1]?1:0:a[0]<b[0]?-1:1);
    const chain=ps=>{const o=[];for(const p of ps){while(o.length>1&&orient(o.at(-2),o.at(-1),p)<=0n)o.pop();o.push(p);}return o.slice(0,-1);};
    return [...chain(pts),...chain([...pts].reverse())];
  }
  function sliced(faces,z){
    const pts=[];let den=1n;
    for(const f of faces)for(let i=0;i<f.length;i++){
      let a=f[i].p,b=f[(i+1)%f.length].p;
      if(a[2]===b[2])continue;
      if(a[2]>b[2])[a,b]=[b,a];
      den=B(b[2]-a[2]);const d=B(z-a[2]);
      pts.push([B(a[0])*(den-d)+B(b[0])*d,B(a[1])*(den-d)+B(b[1])*d]);
    }
    return {pts:hull(pts),den};
  }
  function portable(p){
    const k=p.pts.flat().reduce((n,x)=>gcd(n,x),p.den);
    return {den:(p.den/k).toString(),uvNumerators:p.pts.map(a=>a.map(x=>(x/k).toString()))};
  }
  function slice(plan,atMm){
    const a=originals.get(plan);
    need(a&&limit(atMm,a.ss[0].atMm,a.ss.at(-1).atMm),'expected an accepted original plan and integer in-range depth');
    const st=a.ss.find(s=>s.atMm===atMm);
    const slab=st?null:a.slabs.find(s=>atMm>s.fromMm&&atMm<s.toMm);
    const profile=k=>st?st[k]&&{pts:st[k].map(p=>p.uv.map(B)),den:1n}:slab[k]&&sliced(slab[k],atMm);
    const outer=profile('outer'),core=profile('core');
    const m=area(outer.pts)-(core?area(core.pts):0n);
    return {...E,state:'section',atMm:norm(atMm),axes:a.axes,outer:portable(outer),core:core?portable(core):null,materialAreaMm2:ratio(m,2n*outer.den**2n)};
  }

  function plan(spec,opts={}){
    const {shape,ww,hollow}=read(spec,opts),x=hollow?skin(shape):null;
    if(x)return refuse('thin_or_crossed_skin',x);
    const a=build(shape,hollow);
    if(a.reason)return refuse(a.reason,a.atMm===undefined?{}:{atMm:a.atMm});
    const witnesses=ww.map(w=>gauge(a.slabs,w)),result={mesh:a.mesh,axes:a.axes,volumeMm3:a.volumeMm3,minSkinMm:hollow?shape.minSkinMm:null,witnesses};
    if(witnesses.some(w=>!w.agrees))return refuse('gauge_disagrees',result);
    const manifest={format:'auteur.scenic-loft/1',sourceSha256:sha(canonical(shape)),objSha256:sha(a.obj),objBytes:a.obj.length};
    const p={...E,state:'authored',witnessVerdict:witnesses.length?'agrees':'not_supplied',...result,manifest};
    originals.set(p,a);
    return p;
  }
  function check(spec,m,opts={}){
    record(m,['format','sourceSha256','objSha256','objBytes'],'manifest');
    const hex=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
    need(m.format==='auteur.scenic-loft/1'&&hex(m.sourceSha256)&&hex(m.objSha256)&&limit(m.objBytes,1,1_000_000),'invalid manifest');
    const p=plan(spec,opts);
    if(p.state!=='authored')return p;
    if(canonical(m)!==canonical(p.manifest))return refuse('manifest_mismatch',{sourceMatches:m.sourceSha256===p.manifest.sourceSha256});
    return {...p,state:'reproduced'};
  }
  function page(p,opts={}){
    record(opts,['offset','length'],'byte options');
    const a=originals.get(p),{offset=0,length=4608}=opts;
    need(a&&limit(offset,0,a.obj.length)&&limit(length,1,4608),'expected original plan and valid byte window');
    const b=a.obj.subarray(offset,offset+length);
    return {...E,state:'page',offset,next:offset+b.length<a.obj.length?offset+b.length:null,total:a.obj.length,sha256:sha(a.obj),base64:b.toString('base64')};
  }
  return {globals:{scenicLoft:{plan,slice,page,check}},scenicLoftObj:p=>originals.has(p)?Buffer.from(originals.get(p).obj):null};
}
