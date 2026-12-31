// Runs a script of the language in the simulator and prints what tools/gta-run.mjs prints for the game:
//   node tools/sim-run.mjs "<code>" | <file.js> [seconds] [--out <file>]
// It starts a simulated game of its own and ends it again, so any number can run side by side, beside a real game too.
// The last lines say what the script used that the simulator only accepts and does not act out: that part is not shown.
// Build once first: addon\build.bat, then tools\sim\build.bat. What it can stand in for: docs/simulator.md.
import fs from 'node:fs';
import path from 'node:path';
import { printRun, runArguments } from './lib/run-print.mjs';

const root = path.join(import.meta.dirname, '..'), base = path.join(root, 'build', 'sim'), files = ['auteur-sim.exe', 'ViceHook.dll', 'Auteur.asi'];
const { code, file, seconds, out } = runArguments(process.argv.slice(2));
if (!code) { console.error('node tools/sim-run.mjs "<code>" | <file.js> [seconds] [--out <file>]'); process.exit(2); }
if (files.some(f => !fs.existsSync(path.join(base, f)))) { console.error('The simulator is not built: addon\\build.bat, then tools\\sim\\build.bat.'); process.exit(2); }

const slot = process.env.AUTEUR_SLOT = `run-${process.pid}`, dir = path.join(root, 'build', 'sim-' + slot);
fs.mkdirSync(dir, { recursive: true });
for (const f of files) fs.copyFileSync(path.join(base, f), path.join(dir, f));
let code0 = 1;
const { startSim } = await import('./sim/session.mjs');
let sim;
try {
  sim = await startSim({ map: true });
  const { LanguageHost } = await import('../mcp/lang/host.mjs'), host = new LanguageHost();
  const r = await host.run(code, { file, timeoutMs: seconds * 1000, whole: true }).catch(e => ({ ok: false, error: e.message, logs: [], said: [], images: [] }));
  await sim.stop(); sim = null;
  await printRun(r, { out, how: 'sim-run' });
  const { doubts } = await import('./sim/truth/unmodelled.mjs'), { natives: names, about } = doubts(root, dir);
  if (!fs.existsSync(path.join(root, 'build', 'sim-data', 'solids.bin'))) console.log('no map of the game on this computer: the ground is level and nothing stands around, so what depends on the place is not shown (docs/simulator.md)');
  if (about.length) console.log(`only the game can show, so this run ${r.ok ? 'does not prove' : 'may fail for'} it: ${about.join('; ')}`);
  if (names.length) console.log(`not acted out by the simulator, so not shown here: ${names.slice(0, 12).join(', ')}${names.length > 12 ? ` and ${names.length - 12} more` : ''}`);
  code0 = 0;
} catch (e) { console.log('ERROR:', e.message); }
finally {
  await sim?.stop().catch(() => {});
  // Made by this run alone. Windows may hold the program for a moment after its end.
  try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }); } catch { /* left for the next clean-up */ }
}
process.exit(code0);
