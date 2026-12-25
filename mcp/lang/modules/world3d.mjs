// The world in three dimensions, and answers that say what limited them.
//
// "The ground" is not one height per (x, y): a roof, a floor inside an interior and the street can lie over the same
// point. world.surfaces lists them; me.teleport and me.goto land on the one meant (a height hint, or a layer by
// name) and say which they chose. A landing is good only once the game showed it holds: the addon waits for the
// collision (and an interior) to load, then watches for a fall. Discovery (world.scan, world.pools) reports every
// default, clamp and cap it applied, and an invalid argument is an error, never a different query.
import { interiorHash } from '../../knowledge/name-hash.mjs';
export const api = [
  { name: 'world.street', sig: 'world.street(where = me, { lineM }?)',
    returns: '{ pos, id, named, crossingId?, onRoad, node: { pos, headingDeg, distanceM } | null, lateralM, line?: [[x, y, z], ...] }',
    tags: ['street', 'road', 'on this street', 'this street', 'this road', 'traffic', 'cars on the street', 'carriageway', 'road node', 'street name'],
    summary: 'The road a place is on, from the game\'s road data. id is the street\'s name as the game gives it (a hash, not text: there is no readable street name on this build); two places are on the same street when their ids are equal, and named is false where there is no street (a field, a track infield). onRoad says the point is on the carriageway; node is the nearest road node with the road\'s direction there, lateralM how far the point lies from the road line through it. With lineM the street is followed that far both ways through its road nodes and returned as line (bends included; it ends where the street does). world.vehicles(radius, { street: true }) keeps the vehicles within marginM of that line (on the carriageway or parked at the kerb; a lot beside the street does not count, raise marginM to take those in; a car on a crossing street counts only at the junction). It throws where the player is on no street. Cars come and go: a result is the street at that moment.',
    example: 'await me.teleport([-2548.4, -3213.3]); await sleep(4000); const st = await world.street(); const cars = await world.vehicles(150, { street: true }); for (const c of cars) await c.paint("hot pink"); return { street: st.id, painted: cars.length }' },
  { name: 'me.teleport', sig: 'me.teleport([x, y, z?], { layer = "auto", near, exact = false, air = false, watchMs = 2000, holdMs = 3000, rollback = true, minRoom = 2500 } = {})',
    returns: '{ pos, surface: { z, kind, material, interior, headroomM }, chosenBy, surfaces: { count, layers: [{ z, kind }] }, collision, watch: { ms, droppedM }, outcome: "landed", timings: { tookMs, findMs, interiorMs, streetMs, holdMs, watchMs }, drawnRoom?: { start, left, lowest }, streetZ?, interior?, water? } | air: { pos, air: true, outcome: "placed in the air" | "placed", aboveSurfaceM, surfaceBelow: { z, water }, collision, rolledBack: false }',
    tags: ['player', 'teleport', 'coordinates', 'roof', 'floor', 'street', 'inside', 'interior', 'fall', 'height'],
    summary: 'Go to coordinates (metres, world frame; a vehicle you are in comes along). Over one (x, y) there can be several walkable layers (a roof, a floor inside an interior, the street): the engine probes them all and lands on one. With z (or near: z) it picks the layer nearest that height; without, the street: the open ground when nothing one can stand on lies under the top layer, else the layer at the height of the street around the point (streetZ, measured from the surfaces in rings 15 to 120 m out; where that has not loaded yet it waits for it, streetMs, and warns if it never came). layer picks by name instead: "ground" / "street", "inside" (a floor of an interior: the interior is pinned and waited for), "roof" / "top", "water", "nearest". exact: true puts you at [x, y, z] itself. Either way you are held until the game has loaded the collision there (or a probe finds the floor), then released and watched (unless air: true; it ends once you have stood still on a floor for 0.5 s, at most watchMs): if you sink more than 3 m it throws "fell ... ended at [...]" and takes you back to where you started (held there until that has loaded too; rollback: false leaves you where you fell). The result names the surface chosen and every layer found, and timings says where the time went (findMs, interiorMs, holdMs, watchMs). air: true puts you at [x, y, z] in the air on purpose (a drop, a skydive, a fixed test point): held only until the world around has loaded, then released, not watched and not rolled back; the answer says outcome "placed in the air" and aboveSurfaceM, the height above the surface (or water) under it. After placing you the gameplay camera is put behind you, level (camera says so). A floor blocked right over the point (a pillar, a desk) is landed on up to 5 m to the side (surface.standAt, chosenBy says so). A layer that is not there throws with the layers that are. The game keeps what it draws in a store of 25,000 places and ends itself when that is full: with fewer than minRoom left on the way it throws and takes you back; drawnRoom says how many were left.',
    example: 'const r = await me.teleport([-2337.4, -763.5], { layer: "street" }); return [r.surface.kind, r.pos, r.surfaces.layers]' },
  { name: 'me.goto', sig: 'me.goto(place | [x, y, z] | entity, { arrive = "auto", exact = false } = {})', returns: '{ place, kind, pos, surface, surfaceZ, chosenBy, surfaces, arrivedBy, layers }',
    tags: ['player', 'teleport', 'place', 'go', 'travel', 'interior', 'entrance', 'inside', 'roof', 'street'],
    summary: 'Teleport to a named place: a map location, an interior or an area (coordinates or an entity work too: beside it). Where it lands (arrive "auto"): the record\'s entrance when the knowledge base has one (outside a door, at its floor height; arrivedBy says so and whether it is an estimate), else its inside point, else (no entrance known, only its map label) the street under the label, saying so; an interior record\'s position is used as a height hint, so the surface nearest that height is chosen (not the roof above it); an interior record with no points lands on a floor inside it (the interior is pinned and loaded first), falling back to the nearest surface. arrive: "auto", "entrance", "inside", "street" / "ground", "roof", "nearest". The result says which surface it chose (surface: "interior" | "ground" | "roof" | "level" | "water"), at what height, and how many layers there were. A place record\'s point is usually an interior\'s anchor, not a door: check surface, and use arrive to choose. A name that fits several places about equally is an error that lists them. arrivalOffM: how far the arrival point lies from the place\'s own point; over 100 m the answer is "partial" with a warning (an entrance of something else with the same name, perhaps). camera: the game\'s camera is put behind you, level, after a teleport.',
    example: 'const r = await me.goto("VCIA Central Terminal"); return [r.surface, r.surfaceZ, r.layers]' },
  { name: 'world.surfaces', sig: 'world.surfaces([x, y, z?], { near, load = false, waitMs = 3000, top = 800, bottom = -200, visit = false } = {})',
    returns: '{ layers: [{ z, kind, standable, headroomM, material, interior, interiorReady, normal }] top first, count, interiors: [{ id, ready, anchor, nameHash }], collisionLoaded, nearestToHint?, waterZ?, probe: { probes, capped }, state, warnings }',
    tags: ['world', 'ground', 'floor', 'roof', 'street', 'layers', 'height', 'surface', 'interior', 'storey', 'level'],
    summary: 'Every walkable layer over (x, y), top first, in metres: what a probe straight down meets, probed again under each hit. kind: "ground" (the top layer, open to the sky, with nothing one can stand on under it: street, grass), "roof" (the top layer with something to stand on under it), "interior" (a covered layer inside an interior\'s bounds), "level" (a covered layer outside any interior: under a bridge, a deck, a canopy), "water", "vehicle". The game\'s interior bounds are boxes that also cover roofs and the street beside a building, so interior on a covered layer means "inside those bounds", not "indoors". street: { z, samples, withinM }, the street height around the point; streetLayer: the index the street means here (streetChosenBy says why). headroomM: free height above it (4 = at least 4); standable: at least 1.7 m of room and not under water; a layer blocked right over the point but with room on the same floor up to 5 m away is standable there (standAt: [x, y], besideM). z (or near) is a height hint: nearestToHint is the index of the layer nearest it. Collision exists only where the world has loaded, and an interior\'s floors only once it is loaded: state "partial" and the warnings say so; load: true asks for the collision, pins the interiors met and waits (at most waitMs) before answering; this works near the player only: the game streams the world in around the player. visit: true works anywhere: the player (and the vehicle they are in) is taken to the point held frozen (at its z, or 200 m up), the layers are read once the world there has loaded, and the player is brought back, held at home until it has loaded, with the camera angle restored; the answer has visited { at, heldMs, collisionLoaded }, back { pos, offM } and camera, and the first warning says it moved the player.',
    example: 'const s = await world.surfaces([-2337.4, -763.5, 10.1], { load: true }); return s.layers.map(l => l.kind + " " + l.z)' },
  { name: 'world.raycast', sig: 'world.raycast(from, to, { flags = "all", ignore, solid = false, load = false, waitMs = 3000 } = {})', returns: '{ hit, pos?, normal?, distanceM?, entity?: Entity, entityKind?, material?, collisionLoaded }',
    tags: ['world', 'raycast', 'probe', 'line of sight', 'los', 'hit', 'shape test', 'trace', 'material'],
    summary: 'One line probe from one point to another (positions [x, y, z], entities or place names; metres, world frame, at most 3000 m long): the first thing it hits, where, the surface normal there, the entity hit (as an Entity) and the material hash. flags: what can stop it: "map", "vehicles", "peds", "objects", "glass", "all", combined with commas, or the game\'s number. ignore: an entity the line passes through (the player, for a probe from their eyes). It is a line of sight: panes and what one can see through do not stop it; solid: true stops it at everything a body would bump into. Vehicles stop it only within some 15 m of the player and people within some 25 m, whatever the flags: further off the game leaves them out (props and the map are there), so look those up with world.vehicles or world.pools. A miss where the world has not loaded means nothing: collisionLoaded says. Where collision has not loaded a miss means little (collisionLoaded false, and a warning): { load: true } first asks for the collision at both ends and waits for it (loadedFirst says whether it came).',
    example: 'const p = await me.pos(); return await world.raycast([p[0], p[1], p[2] + 50], [p[0], p[1], p[2] - 50], { flags: "map" })' },
  { name: 'world.interior', sig: 'world.interior(where = me, { load = false, waitMs = 3000 } = {})', returns: '{ inside, interior: { id, valid, ready, anchor, nameHash, name? } | null, pos }',
    tags: ['world', 'interior', 'inside', 'building', 'room', 'loaded'],
    summary: 'The interior at a position ([x, y, z], an entity, or a place name), whether it is loaded (ready: its floors and walls exist), its anchor point and name (from the knowledge base by its name hash, when known). load: true pins it in memory and waits until it is ready (at most waitMs). An interior that is not ready has no floor yet: standing in it means falling through.',
    example: 'return await world.interior(me)' },
  { name: 'world.listBlips', sig: 'world.listBlips()', returns: '{ blips: [{ blip, list, pos, attachedToEntity, entity: null, sprite, location }], count, lists, warnings }',
    tags: ['world', 'blip', 'blips', 'map', 'radar', 'marker', 'waypoint', 'destination', 'list'],
    summary: 'The blips the radar holds, as the game\'s own lists give them (the player\'s, the destination, and six more lists), each with its id, position (metres) and whether it follows an entity. sprite is the hash of its icon, read from the blip itself (null: it has none of its own). No native names the entity a blip follows, so entity is null; blips outside the radar\'s lists (Auteur\'s own world.blips.add ones among them) are not listed by the game.',
    example: 'const b = await world.listBlips(); return b.blips.map(x => [x.list, x.pos])' },
  { name: 'world.scan', sig: 'world.scan({ radius = 150, hops = 1, max = 256, kinds = "all", pools, extra, as } = {})',
    returns: '{ me, vehicles: Vehicle[], peds: Ped[], objects: Entity[] nearest first, each with .seen = { pos, distanceM, model, speedKmh, health, heading, dead?, occupied / driver | inVehicle }; coverage: { complete, truncated, sources, unavailable }; limits: { radius, hops, max: { asked, applied }, defaults, clamped }; counts: { found, returned }; warnings }',
    tags: ['world', 'nearby', 'around', 'perception', 'see', 'everyone', 'every car', 'traffic'],
    summary: 'Everything around a point (the player, or center) in one request: what Auteur made, the seats of your vehicle, the AI\'s nearby lists (widened by the lists of the peds found: hops) and, in the game, the engine\'s pools. radius in metres, 3D; 0 means no limit. Nothing is cut silently: limits says each limit as asked and as applied (hops at most 3, max at most 2048 per kind) and every default used; counts.found is how many matched before max; coverage.complete is true only when the pools were walked whole and nothing was clamped or cut. kinds: "all" | "peds" | "vehicles" | "objects" (anything else is an error). extra: more natives per entity ([NAME, "$e", ...args], answers in .seen.extra; only near the player, from the AI lists).',
    example: 'const w = await world.scan({ radius: 120 }); log(w.coverage.complete, w.limits.clamped); return w.vehicles.map(v => [v.label, v.seen.distanceM])' },
  { name: 'world.pools', sig: 'world.pools({ kinds = "all", radius = 250, limit = 128, center, minDistance, models, alive, mission } = {})',
    returns: '{ supported, source, peds: Ped[], vehicles: Vehicle[], objects: Entity[] nearest first; counts (returned), matched, live, truncated, complete, query: { radius, limit, asked, defaults, clamped, ... }, stats, warnings }',
    tags: ['world', 'pool', 'pools', 'all', 'every', 'entities', 'whole map', 'everyone', 'far', 'everything'],
    summary: 'The peds, vehicles and objects the engine itself holds, read from its entity pools, nearest first. The defaults are a 250 m radius (3D, from center or the player) and 128 per kind; radius: 0 is the whole pool, limit at most 2048 per kind. Filters run in the game: kinds ("all" | "peds" | "vehicles" | "objects"; anything else is an error), models (names or 0x keys), minDistance (with radius: a distance band), alive (true / false), mission (true: mission entities; false: ambient). The answer says what limited it: matched (how many fit before the limit), live (how many the pool holds), truncated, complete, query.defaults and query.clamped. Only the local player is marked isPlayer: a remote player of a multiplayer mod is not in the engine\'s player slots. An addon build with no pool walker for this game answers supported: false and what world.scan reaches, with its own limits.',
    example: 'const w = await world.pools({ kinds: "peds", radius: 0, limit: 512, alive: true }); return [w.counts.peds, w.matched.peds, w.live.peds, w.complete]' },
  { name: 'world.ground', sig: 'world.ground(where, { layer = "auto", near, load = false, waitMs = 3000, visit = false } = {})', returns: '{ pos: [x, y, z], z, kind, water, chosenBy, layers: [{ z, kind }], collisionLoaded, state }',
    tags: ['world', 'ground', 'height', 'z', 'floor', 'surface'],
    summary: 'The height to stand at over a point ([x, y, z?], an entity or a place name; metres): the walkable layer nearest the point\'s own height when it has one (or near), else the street (as me.teleport picks it); layer picks one by name as me.teleport does. z is the surface itself (a ped stands 1 m above it). layers lists every layer found, top first. Where the collision has not loaded, state is "partial" and the warnings say so: world.ground(pos, { load: true }) asks for it and waits (waitMs, default 3000). The world streams in around the player, so a point far from the player may not load at all: me.teleport goes there and waits for it. Far from the player the world has not loaded: { visit: true } takes the player there held and back, as world.surfaces does.',
    example: 'const g = await world.ground([-2337.4, -763.5], { layer: "roof", visit: true }); return [g.z, g.kind, g.layers]' },
];

