// Turning anything any way: the attitude every call that takes a heading can be given (attitude.mjs reads it), set, held and
// read back here, once. Measured in the game on 2026-12-31: what is frozen keeps any attitude, people with their whole skeleton
// too and while a clip plays; a person who is not stands upright again within a second; SET_ENTITY_HEADING takes every tilt away;
// GET_ENTITY_HEADING is not the heading of a tilted thing (53 for 60, 315 for 45 upside down), the third number of its rotation is.
import { TURNS, apart, attitude, lowest, matrixOf } from '../attitude.mjs';
import { tidy } from '../check_tidy.mjs';

const DEG = 180 / Math.PI, HELD_DEG = 1, LOOSE_DEG = 15;
export const api = [
  { name: 'Entity.turn', sig: 'entity.turn({ pitch, roll, heading, rot, hold } = {})', returns: '{ rot: [pitch, roll, heading], pos, held, offDeg, state, reason? }', changes: 'how it is turned', required: ['state'],
    tags: ['tilt', 'tilted', 'pitch', 'roll', 'bank', 'lean', 'leaning', 'slant', 'angle', 'rotate', 'rotation', 'on its side', 'lay it down', 'lying down', 'lay flat', 'nose up', 'nose down', 'wheelie', 'upside down', 'turn the car over', 'on its roof', 'flip the car', 'flip it back', 'back on its wheels', 'overturned', 'rolled over', 'turn it the right way up', 'upright', 'stand it up', 'crashed car', 'floating at an angle'],
    summary: 'Turn anything any way where it is: a prop, a vehicle, a person. Degrees about its own axes: heading 0 north, 90 west; pitch + nose up, - nose down; roll + its right side down, 180 upside down. rot is all three at once, [pitch, roll, heading], as entity.rot() reads them and as attachTo and timelines take them. What is left out stays as it is. ' +
      'What stands on the ground stays on it with its lowest edge; what hangs in the air turns about its own position. hold: true freezes it so, false lets it go; left out, it is held if it was. ' +
      'Loose, it does what weight does: a car tilted a little falls back on its wheels, one with roll: 180 comes to rest on its roof ({ pitch: 0, roll: 0 } sets it back on its wheels), and the answer is read once it lies still. A person or animal who is not held stands upright again at once by the game\'s own balance, so for them pitch and roll need hold: true: they cannot walk then, and clips still play. ' +
      'The same pitch, roll, rot and hold go wherever a heading does: entity.setPos, spawn.vehicle, spawn.ped, spawn.model and the like.',
    example: 'const car = await spawn.vehicle("bogan", { inside: false }); const over = await car.turn({ roll: 180 }); const back = await car.turn({ pitch: 0, roll: 0 }); return [over, back]' },
  { name: 'Entity.rot', sig: 'entity.rot()', returns: '[pitch, roll, heading]', changes: false,
    tags: ['tilt', 'pitch', 'roll', 'rotation', 'how is it turned', 'angles', 'is it upside down'],
    summary: 'How something is turned, in degrees: [pitch, roll, heading], to be given back as rot. One attitude can be written in several ways (pitch 120 reads as pitch 60, roll 180 and the heading turned round), so compare with entity.turn\'s offDeg, not number by number.',
    example: 'const car = (await me.vehicle()) ?? await spawn.vehicle("bogan"); return await car.rot()' },
];

