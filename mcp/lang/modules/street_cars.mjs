// Cars placed as people say it, where each agent used to work out headings and lanes by itself: side by side for a race, in a
// queue, or right across the street so that nobody passes; and a car on its roof or back on its wheels.
import { tidy } from '../check_tidy.mjs';
const WAYS = ['beside', 'queue', 'across'], ONTO = { roof: 180, wheels: 0 }, RAD = 57.29578;

export const api = [
  { name: 'spawn.onStreet', sig: 'spawn.onStreet(what, { count, way = "beside" | "queue" | "across", aheadM = 15, of = me, gapM } = {})', returns: '{ vehicles: Vehicle[], way, at, heading, streetM: { left, right }, openM?, state, reason? }', required: ['vehicles', 'state'], changes: 'vehicles',
    tags: ['road block', 'roadblock', 'block the street', 'block the road', 'close the road', 'police barricade', 'start of a race', 'starting grid', 'side by side', 'next to each other on the road', 'street race', 'convoy', 'traffic jam', 'cars in a row on the street', 'parked across the road'],
    summary: 'Vehicles on the street the player is on (or the nearest one), aheadM metres further the way the player faces, set by the street\'s own direction. way: "beside" side by side, all facing down the street away from the player (a race start); "queue" one behind another; "across" turned broadside from kerb to kerb, as a road block. what: a model or an everyday word ("police car"), or a list to take turns with; count: by default 2, across as many as close the street. heading is the way down the street, for driving off: world.spot(at, { heading, ahead: 200 }).pos. openM: the widest gap a car could still use, across only. They stand empty: car.put(ped, "driver"), then ped.drive(car).',
    example: 'const r = await spawn.onStreet("police car", { way: "across", aheadM: 25 }); return r' },
  { name: 'Vehicle.flip', sig: 'vehicle.flip(onto = "roof" | "wheels")', returns: '{ onto, lies, state, reason? }', changes: 'vehicle position', required: ['state'],
    tags: ['upside down', 'turn the car over', 'on its roof', 'flip the car', 'flip it back', 'back on its wheels', 'overturned', 'rolled over', 'turn it the right way up', 'crashed car'],
    summary: 'Lay a vehicle on its roof, or set one that lies on its roof or side back on its wheels, in its own place and without a jump: it is let down from a hand above the ground and read again once it has come to rest. lies: how it lies then. For a stunt in the air: entity.push({ up, spin }).',
    example: 'const car = await spawn.vehicle("bogan", { inside: false }); const a = await car.flip("roof"); return [a, await car.flip("wheels")]' },
];