// Simulator sites (tools/sim/sim.cpp ground model): the VCIA terminal (street 5, interior 7001 floor 10.1, roof 31,
// collision streaming in 700 ms after it is asked for), Transport Security (interior 7002 floor 4.7 under a roof at
// 12.5), and a deck at (3500, 3500) z 20 that a ped falls through 0.6 s after standing on it.
export const checks = [
  { name: 'game: world.street: no street on a track infield, a named street with its road node in a town, and the street filter keeps the cars along it', in: ['game'], changes: true,
    code: `const home = await me.pos(); const out = {}; const made = [];
try {
  await me.goto("Boone Speedway"); await sleep(3000);
  out.infield = await world.street(); let refused = ""; try { await world.vehicles(60, { street: true }); } catch (e) { refused = e.message; } out.refused = refused.slice(0, 120);
  await me.teleport([-2548.4, -3213.3]); await sleep(6000);
  out.here = await world.street(); const lined = await world.street(me, { lineM: 120 }); out.line = lined.line.length; out.lineLat = lined.lateralM;
  // Cars of its own: three along this street (heading 265) and one well beside it. There may be no traffic.
  const at = await me.pos(), car = async (x, y) => { const v = await spawn.vehicle("sultan", { inside: false, keepPrevious: true, at: [x, y, at[2] + 0.3], heading: 265.3 }); made.push(v); return v; };
  const mine = [await car(-2538.3, -3206.1), await car(-2526.3, -3205.1), await car(-2560.3, -3207.9)], aside = await car(-2541, -3228); await sleep(1500);
  const all = await world.vehicles(150), cars = await world.vehicles(150, { street: true });
  out.n = [cars.length, all.length]; out.far = Math.max(...cars.map(c => c.seen.street.lateralM)); out.same = cars.every(c => c.seen.street.id === out.here.id);
  out.onRoadKept = mine.map(v => cars.some(c => c.handle === v.handle)); out.asideDropped = all.some(c => c.handle === aside.handle) && !cars.some(c => c.handle === aside.handle);
} finally { for (const v of made) await v.delete().catch(() => {}); for (let i = 0; i < 4; i++) { try { await me.teleport(home); break; } catch (e) { await sleep(3000); } } }
log(out);
return out.infield.named === false && out.infield.node === null && /not on or beside a named street/.test(out.refused)
  && out.here.named === true && /^0x[0-9A-F]{8}$/.test(out.here.id) && out.here.node && out.here.node.distanceM < 15 && out.here.lateralM < 12
  && out.here.node.headingDeg > 250 && out.here.node.headingDeg < 285
  && out.line >= 6 && out.lineLat < 12 && out.onRoadKept.every(Boolean) && out.asideDropped
  && out.n[0] >= 3 && out.n[0] < out.n[1] && out.far <= 12 && out.same;` },
  { name: 'the street under a roof is the street, the roof the roof', in: ['sim'], changes: true,
    code: 'const start = await me.pos(); const st = await me.teleport([-2337.4, -763.5], { layer: "street" }); const bare = await me.teleport([-2337.4, -763.5]); const roof = await me.teleport([-2337.4, -763.5], { layer: "roof" }); await me.teleport(start, { exact: true }); log(st.surface.kind, st.pos[2], st.chosenBy, bare.surface.kind, roof.surface.kind, roof.pos[2], st.surfaces.count); return /street height/.test(st.chosenBy) && Math.abs(st.streetZ - 5) < 0.5 && Math.abs(st.pos[2] - 6) < 1.5 && Math.abs(bare.pos[2] - 6) < 1.5 && roof.surface.kind === "roof" && Math.abs(roof.pos[2] - 32) < 1.5 && st.surfaces.count >= 2' },
  { name: 'a height hint picks the floor nearest it', in: ['sim'], changes: true,
    code: 'const start = await me.pos(); const r = await me.teleport([-2337.4, -763.5, 10.1]); await me.teleport(start, { exact: true }); log(r.surface.kind, r.pos[2], r.chosenBy, JSON.stringify(r.surfaces.layers)); return r.surface.kind === "interior" && Math.abs(r.pos[2] - 11.1) < 1.5 && r.surfaces.count === 3 && /nearest/.test(r.chosenBy)' },
  { name: 'goto keeps the place height and says the surface', in: ['sim'], changes: true,
    code: 'const start = await me.pos(); const a = await me.goto("VCIA Central Terminal"); const i = await me.goto("VCIA Central Terminal", { arrive: "inside" }); const b = await me.goto("Transport Security"); await me.teleport(start, { exact: true }); log(a.surface, a.surfaceZ, a.arrivedBy, "|", i.surface, i.surfaceZ, i.arrivedBy, "|", b.surface, b.surfaceZ, b.chosenBy); return /entrance/.test(a.arrivedBy) && a.surface !== "roof" && i.surface === "interior" && Math.abs(i.surfaceZ - 10.1) < 0.5 && i.layers.length >= 2 && b.surface === "interior" && Math.abs(b.surfaceZ - 4.7) < 0.5' },
  { name: 'a fall after landing is reported, not verified', in: ['sim'], changes: true,
    code: 'const start = await me.pos(); let exactWhy = "", layeredWhy = ""; try { await me.teleport([3500, 3500, 21], { exact: true }) } catch (e) { exactWhy = e.message } try { await me.teleport([3500, 3500, 20]) } catch (e) { layeredWhy = e.message } const street = await me.teleport([3500, 3500]); await me.teleport(start, { exact: true }); const back = await me.distance(start); log(exactWhy.slice(0, 120), "|", layeredWhy.slice(0, 120)); return /fell/.test(exactWhy) && /ended at/.test(exactWhy) && /fell/.test(layeredWhy) && Math.abs(street.pos[2] - 6) < 1.5 && street.surfaces.count === 2 && back < 5' },
  { name: 'air: placed in the air on purpose, not watched, and the fell error names it', in: ['sim'], changes: true,
    code: 'const start = await me.pos(); const r = await me.teleport([start[0], start[1], start[2] + 60], { air: true }); let why = ""; try { await me.teleport([start[0], start[1], start[2] + 60], { exact: true }) } catch (e) { why = e.message } await me.teleport(start, { exact: true }); log(r.outcome, r.aboveSurfaceM, r.state, why.slice(-120)); return r.outcome === "placed in the air" && Math.abs(r.aboveSurfaceM - 60) < 2 && r.rolledBack === false && r.watch === null && /air: true/.test(why)' },
  { name: 'load: true is read by ground and raycast, and a teleport puts the camera behind', in: ['sim'], changes: true,
    code: 'const start = await me.pos(); await sleep(5600); const g = await world.ground([-2337.4, -763.5], { load: true }); const ray = await world.raycast([-2337.4, -763.5, 100], [-2337.4, -763.5, -10], { flags: "map", load: true }); const t = await me.teleport([start[0] + 3, start[1], start[2]]); await me.teleport(start, { exact: true }); log(g.z, g.collisionLoaded, ray.loadedFirst, ray.hit, t.camera); return g.collisionLoaded === true && g.z === 5 && ray.loadedFirst === true && ray.hit && /behind/.test(t.camera || "")' },
  { name: 'visit reads the layers far away and brings the player back where they were', in: ['sim'], changes: true,
    code: 'const start = await me.pos(); await sleep(5600); const cold = await world.surfaces([-2337.4, -763.5]); const s = await world.surfaces([-2337.4, -763.5], { visit: true }); const after = await me.pos(); const d = Math.hypot(after[0] - start[0], after[1] - start[1], after[2] - start[2]); log(cold.layers.length, s.layers.map(l => l.kind + "@" + l.z).join(" "), s.state, d.toFixed(2), s.camera, s.warnings[0]); return s.layers.length === 3 && s.state === "verified" && d < 0.3 && s.visited && s.back.offM < 0.3 && /visited/.test(s.warnings[0])' },
  { name: 'an exact teleport waits for the world to load', in: ['sim'], changes: true,
    code: 'const start = await me.pos(); await sleep(5600); const r = await me.teleport([-2337.4, -763.5, 32], { exact: true }); const after = await me.pos(); await me.teleport(start, { exact: true }); log(r.collision, r.watch.droppedM, after[2]); return r.outcome === "landed" && r.collision !== "unconfirmed" && after[2] > 30' },
  { name: 'surfaces, raycast and interior read the layers', in: ['sim'],
    code: 'const s = await world.surfaces([-2337.4, -763.5, 10.1], { load: true }); const ray = await world.raycast([-2337.4, -763.5, 100], [-2337.4, -763.5, -10], { flags: "map" }); const inside = await world.interior([-2337.4, -763.5, 11]); const out = await world.interior([-2000, -500, 6]); log(s.layers.map(l => l.kind + "@" + l.z).join(" "), ray.pos, ray.material, inside.interior && inside.interior.id); return s.layers.map(l => l.kind).join(",") === "roof,interior,level" && s.streetLayer === 2 && s.street.z === 5 && s.nearestToHint === 1 && ray.hit && Math.abs(ray.pos[2] - 31) < 0.1 && ray.normal[2] > 0.9 && !!ray.material && inside.inside && inside.interior.ready && !out.inside' },
  { name: 'a clamp is never hidden and a bad argument is an error', in: ['sim'],
    code: 'const w = await world.scan({ radius: 20000, max: 5000 }); const p = await world.pools({ radius: 0, limit: 5000 }); let a = "", b = ""; try { await world.pools({ kinds: "ped" }) } catch (e) { a = e.message } try { await world.scan({ kinds: "ped" }) } catch (e) { b = e.message } log(JSON.stringify(w.limits.clamped), JSON.stringify(p.query.clamped), a.slice(0, 80)); return w.limits.clamped.length > 0 && w.coverage.complete === false && p.query.clamped.length > 0 && p.complete === false && /kinds/.test(a) && /kinds/.test(b) && w.limits.radius.applied === 20000' },
  { name: 'pools filter by model and report matched against returned', in: ['sim'], changes: true,
    code: 'const car = await spawn.vehicle("emerus", { inside: false }); const car2 = await spawn.vehicle("emerus", { inside: false, keepPrevious: true }); const all = await world.pools({ kinds: "vehicles", radius: 0, limit: 1 }); const mine = await world.pools({ kinds: "vehicles", radius: 0, models: ["emerus"], alive: true }); await car.delete(); await car2.delete(); log(all.matched.vehicles, all.counts.vehicles, all.truncated, mine.counts.vehicles); return all.counts.vehicles === 1 && all.matched.vehicles > 1 && all.truncated === true && mine.counts.vehicles >= 1 && mine.vehicles.every(v => /emerus/i.test(v.label || "")) && mine.query.alive === true' },
  { name: 'ground names its layer', in: ['sim'],
    code: 'const g = await world.ground([-2337.4, -763.5], { load: true }); const r = await world.ground([-2337.4, -763.5], { layer: "roof" }); const h = await world.ground([-2337.4, -763.5, 10.1], { load: true }); log(g.z, g.streetZ, r.z, h.kind, g.layers.length); return g.z === 5 && g.streetZ === 5 && r.z === 31 && h.kind === "interior" && g.layers.length === 3' },
  { name: 'blips are listed with their position', in: ['sim'], changes: true,
    code: 'const p = await me.pos(); const b = await world.blips.add({ pos: [p[0] + 20, p[1], p[2]] }); const id = b.value && (b.value.blipId ?? b.value.blip ?? b.value.id); const l = await world.listBlips(); await world.blips.remove(id); log(id, l.count, JSON.stringify(l.blips[0])); return l.count >= 1 && l.blips.some(x => Math.abs(x.pos[0] - (p[0] + 20)) < 0.5) && l.warnings.some(w => /sprite/.test(w))' },

  // The game: each check logs what it read, so its result says which assumption held.
  { name: 'game: a downward probe finds the floor under the player', in: ['game'],
    code: 'const p = await me.pos(); const r = await world.raycast(p, [p[0], p[1], p[2] - 30], { flags: "map", ignore: me }); const above = await world.raycast([p[0], p[1], p[2] + 30], [p[0], p[1], p[2] - 30], { flags: "map", ignore: me }); const s = await world.surfaces(p); log("from above", JSON.stringify(above)); log("probe", JSON.stringify(r)); log("layers", JSON.stringify(s.layers), s.state, JSON.stringify(s.probe)); return r.hit === true && Math.abs(r.pos[2] - (p[2] - 1)) < 1.6 && r.normal[2] > 0.7 && Math.abs(r.distanceM - (p[2] - r.pos[2])) < 0.05 && above.hit && Math.abs(above.distanceM - (p[2] + 30 - above.pos[2])) < 0.05 && s.count >= 1 && s.layers.some(l => Math.abs(l.z - r.pos[2]) < 0.5)' },
  { name: 'game: a probe names the thing it meets and what that is made of, and passes it when told to', in: ['game'], changes: true,
    code: `const p = await me.pos(), at = [p[0] + 4, p[1] + 2, p[2]], from = [at[0], at[1], at[2] + 4], to = [at[0], at[1], at[2] - 3];
      const bare = await world.raycast(from, to, { flags: "all" }), crate = await spawn.model("prop_am_con_crate_01a", { at }); await crate.freeze(true); await sleep(300);
      try {
        const r = await world.raycast(from, to, { flags: "all" }), past = await world.raycast(from, to, { flags: "all", ignore: crate }), map = await world.raycast(from, to, { flags: "map" });
        log(bare, r, past, map);
        await expect("the ground is met, with its material and no entity", bare.hit && !bare.entity && /^0x[0-9A-F]+$/i.test(bare.material || ""));
        await expect("the crate is met above it, named by its handle", r.hit && r.entity?.handle === crate.handle && r.pos[2] > bare.pos[2] + 0.2);
        await expect("its material is another one than the ground's", /^0x[0-9A-F]+$/i.test(r.material || "") && r.material !== bare.material);
        await expect("told to ignore it, or to look for the map only, the ground is met again", [past, map].every(x => x.hit && !x.entity && Math.abs(x.pos[2] - bare.pos[2]) < 0.05 && x.material === bare.material));
        return true;
      } finally { await crate.delete(); }` },
  { name: 'game: interior natives at the VCIA terminal', in: ['game'],
    code: 'const before = await world.interior([-2337.4, -763.5, 11.1]); const after = await world.interior([-2337.4, -763.5, 11.1], { load: true, waitMs: 8000 }); const s = await world.surfaces([-2337.4, -763.5, 10.1], { load: true, waitMs: 8000 }); log("before", JSON.stringify(before.interior), "after", JSON.stringify(after.interior)); log("layers", JSON.stringify(s.layers), JSON.stringify(s.interiors), s.collisionLoaded, s.warnings.join("; ")); return after.inside && after.interior.ready && s.count >= 2' },
  { name: 'game: VCIA Central Terminal lands inside, not on the roof', in: ['game'], changes: true,
    code: 'const start = await me.pos(); const r = await me.goto("VCIA Central Terminal"); await sleep(2500); const there = await me.pos(); const i = await me.goto("VCIA Central Terminal", { arrive: "inside" }); await sleep(2500); const thereIn = await me.pos(); const inside = await world.interior(me); log(JSON.stringify({ surface: r.surface, z: r.surfaceZ, by: r.chosenBy, arrivedBy: r.arrivedBy, layers: r.layers, there })); log(JSON.stringify({ surface: i.surface, z: i.surfaceZ, by: i.chosenBy, layers: i.layers, thereIn, interior: inside.interior })); await me.teleport(start, { exact: true }); return r.surface !== "roof" && /entrance/.test(r.arrivedBy) && Math.abs(there[2] - (r.surfaceZ + 1)) < 2.5 && i.surface !== "roof" && Math.abs(thereIn[2] - (i.surfaceZ + 1)) < 2.5 && inside.inside' },
  { name: 'game: Transport Security lands on a floor and stays', in: ['game'], changes: true,
    code: 'const start = await me.pos(); const r = await me.goto("Transport Security"); await sleep(3000); const there = await me.pos(); log(JSON.stringify({ surface: r.surface, z: r.surfaceZ, by: r.chosenBy, layers: r.layers, collision: r.collision, watch: r.watch, there })); await me.teleport(start, { exact: true }); return r.surface !== "roof" && there[2] > r.surfaceZ - 1' },
  { name: 'game: the street under the terminal roof', in: ['game'], changes: true,
    code: 'const start = await me.pos(); const r = await me.teleport([-2337.4, -763.5], { layer: "street" }); log(JSON.stringify({ surface: r.surface, by: r.chosenBy, streetZ: r.streetZ, layers: r.surfaces.layers, pos: r.pos, timings: r.timings })); await me.teleport(start, { exact: true }); const top = r.surfaces.layers[0]; return r.surface.kind !== "roof" && r.surfaces.count >= 2 && r.surface.z < top.z - 4 && (r.surface.kind === "ground" || (typeof r.streetZ === "number" && Math.abs(r.surface.z - r.streetZ) < 3.5))' },
  { name: 'a place that fills the store for what is drawn is left at once, and only that place', in: ['sim'], changes: true, code: `
      const start = await me.pos(); let why = "";
      try { await me.teleport([2400, 2400]); } catch (e) { why = e.message; }
      const back = await me.distance(start); log(why, back);
      await expect("refused, with the reason", /store for what it draws/.test(why));
      await expect("and back where it started: " + back.toFixed(1) + " m", back < 3);
      await sleep(1500); const other = await me.teleport([2700, 2400]); log(JSON.stringify(other.drawnRoom));
      await expect("300 m further it lands", other.outcome === "landed" && other.drawnRoom.left > 15000);
      const without = await me.teleport([2400, 2400], { minRoom: 0 }); log(JSON.stringify(without.drawnRoom), without.warnings);
      await expect("without the guard it stays there, with nothing left and a warning", without.outcome === "landed" && without.drawnRoom.lowest < 2500 && without.warnings.some(w => /do not stay/.test(w)));
      await me.teleport(start, { exact: true }); const home = await me.distance(start);
      await expect("one can always leave from there", home < 3); return true` },
  { name: 'game: me.teleport turns back when the store for what is drawn falls under the limit it was given', in: ['game'], changes: true, code: `
      const home = await me.pos(), beach = [-2548, -3208.3], town = [-13.8, -957.1], rest = async () => { const r = await me.teleport(beach); await sleep(2500); return r; };
      try {
        await rest(); const a = await rest(), b = await me.teleport(town); log("at the beach", JSON.stringify(a.drawnRoom), "in town", JSON.stringify(b.drawnRoom));
        await expect("the level is read, and town takes more of it", a.drawnRoom.left > 10000 && a.drawnRoom.left - b.drawnRoom.lowest > 400);
        await rest(); const limit = Math.round((a.drawnRoom.left + b.drawnRoom.lowest) / 2); let why = "";
        try { await me.teleport(town, { minRoom: limit }); } catch (e) { why = e.message; }
        const off = Math.hypot((await me.pos())[0] - beach[0], (await me.pos())[1] - beach[1]); log("limit", limit, why, off);
        await expect("with a limit half way: turned back to the beach", /store for what it draws/.test(why) && off < 20);
        const c = await me.teleport(town); await expect("with the usual limit it lands there", c.outcome === "landed");
      } finally { await me.teleport(home); } return true` },
  { name: 'game: an exact teleport into the air is reported as a fall', in: ['game'], changes: true,
    code: 'const start = await me.pos(); let why = ""; try { await me.teleport([start[0], start[1], start[2] + 40], { exact: true }) } catch (e) { why = e.message } const back = await me.distance(start); log(why.slice(0, 200), back); return /fell/.test(why) && back < 5' },
  { name: 'game: air puts the player up there on purpose and says how high', in: ['game'], changes: true,
    code: 'const start = await me.pos(); const r = await me.teleport([start[0], start[1], start[2] + 40], { air: true }); await sleep(400); const mid = await me.pos(); await me.teleport(start, { exact: true }); log(JSON.stringify({ outcome: r.outcome, above: r.aboveSurfaceM, below: r.surfaceBelow, state: r.state, rolledBack: r.rolledBack, timings: r.timings, mid })); return r.outcome === "placed in the air" && r.aboveSurfaceM > 30 && r.rolledBack === false && mid[2] < start[2] + 40.5' },
  { name: 'game: the radar blip lists', in: ['game'],
    code: 'const b = await world.listBlips(); log(JSON.stringify(b.lists), JSON.stringify(b.blips.slice(0, 3))); return b.count >= 1 && b.blips.every(x => Array.isArray(x.pos))' },
  { name: 'game: pools with no radius count the whole pool', in: ['game'],
    code: 'const w = await world.pools({ kinds: "peds", radius: 0, limit: 2048 }); log(JSON.stringify({ returned: w.counts, matched: w.matched, live: w.live, complete: w.complete, clamped: w.query.clamped })); return w.supported && w.query.radius === null && w.matched.peds <= w.live.peds' },
];

