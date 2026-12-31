#!/usr/bin/env node
// Reads what the knowledge base needs about the game's assets out of the installed game's archives, with vicerpf,
// into mcp/knowledge/raw/game/ (never in git: it is derived from the game). Read-only on the game folder.
//
//   node tools/data/extract-assets.mjs types       every archetype definition (.ztyp): models with their box, kind,
//                                             texture dictionary and extensions; interiors with rooms, portals
//                                             and what each portal holds (doors)
//   node tools/data/extract-assets.mjs placements  where each interior stands in the world (.zmap instances found
//                                             through vicerpf's reference index)
//   node tools/data/extract-assets.mjs rooms       what stands in each interior: its entities and the room each is in
//   node tools/data/extract-assets.mjs roomnames   room names, found by hashing candidate strings (no game files read)
//   node tools/data/extract-assets.mjs materials   per object model: the shaders and textures its drawable names
//   node tools/data/extract-assets.mjs instances   where every named model stands: each placed entity of the map files
//                                             (a whole archive converted at a time; about 15 minutes for the map)
//   node tools/data/extract-assets.mjs bones       the skeleton of every fragment (vehicles first), from its glTF
//   node tools/data/extract-assets.mjs catalogue   every ped model the game has a kit for
//   node tools/data/extract-assets.mjs effects     the names of the particle effects, per file of effects (seconds)
//   node tools/data/extract-assets.mjs uses        where people sit on, lie on and use a model (its scenario points; 3 minutes)
//   node tools/data/extract-assets.mjs shapes      what every prop looks like from its four sides, in a few numbers each: what
//                                             its front is worked out from (mcp/knowledge/fronts.mjs; about 12 minutes)
//   node tools/data/extract-assets.mjs all         all of them, in that order
// Options: --limit N (entries per stage, to sample), --workers N (parallel vicerpf processes, default 10).
//
// Every stage keeps one small file per entry it read under raw/game/cache/<stage>/, so a run that is stopped picks
// up where it was; the stage's summary file is rewritten from the cache at the end of each run.
import fs from 'node:fs';
import path from 'node:path';
import { execFile, execFileSync } from 'node:child_process';
import { openVicerpf, VICERPF, GAME, ROOT } from '../vicerpf-client.mjs';
if (!GAME) { console.error('Where are the game\'s own files? Set AUTEUR_GAME_DIR to the folder with its .rpf archives, or put "gameFiles": "<that folder>" in auteur.local.json.'); process.exit(1); }
import { parseXml, MEMBERS as M, child, items, val, nums, int, hash } from '../../mcp/knowledge/pso.mjs';
import { joaat as joaatOf } from '../../mcp/natives.mjs';
import { isMapPiece } from '../../mcp/knowledge/assets.mjs';
import { looksAt, features, bareSides } from '../../mcp/knowledge/fronts.mjs';
import { partsOf, secondPart } from '../../mcp/lang/model_surface.mjs';
import { effectNames } from '../../mcp/knowledge/effects.mjs';

const OUT = path.join(ROOT, 'mcp', 'knowledge', 'raw', 'game');
const args = process.argv.slice(2);
const opt = (k, d) => (args.includes(k) ? Number(args[args.indexOf(k) + 1]) : d);
const LIMIT = opt('--limit', Infinity), WORKERS = opt('--workers', 10);
const r3 = v => Math.round(v * 1000) / 1000;
const keyOf = p => p.replace(/[^\w.-]+/g, '_').slice(-180);

function find(pattern) {
  return execFileSync(VICERPF, ['find', GAME, pattern], { encoding: 'utf8', maxBuffer: 1 << 28 }).split(/\r?\n/).filter(Boolean);
}

