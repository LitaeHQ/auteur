// Auteur - the sound effects in the game's own files, searched by everyday words. Read from the catalogue
// tools/data/index-sounds.mjs makes (sounds_format.mjs says how it is kept), on the first question.
// A file of sounds has a name that says what it is about ("distant_alleyways_reverse_beeps"); a sound in it mostly has only a
// number. Which of them fits is told from what was measured: a beep has a pitch, a hum goes on evenly, a click is short.
import fs from 'node:fs';
import { dataFor, onBuildChange } from './build_data.mjs';
import { open } from './sounds_format.mjs';
import { stem as ending, STOP } from './clips_words.mjs';

// "waves" and "wave" are one word: the plural goes first, as the other endings are only taken off a long word.
const stem = w => ending(w.replace(/([^s])s$/, '$1'));

let cache = null, loaded = false, from = null;
onBuildChange(() => { cache = null; loaded = false; });

// What people say for what the files call otherwise: any word of a line finds the others.
const SAME = [
  'crowd walla people chatter murmur audience', 'gun gunshot shot shooting gunfire shoot', 'reverse reversing backing backwards backup', 'beep bleep beeping bip', 'car vehicle automobile', 'truck lorry hgv',
  'siren', 'horn honk hoot', 'explosion blast boom explode', 'footstep step walking walk', 'seagull gull', 'wave surf shore ocean sea', 'engine motor', 'elevator lift', 'phone telephone cellphone mobile ringtone ringing ring',
  'cash register till money', 'dog bark barking', 'cat meow', 'rooster cockerel', 'bell chime doorbell', 'thunder thunderstorm', 'insect bug', 'cricket', 'plane jet airplane aircraft', 'helicopter heli chopper polmav maverick',
  'boat ship', 'motorbike motorcycle', 'bicycle bike', 'toilet flush lavatory', 'camera shutter photo', 'garbage trash rubbish', 'keyboard typing type', 'frying fry cooking sizzle', 'scream screaming shriek', 'alarm', 'gas petrol fuel gaspump',
  'train railway', 'fridge refrigerator', 'tv television', 'zip zipper', 'whistle whistling', 'glass window', 'clock tick ticking', 'fire flame', 'tap faucet', 'police cop', 'swoosh whoosh', 'distant distance far away faraway', 'applause clap clapping cheer',
].map(l => l.split(' ').map(stem));
const OTHER = new Map(); for (const l of SAME) for (const w of l) OTHER.set(w, [...new Set([...(OTHER.get(w) ?? []), ...l.filter(x => x !== w)])]);
const FAR = ['distant', 'distance', 'far', 'away', 'faraway'].map(stem);
const EMPTY = new Set([...STOP, ...'sound sounds noise audio effect sfx play playing hear heard loop looping make makes making like when very really please somewhere up going goes game'.split(' ')]);
// Words that say how a sound is, whatever its file is called: 0 to 1.
const near = (v, a, b) => (v >= a && v <= b ? 1 : 0);
const TRAITS = [
  [/^(?:beep|bleep|bip)/, x => (x.hz && x.hz > 400 ? (x.beat ? 1 : x.s < 1.2 ? 0.7 : 0.4) : 0)], [/^(?:puls|repeat|rhythm|tick)/, x => (x.beat ? 1 : 0)],
  [/^(?:hum|drone|buzz|constant|steady|continuous|even|endless)/, x => (x.steady && x.s > 1 ? 1 : 0)], [/^(?:tone|whine)/, x => (x.hz && x.steady ? 1 : x.hz ? 0.5 : 0)],
  [/^(?:short|quick|brief|click|tap|single)$/, x => near(x.s, 0, 1)], [/^long$/, x => near(x.s, 8, 1e9)],
  [/^(?:high|shrill)$/, x => (x.hz ? near(x.hz, 1500, 1e9) : near(parseInt(x.tint.slice(5), 16) - parseInt(x.tint.slice(0, 3), 16), 0, 1e9))], [/^(?:low|deep|bass|rumbl)/, x => (x.hz ? near(x.hz, 0, 300) : near(parseInt(x.tint.slice(0, 3), 16), 0xddd, 0xfff))],
];
const traitOf = w => TRAITS.find(([re]) => re.test(w))?.[1];
const split = s => s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

