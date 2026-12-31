// "Film a car driving past me": the line past the player, the car with a driver on it, the camera and the video, as one call.
// Without it an agent works out a clear line with rays, a run-up, a camera that sees both, and when to start recording.
const RAD = 180 / Math.PI;
const OPTIONS = ['vehicle', 'of', 'seconds', 'speedKmh', 'otherSide', 'distanceM', 'reverse', 'keep', 'fps', 'maxWidth'];

export const api = [
  { name: 'film.passBy', sig: 'film.passBy({ vehicle = "buffalo", of = me, seconds = 5, speedKmh = 50, otherSide = false, reverse = false, distanceM, keep = true } = {})', in: ['game'],
    returns: '{ path, sheet?, seconds, car: Vehicle, driver: Ped, nearestM, topKmh, offLineM, side, headingDeg, state, reason? }', required: ['state'], changes: 'camera',
    tags: ['film a car driving past', 'drive by', 'drive-by', 'pass by', 'drives past me', 'car passes', 'motorcycle passes', 'from the other side of the road', 'fly past', 'video of a car', 'race past'],
    summary: 'Films a car (or a motorcycle, a truck) driving past someone, and saves the video. The car gets a driver and a clear straight line: along the road when `of` stands beside one, else over the open ground in front of them. The camera stands behind `of`, looks past them and turns with the car. otherSide: true films from across the line, with `of` in the background. reverse: true lets it come from the other end. vehicle: a word, a name, or a Vehicle that exists (with its driver when it has one). The car drives on afterwards, until the next film.passBy takes its place; keep: false takes it and its driver away at once. "verified": it came past within the distance asked, at speed, and the video is on disk.',
    example: 'const r = await film.passBy({ vehicle: "banshee", seconds: 5 }); return r' },
  { name: 'film.walk', sig: 'film.walk({ of = me, seconds = 8, pace = "walk" | "run", from = "behind" | "front" | "side", distanceM = 4, heading } = {})', in: ['game'],
    returns: '{ path, sheet?, seconds, walkedM, topKmh, from, headingDeg, on, state, reason? }', required: ['state'], changes: 'camera',
    tags: ['film me walking', 'video of me walking', 'walking down the street', 'film me running', 'camera in front of me', 'camera moves along', 'tracking shot', 'follow with the camera', 'walk towards the camera', 'filmed from the front', 'filmed from behind', 'let me walk', 'video of a walk'],
    summary: 'Lets the player (or a person: of) walk or run, films it with a camera that moves along, and saves the video with sound. They go along the nearest street, the way they already face, or straight ahead where there is none; heading picks another way. from: where the camera goes along: behind them, in front of them looking back at the face, or beside them. The camera is given back afterwards. "verified": they really went that way at that pace, and the video is on disk. For many shots or people at once: film.take.',
    example: 'return await film.walk({ seconds: 8, from: "front" })' },
];

