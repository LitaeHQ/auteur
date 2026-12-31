// film.take: one description of a shot, played as a rehearsal, live, or frame by frame. What it says is worked out in
// shot_plan.mjs, the playing is modules/film.mjs's; here is what lies between: looking up clips, voices and drivers, putting
// everybody at their marks, choosing the way, and telling what came of it.
import fs from 'node:fs';
import path from 'node:path';
import { bareObject, fingerprints, marksOf, planFilm, stretches } from './film_plan.mjs';
import { reuse, worth } from './film_reuse.mjs';
import { GESTURES, WAYS, apart, chooseWay, compileShot, judge, pickGesture, readShot, SHOT } from './shot_plan.mjs';
import { optionsLike } from './options.mjs';
import { FILM, filmShots, namesIn } from './shot_film.mjs';
import { MOUTH, sentence } from './modules/voice.mjs';
import { gameSound, isFile, pick } from './game-sound.mjs';

const SHAPE = '{ seconds, fps = 30, camera: [{ at, pos, from, target: any, rot, fov, roll, ease: name, cut }], actors: [{ who, name, start: { pos, heading }, do: [{ at, walk: point, turn: number | point, gesture: text | { dict, clip }, say: text, drive: point, lights: "on" | "off" | "auto", getIn: vehicle, getOut: true, stop: true, ... }] }], time: hour | [{ at, value: hour }], weather: name, sound: any, cues }';
// A film of several shots: beside shots stands what holds for all of them, and what film.cut takes.
const WHOLE = '{ shots: [{ name: text, join: name | object, title: any, ... } | { color, seconds, title }], actors, time: any, weather: any, fps: number, music: file | object | list, titles: text | object | list, subtitles: text | object | list, voice: text | object | list, sounds: file | object | list, join: name | object, size: name | [w, h] | object, fit = "bars", bars: any, fadeIn: seconds | object | false, fadeOut: seconds | object | false, grade: object, megabits: number, name: text, loudness: number | false = -16, intended: list, timeline: folder | true | false }';
const EXAMPLE = 'const [x, y, z] = await me.pos(); const p = await spawn.ped("s_m_x_aa_officeworkermid_00", { at: [x + 4, y, z], hold: true }); const a = await p.pos(); const shot = { seconds: 5, camera: [{ at: 0, pos: [a[0] - 3, a[1] - 3, a[2] + 0.6], target: { entity: p, bone: "head" }, fov: 45 }, { at: 4.5, pos: [a[0] - 2, a[1] - 4, a[2] + 0.4], target: { entity: p, bone: "head" }, fov: 35, ease: "smooth" }], actors: [{ who: p, name: "clerk", start: { pos: a, heading: 90 }, do: [{ at: 0.5, walk: [a[0] - 2, a[1], a[2]] }, { at: 2.5, gesture: "wave hello" }, { at: 3, say: "Over here!" }] }], time: [{ at: 0, value: 17 }, { at: 4.5, value: 18.5 }] }; return await film.rehearse(shot)';

export const api = [
  { name: 'film.take',
    knows: [{ name: "no crash repeats", with: ['film.shoot', 'capture.clip', 'timeline', 'journey.drive', 'Entity.push', 'world.explode'], when: "'same|'again|'twice|'cut vehicle|crowd|push|explode|'fall video|'shoot|'record",
      say: 'A car, a crash, a crowd or anything that falls never goes the same way twice, from the same start neither. What has to match between two takes is given frame by frame (keys of an actor in film.take or film.shoot, which put it in the same place each time); a crash left to the game is another crash in every take, so cut between its takes only where nobody can compare them.' }],
    sig: `film.take(${SHAPE}, { from: any, way = "auto" | "live" | "exact" | "rehearse", final = false, sound: any, out, maxWidth, format = "jpeg" | "png", quality = 92, sheet = true, attach = true, settle = "auto", maxSettle: number, shows: text })  |  film.take(${WHOLE}, { from: any, again: name | [name], way: name, final: true, out: file })`,
    returns: '{ state, way, why, video, sheet, problems: [text], events: [{ at, name, happenedAt }], inPicture: [{ name, inPictureS, out, hidden }], arrivals, sound, frames, confirmed, gameFps, soundFrom?, apart?, again?: { filmed, of, stretches, changed, joins, tookS, wholeTakeS, why?, twice?, note? }, verdict?, dir, report, next }',
    changes: 'camera, actors, time, weather', required: ['state', 'way'],
    tags: ['film a scene', 'film a scene where', 'several shots in one film', 'film three shots', 'film of several shots', 'make a scene', 'make a movie scene', 'shoot a scene', 'record a scene', 'cutscene', 'short film', 'one description', 'direct a scene', 'scene with dialogue', 'walks and talks', 'car drives in', 'camera move', 'live or exact', 'take', 'cinematic', 'film only the changed frames', 'film part of it again', 'retake', 'reshoot', 'fix one moment of a film', 'change a shot without filming it all again'],
    summary: 'Film a scene from one description: the camera, who does what and when, light, weather and sound. '
      + 'Several shots cut into one film are one description too: { actors: [{ who, name, start }], time: 18, music, titles, timeline: true, shots: [{ name: "arrival", seconds: 4, camera, actors: [{ name: "clerk", do: [...] }] }, { name: "close", ..., join: "crossfade", title: "Later" }, { color: "black", seconds: 1, title: "The end" }] }. What stands beside shots holds for all of them, and takes the options of film.cut. Each shot is filmed and the film is made and checked. Change a shot in film.shotOf(film) and film.take(it, { from: film }): only that shot is filmed again and takes its old place, in the film and in its timeline; again: "arrival" films one once more as it is. '
      + 'The same object is tried in seconds with film.rehearse, recorded live with the game\'s sound, or filmed exactly, every frame confirmed. Without way Auteur chooses, and why says for what reason; final: true asks for the exact one, with the sound of a live take laid under it. '
      + 'After a small change, from: the exact take before films only the frames that change, joins them to the old ones and says which those were (again); a join that could be seen is not delivered: more is filmed then, or all of it. film.shotOf(take) gives the description back to change it. '
      + 'at is seconds from the first frame and means the same in all three. do takes one thing at a time: { at, walk: [x, y, z] | entity, pace: "walk" | "jog" | "run", by }, { at, turn: heading | point | entity }, { at, gesture: "wave hello" | { dict, clip }, seconds, part: "upper" | "arms" | "full" }, { at, say: "...", voice }, { at, drive: [x, y, z], speedKmh, by, rolling: true } (who is the car or its driver; somebody has to be in the driver\'s seat; straight there when the point lies ahead, else by the road: route: "straight" | "road" decides), { at, lights: "on" }, { at, getIn: vehicle, seat }, { at, getOut: true }, { at, stop: true }. by is the second they should be there: late is told. '
      + 'camera: target can be an entity or { entity, bone, offset } and is followed; from: entity makes pos how far from it (metres, world axes). Instead of do, keys: [{ at, pos, heading, bones }] places somebody frame by frame. time: hour or [{ at, value }]; weather: "RAIN" or [{ at, value, over }]; sound: [{ at, file (a path, or a sound of the game in words: "a dog barking"), on | pos, volume, loop }]; cues: [{ at, call: ["NATIVE", ...] }]. The game\'s own signs (stars, texts, the small map) are not in the pictures; hud: true keeps them. start is where they begin in every take; afterwards everybody is put back there. problems names what goes wrong and when: somebody out of the picture, behind something, late, a camera in a wall. shows: a sentence the film should show: verdict says what of it is right, what is wrong, where in the picture and what repairs it.',
    example: EXAMPLE.replace('film.rehearse(shot)', 'film.take(shot)') },
  { name: 'film.rehearse', sig: `film.rehearse(shot)  |  film.rehearse(${WHOLE})`, returns: 'as film.take, with a small video, a contact sheet and fits: { way, why }; of several shots: shots: [{ name, state, problems, fits, video, sheet }]', changes: 'camera, actors, time, weather', required: ['state', 'way'],
    tags: ['rehearse', 'try a scene', 'preview a shot', 'quick look', 'dry run', 'before filming', 'test a shot'],
    summary: 'Play the description of film.take once at its own speed, small and quick, and tell what would go wrong in the real take: who is out of the picture or behind something and when, who comes too late, where the camera goes through a wall, which cue failed. fits says whether live or exact suits the shot. Then give the same object to film.take.', example: EXAMPLE },
  { name: 'film.plan', sig: 'film.plan(shot)', returns: '{ state, way, why, frames, seconds, events: [{ at, frame, name }], warnings }', tags: ['check a shot', 'which way', 'live or frame by frame', 'plan a scene'],
    summary: 'Read a description for film.take without playing it: is it right, when does what happen (second and frame), which way fits and why, and what cannot be in time by the distances.', example: 'const a = await me.pos(); return await film.plan({ seconds: 2, camera: [{ at: 0, pos: [a[0] + 3, a[1], a[2] + 1], target: me }, { at: 1.9, pos: [a[0], a[1] + 3, a[2] + 1], target: me }] })' },
  { name: 'film.shotOf', sig: 'film.shotOf(take, { name: entity })', returns: 'the description, as film.take takes it', tags: ['same shot again', 'description of a take', 'get the shot back', 'change a shot', 'edit a scene that was filmed'],
    summary: 'The description a take was filmed from, with its people and cars, to change one thing in it and film that: in another script the object is gone, and one worked out anew from where everybody stands now differs a little in every frame. People and cars that are not in the game any more are given by the name they have in it: film.shotOf(film, { clerk, car }), and only what you change after that is filmed again.', example: 'const t = (await film.takes()).takes.find(t => t.way === "exact" && t.described); if (!t) return "nothing filmed exactly yet"; const shot = await film.shotOf(t); return (await film.changed(t, shot)).count' },
  { name: 'film.changed', sig: 'film.changed(take, shot)', returns: '{ frames, changed: [[first, last]], count, same, again?: { frames, whole, why?, wholeTakeS, aboutS, note? } }', tags: ['which frames changed', 'fingerprint', 'what to film again', 'edit a shot'],
    summary: 'Which frames of a take a changed description touches: every frame of a report has a mark over all that decides its picture (camera, actors, light, cues so far, how the scene begins). Another camera move marks only the frames it moves in; where people act by themselves, a changed action marks everything after it. again says how many frames film.take(shot, { from: take }) would film for it, about how long that takes, why when it would be all of them, and in note when it saves too little to be worth it.', example: 'const t = (await film.takes()).takes[0]; const a = await me.pos(); return t ? await film.changed(t.dir, { seconds: 1, camera: { pos: [a[0] + 3, a[1], a[2] + 1], target: a } }) : "nothing filmed yet"' },
];

