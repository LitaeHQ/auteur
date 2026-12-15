// Auteur MCP - the game's natives by name: the NativeDB ViceHook ships (ScriptHook VI's, CC BY 4.0), searched here
// and turned into raw cells for the in-game side, which knows no native by name.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MASK = (1n << 64n) - 1n;

// ---- hashes ----------------------------------------------------------------------------------
// The game's 32-bit name hash (lower-cased).
export function joaat(text) {
  let h = 0;
  for (const c of Buffer.from(String(text).toLowerCase(), 'utf8')) {
    h = (h + c) >>> 0;
    h = (h + (h << 10)) >>> 0;
    h = (h ^ (h >>> 6)) >>> 0;
  }
  h = (h + (h << 3)) >>> 0;
  h = (h ^ (h >>> 11)) >>> 0;
  h = (h + (h << 15)) >>> 0;
  return h >>> 0;
}

// A model's 64-bit key: the low 64 bits of MurmurHash3_x64_128 (seed 0) of its lower-case name.
export function modelKey(name) {
  const data = Buffer.from(String(name).toLowerCase(), 'utf8');
  const rotl = (x, r) => ((x << r) | (x >> (64n - r))) & MASK;
  const fmix = k => {
    k ^= k >> 33n; k = (k * 0xff51afd7ed558ccdn) & MASK;
    k ^= k >> 33n; k = (k * 0xc4ceb9fe1a85ec53n) & MASK;
    return k ^ (k >> 33n);
  };
  const c1 = 0x87c37b91114253d5n, c2 = 0x4cf5ad432745937fn;
  let h1 = 0n, h2 = 0n;
  const blocks = data.length >> 4;
  for (let i = 0; i < blocks; i++) {
    let k1 = data.readBigUInt64LE(i * 16), k2 = data.readBigUInt64LE(i * 16 + 8);
    k1 = (k1 * c1) & MASK; k1 = rotl(k1, 31n); k1 = (k1 * c2) & MASK; h1 ^= k1;
    h1 = rotl(h1, 27n); h1 = (h1 + h2) & MASK; h1 = (h1 * 5n + 0x52dce729n) & MASK;
    k2 = (k2 * c2) & MASK; k2 = rotl(k2, 33n); k2 = (k2 * c1) & MASK; h2 ^= k2;
    h2 = rotl(h2, 31n); h2 = (h2 + h1) & MASK; h2 = (h2 * 5n + 0x38495ab5n) & MASK;
  }
  const tail = data.subarray(blocks * 16);
  let k1 = 0n, k2 = 0n;
  for (let i = tail.length - 1; i >= 8; i--) k2 ^= BigInt(tail[i]) << BigInt((i - 8) * 8);
  if (tail.length > 8) { k2 = (k2 * c2) & MASK; k2 = rotl(k2, 33n); k2 = (k2 * c1) & MASK; h2 ^= k2; }
  for (let i = Math.min(tail.length, 8) - 1; i >= 0; i--) k1 ^= BigInt(tail[i]) << BigInt(i * 8);
  if (tail.length > 0) { k1 = (k1 * c1) & MASK; k1 = rotl(k1, 31n); k1 = (k1 * c2) & MASK; h1 ^= k1; }
  const len = BigInt(data.length);
  h1 ^= len; h2 ^= len;
  h1 = (h1 + h2) & MASK; h2 = (h2 + h1) & MASK;
  h1 = fmix(h1); h2 = fmix(h2);
  h1 = (h1 + h2) & MASK;
  return h1;
}

export const hex = v => '0x' + BigInt.asUintN(64, BigInt(v)).toString(16).toUpperCase();

function floatBits(x) {
  const b = Buffer.alloc(4);
  b.writeFloatLE(Number(x));
  return b.readUInt32LE(0);
}
function bitsFloat(u32) {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(u32 >>> 0);
  return b.readFloatLE(0);
}
const round = (x, d = 3) => Number.isFinite(x) ? Number(x.toFixed(d)) : x;

// ---- the database ----------------------------------------------------------------------------
const RANK = { 'verified-high': 0, 'verified-medium': 0, 'verified-descriptive': 0, 'verified-deny': 1, corroborated: 1, 'inferred-high': 2,
  'inferred-medium': 3, guide: 3, 'guide-order-conflict': 4, unnamed: 9 };

