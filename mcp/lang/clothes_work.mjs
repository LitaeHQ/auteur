// The heavy half of clothes that sit right: reading shapes from the game's files, looking for what shows through, working out
// how far a garment has to go in, and writing its copy. An outfit takes a second or more, so it runs beside the server in a
// thread of its own (clothes_fit.mjs asks); nothing in here touches the game.
import fs from 'node:fs';
import path from 'node:path';
import v8 from 'node:v8';
import { parentPort, workerData } from 'node:worker_threads';
import { openShapes, inverse, stand, showing, unpose } from './clothes_mesh.mjs';
import { movePoints, still, writePieces } from './clothes_pack.mjs';
import { pieceOf, drawnOf } from './clothes_kit.mjs';
import { LINES, linesOf, limbsOf, lined, untangle, moverOf } from './clothes_push.mjs';
import { POSES, bent, carried } from './clothes_pose.mjs';
import { categoryOf, layerOf, seenOver, lies, hangs, slim, MARKS } from '../knowledge/clothes_layers.mjs';

export const BASE = 0x44E21C90;  // joaat("base"): the state a piece has when nothing asks for another
export const ENOUGH = 5;         // cm2 seen from one side: less than a thumbnail is no fault anybody sees
export const FIRST = ['made', 'stand'], THEN = ['left', 'right', 'sit', 'hands'], AGAIN = ['stand', 'left', 'right'];
const AHEAD = [...FIRST, ...THEN], ROUGH = { px: 0.006, each: 4, passes: 2 };  // poses worked out are near the real ones, no more
const BODY = [...LINES.flat(), ...MARKS.map(m => m.hash)], NECK = MARKS.find(m => m.name === 'neck').hash;
export const hex = h => '0x' + (h >>> 0).toString(16).toUpperCase().padStart(8, '0');

// The files have y up, a person z.
const zUp = v => { const o = new Float32Array(v.length); for (let i = 0; i < v.length; i += 3) { o[i] = v[i]; o[i + 1] = -v[i + 2]; o[i + 2] = v[i + 1]; } return o; };
const asMade = shape => stand(shape, new Map(shape.bones.map((h, i) => [h, inverse(shape.back.subarray(i * 16, i * 16 + 16))]).filter(([, m]) => m.every(Number.isFinite)))).map(p => ({ ...p, points: zUp(p.points), normals: zUp(p.normals) }));
const movedBy = (shape, d) => ({ ...shape, parts: shape.parts.map((p, k) => ({ ...p, points: p.points.map((v, i) => v + d[k][i]) })) });
const plus = (a, b) => !a ? b : !b ? a : a.map((d, k) => d.map((v, i) => v + b[k][i]));
// No point of a garment goes farther than this in all, however many poses ask for a little more.
const MOST = 0.045;  // m; a strap lifted farther than this floats beside the shoulder
const within = (d, most) => d.map(v => { const o = Float32Array.from(v); for (let i = 0; i < o.length; i += 3) { const l = Math.hypot(o[i], o[i + 1], o[i + 2]); if (l > most) for (let c = 0; c < 3; c++) o[i + c] *= most / l; } return o; });
const farther = (a, b) => a.map((d, k) => d.map((v, i) => { const o = i - i % 3, x = b[k]; return Math.hypot(d[o], d[o + 1], d[o + 2]) >= Math.hypot(x[o], x[o + 1], x[o + 2]) ? v : x[i]; }));

// Two plans for the same garments made side by side: each point goes the longer way of the two.
export const together = lists => {
  const all = new Map();
  for (const m of lists.flat()) { const h = all.get(m.item); all.set(m.item, h ? { ...h, d: h.d && m.d ? farther(h.d, m.d) : h.d || m.d, under: [...new Set([...h.under, ...m.under])] } : m); }
  return [...all.values()];
};

