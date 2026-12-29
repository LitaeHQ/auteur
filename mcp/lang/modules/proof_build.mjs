// Checks for what is built and placed, where an older check showed less than its words: each reads the game (or the
// picture) and not the call's own answer, and holds a control that must come out the other way. They add no calls.
// Pictures keep to the middle of the screen: the launcher may lay a notice over the top.
// The shapes are files a planner of ours wrote (tools/tests/fixtures/shapes, each with the brief it was made from).
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const shape = n => JSON.stringify(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'tools', 'tests', 'fixtures', 'shapes', n).replace(/\\/g, '/'));
const START = `
const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), turn = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180);
const made = [], keep = e => (made.push(e), e), home = await me.pos(), r2 = v => Array.isArray(v) ? v.map(r2) : Math.round(v * 100) / 100;`;
// A camera far above the street, so that nothing but the sky and the ground far below is in the picture.
const AIR = `${START}
const dir = (await capture.status()).outDir, stamp = Date.now(), at = [home[0], home[1], home[2] + 32], clock = await game.clock();
const snap = async n => (await shot({ format: "png", maxWidth: 960, overlay: false, attach: false, fresh: true, save: dir + "/proof-" + stamp + "-" + n + ".png" })).saved;
const onScreen = async pts => (await native.batch(pts.map(q => ({ name: "GET_SCREEN_COORD_FROM_WORLD_COORD", args: [q, { buf: 8 }, { buf: 8 }] })))).map(q => [q.bufs[0].floats[0], q.bufs[1].floats[0]]);
const around = p => [Math.min(...p.map(q => q[0])), Math.min(...p.map(q => q[1])), Math.max(...p.map(q => q[0])), Math.max(...p.map(q => q[1]))];`;
const AIR_END = `finally { await cam.release().catch(() => {}); for (const e of made) await e.delete().catch(() => {}); await game.setClock(clock.hours, clock.minutes).catch(() => {}); } return true;`;
const END = `finally { for (const e of made) await e.delete().catch(() => {}); } return true;`;
const game = (name, code) => ({ name: 'game: ' + name, in: ['game'], changes: true, code });

