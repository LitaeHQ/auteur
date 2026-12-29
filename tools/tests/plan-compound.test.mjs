// Advisory-only, over a real MCP worker with a private absent pipe.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const name = 'auteur-plan-compound-' + randomUUID();
process.env.AUTEUR_PIPE = process.platform === 'win32' ? '\\\\.\\pipe\\' + name : join(tmpdir(), name);
process.env.AUTEUR_DATA = join(tmpdir(), name + '-absent');
process.env.AUTEUR_BENCH = '1';
const { API } = await import('../../mcp/lang/api.mjs');
const { planScene } = await import('../../mcp/lang/modules/plan.mjs');
const plan = (brief, api = API) => planScene(brief, {}, api);

const courier = [
  'Film a bicycle courier circling a pavilion with a slow camera slide.',
  'Before filming, check that the camera won’t clip the pillars between waypoints.',
  'If you can’t verify that the courier stays visible the whole time, tell me where the evidence is missing.',
];
const stage = [
  'Orbit the lanterns with the glass 🗝️ EnigmaRoute9 on the stage,',
  'but only if the moving lens can clear the railing from one keyframe to the next.',
  'Report gaps in the footage if the front player is not in view from start to finish.',
];
const prerequisite = ['before-action','camera-path-clearance'];
const conditional = ['conditional-action','camera-path-clearance'];
const visibility = ['continuous-visibility','evidence-gaps'];
const collision = ['timeline.probe'], view = ['capture.observe'];
const violet = 'Compare two dusk takes of a neon canopy to a reference still then pick whichever keeps the sky within 8 luma levels and the sign the same shade of violet';
const legacy = 'Align a sign flush against the kiosk then film an orbit around the kiosk then push in on the lettering';

function refusal(p) {
  assert.equal(p.state, 'blocked');
  assert.equal(p.executed, false);
  for (const key of ['preflight','steps','recheck','finally']) assert.deepEqual(p[key], []);
}

function obligations(brief, expected, kinds, transcript, result = plan(brief)) {
  refusal(result);
  assert.deepEqual(result.review.map(r => brief.slice(...r.span)), expected);
  assert.deepEqual(result.review.map(r => r.unmet), kinds);
  assert.deepEqual(result.review.map(r => r.leads), transcript);
  assert.doesNotMatch(JSON.stringify(result), /courier|pillars|EnigmaRoute9|🗝️|multiple takes|Ambiguous exclusion|synchronization/);
  return result;
}

test('camera collision, visible throughout, and report gaps are separate unsatisfied requirements', () => {
  const p = obligations(courier.join(' '), courier, [undefined,prerequisite,visibility], [undefined,collision,view]);
  assert.match(p.blockers.join(' '), /Clause 2: .*prior work.*Clause 2: .*between keys.*Clause 3: .*Continuous.*Clause 3: .*missing evidence/);
  assert.match(p.contractLeads['timeline.probe'], /path and view hit intervals.*Not a swept-volume/);
  assert.match(p.contractLeads['capture.observe'], /unsampled intervals.*cannot establish continuous/);
  obligations(stage.join(' '), stage, [undefined,conditional,visibility], [undefined,collision,view]);
  const carrier = [
    'Orbit the booth',
    'After confirming that the slider path is collision-free, roll.',
    'Tell me where the harpist leaves the frame during the shot, or log unsampled times.',
  ];
  obligations(carrier.join('\n'), carrier, [undefined,prerequisite,visibility], [undefined,collision,view]);
});

test('named methods are only suggestions and absent helpers never dismiss open requirements', () => {
  const names = new Set(['timeline.probe','capture.observe']);
  const sparse = [...API.filter(x => !names.has(x.name)), ...[...names].map(name => ({name,dynamic:true}))];
  const p = plan(courier.join(' ')), q = plan(courier.join(' '), sparse);
  refusal(q);
  assert.deepEqual(q.blockers, p.blockers);
  assert.deepEqual(q.review.map(r => r.unmet), p.review.map(r => r.unmet));
  assert.equal(q.contractLeads, undefined);
  const a = plan(['timeline.probe','capture.observe']);
  assert.equal(a.state, 'draft');
  assert.ok(a.steps.every(s => s.effect === 'read'));
  assert.doesNotMatch(a.steps[0].proof, /safe path|camera is clear/);
  assert.equal(a.review, undefined);
});

