// Four things people ask for in passing that took an agent a page of natives: flat tyres, a gun out of sight, a weapon given up,
// and a player nothing can hurt until told otherwise.
import { tidy } from '../check_tidy.mjs';
import { joaat } from '../../natives.mjs';
import { onOff } from '../onoff.mjs';
// The game's numbers for the wheels: 2 and 3 are the middle pair of a lorry.
const TYRES = { 'front left': 0, 'front right': 1, 'middle left': 2, 'middle right': 3, 'rear left': 4, 'rear right': 5 };
const BARE = '0x5595784F', JOB = 'player:invincible';

export const api = [
  { name: 'Vehicle.popTyres', sig: 'vehicle.popTyres(which = "all")', returns: '{ flat: { "front left": bool, ... }, wheels, state, reason? }', changes: 'vehicle',
    tags: ['flat tyre', 'flat tire', 'pop the tyres', 'burst the tires', 'puncture', 'let the air out', 'slash the tyres'],
    summary: 'Burst a vehicle\'s tyres, read back wheel by wheel. which: "front left", "front right", "rear left", "rear right", a list, or "all". vehicle.repair() makes them whole again.',
    example: 'const car = (await me.lastVehicle()) ?? await spawn.vehicle("bogan"); return await car.popTyres()' },
  { name: 'Ped.putAway', sig: 'ped.putAway({ hide = true } = {})  |  me.putAway()', returns: '{ was, hidden, state, reason? }', changes: 'weapon',
    tags: ['holster', 'put the gun away', 'hide my gun', 'hide the weapon', 'lower the weapon', 'empty hands', 'unarmed', 'no weapon in the picture'],
    summary: 'The weapon out of the hand, and with hide the guns on the back and hip out of sight too, for a picture or a talk. They still own it: ped.give(weapon) takes it in the hand again.',
    example: 'return await me.putAway()' },
  { name: 'Ped.dropWeapon', sig: 'ped.dropWeapon(weapon = the one in the hand, { leave = false } = {})  |  me.dropWeapon()', returns: '{ weapon, gone, state, reason? }', changes: 'weapon',
    tags: ['drop the gun', 'throw the weapon away', 'take the gun away', 'swap the weapon', 'remove a weapon', 'without the rifle', 'disarm'],
    summary: 'They no longer have this weapon. leave: true lets it lie on the ground, else it is gone. To swap one for another: dropWeapon(), then give(other).',
    example: 'await me.give("pistol"); return await me.dropWeapon("pistol")' },
  { name: 'Ped.sitOn', sig: 'ped.sitOn(seat, { clip: { dict, clip }, seconds = 600 } = {})', returns: '{ sitting, on, seatM, offCm?, state, reason? }', changes: 'the person\'s task and place', required: ['state'],
    tags: ['sit on a chair', 'sit on every chair', 'take a seat', 'sit at the table', 'sit down on the bench', 'sit on the stool', 'sitting on a chair', 'put them on the chairs'],
    summary: 'Somebody sits on a chair, stool, crate or bench: any object of about that height. The seat and the back of it are felt out, they sit with their back to the backrest, and the chair is held in its place. One person on one seat; spawn.models("chair", { around: table, count: 4 }) puts chairs round a table. seatM: how high the seat is. They stay until ped.stop(), which has them get up. clip: what they do there, any clip of the game or of your own (anim.clips("sitting talk") finds some): it is put on this seat by the body, whatever height it was made for, again and again for so many seconds; offCm is how far the underside of the thighs is over the seat (below 0: in it), measured on the body. Something in the hand: ped.hand(thing), before or after. To walk there, sit down, act and get up in one take: anim.compose. On the ground: ped.act("sit").',
    example: 'const chair = await spawn.model("chair", { at: await me.spot({ ahead: 3 }) }), p = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00"); return await p.sitOn(chair)' },
  { name: 'me.invincible', sig: 'me.invincible(on = true)', returns: '{ invincible, held?, state, reason? }', changes: 'player',
    tags: ['invincible', 'god mode', 'cannot die', 'nothing can kill me', 'immortal', 'no damage', 'unkillable'],
    summary: 'Nothing hurts the player until me.invincible(false). It is held inside the game (set again every second, after a mission or a script took it off), so no script of yours has to stay running. After a switch between Jason and Lucia call it again. Other people and cars: entity.invincible().',
    example: 'return await me.invincible()' },
];

