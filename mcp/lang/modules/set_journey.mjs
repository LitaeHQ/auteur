// An offline survey-to-authored-set handoff. No game binding, mutation,
// model lookup, runtime evidence or camera/capture access.
import {createHash} from 'node:crypto';
import {install as makeLayout} from './set_layout.mjs';
import {install as makeLocate} from './set_locate.mjs';
import {install as makeRoom} from './room_map.mjs';
import {install as makeProxy} from './set_proxy.mjs';
import {axesFromRotation,obbCorners} from './spatial.mjs';
import {isProxy} from 'node:util/types';

const tags=['reusable set workflow','survey registration','authoring handoff','room route','bounded repair','editable proxy','offline'];
const demo='const a={min:[-.08,-.08,0],max:[.08,.08,.28]};const reference={anchors:{deck:{pos:[0,0,0]}},assets:{stock:{model:"ceramic",source:"model",box:a}},props:{west:{asset:"stock",anchor:"deck",offset:[-3,-2,0]},east:{asset:"stock",anchor:"deck",offset:[-1.6,-2,0]},north:{asset:"stock",anchor:"deck",offset:[-3,-1,0]},seal:{asset:"stock",anchor:"deck",offset:[-1.55,-.9,.2]}}};const survey={sample:"supplied",rows:Object.entries(reference.props).map(([id,q])=>({id,model:"ceramic",box:a,pos:q.offset,yawDeg:0,scale:1}))};const layout={anchors:{deck:{pos:[0,0,0]}},assets:{stock:{model:"plinth",source:"model",box:{min:[-.2,-.55,0],max:[.2,.55,.8]}}},props:{stand:{asset:"stock",anchor:"deck",offset:[-.52,.85,0]}}};const b={location:{reference,brief:{anchor:"deck",fit:["west","east","north"],witness:["seal"]},survey},author:{layout,anchor:"deck"},space:{floor:{min:[-4,-3],max:[4,3]},walls:{wall:{min:[-.1,-3],max:[.1,3],along:"y"}},portals:{pass:{wall:"wall",span:[.4,1.3]}},fixedKeepOut:{}},travel:{from:[-3,0],to:[3,0],envelope:{widthM:.5,lengthM:.5,heightM:1.75},offer:["pass"]},repairs:[{id:"clear-the-pass",moves:{stand:[0,1.05]}}]};';
export const api=[
  {name:'setJourney.plan',sig:'setJourney.plan({location,author,space,travel,repairs?})',tags,
    returns:'{state:"planned"|"blocked"|"inconclusive",steps,repair,briefSha256,attempts,visualConfirmed:null,executed:false}',
    summary:'Offline. Locate a known surveyed motif with a withheld role, rebase a separate authored set into that frame, test it against retained supplied occupancy and room route, and try only offered support-stack corrections. Produce a portable, replayable handoff and editable proxy; never authorizes gameplay.',
    example:demo+'return setJourney.plan(b);'},
  {name:'setJourney.handoff',sig:'setJourney.handoff(original)',tags,
    returns:'{format:"auteur.set-placement/1",layout,route,frame,repair,exports,evidence,sha256}',
    summary:'Offline. Return exact scoped authored geometry, route draft and export shapes from the original in-session plan. Supplied surveys remain unverified, runtime remains blocked, and no existing survey object is in the build scope.',
    example:demo+'const p=setJourney.plan(b);return setJourney.handoff(p);'},
  {name:'setJourney.check',sig:'setJourney.check(brief,handoff)',tags,
    returns:'{state:"checked"|"blocked"|"inconclusive",reason,steps,sha256,visualConfirmed:null,executed:false}',
    summary:'Offline. Independently redo motif matching, correction, layout and saved whole-route clearance using the original brief, then rebuild and compare all portable outputs. A rehashed, stale, rounded or unapproved draft does not bypass replay.',
    example:demo+'const p=setJourney.plan(b);return setJourney.check(b,setJourney.handoff(p));'},
];

