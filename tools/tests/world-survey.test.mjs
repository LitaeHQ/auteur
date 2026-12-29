// Real language and MCP transport; only the addon and optional catalogue data are synthetic.
import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { Engine } from '../../mcp/lang/engine.mjs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { install } from '../../mcp/lang/modules/survey.mjs';

const hello = {protocol:4, pid:3, instance:'synthetic-01', game_build:1, simulator:true, player:'0x1:0xA'};
const h = i => '0x' + i.toString(16).toUpperCase() + ':0xA';
const row = (i,kind,pos,more={}) => ({kind,handle:h(i),pos,exists:true,model:'0xF',headingDeg:0,...more});
function discovery() {
  return {ok:true,state:'verified',value:{
    me:row(1,'ped',[0,0,1],{isPlayer:true,headingDeg:90}),
    peds:[row(2,'ped',[-3,2,1],{vehicle:h(4),id:'ped:7'}), row(3,'ped',[-2,1,1],{vehicle:h(4)})],
    vehicles:[row(4,'vehicle',[-3,2,1],{driver:h(2),occupied:true,owner:'user'})],
    objects:[row(5,'object',[-3,4,4],{owner:'auteur',id:'obj:8',name:'PRIVATE',source:'PRIVATE',tags:['PRIVATE']})],
    counts:{found:{peds:2,vehicles:1,objects:1}},
    coverage:{complete:true,truncated:false,nearbyListsCapped:false,sources:['nearby','ledger','pedPool','vehiclePool','objectPool'],unavailable:[]},
    query:{center:[0,0,1],radius:{applied:40},clamped:[]},
  }};
}
function fixture() {
  const calls = [], data = discovery(), s = {h:{...hello}};
  const E = {bridge:{hello:{...s.h,mods_dir:'PRIVATE'}}};
  const files = {modelName:()=>'catalogue name'};
  const req = async (...args) => {calls.push(args);return data;};
  return {calls,s,E,data,v:data.value,files,...install({E,s,req,files,GtaError:Error}).into.world};
}

test('one addon read; derived axes, nearest neighbours and joins never invent a seat or screen evidence',async () => {
  const {survey,select,calls} = fixture();
  const a = await survey();
  assert.deepEqual(calls, [['world.discover',{radius:40,max:8,hops:0,kinds:'all',pools:true},{timeout:30000}]]);
  assert.equal(a.source.runtime,'simulator');
  assert.equal(a.coverage.complete,true);
  assert.equal(a.nearby[0].catalogueLabel,'catalogue name');
  assert.doesNotMatch(JSON.stringify(a),/PRIVATE/);
  assert.deepEqual(a.nearby.find(n => n.handle === h(2)).nearestShown,{handle:h(4),distanceM:0});
  assert.deepEqual(select(a,{role:'driver'}).matches.map(n=>n.handle),[h(2)]);
  assert.deepEqual(select(a,{role:'usingVehicle'}).matches.map(n=>n.handle),[h(3),h(2)]);
  assert.deepEqual(select(a,{role:'driven',kind:'vehicle',side:'ahead',owner:'user'}).matches[0].localM,[2,3,0]);
  assert.deepEqual(select(a,{from:h(4),kind:'object',side:'ahead',owner:'auteur',withinM:4}).matches[0].localM,[0,2,3]);
  assert.deepEqual(select(a,{from:h(4),kind:'object',withinM:3}).matches,[]);
  assert.equal(calls.length,1);
});

test('one representative per kind survives crowding; off-page drivers and partial coverage stay explicit',async () => {
  const {survey,select,v} = fixture();
  const a = await survey({limit:3});
  assert.equal(a.coverage.engineComplete,true);
  assert.equal(a.coverage.complete,false);
  assert.equal(a.coverage.omitted,1);
  assert.equal(a.coverage.counts.peds.shown,1);
  assert.deepEqual(a.nearby.map(n=>n.kind),['ped','vehicle','object']);
  assert.ok(a.links.some(t=>t.status==='offPage' && t.driverReport));
  assert.deepEqual(select(a,{role:'driven'}).matches,[]);
  Object.assign(v.coverage,{complete:false,truncated:true,unavailable:['pedPool','PRIVATE']});
  v.counts.found.peds = 90;
  const b = await survey();
  assert.deepEqual(b.coverage.unavailable,['pedPool']);
  assert.equal(b.coverage.engineTruncated,true);
  assert.equal(b.coverage.counts.peds.found,90);
  assert.equal(b.coverage.complete,false);
});

test('remote centres rank by the requested area but do not change the player frame; no heading means no side',async () => {
  const {survey,select,v,calls} = fixture();
  const center = [-3,4,4];
  v.query.center = center;
  v.query.radius.applied = 20;
  v.query.clamped = ['radius'];
  const a = await survey({center,radius:20.01});
  assert.deepEqual(calls[0][1].center,center);
  assert.equal(a.query.requestedRadius,20.01);
  assert.equal(a.query.radius,20);
  assert.equal(a.coverage.complete,false);
  assert.equal(a.nearby[0].distanceM,0);
  assert.deepEqual(a.nearby[0].localM,[4,3,3]);
  delete v.me.headingDeg;
  const b = await survey();
  assert.throws(()=>select(b,{side:'left'}),/no heading/);
  assert.equal(select(b).matches[0].localM,null);
});

