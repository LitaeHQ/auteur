// Clips for the tests of the cutting table: every picture carries its own number and that of its clip as light and dark
// fields, over a pattern that moves, and the sound has a click at the first sample of every tenth frame. Read back from
// a film, a picture then says which frame of which clip it is, and a click where that frame's sound lies.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { crc32, deflateSync } from 'node:zlib';
import { HELPER } from '../../mcp/capture.mjs';

export const EVERY = 10, RATE = 48000, BITS = 16;
const chunk = (type, data) => { const b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length); b.write(type, 4, 'latin1'); data.copy(b, 8); b.writeUInt32BE(crc32(b.subarray(4, -4)), b.length - 4); return b; };
export function png(w, h, rgb) {
  const head = Buffer.alloc(13), rows = Buffer.alloc((w * 3 + 1) * h);
  head.writeUInt32BE(w); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  for (let y = 0; y < h; y++) rgb.copy(rows, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('IDAT', deflateSync(rows, { level: 1 })), chunk('IEND', Buffer.alloc(0))]);
}
// 16 fields over the middle quarter: 4 bits for the clip, 12 for the frame. They stay readable under a title at the foot.
export function picture(w, h, clip, frame, tint = [40, 90, 160]) {
  const px = Buffer.alloc(w * h * 3), code = clip << 12 | frame, top = Math.floor(h * 3 / 8), foot = Math.floor(h * 5 / 8);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 3;
    if (y >= top && y < foot) px.fill(code >> BITS - 1 - Math.floor(x * BITS / w) & 1 ? 225 : 30, i, i + 3);
    else { const v = (x + frame * 6 >> 5) + (y >> 5) & 1 ? 1 : 0.45; for (let c = 0; c < 3; c++) px[i + c] = tint[c] * v; }
  }
  return px;
}
export function wav(samples) {  // one channel of -1..1, written as stereo
  const b = Buffer.alloc(44 + samples.length * 4);
  b.write('RIFF', 0); b.writeUInt32LE(36 + samples.length * 4, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22);
  b.writeUInt32LE(RATE, 24); b.writeUInt32LE(RATE * 4, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(samples.length * 4, 40);
  samples.forEach((v, i) => { const q = Math.round(Math.max(-1, Math.min(1, v)) * 32767); b.writeInt16LE(q, 44 + i * 4); b.writeInt16LE(q, 46 + i * 4); });
  return b;
}
export const tone = (seconds, hz, level = 0.3) => Array.from({ length: Math.round(seconds * RATE) }, (_, i) => level * Math.sin(2 * Math.PI * hz * i / RATE));
export function clicks(frames, fps, hz, level = 0.6) {
  const s = new Array(Math.round(frames * RATE / fps)).fill(0);
  for (let f = 0; f < frames; f += EVERY) { const at = Math.round(f * RATE / fps); for (let i = 0; i < 480 && at + i < s.length; i++) s[at + i] = level * Math.sin(2 * Math.PI * hz * i / RATE) * (1 - i / 480); }
  return s;
}
// One request to a process of the cutting table.
export function table(request, { exe = HELPER } = {}) {
  return new Promise((done, bad) => {
    const p = spawn(exe, ['cut'], { windowsHide: true, stdio: ['pipe', 'pipe', 'inherit'] });
    let out = '';
    p.stdout.setEncoding('utf8').on('data', d => { out += d; });
    p.on('error', bad);
    p.on('close', code => { try { done(JSON.parse(out.trim().split('\n').at(-1))); } catch { bad(Error(`the cutting table ended with ${code}: ${out.slice(-300)}`)); } });
    p.stdin.write(JSON.stringify(request) + '\n');
  });
}
// What a film shows, frame by frame: { ms, clip, frame }; clear: the darkest light field against the lightest dark one.
export async function readFrames(file, opts = {}) {
  const r = await table({ cmd: 'read', path: file, columns: BITS, rows: 8, ...opts });
  if (!r.ok) throw Error(r.error);
  return r.frames.map(f => {
    const g = [...Buffer.from(f.grid, 'base64').subarray(BITS * 3, BITS * 4)], code = g.reduce((n, v) => n * 2 + (v > 125 ? 1 : 0), 0);
    return { ms: f.ms, clip: code >> 12, frame: code & 4095, clear: Math.min(...g.filter(v => v > 125), 255) - Math.max(...g.filter(v => v <= 125), 0) };
  });
}
// Where the clicks of one pitch begin in a 48 kHz stereo WAV, in samples.
export function findClicks(file, hz, { least = 0.05 } = {}) {
  const b = fs.readFileSync(file), n = (b.length - 44) / 4 | 0, len = 480, like = clicks(1, 100, hz, 1).slice(0, len), out = [];
  const s = new Float32Array(n); for (let i = 0; i < n; i++) s[i] = b.readInt16LE(44 + i * 4) / 32768;
  const norm = like.reduce((a, v) => a + v * v, 0), at = i => { let c = 0; for (let k = 0; k < len; k++) c += s[i + k] * like[k]; return c / norm; };
  for (let i = 0; i + len < n; i++) {
    if (Math.abs(s[i]) < least / 3) continue;
    let best = 0, where = 0;
    for (let k = Math.max(0, i - 200); k < Math.min(n - len, i + 300); k++) { const v = at(k); if (v > best) best = v, where = k; }
    if (best > least) { out.push(where); i = where + len + 400; } else i += 250;  // what was looked through is not looked through again
  }
  return out;
}
