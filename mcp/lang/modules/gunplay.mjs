// Aiming and shooting on purpose: who, at what, how many shots. (Ped.fight leaves all of that to the ped itself.)
import { joaatExact } from '../method_names.mjs';

export const api = [
  { name: 'Ped.shoot', sig: 'ped.shoot(at, { shots = 1, perSecond = 5, friends = false } = {})', returns: '{ asked, fired, hit?, health?: [before, after], dead?, aimed, offDeg?, note?, state }', changes: 'ped', subject: ['ped', 'player'],
    tags: ['shoot', 'fire', 'gun', 'shoot at', 'kill', 'bullet', 'burst', 'target', 'aim', 'warning shot'], required: ['state'],
    summary: 'Make someone aim at a thing or a place and fire that many shots at it, at that pace; me.shoot(at) does it as the player. They need a gun out (ped.give). at: an entity (followed while it moves) or a position. fired is counted from the ammo left (null, and the state dispatched, while the magazine is endless), hit from the target\'s damage. The player\'s bullets pass through friends (story characters, allies) unless friends: true. From a vehicle they shoot out of the window. The police react as they do to any shot (law.release keeps them away).',
    example: 'await me.give("pistol"); const [x, y, z] = await me.pos(); return await me.shoot([x + 10, y, z + 3], { shots: 2 })' },
  { name: 'Ped.aim', sig: 'ped.aim(at, { seconds = 5 } = {})', returns: '{ aiming, state }', changes: 'ped', subject: ['ped', 'player'],
    tags: ['aim', 'point a gun', 'threaten', 'hold up', 'gun', 'target', 'cover someone'], required: ['state'],
    summary: 'Make someone aim the gun they have out at a thing or a place, without firing, for that long; read back. me.aim(at) turns the player and the camera to it and holds the aim button.',
    example: 'const guard = await spawn.bodyguard(); await guard.give("rifle"); return await guard.aim(await me.vehicle() ?? me, { seconds: 3 })' },
  { name: 'world.bullet', sig: 'world.bullet(from, to, { damage = 50, weapon = "pistol", by: entity } = {})', returns: '{ from, to, hit?, state }', changes: 'world', subject: ['world'],
    tags: ['bullet', 'sniper', 'shot from nowhere', 'shoot', 'invisible gunman'], required: ['state'],
    summary: 'One bullet from a point to a point or an entity, with nobody firing it. by: whom the game holds responsible.',
    example: 'const p = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00", { hold: true }); const [x, y, z] = await p.pos(); return await world.bullet([x + 4, y, z + 0.4], p)' },
];

