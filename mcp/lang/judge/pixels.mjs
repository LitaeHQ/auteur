// What vision.judge measures in pictures: which pixels a thing was drawn on, their colour, light and sharpness, and
// what jumps between frames. Plain functions on decoded pictures ({ width, height, channels, px }), so that a recorded
// take is judged the same in the game, in the simulator and in a test.

import { deflateSync, crc32 } from 'node:zlib';

const lumaAt = (d, i) => (2126 * d.px[i] + 7152 * d.px[i + 1] + 722 * d.px[i + 2]) / 10000;

export function lumaOf(d) {
  if (d.luma) return d.luma;
  const n = d.width * d.height, out = new Float32Array(n);
  for (let k = 0, i = 0; k < n; k++, i += d.channels) out[k] = lumaAt(d, i);
  Object.defineProperty(d, 'luma', { value: out, enumerable: false });
  return out;
}

export function sameSize(a, b) { return a.width === b.width && a.height === b.height; }

// Pixels that differ between pictures of a scene nobody touched (leaves, water, a blinking light), widened by radius.
export function movingPixels(pictures, threshold = 20, radius = 2) {
  const [a] = pictures, w = a.width, h = a.height, raw = new Uint8Array(w * h);
  for (let p = 1; p < pictures.length; p++) {
    const b = pictures[p], q = pictures[p - 1];
    for (let k = 0; k < w * h; k++) {
      const i = k * q.channels, j = k * b.channels;
      if (Math.abs(q.px[i] - b.px[j]) >= threshold || Math.abs(q.px[i + 1] - b.px[j + 1]) >= threshold || Math.abs(q.px[i + 2] - b.px[j + 2]) >= threshold) raw[k] = 1;
    }
  }
  return widen(raw, w, h, radius);
}

export function widen(mask, w, h, radius) {
  if (!radius) return mask;
  const across = new Uint8Array(w * h), out = new Uint8Array(w * h), rows = [];
  const filled = y => { for (let k = y * w, end = k + w; k < end; k++) if (mask[k]) return true; return false; };  // most rows are empty
  for (let y = 0; y < h; y++) if (filled(y)) {
    rows.push(y);
    for (let x = 0, run = 0; x < w + radius; x++) {
      if (x < w && mask[y * w + x]) run = 2 * radius + 1;
      if (run > 0) { if (x - radius >= 0) across[y * w + x - radius] = 1; run--; }
    }
  }
  if (!rows.length) return out;
  // Row by row, as the pixels lie in memory: a picture is some ten times slower to read down its columns.
  // Down, what was seen at most a radius above; then up, the same from below.
  const seen = new Int32Array(w).fill(-1e9), is = new Set(rows), from = Math.max(0, rows[0] - radius), to = Math.min(h - 1, rows.at(-1) + radius);
  const pass = (y, way) => {
    const row = y * w;
    if (is.has(y)) for (let x = 0; x < w; x++) if (across[row + x]) seen[x] = y;
    for (let x = 0; x < w; x++) if ((y - seen[x]) * way <= radius) out[row + x] = 1;
  };
  for (let y = from; y <= to; y++) pass(y, 1);
  seen.fill(1e9);
  for (let y = to; y >= from; y--) pass(y, -1);
  return out;
}

// A little lighter or darker in the same colour: a cloud, or the edge of a shadow, not the thing. Grey things on a grey
// road differ in brightness alone too, but by more than this.
function onlyLight(a, i, b, j) {
  const sa = a.px[i] + a.px[i + 1] + a.px[i + 2], sb = b.px[j] + b.px[j + 1] + b.px[j + 2], k = sa / Math.max(1, sb);
  if (k < 0.72 || k > 1.38) return false;
  const x = a.px[i] / sa - b.px[j] / sb, y = a.px[i + 1] / sa - b.px[j + 1] / sb, z = a.px[i + 2] / sa - b.px[j + 2] / sb;
  return Math.sqrt(x * x + y * y + z * z) < 0.03;
}

