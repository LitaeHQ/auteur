// Synthetic surveys, private extension registry and absent addon pipe. No live evidence.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import os from 'node:os';

const dir = fs.mkdtempSync(path.join(os.tmpdir(),'auteur-recast-'));
process.env.AUTEUR_DATA = dir;
process.env.AUTEUR_BENCH = '1';
process.env.AUTEUR_PIPE = process.platform === 'win32' ? '\\\\.\\pipe\\auteur-recast-' + randomUUID() : path.join(dir,'absent.sock');
after(() => fs.rmSync(dir,{recursive:true,force:true}));
const { install, checks } = await import('../../mcp/lang/modules/recipe_cards.mjs');
const survey = await import('../../mcp/lang/modules/survey.mjs');
const { Engine } = await import('../../mcp/lang/engine.mjs');

const name = 'routeView';
const recipe = {
  name, args:['sign','driver','car','zoom','angle','cover'], summary:'Compose a picture of the driver, car and sign.',
  code:'throw Error("PRIVATE: never invoke this recipe")', tags:['scene'], prerequisites:['Inspect the subjects first'], cleanup:'Release the borrowed view.',
};
const spec = {
  driver:{kind:'ped',driverOf:'car'}, car:{kind:'vehicle'}, zoom:{kind:'number',min:0.5,max:3},
  sign:{kind:'object',owner:'auteur',from:'car',withinM:3,side:'ahead'},
  angle:{kind:'choice',choices:['high','low']}, cover:{kind:'boolean'},
};
const values = {zoom:2,angle:'high',cover:false};
const h = i => '0x'+i.toString(16).toUpperCase()+':0xA';
const row = (i,kind,pos=[0,0,0],extras={}) => ({kind,handle:h(i),pos,model:'0xF',headingDeg:0,...extras});
function sample(offset = 0) {
  const x = offset;
  return {schema:'auteur.survey/1',source:{op:'world.discover',runtime:'simulator',session:'a'.repeat(32),receivedAtMs:100+offset,build:100},
    coverage:{complete:false},me:row(1,'ped',[x,0,0],{isPlayer:true}),
    nearby:[
      row(offset+2,'vehicle',[x,0,0],{driver:h(offset+3)}),row(offset+3,'ped',[x,0,0],{vehicle:h(offset+2)}),
      row(offset+4,'vehicle',[x,5,0],{driver:h(offset+5)}),row(offset+5,'ped',[x,5,0],{vehicle:h(offset+4)}),
      row(offset+6,'object',[x,7,0],{owner:'auteur',id:'obj:6'}),
      row(offset+7,'object',[x,2,0],{owner:'ambient'}),
    ]};
}
function fixture(x = recipe) {
  const world = survey.install({GtaError:Error}).into.world;
  const ext = {source: key => { assert.equal(key,name); return x; }};
  return install({globals:{world,ext},GtaError:Error}).into.game;
}
function blocked(r, why) {
  assert.equal(r.state,'blocked');
  assert.equal(r.draft,null);
  assert.match(r.blockers.join(' '),why);
  assert.equal(r.executed,false);
  assert.equal(r.verified,false);
}

test('recast a portable definition under translation, rotation, new handles and another build',() => {
  const g = fixture({...recipe,compatibility:'different-build'});
  const first = g.recipeCard(name,spec);
  assert.doesNotMatch(JSON.stringify(first),/PRIVATE|prerequisites|cleanup|0x|build|session/);
  const card = JSON.parse(JSON.stringify(first));
  card.parameters.driver = {driverOf:'car',kind:'ped'};
  assert.deepEqual(g.castRecipe(card,sample(),{values}).draft.args,[h(6),h(5),h(4),2,'high',false]);
  const next = sample(10);
  next.nearby[2].headingDeg = 90;
  next.nearby[4].pos = [8,5,0];
  next.source.build = 202;
  const r = g.castRecipe(card,next,{values:{...values,zoom:0.5}});
  assert.equal(r.assignments,1);
  assert.equal(r.state,'draft');
  assert.deepEqual(r.draft.args,[h(16),h(15),h(14),0.5,'high',false]);
  assert.equal(r.sample.reportedComplete,false);
  assert.equal(r.sample.source,'supplied');
  assert.equal(r.sample.build,202);
  assert.equal(r.localCheck,'different-build');
  assert.equal(r.verified,false);
  assert.equal(r.executed,false);
});

