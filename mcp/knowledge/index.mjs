// The knowledge base at run time: everything known about the game as records of a kind, one search over all of it,
// one filter over any of it, a schema that says what can be asked, and orientation: a goal in plain words in, the
// calls, facts, limits and written examples for it out.
//
// Kinds: vehicle, weapon, weapontype, place, interior, area, ped, clothing, animation, object, building, feature, blip, radio, weather
// (placement: every placement of a building or prop in the map, read from data/instances.bin when asked for)
// (things of the game, built by build.mjs into data/facts.json); api (the language, lang/api.mjs); native (the
// game's script functions, attached by the server); example (the scripts in guide/recipes). Nothing in this file
// names a vehicle, a weapon or a feature.
import { wordsOfThings } from './thing_names.mjs';
import { placeKind, placesOfKind } from './place_words.mjs';
import fs from 'node:fs';
import { planFor, withoutActions } from './intents.mjs';
import { API, operations } from '../lang/api.mjs';
import { sceneRoutes, routeLines, commandEntry } from '../lang/scene-routes.mjs';
import { asksPlanning, planningFor, rankApi, rankedSteps, stem as apiStem, stepsIn } from './api_search.mjs';
import { typeOf } from '../lang/recipe/read.mjs';
import { writeScript } from '../lang/recipe/index.mjs';
import { ruleOf, useCatalogue, isWish } from './everyday.mjs';
import { factsFor, named as behaviorNames, told } from './behavior.mjs';
import { cannot } from './cannot.mjs';
import { keep, keptOf, prepare } from './kept.mjs';
import { absent } from './absent.mjs';
import { waysFor } from './ways.mjs';
import { triggerText } from './triggers.mjs';
import { AREAS, areaOf, isCore, NO_GAME, worksWithoutGame } from '../lang/areas.mjs';
import { areaNames, line } from '../lang/card.mjs';
import { FIELDS, KIND_USE } from './fields.mjs';
import { alone, askedLook, filterOf, fitting, looksOf, notOne, wearsOf } from './look_parts.mjs';
import { norm as normText, localSearch, wikiInfo, wikiPage, wikiSearch } from './wiki.mjs';
// The same as wiki.mjs's norm, faster: plain ASCII (nearly every name, tag and category) skips Unicode
// decomposition, which gives the same result for it, and answers are remembered. A cold help() normalises the
// words of some 60,000 records, most of them the same few hundred categories and tags.
const normed = new Map();
const norm = s => {
  const k = typeof s === 'string' ? s : String(s ?? '');
  let v = normed.get(k);
  if (v !== undefined) return v;
  v = /^[\x00-\x7f]*$/.test(k) ? k.toLowerCase().replace(/[^a-z\d]+/g, ' ').trim() : normText(k);
  if (normed.size < 300000) normed.set(k, v);
  return v;
};
import { bounds, NUMBER } from './constraints.mjs';
import { placements, hasInstances, modelsMatching } from './instances.mjs';
export { wikiPage, wikiSearch, FIELDS, placeKind };

const at = f => new URL(f, import.meta.url);
const json = f => JSON.parse(fs.readFileSync(at(f), 'utf8'));
const THINGS = ['vehicle', 'weapon', 'weapontype', 'place', 'interior', 'area', 'ped', 'clothing', 'animation', 'object', 'building', 'feature', 'blip', 'radio', 'weather'];
const KINDS = [...THINGS, 'api', 'native', 'example', 'placement'];
const groups = Object.fromEntries(KINDS.map(k => [k, []]));
const problems = [];
let loaded = false, built = false, dicts, meta = null, wiki = { mirrored: 0, total: 0, at: null };
let nativesDb = null, trustOf = () => '';

// Words a kind goes by in a request, where the kind's own name is not the word people use.
const KIND_WORDS = {
  vehicle: ['car','ride','wheels'], weapon: ['gun','firearm'], ped: ['person','npc','character','animal','people'],
  place: ['location','spot','where'], interior: ['inside','room'], building: ['tower','skyscraper','facade','structure'], feature: ['runway','pier','helipad','hangar','marina','lighthouse','landmark'], area: ['neighborhood','neighbourhood','district'],
  clothing: ['clothes','outfit','wear','dress'], animation: ['emote','scenario'], radio: ['station','song','music','track'], object: ['prop'],
};
// Grammar and polite requests have no representation in the records.
const STOP = /^(a|an|in|the|of|to|my|me|and|it|with|on|how|do|does|can|i|show|give|please|put|find|what|is|are|let|want|for|all|at|take|that|this|there|some|any|into|from|get|make|have|has|you|be|as|or|which|one|ones|im|its)$/;
const stem = w => (w.length > 3 && w.endsWith('ies') ? w.slice(0, -3) + 'y' : w.length > 3 && /(ches|shes|sses|xes)$/.test(w) ? w.slice(0, -2) : w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);
const words = s => norm(s).split(' ').filter(Boolean);

function attempt(fn) { try { fn(); } catch (e) { problems.push(e.message); } }

export async function ready() {
  if (loaded) return;
  loaded = true;
  attempt(() => {
    const data = json('data/facts.json');
    for (const r of data.records) (groups[r.kind] ??= []).push(r);
    if (data.meta?.models) for (const r of json(data.meta.models).records) (groups[r.kind] ??= []).push(r);
    const called = wordsOfThings();
    for (const r of groups.object ?? []) { const w = called.get(r.name); if (w) r.aliases = [...(r.aliases ?? []), ...w]; }
    for (const r of groups.place) if (!r.pos && Array.isArray(r.coords)) r.pos = r.coords;
    problems.push(...data.problems);
    meta = data.meta || null;
    built = true;
    prepare();
  });
  attempt(() => { wiki = wikiInfo() ?? wiki; });
  for (const a of API) groups.api.push({ ...a, kind: 'api', id: a.name, aliases: a.tags, use: a.example });
  attempt(() => {
    for (const file of fs.readdirSync(at('../guide/recipes/')).filter(f => f.endsWith('.json'))) {
      const r = json('../guide/recipes/' + file);
      groups.example.push({ ...r, kind: 'example', id: file.slice(0, -5), origin: 'written', sources: ['guide/recipes/' + file] });
    }
  });
}

// The natives database and the language's trust in each native, given by the server once the game's build is known.
export function attach({ natives, trust }) {
  nativesDb = natives || nativesDb;
  trustOf = trust || trustOf;
  groups.native = nativesDb ? nativesDb.list.map(n => ({ kind: 'native', id: n.name, name: n.name, namespace: n.ns, n })) : [];
}

export function status() {
  const counts = Object.fromEntries(KINDS.map(k => [k, groups[k].length]));
  return { built, counts: { ...counts, wikiPages: wiki.mirrored }, wiki, gameData: meta && meta.gameData, problems: [...problems] };
}

const singular = k => (k === 'clothes' ? 'clothing' : KINDS.includes(k) ? k : String(k).replace(/s$/, ''));
export function get(kind, id) {
  const key = String(id).toLowerCase();
  const rows = groups[singular(kind)] ?? [];
  return rows.find(r => String(r.id).toLowerCase() === key) ?? rows.find(r => [r.key, r.hash, r.name, r.model, r.gameName].some(v => typeof v === 'string' && v.toLowerCase() === key)) ?? null;
}

// Every name the records of a kind go by: what a misspelt one is held against.
export const isKind = k => KINDS.includes(singular(k));
export const namesOf = kind => (groups[singular(kind)] ?? []).flatMap(r => [r.name, r.model, r.key, r.gameName, ...(r.aliases ?? []), /^0x/i.test(r.id) ? null : r.id].filter(v => typeof v === 'string' && !/^0x/i.test(v)));