// Runs work(entry, vicerpf) over entries with WORKERS vicerpf processes, caching each result as JSON.
async function pool(stage, entries, work, open = {}) {
  const dir = path.join(OUT, 'cache', stage);
  fs.mkdirSync(dir, { recursive: true });
  const unread = entries.filter(e => !fs.existsSync(path.join(dir, keyOf(e) + '.json'))), todo = unread.slice(0, LIMIT);
  console.log(`${stage}: ${entries.length} entries, ${entries.length - unread.length} already read, ${todo.length} to read`);
  let done = 0, failed = 0, i = 0;
  const t0 = Date.now();
  const worker = async () => {
    const v = openVicerpf(open);
    try {
      while (i < todo.length) {
        const e = todo[i++];
        try {
          const r = await work(e, v);
          fs.writeFileSync(path.join(dir, keyOf(e) + '.json'), JSON.stringify({ entry: e, ...r }));
        } catch (err) {
          failed++;
          fs.writeFileSync(path.join(dir, keyOf(e) + '.json'), JSON.stringify({ entry: e, error: String(err.message).slice(0, 300) }));
        }
        if (++done % 200 === 0) console.log(`  ${done}/${todo.length}, ${failed} failed, ${Math.round((Date.now() - t0) / 1000)} s`);
      }
    } finally { v.close(); }
  };
  await Promise.all(Array.from({ length: Math.min(WORKERS, todo.length) }, worker));
  console.log(`${stage}: read ${done} in ${Math.round((Date.now() - t0) / 1000)} s, ${failed} failed`);
  return fs.readdirSync(dir).map(f => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
}

// ---- archetypes and interiors ------------------------------------------------------------------------------------
const box = n => { const a = nums(n, M.bbMin), b = nums(n, M.bbMax); return a.length >= 3 && b.length >= 3 ? [a.slice(0, 3).map(r3), b.slice(0, 3).map(r3)] : null; };
// What an archetype's or an entity's extensions are: their type hashes, and how many light sources they hold (a light
// extension carries an array of light definitions, each a long list of parameters).
function extensions(n) {
  const out = [];
  for (const x of items(n, 'Extensions')) {
    const lights = x.kids.reduce((s, k) => s + (k.attrs.n && k.kids.some(i => i.kids.length > 20) ? Number(k.attrs.n) : 0), 0);
    out.push(lights ? { type: x.attrs.type, lights } : { type: x.attrs.type });
  }
  return out;
}
export function readTypes(xml) {
  const root = parseXml(xml).kids[0];
  const archetypes = [];
  for (const a of items(root, M.archetypes)) {
    const rec = { name: hash(a, 'name'), cls: int(a, M.archetypeKind), asset: int(a, M.assetType), box: box(a), r: r3(Number(val(a, M.bsRadius) ?? 0)),
      lod: Number(val(a, M.lodDist) ?? 0), txd: hash(a, M.textureDictionary), flags: int(a, 'flags') };
    const ext = extensions(a);
    if (ext.length) rec.ext = ext;
    const rooms = items(a, M.rooms);
    if (rooms.length || child(a, M.portals)) {
      const ents = items(a, M.entities);
      rec.rooms = rooms.map(r => ({ name: hash(r, 'name'), box: box(r), flags: int(r, 'flags'), portals: int(r, M.portalCount), n: items(r, M.attached).length }));
      rec.portals = items(a, M.portals).map(p => {
        const at = items(p, M.attached).map(i => Number(i.text)).filter(i => ents[i]);
        return { from: int(p, M.roomFrom), to: int(p, M.roomTo), flags: int(p, 'flags'),
          corners: items(p, M.corners).map(c => c.text.split(',').slice(0, 3).map(Number).map(r3)),
          attached: at.map(i => ({ a: hash(ents[i], M.entityArchetype), p: nums(ents[i], 'position').map(r3), q: nums(ents[i], 'rotation').map(r3) })) };
      });
      rec.entities = ents.length;
      // Entities with a light extension (lamps placed in the interior), counted for the interior as a whole.
      rec.lights = ents.reduce((s, e) => s + extensions(e).reduce((t, x) => t + (x.lights || 0), 0), 0);
    }
    archetypes.push(rec);
  }
  return { archetypes };
}

async function stageTypes() {
  const entries = find('*.ztyp');
  const all = await pool('types', entries, async (e, v) => readTypes(await v.call('convert', { path: e, max_bytes: 1e9 })));
  // Names: an archetype is named by the joaat of its model's name, and the model files carry that name, so the
  // basenames of every model entry (and of the type files) name the archetypes whose hash they share.
  const names = {};
  for (const e of [...find('*.zdr'), ...find('*.zft'), ...find('*.zdd'), ...entries]) {
    const base = e.slice(e.lastIndexOf('/') + 1).replace(/\.\w+$/, '').replace(/\+hi$/, '');
    if (/^[0-9a-f]{16}$/.test(base)) continue;  // an entry vicerpf has no name for
    names['0x' + joaatHex(base)] = base;
  }
  // Compact rows, so the file of about 1.5 million archetypes stays well under what JSON.stringify can make:
  // [name hash, class, asset type, box min x,y,z, box max x,y,z, sphere radius, lod distance, txd hash, file index,
  //  extension types joined by ',', light sources in extensions].
  const files = [], archetypes = [], interiors = {};
  let failed = 0;
  const seen = new Set();
  for (const f of all) {
    if (f.error) { failed++; continue; }
    const fi = files.push(f.entry) - 1;
    for (const a of f.archetypes) {
      if (seen.has(a.name)) continue;  // declared again by another file: the first wins (they agree in what is kept)
      seen.add(a.name);
      const b = a.box || [[0, 0, 0], [0, 0, 0]];
      archetypes.push([a.name, a.cls, a.asset, ...b[0], ...b[1], a.r, a.lod, a.txd, fi, (a.ext || []).map(x => x.type).join(','), (a.ext || []).reduce((s, x) => s + (x.lights || 0), 0)]);
      if (a.rooms) interiors[a.name] = { box: a.box, rooms: a.rooms, portals: a.portals, entities: a.entities, lights: a.lights, file: f.entry };
    }
  }
  const used = new Set(archetypes.map(a => a[0]));
  for (const p of Object.values(interiors)) for (const q of p.portals) for (const e of q.attached) used.add(e.a);
  const kept = Object.fromEntries(Object.entries(names).filter(([h]) => used.has(h)));
  fs.writeFileSync(path.join(OUT, 'names.json'), JSON.stringify({ from: 'basenames of the model and type entries vicerpf names, by joaat', names: kept }));
  fs.writeFileSync(path.join(OUT, 'types.json'), JSON.stringify({ from: 'vicerpf convert of every .ztyp', columns: ['name', 'class', 'asset', 'minX', 'minY', 'minZ', 'maxX', 'maxY', 'maxZ', 'radius', 'lodDist', 'txd', 'file', 'extensions', 'lights'], files, failed, archetypes, interiors }));
  console.log(`types.json: ${archetypes.length} archetypes (${Object.keys(kept).length} named), ${Object.keys(interiors).length} interiors, ${failed} files failed`);
}
const joaatHex = s => (joaatOf(s) >>> 0).toString(16).toUpperCase().padStart(8, '0');

// ---- where interiors stand ---------------------------------------------------------------------------------------
// The game places each interior from a map file of its own, named <area>_interior_<interior>_milo_<n>.zmap (the
// _lodlights ones hold only distant lights). Such a file holds the interior instance and the few entities around
// its entrance. Every entity is kept: the instance (its archetype is an interior of types.json) and its neighbours.
export function readMap(xml) {
  const root = parseXml(xml).kids[0];
  return { entities: items(root, M.entities).map(e => ({ t: e.attrs.type, a: hash(e, M.entityArchetype), p: nums(e, 'position').map(r3), q: nums(e, 'rotation').map(r3) })) };
}
async function stagePlacements() {
  const entries = find('*milo_*.zmap').filter(e => !/lodlights\.zmap$/.test(e));
  const all = await pool('placements', entries, async (e, v) => readMap(await v.call('convert', { path: e, max_bytes: 1e9 })));
  const types = JSON.parse(fs.readFileSync(path.join(OUT, 'types.json'), 'utf8'));
  const placements = {}, around = {};
  let failed = 0;
  for (const f of all) {
    if (f.error) { failed++; continue; }
    const inst = f.entities.filter(e => types.interiors[e.a]);
    for (const e of inst) (placements[e.a] ??= []).push({ pos: e.p, rot: e.q, map: f.entry });
    if (inst.length) around[inst[0].a] = (around[inst[0].a] || []).concat(f.entities.filter(e => !types.interiors[e.a]).map(e => ({ a: e.a, p: e.p })));
  }
  fs.writeFileSync(path.join(OUT, 'placements.json'), JSON.stringify({ from: 'vicerpf convert of every *_milo_*.zmap', files: all.length, failed, placements, around }));
  console.log(`placements.json: ${Object.keys(placements).length} interiors placed, from ${all.length} map files, ${failed} failed`);
}

// ---- what stands inside interiors --------------------------------------------------------------------------------
// An interior's archetype lists its own entities (positions relative to the interior's origin) and, per room, the
// indices of the entities in it. The types stage only counted them; this stage keeps them, so a model inside an
// interior (the scanners of the airport's checkpoint) can be found in the world and a room gets a centre and contents.
export function readInteriorEntities(xml) {
  const root = parseXml(xml).kids[0];
  const out = {};
  for (const a of items(root, M.archetypes)) {
    const rooms = items(a, M.rooms);
    if (!rooms.length) continue;
    out[hash(a, 'name')] = {
      entities: items(a, M.entities).map(e => [hash(e, M.entityArchetype), ...nums(e, 'position').map(r3), ...nums(e, 'rotation').map(r3)]),
      rooms: rooms.map(r => items(r, M.attached).map(i => Number(i.text))),
    };
  }
  return { interiors: out };
}
async function stageRooms() {
  const types = JSON.parse(fs.readFileSync(path.join(OUT, 'types.json'), 'utf8'));
  const entries = [...new Set(Object.values(types.interiors).map(i => i.file))];
  const all = await pool('rooms', entries, async (e, v) => readInteriorEntities(await v.call('convert', { path: e, max_bytes: 1e9 })));
  const interiors = {};
  for (const f of all) if (!f.error) Object.assign(interiors, f.interiors);
  fs.writeFileSync(path.join(OUT, 'interior-entities.json'), JSON.stringify({ from: 'vicerpf convert of the .ztyp files that hold interiors', columns: ['archetype', 'x', 'y', 'z', 'qx', 'qy', 'qz', 'qw'], interiors }));
  console.log(`interior-entities.json: ${Object.keys(interiors).length} interiors, ${Object.values(interiors).reduce((s, i) => s + i.entities.length, 0)} entities`);
}

// ---- what rooms are called --------------------------------------------------------------------------------------
// A room's name is kept only as its joaat. Names are found by hashing candidates and keeping those whose hash a room
// has: the strings and identifiers of the decompiled scripts, the words of every model name, a list of room words,
// then pairs and triples of the words that named rooms so far use, with numbers (rooms are called room_lobby_02,
// gf_elevator_lobby, of_3). A name found so is the name the game's files were made with, not a guess.
const ROOM_WORDS = 'room rm main back front upper lower top bottom ground first second floor level gf ff basement mezzanine balcony terrace entry exit north south east west left right inner outer security checkpoint check gate departures arrivals baggage claim customs immigration tsa concourse lounge waiting boarding ticketing checkin control tower shop store bar club vip booth counter cell cells jail locker lockers shower wc restroom mens womens ladies kitchen pantry garage cellar attic loft study den porch patio pool gym spa sauna server plant boiler electrical janitor loading bay dock stock stockroom backroom manager break conference meeting boardroom interview interrogation holding evidence armory chapel church ward surgery pharmacy clinic theatre cinema stage dressing utility ensuite master guest dining sitting tv games safe stair stairs lift escalator hall hallway corridor passage tunnel shaft vent roof rooftop atrium lobby reception office offices warehouse workshop shed motel hotel bed bedroom bath bathroom toilet toilets laundry storage storeroom closet interior shell exterior outside inside link apt apartment suite penthouse trailer container cabin deck scanner screening luggage foodcourt diner restaurant cafe bakery deli liquor gun ammu range pawn jewelry bank vault teller barber salon tattoo clothes changing arcade bowling strip dj dance backstage police station fire hospital morgue lab factory hangar airport terminal'.split(' ');
async function stageRoomNames() {
  const types = JSON.parse(fs.readFileSync(path.join(OUT, 'types.json'), 'utf8'));
  const names = Object.values(JSON.parse(fs.readFileSync(path.join(OUT, 'names.json'), 'utf8')).names);
  const want = new Set();
  for (const i of Object.values(types.interiors)) for (const r of i.rooms) if (/^0x/.test(r.name)) want.add(r.name);
  const found = new Map();
  const tryS = (s, how) => { const h = '0x' + joaatHex(s); if (want.has(h) && !found.has(h)) found.set(h, [s, how]); };
  const words = new Set(ROOM_WORDS);
  const scripts = path.join(ROOT, 'mcp', 'knowledge', 'data', fs.readdirSync(path.join(ROOT, 'mcp', 'knowledge', 'data')).find(d => d.startsWith('scripts-')) || 'none');
  if (fs.existsSync(scripts)) for (const f of fs.readdirSync(scripts)) {
    const src = fs.readFileSync(path.join(scripts, f), 'utf8');
    for (const m of src.matchAll(/"([^"\\]{1,64})"/g)) { tryS(m[1], 'script string'); tryS(m[1].toLowerCase(), 'script string'); }
    for (const m of src.matchAll(/[A-Za-z_][A-Za-z0-9_]{2,40}/g)) words.add(m[0].toLowerCase());
  }
  for (const v of names) { tryS(v, 'model name'); for (const w of v.split('_')) words.add(w); }
  for (const w of words) if (w.length <= 24) tryS(w, 'word');
  const SUF = ['', '_a', '_b', 'a', 'b'];
  for (let k = 0; k <= 16; k++) SUF.push(String(k), '_' + k, '_0' + k, '0' + k, '_' + k + 'a', '_' + k + 'b', k + 'a', k + 'b');
  for (const w of words) if (/^[a-z]{1,14}$/.test(w)) for (const x of SUF) tryS(w + x, 'word and number');
  const used = () => { const c = new Map(); for (const [n] of found.values()) for (const w of n.toLowerCase().split('_')) if (/^[a-z]+\d*$/.test(w)) c.set(w, (c.get(w) || 0) + 1); return [...c].sort((a, b) => b[1] - a[1]).map(x => x[0]); };
  const pairs = [...new Set([...ROOM_WORDS, ...used()])];
  for (const a of pairs) for (const b of pairs) { tryS(a + b, 'pair'); for (const x of ['', '_1', '_01', '1', '_2', '2']) tryS(a + '_' + b + x, 'pair'); }
  const top = used().slice(0, 220);
  for (const a of top) for (const b of top) {
    for (const c of top) tryS(a + '_' + b + '_' + c, 'triple');
    for (let k = 0; k < 10; k++) { tryS(a + '_' + b + '_0' + k, 'pair and number'); tryS(a + '_' + b + k, 'pair and number'); tryS(a + k + '_' + b, 'pair and number'); tryS(a + '_' + k + '_' + b, 'pair and number'); }
  }
  fs.writeFileSync(path.join(OUT, 'room-names.json'), JSON.stringify({ from: 'joaat of candidate strings (tools/data/extract-assets.mjs roomnames)', names: Object.fromEntries(found) }));
  console.log(`room-names.json: ${found.size} of ${want.size} room name hashes resolved`);
}

// ---- skeletons ---------------------------------------------------------------------------------------------------
// A fragment (.zft: vehicles and props that break, bend or move) carries a skeleton. vicerpf writes the model as
// glTF, whose nodes under <model>_skeleton are its bones with their parents and local transforms. Each bone is kept as
// [name, parent index, x, y, z]: its position in the model's own space, composed from the root, turned from glTF's
// Y-up axes into the game's (x right, y forward, z up: game = (x, -z, y), which puts a crane's front wheels at +y).
const qmul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const qrot = (q, v) => { const [x, y, z, w] = q, ix = w * v[0] + y * v[2] - z * v[1], iy = w * v[1] + z * v[0] - x * v[2], iz = w * v[2] + x * v[1] - y * v[0], iw = -x * v[0] - y * v[1] - z * v[2]; return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x]; };
export function bonesOfGlb(buf) {
  const j = JSON.parse(buf.subarray(20, 20 + buf.readUInt32LE(12)).toString());
  const root = j.nodes.findIndex(n => /_skeleton$/.test(n.name || ''));
  if (root < 0) return null;
  const out = [];
  const walk = (i, parent, pos, rot, scale) => {
    const n = j.nodes[i], t = n.translation || [0, 0, 0], r = n.rotation || [0, 0, 0, 1], s = n.scale || [1, 1, 1];
    const p = qrot(rot, t.map((v, k) => v * scale[k])).map((v, k) => v + pos[k]);
    const q = qmul(rot, r), sc = scale.map((v, k) => v * s[k]);
    let me = parent;
    if (i !== root) { me = out.push([n.name, parent, r3(p[0]), r3(-p[2]), r3(p[1])]) - 1; }
    for (const c of n.children || []) walk(c, me, p, q, sc);
  };
  walk(root, -1, [0, 0, 0], [0, 0, 0, 1], [1, 1, 1]);
  return out;
}
async function stageBones() {
  // The fragments the materials stage read: vehicles first, then props at least 2 m across (cranes, gates, barriers,
  // doors). Smaller ones (7,000 cans, boxes and bottles under 1 m) take an hour more and are left out.
  const types = JSON.parse(fs.readFileSync(path.join(OUT, 'types.json'), 'utf8'));
  const C = Object.fromEntries(types.columns.map((c, i) => [c, i]));
  const size = new Map(types.archetypes.map(a => [a[C.name], Math.max(a[C.maxX] - a[C.minX], a[C.maxY] - a[C.minY], a[C.maxZ] - a[C.minZ])]));
  const big = (e, n) => /\/vehicles\//.test(e) || !size.has('0x' + joaatHex(n)) || size.get('0x' + joaatHex(n)) >= 2;
  const mats = JSON.parse(fs.readFileSync(path.join(OUT, 'materials.json'), 'utf8')).models;
  const base = e => e.slice(e.lastIndexOf('/') + 1).replace(/\.zft$/, '').toLowerCase();
  const seen = new Set();
  const entries = find('*.zft').filter(e => mats[base(e)]?.kind === 'fragment' && big(e, base(e)) && !seen.has(base(e)) && seen.add(base(e)))
    .sort((a, b) => /\/vehicles\//.test(b) - /\/vehicles\//.test(a));
  const tmp = path.join(ROOT, 'build', 'scratch', 'extract-assets', 'bones');
  fs.mkdirSync(tmp, { recursive: true });
  const v = { n: 0 };
  const all = await pool('bones', entries, async (e, vr) => {
    const sub = 'b' + (v.n++);
    await vr.call('convert', { path: e, out: sub });
    const dir = path.join(tmp, sub);
    const glb = fs.readdirSync(dir, { recursive: true }).map(String).find(f => f.endsWith('.glb'));
    try { return { model: base(e), bones: glb ? bonesOfGlb(fs.readFileSync(path.join(dir, glb))) : null }; }
    finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }, { out: tmp });
  const bones = {};
  for (const f of all) if (f.bones && f.bones.length) bones[f.model] = f.bones;
  fs.writeFileSync(path.join(OUT, 'bones.json'), JSON.stringify({ from: 'vicerpf glTF of each fragment: the nodes under its skeleton', columns: ['name', 'parent', 'x', 'y', 'z'], bones }));
  console.log(`bones.json: ${Object.keys(bones).length} models with a skeleton, of ${all.length} read`);
}

// ---- what models are made of ---------------------------------------------------------------------------------------
// For each wanted model (every prop of vi-data's objects.json, every named map piece at least 6 m tall, every
// vehicle): the texture slots and parameters of each shader (shaders.mjs reads the blocks), and for a fragment the
// names of its parts. Archives are extracted whole into a scratch folder, read and deleted, a few at a time.
const execFileP = (file, argv) => new Promise((resolve, reject) => execFile(file, argv, { maxBuffer: 1 << 26 }, (e, out, err) => (e ? reject(Error(String(err || e.message).slice(0, 300))) : resolve(out))));
function wantedModels() {
  const want = new Set();
  const kb = path.join(ROOT, 'mcp', 'knowledge');
  try { for (const o of JSON.parse(fs.readFileSync(path.join(kb, 'raw', 'vi-data', 'objects.json'), 'utf8')).objects) want.add(o.name.toLowerCase()); } catch {}
  try { for (const v of JSON.parse(fs.readFileSync(path.join(kb, 'raw', 'vi-data', 'vehicles.json'), 'utf8')).vehicles) want.add(String(v.name).toLowerCase()); } catch {}
  const T = JSON.parse(fs.readFileSync(path.join(OUT, 'types.json'), 'utf8')), N = JSON.parse(fs.readFileSync(path.join(OUT, 'names.json'), 'utf8')).names;
  for (const a of T.archetypes) {
    const n = N[a[0]];
    if (n && isMapPiece(n, T.files[a[12]]) && a[8] - a[5] >= 6) want.add(n.toLowerCase());
  }
  return want;
}
// Printable runs of a fragment that look like part or bone names (glass_01, door_dside_f, wheel_lf): words with an
// underscore or a digit, without the model's own name and the skeleton's fixed names (Dummy_, Mover_, Root_ ...).
function partNames(buf, model) {
  const seen = new Set();
  for (const raw of buf.toString('latin1').match(/[A-Za-z][A-Za-z0-9_]{3,40}/g) || []) {
    const s = raw.toLowerCase();
    if (!/[_\d]/.test(s) || s.includes(model) || /(\d)\1\1/.test(s) || /^(skel|atem|rsbone|dummy|mover|root|main|prop_|prefab|one_|ain_|oot_)/.test(s) || s.endsWith('.#ft')) continue;
    seen.add(s.replace(/_+$/, ''));
  }
  return [...seen].filter(Boolean).slice(0, 40);
}
async function stageMaterials() {
  const { shaderBlocks } = await import('../../mcp/knowledge/shaders.mjs');
  const want = wantedModels();
  const byArchive = new Map();
  for (const e of [...find('*.zft'), ...find('*.zdr')]) {
    const base = e.slice(e.lastIndexOf('/') + 1).replace(/\.\w+$/, '').toLowerCase();
    // Vehicles: the _hi fragment is the full-detail model of a vehicle.
    const model = base.endsWith('_hi') && want.has(base.slice(0, -3)) ? base.slice(0, -3) : base;
    // A vehicle is read from its _hi fragment only; its lower levels of detail and bolt-on parts are not the model.
    if (!want.has(model) || (/\/vehicles\//.test(e) && !base.endsWith('_hi'))) continue;
    const arc = e.slice(0, e.lastIndexOf('/'));
    (byArchive.get(arc) || byArchive.set(arc, []).get(arc)).push({ entry: e, model });
  }
  console.log(`materials: ${want.size} models wanted, ${[...byArchive.values()].reduce((s, l) => s + l.length, 0)} model files in ${byArchive.size} archives`);
  const dir = path.join(OUT, 'cache', 'materials');
  fs.mkdirSync(dir, { recursive: true });
  const scratch = path.join(ROOT, 'build', 'scratch', 'extract-assets');
  const todo = [...byArchive.keys()].filter(a => !fs.existsSync(path.join(dir, keyOf(a) + '.json'))).slice(0, LIMIT);
  console.log(`materials: ${fs.readdirSync(dir).length} archives already read, ${todo.length} to read now`);
  let i = 0, done = 0;
  const t0 = Date.now();
  const worker = async () => {
    while (i < todo.length) {
      const arc = todo[i++], tmp = path.join(scratch, keyOf(arc));
      const models = {};
      let error;
      try {
        fs.rmSync(tmp, { recursive: true, force: true });
        // Only the model entries: a map archive also holds collision, textures and LODs that are not read here.
        for (const p of ['*.zft', '*.zdr']) await execFileP(VICERPF, ['extract', path.join(GAME, arc), '-o', tmp, '-p', p]);
        for (const { entry, model } of byArchive.get(arc)) {
          const file = path.join(tmp, ...entry.split('/'));
          if (!fs.existsSync(file)) continue;
          const buf = fs.readFileSync(file);
          const blocks = shaderBlocks(buf);
          const rec = { file: entry, kind: entry.endsWith('.zft') ? 'fragment' : 'drawable', bytes: buf.length, shaders: blocks };
          if (rec.kind === 'fragment') rec.parts = partNames(buf, model);
          models[model] = rec;
        }
      } catch (e) { error = e.message; }
      fs.rmSync(tmp, { recursive: true, force: true });
      fs.writeFileSync(path.join(dir, keyOf(arc) + '.json'), JSON.stringify({ archive: arc, models, ...(error ? { error } : {}) }));
      if (++done % 25 === 0) console.log(`  ${done}/${todo.length} archives, ${Math.round((Date.now() - t0) / 1000)} s`);
    }
  };
  await Promise.all(Array.from({ length: Math.min(WORKERS, todo.length) }, worker));
  const models = {};
  let failed = 0;
  for (const f of fs.readdirSync(dir)) {
    const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    if (j.error) failed++;
    // Kept per shader: its texture slots and how many parameters it has. The parameters' names are the same for
    // every shader with these slots, so they are left in the cache, not in the summary.
    for (const [k, m] of Object.entries(j.models)) models[k] = { ...m, shaders: m.shaders.map(x => ({ t: x.textures ?? x.t, n: x.params ? x.params.length : x.n })) };
  }
  fs.writeFileSync(path.join(OUT, 'materials.json'), JSON.stringify({ from: 'vicerpf extract of the archives holding the models; shader parameter blocks read by mcp/knowledge/shaders.mjs', wanted: want.size, archives: byArchive.size, read: fs.readdirSync(dir).length, failed, models }));
  console.log(`materials.json: ${Object.keys(models).length} models of ${want.size} wanted, ${fs.readdirSync(dir).length}/${byArchive.size} archives read, ${failed} failed`);
}

// ---- where every model stands ---------------------------------------------------------------------------------
// Every map file (.zmap, about 166,000 in some 316 archives) is converted a whole archive at a time (vicerpf converts
// an archive's entries in parallel, about 100 a second, where one entry at a time costs over a second) and scanned for
// its entities: an archetype hash, a position, a rotation (quaternion) and a scale (two members whose values are 1 on
// nearly every entity and 0.5 to 1.2 on a few: read as scale XY and Z). A batch entity (instanced props, grass, kerbs)
// holds a 3x4 matrix per instance instead: its 4th column is the position, the norm of a row the scale. Only entities
// whose archetype has a name are kept. The archives of the most asked-for areas go first.
const ENTITY_START = /<Item type="(_0x[0-9A-F]{8})">\s*<ID hex="1">/g;
const num3 = s => s.split(',').map(Number);
export function scanEntities(xml, keep) {
  const out = [];
  const starts = [...xml.matchAll(ENTITY_START)].map(m => m.index);
  for (let i = 0; i < starts.length; i++) {
    // An entity's extensions (lights, particle effects) come before its own position and hold positions of their
    // own: they are cut out first, or a light's offset is read as where the entity stands.
    const c = xml.slice(starts[i], starts[i + 1] ?? xml.length).replace(/<Extensions[\s\S]*?<\/Extensions>/g, '');
    const a = /<_0xA023A02C>(0x[0-9A-F]{8})</.exec(c);
    if (!a || !keep(a[1])) continue;
    const rows = [...c.matchAll(/<_0x7EE6CC43 n="3">\s*<Item>([^<]*)<\/Item>\s*<Item>([^<]*)<\/Item>\s*<Item>([^<]*)<\/Item>/g)];
    if (rows.length) {
      for (const r of rows) {
        const [r0, r1, r2] = [num3(r[1]), num3(r[2]), num3(r[3])];
        const sxy = Math.hypot(r0[0], r0[1], r0[2]), sz = Math.hypot(r2[0], r2[1], r2[2]);
        out.push([a[1], r0[3], r1[3], r2[3], Math.round(Math.atan2(r0[1], r0[0]) * 180 / Math.PI), sxy, sz, 1]);
      }
      continue;
    }
    const p = /<position>([^<]*)</.exec(c), q = /<rotation>([^<]*)</.exec(c);
    if (!p) continue;
    const [x, y, z] = num3(p[1]);
    const [qx, qy, qz, qw] = q ? num3(q[1]) : [0, 0, 0, 1];
    // The heading as stored, which is the inverse for a map entity: mcp/knowledge/instances.mjs turns it round.
    const heading = Math.round(Math.atan2(2 * (qw * qz + qx * qy), 1 - 2 * (qy * qy + qz * qz)) * 180 / Math.PI);
    const sxy = Number((/<_0x9CA32637>([^<]*)</.exec(c) || [])[1]), sz = Number((/<_0x10FB7C42>([^<]*)</.exec(c) || [])[1]);
    out.push([a[1], x, y, z, heading, sxy > 0 ? sxy : 1, sz > 0 ? sz : 1, 0]);
  }
  return out;
}
const PRIORITY = ['/city/airport/', '/city/downtown_', '/tr_kyl/', '/city/brickell', '/city/virginia_keys', '/city/', '/tr_tropics/'];
// Occluder, slod and terrain (vegetation scatter) archives place no named building or prop worth a position.
const SKIP_ARCHIVE = /occl|_slod|\/terrain\/|lodlight/;
async function stageInstances() {
  const N = JSON.parse(fs.readFileSync(path.join(OUT, 'names.json'), 'utf8')).names;
  const named = new Set(Object.keys(N));
  const archives = [...new Set(find('*.zmap').map(e => e.slice(0, e.lastIndexOf('/'))))].filter(a => !SKIP_ARCHIVE.test(a))
    .sort((a, b) => { const p = x => { const i = PRIORITY.findIndex(k => x.includes(k)); return i < 0 ? 99 : i; }; return p(a) - p(b); });
  const dir = path.join(OUT, 'cache', 'instances');
  fs.mkdirSync(dir, { recursive: true });
  const todo = archives.filter(a => !fs.existsSync(path.join(dir, keyOf(a) + '.json'))).slice(0, LIMIT);
  console.log(`instances: ${archives.length} archives with map files, ${fs.readdirSync(dir).length} already read, ${todo.length} to read now`);
  const scratch = path.join(ROOT, 'build', 'scratch', 'extract-assets');
  let i = 0, done = 0;
  const t0 = Date.now();
  const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  const worker = async () => {
    while (i < todo.length) {
      const arc = todo[i++], tmp = path.join(scratch, 'i_' + keyOf(arc));
      const rows = [];
      let error, files = 0;
      try {
        fs.rmSync(tmp, { recursive: true, force: true });
        await execFileP(VICERPF, ['convert', path.join(GAME, arc), '-o', tmp]);
        for (const file of walk(tmp)) {
          if (!file.endsWith('.zmap.xml')) continue;
          files++;
          for (const r of scanEntities(fs.readFileSync(file, 'utf8'), h => named.has(h))) rows.push(r);
        }
      } catch (e) { error = e.message; }
      fs.rmSync(tmp, { recursive: true, force: true });
      // Compact: archetype hashes once, then per instance [hash index, x, y, z (cm), heading, scale XY, scale Z (per mille), batch].
      const hashes = [...new Set(rows.map(r => r[0]))], ix = new Map(hashes.map((h, k) => [h, k]));
      const flat = rows.flatMap(r => [ix.get(r[0]), Math.round(r[1] * 100), Math.round(r[2] * 100), Math.round(r[3] * 100), r[4], Math.round(r[5] * 1000), Math.round(r[6] * 1000), r[7]]);
      // A failed archive is not cached, so the next run reads it again.
      if (!error) fs.writeFileSync(path.join(dir, keyOf(arc) + '.json'), JSON.stringify({ archive: arc, files, hashes, rows: flat }));
      done++;
      console.log(`  ${done}/${todo.length} ${arc.split('/').slice(-2).join('/')}: ${files} map files, ${rows.length} instances, ${Math.round((Date.now() - t0) / 1000)} s${error ? ' ERROR ' + error : ''}`);
    }
  };
  await Promise.all(Array.from({ length: Math.min(WORKERS, todo.length) }, worker));
  const read = fs.readdirSync(dir).length;
  console.log(`instances: ${read} of ${archives.length} archives read; the knowledge build indexes what is there`);
  fs.writeFileSync(path.join(OUT, 'instances-status.json'), JSON.stringify({ archives: archives.length, read, remaining: archives.filter(a => !fs.existsSync(path.join(dir, keyOf(a) + '.json'))) }));
}

// ---- the game's own catalogues ------------------------------------------------------------------------------------
// Every ped the game has a kit for, by model name (vicerpf 0.8.0 and later): the community lists hold fewer than half.
async function stageCatalogue() {
  const tmp = path.join(OUT, 'cache', 'catalogue');
  fs.mkdirSync(tmp, { recursive: true });
  console.log(execFileSync(VICERPF, ['catalog', 'export', GAME, '-o', tmp], { encoding: 'utf8', maxBuffer: 1 << 26 }).trim());
  const peds = JSON.parse(fs.readFileSync(path.join(tmp, 'ped.json'), 'utf8'));
  fs.writeFileSync(path.join(OUT, 'catalogue.json'), JSON.stringify({ from: 'vicerpf catalog export: the kit files of packs.rpf', peds: peds.filter(p => p.id).map(p => p.id).sort(), unnamed: peds.filter(p => !p.id).map(p => p.key).sort() }));
  console.log(`catalogue.json: ${peds.length} ped models, ${peds.filter(p => !p.id).length} without a known name`);
}

// ---- particle effects --------------------------------------------------------------------------------------------
async function stageEffects() {
  const tmp = path.join(OUT, 'cache', 'effects'), exe = fs.readdirSync(GAME).find(f => /^(game_.*master|GTA6?.*)\.exe$/i.test(f));
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp, { recursive: true });
  const run = a => execFileSync(VICERPF, a, { encoding: 'utf8', maxBuffer: 1 << 26 });
  run(['extract', path.join(GAME, 'data.rpf'), '-p', '*fxlists*', '-o', tmp]);
  const files = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? files(path.join(d, e.name)) : [path.join(d, e.name)]));
  const assets = {};
  for (const f of files(tmp).filter(f => f.endsWith('.rpf'))) run(['extract', f, ...(exe ? ['--exe', path.join(GAME, exe)] : []), '-o', path.join(tmp, 'lists')]);
  for (const f of files(tmp).filter(f => f.endsWith('.zpt'))) { const l = effectNames(fs.readFileSync(f)); if (l.length) assets[path.basename(f, '.zpt')] = l; }
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.writeFileSync(path.join(OUT, 'effects.json'), JSON.stringify({ from: 'data.rpf: data/effects/ptfx/fxlists.rpf', assets }));
  console.log(`effects.json: ${Object.values(assets).reduce((n, l) => n + l.length, 0)} effects in ${Object.keys(assets).length} files`);
}

