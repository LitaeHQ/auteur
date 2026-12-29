// scene.keep and scene.back: a scene remembered, and put back as often as wanted.
//
// A scene is what Auteur made or a script named, the player and what they sit in, the camera, the clock and weather, the
// police, and what runs by itself: jobs, effects, a timeline. Everything is read at once: requests that are sent together
// travel together, so a scene of twenty things is a handful of trips to the game. Putting back reads again, compares
// (scene_diff.mjs) and touches only what differs, reads once more, and does over what did not take the first time.
//
// What the game tells about itself is read. What it has no getter for (which clip, which scenario, which material) is the
// last request a client sent about it, which the addon keeps (addon/src/engine/scene_state.cpp).
//
// A kept scene is one file in the data folder. Handles mean nothing in another run of the game, so the file says which run
// they are of, and holds enough to make every entity anew. Afterwards the file names the new ones.
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { lastAction, lookOf, requests, same, canon } from './scene_diff.mjs';

const DATA = process.env.AUTEUR_DATA || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
const FOLDER = path.join(DATA, 'scenes'), FORMAT = 1;
const BARE_HANDS = '0xA2719263', DEG = 180 / Math.PI, AUTO = 'before the last back';
const u32 = v => (typeof v === 'string' && /^-?0x/i.test(v) ? Number(BigInt.asUintN(32, BigInt(v))) : Number(v) >>> 0);
const hex = v => '0x' + (u32(v) >>> 0).toString(16).toUpperCase().padStart(8, '0');
const low = h => String(h ?? '').toLowerCase();

