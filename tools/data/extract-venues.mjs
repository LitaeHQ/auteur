#!/usr/bin/env node
// What goes on in the venues, out of the installed game's archives with vicerpf (read-only on the game folder), into
// mcp/knowledge/data/venues.json (not in git: it is derived from the game). Under a minute in all.
//
//   node tools/data/extract-venues.mjs            converts what is not in the cache yet, then builds
//   node tools/data/extract-venues.mjs --build    only builds again from the cache
import fs from 'node:fs';
import path from 'node:path';
import { execFile, execFileSync } from 'node:child_process';
import { openVicerpf, VICERPF, GAME, ROOT } from '../vicerpf-client.mjs';
import { buildVenues } from '../../mcp/knowledge/venues.mjs';

const at = process.argv.indexOf('--cache'), CACHE = at > 0 ? path.resolve(process.argv[at + 1]) : path.join(ROOT, 'mcp', 'knowledge', 'raw', 'game', 'cache', 'venues');
const AI = ['persistentcharacters', 'pedschedulesets', 'ambientpedmodelsets', 'propsets'], t0 = Date.now(), log = s => console.log(`${((Date.now() - t0) / 1000).toFixed(1)} s  ${s}`);
const archive = (arc, name) => fs.existsSync(path.join(CACHE, name)) ? null : new Promise((done, fail) => {
  const tmp = path.join(CACHE, name + '.part');
  fs.rmSync(tmp, { recursive: true, force: true });
  execFile(VICERPF, ['convert', path.join(GAME, arc), '-o', tmp], { maxBuffer: 1 << 28 }, e => { if (e) return fail(e); fs.renameSync(tmp, path.join(CACHE, name)); log(`${arc} converted`); done(); });
});
const scenario = d => execFileSync(VICERPF, ['find', GAME, `data.rpf/data/scenario/${d}/*`], { encoding: 'utf8', maxBuffer: 1 << 26 }).split(/\r?\n/).filter(e => e.endsWith('.zmt') && !/animals|levdes/.test(e));
// Single files, over a few vicerpf processes: each file takes a second or so, most of it in starting on it.
const entries = async list => {
  const todo = list.filter(([d, e]) => !fs.existsSync(path.join(CACHE, d, path.basename(e) + '.xml')));
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(5, todo.length) }, async () => {
    const v = openVicerpf();
    try { while (i < todo.length) { const [d, e] = todo[i++]; fs.mkdirSync(path.join(CACHE, d), { recursive: true }); fs.writeFileSync(path.join(CACHE, d, path.basename(e) + '.xml'), await v.call('convert', { path: e, max_bytes: 1e9 })); } } finally { v.close(); }
  }));
  if (todo.length) log(`${todo.length} files converted`);
};
if (!process.argv.includes('--build')) {
  if (!GAME) { console.error('Where are the game\'s own files? Set AUTEUR_GAME_DIR, or put "gameFiles" in auteur.local.json.'); process.exit(1); }
  fs.mkdirSync(CACHE, { recursive: true });
  await Promise.all([archive('levels.rpf/levels/americas/scenario/scenarioregions.rpf', 'regions'), archive('levels.rpf/levels/americas/pedschedules.rpf', 'schedules'), entries([...AI.map(n => ['ai', `data.rpf/data/ai/${n}.zmt`]), ...scenario('info').map(e => ['info', e]), ...scenario('conditionalanims').map(e => ['ca', e])])]);
}
// The files name a prop by the 64-bit hash of its model: the hash of every prop name there is, once, by vicerpf.
const N64 = path.join(CACHE, 'props64.json');
if (!fs.existsSync(N64)) {
  const names = [...new Set(Object.values(JSON.parse(fs.readFileSync(path.join(ROOT, 'mcp/knowledge/raw/game/names.json'), 'utf8')).names))].filter(n => /^(?:prop|p|w)_/.test(n)), of = {};
  const parts = Array.from({ length: Math.ceil(names.length / 600) }, (_, i) => names.slice(i * 600, i * 600 + 600));
  await Promise.all(Array.from({ length: 5 }, async () => { while (parts.length) { const part = parts.pop(); await new Promise((done, fail) => execFile(VICERPF, ['hash', 'name64', ...part], { maxBuffer: 1 << 26 }, (e, out) => { if (e) return fail(e); out.trim().split(/\r?\n/).forEach((h, i) => { of[h.toUpperCase().slice(2)] = part[i]; }); done(); })); } }));
  fs.writeFileSync(N64, JSON.stringify(of));
  log(`${names.length} prop names hashed`);
}
const made = buildVenues(CACHE, log);
log(JSON.stringify(made));
