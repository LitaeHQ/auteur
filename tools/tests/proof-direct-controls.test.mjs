// Do six checks of proof_direct fail on the case they are there for? Each runs against a small stand-in for the game:
// once with everything right, and once for every fault, among them the ones a reviewer found they let through (sheet
// frames backwards or shuffled, stars that could never come, a man who could not have joined, a place 200 m off, a paint
// of another colour). No engine and no game: only the logic of the checks is tried.
import test from 'node:test';
import assert from 'node:assert/strict';
import { checks } from '../../mcp/lang/modules/proof_direct.mjs';
import { install as law } from '../../mcp/lang/modules/law.mjs';

const AsyncFunction = (async () => {}).constructor;
const code = part => { const l = checks.filter(c => c.name.includes(part)); assert.equal(l.length, 1, part); return l[0].code; };

function world(fault) {
  let now = 1e6, n = 0; const is = f => fault === f, all = [], files = new Map(), said = (state = 'verified') => ({ ok: true, state });
  const S = { cam: null, line: null, limit: 5, stars: 0, incident: 0, hold: false, minute: 700, here: [0, 0, 10] };
  const flat = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const tick = ms => { for (const end = now + ms; now < end;) { now += Math.min(50, end - now); if (S.hold) { S.limit = 0; S.stars = 0; } if (S.incident && now > S.incident + 3000 && !is('the police never mind him')) S.stars = Math.min(3, S.limit); for (const e of all) for (const foe of e.foes) if (!is('nobody is hurt')) foe.hp -= 0.25; if (is('a bystander is hurt') && all.some(e => e.foes.length)) all.at(-1).hp -= 1; } };
  const sleep = async ms => tick(ms);
  class Thing {
    constructor(at) { Object.assign(this, { handle: '#' + n++, at, hp: 200, foes: [], paints: ['p0'], colour: [200, 200, 200] }); all.push(this); }
    async pos() { return [...this.at]; } async health() { return this.hp; } async delete() { this.gone = true; return said(); } async distance(o) { return flat(this.at, o.at); }
    async fight(o) { if (!is('nobody fights')) this.foes.push(o); if (is('he joins in by himself') && all.length > 2) all[2].foes.push(this); return said(); }
    async expression() { this.tongue = [now, is('the tongue stays out') ? Infinity : now + 4000]; return said(); }
    async mood(m) { if (m === undefined) return { mood: this.is }; this.is = m; return said(); }
    // The face: forty bones. At rest it twitches, now and then and each time in another way, by as much as a face that is made.
    face(i) { const own = k => 6 * Math.sin(i * 7.3 + k * 2.1) * (Math.sin(i * 3.7 + k) > 0.2 ? 1 : 0), slot = Math.floor(now / 2500), idle = Math.abs(Math.sin(slot * 91.7)) < 0.2 ? own(20 + slot % 5) : 0, none = is('the face never changes');
      let v = idle; if (!none && this.tongue && now >= this.tongue[0] && now < this.tongue[1]) v += own(1); if (!none && this.is) v += own(this.is === 'sleeping' && !is('both moods are the same face') ? 3 : 2); return [Math.sin(i) * 0.05 + v / 1000, Math.cos(i * 1.7) * 0.05, i * 0.001]; }
    async setPos(q) { this.at = [...q]; return said(); }
    // The body: a man at rest sways by a centimetre or two; the scene puts his hands somewhere else, the same every time.
    async bones(names) { const sway = Math.sin(now / 700 + this.at[0]) * 0.01, hand = this.scene ? 0.45 + (this.play > 1 && is('the second time it is another pose') ? 0.2 : 0) : sway; return { bones: names.map((k, i) => ({ pos: [this.at[0] + (i === 2 || i === 3 ? hand : 0), this.at[1] + i * 0.3, this.at[2]] })) }; }
    async parts() { return { value: { parts: [{ slot: '0xFDB508CB', item: this.paints.at(-1) }] } }; }
    async paint(name) { const seen = is('another colour is painted') && name === 'hot pink' ? 'red' : is('green is painted') && name === 'hot pink' ? 'green' : is('pink is not in the picture') ? 'red' : name; this.colour = { white: [230, 205, 165], red: [167, 64, 48], green: [60, 150, 50], 'hot pink': [172, 72, 81] }[seen]; this.paints.push('paint ' + name); return { state: 'verified', value: { layers: [{ item: this.paints.at(-1), rgb: '#DB2C7B' }] } }; }
  }
  const me = { pos: async () => [...S.here], teleport: async p => { S.here = [...p]; return said(); }, goto: async () => { S.here = is('he is put down 200 m off') ? [1200, 0, 10] : [1000, 3, 10]; return said(); } };
  const cops = []; let on = new Set();
  const NATIVES = { GET_ENTITY_BONE_INDEX_BY_NAME: (e, k) => k.joaat === 'skel_head' ? 10 : 51, GET_WORLD_POSITION_OF_ENTITY_BONE: (e, i) => e.face(i), GET_PLAYER_WANTED_LEVEL: () => S.stars, GET_MAX_WANTED_LEVEL: () => S.limit, IS_PED_IN_COMBAT: p => p.foes.length > 0, GET_ENTITY_COORDS: () => [...S.here], GET_ENTITY_HEIGHT_ABOVE_GROUND: () => 1, IS_ENTITY_PLAYING_ANIM: (e, d) => on.size > 0, IS_ENTITY_PLAYING_ANIM_SCENE: e => !!e.says, IS_ENTITY_ON_FIRE: e => !!e.burns, GET_NUMBER_OF_FIRES_IN_RANGE: () => all.filter(e => e.burns && !e.gone).length };
  const set = (name, v) => { assert.equal(name, 'SET_MAX_WANTED_LEVEL'); S.limit = is('a run keeps the limit at none') ? 0 : v; S.stars = Math.min(S.stars, S.limit); };
  const native = new Proxy({ call: async (name, v) => set(name, v), batch: async l => l.map(([name, ...a]) => NATIVES[name](...a)) }, { get: (t, name) => t[name] ?? (async (...a) => { assert.ok(NATIVES[name], 'the stand-in has no native ' + String(name)); return NATIVES[name](...a); }) });
  // What stands round the camera: a colour for each direction. A picture is the way the camera looked and how light it was.
  const look = (yaw, h, light) => { const r = (yaw * Math.PI) / 180, w = (k, p) => 60 * Math.sin(k * r + p + h * 2); return [128 + w(3, 0) + light, 128 + w(5, 1) + light, 128 + w(7, 2) + light]; };
  const yawAt = t => S.line ? ((t - S.line.t0) / 1000 * 40 + 540) % 360 - 180 : S.cam?.rot[2] ?? 0;
  const vision = { tones: (file, [l, t, r, b]) => { const p = files.get(file); assert.ok(p, 'no picture ' + file); if (p.colour) return { mean: p.colour }; let u = (l + r) / 2, v = (t + b) / 2, q = p.tiles[0]; if (p.tiles.length > 1) { const c = Math.floor(u * 3), w = Math.floor(v * 2); q = p.tiles[w * 3 + c]; u = u * 3 - c; v = v * 2 - w; } return { mean: look(q.yaw + (u - 0.5) * 80, v, q.light) }; } };
  const order = { 'the frames are backwards': [5, 4, 3, 2, 1, 0], 'the frames are shuffled inside each half': [1, 2, 0, 5, 3, 4], 'two neighbours are swapped': [0, 1, 3, 2, 4, 5], 'the halves are swapped': [3, 4, 5, 0, 1, 2], 'every frame is the first': [0, 0, 0, 0, 0, 0] }[fault] ?? [0, 1, 2, 3, 4, 5];
  const g = {
    me, native, vision, sleep, log: () => {}, Date: { now: () => now },
    game: { clock: async () => ({ hours: 11, minutes: 40 }), setClock: async () => said() }, facts: { places: async () => [{ coords: [1000, 0, 10] }] },
    capture: { status: async () => ({ outDir: 'x' }), sheet: async o => { const t = []; for (let i = 0; i < 6; i++) { t.push({ yaw: yawAt(now), light: 8, clockMs: now }); tick(700); } files.set(o.save, { tiles: order.map(k => t[k]) }); return { path: o.save, columns: 3, rows: 2, frames: t.map((f, i) => ({ i, clockMs: f.clockMs, offsetMs: 700 * i })) }; } },
    shot: async o => { if (o.attach === false && !o.save) throw Error('shot({ attach: false }) keeps the picture as a file only: give save, a path.'); tick(50); files.set(o.save, all.some(e => e.paints.length > 1) ? { colour: all.find(e => e.paints.length > 1).colour } : { tiles: [{ yaw: S.cam?.rot[2] ?? 0, light: 0 }] }); return { saved: o.save }; },
    cam: { steady: async () => ({ steady: true, state: "verified" }), set: async o => { S.cam = o; }, release: async () => {}, lookAt: async () => {}, closeup: async () => {}, trace: async () => { const t0 = now; return { stop: async () => { const rows = []; for (let t = t0; t < now; t += 16) rows.push({ clockMs: t, script: true, pos: [0, 0, 40], rot: [-12, 0, S.was ? ((t - S.was) / 1000 * 40 + 540) % 360 - 180 : 0], fov: 50 }); return { rows }; } }; } },
    timeline: { start: async () => { S.line = { t0: now }; S.was = now; return { stop: async () => { S.line = null; } }; } },
    spatial: { inShot: async () => [{ screenBox: [0.3, 0.4, 0.7, 0.8] }] },
    spawn: { ped: async (m, o) => new Thing(o.at), vehicle: async (m, o) => new Thing(o.at ?? [5, 5, 10]) },
    anim: {
      scene: { create: async () => { let who; const go = v => { if (!who) return; who.says = v && !is('the game never says he plays'); who.scene = v && !is('his body stays as it was'); if (v) { who.play = (who.play ?? 0) + 1; who.at = [who.at[0], who.at[1] + 108, who.at[2]]; } if (is('his double takes the pose too')) all[1].scene = v; }; return { bind: async o => { who = o.brian; if (is('it begins before its cue')) go(true); }, origin: async () => {}, load: async () => ({ loaded: true }), start: async () => go(true), stop: async () => go(false), release: async () => {}, checkCast: async o => ({ state: o.brian === who ? 'verified' : 'mismatch' }) }; } },
      sequence: async ({ duration, cues }) => { const t0 = now, out = [], to = async t => { while (now - t0 < t * 1000) { tick(5); for (let i = 0; i < 4; i++) await null; } }; for (const c of cues) { await to(c.at); out.push({ at: c.at, lateMs: 0, result: await c.run() }); } await to(duration); return { state: 'completed', cues: out }; },
      perform: async () => { if (!is('he does not dance')) on.add(1); return { selected: { dict: 'd', clip: 'c' } }; }, stop: async () => { on = new Set(); } },
    world: { scan: async () => ({ peds: cops.map(c => ({ handle: c, seen: { name: 'police officer' } })) }), clear: async () => { cops.length = 0; S.incident = 0; }, fire: async e => { e.burns = true; return { state: 'verified', burning: true }; }, extinguish: async e => { e.burns = false; return { state: 'verified', burning: false }; } },
    law: {
      // What they recognise him by, once the call has brought them within sight of him.
      status: async () => ({ stars: S.stars, known: { face: !!S.incident && now > S.incident + 3000 && !is('the police never mind him'), outfit: false, vehicle: false } }),
      clear: async () => { S.stars = 0; S.hold = false; S.incident = 0; }, release: async () => { S.hold = false; set('SET_MAX_WANTED_LEVEL', 5); return { maxStars: S.limit }; }, ignorePlayer: async () => said(),
      dispatch: async (_, { wanted } = {}) => { if (is('nobody comes')) return { state: 'verified', officersNearby: 0 }; S.incident = now; for (let i = 0; i < 40; i++) { tick(500); await null; } cops.push('c1', 'c2'); S.hold = !wanted && !is('the call does not hold them off'); return { state: 'verified', officersNearby: 2, arrivedS: 20 }; },
    },
  };
  return g;
}
async function run(part, fault) {
  const g = world(fault), names = Object.keys(g), failed = [], expect = async (what, v) => { if (!v) { failed.push(what); throw Error('expected: ' + what); } return true; };
  let value; try { value = await new AsyncFunction(...names, 'expect', code(part))(...names.map(k => g[k]), expect); } catch (e) { if (!failed.length) failed.push('threw: ' + e.stack.split('\n').slice(0, 3).join(' ')); }
  return { pass: value === true && !failed.length, failed };
}

