// The same film as files and a timeline that other editors open (OpenTimelineIO), for whoever goes on with it elsewhere.
//
// Every shot is a file of its own in the film's size, rate and colours, a little longer at both ends than the film shows it, with
// its own sound untouched. What lies over the shots (titles, subtitles, fades through a colour) are see-through pictures on
// tracks above them, that come and go by ordinary dissolves. Every sound is a file at the level it has in the film. So nothing
// depends on how an editor names an effect: whoever knows clips, tracks and dissolves shows and plays the film.
//
// A file keeps its name as long as its clip does. A shot that is filmed again is written over the old one, and takes its place
// in every project that has it.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import * as otio from './otio.mjs';
import { RATE } from './cut_plan.mjs';

const FORMAT = 'auteur.open-film/1', HANDLE_S = 1;
const sha = x => createHash('sha256').update(typeof x === 'string' ? x : JSON.stringify(x)).digest('hex');
export const slug = s => String(s).normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^\w.-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 48).toLowerCase() || 'clip';

// Every clip gets a name that it keeps: its own, or that of its file.
export function nameClips(plan) {
  const taken = new Set(plan.clips.map(c => c.name).filter(n => n !== undefined).map(slug));
  for (const c of plan.clips) {
    if (c.name !== undefined) continue;
    const file = c.clip && path.basename(c.clip, path.extname(c.clip)), base = slug(!file ? 'card' : file === 'film' ? path.basename(path.dirname(c.clip)) : file);
    let name = base;
    for (let i = 2; taken.has(name) || /^\d+$/.test(name); i++) name = `${base}-${i}`;  // a number alone is a place in the list
    taken.add(name); c.name = name;
  }
  return plan;
}
const solid = (w, h, [r, g, b]) => {
  const chunk = (type, data) => { const o = Buffer.alloc(12 + data.length); o.writeUInt32BE(data.length); o.write(type, 4, 'latin1'); data.copy(o, 8); o.writeUInt32BE(crc32(o.subarray(4, -4)), o.length - 4); return o; };
  const head = Buffer.alloc(13), row = Buffer.alloc(1 + w * 3);
  head.writeUInt32BE(w); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  for (let x = 0; x < w; x++) row[1 + x * 3] = r, row[2 + x * 3] = g, row[3 + x * 3] = b;
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.concat(Array(h).fill(row)))), chunk('IEND', Buffer.alloc(0))]);
};
const srtTime = s => { const ms = Math.round(s * 1000), p = (v, n = 2) => String(v).padStart(n, '0'); return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`; };

// What has to be made, and the timeline that puts it together. Opens nothing.
// laid: layCut's answer; facts: what the files hold; name: of the film.
export function openPlan(plan, laid, facts, name) {
  const q = laid.request, { fpsNum: num, fpsDen: den, frames, width: W, height: H } = q, rate = num / den, sampleOf = n => Math.floor(n * RATE * den / num), handle = Math.round(HANDLE_S * rate);
  const size = { width: W, height: H, fpsNum: num, fpsDen: den };

  // ---- the shots
  const names = new Set(), shots = q.clips.map((c, i) => {
    const own = plan.clips[i], f = facts.get(own.clip), video = c.file !== undefined, step = c.speed / rate;
    const head = video ? Math.min(handle, Math.floor(c.from / step + 1e-6)) : handle, tail = video ? Math.max(0, Math.min(handle, Math.floor((f.seconds - c.from) / step - c.frames + 1e-6))) : handle, n = head + c.frames + tail;
    const file = `shots/${slug(own.name)}.mp4`;
    if (names.has(file)) throw new Error(`two clips have names that make one file: ${file}`);
    names.add(file);
    // A zoom goes on at the same pace in what lies before and after.
    const { fadeIn, fadeOut, fadeInTo, fadeOutTo, over, zoom, focus, grade, ...rest } = c, along = k => (c.frames > 1 ? k / (c.frames - 1) : 0), a = along(-head), b = along(c.frames - 1 + tail), go = (x, y, u) => x + (y - x) * u, part = v => Math.min(1, Math.max(0, v));
    const seen = { ...rest, start: 0, over: 0, frames: n, from: c.from - head * step, ...(grade !== undefined ? { grade: 0 } : {}),
      ...(zoom ? { zoom: [a, b].map(u => zoom[0] * (zoom[1] / zoom[0]) ** u) } : {}), ...(focus ? { focus: [part(go(focus[0], focus[2], a)), part(go(focus[1], focus[3], a)), part(go(focus[0], focus[2], b)), part(go(focus[1], focus[3], b))] } : {}) };
    const sound = video && f.hasAudio ? [{ name: 'clip', kind: 'clip', file: c.file, from: seen.from, speed: c.speed, at: 0, samples: sampleOf(n), volume: 1, fadeIn: 0, fadeOut: 0 }] : [];
    const request = { cmd: 'cut', ...size, frames: n, clips: [seen], sounds: sound, titles: [], ceilingDb: 0, keyEvery: Math.max(1, Math.round(rate / 2)), megabits: Math.min(120, Math.max(2, Math.round(W * H * rate * 0.4 / 1e5) / 10)), ...(grade !== undefined ? { grades: [q.grades[grade]] } : {}) };
    return { name: own.name, file, head, frames: n, request, start: c.start, end: c.start + c.frames, over, was: { ...(own.clip ? { from: path.basename(own.clip) } : {}), ...Object.fromEntries(['speed', 'crop', 'grade', 'fit', 'zoom'].filter(k => own[k] !== undefined).map(k => [k, own[k]])), fromS: Math.round(c.from * 1000) / 1000 } };
  });
  const picture = [];
  shots.forEach((s, i) => {
    const next = shots[i + 1], from = i ? s.start + (s.over >> 1) : 0, to = next ? next.start + (next.over >> 1) : s.end;
    if (s.over) picture.push(otio.dissolve(s.over >> 1, s.over - (s.over >> 1), rate));
    picture.push(otio.clip(s.name, otio.range(s.head + from - s.start, to - from, rate), otio.external(s.file, otio.range(0, s.frames, rate)), { auteur: s.was }));
  });

  // ---- what lies over them: [from, to) in frames, with the frames in which it comes and goes
  const files = new Map(), titles = [], stills = [];
  const colour = c => { const f = `titles/colour-${c.map(v => v.toString(16).padStart(2, '0')).join('')}.png`; files.set(f, c); return f; };
  const under = [], over = [], text = [], sub = [];
  q.clips.forEach((c, i) => { const p = q.clips[i - 1]; if (c.fadeIn) under.push({ from: c.start - p.fadeOut, to: c.start + c.fadeIn, in: p.fadeOut, out: c.fadeIn, file: colour(c.fadeInTo), name: 'fade' }); });
  if (q.fadeIn) over.push({ from: 0, to: q.fadeIn, in: 0, out: q.fadeIn, file: colour(q.fadeInTo), name: 'fade in' });
  if (q.fadeOut) over.push({ from: frames - q.fadeOut, to: frames, in: q.fadeOut, out: 0, file: colour(q.fadeOutTo), name: 'fade out' });
  let nSub = 0, nText = 0;
  for (const t of q.titles) {
    const base = t.subtitle ? `titles/subtitle-${String(++nSub).padStart(3, '0')}` : `titles/title-${++nText}`, file = t.roll ? `${base}/%05d.png` : `${base}.png`;
    const { subtitle, ...drawn } = t;
    titles.push({ ...drawn, file });
    (t.subtitle ? sub : text).push({ from: t.from, to: t.to, in: t.fadeIn, out: t.fadeOut, file, base, roll: t.roll, name: t.text.replace(/\s+/g, ' ').slice(0, 60), about: { text: t.text, font: t.font, size: t.size, weight: t.weight, color: t.color, align: t.align } });
  }
  // As few tracks as there are things at one time. Two that touch go on two: a dissolve needs nothing beside it.
  const lanes = (list, apart) => { const out = []; for (const x of [...list].sort((a, b) => a.from - b.from)) { const l = out.find(y => y.at(-1).to + apart <= x.from); if (l) l.push(x); else out.push([x]); } return out; };
  const laidOut = (list, label, kind, make, apart) => lanes(list, apart).map((l, k, all) => {
    const row = []; let at = 0;
    for (const x of l) { if (x.from > at) row.push(otio.gap(x.from - at, rate)); if (x.in) row.push(otio.dissolve(0, x.in, rate)); row.push(make(x)); if (x.out) row.push(otio.dissolve(x.out, 0, rate)); at = x.to; }
    if (at < frames) row.push(otio.gap(frames - at, rate));
    return otio.track(all.length > 1 ? `${label} ${k + 1}` : label, kind, row);
  });
  const still = x => {
    const n = x.to - x.from, whole = otio.range(0, n, rate);
    const ref = x.roll ? otio.pictures(`${x.base}/`, whole, { name: x.base, suffix: '.png', digits: 5, rate }) : otio.external(x.file, whole);
    return otio.clip(x.name, whole, ref, x.about ? { auteur: x.about } : {});
  };
  for (const [file, c] of files) stills.push({ file, colour: c });

  // ---- the sounds
  const heard = [], used = new Set(), frameAt = s => { let n = Math.floor(s * num / (RATE * den)); while (sampleOf(n + 1) <= s) n++; while (sampleOf(n) > s) n--; return n; };
  for (const s of q.sounds) {
    const base = slug(s.kind === 'clip' ? shots[Number(s.name.split(' ')[1])].name : s.name); let id = base;
    for (let i = 2; used.has(id); i++) id = `${base}-${i}`;
    used.add(id);
    const from = frameAt(s.at), end = s.at + s.samples, last = frameAt(end), to = sampleOf(last) < end ? last + 1 : last;
    heard.push({ from, to, in: 0, out: 0, kind: s.kind, name: id, file: `sound/${id}.wav`, sound: { ...s, lead: s.at - sampleOf(from), tail: sampleOf(to) - end }, samples: sampleOf(to) - sampleOf(from) });
  }
  const audio = [['clip', 'Clips'], ['voice', 'Voice'], ['sound', 'Sounds'], ['music', 'Music']].flatMap(([kind, label]) =>
    laidOut(heard.filter(x => x.kind === kind), label, 'Audio', x => otio.clip(x.name, otio.range(0, x.to - x.from, rate), otio.external(x.file, otio.range(0, x.to - x.from, rate))), 0));
  const doc = otio.timeline(name, [otio.track('Shots', 'Video', picture), ...laidOut(under, 'Fades', 'Video', still, 1), ...laidOut(text, 'Titles', 'Video', still, 1), ...laidOut(sub, 'Subtitles', 'Video', still, 1), ...laidOut(over, 'Beginning and end', 'Video', still, 1), ...audio], { rate, metadata: { auteur: { format: FORMAT, width: W, height: H, fps: [num, den], frames } } });
  const srt = sub.map((x, i) => `${i + 1}\n${srtTime(x.from / rate)} --> ${srtTime(x.to / rate)}\n${x.about.text}\n`).join('\n');
  return { doc, size, frames, shots, titles, stills, heard, srt, mix: { ...size, frames, sounds: heard.map(x => ({ ...x.sound, out: x.file })), ducks: q.ducks, ...(q.loudness ? { loudness: q.loudness } : {}), ...(q.gainDb !== undefined ? { gainDb: q.gainDb } : {}), ...(q.ceilingDb !== undefined ? { ceilingDb: q.ceilingDb } : {}) } };
}

// Makes what is new in the folder. run: starts the cutting table; ready(request): the request with what it needs from files.
// jobs: those that run, so whoever stops the script can stop them. -> { state, file, folder, made, kept, problems, notes }
export async function writeOpen(o, folder, name, { run, ready = r => r, jobs = new Set() }) {
  const full = f => path.join(folder, ...f.split('/')), own = path.join(folder, 'auteur.json');
  let had = null;
  try { had = JSON.parse(fs.readFileSync(own, 'utf8')); } catch { /* there is none yet */ }
  if (had?.format !== FORMAT) { if (fs.existsSync(folder) && fs.readdirSync(folder).length) throw new Error(`${folder} is there already and holds other files: give timeline another folder`); had = { files: {} }; }
  for (const d of ['shots', 'sound', 'titles']) fs.mkdirSync(path.join(folder, d), { recursive: true });
  const stamp = f => { const s = fs.statSync(f); return [f, s.size, s.mtimeMs]; };
  const files = { ...had.files }, made = [], kept = [], problems = [], notes = [];
  const save = extra => fs.writeFileSync(own, JSON.stringify({ format: FORMAT, files, timeline: had.timeline, ...extra }, null, 1));
  const table = async request => { const j = run(ready(request)); jobs.add(j); try { return await j.done; } finally { jobs.delete(j); } };
  const put = (from, to) => { try { fs.renameSync(from, to); } catch (e) { fs.rmSync(from, { force: true }); throw new Error(`${to} cannot be written${/EPERM|EBUSY|EACCES/.test(e.code) ? ': it is open in another program' : `: ${e.message}`}`); } };
  const fresh = (list, key) => list.every(f => files[f] === key && fs.existsSync(full(f)));

  const todo = [];
  for (const s of o.shots) {
    const from = s.request.clips[0].file ?? s.request.clips[0].still, key = sha([s.request, from ? stamp(from) : null]);
    if (fresh([s.file], key)) { kept.push(s.file); continue; }
    todo.push(async () => {
      const part = full(s.file).replace(/\.mp4$/, `.part-${process.pid}.mp4`);
      const r = await table({ ...s.request, out: part }).catch(e => { fs.rmSync(part, { force: true }); throw e; });
      if (r.file.videoFrames !== s.frames) problems.push(`${s.file} has ${r.file.videoFrames} pictures and not ${s.frames}`);
      put(part, full(s.file)); files[s.file] = key; made.push(s.file);
    });
  }
  const mixKey = sha([o.mix, o.mix.sounds.map(s => stamp(s.file))]), waves = o.heard.map(x => x.file);
  if (waves.length) {
    if (fresh(waves, mixKey)) kept.push(...waves);
    else todo.push(async () => {
      await table({ ...o.mix, cmd: 'sounds', sounds: o.mix.sounds.map(s => ({ ...s, out: `${full(s.out)}.part` })) }).catch(e => { for (const w of waves) fs.rmSync(`${full(w)}.part`, { force: true }); throw e; });
      for (const w of waves) { put(`${full(w)}.part`, full(w)); files[w] = mixKey; made.push(w); }
    });
  }
  const letters = o.titles.filter(t => { const key = sha([o.size, { ...t, from: 0, to: t.roll ? t.to - t.from : 1 }]); if (fresh([t.file], key) || t.roll && files[t.file] === key && fs.existsSync(full(t.file.replace('%05d', '00000')))) { kept.push(t.file); return false; } t.key = key; return true; });
  if (letters.length) todo.push(async () => {
    for (const t of letters) fs.mkdirSync(path.dirname(full(t.file)), { recursive: true });
    await table({ cmd: 'titles', ...o.size, titles: letters.map(({ key, file, ...t }) => ({ ...t, out: full(file) })) });
    for (const t of letters) files[t.file] = t.key, made.push(t.file);
  });
  for (const s of o.stills) { const key = sha([o.size, s.colour]); if (fresh([s.file], key)) { kept.push(s.file); continue; } fs.writeFileSync(full(s.file), solid(o.size.width, o.size.height, s.colour)); files[s.file] = key; made.push(s.file); }
  try {
    // Two at a time: each of them uses half of the processors.
    const work = async () => { for (let f; (f = todo.shift());) await f(); };
    await Promise.all([work(), work()]);
  } catch (e) { todo.length = 0; await Promise.all([...jobs].map(j => j.stop())); throw e; } finally { save(); }
  if (o.srt) fs.writeFileSync(path.join(folder, 'subtitles.srt'), o.srt);

  // Somebody may have gone on in the timeline itself and saved it there: theirs stays.
  const text = JSON.stringify(o.doc, null, 1) + '\n';
  let file = path.join(folder, `${slug(name)}.otio`);
  if (fs.existsSync(file) && had.timeline !== sha(fs.readFileSync(file, 'utf8'))) {
    let i = 2; const base = file.slice(0, -5); while (fs.existsSync(`${base}-${i}.otio`)) i++;
    notes.push(`${path.basename(file)} was changed by somebody else and stays; the shots in it are the new ones, and the timeline of this film is ${path.basename(base)}-${i}.otio`);
    file = `${base}-${i}.otio`;
    fs.writeFileSync(file, text);
  } else { fs.writeFileSync(file, text); had.timeline = sha(text); }
  save();

  // Every file the timeline names is there and long enough.
  for (const x of o.heard) { const bytes = fs.statSync(full(x.file), { throwIfNoEntry: false })?.size; if (bytes !== 44 + x.samples * 6) problems.push(`${x.file} is ${bytes === undefined ? 'not there' : `${bytes} bytes and not ${44 + x.samples * 6}`}`); }
  for (const f of [...o.shots, ...o.stills].map(x => x.file).concat(o.titles.map(t => t.file.replace('%05d', '00000')))) if (!fs.statSync(full(f), { throwIfNoEntry: false })?.size) problems.push(`${f} is not there`);
  return { state: problems.length ? 'partial' : 'verified', file, folder, tracks: o.doc.tracks.children.map(t => t.name), made: made.sort(), kept: kept.sort(), problems, notes };
}
