// Whether anybody could stand well at a point of tools/lib/arrive-targets.mjs, said from the map files alone: nothing here
// asks the game or me.goto, so that a refusal can be told from a fault. null: it is possible; else a sentence why not.
//
//   open water      no lamp, plant, sign, fence, pier or building that stands on the ground within reach of me.goto; under a
//                   bridge what stands as high as a deck does not count
//   not there       a set of the map that is off in free play: its things are in the files, and the game has only sea there
//   a sealed room   its doorways, followed from room to room through the files' own openings, never come outdoors
//   a sealed roof   too small to walk 12 m on, no doorway on it, nothing beside it to climb down to, and no larger roof near
// In doubt it says that it is possible: what me.goto then misses counts against it.
import fs from 'node:fs';
import path from 'node:path';
import { loadInstances } from '../../mcp/knowledge/instances.mjs';
import { openingsNear } from '../../mcp/knowledge/openings.mjs';
import { rotate } from '../../mcp/knowledge/assets.mjs';

const root = path.join(import.meta.dirname, '..', '..'), raw = path.join(root, 'mcp', 'knowledge', 'raw', 'game');
const json = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const STANDS = /lamp|streetlight|light_?pole|hydrant|trash|mailbox|bollard|(^|_)sign|telegraph|utility_?pole|(^|_)pole|bench|fence|bush|shrub|palm|tree|grass|weed|plant|fern|flower|hedge|guard_?rail|rock|log(_|\d|$)|^veg/i;
const NOT = /roof|wall|ceiling|hang|interior|pot(_|ted)|planter|billboard|balcony|water|sea|coral|kelp|under|boat|float|buoy|neon|window|lod|mangrove_root|lily/i;
export const REACH = { street: 80, 'water edge': 80, wilderness: 80, 'under a bridge': 160 };
const JUMP = 4.8, WALK = 12;
// Sets that only a mission brings in, away from the coast; found empty (water from the top down) before December 29.
const OFF = [{ at: [-9990, -2790], m: 350, what: 'an island with a lighthouse' }, { at: [1450, -7030], m: 400, what: 'the street of a television series' }];

let kept = null;
function map() {
  if (kept) return kept;
  const D = loadInstances(), v = D.v, land = new Map(), tall = new Map(), cell = 40, put = (m, x, y, row) => { const k = Math.floor(x / cell) + ',' + Math.floor(y / cell), l = m.get(k); if (l) l.push(row); else m.set(k, [row]); };
  const types = json(path.join(raw, 'types.json')), box = new Map(types.archetypes.map(a => [a[0], a.slice(3, 9)]));
  const joaat = s => { let h = 0; for (const c of Buffer.from(s.toLowerCase())) { h = (h + c) >>> 0; h = (h + (h << 10)) >>> 0; h = (h ^ (h >>> 6)) >>> 0; } h = (h + (h << 3)) >>> 0; h = (h ^ (h >>> 11)) >>> 0; return (h + (h << 15)) >>> 0; };
  const facts = json(path.join(root, 'mcp', 'knowledge', 'data', 'facts.json')), all = Array.isArray(facts) ? facts : facts.records || Object.values(facts).flat(), decks = all.filter(f => f.featureType === 'bridge');
  const what = D.models.map(([name, kind, lo, hi]) => ({ name, stands: STANDS.test(name) && !NOT.test(name) && lo > -3 && lo < 0.3 && hi > 0.2, pier: /pier|jetty|dock|boardwalk|quay|seawall|wharf|marina/i.test(name) && !/lod|proxy|occl|docker/.test(name), big: kind === 'building' && !/lod|glass|proxy|occl/.test(name), box: box.get('0x' + joaat(name).toString(16).toUpperCase().padStart(8, '0')) }));
  for (let i = 0; i < D.count; i++) {
    const o = i * 28, w = what[v.getUint32(o + 12, true)]; if ((!w.stands && !w.big && !w.pier) || v.getUint16(o + 22, true) !== 65535) continue;
    const x = v.getFloat32(o, true), y = v.getFloat32(o + 4, true), z = v.getFloat32(o + 8, true);
    if (w.stands || w.pier || (w.big && z > 0.5)) put(land, x, y, [x, y, w.pier ? Math.max(z, 0.6) : z, w.stands]); else if (w.box) put(tall, x, y, { x, y, z, name: w.name, box: w.box });
  }
  return (kept = { land, tall, decks, types, placed: json(path.join(raw, 'placements.json')).placements, near(m, p, r) { const out = []; for (let i = Math.floor((p[0] - r) / cell); i <= Math.floor((p[0] + r) / cell); i++) for (let j = Math.floor((p[1] - r) / cell); j <= Math.floor((p[1] + r) / cell); j++) out.push(...m.get(i + ',' + j) || []); return out; } });
}
const flat = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// Things that stand on the ground, above the water and, for "under", below the bridge's own lamps and rails.
function landNear(p, r, bridge) {
  const M = map(), decks = bridge ? M.decks.filter(b => flat(b.pos, p) < r + (b.lengthM || 0) / 2 + 20) : [];
  const onDeck = q => decks.some(b => flat(b.pos, q) < (b.lengthM || 0) / 2 + 12 && q[2] > b.topZ - 3.5 && q[2] < b.topZ + 6);
  return M.near(M.land, p, r).filter(q => q[2] > 0.5 && flat(q, p) <= r && (!bridge || (q[3] && !onDeck(q)))).length;
}

