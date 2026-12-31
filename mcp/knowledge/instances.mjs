// Where the game's models stand: every placement the map files make of a model that has a record (a building, a prop)
// and every single placement of any other named model (batched scatter of models without a record is left out),
// read out of the game by tools/data/extract-assets.mjs (stages instances and rooms) into raw/game/, kept here in a file
// of their own with a grid over it, and read only when a question needs it. About 1.5 million placements would
// treble facts.json if they were fields of the records; a record keeps only what answers most questions about it
// (a building's position and the height of its top, how often a prop is placed).
//
// Built by facts.mjs (applyInstances), into
//   data/instances.bin   28 bytes a placement: x, y, z (float32); model (uint32, an index into models); heading in
//                        degrees (int16); scale XY and Z in thousandths (uint16 each); interior (uint16, 65535 for
//                        none) and room (uint16, an index into that interior's rooms; 65535 for none); 2 spare
//   data/instances.json  the models ([name, kind, minZ, maxZ] of the model's box; kind 'model' when it has no
//                        record), the interiors with their rooms,
//                        and the grid: placements are sorted by cell, starts[c] is the first placement of cell c
// and read by index.mjs (placements()).
//
// A map entity's rotation is stored inverted, as GTA V stored it, also inside an interior; the matrix of a batch instance and the
// place of an interior are not. Proven with chairs whose front the game gives (their use points) and the tables they stand
// at: 85 of 100 single ones face theirs with the heading negated and 30 as stored, 83 of 100 batched ones as stored.
// Those cached rows hold the headings as stored; they are put right here.
import fs from 'node:fs';
import { joaat } from '../natives.mjs';
import { rotate } from './assets.mjs';

const at = f => new URL(f, import.meta.url);
const load = f => { try { return JSON.parse(fs.readFileSync(at('raw/game/' + f), 'utf8')); } catch { return null; } };
const h32 = s => '0x' + (joaat(String(s)) >>> 0).toString(16).toUpperCase().padStart(8, '0');
const r1 = v => Math.round(v * 10) / 10;
const r2 = v => Math.round(v * 100) / 100;
const CELL = 250;
const NONE = 65535;
const SIZE = 28;
const yawOf = q => Math.round((Math.atan2(2 * (q[3] * q[2] + q[0] * q[1]), 1 - 2 * (q[1] ** 2 + q[2] ** 2)) * 180) / Math.PI);

// Named things the map is made of, recognised by the names of the models placed there and grouped by distance: a
// runway is the line of its runway lights, a pier the pieces named pier, jetty or dock that touch. "link" is the
// largest gap within one group. A name a feature is not recognised by is not guessed.
const FEATURES = [
  { type: 'runway', re: /light_airport_(runway|reil)/, link: 70, note: 'the lines of its runway lights', props: true },
  { type: 'crane', re: /(^|_)crane(_|$|s_)/, link: 40 },
  { type: 'pier', re: /(^|_)(pier|jetty|jetties|boardwalk)(_|$|\d)/, link: 40 },
  { type: 'bridge', re: /(^|_)(bridge|brdg)(_|$|\d)/, link: 60 },
  { type: 'parking', re: /(^|_)(carpark|car_park|parking|multistorey|parkade)(_|$|\d)/, link: 60 },
  { type: 'helipad', re: /(^|_)helipad(_|$|\d)/, link: 30 },
  { type: 'hangar', re: /(^|_)(hangar|hanger)(_|$|\d)/, link: 40 },
  { type: 'stadium', re: /(^|_)stadium(_|$|\d)/, link: 80 },
  { type: 'marina', re: /(^|_)marina(_|$|\d)/, link: 60 },
  { type: 'lighthouse', re: /(^|_)lighthouse(_|$|\d)/, link: 40 },
  { type: 'water tower', re: /(^|_)water_?tower(_|$|\d)/, link: 30 },
  { type: 'fuel station', re: /(^|_)(gas_?station|petrol_?station|fuel_?station)(_|$|\d)/, link: 40 },
];
const NOT_A_PIECE = /(^|_)(s?lod|lod\d|batchlod|batch_slod|slod\d?|proxy|occl|shadow|gi_proxy|decal|imposter)(_|$)|_dtl$|_detail/;

