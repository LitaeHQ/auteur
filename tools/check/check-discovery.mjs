// node tools/check/check-discovery.mjs [--verbose]   (no game needed)
// Does help(goal) put the right call in front of the agent? Reads the "Calls" and "Plan" parts of the answer to
// each goal of mcp/knowledge/discovery_goals.mjs, and also runs find(kind: api). Fails when fewer than 95% are named (80% of the
// goals nobody tuned on).
import { line } from '../../mcp/lang/card.mjs';
import * as K from '../../mcp/knowledge/index.mjs';
import { API } from '../../mcp/lang/api.mjs';
import { commandEntry } from '../../mcp/lang/scene-routes.mjs';
import { TUNE, HELD, FRESH, LATER, BODY, HAUL, ORDINARY } from '../../mcp/knowledge/discovery_goals.mjs';
await K.ready();
const verbose = process.argv.includes('--verbose');
const named = n => commandEntry(API, n) || API.find(a => a.name === n.split('.')[0]) || null;
let bad = 0;
for (const [title, set] of [['tuned on', TUNE], ['written with it', HELD], ['fresh', FRESH], ['later', LATER], ['bodies', BODY], ['hauling and flying', HAUL], ['ordinary people', ORDINARY]]) {
  let hit = 0, first = 0, found = 0, ms = 0, told = 0, listed = 0;
  for (const [goal, want] of set) {
    const wants = want.split('|').map(named).filter(Boolean);
    if (!wants.length) { console.error('no such call in the reference:', want); bad++; continue; }
    const t = performance.now();
    const { text, sure } = K.orient(goal, {});
    ms += performance.now() - t;
    const calls = (text.split('Calls (current API')[1] || '').split('\n').slice(1).filter(l => !l.startsWith('      ')).map(s => s.trim());  // without the texts of the calls
    const at = calls.findIndex(c => wants.some(w => c.startsWith(w.sig.slice(0, 40)) || c.startsWith(line(w).trim().slice(0, 30))));
    const ok = at >= 0 && at < 7;
    if (ok) hit++;
    else if (!sure) told++;
    if (!sure) listed++;
    if (at >= 0 && at < 3) first++;
    if (K.search(goal, { kinds: 'api', limit: 5, relax: true }).some(h => wants.some(w => h.id === w.name || named(h.id) === w))) found++;
    if (!ok || verbose) console.log(`${ok ? 'at ' + (at + 1) : sure ? 'MISSED' : 'UNSURE, all calls listed'}  ${goal}  -> ${want}   got: ${calls.slice(0, 5).map(c => c.split(/[( ]/)[0]).join(', ')}`);
  }
  console.log(`${title}: help named the call for ${hit}/${set.length} (in the first three for ${first}); ${told} more with the full list of calls instead (added to ${listed} answers); find(kind: api) for ${found}; ${(ms / set.length).toFixed(1)} ms each`);
  if (hit / set.length < (set === FRESH || set === LATER || set === BODY || set === HAUL || set === ORDINARY ? 0.8 : 0.95)) bad++;
}
process.exit(bad ? 1 : 0);