// ---- search ---------------------------------------------------------------------------------------------------
const cache = new WeakMap();
const sharedBy = new Map();
function sharedWords(kind) {
  if (sharedBy.has(kind)) return sharedBy.get(kind);
  const counts = new Map();
  for (const r of groups[kind] || []) for (const a of new Set((r.aliases ?? r.tags ?? []).map(norm))) counts.set(a, (counts.get(a) || 0) + 1);
  sharedBy.set(kind, counts);
  return counts;
}
const AGE_WORDS = { AGE_OLD: 'old elderly senior aged', AGE_YOUNG: 'young child kid teen', AGE_ADULT: 'adult' };
const GENDER_WORDS = { female: 'woman women lady female', male: 'man men guy male' };
// Author-facing API families are camel-case namespaces. Match their full
// name as a phrase rather than enabling a single vague component word.
const splitApiWords = s => norm(s.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z])([A-Z][a-z])/g, '$1 $2'));
function apiFamily(name) {
  const base=String(name).split('.',1)[0], phrase=splitApiWords(base);
  return {key:norm(base),phrase,qualified:phrase.includes(' ')};
}
function completeApiFamily(f,q) {
  return f.qualified&&(' '+q+' ').includes(' '+f.phrase+' ');
}
function fields(r) {
  if (cache.has(r)) return cache.get(r);
  const name = norm(r.name), id = norm(r.id), aliases = (r.aliases ?? r.tags ?? []).map(norm);
  // A ped's age group and gender in the words people use for them ("old woman" is AGE_OLD and female).
  const who = r.kind === 'ped' ? [AGE_WORDS[r.ageGroup], GENDER_WORDS[r.gender]].filter(Boolean).join(' ') : '';
  const all = [name, id, ...aliases, norm(r.category), norm(r.district), norm(r.type), norm(r.class), norm(r.make), norm(r.region), norm(r.key), norm(r.hash), who, r.kind === 'feature' ? norm(r.featureType) : ''].join(' ');
  // An interior's room names count as its description: "security" finds the terminal whose room is room_security_1.
  const text = r.kind === 'api' || r.kind === 'example' ? ' ' + norm(r.summary) : r.description ? ' ' + norm(r.description) : r.kind === 'interior' && r.rooms ? ' ' + norm(r.rooms.join(' ')) : '';
  // A word many things of the kind share (a category, a district, a class) says which group a thing is in; it is
  // not another name for it. Only a word few of them carry counts as a name ("rpg", "private jet").
  const shared = sharedWords(r.kind);
  const api=r.kind==='api'?{family:apiFamily(r.name),call:splitApiWords(r.name)}:null;
  const entry = { name, id, aliases: aliases.filter(a => (shared.get(a) || 0) <= 12), all: ' ' + all, description: text, api, named: ' ' + name, whole: ' ' + all + text };
  cache.set(r, entry);
  return entry;
}
// A word matches when a token starts with it, or with its singular.
const starts = new WeakMap();  // of the words of a question: they are looked for in thousands of records
const hasAll = (hay, ws) => {
  let of = starts.get(ws);
  if (!of) starts.set(ws, of = ws.map(w => [' ' + w, stem(w) === w ? null : ' ' + stem(w)]));
  for (const [w, one] of of) if (!hay.includes(w) && !(one && hay.includes(one))) return false;
  return true;
};
// The records of a large kind that score() can give a nonzero score: those with, for every word, a token that starts
// with it or its singular (what hasAll tests), and those named by the query's initials. Built once per kind from the
// same fields() text, so it finds exactly what a scan would; a scan of 24,000 objects per query is what it saves.
const tokenIndex = new Map();
// Natives, calls and recipes are not of this folder; the others are kept (kept.mjs).
const KEPT = new Set(THINGS);
function* indexing(kind) {
  const keeps = built && KEPT.has(kind), had = keeps && keptOf('index-' + kind);
  if (had) { tokenIndex.set(kind, had); return; }
  const rows = groups[kind] || [], post = new Map();
  for (let i = 0; i < rows.length; i++) {
    const f = fields(rows[i]);
    // A call's name is read in its parts too ("reviewRelay" as "review relay"), as score() does.
    for (const t of new Set((f.all + f.description + (f.api ? ' ' + f.api.call : '')).split(' '))) if (t) (post.get(t) || post.set(t, []).get(t)).push(i);
    if (i % 1500 === 1499) yield;
  }
  const made = { post, tokens: [...post.keys()].sort() };
  tokenIndex.set(kind, keeps ? keep('index-' + kind, made) : made);
}
const INDEXED_FROM = 150;  // fewer records than this are looked through as they are
const underWay = new Map();
function indexOf(kind) {
  if (!tokenIndex.has(kind)) for (const step of underWay.get(kind) ?? indexing(kind)) void step;
  return tokenIndex.get(kind);
}
// Everything a first question has to build, in steps of a few milliseconds each: a caller with nothing else to do runs it
// before anybody asks (lang/worker.mjs). A question that comes in between finishes what it needs itself.
export function* warming() {
  for (const kind of KINDS) {
    if (tokenIndex.has(kind) || (groups[kind] || []).length < INDEXED_FROM || kind === 'native') continue;
    const work = indexing(kind);
    underWay.set(kind, work);
    yield* work;
    underWay.delete(kind);
  }
  yield nativesDb?.index?.();
  yield rankApi('warm up');
  yield orient('drive a car to the beach');
}
function candidates(kind, ws, acr) {
  const rows = groups[kind] || [];
  if (rows.length < INDEXED_FROM) return rows;
  const ix = indexOf(kind);
  const withPrefix = p => {
    const out = new Set();
    let lo = 0, hi = ix.tokens.length;
    while (lo < hi) { const m = (lo + hi) >> 1; ix.tokens[m] < p ? (lo = m + 1) : (hi = m); }
    for (let i = lo; i < ix.tokens.length && ix.tokens[i].startsWith(p); i++) for (const n of ix.post.get(ix.tokens[i])) out.add(n);
    return out;
  };
  let hits = null;
  for (const w of ws) {
    const set = withPrefix(w);
    if (stem(w) !== w) for (const n of withPrefix(stem(w))) set.add(n);
    hits = hits ? new Set([...hits].filter(n => set.has(n))) : set;
    if (!hits.size) break;
  }
  const out = new Set(hits);
  if (acr) for (const n of ix.post.get(acr) || []) out.add(n);
  return [...out].sort((a, b) => a - b).map(i => rows[i]);
}
// acr: the initials of a query of three words or more: "vice city international airport" is the place named VCIA.
// Things a call of the language acts on directly: a hit on one of them ranks above a recipe or a reference entry.
const ACTED_ON = ['vehicle', 'ped', 'weapon', 'clothing', 'place', 'animation'];
function score(r, q, ws, acr, apiOnly=false) {
  const f = fields(r);
  let n = f.name === q ? 150 : f.id === q ? 148 : acr && f.name === acr ? 140 : f.aliases.includes(q) ? 135 :
    !hasAll(f.whole, ws) ? 0 : hasAll(f.named, ws) ? 105 : hasAll(f.all, ws) ? 80 : 25;
  if (apiOnly&&f.api) {
    const {call,family}=f.api;
    if(call===q)n=Math.max(n,145);
    else if(completeApiFamily(family,q)&&hasAll(f.all+' '+call+f.description,ws))n=Math.max(n,family.phrase===q?138:118);
  }
  if (!n) return 0;
  if (r.kind === 'api' || r.kind === 'example') n -= 20;
  else if (ACTED_ON.includes(r.kind)) n += 10;
  if (r.kind === 'clothing' || r.kind === 'weapontype' || r.kind === 'area' || r.kind === 'interior') n -= 12;
  if (r.kind === 'object' || r.kind === 'building') n -= 40;  // 26,000 props and the map's pieces: found when asked for, never ahead of a vehicle or a place
  if (r.kind === 'area' && r.areaKind === 'street') n -= 20;
  if (r.kind === 'example' && f.aliases.includes(q)) n += 8;
  if (r.kind === 'api' && f.aliases.includes(q + 's')) n += 65;
  return n;
}
function summaryOf(r) {
  if (r.summary) return r.summary;
  const F = FIELDS[r.kind] || {};
  const figs = Object.keys(F).filter(k => typeof r[k] === 'number' && F[k].unit).slice(0, 5).map(k => `${k} ${r[k]}${F[k].unit.length < 6 ? ' ' + F[k].unit : ''}`);
  return [r.category, r.class && r.class !== r.category ? r.class : null, r.make, r.district || r.region, ...figs, r.description, r.wiki?.description, r.wiki?.cabin].filter(Boolean).join(' · ');
}
function useOf(r) {
  if (r.use) return r.use;
  if (KIND_USE[r.kind] && (r.pos || ['vehicle', 'ped', 'weapon', 'clothing', 'radio', 'weather', 'object', 'building', 'feature'].includes(r.kind))) return KIND_USE[r.kind](r);
  if (r.kind === 'animation' && r.hash) return `await me.scenario(${JSON.stringify(r.hash)}, { atPosition: true })  // any Ped: ped.scenario(...)`;
  if (r.kind === 'native') return `await native.${r.name}(${r.n.params.join(', ')})`;
  return undefined;
}
function hit(r, s) {
  const { kind, id, name, aliases = [], wikiTitle } = r;
  return { kind, id, name, aliases, summary: summaryOf(r), score: s, wikiTitle, use: useOf(r),
    ...(kind === 'animation' ? { mechanism: 'scenario', playable: true, ...(r.hash ? { hash: r.hash } : {}) } : {}) };
}
function nativeHits(q, limit) {
  if (!nativesDb) return [];
  const asked = q.split(' ');
  return nativesDb.look(q, { limit }).map(({ item: n, missing }, i) => ({ ...(missing.length ? { partial: true, matched: asked.filter(w => !missing.includes(w)), missing } : {}), kind: 'native', id: n.name, name: n.name, aliases: n.also || [], summary: `${nativesDb.signature(n)}${n.desc ? ' — ' + n.desc : ''}`, trust: trustOf(n.name), score: 60 - i, use: `await native.${n.name}(${n.params.map((t, k) => (n.pnames && n.pnames[k]) || t).join(', ')})` }));
}

// With no explicit family, equally ranked related methods should not fill
// every result slot. Diversify ties only: no weaker category outranks a
// stronger result, and a named family keeps its normal method order.
const CLEAR = 24;  // a call that fits a wish at least this well (rankApi) is an answer to it
function rankApiTies(rows,q) {
  if(rows.some(h=>completeApiFamily(apiFamily(h.name),q)))return rows;
  const result=[];
  for(let i=0;i<rows.length;){
    const families=new Map(),rank=rows[i].score;
    while(i<rows.length&&rows[i].score===rank){
      const h=rows[i++],key=apiFamily(h.name).key;
      if(!families.has(key))families.set(key,[]);
      families.get(key).push(h);
    }
    const peers=[...families.values()];
    for(let offset=0;peers.some(p=>offset<p.length);offset++)for(const p of peers)if(offset<p.length)result.push(p[offset]);
  }
  return result;
}
export function search(query, { kinds: only, limit = 10, game = 'VI', relax = false, pages = true } = {}) {
  const q = norm(query).replace(/^(?:give me (?:an? )?|(?:the )?(?:best|fastest|biggest) |spawn (?:an? )?)/, '');
  if (!q || limit <= 0) return [];
  const ws = q.split(' '), results = [];
  const acr = ws.length >= 3 ? ws.map(w => w[0]).join('') : null;
  const selected = only ? [only].flat().map(singular) : [...KINDS.filter(k => k !== 'native'), 'wiki'];
  const apiOnly=selected.length===1&&selected[0]==='api';
  // A planning tool that only mentions the words, or has the one word asked among its tags, stands behind the calls that act
  // on the game, unless planning is asked for. One whose name and tags hold all of several words is meant.
  const behind = selected.includes('api') && !asksPlanning(query) ? r => r.kind === 'api' && !r.dynamic && !isCore(r.name) : () => false;
  for (const k of selected) {
    if (k === 'native') { results.push(...nativeHits(q, limit)); continue; }
    for (const r of candidates(k, ws, acr)) {
      const s = score(r, q, ws, acr, apiOnly);
      if (s) results.push(hit(r, s < (ws.length > 1 ? 50 : 80) && behind(r) ? s / 100 : s));
    }
  }
  // A full question about an API ("is it visible from the camera") may have no literal
  // match. Require every content word; never loosen asset, model or other catalogue lookups.
  if (!results.length && selected.length === 1 && selected[0] === 'api') {
    const content = ws.filter(w => !STOP.test(w));
    if (content.length && content.length < ws.length) {
      const hits = search(content.join(' '), { kinds: 'api', limit });
      if (hits.length) return hits;
    }
  }
  if (pages && selected.includes('wiki') && wiki.mirrored) {
    const related = new Map(results.filter(h => h.wikiTitle && h.score >= 135).map(h => [h.wikiTitle, h]));
    const pages = localSearch(q, { limit, game });
    for (const [title, h] of [...related].slice(0, 3)) if (!pages.some(p => p.title === title)) pages.unshift({ title, snippet: h.summary, games: [] });
    for (const w of pages) {
      results.push({ kind: 'wiki', id: w.title, name: w.title, wikiTitle: w.title, aliases: [], get summary() { return w.snippet; },
        score: related.has(w.title) ? 124 : norm(w.title) === q ? 121 : w.games.includes(game) ? 68 : 33, use: 'await wiki.page(' + JSON.stringify(w.title) + ')' });
    }
  }
  if (selected.includes('animation') && (only || /anim|scene|clip|dict/.test(q)) && built) {
    dicts ??= fs.existsSync(at('data/dicts.json')) ? json('data/dicts.json') : [];
    const terms = ws.filter(w => !['animation', 'dict', 'clip'].includes(w));
    if (terms.length) for (const name of dicts) {
      const tokens = ' ' + norm(name);
      // A dictionary is an asset that holds clips. It is never offered as something a ped can be told to play.
      if (terms.every(t => tokens.includes(' ' + t))) results.push({ kind: 'animation', mechanism: 'dictionary', playable: false, id: name, name, summary: 'Dictionary of animation clips from the game\'s files: an asset, NOT a playable scenario. anim.clips(name) lists its clips', use: 'await anim.clips(' + JSON.stringify(name) + ')', aliases: [], score: 30 });
      if (results.length >= limit + 100) break;
    }
  }
  // Every word of the query had to fit one record. When nothing of the game's own did ("scootmobile mobility
  // scooter": one word nobody knows), the words are tried apart: a record that fits some of them is a better answer
  // than none, ranked by how many it fits and said as partial.
  if (relax && !apiOnly && ws.length > 1 && !results.some(h => h.kind !== 'wiki')) {
    const by = new Map();
    // All words but one first ("VCIA terminal" of "VCIA terminal departures"), then each word alone.
    const kept = [...new Set(ws.filter(x => x.length >= 3 && !STOP.test(x)))];
    const tries = [...(kept.length >= 3 ? kept.map((_, i) => kept.filter((__, j) => j !== i)) : []), ...kept.map(w => [w])];
    for (const part of tries) {
      const w = part.join(' ');
      for (const h of search(w, { kinds: only, limit: Math.max(limit, 8), game, relax: false })) {
        if (h.kind === 'wiki') continue;
        const key = h.kind + ' ' + h.id;
        const have = by.get(key);
        if (have) { for (const x of part) if (!have.words.includes(x)) have.words.push(x); have.score = Math.max(have.score, h.score); }
        else by.set(key, { ...h, words: [...part] });
      }
    }
    for (const h of by.values()) results.push({ ...h, partial: true, matched: h.words, score: Math.round(h.score * 0.5) + h.words.length * 30, words: undefined });
  }
  if (relax && selected.includes('ped')) results.push(...lookHits(query, only !== undefined, limit));
  // A wish ("make a chair bigger") is no name of anything: the calls that do it stand before pages that have its words somewhere in their text.
  if (relax && !only && pages && ws.length > 2 && isWish(query)) for (const x of rankApi(query, { limit: 3, min: CLEAR })) {
    const r = x.core && !x.behind && groups.api.find(a => a.id === x.a.name), had = r && results.find(h => h.kind === 'api' && h.id === r.id), s = Math.round(100 + Math.min(14, x.score / 4));
    if (had) { if (had.score < s) Object.assign(had, { score: s, partial: undefined }); } else if (r) results.push(hit(r, s));
  }
  const ranked=results.sort((a,b)=>b.score-a.score);
  if(!apiOnly)return ranked.slice(0,limit);
  // Exact and whole-phrase matches first; a request in ordinary words is answered by the calls whose words fit it.
  const list=rankApiTies(ranked,q);
  if(list.length>=limit||!relax)return list.slice(0,limit);
  const late=list.filter(h=>h.score<1),first=list.filter(h=>h.score>=1);
  const have=new Set(first.map(h=>h.id));
  for(const x of rankApi(query,{limit}))if(!have.has(x.a.name)&&first.length<limit){
    const r=groups.api.find(a=>a.id===x.a.name);
    if(r){first.push({...hit(r,Math.min(60,Math.round(x.score))),partial:true,matched:x.words});have.add(r.id);}
  }
  const rest=late.filter(h=>!have.has(h.id));
  // In a list with room, the last place is kept for a planning tool that the words name: it can still be found by them.
  const tool=limit<8?null:planningFor(query,1)[0],r=tool&&!have.has(tool.name)&&groups.api.find(a=>a.id===tool.name);
  if(r){const w=rankApi(query,{limit:400,min:1}).find(x=>x.a===tool);return [...first,...rest.filter(h=>h.id!==r.id)].slice(0,limit-1).concat({...hit(r,1),partial:true,matched:w.words});}
  return [...first,...rest].slice(0,limit);
}

