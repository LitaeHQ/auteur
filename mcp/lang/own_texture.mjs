// A material's own picture in another colour: read from the game's texture stores, its middle colour moved to the one that
// was asked while light, dark, grain and holes stay, and written as bare pixels the addon makes a texture of
// (materials.set with texture.pixels, addon/src/engine/materials.cpp). Nothing here talks to the game.
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

export const toLight = v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
export const toByte = v => Math.round(255 * Math.max(0, Math.min(1, v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)));
const LIGHT = Float64Array.from({ length: 256 }, (_, i) => toLight(i / 255));
// Light to a byte by table: 4,096 steps of its square root are finer than a byte everywhere.
const BYTE = Uint8Array.from({ length: 4097 }, (_, i) => toByte((i / 4096) ** 2));
const byteOf = v => BYTE[Math.round(Math.sqrt(v <= 0 ? 0 : v >= 1 ? 1 : v) * 4096)];
export const brightness = c => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

// An 8-bit PNG without interlacing (what vicerpf writes): { width, height, data } with four bytes a point.
export function readPng(b) {
  if (b.toString('latin1', 1, 4) !== 'PNG') throw new Error('not a PNG');
  let at = 8, head = null, palette = null, clear = null; const idat = [];
  while (at < b.length) {
    const n = b.readUInt32BE(at), type = b.toString('latin1', at + 4, at + 8), d = b.subarray(at + 8, at + 8 + n);
    if (type === 'IHDR') head = d; else if (type === 'PLTE') palette = d; else if (type === 'tRNS') clear = d; else if (type === 'IDAT') idat.push(d); else if (type === 'IEND') break;
    at += 12 + n;
  }
  const width = head.readUInt32BE(0), height = head.readUInt32BE(4), kind = head[9], per = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[kind];
  if (head[8] !== 8 || head[12] || !per) throw new Error(`a PNG of ${head[8]} bits, kind ${kind}, is not read here`);
  const raw = zlib.inflateSync(Buffer.concat(idat)), row = width * per, line = Buffer.alloc(row), data = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    const from = y * (row + 1), filter = raw[from];
    for (let x = 0; x < row; x++) {
      const up = y ? line[x] : 0, left = x >= per ? raw[from + 1 + x - per] : 0;
      let add = 0;
      if (filter === 1) add = left; else if (filter === 2) add = up; else if (filter === 3) add = (left + up) >> 1;
      else if (filter === 4) { const corner = y && x >= per ? raw[from - row - 1 + 1 + x - per] : 0, p = left + up - corner, a = Math.abs(p - left), c = Math.abs(p - up), e = Math.abs(p - corner); add = a <= c && a <= e ? left : c <= e ? up : corner; }
      raw[from + 1 + x] = (raw[from + 1 + x] + add) & 255;
    }
    raw.copy(line, 0, from + 1, from + 1 + row);
    for (let x = 0; x < width; x++) {
      const i = from + 1 + x * per, o = (y * width + x) * 4;
      if (kind === 3) { const k = raw[i]; data[o] = palette[k * 3]; data[o + 1] = palette[k * 3 + 1]; data[o + 2] = palette[k * 3 + 2]; data[o + 3] = clear?.[k] ?? 255; }
      else { data[o] = raw[i]; data[o + 1] = raw[per > 2 ? i + 1 : i]; data[o + 2] = raw[per > 2 ? i + 2 : i]; data[o + 3] = per === 4 ? raw[i + 3] : per === 2 ? raw[i + 1] : 255; }
    }
  }
  return { width, height, data };
}

