// Auteur MCP - the game's natives by name: the NativeDB ViceHook ships (ScriptHook VI's, CC BY 4.0), searched here
// and turned into raw cells for the in-game side, which knows no native by name.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WordSearch } from './word_search.mjs';
import { NATIVE_WORDS } from './native_words.mjs';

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
  'inferred-medium': 3, guide: 3, 'inferred-descriptive': 3, 'guide-order-conflict': 4, unnamed: 9 };

// The tables read so far, with their names: several engines in one process (the tests) read the files once.
const tables = new Map();

export class Natives {
  checkLayout(read, sizes) { return layout(read, sizes); }
  constructor() { this.byName = new Map(); this.list = []; this.file = null; this.build = null; }

  // The file for this game build: ViceHook's data folder in the repo (upstream/vicehook), or AUTEUR_NATIVES.
  load(gameBuild) {
    if (this.list.length && this.build === gameBuild) return true;
    if (this.list.length && gameBuild && String(this.dbBuild) === String(gameBuild)) { this.build = gameBuild; return true; }  // read before the game was asked which one it is
    const dirs = [path.join(HERE, 'data'), path.join(HERE, '..', 'upstream', 'vicehook', 'data')];
    // An older local catalogue must never shadow the matching SDK catalogue.
    // Offline search and the simulator (build 1) have no game image of their own.
    const live = gameBuild && Number(gameBuild) !== 1;
    const candidates = new Set();
    if (process.env.AUTEUR_NATIVES) candidates.add(process.env.AUTEUR_NATIVES);
    if (gameBuild) for (const d of dirs) candidates.add(path.join(d, `natives-${gameBuild}.json`));
    if (!live) for (const d of dirs) {
      try { for (const f of fs.readdirSync(d)) if (/^natives-\d+\.json$/.test(f)) candidates.add(path.join(d, f)); } catch { /* no such folder */ }
    }
    for (const file of candidates) {
      try {
        const stamp = [file, path.join(HERE, 'knowledge', 'data', 'natives.json'), path.join(path.dirname(file), 'native-names.json')]
          .map(f => { const st = fs.statSync(f, { throwIfNoEntry: false }); return `${f} ${st?.mtimeMs} ${st?.size}`; }).join('\n');
        const had = tables.get(stamp);
        if (had && !(live && String(had.dbBuild) !== String(gameBuild))) {
          Object.assign(this, { byName: new Map(had.byName), list: [...had.list], named: had.named, meta: undefined, file, build: gameBuild, dbBuild: had.dbBuild });
          return true;
        }
        const db = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (live && String(db.build?.pe_timestamp) !== String(gameBuild)) continue;
        if (!db.natives || !Object.keys(db.natives).length) continue;
        this.byName.clear();
        this.list = [];
        for (const [name, n] of Object.entries(db.natives)) {
          const e = { name, id: n.id, params: n.params || [], ret: n.ret || null, cells: n.args | 0, ns: n.namespace || '', conf: n.confidence || '' };
          this.byName.set(name.toUpperCase(), e);
          this.list.push(e);
        }
        this.meta = undefined;
        this.file = file;
        this.build = gameBuild;
        this.dbBuild = db.build && db.build.pe_timestamp;
        this.#names();
        this.#hostNames();
        tables.set(stamp, { byName: new Map(this.byName), list: [...this.list], named: this.named, dbBuild: this.dbBuild });
        return true;
      } catch { /* try the next */ }
    }
    // A reconnect may have crossed game builds. Drop the previous bindings.
    this.byName.clear();
    this.list = [];
    this.meta = this.metaById = undefined;
    this.file = this.build = this.dbBuild = null;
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
    // Every other name a native goes by, added once all main names are in: a call copied out of the game's decompiled
    // scripts, or from an older list, finds the same native.
    const others = [];
    for (const [id, x] of Object.entries(extra)) {
      const n = byId.get(BigInt(id));
      if (!n) continue;
      others.push([n, [x.n, n.name, ...(x.a || [])]]);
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
    for (const [n, names] of others) for (const name of names) {
      const key = name.toUpperCase();
      if (key === n.name.toUpperCase()) continue;
      (n.also ??= []).includes(name) || n.also.push(name);
      if (!this.byName.get(key)) this.byName.set(key, n);
    }
  }

  // The names ViceHook gave natives that had none (native-names.json beside its database, since 0.33), with a line on what
  // each does. They are read from the game's code, mostly not tried. One without a name takes it. One that has a name keeps
  // it, so that what was written with it still works, and is found by this one too; `was` marks a name ViceHook found wrong.
  #hostNames() {
    let given;
    try { given = JSON.parse(fs.readFileSync(path.join(path.dirname(this.file), 'native-names.json'), 'utf8')); } catch { return; }
    if (!Array.isArray(given?.names) || String(given.build?.pe_timestamp) !== String(this.dbBuild)) return;
    const byId = new Map(this.list.map(n => [BigInt(n.id), n]));
    for (const x of given.names) {
      const n = byId.get(BigInt(x.id)), key = String(x.name).toUpperCase();
      if (!n || n.name.toUpperCase() === key) continue;
      if (this.byName.get(key) && this.byName.get(key) !== n) continue;  // another native has it
      if (x.about && !n.desc) n.desc = x.about;
      if (x.was) n.note = `ViceHook found the name ${x.was} wrong and calls it ${x.name}.${x.about ? ' ' + x.about : ''}`;
      const other = n.conf === 'unnamed' ? n.name : x.name;
      if (n.conf === 'unnamed') { n.name = x.name; n.conf = x.confidence || 'inferred-descriptive'; }
      if (!(n.also ??= []).includes(other)) n.also.push(other);
      this.byName.set(key, n);
    }
  }

