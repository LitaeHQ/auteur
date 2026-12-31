// film.cut: several clips, music, spoken lines, titles and subtitles become one film. What the description means is worked
// out in ../cut_plan.mjs, the film is made by the cutting table (../cut_run.mjs, capture/cut.cpp); here lies what is between:
// the files, the spoken lines, the plan beside the film, and what was read back from the finished file.
import fs from 'node:fs';
import path from 'node:path';
import * as captureHelper from '../../capture.mjs';
import { closest } from '../options.mjs';
import { absolute, changeCut, CutError, filesOf, FORMAT, layCut, nextName, OPTIONS, planBeside, readCut, readSubtitles, spoken } from '../cut_plan.mjs';
import { judgePictures, judgeSound, midWord, readWatched } from '../cut_check.mjs';
import { lattice, readCube } from '../cut_grade.mjs';
import { nameClips, openPlan, writeOpen } from '../cut_open.mjs';
import { ask, table } from '../cut_run.mjs';
import { gameSound, isFile } from '../game-sound.mjs';
import { sentence } from './voice.mjs';

const LATE_MS = 25;
export const api = [
  { name: 'film.cut', sig: 'film.cut([clip | { clip, from, to, seconds, frames, speed, volume, join, title, subtitle, fit, crop: [left, top, width, height], zoom, focus, grade: object, speech: true | list, intended: list, name } | { color, seconds, title }], { music: file | object | list, titles: text | object | list, subtitles: text | object | list, voice: text | object | list, sounds: file | object | list, join: name | object, size: name | [w, h] | object, fps, fit = "bars", bars: any, fadeIn: seconds | object | false, fadeOut: seconds | object | false, grade: object, megabits, name, attach, loudness: number | false = -16, intended: list, timeline: folder | true | false, out, sheet = true, dryRun })  |  film.cut(film or plan, { clips: object, titles: object | text | list, ... })',
    returns: '{ state, path, seconds, width, height, fps, cuts: [{ at, into, how, pictureRight, soundLateMs }], sound: { present, lufs, peakDb, clipsLufs, parts }, file: { decodes, frames, seconds, hasAudio }, problems: [text], notes: [text], plan, timeline: { state, file, folder, tracks, made, kept }, sheet, clips, tookS, memoryMB, encoder, next }',
    changes: 'files', required: ['state', 'path', 'seconds', 'cuts'],
    tags: ['one video of these clips', 'join clips', 'join videos', 'edit a video', 'video editor', 'montage', 'trailer', 'cut together', 'merge clips', 'combine videos', 'put music under a video', 'add music', 'title on a video', 'subtitles', 'voice over', 'narration', 'crossfade', 'fade to black', 'slideshow', 'trim', 'end credits', 'slow motion', 'compilation', 'highlight reel', 'mp4', 'crop a video', 'color grade', 'LUT', 'black and white film', 'timeline for another editor', 'open the edit in another editor', 'OpenTimelineIO', 'refilm one shot'],
    summary: 'Make one film (MP4 with sound) of several clips, with music, spoken lines, titles and subtitles; it works with the game closed and needs no other program. film.cut([a, b, c]) is enough. A clip is a path, or what capture.clip, film.take, film.shoot, film.cut answered, or a picture (shown 4 s with a slow zoom), or { color: "black", seconds: 3, title: "The end" }. '
      + 'from and to are seconds of the clip, frames: [first, last] its pictures, both shown. speed 0.5 is half as fast (its sound goes lower too), volume 0 or sound: false is silent. join says how a clip begins after the one before: "cut", "crossfade", "black", "white" or { crossfade: 0.8 }; given beside music it holds for all. '
      + 'music: "song.mp3" or { file, from, at, to, volume, fadeIn, fadeOut, duck, loop }: it lies under the clips, goes on to the end, begins again when it is too short, fades out, and goes down by 9 dB while somebody speaks (voice lines, what people say in a film.take, a clip with speech: true or [[from, to]]). '
      + 'titles: "Night run" or [{ text, at, seconds, place: "center" | "lower" | "bottom" | "top" | "top left" | "top right" | "bottom right" | [x, y], size (part of the height), font (any that is installed), color, weight, italic, fade, back, roll: true for credits }]; title on a clip goes with that clip. '
      + 'subtitles: a .srt or .vtt file, or [{ at, to, text }]. voice: "A sentence" or [{ say | file, at, voice, volume, subtitle: true }] is a narrator. sounds: [{ file, at, volume }]. With clip: 2 or a clip\'s name beside it, at counts from the beginning of that clip. '
      + 'Size and frame rate are those of most of the clips; size: "1080p", "4k", "vertical" or [w, h] and fps set them, fit: "fill" cuts the edges off instead of bars. The whole is brought to -16 LUFS (loudness: false leaves it). '
      + 'crop: [left, top, width, height] keeps that part of a clip, in parts of the picture. grade: { exposure (stops), contrast, saturation, warmth, tint, lut: "look.cube" } on a clip or for all; saturation 0 is black and white. '
      + 'timeline: true also puts the film in a folder as clean files and a timeline (.otio) that other editors open: each shot longer at both ends, titles as see-through pictures, every sound as its own file. film.cut("film.mp4", { timeline: true }) does it for a film that is there. A shot filmed again, { clips: { arrival: take } }, takes its old place in the new film and in that folder. '
      + 'state is verified when the written file was opened again and has every picture, the right clip on both sides of every cut and its sound within 25 ms, and nothing in it is frozen, dark, flickering or repeated, no sound breaks off and no words are cut short; else it is partial and problems names clip and second. What is meant to be so: intended: ["dark"]. speech: true on a clip in which somebody talks lets its words be checked. The plan is saved beside the film: film.cut("film.mp4", { clips: { 2: { to: 3 } }, titles: { 0: "Other" }, music: { volume: 0.5 } }) makes a new film with that changed; null takes a clip out, the number after the last adds one.',
    example: 'const { outDir } = await capture.status(); const f = await film.cut([{ color: "#204060", seconds: 1, title: "One evening" }, { color: "#602040", seconds: 1, title: "The end", join: "crossfade" }], { out: outDir + "/example-cut.mp4", size: [640, 360] }); return [f.path, f.seconds, f.cuts]' },
  { name: 'film.fonts', sig: 'film.fonts(words?)', returns: '[name]', tags: ['fonts', 'typeface', 'which fonts', 'letters'],
    summary: 'The fonts installed on this computer that a title of film.cut can have, all or those with a word in their name.', example: 'return await film.fonts("Segoe")' },
];

