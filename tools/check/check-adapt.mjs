// The way to a build this Auteur was not made with, shown in the running game although there is one build only: the addon is
// told not to use its built-in description, game.adapt() makes one from the game's exe, and every part has to work from it.
//
//   node tools/check/check-adapt.mjs [--parts doors,story] [--again 1] [--out file.json]
//   node tools/check/check-adapt.mjs --compare "more of people" --times 5
//     that check alone, five times from the file and five times with the built-in description: for one that fails now and then
//
//   1  the fingerprints are taken with the built-in description (they hold no address), as a computer does before an update
//   2  the built-in description is withheld: every part is off, and game.adapt() is what the errors name
//   3  one call, game.adapt(): every part is on, from the file
//   4  the checks of tools/lib/adapt-checks.mjs run, at least one for each part
//   5  what failed runs once more from the file, then with the built-in description: a check that fails there too says
//      nothing about the file
// At the end the game is as it was: the file is deleted and the built-in description is back. Like verify.mjs --all it moves
// the player, makes and deletes things, and starts a mission that it gives up.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Bridge } from '../../mcp/bridge.mjs';
import { LanguageHost } from '../../mcp/lang/host.mjs';
import { FIRST, PART_CHECKS } from '../lib/adapt-checks.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..'), args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i < 0 ? d : args[i + 1]; };
const wanted = opt('parts', '').split(',').filter(Boolean), again = Number(opt('again', 1)), compare = opt('compare', ''), times = Number(opt('times', 5)), out = opt('out', path.join(root, 'build', 'check-adapt.json'));
for (const p of wanted) if (!PART_CHECKS[p]) { console.error(`No part ${p}. Parts: ${Object.keys(PART_CHECKS).join(', ')}`); process.exit(2); }
const report = { at: new Date().toISOString(), steps: [] };
let wrong = 0;
const say = (ok, what, more) => { if (!ok) wrong++; console.log(`${ok ? 'ok   ' : 'WRONG'} ${what}`); report.steps.push({ ok, what, ...more }); fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, JSON.stringify(report, null, 1)); };

const bridge = new Bridge();
await bridge.connect();
const h = bridge.hello;
if (h.simulator) { console.error('This needs the game: the simulator has none of its code.'); process.exit(2); }
const parts = async () => (await bridge.request('build.parts')).value;
const offOf = p => p.parts.filter(x => !x.on).map(x => `${x.part}: ${x.why}`);
const file = path.join(h.mods_dir, `Auteur.build-${h.game_build}.txt`), tried = path.join(h.mods_dir, `Auteur.tried-${h.game_build}.txt`);
async function reload() {
  const { instance, pid } = bridge.hello;
  await bridge.request('reload');
  bridge.close();
  for (const end = Date.now() + 30000; Date.now() < end;) {
    await new Promise(r => setTimeout(r, 250));
    try { await bridge.connect(); } catch { continue; }
    if (bridge.hello.pid !== pid) throw new Error('the game was started anew meanwhile');
    if (bridge.hello.instance !== instance) return;
    bridge.close();
  }
  throw new Error('the addon did not come back');
}
// A server of its own each time, as an agent's is: it has to notice by itself what the addon is.
async function script(code, seconds = 60) {
  const host = new LanguageHost();
  try { return await host.run(code, { timeoutMs: seconds * 1000, whole: true }); } catch (e) { return { ok: false, error: e.message }; } finally { host.worker?.terminate(); }
}
async function status() {
  const host = new LanguageHost();
  try { const r = await host.ask('status'); return r.text ?? String(r); } catch (e) { return e.message; } finally { host.worker?.terminate(); }
}
function verify(pieces) {
  return new Promise(done => {
    let text = '';
    const child = spawn(process.execPath, [path.join(root, 'tools/check/verify.mjs'), '--all', '--only', [...new Set(pieces)].join(',')], { cwd: root, windowsHide: true });
    for (const s of [child.stdout, child.stderr]) { s.setEncoding('utf8'); s.on('data', t => { text += t; process.stdout.write(t); }); }
    child.on('close', () => done({ text, ran: [...text.matchAll(/^(pass|FAIL)  (.*?)\s+\d+ ms /gm)].map(m => ({ ok: m[1] === 'pass', name: m[2].trim() })), notHere: [...text.matchAll(/^n\/a   (.*)$/gm)].map(m => m[1]) }));
  });
}
// A game that went away fails every check that comes after: that says nothing about the file, and is told as what it is.
let ended = null;
async function here() { try { await parts(); } catch { try { bridge.close(); await bridge.connect(); await parts(); } catch (e) { throw new Error(`the game went away during the checks (${e.message.split(':')[0]}): run this again`); } } }
// The piece that chose a check names it exactly; the longest piece of a name can be in ten others ("each read by another way").
const KNOWN = [FIRST, ...Object.values(PART_CHECKS).flat()];
async function rounds() { const list = []; for (let i = 0; i < times; ++i) { const v = await verify([compare]); list.push(v.ran.length > 0 && v.ran.every(r => r.ok)); await here(); } return list; }
const piecesOf = names => names.map(n => KNOWN.find(p => n.includes(p)) ?? n.split(',').sort((a, b) => b.length - a.length)[0].trim());