export function install(ctx) {
  const { globals, s, call1, calls, sleep, GtaError, Ped, Vehicle, round } = ctx;
  const D = v => (s.h?.simulator ? v : v * DEG);  // the simulator answers in degrees
  const wrap = h => ((h % 360) + 360) % 360;
  const degrees = raw => { const [p, r, h] = (Array.isArray(raw) ? raw : [0, 0, 0]).map(D); return [p, r, wrap(h)]; };
  const rotOf = async e => degrees(await call1('GET_ENTITY_ROTATION', e, 2));
  const told = r => { const roll = round(r[1], 1); return [round(r[0], 1), roll === -180 ? 180 : roll, round(r[2], 1) % 360]; };
  const boxOf = async e => { const b = await globals.spatial.box(e); return { min: b.min, max: b.max, size: b.size }; };
  const floorUnder = async (e, [x, y, z], up, down) => { const h = await globals.world.raycast([x, y, z + up], [x, y, z - down], { ignore: e, solid: true }).catch(() => null); return h?.hit ? h.pos[2] : null; };

  // Refused before anything is changed or made. kind: what it is, or will be.
  function possible(want, kind, call, held = false) {
    if (kind === 'ped' && !(want.hold ?? held) && [want.pitch, want.roll].some(v => v !== undefined && Math.abs(v) > 0.5))
      throw new GtaError(`${call}: a person or animal who is not held stands upright again at once, by the game's own balance. hold: true keeps them tilted: they cannot walk then, and clips still play. Nothing was changed.`);
  }

  // e as `want` says, where it is or at `to` ([x, y]: on the floor there; [x, y, z]: exactly there).
  async function turn(e, want, { to, exact = false, call = 'entity.turn' } = {}) {
    const [there, at, spin, frozen, on, inside] = await calls([{ name: 'DOES_ENTITY_EXIST', args: [e] }, { name: 'GET_ENTITY_COORDS', args: [e, false] }, { name: 'GET_ENTITY_ROTATION', args: [e, 2] }, { name: '_IS_ENTITY_FROZEN', args: [e] }, { name: 'IS_ENTITY_ATTACHED', args: [e] },
      ...(e instanceof Ped ? [{ name: 'IS_PED_IN_ANY_VEHICLE', args: [e, false, false, false] }] : [])]);
    if (!there) return { state: 'failed', reason: 'it no longer exists' };
    if (inside) throw new GtaError(`${call}: they sit in a vehicle and turn with it. Turn the vehicle, or let them get out first.`);
    if (on) throw new GtaError(`${call}: it hangs on something and turns with that. entity.attachTo(parent, { offset, rot: [pitch, roll, heading] }) turns it there, entity.detach() lets it go.`);
    const person = e instanceof Ped, car = e instanceof Vehicle, was = spin.map(D), hold = want.hold ?? !!frozen;
    possible(want, person ? 'ped' : 'entity', call, !!frozen);
    // Held people keep what is not named; loose ones are upright whatever was read a moment ago.
    const rot = [want.pitch ?? (person && !hold ? 0 : was[0]), want.roll ?? (person && !hold ? 0 : was[1]), want.heading ?? was[2]], tilted = apart(rot, [0, 0, rot[2]]) > 5;
    const box = await boxOf(e), low = lowest(box.min, box.max, rot), gap = hold ? 0.005 : car && tilted ? 0.08 : 0.02;
    let pos = to?.length === 3 ? to.slice() : [...(to ?? at).slice(0, 2), at[2]], grounded = false;
    if (to?.length === 2) {
      const z = await floorUnder(e, pos, 2, 60);
      if (z === null) return { state: 'failed', reason: 'no floor could be read at [x, y]: give the height too. Nothing was changed.' };
      pos[2] = z - low + gap; grounded = true;
    } else if (!to || (person && !exact)) {
      // It stood on something: then its lowest edge does afterwards. Anything else turns about its own position.
      const foot = pos[2] + (to ? -1 : lowest(box.min, box.max, was)), z = await floorUnder(e, [pos[0], pos[1], foot], 0.6, 0.6);
      if (z !== null) { pos[2] = z - low + gap; grounded = true; }
    }
    const put = () => calls([{ name: 'FREEZE_ENTITY_POSITION', args: [e, false] }, { name: 'SET_ENTITY_COORDS_NO_OFFSET', args: [e, pos, false, false, false, -1] }, { name: 'SET_ENTITY_ROTATION', args: [e, rot.map(v => v / DEG), 2, true] },
      ...(person ? [] : [{ name: 'SET_ENTITY_VELOCITY', args: [e, [0, 0, hold ? 0 : -0.3]] }, { name: 'SET_ENTITY_ANGULAR_VELOCITY', args: [e, [0, 0, 0]] }, ...(hold ? [] : [{ name: 'ACTIVATE_PHYSICS', args: [e] }])]), ...(hold ? [{ name: 'FREEZE_ENTITY_POSITION', args: [e, true] }] : [])]);
    await put();
    let still = true;
    if (hold || person) await sleep(150);
    else {
      if (car && grounded && !tilted) await call1('SET_VEHICLE_ON_GROUND_PROPERLY', e, true, false, false).catch(() => {});
      // High up a vehicle hangs asleep until something pushes it along its nose.
      if (car && !grounded && await call1('GET_ENTITY_HEIGHT_ABOVE_GROUND', e, false).catch(() => 0) > 2.5) await call1('SET_VEHICLE_FORWARD_SPEED', e, 1, false).catch(() => {});
      // Let down on its roof or side it would roll on: that is taken out while it settles.
      if (car && grounded && matrixOf(rot)[2][2] < 0.7) for (const end = Date.now() + 1500; Date.now() < end; await sleep(60)) await call1('SET_ENTITY_ANGULAR_VELOCITY', e, [0, 0, 0]);
      await sleep(150);
      let calm = 0, last = await rotOf(e);
      for (const end = Date.now() + 4000; Date.now() < end && calm < 4; await sleep(100)) { const [v, now] = [await e.speed(), await rotOf(e)]; calm = v < 0.4 && apart(now, last) < 0.3 ? calm + 1 : 0; last = now; }
      still = calm >= 4;
    }
    const [now, p, stays] = [await rotOf(e), await e.pos(), !!await call1('_IS_ENTITY_FROZEN', e)], off = apart(now, rot), moved = Math.hypot(p[0] - pos[0], p[1] - pos[1], hold || person || grounded ? p[2] - pos[2] : 0);
    const near = moved < (hold || person ? 0.1 : grounded ? 1.5 : 0.5), right = off <= (hold || person ? HELD_DEG + (person && !hold ? 4 : 0) : LOOSE_DEG), good = right && near && still && stays === hold;
    const why = [stays !== hold && (hold ? 'the game did not hold it' : 'the game still holds it'),
      !right && (hold ? `it is ${round(off, 1)} degrees from what was asked` : `it was turned as asked and, being loose, moved on by its own weight: ${round(off, 0)} degrees from it now. hold: true keeps it as asked`),
      !near && (hold || right ? `it is ${round(moved, 1)} m from where it was put` : null), !still && 'it is still moving'].filter(Boolean).join('; ');
    return { rot: told(now), pos: p.map(v => round(v, 2)), held: stays, offDeg: round(off, 1), state: good ? 'verified' : 'partial', ...(good ? {} : { reason: why }) };
  }
  // For a call that has just made something: turned as asked, and said when it is not so.
  async function made(e, want, call, log) {
    const r = e.turned = await turn(e, want, { call });
    if (r.state !== 'verified') log?.(`${call}: made, but not turned as asked: ${r.reason}.`);
    return r;
  }
  ctx.turning = { turn, made, possible, rotOf, degrees, read: (o, call) => attitude(o, call, GtaError) };

  return { into: { Entity: {
    async turn({ pitch, roll, heading, rot, hold } = {}) {
      const o = Object.fromEntries(Object.entries({ pitch, roll, heading, rot, hold }).filter(([, v]) => v !== undefined)), want = attitude(o, 'entity.turn', GtaError) ?? (o.heading !== undefined ? { heading: Number(o.heading) } : null);
      if (!want) throw new GtaError(`entity.turn: say how: ${TURNS.join(', ')}. For example { pitch: 20 }, { roll: 180 } or { rot: [0, 0, 90], hold: true }.`);
      return await turn(this, want);
    },
    async rot() { return told(await rotOf(this)); },
  } } };
}