export function sceneKeep(ctx, weather) {
  const { E, s, req, op, calls, sleep, me, handleOf, globals, GtaError, Ped, Vehicle, Entity, round } = ctx;
  const nameOf = id => E.natives.byId(id)?.name;
  const online = what => { if (s.offline || !s.h || !s.h.pid) throw new GtaError(`${what} needs a running game, and the game is not reachable.`); };
  const run = () => `${s.h.pid}-${Number(s.h.started) || 0}`;
  const wrap = (handle, kind) => (kind === 'vehicle' ? new Vehicle(handle) : kind === 'ped' ? new Ped(handle) : new Entity(handle));
  const quiet = p => Promise.resolve(p).catch(e => { if (/stopped|not reachable|went away/i.test(e?.message ?? '')) throw e; return null; });
  // The game takes and gives rotations in radians; the simulator takes them so and answers in degrees.
  const toDeg = v => (s.h.simulator ? v : v.map(x => x * DEG)), fromDeg = v => v.map(x => x / DEG);

  // ---- the files ----
  const fileOf = name => path.join(FOLDER, createHash('sha256').update(name.toLowerCase()).digest('hex').slice(0, 24) + '.json');
  const write = rec => {
    const file = fileOf(rec.name), fresh = `${file}.${process.pid}-${randomUUID()}.new`;
    try { fs.mkdirSync(FOLDER, { recursive: true }); fs.writeFileSync(fresh, JSON.stringify(rec)); fs.renameSync(fresh, file); }
    catch (e) { fs.rmSync(fresh, { force: true }); throw new GtaError(`The scene "${rec.name}" could not be written: ${e.code ?? e.message}`); }
  };
  const all = () => {
    let files = [];
    try { files = fs.readdirSync(FOLDER).filter(f => f.endsWith('.json')); } catch { /* none kept yet */ }
    return files.map(f => { try { return JSON.parse(fs.readFileSync(path.join(FOLDER, f), 'utf8')); } catch { return null; } }).filter(r => r?.format === FORMAT).sort((a, b) => b.at - a.at);
  };
  const load = (name, call) => {
    let rec = null;
    try { rec = JSON.parse(fs.readFileSync(fileOf(name), 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw new GtaError(`${call}: the file of "${name}" cannot be read: ${e.message}`); }
    if (rec?.format === FORMAT) return rec;
    const there = all().map(r => `"${r.name}"`);
    throw new GtaError(`${call}: no scene "${name}" is kept. ${there.length ? `Kept: ${there.slice(0, 12).join(', ')}.` : `None is: scene.keep("${name}") keeps the one that stands now.`}`);
  };
  const named = (name, call) => { if (typeof name !== 'string' || !name.trim() || name.length > 80) throw new GtaError(`${call}: a name for the scene, 1 to 80 characters.`); return name.trim(); };

  // ---- who belongs to the scene ----
  const mine = async () => {
    const r = await req('entity.find', { limit: 512, sort: 'oldest' });
    return (r?.value?.entities ?? []).map(x => ({ handle: x.handle, id: x.id, kind: x.kind, model: x.model, name: x.name, tags: x.tags ?? [], source: x.source, owner: x.owner }));
  };
  const others = async (around, already) => {
    const has = new Set(already.map(x => low(x.handle)));
    if (around === undefined) return [];
    const found = await globals.world.scan({ radius: around });
    return [...(found.vehicles ?? []).map(v => [v, 'vehicle']), ...(found.peds ?? []).map(p => [p, 'ped'])].filter(([e]) => e.handle && !has.has(low(e.handle)) && low(e.handle) !== low(s.player))
      .map(([e, kind]) => ({ handle: e.handle, kind, tags: [], owner: 'ambient' }));
  };

  // ---- reading ----
  const VEHICLE_SEATS = [-1, 0, 1, 2, 3, 4, 5, 6];
  const asked = {
    any: h => [['exists', 'DOES_ENTITY_EXIST', h], ['pos', 'GET_ENTITY_COORDS', h, false], ['rot', 'GET_ENTITY_ROTATION', h, 2], ['speed', 'GET_ENTITY_SPEED', h], ['modelNow', 'GET_ENTITY_MODEL', h], ['health', 'GET_ENTITY_HEALTH', h], ['dead', 'IS_ENTITY_DEAD', h],
      ['frozen', '_IS_ENTITY_FROZEN', h], ['visible', 'IS_ENTITY_VISIBLE', h], ['noCollision', 'GET_ENTITY_COLLISION_DISABLED', h], ['damageable', 'GET_ENTITY_CAN_BE_DAMAGED', h], ['alpha', 'GET_ENTITY_ALPHA', h], ['attachedTo', 'GET_ENTITY_ATTACHED_TO', h]],
    ped: h => [['most', 'GET_ENTITY_MAX_HEALTH', h, false], ['wears', '_GET_EQUIPPED_OUTFIT_FOR_PED', h], ['using', 'GET_VEHICLE_PED_IS_USING', h, false], ['drunk', '_HOW_DRUNK_IS_PED', h], ['wet', '_GET_PED_WETNESS_AMOUNT', h], ['sweat', '_GET_PED_SWEAT', h], ['cuffed', 'IS_PED_CUFFED', h], ['flees', 'IS_PED_FLEEING', h], ['fights', 'IS_PED_IN_COMBAT', h, 'none'], ['cowers', '_IS_PED_COWERING', h], ['deaf', '_GET_BLOCKING_OF_NON_TEMPORARY_EVENTS', h], ['side', 'GET_PED_RELATIONSHIP_GROUP_HASH', h]],
    vehicle: h => [['engine', 'GET_IS_VEHICLE_ENGINE_RUNNING', h], ['lock', 'GET_VEHICLE_DOOR_LOCK_STATUS', h], ['siren', 'IS_VEHICLE_SIREN_ON', h], ['alarm', 'IS_VEHICLE_ALARM_ACTIVATED', h], ['body', 'GET_VEHICLE_BODY_HEALTH', h], ['engineHealth', 'GET_VEHICLE_ENGINE_HEALTH', h], ['tank', 'GET_VEHICLE_PETROL_TANK_HEALTH', h],
      ['dents', '_DOES_VEHICLE_HAVE_ANY_VISIBLE_DAMAGE', h], ['burning', 'IS_ENTITY_ON_FIRE', h], ...[0, 1, 2, 3, 4, 5].flatMap(d => [[`door${d}`, 'GET_VEHICLE_DOOR_ANGLE_RATIO', h, d], [`bad${d}`, '_IS_VEHICLE_DOOR_BROKEN', h, d], [`tyre${d}`, 'IS_VEHICLE_TYRE_BURST', h, d, false]]),
      ...[0, 1, 2, 3].map(w => [`window${w}`, 'IS_VEHICLE_WINDOW_INTACT', h, w]), ...VEHICLE_SEATS.map(i => [`seat${i}`, 'GET_PED_IN_VEHICLE_SEAT', h, i])],
    object: h => [['tint', 'GET_OBJECT_TINT_INDEX', h]],
  };
  // Many natives of many entities: 1,800 at most in one request, all in the same frame or the next.
  const natives = async rows => {
    const parts = [];
    for (let i = 0; i < rows.length; i += 1800) parts.push(rows.slice(i, i + 1800));
    return (await Promise.all(parts.map(p => calls(p.map(([, name, ...args]) => ({ name, args })))))).flat();
  };
  // The addon answers about 512 at most in one request.
  const notesOf = async handles => {
    const parts = [];
    for (let i = 0; i < handles.length; i += 512) parts.push(handles.slice(i, i + 512));
    return (await Promise.all(parts.map(entities => op('scene.notes', { entities })))).flatMap(r => r.entities ?? []);
  };
  const handleIn = v => (v && typeof v === 'object' ? v.handle : typeof v === 'string' && /:/.test(v) ? v : null) || null;

  // who: [{ key, handle, kind, ... }]. Gives a record per key; a thing that is gone has { gone: true }.
  const readEntities = async who => {
    const rows = who.flatMap(w => [...asked.any(w.handle), ...(asked[w.kind] ?? asked.object)(w.handle)].map(r => ({ w, r })));
    const ops = w => {
      const entity = w.handle, v = name => (name === null ? null : quiet(op(name, { entity })));
      if (w.kind === 'ped') return { worn: quiet(op('outfit', { do: 'worn', entity })), person: quiet(condition(entity)), face: v('face.read'), settings: v('settings.read'), ammo: v('ammo'), hand: quiet(op('ped.ammo', { ped: entity, weapon: BARE_HANDS })), scenario: quiet(op('ped.scenarioState', { ped: entity })) };
      if (w.kind === 'vehicle') return { snap: quiet(new Vehicle(entity).snapshot()), dirtNow: quiet(new Vehicle(entity).dirt()), settings: v('settings.read'), handlingNow: v('handling.get'), plateNow: v('vehicle.plate') };
      return { box: v('bounds.get'), settings: v('settings.read') };
    };
    const condition = async entity => { const p = new Ped(entity), [c, w] = await Promise.all([p.condition(), p.walkStyle()]); return { ...c, walk: w.style }; };
    const began = Date.now(), pending = who.map(ops);
    const [values, notes, books, ...facets] = await Promise.all([
      natives(rows.map(x => x.r)), notesOf(who.map(w => w.handle)), quiet(op('materials.overrides', {})),
      ...pending.map(async o => Object.fromEntries(await Promise.all(Object.entries(o).map(async ([k, p]) => [k, await p])))),
    ]);
    const seen = Object.fromEntries(who.map(w => [w.key, {}]));
    rows.forEach(({ w, r }, i) => { seen[w.key][r[0]] = values[i]; });
    const noteOf = new Map(notes.map(n => [low(n.handle), n.notes]));
    const seats = new Map();
    for (const w of who) if (w.kind === 'vehicle') for (const i of VEHICLE_SEATS) { const p = handleIn(seen[w.key][`seat${i}`]); if (p) seats.set(low(p), { vehicle: low(w.handle), seat: i }); }

    const out = {};
    who.forEach((w, i) => {
      const v = seen[w.key], f = facets[i] ?? {}, own = noteOf.get(low(w.handle)) ?? [];
      if (!v.exists) { out[w.key] = { gone: true, kind: w.kind }; return; }
      const parent = handleIn(v.attachedTo), look = requests(own, 'look', nameOf);
      const r = {
        kind: w.kind, handle: w.handle, model: hexModel(v.modelNow) ?? w.model, pos: v.pos, rot: toDeg(v.rot ?? [0, 0, 0]).map(x => round(x, 3)), speed: v.speed, health: v.health, dead: !!v.dead, frozen: !!v.frozen, visible: !!v.visible, solid: !v.noCollision, damageable: !!v.damageable, alpha: alphaAsked(own),
        look, sets: requests(own, 'setting', nameOf),
        attached: parent ? { to: low(parent), how: tie(own) } : null,
      };
      const mats = (books?.overrides ?? []).filter(o => low(o.entity) === low(w.handle) && o.kind !== 'instance_clone').map(o => [o.kind, o.shaderHash, o.paramHash ?? null, o.kind === 'param' ? o.current : null]);
      r.materials = mats.map(canon).sort();
      const st = f.settings;
      if (w.kind === 'ped') {
        if (f.worn) r.worn = f.worn.pieces.map(p => p.item);
        // The ready-made look they were dressed from: the same number in every run of the game, also when a piece came off since.
        // The pieces alone say neither how faded the cloth is nor the color of the hair.
        if (u32(hex(v.wears) ?? 0)) { r.lookId = hex(v.wears); const from = own.filter(n => n.req.op === 'looks.apply').pop()?.req.donorModel; if (from) r.lookOf = from; }
        r.most = v.most;
        if (f.person) { const p = f.person; r.condition = { drunk: p.drunk, wet: p.wet, sweat: p.sweat, limp: p.limp, marks: p.marks }; r.walk = p.walk; r.knockedOut = p.knockedOut; }
        r.cuffed = !!v.cuffed; if (w.key !== 'player') { r.upset = !!(v.flees || v.fights || v.cowers); r.deaf = !!v.deaf; } r.side = hex(v.side);
        // The game gives faces of its own to somebody who is afraid: only one that a script asked for is the scene's.
        if (f.face) r.mood = moodAsked(own) ? hex(f.face.mood) : 'their own';
        if (st) r.settings = pick(st, ['keepTask', 'canRagdoll', 'ragdollFromPlayerImpact', 'combatAbility', 'combatRange', 'targetLoss', 'knockedOffVehicle', 'driverAbility', 'driverAggressiveness', 'policeIgnore']);
        if (f.ammo) r.weapons = (f.ammo.weapons ?? []).map(x => ({ weapon: hex(x.weapon), rounds: x.rounds, total: x.total })).sort((a, b) => (a.weapon < b.weapon ? -1 : 1));
        if (f.hand) r.inHand = /^0x/i.test(f.hand.current ?? '') && u32(f.hand.current) !== u32(BARE_HANDS) ? hex(f.hand.current) : null;
        const veh = handleIn(v.using);
        r.seat = veh ? seats.get(low(w.handle)) ?? { vehicle: low(veh), seat: null } : null;
        r.action = lastAction(own, nameOf);
        r.scenario = f.scenario?.active ? f.scenario.type : null;
      } else if (w.kind === 'vehicle') {
        Object.assign(r, { engine: !!v.engine, locked: Number(v.lock) > 1, lockStatus: Number(v.lock), siren: !!v.siren, alarm: !!v.alarm });
        r.damage = { body: round(v.body, 3), engine: round(v.engineHealth, 3), tank: round(v.tank, 3), visible: !!v.dents, burning: !!v.burning, tyres: [0, 1, 2, 3, 4, 5].filter(d => v[`tyre${d}`]), brokenDoors: [0, 1, 2, 3, 4, 5].filter(d => v[`bad${d}`]) };
        r.windows = [0, 1, 2, 3].map(d => !!v[`window${d}`]); r.doors = [0, 1, 2, 3, 4, 5].map(d => round(Number(v[`door${d}`]) || 0, 3));
        const snap = f.snap?.value?.snapshot;
        if (snap) r.garage = snap;
        if (f.dirtNow) { const d = f.dirtNow.value ?? f.dirtNow; r.dirt = d.level ?? d.dirt ?? (typeof d === 'number' ? d : undefined); }
        if (st?.lamps) { const l = st.lamps; r.lights = { on: l.held.headlights ? l.on.headlights : 'auto', indicators: l.on.hazard ? 'hazard' : l.on.left ? 'left' : l.on.right ? 'right' : 'off', inside: !!l.on.cabin }; }
        if (f.handlingNow?.handling) r.handling = f.handlingNow.handling;
        if (f.plateNow) r.plate = f.plateNow.text ?? f.plateNow.plate;
      } else {
        r.tint = v.tint;
        if (f.box?.scale) r.scale = [].concat(f.box.scale).map(x => round(x, 4));
      }
      out[w.key] = r;
    });

    // Where a clip is, and which way something moves: a second look, for those only.
    const clips = Object.values(out).filter(r => r.action?.req.op === 'anim.play'), going = Object.values(out).filter(r => !r.gone && r.speed > 0.3 && !r.attached && !r.seat);
    if (clips.length || going.length) {
      if (going.length && Date.now() - began < 60) await sleep(40);
      const got = await natives([
        ...clips.flatMap(r => { const a = r.action.req, k = [clipKey(a.dict), clipKey(a.clip)]; return [['on', 'IS_ENTITY_PLAYING_ANIM', r.handle, ...k, 1], ['at', 'GET_ENTITY_ANIM_CURRENT_TIME', r.handle, ...k]]; }),
        ...going.flatMap(r => [['fwd', 'GET_OFFSET_FROM_ENTITY_IN_WORLD_COORDS', r.handle, [0, 1, 0]], ['pos', 'GET_ENTITY_COORDS', r.handle, false]]),
      ]);
      clips.forEach((r, i) => { r.action.going = !!got[i * 2]; if (r.action.going) r.action.phase = round(Number(got[i * 2 + 1]) || 0, 4); });
      going.forEach((r, i) => {
        // Its direction is the way it went between the two looks; when that is too short to tell, the way it faces.
        const at = clips.length * 2 + i * 2, d = got[at + 1].map((x, k) => x - r.pos[k]), n = Math.hypot(...d), ahead = got[at].map((x, k) => x - got[at + 1][k]);
        r.vel = (n > 0.05 ? d.map(x => x / n) : ahead).map(x => round(x * r.speed, 3));
      });
    }
    for (const r of Object.values(out)) if (r.action && r.action.going === undefined) r.action.going = r.action.req.op === 'ped.scenario' || r.action.req.op === 'scenario.use' ? !!r.scenario : true;
    return out;
  };
  const hexModel = m => (m === null || m === undefined ? undefined : typeof m === 'number' ? '0x' + m.toString(16).toUpperCase() : String(m));
  const clipKey = v => (/^0x[0-9a-f]+$/i.test(String(v)) ? Number(v) : { joaat: String(v) });
  const pick = (o, keys) => Object.fromEntries(keys.filter(k => o[k] !== undefined && o[k] !== null).map(k => [k, o[k]]));
  // How clear it was made: the game's own number moves by itself as things fade in and out with distance.
  const alphaAsked = notes => {
    let alpha = 255;
    for (const { req: r } of notes) {
      if (r.op === 'entity.appearance') { if (r.resetAlpha) alpha = 255; else if (r.alpha !== undefined) alpha = Number(r.alpha); }
      else if (r.op === 'call') { const n = nameOf(r.id); if (n === 'RESET_ENTITY_ALPHA') alpha = 255; else if (n === 'SET_ENTITY_ALPHA') alpha = Number(r.args[2]); }
    }
    return alpha;
  };
  const moodAsked = notes => { const last = notes.filter(n => n.req.op === 'face.mood').pop(); return !!last && !/^(clear|reset|release)$/.test(last.req.do ?? '') && !!last.req.mood; };
  // The last request that hung it on something, without who.
  const tie = notes => { const last = [...notes].reverse().find(n => n.req.op === 'entity.attach' || (n.req.op === 'call' && /ATTACH_ENTITY/.test(nameOf(n.req.id) ?? ''))); return last ? last.req : null; };

  const readWorld = async where => {
    const stateNow = async () => { const o = {}; for (const k of await globals.state.keys()) o[k] = packed(await globals.state.get(k)); return o; };
    const [clock, w, frozen, few, jobs, camera, effects, notes, state] = await Promise.all([
      globals.game.clock(), weather.read(), quiet(globals.world.field('weather.frozen')), natives([['wanted', 'GET_PLAYER_WANTED_LEVEL', 'player'], ['scale', '_GET_SCRIPT_TIME_SCALE'], ['seconds', 'GET_CLOCK_SECONDS'], ['fires', 'GET_NUMBER_OF_FIRES_IN_RANGE', where, 120]]),
      req('job.list', { spec: true }), quiet(op('camera.status', {})), quiet(op('fx.status', {})), op('scene.notes', { entities: ['world'] }), stateNow(),
    ]);
    const own = notes.entities?.[0]?.notes ?? [], going = (effects?.effects ?? []).filter(f => f.playing), fxReqs = own.filter(n => n.req.op === 'fx.start');
    const cam = camera?.active && camera.pos && camera.rot ? { active: true, pos: camera.pos, rot: camera.rot, fov: camera.fov, ...(camera.leaseHeld ? { heldBy: camera.heldBy } : {}) } : { active: false };
    const lastCam = own.filter(n => /^camera\./.test(n.req.op)).pop();
    if (cam.active && lastCam && lastCam.req.op !== 'camera.release') cam.req = lastCam.req;
    // One line per effect that still goes on. What was a burst is over, and is not made again.
    const effectsNow = going.map(f => ({ f, n: fxReqs.filter(n => (n.req.name ?? '') === (f.effect ?? '') || !n.req.name).pop() })).filter(x => x.n).map(x => ({ req: x.n.req, forS: x.f.forS, seconds: x.f.seconds, fx: x.f.fx }));
    let timeline = null;
    const tl = own.filter(n => n.req.op === 'timeline.start').pop();
    if (tl) { const st = await quiet(op('timeline.control', { action: 'status' })); if (st && /^(starting|playing|paused|holding)$/.test(st.playback)) timeline = { req: tl.req, seconds: st.seconds, paused: st.playback === 'paused' }; }
    if (timeline) cam.moving = true;
    return {
      clock: { ...clock, seconds: Number(few[2]) || 0 }, weather: { ...w, frozen: !!frozen?.value }, wanted: Number(few[0]) || 0, fires: Number(few[3]) || 0, timeScale: round(Number(few[1]) || 1, 3),
      camera: cam, picture: own.filter(n => /^look\./.test(n.req.op)).map(n => n.req), effects: effectsNow, timeline, state,
      jobs: (jobs.jobs ?? []).filter(j => j.state === 'running' && j.spec && !j.client?.startsWith('stay:')).map(j => ({ ...j.spec, fires: j.fires })),
    };
  };
  const packed = v => (v && typeof v === 'object' && !Array.isArray(v) ? (v.handle && v.kind ? { $entity: v.handle } : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, packed(x)]))) : Array.isArray(v) ? v.map(packed) : v);

  // The whole scene. known: Map(handle -> key), of the scene that is compared with.
  const readScene = async ({ list, known = new Map() } = {}) => {
    // The car the player sits in belongs to it, whoever made it.
    const [handle, mineNow, car] = await Promise.all([handleOf(me), list ?? mine(), me.vehicle()]), player = low(handle), at = new Set(mineNow.map(x => low(x.handle)));
    if (car && !at.has(low(car.handle))) mineNow.push({ handle: car.handle, kind: 'vehicle', tags: [], owner: 'ambient' });
    let n = 0;
    const used = new Set(known.values()), fresh = () => { let k; do k = 'e' + ++n; while (used.has(k)); used.add(k); return k; };
    const who = mineNow.filter(x => low(x.handle) !== player).map(x => ({ ...x, handle: low(x.handle), kind: ['ped', 'vehicle'].includes(x.kind) ? x.kind : 'object', key: known.get(low(x.handle)) ?? fresh() }));
    const [entities, world] = await Promise.all([readEntities([{ key: 'player', handle: player, kind: 'ped' }, ...who]), me.pos().then(readWorld)]);
    for (const w of who) if (!entities[w.key].gone) Object.assign(entities[w.key], { id: w.id, name: w.name, tags: w.tags, owner: w.owner, source: w.source, label: ctx.files.modelName(entities[w.key].model) || undefined });
    // Between records entities go by their key: a handle changes when one is made anew.
    const keys = new Map(Object.entries(entities).filter(([, r]) => r.handle).map(([k, r]) => [low(r.handle), k]));
    for (const r of Object.values(entities)) {
      if (r.seat) r.seat = { ...r.seat, vehicle: keys.get(r.seat.vehicle) ?? r.seat.vehicle };
      if (r.attached) r.attached = { ...r.attached, to: keys.get(r.attached.to) ?? r.attached.to };
    }
    return { entities, world };
  };

  // ---- the parts that put something back ----
  const batch = async steps => (steps.length ? await req('batch', { steps, stop_on_error: false }) : null);
  const send = async r => (r.op === 'call' ? await batch([r]) : await op(r.op, Object.fromEntries(Object.entries(r).filter(([k]) => k !== 'op')), { timeout: 20000 }));
  const native = async (...rows) => (rows.length ? await calls(rows.map(([name, ...args]) => ({ name, args }))) : []);
  const play = async (r, action) => {
    const { op: _, ...body } = r, left = Math.max(400, (body.durationMs ?? 5500) - (action.agoMs ?? 0));
    const loaded = await globals.anim.dictionary(body.dict, 'load');
    if (!loaded.value?.loaded) throw new GtaError(`the animation file ${body.dict} did not load`);
    try { return await op('anim.play', { ...body, action: 'play', phase: action.phase ?? 0, blendIn: 0, durationMs: Math.min(600000, Math.round(left)) }); }
    finally { await quiet(globals.anim.dictionary(body.dict, 'remove')); }
  };

  // The ready-made look of a record on somebody: its place in the model's list is asked for by its number.
  const wearLook = async (h, want) => {
    const list = await op('looks.list', want.lookOf ? { model: want.lookOf } : { ped: h }), index = (list.looks ?? []).find(x => u32(x.id) === u32(want.lookId))?.index;
    if (index !== undefined) await op('looks.apply', { ped: h, index, ...(want.lookOf ? { donorModel: want.lookOf } : {}) }, { timeout: 16000 });
  };
  // Somebody's clothes, by the pieces: what the game still has as a whole outfit goes on at once, in another run of the game
  // the look they were dressed from, and the rest piece by piece.
  const dress = async (h, want, had) => {
    let worn = had ?? [];
    const read = async () => (await op('outfit', { do: 'worn', entity: h })).pieces.map(p => p.item);
    const lacks = () => want.worn.filter(x => !worn.includes(x)), more = () => worn.filter(x => !want.worn.includes(x));
    if (want.outfit && lacks().length + more().length > 1) { await quiet(op('outfit', { do: 'apply', entity: h, outfit: want.outfit }, { timeout: 16000 })); worn = await read(); }
    else if (want.lookId && lacks().length + more().length > 1) { await quiet(wearLook(h, want)); worn = await read(); }
    for (let i = 0; i < 8 && (lacks().length || more().length); i++) {
      for (const x of more()) await quiet(op('outfit', { do: 'remove', entity: h, item: x }, { timeout: 8000 }));
      await Promise.all(lacks().map(item => quiet(req('metaped.equip', { ped: h, item }))));
      await sleep(i ? 400 : 150);
      worn = await read();
    }
  };

  const colour = (e, r) => ctx.dyes.put(e, r);

  // What each facet takes to be as it was. e: the entity, w: its record, n: how it is now, d: all that differs.
  const FIX = {
    ped: async (e, w, n, d, h) => {
      const jobs = [];
      if (d.worn) jobs.push(dress(h, w, n.worn));
      if (d.condition) jobs.push(e.condition({ drunk: w.condition.drunk, wet: w.condition.wet, sweat: w.condition.sweat, limp: w.condition.limp, clean: true, marks: w.condition.marks }));
      if (d.mood) jobs.push(e.mood(w.mood === 'their own' ? null : w.mood));
      if (d.cuffed) jobs.push(e.cuff(w.cuffed));
      if (d.weapons || d.inHand) jobs.push(arm(e, w, n, h));
      if (d.settings) {
        const k = Object.fromEntries(d.settings.split(', ').map(x => [x, w.settings[x]])), b = {}, rows = [];
        for (const [from, to] of [['combatAbility', 'ability'], ['combatRange', 'range'], ['targetLoss', 'targetLoss']]) if (k[from] !== undefined) b[to] = k[from];
        for (const [from, name] of [['keepTask', 'SET_PED_KEEP_TASK'], ['canRagdoll', 'SET_PED_CAN_RAGDOLL'], ['ragdollFromPlayerImpact', 'SET_PED_CAN_RAGDOLL_FROM_PLAYER_IMPACT'], ['knockedOffVehicle', 'SET_PED_CAN_BE_KNOCKED_OFF_VEHICLE'], ['driverAbility', 'SET_DRIVER_ABILITY'], ['driverAggressiveness', 'SET_DRIVER_AGGRESSIVENESS']])
          if (k[from] !== undefined) rows.push([name, h, k[from]]);
        if (k.policeIgnore !== undefined) rows.push(['SET_POLICE_IGNORE_PLAYER', 'player', !!k.policeIgnore]);
        jobs.push(native(...rows)); if (Object.keys(b).length) jobs.push(e.behavior(b));
      }
      await together(jobs);
      if (d.walk) await e.walkStyle(w.walk === 'normal' ? null : w.walk);
    },
    vehicle: async (e, w, n, d, h) => {
      const whole = r => !r.tyres.length && !r.brokenDoors.length && !r.visible;
      // Repair takes everything off, also what was kept: only when something is broken that was not, or the other way round.
      const x0 = w.damage, y0 = n.damage, worse = ['body', 'engine', 'tank'].some(p => y0[p] < x0[p] - 0.01);
      const hurt = d.life || (d.windows && w.windows.some((v, i) => v && !n.windows[i])) || (d.damage && (worse || (y0.visible && !x0.visible) || y0.burning || !same(x0.tyres, y0.tyres) || !same(x0.brokenDoors, y0.brokenDoors)));
      if (hurt) {
        await e.repair();
        const x = w.damage, rows = [...x.tyres.map(t => ['SET_VEHICLE_TYRE_BURST', h, t, true, 1000]), ...x.brokenDoors.map(t => ['SET_VEHICLE_DOOR_BROKEN', h, t, true])];
        await native(...rows);
      }
      if (d.damage || d.health || hurt) {
        // The game reads back another number than it was given: body and engine by a line of their own (measured), the tank as
        // it is. What is still off after that is taken away once. The health of a car follows its engine and tank.
        const NAMES = { body: 'BODY_HEALTH', engine: 'ENGINE_HEALTH', tank: 'PETROL_TANK_HEALTH' }, GIVE = { body: v => (v - 0.2) / 0.8, engine: v => 0.8 + 0.2 * v, tank: v => v };
        const parts = Object.keys(NAMES), last = {}, off = {};
        for (const p of parts) last[p] = Math.max(0, Math.min(1, GIVE[p](w.damage[p])));
        const put = list => native(...list.map(p => [`SET_VEHICLE_${NAMES[p]}`, h, last[p]]));
        const got = await native(...parts.map(p => [`GET_VEHICLE_${NAMES[p]}`, h])), low = parts.filter((p, i) => Math.abs(got[i] - w.damage[p]) > 0.004);
        if (low.length) {
          await put(low);
          (await native(...low.map(p => [`GET_VEHICLE_${NAMES[p]}`, h]))).forEach((v, i) => { off[low[i]] = w.damage[low[i]] - v; });
          const again = low.filter(p => Math.abs(off[p]) > 0.004);
          for (const p of again) last[p] = Math.max(0, Math.min(1, last[p] + off[p]));
          if (again.length) await put(again);
        }
        const [life] = await native(['GET_ENTITY_HEALTH', h]);
        if (Math.abs(life - w.health) > 1) await native(['SET_ENTITY_HEALTH', h, w.health, 'none', false, false]);
      }
      if (d.garage || (hurt && !whole(w.damage))) {
        const r = d.garage ? await e.restore(w.garage) : null;
        if (r && r.ok === false) throw new GtaError(r.reason ?? 'paint and parts');
      }
      if (hurt || d.windows) for (const [i, v] of w.windows.entries()) if (!v || !hurt) await native([v ? 'ROLL_UP_WINDOW' : (w.rolled ?? []).includes(i) ? 'ROLL_DOWN_WINDOW' : 'REMOVE_VEHICLE_WINDOW', h, i]);
      const jobs = [];
      if (d.dirt || hurt || d.garage) if (w.dirt !== undefined) jobs.push(e.dirt(w.dirt));
      if (d.handling) jobs.push(e.handling(Object.fromEntries(d.handling.split(', ').map(k => [k, w.handling[k]]))));
      if (d.lights) jobs.push(e.lights(w.lights));
      if (d.siren) jobs.push(e.lights({ siren: w.siren }));
      if (d.alarm) jobs.push(e.lights({ alarm: w.alarm }));
      await together(jobs);
      if (d.doors || hurt) await native(...w.doors.map((v, i) => (v < 0.02 ? ['SET_VEHICLE_DOOR_SHUT', h, i, true] : v > 0.97 ? ['SET_VEHICLE_DOOR_OPEN', h, i, false, true] : ['SET_VEHICLE_DOOR_CONTROL', h, i, 1, v])));
      if (d.locked || hurt) await native(['SET_VEHICLE_DOORS_LOCKED', h, w.lockStatus]);
      if (d.engine || hurt) await native(['SET_VEHICLE_ENGINE_ON', h, w.engine, true, false]);
    },
    object: async (e, w, n, d, h) => { if (d.tint && w.tint >= 0) await native(['SET_OBJECT_TINT_INDEX', h, w.tint]); if (d.scale) await e.scale(w.scale[0]); },
    any: async (e, w, n, d, h) => {
      const rows = [];
      const a = lookOf(w.look), b = lookOf(n.look);
      // Other clothes have none of the colours the old ones were given.
      if (d.surface || (d.worn && a.surface.length)) {
        if (b.surface.length || n.materials?.length) await quiet(e.restoreMaterials());
        for (const { op: name, entity: _, ...r } of a.surface) await (name === 'setMaterial' ? e.setMaterial(r) : name === 'entity.color' ? colour(e, r) : send({ op: name, entity: h, ...r }));
      }
      if (d.pose) { if (b.pose.length) await quiet(op('pose.clear', { entity: h })); for (const r of a.pose) await send(r); }
      if (d.sets) for (const r of w.sets) if (!(n.sets ?? []).some(x => same(x, r))) await send(r);
      if (d.alpha) rows.push(w.alpha >= 255 ? ['RESET_ENTITY_ALPHA', h] : ['SET_ENTITY_ALPHA', h, w.alpha, false]);
      if (d.visible) rows.push(['SET_ENTITY_VISIBLE', h, w.visible]);
      if (d.solid) rows.push(['SET_ENTITY_COLLISION', h, w.solid, w.solid, false]);
      if (d.damageable) rows.push(['SET_ENTITY_INVINCIBLE', h, !w.damageable]);
      await native(...rows);
    },
  };
  const together = async jobs => { const bad = (await Promise.allSettled(jobs)).filter(r => r.status === 'rejected'); if (bad.length) throw bad[0].reason; };
  const arm = async (e, w, n, h) => {
    let has = new Map((n.weapons ?? []).map(x => [x.weapon, x]));
    // Somebody made anew may come with a weapon of their own. The game has no call here that takes one: all go, and theirs are given.
    if ([...has.keys()].some(x => !(w.weapons ?? []).some(y => y.weapon === x))) { await native(['REMOVE_ALL_PED_WEAPONS', h, true, true]); has = new Map(); n = { ...n, inHand: null }; }
    for (const x of w.weapons ?? []) {
      if (!has.has(x.weapon)) await e.give(x.weapon, { equip: x.weapon === w.inHand });
      if (!has.has(x.weapon) || !same(has.get(x.weapon), x)) await e.magazine(x.weapon, { rounds: x.rounds, total: x.total });
    }
    if ((w.inHand ?? null) !== (n.inHand ?? null)) await native(['SET_CURRENT_PED_WEAPON', h, u32(w.inHand ?? BARE_HANDS), true, 0, false, false, 0]);
  };

  const put = { batch, send, native, play, FIX };
  return { online, run, wrap, quiet, write, all, load, named, mine, others, readWorld, readScene, fromDeg, hex, u32, low, FOLDER, FORMAT, AUTO, fileOf, nameOf, put };
}
