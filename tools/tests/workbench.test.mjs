import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { install } from '../../mcp/lang/modules/workbench.mjs';

const make=(options={})=>install({GtaError:Error,...options}).globals.workbench;
const edit={fps:20,sources:{wide:{fps:10,frames:10}},
  segments:[{id:'move',source:'wide',outputFrames:8,pins:[{at:0,frame:0},{at:8,frame:4}]}]};
const rig={anchor:{origin:[0,0,0]},parts:{
  gate:{model:'gate_model',offset:[1,0,0],box:{min:[-1,-.1,0],max:[1,.1,2]},
    joint:{kind:'hinge',axis:[0,0,1],pivot:[0,0,0]}},
},keys:[{at:0,values:{gate:0}},{at:2,values:{gate:75}}]};
const track={durationMs:1000,listener:[{atMs:0,pos:[0,0,1]}],sources:[
  {id:'bell',path:[{atMs:0,pos:[-2,2,1]}],cues:[{fromMs:100,toMs:300,bodyDb:-24,peakDb:-18}]}
]};
const sheet=()=>[
  {id:'iris',use:'rigShot.frame',from:'camera',clock:'cue',source:'wide'},
  {id:'gate',use:'rig.at',from:'motion',clock:'cue',source:'wide'},
  {id:'gain',use:'foley.gains',from:'audio',clock:'cue',source:'wide'},
  {id:'cue',use:'editTime.sample',from:'cut',input:3},
  {id:'cut',use:'editTime.plan',input:structuredClone(edit)},
  {id:'audio',use:'foley.plan',input:structuredClone(track)},
  {id:'motion',use:'rig.plan',input:structuredClone(rig)},
  {id:'camera',use:'rigShot.plan',from:'motion',input:{lead:'gate',camera:{offsets:[[0,-8,3],[3,-8,3]],lenses:[45,60]}}},
];

test('find is a bounded, typed index, not broad execution or a promise of availability',()=>{
  const w=make();
  assert.equal(w.find().matches.length,16);
  assert.deepEqual(w.find('rigShot.frame').matches[0].upstream,['rig.plan','rigShot.plan']);
  assert.deepEqual(w.find('rig.plan').matches[0].feeds,['rig.at','rigShot.plan']);
  assert.ok(w.find('plan a camera.').matches.length>0);
  assert.deepEqual(w.find('foley.noSuchCall').matches,[]);
  assert.deepEqual(w.find('frame an actor').matches.some(x=>x.use==='motionScore.at'),true);
  assert.equal(w.find('sound').executed,false);
  assert.equal(w.find('camera').visualConfirmed,null);
  assert.ok(JSON.stringify(w.find(),null,1).length<12000);
});

test('same edit cue drives rig, lens and mix; use authored source time and stop before a cut',()=>{
  const w=make(), b=w.rehearse(sheet());
  assert.equal(b.state,'modeled',JSON.stringify(b));
  const iris=w.read(b,'iris'),gate=w.read(b,'gate'),gain=w.read(b,'gain');
  assert.equal(iris.timing.mode,'bracket');
  assert.equal(gate.timing.atS,.15);
  assert.equal(iris.report.atS,.15);
  assert.equal(gain.report.atMs,150);
  const c=w.repair(b,{cue:7});
  assert.equal(c.state,'modeled');
  assert.deepEqual(new Set(c.evaluated),new Set(['cue','iris','gate','gain']));
  assert.equal(w.read(c,'iris').timing.mode,'prior-only');
  assert.equal(w.read(c,'iris').timing.atS,.3);
  assert.equal(w.read(c,'gate').report.atS,.3);
  assert.equal(w.read(c,'gain').report.atMs,300);
  assert.equal(w.read(b,'gate').report.atS,.15);
});

test('report damage and returned model changes cannot contaminate forks; replacements are not shallow patches',()=>{
  const w=make(),nodes=sheet(),b=w.rehearse(nodes);
  nodes.find(n=>n.id==='camera').input.camera.lenses=[];
  const gate=w.read(b,'gate');
  gate.report.parts.gate.pos[0]=100;
  b.nodes[0].state='blocked';
  b.reused.push('forged');
  const alternate=w.repair(b,{motion:rig});
  assert.equal(alternate.state,'modeled');
  assert.ok(!alternate.reused.includes('forged'));
  assert.notEqual(w.read(b,'gate').report.parts.gate.pos[0],100);
  assert.ok(alternate.evaluated.includes('iris'));
  const incomplete=w.repair(b,{motion:{keys:rig.keys}});
  assert.equal(incomplete.state,'partial');
  assert.equal(w.read(incomplete,'motion').report,null);
  assert.deepEqual(incomplete.repair,['motion']);
  assert.deepEqual(new Set(incomplete.frontier[0].held),new Set(['camera','iris','gate']));
  assert.equal(w.read(incomplete,'gain').state,'modeled');
  assert.equal(w.read(incomplete,'iris').report,null);
  assert.throws(()=>w.repair(structuredClone(b),{cue:0}),/original/);
  assert.throws(()=>w.read({...b},'motion'),/original/);
  assert.throws(()=>w.repair(b,{missing:0}),/unknown/);
  assert.throws(()=>w.repair(b,{gate:1}),/clock/);
});