// The fault, and words of the expectation that has to catch it: failing for another reason would prove nothing.
const CASES = [
  ['an expression changes the face, four times', [['the face never changes', 'tongue: its four stretches'], ['the tongue stays out', 'tongue: its four stretches']]],
  ["one of the game's own anim scenes", [['the game never says he plays', 'that he does'], ['his body stays as it was', 'control: standing'], ['the second time it is another pose', 'same pose at the same moment'], ['his double takes the pose too', 'control: standing'], ['it begins before its cue', 'before the cue']]],
  ['a contact sheet holds its frames', [['the frames are backwards', 'still from its own moment'], ['the frames are shuffled inside each half', 'still from its own moment'], ['two neighbours are swapped', 'still from its own moment'], ['the halves are swapped', 'still from its own moment'], ['every frame is the first', 'still from its own moment']]],
  ['police called to a place', [['nobody comes', 'now one is'], ['the call does not hold them off', 'no star in any reading'], ['a run keeps the limit at none', 'control: on their way'], ['the police never mind him', 'the police knew the player']]],
  ['a fight costs health', [['nobody fights', 'both fight'], ['nobody is hurt', 'both fight'], ['he joins in by himself', 'free to join'], ['a bystander is hurt', 'free to join']]],
  ['three one-liners each do', [['he is put down 200 m off', 'within 15 m'], ['another colour is painted', 'the door is pink'], ['green is painted', 'the door is pink'], ['pink is not in the picture', 'the door is pink'], ['he does not dance', 'plays the clip']]],
];
for (const [part, faults] of CASES) {
  test(part + ': passes when all is right', async () => { const r = await run(part, null); assert.deepEqual(r.failed, []); assert.ok(r.pass); });
  for (const [fault, words] of faults) test(part + ': fails when ' + fault, async () => { const r = await run(part, fault); assert.equal(r.pass, false); assert.ok(r.failed[0].includes(words), 'it failed for another reason: ' + r.failed[0]); });
}

