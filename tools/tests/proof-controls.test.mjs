// Do the checks that read an effect in the game fail when the feature does nothing? Each runs here against a small
// stand-in for the game: once with everything working, and once for every call it is about with that call switched
// off: it answers "verified" and changes nothing. No engine and no game: only the logic of the checks is tried.
import test from 'node:test';
import assert from 'node:assert/strict';
import { checks as live } from '../../mcp/lang/modules/live_proofs.mjs';
import { checks as tables } from '../../mcp/lang/modules/proofs.mjs';

const AsyncFunction = (async () => {}).constructor;
const TAN = Math.tan(25 / 57.29578), RAD = 9.549, rgb = c => ({ red: '#E01010' })[c] ?? c;

function world(off) {
  let now = 1e6, handles = 100; const all = [], on = name => !off.has(name), said = v => ({ ok: true, state: 'verified', ...v });
  const S = { minute: 600, weather: 'SUNNY', lease: null, last: null, shapes: [], pictures: [], cam: null, shots: 0, flowNodes: ['0x80375723', '0x80F7791C', '0x81B09511', '0x81D817B1', '0x8247F2C0', '0x82BCF50F', '0x839F7715'], free: ['donor_a', 'donor_b'] };
  const undress = e => { if (e.stay && !e.gone) e.on = e.on.slice(0, 2); };
  const sleep = async ms => { now += ms; for (const e of all) undress(e); };
  class Thing {
    constructor(kind, model, at, heading = 0) { Object.assign(this, { handle: '#' + handles++, kind, model, at: [...at], h: heading, hp: 200, still: false, gone: false, run: false, whole: 1, tag: 'W' + handles + 'KLM', siren: false, has: 0, safe: false, on: ['0xa', '0xb', '0xc', '0xd', '0xe'], paint: null, stay: false }); all.push(this); }
    async pos() { return [...this.at]; }
    async heading() { return this.h; }
    async exists() { return !this.gone; }
    async delete() { this.gone = true; return said(); }
    async freeze(v = true) { if (on('freeze')) this.still = v; return said(); }
    async setHealth(v) { if (on('setHealth')) this.hp = v; return said({ health: v }); }
    async invincible(v = true) { if (on('invincible')) this.safe = v; return said(); }
    async setHeading(v) { if (on('setHeading')) this.h = v; return said(); }
    async setPos(p) { if (on('setPos')) this.at = [p[0], p[1], p[2] ?? this.at[2]]; return said(); }
    async engine(v = true) { if (on('engine')) this.run = v; return said({ running: v }); }
    async vehicle() { return this.car ?? null; }
    async distance(p) { return Math.hypot(...this.at.map((v, i) => v - p[i])); }
    async teleport(p) { this.at = [...p]; return said(); }
    async put(who) { if (on('put')) who.car = this; return said(); }
    async leave() { if (on('leave')) this.car = null; return said(); }
    async heal() { if (on('heal')) this.hp = 200; return said(); }
    async repair() { if (on('repair')) this.whole = 1; return said({ engine: 1 }); }
    async plate(t) { if (t === undefined) return said({ plate: this.tag }); if (on('plate')) this.tag = t; return said({ plate: t }); }
    async field(n) { return { value: n.endsWith('idle_speed') ? 850 / RAD : this.run || !on('field') ? 900 / RAD : 0 }; }
    async sirenForTraffic(v = true) { if (on('siren')) this.siren = v; return said({ on: v }); }
    async settings() { return { sirenForTraffic: this.siren }; }
    async items() { return { count: on('items') ? this.has : 1 }; }
    async giveItem(id, n) { if (on('giveItem')) this.has += n; return said({ count: 1 }); }
    async setMaterial({ color }) { if (on('setMaterial')) this.paint = rgb(color); if (off.has('paint is on every copy')) for (const e of all) if (e.model === this.model) e.paint = rgb(color); return said(); }
  }
  const me = new Thing('me', 'player', [0, 0, 10]);
  // Drawn as flat boxes: the outline of its corners, seen from the south by the camera that was set.
  const project = pts => { const c = S.cam.pos, q = pts.map(p => { const d = (p[1] - c[1]) * 2 * TAN; return [0.5 + (p[0] - c[0]) / (d * 16 / 9), 0.5 - (p[2] - c[2]) / d]; }); return [0, 1].map(i => Math.min(...q.map(p => p[i]))).concat([0, 1].map(i => Math.max(...q.map(p => p[i])))); };
  const corners = e => { const v = S.shapes.find(s => s.model === e.model)?.vertices ?? (e.canvas ? [[-1, 0, -0.6], [1, 0, 0.6]] : /^donor/.test(e.model) ? [[-0.2, -0.2, 0], [0.2, 0.2, 0.4]] : [[-0.5, -0.5, 0], [0.5, 0.5, 1]]); return v.map(p => p.map((n, i) => n + e.at[i])); };
  const shot = async () => { now += 40; S.shots++; return all.filter(e => !e.gone && ['object'].includes(e.kind)).map(e => ({ box: project(corners(e)), colour: e.paint ?? e.canvas ?? S.shapes.find(s => s.model === e.model)?.colour ?? 'grey' })); };
  const area = b => Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]), cross = (a, b) => [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
  const vision = { colourIn: (pic, box, colour) => ({ fraction: Math.min(1, pic.filter(r => r.colour === colour).reduce((n, r) => n + area(cross(r.box, box)), 0) / area(box)) }),
    diff: (a, b) => { const k = r => JSON.stringify(r), other = [...a.filter(r => !b.some(q => k(q) === k(r))), ...b.filter(r => !a.some(q => k(q) === k(r)))]; return { changedBox: other.length ? [0, 1, 2, 3].map(i => Math[i < 2 ? 'min' : 'max'](...other.map(r => r.box[i]))) : null }; } };
  const NATIVES = { GET_ENTITY_HEALTH: e => e.hp, _IS_ENTITY_FROZEN: e => e.still, GET_ENTITY_HEADING: e => e.h / 57.29578, GET_IS_VEHICLE_ENGINE_RUNNING: e => e.run, IS_ENTITY_DEAD: e => e.hp <= 0, GET_VEHICLE_ENGINE_HEALTH: e => e.whole, GET_VEHICLE_BODY_HEALTH: e => e.whole,
    SET_VEHICLE_ENGINE_HEALTH: (e, v) => { e.whole = v; }, SET_VEHICLE_BODY_HEALTH: (e, v) => { e.whole = v; }, IS_PED_SITTING_IN_VEHICLE: (p, c) => p.car === c, GET_ENTITY_COORDS: e => [...e.at], GET_CLOCK_HOURS: () => Math.floor(S.minute / 60), GET_CLOCK_MINUTES: () => S.minute % 60, HAS_PED_GOT_WEAPON: e => e.has > 0 };
  const native = new Proxy({}, { get: (_, name) => async (...a) => { assert.ok(NATIVES[name], 'the stand-in has no native ' + String(name)); return NATIVES[name](...a); } });
  const header = () => `runner 0x1  active nodes ${on('flow') ? S.flowNodes.length : 3}  (runners: 0x1:7; the biggest is used)`, bare = s => s.slice(2);
  const keys = () => S.pictures.map(k => ({ key: k }));
  const g = {
    me, native, vision, shot, sleep, log: () => {}, Date: { now: () => now },
    until: async (is, { timeout = 5000, every = 100, soft } = {}) => { for (const end = now + timeout; ;) { const v = await is(); if (v) return v; if (now > end) { if (soft) return null; throw Error('until: too late'); } await sleep(every); } },
    spawn: { recent: async () => all.filter(e => e !== me && !e.gone), vehicle: async (m, o = {}) => new Thing('car', m, o.at ?? [5, 5, 10]), ped: async (m, o = {}) => Object.assign(new Thing('ped', m, o.at ?? [3, 3, 10]), { still: !!o.hold }), model: async (m, o) => new Thing('object', m, o.at) },
    world: { bullet: async (from, to, { damage }) => { if (!to.safe) to.hp -= damage; } },
    game: { clock: async () => ({ hours: Math.floor(S.minute / 60), minutes: S.minute % 60 }), setClock: async (h, m) => { if (on('setClock')) S.minute = h * 60 + m; return said(); }, weather: async w => { const was = S.weather; if (w) S.weather = w; return { name: was }; } },
    story: { snapshot: async () => ({ active: S.flowNodes }), flow: async (line = '') => { if (/^node/.test(line)) { if (on('flow')) throw Error('story.flow: node 0xBAD is not active'); return { output: header(), state: 'dispatched' }; }
      const n = Number(/^active (\d+)/.exec(line)?.[1] ?? 0), list = (on('flow') ? S.flowNodes : S.flowNodes.slice(0, 3)).slice(0, n).map(s => bare(s) + ' ').join(''); return { output: header() + '\n' + list, state: n && n < S.flowNodes.length ? 'partial' : 'dispatched' }; } },
    picture: { list: async () => ({ pictures: keys() }), hang: async (c, o) => { const e = new Thing('object', 'canvas', o.at); e.canvas = on('hang') ? rgb(c) : 'grey'; if (on('hang')) S.pictures.push('key' + handles); return { entity: e, ...said() }; }, free: async k => { if (on('picture.free')) S.pictures = k ? S.pictures.filter(q => q !== k) : []; return { removed: 1 }; } },
    mesh: { load: async (s, o) => { const model = S.free.shift(); if (on('mesh.load')) S.shapes.push({ model, vertices: off.has('shapes come out at half their size') ? s.vertices.map(v => v.map(n => n / 2)) : s.vertices, colour: rgb(o.picture), listed: true }); return { model, sizeM: [2, 1, 1.5], state: 'dispatched' }; }, list: async () => ({ shapes: S.shapes.filter(s => s.listed) }), free: async m => { if (on('mesh.free')) for (const s of S.shapes) if (s.model === m) s.listed = false; return { removed: 1 }; } },
    materials: { restoreAll: async () => { if (on('restoreAll')) for (const e of all) e.paint = null; return said({ count: 0 }); } },
    capture: { status: async () => ({ outDir: 'nowhere' }) }, spatial: { inShot: async list => list.map(e => ({ screenBox: project(corners(e)) })) },
cam: { steady: async () => said(), set: async o => { S.cam = o; }, status: async () => ({ value: { leaseHeld: !!S.lease, leaseOwner: S.lease ?? '' } }), release: async () => { if (on('release')) S.lease = null; }, acquire: async ({ owner }) => { if (off.has('acquire')) return said(); if (off.has('acquire lets everybody in')) { S.lease = owner; return said(); } if (S.lease && S.lease !== owner) return { ok: false, state: 'refused' }; S.lease = owner; return said(); } },
    metaped: { components: async e => ({ value: { components: e.on.map(item => ({ item })) } }), equip: async (e, i) => { if (on('equip') && !e.on.includes(i)) e.on.push(i); return said(); }, restore: async e => { if (on('restore')) { e.stay = false; e.on = ['0xa', '0xb', '0xc', '0xd', '0xe']; } return said(); },
      policy: async (e, o) => { if ('lockHair' in o && on('refusal')) throw Error('metaped.policy: lockHair never did anything'); if (on('policy')) for (const q of off.has('policy is for everybody') ? all : [e]) q.stay = o.stayUndressed; return said({ value: o }); } },
    group: async list => { let last = null; const G = { name: 'g' + handles++, freeze: async v => { if (on('freeze')) for (const e of list) e.still = v; const r = said({ on: v }); if (on('report')) last = S.last = r; else last ??= r; return r; }, report: () => ({ group: G.name, count: list.length, last: off.has('report mixes groups') ? S.last : last }), delete: async () => said() }; return G; },
  };
  return g;
}