test('converging faults need separate repairs; skipped nodes never use a stale upstream result',()=>{
  const w=make(),b=w.rehearse(sheet()), broken=w.repair(b,{motion:{},cue:8});
  assert.deepEqual(new Set(broken.repair),new Set(['motion','cue']));
  for(const key of ['motion','cue']) assert.ok(broken.frontier.find(f=>f.id===key).held.includes('iris'));
  const c=w.repair(broken,{motion:rig});
  assert.equal(w.read(c,'iris').state,'skipped');
  assert.equal(w.read(c,'gain').state,'skipped');
  assert.equal(c.state,'partial');
  assert.equal(w.repair(c,{cue:0}).state,'modeled');
  assert.equal(w.repair(b,{cue:6}).state,'modeled');
});

test('blocked placement cannot feed an apparently successful pose; unaffected branches remain inspectable',()=>{
  const w=make();
  const frames=[0,.25,.5,.75,1].map((x,i)=>({startMs:i*100,endMs:i*100+10,
    poses:{cart:{pos:[x,0,1],rotDeg:[0,0,0]}}}));
  const anchor={origin:[0,0,1]};
  const b=w.rehearse([
    {id:'score',use:'motionScore.fit',input:{roles:[{id:'cart',radiusM:.25}],frames,anchor}},
    {id:'stage',use:'motionScore.place',from:'score',input:{anchor,
      keepOut:[{id:'well',space:'stage',pos:[.5,0,0],radiusM:.2}]}},
    {id:'pose',use:'motionScore.at',from:'stage',input:200},
    {id:'sound',use:'foley.plan',input:track},
  ]);
  assert.equal(b.state,'partial');
  assert.ok(w.read(b,'stage').report.firstConflict);
  assert.deepEqual(w.read(b,'pose').waitingFor,['stage']);
  const c=w.repair(b,{stage:{anchor,keepOut:[{id:'well',space:'stage',pos:[.5,3,0],radiusM:.2}]}});
  assert.deepEqual(c.reused,['score','sound']);
  assert.deepEqual(w.read(c,'pose').report.poses.cart.pos,[.5,0,1]);
  assert.equal(w.read(c,'pose').report.worldClearance,null);
});

test('model-only camera adapters remain separate; bad times block without invalidating good readings',()=>{
  const w=make(),b=w.rehearse([
    {id:'shake',use:'handheld.plan',input:{durationS:2,
      camera:{pos:[0,0,1],target:[0,1,1],vfovDeg:45,aspect:1.75},
      shake:[[0,[0,0,0],[0,0,0]],[1,[.15,0,0],[8,2,4]],[2,[0,0,0],[0,0,0]]],
      styles:[{id:'held',translate:.3,rotate:[.3,.3,0]}],subjects:{sign:{pos:[0,5,1]}},
      windows:[{id:'read',fromS:0,toS:2,targets:{sign:{rect:[.36,.34,.64,.66]}}}]}},
    {id:'read',use:'handheld.sample',from:'shake',input:1},
    {id:'follow',use:'tracking.plan',input:{lead:'van',boxes:{van:{min:[-1,-2,0],max:[1,2,2]}},
      keys:[{at:0,poses:{van:{pos:[0,0,0],yawDeg:0}}},{at:2,poses:{van:{pos:[0,4,0],yawDeg:35}}}],
      offsets:[[0,-7,3],[4,-7,3]],lenses:[45,60]}},
    {id:'lens',use:'tracking.frame',from:'follow',input:1},
  ]);
  assert.equal(b.state,'modeled',JSON.stringify(b));
  assert.equal(w.read(b,'read').report.frames[0].atS,1);
  assert.equal(w.read(b,'lens').report.visibility,null);
  const c=w.repair(b,{lens:3});
  assert.deepEqual(c.repair,['lens']);
  assert.equal(w.read(c,'read').state,'modeled');
  assert.equal(w.read(c,'lens').report,null);
});

