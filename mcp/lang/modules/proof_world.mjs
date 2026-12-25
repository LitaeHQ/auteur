// Checks that hold what Auteur knows and how it speaks to the engine against the running game: the rooms, skeletons
// and placed things on file, a batch of natives, a refusal, a method of a scene. Each reads the game by a way that does
// not go through the knowledge it tests, and holds a control that must come out the other way. They add no calls.
const START = `
const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), r2 = v => Array.isArray(v) ? v.map(r2) : Math.round(v * 100) / 100, home = await me.pos(), heading = await me.heading();
const joaat = s => { let h = 0; for (const c of s.toLowerCase()) { h = (h + c.charCodeAt(0)) >>> 0; h = (h + (h << 10)) >>> 0; h = (h ^ (h >>> 6)) >>> 0; } h = (h + (h << 3)) >>> 0; h = (h ^ (h >>> 11)) >>> 0; return (h + (h << 15)) >>> 0; };`;
const HOME = `finally { await me.teleport(home, { exact: true }).catch(() => {}); await me.setHeading(heading).catch(() => {}); } return true;`;
const game = (name, code, more = {}) => ({ name: (more.in === undefined && 'in' in more ? '' : 'game: ') + name, in: ['game'], changes: true, code, ...more });

const rooms = (title, id) => game(`the rooms of ${title} that a person can be put in, at least six of nine, are where the files have them, by the game's own room keys`, `${START}
try {
  const [rec] = await facts.query("interior", { where: { id: ${JSON.stringify(id)} }, limit: 1 }), key = n => /0x/.test(n) ? parseInt(n.match(/0x[0-9A-F]+/i)[0], 16) >>> 0 : joaat(n);
  // Rooms big enough to stand in, each with a different key. The player is put on a floor of each: in the middle, else a bit aside
  // or higher, as a counter, a shaft or a stair can be in the middle. A room without such a spot is named, and not counted as shown.
  const want = rec.roomPoints.filter(r => Math.min(r.sizeM[0], r.sizeM[1]) >= 3 && r.sizeM[2] >= 2.2).slice(0, 9), rows = [], a = -(rec.headingDeg || 0) * Math.PI / 180;
  const holds = (o, q) => { const x = q[0] - o.centre[0], y = q[1] - o.centre[1], u = x * Math.cos(a) - y * Math.sin(a), v = x * Math.sin(a) + y * Math.cos(a); return Math.abs(u) < o.sizeM[0] / 2 + 0.2 && Math.abs(v) < o.sizeM[1] / 2 + 0.2 && q[2] > o.centre[2] - 0.3 && q[2] - 1 < o.centre[2] + o.sizeM[2]; };
  await me.goto(rec); await sleep(1500);
  for (const r of want) { const d = Math.min(r.sizeM[0], r.sizeM[1]) * 0.22, row = { name: r.name, asked: r2(r.centre), tries: 0, inPlace: false, key: 0, why: "" };
    for (const [dx, dy, dz] of [[0, 0, 0.5], [d, 0, 0.5], [0, -d, 0.5], [0, 0, 2], [-d, d, 2]]) { if (row.inPlace || dz > r.sizeM[2] - 0.5) continue; row.tries++;
      try { await me.teleport([r.centre[0] + dx, r.centre[1] + dy, r.centre[2] + dz], { layer: "nearest" }); const at = await me.pos(), up = at[2] - r.centre[2]; row.at = r2(at);
        if (Math.abs(at[0] - r.centre[0] - dx) < 1.1 && Math.abs(at[1] - r.centre[1] - dy) < 1.1 && up > 0.5 && up < r.sizeM[2]) row.inPlace = true; else { row.why = "landed on another floor"; continue; }
        for (let i = 0; i < 12 && !row.key; i++) { row.key = (await native.batch([["GET_ROOM_KEY_FROM_ENTITY", me]]))[0] >>> 0; if (!row.key) await sleep(250); }
        // Boxes of rooms overlap (a corridor bends round the dance floor): where the game names another room whose box on file
        // holds this spot, the spot says nothing of this room, and the next is tried. Any other name is wrong.
        if (row.key !== key(r.name)) { const other = rec.roomPoints.find(o => key(o.name) === row.key); if (other && holds(other, at)) { row.inPlace = false; row.why = "the spot is in " + other.name + ", whose box holds it too"; row.key = 0; } } } catch (e) { row.why = String(e.message).slice(0, 160); } }
    row.own = row.key === key(r.name); rows.push(row); }
  const stood = rows.filter(r => r.inPlace), own = stood.filter(r => r.own), keys = new Set(stood.map(r => r.key)), not = rows.filter(r => !r.inPlace).map(r => r.name + ": " + r.why);
  log("NOT SHOWN, no floor of theirs was reached: " + (not.join("; ") || "none")); log(JSON.stringify(rows));
  await expect("rooms stood in: " + stood.length + " of " + want.length + (not.length ? ", not reached: " + not.join("; ") : ""), stood.length >= Math.ceil(want.length * 2 / 3) && want.length >= 9);
  // The control is in the rows: the keys differ, so an answer that is always the same, or the room next door, does not count.
  await expect("the game names the room of the file in every one of them: " + own.length + " of " + stood.length + ", " + keys.size + " different keys", own.length === stood.length && keys.size === stood.length);
} ${HOME}`);

