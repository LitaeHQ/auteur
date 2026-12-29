// A mouth that speaks, as values over time: from the mouth shapes a Windows voice names while it speaks (exact to the sound), or from
// the sound alone. Plain arithmetic; mcp/lang/modules/face_hold.mjs puts it on a face, face_hold.cpp works it out at any time.
//
// The shapes are the 22 of the Windows speech interface. Each is a set of channels of the face. A shape is reached a little before its sound,
// as lips are, and one runs into the next; only the closed lips of p, b and m and the lip under the teeth of f and v
// are always reached in full, because their absence is what the eye sees first.
import fs from 'node:fs';
import { fft, readWav } from './sound_measure.mjs';

export const MOUTH_FPS = 60;
// jaw 1 open as in a yawn, about 60 mm at the lips, of which speech uses a third; round: lips forward and narrow; funnel: forward and open; wide: corners out; press: closed; tuck: lower lip under the teeth; part: lips apart
// without the jaw; tongue: its tip up.
const shape = (jaw, more = {}) => ({ jaw, round: 0, funnel: 0, wide: 0, press: 0, tuck: 0, part: 0, tongue: 0, ...more });
export const SHAPES = [
  shape(0),                                             // 0 silence
  shape(0.23, { wide: 0.15, part: 0.2 }),               // 1 a in cat, about
  shape(0.34, { part: 0.15 }),                          // 2 father
  shape(0.29, { funnel: 0.45 }),                        // 3 thought
  shape(0.2, { wide: 0.25, part: 0.25 }),               // 4 bed, but
  shape(0.14, { funnel: 0.3, part: 0.1 }),              // 5 bird
  shape(0.11, { wide: 0.5, part: 0.3 }),                // 6 see, sit
  shape(0.09, { round: 0.8 }),                          // 7 too, we
  shape(0.2, { round: 0.6, funnel: 0.15 }),             // 8 go
  shape(0.3, { funnel: 0.3 }),                          // 9 now
  shape(0.23, { funnel: 0.45 }),                        // 10 boy
  shape(0.29, { wide: 0.25, part: 0.2 }),               // 11 my
  shape(0.15, { part: 0.15 }),                          // 12 h
  shape(0.11, { round: 0.35, funnel: 0.2 }),            // 13 r
  shape(0.14, { part: 0.2, tongue: 0.8 }),              // 14 l
  shape(0.03, { wide: 0.3, part: 0.45 }),               // 15 s, z
  shape(0.06, { funnel: 0.6, part: 0.3 }),              // 16 sh, ch, j
  shape(0.09, { part: 0.3, tongue: 0.6 }),              // 17 th
  shape(0.04, { tuck: 0.8, part: 0.2 }),                // 18 f, v
  shape(0.08, { part: 0.3, tongue: 0.7 }),              // 19 d, t, n
  shape(0.12, { part: 0.25 }),                          // 20 k, g, ng
  shape(0, { press: 0.7 }),                             // 21 p, b, m
];
const FULL = new Set([18, 21]);
const PARTS = Object.keys(SHAPES[0]);
// What a part of a shape does to the channels: [channel, how many numbers it has, what they are for a part of 1].
const both = (name, part, k) => ['l_', 'r_'].map(s => [s + name, 1, { [part]: [k] }]);
export const CHANNELS = [
  ['jaw', 2, { jaw: [0, -1] }],
  ...both('upperlip_pucker', 'round', 1), ...both('lowerlip_pucker', 'round', 1),
  ...both('upperlip_funnel', 'funnel', 1), ...both('lowerlip_funnel', 'funnel', 1),
  ...both('lipcorner_dimpler', 'wide', 0.6),
  ...both('upperlip_press', 'press', 0.6), ...both('lowerlip_press', 'press', 0.6),
  ...both('lowerlip_suck', 'tuck', 1), ...both('upperlip_raiser', 'part', 0.5), ...both('lowerlip_depressor', 'part', 0.8),
  // The game keeps lips together, whatever the jaw does, by a value of 1 here, which a face has unless a clip says otherwise. A mouth
  // that speaks lets go of it, but for p, b and m.
  ...both('upperlip_together_part', 'press', 1 / 0.7), ...both('lowerlip_together_part', 'press', 1 / 0.7),
];

