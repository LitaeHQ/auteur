// The whole story as a graph, read once from the game and kept for its build: which beat comes after which, what each one
// is called, where it happens and to which chapter it belongs. story.jump and the search for a mission by words go by it.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { rankMissions, storyMissions, titleKey } from '../../knowledge/story_missions.mjs';

const joaat = t => { let h = 0; for (const c of Buffer.from(t.toLowerCase())) { h = (h + c) >>> 0; h = (h + (h << 10)) >>> 0; h = (h ^ (h >>> 6)) >>> 0; } h = (h + (h << 3)) >>> 0; h = (h ^ (h >>> 11)) >>> 0; return (h + (h << 15)) >>> 0; };
const hex = n => '0x' + (n >>> 0).toString(16).toUpperCase().padStart(8, '0'), TAG = hex(joaat('ContentTag'));
const NUMBERS = ['prologue', 'one', 'two', 'three', 'four', 'five'];
const DATA = process.env.AUTEUR_DATA || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'data');

// The conditions the story sets, by the hash its scripts ask for them with: a chapter that is on, one that is complete.
const CHAPTERS = [[1, '0x01612DBB', 'flowchapter1complete'], [2, '0x63F7F2EB', 'flowchapter2complete'], [3, '0x35C1167E', 'flowchapter3complete'], [4, '0x47B03A5C', '0x009DFBED'], [5, '0x98175B29', '0xEB86F9E1']].map(([chapter, on, over]) => ({ chapter, on, over }));

export const api = [
  { name: 'story.find', sig: 'story.find(words, { limit = 8 } = {})  |  story.find({ chapter: 3 })', returns: '[{ title, chapter, chapterName, kind, giver, who, where, about, after, opens, objectives, fits, offered, node, id, at, distance }]',
    tags: ['find a mission', 'which mission', 'mission with the boat', 'mission by description', 'what happens in the mission', 'who gives the mission', 'mission objectives', 'missions of a chapter', 'list all missions', 'what comes after'],
    summary: 'Find a mission by what it is about, who gives it or where it is, best first: title, chapter (0 is the prologue), giver, place, what happens, its objectives, the mission before it and those it opens; fits says which of your words were found. offered: true means the story has it on offer now, with its node and marker, so story.start(title) begins it; null means no game was there to ask. With { chapter } all missions of that chapter in order. story.start takes the same words when they fit one mission on offer.',
    example: 'const [m] = await story.find("the acid lab"); return [m.title, m.giver, m.where, m.offered, m.objectives]' },
  { name: 'story.way', sig: 'story.way(where)', returns: '{ what, node, chapter: { chapter, complete }, here, passes: { missions: [titles], nodes } }',
    tags: ['which chapter am I in', 'how far is chapter three', 'what would the jump skip', 'what lies before that mission', 'story progress', 'current chapter'],
    summary: 'What lies between where the story stands and a chapter ("chapter three", { chapter: 3 }), a mission by title or a story node, before anybody jumps there: the missions that can count as played by it, and how many of the story\'s nodes. Read only, from the game\'s own graph of its story. here: true means the story is there already. chapter tells which one is on now.',
    example: 'const w = await story.way("chapter three"); return [w.chapter, w.passes.missions.length, w.passes.missions]' },
];

