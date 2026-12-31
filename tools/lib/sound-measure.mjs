// What a sound is, by measurement: how long, how loud, its pitch when it has one, and whether it comes in a rhythm.
// tools/data/index-sounds.mjs puts these numbers in the catalogue of the game's sounds; nobody has to have listened.
const SIZE = 4096, HALF = SIZE / 2;
const window = Float64Array.from({ length: SIZE }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / SIZE));
const cos = Float64Array.from({ length: HALF }, (_, i) => Math.cos(2 * Math.PI * i / SIZE)), sin = Float64Array.from({ length: HALF }, (_, i) => Math.sin(2 * Math.PI * i / SIZE));
const turned = (() => { const r = new Uint16Array(SIZE); for (let i = 0; i < SIZE; i++) r[i] = (r[i >> 1] >> 1) | (i & 1 ? HALF : 0); return r; })();
const re = new Float64Array(SIZE), im = new Float64Array(SIZE);
const db = v => 10 * Math.log10(v + 1e-12), r2 = v => Math.round(v * 100) / 100;
export const BANDS = [0, 100, 200, 400, 800, 1600, 3200, 6400, 24000];  // Hz: the eight digits of `tint`

function powerAt(a, from, into) {
  for (let i = 0; i < SIZE; i++) { re[turned[i]] = (a[from + i] || 0) * window[i]; im[i] = 0; }
  for (let n = 2; n <= SIZE; n <<= 1) {
    const h = n >> 1, step = SIZE / n;
    for (let s = 0; s < SIZE; s += n) for (let k = 0; k < h; k++) {
      const c = cos[k * step], d = -sin[k * step], x = s + k, y = x + h, p = re[y] * c - im[y] * d, q = re[y] * d + im[y] * c;
      re[y] = re[x] - p; im[y] = im[x] - q; re[x] += p; im[x] += q;
    }
  }
  for (let k = 0; k < HALF; k++) into[k] += re[k] * re[k] + im[k] * im[k];
}

// A 16-bit WAV as { rate, channels, mono } or null.
export function readWav(b) {
  if (b.length < 44 || b.toString('latin1', 0, 4) !== 'RIFF') return null;
  let rate = 0, channels = 0, bits = 0;
  for (let at = 12; at + 8 <= b.length;) {
    const id = b.toString('latin1', at, at + 4), size = b.readUInt32LE(at + 4), p = at + 8;
    if (id === 'fmt ') { channels = b.readUInt16LE(p + 2); rate = b.readUInt32LE(p + 4); bits = b.readUInt16LE(p + 14); }
    else if (id === 'data') {
      if (bits !== 16 || !channels || !rate) return null;
      const n = Math.floor(Math.min(size, b.length - p) / 2 / channels), mono = new Float32Array(n);
      for (let i = 0, o = p; i < n; i++) { let s = 0; for (let c = 0; c < channels; c++, o += 2) s += b.readInt16LE(o); mono[i] = s / channels / 32768; }
      return { rate, channels, mono };
    }
    at = p + size + (size & 1);
  }
  return null;
}

// How a level goes up and down: { every: seconds, share: of the time that it is on } when it does so evenly, else null. By how well
// the level fits itself moved on by one beat: an echo or noise that crosses a limit now and then does not hide the beat.
function rhythm(all, hop) {
  const sorted = Float64Array.from(all).sort(), top = sorted[Math.floor(all.length * 0.97)];
  let from = 0, to = all.length; while (from < to && all[from] < top - 12) from++; while (to > from && all[to - 1] < top - 12) to--;
  const n = to - from; if (n < 16) return null;
  const v = Float64Array.from(all.subarray(from, to), x => Math.max(0, Math.min(1, (x - top + 20) / 20))), mean = v.reduce((a, b) => a + b, 0) / n;
  let power = 0; for (let i = 0; i < n; i++) { v[i] -= mean; power += v[i] * v[i]; }
  if (power / n < 0.03) return null;
  const fit = lag => { let s = 0, p = 0, q = 0; for (let i = lag; i < n; i++) { s += v[i] * v[i - lag]; p += v[i] * v[i]; q += v[i - lag] * v[i - lag]; } return s / Math.sqrt(p * q + 1e-12); };
  let low = 1, before = 1, now = fit(1);
  for (let lag = 2; lag <= Math.min(150, Math.floor(n / 2.5)); lag++) {
    const next = fit(lag);
    if (lag > 3 && now >= before && now > next && now > 0.55 && low < 0.15) return { every: r2((lag - 1 + (next - before) / (2 * (2 * now - before - next) + 1e-9)) * hop), share: r2(v.reduce((a, x) => a + (x + mean > 0.5 ? 1 : 0), 0) / n) };
    low = Math.min(low, now); before = now; now = next;
  }
  return null;
}

