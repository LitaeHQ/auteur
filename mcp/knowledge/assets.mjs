// What the game's own asset files say about places and models, laid over the records: where an interior really stands,
// its doors to the outside, its floors, and for a model the materials and parts it is made of. The files are read
// out of the installed game by tools/data/extract-assets.mjs into raw/game/ (types.json, placements.json, materials.json);
// this file only interprets them. Without them every place still says what its pos is (posKind), and nothing else
// is guessed.
//
// Points an agent arrives at are labelled with their kind and their source:
//   entrance     [x, y, z] outside a door of the interior, on the door's floor (feet height), 1 m out from the door
//   arrival      the default point to arrive at; arrivalKind says which one it is
//   floors       [{ z, name }] the floor heights of the interior, from its rooms' boxes
// A point that is computed from a door the files name is kind 'door'; from a door-sized opening with no door
// model, 'opening'; from the interior's box alone, 'estimate'.
import fs from 'node:fs';
import { joaat } from '../natives.mjs';
import { norm } from './wiki.mjs';
import { buildOpenings } from './openings.mjs';

const at = f => new URL(f, import.meta.url);
const load = f => { try { return JSON.parse(fs.readFileSync(at('raw/game/' + f), 'utf8')); } catch { return null; } };
const h32 = s => '0x' + (joaat(String(s)) >>> 0).toString(16).toUpperCase().padStart(8, '0');
const r1 = v => Math.round(v * 10) / 10;
const r2 = v => Math.round(v * 100) / 100;

// Rotates v by the unit quaternion q = [x, y, z, w].
export function rotate(q, v) {
  const [x, y, z, w] = q.length === 4 ? q : [0, 0, 0, 1];
  const [a, b, c] = v;
  const ix = w * a + y * c - z * b, iy = w * b + z * a - x * c, iz = w * c + x * b - y * a, iw = -x * a - y * b - z * c;
  return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x];
}
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const len = a => Math.hypot(a[0], a[1], a[2]);

const DOOR_MODEL = /door|gate|shutter|entr|revolv|turnstile/i;

// The portals of an interior that lead outside (room 0), each with its world corners, size and kind.
export function outsidePortals(mlo, place, names) {
  const toWorld = v => add(place.pos, rotate(place.rot, v));
  const out = [];
  for (const p of mlo.portals || []) {
    if (p.corners.length < 3 || (p.from !== 0 && p.to !== 0)) continue;
    const inside = p.from === 0 ? p.to : p.from;
    const zs = p.corners.map(c => c[2]);
    const bottom = Math.min(...zs), height = Math.max(...zs) - bottom;
    const xs = p.corners.map(c => c[0]), ys = p.corners.map(c => c[1]);
    const width = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
    const centre = scale(p.corners.reduce(add, [0, 0, 0]), 1 / p.corners.length);
    // The portal's normal, pointing away from the room it opens: the room's box centre is behind it.
    let n = (() => { const [a, b, c] = p.corners; const u = sub(b, a), v = sub(c, a); return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; })();
    n = [n[0], n[1], 0];
    const nl = len(n);
    if (!(nl > 1e-6)) continue;  // a horizontal portal (a hatch or a skylight) is not walked through
    n = scale(n, 1 / nl);
    const room = mlo.rooms?.[inside]?.box || mlo.box;
    if (room) {
      const rc = scale(add(room[0], room[1]), 0.5);
      if ((centre[0] - rc[0]) * n[0] + (centre[1] - rc[1]) * n[1] < 0) n = scale(n, -1);
    }
    const models = (p.attached || []).map(e => names.get(e.a) || e.a);
    // An elevator door that leads out of the interior opens on the building's shaft, usually floors up: a way in
    // from inside the building, not an entrance from the street.
    const lift = models.find(m => /elevator|\blift/i.test(m)) || null;
    const door = lift ? null : models.find(m => DOOR_MODEL.test(m) && !/frame/i.test(m)) || null;
    const doorSized = height >= 1.8 && height <= 6 && width >= 0.7 && width <= 12;
    // A doorway starts at the room's floor. An opening of the same size whose sill lies higher is a tall window or an
    // opening on a gallery, and one with glass in it is a shop front.
    const sillM = room ? bottom - room[0][2] : 0, glazed = models.some(m => /window|glass|wnd|(^|_)pane/i.test(m));
    const kind = lift ? 'elevator' : door ? 'door' : doorSized && sillM <= 0.6 && !glazed ? 'opening' : 'window';
    const foot = [centre[0], centre[1], bottom];
    out.push({ kind, door: door || lift, room: inside, widthM: r1(width), heightM: r1(height), sillM: r1(sillM), localZ: bottom,
      centre: toWorld(foot), outside: toWorld(add(foot, scale(n, 1.0))), inside: toWorld(add(foot, scale(n, -1.0))), street: toWorld(add(foot, scale(n, 4.0))) });
  }
  return out;
}