export function install(ctx) {
  const { also = () => {}, globals, calls, call1, sleep, me, GtaError, Entity, Ped, Vehicle, round } = ctx;
  const along = h => { const a = h / RAD; return { f: [-Math.sin(a), Math.cos(a)], r: [Math.cos(a), Math.sin(a)] }; };
  const number = (v, lo, hi, what) => { if (!(typeof v === 'number' && v >= lo && v <= hi)) throw new GtaError(`film.passBy: ${what} is ${lo} to ${hi}.`); return v; };
  const at = (p, d, fwd, side, z) => [p[0] + d.f[0] * fwd + d.r[0] * side, p[1] + d.f[1] * fwd + d.r[1] * side, z];

  // Is this line free? side: metres to the right of its travel at which the car passes p. The floor is felt at seven places.
  async function free(p, heading, side, back, ahead, ignore) {
    const d = along(heading), W = globals.world, spots = Array.from({ length: 7 }, (_, i) => -back + i * (back + ahead) / 6);
    const floors = await Promise.all(spots.map(async s => { const q = at(p, d, s, side, p[2]); const h = await W.raycast([q[0], q[1], p[2] + 2.5], [q[0], q[1], p[2] - 4], { ignore, solid: true }); return h.hit && !h.entity ? h.pos[2] : null; }));
    if (floors.some(z => z === null) || floors.some((z, i) => i && Math.abs(z - floors[i - 1]) > 1.6)) return null;
    const walls = await Promise.all(spots.slice(1).flatMap((s, i) => [[-1.1, 0.35], [1.1, 0.35], [-1.1, 0.95], [1.1, 0.95], [0, 0.6]].map(([o, up]) => W.raycast(at(p, d, spots[i], side + o, floors[i] + up), at(p, d, s, side + o, floors[i + 1] + up), { ignore, solid: true }))));
    if (walls.some(h => h.hit)) return null;
    return { heading: (heading % 360 + 360) % 360, d, side, start: at(p, d, -back, side, floors[0]), end: at(p, d, ahead, side, floors[6]), floor: floors[3] };
  }
  async function lineFor(p, facing, dist, back, ahead, ignore) {
    const st = await globals.world.street(p).catch(() => null), n = st?.node;
    if (n && n.distanceM < 30) {
      const d = along(n.headingDeg), off = (n.pos[0] - p[0]) * d.r[0] + (n.pos[1] - p[1]) * d.r[1], sg = off < 0 ? -1 : 1, a = Math.abs(off);
      for (const m of [...new Set([dist ?? Math.max(4, a), Math.max(4, a - 2), a + 2])]) for (const [h, s] of [[n.headingDeg, sg * m], [n.headingDeg + 180, -sg * m]]) { const l = await free(p, h, s, back, ahead, ignore); if (l) return { ...l, on: 'the road' }; }
    }
    // Across the view of whoever it passes, first in front of them and then turned away step by step.
    for (const turn of [0, 30, -30, 60, -60, 90, -90, 135, -135, 180]) for (const m of dist ? [dist] : [7, 5]) for (const way of [90, -90]) { const l = await free(p, facing + turn + way, way === 90 ? m : -m, back, ahead, ignore); if (l) return { ...l, on: 'open ground' }; }
    return null;
  }

  async function passBy(o = {}) {
    if (!o || typeof o !== 'object' || Array.isArray(o)) throw new GtaError('film.passBy(options): options is an object.', { fix: 'return await film.passBy({ vehicle: "banshee" })' });
    const extra = Object.keys(o).filter(k => !OPTIONS.includes(k)); if (extra.length) throw new GtaError(`film.passBy: unknown option ${extra.join(', ')}. It takes ${OPTIONS.join(', ')}.`);
    if ('of' in o && !(o.of instanceof Entity)) throw new GtaError('film.passBy({ of }): who it drives past was given but empty or is no entity. Leave it out for the player.');
    const seconds = number(o.seconds ?? 5, 2, 30, 'seconds'), kmh = number(o.speedKmh ?? 50, 10, 200, 'speedKmh'), dist = o.distanceM === undefined ? null : number(o.distanceM, 3, 40, 'distanceM');
    const of = 'of' in o ? o.of : me, v = kmh / 3.6;
    await ctx.readyToFilm('film.passBy', { ...o, seconds });
    // It is beside them a little before the middle of the video; it needs that much room before and after.
    const back = Math.min(60, v * seconds * 0.45), ahead = Math.min(80, v * seconds * 0.6);
    // The car of the film before this one, with its own driver still in it, would stand or drive through the picture.
    let replaced = 0; for (const e of await globals.state.get('made:passby').catch(() => null) ?? []) if (e && e.handle !== o.vehicle?.handle) try { await e.delete(); replaced++; } catch { /* gone already */ }
    const p = await of.pos(), seat = await of.vehicle?.().catch(() => null), mine = seat ? seat : of;
    let line = await lineFor(p, await of.heading(), dist, back, ahead, mine);
    if (!line) throw new GtaError(`film.passBy: no clear straight of ${Math.round(back + ahead)} m past here. Nothing was made. Stand beside an open road, or ask for a lower speedKmh.`);
    if (o.reverse) line = { ...line, heading: (line.heading + 180) % 360, d: along(line.heading + 180), side: -line.side, start: line.end, end: line.start };

    let car = o.vehicle instanceof Vehicle ? o.vehicle : null; const ownCar = !car; let driver = null, ownDriver = false, clip = null, nearest = 1e9, top = 0, off = 0;
    const lens = o.otherSide
      ? at(p, line.d, v * 0.35, line.side + Math.sign(line.side) * 5, line.floor + 1.5)      // across the line, looking back over it
      : at(p, line.d, -1.6, -Math.sign(line.side) * 2.4, p[2] + 0.75);                        // over the shoulder of whoever it passes
    try {
      if (car) { await car.setPos(line.start, { heading: line.heading }); driver = await car.driver().catch(() => null); }
      else car = await globals.spawn.vehicle(o.vehicle ?? 'buffalo', { inside: false, at: line.start, heading: line.heading });
      if (!driver) { driver = await globals.spawn.ped('s_m_x_aa_officeworkermid_00', { at: at(line.start, line.d, 0, -3, line.start[2]) }); ownDriver = true; await car.put(driver, 'driver'); }
      await calls([{ name: 'SET_BLOCKING_OF_NON_TEMPORARY_EVENTS', args: [driver, true] }, { name: 'SET_VEHICLE_ENGINE_ON', args: [car, true, true, false] }]);
      await sleep(700);
      const cam = await globals.timeline.start({ duration: seconds + 20, hold: true, tracks: [{ name: 'pass', kind: 'camera', aim: car, keys: [{ at: 0, pos: lens, target: [0, 0, 0.4], fov: 50 }, { at: seconds + 20, pos: lens, target: [0, 0, 0.4], fov: 50 }] }] });
      try {
        await sleep(500);
        const film = globals.capture.clip({ seconds, ...(o.fps ? { fps: o.fps } : {}), ...(o.maxWidth ? { maxWidth: o.maxWidth } : {}), overlay: false });
        film.catch(() => {});
        // Its velocity is held along the line, frame by frame. Any drive task swerves out for people and cones, 10 m and more; a
        // driver without a task, or with "go forward", drifts, and a motorcycle turns off altogether (20 to 40 m off its line).
        const go = ['SET_ENTITY_VELOCITY', car, [line.d.f[0] * v, line.d.f[1] * v, -0.5]];
        // A velocity alone does not wake a car that stands: the push along its nose does.
        await calls([{ name: 'ACTIVATE_PHYSICS', args: [car] }, { name: 'SET_VEHICLE_FORWARD_SPEED', args: [car, v, false] }]);
        const hold = await globals.game.every(0, [go], { name: 'passby', for: Math.round(1000 * (back + ahead) / v) }).catch(() => null);
        for (const t0 = Date.now(); Date.now() - t0 < seconds * 1000;) { const [m, k, q] = await Promise.all([car.distance(of), car.speed(), car.pos()]); nearest = Math.min(nearest, m); top = Math.max(top, k); off = Math.max(off, Math.abs((q[0] - line.start[0]) * line.d.r[0] + (q[1] - line.start[1]) * line.d.r[1])); await sleep(120); }
        clip = await film; if (hold) await globals.game.stopJob('passby').catch(() => {});
        if (o.keep !== false) await driver.drive(car, { speedKmh: Math.min(kmh, 60) }).catch(() => {});
      } finally { await cam.stop().catch(() => {}); }
      if (replaced) also('film.passBy', 'the car and driver of the film before this one were removed');
      const want = Math.abs(line.side) + 3, came = nearest <= want && top > kmh * 0.7 && off < 4, saved = !!clip?.path;
      const out = { path: clip?.path ?? null, ...(clip?.sheet ? { sheet: clip.sheet } : {}), seconds, car, driver, nearestM: round(nearest, 1), topKmh: Math.round(top), offLineM: round(off, 1), side: o.otherSide ? 'across the line, looking back' : 'over their shoulder', on: line.on, headingDeg: Math.round(line.heading),
        state: came && saved ? 'verified' : 'partial', ...(came && saved ? {} : { reason: !saved ? 'the video was not saved' : `it came no nearer than ${round(nearest, 1)} m, at most ${Math.round(top)} km/h, and left its line by ${round(off, 1)} m` }), ...(replaced ? { replaced: 'the car and driver of the film before this one' } : {}) };
      await globals.state.set('made:passby', o.keep === false ? [] : [...(ownDriver ? [driver] : []), ...(ownCar ? [car] : [])]).catch(() => {});
      if (o.keep === false) { if (ownDriver) await driver.delete().catch(() => {}); if (ownCar) await car.delete().catch(() => {}); delete out.car; delete out.driver; }
      return out;
    } catch (e) {
      if (ownDriver && driver) await driver.delete().catch(() => {});
      if (ownCar && car) await car.delete().catch(() => {});
      throw e;
    }
  }
  const WALK = ['of', 'seconds', 'pace', 'from', 'distanceM', 'heading', 'fps', 'maxWidth'], FROM = { behind: 180, front: 0, side: 90 };
  async function walk(o = {}) {
    if (!o || typeof o !== 'object' || Array.isArray(o)) throw new GtaError('film.walk(options): options is an object.', { fix: 'return await film.walk({ seconds: 8 })' });
    const say = m => new GtaError(`film.walk: ${m}`), extra = Object.keys(o).filter(k => !WALK.includes(k)); if (extra.length) throw say(`unknown option ${extra.join(', ')}. It takes ${WALK.join(', ')}.`);
    if ('of' in o && !(o.of instanceof Ped)) throw say('of is who walks, and it was given but empty or is nobody. Leave it out for the player.');
    const of = 'of' in o ? o.of : me, mine = of.handle === me.handle, seconds = o.seconds ?? 8, pace = o.pace ?? 'walk', from = o.from ?? 'behind', far = o.distanceM ?? 4;
    if (!(seconds >= 2 && seconds <= 30)) throw say('seconds is 2 to 30.'); if (!(pace in { walk: 1, run: 1 })) throw say('pace is "walk" or "run".'); if (!Object.hasOwn(FROM, from)) throw say('from is "behind", "front" or "side".');
    if (!(far >= 1.5 && far <= 20)) throw say('distanceM is 1.5 to 20.'); if (o.heading !== undefined && !Number.isFinite(o.heading)) throw say('heading is degrees.');
    await ctx.readyToFilm('film.walk', { ...o, seconds });
    if (await of.vehicle()) { await (mine ? me.leave() : of.getOut()); await sleep(600); }
    const p = await of.pos(), facing = await of.heading(), long = Math.min(60, seconds * (pace === 'run' ? 5.5 : 1.7) + 2), st = o.heading === undefined ? await globals.world.street(p).catch(() => null) : null, road = st?.node && st.node.distanceM < 40 ? st.node.headingDeg : null;
    const apart = h => Math.abs(((h - facing + 540) % 360 + 360) % 360 - 180);
    // Along the street, the way they face first; what is free the furthest wins, and a little aside of a post is as good.
    const ways = o.heading !== undefined ? [o.heading] : (road === null ? [facing, facing + 90, facing - 90, facing + 180] : [road, road + 180].sort((a, b) => apart(a) - apart(b))).flatMap(h => [h, h + 10, h - 10]);
    const room = async h => { const d = along(h), hits = await Promise.all([[0, -0.3], [0, 0.4], [0.35, 0], [-0.35, 0]].map(([side, up]) => globals.world.raycast(at(p, d, 0.3, side, p[2] + up), at(p, d, long, side, p[2] + up), { ignore: of, solid: true }).catch(() => null))); return Math.min(...hits.map(x => x?.hit ? x.distanceM : long)); };
    let way = null; for (const h of ways) { const m = await room(h); if (!way || m > way.m + 3) way = { h: (h % 360 + 360) % 360, m }; if (m >= long) break; }
    const d = along(way.h); await of.setHeading(way.h); await sleep(250);
    const cam = await globals.cam.orbit(of, { seconds: seconds + 12, radius: far, height: 0.7, degrees: 1, startDeg: FROM[from], lookHeight: 0.3 });
    let clip = null, top = 0, gone = 0, prev = await of.pos(); const begin = prev;
    try {
      await sleep(400);
      // Into their stride before the recording starts, and out of it after the end.
      // The game reads the stick from the camera that is drawn, so toward the lens is "back".
      const f = (await globals.spatial.view()).forward, n = Math.hypot(f[0], f[1]) || 1, size = pace === 'run' ? 1 : 0.5, y = (d.f[0] * f[0] + d.f[1] * f[1]) / n * size, x = (d.f[0] * f[1] - d.f[1] * f[0]) / n * size, stick = {};
      if (Math.abs(y) > 0.05) stick[y > 0 ? 'forward' : 'back'] = Math.abs(y); if (Math.abs(x) > 0.05) stick[x > 0 ? 'right' : 'left'] = Math.abs(x); if (pace === 'run') stick.sprint = 1;
      const go = mine ? me.press(stick, { seconds: seconds + 2.5 }) : call1('TASK_GO_TO_COORD_ANY_MEANS', of, at(p, d, seconds * 8, 0, p[2]), pace === 'run' ? 3 : 1, 'none', false, 0x00104083, -1); go.catch(() => {});
      await sleep(700);
      const film = globals.capture.clip({ seconds, ...(o.fps ? { fps: o.fps } : {}), ...(o.maxWidth ? { maxWidth: o.maxWidth } : {}), overlay: false }); film.catch(() => {});
      for (const t0 = Date.now(); Date.now() - t0 < seconds * 1000;) { await sleep(150); const [q, k] = await Promise.all([of.pos(), of.speed()]); gone += Math.hypot(q[0] - prev[0], q[1] - prev[1]); prev = q; top = Math.max(top, k); }
      clip = await film; await go; if (!mine) await of.stop().catch(() => {});
    } finally { await cam.stop().catch(() => {}); await globals.cam.release().catch(() => {}); }
    const m = (prev[0] - begin[0]) * d.f[0] + (prev[1] - begin[1]) * d.f[1], went = m > seconds * (pace === 'run' ? 2.2 : 0.7), saved = !!clip?.path;
    return { path: clip?.path ?? null, ...(clip?.sheet ? { sheet: clip.sheet } : {}), seconds, walkedM: round(m, 1), topKmh: round(top, 1), from, headingDeg: Math.round(way.h), on: o.heading !== undefined ? 'the heading asked for' : road === null ? 'open ground' : 'the street',
      state: went && saved ? 'verified' : 'partial', ...(went && saved ? {} : { reason: !saved ? 'the video was not saved' : `they came only ${round(m, 1)} m: something stands in the way${way.m < long ? ` after ${round(way.m, 1)} m` : ''}. Another heading, or another place` }) };
  }
  return { into: { film: { passBy, walk } } };
}

