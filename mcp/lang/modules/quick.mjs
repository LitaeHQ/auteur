// The small things people ask for all the time, each with its result read back: a car's doors, locks, windows, lights and
// siren, a push for anything, and a mark on the map.
import { tidy } from '../check_tidy.mjs';
import { onOff } from '../onoff.mjs';
const DOORS = { driver: 0, passenger: 1, 'rear left': 2, 'rear right': 3, hood: 4, trunk: 5 };
const DOOR_WORDS = { ...DOORS, 'front left': 0, 'front right': 1, bonnet: 4, engine: 4, boot: 5, tailgate: 5 };

export const api = [
  { name: 'Vehicle.doors', sig: 'vehicle.doors({ open: name | list, close: name | list, lock: true | false, instant = false } = {})', returns: '{ doors: { driver: 0..1, passenger, "rear left", "rear right", hood, trunk }, locked, state, reason? }', changes: 'vehicle',
    tags: ['open the door', 'close the door', 'open the trunk', 'boot', 'hood', 'bonnet', 'lock the car', 'unlock', 'locked', 'doors', 'tailgate'],
    summary: 'Open, close and lock a vehicle\'s doors and read how far each stands open (0 shut, 1 wide). open and close: "driver", "passenger", "rear left", "rear right", "hood", "trunk", a list of those, or "all". lock: true or false. Without options it only reads. Waits up to 2 s for the doors to swing.',
    example: 'const car = await spawn.vehicle("bogan"); return await car.doors({ open: ["trunk", "driver"], lock: false })' },
  { name: 'Vehicle.windows', sig: 'vehicle.windows("down" | "up" | "smash", which = "all")', returns: '{ closed: { driver: bool, ... }, state }', changes: 'vehicle',
    tags: ['roll down the window', 'open the windows', 'close the windows', 'smash the window', 'break the glass', 'car window'],
    summary: 'Roll a vehicle\'s windows down or up, or smash them. which: "driver", "passenger", "rear left", "rear right", a list, or "all". Down and smashed are read back (the game then says the window is not whole). Tint: vehicle.windowTint.',
    example: 'const car = await spawn.vehicle("bogan"); return await car.windows("down")' },
  { name: 'Vehicle.lights', sig: 'vehicle.lights({ on: true | false | "auto", indicators: "left" | "right" | "hazard" | "off" | false, inside: true, siren: true | false | "silent", alarm: true } = {})', returns: '{ set: { name: value }, read: { on, indicators, inside }, siren, alarm, state, reason? }', changes: 'vehicle',
    tags: ['headlights', 'turn on the lights', 'lights off', 'blinkers', 'indicators', 'turn signal', 'hazard lights', 'siren', 'police siren', 'interior light', 'car alarm'],
    summary: 'A vehicle\'s lights and siren. on: true, false, or "auto" (the game decides). indicators: "left", "right", "hazard" or "off". inside: the cabin light. siren: true for lights and sound, "silent" for the lights alone; the lights show on a police car, ambulance or fire engine (spawn.vehicle("police car")). alarm: the car alarm. All of it is read back: read.on is true, false or "auto", read.indicators as you set them (someone driving the car uses them as well).',
    example: 'const car = await spawn.vehicle("bogan"); return await car.lights({ on: true, indicators: "hazard" })' },
  { name: 'me.toEdge', sig: 'me.toEdge({ toward, backM = 1 } = {})', returns: '{ pos, headingDeg, dropM, viewM, state, reason? }', changes: 'player position', required: ['state'],
    tags: ['edge of the roof', 'view from the roof', 'look over the city', 'on top of a skyscraper', 'rooftop view', 'ledge', 'parapet', 'viewpoint', 'overlook'],
    summary: 'Moves the player from where they stand on a roof, a terrace or a cliff to the edge with the widest view, backM metres from the drop, facing out. toward: a compass direction in degrees (0 north, 90 west) or a place or entity to face. On a skyscraper: me.teleport([x, y], { layer: "roof" }) at the tallest of facts.query("building", { sort: "-heightM" }), then this. "failed" where there is no drop within 60 m; the player then stays. Then cam.lookOut() shows the view.',
    example: 'const [b] = await facts.query("building", { sort: "-heightM", limit: 1 }); await me.teleport([b.pos[0], b.pos[1]], { layer: "roof" }); const r = await me.toEdge(); await shot(); return r' },
  { name: 'Entity.spot', sig: 'entity.spot({ ahead = 0, right = 0, up = 0, heading } = {})  |  me.spot({ ahead: 5 })', returns: '[x, y, z]', changes: false,
    tags: ['in front of me', 'spot ahead', 'position in front of', 'metres in front', 'behind me', 'next to him', 'beside the car', 'to the left of', 'to the right of', 'around me', 'offset', 'relative position', 'circle of positions'],
    summary: 'The place so many metres from somebody or something, as [x, y, z] for any `at` or setPos: ahead (negative: behind), right (negative: left), on the floor there and up metres above it. No sines are needed. heading: count from this compass direction in place of the way they face, so a circle is Array.from({ length: 8 }, (_, i) => me.spot({ ahead: 5, heading: i * 45 })). Beyond an edge (no floor within 6 m under them) the height is their own, so the eye of a camera just off a roof is me.spot({ ahead: 1.5, up: 1.2 }).',
    example: 'const at = await me.spot({ ahead: 6, right: 2 }); return await spawn.vehicle("bogan", { at, inside: false })' },
  { name: 'Entity.headingTo', sig: 'entity.headingTo(target)', returns: 'number', changes: false,
    tags: ['which direction is it', 'direction from here to there', 'heading towards', 'bearing', 'compass direction', 'look towards', 'angle to'],
    summary: 'The compass direction from somebody to an entity, place or [x, y, z], in degrees as every heading here (0 north, 90 west). To turn them there at once: entity.face(target).',
    example: 'const p = await me.spot({ ahead: 20 }); return await me.headingTo(p)' },
  { name: 'me.lookingAt', sig: 'me.lookingAt({ kind = "vehicle" | "ped" | "object", maxM = 150, wideDeg = 25 } = {})', returns: 'Vehicle | Ped | Entity | null, with .seen = { pos, distanceM, offDeg, ... }', changes: false,
    tags: ['that car', 'this car', 'that car in front of me', 'the car ahead of me', 'the car I am looking at', 'the one in front of me', 'who am I looking at', 'that person over there', 'that thing', 'point at', 'aim at', 'middle of the screen', 'the car over there'],
    summary: 'What the user means by "that car" or "him over there": the vehicle, person or thing nearest the middle of the picture, in sight and within maxM metres. Without kind a vehicle or a person. offDeg: how far off the middle it is. When nothing within wideDeg of the middle is in sight, what stands nearest in front of the player within 60 m (seen.by is then "ahead", else "view"), and null when there is nothing there either. The player\'s own vehicle is left out.',
    example: 'const car = await me.lookingAt({ kind: "vehicle" }); if (car) await car.paint("pink"); return car' },
  { name: 'world.spot', sig: 'world.spot(from, { heading | toward, ahead = 0, right = 0, up = 0 })', returns: '{ pos, heading, onFloor }', changes: false,
    tags: ['a point along a heading', 'metres along the road', 'further down the runway', 'side by side', 'next lane', 'point in a direction', 'towards the other', 'between two places', 'offset from a point'],
    summary: 'The point so many metres ahead and to the right of any point, along a heading or toward something, on the floor there: down a street, along a runway, one lane over, two metres from a car on the side of the player. No sines needed. pos and heading go straight into spawn.vehicle(model, { at, heading }). For what stands somewhere and has a front, entity.spot({ ahead, right }) is shorter.',
    example: 'const road = await world.roadSpot({ minM: 5, maxM: 120 }); if (!road) return "no road near"; const a = await world.spot(road.pos, { heading: road.headingDeg, right: 1.8 }), b = await world.spot(road.pos, { heading: road.headingDeg, right: -1.8 }); return [a, b]' },
  { name: 'world.roadSpot', sig: 'world.roadSpot({ from = me, minM = 100, maxM = 400 } = {})', returns: '{ pos, headingDeg, distanceM, street } | null', changes: false,
    tags: ['a place on the road', 'road nearby', 'somewhere nearby', 'a marked place nearby', 'delivery point', 'destination', 'random place', 'a street further on', 'where a car can stand', 'nearest road'],
    summary: 'A point on a road between minM and maxM metres from somebody or somewhere, with the way traffic goes there (headingDeg): where to send the player, or to put a car (minM: 5 for one close by). It differs from call to call, as far as there are roads. null where the game knows no road at that distance.',
    example: 'const goal = await world.roadSpot({ minM: 200, maxM: 400 }); return goal && await hud.mark(goal.pos)' },
  { name: 'me.lastVehicle', sig: 'me.lastVehicle()', returns: 'Vehicle | null', changes: false,
    tags: ['my car', 'my last car', 'the car I was in', 'where did I leave my car', 'my vehicle on foot', 'personal vehicle', 'the car I just drove'],
    summary: 'The vehicle the player sits in, or on foot the one they sat in last, as long as it still exists: what "my car" means. null when there is none.',
    example: 'const car = await me.lastVehicle(); return car ? await car.info() : "no car yet"' },
  { name: 'Vehicle.horn', sig: 'vehicle.horn({ seconds = 1, times = 1, wait = true } = {})', returns: '{ times, seconds, state }', changes: 'sound',
    tags: ['honk', 'horn', 'toot', 'beep', 'blow the horn', 'sound the horn', 'claxon', 'toeteren', 'claxonneren'],
    summary: 'Sound a vehicle\'s horn, with or without someone at the wheel: times blasts of `seconds` (0.1 to 10) with a short pause between. The game has nothing that says a horn sounds, so the state is "dispatched"; capture.sound() hears it. wait: false returns after the first blast has begun.',
    example: 'const car = await spawn.vehicle("bogan"); return await car.horn({ times: 2, seconds: 0.4 })' },
  { name: 'Entity.push', sig: 'entity.push({ kmh = 30, direction = "forward", toward, up = 0, spin } = {})', returns: '{ kmh, movedM, asked, state, reason? }', changes: 'moves the entity',
    tags: ['push', 'shove', 'throw', 'launch', 'fling', 'kick', 'jump the car', 'launch into the air', 'velocity', 'speed boost', 'knock over', 'off the pier', 'momentum', 'physics', 'force', 'ragdoll'],
    summary: 'Give anything a speed at once and see it move: a car, a ped (who falls), a prop with physics. direction: "forward", "back", "left", "right" (the entity\'s own), a heading in degrees, or toward: an entity, place or [x, y, z]. up: km/h upward as well (60 throws a car about 14 m high). spin: [x, y, z] degrees a second. The speed 0.15 s later is read back; a frozen or attached thing does not move, and the answer says so.',
    example: 'const car = await spawn.vehicle("bogan"); return await car.push({ kmh: 60, up: 25 })' },
  { name: 'hud.mark', sig: 'hud.mark(target, { icon: name, scale = 1 } = {})  |  hud.unmark(mark)', returns: '{ mark, attached, at?, icon?, scale?, follows?, state }', changes: 'map',
    tags: ['map marker', 'mark on the map', 'blip', 'pin', 'waypoint', 'show on the radar', 'minimap', 'mark this spot', 'track on the map'],
    summary: 'Put a mark on the map and radar: at a place or [x, y, z], or on an entity, which it then follows. icon: the name of one of the game\'s blip sprites (facts.query("blip") lists them). scale: how many times the size of its icon, up to 10. hud.unmark(result) takes it off. What the radar shows by itself: world.listBlips(), which does not hold the marks made here.',
    example: 'const m = await hud.mark(await me.pos()); await sleep(2000); return await hud.unmark(m)' },
];

