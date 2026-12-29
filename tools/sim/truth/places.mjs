// Everyday scripts at real places of the map and with what stands there, for tools/check/check-sim-truth.mjs: the ground, the
// streets, buildings, water and people of the place are what an answer depends on. Same rules as everyday.mjs.
const s = (area, name, code) => ({ area, name: `at a place, ${name}`, code });
const GO = place => `const g = await me.goto(${JSON.stringify(place)}); await sleep(2500);`;
const HERE = 'const o = await me.pos();';
export const PLACES = [
  // ---- getting there and what is under the feet ----
  s('player', 'go to the airport', 'const r = await me.goto("Vice City International Airport"); return { surface: r.surface, pos: r.pos, state: r.state }'),
  s('player', 'go to the beach', 'const r = await me.goto("Vice City Beach"); return { surface: r.surface, pos: r.pos, state: r.state }'),
  s('player', 'go to a tavern', 'const r = await me.goto("Jacob\'s Tavern"); return { surface: r.surface, pos: r.pos, state: r.state }'),
  s('player', 'go to a speedway', 'const r = await me.goto("Boone Speedway"); return { surface: r.surface, pos: r.pos, state: r.state }'),
  s('player', 'go to an airfield', 'const r = await me.goto("Wild Hog Airfield runway"); return { surface: r.surface, pos: r.pos, state: r.state }'),
  s('player', 'go there and back', 'const a = await me.pos(); await me.goto("Vice City Beach"); const b = await me.goto("back"); return { state: b.state, home: await me.distance(a) < 3 }'),
  s('player', 'the names of a place', `${GO('Vice City Beach')} const w = await me.where(); return { pos: w.pos, areas: w.areas.length > 0, near: w.nearest?.distanceM < 400 }`),
  s('player', 'onto a roof', 'const r = await me.goto([-2337.4, -763.5], { arrive: "roof" }); return { surface: r.surface, pos: r.pos }'),
  s('ground', 'the footing at the beach', `${GO('Vice City Beach')} const f = await world.footing(); return { good: f.good, floor: f.floor?.z, water: f.inWater, way: f.way?.to }`),
  s('ground', 'the footing in a tavern', `${GO("Jacob's Tavern")} const f = await world.footing(); return { good: f.good, floor: f.floor?.z, inside: !!f.interior, way: f.way?.to }`),
  s('ground', 'am I inside a tavern', `${GO("Jacob's Tavern")} const i = await world.interior(); return { inside: i.inside, valid: i.interior?.valid, ready: i.interior?.ready }`),
  s('ground', 'the ground a street away', `${HERE} const g = await world.ground([o[0] + 60, o[1] + 40]); return { z: g.z, kind: g.kind, water: g.water }`),
  s('ground', 'the ground round about', `${HERE} const out = []; for (const [x, y] of [[-40, 0], [40, 0], [0, -40], [0, 40]]) out.push((await world.ground([o[0] + x, o[1] + y, o[2]], { near: o[2] })).z); return out.map(z => Math.abs(z - o[2]) < 12)`),
  s('ground', 'the runway is level', `${GO('H J Edwards Airport runway')} ${HERE} const a = await world.ground([o[0], o[1] + 5, o[2]]); return { z: a.z, kind: a.kind, water: a.water }`),
  s('ground', 'the layers of a terminal', `${GO('Vice City International Airport')} const s = await world.surfaces(me); return { some: s.layers.length > 1, roof: s.layers[0].kind, loaded: s.collisionLoaded }`),
  s('ground', 'water off the beach', `${GO('Vice City Beach')} ${HERE} let wet = 0; for (const d of [100, 250, 400]) for (const [x, y] of [[d, 0], [-d, 0], [0, d], [0, -d]]) if ((await world.ground([o[0] + x, o[1] + y])).water) wet++; return wet > 0`),
  s('ground', 'headroom in a tavern', `${GO("Jacob's Tavern")} ${HERE} const r = await world.raycast(o, [o[0], o[1], o[2] + 8]); return { hit: r.hit, up: r.distanceM }`),
  s('ground', 'is there a wall', `${GO("Jacob's Tavern")} ${HERE} let walls = 0; for (const [x, y] of [[40, 0], [-40, 0], [0, 40], [0, -40]]) if ((await world.raycast(o, [o[0] + x, o[1] + y, o[2]])).hit) walls++; return walls`),
  // ---- streets ----
  s('ground', 'the next street from the beach', `${GO('Vice City Beach')} const t = await world.street(); return { named: t.named, node: !!t.node, d: t.node?.distanceM }`),
  s('ground', 'the next street from the tavern', `${GO("Jacob's Tavern")} const t = await world.street(); return { named: t.named, on: t.onRoad, node: t.node?.pos }`),
  s('ground', 'the line of a street', `const t = await world.street(me, { lineM: 80 }); const l = t.line ?? []; return { n: l.length > 2, from: l[0], to: l.at(-1), heading: t.node?.headingDeg }`),
  s('ground', 'two places, two streets', `${HERE} const a = await world.street(me), b = await world.street([o[0] + 250, o[1] + 250, o[2]]); return { a: a.named, b: b.named, same: a.id === b.id }`),
  s('ground', 'a spot on a road', 'const r = await world.roadSpot({ minM: 100, maxM: 300 }); const t = await world.street(r.pos); return { d: r.distanceM > 90 && r.distanceM < 320, z: r.pos[2], on: t.node.distanceM < 8 }'),
  s('ground', 'a way round the corner', `${HERE} const w = await world.path(me, [o[0] + 60, o[1] + 50, o[2]]); return { walkable: w.walkable, bends: w.points.length > 2, state: w.state }`),
  s('ground', 'a way out of a tavern', `${GO("Jacob's Tavern")} const f = await world.footing(me, { way: true }); return { to: f.way?.to, some: f.way?.lengthM > 1 }`),
  // ---- doors, buildings, furniture ----
  s('ground', 'doors of a tavern', `${GO("Jacob's Tavern")} const d = await world.doors(me, { radius: 30 }); return { n: d.length, first: d[0] && { widthM: d[0].widthM, heightM: d[0].heightM, d: d[0].distanceM, open: d[0].open, locked: d[0].locked } }`),
  s('ground', 'doors at the corner', 'const d = await world.doors(me, { radius: 60 }); return { n: d.length, first: d[0] && { pos: d[0].pos, widthM: d[0].widthM, heightM: d[0].heightM, locked: d[0].locked } }'),
  s('ground', 'lock a door of a tavern', `${GO("Jacob's Tavern")} const d = await world.door(me, { radius: 30 }); const l = await d.lock(); const st = await d.state(); await d.unlock(); return { l: l.state, locked: st.locked }`),
  s('ground', 'windows and doorways of a tavern', `${GO("Jacob's Tavern")} const w = await world.openings(me, { radius: 25 }); return { some: w.openings.length > 0, filed: w.filed > 0, first: w.openings[0]?.kind }`),
  s('ground', 'where to sit', `${GO("Jacob's Tavern")} await sleep(2000); const a = await world.activity(); return { free: a.free.length > 0, state: a.state }`),
  s('ground', 'sit somebody down there', `${GO("Jacob's Tavern")} await sleep(1500); const s = await world.staff(me, { doing: "sit", count: 2 }); const r = { state: s.state, n: s.placed.length }; await s.clear(); return r`),
  s('ground', 'what a venue is', `${GO("Jacob's Tavern")} const v = await world.venue(); return { kind: v.kind, activities: Object.keys(v.activities).length > 0, people: v.people.length > 0 }`),
  s('ground', 'cover at the airport', `${GO('Vice City International Airport')} const c = await world.cover(); return { some: c.spots.length > 0, state: c.state }`),
  // ---- who and what is about ----
  s('ground', 'cars on the street', 'const v = await world.vehicles(120); return { some: v.length > 0, first: v[0] && { d: v[0].seen.distanceM < 120, health: v[0].seen.health } }'),
  s('ground', 'people at the beach', `${GO('Vice City Beach')} await sleep(3000); const p = await world.peds(80); return { some: p.length > 0, alive: p.every(x => x.seen.health > 0) }`),
  s('ground', 'things about by kind', 'const w = await world.scan({ radius: 40, kinds: ["object"] }); return { some: (w.objects ?? []).length > 0, first: typeof (w.objects ?? [])[0]?.seen?.distanceM }'),
  // ---- doing something there ----
  s('people', 'walk on the beach', `${GO('Vice City Beach')} const p = await spawn.ped("businessman"); const a = await p.pos(); const r = await p.goTo([a[0] + 8, a[1], a[2]], { seconds: 20 }); return { state: r.state, up: Math.abs((await p.pos())[2] - a[2]) < 3 }`),
  s('people', 'walk round the corner', `${HERE} const p = await spawn.ped("businessman"); const r = await p.goTo([o[0] + 30, o[1] + 6, o[2]], { seconds: 35 }); return { state: r.state, d: await p.distance([o[0] + 30, o[1] + 6, o[2]]) }`),
  s('people', 'follow me across the street', `${HERE} const p = await spawn.ped("businessman"); await p.follow(me); await me.teleport([o[0] + 18, o[1]]); await sleep(9000); return { near: await p.distance(me) < 8, doing: await p.doing() }`),
  s('people', 'two talk at the beach', `${GO('Vice City Beach')} const two = await spawn.peds("businessman", 2, { spacing: 1.2 }); const [a, b] = two.members; await a.face(b); await b.face(a); await sleep(1500); return { apart: await a.distance(b), z: Math.abs((await a.pos())[2] - (await me.pos())[2]) < 1.5 }`),
  s('vehicles', 'a car stands on the beach road', `${GO('Vice City Beach')} const t = await world.roadSpot({ minM: 20, maxM: 300 }); const c = await spawn.vehicle("sultan", { at: t.pos, inside: false }); await sleep(1500); const p = await c.pos(); return { d: Math.hypot(p[0] - t.pos[0], p[1] - t.pos[1]) < 4, up: Math.abs(p[2] - t.pos[2]) < 1.5, h: await c.health() }`),
  s('vehicles', 'drive off along the street', `const t = await world.street(me, { lineM: 80 }); const c = await spawn.vehicle("sultan", { at: t.node.pos, inside: false }); await c.setHeading(t.node.headingDeg); const p = await spawn.ped("businessman"); await c.put(p, "driver"); await p.drive(c, { speedKmh: 40 }); await sleep(6000); return { moved: await c.distance(t.node.pos) > 15, kmh: await c.speed(), on: (await world.street(c)).node.distanceM < 12 }`),
  s('vehicles', 'a boat floats', `await me.teleport([-3020, -4300, 1], { layer: "water" }).catch(() => {}); const b = await spawn.vehicle("dinghy", { inside: true }); await sleep(2500); return { z: Math.abs((await b.pos())[2]) < 2, seat: await me.seat() }`),
  s('vehicles', 'a plane on the runway', `${GO('H J Edwards Airport runway')} const v = await spawn.vehicle("nimbus", { inside: false }); await sleep(1500); return { up: Math.abs((await v.pos())[2] - (await me.pos())[2]) < 5, type: await v.type(), speed: await v.speed() }`),
  s('making', 'a crate on the beach', `${GO('Vice City Beach')} ${HERE} const b = await spawn.model("prop_am_con_crate_01a", { at: [o[0] + 4, o[1], o[2]] }); const r = await place.settle(b); return { state: r.state, z: Math.abs((await b.pos())[2] - o[2]) < 3 }`),
  s('making', 'a row of cones on the street', `const t = await world.street(me, { lineM: 40 }); const out = []; for (const p of t.line.slice(0, 4)) out.push(await spawn.model("prop_am_roadcone_01a", { at: p })); await sleep(500); return { n: out.length, up: (await Promise.all(out.map(c => c.pos()))).every((q, i) => Math.abs(q[2] - t.line[i][2]) < 1.5) }`),
  s('screen', 'mark the airport', 'const [a] = await facts.places({ query: "Vice City International Airport" }); const m = await hud.mark([a.x, a.y, a.z]); const u = await hud.unmark(m); return { m: typeof m, u }'),
  s('screen', 'look at a building', `${HERE} const r = await cam.lookAt([o[0] + 30, o[1], o[2] + 6], { distance: 15 }); const st = await cam.status(); await cam.release(); return { state: r.state, st: st.rendering }`),
];
