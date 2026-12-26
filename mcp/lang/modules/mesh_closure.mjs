// An explicit, local topology repair for supplied virtual OBJ artwork only.
import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';

const tags=['native OBJ repair','virtual mesh boundaries','explicit coincident weld','pinned planar cap','protected opening','independent closure','UV preservation','offline'];
const sample='const obj="v 0 0 0\\nv 1 0 0\\nv 0 1 0\\nv 0 0 1\\nf 1 2 4\\nf 2 3 4\\nf 3 1 4\\n";const s=meshClosure.scan(obj);const options={caps:[{loop:s.loops[0].sha256,group:"virtual_patch"}],requireClosed:true};';
export const api=[
  {name:'meshClosure.scan',sig:'meshClosure.scan(obj,{welds?}?)',tags,
    returns:'{state,reason?,loops?,topology?,sourceSha256,executed:false,visualConfirmed:null}',
    summary:'Offline: inspect boundary loops in authored native OBJ, optionally with only named coincident vertex welds. Show precise loop pins without guessing missing art or resolving external assets. See docs/mesh-closure.md.',
    example:sample+'return s;'},
  {name:'meshClosure.plan',sig:'meshClosure.plan(obj,{welds?,caps?,keepOpen?,requireClosed?})',tags,
    returns:'{state,reason?,topology?,sourceFaces?,closures?,manifest?,executed:false,visualConfirmed:null}',
    summary:'Offline: close only named simple planar boundary loops; preserve existing face groups and corner UVs, keep nominated loops open, and refuse intersections between new caps and supplied faces. No actual model manufacturing or game. See docs/mesh-closure.md.',
    example:sample+'const p=meshClosure.plan(obj,options);return {state:p.state,topology:p.topology,manifest:p.manifest};'},
  {name:'meshClosure.page',sig:'meshClosure.page(original,{offset=0,length=4608}?)',tags,
    returns:'{state,offset,next,total,sha256,base64,executed:false,visualConfirmed:null}',
    summary:'Page exact repaired native OBJ bytes. Use tools/export/export-mesh-closure.mjs for complete local source and retained artifact comparison.',
    example:sample+'return meshClosure.page(meshClosure.plan(obj,options),{length:96});'},
  {name:'meshClosure.check',sig:'meshClosure.check(obj,options,manifest)',tags,
    returns:'{state,reason?,topology?,sourceFaces?,manifest?,executed:false,visualConfirmed:null}',
    summary:'Rebuild the same permitted weld and cap actions and compare independently retained source, options and native bytes. No runtime guarantee or global self-intersection certification.',
    example:sample+'const p=meshClosure.plan(obj,options);const r=meshClosure.check(obj,options,p.manifest);return {state:r.state,topology:r.topology};'},
];

const E={source:'supplied_virtual_obj',executed:false,visualConfirmed:null,worldClearance:null};
const decimal=/^([+-]?)(?:(\d+)(?:\.(\d{0,9}))?|\.(\d{1,9}))$/;
const identifier=/^[A-Za-z0-9._-]{1,48}$/;
const hex=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s);
const valid=(s,re=identifier)=>typeof s==='string'&&re.test(s);
const lint=(x,a,b)=>Number.isInteger(x)&&x>=a&&x<=b;
const B=BigInt,abs=a=>a<0n?-a:a,sign=a=>a<0n?-1n:a>0n?1n:0n;
const scale=1_000_000_000n;
const maxCapVertices=64,maxSourceTriangles=6000,maxCollisionPairs=160_000;
const sha=b=>createHash('sha256').update(b).digest('hex');
const canon=x=>Array.isArray(x)?'['+x.map(canon).join(',')+']':x!==null&&typeof x==='object'?'{' + Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canon(x[k])).join(',')+'}':JSON.stringify(x);
const keyPair=(a,b)=>Math.min(a,b)+'/'+Math.max(a,b);
const between=(p,a,b)=>(a<=p&&p<=b)||(b<=p&&p<=a);
const dot=(a,b)=>a.reduce((s,n,i)=>s+n*b[i],0n);
const sub=(a,b)=>a.map((v,k)=>v-b[k]);
const cross=(a,b)=>a.map((_,k)=>a[(k+1)%3]*b[(k+2)%3]-a[(k+2)%3]*b[(k+1)%3]);
const det=(a,b,c)=>dot(a,cross(b,c));
const eq=(a,b)=>a.every((v,k)=>v===b[k]);
const orient=(a,b,c,u,v)=>(b[u]-a[u])*(c[v]-a[v])-(b[v]-a[v])*(c[u]-a[u]);
function gcd(a,b){a=abs(a);b=abs(b);while(b)[a,b]=[b,a%b];return a;}
function fraction(n,d){const k=gcd(n,d);return {num:(n/k).toString(),den:(d/k).toString()};}
function homogeneous(n,d=1n){
  if(d<0n){n=n.map(x=>-x);d=-d;}
  const k=n.reduce((g,a)=>gcd(g,a),d);
  return {n:n.map(v=>v/k),d:d/k};
}
const hpKey=p=>p.n.concat(p.d).join('/');
const hpSame=(p,q)=>p.d===q.d&&eq(p.n,q.n);
const turn=(p,n,d)=>dot(p,n)-d;
function crossing(a,b,x,y){
  return homogeneous(b.n.map((v,k)=>x*v-y*a.n[k]),x*b.d-y*a.d);
}
function coordinate(s){
  const m=decimal.exec(s);
  if(!m)return null;
  const n=B(m[2]??'0')*scale+B((m[3]??m[4]??'').padEnd(9,'0'));
  return m[1]==='-'?-n:n;
}
function asMetres(x){
  const k=abs(x),frac=(k%scale).toString().padStart(9,'0').replace(/0+$/,'');
  return (x<0n?'-':'')+(k/scale).toString()+(frac?'.'+frac:'');
}