// The cause of three stars in a check that came after the police: the end of a hold made a limit of 0 into 5.
test('a hold gives the wanted limit back as it was, a limit of 0 too', async () => {
  for (const was of [0, 2, 5]) for (const how of ['release', 'clear']) {
    let limit = was; const jobs = new Map(), kept = new Map(), one = async (name, ...a) => name === 'GET_MAX_WANTED_LEVEL' ? limit : name === 'SET_MAX_WANTED_LEVEL' ? (limit = a[0]) : 0;
    const globals = { game: { every: async (ms, calls, o) => { limit = 0; jobs.set(o.name, o.onStop); }, stopJob: async k => { for (const c of jobs.get(k) ?? []) await one(...c); jobs.delete(k); } }, state: { set: async (k, v) => kept.set(k, v), get: async k => kept.get(k) ?? null, delete: async k => kept.delete(k) } };
    const m = law({ call1: one, calls: async l => l.map(() => 0), sleep: async () => {}, until: { native: async () => true }, condOf: () => ({}), holds: async list => { for (const c of list) await one(c.name, ...c.args); return { ok: true }; }, me: { vehicle: async () => null }, GtaError: Error, Entity: class {}, Ped: class {}, round: v => v, cond: {}, globals, handleOf: async () => 1, point: async p => p, op: async () => ({}) }), L = m.globals.law;
    await L.setWanted(0, { hold: true, seconds: 60 }); assert.equal(limit, 0); await L[how](); assert.equal(limit, was, how + ' after ' + was);
    // A second hold over a running one remembers the player's own limit, and not the 0 of the first.
    await L.setWanted(0, { hold: true, seconds: 60 }); await L.setWanted(0, { hold: true, seconds: 60 }); await L[how](); assert.equal(limit, was, 'held twice, ' + how + ' after ' + was);
  }
});
