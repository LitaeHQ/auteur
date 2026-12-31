// Append-only offline staging evidence. Supplied geometry, saved scope and
// an authored layout are distinct claims; none of them authorize live work.
import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';
import {install as makeCartographer} from './scene_cartographer.mjs';
import {install as makeAtlas} from './survey_atlas.mjs';

const tags=['scene evidence','staging','calibrated depth','saved survey','acquisition gaps','offline'];
export const api=[
  {name:'sceneDocket.schema',sig:'sceneDocket.schema()',returns:'{format,brief,round,flow,executed:false}',tags,
    example:"return sceneDocket.schema()",
    summary:'Offline. Read the input contract, origin and unit rules, saved scope semantics and methods for a staged evidence continuation.'},
  {name:'sceneDocket.start',sig:'sceneDocket.start(brief,firstRound)',returns:'{state,round,revisionSha256,terrain,candidates,next,executed:false}',tags,
    example:"return sceneDocket.start(stagingBrief, {id:\"initialEvidence\", depth:calibratedDepthBundle})",
    summary:'Offline. Start a bounded, immutable staging docket. Recheck each authored layout candidate against whole independently witnessed terrain triangles separately from dated saved survey scope. See sceneDocket.schema().'},
  {name:'sceneDocket.advance',sig:'sceneDocket.advance(original,{id,depth?,pages?,asOfMs?})',returns:'{state,round,revisionSha256,terrain,candidates,changes,next,executed:false}',tags,
    example:"const d=sceneDocket.start(stagingBrief, firstRound); return sceneDocket.advance(d, {id:\"scopeUpdate\", pages:newerSavedSurveyPages})",
    summary:'Offline. Append only new supplied calibrated depth or saved survey pages (or advance the stated historical review clock). No prior evidence is replaced. Conflicting overlaps can revoke earlier candidate eligibility.'},
  {name:'sceneDocket.inspect',sig:'sceneDocket.inspect(original,id)',returns:'{state,ground,scope,disposition,previewLayout,next,executed:false}',tags,
    example:"const d=sceneDocket.start(stagingBrief, firstRound); return sceneDocket.inspect(d, stagingBrief.placement.candidates[0].id)",
    summary:'Offline. Inspect one candidate’s evidence, why it is exploratory, or a separately labelled preview layout. Missing placement support cannot produce even a preview.'},
  {name:'sceneDocket.lineage',sig:'sceneDocket.lineage(original)',returns:'{state,briefSha256,revisionSha256,ancestors,candidateIds,executed:false}',tags,
    example:"const d=rounds.reduce((p,r)=>p?sceneDocket.advance(p,r):sceneDocket.start(stagingBrief,r),null); return sceneDocket.lineage(d)",
    summary:'Offline. Read the verified append-only revision lineage of the original same-script docket. A continuation consumer can reject unrelated or stale revisions without trusting copied summaries.'},
  {name:'sceneDocket.handoff',sig:'sceneDocket.handoff(original,id)',returns:'{state,reason?,artifact?,executed:false}',tags,
    example:"const d=rounds.reduce((p,r)=>p?sceneDocket.advance(p,r):sceneDocket.start(stagingBrief,r),null); return sceneDocket.handoff(d, candidateId)",
    summary:'Offline. Handoff a portable draft only for one candidate checked against witnessed model terrain and explicit dated saved point-kind scope. No handoff for exploratory, contradicted or unsupported candidates.'},
  {name:'sceneDocket.wirePage',sig:'sceneDocket.wirePage(original,id,{offset?,length?}={})',returns:'{state,sha256,base64,offset,next,total,executed:false}',tags,
    example:"const d=rounds.reduce((p,r)=>p?sceneDocket.advance(p,r):sceneDocket.start(stagingBrief,r),null); return sceneDocket.wirePage(d, candidateId, {offset:0,length:1400})",
    summary:'Return the exact UTF-8 bytes of a conditionally checked offline draft in bounded base64 pages. No read, write, release or game action.'},
  {name:'sceneDocket.check',sig:'sceneDocket.check(brief,rounds,portableArtifact)',returns:'{state,reason?,sha256?,executed:false}',tags,
    example:"return sceneDocket.check(stagingBrief, originalOrderedRounds, decodedDocketArtifact)",
    summary:'Recompute an exact portable handoff from the original immutable brief and acquisition sequence. Reject changed or rehashed content and any candidate not eligible at the last review.'}
];