  details(n) {
    if (this.meta === undefined) {
      this.meta = {};
      this.metaById = new Map();
      try {
        const data = JSON.parse(fs.readFileSync(path.join(HERE, 'knowledge', 'data', `native-meta-${this.dbBuild}.json`), 'utf8'));
        if (String(data.build) === String(this.dbBuild)) {
          this.meta = data;
          // The miner may still call a community-named native _0x... . Its id is stable across aliases.
          for (const entry of Object.values(data.natives)) if (entry.id) this.metaById.set(BigInt(entry.id), entry);
        }
      } catch { /* Optional, generated from locally installed scripts. */ }
    }
    const mined = (n.id && this.metaById?.get(BigInt(n.id))) || this.meta.natives?.[n.name] || {};
    const units = unitsOf(n.name), audited = auditedSignature(n);
    const structs = {};
    const params = (n.params || []).map((type, i) => {
      const p = mined.params?.[i] || {};
      const name = audited?.names[i] || p.name || n.pnames?.[i] || null;
      const unit = /\bradians?\b/i.test(units?.units.params?.[i] || '') ? 'rad' : (p.unit || null);
      if (p.struct && this.meta.structs?.[p.struct]) structs[p.struct] = this.meta.structs[p.struct];
      const out = { type };
      if (name) out.name = name;
      if (p.nameFrom) out.nameFrom = p.nameFrom;
      if (unit) out.unit = unit;
      if (p.unitWhy) out.unitWhy = p.unitWhy;
      if (p.pointer) out.pointer = true;
      if (p.struct) out.struct = p.struct;
      if (p.common?.length) out.common = p.common.slice(0, 3);
      if (p.literalShare != null && p.common?.length) out.literalShare = p.literalShare;
      if (p.from?.length) out.from = p.from;
      if (p.default !== undefined) out.default = p.default;
      const note = p.note || units?.units.params?.[i] || null;
      if (note) out.note = note;
      return out;
    });
    const returnUnit = mined.ret?.unit || (units?.units.returns && units.unit) || null;
    return { params, returns: n.ret, ...units, ...(audited ? { audited } : {}),
      ...(mined.calls != null ? { calls: mined.calls } : {}), ...(returnUnit ? { returnUnit } : {}),
      ...(mined.examples?.length ? { examples: mined.examples.slice(0, 2) } : {}),
      ...(Object.keys(structs).length ? { structs, ...(this.meta.structOffsets?.unit ? { structOffsets: this.meta.structOffsets.unit } : {}) } : {}) };
  }