export function install({ E, op, call1, handleOf, point, me, sleep, until, cond, GtaError, Entity, Ped, globals, round }) {
  const isMe = async p => p === me || (await handleOf(p)) === (await handleOf(me));
  // Where on it: the middle of a body or a car, not the ground under it.
  const target = async at => (at instanceof Entity ? { entity: at } : { pos: await point(at) });
  const [aimButton, wheelAim, wheelFire] = ['input_aim', 'input_veh_car_aim', 'input_veh_car_attack'].map(k => joaatExact(k) >>> 0);
  // TASK_SHOOT_WITH_WEAPON's record, as the game's own scripts fill it to aim (native.cs func_019975 and func_019A0D):
  // 0x00 what (0: aim), 0x04 an entity or 0x30 a place, 0x40 for how long.
  const record = (t, ms) => ({ size: 0x80, struct: { 0x00: ['i32', 0], ...(t.entity ? { 0x04: ['entity', t.entity] } : { 0x30: ['vector3', t.pos] }), 0x40: ['i32', ms], 0x50: ['float', 1], 0x5C: ['i32', 1] } });
  const middle = async t => t.pos ?? await call1('GET_OFFSET_FROM_ENTITY_IN_WORLD_COORDS', t.entity, [0, 0, 0.35]);
  // The player's gun fires at what the middle of the screen covers, so the camera is turned until the target is there:
  // turning it also moves it round the player, hence a few goes (0: at once; the setter's last argument is a blend in
  // seconds). It has settled when it is on the target twice. The angle left over, in degrees.
  const lookOver = async (t, goes = 10) => {
    let off = Infinity;
    for (let i = 0, on = 0; i < goes; i++) {
      const to = await middle(t);
      const [from, rot, heading, pitch] = await globals.native.batch([['GET_FINAL_RENDERED_CAM_COORD'], ['GET_FINAL_RENDERED_CAM_ROT', 2], ['GET_GAMEPLAY_CAM_RELATIVE_HEADING'], ['GET_GAMEPLAY_CAM_RELATIVE_PITCH']]);
      const d = to.map((v, k) => v - from[k]), flat = Math.hypot(d[0], d[1]);
      const turn = a => Math.atan2(Math.sin(a), Math.cos(a)), yaw = turn(Math.atan2(-d[0], d[1]) - rot[2]), up = Math.atan2(d[2], flat) - rot[0];
      off = Math.hypot(yaw, up) * 180 / Math.PI;
      on = off < 0.3 ? on + 1 : 0;
      if (on > 1) break;
      if (!on || t.entity) await globals.native.batch([['_CAM_SET_GAMEPLAY_RELATIVE_HEADING_AND_PITCH', turn(heading + yaw), pitch + up, 0]]);
      await sleep(50);
    }
    return round(off, 2);
  };
  const gunOf = async ped => (await op('ammo', { entity: await handleOf(ped) })).weapons;
  // The player aims with the button, anyone else with a task. In a seat the player's arm only goes out of the window by
  // firing (measured: the aim button alone does nothing until the first shot), and only at the wheel: a passenger's shots
  // land, the pose does not show. `first` is the shot that took.
  const aimAt = async (ped, t, ms, guns) => {
    const mine = await isMe(ped), seat = (await ped.vehicle()) ? await ped.seat() : null, place = t.entity && !(t.entity instanceof Ped) ? { pos: await middle(t) } : t;
    if (mine && seat !== null) {
      const offDeg = await lookOver(t);
      if (seat !== -1) return { up: false, offDeg };
      const hand = guns.find(g => g.inHand) ?? guns[0], before = Math.max(...guns.map(g => g.total));
      await globals.native.batch([['SET_CURRENT_PED_WEAPON', ped, Number(hand.weapon), 1, 0, 0, 0, 4]]);
      await sleep(150);
      await globals.game.every(0, [['SET_CONTROL_VALUE_NEXT_FRAME', 0, wheelFire, 1]], { for: 50, name: 'me-fire' });
      await sleep(50);
      await globals.game.every(0, [['SET_CONTROL_VALUE_NEXT_FRAME', 0, wheelAim, 1]], { for: ms, name: 'me-aim' });
      const seen = await until.any({ aiming: cond.native(['_IS_PED_AIMING', ped], '==', true) }, { timeout: 600, soft: true });
      await sleep(150);
      return { up: seen.fired === 'aiming', offDeg: await lookOver(t, 3), first: before - Math.max(...(await gunOf(ped)).map(g => g.total)) };
    }
    if (mine) {
      await me.face(t.entity ?? t.pos);
      await globals.game.every(0, [['SET_CONTROL_VALUE_NEXT_FRAME', 0, aimButton, 1]], { for: ms, name: 'me-aim' });
    } else if (seat !== null) await call1(place.entity ? 'TASK_VEHICLE_AIM_AT_PED' : 'TASK_VEHICLE_AIM_AT_COORD', ped, place.entity ?? place.pos);
    else await call1('TASK_SHOOT_WITH_WEAPON', ped, record(place, ms));
    const seen = await until.any({ aiming: cond.native(['_IS_PED_AIMING', ped], '==', true) }, { timeout: Math.min(ms, 2500), soft: true });
    return { up: seen.fired === 'aiming', ...(seen.fired === 'aiming' && mine ? { offDeg: await lookOver(t) } : {}) };
  };
  const armed = async (ped, what) => {
    // A gun that was just given is counted a moment after it is in the hand.
    let guns = await gunOf(ped);
    for (let i = 0; i < 10 && !guns.length; i++) { await sleep(250); guns = await gunOf(ped); }
    if (!guns.length) throw new GtaError(`${what}: no gun is out. They need one (give), in the open: in and around homes, shops and bars, and in some vehicles, the game lets nobody draw it.`);
    return guns;
  };
  return { into: {
    Ped: {
      async aim(at, { seconds = 5 } = {}) {
        const t = await target(at);
        await armed(this, 'ped.aim');
        if (await isMe(this) && await this.vehicle()) return { aiming: false, state: 'unsupported', reason: 'in a vehicle the player\'s arm only goes out by firing: me.shoot(at) does both' };
        const { up: aiming, offDeg } = await aimAt(this, t, Math.round(seconds * 1000));
        return { aiming, ...(offDeg !== undefined ? { offDeg } : {}), state: aiming ? 'verified' : 'failed', ...(aiming ? {} : { reason: 'the gun did not come up within 2.5 s: is something in the way, or are they in a vehicle?' }) };
      },
      async shoot(at, { shots = 1, perSecond = 5, friends = false } = {}) {
        if (!(Number.isInteger(shots) && shots >= 1 && shots <= 500)) throw new GtaError('ped.shoot(at, { shots }): a whole number from 1 to 500.');
        if (!(perSecond > 0 && perSecond <= 30)) throw new GtaError('ped.shoot(at, { perSecond }): more than 0, at most 30.');
        const t = await target(at), before = await armed(this, 'ped.shoot'), every = 1000 / perSecond, lasts = Math.round((shots - 1) * every + every / 2);
        const health = t.entity ? await t.entity.health().catch(() => null) : null;
        if (t.entity) await call1('CLEAR_ENTITY_LAST_DAMAGE_ENTITY', t.entity).catch(() => {});
        const mine = await isMe(this);
        // The player's bullets pass through a friend (a story character, an ally): for the time it takes, they are nobody's.
        const spared = mine && t.entity instanceof Ped && (await call1('_IS_FRIENDLY_WITH_PED', this, t.entity, false, false)) === true, group = spared && friends ? await call1('GET_PED_RELATIONSHIP_GROUP_HASH', t.entity) : null;
        if (group !== null) await call1('SET_PED_RELATIONSHIP_GROUP_HASH', t.entity, 'rel_no_relationship');
        const { up: aimed, offDeg, first = 0 } = await aimAt(this, t, lasts + (mine ? 4000 : 3000), before);
        // The game fires one round for each call. Counted and timed inside the game; a target that moves is found anew each time.
        const fire = where => ['_SHOOT_TRIGGER_AT_COORDS', this, where, true, -1, 0, -1];
        const name = 'shoot-' + String(await handleOf(this)).slice(-6);
        const volley = (count) => globals.game.every(every, t.entity ? [['GET_OFFSET_FROM_ENTITY_IN_WORLD_COORDS', t.entity, [0, 0, 0.35]], fire('$1')] : [fire(t.pos)], { for: Math.max(1, Math.round((count - 0.5) * every)), name });
        if (shots > first) await volley(shots - first);
        // The camera stays on it while the player fires.
        const end = Date.now() + lasts;
        while (mine && t.entity && Date.now() < end) { await lookOver(t, 1); await sleep(60); }
        await sleep(Math.max(0, end - Date.now()) + 250);
        const job = shots > first ? await globals.game.job(name) : {};
        // Guns that share a kind of ammo all show the round that left: the largest drop is the gun that fired.
        const left = async () => { const after = await gunOf(this); return Math.max(0, ...before.map(g => { const now = after.find(x => x.weapon === g.weapon); return now ? Math.max(g.total - now.total, g.rounds - now.rounds) : 0; })); };
        let fired = await left();
        // On a busy computer the game skips a moment, and the shot that was due in it. What is missing is fired after it, never more.
        for (let more = 0; more < 3 && !job.error && fired > 0 && fired < shots; more++) {
          await volley(shots - fired); await sleep((shots - fired) * every + 250);
          const now = await left(); if (now === fired) break; fired = now;
        }
        // The gun comes down with the last shot, and nothing of this call goes on after its answer.
        if (mine) await globals.game.stopJob('me-aim').catch(() => {});
        // Rounds that never go down count no shots.
        const endless = !fired && !job.error && aimed && (await this.endless().catch(() => null))?.magazine === true;
        if (endless) fired = null;
        const now = t.entity ? await t.entity.health().catch(() => null) : null;
        const hit = t.entity ? (await call1('HAS_ENTITY_BEEN_DAMAGED_BY_ENTITY', t.entity, this, true, false).catch(() => null)) === true || (health !== null && now !== null && now < health) : undefined;
        if (group !== null && now) await call1('SET_PED_RELATIONSHIP_GROUP_HASH', t.entity, group);
        const note = spared && !friends ? { note: 'a friend of the player: the game lets the player\'s bullets pass through. { friends: true } lets these hit' } : {};
        return { asked: shots, fired, ...(t.entity ? { hit, health: [health, now], ...(now === 0 || now === null ? { dead: true } : {}) } : {}), aimed, ...(offDeg !== undefined ? { offDeg } : {}), ...note,
          state: endless ? 'dispatched' : fired >= shots ? 'verified' : fired ? 'partial' : 'failed', ...(job.error ? { reason: job.error } : endless ? { reason: 'the magazine is endless, so the shots cannot be counted by the rounds that left' } : fired ? {} : { reason: aimed ? 'the gun did not fire: empty, being reloaded, or the game keeps guns quiet here' : 'the gun never came up' }) };
      },
    },
    world: {
      async bullet(from, to, { damage = 50, weapon = 'pistol', by } = {}) {
        const a = await point(from), t = await target(to), b = t.pos ?? (await call1('GET_OFFSET_FROM_ENTITY_IN_WORLD_COORDS', t.entity, [0, 0, 0.35]));
        const rec = /^0x/i.test(String(weapon)) ? { hash: weapon } : await E.resolve('weapon', weapon).catch(() => null), key = Number(rec && (rec.hash || rec.id));
        if (!key) throw new GtaError(`No weapon called "${weapon}".${await E.nearest('weapon', weapon)} facts.weapons() lists them.`);
        const health = t.entity ? await t.entity.health().catch(() => null) : null;
        await globals.native.batch([['SHOOT_SINGLE_BULLET_BETWEEN_COORDS', a, b, damage, true, key, by ?? null, true, -1, true]]);
        await sleep(250);
        const now = t.entity ? await t.entity.health().catch(() => null) : null;
        return { from: a.map(v => round(v, 2)), to: b.map(v => round(v, 2)), ...(t.entity ? { hit: health !== null && now !== null && now < health, health: [health, now] } : {}), state: t.entity && health !== null && now !== null && now < health ? 'verified' : 'dispatched' };
      },
    },
  } };
}