function load() {
  if (loaded) return cache;
  loaded = true; from = dataFor('sounds');
  if (!from.build) return null;
  try { cache = open(JSON.parse(fs.readFileSync(from.file, 'utf8'))); } catch { return cache = null; }
  const often = new Map(); cache.count = 0;
  for (const f of cache.files) {
    f.key = `${f.group}/${f.name}`; f.words = [...new Set(split(f.name).map(stem))]; cache.count += f.sounds.length;
    f.inside = new Set(f.sounds.flatMap(s => (s.name ? split(s.name).map(stem) : [])).filter(w => !f.words.includes(w) && !/^\d+$/.test(w)));
    for (const w of f.words) often.set(w, (often.get(w) ?? 0) + 1);
  }
  cache.weight = w => Math.log(1 + cache.files.length / (1 + (often.get(w) ?? 0)));
  return cache;
}
export function soundsSummary() { const x = load(); return x ? { available: true, build: x.build, ...(from.note ? { note: from.note } : {}), files: x.files.length, sounds: x.count } : { available: false, files: 0, sounds: 0, reason: from.note ?? 'the catalogue of sounds cannot be read: node tools/data/index-sounds.mjs makes it again' }; }

const nameOf = (f, s) => f.key + (s.id || s.name ? '/' + (s.name ?? s.id) : '');
const r1 = v => Math.round(v * 10) / 10;
const say = (f, s) => ({ sound: nameOf(f, s), seconds: s.s < 1 ? s.s : r1(s.s), db: s.db, ...(s.hz ? { hz: s.hz } : {}), ...(s.beat ? { every: s.beat } : {}), ...(s.steady ? { steady: true } : {}) });

// How well a word of a file stands for a word that was asked.
function fit(asked, w) {
  if (w === asked) return 1;
  if (OTHER.get(asked)?.includes(w)) return 0.85;
  if (asked.length >= 4 && w.length > asked.length && (w.endsWith(asked) || w.startsWith(asked))) return 0.8;  // gaspump, clattervan
  if (w.length >= 5 && asked.startsWith(w) && asked.length - w.length <= 2) return 0.9;  // creaky, creaks
  if (w.length >= 4 && asked.length > w.length && asked.endsWith(w)) return 0.7;  // a motorboat is a boat
  return 0;
}

