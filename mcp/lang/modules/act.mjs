// "Let them all dance", "everybody sit down", "a picture from behind with the street in it": what people ask of a cast and of
// the camera in one sentence, and what otherwise takes a list of clips by sex, a loop over everybody and a view worked out with rays.
const RAD = 180 / Math.PI;
const base = (path, who) => `ambient@scenarios@${path}@${who}@average@base`;
// path: the scenario its clip belongs to, for "female" and "male"; low: how far the head is above the feet at most, for the check.
const ways = (...paths) => ({ paths });
const ACTS = [
  [/\bsit|\bseat(ed)?\b/, { ...ways('sit@ground'), low: 1.25, name: 'sit on the ground' }],
  [/\btwerk/, { paths: ['stand@dance@twerk'], only: 'female', name: 'dance' }],
  [/\bdanc|\bparty\b|\brave\b/, { paths: ['stand@dance@hiphop@high', 'stand@dance@techno@high', 'stand@dance@latin@med', 'stand@dance@rock@med', 'stand@dance@hiphop@med', 'stand@dance@techno@med'], name: 'dance' }],
  [/\bcheer|\bapplau|\bcelebrat|\bclap/, { ...ways('stand@cheer'), name: 'cheer' }],
  [/\byoga|\bmeditat/, { ...ways('sit@ground@yoga'), low: 1.4, name: 'yoga' }],
  [/\bsit.?ups?/, { ...ways('lying@ground@situps'), low: 1.3, name: 'sit-ups' }],
  [/\bsleep|\blie\b|\blying|\blay\b|\bnap\b/, { ...ways('lying@ground@facedown@sleep'), low: 0.8, name: 'lie asleep on the ground' }],
  [/\bsunbath|\btan(ning)?\b/, { ...ways('lying@ground@sunbathe@facedown'), only: 'female', low: 0.8, name: 'sunbathe' }],
  [/\bselfie/, { ...ways('stand@cellphone@camera@selfie'), name: 'take a selfie' }],
  [/\bphone|\btext(ing)?\b/, { ...ways('stand@cellphone'), name: 'look at a phone' }],
  [/\bwav(e|ing|es)\b|\bgreet/, { clips: ['scripted@simple_character_strands@css_farmcd@ig3_crop_dust_directions', 'wave_loop_healed_1_farmer'], hand: true, name: 'wave' }],
  [/\bkneel/, { ...ways('kneel@inspect@ground'), low: 1.5, name: 'kneel' }],
];
const NAMES = ['dance', 'sit', 'lie', 'cheer', 'yoga', 'sit-ups', 'sunbathe', 'selfie', 'phone', 'wave', 'kneel'];
// "sit-ups" is not sitting: the longest thing said wins.
export const actFor = words => { const w = String(words).toLowerCase(); const hit = ACTS.map(([re, a]) => [w.match(re)?.[0].length ?? 0, a]).filter(([n]) => n).sort((a, b) => b[0] - a[0])[0]; return hit ? hit[1] : null; };