// The mean light of a picture, as far as it is seen (its alpha), and how much its hues differ: 0 is one hue all over, which a
// tint alone can turn into any other; a print, a flag or rust on paint is over 0.15. used: a byte a point, where the model
// has this part of the picture on it at all (coverage()).
export function colourOf({ width, height, data }, used = null) {
  const sum = [0, 0, 0]; let n = 0;
  const step = Math.max(1, Math.floor(Math.sqrt(width * height / 65536)));
  const each = f => { for (let y = 0; y < height; y += step) for (let x = 0; x < width; x += step) { const i = y * width + x, w = data[i * 4 + 3] / 255 * (used ? used[i] : 1); if (w > 0.02) f(LIGHT[data[i * 4]], LIGHT[data[i * 4 + 1]], LIGHT[data[i * 4 + 2]], w); } };
  each((r, g, b, w) => { sum[0] += r * w; sum[1] += g * w; sum[2] += b * w; n += w; });
  if (!n) return { mean: [0, 0, 0], spread: 0, seen: 0 };
  const mean = sum.map(v => v / n), all = mean[0] + mean[1] + mean[2] || 1e-9; let off = 0;
  // Every point's share of red, green and blue against the mean's, weighed by its light: dark points have no hue to speak of.
  each((r, g, b, w) => { const s = r + g + b; if (s > 0) off += w * s * (Math.abs(r / s - mean[0] / all) + Math.abs(g / s - mean[1] / all) + Math.abs(b / s - mean[2] / all)); });
  return { mean, spread: off / (n * all), seen: n };
}

// The lightness most of a surface has: the middle of its points by lightness, each weighed by how much of it there is. rows:
// [lightness, weight]. The mean lies between a light and a dark stripe, where nothing is. Never far below the mean: on a black thing with some white
// everything else would go past white. And when a seventh or more of it is over six times as light, it is
// that part: a yellow plate on a black foot is a yellow sign.
export function middleOf(rows) {
  const s = rows.filter(r => r[1] > 0).sort((x, y) => x[0] - y[0]), all = s.reduce((n, r) => n + r[1], 0); if (!all) return 0;
  const mean = s.reduce((n, r) => n + r[0] * r[1], 0) / all, half = (list, whole) => { let at = 0; for (const [v, w] of list) { at += w; if (at >= whole / 2) return v; } return 0; };
  const most = half(s, all), light = s.filter(r => r[0] > most * 6), much = light.reduce((n, r) => n + r[1], 0);
  return much >= all * 0.15 ? half(light, much) : Math.max(most, mean * 0.35);
}
// How much a point is of the colour named by from, 0 to 1: the same hue, or for a grey, black or white the same lightness.
export function likeness(from) {
  const cube = c => c.map(Math.cbrt), parts = c => { const [r, g, b] = cube(c), x = r - g, y = (r + g) / 2 - b; return { l: (r + g + b) / 3, x, y, s: Math.hypot(x, y) }; };
  const F = parts(from.map(toLight)), step = (v, lo, hi) => { const t = Math.max(0, Math.min(1, (v - lo) / (hi - lo))); return t * t * (3 - 2 * t); };
  return c => {
    const P = parts(c);
    if (F.s < 0.08) return (1 - step(P.s, 0.08, 0.2)) * (1 - step(Math.abs(P.l - F.l), 0.18, 0.4));
    return step((P.x * F.x + P.y * F.y) / Math.max(1e-6, P.s * F.s), 0.6, 0.85) * step(P.s, 0.04, 0.11);
  };
}

// k times the asked colour. Over the top of what a texture can hold it goes to white, as a highlight does.
export function shade(want, k) { const top = Math.max(...want, 1e-4), m = top * k; if (m <= 1) return want.map(v => v * k); const past = Math.min(1, (m - 1) / 6); return want.map(v => { const c = v / top; return c + (1 - c) * past; }); }
// A bright colour has no room above it for what is lighter than the middle: the whole goes a little darker (a sixth at most),
// so that a yellow cloth keeps its weave and its yellow, and does not go white in half of its threads. high: how many times the middle the light tenth is.
export const roomFor = (want, high) => 1 - Math.max(0, Math.min(1, (high * Math.max(...want, 1e-4) - 1) / 0.4)) / 6;

