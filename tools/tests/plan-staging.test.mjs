// Real stdio on an absent pipe. The only scene data supplied here are synthetic.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const name = 'auteur-plan-stage-' + randomUUID();
process.env.AUTEUR_PIPE = process.platform === 'win32' ? '\\\\.\\pipe\\' + name : join(tmpdir(), name);
process.env.AUTEUR_DATA = join(tmpdir(), name + '-absent');
process.env.AUTEUR_BENCH = '1';
const { API } = await import('../../mcp/lang/api.mjs');
const { planScene } = await import('../../mcp/lang/modules/plan.mjs');
const plan = (calls, options = {}, api = API) => planScene(calls, options, api);
const uses = rows => rows.map(s => s.use);
const refs = p => p.steps.map(s => s.inputSteps ?? null);
const review = { readOnly:true, requireUndo:true };
const site = ['scout.scan','scout.plan','blocking.copy','blocking.fit','blocking.check',
  'observations.open','observations.page','observations.read'];

function blocked(p, reason) {
  assert.equal(p.state, 'blocked');
  assert.equal(p.executed, false);
  assert.match(p.blockers.join(' '), reason);
  for (const key of ['preflight','steps','recheck','finally']) assert.deepEqual(p[key], []);
}

test('link typed reports, not actor handles, guessed pivots or expired cast members', () => {
  const p = plan(site, review);
  assert.deepEqual(uses(p.steps), site);
  assert.deepEqual(refs(p), [null,[1],null,[3],[4],[5],[6],[7]]);
  assert.deepEqual(uses(p.steps.filter(s => s.effect === 'read')), ['scout.scan','blocking.copy','blocking.check']);
  assert.match(p.steps[1].proof, /no rays/);
  assert.match(p.steps[3].need, /step 2.*floor Z/);
  assert.deepEqual(p.finally, []);

  const marks = plan(['world.survey','world.select','blocking.copy','blocking.plan','blocking.fit',
    'blocking.take','blocking.check','blocking.copy']);
  assert.deepEqual(refs(marks), [null,[1],null,[3],null,[5],null,null]);
  assert.match(marks.steps[2].need, /step 2.*handle/);
  assert.deepEqual(refs(plan(['blocking.copy','blocking.take'])), [null,null]); // don't spawn over the originals
  const pages = plan(['observations.page','observations.open','observations.page','observations.page',
    'observations.open','observations.read','continuity.analyse'], review);
  assert.deepEqual(pages.preflight, []);
  assert.deepEqual(refs(pages), [null,null,[2],[3],null,[5],null]); // historical JSON is not a watch receipt
  assert.match(pages.limits.join(' '), /same-script checks and cleanup/);
});

test('temporary takes close inside each step; only remaining owned tokens may be retried', () => {
  const calls = ['blocking.fit','capture.start','blocking.take','blocking.take'];
  const p = plan(calls);
  assert.deepEqual(uses(p.steps), calls);
  assert.deepEqual(p.finally.map(r => [r.for,r.use]), [[2,'capture.stop'],[4,'intent.undo'],[3,'intent.undo']]);
  assert.match(p.steps[2].close, /cleanup.ok.*uncertain/);
  assert.match(p.finally[1].restore, /remaining undo token.*same worker and session/);
  assert.equal(p.steps[3].inputSteps, undefined);
  blocked(plan('blocking.take', {readOnly:true}), /not read-only/);
  blocked(plan('blocking.take', {requireUndo:true}), /receipts/);
  assert.ok(JSON.stringify(plan(Array(8).fill('blocking.take')), null, 1).length < 14000);
  for (const n of ['scout.scan','world.surfaces','Entity','blocking.plan','blocking.take','blocking.check',
    'intent.journal','shot','observations.read']) {
    const sparse = [...API.filter(x => x.name !== n), {name:n,dynamic:true}];
    blocked(plan(['scout.scan','blocking.copy','blocking.take','observations.read'], {}, sparse), /missing/);
  }
});