export const api = [
  { name: 'Group.act', sig: 'group.act(name, { facing, seconds = 600 } = {})  |  ped.act(name, …)  |  (await group(await world.find({ tag: "guests" }))).act("sit")', returns: '{ doing, count, of, state, reason?, failed? }', changes: 'the people\'s task', required: ['state', 'count'],
    tags: ['everybody dances', 'let them dance', 'they all dance', 'make them sit', 'wave at me', 'let her wave', 'sit down', 'sit on the ground', 'let them all sit', 'all of them sit down', 'lie down', 'cheer', 'crowd cheers', 'do yoga', 'what they are doing', 'people doing something', 'keep dancing'],
    summary: `A person, or everybody in a group, keeps doing something: ${NAMES.join(', ')}. Each gets a clip that fits men or women, not all the same step, and what they did before ends first. facing: an entity, a place or degrees they turn to; without it they stay as they stand. It goes on for seconds (at most 600), or until ped.stop() or the next act. "verified": every one of them is seen to do it, and for sitting and lying their heads have come down, for waving a hand has come up. Anything else: anim.perform(ped, words) for one person, anim.scenario for the game's own scenes.`,
    example: 'const cast = await spawn.peds("a_f_x_aa_activewear_casual_mixed_mid_00", { count: 4, formation: "circle", at: me, spacing: 2, hold: true }); return await cast.act("dance", { facing: me })' },
  { name: 'cam.behind', sig: 'cam.behind(who = me, { show: entity | list, distanceM = 3, turn = true, fov = 55 } = {})', returns: '{ pos, headingDeg, turnedDeg, seesM, state, reason? }', changes: 'camera', required: ['state'],
    tags: ['from behind', 'seen from behind', 'picture from behind', 'behind me', 'back view', 'over the shoulder', 'with the street in it', 'with the city in the background', 'looking down the street', 'back to the camera'],
    summary: 'The camera behind somebody, with what they look at in the picture: show: "street" (down the nearest street), an entity, a place or [x, y, z]; without it, whatever lies in front of them. The way with the clearest view is taken, a wall between them and the lens is avoided, and they are turned to face that way (turn: false leaves them). seesM: how far the view goes before something solid. Then shot(), and cam.release() when done. From the front: cam.closeup(who, "face" | "body").',
    example: 'try { const c = await cam.behind(me, { show: "street" }); await shot({ overlay: false }); return c } finally { await cam.release() }' },
  { name: 'cam.lookOut', sig: 'cam.lookOut(who = me, { seconds = 12, sweepDeg = 100, heading, pitchDeg = -8, pictures = 3, fov = 60 } = {})', returns: '{ pos, headingDeg, sweptDeg, seesM, pictures, state, reason? }', changes: 'camera', required: ['state'],
    tags: ['show me the view', 'show the view', 'look over the city', 'look around from here', 'panorama', 'pan', 'pan over the skyline', 'view from the roof', 'skyline', 'overlook', 'what can I see from here', 'sweep the camera'],
    summary: 'Shows the view from where somebody stands: the camera goes to just in front of their eyes (past the parapet when they stand at an edge: me.toEdge() first on a roof), pans slowly sweepDeg from one side to the other, takes pictures on the way, and gives the view back. heading: the middle of the sweep, by default the way they face. pitchDeg: negative looks down. pictures: 0 to 6, spread over the sweep. seesM: how far it sees straight ahead (300 is the most it measures).',
    example: 'await game.setClock(22, 30); await me.toEdge().catch(() => {}); return await cam.lookOut(me, { seconds: 10 })' },
];

