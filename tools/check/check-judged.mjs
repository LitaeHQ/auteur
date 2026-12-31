// The planning tools hold what they are handed against rules of their own, so the signature alone does not show whether a
// wrong value is refused (tools/check/check-options.mjs shows it for the other calls). Here every one of them is made as an
// example, a check or a test makes it, and then with each value wrong in turn: does it refuse it, or say that it counted for
// nothing? No game.
//   node tools/check/check-judged.mjs [--only names] [--tests] [--at-once 4] [--list what] [--out file.json]
// --tests: calls that no example and no check makes are tried in the offline tests that make them (some minutes more).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = fileURLToPath(import.meta.url), root = path.join(path.dirname(here), '..', '..'), url = p => pathToFileURL(path.join(root, p)).href;
const value = (n, or) => { const i = process.argv.indexOf('--' + n); return i < 0 ? or : process.argv[i + 1]; };

if (process.argv[2] === '--worker') {
  const { Engine } = await import(url('mcp/lang/engine.mjs')), { API } = await import(url('mcp/lang/api.mjs')), { MODULES } = await import(url('mcp/lang/modules.mjs')), { isCore } = await import(url('mcp/lang/areas.mjs'));
  process.on('unhandledRejection', () => {});
  const engine = new Engine(), running = globalThis[Symbol.for('auteur.judging')];
  const codes = [...API.filter(a => a.example && !a.dynamic && !isCore(a.name)).map(a => a.example), ...MODULES.flatMap(m => m.checks).filter(c => !/\b(game|sim)\b/.test(String(c.in))).map(c => c.code)];
  for (const code of codes) { await engine.run(code, { timeoutMs: 30000 }).catch(() => {}); await Promise.all(running); }
  process.exit(0);
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-judged-')), dir = path.join(tmp, 'rows'), n = Number(value('at-once', 4));
fs.mkdirSync(dir);
const env = more => ({ ...process.env, AUTEUR_PIPE: `\\\\.\\pipe\\auteur-nobody-${process.pid}`, AUTEUR_JUDGE: dir, ...more });
const start = (args, e, cwd) => new Promise(done => spawn(process.execPath, args, { cwd, env: e, windowsHide: true, stdio: 'ignore' }).on('close', done));
const rowsNow = () => fs.readdirSync(dir).flatMap(f => fs.readFileSync(path.join(dir, f), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)));
const hook = url('tools/lib/judge-calls.mjs'), t0 = Date.now();
process.env.AUTEUR_PIPE = `\\\\.\\pipe\\auteur-nobody-${process.pid}`;
const { Engine } = await import('../../mcp/lang/engine.mjs'), { isCore } = await import('../../mcp/lang/areas.mjs'), { takenBy } = await import('../../mcp/lang/accepts.mjs');
const engine = new Engine(); await engine.run('return 1');
const only = value('only')?.split(',');
const all = [...engine.live].filter(([k, fn]) => !isCore(k) && !k.includes('._') && !/^(?:ext|native)\.|^(?:expect|group)$/.test(k) && takenBy(k, fn).args.length && (!only || only.some(o => k.startsWith(o)))).map(([k]) => k);
const some = path.join(tmp, 'all.txt'); fs.writeFileSync(some, all.join('\n'));
await Promise.all(Array.from({ length: n }, (_, i) => {
  const cwd = path.join(tmp, String(i)); fs.mkdirSync(path.join(cwd, 'data'), { recursive: true });
  return start(['--import', hook, here, '--worker'], env({ AUTEUR_JUDGE_ONLY: some, AUTEUR_JUDGE_PART: `${i + 1}/${n}`, AUTEUR_DATA: path.join(cwd, 'data') }), cwd);
}));

const owed = () => { const had = new Set(rowsNow().filter(r => r.got !== 'not repeated').map(r => r.key)); return all.filter(k => !had.has(k)); };
if (process.argv.includes('--tests') && owed().length) {
  const records = path.join(root, 'mcp', 'data', 'offline-calls'), list = path.join(tmp, 'owed.txt'), want = new Set(owed());
  fs.writeFileSync(list, [...want].join('\n'));
  // The tests that make them, from the record of what each test calls; a call that no record names is looked for by its word.
  const tests = path.join(root, 'tools', 'tests'), makes = f => { try { return Object.keys(JSON.parse(fs.readFileSync(path.join(records, f + '.json'), 'utf8')).calls); } catch { return []; } };
  const files = fs.readdirSync(tests).filter(f => f.endsWith('.test.mjs')).filter(f => f !== 'modules-offline.test.mjs' && makes(f).some(c => want.has(c)));
  const queue = [...files];
  await Promise.all(Array.from({ length: n }, async () => { for (let f; (f = queue.shift());) await start(['--import', url('tools/lib/record-calls.mjs'), path.join(tests, f)], env({ AUTEUR_CALLS: path.join(tmp, 'calls'), AUTEUR_JUDGE_ONLY: list, AUTEUR_JUDGE_MS: '8000', NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --import ${hook}`.trim() }), root); }));
}
// A call tried in several tests counts once, where most of it was tried.
const by = Map.groupBy(rowsNow(), r => r.key), best = [...by].flatMap(([, rows]) => rows), once = new Map(best.map(r => [`${r.key} ${r.at} ${r.how}`, r])), rows = [...once.values()].filter(r => r.how);
const count = {}; for (const r of rows) count[r.got] = (count[r.got] ?? 0) + 1;
const SILENT = ['passed over', 'taken', 'a raw error'], list = value('list'), left = owed();
for (const r of rows.filter(r => (list ? r.got === list : SILENT.includes(r.got)))) console.log(`${r.got}  ${r.key} ${r.at} (${r.was}): ${r.how}${r.said ? `\n      ${r.said}` : ''}`);
const refused = rows.filter(r => r.got === 'refused');
console.log(`\n${all.length} planning calls that take something, ${all.length - left.length} tried with ${rows.length} wrong values: ${Object.entries(count).map(([k, c]) => `${c} ${k}`).join(', ')}. ${refused.filter(r => r.named).length} of the ${refused.length} errors name the option. ${((Date.now() - t0) / 1000).toFixed(0)} s.`);
if (left.length) console.log(`Not tried: ${left.join(', ')}`);
if (value('out')) fs.writeFileSync(value('out'), JSON.stringify(rows));
try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* a server is still ending */ }
process.exit(rows.some(r => SILENT.includes(r.got)) ? 1 : 0);
