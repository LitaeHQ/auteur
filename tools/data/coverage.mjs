// How much of the language has been shown to work, read from what earlier runs left behind; it runs nothing itself.
//
//   node tools/data/coverage.mjs                                         the evidence in mcp/data
//   node tools/data/coverage.mjs --also "build/lanes/*/mcpdata"     and that of other data folders (AUTEUR_DATA), * for each folder
//
// The same check may have run in several places: its newest result counts, so one that fails now is not saved by an older pass.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { coverage, entriesOf } from '../lib/coverage.mjs';
import { CORE_CHECKS } from '../lib/core-checks.mjs';
import { MODULES } from '../../mcp/lang/modules.mjs';

const root = path.join(import.meta.dirname, '..', '..'), folders = [path.join(root, 'mcp', 'data')], argv = process.argv.slice(2);
while (argv.length) {
  if (argv.shift() !== '--also' || !argv.length) { console.error('node tools/data/coverage.mjs [--also <folder>]…'); process.exit(2); }
  const [before, after] = path.resolve(root, argv.shift()).split('*');
  if (after === undefined) folders.push(before); else for (const d of fs.existsSync(before) ? fs.readdirSync(before) : []) folders.push(before + d + after);
}
const checks = {}, away = {}, read = [];
for (const f of folders) for (const file of fs.existsSync(f) ? fs.readdirSync(f).filter(n => /^verified-\d+\.json$/.test(n)) : []) {
  let n = 0;
  const data = JSON.parse(fs.readFileSync(path.join(f, file), 'utf8'));
  for (const [name, a] of Object.entries(data.notApplicable || {})) if (a.where === 'game' && (!away[name] || Date.parse(a.at) > Date.parse(away[name].at))) away[name] = a;
  for (const [name, c] of Object.entries(data.checks || {})) if (c.where === 'game' && (!checks[name] || Date.parse(c.at) > Date.parse(checks[name].at))) { checks[name] = c; n++; }
  read.push(`${path.relative(root, path.join(f, file))} (${n} newest)`);
}
// Checks that said last that they do not apply in the game they were run in: with what they showed before, or that they never did.
const na = Object.entries(away).filter(([name, a]) => !checks[name] || Date.parse(a.at) > Date.parse(checks[name].at))
  .map(([name, a]) => `${name} (${a.why}; ${!checks[name] ? 'NEVER SHOWN' : `${checks[name].ok ? 'passed' : 'FAILED'} before, ${checks[name].at}${checks[name].code === a.code ? '' : ', with ANOTHER VERSION of the check'}`})`);
// A pass belongs to the check as it was written then: one that was rewritten since has to pass again before it counts.
// (Records from before the version was kept cannot be compared: they count, and their number is said.)
const now = new Map([...CORE_CHECKS.map(c => [c.name, c]), ...MODULES.flatMap(m => m.checks.map(c => [`${m.name}: ${c.name}`, c]))].map(([n, c]) => [n, crypto.createHash('sha256').update(c.code).digest('hex').slice(0, 16)]));
const old = Object.keys(checks).filter(n => checks[n].code && now.has(n) && now.get(n) !== checks[n].code), unknown = Object.keys(checks).filter(n => !checks[n].code && now.has(n)).length;
for (const n of old) delete checks[n];
const r = await coverage(root, entriesOf(checks), 'game'), failed = Object.entries(checks).filter(([, c]) => !c.ok).map(([n]) => n);
console.log(`Read: ${read.join(', ') || 'nothing'}\n${Object.keys(checks).length} checks in the game, ${failed.length} of them failed last time${failed.length ? ': ' + failed.join(' | ') : ''}\n${old.length ? `${old.length} rewritten since they ran, not counted: ${old.join(' | ')}\n` : ''}${unknown ? `${unknown} counted from before the version of a check was kept\n` : ''}${na.length ? `${na.length} not applicable in the game they met last: ${na.join(' | ')}\n` : ''}${r.text.replaceAll(' | ', '\n')}`);
process.exit(r.missing.length ? 1 : 0);