// Floor heights from the rooms' boxes: the distinct bottoms, at least 2.4 m apart, in world z.
export function floorsOf(mlo, place) {
  const bottoms = (mlo.rooms || []).slice(1).filter(r => r.box).map(r => r.box[0][2]).sort((a, b) => a - b);
  const levels = [];
  for (const z of bottoms) if (!levels.length || z - levels[levels.length - 1] >= 2.4) levels.push(z);
  const lowest = levels[0];
  return levels.map((z, i) => ({ z: r1(place.pos[2] + z), name: i === 0 ? 'lowest floor' : `floor ${i}${lowest !== undefined ? ` (+${r1(z - lowest)} m)` : ''}` }));
}

// Chooses the entrance of one placed interior: among the doors and door-sized openings to the outside, those at the
// lowest level first, then a door before a bare opening, then the one nearest the place's map label, then the widest.
// An interior reached only by elevator gets no entrance: its arrival is inside, 1 m in from the elevator door.
export function arrivalFor(mlo, place, names, near) {
  const portals = outsidePortals(mlo, place, names);
  const rank = { door: 0, opening: 1 };
  const walk = portals.filter(p => p.kind in rank);
  const lowest = Math.min(...walk.map(p => p.localZ));
  const dist = p => (near ? Math.hypot(p.centre[0] - near[0], p.centre[1] - near[1]) : 0);
  const pick = walk.sort((a, b) => (a.localZ - lowest > 2) - (b.localZ - lowest > 2) || rank[a.kind] - rank[b.kind] || Math.round(dist(a) / 10) - Math.round(dist(b) / 10) || b.widthM - a.widthM)[0];
  const floors = floorsOf(mlo, place);
  const count = k => portals.filter(p => p.kind === k).length;
  const tally = { doorsOutside: count('door'), openingsOutside: count('opening'), elevatorsOutside: count('elevator'), windowsOutside: count('window') };
  if (pick) {
    return { entrance: pick.outside.map(r2), entranceKind: pick.kind, entranceSource: pick.kind === 'door' ? `door portal (${pick.door})` : 'door-sized portal to the outside, no door model on it',
      streetSide: pick.street.map(r2), inside: pick.inside.map(r2), entranceWidthM: pick.widthM, floors, ...tally };
  }
  const lift = portals.filter(p => p.kind === 'elevator').sort((a, b) => a.localZ - b.localZ)[0];
  if (lift) return { inside: lift.inside.map(r2), insideSource: `1 m in from the elevator door (${lift.door})`, floors, ...tally };
  // No portal to walk or ride through: the middle of the box side nearest the label, at the lowest point. An estimate.
  const b = mlo.box;
  if (!b) return { floors, ...tally };
  const sides = [[b[0][0] - 1, (b[0][1] + b[1][1]) / 2], [b[1][0] + 1, (b[0][1] + b[1][1]) / 2], [(b[0][0] + b[1][0]) / 2, b[0][1] - 1], [(b[0][0] + b[1][0]) / 2, b[1][1] + 1]]
    .map(xy => add(place.pos, rotate(place.rot, [xy[0], xy[1], b[0][2]])));
  const target = near || place.pos;
  sides.sort((u, v) => Math.hypot(u[0] - target[0], u[1] - target[1]) - Math.hypot(v[0] - target[0], v[1] - target[1]));
  return { entrance: sides[0].map(r2), entranceKind: 'estimate', entranceSource: 'estimate: the side of the interior\'s box nearest its map label, 1 m out, at its lowest point', floors, ...tally };
}