test('stdio: unfamiliar briefs, guarded take and paged offline restaging of a quartet', {timeout:300000}, async () => {
  const { call, close } = await import('../mcp-call.mjs');
  async function run(code) {
    const r = await call('run', {code});
    const text = r.content.find(x => x.type === 'text').text;
    assert.ok(!r.isError, text);
    assert.equal(r._meta.requests, 0);
    assert.match(text, /0 request\(s\) to the game carrying 0 native call\(s\)/);
    assert.doesNotMatch(text, /\(cut:|nested too deep/);
    return JSON.parse(text.slice(text.indexOf('=> ')+3, text.lastIndexOf('\n(')));
  }
  try {
    const briefs = [
      ['Scout a level patch under the bandstand then copy the buskers’ layout then plan to restage the row around obstacles',
        ['scout.scan','blocking.copy','blocking.fit']],
      ['Plan a floor route using a supplied grid then plan a choir in staggered rows', ['scout.plan','blocking.plan']],
      ['Copy the layout of a chess club then check the blocking then page the full report',
        ['blocking.copy','blocking.check','observations.open']],
    ];
    const guarded = ['scout.scan','blocking.fit','blocking.take'];
    const recipe = ['scout.plan','blocking.plan','blocking.fit','observations.open','observations.page','observations.read'];
    const results = await run(`
      const read = {readOnly:true, requireUndo:true};
      const drafts = [];
      for (const brief of ${JSON.stringify(briefs.map(([text]) => text))}) {
        const p = await game.plan(brief,read);
        drafts.push([p.state,p.executed,p.steps.map(s=>s.use),p.steps.map(s=>s.inputSteps ?? null)]);
      }
      const guarded = ${JSON.stringify(guarded)};
      const p = await game.plan(${JSON.stringify(recipe)}, read);
      return {drafts,recipe:p.steps.map(s=>s.use),preflight:p.preflight,
        gaze:await game.plan('Scout a level spot by the jetty then plan staggered marks for three mimes then give them perfect eye contact',read),
        site:await game.plan(${JSON.stringify(site)}, read),
        take:await game.plan(guarded),forbidden:await game.plan(guarded, read)};
    `);
    assert.deepEqual(results.drafts, briefs.map(([,calls]) => ['draft',false,calls,refs(plan(calls, review))]));
    blocked(results.gaze, /gaze/i);
    assert.deepEqual(results.site, plan(site, review));
    assert.deepEqual(results.take, plan(guarded));
    blocked(results.forbidden, /not read-only/);

    // Rehearse a separate offline recipe. This exercises the actual transfer,
    // not just the checklist. The supplied grid has no live clearance evidence.
    assert.deepEqual(results.preflight, []);
    assert.deepEqual(results.recipe, recipe);
    const first = await run(`
      const floor = scout.plan(Array.from({length:7}, () => Array(7).fill(4)), {origin:[14,30]});
      const [x,y,z] = floor.patches[0].at;
      const spec = {origin:[x,y,z+1], marks:{
        cello:{offset:[-1,0,0],face:'viola'}, viola:{offset:[1,0,0],face:'cello'},
        first:{offset:[-1,-1,0]}, second:{offset:[1,-1,0]}
      }, keepOut:[{pos:[x-1,y,z],radiusM:0.5}]};
      const original = blocking.plan(spec);
      const fit = blocking.fit(spec,{shifts:[[0,0,0],[0,2,0]]});
      return await observations.open({floor,original,fit,notes:'score '.repeat(3500)});
    `);
    assert.ok(first.next);
    const next = await run(`return observations.page(${JSON.stringify(first.next)})`);
    assert.equal(next.page, 2);
    assert.equal(next.snapshot, first.snapshot);
    assert.equal(next.worldComplete, null);
    const result = await run(`
      const {floor,original,fit,notes} = observations.read(${JSON.stringify(first.snapshot)});
      return [floor.source,original.ok,fit.ok,fit.spec.origin,fit.plan.visualConfirmed,notes.length];
    `);
    assert.deepEqual(result, ['supplied',false,true,[17,35,5],null,21000]);
  } finally { close(); }
});