// How far from the seat's heading somebody on it looks: front is what entity.front() says, back what the felt back says, or null.
export const sitTurn = (front, back) => { const own = front?.front === 'known' ? front.turnDeg : null; return front?.from === 'use' && own !== null ? own : back ?? own; };
export function install({ E, globals, calls, call1, sleep, GtaError, handleOf, Entity, Ped, Vehicle, round }) {
  const until = async (fn, ms) => { for (const end = Date.now() + ms; ;) { if (await fn()) return true; if (Date.now() > end) return false; await sleep(80); } };
  const known = (o, list, what) => { const bad = Object.keys(o ?? {}).filter(k => !list.includes(k)); if (bad.length) throw new GtaError(`${what}: unknown option ${bad.join(', ')}. It takes ${list.join(', ')}.`); };
  const stop = Ped.prototype.stop, held = (E.heldOnSeats ??= new Set());
  async function putAway(ped, o = {}) {
    known(o, ['hide'], 'ped.putAway'); const hide = onOff(o.hide ?? true, 'ped.putAway: hide', GtaError), had = await ped.ammo();
    await call1('SET_CURRENT_PED_WEAPON', ped, BARE, true, 0, false, false, 4);
    const empty = await until(async () => !(await ped.ammo()).equipped, 2500);
    if (hide) await call1('_HIDE_PED_WEAPONS', ped, 2, true).catch(() => {});
    const shown = async () => (await calls(Array.from({ length: 13 }, (_, i) => ({ name: '_IS_PED_HOLDING_WEAPON_AT_ATTACH_POINT', args: [ped, i] })))).map(v => !!v);
    // What still shows on the body is made invisible, piece by piece.
    let left = await shown();
    if (hide && left.some(Boolean)) {
      for (const [i, on] of left.entries()) if (on) { const w = await call1('GET_CURRENT_PED_WEAPON_ENTITY_INDEX', ped, i); if (w) await call1('SET_ENTITY_VISIBLE', w, false, false).catch(() => {}); }
      await sleep(150); left = await shown();
    }
    const hidden = !left.some(Boolean), ok = empty && (!hide || hidden);
    return { was: had.name === 'nothing' ? null : had.name ?? null, hidden, state: ok ? 'verified' : 'partial', ...(ok ? {} : { reason: empty ? 'a weapon still shows on the body' : 'it is still in the hand' }) };
  }
  async function dropWeapon(ped, weapon, o = {}) {
    known(o, ['leave'], 'ped.dropWeapon'); const leave = onOff(o.leave ?? false, 'ped.dropWeapon: leave', GtaError);
    let a = await ped.ammo(weapon); const name = a.name;
    if (!a.weapon || !a.carried) return { weapon: name === 'nothing' ? null : name, gone: true, state: 'verified', reason: 'they did not carry it' };
    const id = a.weapon;
    if (!a.equipped) { await call1('SET_CURRENT_PED_WEAPON', ped, id, true, 0, false, false, 4); await until(async () => (await ped.ammo(id)).equipped, 2500); }
    const thing = await call1('MAKE_PED_DROP_WEAPON', ped, true, 0, false, false);
    const gone = await until(async () => !(await ped.ammo(id)).carried, 3000);
    if (gone && !leave && thing) await (await globals.entity(thing)).delete({ force: true }).catch(() => {});
    return { weapon: name, gone, state: gone ? 'verified' : 'failed', ...(gone ? {} : { reason: 'the game did not let them drop it here' }) };
  }
  // The game's own sitting spot, hung on the chair as its scripts do it: at a table, else a plain chair.
  const SPOTS = [0x3E5C6B0D, 0xCE2530B4];
  async function sitOn(ped, seat, o = {}) {
    known(o, ['clip', 'seconds'], 'ped.sitOn'); if (o.clip !== undefined && !(o.clip?.dict && o.clip?.clip)) throw new GtaError('ped.sitOn: clip is { dict, clip }; anim.clips("sitting talk") finds some.'); if (o.seconds !== undefined && !(o.clip && o.seconds >= 1 && o.seconds <= 600)) throw new GtaError('ped.sitOn: seconds (1 to 600) is how long the clip goes on, so it needs a clip. Without one they stay until ped.stop().'); if (!(seat instanceof Entity) || seat instanceof Ped || seat instanceof Vehicle) throw new GtaError('ped.sitOn(seat): a chair, stool, bench or crate that stands in the world, as spawn.model or world.find gives it. For a car: ped.getIn(car).', { fix: 'const chair = await spawn.model("chair"), p = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00"); return await p.sitOn(chair)' });
    if (await ped.vehicle()) await ped.stop().catch(() => {});
    await seat.freeze(true);
    const box = await globals.spatial.box(seat), ax = await globals.spatial.axes(seat), [lo, hi] = [box.min, box.max], mid = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2], base = ax.toWorld([mid[0], mid[1], lo[2]]);
    const feel = async (x, y) => { const h = await globals.world.raycast(ax.toWorld([mid[0] + x * (hi[0] - lo[0]), mid[1] + y * (hi[1] - lo[1]), hi[2] + 0.4]), ax.toWorld([mid[0] + x * (hi[0] - lo[0]), mid[1] + y * (hi[1] - lo[1]), lo[2] + 0.02]), { ignore: ped, solid: true }).catch(() => null); return h?.hit ? h.pos[2] - base[2] : null; };
    const sides = [[0, 0.42, 180], [0, -0.42, 0], [0.42, 0, 90], [-0.42, 0, 270]], top = await feel(0, 0), felt = await Promise.all(sides.map(s => feel(s[0], s[1])));
    const seatM = top ?? Math.min(...felt.filter(z => z !== null), (hi[2] - lo[2]) * 0.5);
    if (!(seatM > 0.2 && seatM < 1.3)) return { sitting: false, on: seat, seatM: round(seatM, 2), state: 'failed', reason: `its seat is ${round(seatM, 2)} m high: nobody sits on that` };
    // Where it is higher than the seat is the back, unless the game itself says which way people sit on this model. Where neither is
    // known the front of the thing counts, and on a stool, which has none, they sit the way they already face.
    let back = null; felt.forEach((z, i) => { if (z !== null && z > seatM + 0.12 && (back === null || z > felt[back])) back = i; });
    const turn = sitTurn(await seat.front?.({ look: false }).catch(() => null), back === null ? null : sides[back][2]) ?? (await ped.heading() - await seat.heading() + 360) % 360, a = (await seat.heading() + turn) / 57.29578;
    // Who sits in the middle of something deep has their shins in it, so there they sit further to the front. edge: how far the seat goes on before the
    // middle; front: where it is closed below, for shins cannot go under that (null: legs can go under it).
    const ahead = [-Math.sin(a), Math.cos(a)], over = (d, z) => [base[0] + ahead[0] * d, base[1] + ahead[1] * d, base[2] + z], reach = Math.max(hi[0] - lo[0], hi[1] - lo[1]) / 2, ray = (f, t) => globals.world.raycast(f, t, { ignore: ped, solid: true }).catch(() => null);
    const depths = Array.from({ length: Math.min(16, Math.floor(reach / 0.07)) }, (_, i) => 0.07 * (i + 1)), [closed, ...tops] = await Promise.all([ray(over(reach + 0.2, seatM * 0.45), over(0, seatM * 0.45)), ...depths.map(d => ray(over(d, hi[2] - lo[2] + 0.4), over(d, 0.02)))]);
    const ends = tops.findIndex(h => !h?.hit || Math.abs(h.pos[2] - base[2] - seatM) > 0.1), edge = ends < 0 ? depths.at(-1) ?? 0 : depths[ends - 1] ?? 0, front = closed?.hit ? (closed.pos[0] - base[0]) * ahead[0] + (closed.pos[1] - base[1]) * ahead[1] : null;
    // toes: how far before the hips the feet are. Two hands of the seat stay before the hips.
    const further = toes => Math.max(0, Math.min(edge - 0.2, Math.max(edge - 0.3, front === null ? 0 : front + 0.2 - toes)));
    if (o.clip) {
      // On the seat from the first frame: one clip of their own, in which the body rests on the surface that was felt.
      // The floor is the one the seat stands on: a ray before a long seat hits the seat itself. They are held, so nothing pushes them off either.
      const face = (a * 57.29578 + 360) % 360, out = reach + 0.35, make = spot => globals.anim.compose({ who: ped, at: over(out, 1), heading: face, ground: base[2], steps: [{ sit: spot, heading: face, on: true }, { clip: o.clip }] });
      let top = over(0, seatM), act = await make(top);
      // Only legs that hang down need the edge: who lies or has their legs up stays in the middle.
      const feet = [0, 0.25, 0.5, 0.75, 1].flatMap(f => Object.values(act.at(act.seconds * f).feet).map(x => x.pos)), low = feet.filter(f => f[2] < top[2] - 0.2);
      const by = low.length > feet.length / 2 ? further(Math.min(...low.map(f => (f[0] - base[0]) * ahead[0] + (f[1] - base[1]) * ahead[1]))) : 0;
      if (by > 0.03) act = await make(top = over(by, seatM));
      const { dict, clip } = act.people[0];
      await act.show(0); await call1('FREEZE_ENTITY_POSITION', ped, true); held.add(await handleOf(ped));
      const played = await globals.anim.play(ped, dict, clip, { blendIn: 0, durationMs: Math.round((o.seconds ?? 600) * 1000) }); await sleep(500);
      // The underside of each thigh as the game has the body, against the seat; a ray that only people stop, from so little below that feet under the seat are not in its way.
      // Flesh gives: in the game's own way of sitting it is 3 cm in for a man, 6.5 for a woman. Up to 4 more is within what clips differ.
      const q = (await ped.bones(['SKEL_L_THIGH', 'SKEL_L_CALF', 'SKEL_R_THIGH', 'SKEL_R_CALF'])).bones.map(b => b.pos), under = [];
      for (const [t, c] of [[q[0], q[1]], [q[2], q[3]]]) if (t && c) { const p = t.map((v, i) => v + (c[i] - v) * 0.2), h = await globals.world.raycast([p[0], p[1], p[2] - 0.25], [p[0], p[1], p[2] + 0.1], { flags: 'peds' }).catch(() => null); if (h?.hit && h.entity?.handle === ped.handle) under.push((h.pos[2] - top[2]) * 100); }
      const offCm = under.length ? round(under.reduce((n, v) => n + v, 0) / under.length, 1) : null, on = offCm !== null && offCm > -10.5 && offCm < 4;
      return { sitting: on, on: seat, seatM: round(seatM, 2), offCm, state: on && played.value?.playing ? 'verified' : 'partial', ...(on ? {} : { reason: offCm === null ? 'the body was not found over the seat' : `the body is ${Math.abs(offCm)} cm ${offCm > 0 ? 'over' : 'in'} the seat` }) };
    }
    // From the floor before the seat; from further off they walk to it first.
    if (await ped.distance(seat) > 2) await ped.setPos([base[0] - Math.sin(a) * 0.8, base[1] + Math.cos(a) * 0.8, base[2]], { heading: (a * 57.29578) % 360 });
    await calls([{ name: 'FREEZE_ENTITY_POSITION', args: [ped, false] }, { name: 'SET_BLOCKING_OF_NON_TEMPORARY_EVENTS', args: [ped, true] }, { name: 'SET_PED_KEEP_TASK', args: [ped, true] }]);
    const by = further(0.5), t = turn / 57.29578, middle = over(by, 0);
    const using = async () => (await calls(SPOTS.map(h => ({ name: 'IS_PED_USING_SCENARIO_HASH', args: [ped, h] })))).some(Boolean);
    const seated = async () => { if (!await using()) return false; const q = (await ped.bones(['SKEL_Pelvis'])).bones[0]?.pos; return !!q && Math.hypot(q[0] - middle[0], q[1] - middle[1]) < 0.4 && q[2] - base[2] > seatM - 0.15 && q[2] - base[2] < seatM + 0.35; };
    let ok = false;
    for (const spot of SPOTS) {
      const at = await call1('CREATE_SCENARIO_POINT_HASH_ATTACHED_TO_ENTITY', seat, 0, spot, [mid[0] - Math.sin(t) * by, mid[1] + Math.cos(t) * by, lo[2] + seatM], t, 0, 0, false).catch(() => null); if (!at) continue;
      await call1('TASK_USE_SCENARIO_POINT', ped, at, 0, -1, false, true, 0, false, -1, false, false);
      if (ok = await until(seated, 7000)) break;
    }
    if (!ok && (await globals.game.status().catch(() => null))?.simulator) return { sitting: false, on: seat, seatM: round(seatM, 2), state: 'unsupported', reason: 'the simulator has no sitting spots; in the game this same call does it, and checks it. Nothing else is needed.' };
    return { sitting: ok, on: seat, seatM: round(seatM, 2), state: ok ? 'verified' : 'partial', ...(ok ? {} : { reason: await using() ? 'they sit, but not on the middle of this seat' : 'they did not sit down on it: something may stand in front of the seat' }) };
  }
  return { into: {
    Vehicle: { async popTyres(which = 'all') {
      const list = which === 'all' ? Object.keys(TYRES) : [].concat(which), bad = list.filter(w => !(w in TYRES)); if (!list.length || bad.length) throw new GtaError(`vehicle.popTyres(which): "all" or ${Object.keys(TYRES).join(', ')}, or a list of those${bad.length ? `, not ${JSON.stringify(bad[0])}` : ''}.`);
      const flat = async () => (await calls(list.map(w => ({ name: 'IS_VEHICLE_TYRE_BURST', args: [this, TYRES[w], false] })))).map(v => !!v);
      const wheels = (await this.tyres().catch(() => null))?.wheels?.length ?? null, need = which === 'all' ? Math.min(wheels ?? 4, 6) : list.length;
      await call1('SET_VEHICLE_TYRES_CAN_BURST', this, true); await calls(list.map(w => ({ name: 'SET_VEHICLE_TYRE_BURST', args: [this, TYRES[w], true, 1000] })));
      const ok = await until(async () => (await flat()).filter(Boolean).length >= need, 1500), now = await flat();
      return { flat: Object.fromEntries(list.map((w, i) => [w, now[i]])), wheels, state: ok ? 'verified' : now.some(Boolean) ? 'partial' : 'failed', ...(ok ? {} : { reason: `${now.filter(Boolean).length} of ${need} are flat` }) };
    } },
    // Who acts on a seat is held in place there: they are let go when they are to stop.
    Ped: { async stop(...args) { if (held.delete(await handleOf(this))) { await call1('FREEZE_ENTITY_POSITION', this, false).catch(() => {}); } return await stop.apply(this, args); }, async sitOn(seat, o) { return await sitOn(this, seat, o); }, async putAway(o) { return await putAway(this, o); }, async dropWeapon(weapon, o) { return await dropWeapon(this, weapon, o); } },
    Player: { async invincible(on = true) {
      const safe = onOff(on, 'me.invincible', GtaError);
      await globals.game.stopJob(JOB).catch(() => {});
      const read = async () => !await call1('GET_ENTITY_CAN_BE_DAMAGED', this);
      await call1('SET_ENTITY_INVINCIBLE', this, safe); let held = null;
      if (safe) held = await globals.game.every(1000, [['SET_ENTITY_INVINCIBLE', this, true]], { for: 6 * 3600000, name: JOB }).catch(e => ({ state: 'failed', reason: e.message }));
      const ok = await until(async () => await read() === safe, 1500);
      return { invincible: await read(), ...(safe ? { held: !!held && held.state !== 'failed' } : {}), state: ok ? 'verified' : 'failed', ...(ok ? {} : { reason: 'the game reads otherwise: a mission or another script may set it' }) };
    } },
  } };
}