// A check's code, or one row of a table with what it needs before it, run in a world with some calls switched off.
async function run(code, off = [], before = '') {
  const g = world(new Set(off)), failed = [], names = Object.keys(g);
  const expect = async (what, v) => { if (!v) failed.push(what); return !!v; };
  let value; try { value = await new AsyncFunction(...names, 'check', 'expect', before + code)(...names.map(n => g[n]), expect, expect); } catch (e) { failed.push('threw: ' + e.message); }
  return { pass: value === true && !failed.length, failed };
}
const check = part => { const c = live.filter(c => c.name.includes(part)); assert.equal(c.length, 1, part); return c[0].code; };
function row(part) {
  const t = tables.filter(c => c.code.includes(`row("${part}`)); assert.equal(t.length, 1, part);
  const code = t[0].code, start = code.slice(0, code.indexOf('const same =')) + code.slice(code.indexOf('const same =')).split('\n')[0], from = code.indexOf(`await row("${part}`);
  // A row ends where the next line of its own depth begins.
  const lines = code.slice(from).split('\n'), end = lines.findIndex((l, i) => i && /^ {0,8}\S/.test(l));
  return start + '\n' + lines.slice(0, end).join('\n') + '\nreturn bad.length === 0;';
}
const PED = 'const made = [], keep = e => (made.push(e), e), p = await spawn.ped("x", { hold: true }), dressed = await metaped.components(p).then(r => r.value.components.map(c => c.item));';
const AIR = check('every plain setter') && tables.find(c => c.code.includes('row("a shape is loaded')).code.match(/const \[x, y, z\] = await me\.pos\(\), at = [\s\S]*?(?=\n\s*try \{)/)[0];

const CASES = [
  ['a plate is written', check('a plate is written'), ['plate', 'engine', 'field', 'siren']],
  ['what the player carries', check('what the player carries'), ['giveItem', 'items', 'flow', 'hang', 'picture.free']],
  ['every plain setter', check('every plain setter'), ['freeze', 'setHealth', 'setHeading', 'setPos', 'invincible', 'engine', 'put', 'leave', 'setClock', 'heal', 'repair']],
  ['report', row('report has the answer'), ['report', 'freeze', 'report mixes groups'], 'const peds = await Promise.all([1, 2, 3, 4].map(() => spawn.ped("x"))), g = await group(peds);'],
  ['a shape', row('a shape is loaded'), ['mesh.load', 'mesh.free', 'shapes come out at half their size'], AIR],
  ['a picture', row('a picture hung'), ['hang', 'picture.free'], AIR],
  ['restoreAll', row('materials.restoreAll'), ['setMaterial', 'restoreAll', 'paint is on every copy'], AIR],
  ['acquire', row('while one holds the camera'), ['acquire', 'release', 'acquire lets everybody in']],
  ['policy', row('the policy of staying undressed'), ['policy', 'policy is for everybody', 'equip', 'restore'], PED],
  ['an idle policy', row('a policy that does nothing'), ['refusal'], PED],
  ['an item', row('an item given'), ['giveItem', 'items'], PED],
];
for (const [name, code, features, before] of CASES) {
  // The declarations a row needs come after the table's helpers.
  const place = off => before ? run(code.replace('await row("', before + '\nawait row("'), off) : run(code, off);
  test(`${name}: holds when the calls work`, async () => { const r = await place([]); assert.ok(r.pass, r.failed.join('; ')); });
  for (const f of features) test(`${name}: fails without: ${f}`, async () => { const r = await place([f]); assert.ok(!r.pass, 'it passed although this did nothing'); assert.ok(!r.failed.some(t => /stand-in|is not (defined|a function)|undefined/.test(t)), r.failed.join('; ')); });
}
