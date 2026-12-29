// The game's own clips and skeletons, read from its files by vicerpf (tools/ext/vicerpf): what a clip of one's own begins with
// (modules/own_clips.mjs) and what a performance is made of (modules/performance_clip.mjs). Only read; what was read is kept in the temporary
// folder of this computer, as it takes seconds, and never leaves it.
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { KINDS, readClips } from './clip-pack.mjs';

const exec = promisify(execFile);
export const DIR = path.join(os.tmpdir(), 'auteur-clips');
const PEOPLE = 'packs.rpf/packs/base/models/metaped_fragments.rpf/';
const short = s => crypto.createHash('sha256').update(s).digest('hex').slice(0, 16);
// vicerpf gives the first of the two numbers of an eye or the jaw; what is missing is at rest.
const whole = (v, type) => (type === 3 ? [v[0], v[1] ?? 0] : v);

export function clipSource({ GtaError, from = null }) {
  let tool = null;
  const read = new Map(), reading = new Map();
  // What was asked for once is not read again, nor twice at the same time. A dictionary's values take tens of megabytes, so only a few are held.
  const once = (key, f, most = 4) => {
    if (read.has(key)) return Promise.resolve(read.get(key));
    if (!reading.has(key)) reading.set(key, f().then(v => { const kind = key.slice(0, key.indexOf('|') + 1), same = [...read.keys()].filter(k => k.startsWith(kind)); if (same.length >= most) read.delete(same[0]); read.set(key, v); return v; }).finally(() => reading.delete(key)));
    return reading.get(key);
  };
  async function vicerpf() {
    if (tool) return tool;
    const m = await (from ?? import('../../tools/vicerpf-client.mjs')).catch(() => null);
    if (!m?.VICERPF_VERSION) throw new GtaError('A clip from data begins with one of the game\'s, which vicerpf reads: unpack its Windows release (github.com/0x000NULL/vicerpf) into tools/ext/vicerpf/. A .zcd file needs no vicerpf.');
    if (!m.GAME) throw new GtaError('A clip from data begins with one of the game\'s: put "gameFiles": "<folder with anim.rpf>" in auteur.local.json.');
    const game = m.GAME.replaceAll('\\', '/');
    return tool = { game, stamp: game + '|' + fs.statSync(game + '/anim.rpf').mtimeMs, run: async (args, more) => { try { return (await exec(m.VICERPF, args, { maxBuffer: 1 << 29, windowsHide: true, ...more })).stdout; } catch (e) { throw new GtaError('vicerpf: ' + String(e.stderr || e.message).trim().split(/\r?\n/)[0]); } } };
  }
  // Written beside and renamed, so that a second process never reads half a file.
  const keep = (file, data) => { fs.mkdirSync(path.dirname(file), { recursive: true }); const part = `${file}.${process.pid}`; fs.writeFileSync(part, data); try { fs.renameSync(part, file); } catch (e) { fs.rmSync(part, { force: true }); if (!fs.existsSync(file)) throw e; } };
  // Every clip dictionary of the game's files, by where it stands. Listed once: a search goes through every archive.
  const entries = () => once('entries|', async () => {
    const { game, stamp, run } = await vicerpf(), file = path.join(DIR, 'base', short(stamp), 'entries.txt');
    if (!fs.existsSync(file)) keep(file, await run(['find', game, '*.zcd']));
    return fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean);
  });
  // A dictionary's file as the game has it, and vicerpf's reading of its values (it knows every kind of channel).
  const openEntry = where => once('file|' + where, async () => {
    const { game, stamp, run } = await vicerpf(), dir = path.join(DIR, 'base', short(stamp + '|' + where)), bin = path.join(dir, 'clip.zcd'), json = path.join(dir, 'clip.json');
    if (!fs.existsSync(json) || !fs.existsSync(bin)) {
      const out = path.join(dir, `out-${process.pid}`);
      const [bytes] = await Promise.all([run(['cat', '--loose', `${game}/${where}`], { encoding: 'buffer' }), run(['convert', `${game}/${where}`, '-o', out, '--overwrite'])]);
      const made = fs.readdirSync(out, { recursive: true }).map(String).find(f => /\.json$/i.test(f));
      if (!made) throw new GtaError(`vicerpf could not read "${where}"`);
      keep(bin, bytes);
      keep(json, fs.readFileSync(path.join(out, made)));
      fs.rmSync(out, { recursive: true, force: true });
    }
    const file = fs.readFileSync(bin);
    return { file, ...readClips(file), values: new Map(JSON.parse(fs.readFileSync(json, 'utf8')).dictionaries.flatMap(d => d.animations).map(a => [a.name, a])) };
  });

  // A dictionary by its name. Many of the game's walks stand in the file of a "mega" dictionary, under names of the form
  // "<dictionary>/<clip>": those files are tried in the order of how many words of the name they share.
  const dictionary = dict => once('dict|' + dict.toLowerCase(), async () => {
    const want = dict.toLowerCase(), all = await entries(), own = all.find(e => e.slice(e.lastIndexOf('/') + 1).toLowerCase() === want + '.zcd');
    const pick = (f, clips) => ({ ...f, dict: want, clips });
    if (own) { const f = await openEntry(own); return pick(f, f.clips); }
    const words = new Set(want.split(/[@_]/)), megas = all.filter(e => /\/mega_[^/]*$/i.test(e)).map(e => { const n = e.slice(e.lastIndexOf('/') + 6, -4).toLowerCase().split(/[@_]/); return { e, extra: n.filter(w => !words.has(w)).length, shared: n.filter(w => words.has(w)).length }; })
      .filter(m => m.shared > 1).sort((a, b) => a.extra - b.extra || b.shared - a.shared);
    for (const m of megas.slice(0, 6)) { const f = await openEntry(m.e), clips = f.clips.filter(c => c.within === want); if (clips.length) return pick(f, clips); }
    throw new GtaError(`the game's files have no dictionary "${dict}" (anim.clips(words) finds them)`);
  });
  const clipIn = (d, clip) => {
    const c = clip ? d.clips.find(x => x.name.toLowerCase() === String(clip).toLowerCase()) : d.clips.find(x => x.parts);
    if (!c?.parts) throw new GtaError(`"${d.dict}" has no clip "${clip}" that can be used. It has: ${d.clips.map(x => x.name).slice(0, 20).join(', ')}`);
    return c;
  };
  const valuesOf = (d, a) => { const same = d.values.get(a.name); if (!same || same.tracks.length !== a.tracks.length) throw new GtaError(`"${d.dict}" was read in two ways that do not agree`); return same; };

  return {
    vicerpf, dictionary,
    // What a clip from data begins as: its animations with the first value of each track. A face stands in the animation of its
    // dictionary with the most channels; a body needs every animation its clip has.
    async base({ dict, clip }, face) {
      const d = await dictionary(dict), c = clipIn(d, clip);
      const used = face ? [d.clips.flatMap(x => x.parts ?? []).map(p => p.animation).sort((x, y) => y.tracks.length - x.tracks.length)[0]] : c.parts.map(p => p.animation);
      return { file: d.file, clip: c.name, parts: used.map(a => ({ tracks: a.tracks, signature: a.signature, flags: a.flags, values: valuesOf(d, a).tracks.map((t, i) => ({ still: whole([t.value ?? t.values[0]].flat(), a.tracks[i].type) })) })) };
    },
    // A clip whole: { name, seconds, frames, tracks: Map("bone:kind" -> a row a frame), tags }, at `fps` frames a second.
    clip: ({ dict, clip }, fps = 30) => once(`clip|${dict}/${clip}@${fps}`.toLowerCase(), async () => {
      const { stamp } = await vicerpf(), file = path.join(DIR, 'base', short(stamp), `clip-${short(`${dict}/${clip}@${fps}`.toLowerCase())}.json`);
      if (fs.existsSync(file)) { const { tracks, ...c } = JSON.parse(fs.readFileSync(file, 'utf8')); return { ...c, tracks: new Map(tracks.map(([k, rows]) => [k, rows.length === 1 ? Array(c.frames).fill(rows[0]) : rows])) }; }
      const d = await dictionary(dict), c = clipIn(d, clip), n = Math.max(2, Math.round(c.seconds * fps) + 1), tracks = new Map();
      for (const p of c.parts) {
        const a = p.animation, seen = valuesOf(d, a);
        a.tracks.forEach((t, i) => {
          const rows = seen.tracks[i].values, flat = v => whole([v].flat(), t.type);
          if (!rows) { tracks.set(`${t.bone}:${t.kind}`, Array(n).fill(flat(seen.tracks[i].value))); return; }
          tracks.set(`${t.bone}:${t.kind}`, Array.from({ length: n }, (_, k) => {
            const x = Math.min(rows.length - 1, (p.from + (p.to - p.from) * k / (n - 1)) / a.seconds * (rows.length - 1)), lo = Math.floor(x + 1e-3), f = x - lo;
            const u = flat(rows[lo]);
            if (f < 1e-2 || lo + 1 >= rows.length) return u;
            const v = flat(rows[lo + 1]), s = t.type === 0 && u.reduce((q, y, j) => q + y * v[j], 0) < 0 ? -1 : 1, m = u.map((y, j) => y + (s * v[j] - y) * f);
            if (t.type !== 0) return m;
            const l = Math.hypot(...m);
            return m.map(y => y / l);
          }));
        });
      }
      const out = { name: `${d.dict}/${c.name}`, seconds: c.seconds, frames: n, tags: c.tags ?? [], moves: tracks.has('0:' + KINDS.movetranslation) };
      keep(file, JSON.stringify({ ...out, tracks: [...tracks].map(([k, rows]) => [k, (rows.every(v => v === rows[0]) ? [rows[0]] : rows).map(v => v.map(x => Math.round(x * 1e6) / 1e6))]) }));
      return { ...out, tracks };
    }, 64),
    async clips(dict) { return (await dictionary(dict)).clips.map(c => ({ clip: c.name, seconds: c.seconds })); },
    // How a person's bones stand in each other at rest: [{ name, t, r }]. The model's file turns the axes: x, z, -y.
    skeleton: sex => once('skeleton|' + sex, async () => {
      const { game, stamp, run } = await vicerpf(), file = path.join(DIR, 'base', short(stamp), `skeleton-${sex}.json`);
      if (!fs.existsSync(file)) {
        const out = path.join(DIR, 'base', short(stamp), `out-${sex}-${process.pid}`);
        await run(['convert', `${game}/${PEOPLE}ambient_${sex}body.zft`, '-o', out, '--overwrite']);
        const made = fs.readdirSync(out, { recursive: true }).map(String).find(f => f.endsWith('.glb'));
        if (!made) throw new GtaError('vicerpf could not read the skeleton of a person');
        const b = fs.readFileSync(path.join(out, made)), nodes = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString()).nodes, bones = [];
        const walk = (i, up) => { const { name, translation: t = [0, 0, 0], rotation: r = [0, 0, 0, 1], children = [] } = nodes[i]; if (!/_skeleton$/.test(name ?? '')) bones.push({ name: name.toUpperCase(), up, t: [t[0], -t[2], t[1]], r: [r[0], -r[2], r[1], r[3]] }); for (const c of children) walk(c, /_skeleton$/.test(name ?? '') ? null : name.toUpperCase()); };
        walk(nodes.findIndex(x => /_skeleton$/.test(x.name ?? '')), null);
        keep(file, JSON.stringify(bones));
        fs.rmSync(out, { recursive: true, force: true });
      }
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    }),
  };
}