// The files hold what the map places. Not on file, and so left out here and counted in the log: what hangs on something
// else (the lamps of a traffic light, a thing in a hand), the furniture of a house, loose litter, plants (scattered by the
// terrain, which is not read), and a model whose name nobody knows.
const placed = (title, at) => game(`the built things the game has ${title} are on file, model and place: 19 of 20 or more`, `${START}
try {
  await me.teleport(${JSON.stringify(at)}); await sleep(4000); const p = await me.pos(), mine = new Set((await spawn.recent()).map(e => e.handle)), left = { attached: 0, inside: 0, litter: 0, plants: 0, unnamed: 0 };
  const objects = (await world.pools({ kinds: "objects", radius: 90, limit: 600, center: p })).objects.filter(o => !mine.has(o.handle) && o.seen?.pos), told = await native.batch(objects.flatMap(o => [["IS_ENTITY_ATTACHED", o], ["GET_INTERIOR_FROM_ENTITY", o]])), rows = [];
  for (const [i, o] of objects.entries()) { const q = o.seen.pos, name = String(o.seen.model || o.seen.name || "").toLowerCase(), why = told[2 * i] ? "attached" : told[2 * i + 1] ? "inside" : /litter/.test(name) ? "litter" : /^veg_/.test(name) ? "plants" : !name || /0x/.test(name) ? "unnamed" : null; if (why) { left[why]++; continue; } if (rows.length >= 120) break;
    const same = r => r.model.toLowerCase() === name && Math.abs(r.z - q[2]) < 0.5, near = await facts.query("placement", { near: q, within: 0.5 }), off = await facts.query("placement", { near: [q[0] + 4, q[1] + 3, q[2]], within: 0.5 });
    rows.push([name, near.some(same), off.some(same)]); }
  const hit = rows.filter(r => r[1]).length, off = rows.filter(r => r[2]).length, miss = rows.filter(r => !r[1]).map(r => r[0]);
  log(JSON.stringify({ things: rows.length, hit, off, left, miss }));
  await expect("enough to say something: " + rows.length + " built things", rows.length >= 20);
  await expect("on file within half a metre: " + hit + " of " + rows.length + (miss.length ? ", not on file: " + miss.join(", ") : ""), hit >= rows.length * 0.95);
  await expect("the same things looked for 5 m away: " + off, off <= rows.length * 0.1);
} ${HOME}`);
// The other way round, by rays, which also meet what the game does not list as an object. From above a ray misses a bin or a
// cabinet, whose origin is at its back, and a thin or leaning pole; from the side, at half height, it meets those.
const stands = (title, at) => game(`the posts, bins, boxes and hydrants on file ${title} stand there in the game: 19 of 20 or more`, `${START}
try {
  await me.teleport(${JSON.stringify(at)}); await sleep(4000); const p = await me.pos(), rows = [];
  const file = (await facts.query("placement", { near: p, within: 60 })).filter(r => r.modelKind === "object" && !r.interior && Math.abs(r.z - p[2]) < 15 && /pole_|bollard|bin_|mailbox|electricbox|hydrant/.test(r.model) && !/cableatt|graffiti|lod/.test(r.model) && r.topZ - r.z > 0.5).slice(0, 40);
  const met = async (r, x, y) => { const h = await world.raycast([x, y, r.topZ + 0.6], [x, y, r.z - 1]); if (h.hit && Math.abs(h.pos[2] - r.topZ) < 0.35) return "its top"; const mid = r.z + Math.min(1, (r.topZ - r.z) / 2);
    for (const [dx, dy] of [[1.5, 0], [-1.5, 0], [0, 1.5], [0, -1.5]]) { const q = await world.raycast([x + dx, y + dy, mid], [x - dx, y - dy, mid]); if (q.hit && Math.hypot(q.pos[0] - x, q.pos[1] - y) < 0.8) return "its side"; } return null; };
  for (const r of file) rows.push([r.model, await met(r, r.x, r.y), await met(r, r.x + 4, r.y + 3), r2(Math.hypot(r.x - p[0], r.y - p[1]))]);
  const hit = rows.filter(r => r[1]).length, off = rows.filter(r => r[2]).length, miss = rows.filter(r => !r[1]).map(r => r[0] + " at " + r[3] + " m");
  log(JSON.stringify({ onFile: rows.length, top: rows.filter(r => r[1] === "its top").length, side: rows.filter(r => r[1] === "its side").length, beside: off, miss }));
  await expect("enough to say something: " + rows.length + " things on file", rows.length >= 20);
  await expect("a ray meets each at its place, on its top or its side: " + hit + " of " + rows.length + (miss.length ? ", nothing met: " + miss.join(", ") : ""), hit >= rows.length * 0.95);
  await expect("5 m beside them the same rays meet something of that height in few: " + off, off <= rows.length * 0.25);
} ${HOME}`);

