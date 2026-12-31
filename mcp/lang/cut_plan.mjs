// What a film is made of, read and laid out: from what a script gives film.cut to the plan the cutting table takes
// (capture/cut.cpp), every length in whole frames of the film and whole samples of its sound. No file is opened here:
// what the files hold comes in as `facts`, so the same description always gives the same plan.
import path from 'node:path';
import { KINDS } from './cut_check.mjs';
import { readGrade } from './cut_grade.mjs';

export class CutError extends Error {}
const no = why => { throw new CutError(why); };
export const FORMAT = 'auteur.film-cut/1', RATE = 48000;
const isNum = v => typeof v === 'number' && Number.isFinite(v), plain = v => !!v && typeof v === 'object' && !Array.isArray(v);
const r3 = v => Math.round(v * 1000) / 1000;
const show = v => (JSON.stringify(v) ?? String(v)).slice(0, 90);

// ---- What may be given ------------------------------------------------------------------------------------------
export const OPTIONS = ['out', 'music', 'titles', 'subtitles', 'voice', 'sounds', 'join', 'size', 'fps', 'fit', 'bars', 'fadeIn', 'fadeOut', 'loudness', 'megabits', 'name', 'grade', 'intended', 'timeline', 'sheet', 'attach', 'dryRun'];
const CLIP = ['clip', 'file', 'name', 'from', 'to', 'seconds', 'frames', 'speed', 'volume', 'sound', 'soundIn', 'soundOut', 'join', 'fit', 'bars', 'zoom', 'focus', 'title', 'subtitle', 'speech', 'color', 'crop', 'grade', 'intended'];
const TITLE = ['text', 'at', 'clip', 'seconds', 'to', 'place', 'size', 'font', 'color', 'weight', 'italic', 'align', 'spacing', 'fade', 'back', 'shadow', 'roll', 'width'];
const SOUND = ['file', 'at', 'clip', 'from', 'seconds', 'to', 'volume', 'speed', 'fadeIn', 'fadeOut', 'name'];
const MUSIC = [...SOUND, 'duck', 'loop'], VOICE = ['say', 'file', 'at', 'clip', 'voice', 'rate', 'volume', 'subtitle', 'name'];
const SUBTITLE = ['text', 'at', 'to', 'seconds', 'clip'];
const known = (o, list, what) => { const other = Object.keys(o).filter(k => !list.includes(k) && o[k] !== undefined); if (other.length) no(`${what} has no ${other.join(', ')}: it takes ${list.join(', ')}`); return o; };
const number = (v, what, least = -Infinity, most = Infinity) => { if (v === undefined) return undefined; if (!isNum(v) || v < least || v > most) no(`${what} is a number${least > -Infinity ? ` from ${least}` : ''}${most < Infinity ? ` to ${most}` : ''}, not ${show(v)}`); return v; };

const PICTURES = /\.(?:png|jpe?g|bmp|tiff?|webp)$/i;
const NAMED = { black: [0, 0, 0], white: [255, 255, 255], red: [220, 40, 40], blue: [50, 90, 220], green: [50, 170, 80], yellow: [255, 224, 48], orange: [255, 144, 32], pink: [255, 96, 176], purple: [150, 70, 230], gold: [255, 200, 40], grey: [128, 128, 128], gray: [128, 128, 128] };
export function colour(v, what) {
  if (Array.isArray(v) && v.length >= 3 && v.every(isNum)) return v.map(x => Math.max(0, Math.min(255, Math.round(x))));
  const s = String(v).trim().toLowerCase(), m = /^#?([0-9a-f]{6})$/.exec(s) ?? /^#?([0-9a-f]{3})$/.exec(s);
  if (NAMED[s]) return NAMED[s];
  if (!m) no(`${what} is a colour: ${Object.keys(NAMED).slice(0, 10).join(', ')}, "#ff8020" or [r, g, b], not ${show(v)}`);
  const h = m[1].length === 3 ? [...m[1]].map(c => c + c).join('') : m[1];
  return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));
}
// How a clip begins after the one before it: "cut", "crossfade", "black", "white", or one of them with its seconds.
const JOINS = { cut: 0, crossfade: 0.5, black: 0.8, white: 0.6 };
const JOIN_WORDS = { dissolve: 'crossfade', fade: 'crossfade', mix: 'crossfade', straight: 'cut', none: 'cut', 'fade to black': 'black', dip: 'black', flash: 'white' };
function joinOf(v, what) {
  if (v === undefined) return null;
  if (typeof v === 'string') { const k = JOIN_WORDS[v.toLowerCase()] ?? v.toLowerCase(); if (k in JOINS) return { how: k, seconds: JOINS[k] }; }
  if (plain(v)) { const [k, s, ...more] = Object.entries(v).flat(), how = JOIN_WORDS[k] ?? k; if (!more.length && how in JOINS) return { how, seconds: number(s, `${what}: ${k}`, 0, 10) }; }
  no(`${what} is "cut", "crossfade", "black" or "white", or with its seconds { crossfade: 0.8 }, not ${show(v)}`);
}
function fadeOf(v, what) {
  if (v === undefined || v === false || v === 0) return null;
  if (isNum(v) && v > 0) return { seconds: v, to: [0, 0, 0] };
  if (plain(v) && Object.keys(v).length === 1 && isNum(Object.values(v)[0])) return { seconds: Object.values(v)[0], to: colour(Object.keys(v)[0], what) };
  no(`${what} is seconds, or a colour with its seconds: { white: 1 }, not ${show(v)}`);
}

