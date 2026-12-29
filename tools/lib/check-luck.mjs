// What makes a check pass on one day and fail on the next, as far as its text shows it. docs/testing.md has the whole rule.
//
//   node tools/lib/check-luck.mjs            what is found, against what is known
//   node tools/lib/check-luck.mjs --lower    writes the known list anew: entries go down or away, none is added or goes up
//
// A check may say why it has to wait for a fixed time (it shows that something does NOT happen, or lasts): waits: 'why'.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const KNOWN = path.join(path.dirname(fileURLToPath(import.meta.url)), 'check-luck-known.json');
export const MOST = 2500;

const PICTURE = /\bshot\s*\(|\bcapture\.(sheet|clip|burst|still|observe)\s*\(|\bfilm\.shoot/, LIGHT = /\bgame\.setClock\s*\(|\bgame\.weather\s*\(\s*["'`]/;
// Sleeps that a loop repeats until something is so are how a condition is waited for: only those written in a row count.
export function luckOf(c) {
  const code = c.code ?? '', out = {};
  const loops = /(?:while|for)\s*\([^{}]*\)\s*(?:\{[^{}]*\}|[^;{}]*;)/g, waits = [...code.replace(/\/\/[^\n]*/g, '').replace(loops, '').matchAll(/(?<![\w.])sleep\(\s*(\d+)\s*\)/g)].reduce((n, m) => n + Number(m[1]), 0);
  if (waits > MOST && !c.waits) out.waitsMs = waits;
  if (PICTURE.test(code) && LIGHT.test(code) && !/\bcam\.steady\s*\(/.test(code)) out.light = true;
  if (/\bvision\.(diff|tones|colourIn)\b/.test(code) && [...code.matchAll(/\bshot\(\{[^}]*\}/g)].some(m => !/\bfresh\b|\bfocus\b|\.\.\./.test(m[0]))) out.stale = true;
  return Object.keys(out).length ? out : null;
}
// What a check has that is not on the list, or has more of than the list allows.
export function worse(found, known) {
  const out = [];
  for (const [name, f] of Object.entries(found)) {
    const k = known[name] ?? {};
    if (f.waitsMs > (k.waitsMs ?? 0)) out.push(`${name}: waits ${f.waitsMs / 1000} s by the clock (${k.waitsMs ? `known: ${k.waitsMs / 1000}` : `at most ${MOST / 1000}`}). Wait for what has to be true with until(), or say why it cannot be: waits: 'why'.`);
    if (f.stale && !k.stale) out.push(`${name}: compares pictures and takes one without fresh: true. That may be the frame from before the change.`);
    if (f.light && !k.light) out.push(`${name}: changes the hour or the weather and takes a picture without cam.steady(). The light settles for up to nine seconds after that.`);
  }
  return out;
}
// Natives a check asks for by a name this game does not have: written without a run in the game, it can only fail there.
const NAMED = /(?:\bnative\.|\.\$\.)([A-Z_][A-Z0-9_]{4,})\s*\(|\bnative\.?(?:call)?\(\s*\[?\s*["'`]([A-Z_][A-Z0-9_]{4,})["'`]|\[\s*["'`]([A-Z_][A-Z0-9_]{4,}_[A-Z0-9_]+)["'`]\s*[,\]]|\bname:\s*["'`]([A-Z_][A-Z0-9_]{4,}_[A-Z0-9_]+)["'`]/g;
export function strangers(checks, has) {
  const out = [];
  for (const c of checks) for (const n of new Set([...(c.code ?? '').matchAll(NAMED)].map(m => m[1] ?? m[2] ?? m[3] ?? m[4])))
    if (!/^(SKEL|INPUT|BONETAG)_|NO_SUCH/.test(n) && !has(n)) out.push(`${c.name}: there is no native ${n} in this game. native.find("words") names the ones there are.`);
  return out;
}
export async function hasNative() {
  const { Natives } = await import('../../mcp/natives.mjs'), N = new Natives();
  return N.load(1794606036) ? n => [n, '_' + n, n.replace(/^_/, '')].some(x => N.byName.has(x)) : null;
}
export async function gameChecks() {
  const { CORE_CHECKS } = await import('./core-checks.mjs'), { MODULES } = await import('../../mcp/lang/modules.mjs');
  return [...CORE_CHECKS, ...MODULES.flatMap(m => m.checks.map(c => ({ ...c, name: `${m.name}: ${c.name}` })))].filter(c => !c.in || c.in.includes('game'));
}
export const foundIn = checks => Object.fromEntries(checks.map(c => [c.name, luckOf(c)]).filter(x => x[1]));

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const checks = await gameChecks(), has = await hasNative(), odd = has ? strangers(checks, has) : [];
  const found = foundIn(checks), first = !fs.existsSync(KNOWN), known = first ? found : JSON.parse(fs.readFileSync(KNOWN, 'utf8')), bad = [...worse(found, known), ...odd];
  if (process.argv.includes('--lower')) {
    const next = Object.fromEntries(Object.entries(known).filter(([n]) => found[n]).map(([n, k]) => [n, { ...(k.waitsMs && found[n].waitsMs && { waitsMs: Math.min(k.waitsMs, found[n].waitsMs) }), ...(k.light && found[n].light && { light: true }) }]).filter(([, k]) => Object.keys(k).length).sort((a, b) => a[0].localeCompare(b[0])));
    fs.writeFileSync(KNOWN, JSON.stringify(next, null, 1) + '\n'); console.log(`${Object.keys(next).length} checks on the list`);
  }
  for (const b of bad) console.log(b);
  console.log(`${Object.keys(found).length} checks depend on a fixed wait or on light that settles; ${bad.length} more than is known`); process.exit(bad.length ? 1 : 0);
}
