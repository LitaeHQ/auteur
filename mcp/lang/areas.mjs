// The language in areas: which calls are the running game, and which are planning and review tools for film-like
// productions (they work on what is handed to them, mostly without the game). The card an agent reads first, the
// ranking of help and find, and the reference all take the division from here.
export const AREAS = [
  ['player', 'The player', /^(me|controls)(\.|$)/],
  ['anything', 'Anything in the world, by handle, id or name', /^(entity|Entity|state)(\.|$)/],
  ['people', 'People and animals', /^(Ped|looks|metaped|wardrobe|anim)(\.|$)/],
  ['vehicles', 'Vehicles', /^(Vehicle|garage|journey|radio)(\.|$)/],
  ['making', 'Making and placing things', /^(spawn|prefab|Assembly|Group|scene|place|kit|mesh)(\.|$)/],
  ['world', 'The world around', /^(world|Door|Rope|law|spatial|materials|practical|observations|cue|picture|fx)(\.|$)/],
  ['screen', 'Screen, camera, pictures, video, sound', /^(shot|cam|capture|vision|focus|timeline|controller|hud|sound)(\.|$)/],
  ['game', 'The game itself', /^(game|story|events|weapons|native|scripts|hooks|mem|trace)(\.|$)/],
  ['known', 'What is known', /^(facts|wiki)(\.|$)/],
  ['flow', 'A script\'s own flow', /^(sleep|until|cond|log|check|intent|recovery|ext)(\.|$)/],
];
export const areaOf = name => AREAS.find(a => a[2].test(name))?.[0] || 'production';
// Planning tools that carry a game namespace's name but do not touch the game.
const PLANNING = /^game\.(contracts|handoff|lightPlan|lightStudy|plan|readiness|recipeCard|castRecipe|worksheet)$|^(anim\.(rehearse|fitClips)|cam\.calibrateMarks|kit\.plan|focus\.(plan|sample)|materials\.design|observations\.(budget|preview)|capture\.(matte|patchTrack|matchTones))$/;
export const isCore = name => areaOf(name) !== 'production' && !PLANNING.test(name);

// The names of an entry that a script can call: the entry's own, and the ones its signature or contract adds.
const CLASSES = new Set(['Entity', 'Ped', 'Vehicle', 'Group', 'Assembly', 'Door', 'Rope']);
export function callsOf(a) {
  const root = a.name.split('.')[0], out = new Set([a.name]);
  for (const m of a.contract?.methods || []) {
    if (m.startsWith(root + '.')) out.add(m);
    else if (CLASSES.has(root) && m.startsWith(root.toLowerCase() + '.')) out.add(root + m.slice(root.length));
  }
  if (CLASSES.has(a.name)) for (const [, m] of a.sig.matchAll(/(?:^|\s)\.(\w+)\(/g)) out.add(a.name + '.' + m);
  return [...out];
}
