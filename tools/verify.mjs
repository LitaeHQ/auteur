// Exercises the GTA language against whatever is running (the game, or the simulator) and writes down what it saw,
// per entry of the language and per game build: mcp/data/verified-<build>.json. help shows that evidence beside each
// entry, so "does this work here" is answered by a run, not by a comment someone wrote.
//
//   node tools/verify.mjs             checks that only read
//   node tools/verify.mjs --all       also the ones that move the player, spawn and delete things (in the game: you
//                                     end up somewhere else, in another vehicle)
//   node tools/verify.mjs --only scan,until      only checks whose name holds one of these words
//   node tools/verify.mjs --sim       against the simulator (starts it; build it first: tools\sim\build.bat)
//   node tools/verify.mjs --one game --expect FULL_SHA --only "readiness: distinguish simulator"
// Each check is a script of the language that returns true (or throws): the same thing an agent would write.
import fs from 'node:fs';
import path from 'node:path';
import { verifyOptions, selectOne, verifyOne } from './lib/verify-selection.mjs';
import { candidate } from './preflight.mjs';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
let options;
try {
  options = verifyOptions(process.argv.slice(2));
  if (options.one) candidate(root, options.expect);
} catch (e) { console.error('Verification stopped:', e.message); process.exit(2); }
const { only, all } = options;
const sim = options.sim ? await (await import('./sim/session.mjs')).startSim() : null;
const { LanguageHost } = await import('../mcp/lang/host.mjs');
const host = new LanguageHost();

