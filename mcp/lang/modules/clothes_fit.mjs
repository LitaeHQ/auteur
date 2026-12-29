// Clothes that sit right on each other. The game keeps clothes from going through each other in three ways, and this does the
// same with any set of pieces: a piece asks the others for a state (hair flat under a hat, a hood down), it covers regions of
// what lies under it, and those are not drawn. What would still show through is worked out from the shapes before the pieces
// go on, and the inner garment gets a copy with those places pushed in; afterwards it is measured in the pose the person has.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AsyncLocalStorage } from 'node:async_hooks';
import { Worker } from 'node:worker_threads';
import { fromBone } from '../clothes_mesh.mjs';
import { tidy } from '../check_tidy.mjs';
import { AGAIN, BASE, FIRST, THEN, hex, together } from '../clothes_work.mjs';
import { layerOf, categoryOf } from '../../knowledge/clothes_layers.mjs';

const DIR = path.join(os.tmpdir(), 'auteur-clothes');
const THREADS = Math.max(2, Math.min(6, os.availableParallelism() >> 1)), IDLE = 120000;  // the shapes a thread keeps in memory go with it

export const api = [
  { name: 'wardrobe.clipping', sig: 'await wardrobe.clipping(ped = me)', returns: '{ clean, clipping: { inner, outer, where, cm2, deepMm, view }[], unfitted: [...], swings: string[], looked: string[], state, reason? }', tags: ['clipping', 'clothes clip', 'shirt through jacket', 'sticks out', 'poke through', 'clothes overlap', 'hat and hair', 'wardrobe'],
    summary: 'Do clothes go through each other on this person, as they stand, walk or sit now? Every garment is taken as the game draws it (without the parts it leaves out under others), stood on the bones as they were drawn last, and looked at from 17 sides. Each find names the garment that shows (inner), the one it comes through (outer), the place on the body, how much of it is seen from the worst side (cm2) and how far it stands out. Under 5 cm2 counts as clean. unfitted is the same without what wardrobe.fit changed: what the game would show by itself in this pose. swings names loose garments on or under others whose cloth the game moves by itself: they go through each other as they swing, no measure can follow that, and clean is null (not known) until wardrobe.fit makes them hang still. Hair is not looked at: the game itself leaves out the strands under a hat. "unsupported" without the game\'s files (vicerpf).',
    example: 'const p = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00", { hold: true }); await wardrobe.wear("white shirt", "black jacket", { ped: p, fit: false }); return await wardrobe.clipping(p)' },
  { name: 'wardrobe.fit', sig: 'await wardrobe.fit(ped = me, { measure = true } = {})', returns: '{ clean, changed: { id, name, how, why }[], clipping: [...], before: [...], state, reason? }', changes: 'ped', tags: ['fix clipping', 'clothes clip', 'make the outfit fit', 'shirt through jacket', 'hair through hat', 'trousers in boots', 'tuck in', 'wardrobe'],
    summary: 'Make what a person wears sit right: hair, hoods and shoes take the version the other pieces ask for (hair lies flat under a hat), and a garment that still shows through the one over it gets a copy that lies a little closer to the body there. Loose cloth on or under other clothes hangs still in its copy: it moves with the body and no longer swings by itself. changed says what was done and why, clipping what is left, with instead = what would sit right: the same piece worn another way, or a bag strap in another size (way: "tucked in"; await ped.equip(id, { pack }) puts it on so, and wardrobe.fit(ped) does the rest), or else the nearest piece of the same kind. wardrobe.wear does this by itself, for the new pieces and what they touch; right after a wear this call waits for it. Call it after dressing somebody another way (Ped.equip, a Look) or for a new pose. measure: false only sets the versions and does not look (quick). The copy is for that garment on everybody who wears it under something, until the game is closed.',
    example: 'const p = await spawn.ped("a_f_x_aa_activewear_casual_mixed_mid_00", { hold: true }); await p.equip("0xE53BB288"); return await wardrobe.fit(p)' },
];