export function insidePolygon(poly, x, y) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// A polygon in picture parts (0..1) as a mask, grown by `by` picture widths.
export function polygonMask(poly, w, h, by = 0) {
  const out = new Uint8Array(w * h);
  if (!poly || poly.length < 3) return out;
  const pts = poly.map(([x, y]) => [x * w, y * h]);
  const x0 = Math.max(0, Math.floor(Math.min(...pts.map(p => p[0])))), x1 = Math.min(w, Math.ceil(Math.max(...pts.map(p => p[0]))));
  const y0 = Math.max(0, Math.floor(Math.min(...pts.map(p => p[1])))), y1 = Math.min(h, Math.ceil(Math.max(...pts.map(p => p[1]))));
  // As insidePolygon, a row at a time: where its edges cross the middle of the row is the same for every pixel of it.
  for (let y = y0; y < y1; y++) {
    const at = [];
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i], [xj, yj] = pts[j], Y = y + 0.5;
      if ((yi > Y) !== (yj > Y)) at.push((xj - xi) * (Y - yi) / (yj - yi) + xi);
    }
    at.sort((a, b) => a - b);
    for (let x = x0, n = 0; x < x1; x++) { while (n < at.length && at[n] <= x + 0.5) n++; if ((at.length - n) & 1) out[y * w + x] = 1; }
  }
  return widen(out, w, h, Math.round(by * w));
}

// The pixels within a distance of lines: a body drawn round its bones. Each line: [x0, y0, x1, y1, radius] in pixels.
export function capsuleMask(lines, w, h) {
  const out = new Uint8Array(w * h);
  for (const [x0, y0, x1, y1, r] of lines) {
    const dx = x1 - x0, dy = y1 - y0, n = dx * dx + dy * dy || 1e-9;
    for (let y = Math.max(0, Math.floor(Math.min(y0, y1) - r)); y <= Math.min(h - 1, Math.ceil(Math.max(y0, y1) + r)); y++) for (let x = Math.max(0, Math.floor(Math.min(x0, x1) - r)); x <= Math.min(w - 1, Math.ceil(Math.max(x0, x1) + r)); x++) {
      const u = Math.min(1, Math.max(0, ((x - x0) * dx + (y - y0) * dy) / n)); if ((x - x0 - u * dx) ** 2 + (y - y0 - u * dy) ** 2 <= r * r) out[y * w + x] = 1;
    }
  }
  return out;
}

// The pixels a thing was drawn on: what changes between the picture with it and the one without it. within limits the
// search to where it can be; still says which pixels change by themselves.
export function drawnMask(shown, hidden, { within = null, still = null, body = null, threshold = 18 } = {}) {
  const w = shown.width, h = shown.height, mask = new Uint8Array(w * h), unsure = new Uint8Array(w * h);
  let count = 0, light = 0, lost = 0;
  const A = shown.px, B = hidden.px, ca = shown.channels, cb = hidden.channels;
  for (let k = 0, i = 0, j = 0; k < w * h; k++, i += ca, j += cb) {
    if (within && !within[k]) continue;
    // Most of a picture did not change.
    if (Math.abs(A[i] - B[j]) < threshold && Math.abs(A[i + 1] - B[j + 1]) < threshold && Math.abs(A[i + 2] - B[j + 2]) < threshold) continue;
    if (still && still[k] && !(body && body[k])) { lost++; unsure[k] = 1; continue; }
    if (onlyLight(hidden, j, shown, i)) { light++; continue; }
    mask[k] = 1; count++;
  }
  return { mask, count, light, lost, unsure };
}