export const checks = [
  rooms('the police station of Hamlet', 'tw2_20_pol_1_bespoke'),
  rooms('the club Doigt d\'Or', 'sb01_clb_1_gfa_bespoke'),
  placed('round a street corner', [-2548, -3208.3]),
  placed('in a street of the east', [1611, -167, 5]),
  stands('round a street corner', [-2548, -3208.3]),
  stands('in a town by the lake', [-1473, 2751, 10]),

  game('the bones on file of cars, a helicopter and props are where the game has them', `${START}
const out = [];
try {
  // Props whose skeleton says something: at least two bones away from the origin. Twelve, spread over the whole list: the
  // game gives places only for those whose skeleton comes alive, and only these are held against the file.
  const all = (await facts.query("object", { where: { boneCount: ["between", [3, 14]] }, limit: 5000 })).filter(r => /^(prop_am|mint|light)_/.test(r.id) && r.bones.filter(b => Math.hypot(b[2], b[3], b[4]) > 0.2).length >= 2), props = ["prop_am_streetlight_02b", "prop_am_rail_signals_03a", ...Array.from({ length: 10 }, (_, i) => all[Math.floor((i + 0.5) * all.length / 10)].id)].map(id => ["object", id]);
  const ahead = [-Math.sin(heading * Math.PI / 180), Math.cos(heading * Math.PI / 180)];
  for (const [kind, id] of [["vehicle", "sultan"], ["vehicle", "granger"], ["vehicle", "buzzard"], ...props]) { const at = [home[0] + ahead[0] * 9, home[1] + ahead[1] * 9, home[2] + (kind === "vehicle" ? 30 : 0)]; let e;
    try { e = kind === "vehicle" ? await spawn.vehicle(id, { inside: false, keepPrevious: true, at }) : await spawn.model(id, { at }); } catch (x) { out.push({ id, error: String(x.message).slice(0, 80) }); continue; }
    try { await e.freeze(true); const rec = await facts.get(kind, id), names = rec.bones.map(b => b[0]).filter((n, k, l) => /^[a-z0-9_]+$/i.test(n) && l.indexOf(n) === l.lastIndexOf(n)).slice(0, 40);
      // At once: for a prop this is the answer from the files, told as such. Later: the game's own.
      const early = await e.bones(names); let got = early; for (let i = 0; i < 8 && got.bones.some(b => b.from); i++) { await sleep(200); got = await e.bones(names); }
      const f = await spatial.axes(e), alive = got.bones.filter(b => !b.from && b.pos), row = { kind, id, asked: names.length, found: got.bones.length, alive: alive.length, early: early.bones.filter(b => b.from === "files").length, state: early.state };
      if (alive.length >= 2) { const raw = await native.batch(alive.map(b => ["GET_WORLD_POSITION_OF_ENTITY_BONE", e, b.index])), off = alive.map((b, k) => { const r = rec.bones.find(x => x[0] === b.name); return [b.name, Math.hypot(...f.toLocal(raw[k]).map((v, n) => v - r[n + 2])), Math.hypot(r[2], r[3], r[4])]; });
        // The control: the same bones held against each other's places. A list of zeros on both sides would pass without it.
        const mixed = alive.map((b, k) => { const r = rec.bones.find(x => x[0] === alive[(k + 1) % alive.length].name); return Math.hypot(...f.toLocal(raw[k]).map((v, n) => v - r[n + 2])); });
        const told = early.bones.filter(b => b.from === "files").map(b => { const k = alive.findIndex(x => x.name === b.name); return k < 0 ? null : far(b.pos, raw[k]); }).filter(v => v !== null);
        Object.assign(row, { within5cm: off.filter(o => o[1] < 0.05).length, mixed: mixed.filter(v => v < 0.05).length, spread: off.filter(o => o[2] > 0.2).length, worst: off.sort((x, y) => y[1] - x[1]).slice(0, 2).map(o => [o[0], r2(o[1])]), told: told.length, toldWorst: told.length ? r2(Math.max(...told)) : null }); }
      out.push(row); } finally { await e.delete(); } }
  log(JSON.stringify(out)); const good = out.filter(o => o.alive >= 2 && o.spread >= 1), cars = good.filter(o => o.kind === "vehicle"), things = good.filter(o => o.kind === "object"), asleep = out.filter(o => o.kind === "object" && o.early), told = things.filter(o => o.told);
  await expect("cars and a helicopter: 9 of 10 bones within 5 cm", cars.length === 3 && cars.every(o => o.alive >= 10 && o.within5cm >= o.alive * 0.9));
  await expect("props whose skeleton is alive: the same, " + things.length + " of them", things.length >= 2 && things.every(o => o.within5cm >= o.alive * 0.9));
  await expect("held against another bone's place far fewer agree", good.reduce((n, o) => n + o.mixed, 0) < good.reduce((n, o) => n + o.within5cm, 0) * 0.4);
  await expect("a skeleton not alive yet: the answer is partial and from the files, " + asleep.length + " props; where the game woke up later it said the same, " + told.length, asleep.length >= 1 && asleep.every(o => o.state === "partial") && told.length >= 1 && told.every(o => o.toldWorst < 0.05));
} finally { await me.setHeading(heading).catch(() => {}); } return true;`),

  game('two hundred natives go in one frame and one by one take a frame each, and a wrong one in a list stops it before anything is done', `${START}
const p = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00", { hold: true });
try {
  const frame = () => native.GET_FRAME_COUNT(), list = Array.from({ length: 200 }, () => ["GET_ENTITY_HEALTH", p]);
  const r = await native.batch([["GET_FRAME_COUNT"], ...list, ["GET_FRAME_COUNT"]]), health = await p.health(), a = await frame(); for (let i = 0; i < 20; i++) await native.GET_ENTITY_HEALTH(p); const b = await frame();
  log("frames of the batch", r.at(-1) - r[0], "of twenty single calls", b - a);
  await expect("two hundred answers, all the ped's health", r.length === 202 && r.slice(1, -1).every(v => v === health));
  await expect("in one frame; the single calls took many", r.at(-1) - r[0] <= 1 && b - a >= 15);
  // Each list turns him first (the native itself takes radians). The turn must not have happened when a later entry is refused.
  const said = {}, h0 = await p.heading(), turned = async () => Math.abs((((await p.heading()) - h0) % 360 + 540) % 360 - 180);
  for (const [k, bad] of Object.entries({ "no such native": ["GET_NO_SUCH_THING_AUTEUR", 1], "too few values": ["SET_ENTITY_HEADING", p], "one that stops the game": ["GET_CLOSEST_VEHICLE", home[0], home[1], home[2], 20, 0, 0] })) {
    try { await native.batch([["SET_ENTITY_HEADING", p, ((h0 + 90) % 360) * Math.PI / 180], bad]); said[k] = "ran"; } catch (e) { said[k] = String(e.message).slice(0, 160); } await sleep(150); said[k] = [said[k], r2(await turned())]; }
  await native.batch([["SET_ENTITY_HEADING", p, ((h0 + 90) % 360) * Math.PI / 180], ["GET_ENTITY_HEALTH", p]]); await sleep(150); const right = await turned();
  log(JSON.stringify(said), "the same turn in a list that is right", r2(right));
  await expect("each is refused with a reason, and he was not turned", Object.values(said).every(([m, d]) => m !== "ran" && m.length > 10 && d < 2));
  await expect("the same turn in a list without a fault does turn him", Math.abs(right - 90) < 5);
} finally { await p.delete(); } return true;`),

  game('methods of a scene called by name do what they say: paused it stands still, at a fifth of the rate it runs slower, and a released one is refused', `${START}
const p = await spawn.ped("cs_mandy", { hold: true }); let sc, released = false;
try {
  sc = await anim.scene.create("0x8BD45BC8"); await sc.bind({ brian: p }); await sc.origin(p); await sc.start(); await sleep(400);
  const phase = async () => (await scripts.call(sc, "GetPhase")).result, gain = async () => { const a = await phase(), t = Date.now(); await sleep(700); return ((await phase()) - a) / (Date.now() - t) * 1000; };
  const runs = await gain(); await scripts.call(sc, "SetPaused", 1); await sleep(150); const paused = await gain(); await scripts.call(sc, "SetPaused", 0); await sleep(150); const again = await gain();
  await scripts.call(sc, "SetRate", { float: 0.2 }); await sleep(150); const slow = await gain(), rate = (await scripts.call(sc, "GetRate")).result;
  let none = ""; try { await scripts.call(sc, "NoSuchMethodAuteur"); } catch (e) { none = e.message; }
  await sc.stop(); await sc.release(); released = true; let after = ""; try { await scripts.call(sc, "GetPhase"); } catch (e) { after = e.message; }
  log(JSON.stringify({ perSecond: { runs, paused, again, slow }, rate, none: none.slice(0, 120), after: after.slice(0, 120) }));
  await expect("it runs, stands still when paused, and runs again", runs > 0.005 && Math.abs(paused) < runs * 0.1 && again > runs * 0.6);
  await expect("at 0.2 it runs at about a fifth, and says 0.2", slow > again * 0.1 && slow < again * 0.4 && Math.abs(rate - 0.2) < 0.02);
  await expect("a method it does not have, and any method once it is released, are refused", none.length > 0 && after.length > 0);
} finally { if (sc && !released) await sc.release().catch(() => {}); await p.delete().catch(() => {}); } return true;`),

  game('a question about placements counts all of them, and a filter looks past the nearest ones', `
const near = [1611, -167], all = await facts.query("placement", { near, within: 60, limit: 20000 }), said = await facts.query("placement", { near, within: 60, limit: 5, explain: true }), groups = await facts.query("placement", { near, within: 60, group: "model" });
// Counted another way: in four quarters of a second circle, each thing once.
const ids = new Set(), one = all[0]; for (const [dx, dy] of [[-30, -30], [30, -30], [-30, 30], [30, 30]]) for (const r of await facts.query("placement", { near: [near[0] + dx, near[1] + dy], within: 43, limit: 20000 })) if (Math.hypot(r.x - near[0], r.y - near[1]) <= 60) ids.add(r.id);
const last = all.at(-1), found = await facts.query("placement", { near, within: 60, where: { id: last.id } }), none = await facts.query("placement", { near, within: 60, where: { model: "no_such_model_auteur" } }), whole = await facts.query("placement", { model: one.model });
log(JSON.stringify({ all: all.length, said: said.matched, rows: said.rows.length, quarters: ids.size, sum: Object.values(groups).reduce((n, v) => n + v, 0), lastM: last.distanceM, found: found.length, none: none.length, whole: whole.length }));
await expect("more than the nearest 200, and as many as the four quarters hold", all.length > 200 && all.length === ids.size);
await expect("the count that comes with five rows is the whole count, and so is the sum of the groups", said.rows.length === 5 && said.matched === all.length && Object.values(groups).reduce((n, v) => n + v, 0) === all.length);
await expect("the farthest thing is found by a filter, and a model that is not there is not", found.length === 1 && none.length === 0 && whole.length >= 1); return true;`, { in: undefined, changes: false }),

  game('game.routes shows a native with its signature and the line of the script that calls it, and says so when there is none', `
const out = [];
for (const n of ["GET_ROOM_KEY_FROM_ENTITY", "SET_ENTITY_HEADING", "IS_PED_IN_ANY_VEHICLE"]) { const r = await game.routes(n, { limit: 3 }), s = r.source, sig = r.natives.find(x => x.name === n)?.signature;
  // The same place read again from the script itself: the line must hold the call.
  const again = s ? await scripts.source(s.script, { search: n, maxChars: 4000 }).catch(e => ({ text: "ERR " + e.message })) : null;
  out.push({ n, sig: String(sig).slice(0, 80), site: s && [s.script, s.line], shows: !!s && s.text.includes(n), again: String(again?.text ?? JSON.stringify(again)).includes(n) }); }
const none = await game.routes("GET_NO_SUCH_THING_AUTEUR", { limit: 3 });
log(JSON.stringify(out), JSON.stringify(none).slice(0, 300));
await expect("each has its signature and a line that calls it, found again in the script", out.every(o => o.sig.startsWith(o.n + "(") && o.site && o.site[1] > 0 && o.shows && o.again));
await expect("a native there is not has no such line", !none.natives.some(x => x.name === "GET_NO_SUCH_THING_AUTEUR") && !none.source);
return true;`, { in: undefined, changes: false }),
];
