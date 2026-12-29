#!/usr/bin/env node
// Makes mcp/knowledge/data/clips-<build>.json: every animation clip dictionary of the installed game, with its clips, their
// length and what each one moves. The game folder is only read.
//   node tools/data/index-clips.mjs [--build 1794606036] [--out <file>] [--from <folder>] [--jobs 5]
// --from: a folder `vicerpf extract` already filled (<folder>/<archive>/<entry>.zcd), instead of extracting again.
//
// Clip dictionaries (.zcd) are in anim.rpf, but also in the story pack, the other packs and levels.rpf, so every archive
// under the game folder is searched. The .zad files of the cutscenes hold frames that clips point to, not clips.
// About 11 GB is unpacked, an archive at a time, and removed as soon as it is read.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { VICERPF, GAME } from '../vicerpf-client.mjs';
import { readClips } from '../lib/clip-file.mjs';
import { factsOf, pack, unfold } from '../../mcp/knowledge/clips_format.mjs';

const nameOf = f => path.basename(f).replace(/\.zcd$/i, '').toLowerCase();

if (!isMainThread) {
  parentPort.on('message', files => {
    const out = [];
    for (const f of files) {
      try {
        const clips = readClips(fs.readFileSync(f)).map(c => {
          const name = c.name.replace(/^pack:\//i, '').replace(/\.clip$/i, '');
          return { clip: name, seconds: c.seconds, ...factsOf(name, c) };
        });
        out.push({ dict: nameOf(f), clips });
      } catch (e) { out.push({ dict: nameOf(f), error: e.message }); }
    }
    parentPort.postMessage(out);
  });
} else {
  const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
  const build = Number(arg('build', 1794606036)), from = arg('from', null), jobs = Number(arg('jobs', 5));
  const DATA = path.resolve(import.meta.dirname, '..', '..', 'mcp', 'knowledge', 'data');
  const out = path.resolve(arg('out', path.join(DATA, `clips-${build}.json`)));
  if (!GAME) throw Error('Where are the game\'s own files? Set AUTEUR_GAME_DIR, or "gameFiles" in auteur.local.json.');
  const t0 = Date.now(), secs = () => ((Date.now() - t0) / 1000).toFixed(0) + ' s';

  const entries = execFileSync(VICERPF, ['find', GAME, '*.zcd'], { encoding: 'utf8', maxBuffer: 256 << 20 }).split(/\r?\n/).filter(Boolean);
  const archives = new Map();
  for (const e of entries) { const a = path.posix.dirname(e); (archives.get(a) ?? archives.set(a, []).get(a)).push(e); }
  console.log(`${entries.length} clip dictionaries in ${archives.size} archives (${secs()})`);

  const work = from ? path.resolve(from) : fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-clips-'));
  const extract = (a, to) => new Promise((resolve, reject) => {
    const p = spawn(VICERPF, ['extract', path.join(GAME, a), '-o', to, '-p', '*.zcd'], { stdio: ['ignore', 'ignore', 'pipe'] });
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
  const dicts = new Map(), failed = [];
  // The largest archives first, so that no big one is left running alone at the end.
  const queue = [...archives].sort((a, b) => b[1].length - a[1].length);
  let n = 0;
  await Promise.all(Array.from({ length: jobs }, async () => {
    while (queue.length) {
      const [a, files] = queue.shift(), to = from ? work : path.join(work, String(n++));
      if (!from) await extract(a, to);
      // vicerpf writes a named entry at its own path under the folder, with the archive's path in front.
      const at = files.map(e => path.join(to, e));
      const parts = []; for (let i = 0; i < at.length; i += 200) parts.push(read(at.slice(i, i + 200)));
      for (const row of (await Promise.all(parts)).flat()) row.error ? failed.push(row) : dicts.set(row.dict, row.clips);
      if (!from) fs.rmSync(to, { recursive: true, force: true });
    }
  }));
  await Promise.all(workers.map(w => w.terminate()));
  if (!from) fs.rmSync(work, { recursive: true, force: true });
  if (failed.length) { console.error(failed.slice(0, 5)); throw Error(`${failed.length} dictionaries could not be read; nothing was written`); }
  if (dicts.size !== new Set(entries.map(nameOf)).size) throw Error(`read ${dicts.size} dictionaries of ${entries.length}; nothing was written`);

  const inFiles = [...dicts.values()].reduce((n, c) => n + c.length, 0), all = unfold(dicts);
  console.log(`${inFiles} clips in the files; ${all.size - dicts.size} more dictionaries stand only inside others`);
  // Names that are known from elsewhere but have no file in this build: a search that meets one can then say so.
  const known = path.join(DATA, 'dicts.json');
  const named = fs.existsSync(known) ? JSON.parse(fs.readFileSync(known, 'utf8')).filter(x => typeof x === 'string').map(x => x.toLowerCase()) : [];
  const absent = [...new Set(named)].filter(x => !all.has(x)).sort();
  const doc = pack({ build, dicts: all, absent });
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out + '.part', JSON.stringify(doc));
  fs.renameSync(out + '.part', out);
  console.log(`${out}: ${(fs.statSync(out).size / 1048576).toFixed(1)} MB, ${doc.totalDicts} dictionaries, ${doc.totalClips} clips, ${absent.length} names without a file in this build (${secs()})`);
}
