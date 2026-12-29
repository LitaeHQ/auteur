// Every way between an interior and the outside: the portals of the game's interiors that lead out, wherever each
// interior stands in the map, with what a survey in the running game found them to be.
//
// The files give an opening's place, its size, how high its sill lies and the models hung in it, but not whether one
// can walk through: a shop window from the floor up has the size of a doorway, and a door can be painted on. The addon
// measures that in the world (world.opening: rays through it, the floor on both sides). tools/data/survey-arrivals.mjs does
// so for all of them, once per game build, into data/openings-survey-<build>.json; build.mjs --facts then lets the
// entrances and arrival points of places and interiors go by what was measured.
//
//   data/openings.json   { v, interiors: [{ id, pos, openings: [[kind, x, y, z, outX, outY, widthM, heightM, sillM, model]] }] }
//   kind                 what the files say: door, opening, elevator, window
//   x, y, z              the middle of its lower edge, world metres; out: the way out, a unit vector
//
// Both files hold what this machine's copy of the game says and are not in the repository.
import fs from 'node:fs';
import { outsidePortals } from './assets.mjs';

const DATA = new URL('./data/', import.meta.url);
const FILE = new URL('openings.json', DATA);
const r2 = v => Math.round(v * 100) / 100, r3 = v => Math.round(v * 1000) / 1000;
export const surveyFile = build => new URL(`openings-survey-${build}.json`, DATA);

// One line for each opening: its place is its name (openings of the same interior a metre apart are different ones).
export const openingKey = o => `${o.id}@${Math.round(o.pos[0] * 2) / 2},${Math.round(o.pos[1] * 2) / 2},${Math.round(o.pos[2] * 2) / 2}`;

export function buildOpenings(types, placed, names) {
  const interiors = [];
  let n = 0;
  for (const [key, mlo] of Object.entries(types?.interiors || {})) {
    for (const at of placed?.placements?.[key] || []) {
      const openings = outsidePortals(mlo, { pos: at.pos, rot: at.rot }, names).map(p => {
        const out = [p.outside[0] - p.centre[0], p.outside[1] - p.centre[1]], l = Math.hypot(...out) || 1;
        return [p.kind, r2(p.centre[0]), r2(p.centre[1]), r2(p.centre[2]), r3(out[0] / l), r3(out[1] / l), p.widthM, p.heightM, p.sillM, ...(p.door ? [p.door] : [])];
      });
      if (!openings.length) continue;
      n += openings.length;
      interiors.push({ id: names.get(key) || key, pos: at.pos.map(r2), openings });
    }
  }
  fs.writeFileSync(FILE, JSON.stringify({ v: 1, interiors }));
  return { interiors: interiors.length, openings: n };
}

let loaded = null;
function load() {
  const t = fs.existsSync(FILE) ? fs.statSync(FILE).mtimeMs : 0;
  if (loaded?.t === t) return loaded;
  loaded = { t, list: [], byId: new Map(), cells: new Map() };
  if (!t) return loaded;
  for (const i of JSON.parse(fs.readFileSync(FILE, 'utf8')).interiors)
    for (const [kind, x, y, z, ox, oy, widthM, heightM, sillM, model] of i.openings) {
      const o = { id: i.id, at: i.pos, files: kind, pos: [x, y, z], out: [ox, oy], widthM, heightM, sillM, ...(model ? { model } : {}) };
      loaded.list.push(o);
      (loaded.byId.get(i.id) || loaded.byId.set(i.id, []).get(i.id)).push(o);
      const c = Math.floor(x / 50) + ',' + Math.floor(y / 50);
      (loaded.cells.get(c) || loaded.cells.set(c, []).get(c)).push(o);
    }
  return loaded;
}
const surveys = new Map();
// What the survey found, by openingKey; null when this build was not surveyed on this machine.
export function survey(build) {
  const f = surveyFile(build), t = fs.existsSync(f) ? fs.statSync(f).mtimeMs : 0;
  const had = surveys.get(build);
  if (had?.t === t) return had.v;
  const v = t ? JSON.parse(fs.readFileSync(f, 'utf8')) : null;
  surveys.set(build, { t, v });
  return v;
}
export const allOpenings = () => load().list;
export const openingsOf = id => load().byId.get(id) || [];
// The openings within radius of a point, nearest first.
export function openingsNear(pos, radius = 25) {
  const { cells } = load(), out = [], c = v => Math.floor(v / 50);
  for (let i = c(pos[0] - radius); i <= c(pos[0] + radius); i++) for (let j = c(pos[1] - radius); j <= c(pos[1] + radius); j++)
    for (const o of cells.get(i + ',' + j) || []) {
      const d = Math.hypot(o.pos[0] - pos[0], o.pos[1] - pos[1], pos.length > 2 ? o.pos[2] - pos[2] : 0);
      if (d <= radius) out.push({ ...o, distanceM: r2(d) });
    }
  return out.sort((a, b) => a.distanceM - b.distanceM);
}
