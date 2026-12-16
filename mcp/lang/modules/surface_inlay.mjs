// Geometric patterned finishes for supplied fictional surfaces. No material,
// cutting/installation instructions, image sampling or game calls.
import {isProxy} from 'node:util/types';
import {axesFromRotation,toWorld} from './spatial.mjs';

const tags=['scenic finish','mosaic','folded surface','polygon openings','tile phase','vector output','offline'];
const demo='const b={faces:{front:{outer:[[0,0],[2,0],[2,1.4],[0,1.4]],holes:[[[.7,.45],[1.3,.45],[1.3,.95],[.7,.95]]]}},pattern:{tile:[.5,.4],joint:[.02,.02],palette:{teal:"#548782",warm:"#BD8369"},motif:[["teal","warm"],["warm","teal"]]},phases:{first:[0,0],second:[.17,.08]}};';
export const api=[
  {name:'surfaceInlay.plan',sig:'surfaceInlay.plan({faces,pattern,phases,seams?,limits?})',tags,
    returns:'{state:"planned"|"blocked"|"inconclusive",draft,faces,seams,totals,candidates,visualConfirmed:null,executed:false}',
    summary:'Offline. Unfold supplied polygonal scenic faces with known seams and holes, clip a patterned tile lattice, assemble connected cut islands and choose an offered phase with fewest modeled slivers. No asset, installation, texture dispatch or live appearance.',
    example:demo+'return surfaceInlay.plan(b);'},
  {name:'surfaceInlay.check',sig:'surfaceInlay.check(brief,{phase})',tags,
    returns:'{state:"checked"|"blocked"|"inconclusive",totals,faces,seams,visualConfirmed:null}',
    summary:'Offline. Rebuild and recheck a portable pattern phase against the current supplied face outlines, holes, seams and sliver limits. No trust in a previous receipt.',
    example:demo+'const p=surfaceInlay.plan(b);return surfaceInlay.check(b,p.draft);'},
  {name:'surfaceInlay.pieces',sig:'surfaceInlay.pieces(original,{face?,from=0,limit=8}={})',tags,
    returns:'{state:"drafted",pieces,next,visualConfirmed:null}',
    summary:'Offline. Page connected material islands from an original successful plan, with pattern UV and editable world polygon fragments. Fragments in an island are an internal decomposition, not extra cut seams.',
    example:demo+'const p=surfaceInlay.plan(b);return surfaceInlay.pieces(p,{face:"front",limit:3});'},
  {name:'surfaceInlay.svg',sig:'surfaceInlay.svg(original)',tags,
    returns:'{state:"drafted"|"blocked",svg,viewBox,visualConfirmed:null}',
    summary:'Offline. Return an unfolded vector proxy finish, preserving actual holes, palette material, selected phase and seam marks. Not real-world cutting dimensions or rendered game output.',
    example:demo+'const p=surfaceInlay.plan(b);return surfaceInlay.svg(p);'},
];