// Rectangle, middle, share of the picture, and how much of the mask lies on each edge of the picture. Lone pixels do
// not stretch the rectangle: a row or column counts when it holds at least a fiftieth of the fullest one, and two pixels.
export function shapeOf(mask, w, h) {
  const rows = new Uint32Array(h), cols = new Uint32Array(w); let n = 0, sx = 0, sy = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (mask[y * w + x]) { rows[y]++; cols[x]++; n++; sx += x; sy += y; }
  if (!n) return { pixels: 0, share: 0, box: null, middle: null, edges: { left: 0, top: 0, right: 0, bottom: 0 } };
  const span = a => { const top = Math.max(2, a.reduce((m, v) => Math.max(m, v), 0) / 50); let lo = 0, hi = a.length - 1; while (lo < hi && a[lo] < top) lo++; while (hi > lo && a[hi] < top) hi--; return [lo, hi + 1]; };
  const [x0, x1] = span(cols), [y0, y1] = span(rows);
  const near = (a, from, to) => { let m = 0; for (let i = from; i < to; i++) m = Math.max(m, a[i]); return m; };
  return { pixels: n, share: n / (w * h), box: [x0 / w, y0 / h, x1 / w, y1 / h], middle: [sx / n / w, sy / n / h],
    // The longest run of the thing along each edge, as a part of that edge.
    edges: { left: near(cols, 0, 2) / h, right: near(cols, w - 2, w) / h, top: near(rows, 0, 2) / w, bottom: near(rows, h - 2, h) / w } };
}

// Is the mask drawn round this point? The part of a small square round it that belongs to the mask.
export function patch(mask, w, h, [u, v], radius) {
  const cx = Math.round(u * w), cy = Math.round(v * h); let on = 0, all = 0;
  for (let y = cy - radius; y <= cy + radius; y++) for (let x = cx - radius; x <= cx + radius; x++) {
    if (x < 0 || y < 0 || x >= w || y >= h) continue;
    all++; if (mask[y * w + x]) on++;
  }
  return all ? on / all : null;
}

// How much a thing differs from what is right beside it: at its left and right edge in every row, the colour just inside
// against the colour just outside. The middle one of all rows, and the upper quarter, in steps of 255.
export function outline(d, mask, w, h) {
  const all = [], mean3 = (y, a, b) => { const c = [0, 0, 0]; let n = 0; for (let x = a; x <= b; x++) if (x >= 0 && x < w) { const i = (y * w + x) * d.channels; for (let k = 0; k < 3; k++) c[k] += d.px[i + k]; n++; } return n ? c.map(v => v / n) : null; };
  for (let y = 0; y < h; y++) {
    let lo = -1, hi = -1; for (let x = 0; x < w; x++) if (mask[y * w + x]) { if (lo < 0) lo = x; hi = x; } if (hi - lo < 6) continue;
    for (const [a, b] of [[mean3(y, lo + 1, lo + 4), lo > 6 ? mean3(y, lo - 6, lo - 3) : null], [mean3(y, hi - 4, hi - 1), hi < w - 7 ? mean3(y, hi + 3, hi + 6) : null]]) if (a && b) all.push(Math.max(...a.map((v, k) => Math.abs(v - b[k]))));
  }
  all.sort((a, b) => a - b); return all.length < 12 ? null : { median: all[all.length >> 1], upper: all[Math.floor(all.length * 0.75)] };
}

export const COLOUR_NAMES = ['black', 'white', 'grey', 'red', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'brown'];
// The everyday name of a pixel. Dark and pale ones have no hue one could name.
export function colourName(r, g, b) {
  const hi = Math.max(r, g, b), lo = Math.min(r, g, b), c = hi - lo, sat = hi ? c / hi : 0;
  if (hi < 38) return 'black';
  if (sat < 0.16 || c < 14) return hi < 62 ? 'black' : hi > 178 ? 'white' : 'grey';
  let hue = hi === r ? ((g - b) / c) % 6 : hi === g ? (b - r) / c + 2 : (r - g) / c + 4;
  hue = (hue * 60 + 360) % 360;
  if (hue < 14 || hue >= 346) return sat < 0.45 && hi > 150 ? 'pink' : 'red';
  if (hue < 42) return hi < 150 || sat < 0.5 ? 'brown' : 'orange';
  if (hue < 68) return hi < 110 ? 'brown' : 'yellow';
  if (hue < 165) return 'green';
  if (hue < 252) return 'blue';
  if (hue < 292) return 'purple';
  return hue < 330 || hi > 120 ? 'pink' : 'red';
}
// Which other names the same paint can take in warm, cold or dim light.
export const NEAR = { red: ['pink', 'orange', 'brown'], orange: ['red', 'yellow', 'brown'], yellow: ['orange', 'green', 'brown'], green: ['yellow', 'blue'], blue: ['green', 'purple'], purple: ['blue', 'pink'],
  pink: ['red', 'purple'], brown: ['orange', 'red', 'yellow'], black: ['grey'], white: ['grey'], grey: ['white', 'black'] };