// ---- laying it over the records ---------------------------------------------------------------------------------
export function applyAssets(records, problems) {
  const counts = {};
  const types = load('types.json'), placed = load('placements.json'), mats = load('materials.json'), named = load('names.json');
  const names = new Map(Object.entries(named?.names || {}));
  for (const r of records) if (['object', 'interior'].includes(r.kind)) names.set(h32(r.id), r.id);
  const byName = new Map(records.filter(r => r.kind === 'interior').map(r => [r.id, r]));
  const places = records.filter(r => r.kind === 'place');

  // What a pos is, for every place and interior, data or not.
  const origins = new Set(records.filter(r => r.kind === 'interior' && r.pos).map(r => r.pos.slice(0, 3).join(',')));
  for (const r of places) {
    if (!r.coords && !r.pos) continue;
    const p = r.coords || r.pos;
    r.posKind = r.sources.includes('vi-data/locations.json') ? (origins.has(p.join(',')) ? 'map label (the location\'s centre; its interiors are filed at the same point)' : 'map label (the location\'s centre)') : 'wiki or dump coordinates';
  }
  const labels = new Set(places.map(p => (p.coords || p.pos || []).join(',')));
  for (const r of byName.values()) if (r.pos) r.posKind = labels.has(r.pos.join(',')) ? 'its location\'s map label (the dump files every interior of a location at that point), not the interior\'s own origin' : 'position from the dump (vi-data/interiors.json)';

  if (!types) { problems.push('raw/game/types.json is missing: places have no entrances or floors and models no materials. Run node tools/data/extract-assets.mjs'); return counts; }
  // The doorways and windows of every interior, for world.openings and the survey of arrival points.
  counts.openings = buildOpenings(types, placed, names).openings;
  const mlos = types.interiors || {};
  const where = placed?.placements || {};
  let fromDoor = 0, fromOpening = 0, estimated = 0, placedN = 0;
  for (const r of byName.values()) {
    const key = h32(r.id), mlo = mlos[key];
    if (!mlo) continue;
    r.portalsOutside = mlo.portals.filter(p => p.from === 0 || p.to === 0).length;
    if (mlo.lights) r.lightSources = mlo.lights;
    // One interior can stand in many places (the same shop, fifteen times). The one meant is the one at this record's own
    // map label; the first in the files was kilometres away for 76 of them.
    const away = i => r.pos ? Math.hypot(i.pos[0] - r.pos[0], i.pos[1] - r.pos[1]) : 0;
    const inst = (where[key] || []).reduce((m, i) => !m || away(i) < away(m) ? i : m, null);
    if (!inst) continue;
    placedN++;
    if ((where[key] || []).length > 1) r.placements = where[key].length;
    const place = { pos: inst.pos, rot: inst.rot };
    const a = arrivalFor(mlo, place, names, r.pos);
    r.origin = inst.pos.map(r2);
    r.headingDeg = Math.round((Math.atan2(2 * (inst.rot[3] * inst.rot[2] + inst.rot[0] * inst.rot[1]), 1 - 2 * (inst.rot[1] ** 2 + inst.rot[2] ** 2)) * 180) / Math.PI);
    Object.assign(r, a);
    if (a.floors.length) r.floorCount = a.floors.length;
    if (a.entrance) {
      r.arrival = a.entrance; r.arrivalKind = a.entranceKind === 'estimate' ? 'entrance (estimate)' : 'entrance';
      a.entranceKind === 'door' ? fromDoor++ : a.entranceKind === 'opening' ? fromOpening++ : estimated++;
    } else if (a.inside) { r.arrival = a.inside; r.arrivalKind = 'inside, at the elevator door'; }
    else if (a.floors.length) { r.arrival = [r.origin[0], r.origin[1], a.floors[0].z]; r.arrivalKind = 'inside, lowest floor (estimate: the interior\'s origin)'; }
    if (!r.sources.includes('game files (ztyp, zmap)')) r.sources.push('game files (ztyp, zmap)');
  }
  counts.interiorsPlaced = placedN;
  counts.interiorEntrances = { door: fromDoor, opening: fromOpening, estimate: estimated, insideOnly: [...byName.values()].filter(r => !r.entrance && r.inside).length };

  // A place takes the entrance of its interiors: same name, or interiors whose origin lies within 150 m of its label.
  let pd = 0, pe = 0, pi = 0;
  for (const p of places) {
    const c = p.coords || p.pos;
    if (!c) continue;
    // (An interior that merely shares the place's name can be anywhere on a large site: "VCIA" names dozens of rooms
    // across the airport, and a storeroom door 600 m from the label is not "the airport's entrance". It has to be
    // within 250 m of the place's own point to speak for the place.)
    const near = (i, m) => { const o = i.origin || i.pos || i.entrance || i.inside; return !!o && Math.hypot(o[0] - c[0], o[1] - c[1]) < m; };
    const mine = [...byName.values()].filter(i => (i.entrance || i.inside) && ((norm(i.name) === norm(p.name) && near(i, 250)) || (i.origin && Math.hypot(i.origin[0] - c[0], i.origin[1] - c[1]) < 150 && i.pos && i.pos.join(',') === c.join(','))));
    if (!mine.length) continue;
    const rank = { door: 0, opening: 1, estimate: 2, undefined: 3 };
    const pt = i => i.entrance || i.inside;
    // Street level first (within 2 m of the lowest), so a roof door of an upper interior never wins over a lobby.
    const low = Math.min(...mine.filter(i => i.entrance && i.entranceKind !== 'estimate').map(i => i.entrance[2]));
    const up = i => (i.entrance && i.entranceKind !== 'estimate' ? i.entrance[2] - low > 2 : true);
    mine.sort((a, b) => up(a) - up(b) || rank[a.entranceKind] - rank[b.entranceKind] || pt(a)[2] - pt(b)[2] || Math.hypot(pt(a)[0] - c[0], pt(a)[1] - c[1]) - Math.hypot(pt(b)[0] - c[0], pt(b)[1] - c[1]));
    const best = mine[0];
    p.interiors = mine.map(i => i.id).slice(0, 12);
    if (best.entrance) Object.assign(p, { entrance: best.entrance, entranceKind: best.entranceKind, entranceSource: `${best.entranceSource} of interior ${best.id}`, streetSide: best.streetSide,
      entranceWidthM: best.entranceWidthM, arrival: best.entrance, arrivalKind: best.entranceKind === 'estimate' ? 'entrance (estimate)' : 'entrance' });
    else Object.assign(p, { inside: best.inside, insideSource: `${best.insideSource} of interior ${best.id}`, arrival: best.inside, arrivalKind: 'inside, at the elevator door' });
    const fl = mine.flatMap(i => i.floors || []).map(f => f.z).sort((a, b) => a - b).filter((z, i, l) => !i || z - l[i - 1] >= 2.4);
    if (fl.length) { p.floors = fl.map((z, i) => ({ z, name: i ? `floor ${i}` : 'lowest floor' })); p.floorCount = fl.length; }
    !best.entrance ? pi++ : best.entranceKind === 'estimate' ? pe++ : pd++;
  }
  counts.placeEntrances = { fromData: pd, estimate: pe, insideOnly: pi, of: places.length };
  for (const p of places) if (!p.arrival && (p.coords || p.pos)) { p.arrival = p.coords || p.pos; p.arrivalKind = 'map label (no entrance known; the ground under it may be a roof)'; }
  for (const r of byName.values()) if (!r.arrival && r.pos) { r.arrival = r.pos; r.arrivalKind = 'location centre (no entrance known)'; }

  if (mats) counts.models = applyMaterials(records, types, mats, names);
  return counts;
}