export function install({ E, s, op, GtaError, globals }) {
  const fileOf = build => path.join(DATA, `story-map-${build}.json`);
  // Read in slices, as the game waits while the addon reads. Two scripts that ask at once share one reading.
  const read = async keys => {
    const rows = [];
    let from = 0, entry = null, count = 0;
    while (from !== null) {
      const r = await op('story.graph', { from, budgetMs: 12, keys: keys || [TAG] }, { timeout: 20000 });
      rows.push(...r.rows); ({ entry, count } = r); from = r.next;
    }
    const guids = [...new Set(rows.map(r => r.guid).filter(Boolean))], contents = {};
    for (let i = 0; i < guids.length; i += 200) for (const c of (await op('story.contents', { guids: guids.slice(i, i + 200) }, { timeout: 20000 })).contents) contents[c.guid] = { name: c.name, title: c.title, at: c.at };
    return { build: String(s.h.game_build), entry, count, rows, contents };
  };
  const graph = async ({ refresh = false, keys } = {}) => {
    const build = String(s.h.game_build);
    if (refresh || E.storyGraph?.build !== build) {
      if (!refresh) try { const kept = JSON.parse(fs.readFileSync(fileOf(build), 'utf8')); if (kept.build === build && kept.rows?.length === kept.count) return E.storyGraph = kept; } catch { /* not read yet for this build */ }
      E.storyGraphRead ||= read(keys).finally(() => { E.storyGraphRead = null; });
      E.storyGraph = await E.storyGraphRead;
      fs.mkdirSync(DATA, { recursive: true });
      fs.writeFileSync(fileOf(build) + '.new', JSON.stringify(E.storyGraph)); fs.renameSync(fileOf(build) + '.new', fileOf(build));
    }
    return E.storyGraph;
  };
  const find = async (words, { limit = 8 } = {}) => {
    const all = storyMissions(), chapter = words && typeof words === 'object' ? words.chapter : undefined;
    if (chapter === undefined && (typeof words !== 'string' || !words.trim())) throw new GtaError('story.find(words): what the mission is about, "the acid lab", or { chapter: 3 }.');
    // No game to ask, or one that is still loading: then what is known is told without saying what is on offer.
    const offers = await globals.story.missions().catch(e => { if (s.offline || !s.h?.game_build) return null; throw e; }), byTitle = new Map((offers || []).filter(m => m.title).map(m => [titleKey(m.title), m]));
    const list = [...all, ...[...byTitle].filter(([k]) => !all.some(m => titleKey(m.title) === k)).map(([, m]) => ({ title: m.title, chapter: null, chapterName: null, kind: null, order: 2000 }))];
    const show = (m, fits) => { const o = byTitle.get(titleKey(m.title)), { text, sort, order, url, target, ...said } = m; return { ...said, ...(fits ? { fits } : {}), offered: offers ? !!o : null, ...(o ? { node: o.node, id: o.id, at: o.at, distance: o.distance } : {}) }; };
    if (chapter !== undefined) {
      const of = all.filter(m => m.chapter === Number(chapter));
      if (!of.length) throw new GtaError(all.length ? `story.find: there is no chapter ${chapter}. Chapters: ${[...new Set(all.map(m => m.chapter).filter(c => c !== null))].join(', ')} (0 is the prologue).` : 'story.find: the copy of the wiki that names the chapters is not on this computer.');
      return of.map(m => show(m));
    }
    return rankMissions(words, list).slice(0, limit).map(r => Object.defineProperty(show(r.m, r.words), 'score', { value: r.score }));
  };
  // The game's own conditions: which chapter is on, and which are complete. One that is over stays on (measured), so the last counts.
  const flags = async () => { const r = (await op('story.flags', { flags: [...CHAPTERS.map(c => c.on), ...CHAPTERS.map(c => c.over)] })).flags; const on = CHAPTERS.filter(c => r[c.on]).map(c => c.chapter); return { chapter: on.at(-1) ?? null, complete: CHAPTERS.filter(c => r[c.over]).map(c => c.chapter) }; };
  // Where somebody wants to be, as a node of the graph. A chapter has a node of its own, which stays active as long as it is on.
  const target = async where => {
    const chapterOf = where && typeof where === 'object' && !Array.isArray(where) ? where.chapter : undefined;
    if (chapterOf === undefined && !(typeof where === 'string' && where.trim())) throw new GtaError(`story: say where to: "chapter three", a mission\'s title or a node id, or { chapter: 3 }. It got ${where && typeof where === 'object' ? 'something else' : String(where)}.`);
    const g = await graph(), named = where && typeof where === 'object' ? where.chapter : /^\s*(?:the )?(?:chapter|part|act)\s+(\w+)\s*$/i.exec(String(where))?.[1];
    if (named !== undefined) {
      const n = NUMBERS.indexOf(String(named).toLowerCase()), chapter = n > 0 ? n : Number(named), c = CHAPTERS.find(x => x.chapter === chapter);
      const row = c && g.rows.find(r => r.has?.[TAG] === c.on);
      if (!row) throw new GtaError(`story: there is no way to chapter "${named}". Chapters: 1 to 5.`);
      return { what: `chapter ${chapter}`, chapterWanted: chapter, nodes: [row.node] };
    }
    const id = String(where ?? '').trim();
    if (/^0x[0-9a-f]{1,8}$/i.test(id)) { const node = hex(Number(id)); if (!g.rows.some(r => r.node === node)) throw new GtaError(`story: the story has no node ${node}.`); return { what: g.contents[g.rows.find(r => r.node === node).guid]?.title || node, nodes: [node] }; }
    const holds = title => g.rows.filter(r => r.guid && g.contents[r.guid]?.title && titleKey(g.contents[r.guid].title) === titleKey(title)).map(r => r.node);
    if (id && holds(id).length) return { what: g.contents[g.rows.find(r => r.node === holds(id)[0]).guid].title, nodes: holds(id) };
    const fits = id ? (await find(id, { limit: 5 })).filter(m => holds(m.title).length) : [];
    if (fits.length && (!fits[1] || fits[0].score >= 1.3 * fits[1].score)) return { what: fits[0].title, nodes: holds(fits[0].title) };
    throw new GtaError(`story: "${where}" is no chapter, mission or node of the story.${fits.length ? ` Do you mean ${fits.map(m => `"${m.title}"${m.chapter ? ` (chapter ${m.chapter})` : ''}`).join(', ')}?` : ' story.find("what it is about") finds a mission.'}`, { fix: fits.length ? `await story.way(${JSON.stringify(fits[0].title)})` : 'await story.find("the acid lab")' });
  };
  const way = async where => {
    const t = await target(where), g = await graph(), n = await op('story.nodes', { ids: true }, { timeout: 15000 }), out = new Map(g.rows.map(r => [r.node, Object.values(r.ports).flat()])), into = new Map();
    for (const [a, l] of out) for (const b of l) (into.get(b) || into.set(b, []).get(b)).push(a);
    // Forward from everything the story stands at; of several nodes with one title the nearest is meant.
    const active = n.activeIds.filter(a => out.has(a)), far = new Map(active.map(a => [a, 0]));
    for (let q = active, d = 1; q.length; d++) { const more = []; for (const a of q) for (const b of out.get(a) || []) if (!far.has(b)) far.set(b, d), more.push(b); q = more; }
    const node = [...t.nodes].filter(x => far.has(x)).sort((a, b) => far.get(a) - far.get(b))[0] ?? null, between = new Set(node ? [node] : []);
    for (const q = [...between]; q.length;) for (const a of into.get(q.pop()) || []) if (far.has(a) && !between.has(a)) between.add(a), q.push(a);
    const here = !!node && far.get(node) === 0, titles = here ? [] : [...new Set([...between].filter(x => x !== node).map(x => g.contents[g.rows.find(r => r.node === x).guid]?.title).filter(Boolean))];
    const order = new Map(storyMissions().map((m, i) => [titleKey(m.title), i]));
    titles.sort((a, b) => (order.get(titleKey(a)) ?? 1e6) - (order.get(titleKey(b)) ?? 1e6));
    return { what: t.what, node: node ?? t.nodes[0], ...(t.chapterWanted ? { chapterWanted: t.chapterWanted } : {}), chapter: await flags(), here, passes: { missions: titles, nodes: here ? 0 : Math.max(0, between.size - 1) }, ...(node ? {} : { behind: true, reason: 'the story has passed it: nothing leads there from where it stands' }) };
  };
  return { into: { story: { graph, find, flags, way } } };
}
