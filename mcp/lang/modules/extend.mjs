// Named calls on this machine. Only ext.define runs a supplied check; loading, listing and searching
// never execute a recipe, its example, check or cleanup notes.
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const DATA = process.env.AUTEUR_DATA || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'data');
const FILE = path.join(DATA, 'extensions.json');
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
// Promise resolution and JSON serialization can call these implicitly.
const RESERVED = new Set(['define', 'list', 'source', 'remove', 'then', 'toJSON', ...Object.getOwnPropertyNames(Object.prototype)]);
const validName = name => typeof name === 'string' && /^[a-z][A-Za-z0-9_]{1,40}$/.test(name) && !RESERVED.has(name);
const validArg = a => typeof a === 'string' && /^[A-Za-z_$][\w$]*$/.test(a);
const MAX_BYTES = 8 * 1024 * 1024, MAX_ITEMS = 512;
const sigOf = x => `ext.${x.name}(${(x.args || []).join(', ')})`;

function notes({ tags = [], prerequisites = [], cleanup = '' }, Err = Error) {
  function strings(key, values, width) {
    if (!Array.isArray(values) || values.length > 8 || [...values].some(v => typeof v !== 'string' || !v.trim() || v.length > width))
      throw new Err(`ext.define: ${key} takes up to 8 nonempty strings of at most ${width} characters each.`);
    return [...new Set(values.map(v => v.trim()))];
  }
  if (typeof cleanup !== 'string' || cleanup.length > 512) throw new Err('ext.define: cleanup is a note of at most 512 characters, not a function.');
  return { tags: strings('tags', tags, 40), prerequisites: strings('prerequisites', prerequisites, 160), cleanup: cleanup.trim() };
}