const rad=Math.PI/180,E=1e-8, AREA=1e-10, UV=2e-7;
const evidence={source:'supplied',executed:false,visualConfirmed:null,worldClearance:null};
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const own=(o,k)=>Object.hasOwn(o,k);
const finite=(x,l,h)=>Number.isFinite(x)&&x>=l&&x<=h;
const tag=x=>typeof x==='string'&&/^[A-Za-z][\w-]{0,31}$/.test(x)&&!(x in Object.prototype)&&x!=='then';
const vec=(x,k,cap)=>Array.isArray(x)&&x.length===k&&x.every(y=>finite(y,-cap,cap));
const sum=(a,b)=>a.map((v,k)=>v+b[k]);
const sub=(a,b)=>a.map((v,k)=>v-b[k]);
const mul=(a,f)=>a.map(v=>v*f);
const norm=x=>Math.hypot(...x);
const dot=(a,b)=>a.reduce((s,v,k)=>s+v*b[k],0);
const cross=([x,y],[X,Y])=>x*Y-y*X;
const dist=(a,b)=>norm(sub(a,b));
const spin=([x,y],d)=>[x*Math.cos(d)-y*Math.sin(d),x*Math.sin(d)+y*Math.cos(d)];
const mod=(a,n)=>((a%n)+n)%n;
const status=(state,x={})=>({...evidence,state,...x});
function copy(input,need){
  let limit=19000;
  function one(x,depth){
    need(--limit>0&&depth<=14,'bounded acyclic input required');
    if(x===null||['number','string','boolean','undefined'].includes(typeof x))return x;
    need(typeof x==='object'&&!isProxy(x),'expected only plain data');
    const arr=Array.isArray(x), proto=Object.getPrototypeOf(x);
    need(arr||proto===null||(!isProxy(proto)&&Object.getPrototypeOf(proto)===null),'expected a plain record');
    const keys=Reflect.ownKeys(x);
    if(arr)need(keys.pop()==='length'&&keys.length===x.length&&x.length<=96,'dense bounded array required');
    const out=arr?[]:Object.create(null);
    for(const [i,k] of keys.entries()){
      const d=Object.getOwnPropertyDescriptor(x,k);
      need(typeof k==='string'&&k.length<=64&&(!arr||k===String(i))&&d.enumerable&&'value' in d,'expected own data, not getters');
      out[k]=one(d.value,depth+1);
    }
    return out;
  }
  return one(input,0);
}
function signed(p){
  if(p.length<3)return 0;
  const a=p[0];return p.reduce((n,x,i)=>n+cross(sub(x,a),sub(p[(i+1)%p.length],a)),0)/2;
}
const area=p=>Math.abs(signed(p));
const ccw=p=>signed(p)>0?p:[...p].reverse();
const orient=(a,b,p)=>cross(sub(b,a),sub(p,a));
const lineD=(a,b,p)=>orient(a,b,p)/dist(a,b);
const box=p=>p[0].map((_,k)=>[Math.min(...p.map(v=>v[k])),Math.max(...p.map(v=>v[k]))]);
const edges=p=>p.map((a,i)=>[a,p[(i+1)%p.length]]);
const rect=(x,y,w,h)=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h]];
const on=(a,b,p)=>Math.abs(lineD(a,b,p))<=E&&dot(sub(p,a),sub(p,b))<=E;
function intersect(a,b,c,d){
  const z=[lineD(a,b,c),lineD(a,b,d),lineD(c,d,a),lineD(c,d,b)];
  return (z[0]>E&&z[1]<-E||z[1]>E&&z[0]<-E)&&(z[2]>E&&z[3]<-E||z[3]>E&&z[2]<-E)||
    on(a,b,c)||on(a,b,d)||on(c,d,a)||on(c,d,b);
}
function point(p,ring){
  let inside=false;
  for(const [a,b] of edges(ring)){
    if(on(a,b,p))return 'edge';
    if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])inside=!inside;
  }
  return inside?'in':'out';
}
function triangulate(input,need){
  const p=[...ccw(input)], triangles=[];
  while(p.length>3){
    let ear=-1;
    for(const [i,b] of p.entries()){
      const a=p[(i+p.length-1)%p.length],c=p[(i+1)%p.length], q=[a,b,c];
      if(orient(a,b,c)<=AREA)continue;
      if(p.some(t=>t!==a&&t!==b&&t!==c&&edges(q).every(([x,y])=>lineD(x,y,t)>=-E)))continue;
      triangles.push(q);ear=i;break;
    }
    need(ear>=0,'cannot triangulate a degenerate outline');
    p.splice(ear,1);
  }
  triangles.push(p);return triangles;
}
function clip(p,a,b,sign=1){
  if(!p.length)return [];
  const d=x=>{
    const v=lineD(a,b,x);return Math.abs(v)<=E?0:v*sign;
  };
  const out=[];
  let prev=p.at(-1), da=d(prev);
  const push=x=>{if(!out.length||dist(out.at(-1),x)>E)out.push(x);};
  for(const x of p){
    const db=d(x);
    if((da<0)!==(db<0))push(sum(prev,mul(sub(x,prev),da/(da-db))));
    if(db>=0)push(x);
    prev=x;da=db;
  }
  if(out.length>=2&&dist(out[0],out.at(-1))<=E)out.pop();
  return out.length<3||area(out)<=AREA?[]:out;
}
function crop(p,q){
  for(const [a,b] of edges(q)){p=clip(p,a,b);}
  return p;
}
function subtract(p,q){
  const result=[];
  for(const [a,b] of edges(q)){
    const o=clip(p,a,b,-1);
    if(o.length)result.push(o);
    p=clip(p,a,b);
    if(!p.length)break;
  }
  return result;
}
function sharedEdge(p,q){
  for(const [a,b] of edges(p)){
    const d=sub(b,a),len=norm(d),u=mul(d,1/len);
    for(const [c,f] of edges(q)){
      if(Math.abs(lineD(a,b,c))>E||Math.abs(lineD(a,b,f))>E)continue;
      const s=dot(sub(c,a),u),t=dot(sub(f,a),u);
      if(Math.min(len,Math.max(s,t))-Math.max(0,Math.min(s,t))>E)return true;
    }
  }
  return false;
}
function pieces(polys){
  const seen=new Set(),out=[];
  for(const [i,p] of polys.entries())if(!seen.has(i)){
    const q=[i];seen.add(i);
    for(let n=0;n<q.length;n++)for(const [j,g] of polys.entries())if(!seen.has(j)&&sharedEdge(polys[q[n]],g)){
      q.push(j);seen.add(j);
    }
    out.push(q.length===1?[p]:q.map(j=>polys[j]));
  }
  return out;
}
function range(b,phase,tile,pitch){
  return [Math.floor((b[0]-phase-tile)/pitch)+1,Math.ceil((b[1]-phase)/pitch)-1];
}
function svgNumber(x){return String(+x.toFixed(7));}
function path(p){return 'M'+p.map(([x,y])=>svgNumber(x)+','+svgNumber(-y)).join('L')+'Z';}

