// A task starting is not a trip ending. Keep the existing driving policy in Ped.drive;
// use identical, independent observations when the user is driving instead.
const tags = ['drive', 'driver', 'route', 'waypoint', 'trip', 'destination', 'passenger', 'arrive', 'arrival', 'stops', 'car'];
const returns = '{ state, arrived, reached, total, legs, elapsedMs, reason?, stopTask? }';
const required = ['state', 'arrived', 'reached', 'total', 'legs'];
export const api = [{
  name: 'journey.plan', sig: 'journey.plan(stops, { radiusM = 15, settleMs = 750 } = {})', tags,
  returns: '{ stops, places, warnings }', required: ['stops', 'warnings'],
  summary: 'Check the whole route before moving. Each stop: world [x,y,z] in metres, a place name, or { at, radiusM?, settleMs? }. Consecutive 3D zones must not touch. Via points are pass-through by default; settleMs is the final stopped interval. No road or entrance guarantee. Coordinates work offline. Pass the resolved .stops to drive or watch.',
  example: 'return await journey.plan([[50,0,4], { at: [50,70,4], radiusM: 12 }])',
}, {
  name: 'journey.drive', sig: 'journey.drive(driver, car, stops, { passenger, speedKmh = 45, style = "calm", radiusM = 15, settleMs = 750, timeoutMs = 60000, stallMs = 15000, everyMs = 250 } = {})',
  tags: [...tags, 'autopilot', 'chauffeur'], changes: 'driver tasks and car position', returns, required,
  summary: 'An NPC already at the wheel of a known car visits journey.plan stops in order. Checks the driver, optional passenger in the same seat (e.g. me), speed and actual 3D position in each sample. Must start outside, then enter, each zone. Final stop requires ≤2 km/h across settleMs (0 for a pass). Inspect arrived, legs and reason. On failure requests a task clear only if the NPC still drives; not rollback. Give run extra timeout for dispatch and cleanup.',
  example: 'const car = await me.vehicle(); if (!car || await me.seat() === -1) return "Start as a passenger"; return await journey.drive(await car.driver(), car, ["VCIA Central Terminal"], { passenger: me })',
}, {
  name: 'journey.watch', sig: 'journey.watch(driver, car, stops, { passenger, radiusM = 15, settleMs = 750, timeoutMs = 60000, stallMs = 15000, everyMs = 250 } = {})',
  tags: [...tags, 'turn', 'motion', 'measure'], returns, required,
  summary: 'Read-only journey.drive checks for your own drive or another script. Counts only sampled entries in order; speed alone never passes. Legs include nearest 3D distance, sampled travel, heading change and dwell. Does not dispatch or stop a task.',
  example: 'const car = await me.vehicle(); if (!car) return "Start at the wheel"; const [x,y,z] = await car.pos(); return await journey.watch(me, car, [[x+60,y,z]], { settleMs: 0 })',
}];

const xyz = v => Array.isArray(v) && v.length === 3 && [v[0], v[1], v[2]].every(n => Number.isFinite(n) && Number.isFinite(Math.fround(n)));
const distance = (a, b) => Math.hypot(a[0]-b[0], a[1]-b[1], a[2]-b[2]);
const planKeys = ['radiusM', 'settleMs'];
const watchKeys = [...planKeys, 'passenger', 'timeoutMs', 'stallMs', 'everyMs'];
const driveKeys = [...watchKeys, 'speedKmh', 'style'];

