// Regression checks for failure modes seen in real use: lookups, joins and guidance in the knowledge base, and
// (with --sim) the engine behaviours they depended on.
//
// Usage: node tools/verify-regressions.mjs --sim
import * as K from '../mcp/knowledge/index.mjs';
import { decomposeGoal } from '../mcp/knowledge/intents.mjs';

const isSim = process.argv.includes('--sim');
let pass = 0, fail = 0;
function check(label, ok, detail = '') {
  ok ? pass++ : fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label.padEnd(50)} ${detail}`);
}

await K.ready();

// 1. A story character is found by its everyday name, as a model that can be spawned and worn
const mandy = K.get('ped', 'cs_mandy');
const mandyHits = K.search('mandy', { kinds: ['ped'], limit: 5 });
check('ped lookup: cs_mandy is a story model with a gender',
  !!mandy && mandy.model === 'cs_mandy' && mandy.isStory === true && mandy.gender === 'female',
  `model=${mandy?.model} story=${mandy?.isStory} gender=${mandy?.gender}`);
check('ped search: "mandy" resolves cs_mandy',
  mandyHits.some(h => h.id === 'cs_mandy'),
  mandyHits.map(h => h.id).join(', '));

// 2. Scenario hashes joined with vi-data/scenarios.json
const anims = K.all('animation', {});
const withGroup = anims.filter(a => a.scenarioGroup);
check('animation/scenario join with vi-data',
  anims.length > 2000 && withGroup.length > 800,
  `total=${anims.length}, joinedWithGroup=${withGroup.length}`);

// 3. Blips catalog indexed
const blips = K.all('blip', {});
check('blips catalog indexed from vi-data',
  blips.length > 500,
  `blips=${blips.length}`);

// 4. Multi-intent help() decomposition
const multi = decomposeGoal('spawn 20 mandys in a line, undress them, and take a focused shot');
check('multi-intent decomposition splits clauses',
  multi.multi && multi.intents.length >= 3,
  multi.intents.map(i => i.operation).join(' -> '));

const rangeKeep = decomposeGoal('vehicles between 120 and 200 km/h');
check('multi-intent preserves "between X and Y" ranges',
  !rangeKeep.multi && rangeKeep.intents.length === 1,
  `intents=${rangeKeep.intents.length}`);

// 5. Guidance for pitfalls seen in use
const oStrip = K.orient('undress 20 mandys in a line').text;
check('orient recommends metaped.strip for a group',
  /metaped\.strip/.test(oStrip), oStrip.split('\n')[0].slice(0, 80));

const oHeal = K.orient('heal me and max stats').text;
check('orient recommends me.heal() & notes no stat sliders',
  /me\.heal/.test(oHeal), oHeal.split('\n')[0].slice(0, 80));

const oLap = K.orient('trigger stripper lapdance sequence').text;
check('orient gives honest AnimScene/scenario/trace guidance',
  /anim\.resolve|trace\.start/.test(oLap), oLap.split('\n')[0].slice(0, 80));

if (isSim) {
  const { startSim } = await import('./sim/session.mjs');
  const { LanguageHost } = await import('../mcp/lang/host.mjs');
  const sim = await startSim();
  try {
    const host = new LanguageHost();

    // 6. Direct spawn.ped produces a VISIBLE ped (a ped created directly starts invisible in GTA VI)
    const rVis = await host.run(`
      const p = await spawn.ped("cs_mandy");
      const vis = await p.$.IS_ENTITY_VISIBLE();
      await p.delete();
      return vis === true;
    `);
    check('direct spawn.ped() is visible immediately', rVis.ok && rVis.value === true, rVis.error || '');

    // 7. me.heal() does NOT re-dress
    const rHeal = await host.run(`
      await metaped.strip(me);
      const n0 = (await metaped.components(me)).value.components.length;
      await me.setHealth(40);
      await me.heal();
      const n1 = (await metaped.components(me)).value.components.length;
      const hp = await me.health();
      return hp >= 130 && n1 === n0;
    `);
    check('me.heal() does not re-dress undressed player', rHeal.ok && rHeal.value === true, rHeal.error || '');

    // 8. Spawn 20 peds + strip does not teleport player around
    const rLine = await host.run(`
      const p0 = await me.pos();
      const cast = await spawn.peds("cs_mandy", 20, { formation: "line", spacing: 1.5, facing: me, hold: true });
      const res = await cast.strip();
      const p1 = await me.pos();
      await cast.delete();
      const d = Math.hypot(p1[0]-p0[0], p1[1]-p0[1], p1[2]-p0[2]);
      return res.ok && d < 0.05;
    `);
    check('20-ped strip never teleports player', rLine.ok && rLine.value === true, rLine.error || '');
  } finally {
    await sim?.stop();
  }
}

console.log(`\nverify-regressions: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
