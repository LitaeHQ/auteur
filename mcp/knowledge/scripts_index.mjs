// The game's own scripts, decompiled: a lazy index over mcp/knowledge/data/scripts-<build>/ (OpenRage's export: one
// .cs file per script program, scripts.json listing them, project.json holding the project they were lifted from).
//
//   searchScripts(query, { limit })                       which scripts are about this: by name, by the names and
//                                                         texts they use (Hash("...") and strings), by the natives
//                                                         they call, and last by their plain text
//   getScriptSource(nameOrHash, { maxChars, search })     read one script, or only the lines around a search
//   findNativeCallers(nativeName, { limit })              which scripts call a native, how often, and where
//
// Nothing is read until the first question. The folder is then listed once (names and sizes; scripts.json for what
// each program is). The first search or caller lookup reads every script once (about 450 MB, a second or two) and
// keeps two small tables beside them in .auteur-index.json: which script calls which native, and which script
// uses which name or text. Later sessions load those in milliseconds. project.json (hundreds of MB) is never parsed.
//
// When the folder is not there, or holds no .cs file yet, every call answers { indexed: false, reason } with an
// empty result: never an exception, and never a claim that the game has no such script.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { joaat } from '../natives.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_BUILD = '1794606036';
const CACHE_NAME = '.auteur-index.json';
const CACHE_VERSION = 3;
const TEXT_CACHE_BYTES = Number(process.env.AUTEUR_SCRIPTS_CACHE_MB || 64) * 1048576;

let config = { build: DEFAULT_BUILD, dir: null };
let state = null;       // the listing, once read
let index = null;       // { natives: Map(name -> [file, count, ...]), literals: Map(text -> [file, count, ...]), norm: Map }
let building = null;    // the build in flight, shared by everyone waiting for it
const texts = new Map();  // file -> Buffer, most recently used last
let textBytes = 0;

const hex32 = n => '0x' + (Number(n) >>> 0).toString(16).toUpperCase().padStart(8, '0');
const posix = p => String(p).split(path.sep).join('/');
const tick = () => new Promise(resolve => setImmediate(resolve));
// A script's name as the game knows it: the file's name without ".cs" and without the container's own extension.
const nameOf = file => path.basename(String(file)).replace(/\.cs$/i, '').replace(/\.(#?sc|ysc|xsc|osc|csc|sco)$/i, '');
// ENTITY.GET_ENTITY_COORDS, ENTITY::GET_ENTITY_COORDS and get_entity_coords are one native, and a name the natives
// database writes with a leading "_" (not an official name) is the same native without it.
const nativeKey = id => String(id).trim().replace(/^.*(::|\.)/, '').replace(/^_+/, '').toLowerCase();
function hashOf(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number' && Number.isFinite(v)) return hex32(v);
  const s = String(v).trim();
  if (/^0x[0-9a-f]{1,8}$/i.test(s)) return hex32(parseInt(s.slice(2), 16));
  if (/^-?\d+$/.test(s)) return hex32(Number(s));
  return null;
}

// Where the scripts are. AUTEUR_SCRIPTS_DIR names the folder itself; otherwise data/scripts-<build>/ beside this
// file. configure() forgets what was read (a folder decompiled since is picked up by the next call).
export function configure({ build, dir } = {}) {
  config = { build: String(build || config.build || DEFAULT_BUILD), dir: dir || null };
  reset();
  return scriptsStatus();
}
export function reset() { state = null; index = null; building = null; texts.clear(); textBytes = 0; }
const folder = () => config.dir || process.env.AUTEUR_SCRIPTS_DIR || path.join(HERE, 'data', 'scripts-' + config.build);

function readJson(file, maxBytes = 64 * 1048576) {
  try {
    if (fs.statSync(file).size > maxBytes) return null;
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
  } catch { return null; }
}
// scripts.json as a list of entries, whichever of the usual shapes it has: { programs: [...] }, a list, or a map.
function listed(json) {
  if (Array.isArray(json)) return json;
  if (!json || typeof json !== 'object') return [];
  for (const k of ['programs', 'scripts', 'items', 'files', 'entries']) if (Array.isArray(json[k])) return json[k];
  return Object.entries(json).filter(([, v]) => v && typeof v === 'object' && !Array.isArray(v)).map(([k, v]) => ({ name: v.name ?? k, ...v }));
}
function walk(dir, base, out) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    if (e.name.startsWith('.')) continue;
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) walk(abs, base, out);
    else if (/\.cs$/i.test(e.name)) {
      let st;
      try { st = fs.statSync(abs); } catch { continue; }
      out.push({ abs, file: posix(path.relative(base, abs)), size: st.size, mtimeMs: Math.round(st.mtimeMs) });
    }
  }
}

