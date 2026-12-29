// What this computer knows of the game, in small tables the simulator looks things up in: how large a model is and what it is
// (sizes.bin), which models there are at all (names.bin), which animation clips there are and how long each runs (clips.bin),
// and how high the ground is (heights.bin). They come from the local knowledge (mcp/knowledge/data) and go into build/sim-data, never into git. Without
// them the simulator makes sizes up by kind, takes any model and any clip for a real one, a clip for 2.5
// seconds long, and the ground for level at 5 m. gen.mjs runs this; it does nothing when the tables are up to date.
import fs from 'node:fs';
import path from 'node:path';
import { buildMap } from './map.mjs';
import { name64 } from '../../../mcp/knowledge/name-hash.mjs';

const root = path.join(import.meta.dirname, '..', '..', '..'), from = path.join(root, 'mcp', 'knowledge', 'data'), to = path.join(root, 'build', 'sim-data');
const newer = (file, ...of) => fs.existsSync(file) && of.concat(import.meta.filename).every(f => !fs.existsSync(f) || fs.statSync(f).mtimeMs <= fs.statSync(file).mtimeMs);
const joaat = s => { let h = 0; for (const c of Buffer.from(s.toLowerCase())) { h = (h + c) >>> 0; h = (h + (h << 10)) >>> 0; h = (h ^ (h >>> 6)) >>> 0; } h = (h + (h << 3)) >>> 0; h = (h ^ (h >>> 11)) >>> 0; return (h + (h << 15)) >>> 0; };
const put = (file, rows, bytes, write) => {
  rows.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const b = Buffer.alloc(rows.length * bytes);
  rows.forEach((r, i) => write(b, i * bytes, r));
  fs.writeFileSync(file + '.new', b);
  fs.renameSync(file + '.new', file);
};

