// Auteur - the game's animation clip dictionaries and the clips in them, searched by name or by everyday words.
// Read from the catalogue tools/data/index-clips.mjs makes (clips_format.mjs says how it is kept). The file is opened on
// the first question, and the word lists are made on the first search by words, so a server that never asks pays nothing.
import fs from "node:fs";
import path from "node:path";
import { dataFor, onBuildChange } from "./build_data.mjs";
import { open, KINDS } from "./clips_format.mjs";
import { OTHER, STOP, LIGHT, stem } from "./clips_words.mjs";

let cache = null, loaded = false, from = null, words = null, named = null;
onBuildChange(() => { cache = words = named = null; loaded = false; });

function loadIndex() {
  if (loaded) return cache;
  loaded = true;
  from = dataFor("clips");
  if (!from.build) return null;
  try { cache = open(JSON.parse(fs.readFileSync(from.file, "utf8"))); } catch { cache = null; }
  return cache;
}

export function clipsIndexSummary() {
  const x = loadIndex();
  if (!x) return { available: false, totalDicts: 0, totalClips: 0 };
  return { available: true, build: x.build, ...(from.note ? { note: from.note } : {}), totalDicts: x.totalDicts, namedDicts: x.names.filter(n => !/^hash_/.test(n)).length, totalClips: x.totalClips };
}

// Both lists of names are sorted, so a name is found without a table of its own.
const find = (list, name) => {
  let a = 0, b = list.length - 1;
  while (a <= b) { const m = (a + b) >> 1; if (list[m] === name) return m; if (list[m] < name) a = m + 1; else b = m - 1; }
  return -1;
};
const LAYER_WORDS = [[/(^|[@_])(additives?|add)([@_]|$)/, "additive"], [/(^|[@_])(uppers?|upperbody)([@_]|$)/, "upper body"]];
const layerOf = (dict, c) => c.layer ?? (c.kind === "person" ? LAYER_WORDS.find(([re]) => re.test(dict))?.[1] ?? null : null);

// What a clip says about itself, with only what is known: a length, that it loops, what it moves when that is not a person.
const say = (dict, c, extra) => {
  const layer = layerOf(dict, c);
  return { clip: c.clip, duration: c.duration, ...(c.loops && { loops: true }), ...(c.kind !== "unknown" && { kind: c.kind }), ...(c.moves && { moves: c.moves }), ...(layer && { layer }), ...extra };
};

// Who else is in the same moment: clips of one dictionary and one length whose names differ only in who they are for.
const ROLE = /^(ped_?\d*[a-z]?|pl|player|jason|lucia|partner|buddy|npc|cop|officer|victim|attacker|driver|passenger|dealer|customer|cashier|bartender|dancer|worker|owner|guard|man|woman|male|female|guy|girl|boss|target|npc|kid|pa|pb)$/;
const stemOfRole = clip => { const t = clip.toLowerCase().replace(/(^|_)ped_?(\d+)/g, "$1ped$2").split("_"); const i = t.findLastIndex(w => ROLE.test(w.replace(/\^?\d*$/, "")) || /^ped\d+/.test(w)); return i < 0 ? null : { key: t.filter((_, k) => k !== i).join("_"), who: t[i] }; };
function partnersIn(clips) {
  const by = new Map(), out = new Map();
  for (const c of clips) {
    if (c.kind !== "person" && c.kind !== "unknown" && c.kind !== "animal") continue;
    const s = stemOfRole(c.clip); if (!s || c.duration == null) continue;
    const k = s.key + "|" + Math.round(c.duration * 10);
    (by.get(k) ?? by.set(k, []).get(k)).push(c.clip);
  }
  for (const g of by.values()) if (g.length > 1 && g.length <= 12) for (const c of g) out.set(c, g.filter(x => x !== c));
  return out;
}

const clipsOf = (x, i) => { const out = []; for (let k = x.starts[i]; k < x.starts[i + 1]; k++) out.push(x.clip(k)); return out; };

// Get exact clips for a dictionary name (upper and lower case are the same).
export function getDictClips(dictName) {
  const x = loadIndex();
  if (!x || !dictName) return null;
  const name = String(dictName).toLowerCase(), i = find(x.names, name);
  if (i < 0) return null;
  const clips = clipsOf(x, i), partners = partnersIn(clips);
  return { dict: name, clips: clips.map(c => say(name, c, partners.has(c.clip) ? { with: partners.get(c.clip) } : null)) };
}