test('refuse asymmetric or contradictory drivers, missing headings, unknown identity and unsupported joins',() => {
  const g = fixture(), card = g.recipeCard(name,spec);
  for (const edit of [
    rows => delete rows[2].driver,
    rows => { rows[2].driver = h(3); },
    rows => { rows[0].driver = h(5); },
    rows => { rows[3].isPlayer = true; },
    rows => { rows[4].model = null; },
    rows => delete rows[2].headingDeg,
    rows => { rows[4].pos = [0,8.0001,0]; },
    rows => { rows[4].pos = [0,7,3]; },
  ]) {
    const s = sample();
    edit(s.nearby);
    s.links = [{status:'driver',ped:h(5),vehicle:h(4)}];
    blocked(g.castRecipe(card,s,{values}),/candidate|joint/);
  }
  const s = sample();
  s.nearby.push(row(8,'object',[0,0,0],{id:'obj:06'}));
  assert.throws(() => g.castRecipe(card,s,{values}),/ambiguous/);
  s.nearby[6] = {...row(8,'object'),handle:'0x02:0xA'};
  assert.throws(() => g.castRecipe(card,s,{values}),/ambiguous/);
  s.nearby.pop();
  s.source.session = null;
  assert.throws(() => g.castRecipe(card,s,{values}),/known session/);
});

test('only show joint solutions, require explicit disambiguation and invalidate pins on a later receipt',() => {
  const g = fixture(), card = g.recipeCard(name,spec);
  const s = sample();
  s.nearby[5].owner = 'auteur';
  s.nearby.push(row(8,'object',[0,-2,0],{owner:'auteur'}));
  const result = g.castRecipe(card,s,{values});
  blocked(result,/Ambiguous/);
  assert.equal(result.assignments,2);
  assert.deepEqual(result.viable.sign,[h(6),h(7)]);
  assert.ok(!(h(8) in result.candidates));
  const pins = {sign:result.candidates[h(7)].pin};
  assert.deepEqual(g.castRecipe(card,s,{values,pins}).draft.args,[h(7),h(3),h(2),2,'high',false]);
  blocked(g.castRecipe(card,s,{values,pins:{...pins,driver:result.candidates[h(5)].pin}}),/joint/);
  blocked(g.castRecipe(card,s,{values,pins:{sign:h(7)}}),/invalid/);
  s.source.receivedAtMs++;
  blocked(g.castRecipe(card,s,{values,pins}),/stale/);
  s.source.receivedAtMs--;
  s.nearby[5].model = '0xB';
  blocked(g.castRecipe(card,s,{values,pins}),/stale/);
});

test('distinct roles, cyclic constraints and full 12P4 search stay bounded',() => {
  const g = fixture({...recipe,args:['west','east','lead','tail']});
  const ped = {kind:'ped'};
  const spec = {west:ped,east:ped,lead:ped,tail:ped};
  const card = g.recipeCard(name,spec);
  const s = sample();
  s.nearby = Array.from({length:12},(_,i) => row(2+i,'ped',[i,0,0]));
  const r = g.castRecipe(card,s);
  blocked(r,/Ambiguous/);
  assert.equal(r.assignments,11880);
  assert.ok(JSON.stringify(r,null,1).length < 14000);
  const pins = {west:r.candidates[h(2)].pin,east:r.candidates[h(2)].pin};
  blocked(g.castRecipe(card,s,{pins}),/joint/);
  const cyclic = g.recipeCard(name,{...spec,west:{...ped,from:'east',side:'left'},east:{...ped,from:'west',side:'right'}});
  assert.equal(g.castRecipe(cyclic,s).assignments,5940);
  s.nearby.length = 3;
  blocked(g.castRecipe(cyclic,s),/joint/);
});