const KINDS = ['all', 'peds', 'vehicles', 'objects'];
const LAYERS = ['auto', 'nearest', 'ground', 'street', 'inside', 'roof', 'top', 'water'];

// joaat of a lower-cased name: interior records are matched to the game's interior name hashes with it.
function joaat(text) {
  let h = 0;
  for (const ch of String(text).toLowerCase()) {
    h = (h + ch.charCodeAt(0)) >>> 0;
    h = (h + (h << 10)) >>> 0;
    h = (h ^ (h >>> 6)) >>> 0;
  }
  h = (h + (h << 3)) >>> 0;
  h = (h ^ (h >>> 11)) >>> 0;
  h = (h + (h << 15)) >>> 0;
  return h;
}

export function install(ctx) {
  const { E, s, req, Entity, Ped, Vehicle, point, vec, GtaError, round, files, handleOf, me, sleep } = ctx;
  const origScan = ctx.globals.world.scan;
  const origPools = ctx.globals.world.pools;
  const protocol = () => (s.h && s.h.protocol) || 3;
  const kindsOf = (kinds, what) => {
    if (Array.isArray(kinds) && kinds.length === 1) kinds = kinds[0];
    if (kinds === undefined) return 'all';
    if (!KINDS.includes(kinds)) {
      const guess = KINDS.find(k => k.startsWith(String(kinds).toLowerCase().replace(/s$/, '')));
      throw new GtaError(`${what}: kinds ${JSON.stringify(kinds)} is not one of ${KINDS.map(k => `"${k}"`).join(', ')}${guess ? ` (did you mean "${guess}"?)` : ''}.`);
    }
    return kinds;
  };
  const posArg = async (where, what) => {
    if (where instanceof Entity || typeof where === 'string') return await point(where);
    if (Array.isArray(where) && (where.length === 2 || where.length === 3) && where.every(n => typeof n === 'number' && Number.isFinite(n))) return where;
    if (where && typeof where === 'object' && (Array.isArray(where.pos) || typeof where.x === 'number')) return vec(where);
    throw new GtaError(`${what}: expected [x, y] or [x, y, z] in metres, an entity or a place name, got ${JSON.stringify(where)}.`);
  };
  const fail = (what, r) => {
    const v = (r && r.value) || {};
    const layers = v.surfaces && v.surfaces.layers ? ` Layers found (top first): ${v.surfaces.layers.map(l => `${l.kind} ${round(l.z, 1)}`).join(', ') || 'none'}.` : '';
    return new GtaError(`${what} failed (${r.state}${v.outcome ? ', ' + v.outcome : ''}): ${r.reason || 'no reason given'}.${layers}${(r.warnings || []).length ? ' Notes: ' + r.warnings.join('; ') + '.' : ''}`);
  };
  const interiorName = async nameHash => {
    if (!nameHash) return undefined;
    const K = await E.know().catch(() => null);
    if (!K || typeof K.select !== 'function') return undefined;
    const want = parseInt(nameHash, 16) >>> 0;
    E.w1InteriorNames ??= new Map();
    if (!E.w1InteriorNames.size) {
      for (const rec of (() => { try { return (K.select('interior', {}) || {}).rows || []; } catch { return []; } })())
        // The game's own hash of the type's name, and joaat, which the simulator gives.
        if (rec && rec.id) { E.w1InteriorNames.set(joaat(rec.id) >>> 0, rec.name || rec.id); E.w1InteriorNames.set(interiorHash(rec.id), rec.name || rec.id); }
    }
    return E.w1InteriorNames.get(want);
  };

  // ---- teleport and goto ----
  let arrivedAt = 0;  // when this client last jumped: some of a place comes in seconds later (openings.mjs waits for it)
  ctx.arrivedAt = () => arrivedAt;
  async function teleport(p, opts = {}) {
    if (!Array.isArray(p) || p.length < 2 || p.length > 3 || p.some(n => typeof n !== 'number' || !Number.isFinite(n))) throw new GtaError('me.teleport([x, y]) or me.teleport([x, y, z]): metres, world frame.');
    const { exact = false, air = false, layer, near, watchMs, holdMs, rollback, timeoutMs, minRoom } = opts;
    if (minRoom !== undefined && !(minRoom >= 0 && minRoom <= 25000)) throw new GtaError('me.teleport: minRoom is 0 to 25000 places.');
    if (exact && p.length !== 3) throw new GtaError('me.teleport(..., { exact: true }) needs [x, y, z].');
    if (air && p.length !== 3) throw new GtaError('me.teleport(..., { air: true }) needs [x, y, z]: the point to be put at (and fall from).');
    if (air && layer !== undefined) throw new GtaError('me.teleport: air puts you at [x, y, z] itself, so it takes no layer.');
    if (layer !== undefined && !LAYERS.includes(layer)) throw new GtaError(`me.teleport: layer ${JSON.stringify(layer)} is not one of ${LAYERS.join(', ')}.`);
    if (exact && layer !== undefined && layer !== 'auto') throw new GtaError('me.teleport: exact puts you at [x, y, z] itself, so it takes no layer. Leave out exact to land on a layer.');
    if (protocol() < 4) throw new GtaError('me.teleport needs the engine\'s world.teleport (Protocol 4 addon); this addon build is older. tools\\sync.ps1 installs the current one.');
    const body = { pos: p, exact: !!exact || !!air };
    if (air) body.air = true;
    if (layer !== undefined) body.layer = layer;
    if (near !== undefined) body.near = Number(near);
    if (watchMs !== undefined) body.watchMs = watchMs;
    if (holdMs !== undefined) body.holdMs = holdMs;
    if (rollback !== undefined) body.rollback = !!rollback;
    if (timeoutMs !== undefined) body.timeoutMs = timeoutMs;
    if (minRoom !== undefined) body.minRoom = minRoom;
    const r = await req('world.teleport', body, { timeout: 45000 });
    if (!r || !r.ok || !r.value || !Array.isArray(r.value.pos)) throw fail(`Teleport to [${p.map(n => round(n, 1)).join(', ')}]`, r || { state: 'failed' });
    const v = r.value;
    arrivedAt = Date.now();
    return { ...v, pos: v.pos, state: r.state, ...((r.warnings || []).length ? { warnings: r.warnings } : {}) };
  }

  // The arrival points a record carries (assets.mjs adds them from the game files): entrance (outside a door, at
  // feet height), inside (1 m in from a door), arrival (the one it recommends, with arrivalKind). An arrival that is
  // only the record's own label or centre is not an arrival: the position is then a height hint.
  const arrivals = rec => {
    const out = [];
    const same = (p, q) => Array.isArray(p) && Array.isArray(q) && p.length === q.length && p.every((n, i) => n === q[i]);
    const add = (kind, p, note) => { try { if (p && !out.some(o => same(o.raw, p))) out.push({ kind, pos: vec(p), raw: p, note }); } catch { /* not a point */ } };
    const estimate = /estimate/.test(String(rec.entranceKind || rec.arrivalKind || ''));
    if (rec.entrance) add('entrance', rec.entrance, estimate ? 'estimated' : rec.entranceKind || undefined);
    if (rec.streetSide) add('street', rec.streetSide, 'the street side of the entrance');
    if (rec.inside) add('inside', rec.inside, rec.insideSource ? 'at the elevator door' : undefined);
    const a = rec.arrival ?? rec.arrivals;
    const ak = String(rec.arrivalKind || '');
    if (/^(map label|location centre)/.test(ak)) { /* the record's own point, not an arrival */ }
    else if (Array.isArray(a) && a.length && typeof a[0] === 'number') add(/^inside/.test(ak) ? 'inside' : /^entrance/.test(ak) ? 'entrance' : 'arrival', a, ak || undefined);
    else if (Array.isArray(a)) for (const x of a) add(String((x && (x.kind || x.type)) || 'arrival'), x && (x.pos || x.at || x));
    else if (a && typeof a === 'object' && !Array.isArray(a.pos) && typeof a.x !== 'number') for (const [k, x] of Object.entries(a)) add(k, x);
    else if (a) add('arrival', a);
    return out;
  };
  const recPoint = rec => (Array.isArray(rec.pos) ? vec(rec.pos) : Array.isArray(rec.coords) ? vec(rec.coords) : typeof rec.x === 'number' ? [rec.x, rec.y, rec.z ?? 0] : null);
  async function goto(place, { arrive = 'auto', exact = false } = {}) {
    const ARRIVE = ['auto', 'entrance', 'inside', 'street', 'ground', 'roof', 'nearest'];
    if (!ARRIVE.includes(arrive)) throw new GtaError(`me.goto: arrive ${JSON.stringify(arrive)} is not one of ${ARRIVE.join(', ')}.`);
    // A point or a thing in the world instead of a name: next to it.
    const thing = place instanceof Entity && place !== me;
    if (thing || (Array.isArray(place) && place.every(Number.isFinite))) {
      const at = thing ? await place.pos() : place, deg = thing ? (await place.heading()) * Math.PI / 180 : 0;
      const r = await teleport(thing ? [at[0] - 2.5 * Math.sin(deg), at[1] + 2.5 * Math.cos(deg), at[2]] : at, { exact });
      return { place: thing ? place.label || place.handle : null, kind: thing ? 'entity' : 'point', arrivedBy: thing ? '2.5 m in front of it' : 'the coordinates given', ...r, surface: r.surface?.kind ?? 'exact point', surfaceZ: r.surface?.z, layers: r.surfaces?.count };
    }
    const rec = await E.resolve('place', place, { strict: true, kinds: ['place', 'interior', 'area'] });
    // What the survey of this game build found here (knowledge/arrivals.mjs): a proven point, or why there is none.
    const surveyed = rec.arrivalBuild && String(rec.arrivalBuild) === String(s.h?.game_build);
    const points = arrivals(rec);
    const own = recPoint(rec);
    // Some interiors do not stand on the map but high above it (the Malibu Club at 300 m), entered through a door that
    // moves the player. Under their point is only what the map has there: go inside, to the middle of the first room.
    const apart = own?.[2] >= 250 && /estimate/.test(rec.arrivalKind || '') && (arrive === 'auto' || arrive === 'inside' || arrive === 'entrance');
    if (apart) {
      const room = rec.kind === 'interior' ? rec : (await E.know()).all('interior', {}).find(x => x.id === rec.interiors?.[0]), c = room?.roomPoints?.[0]?.centre;
      if (c) {
        const r = await teleport([c[0], c[1], c[2] + 1], { exact: true }).catch(() => { throw new GtaError(`"${rec.name}" is not in the world now: its files put it at a stand-in point ${Math.round(own[2])} m up, and the game has no room there outside the missions that use it. You are where you were. A building that looks like it: facts.query("building", ...) or spawn what you need with prefab.build.`); });
        return { place: rec.name, kind: rec.kind, pos: r.pos.map(n => round(n, 1)), surface: 'exact point', arrivedBy: `inside, the middle of ${room.roomPoints[0].name}: this interior stands apart from the map, high above it`, collision: r.collision, ...(r.interior ? { interior: r.interior } : {}), state: r.state };
      }
    }
    const pick = kinds => points.find(x => kinds.includes(x.kind.toLowerCase()));
    let target, arrivedBy, layer;
    const typed = arrive === 'inside' ? pick(['inside', 'floor', 'interior']) : arrive === 'street' || arrive === 'ground' ? pick(['street', 'ground', 'outside']) : arrive === 'entrance' ? pick(['entrance', 'door']) : arrive === 'auto' ? pick(['entrance', 'door']) || pick(['inside']) || pick(['arrival']) : null;
    if (surveyed && rec.arrivalSource && arrive === 'auto') { target = vec(rec.arrival); layer = /^inside/.test(rec.arrivalKind) ? 'inside' : 'nearest'; arrivedBy = `a point proven on this build: ${rec.arrivalKind} (${rec.arrivalSource})`; }
    else if (typed) { target = typed.pos; arrivedBy = `the record's ${typed.kind} point${typed.note ? ` (${typed.note})` : ''}, the surface nearest its height`; layer = typed.kind === 'inside' ? 'inside' : 'nearest'; }
    else {
      if (!own) throw new GtaError(`"${rec.name}" has no coordinates on file: pass [x, y, z] to me.teleport.`);
      if (arrive === 'entrance') throw new GtaError(`"${rec.name}" has no entrance point on file. me.goto("${rec.name}", { arrive: "street" }) lands on the street under its position, { arrive: "inside" } on a floor inside.`);
      target = own;
      const labelOnly = /^map label/.test(String(rec.arrivalKind || ''));
      if (arrive === 'auto' && rec.kind !== 'interior' && labelOnly) {
        // Only the map label is known: it is a point on the map, not a door, and its height says little. The street.
        layer = 'street';
        arrivedBy = 'no entrance is known for this place: the street under its map label';
      } else {
        arrivedBy = `the record's position, its height ${round(own[2], 1)} used as a hint`;
        layer = arrive === 'auto' ? (rec.kind === 'interior' ? 'inside' : 'nearest') : arrive;
      }
    }
    let r;
    if (exact) r = await teleport(target, { exact: true });
    else {
      // Streets that were never near take longer than a hop in the neighbourhood: wait for them as long as the addon will.
      try { r = await teleport(target, { layer, timeoutMs: 15000 }); }
      catch (e) {
        if (surveyed && rec.arrivalException) throw new GtaError(`"${rec.name}" cannot be arrived at on this build: ${rec.arrivalException}. You are where you were. (${e.message.slice(0, 200)})`);
        if (/store for what it draws/.test(e.message) || !(layer === 'inside' && (arrive === 'auto' || typed))) throw e;
        r = await teleport(target, { layer: 'nearest', timeoutMs: 15000 });  // the interior had no floor to stand on here
        arrivedBy += '; no floor inside the interior was found, so the surface nearest that height';
      }
    }
    const surf = r.surface || null;
    // An arrival point far from the place's own point may belong to something else of the same name: say so.
    const offM = own && target ? Math.round(Math.hypot(target[0] - own[0], target[1] - own[1])) : 0;
    const far = offM > 100;
    const warnings = [...(r.warnings || [])];
    // A door or a room on file at a height where nothing is now (an interior that a mission brings in): the nearest
    // surface is then something else, and landing there is not an arrival.
    const pointed = !exact && !!surf && target.length === 3 && (!!typed || (surveyed && !!rec.arrivalSource && arrive === 'auto'));
    const missedM = pointed ? round(surf.z - target[2], 1) : 0, missed = Math.abs(missedM) > 3;
    if (missed) warnings.push(`landed ${Math.abs(missedM)} m ${missedM < 0 ? 'below' : 'above'} the point of "${rec.name}" (its height on file is ${round(target[2], 1)}): there is nothing to stand on at that height now, so this is not the place itself`);
    if (surveyed && rec.arrivalException) warnings.push(`the survey of this build found no good arrival here: ${rec.arrivalException}. Check with world.footing()`);
    if (far) warnings.push(`the arrival point is ${offM} m from "${rec.name}"'s own point [${own.map(n => round(n, 1)).join(', ')}]: check it is the place meant (me.teleport([${round(own[0], 1)}, ${round(own[1], 1)}], { layer: "street" }) lands at the place's own point)`);
    return {
      place: rec.name, kind: rec.kind, pos: r.pos.map(n => round(n, 1)),
      surface: surf ? surf.kind : exact ? 'exact point' : null, surfaceZ: surf ? surf.z : undefined, ...(r.streetZ !== undefined ? { streetZ: r.streetZ } : {}),
      chosenBy: r.chosenBy || (exact ? 'exact: the point itself' : undefined), arrivedBy,
      surfaces: r.surfaces ? r.surfaces.count : undefined, layers: r.surfaces ? r.surfaces.layers.map(l => `${l.kind} ${round(l.z, 1)}`) : [],
      collision: r.collision, ...(r.drawnRoom ? { drawnRoom: r.drawnRoom } : {}), ...(r.timings ? { timings: r.timings } : {}), ...(r.interior ? { interior: r.interior } : {}), ...(r.camera ? { camera: r.camera } : {}),
      ...(surveyed && rec.arrivalProven && arrive === 'auto' ? { proven: rec.arrivalProven } : {}),
      ...(own ? { arrivalOffM: offM } : {}), state: (far || missed) && r.state === 'verified' ? 'partial' : r.state,
      ...(warnings.length ? { warnings } : {}),
      ...(rec.kind !== 'interior' && !points.length ? { note: 'this record has one point and no entrance on file; check surface, or choose with arrive' } : {}),
    };
  }

  // ---- surfaces, raycast, interior, ground, blips ----
  async function surfaces(where, { near, load = false, waitMs, top, bottom, visit = false } = {}) {
    const p = await posArg(where, 'world.surfaces');
    if (visit) {
      // The world streams in only around the player: go there held (frozen, in the air at the point's height or
      // 200 m up), read the layers once loaded, come back (held at home until loaded), camera angle restored.
      const body = { pos: p, peek: true };
      if (waitMs !== undefined) body.holdMs = waitMs;
      const r = await req('world.teleport', body, { timeout: 45000 });
      if (!r || !r.value || !Array.isArray(r.value.layers)) throw fail('world.surfaces (visit)', r || { state: 'failed' });
      for (const i of r.value.interiors || []) { const n = await interiorName(i.nameHash); if (n) i.name = n; }
      const warnings = [...(r.warnings || [])];
      warnings.unshift(`visited: the player was held at [${r.value.visited.at.map(n => round(n, 1)).join(', ')}] for ${r.value.visited.heldMs} ms and brought back (${r.value.back ? r.value.back.offM + ' m from where they were' : 'position not read back'}); camera ${r.value.camera || 'untouched'}`);
      return { ...r.value, state: r.state, warnings };
    }
    const body = { pos: p, load: !!load };
    if (near !== undefined) body.near = Number(near);
    if (waitMs !== undefined) body.waitMs = waitMs;
    if (top !== undefined) body.top = top;
    if (bottom !== undefined) body.bottom = bottom;
    const r = await req('world.surfaces', body, { timeout: 20000 });
    if (!r || !r.ok) throw fail('world.surfaces', r || { state: 'failed' });
    for (const i of r.value.interiors || []) { const n = await interiorName(i.nameHash); if (n) i.name = n; }
    return { ...r.value, state: r.state, warnings: r.warnings || [] };
  }
  async function raycast(from, to, { flags, ignore, solid = false, load = false, waitMs } = {}) {
    const body = { from: await posArg(from, 'world.raycast'), to: await posArg(to, 'world.raycast') };
    if (body.from.length !== 3 || body.to.length !== 3) throw new GtaError('world.raycast: from and to are [x, y, z] (metres).');
    let loaded;
    if (load) {  // ask for the collision at both ends and wait for it (world.surfaces does the asking and waiting)
      for (const p of [body.to, body.from]) {
        const s = await req('world.surfaces', { pos: [p[0], p[1]], load: true, ...(waitMs !== undefined ? { waitMs } : {}) }, { timeout: 20000 });
        loaded = (loaded ?? true) && !!(s && s.ok && s.value && s.value.collisionLoaded !== false);
      }
    }
    if (flags !== undefined) body.flags = flags;
    if (ignore !== undefined) body.ignore = ignore instanceof Entity ? await handleOf(ignore) : ignore;
    if (solid) body.solid = true;
    const r = await req('world.raycast', body, { timeout: 10000 });
    if (!r || !r.ok) throw fail('world.raycast', r || { state: 'failed' });
    const v = { ...r.value };
    if (v.entity) {
      const Cls = v.entityKind === 'ped' ? Ped : v.entityKind === 'vehicle' ? Vehicle : Entity;
      v.entity = new Cls(v.entity);
    }
    if (load) v.loadedFirst = loaded;
    return { ...v, ...((r.warnings || []).length ? { warnings: r.warnings } : {}) };
  }
  async function interior(where = ctx.me, { load = false, waitMs } = {}) {
    const p = await posArg(where, 'world.interior');
    if (p.length !== 3) throw new GtaError('world.interior: give [x, y, z]: an interior is found by height too.');
    const body = { pos: p, load: !!load };
    if (waitMs !== undefined) body.waitMs = waitMs;
    const r = await req('world.interior', body, { timeout: 20000 });
    if (!r || !r.ok) throw fail('world.interior', r || { state: 'failed' });
    const v = { ...r.value };
    if (v.interior) { const n = await interiorName(v.interior.nameHash); if (n) v.interior = { ...v.interior, name: n }; }
    return { ...v, state: r.state, ...((r.warnings || []).length ? { warnings: r.warnings } : {}) };
  }
  async function ground(where, { layer = 'auto', near, load = false, waitMs, visit = false } = {}) {
    if (!LAYERS.includes(layer)) throw new GtaError(`world.ground: layer ${JSON.stringify(layer)} is not one of ${LAYERS.join(', ')}.`);
    const p = await posArg(where, 'world.ground');
    const hint = near !== undefined ? Number(near) : p.length === 3 ? p[2] : undefined;
    const sres = await surfaces(visit && hint !== undefined ? [p[0], p[1], hint] : [p[0], p[1]], { ...(hint !== undefined && !visit ? { near: hint } : {}), load: !!load, visit: !!visit, ...(waitMs !== undefined ? { waitMs } : {}) });
    const L = sres.layers || [];
    const ok = l => l.standable && l.kind !== 'vehicle' && l.kind !== 'ped';
    let i = -1, chosenBy;
    const nearestTo = (h, accept) => { let best = -1, d = Infinity; L.forEach((l, k) => { if (!ok(l) || !accept(l)) return; const dd = Math.abs(l.z - h) + (l.z > h + 1.5 ? 0.5 : 0); if (dd < d) { d = dd; best = k; } }); return best; };
    if (layer === 'roof' || layer === 'top') { i = L.findIndex(l => ok(l) && l.kind !== 'water'); chosenBy = 'the highest layer'; }
    else if (layer === 'water') { i = L.findIndex(l => l.kind === 'water'); chosenBy = 'the water surface'; }
    else if (layer === 'inside') { i = hint !== undefined ? nearestTo(hint, l => !!l.interior) : L.map((l, k) => (ok(l) && l.interior ? k : -1)).filter(k => k >= 0).pop() ?? -1; chosenBy = 'a floor inside an interior'; }
    else if (hint !== undefined && (layer === 'auto' || layer === 'nearest')) { i = nearestTo(hint, () => true); chosenBy = `nearest to the height ${round(hint, 1)}`; }
    else if (typeof sres.streetLayer === 'number') { i = sres.streetLayer; chosenBy = sres.streetChosenBy; }
    else { i = L.map((l, k) => (ok(l) ? k : -1)).filter(k => k >= 0).pop() ?? -1; chosenBy = 'the lowest layer one can stand on (no street height was found around it)'; }
    if (i < 0) throw new GtaError(`world.ground: no ${layer === 'auto' ? '' : layer + ' '}layer over [${round(p[0], 1)}, ${round(p[1], 1)}] (layers found: ${L.map(l => `${l.kind} ${round(l.z, 1)}`).join(', ') || 'none'}${sres.warnings.length ? '; ' + sres.warnings.join('; ') : ''})${load ? `. It asked for the collision there and waited ${sres.loaded ? sres.loaded.waitedMs : '?'} ms: the world streams in around the player, so far from the player it may never load; world.ground([${round(p[0], 1)}, ${round(p[1], 1)}], { visit: true }) goes there held, reads it and comes back` : ` (far from the player: world.ground([${round(p[0], 1)}, ${round(p[1], 1)}], { visit: true }) goes there held, reads it and brings the player back)`}.`);
    const l = L[i];
    return { pos: l.standAt ? [l.standAt[0], l.standAt[1], l.z] : [p[0], p[1], l.z], z: l.z, kind: l.kind, ...(sres.street ? { streetZ: sres.street.z } : {}), water: l.kind === 'water', chosenBy, layers: L.map(x => ({ z: x.z, kind: x.kind })), collisionLoaded: sres.collisionLoaded, state: sres.state, ...(sres.warnings.length ? { warnings: sres.warnings } : {}) };
  }
  async function listBlips() {
    const r = await req('blip.list', {}, { timeout: 10000 });
    if (!r || !r.ok) throw fail('world.listBlips', r || { state: 'failed' });
    return { ...r.value, state: r.state, warnings: r.warnings || [] };
  }

  // ---- discovery that says what limited it ----
  async function scan(opts = {}) {
    const { radius = 150, hops = 1, max = 256, kinds, pools, extra, as, center } = opts;
    const k = kindsOf(kinds, 'world.scan');
    if (protocol() < 4 || extra) {
      const w = await origScan({ ...opts, kinds: k });
      return { ...w, limits: { source: extra ? 'AI nearby lists (extra natives need them)' : 'AI nearby lists', radius: { asked: radius, applied: radius }, complete: false }, warnings: ['read from the AI\'s nearby lists only: they reach a short way around the player and are not everything'] };
    }
    const body = { radius, hops, max, kinds: k };
    if (pools !== undefined) body.pools = !!pools;
    if (center !== undefined) body.center = await posArg(center, 'world.scan');
    const d = await req('world.discover', body, { timeout: 30000 });
    if (!d || !d.ok || !d.value) throw fail('world.scan', d || { state: 'failed' });
    const K = await E.know().catch(() => null);
    const wrap = (Cls, list) => (list || []).map(it => {
      const label = files.modelName(it.model) || `model ${it.model}`;
      if (as === 'records') return { handle: it.handle, id: it.id, kind: it.kind, name: label, model: it.model, pos: it.pos, distanceM: it.distanceM, speedKmh: it.speedKmh, health: it.health, heading: it.headingDeg, dead: it.dead, owner: it.owner };
      const e = new Cls(it.handle);
      e.label = label;
      e.seen = { pos: it.pos, distanceM: it.distanceM, model: label, speedKmh: it.speedKmh, health: it.health, heading: it.headingDeg, ...(it.owner ? { owner: it.owner } : {}), ...(it.dead ? { dead: true } : {}), ...(it.occupied !== undefined ? { occupied: it.occupied, ...(it.driver ? { driver: it.driver } : {}) } : {}), ...(it.vehicle ? { inVehicle: it.vehicle } : {}), ...(it.isPlayer ? { isPlayer: true } : {}) };
      return e;
    });
    const v = d.value, m = v.me || {}, q = v.query || {};
    return {
      me: { ped: m.handle, pos: m.pos, heading: m.headingDeg, health: m.health, vehicle: m.vehicle ? new Vehicle(m.vehicle) : null, ...(K && m.pos ? { areas: K.whereIs(m.pos) } : {}) },
      vehicles: wrap(Vehicle, v.vehicles), peds: wrap(Ped, v.peds), objects: wrap(Entity, v.objects),
      coverage: v.coverage,
      limits: { radius: q.radius, hops: q.hops, max: q.max, pools: q.pools, center: q.center, defaults: q.defaults || [], clamped: q.clamped || [] },
      counts: v.counts,
      warnings: d.warnings || [],
    };
  }

  async function poolsCall(opts = {}) {
    const k = kindsOf(opts.kinds, 'world.pools');
    const body = { ...opts, kinds: k };
    if (opts.center !== undefined) body.center = await posArg(opts.center, 'world.pools');
    if (typeof opts.models === 'string') body.models = [opts.models];
    for (const key of ['alive', 'mission']) if (opts[key] !== undefined && typeof opts[key] !== 'boolean') throw new GtaError(`world.pools: ${key} is true or false.`);
    let r;
    try { r = await req('world.pools', body, { timeout: 30000 }); }
    catch (e) {
      if (!/unknown op|unsupported/i.test(e.message)) throw new GtaError(`world.pools: ${e.message}`);
      r = { state: 'unsupported', reason: e.message };
    }
    if (r && r.ok && r.value && [r.value.peds, r.value.vehicles, r.value.objects].some(Array.isArray)) {
      const v = r.value;
      const wrapAll = (Cls, list) => (Array.isArray(list) ? list : []).filter(it => it && it.handle).map(it => {
        const e = new Cls(it.handle);
        e.label = files.modelName(it.model) || (it.model ? `model ${it.model}` : undefined);
        e.seen = { pos: it.pos, ...(it.distanceM !== undefined ? { distanceM: it.distanceM } : {}), model: e.label, ...(it.isPlayer ? { isPlayer: true } : {}), ...(it.id ? { id: it.id } : {}) };
        return e;
      });
      const withoutRef = ['peds', 'vehicles', 'objects'].reduce((n, key) => n + (v[key] || []).filter(it => it && !it.handle).length, 0);
      return {
        supported: true, source: 'engine pools',
        peds: wrapAll(Ped, v.peds), vehicles: wrapAll(Vehicle, v.vehicles), objects: wrapAll(Entity, v.objects),
        counts: v.counts, matched: v.matched, live: v.live, truncated: v.truncated, complete: !!v.complete && !withoutRef,
        query: v.query, stats: v.stats, state: r.state,
        warnings: [...(r.warnings || []), ...(withoutRef ? [`${withoutRef} entities have no script reference and are left out of the lists (counts include them)`] : [])],
      };
    }
    if (r && r.state !== 'unsupported') throw fail('world.pools', r);
    const w = await scan({ radius: opts.radius ?? 250, hops: 2, max: Math.min(opts.limit ?? 128, 2048), kinds: k });
    return { supported: false, source: 'world.scan', reason: r.reason || 'this addon build has no entity pool walker',
      peds: w.peds, vehicles: w.vehicles, objects: w.objects || [], counts: w.counts && w.counts.returned, matched: w.counts && w.counts.found,
      truncated: !!(w.coverage && w.coverage.truncated), complete: false, query: w.limits, warnings: ['no pool walk: this is what world.scan reaches, not everything', ...w.warnings] };
  }
  void origPools;

  // The road a place is on, from the game's road data. The game gives a street's name as a hash, not as text: two
  // places are on the same street when the hashes are equal. Three natives per point, any number of points in one
  // request.
  const f32 = (hex, at) => Buffer.from(hex.slice(at * 2, at * 2 + 8), 'hex').readFloatLE(0);
  const u32 = (hex, at) => '0x' + Buffer.from(hex.slice(at * 2, at * 2 + 8), 'hex').readUInt32LE(0).toString(16).toUpperCase().padStart(8, '0');
  async function streetsAt(points) {
    const r = await ctx.globals.native.batch(points.flatMap(q => [
      { name: 'GET_STREET_NAME_AT_COORD', args: [q, { buf: 8 }, { buf: 8 }] },
      { name: 'IS_POINT_ON_ROAD', args: [q, 'none'] },
      { name: 'GET_CLOSEST_VEHICLE_NODE_WITH_HEADING', args: [q, { buf: 24 }, { buf: 8 }, 1, 3.0, false] },
    ]));
    return points.map((q, i) => {
      const name = r[3 * i], node = r[3 * i + 2];
      const id = name && name.bufs ? u32(name.bufs[0].hex, 0) : '0x00000000', crossing = name && name.bufs ? u32(name.bufs[1].hex, 0) : '0x00000000';
      const found = !!(node && (node.value === true || node.result === true || node.value === 1) && node.bufs);
      let nodeOut = null, lateralM = null;
      if (found) {
        // The node comes back as three packed floats, its heading in radians (0 = north, counter-clockwise).
        const n = [f32(node.bufs[0].hex, 0), f32(node.bufs[0].hex, 4), f32(node.bufs[0].hex, 8)], h = f32(node.bufs[1].hex, 0) * 180 / Math.PI;
        const fx = -Math.sin(h * Math.PI / 180), fy = Math.cos(h * Math.PI / 180);
        lateralM = round(Math.abs((q[0] - n[0]) * fy - (q[1] - n[1]) * fx), 1);
        nodeOut = { pos: n.map(v => round(v, 2)), headingDeg: round(((h % 360) + 360) % 360, 1), distanceM: round(Math.hypot(q[0] - n[0], q[1] - n[1]), 1) };
      }
      return { pos: q.map(v => round(v, 2)), id, named: id !== '0x00000000', ...(crossing !== '0x00000000' ? { crossingId: crossing } : {}),
        onRoad: r[3 * i + 1] === true || r[3 * i + 1] === 1, node: nodeOut, lateralM };
    });
  }
  // The street as a line: from the node nearest the place, the road is followed both ways through its own nodes
  // (six probes 15 m apart per arm and request, re-aimed at the last node's direction, so bends are followed), for
  // as long as the probes are still on the same street. Where a car is relative to that line does not depend on
  // which node happens to be nearest the car: at a junction that is often a node of the crossing street.
  async function streetLine(start, lengthM) {
    const fwd = h => [-Math.sin(h * Math.PI / 180), Math.cos(h * Math.PI / 180)];
    const f0 = fwd(start.node.headingDeg);
    const arms = [1, -1].map(sign => ({ at: start.node.pos, dir: [f0[0] * sign, f0[1] * sign], pts: [], len: 0, done: false }));
    for (let round = 0; round < 8 && arms.some(a => !a.done); round++) {
      const live = arms.filter(a => !a.done);
      const ask = live.flatMap(a => [1, 2, 3, 4, 5, 6].map(k => [a.at[0] + a.dir[0] * 15 * k, a.at[1] + a.dir[1] * 15 * k, a.at[2]]));
      const rows = await streetsAt(ask);
      live.forEach((a, n) => {
        let advanced = false, lastHeading = null;
        for (let k = 0; k < 6; k++) {
          const r = rows[n * 6 + k];
          if (!r.node || (r.id !== start.id && r.crossingId !== start.id) || r.node.distanceM > 12) break;
          const prev = a.pts.length ? a.pts[a.pts.length - 1] : start.node.pos, step = Math.hypot(r.node.pos[0] - prev[0], r.node.pos[1] - prev[1]);
          if (step < 3) continue; // the same node again
          a.pts.push(r.node.pos); a.len += step; advanced = true; lastHeading = r.node.headingDeg;
          if (a.len >= lengthM) break;
        }
        if (!advanced || a.len >= lengthM) { a.done = true; return; }
        const f = fwd(lastHeading), same = f[0] * a.dir[0] + f[1] * a.dir[1] >= 0 ? 1 : -1;
        a.dir = [f[0] * same, f[1] * same]; a.at = a.pts[a.pts.length - 1];
      });
    }
    return [...arms[1].pts.slice().reverse(), start.node.pos, ...arms[0].pts];
  }
  const offLine = (q, line, headingDeg) => {
    if (line.length < 2) { const fx = -Math.sin(headingDeg * Math.PI / 180), fy = Math.cos(headingDeg * Math.PI / 180); return Math.abs((q[0] - line[0][0]) * fy - (q[1] - line[0][1]) * fx); }
    let best = Infinity;
    for (let i = 0; i < line.length - 1; i++) {
      const [ax, ay] = line[i], [bx, by] = line[i + 1], dx = bx - ax, dy = by - ay;
      const t = Math.max(0, Math.min(1, ((q[0] - ax) * dx + (q[1] - ay) * dy) / (dx * dx + dy * dy || 1)));
      best = Math.min(best, Math.hypot(q[0] - ax - t * dx, q[1] - ay - t * dy));
    }
    return best;
  };
  async function street(where = me, opts = {}) {
    const q = where === me ? await me.pos() : await posArg(where, 'world.street');
    if (q.length === 2) throw new GtaError('world.street: give a height too ([x, y, z]): roads are looked up near that height.');
    const row = (await streetsAt([q]))[0];
    const { lineM } = opts || {};
    if (lineM === undefined) return row;
    if (!(lineM > 0 && lineM <= 600)) throw new GtaError('world.street: lineM is how far to follow the street each way, up to 600 metres.');
    if (!row.named || !row.node) return { ...row, line: null };
    const line = await streetLine(row, lineM);
    return { ...row, line, lateralM: round(offLine(q, line, row.node.headingDeg), 1) };
  }
  // world.vehicles(r, { street: true }): the vehicles on the street the player is on (or { street: { of, marginM } }).
  async function vehiclesNear(radius = 100, o = {}) {
    const { street: st, ...rest } = o || {};
    const list = (await scan({ radius, kinds: 'vehicles', ...rest })).vehicles;
    if (!st) return list;
    const opt = st === true ? {} : st;
    const marginM = opt.marginM ?? 12;
    if (!(marginM > 0 && marginM <= 100)) throw new GtaError('world.vehicles: street.marginM is metres from the road line, 0 to 100.');
    const what = opt.of === undefined ? 'the player is' : 'that place is';
    const mine = await street(opt.of);
    if (!mine.named) throw new GtaError(`world.vehicles: ${what} not on or beside a named street (world.street() gives id 0x00000000 here), so "on this street" has no answer. Use world.vehicles(radius) for the vehicles around, or go to a street first.`);
    if (!mine.node) throw new GtaError(`world.vehicles: ${what} on street ${mine.id}, but the game gives no road node near it to follow the street from. Use world.vehicles(radius).`);
    if (!list.length) return list;
    const line = await streetLine(mine, Math.min(600, radius + 30));
    return list.filter(v => { const d = offLine(v.seen.pos, line, mine.node.headingDeg); v.seen.street = { id: mine.id, lateralM: round(d, 1) }; return d <= marginM; });
  }

  // Player methods use `this` (me); goto and teleport are installed on Player so me.goto / me.teleport are these.
  return {
    into: {
      Player: {
        async teleport(p, opts) { return await teleport(p, opts); },
        async goto(place, opts) { return await goto(place, opts); },
      },
      world: { scan, pools: poolsCall, ground, surfaces, raycast, interior, listBlips, street, vehicles: vehiclesNear },
    },
  };
}
