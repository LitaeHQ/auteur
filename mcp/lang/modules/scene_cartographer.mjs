// End-to-end supplied scene support. Nothing in this workflow observes or changes the live game.
import {isProxy} from 'node:util/types';
import {createHash} from 'node:crypto';
import {install as makeDepth} from './depth_survey.mjs';
import {install as makeAtlas} from './survey_atlas.mjs';

const tags=['scene understanding','terrain support','scene survey','handoff','stage placement','acquisition gaps','offline'];
export const api=[{
  name:'sceneCartographer.plan',
  sig:'sceneCartographer.plan({name,grid,anchor?,depth?,survey?,placement?})',
  returns:'{state,stages,next,gaps,evidenceImage,packSha256,executed:false,visualConfirmed:null,worldClearance:null}',
  required:['state','stages','next','gaps','packSha256','executed'],
  tags,
  summary:'Offline. Build a reusable scene support pack from supplied depth witnesses and optional saved world surveys. Recheck full terrain triangles for unsupported area and unsafe interpolation; propose read-only acquisition gaps or run the real GroundFit planner for explicit layout candidates. No guessed scenery or game calls. See docs/scene-cartographer.md.',
  example:'return sceneCartographer.plan({name:"pier",grid,anchor,depth:{reference,witnesses},survey,placement})',
},{
  name:'sceneCartographer.pack',
  sig:'sceneCartographer.pack(original)',
  returns:'{format,coordinateFrame,anchor,terrain,witnessedSurface,worldKeepOut,coverage,gaps,placement,sha256,executed:false}',
  required:['format','coordinateFrame','terrain','coverage','gaps','sha256','executed'],
  tags,
  summary:'Recover the original portable scene-support pack, including null-preserving terrain, explicit provider scope, acquisition gaps, and an optional model-only placement draft. The pack never authorizes gameplay.',
  example:'const p=sceneCartographer.plan(spec);return sceneCartographer.pack(p)',
},{
  name:'sceneCartographer.check',
  sig:'sceneCartographer.check(originalBrief,portablePack)',
  returns:'{state,reason,packSha256,replayState,executed:false,visualConfirmed:null}',
  required:['state','packSha256','executed'],
  tags,
  summary:'Replay the original supplied input without adding image attachments. Independently rebuild terrain, gap policy and the authored placement candidate; reject even rehashed portable edits.',
  example:'const p=sceneCartographer.plan(spec);return sceneCartographer.check(spec,sceneCartographer.pack(p))',
},{
  name:'sceneCartographer.wirePage',
  sig:'sceneCartographer.wirePage(original,{offset?,length?}={})',
  returns:'{state,offset,next,total,sha256,base64,executed:false}',
  required:['state','offset','next','sha256','base64','executed'],
  tags,
  summary:'Read exact canonical portable-pack JSON bytes by bounded base64 pages. Use to carry full geometry precision to a separate script instead of copying a shortened or rounded chat rendering.',
  example:'const p=sceneCartographer.plan(spec);return sceneCartographer.wirePage(p,{length:1024})',
}];

const meta=()=>({source:'supplied-scene-evidence',worldClearance:null,visualConfirmed:null,liveConfirmed:null,executed:false});
const format='auteur.scene-support/1',eps=1e-10,workLimit=450000;
const num=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const int=(n,a,b)=>Number.isInteger(n)&&n>=a&&n<=b;
const ID=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(x);
const R=x=>Number(x.toFixed(7));
const upper=x=>Math.ceil(Math.max(0,x-1e-12)*1e8)/1e8;
const norm=x=>Math.hypot(...x);
const sub=(a,b)=>a.map((v,i)=>v-b[i]);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const turn=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
const stable=o=>Array.isArray(o)?o.map(stable):o!==null&&typeof o==='object'?Object.fromEntries(Object.keys(o).sort().map(k=>[k,stable(o[k])])):o;
const canonical=o=>JSON.stringify(stable(o));
const digest=o=>createHash('sha256').update(canonical(o)).digest('hex');

