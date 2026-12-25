// The small things people ask for all the time, each with its result read back: a car's doors, locks, windows, lights and
// siren, a push for anything, and a mark on the map.
import { onOff } from '../onoff.mjs';
const DOORS = { driver: 0, passenger: 1, 'rear left': 2, 'rear right': 3, hood: 4, trunk: 5 };
const DOOR_WORDS = { ...DOORS, 'front left': 0, 'front right': 1, bonnet: 4, engine: 4, boot: 5, tailgate: 5 };

export const api = [
  { name: 'Vehicle.doors', sig: 'vehicle.doors({ open, close, lock, instant = false } = {})', returns: '{ doors: { driver: 0..1, passenger, "rear left", "rear right", hood, trunk }, locked, state, reason? }', changes: 'vehicle',
    tags: ['open the door', 'close the door', 'open the trunk', 'boot', 'hood', 'bonnet', 'lock the car', 'unlock', 'locked', 'doors', 'tailgate'],
    summary: 'Open, close and lock a vehicle\'s doors and read how far each stands open (0 shut, 1 wide). open and close: "driver", "passenger", "rear left", "rear right", "hood", "trunk", a list of those, or "all". lock: true or false. Without options it only reads. Waits up to 2 s for the doors to swing.',
    example: 'const car = await spawn.vehicle("bogan"); return await car.doors({ open: ["trunk", "driver"], lock: false })' },
  { name: 'Vehicle.windows', sig: 'vehicle.windows("down" | "up" | "smash", which = "all")', returns: '{ closed: { driver: bool, ... }, state }', changes: 'vehicle',
    tags: ['roll down the window', 'open the windows', 'close the windows', 'smash the window', 'break the glass', 'car window'],
    summary: 'Roll a vehicle\'s windows down or up, or smash them. which: "driver", "passenger", "rear left", "rear right", a list, or "all". Down and smashed are read back (the game then says the window is not whole). Tint: vehicle.windowTint.',
    example: 'const car = await spawn.vehicle("bogan"); return await car.windows("down")' },
  { name: 'Vehicle.lights', sig: 'vehicle.lights({ on, indicators, inside, siren, alarm } = {})', returns: '{ set: { name: value }, read: { on, indicators, inside }, siren, alarm, state, reason? }', changes: 'vehicle',
    tags: ['headlights', 'turn on the lights', 'lights off', 'blinkers', 'indicators', 'turn signal', 'hazard lights', 'siren', 'police siren', 'interior light', 'car alarm'],
    summary: 'A vehicle\'s lights and siren. on: true, false, or "auto" (the game decides). indicators: "left", "right", "hazard" or "off". inside: the cabin light. siren: true for lights and sound, "silent" for the lights alone; the lights show on a police car, ambulance or fire engine (spawn.vehicle("police car")). alarm: the car alarm. All of it is read back: read.on is true, false or "auto", read.indicators as you set them (someone driving the car uses them as well).',
    example: 'const car = await spawn.vehicle("bogan"); return await car.lights({ on: true, indicators: "hazard" })' },
  { name: 'Entity.push', sig: 'entity.push({ kmh = 30, direction = "forward", toward, up = 0, spin } = {})', returns: '{ kmh, movedM, asked, state, reason? }', changes: 'moves the entity',
    tags: ['push', 'shove', 'throw', 'launch', 'fling', 'kick', 'jump the car', 'launch into the air', 'velocity', 'speed boost', 'knock over', 'off the pier', 'momentum', 'physics', 'force', 'ragdoll'],
    summary: 'Give anything a speed at once and see it move: a car, a ped (who falls), a prop with physics. direction: "forward", "back", "left", "right" (the entity\'s own), a heading in degrees, or toward: an entity, place or [x, y, z]. up: km/h upward as well (60 throws a car about 14 m high). spin: [x, y, z] degrees a second. The speed 0.15 s later is read back; a frozen or attached thing does not move, and the answer says so.',
    example: 'const car = await spawn.vehicle("bogan"); return await car.push({ kmh: 60, up: 25 })' },
  { name: 'hud.mark', sig: 'hud.mark(target, { icon, scale = 1 } = {})  |  hud.unmark(mark)', returns: '{ mark, attached, at?, icon?, scale?, follows?, state }', changes: 'map',
    tags: ['map marker', 'mark on the map', 'blip', 'pin', 'waypoint', 'show on the radar', 'minimap', 'mark this spot', 'track on the map'],
    summary: 'Put a mark on the map and radar: at a place or [x, y, z], or on an entity, which it then follows. icon: the name of one of the game\'s blip sprites (facts.query("blip") lists them). scale: how many times the size of its icon, up to 10. hud.unmark(result) takes it off. What the radar shows by itself: world.listBlips(), which does not hold the marks made here.',
    example: 'const m = await hud.mark(await me.pos()); await sleep(2000); return await hud.unmark(m)' },
];