const TAKE = ['from', 'way', 'final', 'sound', 'out', 'maxWidth', 'format', 'quality', 'sheet', 'attach', 'settle', 'maxSettle', 'shows'];
let lastFps = null;  // what the game ran at in the last take of this session

export function shotTakes(ctx, { cap, shoot, live, json, fail, ready }) {
  const { s, req, op, calls, call1, GtaError, Entity, Ped, Vehicle, handleOf, sleep, log, globals } = ctx;
  const r2 = v => Math.round(v * 100) / 100;
  const told = f => { try { return f(); } catch (e) { if (e instanceof GtaError) throw e; if (e.constructor?.name === 'ShotError') throw new GtaError(`film.take: ${e.message}`); throw e; } };

  // ---- Looking up ------------------------------------------------------------------------------
  let gestures = null;
  async function gesture(x) {
    if (typeof x.gesture === 'object') {
      const own = (await globals.anim.clips(String(x.gesture.dict), { limit: 1, clipsPerDict: 400 }).catch(() => null))?.dicts?.find(d => d.dict === x.gesture.dict)?.clips.find(c => c.clip === x.gesture.clip);
      return { dict: x.gesture.dict, clip: x.gesture.clip, duration: own?.duration };
    }
    gestures ??= (await Promise.all(GESTURES.map(g => globals.anim.clips(g, { limit: 1, clipsPerDict: 400 })))).flatMap((r, i) => (r.dicts ?? []).filter(d => d.dict === GESTURES[i]));
    const hit = pickGesture(x.gesture, gestures);
    if (hit) return hit;
    fail('film.take', `${x.where}: the game has no gesture of its own for ${JSON.stringify(x.gesture)}. It has wave, shrug, point, nod, dismiss, calm down, explain, laugh, cheer, open arms, scratch (with "angry", "happy" or "confused" beside it); any other clip is { dict, clip } from anim.clips("...")`);
  }
  const groundOf = async p => { const g = await globals.world.ground(p).catch(() => null); return g && Math.abs(g.z - p[2]) < 3 ? [p[0], p[1], g.z + 1] : p; };
  async function lookUp(shot, { make = true } = {}) {
    const found = { clips: new Map(), voices: new Map(), drivers: new Map(), points: new Map(), at: new Map(), weather: new Map(), people: new Set(), inside: new Map(), mouth: MOUTH };
    for (const a of shot.actors) {
      if (a.who instanceof Ped) {
        found.people.add(a.index);
        const v = a.acts || a.start ? await call1('GET_VEHICLE_PED_IS_USING', a.who, false) : null;
        if (v) found.inside.set(a.index, new Vehicle(v.handle ?? v));
      }
      found.at.set(a.index, a.start?.pos ?? await a.who.pos());
    }
    const boards = new Map();  // who sits in what by what they did in the shot
    for (const x of shot.actions) {
      const person = x.who instanceof Ped, need = (yes, what) => yes || fail('film.take', `${x.where}: ${what}`);
      if (['walk', 'turn', 'gesture', 'say', 'getIn', 'getOut'].includes(x.verb)) need(person, `only a person can ${x.verb}`);
      if (x.verb === 'gesture') found.clips.set(x, await gesture(x));
      else if (x.verb === 'walk' && Array.isArray(x.walk)) found.points.set(x, await groundOf(x.walk));
      else if (x.verb === 'say') {
        const fallback = x.voice === undefined && (await call1('IS_PED_MALE', x.who).catch(() => true)) ? 'male' : 'female';
        const v = make ? await sentence(x.say, { voice: x.voice, fallback, rate: x.rate, GtaError }) : { file: 'speech.wav', seconds: x.say.length / 14 };
        // A person's face can be held, and then every frame has the lips of its moment. Otherwise the game's talking clip. That the face is
        // not worked out yet (dispatched) says nothing: the camera of the shot does not stand there yet.
        found.voices.set(x, { ...v, lips: !!v.words && await call1('IS_PED_HUMAN', x.who).catch(() => false) && await x.who.holdFace().then(r => ['verified', 'dispatched'].includes(r.state), () => false) });
      } else if (x.verb === 'getIn') boards.set(x.actor, x.getIn);
      else if (['drive', 'lights', 'getOut'].includes(x.verb)) {
        const v = boards.get(x.actor) ?? (person ? (h => (h ? new Vehicle(h.handle ?? h) : null))(await call1('GET_VEHICLE_PED_IS_USING', x.who, false)) : x.who);
        need(v, `they are in no vehicle (vehicle.put(them, "driver") before the shot, or { at, getIn: vehicle })`);
        const ped = person ? x.who : (h => (h ? new Ped(h.handle ?? h) : null))(await call1('GET_PED_IN_VEHICLE_SEAT', v, -1));
        need(x.verb !== 'drive' || ped, 'nobody sits at the wheel: vehicle.put(await spawn.ped(...), "driver") before the shot');
        const mark = shot.actors.find(a => (a.who.handle ?? a.who) === (v.handle ?? v))?.start;
        found.drivers.set(x, x.verb === 'drive' ? { ped, car: v, pos: mark?.pos ?? await v.pos(), heading: mark?.heading ?? await v.heading() } : { ped, car: v });
      }
    }
    for (const w of shot.weather) {
      const all = await globals.facts.query('weather', { limit: 200 }), rows = Array.isArray(all) ? all : all.rows ?? all.results ?? [], want = w.value.trim().toUpperCase();
      const hit = rows.find(r => String(r.name ?? r.id).toUpperCase() === want);
      if (!hit) fail('film.take', `weather: there is no ${JSON.stringify(w.value)}: ${rows.map(r => r.name ?? r.id).slice(0, 20).join(', ')}`);
      found.weather.set(w, { joaat: want });
    }
    // Words are a sound of the game's own (sound.find). A rehearsal without a game only has to know that it is there.
    const no = why => fail('film.take', `sound: ${why}`);
    shot.sound = await Promise.all(shot.sound.map(async s => (isFile(s.file) ? s : make ? { ...s, file: (await gameSound(s.file, no)).file, name: s.file } : (pick(s.file, no), s))));
    return found;
  }

  // The description, read, looked up and planned.
  async function compile(desc, opts = {}) {
    const shot = told(() => readShot(desc)), found = await lookUp(shot, opts), c = told(() => compileShot(shot, found));
    let plan = planFilm(c.film), view = null;
    if (!plan.ok && /^the camera (has no pos|needs a target)/.test(plan.errors[0] ?? '') && !s.offline) {
      const st = (await req('camera.status', {})).value;
      if (st?.pos && st?.rot) { view = { pos: st.pos, rot: st.rot, fov: st.fov ?? 50 }; plan = planFilm(c.film, { view }); }
    }
    if (!plan.ok) fail('film.take', plan.errors.join('; '));
    const film = view ? { ...c.film, camera: view } : c.film;
    // What the frames hang on beside the plan: who they are, where they begin, and the weather it begins with.
    const models = plan.who.length ? await Promise.all(plan.who.map(w => call1('GET_ENTITY_MODEL', w).then(String).catch(() => null))) : [];
    const about = { models, start: shot.actors.map(a => a.start ?? null), weather: shot.weather.filter(w => w.at === 0).map(w => w.value), ...(shot.hud ? { hud: true } : {}) };
    const index = w => plan.who.findIndex(q => (q.handle ?? q) === (w.handle ?? w));
    const names = plan.who.map((w, i) => shot.actors.find(a => index(a.who) === i)?.name ?? (w instanceof Vehicle ? 'the vehicle' : 'somebody'));
    return { ...c, desc, film, shot, found, plan, about, names, index, heights: plan.who.map(w => (w instanceof Vehicle ? 0.4 : 0.6)) };
  }

  // ---- What a take is known by later -------------------------------------------------------------
  // The description as it can be written down, and back: an entity by its handle, which holds as long as the game runs.
  const packed = v => (v instanceof Entity || (v && typeof v === 'object' && typeof v.handle === 'string' && !Array.isArray(v)) ? { $entity: v.handle } : Array.isArray(v) ? v.map(packed) : bareObject(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, packed(x)])) : v);
  // who: { name: entity }, somebody else for who is gone.
  const unpacked = async (desc, who = {}) => {
    const names = namesIn(desc), other = Object.keys(who).filter(n => ![...names.values()].includes(n));
    if (other.length) fail('film.shotOf', `nobody in it is called ${other.join(', ')}: ${[...new Set(names.values())].join(', ') || 'no name is given'}`);
    return unpack(desc, h => who[names.get(h)], names);
  };
  const unpack = async (v, instead, names) => {
    if (Array.isArray(v)) return Promise.all(v.map(x => unpack(x, instead, names)));
    if (!v || typeof v !== 'object') return v;
    if (typeof v.$entity !== 'string') return Object.fromEntries(await Promise.all(Object.entries(v).map(async ([k, x]) => [k, await unpack(x, instead, names)])));
    const e = instead(v.$entity) ?? await globals.entity(v.$entity).catch(() => null);
    return e ?? fail('film.shotOf', `${names.get(v.$entity) ?? `somebody (${v.$entity})`} is not in the game any more: put somebody there and give them, film.shotOf(take, { ${names.get(v.$entity) ?? 'name'}: entity })`);
  };
  const quiet = p => Promise.resolve(p).catch(() => null);
  // What everybody wears and how a car is painted decides the picture and is in no description.
  async function looksOf(c) {
    return Promise.all(c.plan.who.map(async w => {
      if (w instanceof Ped) return (await quiet(op?.('outfit', { do: 'worn', entity: await handleOf(w) })))?.pieces?.map(p => String(p.item)).sort() ?? null;
      if (w instanceof Vehicle) { const { vehicle, takenMs, ...look } = (await quiet(w.snapshot()))?.value?.snapshot ?? {}; return look.slots ? look : null; }
      return null;
    }));
  }
  // The weather as it stands, also halfway from one to the next, and whether it is held. null where the game does not say.
  async function weatherNow() {
    const r = await quiet(globals.native?.call('GET_CURR_WEATHER_STATE', [{ name: 'from', buf: 8 }, { name: 'to', buf: 8 }, { name: 'share', buf: 16 }], { read: { from: { v: [0, 'u32'] }, to: { v: [0, 'u32'] }, share: { v: [0, 'float'] } } })), b = Object.fromEntries(Object.entries(r?.buffers ?? {}).map(([k, x]) => [k, x.fields?.v]));
    return b.from ? { from: b.from >>> 0, to: b.to >>> 0, share: Math.round(b.share * 1e4) / 1e4, held: await Promise.resolve(globals.world.field?.('weather.frozen')).then(f => !!f?.value, () => false) } : null;
  }
  const otherWeather = (a, b) => a.from !== b.from || a.to !== b.to || Math.abs(a.share - b.share) > 0.005;
  // Two takes match only under one sky on one road. The weather goes on by itself and a road dries, so for the length of an exact
  // take both stand still, and the next one begins with those of the take it goes on from. Gives what puts it back.
  async function sameSky(c, known, had) {
    const given = c.shot.weather.length > 0, before = given ? null : await weatherNow(), want = had ? had.weather : before, now = await quiet(call1('_GET_RAIN_PUDDLE_LEVEL'));
    known.wet = had ? had.wet ?? null : Number.isFinite(now) ? now : null;
    known.weather = before && want ? want : null;
    const wet = known.wet !== null, held = known.weather !== null, moved = held && otherWeather(before, want), list = [];
    if (wet) list.push({ name: '_SET_PUDDLE_LEVEL_OVERRIDE', args: [known.wet] });
    if (moved) list.push({ name: '_SET_WEATHER_TYPE_FROZEN', args: [false] }, { name: 'SET_CURR_WEATHER_STATE', args: [want.from, want.to, want.share, true] });
    if (held) list.push({ name: '_SET_WEATHER_TYPE_FROZEN', args: [true] });
    if (list.length) await calls(list);
    if (moved) { await sleep(300); const is = await weatherNow(); if (!is || otherWeather(is, want)) (c.notes ??= []).push('the weather of the take before did not come back'); }
    return () => quiet(calls([...(wet ? [{ name: '_CLEAR_PUDDLE_LEVEL_OVERRIDE', args: [] }] : []), ...(held ? [{ name: '_SET_WEATHER_TYPE_FROZEN', args: [false] }] : []), ...(moved ? [{ name: 'SET_CURR_WEATHER_STATE', args: [before.from, before.to, before.share, true] }] : []), ...(held && before.held ? [{ name: '_SET_WEATHER_TYPE_FROZEN', args: [true] }] : [])]));
  }
  // An earlier take, and what of it a description leaves as it is.
  async function against(what, c, call) {
    const dir = path.resolve(String(what?.dir ?? what)), had = json(path.join(dir, 'report.json')), marks = had?.marks ?? had?.all?.map(r => r.mark);
    if (!marks?.length || !marks[0]) fail(call, `there is no take with marks in ${dir}`);
    const now = { ...marksOf(c.plan, c.about), world: c.plan.world, cuts: c.plan.frames.flatMap((f, n) => (f.cam.cut ? [n] : [])) }, old = { marks, scenes: had.scenes, sounds: had.sounds }, looks = await looksOf(c);
    const others = (had.looks ?? []).flatMap((l, i) => (l && looks[i] && JSON.stringify(l) !== JSON.stringify(looks[i]) ? [c.names[i]] : []));
    const plan = reuse(old, now, { whole: !had.scenes ? 'that take has no record of where everybody was in every frame' : had.hud === undefined ? 'that take is of a time when the game\'s own signs (stars, texts) could be in the pictures, and they are not in new ones' : others.length ? `${others.join(' and ')} ${others.length > 1 ? 'look' : 'looks'} different than in that take (clothes or paint)` : null });
    return { dir, had, now, plan: { ...plan, oldFrames: marks.length }, sameSound: old.sounds === now.sounds, exact: had.way === 'exact' };
  }

  // ---- To their marks --------------------------------------------------------------------------
  async function stage(c) {
    const people = new Set([...c.shot.actors.filter(a => a.acts && a.who instanceof Ped).map(a => a.who), ...[...c.found.drivers.values()].map(d => d.ped).filter(Boolean)]);
    for (const p of people) if (await p.isPlayer?.()) fail('film.take', 'the player acts in no shot: an actor is a person of spawn.ped (the player can be looked at)');
    if (people.size) await calls([...people].flatMap(p => [{ name: 'SET_BLOCKING_OF_NON_TEMPORARY_EVENTS', args: [p, true] }, { name: 'SET_PED_KEEP_TASK', args: [p, true] }]));
    // Whether they were held before is read once, and is so again afterwards.
    c.wasHeld ??= c.hold.length ? (await calls(c.hold.map(w => ({ name: '_IS_ENTITY_FROZEN', args: [w] })))).map(v => !!v) : [];
    const drivers = [...new Set([...c.found.drivers.values()].map(d => d.ped).filter(Boolean))];
    if (drivers.length) await calls(drivers.map(p => ({ name: 'TASK_STAND_STILL', args: [p, -1] })));
    const marks = c.shot.actors.filter(a => a.start), put = async a => {
      if (a.start.pos) await a.who.setPos(a.start.pos);
      if (a.start.heading !== undefined) await a.who.setHeading(a.start.heading);
      if (a.who instanceof Vehicle) await calls([{ name: 'SET_VEHICLE_FORWARD_SPEED', args: [a.who, 0, false] }]);
    };
    for (const w of c.hold) await w.freeze(false);
    // The car holds who sits in it. Frozen themselves, they would keep it from driving and could not walk once they are out.
    for (const p of people) if (await call1('IS_PED_IN_ANY_VEHICLE', p, false, false, false).catch(() => false)) await p.freeze(false);
    for (const a of marks) await put(a);
    if (c.hour != null) await calls([{ name: 'SET_CLOCK_TIME', args: [Math.floor(c.hour / 3600), Math.floor(c.hour / 60) % 60, c.hour % 60, false] }]);
    for (const w of c.shot.weather) if (w.at === 0) await calls([{ name: 'CLEAR_OVERRIDE_WEATHER', args: [] }, { name: 'CLEAR_WEATHER_TYPE_PERSIST', args: [] }, { name: 'SET_WEATHER_TYPE', args: [c.found.weather.get(w), true, true, false, 0, false, true] }]);
    if (marks.length) await sleep(500);  // onto their feet, and the wheels onto the road
    for (const w of c.hold) await w.freeze(true);
    for (const a of marks) {
      if (!a.start.pos) continue;
      let high = 0;
      const off = async () => { const p = await a.who.pos(); high = p[2] - a.start.pos[2]; return Math.hypot(p[0] - a.start.pos[0], p[1] - a.start.pos[1]); };
      // Something that drove by just then lifts a car metres into the air, and held there it would hang in the picture.
      // And one that stands there leaves no room: a car of the street's own is taken away, never one that somebody made. The middle of a
      // bus is far from its end, so each try looks further.
      for (let i = 0; i < 3 && (await off() > 1 || Math.abs(high) > 1.5); i++) {
        const gone = await quiet(globals.world.clear?.({ center: a.start.pos, radius: 6 + 5 * i, kinds: 'vehicles', keepMine: true, keep: c.plan.who }));
        if (gone?.deleted) c.notes = [...new Set([...(c.notes ?? []), `a car of the street stood where ${a.name} begins and was taken away`])];
        await a.who.freeze(false); await put(a); await sleep(700); await a.who.freeze(true);
      }
      const left = await off();
      if (left > 1) fail('film.take', `${a.name} does not stand at their start ${JSON.stringify(a.start.pos.map(r2))} but ${r2(left)} m from it: is there room?`);
      if (Math.abs(high) > 1.5) c.notes = [...new Set([...(c.notes ?? []), `${a.name} begins ${r2(Math.abs(high))} m ${high > 0 ? 'above' : 'below'} their start`])];
    }
  }
  async function dictionaries(c) {
    const loaded = [];
    for (const d of c.dicts) {
      let r;
      for (let i = 0; i < 3 && !r?.value?.loaded; i++) r = await globals.anim.dictionary(d, 'load');
      if (!r.value?.loaded) fail('film.take', `the clips of ${d} did not load: ${r.reason ?? r.state}`);
      if (r.value.waitedMs != null) loaded.push(d);
    }
    return () => Promise.all(loaded.map(d => globals.anim.dictionary(d, 'remove').catch(() => {})));
  }
  // The weather as it was, for afterwards. Setting one lets a held one go, so that is set again too.
  async function weatherBack(c) {
    if (!c.shot.weather.length) return [];
    const was = await call1('GET_PREV_WEATHER_TYPE_HASH_NAME').catch(() => null), held = await globals.world.field?.('weather.frozen').then(r => !!r.value, () => false);
    return was ? [[['CLEAR_OVERRIDE_WEATHER'], ['CLEAR_WEATHER_TYPE_PERSIST'], ['SET_WEATHER_TYPE', Number(was) >>> 0, true, true, false, 0, false, true], ...(held ? [['_SET_WEATHER_TYPE_FROZEN', true]] : [])]] : [];
  }

  // ---- What came of it -------------------------------------------------------------------------
  function review(c, way, { rows, cues, missed, sounded = false }) {
    const events = c.events.map(e => ({ ...e, index: e.who ? c.index(e.who) : undefined }));
    const arrivals = c.arrivals.map(a => ({ ...a, who: c.index(a.who), to: Array.isArray(a.to) ? a.to : { who: c.index(a.to.who) } }));
    const v = judge({ rows, fps: c.plan.fps, seconds: c.plan.seconds, watch: c.watch.map(c.index), names: c.names, events, arrivals, cues, missed, way, heights: c.heights });
    const left = [...cues];
    const happened = events.map(e => {
      const i = left.findIndex(q => q.cue === e.name && Math.abs(q.frame - Math.ceil(e.at * c.plan.fps - 1e-6)) <= 1), q = i < 0 ? null : left.splice(i, 1)[0];
      return { at: e.at, name: e.name, happenedAt: q ? r2(q.at) : null, ...(e.seconds ? { seconds: e.seconds } : {}), ...(q?.state === 'left out' && sounded ? { from: 'the sound under it' } : q && !['verified', 'dispatched', 'partial'].includes(q.state) ? { state: q.state, why: q.reason } : {}) };
    });
    return { problems: v.problems, events: happened, inPicture: v.visible, ...(v.arrivals.length ? { arrivals: v.arrivals } : {}) };
  }
  const drawsHere = () => !s.h?.simulator && cap.built();
  // Whether this take can be made now, asked before anybody is put anywhere.
  async function readyFor(c, way, { dir, maxWidth, format }) {
    const can = await ready('film.take', { kind: way === 'exact' ? 'exact' : drawsHere() ? 'live' : 'play', seconds: c.plan.seconds, count: c.plan.count, fps: c.plan.fps, maxWidth: maxWidth ?? (way === 'exact' ? undefined : 1920), format, dir });
    if (can.gameFps) lastFps = can.gameFps;
    c.frames = can.frames;
    return can;
  }
  const more = async c => ({ back: c.back, watch: c.watch, after: [...c.after, ...c.hold.map((w, i) => [['FREEZE_ENTITY_POSITION', w, !!c.wasHeld[i]]]), ...(c.weatherWas ??= await weatherBack(c))], witness: true });

  async function playLive(c, way, { dir, maxWidth, sheet, attach, shows }) {
    const t0 = Date.now(), quick = way === 'rehearse', draws = drawsHere();
    if (!draws && !quick) fail('film.take', s.h?.simulator ? 'the simulator draws nothing: film.rehearse plays the shot and reads it back' : 'the capture helper is not built (capture\\build.bat)');
    await stage(c);
    fs.mkdirSync(dir, { recursive: true });
    const r = await live(c.plan, { ...(await more(c)), hud: c.shot.hud, eyesMs: quick ? 400 : 1500, along: draws && shows ? until => ctx.carry?.along(shows, c.plan.seconds, attach, until) : null,
      record: draws ? { out: path.join(dir, 'film.mp4'), maxWidth: maxWidth ?? (quick ? 640 : 1920), sheetFrames: sheet ? (quick ? 12 : 9) : 0, sheetWidth: 1600, attach: attach !== false, from: c.frames ?? 'game' } : null });
    const v = r.status, marks = fingerprints(c.plan, c.about), confirmed = r.rows.filter(q => q.confirmed).length, unheard = v.cues.filter(q => ['failed', 'refused', 'unsupported'].includes(q.state)).length;
    lastFps = v.gameFrameMs > 0 ? 1000 / v.gameFrameMs : lastFps;
    const ended = v.state === 'finished', seen = review(c, way, { rows: r.rows, cues: v.cues, missed: v.missed });
    const res = { state: ended && confirmed === c.plan.count && !unheard && !r.notReadBack.length ? 'verified' : confirmed ? 'partial' : 'failed', ...(ended ? {} : { reason: v.reason || `the take was ${v.state}` }), way,
      video: r.recorded?.path ?? null, ...(r.recorded?.sheet?.path ? { sheet: r.recorded.sheet.path } : {}), ...seen, frames: c.plan.count, fps: c.plan.fps, seconds: c.plan.seconds, confirmed, ...(v.missed ? { missed: v.missed } : {}),
      ...(r.recorded ? { sound: r.recorded.sound, pictures: r.recorded.frames } : {}), gameFps: Math.round(1000 / v.gameFrameMs), ...(r.notReadBack.length ? { notReadBack: r.notReadBack } : {}), restored: !v.notRestored?.length, ...(v.notRestored?.length ? { notRestored: v.notRestored } : {}), tookS: r2((Date.now() - t0) / 1000), ...(shows ? { verdict: r.looked ?? { verdict: 'look', notes: ['the simulator draws nothing, so nothing was looked at'] } } : {}), dir };
    fs.writeFileSync(path.join(dir, 'shot.json'), JSON.stringify({ key: { hash: c.plan.hash, way }, way, fps: c.plan.fps, frames: c.plan.count, confirmed, world: 'runs' }));
    return { res, rows: r.rows, marks, cueRows: v.cues, lagMs: r.lagMs };
  }

  const keeper = () => (res, x) => { res.report = path.join(res.dir, 'report.json'); const was = json(res.report); fs.writeFileSync(res.report, JSON.stringify({ ...was, ...res, marks: x.marks, ...(x.scenes ? { scenes: x.scenes, sounds: x.sounds } : {}), ...(x.known ?? {}), cueRows: x.cueRows, rows: x.rows }, null, 1)); return res; };

  async function take(desc, opts = {}) {
    if (!opts || typeof opts !== 'object') fail('film.take', `its second argument is options: { ${TAKE.join(', ')} }`);
    const other = Object.keys(opts).filter(k => !TAKE.includes(k));
    if (other.length) fail('film.take', `no option ${other.join(', ')}: it takes ${TAKE.join(', ')}${other.some(k => ['seconds', 'camera', 'actors', 'fps'].includes(k)) ? ' (the shot itself is the first argument)' : ''}`);
    const { way: asked = 'auto', final = false, sheet = true, attach, maxWidth, sound, shows } = opts;
    if (shows !== undefined && (typeof shows !== 'string' || !shows.trim())) fail('film.take', 'shows is what the film should show, in words');
    if (opts.from !== undefined) return again(desc, opts);
    if (asked !== 'auto' && !WAYS.includes(asked)) fail('film.take', `way is auto, ${WAYS.join(', ')}, not ${JSON.stringify(asked)}`);
    const c = await compile(desc), about = { hasSound: c.hasSound, final, gameFps: lastFps, simulator: !!s.h?.simulator };
    let { way, why } = asked === 'auto' ? chooseWay(c.shot, about) : { way: asked, why: 'it was asked for' };
    if (way === 'live' && c.shot.world === 'held') fail('film.take', 'world: "held" stands still for the whole take, which only exact can do');
    const warnings = [...c.warnings, ...c.plan.warnings], dir = path.resolve(String(opts.out ?? cap.outPath(`film-${cap.stamp()}`)));
    if (fs.existsSync(path.join(dir, 'shot.json'))) fail('film.take', `${dir} has a take already: another out starts a new one`);
    let can = await readyFor(c, way, { dir, maxWidth, format: opts.format });
    // How fast the game runs is known only now, and may ask for the other way.
    if (asked === 'auto' && way === 'live') {
      about.gameFps = lastFps;
      ({ way, why } = chooseWay(c.shot, about));
      if (way === 'exact') can = await readyFor(c, way, { dir, maxWidth, format: opts.format });
    }
    warnings.push(...can.warnings);
    const release = await dictionaries(c);
    const save = keeper();
    try {
      if (way !== 'exact') {
        const t = await playLive(c, way, { dir, maxWidth, sheet, attach, shows });
        const fits = chooseWay(c.shot, { ...about, gameFps: lastFps, simulator: false });
        // Nobody asked for live, and the game was too slow for it: the exact take follows, with this one's sound.
        const slow = asked === 'auto' && way === 'live' && (t.res.missed ?? 0) > c.plan.count * 0.03;
        if (!slow) {
          const wrongs = t.res.problems.length;
          warnings.push(...(c.notes ?? []));
          const hours = c.plan.frames.map(f => f.time).filter(t => t !== undefined), by = hours.length ? Math.max(...hours) - Math.min(...hours) : 0;
          if (way === 'live' && by > 1 && by * 60 / c.plan.seconds > 5) warnings.push(`${r2(by)} hours go by in ${c.plan.seconds} s: live, the light of the sky stays behind the hour and may catch up in one jump; final: true gives every frame the light of its hour`);
          return save({ ...t.res, why, ...(warnings.length ? { warnings } : {}), ...(way === 'rehearse' ? { fits } : {}),
            next: wrongs ? `${wrongs} thing${wrongs > 1 ? 's' : ''} to look at: change the shot and film.rehearse it again` : way === 'rehearse' ? `film.take(shot) films it ${fits.way === 'exact' ? 'frame by frame' : 'live'}: ${fits.why}` : 'film.take(shot, { final: true }) films the same frame by frame, with this sound under it' }, t);
        }
        save({ ...t.res, why }, t);
        log(`film.take: the game was slower than the film in ${t.res.missed} of ${c.plan.count} frames, so it is filmed frame by frame as well.`);
        return await exact(c, { ...opts, sound: t.res.video, out: `${dir}-exact` }, `live was tried first, and the game was slower than the film in ${t.res.missed} frames: exact gives each its picture`, warnings, t, save);
      }
      let heard = null;
      const src = sound === false ? null : sound && sound !== true ? sound : null;
      if (sound === true || (sound === undefined && c.hasSound)) {
        log('film.take: first once live, for its sound.');
        heard = await playLive(c, 'live', { dir: `${dir}-sound`, maxWidth: 960, sheet: false, attach: false });
        save({ ...heard.res, why: 'for the sound of the exact take' }, heard);
      }
      return await exact(c, { ...opts, sound: heard?.res.video ?? (src?.video ?? src), out: dir }, why, warnings, heard, save);
    } finally { await release(); }
  }

  // Whether two cameras look at one and the same thing all the time.
  const sameAim = (...cams) => new Set(cams.flat().map(k => JSON.stringify(k?.target ?? null))).size === 1;
  // The same take with a small change: what did not change is taken over, the rest is filmed again and joined to it.
  async function again(desc, opts) {
    const bad = ['way', 'format', 'maxWidth', 'settle', 'maxSettle'].filter(k => opts[k] !== undefined);
    if (bad.length) fail('film.take', `${bad.join(' and ')}: a take that goes on from another is filmed exactly and like that one, so not beside from`);
    const c = await compile(desc), a = await against(opts.from, c, 'film.take'), about = json(path.join(a.dir, 'shot.json')), key = about?.key ?? {}, { plan } = a;
    if (!a.exact) fail('film.take', `from is a take filmed frame by frame (film.take(shot, { final: true })), and ${a.dir} is ${a.had.way === 'live' ? 'a live one: its frames are not single pictures' : `a ${a.had.way ?? 'shot of film.shoot'}`}`);
    const like = { final: true, out: opts.out, attach: opts.attach, quality: opts.quality, shows: opts.shows, format: key.format, ...(key.maxWidth ? { maxWidth: key.maxWidth } : {}) }, n = c.plan.count, wholeS = a.had.wholeS ?? null;
    const whole = async (why, lost = 0) => {
      const r = await take(desc, { ...like, sound: opts.sound });
      return note(r, { why, filmed: n, of: n, stretches: [[0, n - 1]], changed: plan.changed, joins: [], tookS: r2(r.tookS + lost), wholeTakeS: r.wholeS ?? wholeS });
    };
    const note = (r, info) => { const f = path.join(r.dir, 'report.json'), res = { ...r, again: info }; fs.writeFileSync(f, JSON.stringify({ ...json(f), again: info }, null, 1)); return res; };
    if (plan.whole) { log(`film.take: every frame is filmed again: ${plan.why}.${wholeS ? ` The take before needed ${Math.round(wholeS)} s.` : ''}`); return whole(plan.why); }
    const count = plan.film.reduce((s, [x, y]) => s + y - x + 1, 0);
    log(count ? `film.take: ${plan.changed.map(([x, y]) => (x === y ? `frame ${x}` : `frames ${x} to ${y}`)).join(', ')} of ${n} changed: ${count} are filmed again${wholeS ? ` (a whole take: ${Math.round(wholeS)} s)` : ''}.` : `film.take: ${plan.why}: nothing is filmed again.`);
    const gain = worth(plan, n, wholeS);
    if (gain.note) log(`film.take: ${gain.note}.`);
    const dir = path.resolve(String(opts.out ?? cap.outPath(`film-${cap.stamp()}`)));
    if (fs.existsSync(path.join(dir, 'shot.json'))) fail('film.take', `${dir} has a take already: another out starts a new one`);
    if (fs.existsSync(dir) && fs.readdirSync(dir).length) fail('film.take', `${dir} has other files in it: out is a folder of its own for a take that is made from another one, because a first try in it may be taken away again`);
    c.hour = c.shot.time === undefined ? a.had.rows?.find(r => r.frame === 0)?.hour ?? null : null;
    // Another picture or another sound: the sound is made anew in one piece, so that nothing has to be joined in it.
    const given = opts.sound, own = given && given !== true ? given.video ?? given : null, before = a.had.soundFrom, keep = !count && a.sameSound && before && fs.existsSync(before);
    const can = count ? await readyFor(c, 'exact', { dir, maxWidth: key.maxWidth, format: key.format }) : { warnings: [] };
    const release = await dictionaries(c), warnings = [...c.warnings, ...c.plan.warnings, ...can.warnings];
    const save = keeper();
    try {
      let heard = null;
      if (!own && !keep && given !== false && (given === true || c.hasSound)) {
        log('film.take: first once live, for its sound.');
        heard = await playLive(c, 'live', { dir: `${dir}-sound`, maxWidth: 960, sheet: false, attach: false });
        save({ ...heard.res, why: 'for the sound of the exact take' }, heard);
      }
      const rails = [...new Set([...c.back, ...c.shot.actors.filter(x => !x.keyed).map(x => x.who)].map(c.index))].filter(i => i >= 0);
      const over = { dir: a.dir, plan, rows: new Map((a.had.rows ?? []).map(r => [r.frame, r])), follows: plan.follows, rails, sameAim: sameAim(a.had.desc?.camera, packed(c.desc).camera), cuts: a.now.cuts, aspect: a.had.width > 0 && a.had.height > 0 ? a.had.width / a.had.height : undefined };
      const t0 = Date.now(), once = () => exact(c, { ...like, out: dir, sound: heard?.res.video ?? own ?? (keep ? before : undefined) }, 'only what changed is filmed again', warnings, heard, save, over);
      let r = await once(), first = null;
      if (!r.spoilt && r.tints.length) {
        first = r.tints[0];
        log(`film.take: the whole picture takes on another colour at once at frame ${first.frame} (${first.by} of 255). It is filmed again once.`);
        fs.rmSync(dir, { recursive: true, force: true });  // made a moment ago, by this call
        r = await once();
      }
      if (r.spoilt) {
        log(`film.take: ${r.spoilt.whole}. Every frame is filmed again, so that nobody sees it.`);
        fs.rmSync(dir, { recursive: true, force: true });  // made a moment ago, by this call
        return await whole(r.spoilt.whole, r.tookS);
      }
      const { filmedAgain = [], joins = [], tints, ...res } = r;
      return note(res, { ...(count ? {} : { why: plan.why }), filmed: filmedAgain.length, of: n, stretches: stretches(filmedAgain), changed: plan.changed, joins, ...(first ? { twice: `the first time the whole picture took on another colour at once at frame ${first.frame} (${first.by} of 255)${tints.length ? ', and it did again' : ''}` } : {}), tookS: r2((Date.now() - t0) / 1000), wholeTakeS: wholeS, ...(gain.note ? { note: gain.note } : {}) });
    } finally { await release(); }
  }

  async function exact(c, { out, sound, maxWidth, format, quality, settle, maxSettle, attach, shows }, why, warnings, heard, save, over) {
    const t0 = Date.now(), dir = path.resolve(String(out)), given = Object.fromEntries(Object.entries({ maxWidth, format, quality, settle, maxSettle, attach, shows }).filter(([, v]) => v !== undefined));
    const known = { desc: packed(c.desc), looks: await looksOf(c), hud: c.shot.hud ? 'shown' : 'hidden' };
    const plays = !over || over.plan.film.length > 0;  // else nothing goes on in the game
    const skyBack = plays ? await sameSky(c, known, over ? json(path.join(over.dir, 'report.json')) : null) : null;
    if (plays) await stage(c);
    const { rows, cueRows, marks, scenes, sounds, again: filmedAgain, joins, spoilt, tints = [], warnings: also = [], ...r } = await shoot({ ...c.film, ...given, hud: c.shot.hud, out: dir }, { ...(plays ? await more(c) : { witness: true }), sound, about: c.about, way: 'exact', ...(over ? { over } : {}) }).finally(() => skyBack?.());
    if (spoilt) return { spoilt, tookS: r2((Date.now() - t0) / 1000) };
    const seen = review(c, 'exact', { rows, cues: cueRows, missed: 0, sounded: !!sound });
    const far = heard && apart(heard.rows, rows, c.names);
    const notes = [...new Set([...warnings, ...also, ...(c.notes ?? [])])];
    const hours = c.plan.frames.map(f => f.time).filter(t => t !== undefined);
    if (c.plan.world === 'held' && hours.length && Math.max(...hours) - Math.min(...hours) > 1) notes.push('the light changes in it while the world is held: the exposure stays that of its first frame, so towards night it gets darker than with world: "runs"');
    if (tints.length) notes.push(`the whole picture takes on another colour at once at frame ${tints.slice(0, 5).map(t => `${t.frame} (${t.by} of 255)`).join(', ')}, and nothing in the shot asks for it there: look at it, and film it anew if it shows`);
    if (far) for (const [n, d] of Object.entries(far.who)) if (d && d.worstM > 0.5) notes.push(`${n} stood up to ${r2(d.worstM)} m elsewhere in the live take the sound is from (at ${d.atS} s): the game drives them anew each time`);
    const res = { state: r.state, ...(r.reason ? { reason: r.reason } : {}), way: 'exact', why, video: r.video ?? null, ...seen, problems: seen.problems, frames: r.frames, fps: r.fps, seconds: r.seconds, confirmed: r.confirmed, steady: r.steady, width: r.width, height: r.height, worst: r.worst,
      ...(sound ? { soundFrom: String(sound), ...(heard ? { sound: heard.res.sound } : {}) } : c.hasSound ? { sound: 'none: it was not asked for' } : {}), ...(far ? { apart: far } : {}), ...(r.notReadBack ? { notReadBack: r.notReadBack } : {}), restored: r.restored, ...(r.notRestored ? { notRestored: r.notRestored } : {}),
      msPerFrame: r.msPerFrame, tookS: r2((Date.now() - t0) / 1000), ...(over ? { wholeS: json(path.join(over.dir, 'report.json'))?.wholeS } : { wholeS: r2((Date.now() - t0) / 1000) }), ...(notes.length ? { warnings: notes } : {}), ...(r.verdict ? { verdict: r.verdict } : {}), dir, next: `${seen.problems.length ? 'change the shot' : 'look at the video; for a change'}: const shot = await film.shotOf(${JSON.stringify(dir)}), change it, film.take(shot, { from: ${JSON.stringify(dir)} }) films only what changes` };
    return { ...save(res, { rows, cueRows, marks, scenes, sounds, known }), ...(over ? { filmedAgain, joins, tints } : {}) };
  }

  const one = {
    take,
    rehearse: (desc, opts = {}) => take(desc, { ...opts, way: 'rehearse' }),
    async plan(desc) {
      const c = await compile(desc, { make: false }), fit = chooseWay(c.shot, { hasSound: c.hasSound, gameFps: lastFps });
      return { state: 'valid', ...fit, frames: c.plan.count, fps: c.plan.fps, seconds: c.plan.seconds, events: c.events.map(e => ({ at: e.at, frame: Math.min(c.plan.count - 1, Math.ceil(e.at * c.plan.fps - 1e-6)), name: e.name })), warnings: [...c.warnings, ...c.plan.warnings] };
    },
  };
  // A description with shots is a film of several: each is filmed as if it stood alone, and they are cut together.
  const several = filmShots(ctx, { cap, json, fail, one, packed, unpacked }), ALL = [...new Set([...SHOT, ...FILM])];
  const either = name => optionsLike((desc, ...more) => (several.many(desc) ? several : one)[name](desc, ...more), ALL);
  return {
    take: either('take'), rehearse: either('rehearse'), plan: either('plan'),
    async shotOf(what, who) {
      const whole = await several.shotOf(what, who);
      if (whole) return whole;
      const dir = path.resolve(String(what?.dir ?? what)), had = json(path.join(dir, 'report.json'));
      if (!had?.desc) fail('film.shotOf', `there is no take with a description in ${dir}`);
      return unpacked(had.desc, who);
    },
    async changed(what, desc) {
      if (several.many(desc)) return several.changed(what, desc);
      const c = await compile(desc), { now, had, plan, exact: can } = await against(what, c, 'film.changed'), old = had.marks ?? had.all.map(r => r.mark), n = Math.max(now.marks.length, old.length), diff = Array.from({ length: n }, (_, i) => i).filter(i => now.marks[i] !== old[i]);
      const film = plan.film.reduce((k, [a, b]) => k + b - a + 1, 0);
      return { frames: now.marks.length, changed: stretches(diff), count: diff.length, same: n - diff.length, ...(can ? { again: { frames: film, whole: plan.whole, ...(plan.why ? { why: plan.why } : {}), ...(had.wholeS ? { wholeTakeS: had.wholeS } : {}), ...worth(plan, now.marks.length, had.wholeS) } } : {}) };
    },
  };
}