// Every point becomes the asked colour times how light the point was against the middle. ref: that middle, when it is known
// from the whole surface (a tint, a coat of dirt over it); else the picture's own. from: only the points of that colour change.
export function recolour({ width, height, data }, rgb, { used = null, strength = 1, ref = null, from = null, room = null } = {}) {
  const want = rgb.map(toLight), n = width * height, rel = new Float32Array(n), like = from ? likeness(from) : null, part = like ? new Float32Array(n) : null, some = [], step = Math.max(1, Math.floor(Math.sqrt(n / 65536)));
  for (let i = 0; i < n; i++) { const o = i * 4, c = [LIGHT[data[o]], LIGHT[data[o + 1]], LIGHT[data[o + 2]]]; rel[i] = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; if (part) part[i] = like(c); }
  for (let y = 0; y < height; y += step) for (let x = 0; x < width; x += step) { const i = y * width + x, w = data[i * 4 + 3] / 255 * (used ? used[i] : 1) * (part ? part[i] : 1); if (w > 0.02) some.push([rel[i], w]); }
  let mid = ref ?? middleOf(some);
  if (mid < 1e-5) { if (ref == null) rel.fill(1); mid = 1; }
  for (let i = 0; i < n; i++) rel[i] = strength === 1 ? rel[i] / mid : (rel[i] / mid) ** strength;
  const high = some.length ? some.toSorted((x, y) => x[0] - y[0])[Math.floor(some.length * 0.9)][0] / mid : 1, gain = room ?? roomFor(want, high);
  const bytes = Array.from({ length: 1025 }, (_, i) => shade(want, i / 128).map(byteOf)), out = Buffer.alloc(n * 4);
  for (let i = 0; i < n; i++) {
    const k = rel[i] * gain, o = i * 4;
    // Dark points are kept fine: below half of the middle the table is too coarse for them.
    const c = k < 0.5 ? [byteOf(want[0] * k), byteOf(want[1] * k), byteOf(want[2] * k)] : bytes[Math.min(1024, Math.round(k * 128))];
    if (part && part[i] < 1) for (let j = 0; j < 3; j++) out[o + j] = byteOf(LIGHT[c[j]] * part[i] + LIGHT[data[o + j]] * (1 - part[i])); else { out[o] = c[0]; out[o + 1] = c[1]; out[o + 2] = c[2]; }
    out[o + 3] = data[o + 3];
  }
  return { width, height, data: out };
}

// Half as wide and high, in light, colour weighed by alpha: what shows through a hole does not bleed into the edge.
export function half({ width, height, data }) {
  const w = Math.max(1, width >> 1), h = Math.max(1, height >> 1), out = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let r = 0, g = 0, b = 0, a = 0, fr = 0, fg = 0, fb = 0;
    for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
      const o = (Math.min(height - 1, y * 2 + j) * width + Math.min(width - 1, x * 2 + i)) * 4, k = data[o + 3];
      const R = LIGHT[data[o]], G = LIGHT[data[o + 1]], B = LIGHT[data[o + 2]];
      r += R * k; g += G * k; b += B * k; a += k; fr += R; fg += G; fb += B;
    }
    const o = (y * w + x) * 4;
    out[o] = byteOf(a ? r / a : fr / 4); out[o + 1] = byteOf(a ? g / a : fg / 4); out[o + 2] = byteOf(a ? b / a : fb / 4); out[o + 3] = Math.round(a / 4);
  }
  return { width: w, height: h, data: out };
}

