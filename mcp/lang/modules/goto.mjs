// me.goto: arrive anywhere standing well, whoever comes along included, and go back.
//
// me.teleport (world3d.mjs) lands on a layer. This says what to land on for a place, a point, a person or a train, and does
// not leave it at that: the addon takes the good spot nearest the point (addon/src/engine/arrive.cpp: a floor, room for a
// body, dry, no fire, off the road, not through a wall) and looks for a way out on foot while it watches for a fall. Where
// there is none another spot is tried, then the doors, a locked one included.
//
// What an arrival changes in the world lasts for the visit: a part of the map that is off in free play, and a door that was
// opened, are given back when the player goes somewhere else.
import { placeKind, placesOfKind } from '../../knowledge/place_words.mjs';
import { JUMP } from './arrivals.mjs';
export const api = [
  { name: 'me.goto', sig: 'me.goto(place | [x, y, z?] | entity | "back", { arrive = "auto", within, with: "following" | entity | list, vehicle = true, exact = false } = {})',
    returns: '{ place, kind, pos, surface, surfaceZ, offM, insteadBecause?, way: { to, lengthM } | null, arrivedBy, chosenBy, layers, with?: [{ who, pos, state }], vehicle?, opened?, mapPart?, state, warnings? }', required: ['pos', 'state'],
    tags: ['player', 'teleport', 'place', 'go', 'travel', 'interior', 'entrance', 'inside', 'roof', 'street', 'under the bridge', 'behind the building', 'around the back', 'on the boat', 'on the train', 'aboard', 'bring', 'take them along', 'with my car', 'go back', 'return', 'arrive', 'safe spot'],
    summary: 'Go anywhere and stand well there: a named place, coordinates, beside an entity, or on one that moves. The point does not have to be a good one: the nearest good spot is taken (a level floor, room for a body, dry, no fire, off the road, not behind a wall), offM says how far from the point it is and insteadBecause what was wrong with the point; within limits that in metres. way is the way out on foot that the game found; without one other spots and the doors around are tried (opened: a locked door that was opened, for the visit). arrive: "auto" (a place\'s entrance, else its inside, else the street; for a point with z the layer nearest z, without z the street), "entrance", "inside", "street" / "ground", "roof", "under" (below a bridge, a pier, a flyover), "behind" (outdoors, on the side away from its entrance), "nearest", "water" (swimming), "aboard" (on the deck of a boat, in or on a train: also what "auto" means for one that moves). The vehicle you are in comes along and is parked beside the road; for a roof or a room it is parked near by; vehicle: false leaves it where it is. with: who else comes: a Ped, a Vehicle, a Group, names, an array of them, or "followers" (everyone who follows you by ped.follow): they stand around you as they stood before. "back" returns to where the last me.goto started, with the same company. A place whose part of the map is off in free play gets it for the visit (mapPart). state is "partial" when something is less than asked, and warnings say what; when no good spot is in reach it throws, names the nearest place that works, and you are where you were. "the beach", "the airport", "the nearest pier" work as well. A name that fits several places is an error that lists them. arrivalOffM: how far a place\'s arrival point lies from its own point. exact: true puts you at the point itself.',
    example: 'const p = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00"); const r = await me.goto([-2337.4, -763.5], { arrive: "roof", with: p }); const b = await me.goto("back"); return [r.surface, r.offM, r.with, b.pos]' },
];

const ARRIVE = ['auto', 'entrance', 'inside', 'street', 'ground', 'roof', 'under', 'behind', 'nearest', 'water', 'aboard'];
// How far from the point a good spot may lie before it is another place: in a room and on a roof less than in the open.
const REACH = { inside: 14, roof: 60, under: 160, nearest: 45, street: 80, ground: 80, auto: 80 };
const LOOK_MS = 6000;   // for the way out, once the player stands there
const FAR = { inside: 8, roof: 20, under: 35 };   // further than this is said, and "partial"
const flat = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const doorWay = o => `a ${o.locked ? 'locked ' : ''}door, opened for the visit`;
// Sorts of place that the map's own places do not cover (E.resolve knows shops, hotels, hospitals and the like): the best
// known one, else the nearest feature of that sort.
const SORTS = [
  [/^(beach|seaside)$/, { point: [2215, 1311, 2.4], name: 'Ocean Beach' }], [/^airport$/, { place: 'VCIA Central Terminal' }],
  [/^(pier|jetty)$/, 'pier'], [/^bridge$/, 'bridge'], [/^(parking|parking lot|car park|parking garage)$/, 'parking'], [/^(helipad|heliport)$/, 'helipad'],
  [/^lighthouse$/, 'lighthouse'], [/^water tower$/, 'water tower'], [/^hangar$/, 'hangar'],
];