export function install({ op: asked, settled, E, handleOf, me, sleep: rest, know = async () => null, GtaError }) {
  // Sitting right can take longer than anybody wants to wait for a hat. Then it goes on by itself, also when the script that
  // asked has ended: what runs in here speaks to the game directly, and not through that script.
  const alone = new AsyncLocalStorage(), pause = ms => new Promise(r => setTimeout(r, ms));
  const op = async (name, params) => alone.getStore() ? settled(name, await E.bridge.request(name, params)) : await asked(name, params);
  const sleep = ms => alone.getStore() || !rest ? pause(ms) : rest(ms);
  // ---- The threads that do the work on the shapes ------------------------------------------------------------------------
  const threads = [];
  let count = 0;
  const thread = data => {
    const t = { worker: new Worker(new URL('../clothes_work.mjs', import.meta.url), { workerData: { clothes: data } }), open: new Map(), idle: null };
    const over = e => { threads.splice(threads.indexOf(t), threads.includes(t) ? 1 : 0); for (const { bad } of t.open.values()) bad(e); t.open.clear(); };
    t.worker.unref();
    t.worker.on('message', ({ id, value, error }) => {
      const o = t.open.get(id);
      t.open.delete(id);
      if (!t.open.size) { t.worker.unref(); t.idle = setTimeout(() => { over(Error('ended')); t.worker.terminate(); }, IDLE); t.idle.unref(); }
      error === undefined ? o?.ok(value) : o?.bad(Error(error));
    }).on('error', over).on('exit', () => over(Error('the thread for clothes ended')));
    threads.push(t);
    return t;
  };
  const work = async (name, args) => {
    const m = await import('../../../tools/vicerpf-client.mjs').catch(() => null);
    if (!m?.VICERPF_VERSION || !m.GAME) throw Object.assign(new GtaError('To see how clothes sit, Auteur reads the game\'s own files with vicerpf (tools/ext/vicerpf), and that is not there.'), { unsupported: true });
    const free = [...threads].sort((a, b) => a.open.size - b.open.size)[0];
    const t = free && (!free.open.size || threads.length >= THREADS) ? free : thread({ exe: m.VICERPF, game: m.GAME, dir: DIR });
    clearTimeout(t.idle);
    t.worker.ref();
    return await new Promise((ok, bad) => { t.open.set(++count, { ok, bad }); t.worker.postMessage({ id: count, name, args }); });
  };

  let warm = null;
  const readable = () => (warm ||= work('warm').catch(e => { warm = null; throw e; }));

  // ---- The copies the game has now ----------------------------------------------------------------------------------------
  // A garment's name -> which copy: gave is the last one handed over, shown the last one the game has read. The game keeps them
  // until it is closed; what it does not name any more is forgotten.
  const gave = new Map(), shown = new Map(), stem = key => key.slice(8).replace(/\+(hi|lo)$/, ''), nowOf = name => path.join(DIR, 'given', name, 'now');
  const given = async () => ((await op('texture.list', {})).textures || []).filter(t => String(t.key).startsWith('clothes:'));
  const recall = async () => {
    const there = new Map(), had = new Map(gave);
    for (const t of await given()) there.set(stem(t.key), (there.get(stem(t.key)) || 0) + t.reads);
    for (const n of [...gave.keys()]) if (!there.has(n)) { gave.delete(n); shown.delete(n); }
    for (const [n, reads] of there) {
      if (!gave.has(n)) try { gave.set(n, fs.readFileSync(nowOf(n), 'utf8')); } catch { continue; }
      if (reads && (!had.has(n) || had.get(n) === gave.get(n))) shown.set(n, gave.get(n));  // a copy handed over meanwhile was not in the list
    }
  };
  const some = (map, worn) => Object.fromEntries(worn.map(p => p.name).filter(n => map.has(n)).map(n => [n, map.get(n)]));
  // One at a time for each garment, as two people can wear the same one. The addon holds 256 files: the oldest copies make room.
  const lines = new Map(), inLine = (name, f) => { const t = (lines.get(name) || Promise.resolve()).catch(() => {}).then(f); lines.set(name, t); return t; };
  const room = async n => {
    const all = (await op('texture.list', {})).textures || [], ours = all.filter(t => String(t.key).startsWith('clothes:')).sort((a, b) => b.ageS - a.ageS);
    for (let over = all.length + n - 256; over > 0 && ours.length; over--) { const { key } = ours.shift(); await op('texture.unswap', { key }); gave.delete(stem(key)); shown.delete(stem(key)); }
  };
  const hand = async moves => await Promise.all(moves.map(m => inLine(m.name, async () => {
    const n = Date.now().toString(36) + (process.pid % 1296).toString(36) + (++count).toString(36);
    const swaps = await work('copy', { name: m.name, category: m.category, base: m.base, latest: gave.get(m.name) || null, d: m.d, n });
    await inLine('', async () => {  // the names of garments are never empty
      await room(swaps.length);
      for (const s of swaps) await op('texture.swap', s);
      fs.writeFileSync(nowOf(m.name), n);
      gave.set(m.name, n);
    });
  })));

  // ---- What a person wears -------------------------------------------------------------------------------------------------
  const read = async ped => (await op('clothes.read', { ped: await handleOf(ped) })).pieces;
  const now = async ped => {
    const pieces = await read(ped), { want, worn } = await work('bones', { pieces });
    // A garment put on a moment ago, or somebody hidden, has no bones of its own yet. What stays away is worked out from the body.
    let list = [];
    for (const end = Date.now() + 1500; ;) {
      list = (await op('clothes.bones', { ped: await handleOf(ped), bones: want.map(h => '0x' + h.toString(16)) })).bones || [];
      const there = new Set(want.filter((h, i) => list[i]));
      if (Date.now() > end || worn.every(p => !p.own.length || p.own.some(h => there.has(h)))) break;
      await sleep(150);
    }
    const bones = new Map();
    want.forEach((h, i) => { if (list[i]) bones.set(h, fromBone(list[i])); });
    // The build of this body, for the poses that are worked out: each bone beside the size most of them have.
    const sizes = new Map(), all = list.flatMap(b => b?.slice(7) || []).sort((a, b) => a - b), usual = all[all.length >> 1];
    want.forEach((h, i) => { const s = list[i]?.slice(7).map(v => v / usual); if (s?.some(v => Math.abs(v - 1) > 0.01)) sizes.set(h, s); });
    return { pieces, worn, bones, sizes };
  };
  const nameOf = async id => (await know().catch(() => null))?.get('clothing', id)?.name || id;
  const named = async (list, worn) => {
    const one = async id => ({ id, name: await nameOf(id), kind: worn.find(p => p.item === id)?.kind || null });
    return await Promise.all(list.map(async f => ({ ...f, inner: await one(f.inner), outer: await one(f.outer) })));
  };
  const honest = async f => { try { return await f(); } catch (e) { if (e.unsupported || /: unsupported/.test(e.message)) return { clean: null, clipping: [], unfitted: [], looked: [], state: 'unsupported', reason: e.message }; throw e; } };

  const clipping = async (ped = me) => await honest(async () => {
    await readable();
    await jobs.get(await handleOf(ped))?.done.catch(() => {});
    await recall();
    const n = await now(ped), had = some(shown, n.worn), { found: [bare, copied], swings } = await work('look', { pieces: n.pieces, bones: n.bones, copies: Object.keys(had).length ? [{}, had] : [{}], tops: planned.get(setOf(n.worn)) }), found = copied || bare;
    return { clean: found.length ? false : swings.length ? null : true, clipping: await named(found, n.worn), swings: await Promise.all(swings.map(nameOf)), unfitted: await named(bare, n.worn), looked: await Promise.all(n.worn.filter(p => p.kind && !['hair', 'skin'].includes(p.kind)).map(p => nameOf(p.item))), state: 'verified' };
  });

  // Pieces of the same kind for the same people, the most alike first.
  const alike = async (id, sex) => {
    const K = await know().catch(() => null), rec = K?.get('clothing', id), words = r => [...(r.tags || []), ...String(r.name).toLowerCase().split(/\W+/)];
    if (!rec) return [];
    const mine = new Set(words(rec));
    return K.all('clothing').filter(r => r.class === rec.class && r.id !== rec.id && (!r.for || r.for === sex)).map(r => [words(r).filter(w => mine.has(w)).length, r.id]).sort((a, b) => b[0] - a[0]).slice(0, 60).map(([, x]) => x);
  };
  const sexOf = worn => worn.some(p => /_fr\d/.test(p.name)) ? 'women' : 'men';
  // What can't be pushed right is changed by hand: worn another way (tucked in, open), or the nearest piece of the same kind.
  const offered = async (list, n) => {
    const until = Date.now() + 6000;
    for (const f of list) {
      const items = await alike(f.inner.id, sexOf(n.worn)), other = await work('nearest', { pieces: n.pieces, item: f.inner.id, outer: f.outer.id, items, until }).catch(() => null);
      if (other) f.instead = { ...other, name: await nameOf(other.id) };
    }
    return list;
  };

  // ---- Making it right -----------------------------------------------------------------------------------------------------
  // Puts a piece on in a version of it. One that is on already keeps the version it has, so it comes off first.
  const equip = async (ped, item, state, ms = 4000) => {
    const h = await handleOf(ped), on = async () => (await read(ped)).find(p => p.item === item), end = Date.now() + ms;
    if (await on().then(p => p && p.state !== state)) await op('metaped.remove', { ped: h, item });
    do {
      const r = await op('metaped.equip', { ped: h, item, pack: state }).catch(e => ({ reason: e.message }));
      await sleep(150);
      if ((await on())?.state === state) return true;
      if (/refused/.test(r.reason || '')) break;
    } while (Date.now() < end);
    return false;
  };
  // The game reads a copy when it loads the garment, so it has to leave memory and come in again. Taken off, it mostly leaves at
  // once; now and then the game holds on to it until another piece of its kind is on. That is also what stands in where nothing
  // else covers the body: nobody stands there undressed. Tells whether the copy was read.
  const anew = async (ped, p, sex) => {
    const h = await handleOf(ped), seen = async () => { await recall(); return shown.get(p.name) === gave.get(p.name); };
    // Who wears a closed top besides stands there dressed without this one.
    const covered = !['top', 'leg'].includes(layerOf(p.kind)?.family) || layerOf(p.kind).family === 'top' && (await read(ped)).map(k => [k, layerOf(categoryOf(k.category))]).some(([k, l]) => k.item !== p.item && l?.family === 'top' && l.level > 1 && l.level < 6);
    const until = async (f, ms) => { for (const end = Date.now() + ms; ;) { if (await f()) return true; if (Date.now() > end) return false; await sleep(100); } };
    const left = async () => (await op('metaped.probe', { ped: h, item: p.item, pack: p.state }).catch(() => null))?.status !== 'resident';
    for (const alone of covered ? [true, false] : [false]) {
      let other = null;
      if (!alone) for (const id of await work('standIns', { item: p.item, items: await alike(p.item, sex) }).catch(() => [])) if (await equip(ped, id, hex(BASE), 3000)) { other = id; break; }
      // Without one, clothes that cover the body stay on, and the next person who puts this piece on has the copy.
      if (!alone && !other) return false;
      if ((await read(ped)).some(x => x.item === p.item)) await op('metaped.remove', { ped: h, item: p.item });
      const gone = await until(left, alone ? 1000 : 3000);
      const on = await equip(ped, p.item, p.state, 8000);
      if (other && on && (await read(ped)).some(x => x.item === other)) await op('metaped.remove', { ped: h, item: other });
      const ok = on && await until(seen, gone ? 1500 : 300);
      if (ok) return true;
    }
    return false;
  };
  const ours = new Set();  // the pieces whose state was chosen here
  const states = async (ped, changed) => {
    const tried = new Set();
    for (let i = 0; i < 4; i++) {
      const list = (await work('wishes', { pieces: await read(ped), ours: [...ours] })).filter(w => !tried.has(w.item + w.state));
      if (!list.length) return;
      for (const w of list) {
        tried.add(w.item + w.state);
        if (!await equip(ped, w.item, w.state, 8000)) { await equip(ped, w.item, w.was, 8000); continue; }
        w.by ? ours.add(w.item) : ours.delete(w.item);
        changed.push({ id: w.item, name: await nameOf(w.item), how: w.by ? 'the version the other piece asks for' : 'its own version again', why: w.by ? `${await nameOf(w.by)} asks for it` : 'nothing it wears asks for another any more' });
      }
    }
  };
  // Before pieces go on: what would show through is known from the files, and the copies lie ready when the game loads them.
  const planned = new Map();  // sets of pieces and copies that hold in the usual poses already -> which of them lies on which
  const setOf = worn => worn.map(p => p.item + (gave.get(p.name) || '')).sort().join();
  // The same clothes, when somebody else's outfit has changed a copy of them since: the poses are looked at, not worked out anew.
  const known = new Map(), sameOf = worn => worn.map(p => p.item).sort().join(), keep = (worn, tops) => { planned.set(setOf(worn), tops); known.set(sameOf(worn), tops); for (const m of [planned, known]) if (m.size > 300) m.delete(m.keys().next().value); };
  // Standing first; from there the steps, the chair and the hands, side by side in the threads. What one pose moved can
  // lie wrong in another (trousers over boots, and then through the pouch of a belt), so the usual ones are looked at once more.
  const inPoses = async what => {
    const { moves, worn, tops } = await work('plan', { ...what, poses: FIRST });
    const rest = await Promise.all(THEN.map(pose => work('plan', { ...what, poses: [pose], start: moves, tops })));
    const all = together(rest.map(r => r.moves));
    return { ...rest.some(r => r.went) ? await work('plan', { ...what, poses: AGAIN, start: all, tops }) : { moves: all }, worn, tops };
  };
  const ready = async (ped, items, only = null) => {
    await readable();
    await recall();
    // A shirt is not pushed in for a hoodie this person can't put on.
    const h = await handleOf(ped), can = await Promise.all(items.map(item => op('metaped.probe', { ped: h, item }).then(() => true, e => !/refused/.test(e.message))));
    items = items.filter((_, i) => can[i]);
    if (!items.length) return;
    const { pieces, sizes } = await now(ped), { moves, worn, tops } = await inPoses({ pieces, sizes, items, only, copies: Object.fromEntries(gave) });
    await hand(moves);
    keep(worn, tops);
  };

  // only: the items that are new, when the rest was on before. had: the copies there were then. step: asked before each piece
  // comes off; it throws when somebody else is dressing this person now, and cut(promise) ends a wait then.
  const fitNow = async (ped, { measure = true, only = null, had = null, step = () => {}, cut = p => p } = {}) => await honest(async () => {
    await readable();
    const changed = [], first = await read(ped);
    await recall();
    await states(ped, changed);
    // Taking a piece off and on can cost it, or another one, its place: what was on when this began is on at the end, or named.
    const off = async () => { const on = await read(ped); return first.filter(p => categoryOf(p.category) && categoryOf(p.category) !== 'skin' && !on.some(x => x.item === p.item)).map(p => ({ ...p, state: (n?.pieces || first).find(x => x.item === p.item)?.state || p.state })); };
    const back = async () => { for (let i = 0; i < 3; i++) { const list = await off(); if (!list.length) return []; for (const p of list) await equip(ped, p.item, i < 2 ? p.state : first.find(x => x.item === p.item).state, 8000); } return await off(); };
    const lost = list => Promise.all(list.map(async p => changed.push({ id: p.item, name: await nameOf(p.item), how: 'it came off and did not go on again', why: 'another version or its copy had to be loaded' })));
    let n = null, gone = await back();
    if (!measure) { await lost(gone); return { clean: null, changed, clipping: [], before: [], state: gone.length ? 'partial' : 'verified' }; }
    step();
    n = await now(ped);
    const what = { pieces: n.pieces, sizes: n.sizes, only, copies: some(gave, n.worn) };
    const { moves: start, tops } = planned.has(setOf(n.worn)) ? { moves: [], tops: planned.get(setOf(n.worn)) } : known.has(sameOf(n.worn)) ? { ...await cut(work('plan', { ...what, poses: THEN, tops: known.get(sameOf(n.worn)), again: true })), tops: known.get(sameOf(n.worn)) } : await cut(inPoses(what));
    const [{ found: [bare] }, { moves }] = await cut(Promise.all([work('look', { pieces: n.pieces, bones: n.bones, copies: [{}], tops, only }), work('plan', { ...what, bones: n.bones, poses: [], start, tops })]));
    step();
    await hand(moves);
    keep(n.worn, tops);
    const stale = n.worn.filter(p => gave.has(p.name) && shown.get(p.name) !== gave.get(p.name)), late = new Set();
    for (const p of stale) if (step(), !await anew(ped, { ...p, state: n.pieces.find(x => x.item === p.item).state }, sexOf(n.worn))) late.add(p.item);
    if (stale.length) gone = await back();
    const were = n.worn;
    await recall();
    n = await now(ped);
    const { found, swings, moved } = await work('look', { pieces: n.pieces, bones: n.bones, copies: only ? [{}, some(shown, n.worn)] : [some(shown, n.worn)], tops, only });
    const left = found.at(-1), mine = p => !only || only.includes(p.item) || had?.get(p.name) !== gave.get(p.name);
    for (const p of were.filter(p => gave.has(p.name) && p.kind && mine(p))) {
      const by = [...new Set(bare.filter(f => f.inner === p.item || f.outer === p.item).map(f => f.inner === p.item ? f.outer : f.inner))];
      changed.push({ id: p.item, name: await nameOf(p.item), how: (moved.includes(p.item) ? 'a copy that makes room for the others, its cloth hanging still' : 'a copy whose cloth hangs still') + (late.has(p.item) ? '; the game shows it when it loads this piece anew' : ''), why: by.length ? 'it went through ' + (await Promise.all(by.map(nameOf))).join(' and ') : moved.includes(p.item) ? 'it would go through another piece in another pose' : 'cloth that swings goes through what lies under or over it' });
    }
    await lost(gone);
    return { clean: !left.length && !gone.length && !swings.length, changed, clipping: await offered(await named(left, n.worn), n), before: await named(bare, n.worn), state: late.size || gone.length ? 'partial' : 'verified' };
  });

  // ---- While somebody is dressed -------------------------------------------------------------------------------------------
  // One job for a person at a time. A new piece ends the one before it and takes over what that had not done yet.
  const jobs = new Map();
  const ended = Symbol('ended'), quit = async h => { const j = jobs.get(h); if (!j) return []; j.stop(); await j.done.catch(() => {}); return j.only; };
  const undress = async ped => { await quit(await handleOf(ped)); };
  // dress(ped, items) before the pieces go on: { ahead(ms): waits that long for the copies, settle(ms): makes it sit when they are on }.
  const dress = async (ped, items) => {
    const h = await handleOf(ped), only = [...new Set([...await quit(h), ...items])], had = new Map(gave);
    let stop, over = false;
    const stopped = new Promise((_, bad) => { stop = () => { over = true; bad(ended); }; }), job = { only, stop };
    stopped.catch(() => {});
    const step = () => { if (over) throw ended; }, run = f => alone.run(true, () => Promise.race([f(), stopped])), within = (p, ms) => Promise.race([p.then(value => ({ value })), pause(ms)]);
    const copies = run(() => ready(h, items, only)).catch(e => { if (e === ended) throw e; });
    copies.catch(() => {});
    return {
      ahead: async ms => { await within(copies.catch(() => {}), ms); },
      settle: async ms => {
        // What takes a piece off and on is never cut short: it ends between two pieces.
        job.done = alone.run(true, async () => { await copies; step(); return await fitNow(h, { only, had, step, cut: p => Promise.race([p, stopped]) }); });
        jobs.set(h, job);
        const end = () => { if (jobs.get(h) === job) jobs.delete(h); };
        job.done.then(end, end);
        const r = await within(job.done, ms);
        return r ? r.value : { clean: null, changed: [], clipping: null, state: 'partial', reason: `${warm && !(await within(warm, 0)) ? "The game's files are being read for the first time, about half a minute. " : ''}The clothes are on. How they sit on each other is still being worked out and goes on by itself; a piece can go off and on once more. await wardrobe.fit(ped) waits for it and says what came of it.` };
      },
    };
  };
  const fit = async (ped = me, { measure = true } = {}) => {
    const h = await handleOf(ped), job = jobs.get(h);
    if (job && measure) { const r = await job.done.catch(() => null); if (r) return r; }
    if (job) await quit(h);
    return await fitNow(ped, { measure });
  };
  return { into: { wardrobe: { clipping, fit, fitter: { dress, undress, read } } } };
}