export function applyInstances(records, problems) {
  const dir = at('raw/game/cache/instances/');
  if (!fs.existsSync(dir)) { problems.push('raw/game/cache/instances is missing: buildings have no positions. Run node tools/data/extract-assets.mjs instances'); return {}; }
  const names = load('names.json')?.names || {};
  const types = load('types.json');
  const C = Object.fromEntries(types.columns.map((c, i) => [c, i]));
  const box = new Map(types.archetypes.map(a => [a[C.name], a]));

  // The models placements are kept for: those with a record.
  const models = [], index = new Map(), recOf = [];
  for (const r of records) {
    if (r.kind !== 'building' && r.kind !== 'object') continue;
    const h = h32(String(r.model || r.id).toLowerCase());
    if (index.has(h)) continue;
    const a = box.get(h);
    index.set(h, models.length);
    models.push([String(r.model || r.id), r.kind, a ? a[C.minZ] : 0, a ? a[C.maxZ] : 0]);
    recOf.push(r);
  }
  // Any other named model (a scanner screen, a sign) is kept too, as kind 'model', where it is placed one at a time.
  const SKIP = /(^|_)(s?lod|lod\d|batchlod|batch_slod|slod\d?|proxy|occl|shadow|imposter)(_|$)/;
  const modelOf = h => {
    if (index.has(h)) return index.get(h);
    const n = names[h];
    if (!n || SKIP.test(n)) { index.set(h, -1); return -1; }
    const a = box.get(h);
    index.set(h, models.length);
    models.push([n, 'model', a ? a[C.minZ] : 0, a ? a[C.maxZ] : 0]);
    recOf.push(null);
    return models.length - 1;
  };

  const rows = [];  // [x, y, z, model, heading, sxy, sz, interior, room]
  const seen = new Set();
  const feat = FEATURES.map(() => []);
  let read = 0, all = 0;
  for (const f of fs.readdirSync(dir)) {
    const c = JSON.parse(fs.readFileSync(new URL(f, dir), 'utf8'));
    read++;
    const mi = c.hashes.map(h => (index.has(h) ? index.get(h) : -2));
    // Features are read from map pieces (a sign that says parking is not a car park), runways from their lights.
    const fi = c.hashes.map(h => { const n = names[h]; return n && !NOT_A_PIECE.test(n) ? FEATURES.findIndex(F => F.re.test(n) && (F.props || !/^prop_|_sign_|sign_|_meter/.test(n))) : -1; });
    const R = c.rows;
    for (let i = 0; i < R.length; i += 8) {
      all++;
      const k = R[i], x = R[i + 1] / 100, y = R[i + 2] / 100, z = R[i + 3] / 100;
      if (fi[k] >= 0) feat[fi[k]].push([x, y, z, c.hashes[k], R[i + 6] / 1000]);
      if (mi[k] === -2 && !R[i + 7]) mi[k] = modelOf(c.hashes[k]);
      if (mi[k] < 0) continue;
      // The same entity is listed by more than one map file (a high-detail file and its container): kept once.
      const key = mi[k] + ',' + Math.round(x * 5) + ',' + Math.round(y * 5) + ',' + Math.round(z * 5);
      if (seen.has(key)) continue;
      seen.add(key);
      rows.push([x, y, z, mi[k], R[i + 7] ? R[i + 4] : -R[i + 4], R[i + 5], R[i + 6], NONE, NONE]);
    }
  }

  // Inside interiors: the interior's own entities, placed where the interior is, each with the room it is listed in.
  const inner = load('interior-entities.json')?.interiors || {};
  const placed = load('placements.json')?.placements || {};
  const roomNames = load('room-names.json')?.names || {};
  const interiors = [];
  const interiorRecs = new Map(records.filter(r => r.kind === 'interior').map(r => [h32(r.id), r]));
  let insideN = 0, roomsNamed = 0, roomsAll = 0;
  for (const [ih, ent] of Object.entries(inner)) {
    const own = interiorRecs.get(ih)?.pos, away = i => own ? Math.hypot(i.pos[0] - own[0], i.pos[1] - own[1]) : 0;
    const inst = (placed[ih] || []).reduce((m, i) => !m || away(i) < away(m) ? i : m, null);  // the one at its own map label (assets.mjs)
    const mlo = types.interiors[ih];
    if (!inst || !mlo) continue;
    const ii = interiors.length;
    const rooms = mlo.rooms.map((rm, k) => {
      const nm = /^0x/.test(rm.name) ? roomNames[rm.name]?.[0] : rm.name;
      const b = rm.box && rm.box.flat().every(v => Math.abs(v) < 1e5) ? rm.box : null;  // an empty box is written as the largest numbers there are
      const centre = b ? rotate(inst.rot, [(b[0][0] + b[1][0]) / 2, (b[0][1] + b[1][1]) / 2, b[0][2]]).map((v, j) => r1(v + inst.pos[j])) : null;
      return { name: nm || null, hash: rm.name, centre, sizeM: b ? [r1(b[1][0] - b[0][0]), r1(b[1][1] - b[0][1]), r1(b[1][2] - b[0][2])] : null, limbo: k === 0 };
    });
    interiors.push({ name: names[ih] || interiorRecs.get(ih)?.id || ih, rooms: rooms.map(r => r.name || r.hash) });
    const rec = interiorRecs.get(ih);
    if (rec) {
      // Room 0 is the outside ("limbo"): not a room of the interior. rooms stays a list of names (as the dump gave
      // it, now with the names found by hashing); roomPoints adds each room's centre on its floor and its size.
      const pts = rooms.slice(1).filter(r => r.centre).map(r => ({ name: r.name || `unnamed ${r.hash}`, centre: r.centre, sizeM: r.sizeM }));
      if (pts.length) {
        rec.roomPoints = pts;
        rec.rooms = [...new Set([...(rec.rooms || []), ...pts.filter(p => !p.name.startsWith('unnamed ')).map(p => p.name)])];
        rec.roomsNamed = pts.filter(p => !p.name.startsWith('unnamed ')).length;
      }
    }
    for (const r of rooms.slice(1)) { roomsAll++; if (r.name) roomsNamed++; }
    const roomOf = new Map();
    ent.rooms.forEach((list, k) => list.forEach(e => roomOf.set(e, k)));
    const yaw0 = yawOf(inst.rot);
    ent.entities.forEach((e, k) => {
      const m = modelOf(e[0]);
      if (m < 0) return;
      const p = rotate(inst.rot, [e[1], e[2], e[3]]).map((v, j) => v + inst.pos[j]);
      rows.push([p[0], p[1], p[2], m, ((yaw0 - yawOf(e.slice(4, 8)) + 540) % 360) - 180, 1000, 1000, ii, roomOf.has(k) ? roomOf.get(k) : NONE]);
      insideN++;
    });
  }

  // The grid, and the file.
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const r of rows) { if (r[0] < minX) minX = r[0]; if (r[1] < minY) minY = r[1]; if (r[0] > maxX) maxX = r[0]; if (r[1] > maxY) maxY = r[1]; }
  minX = Math.floor(minX / CELL) * CELL; minY = Math.floor(minY / CELL) * CELL;
  const cols = Math.floor((maxX - minX) / CELL) + 1, rowsN = Math.floor((maxY - minY) / CELL) + 1;
  const cellOf = r => Math.floor((r[1] - minY) / CELL) * cols + Math.floor((r[0] - minX) / CELL);
  rows.sort((a, b) => cellOf(a) - cellOf(b));
  const starts = new Array(cols * rowsN + 1).fill(0);
  for (const r of rows) starts[cellOf(r) + 1]++;
  for (let i = 1; i < starts.length; i++) starts[i] += starts[i - 1];
  const buf = Buffer.alloc(rows.length * SIZE);
  rows.forEach((r, i) => {
    const o = i * SIZE;
    buf.writeFloatLE(r[0], o); buf.writeFloatLE(r[1], o + 4); buf.writeFloatLE(r[2], o + 8);
    buf.writeUInt32LE(r[3], o + 12); buf.writeInt16LE(r[4], o + 16);
    buf.writeUInt16LE(Math.min(r[5], NONE - 1), o + 18); buf.writeUInt16LE(Math.min(r[6], NONE - 1), o + 20);
    buf.writeUInt16LE(r[7], o + 22); buf.writeUInt16LE(r[8], o + 24);
  });
  fs.writeFileSync(at('data/instances.bin'), buf);
  fs.writeFileSync(at('data/instances.json'), JSON.stringify({ from: 'the map files (.zmap) and interior types (.ztyp) of the game, by tools/data/extract-assets.mjs', count: rows.length, models, interiors, grid: { cell: CELL, minX, minY, cols, rows: rowsN, starts } }));

  // What the records keep: a building's place and the height of its top, a prop's count.
  const count = new Array(models.length).fill(0), inside = new Array(models.length).fill(0), best = new Array(models.length).fill(null);
  for (const r of rows) {
    const m = r[3];
    count[m]++;
    if (r[7] !== NONE) inside[m]++;
    const top = r[2] + models[m][3] * (r[6] / 1000);
    if (!best[m] || top > best[m].top) best[m] = { r, top };
  }
  let buildingsPlaced = 0, objectsPlaced = 0;
  recOf.forEach((rec, m) => {
    if (!rec || !count[m]) return;
    rec.placedCount = count[m];
    if (inside[m]) rec.placedInside = inside[m];
    if (rec.kind === 'object') { objectsPlaced++; return; }
    buildingsPlaced++;
    const { r, top } = best[m];
    rec.x = r2(r[0]); rec.y = r2(r[1]); rec.z = r2(r[2]);
    rec.pos = [rec.x, rec.y, rec.z];
    rec.posKind = 'the model\'s origin as the map places it' + (count[m] > 1 ? ` (the highest of its ${count[m]} placements)` : '');
    rec.topZ = r1(top);
    // The bottom of the box: a model's origin can be anywhere in it (the tallest tower's is half way up).
    rec.baseZ = r1(r[2] + models[m][2] * (r[6] / 1000));
    rec.roof = [rec.x, rec.y, rec.topZ];
    rec.roofKind = 'top of the model\'s box above its origin: the highest point of the piece, which may be a parapet or a spire rather than a walkable roof';
    if (r[4]) rec.headingDeg = r[4];
    if (r[6] !== 1000) rec.heightM = r2(rec.heightM * r[6] / 1000);
  });

  // Features, from every placement of a model named for one.
  const placeRecs = records.filter(r => r.kind === 'place' && (r.coords || r.pos));
  const nearestPlace = p => {
    let b = null;
    for (const q of placeRecs) { const c = q.coords || q.pos, d = Math.hypot(c[0] - p[0], c[1] - p[1]); if (!b || d < b.d) b = { q, d }; }
    return b;
  };
  const areaOf = new Map(records.filter(r => r.kind === 'building').map(r => [h32(r.id.toLowerCase()), r.area]));
  let features = 0;
  FEATURES.forEach((F, fi) => {
    const pts = feat[fi];
    const groups = F.type === 'runway' ? runways(pts) : cluster(pts, F.link).map(group => group.map(i => pts[i]));
    for (const g of groups) {
      const shape = extentOf(g);
      const counts = new Map();
      for (const p of g) counts.set(p[3], (counts.get(p[3]) || 0) + 1);
      const pieces = [...counts].sort((a, b) => b[1] - a[1]).map(([h]) => names[h]).filter(Boolean);
      const top = Math.max(...g.map(p => { const a = box.get(p[3]); return p[2] + (a ? a[C.maxZ] * p[4] : 0); }));
      const near = nearestPlace(shape.centre);
      const area = g.map(p => areaOf.get(p[3])).find(Boolean) || (/^([a-z]+)_/.exec(pieces[0] || '') || [])[1];
      // One line of runway lights with no parallel partner may be a runway seen from one edge or a lit taxiway.
      const type = F.type === 'runway' && !g.paired ? 'line of runway lights' : F.type;
      const label = near && near.d < 1500 ? `${type} near ${near.q.name}` : `${type}${area ? ' in ' + area : ''}`;
      const id = `${type.replace(/ /g, '_')}_${Math.round(shape.centre[0])}_${Math.round(shape.centre[1])}`;
      const r = { kind: 'feature', id, name: label, featureType: type, category: type, tags: [type, area].filter(Boolean), aliases: [type],
        sources: ['game files (zmap placements: tools/data/extract-assets.mjs instances)'],
        x: r2(shape.centre[0]), y: r2(shape.centre[1]), z: r2(shape.centre[2]), pos: shape.centre.map(r2),
        posKind: 'centre of the placed pieces' + (F.note ? ` (${F.note})` : ''),
        lengthM: r1(shape.lengthM), widthM: r1(shape.widthM), headingDeg: shape.headingDeg, topZ: r1(top), pieceCount: g.length,
        pieces: pieces.slice(0, 8), ...(area ? { area } : {}), ...(near ? { nearPlace: near.q.name, nearPlaceM: Math.round(near.d) } : {}) };
      if (F.type === 'runway' && g.paired) r.widthM = r1(shape.widthM);
      if (F.type === 'runway') { r.ends = shape.ends.map(e => e.map(r1)); r.arrival = r.ends[0]; r.arrivalKind = 'one end of the runway, on the line of its lights'; }
      records.push(r);
      features++;
    }
  });
  const byType = {};
  for (const r of records) if (r.kind === 'feature') byType[r.featureType] = (byType[r.featureType] || 0) + 1;
  return { archivesRead: read, placementsRead: all, kept: rows.length, insideInteriors: insideN, buildingsPlaced, objectsPlaced, rooms: roomsAll, roomsNamed, features, featuresByType: byType };
}