export function install({GtaError}){
  const originals=new WeakMap();
  const need=(x,why)=>{if(!x)throw new GtaError('surfaceInlay: '+why);};
  const fields=(o,ks,label)=>need(obj(o)&&Object.keys(o).every(k=>ks.includes(k)),'invalid '+label+' fields');
  function keys(o,min,max,label){
    const l=obj(o)?Object.keys(o):[];
    need(obj(o)&&finite(l.length,min,max)&&l.every(tag)&&new Set(l.map(k=>k.toLowerCase())).size===l.length,label+' needs '+min+'–'+max+' distinct names');
    return l;
  }
  function ring(p,k){
    need(Array.isArray(p)&&finite(p.length,3,28)&&p.every(a=>vec(a,2,40))&&area(p)>=.00001,k+' invalid polygon ring');
    for(const [i,[a,b]] of edges(p).entries()){
      need(dist(a,b)>=.002,k+' repeat or too-short edge');
      need(Math.abs(lineD(a,b,p[(i+2)%p.length]))>E,k+' remove adjacent collinear vertices');
      for(const [j,[c,d]] of edges(p).entries())if(j>i+1&&!(i===0&&j===p.length-1))need(!intersect(a,b,c,d),k+' crossed/touching edges');
    }
    return p;
  }
  function ringTouch(p,q){return edges(p).some(([a,b])=>edges(q).some(([c,d])=>intersect(a,b,c,d)));}
  function context(input){
    const b=copy(input,need);
    fields(b,['faces','pattern','phases','seams','limits'],'brief');
    const {faces,pattern,phases,seams={},limits={}}=b;
    fields(pattern,['tile','joint','palette','motif','rowOffsets'],'pattern');
    fields(limits,['minPieceAreaM2','minWidthM','strict','seamTolM','maxCells','maxPieces'],'limits');
    const {tile,joint=[0,0],palette,motif,rowOffsets=[0]}=pattern;
    const {minPieceAreaM2=.008,minWidthM=.035,strict=true,seamTolM=.001,maxCells=600,maxPieces=1600}=limits;
    need(vec(tile,2,10)&&tile.every(x=>x>=.02)&&vec(joint,2,.75)&&joint.every(x=>x>=0)&&
      finite(minPieceAreaM2,0,10)&&finite(minWidthM,0,4)&&typeof strict==='boolean'&&
      finite(seamTolM,.00001,.03)&&Number.isInteger(maxCells)&&finite(maxCells,1,1600)&&Number.isInteger(maxPieces)&&finite(maxPieces,1,3000),'invalid dimensions, thresholds or work cap');
    need(keys(palette,1,12,'palette').every(k=>typeof palette[k]==='string'&&/^#[a-fA-F0-9]{6}$/.test(palette[k])),'palette must use #RRGGBB colors');
    need(Array.isArray(motif)&&finite(motif.length,1,8)&&Array.isArray(motif[0])&&finite(motif[0].length,1,8)&&
      motif.every(r=>Array.isArray(r)&&r.length===motif[0].length&&r.every(x=>typeof x==='string'&&own(palette,x))),
      'motif must be a rectangular grid of palette labels');
    need(Array.isArray(rowOffsets)&&finite(rowOffsets.length,1,8)&&rowOffsets.every(x=>finite(x,0,1-E)), 'row offsets must be fractional horizontal pitches in [0,1)');
    const rounds=keys(phases,1,8,'phases').map(k=>{
      need(vec(phases[k],2,40),k+' invalid phase offset');return [k,phases[k]];
    });
    const F=keys(faces,1,6,'faces').map(id=>{
      const q=faces[id];fields(q,['outer','holes','frame','uv'],'face '+id);
      const {holes=[],frame={pos:[0,0,0]},uv={origin:[0,0]}}=q,outer=ring(q.outer,id+' outer');
      fields(frame,['pos','rotDeg'],id+' frame');fields(uv,['origin','yawDeg'],id+' UV map');
      const {pos,rotDeg=[0,0,0]}=frame, {origin,yawDeg=0}=uv;
      need(vec(pos,3,100000)&&vec(rotDeg,3,3600)&&vec(origin,2,100)&&finite(yawDeg,-3600,3600),id+' invalid world or unfolded frame');
      need(Array.isArray(holes)&&holes.length<=6,id+' has too many holes');
      for(const [i,p] of holes.entries()){
        ring(p,id+' hole '+i);
        need(p.every(q=>point(q,outer)==='in')&&!ringTouch(p,outer),id+' hole must be strictly inside the outer ring');
        for(const q of holes.slice(0,i))need(!ringTouch(p,q)&&point(p[0],q)==='out'&&point(q[0],p)==='out',id+' holes cannot overlap or touch');
      }
      const net=area(outer)-holes.reduce((n,v)=>n+area(v),0);
      need(net>.00001,id+' needs a nonempty finish surface');
      let chunks=triangulate(outer,need);
      for(const h of holes.flatMap(p=>triangulate(p,need))){
        chunks=chunks.flatMap(p=>subtract(p,h));
        need(chunks.length<=320,id+' exceeds bounded polygon decomposition');
      }
      need(Math.abs(net-chunks.reduce((n,p)=>n+area(p),0))<=1e-6*Math.max(1,net),id+' could not preserve the continuous surface area');
      const yaw=yawDeg*rad,map=p=>sum(origin,spin(p,yaw)), unmap=p=>spin(sub(p,origin),-yaw);
      const basis={pos,...axesFromRotation(rotDeg)},world=p=>toWorld(basis,[...p,0]);
      const painted=chunks.map(p=>p.map(map));
      return {id,outer,holes,map,unmap,world,painted,net,bounds:box(painted.flat()),tiles:painted.map(p=>({p,zone:box(p)}))};
    });
    for(const [i,a] of F.entries())for(const b of F.slice(i+1)){
      if(a.bounds.some(([l,h],k)=>Math.max(l,b.bounds[k][0])>=Math.min(h,b.bounds[k][1])-E))continue;
      need(!a.tiles.some(x=>b.tiles.some(y=>!x.zone.some(([l,h],k)=>
        Math.max(l,y.zone[k][0])>=Math.min(h,y.zone[k][1])-E)&&area(crop(x.p,y.p))>1e-8)),
        'unfolded face interiors overlap: '+a.id+', '+b.id);
    }
    const byId=Object.fromEntries(F.map(x=>[x.id,x]));
    const claimed=new Set(), S=keys(seams,0,12,'seams').map(id=>{
      const q=seams[id];fields(q,['a','b'],id);
      function end(r){
        fields(r,['face','edge'],id+' endpoint');
        need(typeof r.face==='string'&&own(byId,r.face)&&Number.isInteger(r.edge)&&finite(r.edge,0,byId[r.face].outer.length-1),
          id+' needs a named face and original zero-based outer edge');
        const key=r.face+':'+r.edge;need(!claimed.has(key),id+' reuses an outer edge');claimed.add(key);
        const f=byId[r.face], u=[f.outer[r.edge],f.outer[(r.edge+1)%f.outer.length]];
        return {f,edge:r.edge,uv:u.map(f.map),world:u.map(f.world)};
      }
      const a=end(q.a),b=end(q.b);
      need(a.f!==b.f,id+' must join distinct faces');
      const distances=(p,v)=>Math.max(...p.map((q,i)=>dist(q,v[i])));
      const same=distances(a.world,b.world), reverse=distances(a.world,[...b.world].reverse());
      const flip=reverse<same, delta=Math.min(same,reverse);
      need(delta<=seamTolM,id+' world endpoints do not meet');
      need(distances(a.uv,flip?[...b.uv].reverse():b.uv)<=UV,id+' pattern UV endpoints do not match');
      // Both face interiors must fall on opposite sides in the unfolded
      // coordinate system, independent of input ring winding.
      const faceSide=f=>{
        const w=signed(f.f.outer)>0?1:-1, direction=sub(f.uv[1],f.uv[0]);
        return w*Math.sign(dot(sub(a.uv[1],a.uv[0]),direction));
      };
      need(faceSide(a)!==faceSide(b),id+' must unfold to opposite sides of its boundary');
      return {id,a:a.f.id,b:b.f.id,edgeA:a.edge,edgeB:b.edge,uv:a.uv,worldMismatchM:delta};
    });
    return {F,S,tile,pitch:sum(tile,joint),palette,motif,rowOffsets,rounds,minPieceAreaM2,minWidthM,strict,maxCells,maxPieces};
  }
  function compile(c,phase){
    let worked=0;
    const parts=[], report={}, used=new Map();
    for(const f of c.F){
      const [[ulo,uhi],[vlo,vhi]]=f.bounds,[tx,ty]=c.tile,[dx,dy]=c.pitch;
      const [r0,r1]=range([vlo,vhi],phase[1],ty,dy);
      const data={surfaceM2:f.net,materialM2:0,negativeSpaceM2:f.net,pieces:0,slivers:0,full:0,splitCells:0};
      for(let r=r0;r<=r1;r++){
        const origin=phase[0]+c.rowOffsets[mod(r,c.rowOffsets.length)]*dx;
        const [i0,i1]=range([ulo,uhi],origin,tx,dx);
        for(let i=i0;i<=i1;i++){
          if(++worked>c.maxCells)return {state:'inconclusive',reason:'tileBudget',atFace:f.id,scanned:worked-1};
          const x=origin+i*dx,y=phase[1]+r*dy, boundary=rect(x,y,tx,ty);
          const scraps=f.tiles.filter(({zone:[[l,r],[b,t]]})=>l<x+tx-E&&r>x+E&&b<y+ty-E&&t>y+E)
            .map(({p})=>crop(p,boundary)).filter(p=>p.length);
          if(!scraps.length)continue;
          const material=c.motif[mod(r,c.motif.length)][mod(i,c.motif[0].length)], tile=i+':'+r;
          const islands=pieces(scraps);
          if(parts.length+islands.length>c.maxPieces)return {state:'inconclusive',reason:'pieceBudget',atFace:f.id,scanned:worked};
          if(islands.length>1)data.splitCells++;
          if(!used.has(tile))used.set(tile,new Set());
          used.get(tile).add(f.id);
          for(const [j,poly] of islands.entries()){
            const A=poly.reduce((n,q)=>n+area(q),0), B=box(poly.flat());
            const minSpan=Math.min(B[0][1]-B[0][0],B[1][1]-B[1][0]);
            const sliver=A<c.minPieceAreaM2-E||minSpan<c.minWidthM-E, full=Math.abs(A-tx*ty)<=1e-8;
            parts.push({id:f.id+'@'+i+','+r+'#'+j,face:f.id,tile,material,areaM2:A,minSpanM:minSpan,sliver,full,poly});
            data.materialM2+=A;data.pieces++;data.slivers+=Number(sliver);data.full+=Number(full);
          }
        }
      }
      data.negativeSpaceM2=Math.max(0,f.net-data.materialM2);report[f.id]=data;
    }
    const totals={pieces:parts.length,full:0,slivers:0,splitCells:0,materialM2:0,surfaceM2:0,negativeSpaceM2:0,
      occupiedPatternCells:used.size,sharedPatternCells:[...used.values()].filter(s=>s.size>1).length};
    for(const p of Object.values(report))for(const k of ['full','slivers','splitCells','materialM2','surfaceM2','negativeSpaceM2'])totals[k]+=p[k];
    return {state:'compiled',faces:report,totals,parts,scanned:worked};
  }
  const compact=r=>({faces:r.faces,totals:r.totals,scanned:r.scanned});
  function plan(input){
    const c=context(input),candidates=[],eligible=[];
    let incomplete=false;
    for(const [phase,p] of c.rounds){
      const o=compile(c,p);
      if(o.state==='inconclusive'){incomplete=true;candidates.push({phase,...o});continue;}
      candidates.push({phase,totals:o.totals,scanned:o.scanned});
      if(o.parts.length)eligible.push({phase,o});
    }
    eligible.sort((a,b)=>a.o.totals.slivers-b.o.totals.slivers||
      a.o.totals.pieces-a.o.totals.full-(b.o.totals.pieces-b.o.totals.full)||
      (Math.abs(b.o.totals.materialM2-a.o.totals.materialM2)>E?b.o.totals.materialM2-a.o.totals.materialM2:0));
    const best=eligible[0];
    if(!best||!best.o.parts.length||c.strict&&best.o.totals.slivers)
      return status(incomplete?'inconclusive':'blocked',{draft:null,reason:incomplete?(candidates.some(x=>x.reason==='pieceBudget')?'pieceBudget':'tileBudget'):!best?.o.parts.length?'noMaterial':'sliverLimit',
        candidates,seams:c.S});
    const result=status('planned',{draft:{phase:best.phase},...compact(best.o),seams:c.S,candidates,objectiveProven:!incomplete});
    originals.set(result,{c,data:best.o});return result;
  }
  function check(input,draft){
    const c=context(input), d=copy(draft,need);
    fields(d,['phase'],'draft');
    const p=c.rounds.find(x=>x[0]===d.phase);
    need(!!p,'choose one of the offered phases');
    const v=compile(c,p[1]);
    if(v.state==='inconclusive')return status('inconclusive',{reason:v.reason,scanned:v.scanned});
    const ok=v.parts.length>0&&(!c.strict||v.totals.slivers===0);
    return status(ok?'checked':'blocked',{...compact(v),seams:c.S,...(!ok?{reason:v.parts.length?'sliverLimit':'noMaterial'}:{})});
  }
  function original(p){
    const v=originals.get(p);
    need(!!v,'use the original successful surfaceInlay plan in this invocation');
    return v;
  }
  function getPieces(p,opts={}){
    const {c,data}=original(p),o=copy(opts,need);
    fields(o,['face','from','limit'],'page');
    const {face,from=0,limit=8}=o;
    need((face===undefined||c.F.some(f=>f.id===face))&&Number.isInteger(from)&&finite(from,0,c.maxPieces)&&
      Number.isInteger(limit)&&finite(limit,1,12),'invalid face or page');
    const all=data.parts.filter(q=>face===undefined||q.face===face);
    const out=all.slice(from,from+limit).map(({poly,...p})=>{
      const f=c.F.find(x=>x.id===p.face);
      return {...p,color:c.palette[p.material],fragments:poly.map(q=>({uv:q,world:q.map(x=>f.world(f.unmap(x)))}))};
    });
    return status('drafted',{pieces:out,next:from+limit<all.length?from+limit:null});
  }
  function svg(p){
    const {c,data}=original(p);
    const pts=c.F.flatMap(f=>f.outer.map(f.map)), [[l,r],[b,t]]=box(pts);
    const gutter=.025*Math.max(r-l,t-b), viewBox=[l-gutter,-t-gutter,r-l+2*gutter,t-b+2*gutter].map(svgNumber).join(' ');
    const outlines=c.F.map(f=>'<path d="'+[f.outer,...f.holes].map(q=>path(q.map(f.map))).join('')+'" fill="#ECE7DC" fill-rule="evenodd" stroke="#262626" stroke-width="'+svgNumber(gutter/10)+'"/>');
    const shapes=[];
    let size=0;
    for(const p of data.parts){
      const s='<path data-piece="'+p.id+'" fill="'+c.palette[p.material]+'" d="'+p.poly.map(path).join('')+'"/>';
      if((size+=s.length)>240000)return status('blocked',{svg:null,reason:'vectorBudget'});
      shapes.push(s);
    }
    const seams=c.S.map(q=>'<line x1="'+svgNumber(q.uv[0][0])+'" y1="'+svgNumber(-q.uv[0][1])+'" x2="'+svgNumber(q.uv[1][0])+
      '" y2="'+svgNumber(-q.uv[1][1])+'" stroke="#2B2B2B" stroke-dasharray="'+svgNumber(gutter/2)+','+svgNumber(gutter/3)+
      '" stroke-width="'+svgNumber(gutter/9)+'"/>');
    const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="'+viewBox+'" role="img"><title>Offline patterned surface proxy</title>'+
      outlines.join('')+shapes.join('')+seams.join('')+'</svg>';
    return status('drafted',{svg,viewBox});
  }
  return {globals:{surfaceInlay:{plan,check,pieces:getPieces,svg}}};
}
