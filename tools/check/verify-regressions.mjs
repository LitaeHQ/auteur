// Regression checks for failure modes seen in real use: lookups, joins and guidance in the knowledge base, and
// (with --sim) the engine behaviours they depended on.
//
// Usage: node tools/check/verify-regressions.mjs --sim
import * as K from '../../mcp/knowledge/index.mjs';
import { decomposeGoal } from '../../mcp/knowledge/intents.mjs';
import { Natives } from '../../mcp/natives.mjs';

const isSim = process.argv.includes('--sim');
let pass = 0, fail = 0;
function check(label, ok, detail = '') {
  ok ? pass++ : fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label.padEnd(50)} ${detail}`);
}

await K.ready();

const catalog = new Natives();
const known = catalog.load(1794606036) && catalog.list.length > 0;
const missing = !catalog.load(4294967295) && !catalog.list.length && !catalog.byName.size;
check('reconnect discards bindings for another build and can recover',
  known && missing && catalog.load(1794606036) && Number(catalog.dbBuild) === 1794606036);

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
const multi = decomposeGoal('spawn six guards in a line, play an animation, and take a focused shot');
check('multi-intent decomposition splits clauses',
  multi.multi && multi.intents.length >= 3,
  multi.intents.map(i => i.operation).join(' -> '));

const rangeKeep = decomposeGoal('vehicles between 120 and 200 km/h');
check('multi-intent preserves "between X and Y" ranges',
  !rangeKeep.multi && rangeKeep.intents.length === 1,
  `intents=${rangeKeep.intents.length}`);

// 5. Guidance for pitfalls seen in use
const oStrip = K.orient('remove clothing from all peds').text;
check('orient recommends metaped.strip for a group',
  /metaped\.strip/.test(oStrip), oStrip.split('\n')[0].slice(0, 80));

const oHeal = K.orient('heal me and max stats').text;
check('orient recommends me.heal() & notes no stat sliders',
  /me\.heal/.test(oHeal), oHeal.split('\n')[0].slice(0, 80));

const oScene = K.orient('trigger a handshake animation sequence').text;
check('orient gives honest AnimScene/scenario/trace guidance',
  /anim\.resolve|trace\.start/.test(oScene), oScene.split('\n')[0].slice(0, 80));

if (isSim) {
  const { startSim } = await import('../sim/session.mjs');
  const { LanguageHost } = await import('../../mcp/lang/host.mjs');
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

    // 7. Healing preserves wardrobe state
    const rHeal = await host.run(`
      await metaped.strip(me);
      const n0 = (await metaped.components(me)).value.components.length;
      await me.setHealth(40);
      await me.heal();
      const n1 = (await metaped.components(me)).value.components.length;
      const hp = await me.health();
      return hp >= 130 && n1 === n0;
    `);
    check('me.heal() preserves wardrobe state', rHeal.ok && rHeal.value === true, rHeal.error || '');

    // 8. Batch wardrobe changes preserve player position
    const rLine = await host.run(`
      const p0 = await me.pos();
      const cast = await spawn.peds("cs_brian_heder", 20, { formation: "grid", spacing: 1.5 });
      const res = await cast.strip();
      const p1 = await me.pos();
      await cast.delete();
      const d = Math.hypot(p1[0]-p0[0], p1[1]-p0[1], p1[2]-p0[2]);
      return res.ok && d < 0.05;
    `);
    check('batch wardrobe changes preserve player position', rLine.ok && rLine.value === true, rLine.error || '');

    // 8b. A script that fails part-way says what it left in the world, by id and name, so the next one can use it.
    const rLeft = await host.run(`
      const car = await spawn.vehicle("emerus", { inside: false });
      await car.name("regression leftover");
      throw new Error("stops here");
    `);
    check('a failed script says what it left behind',
      !rLeft.ok && Array.isArray(rLeft.left) && rLeft.left.some(l => /regression leftover/.test(l) && /^veh:/.test(l)), (rLeft.left || []).join(' | ').slice(0, 90));
    const rUse = await host.run('const car = await entity("regression leftover"); const d = await car.delete(); return d.deleted === true');
    check('the next script picks it up by name', rUse.ok && rUse.value === true, rUse.error || '');

    // 8c. Scripts share one set of globals: one that assigns to a name of the language by accident must not
    // change the language for the next script, and what it leaves behind as its own global must not leak either.
    await host.run('spawn = null; world = 7; leaked = 42; return 1');
    const rScope = await host.run('return [typeof spawn.vehicle, typeof world.scan, typeof leaked]');
    check('a script cannot overwrite the language for the next one',
      rScope.ok && rScope.value.join() === 'function,function,undefined', rScope.error || JSON.stringify(rScope.value));

    // 8d. What the game does by itself reaches the script that runs when it happens: here the police take an
    // interest in the player (the simulator reads the wanted level from a file) while a script is waiting.
    const fsMod = await import('node:fs');
    const wantedFile = (await import('node:path')).join(sim.dir, 'wanted');
    fsMod.writeFileSync(wantedFile, '0');
    await host.run('await sleep(600); return 1');
    setTimeout(() => fsMod.writeFileSync(wantedFile, '3'), 300);
    const rNotice = await host.run('await sleep(1500); return await me.health()');
    fsMod.writeFileSync(wantedFile, '0');
    check('a script is told what the game did by itself',
      rNotice.ok && Array.isArray(rNotice.notices) && rNotice.notices.some(n => /wanted level 3/.test(n)), JSON.stringify(rNotice.notices || null).slice(0, 110));

    // 8e. (The simulator has no AnimScene manager, so a missing-ped play and the release of a failed play are
    // covered live, by the anim.scene checks in mcp/lang/modules/scenes.mjs, not here.)
    const rScene = await host.run('const r = await anim.scene.play("0x8BD45BC8", { roles: { brian: me }, wait: "start" }); return r.state');
    // 8f. Nested namespaces are recorded under their full names for coverage.
    check('anim.scene.play is recorded as invoked under its full name',
      (rScene.invoked || []).includes('anim.scene.play'),
      `invoked=${(rScene.invoked || []).join(',').slice(0, 80)}`);

    // 8g. hooks.watch("*") with no window defaults to a short one and says why.
    const rWatch = await host.run('const w = await hooks.watch("*"); return { note: w.note, ms: w.for_ms ?? w.ms ?? null }');
    check('hooks.watch("*") defaults to a short window with a note',
      rWatch.ok ? typeof rWatch.value?.note === 'string' && /ring/.test(rWatch.value.note) && (rWatch.value.ms == null || rWatch.value.ms <= 1000) : /hook/i.test(rWatch.error || ''),
      rWatch.error ? 'sim: ' + rWatch.error.slice(0, 80) : JSON.stringify(rWatch.value).slice(0, 90));

    // 8h. world.peds(r, { female: true }) reads the sex of every ped in the scan's frame: one request.
    const rFem = await host.run('const ps = await world.peds(40, { female: true }); return ps.length');
    check('world.peds({ female: true }) is one request',
      rFem.ok && rFem.calls === 1, rFem.error || `requests=${rFem.calls} peds=${rFem.value}`);

    // 9. The game dying in the middle of a script (it crashed during a weapon grant in real use): what was answered
    // before stands, the request on its way is "unknown", and the reason is not "the addon is not installed".
    // Last, because it ends the simulated game.
    const lost = host.run(`
      log("health", await me.health());
      await until.any({ never: cond.gone(me) }, { timeout: 20000 });
      return "the wait ended";
    `);
    await new Promise(r => setTimeout(r, 900));
    sim.kill();
    const rLost = await lost;
    const trail = rLost.trail || [];
    check('a game lost mid-script: answered stands, in-flight is unknown',
      !rLost.ok && /went away/.test(rLost.error) && !/mods folder/.test(rLost.error) && trail.some(l => /^UNKNOWN/.test(l)) && trail.some(l => /^answered/.test(l)) && rLost.logs.some(l => /health/.test(l)),
      (rLost.error || 'no error').slice(0, 90) + ' | ' + trail.length + ' trail line(s)');
    const rAfter = await host.run('return await me.health()');
    check('after the game is gone the reason is "gone", not "not installed"',
      !rAfter.ok && /is gone/.test(rAfter.error) && !/mods folder/.test(rAfter.error), (rAfter.error || '').slice(0, 90));
    // 10. With the game gone, status reads its journal and says what it had been asked and never answered.
    const gone = await host.ask('status');
    check('status of a dead game names the request it never answered',
      /ended with work under way/.test(gone) && /unanswered: until/.test(gone), gone.split('\n').find(l => /ended with/.test(l))?.slice(0, 110) || gone.slice(0, 110));
  } finally {
    await sim?.stop();
  }
}

console.log(`\nverify-regressions: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