// Runways: the lights along a runway's two edges stand in straight lines some 15 m apart, and runways, taxiways and
// aprons touch, so grouping by distance joins them all. Straight lines are searched instead (a Hough transform):
// for every direction, the lights that lie in one 8 m band, split where a gap exceeds 80 m, make a line when they run
// at least 700 m. A line that mostly repeats a stronger one is dropped. Two parallel lines 25 to 100 m apart that
// overlap are one runway's two edges; a line with no partner is kept as a runway seen from one edge.
export function runways(pts) {
  const lines = [];
  for (let deg = 0; deg < 180; deg++) {
    const t = deg * Math.PI / 180, nx = Math.cos(t), ny = Math.sin(t);
    const bands = new Map();
    pts.forEach((p, i) => { const b = Math.round((p[0] * nx + p[1] * ny) / 8); (bands.get(b) || bands.set(b, []).get(b)).push(i); });
    for (const [b, list] of bands) {
      if (list.length < 25) continue;
      const along = list.map(i => [-pts[i][0] * ny + pts[i][1] * nx, i]).sort((p, q) => p[0] - q[0]);
      let run = [along[0]];
      const close = () => { if (run.length >= 25 && run[run.length - 1][0] - run[0][0] >= 700) lines.push({ deg, rho: b * 8, ids: run.map(x => x[1]), from: run[0][0], to: run[run.length - 1][0] }); };
      for (let k = 1; k < along.length; k++) { if (along[k][0] - along[k - 1][0] > 80) { close(); run = []; } run.push(along[k]); }
      close();
    }
  }
  lines.sort((p, q) => q.ids.length - p.ids.length);
  const kept = [], owner = new Map();
  for (const l of lines) {
    if (l.ids.filter(i => owner.has(i)).length > l.ids.length * 0.3) continue;
    for (const i of l.ids) owner.set(i, l);
    kept.push(l);
  }
  const used = new Set(), out = [];
  for (const l of kept) {
    if (used.has(l)) continue;
    used.add(l);
    const mate = kept.find(m => !used.has(m) && Math.abs(((m.deg - l.deg) + 270) % 180 - 90) <= 2 && Math.abs(m.rho - l.rho) >= 25 && Math.abs(m.rho - l.rho) <= 100 && m.from < l.to && l.from < m.to);
    if (mate) used.add(mate);
    const g = [...l.ids, ...(mate ? mate.ids : [])].map(i => pts[i]);
    g.paired = !!mate;
    out.push(g);
  }
  return out;
}

