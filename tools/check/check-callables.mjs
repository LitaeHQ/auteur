// Does help know every method a script can call? The list help uses is read from the program (mcp/lang/callables.mjs). This
// holds it against what is there when scripts run: the examples of the reference are run, and every method on anything a call
// gave back has to be found by its name, under the call it came from.
//
//   node tools/check/check-callables.mjs                     without a game: the examples that need none
//   node tools/check/check-callables.mjs --sim               in the simulator (built first): the examples that act on the game
//   node tools/check/check-callables.mjs --sim --part 1/4    a quarter of them; four side by side take about two minutes
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = path.join(import.meta.dirname, '..', '..');

// Every method on what a call gave: { "timeline.start": Set(pause, stop, ...) }. Things of the language's own classes are left to the list of those.
export function witness(engine) {
  const { classes } = engine.language(), known = new Set(Object.values(classes).map(c => c.prototype)), seen = new Map();
  const look = (key, v, deep) => {
    if (!v || typeof v !== 'object' || deep > 2) return;
    if (Array.isArray(v)) { for (const x of v.slice(0, 5)) look(key, x, deep + 1); return; }
    const proto = Object.getPrototypeOf(v), own = Object.entries(Object.getOwnPropertyDescriptors(v)).filter(([, d]) => 'value' in d);
    if (known.has(proto) || typeof v.handle === 'string' && typeof v.then === 'function') return;
    const names = own.filter(([k, d]) => typeof d.value === 'function' && !['then', 'catch', 'finally'].includes(k)).map(([k]) => k);
    if (proto && proto !== Object.prototype && /^class\b/.test(Function.prototype.toString.call(proto.constructor ?? (() => {})))) names.push(...Object.entries(Object.getOwnPropertyDescriptors(proto)).filter(([k, d]) => k !== 'constructor' && typeof d.value === 'function').map(([k]) => k));
    if (names.length) seen.set(key, new Set([...(seen.get(key) || []), ...names]));
    for (const [, d] of own) look(key, d.value, deep + 1);
  };
  engine.gave = (key, v) => look(key, v, 0);
  return seen;
}
// The ones help does not find: ["timeline.start gives rewind()"].
export function unknownOf(seen, list) {
  const out = [];
  for (const [call, names] of seen) for (const n of names) if (!list.find(`${call}.${n}`)?.handed) out.push(`${call} gives ${n}()`);
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const sim = process.argv.includes('--sim'), at = process.argv.indexOf('--part'), [k, n] = at < 0 ? [1, 1] : process.argv[at + 1].split('/').map(Number);
  let game = null, dir = null;
  if (sim) {
    const base = path.join(root, 'build', 'sim'), files = ['auteur-sim.exe', 'ViceHook.dll', 'Auteur.asi'];
    if (files.some(f => !fs.existsSync(path.join(base, f)))) { console.error('The simulator is not built: addon\\build.bat, then tools\\sim\\build.bat.'); process.exit(2); }
    const slot = process.env.AUTEUR_SLOT = `callables-${process.pid}`; dir = path.join(root, 'build', 'sim-' + slot);
    fs.mkdirSync(dir, { recursive: true });
    for (const f of files) fs.copyFileSync(path.join(base, f), path.join(dir, f));
    game = await (await import('../sim/session.mjs')).startSim({ map: true });
  } else process.env.AUTEUR_PIPE = `\\\\.\\pipe\\auteur-callables-${process.pid}`;
  let bad = 1;
  try {
    const { API } = await import('../../mcp/lang/api.mjs'), { worksWithoutGame } = await import('../../mcp/lang/areas.mjs'), { Engine } = await import('../../mcp/lang/engine.mjs'), { callables } = await import('../../mcp/lang/callables.mjs');
    const engine = new Engine(), list = await callables(engine), seen = witness(engine);
    // setup writes what the user told us; an update of the game is tried by its own check.
    const all = API.filter(a => a.example && !a.dynamic && !/^(?:setup|game\.adapt|ext)\b/.test(a.name) && sim !== worksWithoutGame(a.name)), mine = all.filter((_, i) => i % n === k - 1);
    let ran = 0;
    // Without a game they do not get in each other's way.
    const todo = [...mine], run = async () => { for (let a; (a = todo.shift());) { const r = await engine.run(a.example, { timeoutMs: 6000 }).catch(() => null); if (r?.ok) ran++; } };
    await Promise.all(Array.from({ length: sim ? 1 : 8 }, run));
    const missing = unknownOf(seen, list);
    console.log(`${ran} of ${mine.length} examples ran to their end; ${seen.size} calls gave something with methods: ${[...seen].map(([c, m]) => `${c} (${m.size})`).join(', ') || 'none'}`);
    console.log(missing.length ? `NOT FOUND BY NAME: ${missing.join('; ')}` : 'every method of it is found by its name');
    bad = missing.length ? 1 : 0;
  } finally {
    await game?.stop().catch(() => {});
    if (dir) try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }); } catch { /* left for the next clean-up */ }
  }
  process.exit(bad);
}
