// Exercises the GTA language against whatever is running (the game, or the simulator) and writes down what it saw,
// per entry of the language and per game build: mcp/data/verified-<build>.json. help shows that evidence beside each
// entry, so "does this work here" is answered by a run, not by a comment someone wrote.
//
//   node tools/check/verify.mjs             checks that only read
//   node tools/check/verify.mjs --all       also the ones that move the player, spawn and delete things (in the game: you
//                                     end up somewhere else, in another vehicle)
//   node tools/check/verify.mjs --only scan,until      only checks whose name holds one of these words
//   node tools/check/verify.mjs --sim       against the simulator (starts it; build it first: tools\sim\build.bat)
//   node tools/check/verify-sim.mjs         the same in four simulators side by side: a quarter of the time
//   node tools/check/verify.mjs --all --part 3/20      one share of the checks in the game, to do a whole run in pieces
//   node tools/check/verify.mjs --one game --expect FULL_SHA --only "readiness: distinguish simulator"
// Each check is a script of the language that returns true (or throws): the same thing an agent would write.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { verifyOptions, selectOne, verifyOne, partOf } from '../lib/verify-selection.mjs';
import { coverage, entriesOf } from '../lib/coverage.mjs';
import { CORE_CHECKS } from '../lib/core-checks.mjs';
import { candidate } from '../preflight.mjs';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
let options;
try {
  options = verifyOptions(process.argv.slice(2));
  if (options.one) candidate(root, options.expect);
} catch (e) { console.error('Verification stopped:', e.message); process.exit(2); }
const { only, all, part } = options;
const sim = options.sim ? await (await import('../sim/session.mjs')).startSim() : null;
const { LanguageHost } = await import('../../mcp/lang/host.mjs');
const host = new LanguageHost();

const CHECKS = [...CORE_CHECKS];
// What the language modules bring (mcp/lang/modules/*.mjs export `checks` in the same format).
for (const m of (await import('../../mcp/lang/modules.mjs')).MODULES) for (const c of m.checks) CHECKS.push({ ...c, name: `${m.name}: ${c.name}`, module: m.name });

if (options.one) {
  let receipt;
  try {
    try {
      const { MODULE_PROBLEMS } = await import('../../mcp/lang/modules.mjs');
      const check = selectOne(CHECKS, MODULE_PROBLEMS, options);
      receipt = await verifyOne(host, check, options, sim?.bridge.hello.instance, console.error);
    } finally { await sim?.stop(); }
    candidate(root, options.expect);
  } catch (e) { console.error('Focused verification stopped:', e.message); process.exit(2); }
  await new Promise(resolve => process.stdout.write(JSON.stringify(receipt) + '\n', resolve));
  process.exit(receipt.passed ? 0 : 1);
}

const hello = await host.run('return await game.status()', { timeoutMs: 20000 }).catch(e => ({ ok: false, error: e.message }));
if (!hello.ok) { console.log('Nothing to check against: ' + hello.error); await sim?.stop(); process.exit(1); }
const where = hello.value.simulator ? 'sim' : 'game';
const build = hello.value.build;
console.log(`Checking the language against the ${where === 'sim' ? 'simulator' : `game (build ${build})`}${all || where === 'sim' ? '' : ' (read-only checks; --all adds the ones that move you and spawn things)'}\n`);

const file = path.join(process.env.AUTEUR_DATA || path.join(root, 'mcp', 'data'), `verified-${build}.json`);
let evidence = { format: 2, game_build: build, entries: {}, checks: {} };
try {
  const prior = JSON.parse(fs.readFileSync(file, 'utf8'));
  // A share of a run in the game adds to what the shares before it wrote; in simulators each share has a file of its own.
  if (prior.format === 2 && prior.game_build === build && (only || (!all && !sim) || (part && !sim))) evidence = prior;
} catch { /* the first run for this build */ }
// Checks that change the game run with the player's wanted level held at zero. Where the suite is usually run (a
// racetrack infield, a closed place) standing still makes the player wanted within a minute: police then drive
// into the pictures, knock over what a check placed and move the camera. Clearing the level before each check is
// not enough, a long check gets it back halfway. The limit the game had before is put back when the run ends.
const WEATHER = 'SUNNY';
// No traffic during the run. The stage is a street corner, and a car that came round it ran the player over, pushed what
// a check had placed or stopped in its picture: checks failed that passed when run again. A check that lets the traffic
// back (it tests just that) is followed by this again.
const ROADS = `async () => { const on = (await game.jobs()).some(j => j.name === "world:population" && j.state === "running"); if (on) return null;
  await world.population({ traffic: 0, seconds: 3600 }); const c = await world.clear({ radius: 1000, kinds: ["vehicles"] }); return c.deleted; }`;
