// Light for film: a lamp with a colour and a brightness that stays with a person, a car, a thing or a place.
//
// The addon draws it in every frame of the game (addon/src/engine/lamps.cpp); a light drawn from a script misses frames,
// and that is what flickers. Here is where it goes and how strong it is: the game's own scripts use 0.5 to 125, by day
// that is not seen, so brightness is told by what it does to what it lights, and the game's number follows from it.
import { oneOrAll, noLostOptions } from '../given.mjs';
import { parseColour } from './materials.mjs';

// Where the lamp hangs, seen from what it lights: right, ahead, up. In front it is a little aside, or a face looks flat.
const FROM = { front: [0.38, 0.88, 0.28], left: [-0.95, 0.2, 0.25], right: [0.95, 0.2, 0.25], behind: [0.3, -0.88, 0.37], above: [0, 0.3, 0.95], below: [0, 0.5, -0.87] };
// What lights a shaded face well at noon: this number from this far. The light falls off with the square of the distance.
export const DAY = { intensity: 30000, fromM: 0.9 };
const MOST = 1e7, HEAD = 21030;
export const intensityFor = (brightness, distance) => Math.min(MOST, brightness * DAY.intensity * (distance / DAY.fromM) ** 2);

// The colour of a white lamp by its temperature (an approximation of a black body, good to a few hundredths from 1500 to 12000 K).
export function kelvin(k) {
  const t = k / 100, c = v => Math.round(Math.min(255, Math.max(0, v)) / 255 * 1000) / 1000;
  return [c(t <= 66 ? 255 : 329.7 * (t - 60) ** -0.1332), c(t <= 66 ? 99.47 * Math.log(t) - 161.12 : 288.12 * (t - 60) ** -0.0755), c(t >= 66 ? 255 : t <= 19 ? 0 : 138.52 * Math.log(t - 10) - 305.04)];
}
const WHITES = { candle: 1900, warm: 3000, tungsten: 3200, neutral: 4500, daylight: 5600, cool: 7000 };
export function lampColour(c, where, Err) {
  if (typeof c === 'string') {
    const word = c.trim().toLowerCase(), k = WHITES[word.replace(/ (white|light)$/, '')] ?? Number(/^(\d{4,5}) ?k$/.exec(word)?.[1]);
    if (k) { if (k < 1500 || k > 12000) throw new Err(`${where}: a white is 1500K to 12000K.`); return kelvin(k); }
  }
  return parseColour(c, where, Err).rgba.slice(0, 3);
}

const TAGS = ['lamp', 'light', 'lighting', 'light her face', 'light the face', 'light in the car', 'film light', 'key light', 'fill light', 'rim light', 'back light', 'spotlight', 'flicker', 'too dark', 'more light on her', 'coloured light', 'neon light', 'lantern', 'light by day'];
export const api = [
  { name: 'lamp.on', sig: 'lamp.on(what, { from = "front", distance, brightness = 1, colour = "daylight", reach: number, seconds = 0, stay = false } = {})', in: ['game'], required: ['state'], changes: 'light, until the script ends', tags: TAGS,
    returns: '{ lamp, at, with?, intensity, reachM, colour, distanceM, offCm?: { mean, worst }, state }',
    summary: 'A light for filming that stays with what it lights, in every frame, by day too. what: a person (their face; in a car the lamp goes with the car), a vehicle, a thing, or a point (then the lamp hangs right there). from: front, left, right, behind, above, below, seen from the one who is lit, or [right, ahead, up] in metres from the face or the middle of the thing. distance: metres from what it lights (0.9 for a person). brightness: 1 lights a face in the shade well at noon, from any distance; 0.3 is a touch; at night begin with 0.001. colour: a name, "#RRGGBB", [r, g, b], or a white: "warm", "tungsten", "daylight", "cool", "3200K". reach: metres after which it lights nothing. The lamp itself is not seen, throws no shadow and shines to all sides. It goes out when the script ends, after seconds, or with what it is on; stay: true keeps it until lamp.off. Put it on before film.take: it works in live takes and in exact ones. At most 8. state is dispatched: the game keeps no record of a light to read back, look with shot(). offCm says how far it was from its place beside what moves.',
    example: 'const car = await spawn.vehicle("bogan", { inside: false }), p = await spawn.ped("s_m_x_aa_officeworkermid_00"); await car.put(p, "driver"); const key = await lamp.on(p, { from: "front", colour: "warm" }); return key' },
  { name: 'lamp.set', sig: 'lamp.set(lamp, { brightness: number, colour: any, reach: number, seconds: number, on: true | false } = {})', in: ['game'], required: ['state'], changes: 'light', returns: '{ lamp, intensity, reachM, colour, on, state }', tags: ['dim the light', 'brighter', 'change the lamp'],
    summary: 'Change a lamp while it is on: how bright, which colour, how far, how many seconds from now; on: false darkens it without losing it. lamp: the answer of lamp.on or its number.', example: 'const l = await lamp.on(me); return await lamp.set(l, { brightness: 0.4, colour: "red" })' },
  { name: 'lamp.off', sig: 'lamp.off(lamp | "all")  |  lamp.list()', in: ['game'], returns: '{ out, left, over?, state } | [{ lamp, at, with?, intensity, reachM, colour, on, offCm?, secondsLeft?, stay }]', tags: ['switch the lamp off', 'take the lamp away', 'which lamps are on'],
    summary: 'Put one lamp out, or all of them ("all", or no argument). over: true says it had gone out by itself. lamp.list() tells which are on.', example: 'const l = await lamp.on(me); await lamp.off(l); return await lamp.list()' },
];

