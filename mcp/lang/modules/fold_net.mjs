// Exact offline sheet configuration; no material, mechanism or physical folding dynamics.
import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';

const tags=['virtual fold net','crease search','stage skin','exact seam closure','scenic sheet','UV matched OBJ','editable dieline SVG','offline'];
const sample='const s={name:"book_set",root:"floor",panels:[{id:"floor",ringMm:[[0,0],[900,0],[900,700],[0,700]]},{id:"back",ringMm:[[0,700],[900,700],[900,1300],[0,1300]]}],hinges:[{parent:"floor",child:"back",edgeMm:[[0,700],[900,700]],turns:[0,1,-1]}],marks:[{id:"cue",panel:"back",fromMm:[450,1300],toMm:[450,700,600]}]};';
export const api=[
  {name:'foldNet.plan',sig:'foldNet.plan(spec)',tags,
    returns:'{state,reason?,choices?,surface?,assets?,manifest?,executed:false,visualConfirmed:null}',
    summary:'Offline: search authored quarter-turn crease choices in a flat panel net, match final full-edge closures and marks, and reject all unintended geometry intersections in the selected folded state. Exports UV-matched editable flat/folded OBJ plus SVG. No physical fold trajectory, see docs/fold-net.md.',
    example:sample+'const p=foldNet.plan(s);return {state:p.state,choices:p.choices,assets:p.manifest?.assets};'},
  {name:'foldNet.panel',sig:'foldNet.panel(original,id)',tags,
    returns:'{state,id,chartMm,worldMm,normal,motions:null,executed:false,visualConfirmed:null}',
    summary:'Read exact chart-to-world correspondence of a panel and its selected final surface normal; no physical pose or movement inferred.',
    example:sample+'return foldNet.panel(foldNet.plan(s),"back");'},
  {name:'foldNet.page',sig:'foldNet.page(original,{asset="folded",offset=0,length=4608}?)',tags,
    returns:'{state,asset,format,offset,next,total,sha256,base64,executed:false,visualConfirmed:null}',
    summary:'Page exact editable flat/folded OBJ or diagram SVG bytes. Use tools/export/export-fold-net.mjs for complete native artwork.',
    example:sample+'return foldNet.page(foldNet.plan(s),{asset:"diagram",length:128});'},
  {name:'foldNet.check',sig:'foldNet.check(spec,manifest)',tags,
    returns:'{state,reason?,choices?,surface?,manifest?,executed:false,visualConfirmed:null}',
    summary:'Rebuild exact chosen folds, UVs and diagram and compare to independently supplied source/asset pins. No collision-free transition or game claim.',
    example:sample+'const p=foldNet.plan(s);const v=foldNet.check(s,p.manifest);return {state:v.state,choices:v.choices};'},
];

const E={source:'authored_quarter_turn_panel_net',executed:false,visualConfirmed:null,worldClearance:null,motions:null};
const M=100_000;
const id=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(x);
const lint=(x,a,b)=>Number.isInteger(x)&&x>=a&&x<=b;
const norm=x=>x===0?0:x;
const sha=b=>createHash('sha256').update(b).digest('hex');
const canon=x=>Array.isArray(x)?'['+x.map(canon).join(',')+']':x!==null&&typeof x==='object'?'{' + Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canon(x[k])).join(',')+'}':JSON.stringify(x);
const key=a=>a.join('/');
const same=(a,b)=>a.length===b.length&&a.every((v,k)=>v===b[k]);
const keyPair=(a,b)=>a<b?a+'/'+b:b+'/'+a;
const less2=(a,b)=>a[0]<b[0]||a[0]===b[0]&&a[1]<b[1];
const byId=(a,b)=>a.id<b.id?-1:a.id>b.id?1:0;
const area2=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
const dot=(a,b)=>a.reduce((r,n,k)=>r+n*b[k],0);
const minus=(a,b)=>a.map((v,k)=>v-b[k]);
const plus=(a,b)=>a.map((v,k)=>v+b[k]);
const cross=(a,b)=>a.map((v,k)=>a[(k+1)%3]*b[(k+2)%3]-a[(k+2)%3]*b[(k+1)%3]);
const xy=a=>[...a,0];
const tri=(a,b,c)=>{const q=cross(b,c);return a[0]*q[0]+a[1]*q[1]+a[2]*q[2];};
const normal=r=>{const n=cross(minus(r[1],r[0]),minus(r[2],r[0]));return n.map(x=>norm(Math.sign(x)));};
const matVec=(a,x)=>a.map(v=>dot(v,x));
const matMul=(a,b)=>a.map(r=>b.map((_,k)=>dot(r,b.map(p=>p[k]))));
const plane=(r)=>{const axis=r[0].findIndex((_,k)=>r.every(v=>v[k]===r[0][k]));return {axis,at:r[0][axis]};};
const fraction=(n,d=1)=>d<0?[-n,-d]:[n,d];
const compare=(a,b)=>BigInt(a[0])*BigInt(b[1])-BigInt(b[0])*BigInt(a[1]);
const ratioString=(n,d)=>{
  let a=n<0n?-n:n,b=d;while(b)[a,b]=[b,a%b];
  return {num:(n/a).toString(),den:(d/a).toString()};
};
const intPoint=(n,d)=>n%d===0?n/d:null;
const between=(t,a,b)=>Math.min(a,b)<=t&&t<=Math.max(a,b);

