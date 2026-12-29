// node tools/check/check-examples.mjs [regex of call names] [--part 1/8]
// Runs the documented example of every call that acts on the running game, as written, each in a language of its own. An
// example that ends in an error fails; one that says itself that less happened than asked ("partial", "dispatched") is
// listed as NOT SHOWN, unless tools/check/examples-may.json gives the reason why it can't say more. Needs the game
// (tools/game.ps1 start -Wait), changes what is around the player, and takes about a quarter of an hour for all.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { API } from '../../mcp/lang/api.mjs';
import { isCore } from '../../mcp/lang/areas.mjs';
import { LanguageHost } from '../../mcp/lang/host.mjs';

// What a run needs that the words of an example can't show by themselves.
const AFTER = { 'me.switchTo': r => (r.value?.switched && r.value.character ? `await me.switchTo(${JSON.stringify(/jason/i.test(r.value.character) ? 'Lucia' : 'Jason')})` : 'return 1') };
// Examples whose honest answer is not "verified", each with the reason. Anything else that says partial, dispatched,
// failed, refused or unsupported is listed as NOT SHOWN and counts against the run.
const MAY = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'examples-may.json'), 'utf8'));

// The examples save setups and notes: never among the user's own.
process.env.AUTEUR_SETUP = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-examples-'));
const root = path.join(import.meta.dirname, '..', '..'), argv = process.argv.slice(2), at = argv.indexOf('--part');
const [part, of] = at < 0 ? [1, 1] : argv.splice(at, 2)[1].split('/').map(Number);
if (!(part >= 1 && part <= of)) { console.error('--part 1/8'); process.exit(2); }
const only = argv[0] ? new RegExp(argv[0]) : null;
const list = API.filter(a => isCore(a.name) && a.example && (!only || only.test(a.name))).filter((_, i) => i % of === part - 1);
// One process for all, a new language for each: nothing an example leaves in its variables or its agent helps the next one.
const run = async (js, seconds) => {
  const host = new LanguageHost(), began = Date.now();
  try { return { ...(await host.run(js, { timeoutMs: seconds * 1000 })), ms: Date.now() - began }; }
  catch (e) { return { ok: false, error: e.message, ms: Date.now() - began }; }
  finally { await host.worker?.terminate(); }
};
const TIDY = 'await me.leave().catch(() => {}); await cam.release().catch(() => {}); await game.stopJob().catch(() => {}); await law.clear().catch(() => {}); const l = await spawn.recent().catch(() => []); for (const e of [...(l.entities ?? l)]) await (e.entity ?? e).delete?.().catch(() => {}); await prefab.list().then(async a => { for (const x of a) await (await prefab.get(x.name)).delete().catch(() => {}) }).catch(() => {}); return { at: await me.pos() }';
const home = (await run(TIDY, 30)).value;
if (!home?.at) { console.error('The game does not answer: tools/game.ps1 start -Wait'); process.exit(2); }
// What an example says of its own effect: the state of its answer, and of everything the script checked itself.
const said = r => {
  const v = r.value, failed = (r.checks || []).filter(c => !c.ok).map(c => c.label);
  if (failed.length) return `its own check failed: ${failed.join('; ')}`;
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    const state = typeof v.state === 'string' ? v.state : null;
    if (/^(partial|dispatched|failed|refused|unsupported|unavailable|blocked|timed_out)$/.test(state || '') || v.ok === false) return `${state ?? 'not ok'}: ${v.reason || (v.problems || v.warnings || []).slice?.(0, 2).join('; ') || 'no reason given'}`;
  }
  return null;
};
const report = [];
for (const a of list) {
  const r = await run(a.example, 90), error = r.ok ? null : String(r.error), less = r.ok ? said(r) : null, may = less && MAY[a.name];
  report.push({ name: a.name, ms: r.ms, error, less, ...(may ? { may } : {}), value: JSON.stringify(r.value ?? null).slice(0, 1500) });
  console.log(`${error ? 'FAIL     ' : less ? (may ? 'as known ' : 'NOT SHOWN') : 'ok       '} ${a.name}  ${r.ms} ms${error || less ? '  ' + (error || less).replace(/\s+/g, ' ').slice(0, 300) : ''}${may ? `  (${may})` : ''}`);
  if (AFTER[a.name]) await run(AFTER[a.name](r), 60);
  const now = (await run(TIDY, 30)).value?.at;
  if (now && Math.hypot(now[0] - home.at[0], now[1] - home.at[1]) > 40) await run(`await me.teleport(${JSON.stringify(home.at)}, { exact: true })`, 30);
}
const file = path.join(process.env.AUTEUR_DATA || path.join(root, 'mcp/data'), `examples${only ? '-some' : of > 1 ? `-${part}of${of}` : ''}.json`);
fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(report, null, 1));
const bad = report.filter(r => r.error).length, open = report.filter(r => r.less && !r.may).length, known = report.filter(r => r.may).length;
console.log(`${report.length} examples run as written: ${report.length - bad - open - known} did what they say, ${known} end in the lesser state that is known and explained, ${open} say less than that, ${bad} ended in an error (${file})`);
process.exit(bad || open ? 1 : 0);
