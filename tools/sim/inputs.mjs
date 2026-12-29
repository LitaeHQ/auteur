// Whether the simulator in this build folder was made from the sources as they are now (build.bat asks).
//   node inputs.mjs --current   exit 0 when nothing has to be compiled, 1 when it has
//   node inputs.mjs --built     writes down what the build that just ended was made from
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.join(here, '..', '..');

// Everything the two cl lines and gen.mjs read, apart from the compiler itself: this folder's sources and extensions,
// every header they can reach, the natives database.
export function inputs(from = root) {
  const list = (dir, re) => { const d = path.join(from, dir); return fs.existsSync(d) ? fs.readdirSync(d, { recursive: true }).filter(f => re.test(f)).map(f => path.join(dir, f)) : []; };
  return [...list('tools/sim', /\.(cpp|h|inc|bat)$|^(gen|inputs)\.mjs$|^truth[\\/]ids\.json$/), ...list('addon/src', /\.(h|inc)$/), ...list('upstream/vicehook/sdk/inc', /\.h$/), ...list('upstream/vicehook/data', /^natives-\d+\.json$/)]
    .map(f => f.replace(/\\/g, '/')).sort();
}

// The folder's place counts too: sim_ext.h includes the extensions by their full path.
export function digest(from = root) {
  const h = crypto.createHash('sha256').update(path.resolve(from));
  for (const f of inputs(from)) h.update('\0' + f + '\0').update(fs.readFileSync(path.join(from, f)));
  return h.digest('hex');
}

export function current(out, from = root) {
  if (process.env.AUTEUR_FULL === '1') return false;
  try { return ['ViceHook.dll', 'auteur-sim.exe'].every(f => fs.existsSync(path.join(out, f))) && fs.readFileSync(path.join(out, 'inputs.sha256'), 'utf8') === digest(from); }
  catch { return false; }
}

if (import.meta.main) {
  const out = path.join(root, 'build', process.env.AUTEUR_SLOT ? 'sim-' + process.env.AUTEUR_SLOT : 'sim');
  if (process.argv[2] === '--built') fs.writeFileSync(path.join(out, 'inputs.sha256'), digest());
  else process.exitCode = current(out) ? 0 : 1;
}