export function install({GtaError}){
  const keep=new WeakMap();
  const fail=(state,reason,rest={})=>({...E,state,reason,...rest});
  const must=(v,s)=>{if(!v)throw new GtaError('foldNet: '+s);};
  function record(v,allowed,kind){
    must(v!==null&&typeof v==='object'&&!isProxy(v)&&!Array.isArray(v),kind+' must be a plain record');
    for(const k of Object.keys(v))must(allowed.includes(k)&&Object.hasOwn(Object.getOwnPropertyDescriptor(v,k),'value'),kind+' has unsupported or computed field '+k);
  }
  function list(v,lo,hi,kind){
    must(Array.isArray(v)&&!isProxy(v)&&v.length>=lo&&v.length<=hi,kind+' requires '+lo+'..'+hi+' rows');
    return Array.from({length:v.length},(_,i)=>{const p=Object.getOwnPropertyDescriptor(v,String(i));must(p&&Object.hasOwn(p,'value'),kind+' must be dense');return p.value;});
  }
  function pos(v,n,kind){
    const a=list(v,n,n,kind);must(a.every(x=>lint(x,-M,M)),kind+' needs bounded integer millimetres');
    return a.map(norm);
  }
  function ring(v){
    let a=list(v,3,16,'ringMm').map(v=>pos(v,2,'panel vertex'));
    if(a.reduce((s,p,i)=>s+p[0]*a[(i+1)%a.length][1]-p[1]*a[(i+1)%a.length][0],0)<0)a.reverse();
    for(let i=0;i<a.length;i++){
      const n=(i+1)%a.length;
      must(a.every((p,j)=>j===i||j===n||area2(a[i],a[n],p)>0),'panel rings must be ordered strict convex polygons');
    }
    const l=a.reduce((r,v,i)=>less2(v,a[r])?i:r,0);
    return [...a.slice(l),...a.slice(0,l)];
  }
  function edgeVal(v){
    const e=list(v,2,2,'edgeMm').map(p=>pos(p,2,'edge point'));
    must(!same(e[0],e[1]),'an edge must have two different points');
    return less2(e[0],e[1])?e:e.toReversed();
  }
  function directed(r,e){
    return r.map((v,i)=>[v,r[(i+1)%r.length]]).find(([a,b])=>same(a,e[0])&&same(b,e[1])||same(a,e[1])&&same(b,e[0]));
  }
  function parse(s){
    record(s,['name','root','originMm','panels','hinges','closures','marks','requireClosed','maxStates'],'spec');
    must(id(s.name)&&id(s.root),'name and root panel id are required');
    const originMm=pos(s.originMm??[0,0,0],3,'folded originMm'),maxStates=s.maxStates??1024;
    const requireClosed=s.requireClosed??false;
    must(typeof requireClosed==='boolean'&&lint(maxStates,1,4096),'requireClosed is boolean, maxStates is 1..4096');
    const panels=list(s.panels,2,12,'panels').map(p=>{
      record(p,['id','ringMm'],'panel');must(id(p.id),'invalid panel id');return {id:p.id,ringMm:ring(p.ringMm)};
    }).sort(byId);
    const ps=new Map(panels.map(p=>[p.id,p]));
    must(ps.size===panels.length&&ps.has(s.root),'unique panel ids and a real root are required');
    const occupied=new Set();
    function used(label,e){
      const k=label+':'+e.map(key).join(':');
      must(!occupied.has(k),'one role per panel edge');
      must(directed(ps.get(label).ringMm,e),'declared edge must be a whole existing panel edge');
      occupied.add(k);
    }
    const hinges=list(s.hinges,panels.length-1,panels.length-1,'hinges').map(h=>{
      record(h,['parent','child','edgeMm','turns'],'hinge');
      must(h.parent!==h.child&&ps.has(h.parent)&&ps.has(h.child)&&h.child!==s.root,'invalid hinge tree link');
      const e=edgeVal(h.edgeMm),turns=list(h.turns,1,4,'turns').map(x=>{
        must(lint(x,-2,2),'turns are authored signed quarter-turn integers');
        return x===-2?2:norm(x);
      });
      must(e[0][0]===e[1][0]||e[0][1]===e[1][1],'hinge must follow positive chart X or Y');
      must(new Set(turns).size===turns.length,'duplicate quarter-turn choices');
      used(h.parent,e);used(h.child,e);
      return {parent:h.parent,child:h.child,edgeMm:e,turns};
    }).sort((a,b)=>a.child<b.child?-1:a.child>b.child?1:0);
    must(new Set(hinges.map(h=>h.child)).size===hinges.length,'panel has multiple parents');
    const sorted=[],reach=new Set([s.root]);
    while(sorted.length<hinges.length){
      const h=hinges.find(h=>reach.has(h.parent)&&!reach.has(h.child));
      must(h,'hinge tree must be rooted and acyclic');
      sorted.push(h);reach.add(h.child);
    }
    const pairRoles=new Set(hinges.map(h=>keyPair(h.parent,h.child)));
    const closures=list(s.closures??[],0,18,'closures').map(c=>{
      record(c,['id','a','b'],'closure');must(id(c.id),'invalid closure id');
      const refs=[c.a,c.b].map(r=>{
        record(r,['panel','edgeMm'],'closure edge');must(ps.has(r.panel),'unknown closure panel');
        const edgeMm=edgeVal(r.edgeMm);used(r.panel,edgeMm);return {panel:r.panel,edgeMm};
      }).sort((a,b)=>a.panel<b.panel?-1:a.panel>b.panel?1:0);
      const [a,b]=refs,k=keyPair(a.panel,b.panel);
      must(a.panel!==b.panel&&!pairRoles.has(k),'one whole hinge or closure per panel pair');
      pairRoles.add(k);return {id:c.id,a,b};
    }).sort(byId);
    must(new Set(closures.map(c=>c.id)).size===closures.length,'duplicate closure id');
    const marks=list(s.marks??[],0,18,'marks').map(m=>{
      record(m,['id','panel','fromMm','toMm'],'mark');
      must(id(m.id)&&ps.has(m.panel),'mark must name an authored panel and id');
      const fromMm=pos(m.fromMm,2,'mark source'),toMm=pos(m.toMm,3,'mark target'),r=ps.get(m.panel).ringMm;
      must(r.every((v,i)=>area2(v,r[(i+1)%r.length],fromMm)>=0),'mark lies outside its panel');
      return {id:m.id,panel:m.panel,fromMm,toMm};
    }).sort(byId);
    must(new Set(marks.map(m=>m.id)).size===marks.length,'duplicate mark id');
    return {shape:{name:s.name,root:s.root,originMm,panels,hinges,closures,marks,requireClosed,maxStates},ps,sorted};
  }

  function pointOn(p,e){
    return cross(minus(p,e[0]),minus(e[1],e[0])).every(x=>x===0)&&p.every((m,k)=>between(m,e[0][k],e[1][k]));
  }
  function flatProject(axis,a){return a.filter((v,k)=>k!==axis);}
  const on2=(a,b,p)=>area2(a,b,p)===0&&p.every((v,k)=>between(v,a[k],b[k]));
  function coplanar(a,b,axis,allowed){
    const A=a.map(p=>flatProject(axis,p)),B=b.map(p=>flatProject(axis,p));
    let supports=false;
    for(const r of [A,B])for(let i=0;i<r.length;i++){
      const d=minus(r[(i+1)%r.length],r[i]),n=[-d[1],d[0]],f=A.map(x=>dot(x,n)),g=B.map(x=>dot(x,n));
      const amount=Math.min(Math.max(...f),Math.max(...g))-Math.max(Math.min(...f),Math.min(...g));
      if(amount<0)return null;if(amount===0)supports=true;
    }
    if(!supports)return {kind:'coplanar_overlap'};
    const pts=new Map();
    for(let i=0;i<A.length;i++)for(let j=0;j<B.length;j++){
      const k=(i+1)%A.length,l=(j+1)%B.length,x=A[i],y=A[k],z=B[j],w=B[l];
      if(area2(x,y,z)*area2(x,y,w)<0&&area2(z,w,x)*area2(z,w,y)<0)return {kind:'coplanar_contact'};
      for(const [p,e] of [[[a[i],x],[z,w]],[[a[k],y],[z,w]],[[b[j],z],[x,y]],[[b[l],w],[x,y]]]){
        if(on2(...e,p[1]))pts.set(key(p[0]),p[0]);
      }
    }
    const q=[...pts.values()];
    if(!q.length||allowed&&q.every(p=>pointOn(p,allowed)))return null;
    if(q.length===1&&a.some(v=>same(v,q[0]))&&b.some(v=>same(v,q[0])))return null;
    return {kind:'unapproved_shared_line',pointsMm:q};
  }
  function atLine(poly,axis,x,k){
    const points=[];
    for(let i=0;i<poly.length;i++){
      const a=poly[i],b=poly[(i+1)%poly.length];
      if(a[axis]===x)points.push(fraction(a[k]));
      if(a[axis]!==b[axis]&&x!==a[axis]&&x!==b[axis]&&between(x,a[axis],b[axis])){
        const d=b[axis]-a[axis];points.push(fraction(a[k]*d+(x-a[axis])*(b[k]-a[k]),d));
      }
    }
    if(!points.length)return null;
    return points.reduce(([lo,hi],p)=>[compare(p,lo)<0n?p:lo,compare(p,hi)>0n?p:hi],[points[0],points[0]]);
  }
  function touch(a,b,allowed){
    const x=plane(a),y=plane(b);
    if(x.axis===y.axis)return x.at===y.at?coplanar(a,b,x.axis,allowed):null;
    const k=3-x.axis-y.axis,A=atLine(a,y.axis,y.at,k),B=atLine(b,x.axis,x.at,k);
    if(!A||!B)return null;
    const lo=compare(A[0],B[0])>0n?A[0]:B[0],hi=compare(A[1],B[1])<0n?A[1]:B[1],c=compare(lo,hi);
    if(c>0n)return null;
    if(allowed&&allowed.every(p=>p[x.axis]===x.at&&p[y.axis]===y.at)&&
      compare(lo,fraction(Math.min(allowed[0][k],allowed[1][k])))>=0n&&compare(hi,fraction(Math.max(allowed[0][k],allowed[1][k])))<=0n)return null;
    if(c===0n){
      const p=[0,0,0];p[x.axis]=x.at;p[y.axis]=y.at;p[k]=intPoint(...lo);
      if(p[k]!==null&&a.some(v=>same(v,p))&&b.some(v=>same(v,p)))return null;
    }
    return {kind:c===0n?'unapproved_point_contact':'unapproved_crossing',line:{axis:'xyz'[k],fromMm:ratioString(BigInt(lo[0]),BigInt(lo[1])),toMm:ratioString(BigInt(hi[0]),BigInt(hi[1]))}};
  }
  function checkPairs(panels,world,authorized){
    for(let i=0;i<panels.length;i++)for(let j=i+1;j<panels.length;j++){
      const a=panels[i],b=panels[j],v=touch(world.get(a.id),world.get(b.id),authorized.get(keyPair(a.id,b.id)));
      if(v)return {between:[a.id,b.id],...v,planes:[a,b].map(p=>{const e=plane(world.get(p.id));return {panel:p.id,axis:'xyz'[e.axis],atMm:e.at};})};
    }
    return null;
  }

  const I=[[1,0,0],[0,1,0],[0,0,1]];
  function rotation(axis,q){
    const [c,s]=q===0?[1,0]:q===2?[-1,0]:q===1?[0,1]:[0,-1];
    return axis===0?[[1,0,0],[0,c,-s],[0,s,c]]:[[c,0,s],[0,1,0],[-s,0,c]];
  }
  const apply=(f,p)=>plus(matVec(f.R,xy(p)),f.t).map(norm);
  function frame(parent,edge,q){
    const a=xy(edge[0]),R=rotation(edge[0][1]===edge[1][1]?0:1,q);
    return {R:matMul(parent.R,R),t:plus(parent.t,matVec(parent.R,minus(a,matVec(R,a))))};
  }
  function closure(c,frames,ps){
    const directedEdge=r=>directed(ps.get(r.panel).ringMm,r.edgeMm).map(p=>apply(frames.get(r.panel),p));
    const a=directedEdge(c.a),b=directedEdge(c.b);
    return {agrees:same(a[0],b[1])&&same(a[1],b[0]),a,b};
  }
  function surface(world){
    const e=new Map(),fans=new Map();let total=0n;
    for(const r of world.values()){
      for(let i=1;i<r.length-1;i++)total+=tri(r[0].map(BigInt),r[i].map(BigInt),r[i+1].map(BigInt));
      for(let i=0;i<r.length;i++){
        const a=key(r[i]),b=key(r[(i+1)%r.length]),p=key(r[(i+r.length-1)%r.length]),k=keyPair(a,b);
        const d=e.get(k)??{n:0,sign:0};d.n++;d.sign+=a<b?1:-1;e.set(k,d);
        const f=fans.get(a)??new Map();f.set(p,b);fans.set(a,f);
      }
    }
    const edges=[...e.values()],unmatched=edges.filter(a=>a.n===1).length;
    let manifold=edges.every(a=>a.n===1||a.n===2&&a.sign===0);
    if(!unmatched&&manifold)for(const f of fans.values()){
      const x=f.keys().next().value;let n=x,i=0;
      do{n=f.get(n);i++;}while(n!==undefined&&n!==x&&i<=f.size);
      if(n!==x||i!==f.size){manifold=false;break;}
    }
    const closed=unmatched===0&&manifold;
    return {closed,manifoldEdges:manifold,unmatchedEdges:unmatched,
      signedVolumeMm3:closed?ratioString(total,6n):null};
  }

  function flatShape(shape){
    const rings=new Map(shape.panels.map(p=>[p.id,p.ringMm.map(xy)])),allowed=new Map();
    for(const h of shape.hinges)allowed.set(keyPair(h.parent,h.child),h.edgeMm.map(xy));
    for(const c of shape.closures)if(c.a.edgeMm.every((e,i)=>same(e,c.b.edgeMm[i])))allowed.set(keyPair(c.a.panel,c.b.panel),c.a.edgeMm.map(xy));
    return {rings,error:checkPairs(shape.panels,rings,allowed)};
  }

  function solve({shape,ps,sorted}){
    const attempted={},frames=new Map([[shape.root,{R:I,t:shape.originMm}]]),choices=[];
    let attempts=0,deadEnd=null,limit=false,result=null;
    function inspect(){
      attempts++;
      const allowed=new Map();
      for(const h of sorted)allowed.set(keyPair(h.parent,h.child),h.edgeMm.map(p=>apply(frames.get(h.parent),p)));
      const closures=[];
      for(const c of shape.closures){
        const e=closure(c,frames,ps);
        if(!e.agrees)return {kind:'closure_miss',id:c.id,between:[c.a.panel,c.b.panel],edgesMm:[e.a,e.b]};
        allowed.set(keyPair(c.a.panel,c.b.panel),e.a);closures.push({id:c.id,between:[c.a.panel,c.b.panel],edgeMm:e.a});
      }
      const marks=[];
      for(const m of shape.marks){
        const atMm=apply(frames.get(m.panel),m.fromMm);
        if(!same(atMm,m.toMm))return {kind:'mark_miss',id:m.id,panel:m.panel,atMm,toMm:m.toMm};
        marks.push({id:m.id,panel:m.panel,atMm});
      }
      const world=new Map(shape.panels.map(p=>[p.id,p.ringMm.map(v=>apply(frames.get(p.id),v))]));
      const bad=checkPairs(shape.panels,world,allowed);
      if(bad)return bad;
      const stats=surface(world);
      if(!stats.manifoldEdges)return {kind:'non_manifold_surface'};
      if(shape.requireClosed&&(!stats.closed||stats.signedVolumeMm3.num==='0'))return {kind:'not_closed_shell',unmatchedEdges:stats.unmatchedEdges};
      result={choices:[...choices],world,closures,marks,stats};return null;
    }
    function visit(k){
      if(result||limit)return;
      if(k===sorted.length){
        if(attempts===shape.maxStates){limit=true;return;}
        const r=inspect();
        if(r){attempted[r.kind]=(attempted[r.kind]??0)+1;deadEnd=r;}
        return;
      }
      const h=sorted[k],p=frames.get(h.parent);
      for(const q of h.turns){
        frames.set(h.child,frame(p,h.edgeMm,q));choices.push({parent:h.parent,child:h.child,quarterTurn:q});
        visit(k+1);choices.pop();frames.delete(h.child);if(result||limit)break;
      }
    }
    visit(0);
    return {attempts,failures:attempted,deadEnd,limit,result};
  }

  function extents(shape){
    const all=shape.panels.flatMap(p=>p.ringMm);
    return {low:[0,1].map(k=>Math.min(...all.map(p=>p[k]))),high:[0,1].map(k=>Math.max(...all.map(p=>p[k])))};
  }
  const dec=v=>(v/1000).toFixed(3).replace(/\.?0+$/,'');
  function obj(shape,world,bb){
    const vertices=[],vt=[],points=new Map(),uvs=new Map(),faces=[];
    const lookup=(r,m,a)=>{const k=key(a);if(!m.has(k)){m.set(k,r.length+1);r.push(a);}return m.get(k);};
    for(const p of shape.panels){
      faces.push('g panel_'+p.id);
      faces.push('f '+world.get(p.id).map((w,i)=>lookup(vertices,points,w)+'/'+lookup(vt,uvs,p.ringMm[i])).join(' '));
    }
    return Buffer.from(['# Auteur authored flat/folded net; metres; +Z up','o '+shape.name,'s off',
      ...vertices.map(v=>'v '+v.map(dec).join(' ')),
      ...vt.map(([a,b])=>'vt '+((a-bb.low[0])/(bb.high[0]-bb.low[0])).toFixed(12)+' '+((b-bb.low[1])/(bb.high[1]-bb.low[1])).toFixed(12)),
      ...faces,''].join('\n'),'utf8');
  }
  function diagram(shape,bb){
    const W=bb.high[0]-bb.low[0],H=bb.high[1]-bb.low[1],map=p=>[p[0]-bb.low[0],bb.high[1]-p[1]];
    const line=(e,role)=>{const [a,b]=e.map(map);return '<line data-role="'+role+'" x1="'+a[0]+'" y1="'+a[1]+'" x2="'+b[0]+'" y2="'+b[1]+'"/>';};
    const panels=shape.panels.map(p=>'<polygon id="panel-'+p.id+'" points="'+p.ringMm.map(v=>map(v).join(',')).join(' ')+'"/>');
    return Buffer.from(['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+W+' '+H+'">',
      '<title>'+shape.name+' authored flat net</title>',
      '<g id="panels" fill="#e1e9e9" stroke="#151b22" stroke-width="2">'+panels.join('')+'</g>',
      '<g id="hinges" stroke="#4857b6" stroke-width="4" stroke-dasharray="14 8">'+shape.hinges.map(h=>line(h.edgeMm,h.child)).join('')+'</g>',
      '<g id="closures" stroke="#85502a" stroke-width="4" stroke-dasharray="4 10">'+shape.closures.flatMap(c=>[line(c.a.edgeMm,c.id),line(c.b.edgeMm,c.id)]).join('')+'</g>',
      '</svg>',''].join('\n'),'utf8');
  }

  function plan(spec){
    const r=parse(spec),flat=flatShape(r.shape);
    if(flat.error)return fail('blocked','invalid_flat_net',{details:flat.error});
    const v=solve(r),s=v.result,search={attempts:v.attempts,failures:v.failures,lastFailure:v.deadEnd};
    if(!s)return fail(v.limit?'inconclusive':'blocked',v.limit?'candidate_budget':'no_valid_configuration',{search});
    const box=extents(r.shape);
    const assets=new Map([['flat',{format:'obj',b:obj(r.shape,flat.rings,box)}],['folded',{format:'obj',b:obj(r.shape,s.world,box)}],['diagram',{format:'svg',b:diagram(r.shape,box)}]]);
    const manifest={format:'auteur.fold-net/1',sourceSha256:sha(canon(r.shape)),choices:s.choices,
      assets:[...assets.entries()].map(([id,a])=>({id,format:a.format,bytes:a.b.length,sha256:sha(a.b)}))};
    const p={...E,state:'authored',choices:s.choices,closures:s.closures,marks:s.marks,surface:s.stats,search,manifest};
    keep.set(p,{assets,panel:new Map(r.shape.panels.map(p=>[p.id,{chartMm:p.ringMm,worldMm:s.world.get(p.id),normal:normal(s.world.get(p.id))}]))});
    return p;
  }
  function panel(original,id){
    const p=keep.get(original)?.panel.get(id);must(p,'expected accepted original and named panel');
    return {...E,state:'panel',id,chartMm:p.chartMm.map(v=>[...v]),worldMm:p.worldMm.map(v=>[...v]),normal:[...p.normal]};
  }
  function page(original,opts={}){
    record(opts,['asset','offset','length'],'byte options');
    const {asset='folded',offset=0,length=4608}=opts,a=keep.get(original)?.assets.get(asset);
    must(a&&lint(offset,0,a.b.length)&&lint(length,1,4608),'expected accepted original asset and bounded byte window');
    const b=a.b.subarray(offset,offset+length);
    return {...E,state:'page',asset,format:a.format,offset,next:offset+b.length<a.b.length?offset+b.length:null,total:a.b.length,sha256:sha(a.b),base64:b.toString('base64')};
  }
  function check(spec,m){
    record(m,['format','sourceSha256','choices','assets'],'manifest');
    const hex=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
    must(m.format==='auteur.fold-net/1'&&hex(m.sourceSha256),'invalid source receipt');
    const choices=list(m.choices,1,11,'manifest choices').map(c=>{
      record(c,['parent','child','quarterTurn'],'manifest choice');
      must(id(c.parent)&&id(c.child)&&lint(c.quarterTurn,-1,2),'invalid manifest choice');
      return {parent:c.parent,child:c.child,quarterTurn:c.quarterTurn};
    });
    const assets=list(m.assets,3,3,'manifest assets').map(a=>{
      record(a,['id','format','bytes','sha256'],'manifest asset');
      must(['flat','folded','diagram'].includes(a.id)&&['obj','svg'].includes(a.format)&&hex(a.sha256)&&lint(a.bytes,1,4_000_000),'invalid manifest asset');
      return {id:a.id,format:a.format,bytes:a.bytes,sha256:a.sha256};
    });
    const p=plan(spec);
    if(p.state!=='authored')return p;
    if(canon(p.manifest)!==canon({format:m.format,sourceSha256:m.sourceSha256,choices,assets}))return fail('blocked','manifest_mismatch',{sourceMatches:m.sourceSha256===p.manifest.sourceSha256});
    return {...p,state:'reproduced'};
  }
  return {globals:{foldNet:{plan,panel,page,check}},foldNetAsset:(p,id)=>{
    const a=keep.get(p)?.assets.get(id);return a?Buffer.from(a.b):null;
  }};
}