const HOLD = `const read = async () => (await native.batch([["GET_PLAYER_WANTED_LEVEL", "player"]]))[0]; const was = await read(); let now = was;
// The limit the game had is read first and kept (in the script state too, so a run that was cut short does not
// make zero look like the game's own limit to the next run).
const kept = await state.get("auteur.wantedCap"); let cap = Number((await native.batch([["GET_MAX_WANTED_LEVEL"]]))[0]);
if (Number.isFinite(Number(kept)) && Number(kept) > 0 && !(cap > 0)) cap = Number(kept);
if (!Number.isFinite(cap)) cap = 5;
await state.set("auteur.wantedCap", cap);
await native.batch([["SET_MAX_WANTED_LEVEL", 0]]);
// An autosave that fails puts up a dialog that stops the game's scripts, and with them the run, until somebody presses a key.
const saves = await story.holdSaves(3600).then(r => r.state === "verified" ? "" : r.reason || r.state, e => e.message);
for (let i = 0; i < 6 && now > 0; ++i) { await native.batch([["CLEAR_PLAYER_WANTED_LEVEL", "player"]]); await sleep(1000); now = await read(); }
if (was > 0) await sleep(45000);
// One light for the whole run. The checks that measure a picture set the clock themselves, but the weather was
// whatever the game's cycle had: under a hard, low-contrast sky a car's shadow is long and dark enough to count
// as the car, and a check failed in an otherwise clean run for that reason alone. The weather the game had is kept
// and put back when the run ends.
let weather = null;
try { const keptW = await state.get("auteur.weather"); const w = await game.weather(); await state.set("auteur.weather", keptW || w.name);
  const set = await game.weather("${WEATHER}", { freeze: true }); weather = { was: keptW || w.name, now: set.shown, state: set.state }; } catch (e) { weather = { error: String(e.message).slice(0, 120) }; }
const shown = await shot({ maxWidth: 320 });
return { was, now, cap, weather, saves, covered: !!(shown.window && (shown.window.occluded || shown.window.minimized)), by: shown.window && shown.window.coveredBy };`;
const CALM = `const read = async () => (await native.batch([["GET_PLAYER_WANTED_LEVEL", "player"]]))[0]; const was = await read(); let now = was;
for (let i = 0; i < 6 && now > 0; ++i) { await native.batch([["SET_MAX_WANTED_LEVEL", 0], ["CLEAR_PLAYER_WANTED_LEVEL", "player"]]); await sleep(1000); now = await read(); }
await (${ROADS})();
if (!(await story.status().catch(() => ({ savesHeld: true }))).savesHeld) await story.holdSaves(3600).catch(() => {});
let weather = null; try { const w = await game.weather(); if (!/SUNNY/.test(w.name)) { await game.weather("${WEATHER}", { freeze: true }); weather = w.name; } } catch {}
return { was, now, weather };`;
const RELEASE = `const kept = Number(await state.get("auteur.wantedCap")); const cap = Number.isFinite(kept) ? kept : 5; await native.batch([["SET_MAX_WANTED_LEVEL", cap]]); await state.delete("auteur.wantedCap");
await world.population(null); await story.holdSaves(0).catch(() => {});
const changed = (await story.status().catch(() => null))?.storyChanged ?? null;
let weather = null; try { const w = await state.get("auteur.weather"); await native.batch([["_SET_WEATHER_TYPE_FROZEN", false]]); if (w) { const set = await game.weather(w); weather = { back: set.shown, state: set.state }; } await state.delete("auteur.weather"); } catch (e) { weather = { error: String(e.message).slice(0, 120) }; }
return { cap, now: (await native.batch([["GET_MAX_WANTED_LEVEL"]]))[0], weather, changed };`;
// Each check starts from the scene the run started from. A car a check forgot to delete, or a player left twenty
// metres from where the run began, puts the next check's camera inside somebody else's leftovers: what a check left
// behind is removed and said, so the check that left it can be found, and it never decides a later result.
// Checks spawn and place things a few metres ahead of the player. The game keeps the player's own saved car about
// ten metres away, at a spot of its choosing, and puts it back within half a minute when it is deleted: a check's
// car that lands on it is knocked about and half hidden. Before each check, a vehicle the suite did not make that
// stands in that strip is parked behind the player instead. The heading the run began with is kept, so every
// picture check sees its scene lit the same way run after run.
const PARK = `const park = async (home, heading, keep) => {
  const r = heading * Math.PI / 180, f = [-Math.sin(r), Math.cos(r)]; let n = 0;
  for (const v of await world.vehicles(35)) {
    if (keep.has(v.handle) || v.seen.occupied) continue;
    const dx = v.seen.pos[0] - home[0], dy = v.seen.pos[1] - home[1], along = dx * f[0] + dy * f[1], side = dx * f[1] - dy * f[0];
    if (along < -4 || along > 26 || Math.abs(side) > 10) continue;
    const back = 14 + 6 * n, at = [home[0] - f[0] * back, home[1] - f[1] * back, home[2] + 0.6];
    try { await v.setPos(at); n++; } catch { /* a car that will not move stays; the check says what it saw */ }
  }
  return n;
};`;
const SCENE = `${PARK}
const home = await me.pos(), heading = await me.heading(), made = (await spawn.recent()).map(e => e.handle);
return { made, home, heading, parked: await park(home, heading, new Set(made)) };`;
const tidy = scene => `${PARK}
const keep = new Set(${JSON.stringify(scene.made)}), home = ${JSON.stringify(scene.home)}, heading = ${JSON.stringify(scene.heading)};
await cam.release().catch(() => {});
const left = (await spawn.recent()).filter(e => !keep.has(e.handle)); const names = []; let failed = 0;
for (const e of left) { try { names.push((await e.name().catch(() => null)) || 'entity'); await e.delete(); } catch { failed++; } }
const p = await me.pos(); const moved = Math.hypot(p[0] - home[0], p[1] - home[1], p[2] - home[2]);
if (moved > 3) { if (await me.vehicle()) await me.leave(); for (let i = 0; ; i++) { try { await me.teleport(home, { exact: true }); break; } catch (e) { if (i >= 2) throw e; await sleep(2000); } } await sleep(1500); }
const turned = Math.abs((((await me.heading()) - heading) % 360 + 540) % 360 - 180); if (turned > 5) { await me.setHeading(heading); await sleep(600); }
const parked = await park(home, heading, keep);
return { left: names.slice(0, 8), count: left.length, failed, moved: +moved.toFixed(1), parked };`;
let pass = 0, fail = 0, skipped = 0;
const notApplicable = [];
// Which text of a check a record was made with: an old pass of a check that was rewritten since is not that check's.
const textOf = c => crypto.createHash('sha256').update(c.code).digest('hex').slice(0, 16);
const held = hello.value.simulator !== true && all;
if (held) {
  const hold = await host.run(HOLD, { timeoutMs: 90000 }).catch(e => ({ ok: false, error: e.message }));
  if (!hold.ok) console.log('note  the wanted level could not be held at zero for this run: ' + String(hold.error).slice(0, 200));
  else {
    if (hold.value.was > 0) console.log(`note  the player was wanted when the run began (${hold.value.was} stars${hold.value.now ? ', still ' + hold.value.now : ', cleared'}); waited 45 s for the police to leave`);
    if (hold.value.weather) console.log('note  weather for this run: ' + (hold.value.weather.error ? 'could not be set (' + hold.value.weather.error + ')' : `${hold.value.weather.now} (the game had ${hold.value.weather.was}; put back when the run ends)`));
    if (hold.value.saves) console.log(`note  the game's saves could not be held for this run (${hold.value.saves}): its error dialog can stop the run`);
    if (hold.value.covered) console.log(`note  the game window is covered${hold.value.by ? ' by ' + hold.value.by : ''} or minimised: HUD text is drawn into its pictures by the capture helper`);
  }
}
// The stage: a level street corner, dry and among houses. What the player stands on decides much of what is checked (near
// a bar no weapon can be had, near water a car drives in), so a run goes there first and takes the player back at the end.
// AUTEUR_STAGE=here keeps it where the player is.
const STAGE = { pos: [-2548, -3208.3], heading: 265.3 };
let cameFrom = null;
if (held && process.env.AUTEUR_STAGE !== 'here') {
  const went = await host.run(`const from = await me.pos(), heading = await me.heading(); if (await me.vehicle()) await me.leave();
await me.teleport(${JSON.stringify(STAGE.pos)}); await me.setHeading(${STAGE.heading}); await sleep(2500); return { from, heading };`, { timeoutMs: 60000 }).catch(e => ({ ok: false, error: e.message }));
  if (went.ok) cameFrom = went.value;
  else console.log('note  the stage could not be reached, the run stays where the player is: ' + String(went.error).slice(0, 200));
}
if (held) {
  const r = await host.run(`return await (${ROADS})()`, { timeoutMs: 60000 }).catch(e => ({ ok: false, error: e.message }));
  if (!r.ok) console.log('note  the traffic could not be held off for this run: ' + String(r.error).slice(0, 200));
}
const scene = held ? (await host.run(SCENE, { timeoutMs: 60000 }).catch(() => null))?.value ?? null : null;
if (held && !scene) console.log('note  the starting scene could not be read: what checks leave behind stays in the game for this run');
if (scene?.parked) console.log(`note  ${scene.parked} vehicle(s) stood where checks place things, ahead of the player; parked behind the player for this run`);
let leftBehind = 0;
if (sim && !only && (!part || part[0] === part[1]) && !process.env.AUTEUR_SIM_BUILD) {  // the last share: the first has the longest module; not as a made-up build (verify-unknown-build), whose number it does not expect
  const { stress } = await import('../sim/stress.mjs');
  await stress(sim, host);
}
const mine = part && partOf(CHECKS, part, process.env.AUTEUR_PART_TIMES || (sim ? path.join(root, 'build', 'sim', 'data', 'verified-1.json') : ''));  // in the game by number: a file this run writes would shift the shares halfway
for (const c of CHECKS) {
  if (only && !only.some(w => c.name.includes(w))) continue;
  if (mine && !mine.has(c)) continue;
  if (c.in && !c.in.includes(where)) { skipped++; continue; }
  if (c.changes && where === 'game' && !all) { skipped++; continue; }
  // Police chasing the player wander into the pictures and flash the radar: a check that leaves the player wanted
  // must not decide the result of the ones after it. Said aloud, so the check that left it can be found.
  if (where === 'game' && all) {
    const calm = await host.run(CALM, { timeoutMs: 30000 }).catch(() => null);
    if (calm?.ok && calm.value.was > 0) console.log(`note  the player was wanted (${calm.value.was} stars${calm.value.now ? ', still ' + calm.value.now : ', cleared'}) before: ${c.name}`);
  }
  const t0 = Date.now();
  const r = await host.run(c.code, { timeoutMs: (c.timeoutS ?? 90) * 1000 }).catch(e => ({ ok: false, error: e.message, logs: [] }));
  // A check that finds it cannot prove its claim in this game (an HDR picture where the game draws SDR) is no pass and no
  // fault. What it showed in another game before stays on record; that it did not apply here is written beside it.
  if (r.ok && r.value?.notApplicable && r.checks.every(x => x.ok)) {
    notApplicable.push(c.name);
    (evidence.notApplicable ??= {})[c.name] = { at: new Date().toISOString(), where, code: textOf(c), why: String(r.value.notApplicable).slice(0, 300) };
    console.log(`n/a   ${c.name}: ${r.value.notApplicable}`);
    continue;
  }
  if (evidence.notApplicable) delete evidence.notApplicable[c.name];
  const ok = r.ok && r.value === true && r.checks.every(x => x.ok) && (!c.image || r.images.some(x => x.data));
  const note = r.ok ? (r.value === true ? (ok ? '' : 'check or image postcondition failed') : `returned ${JSON.stringify(r.value)}`) : r.error;
  ok ? pass++ : fail++;
  console.log(`${ok ? 'pass' : 'FAIL'}  ${c.name.padEnd(46)} ${String(Date.now() - t0).padStart(6)} ms  ${String(r.calls ?? '').padStart(3)} requests${r.logs && r.logs.length ? '   ' + r.logs.join(' | ').slice(0, ok && !only ? 150 : 3000)  /* a run of named checks is evidence: its numbers stay whole */ : ''}${ok ? '' : '\n        ' + String(note).slice(0, 600)}`);
  // An option nobody read is a wrong name in the check or in the language itself: said for passing checks too.
  for (const l of (r.logs || []).filter(l => /^NOTE: .*(has no option|did not use)/.test(l))) console.log(`note  ${l.slice(6, 400)} (in: ${c.name})`);
  const at = new Date().toISOString();
  evidence.checks[c.name] = { code: textOf(c), methods: r.methods, invoked: r.invoked, ok, at, where, ms: Date.now() - t0, requests: r.calls, ...(ok ? {} : { note: String(note).slice(0, 300) }) };
  if (part && !sim) fs.writeFileSync(file, JSON.stringify(evidence, null, 1));  // a game that ends halfway costs the check it ended in, not the share
  if (scene && r.calls) {
    const t = await host.run(tidy(scene), { timeoutMs: 60000 }).catch(e => ({ ok: false, error: e.message }));
    if (!t.ok) console.log(`note  could not tidy after: ${c.name}: ${String(t.error).slice(0, 160)}`);
    else if (t.value.count || t.value.moved > 3) {
      leftBehind++; evidence.checks[c.name].left = { entities: t.value.count, playerMovedM: t.value.moved };
      console.log(`note  left behind by: ${c.name}: ${t.value.count ? t.value.count + ' made thing(s) (' + t.value.left.join(', ') + ')' + (t.value.failed ? ', ' + t.value.failed + ' not removed' : ', removed') : ''}${t.value.count && t.value.moved > 3 ? '; ' : ''}${t.value.moved > 3 ? 'the player ' + t.value.moved + ' m from the start, put back' : ''}`);
    }
  }
}
if (leftBehind) console.log(`note  ${leftBehind} check(s) left something behind (listed above); each next check started from the scene the run began in`);
// The mission checks pass a mission. The addon keeps that out of the save for the rest of the session, also after this
// run's own hold is gone: said at the very end, because the way back is the user's to take.
const released = held ? await host.run(RELEASE, { timeoutMs: 20000 }).catch(e => ({ ok: false, error: e.message })) : null;
const storyLeft = !released ? '' : !released.ok ? 'THE STORY MAY BE CHANGED: it could not be read at the end of this run' : released.value.changed ? `THE STORY OF THIS GAME IS CHANGED by these checks (${released.value.changed.by})` : '';
if (cameFrom) await host.run(`if (await me.vehicle()) await me.leave(); await me.teleport(${JSON.stringify(cameFrom.from)}, { exact: true }); await me.setHeading(${cameFrom.heading});`, { timeoutMs: 60000 }).catch(() => {});
// A check that no longer exists proves nothing about the language as it is now: its record goes.
// (Not when a language module failed to load: its checks are missing from this run, not from the language.)
const { MODULE_PROBLEMS } = await import('../../mcp/lang/modules.mjs');
for (const p of MODULE_PROBLEMS) console.log('WARNING:', p);
if (!MODULE_PROBLEMS.length) for (const name of Object.keys(evidence.checks)) if (!CHECKS.some(c => c.name === name)) delete evidence.checks[name];
if (!MODULE_PROBLEMS.length) for (const name of Object.keys(evidence.notApplicable || {})) if (!CHECKS.some(c => c.name === name)) delete evidence.notApplicable[name];
if (MODULE_PROBLEMS.length) fail++;
evidence.entries = entriesOf(evidence.checks);
const covered = part || only ? null : await coverage(root, evidence.entries, where);
if (covered) console.log(covered.text);
if (sim && covered?.missing.length) fail++;
if (only && pass + fail + notApplicable.length === 0) {
  console.error('No checks ran. Use comma-separated name fragments and --all for checks that change the game.');
  await sim?.stop();
  process.exit(2);
}
fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(file, JSON.stringify(evidence, null, 1));
console.log(`\n${pass} passed, ${fail} failed, ${skipped} not run here${notApplicable.length ? `, ${notApplicable.length} not applicable in this game, so not shown by this run: ${notApplicable.join(' | ')}` : ''}. Written to ${path.relative(root, file)}.`);
if (storyLeft) console.log(`\n!!! ${storyLeft}.\n!!! The game does not autosave any more, so your save still has the old story. CLOSE THE GAME AND START IT AGAIN to go on from it.\n!!! Do not save in the pause menu before that: such a save would keep the changed story.`);
await sim?.stop();
// 2: nothing failed, and nothing was shown either.
process.exit(fail ? 1 : notApplicable.length && !pass ? 2 : 0);