export class Natives {
  constructor() { this.byName = new Map(); this.list = []; this.file = null; this.build = null; }

  // The file for this game build: ViceHook's data folder in the repo (upstream/vicehook), or AUTEUR_NATIVES.
  load(gameBuild) {
    if (this.list.length && this.build === gameBuild) return true;
    const dirs = [path.join(HERE, 'data'), path.join(HERE, '..', 'upstream', 'vicehook', 'data')];
    const candidates = [];
    if (process.env.AUTEUR_NATIVES) candidates.push(process.env.AUTEUR_NATIVES);
    for (const d of dirs) {
      if (gameBuild) candidates.push(path.join(d, `natives-${gameBuild}.json`));
      try { for (const f of fs.readdirSync(d)) if (/^natives-\d+\.json$/.test(f)) candidates.push(path.join(d, f)); } catch { /* no such folder */ }
    }
    for (const file of candidates) {
      try {
        const db = JSON.parse(fs.readFileSync(file, 'utf8'));
        this.byName.clear();
        this.list = [];
        for (const [name, n] of Object.entries(db.natives)) {
          const e = { name, id: n.id, params: n.params || [], ret: n.ret || null, cells: n.args | 0, ns: n.namespace || '', conf: n.confidence || '' };
          this.byName.set(name.toUpperCase(), e);
          this.list.push(e);
        }
        this.file = file;
        this.build = gameBuild;
        this.dbBuild = db.build && db.build.pe_timestamp;
        this.#names();
        return true;
      } catch { /* try the next */ }
    }
    return false;
  }

  // Names for the natives ViceHook's database leaves unnamed, and parameter names and notes for the rest, from the
  // compact copy of ragetools/vi-natives the knowledge builder writes (mcp/knowledge/data/natives.json). ViceHook's
  // own names and types win where it has them. A borrowed signature is only kept when its cells add up to the
  // count read from the executable; otherwise the native takes plain cells.
  #names() {
    let extra;
    try { extra = JSON.parse(fs.readFileSync(path.join(HERE, 'knowledge', 'data', 'natives.json'), 'utf8')).natives; } catch { return; }
    const byId = new Map(this.list.map(n => [BigInt(n.id), n]));
    const cells = t => (t === 'entity' || t === 'vector3' ? 2 : 1);
    this.named = 0;
    for (const [id, x] of Object.entries(extra)) {
      const n = byId.get(BigInt(id));
      if (!n) continue;
      if (x.d) n.desc = x.d; else if (x.ev) n.note = x.ev;
      if (n.conf !== 'unnamed') {
        if (x.pn && x.pn.length === n.params.length) n.pnames = x.pn;
        continue;
      }
      const want = n.cells || x.ac || 0;
      const sum = (x.p || []).reduce((a, t) => a + cells(t), 0);
      const old = n.name.toUpperCase();
      n.name = x.n;
      n.ns = x.ns || n.ns;
      n.conf = 'borrowed: ' + String(x.c || 'unknown').replace(/^rage\.tools /, '');
      n.borrowed = true;
      n.params = sum === want ? x.p : Array(want).fill('any');
      if (sum === want && x.pn) n.pnames = x.pn;
      if (x.rc !== undefined) n.ret = x.rc === 0 ? null : x.r && cells(x.r) === x.rc ? x.r : x.rc === 1 ? 'any' : `cells${x.rc}`;
      if (this.byName.get(old) === n) this.byName.set(old, undefined);
      if (!this.byName.get(n.name.toUpperCase())) this.byName.set(n.name.toUpperCase(), n);
      this.named++;
    }
  }

  // A native with unit metadata says so in its signature: it is shown wherever natives are listed (native.find,
  // help, find), which is where a number in the wrong unit would otherwise be written.
  signature(n) {
    const params = n.params.map((t, i) => (n.pnames && n.pnames[i] ? `${t} ${n.pnames[i]}` : t));
    const u = NATIVE_UNITS[n.name];
    return `${n.name}(${params.join(', ')})${n.ret ? ' -> ' + n.ret : ''}  [${n.ns}${n.conf ? ', ' + n.conf : ''}]${u ? `  {unit: ${u.unit}; prefer ${u.preferred}}` : ''}`;
  }

  byId(id) {
    const want = BigInt(id);
    return this.list.find(n => BigInt(n.id) === want) || null;
  }

  find(name) {
    const u = String(name).trim().toUpperCase();
    return this.byName.get(u) || this.byName.get('_' + u) || null;
  }

  search(query, limit = 25) {
    const words = String(query).toUpperCase().split(/[\s,]+/).filter(Boolean);
    if (!words.length) return [];
    const hits = [];
    for (const n of this.list) {
      const hay = n.name.toUpperCase() + ' ' + n.ns;
      if (!words.every(w => hay.includes(w))) continue;
      const nameHits = words.filter(w => n.name.toUpperCase().includes(w)).length;
      const rank = RANK[n.conf] ?? (n.borrowed ? (/proven|verified|official|high/.test(n.conf) ? 4 : /low|guess|stub/.test(n.conf) ? 8 : 6) : 5);
      hits.push({ n, score: rank * 10 - nameHits * 3 + n.name.length / 100 });
    }
    hits.sort((a, b) => a.score - b.score);
    return hits.slice(0, limit).map(h => h.n);
  }
}

