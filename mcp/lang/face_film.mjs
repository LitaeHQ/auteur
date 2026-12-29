// The face of an actor in a shot filmed frame by frame: from its keys to the face of every frame, and from those to the values the addon
// takes (face_hold.cpp). film_plan.mjs asks the first half, modules/film.mjs the second; no game is needed for either.
//
// face: { clip, phase | time, lips, at, rest, strength, and channels: jaw, eyelid, brows, smile, eyes, ... }. The clip, the sound the lips follow
// and what the rest of the face shows are one for a take; numbers go from key to key like everything else in a shot. A clip without
// phase or time, and lips without at, run with the film from the key that names them.
import { channelsOf } from './modules/face_hold.mjs';

const FIXED = ['clip', 'rest', 'lips', 'strength', 'look'], RUNS = { clip: ['time', 'phase'], lips: ['at'] };
const PLACES = ['phase', 'time', 'at'];
const isNum = v => typeof v === 'number' && Number.isFinite(v);

export function faceOf(f, where, wrong) {
  if (!f || typeof f !== 'object' || Array.isArray(f)) wrong(`${where} is { clip, phase | time, lips, at, rest } and channels ({ jaw: 0.5, eyelid: -1 })`);
  const { dict, ...out } = f;
  if (dict !== undefined) { if (typeof out.clip !== 'string') wrong(`${where}: dict goes with clip`); out.clip = { dict, clip: out.clip }; }
  if (out.clip !== undefined && typeof out.clip !== 'string' && !(out.clip?.dict && out.clip?.clip)) wrong(`${where}: clip is a name of anim.faces(), or { dict, clip }`);
  const line = l => l && typeof l === 'object' && typeof l.file === 'string' && isNum(l.from) && l.from >= 0;
  if (out.lips !== undefined && typeof out.lips !== 'string' && !(Array.isArray(out.lips) && out.lips.length && out.lips.every(line))) wrong(`${where}: lips is a sound file (what ped.say answers as file, or a WAV), or [{ file, from: the second of the shot it begins at }]`);
  if (Array.isArray(out.lips) && out.at !== undefined) wrong(`${where}: at goes with one file; in a list every one has its from`);
  if (out.rest !== undefined && !['live', 'none', 'still'].includes(out.rest)) wrong(`${where}: rest is "live", "none" or "still"`);
  if (out.strength !== undefined && !isNum(out.strength)) wrong(`${where}: strength is a number`);
  if (out.phase !== undefined && out.time !== undefined) wrong(`${where}: phase or time, not both`);
  if (out.phase !== undefined && !(out.phase >= 0 && out.phase <= 1)) wrong(`${where}: phase is 0 (the clip's start) to 1 (its end)`);
  for (const k of ['time', 'at']) if (out[k] !== undefined && !(isNum(out[k]) && out[k] >= 0)) wrong(`${where}: ${k} is seconds from the start of the ${k === 'at' ? 'sound' : 'clip'}`);
  const channels = Object.fromEntries(Object.entries(out).filter(([k]) => !FIXED.includes(k) && !PLACES.includes(k)));
  channelsOf(channels, why => wrong(`${where}: ${why}`));
  return out;
}