const smooth = x => x * x * (3 - 2 * x), clamp = (x, a, b) => Math.min(b, Math.max(a, x));

// [[seconds from, shape, seconds]] of a voice: what the Windows voice names. The places it gives are counted at another rate than the
// sound it writes; how long each lasts is right, so the places are made of those.
export function placed(named, seconds) {
  let at = 0;
  const l = named.map(([id, ms]) => { const r = [at, id, ms / 1000]; at += ms / 1000; return r; });
  const k = at > 0 && seconds > 0 ? seconds / at : 1;
  return Math.abs(k - 1) < 0.1 ? l.map(([t, id, d]) => [t * k, id, d * k]) : l;
}

// Shapes in time to the parts over time.
export function overTime(list, seconds, fps = MOUTH_FPS) {
  const keys = [];                                         // { t, v, w }: a shape stands in full at t; w: how much of the mouth is the speech's
  for (const [t, id, d] of list) {
    const v = SHAPES[id] ?? SHAPES[0];
    if (!id) {                                             // a pause: the mouth is the face's own again when it lasts
      if (d > 0.3) keys.push({ t: t + 0.09, v, w: 0 }, { t: t + d - 0.13, v, w: 0 }); else keys.push({ t: t + d / 2, v, w: 1 });
      continue;
    }
    if (FULL.has(id)) { const hold = Math.min(d * 0.25, 0.03); keys.push({ t: t + d * 0.4 - hold, v, w: 1 }, { t: t + d * 0.4 + hold, v, w: 1 }); } else keys.push({ t: t + d * 0.4, v, w: 1 });
  }
  if (!keys.length || keys[0].t > 0) keys.unshift({ t: 0, v: SHAPES[0], w: 0 });
  keys.push({ t: Math.max(seconds, keys.at(-1).t + 0.1), v: SHAPES[0], w: 0 });
  const frames = Math.max(2, Math.round(seconds * fps) + 1), out = [];
  for (let i = 0, k = 0; i < frames; i++) {
    const t = i / fps;
    while (k < keys.length - 2 && keys[k + 1].t <= t) k++;
    const a = keys[k], b = keys[k + 1], x = smooth(clamp((t - a.t) / Math.max(1e-3, b.t - a.t), 0, 1));
    // A pause has no shape of its own: only how much shows goes, so the lips do not close on the way out of a word.
    const from = a.w ? a.v : b.v, to = b.w ? b.v : a.v;
    out.push({ w: a.w + (b.w - a.w) * x, ...Object.fromEntries(PARTS.map(p => [p, from[p] + (to[p] - from[p]) * x])) });
  }
  return { fps, seconds: (frames - 1) / fps, frames: out };
}