export function install(ctx) {
  const { GtaError, call1, op, sleep, round, point, handleOf, Entity } = ctx;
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
      for (let i = 0; i < 13 && wrong().length; i++) { await sleep(150); now = await read(); }
      if (o.lock === true) await call1('SET_VEHICLE_DOORS_LOCKED', this, 2);
      if (o.lock !== undefined) await sleep(60);
      const status = Number(await call1('GET_VEHICLE_DOOR_LOCK_STATUS', this)), locked = status > 1, bad = wrong(), names = Object.keys(DOORS);
      const ok = !bad.length && (o.lock === undefined || locked === !!o.lock);
      return { doors: named(now), locked, state: ok ? 'verified' : 'partial', ...(ok ? {} : { reason: [bad.length ? bad.map(d => names[d]).join(', ') + ' did not follow (this vehicle may not have them)' : '', o.lock !== undefined && locked !== !!o.lock ? `the lock reads ${status}` : ''].filter(Boolean).join('; ') }) };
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
        await call1('_SET_EMERGENCY_VEHICLE_SIREN_STATE', this, o.siren ? 5 : 0, 0, 0); set.siren = o.siren; await sleep(250);
      }
      if (o.alarm !== undefined) { await call1('SET_VEHICLE_ALARM', this, !!o.alarm); await (o.alarm ? call1('START_VEHICLE_ALARM', this) : call1('_STOP_VEHICLE_ALARM', this, true)); set.alarm = !!o.alarm; }
      await sleep(250);
      const siren = !!await call1('IS_VEHICLE_SIREN_ON', this), alarm = !!await call1('IS_VEHICLE_ALARM_ACTIVATED', this);
      const off = [o.siren !== undefined && siren !== !!o.siren ? 'siren' : '', o.alarm !== undefined && alarm !== !!o.alarm ? 'alarm' : ''].filter(Boolean), lamps = (await op('settings.read', { entity: await handleOf(this) }).catch(() => null))?.lamps;
      const read = lamps ? { on: lamps.held.headlights ? lamps.on.headlights : 'auto', indicators: lamps.on.hazard ? 'hazard' : lamps.on.left ? 'left' : lamps.on.right ? 'right' : 'off', inside: lamps.on.cabin } : null;
      const unread = !read && ['on', 'indicators', 'inside'].some(k => k in set);
      if (read) for (const k of ['on', 'indicators', 'inside']) if (k in set && read[k] !== set[k]) off.push(k === 'on' ? 'headlights' : k === 'inside' ? 'cabin light' : k);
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
      await call1('SET_ENTITY_VELOCITY', this, v);
      if (spin) await call1('SET_ENTITY_ANGULAR_VELOCITY', this, spin.map(d => d * Math.PI / 180));
      await sleep(150);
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
      return { mark: r.blipId, attached: !!on.entity, ...(on.pos ? { at: on.pos.map(v => round(v, 1)) } : {}), ...(r.read ?? {}), state: r.exists ? r.state : 'dispatched' };
    },
    async unmark(mark) {
      const n = Number(mark?.mark ?? mark);
      if (!n) throw new GtaError('hud.unmark(mark): what hud.mark gave back.');
      return { removed: !!(await op('blip.remove', { blipId: n })).removed };
    },
  };
  return { into: { Vehicle, Entity: push, hud } };
}