// { s, db, hz?, beat?, on?, steady?, tint }: seconds, loudness in dB below full scale, the pitch of a clear tone, the seconds from one
// beat to the next and how much of it sounds, whether it goes on evenly from start to end (so it can be looped), and the colour of
// the sound as eight hex digits, one per band of BANDS, f the strongest and 0 45 dB below it.
export function measure({ rate, mono: a }) {
  const n = a.length, hop = Math.round(rate / 50), out = { s: r2(n / rate) };
  if (!n) return null;
  const frames = Math.max(1, Math.floor(n / hop)), env = new Float64Array(frames);
  for (let f = 0; f < frames; f++) { let e = 0; for (let i = f * hop, z = Math.min(n, i + hop); i < z; i++) e += a[i] * a[i]; env[f] = db(e / hop); }
  const loud = [...env].sort((x, y) => y - x), top = loud[Math.floor(frames * 0.05)];
  out.db = Math.round(top);
  if (top < -75) return { ...out, silent: true, tint: '00000000' };
  // Where to look: evenly over the sound, only where something is heard.
  const heard = []; for (let f = 0; f < frames; f++) if (env[f] > top - 20) heard.push(f);
  const looks = Math.min(24, heard.length), power = new Float64Array(HALF);
  for (let i = 0; i < looks; i++) powerAt(a, Math.max(0, Math.min(Math.max(0, n - SIZE), heard[Math.floor((i + 0.5) * heard.length / looks)] * hop - HALF)), power);
  const hzOf = k => k * rate / SIZE, bands = new Float64Array(8);
  for (let k = 1; k < HALF; k++) { const hz = hzOf(k); let b = 7; while (b && hz < BANDS[b]) b--; bands[b] += power[k]; }
  const most = Math.max(...bands);
  out.tint = [...bands].map(v => Math.max(0, Math.min(15, Math.round(15 + (db(v / most)) / 3))).toString(16)).join('');
  // A tone stands far above what is beside it; the strongest such line that also carries something of the whole.
  let best = 0, tone = null; const total = power.reduce((x, y) => x + y, 0);
  for (let k = Math.ceil(80 * SIZE / rate); k < HALF - 40 && hzOf(k) < 9000; k++) {
    if (power[k] < power[k - 1] || power[k] < power[k + 1] || power[k] < total * 0.01) continue;
    const w = Math.max(12, Math.round(k * 0.12)), near = [];
    for (let j = 5; j <= w; j++) { near.push(power[k + j] ?? 0); if (k - j > 0) near.push(power[k - j]); }
    const floor = near.sort((x, y) => x - y)[near.length >> 1], line = power[k - 1] + power[k] + power[k + 1], over = db(line / (floor * 3 + 1e-20));
    if (over > 20 && line * Math.min(1, over / 30) > best) { best = line * Math.min(1, over / 30); tone = k; }
  }
  if (tone && n > SIZE) {
    const d = power[tone + 1] - power[tone - 1], s = 2 * power[tone] - power[tone - 1] - power[tone + 1];
    out.hz = Math.round(hzOf(tone + (s > 0 ? d / (2 * s) : 0)));
  }
  // The rhythm of the tone by itself where there is one: a beep between other noise still has its beat.
  let beat = null;
  if (n > rate * 0.4) {
    const long = Math.min(frames, 50 * 40);
    if (out.hz) {
      const w = 2 * Math.PI * out.hz / rate, c = 2 * Math.cos(w), lev = new Float64Array(long);
      for (let f = 0; f < long; f++) { let p = 0, q = 0; for (let i = f * hop, z = Math.min(n, i + hop); i < z; i++) { const v = a[i] + c * p - q; q = p; p = v; } lev[f] = db((p * p + q * q - c * p * q) / (hop * hop)); }
      beat = rhythm(lev, hop / rate);
    }
    beat ??= rhythm(env.subarray(0, long), hop / rate);
  }
  if (beat) { out.beat = beat.every; out.on = beat.share; }
  const part = Math.max(1, Math.floor(frames / 10)), mean = (x, y) => { let s = 0; for (let i = x; i < y; i++) s += env[i]; return s / Math.max(1, y - x); };
  if (out.s >= 0.5 && !(out.beat > 0.2)) { const p = Array.from({ length: 10 }, (_, i) => mean(i * part, (i + 1) * part)), edge = Math.min(env[0], env[1] ?? env[0], env[frames - 1], env[frames - 2] ?? env[frames - 1]); if (Math.max(...p) - Math.min(...p) < 6 && edge > mean(0, frames) - 12) out.steady = true; }
  return out;
}
