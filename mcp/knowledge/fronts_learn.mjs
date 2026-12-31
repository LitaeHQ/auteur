// Learns what a front looks like, for fronts.mjs. It learns from two things: how the game's own rooms put props with their back to the
// wall, and props that were judged from pictures (raw/game/front-labels.json, local; no answer is looked up there, it only teaches).
// The result is numbers and words, front-weights.json. Run: node mcp/knowledge/fronts_learn.mjs [--check] (--check: how well it does
// on props it did not learn from, eight times an eighth of them).
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { familyOf, sideScores, hasNumbers, moreNumbers, wordsOf, rowsOnFile, tally, familiesOf, wordMeans, judge } from './fronts.mjs';

const sum = a => a.reduce((s, v) => s + v, 0), sigmoid = v => 1 / (1 + Math.exp(-v));
const seeded = seed => () => (seed = (seed * 48271) % 2147483647) / 2147483647;

// Logistic regression with a penalty on big weights. rows: { at: [index], v: [value] } or arrays; the last weight is the constant.
function logistic(rows, y, w, n, C, rounds = 600) {
  const sparse = !Array.isArray(rows[0]), W = new Float64Array(n + 1), Y = new Float64Array(n + 1), g = new Float64Array(n + 1);
  const each = sparse ? (r, f) => { for (let j = 0; j < r.at.length; j++) f(r.at[j], r.v[j]); f(n, 1); } : (r, f) => { for (let j = 0; j < n; j++) f(j, r[j]); f(n, 1); };
  let L = 0; { let u = new Float64Array(n + 1).fill(1); for (let k = 0; k < 12; k++) { const m = new Float64Array(n + 1); rows.forEach((r, i) => { let s = 0; each(r, (j, v) => { s += v * u[j]; }); each(r, (j, v) => { m[j] += w[i] * s * v; }); }); L = Math.hypot(...m); u = m.map(v => v / L); } }
  const step = 1 / (C * L * 0.27 + 1); let t = 1;
  for (let it = 0; it < rounds; it++) {
    g.fill(0); for (let j = 0; j < n; j++) g[j] = Y[j];
    rows.forEach((r, i) => { let s = 0; each(r, (j, v) => { s += v * Y[j]; }); const e = C * w[i] * (sigmoid(s) - y[i]); each(r, (j, v) => { g[j] += e * v; }); });
    const t2 = (1 + Math.sqrt(1 + 4 * t * t)) / 2, b = (t - 1) / t2; t = t2;
    for (let j = 0; j <= n; j++) { const next = Y[j] - step * g[j]; Y[j] = next + b * (next - W[j]); W[j] = next; }
  }
  return [...W];
}
// Many small trees, each on what the ones before it got wrong. A tree: [feature, value, .., leaf] by level, three levels deep.
function boost(X, y, w, { trees = 150, rate = 0.05, least = 12, calm = 3, bins = 32, seed = 5 } = {}) {
  const n = X.length, m = X[0].length, next = seeded(seed), cut = Array.from({ length: m }, (_, j) => { const s = X.map(x => x[j]).sort((a, b) => a - b), c = []; for (let b = 1; b < bins; b++) { const v = s[Math.floor(b * n / bins)]; if (!c.length || v > c.at(-1)) c.push(v); } return c; });
  const B = X.map(x => Uint8Array.from(x, (v, j) => { let b = 0; while (b < cut[j].length && v >= cut[j][b]) b++; return b; }));
  const p0 = sum(y.map((v, i) => v * w[i])) / sum(w), F = new Float64Array(n).fill(Math.log(p0 / (1 - p0))), out = { start: F[0], trees: [] };
  for (let k = 0; k < trees; k++) {
    const G = new Float64Array(n), H = new Float64Array(n); for (let i = 0; i < n; i++) { const p = sigmoid(F[i]); G[i] = w[i] * (y[i] - p); H[i] = w[i] * p * (1 - p); }
    const use = Array.from({ length: m }, (_, j) => j).filter(() => next() < 0.5), node = new Uint8Array(n), tree = [];
    for (let level = 0; level < 3; level++) {
      const N = 1 << level, best = Array.from({ length: N }, () => ({ gain: 1e-6, j: -1, c: 0 }));
      for (const j of use) {
        const h = new Float64Array(N * bins * 3); for (let i = 0; i < n; i++) { const o = (node[i] * bins + B[i][j]) * 3; h[o] += G[i]; h[o + 1] += H[i]; h[o + 2] += w[i]; }
        for (let q = 0; q < N; q++) {
          let g = 0, e = 0, c = 0; for (let b = 0; b < bins; b++) { const o = (q * bins + b) * 3; g += h[o]; e += h[o + 1]; c += h[o + 2]; }
          let a = 0, d = 0, s = 0; for (let b = 0; b < cut[j].length; b++) { const o = (q * bins + b) * 3; a += h[o]; d += h[o + 1]; s += h[o + 2]; if (s < least || c - s < least) continue; const gain = a * a / (d + calm) + (g - a) ** 2 / (e - d + calm) - g * g / (e + calm); if (gain > best[q].gain) best[q] = { gain, j, c: cut[j][b] }; }
        }
      }
      best.forEach((b, q) => { tree[(1 << level) - 1 + q] = [b.j, b.c]; });
      for (let i = 0; i < n; i++) { const b = best[node[i]]; node[i] = node[i] * 2 + (b.j >= 0 && X[i][b.j] >= b.c ? 1 : 0); }
    }
    const a = new Float64Array(8), d = new Float64Array(8); for (let i = 0; i < n; i++) { a[node[i]] += G[i]; d[node[i]] += H[i]; }
    const leaves = [...a].map((v, q) => Math.round(rate * v / (d[q] + calm) * 1e5) / 1e5); for (let i = 0; i < n; i++) F[i] += leaves[node[i]];
    out.trees.push([...tree.flat().map(v => Math.round(v * 1e5) / 1e5), ...leaves]);
  }
  return out;
}
// Which side is the front, given that there is one: each side gets a number, and the front's has to be the highest.
function wayOf(list, scale) {
  const n = scale.length, w = new Float64Array(n), speed = new Float64Array(n), all = sum(list.map(d => d.weight));
  for (let it = 0; it < 500; it++) {
    const g = w.map(v => -0.01 * v);
    for (const d of list) { const s = d.sides.map(x => { let r = 0; for (let k = 0; k < n; k++) r += w[k] * x[k] / scale[k]; return r; }), m = Math.max(...s), e = s.map(v => Math.exp(v - m)), t = sum(e), q = sum(d.fronts.map(i => e[i])); for (let i = 0; i < 4; i++) { const f = ((d.fronts.includes(i) ? e[i] / q : 0) - e[i] / t) * d.weight / all; if (f) for (let k = 0; k < n; k++) g[k] += f * d.sides[i][k] / scale[k]; } }
    for (let k = 0; k < n; k++) { speed[k] = 0.9 * speed[k] + 0.3 * g[k]; w[k] += speed[k]; }
  }
  return [...w].map((v, k) => v / scale[k]);
}
const spread = X => { const n = X.length, mid = X[0].map((_, j) => sum(X.map(x => x[j])) / n); return { mid, wide: mid.map((m, j) => Math.sqrt(sum(X.map(x => (x[j] - m) ** 2)) / n) + 1e-6) }; };
const even = ({ mid, wide }, x) => x.map((v, j) => Math.max(-4, Math.min(4, (v - mid[j]) / wide[j])));