const home = await parts();
if (home.withheld || home.from === 'file') { console.error('The addon already works from a file: node tools/check/check-adapt.mjs needs a game that runs on the built-in description.'); process.exit(2); }
report.build = h.game_build; report.home = { on: home.on, of: home.of, off: offOf(home) };
say(home.known && home.on === home.of, `with the built-in description ${home.on} of ${home.of} parts are on`, { off: offOf(home) });
try {
  const p = await script('return await game.adapt({ prepare: true })', 300);
  say(p.ok && p.value.state === 'prepared', `the fingerprints of this build are there (${p.ok ? p.value.why ?? (p.value.functions ? p.value.functions + ' functions' : p.value.state) : p.error})`);
  fs.rmSync(file, { force: true }); fs.rmSync(tried, { force: true });
  await bridge.request('build.withhold', { on: true });
  await reload();
  const none = await parts();
  say(!none.known && none.on === 0, `withheld: ${none.on} of ${none.of} parts are on`);
  report.status = await status();
  say(/game\.adapt/.test(report.status), 'status names game.adapt() as the next step');
  const a = await script('return await game.adapt()', 300);
  report.adapt = a.ok ? a.value : a.error;
  say(a.ok && a.value.on === a.value.of && a.value.from === 'file', a.ok ? `game.adapt(): ${a.value.state}, ${a.value.on} of ${a.value.of} parts on, ${a.value.found?.addresses} addresses, ${a.value.found?.fields} fields, ${Math.round(a.value.ms / 1000)} s` : `game.adapt(): ${a.error}`, { off: a.value?.off });
  if (a.ok && a.value.from === 'file') {
    report.file = fs.readFileSync(file, 'utf8');
    if (compare) { report.compare = { check: compare, file: await rounds() }; await here(); }
    const pieces = compare && !wanted.length ? [FIRST] : [FIRST, ...Object.entries(PART_CHECKS).filter(([p]) => !wanted.length || wanted.includes(p)).flatMap(([, c]) => c)];
    const run = await verify(pieces);
    report.checks = run.ran; report.notHere = run.notHere;
    let failed = run.ran.filter(r => !r.ok).map(r => r.name);
    report.failed = failed;
    await here();
    for (let i = 0; i < again && failed.length; ++i) {
      const more = await verify(piecesOf(failed));
      (report.again ??= []).push(more.ran);
      report.failed = failed = failed.filter(n => !more.ran.some(r => r.name === n && r.ok));
      await here();
    }
    const after = await parts();
    report.after = { on: after.on, of: after.of, off: offOf(after), trial: Object.fromEntries(after.parts.filter(x => x.trial).map(x => [x.part, x.trial])), code: after.code };
    say(after.from === 'file' && after.on === after.of, `after the checks ${after.on} of ${after.of} parts are on, still from the file`, { off: offOf(after) });
  }
} catch (e) { ended = e.message; say(false, `it ended in: ${e.message}`); } finally {
  try {
    if (!bridge.connected()) await bridge.connect();
    fs.rmSync(file, { force: true }); fs.rmSync(tried, { force: true });
    await bridge.request('build.withhold', { on: false });
    await reload();
    const back = await parts();
    say(back.on === home.on && back.from !== 'file', `the built-in description is back: ${back.on} of ${back.of} parts on`);
  } catch (e) { say(false, `the built-in description was not put back (${e.message}): restart the game`); }
}
if (report.compare && !ended) {
  try { report.compare.builtIn = await rounds(); } catch (e) { ended = e.message; }
  const n = l => l?.filter(Boolean).length ?? 0, c = report.compare;
  say(!ended && n(c.file) > 0, `"${compare}" passed ${n(c.file)} of ${times} times from the file, ${n(c.builtIn)} of ${times} with the built-in description`);
}
if (report.failed?.length && !ended) {
  const without = await verify(piecesOf(report.failed)), same = report.failed.filter(n => without.ran.some(r => r.name === n && !r.ok)), only = report.failed.filter(n => !same.includes(n));
  report.failAnyway = same; report.failWithFileOnly = only;
  if (same.length) console.log(`note  these fail with the built-in description too: ${same.join(' | ')}`);
}
if (report.checks) say(!ended && report.checks.length > 0 && !(report.failWithFileOnly?.length), `${report.checks.length - (report.failed?.length ?? 0)} of ${report.checks.length} checks passed from the file${report.failWithFileOnly?.length ? `, and these fail with it alone: ${report.failWithFileOnly.join(' | ')}` : ''}`);
console.log(`\n${wrong ? wrong + ' wrong' : 'All as it should be'}. Written to ${path.relative(root, out)}`);
process.exit(wrong ? 1 : 0);
