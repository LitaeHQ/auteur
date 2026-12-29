import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {install as makeDocket} from '../../mcp/lang/modules/scene_docket.mjs';
import {install as makeLook} from '../../mcp/lang/modules/first_look.mjs';
import {install as makeTake} from '../../mcp/lang/modules/first_take.mjs';
import {install as makeLayout} from '../../mcp/lang/modules/set_layout.mjs';
import {install as makeGround} from '../../mcp/lang/modules/ground_fit.mjs';

const make=(E)=>{
  const s={images:[]},globals=makeLayout({GtaError:Error}).globals;
  Object.assign(globals,makeGround({globals,GtaError:Error}).globals);
  Object.assign(globals,makeDocket({GtaError:Error,E,s,globals}).globals,makeTake({GtaError:Error,E,s,globals}).globals);
  const L=makeLook({GtaError:Error,E,s,globals}).globals.firstLook;
  return {s,D:globals.sceneDocket,L,F:globals.firstTake};
};
const w=40,h=28,f=27;
const camera=x=>({pos:[x,0,4],rotDeg:[-90,0,0],imageSize:[w,h],intrinsics:[f,f,w/2,h/2]});
const z=(x,y)=>.012*x+.019*y;
function depth(cam,minX,maxX,bias){
  const b=Buffer.alloc(w*h*2);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const u=(x+.5-w/2)/f,v=(h/2-y-.5)/f,X=cam.pos[0],Y=cam.pos[1],Z=cam.pos[2];
    const d=(Z-z(X,Y)-bias)/(1+.012*u+.019*v),wx=X+u*d,wy=Y+v*d;
    if(wx<minX||wx>maxX||wy< -1.6||wy>1.6)continue;
    b.writeUInt16LE(Math.round(d*1000),(y*w+x)*2);
  }
  return {view:cam,unitM:.001,depth16le:b.toString('base64')};
}
function pair(lo,hi,bias=0){
  return {reference:depth(camera(0),lo,hi,bias),witnesses:[depth(camera(.42),lo,hi,bias)]};
}
function sample(x,time,partial=false){
  return {schema:'auteur.survey/1',source:{op:'world.discover',runtime:'simulator',session:'6'.repeat(32),build:35,receivedAtMs:time},
    query:{center:[x,0,0],radius:1,requestedRadius:1,kinds:'objects',limit:8},
    coverage:{engineComplete:!partial,complete:!partial,counts:{objects:{found:partial?10:0,received:0,shown:0}},discarded:0,omitted:0,
      sources:['objectPool'],unavailable:[],clamped:false,engineTruncated:partial,nearbyListsCapped:false},
    me:{handle:'0xF:0xF',kind:'ped',model:'0xA',pos:[x,0,0]},nearby:[]};
}
function scene(){
  return {format:'auteur.scene-docket/1',name:'pavilion',grid:{origin:[-1.5,-1],size:[7,5],stepM:.5,floorBandM:[-.2,.3]},
    placement:{layout:{anchors:{deck:{pos:[0,0,0]}},
      assets:{base:{model:'platform_example',source:'model',box:{min:[-.13,-.13,0],max:[.13,.13,1.35]}}},
      props:{platform:{asset:'base',anchor:'deck',offset:[0,0,0]}}},anchor:'deck',
      feet:{foot:{of:'platform',min:[-.06,-.06],max:[.06,.06]}},worldKeepOut:{},
      candidates:[{id:'west',xy:[-1.1,-.3],yawDeg:0,scopeOffsets:[[.2,0,0]]},{id:'east',xy:[1.1,.3],yawDeg:0}]},
    survey:{kinds:['object'],ttlMs:500,radius:1,centers:[{id:'west',pos:[-1.1,0,0]},{id:'east',pos:[1.1,0,0]}]}};
}
const rounds=()=>[
  {id:'westDepth',depth:pair(-2.2,.72)},
  {id:'eastDepth',depth:pair(-.7,2.35),pages:[sample(-1.1,1000)]},
  {id:'eastSurvey',pages:[sample(1.1,1250)]},
  {id:'rivalWest',depth:pair(-2.2,-.55,.09),asOfMs:1400},
  {id:'clockAdvance',asOfMs:1800},
];