const RAD=Math.PI/180,E=1e-8;
const evidence={source:'supplied-model',runtime:'blocked',executed:false,visualConfirmed:null,worldClearance:null};
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const own=(o,k)=>Object.hasOwn(o,k);
const finite=(x,l,h)=>Number.isFinite(x)&&x>=l&&x<=h;
const tag=x=>typeof x==='string'&&/^[A-Za-z][\w-]{0,31}$/.test(x)&&!(x in Object.prototype)&&x!=='then';
const vec=(x,k,cap)=>Array.isArray(x)&&x.length===k&&x.every(y=>finite(y,-cap,cap));
const sum=(a,b)=>a.map((v,k)=>v+b[k]);
const sub=(a,b)=>a.map((v,k)=>v-b[k]);
const spin=([x,y,z=0],d)=>[x*Math.cos(d*RAD)-y*Math.sin(d*RAD),x*Math.sin(d*RAD)+y*Math.cos(d*RAD),z];
const result=(state,x={})=>({...evidence,state,...x});
const clone=x=>JSON.parse(JSON.stringify(x));
const stable=x=>Array.isArray(x)?x.map(stable):obj(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
const fingerprint=x=>createHash('sha256').update(JSON.stringify(stable(x))).digest('hex');
const caseHas=(o,k)=>Object.keys(o).some(x=>x.toLowerCase()===k.toLowerCase());
const geometryOverlap=(b,f)=>b.min.every((x,j)=>Math.max(x,f.min[j])<Math.min(b.max[j],f.max[j])-E);
const format='auteur.set-placement/1';

function copy(input,need){
  let limit=40000;
  function one(x,depth){
    need(--limit>0&&depth<=20,'bounded acyclic input required');
    if(x===null||typeof x==='boolean'||typeof x==='string')return x;
    if(typeof x==='number'){need(Number.isFinite(x),'finite input numbers required');return x;}
    need(typeof x==='object'&&!isProxy(x),'expected only plain JSON data');
    const arr=Array.isArray(x), proto=Object.getPrototypeOf(x);
    need(arr||proto===null||(!isProxy(proto)&&Object.getPrototypeOf(proto)===null),'expected a plain record');
    const keys=Reflect.ownKeys(x);
    if(arr)need(keys.pop()==='length'&&keys.length===x.length&&x.length<=256,'dense bounded array required');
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
function rectFor(pos,yawDeg,box,frame){
  const world=obbCorners({pos,...axesFromRotation([0,0,yawDeg])},box.min,box.max);
  const local=world.map(p=>spin(sub(p,frame.pos),-frame.yawDeg));
  return {min:[0,1,2].map(k=>Math.min(...local.map(p=>p[k]))),max:[0,1,2].map(k=>Math.max(...local.map(p=>p[k])))};
}
const xy=r=>({min:r.min.slice(0,2),max:r.max.slice(0,2)});

export function install({GtaError}){
  const lay=makeLayout({GtaError}).globals.setLayout;
  const locate=makeLocate({GtaError}).globals.setLocate;
  const room=makeRoom({GtaError}).globals.roomMap;
  const host=makeProxy({GtaError}), proxy=host.globals.setProxy;
  const held=new WeakMap();
  const need=(x,why)=>{if(!x)throw new GtaError('setJourney: '+why);};
  const fields=(o,ks,label)=>need(obj(o)&&Object.keys(o).every(k=>ks.includes(k)),'invalid '+label+' fields');
  function keys(o,min,max,label){
    const l=obj(o)?Object.keys(o):[];
    need(obj(o)&&finite(l.length,min,max)&&l.every(tag)&&new Set(l.map(k=>k.toLowerCase())).size===l.length,label+' needs '+min+'–'+max+' distinct names');
    return l;
  }
  function context(input){
    // Preference arrays retain their authored order; normalize record
    // order so harmless JSON reordering cannot change the portable map.
    // The fingerprint covers exact brief data, not operation receipts.
    const raw=copy(input,need),b=stable(raw), briefSha256=fingerprint(b);
    fields(b,['location','author','space','travel','repairs'],'brief');
    const {location,author,space,travel,repairs=[]}=b;
    fields(location,['reference','brief','survey'],'location');
    fields(author,['layout','anchor','name','allowEstimates','omitPlaceholders'],'author');
    fields(space,['floor','walls','portals','marks','fixedKeepOut','wallBandM'],'space');
    fields(travel,['from','to','envelope','open','offer','maxScenarios'],'travel');
    need(typeof author.anchor==='string'&&tag(author.anchor),'author needs an explicit datum anchor');
    const {name='Authored-gallery',allowEstimates=false,omitPlaceholders=false}=author;
    need(typeof name==='string'&&/^[A-Za-z][\w-]{0,47}$/.test(name)&&
      typeof allowEstimates==='boolean'&&typeof omitPlaceholders==='boolean','invalid export name or explicit asset flags');
    const {fixedKeepOut,wallBandM=[-.1,3],floor,walls,portals={},marks={}}=space;
    const nativeWalls=keys(walls,0,8,'space walls');
    const external=keys(fixedKeepOut,0,8,'space fixedKeepOut (explicitly {} if none)');
    need(vec(wallBandM,2,100)&&wallBandM[1]-wallBandM[0]>=.05,'wallBandM needs an increasing local Z interval');
    for(const k of external){
      const o=fixedKeepOut[k];fields(o,['pos','yawDeg','box'],k);
    }
    const originalRoom={floor,walls,portals,marks};
    const topology=room.plan(originalRoom);
    const survey=location.survey;
    need(obj(survey)&&Array.isArray(survey.rows)&&survey.rows.length<=12,'use one scoped supplied survey of at most 12 rows; do not silently truncate');
    const source=lay.plan(author.layout);
    need(own(source.anchors,author.anchor),'author datum anchor not found in its layout');
    keys(source.marks,1,12,'authored prop roles');
    const anchored=Object.entries(author.layout.keepOut??{}).filter(([,q])=>q.anchor!==undefined);
    const worldOnly=Object.keys(author.layout.keepOut??{}).filter(k=>author.layout.keepOut[k].anchor===undefined);
    const original=source.anchors[author.anchor];
    need(Array.isArray(repairs)&&repairs.length<=8,'at most eight offered repairs');
    const targets={};
    for(const k of Object.keys(source.marks)){
      let n=k;while(author.layout.props[n].on!==undefined)n=author.layout.props[n].on;
      targets[k]=n;
    }
    const repairIds=new Set(['original']);
    const alternatives=[{id:'original',moves:{}}];
    for(const a of repairs){
      fields(a,['id','moves'],'repair');
      need(tag(a.id)&&!repairIds.has(a.id.toLowerCase()),'repair IDs must be distinct and cannot be original');repairIds.add(a.id.toLowerCase());
      const names=keys(a.moves,1,4,a.id+' roots');
      for(const root of names)need(targets[root]===root&&vec(a.moves[root],2,5)&&a.moves[root].some(x=>x!==0),
        a.id+' needs nonzero local XY moves on top-level authored prop roots only');
      alternatives.push(a);
    }
    const travelEnvelope=travel.envelope;
    fields(travelEnvelope,['widthM','lengthM','heightM','padM'],'travel envelope');
    need([travelEnvelope.widthM,travelEnvelope.lengthM,travelEnvelope.heightM].every(x=>finite(x,.02,20))&&
      (travelEnvelope.padM===undefined||finite(travelEnvelope.padM,0,3)),'invalid travel footprint or height');
    return {b,briefSha256,location,author,source,original,targets,originalRoom,topology,wallBandM,nativeWalls,
      clearanceM:source.clearanceM,survey,worldOnly,fixedKeepOut,anchored,alternatives,travel,name,allowEstimates,omitPlaceholders};
  }
  function bind(c){
    if(!c.source.ok)return {stop:result('blocked',{reason:'authoredSourceGeometry',briefSha256:c.briefSha256,conflicts:c.source.conflicts})};
    const place=locate.plan(c.location.reference,c.location.brief,c.survey);
    if(place.state!=='matched'){
      const state=place.state==='inconclusive'?'inconclusive':'blocked';
      return {stop:result(state,{reason:'location-'+place.state,location:place,briefSha256:c.briefSha256})};
    }
    const frame={anchor:c.author.anchor,pos:place.match.at,yawDeg:place.match.yawDeg};
    const masks={...c.fixedKeepOut}, maskSources={}, authoredSpace={...c.originalRoom,anchor:{pos:frame.pos,yawDeg:frame.yawDeg}};
    for(const [k,q] of c.anchored)need(!caseHas(masks,k),'destination fixed reserve collides with authored relative name '+k);
    const used={...masks,...Object.fromEntries(c.anchored)};
    function put(prefix,q,kind,label){
      let i=1,k=prefix+i;
      while(caseHas(used,k))k=prefix+(++i);
      used[k]=q;masks[k]=q;maskSources[k]={kind,label};return k;
    }
    for(const k of Object.keys(c.fixedKeepOut))maskSources[k]={kind:'fixed',label:k};
    for(const k of c.nativeWalls){
      const wall=c.originalRoom.walls[k];
      put('siteWall',{pos:frame.pos,yawDeg:frame.yawDeg,box:{min:[...wall.min,c.wallBandM[0]],max:[...wall.max,c.wallBandM[1]]}},'wall',k);
    }
    for(const row of c.survey.rows){
      const scaled={min:row.box.min.map(x=>x*row.scale),max:row.box.max.map(x=>x*row.scale)};
      if(!vec(scaled.min,3,500)||!vec(scaled.max,3,500)||scaled.max.some((v,i)=>v-scaled.min[i]<.001))
        return {stop:result('blocked',{reason:'surveyProxyNotRepresentable',row:row.id,briefSha256:c.briefSha256})};
      put('surveySolid',{pos:row.pos,yawDeg:row.yawDeg,box:scaled},'survey',row.id);
    }
    if(Object.keys(used).length>24)return {stop:result('blocked',{reason:'reserveCapacity',count:Object.keys(used).length,limit:24,briefSha256:c.briefSha256})};
    return {frame,place,masks,maskSources,authoredSpace};
  }
  function adjusted(c,repair){
    const source=c.author.layout;
    const props=Object.fromEntries(Object.entries(source.props).map(([k,q])=>{
      const v=repair.moves[c.targets[k]];
      if(!v)return [k,q];
      const delta=spin(v,c.original.yawDeg-c.source.anchors[q.anchor].yawDeg);
      const offset=sum(q.offset,delta);
      return [k,{...q,offset}];
    }));
    return {...source,props};
  }
  function candidate(c,x,repair,savedRoute){
    const q=lay.rebase(adjusted(c,repair),{anchor:x.frame.anchor,at:x.frame.pos,yawDeg:x.frame.yawDeg,worldKeepOut:x.masks});
    if(!q.plan.ok)return {failure:{stage:'layout',reason:'destinationGeometry',conflicts:q.plan.conflicts,conflictCount:q.plan.conflictCount}};
    const layout=q.spec,stage=x.frame, floor=c.originalRoom.floor;
    const boxes=Object.entries(q.plan.marks).map(([k,m])=>[k,rectFor(m.pos,m.headingDeg,m.box,stage)]);
    const floorViolation=boxes.find(([,p])=>[0,1].some(i=>p.min[i]<floor.min[i]-E||p.max[i]>floor.max[i]+E));
    if(floorViolation)return {failure:{stage:'layout',reason:'outsideAuthoredFloor',role:floorViolation[0],local:floorViolation[1]}};
    const routeWalls={...c.originalRoom.walls}, routescope=[];
    const ceiling=c.travel.envelope.heightM+(c.travel.envelope.padM??.05);
    function include(label,kind,r){
      if(r.max[2]<=E||r.min[2]>=ceiling-E||!geometryOverlap(xy(r),floor))return;
      let i=1,k='journeyBox'+i;
      while(caseHas(routeWalls,k))k='journeyBox'+(++i);
      // roomMap insists every modeled solid box has at least 6 mm of
      // planar extent. Widen thin projections rather than dropping them.
      const bounds=xy(r);
      for(let j=0;j<2;j++){
        // Geometry outside the declared floor cannot be reached by its
        // inset envelope. Clip it, then widen any subthreshold extent.
        bounds.min[j]=Math.max(bounds.min[j],floor.min[j]);
        bounds.max[j]=Math.min(bounds.max[j],floor.max[j]);
        if(bounds.max[j]-bounds.min[j]<.006){
          const half=(.00601-(bounds.max[j]-bounds.min[j]))/2;
          const low=Math.max(-500,bounds.min[j]-half);
          const high=Math.min(500,Math.max(bounds.max[j]+half,low+.00601));
          bounds.min[j]=Math.min(low,high-.00601);bounds.max[j]=high;
        }
      }
      routeWalls[k]=bounds;routescope.push({name:k,kind,label});
    }
    for(const [k,b] of boxes)include(k,'authored',b);
    for(const [k,m] of Object.entries(layout.keepOut??{})){
      const source=x.maskSources[k];
      if(source?.kind==='wall')continue; // Portal wall geometry is already present exactly once.
      const anchor=m.anchor===undefined?null:q.plan.anchors[m.anchor];
      const p=anchor?sum(anchor.pos,spin(m.offset,anchor.yawDeg)):m.pos;
      include(source?.label??k,source?.kind??'authored-reserve',rectFor(p,(anchor?.yawDeg??0)+(m.yawDeg??0),m.box,stage));
    }
    if(Object.keys(routeWalls).length>18)return {failure:{stage:'route',reason:'routeBoxCapacity',state:'inconclusive',count:Object.keys(routeWalls).length,limit:18}};
    // The RoomMap proof is conservative: oriented scenery is enclosed in
    // the common stage axes, and any solid overlapping the vertical travel
    // band is treated as full through it. The route is not real clearance.
    const routeScene={...x.authoredSpace,walls:routeWalls};
    const drafted=savedRoute===undefined?room.route(routeScene,c.travel):null;
    const chosen=savedRoute??drafted?.draft;
    if(!chosen)return {failure:{stage:'route',reason:drafted.reason,state:drafted.state,
      diagnostics:drafted.diagnostics,unusableOpenings:drafted.unusableOpenings}};
    const verified=room.check(routeScene,c.travel,chosen);
    if(verified.state!=='checked')return {failure:{stage:'routeReplay',reason:verified.reason,state:verified.state,details:verified}};
    const p=proxy.plan(layout,{anchor:stage.anchor,name:c.name});
    if(p.state!=='planned')return {failure:{stage:'proxyExport',reason:p.reason}};
    const raw=lay.export(layout,{anchor:stage.anchor,name:c.name,allowEstimates:c.allowEstimates,omitPlaceholders:c.omitPlaceholders});
    const prefab={state:raw.state,spec:raw.spec,reasons:raw.reasons,omitted:raw.omitted};
    const steps={location:'matched',layout:'checked',route:'checked',proxy:'encoded-authored',prefab:prefab.state};
    const payload={format,briefSha256:c.briefSha256,frame:x.frame,repair,layout,
      route:{draft:chosen,worldPath:verified.worldPath,portals:verified.portals},exports:{prefab,proxyScene:proxy.spec(p)},evidence,
      scope:{sample:c.survey.sample,matchedRows:[...Object.values(x.place.match.fit),...Object.values(x.place.match.witness)].map(r=>r.row),
        surveyRows:c.survey.rows.map(row=>row.id),authoredRoles:Object.keys(layout.props),roomCount:c.topology.rooms.length,
        replacedWorldKeepOut:c.worldOnly,routeObstacles:routescope},steps};
    return {portable:{...payload,sha256:fingerprint(payload)},encoded:p};
  }

  function plan(input){
    const c=context(input),x=bind(c);
    if(x.stop)return x.stop;
    const attempts=[];
    let uncertain=false;
    for(const repair of c.alternatives){
      const r=candidate(c,x,repair);
      if(r.failure){
        uncertain ||= r.failure.state==='inconclusive';
        attempts.push({repair:repair.id,...r.failure});continue;
      }
      const p=r.portable;
      const out=result('planned',{briefSha256:p.briefSha256,sha256:p.sha256,repair:p.repair.id,steps:p.steps,
        location:{anchor:p.frame.anchor,roomCount:p.scope.roomCount,witness:p.scope.matchedRows.length},
        route:{portals:p.route.portals.map(q=>q.door),points:p.route.draft.path.length},
        firstCorrectionProved:!uncertain,attempts});
      held.set(out,r);
      return out;
    }
    return result(uncertain?'inconclusive':'blocked',{reason:uncertain?'correctionUnproven':'noOfferedCorrection',briefSha256:c.briefSha256,attempts});
  }
  function check(input,portable){
    const c=context(input), h=copy(portable,need);
    fields(h,['format','briefSha256','sha256','frame','repair','layout','route','exports','scope','steps','evidence'],'handoff');
    need(h.format===format&&typeof h.sha256==='string'&&/^[a-f0-9]{64}$/.test(h.sha256),'unsupported handoff format or checksum');
    if(h.briefSha256!==c.briefSha256)return result('blocked',{reason:'briefChanged',briefSha256:c.briefSha256});
    const {sha256, ...p}=h;
    if(fingerprint(p)!==sha256)return result('blocked',{reason:'packageChanged',briefSha256:c.briefSha256});
    fields(h.repair,['id','moves'],'handoff repair');
    fields(h.route,['draft','worldPath','portals'],'handoff route');
    const repair=c.alternatives.find(a=>a.id===h.repair.id);
    if(!repair||fingerprint(repair)!==fingerprint(h.repair))return result('blocked',{reason:'repairNotOffered'});
    const x=bind(c);
    if(x.stop)return x.stop;
    need(obj(h.route.draft),'handoff route needs an exact path draft');
    const r=candidate(c,x,repair,h.route.draft);
    if(r.failure)return result(r.failure.state==='inconclusive'?'inconclusive':'blocked',r.failure);
    if(r.portable.sha256!==sha256)return result('blocked',{reason:'payloadDoesNotReplay',briefSha256:c.briefSha256});
    return result('checked',{sha256,briefSha256:c.briefSha256,steps:r.portable.steps,repair:repair.id});
  }
  function original(p){
    const out=held.get(p);
    need(!!out,'use the original successful setJourney.plan in this invocation');
    return out;
  }
  function handoff(p){return clone(original(p).portable);}
  function binary(p){return host.binary(original(p).encoded);}
  return {globals:{setJourney:{plan,handoff,check}},binary};
}
