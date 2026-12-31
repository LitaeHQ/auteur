// What a script gets when it is not quite right. Two things, both at the one place where a script calls the language
// (engine.mjs, wrap):
//   - a mistake that has one clear meaning is taken for what it means, and the answer says so (a NOTE): another word for an
//     option or a call, a place as three numbers, a number as text, somebody who was not awaited;
//   - anything else is an error that ends in "Try: " and a line that runs. An error can bring its own (GtaError's fix); the
//     rest is found here by what the message says, or else is the way the call is normally written.
// tools/check/check-errors.mjs runs what stands behind "Try:".
import vm from 'node:vm';
import { API } from './api.mjs';
import { callsOf } from './areas.mjs';
import { closestCalls } from './closest.mjs';
import { optionKeys, closest, takesNothing, firstIsNumber } from './options.mjs';

const CLASSES = ['Entity', 'Ped', 'Vehicle', 'Player', 'Group'];
const numeric = v => typeof v === 'number' || (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)));
const plain = v => v !== null && typeof v === 'object' && !Array.isArray(v) && Object.prototype.toString.call(v) === '[object Object]' && (v.constructor === undefined || v.constructor.name === 'Object');
const late = v => v !== null && typeof v === 'object' && typeof v.handle !== 'string' && typeof v.then === 'function';

// A value as the script would recognise it. JSON makes null of NaN and nothing of undefined, which hides the mistake.
export function shown(v, depth = 0) {
  if (typeof v === 'number' || v === undefined || v === null || typeof v === 'boolean') return String(v);
  if (typeof v === 'string') return JSON.stringify(v.length > 80 ? v.slice(0, 80) + '...' : v);
  if (typeof v === 'function') return 'a function';
  if (Array.isArray(v)) return depth > 1 ? '[...]' : `[${v.slice(0, 6).map(x => shown(x, depth + 1)).join(', ')}${v.length > 6 ? ', ...' : ''}]`;
  if (late(v)) return 'something that was not awaited';
  if (typeof v.handle === 'string') return `the ${v.kind ?? 'entity'} ${v.label ?? v.handle}`;
  return depth > 1 ? '{...}' : `{ ${Object.keys(v).slice(0, 6).map(k => `${k}: ${shown(v[k], depth + 1)}`).join(', ')} }`;
}

// ---- where in the script a call was made ----
// The caller of `of`, when that is a line of the script itself and not a module of the language: { line, column }.
export function scriptLine(of) {
  const limit = Error.stackTraceLimit, at = {};
  Error.stackTraceLimit = 1;
  try { Error.captureStackTrace(at, of); } finally { Error.stackTraceLimit = limit; }
  const m = /\(?\bscript:(\d+):(\d+)\)?$/.exec(String(at.stack));
  return m && { line: Number(m[1]), column: Number(m[2]) };
}
const compiles = code => { try { new vm.Script(`(async () => {${code}\n})()`, { filename: 'script' }); return true; } catch { return false; } };
// A line with something in it replaced, when that changes it and it still is a line that runs by itself.
const redo = (src, from, to) => { const made = src.replace(from, to); return made !== src && made.length < 200 && compiles(made) ? made : null; };

