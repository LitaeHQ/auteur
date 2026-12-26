// The story's checks one after the other in one game, with everything they log and what each found:
//   node tools/check/check-story.mjs [words of check names, comma separated] [--no-orders] [--pics folder]
// They start, fail, leave and pass missions: only for a game whose save may be thrown away, and which is started again from
// its save afterwards. The first mark of a run ("story before") is then the same as the first mark of the run before it.
// These are the checks of mcp/lang/modules/story.mjs themselves; tools/check/verify.mjs runs them too, but shortens their logs.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { LanguageHost } from '../../mcp/lang/host.mjs';
import { checks } from '../../mcp/lang/modules/story.mjs';
import { imageWriter } from '../save-image.mjs';

const args = process.argv.slice(2), at = args.indexOf('--pics');
if (at >= 0) process.chdir(args.splice(at, 2)[1]);  // where the pictures go
const words = (args.find(a => !a.startsWith('--')) || 'refuses without confirm,is started,money goes in').split(',');
const LIMIT_MS = 170000, STATE = 'const r = await story.running(), s = await story.status(); return { mission: r.mission?.title ?? null, ticking: s.flow?.ticking, activeNodes: s.flow?.activeNodes, savesHeld: s.savesHeld, health: await me.health() }';
const host = new LanguageHost(), save = imageWriter(), fails = [];
const show = v => typeof v === 'string' ? v : JSON.stringify(v);
const state = async when => { const r = await host.run(STATE, { timeoutMs: 20000 }).catch(e => ({ ok: false, error: e.message })); console.log(`-- ${when}:`, r.ok ? show(r.value) : r.error); return r.ok; };
for (const c of checks.filter(c => words.some(w => c.name.includes(w)))) {
  // A game that no longer answers is not asked the rest: every further check would only wait for its limit.
  if (!await state('before')) { fails.push(`${c.name}: not run, the game does not answer`); break; }
  console.log(`== ${c.name}`); const t0 = Date.now();
  const r = await host.run(c.code, { timeoutMs: LIMIT_MS }).catch(e => ({ ok: false, error: e.message }));
  for (const l of r.logs || []) console.log('  ', show(l));
  for (const x of r.checks || []) console.log(`   ${x.ok ? 'PASS' : 'FAIL'}  ${x.label}${x.ok ? '' : '  got ' + show(x.got ?? null)}`);
  for (const i of r.images || []) { try { console.log('  ', show(save(i))); } catch (e) { console.log('   picture not saved:', e.message); } }
  const ok = r.ok && r.value === true && (r.checks || []).length > 0 && r.checks.every(x => x.ok); if (!ok) fails.push(c.name);
  console.log(`${ok ? 'pass' : 'FAIL'}  ${c.name}  ${((Date.now() - t0) / 1000).toFixed(1)} s${r.ok ? '' : '\n   ' + r.error}`);
}
// Last, with a mission that is still on offer after the others.
if (!args.includes('--no-orders')) {
  const r = spawnSync(process.execPath, [fileURLToPath(new URL('./check-story-orders.mjs', import.meta.url)), 'Lab Fees'], { encoding: 'utf8', timeout: LIMIT_MS });
  console.log(`== orders of a client that left\n${r.stdout}${r.stderr}`); if (r.status !== 0) fails.push('orders of a client that left');
  const v = spawnSync(process.execPath, [fileURLToPath(new URL('./check-story-saves.mjs', import.meta.url))], { encoding: 'utf8', timeout: LIMIT_MS });
  console.log(`== a changed story and the save\n${v.stdout}${v.stderr}`); if (v.status !== 0) fails.push('a changed story and the save');
}
await state('at the end');
console.log(fails.length ? `FAILED ${fails.length}: ${fails.join('; ')}` : 'all passed');
process.exit(fails.length ? 1 : 0);
