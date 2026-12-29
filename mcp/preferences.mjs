// What the user wants every time, as values the calls themselves can follow (free text is read by an agent only). Kept in
// auteur.setup.json as "prefers", for all setups together: mcp/setup.mjs reads and writes it. The user is asked at most once.
import path from 'node:path';

const oneOf = (...values) => ({ values, ok: v => values.includes(v), takes: values.map(v => JSON.stringify(v)).join(' | ') });
const whole = (min, max) => ({ ok: v => Number.isInteger(v) && v >= min && v <= max, takes: `a whole number from ${min} to ${max}` });
// says: how it reads in a sentence. fallback: what happens when nobody said anything.
export const PREFERENCES = {
  window: { ...oneOf('windowed', 'borderless', 'fullscreen'), fallback: null, unset: 'as the game is set', used: 'when the game is started', says: v => v,
    start: v => `The game's window: ${v}. Set that where the launcher or the game keeps it, before the game starts.` },
  sound: { ...oneOf('on', 'silent'), fallback: 'on', used: 'when the game is started', says: v => (v === 'silent' ? 'silent' : 'with sound'),
    start: v => (v === 'silent' ? 'Silent: start the game with AUTEUR_SILENT=on in the environment of the program you start. Nobody hears it, and recordings still have its sound. A game that already runs stays as it is.' : 'With sound.') },
  show: { ...oneOf('pictures', 'video', 'both', 'nothing'), fallback: 'pictures', used: 'capture.show', says: v => `show ${v}`,
    start: v => (v === 'nothing' ? 'Results: show none unless asked.' : `Results: show them as ${v === 'both' ? 'pictures and video' : v}. capture.show() does that by itself.`) },
  ask: { ...oneOf('never', 'when unclear', 'before big changes'), fallback: 'when unclear', used: 'how much you ask the user', says: v => (v === 'never' ? 'never ask questions' : `ask ${v}`),
    start: v => ({ never: 'Questions: none. Decide yourself, and say in your answer what you chose.', 'when unclear': 'Questions: only when the request is unclear.', 'before big changes': 'Questions: also before you change or delete much.' })[v] },
  overlay: { ok: v => typeof v === 'boolean', takes: 'true | false', fallback: true, used: 'shot, capture.sheet, burst, clip, start', says: v => `${v ? 'with' : 'without'} on-screen text in pictures`,
    start: v => `Pictures and clips: ${v ? 'with' : 'without'} the text Auteur draws on the screen. The calls do that by themselves.` },
  videoWidth: { ...whole(320, 3840), fallback: 1280, used: 'capture.clip, capture.start', says: v => `video ${v} wide`, start: v => `Clips: at most ${v} pixels wide. The calls do that by themselves.` },
  videoFps: { ...whole(5, 60), fallback: 30, used: 'capture.clip, capture.start', says: v => `${v} fps`, start: v => `Clips: ${v} pictures a second. The calls do that by themselves.` },
  // What stays in the game (docs/resident.md) begins again in the next one only when the user said so.
  stays: { ...oneOf('this game', 'every game'), fallback: 'this game', used: 'routines.start, mission.play, game.every and game.when with stay: true', says: v => (v === 'every game' ? 'what stays begins again in every game' : 'what stays ends with the game'),
    start: v => (v === 'every game' ? 'What was made to stay in the game begins again by itself in the next one, at the first contact, and the game shows it. setup.prefer({ stays: "this game" }) turns that off.' : 'What was made to stay in the game ends with it.') },
  folder: { ok: v => typeof v === 'string' && v.length <= 1000 && path.isAbsolute(v), takes: 'a full path', fallback: null, unset: 'build/captures in Auteur\'s folder', used: 'every picture and clip that is kept as a file', says: v => `files in ${v}`,
    start: v => `Pictures and clips are kept in ${v}. The calls do that by themselves.` },
};
const KEYS = Object.keys(PREFERENCES);

// What was saved and holds. Somebody may have edited the file by hand: a value that is none is left out, and named.
export function saved(store) {
  const all = store?.prefers && typeof store.prefers === 'object' ? store.prefers : {}, values = {}, wrong = [];
  for (const [k, v] of Object.entries(all)) if (PREFERENCES[k]?.ok(v)) values[k] = v; else wrong.push(`${k}: ${JSON.stringify(v)}`);
  return { values, wrong };
}
export function checked(given) {
  if (!given || typeof given !== 'object' || Array.isArray(given)) throw Error(`setup.prefer takes one object with ${KEYS.join(', ')}.`);
  for (const [k, v] of Object.entries(given)) {
    if (!PREFERENCES[k]) throw Error(`setup.prefer: there is no "${k}". It takes ${KEYS.join(', ')}; any other wish is text: setup.save({ preferences }).`);
    if (v !== null && !PREFERENCES[k].ok(v)) throw Error(`setup.prefer: ${k} is ${PREFERENCES[k].takes} (null clears it), and it got ${JSON.stringify(v)}.`);
  }
  return given;
}
export const table = values => Object.fromEntries(KEYS.map(k => { const p = PREFERENCES[k], own = k in values; return [k, { value: own ? values[k] : p.fallback ?? p.unset, from: own ? 'user' : 'default', takes: p.takes, usedBy: p.used }]; }));
export const lines = values => KEYS.filter(k => k in values).map(k => PREFERENCES[k].start(values[k]));

// For the text an agent gets on connecting, which has little room: never longer than `room` characters.
export function brief(values, room = 150) {
  const said = KEYS.filter(k => k in values && k !== 'folder').map(k => PREFERENCES[k].says(values[k])), text = `The user's saved preferences: ${said.join(', ')}. More: setup.prefer().`;
  return !Object.keys(values).length ? '' : said.length && text.length <= room ? text : 'The user has saved preferences: read setup.prefer() before you start.';
}

// One question, once. How the game is started and how results are shown fit in it; the rest has defaults nobody minds.
export const QUESTION = `The user was never asked what they like, and you see this only once. Put one short question to them, together with anything else you have to ask:
  "Should the game run in a window or full screen, with sound or silent, and do you want pictures or video of the results? You can also say: never ask."
Save only what they answer: await setup.prefer({ window: "windowed" | "borderless" | "fullscreen", sound: "on" | "silent", show: "pictures" | "video" | "both", ask: "never" })
No answer, or nobody there to ask: go on with the defaults (the game as it is set, with sound, pictures). Do not ask again.`;

// The options of a call, with what the user prefers where the script said nothing. map: { option: preference }.
export function follow(values, given, map) {
  const options = { ...given }, used = {};
  for (const [option, key] of Object.entries(map)) if (options[option] === undefined && key in values) { options[option] = values[key]; used[option] = values[key]; }
  return { options, used };
}