// Keys [{ at, ease, cut, face }] to what faceAt asks. `channel` is the plan's: the keys that say something about one number.
export function faceKeys(keys, channel, where, wrong) {
  const mine = keys.filter(k => k.face);
  if (!mine.length) return null;
  const fixed = {}, starts = {}, numbers = {};
  for (const name of FIXED) for (const k of mine) if (k.face[name] !== undefined) {
    if (fixed[name] === undefined) fixed[name] = k.face[name], starts[name] = k.at;
    else if (JSON.stringify(fixed[name]) !== JSON.stringify(k.face[name])) wrong(`${where}: face.${name} is one for the whole take, not another one from ${k.at} s on`);
  }
  for (const name of new Set(mine.flatMap(k => Object.keys(k.face)))) if (!FIXED.includes(name)) numbers[name] = channel(mine, k => k.face[name]);
  if (numbers.phase && numbers.time) wrong(`${where}: phase or time of the clip, not both`);
  for (const [name, v] of Object.entries(numbers)) if (new Set(v.map(k => (Array.isArray(k.v) ? k.v.length : 0))).size > 1) wrong(`${where}: face.${name} is a number in one key and a list in another`);
  if ((numbers.phase || numbers.time) && !fixed.clip) wrong(`${where}: phase and time go with clip`);
  if (numbers.at && !fixed.lips) wrong(`${where}: at goes with lips`);
  return { fixed, starts, numbers };
}
const running = (face, starts, t) => { for (const [what, places] of Object.entries(RUNS)) if (face[what] !== undefined && !places.some(p => face[p] !== undefined)) face[places[0]] = Math.max(0, t - (starts[what] ?? 0)); return face; };
export const faceAt = (f, t, sample) => running({ ...f.fixed, ...Object.fromEntries(Object.entries(f.numbers).map(([k, keys]) => [k, sample(keys, t)])) }, f.starts, t);
// One frame of a shot given frame by frame: what it does not say is as in the frame before. RAW: what was said, without the places
// that run with the film by themselves.
const RAW = new WeakMap();
export function faceNext(was, now, frame, t, where, wrong) {
  if (!was && !now) return undefined;
  if (frame && !was) wrong(`${where} begins to have a face here: give it from frame 0 on`);
  const before = was ? RAW.get(was) : {};
  if (frame && now) for (const k of FIXED) if (now[k] !== undefined && JSON.stringify(now[k]) !== JSON.stringify(before[k])) wrong(`${where}: face.${k} is one for the whole take`);
  const raw = { ...before, ...now };
  if (now?.phase !== undefined) delete raw.time;
  if (now?.time !== undefined) delete raw.phase;
  const out = running({ ...raw }, {}, t);
  RAW.set(out, raw);
  return out;
}

// The faces of all frames to one row a frame: for each channel how much of it shows, then its numbers. lips: the rows of the mouth
// (mouth.mjs) when a sound leads it. What a frame says itself goes over the mouth.
export function faceRows(states, fps, { lips = null, seconds = 0 } = {}) {
  const own = states.map(s => new Map(channelsOf(Object.fromEntries(Object.entries(s).filter(([k]) => !FIXED.includes(k) && !PLACES.includes(k))), why => { throw new Error(why); })));
  const size = new Map(lips ? lips.channels.map(([n, k]) => [n.replace(/^face_/, ''), k]) : []);
  for (const m of own) for (const [n, v] of m) size.set(n, v.length);
  const place = new Map(), channels = [...size];
  if (lips) { let at = 0; for (const [n, k] of lips.channels) { place.set(n.replace(/^face_/, ''), at); at += k + 1; } }
  const wide = lips ? lips.channels.reduce((n, c) => n + c[1] + 1, 0) : 0, width = channels.reduce((n, c) => n + c[1] + 1, 0), frames = Math.max(2, states.length);
  const values = new Float32Array(frames * width);
  for (let i = 0; i < frames; i++) {
    const n = Math.min(i, states.length - 1), s = states[n];
    let mouth = null;
    if (lips) {
      const x = Math.min(lips.frames - 1.0001, Math.max(0, (s.at ?? 0) * lips.fps)), a = Math.floor(x);
      mouth = k => lips.values[a * wide + k] + (lips.values[(a + 1) * wide + k] - lips.values[a * wide + k]) * (x - a);
    }
    let at = i * width;
    for (const [name, k] of channels) {
      const v = own[n].get(name), from = place.get(name);
      values[at++] = v ? 1 : from !== undefined ? mouth(from) : 0;
      for (let q = 0; q < k; q++) values[at++] = v ? v[q] ?? 0 : from !== undefined ? mouth(from + 1 + q) : 0;
    }
  }
  const clip = states[0]?.clip !== undefined ? states.map(s => Math.min(seconds, s.phase !== undefined ? s.phase * seconds : s.time ?? 0)) : null;
  // [the clip's second, the row's second] of every frame; -1: there is none.
  const moments = states.map((s, i) => [clip ? clip[i] : -1, width ? i / fps : -1]);
  return { rows: width ? { fps, frames, seconds: (frames - 1) / fps, channels: channels.map(([n, k]) => ['face_' + n, k]), values } : null, moments };
}