// Groups of points no further than link apart (single linkage, on a grid of link-sized cells).
function cluster(pts, link) {
  const cells = new Map(), key = (x, y) => Math.floor(x / link) + ',' + Math.floor(y / link);
  pts.forEach((p, i) => { const k = key(p[0], p[1]); (cells.get(k) || cells.set(k, []).get(k)).push(i); });
  const done = new Uint8Array(pts.length), out = [];
  for (let s = 0; s < pts.length; s++) {
    if (done[s]) continue;
    const g = [s], stack = [s];
    done[s] = 1;
    while (stack.length) {
      const i = stack.pop(), p = pts[i], cx = Math.floor(p[0] / link), cy = Math.floor(p[1] / link);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const j of cells.get((cx + dx) + ',' + (cy + dy)) || []) {
        if (done[j] || Math.hypot(pts[j][0] - p[0], pts[j][1] - p[1]) > link) continue;
        done[j] = 1; g.push(j); stack.push(j);
      }
    }
    out.push(g);
  }
  return out;
}
// The centre, the main axis (heading of the long side), its length, width and two ends of a group of points.
export function extentOf(g) {
  const n = g.length, mx = g.reduce((s, p) => s + p[0], 0) / n, my = g.reduce((s, p) => s + p[1], 0) / n, mz = g.reduce((s, p) => s + p[2], 0) / n;
  let sxx = 0, syy = 0, sxy = 0;
  for (const p of g) { const dx = p[0] - mx, dy = p[1] - my; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; }
  const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy), ux = Math.cos(ang), uy = Math.sin(ang);
  let lo = Infinity, hi = -Infinity, wlo = Infinity, whi = -Infinity, zlo = 0, zhi = 0;
  for (const p of g) {
    const a = (p[0] - mx) * ux + (p[1] - my) * uy, b = -(p[0] - mx) * uy + (p[1] - my) * ux;
    if (a < lo) { lo = a; zlo = p[2]; }
    if (a > hi) { hi = a; zhi = p[2]; }
    wlo = Math.min(wlo, b); whi = Math.max(whi, b);
  }
  // A heading as the game counts it: degrees from north (+y), anticlockwise.
  const headingDeg = Math.round(((Math.atan2(-ux, uy) * 180) / Math.PI + 360) % 180);
  return { centre: [mx, my, mz], lengthM: hi - lo, widthM: whi - wlo, headingDeg,
    ends: [[mx + ux * lo, my + uy * lo, zlo], [mx + ux * hi, my + uy * hi, zhi]] };
}