// From the sound alone: how loud it is opens the jaw, where its tone lies (dark: oo, bright: ee) rounds or widens the lips, hiss brings
// the teeth together, and a short dip between two loud places is a closed mouth. It cannot tell every sound, only what the eye expects.
export function fromSound(sound, fps = MOUTH_FPS) {
  const { rate, mono } = typeof sound === 'string' ? readWav(sound) : sound, seconds = mono.length / rate, frames = Math.max(2, Math.round(seconds * fps) + 1);
  const size = 2 ** Math.round(Math.log2(rate * 0.03)), rows = [];
  for (let i = 0; i < frames; i++) {
    const mid = Math.round(i / fps * rate), re = new Float64Array(size), im = new Float64Array(size);
    let e = 0;
    for (let k = 0; k < size; k++) { const v = mono[mid - size / 2 + k] ?? 0; e += v * v; re[k] = v * (0.5 - 0.5 * Math.cos(2 * Math.PI * k / size)); }
    fft(re, im);
    const sum = (lo, hi, by = () => 1) => { let s = 0; for (let k = Math.max(1, Math.round(lo * size / rate)); k < Math.min(size / 2, hi * size / rate); k++) s += (re[k] ** 2 + im[k] ** 2) * by(k * rate / size); return s; };
    const all = sum(80, 10000) + 1e-12, upper = sum(800, 3000);
    rows.push({ db: 10 * Math.log10(e / size + 1e-10), hiss: sum(3500, 10000) / all, bright: upper > 0 ? sum(800, 3000, f => f) / upper : 1500 });
  }
  const loud = [...rows].map(r => r.db).sort((a, b) => a - b)[Math.floor(rows.length * 0.95)], top = Math.max(loud, -60);
  const speaks = rows.map(r => clamp((r.db - (top - 32)) / 8, 0, 1));
  const near = (i, d) => { let m = 0; for (let k = Math.max(0, i - d); k <= Math.min(rows.length - 1, i + d); k++) m = Math.max(m, speaks[k]); return m; };
  const out = rows.map((r, i) => {
    const on = clamp((r.db - (top - 26)) / 24, 0, 1), hiss = clamp((r.hiss - 0.35) / 0.35, 0, 1), voice = on * (1 - hiss), bright = clamp((r.bright - 1500) / 700, -1, 1);
    const around = near(i, Math.round(fps * 0.12)), shut = around * (1 - speaks[i]);
    return { w: near(i, Math.round(fps * 0.15)), ...shape(0.35 * voice * (1 - 0.35 * Math.abs(bright)), { round: voice * 0.7 * Math.max(0, -bright), wide: voice * 0.5 * Math.max(0, bright), press: 0.6 * shut, part: 0.25 * voice + 0.45 * hiss * on }) };
  });
  // Lips have weight: no shape changes within a frame.
  const soft = out.map((_, i) => { const r = {}; for (const p of ['w', ...PARTS]) { let s = 0, n = 0; for (let k = -2; k <= 2; k++) { const q = out[i + k]; if (q) { const g = 3 - Math.abs(k); s += q[p] * g; n += g; } } r[p] = s / n; } return r; });
  return { fps, seconds: (frames - 1) / fps, frames: soft };
}

// Several lines of one mouth as one: [{ from: the second it begins at, rows }]. Between them the mouth is the face's own. Where two
// overlap, the later one speaks.
export function joined(lines, seconds, fps = MOUTH_FPS) {
  const width = CHANNELS.reduce((n, c) => n + c[1] + 1, 0), frames = Math.max(2, Math.round(seconds * fps) + 1), values = new Float32Array(frames * width);
  for (const { from, rows } of [...lines].sort((a, b) => a.from - b.from)) for (let i = Math.max(0, Math.ceil(from * fps)); i < frames; i++) {
    const x = (i / fps - from) * rows.fps, a = Math.floor(x), u = x - a;
    if (a + 1 >= rows.frames) break;
    for (let k = 0; k < width; k++) values[i * width + k] = rows.values[a * width + k] * (1 - u) + rows.values[(a + 1) * width + k] * u;
  }
  return { fps, seconds: (frames - 1) / fps, frames, channels: CHANNELS.map(([name, n]) => ['face_' + name, n]), values };
}

// The rows the addon takes: for every channel how much of it shows, then its numbers. strength: how far the mouth moves (1: as it is).
export function rowsOf({ fps, seconds, frames }, { strength = 1 } = {}) {
  const width = CHANNELS.reduce((n, c) => n + c[1] + 1, 0), values = new Float32Array(frames.length * width);
  frames.forEach((f, i) => {
    let at = i * width;
    for (const [, n, by] of CHANNELS) for (let k = -1; k < n; k++) { if (k < 0) { values[at++] = f.w; continue; } let v = 0; for (const [p, to] of Object.entries(by)) v += f[p] * to[k] * (p === 'press' || p === 'tuck' ? 1 : strength); values[at++] = clamp(v, -1.5, 1.5); }
  });
  return { fps, seconds, frames: frames.length, channels: CHANNELS.map(([name, n]) => ['face_' + name, n]), values };
}
export const save = (rows, file) => fs.writeFileSync(file, Buffer.from(rows.values.buffer, rows.values.byteOffset, rows.values.byteLength));
