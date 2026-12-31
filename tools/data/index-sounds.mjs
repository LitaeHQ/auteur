#!/usr/bin/env node
// Makes mcp/knowledge/data/sounds-<build>.json: every sound effect in the installed game's files, with what was measured of it
// (length, loudness, pitch, rhythm). The game folder is only read, and nothing is played: the files are decoded and measured.
//   node tools/data/index-sounds.mjs [--build 1794606036] [--out <file>] [--only <part of an archive's name>] [--jobs 4]
//
// The effects are in audio.rpf, one file (.awc) per subject with a readable name and in it up to thousands of sounds that go by a
// number, the lower 29 bits of the joaat of their name. Speech, radio, score and the echoes of rooms are left out: they
// have calls of their own or are no sounds. Names are recovered where a whole numbered row of them fits (nameRows).
// Some 4 GB is unpacked to the temp folder, an archive at a time, and removed as soon as it is measured. Takes a few minutes.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { VICERPF, GAME } from '../vicerpf-client.mjs';
import { readWav, measure } from '../lib/sound-measure.mjs';
import { nameRows } from '../lib/sound-names.mjs';
import { pack, groupOf } from '../../mcp/knowledge/sounds_format.mjs';

const NOT = /radiostation|speech|dispatch|\.score|core\.system/;

if (!isMainThread) {
  parentPort.on('message', files => parentPort.postMessage(files.map(f => {
    try { const w = readWav(fs.readFileSync(f.file)); return w ? { ...f, m: measure(w), channels: w.channels } : { ...f, error: 'not a 16-bit WAV' }; } catch (e) { return { ...f, error: e.message }; }
  })));
} else {
  const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
  const build = Number(arg('build', 1794606036)), only = arg('only', ''), jobs = Number(arg('jobs', 4));
  const out = path.resolve(arg('out', path.join(import.meta.dirname, '..', '..', 'mcp', 'knowledge', 'data', `sounds-${build}.json`)));
  if (!GAME) throw Error('Where are the game\'s own files? Set AUTEUR_GAME_DIR, or "gameFiles" in auteur.local.json.');
  if (only && !arg('out')) throw Error('--only makes a part of the catalogue: say where with --out');
  const t0 = Date.now(), secs = () => ((Date.now() - t0) / 1000).toFixed(0) + ' s';
  const entries = execFileSync(VICERPF, ['find', GAME, '*.awc'], { encoding: 'utf8', maxBuffer: 256 << 20 }).split(/\r?\n/).filter(e => /^(?:audio\.rpf\/sfx|pack\/shared_minigame000)\//.test(e) && !NOT.test(e) && e.includes(only));
  const archives = new Map();
  for (const e of entries) { const a = path.posix.dirname(e); (archives.get(a) ?? archives.set(a, []).get(a)).push(e); }
  console.log(`${entries.length} files of sounds in ${archives.size} archives (${secs()})`);

  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-sounds-'));
  const convert = (a, to) => new Promise((resolve, reject) => {
    const p = spawn(VICERPF, ['convert', path.join(GAME, a), '--wav', '-o', to], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
    let err = ''; p.stderr.on('data', d => { err = (err + d).slice(-1000); });
    p.on('error', reject); p.on('exit', code => code ? reject(Error(`${a}: ${err}`)) : resolve());
  });
  const workers = Array.from({ length: Math.min(6, os.availableParallelism()) }, () => new Worker(new URL(import.meta.url)));
  const idle = [...workers], waiting = [];
  const read = files => new Promise((resolve, reject) => {
    const go = w => {
      const done = f => v => { w.off('message', ok); w.off('error', bad); idle.push(w); waiting.shift()?.(idle.pop()); f(v); };
      const ok = done(resolve), bad = done(reject);
      w.on('message', ok); w.on('error', bad); w.postMessage(files);
    };
    idle.length ? go(idle.pop()) : waiting.push(go);
  });
  const found = [], failed = [], empty = [];
  // The largest first, so that no big one is left running alone at the end.
  const queue = [...archives].sort((a, b) => b[1].length - a[1].length); let n = 0;
  try {
    await Promise.all(Array.from({ length: jobs }, async () => {
      while (queue.length) {
        const [a, list] = queue.shift(), to = path.join(work, String(n++));
        await convert(a, to);
        const files = [];
        for (const e of list) {
          const at = path.join(to, e), name = path.posix.basename(e, '.awc');
          // A file with one sound comes as <name>.awc.wav, with more as a folder of <place>_<number>.wav.
          const some = fs.existsSync(at) ? fs.readdirSync(at).filter(f => f.endsWith('.wav')) : [];
          if (some.length) for (const f of some) files.push({ entry: e, name, id: /^\d+_([0-9a-f]{8})/.exec(f)?.[1] ?? f.replace(/^\d+_|\.wav$/g, ''), file: path.join(at, f) });
          else if (fs.existsSync(at + '.wav')) files.push({ entry: e, name, id: '', file: at + '.wav' });
          else empty.push(e);
        }
        const parts = []; for (let i = 0; i < files.length; i += 100) parts.push(read(files.slice(i, i + 100)));
        for (const r of (await Promise.all(parts)).flat()) (r.error || !r.m ? failed : found).push(r);
        fs.rmSync(to, { recursive: true, force: true });
        console.log(`${a}: ${files.length} sounds (${secs()})`);
      }
    }));
  } finally { await Promise.all(workers.map(w => w.terminate())); fs.rmSync(work, { recursive: true, force: true }); }
  if (failed.length > found.length / 50) { console.error(failed.slice(0, 5)); throw Error(`${failed.length} sounds could not be read; nothing was written`); }
  const files = new Map();
  for (const f of found) { const g = files.get(f.entry) ?? files.set(f.entry, { entry: f.entry, group: groupOf(f.entry), name: f.name, sounds: [] }).get(f.entry); g.sounds.push({ id: f.id, ...f.m, ...(f.channels > 1 ? { ch: f.channels } : {}) }); }
  const list = [...files.values()].sort((a, b) => (a.entry < b.entry ? -1 : 1));
  for (const f of list) f.sounds.sort((a, b) => (a.id < b.id ? -1 : 1));
  const names = nameRows(list);
  const text = JSON.stringify(pack({ build, files: list }));
  fs.writeFileSync(out + '.part', text); fs.renameSync(out + '.part', out);
  console.log(`${found.length} sounds of ${list.length} files, ${names} with a recovered name, ${empty.length} files without a sound, ${failed.length} unread (${secs()}, ${(text.length / 1e6).toFixed(1)} MB)\n${out}`);
}