// ---- at run time ------------------------------------------------------------------------------------------------
let data = null;
export function loadInstances() {
  if (data) return data;
  const j = JSON.parse(fs.readFileSync(at('data/instances.json'), 'utf8'));
  const b = fs.readFileSync(at('data/instances.bin'));
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  data = { ...j, v, byName: new Map(j.models.map((m, i) => [m[0].toLowerCase(), i])) };
  return data;
}
export const hasInstances = () => fs.existsSync(at('data/instances.bin'));

// Placements as rows: of the models named (or of a kind), near a point (within metres), nearest first when near is
// given. Without a model or a point the answer would be a million rows: one of them is required.
export function placements({ models, kind, near, within, limit = 50, interior, room } = {}) {
  const D = loadInstances(), { v, grid: G } = D;
  const want = models ? new Set(models.map(m => D.byName.get(String(m).toLowerCase())).filter(i => i !== undefined)) : null;
  if (models && !want.size) return [];
  if (!want && !near) throw new Error('placement: give model (or query) or near (with within): there are ' + D.count + ' placements');
  let ranges = [[0, D.count]];
  if (near && within != null) {
    ranges = [];
    const c0 = Math.floor((near[0] - within - G.minX) / G.cell), c1 = Math.floor((near[0] + within - G.minX) / G.cell);
    const r0 = Math.floor((near[1] - within - G.minY) / G.cell), r1_ = Math.floor((near[1] + within - G.minY) / G.cell);
    for (let r = Math.max(0, r0); r <= Math.min(G.rows - 1, r1_); r++) {
      const a = r * G.cols + Math.max(0, c0), b = r * G.cols + Math.min(G.cols - 1, c1);
      if (b >= a) ranges.push([G.starts[a], G.starts[b + 1]]);
    }
  }
  const out = [];
  for (const [s, e] of ranges) for (let i = s; i < e; i++) {
    const o = i * SIZE, m = v.getUint32(o + 12, true);
    if (want && !want.has(m)) continue;
    const M = D.models[m];
    if (kind && M[1] !== kind) continue;
    const x = v.getFloat32(o, true), y = v.getFloat32(o + 4, true);
    const d = near ? Math.hypot(x - near[0], y - near[1]) : 0;
    if (near && within != null && d > within) continue;
    const ii = v.getUint16(o + 22, true), rm = v.getUint16(o + 24, true);
    if (interior && (ii === NONE || D.interiors[ii].name !== interior)) continue;
    if (room && (ii === NONE || rm === NONE || D.interiors[ii].rooms[rm] !== room)) continue;
    out.push([i, d]);
  }
  if (near) out.sort((a, b) => a[1] - b[1]);
  return (limit ? out.slice(0, limit) : out).map(([i, d]) => rowOf(D, i, near ? d : undefined));
}
function rowOf(D, i, d) {
  const v = D.v, o = i * SIZE, m = v.getUint32(o + 12, true), M = D.models[m];
  const x = r2(v.getFloat32(o, true)), y = r2(v.getFloat32(o + 4, true)), z = r2(v.getFloat32(o + 8, true));
  const sxy = v.getUint16(o + 18, true) / 1000, sz = v.getUint16(o + 20, true) / 1000, ii = v.getUint16(o + 22, true), rm = v.getUint16(o + 24, true);
  const r = { kind: 'placement', id: `${M[0]}@${i}`, name: M[0], model: M[0], modelKind: M[1], x, y, z, pos: [x, y, z], headingDeg: v.getInt16(o + 16, true), topZ: r1(z + M[3] * sz) };
  if (sxy !== 1 || sz !== 1) r.scale = [sxy, sz];
  if (ii !== NONE) { r.interior = D.interiors[ii].name; if (rm !== NONE) r.room = D.interiors[ii].rooms[rm]; }
  if (d !== undefined) r.distanceM = Math.round(d);
  return r;
}