export function install({ E, s, Ped, Vehicle, files, handleOf, calls, sleep, GtaError, deg }, now = () => E?.bridge?.clock?.() ?? performance.now()) {
  const scriptClock = () => E?.bridge?.clock?.() ?? Date.now();  // the clock of s.deadline: it stands still while the game is paused
  const active = new Set();
  const fail = why => { throw new GtaError('journey: ' + why); };
  function options(value, keys) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) fail('expected an options object.');
    const unknown = Object.keys(value).filter(k => !keys.includes(k));
    if (unknown.length) fail('unknown option ' + unknown.join(', ') + '; choose from ' + keys.join(', ') + '.');
    return value;
  }
  function limit(name, n, min, max, integer = true) {
    if (!(integer ? Number.isInteger(n) : Number.isFinite(n)) || n < min || n > max)
      fail(name + ' must be ' + (integer ? 'an integer ' : '') + 'in ' + min + '..' + max + '.');
    return n;
  }
  async function resolveStops(stops, opts = {}) {
    const { radiusM = 15, settleMs = 750 } = options(opts, planKeys);
    limit('radiusM', radiusM, 1, 200, false);
    limit('settleMs', settleMs, 0, 30000);
    if (!Array.isArray(stops) || !stops.length || stops.length > 16)
      fail('use 1..16 stops in an array, e.g. [[80,0,4],[80,60,4]].');
    const warnings = [];
    // Snapshot the input, including coordinates, before awaiting the first name lookup.
    const route = Array.from(stops, (v, i) => {
      const o = typeof v === 'string' || Array.isArray(v) ? { at: v } : options(v, ['at', ...planKeys]);
      const { at, radiusM: r = radiusM, settleMs: wait = i === stops.length - 1 ? settleMs : 0 } = o;
      if (!xyz(at) && !(typeof at === 'string' && at.trim())) fail('stop ' + (i+1) + ' needs [x,y,z] or a place name.');
      return { index: i+1, ...(typeof at === 'string' ? { place: at.trim() } : { at: [...at] }),
        radiusM: limit('radiusM', r, 1, 200, false), settleMs: limit('settleMs', wait, 0, 30000) };
    });
    let prev;
    for (const stop of route) {
      if (stop.place) {
        const rec = await E.resolve('place', stop.place, { strict: true, kinds: ['place', 'interior', 'area'] });
        const pos = rec.pos ?? [rec.x, rec.y, rec.z];
        if (!xyz(pos)) fail('stop ' + stop.index + ' has no 3D position; pass a road point [x,y,z].');
        stop.at = [...pos];
        stop.place = rec.name || stop.place;
        warnings.push('Stop ' + stop.index + ' uses a catalogue position, not necessarily a reachable street.');
      }
      if (prev && distance(prev.at, stop.at) <= prev.radiusM + stop.radiusM)
        fail('stops ' + prev.index + ' and ' + stop.index + ' overlap. Separate them or reduce radiusM.');
      if (stop.radiusM < 8) warnings.push('Stop ' + stop.index + ': the driving task can stop 7.5 m short.');
      prev = stop;
    }
    return { stops: route, warnings };
  }

  // The result is itself valid input, without any further name lookup.
  async function plan(stops, opts) {
    const route = await resolveStops(stops, opts);
    return { stops: route.stops.map(({ at, radiusM, settleMs }) => ({ at, radiusM, settleMs })),
      places: route.stops.map(p => p.place ?? null), warnings: route.warnings };
  }

  // Read these together: never splice an earlier driver check onto a later position.
  async function sample(driver, car, passenger, passengerSeat) {
    const [exists, driverExists, wreck, dead, seat, pos, speed, heading, riding, riderDead, aboard] = await calls([
      { name: 'DOES_ENTITY_EXIST', args: [car] }, { name: 'DOES_ENTITY_EXIST', args: [driver] },
      { name: 'IS_ENTITY_DEAD', args: [car] }, { name: 'IS_ENTITY_DEAD', args: [driver] },
      { name: 'GET_PED_IN_VEHICLE_SEAT', args: [car, -1] },
      { name: 'GET_ENTITY_COORDS', args: [car, false] }, { name: 'GET_ENTITY_SPEED', args: [car] },
      { name: 'GET_ENTITY_HEADING', args: [car] },
      ...(passenger ? [{ name: 'DOES_ENTITY_EXIST', args: [passenger] }, { name: 'IS_ENTITY_DEAD', args: [passenger] },
        { name: 'GET_PED_IN_VEHICLE_SEAT', args: [car, passengerSeat] }] : []),
    ]);
    if (exists === false) return { reason: 'vehicle_gone' };
    if (driverExists === false) return { reason: 'driver_gone' };
    if (wreck === true) return { reason: 'vehicle_wrecked' };
    if (dead === true) return { reason: 'driver_dead' };
    if (seat?.handle !== driver.handle) return { reason: 'driver_changed', actualDriver: seat?.handle ?? null };
    if (passenger && (riding === false || riderDead === true || aboard?.handle !== passenger.handle))
      return { reason: 'passenger_lost' };
    if (exists !== true || driverExists !== true || wreck !== false || dead !== false ||
        (passenger && (riding !== true || riderDead !== false)) || !xyz(pos) ||
        !Number.isFinite(speed) || speed < 0 || !Number.isFinite(heading)) return { reason: 'invalid_readback' };
    return { pos: [...pos], speedKmh: speed * 3.6, headingDeg: deg(heading) };
  }

  async function run(drive, ped, car, stops, opts = {}) {
    if (!(ped instanceof Ped) || !(car instanceof Vehicle)) fail('pass an already seated driver (Ped) and a Vehicle.');
    const { passenger: rider, timeoutMs = 60000, everyMs = 250, stallMs = 15000, speedKmh = 45, style = 'calm',
      radiusM, settleMs } = options(opts, drive ? driveKeys : watchKeys);
    if (rider !== undefined && !(rider instanceof Ped)) fail('passenger must be a Ped, e.g. me.');
    limit('timeoutMs', timeoutMs, 500, 600000);
    limit('everyMs', everyMs, 100, 1000);
    if (stallMs !== 0) limit('stallMs', stallMs, 1000, 600000);
    if (drive) {
      limit('speedKmh', speedKmh, 5, 180, false);
      if (!['calm','fast','aggressive','offroad'].includes(style)) fail('use style calm, fast, aggressive or offroad.');
    }
    const route = await resolveStops(stops, { radiusM, settleMs });
    const driver = new Ped(await handleOf(ped)), passenger = rider && new Ped(await handleOf(rider));
    if (passenger?.handle === driver.handle) fail('passenger cannot be the driver.');
    const passengerSeat = passenger && (await car.seats()).find(x => x.ped?.handle === passenger.handle && x.seat >= 0)?.seat;
    if (passenger && !Number.isInteger(passengerSeat)) fail('the requested passenger is not seated in this car.');
    if (drive) {
      if (await driver.isPlayer() !== false) fail('use journey.watch for a player driver.');
      if (files.modelRecord(await car.model())?.type !== 'car') fail('drive needs a known car model. Use journey.watch to observe other vehicles.');
      if (active.has(car.handle)) fail('this car already has an active journey.drive.');
      active.add(car.handle);
    }

    const start = now(), elapsed = () => now() - start;
    const out = { state: 'partial', arrived: false, reached: 0, total: route.stops.length, legs: [],
      driver: driver.handle, vehicle: car.handle, ...(passenger ? { passenger: passenger.handle, passengerSeat } : {}), warnings: route.warnings };
    let dispatched = false;
    const finish = (reason, detail) => {
      out.elapsedMs = Math.round(elapsed());
      if (reason) {
        out.reason = reason;
        if (detail) out.detail = detail;
        if (!out.reached && !['read_error','invalid_readback','dispatch_error'].includes(reason)) out.state = 'failed';
      } else {
        out.arrived = true;
        out.state = 'verified';
      }
      return out;
    };
    try {
      for (const stop of route.stops) {
        const leg = { ...stop, arrived: false, samples: 0, sampledM: 0, maxTurnDeg: 0, settledMs: 0 };
        out.legs.push(leg);
        const first = await sample(driver, car, passenger, passengerSeat);
        if (first.reason) return finish(first.reason, first);
        leg.start = first;
        leg.startM = leg.nearestM = distance(first.pos, stop.at);
        if (leg.startM <= stop.radiusM) return finish('already_inside', 'No new entry to verify. Start outside stop ' + stop.index + '.');
        if (elapsed() >= timeoutMs) return finish('timeout');
        if (drive) {
          // Ped.drive can spend 12 s on its initial speed check and retry. Never start a
          // new task close to the hard run deadline, where cleanup would be cancelled.
          if (s.deadline && s.deadline - scriptClock() < 15000) return finish('script_deadline', 'Raise timeout_s before starting this leg.');
          try {
            const task = await driver.drive(car, { to: [...stop.at], speedKmh, style });
            dispatched = true;
            leg.task = { moving: task.moving, retried: task.retried, ...(task.note ? { note: task.note } : {}) };
            if (task.moved) return finish('driver_changed', task.moved);
          } catch (e) {
            out.warnings.push('Dispatch may have changed tasks. Inspect the driver; a failed dispatch does not prove a task started.');
            return finish('dispatch_error', e.message);
          }
        }
        let prev = first, anchor = first.pos, movedAt = now(), quietSince, prevAt;
        while (true) {
          const left = Math.min(timeoutMs - elapsed(), s.deadline ? s.deadline - scriptClock() - 1500 : Infinity);
          if (left <= 0) return finish(elapsed() >= timeoutMs ? 'timeout' : 'script_deadline');
          await sleep(Math.min(everyMs, left));
          const current = await sample(driver, car, passenger, passengerSeat);
          const t = now();
          if (current.reason) return finish(current.reason, current);
          leg.samples++;
          const d = distance(current.pos, stop.at);
          leg.last = { ...current, distanceM: d, elapsedMs: Math.round(t-start) };
          leg.nearestM = Math.min(leg.nearestM, d);
          leg.sampledM += distance(prev.pos, current.pos);
          leg.maxTurnDeg = Math.max(leg.maxTurnDeg, Math.abs((current.headingDeg-first.headingDeg+540)%360-180));
          prev = current;
          if (t-start > timeoutMs) return finish('timeout');
          const inside = d <= stop.radiusM;
          if (inside && current.speedKmh <= 2) {
            if (quietSince === undefined || t - prevAt > everyMs * 2 + 100) quietSince = t;
          } else quietSince = undefined;
          prevAt = t;
          leg.settledMs = quietSince === undefined ? 0 : Math.floor(t-quietSince);
          if (inside && leg.settledMs >= stop.settleMs) {
            leg.arrived = true;
            out.reached++;
            break;
          }
          if (distance(anchor, current.pos) >= 2 || inside) { movedAt = t; anchor = current.pos; }
          if (stallMs && t-movedAt >= stallMs) return finish('stalled', 'Less than 2 m displacement outside the zone. Check the road or choose another point.');
        }
      }
      return finish();
    } catch (e) {
      return finish('read_error', e.message);
    } finally {
      if (drive) {
        try {
          if (!out.arrived && dispatched) {
            out.stopTask = 'skipped';
            if (!s.stopped && !s.lost && (await car.driver())?.handle === driver.handle && await driver.isPlayer() === false) {
              await driver.stopDriving();
              out.stopTask = 'dispatched';
            }
          }
        } catch (e) { out.stopTask = 'unconfirmed'; out.warnings.push(e.message); }
        finally { active.delete(car.handle); }
      }
    }
  }

  return { globals: { journey: { plan, drive: (...args) => run(true, ...args), watch: (...args) => run(false, ...args) } } };
}

