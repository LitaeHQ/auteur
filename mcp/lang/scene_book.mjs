// scene.keep, scene.back, scene.changes, scene.kept, scene.forget: what is said and done with a kept scene as a whole.
// Reading, files and the parts that put one thing back are in scene_keep.mjs, comparing is in scene_diff.mjs.
import fs from 'node:fs';
import { differences, worldDifferences, remap, same, canon, metres } from './scene_diff.mjs';
import { sceneKeep } from './scene_keep.mjs';

const FAR = 200;  // metres from the player beyond which the ground may not be there
const PASSES = 3;

export function sceneBook(ctx, weather) {
  const { req, op, sleep, me, globals, GtaError, round, s } = ctx;
  const K = sceneKeep(ctx, weather), { native, send, play, FIX } = K.put, { low, quiet, u32 } = K;
  const given = (o, allowed, call) => { if (o === null || typeof o !== 'object' || Array.isArray(o)) throw new GtaError(`${call}: the options are an object ({ ${allowed.join(', ')} }).`); const x = Object.keys(o).filter(k => !allowed.includes(k)); if (x.length) throw new GtaError(`${call}: no option ${x.join(', ')}. There are: ${allowed.join(', ')}.`); };
  const called = (r, key) => (key === 'player' ? 'player' : r?.name ?? r?.id ?? r?.label ?? key);
  // Entities of a record as { key: handle now }: of this run of the game only.
  const handlesOf = rec => (rec.run === K.run() ? Object.entries(rec.entities).map(([k, r]) => [k, low(r.handle)]) : []);

  // What was read, as a record that can be written. A saved outfit is the quick way back into clothes; it lasts as long as the game.
  const record = (name, read, more = {}) => ({ format: K.FORMAT, name, at: Date.now(), run: K.run(), ...read, ...more });
  const people = r => Object.entries(r.entities).filter(([, e]) => e.kind === 'ped' && !e.gone);
  const keepOutfits = async (read, old) => {
    await Promise.all(people(read).filter(([, e]) => e.worn?.length).map(async ([k, e]) => {
      const was = old?.run === K.run() ? Object.values(old.entities).find(x => x.outfit && low(x.handle) === low(e.handle) && same([...x.worn].sort(), [...e.worn].sort())) : null;
      const o = was ? { outfit: was.outfit } : await quiet(op('outfit', { do: 'save', entity: e.handle }));
      if (o?.outfit) e.outfit = o.outfit;
    }));
  };
  const release = async (rec, but = []) => {
    if (rec?.run !== K.run()) return;
    const inUse = new Set([...K.all().filter(r => r.run === rec.run && r.name !== rec.name), ...but].flatMap(r => Object.values(r.entities).map(e => e.outfit)).filter(Boolean));
    await Promise.all([...new Set(Object.values(rec.entities).map(e => e.outfit).filter(o => o && !inUse.has(o)))].map(outfit => quiet(op('outfit', { do: 'release', outfit }))));
  };
  const count = read => { const n = { people: 0, vehicles: 0, things: 0 }; for (const [k, e] of Object.entries(read.entities)) if (k !== 'player' && !e.gone) n[e.kind === 'ped' ? 'people' : e.kind === 'vehicle' ? 'vehicles' : 'things']++; return n; };
  // What could not be read cannot be put back: said when the scene is kept, while something can still be done about it.
  const NEEDED = { ped: { worn: 'clothes', condition: 'condition', settings: 'settings', weapons: 'weapons' }, vehicle: { garage: 'paint and parts', handling: 'handling', lights: 'lights', dirt: 'dirt' }, object: { scale: 'size' } };
  const unread = read => Object.entries(read.entities).filter(([, e]) => !e.gone).flatMap(([k, e]) => { const m = Object.entries(NEEDED[e.kind] ?? {}).filter(([f]) => e[f] === undefined).map(([, t]) => t); return m.length ? [`${called(e, k)}: ${m.join(', ')}`] : []; });

  const keep = async (name, opts = {}) => {
    const call = 'scene.keep', t = Date.now(); K.online(call); name = K.named(name, call); given(opts, ['around'], call);
    const { around } = opts;
    if (around !== undefined && !(around > 0 && around <= 200)) throw new GtaError('scene.keep: around is metres, more than 0 and at most 200.');
    let old = null; try { old = K.load(name, call); } catch { /* the first under this name */ }
    const list = await K.mine(); if (around) list.push(...await K.others(around, list));
    const read = await K.readScene({ list });
    for (const [k, e] of Object.entries(read.entities)) if (e.gone) delete read.entities[k];
    await keepOutfits(read, old);
    K.write(record(name, read));
    if (old) await release(old, [read]);
    const miss = unread(read);
    return { scene: name, ...count(read), jobs: read.world.jobs.length, effects: read.world.effects.length, camera: read.world.camera.active, replaced: !!old, ms: Date.now() - t, state: miss.length ? 'partial' : 'verified', ...(miss.length ? { notRead: miss, reason: 'some things could not be read and will not be put back' } : {}) };
  };

  // ---- the comparison of a record with the world ----
  // Reads the world with the entities of the record under their keys; those that are gone are named.
  const look = async (rec, opts = {}) => {
    const pairs = handlesOf(rec), known = new Map(pairs.filter(([k]) => k !== 'player').map(([k, h]) => [h, k])), list = opts.list ?? await K.mine(), there = new Set(list.map(x => low(x.handle)));
    // One of the scene that no script made or named is on nobody's list: it is asked for by its handle.
    for (const [k, h] of pairs) if (k !== 'player' && !there.has(h)) list.push({ handle: h, kind: rec.entities[k].kind, tags: rec.entities[k].tags, owner: rec.entities[k].owner });
    const now = await K.readScene({ list, known });
    for (const k of Object.keys(rec.entities)) if (k !== 'player' && (!now.entities[k] || now.entities[k].gone)) now.entities[k] = { gone: true, kind: rec.entities[k].kind };
    // A handle that the game gave to something else in the meantime is not the one of the scene.
    for (const [k, e] of Object.entries(now.entities)) if (rec.entities[k] && k !== 'player' && !e.gone && rec.entities[k].model && e.model !== rec.entities[k].model) { now.entities[k] = { gone: true, kind: rec.entities[k].kind }; now.entities['x' + k] = e; }
    // An exploded car stays dead whatever is done to it (repair leaves the engine at 0 and the game calls it dead), and so does a
    // smashed thing: only another one is whole again. Somebody dead does come back.
    for (const [k, e] of Object.entries(now.entities)) if (rec.entities[k] && e.kind !== 'ped' && e.dead && !rec.entities[k].dead) now.entities[k] = { gone: true, kind: e.kind, wreck: e.handle };
    return now;
  };
  // The record told with the handles of now. The player is another ped after a restart, or as the other protagonist.
  const translate = (rec, now) => {
    const map = new Map();
    for (const [k, e] of Object.entries(rec.entities)) { const h = now.entities[k]?.handle; if (h && e.handle && low(h) !== low(e.handle)) map.set(low(e.handle), h); }
    return map.size ? remap(rec, map) : rec;
  };
  const compare = (rec, now, settled) => {
    const entities = {}, added = [], cannot = {};
    for (const [k, w] of Object.entries(rec.entities)) { const n = now.entities[k]; if (n.gone) entities[k] = { gone: n.wreck ? 'is a wreck' : 'is gone' }; else { const { dents, ...d } = differences(w, n, { settled }); if (dents) cannot[k] = dents; if (Object.keys(d).length) entities[k] = d; } }
    for (const [k, n] of Object.entries(now.entities)) if (!rec.entities[k] && !n.gone && n.owner === 'auteur') added.push(k);
    return { entities, added, cannot, world: worldDifferences(rec.world, now.world, { settled }) };
  };
  const told = (rec, now, c) => ({
    ...(Object.keys(c.entities).length ? { changed: Object.fromEntries(Object.entries(c.entities).map(([k, d]) => [called(rec.entities[k], k), Object.values(d).join('; ')])) } : {}),
    ...(c.added.length ? { added: c.added.map(k => called(now.entities[k], k)) } : {}), ...(Object.keys(c.world).length ? { world: c.world } : {}),
  });

  // What no call can put back is told beside the rest: another round would not help.
  const lacks = (rec, c) => (Object.keys(c.cannot).length ? { cannot: Object.fromEntries(Object.entries(c.cannot).map(([k, why]) => [called(rec.entities[k], k), why])) } : {});

  const changes = async name => {
    const call = 'scene.changes', t = Date.now(); K.online(call);
    const rec = K.load(K.named(name, call), call), now = await look(rec), c = compare(translate(rec, now), now), out = told(rec, now, c);
    return { scene: rec.name, same: !Object.keys(out).length, ...out, ...lacks(rec, c), ms: Date.now() - t, state: 'verified' };
  };

  // ---- putting back ----
  const make = async (w, k) => {
    const heading = ((w.rot?.[2] ?? 0) % 360 + 360) % 360;
    const r = await req('spawn.create', { kind: w.kind === 'object' ? 'object' : w.kind, model: w.model, at: w.pos, heading, inside: false, keepPrevious: true, ...(w.tags?.length ? { tags: w.tags } : {}) }, { timeout: 30000 });
    if (!r.ok || !r.value?.handle) throw new GtaError(r.reason || 'the game made none');
    if (w.kind === 'vehicle' && w.plate) await quiet(op('vehicle.plate', { entity: r.value.handle, text: w.plate }));  // the game takes a plate in the first second only
    if (w.name) await quiet(op('entity.name', { entity: r.value.handle, name: w.name }));
    return { key: k, handle: r.value.handle, id: r.value.id };
  };

  const worldBack = async (w, n, d) => {
    const rows = [];
    if (d.jobs) {
      const names = d.jobs.split(', '), want = new Map(w.jobs.map(j => [j.name, j]));
      await Promise.all(names.filter(x => n.jobs.some(j => j.name === x)).map(name => quiet(req('job.stop', { name }))));
      for (const x of names.filter(x => want.has(x))) {
        const { fires, ...spec } = want.get(x);
        // The streets are held by the job and by switches beside it, so it starts the way it did.
        if (x === 'world:population') await globals.world.population({ ...densities(spec), seconds: Math.max(1, Math.round(spec.for_ms / 1000)) });
        else await req('job.start', { ...spec, ...(spec.when && spec.when.times > 0 ? { when: { ...spec.when, times: Math.max(1, spec.when.times - (fires ?? 0)) } } : {}) });
      }
    }
    if (d.timeScale) await globals.world.slowMotion(w.timeScale);
    if (d.weather) { await native(['_SET_WEATHER_TYPE_FROZEN', false]); await weather.set(w.weather.hash); if (w.weather.frozen) await native(['_SET_WEATHER_TYPE_FROZEN', true]); }
    if (d.clock || w.clock.seconds !== n.clock.seconds) rows.push(['SET_CLOCK_TIME', w.clock.hours, w.clock.minutes, w.clock.seconds ?? 0, false]);
    await native(...rows);
    if (d.wanted) await globals.law.setWanted(w.wanted);
    if (d.picture) {
      await quiet(op('look.timecycle', { clear: true })); if (n.picture.some(r => r.op === 'look.view') && !w.picture.some(r => r.op === 'look.view')) await quiet(op('look.view', { view: 'game' }));
      for (const r of w.picture) await send(r);
    }
    if (d.state) for (const k of d.state.split(', ')) if (w.state[k] === undefined) await globals.state.delete(k); else await globals.state.set(k, revive(w.state[k]));
  };
  const revive = v => (v && typeof v === 'object' ? (typeof v.$entity === 'string' ? K.wrap(v.$entity, 'entity') : Array.isArray(v) ? v.map(revive) : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, revive(x)]))) : v);
  const densities = spec => {
    const of = { SET_PED_DENSITY_MULTIPLIER_THIS_FRAME: 'people', SET_SCENARIO_PED_DENSITY_MULTIPLIER_THIS_FRAME: 'scenarioPeople', SET_VEHICLE_DENSITY_MULTIPLIER_THIS_FRAME: 'traffic', SET_PARKED_VEHICLE_DENSITY_MULTIPLIER_THIS_FRAME: 'parked' }, out = {};
    for (const st of spec.steps) { const k = of[K.nameOf(st.id) ?? '']; if (k) out[k] = asFloat(st.args[0]); }
    return out;
  };
  // A float in a request is a number, { f: number } or its bits.
  const asFloat = v => { if (typeof v === 'number') return v; if (v && typeof v === 'object') return Number(v.f ?? Object.values(v)[0]); const b = Buffer.alloc(4); b.writeUInt32LE(u32(v)); return round(b.readFloatLE(0), 3); };
  // What moves by itself or shows: last, when everything stands in place.
  const lastBack = async (w, n, d) => {
    if (d.effects) {
      const want = w.effects.map(e => canon(e.req)), have = n.effects.map(e => canon(e.req));
      for (const [i, e] of n.effects.entries()) if (!want.includes(have[i])) await quiet(op('fx.stop', { fx: e.fx, now: true }));
      for (const [i, e] of w.effects.entries()) if (!have.includes(want[i])) await send(e.req);
    }
    if (d.timeline) {
      if (n.timeline) await quiet(op('timeline.control', { action: 'stop' }));
      if (w.timeline) { const { script, op: _, ...body } = w.timeline.req, r = await op('timeline.start', body); await op('timeline.control', { timelineId: r.id, action: 'seek', seconds: w.timeline.seconds }); if (w.timeline.paused) await op('timeline.control', { timelineId: r.id, action: 'pause' }); }
    } else if (d.camera && !w.camera.moving) {
      if (!w.camera.active) await quiet(globals.cam.release());
      else {
        const { op: name, ...body } = w.camera.req ?? {}, off = c => metres(w.camera.pos, c.pos) > 0.03 || Math.abs(c.fov - w.camera.fov) > 0.2;
        let c = null;
        if (name) c = await quiet(op(name, body).then(() => op('camera.status', {})));
        if (!c?.pos || off(c)) await op('camera.set', { pos: w.camera.pos, rot: w.camera.rot, fov: w.camera.fov });
      }
    }
  };

  // A shot or a crash goes on frightening people after everything is back: whoever flees would run, or drive, out of the place
  // they were just given. So what frightened them is forgotten, fires that were not there go out, and until the scene stands
  // nobody listens to what goes on around. Each one's own setting for that comes back at the end.
  const hush = async (rec, now) => {
    const all = Object.entries(rec.entities).filter(([k, w]) => k !== 'player' && w.kind === 'ped' && !w.dead && now.entities[k]?.handle), afraid = all.filter(([k, w]) => now.entities[k].upset && !w.upset);
    await native(['REMOVE_ALL_SHOCKING_EVENTS', false], ...(now.world.fires > 0 && !rec.world.fires ? [['STOP_FIRE_IN_RANGE', rec.entities.player.pos, 120]] : []),
      ...all.map(([k]) => ['SET_BLOCKING_OF_NON_TEMPORARY_EVENTS', now.entities[k].handle, true]),
      // Cleared at once they would be thrown out of the car they sit in.
      ...afraid.map(([k]) => [now.entities[k].seat ? 'CLEAR_PED_TASKS' : 'CLEAR_PED_TASKS_IMMEDIATELY', now.entities[k].handle, true, true]));
  };
  const listenAgain = want => native(...Object.entries(want.entities).filter(([k, w]) => k !== 'player' && w.kind === 'ped' && !w.dead && w.deaf === false).map(([, w]) => ['SET_BLOCKING_OF_NON_TEMPORARY_EVENTS', w.handle, false]));
  // Compared while they are kept from listening: that is this call's own doing.
  const meanwhile = (want, now) => { for (const [k, w] of Object.entries(want.entities)) if (now.entities[k] && w.deaf === false) now.entities[k].deaf = false; return compare(want, now, true); };

  // One round over everything that differs. bad: { key: { facet: reason } }.
  const round1 = async (rec, now, c, bad) => {
    const jobs = Object.entries(c.entities).filter(([, d]) => !d.gone).map(([k, d]) => ({ k, d, w: rec.entities[k], n: now.entities[k], h: now.entities[k].handle }));
    const h = k => now.entities[k]?.handle, each = async (list, f) => await Promise.all(list.map(async x => { try { await f(x); } catch (e) { (bad[x.k] ??= []).push(String(e.message ?? e).slice(0, 160)); } }));
    // Life first: nothing else holds on somebody dead.
    const dead = jobs.filter(x => x.w.kind === 'ped' && x.n.dead && !x.w.dead);
    if (dead.length) { await native(...dead.flatMap(x => [['RESURRECT_PED', x.h], ['REVIVE_INJURED_PED', x.h], ['CLEAR_PED_TASKS_IMMEDIATELY', x.h, true, true], ['SET_ENTITY_HEALTH', x.h, x.w.health, 'none', false, false]])); await sleep(200); for (const x of dead) { x.d.condition ??= 'after death'; x.d.action ??= 'after death'; x.d.place ??= 'after death'; } }
    await native(...jobs.filter(x => x.w.kind === 'ped' && x.n.knockedOut && !x.w.knockedOut && !x.n.dead).flatMap(x => [['REVIVE_INJURED_PED', x.h], ['CLEAR_PED_TASKS_IMMEDIATELY', x.h, true, true]]));
    for (const x of jobs) if (x.d.upset) { x.d.action ??= 'was afraid'; x.d.place ??= 'was afraid'; if (x.w.seat) x.d.seat ??= 'was afraid'; }
    // Out of seats and off ties that were not there. Leaving a seat ends what they do.
    await native(...jobs.filter(x => x.d.seat && x.n.seat).map(x => ['CLEAR_PED_TASKS_IMMEDIATELY', x.h, true, true]), ...jobs.filter(x => x.d.attached && x.n.attached).map(x => ['DETACH_ENTITY', x.h, true, true]));
    // Told to stop, or to do something else: the old goes first, so that it does not go on underneath.
    await native(...jobs.filter(x => x.d.action && x.n.action?.going && !(x.w.action?.going)).map(x => ['CLEAR_PED_TASKS_IMMEDIATELY', x.h, true, true]));
    await each(jobs, async x => { const e = x.k === 'player' ? me : K.wrap(x.h, x.w.kind); await FIX[x.w.kind](e, x.w, x.n, x.d, x.h); await FIX.any(e, x.w, x.n, x.d, x.h); });
    // Everything into place in one frame, so that nothing is pushed by a neighbour that is still on its way.
    const loose = jobs.filter(x => !x.w.seat && !x.w.attached && (x.w.kind === 'vehicle' || x.d.place || x.d.seat || x.d.attached || x.d.frozen));
    // What was at rest is put back at rest: held for a moment, it sleeps when it is let go. The game makes cars that sleep a
    // little above the ground, and one that is only placed there would fall, and roll off something it touched.
    const resting = loose.filter(x => x.w.kind !== 'ped' && !x.w.vel && !x.w.frozen);
    await native(...loose.flatMap(x => [...(x.n.frozen ? [['FREEZE_ENTITY_POSITION', x.h, false]] : []), ['SET_ENTITY_COORDS_NO_OFFSET', x.h, x.w.pos, false, false, false, -1], ['SET_ENTITY_ROTATION', x.h, K.fromDeg(x.w.rot), 2, true], ...(x.w.kind === 'ped' ? [] : [['SET_ENTITY_VELOCITY', x.h, [0, 0, 0]], ['SET_ENTITY_ANGULAR_VELOCITY', x.h, [0, 0, 0]]]), ...(x.w.frozen || resting.includes(x) ? [['FREEZE_ENTITY_POSITION', x.h, true]] : [])]));
    await native(...jobs.filter(x => x.d.frozen && !loose.includes(x)).map(x => ['FREEZE_ENTITY_POSITION', x.h, x.w.frozen]));
    await each(jobs.filter(x => x.w.seat && (x.d.seat || x.d.life)), async x => { const v = h(x.w.seat.vehicle) ?? x.w.seat.vehicle; await K.wrap(v, 'vehicle').put(x.k === 'player' ? me : K.wrap(x.h, 'ped'), x.w.seat.seat ?? 'any'); x.d.side ??= 'after the seat'; });
    await each(jobs.filter(x => x.w.attached && x.d.attached), async x => {
      if (x.w.attached.how) return await send(x.w.attached.how);
      await op('entity.attach', { entity: x.h, to: h(x.w.attached.to) ?? x.w.attached.to, offset: [0, 0, 0], rot: [0, 0, 0] });
      throw new GtaError('how it hung was not on record: it hangs at the middle');
    });
    // Sides after seats: the player's passengers become allies when they are put in.
    await native(...jobs.filter(x => x.d.side).map(x => ['SET_PED_RELATIONSHIP_GROUP_HASH', x.h, u32(x.w.side)]), // More than they can have now does not hold: the most goes up first.
      ...jobs.filter(x => x.d.health && !x.w.dead && x.w.kind === 'ped' && x.w.health > x.n.most).map(x => ['SET_PED_MAX_HEALTH', x.h, x.w.most]), ...jobs.filter(x => (x.d.health || x.d.life) && !x.w.dead && x.w.kind !== 'vehicle').map(x => ['SET_ENTITY_HEALTH', x.h, x.w.health, 'none', false, false]), ...jobs.filter(x => x.d.life && x.w.dead).map(x => ['SET_ENTITY_HEALTH', x.h, 0, 'none', false, false]));
    await each(jobs.filter(x => x.w.kind === 'ped' && x.w.action?.going && !x.w.dead && (x.d.action || x.d.place || x.d.seat)), async x => { const r = x.w.action.req; if (r.op === 'anim.play') await play(r, x.w.action); else await send(r); });
    if (resting.length) { await sleep(60); await native(...resting.map(x => ['FREEZE_ENTITY_POSITION', x.h, false])); }
    await native(...jobs.filter(x => x.w.vel && x.w.kind !== 'ped').map(x => ['SET_ENTITY_VELOCITY', x.h, x.w.vel]));
  };

  // To the floor nearest to the place, which waits until the world there is loaded: straight to the point fails in a game that
  // was just started, where nothing is loaded yet. A place without a floor (in the air, on a prop) is held until it is there.
  // The exact spot follows with everybody else's.
  const travel = async at => {
    try { await me.teleport(at, { layer: 'nearest' }); } catch (e) {
      if (/stopped|not reachable|went away/i.test(e?.message ?? '')) throw e;
      await me.teleport(at, { exact: true, air: true });
    }
  };

  const back = async (name, opts = {}) => {
    const call = 'scene.back', t = Date.now(); K.online(call); given(opts, ['added'], call);
    const { added = 'remove' } = opts;
    if (!['remove', 'keep'].includes(added)) throw new GtaError(`scene.back: added is "remove" (what was made since goes) or "keep", not ${JSON.stringify(added)}.`);
    const kept = K.load(K.named(name, call), call), another = kept.run !== K.run();
    // In another run of the game, or far off, the ground has to load before anything is put on it.
    const at = kept.entities.player.pos, [here, list] = await Promise.all([me.pos(), K.mine()]), far = metres(here, at) > FAR;
    if (far) await travel(at);
    let now = await look(kept, far ? {} : { list }), rec = translate(kept, now), c = compare(rec, now);
    // The way back from this: what stands now is kept too. It has been read already, so it costs nothing.
    if (kept.name !== K.AUTO && Object.keys(told(rec, now, c)).length) { const was = { ...now, entities: Object.fromEntries(Object.entries(now.entities).filter(([, e]) => !e.gone)) }; K.write(record(K.AUTO, was)); }
    const asItself = new Set(), anew = [], bad = {}, first = told(rec, now, c), touched = Object.keys(c.entities);
    const removed = [], stayed = [];
    if (touched.length) await hush(rec, now);
    if (c.added.length && added === 'remove') {
      await Promise.all(c.added.map(async k => {
        const e = now.entities[k], who = called(e, k), info = await quiet(op('entity.inspect', { entity: e.handle }));
        // Somebody else may play in the same game: what they made is theirs.
        if (info?.client && s.h.client && info.client !== s.h.client) { stayed.push(`${who} (made by ${info.client})`); return; }
        const r = await quiet(K.wrap(e.handle, e.kind).delete({ force: true })); (r?.deleted ? removed : stayed).push(who);
      }));
    }
    if (Object.keys(c.world).length || rec.world.clock.seconds !== now.world.clock.seconds) await worldBack(rec.world, now.world, c.world).catch(e => { bad.world = [String(e.message ?? e).slice(0, 160)]; });
    const missing = Object.entries(c.entities).filter(([k, d]) => d.gone && k !== 'player');
    if (missing.length) {
      const wrecks = missing.map(([k]) => now.entities[k].wreck).filter(Boolean);
      if (wrecks.length) {
        await native(...Object.values(now.entities).filter(e => e.kind === 'ped' && !e.gone && e.seat && missing.some(([k]) => k === e.seat.vehicle)).map(e => ['CLEAR_PED_TASKS_IMMEDIATELY', e.handle, true, true]));
        await Promise.all(wrecks.map(h => quiet(K.wrap(h, 'entity').delete({ force: true }))));
      }
      await Promise.all(missing.map(async ([k]) => { try { const m = await make(rec.entities[k], k); kept.entities[k].was = kept.entities[k].handle; kept.entities[k].fresh = m.handle; anew.push(k); } catch (e) { bad[k] = [String(e.message ?? e).slice(0, 160)]; } }));
      // Someone new has to be there for the game to dress and seat them.
      await sleep(250);
    }
    const lost = Object.keys(kept.entities).filter(k => k !== 'player' && c.entities[k]?.gone && !anew.includes(k));
    // From here on the scene is the entities of now, under the same keys.
    const live = { ...kept, run: K.run(), entities: Object.fromEntries(Object.entries(rec.entities).filter(([k]) => !lost.includes(k)).map(([k, e]) => [k, { ...e, handle: k === 'player' ? now.entities.player.handle : kept.entities[k].fresh ?? now.entities[k].handle }])) };
    const map = new Map(Object.entries(rec.entities).filter(([k]) => live.entities[k] && low(live.entities[k].handle) !== low(rec.entities[k].handle)).map(([k, e]) => [low(e.handle), live.entities[k].handle]));
    let want = map.size ? { ...remap({ ...rec, entities: live.entities }, map), run: K.run() } : { ...live, world: rec.world };
    if (another) for (const e of Object.values(want.entities)) delete e.outfit;  // an outfit's number is of the run it was saved in
    let passes = 0, left;
    try { for (; passes < PASSES; passes++) {
      if (passes || missing.length) { now = await look(want); c = passes ? meanwhile(want, now) : compare(want, now); if (!passes) await hush(want, now); }

      const stuck = passes > 0 && same(told(want, now, left), told(want, now, c));  // what a round did not move, another will not
      left = c; if (stuck || (!Object.keys(c.entities).length && !Object.keys(c.world).length)) break;
      for (const k of Object.keys(bad)) if (passes && k !== 'world' && !lost.includes(k)) delete bad[k];
      if (passes) await quiet(worldBack(want.world, now.world, c.world));
      await round1(want, now, c, bad);
      await lastBack(want.world, now.world, c.world).catch(e => { (bad.world ??= []).push(String(e.message ?? e).slice(0, 160)); });
      await sleep(120);
    } } finally { if (touched.length) await quiet(listenAgain(want)); }
    if (passes === PASSES) { now = await look(want); left = meanwhile(want, now); }
    // The file names the entities as they are called from now on.
    if (another || anew.length) { if (another) { await quiet(keepOutfits({ entities: Object.fromEntries(Object.entries(want.entities).filter(([k]) => !left.entities[k]?.worn)) }, null)); } const { fresh, was, ...file } = { ...want, name: kept.name, at: kept.at, run: K.run() }; for (const k of lost) file.entities[k] = { ...rec.entities[k] }; K.write(file); }
    for (const k of touched) if (!anew.includes(k) && !lost.includes(k)) asItself.add(k);
    const nameIt = k => called(kept.entities[k], k), still = {};
    for (const k of lost) still[nameIt(k)] = `is gone, and could not be made anew: ${bad[k]?.join('; ')}`;
    for (const [k, d] of Object.entries(left.entities)) if (!lost.includes(k)) still[nameIt(k)] = [...Object.entries(d).map(([f, why]) => (why ? `${f}: ${why}` : f)), ...(bad[k] ?? [])].join('; ');
    for (const [k, why] of Object.entries(left.world)) still[k] = why; if (bad.world && Object.keys(left.world).length) still.world = bad.world.join('; ');
    const ok = !Object.keys(still).length && !(stayed.length && added === 'remove' && stayed.some(x => !/made by/.test(x)));
    return {
      scene: kept.name, ...(Object.keys(first).length ? {} : { same: true }), ...(asItself.size ? { asItself: [...asItself].map(nameIt) } : {}), ...(anew.length ? { madeAnew: anew.map(nameIt) } : {}), ...(removed.length ? { removed } : {}), ...(stayed.length ? { stayed } : {}),
      ...(added === 'keep' && c.added.length ? { addedStays: c.added.map(k => called(now.entities[k], k)) } : {}), ...(first.world ? { world: Object.keys(first.world) } : {}), ...(Object.keys(still).length ? { left: still } : {}), ...lacks(rec, left),
      ...(another ? { fromAnotherSession: true } : {}), before: K.AUTO, passes, ms: Date.now() - t, state: ok ? 'verified' : 'partial', ...(ok ? {} : { reason: 'not everything is as it was: see left' }),
    };
  };

  const kept = async () => K.all().map(r => ({ scene: r.name, keptAt: new Date(r.at).toISOString(), ...count(r), thisSession: !s.offline && !!s.h?.pid && r.run === K.run() }));
  const forget = async name => { const rec = K.load(K.named(name, 'scene.forget'), 'scene.forget'); if (!s.offline && s.h?.pid) await quiet(release(rec)); fs.rmSync(K.fileOf(rec.name), { force: true }); return { forgotten: rec.name, left: K.all().length, state: 'verified' }; };
  return { keep, back, changes, kept, forget };
}