export function install(ctx) {
  const { globals, GtaError, call1, cond, holds, op, sleep, round, point, handleOf, Entity } = ctx;
  const which = (v, call) => {
    if (v === undefined || v === null || v === false) return [];
    if (v === true || v === 'all') return Object.values(DOORS);
    return [].concat(v).map(n => { const d = Number.isInteger(n) ? n : DOOR_WORDS[String(n).toLowerCase()]; if (d === undefined || d < 0 || d > 5) throw new GtaError(`${call}: no "${n}". Known: ${Object.keys(DOORS).join(', ')}, all.`); return d; });
  };
  const known = (o, list, call) => { const extra = Object.keys(o).filter(k => !list.includes(k)); if (extra.length) throw new GtaError(`${call}: unknown option ${extra.join(', ')}. Allowed: ${list.join(', ')}.`); };
  const named = values => Object.fromEntries(Object.keys(DOORS).map((k, i) => [k, values[i]]));

  const Vehicle = {
    async doors(o = {}) {
      known(o, ['open', 'close', 'lock', 'instant'], 'vehicle.doors');
      if (o.lock !== undefined) o = { ...o, lock: onOff(o.lock, 'vehicle.doors: lock', GtaError) };
      const open = which(o.open, 'vehicle.doors'), close = which(o.close, 'vehicle.doors');
      await handleOf(this);
      // Unlock first and lock last: a locked door still opens by script, but not by hand.
      if (o.lock === false) await call1('SET_VEHICLE_DOORS_LOCKED', this, 1);
      await Promise.all([...open.map(d => call1('SET_VEHICLE_DOOR_OPEN', this, d, false, !!o.instant)), ...close.map(d => call1('SET_VEHICLE_DOOR_SHUT', this, d, !!o.instant))]);
      const read = async () => (await Promise.all(Object.values(DOORS).map(d => call1('GET_VEHICLE_DOOR_ANGLE_RATIO', this, d)))).map(v => round(Number(v) || 0, 2));
      let now = await read();
      const wrong = () => [...open.filter(d => now[d] < 0.3), ...close.filter(d => now[d] > 0.05)];
      for (const t0 = Date.now(); wrong().length && Date.now() - t0 < 2100;) { await sleep(30); now = await read(); }
      if (o.lock === true) await call1('SET_VEHICLE_DOORS_LOCKED', this, 2);
      if (o.lock !== undefined) await sleep(60);
      const status = Number(await call1('GET_VEHICLE_DOOR_LOCK_STATUS', this)), locked = status > 1, bad = wrong(), names = Object.keys(DOORS);
      const ok = !bad.length && (o.lock === undefined || locked === !!o.lock);
      return { doors: named(now), locked, state: ok ? 'verified' : 'partial', ...(ok ? {} : { reason: [bad.length ? bad.map(d => names[d]).join(', ') + ' did not follow (this vehicle may not have them)' : '', o.lock !== undefined && locked !== !!o.lock ? `the lock reads ${status}` : ''].filter(Boolean).join('; ') }) };
    },
    async horn(o = {}) {
      if (typeof o === 'number') o = { seconds: o };
      known(o, ['seconds', 'times', 'wait'], 'vehicle.horn');
      const { seconds = 1, times = 1, wait = true } = o;
      if (!(seconds >= 0.1 && seconds <= 10)) throw new GtaError('vehicle.horn: seconds is 0.1 to 10.');
      if (!(Number.isInteger(times) && times >= 1 && times <= 20)) throw new GtaError('vehicle.horn: times is a whole number, 1 to 20.');
      await handleOf(this);
      const blasts = async () => { for (let i = 0; i < times; i++) { if (i) await sleep(seconds * 1000 + 250); await call1('_PLAY_VEHICLE_HORN_FOR_DURATION', this, Math.round(seconds * 1000)); } };
      if (wait || times === 1) { await blasts(); if (wait) await sleep(seconds * 1000); } else blasts().catch(() => {});
      return { times, seconds, state: 'dispatched' };
    },
    async windows(how, w = 'all') {
      const native = { down: 'ROLL_DOWN_WINDOW', up: 'ROLL_UP_WINDOW', smash: 'REMOVE_VEHICLE_WINDOW' }[how];
      if (!native) throw new GtaError('vehicle.windows: "down", "up" or "smash".');
      const list = which(w, 'vehicle.windows').filter(d => d < 4);
      await handleOf(this);
      const read = async () => (await Promise.all([0, 1, 2, 3].map(d => call1('IS_VEHICLE_WINDOW_INTACT', this, d)))).map(Boolean);
      const before = await read();
      await Promise.all(list.map(d => call1(native, this, d)));
      let now = await read();
      const done = () => list.every(d => how === 'up' ? now[d] : !now[d]);
      for (let i = 0; i < 12 && !done(); i++) { await sleep(150); now = await read(); }
      return { closed: Object.fromEntries(Object.keys(DOORS).slice(0, 4).map((k, i) => [k, now[i]])), before: before.every(Boolean) ? 'all closed' : 'some open', state: done() ? 'verified' : 'partial', ...(done() ? {} : { reason: 'not every window followed (this vehicle may have fewer, or a smashed one cannot be rolled up)' }) };
    },
    async lights(o = {}) {
      known(o, ['on', 'indicators', 'inside', 'siren', 'alarm'], 'vehicle.lights');
      for (const k of ['inside', 'siren', 'alarm']) if (o[k] !== undefined && !(k === 'siren' && o[k] === 'silent')) o = { ...o, [k]: onOff(o[k], `vehicle.lights: ${k}`, GtaError) };
      await handleOf(this);
      if (!await call1('DOES_ENTITY_EXIST', this)) return { set: {}, state: 'failed', reason: 'this vehicle no longer exists' };
      const set = {};
      if (o.on !== undefined && ![true, false, 'auto'].includes(o.on)) throw new GtaError('vehicle.lights: on is true, false or "auto".');
      const lamp = async (name, on, hold) => op('vehicle.lamp', { vehicle: await handleOf(this), lamp: name, on, hold });
      // SET_VEHICLE_LIGHTS holds the headlights at what it is told and takes no "auto": letting go is the addon's.
      if (o.on === 'auto') await Promise.all([lamp('headlights', false, false), lamp('headlightsOther', false, false)]);
      else if (o.on !== undefined) await call1('SET_VEHICLE_LIGHTS', this, o.on ? 2 : 1);
      if (o.on !== undefined) set.on = o.on;
      if (o.indicators !== undefined) {
        const want = { left: 'left', right: 'right', hazard: 'hazard', both: 'hazard', true: 'hazard', off: 'off', false: 'off' }[String(o.indicators)];
        if (!want) throw new GtaError('vehicle.lights: indicators is "left", "right", "hazard" or "off".');
        // The native takes a side (1 left, 0 right) and on or off, and one side puts the other out: both together are a
        // switch of their own, which no native reaches.
        if (want !== 'hazard') await lamp('hazard', false, false).catch(() => {});
        if (want === 'hazard') await lamp('hazard', true, false);
        else if (want === 'off') { await call1('SET_VEHICLE_INDICATOR_LIGHTS', this, 1, false); await call1('SET_VEHICLE_INDICATOR_LIGHTS', this, 0, false); } else await call1('SET_VEHICLE_INDICATOR_LIGHTS', this, want === 'left' ? 1 : 0, true);
        set.indicators = want;
      }
      if (o.inside !== undefined) { await call1('SET_VEHICLE_INTERIORLIGHT', this, !!o.inside); set.inside = !!o.inside; }
      if (o.siren !== undefined) {
        // SET_VEHICLE_SIREN does nothing on this build; this is what the game's scripts set (0 off, 5 lights and sound).
        if (o.siren) { await call1('SET_SIREN_WITH_NO_DRIVER', this, true); await call1('SET_VEHICLE_HAS_MUTED_SIRENS', this, o.siren === 'silent'); }
        await call1('_SET_EMERGENCY_VEHICLE_SIREN_STATE', this, o.siren ? 5 : 0, 0, 0); set.siren = o.siren;
      }
      if (o.alarm !== undefined) { await call1('SET_VEHICLE_ALARM', this, !!o.alarm); await (o.alarm ? call1('START_VEHICLE_ALARM', this) : call1('_STOP_VEHICLE_ALARM', this, true)); set.alarm = !!o.alarm; }
      // Read until all of it stands as asked three times in a row, half a second at most: the game takes a frame or two for most of these.
      let siren, alarm, read, unread, off;
      for (let t0 = Date.now(), good = 0; good < 3 && (good || Date.now() - t0 < 500);) {
        let lamps; [siren, alarm, lamps] = await Promise.all([call1('IS_VEHICLE_SIREN_ON', this).then(Boolean), call1('IS_VEHICLE_ALARM_ACTIVATED', this).then(Boolean), handleOf(this).then(entity => op('settings.read', { entity })).then(v => v?.lamps, () => null)]);
        off = [o.siren !== undefined && siren !== !!o.siren ? 'siren' : '', o.alarm !== undefined && alarm !== !!o.alarm ? 'alarm' : ''].filter(Boolean);
        read = lamps ? { on: lamps.held.headlights ? lamps.on.headlights : 'auto', indicators: lamps.on.hazard ? 'hazard' : lamps.on.left ? 'left' : lamps.on.right ? 'right' : 'off', inside: lamps.on.cabin } : null;
        unread = !read && ['on', 'indicators', 'inside'].some(k => k in set);
        if (read) for (const k of ['on', 'indicators', 'inside']) if (k in set && read[k] !== set[k]) off.push(k === 'on' ? 'headlights' : k === 'inside' ? 'cabin light' : k);
        good = off.length ? 0 : good + 1;
      }
      return { set, ...(read ? { read } : {}), siren, alarm, state: off.length ? 'partial' : unread ? 'dispatched' : 'verified', ...(off.length ? { reason: `${off.join(' and ')} reads otherwise${off.includes('siren') ? ' (does this model have one?)' : off.includes('alarm') && !o.alarm ? ' (an alarm that sounds runs out by itself)' : ''}` } : {}) };
    },
  };
  const push = {
    async push(o = {}) {
      known(o, ['kmh', 'direction', 'toward', 'up', 'spin'], 'entity.push');
      const { kmh = 30, direction = 'forward', toward, up = 0, spin } = o;
      if (![kmh, up].every(Number.isFinite)) throw new GtaError('entity.push: kmh and up are numbers.');
      await handleOf(this);
      const from = await this.pos();
      let deg;
      if (toward !== undefined) { const t = await point(toward); deg = Math.atan2(-(t[0] - from[0]), t[1] - from[1]) * 180 / Math.PI; } else if (Number.isFinite(direction)) deg = direction;
      else { const turn = { forward: 0, forwards: 0, back: 180, backward: 180, backwards: 180, left: 90, right: -90, up: 0 }[direction]; if (turn === undefined) throw new GtaError('entity.push: direction is "forward", "back", "left", "right" or a heading in degrees.'); deg = await this.heading() + turn; }
      const a = deg * Math.PI / 180, flat = direction === 'up' ? 0 : kmh / 3.6, rise = (direction === 'up' ? up || kmh : up) / 3.6;
      const v = [-Math.sin(a) * flat, Math.cos(a) * flat, rise], want = Math.hypot(...v) * 3.6;
      // Someone standing keeps their feet and stops within a step: they fall first (ped.ragdoll), then get the speed.
      if (this instanceof ctx.Ped && !await this.vehicle()) await this.ragdoll({ seconds: 1.5 });
      // Seen as soon as it has moved far enough to be no accident, 150 ms later at most.
      await holds([{ name: 'SET_ENTITY_VELOCITY', args: [this, v] }, ...(spin ? [{ name: 'SET_ENTITY_ANGULAR_VELOCITY', args: [this, spin.map(d => d * Math.PI / 180)] }] : [])],
        [cond.far(this, from, Math.max(0.02, want / 3.6 * 0.15 * 0.3))], { frames: 2, timeout: want < 1 ? 60 : 150 });
      // A vehicle that is asleep takes a velocity only after a push along its nose.
      if (this instanceof ctx.Vehicle && Math.hypot(...(await this.pos()).map((x, i) => x - from[i])) < 0.02) { await call1('SET_VEHICLE_FORWARD_SPEED', this, 1, false); await call1('SET_ENTITY_VELOCITY', this, v); await sleep(150); }
      const speed = await this.speed(), to = await this.pos(), moved = Math.hypot(...to.map((x, i) => x - from[i])), ok = want < 1 || moved > want / 3.6 * 0.15 * 0.3;
      return { kmh: round(speed, 1), movedM: round(moved, 2), asked: round(want, 1), state: ok ? 'verified' : 'failed', ...(ok ? {} : { reason: 'it did not move: frozen, attached, blocked, or a prop without physics (entity.freeze(false), entity.detach())' }) };
    },
  };
  const hud = {
    async mark(target, o = {}) {
      known(o, ['icon', 'scale'], 'hud.mark');
      if (o.scale !== undefined && !(Number.isFinite(o.scale) && o.scale > 0 && o.scale <= 10)) throw new GtaError('hud.mark: scale is a number above 0 and at most 10: how many times the size of its icon.');
      if (o.icon !== undefined && o.icon !== null && !['string', 'number'].includes(typeof o.icon)) throw new GtaError('hud.mark: icon is a name or a hash.');
      const on = target instanceof Entity ? { entity: await handleOf(target) } : { pos: await point(target) };
      const r = await op('blip.add', { ...on, ...(o.icon ? { icon: o.icon } : {}), ...(o.scale ? { scale: o.scale } : {}) });
      if (r.blipId) await globals.state.set('made:marks', [...(await globals.state.get('made:marks').catch(() => null) ?? []), r.blipId].slice(-40)).catch(() => {});
      return { mark: r.blipId, attached: !!on.entity, ...(on.pos ? { at: on.pos.map(v => round(v, 1)) } : {}), ...(r.read ?? {}), state: r.exists ? r.state : 'dispatched' };
    },
    async unmark(mark) {
      const n = Number(mark?.mark ?? mark);
      if (!n) throw new GtaError('hud.unmark(mark): what hud.mark gave back.');
      return { removed: !!(await op('blip.remove', { blipId: n })).removed };
    },
  };
  const Player = {
    async lastVehicle() {
      const now = await globals.me.vehicle(); if (now) return now;
      const last = await call1('GET_PLAYERS_LAST_VEHICLE'), h = last?.handle ?? last;
      return h && await call1('DOES_ENTITY_EXIST', h) ? await globals.entity(h) : null;
    },
    async lookingAt(o = {}) {
      known(o, ['kind', 'maxM', 'wideDeg'], 'me.lookingAt');
      const { maxM = 150, wideDeg = 25 } = o, kind = o.kind === undefined ? null : { vehicle: 'vehicles', car: 'vehicles', ped: 'peds', person: 'peds', object: 'objects', prop: 'objects' }[String(o.kind).toLowerCase().replace(/s$/, '')];
      if (o.kind !== undefined && !kind) throw new GtaError(`me.lookingAt: no kind "${o.kind}". It is "vehicle", "ped" or "object".`);
      if (!(maxM >= 2 && maxM <= 400)) throw new GtaError('me.lookingAt: maxM is 2 to 400.');
      if (!(wideDeg >= 1 && wideDeg <= 60)) throw new GtaError('me.lookingAt: wideDeg is 1 to 60.');
      const kinds = kind ? [kind] : ['vehicles', 'peds'];
      const [view, seen, mine] = await Promise.all([globals.spatial.view(), globals.world.scan({ radius: maxM, kinds: kind ?? 'all' }), globals.me.vehicle()]);
      const all = kinds.flatMap(k => (seen[k] ?? []).map(e => ({ e, up: k === 'objects' ? 0.3 : k === 'peds' ? 0 : 0.5 }))).filter(({ e }) => e.seen?.pos && e.handle !== mine?.handle && e.handle !== globals.me.handle && !e.seen.inVehicle).map(({ e, up }) => {
        const at = [e.seen.pos[0], e.seen.pos[1], e.seen.pos[2] + up], d = at.map((v, i) => v - view.pos[i]), m = Math.hypot(...d) || 1;
        return { e, at, m, off: Math.acos(Math.max(-1, Math.min(1, d.reduce((n, v, i) => n + v * view.forward[i], 0) / m))) * 57.29578 };
      }), rows = all.filter(r => r.off <= wideDeg).sort((a, b) => a.off + a.m * 0.2 - b.off - b.m * 0.2);
      for (const r of rows.slice(0, 12)) {
        const h = await globals.world.raycast(view.pos, r.at, { ignore: globals.me, flags: 'map' }).catch(() => null);
        if (h?.hit && h.distanceM < r.m - 2.5) continue;
        r.e.seen = { ...r.e.seen, offDeg: round(r.off, 1), by: 'view' }; return r.e;
      }
      // The picture looks elsewhere (a camera of a script, or turned away): then what stands before the player's own nose.
      const [p, h] = [await globals.me.pos(), await globals.me.heading() / 57.29578];
      const near = rows.concat(all.filter(r => !rows.includes(r))).map(r => { const d = [r.e.seen.pos[0] - p[0], r.e.seen.pos[1] - p[1]], m = Math.hypot(...d) || 1; return { ...r, m, off: Math.acos(Math.max(-1, Math.min(1, (d[1] * Math.cos(h) - d[0] * Math.sin(h)) / m))) * 57.29578 }; }).filter(r => r.off <= 40 && r.m <= Math.min(maxM, 60)).sort((a, b) => a.m + a.off * 0.3 - b.m - b.off * 0.3)[0];
      if (!near) return null;
      near.e.seen = { ...near.e.seen, offDeg: round(near.off, 1), by: 'ahead' }; return near.e;
    },
    async toEdge(o = {}) {
      known(o, ['toward', 'backM'], 'me.toEdge');
      const backM = o.backM ?? 1; if (!(backM >= 0.5 && backM <= 10)) throw new GtaError('me.toEdge: backM is 0.5 to 10.');
      const p = await globals.me.pos(), W = globals.world, ray = (a, b) => W.raycast(a, b, { ignore: globals.me, solid: true });
      const at = (deg, m, up = 0) => { const a = deg / 57.29578; return [p[0] - Math.sin(a) * m, p[1] + Math.cos(a) * m, p[2] + up]; };
      const face = o.toward === undefined ? null : typeof o.toward === 'number' ? o.toward : await (async () => { const q = await point(o.toward); return (Math.atan2(-(q[0] - p[0]), q[1] - p[1]) * 57.29578 + 360) % 360; })();
      // Along each direction the floor is felt every 2 m, up to 4 m above and 3 below the feet: where it ends is the drop.
      const look = async deg => {
        for (let m = 2, z = p[2], last = 0; m <= 60; m += 2) {
          const q = at(deg, m), h = await ray([q[0], q[1], z + 4], [q[0], q[1], z - 4]);
          if (h.hit) { z = h.pos[2]; last = m; continue; }
          if (!last) return null;
          let lo = last, hi = m, top = z; for (let i = 0; i < 3; i++) { const mid = (lo + hi) / 2, c = at(deg, mid), g = await ray([c[0], c[1], z + 4], [c[0], c[1], z - 4]); if (g.hit) { lo = mid; top = g.pos[2]; } else hi = mid; }
          const edge = at(deg, lo + 0.6), under = await ray([edge[0], edge[1], top], [edge[0], edge[1], top - 600]), eye = at(deg, lo + 0.5), far = at(deg, lo + 400);
          const view = await ray([eye[0], eye[1], top + 1.7], [far[0], far[1], top - 20]);
          return { deg, m: lo, z: top, dropM: under.hit ? top - under.pos[2] : 600, viewM: view.hit ? view.distanceM : 400 };
        }
        return null;
      };
      const ways = face === null ? Array.from({ length: 12 }, (_, i) => i * 30) : [-20, 0, 20].map(d => (face + d + 360) % 360);
      const seen = (await Promise.all(ways.map(look))).filter(e => e && e.dropM > 3).sort((a, b) => b.viewM - a.viewM || b.dropM - a.dropM);
      let reason = 'there is no drop within 60 m of here';
      for (const e of seen.slice(0, 5)) {
        const q = at(e.deg, Math.max(0, e.m - backM));
        try { await globals.me.teleport([q[0], q[1], e.z + 1], { layer: 'nearest' }); } catch (err) { reason = err.message.slice(0, 160); continue; }
        await globals.me.setHeading(e.deg); await globals.cam.release().catch(() => {});
        const now = await globals.me.pos();
        if (Math.hypot(now[0] - q[0], now[1] - q[1]) > 3) { reason = 'the game stood the player somewhere else'; continue; }
        return { pos: now, headingDeg: Math.round(e.deg), dropM: Math.round(e.dropM), viewM: Math.round(e.viewM), state: 'verified' };
      }
      return { pos: await globals.me.pos(), state: 'failed', reason };
    },
  };
  const beside = {
    async spot(o = {}) {
      if (!o || typeof o !== 'object' || Array.isArray(o)) throw new GtaError('entity.spot({ ahead, right, up }): metres, as options.', { fix: 'return await me.spot({ ahead: 5 })' });
      known(o, ['ahead', 'right', 'up', 'heading'], 'entity.spot');
      for (const k of Object.keys(o)) if (!Number.isFinite(o[k])) throw new GtaError(`entity.spot: ${k} is a number${k === 'heading' ? ' of degrees' : ' of metres'}.`);
      const { ahead = 0, right = 0, up = 0 } = o, p = await this.pos(), a = (o.heading ?? await this.heading()) / 57.29578;
      const x = p[0] - Math.sin(a) * ahead + Math.cos(a) * right, y = p[1] + Math.cos(a) * ahead + Math.sin(a) * right;
      // The floor at about their own height: not the roof over it, nor the street under a bridge.
      const h = await globals.world.raycast([x, y, p[2] + 1.5], [x, y, p[2] - 6], { ignore: this, solid: true }).catch(() => null);
      return [round(x, 3), round(y, 3), round((h?.hit && !h.entity ? h.pos[2] : p[2]) + up, 3)];
    },
    async headingTo(target) {
      const p = await this.pos(), q = target instanceof Entity ? await target.pos() : await point(target);
      return round((Math.atan2(p[0] - q[0], q[1] - p[1]) * 57.29578 + 360) % 360, 1);
    },
  };
  const world = {
    async spot(from, o = {}) {
      if (from === undefined || from === null) throw new GtaError(`world.spot(from, …): from was given but empty (${from}): an entity, a place or [x, y, z].`, { fix: 'return await world.spot(await me.pos(), { heading: 90, ahead: 30 })' });
      known(o, ['heading', 'toward', 'ahead', 'right', 'up'], 'world.spot');
      const p = await point(from); let h = o.heading;
      if ('toward' in o) { if (o.toward === undefined || o.toward === null || h !== undefined) throw new GtaError('world.spot: heading (degrees) or toward (an entity, a place or [x, y, z]), one of them and not empty.'); const q = await point(o.toward); h = Math.atan2(p[0] - q[0], q[1] - p[1]) * 57.29578; }
      if (h === undefined) { if (!(from instanceof Entity)) throw new GtaError('world.spot: a point has no front. Say which way: { heading: degrees } or { toward: where }.', { fix: 'return await world.spot(await me.pos(), { heading: 90, ahead: 30 })' }); h = await from.heading(); }
      const { ahead = 0, right = 0, up = 0 } = o; for (const [k, v] of Object.entries({ heading: h, ahead, right, up })) if (!Number.isFinite(v)) throw new GtaError(`world.spot: ${k} is a number.`);
      const a = h / 57.29578, x = p[0] - Math.sin(a) * ahead + Math.cos(a) * right, y = p[1] + Math.cos(a) * ahead + Math.sin(a) * right;
      const g = await globals.world.raycast([x, y, p[2] + 2], [x, y, p[2] - 8], { ...(from instanceof Entity ? { ignore: from } : {}), solid: true }).catch(() => null);
      return { pos: [round(x, 3), round(y, 3), round((g?.hit && !g.entity ? g.pos[2] : p[2]) + up, 3)], heading: round((h % 360 + 360) % 360, 1), onFloor: !!(g?.hit && !g.entity) && !up };
    },
    async roadSpot(o = {}) {
      known(o, ['from', 'minM', 'maxM'], 'world.roadSpot');
      if ('from' in o && (o.from === undefined || o.from === null)) throw new GtaError(`world.roadSpot: from was given but empty (${o.from}). Leave it out for the player.`);
      const { minM = 100, maxM = Math.max(400, (o.minM ?? 0) * 1.5) } = o; if (!(minM >= 0 && maxM > minM && maxM <= 3000)) throw new GtaError('world.roadSpot: minM is 0 or more, maxM is more than minM and at most 3000.');
      const c = 'from' in o ? await point(o.from) : await globals.me.pos(), turn = Math.random() * 360, seen = new Set();
      for (const share of [0.55, 0.85, 0.25, 0.7, 0.4, 1, 0.1]) {
        const r = Math.max(1, minM + (maxM - minM) * share);
        const found = await Promise.all(Array.from({ length: 8 }, async (_, i) => { const a = (turn + i * 45 + share * 90) / 57.29578; const s = await globals.world.street([c[0] - Math.sin(a) * r, c[1] + Math.cos(a) * r, c[2]]).catch(() => null); return s?.node ? { ...s.node, street: s.id ?? s.street ?? null } : null; }));
        for (const n of found) { if (!n?.pos || seen.has(n.pos.join())) continue; seen.add(n.pos.join()); const m = Math.hypot(n.pos[0] - c[0], n.pos[1] - c[1]); if (m >= minM && m <= maxM) return { pos: n.pos, headingDeg: round((n.headingDeg + 360) % 360, 1), distanceM: round(m, 0), street: n.street }; }
      }
      return null;
    },
  };
  return { into: { Vehicle, Entity: { ...push, ...beside }, hud, Player, world } };
}