const format='auteur.scene-docket/1', artifactFormat='auteur.scene-docket-handoff/1';
const limits='Modeled authored layout with checked supplied depth and separate nominal saved point-kind scope only. No absence, continuous surveyed clearance, engineering/support, rendered visibility, live state or execution proof.';
const meta=()=>({source:'supplied-scene-evidence',worldClearance:null,liveConfirmed:null,visualConfirmed:null,absenceProven:false,executed:false});
const num=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const int=(n,a,b)=>Number.isSafeInteger(n)&&n>=a&&n<=b;
const id=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,27}$/.test(x)&&!(x in Object.prototype)&&x!=='then';
const stable=o=>Array.isArray(o)?o.map(stable):o!==null&&typeof o==='object'?Object.fromEntries(Object.keys(o).sort().map(k=>[k,stable(o[k])])):o;
const canonical=o=>JSON.stringify(stable(o));
const hashBuffer=o=>createHash('sha256').update(o).digest('hex');
const digest=o=>hashBuffer(canonical(o));
const r5=v=>Number(v.toFixed(5));

function plain(value,need){
  let nodes=30000,chars=10*1024*1024;
  function one(raw,depth){
    need(--nodes>=0&&depth<=20,'input nesting or item budget exceeded');
    if(raw===null||typeof raw==='boolean')return raw;
    if(typeof raw==='string'){chars-=raw.length;need(chars>=0,'input text budget exceeded');return raw;}
    if(typeof raw==='number'){need(Number.isFinite(raw),'nonfinite input');return raw;}
    need(typeof raw==='object'&&!isProxy(raw),'use plain JSON only');
    const arr=Array.isArray(raw),p=Object.getPrototypeOf(raw),keys=Reflect.ownKeys(raw);
    need(arr||p===null||(!isProxy(p)&&Object.getPrototypeOf(p)===null),'unexpected JSON object prototype');
    if(arr)need(keys.pop()==='length'&&keys.length===raw.length&&keys.length<=1500,'expected a dense bounded array');
    else need(keys.length<=128,'object field budget exceeded');
    const result=arr?[]:Object.create(null);
    for(const [i,k] of keys.entries()){
      const d=Object.getOwnPropertyDescriptor(raw,k);
      need(typeof k==='string'&&k.length<=100&&(!arr||k===String(i))&&d.enumerable&&Object.hasOwn(d,'value'),
        'unexpected JSON key or accessor');
      result[k]=one(d.value,depth+1);
    }
    return result;
  }
  return one(value,0);
}
function fields(a,allowed,required,need,label){
  need(a&&typeof a==='object'&&!Array.isArray(a)&&Object.keys(a).every(k=>allowed.includes(k))&&required.every(k=>Object.hasOwn(a,k)),
    'use '+label+' fields '+allowed.join(', '));
  return a;
}
const vec=(x,n,min,max)=>Array.isArray(x)&&x.length===n&&x.every(a=>num(a,min,max));
function brief(raw,need){
  const b=fields(plain(raw,need),['format','name','grid','placement','survey','mergeToleranceM'],['format','name','grid','placement','survey'],need,'brief');
  need(b.format===format&&id(b.name),'invalid format or docket name');
  const g=fields(b.grid,['origin','size','stepM','floorBandM','maxSlopeDeg','modelToleranceM','maxSourceTriangles'],
     ['origin','size','stepM','floorBandM'],need,'grid');
  g.maxSlopeDeg??=22;g.modelToleranceM??=.025;g.maxSourceTriangles??=6000;b.mergeToleranceM??=.02;
  need(vec(g.origin,2,-1e5,1e5)&&vec(g.size,2,2,17)&&g.size.every(Number.isInteger)&&num(g.stepM,.25,3)&&
    vec(g.floorBandM,2,-1e5,1e5)&&num(g.floorBandM[1]-g.floorBandM[0],.01,20)&&num(g.maxSlopeDeg,1,55)&&
    num(g.modelToleranceM,.003,.065)&&int(g.maxSourceTriangles,16,12000)&&num(b.mergeToleranceM,.002,.06)&&
    g.origin.every((x,i)=>x+g.stepM*(g.size[i]-1)<=1e5),'grid, slope or evidence tolerance is out of bounds');
  const P=fields(b.placement,['layout','anchor','feet','worldKeepOut','bodyGapM','surfaceBandM','datumBandM','candidates'],
    ['layout','anchor','feet','worldKeepOut','candidates'],need,'placement');
  P.surfaceBandM??=.01;
  need(num(P.surfaceBandM,0,.05)&&Array.isArray(P.candidates)&&int(P.candidates.length,1,6),'choose 1–6 authored candidates and a surface band up to .05 m');
  const ids=new Set();
  for(const a of P.candidates){
    fields(a,['id','xy','yawDeg','scopeOffsets'],['id','xy','yawDeg'],need,'candidate');
    a.scopeOffsets??=[];
    need(id(a.id)&&!ids.has(a.id)&&vec(a.xy,2,-1e5,1e5)&&num(a.yawDeg,-360,360)&&
      Array.isArray(a.scopeOffsets)&&int(a.scopeOffsets.length,0,3)&&a.scopeOffsets.every(p=>vec(p,3,-40,40)),
      'invalid candidate id, XY, yaw or coverage offsets');
    ids.add(a.id);
  }
  const S=fields(b.survey,['kinds','ttlMs','radius','centers'],['kinds','radius'],need,'survey policy');
  S.ttlMs??=3000;S.centers??=[];
  need(Array.isArray(S.kinds)&&int(S.kinds.length,1,3)&&S.kinds.every(k=>['ped','vehicle','object'].includes(k))&&
    new Set(S.kinds).size===S.kinds.length&&int(S.ttlMs,1,300000)&&num(S.radius,1,200)&&
    Array.isArray(S.centers)&&int(S.centers.length,0,10),'invalid saved survey policy');
  const centers=new Set();
  for(const c of S.centers){
    fields(c,['id','pos'],['id','pos'],need,'survey center');
    need(id(c.id)&&!centers.has(c.id)&&vec(c.pos,3,-1e5,1e5),'invalid or repeated offered survey center');
    centers.add(c.id);
  }
  return b;
}
function roundRecord(raw,previous,need){
  const u=fields(plain(raw,need),['id','depth','pages','asOfMs'],['id'],need,'round');
  const explicitClock=Object.hasOwn(u,'asOfMs');
  need(u.depth==null||typeof u.depth==='object','depth is a calibrated depth bundle; leave it out for none');
  u.depth??=null;u.pages??=[];u.asOfMs??=previous?.asOfMs??null;
  need(id(u.id)&&(!previous||!previous.ledger.some(e=>e.id===u.id))&&Array.isArray(u.pages)&&int(u.pages.length,0,12)&&
    (u.asOfMs===null||int(u.asOfMs,0,Number.MAX_SAFE_INTEGER-1_000_000)),'invalid round id, pages or stated clock');
  need(previous===null||previous.asOfMs===null||u.asOfMs>=previous.asOfMs,'the stated review clock cannot move backwards');
  need(previous===null||u.depth!==null||u.pages.length>0||u.asOfMs>previous.asOfMs,'an added round must contain evidence or move the stated clock forward');
  if(u.pages.length){
    const time=u.pages.at(-1)?.source?.receivedAtMs;
    need(int(time,0,Number.MAX_SAFE_INTEGER-1_000_000),'new saved pages need source times');
    if(!explicitClock) u.asOfMs=Math.max(previous?.asOfMs??0,time);
    need(u.asOfMs>=time,'stated review clock is before new survey data');
  }
  return u;
}