export function install(ctx) {
  const { op, Entity, Ped, GtaError, point, handleOf, call1, globals, s: session } = ctx;
  const fail = (what, why) => { throw new GtaError(`${what}: ${why}`); };
  const number = (what, name, v, low, high) => { if (!Number.isFinite(v) || v < low || v > high) fail(what, `${name} is ${low} to ${high}, not ${JSON.stringify(v) ?? String(v)}.`); return v; };
  const idOf = (l, what) => { const id = l && typeof l === 'object' ? l.lamp : l; if (!Number.isInteger(id) || id < 1) fail(what, 'give the answer of lamp.on, or its number (lamp.list() has them).'); return id; };
  // How far each lamp of this server hangs from what it lights: lamp.set tells brightness by it.
  const far = ctx.E.lampDistances ??= new Map();
  const tell = (id, v) => ({ ...v, ...(far.has(id) ? { distanceM: Math.round(far.get(id) * 100) / 100 } : {}) });

  // What the lamp goes with, and the spot it lights in that one's own frame. A head nods and turns; the light must not.
  async function subject(what) {
    if (what instanceof Ped) {
      const base = await what.vehicle() ?? what;
      const [read, p] = [[...await call1('GET_PED_BONE_COORDS', what, HEAD, [0, 0, 0])], await what.pos()];
      const head = Math.hypot(...read.map((v, i) => v - p[i])) < 3 ? read : [p[0], p[1], p[2] + 0.65];  // a body that is not alive yet has no bones
      return { base, spot: [...await call1('GET_OFFSET_FROM_ENTITY_GIVEN_WORLD_COORDS', base, head)], usual: 0.9 };
    }
    const box = await globals.spatial.box(what), [a, b] = [box.min, box.max], size = Math.max(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    return { base: what, spot: a.map((v, i) => (v + b[i]) / 2), usual: Math.max(0.9, size / 2 + 1.5) };
  }
  async function on(what, { from = 'front', distance, brightness = 1, colour = 'daylight', reach, seconds = 0, stay = false } = {}) {
    const W = 'lamp.on';
    if (what === undefined || what === null) fail(W, 'say what it lights: a person, a vehicle, a thing or a point [x, y, z].');
    noLostOptions(arguments[1], ['from', 'distance', 'reach', 'colour', 'brightness', 'seconds'], W, GtaError);
    number(W, 'brightness', brightness, 0, 100); number(W, 'seconds', seconds, 0, 86400);
    if (distance !== undefined) number(W, 'distance', distance, 0.1, 60);
    const own = Array.isArray(from);
    if (own ? from.length !== 3 || !from.every(Number.isFinite) || !Math.hypot(...from) : !Object.hasOwn(FROM, from)) fail(W, `from is ${Object.keys(FROM).join(', ')}, or [right, ahead, up] in metres.`);
    const who = typeof what === 'string' ? await ctx.entity(what) : what, body = { colour: lampColour(colour, W, GtaError), seconds, stay };
    let d;
    if (who instanceof Entity) {
      const { base, spot, usual } = await subject(who), way = own ? from : FROM[from], long = Math.hypot(...way);
      d = distance ?? (own ? long : usual);
      body.entity = await handleOf(base);
      body.offset = spot.map((v, i) => v + way[i] / long * d);
    } else {
      if (arguments[1]?.from !== undefined) fail(W, 'at a point the lamp hangs right there: leave from out, or give the person or thing it lights.');
      body.at = await point(who); d = distance ?? 2;
    }
    body.intensity = intensityFor(brightness, d);
    body.reach = reach === undefined ? Math.min(200, Math.max(4, d * 3)) : number(W, 'reach', reach, 0.1, 200);
    if (!stay && !session.lampEnds) {
      const ends = session.lampEnds = [];  // by hand: when the script has ended there is no session left to ask
      (session.onEnd ??= []).push(() => Promise.all(ends.map(lamp => ctx.E.bridge.request('lamp.off', { lamp }, { timeout: 4000 }).catch(() => {}))));
    }
    const v = await op('lamp.on', body, { timeout: 12000 });
    if (!stay) session.lampEnds.push(v.lamp);
    far.set(v.lamp, d);
    return tell(v.lamp, v);
  }
  return { globals: { lamp: {
    on,
    async set(which, { brightness, colour, reach, seconds, on: lit } = {}) {
      const W = 'lamp.set', id = idOf(which, W), body = { lamp: id };
      noLostOptions(arguments[1], ['brightness', 'colour', 'reach', 'seconds', 'on'], W, GtaError);
      if (brightness !== undefined) body.intensity = intensityFor(number(W, 'brightness', brightness, 0, 100), far.get(id) ?? DAY.fromM);
      if (colour !== undefined) body.colour = lampColour(colour, W, GtaError);
      if (reach !== undefined) body.reach = number(W, 'reach', reach, 0.1, 200);
      if (seconds !== undefined) body.seconds = number(W, 'seconds', seconds, 0, 86400);
      if (lit !== undefined) { if (typeof lit !== 'boolean') fail(W, 'on is true or false.'); body.on = lit; }
      if (Object.keys(body).length < 2) fail(W, 'say what changes: brightness, colour, reach, seconds or on.');
      return tell(id, await op('lamp.set', body, { timeout: 8000 }));
    },
    async off(...args) {
      const which = oneOrAll(args, 'lamp.off', 'the answer of lamp.on, its number or "all"', GtaError) ?? 'all';
      return await op('lamp.off', which === 'all' ? { all: true } : { lamp: idOf(which, 'lamp.off') });
    },
    list: async () => (await op('lamp.list', {})).lamps,
  } } };
}

// How evenly a face is lit, from the pictures: how bright its brightest skin is in a box round the head, picture by picture.
// Not the middle of a small box: somebody who leans forward puts a beard or glasses there, and the light has not changed.
const EVEN = `const even = files => { const l = files.map(f => vision.tones(f, [0.42, 0.12, 0.58, 0.5]).luma.p95), mean = l.reduce((a, b) => a + b) / l.length;
  return { mean: +mean.toFixed(1), spread: +(Math.sqrt(l.reduce((a, b) => a + (b - mean) ** 2, 0) / l.length) / mean).toFixed(3), step: +(Math.max(...l.slice(1).map((v, i) => Math.abs(v - l[i]))) / mean).toFixed(3) }; };`;
export const checks = [
  { name: 'lamp: on a driver it goes with the car, and off is off', changes: true, in: ['sim'], code: `
      const car = await spawn.vehicle("bogan", { inside: false, keepPrevious: true }), p = await spawn.ped("s_m_x_aa_officeworkermid_00", { hold: true });
      try {
        await car.put(p, "driver"); const l = await lamp.on(p, { colour: "warm", brightness: 0.5 }), dim = await lamp.set(l, { brightness: 0.25 }), off = await lamp.off(l);
        log(l, dim, off); return l.with === car.handle && Math.abs(l.intensity / dim.intensity - 2) < 0.01 && off.out === 1 && !(await lamp.list()).some(x => x.lamp === l.lamp);
      } finally { await p.delete(); await car.delete(); }` },
  // The camera sits in the cabin before the driver's face, the car drives, and the same take is filmed frame by frame without and with the lamp.
  { name: 'lamp: a face in the shade of a car is lit evenly through a whole moving take', changes: true, in: ['game'], timeoutS: 240, code: `${EVEN}
      const home = await me.pos(), made = [];
      try {
        await game.weather("SUNNY"); await game.setClock(12, 0); await me.teleport([-2548.4, -3213.3]);
        let line = []; await until(async () => (line = (await world.street(me, { lineM: 200 }).catch(() => ({}))).line ?? []).length > 8, { timeout: 25000 });
        const here = await me.pos(), d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]), near = line.reduce((b, q, i) => (d(q, here) < d(line[b], here) ? i : b), 0), i0 = Math.max(0, near - 3), a = line[i0], b = line[i0 + 1], z = line.slice(i0).find(q => d(q, a) > 80) ?? line.at(-1);
        const heading = Math.atan2(a[0] - b[0], b[1] - a[1]) * 180 / Math.PI, car = await spawn.vehicle("bogan", { at: [a[0], a[1], a[2] + 1], heading, inside: false, keepPrevious: true }), p = await spawn.ped("s_m_x_aa_officeworkermid_00", { at: [here[0] + 2, here[1], here[2]], hold: true });
        made.push(p, car); await car.put(p, "driver"); await sleep(1500);
        const head = await native.call("GET_PED_BONE_COORDS", [p, 21030, [0, 0, 0]]), o = [...await native.call("GET_OFFSET_FROM_ENTITY_GIVEN_WORLD_COORDS", [car, [...head]])];
        // A camera that goes with something keeps its distance along the axes of the world: turned the way the car stands.
        const t = heading * Math.PI / 180, [r, f] = [o[0] + 0.12, o[1] + 0.7], cam1 = at => ({ at, from: car, pos: [r * Math.cos(t) - f * Math.sin(t), r * Math.sin(t) + f * Math.cos(t), o[2] + 0.02], target: { entity: p, bone: "head" }, fov: 40 });
        await world.population({ people: 0, traffic: 0, parked: 0 }); await world.clear({ radius: 200, keep: made });
        const shot = { seconds: 3, fps: 15, camera: [cam1(0), cam1(2.9)], actors: [{ who: car, name: "car", start: { pos: [a[0], a[1], a[2] + 0.6], heading }, do: [{ at: 0, drive: [z[0], z[1], z[2] + 1], speedKmh: 45, rolling: true }] }] };
        const take = async () => { const r = await film.take(shot, { final: true, sound: false, format: "png", maxWidth: 640, attach: false }); await expect("every frame is confirmed", r.confirmed === 45); return even(Array.from({ length: 45 }, (_, i) => r.dir + "/" + String(i).padStart(5, "0") + ".png")); };
        const dark = await take(); await lamp.on(p); const lit = await take();
        // The same drive at its own speed: how far the lamp was from its place beside the face, read in every frame.
        const exactOff = (await lamp.list())[0].offCm; await lamp.off(); await lamp.on(p); await film.rehearse(shot); const liveOff = (await lamp.list())[0].offCm;
        log({ dark, lit, exactOff, liveOff });
        return lit.mean > dark.mean * 1.3 && lit.spread < 0.04 && lit.step < 0.05 && liveOff.mean < 8;
      } finally { await world.population(null).catch(() => {}); for (const x of made) await x.delete().catch(() => {}); await me.teleport(home).catch(() => {}); }` },
];
