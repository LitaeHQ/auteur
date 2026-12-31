// The offline tests with a record of every call of the language they really make (tools/lib/record-calls.mjs). The
// coverage of verify.mjs and verify-sim.mjs counts from that record: a call is shown offline when a test that passed made
// it, and only as long as neither the test nor the module it came from has changed since.
//
//   node tools/data/offline-calls.mjs                every test
//   node tools/data/offline-calls.mjs --shard 1/4    a quarter of them; the parts can run side by side
//   node tools/data/offline-calls.mjs --owed         only those without a record that counts: after an edit, or when some failed
//   node tools/data/offline-calls.mjs scout walk     tests whose file name holds one of these words
// Written to mcp/data/offline-calls/, one file per test.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { offlineCalls } from '../lib/coverage.mjs';

const root = path.join(import.meta.dirname, '..', '..'), dir = path.join(root, 'mcp', 'data', 'offline-calls'), tests = path.join(root, 'tools', 'tests');
const argv = process.argv.slice(2), at = argv.indexOf('--shard'), shard = at < 0 ? null : argv.splice(at, 2)[1].split('/').map(Number);
if (shard && !(shard[0] >= 1 && shard[0] <= shard[1])) { console.error('--shard 1/4'); process.exit(2); }
fs.mkdirSync(dir, { recursive: true });
const all = fs.readdirSync(tests).filter(f => f.endsWith('.test.mjs')).sort();
for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.json'))) if (!all.includes(f.replace(/\.json$/, ''))) fs.rmSync(path.join(dir, f));  // a test that is no more
// --owed: only tests without a record that counts, because they never passed or something they rest on has changed.
const owed = argv.includes('--owed'); if (owed) argv.splice(argv.indexOf('--owed'), 1);
let list = all.filter(f => !argv.length || argv.some(w => f.includes(w)));
if (owed) { const { current } = offlineCalls(root); list = list.filter(f => !current.has(f)); }
if (shard) {
  // By name and not by how long each took: the parts run side by side and would read times that another part has just
  // rewritten, and then a test is in two parts or in none. Counted in the list of all tests, which no option shortens.
  list = list.filter(f => all.indexOf(f) % shard[1] === shard[0] - 1);
}
if (!list.length && owed) { console.log('every test has a record that counts'); process.exit(0); }
if (!list.length) { console.error('no such test'); process.exit(2); }
// What a run that was cut short left behind would count for this one.
const parts = path.join(dir, 'parts');
for (const f of fs.existsSync(parts) ? fs.readdirSync(parts) : []) if (list.some(t => f.startsWith(t + '.'))) fs.rmSync(path.join(parts, f), { force: true });
const t0 = Date.now(), r = spawnSync(process.execPath, ['--import', pathToFileURL(path.join(root, 'tools', 'lib', 'record-calls.mjs')).href, '--test', '--test-reporter=dot', '--test-concurrency=4', ...list.map(f => 'tools/tests/' + f)],      // short names: with whole paths five hundred files are more than Windows takes in one command
  { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28, windowsHide: true, env: { ...process.env, AUTEUR_CALLS: dir } });
if (r.error) { console.error('The tests did not start: ' + r.error.message); process.exit(2); }
console.log(r.stdout.replace(/^[.X]+\s*$/gm, '').trim().slice(0, 20000) + r.stderr.slice(0, 4000));
const seen = list.map(f => { try { return JSON.parse(fs.readFileSync(path.join(dir, f + '.json'), 'utf8')); } catch { return null; } });
const calls = new Set(seen.flatMap(x => (x?.passed ? Object.keys(x.calls) : [])));
console.log(`${seen.filter(x => x?.passed).length} of ${list.length} test files passed and made ${calls.size} calls of the language, in ${((Date.now() - t0) / 1000).toFixed(0)} s. Slowest: ${seen.filter(Boolean).sort((a, b) => b.ms - a.ms).slice(0, 4).map(x => `${x.test} ${(x.ms / 1000).toFixed(0)} s`).join(', ')}`);
process.exit(r.status ?? 1);
