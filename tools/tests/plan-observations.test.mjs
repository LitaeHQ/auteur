// Real MCP client, absent private pipe. Supplied surveys and poses are synthetic, never game evidence.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { API } from '../../mcp/lang/api.mjs';
import { planScene } from '../../mcp/lang/modules/plan.mjs';

const plan = (calls, options = {}, api = API) => planScene(calls, options, api);
const replay = ['world.select', 'world.changes', 'continuity.analyse'];

test('offline replay needs no new readings; live receipt references stay scoped to the latest suitable steps', () => {
  const pure = plan(replay, { readOnly:true, requireUndo:true });
  assert.equal(pure.state, 'draft');
  assert.deepEqual(pure.preflight, []);
  assert.ok(pure.steps.every(s => s.effect === 'offline' && !s.inputSteps));
  const take = plan(['world.survey', 'world.select', 'continuity.watch', 'continuity.frames',
    'continuity.watch', 'continuity.at', 'world.survey', 'world.changes'], { readOnly:true });
  assert.equal(take.state, 'draft');
  assert.deepEqual(take.steps.map(s => s.inputSteps ?? null), [null,[1],null,[3],null,[5],null,[1,7]]);
  assert.deepEqual(take.steps[5].before, []); // reuse, do not start a second watch to locate a timestamp
  assert.deepEqual(plan(['continuity.frames']).steps[0].before, ['continuity.watch']);
  assert.ok(!plan(['world.survey', 'world.changes']).steps[1].inputSteps); // missing one survey
  assert.equal(plan(['continuity.at'], {}, API.filter(x => x.name !== 'continuity.watch')).state, 'blocked');
});

test('motion checks cover only earlier fit tokens, not snaps, replays or later placements', () => {
  const calls = ['place.fit', 'place.snap', 'place.align', 'place.around', 'continuity.watch', 'place.fit', 'continuity.analyse'];
  const p = plan(calls, { requireUndo:true });
  assert.deepEqual(p.recheck.map(r => [r.for, r.use]), [1,3,4].map(i => [i,'place.recheck']));
  assert.deepEqual(p.finally.map(r => r.for), [6,4,3,2,1]);
  for (const missing of ['place.recheck','continuity.analyse','continuity.watch']) {
    const blocked = plan(calls, {}, API.filter(x => x.name !== missing));
    assert.equal(blocked.state, 'blocked');
    assert.deepEqual(blocked.steps, []);
    assert.deepEqual(blocked.recheck, []);
  }
});

test('stdio: replay a convoy, a crossing and a partial boat take; offline observations never certify a live result', {timeout:300000}, async () => {
  const name = 'auteur-takes-' + randomUUID();
  process.env.AUTEUR_PIPE = process.platform === 'win32' ? '\\\\.\\pipe\\' + name : join(tmpdir(), name);
  process.env.AUTEUR_DATA = join(tmpdir(), name + '-absent');
  process.env.AUTEUR_BENCH = '1';
  const { call, close } = await import('../mcp-call.mjs');
  try {
    const r = await call('run', { code:`
      const calls = ['world.survey','world.select','continuity.watch','continuity.analyse','world.survey','world.changes'];
      const p = await game.plan(calls, {readOnly:true});
      const blind = await game.plan('Survey the pier then fold gravity into the water');
      const h = i => '0x'+i+':0xA';
      const n = (i,kind,x,extra={}) => ({handle:h(i),kind,pos:[x,0,0],model:'0xF',headingDeg:0,...extra});
      const saved = (ms,nearby) => ({schema:'auteur.survey/1',me:n(1,'ped',-5),nearby,
        source:{session:'a'.repeat(32),runtime:'simulator',build:1,receivedAtMs:ms}});
      const pose = x => ({pos:[x,0,0],rotDeg:[0,0,0]});
      const row = (ms,x,y) => ({startMs:ms,endMs:ms,poses:{lead:pose(x),partner:pose(y)}});
      const rules = {always:[{role:'partner',metric:'driftM',relativeTo:'lead',max:0.1}],
        sequence:[{role:'lead',metric:'travelM',min:2}]};
      function check(a,b,opts,rows) {
        const subject = world.select(a,opts).matches[0];
        const d = world.changes(a,b);
        const t = continuity.analyse(rows,rules);
        return [subject.handle, d.changed.find(e => e.handle === subject.handle)?.movedM ?? null,
          d.ambiguous.includes(subject.handle), t.state, t.source, t.semanticVerdict];
      }
      const convoy = x => saved(x*100,[n(2,'vehicle',x,{driver:h(4)}),n(3,'vehicle',x+2,{driver:h(5)}),
        n(4,'ped',x,{vehicle:h(2)}),n(5,'ped',x+2,{vehicle:h(3)})]);
      const pier = ms => saved(ms,[n(2,'ped',0),n(3,'ped',2)]);
      const boat = (ms,model) => saved(ms,[n(2,'vehicle',0),n(3,'object',2,{model})]);
      const c = check(convoy(0), convoy(4), {role:'driven'}, [row(0,0,2),row(400,4,6)]);
      const pair = {from:h(2),side:'right'};
      const d = check(pier(0), pier(400), {...pair,kind:'ped'}, [row(0,0,2),row(200,2,0),row(400,0,2)]);
      const b = check(boat(0,'0xF'), boat(900,'0xB'), {...pair,kind:'object'}, [row(0,0,2),row(900,2,4)]);
      let disconnected = false;
      try { await world.survey() } catch (e) { disconnected = e.message.includes('no connected game') }
      const t = await continuity.watch({lead:entity(pair.from),partner:entity(d[0])});
      return {plan:[p.state,p.executed,p.steps[3].inputSteps,p.steps[5].inputSteps],unsupported:blind.state,
        c,d,b,offline:[disconnected,t.source,continuity.frames(t).length,continuity.at(t,10).state,continuity.analyse(t,rules).state]};
    ` });
    const text = r.content.find(x => x.type === 'text').text;
    assert.ok(!r.isError, text);
    assert.equal(r._meta.requests, 0);
    assert.match(text, /0 request\(s\) to the game carrying 0 native call\(s\)/);
    assert.deepEqual(JSON.parse(text.slice(text.indexOf('=> ')+3,text.lastIndexOf('\n('))), {
      plan:['draft',false,[3],[1,5]], unsupported:'blocked',
      c:['0x2:0xA',4,false,'observed','provided',null],
      d:['0x3:0xA',null,false,'contradicted','provided',null],
      b:['0x3:0xA',null,true,'inconclusive','provided',null],
      offline:[true,'unavailable',0,'outside','inconclusive'],
    });
  } finally { close(); }
});