// in: where it can run ('sim', 'game'; default both).
const CHECKS = [
  { name: 'attachment', in: ['sim'], code: 'await shot(); return true', image: true },
  { name: 'entity roundtrip and vehicle shorthand', code: 'const [v] = await facts.vehicles({limit:1}); const handle = await native.PLAYER_PED_ID(); const p = await entity(handle); return v.kind === "vehicle" && (await p.isPlayer()) && (await p.exists())' },
  { name: 'wardrobe by piece and body controls', in: ['sim'], code: 'const [piece] = await facts.find("black mini skirt",{kinds:["clothing"],limit:1}); const result = await wardrobe.wear(piece); const worn = (await metaped.components(me)).value.components.some(c => c.item.toLowerCase() === piece.id.toLowerCase()); const listed = (await wardrobe.wearing()).length; const control = Object.keys((await me.body()).value.values)[0]; await wardrobe.body({ [control]: 0.4 }); const set = (await me.body()).value.values[control]; await wardrobe.takeOff(piece); const off = !(await metaped.components(me)).value.components.some(c => c.item.toLowerCase() === piece.id.toLowerCase()); await wardrobe.body({ [control]: 0 }); log(piece.name, result, control, set); return result.on.includes(piece.name) && worn && listed > 0 && Math.abs(set - 0.4) < 0.01 && off' },
  { name: 'conditional job expiry', in: ['sim'], code: 'await game.every(0,[["GET_CLOCK_HOURS"]],{for:200,name:"expiry",until:cond.dead(me)}); await sleep(400); return (await game.job("expiry")).state==="timed_out"' },
  { name: 'flow', code: 'await sleep(60); log("hello"); await check("true is true", true); return (await check("a function", async () => 1 + 1 === 2))' },
  { name: 'game status and clock', changes: true, code: 'const s = await game.status(); const c = await game.clock(); await game.setClock((c.hours + 3) % 24, 15); const d = await game.clock(); await game.setClock(c.hours, c.minutes); return typeof s.build === "number" && d.minutes === 15 && d.hours === (c.hours + 3) % 24' },
  { name: 'notify and log', changes: true, code: 'await game.notify("Auteur check"); return Array.isArray(await game.log({ lines: 5 }))' },
  { name: 'me', code: 'const i = await me.info(); const w = await me.where(); return i.exists && i.pos.length === 3 && typeof i.health === "number" && Array.isArray(w.areas) && (await me.distance(i.pos)) < 1' },
  { name: 'scan', code: 'const w = await world.scan({ radius: 250 }); const v = await world.vehicles(250); const p = await world.peds(250); log(w.vehicles.length, "vehicles", w.peds.length, "peds"); return w.me.pos.length === 3 && w.vehicles.every(x => x.seen.distanceM <= 250 && typeof x.seen.speedKmh === "number") && v.length === w.vehicles.length && p.length >= 0' },
  { name: 'scan reaches past one list', in: ['sim'], code: 'const near = await world.scan({ radius: 300, hops: 0 }); const wide = await world.scan({ radius: 300, hops: 2 }); log(near.vehicles.length, "then", wide.vehicles.length); return wide.vehicles.length > near.vehicles.length' },
  { name: 'natives', code: 'const [a, b] = await native.batch([["GET_CLOCK_HOURS"], ["GET_ENTITY_HEALTH", me]]); const one = await native.GET_ENTITY_COORDS(me, false); const f = native.find("entity coords"); const i = native.info("GET_ENTITY_COORDS"); return typeof a === "number" && typeof b === "number" && one.length === 3 && f.length > 0 && /ran here|trusted/.test(i.trust)' },
  { name: 'entity natives as methods', code: 'const h = await me.$.GET_ENTITY_HEALTH(); const up = await me.$.getEntityHeightAboveGround(false); return typeof h === "number" && typeof up === "number"' },
  { name: 'facts', code: 'const top = await facts.query("vehicle", { where: { class: "motorcycle" }, sort: "-topSpeedKmh", select: ["topSpeedKmh", "price"], limit: 3 }); const ex = await facts.query("vehicle", { where: { topSpeedKmh: [">", 200] }, sort: "price", limit: 2, explain: true }); const s = await facts.schema("vehicle"); const n = await facts.count("vehicle", { by: "class" }); const near = await facts.query("interior", { near: me, limit: 2 }); log(top.map(v => v.name + " " + v.topSpeedKmh)); return top.length === 3 && top[0].topSpeedKmh >= top[1].topSpeedKmh && ex.fields.topSpeedKmh.from === "files" && s.fields.class.values.motorcycle > 0 && n.motorcycle > 0 && near[0].distanceM <= near[1].distanceM && (await facts.get("vehicle", "emerus")).massKg > 0 && (await facts.find("rocket launcher")).length > 0' },
  { name: 'facts the game is asked for', code: 'if ((await game.status()).simulator) {const [rec]=await facts.vehicles({where:{class:"plane"},limit:1});await facts.vehicles({where:{id:rec.id},measure:true,select:["lengthM"]})} const big = await facts.query("vehicle", { where: { class: "plane" }, sort: "-lengthM", select: ["lengthM", "seatSlots"], limit: 3 }); log(big.map(v => v.name + " " + v.lengthM + " m")); return big.length > 0 && big[0].lengthM > 0' },
  { name: 'wiki', code: 'const hits = await wiki.search("airliner cabin"); const page = await wiki.page("Jet", { maxChars: 500 }); return hits.length > 0 && page.text.length > 50' },
  { name: 'conditions in the game', code: 'const t0 = Date.now(); const r = await until.any({ never: cond.dead(me), clock: cond.native(["GET_CLOCK_HOURS"], ">=", 0) }, { timeout: 5000 }); const soft = await until.any({ never: cond.gone(me) }, { timeout: 300, soft: true }); const near = await until.near(me, await me.pos(), 5, { timeout: 2000 }); return r.fired === "clock" && soft.timedOut === true && near < 5' },
  { name: 'a wait does not hold other requests', code: 'const slow = until.any({ never: cond.gone(me) }, { timeout: 1500, soft: true }); const t0 = Date.now(); const h = await me.health(); const quick = Date.now() - t0; const r = await slow; log("a read during the wait took", quick, "ms"); return quick < 700 && r.timedOut' },
  { name: 'jobs and the HUD', changes: true, code: 'await game.every(0, [["GET_CLOCK_MINUTES"], ["GET_ENTITY_HEALTH", me]], { for: 4000, name: "verify-job", keep: 5 }); await game.hud(["Auteur check", "health {0}"], { for: 1500, name: "verify-hud", values: [["GET_ENTITY_HEALTH", me]] }); await sleep(500); const j = await game.job("verify-job"); const all = await game.jobs(); await game.stopJob("verify-job"); const after = await game.job("verify-job"); await game.stopJob("verify-hud"); log(j.ticks, "ticks"); return j.state === "running" && j.ticks > 5 && typeof j.last[1] === "number" && j.history.length === 5 && all.length >= 2 && after.state === "stopped"' },
  { name: 'a job that ends on a condition', changes: true, code: 'await game.every(0, [["GET_CLOCK_MINUTES"]], { for: 8000, name: "verify-until", until: { started: cond.native(["GET_ENTITY_HEALTH", me], ">", 0) } }); await sleep(300); const j = await game.job("verify-until"); return j.state === "fired" && j.fired === "started"' },

  { name: 'spawn a vehicle, seats', changes: true, code: 'const car = await spawn.vehicle("emerus"); const seats = await car.seats(); await expect("I drive it", async () => (await me.seat()) === -1); await me.enter(car, "passenger"); const seat = await me.seat(); const type = await car.type(); const f = await car.facts(); const left = await me.leave(); const recent = await spawn.recent(); const gone = await car.delete(); log(seats.length, "seats", type, f && f.topSpeedKmh); return seats.length >= 2 && seat === 0 && type === "car" && left.onFoot && recent.length >= 1 && gone.deleted' },
  { name: 'a seat that refuses says so', changes: true, in: ['sim'], code: 'const car = await spawn.vehicle("granger", { inside: false }); try { await car.put(me, 2); return "seat 2 took the ped" } catch (e) { return /didn.t take the ped/.test(e.message) } finally { await car.delete() }' },
  { name: 'spawn people, hand over the wheel', changes: true, code: 'const car = await spawn.vehicle("granger"); const guard = await spawn.bodyguard(); const d = await guard.drive(car, { style: "calm" }); const mySeat = await me.seat(); const moving = await until.any({ moving: cond.faster(car, 5) }, { timeout: 15000, soft: true }); await guard.stopDriving(); await me.leave(); const ped = await spawn.ped((await facts.query("ped",{limit:1}))[0]); const livePed = await ped.exists(); log(d, mySeat, moving); await car.delete(); await guard.delete(); if (ped && ped.delete) await ped.delete(); return livePed && d.driving === "car" && mySeat === 0 && moving.fired === "moving"' },
  { name: 'drive to a place and arrive', changes: true, in: ['sim'], code: 'const car = await spawn.vehicle("emerus"); const guard = await spawn.bodyguard(); const [x, y, z] = await car.pos(); const to = [x + 120, y + 60, z]; const d = await guard.drive(car, { to, speedKmh: 120 }); const r = await until.any({ arrived: cond.near(car, to, 15), wrecked: cond.dead(car) }, { timeout: 30000 }); await car.delete(); await guard.delete(); return d.moving && r.fired === "arrived"' },
  { name: 'spawn a model directly', changes: true, code: 'const p = await me.pos(); const [prop] = await facts.query("object", { query: "airport barrier", limit: 1 }); const thing = await spawn.model(prop.name, { at: [p[0] + 4, p[1], p[2]] }); const there = await thing.exists(); const d = await thing.distance(me); await thing.delete(); return there && d < 12' },
  { name: 'hold something every frame', changes: true, code: 'const car = await spawn.vehicle("emerus"); await game.every(0, [["SET_VEHICLE_FORWARD_SPEED", car, 20, false]], { for: 3000, name: "verify-push" }); const v = await until.native(["GET_ENTITY_SPEED", car], ">", 10, { timeout: 4000 }); await game.stopJob("verify-push"); await me.leave(); await car.delete(); return v > 10' },
  { name: 'teleport', changes: true, code: `const start = await me.pos();
let arrived;
try {
  const g = await me.goto("Vice City International Airport");
  arrived = g.pos.length === 3 && await me.distance(g.pos) < 8;
} finally {
  await me.teleport(start, { exact: true });
}
return arrived && await me.distance(start) < 8` },
  { name: 'an ambiguous place is an error that lists the choices', changes: true, code: 'try { await me.goto("beach") } catch (e) { return /several|No place/.test(e.message) } return "it picked one silently"' },
  { name: 'weapons', changes: true, in: ['game'], code: 'const g = await me.give("rpg"); const have = await me.weapons(); await me.heal(); const p = await me.info(); log(g, have.length); return p.health >= p.maxHealth && g.weapon === "Hauners H-AT" && g.carried === true && have.includes("Hauners H-AT")' },
  { name: 'weapon list, heal, and a give the simulator cannot do', changes: true, in: ['sim'], code: 'const have = await me.weapons(); await me.setHealth(60); await me.heal(); const p = await me.info(); let why = ""; try { await me.give("rpg") } catch (e) { why = e.message } log(why); return Array.isArray(have) && p.health >= p.maxHealth && /could not be given/.test(why)' },
  { name: 'act on everything around at once', changes: true, in: ['sim'], code: 'const w = await world.scan({ radius: 200, hops: 2 }); const moving = w.vehicles.filter(v => v.seen.speedKmh > 1); await native.batch(moving.map(v => ["SET_VEHICLE_FORWARD_SPEED", v, 0, false])); await world.explode(w.vehicles[0]); const dead = await w.vehicles[0].$.IS_ENTITY_DEAD(); log(moving.length, "stopped"); return dead === true' },
  { name: 'refusal is visible without dispatch', code: 'return /refused/.test(native.info("GET_CLOSEST_VEHICLE").trust)' },
  { name: 'wardrobe', changes: true, in: ['game'], code: 'const on = await wardrobe.wearing(); return Array.isArray(on) && on.length > 0' },
  { name: 'protocol 4 groups, metaped and scene', changes: true, in: ['sim'], code: 'const cast = await spawn.peds("cs_mandy", 4, { formation: "line", spacing: 1.5, facing: me, hold: true }); const g2 = new Group("sub", [cast.members[0]]); const before = await metaped.inspect(cast.members[0]); const strip = await cast.strip(); const after = await metaped.components(cast.members[0]); const sc = await scene.start("verify-scene", { group: cast.name }); const st = await scene.status("verify-scene"); await scene.stop("verify-scene"); await cast.delete(); return cast.length === 4 && g2.length === 1 && before.ok && strip.ok && after.value.components.length < before.value.components.length && sc.ok && st.ok' },
  { name: 'protocol 4 cam, anim, scripts, trace and rules', changes: true, in: ['sim'], code: 'const ped = await spawn.ped("cs_mandy"); const cr = await cam.closeup(ped, "face"); const cs = await cam.status(); await cam.release(); const pts = await anim.scenarios({ radius: 50 }); const as = await anim.sceneState(me); const th = await scripts.threads(); const tr = await trace.start({ label: "verify" }); await sleep(50); const trs = await trace.stop(); const r = await game.when({ name: "verify-rule", when: cond.native(["GET_CLOCK_HOURS"], ">=", 0), then: [["GET_CLOCK_MINUTES"]], maxTriggers: 1 }); await sleep(100); await game.stopRule(r.ruleId || "verify-rule"); await ped.delete(); return cr.ok && cs.ok && pts.ok && as.ok && th.ok && tr.ok && trs.ok && r.ok' },
  { name: 'hooks, mem, pools, looks, switchTo and scripts', changes: true, in: ['sim'], code: 'const sw = await me.switchTo("lucia"); const ped = await spawn.ped("cs_mandy"); const lk = await looks.list(ped); const lq = await looks.query(ped); const wp = await world.pools({ radius: 300 }); const hw = await hooks.watch(["CREATE_ANIM_SCENE"]); const hr = await hooks.read(); const hl = await hooks.list(); const hs = await hooks.stop(); const mm = await mem.module(); const mr = await mem.read("base+0x0", "u64"); const ms = await mem.scan("48 8B ?? 05"); const si = await scripts.search("CREATE_ANIM_SCENE", { limit: 2 }); const ss = await scripts.source("0x0045711D", { maxChars: 200 }); const cl = await anim.clips("gameplay@sports@pool@proto@outro"); await ped.delete(); return !!sw && lk.ok && !!lq && !!wp && typeof wp.counts.peds === "number" && !!hw && !!hr && !!hl && !!hs && !!mm && !!mr && !!ms && !!si && !!ss && !!cl.available' },
];
// Use open water and a clear takeoff area. Speed alone can just mean a fall.
for (const [kind, model, pos] of [
  ['boat', 'azure', [-2372.55, -5507.46, 0]],
  ['helicopter', 'buzzard', [-2822.85, -281.13, 4.42]],
]) CHECKS.push({
  name: `pilot a ${kind} toward a waypoint`, changes: true, in: ['game'],
  code: `const origin = await me.pos();
const boat = ${kind === 'boat'};
let v, pilot;
try {
  await me.teleport(${JSON.stringify(pos)}, boat ? { air: true } : {});
  await sleep(1200);
  const [x,y,z] = await me.pos();
  v = await spawn.vehicle("${model}", { inside: false, at: [x+8,y,boat ? 0 : z+1] });
  pilot = await spawn.bodyguard();
  const start = await v.pos(), to = [start[0],start[1]+400,start[2]];
  const d = await pilot.drive(v, { to });
  let end, progress;
  for (let i=0; i<20; ++i) {
    await sleep(1000);
    end = await v.pos();
    progress = 400 - Math.hypot(end[0]-to[0],end[1]-to[1]);
    if (progress > 25) break;
  }
  log(d.driving, start, end, progress);
  return d.driving === "${kind}" && d.moving && progress > 25 && (boat || end[2] > start[2]+5);
} finally {
  try { if (pilot) await pilot.delete(); }
  finally {
    try { if (v) await v.delete(); }
    finally { await me.teleport(origin, { exact: true }); }
  }
}`,
});
// What the language modules bring (mcp/lang/modules/*.mjs export `checks` in the same format).
for (const m of (await import('../mcp/lang/modules.mjs')).MODULES) for (const c of m.checks) CHECKS.push({ ...c, name: `${m.name}: ${c.name}` });

