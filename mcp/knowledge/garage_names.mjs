// Names of the game's vehicle mod slots, parts and presets for the garage module (mcp/lang/modules/garage.mjs),
// produced on this machine into mcp/knowledge/data/garage-names.txt (kept out of git: it is game data).
//
// Source: a local clone of Kerosene (MIT) in build/kerosene, whose data/vehicle_parts.txt (S slot, P part and K kit
// lines, generated from the game files of build 1.0.2.1) and the Police & Service rows of data/vehicles.txt are
// copied as they are, the latter as V|model|name=..;presets=.. lines. Nothing else is derived.
//
//   node mcp/knowledge/garage_names.mjs [path to the Kerosene clone]
//
// The garage module also runs this on first use when the clone is there and the file is not.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
export const GARAGE_NAMES = path.join(HERE, 'data', 'garage-names.txt');
export const KEROSENE_DEFAULT = ['upstream', 'build'].map(d => path.join(ROOT, d, 'kerosene')).find(d => fs.existsSync(path.join(d, 'data'))) || path.join(ROOT, 'build', 'kerosene');
export const HOW_TO_GET = 'clone Kerosene (https://github.com/ACDevkit/Kerosene, MIT) into build/kerosene, then run node mcp/knowledge/garage_names.mjs';

export function buildGarageNames(kerosene = KEROSENE_DEFAULT, out = GARAGE_NAMES) {
  const parts = path.join(kerosene, 'data', 'vehicle_parts.txt');
  const vehicles = path.join(kerosene, 'data', 'vehicles.txt');
  if (!fs.existsSync(parts)) return { ok: false, reason: `no ${parts}: ${HOW_TO_GET}` };
  const lines = ['# Vehicle mod slot, part and preset names for mcp/lang/modules/garage.mjs, made by mcp/knowledge/garage_names.mjs',
    `# from ${path.relative(ROOT, kerosene).replace(/\\/g, '/') || kerosene} (Kerosene, MIT). Local game data: not for git.`];
  let s = 0, p = 0, k = 0, v = 0;
  for (const l of fs.readFileSync(parts, 'utf8').split(/\r?\n/)) {
    if (/^[SPK]\|/.test(l)) { lines.push(l); ({ S: () => s++, P: () => p++, K: () => k++ })[l[0]](); }
  }
  if (fs.existsSync(vehicles)) {
    for (const l of fs.readFileSync(vehicles, 'utf8').split(/\r?\n/)) {
      const c = l.split('|');
      if (c[0] === 'Police & Service' && c.length >= 4 && c[3]) { lines.push(`V|${c[1]}|${c[3]}`); v++; }
    }
  }
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, lines.join('\n') + '\n');
  return { ok: true, out, slots: s, parts: p, kits: k, versions: v };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = buildGarageNames(process.argv[2] ? path.resolve(process.argv[2]) : KEROSENE_DEFAULT);
  console.log(r.ok ? `garage names: ${r.slots} slots, ${r.parts} parts, ${r.kits} kits, ${r.versions} service versions -> ${path.relative(ROOT, r.out)}` : `garage names: ${r.reason}`);
  process.exitCode = r.ok ? 0 : 1;
}