export function install(ctx, { cap = captureHelper, run = table, look = ask } = {}) {
  const { s, E, GtaError, log } = ctx;
  const fail = why => { throw new GtaError(`film.cut: ${why}`); };
  const told = f => { try { return f(); } catch (e) { if (e instanceof CutError) fail(e.message); throw e; } };
  const json = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
  const isFile = f => !!fs.statSync(f, { throwIfNoEntry: false })?.isFile();
  const r2 = v => Math.round(v * 100) / 100;

  // The file behind a name: a folder of a take is its film.
  const find = (name, what) => {
    const full = path.resolve(String(name)), stat = fs.statSync(full, { throwIfNoEntry: false });
    if (stat?.isDirectory()) {
      const f = [json(path.join(full, 'report.json'))?.video, path.join(full, 'film.mp4')].find(x => x && isFile(x));
      return f ?? fail(`${full} is a folder without a film in it: film.video(folder) makes one of numbered pictures`);
    }
    return stat ? full : fail(`${what === 'clip' ? 'a clip' : what} is not there: ${full}`);
  };
  // A film or a plan that was made before: its plan, else null for a list of clips.
  const planOf = (v, change) => {
    if (Array.isArray(v) || v === undefined || v === null) return null;
    if (v.format === FORMAT) return { plan: v };
    if (typeof v === 'object') return typeof v.plan === 'string' ? planOf(v.plan, true) : null;
    const full = path.resolve(String(v)), f = /\.json$/i.test(full) ? full : change && isFile(planBeside(full)) ? planBeside(full) : null, plan = f && json(f);
    if (f && plan?.format !== FORMAT) fail(`${f} is ${isFile(f) ? 'no plan of a film' : 'not there'}`);
    return f ? { plan, from: plan.film?.path ?? f.replace(/\.cut\.json$/i, '.mp4') } : null;
  };

  async function cut(clips, options = {}) {
    const t0 = Date.now();
    if (!options || typeof options !== 'object' || Array.isArray(options)) fail(`its second argument is options: { ${OPTIONS.join(', ')} }`);
    const had = planOf(clips, Object.keys(options).length > 0);
    if (!had && (typeof clips === 'string' || (clips && !Array.isArray(clips) && !clips.chapters))) clips = [clips];
    if (!cap.built()) fail('the capture helper is not built (capture\\build.bat)');
    let plan = told(() => (had ? changeCut(had.plan, options) : readCut(clips, options)));
    const { out: asked, sheet = true, attach, dryRun = false } = options, only = !!had?.from && isFile(had.from) && Object.keys(options).every(k => ['timeline', 'attach', 'sheet'].includes(k)) && plan.timeline;
    for (const c of plan.clips) if (/\.tar$/i.test(c.clip ?? '')) fail(`${c.clip} is an archive and no clip a player opens. The order and lengths of the plan stand; give each chapter its film: film.cut(plan, { clips: { ${plan.clips.map(x => `${x.name}: "${x.name}.mp4"`).join(', ')} } })`);
    // Words are a sound of the game's own (sound.find).
    for (const k of ['sounds', 'music']) if (plan[k]) plan[k] = await Promise.all(plan[k].map(async v => (isFile(v.file) ? v : { ...v, file: (await gameSound(v.file, fail)).file })));
    plan = absolute(plan, find);
    // A take says when somebody speaks in it, also when only its path was given.
    for (const c of plan.clips) if (c.clip && c.speech === undefined) { const r = json(path.join(path.dirname(c.clip), 'report.json')); if (r?.video && path.resolve(r.video).toLowerCase() === c.clip.toLowerCase()) { const said = spoken(r); if (said.length) c.speech = said; } }

    // ---- what the files hold, the subtitles, the spoken lines
    const files = {};
    if (typeof plan.subtitles === 'string') {
      plan.subtitles = find(plan.subtitles, 'subtitles');
      files.subtitles = readSubtitles(fs.readFileSync(plan.subtitles, 'utf8'));
      if (!files.subtitles.length) fail(`${plan.subtitles} has no subtitles in it: .srt and .vtt are read`);
    }
    if (plan.timeline) nameClips(plan);
    if (plan.voice) files.voice = await Promise.all(plan.voice.map(async v => (v.file ? { file: v.file } : { file: (await sentence(v.say, { voice: v.voice, fallback: 'female', rate: v.rate, GtaError })).file, said: true })));
    const names = [...new Set([...filesOf(plan), ...(files.voice ?? []).map(v => v.file)])];
    const seen = names.length ? (await look({ cmd: 'look', files: names })).files : [], bad = seen.filter(f => !f.ok);
    if (bad.length) fail(bad.map(f => f.why).join('; '));
    const facts = new Map(seen.map(f => [f.file, f])), laid = told(() => layCut(plan, facts, files));
    const fonts = [...new Set(laid.request.titles.map(t => t.font))].filter(f => f !== 'Segoe UI');
    if (fonts.length) { const all = await fontNames(); for (const f of fonts) if (!all.some(x => x.toLowerCase() === f.toLowerCase())) { const near = closest(f, all) ?? all.find(x => x.toLowerCase().includes(f.toLowerCase().split(' ')[0])); fail(`the font ${JSON.stringify(f)} is not installed${near ? `. Did you mean ${JSON.stringify(near)}?` : ''} film.fonts() lists them.`); } }
    if (laid.request.grades) laid.request.grades = laid.request.grades.map(g => lattice(g, g.lut && told(() => readCube(fs.readFileSync(g.lut, 'utf8'), g.lut, why => { throw new CutError(why); }))));
    const cuts = laid.cuts.map(({ frame, ...c }) => c), about = { seconds: laid.seconds, frames: laid.frames, width: laid.width, height: laid.height, fps: laid.fps };
    if (dryRun) return { state: 'valid', path: null, ...about, cuts, clips: laid.clips, notes: laid.notes, ...(laid.speech.length ? { speech: laid.speech } : {}) };

    if (only) return { state: 'verified', path: had.from, ...about, cuts, ...(await open(plan, laid, facts, had.from, jobs => (s.onFail ??= []).push(() => Promise.all([...jobs].map(j => j.stop()))))) };

    // ---- where it goes: never over a clip it is made of, nor over a file that is not a film of this call
    let out;
    if (asked !== undefined) { if (typeof asked !== 'string' || !asked.trim()) fail('out is the .mp4 file to write'); out = path.resolve(/\.mp4$/i.test(asked) ? asked : `${asked}.mp4`); }
    else out = had?.from ? nextName(had.from, fs.existsSync) : cap.outPath(`cut-${cap.stamp()}.mp4`);
    if (asked === undefined && !had) while (fs.existsSync(out)) out = nextName(out, fs.existsSync);
    if (names.some(f => f.toLowerCase() === out.toLowerCase())) fail(`${out} is one of the clips: the film needs another name`);
    if (fs.existsSync(out) && json(planBeside(out))?.format !== FORMAT) fail(`${out} is there already and was not made by film.cut: give another name`);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    const making = out.replace(/\.mp4$/i, `.making-${process.pid}-${Date.now() % 100000}.mp4`);

    const left = (s.deadline - E.bridge.clock()) / 1000, needs = laid.seconds * laid.width * laid.height / (1920 * 1080) * Math.max(1, laid.fps / 30) / 3 + 3;
    if (left > 0 && needs > left) log(`film.cut: ${laid.seconds} s of film may take ${Math.ceil(needs)} s, and this script has ${Math.round(left)} s left: background: true gives it more.`);
    let toldAt = Date.now(), atWork = true;
    const job = run({ ...laid.request, watch: true, out: making }, { onFrame: (n, of) => { if (Date.now() - toldAt > 20000) { toldAt = Date.now(); log(`film.cut: ${n} of ${of} frames.`); } } });
    const drop = () => { try { fs.rmSync(making, { force: true }); } catch { /* it is let go in a moment */ } };
    (s.onFail ??= []).push(async () => { if (atWork) { await job.stop(); drop(); } });
    let r;
    try { r = await job.done; } catch (e) { atWork = false; drop(); fail(e.message); }
    atWork = false;
    try { fs.renameSync(making, out); } catch (e) { drop(); fail(`${out} cannot be written${/EPERM|EBUSY|EACCES/.test(e.code) ? ': is it open in a player?' : `: ${e.message}`}`); }

    // ---- what the file itself shows
    const at = new Map(r.looked.map(x => [x.frame, x])), problems = [], tick = 1000 / laid.fps, wants = laid.request.sounds.length > 0;
    if (r.file.videoFrames !== laid.frames) problems.push(`the file has ${r.file.videoFrames} pictures and not ${laid.frames}`);
    if (Math.abs(r.file.videoMs - laid.seconds * 1000) > tick * 0.75) problems.push(`the file lasts ${r2(r.file.videoMs / 1000)} s and not ${laid.seconds}`);
    if (wants !== r.file.hasAudio) problems.push(wants ? 'the file has no sound track' : 'the file has a sound track nobody asked for');
    for (const f of [0, laid.frames - 1]) if (!at.get(f)?.right) problems.push(`the ${f ? 'last' : 'first'} picture does not look as it should`);
    const checked = laid.cuts.map(({ frame, ...c }, i) => {
      const start = laid.request.clips[i + 1].start, sides = [start - 1, frame].map(f => at.get(f)), late = r.listened[i + 1]?.lateMs, right = sides.every(x => x?.right);
      if (!right) problems.push(`the picture at the cut at ${c.at} s is not the one that belongs there`);
      if (late !== undefined && Math.abs(late) > LATE_MS) problems.push(`the sound at the cut at ${c.at} s is ${late} ms ${late > 0 ? 'after' : 'before'} its picture`);
      return { ...c, pictureRight: right, soundLateMs: late ?? null };
    });
    const said = new Set();
    for (const f of [...laid.faults, ...(await looksWrong(plan, laid, facts, files, r))]) if (!plan.intended?.includes(f.kind) && !plan.clips[f.clip]?.intended?.includes(f.kind) && !said.has(f.text)) said.add(f.text), problems.push(f.text);
    const heard = wants && r.lufs > -70;
    if (wants && !heard) laid.notes.push('the film has a sound track in which nothing is heard: its clips are silent');
    const res = {
      state: problems.length ? 'partial' : 'verified', ...(problems.length ? { reason: problems[0] } : {}), path: out, ...about, cuts: checked,
      sound: wants ? { present: heard, lufs: r.lufs, peakDb: r.peakDb, clipsLufs: r.clipsLufs > -100 ? r.clipsLufs : null, ...(r.limitedDb < -6 ? { limitedDb: r.limitedDb } : {}), parts: laid.request.sounds.length } : 'none',
      file: { decodes: r.file.ok, frames: r.file.videoFrames, seconds: r2(r.file.videoMs / 1000), hasAudio: r.file.hasAudio, bytes: fs.statSync(out).size }, problems, notes: laid.notes, clips: laid.clips, ...(laid.speech.length ? { speech: laid.speech } : {}),
      plan: planBeside(out), tookS: r2((Date.now() - t0) / 1000), memoryMB: r.peakMB, encoder: r.encoder,
    };
    if (plan.timeline) {
      const jobs = keep => (s.onFail ??= []).push(() => Promise.all([...keep].map(j => j.stop())));
      try { Object.assign(res, await open(plan, laid, facts, out, jobs)); } catch (e) { res.timeline = { state: 'failed', reason: e.message }; problems.push(`the film is made, its timeline is not: ${e.message}`); }
      if (problems.length) Object.assign(res, { state: 'partial', reason: problems[0] });
    }
    fs.writeFileSync(res.plan, JSON.stringify({ ...plan, film: { path: out, ...about, cuts: checked, state: res.state, made: new Date().toISOString() } }, null, 1));
    // A film nobody looked at is not checked.
    if (sheet) {
      try {
        const sh = await cap.call('clipSheet', { path: out, out: out.replace(/\.mp4$/i, '') + '-sheet.jpg', sheetFrames: Math.min(16, Math.max(6, laid.clips.length * 2)), sheetWidth: 1280 }, { timeoutMs: 60000 });
        res.sheet = sh.path;
        if (attach !== false && s.images.length < 12) s.images.push({ data: fs.readFileSync(sh.path).toString('base64'), mimeType: 'image/jpeg', note: `The film ${out}, ${sh.decodedFrames} pictures decoded from the file.` });
      } catch (e) { res.sheet = { error: e.message }; }
    }
    res.next = `film.cut(${JSON.stringify(out)}, { clips: { 1: { to: 3 } } }) changes one clip and makes the film again; titles, music, voice and sounds the same way`;
    return res;
  }

  // The film as files and a timeline for other editors, in a folder that stays the same when the film is changed.
  async function open(plan, laid, facts, film, stoppable) {
    const folder = plan.timeline = path.resolve(typeof plan.timeline === 'string' ? plan.timeline : `${film.replace(/\.mp4$/i, '')}-edit`), name = plan.name ?? path.basename(folder).replace(/-edit$/, ''), jobs = new Set();
    stoppable(jobs);
    const r = await writeOpen(openPlan(plan, laid, facts, name), folder, name, { run, jobs });
    const at = planBeside(film), had = json(at);
    if (had?.format === FORMAT) fs.writeFileSync(at, JSON.stringify({ ...plan, film: had.film }, null, 1));
    return { timeline: r };
  }
  // What is wrong with what the clips brought along.
  async function looksWrong(plan, laid, facts, files, r) {
    const out = [], fps = laid.request.fpsNum / laid.request.fpsDen, name = i => `clip ${plan.clips[i].name !== undefined ? `${i} (${plan.clips[i].name})` : i}`;
    laid.request.clips.forEach((c, i) => out.push(...judgePictures(readWatched(r.watched?.[i]), { fps, at: c.start / fps, what: name(i) }).map(f => ({ ...f, clip: i }))));
    // Their sound, with a little of what was cut off on both sides where somebody speaks.
    const parts = [], edge = 0.2;
    for (const x of laid.request.sounds) {
      const i = x.kind === 'clip' ? Number(x.name.split(' ')[1]) : null, long = x.samples / 48000 * x.speed, before = plan.clips[i]?.speech === true || x.kind === 'voice' && !files.voice?.[Number(x.name.split(' ')[1])]?.said ? Math.min(edge, x.from) : 0;
      if (i !== null || x.kind === 'voice') parts.push({ file: x.file, from: x.from - before, seconds: before + long + edge, before, long, i, x, speaks: i === null || plan.clips[i].speech === true });
    }
    if (!parts.length) return out;
    const heard = (await look({ cmd: 'levels', parts: parts.map(({ file, from, seconds }) => ({ file, from, seconds })) })).parts;
    parts.forEach((p, k) => {
      const db = Buffer.from(heard[k].db, 'base64'), a = Math.round(p.before * 100), z = a + Math.round(p.long * 100), what = p.i === null ? p.x.name : name(p.i);
      if (p.i !== null) out.push(...judgeSound(db.subarray(a, z), { full: heard[k].full, at: p.x.at / 48000, speed: p.x.speed, what }).map(f => ({ ...f, clip: p.i })));
      if (!p.speaks) return;
      if (p.before && midWord(db, p.before)) out.push({ kind: 'words', clip: p.i, text: `${what} begins in the middle of a word` });
      if (midWord(db, p.before + p.long)) out.push({ kind: 'words', clip: p.i, text: `${what} ends in the middle of a word` });
    });
    return out;
  }

  async function fontNames() { return (await look({ cmd: 'fonts' })).fonts; }
  return { into: { film: {
    cut,
    async fonts(words) { if (words !== undefined && typeof words !== 'string') throw new GtaError('film.fonts(words): part of a name, or nothing for all'); const all = await fontNames(); return words ? all.filter(f => f.toLowerCase().includes(words.trim().toLowerCase())) : all; },
  } } };
}

export const checks = [
  { name: 'film.cut: a card, a crossfade, a title and a spoken line become one film that is read back, and a change makes another, also as a timeline', changes: true, timeoutS: 90, code: `
      const { outDir, built } = await capture.status(); if (!built) return "skip: the capture helper is not built";
      const one = outDir + "/check-cut.mp4";
      const a = await film.cut([{ color: "#204060", seconds: 2, title: "One" }, { color: "white", seconds: 2, join: "crossfade", name: "end" }], { size: [320, 180], fps: 10, voice: "Good evening.", out: one, sheet: false });
      const b = await film.cut(a, { clips: { end: { seconds: 1 } }, titles: "Two", out: outDir + "/check-cut-2.mp4", timeline: true, sheet: false });
      let wrong = ""; try { await film.cut([{ clip: one, from: 60 }]); } catch (e) { wrong = e.message; }
      log(a, b, wrong);
      return a.state === "verified" && a.seconds === 3.5 && a.file.frames === 35 && a.cuts[0].pictureRight && a.sound.present && b.state === "verified" && b.seconds === 2.5 && b.timeline.state === "verified" && b.timeline.file.endsWith(".otio") && /lasts 3.5 s/.test(wrong);` },
];