  signature(n) {
    if (!n.params) return n.name + '(raw cells)';
    const d = this.details(n);
    const showCommon = p => p.common?.length && (p.type !== 'vector3' || p.common[0].n >= 4 || p.common[0].value === '<0, 0, 0>');
    const params = d.params.map(p => [p.type, p.name !== p.type && p.name, p.unit && p.unit !== p.type && '[' + p.unit + ']', p.struct || (p.pointer && 'pointer'),
      showCommon(p) && 'often ' + p.common.map(x => x.value).join('/')].filter(Boolean).join(' '));
    return `${n.name}(${params.join(', ')})${n.also ? ` (also ${n.also.slice(0, 3).join(', ')})` : ''}${n.ret ? ' -> ' + n.ret : ''}${d.returnUnit && d.returnUnit !== n.ret ? ' ' + d.returnUnit : ''}  [${n.ns}${n.conf ? ', ' + n.conf : ''}]${d.unit ? `  {unit: ${d.unit}; prefer ${d.preferred}}` : ''}`;
  }

  // The parameters by type and name, for an error: hint() has how the game's scripts call it as well.
  brief(n) { return `${n.name}(${this.details(n).params.map(p => [p.type, p.name !== p.type && p.name, p.unit && p.unit !== p.type && `[${p.unit}]`].filter(Boolean).join(' ')).join(', ')})`; }

  hint(n) {
    const d = this.details(n);
    return this.signature(n) + (d.examples ? ' Example: ' + d.examples[0] : '') +
      (d.structs ? ' Layouts: ' + JSON.stringify(d.structs).slice(0, 1200) : '');
  }

  byId(id) {
    // Asked for every native a script calls, among some thousands: found by number, once per list.
    let of = this.numbered;
    if (of?.list !== this.list || of.size !== this.list.length) {
      of = this.numbered = { list: this.list, size: this.list.length, by: new Map() };
      for (const n of this.list) if (n.id !== undefined) { const k = BigInt(n.id); if (!of.by.has(k)) of.by.set(k, n); }
    }
    return of.by.get(BigInt(id)) || null;
  }

  find(name) {
    const u = String(name).trim().toUpperCase();
    if (/^_?0X[0-9A-F]{1,16}$/.test(u)) return this.byId(u.replace('_', ''));  // the scripts write a nameless one as _0x...
    return this.byName.get(u) || this.byName.get('_' + u) || null;
  }