function load() {
  if (state) return state;
  const dir = folder();
  const fresh = { dir, build: config.build, indexed: false, reason: null, files: [], byKey: new Map(), byHash: new Map(), byFile: new Map(), unread: [], project: null, export: null, bytes: 0 };
  const where = posix(path.relative(path.join(HERE, '..', '..'), dir)) || dir;
  const hint = `export the game's scripts with OpenRage into ${where.startsWith('..') ? posix(dir) : where} (one .cs per script program, with scripts.json beside them)`;
  if (!fs.existsSync(dir)) { fresh.reason = 'not indexed: the decompiled scripts are not on this machine yet; ' + hint; return (state = fresh); }
  walk(dir, dir, fresh.files);
  if (!fresh.files.length) { fresh.reason = 'not indexed: the folder is there and holds no .cs file yet (an export may still be running); ' + hint; return (state = fresh); }
  fresh.files.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
  fresh.files.forEach((f, i) => {
    f.index = i;
    f.name = nameOf(f.file);
    f.key = f.name.toLowerCase();
    // A program no list names is written under its hash ("0x9EDAAB12.cs"): that is its hash, not a name to hash.
    f.hash = hashOf(f.name) && /^0x/i.test(f.name) ? hashOf(f.name) : hex32(joaat(f.name));
    fresh.bytes += f.size;
    if (!fresh.byKey.has(f.key)) fresh.byKey.set(f.key, f);
    fresh.byFile.set(f.file.toLowerCase(), f);
    if (!fresh.byHash.has(f.hash)) fresh.byHash.set(f.hash, f);
  });
  // scripts.json: what the export says of each program (its hash, where it was read from, how many functions and
  // classes, what it imports). A program it lists with no .cs beside it is known by name and marked not decompiled.
  const meta = readJson(path.join(dir, 'scripts.json'));
  if (meta && !Array.isArray(meta)) fresh.export = Object.fromEntries(Object.entries(meta).filter(([, v]) => typeof v !== 'object' || v === null).slice(0, 12));
  for (const e of listed(meta)) {
    if (!e || typeof e !== 'object') continue;
    const from = e.file ?? e.path ?? e.output ?? e.source ?? e.cs;
    const hash = hashOf(e.program ?? e.hash ?? e.hash32 ?? e.nameHash ?? e.name_hash ?? e.programHash ?? e.id);
    const name = String(e.name ?? e.script ?? (from ? nameOf(from) : hash) ?? '').trim();
    if (!name) continue;
    const f = (from && fresh.byFile.get(posix(from).toLowerCase())) || fresh.byKey.get(nameOf(name).toLowerCase()) || (hash && fresh.byHash.get(hash));
    if (!f) { fresh.unread.push({ script: name, hash: hash || hex32(joaat(name)), decompiled: false, ...(e.status ? { status: e.status } : {}) }); continue; }
    if (hash) { f.hash = hash; if (!fresh.byHash.has(hash)) fresh.byHash.set(hash, f); }
    f.named = e.name !== null && e.name !== undefined;
    f.meta = { ...(typeof e.functions === 'number' ? { functions: e.functions } : {}), ...(typeof e.classes === 'number' ? { classes: e.classes } : {}),
      ...(e.status && e.status !== 'ok' ? { status: e.status } : {}), ...(Array.isArray(e.not_lifted) && e.not_lifted.length ? { notLifted: e.not_lifted.length } : {}) };
    f.readFrom = typeof e.read === 'string' ? e.read : undefined;
    f.imports = Array.isArray(e.imports) ? e.imports.map(hashOf).filter(Boolean) : [];
  }
  // project.json is the whole project the scripts were lifted from: far too large to parse for a question.
  try { const st = fs.statSync(path.join(dir, 'project.json')); fresh.project = { file: 'project.json', sizeBytes: st.size }; } catch { /* none */ }
  fresh.indexed = true;
  return (state = fresh);
}