const sha=b=>createHash('sha256').update(b).digest('hex');
function brief(){
  return {format:'auteur.first-look/1',title:'The lantern pavilion',placements:['west','east'],
    clock:{source:'pavilion',num:6,den:1},firstFrame:10,frames:3,
    views:{front:{pos:[-.85,-4,1],target:[0,0,.7],fov:48},side:{pos:[4,-4,1.25],target:[0,0,.73],fov:48}},
    initial:'front',repairs:['side'],size:[128,80],
    worldBoxes:{screen:{pos:[-1,-1.9,.65],min:[-.35,-.10,-.6],max:[.35,.10,.9],colour:'#6d737f'},
      control:{pos:[.35,1.2,.65],min:[-.28,-.16,-.5],max:[.28,.16,.55],colour:'#31ced5'}},
    checks:[{id:'stageTarget',role:'platform',type:'target',from:10,to:13,minPixels:10,minVisiblePermille:850,safe:[.03,.03,.97,.97]},
      {id:'fixedControl',role:'control',type:'control',from:10,to:13,minPixels:12,minVisiblePermille:900,safe:[.03,.03,.97,.97]}],
    colours:{platform:'#f0c328'}};
}
function at(D,b,n,R=rounds()){
  return R.slice(0,n).reduce((p,r)=>p?D.advance(p,r):D.start(b,r),null);
}
function synopsis(L,p,k){
  const q=L.inspect(p,k);
  return {state:q.state,optical:q.firstTake?.selected?.choice??null,placement:q.placement,next:q.next?.kind??null,
    failure:q.firstFailure?.reason??null};
}
test('visible preview cannot bypass the saved scope gate, and two grounded candidates preserve authored priority',()=>{
  const {s,D,L}=make(),b=scene(),x=brief(),d=at(D,b,1),p=L.plan(d,x);
  assert.equal(p.state,'preview_only',JSON.stringify(p));
  assert.deepEqual(synopsis(L,p,'west'),{state:'picture_supported_placement_exploratory',optical:'side',placement:'exploratory_only',
    next:'nominal_saved_survey',failure:'occluded'});
  assert.equal(p.next[0].candidate,'west');assert.equal(p.next[1].candidate,'east');
  assert.equal(L.handoff(p,'west').state,'blocked');assert.equal(L.wirePage(p,'west').state,'blocked');
  const q=L.follow(p,at(D,b,2)),v=L.follow(q,at(D,b,3));
  assert.equal(q.chosen,'west');assert.equal(v.chosen,'west');
  assert.equal(synopsis(L,q,'east').state,'picture_supported_placement_exploratory');
  assert.equal(L.handoff(q,'east').state,'blocked');assert.equal(L.handoff(v,'east').state,'ready_for_offline_first_look');
  const d0=synopsis(L,p,'west');assert.equal(d0.state,'picture_supported_placement_exploratory');
  assert.equal(s.images.length,0);
});
test('new disputed terrain revokes the preferred shot; the surviving authored branch is exact and can later expire',()=>{
  const {D,L}=make(),b=scene(),x=brief(),ready=at(D,b,3),v=L.plan(ready,x);
  const a=L.handoff(v).artifact;
  assert.equal(a.candidateId,'west');assert.equal(a.firstTake.selected.choice,'side');
  assert.equal(a.firstTake.baseline.firstFailure.frame,10);
  assert.equal(a.firstTake.selectedRows.length,6);
  assert.ok(a.firstTake.selectedRows.every(r=>r.pass));
  assert.equal(L.check(ready,x,a).state,'checked');
  const rival=at(D,b,4),w=L.follow(v,rival);
  assert.equal(w.chosen,'east');
  assert.ok(w.changes.some(q=>q.id==='west'&&q.eligibilityRevoked));
  assert.equal(L.handoff(w,'west').state,'blocked');
  assert.equal(L.check(rival,x,a).state,'blocked');
  const east=L.handoff(w).artifact;
  assert.equal(east.firstTake.selected.choice,'front');
  assert.equal(L.check(rival,x,east).state,'checked');
  const aged=at(D,b,5),z=L.follow(w,aged);
  assert.equal(z.state,'preview_only');assert.equal(z.chosen,null);
  assert.equal(L.check(aged,x,east).state,'blocked');
  assert.equal(L.handoff(v).artifact.sha256,a.sha256);
});
test('scoped terrain alone never makes a failed proxy view pass; estimates and invalid lineage are refused',()=>{
  const {D,L}=make(),b=scene(),x=brief(),d=at(D,b,3),f={...x,placements:['west'],repairs:[]};
  const p=L.plan(d,f);
  assert.equal(p.chosen,null);assert.equal(p.candidates[0].state,'optical_review_blocked');
  assert.equal(p.next[0].kind,'revise_offered_proxy_views');assert.equal(p.next[0].firstFailure.reason,'occluded');
  const q=L.plan(d,x),other=D.start(b,{...rounds()[0],id:'unrelated'});
  assert.throws(()=>L.follow(q,other),/strict descendant/);
  assert.throws(()=>L.follow(q,d),/strict descendant/);
  const shallow={...x,checks:[x.checks[0],{...x.checks[1],to:11},{...x.checks[1],id:'alt',role:'screen',from:11,to:13}]};
  // Every remaining frame still has a fixed world control, but replacing the
  // world witness with a staged role cannot satisfy that explicit requirement.
  assert.throws(()=>L.plan(d,{...shallow,checks:shallow.checks.map((c,i)=>i===2?{...c,role:'platform'}:c)}),/every sample/);
  const unknown=scene();unknown.placement.layout.assets.base.source='estimate';
  const U=L.plan(at(D,unknown,3),x);
  assert.ok(U.candidates.some(c=>c.state==='authored_proxy_unverified'));
  assert.equal(L.handoff(U,'west').state,'blocked');
  const blocked=scene();blocked.placement.worldKeepOut.pillar={
    pos:[-1.1,-.3,1],box:{min:[-.25,-.25,-1],max:[.25,.25,1.3]}};
  const C=L.plan(at(D,blocked,3),x);
  assert.equal(C.candidates[0].state,'placement_authored_blocked');
  assert.equal(L.inspect(C,'west').firstTake,null);
  assert.equal(C.chosen,'east');
});
test('attaches real before and corrected PNGs, not an evidenceless metadata claim or a trusted copy',()=>{
  const {s,D,L}=make(),d=at(D,scene(),3),v=L.plan(d,brief()),r=L.inspect(v,'west',{attach:true});
  assert.equal(s.images.length,2);
  assert.equal(r.firstTake.media.initial.image,1);assert.equal(r.firstTake.media.selected.image,2);
  assert.equal(sha(Buffer.from(s.images[0].data,'base64')),r.firstTake.baseline.artifact.sha256);
  assert.equal(sha(Buffer.from(s.images[1].data,'base64')),r.firstTake.selected.artifact.sha256);
  assert.throws(()=>L.handoff(structuredClone(v)),/original First Look/);
  v.candidates[0].state='guess';
  const a=L.handoff(v).artifact;
  const bad=structuredClone(a);bad.firstTake.spec.views.side.pos[0]+=1;
  assert.equal(L.check(d,brief(),bad).state,'blocked');
  assert.equal(a.firstTake.localProxyArchive.command[1],'tools/post/archive-first-take.mjs');
});
test('public disconnected First Look chooses, suspends and replays cross-script exact portable evidence',{timeout:300000},async ()=>{
  const t='offline-first-look-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+t:join(tmpdir(),t);
  process.env.AUTEUR_DATA=join(tmpdir(),t+'-missing');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  const B=scene(),R=rounds(),X=brief();
  const body='const B='+JSON.stringify(B)+',R='+JSON.stringify(R)+',X='+JSON.stringify(X)+';'
    +'const D=[sceneDocket.start(B,R[0])];for(let i=1;i<R.length;i++)D.push(sceneDocket.advance(D[i-1],R[i]));'
    +'const W=[firstLook.plan(D[0],X)];for(let i=1;i<D.length;i++)W.push(firstLook.follow(W[i-1],D[i]));';
  async function send(code){
    const r=await call('run',{code});
    const v=r.content.find(x=>x.type==='text').text;
    assert.ok(!r.isError,v);assert.equal(r._meta.requests,0);assert.match(v,/0 request\(s\) to the game carrying 0 native call\(s\)/);
    return {parsed:JSON.parse(v.slice(v.indexOf('=> ')+3,v.lastIndexOf('\n('))),images:r.content.filter(x=>x.type==='image')};
  }
  try{
    const found=await call('help',{goal:'Make an offline first look handoff from the existing stage evidence docket and protect a fixed control.'});
    assert.match(found.content.find(x=>x.type==='text').text,/firstLook\.schema.*firstLook\.plan/);
    const q=(await send(body+'return W.map(x=>x.chosen);')).parsed;
    assert.deepEqual(q,[null,'west','west','east',null]);
    const report=await send(body+'const look=firstLook.inspect(W[2],"west",{attach:true});return {first:look.firstTake.baseline.artifact.sha256,second:look.firstTake.selected.artifact.sha256};');
    assert.equal(report.images.length,2);
    assert.deepEqual(report.images.map(i=>sha(Buffer.from(i.data,'base64'))),[report.parsed.first,report.parsed.second]);
    let offset=0,data;const parts=[];
    do{
      data=(await send(body+'return firstLook.wirePage(W[2],"west",{offset:'+offset+',length:1400});')).parsed;
      parts.push(Buffer.from(data.base64,'base64'));offset=data.next;
    }while(offset!==null);
    const bytes=Buffer.concat(parts),x=JSON.parse(bytes);
    assert.equal(sha(bytes),data.sha256);
    assert.equal(x.firstTake.selected.artifact.sha256,report.parsed.second);
    const verified=await send(body+'const P='+bytes.toString()+';return {prior:firstLook.check(D[2],X,P).state,changed:firstLook.check(D[3],X,P).state,live:P.liveConfirmed};');
    assert.deepEqual(verified.parsed,{prior:'checked',changed:'blocked',live:null});
  } finally { close(); }
});