const SCENE = `const [x, y, z] = await me.pos(), p = await spawn.ped("s_m_x_aa_officeworkermid_00", { at: [x + 4, y, z], hold: true });`;
export const checks = [
  { name: 'film: a wrong description is told by its place, and a right one says when what happens and which way fits', changes: true, code: `${SCENE}
      try {
        const a = await p.pos(), cam = { pos: [a[0], a[1] - 4, a[2] + 0.5], target: p };
        const why = async shot => { try { await film.plan(shot); return "nothing"; } catch (e) { return e.message; } };
        const both = await why({ seconds: 2, camera: cam, actors: [{ who: p, do: [{ at: 0, walk: a, say: "Hello." }] }] }), late = await why({ seconds: 2, camera: cam, actors: [{ who: p, do: [{ at: 3, stop: true }] }] }), held = await why({ seconds: 2, world: "held", camera: cam, actors: [{ who: p, do: [{ at: 1, stop: true }] }] });
        const good = await film.plan({ seconds: 4, camera: cam, actors: [{ who: p, name: "clerk", start: { pos: a }, do: [{ at: 0.5, walk: [a[0] + 30, a[1], a[2]], by: 3 }, { at: 2, say: "Over here!" }] }] });
        const still = await film.plan({ seconds: 1, camera: [{ at: 0, pos: cam.pos, target: a }, { at: 0.9, pos: [a[0] + 1, a[1] - 4, a[2]], target: a }] });
        log(both, "|", late, "|", held, good);
        return /one thing at a time/.test(both) && /not in a shot/.test(late) && /held/.test(held) && good.way === "live" && good.events[1].frame === 60 && /more than they can walk/.test(good.warnings.join()) && still.way === "exact";
      } finally { await p.delete(); }` },
  { name: 'film: a rehearsal plays every event at its second, follows who it looks at, and finds who is out of the picture', changes: true, timeoutS: 90, code: `${SCENE}
      const q = await spawn.ped("s_m_x_aa_officeworkermid_00", { at: [x - 6, y - 30, z], hold: true });
      try {
        const a = await p.pos(), r = await film.rehearse({ seconds: 3, camera: [{ at: 0, from: p, pos: [0, -4, 0.6], target: p, fov: 40 }, { at: 2.9, from: p, pos: [2, -3, 0.6], target: p, fov: 40 }],
          actors: [{ who: p, name: "clerk", start: { pos: a, heading: 90 }, do: [{ at: 0.5, turn: 180 }, { at: 1.5, stop: true }] }, { who: q, name: "other", do: [{ at: 1, stop: true }] }], time: [{ at: 0, value: 9 }, { at: 2.9, value: 10 }] });
        log(r.state, r.events, r.problems, r.inPicture, r.confirmed, r.gameFps);
        const other = r.problems.join(" ");
        // How many frames have a moment of their own is the computer's: those that have none are said when they are more than 3 in 100, and every event has its second.
        const without = Number(/(\\d+) of 90 frames have no moment/.exec(other)?.[1] ?? 0);
        return r.way === "rehearse" && (without ? r.confirmed + without === 90 : r.confirmed >= 87) && r.confirmed >= 45 && r.events.length === 3 && r.events.every(e => Math.abs(e.happenedAt - e.at) < 0.1) && /other is never in the picture/.test(other) && !/clerk is/.test(other);
      } finally { await p.delete(); await q.delete(); }` },
  // The same object, filmed twice: what happens when, and where everybody and the camera are, is read back in both and compared.
  { name: 'game: one description is filmed live and exact, with every event at its time and everybody at the same place in both', in: ['game'], changes: true, timeoutS: 200, code: `
      const home = await me.pos(), made = [];
      try {
        await me.teleport([-2548.4, -3213.3]);
        let line = [];
        await until(async () => (line = (await world.street(me, { lineM: 120 }).catch(() => ({}))).line ?? []).length > 8, { timeout: 25000 });
        const here = await me.pos(), d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
        const near = line.reduce((b, q, i) => (d(q, here) < d(line[b], here) ? i : b), 0), a = line[near - 3], b = line[near], far = d(a, b), dir = [(b[0] - a[0]) / far, (b[1] - a[1]) / far], heading = Math.atan2(-dir[0], dir[1]) * 180 / Math.PI;
        const p = await spawn.ped("s_m_x_aa_officeworkermid_00", { at: here, hold: true }), car = await spawn.vehicle("bogan", { at: [a[0], a[1], a[2] + 1], heading, inside: false, keepPrevious: true }), driver = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00", { at: [here[0] + 2, here[1], here[2]], hold: true });
        made.push(p, driver, car); await car.put(driver, "driver"); await me.teleport([here[0] + dir[0] * 25, here[1] + dir[1] * 25, here[2]]); await sleep(1000);
        const s = await p.pos(), shot = { seconds: 4, fps: 20, camera: [{ at: 0, pos: [s[0] + dir[0] * 9, s[1] + dir[1] * 9, s[2] + 0.8], target: { entity: p, bone: "head" }, fov: 45 }, { at: 3.9, pos: [s[0] + dir[0] * 7, s[1] + dir[1] * 7, s[2] + 0.6], target: { entity: p, bone: "head" }, fov: 40 }],
          actors: [{ who: p, name: "clerk", start: { pos: s, heading }, do: [{ at: 0.5, walk: [s[0] + dir[0] * 4, s[1] + dir[1] * 4, s[2]] }, { at: 2.5, gesture: "wave hello" }, { at: 2.7, say: "Over here!" }] }, { who: car, name: "car", start: { pos: [a[0], a[1], a[2] + 0.6], heading }, do: [{ at: 0.2, drive: [b[0], b[1], b[2] + 1], speedKmh: 30, rolling: true }] }], time: [{ at: 0, value: 12 }, { at: 3.9, value: 13 }] };
        const live = await film.take(shot, { way: "live", maxWidth: 640, attach: false }), exact = await film.take(shot, { final: true, maxWidth: 640, attach: false });
        log({ far, live: live.events, missed: live.missed, exact: exact.events, state: exact.state, confirmed: exact.confirmed, apart: exact.apart, problems: [live.problems, exact.problems], sound: exact.soundFrom, arrivals: [live.arrivals, exact.arrivals], warnings: [live.warnings, exact.warnings] });
        await expect("live: every event within 0.1 s", live.events.length === 4 && live.events.every(e => Math.abs(e.happenedAt - e.at) <= 0.1));
        await expect("exact: every event within one frame, every frame confirmed", exact.events.every(e => Math.abs(e.happenedAt - e.at) <= 0.0501) && exact.confirmed === 80);
        await expect("the camera stands in one place in both", exact.apart.camera.worstM < 0.02);
        await expect("so do the people and the car", exact.apart.who.clerk.worstM < 0.6 && exact.apart.who.car.worstM < 2.5);
        await expect("the car goes on ahead in both, and stands on the road", [live, exact].every(r => r.arrivals.find(q => /car/.test(q.name))?.nearestM < far - 15 && !(r.warnings ?? []).some(w => /above their start/.test(w))));
        const same = await film.changed(live, shot), late = await film.changed(exact, { ...shot, actors: [shot.actors[0], { ...shot.actors[1], do: [...shot.actors[1].do, { at: 3, lights: "on" }] }] });
        log({ same, late });
        await expect("the same shot has the same frames whichever way it was filmed, headlights at 3 s change those from there on", same.count === 0 && late.changed.length === 1 && late.changed[0][0] === 60 && late.changed[0][1] === 79);
        const back = await p.pos();
        return !!exact.video && !!exact.soundFrom && Math.hypot(back[0] - s[0], back[1] - s[1]) < 0.5;
      } finally { for (const x of made) await x.delete().catch(() => {}); await me.teleport(home).catch(() => {}); }` },
  // The middle of a shot gets another lens; the join is measured by film.take itself.
  { name: 'game: after a change of the camera only those frames are filmed again, and no join is larger than a step of the take', in: ['game'], changes: true, timeoutS: 170, code: `${SCENE}
      try {
        const a = await p.pos(), at = (t, x, y, fov) => ({ at: t, pos: [a[0] + x, a[1] + y, a[2] + 0.6], target: { entity: p, bone: "head" }, fov });
        const shot = { seconds: 4, fps: 20, camera: [at(0, 0.6, -4, 42), at(1.9, 0.1, -3.5, 42), at(2.2, 0, -3.4, 42), at(2.5, -0.1, -3.35, 42), at(3.9, -0.5, -3, 42)], actors: [{ who: p, name: "clerk", start: { pos: a, heading: 180 }, do: [{ at: 0.3, gesture: "wave hello" }] }] };
        const one = await film.take(shot, { final: true, sound: false, maxWidth: 640, attach: false }), next = await film.shotOf(one);
        next.camera[2].fov = 36;
        const told = await film.changed(one, next), two = await film.take(next, { from: one, attach: false }), none = await film.take(next, { from: two, attach: false });
        log({ told, state: two.state, again: two.again, none: none.again, warnings: two.warnings });
        await expect("a change in the middle is told beforehand and is not the whole take", !told.again.whole && told.again.frames < 80 && told.changed.length === 1);
        await expect("no join is larger than what is natural there, or the whole take was filmed and it says why", two.again.joins.every(j => !j.seen) && (two.again.filmed < 80 || !!two.again.why));
        await expect("all frames are there and confirmed", two.state === "verified" && two.frames === 80 && !!two.video);
        return none.again.filmed === 0 && !!none.video;
      } finally { await p.delete(); }` },
];
