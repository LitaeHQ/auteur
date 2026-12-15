// Extensions: calls an agent adds to the language itself.
//
// When the language lacks something, an agent works it out once (from the game's own scripts, a hook, a few tries)
// and until now threw it away: the next request started from nothing. ext.define keeps the working sequence as a
// named call with a description and a check, on this machine, so the next script (and the next agent) just uses it.
// An extension is a script of the language with arguments: it can do nothing a script could not.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DATA = process.env.AUTEUR_DATA || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'data');
const FILE = path.join(DATA, 'extensions.json');
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
const RESERVED = new Set(['define', 'list', 'source', 'remove']);

function load() {
  try {
    const saved = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    return saved && saved.format === 1 && saved.items && typeof saved.items === 'object' ? saved : { format: 1, items: {} };
  } catch { return { format: 1, items: {} }; }
}
function save(store) {
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(store, null, 1));
}
const sigOf = x => `ext.${x.name}(${(x.args || []).join(', ')})`;

export const api = [
  { name: 'ext', sig: 'ext.define({ name, args = [], summary, code, check, example })  |  ext.list()  |  ext.source(name)  |  ext.remove(name)  |  ext.<name>(...args)', returns: 'define: { name, use, checked }; list: [{ name, sig, summary, checked }]; a defined call: whatever its code returns', tags: ['extend', 'define', 'reuse', 'save', 'recipe', 'macro', 'function', 'new call', 'keep', 'teach', 'missing'],
    summary: 'Add a call to the language when it lacks one, and keep it. After working something out (which natives, in what order, with what arguments), ext.define saves it as ext.<name>(...) for every later script on this machine: code is the body of an async function in this language whose parameters are the names in args; summary says what it does and what it returns, in a sentence someone else can act on; check is a script that uses the new call and returns true when it worked (it runs once now, and define refuses a call whose check fails, so what is saved has worked at least once in this game build). ext.list() shows what exists; look there before working something out again. An extension can do nothing a script could not.',
    example: 'await ext.define({ name: "honk", args: ["vehicle", "ms"], summary: "Sounds a vehicle\'s horn for ms milliseconds. Returns { honked: true }.", code: "await vehicle.$.START_VEHICLE_HORN(ms, 0, false); return { honked: true }", check: "const car = await me.vehicle(); if (!car) return true; return (await ext.honk(car, 300)).honked" }); return await ext.list()' },
  // What was defined on this machine reads like any other call (help finds it by its summary).
  ...Object.values(load().items).map(x => ({
    name: `ext.${x.name}`, sig: sigOf(x), returns: 'what its code returns', dynamic: true,
    tags: ['extension', ...String(x.summary || '').toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 3).slice(0, 12)],
    summary: `${x.summary} (Defined on this machine ${String(x.created).slice(0, 10)}; ${x.checked && x.checked.ok ? `its check passed on game build ${x.checked.build}` : 'it has no check'}. ext.source("${x.name}") shows its code.)`,
    example: x.example || `await ${sigOf(x)}`,
  })),
];

export function install(ctx) {
  const { s, GtaError, globals } = ctx;
  const store = load();
  const compile = (x, what = 'code') => {
    try { return new AsyncFunction(...Object.keys(globals), ...(what === 'code' ? x.args || [] : []), x[what]); }
    catch (e) { throw new GtaError(`ext "${x.name}": its ${what} does not parse (${e.message}).`); }
  };
  const callable = x => async (...args) => {
    const fn = compile(x);
    try { return await fn(...Object.values(globals), ...args); }
    catch (e) { throw new GtaError(`ext.${x.name}: ${e.message}`); }
  };
  const ext = {
    async define(def = {}) {
      const { name, args = [], summary, code, check, example } = def;
      if (typeof name !== 'string' || !/^[a-z][A-Za-z0-9_]{1,40}$/.test(name) || RESERVED.has(name)) throw new GtaError('ext.define: name is a new identifier starting with a lower-case letter (letters, digits, _), such as "honk".');
      if (!Array.isArray(args) || args.some(a => typeof a !== 'string' || !/^[A-Za-z_$][\w$]*$/.test(a) || a in globals)) throw new GtaError('ext.define: args is a list of parameter names that are not names of the language (["vehicle", "ms"]).');
      if (typeof summary !== 'string' || summary.trim().length < 20) throw new GtaError('ext.define: summary says what the call does and what it returns, in a sentence another agent can act on.');
      if (typeof code !== 'string' || !code.trim()) throw new GtaError('ext.define: code is the body of an async function in this language (its parameters are the names in args).');
      const x = { name, args, summary: summary.trim(), code, ...(example ? { example: String(example) } : {}), ...(check ? { check: String(check) } : {}), created: new Date().toISOString() };
      compile(x);
      const fn = callable(x);
      const had = ext[name];
      ext[name] = fn;  // the check uses the call it is checking
      if (x.check) {
        let passed, why = '';
        try { passed = (await compile(x, 'check')(...Object.values(globals))) === true; if (!passed) why = 'it did not return true'; }
        catch (e) { passed = false; why = e.message; }
        if (!passed) {
          if (had) ext[name] = had; else delete ext[name];
          throw new GtaError(`ext.define("${name}"): not saved, its check failed (${why}). Fix the code, or the check if it tests the wrong thing.`);
        }
        x.checked = { ok: true, build: s.h && s.h.game_build, at: x.created };
      }
      store.items[name] = x;
      save(store);
      return { name, use: `await ${sigOf(x)}`, checked: x.checked ? true : 'no check was given: it is saved untested' };
    },
    list() { return Object.values(store.items).map(x => ({ name: x.name, sig: sigOf(x), summary: x.summary, checked: x.checked ? `passed on build ${x.checked.build}` : 'no check' })); },
    source(name) {
      const x = store.items[String(name).replace(/^ext\./, '')];
      if (!x) throw new GtaError(`There is no ext.${name}. ext.list() shows what is defined.`);
      return { name: x.name, args: x.args, summary: x.summary, code: x.code, ...(x.check ? { check: x.check } : {}), created: x.created };
    },
    remove(name) {
      const key = String(name).replace(/^ext\./, '');
      if (!store.items[key]) return false;
      delete store.items[key];
      delete ext[key];
      save(store);
      return true;
    },
  };
  for (const x of Object.values(store.items)) ext[x.name] = callable(x);
  return { globals: { ext } };
}

export const checks = [
  { name: 'a call defined once is there for the next script', code: 'await ext.remove("verifyDouble"); const made = await ext.define({ name: "verifyDouble", args: ["n"], summary: "Doubles a number, for the language checks. Returns the number.", code: "return n * 2", check: "return (await ext.verifyDouble(4)) === 8" }); let refused = ""; try { await ext.define({ name: "verifyBroken", args: [], summary: "A call whose check fails, for the language checks.", code: "return 1", check: "return (await ext.verifyBroken()) === 2" }) } catch (e) { refused = e.message } return made.checked === true && (await ext.verifyDouble(21)) === 42 && /check failed/.test(refused) && !ext.list().some(x => x.name === "verifyBroken")' },
  { name: 'the next script finds and uses it', code: 'const listed = ext.list().find(x => x.name === "verifyDouble"); const v = await ext.verifyDouble(5); const src = ext.source("verifyDouble"); const gone = ext.remove("verifyDouble"); return !!listed && /passed/.test(listed.checked) && v === 10 && src.code === "return n * 2" && gone === true && !ext.list().some(x => x.name === "verifyDouble")' },
];