// The same line with another value where the wrong one stands, with a soft wait, or with the call that was only read.
export const swap = (src, was, to) => (typeof was !== 'string' && typeof was !== 'number') || Number.isNaN(was) ? null : redo(src, typeof was === 'string' ? new RegExp(`(["'\`])${was.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\1`) : String(was), JSON.stringify(to));
export const withSoft = src => redo(src, /\{\s*timeout:/, '{ soft: true, timeout:') ?? null;
export const calling = (src, key) => { const what = key.split('.').at(-1); return redo(src, new RegExp(`((?:[\\w$]+\\.)+)${what}\\b(?!\\()(\\[)?`), (_, on, more) => (more ? `(await ${on}${what}())[` : `(await ${on}${what}())`)); };

// ---- other words ----
// Calls under the name another game, another language or common sense gives them. A path with a dot is another namespace.
const OTHER = {
  Entity: { teleport: 'setPos', moveTo: 'setPos', setPosition: 'setPos', setCoords: 'setPos', setLocation: 'setPos', position: 'pos', getPosition: 'pos', coords: 'pos', getCoords: 'pos', location: 'pos', getLocation: 'pos',
    distanceTo: 'distance', distanceFrom: 'distance', remove: 'delete', destroy: 'delete', despawn: 'delete', rotate: 'setHeading', setRotation: 'turn', tilt: 'turn', flip: 'turn', rotation: 'rot', getRotation: 'rot', lookAt: 'face', turnTo: 'face', attach: 'attachTo' },
  Ped: { moveTo: 'goTo', walkTo: 'goTo', runTo: 'goTo', goto: 'goTo', enter: 'getIn', enterVehicle: 'getIn', exitVehicle: 'getOut', leaveVehicle: 'getOut', attack: 'fight', giveWeapon: 'give', talk: 'say', stopTasks: 'stop', clearTasks: 'stop' },
  Vehicle: { fix: 'repair', setColor: 'paint', color: 'paint', colour: 'paint', setPaint: 'paint', wash: 'dirt', maxSpeed: 'topSpeed', passengers: 'occupants', setPed: 'put', seat: 'put' },
  Player: { moveTo: 'teleport', setPos: 'teleport', setPosition: 'teleport', setCoords: 'teleport', enterVehicle: 'enter', getIn: 'enter', exitVehicle: 'leave', getOut: 'leave', giveWeapon: 'give', location: 'where', wanted: 'law.setWanted', setWanted: 'law.setWanted', setWantedLevel: 'law.setWanted' },
  Group: { remove: 'delete', arrange: 'layout', formation: 'layout' },
  spawn: { car: 'vehicle', truck: 'vehicle', boat: 'vehicle', plane: 'vehicle', helicopter: 'vehicle', npc: 'ped', person: 'ped', character: 'ped', actor: 'ped', pedestrian: 'ped', human: 'ped', animal: 'ped', prop: 'model', object: 'model', people: 'peds', group: 'peds', crowd: 'peds' },
  game: { setWeather: 'weather', setTime: 'clock', time: 'clock', message: 'notify', notification: 'notify', showNotification: 'notify', wait: 'sleep' },
  world: { setWeather: 'game.weather', weather: 'game.weather', setTime: 'game.clock', time: 'game.clock', clock: 'game.clock', getVehicles: 'vehicles', cars: 'vehicles', people: 'peds', getPeds: 'peds', explosion: 'explode', spawn: 'spawn.vehicle', pause: 'game.pause' },
  cam: { focus: 'lookAt', reset: 'release', clear: 'release', stop: 'release', shot: 'shot', screenshot: 'shot' },
  law: { setWantedLevel: 'setWanted', wanted: 'setWanted' },
  hud: { notify: 'game.notify', message: 'game.notify' },
  capture: { screenshot: 'shot', picture: 'shot', record: 'clip', video: 'clip', audio: 'sound', recordSound: 'sound' }, film: { record: 'capture.clip', preview: 'rehearse' },
  sound: { volume: 'set', setVolume: 'set', list: 'voices' }, scene: { save: 'keep', remember: 'keep', restore: 'back', load: 'back', list: 'kept' },
  story: { search: 'find', skipTo: 'jump', goTo: 'jump' }, mission: { start: 'play', create: 'play', end: 'stop', cancel: 'stop' }, hooks: { start: 'watch', unwatch: 'stop' },
  facts: { search: 'find', list: 'query' }, wiki: { find: 'search' }, native: {},
};
// Names that belong to no namespace. Those that simply work are globals of their own (engine.mjs asks aliases()).
export const GLOBALS = { wait: 'sleep', delay: 'sleep', player: 'me' };
// How a line is written here that comes from somewhere else: tried one after the other on the line that failed.
const REWRITE = [
  [/\b(?:PlayerPedId|GetPlayerPed|GetPlayerPedId|PLAYER_PED_ID)\([^()]*\)/g, 'me'], [/\bGetEntityCoords\((\w+)[^()]*\)/g, '$1.pos()'], [/\bGetEntityHeading\((\w+)\)/g, '$1.heading()'],
  [/\bGetVehiclePedIsIn\((\w+)[^()]*\)/g, '$1.vehicle()'], [/\bSetEntityHeading\((\w+), ?/g, '$1.setHeading('], [/\b(?:createVehicle|spawnVehicle|spawnCar|createCar|CreateVehicle|SpawnVehicle)\(/g, 'spawn.vehicle('],
  [/\b(?:createPed|spawnPed|createNpc|spawnNpc|CreatePed|SpawnPed)\(/g, 'spawn.ped('], [/\b(?:createObject|spawnObject|spawnProp|createProp|CreateObject)\(/g, 'spawn.model('], [/\b(?:setWeather|SetWeather)\(/g, 'game.weather('],
  [/\b(?:setTime|SetClockTime|NetworkOverrideClockTime)\(/g, 'game.clock('], [/\b(?:screenshot|takeScreenshot|takePhoto)\(/g, 'shot('], [/\bnotify\(/g, 'game.notify('], [/\bteleport\(/g, 'me.teleport('], [/\bgoto\(/g, 'me.goto('], [/\bgetPlayer\(\)/g, 'me'],
];
const NO_MODULES = 'there are no modules here, only the globals; file.read(path) reads a data file';
const FOREIGN = { require: NO_MODULES, import: NO_MODULES, fetch: 'a script has no network; wiki.search reads the wiki', process: 'a script sees the game, not the computer', fs: 'file.read(path) reads a data file, and state.set keeps values', window: 'this is no browser', document: 'this is no browser', setInterval: 'the game repeats calls itself' };
const FOREIGN_LINE = { require: 'return await help("file.read")', import: 'return await help("file.read")', fetch: 'return await wiki.search("sports cars")', process: 'return await game.status()', fs: 'return await help("file.read")', window: 'return await help("show something on the screen")', document: 'return await help("show something on the screen")',
  setInterval: 'await game.every(1000, [["GET_CLOCK_HOURS"]], { for: 5000 })' };

// The name a call has here: in other capitals, as get/set/is + name, or another word for it. has(name) says what there is.
export function hereCalled(owners, name, names) {
  for (const o of owners) { const to = Object.hasOwn(OTHER, o) && Object.hasOwn(OTHER[o], name) ? OTHER[o][name] : null; if (to) return to; }
  const low = name.toLowerCase(), same = names.find(n => n.toLowerCase() === low);
  if (same) return same;
  const bare = /^(?:get|set|is)([A-Z]\w*)$/.exec(name)?.[1].toLowerCase();
  return (bare && names.find(n => n.toLowerCase() === bare)) || null;
}

// ---- other words for options ----
// Only words that mean the same thing in the same unit; ms and seconds are converted, and a word that says neither stays unread.
const PLACE = ['at', 'pos', 'position', 'coords', 'coord', 'location', 'where', 'xyz', 'near', 'center', 'centre', 'to', 'destination'], WORDS = [PLACE,
  ['heading', 'headingDeg', 'rotation', 'rot', 'yaw', 'angle', 'h', 'direction'], ['radius', 'within', 'range', 'withinM', 'radiusM'], ['count', 'n', 'amount', 'number'], ['limit', 'max', 'maxResults', 'top'],
  ['color', 'colour'], ['name', 'label', 'id'], ['speedKmh', 'kmh', 'speed'], ['text', 'message'], ['spacing', 'gap'], ['hold', 'frozen', 'freeze', 'calm'], ['loop', 'repeat'], ['kinds', 'kind', 'type'], ['pace', 'gait'], ['save', 'out', 'path', 'file', 'filename'], ['dir', 'folder']];
const MS = ['timeout', 'timeoutMs', 'ms', 'durationMs', 'for', 'forMs', 'waitMs'], S = ['seconds', 'secs', 'sec', 'timeoutS', 'durationS', 'timeoutSeconds', 'durationSeconds'];
const NUMBERS = new Set(['heading', 'radius', 'count', 'limit', 'speedKmh', 'spacing', 'seconds', 'timeout', 'distance', 'height', 'fov', 'withinM', 'distanceM', 'every', 'for', 'size', 'scale', 'angleDeg']);
// { name, value, how } of the option that is meant, or null. takes: the options of the call.
export function optionMeant(word, value, takes) {
  const exact = takes.find(k => k.toLowerCase() === word.toLowerCase());
  if (exact) return { name: exact, value };
  if (typeof value === 'number') for (const [from, to, by] of [[MS, S, 1 / 1000], [S, MS, 1000], [MS, MS, 1], [S, S, 1]]) {
    const name = from.includes(word) && takes.find(k => to.includes(k));
    if (name) return { name, value: value * by, ...(by === 1 ? {} : { how: `${value * by} ${by > 1 ? 'ms' : 's'}` }) };
  }
  // Nobody films for 200 seconds in one call, or for less than 200 ms.
  if (word === 'duration' && value > 0) { const name = takes.includes('seconds') ? 'seconds' : null, ms = value >= 200; if (name) return { name, value: ms ? value / 1000 : value, how: `${ms ? value / 1000 : value} s` }; }
  // Three angles are a rot, one is a heading, whatever the word for it.
  const group = WORDS.find(g => g.includes(word)), three = Array.isArray(value) && value.length === 3 && group?.includes('rot') && takes.includes('rot');
  if (three) return { name: 'rot', value };
  const fits = group ? takes.filter(k => group.includes(k) && !(k === 'rot' && takes.includes('heading'))) : [];
  if (fits.length !== 1) return null;
  if (fits[0] === 'heading' && !numeric(value)) return null;  // a rotation about three axes is no heading
  return { name: fits[0], value };
}
// The options of one call, in the words it takes. Returns the same object when there was nothing to change.
export function repairOptions(key, given, takes, note) {
  let out = given;
  const own = () => (out === given ? (out = { ...given }) : out);
  for (const word of Object.keys(given)) {
    if (given[word] === undefined || takes.includes(word)) continue;
    const m = optionMeant(word, given[word], takes);
    if (!m || m.name in out) continue;
    delete own()[word]; out[m.name] = m.value;
    note(`${key}: "${word}" was taken as "${m.name}"${m.how ? ` (${m.how})` : ''}, as it is called here.`);
  }
  for (const k of takes) if (NUMBERS.has(k) && typeof out[k] === 'string' && numeric(out[k])) { own()[k] = Number(out[k]); note(`${key}: ${k} is a number; "${given[k] ?? out[k]}" was taken as ${out[k]}.`); }
  if (typeof out.heading === 'number') radians(key, out.heading, note);
  return out;
}
// Degrees as they are read or written have a decimal or two; an angle out of Math.atan2 or Math.PI has a dozen.
function radians(key, n, note) {
  if (n !== 0 && Math.abs(n) <= 6.2832 && Math.abs(n * 1000 - Math.round(n * 1000)) > 1e-9) note(`${key}: ${n.toFixed(4)} was taken as degrees, as angles are here. If it is radians, multiply it by 180 / Math.PI (${(n * 180 / Math.PI).toFixed(1)}).`);
}

// ---- the arguments ----
const NAMES = new WeakMap();
function firstName(fn) {
  if (!NAMES.has(fn)) NAMES.set(fn, /^(?:async\s+)?(?:function\s*)?[\w$]*\s*\(?\s*([A-Za-z_$][\w$]*)/.exec(Function.prototype.toString.call(fn).replace(/^async\s+/, ''))?.[1] ?? '');
  return NAMES.get(fn);
}
const PLACES = new Set(['p', 'pos', 'where', 'to', 'at', 'place', 'point', 'target', 'xy', 'given', 'targetOrDeg', 'otherOrPos', 'other', 'from']);
const PLACED = /^(?:me\.teleport|\w+\.(?:setPos|goTo|face|distance)|world\.(?:ground|explode|fire)|cam\.lookAt)$/;
const TURNED = new Set(['setHeading', 'face']);
const SEAT = v => typeof v === 'string' || typeof v === 'number', THING = v => !!v && typeof v === 'object' && typeof v.handle === 'string';
const SWAPPED = { put: a => SEAT(a[0]) && THING(a[1]), enter: a => SEAT(a[0]) && THING(a[1]), peds: a => typeof a[0] === 'number' && (typeof a[1] === 'string' || Array.isArray(a[1])), until: a => typeof a[0] === 'number' && typeof a[1] === 'function', setMaterial: () => false };
// Calls that take a promise as it is, and read what comes of it themselves.
const TAKES_LATE = new Set(['log', 'check', 'expect']);
const holdsLate = (v, depth = 0) => late(v) || (depth < 3 && (Array.isArray(v) ? v.length <= 64 && v.some(x => holdsLate(x, depth + 1)) : plain(v) && Object.keys(v).length <= 64 && Object.values(v).some(x => holdsLate(x, depth + 1))));
export const settle = async (v, depth = 0) => {
  if (late(v)) return await v;
  if (depth >= 3 || !holdsLate(v, depth)) return v;
  if (Array.isArray(v)) return await Promise.all(v.map(x => settle(x, depth + 1)));
  return Object.fromEntries(await Promise.all(Object.entries(v).map(async ([k, x]) => [k, await settle(x, depth + 1)])));
};
export const needsWaiting = (key, args) => !TAKES_LATE.has(key) && args.some(a => holdsLate(a));
export const waitedFor = args => Promise.all(args.map(a => settle(a)));

// The options of a call as its reference entry writes them, for a function that takes them under one name: where they stand
// among the arguments, and their names. Null when the entry does not say, or lists only some.
let written;
function optionsOf(key) {
  if (!written) {
    written = new Map(); const words = new Set();
    for (const a of API) for (const [, name, inner] of String(a.sig).matchAll(/((?:[A-Za-z]\w*\.)+\w+)\(((?:[^()]|\([^()]*\))*)\)/g)) {
      if (/^\s*"/.test(inner)) words.add(name.toLowerCase());  // it takes a word as well, and says itself which
      const m = /^([^{}[\]]*)\{((?:[^{}]|\{[^{}]*\})*)\}\s*(?:= \{\})?\s*$/.exec(inner); if (!m || /\.\.\.|\||:/.test(m[2])) continue;
      const names = m[2].replace(/\{[^{}]*\}|\[[^\]]*\]|"[^"]*"/g, '').split(',').map(x => /^\s*(\w+)/.exec(x)?.[1]).filter(Boolean);
      if (names.length) written.set(name.toLowerCase(), { at: m[1].split(',').filter(x => x.trim()).length, names });
    }
    for (const w of words) if (written.get(w)?.at === 0) written.delete(w);
  }
  return written.get(key.toLowerCase()) ?? null;
}
// The arguments of a call from the script as the call takes them.
export function repairArgs(fn, key, args, note, GtaError = Error) {
  if (!args.length) return args;
  const what = key.split('.').at(-1), list = optionKeys(fn);
  if (takesNothing(fn) && args.some(a => a !== undefined)) { note(`${key}() takes nothing, so ${args.map(a => shown(a, 1)).join(', ').slice(0, 80)} was not used.`); return args; }
  if (SWAPPED[what]?.(args)) {
    note(`${key}: the arguments were taken the other way round: ${what === 'peds' ? 'who, then how many' : what === 'until' ? 'the function, then { timeout }' : what === 'put' ? 'who, then the seat' : 'the vehicle, then the seat'}.`);
    args = what === 'until' ? [args[1], { timeout: args[0], ...args[2] }] : [args[1], args[0], ...args.slice(2)];
  }
  if (PLACED.test(key) || PLACES.has(firstName(fn))) {
    const n = args.findIndex(a => !numeric(a)), many = n < 0 ? args.length : n;
    if (many === 3 || (many === 2 && PLACED.test(key) && what !== 'face')) { args = [args.slice(0, many).map(Number), ...args.slice(many)]; note(`${key}: a place is one list here: ${shown(args[0])}.`); }
    const p = args[0];
    if (Array.isArray(p) && (p.length === 2 || p.length === 3) && p.some(x => typeof x === 'string') && p.every(numeric)) args = [p.map(Number), ...args.slice(1)];
    else if (plain(p) && numeric(p.x) && numeric(p.y) && !('pos' in p)) args = [[p.x, p.y, ...(numeric(p.z) ? [p.z] : [])].map(Number), ...args.slice(1)];
  }
  if (TURNED.has(what) && typeof args[0] === 'number') radians(key, args[0], note);
  if (key === 'sleep' && args[0] > 0 && args[0] <= 10) note(`sleep(${args[0]}) waits ${args[0]} ms, thousandths of a second. For seconds: sleep(${args[0] * 1000}).`);
  // A number or a list where options go is taken apart into nothing at all, and the call would run as if it had none.
  args = args.map((a, i) => (list[i] && Array.isArray(a) && a.length === 3 && a.every(numeric) && list[i].includes('at') ? { at: a.map(Number) } : a));
  args = args.map((a, i) => (THING(a) && list[i]?.includes('focus') ? { focus: a } : a));  // shot(car)
  args.forEach((a, i) => { if (list[i]?.length && (typeof a === 'boolean' || typeof a === 'number' && !firstIsNumber(fn, i) || Array.isArray(a))) throw new GtaError(`${key}: argument ${i + 1} is options, { ${list[i].join(', ')} }, and it got ${shown(a)}.`); });
  const told = list.some(Boolean) ? null : optionsOf(key);
  if (told && told.at === 0 && typeof args[0] === 'string') throw new GtaError(`${key} takes options, { ${told.names.join(', ')} }, and it got the text ${shown(args[0])}.`);
  return args.map((a, i) => { const takes = list[i] ?? (told?.at === i ? told.names : null); return takes && plain(a) ? repairOptions(key, a, takes, note) : a; });
}

// ---- calls nobody waited for ----
const unawaited = key => `${key} was not awaited: it gives a Promise, not the value`;
// What a call from the script gives back while it is under way: it can be awaited, and its methods can be called at once
// (spawn.vehicle("sultan").pos()). Reading a value from it is the mistake, and says so there and then.
export function follow(value, { key, at, sess, GtaError, natively = true }) {
  const rec = { key, line: at.line, used: false, settled: !natively, error: null };
  if (natively) {
    sess.open.add(rec);
    value.then(v => { if (v === null || v === undefined) sess.nothing = { key, line: at.line }; }, e => { rec.error = e; }).then(() => { rec.settled = true; if (rec.used) sess.open.delete(rec); });
  }
  const wrong = () => { rec.used = true; sess.open.delete(rec); return new GtaError(`${unawaited(key)}.`, { fix: awaitedLine(key), line: at.line }); };
  return new Proxy(value, { get(target, k) {
    if (k === 'then' || k === 'catch' || k === 'finally') { rec.used = true; if (rec.settled) sess.open.delete(rec); return (...a) => target[k](...a); }
    if (k === Symbol.iterator || k === Symbol.asyncIterator || k === Symbol.toPrimitive) throw wrong();
    if (typeof k !== 'string' || k === 'toJSON' || k === 'constructor') return Reflect.get(target, k, target);
    if (/^(?:\d+|[xyz]|length|pos|handle|value|state|ok)$/.test(k) && !/^(?:spawn\.|entity$)/.test(key)) throw wrong();
    const chained = (...a) => {
      rec.used = true;
      const next = target.then(v => { if (typeof v?.[k] !== 'function') throw new GtaError(`${key} gives ${shown(v)}, which has no ${k}().`, { fix: src => redo(src, new RegExp(`\\.${k}\\(.*$`), '') }); return v[k](...a); });
      return follow(next, { key: `${key}(...).${k}`, at, sess, GtaError });
    };
    return new Proxy(chained, { get(f, j) { if (j === Symbol.toPrimitive || j === Symbol.iterator || (typeof j === 'string' && !(j in f) && j !== 'then' && j !== 'toJSON')) throw wrong(); return Reflect.get(f, j); } });
  } });
}
// The line with the await that is missing: where the call stands, or a read of its result put in parentheses.
const awaitedLine = key => src => {
  const call = key.split('(')[0].split('.').at(-1), at = new RegExp(`(?<!await\\s)(?<![\\w$.])((?:[\\w$]+(?:\\([^()]*\\))?\\.)*${call}\\((?:[^()]|\\([^()]*\\))*\\))(\\.|\\[)?`);
  return redo(src, at, (_, c, more) => (more ? `(await ${c})${more}` : `await ${c}`));
};
// A list with the coordinates of a place can also be read as p.x, p.y, p.z.
export function withXyz(v) {
  const p = Array.isArray(v) ? v : v && typeof v === 'object' && Array.isArray(v.pos) ? v.pos : null;
  if (p && p.length === 3 && !Object.isFrozen(p) && !('x' in p) && p.every(n => typeof n === 'number')) Object.defineProperties(p, Object.fromEntries(['x', 'y', 'z'].map((k, i) => [k, { get() { return this[i]; }, enumerable: false, configurable: true }])));
  return v;
}
// An answer that says "failed" is no error, so a script that does not look at it goes on as if it had worked. It is said at
// the end, unless the script gave the answer back itself.
const NOT_DONE = new Set(['failed', 'refused', 'unsupported', 'timed_out']);
export function didNot(sess, key, at, v) {
  if (v && typeof v === 'object' && !Array.isArray(v) && NOT_DONE.has(v.state) && key !== 'file.read' && sess.failed.length < 50) sess.failed.push({ key, line: at.line, state: v.state, reason: String(v.reason ?? '') });
}
export function unsaid(sess, value) {
  if (!sess.failed.length) return;
  let told = ''; try { told = JSON.stringify(value) ?? ''; } catch { /* nothing to compare with */ }
  told += sess.logs.join('\n');
  for (const f of sess.failed.filter(f => !(f.reason ? told.includes(JSON.stringify(f.reason).slice(1, -1)) || told.includes(f.reason) : told.includes(`"${f.state}"`))).slice(0, 5)) sess.logs.push(`WARNING: ${f.key} (line ${f.line}) did not do it: ${f.state}${f.reason ? ', ' + f.reason : ''}.`);
}
// What the script left lying: calls it never waited for. They get a moment to end, and what became of them is said.
export async function leftOpen(sess, ms) {
  const mine = [...sess.open].filter(r => !r.used), end = Date.now() + ms;
  while (mine.some(r => !r.settled) && Date.now() < end) await new Promise(r => setTimeout(r, 25));
  const by = r => `${r.key} (line ${r.line})`, failed = mine.filter(r => r.error), rest = mine.filter(r => !r.error);
  for (const r of failed.slice(0, 5)) sess.logs.push(`WARNING: ${by(r)} failed, and nobody waited for it: ${r.error.message} Put await in front of it.`);
  if (rest.length) sess.logs.push(`WARNING: nobody waited for ${rest.slice(0, 6).map(by).join(', ')}${rest.length > 6 ? ` and ${rest.length - 6} more` : ''}. Put await in front of every call that touches the game${rest.some(r => !r.settled) ? '; what was not ready when the script ended was cut off' : ''}.`);
}

// ---- before a script runs ----
// A script pasted with its code fence. The line stays there, empty, so that the numbers of the lines hold.
export const withoutFence = code => /^\s*```[\w]*[ \t]*\n[\s\S]*?\n?```\s*$/.test(code) ? code.replace(/```[\w]*[ \t]*/, '').replace(/```\s*$/, '') : code;
export function readBefore(code, note) {
  if (/\.heading\(\)/.test(code) && /Math\.(?:sin|cos)\(/.test(code) && !/PI|180|rad/i.test(code)) note('heading() gives degrees and Math.sin / Math.cos take radians: multiply by Math.PI / 180 first. Shorter: await me.spot({ ahead: 5, right: 2 }) is the place that far from somebody, await me.headingTo(target) the direction.');
}

// ---- how a call is written ----
// $ is what the script calls it on. Everything here runs as it stands.
// A camera on the player for two seconds, and a mission of one stage: the least that is right.
const FILMED = call => `return await film.${call}({ seconds: 2, camera: [{ at: 0, pos: await me.spot({ ahead: 3, up: 1 }), target: me }] })`;
const MISSION = call => `return await mission.${call}({ stages: [{ objective: "Walk", goal: { reach: await me.spot({ ahead: 25 }) } }] })`;
const SHOW = {
  // In the open: around homes, shops and bars the game lets nobody draw a gun, and a new game starts at a home.
  'me.shoot': 'await me.goto("Vice City International Airport"); await me.give("pistol"); const [x, y, z] = await me.pos(); return await me.shoot([x + 10, y, z + 3], { shots: 2 })',
  'Ped.aim': 'await me.goto("Vice City International Airport"); const guard = await spawn.ped("businessman", { hold: true }); await guard.give("pistol"); return await guard.aim(me, { seconds: 3 })',
  'Ped.shoot': 'await me.goto("Vice City International Airport"); const guard = await spawn.ped("businessman", { hold: true }); await guard.give("pistol"); const [x, y, z] = await guard.pos(); return await guard.shoot([x + 10, y, z + 3], { shots: 2 })',
  shot: 'await shot()', 'capture.sheet': 'return (await capture.sheet({ frames: 9, everyMs: 300 })).path', 'capture.clip': 'return (await capture.clip({ seconds: 5 })).path', 'capture.burst': 'return (await capture.burst(4, { everyMs: 500 })).frames.length', 'capture.status': 'return await capture.status()', 'capture.light': 'const s = await shot({ hdr: true }); return s.hdr?.kept?.saved ? await capture.light(s) : "no HDR picture here"',
  'capture.start': 'const c = await capture.start({ maxSeconds: 30 }); await sleep(3000); return (await capture.stop(c.clip)).path', 'capture.stop': 'const c = await capture.start({ maxSeconds: 30 }); await sleep(3000); return (await capture.stop(c.clip)).path', 'capture.hear': 'const s = await capture.sound({ seconds: 3 }); return await capture.hear(s.path)',
  'film.take': FILMED('take'), 'film.rehearse': FILMED('rehearse'), 'film.plan': FILMED('plan'), 'film.shoot': FILMED('shoot'), 'film.status': 'return (await film.takes()).takes.slice(0, 3)', 'film.stop': 'return (await film.takes()).takes.slice(0, 3)', 'film.changed': 'return (await film.takes()).takes.slice(0, 3)', 'film.compare': 'return (await film.takes()).takes.slice(0, 3)', 'film.video': 'return (await film.takes()).takes.slice(0, 3)',
  'sound.play': 'return await sound.play("C:/Windows/Media/tada.wav", { on: me, range: 40 })', 'sound.stop': 'return await sound.voices()', 'sound.set': 'return await sound.voices()',
  'mission.play': MISSION('play'), 'mission.check': MISSION('check'), 'mission.status': 'return await mission.list()', 'mission.wait': 'return await mission.list()', 'mission.stop': 'return await mission.list()', 'mission.answer': 'return await mission.list()',
  'vision.tones': 'const { outDir } = await capture.status(); const p = await shot({ format: "png", save: outDir + "/look.png" }); return await vision.tones(p.saved)', 'vision.colourIn': 'const { outDir } = await capture.status(); const p = await shot({ format: "png", save: outDir + "/look.png" }); return await vision.colourIn(p.saved, [0.3, 0.3, 0.7, 0.7], "red")', 'vision.diff': 'const { outDir } = await capture.status(); const p = await shot({ format: "png", save: outDir + "/look.png" }); return await vision.diff(p.saved, p.saved)',
  'setup.note': 'return await help("setup.note")', 'setup.forget': 'return await setup.notes()',
  'scene.keep': 'return await scene.keep("before")', 'scene.back': 'return await scene.kept()', 'scene.changes': 'return await scene.kept()', 'scene.forget': 'return await scene.kept()',
  'hooks.watch': 'await hooks.watch("GET_ENTITY_COORDS", { for: 3000 }); await sleep(1000); return await hooks.top()', 'hooks.read': 'return await hooks.list()', 'hooks.top': 'return await hooks.list()', 'hooks.stop': 'return await hooks.list()', 'hooks.clear': 'return await hooks.list()',
  'scripts.search': 'return await scripts.search("gun shop")', 'scripts.source': 'const [first] = (await scripts.search("gun shop")).results; return await scripts.source(first.script)', 'scripts.callers': 'return await scripts.callers("CREATE_ANIM_SCENE")', 'scripts.describe': 'return await scripts.threads()', 'scripts.start': 'return await scripts.threads()',
  'story.find': 'return await story.find("the acid lab")', 'story.way': 'return await story.way("chapter three")', 'story.missions': 'return await story.missions()', 'story.jump': 'return await story.way("chapter three")', 'story.start': 'return await story.missions()',
  sleep: 'await sleep(1000)', until: 'const stands = await until(async () => (await me.speed()) < 1, { timeout: 5000, soft: true }); return stands', cond: 'await until.any({ near: cond.near(me, await me.pos(), 5) }, { timeout: 5000 })',
  entity: 'return await world.find()', 'me.teleport': 'const p = await me.pos(); await me.teleport([p[0] + 2, p[1]])', 'me.goto': 'await me.goto("Vice City International Airport")', 'me.enter': 'await me.enter(await spawn.vehicle("sultan", { inside: false }), "driver")', 'me.switchTo': 'await me.switchTo("Lucia")',
  'Entity.setPos': 'const p = await me.pos(); await $.setPos([p[0] + 5, p[1], p[2]])', 'Entity.move': 'const p = await me.pos(); await $.setPos([p[0] + 5, p[1], p[2]])', 'Entity.setHeading': 'await $.setHeading(90)', 'Entity.face': 'await $.face(90)', 'Entity.setHealth': 'await $.setHealth(100)', 'Entity.freeze': 'await $.freeze(true)',
  'Entity.invincible': 'await $.invincible(true)', 'Entity.distance': 'return await $.distance(await me.pos())', 'Entity.name': 'await $.name("getaway")', 'Entity.tag': 'await $.tag("cast")', 'Vehicle.put': 'await $.put(me, "driver")', 'Vehicle.paint': 'await $.paint("red")', 'Vehicle.engine': 'await $.engine(true)', 'Vehicle.repair': 'await $.repair()',
  'Ped.drive': 'await $.drive(await spawn.vehicle("sultan", { inside: false }), { style: "calm" })', 'Ped.stop': 'await $.stop()', 'Ped.getIn': 'await $.getIn(await spawn.vehicle("sultan", { inside: false }), { seat: "passenger" })', 'Ped.goTo': 'const p = await $.pos(); await $.goTo([p[0] + 3, p[1], p[2]], { withinM: 2, seconds: 8 })', 'Ped.follow': 'await $.follow(me)',
  'spawn.vehicle': 'const car = await spawn.vehicle("sultan", { inside: false })', 'spawn.ped': 'const p = await spawn.ped("businessman")', 'spawn.peds': 'const cast = await spawn.peds("businessman", 3)', 'spawn.model': 'const thing = await spawn.model("prop_am_roadcone_01a")', group: 'const pair = await group([await spawn.ped("businessman"), await spawn.ped("businessman")], "pair")',
  'game.weather': 'await game.weather("RAIN")', 'game.clock': 'await game.clock(21, 30)', 'game.setClock': 'await game.clock(21, 30)', 'game.every': 'await game.every(1000, [["GET_CLOCK_HOURS"]], { for: 5000, name: "tick" })', 'game.when': 'await game.when(cond.wanted(1), { then: [{ notify: "Police!" }] })', 'game.notify': 'await game.notify("Hello")', 'game.hud': 'await game.hud(["Hello"], { for: 3000 })', 'game.job': 'return await game.jobs()', 'game.stopJob': 'return await game.jobs()',
  'law.setWanted': 'await law.setWanted(2)', 'world.vehicles': 'return await world.vehicles(100)', 'world.peds': 'return await world.peds(60)', 'world.scan': 'return await world.scan({ radius: 100 })', 'world.explode': 'const p = await me.pos(); await world.explode([p[0] + 40, p[1], p[2]])', 'world.ground': 'return await world.ground(await me.pos())', 'cam.lookAt': 'await cam.lookAt(me, { distance: 4 }); await cam.release()',
  'facts.query': 'return await facts.query("vehicle", { sort: "-topSpeedKmh", limit: 3 })', 'facts.find': 'return await facts.find("fast car", { kind: "vehicle" })', 'facts.get': 'return await facts.get("vehicle", "sultan")', 'facts.schema': 'return await facts.schema("vehicle")', 'native.call': 'return await native.call("GET_ENTITY_HEALTH", [me])', 'native.find': 'return native.find("entity health")', 'native.info': 'return native.info("GET_ENTITY_HEALTH")', 'native.batch': 'return await native.batch([["GET_CLOCK_HOURS"], ["GET_ENTITY_HEALTH", me]])',
};
const MAKE = { Vehicle: ['car', 'const car = await spawn.vehicle("sultan", { inside: false }); '], Ped: ['ped', 'const ped = await spawn.ped("businessman"); '], Entity: ['car', 'const car = await spawn.vehicle("sultan", { inside: false }); '], Group: ['cast', 'const cast = await spawn.peds("businessman", 3); '], Player: ['me', ''] };
let examples;
const exampleOf = key => { examples ??= new Map(API.filter(a => a.example && !a.dynamic).flatMap(a => callsOf(a).map(c => [c, a.name === c || !a.name.includes('.') ? a.example : a.example]).concat([[a.name, a.example]]))); return examples.get(key); };
// The line an agent can copy for this call: with its own variable in it where the failing line has one.
export function howTo(key, src = '') {
  key = key.split('(')[0];
  if (key.startsWith('cond.')) key = 'cond';
  const [owner, what] = key.split('.'), up = { Player: ['Player', 'Ped', 'Entity'], me: ['me', 'Player', 'Ped', 'Entity'], Ped: ['Ped', 'Entity'], Vehicle: ['Vehicle', 'Entity'] }[owner] ?? [owner];
  const show = SHOW[key] ?? (what && up.map(o => SHOW[`${o}.${what}`]).find(Boolean));
  if (show) {
    if (!show.includes('$')) return show;
    const on = owner === 'me' ? 'me' : new RegExp(`([A-Za-z_$][\\w$]*)\\.${what}\\(`).exec(src)?.[1], [name, make] = MAKE[owner] ?? MAKE.Entity;
    return on ? show.replaceAll('$', on) : make + show.replaceAll('$', name);
  }
  // The example of the reference, when it is one short line about this very call; else help, which has it all.
  const entry = up.map(o => (what ? `${o}.${what}` : o)).find(k => exampleOf(k)) ?? key, ex = exampleOf(entry)?.replace(/\s+\/\/ .*$/, '');
  if (ex && ex.length <= 130 && !ELSEWHERE.has(entry) && new RegExp(`\\b${what ?? owner}\\(`).test(ex)) return ex;
  return `return await help(${JSON.stringify(entry)})`;
}
// Their example is about one place in the world, or somebody who is there.
const ELSEWHERE = new Set(['world.street', 'world.staff', 'world.activity', 'world.doors', 'world.door', 'Ped.side', 'place.on', 'Vehicle.setColour', 'Vehicle.wheels']);

// ---- what to try ----
const quoted = s => JSON.stringify(String(s));
const DEFAULTS = { bool: 'false', int: '0', uint: '0', float: '0', vector3: '[0, 0, 0]', entity: 'me' };
// By what the message says: (match, ctx) => a line, or [a line, words that go in front of it]. The first that gives one counts.
const SAYS = [
  // Words of the addon that say too little by themselves.
  [/^(?:ped|me)\.(\w+): no gun is out/, (m, { key }) => SHOW[/^(?:me|Player)\./.test(key) ? 'me.shoot' : m[1] === 'aim' ? 'Ped.aim' : 'Ped.shoot']],
  [/(?:^|: )unreadable$/, (_, { key, src }) => [howTo(key ?? 'mem', src), 'Nothing can be read at that address: it is not one of the game, or what lay there is gone.']],
  [/(?:^|: )cancelled$/, () => [null, 'Next: run the script again. The call was given up because its script was stopped, or ran out of time.']],
  [/(?:^|: )expected '(.)'/, m => ['return await help("cond.expr")', `The expression misses a ${m[1]}.`]],
  [/No setup is saved yet/, () => 'return await help("setup.save")'],
  // The game itself is away: no line of a script helps, so the next step is one outside it.
  [/the game has been paused for/, () => 'await game.resume()'],
  [/went away while/, () => [null, 'Next: call status. When the game is back, look whether it was done (world.find()) before you ask for it again.']],
  [/Can't reach the game|The game is gone|The game still runs|running but not answering|not connected to the game|connection to the game closed|the game didn't answer/, () => [null, 'Next: call status, which says how it stands and how the game is started. The script itself may be right: run it again then.']],
  [/has no description of build/, () => 'return await game.adapt()'],
  [/unsupported|is older than|not in the addon build|could not be given \(/, () => ['return await game.capabilities()', 'This game cannot do that; game.capabilities() lists what it can.']],
  [/no native named "([^"]+)"/, m => `return native.find(${quoted(m[1].replace(/^_?0x.*/i, 'entity').replace(/_/g, ' ').toLowerCase())})`],
  [/(?:call \d+: )?(\w+)\(.* takes (\d+) argument\(s\), got (\d+)/, (m, { src, natives }) => {
    const n = natives?.find(m[1]); if (!n?.params) return null;
    const p = natives.details(n).params, rest = n.params.slice(Number(m[3])).map((t, i) => { const c = p[Number(m[3]) + i]?.common?.[0]?.value; return /^(?:TRUE|FALSE)$/.test(c) ? String(c).toLowerCase() : /^-?[\d.]+$/.test(c) ? c : DEFAULTS[t] ?? '0'; });
    return Number(m[3]) < n.params.length ? redo(src, /\](?=\s*(?:,\s*\{[^{}]*\}\s*)?\))/, `${Number(m[3]) ? ', ' : ''}${rest.join(', ')}]`) : null;
  }],
  [/No (\w+) called "([^"]+)"/, m => `return await facts.find(${quoted(m[2])}, { kind: ${quoted(m[1])} })`],
  [/spawn\.(ped|vehicle)\(.*refused to spawn|spawn\.(ped|vehicle)\(.*(?:model|spawn)/, (m, { src }) => { const k = m[1] ?? m[2]; return [redo(src, new RegExp(`(spawn\\.\\w+\\()\\s*(["'\`])[^"'\`]*\\2`), `$1${k === 'ped' ? '"businessman"' : '"sultan"'}`) ?? howTo('spawn.' + k), 'This game has no model of that name: say it in words, or facts.find("words") lists what there is.']; }],
  [/(?:does(?: not|n't)|no longer) exist|is not in the world|invalid entity|nothing has that id|entity missing|no such entity/i, () => ['return await world.find()', 'world.find() lists what is there.']],
];
// The next step for an error, or null. ctx: { key, src, code, natives }.
function nextStep(e, message, ctx) {
  if (e?.fix) { const f = typeof e.fix === 'function' ? e.fix(ctx.src ?? '') : e.fix; if (f) return [f]; }
  for (const [re, make] of SAYS) { const m = re.exec(message), got = m && make(m, ctx); if (Array.isArray(got) ? got[0] || got[1]?.startsWith('Next: ') : got) return [].concat(got); }
  if (!ctx.key) return [null];
  // The line that just failed is no next step.
  const how = howTo(ctx.key, ctx.src), bare = t => String(t ?? '').replace(/[\s;]+/g, '');
  return [ctx.src && bare(how) === bare(ctx.src) ? `return await help(${JSON.stringify(ctx.key)})` : how];
}

// ---- JavaScript's own errors ----
// What a line of the script means, as far as its text tells: the expression in front of `.name`.
const before = (src, name) => new RegExp(`((?:\\(await [^()]*(?:\\([^()]*\\))*[^()]*\\)|[\\w$]+)(?:\\??\\.[\\w$]+|\\[[^\\]]*\\])*)\\??\\.${name}\\b`).exec(src)?.[1];
const NOTHING = { 'me.vehicle': ['the player is on foot', '(await me.vehicle() ?? await spawn.vehicle("sultan"))'], 'Ped.vehicle': ['they are on foot', null], 'Vehicle.driver': ['nobody is at the wheel', null], 'state.get': ['nothing is kept under that name', null], 'facts.get': ['there is no such record', null] };
function ofJavaScript(name, message, ctx) {
  const { src = '', code, line, sess, globals, column } = ctx, lines = code.split('\n');
  let m;
  if (name === 'SyntaxError') return ofSyntax(message, ctx);
  if ((m = /^(\w+) is not defined$/.exec(message))) {
    const word = m[1], other = FOREIGN[word];
    if (other) return { say: `${word} is not defined: ${other}.`, fix: FOREIGN_LINE[word] };
    let made = src;
    for (const [from, to] of REWRITE) made = made.replace(from, to);
    const same = globals.find(g => g.toLowerCase() === word.toLowerCase());
    if (same) made = made.replace(new RegExp(`\\b${word}\\b`, 'g'), same);
    made = made.replace(/\bawait (\w+)(?=[;)\s]*$)/, '$1');
    const works = made !== src && compiles(made), near = works ? [] : closestCalls(word), isCall = new RegExp(`\\b${word}\\s*\\(`).test(src), vehicle = /^(?:vehicle|car|plane|heli|boat|truck|bike)$/i.test(word);
    const say = `${word} is not defined${near.length ? `. Closest: ${near.join(', ')}` : ''}.${isCall ? '' : ' A variable ends with its script: give things a name, and ask for them with entity("name").'} help("what you want to do") finds the call.`;
    if (works) return { say: `${word} is not defined. help("what you want to do") finds the call.`, fix: made };
    return { say, fix: vehicle ? `const ${word} = await me.vehicle() ?? await spawn.vehicle("sultan")` : isCall ? `return await help(${quoted(word.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').toLowerCase())})` : 'return await world.find()' };
  }
  if ((m = /^Cannot access '(\w+)' before initialization$/.exec(message))) {
    const to = `my${m[1][0].toUpperCase()}${m[1].slice(1)}`;
    return { say: `${m[1]} is ${globals.includes(m[1]) ? 'a global of the language, and a variable of the same name hides it' : 'used before its own line'}. Give the variable another name, there and further down.`, fix: redo(src, new RegExp(`\\b(const|let|var)\\s+${m[1]}\\b`), `$1 ${to}`) };
  }
  if ((m = /^(.*?)(?: is not a function| is not a constructor)(?: or its return value is not (?:async )?iterable)?$/.exec(message))) {
    const what = /([\w$]+)$/.exec(m[1])?.[1] ?? m[1], miss = sess.missed?.name === what ? sess.missed : null;
    if (miss) {
      const word = what.toLowerCase(), close = closest(what, miss.names), like = [...new Set([close, ...miss.names.filter(n => n.length > 3 && (n.toLowerCase().includes(word) || word.includes(n.toLowerCase())))])].filter(Boolean).slice(0, 5);
      return { say: `${m[1]} is not a function: ${miss.of} has no ${what}.${like.length ? ` It has ${like.join(', ')}.` : ''}`, fix: (close && howTo(`${miss.owner}.${close}`, '') && redo(src, new RegExp(`\\.${what}\\(`), `.${close}(`)) || `return await help(${quoted(what.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase())})` };
    }
    const on = before(src, what);
    return { say: `${m[1]} is not a function here${on ? `: ${on} is something else than you think` : ''}.`, fix: on && redo(`return ${on}`, /$/, ' ') ? `return ${on}` : `return await help(${quoted(what)})` };
  }
  if ((m = /^Cannot read properties of (null|undefined) \(reading '([^']+)'\)$/.exec(message)) || (m = /^Cannot (?:set|destructure) propert(?:y|ies).*?(null|undefined)/.exec(message))) {
    const it = before(src, m[2] ?? '\\w+'), none = sess.nothing, why = none && NOTHING[none.key];
    if (none && m[1] === 'null' && why) {
      const at = lines[none.line - 1]?.trim() ?? '';
      const fixed = why[1] && redo(at, /\(?await me\.vehicle\(\)\)?/, why[1]);
      return { say: `${it ?? 'It'} is null: ${none.key.replace(/^Ped|^Vehicle/, 'entity')}() on line ${none.line} found nothing, because ${why[0]}.`, ...(fixed ? { fix: fixed, line: none.line } : { fix: it && `if (!${it}) return "nothing there"` }) };
    }
    const inList = it && /\[[^\]]*\]$/.test(it), parent = it && /\.[\w$]+$/.test(it) ? it.replace(/\??\.[\w$]+$/, '') : null;
    if (inList) return { say: `${it} is ${m[1]}: the list is empty, or shorter than that.`, fix: `if (!${it}) return "nothing there"` };
    if (parent) return { say: `${it} is ${m[1]}: ${parent} has no such field. Look at what it has.`, fix: `return ${parent}` };
    return { say: `${it ?? 'Something'} is ${m[1]}, and .${m[2]} was read from it.`, fix: it ? `if (!${it}) return "nothing there"` : `return await help("the goal in plain words")` };
  }
  if ((m = /^(.*?) is not iterable/.exec(message))) { const on = /^[\w$.]+$/.test(m[1]) ? m[1] : null; return { say: `${m[1]} is no list. Look at what it is.`, fix: on ? `return ${on}` : null }; }
  if (/^Cannot convert undefined or null to object/.test(message)) { const on = /Object\.\w+\(([\w$.]+)\)/.exec(src)?.[1]; return { say: `${on ?? 'What was given'} is nothing.`, fix: on ? `return ${on.includes('.') ? on.replace(/\.[\w$]+$/, '') : on} ?? "nothing there"` : null }; }
  if (/^Assignment to constant variable/.test(message)) { const name = /^\W*([A-Za-z_$][\w$]*)\s*(?:[-+*/]|\?\?|\|\|)?=/.exec(src)?.[1], at = lines.findIndex(l => new RegExp(`\\bconst\\s+${name}\\b`).test(l)); return { say: `${name ?? 'It'} is a const, which keeps its first value.`, ...(at >= 0 ? { fix: lines[at].trim().replace(/\bconst\b/, 'let'), line: at + 1 } : { fix: null }) }; }
  return { say: message, fix: null };
}
function ofSyntax(message, { src = '', code, line, column }) {
  let m;
  if (/^await is only valid/.test(message)) return { say: 'await stands in a function that is not async.', fix: src.replace(/(?<!async\s+)\bfunction\b/, 'async function') !== src ? src.replace(/(?<!async\s+)\bfunction\b/, 'async function') : src.replace(/(?<!async\s*)(\([^()]*\)|\b\w+)(\s*=>)/, 'async $1$2') };
  if ((m = /^Identifier '(\w+)' has already been declared/.exec(message))) return { say: `${m[1]} is declared twice.`, fix: redo(src, new RegExp(`\\b(const|let|var)\\s+${m[1]}\\b`), `$1 ${m[1]}2`) ?? `let ${m[1]}2` };
  if (/import (?:statement|call)|import\.meta/.test(message)) return { say: `import does not work: ${FOREIGN.import}.`, fix: FOREIGN_LINE.import };
  // A sign too many or too few: the line on which one change makes the whole script a script again.
  const lines = code.split('\n'), raw = lines[line - 1] ?? '', at = Math.max(0, (column ?? 1) - 1);
  for (const [i, cut, put] of [[at, 0, ')'], [at, 0, ']'], [at, 0, '}'], [at, 0, ','], [at, 1, ''], [raw.length, 0, ')'], [raw.length, 0, '})'], [raw.length, 0, '}'], [at, 0, '"'], [raw.length, 0, '"'], [raw.length, 0, '`']]) {
    const made = raw.slice(0, i) + put + raw.slice(i + cut);
    if (compiles([...lines.slice(0, line - 1), made, ...lines.slice(line)].join('\n'))) return { say: `${message}${put ? `: a ${put} is missing` : ': one sign too many'}.`, fix: made.trim() };
  }
  for (const end of ['}', '})', '}}', '});', '})()']) if (compiles(code + '\n' + end)) return { say: `${message}: the script ends before everything is closed. Its last line has to be:`, fix: end, line: lines.length + 1 };
  return { say: `${message}. The script did not run at all.`, fix: null };
}

// ---- the text of an error ----
// A message that counts up everything there is: the first of them, and where the rest is.
const shortList = (text, key) => (text.length <= 300 || !key ? text : text.replace(/((?:[^,.:;()]{1,28}, ){6})((?:[^,.:;()]{1,28}, ){4,}[^,.:;()]{1,28})/, (_, first, rest) => `${first}and ${rest.split(', ').length} more (help("${key}") has them)`));
// Whether a message names what was given: the value itself, or that it is wrong or missing.
export const saysWhat = (text, given) => /\bgot\b|\bgiven\b|does(?: not|n't) exist|no longer|not in the world|is needed|\bneeds\b/.test(text) || given.some(a => (typeof a === 'string' ? a.length > 1 && text.includes(a) : typeof a === 'number' ? text.includes(String(a)) : plain(a) && Object.keys(a).some(k => new RegExp(`\\b${k.replace(/\W/g, '.')}\\b`).test(text))));
const sentence = s => (/[.!?:]$/.test(s) ? s : s + '.');
// ours: an error of the language or the game, which already says what is wrong. ctx: { code, file, sess, natives, globals }.
export function describe(e, ours, { code, file, sess, natives, globals }) {
  // A message can repeat what a call was given, and that can be a file of numbers: nobody reads all of it, and the searches
  // below would take minutes over it.
  const said = String(e?.message ?? e), message = said.length > 4000 ? `${said.slice(0, 1500)} ... (${said.length - 2000} characters left out) ... ${said.slice(-500)}` : said, name = e?.name ?? 'Error', stack = typeof e?.stack === 'string' ? /script:(\d+)(?::(\d+))?/.exec(e.stack) : null;
  // V8 puts the sign it stumbled over under a caret on a line of its own.
  const caret = name === 'SyntaxError' ? /\n( *)\^/.exec(e.stack ?? '')?.[1].length : null;
  let line = e?.at?.line ?? e?.line ?? (stack ? Number(stack[1]) : null);
  const srcOf = n => (n ? (code.split('\n')[n - 1] || '').trim() : ''), src = srcOf(line);
  let say, fix;
  if (!ours && /^(?:ReferenceError|TypeError|SyntaxError)$/.test(name) && !e.key) {
    const column = caret != null ? caret + 1 - (line === 1 ? '(async () => {'.length : 0) : stack?.[2] ? Number(stack[2]) : null;
    const js = ofJavaScript(name, message, { src, code, line, column, sess, globals });
    say = js.say; fix = js.fix; if (js.line) line = js.line;
  } else if (message.includes('Try: ')) say = message;
  else {
    const [next, words] = nextStep(e, message, { key: e?.key, src, code, natives });
    const got = e?.given ? `${e.key}(${e.given.map(a => shown(a, 1)).join(', ')})`.slice(0, 160) : '';
    // A JavaScript error from inside a call says nothing to somebody who does not know its inside; what it was given does.
    say = !ours && got && name === 'TypeError' ? `${got} is not how it is called (${message}).` : message.replace(/^call 1: /, '');
    say = shortList(say, e?.key);
    if (got && !words?.startsWith('Next: ') && !saysWhat(say, e.given)) say = `${sentence(say)} It got ${got}.`;
    fix = next;
    if (words && !say.includes(words.split(' lists ')[0] + ' lists')) say = `${sentence(say)} ${words}`;
  }
  if (fix?.length > 400) fix = null;  // a line of thousands of numbers is not said again
  const where = line ? `  [line ${line}${file ? ` of ${file.split(/[\\/]/).at(-1)}` : ''}${srcOf(line) ? `: ${srcOf(line).slice(0, 100)}` : ''}]` : '';
  return `${fix ? `${sentence(say)} Try: ${fix.replace(/\s*\n\s*/g, ' ')}` : say}${where}`;
}