export const checks = [
  { name: 'clothes: an inner garment that goes through the outer one gets a copy that does not, and the game reads it', changes: true, in: ['game'], code: tidy(`
const p = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00", { hold: true }), at = l => l.map(f => f.inner.kind + " through " + f.outer.kind + " " + f.cm2);
await wardrobe.wear("0x45347FA0", "0xA0BB0395", "0x2111DE61", { ped: p, fit: false });
const before = await wardrobe.clipping(p), f = await wardrobe.fit(p), after = await wardrobe.clipping(p);
log(JSON.stringify([at(before.clipping), f.state, f.changed, at(after.clipping)]));
await expect("the tee goes through the hoodie", before.unfitted.some(x => x.inner.id === "0x45347FA0" && x.cm2 > 40));
const read = id => f.changed.some(c => c.id === id && /copy/.test(c.how) && !/loads this piece anew/.test(c.how));
await expect("the game has read both copies", read("0x45347FA0") && read("0xA0BB0395"));
await expect("nothing shows through any more", after.clean);
return true`) },
  { name: 'clothes: wear plans before the pieces go on, and a hat asks the hair for its flat version', changes: true, in: ['game'], code: tidy(`
const p = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00", { hold: true });
await wardrobe.wear("0xDA1C2445", "0x2111DE61", { ped: p, fit: false });
const t = Date.now(), w = await wardrobe.wear("black hat", "white shirt", "black jacket", { ped: p }), took = Date.now() - t;
const f = w.clipping ? { clipping: w.clipping, changed: w.fitted } : await wardrobe.fit(p), hair = f.changed.find(c => c.id === "0xDA1C2445");
log(JSON.stringify([w.on, took, w.notFitted, f.changed, f.clipping]));
await expect("nobody waits long: the pieces are on, and what needs more time says so", took < 15000 && (Array.isArray(w.clipping) || /goes on by itself/.test(w.notFitted)));
await expect("nothing shows through", Array.isArray(f.clipping) && f.clipping.length === 0);
await expect("the hair lies flat", /version/.test(hair?.how || ""));
await wardrobe.takeOff("hat", { ped: p });
const back = await wardrobe.fit(p, { measure: false });
await expect("and stands up again without the hat", back.changed.length === 0);
return true`) },
  { name: 'clothes: a piece that is on is put on another way: a bag strap in a size with more room, a tee tucked in', changes: true, in: ['game'], code: tidy(`
const p = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00", { hold: true }), how = async id => (await wardrobe.fitter.read(p)).find(x => x.item === id)?.state;
const strap = async () => (await wardrobe.clipping(p)).unfitted.filter(f => [f.inner.id, f.outer.id].includes("0xA3DB6FAE")).reduce((a, f) => a + f.cm2, 0);
await wardrobe.wear("0x41E384C0", "0x69E69CF7", "0x2111DE61", "0xA3DB6FAE", { ped: p, fit: false });
const before = await strap(), first = await how("0xA3DB6FAE");
await p.equip("0xA3DB6FAE", { pack: "0xAC77EA31" });
const after = await strap(), then = await how("0xA3DB6FAE");
await wardrobe.wear("0x5DF3706F", { ped: p, fit: false });
const hung = await how("0x5DF3706F");
await p.equip("0x5DF3706F", { pack: "0xCF0F312F" });
const tucked = await how("0x5DF3706F");
log(JSON.stringify([before, first, after, then, hung, tucked]));
await expect("the strap has the size asked for", first === "0x44E21C90" && then === "0xAC77EA31");
await expect("and less comes through it", before > 60 && after < before / 3);
await expect("the tee is tucked in", hung === "0x44E21C90" && tucked === "0xCF0F312F");
return true`) },
];