function rec(raw,keys,n,need,name) {
  need(raw!==null&&typeof raw==='object'&&!isProxy(raw)&&!Array.isArray(raw),'use a JSON '+name+' record');
  const p=Object.getPrototypeOf(raw);
  need(!p||(!isProxy(p)&&Object.getPrototypeOf(p)===null&&typeof Object.getOwnPropertyDescriptor(p,'constructor')?.value==='function'),
    'use plain objects for '+name);
  const a=Object.create(null),ks=Reflect.ownKeys(raw);
  need(ks.length<=n,'too many '+name+' fields');
  for(const k of ks){
    const d=Object.getOwnPropertyDescriptor(raw,k);
    need(typeof k==='string'&&keys.includes(k)&&d.enumerable&&Object.hasOwn(d,'value'),'unexpected '+name+' field');
    a[k]=d.value;
  }
  return a;
}
function list(raw,min,max,need,name) {
  need(!isProxy(raw)&&Array.isArray(raw)&&int(raw.length,min,max),'invalid '+name+' length');
  const ks=Reflect.ownKeys(raw);
  need(ks.pop()==='length'&&ks.length===raw.length,'use dense '+name+' arrays');
  return ks.map((k,i)=>{
    const d=Object.getOwnPropertyDescriptor(raw,k);
    need(k===String(i)&&d.enumerable&&Object.hasOwn(d,'value'),'unexpected '+name+' element');
    return d.value;
  });
}
function dataOnly(input,need,max=30000){
  let remain=max;
  function one(raw,depth){
    need(--remain>=0&&depth<=16,'nested input exceeds bounded JSON size');
    if(raw===null||typeof raw==='boolean')return raw;
    if(typeof raw==='string'){need(raw.length<=6*1024*1024,'input string too long');return raw;}
    if(typeof raw==='number'){need(Number.isFinite(raw),'nonfinite input');return raw;}
    need(typeof raw==='object'&&!isProxy(raw),'expected nested plain JSON data');
    const arr=Array.isArray(raw),proto=Object.getPrototypeOf(raw),keys=Reflect.ownKeys(raw);
    need(arr||proto===null||(!isProxy(proto)&&Object.getPrototypeOf(proto)===null),'nested records must be plain');
    if(arr)need(keys.pop()==='length'&&keys.length===raw.length&&keys.length<=512,'expected dense bounded array');
    else need(keys.length<=128,'nested too many object fields');
    const out=arr?[]:Object.create(null);
    for(const [i,k] of keys.entries()){
      const d=Object.getOwnPropertyDescriptor(raw,k);
      need(typeof k==='string'&&k.length<=80&&(!arr||k===String(i))&&d.enumerable&&Object.hasOwn(d,'value'),
        'unexpected nested key or accessor');
      out[k]=one(d.value,depth+1);
    }
    return out;
  }
  return one(input,0);
}
function input(raw,need){
  const q=rec(raw,['name','grid','anchor','depth','survey','placement'],6,need,'brief'),
    g=rec(q.grid,['origin','size','stepM','floorBandM','maxSlopeDeg','modelToleranceM','maxSourceTriangles'],7,need,'terrain grid');
  const {name='scene',anchor=null,depth=null,survey=null,placement=null}=q,
    {stepM:step,maxSlopeDeg=22,modelToleranceM=.035,maxSourceTriangles=12000}=g;
  const origin=list(g.origin,2,2,need,'grid origin'),[w,h]=list(g.size,2,2,need,'grid size'),
    band=list(g.floorBandM,2,2,need,'floor height band');
  need(ID(name)&&origin.every(v=>num(v,-1e5,1e5))&&int(w,2,17)&&int(h,2,17)&&num(step,.25,3)&&
    num(band[0],-1e5,1e5)&&num(band[1],band[0]+.01,Math.min(1e5,band[0]+20))&&
    num(maxSlopeDeg,1,55)&&num(modelToleranceM,.003,.15)&&int(maxSourceTriangles,16,24000),
    'invalid scene name, world grid, floor band or approximation guard');
  const a=anchor===null?{id:'datum',xy:[origin[0]+(w-1)*step/2,origin[1]+(h-1)*step/2],yawDeg:0}:
    rec(anchor,['id','xy','yawDeg'],3,need,'authored anchor');
  const xy=list(a.xy,2,2,need,'anchor XY'),yawDeg=a.yawDeg??0;
  need(ID(a.id)&&num(yawDeg,-360,360)&&xy.every((x,i)=>num(x,origin[i],origin[i]+([w,h][i]-1)*step)),
    'anchor must be in the requested world bounds');
  const D=depth===null?null:dataOnly(depth,need),
    S=survey===null?null:rec(dataOnly(survey,need),['pages','points','centers','radius','asOfMs','ttlMs','maxSurveys','limit'],8,need,'survey coverage'),
    P=placement===null?null:rec(dataOnly(placement,need),['layout','anchor','candidates','feet','worldKeepOut','bodyGapM','surfaceBandM','datumBandM'],8,need,'authored placement');
  if(S)need(Array.isArray(S.points)&&S.points.length>0&&Array.isArray(S.centers)&&S.centers.length>0&&num(S.radius,1,200),
    'survey coverage needs requested points, offered next centers and radius');
  if(P)need(P.worldKeepOut&&typeof P.worldKeepOut==='object'&&!Array.isArray(P.worldKeepOut),'provide authored worldKeepOut explicitly, even if empty');
  return {name,g:{origin,w,h,step,band,minZCos:Math.cos(maxSlopeDeg*Math.PI/180),maxSlopeDeg,modelToleranceM,maxSourceTriangles},
    anchor:{id:a.id,xy,yawDeg},D,S,P};
}