const near = `const apart = (a, b) => { const m = ([p, r, h]) => { const [x, y, z] = [p, r, h].map(v => v * Math.PI / 180), [cx, sx, cy, sy, cz, sz] = [Math.cos(x), Math.sin(x), Math.cos(y), Math.sin(y), Math.cos(z), Math.sin(z)]; return [cz * cy - sz * sx * sy, -sz * cx, cz * sy + sz * sx * cy, sz * cy + cz * sx * sy, cz * cx, sz * sy - cz * sx * cy, -cx * sy, sx, cx * cy]; }, p = m(a), q = m(b); return Math.acos(Math.max(-1, Math.min(1, (p.reduce((s, v, i) => s + v * q[i], 0) - 1) / 2))) * 180 / Math.PI; }; const p = await me.pos();`;
const PED = 'a_m_x_aa_activewear_casual_mixed_mid_00';
export const checks = [
  { name: 'a prop, a car and a person keep every tilt they are held in, and read back so a second later', changes: true, timeoutS: 60, code: tidy(`${near}
    const up = p[2] + 12, all = await Promise.all([spawn.model("prop_am_bin_04e", { at: [p[0], p[1] + 8, up], rot: [20, -30, 70], hold: true }), spawn.vehicle("bogan", { inside: false, keepPrevious: true, at: [p[0] + 8, p[1] + 8, up], pitch: 25, roll: 40, heading: 200, hold: true }), spawn.ped("${PED}", { at: [p[0] - 5, p[1] + 5, p[2]], pitch: -35, hold: true })]);
    const said = all.map(e => e.turned), off = [];
    for (const rot of [[20, 0, 0], [0, 45, 90], [90, 0, 30], [120, 10, 20], [0, 180, 45], [-60, 170, 300]]) { const r = await Promise.all(all.map(e => e.turn({ rot, hold: true }))); await sleep(700); const now = await Promise.all(all.map(e => e.rot())); off.push(...r.map((x, i) => x.state === "verified" ? apart(now[i], rot) : 999)); }
    const kept = await all[0].turn({ rot: [15, 25, 40] }), turned = await all[0].setHeading(130), after = await all[0].rot(); log(said, off.map(v => Math.round(v * 10) / 10), kept, turned.state, after);
    return said.every(r => r.state === "verified") && off.length === 18 && off.every(d => d < 1) && apart(after, [15, 25, 130]) < 1;`) },
  { name: 'game: a car is laid on its roof and back on its wheels, twice, and one tilted a little falls back', in: ['game'], changes: true, timeoutS: 60, code: tidy(`const car = await spawn.vehicle("bogan", { inside: false }); const a = await car.turn({ roll: 180 }); await shot(); const b = await car.turn({ pitch: 0, roll: 0 }), c = await car.turn({ roll: 180 }), d = await car.turn({ pitch: 0, roll: 0 }), e = await car.turn({ roll: 30 }); log(a, b, c, d, e);
    return [a, b, c, d].every(r => r.state === "verified") && e.state === "partial" && /hold: true/.test(e.reason) && Math.abs(e.rot[1]) < 10;`) },
  { name: 'who is not held cannot be tilted, and wrong angles are refused before anything is made', changes: true, code: tidy(`const n = (await spawn.recent()).length, said = []; for (const f of [() => spawn.ped("${PED}", { pitch: 30 }), () => spawn.model("prop_am_bin_04e", { rot: [1, 2] }), () => spawn.model("prop_am_bin_04e", { rot: [1, 2, 3], roll: 4 }), () => spawn.vehicle("bogan", { roll: "left" })]) { try { await f(); said.push("made"); } catch (e) { said.push(e.message); } } log(said); return /hold: true/.test(said[0]) && /rot is .* got \\[1, 2\\]/.test(said[1]) && /twice/.test(said[2]) && /roll is .*number.* got "left"/.test(said[3]) && (await spawn.recent()).length === n;`) },
  { name: 'a timeline that tilts a prop reads back how it was turned', changes: true, code: tidy(`${near} const box = await spawn.model("prop_am_bin_04e", { at: [p[0], p[1] + 6, p[2] + 4], hold: true }); const t = await timeline.start({ duration: 4, tracks: [{ kind: "entity", name: "lean", entity: box, keys: [{ at: 0, rot: [0, 0, 0] }, { at: 1, rot: [40, 60, 90] }] }] }); await sleep(1600); const s = await t.status(), rot = await box.rot(); await t.stop(); const e = (s.value ?? s).tracks[0].effect; await sleep(200); const back = await box.rot(); log(t.state, e, rot, back); return e.measured && e.held && e.worstDeg < 3 && Math.abs(rot[0] - 40) < 1 && Math.abs(rot[1] - 60) < 1 && Math.abs(rot[2] - 90) < 1 && apart(back, [0, 0, 0]) < 1;`) },
];