test('typed scalars and exact bounded schemas cannot invent arguments or silently widen matching',() => {
  const g = fixture(), card = g.recipeCard(name,spec);
  for (const v of [{},{zoom:NaN},{zoom:3.1},{zoom:'1'},{cover:0},{angle:'side'}])
    blocked(g.castRecipe(card,sample(),{values:Object.keys(v).length ? {...values,...v} : {}}),/value/);
  for (const opts of [{execute:true},{pins:{zoom:'bogus'}},{values:{...values,driver:h(2)}},{values:null}])
    assert.throws(() => g.castRecipe(card,sample(),opts),/game\.castRecipe/);
  for (const bad of [{extra:{}},{car:{kind:'object'}},{driver:{kind:'ped',from:'driver',withinM:1}},
    {driver:{kind:'ped',from:'car'}},{angle:{kind:'choice',choices:new Array(2)}},{car:{kind:'vehicle',owner:'any'}},
    {zoom:{kind:'number',min:1,max:0}},{sign:{kind:'object',handle:h(7)}},{sign:{kind:'object',withinM:Infinity}}])
    assert.throws(() => g.recipeCard(name,{...spec,...bad}),/game\.recipeCard/);
  assert.throws(() => fixture({...recipe,args:['x','x']}).recipeCard(name,{x:{kind:'ped'}}),/distinct/);
  assert.throws(() => g.castRecipe({...card,parameters:{...spec,sign:{kind:'object'}}},sample(),{values}),/changed/);
  for (const edit of [{code:'return true'},{cleanup:'None'},{args:[...recipe.args].reverse()},{check:'return true'}])
    assert.throws(() => fixture({...recipe,...edit}).castRecipe(card,sample(),{values}),/changed/);
});

test('module verifier uses temporary metadata and leaves no probe recipe behind',async () => {
  const e = new Engine();
  e.hello = async () => ({simulator:true,game_build:42,mods_dir:dir});
  e.bridge.connect = async () => { throw Error('unexpected game access'); };
  const r = await e.run(checks[0].code);
  assert.equal(r.ok,true,r.error);
  assert.equal(r.calls,0);
  assert.equal(r.value,true);
  assert.ok(['game.recipeCard','game.castRecipe'].every(key => r.invoked.includes(key)));
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir,'extensions.json'))).items,{});
});

test('real stdio MCP reuses JSON across runs, never runs a recipe, refuses changed local source', {timeout:300000}, async () => {
  const {call,close} = await import('../mcp-call.mjs');
  async function run(code) {
    const r = await call('run',{code});
    const text = r.content.find(t => t.type === 'text').text;
    assert.ok(!r.isError,text);
    assert.equal(r._meta.requests,0);
    assert.match(text,/0 request\(s\) to the game carrying 0 native call\(s\)/);
    assert.doesNotMatch(text,/PRIVATE|cut: return less/);
    return JSON.parse(text.slice(text.indexOf('=> ')+3,text.lastIndexOf('\n(')));
  }
  try {
    for (const goal of ['game.recipeCard','game.castRecipe']) {
      const help = await call('help',{goal});
      assert.match(help.content[0].text,/game\.castRecipe/);
    }
    const card = await run('await ext.define('+JSON.stringify(recipe)+');return game.recipeCard("routeView",'+JSON.stringify(spec)+')');
    const before = fs.readFileSync(path.join(dir,'extensions.json'),'utf8');
    const cast = 'game.castRecipe('+[card,sample(),{values}].map(v=>JSON.stringify(v)).join(',')+')';
    const result = await run('return '+cast);
    assert.equal(result.localCheck,'untested');
    assert.equal(result.state,'draft');
    assert.deepEqual(result.draft.args,[h(6),h(5),h(4),2,'high',false]);
    assert.equal(result.sample.source,'supplied');
    assert.equal(result.sample.reportedComplete,false);
    assert.equal(result.executed,false);
    assert.equal(result.verified,false);
    const wrong = sample();
    wrong.source.op = 'world.scan';
    const missing = sample();
    delete missing.source.op;
    const errors = await run(`
      return ${JSON.stringify([wrong,missing])}.map(s=>{
        try { return game.castRecipe(${JSON.stringify(card)},s,${JSON.stringify({values})}).draft; }
        catch(e) { return e.message; }
      })`);
    for (const reason of errors) assert.match(reason,/source\.op "world\.discover"/);
    assert.equal(fs.readFileSync(path.join(dir,'extensions.json'),'utf8'),before);
    const changed = await run('await ext.define('+JSON.stringify({...recipe,code:'return 1'})+'); try { '+cast+' } catch(e) {return {why:e.message}}');
    assert.match(changed.why,/changed/);
  } finally { close(); }
});
