// What was read out of the game's files belongs to one build: the clips, the decompiled scripts, what the scripts tell about
// natives. Each set stands in knowledge/data under its build, as <kind>-<build> or, all of one build together, <build>/<kind>.
// This says which set answers for the game that runs. A set of another build is still worth reading (most of it stays the
// same from one build to the next), so it is given, with a note that says what it is; never silently. A strict set is not:
// a native called with the cells it had in another build can end the game.
import fs from 'node:fs';
import path from 'node:path';

const DATA = path.join(import.meta.dirname, 'data');
export const HOME_BUILD = '1794606036';
// kind -> its file or folder, and what makes it again
export const KINDS = {
  clips: { file: 'clips-*.json', what: 'animation clips', make: 'node tools/data/index-clips.mjs' },
  sounds: { file: 'sounds-*.json', what: 'the game\'s sound effects', make: 'node tools/data/index-sounds.mjs' },
  scripts: { file: 'scripts-*', what: 'the decompiled scripts', make: 'export them with OpenRage' },
  'native-meta': { file: 'native-meta-*.json', what: 'what the scripts tell about natives', make: 'node tools/data/mine-natives.mjs', strict: true },
  'venues-seen': { file: 'venues-seen-*.json', what: 'who was seen at which place', make: 'a survey of the running game' },
};

let running = null, dataDir = DATA;
const listeners = new Set();
// The build of the game that runs; null for none. The simulator (builds below 1000) has no files of its own.
export function setRunningBuild(build) {
  const b = Number(build) >= 1000 ? String(Number(build)) : null;
  if (b === running) return;
  running = b;
  for (const f of listeners) f(b);
}
export const onBuildChange = f => { listeners.add(f); return () => listeners.delete(f); };
export function useDataFolder(dir) { dataDir = dir || DATA; for (const f of listeners) f(running); }  // for tests

const places = (kind, build) => { const f = KINDS[kind].file; return [path.join(dataDir, build, f.replace('-*', '')), path.join(dataDir, f.replace('*', build))]; };
function buildsOf(kind) {
  const [head, tail] = KINDS[kind].file.split('*'), out = new Set();
  let names = [];
  try { names = fs.readdirSync(dataDir); } catch { /* no data on this machine */ }
  for (const n of names) {
    if (n.startsWith(head) && n.endsWith(tail) && /^\d+$/.test(n.slice(head.length, n.length - tail.length))) out.add(n.slice(head.length, n.length - tail.length));
    else if (/^\d{6,}$/.test(n) && fs.existsSync(places(kind, n)[0])) out.add(n);
  }
  return [...out].sort((a, b) => Number(b) - Number(a));
}

// { file, build, same, note }: the set of this kind for the game that runs, or else the nearest there is. file is where it
// stands, or where it would stand when there is none (build null).
export function dataFor(kind, wanted = running) {
  const want = String(wanted || HOME_BUILD), have = buildsOf(kind), k = KINDS[kind];
  const at = b => places(kind, b).find(f => fs.existsSync(f)) ?? places(kind, b)[1];
  if (have.includes(want)) return { file: at(want), build: want, same: true, note: null };
  if (!have.length) return { file: at(want), build: null, same: false, note: `${k.what}: none on this machine (${k.make})` };
  if (k.strict) return { file: at(want), build: null, same: false, note: `${k.what}: none for build ${want}, and those of build ${have[0]} are not used for it (${k.make})` };
  const build = have.includes(HOME_BUILD) ? HOME_BUILD : have[0];
  return { file: at(build), build, same: false, note: `${k.what}: read from build ${build}, the game that runs is build ${want}. Most of it will be the same there; what is new or was renamed is not in it, so try a name in the game before you rely on it (${k.make})` };
}
// Every kind for the game that runs: { clips: { build, same, note }, ... }
export function dataReport(wanted = running) {
  return Object.fromEntries(Object.keys(KINDS).map(kind => { const { build, same, note } = dataFor(kind, wanted); return [kind, { build, same, ...(note ? { note } : {}) }]; }));
}
