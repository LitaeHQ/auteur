// People on their own feet: walking somewhere, following, getting in and out of vehicles as a person does it, a thing
// in their hand, and the game's own answer to "can one walk from here to there" (its navigation mesh).
import { endFlight } from './flying.mjs';
import { tidy } from '../check_tidy.mjs';

export const api = [
  { name: 'Ped.goTo',
    knows: [{ name: "people swerve", with: ['Ped.follow', 'spawn.peds', 'Group'], when: "crowd follow|'chase|'march|'parade -'police -'cop; crowd|person walk 'line|'row|'column|'formation|'gather|'spot|'side -vehicle",
      say: 'People keep clear of each other and of what is in their way: sent to one spot, or all after one person, a group swerves, spreads out and ends up beside it. For rows, a march or a chase give each a goal of their own, equally far straight ahead of where they stand, and let them run close together with native.call("SET_ENTITY_NO_COLLISION_ENTITY", a, b, false) for every two of them. They still do not keep step: ten joggers in a row of 40 m were up to 2.4 m out of line, 4.2 m without that call. Say so, or give an exact row frame by frame.' }],
    sig: 'ped.goTo(where, { pace = "walk" | "jog" | "run", withinM = 1.5, wait = true, seconds = 60 } = {})', returns: '{ arrived, distanceM, seconds, to, state, reason? }', changes: 'the ped\'s task', required: ['state'],
    tags: ['walk to', 'run to', 'go over to', 'go to', 'send him to', 'walk over', 'come here', 'come to me', 'move to', 'path', 'step'],
    summary: 'A person walks (or runs) to a point, an entity or a named place on their own feet, around obstacles, by the game\'s navigation. Waits for the arrival inside the game and says how near they came; wait: false only sends them. "partial" when time ran out, with the distance left. A held ped is let go first. For the player use me.goto / me.teleport; for driving ped.drive or journey.drive.',
    example: 'const p = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00"); return await p.goTo(me, { withinM: 2 })' },
  { name: 'Ped.goAway', sig: 'ped.goAway({ from = me, distanceM = 25, pace = "walk", wait = true, seconds } = {})', returns: '{ away, distanceM, was, to, state, reason? }', changes: 'the ped\'s task', required: ['state'],
    tags: ['walk away', 'leave me', 'go away', 'walk off', 'send him away', 'back off', 'step away', 'run away from me'],
    summary: 'A person turns their back on somebody and walks (or runs) off, distanceM metres further away, along a way that can be walked: straight away from them when that is free, else more to a side. wait: false only sends them. "verified": they stand at least two thirds of that further off.',
    example: 'const p = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00"); return await p.goAway({ distanceM: 8, seconds: 12 })' },
  { name: 'Ped.follow',
    knows: [{ name: "followers walk", when: "follow|'along self person vehicle|building|door|'wherever -'police",
      say: 'Who follows goes on foot: they open no doors and get into no vehicle. A companion who comes along in the car too is spawn.bodyguard(), who is in the player\'s group; anybody else has to be sent in with ped.getIn(car, { seat }).' }],
    sig: 'ped.follow(target = me, { distanceM = 2, pace = "jog", seconds = 0, keepUp = false } = {})', returns: '{ following, distanceM, state, reason? }', changes: 'the ped\'s task', required: ['state'],
    tags: ['follow me', 'follow someone', 'come with me', 'stay with me', 'escort', 'tag along', 'companion', 'walk behind'],
    summary: 'A person keeps going after someone (or something) until ped.stop(): asked again inside the game every two seconds, for seconds (0: ten minutes). keepUp: true, for a dog or a companion that must never be lost: more than 40 m behind (the player drove off or was teleported) it is put beside them, once they are on foot. Checks that they came nearer or were already near.',
    example: 'const p = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00"); return await p.follow(me)' },
  { name: 'Ped.getIn', sig: 'ped.getIn(vehicle, { seat = "driver", pace = "jog", seconds = 20 } = {})  |  ped.getOut({ seconds = 8 } = {})', returns: '{ inVehicle, seat?, seconds, state, reason? }', changes: 'the ped\'s seat', required: ['state'],
    tags: ['get in the car', 'get out', 'enter vehicle', 'leave vehicle', 'walk to the car', 'open the door', 'step out', 'exit car'],
    summary: 'A person walks to a vehicle, opens the door and gets in, or gets out, as people in the game do, and the seat is read back. For putting someone in a seat at once use vehicle.put(ped, seat).',
    example: 'const car = await spawn.vehicle("dubsta", { inside: false }); const p = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00"); const r = await p.getIn(car); await p.getOut(); return r' },
  { name: 'Ped.hand', sig: 'ped.hand(thing, { hand = "right", offset = [0, 0, 0], rot = [0, 0, 0] } = {})  |  ped.hand(null)', returns: '{ holding, hand, distanceM, state, stays?, reason? }', changes: 'attaches the thing to the hand', required: ['state'],
    tags: ['hold in hand', 'prop in hand', 'carry', 'holding a', 'give him a bottle', 'hand', 'phone in hand', 'drink in hand', 'pick up'],
    summary: 'Put a thing (an entity or a model name) in a person\'s hand: attached to the game\'s own prop point there, read back by its distance from the hand. offset (metres) and rot (degrees) turn it in the hand; look with shot(). null lets go of everything put there by this call and reads back that the hands are empty: a thing that somebody else put there stays, and is named with who made it (partial). It does not close the fingers: an animation does that.',
    example: 'const p = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00", { hold: true }); return await p.hand("prop_am_beer_aleusion_bottle_01a")' },
  { name: 'world.path', sig: 'world.path(from, to, { ped = me } = {})', returns: '{ walkable, points: [[x, y, z], ...], lengthM, straightM, endsShortM, state, reason? }', required: ['walkable', 'state'],
    tags: ['walkable', 'route', 'navigation', 'navmesh', 'pathfinding', 'can I walk', 'reachable', 'way to', 'on foot'],
    summary: 'The way a person can walk between two points, from the game\'s navigation mesh: its corner points and length. walkable is true when the way ends within 2 m of where it should, false when the game looked and there is none, null (state "failed") when its search failed or did not finish: ask again. Up to about 300 m, where the world is loaded; moves nobody.',
    example: 'const p = await me.pos(); return await world.path(me, [p[0] + 30, p[1] + 10, p[2]])' },
];

