// What the game's own scripts and every other source on this machine say about each native's parameters: names,
// units, the values the game usually passes, real call sites, and the layout of structs passed by pointer.
//
//   mineNativeMeta({ build, dir, limit, log })   read everything and build the table (a minute or less)
//   writeNativeMeta(meta, file?)                 write it to data/native-meta-<build>.json
//   loadNativeMeta({ build, file })              the table written last, or null; read once and kept
//   nativeMeta(name) / structMeta(type)          one native (by database name, community alias or id) / one struct
//
// The output shape is a contract with mcp/natives.mjs (native.info, signatures, errors): fields may be added, never
// renamed. Everything that sets a unit, a name or a pointer says where it came from, so a reader can weigh it.
//
// The miner reads each decompiled script once, in name order, splitting it at function headers so a variable's
// declared type is looked up in its own function. Per call it parses the argument list (balanced brackets, strings),
// and keeps counts, never the calls themselves, except a bounded set of example candidates per native. The result
// depends only on the files read, so two runs over the same files write the same JSON apart from "generated".
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { scriptsStatus, configure as configureScripts } from './scripts_index.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..', '..');
export const DEFAULT_BUILD = '1794606036';
export const metaFile = (build = DEFAULT_BUILD) => path.join(HERE, 'data', `native-meta-${build}.json`);
const rel = p => path.relative(ROOT, p).split(path.sep).join('/');

// ---- small helpers ---------------------------------------------------------------------------------------------
const idKey = v => { const m = /^(?:_?0x)?([0-9a-f]{1,16})$/i.exec(String(v ?? '').trim()); return m ? m[1].toUpperCase().padStart(16, '0') : null; };
// GET_ENTITY_COORDS, ENTITY.GET_ENTITY_COORDS, ENTITY::GET_ENTITY_COORDS and _GET_ENTITY_COORDS are one name.
const normName = s => String(s ?? '').trim().replace(/^.*(::|\.)/, '').replace(/^_+/, '').toUpperCase();
const inc = (map, key, n = 1) => map.set(key, (map.get(key) || 0) + n);
const top = (map, n) => [...map].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).slice(0, n);
const cellsOf = t => (t === 'entity' || t === 'vector3' ? 2 : /^cells(\d+)$/.test(t || '') ? Number(t.slice(5)) : 1);
const hexOff = h => '0x' + h.toUpperCase();
const readJson = file => { try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, '')); } catch { return null; } };
const PI = Math.PI;
const tick = () => new Promise(r => setImmediate(r));

// Scan an expression list starting just after an opening bracket: the top-level pieces split at commas, and where
// the matching close bracket is. Strings, chars and nested brackets are skipped whole. Gives up (null) past maxLen.
function scanArgs(text, open, maxLen = 6000) {
  const args = [];
  let depth = 0, start = open + 1, i = open + 1;
  const end = Math.min(text.length, open + maxLen);
  for (; i < end; i++) {
    const c = text.charCodeAt(i);
    if (c === 34 || c === 39) {  // " or '
      for (i++; i < end && text.charCodeAt(i) !== c; i++) if (text.charCodeAt(i) === 92) i++;
    } else if (c === 40 || c === 91 || c === 123) depth++;
    else if (c === 41 || c === 93 || c === 125) {
      if (depth === 0) { const last = text.slice(start, i).trim(); if (last || args.length) args.push(last); return { args, close: i }; }
      depth--;
    } else if (c === 44 && depth === 0) { args.push(text.slice(start, i).trim()); start = i + 1; }
  }
  return null;
}
// One expression from start up to a ; or an unbalanced close or a top-level comma.
function scanExpr(text, start, maxLen = 400) {
  let depth = 0, i = start;
  const end = Math.min(text.length, start + maxLen);
  for (; i < end; i++) {
    const c = text.charCodeAt(i);
    if (c === 34) { for (i++; i < end && text.charCodeAt(i) !== 34; i++) if (text.charCodeAt(i) === 92) i++; }
    else if (c === 40 || c === 91 || c === 123) depth++;
    else if (c === 41 || c === 93 || c === 125) { if (depth === 0) break; depth--; }
    else if ((c === 59 || c === 44) && depth === 0) break;
  }
  return text.slice(start, i).trim();
}
const squash = s => s.replace(/\s+/g, ' ').replace(/\(\s+/g, '(').replace(/\s+\)/g, ')');
// Peel casts, unchecked(...) and redundant outer parentheses: (int)local_8.f_8 -> local_8.f_8.
function peel(e) {
  let s = e.trim(), prev;
  do {
    prev = s;
    s = s.replace(/^\((?:int|uint|float|byte|bool|Cell|Cells2|long|ulong|short|ushort|sbyte|char|double|Bytes4)\)\s*/, '');
    let m = /^unchecked\(([\s\S]*)\)$/.exec(s);
    if (m) s = m[1].trim();
    if (s.startsWith('(') && s.endsWith(')')) { const r = scanArgs(s, 0); if (r && r.close === s.length - 1 && r.args.length === 1) s = r.args[0]; }
  } while (s !== prev);
  return s;
}

