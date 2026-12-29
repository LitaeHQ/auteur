// Measuring recorded sound: how loud it is over time, how much of it lies in a band of frequencies, and whether a
// known recording is in it. Plain arithmetic on 16-bit PCM WAV files, so a claim about a clip's sound can be checked
// on the samples that were decoded from the clip, not on a flag.
import fs from 'node:fs';

const db = v => v > 0 ? Math.round(200 * Math.log10(v)) / 10 : -120;

// { rate, channels, mono, top, power } of a 16-bit PCM WAV file, one number a frame: the channels' mean (-1..1), the
// loudest channel and the channels' mean square. Levels come from the last two: a sound on one side only loses 6 dB in
// the mean, and one that is opposite left and right disappears in it.
export function readWav(file) {
  const b = fs.readFileSync(file);
  if (b.length < 12 || b.toString('latin1', 0, 4) !== 'RIFF' || b.toString('latin1', 8, 12) !== 'WAVE') throw new Error(`${file} is not a WAV file`);
  let rate = 0, channels = 0, bits = 0, tag = 0;
  for (let at = 12; at + 8 <= b.length;) {
    const id = b.toString('latin1', at, at + 4), size = b.readUInt32LE(at + 4), body = at + 8;
    if (id === 'fmt ') { tag = b.readUInt16LE(body); channels = b.readUInt16LE(body + 2); rate = b.readUInt32LE(body + 4); bits = b.readUInt16LE(body + 14); }
    if (id === 'data') {
      if (bits !== 16 || !channels || (tag !== 1 && tag !== 0xFFFE)) throw new Error(`${file}: only 16-bit PCM is read here`);
      const n = Math.floor(Math.min(size, b.length - body) / 2 / channels), mono = new Float32Array(n), top = new Float32Array(n), power = new Float32Array(n);
      for (let i = 0; i < n; ++i) {
        let s = 0, p = 0, m = 0;
        for (let c = 0; c < channels; ++c) { const v = b.readInt16LE(body + (i * channels + c) * 2) / 32768; s += v; p += v * v; m = Math.max(m, Math.abs(v)); }
        mono[i] = s / channels; top[i] = m; power[i] = p / channels;
      }
      return { rate, channels, mono, top, power };
    }
    at = body + size + (size & 1);
  }
  throw new Error(`${file} holds no sound data`);
}

// The level of one stretch, in seconds from the start: { rmsDb, peakDb }.
export function level({ rate, mono, top, power }, from = 0, to = mono.length / rate) {
  const a = Math.max(0, Math.round(from * rate)), z = Math.min(mono.length, Math.round(to * rate));
  let sum = 0, peak = 0;
  for (let i = a; i < z; ++i) { const v = top ? top[i] : Math.abs(mono[i]); sum += power ? power[i] : v * v; if (v > peak) peak = v; }
  return { rmsDb: z > a ? db(Math.sqrt(sum / (z - a))) : -120, peakDb: db(peak) };
}

// The spectrum of a stretch: mean power per bin over half-overlapping Hann windows.
const SIZE = 4096;
export function spectrum({ rate, mono }, from = 0, to = mono.length / rate) {
  const a = Math.max(0, Math.round(from * rate)), z = Math.min(mono.length, Math.round(to * rate));
  const power = new Float64Array(SIZE / 2 + 1);
  let n = 0;
  for (let at = a; at + SIZE <= z; at += SIZE / 2, ++n) {
    const re = new Float64Array(SIZE), im = new Float64Array(SIZE);
    for (let i = 0; i < SIZE; ++i) re[i] = mono[at + i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / SIZE));
    fft(re, im);
    for (let k = 0; k <= SIZE / 2; ++k) power[k] += (re[k] * re[k] + im[k] * im[k]);
  }
  if (n) for (let k = 0; k <= SIZE / 2; ++k) power[k] /= n;
  return { hz: rate / SIZE, power, windows: n };
}
// The level of the sound between two frequencies, in dB on the same scale as level().
export function band(sound, lo, hi, from, to) {
  const s = spectrum(sound, from, to);
  let sum = 0;
  for (let k = Math.max(1, Math.ceil(lo / s.hz)); k <= Math.min(SIZE / 2, Math.floor(hi / s.hz)); ++k) sum += s.power[k];
  return db(Math.sqrt(2 * sum / (SIZE * SIZE * 0.375)));
}
// The strongest tones of a stretch: [{ hz, db }], loudest first.
export function tones(sound, from, to, { count = 5, lo = 100, hi = 8000 } = {}) {
  const s = spectrum(sound, from, to), out = [];
  for (let k = Math.max(2, Math.ceil(lo / s.hz)); k <= Math.min(SIZE / 2 - 2, Math.floor(hi / s.hz)); ++k)
    if (s.power[k] > s.power[k - 1] && s.power[k] >= s.power[k + 1]) out.push({ hz: Math.round(k * s.hz), db: db(Math.sqrt(2 * s.power[k] / (SIZE * SIZE * 0.375))) });
  return out.sort((x, y) => y.db - x.db).slice(0, count);
}

