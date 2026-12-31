// Which calls of the language the offline tests really make. Loaded in front of a test file (node --import), it stands
// between the test and mcp/lang/modules/*.mjs: what install() hands out is wrapped, so that a call which returned without
// an error is written down under its name in the language. Nothing is taken from the text of a test.
//
//   AUTEUR_CALLS=<folder> node --import ./tools/lib/record-calls.mjs --test …
//
// Each test file runs in a process of its own and leaves one JSON file in that folder: { test, passed, calls }. Many tests
// make their calls through a server they start, or in a worker thread. Those load this file as well (NODE_OPTIONS, set below
// for the test's children) and write each call into a part of their own as it returns, because a server is ended and not
// asked to leave; the test puts the parts together when it ends. Whether all of it counts is the test's own result.
import { registerHooks } from 'node:module';
import { isMainThread, threadId } from 'node:worker_threads';
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const dir = process.env.AUTEUR_CALLS, of = process.env.AUTEUR_CALLS_TEST, itself = !of && isMainThread;
const test = of || (process.argv[1] && /\.test\.mjs$/.test(process.argv[1]) ? path.resolve(process.argv[1]) : null);
const LOADED = Symbol.for('auteur.recording');
if (dir && test && !globalThis[LOADED]) {
  globalThis[LOADED] = true;
  const parts = path.join(dir, 'parts'), mine = `${path.basename(test)}.${process.pid}.${threadId}.txt`;
  fs.mkdirSync(parts, { recursive: true });
  if (itself) {
    process.env.AUTEUR_CALLS_TEST = test;
    process.env.NODE_OPTIONS = `${process.env.NODE_OPTIONS || ''} --import ${pathToFileURL(import.meta.filename).href}`.trim();
  }
  const calls = new Map(), began = Date.now();   // name -> the module file it came from
  const told = Symbol.for('auteur.recorded');
  // What a call hands out may have methods of its own (a Venue, a Rope): its class is wrapped once, under the class's name.
  const classes = new WeakSet();
  const handed = (v, file) => {
    if (!v || typeof v !== 'object') return;
    const proto = Object.getPrototypeOf(v), name = proto?.constructor?.name;
    if (!name || !/^[A-Z]/.test(name) || classes.has(proto) || globalThis[name] || proto === Object.prototype) return;
    classes.add(proto);
    for (const [k, d] of Object.entries(Object.getOwnPropertyDescriptors(proto))) if (k !== 'constructor' && typeof d.value === 'function' && d.configurable) Object.defineProperty(proto, k, { ...d, value: wrap(d.value, `${name}.${k}`, file) });
  };
  // The language reads a call's parameter list from its text (mcp/lang/options.mjs) and refuses by it what the call does not
  // take. A wrapped call therefore still shows its own text; otherwise a recorded test would run without those rules.
  const own = new WeakMap(), text = Function.prototype.toString;
  Object.defineProperty(Function.prototype, 'toString', { configurable: true, writable: true, value: function toString() { return Reflect.apply(text, own.get(this) ?? this, []); } });
  const wrap = (fn, name, file) => {
    if (typeof fn !== 'function' || fn[told] || /^class\b/.test(Function.prototype.toString.call(fn))) return fn;
    const w = function (...a) {
      globalThis[Symbol.for('auteur.called')]?.(fn, this, a, name);  // tools/lib/judge-calls.mjs
      const r = Reflect.apply(fn, this, a), good = v => { handed(v, file); if (!calls.has(name)) { calls.set(name, file); if (!itself) try { fs.appendFileSync(path.join(parts, mine), `${name}\t${file}\n`); } catch { /* a record is no reason to fail a call */ } } return v; };
      return r instanceof Promise ? r.then(good) : good(r);
    };
    own.set(w, fn);
    Object.defineProperty(w, told, { value: true });
    return Object.defineProperties(w, Object.fromEntries(Object.entries(Object.getOwnPropertyDescriptors(fn)).filter(([k]) => ['name', 'length'].includes(k) || !(k in w))));
  };
  const members = (obj, name, file, deep) => {
    if (!obj || typeof obj !== 'object') return obj;
    // A frozen set of calls stays as it is; the language is handed a copy with the same members.
    if (Object.isFrozen(obj)) obj = Object.create(Object.getPrototypeOf(obj), Object.fromEntries(Object.entries(Object.getOwnPropertyDescriptors(obj)).map(([k, d]) => [k, { ...d, configurable: true, ...('value' in d ? { writable: true } : {}) }])));
    for (const [k, d] of Object.entries(Object.getOwnPropertyDescriptors(obj))) {
      if (!('value' in d) || !d.configurable) continue;
      if (typeof d.value === 'function') Object.defineProperty(obj, k, { ...d, value: wrap(d.value, `${name}.${k}`, file) });
      else if (deep && d.value && Object.getPrototypeOf(d.value) === Object.prototype) Object.defineProperty(obj, k, { ...d, value: members(d.value, `${name}.${k}`, file, false) });
    }
    return obj;
  };
  globalThis[told] = (out, file) => {
    if (!out) return out;
    const all = (set, f) => set && Object.fromEntries(Object.entries(set).map(([name, v]) => [name, f(v, name)]));
    return { ...out, ...(out.globals ? { globals: all(out.globals, (v, name) => (typeof v === 'function' ? wrap(v, name, file) : members(v, name, file, true))) } : {}),
      ...(out.into ? { into: all(out.into, (v, name) => members(v, name, file, true)) } : {}) };
  };
  registerHooks({ load(url, context, next) {
    const r = next(url, context);
    const m = /\/mcp\/lang\/modules\/([\w-]+\.mjs)$/.exec(url);
    if (!m || r.format !== 'module') return r;
    // install becomes a function that calls the module's own and hands on what it gave, wrapped.
    const text = String(r.source), had = text.replace(/^export (async )?function install\(/m, '$1function __install(').replace(/^export const install *=/m, 'const __install =');
    if (had === text) return r;
    return { ...r, source: had + `\nexport function install(...a) { const out = __install(...a), told = globalThis[Symbol.for('auteur.recorded')]; return out instanceof Promise ? out.then(o => told(o, '${m[1]}')) : told(out, '${m[1]}'); }\n` };
  } });
  if (itself) process.on('exit', code => {
    for (const f of fs.readdirSync(parts).filter(f => f.startsWith(path.basename(test) + '.'))) {
      for (const l of fs.readFileSync(path.join(parts, f), 'utf8').split('\n').filter(Boolean)) { const [name, file] = l.split('\t'); if (file && !calls.has(name)) calls.set(name, file); }
      try { fs.rmSync(path.join(parts, f)); } catch { /* its server is still ending */ }
    }
    const passed = !code && !process.exitCode, sha = f => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex').slice(0, 16);
    const mods = path.join(import.meta.dirname, '..', '..', 'mcp', 'lang', 'modules');
    const files = Object.fromEntries([...new Set(calls.values())].map(f => [f, sha(path.join(mods, f))]));
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, path.basename(test) + '.json'), JSON.stringify({ test: path.basename(test), sha: sha(test), passed, ms: Date.now() - began, files, calls: Object.fromEntries([...calls].sort()) }));
  });
}
