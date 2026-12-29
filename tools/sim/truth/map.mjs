// The real map for the simulator, from what this computer knows of the game (mcp/knowledge/data and raw/game): where the ground
// is, the middle of the roads, what stands where and how large it is, rooms, doors, and the places where people do something.
// Written into build/sim-data, never into git. data.mjs runs this. Each table lies in squares, so that a simulator only
// loads the part of it round the script; map.inc reads them. Without the local knowledge there are none, and the simulator
// has its level ground, made-up houses and grid of streets.
import fs from 'node:fs';
import path from 'node:path';
import { rotate } from '../../../mcp/knowledge/assets.mjs';
import { name64 } from '../../../mcp/knowledge/name-hash.mjs';

const root = path.join(import.meta.dirname, '..', '..', '..'), from = path.join(root, 'mcp', 'knowledge', 'data'), raw = path.join(root, 'mcp', 'knowledge', 'raw', 'game');
const NONE = 65535, joaat = s => { let h = 0; for (const c of Buffer.from(s.toLowerCase())) { h = (h + c) >>> 0; h = (h + (h << 10)) >>> 0; h = (h ^ (h >>> 6)) >>> 0; } h = (h + (h << 3)) >>> 0; h = (h ^ (h >>> 11)) >>> 0; return (h + (h << 15)) >>> 0; };
const h32 = s => '0x' + joaat(s).toString(16).toUpperCase().padStart(8, '0');
const json = f => JSON.parse(fs.readFileSync(f, 'utf8'));

// ---- a table in squares: cell (float), west, south (float), columns, rows, how many, bytes of each (int32 each, 28 bytes),
// the first of each square and the end (uint32), then the rows. map.inc has the same (Squares) ----
export function squares(rows, bytes, write, cell) {
  let west = Infinity, south = Infinity, east = -Infinity, north = -Infinity;
  for (const r of rows) { west = Math.min(west, r.x); east = Math.max(east, r.x); south = Math.min(south, r.y); north = Math.max(north, r.y); }
  west = Math.floor(west / cell) * cell; south = Math.floor(south / cell) * cell;
  const cols = Math.floor((east - west) / cell) + 1, high = Math.floor((north - south) / cell) + 1, at = r => Math.floor((r.y - south) / cell) * cols + Math.floor((r.x - west) / cell);
  const starts = new Uint32Array(cols * high + 1);
  for (const r of rows) starts[at(r) + 1]++;
  for (let i = 1; i < starts.length; i++) starts[i] += starts[i - 1];
  const next = starts.slice(), head = 28 + starts.length * 4, b = Buffer.alloc(head + rows.length * bytes);
  [cell, west, south].forEach((v, i) => b.writeFloatLE(v, i * 4)); [cols, high, rows.length, bytes].forEach((v, i) => b.writeInt32LE(v, 12 + i * 4));
  Buffer.from(starts.buffer).copy(b, 28);
  for (const r of rows) write(b, head + next[at(r)]++ * bytes, r);
  return b;
}
const floats = (b, at, l) => l.forEach((v, i) => b.writeFloatLE(v, at + i * 4));

// ---- which model is what ----
const STANDS = /lamp|streetlight|light_?pole|hydrant|(^|_)bin(_|\d|$)|trash|mailbox|postbox|bollard|(^|_)sign|parking_?meter|traffic|telegraph|utility_?pole(?!_cable)|cone|barrier|bench|fence|bush|shrub|palm|tree|grass|weed|plant|fern|flower|hedge|junction_box|elec_?box|guard_?rail|rock|log(_|\d|$)|newspaper|bike_?rack|bus_?stop|curb|kerb|pedcrossing|taxiway|airport_runway/i;
const ELSEWHERE = /roof|wall_?(lamp|light|sign)|ceiling|hang|interior|pot(_|ted)|planter|chimney|billboard|balcony|water|sea|coral|kelp|under|pier|dock|boat|float|buoy|neon|shop|facade|bridge|window|lod|ivy|cable/i;
const ROAD = /^(prefab_am_reflector_(yellow|red)|prefab_am_freeway_reflectors|prefab_am_reflector_strip)/;
const PROP = /^(prop|mint|cvar|a_td|td|le|prefab)_/;
const NOT_SOLID = /decal|(^|_)(s?lod|lod\d|batchlod|batch_?slod|proxy|occl|shadow|vfx|cable|wire|cloth|poster|litter|leaf|leaves|ivy|grass|weed|flower|fern|reflector|glow|light_?beam|fog|water|rub|puddle|stain|graffiti|crack)(_|\d|$)|_(dtl|det|detail|details|detail_mesh|branding|lp|vec|blinds|overlay|fakeint|glass)(_|\d|$)|sign_floor/i;
const NOT_HOUSE = /terrain|ground|(^|_)(land|road|rd|rdm|street|pave|pavement|grass|beach|sand|water|sea|canal|bridge|brdg|hwy|freeway|track|field|hill|cliff|river|lake|dirt|path|verge|kerb|curb|runway|tarmac|lot|parking|pool|marsh|swamp)(_|\d|$)/i;
const LEAF = /door|(^|_)gate(_|$)|barrier_mechanical/i, NOT_LEAF = /rollerswitch|post|hinge|motor|security|boarding|_card_|frame|handle|decal|mat(_|\d|$)|bell|knob|sign|lod|combo|number|stop|curtain|sensor|track|elevator|fridge|locker|oven|cabinet|garage|shutter|safe/i;