// Where a known recording sits in a sound and how alike they are: { match: 0..1, at: seconds, gainDb, heard, why? }. Both
// are brought to 8 kHz; match is the peak of the normalised cross-correlation, so it does not depend on how loud either is.
// The sound may begin or end in the middle of the recording: heard says how much of its length was compared (1: all of it),
// at is below 0 when it began earlier. A short piece matches anything a little, so a piece has to be PIECE seconds long
// (or the whole, when that is shorter or whole is asked for), and longer pieces are preferred over shorter ones that look as good.
const PIECE = 1;
export function findIn(sound, known, { whole = false } = {}) {
  const x = resample(sound, 8000), y = resample(known, 8000);
  let size = 1;
  while (size < x.length + y.length) size *= 2;
  const xr = new Float64Array(size), xi = new Float64Array(size), yr = new Float64Array(size), yi = new Float64Array(size);
  xr.set(x); yr.set(y);
  fft(xr, xi); fft(yr, yi);
  for (let k = 0; k < size; ++k) { const r = xr[k] * yr[k] + xi[k] * yi[k], i = xi[k] * yr[k] - xr[k] * yi[k]; xr[k] = r; xi[k] = -i; }
  fft(xr, xi);  // the inverse, by the conjugate
  const sums = new Float64Array(x.length + 1);
  for (let i = 0; i < x.length; ++i) sums[i + 1] = sums[i] + x[i] * x[i];
  let yy = 0;
  for (const v of y) yy += v * v;
  const ysums = new Float64Array(y.length + 1);
  for (let i = 0; i < y.length; ++i) ysums[i + 1] = ysums[i] + y[i] * y[i];
  const best = { match: 0, at: 0, gainDb: -120, heard: 0 }, least = whole ? y.length : Math.min(y.length, PIECE * 8000), sec = n => Math.round(n / 80) / 100;
  if (x.length < least) return { ...best, why: `the recording is too short to tell: ${sec(x.length)} s, and it takes ${sec(least)} s of the ${sec(y.length)} s looked for` };
  let score = 0;
  for (let lag = least - y.length; lag + least <= x.length; ++lag) {
    const a = Math.max(0, lag), z = Math.min(x.length, lag + y.length), n = z - a, e = sums[z] - sums[a], k = ysums[z - lag] - ysums[a - lag];
    // A piece of the known recording that is next to silent says nothing.
    if (!(e > 0 && k > yy * 0.02)) continue;
    const c = Math.abs(xr[lag < 0 ? lag + size : lag]) / size, m = c / Math.sqrt(e * k), s = m * Math.sqrt(n / y.length);
    if (s > score) { score = s; best.match = m; best.at = lag / 8000; best.gainDb = db(c / k); best.heard = n / y.length; }
  }
  best.match = Math.round(best.match * 1000) / 1000;
  best.at = Math.round(best.at * 1000) / 1000;
  best.heard = Math.round(best.heard * 1000) / 1000;
  if (best.heard > 0 && best.heard < 1) best.why = `only a part was compared, ${sec(best.heard * y.length)} of ${sec(y.length)} s: the recording ${best.at < 0 ? 'begins' : 'ends'} in the middle of it`;
  return best;
}

// Low-passed by averaging over the new step (good enough below 3 kHz, where speech is), then read at the new rate; the
// mean is taken out.
function resample({ rate, mono }, to) {
  const step = rate / to, n = Math.floor(mono.length / step), out = new Float64Array(n);
  let mean = 0;
  for (let i = 0; i < n; ++i) {
    const a = Math.floor(i * step), z = Math.max(a + 1, Math.min(mono.length, Math.floor((i + 1) * step)));
    let s = 0;
    for (let k = a; k < z; ++k) s += mono[k];
    out[i] = s / (z - a);
    mean += out[i];
  }
  mean /= n || 1;
  for (let i = 0; i < n; ++i) out[i] -= mean;
  return out;
}

export function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; ++i) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const half = len / 2, cos = new Float64Array(half), sin = new Float64Array(half);
    for (let k = 0; k < half; ++k) { cos[k] = Math.cos(-2 * Math.PI * k / len); sin[k] = Math.sin(-2 * Math.PI * k / len); }
    for (let i = 0; i < n; i += len) for (let k = 0; k < half; ++k) {
      const a = i + k, b = a + half, tr = re[b] * cos[k] - im[b] * sin[k], ti = re[b] * sin[k] + im[b] * cos[k];
      re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
    }
  }
}
