// A change of colour for the pictures of a film, worked out here as a table the cutting table lays over them (capture/cut.cpp):
// what each of 33 x 33 x 33 colours becomes. The steps come in this order: light, warmth, contrast, colourfulness, and at last a
// .cube table of somebody else's.
const N = 33, KEYS = { exposure: [-4, 4], contrast: [0.2, 3], saturation: [0, 3], warmth: [-1, 1], tint: [-1, 1] };
const isNum = v => typeof v === 'number' && Number.isFinite(v);
const show = v => (JSON.stringify(v) ?? String(v)).slice(0, 90);

// Checked and copied; no(why) refuses. null: nothing is changed.
export function readGrade(v, what, no) {
  if (v === undefined || v === null || v === false) return null;
  if (typeof v !== 'object' || Array.isArray(v)) no(`${what} is { ${Object.keys(KEYS).join(', ')}, lut }, not ${show(v)}: { saturation: 0 } is black and white, { warmth: 0.3 } warmer`);
  const out = {};
  for (const [k, x] of Object.entries(v)) {
    if (x === undefined || x === null) continue;
    if (k === 'lut') { if (typeof x !== 'string' || !/\.cube$/i.test(x)) no(`${what}: lut is a .cube file, not ${show(x)}`); out.lut = x; continue; }
    if (!(k in KEYS)) no(`${what} has no ${k}: it takes ${Object.keys(KEYS).join(', ')}, lut`);
    const [least, most] = KEYS[k];
    if (!isNum(x) || x < least || x > most) no(`${what}: ${k} is a number from ${least} to ${most}, not ${show(x)}`);
    out[k] = x;
  }
  return Object.keys(out).length ? out : null;
}
// A .cube table with three dimensions: { size, min, max, rows: [r, g, b, ...] with red running fastest }.
export function readCube(text, what, no) {
  let size = 0, min = [0, 0, 0], max = [1, 1, 1];
  const rows = [];
  for (const raw of String(text).replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const line = raw.trim(), p = line.split(/\s+/);
    if (!line || line[0] === '#' || /^TITLE\b/i.test(line)) continue;
    if (/^LUT_1D_SIZE$/i.test(p[0])) no(`${what} has a table for each colour by itself (LUT_1D): only LUT_3D is read`);
    else if (/^LUT_3D_SIZE$/i.test(p[0])) size = Number(p[1]);
    else if (/^DOMAIN_MIN$/i.test(p[0])) min = p.slice(1, 4).map(Number);
    else if (/^DOMAIN_MAX$/i.test(p[0])) max = p.slice(1, 4).map(Number);
    else if (/^[-+.\d]/.test(line)) rows.push(...p.slice(0, 3).map(Number));
  }
  if (!(size >= 2 && size <= 129) || rows.length !== size ** 3 * 3 || !rows.every(isNum) || !min.every((m, i) => max[i] > m)) no(`${what} is no whole .cube table: LUT_3D_SIZE ${size || 'is missing'} and ${rows.length / 3} colours`);
  return { size, min, max, rows };
}
function cubeAt({ size: n, min, max, rows }, rgb) {
  const at = rgb.map((v, i) => (v - min[i]) / (max[i] - min[i]) * (n - 1)), lo = at.map(v => Math.min(n - 2, Math.max(0, Math.floor(v)))), f = at.map((v, i) => Math.min(1, Math.max(0, v - lo[i]))), out = [0, 0, 0];
  for (let k = 0; k < 8; k++) {
    const b = [k & 1, k >> 1 & 1, k >> 2], w = b.reduce((a, x, i) => a * (x ? f[i] : 1 - f[i]), 1), row = ((lo[2] + b[2]) * n + lo[1] + b[1]) * n + lo[0] + b[0];
    if (w) for (let c = 0; c < 3; c++) out[c] += w * rows[row * 3 + c];
  }
  return out;
}
// One colour, 0 to 1 a part, through all steps. Values beyond that go on in a straight line: they are only met between two points of the table.
export function graded(g, rgb, cube = null) {
  const light = 2 ** ((g.exposure ?? 0) / 2.4), w = g.warmth ?? 0, t = g.tint ?? 0, by = [1 + 0.18 * w + 0.06 * t, 1 - 0.12 * t, 1 - 0.22 * w + 0.06 * t];
  const luma = c => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2], keeps = luma(by);  // white gets warmer, not brighter
  let c = rgb.map((v, i) => (v * light * by[i] / keeps - 0.435) * (g.contrast ?? 1) + 0.435);
  const y = luma(c), s = g.saturation ?? 1;
  c = c.map(v => y + (v - y) * s);
  if (cube) { const inside = c.map((v, i) => Math.min(cube.max[i], Math.max(cube.min[i], v))), to = cubeAt(cube, inside); c = c.map((v, i) => to[i] + v - inside[i]); }
  return c;
}
// The table, as the cutting table reads it: BT.709 with 16 to 235, brightness fastest, then u, then v, in sixty-fourths of a level.
export function lattice(g, cube = null) {
  const out = new Int16Array(N ** 3 * 3), fit = v => Math.max(-32768, Math.min(32767, Math.round(v * 64)));
  let i = 0;
  for (let v = 0; v < N; v++) for (let u = 0; u < N; u++) for (let y = 0; y < N; y++) {
    const l = 1.164384 * (y * 8 - 16), cu = u * 8 - 128, cv = v * 8 - 128;
    const [r, gr, b] = graded(g, [l + 1.792741 * cv, l - 0.213249 * cu - 0.532909 * cv, l + 2.112402 * cu].map(x => x / 255), cube).map(x => x * 255);
    out[i++] = fit(16 + 0.182586 * r + 0.614231 * gr + 0.062007 * b);
    out[i++] = fit(128 - 0.100644 * r - 0.338572 * gr + 0.439216 * b);
    out[i++] = fit(128 + 0.439216 * r - 0.398942 * gr - 0.040274 * b);
  }
  return Buffer.from(out.buffer).toString('base64');
}