function topology(g){
  const [w,h]=g.size,faces=[],around=Array.from({length:w*h},()=>[]);
  for(let y=0;y<h-1;y++)for(let x=0;x<w-1;x++){
    const i=y*w+x;
    for(const nodes of [[i,i+1,i+w+1],[i,i+w+1,i+w]]){
      const f={id:faces.length,cell:[x,y],half:faces.length%2,nodes};faces.push(f);
      for(const v of nodes)around[v].push(f.id);
    }
  }
  return {faces,around};
}
function fused(g,sources,tol){
  const [w,h]=g.size,{faces,around}=topology(g);
  const claims=sources.filter(s=>s.grid).map(s=>{
    const values=s.grid.heights.flat(),vertices=new Set(),triangles=new Set();
    for(const f of faces)if(f.nodes.every(i=>values[i]!==null)){triangles.add(f.id);f.nodes.forEach(i=>vertices.add(i));}
    return {id:s.id,values,triangles,vertices,maxErrorM:s.maxErrorM};
  });
  const conflicts=[], disagreements=new Map();
  const zs=Array.from({length:w*h},(_,i)=>{
    const seen=claims.filter(a=>a.vertices.has(i)).map(v=>({round:v.id,z:v.values[i]}));
    if(!seen.length)return null;
    const spread=Math.max(...seen.map(x=>x.z))-Math.min(...seen.map(x=>x.z));
    if(spread>tol+1e-10){
      conflicts.push({node:[i%w,Math.floor(i/w)],xy:[g.origin[0]+i%w*g.stepM,g.origin[1]+Math.floor(i/w)*g.stepM],reports:seen});
      disagreements.set(i,true);return null;
    }
    return seen.reduce((a,b)=>a+b.z,0)/seen.length;
  });
  const maxGrad=Math.tan(g.maxSlopeDeg*Math.PI/180);
  const candidate=faces.map(f=>{
    const full=claims.filter(s=>s.triangles.has(f.id));
    if(f.nodes.some(i=>disagreements.has(i)))return {...f,reason:'conflicting_height',owners:[]};
    if(!full.length)return {...f,reason:f.nodes.every(i=>zs[i]!==null)?'no_single_witnessed_triangle':'outside_witnessed_surface',owners:[]};
    const [a,b,c]=f.nodes.map(i=>zs[i]);
    if(Math.hypot(b-a,c-b)/g.stepM>maxGrad+1e-10)return {...f,reason:'fused_slope_outside_policy',owners:[]};
    // An affine triangle reaches its largest deviation at a vertex. Add the
    // individual Cartographer fit error on top of that exact merge deviation.
    const extraM=Math.max(...full.map(s=>s.maxErrorM+Math.max(...f.nodes.map(i=>Math.abs(s.values[i]-zs[i])))));
    return {...f,reason:null,owners:full.map(s=>s.id),extraM};
  });
  const enabled=zs.map(z=>z!==null),active=f=>f.nodes.every(i=>enabled[i]);
  let masked=0;
  while(true){
    const bad=candidate.filter(f=>f.reason&&active(f));
    if(!bad.length)break;
    const involved=[...new Set(bad.flatMap(f=>f.nodes))];
    const hit=involved.map(i=>{
      const incident=around[i].map(u=>candidate[u]).filter(active),loss=incident.filter(f=>!f.reason).length;
      return {i,loss,fix:incident.length-loss};
    }).sort((a,b)=>a.loss/a.fix-b.loss/b.fix||b.fix-a.fix||a.i-b.i)[0];
    enabled[hit.i]=false;masked++;
  }
  const grid={origin:g.origin,stepM:g.stepM,heights:Array.from({length:h},(_,y)=>
    Array.from({length:w},(_,x)=>enabled[y*w+x]?zs[y*w+x]:null))};
  const owned=candidate.filter(f=>!f.reason&&active(f));
  return {grid,conflicts,all:candidate,owned,guardM:owned.length?Math.max(...owned.map(f=>f.extraM)):0,
    summary:{supported:owned.length,total:faces.length,maskedVertices:masked,conflicts:conflicts.length,
      ungroundedBridges:candidate.filter(x=>x.reason==='no_single_witnessed_triangle').length}};
}