  // The natives a few words fit: [{ item: native, missing: [words it does not fit] }], best first (word_search.mjs).
  look(query, { limit = 25, partial = true } = {}) {
    this.index();
    return this.words.search(query, { limit, partial }).map(h => ({ item: h.item.n, missing: h.missing }));
  }
  // Only those that fit every word.
  search(query, limit = 25) { return this.look(query, { limit, partial: false }).map(h => h.item); }
  // Built at the first question, once per database.
  index() {
    if (this.words && this.indexed === this.list) return this.words;
    const rank = n => RANK[n.conf] ?? (n.borrowed ? (/proven|verified|official|high/.test(n.conf) ? 4 : /low|guess|stub/.test(n.conf) ? 8 : 6) : 5);
    this.words = new WordSearch(this.list.map(n => ({ n, name: n.name, other: n.also, group: n.ns, about: n.desc, rank: rank(n) })), NATIVE_WORDS, 'natives');
    this.indexed = this.list;
    return this.words;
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

const FIELD_BYTES = new Map(Object.entries({ i32: 4, u32: 4, float: 4, hash: 4, i64: 8, u64: 8, text: 8, ptr: 8, entity: 16, vector3: 12 }));
function count(x, max, where, min = 0) {
  if (!Number.isInteger(x) || x < min || x > max) throw new Error(`${where} must be an integer in ${min}..${max}`);
  return x;
}
function layout(read, sizes) {
  if (!read || typeof read !== 'object' || Array.isArray(read)) throw new Error('read expects { bufferName: { field: [offset,type] } }');
  for (const [name, fields] of Object.entries(read)) {
    if (!sizes.has(name) || !fields || typeof fields !== 'object' || Array.isArray(fields)) throw new Error('unknown buffer or invalid layout: ' + name);
    for (const [key, spec] of Object.entries(fields)) {
      if (!Array.isArray(spec) || spec.length !== 2 || !FIELD_BYTES.has(spec[1])) throw new Error(`read ${name}.${key} expects [offset,type]`);
      count(spec[0], sizes.get(name) - FIELD_BYTES.get(spec[1]), `read ${name}.${key} offset`);
    }
  }
  return read;
}

function pointer(v, where, need, ref, sizes, depth) {
  if (depth > 16) throw new Error(where + ': pointer nesting exceeds 16');
  const cell = x => encode('any', x, where, need, ref, sizes, depth + 1)[0];
  const entity = x => encode('entity', x, where, need, ref, sizes, depth + 1);
  const bad = why => { throw new Error(where + ': ' + why); };
  if ('objectId' in v) {
    if (depth || !v.objectId) bad('pass a pinned objectId directly on each call');
    return { objectId: String(v.objectId) };
  }
  if ('use' in v) {
    if (!sizes.has(v.use)) bad('unknown buffer ' + v.use);
    // as: the value a native wrote there earlier in this batch, not the address of it
    const width = v.as === undefined ? 1 : FIELD_BYTES.get(v.as);
    if (!width || width > 8 || v.as === 'text') bad(`as is the type of the value to pass (i32, u32, hash, float, i64, u64), got "${v.as}"`);
    return { use: v.use, offset: count(v.offset ?? 0, sizes.get(v.use) - width, where + ' offset'), ...(v.as === undefined ? {} : { as: v.as }) };
  }
  // A list as the game's own scripts make one: its length at 8, the size of an entry at 16, the entries from 40 on. The
  // whole stands 8 past a multiple of 16, so that places in the entries are where the game reads them.
  if ('list' in v) {
    if (!Array.isArray(v.list) || !v.list.length || v.list.length > 256) bad('list expects 1..256 entries: { struct: {...}, size } or [type, value]');
    const entries = v.list.map(e => (e?.struct ? e : Array.isArray(e) && e.length === 2 ? { struct: { 0: e }, size: ['vector3', 'entity'].includes(e[0]) ? 16 : FIELD_BYTES.get(e[0]) } : bad('an entry of a list is { struct: {...}, size } or [type, value]')));
    const stride = entries[0].size;
    if (!Number.isInteger(stride) || entries.some(e => e.size !== stride)) bad('every entry of a list needs the same size');
    return pointer({ struct: [[16, 'i32', entries.length], [24, 'i32', stride], ...entries.map((e, i) => [48 + i * stride, 'inline', e])], size: 48 + entries.length * stride, offset: 8 }, where, need, ref, sizes, depth);
  }
  let out, size;
  if ('buf' in v) {
    size = Math.max(8, count(Number(v.buf), 65536, where + ' buf', 1));
    out = { buf: size };
  } else if ('ref' in v || 'cells' in v) {
    if ('ref' in v) out = { cells: entity(v.ref) };
    else {
      if (!Array.isArray(v.cells) || !v.cells.length || v.cells.length > 32) bad('cells expects 1..32 values');
      out = { cells: v.cells.map(cell) };
    }
    size = Math.max(16, 8 * out.cells.length);
  } else if ('struct' in v) {
    if (!v.struct || typeof v.struct !== 'object') bad('struct expects offsets mapped to [type,value]');
    const fields = Array.isArray(v.struct) ? v.struct : Object.entries(v.struct).map(([k, f]) => {
      if (!/^(?:0x[0-9a-f]+|\d+)$/i.test(k.trim())) bad('struct offset must be a non-negative integer, got "' + k + '"');
      return [Number(k), ...(Array.isArray(f) ? f : [])];
    });
    let end = 0;
    out = { struct: fields.map(f => {
      if (!Array.isArray(f) || f.length !== 3) bad('expected [byte offset,type,value]');
      const [at, t, x] = f;
      let y = x, width = FIELD_BYTES.get(t);
      const finite = n => typeof n === 'number' && Number.isFinite(Math.fround(n));
      if (t === 'inline') {
        if (!x?.struct || x.name) bad('inline expects an unnamed struct');
        y = pointer(x, where, need, ref, sizes, depth + 1);
        width = y.size;
      } else if (t === 'entity') y = entity(x);
      else if (t === 'ptr') y = cell(x);
      else if (t === 'text') { if (typeof x !== 'string' || x.includes('\0')) bad('text expects a string without NUL'); }
      else if (t === 'vector3') {
        y = Array.isArray(x) ? x : [x?.x, x?.y, x?.z];
        if (y.length !== 3 || !y.every(finite)) bad('vector3 expects three floats');
      } else if (t === 'float') { if (!finite(x)) bad('float expects a finite number'); }
      else if (t === 'hash' && typeof x === 'string') {
        if (/^0x[0-9a-f]+$/i.test(x.trim())) {
          const n = BigInt(x.trim());
          if (n > 0xFFFFFFFFn) bad('hash out of range');
          y = Number(n);
        } else y = joaat(x);
      }
      else if (width) {
        if (!(typeof x === 'bigint' || Number.isSafeInteger(x) || (typeof x === 'string' && /^(?:-?\d+|0x[\da-f]+)$/i.test(x)))) bad(t + ' expects an exact integer, use BigInt or a string for 64 bits');
        const n = BigInt(x);
        if ((t.startsWith('i') ? BigInt.asIntN : BigInt.asUintN)(8 * width, n) !== n) bad(t + ' out of range');
        y = width === 8 ? String(n) : Number(n);
      } else bad('unknown field type ' + t);
      count(at, 65536 - width, where + ' byte offset');
      end = Math.max(end, at + width);
      return [at, t, y];
    }) };
    size = out.size = count(v.size ?? end, 65536, where + ' size', Math.max(1, end));
  } else return null;
  if (v.offset !== undefined) out.offset = count(v.offset, size - 1, where + ' offset');
  if ('name' in v) {
    if (typeof v.name !== 'string' || !v.name || sizes.has(v.name)) bad('empty or repeated buffer name');
    sizes.set(v.name, size);
    out.name = v.name;
  }
  return out;
}

// One value for one parameter, as the cells the in-game side takes. `need` collects what must be looked up in the game
// first ("player", "vehicle", "here"); `ref` turns "$2" into cells of an earlier call's result.
function encode(type, value, where, need, ref, sizes = new Map(), depth = 0) {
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
      const ptr = pointer(v, where, need, ref, sizes, depth);
      if (ptr) return [ptr];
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
      if ((typeof value === 'number' || (typeof value === 'string' && value.trim())) && Number.isFinite(Math.fround(Number(value)))) return [{ f: Number(value) }];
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
      if (value && typeof value === 'object' && typeof value.entity === 'string') return encode(type, value.entity, where, need, ref, sizes, depth);
      if (value && typeof value === 'object' && typeof value.handle === 'string') return encode(type, value.handle, where, need, ref, sizes, depth);
      if (typeof value === 'string' && value.trim()) return [{ ledger: value, part: 0 }, { ledger: value, part: 1 }];
      return bad(`expects an entity (me, a Ped, a Vehicle, a handle or "none"), got ${value === undefined ? 'undefined' : typeof value === 'number' ? value : JSON.stringify(value)}`);
    }
    case 'vector3': {
      if (value === 'here' || value === 'player') return need('here');
      // A point worked out when the call is made: on a circle round a place or a thing, aheadDeg further than where `of` is now.
      if (value && typeof value === 'object' && 'circle' in value) {
        const { circle: round, of, radiusM, aheadDeg = 40, up = 0, ...stray } = value;
        if (Object.keys(stray).length) bad(`a circle has no ${Object.keys(stray).join(', ')}: { circle: entity or [x, y, z], of: entity, radiusM, aheadDeg = 40, up = 0 }`);
        if (!(radiusM > 0 && radiusM <= 5000) || !(Math.abs(aheadDeg) > 0 && Math.abs(aheadDeg) <= 180) || !Number.isFinite(up)) bad('{ circle, of, radiusM, aheadDeg, up }: radiusM is 0 to 5000 metres, aheadDeg up to 180 degrees (negative: clockwise), up is metres above the middle');
        const mid = Array.isArray(round) ? { at: round.map(Number) } : { round: encode('entity', round, where, need, ref, sizes, depth) };
        if (mid.at && (mid.at.length !== 3 || !mid.at.every(Number.isFinite))) bad('circle is an entity or [x, y, z]');
        const spec = { ...mid, of: encode('entity', of, where, need, ref, sizes, depth), r: radiusM, ahead: aheadDeg, up };
        return [{ circle: spec, part: 0 }, { circle: spec, part: 1 }];
      }
      // The same, on a line through points: aheadM further than where `of` is on it now.
      if (value && typeof value === 'object' && 'route' in value) {
        const { route, of, aheadM = 100, ...stray } = value;
        if (Object.keys(stray).length) bad(`a route has no ${Object.keys(stray).join(', ')}: { route: [[x, y, z], ...], of: entity, aheadM = 100 }`);
        if (!Array.isArray(route) || route.length < 2 || route.length > 64 || !route.every(p => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite))) bad('{ route, of, aheadM }: route is 2 to 64 points [x, y, z]');
        if (route.some((p, i) => i && Math.hypot(p[0] - route[i - 1][0], p[1] - route[i - 1][1]) < 0.5)) bad('{ route }: two points in a row are the same place');
        if (!(Math.abs(aheadM) <= 5000)) bad('{ route, of, aheadM }: aheadM is up to 5000 metres');
        const spec = { points: route, of: encode('entity', of, where, need, ref, sizes, depth), ahead: aheadM };
        return [{ route: spec, part: 0 }, { route: { ...spec }, part: 1 }];
      }
      const v = Array.isArray(value) ? value : value && typeof value === 'object' ? [value.x, value.y, value.z] : null;
      if (!v || v.length !== 3 || v.some(x => typeof x !== 'number' || !Number.isFinite(x))) return bad('expects [x, y, z], "here", { circle, of, radiusM } for a point on a circle, or { route, of, aheadM } for one on a line through points');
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
    // A hash above 0x7FFFFFFF comes back with its sign spread over the whole cell: the 32 bits are the hash.
    case 'uint': return c[0] > 0xFFFFFFFFn && c[0] < 0xFFFFFFFF80000000n ? hex(c[0]) : lo(c[0]);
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

// The ways to write one value: { model: "maverick" } alone is the argument of a native that takes one, not a list of names.
const ONE_VALUE = ['model', 'joaat', 'hash', 'str', 'float', 'cell', 'buf', 'struct', 'list', 'ref', 'use', 'cells', 'objectId', 'circle', 'route'];
// A parameter that takes a model: this build knows models by the 64-bit key of their name, not by its joaat.
function takesModel(n, p) {
  const seen = (p?.common || []).map(c => String(c.value)), keys = seen.some(v => /^0x[0-9a-f]{9,16}$/i.test(v));
  if (!keys && seen.some(v => /^(?:0x[0-9a-f]{5,8}$|Hash\()/i.test(v))) return false;  // the scripts give it a 32-bit hash
  return /model(?:hash)?$/i.test(p?.name || '') || (p?.from || []).some(f => /^GET_ENTITY_MODEL$|_MODEL_FROM_/.test(f.native)) || (keys && /MODEL/.test(n.name));
}

function resolveArgs(n, rawArgs, natives, where0) {
  const ov = SIGNATURE_OVERRIDES[n.name];
  if (n.params.length === 1 && rawArgs && !Array.isArray(rawArgs) && typeof rawArgs === 'object' && ONE_VALUE.some(k => k in rawArgs) && !natives.details(n).params.some(p => p.name in rawArgs)) rawArgs = [rawArgs];
  // Named-argument object form: native.call("GET_ENTITY_MAX_HEALTH", { entity: me, includeModifiers: false })
  if (rawArgs && !Array.isArray(rawArgs) && typeof rawArgs === 'object') {
    const names = natives.details(n).params.map(p => p.name);
    if (names.some(x => !x) || new Set(names).size !== n.params.length) {
      throw new Error(`${where0}: ${natives.hint(n)} does not have audited named parameters; pass an array of ${n.params.length} argument(s)`);
    }
    const unknown = Object.keys(rawArgs).filter(key => !names.includes(key));
    if (unknown.length) throw new Error(`${where0}: ${natives.hint(n)} has no argument named ${unknown.join(', ')}`);
    const out = [];
    for (let i = 0; i < names.length; i++) {
      const k = names[i];
      if (Object.hasOwn(rawArgs, k)) out.push(rawArgs[k]);
      else if (ov && ov.defaults && i in ov.defaults) out.push(ov.defaults[i]);
      else throw new Error(`${where0}: ${natives.hint(n)} missing required named argument "${k}"`);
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

// A parameter the game's scripts always give a place in memory for, and never a number: a native that writes its answer
// there faults on 0, and some leave the game half way (OPEN_SEQUENCE_TASK: no sequence can be opened any more).
function wantsPlace(p, cells, where) {
  if (!p?.pointer || !/never a literal/.test(p.note || '') || cells.length !== 1) return;
  const c = cells[0], n = typeof c === 'number' ? c : typeof c === 'string' && /^(?:0x[0-9a-f]+|\d+)$/i.test(c) ? Number(c) : null;
  if (n !== null && n < 0x10000) throw new Error(`${where} is a place in memory the native reads or writes, and it got ${n}. Give it one: { buf: 8, name: "out" } (or { struct: {...}, name: "out" }), and { read: { out: { value: [0, "i32"] } } } as the option of the call to read what it wrote`);
}

// Turns [{name, args}] into one batch for the game, and its answer back into values. Lookups the arguments ask for
// ("player", "vehicle", "here") are put in front, once.
export function buildCalls(natives, calls) {
  const steps = [];
  const sizes = new Map();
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
    if (!n) throw new Error(`${where0}: no native named "${call.name}" in this game build`);
    const args = n.params ? resolveArgs(n, call.args || [], natives, where0) : (call.args || []);
    const ref = (k, width, where) => {
      const target = plan[k - 1];
      if (!target || target.step < 0) throw new Error(`${where}: "$${k}" must be an earlier call of this request`);
      return width === 2 ? [`$${target.step}.0`, `$${target.step}.1`] : [`$${target.step}.0`];
    };
    const cells = [], warnings = [];
    if (!Array.isArray(args)) throw new Error(where0 + ': expected an argument array');
    if (n.params) {
      if (args.length !== n.params.length) throw new Error(`${where0}: ${natives.brief(n)} takes ${n.params.length} argument(s), got ${args.length}. native.info("${n.name}") has examples`);
      const details = natives.details(n);
      try {
        n.params.forEach((type, i) => {
          const p = details.params[i];
          if (/^rad(?:ians?)?$/i.test(p.unit)) {
            const a = args[i];
            const nums = Array.isArray(a) ? a : a && typeof a === 'object'
              ? ('float' in a ? [Number(a.float)] : [a.x, a.y, a.z])
              : [typeof a === 'string' && a.trim() ? Number(a) : a];
            if (nums.some(x => typeof x === 'number' && Number.isFinite(x) && Math.abs(x) > 2 * Math.PI))
              warnings.push(`${n.name} ${p.name || 'argument ' + (i + 1)} expects radians, magnitude exceeds 2π. Convert degrees with * Math.PI / 180.`);
          }
          const plainName = (type === 'uint' || type === 'any') && typeof args[i] === 'string' && !/^(?:0x[0-9a-f]+|-?\d+|\$\d+)$/i.test(args[i].trim());
          const own = encode(type, plainName && takesModel(n, p) ? { model: args[i] } : args[i], `${where0} argument ${i + 1} (${type})`, need, ref, sizes);
          if (call.unsafe !== true) wantsPlace(p, own, `${where0} argument ${i + 1}`);
          cells.push(...own);
        });
      } catch (e) { throw new Error(`${e.message}. ${natives.brief(n)}. native.info("${n.name}") has examples`); }
      for (let i = cells.length; i < n.cells; i++) cells.push(0);  // cells the database counts beyond the named parameters
    } else {
      const kindOf = a => (Array.isArray(a) ? 'vector3' : a === '$e' || (a && typeof a === 'object' && (typeof a.handle === 'string' || typeof a.entity === 'string')) || (typeof a === 'string' && ENTITY_RE.test(a)) ? 'entity' : 'any');
      args.forEach((a, i) => cells.push(...encode(kindOf(a), a, `${where0} argument ${i + 1}`, need, ref, sizes)));
    }
    if (cells.length > 32) throw new Error(where0 + ': more than 32 cells');
    const ret = n.ret;
    steps.push({ op: 'call', id: n.id, args: cells, ret: Math.max(2, retCells(ret)), str: ret === 'any', ...(call.read ? { read: layout(call.read, sizes) } : {}), ...(call.unsafe === true ? { unsafe: true } : {}) });
    plan.push({ step: steps.length - 1, native: n, ret, warnings });
  });
  return { steps, plan, sizes };
}

// The calls of an "each" (the same natives asked of every entity found): [{ name, args }] with "$e" where the entity
// goes and "$k" for the result of call k of the same list. Gives the steps for the game and how to read each answer.
export function buildTemplate(natives, calls) {
  const plan = [];
  const sizes = new Map();
  const steps = calls.map(call => {
    const n = natives.find(call.name);
    if (!n) throw new Error(`no native named "${call.name}" in this game build's database`);
    const args = call.args || [];
    if (args.length !== n.params.length) throw new Error(`${natives.hint(n)} takes ${n.params.length} argument(s), got ${args.length}`);
    const cells = [];
    const ref = (k, width) => (width === 2 ? [`$${k - 1}.0`, `$${k - 1}.1`] : [`$${k - 1}.0`]);
    const need = what => { throw new Error(`"${what}" can't be used inside an each: pass "$e" for the entity`); };
    n.params.forEach((type, i) => cells.push(...encode(type, args[i], `${natives.hint(n)} argument ${i + 1} (${type})`, need, ref, sizes)));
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
    return { native: p.native.name, result: decode(p.ret, r.result.cells.slice(0, Math.max(1, retCells(p.ret))), r.result.str),
      bufs: r.result.bufs, buffers: r.result.buffers, warnings: p.warnings };
  });
}
