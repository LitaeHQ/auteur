// node tools/check/check-player-asks.mjs [--held] [--why "a request"]   (no game needed)
// The requests of mcp/knowledge/player_asks.mjs, answered by help as the tool answers with the game closed. For a request of
// n steps: every step has its call among the first n + 2 ("in three" for a single request) or n + 4 ("in five"), and whether
// they stand in the order they are needed. For one that is not possible: whether the answer says so. Prints the misses of the
// half that may be looked at; the held-back half prints numbers only (--held shows its misses too: only when the work is done).
// --why shows how one request is read, and the calls and phrases it is most like: look there before you add a phrase.
import { pathToFileURL } from 'node:url';
import * as K from '../../mcp/knowledge/index.mjs';
import { explain, stepsIn } from '../../mcp/knowledge/api_search.mjs';
import { ideas } from '../../mcp/knowledge/everyday.mjs';
import { API } from '../../mcp/lang/api.mjs';
import { orient } from '../../mcp/lang/assist.mjs';
import { commandEntry } from '../../mcp/lang/scene-routes.mjs';
import { HELD, LOOKED } from '../../mcp/knowledge/player_asks.mjs';
import { MORE } from './more-player-asks.mjs';
import { callsIn, closed } from './check-plain-goals.mjs';

const entryOf = n => { const a = commandEntry(API, n) || API.find(x => x.name === n); if (!a) throw new Error(`the reference has no ${n}`); return a; };
export const SAYS_NO = /^Not possible/m;

export async function measureAsks(asks) {
  const out = { asks: asks.length, first: 0, three: 0, five: 0, several: 0, ordered: 0, no: 0, saidNo: 0, wrongNo: 0, slowest: 0, ms: 0, misses: [] };
  for (const [ask, want] of asks) {
    const t = performance.now(), text = await orient(closed, ask), ms = performance.now() - t;
    out.ms += ms / asks.length; out.slowest = Math.max(out.slowest, ms);
    const found = callsIn(text), whole = found.length ? null : API.find(a => text.startsWith(a.sig));  // one word that names a call prints that one in full
    const calls = whole ? [whole] : found, names = calls.slice(0, 7).map(a => a.name), no = SAYS_NO.test(text);
    if (want === '!') {
      out.no++;
      if (no) { out.saidNo++; out.first++; out.three++; out.five++; } else out.misses.push({ ask, want, got: names, at: [] });
      continue;
    }
    if (no) out.wrongNo++;
    const steps = want.split(' > ').map(s => s.split('|').map(entryOf)), at = steps.map(w => calls.findIndex(a => w.includes(a)));
    const within = n => at.every(i => i >= 0 && i < n), ordered = at.every((i, k) => i >= 0 && (!k || i >= at[k - 1]));
    if (at[0] === 0) out.first++;
    if (within(steps.length + 2)) out.three++;
    if (within(steps.length + 4)) out.five++;
    if (steps.length > 1) { out.several++; if (ordered) out.ordered++; }
    if (!within(steps.length + 2) || (steps.length > 1 && !ordered) || no) out.misses.push({ ask, want, got: names, at, no });
  }
  return out;
}
const pc = (n, of) => `${n}/${of} (${(100 * n / of).toFixed(1)} %)`;
const why = process.argv.indexOf('--why');
if (import.meta.url === pathToFileURL(process.argv[1] || '').href && why > 0) {
  await K.ready();
  for (const step of stepsIn(process.argv[why + 1])) {
    console.log(`${step}\n  read as: ${[...ideas(step)].map(([k, x]) => k + ' ' + x.toFixed(2)).join(', ')}`);
    for (const x of explain(step).slice(0, 8)) console.log(`  ${x.s.toFixed(1).padStart(5)}  ${x.a.name}  like "${(x.phrase || '').trim()}" ${x.near.toFixed(2)}, words of the reference ${x.lex.toFixed(0)}`);
  }
} else if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  await K.ready();
  await measureAsks(LOOKED.slice(0, 5));  // warm
  for (const [title, asks] of [['looked at', LOOKED], ['held back', HELD], ['written later', MORE]]) {
    const r = await measureAsks(asks);
    console.log(`${title}: first ${pc(r.first, r.asks)}, in three ${pc(r.three, r.asks)}, in five ${pc(r.five, r.asks)}; of several steps ${r.ordered}/${r.several} in order; not possible said for ${r.saidNo}/${r.no}, wrongly for ${r.wrongNo}; ${r.ms.toFixed(1)} ms each, slowest ${r.slowest.toFixed(0)} ms`);
    if (asks !== HELD || process.argv.includes('--held')) for (const m of r.misses) console.log(`  ${m.ask} -> ${m.want}\n      at ${m.at.map(i => i + 1).join(',') || '-'}${m.no ? ' SAID NO' : ''}: ${m.got.join(', ')}`);
  }
}