// What is there, without reading a script: { indexed, reason?, dir, build, scripts, named, bytes, export?, project? }.
export function scriptsStatus() {
  const s = load();
  return { indexed: s.indexed, ...(s.reason ? { reason: s.reason } : {}), dir: s.dir, build: s.build, scripts: s.files.length,
    ...(s.indexed ? { named: s.files.filter(f => !/^0x[0-9a-f]{8}$/i.test(f.name)).length } : {}), bytes: s.bytes,
    ...(s.unread.length ? { listedButNotDecompiled: s.unread.length } : {}), ...(s.export ? { export: s.export } : {}), ...(s.project ? { project: s.project } : {}),
    tablesLoaded: !!index, ...(index ? { nativesCalled: index.natives.size, namesAndTexts: index.literals.size } : {}) };
}

function bytesOf(f) {
  const hit = texts.get(f.file);
  if (hit) { texts.delete(f.file); texts.set(f.file, hit); return hit; }
  const buf = fs.readFileSync(f.abs);
  if (buf.length <= TEXT_CACHE_BYTES / 4) {
    texts.set(f.file, buf);
    textBytes += buf.length;
    for (const [k, b] of texts) { if (textBytes <= TEXT_CACHE_BYTES) break; texts.delete(k); textBytes -= b.length; }
  }
  return buf;
}
const describe = f => ({ script: f.name, hash: f.hash, file: f.file, sizeBytes: f.size, ...(f.meta || {}) });

// The line a byte offset is on, and that line's text.
function lineAt(buf, at) {
  let line = 1;
  for (let i = buf.indexOf(10); i >= 0 && i < at; i = buf.indexOf(10, i + 1)) line++;
  const start = buf.lastIndexOf(10, at - 1) + 1;
  let end = buf.indexOf(10, at);
  if (end < 0) end = buf.length;
  return { line, text: buf.toString('utf8', start, Math.min(end, start + 400)).replace(/\r$/, '').trim() };
}

