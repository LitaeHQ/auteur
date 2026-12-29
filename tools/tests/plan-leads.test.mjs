// Real worker on a unique absent pipe. Neither discovery nor contract lookup
// needs a game, an installed helper, data files or user extensions.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const name = 'auteur-plan-leads-' + randomUUID();
process.env.AUTEUR_PIPE = process.platform === 'win32' ? '\\\\.\\pipe\\' + name : join(tmpdir(), name);
process.env.AUTEUR_DATA = join(tmpdir(), name + '-absent');
process.env.AUTEUR_BENCH = '1';
const { API } = await import('../../mcp/lang/api.mjs');
const { planScene } = await import('../../mcp/lang/modules/plan.mjs');
const plan = (brief, api = API) => planScene(brief, {}, api);
const ringers = 'Arrange seven bell ringers 🎐 in a crescent with an open aisle; cut from a master shot to a close-up and keep the eyeline axis; then prove the soloist really smiles';
const market = 'Five market vendors form a shallow arc around a fountain while preserving a clear lane, cut from an establishing shot to a listener without flipping screen direction, then repeat staging for a different cast and label which conclusions require real screenshots.';
const violet = 'Compare two dusk takes of a neon canopy to a reference still then pick whichever keeps the sky within 8 luma levels and the sign the same shade of violet';
const layout = ['blocking.plan', 'blocking.fit'];
const shots = ['coverage.edit', 'coverage.audit'];
const policy = { readOnly:true, requireUndo:true };

function refusal(p, why) {
  assert.equal(p.state, 'blocked');
  assert.equal(p.executed, false);
  assert.match(p.blockers.join(' '), why);
  for (const key of ['preflight','steps','recheck','finally']) assert.deepEqual(p[key], []);
}

test('spans point to limited checks, not a way around missing capabilities or permissions', () => {
  const p = plan(ringers);
  refusal(p, /Clause 3/);
  assert.deepEqual(p.review.map(r => ringers.slice(...r.span)), ringers.split(/; (?:then )?/));
  assert.deepEqual(p.review.map(r => r.leads), [layout, shots, undefined]);
  assert.match(p.contractLeads['blocking.fit'], /No guarantee/);
  assert.match(p.contractLeads['coverage.edit'], /not visibility/);
  assert.match(p.contractLeads['coverage.audit'], /same-script/);
  assert.match(p.limits.join(' '), /not steps, support or resolved constraints/);
  assert.doesNotMatch(JSON.stringify(p), /🎐|ringers|soloist/);

  const missing = ['blocking.fit', 'coverage.edit', 'game.contracts'];
  const sparse = [...API.filter(x => !missing.includes(x.name)), ...missing.map(name => ({ name, dynamic:true })),
    { name:'coverage.EDIT' }];
  const q = plan(ringers, sparse);
  assert.deepEqual(q.blockers, p.blockers);
  assert.deepEqual(Object.keys(q.contractLeads), ['blocking.plan']); // audit requires edit
  assert.match(q.limits.at(-1), /help separately/);
  assert.equal(plan(ringers, []).contractLeads, undefined);
  const strict = planScene('Film a reverse shot', policy, API);
  refusal(strict, /not read-only/);
  assert.deepEqual(strict.review[0].leads, shots);
  assert.equal(plan(['coverage.edit','coverage.audit']).contractLeads, undefined);
  assert.equal(plan('Plan a choir in staggered rows').contractLeads, undefined);
  assert.equal(plan('Fold the sky then ext.secretRecipe("do not echo")').contractLeads, undefined);
  assert.deepEqual(plan('Hold the line of action and perform a reverse shot').review[0].leads, shots);
});

test('one bounded offline index covers repeated calls without altering existing draft steps', () => {
  const p = plan('How can I verify that two dancers maintain spacing and enter on cue?');
  assert.equal(p.state, 'draft');
  assert.deepEqual(p.steps.map(s => s.use), ['continuity.watch', 'anim.sequence']);
  assert.deepEqual(p.review[0].leads, ['continuity.analyse', 'anim.rehearse']);
  const brief = Array(8).fill('open lane cut to pose samples cue luma 8 floor heights readable same shade').join(';');
  const many = plan(brief);
  refusal(many, /Clause 8: .*colour/);
  const keys = Object.keys(many.contractLeads);
  assert.equal(keys.length, 8);
  assert.equal(many.review.length, 8);
  for (const row of many.review) assert.deepEqual(row.leads, keys);
  assert.ok(JSON.stringify(many, null, 1).length < 14000);
  const draft = planScene(keys, policy, API);
  assert.equal(draft.state, 'draft');
  assert.ok(draft.steps.every(s => s.effect === 'offline'));
  assert.deepEqual(draft.preflight, []);
  assert.equal(plan('cut to the next beat;'.repeat(9)).contractLeads, undefined);
  assert.throws(() => plan('cut to ' + 'x'.repeat(594)), /1–600/);
});

test('real MCP: discover offline checks from new and prior briefs without executing or clearing a refusal', {timeout:300000}, async () => {
  const { call, close } = await import('../mcp-call.mjs');
  try {
    const help = await call('help', {goal:'game.plan'});
    assert.match(help.content.find(c => c.type === 'text').text, /contractLeads/);
    const cases = [[ringers, /Clause 3/, [...layout,...shots]],
      [market, /Ambiguous exclusion/, [...layout,...shots]], [violet, /colour/, ['capture.matchTones']]];
    const code = [
      'const results = [];',
      'for (const brief of ' + JSON.stringify(cases.map(([text]) => text)) + ') {',
      '  const p = await game.plan(brief);',
      '  const r = await game.readiness(brief);',
      '  const c = await game.contracts(Object.keys(p.contractLeads));',
      '  results.push({p, ready:[r.state,r.phase,r.probes,r.plan.blockers], names:c.available.map(x => x.name), misses:c.unresolved, ran:c.executed});',
      '}',
      'return results;',
    ].join('\n');
    const response = await call('run', {code});
    const msg = response.content.find(c => c.type === 'text').text;
    assert.ok(!response.isError, msg);
    assert.equal(response._meta.requests, 0);
    assert.match(msg, /0 request\(s\) to the game carrying 0 native call\(s\)/);
    assert.doesNotMatch(msg, /\(cut:|nested too deep|🎐|ringers|vendors|violet/);
    const results = JSON.parse(msg.slice(msg.indexOf('=> ')+3,msg.lastIndexOf('\n(')));
    assert.equal(results.length, cases.length);
    for (const [i, [brief, reason, names]] of cases.entries()) {
      const result = results[i];
      refusal(result.p, reason);
      assert.deepEqual(result.p, plan(brief));
      assert.deepEqual(result.ready, ['blocked','not-probed',[],result.p.blockers]);
      assert.deepEqual(result.names, names);
      assert.deepEqual(result.misses, []);
      assert.equal(result.ran, false);
    }
  } finally { close(); }
});