const CAR = 'const p = await me.pos(); const car = await spawn.vehicle("bogan", { at: [p[0] + 5, p[1], p[2]], inside: false }); try { ';
const END = ' } finally { await car.delete() }';
export const checks = [
  { name: 'doors open, shut and lock', in: ['game'], changes: true, code: CAR + 'const a = await car.doors({ open: "all" }), b = await car.doors({ close: "all", lock: true }), c = await car.doors({ lock: false }); log(a, b, c); return a.state === "verified" && a.doors.trunk > 0.1 && b.state === "verified" && b.locked && b.doors.driver < 0.05 && !c.locked' + END },
  { name: 'windows go down and up', in: ['game'], changes: true, code: CAR + 'const a = await car.windows("down"), b = await car.windows("up"); log(a, b); return a.before === "all closed" && a.state === "verified" && a.closed.driver === false && a.closed.passenger === false && b.before === "some open" && b.state === "verified" && b.closed.driver && b.closed.passenger' + END },
  { name: 'lights, indicators and alarm', in: ['game'], changes: true, code: CAR + 'const a = await car.lights({ on: true, indicators: "hazard", inside: true }), b = await car.lights({ alarm: true }); log(a, b); return a.state === "verified" && a.read.on === true && a.read.indicators === "hazard" && a.read.inside === true && b.state === "verified"' + END },
  { name: 'a pushed car moves, a frozen one is told', in: ['game'], changes: true, code: CAR + 'await sleep(600); const a = await car.push({ kmh: 40, up: 15 }); await sleep(1500); await car.freeze(true); const b = await car.push({ kmh: 40 }); log(a, b); return a.state === "verified" && a.kmh > 15 && b.state === "failed"' + END },
  // The mark is asked for by its number: the radar's own lists (world.listBlips) do not hold the marks a script makes.
  { name: 'a mark on the map and off again', in: ['game'], changes: true, code: `const p = await me.pos(), at = [p[0] + 40, p[1] + 25, p[2]], there = async id => !!await native.DOES_BLIP_EXIST(id);
      const m = await hud.mark(at), on = await there(m.mark), stands = await native.GET_BLIP_COORDS(m.mark), r = await hud.unmark(m); await sleep(200); const after = await there(m.mark); log(m, r, on, stands, after);
      await expect("the game has the mark, at that place", m.state === "verified" && on && Math.hypot(stands[0] - at[0], stands[1] - at[1]) < 1);
      await expect("and no longer once it is taken off", r.removed && !after); return true` },
  { name: 'a door that is none is refused', in: ['game'], changes: true, code: CAR + 'let n = 0; for (const f of [() => car.doors({ open: "roof" }), () => car.doors({ opne: "all" }), () => car.windows("sideways"), () => car.push({ direction: "yonder" })]) try { await f() } catch { n++ } return n === 4' + END },
  { name: 'a police car has a siren that goes on, silent and off', in: ['game'], changes: true, code: 'const car = await spawn.vehicle("police car", { inside: false }); try { const a = await car.lights({ siren: true }), sound = await native.IS_VEHICLE_SIREN_AUDIO_ON(car), b = await car.lights({ siren: "silent" }), c = await car.lights({ siren: false }); log(car.version, a, sound, b, c); return car.version === "Police Stanier" && a.state === "verified" && a.siren && b.siren && c.state === "verified" && !c.siren; } finally { await car.delete(); }' },
];
