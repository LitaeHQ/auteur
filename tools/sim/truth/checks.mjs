// The language's own checks that passed in the game, as scripts with a known answer: in the game they said true. So the
// simulator can be held to them without a game. game-checks.json names them, with the time each took there.
//
//   node tools/sim/truth/checks.mjs      writes that list anew from this computer's evidence (mcp/data/verified-1794606036.json)
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { MODULES } from '../../../mcp/lang/modules.mjs';
import { CORE_CHECKS } from '../../lib/core-checks.mjs';

const LIST = path.join(import.meta.dirname, 'game-checks.json'), hash = code => createHash('sha256').update(code).digest('hex').slice(0, 16);
const AREAS = {
  people: 'condition correct dynamics faces gunplay layers animation own_clips people_acts moving voice speech wardrobe inventory sides', vehicles: 'garage quick journey flying ropes',
  ground: 'openings doors world3d venues arrivals surface', world: 'effects law scenes scene_state cues setters', screen: 'hud controls timeline lookfx spatial',
  making: 'prefab placement scale mesh proof_build', 'pictures and story': 'capture materials palette pictures film vision_judge look_parts story live_proofs',
};
const areaOf = Object.fromEntries(Object.entries(AREAS).flatMap(([a, l]) => l.split(' ').map(m => [m, a])));
const now = [...CORE_CHECKS, ...MODULES.flatMap(m => m.checks.map(c => ({ ...c, name: `${m.name}: ${c.name}`, module: m.name })))];

const list = fs.existsSync(LIST) ? JSON.parse(fs.readFileSync(LIST, 'utf8')) : {};
// A check that was changed since is no longer known to pass there.
export const GAME_CHECKS = now.filter(c => list[c.name]?.[0] === hash(c.code)).map(c => ({ area: areaOf[c.module] ?? 'more', id: `check: ${c.name}`, code: c.code, seconds: Math.min(c.timeoutS ?? 90, 90, Math.ceil(12 + list[c.name][1] * 2 / 1000)), ms: list[c.name][1] }));

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const seen = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../../../mcp/data/verified-1794606036.json'), 'utf8')).checks;
  const rows = now.filter(c => seen[c.name]?.ok && seen[c.name].where === 'game' && seen[c.name].requests > 0 && seen[c.name].code === hash(c.code)).map(c => `${JSON.stringify(c.name)}: ["${hash(c.code)}", ${seen[c.name].ms}]`).sort();
  fs.writeFileSync(LIST, '{\n' + rows.join(',\n') + '\n}\n');
  console.log(`${rows.length} checks that passed in the game`);
}