// "a woman with a hat and a tie", "which character has a look without glasses": the characters with such a Look, and which.
// "man" and "woman" are the record's gender, not words to look for in its text.
const sex = w => (/^(?:man|men|male|males|guy|guys|boy|boys|gentleman|gentlemen)$/.test(w) ? 'male' : /^(?:woman|women|female|females|lady|ladies|girl|girls)$/.test(w) ? 'female' : null);
function wearers(query, pedsOnly) {
  const ask = askedLook(query, pedsOnly);
  if (!ask) return null;
  const all = filterOf(ask), f = all.none ? all.nearest : all, said = norm(ask.rest).split(' '), gender = said.map(sex).find(Boolean);
  const rest = said.filter(w => w && !sex(w) && !STOP.test(w) && !/^(?:which|who|character|characters|people|person|ped|peds|somebody|someone|look|looks|outfit|outfits|model|models|one|there)$/.test(w));
  const pool = rest.length ? candidates('ped', rest, null).filter(r => score(r, rest.join(' '), rest)) : groups.ped, out = [];
  for (const r of pool) {
    if (gender && r.gender !== gender) continue;
    const x = fitting(r.model || r.id, f);
    if (x.hits.length) out.push({ share: x.share, r, x });
  }
  return { ask, all, found: out.sort((a, b) => b.share - a.share) };
}
function lookHits(query, pedsOnly, limit) {
  const w = wearers(query, pedsOnly);
  if (!w) return [];
  const { ask, all } = w;
  const say = JSON.stringify({ ...(ask.has.length && { has: ask.has }), ...(ask.lacks.length && { lacks: ask.lacks }) });
  return w.found.slice(0, limit).map(({ share, r, x }) => ({ ...hit(r, 240 + share),
    summary: `${all.none ? `${notOne(all)} ${x.hits.length} of its ${x.of} Looks have that` : `${x.hits.length} of its ${x.of} Looks fit ${say}`}, e.g. Look ${x.hits[0]}: ${Object.values(wearsOf(looksOf(r.model || r.id)[x.hits[0]])).join(', ')}`, looks: x.hits,
    use: `const p = await spawn.ped(${JSON.stringify(r.model || r.id)}); await p.wearLook(${x.hits[0]});  // all: await looks.find(${say})` }));
}

// The same question when nobody has such a Look: said, with how many have each piece. null when it is no such question.
export function noSuchLook(query, pedsOnly = false) {
  const ask = askedLook(query, pedsOnly);
  if (!ask || lookHits(query, pedsOnly, 1).length) return null;
  const f = filterOf(ask);
  return `By the game's files no character that fits "${query}" has a Look like that (${Object.entries(f.meant).map(([w, m]) => `${w}: ${m}`).join('; ')}). Models with a Look that has each alone: ${Object.entries(alone(ask)).map(([w, n]) => `${w} ${n}`).join(', ')}.`;
}

// Placed models without a record of their own (most pieces of buildings) whose name holds the words.
export const placedNamed = (query, limit = 4) => (hasInstances() ? modelsMatching(words(query).map(stem), limit) : []);

// ---- one filter over any kind ---------------------------------------------------------------------------------
const lc = v => String(v ?? '').toLowerCase();
function records(kind, f) {
  const { query, near, within, sort, limit, trust, minSeats, ...where } = f;
  if (minSeats != null) where.seats = ['>=', minSeats];
  if (kind === 'weapon' && where.type) { where.tag = where.type; delete where.type; }
  const q = norm(f.query), ws = q.split(' ');
  if (kind === 'native') {
    const list = q ? (nativesDb ? nativesDb.search(q, f.limit ?? 50) : []) : nativesDb ? nativesDb.list : [];
    return list.map(n => ({ kind: 'native', id: n.name, name: n.name, namespace: n.ns, signature: nativesDb.signature(n), trust: trustOf(n.name), params: n.params, returns: n.ret, ...(n.desc ? { description: n.desc } : {}) }))
      .filter(r => holds(r, where) && (!f.trust || lc(r.trust).includes(lc(f.trust))));
  }
  if (kind === 'placement') return placementRows(f, where, q);
  // facts.peds("a woman in a long red coat"): by what the Looks consist of; what nobody wears is said in missing.
  const worn = kind === 'ped' && q ? wearers(f.query, true) : null;
  if (worn) return select(kind, { where, near, within, sort, limit, source: worn.found.map(({ r, x }) => ({ ...r, fittingLooks: x.hits, fittingOf: x.of, fittingShare: x.share, ...(worn.all.none && { missing: worn.all.none.flatMap(n => n.missing), nearest: notOne(worn.all) }) })) }).rows;
  // "gun shop" is a kind of place, not a name: every one of that kind, also those that only the venues know.
  const sorted = kind === 'place' && q ? placeKind(f.query) : null;
  if (sorted) { const of = placesOfKind(sorted, groups.place); if (of.length) return select(kind, { where, near, within, sort, limit, source: of }).rows; }
  const source = q ? candidates(kind, ws, null).map(r => [r,score(r,q,ws)]).filter(x=>x[1]>0).sort((a,b)=>b[1]-a[1]).map(x=>x[0]) : groups[kind];
  return select(kind, { where, near, within, sort, limit, source }).rows;
}
// Placements are not records in memory (1.7 million of them): the models asked for (model, models, or the buildings
// and props a query names) and the cells around a point are read from data/instances.bin, then filtered as any kind.
function placementRows(f, where, q) {
  const { model, models, interior, room, ...rest } = where;
  let names = model ? [].concat(model) : models ? [].concat(models) : null;
  if (!names && q) names = [...new Set([...search(q, { kinds: ['building', 'object'], limit: 40 }).map(h => (get(h.kind, h.id) || {}).model).filter(Boolean),
    ...modelsMatching(q.split(' ').map(stem))])];
  if (names && !names.length) return [];
  const within = f.within ?? (names ? undefined : 500);
  // The filters and the count come after this: rows are cut here only when nothing else can still drop one, and the limit is known.
  const rows = placements({ models: names, near: f.near, within, limit: Object.keys(rest).length || f.sort ? 0 : f.limit ?? 0, interior, room });
  return select('placement', { where: rest, near: f.near, within, sort: f.sort, limit: f.limit, source: rows }).rows;
}
export const all = (kind, f = {}) => (groups[singular(kind)] ? records(singular(kind), f) : []);