// ---- arguments and results -------------------------------------------------------------------
const cellsOf = type => (type === 'entity' || type === 'vector3') ? 2 : 1;
export function retCells(ret) {
  if (!ret) return 0;
  const m = /^cells(\d+)$/.exec(ret);
  return m ? Math.min(16, Number(m[1])) : cellsOf(ret);
}

const ENTITY_RE = /^0x([0-9a-f]+):0x([0-9a-f]+)$/i;

// One value for one parameter, as the cells the in-game side takes. `need` collects what must be looked up in the game
// first ("player", "vehicle", "here"); `ref` turns "$2" into cells of an earlier call's result.
function encode(type, value, where, need, ref) {
  const bad = why => { throw new Error(`${where}: ${why}`); };
  if (typeof value === 'string' && /^\$\d+$/.test(value)) return ref(Number(value.slice(1)), cellsOf(type), where);
  const single = v => {
    if (typeof v === 'boolean') return [v ? 1 : 0];
    if (typeof v === 'number') {
      if (!Number.isFinite(v)) bad('not a number');
      return Number.isInteger(v) ? [v] : [{ f: v }];
    }
    if (typeof v === 'bigint') return [hex(v)];
    if (v && typeof v === 'object') {
      if ('joaat' in v || 'hash' in v) return [joaat(v.joaat ?? v.hash)];
      if ('model' in v) return [hex(modelKey(v.model))];
      if ('str' in v) return [{ s: String(v.str) }];
      if ('buf' in v) return [{ buf: Number(v.buf) || 64 }];
      if ('ref' in v) {  // a pointer to an entity's two cells (natives that take an entity by reference)
        const h = v.ref && typeof v.ref === 'object' ? v.ref.handle : v.ref;
        if (h === 'player' || h === 'vehicle') return [{ cells: need(h) }];
        const m = typeof h === 'string' && ENTITY_RE.exec(h.trim());
        if (!m) bad('{"ref": ...} expects an entity');
        return [{ cells: ['0x' + m[1], '0x' + m[2]] }];
      }
      if (typeof v.handle === 'string') bad('is one cell, and an entity is two: this parameter is not an entity (use {"ref": entity} for a native that takes it by reference)');
      if ('float' in v) return [{ f: Number(v.float) }];
      if (typeof v.cell === 'string' && /^0x[0-9a-f]{1,16}$/i.test(v.cell)) return [v.cell];  // an untyped result ({ cell, int? }) handed back
    }
    return null;
  };
  switch (type) {
    case 'string':
      if (typeof value === 'string') return [{ s: value }];
      return single(value) || bad('expects text');
    case 'bool':
      if (typeof value === 'boolean' || value === 0 || value === 1) return [value ? 1 : 0];
      if (value === 'true' || value === 'false') return [value === 'true' ? 1 : 0];
      return bad('expects true or false');
    case 'float':
      if (typeof value === 'number' || (typeof value === 'string' && value.trim() !== '' && !Number.isNaN(Number(value)))) return [{ f: Number(value) }];
      return bad('expects a number');
    case 'int':
    case 'uint': {
      if (typeof value === 'number' && !Number.isInteger(value)) return bad('expects a whole number');
      if (typeof value === 'string') {
        if (/^(0x[0-9a-f]+|-?\d+)$/i.test(value.trim())) return [value.trim()];
        if (type === 'uint') return [joaat(value)];  // a name where a hash goes
        return bad(`expects a whole number, got "${value}"`);
      }
      return single(value) || bad('expects a whole number');
    }
    case 'entity': {
      if (value === '$e') return ['$e.0', '$e.1'];  // in the calls of an "each": the entity being asked
      if (value === 'player' || value === 'me') return need('player');
      if (value === 'vehicle' || value === 'veh') return need('vehicle');
      if (value === null || value === 0 || value === 'none') return [0, 0];
      const m = typeof value === 'string' && ENTITY_RE.exec(value.trim());
      if (m) return ['0x' + m[1], '0x' + m[2]];
      if (value && typeof value === 'object' && typeof value.entity === 'string') return encode(type, value.entity, where, need, ref);
      if (value && typeof value === 'object' && typeof value.handle === 'string') return encode(type, value.handle, where, need, ref);
      return bad('expects an entity: "player", "vehicle", "none", or a handle like "0x1234:0x5678" from an earlier result');
    }
    case 'vector3': {
      if (value === 'here' || value === 'player') return need('here');
      const v = Array.isArray(value) ? value : value && typeof value === 'object' ? [value.x, value.y, value.z] : null;
      if (!v || v.length !== 3 || v.some(x => typeof x !== 'number' || !Number.isFinite(x))) return bad('expects [x, y, z], or "here"');
      return [hex(BigInt(floatBits(v[0])) | (BigInt(floatBits(v[1])) << 32n)), floatBits(v[2])];
    }
    default: {  // any
      if (typeof value === 'string') {
        if (/^(0x[0-9a-f]+|-?\d+)$/i.test(value.trim())) return [value.trim()];
        return bad(`is an untyped cell: say what "${value}" is with {"str": "..."} (a text pointer), {"joaat": "..."} (a 32-bit name hash) or {"model": "..."} (a 64-bit model key)`);
      }
      return single(value) || bad('expects a number, true/false, "0x..." or {"str"|"joaat"|"model"|"float"|"buf": ...}');
    }
  }
}