// ---- which way things face ------------------------------------------------------------------------------------------
// The scenario points a model carries itself, in its own frame: [scenario, x, y, z, heading in degrees].
export function usesOf(xml) {
  const out = {}, re = /<Extensions n="\d+">([\s\S]*?)<\/Extensions>/g; let m;
  while ((m = re.exec(xml))) {
    if (!m[1].includes('_0x12B53255')) continue;
    // Whose they are: the archetype named last before them. Points of an entity in an interior are that entity's.
    const before = xml.slice(Math.max(0, m.index - 4000), m.index), type = before.lastIndexOf('<_0x66D9CB52>');
    if (type < 0 || before.lastIndexOf('<_0xA023A02C>') > type) continue;
    const who = />([^<]+)</.exec(before.slice(type))[1].toLowerCase();
    out[who] ??= [...m[1].matchAll(/<_0x0B675857>([^<]+)<[\s\S]*?<_0xEF33AEF9>([^<]+)</g)].map(q => { const v = q[2].split(',').map(Number); return [q[1], ...v.slice(0, 3).map(r3), (Math.round(v[3] * 180 / Math.PI) % 360 + 360) % 360]; });
  }
  return out;
}
async function stageUses() {
  const T = JSON.parse(fs.readFileSync(path.join(OUT, 'types.json'), 'utf8')), names = JSON.parse(fs.readFileSync(path.join(OUT, 'names.json'), 'utf8')).names;
  const entries = [...new Set(T.archetypes.filter(a => String(a[13]).includes('_0xD1CDA668')).map(a => T.files[a[12]]))];
  const all = await pool('uses', entries, async (e, v) => ({ uses: usesOf(await v.call('convert', { path: e, max_bytes: 1e9 })) }));
  let known = {}; try { known = Object.fromEntries(JSON.parse(fs.readFileSync(path.join(ROOT, 'mcp', 'knowledge', 'raw', 'vi-data', 'scenarios.json'), 'utf8')).scenarios.map(s => [s.hash, s.name])); } catch {}
  const models = {};
  for (const f of all) for (const [who, l] of Object.entries(f.uses || {})) models[(names[who] ?? who).toLowerCase()] = l.map(([what, x, y, z, deg]) => ({ what: known[what] ?? 'hash_' + String(what).replace(/^_?0x/, ''), at: [x, y, z], deg }));
  fs.writeFileSync(path.join(OUT, 'uses.json'), JSON.stringify({ from: 'the scenario points in the archetypes of the .ztyp files', models }));
  console.log(`uses.json: ${Object.keys(models).length} models people use`);
}
const FAR = /_(hi|s?lod\d?|slod\d?)$/, NO_PROP = /\/(batchslod|vfx|secmotion_hair|code|animation)\//;
async function stageShapes() {
  const by = new Map();
  for (const f of [...find('*.zdr'), ...find('*.zft')]) if (/\/props\//.test(f) && !NO_PROP.test(f)) { const a = f.slice(0, f.lastIndexOf('/')); (by.get(a) ?? by.set(a, []).get(a)).push(f); }
  const entries = [...by.keys()].sort((a, b) => by.get(b).length - by.get(a).length);
  // Four at a time at most: an archive is taken out whole, and the biggest holds gigabytes.
  const scratch = path.join(ROOT, 'build', 'scratch', 'extract-assets', 'shapes'), dir = path.join(OUT, 'cache', 'shapes');
  fs.mkdirSync(dir, { recursive: true });
  const todo = entries.filter(e => !fs.existsSync(path.join(dir, keyOf(e) + '.json'))).slice(0, LIMIT); let i = 0;
  console.log(`shapes: ${entries.length} archives, ${todo.length} to read`);
  await Promise.all(Array.from({ length: Math.min(4, WORKERS, todo.length) }, async () => {
    while (i < todo.length) {
      const arc = todo[i++], tmp = path.join(scratch, keyOf(arc)), rows = []; let bad = 0;
      try {
        for (const kind of ['.zdr', '.zft']) if (by.get(arc).some(f => f.endsWith(kind))) await execFileP(VICERPF, ['extract', path.join(GAME, arc), '-o', tmp, '-p', '*' + kind]);
        for (const f of by.get(arc)) {
          const name = f.slice(f.lastIndexOf('/') + 1, -4).toLowerCase(); if (FAR.test(name)) continue;
          try {
            const body = fs.readFileSync(path.join(tmp, f)), virt = secondPart(body), look = looksAt(body, virt), parts = look ? partsOf(body, virt).filter(p => p.parent >= 0) : [], x = look && features(look, parts);
            // What lies flat has a look from above only, and no numbers for its sides.
            if (look && !x) rows.push([name, f.split('/props/')[1].split('/')[0], null, null, [], []]);
            if (x) rows.push([name, f.split('/props/')[1].split('/')[0], x.sides.map(s => s.map(v => Math.round(v * 1e4) / 1e4)), x.whole.map(v => Math.round(v * 1e4) / 1e4), bareSides(look), [...new Set(parts.map(p => p.name.toLowerCase()))].slice(0, 80)]);
          } catch { bad++; }
        }
        fs.writeFileSync(path.join(dir, keyOf(arc) + '.json'), JSON.stringify({ archive: arc, bad, rows }));
      } catch (e) { console.log(`  ${arc}: ${e.message}`); }  // not kept, so the next run reads it again
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }));
  const models = new Map(); for (const f of fs.readdirSync(dir)) for (const r of JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).rows) if (!models.has(r[0])) models.set(r[0], r);
  fs.writeFileSync(path.join(OUT, 'shapes.json'), JSON.stringify({ from: 'the drawables of every prop, looked at from its four sides', models: [...models.values()] }));
  console.log(`shapes.json: ${models.size} props`);
}

const stages = { types: stageTypes, placements: stagePlacements, rooms: stageRooms, roomnames: stageRoomNames, materials: stageMaterials, instances: stageInstances, bones: stageBones, catalogue: stageCatalogue, effects: stageEffects, uses: stageUses, shapes: stageShapes };
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) await main();
async function main() {
const which = args.find(a => !a.startsWith('--') && !/^\d+$/.test(a)) || 'all';
fs.mkdirSync(OUT, { recursive: true });
for (const s of which === 'all' ? Object.keys(stages) : [which]) {
  if (!stages[s]) { console.error('unknown stage ' + s + '; one of ' + Object.keys(stages).join(', ') + ', all'); process.exit(2); }
  await stages[s]();
}
}