export function install(ctx) {
  const { E, s, req, Entity, Ped, Vehicle, vec, GtaError, round, me, sleep, op, calls, call1, globals, until, handleOf } = ctx;
  const teleport = (p, o) => me.teleport(p, o);
  // Kept between scripts, for this game: where one came from, and what was switched on for the visit.
  const game = () => String(s.h?.instance ?? s.h?.pid ?? s.h?.game_build ?? '');
  const kept = () => (E.arrive?.game === game() ? E.arrive : (E.arrive = { game: game(), back: [], parts: [], doors: [] }));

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

  // ---- what to land on ----
  const pointOf = p => Array.isArray(p) && (p.length === 2 || p.length === 3) && p.every(Number.isFinite);
  async function aim(place, arrive) {
    if (arrive === 'aboard' && !(place instanceof Entity)) throw new GtaError('me.goto: arrive "aboard" needs a boat, a train or another vehicle: me.goto(entity, { arrive: "aboard" }).');
    if (arrive === 'behind' && pointOf(place)) throw new GtaError('me.goto: arrive "behind" needs a place or an entity: a point has no back.');
    if (pointOf(place)) return { target: place, layer: arrive === 'entrance' ? 'nearest' : arrive, arrivedBy: 'the coordinates given', place: null, kind: 'point' };
    if (place instanceof Entity) {
      const [at, deg, kmh] = await Promise.all([place.pos(), place.heading(), place.speed().catch(() => 0)]), t = deg * Math.PI / 180, name = place.label || place.handle;
      const rides = place instanceof Vehicle || await call1('IS_ENTITY_A_VEHICLE', place).catch(() => false);
      if (arrive === 'aboard' || (arrive === 'auto' && rides && kmh > 5)) return { on: place, target: at, arrivedBy: `on ${name}`, place: name, kind: 'entity' };
      // Its real front (fronts.mjs), a prop's is seldom its heading; and clear of its body, however long that is.
      const f = await place.front({ look: false }).catch(() => null), back = arrive === 'behind', a = ((f?.turnDeg ?? 0) * Math.PI) / 180, look = [-Math.sin(t + a), Math.cos(t + a)], b = await globals.spatial.box(place).then(x => [x.min, x.max], () => null), deep = b ? Math.max(...[b[0][0], b[1][0]].flatMap(x => [b[0][1], b[1][1]].map(y => (back ? -1 : 1) * (y * Math.cos(a) - x * Math.sin(a))))) : 0.5;
      const m = (back ? -1 : 1) * (Math.max(0, deep) + 1.5), side = p => ((p[0] - at[0]) * look[0] + (p[1] - at[1]) * look[1]) * Math.sign(m) > 0, none = back && f && f.front !== 'known' ? (f.front === 'none' ? '; it has no front, so this is only one of its sides' : '; which side is its front is not known, so its heading was taken') : '';
      return { target: [at[0] + look[0] * m, at[1] + look[1] * m, at[2]], layer: back || arrive === 'auto' || arrive === 'entrance' ? 'nearest' : arrive, ...(back ? { side } : {}), arrivedBy: back ? `behind it${none}` : `${round(m, 1)} m in front of it`, place: name, kind: 'entity' };
    }
    if (typeof place === 'string') { const sort = await ofSort(place, arrive); if (sort) return sort; }
    const rec = await E.resolve('place', place, { strict: true, kinds: ['place', 'interior', 'area'] });
    // What the survey of this game build found here (knowledge/arrivals.mjs): a proven point, or why there is none.
    const surveyed = !!rec.arrivalBuild && String(rec.arrivalBuild) === String(s.h?.game_build), points = arrivals(rec), own = recPoint(rec);
    const base = { rec, surveyed, own, place: rec.name, kind: rec.kind, points }, inward = ['auto', 'inside', 'entrance'].includes(arrive);
    if (inward && surveyed && /^a closed room/.test(rec.arrivalException || '')) base.closed = true;
    const room = async () => { const i = rec.kind === 'interior' ? rec : (await E.know()).all('interior', {}).find(x => rec.interiors?.includes(x.id) && (!rec.arrivalPart || x.arrivalPart?.hash === rec.arrivalPart.hash)); return i && { name: i.roomPoints?.[0]?.name, at: i.roomPoints?.[0]?.centre || i.origin || recPoint(i) }; };
    if (arrive === 'behind') {
      // The side away from the street: through the building from its entrance, as far again as its middle lies, and out.
      const door = points.find(p => p.kind === 'entrance')?.pos, side = points.find(p => p.kind === 'street')?.pos, d = door && side ? [side[0] - door[0], side[1] - door[1]] : door && own && flat(door, own) > 4 ? [door[0] - own[0], door[1] - own[1]] : null, m = d && Math.hypot(...d);
      if (!m || !own) throw new GtaError(`"${rec.name}" has no entrance on file that tells its front, so its back is not known. me.goto("${rec.name}", { arrive: "street" }), or me.goto([x, y]) with the point you mean.`);
      // How deep the building is, no file says: backOf measures it there. For half of all places their own point is at the door.
      const n = [d[0] / m, d[1] / m];
      return { ...base, openSky: true, door, inward: [-n[0], -n[1]], target: [door[0] - n[0] * 15, door[1] - n[1] * 15, door[2]], layer: 'nearest', arrivedBy: 'behind it, outdoors, on the far side from its entrance' };
    }
    // A part of the map that is off in free play: it can be had for the visit.
    if (rec.arrivalPart && inward) { const c = await room(); if (c?.at) return { ...base, part: rec.arrivalPart, target: c.at, layer: 'inside', arrivedBy: `inside${c.name ? `, ${c.name}` : ''}: this part of the map (${rec.arrivalPart.name}) is off in free play and was switched on for the visit` }; }
    // Some interiors do not stand on the map but high above it (the Malibu Club at 300 m), entered through a door that
    // moves the player. Under their point is only what the map has there: go inside, to the middle of the first room.
    if (own?.[2] >= 250 && /estimate/.test(rec.arrivalKind || '') && inward) { const c = await room(); if (c?.at) return { ...base, apart: true, target: c.at, layer: 'inside', arrivedBy: `inside${c.name ? `, the middle of ${c.name}` : ''}: this interior stands apart from the map, high above it` }; }
    const pick = kinds => points.find(x => kinds.includes(x.kind.toLowerCase()));
    if (surveyed && rec.arrivalSource && arrive === 'auto') return { ...base, pointed: true, target: vec(rec.arrival), layer: /^inside/.test(rec.arrivalKind) ? 'inside' : 'nearest', arrivedBy: `a point proven on this build: ${rec.arrivalKind} (${rec.arrivalSource})` };
    const typed = arrive === 'inside' ? pick(['inside', 'floor', 'interior']) : arrive === 'street' || arrive === 'ground' ? pick(['street', 'ground', 'outside']) : arrive === 'entrance' ? pick(['entrance', 'door']) : arrive === 'auto' ? pick(['entrance', 'door']) || pick(['inside']) || pick(['arrival']) : null;
    if (typed) return { ...base, pointed: true, target: typed.pos, layer: typed.kind === 'inside' ? 'inside' : 'nearest', arrivedBy: `the record's ${typed.kind} point${typed.note ? ` (${typed.note})` : ''}, the surface nearest its height` };
    // No point inside on file, and a room of it is, close by: the middle of the nearest one, not the ground at its door. That is a shop
    // (the gun shops: 4 to 16 m). A big building has rooms on file up to 200 m away, and its own point lies in it: that point stands.
    if (arrive === 'inside' && rec.kind !== 'interior' && own) {
      const near = (await E.know()).all('interior', {}).filter(x => rec.interiors?.includes(x.id)).map(x => ({ name: x.roomPoints?.[0]?.name, at: x.roomPoints?.[0]?.centre || x.origin || recPoint(x) })).filter(c => c.at).map(c => ({ ...c, m: flat(vec(c.at), own) })).sort((x, y) => x.m - y.m)[0];
      if (near?.m <= 20) return { ...base, pointed: true, target: vec(near.at), layer: 'inside', arrivedBy: `inside${near.name ? `, the middle of ${near.name}` : ', the middle of its room'}` };
    }
    if (!own) throw new GtaError(`"${rec.name}" has no coordinates on file: pass [x, y, z] to me.goto.`);
    if (arrive === 'entrance') throw new GtaError(`"${rec.name}" has no entrance point on file. me.goto("${rec.name}", { arrive: "street" }) lands on the street under its position, { arrive: "inside" } on a floor inside.`);
    // Only the map label is known: it is a point on the map, not a door, and its height says little. The street.
    if (arrive === 'auto' && rec.kind !== 'interior' && /^map label/.test(String(rec.arrivalKind || ''))) return { ...base, target: own, layer: 'street', arrivedBy: 'no entrance is known for this place: the street under its map label' };
    return { ...base, target: own, layer: arrive === 'auto' ? (rec.kind === 'interior' ? 'inside' : 'nearest') : arrive, arrivedBy: `the record's position, its height ${round(own[2], 1)} used as a hint` };
  }

  // ---- parts of the map, doors: on for the visit ----
  const isOn = async h => (await call1('IS_IPL_ACTIVE_HASH', h)) === true;
  async function switchOn(part, at) {
    if (await isOn(part.hash)) return { was: true };
    const home = await me.pos();
    await teleport([at[0], at[1], at[2] + 1], { air: true }); await me.freeze(true);
    kept().parts.push({ ...part, at });
    try {
      await call1('REQUEST_IPL_HASH', part.hash);
      const in_ = async () => { const i = (await globals.world.interior([at[0], at[1], at[2] + 1], { load: true, waitMs: 1000 }).catch(() => null))?.interior; return !!i?.ready; };
      for (let i = 0; i < 12; i++) if (await in_()) return { was: false };
      throw new GtaError(`the part of the map "${part.name}" was asked for and did not come within 12 s`);
    } catch (e) { await call1('REMOVE_IPL_HASH', part.hash).catch(() => {}); kept().parts.pop(); await me.freeze(false); await teleport([home[0], home[1], home[2] - 1], { layer: 'nearest' }).catch(() => {}); throw e; }
    finally { await me.freeze(false).catch(() => {}); }
  }
  // What the visits before this one switched on, once the player is gone from there.
  async function giveBack(pos) {
    const k = kept(), gone = x => flat(x.at, pos) > 120 || Math.abs(x.at[2] - pos[2]) > 60;
    for (const p of k.parts.filter(gone)) await call1('REMOVE_IPL_HASH', p.hash).catch(() => {});
    for (const d of k.doors.filter(gone)) await d.door.release().catch(() => {});  // a door that is not loaded any more is the game's again
    k.parts = k.parts.filter(x => !gone(x)); k.doors = k.doors.filter(x => !gone(x));
  }
  // The shut doors near by that can be reached on foot, all opened at once and held open until the player has left. Only one
  // with a way out behind it counts (a vault may open into the next closed room); without one they are shut again.
  async function openDoor(pos, until) {
    const left = () => until - Date.now(), who = await handleOf(me), floor = [pos[0], pos[1], pos[2] - 1];
    if (left() < 500) return null;
    const near = (await globals.world.doors(me, { radius: 30, max: 12, open: false }).catch(() => [])).filter(d => d.pos && Math.abs(d.pos[2] - pos[2]) < 2.5).slice(0, 4);
    const opened = (await Promise.all(near.map(async d => {
      // The navigation often knows no floor before a shut door: the way to it is felt out.
      const there = flat(d.pos, pos) < 1.5 || (await op('world.stroll', { pos: floor, ignore: who, to: [d.pos[0], d.pos[1], floor[2]], maxMs: Math.max(300, Math.min(2500, left())) }, { timeout: 10000 }).catch(() => null))?.way;
      const r = there && left() > 0 ? await d.open({ instant: true }).catch(() => null) : null;
      return r?.open > 0.5 ? { d, locked: r.wasLocked === true } : null;
    }))).filter(Boolean);
    if (!opened.length) return null;
    kept().doors.push(...opened.map(o => ({ door: o.d, at: o.d.pos })));
    let past = null;
    if (s.h?.simulator) past = { way: true };
    else {
      await sleep(150);
      past = await op('world.stroll', { pos: floor, ignore: who, jumpM: JUMP, maxMs: Math.max(500, Math.min(3000, left())) }, { timeout: 10000 }).catch(() => null);
      if (!past?.way && left() > 500) past = await ctx.wayOut(me, await me.pos(), until).catch(() => null);
    }
    const line = past?.path || [], way = past?.way;
    if (!way || (way.to === 'open ground' && !way.by && (await call1('GET_INTERIOR_FROM_ENTITY', me)))) {
      for (const o of opened) await o.d.release().catch(() => {});
      const k = kept(); k.doors = k.doors.filter(x => !opened.some(o => o.d === x.door));
      return null;
    }
    const by = o => (line.length ? Math.min(...line.map(q => flat(q, o.d.pos))) : flat(o.d.pos, pos)), o = opened.sort((a, b) => by(a) - by(b))[0];
    return { door: o.d.name, id: o.d.id, locked: o.locked, lengthM: round(flat(o.d.pos, pos), 1), pos: o.d.pos };
  }

  // "the beach", "a gas station": no name, but a sort of place.
  async function ofSort(text, arrive) {
    const word = text.trim().toLowerCase().replace(/^(the|a|an|some|any)\s+/, '').replace(/^(nearest|closest|next)\s+/, ''), sort = SORTS.find(([re]) => re.test(word))?.[1];
    if (!sort) return null;
    if (sort.point) return { target: sort.point, layer: ['auto', 'entrance'].includes(arrive) ? 'nearest' : arrive, arrivedBy: `the ${word} people mean first: ${sort.name}`, place: sort.name, kind: 'sort' };
    if (sort.place) return { ...await aim(sort.place, arrive), place: sort.place };
    const K = await E.know(), here = await me.pos(), at = r => r.arrival || r.pos || r.coords;
    const all = K.all('feature', {}).filter(f => f.featureType === sort && at(f));
    if (!all.length) return null;
    const best = all.reduce((m, r) => (flat(at(r), here) < flat(at(m), here) ? r : m)), how = `the nearest ${word} of ${all.length}: ${best.name}`;
    return { target: vec(at(best)), layer: ['auto', 'entrance'].includes(arrive) ? 'nearest' : arrive, arrivedBy: how, place: best.name, kind: 'feature' };
  }

  // ---- landing ----
  // Over the floor of a closed room is no way out of it.
  const leads = async w => (w && !(w.to === 'open ground' && await call1('GET_INTERIOR_FROM_ENTITY', me)) ? w : null);
  const nearestGood = async p => {
    const K = await E.know().catch(() => null), all = K ? [...K.all('place', {}), ...K.all('interior', {})] : [];
    let best = null; for (const r of all) if (r.arrivalProven && Array.isArray(r.arrival)) { const d = Math.hypot(flat(r.arrival, p), r.arrival[2] - (p[2] ?? r.arrival[2])); if (!best || d < best.d) best = { r, d }; }
    return best;
  };
  // The nearest good spot round a landing from which the ground can be walked on: close by first, then wide apart. A part
  // that is shut in is felt out once, and every other spot in it is passed over.
  async function spotWithWay(r, a, reach, until) {
    const z = r.pos[2] - 1, kind = r.surface?.kind, who = await handleOf(me), wide = [[Math.min(reach, 20), 20, 3], [reach, 32, 10], [reach, 40, 25]].slice(0, reach > 60 ? 3 : reach > 20 ? 2 : 1);
    const layer = kind === 'interior' ? { covered: true, flat: true, interior: r.surface.interior || 0 } : kind === 'roof' ? { upM: 15, downM: 20, lowest: (r.streetZ ?? z - 20) + 2.5, jumpM: JUMP } : { covered: a.layer === 'under' && kind !== 'ground' };
    for (const [radius, want, apartM] of wide) {
      if (Date.now() > until) break;
      const w = await op('world.spots', { pos: [r.pos[0], r.pos[1], z], radius, want, apartM, walker: who, ignore: who, maxMs: Math.max(300, until - Date.now()), ...layer }, { timeout: 20000 });
      if (w?.way) return w;
    }
    return null;
  }
  // Under a bridge over water: the bank, higher than the water and lower than the deck.
  async function bank(a, reach, deck, home) {
    const [x, y] = a.target, z = 0.3 + (deck.water ?? 0), who = await handleOf(me);
    let spots = [];
    try {
      await teleport([x, y, z + 4], { air: true, holdMs: 1500 }); await me.freeze(true);
      spots = (await op('world.spots', { pos: [x, y, z], radius: Math.min(80, reach), want: 12, apartM: 4, upM: Math.min(14, (deck.over ?? z + 14) - z - 2.5), lowest: z + 0.3, ignore: who }, { timeout: 15000 })).spots || [];
    } catch { /* none, then */ } finally { await me.freeze(false).catch(() => {}); }
    for (const p of spots.slice(0, 3)) {
      const q = await teleport(p.pos, { layer: 'nearest', spotM: 4, way: true, timeoutMs: 12000 }).catch(() => null);
      if (q && !await call1('IS_ENTITY_IN_WATER', me)) return { ...q, spot: { ...q.spot, offM: flat(q.pos, a.target), insteadBecause: 'there is water' } };
    }
    await teleport([home[0], home[1], home[2] - 1], { layer: 'nearest', spotM: 2 }).catch(() => {});
    return null;
  }
  // Behind a building: outdoors on its far side, at the height of its entrance and not on a roof. Lines from the sky, further and
  // further in from the entrance, tell its depth: the building ends where the ground lies open for 2 m.
  async function backOf(a, home, until = Infinity) {
    const { door } = a, who = await handleOf(me), MOST = 130, STEP = 1;
    let [ix, iy] = a.inward;
    const sky = async (k, aside) => {
      const x = door[0] + ix * k - iy * aside, y = door[1] + iy * k + ix * aside, r = await req('world.raycast', { from: [x, y, door[2] + 90], to: [x, y, door[2] - 8], flags: 'map', ignore: who }, { timeout: 10000 }).catch(() => null);
      return r?.ok && r.value.hit ? r.value.pos[2] - door[2] : null;
    };
    const hold = async (k, up) => { await teleport([door[0] + ix * k, door[1] + iy * k, door[2] + up], { air: true, holdMs: 1500 }); await me.freeze(true); };
    let spots = [], first = null, deep = null;
    const past = (p, k) => (p[0] - door[0]) * ix + (p[1] - door[1]) * iy >= k;
    try {
      for (let from = 0; from < MOST && deep === null && Date.now() < until - 3000; from += 40) {
        await hold(from + 20, 25);
        const lines = () => Promise.all([0, -5, 5].map(w => Promise.all(Array.from({ length: 44 }, (_, i) => sky(from + i * STEP, w)))));
        let rows = await lines();
        // Nothing built within 8 m of the door: its street side is wrong on file, and the building lies the other way.
        if (!from && !rows.some(z => z.slice(0, 9).some(v => v > 2.4))) { ix = -ix; iy = -iy; await hold(20, 25); rows = await lines(); }
        // Something has to stand there first: before the door the ground is open as well. Each line may find the way out.
        for (const z of rows) { let open = 0, seen = from > 0; for (let i = 0; i < z.length; i++) { seen ||= z[i] > 2.4; open = seen && z[i] !== null && Math.abs(z[i]) < 4 && z[i] <= 2.4 ? open + 1 : 0; if (open > 2) { const k = from + i - 2; if (k > 2 && (deep === null || k < deep)) deep = k; break; } } }
      }
      if (deep === null) deep = 10;
      const k = deep + 2;
      a.behind = p => past(p, deep - 1); a.target = [door[0] + ix * k, door[1] + iy * k, door[2]];
      await hold(k, 4);
      spots = (await op('world.spots', { pos: a.target, radius: 40, want: 32, apartM: 3, upM: 4, downM: 5, openSky: true, ignore: who }, { timeout: 15000 })).spots || [];
    } catch { /* none, then */ } finally { await me.freeze(false).catch(() => {}); }
    for (const p of spots.filter(p => a.behind?.(p.pos)).slice(0, 4)) {
      const q = await teleport(p.pos, { layer: 'nearest', spotM: 3, way: true, openSky: true, timeoutMs: 12000 }).catch(() => null);
      if (!q || !a.behind(q.pos)) { if (Date.now() > until - 4000) break; continue; }
      const r = { ...q, spot: { ...q.spot, offM: flat(q.pos, a.target) } };
      if (q.way) return r;
      first ??= r;
      if (Date.now() > until - 4000) break;
    }
    if (!first) await teleport([home[0], home[1], home[2] - 1], { layer: 'nearest', spotM: 2 }).catch(() => {});
    else if (flat(first.pos, await me.pos()) > 1) await teleport([first.pos[0], first.pos[1], first.pos[2] - 1], { layer: 'nearest', spotM: 1 }).catch(() => {});
    return first;
  }
  // The water and the deck over it, from the layers found: "ground 8.8, water 0.3, level -3.8".
  const deckOf = text => { const l = [...String(text).matchAll(/(roof|interior|level|ground|water) (-?[\d.]+)/g)].map(m => [m[1], Number(m[2])]), w = l.find(x => x[0] === 'water')?.[1]; return { water: w === undefined ? undefined : w - 0.3, over: w === undefined ? undefined : l.filter(x => x[0] !== 'water' && x[1] > w + 2.5).map(x => x[1]).sort((p, q) => p - q)[0], wet: w !== undefined }; };
  async function land(a, { within, exact, entity, limit = {} }) {
    if (exact) return await teleport(a.target, { exact: true });
    if (a.layer === 'water') return await teleport(a.target, { layer: 'water', timeoutMs: 15000 });
    const reach = within ?? REACH[a.layer] ?? 45, home = await me.pos();
    const go = (layer, spotM = reach) => teleport(a.target, { layer, spotM, way: true, timeoutMs: 15000, ...(a.openSky ? { openSky: true } : {}), ...(entity ? { entity } : {}) });
    let r;
    try { r = (a.door && await backOf(a, home, limit.until)) || await go(a.layer); }
    catch (e) {
      if (/store for what it draws/.test(e.message)) throw e;
      // It sank in or fell there: that spot is no floor after all, and the next best one is taken.
      const near = /\(failed, (?:not standing|fell)\)/.test(e.message) && !a.pointed && await nearestGood(a.target);
      if (near && near.d < Math.min(reach, 45)) r = await teleport(near.r.arrival, { layer: 'nearest', spotM: 2, way: true, timeoutMs: 12000 }).then(q => ({ ...q, spot: { ...q.spot, offM: flat(q.pos, a.target), insteadBecause: 'the floor does not hold' } }), () => null);
      const bad = !r && /\(failed, (?:not standing|fell)\)/.test(e.message) && Number(/surface at (-?[\d.]+)/.exec(e.message)?.[1] ?? a.target[2] ?? NaN);
      if (Number.isFinite(bad) && bad !== false) r = await teleport(a.target, { layer: a.layer, spotM: reach, way: true, timeoutMs: 15000, off: [[a.target[0], a.target[1], bad, Math.min(6, reach / 2)]], ...(a.openSky || ['auto', 'street', 'ground'].includes(a.layer) ? { openSky: true } : {}), ...(entity ? { entity } : {}) }).catch(() => null);
      if (!r && a.layer === 'under' && /no-spot/.test(e.message)) { const d = deckOf(e.message.split('Layers found')[1]); if (d.wet) r = await bank(a, reach, d, home); }
      // No roof there after all (a sea wall, a jetty): the ground beside it, and the answer says so.
      if (a.layer === 'roof' && /no-spot/.test(e.message)) { r = await go('nearest').catch(() => null); if (r) a.arrivedBy += '; there is no roof to stand on there, so the ground nearest to it'; }
      // A room full of things: another corner of the building, further off.
      if (a.layer === 'inside' && within === undefined && /no-spot/.test(e.message)) r = await go('inside', 30).catch(() => null);
      if (r) { /* found there */ }
      else if (a.layer === 'inside' && a.rec && !a.apart && !a.part) { r = await go('nearest'); a.arrivedBy += '; no floor inside the interior was found, so the surface nearest that height'; }
      else if (a.surveyed && a.rec.arrivalException && !a.rec.arrivalPart) throw new GtaError(`"${a.rec.name}" cannot be arrived at on this build: ${a.rec.arrivalException}. You are where you were. (${e.message.slice(0, 200)})`);
      else { const n = await nearestGood(a.target), sea = /no-spot/.test(e.message) && /top first\): water [-\d.]+\./.test(e.message); throw new GtaError(`me.goto: no good place to stand within ${reach} m of [${a.target.map(v => round(v, 1)).join(', ')}]${sea ? ': there is only water (arrive: "water" goes in to swim)' : ''}. You are where you were.${n ? ` The nearest place that works: "${n.r.name}", ${Math.round(n.d)} m from there: me.goto([${n.r.arrival.map(v => round(v, 1)).join(', ')}]).` : ''} (${e.message.slice(0, 420)})`); }
    }
    limit.until = Math.max(limit.until, Date.now() + LOOK_MS);
    // Shallow water that no line meets (a brook, a wet jetty) is known once one stands in it: then further from there.
    if (!entity && r.surface?.kind !== 'water') {
      const dry = async () => !await call1('IS_ENTITY_IN_WATER', me), first = r, off = [];
      for (const m of [5, 15, 30]) {
        if (m > reach || await dry()) break;
        off.push([r.pos[0], r.pos[1], r.pos[2] - 1, m]);
        const q = await teleport(a.target, { layer: a.layer, spotM: reach, way: true, timeoutMs: 15000, off, ...(a.openSky ? { openSky: true } : {}) }).catch(() => null);
        if (!q) break;
        r = { ...q, spot: { ...q.spot, insteadBecause: 'it is under water' } };
      }
      if (r !== first && !await dry()) r = await teleport([first.pos[0], first.pos[1], first.pos[2] - 1], { layer: 'nearest', spotM: 1, way: true }).then(q => ({ ...q, spot: first.spot }), () => r);
      if (!await dry()) { const d = a.layer === 'under' && deckOf((r.surfaces?.layers || []).map(l => `${l.kind} ${l.z}`).join()), q = d?.wet && await bank(a, reach, d, first.pos); if (q) r = q; else r.wet = true; }
    }
    // Things in a room come in after its floor: standing in one of them, the room is searched again as it is now.
    if (!entity && (r.warnings || []).some(w => /on something low there/.test(w))) r = await go(a.layer).catch(() => r);
    const lone = a.part || a.apart || a.closed;
    if (!lone && !entity && r.way === null && r.wayAsked && r.surface?.kind !== 'water' && limit.until - Date.now() > 1500) {
      // A point of the survey close by, on the same floor: from there a way was found, and often walked.
      const n = r.way === null ? await nearestGood(a.target.length > 2 ? a.target : r.pos) : null, p = n?.r.arrival;
      if (p && flat(p, a.target) < Math.min(reach, 8) && Math.abs(p[2] - (r.pos[2] - 1)) < 1.5) {
        const q = await teleport(p, { layer: 'nearest', spotM: 2, way: true, timeoutMs: 15000 }).catch(() => null), way = q && (q.way ?? await leads((await ctx.wayOut(me, await me.pos(), limit.until).catch(() => null))?.way));
        if (way) r = { ...q, way, spot: { ...q.spot, offM: flat(q.pos, a.target), insteadBecause: 'no way leads out on foot from the point itself' }, chosenBy: r.chosenBy };
        else if (q) await teleport([r.pos[0], r.pos[1], r.pos[2] - 1], { layer: 'nearest', spotM: 1 }).catch(() => {});
      }
    }
    // Shut in a room: a locked door beside it is the quickest way out.
    if (!lone && !entity && r.way === null && r.wayAsked && r.surface?.kind === 'interior') {
      limit.doors = true; limit.spots = spotWithWay(r, a, reach, limit.until).catch(() => null);
      r.opened = await openDoor(r.pos, limit.until);
    }
    // Stuck there: the nearest good spot from which a way does lead out, found from here without going to each.
    // (A closed room, or one apart from the map, has no way out to find.)
    if (!lone && !entity && !r.opened && r.way === null && r.wayAsked && r.surface?.kind !== 'water') {
      const w = await (limit.spots ?? spotWithWay(r, a, reach, limit.until)), spot = w?.way && w.spots[w.way.spot].pos;
      if (spot && flat(spot, r.pos) < 1) r = { ...r, way: w.way };
      else if (spot) {
        try {
          const q = await teleport(spot, { layer: 'nearest', spotM: 3, way: true, timeoutMs: 15000 });
          // The way was felt out from the spot itself: from beside it it has to be found again.
          const way = q.way ?? (flat(q.pos, spot) < 0.5 ? w.way : (await op('world.stroll', { pos: [q.pos[0], q.pos[1], q.pos[2] - 1], ignore: await handleOf(me), jumpM: JUMP, maxMs: 1500 }, { timeout: 5000 }).catch(() => null))?.way ?? null);
          r = { ...q, way, spot: { ...q.spot, offM: Math.hypot(q.pos[0] - a.target[0], q.pos[1] - a.target[1]), insteadBecause: 'no way leads out on foot from the point itself' }, chosenBy: r.chosenBy };
        } catch { /* it came back to the first one */ }
      }
    }
    // Said by where the player is now, not by what was asked for.
    if (!entity && !s.h?.simulator) {
      if (r.way) r.way = await leads(r.way);
      if (a.door) r.notBehind = !a.behind?.(r.pos) || !!await call1('GET_INTERIOR_FROM_ENTITY', me);
      if (a.side) r.notBehind = !a.side(r.pos);
      if (a.layer === 'inside') r.outside = !await until(async () => await call1('GET_INTERIOR_FROM_ENTITY', me), { timeout: 600, every: 100 }).catch(() => null);
      if (a.layer === 'under') {
        const above = async () => { const p = await me.pos(); return !!(await op('world.raycast', { from: [p[0], p[1], p[2] + 1.2], to: [p[0], p[1], p[2] + 60], flags: 'map,objects', ignore: await handleOf(me) }, { timeout: 5000 }).catch(() => ({ hit: true }))).hit; };
        r.beside = !await above();
        // On top of it, with water further down: the bank below instead. The layers are read again, now that all is loaded.
        const d = r.beside ? deckOf(((await globals.world.surfaces(a.target.slice(0, 2)).catch(() => null))?.layers || []).map(l => `${l.kind} ${l.z}`).join()) : {}, z = r.pos[2] - 1;
        if (d.wet && d.over !== undefined && z > d.over - 1.5) { const q = await bank(a, reach, d, r.pos); if (q) { r = q; r.beside = !await above(); } else r.deck = true; }
      }
    }
    return r;
  }

  // ---- company ----
  async function company(w) {
    const out = [], add = async x => {
      if (x === 'followers') { for (const j of await globals.game.jobs()) if (/^follow:/.test(j.name) && j.state === 'running') out.push(new Ped(j.name.slice(7))); return; }
      if (Array.isArray(x)) { for (const y of x) await add(y); return; }
      if (typeof x === 'string') x = await globals.entity(x);
      if (x && !(x instanceof Entity) && Array.isArray(x.peds)) return await add(x.peds);
      if (!(x instanceof Entity)) throw new GtaError('me.goto: with takes a Ped, a Vehicle, a Group, a name, an array of them, or "followers".');
      if (x !== me) out.push(x);
    };
    if (w) await add(w);
    const here = await me.pos(), own = await me.vehicle(), rows = [];
    for (const e of out) {
      if (rows.some(r => r.e.handle === e.handle)) continue;
      if (!await e.exists()) throw new GtaError(`me.goto: ${e.label || e.handle} is not in the world any more.`);
      const [isVeh, isPed, pos, frozen] = await calls([{ name: 'IS_ENTITY_A_VEHICLE', args: [e] }, { name: 'IS_ENTITY_A_PED', args: [e] }, { name: 'GET_ENTITY_COORDS', args: [e, false] }, { name: '_IS_ENTITY_FROZEN', args: [e] }]);
      const in_ = isPed ? await new Ped(e.handle).vehicle() : null;
      rows.push({ e, veh: !!isVeh, pos, frozen: !!frozen, in: in_, seated: !!in_ && (in_.handle === own?.handle || out.some(o => o.handle === in_.handle)) });
    }
    return { rows, here };
  }
  async function bring({ rows, here }, r, heading0, a) {
    const at = await me.pos(), heading = await me.heading(), turn = (heading - heading0) * Math.PI / 180, kind = r.surface?.kind;
    const floor = r.surface?.kind === 'water' ? at[2] - 0.5 : r.spot?.pos[2] ?? at[2] - 1, people = rows.filter(x => !x.veh && !x.seated), cars = rows.filter(x => x.veh), out = [];
    if (people.length) {
      const q = await op('world.spots', { pos: [at[0], at[1], floor], radius: a.layer === 'inside' ? 12 : 20, want: Math.min(32, people.length * 3), apartM: 1.1, ignore: await handleOf(me), off: [[at[0], at[1], floor, 1.0]], covered: kind === 'interior' || kind === 'level', flat: kind === 'interior' || kind === 'roof', ...(kind === 'interior' && r.surface.interior ? { interior: r.surface.interior } : {}) }, { timeout: 20000 });
      const free = [...(q.spots || [])];
      // Each takes the spot nearest to where they stood beside the player, as far as four metres off, turned as the player was.
      for (const x of people) {
        const d = [x.pos[0] - here[0], x.pos[1] - here[1]], m = Math.hypot(...d) || 1, k = Math.min(1, 4 / m), w = [at[0] + k * (d[0] * Math.cos(turn) - d[1] * Math.sin(turn)), at[1] + k * (d[0] * Math.sin(turn) + d[1] * Math.cos(turn))];
        free.sort((p, q2) => flat(p.pos, w) + p.offM * 0.2 - flat(q2.pos, w) - q2.offM * 0.2); x.spot = free.shift();
      }
    }
    // All at once: each is held until its floor is there and watched for a fall, as the player was.
    await Promise.all([...people, ...cars].map(async x => {
      const row = { who: x.e.label || x.e.handle, entity: x.e };
      try {
        // No room beside the player (a mast, a ledge): the ground below them, not where they came from.
        const below = () => teleport([at[0], at[1], floor], { entity: x.e, layer: 'street', spotM: 80, timeoutMs: 12000 }).then(q => ({ ...q, below: true }));
        const t = x.veh ? await teleport([at[0], at[1], floor], { entity: x.e, layer: a.layer === 'inside' || a.layer === 'roof' ? 'street' : 'nearest', spotM: 80, timeoutMs: 12000 }) : !x.spot ? await below() : await teleport(x.spot.pos, { entity: x.e, layer: 'nearest', spotM: 2.5, timeoutMs: 8000 }).catch(below);
        if (!x.veh) await x.e.setHeading(heading).catch(() => {});
        if (x.frozen) await x.e.freeze(true);
        Object.assign(row, { pos: t.pos.map(v => round(v, 1)), fromYouM: round(flat(t.pos, at), 1), state: t.below ? 'partial' : t.state, ...(t.below ? { note: 'no room beside you: they stand on the ground near by' } : {}) });
      } catch (e) { Object.assign(row, { state: 'failed', reason: e.message.slice(0, 260) }); }
      out.push(row);
    }));
    for (const x of rows.filter(x => x.seated)) out.push({ who: x.e.label || x.e.handle, entity: x.e, seated: true, state: (await x.e.vehicle())?.handle === x.in.handle ? 'verified' : 'failed' });
    return out;
  }

  // The nearest place of the same kind whose room the survey of this build has stood in.
  async function openRoom(a, from) {
    const kind = placeKind(a.rec?.wiki?.type ?? '') ?? placeKind(a.rec?.category ?? '') ?? placeKind(String(a.rec?.name ?? '').replace(/^.* (\w+ \w+)$/, '$1')); if (!kind) return null;
    const K = await E.know(), all = placesOfKind(kind, K.all('place', {})).filter(x => x.id !== a.rec.id && /: interior\b/.test(x.arrivalProven || ''));
    return all.sort((x, y) => flat(recPoint(x) ?? [1e6, 1e6], from) - flat(recPoint(y) ?? [1e6, 1e6], from))[0]?.name ?? null;
  }
  async function goto(place, { arrive = 'auto', exact = false, within, with: along, vehicle = true } = {}) {
    if (!ARRIVE.includes(arrive)) throw new GtaError(`me.goto: arrive ${JSON.stringify(arrive)} is not one of ${ARRIVE.join(', ')}.`);
    if (within !== undefined && !(within >= 0 && within <= 80)) throw new GtaError('me.goto: within is 0 to 80 metres, how far from the point a good spot may be.');
    if (typeof vehicle !== 'boolean') throw new GtaError('me.goto: vehicle is true (the one you are in comes along) or false. Another vehicle comes along with { with: car }.');
    const k = kept(), returning = place === 'back';
    let a, last;
    if (returning) {
      last = k.back.at(-1);
      if (!last) throw new GtaError('me.goto("back"): there is nowhere to go back to: no me.goto has moved the player in this game yet.');
      a = { target: [last.pos[0], last.pos[1], last.pos[2] - 1], layer: 'nearest', arrivedBy: 'where the last me.goto started', place: last.place || null, kind: 'back' };
      const there = []; for (const h of along === undefined ? last.with : []) if (await new Entity(h).exists()) there.push(new Entity(h));
      if (there.length) along = there;
    } else a = await aim(place, arrive);
    const party = await company(along), from = await me.pos(), heading0 = await me.heading(), car = await me.vehicle(), warnings = [];
    let vehicleRow = null, parkIt = null;
    if (car && (!vehicle || a.on || (!exact && ['inside', 'roof', 'water'].includes(a.layer)))) {
      // A room or a roof is no place for a car: out of it at once, and it is parked near by.
      await call1('CLEAR_PED_TASKS_IMMEDIATELY', me); await until(async () => !await me.vehicle(), { timeout: 3000 }).catch(() => {});
      if (await me.vehicle()) throw new GtaError(`me.goto: the player could not be taken out of the vehicle, and ${a.on ? 'nobody boards from inside another one' : 'it cannot come along there'}. me.leave() first.`);
      if (vehicle) parkIt = car;
    }
    if (parkIt && !party.rows.some(r => r.e.handle === parkIt.handle)) party.rows.push({ e: parkIt, veh: true, pos: from, frozen: false });
    // A closed room has no way out, and looking for one ends: what is not found ten seconds after the start is said to be missing.
    // A room that takes long to load has used those up by the time one stands in it: it gets LOOK_MS from then on (land).
    let r, part; const limit = { until: Date.now() + 9000 };
    if (a.part) part = await switchOn(a.part, a.target).catch(e => { throw new GtaError(`"${a.rec.name}" is off in free play, and could not be switched on: ${e.message}. You are where you were.`); });
    if (a.on) {
      if (flat(from, a.target) > 60) await teleport([a.target[0], a.target[1], a.target[2] + 25], { air: true, holdMs: 1500 });
      try { const b = await op('world.board', { entity: await handleOf(me), on: await handleOf(a.on), inside: arrive === 'inside' }, { timeout: 20000 }); r = { ...b, pos: b.pos, surface: { kind: 'aboard' }, way: null, state: b.state }; }
      catch (e) {
        const seat = await await (async () => { for (const n of [0, 1, 2, -1]) if (await call1('IS_VEHICLE_SEAT_FREE', a.on, n, false).catch(() => false)) return n; return null; })();
        if (seat === null) { await teleport([from[0], from[1], from[2] - 1], { layer: 'nearest' }).catch(() => {}); throw new GtaError(`me.goto: nobody can stand on ${a.place}, and it has no free seat. You are where you were. (${e.message.slice(0, 220)})`); }
        await call1('SET_PED_INTO_VEHICLE', me, a.on, seat); await until(async () => (await me.vehicle())?.handle === a.on.handle, { timeout: 3000 });
        r = { pos: await me.pos(), surface: { kind: 'seat' }, seat, way: null, state: 'verified' }; a.arrivedBy = `in a seat of ${a.place}: there is no deck to stand on`;
      }
    } else {
      try { r = await land(a, { within, exact, limit }); }
      catch (e) { if (part && !part.was) { await call1('REMOVE_IPL_HASH', a.part.hash).catch(() => {}); k.parts = k.parts.filter(p => p.hash !== a.part.hash); } if (parkIt) await call1('SET_PED_INTO_VEHICLE', me, parkIt, -1).catch(() => {}); throw e; }
    }
    if (returning) { k.back.pop(); if (last.heading !== undefined) { await me.setHeading(last.heading).catch(() => {}); await call1('_RESET_GAMEPLAY_CAM_HEADING_AND_PITCH').catch(() => {}); } }
    else { k.back.push({ pos: from, heading: heading0, with: party.rows.filter(x => x.e.handle !== parkIt?.handle).map(x => x.e.handle), place: null }); if (k.back.length > 20) k.back.shift(); }
    await giveBack(r.pos);

    // On foot, on land, and no way out yet: the doorways and roads further off, then a locked door.
    let way = r.way ?? null, opened = r.opened ?? null;
    if (opened) way = { to: doorWay(opened), lengthM: opened.lengthM, pos: opened.pos };
    const onFoot = !a.on && !exact && r.way !== undefined && r.surface?.kind !== 'water';
    if (onFoot && !way && (a.part || a.apart || a.closed)) warnings.push((a.closed ? 'this is a closed room' : 'this room stands apart from the rest of the map') + ', so no way leads out on foot: me.goto("back") takes you back');
    else if (onFoot && !way && s.h?.game_build && !s.h?.simulator) {
      // Outdoors a way is nearly always there: it gets its look even where the landing itself took long.
      const end = r.surface?.kind === 'interior' ? limit.until : Math.max(limit.until, Date.now() + 2500), w = Date.now() < end ? await ctx.wayOut(me, await me.pos(), end).catch(() => null) : { way: null, cut: true };
      if (w?.way && await leads(w.way)) way = { to: w.way.to, lengthM: w.way.lengthM, pos: w.way.pos, ...(w.way.jumpDownM ? { jumpDownM: w.way.jumpDownM } : {}) };
      if (!way && !limit.doors) { opened = await openDoor(r.pos, limit.until); if (opened) way = { to: doorWay(opened), lengthM: opened.lengthM, pos: opened.pos }; }
      const n = !way && await nearestGood(r.pos), other = n && n.d < 3 ? '. The survey of this build stood here and did find one: await world.footing() looks longer' : n && n.d < 1000 ? `. The nearest place with a way out: "${n.r.name}", ${Math.round(n.d)} m away: me.goto([${n.r.arrival.map(v => round(v, 1)).join(', ')}])` : '';
      if (!way) warnings.push(w?.cut || (w && !w.refused) ? `no way out of here on foot was found${w.cut ? ' in ten seconds' : ''}: me.goto("back") takes you back` + other : 'whether a way leads out of here on foot could not be measured: await world.footing() asks again');
    }
    const brought = party.rows.length ? await bring(party, r, heading0, a) : null;
    if (parkIt) ctx.also?.('me.goto', 'the player got out of the vehicle, and it was parked near by: it cannot come in there');
    if (part && !part.was) ctx.also?.('me.goto', `"${a.rec.name}" is not there in free play: it was switched on`);
    if (opened) ctx.also?.('me.goto', 'a door near by was unlocked, so that there is a way out');
    if (parkIt) { const i = brought.findIndex(b => b.entity?.handle === parkIt.handle); vehicleRow = brought.splice(i, 1)[0]; }
    for (const b of [...(brought || []), ...(vehicleRow ? [vehicleRow] : [])]) if (b.state === 'failed') warnings.push(`${b.who} did not come along: ${b.reason || 'not in the seat any more'}`);

    const surf = r.surface || null, rec = a.rec, own = a.own, z = surf?.z ?? r.spot?.pos[2], offM = r.spot ? r.spot.offM : undefined;
    // An arrival point far from the place's own point may belong to something else of the same name: say so.
    const aside = own ? Math.round(flat(a.target, own)) : 0, far = aside > 100;
    warnings.unshift(...new Set(r.warnings || []));
    // A door or a room on file at a height where nothing is now (an interior that a mission brings in): the nearest
    // surface is then something else, and landing there is not an arrival.
    const missedM = a.pointed && !exact && Number.isFinite(z) ? round(z - a.target[2], 1) : 0, missed = Math.abs(missedM) > 3;
    if (missed) warnings.push(`landed ${Math.abs(missedM)} m ${missedM < 0 ? 'below' : 'above'} the point of "${rec.name}" (its height on file is ${round(a.target[2], 1)}): there is nothing to stand on at that height now, so this is not the place itself`);
    const shifted = offM > (FAR[a.layer] ?? 25);
    if (shifted) warnings.push(`the nearest good place to stand is ${round(offM, 1)} m from the point asked for${r.spot.insteadBecause ? `, because ${r.spot.insteadBecause} there` : ''}`);
    if (a.surveyed && rec.arrivalException && !a.part) warnings.push(`the survey of this build found no good arrival here: ${rec.arrivalException}. Check with world.footing()`);
    if (r.outside) { const other = a.rec ? await openRoom(a, r.pos).catch(() => null) : null; warnings.push(`this is not inside: no floor of the room was found that holds, so it is the nearest good place outside${other ? `. The nearest of its kind with a room: me.goto(${JSON.stringify(other)}, { arrive: "inside" })` : ''}`); }
    if (r.beside) warnings.push(r.deck ? 'this is on top of it, not under it: no good place below was found' : 'this is beside it, not under it: nothing is overhead here');
    if (r.notBehind) warnings.push('this is not behind it: no good place was found on its far side');
    const offZ = !a.pointed && !exact && a.target.length > 2 && ['inside', 'nearest', 'auto', 'roof'].includes(a.layer) && Number.isFinite(z) ? round(z - a.target[2], 1) : 0, otherFloor = Math.abs(offZ) > 3;
    if (otherFloor) warnings.push(`this floor is ${Math.abs(offZ)} m ${offZ < 0 ? 'below' : 'above'} the point asked for: ${a.layer === 'roof' && surf?.kind === 'ground' ? 'the ground, no roof' : 'another storey, or the roof'}`);
    if (r.wet) warnings.push('the feet are in shallow water: no dry place to stand was found near by');
    if (far) warnings.push(`the arrival point is ${aside} m from "${rec.name}"'s own point [${own.map(n => round(n, 1)).join(', ')}]: check it is the place meant (me.goto([${round(own[0], 1)}, ${round(own[1], 1)}], { arrive: "street" }) lands at the place's own point)`);
    const less = far || r.wet || r.outside || r.beside || r.notBehind || otherFloor || missed || shifted || (onFoot && !way && !a.part && !a.apart && !a.closed && !s.h?.simulator) || [...(brought || []), vehicleRow].some(b => b?.state === 'failed');
    return {
      place: a.place, kind: a.kind, pos: r.pos.map(n => round(n, 1)),
      surface: surf ? surf.kind : exact ? 'exact point' : r.spot ? 'ground' : null, surfaceZ: z, ...(r.streetZ !== undefined ? { streetZ: r.streetZ } : {}),
      ...(offM !== undefined ? { offM: round(offM, 1), ...(r.spot.insteadBecause ? { insteadBecause: r.spot.insteadBecause } : {}) } : {}), ...(onFoot ? { way } : {}),
      chosenBy: r.chosenBy || (exact ? 'exact: the point itself' : undefined), arrivedBy: a.arrivedBy,
      surfaces: r.surfaces ? r.surfaces.count : undefined, layers: r.surfaces ? r.surfaces.layers.map(l => `${l.kind} ${round(l.z, 1)}`) : [],
      ...(brought?.length ? { with: brought.map(({ entity: _, ...b }) => b) } : {}), ...(vehicleRow ? { vehicle: (({ entity: _, ...b }) => b)(vehicleRow) } : car && vehicle && !a.on ? { vehicle: { who: car.label || car.handle, state: 'verified', inside: true } } : {}),
      ...(opened ? { opened } : {}), ...(part ? { mapPart: { name: a.part.name, until: 'you go somewhere else' } } : {}), ...(a.on ? { offset: r.offset, speedKmh: r.speedKmh, ...(r.seat !== undefined ? { seat: r.seat } : {}) } : {}),
      collision: r.collision, ...(r.drawnRoom ? { drawnRoom: r.drawnRoom } : {}), ...(r.timings ? { timings: r.timings } : {}), ...(r.interior ? { interior: r.interior } : {}), ...(r.camera ? { camera: r.camera } : {}),
      ...(a.surveyed && rec.arrivalProven && arrive === 'auto' ? { proven: rec.arrivalProven } : {}),
      ...(own ? { arrivalOffM: aside } : {}), state: less && r.state === 'verified' ? 'partial' : r.state,
      ...(warnings.length ? { warnings } : {}),
      ...(rec && rec.kind !== 'interior' && !a.points.length ? { note: 'this record has one point and no entrance on file; check surface, or choose with arrive' } : {}),
    };
  }
  return { into: { Player: { async goto(place, opts) { return await goto(place, opts); } } } };
}