const OPEN = 'await me.teleport([-3118.5, -3378.4, 5.4]); await me.setHeading(0); await sleep(1500); ';
export const checks = [
  { name: 'a car and then a motorcycle drive past the player, filmed from both sides', in: ['game'], changes: true, timeoutS: 90, code: 'const home = await me.pos(); try { ' + OPEN + 'const a = await film.passBy({ vehicle: "banshee", keep: false }), b = await film.passBy({ vehicle: "motorcycle", otherSide: true, keep: false }); log(a, b); return a.state === "verified" && b.state === "verified" && a.path !== b.path && a.nearestM < 12; } finally { await me.teleport(home); }' },
  { name: 'the player walks away from the camera, then runs toward it', in: ['game'], changes: true, timeoutS: 80, code: 'const home = await me.pos(); try { ' + OPEN + 'const a = await film.walk({ seconds: 5 }), v = []; const run = film.walk({ seconds: 5, pace: "run", from: "front" }); for (let i = 0; i < 12; i++) { await sleep(500); const w = await spatial.view(), p = await me.pos(), ax = await spatial.axes(me), k = await me.speed(), d = w.pos.map((x, j) => x - p[j]); if (k > 8) v.push((d[0] * ax.forward[0] + d[1] * ax.forward[1]) / Math.hypot(...d)); } const b = await run; log(a, b, v.map(x => +x.toFixed(2))); return a.state === "verified" && b.state === "verified" && b.topKmh > a.topKmh + 4 && v.filter(x => x > 0.5).length > v.length / 2; } finally { await me.teleport(home); }' },
  { name: 'a walk that cannot be filmed is refused', changes: false, code: 'const say = async f => { try { await f(); return ""; } catch (e) { return e.message; } }; const a = await say(() => film.walk({ of: undefined })), b = await say(() => film.walk({ from: "mars" })), c = await say(() => film.walk({ speed: 1 })); log(a, b, c); return /given but empty/.test(a) && /behind/.test(b) && /no option/.test(c)' },
  { name: 'a pass that cannot be is refused before anything is made', changes: false, code: 'const say = async f => { try { await f(); return ""; } catch (e) { return e.message; } }; const a = await say(() => film.passBy({ seconds: 900 })), b = await say(() => film.passBy({ of: undefined })), c = await say(() => film.passBy({ camera: 1 })); log(a, b, c); return /2 to 30/.test(a) && /of/.test(b) && /no option/.test(c)' },
];