// A dictionary by its name, also when its clips are unknown: "indexed", "absent" (a name known from elsewhere, with no
// file in this build), "not indexed" (named, and this catalogue cannot say) or "unknown".
function namedElsewhere() {
  if (named) return named;
  try { named = JSON.parse(fs.readFileSync(path.join(path.dirname(from.file), "dicts.json"), "utf8")).map(n => String(n).toLowerCase()).sort(); } catch { named = []; }
  return named;
}
export function dictionaryState(dictName) {
  const x = loadIndex(), name = String(dictName || "").trim().toLowerCase();
  if (!x || !name) return "unknown";
  if (find(x.names, name) >= 0) return "indexed";
  if (find(x.absent, name) >= 0) return "absent";
  return !x.complete && find(namedElsewhere(), name) >= 0 ? "not indexed" : "unknown";
}
export const askTheGame = dict => `await anim.dictionary(${JSON.stringify(dict)}, "status")  // value.exists: whether the running game has it`;
const SAYS = {
  absent: "named, but not in this build: the game's files hold no such dictionary",
  "not indexed": "exists by name, its clips are not indexed (node tools/data/index-clips.mjs reads them)",
};
const unlisted = name => { const state = dictionaryState(name); return { dict: name, clipCount: null, clips: [], state, note: SAYS[state], ask: askTheGame(name) }; };

// ---- search by words ----------------------------------------------------------------------------------------------------
const split = s => s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
function wordLists(x) {
  if (words) return words;
  const ids = new Map(), vocab = [];
  const table = names => {
    const starts = new Uint32Array(names.length + 1); let rows = new Uint16Array(names.length * 12), n = 0;
    names.forEach((name, i) => {
      for (const w of split(name)) {
        let id = ids.get(w); if (id === undefined) { ids.set(w, id = vocab.length); vocab.push(w); }
        if (n === rows.length) { const more = new Uint16Array(n * 2); more.set(rows); rows = more; }
        rows[n++] = id;
      }
      starts[i + 1] = n;
    });
    return { starts, rows: rows.slice(0, n) };
  };
  const dicts = table(x.names), clips = table(x.clipNames);
  if (vocab.length > 0xffff) throw Error("too many different words for the clip search");
  const known = new Set(vocab), stems = vocab.map(stem);
  // The game glues a preposition to the noun ("atbar", "onleftside"): that is still the noun.
  const bare = vocab.map(w => { const m = /^(?:at|on|in|with|by)([a-z]{3,})$/.exec(w); return m && known.has(m[1]) ? m[1] : null; });
  return words = { vocab, known, stems, bare, dicts, clips };
}

// How well one word of the game stands for one word that was asked, 0 to 1.
function fit(asked, askedStem, w, wStem, bare, placed) {
  if (w === asked) return placed ? 0.85 : 1;                  // "at a bar" is the place (atbar) before the thing (bar)
  if (wStem === askedStem || bare === asked) return placed === w ? 1 : 0.95;
  if (asked.length >= 4 && w.endsWith(asked)) return 0.95;    // cellphone is a phone, officechair a chair
  if (asked.length >= 3 && w.startsWith(asked)) return w.length - asked.length >= 3 ? 0.55 : 0.45;
  if (asked.length >= 3 && w.includes(asked)) return 0.3;
  return 0;
}

// What a dictionary is for, by the first part of its name: scenes made for a place on the map, for a camera cut or as
// input of the game's own blending are of less use to somebody who looks for something a ped can do.
const PLACE = { ambient: 1, scripted: 0.92, gameplay: 0.85, face: 0.7, cine: 0.7, cin: 0.6, recordings: 0.45 };
const KIND = { person: 1, unknown: 0.85, animal: 0.75, face: 0.6, object: 0.5, camera: 0.3 };
const PASSING = /(^|_)((enter|exit|intro|outro|trans(ition)?|start|stop|blend|react|flinch)s?|to)(_|$)/;