// What a literal argument is: { kind, text, num? } or null for anything computed.
const FLOAT_LIT = /^-?\d+\.\d+(?:[eE][-+]?\d+)?f?$|^-?\d+(?:[eE][-+]?\d+)?f$/;
function literal(expr) {
  let s = peel(expr);
  let floatAlt = null;
  const cm = /^(0x[0-9A-Fa-f]+|-?\d+)\s*\/\*\s*(-?[\d.]+(?:[eE][-+]?\d+)?)f?\s*\*\/$/.exec(s);
  if (cm) { s = cm[1]; floatAlt = Number(cm[2]); }
  if (s === 'true' || s === 'false') return { kind: 'bool', text: s === 'true' ? '1' : '0', num: s === 'true' ? 1 : 0 };
  if (/^-?\d+$/.test(s)) return { kind: 'int', text: String(Number(s)), num: Number(s), floatAlt };
  if (FLOAT_LIT.test(s)) { const num = Number(s.replace(/f$/, '')); return { kind: 'float', text: String(num), num, decimals: (s.split('.')[1] || '').replace(/f$/, '').length }; }
  if (/^0x[0-9A-Fa-f]{1,16}$/.test(s)) { const v = parseInt(s.slice(2), 16); return { kind: 'hex', text: '0x' + s.slice(2).toUpperCase(), num: v > 0x7FFFFFFF && v <= 0xFFFFFFFF ? v - 0x100000000 : v, floatAlt, big: v >= 0x10000 }; }
  let m = /^Hash\("([^"]*)"\)$/.exec(s);
  if (m) return { kind: 'hash', text: `Hash("${m[1]}")` };
  if (/^"(?:[^"\\]|\\.)*"$/.test(s)) return { kind: 'string', text: s };
  m = /^new Vector3\(([^()]*)\)$/.exec(s);
  if (m) {
    const parts = m[1].split(',').map(x => literal(x));
    if (parts.length === 3 && parts.every(p => p && (p.kind === 'float' || p.kind === 'int'))) return { kind: 'vec', text: `<${parts.map(p => p.text).join(', ')}>`, comps: parts.map(p => p.num), decimals: Math.max(...parts.map(p => p.decimals || 0)) };
  }
  if (s === 'default' || /^default\(\w+\)$/.test(s)) return { kind: 'default', text: 'default' };
  m = /^([A-Z][A-Z0-9]*)(?:\.|::)(_?[A-Z][A-Z0-9_]{2,})\(\)$/.exec(s);
  if (m) return { kind: 'call', text: m[2] + '()' };
  return null;
}
// A value near a multiple of π/4 written with at least two decimals: 3.1415927, 1.5708, -0.7854.
function piish(v, decimals = 3) {
  if (!Number.isFinite(v) || v === 0 || Math.abs(v) > 6.3 || decimals < 2) return false;
  const k = Math.round(v / (PI / 4));
  return k !== 0 && Math.abs(v - k * PI / 4) < 0.0011;
}
const RX_TORAD = /\*\s*0\.01745\d*f|\/\s*57\.29\d*f/;
const RX_TODEG = /\*\s*57\.29\d*f|\/\s*0\.01745\d*f/;
const RX_PIADD = /[+-]\s*\(?\s*(?:3\.1415\d*|1\.5707\d*|6\.2831\d*)f\b/;
const NATIVE_RX = /\b([A-Z][A-Z0-9]*)(?:\.|::)(_?[A-Z][A-Z0-9_]{2,})\s*\(|(?:^|[^\w.])(_0x[0-9A-F]{16})\s*\(/g;
const ASSIGN_RX = /(?:^|[^\w.>])(@?[A-Za-z_]\w*)\s*=(?!=)\s*(?:\((?:int|uint|float|Cell|Cells2|byte)\)\s*)?([A-Z][A-Z0-9]*)\.(_?[A-Z][A-Z0-9_]{2,})\s*\(/g;
const DECL_RX = /\b(type_[0-9A-F]{16}|Vector3)\s+(@?[A-Za-z_]\w*)\s*(?=[=;,)])/g;
const FIELD_RX = /(?<![\w.>])(@?[A-Za-z_]\w*)(?:\.|->)f_([0-9A-F]+)\b/g;
const INIT_RX = /\bnew (type_[0-9A-F]{16})\s*(?:\(\s*\))?\s*\{/g;
const STRUCT_DEF_RX = /^[ \t]*struct (type_[0-9A-F]{16})\b[^\n]*\r?\n[ \t]*\{\r?\n((?:[ \t]+[\w\[\]*<>]+ f_[0-9A-F]+;\r?\n)+)/gm;
// A function or method header: a line indented at most one level that ends in ")" (and maybe a comment), with "{"
// alone on the next line. Locals are scoped by these, so local_4 of one function is not confused with another's.
const HEADER_RX = /^ {0,4}[A-Za-z_][^\n;=]*\)[ \t]*(?:\/\/[^\n]*)?\r?\n[ \t]*\{/gm;
const SLOT_NAME = /^(?:p\d*|local_?\w*|v_\w+|stack_?\w*|Global_?\w*|i|j|k|item(?:_\d+)?|length|this|value|result|unk\w*)$/;
// Names the decompiler gives from a value's kind alone ("vec1", "handle"): they say nothing a type does not.
const GENERIC_VAR = /^(?:vec|vector|cells|cell|handle|ptr|obj|arr|array|str|num|flag|tmp|temp|a|b|c|x|y|z)$/i;

// ---- sources ---------------------------------------------------------------------------------------------------
// The native database (ViceHook's) and the community tables, joined by 64-bit id.
function loadSources(build) {
  const dbFile = path.join(ROOT, 'upstream', 'vicehook', 'data', `natives-${build}.json`);
  const db = readJson(dbFile);
  if (!db || !db.natives) throw new Error(`the native database is missing or unreadable: ${rel(dbFile)}`);
  const extraFile = path.join(HERE, 'data', 'natives.json');
  const extra = (readJson(extraFile) || {}).natives || {};
  const viFile = path.join(HERE, 'raw', 'vi-natives', 'natives.json');
  const viRaw = readJson(viFile) || {};
  const vi = new Map();
  for (const ns of Object.keys(viRaw)) for (const [id, e] of Object.entries(viRaw[ns] || {})) { const k = idKey(id); if (k) vi.set(k, e); }

  const natives = new Map();   // idKey -> record
  const byName = new Map();    // normalized name -> idKey
  const conflicts = [];
  const claim = (name, k, strong) => {
    const n = normName(name);
    if (!n || /^0X[0-9A-F]{16}$/.test(n)) return;
    const had = byName.get(n);
    if (had && had !== k) { if (!strong) return; conflicts.push(`${n}: ${had} and ${k}`); }
    if (!had || strong) byName.set(n, k);
  };
  for (const [name, n] of Object.entries(db.natives)) {
    const k = idKey(n.id);
    const x = extra[n.id] || extra['0x' + k] || null;
    const v = vi.get(k) || null;
    const unnamed = /^_0x/i.test(name);
    // The parameter list a caller sees: the database's, or for a native it only knows by id the community list's
    // when its cells add up to the count read from the executable (mcp/natives.mjs does the same), else plain cells.
    let types = n.params || [], typesFrom = 'database';
    if (unnamed) {
      const sum = ((x && x.p) || []).reduce((a, t) => a + cellsOf(t), 0);
      if (x && x.p && sum === (n.args | 0)) { types = x.p; typesFrom = 'natives.json'; } else { types = Array(n.args | 0).fill('any'); typesFrom = 'cells'; }
    }
    const rec = { key: name, k, id: '0x' + k, ns: n.namespace || '', types, typesFrom, cells: n.args | 0, ret: n.ret || null,
      alias: unnamed && x && x.n && !/^_?0x/i.test(x.n) ? x.n : null, x, v, conf: n.confidence || '' };
    natives.set(k, rec);
    if (!unnamed) claim(name, k, true);
  }
  for (const rec of natives.values()) {
    if (rec.x && rec.x.n) claim(rec.x.n, rec.k, false);
    if (rec.v) { claim(rec.v.name, rec.k, false); for (const a of rec.v.aliases || []) claim(a, rec.k, false); }
  }
  return { db, dbFile, extraFile, viFile, natives, byName, conflicts };
}
function resolver(src) {
  return token => {
    if (/^_0x[0-9A-F]{16}$/i.test(token)) return src.natives.get(idKey(token)) || null;
    const k = src.byName.get(normName(token));
    return k ? src.natives.get(k) : null;
  };
}

// The hand-written tables in mcp/natives.mjs, read only. Imported late so a half-saved natives.mjs costs only them.
async function handTables() {
  try { const m = await import('../natives.mjs'); return { overrides: m.SIGNATURE_OVERRIDES || {}, units: m.NATIVE_UNITS || {} }; }
  catch (e) { return { overrides: {}, units: {}, error: String(e && e.message || e) }; }
}

// ---- per-native statistics ---------------------------------------------------------------------------------------
function newParam() {
  return { n: 0, lits: new Map(), nlit: 0, nonlit: 0, nums: [], piHits: 0, piWhere: null, toRad: 0, toDeg: 0, from: new Map(), fromWhere: new Map(),
    vars: new Map(), ptr: 0, ptrTypes: new Map(), ptrVec: 0, ptrCell: 0, hashy: 0, b01: 0, otherInt: 0, vecLits: 0, vecPi: 0, vecBig: 0, vecHuge: 0, vecNums: [], kero: new Map() };
}
function statFor(stats, rec) {
  let st = stats.get(rec.k);
  if (!st) stats.set(rec.k, (st = { rec, calls: 0, parsed: 0, arity: new Map(), params: rec.types.map(newParam), retPi: 0, retToDeg: 0, retToRad: 0, retWhere: null, cands: [], perFile: new Map(), kero: 0, keroEx: null }));
  return st;
}

// Classify a value stored into a struct field (or read from a native), for the field's type vote.
function valueKind(expr, ctx) {
  const s = peel(expr);
  const l = literal(s);
  if (l) {
    if (l.kind === 'hash') return 'hash';
    if (l.kind === 'hex') return l.floatAlt !== null && l.floatAlt !== undefined ? 'float' : l.big ? 'hash' : 'int';
    if (l.kind === 'float') return 'float';
    if (l.kind === 'bool') return 'bool';
    if (l.kind === 'int') return l.num === 0 || l.num === 1 ? 'b01' : Math.abs(l.num) >= 0x10000 ? 'hash' : 'int';
    if (l.kind === 'string') return 'text';
    if (l.kind === 'vec') return 'vec3';
    if (l.kind === 'call') { const r = ctx.resolve(l.text.slice(0, -2)); return r ? retKind(r.ret) : null; }
    return null;
  }
  if (/^new Vector3\(/.test(s)) return 'vec3';
  if (/^GAMEPLAY\.GET_HASH_KEY\(|^MISC\.GET_HASH_KEY\(|GET_HASH_KEY\(/.test(s)) return 'hash';
  const m = /^([A-Z][A-Z0-9]*)\.(_?[A-Z][A-Z0-9_]{2,})\s*\(/.exec(s);
  if (m) { const r = ctx.resolve(m[2]); return r ? retKind(r.ret) : null; }
  const v = /^@?[A-Za-z_]\w*$/.test(s) && ctx.types.get(s);
  if (v === 'Vector3') return 'vec3';
  return null;
}
const retKind = t => ({ entity: 'entity', bool: 'bool', float: 'float', int: 'int', uint: 'int', vector3: 'vec3' })[t] || null;
const paramKind = t => ({ entity: 'entity', bool: 'bool', float: 'float', int: 'int', uint: 'int', vector3: 'vec3' })[t] || null;

function newStruct() { return { fields: new Map(), passedTo: new Map(), def: null, vars: 0 }; }
function fieldOf(structs, type, off) {
  let s = structs.get(type);
  if (!s) structs.set(type, (s = newStruct()));
  let f = s.fields.get(off);
  if (!f) s.fields.set(off, (f = { uses: 0, votes: new Map(), values: new Map(), natives: new Map() }));
  return f;
}

// ---- the scripts pass ------------------------------------------------------------------------------------------
async function mineScripts(dir, files, src, resolve, log) {
  const stats = new Map(), structs = new Map();
  const vecOffsets = new Map();   // Vector3 variables' field offsets, for the bytes-or-cells question
  const defs = new Map();
  let fileNo = 0, totalCalls = 0, bytes = 0;
  const started = Date.now();
  for (const file of files) {
    let text;
    try { text = fs.readFileSync(path.join(dir, file), 'utf8'); } catch { continue; }
    bytes += text.length;
    // Struct definitions the decompiler wrote out (a type is defined once per program that declares it).
    STRUCT_DEF_RX.lastIndex = 0;
    for (let m; (m = STRUCT_DEF_RX.exec(text));) {
      if (defs.has(m[1])) continue;
      const fields = [];
      for (const line of m[2].split(/\r?\n/)) { const f = /^\s+([\w\[\]*<>]+) f_([0-9A-F]+);/.exec(line); if (f) fields.push({ off: parseInt(f[2], 16), type: f[1] }); }
      defs.set(m[1], { fields, file });
    }
    // Function boundaries.
    const starts = [0];
    HEADER_RX.lastIndex = 0;
    for (let m; (m = HEADER_RX.exec(text));) starts.push(m.index);
    starts.push(text.length);
    let lineNo = 1, linePos = 0;
    const lineOf = pos => { for (let i = text.indexOf('\n', linePos); i >= 0 && i < pos; i = text.indexOf('\n', i + 1)) { lineNo++; linePos = i + 1; } return lineNo; };
    for (let c = 0; c + 1 < starts.length; c++) {
      const from = starts[c], to = starts[c + 1];
      if (to <= from) continue;
      const chunk = text.slice(from, to);
      const types = new Map();   // variable -> declared type in this function
      DECL_RX.lastIndex = 0;
      for (let m; (m = DECL_RX.exec(chunk));) types.set(m[2], m[1]);
      const flows = new Map();   // variable -> native whose result was assigned to it
      ASSIGN_RX.lastIndex = 0;
      for (let m; (m = ASSIGN_RX.exec(chunk));) { const r = resolve(m[3]); if (r) flows.set(m[1], r.k); }
      const ctx = { resolve, types };
      // Struct fields: every use, and the value stored where it is an assignment.
      FIELD_RX.lastIndex = 0;
      for (let m; (m = FIELD_RX.exec(chunk));) {
        const t = types.get(m[1]);
        if (!t) continue;
        const off = parseInt(m[2], 16);
        if (t === 'Vector3') { inc(vecOffsets, off); continue; }
        const f = fieldOf(structs, t, off);
        f.uses++;
        const after = /^\s*=(?!=)\s*/.exec(chunk.slice(FIELD_RX.lastIndex, FIELD_RX.lastIndex + 8));
        if (after) {
          const val = scanExpr(chunk, FIELD_RX.lastIndex + after[0].length);
          const k = valueKind(val, ctx);
          if (k) inc(f.votes, k);
          const l = literal(val);
          if (l && l.kind !== 'call') inc(f.values, l.text);
        }
      }
      INIT_RX.lastIndex = 0;
      for (let m; (m = INIT_RX.exec(chunk));) {
        const r = scanArgs(chunk, INIT_RX.lastIndex - 1);
        if (!r) continue;
        for (const part of r.args) {
          const a = /^f_([0-9A-F]+)\s*=\s*([\s\S]+)$/.exec(part);
          if (!a) continue;
          const f = fieldOf(structs, m[1], parseInt(a[1], 16));
          f.uses++;
          const k = valueKind(a[2], ctx);
          if (k) inc(f.votes, k);
          const l = literal(a[2]);
          if (l && l.kind !== 'call') inc(f.values, l.text);
        }
      }
      // Native calls.
      NATIVE_RX.lastIndex = 0;
      for (let m; (m = NATIVE_RX.exec(chunk));) {
        const token = m[3] || m[2];
        const rec = resolve(token);
        const open = m.index + m[0].length - 1;
        if (!rec) continue;
        const st = statFor(stats, rec);
        st.calls++; totalCalls++;
        if (!st.seenAs) st.seenAs = new Map();
        inc(st.seenAs, m[3] ? token : `${m[1]}.${token}`);
        const r = scanArgs(chunk, open);
        if (!r) continue;
        let args = r.args;
        inc(st.arity, args.length);
        // An entity or vector the decompiler wrote as its two cells (DECOR_SET_INT(p1, p2, ...)): regroup by cells.
        if (args.length !== rec.types.length && args.length === rec.cells && rec.cells > rec.types.length) {
          const grouped = [];
          let at = 0;
          for (const t of rec.types) { const w = cellsOf(t); grouped.push(w === 1 ? args[at] : `(${args.slice(at, at + w).join(', ')})`); at += w; }
          args = grouped;
          st.regrouped = (st.regrouped || 0) + 1;
        }
        const callStart = m[3] ? m.index + m[0].indexOf('_0x') : m.index;
        const line = lineOf(from + callStart);
        // What surrounds the call: a result offset by π is an angle in radians; one scaled to degrees, too.
        const after = chunk.slice(r.close + 1, r.close + 24);
        const before = chunk.slice(Math.max(0, callStart - 24), callStart);
        if (/^\s*[-+]\s*(?:3\.1415\d*|1\.5707\d*|6\.2831\d*)f/.test(after) || /(?:3\.1415\d*|1\.5707\d*|6\.2831\d*)f\s*[-+]\s*$/.test(before)) { st.retPi++; st.retWhere ??= `${file}:${line}`; }
        if (/^\s*\*\s*57\.29\d*f/.test(after)) { st.retToDeg++; st.retWhere ??= `${file}:${line}`; }
        if (/^\s*\*\s*0\.01745\d*f/.test(after)) st.retToRad++;
        if (args.length !== rec.types.length) continue;
        st.parsed++;
        const vals = [];
        for (let i = 0; i < args.length; i++) {
          const p = st.params[i], a = args[i], t = rec.types[i];
          p.n++;
          const s = peel(a);
          const l = literal(a);
          vals.push(l ? l.text : null);
          // Pointers: &x and ref x, or a struct variable handed to a one-cell parameter (the decompiler writes the
          // struct where the code pushes its address).
          const pm = /^(?:&|ref\s+|out\s+)\(?\s*(@?[A-Za-z_]\w*)/.exec(s);
          const plainVar = /^@?[A-Za-z_]\w*$/.test(s) ? s : null;
          const declared = pm ? types.get(pm[1]) : plainVar ? types.get(plainVar) : null;
          if (pm || (declared && declared !== 'Vector3' && cellsOf(t) === 1)) {
            p.ptr++;
            if (declared === 'Vector3') p.ptrVec++;
            else if (declared) { inc(p.ptrTypes, declared); const sx = structs.get(declared) || (structs.set(declared, newStruct()), structs.get(declared)); inc(sx.passedTo, rec.k); }
            else p.ptrCell++;
          }
          // A field passed straight in: the parameter's type is a vote for the field's.
          const fm = /^(@?[A-Za-z_]\w*)(?:\.|->)f_([0-9A-F]+)$/.exec(s);
          if (fm && types.get(fm[1]) && types.get(fm[1]) !== 'Vector3' && paramKind(t)) { const f = fieldOf(structs, types.get(fm[1]), parseInt(fm[2], 16)); inc(f.votes, paramKind(t)); inc(f.natives, rec.k); }
          if (l) {
            p.nlit++;
            inc(p.lits, l.text);
            if (l.kind === 'hash' || (l.kind === 'hex' && l.big && l.floatAlt == null) || (l.kind === 'int' && Math.abs(l.num) >= 0x10000)) p.hashy++;
            if ((l.kind === 'int' || l.kind === 'bool') && (l.num === 0 || l.num === 1)) p.b01++;
            else if (l.kind === 'int' || (l.kind === 'hex' && l.floatAlt == null)) p.otherInt++;
            const num = l.kind === 'float' ? l.num : l.kind === 'int' ? l.num : l.floatAlt != null ? l.floatAlt : null;
            if (num !== null && p.nums.length < 4000) p.nums.push(num);
            if (l.kind === 'float' && piish(l.num, l.decimals)) { p.piHits++; p.piWhere ??= `${file}:${line}`; }
            if (l.kind === 'vec') {
              p.vecLits++;
              if (p.vecNums.length < 6000) p.vecNums.push(...l.comps);
              if (l.comps.some(v => piish(v, l.decimals))) { p.vecPi++; p.piWhere ??= `${file}:${line}`; }
              if (l.comps.some(v => Math.abs(v) > 2 * PI + 0.05 && Math.abs(v) <= 360 && Number.isInteger(v))) p.vecBig++;
              if (l.comps.some(v => Math.abs(v) > 2 * PI + 0.05)) p.vecHuge++;
            }
          } else {
            p.nonlit++;
            if (RX_TORAD.test(s)) p.toRad++;
            if (RX_TODEG.test(s)) p.toDeg++;
            if (RX_PIADD.test(s)) { p.piHits++; p.piWhere ??= `${file}:${line}`; }
            if (/GET_HASH_KEY\s*\(/.test(s)) p.hashy++;
            // Where the value came from: a native called right here, or a variable assigned from one.
            const nm = /^([A-Z][A-Z0-9]*)\.(_?[A-Z][A-Z0-9_]{2,})\s*\(/.exec(s) || /^(_0x[0-9A-F]{16})\s*\(/.exec(s);
            const srcRec = nm ? resolve(nm[2] || nm[1]) : null;
            const fk = srcRec ? srcRec.k : plainVar && flows.get(plainVar);
            if (fk) { inc(p.from, fk); if (!p.fromWhere.has(fk)) p.fromWhere.set(fk, `${file}:${line}`); }
            // The decompiler's own name for the variable, without a trailing number (entity2 and entity_2 are entity).
            const vn = plainVar && plainVar.replace(/^@/, '').replace(/_?\d+$/, '');
            if (vn && vn.length >= 2 && !SLOT_NAME.test(vn) && !GENERIC_VAR.test(vn)) inc(p.vars, vn);
          }
        }
        // Example candidates: at most two per script and 300 per native, in file order, so the choice is stable.
        const pf = st.perFile.get(file) || 0;
        if (pf < 2 && st.cands.length < 300) {
          st.perFile.set(file, pf + 1);
          const raw = chunk.slice(callStart, r.close + 1);
          st.cands.push({ text: squash(raw), multi: raw.includes('\n'), file, line, vals });
        }
      }
    }
    fileNo++;
    if (fileNo % 50 === 0) { log && log(`  ${fileNo}/${files.length} scripts, ${totalCalls} native calls, ${Math.round((Date.now() - started) / 1000)} s`); await tick(); }
  }
  for (const st of stats.values()) st.perFile = null;
  return { stats, structs, vecOffsets, defs, files: fileNo, calls: totalCalls, bytes };
}

// ---- Kerosene and the example file: C++ calls with meaningful argument names -------------------------------------
function cppCalls(text, resolve, onCall) {
  const rx = /\b([A-Z][A-Z0-9_]*)::([A-Z_][A-Z0-9_]{2,})\s*\(/g;
  for (let m; (m = rx.exec(text));) {
    const rec = resolve(m[2]);
    if (!rec) continue;
    const r = scanArgs(text, m.index + m[0].length - 1);
    if (!r) continue;
    onCall(rec, r.args, squash(text.slice(m.index, r.close + 1)));
  }
}
const CPP_JUNK = new Set(['nullptr', 'true', 'false', 'TRUE', 'FALSE', 'auto', 'this', 'me', 'id', 'ok', 'out', 'tmp', 'res', 'ret', 'val', 'arg', 'args']);
function cppName(a) {
  const s = a.trim().replace(/^\((?:int|float|BOOL|Hash|Ped|Vehicle|Entity|uint32_t|Any)\)\s*/, '');
  const m = /^(?:[A-Za-z_]\w*(?:\.|->))?(?:g_|s_|m_)?([a-z][A-Za-z0-9]*)$/.exec(s);
  if (!m || m[1].length < 3 || CPP_JUNK.has(m[1])) return null;
  return m[1];
}
function mineCpp(stats, resolve) {
  const out = { files: 0, calls: 0, examples: 0 };
  const dir = path.join(ROOT, 'build', 'kerosene', 'src');
  let names = [];
  try { names = fs.readdirSync(dir).filter(f => /\.(cpp|h|inc)$/.test(f)).sort(); } catch { /* not on this machine */ }
  for (const f of names) {
    let text;
    try { text = fs.readFileSync(path.join(dir, f), 'utf8'); } catch { continue; }
    out.files++;
    cppCalls(text, resolve, (rec, args, txt) => {
      const st = statFor(stats, rec);
      st.kero++; out.calls++;
      st.keroEx ??= `${txt.slice(0, 200)}  // kerosene/src/${f}`;
      if (args.length !== rec.types.length) return;
      args.forEach((a, i) => { const n = cppName(a); if (n) inc(st.params[i].kero, n); });
    });
  }
  const trusted = readJson(path.join(ROOT, 'mcp', 'lang', 'trusted-natives.json'));
  const seen = new Set();
  for (const [name, e] of Object.entries((trusted && trusted.natives) || {})) {
    if (!e || typeof e.example !== 'string') continue;
    out.examples++;
    cppCalls(e.example, resolve, (rec, args, txt) => {
      if (normName(rec.key) !== normName(name) && normName(rec.alias || '') !== normName(name)) return;
      const st = statFor(stats, rec);
      if (seen.has(rec.k)) return;
      seen.add(rec.k);
      st.trusted = txt;
      if (args.length !== rec.types.length) return;
      args.forEach((a, i) => { const n = cppName(a); if (n) inc(st.params[i].kero, n, 0); });
    });
  }
  return out;
}

// ---- deciding --------------------------------------------------------------------------------------------------
const GENERIC = /^(?:p\d+|a\d+|arg\d*|param\d*|unk\w*|any|_|x\d+|value\d*)$/i;
function pickName(cands) {
  // cands: [{ name, from, weight }]; same names (case and "_" aside) pool their weight.
  const pool = new Map();
  for (const c of cands) {
    if (!c.name || GENERIC.test(c.name)) continue;
    const k = c.name.toLowerCase().replace(/_/g, '');
    const e = pool.get(k) || { name: c.name, weight: 0, from: [] };
    e.weight += c.weight;
    e.from.push(c.from);
    if (c.weight > (e.best || 0)) { e.best = c.weight; e.name = c.name; }
    pool.set(k, e);
  }
  const ranked = [...pool.values()].sort((a, b) => b.weight - a.weight || (a.name < b.name ? -1 : 1));
  if (!ranked.length) return { name: null, nameFrom: null, conflict: null };
  const [best, ...rest] = ranked;
  const strong = rest.filter(r => r.weight >= 10).slice(0, 2);
  return { name: best.name, nameFrom: best.from.join('; '), conflict: strong.length ? 'also named ' + strong.map(r => `${r.name} (${r.from.join('; ')})`).join(', ') : null };
}

const ANGLE_NAME = /heading|rot|angle|yaw|pitch|roll|fov|bearing|direction/i;
const TIME_NAME = /time|duration|delay|timeout|interval|^ms$|ms$|msec|millis/;
const DIST_NAME = /radius|distance|dist\b|range|height|width|length|depth|offset/i;
const SPEED_NAME = /speed|velocity/i;
const COLOR_NAME = /alpha|opacity|^r$|^g$|^b$|red|green|blue|colou?r/i;

function decideUnit(p, type, name, nativeName, nFloatParams, retUnits, recs) {
  const nameHint = name || '';
  // The native's own name is a hint only for an angle (HEADING, ROT) and only when it has one float parameter.
  const nativeHint = nFloatParams === 1 && type === 'float' ? nativeName : '';
  const ratio = /SCALE|RATIO|MULTIPLIER|FACTOR/.test(nativeName);
  const hinted = rx => ratio && rx !== ANGLE_NAME ? null : rx.test(nameHint) ? `its name "${nameHint}"` : rx === ANGLE_NAME && nativeHint && /HEADING|_ROT/.test(nativeHint) ? `the native's name (its only float)` : null;
  const nums = p.nums.filter(Number.isFinite);
  const maxAbs = nums.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  // Flow from a native whose result has a known unit.
  const flowed = new Map();
  for (const [k, n] of p.from) { const u = retUnits.get(k); if (u) { const e = flowed.get(u.unit) || { n: 0, via: [] }; e.n += n; e.via.push(`${recs.get(k).alias || recs.get(k).key} (${p.fromWhere.get(k)})`); flowed.set(u.unit, e); } }
  const flowRad = flowed.get('rad'), flowDeg = flowed.get('deg');

  if (type === 'bool') return { unit: 'bool', unitWhy: `typed bool in the native database${p.nlit ? `; ${p.b01} of ${p.nlit} literal arguments are 0 or 1` : ''}` };
  if (type === 'entity') return { unit: null, unitWhy: null };
  if (type === 'float' || type === 'any' || type === 'vector3') {
    const vec = type === 'vector3';
    const piN = p.piHits + (vec ? p.vecPi : 0);
    const pool0 = vec ? p.vecLits : nums.length;
    // A literal near a multiple of π/4 is evidence only when it is not a rare accident among many other values.
    const piCounts = piN >= 2 && piN >= 0.03 * pool0;
    const radEv = [];
    if (piCounts) radEv.push(`${piN} call(s) pass a multiple of π/4 or add π (e.g. ${p.piWhere})`);
    if (p.toRad) radEv.push(`${p.toRad} call(s) convert degrees to radians (* 0.0174533) before passing`);
    if (flowRad) radEv.push(`${flowRad.n} call(s) pass the result of ${flowRad.via.slice(0, 2).join(', ')}, which is radians`);
    const big = vec ? p.vecBig : nums.filter(v => Math.abs(v) > 2 * PI + 0.05 && Math.abs(v) <= 360 && Number.isInteger(v) && v % 5 === 0).length;
    const tooBig = vec ? 0 : nums.filter(v => Math.abs(v) > 2 * PI + 0.05).length;
    const angleName = hinted(ANGLE_NAME);
    // A few literals above 2π among many below it are outliers (a script left in degrees), stated, not decisive.
    const pool = vec ? p.vecLits : nums.length;
    const above = vec ? p.vecHuge : tooBig;
    if (radEv.length && (above === 0 || (pool >= 10 && above / pool <= 0.1 && (piN >= 3 || p.toRad || flowRad)))) {
      const fr = (vec ? p.vecNums : nums).filter(v => v !== 0 && !Number.isInteger(v) && Math.abs(v) <= 2 * PI + 0.05).length;
      return { unit: 'rad', unitWhy: radEv.join('; ') + (above ? `; ${above} of ${pool} literal${vec ? ' vectors have a component' : 's are'} above 2π, outliers` : `; no literal above 2π among ${pool}${vec ? ' literal vectors' : ''}`) + (fr ? `; ${fr} fractional literal value(s) within ±2π` : '') };
    }
    if (p.toDeg || flowDeg) return { unit: 'deg', unitWhy: [p.toDeg ? `${p.toDeg} call(s) convert radians to degrees (* 57.2958) before passing` : null, flowDeg ? `passes the result of ${flowDeg.via[0]}, which is degrees` : null].filter(Boolean).join('; ') };
    if (angleName && big >= 2 && (vec || maxAbs <= 360.5)) return { unit: 'deg', unitWhy: `${big} literal(s) are whole multiples of 5 between 2π and 360 (an angle in degrees, going by ${angleName})` };
    if (vec) {
      const fl = flowed.get('m');
      if (fl) return { unit: 'm', unitWhy: `${fl.n} call(s) pass the result of ${fl.via[0]}, a position in metres` };
      return { unit: null, unitWhy: null };
    }
    if (radEv.length && tooBig) return { unit: null, unitWhy: null, note: `mixed evidence: ${radEv.join('; ')}, but ${tooBig} literal(s) exceed 2π` };
    // Ranges and other physical quantities.
    const between = nums.filter(v => v > 0 && v < 1).length;
    const distinct = new Set(nums).size;
    const speedName = hinted(SPEED_NAME), distName = hinted(DIST_NAME), timeName = hinted(TIME_NAME);
    const flowM = flowed.get('m'), flowMs = flowed.get('m/s');
    if (flowMs || (speedName && nums.length >= 3 && nums.every(v => v >= 0))) return { unit: 'm/s', unitWhy: flowMs ? `passes the result of ${flowMs.via[0]}, a speed in m/s` : `going by ${speedName} only; ${nums.length} non-negative literals up to ${maxAbs}` };
    if (flowM) return { unit: 'm', unitWhy: `${flowM.n} call(s) pass the result of ${flowM.via[0]}, a distance in metres` };
    if (type === 'float' && nums.length >= 5 && nums.every(v => v >= 0 && v <= 1) && between >= 1 && distinct >= 3) return { unit: '0..1', unitWhy: `all ${nums.length} literal arguments lie in 0..1 (${distinct} distinct values)` };
    if (distName && nums.length >= 3 && nums.every(v => v >= 0)) return { unit: 'm', unitWhy: `going by ${distName} only; ${nums.length} non-negative literals up to ${maxAbs}` };
    if (timeName && type === 'float' && nums.length >= 3 && maxAbs > 0 && nums.every(v => v >= 0)) {
      const ms = maxAbs >= 1000 || /ms$/i.test(nameHint);
      return { unit: ms ? 'ms' : 's', unitWhy: `going by ${timeName} only; ${nums.length} literals up to ${maxAbs}` };
    }
    if (type === 'any' && p.nlit >= 3 && p.hashy / p.nlit >= 0.8) return { unit: 'hash', unitWhy: `${p.hashy} of ${p.nlit} literal arguments are hashes (Hash("...") or a 32-bit hash value)` };
    if (type === 'any' && p.nlit >= 5 && p.b01 === p.nlit) return { unit: 'bool', unitWhy: `all ${p.nlit} literal arguments are 0 or 1` };
    if (angleName && radEv.length) return { unit: 'rad', unitWhy: radEv.join('; ') };
    return { unit: null, unitWhy: null };
  }
  if (type === 'int' || type === 'uint') {
    if (p.nlit >= 3 && p.hashy / p.nlit >= 0.8) return { unit: 'hash', unitWhy: `${p.hashy} of ${p.nlit} literal arguments are hashes (Hash("...") or a 32-bit hash value)` };
    if (p.nlit >= 5 && p.b01 === p.nlit && p.nonlit <= p.nlit) return { unit: 'bool', unitWhy: `all ${p.nlit} literal arguments are 0 or 1` };
    const timeName = hinted(TIME_NAME);
    const flowMs = flowed.get('ms');
    if (flowMs) return { unit: 'ms', unitWhy: `${flowMs.n} call(s) pass the result of ${flowMs.via[0]}, a time in ms` };
    if (timeName && nums.length >= 3 && nums.filter(v => v >= 100 && v % 50 === 0).length >= nums.length / 2) return { unit: 'ms', unitWhy: `going by ${timeName}; ${nums.length} literals, mostly multiples of 50 from 100 up (max ${maxAbs})` };
    const ints = nums.filter(v => Number.isInteger(v));
    if (ints.length >= 5 && ints.every(v => v >= 0 && v <= 255) && ints.includes(255) && new Set(ints).size >= 3) return { unit: '0..255', unitWhy: `all ${ints.length} literal arguments lie in 0..255, 255 among them${hinted(COLOR_NAME) ? `; ${hinted(COLOR_NAME)}` : ''}` };
  }
  return { unit: null, unitWhy: null };
}

// ---- the whole mine ------------------------------------------------------------------------------------------
export async function mineNativeMeta({ build = DEFAULT_BUILD, dir, limit, log } = {}) {
  const t0 = Date.now();
  const src = loadSources(build);
  const resolve = resolver(src);
  const hand = await handTables();
  if (dir) configureScripts({ build, dir });
  const status = scriptsStatus();
  if (!status.indexed) throw new Error('the decompiled scripts are not available: ' + status.reason);
  let files = fs.readdirSync(status.dir).filter(f => /\.cs$/i.test(f)).sort();
  if (limit) files = files.slice(0, limit);
  log && log(`reading ${files.length} scripts from ${rel(status.dir)}`);
  const mined = await mineScripts(status.dir, files, src, resolve, log);
  const { stats, structs, vecOffsets, defs } = mined;
  const cpp = mineCpp(stats, resolve);

  // Return units first, so a parameter that receives one can inherit it. The hand table seeds radians; the scripts
  // add what they show (a result offset by π, or scaled to degrees).
  const retUnits = new Map();
  for (const st of stats.values()) {
    const rec = st.rec;
    const hu = hand.units[rec.key] || (rec.alias && hand.units[rec.alias]);
    if (st.retPi + st.retToDeg >= 1 && rec.ret !== 'bool') retUnits.set(rec.k, { unit: 'rad', why: `${st.retPi + st.retToDeg} call site(s) add π to the result or scale it to degrees (e.g. ${st.retWhere})` });
    else if (hu && hu.returns && hu.unit === 'rad') retUnits.set(rec.k, { unit: 'rad', why: 'hand-written NATIVE_UNITS (mcp/natives.mjs): ' + hu.returns });
    else if (st.retToRad >= 1) retUnits.set(rec.k, { unit: 'deg', why: `${st.retToRad} call site(s) scale the result to radians` });
  }
  for (const rec of src.natives.values()) {
    const nm = rec.alias || rec.key;
    if (retUnits.has(rec.k) || !rec.ret) continue;
    if (rec.ret === 'vector3' && /COORD|POSITION|_POS\b|OFFSET_IN_WORLD/.test(nm)) retUnits.set(rec.k, { unit: 'm', why: 'a world position (by the native\'s name)' });
    else if (rec.ret === 'float' && /DISTANCE|^VDIST/.test(nm)) retUnits.set(rec.k, { unit: 'm', why: 'a distance (by the native\'s name)' });
    else if (rec.ret === 'float' && /_SPEED$/.test(nm)) retUnits.set(rec.k, { unit: 'm/s', why: 'a speed (by the native\'s name)' });
    else if (/GET_GAME_TIMER|GET_NETWORK_TIME/.test(nm) && (rec.ret === 'int' || rec.ret === 'uint')) retUnits.set(rec.k, { unit: 'ms', why: 'the game clock in ms (by the native\'s name)' });
    else if (rec.ret === 'bool') retUnits.set(rec.k, { unit: 'bool', why: 'typed bool in the native database' });
  }

  const out = {};
  const cov = { natives: src.natives.size, withCalls: 0, callSites: 0, withNames: 0, paramsTotal: 0, paramsNamed: 0, paramsWithUnit: 0, nativesWithUnit: 0, pointerParams: 0, nativesWithPointer: 0, unitsByKind: {}, nameSources: {} };
  const recs = src.natives;
  const keys = [...src.natives.values()].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  for (const rec of keys) {
    const st = stats.get(rec.k);
    const x = rec.x, v = rec.v;
    const ov = hand.overrides[rec.key] || (rec.alias && hand.overrides[rec.alias]);
    const hu = hand.units[rec.key] || (rec.alias && hand.units[rec.alias]);
    const nFloat = rec.types.filter(t => t === 'float').length;
    const params = rec.types.map((type, i) => {
      const p = st ? st.params[i] : newParam();
      const cands = [];
      if (ov && ov.names && ov.names.length === rec.types.length) cands.push({ name: ov.names[i], from: 'SIGNATURE_OVERRIDES (mcp/natives.mjs, hand-audited)', weight: 100 });
      if (x && x.pn && x.p && x.pn.length === rec.types.length) cands.push({ name: x.pn[i], from: `natives.json (${String(x.c || '').replace(/^rage\.tools /, 'rage.tools ')})`, weight: /verified|official|high|proven/.test(x.c || '') ? 50 : 35 });
      if (v && v.params && v.params.length === rec.types.length && v.params[i] && v.params[i].name) cands.push({ name: v.params[i].name, from: 'raw/vi-natives', weight: 20 });
      if (p.vars.size) {
        const [[nm, n]] = top(p.vars, 1);
        const share = n / Math.max(1, p.n);
        if (n >= 2 && share >= 0.15) cands.push({ name: nm, from: `scripts: the argument is a variable the decompiler named "${nm}" in ${n} of ${p.n} calls`, weight: Math.round(8 + share * 30) });
      }
      if (p.kero.size) {
        const [[nm, n]] = top(p.kero, 1);
        cands.push({ name: nm, from: `kerosene src: argument named "${nm}" in ${Math.max(1, n)} call(s)`, weight: 6 + Math.min(10, n) });
      }
      const nm = pickName(cands);
      const u = decideUnit(p, type, nm.name, rec.alias || rec.key, nFloat, retUnits, recs);
      // The hand table states radians for some parameters outright.
      const hp = hu && hu.params && hu.params[i];
      if (hp && /radian/i.test(hp)) { u.unit = 'rad'; u.unitWhy = (u.unitWhy && u.unit === 'rad' ? u.unitWhy + '; ' : '') + 'hand-written NATIVE_UNITS (mcp/natives.mjs): ' + hp; }
      const pointer = p.n > 0 && p.ptr / p.n >= 0.5;
      const structType = pointer && p.ptrTypes.size ? top(p.ptrTypes, 1)[0][0] : null;
      const notes = [];
      if (nm.conflict) notes.push(nm.conflict);
      if (u.note) notes.push(u.note);
      if (u.unit === 'rad' && /deg/i.test(nm.name || '')) notes.push(`named "${nm.name}", but the scripts pass radians`);
      if (pointer && p.ptrVec && !structType) notes.push(`points at a Vector3 (x, y, z floats at bytes 0, 4, 8) in ${p.ptrVec} of ${p.n} calls`);
      else if (pointer && !structType && p.ptrCell) notes.push(`the address of a plain variable (an out value) in ${p.ptrCell} of ${p.n} calls`);
      if (hp && !/radian/i.test(hp)) notes.push(hp);
      if (v && v.params && v.params[i] && v.params[i].description) notes.push(String(v.params[i].description).slice(0, 200));
      if (p.n && p.nlit === 0 && p.nonlit) notes.push('never a literal in the game\'s scripts');
      const common = top(p.lits, 5).map(([value, n]) => ({ value: type === 'bool' || u.unit === 'bool' ? (value === '0' ? 'FALSE' : value === '1' ? 'TRUE' : value) : value, n }));
      const fromTop = p.from.size ? top(p.from, 3).map(([k, n]) => ({ native: recs.get(k).alias || recs.get(k).key, n })) : [];
      return { name: nm.name, nameFrom: nm.nameFrom, type, unit: u.unit, unitWhy: u.unitWhy, pointer, struct: structType, common,
        ...(p.n ? { literalShare: Math.round((p.nlit / p.n) * 100) / 100 } : {}), ...(fromTop.length ? { from: fromTop } : {}),
        ...(ov && ov.defaults && ov.defaults[i] !== undefined ? { default: ov.defaults[i] } : {}), note: notes.length ? notes.join('; ') : null };
    });

    // Typical examples: each candidate scores, per argument, how common its own choice is at that position (the
    // same literal, or a computed value where most calls compute one); short single-line calls are preferred, and
    // the three come from different scripts.
    const examples = [];
    if (st && st.cands.length) {
      const scored = st.cands.map(c => {
        let s = 0;
        c.vals.forEach((val, i) => { const p = st.params[i]; if (!p || !p.n) return; s += val !== null ? (p.lits.get(val) || 0) / p.n : p.nonlit / p.n; });
        s = c.vals.length ? s / c.vals.length : 1;
        if (c.text.length > 160) s *= 0.8;
        if (c.multi) s *= 0.9;
        return { c, s };
      }).sort((a, b) => b.s - a.s || (a.c.file < b.c.file ? -1 : a.c.file > b.c.file ? 1 : a.c.line - b.c.line));
      const used = new Set();
      for (const { c } of scored) { if (used.has(c.file)) continue; used.add(c.file); examples.push(`${c.text.slice(0, 240)}  // ${c.file}:${c.line}`); if (examples.length === 3) break; }
    }
    const ru = retUnits.get(rec.k);
    const entry = {
      ...(rec.alias ? { alias: rec.alias } : {}),
      id: rec.id, ns: rec.ns, ...(rec.typesFrom !== 'database' ? { paramsFrom: rec.typesFrom } : {}),
      // The name the decompiled scripts write, where it is not the database's (VI_IS_PED_USABLE is PED._IS_PED_ACTIVE there).
      ...(st && st.seenAs && st.seenAs.size && normName(top(st.seenAs, 1)[0][0]) !== normName(rec.key) ? { scriptName: top(st.seenAs, 1)[0][0] } : {}),
      calls: st ? st.calls : 0,
      ...(st && st.calls && st.parsed < st.calls ? { arityMismatch: st.calls - st.parsed, arities: Object.fromEntries(top(st.arity, 4)) } : {}),
      ...(st && st.regrouped ? { cellSplitCalls: st.regrouped } : {}),
      ...(st && st.kero ? { keroseneCalls: st.kero } : {}),
      params,
      ret: { type: rec.ret, unit: ru && ru.unit !== 'bool' ? ru.unit : rec.ret === 'bool' ? 'bool' : null, note: ru && ru.unit !== 'bool' ? ru.why : null },
      examples,
      ...(st && (st.keroEx || st.trusted) ? { cppExample: st.trusted || st.keroEx } : {}),
    };
    // Only natives something is known about are written: a call site, a name, a unit or an alias.
    const known = entry.calls || entry.alias || params.some(p => p.name || p.unit) || entry.ret.unit || entry.keroseneCalls;
    if (!known) continue;
    out[rec.key] = entry;
    if (entry.calls) { cov.withCalls++; cov.callSites += entry.calls; }
    cov.paramsTotal += params.length;
    const named = params.filter(p => p.name).length;
    cov.paramsNamed += named;
    if (named) cov.withNames++;
    const withUnit = params.filter(p => p.unit && p.unit !== 'bool' || (p.unit === 'bool' && p.type !== 'bool')).length;
    cov.paramsWithUnit += withUnit;
    if (withUnit || (entry.ret.unit && entry.ret.unit !== 'bool')) cov.nativesWithUnit++;
    for (const p of params) {
      if (p.unit) cov.unitsByKind[p.unit] = (cov.unitsByKind[p.unit] || 0) + 1;
      if (p.nameFrom) for (const s of p.nameFrom.split('; ')) { const k = s.replace(/[:(].*$/, '').trim(); cov.nameSources[k] = (cov.nameSources[k] || 0) + 1; }
    }
    const ptrs = params.filter(p => p.pointer).length;
    cov.pointerParams += ptrs;
    if (ptrs) cov.nativesWithPointer++;
  }

  // Backwards: a getter whose result the scripts pass, again and again, into parameters shown to be radians returns
  // radians itself (GET_ENTITY_ROTATION into SET_ENTITY_ROTATION).
  const feeds = new Map();
  for (const [key, e] of Object.entries(out)) {
    const st = stats.get(idKey(e.id));
    e.params.forEach((p, i) => {
      if (p.unit !== 'rad' || !st) return;
      for (const [k, n] of st.params[i].from) { const f = feeds.get(k) || { n: 0, to: [] }; f.n += n; f.to.push(`${key}[${i}]`); feeds.set(k, f); }
    });
  }
  for (const [k, f] of feeds) {
    const rec = recs.get(k), e = out[rec.key];
    if (!e || e.ret.unit || !['float', 'vector3'].includes(rec.ret) || f.n < 3) continue;
    e.ret.unit = 'rad';
    e.ret.note = `its result is passed ${f.n} times into parameters the scripts show to be radians (${f.to.slice(0, 3).join(', ')})`;
    cov.nativesWithUnit++;
    cov.returnsInferred = (cov.returnsInferred || 0) + 1;
  }

  // Structs that reach a native, with every field the scripts touch.
  const structsOut = {};
  const structTypes = [...structs.entries()].filter(([, s]) => s.passedTo.size).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  for (const [type, s] of structTypes) {
    const def = defs.get(type);
    const fields = {};
    const offs = new Set([...s.fields.keys(), ...(def ? def.fields.map(f => f.off) : [])]);
    for (const off of [...offs].sort((a, b) => a - b)) {
      const f = s.fields.get(off) || { uses: 0, votes: new Map(), values: new Map(), natives: new Map() };
      const declared = def && def.fields.find(d => d.off === off);
      const votes = new Map(f.votes);
      const b01 = votes.get('b01') || 0;
      votes.delete('b01');
      let kind = votes.size ? top(votes, 1)[0][0] : null;
      // 0 and 1 alone say bool; next to other integers they are an int; next to hashes, a hash that may be unset.
      if (!kind && b01) kind = b01 >= 3 ? 'bool' : 'int';
      if (kind === 'int' && (votes.get('hash') || 0) >= (votes.get('int') || 0) * 0.5) kind = 'hash';
      if (!kind && declared) kind = ({ float: 'float', int: 'int', uint: 'int', Vector3: 'vec3', bool: 'bool', byte: 'bool' })[declared.type] || null;
      const notes = [];
      if (f.votes.size) notes.push('stored: ' + top(f.votes, 4).map(([k, n]) => `${k === 'b01' ? '0/1' : k} ×${n}`).join(', '));
      if (f.values.size) notes.push('values: ' + top(f.values, 3).map(([k, n]) => `${k} ×${n}`).join(', '));
      if (f.natives.size) notes.push('passed to ' + top(f.natives, 2).map(([k]) => recs.get(k).alias || recs.get(k).key).join(', '));
      if (declared) notes.push(`declared ${declared.type}`);
      fields[hexOff(off.toString(16))] = { type: kind || 'unknown', uses: f.uses, note: notes.join('; ') || null };
    }
    const width = t => ({ Cell: 8, Bytes4: 4, int: 4, uint: 4, float: 4, byte: 1, bool: 1, Vector3: 16, Cells2: 16 })[t];
    let size = null, sizeWhy;
    const maxOff = Math.max(-1, ...offs);
    if (def && def.fields.length && width(def.fields[def.fields.length - 1].type)) {
      const last = def.fields[def.fields.length - 1];
      size = last.off + width(last.type);
      sizeWhy = `declared in ${def.file}: last field f_${last.off.toString(16).toUpperCase()} is ${last.type} (${width(last.type)} bytes); the true size may add padding`;
    } else {
      sizeWhy = `${def ? `declared in ${def.file} but its last field's width is unknown` : 'not declared in the decompiled scripts'}; fields are used up to byte ${hexOff(maxOff.toString(16))}, so at least ${maxOff + 4} bytes`;
    }
    structsOut[type] = { size, sizeWhy, ...(size === null && maxOff >= 0 ? { sizeAtLeast: maxOff + 4 } : {}), fields,
      passedTo: top(s.passedTo, 50).map(([k]) => recs.get(k).key) };
  }

  // Bytes or cells: the decompiler's own key, checked against Vector3 variables (x, y, z are 4-byte floats).
  const vo = Object.fromEntries([...vecOffsets].sort((a, b) => a[0] - b[0]).map(([k, n]) => ['0x' + k.toString(16).toUpperCase(), n]));
  const v48 = (vecOffsets.get(4) || 0) + (vecOffsets.get(8) || 0), v12 = (vecOffsets.get(1) || 0) + (vecOffsets.get(2) || 0);
  const structOffsets = { unit: v48 >= v12 ? 'bytes' : 'cells',
    why: `Vector3 variables' fields are read at offsets ${JSON.stringify(vo)}: y and z sit at 0x4 and 0x8, 4-byte floats, so f_<hex> counts bytes (cells would give 0x1 and 0x2). The decompiler's header says the same ("f_10 is the field at byte 0x10"). A one-cell field (Cell) is 8 bytes, so consecutive cell fields step by 0x8.`,
    vector3Offsets: vo };

  // Coverage, and the most-called natives that still have no parameter names.
  const unnamed = Object.entries(out).filter(([, e]) => e.calls && e.params.length && e.params.every(p => !p.name)).sort((a, b) => b[1].calls - a[1].calls || (a[0] < b[0] ? -1 : 1));
  cov.structs = Object.keys(structsOut).length;
  cov.structFields = Object.values(structsOut).reduce((a, s) => a + Object.keys(s.fields).length, 0);
  cov.structFieldsTyped = Object.values(structsOut).reduce((a, s) => a + Object.values(s.fields).filter(f => f.type !== 'unknown').length, 0);
  cov.mostCalledWithoutNames = unnamed.slice(0, 20).map(([k, e]) => `${k}${e.alias ? ` (${e.alias})` : ''}: ${e.calls}`);
  cov.scripts = mined.files;
  cov.scriptCalls = mined.calls;
  cov.seconds = Math.round((Date.now() - t0) / 100) / 10;

  return {
    build: Number(build), generated: new Date().toISOString(),
    sources: [
      { id: 'database', file: rel(src.dbFile), what: 'native names, ids, parameter types and cell counts (no parameter names)' },
      { id: 'scripts', file: rel(status.dir), what: `${mined.files} decompiled game scripts: call sites, literal values, argument variable names, struct fields`, calls: mined.calls },
      { id: 'natives.json', file: rel(src.extraFile), what: 'community names (rage.tools) for unnamed natives and parameter names for about 1,300' },
      { id: 'vi-natives', file: rel(src.viFile), what: 'the same community table in full, with parameter descriptions where it has them' },
      { id: 'kerosene', file: 'build/kerosene/src', what: 'C++ calls with meaningful argument names', files: cpp.files, calls: cpp.calls },
      { id: 'trusted-natives', file: 'mcp/lang/trusted-natives.json', what: 'one C++ call example per native', examples: cpp.examples },
      { id: 'natives.mjs', file: 'mcp/natives.mjs', what: 'SIGNATURE_OVERRIDES and NATIVE_UNITS, hand-written', ...(hand.error ? { error: hand.error } : {}) },
      { id: 'vicehook-sdk', file: 'upstream/vicehook/sdk/inc/natives.h', what: 'read and not used: its parameter names are p0, p1, ... only' },
    ],
    rules: {
      examples: 'Typical: every call site of a native scores, per argument, how common its own choice is at that position (the same literal, or a computed value where most calls compute one), averaged over the arguments; calls over 160 characters or spread over lines score less. The three best from three different scripts are shown. Candidates: the first two calls of each script, up to 300 scripts, in file-name order.',
      common: 'The literal values the game passes at that position, most frequent first: numbers, hex, Hash("text"), strings, and calls of no-argument natives (PLAYER_PED_ID()). Booleans are written TRUE / FALSE.',
      names: 'Weighted vote: SIGNATURE_OVERRIDES 100, natives.json 35-50 (by its confidence), vi-natives 20, the decompiler\'s variable name 8-38 (by how often), Kerosene 6-16. Same names pool; another strong candidate is noted.',
      units: 'Set only on evidence, stated in unitWhy. Radians: literals at multiples of π/4, π added to the value, a degree-to-radian factor applied, or the result of a radian-returning native passed in, and no literal above 2π. Degrees: the opposite factors, or whole-number literals above 2π on a parameter whose name says angle. Hash, bool, 0..1, 0..255: from the literals alone. m, m/s, ms, s from a name are marked "going by ... only".',
      pointer: 'A parameter is a pointer when at least half the calls pass &x, ref x, or a struct variable into one cell.',
    },
    structOffsets,
    coverage: cov,
    natives: out,
    structs: structsOut,
  };
}

export function writeNativeMeta(meta, file = metaFile(String(meta.build))) {
  const tmp = file + '.' + process.pid + '.tmp';
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(tmp, JSON.stringify(meta, null, 1) + '\n');
  fs.renameSync(tmp, file);
  loaded = null;
  return file;
}

// ---- the loader ------------------------------------------------------------------------------------------------
let loaded = null;
export function loadNativeMeta({ build = DEFAULT_BUILD, file } = {}) {
  const f = file || metaFile(build);
  if (loaded && loaded.file === f) return loaded.meta;
  const meta = readJson(f);
  if (!meta || !meta.natives) { loaded = { file: f, meta: null }; return null; }
  const byAlias = new Map();
  for (const [k, e] of Object.entries(meta.natives)) {
    byAlias.set(normName(k), k);
    if (e.alias) byAlias.set(normName(e.alias), k);
    if (e.id) byAlias.set(idKey(e.id), k);
  }
  Object.defineProperty(meta, '_byAlias', { value: byAlias, enumerable: false });
  loaded = { file: f, meta };
  return meta;
}
// One native by its database name, community alias, NS.NAME form, or 64-bit id; null when nothing is known.
export function nativeMeta(name, opts) {
  const meta = loadNativeMeta(opts);
  if (!meta) return null;
  const s = String(name ?? '').trim();
  const k = meta.natives[s] ? s : meta._byAlias.get(idKey(s) && /^(?:_?0x)?[0-9a-f]{16}$/i.test(s) ? idKey(s) : normName(s));
  return k ? { name: k, ...meta.natives[k] } : null;
}
export function structMeta(type, opts) {
  const meta = loadNativeMeta(opts);
  return (meta && meta.structs && meta.structs[type]) || null;
}
