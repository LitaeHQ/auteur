// Portable MCP replay plus the Windows read script in the real language engine.
// Only the latter substitutes synthetic addon answers; neither runs a native simulator.
import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Engine } from '../../mcp/lang/engine.mjs';
import { MODULES } from '../../mcp/lang/modules.mjs';
import { collectCode, fixture, rehearse, replayCode } from '../bench/creative-sim.mjs';

const cli = fileURLToPath(new URL('../bench/creative-sim.mjs', import.meta.url));
function command(...args) {
  const result = spawnSync(process.execPath, [cli, ...args], {encoding:'utf8', timeout:300000});
  if (result.error) throw result.error;
  return result;
}

test('creative rehearsal: opt in, require a candidate for Windows, no live target', () => {
  assert.match(command('--version').stdout, /^auteur-creative-sim\/1\s*$/);
  assert.match(command('--help').stdout, /--windows --expect FULL_SHA/);
  for (const args of [[], ['--game'], ['--windows'], ['--fixture','--windows'], ['--fixture','--sdk-from','x']])
    assert.equal(command(...args).status, 1, args.join(' '));
});

test('creative rehearsal: real MCP replays supplied evidence, never upgrades it to measured', () => {
  const r = command('--fixture');
  assert.equal(r.status, 0, r.stderr);
  const report = JSON.parse(r.stdout);
  assert.equal(report.source, 'fixture');
  assert.equal(report.visualConfirmed, null);
  assert.equal(report.reads, undefined);
  assert.deepEqual(report.requests, [0]);
  assert.deepEqual(report.replay, { peds:1, vehicles:1, route:'inferred', detourEdges:4, extraShiftM:1,
    frameSource:'provided', mark:'observed' });
});

test('creative rehearsal: refuse malformed, truncated or unmetered replies', async () => {
  const reply = (text, requests) => async () => ({content:[{type:'text',text}], _meta:{requests}});
  await assert.rejects(rehearse(reply('=> {}')), /request count/);
  await assert.rejects(rehearse(reply('=> {}',1)), /request count/);
  await assert.rejects(rehearse(reply('=> {}',0)), /replay evidence/);
  await assert.rejects(rehearse(reply('=> {\n "value": {\n }\n... (cut)',0)), /complete JSON/);
  await assert.rejects(rehearse(reply('=> {}',0),'sim-1'), /No simulator reads/);
});

function bridge(t) {
  const engine = new Engine(), ops = [];
  const hello = {protocol:4,instance:'sim-1',game_build:1,pid:7,simulator:true,player:'0x1:0xA'};
  const input = fixture();
  const entity = n => ({...n,exists:true,model:'0xE',headingDeg:0});
  const player = entity(input.survey.me);
  const inputState = { collision:true, instance:hello.instance, shifted:false };
  const mod = MODULES.find(m => m.name === 'continuity'), install = mod.install;
  t.mock.method(mod, 'install', ctx => {
    ctx.globals.game.status = async () => ({simulator:true,protocol:4,build:1,instance:inputState.instance});
    const calls = async batch => {
      assert.deepEqual(batch.map(c=>c.name), ['DOES_ENTITY_EXIST','GET_ENTITY_MODEL','GET_ENTITY_COORDS',
        'GET_ENTITY_ROTATION','PLAYER_PED_ID']);
      return [true,player.model,player.pos,[0,0,0],player.handle];
    };
    return install({...ctx,calls});
  });
  const ok = value => ({state:'verified',ok:true,value});
  engine.hello = async () => hello;
  engine.bridge.hello = hello;
  engine.bridge.connect = async () => {};
  engine.bridge.request = async (op,body,{onSend}) => {
    ops.push(op);
    onSend?.(null);
    if (op === 'world.discover') return ok({me:player, peds:[entity(input.survey.nearby[0])],
      vehicles:[entity(input.survey.nearby[1])], objects:[], query:{center:player.pos,radius:{applied:body.radius}}});
    if (op === 'world.surfaces') {
      assert.equal(body.load,false);
      return ok({collisionLoaded:inputState.collision,probe:{capped:false},
        layers:[{kind:'ground',z:1,normal:[0,0,1],headroomM:4,standable:true}]});
    }
    if (op === 'world.raycast') {
      if (body.flags === 'all') return ok({hit:false,collisionLoaded:true});
      return ok({hit:true,collisionLoaded:true,normal:[0,0,1],pos:body.from.map((n,i)=>(n+body.to[i])/2)});
    }
    if (op === 'entity.inspectMany') {
      assert.deepEqual(body.entities,[player.handle]);
      return ok({entities:[inputState.shifted ? {...player,pos:[11,20,2]} : player]});
    }
    if (op === 'entity.find') return ok({entities:[]}); // Engine's post-error diagnostic
    throw Error('Unexpected operation: ' + op);
  };
  return {engine,ops,inputState};
}

test('creative rehearsal: integrated read script, positive and negative controls and serialized replay', async t => {
  const {engine,ops} = bridge(t);
  const call = async (name,{code}) => {
    assert.equal(name,'run');
    const r = await engine.run(code);
    assert.ok(r.ok,r.error);
    return {content:[{type:'text',text:'note\n=> '+JSON.stringify(r.value,null,1)+'\nThe game log said:\n...\n(1 ms)'}],
      _meta:{requests:r.calls}};
  };
  const report = await rehearse(call,'sim-1');
  assert.equal(report.source,'simulator');
  assert.equal(report.visualConfirmed,null);
  assert.deepEqual(report.reads,{compared:3,completeSurvey:false,columns:9,rays:18,edges:2,
    mark:'verified',offsetErrorM:2,samples:3,still:'observed',walk:'not_observed'});
  assert.equal(report.replay.frameSource,'provided');
  assert.deepEqual(ops, ['world.discover',...Array(9).fill('world.surfaces'),...Array(18).fill('world.raycast'),
    ...Array(3).fill('entity.inspectMany'),'world.discover']);
});

test('creative rehearsal: reject another instance, uncertain collision and inconsistent observations', async t => {
  const {engine,ops,inputState} = bridge(t);
  const bad = async (code,why) => {
    const r = await engine.run(code);
    assert.equal(r.ok,false);
    assert.match(r.error,why);
  };
  await bad(collectCode('different'),/Wrong simulator/);
  assert.deepEqual(ops,[]);
  inputState.collision=false;
  await bad(collectCode('sim-1'),/incomplete floor/);
  assert.equal(ops.includes('world.raycast'),false);
  inputState.collision=true;
  inputState.shifted=true;
  await bad(collectCode('sim-1'),/on\/off-mark/);
  const moved = fixture();
  moved.frames[1].poses.lead.pos = [12,20,2];
  await bad(replayCode(moved), /original mark/);
});