const heading = q => Math.atan2(2 * (q[3] * q[2] + q[0] * q[1]), 1 - 2 * (q[1] ** 2 + q[2] ** 2));
const inside = (o, x, y, less = 0) => { const c = Math.cos(o.h), s = Math.sin(o.h), dx = x - o.x, dy = y - o.y, u = c * dx + s * dy, v = -s * dx + c * dy; return u > o.lo[0] + less && u < o.hi[0] - less && v > o.lo[1] + less && v < o.hi[1] - less; };

// Reads the placements a part at a time: the file is 55 MB and several builds may run beside each other.
function* placements(file) {
  const fd = fs.openSync(file, 'r'), b = Buffer.alloc(28 * 32768);
  try { for (let n; (n = fs.readSync(fd, b, 0, b.length, null)) > 0;) for (let o = 0; o + 28 <= n; o += 28) yield [b.readFloatLE(o), b.readFloatLE(o + 4), b.readFloatLE(o + 8), b.readUInt32LE(o + 12), b.readInt16LE(o + 16) * Math.PI / 180, b.readUInt16LE(o + 18) / 1000, b.readUInt16LE(o + 20) / 1000, b.readUInt16LE(o + 22)]; }
  finally { fs.closeSync(fd); }
}

// Which markers are one street: each goes on in one that lies ahead or beside it and points the same way.
export function streetsOf(roads, cell = 32) {
  const at = new Map(), of = Int32Array.from(roads, (_, i) => i), top = i => { while (of[i] !== i) i = of[i] = of[of[i]]; return i; };
  roads.forEach((r, i) => { const k = Math.floor(r.x / cell) * 65536 + Math.floor(r.y / cell), l = at.get(k); if (l) l.push(i); else at.set(k, [i]); });
  roads.forEach((r, i) => {
    const s = -Math.sin(r.h), c = Math.cos(r.h), cx = Math.floor(r.x / cell), cy = Math.floor(r.y / cell);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const j of at.get((cx + a) * 65536 + cy + b) ?? []) {
      if (j <= i) continue;
      const q = roads[j], dx = q.x - r.x, dy = q.y - r.y, along = Math.abs(dx * s + dy * c), beside = Math.abs(dx * c - dy * s);
      if (along < 30 && beside < 2 + along * 0.25 && Math.abs(q.z - r.z) < 3 && Math.abs(Math.sin(q.h - r.h)) < 0.35) of[top(j)] = top(i);
    }
  });
  return roads.map((_, i) => top(i) + 1);
}