// BC7, mode 6: 16 points in 16 bytes, two ends of seven bits and one more, sixteen steps between them, alpha as well. A quarter of
// the memory of bare points; a recoloured picture is one hue from dark to light, which is what one line of colours holds.
const STEPS = [0, 4, 9, 13, 17, 21, 26, 30, 34, 38, 43, 47, 51, 55, 60, 64];
export function bc7({ width, height, data }) {
  const bw = Math.ceil(width / 4), bh = Math.ceil(height / 4), out = Buffer.alloc(bw * bh * 16), p = new Float64Array(64), index = new Uint8Array(16);
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
    const m = [0, 0, 0, 0];
    for (let i = 0; i < 16; i++) { const o = (Math.min(height - 1, by * 4 + (i >> 2)) * width + Math.min(width - 1, bx * 4 + (i & 3))) * 4; for (let c = 0; c < 4; c++) { p[i * 4 + c] = data[o + c]; m[c] += data[o + c] / 16; } }
    // The line through the points: a few turns of the power method on how they spread.
    const s = new Float64Array(16); for (let i = 0; i < 16; i++) for (let a = 0; a < 4; a++) for (let b = a; b < 4; b++) s[a * 4 + b] += (p[i * 4 + a] - m[a]) * (p[i * 4 + b] - m[b]);
    for (let a = 1; a < 4; a++) for (let b = 0; b < a; b++) s[a * 4 + b] = s[b * 4 + a];
    let v = [1, 1, 1, 1]; { let most = 0; for (let a = 0; a < 4; a++) if (s[a * 5] > most) { most = s[a * 5]; v = [0, 1, 2, 3].map(b => s[a * 4 + b]); } }
    for (let k = 0; k < 4; k++) { const q = [0, 1, 2, 3].map(a => s[a * 4] * v[0] + s[a * 4 + 1] * v[1] + s[a * 4 + 2] * v[2] + s[a * 4 + 3] * v[3]), l = Math.hypot(...q); if (l < 1e-6) break; v = q.map(x => x / l); }
    { const l = Math.hypot(...v) || 1; v = v.map(x => x / l); }
    let lo = 0, hi = 0; for (let i = 0; i < 16; i++) { const t = (p[i * 4] - m[0]) * v[0] + (p[i * 4 + 1] - m[1]) * v[1] + (p[i * 4 + 2] - m[2]) * v[2] + (p[i * 4 + 3] - m[3]) * v[3]; if (t < lo) lo = t; if (t > hi) hi = t; }
    // Both ends to seven bits and a shared last bit each: the bit that misses less. Clear stays clear and opaque opaque.
    const end = t => { const c = m.map((x, a) => Math.max(0, Math.min(255, x + v[a] * t))); let best = null; for (const low of [0, 1]) { const q = c.map(x => Math.max(0, Math.min(127, Math.round((x - low) / 2)))), miss = q.reduce((n, x, a) => n + ((x * 2 + low) - c[a]) ** 2 * (a === 3 ? 4 : 1), 0); if (!best || miss < best.miss) best = { q, low, miss }; } return best; };
    let A = end(lo), B = end(hi); const full = e => e.q.map(x => x * 2 + e.low);
    const fa = full(A), fb = full(B), d = fb.map((x, i) => x - fa[i]), len = d.reduce((n, x) => n + x * x, 0);
    for (let i = 0; i < 16; i++) { const t = len ? ((p[i * 4] - fa[0]) * d[0] + (p[i * 4 + 1] - fa[1]) * d[1] + (p[i * 4 + 2] - fa[2]) * d[2] + (p[i * 4 + 3] - fa[3]) * d[3]) / len : 0; let k = Math.max(0, Math.min(15, Math.round(t * 15))); while (k < 15 && Math.abs(STEPS[k + 1] / 64 - t) < Math.abs(STEPS[k] / 64 - t)) k++; while (k > 0 && Math.abs(STEPS[k - 1] / 64 - t) < Math.abs(STEPS[k] / 64 - t)) k--; index[i] = k; }
    // The first point's step has no top bit in the format: turn the line round when it needs one.
    if (index[0] > 7) { [A, B] = [B, A]; for (let i = 0; i < 16; i++) index[i] = 15 - index[i]; }
    // 7 bits of mode, 7 for each end of r, g, b, a, the two shared bits, then the steps.
    const words = [0, 0, 0, 0]; let at = 0; const put = (x, n) => { for (let i = 0; i < n; i++, at++) if (x >> i & 1) words[at >> 5] |= 1 << (at & 31); };
    put(64, 7); for (let c = 0; c < 4; c++) { put(A.q[c], 7); put(B.q[c], 7); } put(A.low, 1); put(B.low, 1); put(index[0], 3); for (let i = 1; i < 16; i++) put(index[i], 4);
    const o = (by * bw + bx) * 16; for (let i = 0; i < 4; i++) out.writeUInt32LE(words[i] >>> 0, o + i * 4);
  }
  return out;
}