// Dictionaries and clips that have every word asked, best first; `close` holds those that miss some, when none has all.
// Rare words count more than common ones, a name that is mostly the words asked more than one that has them among many,
// and dictionaries that differ only after the last word found take turns with others.
export function searchClips(query, { limit = 30, clipsPerDict = 8 } = {}) {
  const x = loadIndex();
  if (!x) return { available: false, matches: [] };
  const raw = String(query || "").toLowerCase().split(/\s+/).map(w => w.replace(/^[^a-z0-9@_]+|[^a-z0-9@_^]+$/g, "")).filter(Boolean);
  // "at a bar", "on the sofa": the word with its preposition, as the game may have glued them.
  const placed = new Map(), flat = raw.flatMap(split);
  flat.forEach((w, i) => { let k = i - 1; while (/^(a|an|the|his|her|my)$/.test(flat[k])) k--; if (/^(at|on|in|by)$/.test(flat[k])) placed.set(w, flat[k] + w); });
  const literal = raw.filter(w => /[@_]/.test(w));            // a piece of a name, as it is written
  let plain = raw.filter(w => !/[@_]/.test(w)).flatMap(split);
  const telling = plain.filter(w => !STOP.has(w));
  plain = [...new Set(telling.length ? telling : plain)];
  const must = plain.filter(w => !LIGHT.has(w)), light = plain.filter(w => LIGHT.has(w));
  if (!must.length && !literal.length) must.push(...light.splice(0));
  if (!must.length && !literal.length) return { available: true, totalDicts: x.totalDicts, totalClips: x.totalClips, matches: [] };

  const W = wordLists(x), D = x.names.length, C = x.clipNames.length, asked = [...literal, ...must, ...light], N = asked.length;
  const inDict = new Float32Array(D * N), inClip = new Float32Array(C * N), weight = new Float32Array(N);
  asked.forEach((word, q) => {
    let hits = 0;
    if (q < literal.length) {
      x.names.forEach((n, i) => { if (n.includes(word)) { inDict[i * N + q] = 1; hits++; } });
      x.clipNames.forEach((n, i) => { if (n.toLowerCase().includes(word)) inClip[i * N + q] = 1; });
    } else {
      const glued = W.known.has(placed.get(word)) ? placed.get(word) : null;
      const s = stem(word), others = OTHER.get(s) ?? [], quality = new Float32Array(W.vocab.length);
      W.vocab.forEach((w, i) => {
        let best = fit(word, s, w, W.stems[i], W.bare[i], glued);
        if (best < 0.85) for (const o of others) best = Math.max(best, 0.85 * (w === o || W.bare[i] === o ? 1 : o.length >= 5 && w.endsWith(o) ? 0.9 : 0));
        quality[i] = best;
      });
      const mark = (t, out) => { for (let i = 0; i + 1 < t.starts.length; i++) { let best = 0; for (let k = t.starts[i]; k < t.starts[i + 1]; k++) if (quality[t.rows[k]] > best) best = quality[t.rows[k]]; out[i * N + q] = best; } };
      mark(W.dicts, inDict); mark(W.clips, inClip);
      for (let i = 0; i < D; i++) if (inDict[i * N + q] > 0.5) hits++;
    }
    weight[q] = Math.log(1 + D / (1 + hits)) * (q < literal.length + must.length ? 1 : 0.12);
  });
  const needed = literal.length + must.length;
  let total = 0; for (let q = 0; q < N; q++) total += weight[q];

  const full = [], part = [];
  for (let i = 0; i < D; i++) {
    const row = i * N; let some = false;
    for (let q = 0; q < needed && !some; q++) some = inDict[row + q] > 0;
    let best = 0, bestHas = 0, bestSum = 0;
    const first = x.starts[i], last = x.starts[i + 1];
    for (let k = first; k < last; k++) {
      const c = x.nameId(k) * N; let has = 0, sum = 0, own = false;
      for (let q = 0; q < N; q++) { const a = inDict[row + q], b = inClip[c + q], v = a > b ? a : b; if (v > 0 && q < needed) has++; if (a === 0 && b > 0 && q < needed) own = true; sum += v * weight[q]; }
      if (!has) continue;
      const kind = KIND[KINDS[x.kind(k)]], s = sum / total * (own ? Math.max(kind, 0.9) : kind) * (x.loops(k) ? 1 : 0.95);
      if (has > bestHas || (has === bestHas && s > best)) { best = s; bestHas = has; bestSum = sum; }
    }
    if (first === last && some) continue;
    if (!bestHas) continue;
    const name = x.names[i], t0 = W.dicts.starts[i], t1 = W.dicts.starts[i + 1];
    let told = 0; for (let q = 0; q < N; q++) if (inDict[row + q] > 0.5) told++;
    const score = best * (PLACE[name.slice(0, name.indexOf("@"))] ?? 0.75) * (0.7 + 0.3 * Math.min(1, told * 2 / (t1 - t0))) * (/@lod(@|$)/.test(name) ? 0.5 : 1) * (PASSING.test(name.replace(/@/g, "_")) ? 0.88 : 1)
      * (name.includes("@characters@") ? 0.92 : 1);  // made for one character of the story
    if (bestHas === needed) full.push({ i, score }); else if (!full.length && bestSum / total >= 0.2) part.push({ i, score: score * bestHas / needed });
  }

  // The part of a name up to the last word found is what it is about; what follows is a variation of it.
  const about = i => { const parts = x.names[i].split("@"), row = i * N; let at = 0; parts.forEach((p, k) => { const ps = split(p); for (let q = 0; q < needed; q++) if (inDict[row + q] > 0 && (q < literal.length ? p.includes(asked[q]) : ps.some(w => fit(asked[q], stem(asked[q]), w, stem(w), null) > 0.4 || (OTHER.get(stem(asked[q])) ?? []).some(o => w.endsWith(o))))) at = k; }); return parts.slice(0, Math.max(at, 2) + 1).join("@"); };
  const order = rows => {
    rows.sort((a, b) => b.score - a.score || a.i - b.i);
    const seen = new Map(), head = rows.slice(0, Math.max(300, limit * 10));
    for (const r of head) { const k = about(r.i), n = seen.get(k) ?? 0; seen.set(k, n + 1); r.score *= 0.9 ** n; }
    return head.sort((a, b) => b.score - a.score || a.i - b.i).slice(0, limit);
  };
  const show = ({ i }, partial) => {
    const dict = x.names[i], row = i * N, all = clipsOf(x, i), partners = partnersIn(all), hits = [];
    const missing = new Set(asked.slice(0, needed));
    all.forEach((c, k) => {
      const at = x.nameId(x.starts[i] + k) * N; let has = 0, sum = 0, own = 0; const got = [];
      for (let q = 0; q < N; q++) { const a = inDict[row + q], b = inClip[at + q]; if (Math.max(a, b) > 0 && q < needed) { has++; got.push(asked[q]); } if (a === 0 && b > 0 && q < needed) own += b * weight[q]; sum += Math.max(a, b) * weight[q]; }
      if (partial ? !has : has < needed) return;
      for (const g of got) missing.delete(g);
      hits.push({ c, s: (sum + own * 0.5) * (own ? Math.max(KIND[c.kind], 0.9) : KIND[c.kind]) * (c.loops ? 1 : 0.95) * (PASSING.test(c.clip) ? 0.9 : 1) });
    });
    hits.sort((a, b) => b.s - a.s);
    const clips = hits.slice(0, clipsPerDict).map(({ c }) => say(dict, c, partners.has(c.clip) ? { with: partners.get(c.clip).slice(0, 5) } : null));
    return { dict, clipCount: all.length, clips, ...(partial && { missing: [...missing] }) };
  };
  const matches = order(full).map(r => show(r, false));
  const close = matches.length ? [] : order(part).slice(0, Math.min(limit, 8)).map(r => show(r, true));
  // Names without clips that fit are worth saying only when nothing else does.
  const nameless = matches.length || !needed ? [] : (x.complete ? x.absent : namedElsewhere()).filter(n => asked.slice(0, needed).every(w => n.includes(w))).slice(0, 5).map(unlisted);
  return { available: true, query, returned: matches.length, found: full.length, matches, ...(close.length && { close }), ...(nameless.length && { nameless }) };
}