export const checks = [
  { name: 'wrong numbers are refused', in: ['sim', 'game'], code: `
      const many = await me.shoot([0, 0, 0], { shots: 0 }).then(() => "accepted", e => e.message), fast = await me.shoot([0, 0, 0], { perSecond: 100 }).then(() => "accepted", e => e.message);
      return many.includes("from 1 to 500") && fast.includes("at most 30")` },
  { name: 'game: the player hits a stranger and spares a friend', in: ['game'], changes: true, code: `
      await law.ignorePlayer(); await me.give("pistol"); await sleep(300);
      const [x, y, z] = await me.pos(), h = (await me.heading()) * Math.PI / 180, who = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00", { hold: true, at: [x - Math.sin(h) * 8, y + Math.cos(h) * 8, z] });
      try {
        await sleep(300); await who.side("friend");
        const spared = await me.shoot(who, { shots: 1 });
        await who.side("neutral");
        const hit = await me.shoot(who, { shots: 1 });
        log(spared, hit); await game.stopJob("me-aim");
        return spared.fired === 1 && spared.hit === false && /friend/.test(spared.note) && hit.fired === 1 && hit.hit === true && hit.offDeg < 0.5;
      } finally { await who.delete(); await law.ignorePlayer(false); await law.clear(); }` },
  { name: 'game: a guard aims, fires exactly what was asked, and a bullet comes out of nowhere', in: ['game'], changes: true, code: `
      const [x, y, z] = await me.pos(), h = (await me.heading()) * Math.PI / 180, ahead = (f, r = 0) => [x - Math.sin(h) * f + Math.cos(h) * r, y + Math.cos(h) * f + Math.sin(h) * r, z];
      const guard = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00", { at: ahead(4, 3) }), who = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00", { hold: true, at: ahead(12, 3) });
      try {
        await law.ignorePlayer(); await guard.give("pistol"); await sleep(400);
        const aim = await guard.aim(who, { seconds: 2 }), fired = await guard.shoot(ahead(12, 8), { shots: 3, perSecond: 6 });
        const free = await world.bullet(ahead(10, 3), who, { damage: 20 });
        log(aim, fired, free);
        return aim.aiming === true && fired.fired === 3 && free.hit === true;
      } finally { await guard.delete(); await who.delete(); await law.ignorePlayer(false); await law.clear(); }` },
];