// The sounds for some words, by file, best first: { files: [{ file, of, sounds, missing? }], found }.
export function searchSounds(query, { limit = 6, perFile = 4 } = {}) {
  const x = load(); if (!x) return { ...soundsSummary(), files: [], found: 0 };
  const all = [...new Set(split(String(query)))], some = all.filter(w => !EMPTY.has(w)), asked = (some.length ? some : all).map(w => ({ w, s: stem(w), trait: traitOf(stem(w)) }));
  if (!asked.length) return { available: true, files: [], found: 0, reason: 'say what makes the sound: "a dog barking", "gas pump", "toilet flush"' };
  // What sounds is the last word of the first phrase: the siren of "a police siren", the beep of "the beep of a truck". It counts most.
  const phrase = split(String(query).toLowerCase().replace(/(?<=\w\s+(?:\w+\s+)*)(?:of|on|in|at|from|by|with|near|behind|over)\b.*$/, '')), head = asked.findLast(q => phrase.includes(q.w) && !q.trait && !FAR.includes(q.s)) ?? asked.findLast(q => phrase.includes(q.w));
  const weigh = q => x.weight(q.s) * (q === head ? 1.6 : 1), total = asked.reduce((a, q) => a + weigh(q), 0), hits = [];
  for (const f of x.files) {
    let score = 0, named = 0; const missing = [], traits = [], inner = [];
    for (const q of asked) {
      const weight = weigh(q); let best = 0, times = 0;
      for (const w of f.words) { const v = fit(q.s, w); if (v) times++; best = Math.max(best, v); }
      if (times > 1) best = Math.min(1, best + 0.05);
      if (!best) for (const w of f.inside) if (fit(q.s, w)) { best = 0.8; inner.push(q.s); break; }
      if (best) named++;
      if (q.trait) { traits.push(q.trait); if (!best && f.sounds.some(s => q.trait(s) >= 0.7)) best = 0.4; }
      score += weight * best; if (!best) missing.push(q.w);
    }
    if (named) hits.push({ f, score: score / total - f.words.length * 0.004, missing, traits, inner });
  }
  hits.sort((a, b) => b.score - a.score || (a.f.key < b.f.key ? -1 : 1));
  const files = hits.slice(0, limit).map(({ f, score, missing, traits, inner }) => {
    // Within a file: what the words say of its sound first, then neither the shortest nor the faintest.
    const rank = s => traits.reduce((a, t) => a + t(s) * 2, 0) + (s.name && inner.some(w => split(s.name).some(n => fit(w, stem(n)))) ? 2 : 0) + (s.silent ? -9 : 0) + Math.min(1, s.s) * 0.5 + (s.db + 40) / 80;
    return { file: f.key, of: f.sounds.length, fits: Math.round(Math.max(0, score) * 100) / 100, sounds: f.sounds.map(s => [rank(s), s]).sort((a, b) => b[0] - a[0]).slice(0, perFile).map(([, s]) => say(f, s)), ...(missing.length ? { missing } : {}) };
  });
  return { available: true, ...(from.note ? { note: from.note } : {}), found: hits.length, files, ...(files.length ? {} : { reason: 'no file of sounds is called that: try the thing that makes the sound, in one or two words' }) };
}

// A sound or a file of them by its name: { entry, key, id, single, facts } or null. A file alone gives its fullest sound.
export function soundNamed(name) {
  const x = load(); if (!x) return null;
  const t = String(name).trim().toLowerCase().replace(/\\/g, '/'), files = x.files.filter(f => t === f.key.toLowerCase() || t.startsWith(f.key.toLowerCase() + '/'));
  for (const f of files) {
    const rest = t.slice(f.key.length + 1), s = rest ? f.sounds.find(q => q.id === rest || q.name === rest) : [...f.sounds].filter(q => !q.silent).sort((a, b) => b.db + Math.min(3, b.s) * 4 - a.db - Math.min(3, a.s) * 4)[0];
    if (s) return { entry: f.entry, key: f.key, id: s.id, single: f.sounds.length === 1, of: f.sounds.length, facts: say(f, s) };
  }
  return null;
}
export const fileNamed = name => { const x = load(), t = String(name).trim().toLowerCase(), f = x?.files.find(q => q.key.toLowerCase() === t || q.name.toLowerCase() === t); return f ? { file: f.key, of: f.sounds.length, sounds: f.sounds.map(s => say(f, s)) } : null; };

// Others that sound alike, by measurement: colour, pitch, length and beat. It cannot tell what makes a sound.
export function soundsLike(name, { limit = 6 } = {}) {
  const x = load(), me = x && soundNamed(name); if (!me) return null;
  const f0 = x.files.find(f => f.entry === me.entry), a = f0.sounds.find(s => s.id === me.id), oct = (p, q) => Math.min(3, Math.abs(Math.log2(p / q)));
  const far = b => { let d = 0; for (let i = 0; i < 8; i++) d += Math.abs(parseInt(a.tint[i], 16) - parseInt(b.tint[i], 16)); return d / 12 + (a.hz || b.hz ? (a.hz && b.hz ? oct(a.hz, b.hz) * 2 : 2.5) : 0) + (a.beat || b.beat ? (a.beat && b.beat ? oct(a.beat, b.beat) : 2) : 0) + oct(a.s + 0.05, b.s + 0.05) * 0.5; };
  const rows = []; for (const f of x.files) for (const s of f.sounds) if (s !== a && !s.silent) rows.push([far(s), f, s]);
  return rows.sort((p, q) => p[0] - q[0]).slice(0, limit).map(([d, f, s]) => ({ ...say(f, s), apart: Math.round(d * 100) / 100 }));
}