test('intentional timed guards are not plain chronology, static framing or lighting', () => {
  const beforeAfter = plan('Frame the table before and after the concert');
  assert.equal(beforeAfter.state, 'draft');
  assert.equal(beforeAfter.review[0].unmet, undefined);
  const punctuation = 'Orbit Dr. Ramos over 2.5 seconds. Push in on the window.';
  const ordinary = plan(punctuation);
  assert.equal(ordinary.state, 'draft');
  assert.deepEqual(ordinary.review.map(r => punctuation.slice(...r.span)), ['Orbit Dr. Ramos over 2.5 seconds.', 'Push in on the window.']);
  assert.deepEqual(ordinary.steps.map(s => s.use), ['cam.orbit','cam.push']);
  const saved = plan('Review saved footage to see if the dancer is visible through the whole take');
  refusal(saved);
  assert.deepEqual(saved.review[0].unmet, ['continuous-visibility']);
  assert.equal(saved.contractLeads, undefined);
  for (const brief of ['Film the show only if the stage is empty','Only roll the credits if the last guest left']) {
    const only = plan(brief);
    refusal(only);
    assert.deepEqual(only.review[0].unmet, ['conditional-action']);
  }
  const conditionalClipping = plan('Frame the dancer to avoid clipping in the camera view from start to finish');
  assert.equal(conditionalClipping.review[0].unmet, undefined);
  const checks = plan('Keep the cyclist in frame while we record');
  refusal(checks);
  assert.deepEqual(checks.review[0].unmet, ['continuous-visibility']);
});

test('bounded index prioritizes specific hard-constraint leads in mixed briefs', () => {
  const text = [
    'Use a floor grid, clear lane with stage marks, reverse shot, relative motion, cues, luma',
    ...courier,
  ].join('; ');
  const p = plan(text);
  refusal(p);
  assert.deepEqual(Object.keys(p.contractLeads).slice(0,2), [...collision,...view]);
  assert.equal(Object.keys(p.contractLeads).length, 8);
  assert.ok(JSON.stringify(p,null,1).length < 14000);
  for (const review of p.review) {
    for (const lead of review.leads ?? []) assert.ok(Object.hasOwn(p.contractLeads, lead));
  }
  const extreme = Array(8).fill('Before filming check camera collision, visible throughout, report gaps.').join(' ');
  const extremePlan = plan(extreme);
  refusal(extremePlan);
  assert.equal(extremePlan.review.length, 8);
  assert.ok(JSON.stringify(extremePlan,null,1).length < 14000);
  assert.equal(plan('Check camera collision. '.repeat(9)).review.length, 0);
});

test('real MCP: new compound briefs remain blocked, old draft and color refusal unchanged', {timeout:300000}, async () => {
  const { call, close } = await import('../mcp-call.mjs');
  try {
    const code = [
      'const results = [];',
      'for (const brief of ' + JSON.stringify([courier.join(' '),stage.join(' '),violet,legacy]) + ') {',
      '  const p = await game.plan(brief);',
      '  const r = p.state === "blocked" ? await game.readiness(brief) : null;',
      '  const names = Object.keys(p.contractLeads ?? {});',
      '  const c = names.length ? await game.contracts(names) : null;',
      '  results.push({ p, status:r?.state, phase:r?.phase, probes:r?.probes,',
      '    names:c?.available.map(x => x.name), misses:c?.unresolved, ran:c?.executed });',
      '}',
      'return results;',
    ].join('\n');
    const response = await call('run', {code});
    const msg = response.content.find(c => c.type === 'text').text;
    assert.ok(!response.isError,msg);
    assert.equal(response._meta.requests,0);
    assert.doesNotMatch(msg, /\(cut:|nested too deep|courier|pillars|EnigmaRoute9|🗝️|violet/);
    const [a,b,v,l] = JSON.parse(msg.slice(msg.indexOf('=> ')+3,msg.lastIndexOf('\n(')));
    obligations(courier.join(' '),courier,[undefined,prerequisite,visibility],[undefined,collision,view],a.p);
    obligations(stage.join(' '),stage,[undefined,conditional,visibility],[undefined,collision,view],b.p);
    for (const [result,names] of [[a,[...collision,...view]],[b,[...collision,...view]],[v,['capture.matchTones']]]) {
      assert.deepEqual([result.status,result.phase,result.probes,result.names,result.misses,result.ran],
        ['blocked','not-probed',[],names,[],false]);
    }
    refusal(v.p);
    assert.match(v.p.blockers.join(' '), /colour.*luma tolerance/);
    assert.deepEqual(l.p.steps.map(s=>s.use), ['place.fit','capture.start','cam.orbit','cam.push']);
    assert.equal(l.p.state,'draft');
  } finally { close(); }
});
