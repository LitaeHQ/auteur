// Reviewed prop-score and receipt contracts, tested on a real disconnected
// MCP worker. The world and all stage/readback packets are invented.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const name = 'auteur-plan-stage-score-' + randomUUID();
process.env.AUTEUR_PIPE = process.platform === 'win32' ? '\\\\.\\pipe\\' + name : join(tmpdir(), name);
process.env.AUTEUR_DATA = join(tmpdir(), name + '-absent');
process.env.AUTEUR_BENCH = '1';
const { API } = await import('../../mcp/lang/api.mjs');
const { planScene } = await import('../../mcp/lang/modules/plan.mjs');
const plan = (brief, options = {}, api = API) => planScene(brief, options, api);
const policy = {readOnly:true, requireUndo:true};
const stage = 'stage.motionPlan', rebase = 'setLayout.rebase';
const set = ['setLayout.rehearse','setLayout.auditTake'];
const comp = ['composition.plan','composition.audit','capture.observe'];
const practical = ['practicalLayout.plan','practical.plan'];
const move = 'prop-motion-score', rehearse = 'owned-set-rehearsal', audit = 'owned-set-receipts';
const story = [
  'Rebase the static kiosk layout at the new courtyard, rotated a quarter turn',
  'choreograph the paper screen 🧵 to slide right and turn at the second beat while the lantern stays fixed in frame',
  'audit the temporary set’s build receipt and every part’s absence after cleanup.',
];
const scene = story.join('; ');
const dry = 'Rehearse the bounded temporary static set without building it; then reconcile the receipt, staged marks and after-cleanup absence for the root and each part.';
const live = 'Use stage.motionTake to move the props while keeping the lantern frame left.';
const ordinary = 'Film an orbit around the tower then push in.';

function blocked(p) {
  assert.equal(p.state,'blocked');
  assert.equal(p.executed,false);
  for (const key of ['preflight','steps','recheck','finally']) assert.deepEqual(p[key], []);
}

test('prop score, screen evidence, and exact cleanup are separate unmet parts of a mixed brief', () => {
  const p = plan(scene);
  blocked(p);
  assert.deepEqual(p.review.map(r=>scene.slice(...r.span)),story);
  assert.deepEqual(p.review.map(r=>r.unmet),[['set-transfer'],[move,'simultaneous-action','screen-hold'],[audit]]);
  assert.deepEqual(p.review.map(r=>r.leads),[[rebase],[stage,...comp],set]);
  assert.match(p.contractLeads[stage],/horizontal pivot circles.*no wall, floor, map/);
  assert.match(p.contractLeads[set[0]],/Execution stays blocked.*lost build receipts/);
  assert.match(p.contractLeads[set[1]],/complete prior ledger including gone IDs.*later absence for root and every part/);
  assert.doesNotMatch(JSON.stringify(p),/🧵|courtyard|stage\.motionTake|anim\.rehearse|prefab\.build/);

  const q = plan(dry);
  blocked(q);
  assert.deepEqual(q.review.map(r=>r.unmet),[[rehearse],[audit]]);
  assert.deepEqual(q.review.map(r=>r.leads),[[set[0]],set]);
  const marks = plan('Rehearse the temporary static set; verify the plinth pose against its mark with independent reads.');
  blocked(marks);
  assert.deepEqual(marks.review.map(r=>r.unmet),[[rehearse],['set-mark-evidence']]);
  assert.deepEqual(marks.review[1].leads,['setLayout.check']);
  const m = plan('Plan a stage-local prop score where the cutout slides right then the backdrop lifts on the next beat.');
  blocked(m);
  assert.deepEqual(m.review.map(r=>r.unmet),[[move],[move]]);
  assert.deepEqual(Object.keys(m.contractLeads),[stage]);
});

test('static rebase supplies pose context only; audit uses a live object neither as input nor as output', () => {
  const p = plan([rebase, set[0], set[1], stage, ...practical],policy);
  assert.equal(p.state,'draft');
  assert.ok(p.steps.every(s=>s.effect === 'offline'));
  assert.deepEqual(p.preflight,[]);
  assert.deepEqual(p.finally,[]);
  assert.deepEqual(p.steps.map(s=>s.inputSteps ?? null),[null,[1],[2],null,null,[5]]);
  assert.match(p.steps[1].need,/plan\.ok.*its \.spec/);
  assert.match(p.steps[2].need,/original same-script rehearsal.*prior ledger including gone IDs/);
  assert.match(p.steps[2].proof,/cannot authenticate runtime identities/);
  assert.match(p.steps[3].need,/step 1’s plan\.anchors can give origin and heading only/);
  assert.match(p.steps[3].proof,/circles do not test walls.*settled playback/);
  const sparse = [...API.filter(x=>x.name !== stage && x.name !== set[0]), {name:stage,dynamic:true}];
  const q = plan(scene,{},sparse);
  blocked(q);
  assert.deepEqual(q.blockers,plan(scene).blockers);
  assert.deepEqual(q.review.map(r=>r.unmet),plan(scene).review.map(r=>r.unmet));
  assert.deepEqual(Object.keys(q.contractLeads),[rebase,...comp]); // audit needs rehearsal
});

test('live takes remain unreviewed and camera or actor actions are not prop scores', () => {
  const p = plan(live);
  blocked(p);
  assert.deepEqual(p.review[0].unmet,['explicit-live-take','simultaneous-action','screen-hold']);
  assert.deepEqual(p.review[0].leads,comp);
  for (const n of ['stage.motionTake','prefab.build','practical.take']) blocked(plan([n]));
  assert.ok(!plan('Slide the camera past the sign then push in.').review[0].unmet?.includes(move));
  assert.ok(!plan('Rehearse the dancer waving while an actor enters.').review[0].unmet?.includes(move));
  const old = plan(ordinary);
  assert.equal(old.state,'draft');
  assert.deepEqual(old.steps.map(s=>s.use),['capture.start','cam.orbit','cam.push']);
});