// rows: every prop as rowsOnFile() gives it. labels: { name: [sides 0..3, -1 for none; the first is the likeliest] }. skip: families it must not learn from.
export function learn(rows, labels = {}, { skip = new Set(), rooms = 0.15 } = {}) {
  const families = familiesOf(rows), clear = [], often = [], count = new Map(), one = k => count.set(k, (count.get(k) || 0) + 1);
  for (const r of rows) {
    const of = familyOf(r.name), t = tally(r.walls); if (skip.has(of)) continue;
    if (t.n >= 3 && t.share >= 0.8) { clear.push({ sides: r.sides, fronts: [t.front], key: 'c' + of }); one('c' + of); }
    if (t.n >= 5 && (t.share >= 0.9 || t.share < 0.6)) { const has = t.share >= 0.9 ? 1 : 0; often.push({ r, has, key: has + of }); one(has + of); }
  }
  const marked = rows.filter(r => labels[r.name] && !skip.has(familyOf(r.name))); if (clear.length < 20 || often.length + marked.length < 40) return null;
  for (const d of clear) d.weight = 0.3 / count.get(d.key);
  for (const r of marked) { const f = labels[r.name].filter(i => i >= 0); if (f.length) clear.push({ sides: r.sides, fronts: f, weight: f.length === labels[r.name].length ? 1 : 0.4 }); }
  const n = rows[0].sides[0].length, scale = Array.from({ length: n }, (_, k) => { let s = 0, q = 0; for (const r of rows) for (const x of r.sides) { s += x[k]; q += x[k] * x[k]; } const c = rows.length * 4; return Math.sqrt(Math.max(0, q / c - (s / c) ** 2)) + 1e-6; });
  const way = wayOf(clear, scale), I = [], y = [], w = [];
  for (const r of marked) { const l = labels[r.name], none = l.includes(-1), front = l.some(i => i >= 0); if (none && front) { const p = l[0] === -1 ? 0.35 : 0.65; I.push(r, r); y.push(1, 0); w.push(p, 1 - p); } else { I.push(r); y.push(front ? 1 : 0); w.push(1); } }
  for (const d of often) { I.push(d.r); y.push(d.has); w.push(rooms / count.get(d.key)); }
  const learned = { way }, first = r => hasNumbers(r, sideScores(r, learned, families), families);
  // A first look by numbers alone, then what each word of a name stands for: what the first look says of all the props that have it.
  const D = I.map(first), norm = spread(D), base = { ...norm, w: logistic(D.map(x => even(norm, x)), y, w, D[0].length, 0.05) }; learned.first = base;
  // Only words that eight families share: they say something of others, and a brand or a place of the game does not get into the file.
  const heard = new Map(); for (const r of new Set(I)) for (const v of wordsOf(r)) (heard.get(v) ?? heard.set(v, new Set()).get(v)).add(familyOf(r.name));
  const list = [...heard].filter(q => q[1].size >= 8).map(q => q[0]), at = new Map(list.map((v, i) => [v, i])), bag = r => { const a = wordsOf(r).map(v => at.get(v)).filter(v => v !== undefined); return { at: a, v: a.map(() => 1) }; }, S = I.map(bag), train = keep => logistic(keep.map(i => S[i]), keep.map(i => y[i]), keep.map(i => w[i]), list.length, 0.3, 250);
  const W = train(I.map((_, i) => i)); learned.words = Object.fromEntries(list.map((v, i) => [v, W[i]]).filter(q => Math.abs(q[1]) > 0.02)); learned.wordless = W.at(-1);
  // How much to trust the words is learned from props whose words were not in the lesson.
  const group = new Map(), next = seeded(11), part = I.map(r => { const f = familyOf(r.name); if (!group.has(f)) group.set(f, Math.floor(next() * 5)); return group.get(f); }), said = new Float64Array(I.length);
  for (let g = 0; g < 5; g++) { const q = train(I.map((_, i) => i).filter(i => part[i] !== g)); I.forEach((r, i) => { if (part[i] === g) said[i] = sum(S[i].at.map(j => q[j])) + q.at(-1); }); }
  const means = wordMeans(rows, learned, families), E = I.map((r, i) => moreNumbers(r, D[i], learned, means, said[i])), norm2 = spread(E), Z = E.map(x => even(norm2, x));
  learned.has = { ...norm2, w: logistic(Z, y, w, E[0].length, 0.05) }; learned.trees = boost(Z, y, w);
  learned.from = { rooms: often.length, judged: marked.length };
  return { learned, means, families };
}
// How right it is on props it did not learn from: [{ name, says: front | null, sure, ok }].
export function check(rows, labels, parts = 8, uses = {}, only = null) {
  const names = rows.filter(r => labels[r.name]).map(r => r), group = new Map(), next = seeded(7), out = [];
  for (const r of names) { const f = familyOf(r.name); if (!group.has(f)) group.set(f, Math.floor(next() * parts)); }
  for (let g = 0; g < parts; g++) if (!only || only.includes(g)) { const skip = new Set([...group].filter(q => q[1] === g).map(q => q[0])), k = learn(rows, labels, { skip }); for (const r of names) if (skip.has(familyOf(r.name))) { const a = judge(r, k.learned, k.families, uses[r.name], k.means), l = labels[r.name], says = a.front === null ? -1 : a.front / 90; out.push({ name: r.name, says, best: a.best / 90, raw: a.raw, sure: a.sure, ok: l.includes(says), side: l.includes(a.best / 90), label: l }); } }
  return out;
}
// From how sure on the answers are right: the lowest limit above which `share` of them were, for "this side" and for "none" apart.
export function limits(tried, share = 0.96) {
  const one = list => { let good = 0, least = 1; [...list].sort((a, b) => b.sure - a.sure).forEach((t, i, all) => { good += t.ok ? 1 : 0; if (i >= 29 && good / (i + 1) >= share && (i + 1 === all.length || all[i + 1].sure < t.sure)) least = t.sure; }); return Math.ceil(least * 100) / 100; };
  return { front: one(tried.filter(t => t.says >= 0)), none: one(tried.filter(t => t.says < 0)) };
}
// Numbers of five digits do.
const short = v => typeof v === 'number' ? Number(v.toPrecision(5)) : Array.isArray(v) ? v.map(short) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, short(x)])) : v;