// Does a record satisfy a "where"? The one place this is decided: facts.query() in a script and the answers help
// shows both come through here, so what help says a query returns is what running it returns.
// { field: value } (text compares without case or punctuation; a list field holds when it has the value; "tag" looks
// in the record's tags), or { field: [op, value] } with >, >=, <, <=, ==, !=, "in", "has".
const same = (a, b) => (typeof a === 'string' || typeof b === 'string' ? norm(a) === norm(b) : a === b);
export function holds(r, where) {
  return Object.entries(where).every(([f, v]) => {
    const have = f === 'tag' ? r.tags : r[f];
    if (Array.isArray(v) && v.length === 2 && ['>', '>=', '<', '<=', '==', '!=', 'in', 'has', 'between'].includes(v[0])) {
      const [op, x] = v;
      if (op === 'between') return have != null && have >= x[0] && have <= x[1];
      if (op === 'in') return [].concat(x).some(y => (Array.isArray(have) ? have.some(h => same(h, y)) : same(have ?? '', y)));
      if (op === 'has') return lc(Array.isArray(have) ? have.join(' ') : have ?? '').includes(lc(x));
      if (op === '!=') return Array.isArray(have) ? !have.some(h => same(h, x)) : !same(have ?? '', x);
      if (have === null || have === undefined) return false;
      if (op === '==') return Array.isArray(have) ? have.some(h => same(h, x)) : same(have, x);
      return op === '>' ? have > x : op === '>=' ? have >= x : op === '<' ? have < x : have <= x;
    }
    if (Array.isArray(have)) return have.some(h => same(h, v));
    if (typeof v === 'string') return same(have ?? '', v) || (f === 'name' && lc(have ?? '').includes(lc(v)));
    return have === v;
  });
}
// The records with a value in a field, by that value: a goal is read as a few such questions, each of which else looked
// through every record of its kind. Only finds which ones to look at; holds() decides.
const byValue = new WeakMap();
function withValue(rows, f, v) {
  let of = byValue.get(rows);
  if (!of || of.count !== rows.length) byValue.set(rows, of = { count: rows.length, fields: new Map() });
  let at = of.fields.get(f);
  if (!at) {
    of.fields.set(f, at = new Map());
    for (const r of rows) {
      const have = f === 'tag' ? r.tags : r[f];
      for (const k of new Set(Array.isArray(have) ? have.map(x => norm(x)) : [norm(have)])) if (at.has(k)) at.get(k).push(r); else at.set(k, [r]);
    }
  }
  return at.get(norm(v)) ?? [];
}
// The records of a kind that satisfy a where, nearest first when asked, ordered, counted: { rows, matched, ranked }.
export function select(kind, { where = {}, near, within, sort, limit, source, group } = {}) {
  let rows = source || groups[singular(kind)] || [];
  // Not a name, which a part of it finds too, and not what the running game tells and changes.
  const plain = !source && Object.keys(where).find(f => typeof where[f] === 'string' && f !== 'name' && !FIELDS[singular(kind)]?.[f]?.live);
  rows = (plain ? withValue(rows, plain, where[plain]) : rows).filter(r => holds(r, where));
  if (near) {
    rows = rows.filter(r => typeof r.x === 'number').map(r => ({ ...r, distanceM: Math.round(Math.hypot(r.x - near[0], r.y - near[1])) }))
      .filter(r => r.distanceM <= (within ?? Infinity)).sort((a, b) => a.distanceM - b.distanceM);
  }
  const matched = rows.length;
  if (sort) {
    const key = sort.replace(/^-/, '');
    rows = rows.filter(r => r[key] != null).sort((a, b) => (sort.startsWith('-') ? -1 : 1) * (typeof a[key] === 'number' ? a[key] - b[key] : String(a[key]).localeCompare(String(b[key]))));
  }
  if (group) {
    if (rows.length && rows.every(r => r[group] == null)) throw new Error(`facts.count: no ${kind} has a field "${group}". They have ${[...new Set(rows.slice(0, 50).flatMap(r => Object.keys(r)))].slice(0, 30).join(', ')}.`);
    const counts = new Map();
    for (const r of rows) for (const v of [].concat(r[group] ?? '(none)')) {
      const key = String(v);
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    return { rows, matched, ranked: rows.length, groups: Object.fromEntries([...counts].sort((a,b)=>b[1]-a[1])) };
  }
  return { rows: limit ? rows.slice(0, limit) : rows, matched, ranked: rows.length };
}
export const kindNames = () => KINDS.filter(k => groups[k].length || k === 'native' || (k === 'placement' && hasInstances()));

// ---- what can be asked ----------------------------------------------------------------------------------------
// The fields of a kind: how many records have each, its unit and source, and for a field with few distinct values
// (a class, a category) those values with their counts. With no kind: every kind with its size and fields.
const schemas = new Map();
export function schema(kind) {
  if (!kind) return Object.fromEntries(kindNames().map(k => [k, { records: groups[k].length || (k === 'native' && nativesDb ? nativesDb.list.length : 0), fields: Object.keys(schema(k).fields) }]));
  const k = singular(kind);
  if (schemas.has(k) && k !== 'native') return schemas.get(k);
  const rows = groups[k] || [];
  const F = FIELDS[k] || {};
  const seen = new Map();
  for (const r of rows) for (const [f, v] of Object.entries(r)) {
    if (v === null || v === undefined || f === 'kind' || f === 'sources' || f === 'aliases' || f === 'n') continue;
    const s = seen.get(f) || { n: 0, type: Array.isArray(v) ? 'list' : typeof v, values: new Map() };
    s.n++;
    if (typeof v !== 'object' && s.values.size <= 60) s.values.set(v, (s.values.get(v) || 0) + 1);
    seen.set(f, s);
  }
  const fieldsOut = {};
  for (const f of new Set([...Object.keys(F), ...seen.keys()])) {
    const s = seen.get(f), d = F[f] || {};
    if (!s && !d.live && d.from !== 'query') continue;
    const o = { type: s ? s.type : 'number', known: s ? s.n : 0, of: rows.length };
    if (d.unit) o.unit = d.unit;
    if (d.from) o.from = d.from;
    if (d.live) o.live = d.live === 'model' ? 'cached per build. Use measure: true with a single model ID to load it' : 'asked of the running game when a query uses it (one is created for a moment)';
    if (s && s.values.size <= 40 && s.n > s.values.size && (d.facet || s.type === 'boolean' || s.type === 'string') && f !== 'name')
      o.values = Object.fromEntries([...s.values].sort((a, b) => b[1] - a[1]));
    fieldsOut[f] = o;
  }
  const out = { kind: k, ...(["weapon","weapontype"].includes(k) ? { join: "Separate catalogs. No verified one-to-one identifier links shop items to engine definitions. Names and shared ammunition are insufficient." } : {}), records: rows.length, fields: fieldsOut, use: KIND_USE[k] ? KIND_USE[k]({ id: '<id>', name: '<name>' }) : undefined };
  schemas.set(k, out);
  return out;
}

// The named areas a point lies in, smallest first: ["Balsero", "Vice City", "Vice-Dale County", "Leonida"].
export function whereIs(pos) {
  if (!Array.isArray(pos)) return [];
  return groups.area.filter(a => a.bounds && pos[0] >= a.bounds[0] && pos[0] <= a.bounds[2] && pos[1] >= a.bounds[1] && pos[1] <= a.bounds[3] && a.areaKind !== 'country')
    .sort((a, b) => a.sizeM - b.sizeM).map(a => a.name).filter((n, i, l) => l.indexOf(n) === i).slice(0, 4);
}
// The named place nearest a point: { name, distanceM }.
export function nearestPlace(pos) {
  let best = null;
  for (const p of groups.place) {
    if (typeof p.x !== 'number') continue;
    const d = Math.hypot(p.x - pos[0], p.y - pos[1]);
    if (!best || d < best.d) best = { p, d };
  }
  return best ? { name: best.p.name, distanceM: Math.round(best.d) } : null;
}

// ---- a goal read against the data's own vocabulary ------------------------------------------------------------
// Which kinds, which values of their fields, and which "order by" does a goal name? Built from the records
// themselves: a class, a category, a make, a region become words the moment the data has them.
let vocab = null;
// The vocabulary depends only on the records, FIELDS and KIND_WORDS, so it is kept on disk beside facts.json and
// read back while those are unchanged: it is most of the cost of the first help() after a start.
const vocabFile = at('data/vocab-cache.json');
function vocabKey() {
  const st = fs.statSync(at('data/facts.json')), sm = fs.existsSync(at('data/facts-models.json')) ? fs.statSync(at('data/facts-models.json')) : { size: 0, mtimeMs: 0 };
  return [st.size, st.mtimeMs, sm.size, sm.mtimeMs, JSON.stringify(FIELDS).length, JSON.stringify(FIELDS).split('').reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 0), JSON.stringify(KIND_WORDS), THINGS.join()].join('|');
}
function vocabulary() {
  if (vocab) return vocab;
  let key = null;
  try {
    key = vocabKey();
    const c = JSON.parse(fs.readFileSync(vocabFile, 'utf8'));
    if (c.key === key) return (vocab = { facet: new Map(c.facet), order: c.order, kind: new Map(c.kind) });
  } catch { /* none kept yet, or facts.json is missing */ }
  buildVocabulary();
  if (key && built) try { fs.writeFileSync(vocabFile, JSON.stringify({ key, facet: [...vocab.facet], order: vocab.order, kind: [...vocab.kind] })); } catch { /* read-only folder: built again next start */ }
  return vocab;
}
function buildVocabulary() {
  vocab = { facet: new Map(), order: [], kind: new Map() };
  for (const k of THINGS) {
    for (const w of [k, ...(KIND_WORDS[k] || [])]) { const key = stem(norm(w)); if (!vocab.kind.has(key)) vocab.kind.set(key, k); }
    const F = FIELDS[k] || {};
    for (const [f, d] of Object.entries(F)) {
      for (const [word, dir] of d.words || []) vocab.order.push({ kind: k, field: f, word: norm(word), dir });
      if (!d.facet) continue;
      const counts = new Map();
      for (const r of groups[k]) { const v = r[f]; if (typeof v === 'string' && v) counts.set(v, (counts.get(v) || 0) + 1); else if (v === true) counts.set(true, (counts.get(true) || 0) + 1); }
      for (const [v, n] of counts) {
        const key = v === true ? norm(f) : words(v).map(stem).join(' ');
        if (!key || key.length < 3 || STOP.test(key)) continue;
        const list = vocab.facet.get(key) || [];
        list.push({ kind: k, field: f, value: v, count: n });
        vocab.facet.set(key, list);
      }
    }
    // tags are words for a set of records too ("explosive", "private jet")
    const tags = new Map();
    for (const r of groups[k]) for (const t of r.tags || []) tags.set(t, (tags.get(t) || 0) + 1);
    for (const [t, n] of tags) {
      const key = words(t).map(stem).join(' ');
      if (!key || key.length < 3 || n < 1 || vocab.facet.has(key)) continue;
      vocab.facet.set(key, [{ kind: k, field: 'tag', value: t, count: n }]);
    }
  }
  for (const r of groups.area) if (r.areaKind) vocab.kind.set(stem(norm(r.areaKind)), 'area');
  // Words the game's own descriptions use for a group: when most records with one value of a field carry a word
  // (in their name, aliases or description) and few others do, that word means the value. "bike" comes to mean
  // class motorcycle this way, "chopper" a helicopter, from the catalog's texts and nothing written here.
  for (const k of THINGS) {
    const F = FIELDS[k] || {};
    const rows = groups[k];
    if (rows.length < 20) continue;
    const textOf = r => new Set(words([r.name, ...(r.aliases || []), r.description, r.wiki && r.wiki.description, r.subtype].filter(Boolean).join(' ')).filter(w => w.length > 2 && !STOP.test(w)).map(stem));
    const texts = new Map(rows.map(r => [r, textOf(r)]));
    const everywhere = new Map();
    for (const t of texts.values()) for (const w of t) everywhere.set(w, (everywhere.get(w) || 0) + 1);
    for (const [f, d] of Object.entries(F)) {
      if (!d.facet) continue;
      const byValue = new Map();
      for (const r of rows) if (typeof r[f] === 'string' && r[f]) (byValue.get(r[f]) || byValue.set(r[f], []).get(r[f])).push(r);
      for (const [value, members] of byValue) {
        if (members.length < 4) continue;
        const inside = new Map();
        for (const r of members) for (const w of texts.get(r)) inside.set(w, (inside.get(w) || 0) + 1);
        for (const [w, n] of inside) {
          if (n < Math.max(3, members.length * 0.3) || n < everywhere.get(w) * 0.7 || vocab.facet.has(w) || vocab.kind.has(w)) continue;
          vocab.facet.set(w, [{ kind: k, field: f, value, count: members.length, learned: true }]);
        }
      }
    }
  }
  vocab.order.sort((a, b) => b.word.length - a.word.length);
}

// The queries a goal amounts to: [{ kind, where, sort, text, rows }], best first. rows are the answer when the
// figures are on file; a field the running game has to be asked for leaves rows to the query itself.
export function readGoal(goal, { near } = {}) {
  const V = vocabulary();
  // Resolve only the origin phrase. A district in it isn't a filter on the destination.
  const origin = /\b(closest to|nearest to|near|close to|around|from)\s+(?:the\s+)?(.+?)(?=\s+(?:rather than|instead of|with|excluding|under|over)\b|[?.!]|$)/i.exec(goal);
  const gaps = [];
  if (origin && !/^(me|here|my position)$/i.test(origin[2])) {
    const name = norm(origin[2]);
    const places = [...groups.place, ...groups.area, ...groups.interior].filter(r => r.pos);
    const named = places.filter(r => norm(r.name) === name || norm(r.id) === name);
    const exact = named.length ? named : places.filter(r => r.aliases?.some(v => norm(v) === name));
    const hits = exact.length ? exact : places.filter(r => (' '+norm(r.name)+' ').includes(' '+name+' '));
    if (hits.length === 1) near = hits[0].pos;
    else {
      near = undefined;
      gaps.push(origin[0] + (hits.length ? ' (choose among ' + hits.length + ': ' + hits.slice(0,6).map(r=>r.name+' ['+r.id+']').join(', ') + ')' : ' (unknown origin)'));
    }
    goal = goal.replace(origin[0], 'near').replace(/\s+(rather than|instead of) (to )?me\b/i,'');
  }
  const toks = words(goal).filter(w => !STOP.test(w)).map(stem);
  const found = new Map();  // kind -> { where, weight, named: a word of the goal names a value of a field }
  const facets = new Map();   // the goal's words that became part of a query
  // Negation is English syntax, independent of which records are installed.
  const NOT = /^(excluding|exclude|except|without|not|no|non|but)$/;
  const add = (kind, field, value, weight, named) => { const e = found.get(kind) || { where: {}, weight: 0, named: false }; if (field) {
      if (field in e.where && JSON.stringify(e.where[field]) !== JSON.stringify(value)) (e.conflicts ??= []).push(field + ': ' + JSON.stringify([e.where[field],value]));
      e.where[field] = value;
    } e.weight += weight; e.named = e.named || named; found.set(kind, e); };
  for (let n = 3; n >= 1; n--) for (let i = 0; i + n <= toks.length; i++) {
    const key = toks.slice(i, i + n).join(' ');
    let list = V.facet.get(key);
    // "top 2 supercars", "on top of the roof": only "tops" is the clothing.
    if (key === 'top' && !/\btops\b/i.test(goal)) list = undefined;
    // A compound the data has no word for is read by its last part: "motorbike" as "bike", "speedboat" as "boat".
    if (!list && n === 1 && !V.kind.has(key) && key.length >= 7) {
      for (let cut = key.length - 4; cut >= 3 && !list; cut--) { const tail = key.slice(cut); if (V.facet.has(tail) && tail.length >= 4) list = V.facet.get(tail); }
    }
    // "car" is both a word for the kind and a value of a field: as a filter it only counts beside an order or another filter.
    // "excluding motorcycles", "not electric": the value is what the query leaves out.
    const negated = i > 0 && NOT.test(toks[i - 1]);
    if (list) for (const f of list) add(f.kind, f.field, negated ? ['!=', f.value] : f.value, n * 2 + (f.field === 'tag' ? 0 : 1), !(n === 1 && V.kind.has(key)));
    const namedKind = n === 1 && V.kind.get(key);
    for (const k of new Set([...(list || []).map(x => x.kind), namedKind].filter(Boolean))) {
      if (!facets.has(k)) facets.set(k, new Set());
      for (const w of toks.slice(i, i+n)) facets.get(k).add(w);
      if (negated && list?.some(x=>x.kind === k)) facets.get(k).add(toks[i-1]);
    }
    // A named kind outranks the same word used as a category elsewhere.
    if (namedKind) add(namedKind, null, null, 2, false);
  }
  // "the three fastest", "top 10": how many are asked for.

  const numberOf = w => (NUMBER[w] ?? (/^\d{1,2}$/.test(w) ? Number(w) : null));
  const out = [];
  for (const [kind, e] of found) {
    const numeric = bounds(goal, FIELDS[kind] || {});
    const used = new Set(facets.get(kind));
    const rawWords = words(numeric.rest);
    const g = ' ' + rawWords.join(' ') + ' ';
    // "top 3" is a count, not the word for the best-rated.
    const isCount = o => (o.word === 'top' || o.word === 'first') && numberOf(rawWords[rawWords.indexOf(o.word) + 1] ?? '');
    const orders = V.order.filter(o => o.kind === kind && g.includes(' ' + o.word + ' ') && !isCount(o)).map(o => ({ ...o, at: g.indexOf(' ' + o.word + ' ') }))
      .sort((x, y) => x.at - y.at || y.word.length - x.word.length).filter((o, i, l) => l.findIndex(x => x.field === o.field) === i);
    const order = orders.find(o => FIELDS[kind][o.field].from !== 'query') || null;
    const wantsNear = (orders.some(o => FIELDS[kind][o.field].from === 'query') || /\b(near|nearby|around here|close to me)\b/.test(g)) && near && groups[kind].some(r => typeof r.x === 'number');
    if (!order && !wantsNear && !e.named && !gaps.length && !Object.keys(numeric.where).length && !numeric.gaps.length && !/\b(by|per|count|how many|under|over|rather|not|without|\d+)\b/.test(g)) continue;
    const where = { ...e.where, ...numeric.where };
    const sort = order ? (order.dir < 0 ? '-' : '') + order.field : null;
    const also = orders.filter(o => o !== order && FIELDS[kind][o.field].from !== 'query').map(o => o.field);
    // A number right before the order word ("three fastest"), or after "top" / "first", is how many to return.
    let limit = 5, counted = false;
    for (const o of orders) {
      const first = o.word.split(' ')[0], at = rawWords.indexOf(first);
      const before = at > 0 && /^(most|least)$/.test(rawWords[at - 1]) ? at - 1 : at;  // "the 2 most expensive"
      if (before !== at) used.add(rawWords[before]);
      const n = o === orders[0] && before > 0 ? numberOf(rawWords[before - 1]) : null;  // only the first order word carries the count
      if (n) { limit = n; counted = true; used.add(stem(rawWords[before - 1])); }
      for (const w of o.word.split(' ')) used.add(stem(w));
    }
    const top = rawWords.findIndex(w => w === 'top' || w === 'first');
    if (!counted && top >= 0 && numberOf(rawWords[top + 1] ?? '')) { limit = numberOf(rawWords[top + 1]); used.add(stem(rawWords[top + 1])); }
    // A field of the kind named after "by" / "per" is a grouping ("count vehicles by class").
    const byAt = rawWords.findIndex((w, i) => (w === 'by' || w === 'per') && FIELDS[kind][rawWords[i + 1]] && !orders.some(o => o.word.includes(rawWords[i + 1])));
    const group = byAt >= 0 ? rawWords[byAt + 1] : null;
    if (group) used.add(stem(group));
    const opts = { ...(Object.keys(where).length ? { where } : {}), ...(wantsNear ? { near: near.slice(0, 2) } : {}), ...(group ? { group } : { ...(sort ? { sort } : {}), ...(also.length ? { select: [order.field, ...also] } : {}), limit }) };
    const text = `await facts.query(${JSON.stringify(kind)}, ${JSON.stringify(opts)})`;
    // The answer shown is this very query, run by the evaluator a script's facts.query() uses.
    const live = [...Object.keys(where), ...also, order?.field].some(f => FIELDS[kind]?.[f]?.live);
    const got = select(kind, opts);
    const groups2 = got.groups;
    // What the goal says that this query does not: numbers, comparisons, "rather than", another starting point.
    // They are named, never dropped silently: the script has to add them.
    const unread = [...gaps, ...numeric.gaps, ...e.conflicts || []];
    if (group) { used.add(rawWords[byAt]); used.add('count'); used.add('many'); }
    if (counted || top >= 0 && numberOf(rawWords[top+1])) used.add(rawWords[top]);
    if (wantsNear) used.add('near');
    if (!wantsNear && /\b(near|closest|nearest|nearby)\b/.test(g) && !gaps.length) unread.push('distance requires an origin and positions');
    if (rawWords.includes('or')) unread.push('alternative: ' + goal);
    if (group && order) unread.push('ranking within groups: ' + order.word);
    if (also.length) unread.push('secondary ranking: ' + also.join(', '));
    // Keep every unconsumed content word. English glue words have no catalog representation.
    for (const w of rawWords) if (!STOP.test(w) && !used.has(stem(w)) && !used.has(w)) unread.push(w);
    out.push({ kind, where, sort: group ? null : sort, group, groups: groups2, field: !group && order ? order.field : null, also, text, rows: live ? null : got.rows, live: !!live, total: got.matched, limit,
      ranked: got.ranked, unread: [...new Set(unread)], explicit: toks.some(t => V.kind.get(t) === kind), weight: e.weight + (order ? 3 : 0) + (wantsNear ? 2 : 0) + (group ? 2 : 0) });
  }
  return out.sort((a, b) => Number(b.explicit) - Number(a.explicit) || b.weight - a.weight);
}

