// What somebody says in a performance: sentences of a Windows voice or recordings, each at its time, with the second of every word, and one sound
// file of all of it in step with the performance. modules/performance_clip.mjs puts hands on the words and plays the file with the clip.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ClipError } from './clip-pack.mjs';
import { sentence } from './modules/voice.mjs';
import { num, only } from './performance-steps.mjs';
import { readWav } from './sound_measure.mjs';

const bad = why => { throw new ClipError(why); }, DIR = path.join(os.tmpdir(), 'auteur-voice');

// say as an agent writes it -> { end: when the last of it ends (steps not counted), placed(seconds, timeOf, what) -> { words, lines, seconds } }.
export async function spoken(say, { what, fallback, GtaError }) {
  const list = (Array.isArray(say) ? say : [say]).map(l => (typeof l === 'string' ? { text: l } : l));
  if (!list.length) bad(`${what} is a sentence, or { text, at, voice, rate } or { file, words, at }, or a list of them`);
  const lines = await Promise.all(list.map(async (l, i) => {
    const at = list.length > 1 || Array.isArray(say) ? `${what}[${i}]` : what;
    if (!l || typeof l !== 'object') bad(`${at} is a sentence, or { text, at, voice, rate } or { file, words, at }`);
    only(l, ['text', 'file', 'words', 'at', 'step', 'voice', 'rate'], at);
    if (!!l.text === !!l.file) bad(`${at} has text (a voice of Windows says it) or file (a recording, WAV)`);
    const from = num(l.at ?? (i ? NaN : 0.4), `${at}.at (seconds)`, 0, 600);
    if (l.text) {
      if (typeof l.text !== 'string' || !l.text.trim() || l.text.length > 2000) bad(`${at}.text is a sentence of up to 2000 characters`);
      if (l.words) bad(`${at}: words go with a recording; those of a text are known`);
      const s = await sentence(l.text, { voice: l.voice, fallback, rate: num(l.rate ?? 0, `${at}.rate`, -10, 10), GtaError });
      return { at: from, step: l.step, file: s.file, seconds: s.seconds, words: s.when, name: at };
    }
    if (l.voice !== undefined || l.rate !== undefined) bad(`${at}: voice and rate go with text`);
    if (!fs.existsSync(l.file)) bad(`${at}: there is no file ${l.file}`);
    const { rate, mono } = (() => { try { return readWav(l.file); } catch (e) { return bad(`${at}: ${e.message}`); } })(), seconds = mono.length / rate;
    // A recording does not say when its words fall: whoever gives it does.
    const words = Object.entries(l.words ?? {}).map(([t, word]) => ({ at: num(Number(t), `${at}.words: its keys are seconds in the file ({ 0.4: "you" });`, 0, seconds), word: String(word) })).sort((a, b) => a.at - b.at);
    return { at: from, step: l.step, file: path.resolve(l.file), seconds, words, name: at };
  }));
  return {
    end: Math.max(...lines.map(l => (l.step === undefined ? l.at + l.seconds : 0))),
    placed(seconds, timeOf) {
      const set = lines.map(l => ({ ...l, at: l.at + (l.step === undefined ? 0 : timeOf(l.step, l.name)) })).sort((a, b) => a.at - b.at);
      set.forEach((l, i) => {
        if (l.at + l.seconds > seconds + 0.05) bad(`${l.name}: it is said until ${(l.at + l.seconds).toFixed(1)} s, and the steps last ${seconds.toFixed(1)}. Add { stand: ${Math.ceil(l.at + l.seconds - seconds + 0.5)} }, or begin earlier with at`);
        if (i && l.at < set[i - 1].at + set[i - 1].seconds - 0.01) bad(`${l.name} begins at ${l.at.toFixed(2)} s, while the line before it is said until ${(set[i - 1].at + set[i - 1].seconds).toFixed(2)}`);
      });
      return { seconds, lines: set.map(({ at, file, seconds }) => ({ at, file, seconds })), words: set.flatMap(l => l.words.map(w => ({ word: w.word, at: Math.round((l.at + w.at) * 1000) / 1000 }))) };
    },
  };
}
// One WAV of the lines from a second of the performance on, after `lead` seconds of silence, with the shapes of the mouth beside it as ped.lips takes them.
export function track({ lines, seconds }, { from = 0, lead = 0 } = {}) {
  const file = path.join(DIR, `track-${crypto.createHash('sha1').update(JSON.stringify([lines, seconds, from, lead])).digest('hex').slice(0, 20)}.wav`);
  if (fs.existsSync(file)) return file;
  const read = lines.map(l => ({ ...l, ...readWav(l.file) })), rate = Math.max(...read.map(l => l.rate)), long = lead + seconds - from, out = new Float32Array(Math.ceil(long * rate));
  for (const l of read) for (let i = Math.max(0, Math.ceil((lead + l.at - from) * rate)), n = Math.min(out.length, Math.floor((lead + l.at - from + l.seconds) * rate)); i < n; i++) {
    const t = i / rate - lead + from; if (t < from) continue;
    const x = (t - l.at) * l.rate, a = Math.floor(x); if (a >= 0 && a + 1 < l.mono.length) out[i] += l.mono[a] + (l.mono[a + 1] - l.mono[a]) * (x - a);
  }
  const b = Buffer.alloc(44 + 2 * out.length);
  b.write('RIFF', 0, 'latin1'); b.writeUInt32LE(36 + 2 * out.length, 4); b.write('WAVEfmt ', 8, 'latin1'); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(2 * rate, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36, 'latin1'); b.writeUInt32LE(2 * out.length, 40);
  out.forEach((v, i) => b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + 2 * i));
  // Only when all of them are named: a recording among them has its lips made from the sound.
  const named = lines.map(l => { try { return JSON.parse(fs.readFileSync(l.file + '.lips.json', 'utf8')).shapes; } catch { return null; } });
  fs.mkdirSync(DIR, { recursive: true });
  if (named.every(Boolean)) {
    const shapes = []; let now = 0;
    lines.forEach((l, i) => { for (const [t, id, d] of named[i]) { const a = Math.max(0, lead + l.at + t - from), z = lead + l.at + t + d - from; if (z <= lead || z <= now) continue; if (a > now + 0.001) shapes.push([now, 0, a - now]); shapes.push([a, id, z - a]); now = z; } });
    if (long > now) shapes.push([now, 0, long - now]);
    fs.writeFileSync(file + '.lips.json', JSON.stringify({ seconds: long, shapes, words: [] }));
  }
  const part = `${file}.${process.pid}`; fs.writeFileSync(part, b); fs.renameSync(part, file);
  return file;
}