function decode(ret, cells, str) {
  const c = cells.map(x => BigInt(x));
  const lo = v => Number(v & 0xFFFFFFFFn);
  switch (ret) {
    case null: return null;
    case 'bool': return (c[0] & 0xFFn) !== 0n;
    case 'float': return round(bitsFloat(lo(c[0])), 4);
    case 'int': {
      if (c[0] <= 0xFFFFFFFFn) return lo(c[0]) | 0;
      const signed = BigInt.asIntN(64, c[0]);  // a negative number the game sign-extended to the whole cell
      return signed < 0n && signed >= -0x80000000n ? Number(signed) : hex(c[0]);
    }
    case 'uint': return c[0] > 0xFFFFFFFFn ? hex(c[0]) : lo(c[0]);
    case 'entity': return (c[0] | c[1]) === 0n ? null : `${hex(c[0])}:${hex(c[1])}`;
    case 'vector3': return [round(bitsFloat(lo(c[0]))), round(bitsFloat(Number(c[0] >> 32n))), round(bitsFloat(lo(c[1])))];
    default: {
      if (/^cells/.test(ret)) return c.map(hex);
      const out = { cell: hex(c[0]) };
      if (c[0] <= 0xFFFFFFFFn) { out.int = lo(c[0]) | 0; const f = bitsFloat(lo(c[0])); if (Number.isFinite(f) && Math.abs(f) > 1e-4 && Math.abs(f) < 1e7) out.as_float = round(f, 4); }
      if (typeof str === 'string' && str.length && /^[\x20-\x7E -￿]+$/.test(str)) out.text = str;
      return out;
    }
  }
}