test('invalid and duplicate samples cannot become candidates; contradictory reports cannot prove a driver',async () => {
  const {survey,select,v,files} = fixture();
  v.peds[0].vehicle = h(9);
  v.objects.push({...v.objects[0]}, row(8,'object',[0,NaN,0]));
  files.modelName = () => { throw Error('missing data'); };
  const a = await survey();
  assert.equal(a.coverage.discarded,3);
  assert.equal(a.coverage.complete,false);
  assert.equal(a.nearby.length,3);
  assert.ok(a.links.some(t=>t.status==='conflict'));
  assert.equal(select(a,{role:'driver'}).matches.length,0);
  assert.ok(!a.me.catalogueLabel);
  v.peds.push(v.me);
  await assert.rejects(survey(),/ambiguous player/);
});

test('only compare matching identity and scope, and do not conflate movement with sampling turnover',async () => {
  const {survey,changes,v,s,E} = fixture();
  v.me.headingDeg=359;
  const a = await survey();
  v.me.headingDeg=4;
  v.peds[0].pos[2] += 1;
  v.peds[0].vehicle = undefined;
  v.peds[1].model = '0xA';
  v.vehicles[0].driver = undefined;
  v.vehicles[0].occupied = false;
  v.objects = [row(6,'object',[0,2,4])];
  const b = await survey();
  const d = changes(JSON.parse(JSON.stringify(a)),b);
  assert.equal(d.compared,3);
  assert.deepEqual(d.changed,[
    {handle:h(1), turnedDeg:5},
    {handle:h(2), movedM:1, worldDeltaM:[0,0,1], vehicleReports:[h(4),null]},
    {handle:h(4), driverReports:[h(2),null]},
  ]);
  assert.deepEqual(d.ambiguous,[h(3)]);
  assert.deepEqual(d.newlySeen,[h(6)]);
  assert.deepEqual(d.notResampled,[h(5)]);
  s.h.instance = E.bridge.hello.instance = 'synthetic-02';
  const c = await survey();
  assert.throws(()=>changes(a,c),/same known game session/);
  s.h = E.bridge.hello = {...s.h,instance:null};
  const unbound = await survey();
  assert.throws(()=>changes(unbound,unbound),/same known game session/);
  E.bridge.hello = {...s.h,instance:'synthetic-03'};
  await assert.rejects(survey(),/session changed/);
});

test('bad options never widen a query and broken responses are not empty reports',async () => {
  const {survey,select,changes,calls,v,data} = fixture();
  for (const bad of [null, {radius:0},{limit:13},{limit:1.5},{kinds:'ped'},{center:[1,2]}, {centre:[0,0,0]}])
    await assert.rejects(survey(bad),/world.survey/);
  assert.equal(calls.length,0);
  const a = await survey({kinds:'objects'});
  assert.deepEqual(a.nearby.map(n=>n.kind),['object']);
  assert.throws(()=>select(a,{side:'near'}),/side/);
  assert.throws(()=>select(a,{from:h(9)}),/handle/);
  assert.throws(()=>select({...a,nearby:[a.me]}),/unique/);
  assert.throws(()=>changes(a,a,{minMoveM:NaN}),/minMoveM/);
  delete v.objects;
  await assert.rejects(survey(),/objects list/);
  data.ok = false;
  await assert.rejects(survey(),/no usable/);
});

test('real language Engine: survey, search and compare through a synthetic addon with no extra reads',async () => {
  const calls = [];
  const engine = new Engine();
  engine.bridge.hello = hello;
  engine.hello = async () => hello;
  engine.bridge.connect = async () => {};
  engine.bridge.request = async (op,params,{onSend}) => {
    calls.push(op);
    assert.equal(op,'world.discover');
    assert.equal(params.max,8);
    onSend(null);
    return discovery();
  };
  const r = await engine.run('const a=await world.survey(), b=await world.survey(); return [a.source.runtime, world.select(a,{role:"driver"}).matches[0].handle, world.changes(a,b).compared];');
  assert.equal(r.ok,true,r.error?.message);
  assert.deepEqual([...r.value],['simulator',h(2),5]);
  assert.equal(r.calls,2);
  assert.deepEqual(calls,['world.discover','world.discover']);
});

test('stdio MCP: discover, search and diff saved synthetic surveys through run, without a game', {timeout:300000}, async () => {
  const name = 'survey-' + randomUUID();
  process.env.AUTEUR_PIPE = process.platform==='win32' ? '\\\\.\\pipe\\'+name : join(tmpdir(),name);
  process.env.AUTEUR_DATA = join(tmpdir(),name+'-absent');
  process.env.AUTEUR_BENCH = '1';
  const {call,close} = await import('../mcp-call.mjs');
  try {
    const {survey} = fixture();
    const a = await survey();
    const r = await call('run',{code:[
      'const a='+JSON.stringify(a)+';',
      'return [a.source.runtime, world.select(a,{role:"driver"}).matches[0].handle, world.changes(a,a).compared];'
    ].join('\n')});
    const text = r.content.find(c=>c.type==='text').text;
    assert.equal(!!r.isError,false,text);
    assert.equal(r._meta.requests,0);
    assert.deepEqual(JSON.parse(text.slice(text.indexOf('=> ')+3,text.lastIndexOf('\n('))),['simulator',h(2),5]);
    const help = await call('help',{goal:'world.survey'});
    assert.match(help.content[0].text,/world\.select/);
  } finally { close(); }
});
