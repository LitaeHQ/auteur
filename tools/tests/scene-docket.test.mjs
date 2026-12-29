import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {install} from '../../mcp/lang/modules/scene_docket.mjs';
import {install as makeLayout} from '../../mcp/lang/modules/set_layout.mjs';
import {install as makeGround} from '../../mcp/lang/modules/ground_fit.mjs';

const make=(E)=>{
  const s={images:[]},globals=makeLayout({GtaError:Error}).globals;
  Object.assign(globals,makeGround({globals,GtaError:Error}).globals);
  return {s,T:install({GtaError:Error,E,s,globals}).globals.sceneDocket};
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
      assets:{base:{model:'platform_example',source:'model',box:{min:[-.13,-.13,0],max:[.13,.13,.24]}}},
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
const states=a=>a.candidates.map(c=>c.state);
const sha=b=>createHash('sha256').update(b).digest('hex');
function run(T,b,R){return R.reduce((p,r)=>p?T.advance(p,r):T.start(b,r),null);}
function wire(T,p,id){
  const bytes=[];let offset=0,data;
  do{data=T.wirePage(p,id,{offset,length:512});bytes.push(Buffer.from(data.base64,'base64'));offset=data.next;}while(offset!==null);
  const buffer=Buffer.concat(bytes);assert.equal(sha(buffer),data.sha256);return JSON.parse(buffer);
}
function sorted(o){
  return Array.isArray(o)?o.map(sorted):o!==null&&typeof o==='object'?Object.fromEntries(Object.keys(o).sort().map(k=>[k,sorted(o[k])])):o;
}

test('supplemental witnessed coverage and per-candidate dated scope promote without changing the prior snapshot',()=>{
  const {s,T}=make(),b=scene(),r=rounds(),p=T.start(b,r[0]);
  assert.deepEqual(states(p),['exploratory_only','needs_surface_evidence'],JSON.stringify(p));
  assert.ok(p.terrain.supported>0&&p.terrain.supported<p.terrain.total);
  assert.equal(T.inspect(p,'west').previewLayout.props.platform.asset,'base');
  assert.equal(T.handoff(p,'west').state,'blocked');
  assert.equal(T.wirePage(p,'west').state,'blocked');
  assert.equal(T.inspect(p,'east').previewLayout,null);
  assert.equal(T.inspect(p,'east').next.kind,'request_displaced_depth_pair');
  const q=T.advance(p,r[1]);assert.equal(q.terrain.supported,48,JSON.stringify(q));
  assert.deepEqual(states(q),['model_review_ready','exploratory_only']);
  assert.ok(q.changes.some(v=>v.id==='west'&&v.disposition==='eligibility_gained'));
  assert.equal(T.inspect(q,'east').next.proposed[0].centerId,'east');
  const v=T.advance(q,r[2]);
  assert.deepEqual(states(v),['model_review_ready','model_review_ready']);
  assert.equal(T.handoff(q,'east').state,'blocked');
  assert.equal(T.handoff(v,'east').state,'ready_for_offline_review');
  assert.equal(T.handoff(p,'west').state,'blocked');
  assert.equal(s.images.length,0);
});
test('contradictory captures revoke one site; age or a partial read can revoke a different otherwise stable site',()=>{
  const {T}=make(),b=scene(),R=rounds(),ready=run(T,b,R.slice(0,3)),west=wire(T,ready,'west');
  const disputed=T.advance(ready,R[3]),settled=T.handoff(disputed,'east');
  assert.ok(disputed.terrain.conflicts>0);
  assert.deepEqual(states(disputed),['needs_surface_evidence','model_review_ready'],JSON.stringify(disputed));
  assert.equal(T.handoff(disputed,'west').state,'blocked');
  assert.ok(disputed.changes.find(q=>q.id==='west'&&q.disposition==='eligibility_revoked'));
  assert.equal(settled.artifact.liveConfirmed,null);
  assert.ok(settled.artifact.conflicts.length);
  assert.ok(settled.artifact.triangleOwners.some(q=>q.includes('eastDepth')));
  assert.equal(T.check(b,R.slice(0,4),west).state,'blocked');
  const aged=T.advance(disputed,R[4]);
  assert.deepEqual(states(aged),['needs_surface_evidence','exploratory_only']);
  assert.equal(T.handoff(aged,'east').state,'blocked');
  const incomplete=T.advance(ready,{id:'partialEast',pages:[sample(1.1,1360,true)]});
  assert.equal(T.inspect(incomplete,'east').scope.rows[0].scope[0].status,'sampled_partial');
  assert.equal(T.handoff(incomplete,'east').state,'blocked');
});
test('missing wedges refuse a fabricated mixed-corner bridge across separately validated surfaces',()=>{
  const {T}=make(),b=scene();
  b.placement.candidates=[{id:'seam',xy:[.25,0],yawDeg:0}];
  const a=T.start(b,{id:'leftSide',depth:pair(-2.2,.37)}),p=T.advance(a,{id:'rightSide',depth:pair(.15,2.35)});
  assert.ok(p.terrain.ungroundedBridges>0,JSON.stringify(p.terrain));
  assert.ok(p.terrain.maskedVertices>0&&p.terrain.supported>0);
  assert.equal(T.inspect(p,'seam').ground.reason,'missing-terrain');
  assert.equal(T.handoff(p,'seam').state,'blocked');
});
test('exact sealed payload can replay but a modified rehashed layout, older pages and duplicate evidence cannot',()=>{
  let session={};const {T}=make({als:{getStore:()=>session}}),b=scene(),R=rounds().slice(0,3),v=run(T,b,R);
  const a=wire(T,v,'east');
  assert.equal(a.format,'auteur.scene-docket-handoff/1');
  assert.equal(T.check(b,R,a).state,'checked');
  v.changes[0].disposition='guessed';
  v.terrain.supported=999;
  assert.deepEqual(wire(T,v,'east'),a);
  const fake=structuredClone(a);fake.layout.props.platform.asset='different';
  const {sha256:unused,...rest}=fake;fake.sha256=sha(JSON.stringify(sorted(rest)));
  assert.equal(T.check(b,R,fake).reason,'artifact_does_not_match_exact_replay');
  assert.throws(()=>T.advance(v,{...R[0],id:'copiedDepth'}),/already recorded/);
  assert.throws(()=>T.advance(v,{id:'oldPage',pages:[sample(-1.1,1200)]}),/append only newer/);
  assert.throws(()=>T.advance(v,{id:'pastClock',asOfMs:1200}),/clock cannot move backwards/);
  assert.throws(()=>T.inspect({...v},'west'),/original docket/);
  session={};assert.throws(()=>T.inspect(v,'west'),/original docket/);
});