// Audited signature overrides for common GTA VI natives whose trailing parameters have
// verified safe defaults (verified against build 1794606036 cell counts). Unaudited natives
// strictly require exact argument counts and are never padded indiscriminately.
export const SIGNATURE_OVERRIDES = {
  GET_ENTITY_MAX_HEALTH: { names: ['entity', 'includeModifiers'], defaults: { 1: false } },
  SET_ENTITY_HEALTH: { names: ['entity', 'health', 'instigator', 'p3', 'p4'], defaults: { 2: 'none', 3: false, 4: false } },
  SET_ENTITY_COORDS: { names: ['entity', 'pos', 'xAxis', 'yAxis', 'zAxis', 'clearArea', 'p6'], defaults: { 2: false, 3: false, 4: false, 5: true, 6: -1 } },
  SET_ENTITY_COORDS_NO_OFFSET: { names: ['entity', 'pos', 'xAxis', 'yAxis', 'zAxis', 'p5'], defaults: { 2: false, 3: false, 4: false, 5: -1 } },
  GET_ENTITY_COORDS: { names: ['entity', 'alive'], defaults: { 1: false } },
  GET_ENTITY_HEIGHT_ABOVE_GROUND: { names: ['entity', 'p1'], defaults: { 1: false } },
  GET_VEHICLE_PED_IS_USING: { names: ['ped', 'p1'], defaults: { 1: false } },
  CLEAR_PED_TASKS: { names: ['ped', 'p1', 'p2'], defaults: { 1: true, 2: false } },
  CLEAR_PED_TASKS_IMMEDIATELY: { names: ['ped', 'p1', 'p2'], defaults: { 1: true, 2: true } },
  IS_PED_ACTIVE_IN_SCENARIO: { names: ['ped', 'p1'], defaults: { 1: false } },
  SET_ENTITY_COLLISION: { names: ['entity', 'toggle', 'keepPhysics', 'p3'], defaults: { 2: true, 3: false } },
  SET_ENTITY_AS_MISSION_ENTITY: { names: ['entity', 'p1', 'p2'], defaults: { 1: true, 2: true } },
  // 2 arguments (3 cells). The game's own scripts pass 0 / false as the second in 641 of their 707 calls
  // (decompiled build 1794606036), so one argument reads "is this ped in any scenario".
  IS_PED_USING_ANY_SCENARIO: { names: ['ped', 'p1'], defaults: { 1: false } },
  // One argument, a thread id (SCRIPT_THREAD_ITERATOR_GET_NEXT_THREAD_ID gives them); returns the name hash of the
  // thread's script, 0 for none. Nothing to default: listed so the named form works under either spelling.
  _GET_HASH_OF_THREAD: { names: ['threadId'], defaults: {} },
  // No arguments; returns the local player's index as an int. It is what the game's scripts pass where a native
  // wants "player" (_CHANGE_PLAYER_TO_PED(GET_PLAYER_INDEX(), ped, ...)); PLAYER_ID returns an untyped cell that an
  // int parameter refuses.
  GET_PLAYER_INDEX: { names: [], defaults: {} },
};

// Units a native takes or returns, where a number alone would mislead. Headings and rotations of this build are in
// RADIANS (counter-clockwise from north), which the language's own calls hide: ped.heading() / setHeading() /
// face() and every "heading" option speak degrees. Backed by the game's own decompiled scripts
// (GET_ENTITY_HEADING(x) + 3.1415927f; no SET_ENTITY_HEADING constant above 2π).
export const NATIVE_UNITS = {
  GET_ENTITY_HEADING: { unit: 'rad', returns: 'heading in radians, 0 = north, counter-clockwise (about 0..6.2832)', preferred: 'ped.setHeading(degrees)', read: 'ped.heading() (degrees)',
    note: 'Compare with radians, or read entity.heading() / entity.info().heading, which are degrees; set with entity.setHeading(degrees).' },
  SET_ENTITY_HEADING: { unit: 'rad', params: { 1: 'heading in radians (degrees * Math.PI / 180)' }, preferred: 'ped.setHeading(degrees)',
    note: 'Passing degrees here turns the entity to a meaningless angle (180 is not "south"). entity.setHeading(deg) and entity.face(target | deg) convert.' },
  GET_GAMEPLAY_CAM_ROT: { unit: 'rad', returns: '[pitch, roll, yaw] in radians; yaw is the view direction (0 = north, counter-clockwise)', params: { 0: 'rotation order, 2 as the game\'s scripts pass' }, preferred: 'ped.setHeading(degrees)',
    note: 'To face something the way the camera looks: yawDeg = rot[2] * 180 / Math.PI, then ped.setHeading(yawDeg). The view direction on the ground is [-sin(yaw), cos(yaw)].' },
};
// What native.info() adds for a native with unit metadata: { unit, preferred, read?, units: { returns?, params?, note } }.
export function unitsOf(name) {
  const key = String(name || '').trim().toUpperCase();
  const u = NATIVE_UNITS[key] || NATIVE_UNITS[key.replace(/^_/, '')];
  if (!u) return null;
  return { unit: u.unit, preferred: u.preferred, ...(u.read ? { read: u.read } : {}), units: { ...(u.returns ? { returns: u.returns } : {}), ...(u.params ? { params: u.params } : {}), note: u.note } };
}
// The audited parameter names and defaults of a native, for native.info(): { names, defaults, minArgs }.
export function auditedSignature(n) {
  const ov = n && SIGNATURE_OVERRIDES[n.name];
  if (!ov) return null;
  let minArgs = n.params.length;
  while (minArgs > 0 && ov.defaults && (minArgs - 1) in ov.defaults) minArgs--;
  return { names: ov.names, defaults: Object.fromEntries(Object.entries(ov.defaults || {}).map(([i, v]) => [ov.names[i] ?? i, v])), minArgs, maxArgs: n.params.length };
}