export function install({ globals, call1, calls, sleep, GtaError, Vehicle, Entity, round, point, me }) {
  const known = (o, list, what) => { const bad = Object.keys(o ?? {}).filter(k => !list.includes(k)); if (bad.length) throw new GtaError(`${what}: unknown option ${bad.join(', ')}. It takes ${list.join(', ')}.`); };
  const num = (v, lo, hi, what) => { if (!(Number.isFinite(v) && v >= lo && v <= hi)) throw new GtaError(`${what} is ${lo} to ${hi}.`); return v; };
  const flat = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]), fwd = h => [-Math.sin(h / RAD), Math.cos(h / RAD)];
  const off = (p, h, ahead, right) => { const f = fwd(h); return [p[0] + f[0] * ahead + f[1] * right, p[1] + f[1] * ahead - f[0] * right, p[2]]; };
  const floor = async p => { const g = await globals.world.raycast([p[0], p[1], p[2] + 3], [p[0], p[1], p[2] - 6], { solid: true, flags: 'map' }).catch(() => null); return g?.hit ? [p[0], p[1], g.pos[2]] : p; };

  async function onStreet(what, o = {}) {
    known(o, ['count', 'way', 'aheadM', 'of', 'gapM'], 'spawn.onStreet');
    if (what === undefined || what === null || Array.isArray(what) && !what.length) throw new GtaError('spawn.onStreet(what): a model or a word, or a list of them.', { fix: 'return await spawn.onStreet("police car", { way: "across" })' });
    if ('of' in o && (o.of === undefined || o.of === null)) throw new GtaError(`spawn.onStreet: of was given but empty (${o.of}). Leave it out for the player.`);
    const way = o.way ?? 'beside', aheadM = num(o.aheadM ?? 15, 0, 300, 'spawn.onStreet: aheadM'), list = [].concat(what);
    if (!WAYS.includes(way)) throw new GtaError(`spawn.onStreet: way is ${WAYS.join(', ')}.`);
    if (o.count !== undefined && !(Number.isInteger(o.count) && o.count >= 1 && o.count <= 12)) throw new GtaError('spawn.onStreet: count is 1 to 12.');
    const who = 'of' in o ? o.of : me, from = await point(who), face = who instanceof Entity ? await who.heading() : await me.heading();
    const sim = !!(await globals.game.status().catch(() => null))?.simulator, st = sim ? { node: { pos: from, headingDeg: face, distanceM: 0 } } : await globals.world.street(from, { lineM: Math.min(600, aheadM + 40) });
    if (!st.node || st.node.distanceM > 60) throw new GtaError('spawn.onStreet: no street within 60 m. me.goto a street first, or { of: (await world.roadSpot({ minM: 5 })).pos }.');
    // Along the street's own line, the way the player faces.
    const a = fwd(st.node.headingDeg), f = fwd(face), sense = a[0] * f[0] + a[1] * f[1] >= 0 ? 0 : 180;
    let at = st.node.pos, heading = (st.node.headingDeg + sense) % 360;
    const line = st.line?.length > 1 ? st.line : null;
    if (line) {
      const g = fwd(heading), pts = (line.at(-1)[0] - line[0][0]) * g[0] + (line.at(-1)[1] - line[0][1]) * g[1] >= 0 ? line : line.slice().reverse();
      let best = { d: Infinity };
      for (let i = 0; i < pts.length - 1; i++) { const p = pts[i], q = pts[i + 1], L = flat(p, q) || 1, t = Math.max(0, Math.min(1, ((from[0] - p[0]) * (q[0] - p[0]) + (from[1] - p[1]) * (q[1] - p[1])) / L / L)), c = p.map((v, k) => v + (q[k] - v) * t), d = flat(c, from); if (d < best.d) best = { d, i, c }; }
      let left = aheadM, p = best.c, i = best.i;
      for (; i < pts.length - 2 && flat(p, pts[i + 1]) < left; i++) { left -= flat(p, pts[i + 1]); p = pts[i + 1]; }
      const q = pts[i + 1], L = flat(p, q); if (L > 0.5) heading = (Math.atan2(p[0] - q[0], q[1] - p[1]) * RAD + 360) % 360;
      const u = fwd(heading), dz = L > 0.5 ? (q[2] - p[2]) / L : 0; at = [p[0] + u[0] * left, p[1] + u[1] * left, p[2] + dz * left];
    } else at = off(at, heading, aheadM, 0);
    // How far the carriageway reaches to both sides of the line there.
    const feel = async side => { const on = await Promise.all(Array.from({ length: 14 }, (_, i) => globals.world.street(off(at, heading, 0, side * (i + 1))).then(r => !!r.onRoad, () => false))); let n = 0; while (n < on.length && on[n]) n++; return n; };
    let [l, r] = await Promise.all([feel(-1), feel(1)]); const felt = l + r >= 3; if (!felt) l = r = 4;
    const vehicles = [], mid = (r - l) / 2;
    const put = async (i, ahead, right, h) => { const p = await floor(off(at, heading, ahead, right)); const v = await globals.spawn.vehicle(list[i % list.length], { at: p, heading: (h % 360 + 360) % 360, inside: false, keepPrevious: true }); vehicles.push(v); return v; };
    let openM;
    try {
      // The first one tells the size of all.
      const first = await put(0, 0, mid, way === 'across' ? heading + 90 : heading), size = (await globals.spatial.box(first)).size, [w, long] = size, step = way === 'across' ? long + (o.gapM ?? 0.6) : way === 'beside' ? w + (o.gapM ?? 1.2) : long + (o.gapM ?? 3);
      const n = o.count ?? (way === 'across' ? Math.max(1, Math.min(6, Math.ceil((l + r - 1.6) / step))) : 2);
      // Fewer than fill the street are spread over it, so that what stays open is shared out.
      const apart = way === 'across' && o.gapM === undefined ? Math.max(step, (l + r) / n) : step;
      const spots = Array.from({ length: n }, (_, i) => (way === 'queue' ? [i * step, r > 2.5 ? r / 2 : mid] : [0, mid + (i - (n - 1) / 2) * apart]));
      // By its place alone, which stands it on the floor there: with its middle put at the height of the street it was in the ground to
      // the doors, and every second one fell through (2026-12-29).
      const stand = async (v, i) => { const [x, y] = off(at, heading, ...spots[i]); return await v.setPos(sim ? await floor(off(at, heading, ...spots[i])) : [x, y], { heading: (way === 'across' ? heading + 90 : heading) % 360 }); };
      await stand(first, 0);
      for (let i = 1; i < n; i++) await put(i, ...spots[i], way === 'across' ? heading + 90 : heading);
      if (way === 'across') openM = round(Math.max(apart - long, l + mid - (n - 1) / 2 * apart - long / 2 , 0), 1);
      await sleep(700);
      let good = 0, wrong = [];
      // Something may have driven into one meanwhile: it is put back once.
      for (let again = 0; again < 2; again++) {
      good = 0; wrong = []; const off_ = [];
      for (const [i, v] of vehicles.entries()) { const p = await v.pos(), h = await v.heading(), want = off(at, heading, ...spots[i]), turned = Math.abs((h - (way === 'across' ? heading + 90 : heading) + 540) % 360 - 180); if (flat(p, want) < 1.5 && turned < 15) good++; else { off_.push([i, v]); wrong.push(`car ${i + 1} stands ${round(flat(p, want), 1)} m off and turned ${round(turned, 0)} degrees: something ran into it`); } }
      if (!off_.length || again) break;
      for (const [i, v] of off_) await stand(v, i);
      await sleep(500);
      }
      if (sim) return { vehicles, way, at: at.map(v => round(v, 2)), heading: round(heading, 1), streetM: { left: l, right: r }, state: 'unsupported', reason: 'the simulator has no streets: the cars stand ahead of the player there; in the game this same call sets them on the street, and checks it. Nothing else is needed.' };
      const open = openM > 2.2, ok = good === n && !open;
      return { vehicles, way, at: at.map(v => round(v, 2)), heading: round(heading, 1), streetM: { left: l, right: r }, ...(openM !== undefined ? { openM } : {}), state: ok ? 'verified' : 'partial', ...(ok ? {} : { reason: wrong[0] ?? `a car still fits through a gap of ${openM} m: count ${n + 1} closes it` }), ...(felt ? {} : { note: 'how wide the street is could not be read here; 8 m was taken' }) };
    } catch (e) { for (const v of vehicles) await v.delete({ force: true }).catch(() => {}); throw e; }
  }

  const lying = async car => { const up = (await globals.spatial.axes(car)).up[2]; return { up, lies: up > 0.7 ? 'wheels' : up < -0.6 ? 'roof' : 'side' }; };
  const rest = async (car, ms) => { let still = 0, was = 9; for (const end = Date.now() + ms; Date.now() < end && still < 5; await sleep(100)) { const v = await car.speed(), u = (await globals.spatial.axes(car)).up[2]; still = v < 0.3 && Math.abs(u - was) < 0.004 ? still + 1 : 0; was = u; } };
  async function flip(car, onto = 'roof') {
    if (!(onto in ONTO)) throw new GtaError(`vehicle.flip(onto): ${Object.keys(ONTO).join(', ')}, not ${JSON.stringify(onto)}.`);
    const head = await car.heading() / RAD, start = await car.pos(), box = await globals.spatial.box(car), [lo, hi] = [box.min, box.max];
    // How far its middle is above the ground when it lies so.
    const high = onto === 'roof' ? hi[2] : -lo[2];
    const h = await globals.world.raycast([start[0], start[1], start[2] + 1], [start[0], start[1], start[2] - 10], { ignore: car, solid: true }).catch(() => null), ground = h?.hit ? h.pos[2] : start[2] - (-lo[2]);
    let now;
    for (const lift of [0.08, 0.02, 0.15]) {
      await calls([{ name: 'FREEZE_ENTITY_POSITION', args: [car, false] }, { name: 'SET_ENTITY_COORDS_NO_OFFSET', args: [car, [start[0], start[1], ground + high + lift], false, false, false, -1] }, { name: 'SET_ENTITY_ROTATION', args: [car, [0, ONTO[onto] / RAD, head], 2, true] }, { name: 'SET_ENTITY_VELOCITY', args: [car, [0, 0, -0.3]] }, { name: 'SET_ENTITY_ANGULAR_VELOCITY', args: [car, [0, 0, 0]] }]);
      if (onto === 'wheels') await call1('SET_VEHICLE_ON_GROUND_PROPERLY', car, true, false, false).catch(() => {});
      // What would roll it over again is taken out while it settles.
      if (onto === 'roof') for (const end = Date.now() + 1500; Date.now() < end; await sleep(60)) await call1('SET_ENTITY_ANGULAR_VELOCITY', car, [0, 0, 0]);
      await sleep(150); await rest(car, 4000); now = await lying(car);
      if (now.lies === onto) break;
    }
    const p = await car.pos(), moved = Math.hypot(...p.map((v, i) => v - start[i])), ok = now.lies === onto && moved < 4;
    if (!ok && (await globals.game.status().catch(() => null))?.simulator) return { onto, lies: now.lies, state: 'unsupported', reason: 'the simulator has no falling cars; in the game this same call does it, and checks it. Nothing else is needed.' };
    return { onto, lies: now.lies, state: ok ? 'verified' : now.lies === onto ? 'partial' : 'failed', ...(ok ? {} : { reason: now.lies === onto ? `it lies as asked, ${round(moved, 1)} m from where it stood` : `it came to rest on its ${now.lies}: something may stand beside it, or the ground is steep` }) };
  }
  return { into: { spawn: { async onStreet(what, o) { return await onStreet(what, o); } }, Vehicle: { async flip(onto) { return await flip(this, onto); } } } };
}