export function mapFrom({ models, instances, archetypes, interiors, placed, venues }) {
  const box = new Map(archetypes.map(a => [a[0], a.slice(3, 9)]));
  const what = models.map(([name, kind, lo, hi]) => {
    const b = box.get(h32(name)), size = b && [b[3] - b[0], b[4] - b[1], b[5] - b[2]], prop = PROP.test(name);
    const real = size && size.every(v => v > 0 && v < 400);
    return { name, prop, b, road: ROAD.test(name), stands: STANDS.test(name) && !ELSEWHERE.test(name) && lo > -1.2 && lo < 0.15 && hi > 0.2,
      leaf: real && LEAF.test(name) && !NOT_LEAF.test(name) && (/roller|barrier_mech/i.test(name) ? size[2] < 5 && size[0] < 8 : size[2] > 1.1 && size[2] < 3.4 && size[0] > 0.5 && size[0] < 1.9 && size[1] < 0.35),
      solid: real && !NOT_SOLID.test(name) && (prop ? size[2] > 0.25 && Math.max(size[0], size[1]) > 0.08 : !NOT_HOUSE.test(name) && size[2] > 1.5 && size[2] < 300 && Math.min(size[0], size[1]) > 0.5 && Math.max(size[0], size[1]) < (size[2] > 20 ? 200 : 120)) };
  });
  const roads = [], points = [], solids = [], doors = [], houses = [];
  for (const [x, y, z, m, h, sxy, sz, room] of instances) {
    const w = what[m]; if (!w) continue;
    if (w.road) { roads.push({ x, y, z, h }); points.push({ x, y, z, w: 3 }); continue; }
    if (room === NONE && w.stands) points.push({ x, y, z, w: 1 });
    const s = sxy || 1, t = sz || 1, o = { x, y, z, h, lo: w.b && [w.b[0] * s, w.b[1] * s, w.b[2] * t], hi: w.b && [w.b[3] * s, w.b[4] * s, w.b[5] * t], key: 0n, prop: w.prop, name: w.name, room };
    if (w.leaf) { o.key = name64(w.name.toLowerCase()); doors.push(o); continue; }
    if (!w.solid) continue;
    (w.prop ? solids : houses).push(o);
  }
  // The box of a house with a yard, or of a whole block, is not a house: a road or street furniture stands in it.
  const cell = 16, at = new Map();
  for (const p of points) { const k = Math.floor(p.x / cell) * 65536 + Math.floor(p.y / cell); const l = at.get(k); if (l) l.push(p); else at.set(k, [p]); }
  for (const o of houses) {
    const r = Math.hypot(Math.max(-o.lo[0], o.hi[0]), Math.max(-o.lo[1], o.hi[1])); let weight = 0; const high = o.hi[2] - o.lo[2] > 20;
    for (let i = Math.floor((o.x - r) / cell); i <= Math.floor((o.x + r) / cell); i++) for (let j = Math.floor((o.y - r) / cell); j <= Math.floor((o.y + r) / cell); j++) for (const p of at.get(i * 65536 + j) ?? []) if (p.z > o.z + o.lo[2] - 1 && p.z < o.z + Math.min(o.hi[2] - 0.7, o.lo[2] + 8) && (!high || p.w > 2) && inside(o, p.x, p.y, 0.8)) weight += p.w;
    // A high one may stand on roads of its own (a drive under it) and has plants and lamps inside; a yard as large has roads all over.
    if (o.hi[2] - o.lo[2] > 60 || weight < 3 + (high ? (o.hi[0] - o.lo[0]) * (o.hi[1] - o.lo[1]) / 400 : 0)) solids.push(o);
  }
  // A house is looked for by where its middle is; what it is placed by can lie a street away.
  for (const o of solids) if (!o.prop) { const c = [0, 1].map(i => (o.lo[i] + o.hi[i]) / 2), k = Math.cos(o.h), n = Math.sin(o.h); o.x += k * c[0] - n * c[1]; o.y += n * c[0] + k * c[1]; for (const i of [0, 1]) { o.lo[i] -= c[i]; o.hi[i] -= c[i]; } }
  for (const o of solids) o.key = name64(o.name.toLowerCase());
  const rooms = [], ways = [];
  let id = 0;
  for (const [hash, list] of Object.entries(placed)) {
    const type = interiors[hash]; if (!type) continue;
    for (const p of list) {
      id++;
      const h = heading(p.rot);
      type.rooms.forEach((r, k) => {
        if (!r.box || !r.box.flat().every(v => Math.abs(v) < 1e4)) return;
        const lo = r.box[0], hi = r.box[1]; if (hi[2] - lo[2] < 1 || hi[0] - lo[0] < 0.5 || hi[1] - lo[1] < 0.5) return;
        rooms.push({ x: p.pos[0], y: p.pos[1], z: p.pos[2], h, lo, hi, id, name: Number(hash) >>> 0, room: k, key: /^0x/.test(r.name) ? Number(r.name) >>> 0 : joaat(r.name), reach: Math.max(...lo.slice(0, 2).map(Math.abs), ...hi.slice(0, 2).map(Math.abs)) });
      });
      // An opening between two rooms, or a room and the street: its corners in the world.
      for (const g of type.portals ?? []) {
        const c = g.corners.map(v => rotate(p.rot, v).map((n, i) => n + p.pos[i])); if (c.length < 3) continue;
        const mid = [0, 1, 2].map(i => c.reduce((s, v) => s + v[i], 0) / c.length), low = Math.min(...c.map(v => v[2])), top = Math.max(...c.map(v => v[2]));
        const a = c.reduce((m, v) => Math.hypot(v[0] - mid[0], v[1] - mid[1]) > Math.hypot(m[0] - mid[0], m[1] - mid[1]) ? v : m), wide = 2 * Math.hypot(a[0] - mid[0], a[1] - mid[1]);
        if (wide > 0.4 && top - low > 0.4) ways.push({ x: mid[0], y: mid[1], low, top, wide, h: Math.atan2(a[1] - mid[1], a[0] - mid[0]), id, out: g.from === 0 || g.to === 0 ? 1 : 0 });
      }
    }
  }
  // A room is looked for from any place in it, so it lies in every square it reaches.
  const spread = []; for (const r of rooms) { const seen = new Set(); for (const u of [0, 0.25, 0.5, 0.75, 1]) for (const v of [0, 0.25, 0.5, 0.75, 1]) { const a = r.lo[0] + (r.hi[0] - r.lo[0]) * u, b = r.lo[1] + (r.hi[1] - r.lo[1]) * v, x = r.x + Math.cos(r.h) * a - Math.sin(r.h) * b, y = r.y + Math.sin(r.h) * a + Math.cos(r.h) * b, k = `${Math.floor(x / 16)},${Math.floor(y / 16)}`; if (!seen.has(k)) { seen.add(k); spread.push({ ...r, x, y, ox: r.x, oy: r.y }); } } }
  const spots = []; for (const v of venues?.venues ?? []) for (const q of v.spots ?? []) { const a = venues.activities[q[0]]; if (a && Number.isFinite(q[1])) spots.push({ x: q[1], y: q[2], z: q[3], h: q[4] * Math.PI / 180, what: a.name ? joaat(a.name) : Number(a.hash) >>> 0 }); }
  return { roads, points, solids, doors, rooms: spread, ways, spots };
}

