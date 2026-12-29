// What an answer says, without what belongs to one game or one computer, and what is different between two of them.
// Used by tools/check/check-sim-truth.mjs; tools/tests/sim-truth.test.mjs shows each kind of difference.
const STATES = /^(?:verified|partial|dispatched|failed|refused|unsupported|unavailable|blocked|timed_out|estimated|observed|unknown|running|done|stopped|ended|fired|expired|missed)$/;
// Read as they stand: short words of the language itself. Any other text is only "some text".
const WORDS = /^(?:state|kind|via|how|doing|style|driving|type|role|by|method|hand|pose|view|is|kindOf)$/;
// Different every time and in every world: they are there or not, and that is all.
const LOOSE = /^(?:handle|id|fx|ids|seq|ms|tookMs|forMs|at|takenAtMs|elapsedMs|pid|instance|model|hash|nextHash|shownHash|nameHash|key|item|slot|address|material|material\w*|operationId|frames|framesTaken|calls|build|fps|ageS|job|blip|mark|camId|gameMs|phase|heading|h|headingDeg|outDeg|worldRotDeg|normal)$/;

// A sentence without what changes from run to run: numbers, names in quotes, models, paths.
export const clean = text => String(text).replace(/[A-Za-z]:[\\/]\S+/g, '<path>').replace(/"[^"]*"|'[^']*'/g, '""').replace(/0x[0-9a-f]+(?::0x[0-9a-f]+)?/gi, '#')
  .replace(/\b[a-z]+(?:_[a-z0-9]+){2,}\b/gi, '~').replace(/-?\d+(?:[.,]\d+)*/g, '#').replace(/\s+/g, ' ').trim();
// The part of an error that says why: without the line to try and the place in the script.
export const why = error => clean(String(error).split(/ Try: | {2}\[line |\n/)[0]).slice(0, 220);

const point = v => Array.isArray(v) && v.length === 3 && v.every(n => typeof n === 'number');
export function digest(v, key = '', depth = 0) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return LOOSE.test(key) ? 'number' : Math.round(v * 100) / 100;
  if (typeof v === 'string') return STATES.test(v) || (WORDS.test(key) && /^[a-z][a-z \-]{0,30}$/i.test(v)) ? `=${v}` : key === 'reason' || key === 'note' ? `~${clean(v).slice(0, 200)}` : 'text';
  if (point(v)) return LOOSE.test(key) ? 'point' : { p: v.map(n => Math.round(n * 10) / 10) };
  if (depth > 6) return Array.isArray(v) ? 'list' : 'object';
  if (Array.isArray(v)) return v.length ? { list: v.length, of: digest(v[0], key, depth + 1) } : { list: 0 };
  return { o: Object.fromEntries(Object.keys(v).sort().map(k => [k, digest(v[k], k, depth + 1)])) };
}
export const record = (r, ms) => ({ ok: !!r.ok, ms: Math.round(ms ?? r.ms), ...(r.ok ? { value: digest(r.value) } : { why: why(r.error) }) });

// The simulator says itself that it has no part for this: an honest answer, neither right nor wrong.
export const honest = r => /\bthe simulator\b/i.test(r.ok ? JSON.stringify(r.value ?? '') : r.error);

const words = t => new Set(String(t).toLowerCase().match(/[a-z]{3,}/g) ?? []);
export const alike = (a, b) => { const x = words(a), y = words(b); if (!x.size && !y.size) return true; let n = 0; for (const w of x) if (y.has(w)) n++; return n / Math.min(x.size, y.size || 1) >= 0.6; };
const typeOf = v => v === null ? 'nothing' : typeof v === 'boolean' ? 'yes or no' : typeof v === 'number' || v === 'number' ? 'number' : typeof v === 'string' ? (v === 'point' ? 'point' : 'text') : v.p ? 'point' : 'list' in v ? 'list' : 'object';

