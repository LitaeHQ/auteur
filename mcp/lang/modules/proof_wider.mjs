// Checks that show the wider half of what some calls promise: every way of walking and not eight of them, sides that keep
// the peace and not only sides that fight, a picture file of one's own, a helicopter behind somebody who drives. Each has
// a control beside it that must come out the other way. They add no calls. Each takes about a minute, so that they can
// run apart from one another.
import path from 'node:path';

const MAN = 'a_m_x_aa_activewear_casual_mixed_mid_00', WOMAN = 'a_f_x_aa_activewear_casual_mixed_mid_00';
const OWN = ext => path.resolve(import.meta.dirname, '..', '..', '..', 'tools', 'tests', 'pictures', 'own.' + ext).replaceAll('\\', '/');
// Two open places at VCIA: the apron, and the north runway, 1.3 km straight on to the east (heading 270).
const APRON = '[-2822.85, -281.13, 3.71]', RUNWAY = '[-3350, -258.7, 8.5]';
const start = (at, radius = 80) => `
const home = await me.pos(), all = [], gone = async () => { for (const e of all.reverse()) await e.delete().catch(() => {}); };
await me.teleport(${at}); await sleep(800); await world.clear({ radius: ${radius} }); const [x, y, z] = await me.pos();`;
const game = (name, code, more = {}) => ({ name: 'game: ' + name, in: ['game'], changes: true, timeoutS: 90, code, ...more });

const EVERYBODY = ['sneaking', 'zombie', 'possessed', 'shuffling', 'dazed', 'blinded', 'balancing', 'pushing', 'on fire', 'swagger', 'tired', 'half conscious', 'scared', 'nervous', 'anxious', 'uneasy', 'panicked', 'cautious', 'curious', 'brave', 'angry', 'furious',
  'agitated', 'excited', 'relieved', 'casual', 'heavy', 'muscular', 'sporty', 'ready', 'tense', 'arrested', 'tall', 'short', 'thin'];

// Thirty effects, chosen by a rule and not because they show: one for each of the twelve files that fx.play has a word for, and the
// first lasting effect of eighteen other files, evenly spread over the list by name. Seen on 2026-12-24: of the twelve with a word
// eleven were drawn, of the eighteen others five; the rest the game takes and shows nothing in the open air (bubbles under
// water, a drip, the air behind a jet).
const THIRTY = ['smoke', 'black smoke', 'grey smoke', 'puff of smoke', 'fog machine', 'poison gas', 'welding sparks', 'electricity', 'firework fountain', 'cash', 'dust', 'vomit', 'anm_blood/anm_blood_arterial_spray', 'anm_com_deal/anm_com_deal_tunnel_exit_fire', 'anm_csc_eco_final/anm_csc_eco_final_sprunk_pour', 'anm_csc_mom_msven/anm_csc_mom_msven_dog_drool_trail', 'anm_css_sm_raid/anm_css_sm_raid_chamber_body_bubbles', 'anm_discowc/anm_discowc_cannon_smoke', 'anm_ie_db/anm_ie_db_burnout', 'anm_ie_hauwh/anm_ie_hauwh_blackflies', 'anm_ie_trapf/anm_ie_trapf_fire_bonnet', 'anm_nie_pm/anm_nie_pm_ssw_fire_extinguisher', 'code_core/dye_pack_smk_veh_exit', 'scr_act_power_washer/scr_act_power_washer', 'scr_arc_tl/scr_arc_tl_candle_flame_flare', 'scr_csc_ufo/scr_csc_ufo_crash_site_plume', 'scr_ie_gfu/scr_ie_gfu_petrol_spray_nozzle', 'scr_intro/scr_intro_plane_cough_smoke', 'scr_puz/scr_puz_ffmh_pixie_trail', 'veh_core/veh_air_disturb'];

