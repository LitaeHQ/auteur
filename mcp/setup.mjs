// Auteur MCP - how this user starts the game, and what agents wrote down about their launcher. Auteur keeps it and says it;
// asking the user, starting the game and changing settings is the agent's work, with its own tools. So nothing in here
// knows a launcher: which of them Auteur can start a game of its own with stands in tools/launchers.json. It lives in auteur.setup.json beside auteur.local.json (both git-ignored). It is a file of its own
// because tools/sync.ps1 writes the other one whole, without a lock.
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { whose } from './pipes.mjs';
import { QUESTION, brief, checked, lines as wishes, saved as savedPreferences, table } from './preferences.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
// AUTEUR_SETUP names another folder for both files. Read at each call: a test changes it.
const file = name => path.join(process.env.AUTEUR_SETUP || ROOT, name);
export const setupFile = () => file('auteur.setup.json');
const LIMITS = { name: 60, location: 1000, start: 4000, own: 4000, preferences: 4000, version: 100, crashLog: 1000, title: 100, text: 8000, files: 12, notes: 200 };
const MAX_BYTES = 8 << 20;
const pause = ms => new Promise(r => setTimeout(r, ms));
const same = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
const day = at => String(at || '').slice(0, 10);

// %APPDATA%\x as people write it, and a path relative to the setup's location.
export function fullPath(p, base) {
  const out = String(p).trim().replace(/^"(.*)"$/, '$1').replace(/%([^%]+)%/g, (all, k) => process.env[k] ?? all);
  return path.isAbsolute(out) || !base ? out : path.join(baseDir(base), out);
}
const stat = p => { try { return fs.statSync(p); } catch { return null; } };
const baseDir = location => { const p = fullPath(location); return stat(p)?.isFile() ? path.dirname(p) : p; };