export const checks = [
  { name: 'inside a gun shop is inside, for every shop asked', in: ['game'], changes: true, timeoutS: 150, code: `
      const home = await me.pos(), rows = []; try { for (const n of ["Phil's Ammu-Nation", "Zenon's Pawn Shop", "the nearest gun shop"]) { const r = await me.goto(n, { arrive: "inside" }); const i = await native.GET_INTERIOR_FROM_ENTITY(me); rows.push([n, r.state, r.surface, !!Number(i?.handle ?? i), r.warnings]); await shot(); } } finally { await me.teleport(home); } log(rows);
      return rows.every(r => r[3] || r[1] === "partial") && rows.filter(r => r[3]).length >= 2` },
  { name: 'back returns, twice over, and says when there is nowhere to go back to', in: ['sim'], changes: true, code: `
      const start = await me.pos(), a = await me.goto([-2337.4, -763.5, 10.1]), b = await me.goto("Transport Security"), c = await me.goto("back"), d = await me.goto("back");
      const near = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < 1.5;
      let no = ""; try { for (let i = 0; i < 25; i++) await me.goto("back"); } catch (e) { no = e.message; }
      await expect("back where the last one began", near(c.pos, a.pos)); await expect("and before that", near(d.pos, start)); await expect("then it says so", /nowhere to go back/.test(no)); return true` },
  { name: 'a wrong option is refused before anybody moves', in: ['sim', 'game'], code: `
      const p = await me.pos(), said = []; for (const f of [() => me.goto([0, 0], { arrive: "cellar" }), () => me.goto([0, 0], { within: 500 }), () => me.goto([0, 0], { with: 7 }), () => me.goto([0, 0], { vehicle: "bus" }), () => me.goto([0, 0], { arrive: "aboard" })]) { try { await f(); } catch (e) { said.push(e.message); } }
      const q = await me.pos(); log(said); return said.length === 5 && said.every((m, i) => [/is not one of/, /within is/, /with is/, /vehicle is true/, /needs a boat/][i].test(m)) && Math.hypot(p[0] - q[0], p[1] - q[1]) < 1` },
  { name: 'game: two people come along and stand well, and "back" brings all three home', in: ['game'], changes: true, timeoutS: 120, code: `
      const home = await me.pos(), two = [];
      try {
        await me.goto([-2548, -3208.3]); for (let i = 0; i < 2; i++) two.push(await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00", { hold: true }));
        const from = await me.pos(), r = await me.goto([-1990, -1060], { with: two }), at = await me.pos(), there = [];
        for (const p of [me, ...two]) there.push(await world.footing(p, { settleS: 0.5, way: false }));
        const b = await me.goto("back"), back = await Promise.all([me, ...two].map(p => p.pos()));
        log(JSON.stringify({ with: r.with, there: there.map(f => [f.good, f.problems]), back }));
        await expect("a way out, and nobody left behind", r.way && r.with.length === 2 && r.with.every(w => w.state === "verified"));
        await expect("all three stand well, near each other", there.every(f => f.good && Math.hypot(f.pos[0] - at[0], f.pos[1] - at[1]) < 20));
        await expect("all three are back", back.every(p => Math.hypot(p[0] - from[0], p[1] - from[1]) < 20));
      } finally { for (const p of two) await p.delete().catch(() => {}); await me.teleport(home); } return true` },
  { name: 'game: a car is parked on dry level ground beside the road, and near a roof the player is put on', in: ['game'], changes: true, timeoutS: 120, code: `
      const home = await me.pos(); let car;
      try {
        await me.goto([-2548, -3208.3]); car = await spawn.vehicle("sultan"); const r = await me.goto([-1990, -1060]), v = await me.vehicle(), up = await native.call("IS_VEHICLE_ON_ALL_WHEELS", car), road = await native.call("IS_POINT_ON_ROAD", await car.pos(), "none");
        const t = await me.goto([-2337.4, -763.5], { arrive: "roof" }), f = await world.footing(me, { settleS: 0.5, way: false }), at = await car.pos();
        log(JSON.stringify({ r: [r.pos, r.offM, r.vehicle], up, road, t: [t.pos, t.surface, t.vehicle], at }));
        await expect("the player sits in it, and it stands on its wheels", v?.handle === car.handle && up === true);
        await expect("on the roof on foot", t.surface === "roof" && f.good && !await me.vehicle());
        await expect("the car is parked below, within 100 m", t.vehicle?.state === "verified" && at[2] < f.pos[2] - 3 && Math.hypot(at[0] - f.pos[0], at[1] - f.pos[1]) < 100);
      } finally { if (car) await car.delete().catch(() => {}); await me.teleport(home); } return true` },
  { name: 'game: a part of the map that is off comes on for the visit, and is off again after it', in: ['game'], changes: true, timeoutS: 120, code: `
      const home = await me.pos(), all = (await facts.query("interior", { limit: 2000 })).filter(r => r.arrivalPart), on = r => native.call("IS_IPL_ACTIVE_HASH", r.arrivalPart.hash), r = all[Math.floor(Math.random() * all.length)];
      try { const was = await on(r), g = await me.goto(r), f = await world.footing(me, { settleS: 0.5, way: false }), during = await on(r); await me.goto([-2548, -3208.3]); const after = await on(r);
        log(JSON.stringify([r.id, g.pos, g.surface, f.problems, was, during, after])); await expect(r.id + ": stood well inside, on only meanwhile", f.good && !was && during === true && !after);
      } finally { await me.teleport(home); } return true` },
  { name: 'game: on the deck of a boat on the water, and still there two seconds later', in: ['game'], changes: true, timeoutS: 120, code: `
      const home = await me.pos(); let boat;
      try {
        await me.teleport([-780.4, -1971.1], { layer: "water" }); boat = await spawn.vehicle("flatdeck", { at: [-780.4, -2010, 1], inside: false });
        let z = 99; await until(async () => { const was = z; z = (await boat.pos())[2]; return Math.abs(z - was) < 0.1 && Number(await native.GET_ENTITY_UPRIGHT_VALUE(boat)) > 0.95; }, { timeout: 15000, every: 500 });
        const r = await me.goto(boat, { arrive: "aboard" }); await sleep(2000); const p = await me.pos(), q = await boat.pos(), wet = await native.call("IS_ENTITY_IN_WATER", me);
        log(JSON.stringify([r.pos, r.offset, p, q, wet])); await expect("stands on it, dry", r.surface === "aboard" && Math.hypot(p[0] - q[0], p[1] - q[1]) < 12 && !wet);
      } finally { await me.teleport(home); if (boat) await boat.delete().catch(() => {}); } return true` },
];