export const checks = [
  game('thirty-five ways of walking on thirty-five people at once, each read from the person it was given to, and five beside them who keep the usual one', `${start(APRON)}
try {
  const names = ${JSON.stringify(EVERYBODY)}, spots = Array.from({ length: 40 }, (_, i) => [x + 4 + (i % 10) * 2, y + 4 + Math.floor(i / 10) * 2, z]);
  for (let i = 0; i < 40; i += 10) all.push(...await Promise.all(spots.slice(i, i + 10).map(at => spawn.ped("${MAN}", { at }))));
  const people = [...all], said = await Promise.all(names.map((w, i) => people[i].walkStyle(w).catch(e => ({ state: "threw", reason: e.message }))));
  // Read again when all have theirs, so that one who took his neighbour's, or lost it, shows.
  const now = await Promise.all(people.map(p => p.walkStyle())), off = await Promise.all(people.map(p => p.walkStyle(null)));
  const bad = names.filter((w, i) => said[i].state !== "verified" || said[i].style !== w), lost = names.filter((w, i) => now[i].style !== w), rest = now.slice(35).map(v => v.style), left = off.filter(v => v.style !== "normal").length;
  log(JSON.stringify({ bad: bad.map(w => [w, said[names.indexOf(w)]]), lost, rest, left }));
  await expect("each took the one it was given; not taken: " + (bad.join(", ") || "none"), !bad.length);
  await expect("and has it still when all have theirs; lost: " + (lost.join(", ") || "none"), !lost.length);
  await expect("the five who were given none walk as usual", rest.length === 5 && rest.every(s => s === "normal"));
  await expect("null takes all of them off again", left === 0);
} finally { await gone(); await me.teleport(home); } return true;`),

  game('the last five ways of walking: in heels and shocked on a woman and not on a man, relaxed, drugged and bored on the player and not on anybody else', `${start(APRON)}
try {
  const woman = await spawn.ped("${WOMAN}", { at: [x + 3, y + 3, z] }), man = await spawn.ped("${MAN}", { at: [x + 5, y + 3, z] }); all.push(woman, man);
  const hers = []; for (const w of ["in heels", "shocked"]) hers.push([w, await woman.walkStyle(w), await man.walkStyle(w)]); const mine = [], his = [];
  for (const w of ["relaxed", "drugged", "bored"]) { mine.push([w, await me.walkStyle(w)]); his.push(await man.walkStyle(w)); }
  const off = await me.walkStyle(null); log(JSON.stringify({ hers, mine, his, off }));
  await expect("the woman takes both, the man is told that they are not for him", hers.every(([w, a, b]) => a.state === "verified" && a.style === w && b.state === "unsupported"));
  await expect("the player takes all three", mine.every(([w, r]) => r.state === "verified" && r.style === w));
  await expect("the man is told of each that it is not for him", his.every(r => r.state === "unsupported")); await expect("and the player walks as usual again", off.style === "normal");
} finally { await me.walkStyle(null).catch(() => {}); await gone(); await me.teleport(home); } return true;`),

  game('two armed sides who like or ignore each other keep the peace for ten seconds where two who hate each other shoot', `${start(APRON, 120)}
try {
  await law.ignorePlayer(true); const feels = ["hate", "like", "ignore"], sides = {};
  for (const [i, f] of feels.entries()) { sides[f] = []; for (const s of [0, 1]) sides[f].push(await Promise.all([0, 1].map(k => spawn.ped("${MAN}", { at: [x + 10 + k * 2, y + 8 + i * 40 + s * 8, z] })))); all.push(...sides[f].flat()); }
  const people = [...all]; await Promise.all(people.map(p => p.give("pistol"))); const before = await Promise.all(people.map(p => p.health())), said = {};
  // All three get the same order, to fight whom they hate; only what they feel differs. With the order alone the game calls
  // somebody in combat, with nobody named: so each is asked about each of the twelve.
  for (const f of ["like", "ignore", "hate"]) said[f] = await world.sides({ [f + "1"]: sides[f][0], [f + "2"]: sides[f][1] }, { feeling: f, fight: true });
  const most = [0, 0, 0]; for (const t0 = Date.now(); Date.now() - t0 < 10000;) { const c = await native.batch(people.flatMap(p => people.map(o => ["IS_PED_IN_COMBAT", p, o]))); feels.forEach((_, i) => { most[i] = Math.max(most[i], people.slice(i * 4, i * 4 + 4).filter((_, k) => c.slice((i * 4 + k) * 12, (i * 4 + k + 1) * 12).some(Boolean)).length); }); await sleep(250); }
  const after = await Promise.all(people.map(p => p.health().catch(() => 0))), lost = feels.map((_, i) => before.slice(i * 4, i * 4 + 4).reduce((s, v, k) => s + v - after[i * 4 + k], 0));
  log(JSON.stringify({ said, fighting: most, healthLost: lost }));
  await expect("each pair feels what was asked", feels.every(f => said[f].feeling === f && Object.values(said[f].between).every(v => v === f)));
  await expect("those who hate each other fight and are hurt", most[0] >= 3 && lost[0] > 20);
  await expect("nobody of the others fights or is hurt in ten seconds", most[1] === 0 && most[2] === 0 && lost[1] === 0 && lost[2] === 0);
} finally { await gone(); await law.ignorePlayer(false); await law.clear(); await me.teleport(home); } return true;`),

  game('a shot that hits costs health and says how much; three shots past somebody cost nothing', `${start(APRON)}
try {
  const mk = async at => { const p = await spawn.ped("${MAN}", { hold: true, at }); all.push(p); return p; }, a = await mk([x - 4, y + 9, z]), b = await mk([x + 4, y + 9, z]), g = await mk([x, y + 1, z]);
  await law.ignorePlayer(true); await g.hold(false).catch(() => {}); await g.give("pistol"); await sleep(400); const h0 = [await a.health(), await b.health()];
  const one = await g.shoot(a, { shots: 1 }), h1 = [await a.health(), await b.health()], past = await g.shoot([x + 9, y + 9, z], { shots: 3 }), h2 = [await a.health(), await b.health()];
  log(JSON.stringify({ h0, one, h1, past, h2 }));
  await expect("one shot was fired and hit", one.fired === 1 && one.hit === true);
  await expect("it cost him health, as the answer says, and nobody else", h1[0] < h0[0] && one.health[0] === h0[0] && Math.abs((one.health[1] ?? 0) - h1[0]) < 1 && h1[1] === h0[1]);
  await expect("three shots beside the second cost him nothing", past.fired === 3 && h2[1] === h0[1]);
} finally { await gone(); await law.ignorePlayer(false); await law.clear(); await me.teleport(home); } return true;`),

  game('each of the four prompts of hud.ask is answered by its own button through me.press, and by no other', `
const names = ["INPUT_CONTEXT_A", "INPUT_CONTEXT_X", "INPUT_CONTEXT_Y", "INPUT_CONTEXT_LT"], words = ["Get in", "Walk away", "Wait", "Shout"], rows = [];
const ask = async (choices, control) => { const q = hud.ask(choices, { seconds: 4 }); await sleep(1000); if (control) await me.press(control); return await q; };
for (const n of names) rows.push(await ask(words, n));
// The controls: with two prompts up the third one's button answers nothing, and neither does nobody.
const two = await ask(["Yes", "No"], names[1]), other = await ask(words.slice(0, 2), names[2]), nobody = await ask(words); log(JSON.stringify({ rows, two, other, nobody }));
await expect("each button gives its own answer", rows.every((r, i) => r.state === "verified" && r.index === i && r.choice === words[i]));
await expect("the second of two is answered", two.choice === "No"); await expect("a button without a prompt gives no answer, nor does nobody", [other, nobody].every(r => r.state === "timed_out" && r.choice === null)); return true;`),

  ...['png', 'jpg'].map(ext => game(`a ${ext === 'png' ? 'PNG' : 'JPEG'} file of one's own hangs on a wall, with each of its four coloured quarters where the file has it`, `${start(APRON, 40)}
const was = await game.weather(), clock = await game.clock(), dir = (await capture.status()).outDir;
try {
  const wall = await spawn.model("prefab_am_wall_partition_04a", { at: [x, y + 8, z - 1], heading: 180 }); all.push(wall); await wall.setHeading(180); await wall.freeze(true); await me.setHeading(0); await sleep(600);
  await game.weather("OVERCAST", { freeze: true }); await game.setClock(12, 0); await cam.steady({ timeout: 10 });
  const r = await picture.hang({ file: ${JSON.stringify(OWN(ext))} }, { widthM: 2 }); all.push(r.entity);
  const n = [-Math.sin(r.headingDeg * Math.PI / 180), Math.cos(r.headingDeg * Math.PI / 180)]; await cam.set({ pos: [r.at[0] + n[0] * 3, r.at[1] + n[1] * 3, r.at[2]], target: r.at, fov: 50 }); await sleep(1000);
  const box = (await spatial.inShot([r.entity], { occlusion: false }))[0].screenBox, take = async tag => (await shot({ format: "png", maxWidth: 960, overlay: false, fresh: true, attach: tag === "hung", save: dir + "/wider-${ext}-" + tag + "-" + Date.now() + ".png" })).saved, pic = await take("hung");
  const at = [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]], mean = (p, b) => at.map(([u, v]) => { const w = b[2] - b[0], h = b[3] - b[1]; return vision.tones(p, [b[0] + w * (u - 0.08), b[1] + h * (v - 0.08), b[0] + w * (u + 0.08), b[1] + h * (v + 0.08)]).mean; });
  // Light changes how bright a colour is, not which one it is: compared is the direction away from grey, 1 the same, -1 the opposite.
  const tint = c => { const m = (c[0] + c[1] + c[2]) / 3, d = c.map(v => v - m), l = Math.hypot(...d) || 1; return d.map(v => v / l); }, like = (a, b) => { const p = tint(a), q = tint(b); return p[0] * q[0] + p[1] * q[1] + p[2] * q[2]; };
  // The PNG is the picture both files were made from.
  const file = mean(${JSON.stringify(OWN('png'))}, [0, 0, 1, 1]), seen = mean(pic, box), own = seen.map((c, i) => like(c, file[i])), next = seen.map((c, i) => Math.max(...file.map((f, k) => k === i ? -1 : like(c, f))));
  await r.entity.delete(); await sleep(400); const bare = mean(await take("gone"), box).map((c, i) => Math.max(...c) - Math.min(...c));
  const round = v => JSON.parse(JSON.stringify(v, (k, q) => typeof q === "number" ? Math.round(q * 100) / 100 : q)); log(JSON.stringify(round({ state: r.state, wall: r.wall, size: [r.widthM, r.heightM], file, seen, own, next, bare })));
  await expect("it hangs on the wall that was built for it", r.state === "verified" && r.wall?.entity === wall.handle);
  await expect("each quarter has the colour the file has there", own.every(v => v > 0.9));
  await expect("and is nearer to it than to any of the other three", own.every((v, i) => v > next[i] + 0.15)); await expect("without it the wall is grey there", bare.every(v => v < 25));
} finally { await cam.release().catch(() => {}); await gone(); await game.weather(was.name).catch(() => {}); await game.setClock(clock.hours, clock.minutes).catch(() => {}); await me.teleport(home); } return true;`, { image: true })),

  game('a helicopter stays behind somebody who drives off, where one that was told to hover is left behind', `${start(RUNWAY, 200)}
try {
  const mk = async (kind, at) => { const p = await spawn.ped("${MAN}", { at: [at[0] + 5, at[1] + 5, z] }), v = await spawn.vehicle(kind, { inside: false, keepPrevious: true, at, heading: 270 }); all.push(v, p); return [v, p]; };
  // A helicopter made in the air falls until somebody flies it, 15 m in the time the next one is made: each gets its pilot at once.
  const [car, driver] = await mk("emperor", [x + 10, y, z]), [idle, other] = await mk("maverick", [x + 25, y + 30, z + 25]), h = await other.fly(idle), [heli, pilot] = await mk("maverick", [x + 25, y - 12, z + 25]), f = await pilot.fly(heli, { follow: car, heightM: 20 });
  await car.put(driver, "driver"); const c0 = await car.pos();
  await driver.drive(car, { to: [x + 600, y, z - 2], speedKmh: 45, style: "offroad" });
  const rows = [], flat = (a, b) => Math.round(Math.hypot(a[0] - b[0], a[1] - b[1])); for (let i = 0; i < 28; i++) { await sleep(1000); const [c, p, o] = await Promise.all([car.pos(), heli.pos(), idle.pos()]); rows.push([flat(c, c0), flat(p, c), Math.round(p[2] - c[2]), flat(o, c)]); }
  const last = rows.slice(-12), went = Math.max(...rows.map(r => r[0])); log("follow", f.state, f.reason ?? "", "hover", h.state, "[car from its start, follower from the car, above it, the other from the car]", JSON.stringify(rows));
  await expect("the car drove off: " + went + " m", went > 120);
  // It lags, most where the car turns: 43, 44 and 61 m at most in these seconds in three runs. So it is held to 75 m, and in the mean to a third of what the other one is behind.
  const mean = k => last.reduce((s, r) => s + r[k], 0) / last.length; log("behind in the mean", Math.round(mean(1)), "the other", Math.round(mean(3)));
  await expect("in the last twelve seconds the follower was within 75 m of it and above it", last.every(r => r[1] < 75 && r[2] > 8 && r[2] < 60));
  await expect("in the mean it was less than a third as far behind as the one told to hover", mean(1) < mean(3) / 3);
  await expect("the one told to hover was left behind", last.every(r => r[3] > 80));
} finally { await gone(); await me.teleport(home); } return true;`),

  game('a patrol car sent to a place 150 m from the player goes there and not to the player', `
const home = await me.pos(); let p; await me.teleport([-2548, -3208.3]); await sleep(2500); await law.clear();
try {
  const mine = await me.pos(), flat = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]); let to = null;
  // The game finds a road only a short way round the point it is asked at, so many points are asked, all 130 to 170 m away.
  const asked = [130, 150, 170].flatMap(r => Array.from({ length: 16 }, (_, i) => [mine[0] + Math.cos(i * Math.PI / 8) * r, mine[1] + Math.sin(i * Math.PI / 8) * r, mine[2]]));
  const roads = (await Promise.all(asked.map(q => world.street(q).catch(() => null)))).map(s => s?.node?.pos).filter(q => q && Math.abs(flat(q, mine) - 150) < 30 && Math.abs(q[2] - mine[2]) < 6); to = roads.sort((a, b) => Math.abs(flat(a, mine) - 150) - Math.abs(flat(b, mine) - 150))[0] ?? null; log("roads found", roads.length);
  await expect("there is a road 150 m away", !!to); p = await law.patrol(to, { wait: 50 }); const at = await p.car.pos(), me2 = await me.pos();
  const row = { state: p.state, reason: p.reason, arrivedS: p.arrivedS, from: p.from, to, fromPlace: flat(at, to), began: flat(p.from, to), fromPlayer: flat(at, me2), siren: await native.IS_VEHICLE_SIREN_ON(p.car), stars: (await law.status()).stars }; log(JSON.stringify(row));
  await expect("it began well away from the place and arrived", p.state === "verified" && row.began > 50 && row.fromPlace < 25);
  await expect("that is not where the player is", row.fromPlayer > 90); await expect("its siren is on and the player has no stars", row.siren && row.stars === 0);
} finally { if (p) { for (const o of p.officers) await o.delete().catch(() => {}); await p.car.delete().catch(() => {}); } await me.teleport(home); } return true;`),

  ...[false, true].map(open => game(`the car the police look for: known after they saw the player in it, still known when only the stars go, forgotten by law.clear()${open ? ', also while their incident is open' : ''}`, `
const home = await me.pos(), all = [], max = Number(await native.GET_MAX_WANTED_LEVEL()); await me.teleport([-2992, -334, 6]); await sleep(800); await law.clear();
try {
  // With the game's limit at no stars before the chase, its incident stays open after it: then the offences alone being struck off
  // changed nothing, which went unseen until December 24.
  await native.batch([["SET_MAX_WANTED_LEVEL", ${open ? 0 : 5}]]); await sleep(300);
  const car = await spawn.vehicle("emperor"); all.push(car); await sleep(500); const known = async () => (await law.status()).known, before = await known(), [x, y, z] = await me.pos();
  const cops = await Promise.all([0, 1].map(i => spawn.ped("cop", { at: [x + 7, y + i * 3, z] }))); all.push(...cops); await Promise.all(cops.map(c => c.face(me)));
  await law.setWanted(2, { hold: true, seconds: 40 }); const t0 = Date.now(); await until(async () => (await known()).vehicle, { timeout: 20000, every: 300, soft: true }); const tookMs = Date.now() - t0; await sleep(3000);
  const stars = await law.clear({ remembered: true }); await sleep(600); const kept = await law.status(); await Promise.all(cops.map(c => c.delete())); const said = await law.clear(); await sleep(1500); const after = await law.status();
  log(JSON.stringify({ before, tookMs, stars, kept, said, after }));
  await expect("before, they did not know the car", !before.vehicle); await expect("with only the stars gone they still know it", kept.stars === 0 && kept.known.vehicle && kept.known.face);
  ${open ? 'await expect("and their incident is open, or this shows nothing", kept.incident === true);' : ''}
  await expect("law.clear() makes them forget it, with the face and the outfit", after.stars === 0 && !after.known.vehicle && !after.known.face && !after.known.outfit);
  await expect("the game's star limit is what it was before the call", after.maxStars === ${open ? 0 : 5});
  await expect("and its answer says so", said.state === "verified" && Object.values(said.known).every(v => v === false));
} finally { await law.release(); await law.clear(); await native.batch([["SET_MAX_WANTED_LEVEL", max]]); for (const e of all.reverse()) await e.delete().catch(() => {}); await me.teleport(home); } return true;`)),

  game('brake and handbrake beside an untouched twin: in a second each takes far more speed off the one than the other loses rolling', `${start(RUNWAY, 150)}
try {
  const mk = async k => { const v = await spawn.vehicle("banshee", { inside: false, keepPrevious: true, at: [x + 8, y - 4 + k * 8, z] }), p = await spawn.ped("${MAN}", { at: [x + 3, y - 4 + k * 8, z] }); all.push(v, p); await v.setHeading(270); await v.put(p, "driver"); await v.engine(true); return v; }, a = await mk(0), b = await mk(1);
  await sleep(1500); const speeds = async () => (await Promise.all([a.speed(), b.speed()])).map(v => v / 3.6);
  // Both are given the same speed and lose some of it by themselves; only the first is braked. The twin's pedals are never touched: a car
  // that has been driven rolls out sooner than a fresh one.
  const both = async (name, ...args) => await native.batch([a, b].map(v => [name, v, ...args])), lose = async brake => { await both("SET_VEHICLE_FORWARD_SPEED", 15, true); await sleep(100); const s = await speeds(); await brake(); const t = await speeds(); await both("SET_VEHICLE_FORWARD_SPEED", 0, true); await sleep(700); return s.map((v, i) => v - t[i]); };
  const hand = await lose(async () => { await native.batch([["SET_VEHICLE_HANDBRAKE", a, true]]); await sleep(1000); await native.batch([["SET_VEHICLE_HANDBRAKE", a, false]]); });
  const foot = await lose(() => a.pedals({ brake: 1, seconds: 1 }));
  const r = v => v.map(n => Math.round(n * 10) / 10); log(JSON.stringify({ lostMs: { handbrake: r(hand), brake: r(foot) } }));
  await expect("a second of handbrake takes more speed than a second of rolling", hand[0] > hand[1] + 2);
  await expect("a second of brake takes far more", foot[0] > foot[1] + 5);
} finally { await gone(); await me.teleport(home); } return true;`),

  ...[['four kinds of door, by name: a sliding glass door, a front door, a door inside and a garden gate each open, stay open and shut, while a fifth nobody told stays shut', { 'sliding glass door': 'door_.*sliding', 'front door': 'door_res_0[1-4]a', 'door inside': '^mint_door_[0-9]', 'garden gate': 'gate_fence' }],
    ['a locked garage door is unlocked, rolls up, stays up and comes down, while a door nobody told stays shut', { 'garage door': 'door_gar_' }]].map(([title, kinds]) => game(title, `
const home = await me.pos(), told = []; await me.goto([-2352.7, -5522.4, 7.0]); await until(async () => (await world.doors(me, { radius: 90, max: 100 })).length > 6, { timeout: 15000, soft: true }); await sleep(1000);
try {
  const all = await world.doors(me, { radius: 90, max: 100 }), kinds = Object.fromEntries(Object.entries(${JSON.stringify(kinds)}).map(([k, r]) => [k, new RegExp(r)])), pick = {}, rows = [];
  // A door that stands open and does not let itself be shut has something in its way: the next of its kind is taken, and it is named.
  const would = []; for (const [k, r] of Object.entries(kinds)) for (const d of all.filter(d => r.test(d.name) && d.entity).slice(0, 4)) { if (pick[k]) break; const c = await d.close({ instant: true }); told.push(d); if (c.open < 0.05) pick[k] = d; else would.push([d.name, c.open, c.reason]); }
  const sixth = all.find(d => /door_ky35/.test(d.name) && d.entity);
  log(JSON.stringify(all.map(d => { const j = d.toJSON(); return [j.name, j.open, j.locked, Math.round(j.distanceM)]; })), "would not shut", JSON.stringify(would));
  await expect("all are there, and one more; missing: " + (Object.keys(kinds).filter(k => !pick[k]).join(", ") || "none"), Object.keys(kinds).every(k => pick[k]) && !!sixth);
  // What the door's record says is held against the world: four rays through the middle of the shut leaf, across it (a garage
  // door's size counts its rails, so there they are longer). They meet it when
  // it is shut and nothing when it is open. solid: glass and wire count too, as for a body.
  const lines = async d => { const m = d.pos, h = (await d.entity.heading()) * Math.PI / 180, thin = [-Math.sin(h), Math.cos(h)], far = d.row.sizeM[1] / 2 + 0.6; return [-0.3, 0, 0.2, 0.4].map(up => [[m[0] + thin[0] * far, m[1] + thin[1] * far, m[2] + up], [m[0] - thin[0] * far, m[1] - thin[1] * far, m[2] + up]]); };
  const met = async l => (await Promise.all(l.map(([a, b]) => world.raycast(a, b, { solid: true, ignore: me })))).filter(h => h.hit).length;
  const other = await lines(sixth), other0 = await met(other);
  // All at the same time: each has its own rays.
  rows.push(...await Promise.all(Object.entries(pick).map(async ([kind, d]) => { const l = await lines(d); await sleep(200); const shut0 = await met(l), o = await d.open(); await sleep(2600); const kept = await d.state(), free = await met(l), c = await d.close(); await sleep(300); return { kind, name: d.name, open: o.open, state: o.state, reason: o.reason, wasLocked: o.wasLocked, kept: kept.open, raysMet: { shut: shut0, open: free, shutAgain: await met(l) }, shut: c.open, shutState: c.state }; })));
  const sixthNow = [(await sixth.state()).open, other0, await met(other)]; log(JSON.stringify(rows), sixth.name, JSON.stringify(sixthNow));
  for (const q of rows) await expect("the " + q.kind + " (" + q.name + ") opens, stays open and shuts, and the way through it with it", q.state === "verified" && q.kept > 0.9 && q.raysMet.shut >= 3 && q.raysMet.open <= 1 && q.raysMet.shutAgain >= 3 && q.shutState === "verified");
  await expect("the one nobody told, " + sixth.name + ", stayed as it was", sixthNow[0] < 0.05 && sixthNow[1] >= 3 && sixthNow[2] === sixthNow[1]);
} finally { for (const d of told) await d.release().catch(() => {}); await me.teleport(home); } return true;`)),

  game('when world.fire(car) says verified, flames stand in the windows of that car at night, and not in the same car beside it', `${start(APRON)}
const was = await game.weather(), clock = await game.clock(), dir = (await capture.status()).outDir, stamp = Date.now(); let a;
try {
  await law.ignorePlayer(true); await game.weather("OVERCAST", { freeze: true }); await game.setClock(0, 0); await cam.steady({ timeout: 10 });
  const two = await Promise.all([-4, 4].map(d => spawn.vehicle("emperor", { at: [x + d, y + 22, z], inside: false, keepPrevious: true }))); all.push(...two); a = two[0]; await Promise.all(two.map(v => v.setHeading(200)));
  await cam.set({ pos: [x, y + 10, z + 3], target: [x, y + 22, z + 0.3], fov: 50 }); await sleep(1500);
  const boxes = (await spatial.inShot(two, { occlusion: false })).map(v => v.screenBox), pic = async tag => (await shot({ format: "png", maxWidth: 960, overlay: false, fresh: true, attach: tag === "said", save: dir + "/wider-fire-" + stamp + "-" + tag + ".png" })).saved;
  const before = await pic("before"), flames = p => boxes.map(b => vision.diff(before, p, b, { colour: "#FF8020" }).fraction);
  const early = await world.fire(a, { wait: false }), atOnce = flames(await pic("at-once")); await world.extinguish(a); await sleep(1500);
  const r = await world.fire(a), said = flames(await pic("said")), out = await world.extinguish(a); log(JSON.stringify({ early, atOnce, r, said, out }));
  await expect("without waiting it says partial, and no flames are to be seen", early.burning && early.state === "partial" && atOnce[0] < 0.01);
  await expect("when it says verified there are flames in the picture of that car", r.state === "verified" && said[0] > 0.02);
  await expect("and none at the other", said[1] < said[0] / 4); await expect("it can be put out", !out.burning);
} finally { if (a) await world.extinguish(a).catch(() => {}); await cam.release().catch(() => {}); await gone(); await game.weather(was.name).catch(() => {}); await game.setClock(clock.hours, clock.minutes).catch(() => {}); await law.ignorePlayer(false); await me.teleport(home); } return true;`, { image: true }),

  ...[0, 1].map(part => game(`the effects with a plain word, one from each of twelve files, part ${part + 1} of 2: at least five of these six are drawn, in pictures before, during and after`, `${start(APRON)}
const list = ${JSON.stringify(THIRTY.slice(part * 6, part * 6 + 6))}, rows = [], was = await game.weather(), clock = await game.clock(), at = [x, y + 15, z - 0.7], dir = (await capture.status()).outDir, stamp = Date.now(); let n = 0;
const pic = async tag => (await shot({ format: "png", maxWidth: 480, overlay: false, fresh: true, attach: false, save: dir + "/wider-fx-" + stamp + "-" + tag + ".png" })).saved, share = (a, b) => vision.diff(a, b).fraction;
try {
  await law.ignorePlayer(true); await game.weather("OVERCAST", { freeze: true }); await game.setClock(12, 0); await cam.steady({ timeout: 10 }); await cam.set({ pos: [at[0], at[1] - 5, at[2] + 1.8], target: [at[0], at[1], at[2] + 0.9], fov: 55 }); await sleep(1500);
  // What glows shows at dusk, what is lit by the sun (banknotes, dust) by day.
  for (const e of list) { await game.setClock(...(/spark|electric|firework/.test(e) ? [19, 45] : [12, 0])); await sleep(600); const k = e.replace(/\\W/g, "_"), row = { e, still: 1, d: [] }; rows.push(row); let a = await pic(k + "-0"), b = a;
    // The air has to be clear of the one before: two pictures half a second apart that are alike.
    for (let i = 0; i < 8 && row.still >= 0.001; i++) { await sleep(500); a = b; b = await pic(k + "-1" + i); row.still = share(a, b); }
    try { const f = await fx.play(e, { at: [at[0], at[1], at[2] + 0.8], seconds: 0, scale: 1.5, every: 0.5 }); row.kind = f.kind; for (const [i, ms] of [600, 900, 1200].entries()) { await sleep(ms); row.d.push(share(b, await pic(k + "-during" + i))); } }
    catch (x) { row.error = x.message.slice(0, 120); } finally { await fx.stop("all", { now: true }).catch(() => {}); }
    await sleep(500); row.after = share(b, await pic(k + "-9")); }
} finally { await fx.stop("all", { now: true }).catch(() => {}); await cam.release().catch(() => {}); await game.weather(was.name).catch(() => {}); await game.setClock(clock.hours, clock.minutes).catch(() => {}); await law.ignorePlayer(false); await me.teleport(home); }
// Drawn: at least three pixels in a thousand change, and five times what changes between two pictures with nothing between them.
const drawn = rows.filter(r => Math.max(0, ...r.d) >= 0.003 && Math.max(...r.d) > r.still * 5), not = rows.filter(r => !drawn.includes(r)).map(r => r.e); log(JSON.stringify(rows)); log("drawn", drawn.length, "of", rows.length, "NOT DRAWN:", not.join(", ") || "none");
await expect("the picture stood still before each of them", rows.every(r => r.still < 0.003));
await expect("the game took all six", rows.length === 6 && rows.every(r => !r.error)); await expect("at least five are drawn: " + drawn.length + "; not: " + (not.join(", ") || "none"), drawn.length >= 5); return true;`)),
];