export function install({ globals, calls, call1, sleep, point, me, GtaError, Entity, Ped, round }) {
  const turnTo = async (p, facing) => { if (typeof facing === 'number') await p.setHeading(facing); else { const h = await p.headingTo(facing); await p.setHeading(h); } };
  async function act(people, words, o = {}, what) {
    const extra = Object.keys(o ?? {}).filter(k => !['facing', 'seconds'].includes(k)); if (extra.length) throw new GtaError(`${what}: unknown option ${extra.join(', ')}. It takes facing, seconds.`);
    const it = typeof words === 'string' ? actFor(words) : null;
    if (!it) throw new GtaError(`${what}(what): one of ${NAMES.join(', ')}.`, { fix: 'const p = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00"); return await anim.perform(p, "wave")' });
    if ('facing' in o && (o.facing === undefined || o.facing === null)) throw new GtaError(`${what}({ facing }): it was given but empty. Leave it out and they stay as they stand.`);
    const seconds = o.seconds ?? 600; if (!(seconds > 0 && seconds <= 600)) throw new GtaError(`${what}: seconds is more than 0, at most 600. Ask again for longer.`);
    if (!people.length) throw new GtaError(`${what}: the group is empty, so there is nobody to do it.`);
    if (it.only) it.note = `${it.name} is a clip for ${it.only === 'female' ? 'women' : 'men'}`;
    const male = (await calls(people.map(p => ({ name: 'IS_PED_MALE', args: [p] })))).map(r => !!(r?.value ?? r));
    const clip = it.clips?.[1] ?? 'base';
    const one = async (p, i) => {
      const dict = it.clips ? it.clips[0] : base(it.paths[i % it.paths.length], it.only ? it.only + '_a' : male[i] ? 'male_a' : 'female_a');
      await p.stop({ immediate: true }).catch(() => {}); if (o.facing !== undefined) await turnTo(p, o.facing);
      const r = await globals.anim.play(p, dict, clip, { durationMs: Math.round(seconds * 1000), blendIn: 0.3, phase: people.length > 1 ? (i * 0.37) % 1 : 0 });
      return { p, dict, state: r.state, reason: r.reason };
    };
    const seen = async r => {
      const on = (await globals.anim.playing(r.p, r.dict, clip).catch(() => null))?.value?.playing === true; if (!on || !it.low && !it.hand) return on;
      if (it.hand) { const b = (await r.p.bones(['SKEL_R_Hand', 'SKEL_L_Hand', 'SKEL_Head'])).bones; return b.length < 3 || Math.max(b[0].pos[2], b[1].pos[2]) > b[2].pos[2] - 0.1; }
      const b = (await r.p.bones(['SKEL_Head', 'SKEL_L_Foot', 'SKEL_R_Foot'])).bones; if (b.length < 3 || b.some(x => !x.pos)) return true;
      return b[0].pos[2] - Math.min(b[1].pos[2], b[2].pos[2]) < it.low;
    };
    let todo = await Promise.all(people.map(one)), bad = todo;
    for (let turn = 0; turn < 2 && bad.length; turn++) {
      if (turn) await Promise.all(bad.map(async r => Object.assign(r, await one(r.p, people.indexOf(r.p)))));
      for (const t0 = Date.now(); bad.length && Date.now() - t0 < 2500;) { await sleep(300); const on = await Promise.all(bad.map(seen)); bad = bad.filter((_, i) => !on[i]); }
    }
    const n = people.length - bad.length;
    // The simulator plays no clips. Said as that, or the next script is written round a fault that is not there.
    if (!n && bad.every(r => r.state === 'unsupported' || /clip playback requires/.test(r.reason ?? '')) && (await globals.game.status().catch(() => null))?.simulator)
      return { doing: it.name, count: 0, of: people.length, state: 'unsupported', reason: 'the simulator plays no clips; in the game this same call does, and checks it. Nothing else is needed.' };
    return { doing: it.name, count: n, of: people.length, state: n === people.length ? 'verified' : n ? 'partial' : 'failed', ...(it.note ? { note: it.note } : {}),
      ...(bad.length ? { failed: bad.map(r => r.p), reason: `${bad.length} of ${people.length} are not seen to do it${bad[0].reason ? ': ' + bad[0].reason : ''}` } : {}) };
  }

  async function behind(...args) {
    if (args.length && (args[0] === undefined || args[0] === null)) throw new GtaError('cam.behind(who): it was given but empty, which is nobody. Leave it out for the player.');
    if (args.length && (typeof args[0] !== 'object' || Array.isArray(args[0]))) throw new GtaError('cam.behind(who): a person, a vehicle or another entity, or leave it out for the player.');
    const who = args[0] instanceof Entity ? args[0] : me, o = (args[0] instanceof Entity ? args[1] : args[0] ?? args[1]) ?? {};
    const extra = Object.keys(o).filter(k => !['show', 'distanceM', 'turn', 'fov'].includes(k)); if (extra.length) throw new GtaError(`cam.behind: unknown option ${extra.join(', ')}. It takes show, distanceM, turn, fov.`);
    if ('show' in o && (o.show === undefined || o.show === null)) throw new GtaError('cam.behind({ show }): it was given but empty. Leave it out for what lies in front of them.');
    const far = o.distanceM ?? 3; if (!(far >= 1 && far <= 30)) throw new GtaError('cam.behind: distanceM is 1 to 30.');
    const p = await who.pos(), h0 = await who.heading(), W = globals.world, norm = h => ((h % 360) + 360) % 360, diff = (a, b) => Math.abs(((a - b + 540) % 360) - 180);
    const toward = q => norm(Math.atan2(-(q[0] - p[0]), q[1] - p[1]) * RAD);
    let ways, aim = null, street = null;
    if (o.show === 'street') {
      const st = await W.street(who).catch(() => null), n = st?.node; if (!n) throw new GtaError('cam.behind({ show: "street" }): no street near them. Leave show out, or go to a road.', { fix: 'await me.goto("Ocean Dr"); return await cam.behind(me, { show: "street" })' });
      // Down the street both ways, from where they stand: at a point of it 30 m along, not at the wall beside them.
      const a = n.headingDeg / RAD; street = n.name ?? st.name; ways = [30, -30, 18, -18].map(k => toward([n.pos[0] - Math.sin(a) * k, n.pos[1] + Math.cos(a) * k]));
    } else if (o.show !== undefined) { aim = o.show instanceof Entity ? await o.show.pos() : await point(o.show); ways = [toward(aim)]; }
    else ways = o.turn === false ? [h0] : [0, 25, -25, 50, -50].map(d => norm(h0 + d));
    const seat = await who.vehicle?.().catch(() => null), back = seat ? Math.max(far, 6.5) : far, ignore = seat ?? who, tries = [];
    for (const h of [...new Set(ways)]) for (const up of seat ? [2, 3] : [0.75, 1.8]) {
      const a = h / RAD, f = [-Math.sin(a), Math.cos(a)], eye = [p[0], p[1], p[2] + 0.6], lens = [p[0] - f[0] * back + f[1] * 0.6, p[1] - f[1] * back - f[0] * 0.6, p[2] + up];
      const [b, v] = await Promise.all([W.raycast(eye, lens, { ignore, solid: true }), W.raycast([p[0] + f[1] * 0.6, p[1] - f[0] * 0.6, p[2] + up], [p[0] + f[0] * 80, p[1] + f[1] * 80, p[2] + up + 1], { ignore, solid: true })]);
      const sees = v.hit ? v.distanceM ?? 0 : 80; tries.push({ h, f, lens, sees, free: !b.hit, score: (b.hit ? -200 : 0) + sees - diff(h, h0) / 6 - up });
    }
    const best = tries.sort((a, b) => b.score - a.score)[0], turnedDeg = o.turn === false ? 0 : Math.round(diff(best.h, h0));
    if (turnedDeg > 3 && !seat) { await who.setHeading(best.h); await sleep(400); }
    const on = aim ?? [p[0] + best.f[0] * 12, p[1] + best.f[1] * 12, p[2] + 0.2];
    // Looking a little past them, so that they stand in the picture and do not fill it.
    const target = [p[0] + best.f[0] * 12, p[1] + best.f[1] * 12, p[2] + Math.max(-3, Math.min(6, (on[2] - p[2]) * 0.3)) + 0.2];
    await globals.cam.lookAt(target, { pos: best.lens, fov: o.fov ?? 55 }); await sleep(250);
    const view = (await globals.cam.frame(who).catch(() => null))?.value, ok = best.free && view?.onScreen !== false && (o.turn === false || !!seat || diff(await who.heading(), best.h) < 25);
    return { pos: best.lens.map(v => round(v, 2)), headingDeg: Math.round(best.h), turnedDeg, seesM: Math.round(best.sees), ...(street ? { street } : {}), state: ok ? 'verified' : 'partial', ...(ok ? {} : { reason: !best.free ? 'something solid stands between them and the lens' : view?.onScreen === false ? 'they are not in the picture' : 'they did not turn' }) };
  }
  async function lookOut(...args) {
    if (args.length && (args[0] === undefined || args[0] === null)) throw new GtaError('cam.lookOut(who): it was given but empty, which is nobody. Leave it out for the player.');
    if (args.length && (typeof args[0] !== 'object' || Array.isArray(args[0]))) throw new GtaError('cam.lookOut(who): a person, a vehicle or another entity, or leave it out for the player.');
    const who = args[0] instanceof Entity ? args[0] : me, o = (args[0] instanceof Entity ? args[1] : args[0] ?? args[1]) ?? {}, LIMITS = { seconds: [3, 60], sweepDeg: [0, 360], heading: [-360, 360], pitchDeg: [-80, 60], pictures: [0, 6], fov: [15, 100] };
    const extra = Object.keys(o).filter(k => !LIMITS[k]); if (extra.length) throw new GtaError(`cam.lookOut: unknown option ${extra.join(', ')}. It takes ${Object.keys(LIMITS).join(', ')}.`);
    for (const [k, v] of Object.entries(o)) if (!(typeof v === 'number' && v >= LIMITS[k][0] && v <= LIMITS[k][1])) throw new GtaError(`cam.lookOut: ${k} is ${LIMITS[k].join(' to ')}.`);
    const { seconds = 12, sweepDeg = 100, pitchDeg = -8, pictures = 3, fov = 60 } = o, W = globals.world, p = await who.pos(), h = o.heading ?? await who.heading(), a = h / RAD, f = [-Math.sin(a), Math.cos(a)];
    const seat = await who.vehicle?.().catch(() => null), ignore = seat ?? who, up = seat ? 1.6 : 1.1, eye = [p[0], p[1], p[2] + up];
    // As far out as there is room for, so that neither the parapet nor the one who looks is in the picture.
    let out = 2.5; const wall = await W.raycast(eye, [eye[0] + f[0] * 3, eye[1] + f[1] * 3, eye[2]], { ignore, solid: true }).catch(() => null); if (wall?.hit) out = Math.max(0.3, (wall.distanceM ?? 0.8) - 0.5);
    const pos = [eye[0] + f[0] * out, eye[1] + f[1] * out, eye[2]], ahead = await W.raycast(pos, [pos[0] + f[0] * 300, pos[1] + f[1] * 300, pos[2] + 300 * Math.tan(pitchDeg / RAD / 4)], { ignore, solid: true }).catch(() => null);
    const half = sweepDeg / 2, pan = await globals.timeline.start({ duration: seconds, hold: true, tracks: [{ name: 'lookout', kind: 'camera', keys: [{ at: 0, pos, rot: [pitchDeg, 0, h + half], fov }, { at: seconds, pos, rot: [pitchDeg, 0, h - half], fov, ease: 'smooth' }] }] });
    let taken = 0, held = false; const from = Date.now();
    try {
      for (let i = 0; i < pictures; i++) { const at = 1000 * (0.8 + (seconds - 1.6) * (pictures === 1 ? 0.5 : i / (pictures - 1))); await sleep(Math.max(0, from + at - Date.now())); const r = await globals.shot({ overlay: false }).catch(() => null); if (r) taken++; }
      await sleep(Math.max(0, from + seconds * 1000 - Date.now()));
      const v = await globals.spatial.view(); held = Math.hypot(...v.pos.map((x, i) => x - pos[i])) < 1;
    } finally { await pan.stop().catch(() => {}); }
    const ok = held && taken === pictures;
    return { pos: pos.map(v => round(v, 2)), headingDeg: Math.round(h), sweptDeg: sweepDeg, seesM: Math.round(ahead?.hit ? ahead.distanceM ?? 0 : 300), pictures: taken, state: ok ? 'verified' : 'partial', ...(ok ? {} : { reason: held ? `${taken} of ${pictures} pictures were taken` : 'the camera did not stay at its place' }) };
  }
  return { into: {
    Ped: { async act(words, options) { return await act([this], words, options, 'ped.act'); } },
    Group: { async act(words, options) { return await act(this.members.filter(m => m instanceof Ped), words, options, 'group.act'); } },
    cam: { behind, lookOut },
  } };
}