function scopeOf(A,history,b,c,h){
  const cfg=b.survey,points=[[...c.xy,h],...c.scopeOffsets.map(([x,y,z])=>[c.xy[0]+x,c.xy[1]+y,h+z])]
    .map((pos,i)=>({id:'s'+i,pos,kinds:cfg.kinds}));
  if(!history.atlas)return {state:'no_saved_pages',points,rows:[],next:cfg.centers.length
    ?{kind:'nominal_saved_survey',candidate:c.id,points,centers:cfg.centers,radius:cfg.radius}
    :{kind:'offer_survey_centers',candidate:c.id,points,radius:cfg.radius}};
  const opts={asOfMs:history.asOfMs,ttlMs:cfg.ttlMs}, area=A.area(history.atlas,points,opts);
  const related=area.rows.filter(r=>r.scope.some(k=>k.status!=='sampled_reported_complete'));
  if(!related.length)return {state:'nominal_scope_sampled',points,rows:area.rows,next:null};
  const proposed=cfg.centers.length?A.plan(history.atlas,{...opts,points,centers:cfg.centers,
    radius:cfg.radius,maxSurveys:3,limit:8}):null;
  return {state:'scope_gaps',points,rows:area.rows,next:{kind:cfg.centers.length?'nominal_saved_survey':'offer_survey_centers',
    candidate:c.id,points:related.map(r=>({id:r.id,pos:r.pos,scope:r.scope.filter(k=>k.status!=='sampled_reported_complete')})),
    proposed:proposed?.suggested??[],remaining:proposed?.remaining??[],radius:cfg.radius}};
}
function scopeTag(c){return c?{id:c.id,state:c.state,ground:c.ground.reason??c.ground.state,scope:c.scope.state}:null;}
function outline(c){return {id:c.id,state:c.state,ground:c.ground.state,reason:c.ground.reason??null,scope:c.scope.state};}