function area(poly){let n=0;for(let i=2;i<poly.length;i++)n+=turn(poly[0],poly[i-1],poly[i]);return n*.5;}
function intersect(poly,clip){
  let x=poly;
  for(let k=0;k<clip.length;k++){
    const y=[],a=clip[k],b=clip[(k+1)%clip.length];
    for(let i=0;i<x.length;i++){
      const p=x[i],q=x[(i+1)%x.length],c=turn(a,b,p),d=turn(a,b,q);
      if(c>=-eps)y.push(p);
      if((c<0)!==(d<0)){
        const v=c/(c-d);
        y.push([p[0]+(q[0]-p[0])*v,p[1]+(q[1]-p[1])*v]);
      }
    }
    x=y;
  }
  return x;
}
function triangle(pts){
  let [a,b,c]=pts;
  if(turn(a,b,c)<0)[b,c]=[c,b];
  const d=turn(a,b,c);
  if(d<1e-10)return null;
  const v=[a,b,c],normal=cross(sub(b,a),sub(c,a)),cos=normal[2]/norm(normal);
  return {v,cos,h:q=>a[2]+(turn(a,q,c)*(b[2]-a[2])+turn(a,b,q)*(c[2]-a[2]))/d,
    lo:[0,1].map(i=>Math.min(...v.map(q=>q[i]))),hi:[0,1].map(i=>Math.max(...v.map(q=>q[i])))};
}
const inside=(q,p)=>q.v.every((v,i)=>turn(v,q.v[(i+1)%3],p)>=-eps);
function cell(g,x,y) {
  const bx=Math.max(0,Math.min(g.w-2,x)),by=Math.max(0,Math.min(g.h-2,y));
  return by*(g.w-1)+bx;
}
function local(g,v){return [v[0]-g.origin[0],v[1]-g.origin[1],v[2]];}
function indexed(g,tris) {
  const p=Array.from({length:(g.w-1)*(g.h-1)},()=>[]),xMax=(g.w-1)*g.step,yMax=(g.h-1)*g.step;
  let admitted=0;
  for(const a of tris){
    if(a.hi[0]<0||a.hi[1]<0||a.lo[0]>xMax||a.lo[1]>yMax)continue;
    admitted++;
    const l=Math.max(0,Math.floor((a.lo[0]-eps)/g.step)),r=Math.min(g.w-2,Math.floor((a.hi[0]+eps)/g.step)),
      t=Math.max(0,Math.floor((a.lo[1]-eps)/g.step)),b=Math.min(g.h-2,Math.floor((a.hi[1]+eps)/g.step));
    for(let y=t;y<=b;y++)for(let x=l;x<=r;x++)p[cell(g,x,y)].push(a);
  }
  return {cells:p,admitted};
}
function vertex(g,index,x,y){
  const p=[x*g.step,y*g.step],near=index.cells[cell(g,x,y)],hits=near.filter(a=>inside(a,p));
  if(!hits.length)return {p,z:null,reason:'no_witnessed_height'};
  const values=hits.map(a=>a.h(p)),lo=Math.min(...values),hi=Math.max(...values);
  if(hi-lo>g.modelToleranceM)return {p,z:null,reason:'ambiguous_height_stack'};
  // The chosen value still must pass every whole-triangle overlap; averaging
  // a nearby height does not by itself establish any surrounding support.
  return {p,z:values.reduce((n,x)=>n+x,0)/values.length,reason:null};
}
function certify(g,target,near,work) {
  if(!target)return {reason:'missing_triangle_vertex'};
  const v=target.v.map(q=>q.slice(0,2)),all=area(v),items=[];
  let sum=0,worst=0;
  for(const q of near){
    if(++work.ops>workLimit)return {reason:'terrain_overlap_budget'};
    const poly=intersect(v,q.v),a=area(poly);
    if(a<=1e-10)continue;
    for(const p of poly)worst=Math.max(worst,Math.abs(target.h(p)-q.h(p)));
    if(worst>g.modelToleranceM+eps)return {reason:'excess_height_interpolation',errorM:upper(worst)};
    for(const p of items){
      if(++work.ops>workLimit)return {reason:'terrain_overlap_budget'};
      if(area(intersect(poly,p))>1e-8)return {reason:'overlapping_witnessed_faces'};
    }
    items.push(poly);sum+=a;
  }
  if(Math.abs(sum-all)>Math.max(1e-8,all*1e-7))return {reason:'whole_triangle_not_witnessed',missingM2:R(Math.max(0,all-sum))};
  return {reason:null,errorM:upper(worst)};
}
function sampleTerrain(g,tris){
  const index=indexed(g,tris),count=g.w*g.h,nodes=Array.from({length:count},(_,i)=>vertex(g,index,i%g.w,Math.floor(i/g.w))),
    work={ops:0},faces=[],gapReasons={},reason=k=>gapReasons[k]=(gapReasons[k]??0)+1;
  for(let y=0;y<g.h-1;y++)for(let x=0;x<g.w-1;x++){
    const i=y*g.w+x,near=index.cells[cell(g,x,y)];
    for(const nodesAt of [[i,i+1,i+g.w+1],[i,i+g.w+1,i+g.w]]){
      const params=nodesAt.map(n=>nodes[n]);
      const cert=certify(g,params.some(q=>q.z===null)?null:triangle(params.map(q=>[...q.p,q.z])),near,work);
      faces.push({nodes:nodesAt,cert,worldXY:[g.origin[0]+(x+.5)*g.step,g.origin[1]+(y+.5)*g.step].map(R)});
      if(cert.reason)reason(cert.reason);
    }
  }
  const enabled=nodes.map(n=>n.z!==null),incident=nodes.map(()=>[]);
  for(let i=0;i<faces.length;i++)for(const a of faces[i].nodes)incident[a].push(i);
  const active=q=>q.nodes.every(i=>enabled[i]);
  let masked=0;
  for(;;){
    const bad=faces.filter(q=>q.cert.reason&&active(q));
    if(!bad.length)break;
    const ids=[...new Set(bad.flatMap(q=>q.nodes))];
    const hit=ids.map(i=>{
      const all=incident[i].map(j=>faces[j]).filter(active),loss=all.filter(q=>!q.cert.reason).length,gain=all.length-loss;
      return {i,loss,gain,ratio:loss/gain};
    }).sort((a,b)=>a.ratio-b.ratio||b.gain-a.gain||a.i-b.i)[0];
    enabled[hit.i]=false;masked++;
  }
  const supported=faces.filter(q=>!q.cert.reason&&active(q)),verifiedBefore=faces.filter(q=>!q.cert.reason).length;
  return {terrain:{origin:[...g.origin],stepM:g.step,heights:Array.from({length:g.h},(_,y)=>
    Array.from({length:g.w},(_,x)=>enabled[y*g.w+x]?nodes[y*g.w+x].z:null))},
    nodes,faces,supported,enabled,status:!supported.length?'unavailable':supported.length===faces.length?'witnessed_model':'partial_model',
    terrainCoverage:{triangles:supported.length,totalTriangles:faces.length,independentlyCoveredBeforeMask:verifiedBefore,maskedVertices:masked,
      unavailableVertices:enabled.filter(x=>!x).length,sourceTrianglesInGrid:index.admitted,maxInterpolationErrorM:
      supported.length?Math.max(...supported.map(t=>t.cert.errorM)):null,gapReasons,overlapChecks:work.ops}};
}
function onTerrain(g,grid,p){
  if(!grid)return null;
  const xy=[p[0]-g.origin[0],p[1]-g.origin[1]],z=[];
  for(const a of grid.supported){
    const t=triangle(a.nodes.map(i=>[...grid.nodes[i].p,grid.nodes[i].z]));
    if(inside(t,xy))z.push(t.h(xy));
  }
  if(!z.length||Math.max(...z)-Math.min(...z)>g.modelToleranceM)return null;
  return R(z.reduce((n,x)=>n+x,0)/z.length);
}
function nearGaps(grid,anchor){
  const chosen=[],faces=grid.faces.filter(q=>q.cert.reason||!q.nodes.every(i=>grid.enabled[i])).sort((a,b)=>
    norm(sub(a.worldXY,anchor.xy))-norm(sub(b.worldXY,anchor.xy))||a.worldXY[1]-b.worldXY[1]);
  for(const f of faces){
    const at=f.worldXY;
    if(chosen.some(x=>x.xy[0]===at[0]&&x.xy[1]===at[1]))continue;
    chosen.push({code:f.cert.reason??'masked_to_keep_unwitnessed_gap',xy:at});
    if(chosen.length>=4)break;
  }
  return chosen;
}
function depthTriangles(D,report,g){
  const out=[],omitted={slope:0,heightBand:0,degenerate:0},checked=[];
  const max=g.maxSourceTriangles;
  let readCount=0;
  for(const row of report.patches){
    if(row.normal[2]<g.minZCos){omitted.slope+=row.triangles;continue;}
    if(row.worldBounds[2][1]<g.band[0]-eps||row.worldBounds[2][0]>g.band[1]+eps){omitted.heightBand+=row.triangles;continue;}
    if(readCount+row.triangles>max)return {out:[],omitted,checked,overBudget:true,readCount};
    checked.push(row.id);
    let offset=0;
    while(offset!==null){
      const a=D.patch(report,row.id,{offset,limit:24});
      for(const path of a.triangles){
        const ps=path.map(i=>local(g,a.vertices[i]));
        if(ps.some(p=>p[2]<g.band[0]-eps||p[2]>g.band[1]+eps)){omitted.heightBand++;continue;}
        const t=triangle(ps);
        if(!t){omitted.degenerate++;continue;}
        if(t.cos<g.minZCos){omitted.slope++;continue;}
        out.push(t);
      }
      readCount+=a.triangles.length;offset=a.next;
    }
  }
  return {out,omitted,checked,overBudget:false,readCount};
}
function survey(A,S){
  if(!S)return {coverage:{state:'not_requested',absenceProven:false},next:[],gaps:[]};
  const {pages,points,centers,radius,asOfMs,ttlMs,maxSurveys,limit}=S;
  if(pages===undefined||Array.isArray(pages)&&pages.length===0)
    return {coverage:{state:'needs_saved_surveys',absenceProven:false},gaps:[{code:'no_saved_world_survey'}],
      next:[{kind:'world_survey',rationale:'No saved public survey covers the requested stage scope.',candidateCenters:centers,requestedPoints:points,radius}]};
  const m=A.build(pages),opts={};
  if(asOfMs!==undefined)opts.asOfMs=asOfMs;
  if(ttlMs!==undefined)opts.ttlMs=ttlMs;
  const b=A.area(m,points,opts),requested={...opts,points,centers,radius};
  if(maxSurveys!==undefined)requested.maxSurveys=maxSurveys;
  if(limit!==undefined)requested.limit=limit;
  const plan=A.plan(m,requested),missing=b.rows.flatMap(r=>r.scope.filter(k=>k.status!=='sampled_reported_complete')
    .map(k=>({code:k.status,site:r.id,pos:r.pos,kind:k.kind})));
  return {coverage:{state:missing.length?'scope_gaps':'reported_loaded_scope_sample',asOfMs:b.asOfMs,ttlMs:b.ttlMs,
    counts:b.counts,absenceProven:false,scope:'public saved record footprints; not floor, clearance, or actual visibility'},
    gaps:missing.slice(0,8),next:missing.length?[{kind:'world_survey',
      rationale:'Resolve aged, capped, or unvisited scope; new reads may still be incomplete.',
      proposed:plan.suggested,remaining:plan.remaining}]:[]};
}
function briefFingerprint(c,images){
  const D=c.D;
  const stamp=source=>{
    if(!source||typeof source!=='object'||!Object.hasOwn(source,'image'))return source;
    const {image,...rest}=source,a=Number.isInteger(image)?images[image-1]:null;
    return {...rest,attachmentSha256:typeof a?.data==='string'?createHash('sha256').update(a.data).digest('hex'):null};
  };
  const depth=D&&typeof D==='object'?{...D,reference:stamp(D.reference),
    witnesses:Array.isArray(D.witnesses)?D.witnesses.map(stamp):D.witnesses}:D;
  return digest({...c,D:depth});
}