// The whole answer of anim.clips and of find(kind "clip"): a dictionary by its exact name, else a search by words.
export function askClips(queryOrDict, { limit = 20, clipsPerDict = 12 } = {}) {
  const summary = clipsIndexSummary();
  if (!summary.available) return { available: false, dicts: [], reason: "the clip catalogue (mcp/knowledge/data/clips-<build>.json) is not on this machine yet: node tools/data/index-clips.mjs reads it out of the game's files" };
  const q = String(queryOrDict ?? "").trim();
  if (!q) return { available: true, ...summary, dicts: [] };
  const exact = getDictClips(q);
  if (exact) return { available: true, query: q, exact: true, dicts: [{ dict: exact.dict, clipCount: exact.clips.length, clips: exact.clips.slice(0, Math.max(clipsPerDict, 200)) }] };
  const state = dictionaryState(q);
  if (state !== "unknown") { const u = unlisted(q.toLowerCase()); return { available: true, query: q, exact: true, dicts: [], named: [u], reason: `${u.dict}: ${u.note}. Ask the running game: ${u.ask}` }; }
  const r = searchClips(q, { limit, clipsPerDict }), dicts = r.matches.map(({ dict, clipCount, clips }) => ({ dict, clipCount, clips }));
  if (dicts.length) return { available: true, query: q, dicts, ...(r.found > dicts.length && { found: r.found }) };
  const whole = /^[a-z0-9_^+.-]+(@[a-z0-9_^+.-]+)+$/i.test(q);
  return { available: true, query: q, dicts, ...(r.close && { close: r.close }), ...(r.nameless && { named: r.nameless }),
    reason: r.nameless ? `only dictionaries without clips here have that name: ${r.nameless[0].dict} is ${r.nameless[0].note}. Ask the running game: ${r.nameless[0].ask}`
      : whole ? `no dictionary has that name in the files of build ${summary.build}. Ask the running game: ${askTheGame(q)}`
      : "no dictionary or clip has all of those words" + (r.close ? ": close has those that fit most of them, with the words each one misses" : ": try fewer, or a part of the name") };
}