// A question about one named thing ("what is the top speed of the Emerus", "how much does a Granger weigh"): the record of
// that name and the field asked for, or null. Only a question, or nothing but the name and the field: "make the Emerus
// heavier" asks for a change. The fields' own words are used, and these, for how people ask after a figure.
const ASKED = [
  ['topSpeedKmh', /\bhow (?:fast|quick)\b|\btop speed\b|\bmax(?:imum)? speed\b|\bspeed\b/], ['accel0to60s', /\b(?:0|zero) to 60\b|\baccelerat\w*/],
  ['massKg', /\bhow heavy\b|\bweigh(?:s|t)?\b|\bmass\b/], ['price', /\bhow much (?:is|are|does|do|for)\b(?!.*\bweigh)|\bpric(?:e|es|ed)\b|\bcosts?\b|\bworth\b|\bexpensive\b/], ['sellPrice', /\bsell(?:s|ing)?\b/],
  ['seats', /\bseats?\b|\bhow many (?:people|passengers)\b/], ['seatSlots', /\bseats?\b|\bhow many (?:people|passengers)\b/], ['year', /\b(?:what|which) year\b|\bhow old\b|\bmodel year\b/],
  ['make', /\bwho (?:makes|made|builds|built)\b|\b(?:brand|make|manufacturer)\b/], ['manufacturer', /\bwho (?:makes|made|builds|built)\b|\b(?:brand|manufacturer)\b/], ['class', /\b(?:class|kind|type|sort) of\b|\bwhat class\b/],
  ['caliber', /\bcalib(?:er|re)\b/], ['fireMode', /\bfire mode\b|\bautomatic\b/], ['floorCount', /\bhow many (?:floors|storeys|stories)\b/], ['roomCount', /\bhow many rooms\b/],
  ['lengthM', /\bhow long\b/], ['widthM', /\bhow wide\b/], ['heightM', /\bhow (?:tall|high)\b/],
  ['brakingM', /\bbraking\b/], ['turnRadiusM', /\bturning (?:circle|radius)\b/], ['electric', /\belectric\b/],
];
let byName_ = null;
export function readQuestion(goal) {
  const q = norm(goal), asks = ASKED.filter(([, re]) => re.test(q)).map(([f]) => f);
  if (!asks.length) return null;
  if (!byName_) {
    byName_ = new Map();
    for (const k of ['vehicle', 'weapon', 'place', 'interior']) for (const r of groups[k] || []) for (const n of new Set([norm(r.name), norm(r.id), norm(`${r.make || r.manufacturer || ''} ${r.name}`)])) if (n.length > 2 && !STOP.test(n)) byName_.set(n, [...(byName_.get(n) || []), r]);
  }
  const w = q.split(' ');
  for (let n = Math.min(6, w.length); n >= 1; n--) for (let i = 0; i + n <= w.length; i++) {
    const said = w.slice(i, i + n).join(' ');
    // A word for a whole kind ("the car", "a pistol") names no one thing.
    if (n === 1 && vocabulary().kind.has(stem(said))) continue;
    const named = (byName_.get(said) || byName_.get(said.replace(/s$/, '')) || []).filter((r, k, l) => l.indexOf(r) === k);
    if (!named.length) continue;
    const kind = named[0].kind, rows = named.filter(r => r.kind === kind), fields = asks.filter(f => FIELDS[kind]?.[f] && rows.some(r => r[f] !== undefined && r[f] !== null));
    if (!fields.length) continue;
    const others = [...w.slice(0, i), ...w.slice(i + n)].join(' '), left = ASKED.reduce((s, [, re]) => s.replace(new RegExp(re.source, 'g'), ' '), others).split(' ').filter(x => x && !STOP.test(x) && !/^(?:what|whats|how|which|who|does|do|have|has|got|much|many|can|go|carry|fit|in|tell|me)$/.test(x));
    if (!/^(?:what|whats|how|which|who|is|does|do|can|tell me|do you know)\b/.test(q) && left.length) continue;
    // Seats are known from two sources: one is enough.
    return { kind, rows, fields: fields.filter(f => f !== 'seatSlots' || !fields.includes('seats')), left };
  }
  return null;
}

// The calls that the things named in a goal are used with, where only the game's own records know the word: "dolphins" are
// somebody the game can make. A word counts when a record of that kind has it in its name and it stands there as a thing
// ("a giant duck", "with dolphins"), not as something to do ("duck behind the car").
const MADE_WITH = { ped: 'spawn.ped', vehicle: 'spawn.vehicle', object: 'spawn.model', weapon: 'me.give' };
let nouns = null;
function catalogued() {
  if (nouns) return nouns;
  if (built && (nouns = keptOf('nouns'))) return nouns;
  nouns = new Map();
  for (const kind of Object.keys(MADE_WITH)) for (const r of groups[kind] || []) for (const w of new Set(words([r.name, ...(kind === 'ped' || kind === 'weapon' ? r.aliases || [] : [])].join(' ').replace(/_/g, ' ')))) {
    if (w.length < 4 || /\d/.test(w)) continue;
    const k = stem(w), c = nouns.get(k) || {}; c[kind] = (c[kind] || 0) + 1; nouns.set(k, c);
  }
  return built ? keep('nouns', nouns) : nouns;
}
// A word no list of everyday words has ("cheetah", "wheelbarrow") is the kind of thing the catalogues have most of under it.
const IDEA_OF = { ped: 'person', vehicle: 'vehicle', object: 'thing', weapon: 'weapon' };
useCatalogue(w => {
  if (!built) return null;
  const c = catalogued().get(stem(w));
  if (!c) return null;
  const most = Math.max(...Object.values(c));
  return Object.entries(c).filter(([k, n]) => n * 3 >= most || (k !== 'object' && n * 12 >= most)).map(([k]) => IDEA_OF[k]);
});
export function callsForThings(goal) {
  catalogued();
  const w = words(goal), out = [];
  w.forEach((x, i) => {
    const known = nouns.get(stem(x));
    const asThing = /^(?:an?|some|any|two|three|four|five|ten|many|with|these|those)$/.test(w[i - 1] || '') || (i > 1 && /^(?:an?|some|any|two|three)$/.test(w[i - 2]) && !STOP.test(w[i - 1]));
    if (!known || STOP.test(x) || !asThing) return;
    // A duck is an animal and a toy: every kind that knows the word is offered, unless it is only a stray mention there.
    const most = Math.max(...Object.values(known));
    for (const [kind, n] of Object.entries(known)) if (n * 8 >= most && !out.includes(MADE_WITH[kind])) out.push(MADE_WITH[kind]);
  });
  return out;
}

function overlap(goalToks, text) {
  const t = new Set(words(text).filter(w => !STOP.test(w)).map(stem));
  if (!t.size) return 0;
  let n = 0;
  for (const w of goalToks) if (t.has(w)) n++;
  return n;
}

// ---- orientation ----------------------------------------------------------------------------------------------
// goal: what the user wants, in their words. ctx: { now: one line on the live game, near: [x, y] of the player,
// scripts: what the game's decompiled scripts hold about it ({ hits: [{ script, match, via }] } or { missing }) }.
// Gives { text }: what to call, with what, and what to know first. Every part comes from the records.
//
// The calls that lead come in full, as help("name") prints them: fresh agents looked each one up again otherwise, two or three
// more requests for every goal (tools/check/check-lookups.mjs). The other parts share LIMIT characters, so their order is a
// ranking of what an agent must not miss:
//   1. the game as it is now                    2. the plan: every label the goal carries, with the engine call for each
//   3. the answer itself when the data holds it 4. the things the goal names
//   5. the language's current calls             6. a written recipe
//   7. natives and the wiki, when nothing above covers the goal
const LIMIT = 2450;
// How much of a call's text comes with it, by its place in the list: the first is nearly always the one that is meant.
const TEXT = [1600, 900, 600, 350, 350], TEXT_STEPS = 800;
// What the first call of the plan counts for beside a score of rankApi, where one clear word of a goal gives about ten.
const PLAN_WORTH = 8;
// Whole sentences of a text up to n characters; what is left out is said by the dots.
function sentences(text, n) {
  if (text.length <= n) return text;
  const ends = [...text.slice(0, n).matchAll(/[.;:](?= )/g)], at = ends.at(-1)?.index;
  return (at > n / 3 ? text.slice(0, at + 1) : text.slice(0, n).replace(/\s+\S*$/, '')) + ' ...';
}
const cut = (text, n) => (text.length <= n ? text : text.slice(0, Math.max(0, n - 3)).replace(/\s+\S*$/, '') + '...');

