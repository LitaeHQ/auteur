import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {install as makeDocket} from '../../mcp/lang/modules/scene_docket.mjs';
import {install as makeLook} from '../../mcp/lang/modules/first_look.mjs';
import {install as makeTake} from '../../mcp/lang/modules/first_take.mjs';
import {install as makeRelay} from '../../mcp/lang/modules/review_relay.mjs';
import {install as makeEdit} from '../../mcp/lang/modules/edit_time.mjs';
import {install as makeTurnover} from '../../mcp/lang/modules/turnover.mjs';
import {install as makePress} from '../../mcp/lang/modules/review_press.mjs';
import {install as makeLayout} from '../../mcp/lang/modules/set_layout.mjs';
import {install as makeGround} from '../../mcp/lang/modules/ground_fit.mjs';

const make=(E)=>{
  const s={images:[]},globals=makeLayout({GtaError:Error}).globals;
  Object.assign(globals,makeGround({globals,GtaError:Error}).globals);
  Object.assign(globals,makeDocket({GtaError:Error,E,s,globals}).globals,makeTake({GtaError:Error,E,s,globals}).globals);
  Object.assign(globals,makeLook({GtaError:Error,E,s,globals}).globals,makeEdit({GtaError:Error}).globals,
    makeTurnover({GtaError:Error}).globals,makePress({GtaError:Error}).globals);
  return {s,D:globals.sceneDocket,L:globals.firstLook,F:globals.firstTake,R:makeRelay({GtaError:Error,E,s,globals}).globals.reviewRelay,
    Press:globals.reviewPress,Turnover:globals.turnover};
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

function cut(){
  return {format:'auteur.review-relay/1',title:'Pavilion review edit',globalStartFrame:40,rate:{num:24,den:1},
    sources:{west:{group:'hall',candidate:'west',firstFrame:10,frames:3},east:{group:'hall',candidate:'east',firstFrame:10,frames:3}},
    clips:[{id:'opening',source:'west',from:10,to:12},{id:'interior',source:'east',from:10,to:12},{id:'exit',source:'east',from:12,to:13}]};
}
function schedule(){
  return [...rounds().slice(0,3),
    {id:'renewEast',pages:[sample(1.1,1300)]},
    {id:'partialWest',pages:[sample(-1.1,1350,true)]},
    {id:'restoreWest',pages:[sample(-1.1,1480)]}];
}
function build(D,L,B=scene(),steps=schedule()){
  const X=brief();X.clock.num=24;
  const ds=[],ls=[];
  for(const a of steps){
    ds.push(ds.length?D.advance(ds.at(-1),a):D.start(B,a));
    ls.push(ls.length?L.follow(ls.at(-1),ds.at(-1)):L.plan(ds.at(-1),X));
  }
  return {ds,ls,B,X};
}
const kinds=x=>x.map(c=>[c.id,c.kind]);
function readWire(T,r,opts={}){
  const bytes=[];let offset=0,z;
  do{z=T.wirePage(r,{...opts,offset,length:896});bytes.push(Buffer.from(z.base64,'base64'));offset=z.next;}while(offset!==null);
  const buffer=Buffer.concat(bytes);assert.equal(sha(buffer),z.sha256);return JSON.parse(buffer);
}
test('real native EditTime/Turnover and Review Press planning bind exact scoped proxy addresses but no media',()=>{
  const {D,L,R,Press,Turnover}=make(),x=cut(),{ls}=build(D,L),r=R.start(x,{hall:ls[2]});
  assert.equal(r.state,'ready_for_proxy_review_edit');
  assert.equal(r.clock.frames,5);
  assert.deepEqual([0,1,2,3,4].map(f=>R.frame(r,f).sourceId),['west','west','east','east','east']);
  assert.deepEqual([0,1,2,3,4].map(f=>R.frame(r,f).sourceFrame),[10,11,10,11,12]);
  assert.deepEqual([0,1,2,3,4].map(f=>R.frame(r,f).globalFrame),[40,41,42,43,44]);
  assert.equal(R.frame(r,2).cutBefore,'cut_1');
  const p=R.handoff(r).artifact;
  assert.equal(p.sourceProofs.west.lookSha256,L.handoff(ls[2],'west').artifact.sha256);
  assert.equal(p.sourceProofs.east.lookSha256,L.handoff(ls[2],'east').artifact.sha256);
  const V=Turnover.inspect(p.turnoverSpec);
  assert.equal(V.state,'draft');assert.equal(V.outputFrames,5);assert.equal(V.mediaVerified,null);
  const fin=R.finishPlan(r,{revision:'hall-a',transfer:'srgb'});
  assert.equal(fin.state,'draft_requires_actual_picture_and_sound');
  assert.equal(fin.requiredSeparateMedia,true);assert.equal(fin.proxyIsNotSourceMedia,true);
  const press=Press.plan(fin.reviewPressInput),pcm=Press.frames(press,0,5).rows;
  assert.deepEqual(pcm.map(z=>z.pcm[1]-z.pcm[0]),[2000,2000,2000,2000,2000]);
  assert.deepEqual(pcm.map(z=>[z.source,z.sourceFrame]),[['west',0],['west',1],['east',0],['east',1],['east',2]]);
});
test('new scope alone does not force any new proxy bytes, and later west withdrawal never moves or invalidates east',()=>{
  const {D,L,R}=make(),x=cut(),{ls}=build(D,L),r=R.start(x,{hall:ls[2]});
  const old=R.handoff(r).artifact,renew=R.refresh(r,{hall:ls[3]});
  assert.deepEqual(kinds(renew.changes.clips),[['opening','retained'],['interior','scope_revalidated_proxy_bytes_unchanged'],['exit','scope_revalidated_proxy_bytes_unchanged']]);
  assert.ok(renew.changes.clips.every(c=>c.oldProxySeal===c.proxySeal));
  assert.deepEqual(kinds(renew.changes.cuts),[['cut_1','refresh_scope_keep_cut_recipe'],['cut_2','refresh_scope_keep_cut_recipe']]);
  const partial=R.refresh(renew,{hall:ls[4]});
  assert.deepEqual(kinds(partial.changes.clips),[['opening','review_revoked'],['interior','retained'],['exit','retained']]);
  assert.deepEqual(kinds(partial.changes.cuts),[['cut_1','adjacent_review_revoked'],['cut_2','retained']]);
  assert.equal(R.frame(partial,0).state,'mapped_unbound_address');
  assert.equal(R.frame(partial,0).sourceId,'west');
  assert.equal(R.frame(partial,2).state,'mapped_scoped_proxy_witness');
  assert.equal(R.frame(partial,2).globalFrame,42);
  assert.equal(R.handoff(partial).state,'blocked');
  assert.deepEqual(partial.islands,[{id:'island_1',from:2,to:5,globalStart:42,globalEnd:45,clips:['interior','exit']}]);
  const island=R.handoff(partial,{island:'island_1'}).artifact;
  assert.equal(island.completeness,'ready_island_only');
  assert.deepEqual(island.editWindow,[2,5]);assert.deepEqual(island.unboundOutside,['opening']);
  assert.equal(island.turnoverSpec.globalStartFrame,42);assert.equal(island.turnoverSpec.edit.segments.length,2);
  assert.equal(R.check(x,{hall:ls[4]},old).state,'blocked');
  assert.equal(R.check(x,{hall:ls[4]},island).state,'checked');
  const restored=R.refresh(partial,{hall:ls[5]});
  assert.deepEqual(kinds(restored.changes.clips),[['opening','scope_restored_proxy_bytes_unchanged'],['interior','retained'],['exit','retained']]);
  assert.deepEqual(kinds(restored.changes.cuts),[['cut_1','refresh_scope_keep_cut_recipe'],['cut_2','retained']]);
  assert.equal(R.handoff(restored).state,'ready_for_proxy_review_edit');
  assert.equal(R.handoff(r).artifact.sha256,old.sha256);
});
test('proof from an old, copied or unrelated source cannot override exact rate/window and named group provenance',()=>{
  const {D,L,R}=make(),x=cut(),{ls,ds,X}=build(D,L),a=R.start(x,{hall:ls[2]});
  assert.throws(()=>R.refresh(a,{hall:ls[1]}),/strict descendant/);
  assert.throws(()=>R.refresh(a,{hall:structuredClone(ls[3])}),/original First Look/);
  const unknown=scene();unknown.name='another';const unlinked=L.plan(at(D,unknown,3),X);
  assert.throws(()=>R.refresh(a,{hall:unlinked}),/strict descendant/);
  const wrong=cut();wrong.sources.west.firstFrame=9;wrong.clips[0].from=9;wrong.clips[0].to=11;
  assert.equal(R.start(wrong,{hall:ls[2]}).clips[0].reason,'reviewed_native_scope_does_not_match_declared_source');
  const double=cut();double.sources.east.group='alias';
  assert.throws(()=>R.start(double,{hall:ls[2],alias:ls[2]}),/one First Look group per authored Docket identity/);
  assert.throws(()=>R.handoff(structuredClone(a)),/original Review Relay/);
  const p=readWire(R,a);
  assert.equal(R.check(x,{hall:ls[2]},p).state,'checked');
  p.turnoverSpec.globalStartFrame=500;
  assert.equal(R.check(x,{hall:ls[2]},p).state,'blocked');
  assert.equal(R.finishPlan(R.refresh(a,{hall:ls[4]}),{revision:'closed',transfer:'srgb'}).state,'blocked');
});
test('a compatible new grounded proxy changes only the relevant optical recipe and immediate boundary across Dockets',()=>{
  const {D,L,R}=make(),x=cut(),{ls,ds,X}=build(D,L);
  const other=scene();other.name='annex';
  const annex=L.plan(at(D,other,3),X);
  x.sources.east.group='annex';
  const r=R.start(x,{hall:ls[2],annex});
  const changed=D.advance(ds[2],{id:'compatibleWest',depth:pair(-2.2,-.55,.008),asOfMs:1400});
  const newLook=L.follow(ls[2],changed),after=R.refresh(r,{hall:newLook});
  assert.deepEqual(kinds(after.changes.clips),[['opening','new_proxy_revision_requires_review'],['interior','retained'],['exit','retained']]);
  assert.deepEqual(kinds(after.changes.cuts),[['cut_1','review_updated_neighbors'],['cut_2','retained']]);
  const d=after.changes.clips[0];assert.notEqual(d.oldProxySeal,d.proxySeal);
  assert.equal(after.state,'ready_for_proxy_review_edit');
});
test('a one-frame ready island remains an exact editable placeholder, not a Review Press render request',()=>{
  const {D,L,R}=make(),x=cut(),{ls}=build(D,L);
  x.clips=[{id:'early',source:'east',from:11,to:13},{id:'revoked',source:'west',from:10,to:12},{id:'alone',source:'east',from:10,to:11}];
  const full=R.start(x,{hall:ls[2]}),partial=R.refresh(full,{hall:ls[4]});
  assert.deepEqual(partial.islands.map(v=>[v.id,v.globalStart,v.globalEnd]),[['island_1',40,42],['island_2',44,45]]);
  const left=R.finishPlan(partial,{island:'island_1',revision:'left',transfer:'srgb'});
  assert.equal(left.state,'draft_requires_actual_picture_and_sound');
  const right=R.finishPlan(partial,{island:'island_2',revision:'right',transfer:'srgb'});
  assert.equal(right.state,'blocked');assert.equal(right.reason,'review_press_requires_at_least_two_frames');
  assert.equal(right.editableHandoffAvailable,true);assert.equal(right.reviewPress,undefined);assert.equal(right.mediaVerified,null);
  assert.deepEqual(right.reviewWindow,{rate:'24/1',frames:1,globalStartFrame:44,globalEndFrame:45});
  const a=R.handoff(partial,{island:'island_2'}).artifact;
  assert.equal(a.turnoverSpec.globalStartFrame,44);
  assert.deepEqual(a.editWindow,[4,5]);assert.deepEqual(a.unboundOutside,['revoked']);
  assert.equal(R.check(x,{hall:ls[4]},a).state,'checked');
});
test('public disconnected relay preserves exact native address and produces a verified scoped pointer packet',{timeout:300000},async ()=>{
  const t='offline-review-relay-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+t:join(tmpdir(),t);
  process.env.AUTEUR_DATA=join(tmpdir(),t+'-missing');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  const B=scene(),A=schedule(),X=brief(),C=cut();X.clock.num=24;
  const code='const B='+JSON.stringify(B)+',A='+JSON.stringify(A)+',X='+JSON.stringify(X)+',C='+JSON.stringify(C)+';'
    +'const D=[sceneDocket.start(B,A[0])];for(let i=1;i<A.length;i++)D.push(sceneDocket.advance(D[i-1],A[i]));'
    +'const L=[firstLook.plan(D[0],X)];for(let i=1;i<D.length;i++)L.push(firstLook.follow(L[i-1],D[i]));'
    +'const old=reviewRelay.start(C,{hall:L[2]});const next=reviewRelay.refresh(old,{hall:L[3]});'
    +'const partial=reviewRelay.refresh(next,{hall:L[4]});const restored=reviewRelay.refresh(partial,{hall:L[5]});';
  async function send(c){
    const r=await call('run',{code:c}),t=r.content.find(p=>p.type==='text').text;
    assert.ok(!r.isError,t);assert.equal(r._meta.requests,0);assert.match(t,/0 request\(s\) to the game carrying 0 native call\(s\)/);
    assert.equal(r.content.filter(x=>x.type==='image').length,0);
    return JSON.parse(t.slice(t.indexOf('=> ')+3,t.lastIndexOf('\n(')));
  }
  try{
    const h=await call('help',{goal:'Refresh my First Look editorial timeline after stale scope. Keep unrelated clips and cut addresses.'});
    assert.match(h.content.find(x=>x.type==='text').text,/reviewRelay\.schema.*reviewRelay\.start/);
    const r=await send(code+'const f=reviewRelay.frame(partial,2),p=reviewRelay.finishPlan(partial,{island:"island_1",revision:"island-a",transfer:"srgb"});'
       +'return {states:[old.state,partial.state,restored.state],address:f.globalFrame,sourceId:f.sourceId,sourceFrame:f.sourceFrame,press:p.state,media:p.reviewPress.mediaVerified};');
    assert.deepEqual(r,{states:['ready_for_proxy_review_edit','partial_proxy_review_edit','ready_for_proxy_review_edit'],
      address:42,sourceId:'east',sourceFrame:10,press:'draft_requires_actual_picture_and_sound',media:null});
    let o=0,v;const parts=[];
    do{v=await send(code+'return reviewRelay.wirePage(partial,{island:"island_1",offset:'+o+',length:1400});');
      parts.push(Buffer.from(v.base64,'base64'));o=v.next;
    }while(o!==null);
    const bytes=Buffer.concat(parts),p=JSON.parse(bytes);assert.equal(sha(bytes),v.sha256);
    assert.deepEqual(p.editWindow,[2,5]);assert.equal(p.turnoverSpec.globalStartFrame,42);assert.equal(p.mediaVerified,null);
    assert.equal((await send(code+'return reviewRelay.check(C,{hall:L[4]},'+bytes.toString()+');')).state,'checked');
  } finally { close(); }
});