// ---- the two tables ---------------------------------------------------------------------------------------
// A native as the decompiler writes it: NAMESPACE.NAME( (or NAMESPACE::NAME(), and _0x0123456789ABCDEF( for one it
// could only show by hash. A name or text as it writes it: Hash("text") where a number is the hash of a known text,
// and "text" for a string.
const NATIVE = /\b([A-Z][A-Z0-9]*)(?:\.|::)(_?[A-Z][A-Z0-9_]{2,})\s*\(|(?:^|[^\w.])(_0x[0-9A-F]{16})\s*\(/g;
const LITERAL = /\bHash\("([^"\\\r\n]{1,120})"\)|"([^"\\\r\n]{3,120})"/g;
const stampOf = s => `${CACHE_VERSION}:${s.files.length}:${s.bytes}:${s.files.reduce((m, f) => Math.max(m, f.mtimeMs), 0)}`;
const count = (map, key) => map.set(key, (map.get(key) || 0) + 1);
const merge = (table, mine, fileIndex) => { for (const [key, n] of mine) { const list = table.get(key); if (list) list.push(fileIndex, n); else table.set(key, [fileIndex, n]); } };

function finish(natives, ns, literals) {
  const norm = new Map();
  for (const name of natives.keys()) { const k = nativeKey(name); const l = norm.get(k); if (l) l.push(name); else norm.set(k, [name]); }
  return (index = { natives, ns, literals, norm });
}

async function ensureIndex() {
  const s = load();
  if (!s.indexed) return null;
  if (index) return index;
  if (!building) building = (async () => {
    const stamp = stampOf(s);
    const cached = readJson(path.join(s.dir, CACHE_NAME));
    if (cached && cached.stamp === stamp && cached.natives && cached.literals && Array.isArray(cached.files) && cached.files.length === s.files.length && cached.files.every((f, i) => f === s.files[i].file))
      return finish(new Map(Object.entries(cached.natives)), cached.ns || {}, new Map(Object.entries(cached.literals)));
    const natives = new Map(), literals = new Map(), ns = {};
    for (const f of s.files) {
      let text;
      try { text = fs.readFileSync(f.abs, 'utf8'); } catch { continue; }
      const calls = new Map(), words = new Map();
      NATIVE.lastIndex = 0;
      for (let m; (m = NATIVE.exec(text));) { if (m[3]) count(calls, m[3]); else { count(calls, m[2]); ns[m[2]] ??= m[1]; } }
      LITERAL.lastIndex = 0;
      for (let m; (m = LITERAL.exec(text));) count(words, (m[1] ?? m[2]).toLowerCase());
      merge(natives, calls, f.index);
      merge(literals, words, f.index);
      await tick();
    }
    try {  // kept for the next session; a folder that can't be written to only costs the rebuild
      const tmp = path.join(s.dir, CACHE_NAME + '.' + process.pid + '.tmp');
      fs.writeFileSync(tmp, JSON.stringify({ stamp, files: s.files.map(f => f.file), ns, natives: Object.fromEntries(natives), literals: Object.fromEntries(literals) }));
      fs.renameSync(tmp, path.join(s.dir, CACHE_NAME));
    } catch { /* read-only folder */ }
    return finish(natives, ns, literals);
  })().finally(() => { building = null; });
  return await building;
}

// Which scripts call a native: { indexed, native, as, scripts, calls, callers: [{ script, hash, file, count, lines,
// sample }] }, most calls first. nativeName: GET_ENTITY_COORDS, ENTITY.GET_ENTITY_COORDS, a name with or without its
// leading "_", or the native's 64-bit id (0x91D0AAF83DCF226A). id: the native's id when the name is given, so a
// native the decompiler could only show by hash (_0x91D0AAF83DCF226A) is found by its name too.
export async function findNativeCallers(nativeName, { limit = 20, lines = 3, id } = {}) {
  const s = load();
  const native = String(nativeName ?? '').trim();
  if (!s.indexed) return { indexed: false, reason: s.reason, native, scripts: 0, calls: 0, callers: [] };
  if (!native) return { indexed: true, native, scripts: 0, calls: 0, callers: [], reason: 'give the native\'s name (GET_ENTITY_COORDS) or its 64-bit id' };
  const ix = await ensureIndex();
  const names = new Set(ix.norm.get(nativeKey(native)) || []);
  for (const v of [native, id]) {
    const m = v !== undefined && v !== null && /^_?(?:0x)?([0-9a-f]{16})$/i.exec(String(v).trim());
    if (m && ix.natives.has('_0x' + m[1].toUpperCase())) names.add('_0x' + m[1].toUpperCase());
  }
  const perFile = new Map();
  for (const name of names) { const list = ix.natives.get(name); for (let i = 0; i < list.length; i += 2) perFile.set(list[i], (perFile.get(list[i]) || 0) + list[i + 1]); }
  const ranked = [...perFile].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  const needles = [...names].map(n => Buffer.from(n + '(', 'utf8'));
  const out = [];
  for (const [fileIndex, n] of ranked.slice(0, Math.max(1, limit))) {
    const f = s.files[fileIndex];
    const hit = { ...describe(f), count: n, lines: [], sample: null };
    try {
      const buf = bytesOf(f);
      const at = [];
      for (const needle of needles) for (let i = buf.indexOf(needle), k = 0; i >= 0 && k < Math.max(1, lines); i = buf.indexOf(needle, i + needle.length), k++) at.push(i);
      for (const i of at.sort((a, b) => a - b).slice(0, Math.max(1, lines))) { const l = lineAt(buf, i); hit.lines.push(l.line); hit.sample ??= l.text.slice(0, 300); }
    } catch { /* the file went away: the count still stands */ }
    out.push(hit);
    if (out.length % 8 === 0) await tick();
  }
  const as = [...names].map(n => (ix.ns[n] ? ix.ns[n] + '.' + n : n));
  return { indexed: true, native, ...(as.length ? { as } : {}), scripts: ranked.length, calls: ranked.reduce((a, r) => a + r[1], 0), callers: out,
    ...(ranked.length ? {} : { reason: `no decompiled script calls "${native}" under that name. The decompiler shows a native it has no name for by its id (_0x...): pass the id too (native.info("${native}").id), or the game's scripts never call it` }) };
}

// ---- search -----------------------------------------------------------------------------------------------
// Scripts that are about a query, best first: { indexed, query, total, results: [{ script, hash, file, sizeBytes,
// functions, classes, match, hits?, via?, line?, snippet? }] }.
//   match "name": the script's own name has the words.
//   match "uses": it uses a name or text that has them (Hash("nm_stripclub_dancer_1"), "some string"); via lists which.
//   match "calls": it calls a native whose name has them; via lists which.
//   match "text": the words stand somewhere in its text (also as the 32-bit hash of the query, 0x1234ABCD, which is
//                 how the decompiler shows a name no list knows). Only looked for when the tables gave fewer than
//                 limit scripts, and for at most budgetMs: partial says when not every script was reached.
// Then getScriptSource(result.script, { search: one of via }) shows the lines.
export async function searchScripts(query, { limit = 10, content = true, budgetMs = 2500 } = {}) {
  const s = load();
  const q = String(query ?? '').trim();
  if (!s.indexed) return { indexed: false, reason: s.reason, query: q, total: 0, results: [] };
  const max = Math.max(1, Math.min(200, Number(limit) || 10));
  if (!q) return { indexed: true, query: q, total: s.files.length, results: s.files.filter(f => !/^0x/i.test(f.name)).slice(0, max).map(f => ({ ...describe(f), match: 'listing' })) };
  const low = q.toLowerCase();
  const words = low.split(/[\s,]+/).filter(Boolean);
  const results = new Map();
  const add = (f, match, score, extra = {}) => {
    const old = results.get(f.file);
    if (!old) return void results.set(f.file, { ...describe(f), match, score, ...extra });
    if (score > old.score) { old.score = score; old.match = match; }
    if (extra.hits) old.hits = (old.hits || 0) + extra.hits;
    if (extra.via) old.via = [...new Set([...(old.via || []), ...extra.via])].slice(0, 5);
  };

  const wantHash = hashOf(q);
  if (wantHash && /^0x/i.test(q) && s.byHash.get(wantHash)) add(s.byHash.get(wantHash), 'name', 1000);
  for (const f of s.files) {
    const score = f.key === low ? 900 : f.key.startsWith(low) ? 700 : f.key.includes(low) ? 620 : words.length > 1 && words.every(w => f.key.includes(w)) ? 560 : 0;
    if (score) add(f, 'name', score - Math.min(60, f.key.length));
  }
  const notDecompiled = s.unread.filter(u => u.script.toLowerCase().includes(low)).slice(0, 5);

  const ix = await ensureIndex();
  const spread = (table, key, match, base, via) => {
    const list = table.get(key);
    for (let i = 0; i < list.length; i += 2) add(s.files[list[i]], match, base + Math.min(90, list[i + 1]), { hits: list[i + 1], via: [via] });
  };
  // Names and texts the scripts use. One that is the query itself counts most; then those that hold all its words.
  let nLit = 0;
  for (const text of ix.literals.keys()) {
    const whole = text === low;
    if (!whole && !words.every(w => text.includes(w))) continue;
    if (!whole && ++nLit > 400) break;
    spread(ix.literals, text, 'uses', whole ? 480 : 300, text);
  }
  // Natives whose name holds all the words ("anim scene" finds CREATE_ANIM_SCENE, TASK_ENTER_ANIM_SCENE...).
  const asName = nativeKey(q);
  let nNat = 0;
  for (const name of ix.natives.keys()) {
    const key = name.toLowerCase();
    const whole = nativeKey(name) === asName;
    if (!whole && !(words.every(w => w.length >= 3 && key.includes(w)))) continue;
    if (!whole && ++nNat > 60) break;
    spread(ix.natives, name, 'calls', whole ? 420 : 240, ix.ns[name] ? ix.ns[name] + '.' + name : name);
  }

  // The words themselves, anywhere in the text: as typed, in lower and upper case, and as the hash of the query.
  let partial = false, scanned = 0;
  if (content && results.size < max && q.length >= 3) {
    const forms = new Set([q, low, q.toUpperCase()]);
    if (!/\s/.test(q) && !/^0x/i.test(q)) forms.add(hex32(joaat(q)));
    const needles = [...forms].map(n => Buffer.from(n, 'utf8'));
    const t0 = Date.now();
    for (const f of s.files) {
      if (Date.now() - t0 > budgetMs) { partial = true; break; }
      scanned++;
      if (results.has(f.file)) continue;
      let buf;
      try { buf = bytesOf(f); } catch { continue; }
      let first = -1, hits = 0;
      for (const n of needles) for (let i = buf.indexOf(n); i >= 0 && hits < 99; i = buf.indexOf(n, i + n.length)) { hits++; if (first < 0 || i < first) first = i; }
      if (hits) {
        const at = lineAt(buf, first);
        add(f, 'text', 100 + Math.min(99, hits), { hits, line: at.line, snippet: at.text.slice(0, 240) });
        const r = results.get(f.file); r.line = at.line; r.snippet = at.text.slice(0, 240);
      }
      if (scanned % 16 === 0) await tick();
    }
  }
  const ranked = [...results.values()].sort((a, b) => b.score - a.score || (a.file < b.file ? -1 : 1));
  return { indexed: true, query: q, total: ranked.length, results: ranked.slice(0, max).map(({ score, ...r }) => r),
    ...(notDecompiled.length ? { listedButNotDecompiled: notDecompiled } : {}),
    ...(partial ? { partial: true, note: `the plain text of ${scanned} of ${s.files.length} scripts was searched in ${budgetMs} ms: pass a larger budgetMs` } : {}),
    ...(ranked.length ? {} : { reason: `no decompiled script has "${q}" in its name, the names and texts it uses, the natives it calls or its text. Names the decompiler has no text for stand as hashes: search the hash (0x...), or other words` }) };
}

// ---- reading one script -----------------------------------------------------------------------------------
function resolve(s, nameOrHash) {
  const raw = String(nameOrHash ?? '').trim();
  if (!raw) return { candidates: [] };
  const low = posix(raw).toLowerCase();
  const direct = s.byFile.get(low) || s.byFile.get(low + '.cs') || s.byKey.get(low) || s.byKey.get(nameOf(low));
  if (direct) return { f: direct };
  const h = /^(0x[0-9a-f]{1,8}|-?\d{4,})$/i.test(raw) ? hashOf(raw) : null;
  if (h && s.byHash.get(h)) return { f: s.byHash.get(h) };
  const part = s.files.filter(f => f.key.includes(low));
  if (part.length === 1) return { f: part[0] };
  return { candidates: part.slice(0, 12).map(f => f.name), unread: s.unread.find(u => u.script.toLowerCase() === low || (h && u.hash === h)) };
}

// One script's decompiled source: { indexed, found, script, hash, file, sizeBytes, functions, classes, readFrom,
// imports, totalLines, text, ... }.
//   no search: the code from `line` on (default: the first line after the decompiler's own header comment), at most
//              maxChars, cut at a line end; nextLine continues it. header: true keeps the header.
//   search:    only the lines that have it (plain text without case, or "/regex/flags"), each with `context` lines
//              around it and its line number in front ("123>" marks the match); matches counts all of them and
//              matchLines says where, so { line: N } reads on from one.
// nameOrHash: the script's name ("moteldancerphonecall"), its file, or the hash of its name ("0x010A7B89"). A name
// that fits several scripts gives { found: false, candidates }.
export async function getScriptSource(nameOrHash, { maxChars = 6000, search, line, context = 2, maxMatches = 40, header = false } = {}) {
  const s = load();
  if (!s.indexed) return { indexed: false, found: false, reason: s.reason, text: '' };
  const { f, candidates, unread } = resolve(s, nameOrHash);
  if (!f) return { indexed: true, found: false, text: '', ...(candidates && candidates.length ? { candidates } : {}),
    reason: unread ? `"${unread.script}" is listed in scripts.json and was not decompiled to a .cs file` : candidates && candidates.length ? `"${nameOrHash}" fits ${candidates.length} scripts: name one exactly` : `no decompiled script named "${nameOrHash}": searchScripts("${String(nameOrHash).slice(0, 40)}") finds scripts by words` };
  const cap = Math.max(200, Math.min(200000, Number(maxChars) || 6000));
  let text;
  try { text = bytesOf(f).toString('utf8'); } catch (e) { return { indexed: true, found: false, text: '', reason: `could not read ${f.file}: ${e.message}` }; }
  const rows = text.split(/\r?\n/);
  const imports = (f.imports || []).map(h => { const o = s.byHash.get(h); return o && o.name.toLowerCase() !== h.toLowerCase() ? `${o.name} (${h})` : h; });
  const head = { indexed: true, found: true, ...describe(f), ...(f.readFrom ? { readFrom: f.readFrom } : {}), ...(imports.length ? { imports } : {}), totalLines: rows.length };
  if (search !== undefined && search !== null && String(search) !== '') {
    let test;
    const re = /^\/(.+)\/([a-z]*)$/.exec(String(search));
    if (re) { try { const r = new RegExp(re[1], re[2].replace(/[gy]/g, '')); test = l => r.test(l); } catch (e) { return { ...head, text: '', matches: 0, reason: `not a regular expression: ${e.message}` }; } }
    else { const needle = String(search).toLowerCase(); test = l => l.toLowerCase().includes(needle); }
    const at = [];
    for (let i = 0; i < rows.length; i++) if (test(rows[i])) at.push(i);
    const parts = [];
    let used = 0, shown = 0, last = -1;
    for (const i of at.slice(0, Math.max(1, maxMatches))) {
      const from = Math.max(last + 1, i - context), to = Math.min(rows.length - 1, i + context);
      if (from > to) { shown++; continue; }  // inside the lines already shown
      const block = (from > last + 1 && parts.length ? '...\n' : '') + rows.slice(from, to + 1).map((l, k) => `${from + k + 1}${from + k === i || (from + k > i - context && test(l)) ? '>' : ':'} ${l.length > 400 ? l.slice(0, 400) + '...' : l}`).join('\n');
      if (used + block.length > cap && parts.length) break;
      parts.push(block.length > cap ? block.slice(0, cap) : block);
      used += block.length + 1;
      last = to;
      shown++;
    }
    return { ...head, search: String(search), matches: at.length, matchLines: at.slice(0, 60).map(i => i + 1), text: parts.join('\n'), truncated: shown < at.length,
      ...(at.length ? {} : { reason: `"${search}" is not in ${f.name}: searchScripts() looks across all scripts` }) };
  }
  // The decompiler opens every file with the same long comment on how to read its output: skipped unless asked for.
  let body = 0;
  while (body < rows.length && (/^\s*\/\//.test(rows[body]) || !rows[body].trim())) body++;
  if (body >= rows.length) body = 0;
  const fromLine = line !== undefined && line !== null ? Math.max(1, Math.min(rows.length, Math.trunc(Number(line)) || 1)) : header ? 1 : body + 1;
  let used = 0, end = fromLine - 1;
  while (end < rows.length && (used + rows[end].length + 1 <= cap || end === fromLine - 1)) { used += rows[end].length + 1; end++; }
  const out = rows.slice(fromLine - 1, end).join('\n');
  return { ...head, ...(body ? { headerLines: body } : {}), fromLine, toLine: end, text: out.length > cap ? out.slice(0, cap) : out, truncated: end < rows.length, ...(end < rows.length ? { nextLine: end + 1 } : {}) };
}