// ---- skeletons ----------------------------------------------------------------------------------------------------
// The bones of vehicles and of props that are fragments, as the model's glTF names them (tools/data/extract-assets.mjs
// bones): [name, parent index (-1 for the root's children), x, y, z] in the model's own space, x right, y forward,
// z up, at rest. Read from the stage's cache, so a partly finished stage gives what it has read.
export function applyBones(records, problems) {
  const dir = at('raw/game/cache/bones/');
  if (!fs.existsSync(dir)) { problems.push('raw/game/cache/bones is missing: no bones. Run node tools/data/extract-assets.mjs bones'); return {}; }
  const bones = new Map();
  for (const f of fs.readdirSync(dir)) {
    const c = JSON.parse(fs.readFileSync(new URL(f, dir), 'utf8'));
    if (c.bones && c.bones.length) bones.set(c.model, c.bones);
  }
  let vehicles = 0, objects = 0;
  for (const r of records) {
    if (r.kind !== 'vehicle' && r.kind !== 'object') continue;
    const b = bones.get(String(r.model || r.id).toLowerCase());
    if (!b) continue;
    r.bones = b;
    r.boneCount = b.length;
    r.kind === 'vehicle' ? vehicles++ : objects++;
  }
  return { modelsRead: fs.readdirSync(dir).length, withSkeleton: bones.size, vehicles, objects };
}

// The placed models whose names hold every word (le_screen_b_scanner_body_16x9_01a for "scanner"), records or not.
export function modelsMatching(words, limit = 60) {
  const D = loadInstances();
  const ws = words.filter(Boolean);
  if (!ws.length) return [];
  return D.models.filter(m => ws.every(w => m[0].toLowerCase().includes(w))).slice(0, limit).map(m => m[0]);
}