// ---- materials and structure of models ------------------------------------------------------------------------
// A map piece: a model the map places (under map/environment), not a distance stand-in, a detail overlay or a shell.
// Map pieces that are tall but not built: terrain (cliffs, hills, the "tele" ground tiles), cables, wires and rails.
// A trial ranked a 427 m cliff and 377 m antenna cables as the tallest buildings.
const NOT_BUILT = /cliff|terrain|^tele|_tele_|(^|_)(hill|hills|rock|rocks|cable|cables|wire|wires|stay|stays|railing|railings|raillings|ground|land|beach|water|sea|grass|road|tree|trees|veg|foliage)(_|\d|$)/i;
export const isMapPiece = (name, file) => /\/map\/environment\//.test(file) && !/(^|_)(s?lod|lod\d|batch|imposter|proxy|occl|shadow|fakeinterior)|^veg_|_dtl|_detail|_decal|_shell/i.test(name);

// Texture slots that say what a shader is for. EmissiveTex, TintPaletteTex and DiffuseTex2 are the joaat of their
// names. 0x2F4646CF is unnamed: it is the reflection slot of the shader that 400 of the 464 models named glass or
// window use (86%), against 14% of the others (towers, shop fronts, doors with panes), so it is read as glass. No
// texture is bound to it in the stores (vicerpf refs: "in no store"), as an environment reflection would be.
const SLOT = { glass: 0x2F4646CF, emissive: joaat('EmissiveTex') >>> 0, tint: joaat('TintPaletteTex') >>> 0, layered: joaat('DiffuseTex2') >>> 0 };