test('reject invalid links, arbitrary operations, executable data and unrelated receipts',()=>{
  let session={},touched=0;
  const w=make({E:{als:{getStore:()=>session}},globals:{foley:{plan(){touched++;}}}});
  const b=w.rehearse(sheet());
  session={};
  assert.throws(()=>w.read(b,'gate'),/original/);
  assert.throws(()=>w.repair(b,{cue:1}),/original/);
  for(const nodes of [[],Array(13).fill(sheet()[4]),[sheet()[0]], [sheet()[4],sheet()[4]],
    [{id:'z',use:'foley.at',from:'cut',input:0},sheet()[4]],
    [{id:'z',use:'foley.plan',input:track,callback:true}],
    [{id:'z',use:'foley.plan',input:{get x(){touched++;}}}],
    [{id:'z',use:'foley.plan',input:{fn:()=>touched++}}],
    [{id:'z',use:'foley.plan',input:new Proxy({},{ownKeys(){touched++;return [];}})}],
    [{id:'z',use:'rigShot.plan',from:'motion',input:{rig}},sheet()[6]],
    [{id:'z',use:'ext.local',input:{}}],
    [{id:'z',use:'cam.orbit',input:{}}],
    JSON.parse('[{"id":"z","use":"foley.plan","input":{"__proto__":{}}}]'),
    [{id:'z',use:'foley.plan',input:{list:[1,,3]}}]])
    assert.throws(()=>w.rehearse(nodes),/workbench/);
  const loop={};loop.x=loop;
  assert.throws(()=>w.rehearse([{id:'z',use:'foley.plan',input:loop}]),/budget/);
  assert.equal(touched,0);
});

test('public MCP help and run repair a wrong-source fork without a game connection',{timeout:300000},async()=>{
  const token='workbench-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+token:join(tmpdir(),token);
  process.env.AUTEUR_DATA=join(tmpdir(),token+'-missing');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    const help=await call('help',{goal:'workbench.rehearse'});
    assert.match(help.content[0].text,/workbench\.rehearse\(nodes\)/);
    const r=await call('run',{code:`
const edit={fps:20,sources:{wide:{fps:10,frames:10},close:{fps:24,frames:30}},
  segments:[{id:"pause",source:"wide",outputFrames:6,holdFrame:2},
            {id:"reverse",source:"close",outputFrames:6,holdFrame:4}]};
const track={durationMs:1000,listener:[{atMs:0,pos:[0,0,1]}],sources:[
  {id:"bell",path:[{atMs:0,pos:[-2,2,1]}],
    cues:[{fromMs:100,toMs:300,bodyDb:-24,peakDb:-18}]}
]};
const rows=[0,.25,.5,.75,1].map((x,i)=>({startMs:i*100,endMs:i*100+10,
  poses:{cart:{pos:[x,0,1],rotDeg:[0,0,0]}}}));
const nodes=[
  {id:"pose",use:"motionScore.at",from:"mark",clock:"cue",source:"wide"},
  {id:"pan",use:"foley.at",from:"sound",clock:"cue",source:"wide"},
  {id:"cue",use:"editTime.sample",from:"timing",input:6},
  {id:"timing",use:"editTime.plan",input:edit},
  {id:"sound",use:"foley.plan",input:track},
  {id:"mark",use:"motionScore.place",from:"fit",input:{anchor:{origin:[10,5,0]}}},
  {id:"fit",use:"motionScore.fit",input:{roles:[{id:"cart",radiusM:.25}],
    frames:rows,anchor:{origin:[0,0,1]}}},
];
const a=workbench.rehearse(nodes);
const b=workbench.repair(a,{cue:5});
const pose=workbench.read(b,"pose"),pan=workbench.read(b,"pan");
return {fail:a.repair,reasons:a.nodes.filter(x=>x.reason).map(x=>x.reason),
  reused:b.reused,rerun:b.evaluated,state:b.state,atMs:[pose.report.atMs,pan.report.atMs],
  at:pose.report.poses.cart.pos,active:pan.report.sounds.bell.active,
  visual:b.visualConfirmed,audio:b.audioVerified,executed:b.executed,
  producers:workbench.find("motionScore.at").matches[0].upstream};`});
    const text=r.content.find(x=>x.type==='text').text;
    assert.ok(!r.isError,text);
    assert.equal(r._meta.requests,0);
    assert.match(text,/0 request\(s\) to the game carrying 0 native call\(s\)/);
    assert.doesNotMatch(text,/nested too deep|\(cut:/);
    const v=JSON.parse(text.slice(text.indexOf('=> ')+3,text.lastIndexOf('\n(')));
    assert.deepEqual(v.fail,['pose','pan']);
    assert.ok(v.reasons.every(x=>x.includes('mapped close, expected wide')));
    assert.equal(v.state,'modeled');
    assert.deepEqual(v.reused,['fit','mark','timing','sound']);
    assert.deepEqual(v.rerun,['cue','pose','pan']);
    assert.deepEqual(v.atMs,[200,200]);
    assert.deepEqual(v.at,[10.5,5,0]);
    assert.equal(v.active,true);
    assert.equal(v.visual,null);
    assert.equal(v.audio,null);
    assert.equal(v.executed,false);
    assert.deepEqual(v.producers,['motionScore.fit','motionScore.place']);
  } finally { close(); }
});