const here = fileURLToPath(import.meta.url);
if (process.argv[1] && fs.realpathSync(process.argv[1]).toLowerCase() === here.toLowerCase()) {
  const labels = JSON.parse(fs.readFileSync(new URL('raw/game/front-labels.json', import.meta.url), 'utf8')), at = process.argv.indexOf('--parts');
  const known = rowsOnFile(); if (!known) throw new Error('raw/game/shapes.json, types.json, names.json or interior-entities.json is missing');
  if (at > 0) process.stdout.write(JSON.stringify(check(known.rows, labels, 8, known.uses, process.argv[at + 1].split(',').map(Number))));
  else {
    const parts = await Promise.all(['0,1', '2,3', '4,5', '6,7'].map(p => new Promise((yes, no) => { let out = ''; const c = spawn(process.execPath, [here, '--parts', p], { stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true }); c.stdout.on('data', d => { out += d; }); c.on('close', code => (code ? no(new Error(`part ${p} ended with ${code}`)) : yes(JSON.parse(out)))); })));
    const tried = parts.flat(), least = limits(tried), tell = (what, l) => console.log(`${what}: ${l.filter(t => t.ok).length} of ${l.length} right`), says = t => t.sure >= (t.says < 0 ? least.none : least.front);
    tell('all, without a limit', tried); tell(`a side, from ${least.front} on`, tried.filter(t => t.says >= 0 && says(t))); tell(`none, from ${least.none} on`, tried.filter(t => t.says < 0 && says(t))); console.log(`not sure: ${tried.filter(t => !says(t)).length} of ${tried.length}`);
    if (!process.argv.includes('--check')) { fs.writeFileSync(new URL('front-weights.json', import.meta.url), JSON.stringify(short({ ...learn(known.rows, labels).learned, least })) + '\n'); console.log('front-weights.json written'); }
  }
}