const PACE = { walk: 1, jog: 2, run: 3, sprint: 3 };

export function install(ctx) {
  const { GtaError, handleOf, call1, globals, me, round, sleep, entity, point, until, cond } = ctx;
  const dist = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
  const paceOf = p => { if (!PACE[p]) throw new GtaError(`pace "${p}": walk, jog or run.`); return PACE[p]; };
  // A point someone can stand on: the ground nearest the height that was given.
  const spot = async where => { const p = await point(where); const g = await globals.world.ground(p).catch(() => null); return g && Math.abs(g.z - p[2]) < 3 ? [p[0], p[1], g.z + 1] : p; };
  const ready = async ped => {
    if (await ped.isPlayer?.()) throw new GtaError('That is the player: me.goto / me.teleport move the player.');
    if (!await ped.exists()) throw new GtaError('this person does not exist (any more). world.find() lists what is there.');  // else the whole wait passes
    const wasHeld = await call1('_IS_ENTITY_FROZEN', ped).catch(() => false); await ped.freeze(false); if (wasHeld) ctx.also?.('ped.goTo', 'they were held in place, and were let go');
    // Who had their hands up and is sent somewhere takes them down: the raised arms are a layer that a new order leaves up.
    if (await call1('_IS_PED_INTIMIDATED', ped).catch(() => false)) { await call1('CLEAR_PED_TASKS', ped, true, true); await globals.anim.stop(ped, 'gameplay@locomotion@male_type@arrest@handsup@unarmed@normal', 'loop').catch(() => {}); }
    await call1('SET_BLOCKING_OF_NON_TEMPORARY_EVENTS', ped, true);
    await call1('SET_PED_KEEP_TASK', ped, true);
  };
  const job = async ped => `follow:${await handleOf(ped)}`;
  const held = new Map();
  // The things attached to a person and at one of their hands, with who made them. Their own gun is not one of them.
  const inHands = async ped => {
    const p = await ped.pos(), near = (await globals.world.scan({ radius: 4, center: p, kinds: 'objects' })).objects, made = await globals.spawn.recent();
    const all = [...made, ...near.filter(o => !made.some(m => String(m.handle) === String(o.handle)))].filter(t => !/^w_/i.test(t.label || '')).slice(0, 400);
    if (!all.length) return [];
    const on = await ctx.calls(all.map(t => ({ name: 'IS_ENTITY_ATTACHED_TO_ENTITY', args: [t, ped] })));
    const hands = await Promise.all(['ph_r_hand', 'ph_l_hand'].map(async b => (await ped.bone(b)).pos)), out = [];
    for (const [i, t] of all.entries()) {
      if (!on[i]) continue;
      const q = await t.pos(); if (Math.min(...hands.map(h => dist(h, q))) > 0.6) continue;
      out.push({ thing: t, by: !made.includes(t) ? 'the game\'s own' : t.client ? `made by client "${t.client}"` : 'made by a client without a name' });
    }
    return out;
  };
  const stop = ctx.Ped.prototype.stop;  // the one there is (inventory.mjs): it clears the task, this also ends a follow and a flight round something
  return { into: {
    Ped: {
      async goTo(where, { pace = 'walk', withinM = 1.5, wait = true, seconds = 60 } = {}) {
        const speed = paceOf(pace), to = await spot(where), t0 = Date.now();
        await ready(this);
        await globals.game.stopJob(await job(this)).catch(() => {});
        await call1('TASK_GO_TO_COORD_ANY_MEANS', this, to, speed, 'none', false, 0x00104083, -1);
        if (!wait) return { arrived: false, distanceM: round(dist(await this.pos(), to), 2), seconds: 0, to, state: 'dispatched' };
        let why = null;
        // The game stops within about a metre and a half of the point: waiting for less would wait for ever.
        await until.near(this, to, Math.max(withinM, 1.2) + 0.4, { timeout: seconds * 1000 }).catch(e => { why = e.message; });
        const left = round(dist(await this.pos(), to), 2), arrived = !why;
        return { arrived, distanceM: left, seconds: round((Date.now() - t0) / 1000, 1), to: to.map(v => round(v, 2)), state: arrived ? 'verified' : 'partial', ...(arrived ? {} : { reason: `${left} m left after ${seconds} s: blocked, no way there (world.path tells), or it needs longer` }) };
      },
      async goAway(o = {}) {
        const bad = Object.keys(o).filter(k => !['from', 'distanceM', 'pace', 'wait', 'seconds'].includes(k)); if (bad.length) throw new GtaError(`ped.goAway: unknown option ${bad.join(', ')}. It takes from, distanceM, pace, wait, seconds.`);
        if ('from' in o && (o.from === undefined || o.from === null)) throw new GtaError(`ped.goAway: from was given but empty (${o.from}). Leave it out for the player.`);
        const { distanceM = 25, pace = 'walk', wait = true } = o, from = 'from' in o ? o.from : me;
        if (!(distanceM >= 2 && distanceM <= 200)) throw new GtaError('ped.goAway: distanceM is 2 to 200.');
        const at = await spot(from), p = await this.pos(), was = dist(p, at), back = Math.atan2(p[0] - at[0], p[1] - at[1]) , speed = paceOf(pace);
        let to = null;
        for (const turn of [0, 35, -35, 70, -70, 110, -110]) {
          const a = back + turn / 57.29578, q = [p[0] + Math.sin(a) * distanceM, p[1] + Math.cos(a) * distanceM, p[2]];
          const way = await globals.world.path(this, q).catch(() => null);
          if (way?.walkable && way.lengthM < distanceM * 1.8) { to = way.points?.at(-1) ?? q; break; }
          to ??= q;
        }
        const w = await this.goTo(to, { pace, withinM: 2, wait, seconds: o.seconds ?? Math.min(120, 6 + distanceM / Math.max(speed, 1) * 1.6) });
        const now = dist(await this.pos(), at), away = now - was >= distanceM * 0.66;
        return { away, distanceM: round(now, 1), was: round(was, 1), to, state: !wait ? 'dispatched' : away ? 'verified' : 'partial', ...(!wait || away ? {} : { reason: w.reason ?? `${round(now - was, 1)} m further off` }) };
      },
      async follow(target = me, { distanceM = 2, pace = 'jog', seconds = 0, keepUp = false } = {}) {
        const speed = paceOf(pace);
        await ready(this);
        const call = ['TASK_GO_TO_ENTITY', this, target, -1, distanceM, speed];
        const d0 = await this.distance(target);
        await call1(...call);
        await globals.game.every(2000, [call], { name: await job(this), for: (seconds || 600) * 1000, until: cond.gone(this) });
        // A second program for those who are lost easily: beside whoever they follow, on the side they come from.
        await globals.game.stopJob(await job(this) + ':keepUp').catch(() => {});
        if (keepUp) await globals.game.every(2000, [['SET_ENTITY_COORDS_NO_OFFSET', this, { circle: target, of: this, radiusM: Math.max(3, distanceM), aheadDeg: 1, up: 0.2 }, false, false, false, -1], ['CLEAR_PED_TASKS_IMMEDIATELY', this, false, true], call], { name: await job(this) + ':keepUp', for: (seconds || 600) * 1000, until: { gone: cond.gone(this), dead: cond.dead(this) }, while: [cond.far(this, target, 40), ...(typeof target.vehicle === 'function' ? [cond.inVehicle(target, false)] : [])] });
        let d = d0;
        for (let i = 0; i < 12 && d > distanceM + 1.5 && d > d0 - 1.5; i++) { await sleep(400); d = await this.distance(target); }
        const good = d <= distanceM + 1.5 || d <= d0 - 1.5;
        return { following: good, distanceM: round(d, 2), state: good ? 'verified' : 'partial', ...(good ? {} : { reason: `still ${round(d, 1)} m away after 5 s` }) };
      },
      async stop(...args) {
        await globals.game.stopJob(await job(this)).catch(() => {}); await globals.game.stopJob(await job(this) + ':keepUp').catch(() => {});
        await endFlight(globals.game, await handleOf(this)).catch(() => {});
        return await stop.apply(this, args);
      },
      async getIn(vehicle, { seat = 'driver', pace = 'jog', seconds = 20 } = {}) {
        const n = seat === 'driver' ? -1 : seat === 'passenger' ? 0 : Number(seat), t0 = Date.now();
        if (!Number.isInteger(n)) throw new GtaError(`ped.getIn: seat "${seat}": "driver", "passenger" or a number (1 is behind the driver).`);
        await ready(this);
        await call1('TASK_ENTER_VEHICLE', this, vehicle, seconds * 1000, n, paceOf(pace), 1);
        await until(cond.inSeat(vehicle, n, this), { timeout: seconds * 1000 }).catch(() => {});
        const who = await call1('GET_PED_IN_VEHICLE_SEAT', vehicle, n), ok = !!who && who.handle === await handleOf(this);
        return { inVehicle: ok, seat: n, seconds: round((Date.now() - t0) / 1000, 1), state: ok ? 'verified' : 'partial', ...(ok ? {} : { reason: who ? 'someone else is in that seat' : `not in the seat after ${seconds} s` }) };
      },
      async getOut({ seconds = 8 } = {}) {
        const v = await this.vehicle(), t0 = Date.now();
        if (!v) return { inVehicle: false, seconds: 0, state: 'verified' };
        await call1('TASK_LEAVE_VEHICLE', this, v, 0, 'none', 0, 0);
        await until(cond.inVehicle(this, false), { timeout: seconds * 1000 }).catch(() => {});
        const still = !!await this.vehicle();
        return { inVehicle: still, seconds: round((Date.now() - t0) / 1000, 1), state: still ? 'partial' : 'verified', ...(still ? { reason: `still in it after ${seconds} s` } : {}) };
      },
      async hand(thing, { hand = 'right', offset = [0, 0, 0], rot = [0, 0, 0] } = {}) {
        const own = await handleOf(this);
        if (thing === null) {
          for (const t of held.get(own) || []) await t.detach().catch(() => {});
          held.delete(own); await sleep(100);
          // Read back, not assumed: something another client (or attachTo) put there is not this call's to take.
          const left = await inHands(this);
          if (!left.length) return { holding: null, hand, state: 'verified' };
          const what = left.map(l => `${l.thing.label || 'a thing'} (${l.by})`).join(', ');
          return { holding: left[0].thing, stays: left.map(l => ({ thing: l.thing, by: l.by })), hand, state: 'partial', reason: `still in the hand: ${what}. This client's ped.hand() did not put it there: holding.detach() lets go of it` };
        }
        const bone = { right: 'ph_r_hand', left: 'ph_l_hand' }[hand];
        if (!bone) throw new GtaError(`ped.hand: hand "${hand}": right or left.`);
        const p = await this.pos();
        const t = typeof thing === 'string' ? await globals.spawn.model(thing, { at: [p[0], p[1], p[2] + 2] }) : entity(await handleOf(thing));
        const r = await t.attachTo(this, { bone, offset, rot });
        await sleep(100);
        const at = (await this.bone(bone)).pos, d = dist(await t.pos(), at);
        held.set(own, [...(held.get(own) || []), t]);
        const ok = r.attached !== false && d < 0.15 + Math.hypot(...offset);
        return { holding: t, hand, distanceM: round(d, 3), state: ok ? 'verified' : 'partial' };
      },
    },
    world: {
      async path(from, to, { ped = me } = {}) {
        const a = await spot(from), b = await spot(to), low = p => [p[0], p[1], p[2] - 1];
        // The game's scripts test for -1: 0 is a request like any other. Right after an answer it turns the next one down
        // for a moment: asked again, for a second at most.
        let id = -1; const none = () => id === -1 || id === null || id === undefined;
        // Not known is not "no": walkable is null then.
        const unknown = reason => ({ walkable: null, points: [], lengthM: 0, straightM: round(dist(a, b), 1), endsShortM: null, state: 'failed', reason });
        for (let i = 0; i < 15 && none(); i++) { if (i) await sleep(70); id = await call1('NAVMESH_REQUEST_PATH', ped, low(a), low(b), 0); }
        if (none()) return unknown('the game took no path request (its navigation is busy, or not loaded there)');
        try {
          let n = 0, status = 2;
          // Status 2: still looking; 1: done, with a way or without one; 0: the search failed. "No" is there after 0.1 s.
          // Only 1 is an answer.
          for (let i = 0; i < 40 && status !== 1 && status !== 0; i++) {
            await sleep(45); let found;
            [status, found, n] = await ctx.calls([{ name: '_NAVMESH_REQUESTED_PATH_QUERY_STATUS', args: [id] }, { name: '_NAVMESH_REQUESTED_PATH_WAYPOINTS_FOUND', args: [id] }, { name: '_NAVMESH_REQUESTED_PATH_NUM_WAYPOINTS', args: [id] }]);
            if (!found) n = 0;
          }
          if (status !== 1) return unknown(status === 0 ? 'the game\'s search for a way failed: whether one can walk there is not known' : 'the game was still looking for a way after 40 looks: whether one can walk there is not known');
          if (!n) return { walkable: false, points: [], lengthM: 0, straightM: round(dist(a, b), 1), endsShortM: null, state: 'verified', reason: 'the game found no way on foot (or the world is not loaded there)' };
          const points = (await ctx.calls(Array.from({ length: Math.min(n, 128) }, (_, i) => ({ name: '_NAVMESH_REQUESTED_PATH_WAYPOINT_BY_INDEX', args: [id, i] })))).map(p => p.map(v => round(v, 2)));
          const len = points.slice(1).reduce((s, p, i) => s + dist(p, points[i]), 0), short = dist(points.at(-1), low(b));
          return { walkable: short <= 2, points, lengthM: round(len, 1), straightM: round(dist(a, b), 1), endsShortM: round(short, 1), state: 'verified', ...(short > 2 ? { reason: `the way ends ${round(short, 1)} m from there` } : {}) };
        } finally { await call1('_NAVMESH_CLEAR_REQUESTED_PATH', id).catch(() => {}); }
      },
    },
  } };
}

