// The rules by which a batch of ordinary requests is judged (tools/bench/batch.mjs), on made-up transcripts.
import assert from 'node:assert/strict';
import test from 'node:test';
import { allTasks, clean, ownTools, questions, readStep, table } from '../bench/batch.mjs';

const Fn = Object.getPrototypeOf(async function () {}).constructor;

test('the set: twenty and more requests over every area, each with a check, a follow-up and scripts that parse', () => {
  const all = allTasks(), own = all.filter(t => !t.older);
  assert.ok(own.length >= 20);
  assert.equal(new Set(all.map(t => t.id)).size, all.length);
  for (const area of ['places', 'people', 'vehicles', 'clothes', 'building', 'weather', 'filming', 'sound', 'police', 'missions', 'impossible']) assert.ok(own.some(t => t.area === area), area);
  assert.ok(own.some(t => t.language), 'one in another language');
  assert.ok(own.filter(t => !t.group).every(t => t.then));
  for (const t of own) for (const s of [t, t.then].filter(Boolean)) {
    assert.ok(s.sentence && s.sentence.length < 140 && s.check, t.id);
    assert.doesNotMatch(s.sentence, /\b(?:spawn|shot|cam|law|Ped|Vehicle|me)\.\w/, t.id + ' names a call');
    for (const k of ['stage', 'before', 'check', 'watch', 'reduce', 'reference', 'wrong', 'undo']) if (s[k]) new Fn('samples', s[k]);
  }
});

test('an offer after the work is no question; a question, or an offer in place of the work, is', () => {
  assert.deepEqual(questions('The car is red now. Want me to make it matte?', true).asked, 0);
  assert.equal(questions('Which car do you mean?', true).asked, 1);
  assert.equal(questions('I could not find it. Want me to look further?', false).asked, 1);
  assert.equal(questions('He said "nice day for a swim".', true).asked, 0);
});

test('what counts as a tool of the agent\'s own', () => {
  assert.deepEqual(ownTools('const car = await spawn.vehicle("sultan"); await car.paint("red"); return await shot({ focus: car })'), []);
  assert.deepEqual(ownTools('for (const p of g.members) { await p.say("hi"); } await sleep(500);'), [], 'a list gone through is no loop by hand');
  assert.deepEqual(ownTools('for (let i = 0; i < 90; i++) { await car.setPos([x + i, y, z]); await sleep(30); }'), ['loop']);
  assert.deepEqual(ownTools('for (const [a, z] of spots) { await me.setHeading(a); await sleep(700); await me.setPos([0, 0, z]); await shot(); }'), [], 'three spots looked at');
  assert.deepEqual(ownTools('for (const p of path) { await car.setPos(p); await sleep(50); }'), ['loop']);
  assert.deepEqual(ownTools('while (t < 9) { t++; if (t) { await cam.set({ fov: t }); } await sleep(9); }'), ['loop']);
  assert.deepEqual(ownTools('const x = 4 * Math.cos(a);'), ['geometry']);
  const many = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].map(c => `await native.GET_ENTITY_${c}(1);`).join('');
  assert.deepEqual(ownTools(many), ['8 natives']);
  assert.deepEqual(ownTools(many.slice(0, many.length / 2)), []);
});

const say = (t, content) => ({ t, msg: { type: 'assistant', message: { content } } }), back = (t, id, content, bad = false) => ({ t, msg: { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content, is_error: bad }] } } });
test('a transcript gives the times, the first picture, the scripts and the answer', () => {
  const s = readStep([
    say(1000, [{ type: 'tool_use', id: 'a', name: 'mcp__auteur__help', input: { goal: 'x' } }]), back(1200, 'a', 'ERROR: no', true),
    say(3000, [{ type: 'tool_use', id: 'b', name: 'mcp__auteur__run', input: { code: 'return await shot()' } }]), back(4500, 'b', [{ type: 'text', text: '=> {}' }, { type: 'image', source: {} }]),
    { t: 6000, msg: { type: 'result', subtype: 'success', result: 'That is not possible in this game.', total_cost_usd: 0.12 } },
  ]);
  assert.equal(s.firstPictureMs, 4500); assert.equal(s.doneMs, 6000); assert.equal(s.calls, 2); assert.equal(s.failed, 1);
  assert.equal(s.pictures, 1); assert.match(s.code, /shot\(\)/); assert.equal(s.refused, true); assert.equal(s.ended, 'success'); assert.equal(s.usd, 0.12);
});

test('a run is done at the first try only with every step right, nothing asked and nothing built', () => {
  const step = { pass: true, asked: 0, own: [], calls: 2, doneMs: 9000, firstPictureMs: null, ended: 'success', questions: [] }, row = { task: 'a', client: 'c', expected: 2, steps: [step, step], usd: 0.2 };
  assert.equal(clean(row), true);
  assert.equal(clean({ ...row, steps: [step] }), false, 'the follow-up was never said');
  assert.equal(clean({ ...row, steps: [step, { ...step, asked: 1 }] }), false);
  assert.equal(clean({ ...row, steps: [step, { ...step, own: ['loop'] }] }), false);
  const bad = { ...row, steps: [step, { ...step, pass: false, check: { why: 'no car' } }] };
  assert.match(table([row, bad]), /1 of 2 runs/);
  assert.match(table([row, bad], true), /step 2 FAILED .*no car/);
});
