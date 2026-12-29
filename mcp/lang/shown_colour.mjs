// What of a thing is seen, and what makes it the asked colour: its picture times its tints, over the part of both that lies on
// the model (model_surface.mjs). entity.color (modules/keep_colour.mjs) asks here; nothing here talks to the game or reads files.
import { brightness, likeness, middleOf, roomFor, shade, toByte, toLight } from './own_texture.mjs';
import { pointsOn } from './model_surface.mjs';

// One hue all over: a tint alone turns it into any other. MOST: a tint far above 1 is a black picture, which shows nothing.
export const ONE_HUE = 0.12, MOST_GAIN = 60;
const LIGHT = Float64Array.from({ length: 256 }, (_, i) => toLight(i / 255)), CLEAR = 0.02;
const at = (p, u, v) => { const x = Math.min(p.width - 1, Math.floor((u - Math.floor(u)) * p.width)), y = Math.min(p.height - 1, Math.floor((v - Math.floor(v)) * p.height)), o = (y * p.width + x) * 4; return [LIGHT[p.data[o]], LIGHT[p.data[o + 1]], LIGHT[p.data[o + 2]], p.data[o + 3] / 255]; };
const hue = c => { const s = c[0] + c[1] + c[2] || 1e-9; return c.map(v => v / s); };
export const tintsOf = palette => palette.points.map(p => p.slice(0, 3).map(v => LIGHT[v]));

// { mean, spread, ref, high, tint, tints, part } of a picture (null: white) on its surface (null: the whole picture, no tints).
//   mean, spread  of the picture alone, in light: what it is multiplied from, and how much its hues differ
//   ref           the lightness most of the surface has, picture times tint: that becomes the asked colour
//   high          how many times that the light tenth is
//   tint          the lightness of the tint most of it has; tints: how many differ enough to see
//   lights        [lightness, weight] of every point looked at, for a reference over several materials
//   part          with from: how much of it is of that colour, 0 to 1. Everything above but spread is then of that part only.
// light: what shines counts for as much as it shines: of a wall
// of lamps the lamps are what one sees, and not the dark between them.
export function shownOf(picture, surface = null, { from = null, light: shines = false } = {}) {
  const like = from ? likeness(from) : null, tints = surface?.palette ? tintsOf(surface.palette) : null, all = [], every = [];
  const points = surface?.parts.length ? pointsOn(surface) : Array.from({ length: 6400 }, (_, i) => [0, (i % 80 + 0.5) / 80, (Math.floor(i / 80) + 0.5) / 80, 1]);
  let whole = 0, some = 0;
  for (const [k, u, v, w] of points) {
    const p = picture ? at(picture, u, v) : [1, 1, 1, 1], t = tints?.[k] ?? [1, 1, 1], seen = w * p[3]; if (p[3] <= CLEAR) continue;
    const l = brightness(p) * brightness(t), is = (like ? like([p[0] * t[0], p[1] * t[1], p[2] * t[2]]) : 1) * (shines ? l + 1e-6 : 1); whole += seen; some += seen * is;
    every.push({ p: p.slice(0, 3), w: seen });
    if (is > (shines ? 0 : 0.02)) all.push({ p: p.slice(0, 3), t, k, w: seen * is, l });
  }
  if (!some) return { lights: [], mean: [0, 0, 0], spread: 0, ref: 0, high: 1, tone: [1, 1, 1], tint: 1, tints: 0, part: 0 };
  const meanOf = (list, n) => [0, 1, 2].map(i => list.reduce((s, a) => s + a.p[i] * a.w, 0) / n), mean = meanOf(all, some), m = hue(meanOf(every, whole)); let off = 0, light = 0;
  for (const a of every) { const s = a.p[0] + a.p[1] + a.p[2], h = hue(a.p); light += a.w * s; off += a.w * s * h.reduce((n, v, i) => n + Math.abs(v - m[i]), 0); }
  const ref = middleOf(all.map(a => [a.l, a.w])), sorted = all.toSorted((x, y) => x.l - y.l); let sum = 0, high = 1;
  for (const a of sorted) { sum += a.w; if (sum >= some * 0.9) { high = ref > 1e-6 ? a.l / ref : 1; break; } }
  const by = new Map(); for (const a of all) by.set(a.k, (by.get(a.k) || 0) + a.w);
  const used = tints ? [...by].filter(([, w]) => w / some > 0.005).map(([k]) => tints[k] ?? [1, 1, 1]) : [], lights = used.map(brightness);
  return { lights: all.map(a => [a.l, a.w]), mean, spread: light ? off / light : 0, ref, high, tone: [0, 1, 2].map(i => all.reduce((n, a) => n + a.t[i] * a.w, 0) / some), tint: middleOf(all.map(a => [brightness(a.t), a.w])) || 1, tints: used.length > 1 && Math.max(...lights) > Math.min(...lights) * 1.15 + 0.004 ? used.length : Math.min(1, used.length), part: whole ? some / whole : 0 };
}