// The scripts start on a street that is 8.4 m high in the game; the simulator's ground is level, at 5 m. So a height may also be
// the same height over the street. What a script finds standing around, and how many of it, belongs to the place.
// With the real map (sim/truth/map.mjs) it is as high as the game's, and nothing is allowed for.
const HIGHER = process.env.AUTEUR_SIM_PLAIN ? 3.4 : 0, AROUND = /(?:^|\.)(?:found|returned|nearby)\.(?:peds|vehicles|objects|pickups)$/;
// The scripts start here. What is made without a place comes six metres off on the side that is free, which another car decides.
const START = [-2548, -3208.3], off = p => Math.hypot(p[0] - START[0], p[1] - START[1]);
const beside = (g, s) => off(g) < 10 && Math.abs(off(g) - off(s)) < 1;
const height = (g, s, slack) => Math.min(Math.abs(g - s), Math.abs(g - HIGHER - s)) <= slack;
const turned = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180);

// Told only when the game had to be asked or watched more than once: the same call has it one time and not the next.
const SOMETIMES = /^(?:equipRequests|watchedOnMs|steadyFrames)$/;

export function differences(game, sim) {
  const out = [], add = (what, path, g, s) => out.push({ what, path: path || 'the answer', game: g, sim: s });
  if (game.ok !== sim.ok) { add('outcome', '', game.ok ? 'works' : `fails: ${game.why}`, sim.ok ? 'works' : `fails: ${sim.why}`); return out; }
  if (!game.ok) { if (!alike(game.why, sim.why)) add('reason', '', game.why, sim.why); return out; }
  const walk = (g, s, path) => {
    const a = typeOf(g), b = typeOf(s), last = path.split('.').at(-1);
    if (a !== b) return add('shape', path, a, b);
    if (a === 'yes or no') { if (g !== s && last !== 'simulator') add('value', path, g, s); return; }
    if (a === 'number' && typeof g === 'number' && typeof s === 'number') {
      if (AROUND.test(path) || (/Ms$/.test(last) && sameTime(g, s)) || (/(?:^z|Z)$/.test(last) && height(g, s, 2))) return;
    }
    // What a repeated call last returned, where that is the game's own running clock: it depends on how long the game has been on.
    if (a === 'number' && /(?:^|\.)last\[\]$/.test(path) && g > 10000 && s > 10000) return;
    if (a === 'number') { if (typeof g === 'number' && typeof s === 'number' && Math.abs(g - s) > Math.max(/seconds|S$/.test(last) ? 3 : 2, Math.abs(g) * 0.35)) add('number', path, g, s); return; }
    if (a === 'point') { if (g.p && s.p && (/^rot/i.test(last) ? g.p.some((v, i) => turned(v, s.p[i]) > 10) : (Math.hypot(g.p[0] - s.p[0], g.p[1] - s.p[1]) > 4 && !beside(g.p, s.p)) || !height(g.p[2], s.p[2], 2))) add('place', path, g.p, s.p); return; }
    if (a === 'text') { const word = v => v[0] === '='; if ((word(g) || word(s)) && g !== s) add('state', path, g, s); else if (g[0] === '~' && s[0] === '~' && !alike(g, s)) add('reason', path, g, s); return; }
    // How many there are belongs to the place; what one of them looks like belongs to the call.
    if (a === 'list') { if (!g.list !== !s.list) return add('value', path, `${g.list} of them`, `${s.list} of them`); if (g.list) walk(g.of, s.of, path + '[]'); return; }
    if (a === 'object') for (const k of new Set([...Object.keys(g.o), ...Object.keys(s.o)])) {
      if (SOMETIMES.test(k)) continue;
      if (!(k in s.o)) add('shape', `${path}.${k}`, typeOf(g.o[k]), 'not there'); else if (!(k in g.o)) add('shape', `${path}.${k}`, 'not there', typeOf(s.o[k])); else walk(g.o[k], s.o[k], `${path}.${k}`);
    }
  };
  walk(game.value, sim.value, '');
  return out;
}
export const sameTime = (g, s) => Math.abs(g - s) < 2000 || Math.max(g, s) / Math.max(1, Math.min(g, s)) < 3;
