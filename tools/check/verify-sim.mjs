// The simulator suite in parts that run side by side, each part in a simulator of its own, and one result at the end:
// the evidence put together, and the coverage of the language checked once.
//
//   node tools/check/verify-sim.mjs         four simulators
//   node tools/check/verify-sim.mjs 2       two
// Build first: addon\build.bat, then tools\sim\build.bat (it takes the addon that build made).
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { coverage, entriesOf } from '../lib/coverage.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const n = Number(process.argv[2] ?? 4);
if (!Number.isInteger(n) || n < 1 || n > 12) { console.error('Give the number of simulators, 1 to 12.'); process.exit(2); }
const base = path.join(root, 'build', 'sim'), files = ['auteur-sim.exe', 'ViceHook.dll', 'Auteur.asi'];
for (const f of files) if (!fs.existsSync(path.join(base, f))) { console.error('Run addon\\build.bat then tools\\sim\\build.bat first.'); process.exit(2); }
const built = path.join(root, 'addon', 'build', 'Auteur.asi');
if (fs.existsSync(built) && !fs.readFileSync(built).equals(fs.readFileSync(path.join(base, 'Auteur.asi'))))
  console.log('note  the simulator holds another addon than the last build made: tools\\sim\\build.bat takes the new one');

// Every part works out its own share from how long the checks took last time. They must all read the same times: a run of
// somebody else that writes that file while the parts start would give some checks to two parts and others to none.
const last = path.join(base, 'data', 'verified-1.json'), times = path.join(base, `times-${process.pid}.json`);
fs.writeFileSync(times, fs.existsSync(last) ? fs.readFileSync(last) : '{}');
process.on('exit', () => fs.rmSync(times, { force: true }));

const t0 = Date.now(), checks = {}, took = [];
let pass = 0, fail = 0, skipped = 0;
const notApplicable = {};
await Promise.all(Array.from({ length: n }, async (_, k) => {
  const slot = 'part' + (k + 1), dir = path.join(root, 'build', 'sim-' + slot);
  fs.mkdirSync(dir, { recursive: true });
  for (const f of files) fs.copyFileSync(path.join(base, f), path.join(dir, f));
  const file = path.join(dir, 'data', 'verified-1.json');
  fs.rmSync(file, { force: true });
  let out = '';
  const code = await new Promise(done => {
    const child = spawn(process.execPath, [path.join(root, 'tools', 'check', 'verify.mjs'), '--sim', '--part', `${k + 1}/${n}`],
      { cwd: root, windowsHide: true, env: { ...process.env, AUTEUR_SLOT: slot, AUTEUR_PIPE: undefined, AUTEUR_DATA: undefined, AUTEUR_PART_TIMES: times } });
    for (const s of [child.stdout, child.stderr]) { s.setEncoding('utf8'); s.on('data', t => { out += t; }); }
    child.on('close', done); child.on('error', e => { out += e.message; done(1); });
  });
  took.push(`${k + 1}: ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  const lines = out.split(/\r?\n/), end = /^(\d+) passed, (\d+) failed, (\d+) not run/.exec(lines.findLast(l => / not run here/.test(l)) ?? '');
  console.log(lines.filter(l => l.trim() && !/^Checking the language|not run here/.test(l)).join('\n'));
  if (!end) { fail++; console.log(`FAIL  part ${k + 1} of ${n} ended without a result (exit ${code})`); return; }
  pass += +end[1]; fail += +end[2]; skipped += +end[3];
  const part = JSON.parse(fs.readFileSync(file, 'utf8'));
  Object.assign(checks, part.checks);
  Object.assign(notApplicable, part.notApplicable);
}));
const evidence = { format: 2, game_build: 1, entries: entriesOf(checks), checks, notApplicable };
const { missing, text } = await coverage(root, evidence.entries, 'sim');
console.log(text);
if (missing.length) fail++;
const file = path.join(base, 'data', 'verified-1.json');
fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(file, JSON.stringify(evidence, null, 1));
console.log(`\n${pass} passed, ${fail} failed, ${skipped} not run here${Object.keys(notApplicable).length ? `, ${Object.keys(notApplicable).length} not applicable: ${Object.keys(notApplicable).join(' | ')}` : ''}, in ${n} simulators and ${((Date.now() - t0) / 1000).toFixed(0)} s (${took.sort().join(', ')}). Written to ${path.relative(root, file)}.`);
process.exit(fail ? 1 : 0);
