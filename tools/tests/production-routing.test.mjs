import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {API} from '../../mcp/lang/api.mjs';
import {orient} from '../../mcp/lang/assist.mjs';
import {planFor} from '../../mcp/knowledge/intents.mjs';
import {commandEntry,sceneRoutes} from '../../mcp/lang/scene-routes.mjs';
import {planScene} from '../../mcp/lang/modules/plan.mjs';

const route=(goal,api=API)=>sceneRoutes(goal,planFor(goal),api);
const heldOut=[
  ['Dewarp a fisheye into a normal perspective crop at the right edge of its sensor.', 'fishLens.extract'],
  ['Choose different starting cues so the two scenery flats can slide past one another.', 'cueWeave.plan'],
  ['Recover diffuse albedo from registered exposures under calibrated lamps and a held-out plate.', 'photometricPlate.solve'],
  ['Find contact sectors and thumb clearance on a round bar for these virtual digits.', 'fingerWrap.plan'],
  ['Use SMPTE frame labels to stack three QuickTime camera angles and show the gaps.', 'timecodeIngest.plan'],
  ['On this authored camera rail, keep two proxy boxes inside a safe region during four beats.', 'framingFollow.plan'],
  ['Find the pelvis track through both planted-foot sequences and one toe swing.', 'rootShift.plan'],
  ['Show a refractive-index proxy with opaque boxes either side of the window.', 'refractionStage.preview'],
  ['Fit a small diffuse light rig to a linear angular environment radiance map.', 'diffuseRig.fit'],
  ['Align the microphone WAV to its scratch reference track and estimate drift.', 'waveSync.fit'],
  ['Check how far the forearm twists to keep the palm oriented to a held prop.', 'graspFrame.plan'],
];

test('specific supplied production domains precede generic camera/cast/record suggestions without fuzzy substitutions',()=>{
  for (const [goal,want] of heldOut) {
    const r=route(goal),plan=planScene(goal,{readOnly:true,requireUndo:true},API);
    assert.equal(r.offlineOnly,true,goal);
    assert.deepEqual(r.gaps,[],goal);
    assert.deepEqual(r.paths.map(x=>[x.use,x.scope]),[[want,'offline']],goal);
    assert.equal(commandEntry(API,want).name,want);
    assert.deepEqual(plan.blockers,[],goal+' '+JSON.stringify(plan.blockers));
    assert.deepEqual(plan.preflight,[],goal);
    assert.equal(plan.state,'draft',goal);
    assert.equal(plan.executed,false,goal);
    assert.equal(plan.steps[0].use,want,goal);
    assert.equal(plan.steps[0].effect,'offline',goal);
  }
});

test('missing exact capability never substitutes a live fallback or guessed alias',()=>{
  const [goal,expected]=heldOut[0],limited=API.filter(x=>x.name!==expected);
  const a=route(goal,limited);
  assert.equal(a.offlineOnly,true);assert.deepEqual(a.paths,[]);
  assert.match(a.gaps.join(' '),/exact offline command unavailable. No live substitute/);
  const plan=planScene(goal,{readOnly:true},limited);
  assert.equal(plan.state,'blocked');assert.deepEqual(plan.steps,[]);assert.deepEqual(plan.preflight,[]);
});

test('mixed clauses keep an explicit live route separate, and ordinary live requests retain their routing',()=>{
  const live='Tint my car windows pink';
  const base=route(live),mix=route(heldOut[4][0]+'; then '+live);
  assert.equal(mix.offlineOnly,false);
  assert.equal(mix.paths[0].scope,'offline');assert.equal(mix.paths[0].use,'timecodeIngest.plan');
  assert.deepEqual(mix.paths.slice(1),base.paths);
  assert.deepEqual(base.paths.map(p=>p.use),['Vehicle.windowTint']);
  assert.ok(!mix.paths.some(p=>p.use==='capture.start'||p.use==='cam.inspect'));
  const strict=planScene(heldOut[4][0]+'; then '+live,{readOnly:true},API);
  assert.equal(strict.state,'blocked');assert.match(strict.blockers.join(' '),/not read-only/);

  assert.equal(route('Film two dancers from three angles and then restore everything').offlineOnly,undefined);
  assert.equal(route('Find flat ground for the camera').offlineOnly,undefined);
  assert.equal(route('Pan the camera and record a clip without using a fisheye extraction').offlineOnly,undefined);
  assert.equal(route('Align the MOV angle tracks without using embedded timecode').offlineOnly,undefined);
  assert.equal(route('Make the fingers grip a round handle in Story Mode').offlineOnly,undefined);
  assert.equal(route('Frame what is nearby and check the front-facing photos').offlineOnly,undefined);
  assert.deepEqual(route('fishLens.extract').paths,[]);
  assert.deepEqual(route('GET_ENTITY_ROTATION').paths,[]);
});

test('pure production help neither attaches to the game nor opens the general knowledge index',async()=>{
  const fail=()=>{throw Error('offline help must not touch the runtime or external knowledge');};
  const guard={hello:fail,know:fail,evidence:fail,natives:{load:fail}};
  for (const [goal,want] of heldOut) {
    const t=await orient(guard,goal);
    assert.ok(t.length<2450);
    assert.match(t,/^Offline production leads \(supplied input only; no game requests or execution\):/);
    assert.ok(t.includes(want),goal);
    assert.doesNotMatch(t,/Now:|capture\.start|span.*verified live/);
  }
});

test('real disconnected fresh-team help, game.routes and game.plan preserve exact offline bindings on different briefs',{timeout:300000},async()=>{
  const id='auteur-offline-production-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  const publicHeldOut=[
    ['Extract a perspective crop from this calibrated equisolid fisheye image.', 'fishLens.extract'],
    ['Schedule when two scenic pieces start sliding to prevent overlap on stage.', 'cueWeave.plan'],
    ['Estimate per-pixel normals from known directional lights and registered plates.', 'photometricPlate.solve'],
    ['Can the thumb oppose two fingers around a cylindrical grip?', 'fingerWrap.plan'],
    ['Align a pair of angle tracks using the MOVs’ embedded time code.', 'timecodeIngest.plan'],
  ];
  try {
    for (const [goal,want] of publicHeldOut) {
      const r=await call('help',{goal}),t=r.content.find(x=>x.type==='text').text;
      assert.equal(Boolean(r.isError),false,t);
      assert.ok(t.includes(want),goal+'\n'+t);
      assert.doesNotMatch(t,/Now:|capture\.observe|capture\.start|spawn\.peds|blocking\.plan|continuity\.watch/);
    }
    const query=JSON.stringify(publicHeldOut.map(x=>x[0]));
    const out=await call('run',{code:'const results=[];for(const g of '+query+') {const d=await game.routes(g,{mode:"commands",limit:1});const p=await game.plan(g,{readOnly:true});'+
      'results.push([d.commands[0].name,d.paths[0].scope,p.steps[0].use,p.preflight,p.executed]);}return results;'});
    const t=out.content.find(x=>x.type==='text').text;
    assert.equal(Boolean(out.isError),false,t);assert.equal(out._meta.requests,0,t);
    assert.match(t,/0 request\(s\) to the game carrying 0 native call\(s\)/);
    assert.deepEqual(JSON.parse(t.slice(t.indexOf('=> ')+3,t.lastIndexOf('\n('))),publicHeldOut.map(([_,want])=>[want,'offline',want,[],false]));
  }finally{close();}
});