// The things a goal names, by the names the game takes: agents looked up "barrel", "diner" or "white sneakers" one by one.
const NAMED = ['place', 'vehicle', 'ped', 'object', 'weapon', 'radio', 'weather'], NO_NAME = new Set(('car cars truck guy guys man men woman women people person everyone everybody someone friend camera photo picture video clip film shot screen game time day night morning minute second hour street road city town thing stuff way side front back top left right door window light music song sound text line name word story mission money police cop cops star player character jason lucia vice fight ' +
  'height foot feet use eye eyes minute minutes hour hours second seconds day week end long corner list middle bit radio station off hide change shoes shoe clothes hat hats build drive walk run play save start stop keep turn put set make give take show tell let get come back circle row line crowd smoke fire scene ending game tank level half home house room floor roof wall ' +
  'air engine sun sea world fit like clear keys kid chase brother wheels neck drive screen camera song radio music photo picture video shot ammo gun weapon head hand face body look color colour red blue green yellow white black pink big small new old fast slow high low little lot good real whole last next first two three four five six seven eight nine ten').split(' '));
const BEFORE_NOUN = /^(?:an?|the|my|his|her|their|our|your|this|that|these|those|some|any|every|each|one|two|three|four|five|six|seven|eight|nine|ten|dozen|\d+|of|with|like|to|by|near|nearest|as|on|at)$/;
// The part of a model's name that says what it is: "prop_am_barrel_biohazard_01a" is a barrel, "mint_ut_electricbox_corner_01a" no corner.
const headOf = name => norm(name.replace(/^(?:cvar_|prefab_|prop_|mint_|am_|ma_|ut_|ic_|ld_|ext_|int_|cr_|by_)+/, '').replace(/_/g, ' ')).split(' ')[0];
function namesIn(goal) {
  const q = norm(goal), words = q.split(' '), wear = /\b(?:wear|wears|wearing|dress|put on|clothes|outfit|shirt|shoes?|sneakers|jacket|hats?|glasses|sunglasses|trousers|pants|jeans|suit|coat|boots?|hoodie|cap|tie|raincoats?|socks|gloves|mask)\b/.test(q), out = [], none = [], used = new Set();
  const usable = w => w && w.length > 2 && !/^(?:him|her|she|his|them|they|you)$/.test(w) && !STOP.test(w), noun = w => usable(w) && !NO_NAME.has(w) && !NO_NAME.has(stem(w));
  // A noun stands after an article, a number or a word that points, with at most one word between.
  const pointed = i => words.length < 4 || typeOf(words[i]) === 'animal' || BEFORE_NOUN.test(words[i - 1] || '') || (BEFORE_NOUN.test(words[i - 2] || '') && usable(words[i - 1]));
  const phrases = [...words.slice(0, -1).map((w, i) => (usable(w) && !/^(?:drive|give|make|put|have|build|drop|throw|take|play|hold|let)$/.test(w) && usable(words[i + 1]) && (noun(words[i + 1]) || noun(w) && typeOf(words[i + 1])) && pointed(i) ? [w, words[i + 1]] : null)), ...words.map((w, i) => (noun(w) && pointed(i) ? [w] : null))].filter(Boolean);
  for (const p of phrases) {
    if (out.length >= 5) break;
    if (p.some(w => used.has(w))) continue;
    const text = p.join(' '), last = stem(p.at(-1));
    // "to the beach": a place before the people who are called after it.
    const goes = new RegExp(`\\b(?:to|at|on|near|over|from|by) (?:the |my |a )?(?:\\w+ )?${text}\\b`).test(q);
    const hits = [...(goes ? search(text, { kinds: 'place', limit: 40 }) : []), ...search(text, { kinds: wear ? ['clothing', ...NAMED] : NAMED, limit: 12 })].filter(h => {
      if (h.partial || /^(?:unnamed|0x|mint_widget)/i.test(h.name)) return false;
      // A couch is no person of that name, and a boat no trailer for one.
      if (h.kind === 'ped' && /^(?:thing|place|vehicle)$/.test(typeOf(p.at(-1)) ?? '') || h.kind === 'vehicle' && /trailer|dolly/i.test(h.name) && !/trailer|dolly/.test(q)) return false;
      if (h.score >= 145 || p.length > 1 && h.score >= 90 && h.kind !== 'place') return true;
      const own = norm(h.name.replace(/_/g, ' ')).split(' ').map(x => stem(x));
      if (h.kind === 'object') return stem(headOf(h.name)) === stem(p[0]) || stem(headOf(h.name)) === last;
      if (h.kind === 'place') return own.at(-1) === last;
      return h.kind === 'vehicle' ? own.includes(last) || h.score >= 90 && !own.some(x => x.startsWith(last)) && (h.aliases || []).some(a => { const l = norm(a).split(' ').map(x => stem(x)); return l.length <= 2 && l.at(-1) === last; }) : p.every(w => own.includes(stem(w)));
    });
    // What is to be there and is in none of the lists is said too: agents searched for it to be sure.
    if (!hits.length) { if (missing(p, text)) { none.push(text); p.forEach(w => used.add(w)); } continue; }
    const kind = hits[0].kind, same = [...new Map(hits.filter(h => h.kind === kind).map(h => [h.name, h])).values()].slice(0, 3);
    p.forEach(w => used.add(w));
    out.push(`${text}: ${kind} ${same.map(h => JSON.stringify(h.name)).join(', ')}${kind === 'object' ? `  await spawn.model(${JSON.stringify(same[0].name)})` : same[0].use ? '  ' + cut(same[0].use.replace(/\s*\/\/.*$/s, ''), 90) : ''}`);
  }
  if (none.length) out.push(`${none.slice(0, 4).map(x => JSON.stringify(x)).join(', ')}: nothing in the game goes by that name (its models, vehicles, people, places and clothes were searched). Take what comes near, or build it: prefab.build puts props together, mesh.spawn makes a shape`);
  return out;
}
// A thing that is to be made or put somewhere, and that no list of the game has under a name like it.
const LOOKS = /^(?:\w+(?:est|ing)|\d+|huge|big|giant|tiny|small|tall|old|new|nice|low|high|red|blue|green|yellow|pink|black|white|orange|purple|gold|two|three|four|five|six|seven|eight|nine|ten|twelve|twenty|few|more|our|whole|same|bit|son|people|drive)$/;
function missing(p, text) {
  const last = p.at(-1); if (LOOKS.test(last)) return false;
  const thing = typeOf(last) === 'thing' || p.length > 1 && /^(?:stand|castle|cart|machine|rack|booth|stall|balloon)$/.test(last);
  return thing && (p.length < 2 || !LOOKS.test(p[0])) && !search(text, { kinds: [...NAMED, 'clothing', 'animation'], limit: 1, relax: false, pages: false }).some(h => h.score >= 65);
}
// Calls a request needs besides the ones it asks for: what is there already has to be found, and a rule needs a condition.
function helpersFor(goal, rule) {
  const g = norm(goal), out = [];
  if (rule) out.push('cond', 'until', 'events.next');
  if (/\b(?:that|those|this|these|every(?:one|body)?|all|nearest|closest|nearby|around|near me|they|him|her|his|guy|guys|npcs?|pedestrians?|crowd|people|cops|traffic)\b/.test(g)) out.push('world.scan');
  if (/\b(?:lucia|jason)\b/.test(g)) out.unshift('me.switchTo');
  if (/\b(?:i placed|you (?:placed|made|spawned|put)|last thing|from before|earlier|again)\b/.test(g)) out.push('world.find');
  if (/\b(?:film|video|record|clip|movie|trailer|shot)\b/.test(g)) out.push('capture.clip');
  return out.slice(0, 3);
}
// Every call by name, area by area. When the words of a goal lead nowhere, whoever asked picks better from this than any guess at
// the nearest area does ("a baseball bat" shared its letters with doors).
const allNames = given => 'All calls by name. Pick what does it, then help("one, another") prints those in full, or help("people") lists an area with what each does:\n' +
  AREAS.map(([id]) => `  [${id}] ${areaNames(id, given)}`).join('\n');

