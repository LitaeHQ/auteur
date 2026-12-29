// node tools/check/check-help.mjs   (game or simulator running)
// For a set of goals: the answer help shows, and what running the query it prints returns. They have to be the same.
import * as K from '../../mcp/knowledge/index.mjs';
import { LanguageHost } from '../../mcp/lang/host.mjs';
import { Observed } from '../../mcp/lang/observed.mjs';
await K.ready();
const host = new LanguageHost();
import { cases, near, meaning, apiGoals } from '../../mcp/knowledge/goals.mjs';
let missed = 0;  // reference lookups first: they need no game
for (const [goal, want] of apiGoals) {
  const top = K.search(goal, { kinds: 'api', limit: 3 }).map(x => x.id);
  if (!top.includes(want)) { missed++; console.error('NOT FOUND', goal, want, top); }
}
console.log(apiGoals.length + ' reference goals, ' + missed + ' not found');
const status = await host.run('return await game.status()');
if (!status.ok) throw Error(status.error);
new Observed(status.value.build).applyTo(K);
let bad = missed;
for (const item of cases) {
  const [goal] = item;
  const q = K.readGoal(goal, { near })[0];
  const shown = K.orient(goal, {near}).text;
  if (!meaning(K,q,item) || !shown.includes(q.text) || q.unread.some(x=>!shown.includes(x))) {
    console.error('Wrong interpretation:',goal,q?.text,q?.unread); bad++; continue;
  }
  const r = await host.run('return ' + q.text.replace('{','{"explain":true,'), {timeoutMs:120000});
  const v = r.value;
  const equal = (a,b) => JSON.stringify(a)===JSON.stringify(b);
  if (!r.ok && /connection|reach the game/.test(r.error)) throw Error('Stopped at ' + goal + ': ' + r.error);
  const expected = K.select(q.kind, JSON.parse(q.text.slice(q.text.indexOf('{'),-1)));
  const same = r.ok && v.askedTheGame === 0 && (q.live ?
    q.rows === null && shown.includes('Run the query') && expected.matched === v.matched &&
    expected.ranked === v.ranked && equal(expected.rows.map(x=>x.id),v.rows.map(x=>x.id)) :
    q.total === v.matched && q.ranked === v.ranked &&
    (q.group ? equal(q.groups,v.groups) : equal(q.rows.map(x=>x.id),v.rows.map(x=>x.id)) && q.rows.every(x=>shown.includes('['+x.id+']'))));
  if (!same) { bad++; console.error('DIFFERENT',goal,q.text,r.error || [q.total,v?.matched,q.ranked,v?.ranked]); }
}
console.log((cases.length+apiGoals.length)+' goals, '+bad+' differences or misses');
process.exit(bad ? 1 : 0);