const ROAD = 'const road = await world.roadSpot({ minM: 5, maxM: 150 }); await me.teleport(road.pos); await me.setHeading(road.headingDeg);';
export const checks = [
  { name: 'a road block closes the street from kerb to kerb', in: ['game'], changes: true, timeoutS: 50, code: tidy(`${ROAD} const r = await spawn.onStreet("police car", { way: "across", aheadM: 25 }), off = []; for (const c of r.vehicles) off.push(Math.round(Math.abs((await c.heading() - r.heading + 360) % 180 - 90))); await shot(); log(r, off); return r.state === "verified" && r.openM < 2.2 && off.every(d => d < 15);`) },
  { name: 'two cars stand side by side down the street', in: ['game'], changes: true, timeoutS: 50, code: tidy(`${ROAD} const r = await spawn.onStreet(["bogan", "lowline"], { aheadM: 12 }), [a, b] = r.vehicles, d = await a.distance(b), turned = Math.abs((await a.heading() - await b.heading() + 540) % 360 - 180); await shot(); log(r, d, turned); return r.state === "verified" && d > 2 && d < 5 && turned < 5;`) },
  { name: 'a car is laid on its roof and back on its wheels, twice', in: ['game'], changes: true, timeoutS: 60, code: tidy('const car = await spawn.vehicle("bogan", { inside: false }), a = await car.flip("roof"); await shot(); const b = await car.flip("wheels"), c = await car.flip("roof"), d = await car.flip("wheels"); log(a, b, c, d); return [a, b, c, d].every(r => r.state === "verified");') },
  { name: 'a way or a side nobody knows is refused', changes: false, in: ['sim', 'game'], code: 'const said = []; for (const f of [() => spawn.onStreet("bogan", { way: "up" }), () => spawn.onStreet("bogan", { count: 40 }), () => spawn.onStreet()]) { try { await f(); } catch (e) { said.push(e.message); } } log(said); return said.length === 3 && /way is/.test(said[0]) && /count is/.test(said[1]);' },
];