export function install({GtaError,E,s,globals}){
  const need=(ok,reason)=>{if(!ok)throw new GtaError('sceneDocket: '+reason);};
  const receipts=new WeakMap(),session=()=>E?.als?.getStore?.()??s;
  const atlas=makeAtlas({GtaError,E,s}).globals.surveyAtlas;
  const GF=globals?.groundFit;
  function one(b,p,u){
    const R=roundRecord(u,p,need),ledger=p?.ledger??[],sources=p?.sources??[],pages=(p?.pages??[]).concat(R.pages);
    need(ledger.length<6&&pages.length<=12&&(!R.depth||sources.length<4),'use at most six rounds, twelve survey pages and four depth bundles');
    let index=p?.atlas??null;
    if(R.pages.length||!index&&pages.length){
      if(p?.pages.length)need(R.pages[0]?.source?.receivedAtMs>p.pages.at(-1)?.source?.receivedAtMs,'append only newer saved survey pages');
      index=atlas.build(pages);
    }
    let evidence=null;
    if(R.depth){
      // This operation consumes attached depth but does not fill the user's
      // image budget with intermediate depth diagnostics.
      const cart=makeCartographer({GtaError,E,s:{images:[...s.images]},globals}).globals.sceneCartographer;
      const read=cart.plan({name:b.name,grid:b.grid,depth:R.depth}),m=cart.pack(read);
      need(!sources.some(x=>x.briefSha256===m.briefSha256),'this depth bundle is already recorded');
      evidence={id:R.id,briefSha256:m.briefSha256,packSha256:m.sha256,grid:m.terrain,triangles:m.coverage.terrain.triangles,
        maxErrorM:m.coverage.terrain.maxInterpolationErrorM??0,reason:m.terrain?null:m.gaps[0]?.code??'depth_unavailable'};
    }
    const ns=evidence?sources.concat(evidence):sources;
    const note={id:R.id,asOfMs:R.asOfMs,depth:evidence?{briefSha256:evidence.briefSha256,cartographerSha256:evidence.packSha256,
      triangles:evidence.triangles,reason:evidence.reason}:null,pages:R.pages.map(pg=>({sha256:digest(pg),receivedAtMs:pg.source.receivedAtMs}))};
    const h={ledger:ledger.concat(note),sources:ns,pages,atlas:index,asOfMs:R.asOfMs};
    const mesh=fused(b.grid,ns,b.mergeToleranceM),{candidates,...fixed}=b.placement;
    need(GF&&typeof GF.plan==='function'&&typeof GF.layout==='function','groundFit dependency is not installed');
    const all=candidates.map(c=>{
      const fit=GF.plan({...fixed,terrain:mesh.grid,candidates:[{xy:c.xy,yawDeg:c.yawDeg}],
        surfaceBandM:fixed.surfaceBandM+mesh.guardM});
      const g=fit.candidates[0],provisional=fit.state==='planned'?GF.layout(fit).spec:null;
      const scope=provisional?scopeOf(atlas,h,b,c,g.datumZ):{state:'not_evaluated_without_grounded_pose',next:null};
      const state=provisional?(scope.state==='nominal_scope_sampled'?'model_review_ready':'exploratory_only'):
        fit.state==='blocked'?'authored_blocked':'needs_surface_evidence';
      let next=scope.next;
      if(!provisional){
        const f=g.triangle&&mesh.all.find(x=>x.cell[0]===g.triangle[0]&&x.cell[1]===g.triangle[1]&&x.half===g.triangle[2]);
        next=g.reason==='missing-terrain'?{kind:f?.reason==='conflicting_height'?'reconcile_disagreeing_supplied_surfaces':'request_displaced_depth_pair',
          candidate:c.id,targetXY:f?[b.grid.origin[0]+(f.cell[0]+.5)*b.grid.stepM,b.grid.origin[1]+(f.cell[1]+.5)*b.grid.stepM]:c.xy,
          floorBandM:b.grid.floorBandM,reason:f?.reason??'masked_triangle',...(f?{cell:f.cell,half:f.half}:{})}:
          {kind:'revise_authored_constraints_or_candidate',candidate:c.id,reason:g.reason??fit.state};
      }
      return {id:c.id,state,ground:{...g,footings:fit.footings??[]},scope,previewLayout:provisional,next};
    });
    const decisions=all.map(outline),changes=[];
    if(p)for(const d of all){
      const o=p.all.find(x=>x.id===d.id),from=scopeTag(o),to=scopeTag(d);
      if(canonical(from)!==canonical(to))changes.push({id:d.id,from:from.state,to:to.state,
        disposition:from.state==='model_review_ready'?'eligibility_revoked':to.state==='model_review_ready'?'eligibility_gained':'evidence_changed',reason:to.scope==='scope_gaps'&&to.ground==='planned'?'saved_scope_gap':to.ground});
    }
    if(p)note.changes=changes;
    const briefSha256=p?.briefSha256??digest(b),revisionSha256=digest({briefSha256,ledger:h.ledger,geometry:mesh.grid,decisions}),
      state=all.some(x=>x.state==='model_review_ready')?'model_review_ready':all.some(x=>x.state==='exploratory_only')?
        'exploratory_only':all.some(x=>x.state==='needs_surface_evidence')?'needs_acquisition':'authored_blocked';
    const result={state,round:R.id,revisionSha256,candidates:decisions,changes,next:all.flatMap(x=>x.next?[x.next]:[]),
      terrain:mesh.summary,modelHeightGuardM:r5(mesh.guardM),...meta()};
    const ancestors=p?p.ancestors.concat(p.revisionSha256):[];
    return {...h,brief:b,briefSha256,mesh,all,result,revisionSha256,ancestors};
  }
  function save(m){
    const publicResult=structuredClone(m.result);
    receipts.set(publicResult,{m,session:session()});return publicResult;
  }
  function get(o){
    const a=receipts.get(o);need(a&&a.session===session(),'use the original docket from this script');return a.m;
  }
  function find(m,key){const c=m.all.find(x=>x.id===key);need(c,'no such authored candidate');return c;}
  function portable(m,c){
    if(c.state!=='model_review_ready')return null;
    const {previewLayout,next,...rest}=c, frame={basis:'world_xyz',units:'metres',gridRows:'increasing_world_y',
      origin:m.brief.grid.origin,stepM:m.brief.grid.stepM,size:m.brief.grid.size,floorBandM:m.brief.grid.floorBandM};
    const p={format:artifactFormat,scope:'checked_offline_candidate_not_runtime',state:c.state,candidateId:c.id,
      briefSha256:m.briefSha256,revisionSha256:m.revisionSha256,frame,geometry:m.mesh.grid,
      parentRevisions:m.ledger,triangleOwners:m.mesh.owned.map(f=>[f.id,...f.owners]),terrainSummary:m.mesh.summary,
      conflicts:m.mesh.conflicts,modelHeightGuardM:m.mesh.guardM,worldKeepOut:m.brief.placement.worldKeepOut,
      candidate:rest,layout:previewLayout,limits,...meta()};
    return {...p,sha256:digest(p)};
  }
  function schema(){return {
    format,brief:{required:['format','name','grid','placement','survey'],optional:{mergeToleranceM:'0.002–0.06 m, default .02; larger overlap differences quarantine affected triangles'},
      grid:{origin:'world XY lower-left, metres',size:'[columns,rows], 2–17 each',stepM:'.25–3 m; rows increase world Y',
        floorBandM:'explicit absolute [lowZ,highZ]',optional:['maxSlopeDeg','modelToleranceM','maxSourceTriangles']},
      placement:{required:['layout','anchor','feet','worldKeepOut','candidates'],optional:['bodyGapM','surfaceBandM','datumBandM'],
        candidates:'1–6 {id,xy:[worldX,worldY],yawDeg,scopeOffsets?}; up to three explicit world XYZ offsets in metres, relative to candidate datum. Always request the datum itself.',
        interpretation:'Ground Fit fields except terrain. Keep-outs authored, not observed. Each body and footing needs covered model triangles.'},
      survey:{required:['kinds','radius'],optional:{ttlMs:'1–300000, default 3000',centers:'up to ten offered {id,pos:[worldX,worldY,worldZ]}'}}},
    round:{id:'unique short ID',depth:'optional same input as depthSurvey.solve; independent calibrated reference and witnesses; up to four total',
      pages:'optional strictly newer same-session saved auteur.survey/1 records; at most 12 total',asOfMs:'optional nondecreasing supplied historical clock, same units as page receivedAtMs; max six rounds'},
    flow:['sceneDocket.start','sceneDocket.inspect','sceneDocket.advance','sceneDocket.handoff','sceneDocket.wirePage','sceneDocket.check'],
    limits,...meta()};}
  function start(B,R){return save(one(brief(B,need),null,R));}
  function advance(o,R){const a=get(o);return save(one(a.brief,a,R));}
  function inspect(o,key){const m=get(o),c=find(m,key);return {...structuredClone(c),revisionSha256:m.revisionSha256,
    disposition:c.state==='exploratory_only'?'preview_not_portable_review':'not_live_evidence',limits,...meta()};}
  function lineage(o){
    const m=get(o);
    return {state:'scoped_offline_history',briefSha256:m.briefSha256,revisionSha256:m.revisionSha256,
      ancestors:[...m.ancestors],candidateIds:m.all.map(c=>c.id),...meta()};
  }
  function handoff(o,key){
    const m=get(o),a=portable(m,find(m,key));return a?{state:'ready_for_offline_review',artifact:structuredClone(a),...meta()}:
      {state:'blocked',reason:'candidate_not_model_review_ready',...meta()};
  }
  function wirePage(o,key,opts={}){
    const m=get(o),a=portable(m,find(m,key));
    if(!a)return {state:'blocked',reason:'candidate_not_model_review_ready',...meta()};
    const b=Buffer.from(canonical(a),'utf8'),{offset=0,length=1536}=fields(plain(opts,need),
      ['offset','length'],[],need,'page');
    need(int(offset,0,b.length)&&int(length,1,4096),'invalid wire page bounds');
    const slice=b.subarray(offset,offset+length),next=offset+slice.length;
    return {state:'encoded',offset,next:next<b.length?next:null,total:b.length,sha256:hashBuffer(b),base64:slice.toString('base64'),...meta()};
  }
  function check(B,rs,artifact){
    const b=brief(B,need),q=plain(artifact,need);
    need(!isProxy(rs)&&Array.isArray(rs)&&int(rs.length,1,6),'provide 1–6 original rounds');
    const keys=Reflect.ownKeys(rs);
    need(keys.pop()==='length'&&keys.length===rs.length,'use dense original rounds');
    let m=null;
    for(const [i,key] of keys.entries()){
      const d=Object.getOwnPropertyDescriptor(rs,key);
      need(key===String(i)&&d.enumerable&&Object.hasOwn(d,'value'),'unexpected round entry');
      m=one(b,m,d.value);
    }
    const c=m.all.find(x=>x.id===q?.candidateId),a=c?portable(m,c):null;
    if(!a||q.format!==artifactFormat||q.sha256!==a.sha256||canonical(q)!==canonical(a))
      return {state:'blocked',reason:a?'artifact_does_not_match_exact_replay':'candidate_not_model_review_ready',...meta()};
    return {state:'checked',sha256:a.sha256,revisionSha256:m.revisionSha256,...meta()};
  }
  return {globals:{sceneDocket:{schema,start,advance,inspect,lineage,handoff,wirePage,check}}};
}