function resolveArgs(n, rawArgs, natives, where0) {
  const ov = SIGNATURE_OVERRIDES[n.name];
  // Named-argument object form: native.call("GET_ENTITY_MAX_HEALTH", { entity: me, includeModifiers: false })
  if (rawArgs && !Array.isArray(rawArgs) && typeof rawArgs === 'object') {
    const names = (ov && ov.names) || n.pnames;
    if (!names || names.length !== n.params.length) {
      throw new Error(`${where0}: ${natives.signature(n)} does not have audited named parameters; pass an array of ${n.params.length} argument(s)`);
    }
    const out = [];
    for (let i = 0; i < names.length; i++) {
      const k = names[i];
      if (k in rawArgs) out.push(rawArgs[k]);
      else if (ov && ov.defaults && i in ov.defaults) out.push(ov.defaults[i]);
      else throw new Error(`${where0}: ${n.name} missing required named argument "${k}"`);
    }
    return out;
  }
  const arr = Array.isArray(rawArgs) ? [...rawArgs] : [];
  if (ov && ov.defaults && arr.length < n.params.length) {
    let canFill = true;
    for (let i = arr.length; i < n.params.length; i++) {
      if (!(i in ov.defaults)) { canFill = false; break; }
    }
    if (canFill) {
      for (let i = arr.length; i < n.params.length; i++) arr.push(ov.defaults[i]);
    }
  }
  return arr;
}

// Turns [{name, args}] into one batch for the game, and its answer back into values. Lookups the arguments ask for
// ("player", "vehicle", "here") are put in front, once.
export function buildCalls(natives, calls) {
  const steps = [];
  const prelude = {};
  const player = () => {
    if (prelude.player === undefined) { steps.push({ op: 'call', id: natives.find('PLAYER_PED_ID').id, args: [], ret: 2 }); prelude.player = steps.length - 1; }
    return prelude.player;
  };
  const need = what => {
    const p = player();
    if (what === 'player') return [`$${p}.0`, `$${p}.1`];
    if (prelude[what] === undefined) {
      const n = natives.find(what === 'vehicle' ? 'GET_VEHICLE_PED_IS_USING' : 'GET_ENTITY_COORDS');
      steps.push({ op: 'call', id: n.id, args: [`$${p}.0`, `$${p}.1`, 0], ret: 2 });
      prelude[what] = steps.length - 1;
    }
    return [`$${prelude[what]}.0`, `$${prelude[what]}.1`];
  };
  const plan = [];  // per call: {step, native, ret}
  calls.forEach((call, index) => {
    const where0 = `call ${index + 1}`;
    if (call.wait_ms) steps.push({ op: 'wait', ms: Math.max(0, Math.min(60000, Number(call.wait_ms) || 0)) });
    if (!call.name) { if (call.wait_ms) { plan.push({ step: -1 }); return; } throw new Error(`${where0}: "name" is missing`); }
    const raw = /^0x[0-9a-f]{1,16}$/i.test(String(call.name).trim());
    const n = raw ? { name: call.name.trim(), id: call.name.trim(), params: null, ret: call.ret ?? 'cells4', ns: '', conf: 'raw id' } : natives.find(call.name);
    if (!n) throw new Error(`${where0}: no native named "${call.name}" in this game build's database (native_search finds names)`);
    const args = n.params ? resolveArgs(n, call.args || [], natives, where0) : (call.args || []);
    const ref = (k, width, where) => {
      const target = plan[k - 1];
      if (!target || target.step < 0) throw new Error(`${where}: "$${k}" must be an earlier call of this request`);
      return width === 2 ? [`$${target.step}.0`, `$${target.step}.1`] : [`$${target.step}.0`];
    };
    const cells = [];
    if (n.params) {
      if (args.length !== n.params.length) throw new Error(`${where0}: ${natives.signature(n)} takes ${n.params.length} argument(s), got ${args.length}`);
      n.params.forEach((type, i) => cells.push(...encode(type, args[i], `${where0} (${n.name}) argument ${i + 1} (${type})`, need, ref)));
      for (let i = cells.length; i < n.cells; i++) cells.push(0);  // cells the database counts beyond the named parameters
    } else {
      const kindOf = a => (Array.isArray(a) ? 'vector3' : a === '$e' || (a && typeof a === 'object' && typeof a.handle === 'string') || (typeof a === 'string' && ENTITY_RE.test(a)) ? 'entity' : 'any');
      args.forEach((a, i) => cells.push(...encode(kindOf(a), a, `${where0} argument ${i + 1}`, need, ref)));
    }
    const ret = n.ret;
    steps.push({ op: 'call', id: n.id, args: cells, ret: Math.max(2, retCells(ret)), str: ret === 'any' });
    plan.push({ step: steps.length - 1, native: n, ret });
  });
  return { steps, plan };
}