const partsOf = list => { const p = (list || []).filter(s => s.includes('_') && /^[a-z]{3,}/.test(s) && /[aeiou]/.test(s)).slice(0, 24); return p.length ? p : undefined; };
function materialFields(m, name) {
  const has = slot => m.shaders.filter(x => x.t.includes(slot)).length;
  const glassShaders = has(SLOT.glass), emissiveShaders = has(SLOT.emissive);
  const named = /glass|window|windscreen|pane\b/.test(name);
  const materials = [glassShaders || named ? 'glass' : null, emissiveShaders ? 'emissive' : null, has(SLOT.layered) ? 'layered' : null].filter(Boolean);
  return {
    modelKind: m.kind, shaderCount: m.shaders.length, materials,
    glass: glassShaders > 0 || named ? true : undefined, glassBy: glassShaders ? 'shader (reflection slot)' : named ? 'name only' : undefined, glassShaders: glassShaders || undefined,
    emissive: emissiveShaders > 0 ? true : undefined, emissiveShaders: emissiveShaders || undefined,
    // Nearly every GTA VI shader has a tint palette slot; whether a palette is bound to it is not read, so this says
    // the shader could take one, not that the model is recoloured by the game.
    tintSlot: has(SLOT.tint) > 0 ? true : undefined,
    // Part and bone names as the fragment spells them; runs of bytes that merely look like text are left out.
    parts: partsOf(m.parts),
  };
}

function applyMaterials(records, types, mats, names) {
  const C = types.columns ? Object.fromEntries(types.columns.map((c, i) => [c, i])) : null;
  const arch = new Map(C ? types.archetypes.map(a => [a[C.name], a]) : []);
  const put = (r, o) => { for (const [k, v] of Object.entries(o)) if (v !== undefined) r[k] = v; };
  const src = 'game files (model shaders: tools/data/extract-assets.mjs)';
  let objects = 0, vehicles = 0, lights = 0;
  for (const r of records) {
    if (r.kind !== 'object' && r.kind !== 'vehicle') continue;
    const model = String(r.model || r.id).toLowerCase();
    const a = arch.get(h32(model));
    if (a && a[C.lights] > 0) { r.lightSources = a[C.lights]; lights++; }
    const m = mats.models[model];
    if (!m) continue;
    put(r, materialFields(m, model));
    r.sources.push(src);
    r.kind === 'object' ? objects++ : vehicles++;
  }
  // Map pieces at least 6 m tall, as records of their own: the buildings, towers, bridges and structures the map
  // places, by their model name. Where each stands is added by instances.mjs, from the map files.
  let buildings = 0;
  const have = new Set(records.filter(r => r.kind === 'object').map(r => r.id.toLowerCase()));
  for (const a of C ? types.archetypes : []) {
    const name = names.get(a[C.name]);
    if (!name || have.has(name.toLowerCase())) continue;
    const file = types.files[a[C.file]];
    const h = a[C.maxZ] - a[C.minZ];
    if (h < 6 || !isMapPiece(name, file) || NOT_BUILT.test(name)) continue;
    const m = mats.models[name.toLowerCase()];
    if (!m) continue;
    const w = a[C.maxX] - a[C.minX], l = a[C.maxY] - a[C.minY];
    // Wider than 600 m: a stretch of ground. Thinner than 2 m across: a part (a railing, a mast's stay), not a building.
    if (Math.max(w, l) > 600 || Math.min(w, l) < 2) continue;
    const area = (/\/city\/([^/]+)\//.exec(file) || /\/environment\/[^/]+\/([^/]+)\//.exec(file) || [])[1];
    const code = name.split('_')[0];  // the map block's code (dn_02c, ap_11): used when the folder names no area
    const r = { kind: 'building', id: name, name, category: (area || code).replace(/_/g, ' '), tags: ['map piece', area && area.replace(/_/g, ' ')].filter(Boolean), aliases: [], sources: ['game files (ztyp)', src] };
    put(r, { model: name, area: area ? area.replace(/_/g, ' ') : undefined, heightM: r2(h), widthM: r2(w), lengthM: r2(l), sizeM: r2(Math.max(w, l, h)), lodDistM: a[C.lodDist] || undefined,
      lightSources: a[C.lights] || undefined, archive: file.slice(0, file.lastIndexOf('/')), ...materialFields(m, name.toLowerCase()) });
    if (r.glass) r.tags.push('glass');
    if (r.emissive) r.tags.push('emissive');
    records.push(r);
    buildings++;
  }
  for (const r of records) if (r.kind === 'object' && r.materials) { if (r.glass) r.tags.push('glass'); if (r.emissive) r.tags.push('emissive'); }
  return { objectsWithMaterials: objects, of: records.filter(r => r.kind === 'object').length, vehiclesWithMaterials: vehicles, buildings, withLightSources: lights, modelsRead: Object.keys(mats.models).length, modelsWanted: mats.wanted };
}