export const checks = [{
  name: 'plan rejects a duplicate stop without moving anything',
  code: 'const p = await journey.plan([[0,0,0],[40,0,0]]); try { await journey.plan([[0,0,0],[0,0,0]]); return false } catch (e) { return p.stops[1].settleMs === 750 && /overlap/.test(e.message) }',
}, {
  name: 'driver and passenger arrive via two measured legs', in: ['sim'], changes: true,
  code: `const car = await spawn.vehicle("emerus", { inside: false }); let driver, passenger;
    try {
      driver = await spawn.ped("cs_mandy"); passenger = await spawn.ped("cs_brian_heder");
      await car.put(driver); await car.put(passenger, "passenger");
      const [x,y,z] = await car.pos(), route = [[x+55,y,z],[x+55,y+55,z]];
      const [d,w] = await Promise.all([journey.drive(driver,car,route,{ passenger }),journey.watch(driver,car,route,{ passenger })]);
      return [d,w].every(r => r.arrived && r.reached === 2 && r.legs[1].settledMs >= 750 && r.legs[1].last.distanceM <= 15);
    } finally { try { await driver?.delete() } finally { try { await passenger?.delete() } finally { await car.delete() } } }`,
}, { name: 'game: a driver brings the player to three stops along a street, in order', in: ['game'], changes: true, code: `
      const home = await me.pos(); await me.teleport([-1078, 959, 6.5]); await sleep(2500);
      const line = (await world.street(await me.pos(), { lineM: 260 })).line, from = line.findIndex(q => Math.hypot(q[0] + 1221.6, q[1] - 946.3) < 25), start = line[from], stops = [];
      let last = start; for (const q of line.slice(from)) if (Math.hypot(q[0] - last[0], q[1] - last[1]) > 110 && stops.length < 3) { stops.push(q); last = q; }
      await me.teleport([start[0], start[1] - 12]); await sleep(2000);
      const car = await spawn.vehicle("bogan", { at: start, heading: Math.atan2(-(line[from + 2][0] - start[0]), line[from + 2][1] - start[1]) * 180 / Math.PI, inside: false }), driver = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00", { at: [start[0] + 4, start[1], start[2]] });
      try {
        await car.put(driver, "driver"); await car.put(me, "passenger");
        const r = await journey.drive(driver, car, stops.map(at => ({ at, radiusM: 20 })), { passenger: me, speedKmh: 45, timeoutMs: 150000, stallMs: 30000 });
        log(r.reached, r.reason, r.elapsedMs, r.legs.map(l => [Math.round(l.startM), Math.round(l.nearestM), l.last && [l.last.pos.map(v => Math.round(v * 10) / 10), Math.round(l.last.distanceM), Math.round(l.last.headingDeg)], l.task]), stops);
        return r.arrived && r.reached === 3;
      } finally { await me.leave().catch(() => {}); await driver.delete(); await car.delete(); await me.teleport(home); }` },
];
