// Every script tools/check/check-sim-truth.mjs compares: what agents do every day (everyday.mjs, places.mjs), scripts with a mistake in
// them (tools/lib/wrong-scripts.mjs), the example of each everyday call in the reference, and the language's own checks that
// passed in the game (checks.mjs), whose answer there is known.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { API } from '../../../mcp/lang/api.mjs';
import { areaOf, isCore } from '../../../mcp/lang/areas.mjs';
import { WRONG } from '../../lib/wrong-scripts.mjs';
import { GAME_CHECKS } from './checks.mjs';
import { EVERYDAY } from './everyday.mjs';
import { PLACES } from './places.mjs';

// Left out: what needs no game (looking up, the setup of a computer), what waits for a person or stops the game, missions
// (they change the save), and what judges or keeps pictures.
const LEFT_OUT = /^(?:setup|help|find|facts|wiki|ext|vision|capture|film|recovery|story|observations|intent|sleep|log|check|mem|trace|hooks|scripts|timeline|controller|sound)\b|^(?:native\.find|native\.info|controls\.find|wardrobe\.find|anim\.(?:faces|clips|resolve)|looks\.find|hud\.ask|game\.(?:pause|dialogs|resume|build|adapt|capabilities|routes|limits|features)|me\.switchTo|Entity\.clip|shot|practical\.\w+|mesh|mesh\.\w+|picture\.\w+|Entity\.setPicture|world\.venue|world\.venues|anim\.(?:load|loaded|unload))$/;
const AREA = { player: 'player', anything: 'things', people: 'people', vehicles: 'vehicles', making: 'making', world: 'around', screen: 'screen', game: 'game', flow: 'flow' };

export const SCRIPTS = [
  ...[...EVERYDAY, ...PLACES].map(e => ({ ...e, id: `${e.area}: ${e.name}` })),
  ...WRONG.map(w => ({ area: 'wrong', id: `mistake: ${w.name}`, code: w.code, seconds: w.timeoutS })),
  ...API.filter(a => isCore(a.name) && a.example && !a.dynamic && !LEFT_OUT.test(a.name)).map(a => ({ area: AREA[areaOf(a.name)] ?? 'game', id: `example: ${a.name}`, code: a.example })),
  ...GAME_CHECKS,
].map(s => ({ ...s, seconds: s.seconds ?? 45, sha: createHash('sha256').update(s.code).digest('hex').slice(0, 10) }));

// The held-back set: nobody looks at these while the simulator is repaired, so what they say is what a new script would meet.
// held.json has their names, chosen by lot (the hash of the name) before their answers were taken. The check counts them apart
// and names none of them. A set that was looked at is used up: take it out of the file and hold others back.
const HELD = new Set(JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'held.json'), 'utf8')));
export const isHeld = s => HELD.has(s.id);