export const checks = [
  game('where two crates stand to each other is told as the game has it, and changes when one is moved', `${START}
const M = "prop_am_con_crate_01a", up = [home[0], home[1] + 6, home[2] + 40];
try {
  const a = keep(await spawn.model(M, { at: up })); await a.freeze(true); await a.setPos(up); await a.setHeading(30);
  const b = keep(await spawn.model(M, { at: [up[0] + 5, up[1], up[2]] })); await b.freeze(true); await b.setHeading(30); await sleep(300);
  // The game's own answer for places in the frame of a.
  const inGame = async l => (await native.batch([["GET_OFFSET_FROM_ENTITY_IN_WORLD_COORDS", a, l]]))[0];
  const box = await spatial.box(a), ax = await spatial.axes(a), o = await inGame([0, 0, 0]), size = box.size;
  const mid = await inGame(box.min.map((v, i) => (v + box.max[i]) / 2)), fwd = (await inGame([0, 1, 0])).map((v, i) => v - o[i]), right = (await inGame([1, 0, 0])).map((v, i) => v - o[i]);
  log(JSON.stringify({ size, centre: r2(box.centre), game: r2(mid), forward: r2(ax.forward), fwd: r2(fwd) }));
  await expect("the middle of its box and its axes are where the game puts them", far(box.centre, mid) < 0.02 && far(ax.forward, fwd) < 0.01 && far(ax.right, right) < 0.01);
  // b beside a, 0.8 m from side to side; then on the other side; then pushed 0.2 m into it; then on top of it.
  const seen = [];
  for (const [l, side, gap] of [[[size[0] + 0.8, 0, 0], "right", 0.8], [[-size[0] - 0.8, 0, 0], "left", 0.8], [[size[0] - 0.2, 0, 0], "right", -0.2], [[0, 0, size[2]], null, 0]]) {
    await b.setPos(await inGame(l)); await sleep(200); const r = await spatial.relation(b, a);
    // Independent of the boxes: a ray along that side, from the middle of a out to b.
    const from = await inGame([0, 0, 0].map((_, i) => (box.min[i] + box.max[i]) / 2 + (i === 0 && side ? Math.sign(l[0]) * (size[0] / 2 + 0.02) : 0)));
    const to = await inGame([0, 0, 0].map((_, i) => (box.min[i] + box.max[i]) / 2 + (i === 0 ? Math.sign(l[0]) * (size[0] / 2 + 3) : 0))), ray = side && gap > 0 ? await world.raycast(from, to, { ignore: a }) : null;
    seen.push({ side: r.axes.x.side, separated: r.separated, contact: r.contact, overlapping: r.overlapping, separationM: r.separationM, penetrationM: r.penetrationM, touching: r.touching, ray: ray && { hit: ray.hit, m: ray.hit ? r2(far(from, ray.pos)) : null, b: ray.entity?.handle === b.handle }, want: [side, gap] });
  }
  log(JSON.stringify(seen)); const [R, L, IN, TOP] = seen;
  await expect("0.8 m apart, on the right, then on the left", R.separated && R.side === "right" && Math.abs(R.separationM - 0.8) < 0.03 && L.separated && L.side === "left" && Math.abs(L.separationM - 0.8) < 0.03);
  await expect("a ray from the one meets the other after as many metres", [R, L].every(s => s.ray.hit && s.ray.b && Math.abs(s.ray.m - 0.78) < 0.1));
  await expect("0.2 m into it: overlapping, by 0.2 m", IN.overlapping && !IN.separated && Math.abs(IN.penetrationM - 0.2) < 0.03);
  await expect("on top of it: touching its top, not apart", TOP.contact && !TOP.separated && TOP.touching.includes("top") && !R.touching.length);
} ${END}`),

  game('panels round a car are measured again after it was driven more than 50 m, and one knocked aside is named', `${START}
const heading = await me.heading();
try {
  await me.teleport([-3118.5, -3378.4]); await sleep(2500); const p = await me.pos();
  const car = keep(await spawn.vehicle("bogan", { inside: false, at: [p[0] + 5, p[1], p[2]] })); await sleep(800);
  const parts = {}; for (const face of ["front", "back", "left", "right"]) { const w = keep(await spawn.model("td_resi_wall_windows_a_3", { at: [p[0] + 5, p[1] + 5, p[2] + 15 + made.length * 6] })); await w.freeze(true); parts[face] = w; }
  const r = await place.around(parts, car), before = await place.recheck(r.undo), local = async () => { const f = await spatial.axes(car); return Object.fromEntries(await Promise.all(Object.entries(parts).map(async ([k, e]) => [k, f.toLocal(await e.pos())]))); };
  const l0 = await local(), start = await car.pos(); let end = start, moved = 0;
  await game.every(0, [["SET_VEHICLE_FORWARD_SPEED", car, 11, false]], { for: 15000, name: "proof-push" });
  for (let i = 0; i < 60 && moved < 53; i++) { await sleep(200); end = await car.pos(); moved = Math.hypot(end[0] - start[0], end[1] - start[1]); }
  await game.stopJob("proof-push"); await native.batch([["SET_VEHICLE_FORWARD_SPEED", car, 0, false]]); await sleep(1500);
  const after = await place.recheck(r.undo), l1 = await local(), drift = Object.fromEntries(Object.keys(l0).map(k => [k, r2(far(l0[k], l1[k]))]));
  const gaps = x => Object.fromEntries(Object.entries(x.placed).map(([k, v]) => [k, v.measured && [v.measured.gapM, v.measured.overlapM, v.measured.posErrorM]]));
  // One panel is taken off its place by 0.5 m: the same measurement must say so, and say which.
  const at = await parts.left.pos(); await parts.left.detach(); await parts.left.freeze(true); await parts.left.setPos([at[0], at[1], at[2] + 0.5]); await sleep(300);
  const knocked = await place.recheck(r.undo), bad = Object.entries(knocked.placed).filter(([, v]) => v.ok === false).map(([k]) => k);
  log(JSON.stringify({ moved: r2(moved), before: gaps(before), after: gaps(after), drift, state: [before.state, after.state], why: Object.values(after.placed).map(v => v.reason).filter(Boolean).slice(0, 2), knocked: knocked.state, bad }));
  await expect("it was driven " + moved.toFixed(0) + " m", moved > 50);
  await expect("each panel is where it hung on the car, within 5 cm", Object.values(drift).every(d => d < 0.05));
  await expect("the second measurement finds all four in place, on the car's new spot", before.ok && after.ok && Object.keys(after.placed).length === 4);
  await expect("half a metre off: not ok, and it is the left one", knocked.ok === false && bad.join() === "left");
} finally { await game.stopJob("proof-push").catch(() => {}); for (const e of made) await e.delete().catch(() => {}); await me.teleport(home, { exact: true }).catch(() => {}); await me.setHeading(heading); } return true;`),

  game('with the root of an assembly its parts are gone from the game, and what stood beside it is not', `${START}
try {
  const a = await prefab.build({ name: "proof root " + Date.now(), at: [home[0] + 6, home[1] + 4, home[2]], root: { vehicle: "bogan" }, parts: [{ name: "box", model: "prop_am_con_crate_01a", against: "top", children: [{ name: "cone", model: "prop_am_roadcone_01a", offset: [0, 0, 1.2] }] }, { name: "side", model: "prop_am_roadcone_01a", offset: [2, 0, 0] }] });
  const beside = keep(await spawn.model("prop_am_con_crate_01a", { at: [home[0] - 5, home[1] + 4, home[2]] })), parts = [a.part("box"), a.part("cone"), a.part("side")]; parts.forEach(keep);
  // Asked of the game by handle: Auteur's own list of parts could be emptied with nothing deleted.
  const there = async () => (await native.batch([...parts, beside, a.root].map(e => ["DOES_ENTITY_EXIST", e]))).map(Boolean);
  const before = await there(); await a.root.delete(); let after; for (let i = 0; i < 30; i++) { await sleep(200); after = await there(); if (!after.slice(0, 3).some(Boolean)) break; }
  log(before, after);
  await expect("all of it was there", before.every(Boolean)); await expect("the root and its three parts are gone, also the one that hung on another part", !after[4] && !after.slice(0, 3).some(Boolean)); await expect("the crate beside it still stands", after[3] === true);
} ${END}`),

  game('a GLB with three steps of its own colour is drawn as three steps, low on the left', `${AIR}
try {
  await game.setClock(12, 0); await cam.steady(); const m = await mesh.spawn(${shape('three-steps.glb')}, { at, gloss: 0 }); keep(m.entity); await m.entity.freeze(true); await m.entity.setPos(at);
  await cam.set({ pos: [at[0], at[1] - 13, at[2] + 1.5], target: [at[0], at[1], at[2] + 1.5], fov: 40 }); await sleep(900);
  // Three columns of a metre, 1, 2 and 3 m high: how much of each is of the colour in the file.
  const cols = []; for (const k of [0, 1, 2]) cols.push(around(await onScreen([[at[0] - 1.35 + k, at[1] - 0.4, at[2] + 0.1], [at[0] - 0.65 + k, at[1] - 0.4, at[2] + 2.95]])));
  const file = await snap("steps"), filled = cols.map(c => vision.colourIn(file, c, "#FF00FF").fraction); await m.entity.visible(false); await sleep(300); const gone = await snap("steps-hidden"), none = cols.map(c => vision.colourIn(gone, c, "#FF00FF").fraction);
  log(JSON.stringify({ sizeM: m.sizeM, triangles: m.triangles, filled: r2(filled), none, file }));
  await expect("it has the size in the file: 3 m wide, 0.8 deep, 3 high", far(m.sizeM, [3, 0.8, 3]) < 0.05 && m.triangles === 36);
  await expect("a third, two thirds and all of the height are drawn, from left to right", [0.33, 0.67, 1].every((w, i) => Math.abs(filled[i] - w) < 0.1));
  await expect("hidden, nothing of that colour is there", none.every(v => v < 0.01));
} ${AIR_END}`),

  game('a hollow loft and a swept ribbon from our planners are drawn: one sees through the loft and not through its wall, and the ribbon rises as planned', `${AIR}
try {
  await game.setClock(12, 0); await cam.steady();
  const m = await mesh.spawn(${shape('hollow-loft.obj')}, { at, up: "z", picture: "#FF00FF", gloss: 0 }); keep(m.entity); await m.entity.freeze(true); await m.entity.setPos(at);
  // It is 1.5 m deep along x and stands on its underside: its middle is 0.6 m up. Looked at along x.
  const z = at[2] + 0.6; await cam.set({ pos: [at[0] - 5, at[1], z], target: [at[0], at[1], z], fov: 30 }); await sleep(900);
  const part = async (y0, y1, z0, z1) => around(await onScreen([[at[0] - 0.75, at[1] + y0, z + z0], [at[0] - 0.75, at[1] + y1, z + z1]]));
  const hole = await part(-0.12, 0.12, -0.12, 0.12), past = [await part(0.85, 1, -0.4, 0.4), await part(-1, -0.85, -0.4, 0.4), await part(-0.5, 0.5, 0.75, 0.9), await part(-0.5, 0.5, -0.9, -0.75)], walls = [await part(-0.55, 0.55, 0.36, 0.46), await part(-0.55, 0.55, -0.46, -0.36), await part(0.45, 0.56, -0.4, 0.4), await part(-0.56, -0.45, -0.4, 0.4)];
  const f = await snap("loft"), through = vision.colourIn(f, hole, "#FF00FF").fraction, solid = walls.map(b => vision.colourIn(f, b, "#FF00FF").fraction), outside = past.map(b => vision.colourIn(f, b, "#FF00FF").fraction);
  log(JSON.stringify({ sizeM: m.sizeM, through, solid: r2(solid), outside: r2(outside), file: f }));
  await expect("the call says the size of the plan: 1.5 by 1.5 by 1.2 m", far(m.sizeM, [1.5, 1.5, 1.2]) < 0.05);
  await expect("in the picture the wall is there on all four sides, the hole is open, and past the size of the plan there is nothing", solid.every(v => v > 0.7) && through < 0.02 && outside.every(v => v < 0.02));
  await m.entity.visible(false);
  const r = await mesh.spawn(${shape('ribbon.obj')}, { at, up: "z", picture: "#FF00FF", gloss: 0 }); keep(r.entity); await r.entity.freeze(true); await r.entity.setPos(at);
  await cam.set({ pos: [at[0], at[1] - 4, at[2] + 0.2], target: [at[0], at[1], at[2] + 0.2], fov: 30 }); await sleep(900);
  // The plan (tools/tests/fixtures/shapes/ribbon.json): the middle of the ribbon near its left end, half way and near its right
  // end, 28 cm higher. The mesh stands on its lowest point, over the middle of its bounds.
  const g = await snap("ribbon"), plan = [["left", 0.05, 0.001, 1.001], ["middle", 0.526, 0.095, 1.056], ["right", 1.25, 0.525, 1.281]], put = (x, y, z) => [at[0] + x - 0.6904, at[1] + y - 0.2609, at[2] + z - 0.9564];
  const pink = async (pic, x0, x1, y, z0, z1) => vision.colourIn(pic, around(await onScreen([put(x0, y, z0), put(x1, y, z1)])), "#FF00FF").fraction, rows = [];
  for (const [side, x, y, z] of plan) rows.push([side, await pink(g, x - 0.02, x + 0.02, y, z - 0.02, z + 0.02), await pink(g, x - 0.02, x + 0.02, y, z + 0.2, z + 0.3), await pink(g, x - 0.02, x + 0.02, y, z - 0.3, z - 0.2)]);
  const ends = [await pink(g, -0.17, -0.07, 0, 0.9, 1.1), await pink(g, 1.46, 1.56, 0.5, 1.15, 1.45)];
  await r.entity.visible(false); await sleep(300); const bare = await snap("ribbon-hidden"), none = []; for (const [, x, y, z] of plan) none.push(await pink(bare, x - 0.02, x + 0.02, y, z - 0.02, z + 0.02));
  log(JSON.stringify({ sizeM: r.sizeM, "on, 20 cm over, 20 cm under": rows.map(q => [q[0], ...r2(q.slice(1))]), pastTheEnds: r2(ends), hidden: r2(none), file: g }));
  await expect("in the picture it lies where the plan has it, left, half way and right, 28 cm higher at the right end: " + JSON.stringify(rows.map(q => r2(q[1]))), rows.every(q => q[1] > 0.9));
  await expect("20 cm over and under it, and 7 cm past both ends, there is nothing", rows.every(q => q[2] < 0.02 && q[3] < 0.02) && ends.every(v => v < 0.02));
  await expect("and it is gone when hidden", none.every(v => v < 0.02));
} ${AIR_END}`),

  game('a row, a ring and a stack, a mirrored set and a wall with a doorway stand where their plan says', `${START}
const M = "prop_am_con_crate_01a", C = "prop_am_roadcone_01a", up = [home[0], home[1], home[2] + 45], kits = [];
const build = async (name, x, spec) => { const a = await prefab.build({ name: name + Date.now(), at: [up[0] + x, up[1], up[2]], ...spec }); kits.push(a); return a; };
try {
  const dims = async m => { const e = keep(await spawn.model(m, { at: [up[0], up[1] - 20, up[2]] })); await e.freeze(true); const b = await spatial.box(e); return { min: b.min, max: b.max }; }, box = await dims(M), cone = await dims(C), W = box.max[0] - box.min[0];
  // Ring of four and a stack of three.
  const a = await build("proof array ", 0, { parts: [{ name: "r", model: C, ring: { count: 4, radius: 2 } }, { name: "s", model: M, offset: [6, 0, 0], stack: { count: 3 } }] }); await sleep(300);
  const pos = async (k, n) => { const e = k.part(n); return e ? await e.pos() : null; }, mid = await a.root.pos(), ring = await Promise.all([1, 2, 3, 4].map(i => pos(a, "r_" + i))), stack = await Promise.all([1, 2, 3].map(i => pos(a, "s_" + i)));
  const r = ring.map(q => Math.hypot(q[0] - mid[0], q[1] - mid[1])), step = ring.map((q, i) => far(q, ring[(i + 1) % 4])), rise = [stack[1][2] - stack[0][2], stack[2][2] - stack[1][2]], H = box.max[2] - box.min[2];
  log(JSON.stringify({ r: r2(r), step: r2(step), rise: r2(rise), H: r2(H) }));
  await expect("the ring: each 2 m from its middle and as far from the next", r.every(v => Math.abs(v - 2) < 0.03) && step.every(v => Math.abs(v - Math.SQRT2 * 2) < 0.05));
  await expect("the stack: each stands on the one below", rise.every(v => Math.abs(v - H) < 0.03));
  // Mirrored across the way ahead: x changes sign, y does not, the turn is the other way round.
  const src = (model, b) => ({ model, source: "model", box: b }), set = { anchors: { deck: { pos: up, yawDeg: 0 } }, assets: { crate: src(M, box), cone: src(C, cone) }, props: { one: { asset: "crate", anchor: "deck", offset: [-3, 1, 0], yawDeg: 25 }, two: { asset: "cone", anchor: "deck", offset: [-1.2, 5, 0] } } };
  // The crate is 6 mm longer to one side: to the usual 5 mm it is not symmetric, and the planner has to say so.
  const same = { crate: { symmetric: true }, cone: { symmetric: true } }, strict = setMirror.plan(set, { anchor: "deck", stock: same }), lean = Math.abs(box.min[0] + box.max[0]), mirrored = setMirror.plan(set, { anchor: "deck", stock: same, tolM: 0.02 }), out = [];
  log(JSON.stringify({ lean, strict: strict.state, issues: strict.issues ?? strict.reason, state: mirrored.state }));
  await expect("a model that leans " + (lean * 1000).toFixed(1) + " mm to one side is refused at 5 mm and taken at 20", (strict.state === "blocked") === lean > 0.005 && mirrored.state === "mirrored");
  for (const [n, spec, x] of [["plain ", set, 20], ["mirror ", mirrored.spec, 40]]) { const e = setLayout.export(spec, { anchor: "deck" }); if (!e.ok) throw Error(n + JSON.stringify(e.reasons)); const k = await build(n, x, e.spec); await sleep(300); const f = await spatial.axes(k.root), row = {}; for (const [name, p] of Object.entries(k.parts)) if (/one|two/.test(name)) { const b = await spatial.box(p); row[/one/.test(name) ? "one" : "two"] = [...f.toLocal(b.centre), await p.heading()]; } out.push(row); }
  log(JSON.stringify({ state: mirrored.state, plain: out[0], mirror: out[1] }));
  await expect("the mirrored set stands on the other side, as far off and as far ahead", ["one", "two"].every(k => out[0][k] && out[1][k] && Math.abs(out[0][k][0] + out[1][k][0]) < 0.05 && Math.abs(out[0][k][1] - out[1][k][1]) < 0.05 && Math.abs(out[0][k][0]) > 1));
  await expect("and is turned the other way: 25 degrees and -25", turn(out[0].one[3], 25) < 1 && turn(out[1].one[3], -25) < 1);
  // A wall of crates with a doorway: rays meet the wall and pass through the doorway.
  const plan = facade.plan({ origin: [up[0] - 30, up[1], up[2]], headingDeg: 0, path: [[0, 0], [9 * W + 0.6, 0]], jointM: 0.03, clearanceM: 0.02, assets: { crate: src(M, box) }, runs: [{ pattern: ["crate"], openings: [{ name: "door", fromM: 3.6 * W, widthM: 1.8 * W, heightM: H }] }] });
  if (plan.state !== "planned") throw Error("facade: " + plan.reason); const e = setLayout.export(plan.spec, { anchor: Object.keys(plan.spec.anchors)[0] }); if (!e.ok) throw Error("facade export: " + JSON.stringify(e.reasons));
  const wall = await prefab.build({ ...e.spec, name: "proof wall " + Date.now() }); kits.push(wall); await sleep(400);
  const base = [up[0] - 30, up[1], up[2] + H / 2], rays = []; for (let i = 0; i < 18; i++) { const x = (i + 0.5) * W / 2; if (x > 9 * W) break; const h = await world.raycast([base[0] + x, base[1] - 3, base[2]], [base[0] + x, base[1] + 3, base[2]]); rays.push([r2(x / W), h.hit]); }
  const inDoor = rays.filter(([x]) => x > 3.7 && x < 5.3), inWall = rays.filter(([x]) => x > 0.3 && x < 3.3 || x > 5.8 && x < 8.5);
  log(JSON.stringify({ parts: Object.keys(wall.parts).length, rays }));
  await expect("the doorway lets rays through, the wall beside it does not", inDoor.length >= 2 && inDoor.every(([, h]) => !h) && inWall.length >= 6 && inWall.filter(([, h]) => h).length >= inWall.length - 1);
} finally { for (const k of kits) await k.delete({ includeRoot: true }).catch(() => {}); for (const e of made) await e.delete().catch(() => {}); } return true;`),

  game('a ray finds the hood, the roof and the street under it, and a cone let down on each stands where the ray met it', `${START}
try {
  const car = keep(await spawn.vehicle("dubsta", { inside: false, at: [home[0] + 6, home[1] + 3, home[2]] })); await sleep(900); await car.freeze(true);
  const cone = keep(await spawn.model("prop_am_roadcone_01a", { at: [home[0] + 6, home[1] + 12, home[2] + 2] })); await cone.freeze(true);
  const f = await spatial.axes(car), b = await spatial.box(car), low = async () => Math.min(...(await spatial.box(cone)).corners.map(c => c[2])), rows = [];
  for (const [name, l] of [["hood", [0, b.max[1] * 0.68, 0]], ["roof", [0, -0.3, 0]], ["street", [b.max[0] + 1.2, 0, 0]]]) {
    const q = f.toWorld(l), down = async () => await world.raycast([q[0], q[1], q[2] + 4], [q[0], q[1], q[2] - 4], { ignore: cone }), hit = await down();
    await cone.setPos([hit.pos[0], hit.pos[1], hit.pos[2] + 3]); await sleep(150); const above = await low() - hit.pos[2], r = await place.on(cone, name === "street" ? [q[0], q[1], q[2]] : car, name === "street" ? { settle: false } : { spot: l.slice(0, 2), settle: false }); await cone.freeze(true); await sleep(200);
    const at = await cone.pos(); rows.push({ name, z: r2(hit.pos[2]), car: hit.entity?.handle === car.handle, above: r2(above), gap: Math.round(1000 * (await low() - hit.pos[2])) / 1000, aside: r2(Math.hypot(at[0] - q[0], at[1] - q[1])), state: r.state }); }
  // The control: with the car gone the ray through its roof goes on to the street.
  const q = f.toWorld([0, -0.3, 0]); await cone.setPos([home[0], home[1] + 14, home[2] + 2]); await car.delete(); await sleep(400); const gone = await world.raycast([q[0], q[1], q[2] + 4], [q[0], q[1], q[2] - 4]);
  log(JSON.stringify(rows), "without the car", r2(gone.pos?.[2])); const [hood, roof, street] = rows;
  await expect("the ray meets the car at hood and roof, the street beside it, each at its own height", hood.car && roof.car && !street.car && roof.z > hood.z + 0.3 && hood.z > street.z + 0.4);
  await expect("before, the cone was metres above it; put on, it stands there", rows.every(r => r.above > 1 && Math.abs(r.gap) < 0.06 && r.aside < 0.3));
  await expect("without the car the same ray ends on the street", gone.hit && Math.abs(gone.pos[2] - street.z) < 0.5);
} ${END}`),
];