export const checks = [
  { name: 'who had their hands up takes them down when sent away', in: ['game'], changes: true, timeoutS: 40, code: tidy('const p = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00", { at: await me.spot({ ahead: 4 }) }); const drop = async () => { const b = (await p.bones(["SKEL_Head", "SKEL_L_Hand"])).bones; return b[0].pos[2] - b[1].pos[2]; }; await p.handsUp(); const up = await drop(); await p.goAway({ distanceM: 8, seconds: 10 }); const down = await drop(); log(up, down); return up < 0.45 && down > 0.5;') },
  { name: 'somebody walks away, and a follower is there again after a teleport', in: ['game'], changes: true, timeoutS: 75, code: tidy('const p = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00", { at: await me.spot({ ahead: 3 }) }); const a = await p.goAway({ distanceM: 12 }); log(a); const f = await p.follow(me, { keepUp: true, seconds: 60 }); const at = await me.pos(); await me.teleport([at[0] + 70, at[1] + 10]); await until(async () => await p.distance(me) < 8, { timeout: 9000 }).catch(() => {}); const near = await p.distance(me); await p.stop(); const jobs = (await game.jobs()).filter(j => j.state === "running" && j.name.includes("keepUp")).length; log(f, near, jobs); return a.state === "verified" && near < 8 && jobs === 0') },
  { name: 'game: a person walks a path the game found, follows, and arrives where it was sent', in: ['game'], changes: true, code: `
      const p = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00");
      try {
        const s = await p.pos(), to = [s[0] + 14, s[1] + 6, s[2]];
        const way = await world.path(p, to);
        const went = await p.goTo(to, { seconds: 30 });
        const after = await p.follow(me);
        const stopped = await p.stop(), jobs = (await game.jobs()).filter(j => /^follow:/.test(j.name) && j.state === "running").length;
        log(way, went, after, stopped, jobs);
        return way.walkable && way.lengthM >= way.straightM - 1.5 && went.arrived && went.distanceM < 2.1 && after.state === "verified" && jobs === 0;
      } finally { await p.delete(); }` },
  { name: 'game: the game names a way over open ground, and never one to a point up in the air', in: ['game'], changes: true, code: `
      const home = await me.pos();
      try {
        await me.teleport([-2548, -3208.3]); await until(async () => (await world.path(me, [-2536, -3208.3, 9.4])).walkable, { timeout: 15000 });
        const p = await me.pos(), out = [];
        for (let i = 0; i < 4; i++) out.push([await world.path(me, [p[0] + 12, p[1], p[2]]), await world.path(me, [p[0], p[1], p[2] + 60])]);
        log(JSON.stringify(out.map(([a, b]) => [a.walkable, a.lengthM, a.state, b.walkable, b.state, b.reason])));
        await expect("12 m along the beach: a way, four times", out.every(([a]) => a.walkable === true && a.state === "verified" && a.lengthM > 10));
        await expect("60 m up in the air: never a way", out.every(([, b]) => !b.walkable));
        await expect("and a no is only called verified when the search was finished", out.every(([, b]) => (b.state === "verified" ? b.walkable === false : b.walkable === null && b.state === "failed")));
      } finally { await me.teleport(home); } return true` },
  { name: 'game: a person gets in at the wheel by themselves and out again', in: ['game'], changes: true, code: `
      const car = await spawn.vehicle("dubsta", { inside: false }); let p;
      try {
        await sleep(500);
        p = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00");
        const i = await p.getIn(car), o = await p.getOut();
        log(i, o);
        return i.state === "verified" && o.state === "verified" && i.seconds > 1;
      } finally { if (p) await p.delete(); await car.delete(); }` },
  { name: 'game: an emptied hand is read back: a thing this call did not put there stays, and is named', in: ['game'], changes: true, code: `
      const p = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00", { hold: true }); let b;
      try {
        const none = await p.hand(null);
        b = await spawn.model("prop_am_beer_aleusion_bottle_01a", { at: await p.pos() }); await b.attachTo(p, { bone: "ph_r_hand" }); await sleep(200);
        const stays = await p.hand(null); log(none.state, stays.state, stays.reason);
        await expect("with nothing in it: empty, verified", none.holding === null && none.state === "verified");
        await expect("another hand's bottle: said to be there, not verified", stays.state === "partial" && stays.holding && String(stays.holding.handle) === String(b.handle) && /made by/.test(stays.reason));
        await b.detach(); const gone = await p.hand(null);
        await expect("taken off: empty again", gone.holding === null && gone.state === "verified");
        await p.hand(b); const own = await p.hand(null);
        await expect("a thing it gave itself is let go of", own.holding === null && own.state === "verified");
      } finally { if (b) await b.delete(); await p.delete(); } return true` },
  { name: 'game: a bottle is in the hand, stays there all the way of a walk, and is let go of', in: ['game'], changes: true, code: `
      const p = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00"); let h;
      try {
        h = await p.hand("prop_am_beer_aleusion_bottle_01a");
        const s = await p.pos(), to = [s[0] + 7, s[1] + 3, s[2]], apart = async () => { const [b, q] = await Promise.all([p.bone("ph_r_hand"), h.holding.pos()]); return Math.hypot(...b.pos.map((v, i) => v - q[i])); };
        const seen = []; let walking = true;
        const walk = p.goTo(to, { seconds: 25 }).finally(() => { walking = false; });
        while (walking) { seen.push([Math.hypot((await p.pos())[0] - s[0], (await p.pos())[1] - s[1]), await apart()]); await sleep(200); }
        const went = await walk, e = await p.pos(), far = Math.hypot(e[0] - s[0], e[1] - s[1]), under = seen.filter(v => v[0] > 1 && v[0] < 6);
        log(h.state, h.distanceM, went, far, "samples on the way", under.length, "worst", Math.max(...seen.map(v => v[1])));
        await expect("they walked there: " + far.toFixed(1) + " m", went.arrived && went.state === "verified" && far > 5);
        await expect("the bottle was in the hand in every sample on the way", h.state === "verified" && under.length >= 5 && seen.every(v => v[1] < 0.2));
        const off = await p.hand(null); await p.goTo(s, { seconds: 25 });
        const left = await apart(); log("let go of", off.state, left);
        await expect("let go of, it does not come along: " + left.toFixed(1) + " m", left > 2);
        return true;
      } finally { if (h) await h.holding.delete(); await p.delete(); }` },
];