const CAR = 'const p = await me.pos(); const car = await spawn.vehicle("bogan", { at: [p[0] + 5, p[1], p[2]], inside: false }); try { ';
const END = ' } finally { await car.delete() }';
export const checks = [
  { name: 'the car ahead is found while the picture looks elsewhere, and a point on the road lies where it says', in: ['game'], changes: true, timeoutS: 50, code: tidy('const road = await world.roadSpot({ minM: 5, maxM: 150 }); await me.teleport(road.pos); await me.setHeading(road.headingDeg); const car = await spawn.vehicle("bogan", { at: await me.spot({ ahead: 9 }), inside: false }); await cam.set({ pos: await me.spot({ ahead: -1, up: 1.7 }), target: await me.spot({ ahead: -40, up: 2 }) }); await sleep(600); log((await spatial.view()).forward, await me.heading()); const got = await me.lookingAt({ kind: "vehicle", wideDeg: 10 }); await cam.release(); const p = await world.spot(road.pos, { heading: road.headingDeg, ahead: 30, right: 2 }), d = Math.hypot(p.pos[0] - road.pos[0], p.pos[1] - road.pos[1]), g = await world.ground?.(p.pos).catch(() => null); const other = await spawn.vehicle("bogan", { at: p.pos, heading: p.heading, inside: false }); await sleep(800); const q = await other.pos(), up = q[2] - p.pos[2]; await shot(); log(got?.seen, car.handle, p, d, up, g); return got?.handle === car.handle && got.seen.by === "ahead" && Math.abs(d - Math.hypot(30, 2)) < 0.2 && p.onFloor && up > 0 && up < 1.6;') },
  { name: 'a car made high up falls, and falls again when it is put back up there', in: ['game'], changes: true, timeoutS: 60, code: tidy('const at = await me.spot({ ahead: 16 }), up = [at[0], at[1], at[2] + 35]; const car = await spawn.vehicle("banshee", { inside: false, at: up }); const down = async () => await until(async () => (await car.pos())[2] < at[2] + 3, { timeout: 9000 }).then(() => true, () => false); const a = await down(), low = (await car.pos())[2] - at[2]; await sleep(1500); await car.setPos(up, { exact: true }); const b = await down(); log(a, low, b); return a && b;') },
  { name: 'doors open, shut and lock', in: ['game'], changes: true, code: CAR + 'const a = await car.doors({ open: "all" }), b = await car.doors({ close: "all", lock: true }), c = await car.doors({ lock: false }); log(a, b, c); return a.state === "verified" && a.doors.trunk > 0.1 && b.state === "verified" && b.locked && b.doors.driver < 0.05 && !c.locked' + END },
  { name: 'windows go down and up', in: ['game'], changes: true, code: CAR + 'const a = await car.windows("down"), b = await car.windows("up"); log(a, b); return a.before === "all closed" && a.state === "verified" && a.closed.driver === false && a.closed.passenger === false && b.before === "some open" && b.state === "verified" && b.closed.driver && b.closed.passenger' + END },
  { name: 'lights, indicators and alarm', in: ['game'], changes: true, code: CAR + 'const a = await car.lights({ on: true, indicators: "hazard", inside: true }), b = await car.lights({ alarm: true }); log(a, b); return a.state === "verified" && a.read.on === true && a.read.indicators === "hazard" && a.read.inside === true && b.state === "verified"' + END },
  { name: 'a pushed car moves, a frozen one is told', in: ['game'], changes: true, code: CAR + 'await sleep(600); const a = await car.push({ kmh: 40, up: 15 }); await sleep(1500); await car.freeze(true); const b = await car.push({ kmh: 40 }); log(a, b); return a.state === "verified" && a.kmh > 15 && b.state === "failed"' + END },
  // The mark is asked for by its number: the radar's own lists (world.listBlips) do not hold the marks a script makes.
  { name: 'a mark on the map and off again', in: ['game'], changes: true, code: `const p = await me.pos(), at = [p[0] + 40, p[1] + 25, p[2]], there = async id => !!await native.DOES_BLIP_EXIST(id);
      const m = await hud.mark(at), on = await there(m.mark), stands = await native.GET_BLIP_COORDS(m.mark), r = await hud.unmark(m); await sleep(200); const after = await there(m.mark); log(m, r, on, stands, after);
      await expect("the game has the mark, at that place", m.state === "verified" && on && Math.hypot(stands[0] - at[0], stands[1] - at[1]) < 1);
      await expect("and no longer once it is taken off", r.removed && !after); return true` },
  // A new car hangs above the ground as a coarse stand-in until its body is there: the answer is not given before that.
  { name: 'a new car stands on its wheels when the answer comes, and is drawn in full or said not to be', in: ['game'], changes: true, timeoutS: 60, code: 'const at = await me.spot({ ahead: 9 }), rows = []; for (const m of ["buffalo", "sultan", "granger", "lowline", "minivan", "bogan"]) { const t = Date.now(), car = await spawn.vehicle(m, { at, inside: false }), ms = Date.now() - t; try { const [wheels, drawn] = await native.batch([["IS_VEHICLE_ON_ALL_WHEELS", car], ["_IS_VEHICLE_GRAPHICS_READY", car]]), z = (await car.pos())[2]; let most = 0; await until(async () => { most = Math.max(most, Math.abs((await car.pos())[2] - z)); return false; }, { timeout: 1200, every: 60, soft: true }); rows.push({ m, ms, wheels: !!wheels, drawn: !!drawn, said: (car.warnings ?? []).some(w => /not drawn it in full/.test(w)), movedM: Math.round(most * 100) / 100 }); } finally { await car.delete(); } } log(rows); return rows.every(r => r.wheels && (r.drawn || r.said) && r.movedM < 0.12)' },
  // On a slope the game left a new car hanging nearly two metres up, asleep, and moved from there it shot off at 150 m/s.
  { name: 'a car made over a slope a moment ago and put 24 m further stays there', in: ['game'], changes: true, timeoutS: 90, code: 'const home = await me.pos(); await me.goto("Boone Speedway"); const p = await me.pos(), rows = []; try { for (const m of ["banshee", "granger", "sultan"]) { const car = await spawn.vehicle(m, { at: [p[0] + 24, p[1], p[2] + 0.5], heading: 0, inside: false }); try { const wheels = !!(await car.$.IS_VEHICLE_ON_ALL_WHEELS()), made = await car.pos(), up = Number(await car.$.GET_ENTITY_HEIGHT_ABOVE_GROUND()); let sank = 0; await until(async () => { sank = Math.max(sank, made[2] - (await car.pos())[2]); return false; }, { timeout: 1000, every: 60, soft: true }); const to = [p[0] + 4, p[1], p[2]], r = await car.setPos(to); let fast = 0, off = 0; await until(async () => { const q = await car.pos(); fast = Math.max(fast, Number(await car.$.GET_ENTITY_SPEED())); off = Math.max(off, Math.hypot(q[0] - to[0], q[1] - to[1])); return false; }, { timeout: 1200, every: 50, soft: true }); rows.push({ m, wheels, bodyMs: car.bodyMs, madeZ: made[2], upM: Math.round(up * 100) / 100, sankM: Math.round(sank * 100) / 100, state: r.state, fastest: Math.round(fast * 10) / 10, offM: Math.round(off * 100) / 100 }); } finally { await car.delete(); } } log(rows); return rows.every(r => r.fastest < 6 && r.offM < 3); } finally { await me.teleport(home); }' },
  { name: 'a car that is blown up is a wreck', in: ['game'], changes: true, code: CAR + 'const moved = await car.setPos(p.map((v, i) => v + (i === 0 ? 30 : i === 1 ? 5 : 1))), far = []; for (let i = 0; i < 6; i++) { far.push(Math.round(await me.distance(car))); await sleep(60); } log(moved, far); await expect("the car went 30 m off and stays there, away from the player", far.every(m => m > 20)); const r = await world.explode(car); log(r); return r.state === "verified" && r.destroyed === true && !!await native.IS_ENTITY_DEAD(car)' + END },
  { name: 'from the middle of a high roof to its edge, facing out', in: ['game'], changes: true, timeoutS: 90, code: 'const home = await me.pos(); try { const [b] = await facts.query("building", { sort: "-heightM", limit: 1 }); await me.teleport([b.pos[0], b.pos[1]], { layer: "roof" }); const r = await me.toEdge(); log(r); await shot(); const p = await me.pos(), a = await me.heading() / 57.29578, out = [p[0] - Math.sin(a) * 4, p[1] + Math.cos(a) * 4, p[2]]; const h = await world.raycast([out[0], out[1], p[2]], [out[0], out[1], p[2] - 40]); return r.state === "verified" && r.dropM > 5 && (!h.hit || h.distanceM > 3); } finally { await me.teleport(home); }' },
  { name: 'the car in the middle of the view is the one looked at, and the last one driven is known on foot', in: ['game'], changes: true, timeoutS: 60, code: 'const home = await me.pos(), car = await spawn.vehicle("bogan", { at: await me.spot({ ahead: 9 }), inside: false }), other = await spawn.vehicle("bogan", { at: await me.spot({ ahead: 9, right: 12 }), inside: false }); try { await cam.lookAt(car); await sleep(800); const a = await me.lookingAt({ kind: "vehicle" }); await cam.lookAt(other); await sleep(800); const b = await me.lookingAt(); await cam.release(); await me.enter(car); const c = await me.lastVehicle(); await me.leave(); const d = await me.lastVehicle(); log(a, a?.seen, b, c, d); let no = 0; for (const o of [{ kind: "cloud" }, { maxM: 9000 }, { far: 1 }]) try { await me.lookingAt(o); } catch { no++; } return a?.handle === car.handle && b?.handle === other.handle && c?.handle === car.handle && d?.handle === car.handle && no === 3; } finally { await cam.release().catch(() => {}); await me.leave().catch(() => {}); await car.delete(); await other.delete(); await me.teleport(home); }' },
  { name: 'a spot on a road lies as far off as asked, near and far', in: ['game'], changes: false, timeoutS: 60, code: 'const p = await me.pos(), out = []; for (const [minM, maxM] of [[5, 90], [200, 400], [600, 900]]) { const r = await world.roadSpot({ minM, maxM }); out.push(r && { ...r, ok: Math.hypot(r.pos[0] - p[0], r.pos[1] - p[1]) >= minM && Math.hypot(r.pos[0] - p[0], r.pos[1] - p[1]) <= maxM && Number.isFinite(r.headingDeg) }); } log(out); return out.every(r => r?.ok)' },
  { name: 'a spot along a heading, toward something and off a car is where it says', in: ['sim', 'game'], changes: false, code: 'const p = await me.pos(), a = await world.spot(p, { heading: 90, ahead: 3, right: 2 }), b = await world.spot(p, { toward: [p[0], p[1] + 50, p[2]], ahead: 4 }), c = await world.spot(me, { ahead: 2 }), d = await me.spot({ ahead: 2 }); const no = await world.spot(p, { ahead: 3 }).then(() => "accepted", e => e.message); log(a, b, c, d, no); return Math.hypot(a.pos[0] - p[0] + 3, a.pos[1] - p[1] - 2) < 0.05 && Math.hypot(b.pos[0] - p[0], b.pos[1] - p[1] - 4) < 0.05 && Math.hypot(c.pos[0] - d[0], c.pos[1] - d[1]) < 0.3 && /no front/.test(no)' },
  { name: 'a spot ahead, beside and behind is where it says, and the direction to it', in: ['sim', 'game'], changes: true, code: 'const h = await me.heading(), p = await me.pos(), f = await me.spot({ ahead: 5 }), r = await me.spot({ right: 3 }), b = await me.spot({ ahead: -4, up: 2 }), n = await me.spot({ ahead: 5, heading: 0 }); const d = q => Math.hypot(q[0] - p[0], q[1] - p[1]), off = (a, b) => Math.abs((a - b + 540) % 360 - 180); const t = [await me.headingTo(f), await me.headingTo(r), await me.headingTo(b)]; let no = 0; for (const o of [{ ahead: "far" }, { left: 2 }, 5]) try { await me.spot(o); } catch { no++; } log(h, p, f, r, b, n, t, no); return Math.abs(d(f) - 5) < 0.3 && Math.abs(d(r) - 3) < 0.3 && Math.abs(d(b) - 4) < 0.3 && n[1] - p[1] > 4.7 && off(t[0], h) < 4 && off(t[1], h - 90) < 6 && off(t[2], h + 180) < 5 && no === 3' },
  // That the horn is heard at the asked times is shown from the sound of a clip (live_proofs.mjs: a car horn at known times).
  { name: 'a horn sounds as long as asked, and a wrong length is refused', in: ['game'], changes: true, code: CAR + 'const t = Date.now(), r = await car.horn({ times: 2, seconds: 0.4 }), ms = Date.now() - t; let no = 0; for (const o of [{ seconds: 60 }, { times: 0 }, { loud: true }]) try { await car.horn(o); } catch { no++; } log(r, ms, no); return r.state === "dispatched" && ms > 1000 && ms < 3000 && no === 3' + END },
  { name: 'a door that is none is refused', in: ['game'], changes: true, code: CAR + 'let n = 0; for (const f of [() => car.doors({ open: "roof" }), () => car.doors({ opne: "all" }), () => car.windows("sideways"), () => car.push({ direction: "yonder" })]) try { await f() } catch { n++ } return n === 4' + END },
  { name: 'a police car has a siren that goes on, silent and off', in: ['game'], changes: true, code: 'const car = await spawn.vehicle("police car", { inside: false }); try { const a = await car.lights({ siren: true }), sound = await native.IS_VEHICLE_SIREN_AUDIO_ON(car), b = await car.lights({ siren: "silent" }), c = await car.lights({ siren: false }); log(car.version, a, sound, b, c); return car.version === "Police Stanier" && a.state === "verified" && a.siren && b.siren && c.state === "verified" && !c.siren; } finally { await car.delete(); }' },
];