// Some materials tint only a part of their picture: the alpha of a second one (SpecularTex2) says where, and the rest keeps the
// picture's own colours: the white bands of a life ring, the light stripes of a rug, the silver on a card. masks(): it does that here,
// with this tint. underTint: the picture as it looks with the tint in it, so that a copy in another colour needs no tint.
export function masks(mask, tint) {
  if (!mask || !tint || Math.min(...tint) > 0.75) return false;
  let off = 0; const n = mask.data.length / 4; for (let i = 3; i < mask.data.length; i += 4) if (mask.data[i] < 128) off++;
  return off > n * 0.02 && off < n * 0.98;
}
export function underTint(picture, mask, tint) {
  const { width, height, data } = picture, out = Buffer.alloc(data.length);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const o = (y * width + x) * 4, a = mask.data[(Math.floor(y * mask.height / height) * mask.width + Math.floor(x * mask.width / width)) * 4 + 3] / 255;
    for (let c = 0; c < 3; c++) out[o + c] = toByte(LIGHT[data[o + c]] * (1 + (tint[c] - 1) * a));
    out[o + 3] = data[o + 3];
  }
  return { width, height, data: out };
}

// What does it: { gains } alone (the picture stays), or { picture: options for recolour(), gains }. gains: one for each tint of
// the palette; one in all for a palette that could not be read. alone false: the picture has to be made anew anyway (dirt over it).
export function workOut(shown, surface, rgb, { from = null, alone = true, palette = true } = {}) {
  const want = rgb.map(toLight), tints = surface?.palette ? tintsOf(surface.palette) : null, room = roomFor(want, shown.high), like = from ? likeness(from) : null, { mean, ref } = shown;
  const grey = tints ? tints.map(t => { const c = shade(want, brightness(t) / shown.tint); return want.map((v, i) => Math.min(64, c[i] / Math.max(v, 0.002))); }) : [[1, 1, 1]];
  if (palette && alone && ref > 1e-6 && shown.spread <= ONE_HUE && Math.min(...mean) > 1e-4) {
    const gains = (tints ?? [[1, 1, 1]]).map(t => {
      const c = shade(want, brightness(t) * brightness(mean) / ref * room), g = c.map((v, i) => v / mean[i]), k = like ? like(t.map((v, i) => v * mean[i])) : 1;
      return g.map((v, i) => v * k + t[i] * (1 - k));
    });
    // Only the tints that are on it have to be possible.
    const most = Math.max(...want.map((v, i) => v / mean[i]));
    if (most <= MOST_GAIN) return { gains: gains.map(g => g.map(v => Math.min(64, v))) };
  }
  // One colour of several is in the picture: the tints stay what they are, and the picture gets what they leave to do.
  if (like) return { picture: { ref: ref / shown.tint, room, from }, rgb: want.map((v, i) => toByte(v / Math.max(shown.tone[i], 0.02)) / 255), gains: tints };
  return { picture: { ref: ref / shown.tint, room }, rgb, gains: palette ? grey : null };
}