// pieces everywhere: [{ item, category, state, shape }] as clothes.read gives them. copies: { a garment's name: which copy }.
export function workshop({ exe, game, dir, shapes = openShapes({ exe, game, dir }) }) {
  // What a copy is: how far each point went, in the file's own axes, and that its cloth hangs still.
  const notes = new Map(), noteOf = (name, n) => path.join(dir, 'given', name, n, 'moved.bin');
  const note = (name, n) => {
    if (!n) return null;
    const k = name + '|' + n;
    if (!notes.has(k)) { if (notes.size > 200) notes.delete(notes.keys().next().value); try { const v = v8.deserialize(fs.readFileSync(noteOf(name, n))); notes.set(k, Array.isArray(v) ? { by: v, still: false } : v); } catch { return null; } }
    return notes.get(k);
  };

  // The state of each piece, and the shape the game draws of it beside the others.
  const kitted = (kits, pieces) => pieces.map(p => { const at = parseInt(p.state, 16), piece = pieceOf(kits, parseInt(p.item, 16)); return { ...p, piece, kit: piece?.states.find(s => s.name === at) || piece?.states[0] || null }; });
  const wornOf = async list => (await Promise.all(list.map(async p => {
    const { shape, hidden } = drawnOf(p, list), get = key => shapes.shape(key).catch(() => null), whole = await get(p.shape), under = shape && shape !== p.kit.shape ? await get(shape) : null;
    return { ...p, file: under?.parts.length ? under : whole, whole, hidden };
  }))).filter(p => p.file?.parts.length);
  const copied = (worn, copies) => worn.map(p => { const had = note(p.file.name, copies[p.file.name]); return { ...p, still: !!had?.still, copy: had?.by || null, made: had ? movedBy(p.file, had.by) : p.file }; });
  // Where cloth that swings by itself hangs between the bones and other cloth, nobody can say where it is, and it goes through
  // what is over or under it. So there it has to hang still, and follow the bones alone.
  const calm = (worn, only = null) => worn.filter(p => {
    const kind = categoryOf(p.category);
    return p.file.swings && worn.some(q => { const o = categoryOf(q.category); return q !== p && (!only || only.has(p.item) || only.has(q.item)) && (lies(kind, o) || lies(o, kind) || (layerOf(kind)?.family === 'top' && hangs(kind, o)) || (kind === 'pants' && o === 'boots')); });
  });
  // Only what a new piece touches is looked at: a hat has nothing to do with the boots. only: the items that are new.
  const about = (worn, only) => { const kind = p => categoryOf(p.category), meet = (a, b) => seenOver(a, b) || seenOver(b, a) || lies(a, b) || lies(b, a); return !only ? worn : worn.filter(p => only.has(p.item) || kind(p) === 'skin' || worn.some(q => only.has(q.item) && meet(kind(p), kind(q)))); };
  const sexOf = worn => worn.some(p => /_fr\d/.test(p.file.name)) ? 'women' : 'men';

  // The bones of each garment on a person in the game.
  const asDrawn = async (worn, bones) => { const sk = await shapes.skeleton(sexOf(worn)), by = new Map(worn.map(p => [p.item, carried(p.file, sk, bones) || bones])); return Object.assign(p => by.get(p.item), { drawn: true }); };
  const layersOf = (worn, bones, on) => {
    const lines = linesOf(bones);
    return worn.map(p => ({ ...p, id: p.item, category: categoryOf(p.category), shape: p.made })).filter(p => p.category && p.category !== 'hair').map(p => ({ ...p, parts: lined(stand(p.made, on(p), p.hidden), lines, limbsOf(p.made)),
      // Nothing goes below the body, also where the game leaves it out.
      ...(p.category === 'skin' && { body: lined(stand(p.made, on(p)), lines, limbsOf(p.made)) }) }));
  };
  // A collar may lie over what is over it.
  const collar = bones => { const n = bones.get(NECK); return (a, b, at) => !!n && Math.hypot(n[12] - at[0], n[13] - at[1], n[14] - at[2]) < 0.13; };
  const measure = (layers, bones, tops) => showing(layers, { tops, pairs: (a, b) => seenOver(a.category, b.category), slim: (a, b) => slim(a.category, b.category), edge: collar(bones) });
  const placeOf = (at, bones) => {
    let best = Infinity, name = '';
    for (const m of MARKS) { const b = bones.get(m.hash); if (!b) continue; const d = Math.hypot(b[12] - at[0], b[13] - at[1], b[14] - at[2]); if (d < best) { best = d; name = m.name; } }
    return name;
  };
  const skinOf = worn => worn.filter(p => categoryOf(p.category) === 'skin').map(p => p.item);
  // Skin at a sleeve or a shoe is as the game has it.
  const told = (found, bones, skin = []) => found.filter(f => f.cm2 >= ENOUGH && !skin.includes(f.a)).map(f => ({ inner: f.a, outer: f.b, where: placeOf(f.spots[0].at, bones), cm2: Math.round(f.cm2), deepMm: Math.round(f.deep * 1000), view: f.spots[0].view }));

  // One pose: pushes in what shows through and adds it to moves. bones as they are, or a pose worked out from the skeleton.
  const settleIn = (worn, bones, on, moves, from = 0, tops = new Map(), only = null, room = true) => {
    const u = untangle(layersOf(worn, bones, on), linesOf(bones), { over: seenOver, near: lies, lifted: hangs, slim, from, tops, only, room, edge: collar(bones), ...(!on.drawn && ROUGH) });
    for (const m of u.moves) {
      const p = worn.find(x => x.item === m.id), had = moves.get(m.id), d = within(plus(had?.d, unpose(p.made, on(p), m.by)), MOST);
      moves.set(m.id, { d, under: [...new Set([...(had?.under || []), ...m.under])] });
      p.made = movedBy(p.file, plus(p.copy, d));
    }
    return u;
  };
  const inPose = (sk, name, worn, sizes) => { const { body, on } = bent(sk, POSES[name], sizes), by = new Map(worn.map(p => [p.item, on(p.made)])); return { bones: body, on: p => by.get(p.item) }; };
  const ahead = async (worn, moves, poses = AHEAD, sizes = null, tops = new Map(), only = null, start = false) => {
    const sk = await shapes.skeleton(sexOf(worn));
    let last = [], went = false;
    for (const name of poses) { const { bones, on } = inPose(sk, name, worn, sizes); const u = settleIn(worn, bones, on, moves, 0, tops, only, !start); last = u.after; went ||= u.moves.length > 0; }
    return { last, went };
  };
  // With pieces put on: each takes the place of the one of its kind, in the state the others ask it for.
  const dressed = async (pieces, items) => {
    const kits = await shapes.kits();
    let list = pieces;
    for (const item of items) {
      const piece = pieceOf(kits, parseInt(item, 16));
      if (!piece?.states.length) continue;
      list = [...list.filter(p => p.item !== item && parseInt(p.category, 16) !== piece.kind), { item, category: hex(piece.kind), state: hex((piece.states.find(s => s.name === BASE) || piece.states[0]).name) }];
    }
    for (const w of await wishes({ pieces: list })) list = list.map(p => p.item === w.item ? { ...p, state: w.state } : p);
    return kitted(kits, list).map(p => p.shape && pieces.some(x => x.item === p.item && x.state === p.state) ? p : { ...p, shape: p.kit?.shape || null });
  };

  // Which state each piece should be in: the first one a piece beside it asks for that it has. What no piece asks for any more
  // goes back to its own, if it was set here (ours).
  async function wishes({ pieces, ours = [] }) {
    const list = kitted(await shapes.kits(), pieces), out = [];
    for (const p of list) {
      if (!p.piece || p.piece.states.length < 2) continue;
      const at = p.kit?.name, asked = list.filter(o => o !== p && o.kit).map(o => ({ by: o.item, state: o.kit.asks.find(a => p.piece.states.some(s => s.name === a)), all: o.kit.asks })).filter(a => a.state);
      if (asked.some(a => a.all.includes(at)) || (!asked.length && (at === BASE || !ours.includes(p.item)))) continue;
      out.push({ item: p.item, was: p.state, state: hex(asked[0]?.state ?? BASE), by: asked[0]?.by || null });
    }
    return out;
  }
  // The bones to ask the game for, and the garment each piece is drawn from.
  async function bones({ pieces }) {
    const worn = await wornOf(kitted(await shapes.kits(), pieces));
    const { rest } = await shapes.skeleton(sexOf(worn));
    return { want: [...new Set([...BODY, ...rest.keys(), ...worn.flatMap(p => [...p.file.bones, ...(p.whole?.bones || [])])])], worn: worn.map(p => ({ item: p.item, name: p.file.name, kind: categoryOf(p.category), own: p.file.bones.filter(h => !rest.has(h)) })) };
  }
  // What shows through as they stand, for each set of copies. What lies on top is taken from the first of them, or from tops,
  // which an earlier look gave. only: items that are new; of the others it says what became worse with the last set.
  async function look({ pieces, bones: at, copies, tops = new Map(), only = null }) {
    only &&= new Set(only);
    const worn = about(await wornOf(kitted(await shapes.kits(), pieces)), only);
    const skin = skinOf(worn), one = f => f.inner + '|' + f.outer;
    const sets = copies.map(c => copied(worn, c)), last = sets.at(-1), on = await asDrawn(worn, at), found = sets.map(w => told(measure(layersOf(w, at, on), at, tops), at, skin)), bare = new Map(found[0].map(f => [one(f), f.cm2]));
    return { found: !only ? found : found.map((l, i) => l.filter(f => only.has(f.inner) || only.has(f.outer) || i && f.cm2 > (bare.get(one(f)) || 0) + ENOUGH)), tops,
      swings: calm(last, only).filter(p => !p.still).map(p => p.item), moved: last.filter(p => p.made !== p.file && note(p.file.name, copies.at(-1)[p.file.name]).by.some(d => d.some(v => v))).map(p => p.item) };
  }
  // How far garments have to go in. items: put on first (nothing worn yet: the poses alone); only: the items that are new; again: other poses gave every layer its room already; at: the bones of a person who wears it.
  async function plan({ pieces, items = [], bones: at = null, copies = {}, poses = AHEAD, sizes = null, start = [], tops = new Map(), only = null, again = start.length > 0 }) {
    only &&= new Set(only);
    const all = await wornOf(items.length ? await dressed(pieces, items) : kitted(await shapes.kits(), pieces)), worn = copied(about(all, only), copies), moves = new Map();
    // Which one lies on top is seen on the clothes as the game made them: a copy made for another outfit can have tucked a shirt in.
    if (!tops.size && worn.some(p => p.copy)) { const { bones: b, on } = inPose(await shapes.skeleton(sexOf(worn)), poses[0] || 'stand', worn.map(p => ({ ...p, made: p.file })), sizes); measure(layersOf(worn.map(p => ({ ...p, made: p.file })), b, on), b, tops); }
    // From where other poses left it.
    for (const m of start) { const p = m.d && worn.find(p => p.item === m.item); if (p) { p.made = movedBy(p.file, plus(p.copy, m.d)); moves.set(m.item, { d: m.d, under: m.under }); } }
    const { went } = await ahead(worn, moves, poses, sizes, tops, only, again);
    // Who wears it already has to take it off for another copy, so only what shows counts there.
    if (at) settleIn(worn, at, await asDrawn(worn, at), moves, ENOUGH, tops, only);
    for (const p of calm(worn, only)) if (!p.still && !moves.has(p.item)) moves.set(p.item, { d: null, under: [] });
    return { went, tops, worn: all.map(p => ({ item: p.item, name: p.file.name })), moves: [...moves].map(([item, { d, under }]) => { const { category, file: { name } } = worn.find(p => p.item === item); return { item, name, category, base: copies[name] || null, d, under }; }) };
  }
  // The copy: the garment's own file with its points moved. An under-layer shape is one file, a whole one has a finer and a
  // coarser fellow. When somebody else's fit has moved it in the meantime, the longer way of the two holds for both.
  async function copy({ name, category, base, latest, d, n }) {
    const list = new Map([...(await shapes.files()).entries()].map(([key, f]) => [f.name, { ...f, key }])), shape = await shapes.shape(list.get(name).key);
    const mine = within(plus(note(name, base)?.by, d || shape.parts.map(p => new Float32Array(p.points.length))), MOST), all = latest && latest !== base && note(name, latest) ? farther(mine, note(name, latest).by) : mine, move = moverOf(asMade(shape), all.map(zUp)), to = path.join(dir, 'given', name, n);
    const swaps = await Promise.all(['', '+hi', '+lo'].map(e => list.get(name + e)).filter(Boolean).map(async f => {
      const k = await shapes.loose(f), out = path.join(to, f.name.slice(name.length + 1) || 'one');
      return { store: k.store, key: 'clothes:' + f.name, dir: out, pieces: writePieces(out, k.pieces, still(movePoints(k.body, k.virt, move).body, k.virt)) };
    }));
    fs.writeFileSync(noteOf(name, n), v8.serialize({ by: all, still: true }));
    return swaps;
  }
  // Another way to wear a garment, in words: its file's name says how it is worn. Its number and its cut may differ, no more.
  // ws00 to ws06 are the sizes of a bag strap, each made for more cloth underneath.
  const WAYS = { c: 'closed', h: 'half open', o: 'open', tu: 'tucked in', ht: 'half tucked in', ft: 'tucked in at the front', un: 'hanging out', long: 'long sleeves', mid: 'half sleeves', roll: 'sleeves rolled up', ...Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map(n => ['ws0' + n, 'size ' + n])) };
  const cut = (a, b) => [/^\d+$/, /^(slim|regular|loose|disheveled)$/].some(r => r.test(a) && r.test(b));
  const wayOf = (from, to) => { const [a, b] = [from, to].map(n => n.split('_')); if (a.length !== b.length || a.some((x, i) => x !== b[i] && !(WAYS[x] && WAYS[b[i]]) && !cut(x, b[i]))) return null; return b.filter((x, i) => x !== a[i] && WAYS[x]).map(x => WAYS[x]).join(', ') || null; };
  // What would lie right in the place of a piece that does not: the same one worn another way, the strap over it (outer) in
  // another size, or else the first of these items.
  async function nearest({ pieces, item, outer = null, items, until }) {
    const kits = await shapes.kits(), of = id => pieceOf(kits, parseInt(id, 16))?.states[0]?.shape, seen = new Set([of(item)]), others = pieces.filter(p => p.item !== item);
    const right = async (id, list) => {
      const worn = copied(await wornOf(list), {}), moves = new Map();
      if (!worn.some(p => p.item === id)) return false;
      for (const poses of [['made', 'stand'], ['sit']]) if ((await ahead(worn, moves, poses)).last.some(f => f.cm2 >= ENOUGH && (f.a === id || f.b === id))) return false;
      return true;
    };
    const files = await shapes.files(), named = shape => files.get(String(shape).replace(/^0x/i, '').toUpperCase().padStart(16, '0'))?.name || '';
    for (const me of kitted(kits, [item, outer].map(id => pieces.find(p => p.item === id)).filter(Boolean))) for (const kit of me.piece?.states || []) {
      const way = kit.shape && me.kit.shape && kit.shape !== me.kit.shape && wayOf(named(me.kit.shape), named(kit.shape));
      if (!way || (me.item === outer && !/^size/.test(way)) || Date.now() > until) continue;
      if (await right(me.item, [...kitted(kits, pieces.filter(p => p.item !== me.item)), { ...me, kit, state: hex(kit.name), shape: kit.shape }])) return { id: me.item, way, pack: hex(kit.name) };
    }
    for (const id of items) {
      if (Date.now() > until) return null;
      if (!of(id) || seen.has(of(id))) continue;
      seen.add(of(id));
      if (await right(id, await dressed(others, [id]))) return { id };
    }
    return null;
  }
  // Pieces of the same kind with another shape, to wear for the moment another one is out of memory. Those made from another
  // piece are the ones that go on; a piece nothing is made from is a pattern.
  async function standIns({ item, items }) {
    const kits = await shapes.kits(), at = id => pieceOf(kits, parseInt(id, 16)), me = at(item), out = [];
    for (const id of items) { const p = at(id); if (p && p.kind === me?.kind && kits.get(p.id).parent && p.states[0]?.shape && p.states[0].shape !== me.states[0]?.shape) out.push(id); if (out.length === 3) break; }
    if (out.length || !me) return out;
    // What passers-by wear is in no shop's list: then any piece of the kind for the same people.
    const list = await shapes.files(), whom = shape => /_(mr|mo|mb|fr|fo|fb)\d?_/.exec(list.get(String(shape).replace(/^0x/i, '').toUpperCase().padStart(16, '0'))?.name || '')?.[1][0], mine = whom(me.states[0]?.shape);
    for (const [id, k] of kits) {
      if (k.kind !== me.kind || !k.parent) continue;
      const s = pieceOf(kits, id)?.states[0]?.shape;
      if (s && s !== me.states[0]?.shape && whom(s) === mine) out.push(hex(id));
      if (out.length === 3) break;
    }
    return out;
  }
  // What shows through in poses worked out from the skeleton (tools, tests).
  async function judge({ pieces, items = [], copies = {}, poses, tops = new Map() }) {
    const worn = copied(await wornOf(items.length ? await dressed(pieces, items) : kitted(await shapes.kits(), pieces)), copies), sk = await shapes.skeleton(sexOf(worn));
    return Object.fromEntries(poses.map(name => { const { bones: b, on } = inPose(sk, name, worn); return [name, told(measure(layersOf(worn, b, on), b, tops), b)]; }));
  }
  // What every question needs. The first time on a computer (and after a game update) it takes half a minute, then it is kept.
  const warm = async () => { await Promise.all([shapes.files(), shapes.kits(), shapes.skeleton('men'), shapes.skeleton('women')]); return true; };
  return { warm, wishes, bones, look, plan, copy, nearest, standIns, judge };
}

// Copies and archive files nobody has written or asked for in two weeks go.
function clear(dir, days = 14) {
  const old = Date.now() - days * 86400000, gone = f => { try { if (fs.statSync(f).mtimeMs < old) fs.rmSync(f, { recursive: true, force: true }); } catch { /* in use, or gone already */ } }, list = d => { try { return fs.readdirSync(d).map(f => path.join(d, f)); } catch { return []; } };
  list(path.join(dir, 'loose')).forEach(gone);
  list(path.join(dir, 'given')).flatMap(list).forEach(gone);
}

if (workerData?.clothes) {
  clear(workerData.clothes.dir);
  const work = workshop(workerData.clothes);
  parentPort.on('message', async ({ id, name, args }) => {
    try { parentPort.postMessage({ id, value: await work[name](args) }); } catch (e) { parentPort.postMessage({ id, error: e.message }); }
  });
}