export function buildMap(to) {
  const need = { instances: path.join(from, 'instances.json'), bin: path.join(from, 'instances.bin'), types: path.join(raw, 'types.json'), placed: path.join(raw, 'placements.json') }, venues = path.join(from, 'venues.json');
  const stamp = path.join(to, 'map.stamp'), now = Object.values(need).concat(import.meta.filename, venues).map(f => { try { const s = fs.statSync(f); return `${s.size}-${Math.round(s.mtimeMs)}`; } catch { return 'none'; } }).join(' ');
  if (!Object.values(need).every(f => fs.existsSync(f)) || (fs.existsSync(stamp) && fs.readFileSync(stamp, 'utf8') === now)) return null;
  const t = json(need.types);
  const map = mapFrom({ models: json(need.instances).models, instances: placements(need.bin), archetypes: t.archetypes, interiors: t.interiors, placed: json(need.placed).placements, venues: fs.existsSync(venues) ? json(venues) : null });
  const put = (name, rows, bytes, write, cell) => { if (!rows.length) return; const f = path.join(to, name); fs.writeFileSync(f + '.new', squares(rows, bytes, write, cell)); fs.renameSync(f + '.new', f); };
  const street = streetsOf(map.roads); map.roads.forEach((r, i) => { r.street = street[i]; });
  put('roads.bin', map.roads, 20, (b, at, r) => { floats(b, at, [r.x, r.y, r.z, r.h]); b.writeUInt32LE(r.street, at + 16); }, 64);
  put('points.bin', map.points, 16, (b, at, r) => floats(b, at, [r.x, r.y, r.z, r.w]), 16);
  const thing = (b, at, r) => { floats(b, at, [r.x, r.y, r.z, r.h, ...r.lo, ...r.hi]); b.writeBigUInt64LE(r.key, at + 40); b.writeUInt32LE(r.prop ? 1 : 0, at + 48); b.writeUInt32LE(r.room === NONE ? 0 : 1, at + 52); };
  put('solids.bin', map.solids, 56, thing, 32);
  put('leaves.bin', map.doors, 56, thing, 32);
  put('rooms.bin', map.rooms, 64, (b, at, r) => { floats(b, at, [r.x, r.y, r.z, r.h, ...r.lo, ...r.hi, r.ox, r.oy]); b.writeUInt32LE(r.id, at + 48); b.writeUInt32LE(r.name, at + 52); b.writeUInt32LE(r.room, at + 56); b.writeUInt32LE(r.key, at + 60); }, 16);
  put('ways.bin', map.ways, 32, (b, at, r) => { floats(b, at, [r.x, r.y, r.low, r.top, r.wide, r.h]); b.writeUInt32LE(r.id, at + 24); b.writeUInt32LE(r.out, at + 28); }, 32);
  put('spots.bin', map.spots, 20, (b, at, r) => { floats(b, at, [r.x, r.y, r.z, r.h]); b.writeUInt32LE(r.what, at + 16); }, 32);
  fs.writeFileSync(stamp, now);
  return Object.fromEntries(Object.entries(map).map(([k, l]) => [k, l.length]));
}
if (process.argv[1] === import.meta.filename) { const to = path.join(root, 'build', 'sim-data'); fs.mkdirSync(to, { recursive: true }); const t0 = Date.now(), r = buildMap(to); console.log(r ? JSON.stringify(r) : 'up to date, or no local knowledge', `${Date.now() - t0} ms, ${Math.round(process.memoryUsage().rss / 1e6)} MB`); }