if (options.one) {
  let receipt;
  try {
    try {
      const { MODULE_PROBLEMS } = await import('../mcp/lang/modules.mjs');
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
  if (prior.format === 2 && prior.game_build === build && (only || (!all && !sim))) evidence = prior;
} catch { /* the first run for this build */ }
let pass = 0, fail = 0, skipped = 0;
if (sim && !only) {
  const { stress } = await import('./sim/stress.mjs');
  await stress(sim, host);
}
for (const c of CHECKS) {
  if (only && !only.some(w => c.name.includes(w))) continue;
  if (c.in && !c.in.includes(where)) { skipped++; continue; }
  if (c.changes && where === 'game' && !all) { skipped++; continue; }
  const t0 = Date.now();
  const r = await host.run(c.code, { timeoutMs: 90000 }).catch(e => ({ ok: false, error: e.message, logs: [] }));
  const ok = r.ok && r.value === true && r.checks.every(x => x.ok) && (!c.image || r.images.some(x => x.data));
  const note = r.ok ? (r.value === true ? (ok ? '' : 'check or image postcondition failed') : `returned ${JSON.stringify(r.value)}`) : r.error;
  ok ? pass++ : fail++;
  console.log(`${ok ? 'pass' : 'FAIL'}  ${c.name.padEnd(46)} ${String(Date.now() - t0).padStart(6)} ms  ${String(r.calls ?? '').padStart(3)} requests${r.logs && r.logs.length ? '   ' + r.logs.join(' | ').slice(0, ok ? 150 : 3000) : ''}${ok ? '' : '\n        ' + String(note).slice(0, 600)}`);
  const at = new Date().toISOString();
  evidence.checks[c.name] = { methods: r.methods, invoked: r.invoked, ok, at, where, ms: Date.now() - t0, requests: r.calls, ...(ok ? {} : { note: String(note).slice(0, 300) }) };
}
// A check that no longer exists proves nothing about the language as it is now: its record goes.
// (Not when a language module failed to load: its checks are missing from this run, not from the language.)
const { MODULE_PROBLEMS } = await import('../mcp/lang/modules.mjs');
for (const p of MODULE_PROBLEMS) console.log('WARNING:', p);
if (!MODULE_PROBLEMS.length) for (const name of Object.keys(evidence.checks)) if (!CHECKS.some(c => c.name === name)) delete evidence.checks[name];
if (MODULE_PROBLEMS.length) fail++;
// Recompute from checks so a failed rerun cannot leave its old credits behind.
evidence.entries = {};
for (const [by, check] of Object.entries(evidence.checks)) {
  if (!check.ok) continue;
  for (const name of check.invoked || []) evidence.entries[name] = { ok: true, by, at: check.at, where: check.where };
}
const { API } = await import('../mcp/lang/api.mjs');
// What the simulator cannot show (an inventory, a real window, sound) is owed to the game instead: an entry counts
// as covered there when a passing check against a real game build invoked it (mcp/data/verified-<build>.json).
const inGame = new Set();
if (where === 'sim') {
  const live = path.join(root, 'mcp', 'data');
  for (const f of fs.existsSync(live) ? fs.readdirSync(live).filter(f => /^verified-\d+\.json$/.test(f)) : []) {
    try { for (const [name, e] of Object.entries(JSON.parse(fs.readFileSync(path.join(live, f), 'utf8')).entries || {})) if (e.ok && e.where === 'game') inGame.add(name); } catch { /* unreadable: proves nothing */ }
  }
}
const uncovered = API.filter(a => !a.dynamic && !evidence.entries[a.name]).map(a => a.name);
const missing = uncovered.filter(n => !inGame.has(n));
console.log('Coverage', API.length - uncovered.length, '/', API.length, 'missing:', missing.join(', '), where === 'sim' ? '| covered in the game only: ' + uncovered.filter(n => inGame.has(n)).join(', ') : '');
if (sim && !only && missing.length) fail++;
if (only && pass + fail === 0) {
  console.error('No checks ran. Use comma-separated name fragments and --all for checks that change the game.');
  await sim?.stop();
  process.exit(2);
}
fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(file, JSON.stringify(evidence, null, 1));
console.log(`\n${pass} passed, ${fail} failed, ${skipped} not run here. Written to ${path.relative(root, file)}.`);
await sim?.stop();
process.exit(fail ? 1 : 0);