// How much each channel has to grow for the light of the scene to be white: late sun turns a white van brown. The light is
// guessed from the brighter parts of the whole picture, and never corrected further than such light goes.
export function lightOf(d) {
  const s = [0, 0, 0]; for (let i = 0; i < d.px.length; i += 4 * d.channels) for (let k = 0; k < 3; k++) s[k] += (d.px[i + k] / 255) ** 4;
  const e = s.map(v => v ** 0.25), top = Math.max(...e); return e.map(v => v > 0 ? Math.min(1.4, top / v) : 1);
}
// What stays exactly where it is while the camera turns is no part of the scene: text, a map, a bar, a prompt. plain is
// the picture as judged, turned are pictures from the same place looking a little elsewhere. Only where something is
// drawn, for sky and road look the same everywhere, and only where enough of it lies together: single dots meet by chance.
const FIXED = 28;  // of the 256 dots of a block
export function fixedMask(plain, turned) {
  const w = plain.width, h = plain.height, L = [plain, ...turned].map(lumaOf), out = new Uint8Array(w * h), R = 2;
  for (let y = R; y < h - R; y++) for (let x = R; x < w - R; x++) {
    const k = y * w + x, v = L[0][k]; let n = 1; while (n < L.length && Math.abs(L[n][k] - v) < 7) n++; if (n < L.length) continue;
    let lo = 255, hi = 0; for (let b = -R; b <= R; b++) for (let a = -R; a <= R; a++) { const q = L[0][k + b * w + a]; if (q < lo) lo = q; if (q > hi) hi = q; }
    if (hi - lo >= 60) out[k] = 1;
  }
  const B = 16, bw = Math.ceil(w / B), n = new Uint16Array(bw * Math.ceil(h / B)); for (let k = 0; k < out.length; k++) if (out[k]) n[Math.floor(k / w / B) * bw + Math.floor((k % w) / B)]++;
  let count = 0, x0 = w, y0 = h, x1 = 0, y1 = 0; for (let k = 0; k < out.length; k++) if (out[k]) { const x = k % w, y = Math.floor(k / w); if (n[Math.floor(y / B) * bw + Math.floor(x / B)] < FIXED) { out[k] = 0; continue; } count++; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  return { mask: out, count, blocks: n.filter(v => v >= FIXED).length, box: count ? [x0 / w, y0 / h, x1 / w, y1 / h] : null };
}
export function coloursIn(d, mask, gain = [1, 1, 1]) {
  const count = Object.fromEntries(COLOUR_NAMES.map(n => [n, 0])), sum = [0, 0, 0]; let n = 0; if (gain.some(v => v !== 1)) d = { ...d, px: d.px.map((v, i) => i % d.channels < 3 ? Math.min(255, v * gain[i % d.channels]) : v) };
  for (let k = 0; k < mask.length; k++) {
    if (!mask[k]) continue;
    const i = k * d.channels, r = d.px[i], g = d.px[i + 1], b = d.px[i + 2];
    count[colourName(r, g, b)]++; sum[0] += r; sum[1] += g; sum[2] += b; n++;
  }
  return { pixels: n, mean: n ? sum.map(v => Math.round(v / n)) : null, shares: Object.fromEntries(COLOUR_NAMES.map(k => [k, n ? count[k] / n : 0])) };
}

export function tonesIn(d, mask = null) {
  const L = lumaOf(d), hist = new Uint32Array(256); let n = 0;
  for (let k = 0; k < L.length; k++) if (!mask || mask[k]) { hist[Math.min(255, Math.round(L[k]))]++; n++; }
  const at = q => { let c = 0; for (let v = 0; v < 256; v++) { c += hist[v]; if (c >= q * n) return v; } return 255; };
  return { pixels: n, p05: n ? at(0.05) : null, median: n ? at(0.5) : null, p80: n ? at(0.8) : null, p95: n ? at(0.95) : null };
}

const blurred = (L, w, h, r) => {
  const t = new Float32Array(w * h), out = new Float32Array(w * h), n = 2 * r + 1;
  for (let y = 0; y < h; y++) { let s = 0; for (let x = -r; x <= r; x++) s += L[y * w + Math.min(w - 1, Math.max(0, x))]; for (let x = 0; x < w; x++) { t[y * w + x] = s / n; s += L[y * w + Math.min(w - 1, x + r + 1)] - L[y * w + Math.max(0, x - r)]; } }
  for (let x = 0; x < w; x++) { let s = 0; for (let y = -r; y <= r; y++) s += t[Math.min(h - 1, Math.max(0, y)) * w + x]; for (let y = 0; y < h; y++) { out[y * w + x] = s / n; s += t[Math.min(h - 1, y + r + 1) * w + x] - t[Math.max(0, y - r) * w + x]; } }
  return out;
};
// How sharp: at the strongest edges, how much of the step happens within one pixel. A crisp edge gives 0.4 and more,
// a soft one spreads over many pixels. It needs edges: without them there is nothing to be sharp (null).
export function sharpness(d, mask = null) {
  const w = d.width, h = d.height, L = lumaOf(d);
  if (!d.soft) Object.defineProperty(d, 'soft', { value: blurred(L, w, h, 4), enumerable: false });
  const steps = [];
  for (let y = 5; y < h - 5; y++) for (let x = 5; x < w - 5; x++) {
    const k = y * w + x;
    if (mask && !mask[k]) continue;
    const gx = L[k + 1] - L[k - 1], gy = L[k + w] - L[k - w], g = Math.hypot(gx, gy) / 2;
    if (g < 3) continue;
    // The whole step across this edge: the range along the steeper direction, 4 pixels each way.
    let lo = 255, hi = 0; const s = Math.abs(gx) >= Math.abs(gy) ? 1 : w;
    for (let t = -4; t <= 4; t++) { const v = L[k + t * s]; if (v < lo) lo = v; if (v > hi) hi = v; }
    if (hi - lo >= 16) steps.push([g, g / (hi - lo)]);
  }
  if (steps.length < 60) return { score: null, edges: steps.length };
  steps.sort((a, b) => b[0] - a[0]);
  const top = steps.slice(0, Math.max(40, Math.floor(steps.length * 0.2))).map(s => s[1]).sort((a, b) => a - b);
  return { score: top[Math.floor(top.length / 2)], edges: steps.length };
}

// The parts of a picture that jump: per frame, the change to the one before, and whether the frame after goes back.
// skip: a mask per frame of what is left out there (null: nothing), for what moves comes and goes too.
export function flickers(frames, mask = null, threshold = 28, skip = null) {
  const out = [];
  for (let f = 1; f + 1 < frames.length; f++) {
    const a = frames[f - 1], b = frames[f], c = frames[f + 1]; const no = skip?.[f] || null; let back = 0, n = 0;
    for (let k = 0; k < a.width * a.height; k++) {
      if (mask && !mask[k] || no && no[k]) continue;
      n++;
      const i = k * a.channels, j = k * b.channels, m = k * c.channels; let there = 0, home = 0;
      const A = a.px, B = b.px;  // most of a picture did not change: that is told first, for it is most of the time
      if (Math.abs(B[j] - A[i]) < threshold && Math.abs(B[j + 1] - A[i + 1]) < threshold && Math.abs(B[j + 2] - A[i + 2]) < threshold) continue;
      for (let q = 0; q < 3; q++) { there = Math.max(there, Math.min(Math.abs(b.px[j + q] - a.px[i + q]), Math.abs(b.px[j + q] - c.px[m + q]))); home = Math.max(home, Math.abs(c.px[m + q] - a.px[i + q])); }
      if (there >= threshold && home < threshold / 2) back++;
    }
    out.push({ i: f, share: n ? back / n : 0 });
  }
  return out;
}

// How far the colours are from one tint for each brightness, of 255: a picture without colour gives next to nothing, also
// when it is toned warm like an old print.
export function manyColoured(d, step = 5) {
  const N = 16, n = new Float64Array(N), a = new Float64Array(N), b = new Float64Array(N), list = [];
  for (let k = 0; k < d.width * d.height; k += step) { const i = k * d.channels, r = d.px[i], g = d.px[i + 1], c = d.px[i + 2], q = Math.min(N - 1, Math.floor((r + g + c) / 48)); n[q]++; a[q] += r - g; b[q] += g - c; list.push([q, r - g, g - c]); }
  let s = 0; for (const [q, x, y] of list) s += Math.abs(x - a[q] / n[q]) + Math.abs(y - b[q] / n[q]); return s / Math.max(1, list.length);
}

// Pictures side by side, with rectangles drawn on them, as a PNG: the frames an agent should look at itself.
export function sheet(items, { columns = Math.ceil(Math.sqrt(items.length)), tileWidth = 480 } = {}) {
  const gap = 6, first = items[0].picture, tw = Math.min(tileWidth, first.width), th = Math.round(first.height * tw / first.width);
  const cols = Math.max(1, Math.min(columns, items.length)), rows = Math.ceil(items.length / cols);
  const w = cols * tw + (cols + 1) * gap, h = rows * th + (rows + 1) * gap, px = Buffer.alloc(w * h * 3, 24);
  const put = (x, y, c) => { if (x >= 0 && y >= 0 && x < w && y < h) { const i = (y * w + x) * 3; px[i] = c[0]; px[i + 1] = c[1]; px[i + 2] = c[2]; } };
  items.forEach(({ picture: d, boxes = [], border }, n) => {
    const ox = gap + (n % cols) * (tw + gap), oy = gap + Math.floor(n / cols) * (th + gap), step = d.width / tw;
    for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) {
      // The mean of the pixels a tile pixel covers: a picked one makes fine detail crawl.
      const x0 = Math.floor(x * step), x1 = Math.max(x0 + 1, Math.floor((x + 1) * step)), y0 = Math.floor(y * step), y1 = Math.max(y0 + 1, Math.floor((y + 1) * step));
      let r = 0, g = 0, b = 0, m = 0;
      for (let v = y0; v < y1 && v < d.height; v++) for (let u = x0; u < x1 && u < d.width; u++) { const i = (v * d.width + u) * d.channels; r += d.px[i]; g += d.px[i + 1]; b += d.px[i + 2]; m++; }
      if (m) put(ox + x, oy + y, [r / m, g / m, b / m]);
    }
    const rect = ([l, t, r, b], c) => {
      const x0 = Math.round(ox + l * (tw - 1)), x1 = Math.round(ox + r * (tw - 1)), y0 = Math.round(oy + t * (th - 1)), y1 = Math.round(oy + b * (th - 1));
      for (let x = x0; x <= x1; x++) { put(x, y0, c); put(x, y1, c); }
      for (let y = y0; y <= y1; y++) { put(x0, y, c); put(x1, y, c); }
    };
    for (const b of boxes) if (b?.box) rect(b.box, b.colour || [255, 220, 0]);
    if (border) for (let k = 1; k <= 4; k++) { for (let x = -k; x < tw + k; x++) { put(ox + x, oy - k, border); put(ox + x, oy + th - 1 + k, border); } for (let y = -k; y < th + k; y++) { put(ox - k, oy + y, border); put(ox + tw - 1 + k, oy + y, border); } }
  });
  return { width: w, height: h, png: encodePng(w, h, px) };
}

export function encodePng(w, h, rgb) {
  const raw = Buffer.alloc(h * (w * 3 + 1));
  for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3); }
  const chunk = (type, data) => { const b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length, 0); b.write(type, 4, 'latin1'); data.copy(b, 8); b.writeUInt32BE(crc32(b.subarray(4, 8 + data.length)) >>> 0, 8 + data.length); return b; };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('IDAT', deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))]);
}
