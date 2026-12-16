// Plain-word help uses short hints for compound requests. Check both versions:
// a correct signature further down the answer does not repair bad advice above it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { planFor } from '../../mcp/knowledge/intents.mjs';
import { operations } from '../../mcp/lang/api.mjs';

test('directing goals surface registered planning and observation calls', () => {
  for (const [goal, ...names] of [
    ['rehearse a cue sheet', 'anim.rehearse', 'anim.sequence'],
    ['check the animation scene', 'anim.scene.planCast', 'anim.scene.play'],
    ['build a glass screen', 'prefab.parts', 'prefab.build'],
    ['compare screenshots from multiple angles', 'cam.inspect', 'capture.observe'],
  ]) {
    const plan = planFor(goal);
    for (const name of names) {
      assert.ok(operations.has(name) && plan.apis.includes(name), goal + ': ' + name);
      for (const style of ['hint', 'brief'])
        assert.ok(plan.steps.some(s => s[style].includes(name)), goal + ': ' + style + ' missing ' + name);
    }
  }
});

test('one-step and compound plans use the current arguments and evidence limits', () => {
  const cases = [
    ['fit a panel to the wall and undo it', /place\.fit\(child, parent, \{ face \}\)/, /place\.around\(parts, parent\)/, /place\.undo\(token\)/, /intent\.journals\(\)/, /intent\.undo\(token\)/],
    ['verify that the actors play the animation scene', /roles, checkCast: true/, /cast\.state/, /intent\.expect\(\[\{ name, read, want \}\]\)/, /keepBest: true/],
    ['upper body animation layer', /layer: "upper"/, /anim\.layers\(ped, \[\[dict, clip\]\]\)/, /anim\.stopLayer\(ped, dict, clip\)/],
    ['is it in frame', /not visible mesh pixels/],
  ];
  for (const [goal, ...patterns] of cases) for (const style of ['hint', 'brief']) {
    const text = planFor(goal).steps.map(step => step[style]).join(' ');
    for (const pattern of patterns) assert.match(text, pattern);
  }
  const record = planFor('record a video').steps.find(step => step.tag === 'record').hint;
  assert.match(record, /capture\.start\(\).*capture\.stop\(take\.clip\)/);
  assert.match(record, /capture\.sheet\(\{ frames, everyMs \}\)/);
});
