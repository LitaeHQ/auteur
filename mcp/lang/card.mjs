// The capability card, built from the reference (api.mjs and the language modules), so it can never list a call that
// does not exist or miss one that does. card(): every call that acts on the running game, by name, in a few thousand
// characters, for help() with nothing asked. shortCard(): the calls used most, for the server's instructions. areaCard(id): one area with a
// line per call, for help("vehicles"). production(): the planning and review tools, for help("production").
import { API } from './api.mjs';
import { AREAS, areaOf, callsOf, isCore, NO_GAME, worksWithoutGame } from './areas.mjs';

// A reference entry as one line: what to call, and the first thing its summary says.
export function line(a) {
  // The first sentence: up to a full stop that ends one (a colon or a stop inside brackets does not).
  const text = String(a.brief || a.summary || '').replace(/^Offline(?: only)?[.:]\s*/i, '');
  let depth = 0, end = text.length;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth = Math.max(0, depth - 1);
    else if (c === '.' && depth === 0 && (i + 1 === text.length || text[i + 1] === ' ')) { end = i; break; }
  }
  const first = text.slice(0, end);
  const what = first.length > 118 ? first.slice(0, 115).replace(/\s+\S*$/, '') + '...' : first;
  const more = callsOf(a).slice(1).map(c => c.split('.').slice(1).join('.'));
  return `  ${a.name}${more.length ? ` (+ ${more.slice(0, 4).join(', ')}${more.length > 4 ? ', ...' : ''})` : ''}: ${what}${!a.dynamic && worksWithoutGame(a.name) ? ' ' + NO_GAME : ''}`;
}

// Entries as names: "law.{status setWanted clear} world.{scan fire}".
function names(entries) {
  const by = new Map();
  for (const a of entries) for (const call of callsOf(a)) {
    const [root, ...rest] = call.split('.');
    if (!by.has(root)) by.set(root, new Set());
    if (rest.length) by.get(root).add(rest.join('.'));
  }
  return [...by].map(([root, m]) => (m.size ? `${root}.{${[...m].join(' ')}}` : root)).join(' ');
}

export function card() {
  const out = AREAS.map(([id, title]) => `${title} [${id}]: ${names(API.filter(a => !a.dynamic && areaOf(a.name) === id && isCore(a.name)))}`);
  const kept = API.filter(a => a.dynamic);
  if (kept.length) out.push(`Defined on this machine: ${names(kept)}`);
  return out.join('\n');
}

// The calls agents use most, area by area, for the text an agent is given on connecting: clients cut that text, so the
// lists are short and help("vehicles") gives the rest. Chosen by hand; a call this build does not have is left out.
const MOST_USED = {
  player: 'me.where me.goto me.teleport me.give me.heal me.enter me.press',
  anything: 'entity Entity.pos Entity.setPos Entity.push Entity.attachTo Entity.appearance Entity.freeze Entity.delete state.get state.set',
  people: 'Ped.goTo Ped.follow Ped.getIn Ped.drive Ped.fly Ped.fight Ped.shoot Ped.say Ped.mood Ped.pose Ped.doing Ped.stop anim.play anim.perform anim.pair looks.query looks.save wardrobe.wear',
  vehicles: 'Vehicle.repair Vehicle.handling Vehicle.customs Vehicle.paint Vehicle.fit Vehicle.doors Vehicle.lights Vehicle.tow radio.now journey.drive',
  making: 'spawn.vehicle spawn.ped spawn.peds spawn.model prefab.build mesh.spawn place.fit',
  world: 'world.scan world.find world.clear world.population world.fire world.explode world.surfaces world.raycast world.path world.doors world.staff law.status law.setWanted law.ignorePlayer law.dispatch fx.play cue.play cue.undo picture.hang spatial.box',
  screen: 'shot cam.set cam.orbit cam.view cam.release timeline film.take film.rehearse capture.clip capture.sheet hud.objective hud.ask hud.label hud.mark sound.play',
  game: 'game.clock game.weather game.when game.every game.pause game.snapshot game.restore story.status story.missions events.next weapons.stats native.find native.call scripts.search scripts.callers hooks.watch',
  known: 'facts.query facts.find facts.get wiki.search',
  flow: 'until cond sleep check log file.read',
};
export const mostUsed = Object.values(MOST_USED).flatMap(l => l.split(' '));
export function shortCard() {
  const have = new Set(API.flatMap(callsOf));
  return AREAS.map(([id, title]) => {
    const by = new Map();
    for (const call of MOST_USED[id].split(' ').filter(c => have.has(c))) {
      const [root, ...rest] = call.split('.');
      by.set(root, [...(by.get(root) || []), ...(rest.length ? [rest.join('.')] : [])]);
    }
    return `${title} [${id}]: ${[...by].map(([root, m]) => (m.length ? `${root}.{${m.join(' ')}}` : root)).join(' ')}`;
  }).join('\n');
}

// One area or one namespace ("law"), a line per call. null when there is no such thing.
export function areaCard(word) {
  const w = String(word).trim().toLowerCase();
  const area = AREAS.find(a => a[0] === w);
  const list = area ? API.filter(a => areaOf(a.name) === w && isCore(a.name)) : API.filter(a => a.name.split('.')[0].toLowerCase() === w);
  if (!list.length || (!area && list.length === 1)) return null;
  return `${area ? area[1] : list[0].name.split('.')[0]}: ${list.length} entries (help("name") prints one in full)\n${list.map(line).join('\n')}`;
}

// The names of an area's calls alone, without those that were given already.
export const areaNames = (id, given = []) => names(API.filter(a => areaOf(a.name) === id && isCore(a.name) && !given.includes(a)));

export function production() {
  const by = new Map();
  for (const a of API) if (!isCore(a.name) && !a.dynamic) { const r = a.name.split('.')[0]; by.set(r, [...(by.get(r) || []), a]); }
  return `Planning, rehearsal and review tools for film-like productions: ${by.size} families, mostly offline (they compute on what you hand them; they do not act on the game). help("family") lists one, help("what you want to plan") finds the ones that fit.\n` +
    [...by].map(([r, l]) => `  ${r} (${l.length}): ${line(l[0]).split(': ').slice(1).join(': ').replace(' ' + NO_GAME, '')}`).join('\n');
}