// All levels of a picture, the way the addon takes them. most: the longest side; the game shows a thing's own texture at
// 512 to 2048, and a coloured copy of a big one is halved until it fits.
export function levels(picture, { most = 1024 } = {}) {
  let p = picture; while (Math.max(p.width, p.height) > most) p = half(p);
  const all = [], { width, height } = p;
  for (;;) { all.push(bc7(p)); if (p.width === 1 && p.height === 1) break; p = half(p); }
  return { width, height, levels: all.length, format: 'bc7', bytes: Buffer.concat(all) };
}

const run = (exe, args) => new Promise((resolve, reject) => execFile(exe, args, { windowsHide: true, maxBuffer: 1 << 26 }, (e, out, err) => e ? reject(new Error('vicerpf: ' + (String(err || e.message).trim().split(/\r?\n/)[0]))) : resolve(out)));
// Reads textures of the game by their 64-bit name. A store's file name ends in _<i>_<n>: it holds those whose name & n is i.
export function reader({ exe, game, dir = path.join(os.tmpdir(), 'auteur-textures') }) {
  let stores = null; const known = new Map(), read = new Map();
  const list = () => stores ??= ['data', ...(() => { try { return fs.readdirSync(path.join(game, 'pack')).map(p => `pack/${p}/data`); } catch { return []; } })()].flatMap(base => {
    const walk = d => { try { return fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith('.ttpf') ? [path.join(d, e.name)] : []); } catch { return []; } };
    return walk(path.join(game, base, 'ttdb'));
  });
  // The likely ones first: a prop's picture lies with the props, then with interiors, the map and what people wear.
  const LIKELY = ['props', 'interiors', 'maps', 'peds', 'weapons', 'vehicles', 'terrain', 'vfx', 'ui'];
  const rank = f => { const i = LIKELY.findIndex(k => f.replaceAll('\\', '/').includes(`/ttdb/${k}/`)); return i < 0 ? 99 : i; };
  async function storeOf(key) {
    if (known.has(key)) return known.get(key);
    const low = BigInt('0x' + key), fits = list().filter(f => { const m = /_(\d+)_(\d+)\.ttpf$/.exec(f); return !m || (low & BigInt(m[2])) === BigInt(m[1]); }).toSorted((a, b) => rank(a) - rank(b));
    let found = null;
    for (let i = 0; i < fits.length && !found; i += 4) found = (await Promise.all(fits.slice(i, i + 4).map(f => run(exe, ['texture', 'chunks', '--json', f, key]).then(() => f, () => null)))).find(Boolean) ?? null;
    known.set(key, found); return found;
  }
  return {
    storeOf,
    // { width, height, data } of a texture, or null when no store has it.
    async texture(key) {
      key = String(key).toLowerCase().replace(/^0x/, '').padStart(16, '0');
      if (read.has(key)) return read.get(key);
      const at = path.join(dir, key + '.png');
      if (!fs.existsSync(at)) {
        const store = await storeOf(key); if (!store) return null;
        const out = path.join(dir, `${key}-${process.pid}-${crypto.randomUUID().slice(0, 8)}`);
        try {
          await run(exe, ['convert', store + '/' + key, '-o', out]);
          const png = fs.readdirSync(out, { recursive: true }).map(String).find(f => f.endsWith('.png')); if (!png) return null;
          fs.copyFileSync(path.join(out, png), at + process.pid); fs.renameSync(at + process.pid, at);
        } finally { fs.rmSync(out, { recursive: true, force: true }); }
      }
      const p = readPng(fs.readFileSync(at)); read.set(key, p); if (read.size > 12) read.delete(read.keys().next().value);
      return p;
    },
  };
}
// A picture's levels in a file named after what is in it: the same again is not made twice.
export function store(name, make, dir = path.join(os.tmpdir(), 'auteur-textures')) {
  fs.mkdirSync(dir, { recursive: true });
  const id = crypto.createHash('sha256').update(name).digest('hex').slice(0, 24), file = path.join(dir, id + '.pixels'), about = path.join(dir, id + '.json');
  if (fs.existsSync(file) && fs.existsSync(about)) return { ...JSON.parse(fs.readFileSync(about, 'utf8')), file };
  const { bytes, ...what } = make();
  fs.writeFileSync(file, bytes); fs.writeFileSync(about, JSON.stringify(what));
  return { ...what, file };
}