// The calls of an "each" (the same natives asked of every entity found): [{ name, args }] with "$e" where the entity
// goes and "$k" for the result of call k of the same list. Gives the steps for the game and how to read each answer.
export function buildTemplate(natives, calls) {
  const plan = [];
  const steps = calls.map(call => {
    const n = natives.find(call.name);
    if (!n) throw new Error(`no native named "${call.name}" in this game build's database`);
    const args = call.args || [];
    if (args.length !== n.params.length) throw new Error(`${natives.signature(n)} takes ${n.params.length} argument(s), got ${args.length}`);
    const cells = [];
    const ref = (k, width) => (width === 2 ? [`$${k - 1}.0`, `$${k - 1}.1`] : [`$${k - 1}.0`]);
    const need = what => { throw new Error(`"${what}" can't be used inside an each: pass "$e" for the entity`); };
    n.params.forEach((type, i) => cells.push(...encode(type, args[i], `${n.name} argument ${i + 1} (${type})`, need, ref)));
    for (let i = cells.length; i < n.cells; i++) cells.push(0);
    plan.push({ native: n, ret: n.ret });
    return { id: n.id, args: cells, ret: Math.max(2, retCells(n.ret)) };
  });
  return { steps, plan };
}
// One entity's answers to a template, decoded (null where the call failed).
export function readTemplate(plan, r) {
  return plan.map((p, i) => (r[i] ? decode(p.ret, r[i].slice(0, Math.max(1, retCells(p.ret)))) : null));
}
// A condition for "until" or a job, from [NAME, ...args]: the native's id and cells, and how to read its result.
export function buildCondition(natives, call, cmp, value, extra = {}) {
  const { steps, plan } = buildCalls(natives, [{ name: call[0], args: call.slice(1) }]);
  if (steps.length !== 1) throw new Error('a condition can\'t use "player", "vehicle" or "here": pass the entity or the position itself');
  const ret = plan[0].ret;
  const as = extra.as || (ret === 'float' ? 'float' : ret === 'bool' ? 'bool' : ret === 'uint' ? 'uint' : ret === 'entity' ? 'entity' : 'int');
  return { id: steps[0].id, args: steps[0].args, as, cmp, value: typeof value === 'boolean' ? (value ? 1 : 0) : value, ...extra };
}

export function readCalls(plan, results) {
  return plan.map(p => {
    if (p.step < 0) return { waited: true };
    const r = results[p.step];
    if (!r) return { skipped: true };
    if (!r.ok) return { native: p.native.name, error: r.error };
    return { native: p.native.name, result: decode(p.ret, r.result.cells.slice(0, Math.max(1, retCells(p.ret))), r.result.str), bufs: r.result.bufs };
  });
}
