// The game's own model files by the name of the model, read with vicerpf: what a thing's surface really shows (model_surface.mjs).
// Where each model lies is asked once per game (a search of all archives, 15 s) and kept beside the pictures of own_texture.mjs.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { hex, modelKey } from '../natives.mjs';
import { readSurface } from './model_surface.mjs';

export function modelFiles({ exe, game, dir = path.join(os.tmpdir(), 'auteur-textures'), run = null }) {
  run ??= (args, binary) => new Promise((resolve, reject) => execFile(exe, args, { windowsHide: true, maxBuffer: 1 << 28, ...(binary ? { encoding: 'buffer' } : {}) }, (e, out, err) => e ? reject(new Error('vicerpf: ' + String(err || e.message).trim().split(/\r?\n/)[0])) : resolve(out)));
  let list = null, distant = null; const read = new Map();
  const places = () => list ??= (async () => {
    const stamp = (() => { try { const s = fs.statSync(path.join(game, 'levels.rpf')); return `${s.size.toString(36)}-${Math.round(s.mtimeMs).toString(36)}`; } catch { return 'unknown'; } })(), kept = path.join(dir, `models-${stamp}.txt`);
    let text; try { text = fs.readFileSync(kept, 'utf8'); } catch {
      text = (await Promise.all(['*.zdr', '*.zft'].map(p => run(['find', game, p])))).join('\n').split(/\r?\n/).filter(l => l && !l.startsWith('data.rpf')).join('\n');
      fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(kept + process.pid, text); fs.renameSync(kept + process.pid, kept);
    }
    const by = new Map(); for (const l of text.split('\n')) { const name = l.slice(l.lastIndexOf('/') + 1, -4).toLowerCase(); if (!by.has(name) || l.endsWith('.zft')) by.set(name, l); }
    return by;
  })().catch(e => { list = null; throw e; });
  return {
    // The name of a model by its key, for those the tables have no name for: what the game draws from afar (_batchlod, _batch_slod).
    async nameOf(key) {
      distant ??= places().then(by => new Map([...by.keys()].filter(n => /lod/.test(n)).map(n => [hex(modelKey(n)), n])));
      return (await distant.catch(e => { distant = null; throw e; })).get(String(key)) ?? null;
    },
    async placeOf(model) { return (await places()).get(String(model).toLowerCase()) ?? null; },
    // The model's own file, or null.
    async body(model) { const at = (await places()).get(String(model).toLowerCase()); return at ? await run(['cat', path.join(game, at)], true) : null; },
    // readSurface's answer for a model, or null when no file has it.
    surface(model) {
      const key = String(model).toLowerCase(); if (read.has(key)) return read.get(key);
      const p = (async () => { const at = (await places()).get(key); return at ? readSurface(await run(['cat', path.join(game, at)], true)) : null; })();
      read.set(key, p); p.catch(() => read.delete(key)); if (read.size > 24) read.delete(read.keys().next().value);
      return p;
    },
  };
}
