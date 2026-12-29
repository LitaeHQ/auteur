// How a whole run in the game is divided: which game a check needs, where it takes place, what goes together, and who does what.
// No game and no clock in here, so the tests can hold it to its word.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { placeOf, profileOf } from './world-keeper.mjs';

export const textOf = c => crypto.createHash('sha256').update(c.code).digest('hex').slice(0, 16);

// Chunks are what a game takes at a time: checks of one profile and one place, those of a module side by side. Small enough that
// two games end at about the same time, large enough that the way to the place is not paid for each check.
// doubt: the checks that did not pass the last time, or never ran. Chunks with one of them come first: what is wrong shows early.
export function planOf(checks, { times = {}, chunkS = 90, doubt = new Set() } = {}) {
  const groups = new Map();
  checks.forEach((c, i) => {
    // A mission leaves the story changed for the rest of that game's life, whatever is put back: such checks go last.
    const key = [c.story || c.module === 'story' ? 1 : 0, profileOf(c), placeOf(c)].join('|');
    (groups.get(key) ?? groups.set(key, []).get(key)).push({ name: c.name, module: c.module ?? '', i, s: (times[c.name] ?? 4000) / 1000 });
  });
  const chunks = [];
  for (const [key, list] of groups) {
    const [last, profile, place] = key.split('|'); let now = null;
    list.sort((a, b) => a.module.localeCompare(b.module) || a.i - b.i);
    for (const x of list) {
      if (!now || now.s + x.s > chunkS) chunks.push(now = { profile, place, last: last === '1', doubt: 0, s: 0, checks: [] });
      now.checks.push(x.name); now.s += x.s; if (doubt.has(x.name)) now.doubt++;
    }
  }
  return chunks.sort((a, b) => a.last - b.last || a.profile.localeCompare(b.profile) || a.place.localeCompare(b.place) || b.s - a.s).map((c, id) => ({ id, ...c, s: Math.round(c.s) }));
}

// Which chunk a game takes next: what only it can do, then what is in doubt, then what is at the place it stands, then the longest. A `look` game can do
// everything, so it helps out once the pictures are done; a `state` game never takes a picture check.
export function nextChunk(chunks, open, { profile, place }) {
  const can = chunks.filter(c => open.has(c.id) && (profile === 'look' || c.profile === 'state'));
  const rank = c => [c.last ? 1 : 0, c.profile === profile ? 0 : 1, c.doubt ? 0 : 1, c.place === place ? 0 : 1, -c.s];
  return can.sort((a, b) => { const x = rank(a), y = rank(b); for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i]; return a.id - b.id; })[0] ?? null;
}

// A chunk is taken by making a file only one can make. The taker's process number is in it: one that died gives it back.
const alive = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
export function claim(dir, id, pid = process.pid) {
  const f = path.join(dir, `chunk-${id}.json`);
  for (let i = 0; i < 2; i++) {
    try { fs.writeFileSync(f, JSON.stringify({ pid }), { flag: 'wx' }); return true; } catch (e) { if (e.code !== 'EEXIST') throw e; }
    let by = null; try { by = JSON.parse(fs.readFileSync(f, 'utf8')).pid; } catch { return false; }  // being written this moment
    if (alive(by)) return false;
    fs.rmSync(f, { force: true });
  }
  return false;
}
export const release = (dir, id) => fs.rmSync(path.join(dir, `chunk-${id}.json`), { force: true });

// Every line is one thing that happened: { check, result, ... } | { began } | { session }. What counts is the last word on each check.
export function readResults(file) {
  let lines = []; try { lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean); } catch { /* nothing yet */ }
  const results = new Map(), began = new Map(), sessions = [], interrupted = [];
  for (const l of lines) {
    let x; try { x = JSON.parse(l); } catch { continue; }  // the line a stopped process was writing
    if (x.began) began.set(x.began, x);
    else if (x.interrupted) {
      interrupted.push(x); began.delete(x.interrupted);
      // A game that is closed from outside again and again under one and the same check is no chance any more: the check ends it.
      if (interrupted.filter(i => i.interrupted === x.interrupted).length >= 3) results.set(x.interrupted, { check: x.interrupted, name: x.interrupted.replace(/ #\d+$/, ''), at: x.at, result: 'fail', ms: 0, session: x.session, why: `the game ended three times during this check: ${x.why}` });
    }
    else if (x.check) { results.set(x.check, x); began.delete(x.check); }
    else if (x.profile) sessions.push(x);  // a game that began to work; every other line names it too
  }
  return { results, began, sessions, interrupted };
}
export const openChunks = (chunks, results) => new Set(chunks.filter(c => c.checks.some(n => !results.has(n))).map(c => c.id));

// Passed means: the check returned true, all it expected held, and the world was as it had been.
export function verdict(chunks, { results, interrupted, sessions }) {
  const names = chunks.flatMap(c => c.checks), all = names.map(n => results.get(n)), of = r => all.filter(x => x?.result === r);
  const count = { checks: names.length, passed: of('pass').length, failed: of('fail').length, leaked: of('leak').length, notApplicable: of('n/a').length, open: all.filter(x => !x).length };
  return { ...count, interrupted: interrupted.length, green: count.passed + count.notApplicable === count.checks, checkS: Math.round(all.reduce((s, x) => s + (x?.ms ?? 0), 0) / 1000),
    aroundS: Math.round(all.reduce((s, x) => s + (x?.aroundMs ?? 0), 0) / 1000), sessions: sessions.length };
}