export function install({GtaError}){
  const held=new WeakMap();
  const need=(v,s)=>{if(!v)throw new GtaError('meshClosure: '+s);};
  const no=(reason,rest={})=>({...E,state:'blocked',reason,...rest});
  const bounded=(reason,rest={})=>({...E,state:'inconclusive',reason,...rest});
  function record(v,allowed,kind){
    need(v!==null&&typeof v==='object'&&!isProxy(v)&&!Array.isArray(v),kind+' must be a plain record');
    for(const k of Object.keys(v))need(allowed.includes(k)&&Object.hasOwn(Object.getOwnPropertyDescriptor(v,k),'value'),kind+' has unsupported or computed field '+k);
  }
  function list(v,a,b,kind){
    need(Array.isArray(v)&&!isProxy(v)&&v.length>=a&&v.length<=b,kind+' requires '+a+'..'+b+' rows');
    return Array.from({length:v.length},(_,i)=>{const a=Object.getOwnPropertyDescriptor(v,String(i));need(a&&Object.hasOwn(a,'value'),kind+' must be dense');return a.value;});
  }
  function opts(o,readOnly){
    record(o,readOnly?['welds']:['welds','caps','keepOpen','requireClosed'],'options');
    const welds=list(o.welds??[],0,32,'welds').map(x=>{
      record(x,['keep','merge'],'weld');
      const merge=list(x.merge,1,8,'weld sources');
      need(lint(x.keep,1,4096)&&merge.every(i=>lint(i,1,4096)),'weld needs positive original position indices');
      return {keep:x.keep,merge:merge.sort((a,b)=>a-b)};
    }).sort((a,b)=>a.keep-b.keep);
    const all=welds.flatMap(w=>[w.keep,...w.merge]);
    need(new Set(all).size===all.length,'weld groups may not overlap or chain');
    if(readOnly)return {welds};
    const caps=list(o.caps??[],0,8,'caps').map(c=>{
      record(c,['loop','group'],'cap');need(hex(c.loop)&&valid(c.group),'cap needs exact loop SHA-256 and a simple group name');
      return {loop:c.loop,group:c.group};
    }).sort((a,b)=>a.loop<b.loop?-1:a.loop>b.loop?1:0);
    const keepOpen=list(o.keepOpen??[],0,24,'keepOpen').sort();
    need(keepOpen.every(hex)&&new Set(keepOpen).size===keepOpen.length,'keepOpen requires unique loop hashes');
    const chosen=new Set(caps.map(c=>c.loop));
    need(chosen.size===caps.length&&new Set(caps.map(c=>c.group)).size===caps.length&&!keepOpen.some(x=>chosen.has(x)),'caps require distinct pins, distinct groups and no keepOpen overlap');
    const requireClosed=o.requireClosed??false;
    need(typeof requireClosed==='boolean','requireClosed must be boolean');
    return {welds,caps,keepOpen,requireClosed};
  }

  function parse(obj){
    need(typeof obj==='string'&&obj.length>0&&Buffer.byteLength(obj,'utf8')<=150_000,'expected bounded inline native OBJ text');
    const points=[],uv=[],norm=[],faces=[];
    let state={object:'Source',group:'default',material:null,smooth:'off'};
    function index(s,count,kind){
      need(valid(s,/^-?[1-9][0-9]{0,5}$/),kind+' index is invalid');
      const n=Number(s),i=n<0?count+n:n-1;
      need(i>=0&&i<count,kind+' index must refer to an already declared row');return i;
    }
    const lines=obj.split(/\r?\n/);
    for(let i=0;i<lines.length;i++){
      const row=lines[i].split('#',1)[0].trim();
      if(!row)continue;
      need(row.length<=4096,'OBJ row exceeds bounded width');
      const [tag,...a]=row.split(/\s+/), where=' at OBJ row '+(i+1);
      if(tag==='v'){
        const xyz=a.map(coordinate);
        need(a.length===3&&xyz.every(x=>x!==null&&abs(x)<=1_000n*scale)&&points.length<4096,'invalid exact 3D position'+where);
        points.push(xyz);
      }else if(tag==='vt'||tag==='vn'){
        const target=tag==='vt'?uv:norm;
        need((tag==='vt'?(a.length===2||a.length===3):a.length===3)&&a.every(s=>valid(s,decimal)&&Math.abs(Number(s))<=100000)&&target.length<4096,'invalid bounded UV/normal numeric row'+where);
        target.push(a);
      }else if(tag==='f'){
        need(a.length>=3&&a.length<=16&&faces.length<2048,'unsupported face size or count'+where);
        const corners=a.map(s=>{
          const p=s.split('/');
          need(p.length>=1&&p.length<=3&&(p.length===1||p.length===2&&p[1]||p.length===3&&p[2]),'invalid corner reference'+where);
          return {v:index(p[0],points.length,'position'),t:p[1]?index(p[1],uv.length,'UV'):null,n:p[2]?index(p[2],norm.length,'normal'):null};
        });
        need(new Set(corners.map(v=>v.v)).size===corners.length,'face repeats a position index'+where);faces.push({corners,state});
      }else if(['o','g','usemtl','s'].includes(tag)){
        need(a.length===1&&valid(a[0]),'expected simple label'+where);
        if(tag==='s')need(valid(a[0],/^(off|on|[0-9]{1,8})$/),'invalid smoothing label'+where);
        const k={o:'object',g:'group',usemtl:'material',s:'smooth'}[tag];state={...state,[k]:a[0]};
      }else need(false,'unsupported OBJ directive '+tag+where);
    }
    need(faces.length>=1,'OBJ needs at least one supported polygon');
    return {points,uv,norm,faces,sourceSha256:sha(obj)};
  }
  function from(obj,welds){
    const m=parse(obj),remap=m.points.map((_,i)=>i);
    for(const w of welds){
      const p=m.points[w.keep-1];
      if(!p||w.merge.some(i=>!m.points[i-1]||!eq(p,m.points[i-1])))return {...m,error:{reason:'weld_not_coincident',keep:w.keep,merge:w.merge}};
      for(const i of w.merge)remap[i-1]=w.keep-1;
    }
    const faces=m.faces.map(f=>({...f,corners:f.corners.map(v=>({...v,v:remap[v.v]}))}));
    const k=faces.findIndex(f=>new Set(f.corners.map(v=>v.v)).size!==f.corners.length);
    return k<0?{...m,faces,remap}:{...m,error:{reason:'weld_collapses_face',face:k+1}};
  }

  function topology(faces,points){
    const edges=new Map(),fans=new Map();
    for(let t=0;t<faces.length;t++){
      const f=faces[t].corners.map(v=>v.v);
      for(let j=0;j<f.length;j++){
        const a=f[j],b=f[(j+1)%f.length],p=f[(j+f.length-1)%f.length],k=keyPair(a,b);
        const uses=edges.get(k)??[];uses.push({a,b,t});edges.set(k,uses);
        const f0=fans.get(a)??{next:new Map(),in:new Set()};
        if(f0.next.has(p)||f0.in.has(b))return {error:{reason:'ambiguous_vertex_fan',vertex:a+1}};
        f0.next.set(p,b);f0.in.add(b);fans.set(a,f0);
      }
    }
    const boundary=new Map(),incoming=new Set();
    for(const v of edges.values()){
      if(v.length>2)return {error:{reason:'non_manifold_edge',vertices:[v[0].a+1,v[0].b+1]}};
      if(v.length===2&&v[0].a===v[1].a)return {error:{reason:'inconsistent_winding',vertices:[v[0].a+1,v[0].b+1]}};
      if(v.length===1){
        const {a,b,t}=v[0];
        if(boundary.has(a)||incoming.has(b))return {error:{reason:'branching_boundary',vertex:a+1}};
        boundary.set(a,{a,b,t});incoming.add(b);
      }
    }
    for(const [vertex,{next,in:inside}] of fans){
      const open=[...next.keys()].filter(k=>!inside.has(k));
      const first=open[0]??next.keys().next().value;
      let at=first,count=0;
      do {at=next.get(at);count++;} while(at!==undefined&&at!==first&&count<=next.size);
      if(open.length>1||count!==next.size+(open.length?1:0)||(open.length?at!==undefined:at!==first))
        return {error:{reason:'disconnected_vertex_fan',vertex:vertex+1}};
    }
    const loops=[],seen=new Set();
    for(const start of [...boundary.keys()].sort((a,b)=>a-b)){
      if(seen.has(start))continue;
      let a=start;const ids=[],uses=[];
      do {
        if(seen.has(a)||!boundary.has(a))return {error:{reason:'unclosed_boundary',vertex:a+1}};
        const b=boundary.get(a);seen.add(a);ids.push(a);uses.push(b);a=b.b;
      }while(a!==start);
      const pin=sha(canon(ids.map(i=>({i:i+1,nm:points[i].map(String)}))));
      loops.push({pin,ids,uses});
    }
    return {loops,stats:{closed:loops.length===0,loops:loops.length,boundaryEdges:boundary.size,vertices:fans.size,edges:edges.size,faces:faces.length}};
  }

  function polygonPlane(ids,P){
    const a=P[ids[0]],b=P[ids[1]];
    let n=null;
    for(const i of ids.slice(2)){const x=cross(sub(b,a),sub(P[i],a));if(x.some(v=>v!==0n)){n=x;break;}}
    if(!n)return null;
    const d=dot(n,a);
    if(ids.some(i=>dot(n,P[i])!==d))return null;
    const k=n.reduce((b,x,j)=>abs(x)>abs(n[b])?j:b,0);
    return {n,d,u:(k+1)%3,v:(k+2)%3};
  }
  function on2(a,b,p,{u,v}){
    return orient(a,b,p,u,v)===0n&&between(p[u],a[u],b[u])&&between(p[v],a[v],b[v]);
  }
  function contact2(a,b,c,d,h){
    const x=orient(a,b,c,h.u,h.v),y=orient(a,b,d,h.u,h.v),z=orient(c,d,a,h.u,h.v),w=orient(c,d,b,h.u,h.v);
    return x*y<0n&&z*w<0n||on2(a,b,c,h)||on2(a,b,d,h)||on2(c,d,a,h)||on2(c,d,b,h);
  }
  function triSign(ps,h){return sign(orient(ps[0],ps[1],ps[2],h.u,h.v));}
  function ear(ids,P,h){
    const raw=ids.map(i=>P[i]),{u,v}=h;
    if(new Set(raw.map(p=>p.join('/'))).size!==ids.length)return null;
    const area=raw.reduce((s,p,i)=>s+p[u]*raw[(i+1)%raw.length][v]-p[v]*raw[(i+1)%raw.length][u],0n),sg=sign(area);
    if(!sg)return null;
    for(let i=0;i<raw.length;i++)for(let j=i+1;j<raw.length;j++){
      const a=(i+1)%raw.length,b=(j+1)%raw.length;
      if(a!==j&&b!==i&&contact2(raw[i],raw[a],raw[j],raw[b],h))return null;
    }
    const rr=[...ids],tris=[];
    while(rr.length>3){
      let pick=-1;
      for(let i=0;i<rr.length;i++){
        const k=[rr[(i+rr.length-1)%rr.length],rr[i],rr[(i+1)%rr.length]],q=k.map(j=>P[j]);
        if(orient(...q,u,v)*sg<=0n)continue;
        if(rr.some(j=>!k.includes(j)&&q.every((p,i)=>orient(p,q[(i+1)%3],P[j],u,v)*sg>=0n)))continue;
        pick=i;tris.push(k);break;
      }
      if(pick<0)return null;
      rr.splice(pick,1);
    }
    if(!triSign(rr.map(i=>P[i]),h))return null;
    tris.push(rr);return tris;
  }
  function openLoops(t,m){
    return t.loops.map(l=>{
      const h=polygonPlane(l.ids,m.points);
      return {sha256:l.pin,vertices:l.ids.map(i=>i+1),pointsMetres:l.ids.map(i=>m.points[i].map(asMetres)),
        planar:!!h,cappableOutline:l.ids.length>maxCapVertices?null:!!h&&!!ear(l.ids,m.points,h)};
    });
  }

  // Clip an exact source triangle-plane segment against one added cap triangle.
  function inside(p,C,h,sg){
    const {u,v}=h;
    return C.every((a,i)=>{
      const b=C[(i+1)%3];
      const q=(b[u]-a[u])*(p.n[v]-a[v]*p.d)-(b[v]-a[v])*(p.n[u]-a[u]*p.d);
      return q*sg>=0n;
    });
  }
  function window(a,b,C,h,sg){
    const {u,v}=h;
    for(let i=0;i<3;i++){
      const c=C[i],d=C[(i+1)%3];
      const edge=p=>((d[u]-c[u])*(p.n[v]-c[v]*p.d)-(d[v]-c[v])*(p.n[u]-c[u]*p.d))*sg;
      const x=edge(a),y=edge(b);
      if(x<0n&&y<0n)return null;
      if(x<0n)a=y===0n?b:crossing(a,b,x,y);
      else if(y<0n)b=x===0n?a:crossing(a,b,x,y);
    }
    return [a,b];
  }
  function containsPointOn(p,a,b){
    const q=sub(p.n,a.map(x=>x*p.d));
    return cross(q,sub(b,a)).every(x=>x===0n)&&p.n.every((x,k)=>between(x,a[k]*p.d,b[k]*p.d));
  }
  function allowedContact(a,b,ii,oo,loopEdges,loopVertices,P){
    if(hpSame(a,b)){
      return a.d===1n&&ii.some(i=>loopVertices.has(i)&&oo.includes(i)&&eq(P[i],a.n));
    }
    for(let i=0;i<3;i++){
      const x=oo[i],y=oo[(i+1)%3];
      if(loopEdges.has(keyPair(x,y))&&containsPointOn(a,P[x],P[y])&&containsPointOn(b,P[x],P[y]))return true;
    }
    return false;
  }
  function coplanar(C,O,h){
    let touches=false;
    const {u,v}=h;
    for(const tri of [C,O])for(let i=0;i<3;i++){
      const a=tri[i],b=tri[(i+1)%3],project=p=>orient(a,b,p,u,v);
      const x=C.map(project).sort((a,b)=>Number(sign(a-b))),y=O.map(project).sort((a,b)=>Number(sign(a-b)));
      const hi=x[2]<y[2]?x[2]:y[2],lo=x[0]>y[0]?x[0]:y[0];
      if(hi<lo)return null;if(hi===lo)touches=true;
    }
    if(!touches)return {hit:'coplanar_overlap'};
    const pts=new Map();
    for(let i=0;i<3;i++)for(let j=0;j<3;j++){
      const a=C[i],b=C[(i+1)%3],c=O[j],d=O[(j+1)%3];
      for(const [p,x,y] of [[a,c,d],[b,c,d],[c,a,b],[d,a,b]])if(on2(x,y,p,h))pts.set(p.join('/'),p);
    }
    const r=[...pts.values()].sort((a,b)=>Number(sign(a[u]-b[u])||sign(a[v]-b[v])));
    return r.length?{pair:[homogeneous(r[0]),homogeneous(r.at(-1))]}:{hit:'coplanar_contact_unresolved'};
  }
  function intersects(ii,oo,h,loopEdges,loopVertices,P){
    const C=ii.map(i=>P[i]),O=oo.map(i=>P[i]),values=O.map(p=>turn(p,h.n,h.d));
    if(values.every(x=>x>0n)||values.every(x=>x<0n))return null;
    let pair;
    if(values.every(x=>x===0n)){
      const r=coplanar(C,O,h);
      if(!r)return null;if(r.hit)return r.hit;pair=r.pair;
    }else{
      const pts=new Map();
      for(let i=0;i<3;i++){
        const j=(i+1)%3,x=values[i],y=values[j];
        const p=x===0n?homogeneous(O[i]):x*y<0n?crossing(homogeneous(O[i]),homogeneous(O[j]),x,y):null;
        if(p)pts.set(hpKey(p),p);
      }
      const a=[...pts.values()],sg=triSign(C,h);
      if(a.length===1)pair=inside(a[0],C,h,sg)?[a[0],a[0]]:null;
      else if(a.length===2)pair=window(a[0],a[1],C,h,sg);
      if(!pair)return null;
    }
    return allowedContact(...pair,ii,oo,loopEdges,loopVertices,P)?null:'unapproved_cap_contact';
  }

  function extents(ids,P){
    const p=ids.map(i=>P[i]),min=[...p[0]],max=[...p[0]];
    for(const a of p.slice(1))for(let k=0;k<3;k++){
      if(a[k]<min[k])min[k]=a[k];if(a[k]>max[k])max[k]=a[k];
    }
    return {min,max};
  }
  function overlapping(a,b){return a.min.every((x,k)=>x<=b.max[k]&&b.min[k]<=a.max[k]);}

  function exportObj(m,faces){
    const lines=['# Auteur explicit virtual OBJ closure; coordinates in metres'];
    const target=new Map();
    for(let i=0;i<m.points.length;i++)if(m.remap[i]===i){target.set(i,target.size+1);lines.push('v '+m.points[i].map(asMetres).join(' '));}
    lines.push(...m.uv.map(a=>'vt '+a.join(' ')),...m.norm.map(a=>'vn '+a.join(' ')));
    let last={};
    for(const f of faces){
      for(const [k,t] of [['object','o'],['group','g'],['material','usemtl'],['smooth','s']]){
        if(f.state[k]===last[k]||f.state[k]===null&&(last[k]===null||last[k]===undefined))continue;
        lines.push(t+' '+(f.state[k]??'Unassigned'));
      }
      last=f.state;
      lines.push('f '+f.corners.map(c=>{
        const v=target.get(c.v),t=c.t===null?'':String(c.t+1),n=c.n===null?'':String(c.n+1);
        return n?v+'/'+t+'/'+n:t?v+'/'+t:String(v);
      }).join(' '));
    }
    return Buffer.from(lines.join('\n')+'\n','utf8');
  }
  function scan(obj,options={}){
    const o=opts(options,true),m=from(obj,o.welds);
    if(m.error)return no(m.error.reason,{...m.error,sourceSha256:m.sourceSha256});
    const t=topology(m.faces,m.points);
    if(t.error)return no(t.error.reason,{...t.error,sourceSha256:m.sourceSha256});
    return {...E,state:'scanned',sourceSha256:m.sourceSha256,topology:t.stats,loops:openLoops(t,m)};
  }
  function plan(obj,options={}){
    const o=opts(options,false),m=from(obj,o.welds);
    if(m.error)return no(m.error.reason,{...m.error,sourceSha256:m.sourceSha256});
    const before=topology(m.faces,m.points),x0=m.sourceSha256;
    if(before.error)return no(before.error.reason,{...before.error,sourceSha256:x0});
    const loopMap=new Map(before.loops.map(l=>[l.pin,l]));
    if([...o.caps.map(c=>c.loop),...o.keepOpen].some(l=>!loopMap.has(l)))return no('unknown_loop_pin',{sourceSha256:x0,available:before.loops.map(l=>l.pin)});
    if(o.caps.some(c=>m.faces.some(f=>f.state.group===c.group)))return no('cap_group_conflicts_with_source',{sourceSha256:x0});
    for(const c of o.caps)if(loopMap.get(c.loop).ids.length>maxCapVertices)return bounded('cap_vertex_budget',{loop:c.loop,limit:maxCapVertices,sourceSha256:x0});
    const tris=[];
    for(const [i,f] of m.faces.entries()){
      const a=f.corners.map(v=>v.v),h=polygonPlane(a,m.points),r=h&&ear(a,m.points,h);
      if(!r)return no('source_face_not_supported',{face:i+1,sourceSha256:x0});
      tris.push(...r.map(x=>({ids:x,face:i+1,box:extents(x,m.points)})));
      if(tris.length>maxSourceTriangles)return bounded('source_triangle_budget',{limit:maxSourceTriangles,sourceSha256:x0});
    }
    const sourceFaces=m.faces.length,added=[],closures=[];let collisionPairs=0;
    for(const c of o.caps){
      const l=loopMap.get(c.loop),a=l.ids.toReversed(),h=polygonPlane(a,m.points),rr=h&&ear(a,m.points,h);
      if(!rr)return no(h?'cap_outline_not_simple':'cap_not_planar',{loop:c.loop,sourceSha256:x0});
      const loopEdges=new Set(l.uses.map(e=>keyPair(e.a,e.b))),loopVertices=new Set(l.ids);
      for(const tri of rr){
        const box=extents(tri,m.points);
        for(const old of tris)if(overlapping(box,old.box)){
          if(++collisionPairs>maxCollisionPairs)return bounded('collision_pair_budget',{loop:c.loop,limit:maxCollisionPairs,sourceSha256:x0});
          const hit=intersects(tri,old.ids,h,loopEdges,loopVertices,m.points);
          if(hit)return no('cap_intersects_source',{loop:c.loop,group:c.group,face:old.face,kind:hit,sourceSha256:x0});
        }
      }
      for(const tri of rr){
        const f={corners:tri.map(v=>({v,t:null,n:null})),state:{object:'Closure',group:c.group,material:null,smooth:'off'}};
        added.push(f);tris.push({ids:tri,face:sourceFaces+added.length,box:extents(tri,m.points)});
      }
      closures.push({loop:c.loop,group:c.group,triangles:rr.length,vertices:l.ids.map(i=>i+1)});
    }
    const faces=[...m.faces,...added],post=topology(faces,m.points);
    if(post.error)return no(post.error.reason,{...post.error,sourceSha256:x0});
    const expected=before.loops.filter(l=>!o.caps.some(c=>c.loop===l.pin)).map(l=>l.pin).sort();
    const remain=post.loops.map(l=>l.pin).sort();
    if(canon(expected)!==canon(remain)||o.keepOpen.some(l=>!remain.includes(l)))return no('unexpected_boundary_change',{sourceSha256:x0});
    if(o.requireClosed&&!post.stats.closed)return no('still_open',{loops:remain,sourceSha256:x0});
    const volume=post.stats.closed?fraction(tris.reduce((n,t)=>n+det(...t.ids.map(i=>m.points[i])),0n),6n*scale**3n):null;
    const b=exportObj(m,faces),manifest={format:'auteur.mesh-closure/1',sourceSha256:x0,decisionSha256:sha(canon(o)),objSha256:sha(b),objBytes:b.length};
    const p={...E,state:'authored',sourceFaces,addedFaces:added.length,topology:post.stats,closures,keptOpen:remain,signedVolumeM3:volume,
      original:{uvRows:m.uv.length,normalRows:m.norm.length,coincidentPositionsWelded:m.remap.filter((x,i)=>x!==i).length},manifest};
    held.set(p,b);return p;
  }
  function page(p,options={}){
    record(options,['offset','length'],'byte options');
    const a=held.get(p),{offset=0,length=4608}=options;
    need(a&&lint(offset,0,a.length)&&lint(length,1,4608),'expected accepted original and bounded byte window');
    const b=a.subarray(offset,offset+length);
    return {...E,state:'page',offset,next:offset+b.length<a.length?offset+b.length:null,total:a.length,sha256:sha(a),base64:b.toString('base64')};
  }
  function check(obj,o,m){
    record(m,['format','sourceSha256','decisionSha256','objSha256','objBytes'],'manifest');
    need(m.format==='auteur.mesh-closure/1'&&[m.sourceSha256,m.decisionSha256,m.objSha256].every(hex)&&lint(m.objBytes,1,4_000_000),'invalid repair manifest');
    const p=plan(obj,o);
    if(p.state!=='authored')return p;
    if(canon(m)!==canon(p.manifest))return no('manifest_mismatch',{sourceMatches:m.sourceSha256===p.manifest.sourceSha256,decisionMatches:m.decisionSha256===p.manifest.decisionSha256});
    return {...p,state:'reproduced'};
  }

  return {globals:{meshClosure:{scan,plan,page,check}},meshClosureObj:p=>held.has(p)?Buffer.from(held.get(p)):null};
}