// ---- Subtitles and other people's plans -------------------------------------------------------------------------
const clock = t => { const p = t.trim().replace(',', '.').split(':').map(Number); return p.reduce((a, v) => a * 60 + v, 0); };
// SRT and WebVTT differ in the comma, the hours and the head: one reader for both.
export function readSubtitles(text) {
  const out = [];
  for (const block of String(text).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split(/\n{2,}/)) {
    const lines = block.split('\n'), i = lines.findIndex(l => l.includes('-->'));
    if (i < 0) continue;
    const [a, b] = lines[i].split('-->'), at = clock(a), to = clock(b.trim().split(/\s/)[0]);
    const words = lines.slice(i + 1).join('\n').replace(/<[^>]*>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').trim();
    if (isNum(at) && isNum(to) && to > at && words) out.push({ at: r3(at), to: r3(to), text: words });
  }
  return out;
}
// Plans of the offline planners that say something a film needs: captionDesk.handoff (timing and text of the subtitles),
// programMaster.gain (how loud), reelStitch.plan (which chapters in which order, and how long each is).
const vttOf = v => v?.artifact?.webVtt?.text ?? v?.webVtt?.text;
const isMaster = v => plain(v) && v.format === 'auteur.program-master/1' && isNum(v.gainDb);
const isReel = v => plain(v) && Array.isArray(v.chapters) && plain(v.clock) && isNum(v.clock.fps);
const fromReel = v => ({ fps: v.clock.fps, name: v.title, clips: v.chapters.map(c => ({ clip: c.file, name: c.id, frames: [0, c.frames - 1] })) });

// ---- Reading what was given -------------------------------------------------------------------------------------
// A clip in any of the forms a script has it: a path, or what capture.clip, film.take, film.shoot, film.video or film.cut answered.
export function clipFile(v, what) {
  if (typeof v === 'string' && v.trim()) return v;
  if (plain(v)) {
    const f = [v.video, v.path, v.file, v.saved, v.dir].find(x => typeof x === 'string' && x);
    if (f) return f;
    if (v.video === null || ('video' in v && !v.video)) no(`${what} is a take without a video${v.reason ? ` (${v.reason})` : ''}`);
  }
  no(`${what} is no clip: give the path of a file, or what capture.clip, film.take or film.shoot answered, not ${show(v)}`);
}
// When somebody speaks in a take: film.take says it.
export const spoken = v => (v?.events ?? []).filter(e => isNum(e.seconds) && e.seconds > 0).map(e => [r3(e.happenedAt ?? e.at), r3((e.happenedAt ?? e.at) + e.seconds)]);
// What the check of the film would call a mistake and is meant to be so.
const meant = (v, what) => { if (v !== undefined && !(Array.isArray(v) && v.every(k => KINDS.includes(k)))) no(`${what} is a list of what is meant to be so: ${KINDS.map(k => `"${k}"`).join(', ')}, not ${show(v)}`); };
function readClip(v, i) {
  const what = `clip ${i}`;
  // { clip, from, ... } is a description; anything else with a video or a path in it is an answer.
  const own = plain(v) && ('clip' in v || (('file' in v || 'color' in v) && typeof v.file !== 'object')) ? known(v, CLIP, what) : { clip: v };
  const c = { ...own };
  delete c.file;
  const given = own.clip ?? own.file;
  if (given === undefined && own.color === undefined) no(`${what} names no clip: { clip: path or take, from, to, ... } or { color: "black", seconds: 2, title: "..." }`);
  if (given !== undefined) { c.clip = clipFile(given, what); const s = spoken(given); if (s.length && c.speech === undefined) c.speech = s; } else colour(own.color, `${what}: color`);
  for (const k of ['from', 'to']) number(c[k], `${what}: ${k}`, 0);
  number(c.seconds, `${what}: seconds`, 0.01); number(c.speed, `${what}: speed`, 0.05, 20); number(c.volume, `${what}: volume`, 0, 20);
  for (const k of ['soundIn', 'soundOut']) number(c[k], `${what}: ${k}`, 0, 60);
  if (c.frames !== undefined && !(Array.isArray(c.frames) && c.frames.length === 2 && c.frames.every(n => Number.isInteger(n) && n >= 0) && c.frames[1] >= c.frames[0])) no(`${what}: frames is [first, last], both shown, counted from 0`);
  joinOf(c.join, `${what}: join`);
  if (c.fit !== undefined && !['bars', 'fill'].includes(c.fit)) no(`${what}: fit is "bars" (all of the picture is seen) or "fill" (no bars, the edges are cut off)`);
  if (isNum(c.zoom)) c.zoom = [c.zoom, c.zoom];
  if (c.zoom === true) delete c.zoom;
  if (c.zoom !== undefined && c.zoom !== false && !(Array.isArray(c.zoom) && c.zoom.length === 2 && c.zoom.every(z => isNum(z) && z >= 0.1 && z <= 10))) no(`${what}: zoom is [at its beginning, at its end], 1 is all of the picture: [1, 1.1]`);
  if (c.focus !== undefined) { const f = Array.isArray(c.focus) ? c.focus.flat() : []; if (![2, 4].includes(f.length) || !f.every(x => isNum(x) && x >= 0 && x <= 1)) no(`${what}: focus is the point the zoom goes to, [x, y] from 0 to 1, or two of them for a move`); }
  if (c.crop !== undefined && !(Array.isArray(c.crop) && c.crop.length === 4 && c.crop.every(x => isNum(x) && x >= 0 && x <= 1) && c.crop[2] >= 0.02 && c.crop[3] >= 0.02 && c.crop[0] + c.crop[2] < 1.001 && c.crop[1] + c.crop[3] < 1.001)) no(`${what}: crop is the part that is kept, [left, top, width, height] as parts of the picture from 0 to 1: [0.25, 0, 0.5, 1] is its middle half, not ${show(c.crop)}`);
  if (c.grade !== undefined) { if (given === undefined) no(`${what}: a card has the colour it is given, and no grade`); c.grade = readGrade(c.grade, `${what}: grade`, no) ?? false; }
  meant(c.intended, `${what}: intended`);
  if (c.speech !== undefined && typeof c.speech !== 'boolean' && !(Array.isArray(c.speech) && c.speech.every(s => Array.isArray(s) && s.length === 2 && s.every(isNum)))) no(`${what}: speech is true or [[from, to], ...] in seconds of the clip`);
  return c;
}
const list = (v, what) => (v === undefined || v === null || v === false ? [] : Array.isArray(v) ? v : [v]);
// The description as it is kept: every clip, title and sound an object, nothing worked out yet.
export function readCut(clips, options = {}) {
  // The chapters of a reel are archives: { clips: { arrival: "arrival.mp4" } } gives each the film it stands for.
  if (isReel(clips)) { const r = fromReel(clips), { clips: own = {}, ...rest } = options; options = { fps: r.fps, name: r.name, ...rest }; clips = r.clips.map(c => (own[c.name] === undefined ? c : { ...c, clip: clipFile(own[c.name], c.name) })); }
  if (!Array.isArray(clips) || !clips.length) no('it takes a list of clips: film.cut(["a.mp4", { clip: take, from: 1, to: 4 }], { music, titles })');
  known(options, OPTIONS, 'film.cut');
  const o = { ...options };
  const plan = { format: FORMAT, clips: clips.map(readClip) };
  const names = plan.clips.map(c => c.name).filter(n => n !== undefined);
  if (new Set(names).size !== names.length) no(`two clips have one name: ${names.find((n, i) => names.indexOf(n) !== i)}`);
  const sound = (v, i, what, keys) => {
    const s = known(typeof v === 'string' ? { file: v } : plain(v) ? { ...v, ...(v.file === undefined && (v.path || v.video) ? { file: clipFile(v, what) } : {}) } : no(`${what} is a sound file, or { file, at, volume, ... }`), [...keys, ...(plain(v) && v.path ? Object.keys(v) : [])], what);
    const out = Object.fromEntries(keys.filter(k => s[k] !== undefined).map(k => [k, s[k]]));
    if (typeof out.file !== 'string' && !out.say) no(`${what} names no file`);
    for (const k of ['at', 'from', 'to', 'fadeIn', 'fadeOut']) number(out[k], `${what}: ${k}`, k === 'at' && out.clip !== undefined ? -3600 : 0);
    number(out.seconds, `${what}: seconds`, 0.01); number(out.volume, `${what}: volume`, 0, 20); number(out.speed, `${what}: speed`, 0.05, 20);
    return out;
  };
  const music = list(o.music).map((v, i) => sound(v, i, `music ${i}`, MUSIC));
  const sounds = list(o.sounds).map((v, i) => sound(v, i, `sound ${i}`, SOUND));
  const voice = list(o.voice).map((v, i) => { const s = typeof v === 'string' ? { say: v } : v; if (plain(s) && s.say !== undefined && (typeof s.say !== 'string' || !s.say.trim())) no(`voice ${i}: say is a sentence`); return sound(s, i, `voice ${i}`, VOICE); });
  const titles = list(o.titles).map((v, i) => {
    const t = known(typeof v === 'string' ? { text: v } : plain(v) ? { ...v } : no(`title ${i} is a text, or { text, at, seconds, place, ... }`), TITLE, `title ${i}`);
    if (typeof t.text !== 'string' || !t.text.trim()) no(`title ${i} has no text`);
    number(t.at, `title ${i}: at`, t.clip === undefined ? 0 : -3600); number(t.to, `title ${i}: to`, 0); number(t.seconds, `title ${i}: seconds`, 0.1); number(t.size, `title ${i}: size`, 0.01, 1); number(t.fade, `title ${i}: fade`, 0, 10);
    if (t.color !== undefined) colour(t.color, `title ${i}: color`);
    if (t.place !== undefined && !(t.place in PLACES) && !(Array.isArray(t.place) && t.place.length === 2 && t.place.every(x => isNum(x) && x >= 0 && x <= 1))) no(`title ${i}: place is ${Object.keys(PLACES).map(p => `"${p}"`).join(', ')} or [x, y] from 0 to 1, not ${show(t.place)}`);
    return t;
  });
  const vtt = vttOf(o.subtitles), said = typeof o.subtitles === 'string' && o.subtitles.includes('-->') ? o.subtitles : vtt;
  const subtitles = said ? readSubtitles(said) : typeof o.subtitles === 'string' ? o.subtitles : list(o.subtitles).filter(v => v !== true).map((v, i) => {
    const t = known(plain(v) ? v : no(`subtitle ${i} is { at, to, text }`), SUBTITLE, `subtitle ${i}`);
    if (typeof t.text !== 'string' || !t.text.trim()) no(`subtitle ${i} has no text`);
    if (!isNum(t.at) && t.clip === undefined) no(`subtitle ${i} has no at (seconds of the film, or of its clip with { clip: 2 })`);
    return t;
  });
  if (said && !subtitles.length) no('there is no subtitle in that text');
  joinOf(o.join, 'join');
  fadeOf(o.fadeIn, 'fadeIn'); fadeOf(o.fadeOut, 'fadeOut');
  if (o.fps !== undefined) number(o.fps, 'fps', 1, 120);
  if (o.fit !== undefined && !['bars', 'fill'].includes(o.fit)) no('fit is "bars" or "fill"');
  if (o.loudness !== undefined && o.loudness !== false && !isMaster(o.loudness)) number(o.loudness, 'loudness (LUFS; false leaves it as it is)', -40, -5);
  number(o.megabits, 'megabits', 0.1, 120);
  if (o.size !== undefined) sizeOf(o.size);
  if (o.grade !== undefined) o.grade = readGrade(o.grade, 'grade', no) ?? undefined;
  meant(o.intended, 'intended');
  if (o.timeline !== undefined && typeof o.timeline !== 'boolean' && !(typeof o.timeline === 'string' && o.timeline.trim())) no(`timeline is true, or the folder for the timeline and its files, not ${show(o.timeline)}`);
  for (const [k, v] of Object.entries({ music, sounds, voice, titles })) if (v.length) plan[k] = v;
  if (subtitles.length) plan.subtitles = subtitles;
  for (const k of ['join', 'size', 'fps', 'fit', 'bars', 'fadeIn', 'fadeOut', 'loudness', 'megabits', 'name', 'grade', 'intended', 'timeline']) if (o[k] !== undefined) plan[k] = o[k];
  return plan;
}

// ---- A film again, with something else in it --------------------------------------------------------------------
// A change says only what is different. clips, titles, sounds, music, voice and subtitles are changed by number or name:
// { clips: { 2: { to: 3 }, arrival: null }, titles: { 0: { text: "..." } } }; null takes one out, the number after the last adds one.
export function changeCut(plan, change = {}) {
  known(change, [...OPTIONS, 'clips'], 'a change of a film');
  const out = structuredClone({ ...plan, film: undefined }), rest = {};
  for (const [k, v] of Object.entries(change)) {
    if (!['clips', 'titles', 'sounds', 'music', 'voice', 'subtitles'].includes(k)) { rest[k] = v === null ? undefined : v; continue; }
    const byNumber = plain(v) && !v.artifact && !v.webVtt && Object.keys(v).length && Object.keys(v).every(n => /^\d+$/.test(n) || (out[k] ?? []).some?.(x => x.name === n));
    if (!byNumber) {
      // { volume: 0.3 } is a change of the one music there is.
      if (plain(v) && k === 'music' && v.file === undefined && out.music?.length === 1) { out.music = [{ ...out.music[0], ...v }]; continue; }
      if (k === 'clips' && !Array.isArray(v)) no(`there is no clip ${Object.keys(v ?? {}).map(show).join(', ')}: they have the numbers 0 to ${out.clips.length - 1}${out.clips.some(c => c.name) ? ` and the names ${out.clips.map(c => c.name).filter(Boolean).join(', ')}` : ''}`);
      out[k] = v; continue;
    }
    if (!Array.isArray(out[k] ?? [])) no(`the ${k} of this film come from a file: give all of them`);
    const l = [...(out[k] ?? [])], gone = new Set();
    for (const [n, x] of Object.entries(v)) {
      const i = /^\d+$/.test(n) ? Number(n) : l.findIndex(y => y.name === n);
      if (i > l.length) no(`${k} ${n} is not there: they have the numbers 0 to ${l.length - 1}, and ${l.length} adds one`);
      if (x === null) { gone.add(i); continue; }
      const had = l[i] ?? {}, now = plain(x) && !(k === 'clips' && !('clip' in x) && ('video' in x || 'path' in x)) ? { ...had, ...x } : k === 'clips' ? { ...had, clip: x, speech: undefined } : k === 'titles' ? { ...had, text: x } : { ...had, file: x };
      // Another end or beginning takes the place of the one that was said in another way.
      if (plain(x) && k === 'clips') { if ('to' in x) delete now.seconds, delete now.frames; if ('seconds' in x) delete now.to, delete now.frames; if ('from' in x) delete now.frames; if ('frames' in x) delete now.from, delete now.to, delete now.seconds; if ('clip' in x && !('speech' in x)) delete now.speech; }
      if (plain(x) && k !== 'clips') { if ('to' in x) delete now.seconds; if ('seconds' in x) delete now.to; }
      l[i] = Object.fromEntries(Object.entries(now).filter(([, y]) => y !== undefined && y !== null));
    }
    out[k] = l.filter((_, i) => !gone.has(i));
  }
  const { format, clips, film, ...options } = { ...out, ...rest };
  return readCut(clips, options);
}

// ---- Laying it out ----------------------------------------------------------------------------------------------
const RATES = [[24000, 1001], [24, 1], [25, 1], [30000, 1001], [30, 1], [48, 1], [50, 1], [60000, 1001], [60, 1], [120, 1]];
export function rateOf(fps) {
  const near = RATES.map(([n, d]) => [Math.abs(n / d - fps) / fps, n, d]).sort((a, b) => a[0] - b[0])[0];
  // 29.97 is one of two that lie a thousandth apart: only a rate that is as good as it is taken for it.
  if (near[0] < 0.0004) return [near[1], near[2]];
  return Number.isInteger(fps) ? [fps, 1] : near[0] < 0.02 ? [near[1], near[2]] : [Math.max(1, Math.round(fps)), 1];
}
const SIZES = { '4k': [3840, 2160], uhd: [3840, 2160], '1440p': [2560, 1440], '1080p': [1920, 1080], hd: [1920, 1080], '720p': [1280, 720], '480p': [854, 480], vertical: [1080, 1920], square: [1080, 1080] };
export function sizeOf(v) {
  const s = typeof v === 'string' ? SIZES[v.toLowerCase()] ?? /^(\d+)\s*x\s*(\d+)$/i.exec(v)?.slice(1).map(Number) : plain(v) ? [v.width, v.height] : v;
  if (!Array.isArray(s) || s.length !== 2 || !s.every(n => isNum(n) && n >= 16 && n <= 4096)) no(`size is ${Object.keys(SIZES).map(k => `"${k}"`).join(', ')} or [width, height] up to 4096, not ${show(v)}`);
  return s.map(n => Math.round(n / 2) * 2);
}
// x and y of the point the text hangs on, which side of it, how high its letters are (in heights of the picture).
const PLACES = {
  center: { y: 0.5, hold: 'middle', size: 0.1, align: 'center' }, lower: { y: 0.86, hold: 'bottom', size: 0.055, align: 'left' }, bottom: { y: 0.93, hold: 'bottom', size: 0.05, align: 'center' },
  top: { y: 0.07, hold: 'top', size: 0.06, align: 'center' }, 'top left': { y: 0.07, hold: 'top', size: 0.05, align: 'left' }, 'top right': { y: 0.07, hold: 'top', size: 0.05, align: 'right' }, 'bottom right': { y: 0.93, hold: 'bottom', size: 0.05, align: 'right' },
};
const readS = text => Math.max(2.5, Math.min(8, 1.2 + text.length / 15));
const EDGE = 240;  // 5 ms at a straight cut, so the sound does not click

// plan: from readCut; facts: Map(file -> { kind, seconds, width, height, fpsNum, fpsDen, hasAudio, audioSeconds }), voices with
// their file and seconds. -> { request: for the cutting table, cuts, seconds, frames, notes, width, height, fps }
export function layCut(plan, facts, files = {}) {
  const notes = [], fact = f => facts.get(f) ?? no(`nothing is known of ${f}`);
  const clips = plan.clips.map((c, i) => {
    const what = `clip ${c.name ? `${i} (${c.name})` : i}`, f = c.clip === undefined ? { kind: 'color' } : fact(c.clip);
    if (f.kind === 'sound') no(`${what}: ${c.clip} has sound and no picture: it belongs in music or sounds`);
    const still = f.kind !== 'video', fps = f.fpsNum ? f.fpsNum / f.fpsDen : 30, speed = c.speed ?? 1;
    let from = c.from ?? 0, to;
    if (still) to = c.seconds ?? (c.to !== undefined ? c.to - from : c.title ? Math.max(3, readS(String(c.title.text ?? c.title)) + 1) : 4), from = 0;
    else {
      if (c.frames) from = c.frames[0] / fps, to = (c.frames[1] + 1) / fps;
      else to = c.to ?? (c.seconds !== undefined ? from + c.seconds * speed : f.seconds);
      if (from >= f.seconds) no(`${what} begins at ${r3(from)} s, and the clip lasts ${r3(f.seconds)} s`);
      if (to > f.seconds + 0.5 / fps + 1e-6) { if (c.to === undefined && c.frames === undefined) notes.push(`${what} has only ${r3((f.seconds - from) / speed)} s left from ${r3(from)} s on, not ${c.seconds}`); else no(`${what} is asked for up to ${r3(to)} s${c.frames ? ` (frame ${c.frames[1]})` : ''}, and lasts ${r3(f.seconds)} s${c.frames ? ` (${Math.round(f.seconds * fps)} frames)` : ''}`); }
      to = Math.min(to, f.seconds);
      if (to <= from) no(`${what} ends at ${r3(to)} s, before it begins (${r3(from)} s)`);
    }
    return { ...c, i, what, f, still, fps, speed: still ? 1 : speed, from, long: still ? to : (to - from) / speed };
  });
  // The size and rate of most of the film, so most of it stays as it was filmed.
  const most = key => { const by = new Map(); for (const c of clips) if (!c.still) { const k = key(c); by.set(k, (by.get(k) ?? 0) + c.long); } return [...by].sort((a, b) => b[1] - a[1])[0]?.[0]; };
  const [num, den] = rateOf(plan.fps ?? Number(most(c => { const [n, d] = rateOf(c.fps); return n / d; }) ?? 30)), fps = num / den;
  const fit = (w, h) => { const k = Math.min(1, 4096 / Math.max(w, h)); return [Math.max(16, Math.round(w * k / 2) * 2), Math.max(16, Math.round(h * k / 2) * 2)]; };
  const [W, H] = plan.size !== undefined ? sizeOf(plan.size) : fit(...(most(c => `${Math.round(c.f.width * (c.crop?.[2] ?? 1))}x${Math.round(c.f.height * (c.crop?.[3] ?? 1))}`) ?? '1920x1080').split('x').map(Number));
  const inFrames = s => Math.round(s * fps), sampleOf = n => Math.floor(n * RATE * den / num);
  const all = joinOf(plan.join, 'join') ?? { how: 'cut', seconds: 0 };

  let at = 0;
  const cuts = [];
  for (const [i, c] of clips.entries()) {
    c.n = Math.max(1, inFrames(c.long));
    const j = i ? joinOf(c.join, `${c.what}: join`) ?? all : { how: 'cut', seconds: 0 }, prev = clips[i - 1];
    c.over = 0; c.start = at;
    if (j.how === 'crossfade' && j.seconds) {
      const want = Math.max(1, inFrames(j.seconds)), room = Math.floor(Math.min(prev.n - prev.over, c.n) / 2);
      c.over = Math.min(want, room);
      if (c.over < want) notes.push(`the crossfade into ${c.what} lasts ${r3(c.over / fps)} s and not ${j.seconds}: one of its clips is too short`);
      c.start = at - c.over;
    } else if (['black', 'white'].includes(j.how) && j.seconds) {
      const half = Math.max(1, inFrames(j.seconds / 2));
      prev.dipOut = Math.min(half, prev.n); c.dipIn = Math.min(half, c.n); prev.dipTo = c.dipFrom = NAMED[j.how];
    }
    at = c.start + c.n;
    if (i) cuts.push({ at: r3((c.start + c.over) / fps), frame: c.start + c.over, into: c.name ?? i, how: j.seconds && j.how !== 'cut' ? j.how : 'cut', ...(c.over || c.dipIn ? { seconds: r3((c.over || c.dipIn + prev.dipOut) / fps), from: r3((c.over ? c.start : c.start - prev.dipOut) / fps) } : {}) });
  }
  const frames = at, seconds = frames / fps, total = sampleOf(frames);
  const place = (v, what) => { if (v.clip === undefined) return 0; const c = clips.find(x => x.name === v.clip) ?? clips[v.clip]; if (!c) no(`${what}: there is no clip ${show(v.clip)}: 0 to ${clips.length - 1}${clips.some(x => x.name) ? ', or their names' : ''}`); return c.start / fps; };

  // ---- sound
  const sounds = [], talk = [];
  const file = (s, what, x) => {  // a sound file at a moment of the film
    const f = fact(s.file), has = f.kind === 'sound' ? f.seconds : f.hasAudio ? f.audioSeconds : 0, from = s.from ?? 0, speed = s.speed ?? 1;
    if (!has) no(`${what}: ${s.file} has no sound`);
    if (from >= has) no(`${what} begins at ${r3(from)} s, and the file lasts ${r3(has)} s`);
    const long = Math.min((has - from) / speed, s.seconds ?? Infinity, s.to !== undefined && !x.loop ? s.to - x.at : Infinity), a = Math.max(0, Math.round(x.at * RATE)), skip = Math.max(0, -x.at);
    const n = Math.min(Math.round((long - skip) * RATE), total - a);
    if (n <= 0) { notes.push(`${what} begins at ${r3(x.at)} s, after the end of the film (${r3(seconds)} s), and is not heard`); return null; }
    return { name: x.name, file: s.file, from: from + skip * speed, speed, at: a, samples: n, volume: s.volume ?? 1, fadeIn: Math.round((s.fadeIn ?? 0.005) * RATE), fadeOut: Math.round((s.fadeOut ?? 0.005) * RATE) };
  };
  for (const c of clips) {
    if (c.still || c.sound === false || c.volume === 0) continue;
    if (!c.f.hasAudio) { c.mute = true; continue; }
    const a = sampleOf(c.start), n = sampleOf(c.start + c.n) - a, next = clips[c.i + 1], lap = (from, k) => sampleOf(from + k) - sampleOf(from);
    sounds.push({ name: `clip ${c.i}`, kind: 'clip', file: c.clip, from: c.from, speed: c.speed, at: a, samples: n, volume: c.volume ?? 1, power: true,
      fadeIn: c.over ? lap(c.start, c.over) : c.dipIn ? lap(c.start, c.dipIn) : Math.max(EDGE, Math.round((c.soundIn ?? 0) * RATE)),
      fadeOut: next?.over ? lap(next.start, next.over) : c.dipOut ? lap(c.start + c.n - c.dipOut, c.dipOut) : Math.max(EDGE, Math.round((c.soundOut ?? 0) * RATE)) });
    if (c.speech === true) talk.push([c.start / fps, (c.start + c.n) / fps]);
    else for (const [x, y] of c.speech || []) { const u = c.start / fps + (Math.max(x, c.from) - c.from) / c.speed, v = c.start / fps + (y - c.from) / c.speed; if (v > u) talk.push([u, Math.min(v, (c.start + c.n) / fps)]); }
  }
  let after = 0.5;
  const lines = [], cutLines = [];
  for (const [i, v] of (plan.voice ?? []).entries()) {
    const f = files.voice?.[i] ?? { file: v.file }, s = { ...v, file: f.file, at: undefined };
    // Without a time of its own a line comes after the one before it.
    const x = file(s, `voice ${i}`, { name: `voice ${i}`, at: v.at === undefined && v.clip === undefined ? after : place(v, `voice ${i}`) + (v.at ?? 0.4) });
    if (!x) continue;
    sounds.push({ ...x, kind: 'voice', over: 4 });
    const from = x.at / RATE, to = from + x.samples / RATE;
    if (to >= seconds - 1e-6 && v.seconds === undefined && x.samples < Math.round(fact(f.file).seconds * RATE) - RATE / 10) cutLines.push(`voice ${i} is cut off by the end of the film: it lasts ${r3(fact(f.file).seconds)} s from ${r3(from)} s on`);
    talk.push([from, to]); after = to + 0.5;
    if (v.subtitle && v.say) lines.push({ at: from, to: Math.min(to + 0.3, seconds), text: v.say });
  }
  for (const [i, v] of (plan.sounds ?? []).entries()) { const x = file(v, `sound ${i}`, { name: `sound ${i}`, at: place(v, `sound ${i}`) + (v.at ?? 0) }); if (x) sounds.push({ ...x, kind: 'sound' }); }
  let song = 0;
  for (const [i, v] of (plan.music ?? []).entries()) {
    const what = `music ${i}`, begin = v.clip !== undefined ? place(v, what) + (v.at ?? 0) : v.at ?? song, f = fact(v.file), has = (f.kind === 'sound' ? f.seconds : f.audioSeconds ?? 0), first = v.from ?? 0;
    const next = plan.music[i + 1], end = Math.min(seconds, v.to ?? Infinity, v.seconds !== undefined ? begin + v.seconds : Infinity, next?.at ?? Infinity);
    if (!has || first >= has) no(`${what}: ${v.file} ${has ? `lasts only ${r3(has)} s` : 'has no sound'}`);
    if (begin >= seconds) { notes.push(`${what} begins after the end of the film and is not heard`); continue; }
    const out = v.fadeOut ?? Math.min(2, (end - begin) / 4), one = has - first, lap = Math.min(1.5, one / 4), again = v.loop !== false && (plan.music.length === 1 || v.loop) && one >= 1;
    // Too short a piece begins again, over its own end; under a second it is a sound and no music.
    for (let t = begin, k = 0; t < end - 0.05 && (k === 0 || again); t += one - lap, k++) {
      const last = t + one >= end - 0.05 || !again, long = Math.min(one, end - t);
      sounds.push({ name: k ? `${what} again` : what, kind: 'music', file: v.file, from: first, speed: 1, at: Math.round(t * RATE), samples: Math.min(Math.round(long * RATE), total - Math.round(t * RATE)), volume: v.volume ?? 1, over: -6, power: k > 0 || !last,
        fadeIn: Math.round((k ? lap : v.fadeIn ?? 0.01) * RATE), fadeOut: Math.round((last ? (t + one < end - 0.05 ? 0.05 : out) : lap) * RATE), duck: v.duck !== false });
      if (last && t + one < end - 0.5 && plan.music.length === 1) notes.push(`${what} ends at ${r3(t + one)} s and the film at ${r3(seconds)} s`);
      song = t + long;
      if (last) break;
    }
  }
  const under = plan.music?.map(m => m.duck).find(isNum) ?? 9;
  const joined = talk.sort((a, b) => a[0] - b[0]).reduce((l, [a, b]) => { const p = l.at(-1); if (p && a - p[1] < 1.2) p[1] = Math.max(p[1], b); else l.push([a, b]); return l; }, []);

  // ---- titles
  const titles = [], texts = [...(plan.titles ?? [])];
  for (const c of clips) if (c.title) { const t = typeof c.title === 'string' ? { text: c.title } : c.title; texts.push({ clip: c.i, at: c.f.kind === 'color' ? 0.3 : 0.4, ...t, ...(t.seconds === undefined && t.to === undefined ? { seconds: Math.max(0.5, Math.min(c.f.kind === 'color' ? Infinity : readS(t.text), (c.n - (clips[c.i + 1]?.over ?? 0)) / fps - (c.f.kind === 'color' ? 0.6 : 0.7))) } : {}), what: `the title of ${c.what}` }); }
  const shown = (t, what, x) => {
    const from = place(t, what) + (t.at ?? x.at), to = t.to !== undefined ? place(t, what) + t.to : from + (t.seconds ?? x.seconds);
    const a = Math.max(0, inFrames(from)), b = Math.min(frames, inFrames(to));
    if (b <= a) { notes.push(`${what} (${show(t.text)}) begins at ${r3(from)} s, after the end of the film, and is not seen`); return null; }
    if (inFrames(to) > frames + 1) notes.push(`${what} (${show(t.text)}) should be there until ${r3(to)} s and the film ends at ${r3(seconds)} s`);
    return [a, b];
  };
  for (const [i, t] of texts.entries()) {
    const what = t.what ?? `title ${i}`, p = Array.isArray(t.place) ? { x: t.place[0], y: t.place[1], hold: 'middle', size: 0.06, align: 'center' } : PLACES[t.place ?? 'center'], when = shown(t, what, { at: 0.5, seconds: t.roll ? seconds : readS(t.text) });
    if (!when) continue;
    const size = Math.round((t.size ?? (t.roll ? 0.05 : p.size)) * Math.min(H, W * 9 / 16 * 1.4)), width = Math.round(W * (t.width ?? 0.86)), fade = t.roll ? 0 : Math.min(inFrames(t.fade ?? 0.4), Math.floor((when[1] - when[0]) / 2));
    titles.push({ text: t.text, font: t.font ?? 'Segoe UI', size, weight: t.weight ?? 600, italic: !!t.italic, color: colour(t.color ?? 'white', what), align: t.align ?? p.align, from: when[0], to: when[1], fadeIn: fade, fadeOut: fade,
      width, x: p.x === undefined ? Math.round((W - width) / 2) : Math.round(p.x * W - width / 2), y: Math.round(p.y * H), hold: p.hold, ...(t.spacing ? { spacing: t.spacing * size } : {}), shadow: t.shadow === false ? 0 : 1, ...(t.back ? { back: [...colour(t.back === true ? 'black' : t.back, what), 150].slice(0, 4) } : {}), ...(t.roll ? { roll: true } : {}) });
  }
  const subs = [...(Array.isArray(plan.subtitles) ? plan.subtitles : files.subtitles ?? []), ...clips.filter(c => c.subtitle).map(c => ({ clip: c.i, at: 0.2, seconds: Math.max(0.5, c.n / fps - 0.4), text: String(c.subtitle) })), ...lines];
  let past = 0;
  for (const [i, t] of subs.entries()) {
    if (t.clip === undefined && t.at >= seconds) { past++; continue; }
    const when = shown(t, `subtitle ${i}`, { at: 0.2, seconds: readS(t.text) });
    if (when) titles.push({ text: t.text, font: 'Segoe UI', size: Math.round(0.047 * Math.min(H, W * 9 / 16 * 1.4)), weight: 600, italic: false, color: [255, 255, 255], align: 'center', from: when[0], to: when[1], fadeIn: Math.min(2, when[1] - when[0] >> 1), fadeOut: Math.min(2, when[1] - when[0] >> 1), width: Math.round(W * 0.8), x: Math.round(W * 0.1), y: Math.round(H * 0.93), hold: 'bottom', shadow: 1.2, subtitle: true });
  }
  if (past) notes.push(`${past} subtitle${past > 1 ? 's come' : ' comes'} after the end of the film (${r3(seconds)} s) and ${past > 1 ? 'are' : 'is'} not seen`);

  // ---- all of it
  const fadeIn = fadeOf(plan.fadeIn, 'fadeIn'), fadeOut = plan.fadeOut !== undefined ? fadeOf(plan.fadeOut, 'fadeOut') : plan.music?.length ? { seconds: Math.min(1, seconds / 6), to: [0, 0, 0] } : null;
  // The picture goes and the sound with it.
  const fades = { in: fadeIn ? Math.round(fadeIn.seconds * RATE) : 0, out: fadeOut ? Math.round(fadeOut.seconds * RATE) : 0 };
  for (const s of sounds) { if (s.kind === 'voice') continue; if (fades.out && s.at + s.samples >= total - EDGE) s.fadeOut = Math.min(s.samples, Math.max(s.fadeOut, fades.out)); if (fades.in && s.at <= EDGE) s.fadeIn = Math.min(s.samples, Math.max(s.fadeIn, fades.in)); }
  for (const s of sounds) { const over = s.fadeIn + s.fadeOut - s.samples; if (over > 0) { const k = s.samples / (s.fadeIn + s.fadeOut); s.fadeIn = Math.floor(s.fadeIn * k), s.fadeOut = Math.floor(s.fadeOut * k); } }
  const mute = clips.filter(c => c.mute).map(c => c.i);
  if (mute.length && mute.length < clips.filter(c => !c.still).length) notes.push(`clip ${mute.join(', ')} ${mute.length > 1 ? 'have' : 'has'} no sound of ${mute.length > 1 ? 'their' : 'its'} own`);
  const master = plan.loudness, grades = [];
  const gradeOf = c => { const g = c.grade ?? plan.grade; if (!g || c.clip === undefined) return undefined; const k = JSON.stringify(g), i = grades.findIndex(x => JSON.stringify(x) === k); return i < 0 ? grades.push(g) - 1 : i; };
  // ---- words that the film cuts short: where it is known when somebody speaks
  const faults = [], close = 0.05;
  for (const c of clips) {
    const s = sounds.find(x => x.name === `clip ${c.i}`);
    if (!s) continue;
    // Half way through a fade a word is gone.
    const begin = c.from + s.fadeIn / 2 / RATE * c.speed, end = c.from + (s.samples - s.fadeOut / 2) / RATE * c.speed;
    if (c.f.audioSeconds < c.from + s.samples / RATE * c.speed - 0.15) faults.push({ kind: 'sound', clip: c.i, text: `the sound of ${c.what} ends ${r3((c.from + s.samples / RATE * c.speed - c.f.audioSeconds) / c.speed)} s before its picture` });
    for (const [x, y] of Array.isArray(c.speech) ? c.speech : []) {
      if (y <= begin + close || x >= end - close) continue;
      if (x < begin - close) faults.push({ kind: 'words', clip: c.i, text: `${c.what} begins in the middle of a line: it is spoken from ${r3(x)} s of the clip on` });
      if (y > end + close) faults.push({ kind: 'words', clip: c.i, text: `${c.what} ends in the middle of a line: it is spoken until ${r3(y)} s of the clip, and is heard until ${r3(end)}` });
    }
  }
  for (const l of cutLines) faults.push({ kind: 'words', text: l });
  const request = {
    cmd: 'cut', width: W, height: H, fpsNum: num, fpsDen: den, frames, ...(plan.megabits ? { megabits: plan.megabits } : {}),
    clips: clips.map(c => {
      const z = c.zoom === false ? null : c.zoom ?? (c.f.kind === 'still' ? [1, 1.08] : null), f = Array.isArray(c.focus) ? c.focus.flat() : null, seen = c.fit ?? plan.fit ?? 'bars';
      return { ...(c.clip === undefined ? { color: colour(c.color, c.what) } : { [c.still ? 'still' : 'file']: c.clip }), from: c.from, speed: c.speed, start: c.start, frames: c.n, over: c.over, fit: seen, ...(c.bars ?? plan.bars ? { bars: colour(c.bars ?? plan.bars, `${c.what}: bars`) } : {}),
        ...(c.crop ? { crop: c.crop } : {}), ...(gradeOf(c) !== undefined ? { grade: gradeOf(c) } : {}), ...(z ? { zoom: z } : {}), ...(f ? { focus: f.length === 2 ? [...f, ...f] : f } : {}), ...(c.dipIn ? { fadeIn: c.dipIn, fadeInTo: c.dipFrom } : {}), ...(c.dipOut ? { fadeOut: c.dipOut, fadeOutTo: c.dipTo } : {}) };
    }),
    sounds, ducks: under > 0 && joined.length ? joined.map(([from, to]) => ({ from: r3(from), to: r3(to), db: -under })) : [], titles,
    ...(fadeIn ? { fadeIn: inFrames(fadeIn.seconds), fadeInTo: fadeIn.to } : {}), ...(fadeOut ? { fadeOut: inFrames(fadeOut.seconds), fadeOutTo: fadeOut.to } : {}),
    ...(isMaster(master) ? { gainDb: master.gainDb, ceilingDb: master.ceilingDbtp ?? -1 } : master === false ? {} : { loudness: { target: master ?? -16, maxBoost: 12, maxCut: 40 } }),
  };
  if (grades.length) request.grades = grades;
  return { request, faults, cuts, seconds: r3(seconds), frames, width: W, height: H, fps: r3(fps), notes, clips: clips.map(c => ({ ...(c.name !== undefined ? { name: c.name } : {}), at: r3(c.start / fps), seconds: r3(c.n / fps) })), speech: joined.map(x => x.map(r3)) };
}
// Every file a plan reads.
export const filesOf = plan => [...new Set([...plan.clips.map(c => c.clip), ...['music', 'sounds', 'voice'].flatMap(k => (plan[k] ?? []).map(s => s.file))].filter(Boolean))];
// A plan beside its film: film.mp4 has film.cut.json.
export const planBeside = file => file.replace(/\.[^.\\/]*$/, '') + '.cut.json';
export const absolute = (plan, find) => { const out = structuredClone(plan); for (const c of out.clips) if (c.clip) c.clip = find(c.clip, 'clip'); for (const k of ['music', 'sounds', 'voice']) for (const s of out[k] ?? []) if (s.file) s.file = find(s.file, k); for (const g of [out.grade, ...out.clips.map(c => c.grade)]) if (g?.lut) g.lut = find(g.lut, 'a table of colours'); return out; };
export const isPicture = f => PICTURES.test(f);
export const nextName = (file, there) => { const dir = path.dirname(file), base = path.basename(file, path.extname(file)).replace(/-\d+$/, ''); for (let i = 2; ; i++) { const f = path.join(dir, `${base}-${i}.mp4`); if (!there(f)) return f; } };
