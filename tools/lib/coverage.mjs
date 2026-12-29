// Which calls of the language a run has shown to work (a passing check made them), and where the rest is shown instead. Used by tools/check/verify.mjs
// and by tools/check/verify-sim.mjs, which puts the evidence of simulators that ran side by side together first.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

// Recompute from checks, so a failed rerun cannot leave its old credits behind.
export function entriesOf(checks) {
  const entries = {}, called = new Map();
  for (const [by, check] of Object.entries(checks)) {
    if (!check.ok) continue;
    for (const name of check.invoked || []) entries[name] = { ok: true, by, at: check.at, where: check.where };
    for (const name of check.methods || []) called.set(name, { ok: true, by, at: check.at, where: check.where });
  }
  // The reference has one entry for some groups of calls ("story.pass / leave / fail"): coverage() needs each of them.
  for (const [name, e] of called) entries[name] ??= { ...e, part: true };
  return entries;
}

// What offline tests that passed really called (tools/data/offline-calls.mjs wrote it down): name -> the test. A record counts
// only while the test and the module the call came from are the files it was made with; one made with others is stale.
export function offlineCalls(root) {
  const dir = path.join(root, 'mcp', 'data', 'offline-calls'), made = new Map(), stale = new Map(), sums = new Map(), current = new Set();
  const sha = f => { if (!sums.has(f)) { try { sums.set(f, crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex').slice(0, 16)); } catch { sums.set(f, null); } } return sums.get(f); };
  for (const f of fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => f.endsWith('.json')) : []) {
    let r; try { r = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch { continue; }
    if (!r.passed) continue;
    const test = sha(path.join(root, 'tools', 'tests', r.test)) === r.sha;
    if (test && Object.entries(r.files).every(([file, was]) => sha(path.join(root, 'mcp', 'lang', 'modules', file)) === was)) current.add(r.test);
    for (const [name, file] of Object.entries(r.calls)) (test && sha(path.join(root, 'mcp', 'lang', 'modules', file)) === r.files[file] ? made : stale).set(name, r.test);
  }
  for (const n of made.keys()) stale.delete(n);
  return { made, stale, current };
}

// Counted are only calls that a passing check or test really made; what merely stands in the text of a test is not.
export async function coverage(root, entries, where) {
  const { API } = await import('../../mcp/lang/api.mjs');
  const { isCore } = await import('../../mcp/lang/areas.mjs');
  // What the simulator cannot show (an inventory, a real window, sound) is owed to the game instead: an entry counts
  // as covered there when a passing check against a real game build invoked it (mcp/data/verified-<build>.json).
  const inGame = new Set();
  if (where === 'sim') {
    const live = path.join(root, 'mcp', 'data');
    for (const f of fs.existsSync(live) ? fs.readdirSync(live).filter(f => /^verified-\d+\.json$/.test(f)) : []) {
      try { for (const [name, e] of Object.entries(JSON.parse(fs.readFileSync(path.join(live, f), 'utf8')).entries || {})) if (e.ok && !e.part && e.where === 'game') inGame.add(name); } catch { /* unreadable: proves nothing */ }
    }
  }
  // One entry for several calls is shown when each of them was made; a call that was only part of a group shows no entry by itself.
  // "story.pass / leave / fail" is one entry for several calls: it is shown when each of them is, wherever that was.
  const partsOf = name => { const [first, ...more] = name.split(' / '), root = first.slice(0, first.lastIndexOf('.') + 1); return [first, ...more.map(m => root + m)]; };
  const shown = name => {
    if (entries[name] && !entries[name].part) return true;
    const all = partsOf(name);
    return all.length > 1 && all.every(n => entries[n]);
  };
  // Calls a session makes for itself (ext.<its own>) are no part of what is owed.
  const owed = API.filter(a => !a.dynamic), uncovered = owed.filter(a => !shown(a.name)).map(a => a.name);
  // The planners that never touch a game are shown by their offline tests. That is said apart, never as evidence from a game.
  const { made, stale } = offlineCalls(root);
  const inTests = n => made.has(n) || partsOf(n).every(p => made.has(p));
  const missing = uncovered.filter(n => !inGame.has(n) && !inTests(n)), old = missing.filter(n => stale.has(n));
  const core = missing.filter(isCore), rest = missing.filter(n => !isCore(n));
  const text = [`Coverage ${owed.length - uncovered.length} / ${owed.length} called by a passing check here`,
    where === 'sim' ? `called by a passing check in the game only (${uncovered.filter(n => inGame.has(n)).length}): ` + uncovered.filter(n => inGame.has(n)).join(', ') : '',
    `called by a passing offline test only: ${uncovered.filter(n => !inGame.has(n) && inTests(n)).length}`,
    `missing (${missing.length}), of the running game: ` + (core.join(', ') || 'none') + '; planning and review: ' + (rest.join(', ') || 'none'),
    old.length ? `${old.length} of the missing were called by a test or a module that has changed since: node tools/data/offline-calls.mjs` : ''].filter(Boolean).join(' | ');
  return { missing, text, offline: uncovered.filter(n => !inGame.has(n) && inTests(n)) };
}