export const checks = [
  { name: 'all four tyres go flat, and repair makes them whole', in: ['game'], changes: true, code: tidy('const car = await spawn.vehicle("bogan", { inside: false }); const a = await car.popTyres(); await car.repair(); const b = []; for (const i of [0, 1, 4, 5]) b.push(!!await native.IS_VEHICLE_TYRE_BURST(car, i, false)); log(a, b); return a.state === "verified" && !b.some(Boolean);') },
  { name: 'a pistol is put away out of sight, then given up', in: ['game'], changes: true, timeoutS: 40, code: tidy('const p = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00", { hold: true }); await p.give("pistol"); const a = await p.putAway(), b = await p.ammo("pistol"), c = await p.dropWeapon("pistol"), d = await p.ammo("pistol"); log(a, b.carried, c, d.carried); return a.state === "verified" && b.carried && c.gone && !d.carried;') },
  { name: 'nothing hurts the player until it is turned off', in: ['game'], changes: true, code: tidy('try { const a = await me.invincible(); await native.SET_ENTITY_INVINCIBLE(me, false); const held = await until(async () => !await native.GET_ENTITY_CAN_BE_DAMAGED(me), { timeout: 4000 }).then(() => true, () => false), b = await me.invincible(false); await sleep(1300); const off = !!await native.GET_ENTITY_CAN_BE_DAMAGED(me); log(a, held, b, off); return a.state === "verified" && a.held && held && off; } finally { await me.invincible(false); }') },
  { name: 'four people sit on four chairs round a table, and one gets up', in: ['game'], changes: true, timeoutS: 70, code: tidy('const at = await me.spot({ ahead: 5 }); await spawn.model("table", { at }); const r = await spawn.models("chair", { around: at, radiusM: 1.6, count: 4 }), out = [], ps = []; for (const [i, c] of r.things.entries()) { const p = await spawn.ped(i % 2 ? "a_f_x_aa_activewear_casual_mixed_mid_00" : "a_m_x_aa_activewear_casual_mixed_mid_00", { at: await me.spot({ ahead: 2, right: i - 2 }) }); ps.push(p); out.push(await p.sitOn(c)); } await sleep(1500); const z = await Promise.all(r.things.map(async c => (await c.pos())[2])), head = async i => +((await ps[i].bones(["SKEL_Head"])).bones[0].pos[2] - z[i]).toFixed(2), heads = await Promise.all([0, 1, 2, 3].map(head)); await cam.lookAt(at, { distance: 5, height: 1.6 }); await sleep(500); const pic = await shot({ overlay: false }); await cam.release(); await ps[0].stop(); let up = 0; for (let i = 0; i < 16 && up < heads[0] + 0.3; i++) { await sleep(500); up = await head(0); } log(out.map(o => o.state), heads, up, pic.path); return out.every(o => o.state === "verified") && heads.every(h => h > 0.8 && h < 1.5) && up >= heads[0] + 0.3;') },
  { name: 'any clip rests on any seat: a chair, a bar stool and a bench, with a bottle in the hand', in: ['game'], changes: true, timeoutS: 80, code: tidy('const clips = [["gameplay@gestures@common@gender@sitting@rt", "sr_ang_defuse_frotnmid_lr_001"], ["ambient@scenarios@sit@barstool@drink@male_a@average@base", "base"]], out = []; for (const [k, what] of ["chair", "prop_am_chair_stool_01a", "bench"].entries()) for (const [i, [dict, clip]] of clips.entries()) { const seat = await spawn.model(what, { at: await me.spot({ ahead: 6, right: 3 * k - 3 }) }), p = await spawn.ped((k + i) % 2 ? "a_f_x_aa_activewear_casual_mixed_mid_00" : "a_m_x_aa_activewear_casual_mixed_mid_00", { at: await me.spot({ ahead: 4, right: 3 * k - 3 }) }); try { const r = await p.sitOn(seat, { clip: { dict, clip }, seconds: 20 }), h = await p.hand("prop_am_beer_aleusion_bottle_01a"); out.push([what, r.state, r.seatM, r.offCm, r.reason, h.state]); } finally { await p.delete(); await seat.delete(); } } log(out); return out.length === 6 && out.every(o => o[1] === "verified" && o[3] <= 3 && o[5] === "verified");') },
  { name: 'a wheel nobody knows is refused', changes: false, code: 'try { await (Vehicle.prototype?.popTyres ?? (async () => { throw Error("popTyres(which)"); })).call({}, "fifth"); return false; } catch (e) { return /popTyres\\(which\\)/.test(e.message); }' },
];
