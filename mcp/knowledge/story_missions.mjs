// The missions of the game's story as people write about them: chapter, who gives it, where, what happens, what comes before.
// From the local copy of the wiki; what the running game says (nodes, titles, markers) is joined to it by title in
// ../lang/modules/story_map.mjs. Without that copy there are no missions here, and the callers say so.
import { candidates, localPage, norm } from './wiki.mjs';

const LIST = 'Missions in GTA VI', plainTitle = t => String(t).replace(/ \((?:mission|side mission|optional)\)$/i, '');
export const titleKey = t => norm(plainTitle(t));
const people = s => String(s ?? '').replace(/\*/g, '').split(/\n| · /).map(x => x.trim()).filter(Boolean).join(', ') || null;
// The list page: chapters as headings, below them the givers, below those a title and what happens in it. The side missions
// are only partly described: there a long line tells about the title above it, and a short one is the next title.
export function chaptersOf(text) {
  const out = new Map(); let chapter = null, giver = null, group = null, m = null;
  for (const raw of String(text).split('\n')) {
    const line = raw.trim(), head = /^(=+)\s*(.+?)\s*\1$/.exec(line);
    if (!line) { m = null; continue; }
    if (head) {
      const c = /^Chapter (\d+)(?::\s*(.+))?$/.exec(head[2]); m = null;
      if (head[1].length === 2) { group = head[2]; giver = null; chapter = c ? { chapter: Number(c[1]), chapterName: c[2] || null } : head[2] === 'Prologue' ? { chapter: 0, chapterName: 'Prologue' } : null; } else giver = head[2];
      continue;
    }
    if (!(chapter || /^(Optional|Side) Missions$/.test(group || '')) || /^(Image|Mission|Description|Availability|Rewards?|Unlocked after|Chapter \d+|\*.*)$/.test(line)) continue;
    if (m && (chapter || line.length >= 45)) { m.about = m.about ? `${m.about} ${line}` : line; continue; }
    if (line.length >= 60) continue;
    m = { title: line, ...(chapter || { chapter: null, chapterName: group }), order: out.size, giver, about: null };
    if (!out.has(titleKey(line))) out.set(titleKey(line), m);
  }
  return out;
}
let all = null;
export function storyMissions() {
  if (all) return all;
  const pages = [...candidates()].filter(p => (p.categories || []).includes('Gameplay in GTA VI')), listed = chaptersOf(localPage(LIST)?.text || '');
  const out = new Map([...listed].map(([k, m]) => [k, { ...m, kind: m.chapter === null ? 'side' : 'story' }]));
  for (const p of pages) {
    const i = p.infobox || {}, key = titleKey(p.title), kind = { storyline: 'story', side: 'side', sidemission: 'side' }[i.type];
    if (!kind && !out.has(key)) continue;
    const m = out.get(key) || { title: plainTitle(p.title), chapter: null, chapterName: null, order: 1000, giver: null, about: null, kind };
    const objectives = (/==Objectives==\n([\s\S]*?)(?:\n==|$)/.exec(p.text)?.[1] || '').split('\n').map(l => l.replace(/^[*#:\s]+/, '').trim()).filter(Boolean);
    out.set(key, { ...m, giver: m.giver || people(i.for), who: people(i.protagonists), where: people(i.location), target: people(i.target), after: people(i.unlockedby), opens: people(i.unlocks), objectives, sort: (p.categories || []).filter(c => /^(Final|Intro)/.test(c)).join(' '), url: p.url, text: p.text.split('\n==Navigation')[0] });
  }
  return all = [...out.values()].sort((a, b) => a.order - b.order);
}

const STOP = new Set('a an the of to in on at with for and or where which that this what is are was i me my we you your player mission missions quest job start begin play do bring go take put launch run please want one story gta game when has have about called named beat there it its first next by from get gets got one your'.split(' '));
// Words for the same thing: what somebody asks for, and what the pages say.
const SAME = [['boat', 'boats', 'yacht', 'ship', 'speedboat', 'jetski', 'marina', 'vessel'], ['plane', 'airplane', 'aircraft', 'jet', 'seaplane', 'fly', 'pilot'], ['helicopter', 'heli', 'chopper'], ['car', 'cars', 'vehicle'], ['bike', 'motorcycle', 'motorbike'], ['bank', 'heist', 'robbery', 'rob', 'vault'], ['shop', 'store', 'boutique'], ['police', 'cop', 'cops', 'impound'], ['drug', 'drugs', 'acid', 'coke', 'cocaine'], ['gun', 'guns', 'weapon', 'weapons', 'longarm', 'ammu'], ['house', 'home', 'apartment'], ['repair', 'repairs', 'fix'], ['jail', 'prison'], ['final', 'last', 'ending'], ['buy', 'purchase'], ['chase', 'pursue', 'pursuit']];
const stem = w => w.length > 4 ? w.replace(/(?:ies)$/, 'y').replace(/(?:ing|ed|es|s)$/, '') : w;
const wordsOf = t => norm(t).split(' ').filter(Boolean);
const FIELDS = [['title', 10], ['giver', 5], ['target', 5], ['about', 4], ['where', 4], ['sort', 12], ['objectives', 3], ['who', 2], ['text', 1]];
// Missions that fit the words, best first. A word that few missions hold says more than one that many do.
export function rankMissions(words, list) {
  const key = titleKey(words), asked = [...new Set(wordsOf(words).filter(w => !STOP.has(w)))];
  const sets = list.map(m => FIELDS.map(([f, weight]) => [new Set(wordsOf([].concat(m[f] ?? '').join(' ')).map(stem)), weight]));
  const terms = asked.map(w => [...new Set([w, ...(SAME.find(s => s.some(x => stem(x) === stem(w))) || [])])].map((x, i) => [stem(x), i ? 0.6 : 1]));
  const hit = (set, term) => Math.max(0, ...set.flatMap(([words, weight]) => term.map(([x, share]) => words.has(x) ? weight * share : 0)));
  const rare = terms.map(term => Math.log(1 + list.length / (1 + sets.filter(s => hit(s, term) > 0).length)));
  return list.map((m, i) => {
    if (key && titleKey(m.title) === key) return { m, score: 1000, words: asked };
    const got = terms.map(t => hit(sets[i], t)), found = got.filter(Boolean).length;
    return { m, score: found ? got.reduce((n, v, j) => n + v * rare[j], 0) * (found / terms.length) ** 2 : 0, words: asked.filter((_, j) => got[j]) };
  }).filter(r => r.score > 0).sort((a, b) => b.score - a.score || a.m.order - b.m.order);
}
