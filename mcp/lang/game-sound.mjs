// A sound of the game's own, as a WAV: found in the catalogue by its name or by words, decoded from the game's files by vicerpf
// once, and kept in the temp folder. For whatever takes a sound file: sound.play, the sounds of a film, capture.hear.
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { searchSounds, soundNamed, soundsSummary } from '../knowledge/sounds_index.mjs';

const DIR = path.join(os.tmpdir(), 'auteur-game-sounds'), making = new Map();
// A path of the user's, and not words or the name of a sound in the game.
export const isFile = v => path.isAbsolute(v) || /^[a-z]+:\/\//i.test(v) || /^\.{1,2}[\\/]/.test(v) || /\.(?:wav|mp3|flac|m4a|aac|wma|ogg|opus|mp4)$/i.test(v);

// Which sound the words mean. Half of what was asked has to be in the name; what is not is said (without).
export function pick(words, fail) {
  const exact = soundNamed(words); if (exact) return exact;
  const sum = soundsSummary(); if (!sum.available) fail(`the game's own sounds are not listed on this machine: ${sum.reason}. A sound file of the user's needs its whole path`);
  const r = searchSounds(words, { limit: 4, perFile: 1 }), best = r.files[0];
  if (!best || best.fits <= 0.5) fail(`the game has no sound called ${JSON.stringify(String(words))}${best ? `. The nearest: ${r.files.map(f => f.sounds[0].sound).join(', ')}` : ''}. sound.find("a word or two") searches them; a sound file of the user's needs its whole path`);
  return { ...soundNamed(best.sounds[0].sound), ...(best.missing ? { without: best.missing } : {}), others: r.files.slice(1).map(f => f.sounds[0].sound) };
}

async function tool(fail) {
  const m = await import('../../tools/vicerpf-client.mjs').catch(() => null);
  if (!m?.VICERPF_VERSION) fail('the game\'s own sounds are read from its files by vicerpf: unpack its Windows release (github.com/0x000NULL/vicerpf) into tools/ext/vicerpf/');
  if (!m.GAME) fail('where the game\'s own files are is not known: put "gameFiles": "<folder with audio.rpf>" in auteur.local.json');
  return m;
}
// All sounds of the file it is in are decoded at once and kept: the next one of them is there already.
export async function decoded(hit, fail) {
  const m = await tool(fail), stamp = fs.statSync(path.join(m.GAME, hit.entry.split('/')[0].endsWith('.rpf') ? hit.entry.split('/')[0] : hit.entry.split('/').slice(0, 2).join('/'))).mtimeMs;
  const dir = path.join(DIR, crypto.createHash('sha1').update(`${m.GAME}|${stamp}|${hit.entry}`).digest('hex').slice(0, 16));
  const there = () => { const at = path.join(dir, hit.single ? 'one.wav' : `${hit.id}.wav`); return fs.existsSync(at) ? at : null; };
  if (there()) return there();
  if (!making.has(dir)) making.set(dir, (async () => {
    const out = `${dir}.${process.pid}`;
    try {
      await new Promise((resolve, reject) => execFile(m.VICERPF, ['convert', path.join(m.GAME, hit.entry), '--wav', '-o', out], { windowsHide: true, maxBuffer: 1 << 26, timeout: 90000 }, (e, o, err) => (e ? reject(Error(String(err || e.message).trim().split(/\r?\n/)[0])) : resolve())));
      const wavs = fs.readdirSync(out, { recursive: true }).map(String).filter(f => f.endsWith('.wav'));
      fs.mkdirSync(dir, { recursive: true });
      for (const f of wavs) fs.renameSync(path.join(out, f), path.join(dir, wavs.length === 1 ? 'one.wav' : `${/^\d+_([0-9a-f]{8})/.exec(path.basename(f))?.[1] ?? path.basename(f, '.wav').replace(/^\d+_/, '')}.wav`));
    } finally { fs.rmSync(out, { recursive: true, force: true }); }
  })().finally(() => making.delete(dir)));
  try { await making.get(dir); } catch (e) { fail(`vicerpf could not read ${hit.key}: ${e.message}`); }
  return there() ?? fail(`${hit.key} has no sound ${hit.id}`);
}
// What sound.play and a film make of their first word: a file stays as it is.
export async function gameSound(words, fail) {
  const hit = pick(words, fail);
  return { file: await decoded(hit, fail), ...hit.facts, ...(hit.without ? { without: hit.without } : {}), ...(hit.others?.length ? { others: hit.others } : {}) };
}