// auteur.local.json as an object; {} when it is not there or cannot be read.
export function localSettings() {
  try { const v = JSON.parse(fs.readFileSync(file('auteur.local.json'), 'utf8').replace(/^\uFEFF/, '')); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
}

// Why that file cannot be read, when it is there: its settings then count as not given, and nobody would know.
export function localProblem() {
  let raw; try { raw = fs.readFileSync(file('auteur.local.json'), 'utf8'); } catch (e) { return e.code === 'ENOENT' ? null : `auteur.local.json cannot be read (${e.code}).`; }
  try { JSON.parse(raw.replace(/^\uFEFF/, '')); return null; } catch { return `auteur.local.json is not valid JSON (${file('auteur.local.json')}).`; }
}

// ---- the store -----------------------------------------------------------------------------------------------
function parse(raw) {
  const v = JSON.parse(raw.replace(/^\uFEFF/, ''));
  if (v?.format !== 1 || !Array.isArray(v.setups)) throw Error('it is not a setup file of format 1');
  for (const s of v.setups) {
    if (typeof s?.name !== 'string' || !Array.isArray(s.notes) || s.notes.some(n => typeof n?.title !== 'string' || typeof n.text !== 'string')) throw Error('a setup in it has no name, or notes without a title and text');
    for (const k of ['location', 'start', 'preferences', 'version', 'crashLog']) if (s[k] != null && typeof s[k] !== 'string') throw Error(`"${k}" of the setup "${s.name}" is not text`);
    if (s.own != null && s.own !== false && typeof s.own !== 'string') throw Error(`"own" of the setup "${s.name}" is not text or false`);
    if (s.files != null && (!Array.isArray(s.files) || s.files.some(f => typeof f !== 'string'))) throw Error(`"files" of the setup "${s.name}" is not a list of paths`);
  }
  return v;
}
function readRaw() {
  // Another process may be putting its version in place at this moment: Windows then refuses for a few milliseconds.
  for (let i = 0; ; i++) {
    try {
      if (fs.statSync(setupFile()).size > MAX_BYTES) throw Error('it is over 8 MiB');
      return fs.readFileSync(setupFile(), 'utf8');
    } catch (e) {
      if (e.code === 'ENOENT') return null;
      if (i >= 20 || !['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
    }
  }
}
// { setups, default, problem }. A file that cannot be read is a problem to tell, never an empty store.
export function readStore() {
  let raw = null;
  try { raw = readRaw(); return { ...(raw === null ? { format: 1, setups: [] } : parse(raw)), problem: null }; }
  catch (e) {
    return { format: 1, setups: [], problem: `${setupFile()} cannot be read (${e instanceof SyntaxError ? 'not valid JSON' : e.message}). It is kept exactly as it is, and nothing can be saved until it is repaired. It may hold the user's setup and notes: look at it, repair it, or move it aside (do not delete it).` };
  }
}

const alive = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
// One writer at a time, over all processes: a file only one of them can make. A lock whose owner is gone is taken away.
async function locked(work) {
  const lock = setupFile() + '.lock', mine = `${process.pid} ${randomUUID()}`, until = Date.now() + 10000;
  const held = () => { try { return fs.readFileSync(lock, 'utf8'); } catch { return null; } };
  fs.mkdirSync(path.dirname(lock), { recursive: true });
  for (;;) {
    try { fs.writeFileSync(lock, mine, { flag: 'wx' }); break; }
    catch (e) { if (!['EEXIST', 'EPERM', 'EACCES', 'EBUSY'].includes(e.code) || Date.now() > until) throw Error(`The setup file is locked (${lock}: ${e.code}), so nothing was saved. Try again.`); }
    // Empty: its owner is writing its name right now, unless it stays that way.
    const owner = held(), age = Date.now() - (stat(lock)?.mtimeMs ?? Date.now());
    if (owner !== null && (owner ? !alive(parseInt(owner, 10)) : age > 3000)) {
      const old = `${lock}.${randomUUID()}`;
      // Only one of those that see it at once can rename it. Was it a new owner's by then, it is given back.
      try { fs.renameSync(lock, old); if (fs.readFileSync(old, 'utf8') !== owner) fs.linkSync(old, lock); } catch { /* somebody else did */ }
      fs.rmSync(old, { force: true });
    }
    await pause(5 + Math.random() * 20);
  }
  try { return await work(() => held() === mine); }
  finally { if (held() === mine) fs.rmSync(lock, { force: true }); }
}

// Reads the store again under the lock, lets `change` edit it, and puts the new file in place in one step.
async function update(change) {
  return await locked(async mineStill => {
    const raw = readRaw();
    let store;
    try { store = raw === null ? { format: 1, setups: [] } : parse(raw); } catch { throw Error(readStore().problem); }
    const answer = change(store);
    const data = JSON.stringify(store, null, 1) + '\n';
    if (Buffer.byteLength(data) > MAX_BYTES) throw Error('The setup file would be over 8 MiB: forget notes that are not needed any more first.');
    const temp = `${setupFile()}.${randomUUID()}.tmp`;
    try {
      fs.writeFileSync(temp, data, { mode: 0o600, flag: 'wx' });
      // An editor knows nothing of the lock.
      if (!mineStill() || readRaw() !== raw) throw Error('The setup file was changed by somebody else at the same moment, so nothing was saved. Try again.');
      for (let i = 0; ; i++) {
        try { fs.renameSync(temp, setupFile()); break; }
        catch (e) { if (i >= 40 || !['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) throw e; await pause(10); }  // open in a reader
      }
    } finally { fs.rmSync(temp, { force: true }); }
    return answer;
  });
}

// ---- what the user prefers (preferences.mjs) ------------------------------------------------------------------
export const preferences = () => savedPreferences(readStore()).values;
export const preferencesLine = () => brief(preferences());
export async function savePreferences(given) {
  if (given === undefined) {
    const store = readStore(), { values, wrong } = savedPreferences(store);
    if (store.problem) throw Error(store.problem);
    return { preferences: table(values), asked: wasAsked(store), ...(wrong.length ? { ignored: `not a value it can have: ${wrong.join(', ')}` } : {}) };
  }
  checked(given);
  if (!Object.keys(given).length) throw Error('setup.prefer: nothing to save. setup.prefer() without anything lists what there is.');
  return await update(store => {
    store.prefers = { ...store.prefers };
    for (const [k, v] of Object.entries(given)) if (v === null) delete store.prefers[k]; else store.prefers[k] = v;
    return { saved: given, preferences: savedPreferences(store).values, note: 'Every session from now on follows this. window and sound count from the next start of the game.' };
  });
}
// The question is handed out once, over all sessions: whoever makes this file first shows it. It is made before the user
// answers, because an agent that gets no answer says nothing more about it. Somebody who already said what they want in
// words is not asked either.
const askedFile = () => setupFile() + '.asked';
const wasAsked = store => !!store.prefers || store.setups.some(s => s.preferences) || !!stat(askedFile());
export function questionOnce() {
  const store = readStore();
  if (store.problem || wasAsked(store)) return null;
  // Where it cannot be remembered it is not asked: it would come back every time.
  try { fs.writeFileSync(askedFile(), new Date().toISOString() + '\n', { flag: 'wx' }); return QUESTION; } catch { return null; }
}

// ---- has the launcher changed since? -------------------------------------------------------------------------
// The files the agent named, else the programs in the setup's folder. A small file (a version file) counts by what is in
// it, a large one by size and time.
function mark(p) {
  const st = stat(p);
  if (!st?.isFile()) return 'gone';
  try { if (st.size <= 65536) return createHash('sha256').update(fs.readFileSync(p)).digest('hex').slice(0, 16); } catch { /* by size and time then */ }
  return `${st.size}:${Math.round(st.mtimeMs)}`;
}
function fingerprint(s) {
  let list = (s.files || []).map(f => fullPath(f, s.location));
  if (!list.length && s.location) {
    const at = fullPath(s.location);
    if (stat(at)?.isFile()) list = [at];
    else try { list = fs.readdirSync(at).filter(f => /\.exe$/i.test(f)).sort().slice(0, 8).map(f => path.join(at, f)); } catch { /* not there now */ }
  }
  return Object.fromEntries(list.map(p => [p, mark(p)]));
}
const changedFiles = seen => Object.entries(seen || {}).filter(([p, was]) => mark(p) !== was).map(([p]) => path.basename(p));
function outdated(note, s) {
  const files = changedFiles(note.seen);
  if (files.length) return `may be outdated: check it again (changed since it was written: ${files.slice(0, 3).join(', ')}${files.length > 3 ? ` and ${files.length - 3} more` : ''})`;
  if (note.version && s.version && note.version !== s.version) return `may be outdated: check it again (seen on version ${note.version}, now ${s.version})`;
  return null;
}
const noteOut = (n, s) => { const o = outdated(n, s); return { title: n.title, text: n.text, date: day(n.at), ...(n.version ? { version: n.version } : {}), ...(o ? { outdated: o } : {}) }; };

// ---- a game of Auteur's own ---------------------------------------------------------------------------------
// One with settings, saves, mods and caches of its own, so that a film changes nothing of the user's. { state, start, stop, ... }:
// "ready" when a command is known, from tools/launchers.json or saved by an agent (setup.save({ own })); "none" when an agent
// found that this launcher cannot do it (own: false); "unknown" when nobody looked yet.
const LAUNCHERS = path.join(ROOT, 'tools', 'launchers.json');
function ownGame(setup, location, prefers) {
  if (setup?.own === false) return { state: 'none' };
  if (setup?.own) return { state: 'ready', start: setup.own };
  let list = []; try { list = JSON.parse(fs.readFileSync(LAUNCHERS, 'utf8')).launchers; } catch { /* a folder without it: an agent finds out */ }
  const at = location && baseDir(location), l = at && list.find(x => x.programs.every(p => stat(path.join(at, p))?.isFile()));
  if (!l) return { state: 'unknown' };
  const added = Object.entries(l.prefer).map(([k, by]) => by[prefers[k]]).filter(Boolean);
  return { state: 'ready', start: [l.start, ...added].join(' '), stop: l.stop, in: ROOT, beside: l.beside, watch: added.length ? null : l.watch, set: l.set, facts: l.facts };
}
const OWN_PIPE = 'AUTEUR_PIPE=\\\\.\\pipe\\auteur-own';
const FIND_OWN = `Look whether the launcher can start a second game with folders of its own for settings, saves, mods and caches (its --help, its readme), and change nothing while you look. If it can: setup.save({ own: "<the command>" }), with ${OWN_PIPE} in the environment of what it starts. If not: setup.save({ own: false }).`;
const noAsk = k => k.prefers?.ask === 'never';

// What an agent does when the work needs something the running game does not have and only a restart can change. why is one
// sentence: "Generated frames are on, and they spoil a recording." h: whose the running game is (pipes.mjs).
export function otherGame(why, pipe) {
  const k = known(), o = k.own ?? { state: 'unknown' }, set = o.set ? ` (${o.set} at its end sets it for that start)` : '';
  if (whose(pipe) === 'own') return `${why} This is Auteur's own game, so you may start it again without asking: ${o.stop ? `${o.stop}, then ` : ''}${o.start ?? 'as you started it'}${set}.`;
  if (whose(pipe) === 'other') return `${why} This game was started for tests: start it again with the setting it needs.`;
  const keep = 'Change nothing in their launcher.';
  if (noAsk(k)) return `${why} This is the user's own game, and they want no questions: go on in it as it is, do not close it or start another, and say in your answer what this did to the result. ${keep}`;
  if (o.state === 'ready') return `${why} This is the user's own game: ask them before you close it or start another. Ask: "Your game is not set for clean recordings. May I close it and film in a game of Auteur's own, start that one beside yours, or film in yours as it is?" Then: ${o.start}${o.beside ? ` (${o.beside} at its end starts it beside theirs; two games need about twice the memory)` : ''}. ${keep}`;
  return `${why} This is the user's own game${o.state === 'none' ? ', and their launcher cannot start a second set of settings' : ''}: ask them whether to change the setting themselves, or to go on as it is.${o.state === 'none' ? '' : ' ' + FIND_OWN} ${keep}`;
}
// For status, with a game that answers. up: the other one runs too.
export function gameLine(pipe, both = false) {
  const k = known(), o = k.own ?? { state: 'unknown' };
  if (whose(pipe) === 'own') return `This is Auteur's own game: nothing done in it touches the user's settings or saves.${o.stop ? ` To end it: ${o.stop}.` : ''}${both ? ' The user\'s own game runs too; setup.use("user") goes to it, when they mean theirs.' : ''}`;
  if (whose(pipe) === 'user') return `This is the user's own game, with their settings and saves. If the work needs a setting it does not have, ask them before you close it or start another (setup.get() has the way).${both ? ' Auteur\'s own runs too: setup.use("own") goes to it.' : ''}`;
  return null;
}

// ---- reading -------------------------------------------------------------------------------------------------
const pick = (store, name) => name === undefined ? store.setups.find(s => same(s.name, store.default ?? '')) || store.setups[0] : store.setups.find(s => same(s.name, name));
const NONE = 'No setup is saved yet: setup.save({ name, location, start }) first.';
// Before what was given is looked at: with nothing saved the best note has nowhere to go.
const someSetup = () => { const store = readStore(); if (!store.problem && !store.setups.length) throw Error(NONE); };
function mustPick(store, name) {
  const s = pick(store, name);
  if (!s) throw Error(name === undefined ? NONE : `There is no setup "${name}". Saved: ${store.setups.map(x => x.name).join(', ') || 'none'}.`);
  return s;
}
// What is known: { state: 'saved' | 'partly' | 'nothing' | 'unreadable', setup?, location?, missing, others, problem }.
export function known(name) {
  const store = readStore();
  if (store.problem) return { state: 'unreadable', problem: store.problem, missing: [], others: [] };
  const setup = name === undefined ? pick(store) : mustPick(store, name);
  const location = setup?.location || localSettings().gameDir || null, values = savedPreferences(store).values;
  const missing = [...(location ? [] : ['location']), ...(setup?.start ? [] : ['start'])];
  return { state: setup?.start ? 'saved' : location || setup ? 'partly' : 'nothing', setup, location, missing, others: store.setups.filter(s => s !== setup).map(s => s.name), prefers: values, own: ownGame(setup, setup?.own === undefined && name === undefined && localSettings().gameDir || location, values) };
}

export function getSetup(name, running = false, pipe = null) {
  const k = known(name), s = k.setup;
  if (k.problem) return { game: running ? 'running' : 'closed', saved: false, problem: k.problem };
  const changed = changedFiles(s?.seen);
  const notes = (s?.notes || []).map(n => noteOut(n, s));
  let room = 6000;
  return {
    game: running ? 'running' : 'closed', ...(running && whose(pipe) !== 'other' ? { whose: whose(pipe) } : {}), saved: k.state === 'saved',
    own: { state: k.own.state, ...Object.fromEntries(['start', 'stop', 'in', 'beside', 'set', 'facts'].filter(f => k.own[f]).map(f => [f, k.own[f]])) },
    ...(s ? { name: s.name } : {}), ...(k.location ? { location: k.location, locationFound: !!stat(fullPath(k.location)) } : {}),
    ...Object.fromEntries(['start', 'preferences', 'version', 'files', 'crashLog'].filter(f => s?.[f]).map(f => [f, s[f]])),
    ...(Object.keys(k.prefers).length ? { prefers: k.prefers } : {}),
    ...(s?.version && changed.length ? { versionOutdated: `check it again: ${changed.join(', ')} changed since ${day(s.versionAt)}` } : {}),
    // Long ones by title only when all of them together would not fit into one answer.
    ...(s ? { notes: notes.map(n => { room -= n.text.length; return room >= 0 ? n : { ...n, text: `(${n.text.length} characters: setup.notes(${JSON.stringify(n.title)}) reads it)` }; }) } : {}),
    ...(k.others.length ? { otherSetups: k.others } : {}),
    ...(running && k.state === 'saved' && k.own.state !== 'unknown' ? {} : { next: guide(k, running) }),
  };
}

const STOP = new Set('a an and any are at available can do does for get how i in is it me my of on or please show tell that the their there this to user users what when where which who with you your has have'.split(' '));
const wordsOf = t => String(t).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(w => w && !STOP.has(w)).map(w => w.length > 3 ? w.replace(/s$/, '') : w);
// Notes that hold the words, the default setup's first; those with more of them in the title come first.
export function findNotes(words = '', { setup, every = true, titleOnly = false } = {}) {
  const store = readStore();
  if (store.problem) throw Error(store.problem);
  const first = pick(store), from = setup === undefined ? [...new Set([first, ...store.setups])].filter(Boolean) : [mustPick(store, setup)];
  const asked = [...new Set(wordsOf(words))], out = [];
  for (const s of from) for (const n of s.notes) {
    const title = wordsOf(n.title), all = titleOnly ? title : [...title, ...wordsOf(n.text)];
    const hit = asked.filter(w => all.some(x => x.startsWith(w)));
    if (every ? hit.length < asked.length : asked.length && !hit.length) continue;
    out.push({ score: hit.length + asked.filter(w => title.some(x => x.startsWith(w))).length, note: { ...noteOut(n, s), ...(s !== first ? { setup: s.name } : {}) } });
  }
  return out.sort((a, b) => b.score - a.score).map(x => x.note);
}

// ---- writing -------------------------------------------------------------------------------------------------
function text(call, key, v, { empty = false } = {}) {
  if (typeof v !== 'string' || (!empty && !v.trim())) throw Error(`${call}: ${key} is text, and it got ${JSON.stringify(v)}.${key === 'preferences' ? ' Values the calls follow by themselves (window, sound, show, ask...) go into setup.prefer({ ... }).' : ''}`);
  if (v.length > LIMITS[key]) throw Error(`${call}: ${key} is at most ${LIMITS[key]} characters (this has ${v.length}).`);
  return v.trim();
}
function only(call, given, keys) {
  if (!given || typeof given !== 'object' || Array.isArray(given)) throw Error(`${call} takes one object with ${keys.join(', ')}.`);
  const odd = Object.keys(given).filter(k => !keys.includes(k));
  if (odd.length) throw Error(`${call}: there is no ${odd.join(', ')}. It takes ${keys.join(', ')}; anything else about the launcher is a note: setup.note({ title, text }).`);
}

export async function saveSetup(given = {}) {
  const TEXTS = ['location', 'start', 'preferences', 'version', 'crashLog'];
  only('setup.save', given, ['name', ...TEXTS, 'own', 'files', 'default']);
  const patch = {};
  for (const k of TEXTS) if (given[k] !== undefined) patch[k] = given[k] === null ? null : text('setup.save', k, given[k]);
  if (given.own !== undefined) patch.own = given.own === null || given.own === false ? given.own : text('setup.save', 'own', given.own);
  if (given.files !== undefined) {
    if (given.files !== null && (!Array.isArray(given.files) || given.files.length > LIMITS.files || given.files.some(f => typeof f !== 'string' || !f.trim()))) throw Error(`setup.save: files is a list of up to ${LIMITS.files} paths that change when the launcher or game is updated (a version file is best).`);
    patch.files = given.files;
  }
  const name = given.name === undefined ? undefined : text('setup.save', 'name', given.name);
  if (given.default !== undefined && given.default !== true) throw Error('setup.save: default is true, on the setup that should be the usual one.');
  if (!Object.keys(patch).length && !given.default) throw Error('setup.save: nothing to save. Give what is new: location, start, own, preferences, version, files, crashLog (null clears one).');
  return await update(store => {
    let s = pick(store, name), created = false;
    if (!s) {
      const location = patch.location || localSettings().gameDir;
      s = { name: name || (location && path.basename(fullPath(location)).slice(0, LIMITS.name)) || 'game', ...(location ? { location } : {}), notes: [] };
      store.setups.push(s);
      created = true;
    }
    const now = new Date().toISOString();
    for (const [k, v] of Object.entries(patch)) if (v === null) delete s[k]; else s[k] = v;
    s.changed = now;
    const versionHeld = s.version && !changedFiles(s.seen).length;
    // The version belongs to the files as they are now.
    if ('version' in patch) { if (s.version) { s.versionAt = now; s.seen = fingerprint(s); } else { delete s.versionAt; delete s.seen; } }
    else if (versionHeld && ('files' in patch || 'location' in patch)) s.seen = fingerprint(s);  // watch what was named now
    if (given.default || !store.setups.some(x => same(x.name, store.default ?? ''))) store.default = s.name;
    const warnings = [];
    if (s.location && !stat(fullPath(s.location))) warnings.push(`There is nothing at ${s.location} right now: check the path.`);
    if (patch.crashLog && !stat(fullPath(s.crashLog, s.location))) warnings.push(`There is no ${s.crashLog} right now (it may appear with the first crash).`);
    for (const f of patch.files || []) if (!stat(fullPath(f, s.location))) warnings.push(`There is no ${f}: a change cannot be noticed by it.`);
    if (!Object.keys(fingerprint(s)).length) warnings.push('No program is directly in that location, so notes cannot be marked when the launcher changes: name a version file or program in files.');
    const missing = [...(s.location ? [] : ['location']), ...(s.start ? [] : ['start'])];
    return { saved: s.name, new: created, default: same(store.default, s.name), ...(missing.length ? { stillMissing: missing } : {}), ...(warnings.length ? { warnings } : {}) };
  });
}

export async function saveNote(given = {}) {
  someSetup();
  only('setup.note', given, ['title', 'text', 'setup']);
  const title = text('setup.note', 'title', given.title), body = given.text === undefined ? undefined : text('setup.note', 'text', given.text);
  return await update(store => {
    const s = mustPick(store, given.setup), old = s.notes.find(n => same(n.title, title));
    if (body === undefined && !old) throw Error(`setup.note: there is no note "${title}" to confirm; give its text to write one.`);
    if (!old && s.notes.length >= LIMITS.notes) throw Error(`setup.note: "${s.name}" has ${LIMITS.notes} notes. Forget some first, or put it into an existing one.`);
    const before = old && body !== undefined && old.text !== body ? old.text : undefined;
    const note = Object.assign(old || {}, { title, text: body ?? old?.text, at: new Date().toISOString(), seen: fingerprint(s) });
    if (s.version) note.version = s.version; else delete note.version;
    if (!old) s.notes.push(note);
    return { saved: title, setup: s.name, ...(before !== undefined ? { replaced: before } : body === undefined ? { confirmed: true } : {}) };
  });
}

export async function forget(given = {}) {
  someSetup();
  only('setup.forget', given, ['note', 'setup']);
  if (given.note === undefined && given.setup === undefined) throw Error('setup.forget: { note: "title" } forgets a note, { setup: "name" } a whole setup with its notes.');
  return await update(store => {
    const s = mustPick(store, given.setup);
    if (given.note !== undefined) {
      const i = s.notes.findIndex(n => same(n.title, given.note));
      if (i < 0) throw Error(`There is no note "${given.note}" in "${s.name}". Its notes: ${s.notes.map(n => n.title).join(', ') || 'none'}.`);
      const [n] = s.notes.splice(i, 1);
      return { forgotten: n.title, text: n.text };
    }
    store.setups.splice(store.setups.indexOf(s), 1);
    if (!pick(store, store.default ?? '')) { if (store.setups.length) store.default = store.setups[0].name; else delete store.default; }
    return { forgotten: s.name, was: s, ...(store.default ? { default: store.default } : {}) };
  });
}

// ---- what an agent is told -----------------------------------------------------------------------------------
const LEARN = 'Write down what you learn about the launcher (graphics presets, which settings it has and where, quirks): await setup.note({ title: "Graphics presets", text: "..." }).';
const START_IT = 'Start the game with your own tools (Auteur never does), wait until status says connected, and go on with the request.';
const SECRETS = 'Do not ask for or save passwords or tokens: signing in is the user\'s.';

function savedLines(k) {
  const s = k.setup, out = [];
  if (s?.start) out.push(`Start: ${s.start}`);
  if (k.location) out.push(`Location: ${k.location}${stat(fullPath(k.location)) ? '' : ' (nothing is there right now: look where it went, ask the user, and save the new one)'}`);
  out.push(...wishes(k.prefers || {}));
  if (!s) return out;
  if (s.preferences) out.push(`The user wants: ${s.preferences}`);
  const changed = changedFiles(s.seen);
  if (s.version) out.push(`Version: ${s.version} (${day(s.versionAt)})${changed.length ? `, but ${changed.slice(0, 3).join(', ')} changed since: look again and save it with setup.save({ version })` : ''}`);
  let room = 1500;
  const short = [], long = [];
  for (const n of s.notes) if (n.text.length <= 300 && room >= n.text.length) { room -= n.text.length; short.push(n); } else long.push(n);
  const tag = n => { const o = outdated(n, s); return o ? `, ${o}` : ''; };
  for (const n of short) out.push(`Note "${n.title}" (${day(n.at)}${n.version ? `, version ${n.version}` : ''}${tag(n)}): ${n.text}`);
  if (long.length) out.push(`More notes: ${long.map(n => `"${n.title}"${tag(n) ? ' (may be outdated)' : ''}`).join(', ')}. setup.notes("words") reads them.`);
  if (k.others.length) out.push(`Other setups: ${k.others.map(n => `"${n}"`).join(', ')}. setup.get("name") reads one.`);
  return out;
}

// Which game to start, before how the user starts theirs: an agent takes the first way it reads.
function ownLines(k) {
  const o = k.own;
  if (o.state === 'ready') return `Start Auteur's own game for a film, a picture or anything else the user asks for. It has its own settings, saves, mods and caches, and changes nothing of the user's:
  ${o.start}${o.in ? `\n  Run it in ${o.in}.` : ''}${o.facts ? ' ' + o.facts : ''}${o.watch ? ` ${o.watch} at its end when the user wants to watch or play in it.` : ''}${o.set ? ` ${o.set} changes graphics settings for one start.` : ''}${o.stop ? `\n  Leave it on for the next request. To end it: ${o.stop}` : ''}
Wait until status says connected, and go on with the request. If it does not start, tell the user why, and ask before you start theirs instead.
Start the user's own game only when they mean theirs or want to play themselves, and change none of its settings unless they ask for that.`;
  const ask = noAsk(k) ? 'The user wants no questions: start theirs, change none of its settings, and say so in your answer.' : 'Ask the user before you start theirs for something else than playing, and change none of its settings without their yes.';
  if (o.state === 'none') return `This launcher cannot start a second set of settings, so there is no game of Auteur's own: only the user's, with their settings and saves. ${ask}`;
  return `Not known yet: whether this launcher can start a game of Auteur's own, beside the user's. ${FIND_OWN} Without one, there is only the user's game. ${ask}`;
}

export function guide(k = known(), running = false) {
  if (k.problem) return `The saved setup is damaged. ${k.problem}`;
  const ready = k.own.state === 'ready', lines = savedLines(k), none = 'No game is running', own = running ? '' : ownLines(k);
  // Somebody who wants no questions is asked only what cannot be found out.
  const find = noAsk(k) ? 'find out yourself what is used and how it starts (the user wants no questions: ask only when you cannot find it)' : 'ask the user what they use and how they start it';
  if (k.state === 'saved') return `${running ? '' : `${none}. ${own}\n`}${running ? 'Saved setup' : 'The user\'s own game, saved setup'} "${k.setup.name}":\n${lines.map(l => '  ' + l).join('\n')}` + (running ? '' : `\n${ready ? '' : START_IT}${k.setup.notes.length ? '' : ' ' + LEARN}`);
  // With a game of Auteur's own there is nothing to ask before the work begins.
  if (ready && !running) return `${none}. ${own}\nHow the user starts theirs is not saved. Ask only when you need it, then: await setup.save({ start: "<a command, or the steps in words>" })${lines.length ? '\n' + lines.map(l => '  ' + l).join('\n') : ''}\n${LEARN} ${SECRETS}`;
  if (k.state === 'partly') {
    const call = `await setup.save({ ${k.missing.map(f => f === 'start' ? 'start: "<a command, or the steps in words>"' : 'location: "<folder>"').join(', ')} })`;
    return `${running ? 'The' : none + ', and the'} saved setup is not complete:\n${lines.map(l => '  ' + l).join('\n')}\nNot known yet: ${k.missing.map(f => f === 'start' ? 'how the user starts the game' : 'where it is').join(', and ')}. Look there with your own tools, ${noAsk(k) ? 'find it out yourself (the user wants no questions: ask only when you cannot)' : 'ask the user only about that'}, then save it with the run tool (works with the game closed):\n  ${call}\nAlso worth saving in it: version. ${running ? '' : `${own}\n${START_IT} `}${LEARN} ${SECRETS}`;
  }
  return `${running ? 'No' : none + ' and no'} setup is saved. Look for likely installs with your own tools, ${find}, then save the answer with the run tool (works with the game closed):
  await setup.save({ name: "<what the user calls it>", location: "<folder>", start: "<a command, or the steps in words>", version: "<if you can see it>" })${lines.length ? '\n' + lines.map(l => '  ' + l).join('\n') : ''}
${running ? '' : `${own}\n${START_IT} `}${LEARN} The next session gets all of it by itself. ${SECRETS}`;
}

function oneLine(k) {
  if (k.problem) return `The saved setup is damaged and was kept: ${setupFile()} (setup.get() says more).`;
  if (k.own.state === 'ready') return `No game is running. Start Auteur's own: ${k.own.start}${k.own.in ? ` (in ${k.own.in})` : ''}. setup.get() has the rest, and how the user starts theirs.`;
  if (k.state === 'saved') { const s = k.setup.start.replace(/\s+/g, ' '); return `No game is running. The user starts theirs like this${noAsk(k) ? '' : ' (ask before you do)'}: ${s.length > 160 ? s.slice(0, 157) + '...' : s} (setup.get() has the rest).`; }
  return `No game is running. ${k.state === 'partly' ? 'How the user starts it' : 'What the user starts it with'} is not saved: ask them, then setup.save({ ... }) (setup.get() has the call and what to look for).`;
}

// In full once, then a line: a script that fails ten times does not say it ten times. In full again when the setup changed,
// when a game answered in between, or after ten minutes (the agent may have lost sight of it by then).
let told = { text: null, at: 0 };
export function gameAnswered() { told = { text: null, at: 0 }; }
// maybe: something runs that may be the game, so the text neither says that none does nor asks to start one.
export function closedText(now = Date.now(), maybe = false) {
  const k = known(), full = guide(k, maybe);
  // The game is about to be started: how it should start matters now, and not before.
  const question = maybe ? null : questionOnce();
  if (question) { told = { text: full, at: now }; return `${full}\n${question}`; }
  if (told.text === full && now - told.at < 600000) return maybe ? 'setup.get() says how this user starts it, should it turn out not to be the game.' : oneLine(k);
  told = { text: full, at: now };
  return full;
}

// A question about starting the game or about its launcher, in the user's words. (A rocket launcher is something else, and
// so is how the game starts a mission.)
export function asksSetup(goal) {
  const g = String(goal).toLowerCase();
  return /\b(start|launch|boot|reboot|restart|run|open)(ing)?( up)? (up )?(the |my )?(game|gta( ?(6|vi))?)( up)?( again| now| please| for me)*\s*[?.!]*$/.test(g)
    || /\b(start|launch|boot|reboot|restart)(ing)?( up)? (up )?(the |my )?(game|gta( ?(6|vi))?) (in|with|using|via|from|through) /.test(g)
    || /(?<!\b(rocket|grenade|missile|flare|fireworks?|rpg|homing|bomb)[ -])\blauncher\b(?! (weapon|ammo))/.test(g)
    || /\bgraphics?( \w+)? (presets?|settings?|options?|profiles?|quality)\b|\b(video|display|quality|performance) (presets?|settings?)\b/.test(g)
    || /\b(no|which|where|is) .{0,12}\b(game|gta)( ?(6|vi))?( is)? (installed|running|open)\b/.test(g);
}
export function answerSetup(goal, running) {
  const k = known(), head = (running ? 'The game is running and connected. ' : '');
  if (k.problem) return head + guide(k, running);
  // What the question is about beside the launcher itself. Nothing ("start the game", "launcher settings"): the whole setup.
  const topic = wordsOf(goal).filter(w => !/^(launcher|setting|option|game|gta|vi|6|start|launch|boot|reboot|restart|run|open|installed|running)(ing)?$/.test(w)).join(' ');
  const exact = topic ? findNotes(topic) : [], near = exact.length || !topic ? exact : findNotes(topic, { every: false });
  const show = n => `"${n.title}" (${n.date}${n.version ? `, version ${n.version}` : ''}${n.setup ? `, setup ${n.setup}` : ''}${n.outdated ? `, ${n.outdated}` : ''}):\n${n.text}`;
  const found = near.length ? `${exact.length ? 'Noted earlier about it' : 'Nothing is noted about exactly that. The nearest'}:\n${near.slice(0, 5).map(show).join('\n')}`
    : topic && k.setup ? 'Nothing is noted about that yet. Look at the launcher with your own tools, then keep it: setup.note({ title, text }).' : '';
  // The notes stand there already: of the rest only how to start it.
  const rest = near.length && k.state === 'saved' ? (running ? '' : oneLine(k)) : guide(k, running);
  return head + [found, rest].filter(Boolean).join('\n\n') + '\n\nAuteur keeps these notes and never changes the launcher. Change its settings only when the user asks for that, with your own tools. help("setup") lists the calls.';
}

// A note whose title a question names, whatever it is about ("handling mod"): a line for help's ordinary answer.
export function notedLine(goal) {
  try {
    const hits = wordsOf(goal).length ? findNotes(goal, { titleOnly: true }).slice(0, 2) : [];
    return hits.map(n => `\nNoted earlier, "${n.title}" (${n.date}${n.outdated ? `, ${n.outdated}` : ''}): ${n.text.length > 300 ? n.text.slice(0, 300) + `... (setup.notes(${JSON.stringify(n.title)}) has all of it)` : n.text}`).join('');
  } catch { return ''; }
}

// The crash logs the setups name: a file, or a folder with crash*.log in it or one level below.
export function crashLogs() {
  const out = [], logs = dir => { try { return fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; } };
  for (const s of readStore().setups) {
    if (!s.crashLog) continue;
    const at = fullPath(s.crashLog, s.location);
    if (!stat(at)?.isDirectory()) { out.push(at); continue; }
    for (const e of logs(at)) {
      if (e.isDirectory()) out.push(...logs(path.join(at, e.name)).filter(f => /^crash.*\.log$/i.test(f.name)).map(f => path.join(at, e.name, f.name)));
      else if (/^crash.*\.log$/i.test(e.name)) out.push(path.join(at, e.name));
    }
  }
  return out;
}
// Where the game may be, for finding its mods folder: what sync.ps1 installed into first.
export function gameDirs() {
  const store = readStore(), first = pick(store);
  return [localSettings().gameDir, ...[first, ...store.setups].map(s => s?.location && baseDir(s.location))].filter(d => typeof d === 'string' && d);
}