// The request as one script (lang/recipe): { script, calls, unsure, whole? }, or null when it asks for nothing to be done.
export function recipeOf(goal) {
  const best = new Map(), look = (words, kind) => { const k = kind + ':' + words; if (!best.has(k)) best.set(k, search(words, { kinds: [kind], limit: 1, pages: false })[0] ?? null); return best.get(k); };
  const w = writeScript(goal, { ...rankedSteps(goal), search: look });
  return w && { ...w, open: w.open ?? [] };
}
// How a script is given: what it does, what is left to settle, and that nothing else has to be looked up when nothing is.
function scriptText(w) {
  return `${w.whole ? `Script: the whole request in one description for ${w.whole}` : 'Script for the whole request'} (written from the reference, not run yet)${w.background ? '. It takes long or waits for something: run it with background: true' : ''}:\n` +
    w.script.split('\n').map(l => '    ' + l).join('\n') +
    `\n  Calls in it, in the order of the steps: ${(w.order ?? w.calls).join(', ')}` +
    (w.unsure.length ? '\n  To settle:\n' + w.unsure.map(u => '    - ' + u).join('\n') : '') +
    (w.open.length ? '' : `\n  ${w.unsure.length ? 'Everything else is settled' : 'Every step is in it'}: no call in it has to be looked up again.`);
}
// Beside a script: what a step that is open could use stands in full, the calls of the script and the next best with a line each.
function shortCalls(entries, its, script) {
  const open = new Set(script.open.flatMap(o => o.fits)), full = entries.filter(a => open.has(a.name.split(' ')[0]) && !its.includes(a)).slice(0, 5), row = entries.filter(a => its.includes(a) || full.includes(a)), rest = entries.filter(a => !row.includes(a)).slice(0, 6);
  const say = (a, n, eg) => `  ${a.sig}${a.returns && !/^(?:void|class)$/.test(a.returns) ? '  -> ' + cut(a.returns, 200) : ''}${worksWithoutGame(a.name) ? ' ' + NO_GAME : ''}\n      ${sentences(a.summary.replace(/\s+/g, ' '), n)}${eg && a.example && a.example.length <= 420 ? '\n      e.g. ' + a.example : ''}`;
  // Of one step the call that does it leads, not what is made for it.
  const own = script.order?.length > 1 && !script.whole && !script.open.length && new Set(script.how?.map(h => h[0])).size === 1 && !/^spawn/.test(script.how[0][0]) ? [...row].sort((a, b) => /^spawn/.test(a.name) - /^spawn/.test(b.name)) : row;
  return `Calls (current API), ${row.length > 1 ? 'in the order of the steps, then others near it' : 'best first'}. With "..." at its end a text goes on in help("name"):\n` + [...own.map(a => (full.includes(a) ? say(a, 500, true) : say(a, 220))), ...rest.map(a => line(a))].join('\n');
}
export function orient(asked, { limit = 6, now, near, scripts } = {}) {
  // What the game does not have is said with the nearest that it has, and the calls are looked up for that.
  const gone = asksPlanning(asked) || cannot(asked) ? null : absent(asked), goal = gone?.goal ?? asked, q = norm(goal);
  if (!q) return { text: 'No goal supplied.' };
  const toks = [...new Set(q.split(' ').filter(w => !STOP.test(w)).map(stem))];
  const keyQuery = q.split(' ').filter(w => !STOP.test(w)).join(' ') || q;
  const apis = new Map();  // name -> why
  const wantApi = (name, why = '') => { if (name && !apis.has(name)) apis.set(name, why); };
  const byName = new Map(API.map(a => [a.name, a]));
  const sections = [];  // { key, text, min }: appended in order while they fit
  const put = (key, text, opts = {}) => { if (text) sections.push({ key, text, ...opts }); };
  let found = 0;  // parts that say something about this goal (the plan and the fallback line do not count)

  // 1b. What cannot be done is said before anything else, with what comes nearest instead of calls that only sound like it.
  const steps = stepsIn(goal), no = asksPlanning(goal) ? null : cannot(goal) || (steps.length > 1 ? steps.map(cannot).find(Boolean) : null);
  if (no && steps.length < 2) {
    const text = `Not possible: ${no.why}.\nWhat comes near: ${no.say}.`, near = no.near.map(n => byName.get(n)).filter(Boolean);
    return { text: [now, text, 'Calls (current API; help("name") prints one in full), for what comes near:\n  ' + near.map(a => cut(a.sig, 200)).join('\n  ')].filter(Boolean).join('\n'), sure: true, not: no.name };
  }
  if (no) put('limit', `Not possible in this: ${no.why}. What comes near: ${no.say}.`);

  const rule = asksPlanning(goal) ? null : ruleOf(goal);
  if (gone) put('absent', gone.things.map(t => t.say).join('\n'), { whole: true });
  if (rule) put('rule', triggerText(rule.when, rule.then), { whole: true });
  const ways = asksPlanning(goal) ? [] : waysFor(goal);
  if (ways.length) put('ways', ways.map(w => w.say).join('\n') + (ways.some(w => /native\./.test(w.say)) ? '\n(Natives named here are known by their description and not tried yet: read back or look whether it worked, and say so.)' : ''), { whole: true });

  // 2. The plan: what the goal asks for, as labels and constraints, each with the call that does it directly.
  const plan = planFor(goal);
  const routes = sceneRoutes(goal, plan, API);
  const routed = routes.paths.length || routes.gaps.length;
  const acts = plan.tags.length > 0;
  if (acts || routed) {
    const c = plan.constraints;
    const said = [c.count ? `count ${c.count}` : null, c.formation ? `formation ${c.formation}` : null, c.spacing ? `spacing ${c.spacing} m` : null,
      c.facing !== undefined ? `facing ${c.facing}` : null, c.calm ? 'stay put and calm' : null, c.look ? `look "${c.look}"` : null, c.who ? `character ${c.who}` : null].filter(Boolean);
    // A label is read from single words ("red numbers" for paint): with several steps, or a rule, the ones that no step's own call
    // speaks for are left out.
    const spoken = rule || steps.length > 1 ? new Set((rule ? stepsIn(rule.then) : steps).flatMap(s => rankApi(s, { limit: 3 }).map(x => x.a))) : null;
    const remaining = plan.steps.filter(s => !routes.replaced.has(s.tag) && (!spoken || s.apis.some(n => spoken.has(commandEntry(API, n)))));
    if (!remaining.length && !routed) plan.tags.length = 0;
    const head = routed ? 'Scene leads (not executed; game.routes(goal) for full paths and local recipes)' :
      'Plan [' + plan.tags.join(' + ') + ']';
    const many = routed || plan.steps.length >= 4 || (plan.sketch && plan.steps.length >= 3);
    const lines = [...routeLines(routes), ...remaining.map(s => many ? s.brief : s.hint)].slice(0, 7);
    if (lines.length) put('plan', [head + (said.length ? ': ' + said.join(', ') : '') + (routed ? ':' : '. Engine calls, one script:'),
      ...lines.map(s => '  - ' + s), ...(plan.sketch ? ['  Sketch:\n' + plan.sketch.split('\n').map(l => '    ' + l).join('\n')] : [])].join('\n'));
    const calls = [...routes.paths.map(p => p.use), ...remaining.flatMap(s => s.apis),
      ...routes.paths.flatMap(p => [...p.before, ...p.verify, p.undo].filter(Boolean))];
    for (const a of calls) wantApi(commandEntry(API, a)?.name || a, 'plan');
  }

  // 3. Queries the goal amounts to, answered where the figures are on file. A goal that is an action is read without
  // its action words: "spawn" and "in a line" say what to do, not which records are meant.
  // Calls the goal names itself come before everything that is read into its words, and "ped.fly" asks for no fly.
  const question = acts || routed ? null : readQuestion(goal);
  if (question) {
    const { kind, rows, fields } = question, F = FIELDS[kind], unit = f => (/^\$$/.test(F[f].unit || '') ? ' dollars' : F[f].unit ? ' ' + F[f].unit : ''), source = [...new Set(fields.map(f => F[f].from))];
    put('answer', `From what is on file (${source.map(s => ({ files: "the game's files", catalog: "the game's item catalog", dump: 'a dump of the game data', wiki: 'gta.wiki', live: 'the running game' })[s] || s).join(', ')}):\n  `
      + rows.slice(0, 5).map(r => `${r.name} [${r.id}]: ` + fields.filter(f => r[f] != null).map(f => `${f} ${r[f]}${unit(f)}`).join(', ')).join('\n  ')
      + `\n  All of it: await facts.get(${JSON.stringify(kind)}, ${JSON.stringify(rows[0].id)})${rows.length > 1 ? ` (${rows.length} records have that name)` : ''}`);
    found++;
    wantApi('facts.get');
    if (KIND_USE[kind]) wantApi(KIND_USE[kind]({ id: '', name: '' }).replace(/^await /, '').split('(')[0]);
  }
  const named = [];
  // Read as "all people, minus every word you said": that answers nothing.
  const empty = Q => Q.unread.length > 0 && (!!rule || Q.unread.length > 5 || !Q.explicit && (Q.unread.length > 3 || !Q.field && !Q.groups && !Object.keys(Q.where).length));
  const rest = String(goal).replace(/[A-Za-z]\w*(?:\.[A-Za-z]\w*)+/g, n => {
    const a = operations.get(n) || byName.get(n) || byName.get(n[0].toUpperCase() + n.slice(1));
    if (a) named.push(a);
    return a ? ' ' : n;
  });
  let queries = norm(rest) && !question ? readGoal(rest, { near }).slice(0, 1) : [];
  if (!question && acts && (!queries.length || queries[0].unread.length)) {
    const asked = withoutActions(rest, plan.tags);
    queries = asked && norm(asked) !== q ? readGoal(asked, { near }).slice(0, 1) : queries.filter(Q => Q.explicit);
  }
  // A query that left words of the goal unread is dropped when a call is about just those words: "make the police stop
  // chasing me" is no question about piers near a truck stop.
  const extra = callsForThings(goal), best = rankApi(goal, { limit: 1, extra })[0];
  if (best && queries.length && queries[0].unread.length && !queries[0].explicit) {
    const unread = queries[0].unread.flatMap(u => norm(u).split(' ')).map(apiStem);
    if (unread.some(w => best.words.includes(w)) && (best.phrase || best.score >= 18)) queries = [];
  }
  queries = queries.filter(Q => !empty(Q));
  for (const Q of queries) {
    const F = FIELDS[Q.kind] || {};
    const unit = Q.field && F[Q.field] && F[Q.field].unit ? ' ' + F[Q.field].unit : '';
    const cond = Object.entries(Q.where).map(([k, v]) => (Array.isArray(v) ? `${k} ${v[0]} ${v[1]}` : `${k} ${v}`)).join(', ') || 'all';
    let line = Q.live ? 'Run the query for cached live fields and counts. Check warnings for missing observations.' : `From the game's data, ${Q.kind} (${cond}: ${Q.total} matched, ${Q.ranked} ranked)`;
    if (!Q.live && Q.groups) line += ` by ${Q.group}: ` + Object.entries(Q.groups).sort((a, b) => b[1] - a[1]).map(([v, n]) => `${v} ${n}`).join(', ');
    const more = r => (Q.also || []).filter(f => r[f] != null).map(f => `${f} ${r[f]}`).join(', ');
    if (Q.groups) { /* shown above */ } else if (Q.rows && Q.rows.length) line += (Q.field ? ` by ${Q.field}` : '') + ': ' + Q.rows.map(r => r.name + ' [' + r.id + ']' + (Q.field && r[Q.field] != null ? ` ${r[Q.field]}${unit}` : '') + (r.distanceM != null ? ` ${r.distanceM} m away` : '') + (more(r) ? ` (${more(r)})` : '')).join(', ');
    let text = (Q.unread.length ? 'Partial interpretation. ' : '') + line + '\n  ' + Q.text;
    if (Q.unread.length) text += `\n  NOT in that query: ${Q.unread.join('; ')}. Refine with facts.schema(${JSON.stringify(Q.kind)}) or ask which was meant.`;
    put('query', text);
    found++;
    wantApi('facts.query');
    if (KIND_USE[Q.kind]) wantApi(KIND_USE[Q.kind]({ id: '', name: '' }).replace(/^await /, '').split('(')[0]);
  }

  // Examples: the written recipes; the best match is rendered further down.
  const scored = groups.example.map(r => {
    const names = [r.name, ...(r.aliases || [])].map(norm);
    const phrase = Math.max(0, ...names.map(a => ((' ' + q + ' ').includes(' ' + a + ' ') ? 6 + a.split(' ').length : 0)));
    const share = overlap(toks, r.name + ' ' + (r.aliases || []).join(' '));
    // The same question in other words: both amount to the same query of the game's data ("quickest bike" and
    // "fastest motorbike" are both vehicles of type bike by top speed).
    if (r.asQuery === undefined) { const q0 = readGoal(r.name)[0]; r.asQuery = q0 ? JSON.stringify([q0.kind, q0.where, q0.sort]) : null; }
    const same = queries[0] && r.asQuery === JSON.stringify([queries[0].kind, queries[0].where, queries[0].sort]) ? 7 : 0;
    const value = same + phrase + (share >= 2 ? share * 2 : share && toks.length <= 2 ? 2 : 0);
    return { r, value };
  }).filter(x => x.value >= 4).sort((a, b) => b.value - a.value);
  const written = rule ? null : scored[0]?.r;
  const example = written;
  if (written) for (const a of written.api || []) wantApi(a);

  // 4. Things the goal names.
  const leftover = acts ? norm(withoutActions(goal, plan.tags)).split(' ').filter(w => w && !STOP.test(w)).join(' ') : '';
  const thingQuery = example?.query && !queries.length ? example.query : leftover || keyQuery;
  // The wiki's pages are no things, and looking there was half the time of an answer. They count where they push a weak match
  // (68 is what a page about this game gets) or the last ones off the list, and below, where they are shown.
  const most = Math.max(limit, 8);
  let hits = search(thingQuery, { limit: most, pages: false });
  if (hits.some((h, i) => THINGS.includes(h.kind) && h.score >= 65 && (h.score <= 68 || h.score <= 124 && i >= most - 5))) hits = search(thingQuery, { limit: most });
  const whole = search(leftover || q, { limit: 4, pages: false }).filter(h => h.score >= 130);
  const things = [...whole, ...hits].filter((h, i, l) => l.findIndex(x => x.kind === h.kind && x.id === h.id) === i)
    .filter(h => THINGS.includes(h.kind) && h.score >= (queries.length ? 130 : 65));
  const top = things[0]?.score ?? 0;
  const shown = question ? [] : things.filter(h => h.score >= top - 30).slice(0, example || queries.length || acts ? 2 : 4);
  const thingLines = [];
  for (const h of shown) {
    // What a hit is, said exactly: a clip dictionary is an asset, a scenario is something a ped can be given.
    const label = h.mechanism === 'dictionary' ? 'animation dictionary (asset, not playable by name)' : h.mechanism === 'scenario' ? 'scenario' : h.kind;
    thingLines.push([`${label} ${h.name}`, h.use, h.summary && h.summary.slice(0, 240), h.wikiTitle && `wiki.page(${JSON.stringify(h.wikiTitle)})`].filter(Boolean).join(' | '));
    if (h.use) wantApi(h.use.replace(/^await /, '').split('(')[0]);
  }
  const rivals = question ? 0 : things.filter(h => h.score >= top - 5 && h.score < 135).length;
  if (rivals > 1 && top < 135) thingLines.push(`(${rivals} things match those words about equally: name the one you mean exactly, or pass a record from facts.query.)`);
  put('things', thingLines.join('\n'));
  found += shown.length;

  // The game's own scripts about it: where the answer to "how does the game do this" is written down.
  if (scripts && scripts.hits && scripts.hits.length) {
    put('gamescripts', 'Game scripts about it (decompiled; scripts.source(name, { search }) reads the lines, scripts.callers(NATIVE) the arguments): ' +
      scripts.hits.map(h => `${h.script} [${h.match}${h.via && h.via.length ? ': ' + h.via.join(', ') : ''}]`).join('; '));
    found++;
    wantApi('scripts.source');
  } else if (scripts && scripts.missing) {
    put('gamescripts', 'Game scripts: not decompiled on this machine yet, so scripts.search / source / callers answer indexed: false (scripts.index() says how to export them). hooks.watch() and trace.start() still show what the game calls live.');
  }

  // 5. The language's own calls for it: what the plan and the things above use, then calls whose words match.
  // The calls whose own words fit the goal (api_search.mjs) are taken in turn with those: a plan's first call leads,
  // and what a half-read query brought in comes after them.
  const best5 = rankApi(goal, { limit: 5, extra }),
    // A single scene lead that the words themselves do not speak for ("fix me" is no check of a scene) leads nothing.
    led = routed && (routes.paths.length > 1 || !best5[0]?.core || best5[0].score < 30 || best5.slice(0, 3).some(x => routes.paths.some(p => commandEntry(API, p.use) === x.a))),
    // What a scene lead stands in for (a car built of props has no paint job) is not offered beside it.
    replaced = new Set(plan.steps.filter(s => routes.replaced.has(s.tag)).flatMap(s => s.apis)),
    // Asked for in just these words, with nothing of the goal left over: that call leads, whatever else was made of it.
    exact = best5.filter(x => x.phrase && x.whole && x.said > 1).map(x => x.a),
    ranked = best5.filter((x, i) => !led || ((x.phrase || x.whole || (i === 0 && x.core)) && !replaced.has(x.a.name))).map(x => x.a);
  const asEntry = n => operations.get(n) || byName.get(n) || byName.get(n.split('.')[0]) || API.find(a => a.sig.includes('.' + n.split('.').pop() + '('));
  const uncertain = queries.some(Q => Q.unread.length);
  const lead = [], after = [];
  for (const [n, why] of apis) (why === 'plan' || !uncertain ? lead : after).push(asEntry(n));
  const turns = [];
  for (let i = 0; i < Math.max(lead.length, ranked.length); i++) turns.push(lead[i], ranked[i]);
  // A label of the plan names a whole kind of request, the words name the call: what both speak for leads, then what the
  // words say clearly. A scene lead keeps its order: that is a path, not a list.
  if (!led && lead.length && ranked.length) {
    const said = new Map(rankApi(goal, { limit: 60, min: 1, extra }).map(x => [x.a, x.score])), at = new Map();
    lead.forEach((a, i) => { if (a && !at.has(a)) at.set(a, PLAN_WORTH / (1 + i / 2)); });
    const worth = a => (said.get(a) || 0) + (at.get(a) || 0);
    turns.sort((a, b) => (b ? worth(b) : 0) - (a ? worth(a) : 0));
    // The plan's first two calls stay among the first five, whatever the words weigh.
    const order = [...new Set(turns.filter(Boolean))], kept = [...new Set(lead.filter(Boolean))].slice(0, 2);
    for (const a of kept.reverse()) if (order.indexOf(a) > 4) { order.splice(order.indexOf(a), 1); order.splice(3, 0, a); }
    turns.splice(0, turns.length, ...order);
  }
  // A request of several steps: a call for each, in the order they are needed, before anything else that was made of it.
  const stepped = !routes.gaps.length && best5.some(x => x.step) ? rankApi(goal, { limit: 7, extra }).filter(x => x.step).map(x => x.a) : [];
  // "Every time X, do Y": what watches for X, then the calls for Y, which the words of X would drown otherwise.
  if (rule && !routed && !question) {
    stepped.length = 0;
    const watch = best5.map(x => x.a).find(a => /^(?:game\.(?:when|every)|events\.next)$/.test(a.name)) || byName.get('game.when'), did = rankApi(rule.then, { limit: 6 }), each = did.filter(x => x.step);
    // what is done at once comes first, then the watching
    stepped.push(...(rule.before ? stepsIn(rule.before).slice(0, 2).map(b => rankApi(b, { limit: 1 })[0]?.a).filter(Boolean) : []), watch, ...(each.length ? each : did.slice(0, 2)).map(x => x.a).filter(a => a !== watch).slice(0, 4));
  }
  const entries = [...named, ...stepped, ...exact.slice(0, 2), ...turns, ...after].filter(Boolean).filter((a, i, l) => l.indexOf(a) === i).slice(0, 8);
  // When no call clearly fits, that is said first and all calls are named: a guess from a few shared words sends an agent the wrong
  // way. Clear is: a call that people ask for in just these words, most of the goal's words in it, a written recipe, or a
  // question about the data that was read whole.
  // A plan or a scene lead is one reading of the goal and the words are another: they have to name a call in common.
  const best0 = best5[0], share = best0 ? best0.words.length / Math.max(1, best0.said) : 0, agree = lead.some(a => best5.slice(0, 3).some(x => x.a === a));
  const sure0 = named.length || gone || ways.length || rule || stepped.length > 1 || question || example || queries.some(Q => !Q.unread.length) || (best0?.phrase && share >= 0.6) || (best0?.whole && best0.said > 1) || ((acts || routed) && agree);
  // The request as one script. One of a single step stands only where its call is the first one found: two answers that differ help nobody.
  const made = question || named.length || (routes.gaps.length || routes.replaced.size) && !rule ? null : recipeOf(goal), its = made ? made.calls.map(asEntry).filter((a, i, l) => a && l.indexOf(a) === i) : [];
  const script = made && (made.whole || made.background || steps.length > 1 || entries.slice(0, 3).some(e => its.includes(e))) ? made : null;
  if (script) {
    // The script stands in for the plan, the rule and the leads; its calls come first, in its order, then those for a step it left open.
    const row = (script.row ?? script.calls).map(asEntry).filter(Boolean), open = row.filter(a => !its.includes(a));
    entries.splice(0, entries.length, ...[...row, ...entries].filter((a, i, l) => l.indexOf(a) === i).slice(0, its.length + open.length + 6));
    for (const key of ['plan', 'rule', ...(script.open.length ? [] : ['query', 'things'])]) { const i = sections.findIndex(x => x.key === key); if (i >= 0) sections.splice(i, 1); }
    put('script', scriptText(script), { whole: true });
  }
  // Those that lead in full: one for each step of a request, else five, or two when they are a guess. The others with a line each.
  const sure = sure0 || !!script;
  const whole3 = stepped.length ? Math.min(6, Math.max(4, stepped.length + named.length)) : sure ? 5 : 2;
  const callsText = script ? shortCalls(entries, its, script) : (sure ? 'Calls (current API), best first.' : 'Calls (current API) that share words with it, perhaps not what is meant: all calls are named at the end.') + ' With "..." at its end a text goes on in help("name"); what has none is complete, do not look it up again:\n' +
    entries.map((a, i) => {
      const free = worksWithoutGame(a.name) ? ' ' + NO_GAME : '';
      if (i >= whole3) return line(a);
      return `  ${a.sig}${a.returns && a.returns !== 'void' && a.returns !== 'class' ? '  -> ' + cut(a.returns, 320) : ''}${free}\n      ${sentences(a.summary.replace(/\s+/g, ' '), stepped.length ? (i < stepped.length ? TEXT_STEPS : 250) : TEXT[i])}${a.example && a.example.length <= 420 ? '\n      e.g. ' + a.example : ''}`;
    }).join('\n');
  if (entries.length) put('calls', callsText, { whole: true });

  const names = question || script && !script.open.length || asksPlanning(goal) ? [] : namesIn(goal);
  if (names.length) put('names', 'Names the game has for it, ready to use:\n' + names.map(n => '  ' + n).join('\n'), { whole: true });
  const beside = script ? [] : helpersFor(goal, !!rule).map(n => byName.get(n)).filter(a => a && !entries.slice(0, whole3).includes(a));
  if (beside.length) put('beside', 'Often needed beside them:\n' + beside.map(a => `  ${cut(a.sig, 420)}${a.returns && a.returns !== 'class' ? '  -> ' + cut(a.returns, 200) : ''}\n      ${sentences(a.summary.replace(/\s+/g, ' '), 220)}`).join('\n'), { whole: true });

  const tools = script ? [] : planningFor(goal).filter(a => !entries.includes(a));
  if (tools.length) put('tools', `Offline planning tools with these words ${NO_GAME}: ${tools.map(a => a.name).join(', ')}`);

  // 6. A written recipe.
  if (written && !script) {
    put('recipe', `Script (written, not a record of a run): ${written.name} — ${written.summary}\n  ${written.use}`);
    found++;
  }

  // 7. Natives, when nothing above covers the goal well.
  const covered = !!(scripts && scripts.hits && scripts.hits.length);  // the game's own scripts answer it
  const thin = !example && !queries.length && !shown.length && !covered && !question;
  if (nativesDb && !(script && !script.open.length) && (thin || /\bnative/.test(q))) {
    const nh = nativesDb.search(toks.join(' '), 5).concat(toks.length > 1 ? nativesDb.search(toks.slice(0, 2).join(' '), 3) : []).filter((n, i, l) => l.indexOf(n) === i).slice(0, 5);
    if (nh.length) { put('natives', 'Natives:\n  ' + nh.map(n => `${nativesDb.signature(n)}  {${trustOf(n.name)}}`).join('\n  ')); found++; }
  }

  // The wiki.
  if (!queries.length && !example && !shown.length && !covered && !question && !ways.length && /^(?:who|what|when|where|why|how|which|is|are|does|do|did|can|could|was|were|any)\b|\?/.test(String(goal).trim().toLowerCase())) {
    // Pages about GTA VI only: the wiki covers every GTA, and another game's facts are not this game's.
    const articles = search(thingQuery, { limit: most }).filter(h => h.kind === 'wiki' && h.score >= 60);
    if (!articles.length && wiki.mirrored) articles.push(...localSearch(toks.slice(-3).join(' '), { limit: 4 }).filter(w => w.games.includes('VI')).slice(0, 2).map(w => ({ name: w.title, summary: w.snippet })));
    for (const a of articles.slice(0, 2)) { put('wiki', `Wiki ${a.name} — ${String(a.summary).replace(/\s+/g, ' ').slice(0, 175)}  (wiki.page(${JSON.stringify(a.name)}))`); found++; }
  }

  if (entries.length) { /* the calls speak for themselves: told that nothing matched, agents search on */ } else if (!found && !acts && !routed) put('none', 'No direct catalog or script match for those words.' + (/[^\x00-\u024f\u2000-\u2bff\ufe0f\u{1f000}-\u{1ffff}]/u.test(goal) ? ' help reads English: ask again with the request translated.' : '') + ' That means "not indexed under these words", not "not in the game": try other words with facts.find(), native.find() or wiki.search().');
  else if (!found) put('none', 'No catalog record matched the remaining words: the plan above is what the language offers for it; facts.find() / scripts.search() look further.');

  // How the game behaves by itself, before the script and the calls: read after them it comes too late.
  const behaves = question || asksPlanning(goal) || !entries.length ? null : factsFor(goal, script ? its : entries.slice(0, 2));
  if (behaves?.length) {
    const at = sections.findIndex(x => ['script', 'plan', 'calls'].includes(x.key));
    sections.splice(at < 0 ? sections.length : at, 0, { key: 'behavior', text: told(behaves), whole: true });
  }

  // Assemble within the limit: parts in order while they fit; a part that does not fit whole is cut at a word.
  const out = [];
  let used = now ? now.length + 1 : 0;
  if (now) out.push(now);
  for (let i = 0; i < sections.length; i++) {
    const part = sections[i];
    // The calls are never cut and take nothing from the others.
    if (part.whole) { out.push(part.text); continue; }
    const room = LIMIT - 700 - used;
    if (room < 80) continue;
    const text = cut(part.text, room);
    out.push(text);
    used += text.length + 1;
  }
  if (!sure) out.push(allNames(entries));
  // Agents sent two to four lookups side by side for what this leaves open: names to help, things to find.
  if (entries.length && !question && !(script && !script.open.length && !script.unsure.length)) out.push('If a call or a thing is still missing, one lookup answers all of it, names before the semicolon, words to search for after it: help("Name.one, Name.two; a thing; words for a native").');
  if (behaves) out.push(behaviorNames(behaves));
  return { text: out.join('\n'), sure: !!sure };
}