function sealedRoom(p) {
  const M = map(); let best = null;
  for (const [hash, list] of Object.entries(M.placed)) {
    const type = M.types.interiors[hash]; if (!type?.rooms) continue;
    for (const at of list) {
      if (flat(at.pos, p) > 250) continue;
      const d = [0, 1, 2].map(i => p[i] - at.pos[i]), q = rotate(at.rot.map((n, i) => (i < 3 ? -n : n)), d);
      type.rooms.forEach((room, k) => {
        if (k === 0 || !room.box) return;                                        // 0 is the outdoors
        const [lo, hi] = room.box, out = Math.hypot(...[0, 1, 2].map(i => Math.max(lo[i] - 0.3 - q[i], 0, q[i] - hi[i] - 0.3))), size = (hi[0] - lo[0]) * (hi[1] - lo[1]) * (hi[2] - lo[2]);
        if (out < 1.5 && (!best || out < best.out - 0.1 || (Math.abs(out - best.out) <= 0.1 && size < best.size))) best = { type, k, out, size, at };
      });
    }
  }
  if (!best) return { unknown: true };
  const seen = new Set([best.k]), todo = [best.k];
  while (todo.length) {
    const k = todo.pop();
    for (const g of best.type.portals || []) {
      if (g.from !== k && g.to !== k) continue;
      const w = [0, 1, 2].map(i => Math.max(...g.corners.map(c => c[i])) - Math.min(...g.corners.map(c => c[i]))), wide = Math.hypot(w[0], w[1]), to = g.from === k ? g.to : g.from;
      const room = best.type.rooms[k], sill = Math.min(...g.corners.map(c => c[2])) - (room?.box?.[0][2] ?? -1e9);
      const upright = w[2] > 1.7 && wide > 0.6, hole = w[2] < 0.5 && Math.min(w[0], w[1]) > 0.7;      // a doorway; a stairwell
      if (!upright && !hole) continue;
      if (to === 0) { if (upright) return { open: true, rooms: seen.size }; continue; }
      if (!seen.has(to)) { seen.add(to); todo.push(to); }
    }
  }
  return { open: false, rooms: seen.size };
}

function sealedRoof(p, name) {
  const M = map(), all = M.near(M.tall, p, 90).map(b => ({ ...b, w: b.box[3] - b.box[0], l: b.box[4] - b.box[1], top: b.z + b.box[5] })), own = all.filter(b => b.name === name && flat([b.x, b.y], p) < 1.5).sort((a, b) => Math.abs(a.top - p[2]) - Math.abs(b.top - p[2]))[0];
  if (!own) return { unknown: true };
  const long = b => Math.max(b.w, b.l) >= WALK && Math.min(b.w, b.l) >= 3, reach = b => Math.hypot(b.w, b.l) / 2;
  if (long(own) || all.some(b => long(b) && flat([b.x, b.y], p) < 60 + reach(b) && b.top < own.top + 15 && b.top > own.top - 20)) return { open: true };
  if (openingsNear(p, 15).some(o => o.files !== 'window' && Math.abs(o.pos[2] - own.top) < 3)) return { open: true };
  // What stands beside it: down by jumps of at most JUMP, until something one can walk on, or the ground.
  const seen = new Set([own]), todo = [own];
  while (todo.length) {
    const b = todo.pop();
    if (map().near(map().land, [b.x, b.y], reach(b) + 6).some(q => q[2] < b.top + 1 && b.top - q[2] < JUMP)) return { open: true };
    for (const c of all) if (!seen.has(c) && flat([b.x, b.y], [c.x, c.y]) < reach(b) + reach(c) + 1 && c.top < b.top + 0.6 && b.top - c.top < JUMP) { if (long(c)) return { open: true }; seen.add(c); todo.push(c); }
  }
  return { open: false };
}

export function impossible(t) {
  const off = OFF.find(o => flat(o.at, t.pos) < o.m);
  if (off) return `not there: ${off.what} that is off in free play`;
  if (t.kind === 'interior') { const r = sealedRoom(t.pos); return r.open === false ? `a sealed room: ${r.rooms} room${r.rooms > 1 ? 's' : ''} without a doorway to the outside in the files` : null; }
  if (t.kind === 'roof') return sealedRoof(t.pos, t.near).open === false ? 'a sealed roof: under 12 m long, no doorway on it, nothing beside it to climb down to' : null;
  const r = REACH[t.kind], n = landNear(t.pos, r, t.kind === 'under a bridge');
  return n ? null : `open water: the files have nothing standing on dry ground within ${r} m`;
}