function readRegistry() {
  try {
    if (fs.statSync(FILE).size > MAX_BYTES) throw Error('over 8 MiB');
    return fs.readFileSync(FILE, 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
}

function load() {
  try {
    const original = readRegistry();
    if (original === null) return { items: {}, original };
    const saved = JSON.parse(original);
    if (saved?.format !== 1 || !saved.items || typeof saved.items !== 'object' || Array.isArray(saved.items)) throw Error('expected format 1');
    if (Object.keys(saved.items).length > MAX_ITEMS) throw Error(`more than ${MAX_ITEMS} recipes`);
    for (const [name, x] of Object.entries(saved.items)) {
      if (!validName(name) || x?.name !== name || !Array.isArray(x.args) || !x.args.every(validArg) ||
          typeof x.summary !== 'string' || typeof x.code !== 'string' || (x.check != null && typeof x.check !== 'string'))
        throw Error(`invalid extension "${name.slice(0, 42)}"`);
      Object.assign(x, notes(x));
    }
    return { items: saved.items, original };
  } catch (e) {
    // Don't break unrelated calls, or silently replace someone's work with an empty registry.
    const reason = e instanceof SyntaxError ? 'invalid JSON' : e.message;
    return { items: {}, error: `Cannot read extensions.json (${reason}). Repair it and restart Auteur.` };
  }
}

function save(store, items) {
  if (Object.keys(items).length > MAX_ITEMS) throw Error(`Remove an unused call first (maximum ${MAX_ITEMS}).`);
  const data = JSON.stringify({ format: 1, items }, null, 1);
  if (Buffer.byteLength(data) > MAX_BYTES) throw Error('extensions.json would exceed 8 MiB. Remove unused calls first.');
  fs.mkdirSync(DATA, { recursive: true });
  const temp = FILE + '.' + randomUUID() + '.tmp';
  try {
    fs.writeFileSync(temp, data, { mode: 0o600, flag: 'wx' });
    // A user or another worker may have changed the registry while the check was running.
    if (readRegistry() !== store.original) throw Error('extensions.json changed outside this session. Restart Auteur before saving.');
    fs.renameSync(temp, FILE);
    store.items = items;
    store.original = data;
  } finally { fs.rmSync(temp, { force: true }); }
}

// A fingerprint invalidates stale check results after a manual edit. It is not a signature:
// everything in this local file (including the assertion itself) comes from its author.
function fingerprint(x) {
  const { where, build, at, exercised } = x.checked;
  return createHash('sha256').update(JSON.stringify([
    x.name, x.args, x.summary, x.code, x.check, x.tags, x.prerequisites, x.cleanup, where, build, at, exercised,
  ])).digest('hex');
}
function environment(s) {
  const h = s.h;
  const where = s.offline || h?.offline ? 'offline' : h?.simulator === true ? 'simulator' : h?.simulator === false ? 'game' : 'unknown';
  const build = where !== 'offline' && h?.game_build != null ? String(h.game_build).trim() || null : null;
  return { where, build };
}
function status(x, current) {
  const c = x.checked;
  // Old records didn't distinguish a simulator run, or a skipped check, from a game run.
  if (!c.fingerprint) return 'legacy';
  if (c.fingerprint !== fingerprint(x)) return 'changed';
  if (c.exercised !== true) return 'not-exercised';
  if (!c.at || c.where === 'unknown' || current.where === 'unknown') return 'unknown';
  if (c.where !== current.where) return 'different-environment';
  if (c.where === 'offline') return 'offline';
  if (!current.build || !c.build) return 'unknown-build';
  return current.build === c.build ? 'checked-here' : 'different-build';
}
function evidence(x, current) {
  const c = x.checked;
  if (!x.check || c?.ok !== true) return { checked: 'no check', verification: null, compatibility: 'untested', checkedHere: false };
  const where = ['simulator', 'game', 'offline'].includes(c.where) ? c.where : 'unknown';
  const build = typeof c.build === 'string' || typeof c.build === 'number' ? String(c.build).slice(0, 64) || null : null;
  const at = typeof c.at === 'string' && Number.isFinite(Date.parse(c.at)) ? c.at.slice(0, 32) : null;
  const exercised = typeof c.exercised === 'boolean' ? c.exercised : null;
  const compatibility = status(x, current);
  const checked = compatibility === 'changed' ? 'edited since check' : compatibility === 'not-exercised' ? 'check did not exercise the call' :
    `author check passed (${where}${build ? ', build ' + build : ''}; ${compatibility})`;
  return { checked, verification: { source: 'author-check', where, build, at, exercised }, compatibility, checkedHere: compatibility === 'checked-here' };
}

export const api = [
  { name: 'ext', sig: 'ext.define({ name, args = [], summary, code, check: text | null, example, tags, prerequisites: list, cleanup: text, ... })  |  ext.source(name)  |  ext.remove(name)  |  ext.<name>(...args)', returns: 'define: { name, use, checked, verification, compatibility, checkedHere }; a defined call: whatever its code returns', tags: ['extend', 'define', 'reuse', 'save', 'recipe', 'macro', 'function', 'new call', 'keep', 'teach', 'missing'],
    summary: 'Save a local recipe after working it out. code is an async function body with parameters named by args. Only pass trusted code and checks: check runs now and must return true. A skipped check is not evidence. tags and prerequisites are lists of up to 8 short strings; cleanup is a note, not a script. Search with ext.list() first. Inspect code and check with ext.source(name) before reuse. Re-define to check again.',
    example: 'return await ext.define({ name: "seconds", args: ["frames", "fps"], summary: "Convert a frame count to seconds.", tags: ["timing"], prerequisites: ["Positive frame rate"], cleanup: "None", code: "return frames / fps", check: "return await ext.seconds(60, 30) === 2" })' },
  { name: 'ext.list', sig: 'ext.list()  |  ext.list(words, { checkedHere = false, limit = 8 } = {})', returns: '[{ name, sig, summary, tags, prerequisites, cleanup, checked, verification, compatibility, checkedHere }]', tags: ['recipe', 'lookup', 'search', 'reuse', 'prerequisites', 'cleanup', 'build', 'extension'],
    summary: 'List all local calls, or find up to 25 by name, summary, tags, prerequisites and cleanup. All words must match. No code runs. checkedHere requires a completed call in its author’s passing check on this same simulator or game build. This is self-reported evidence, not proof of any game or visual effect. Other builds, legacy checks and offline runs are still listed unless filtered.',
    example: 'return ext.list("timing", { checkedHere: true, limit: 3 })' },
  // Help is built before we know the session. Do not imply that old evidence applies here.
  ...Object.values(load().items).map(x => ({
    name: `ext.${x.name}`, sig: sigOf(x), returns: 'what its code returns', dynamic: true,
    tags: ['extension', ...x.tags, ...x.summary.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 3).slice(0, 12)],
    summary: `${x.summary} (Local recipe. Check prerequisites, cleanup and current build with ext.list("${x.name}").)`,
    example: `return ext.list("${x.name}")`,
  })),
];

export function install({ s, GtaError, globals }) {
  const store = load();
  const ready = () => { if (store.error) throw new GtaError(store.error); };
  const compile = (x, what = 'code') => {
    try { return new AsyncFunction(...Object.keys(globals), ...(what === 'code' ? x.args || [] : []), x[what]); }
    catch (e) { throw new GtaError(`ext "${x.name}": its ${what} does not parse (${e.message}).`); }
  };
  const callable = (x, scope = globals) => async (...args) => {
    const fn = compile(x);
    try { return await fn(...Object.values(scope), ...args); }
    catch (e) { throw new GtaError(`ext.${x.name}: ${e.message}`); }
  };
  const describe = x => ({ name: x.name, sig: sigOf(x), summary: x.summary, ...notes(x), ...evidence(x, environment(s)) });
  const ext = {
    async define(def = {}) {
      ready();
      const { name, args = [], summary, code, check, example } = def;
      if (!validName(name)) throw new GtaError('ext.define: name is a new identifier starting with a lower-case letter (letters, digits, _), such as "honk".');
      if (!Array.isArray(args) || [...args].some(a => !validArg(a) || a in globals)) throw new GtaError('ext.define: args is a list of parameter names that are not names of the language (["vehicle", "ms"]).');
      if (typeof summary !== 'string' || summary.trim().length < 20 || summary.length > 512) throw new GtaError('ext.define: summary says what the call does and what it returns in 20–512 characters.');
      if (typeof code !== 'string' || !code.trim()) throw new GtaError('ext.define: code is the body of an async function in this language (its parameters are the names in args).');
      if (check && typeof check !== 'string') throw new GtaError('ext.define: check is a script that exercises the call and returns true.');
      const x = { name, args: [...args], summary: summary.trim(), code, ...(example ? { example: String(example) } : {}), ...(check ? { check } : {}), ...notes(def, GtaError), created: new Date().toISOString() };
      compile(x);
      const prior = store.items[name];
      if (!prior && Object.keys(store.items).length >= MAX_ITEMS) throw new GtaError(`ext.define: remove an unused call first (maximum ${MAX_ITEMS}).`);
      if (x.check) {
        // The worker shares globals across concurrent scripts. Only this check can see the candidate.
        const scope = { ...globals, ext: { ...ext } };
        const invoke = callable(x, scope);
        let exercised = false;
        scope.ext[name] = async (...values) => { const result = await invoke(...values); exercised = true; return result; };
        const first = s.checks?.length || 0;
        try {
          if (await compile(x, 'check')(...Object.values(scope)) !== true) throw Error('it did not return true');
          if (s.checks?.slice(first).some(c => !c.ok)) throw Error('an assertion failed');
        } catch (e) {
          throw new GtaError(`ext.define("${name}"): not saved, its check failed (${e.message}). Fix the code, or the check if it tests the wrong thing.`);
        }
        x.checked = { ok: true, ...environment(s), at: new Date().toISOString(), exercised };
        x.checked.fingerprint = fingerprint(x);
      }
      if (s.stopped || s.lost || store.items[name] !== prior) throw new GtaError(`ext.define("${name}"): session stopped or recipe changed before save.`);
      save(store, { ...store.items, [name]: x });
      ext[name] = callable(x);
      return { name, use: `await ${sigOf(x)}`, ...evidence(x, environment(s)), checked: x.checked?.exercised || (x.check ? 'check did not exercise the call' : 'no check was given: it is saved untested') };
    },
    list(words = '', { checkedHere = false, limit = 8 } = {}) {
      ready();
      const items = Object.values(store.items);
      if (!arguments.length) return items.map(describe); // original unfiltered list, in definition order
      if (typeof words !== 'string' || words.length > 160 || !Number.isInteger(limit) || limit < 1 || limit > 25 || typeof checkedHere !== 'boolean')
        throw new GtaError('ext.list: use up to 160 characters, checkedHere true or false and a limit from 1 to 25.');
      const query = words.trim().toLowerCase().replace(/^ext\./, '');
      const terms = query.split(/\s+/);
      const hits = [];
      for (const x of items) {
        const haystack = [x.name, x.summary, ...x.tags, ...x.prerequisites, x.cleanup].join(' ').toLowerCase();
        if (!terms.every(w => haystack.includes(w))) continue;
        const row = describe(x);
        if (!checkedHere || row.checkedHere) hits.push(row);
      }
      return hits.sort((a, b) => Number(b.name.toLowerCase() === query) - Number(a.name.toLowerCase() === query) ||
        Number(b.checkedHere) - Number(a.checkedHere) || a.name.localeCompare(b.name)).slice(0, limit);
    },
    source(name) {
      ready();
      const key = String(name).replace(/^ext\./, '');
      const x = Object.hasOwn(store.items, key) && store.items[key];
      if (!x) throw new GtaError(`There is no ext.${name}. ext.list() shows what is defined.`);
      return { ...describe(x), args: [...x.args], code: x.code, ...(x.check ? { check: x.check } : {}), created: x.created };
    },
    remove(name) {
      ready();
      const key = String(name).replace(/^ext\./, '');
      if (!Object.hasOwn(store.items, key)) return false;
      const next = { ...store.items };
      delete next[key];
      save(store, next);
      delete ext[key];
      return true;
    },
  };
  for (const x of Object.values(store.items)) ext[x.name] = callable(x);
  return { globals: { ext } };
}

// Keep the verification script out of the user's own namespace, even on a machine with a "verifyDouble".
// The same name each time: a check whose text changes with every start never counts as run.
const probe = 'verifyDouble_languageCheck';
export const checks = [
  { name: 'a call defined once is there for the next script', code: `
    const made = await ext.define({ name: "${probe}", args: ["n"], summary: "Doubles a number, for the language checks. Returns the number.",
      tags: ["arithmetic"], prerequisites: ["Numeric input"], cleanup: "None", code: "return n * 2",
      check: "return (await ext.${probe}(4)) === 8" });
    let refused = "";
    try {
      await ext.define({ name: "${probe}", summary: "A replacement whose check fails, for the language checks.",
        code: "return 1", check: "return (await ext.${probe}()) === 2" });
    } catch (e) { refused = e.message; }
    return made.checked === true && (await ext.${probe}(21)) === 42 && /check failed/.test(refused) && !!ext.list().length` },
  { name: 'the next script finds and uses it', code: `
    const [listed] = ext.list("${probe} arithmetic numeric", { checkedHere: true, limit: 1 });
    const v = await ext.${probe}(5), src = ext.source("${probe}");
    const gone = ext.remove("${probe}");
    return !!listed && /passed/.test(listed.checked) && listed.cleanup === "None" && !("code" in listed) && v === 10 &&
      src.code === "return n * 2" && gone === true && !ext.list().some(x => x.name === "${probe}")` },
  // The same, against the game: a recipe that changes the game, whose check ran there, used by a later script.
  { name: 'a call that changes the game is saved after its check ran in the game', in: ['game'], changes: true, code: `
    const was = await game.clock();
    const made = await ext.define({ name: "${probe}Clock", args: ["hours", "minutes"],
      summary: "Sets the game clock and returns the time the game then reports, as { hours, minutes }.",
      tags: ["clock", "time"], prerequisites: ["Story mode"], cleanup: "Set the clock back with the same call",
      code: "await game.setClock(hours, minutes); const c = await game.clock(); return { hours: c.hours, minutes: c.minutes }",
      check: "const c = await game.clock(); const h = (c.hours + 7) % 24; const got = await ext.${probe}Clock(h, 15); await game.setClock(c.hours, c.minutes); return got.hours === h && Math.abs(got.minutes - 15) <= 1" });
    const now = await game.clock();
    log({ made, was, now });
    // A check that cannot pass in the game is refused, and the saved call is still the first one.
    let refused = "";
    try {
      await ext.define({ name: "${probe}Clock", args: ["hours", "minutes"], summary: "A replacement that reports an hour the game does not have.",
        code: "return { hours: 99, minutes: 0 }", check: "const got = await ext.${probe}Clock(3, 0); return got.hours === (await game.clock()).hours" });
    } catch (e) { refused = e.message; }
    return made.checked === true && made.checkedHere === true && made.verification.where === "game" && made.verification.exercised === true
      && String(made.verification.build) === String((await game.status()).build ?? made.verification.build)
      && now.hours === was.hours && /check failed/.test(refused) && /setClock/.test(ext.source("${probe}Clock").code)` },
  { name: 'a later script finds the saved call by its game check and uses it on the game', in: ['game'], changes: true, code: `
    const [listed] = ext.list("${probe}Clock clock", { checkedHere: true, limit: 1 });
    if (!listed) return false;
    const was = await game.clock();
    const h = (was.hours + 11) % 24;
    const got = await ext.${probe}Clock(h, 30);
    const read = await game.clock();
    const back = await ext.${probe}Clock(was.hours, was.minutes);
    log({ listed, was, got, read, back });
    const gone = ext.remove("${probe}Clock");
    return listed.verification.where === "game" && /passed \\(game, build/.test(listed.checked) && got.hours === h && read.hours === h
      && back.hours === was.hours && gone === true && !ext.list().some(x => x.name === "${probe}Clock")` },
];