// ---- models: key (8 bytes), width, length, height in cm (2 each), kind, what sort, seats and nothing (1 each), top speed in
// km/h (2), mass in 10 kg (2), nothing (2), where the box of a thing begins, in cm (3 times 2), and whether that is known (2) ----
const ROW = 32;
export const KIND = { ped: 1, vehicle: 2, object: 3, building: 3 };
// Vehicles have no size on file: these are those of 16 measured in the game, by sort. The number is the sort the simulator goes by.
const RIDES = [[/heli/, 5, 1445, 1560, 401], [/plane/, 6, 2079, 2160, 615], [/boat|canoe/, 4, 308, 799, 343], [/bicycle/, 3, 66, 165, 126], [/bike/, 2, 99, 235, 139], [/trailer/, 7, 250, 900, 300], [/^(commercial|industrial|service|rail)/, 8, 290, 645, 270], [/^(suv|pickup|van|utility)/, 1, 250, 560, 195], [/./, 1, 220, 510, 150]];
const SEATS = { 2: 2, 3: 1, 7: 0, 8: 2 };
// The game counts the places on a car's sills too: seven for one with four seats, six for one with two (16 measured).
const seatsOf = (r, sort) => /\bbus\b/.test((r.aliases ?? []).join(' ')) ? 9 : sort > 1 && sort !== 5 ? r.seats || (SEATS[sort] ?? 4) : sort === 5 || r.class === 'pickup' || r.seats === 2 ? 6 : /van/.test(r.class) ? r.seats || 2 : r.seats > 4 ? r.seats + 3 : 7;
function sizes() {
  const facts = path.join(from, 'facts.json'), models = path.join(from, 'facts-models.json'), names = path.join(from, 'model-names.tsv'), types = path.join(root, 'mcp', 'knowledge', 'raw', 'game', 'types.json'), out = path.join(to, 'sizes.bin'), all = path.join(to, 'names.bin');
  if (![facts, models, names].every(f => fs.existsSync(f)) || (newer(out, facts, models, names, types) && newer(all, names))) return;
  const key = new Map(fs.readFileSync(names, 'utf8').split('\n').map(l => l.trim().split('\t')).filter(l => l[1]).map(([k, n]) => [n.toLowerCase(), BigInt(k)]));
  // The file of names has things and buildings only; the key of a person or a vehicle is worked out from its name.
  const keyOf = (kind, name) => key.get(name) ?? (name && kind !== 3 ? name64(name) : undefined);
  const box = new Map((fs.existsSync(types) ? JSON.parse(fs.readFileSync(types, 'utf8')).archetypes : []).map(a => [a[0], a.slice(3, 9)]));
  const seen = new Set(), rows = [], cm = v => Math.max(1, Math.min(65000, Math.round(v * 100)));
  for (const r of [...JSON.parse(fs.readFileSync(facts, 'utf8')).records, ...JSON.parse(fs.readFileSync(models, 'utf8')).records]) {
    const kind = KIND[r.kind], k = kind && keyOf(kind, String(r.model ?? '').toLowerCase());
    if (!k || seen.has(k)) continue;
    if (kind === 3 && !(r.widthM && r.lengthM && r.heightM)) continue;
    seen.add(k);
    if (kind === 1) { const animal = !!r.animal || !!r.tags?.includes('animal'); rows.push({ key: k, w: 60, l: 50, h: r.ageGroup && /CHILD/.test(r.ageGroup) ? 130 : 185, kind, sort: (r.gender === 'female' ? 1 : 0) | (animal ? 2 : 0) | (/police|sheriff|trooper|\bcop\b|\bswat\b/i.test([r.model, r.name, ...(r.tags ?? []), ...(r.aliases ?? [])].join(' ').replace(/_/g, ' ')) && !animal ? 4 : 0) }); }
    else if (kind === 2) { const [, sort, w, l, h] = RIDES.find(([re]) => re.test(`${r.class}/${r.type ?? ''}`) || re.test(r.type ?? ''));
      rows.push({ key: k, w, l, h, kind, sort, seats: seatsOf(r, sort), top: r.topSpeedKmh, mass: r.massKg });  }
    else {
      const b = box.get('0x' + joaat(String(r.model)).toString(16).toUpperCase().padStart(8, '0')), fits = b && [0, 1, 2].every(i => b[i + 3] > b[i] && Math.abs(b[i]) < 300 && b[i + 3] - b[i] < 600);
      rows.push({ key: k, w: cm(fits ? b[3] - b[0] : r.widthM), l: cm(fits ? b[4] - b[1] : r.lengthM), h: cm(fits ? b[5] - b[2] : r.heightM), kind, sort: 0, ...(fits && { lo: b.slice(0, 3) }) });
    }
  }
  put(out, rows, ROW, (b, at, r) => { b.writeBigUInt64LE(r.key, at); b.writeUInt16LE(r.w, at + 8); b.writeUInt16LE(r.l, at + 10); b.writeUInt16LE(r.h, at + 12); b[at + 14] = r.kind; b[at + 15] = r.sort; b[at + 16] = r.seats ?? 0; b.writeUInt16LE(Math.round(r.top ?? 0), at + 18); if (r.lo) { r.lo.forEach((v, i) => b.writeInt16LE(Math.round(v * 100), at + 24 + i * 2)); b.writeInt16LE(1, at + 30); } b.writeUInt16LE(Math.round((r.mass ?? 0) / 10), at + 20); });
  put(all, [...new Set([...key.values(), ...rows.map(r => r.key)])].map(k => ({ key: k })), 8, (b, at, r) => { b.writeBigUInt64LE(r.key, at); });
  console.log(`sizes.bin: ${rows.length} models`);
}
// ---- the ground: a number every 16 m, in 2 cm, row by row from the south-west; -32768 is open water ----
// Nothing on file has the ground itself, but lamps, hydrants, signs, bushes and trees stand on it: a low one of those in a
// square is its ground, and a square without any takes it from those around. Against 540 arrivals measured in the game, not
// used here, 84 of 100 places are within 1 m (level at 5 m: 15 of 100); what is left are mostly roofs and bridges.
export const GROUND = { cell: 16, x: -16500, y: -8500, cols: 1438, rows: 1250 };
const STANDS = /lamp|streetlight|light_?pole|hydrant|(^|_)bin(_|\d|$)|trash|mailbox|postbox|bollard|(^|_)sign|parking_?meter|traffic|telegraph|utility_?pole|(^|_)pole|cone|barrier|bench|fence|bush|shrub|palm|tree|grass|weed|plant|fern|flower|hedge|junction_box|elec_?box|guard_?rail|rock|log(_|\d|$)|newspaper|bike_?rack|bus_?stop|curb|kerb/i;
const ELSEWHERE = /roof|wall_?(lamp|light|sign)|ceiling|hang|interior|pot(_|ted)|planter|chimney|billboard|balcony|water|sea|coral|kelp|under|pier|dock|boat|float|buoy|neon|shop|facade|bridge|window|lod/i;
export function groundFrom({ models, count }, bin, { cell, x: x0, y: y0, cols, rows } = GROUND) {
  const v = new DataView(bin.buffer, bin.byteOffset, bin.length), out = new Int16Array(cols * rows).fill(-32768), found = new Map();
  const use = models.map(([name, , lo, hi]) => STANDS.test(name) && !ELSEWHERE.test(name) && lo > -1.2 && lo < 0.15 && hi > 0.2);
  for (let i = 0, o = 0; i < count; i++, o += 28) {
    if (!use[v.getUint32(o + 12, true)] || v.getUint16(o + 22, true) !== 65535) continue;
    const c = Math.floor((v.getFloat32(o, true) - x0) / cell), r = Math.floor((v.getFloat32(o + 4, true) - y0) / cell), z = v.getFloat32(o + 8, true);
    if (c < 0 || r < 0 || c >= cols || r >= rows) continue;
    const l = found.get(r * cols + c); if (l) l.push(z); else found.set(r * cols + c, [z]);
  }
  const low = new Float32Array(cols * rows).fill(NaN);
  for (const [k, l] of found) low[k] = l.sort((a, b) => a - b)[Math.floor((l.length - 1) * 0.2)];
  const sides = (c, r) => {
    const seen = new Set();
    for (let y = Math.max(0, r - 6); y <= Math.min(rows - 1, r + 6); y++) for (let x = Math.max(0, c - 6); x <= Math.min(cols - 1, c + 6); x++) if (!Number.isNaN(low[y * cols + x])) seen.add((x >= c ? 1 : 0) + (y >= r ? 2 : 0));
    return seen.size;
  };
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    let z = low[r * cols + c];
    for (let d = 1; Number.isNaN(z) && d <= 6; d++) {
      let sum = 0, weight = 0;
      for (let y = Math.max(0, r - d); y <= Math.min(rows - 1, r + d); y++) for (let x = Math.max(0, c - d); x <= Math.min(cols - 1, c + d); x++) {
        const n = low[y * cols + x]; if (Number.isNaN(n)) continue;
        const w = 1 / ((x - c) ** 2 + (y - r) ** 2); sum += n * w; weight += w;
      }
      // Further than two squares from anything it is only land with things on three sides of it: along the coast it is water.
      if (weight && (d < 3 || sides(c, r) > 2)) z = sum / weight;
    }
    if (!Number.isNaN(z)) out[r * cols + c] = Math.max(-32000, Math.min(32000, Math.round(z * 50)));
  }
  return out;
}
function heights() {
  const list = path.join(from, 'instances.json'), bin = path.join(from, 'instances.bin'), out = path.join(to, 'heights.bin');
  if (!fs.existsSync(list) || !fs.existsSync(bin) || newer(out, list, bin)) return;
  const g = groundFrom(JSON.parse(fs.readFileSync(list, 'utf8')), fs.readFileSync(bin));
  fs.writeFileSync(out + '.new', Buffer.from(g.buffer)); fs.renameSync(out + '.new', out);
  console.log(`heights.bin: ${g.filter(z => z !== -32768).length} squares of land`);
}
// ---- clips: dictionary (4 bytes), clip (4), seconds (4) ----
async function clips() {
  const list = fs.existsSync(from) ? fs.readdirSync(from).filter(f => /^clips-\d+\.json$/.test(f)).map(f => path.join(from, f)) : [], out = path.join(to, 'clips.bin');
  if (!list.length || newer(out, list[0])) return;
  const { getDictClips } = await import('../../../mcp/knowledge/clips_index.mjs'), rows = new Map();
  for (const name of JSON.parse(fs.readFileSync(list[0], 'utf8')).names.split('\n')) for (const c of getDictClips(name)?.clips ?? []) {
    const d = /^hash_/.test(name) ? 0 : joaat(name), key = BigInt(d) << 32n | BigInt(/^0x[0-9a-f]+$/i.test(c.clip) ? Number(c.clip) >>> 0 : joaat(c.clip));
    if (d) rows.set(key, { key, seconds: Number(c.duration) || 0 });
  }
  put(out, [...rows.values()], 12, (b, at, r) => { b.writeUInt32LE(Number(r.key >> 32n), at); b.writeUInt32LE(Number(r.key & 0xFFFFFFFFn), at + 4); b.writeFloatLE(r.seconds, at + 8); });
  console.log(`clips.bin: ${rows.size} clips`);
}
// ---- effects that are over by themselves, as seen in the game: the name (4 bytes) ----
function bursts() {
  const seen = path.join(from, 'effects-seen.json'), out = path.join(to, 'bursts.bin');
  if (!fs.existsSync(seen) || newer(out, seen)) return;
  const rows = Object.entries(JSON.parse(fs.readFileSync(seen, 'utf8')).effects).filter(([, e]) => e.kind === 'burst').map(([name]) => ({ key: joaat(name.split('/').at(-1)) }));
  put(out, rows, 4, (b, at, r) => { b.writeUInt32LE(r.key, at); });
  console.log(`bursts.bin: ${rows.length} effects`);
}
export async function simData() {
  fs.mkdirSync(to, { recursive: true });
  const map = buildMap(to);
  if (map) console.log(`the map: ${Object.entries(map).map(([k, n]) => `${n} ${k}`).join(', ')}`);
  sizes();
  heights();
  bursts();
  await clips();
  return to;
}
if (process.argv[1] === import.meta.filename) await simData();