import { tidy } from '../check_tidy.mjs';
export const checks = [
  { name: 'six people dance round the player, then all sit down', in: ['game'], changes: true, timeoutS: 60, code: tidy('const cast = await spawn.peds(["a_f_x_aa_activewear_casual_mixed_mid_00", "a_m_x_aa_activewear_casual_mixed_mid_00", "a_f_x_aa_activewear_casual_mixed_mid_00", "a_m_x_aa_activewear_casual_mixed_mid_00", "a_f_x_aa_activewear_casual_mixed_mid_00", "a_m_x_aa_activewear_casual_mixed_mid_00"], { formation: "circle", at: me, spacing: 2, hold: true }); const a = await cast.act("dance", { facing: me }), b = await cast.act("sit"), w = await cast.members[0].act("wave", { facing: me }); log(a, b, w); return a.state === "verified" && b.state === "verified" && b.count === 6 && w.state === "verified"') },
  { name: 'behind the player with the street in the picture', in: ['game'], changes: true, timeoutS: 60, code: tidy('try { const c = await cam.behind(me, { show: "street" }); log(c); const v = (await cam.frame(me)).value; return c.state === "verified" && c.seesM > 15 && v.onScreen === true; } finally { await cam.release(); }') },
  { name: 'the view is panned over from beside the player', in: ['game'], changes: true, timeoutS: 40, code: tidy('const r = await cam.lookOut(me, { seconds: 5, pictures: 2 }); log(r); return r.state === "verified" && r.pictures === 2;') },
  { name: 'an act nobody knows, and an empty one, are refused', changes: false, code: 'const say = async f => { try { await f(); return ""; } catch (e) { return e.message; } }; const a = await say(() => me.act("fly a kite")), b = await say(() => me.act("sit", { facing: undefined })), c = await say(() => cam.behind(undefined)), d = await say(() => cam.behind(me, { show: null })); log(a, b, c, d); return /one of dance/.test(a) && /given but empty/.test(b) && /which is nobody/.test(c) && /given but empty/.test(d)' },
];
