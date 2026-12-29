// node tools/check/check-plain-goals.mjs [--verbose] [--all]   (no game needed)
// The goals of mcp/knowledge/plain_goals.mjs, answered by help (as the tool answers it with the game closed) and by
// find(kind: "api"): how often an expected call is the first, and among the first five. Prints the misses of the part
// that may be looked at; the held-back part prints numbers only (--all shows its misses too: only when the work is done).
import { pathToFileURL } from 'node:url';
import * as K from '../../mcp/knowledge/index.mjs';
import { API } from '../../mcp/lang/api.mjs';
import { orient } from '../../mcp/lang/assist.mjs';
import { commandEntry } from '../../mcp/lang/scene-routes.mjs';
import { HELD_BACK, LOOKED_AT } from '../../mcp/knowledge/plain_goals.mjs';

// The parts of the engine that help asks, with the game closed.
export const closed = { hello: () => Promise.reject(new Error('The game is closed.')), know: async () => K,
  evidence: () => ({ verified: {}, warnings: [] }), natives: { list: [{}], load() {}, search: () => [], signature: () => '' }, trust: () => '' };
const entryOf = n => commandEntry(API, n) || API.find(a => a.name === n) || null;
const firstName = l => /^\s*(?:- )?(?:\[[^\]]*\]\s*)?(?:await )?([A-Za-z]\w*(?:\.\w+)*)/.exec(l)?.[1];
// The calls an answer of help names, in order: its "Calls" part, or its leads when it answers with those alone.
export function callsIn(text) {
  const part = /^Offline production leads/.test(text) ? text : text.split('Calls (current API')[1]?.split(/\n(?=\S)/)[0] ?? '';
  return part.split('\n').slice(1).filter(l => !/^ {4}/.test(l)).map(l => {  // deeper lines are a call's text, not a call
    const n = firstName(l), said = l.trim();
    // A line of the list is an entry's signature, cut: the entry whose signature agrees with it longest.
    const own = API.filter(a => said.startsWith(a.sig.slice(0, 40))).sort((a, b) => b.sig.slice(0, 40).length - a.sig.slice(0, 40).length)[0];
    return own || (n && entryOf(n));
  }).filter(Boolean);
}
export async function measure(goals) {
  const out = { goals: goals.length, help1: 0, help5: 0, find1: 0, find5: 0, misses: [] };
  for (const [goal, want] of goals) {
    const wants = want.split('|').map(entryOf);
    if (wants.includes(null)) throw new Error(`the reference has no ${want}`);
    const calls = callsIn(await orient(closed, goal)), at = calls.findIndex(a => wants.includes(a));
    const found = K.search(goal, { kinds: 'api', limit: 5, relax: true }).map(h => entryOf(h.id)), fat = found.findIndex(a => wants.includes(a));
    if (at === 0) out.help1++;
    if (at >= 0 && at < 5) out.help5++;
    if (fat === 0) out.find1++;
    if (fat >= 0) out.find5++;
    if (at !== 0 || fat !== 0) out.misses.push({ goal, want, at, fat, help: calls.slice(0, 5).map(a => a.name), find: found.map(a => a?.name) });
  }
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  await K.ready();
  await measure(LOOKED_AT.slice(0, 5));  // warm
  for (const [title, goals] of [['looked at', LOOKED_AT], ['held back', HELD_BACK]]) {
    const t = performance.now(), r = await measure(goals), ms = (performance.now() - t) / goals.length;
    console.log(`${title} (${r.goals}): help first ${r.help1}, in five ${r.help5}; find first ${r.find1}, in five ${r.find5}; ${ms.toFixed(1)} ms a goal`);
    if (goals === LOOKED_AT || process.argv.includes('--all')) for (const m of r.misses) if (process.argv.includes('--verbose') || m.at < 0 || m.at > 4)
      console.log(`  ${m.at < 0 ? 'not named' : 'at ' + (m.at + 1)}: ${m.goal} -> ${m.want}\n      help: ${m.help.join(', ')}\n      find: ${m.find.join(', ')}`);
  }
}