export function install({GtaError,E,s,globals}) {
  const need=(x,msg)=>{if(!x)throw new GtaError('sceneCartographer: '+msg);};
  const originals=new WeakMap(),session=()=>E?.als?.getStore?.()??s;
  function calculate(raw,showImage){
    const spec=input(raw,need),{name,g,anchor,D,S,P}=spec,child={images:[...s.images]},head=child.images.length,
      briefSha256=briefFingerprint(spec,child.images);
    const terrainLabel='Only modeled XY terrain triangles checked against independently witnessed depth geometry. Null is not empty space.';
    const next=[],gaps=[],stages=[],A=makeAtlas({GtaError,E,s:child}).globals.surveyAtlas;
    const S0=survey(A,S);
    stages.push({id:'savedScope',state:S0.coverage.state});
    next.push(...S0.next);gaps.push(...S0.gaps);

    let grid=null,evidenceImage=null,failure=null,floor=null,ground=null;
    if(D){
      const tool=makeDepth({GtaError,E,s:child}).globals.depthSurvey,report=tool.solve(D);
      stages.push({id:'depthWitness',state:report.state,patches:report.patches.length,
        ...(report.issues.length?{issues:[...report.issues]}:{})});
      if(showImage&&report.evidenceImage>head&&child.images[report.evidenceImage-1]&&s.images.length<12){
        const candidate=child.images[report.evidenceImage-1],size=q=>Math.ceil((q.data?.length??0)*.75);
        if(s.images.reduce((n,q)=>n+size(q),0)+size(candidate)<=8*1024*1024){
          s.images.push(candidate);evidenceImage=s.images.length;
        }
      }
      if(report.patches.length){
        floor=depthTriangles(tool,report,g);
        if(floor.overBudget)failure='source_geometry_budget';
        else if(floor.out.length)grid=sampleTerrain(g,floor.out);
        else failure='no_witnessed_floor_in_band';
      }else failure=report.issues[0]??'no_independent_depth_surface';
    }else{
      stages.push({id:'depthWitness',state:'not_provided'});failure='no_calibrated_depth_evidence';
    }
    const selectedAnchorH=onTerrain(g,grid,anchor.xy),hasFloor=grid&&grid.supported.length>0,hasAnchor=selectedAnchorH!==null;
    const terrainCoverage=grid?.terrainCoverage??{triangles:0,totalTriangles:2*(g.w-1)*(g.h-1),gapReasons:{}};
    const terrainState=grid?.status??'not_available';
    stages.push({id:'terrainSupport',state:terrainState,triangles:terrainCoverage.triangles,total:terrainCoverage.totalTriangles});
    stages.push({id:'anchor',state:hasAnchor?'modeled_height':'unknown_height'});
    if(failure||!hasFloor||!hasAnchor||terrainState==='partial_model'){
      const reasons=grid?nearGaps(grid,anchor):[];
      gaps.push({code:failure??(!hasAnchor?'anchor_outside_checked_terrain':'incomplete_terrain_model'),xy:anchor.xy});
      gaps.push(...reasons);
      next.push({kind:'calibrated_depth',atXY:anchor.xy,aimFloorBandM:g.band,nearbyGaps:reasons,
        observation:'Supply a calibrated depth view plus a separately displaced witness with overlapping floor visibility. Retain nulls at missing and occluded pixels.',
        ...(failure==='source_geometry_budget'?{constraint:'Use a narrower input depth crop or a bounded local floor survey rather than truncating triangles.'}:{})});
    }
    if(P){
      if(!hasFloor){
        stages.push({id:'authoredPlacement',state:'needs_terrain'});
      }else{
        const GF=globals?.groundFit;
        need(GF&&typeof GF.plan==='function'&&typeof GF.layout==='function','groundFit dependency is not installed');
        const candidate=GF.plan({...P,terrain:grid.terrain});
        const problem=(candidate.candidates??[]).slice(0,4).map(q=>({index:q.index,state:q.state,reason:q.reason??null}));
        ground={state:candidate.state,picked:candidate.pick??null,reason:problem,
          draft:candidate.state==='planned'?dataOnly(GF.layout(candidate).spec,need):null,
          footings:candidate.state==='planned'?dataOnly(candidate.footings??[],need):[]};
        stages.push({id:'authoredPlacement',state:candidate.state,selection:candidate.pick??null});
        if(candidate.state!=='planned'){
          gaps.push({code:candidate.state==='inconclusive'?'placement_crosses_unknown_support':'authored_placement_constraints_conflict'});
          next.push({kind:candidate.state==='inconclusive'?'calibrated_depth_for_candidate':'revise_authored_candidate',
            candidates:problem,rationale:'No authored candidate passed. Existing scene objects and protections were not moved or changed.'});
        }
      }
    }else stages.push({id:'authoredPlacement',state:'not_requested'});

    const surveyPending=S0.coverage.state==='scope_gaps'||S0.coverage.state==='needs_saved_surveys';
    const state=!hasFloor||!hasAnchor||surveyPending||P&&ground?.state==='inconclusive'?'needs_acquisition':
      P&&ground?.state!=='planned'?'placement_blocked':P?'drafted':'charted';
    const payload={format,name,...meta(),state,briefSha256,
      coordinateFrame:{basis:'world_xyz',units:'metres',gridRows:'increasing_world_y',bounds:[
        [g.origin[0],g.origin[1],g.band[0]],[R(g.origin[0]+(g.w-1)*g.step),R(g.origin[1]+(g.h-1)*g.step),g.band[1]]]},
      anchor:{id:anchor.id,xy:[...anchor.xy],yawDeg:anchor.yawDeg,position:hasAnchor?[...anchor.xy,selectedAnchorH]:null,
        evidence:hasAnchor?'witnessed_terrain_interpolation':'unresolved'},
      terrain:hasFloor?grid.terrain:null,
      witnessedSurface:{state:terrainState,scope:terrainLabel,checkedDepthPatches:floor?.checked??[],readTriangleCount:floor?.readCount??0,
        omitted:floor?.omitted??null,requestedFloorBandM:g.band},
      worldKeepOut:P?.worldKeepOut??null,worldKeepOutEvidence:P?'caller_authored_not_observed':'not_supplied',
      coverage:{terrain:terrainCoverage,survey:S0.coverage},gaps,next,placement:ground};
    const portable={...payload,sha256:digest(payload)};
    return {portable,summary:{...meta(),state,stages,next,gaps,terrain:terrainCoverage,evidenceImage,briefSha256,packSha256:portable.sha256}};
  }
  function plan(raw){
    const a=calculate(raw,true);
    const bytes=Buffer.from(canonical(a.portable),'utf8');
    originals.set(a.summary,{session:session(),portable:a.portable,bytes,digest:createHash('sha256').update(bytes).digest('hex')});return a.summary;
  }
  function model(result){
    const a=result&&originals.get(result);
    need(a&&a.session===session(),'pack needs the original plan from this script');return a;
  }
  function pack(result){return structuredClone(model(result).portable);}
  function wirePage(result,raw={}){
    const a=model(result),{offset=0,length=1536}=rec(raw,['offset','length'],2,need,'wire page');
    need(int(offset,0,a.bytes.length)&&int(length,1,4096),'invalid portable page range');
    const bytes=a.bytes.subarray(offset,offset+length),next=offset+bytes.length;
    return {...meta(),state:'encoded',offset,next:next<a.bytes.length?next:null,total:a.bytes.length,
      sha256:a.digest,base64:bytes.toString('base64')};
  }
  function check(brief,portable){
    const requested=dataOnly(portable,need),expected=calculate(brief,false).portable;
    const ok=requested.format===format&&requested.sha256===expected.sha256&&canonical(requested)===canonical(expected);
    return {...meta(),state:ok?'checked':'blocked',reason:ok?null:'pack_does_not_match_replay',packSha256:expected.sha256,
      replayState:expected.state};
  }
  return {globals:{sceneCartographer:{plan,pack,check,wirePage}}};
}
