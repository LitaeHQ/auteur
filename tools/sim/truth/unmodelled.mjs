// What a script used that the simulator cannot answer for: natives it accepts and does nothing for, and things only the game
// has. sim.cpp writes a line for each to doubts.txt as it happens (truth::cannot); this says them in words.
import fs from 'node:fs';
import path from 'node:path';

const ABOUT = {
  looks: 'the clothes and looks people have (everybody here wears the same few pieces)',
  parts: 'the parts, paints and presets a vehicle can have',
  bodies: 'how a body moves in an animation, and where its hands and feet are',
  physics: 'how a thing falls, slides, tumbles or crashes',
  crowd: 'who is about in a place, and what they do',
  voices: 'which lines a voice has, and how they sound',
  shaders: 'what a surface is made of and drawn with (every model here has the same made-up materials)',
  drawn: 'what is drawn on the screen (it has no window)',
  faces: 'the face of somebody, and how it moves',
  roads: 'where a road runs between the places known of it',
  ways: 'the way somebody walks round what stands there, and how long it is',
  roofs: 'the shape of a high building (here it is a box)',
  records: 'what the game keeps in its own memory of a person, a vehicle or a thing',
  marks: 'the marks the game itself has on the map',
  gaits: 'which ways of walking somebody has',
};
// Accepted without a word: what they do shows in nothing a script reads, or the script is told what is so by another call.
const HARMLESS = /^(?:SET_PED_FLEE_ATTRIBUTES|_INVENTORY_GET_INVENTORY_ID_FROM_PED|IS_PED_GROUP_MEMBER|_REQUEST_MOTION_TYPE_ASSET|_REMOVE_MOTION_TYPE_ASSET|SET_PED_CONFIG_FLAG|SET_ENTITY_AS_MISSION_ENTITY|SET_BLOCKING_OF_NON_TEMPORARY_EVENTS)$/;

let names = null;
function nameOf(root, id) {
  if (!names) {
    const data = path.join(root, 'upstream', 'vicehook', 'data'), db = JSON.parse(fs.readFileSync(path.join(data, fs.readdirSync(data).find(f => /^natives-\d+\.json$/.test(f))), 'utf8')).natives;
    names = new Map(Object.entries(db).map(([name, n]) => [BigInt(n.id), name]));
  }
  return names.get(BigInt(id)) ?? '0x' + BigInt(id).toString(16);
}

// How far the file is now: what a script adds after that is its own.
export const mark = dir => { try { return fs.statSync(path.join(dir, 'doubts.txt')).size; } catch { return 0; } };
// { natives: [names], about: [sentences] } of what was written since.
export function doubts(root, dir, since = 0) {
  let text = '';
  try { text = fs.readFileSync(path.join(dir, 'doubts.txt')).subarray(since).toString('utf8'); } catch { /* it had none */ }
  const lines = [...new Set(text.split(/\r?\n/).filter(Boolean))], native = l => /^native (\d+)$/.exec(l)?.[1];
  return { natives: lines.filter(native).map(l => nameOf(root, native(l))).filter(n => !HARMLESS.test(n)), about: lines.filter(l => !native(l)).map(l => ABOUT[l] ?? l) };
}
export const notActedOut = (root, dir) => doubts(root, dir).natives;
