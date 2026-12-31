// A pilot and a helicopter or a plane: up, there, round something, after someone, down again.
//
// The game's helicopter order (TASK_HELI_MISSION) knows a flight to a point and a landing. What its numbers do was tried
// on build 1794606036: the height over the ground is only kept with a slowing distance of 45 m and flag 32768, a hover
// is still (0.3 m) at a speed of 1 m/s and wanders 5 m at 10, flag 32 lands, and its "circle" (9) does not circle. So a
// circle is flown here as a flight to a point that runs ahead of the helicopter, set again twice a second by the game.
//
// A plane knows less still (TASK_PLANE_MISSION): only the flight to a point (4) moves it, its circle (9) and landing (19)
// leave it hanging where it is, and past its point it flies straight on. So it circles in the same way, a flight to a
// place ends in a circle over it, and a landing is led in along a line to the runway. The game's pilots stay 15 m clear of
// the ground whatever they are told: the last metres are a steady glide held by the game itself, then the brakes.
import { tidy } from '../check_tidy.mjs';
import { RUNWAYS, onRunway, runwayPoint, nearestRunway, runwayNamed } from '../../knowledge/runways.mjs';

const HOVER = 1, KEEP_HEIGHT = 32768, LAND = 32, SLOW_M = 45, AHEAD = 40;
const GLIDE = 0.07, SINK = 2.4, FLARE_M = 150, TOUCH_M = 40, PATTERN_M = 150, RUN_M = 420;

export const api = [
  { name: 'Ped.fly', sig: 'ped.fly(aircraft, { to, circle: place | true, follow: entity, land: place | true, heightM, radiusM, behindM = 12, speedKmh, wait = false, seconds } = {})', in: ['game'], returns: '{ flying: "helicopter" | "plane", doing, to?, heightM, radiusM?, runway?, tookOff?, arrive?, state, reason? }', required: ['state'], changes: 'the pilot\'s task and the aircraft',
    tags: ['pilot', 'fly', 'helicopter', 'chopper', 'heli', 'plane', 'airplane', 'jet', 'hover', 'take off', 'lift off', 'circle above', 'circle over', 'orbit', 'fly to', 'fly over', 'fly me', 'follow from the air', 'chase with a helicopter', 'land', 'land the helicopter', 'land the plane', 'touch down', 'runway', 'police helicopter'],
    summary: 'Someone flies a helicopter or a plane (they are put at the controls first). circle: true (here) or what to fly round, at radiusM; to: flies there, then a helicopter hovers over it and a plane circles over it; follow: after someone or something that moves (a helicopter stays behindM behind, a plane circles above them); land: true, or where, also far away (it flies there first; give a roof or a pad as [x, y, z]). With nothing a helicopter goes up and hovers, a plane circles. heightM is over the ground there. It goes on inside the game until the next ped.fly; ped.stop() leaves the aircraft to itself. wait: true returns when it is there or has landed. A helicopter starts from where it stands (the rotor takes some 6 s). A plane needs a runway to take off and to land: facts.places("runway") gives where they begin and their heading, land: true takes the nearest, land: "vcia" one by name; liftIfGrounded: true puts a plane that stands on the ground up in the air instead. A load under a helicopter: vehicle.tow.',
    example: 'await me.teleport([-5902.4, -2432.2, 2.7]); const heli = await spawn.vehicle("maverick", { at: [-5877, -2432, 2.7], inside: false }); const pilot = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00"); return await pilot.fly(heli, { circle: me, radiusM: 50, heightM: 35 })' },
];

// What a flight runs in the game, all by the pilot's "fly:<handle>": the way there, the glide on to a runway (":glide") and
// the brakes (":brakes:<runway>"). Ending them leaves the aircraft to itself.
export const endFlight = async (game, pilot) => { for (const j of await game.jobs()) if (j.state === 'running' && (j.name === `fly:${pilot}` || j.name.startsWith(`fly:${pilot}:`))) await game.stopJob(j.name); };

export function install(ctx) {
  const { calls, call1, handleOf, GtaError, globals, round, point, entity, cond, sleep, Entity, Vehicle } = ctx;
  const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const jobOf = async ped => `fly:${await handleOf(ped)}`;
  const stopJobs = job => endFlight(globals.game, job.slice(4));
  const floor = async p => { const g = await globals.world.ground(p).catch(() => null); return Number.isFinite(g?.z) ? g.z : null; };

  // One order to a pilot. over: how high over the ground it stays on its way.
  const order = (ped, heli, to, { speed, reach = 5, over, land = false }) => ['TASK_HELI_MISSION', ped, heli, 'none', 'none', to, 4, speed, reach, -1, over, land ? -1 : SLOW_M, land ? LAND : KEEP_HEIGHT, [0, 0, 0], [0, 0, 0]];

  // One order to the pilot of a plane: on to a point, and on past it.
  const heading = (ped, craft, to, speed, over) => ['TASK_PLANE_MISSION', ped, craft, 'none', 'none', to, 4, speed, 100, -1, over, [0, 0, 0], [0, 0, 0]];
  const plane = async (ped, craft, { to, circle, follow, land, heightM, radiusM, speedKmh, wait, seconds, liftIfGrounded, altitude }) => {
    const job = await jobOf(ped), box = await globals.spatial.box(craft), stand = -box.min[2];
    let now = await craft.speed() / 3.6;
    const p0 = await craft.pos(), h0 = await call1('GET_ENTITY_HEIGHT_ABOVE_GROUND', craft, false), ground0 = p0[2] - h0, standing = h0 < stand + 1.5 || !!await call1('_GET_IS_VEHICLE_GROUNDED', craft).catch(() => false);
    let speed = Math.max(speedKmh ?? 160, speedKmh || standing ? 0 : Math.min(400, now * 3.6)) / 3.6;
    const ends = { gone: cond.gone(craft), dead: cond.dead(ped) }, lasts = (seconds ?? 3600) * 1000;
    const out = { flying: 'plane', doing: land ? 'land' : to !== undefined ? 'to' : follow !== undefined ? 'follow' : 'circle' };
    const wake = [['SET_VEHICLE_HANDBRAKE', craft, false], ['SET_VEHICLE_BRAKE', craft, 0], ['SET_VEHICLE_ENGINE_ON', craft, true, true, false]].map(([name, ...args]) => ({ name, args }));

    // A plane that is far off stands still in the air when it is told to fly slower at once: it is slowed a little at a time.
    const asCall = ([name, ...args]) => ({ name, args });
    const begin = async (to, v, over) => {
      if (now < v * 0.7) return await calls([...wake, { name: 'SET_VEHICLE_FORWARD_SPEED', args: [craft, v, true] }, asCall(heading(ped, craft, to, v, over))]);
      await calls(wake);
      for (let at = now - 1; at > v; at -= 1) { await calls([asCall(heading(ped, craft, to, at, over))]); await sleep(280); }
      await calls([asCall(heading(ped, craft, to, v, over))]);
    };

    if (land) {
      const r = land === true ? nearestRunway(p0) : typeof land === 'string' ? runwayNamed(land) ?? nearestRunway(await point(land)) : nearestRunway(await point(land));
      if (typeof land !== 'string' && land !== true && Math.hypot(...(({ s, left }) => [Math.max(0, -s, s - r.lengthM), left])(onRunway(r, await point(land)))) > 400)
        return { ...out, state: 'failed', reason: `a plane lands on a runway, and there is none there. The nearest is ${r.name}: land: "${r.id}". All: ${RUNWAYS.map(v => v.name).join(', ')}` };
      Object.assign(out, { runway: r.name, to: r.from.map(v => round(v, 1)) });
      // Over a runway its own height counts: far from the player the game does not know the ground.
      const over = p => { const o = onRunway(r, p); return Math.abs(o.left) < 25 && o.s > -120 && o.s < r.lengthM + 60 ? { s: o.s, up: p[2] - runwayPoint(r, o.s)[2] } : null; }, on0 = over(p0);
      if (now < 1 && on0 && on0.up < stand + 1) return { ...out, at: p0.map(v => round(v, 1)), stoppedAfterM: round(on0.s, 0), state: 'verified' };
      if (standing) return { ...out, state: 'unsupported', reason: 'it stands on the ground already' };
      const touchdown = cond.lower(craft, stand + 0.25), begins = runwayPoint(r, -FLARE_M, stand + (TOUCH_M + FLARE_M) * GLIDE), on = s => runwayPoint(r, s, stand + (TOUCH_M - s) * GLIDE);
      // Down along a line from far enough out to be on it (a plane that turns wide needs more); from elsewhere first round
      // to there beside it, on its own side.
      const { s, left } = onRunway(r, p0), slow = Math.max(38, speed * 0.72), glide = Math.max(26, slow * 0.68), turn = slow * slow / 9.8, out1 = -Math.max(1000, FLARE_M + slow * 23), high = Math.max(0, p0[2] - r.from[2] - PATTERN_M);
      const straight = s < out1 * 0.75 && Math.abs(left) < Math.min(500, (-s + out1 * 0.5) * 0.3) && p0[2] - r.from[2] < 60 - s * GLIDE * 1.4;
      const way = straight ? [p0, on(Math.min(out1 * 0.4, Math.max(out1, s + 400 + Math.abs(left) * 2)))] : [p0, runwayPoint(r, out1 - turn * 2 - high / 0.1, Math.min(PATTERN_M, 30 - out1 * GLIDE), (left < 0 ? -1 : 1) * Math.max(380, turn * 2.4)), on(out1)];
      const route = [...way, on(500)].filter((p, i, all) => !i || far(p, all[i - 1]) > 5);
      // Asked again on its way in: it goes on, a second plan would send it round again.
      const brakes = `${job}:brakes:${RUNWAYS.indexOf(r)}`, under = (await globals.game.jobs()).some(j => j.name === brakes && j.state === 'running');
      if (!under) {
        await stopJobs(job);
        // One order leads down the line; near the ground the glide is held in every frame, since the pilot would level off. The
        // order is taken back on the wheels: in force it flies on through the brakes, and without one a plane that is not near
        // the player hangs still in the air. So on the wheels it is ordered ahead at walking pace with engine off and brakes on, and
        // once it stands the order is taken back and the brakes, which that lets go of, are put on again.
        const lead = { route, of: craft, aheadM: 150 }, middle = runwayPoint(r, r.lengthM / 2 - FLARE_M / 2);
        const low = [cond.near(craft, middle, (r.lengthM + FLARE_M) / 2 + 15, { flat: true }), cond.lower(craft, 32)], kept = { for: 900000, until: ends };
        await begin(lead, slow, 0); await call1('CONTROL_LANDING_GEAR', craft, 2);
        await globals.game.every(500, [heading(ped, craft, lead, slow, 0)], { name: job, for: 900000, until: { ...ends, begins: cond.near(craft, begins, 50) } });
        await globals.game.every(0, [['SET_ENTITY_VELOCITY', craft, [r.along[0] * glide, r.along[1] * glide, -SINK]]], { name: job + ':glide', for: 900000, until: { ...ends, touchdown }, while: low });
        const stopping = [['SET_VEHICLE_ENGINE_ON', craft, false, true, false], ['SET_VEHICLE_HANDBRAKE', craft, true], ['SET_VEHICLE_BRAKE', craft, 1]];
        await globals.game.when(touchdown, { ...kept, while: low[0], then: [heading(ped, craft, runwayPoint(r, r.lengthM + 400), 0.5, 0), ...stopping], name: job + ':wheels' });
        // Farther from the player than the game simulates flight it stays 7 m up, over the runway too: there it is set down.
        const spot = runwayPoint(r, 90, stand + 0.05);
        await globals.game.when(cond.near(craft, spot, 45), { ...kept, while: [cond.far(craft, globals.me, 160), cond.higher(craft, stand + 1.5)], then: [['SET_ENTITY_COORDS_NO_OFFSET', craft, spot, false, false, false, -1], ['_CLEAR_VEHICLE_TASKS_IMMEDIATELY', craft], ...stopping], name: job + ':set down' });
        await globals.game.when(cond.slower(craft, 4), { ...kept, while: [low[0], cond.lower(craft, stand + 0.6)], heldMs: 200, then: [['_CLEAR_VEHICLE_TASKS_IMMEDIATELY', craft], ...stopping], name: brakes });
        // The order that was taken back can let go of the brakes a moment later: then it rolls on at walking pace. So once more.
        await globals.game.when(cond.slower(craft, 5), { ...kept, while: [low[0], cond.lower(craft, stand + 0.6)], heldMs: 1500, then: stopping, name: brakes + ':again' });
      }
      const goes = route.slice(1).reduce((sum, p, i) => sum + far(p, route[i]), 0);
      Object.assign(out, { distanceM: round(goes, 0), arrive: 'the same call with wait: true returns when it stands' });
      if (!wait) return await settle(out, async () => await craft.speed() > 60, 12, 'it is not moving yet');
      let still = 0;
      const r1 = await settle(out, async () => { const o = over(await craft.pos()); still = await craft.speed() < 0.7 && (o ? o.up : await call1('GET_ENTITY_HEIGHT_ABOVE_GROUND', craft, false)) < stand + 1 ? still + 1 : 0; return still >= 3; }, seconds ?? 60 + goes / (slow * 0.6), 'it has not landed yet');
      const at = await craft.pos(), o = over(at);
      return { ...r1, at: at.map(v => round(v, 1)), ...(o ? { stoppedAfterM: round(o.s, 0) } : r1.state === 'verified' ? { state: 'partial', reason: 'it came down beside the runway' } : {}) };
    }

    await stopJobs(job);
    const height = heightM ?? altitude ?? PATTERN_M, about = to ?? follow ?? (circle === true ? undefined : circle);
    if (height < 50) throw new GtaError('ped.fly(plane, { heightM }): at least 50 metres.');
    // How tight it can turn goes with its speed.
    const least = v => v * v / 9.8, widthAt = v => radiusM ?? Math.max(300, Math.ceil(least(v) * 1.4 / 50) * 50);
    if (widthAt(speed) < least(speed) * 0.9) throw new GtaError(`ped.fly(plane, { radiusM }): at ${Math.round(speed * 3.6)} km/h it cannot turn tighter than ${Math.ceil(least(speed) * 0.9 / 10) * 10} metres; speedKmh lower makes it tighter.`);
    const who = about instanceof Entity ? about : follow !== undefined ? await entity(follow) : null, mid = who ? await who.pos() : about === undefined ? p0 : await point(about);
    const ground = await floor([mid[0], mid[1], mid[2] + 1]) ?? (about === undefined ? ground0 : mid[2]), ring = () => ({ circle: who ?? [mid[0], mid[1], ground], of: craft, radiusM: widthAt(speed), aheadDeg: AHEAD, up: who ? ground + height - mid[2] : height });
    Object.assign(out, { to: [mid[0], mid[1], ground].map(v => round(v, 1)), heightM: height, job });
    if (standing) {
      const fwd = box.frame.forward, flat = Math.hypot(fwd[0], fwd[1]), dir = [fwd[0] / flat, fwd[1] / flat], need = RUN_M;
      if (liftIfGrounded) await craft.setPos([p0[0], p0[1], ground0 + height]);
      else {
        // Straight on from where it stands: is there room?
        const ray = await globals.world.raycast([p0[0] + dir[0] * (box.max[1] + 1), p0[1] + dir[1] * (box.max[1] + 1), ground0 + 1.2], [p0[0] + dir[0] * need, p0[1] + dir[1] * need, ground0 + 1.2 + 4]).catch(() => null), strip = RUNWAYS.find(v => { const o = onRunway(v, p0); return Math.abs(o.left) < 15 && o.s > -20 && o.s < v.lengthM && Math.abs(dir[0] * v.along[0] + dir[1] * v.along[1]) > 0.97; });
        // A ray sees vehicles only close to the player: those in the way are found by where they stand.
        const { vehicles } = await globals.world.pools({ kinds: 'vehicles', center: p0, radius: need, limit: 500 }), wide = Math.min(12, box.max[0] + 2);
        const stop = Math.min(need, ...vehicles.filter(v => v.handle !== craft.handle).map(({ seen: { pos: q } }) => {
          const dx = q[0] - p0[0], dy = q[1] - p0[1], on = dx * dir[0] + dy * dir[1];
          return on > 3 && Math.abs(dx * dir[1] - dy * dir[0]) < wide && Math.abs(q[2] - p0[2]) < 8 ? Math.max(0, on - 4) : need;
        }));
        const free = Math.min(stop, strip ? (o => dir[0] * strip.along[0] + dir[1] * strip.along[1] > 0 ? strip.lengthM - o.s : o.s)(onRunway(strip, p0)) : ray?.hit ? far(ray.pos ?? ray.at ?? p0, p0) : need);
        if (free < need * 0.92) {
          const n = nearestRunway(p0), start = runwayPoint(n, 5, stand);
          if (free === stop && strip) return { ...out, state: 'failed', reason: `a vehicle stands on the runway ${Math.round(free)} m ahead of it and it needs about ${need} m to take off: world.clear({ center: [${p0.map(v => round(v, 1)).join(', ')}], radius: ${need}, keep: [plane] }) takes away the vehicles there` };
          return { ...out, state: 'failed', reason: `it stands on the ground with ${Math.round(free)} m free ahead of it${free === stop ? ' (a vehicle stands there)' : ''} and needs about ${need} m to take off. The nearest runway is ${n.name} (${n.lengthM} m): await plane.setPos([${start.map(v => round(v, 1)).join(', ')}]); await plane.setHeading(${n.heading}). Or liftIfGrounded: true puts it in the air here` };
        }
        const start = () => calls([...wake, { name: '_TASK_PLANE_TAKE_OFF', args: [ped, craft, p0, [p0[0] + dir[0] * need * 1.15, p0[1] + dir[1] * need * 1.15, ground0], 0.2] }]);
        await start();
        // Up is above where it stood: the height over the ground is not known where the player is far away.
        // A small one is 25 m up after 17 s. Once it only began to roll after half a minute: one that stands still for 8 s is told
        // again, and it gets longer for as long as it rolls or climbs. One that comes to nothing is stopped: left to its order it
        // would take off later and fly straight on for good.
        let told = Date.now();
        const rose = async () => (await craft.pos())[2] - p0[2], goes = async () => await craft.speed() > 15 || await rose() > 3;
        let up = await settle({ ...out, tookOff: false }, async () => { if (Date.now() - told > 8000 && await craft.speed() < 2) { told = Date.now(); out.orders = (out.orders ?? 1) + 1; await start(); } return await rose() > 25; }, 50, 'it has not left the ground');
        if (up.state !== 'verified' && await goes()) up = await settle({ ...out, tookOff: false }, async () => await rose() > 25, 50, 'it has not left the ground, 50 s and then');
        if (up.state !== 'verified' && await rose() < 5) {
          await calls([['_CLEAR_VEHICLE_TASKS_IMMEDIATELY', craft], ['SET_VEHICLE_BRAKE', craft, 1], ['SET_VEHICLE_HANDBRAKE', craft, true]].map(asCall));
          return { ...up, reason: `${up.reason}: the order is taken back and its brakes are on` };
        }
        out.tookOff = true;
        // It leaves the end of the runway far faster than it needs to fly, and at 290 km/h a circle is two kilometres wide. begin()
        // slows it a little at a time, well above the speed this type takes off at: what is big and fast would sink.
        now = await craft.speed() / 3.6;
        const lift = (await craft.facts?.().catch(() => null))?.takeOffSpeedKmh ?? 200;
        if (speedKmh === undefined) speed = Math.max(speed, Math.min(now, Math.max(now * 0.6, lift * 1.25 / 3.6)));
      }
    }
    await begin(ring(), speed, 50);
    await globals.game.every(500, [heading(ped, craft, ring(), speed, 50)], { name: job, for: lasts, until: ends });
    const r = widthAt(speed);
    Object.assign(out, { radiusM: r, speedKmh: round(speed * 3.6, 0) });
    const d0 = far(await craft.pos(), mid);
    if (d0 > r * 1.6) Object.assign(out, { distanceM: round(d0, 0), arrive: `await until.near(plane, r.to, ${Math.round(Math.hypot(r * 1.2, height))}, { timeout: 600000 }) waits for the arrival inside the game` });
    const there = async () => { const a = await craft.pos(), m = who ? await who.pos() : mid, d = far(a, m); return d < r * 1.5 && a[2] - ground > height * 0.5 && await craft.speed() > 60; };
    if (wait) return await settle(out, there, seconds ?? 60 + d0 / speed * 1.5, 'it is not there yet');
    return await settle(out, async () => await craft.speed() > 60 && (d0 <= r * 1.6 || far(await craft.pos(), mid) < d0 - 20 || out.tookOff), 15, 'it is not flying there yet');
  };
  // The game does not call a wrecked vehicle dead; its health is 0.
  const wreck = async craft => await craft.health().catch(() => 1) <= 0;
  const fly = async (ped, craft, opts) => {
    const { to, circle, follow, land, heightM, behindM, speedKmh, wait, seconds } = opts, what = [['to', to], ['circle', circle], ['follow', follow], ['land', land]].filter(([, v]) => v !== undefined && v !== false && v !== null);
    if (!(craft instanceof Entity)) throw new GtaError('ped.fly(aircraft): the helicopter or plane, as spawn.vehicle or world.vehicles gives it.');
    if (what.length > 1) throw new GtaError(`ped.fly: one of to, circle, follow and land, not ${what.map(w => w[0]).join(' and ')}.`);
    if (heightM !== undefined && !(heightM >= 3 && heightM <= 2000)) throw new GtaError('ped.fly({ heightM }): 3 to 2000 metres over the ground.');
    if (opts.radiusM !== undefined && !(opts.radiusM >= 15 && opts.radiusM <= 4000)) throw new GtaError('ped.fly({ radiusM }): 15 to 4000 metres.');
    if (speedKmh !== undefined && !(speedKmh > 0 && speedKmh <= 500)) throw new GtaError('ped.fly({ speedKmh }): more than 0, at most 500.');
    if (await wreck(craft)) throw new GtaError('ped.fly: that aircraft is a wreck (health 0). One that is made inside a building or against something can be one from the start: give spawn.vehicle a spot on open ground.');
    const kind = await craft.type?.(), heli = kind === 'helicopter', isPlane = kind === 'plane';
    if (!heli && !isPlane) throw new GtaError(`ped.fly: ${craft.label || 'that'} does not fly. ped.drive(vehicle, { to }) is for cars and boats.`);
    // At the controls, and not off after the first bang.
    const seat = await call1('GET_PED_IN_VEHICLE_SEAT', craft, -1), radiusM = opts.radiusM ?? 40;
    if ((seat?.handle ?? null) !== await handleOf(ped)) {
      await (craft instanceof Vehicle ? craft : new Vehicle(craft.handle)).put(ped, -1);
      // A pilot who comes after the player does not rise (0 m in 9 s, three times; 58 m once the player was seated again).
      const mine = heli && (await globals.me.vehicle())?.handle === craft.handle ? await globals.me.seat() : null;
      if (mine !== null && mine !== undefined && mine >= 0) await calls([{ name: 'CLEAR_PED_TASKS_IMMEDIATELY', args: [globals.me, true, true] }, { name: 'SET_PED_INTO_VEHICLE', args: [globals.me, craft, mine] }]);
    }
    if (isPlane) {
      await calls([{ name: 'SET_BLOCKING_OF_NON_TEMPORARY_EVENTS', args: [ped, true] }, { name: 'FREEZE_ENTITY_POSITION', args: [craft, false] }]);
      return await plane(ped, craft, opts);
    }
    const job = await jobOf(ped);
    await stopJobs(job);
    // The engine on at once: a pilot who is given an order twice a second has stood for 40 s without starting it (twice).
    await calls([{ name: 'SET_BLOCKING_OF_NON_TEMPORARY_EVENTS', args: [ped, true] }, { name: 'SET_PED_KEEP_TASK', args: [ped, true] }, { name: 'FREEZE_ENTITY_POSITION', args: [craft, false] }, { name: 'SET_VEHICLE_ENGINE_ON', args: [craft, true, true, false] }]);
    // Far from the player the ground is not loaded and what stands there has sunk into it a little: out of it first.
    let p0 = await craft.pos();
    const solid = await call1('HAS_COLLISION_LOADED_AROUND_ENTITY', craft), away = await craft.distance(globals.me).catch(() => 0);
    if (!solid && away > 90 && await call1('GET_ENTITY_HEIGHT_ABOVE_GROUND', craft, false) < 4) { p0 = [p0[0], p0[1], p0[2] + 3.5]; await calls([{ name: 'SET_ENTITY_COORDS_NO_OFFSET', args: [craft, p0, false, false, false, -1] }]); }
    const under = await floor(p0), h0 = under === null ? null : p0[2] - under, low = h0 !== null && h0 < 4;
    // The rotor up to speed before the order: with it still, a pilot has stood for 40 s without starting, and in the air it
    // would drop. With it six of six rose at once, also with an order twice a second and with a passenger.
    await calls([{ name: 'SET_VEHICLE_ENGINE_ON', args: [craft, true, true, false] }, { name: 'SET_HELI_BLADES_FULL_SPEED', args: [craft] }]);
    const lasts = (seconds ?? 3600) * 1000, ends = { gone: cond.gone(craft), dead: cond.dead(ped) }, out = { flying: 'helicopter', doing: what[0]?.[0] ?? 'hover', ...(!solid && away > 90 ? { note: `the ground there is not loaded: the player is ${Math.round(away)} m away` } : {}) };

    // Should he still sit there after a while: the rotor is brought up to speed once more, the machine a little off the ground, and he gets the order once more.
    let again = null;
    const wake = low ? async () => {
      const p = await craft.pos(); if (p[2] > p0[2] + 1 || await craft.speed() > 5) return;
      await calls([{ name: 'SET_VEHICLE_ENGINE_ON', args: [craft, true, true, false] }, { name: 'SET_HELI_BLADES_FULL_SPEED', args: [craft] }, { name: 'SET_ENTITY_COORDS_NO_OFFSET', args: [craft, [p[0], p[1], p[2] + 2], false, false, false, -1] }]);
      if (again) await call1(...again);
    } : null;
    // With a load on its hook it flies slower, and higher by the length of the cable.
    const load = heli ? await craft.tow?.().catch(() => null) : null, cable = load?.rope && load.towing ? load.rope.lengthM + 2 : 0, usual = (kmh, loaded = 45) => (cable ? Math.min(kmh, loaded) : kmh);
    if (cable) out.carrying = load.towing;

    if (out.doing === 'follow') {
      const who = follow instanceof Entity ? follow : await entity(follow), up = heightM ?? 20 + cable, d0 = await craft.distance(who);
      // The game's own chase (TASK_HELI_CHASE) stays 10 to 15 m higher than asked. So: on to the point behindM from them on
      // the side it comes from, set again twice a second, which leaves it behind whoever moves.
      const speed = (speedKmh ?? (who instanceof Vehicle || await call1('IS_PED_IN_ANY_VEHICLE', who, false).catch(() => false) ? usual(160, 70) : usual(60))) / 3.6;
      await globals.game.every(500, [order(ped, craft, { circle: who, of: craft, radiusM: Math.max(1, behindM), aheadDeg: 1, up }, { speed, reach: 3, over: Math.round(up) })], { name: job, for: lasts, until: ends });
      Object.assign(out, { following: who, behindM, heightM: up, job });
      return await settle(out, async () => { const [a, b] = await Promise.all([craft.pos(), who.pos()]), d = Math.hypot(...a.map((v, i) => v - b[i])); return a[2] - b[2] > up * 0.4 && (d < d0 - 3 || d < behindM + up + 25); }, 20, 'it is not after them yet', wake);
    }
    if (out.doing === 'circle') {
      const mid = circle === true ? null : circle instanceof Entity ? circle : Array.isArray(circle) ? await point(circle) : await entity(circle).catch(() => point(circle)), up = heightM ?? 30 + cable, speed = (speedKmh ?? usual(Math.min(110, 40 + radiusM * 0.6))) / 3.6;
      const at = mid === null ? p0 : mid instanceof Entity ? await mid.pos() : mid, ground = await floor(at) ?? at[2];
      const centre = mid instanceof Entity ? mid : [at[0], at[1], ground], lift = mid instanceof Entity ? ground + up - at[2] : up;
      const steps = [order(ped, craft, { circle: centre, of: craft, radiusM, aheadDeg: AHEAD, up: lift }, { speed, over: Math.round(up) })];
      await globals.game.every(500, steps, { name: job, for: lasts, until: ends });
      Object.assign(out, { round: mid instanceof Entity ? mid : centre.map(v => round(v, 1)), radiusM, heightM: up, speedKmh: round(speed * 3.6, 0), job });
      return await settle(out, async () => { const a = await craft.pos(), m = mid instanceof Entity ? await mid.pos() : at, d = far(a, m); return a[2] - ground > up * 0.5 && d > Math.min(radiusM * 0.5, 40) && d < radiusM * 1.5 + 20; }, 40 + far(p0, at) / speed, 'it is still on its way to the circle', wake);
    }
    if (out.doing === 'land') {
      const at = land === true ? p0 : await point(land), away = far(p0, at);
      let left = seconds, ground = await floor(at);
      // Too far for its ground to be loaded: there first, high enough for what stands on the way, and down when it is near.
      if (away > 120) {
        const over = Math.max(p0[2], (ground ?? at[2]) + 70), above = [at[0], at[1], over], cruise = (speedKmh ?? usual(200, 80)) / 3.6;
        await call1(...order(ped, craft, above, { speed: cruise, over: 60 }));
        const t = seconds ?? 90 + away / cruise * 1.6, t0 = Date.now();
        if (!wait) {
          const down = [at[0], at[1], ground ?? at[2]];
          await globals.game.when(cond.near(craft, above, 45), { then: [order(ped, craft, down, { speed: 10, reach: 2, over: 10, land: true })], name: job, for: 1800000, until: ends });
          return await settle({ ...out, to: down.map(v => round(v, 1)), distanceM: round(away, 0), arrive: 'ped.fly(heli, { land, wait: true }) returns when it stands' }, async () => far(await craft.pos(), at) < away - 6, 20, 'it is not moving yet', wake);
        }
        const there = await settle(out, async () => far(await craft.pos(), at) < 45, t, 'it is not over the place yet', wake);
        if (there.state !== 'verified') return there;
        p0 = await craft.pos(); ground = await floor(at); for (let i = 0; i < 12 && ground === null; i++) { await sleep(500); ground = await floor(at); }
        left = Math.max(60, t - (Date.now() - t0) / 1000);
      }
      if (ground === null) return { ...out, state: 'failed', reason: 'no ground is found there: give the place as [x, y, z], or fly nearer first' };
      const spot = [at[0], at[1], ground], speed = (speedKmh ?? 60) / 3.6, d = far(p0, at);
      await call1(...order(ped, craft, spot, { speed: d > 60 ? speed : Math.min(speed, 10), reach: 2, over: 10, land: true }));
      Object.assign(out, { to: spot.map(v => round(v, 1)), arrive: 'ped.fly(heli, { land, wait: true }) returns when it stands' });
      if (!wait) return await settle(out, async () => { const a = await craft.pos(); return far(a, at) < d - 3 || a[2] < p0[2] - 1 || (await craft.speed()) < 1 && a[2] - ground < 4; }, 12, 'it has not started down yet');
      let still = 0;
      return await settle(out, async () => { const a = await craft.pos(); still = a[2] - ground < 4 && await craft.speed() < 1 ? still + 1 : 0; return still >= 4; }, left ?? 90, 'it has not landed yet');
    }
    // Hover here, or there.
    const at = to === undefined ? p0 : await point(to), ground = await floor([at[0], at[1], at[2] + 1]) ?? at[2];
    const up = heightM ?? (Array.isArray(to) && to.length === 3 && at[2] - ground > 4 ? at[2] - ground : to === undefined && h0 !== null && h0 > 6 ? h0 : 25 + cable), spot = [at[0], at[1], ground + up], d = far(p0, at);
    const speed = (speedKmh ?? usual(d > 400 ? 200 : 110, d > 400 ? 80 : 45)) / 3.6, over = Math.max(3, Math.round(Math.min(up, 60)));
    const still = order(ped, craft, spot, { speed: HOVER, reach: 2, over });
    if (d < 12 && Math.abs(p0[2] - spot[2]) < 4) await call1(...still);
    else {
      again = order(ped, craft, spot, { speed: d < 12 ? 10 : speed, over }); await call1(...again);
      // Once it is there it is told to be still, by the game itself.
      await globals.game.when(cond.near(craft, spot, 9), { then: [still], name: job, for: 1800000, until: ends });
    }
    Object.assign(out, { to: spot.map(v => round(v, 1)), heightM: round(up, 1), ...(d >= 12 ? { distanceM: round(d, 0), arrive: 'await until.near(heli, r.to, 6, { timeout: 600000 }) waits for the arrival inside the game' } : {}) });
    const there = async () => Math.hypot(...(await craft.pos()).map((v, i) => v - spot[i])) < 5;
    if (wait) return await settle(out, there, seconds ?? 60 + d / speed * 1.6, 'it is not there yet', wake);
    return await settle(out, async () => { const a = await craft.pos(); return d < 12 ? (Math.abs(a[2] - spot[2]) < 4 || Math.abs(a[2] - spot[2]) < Math.abs(p0[2] - spot[2]) - Math.min(6, Math.abs(p0[2] - spot[2]) / 2)) : far(a, at) < d - 4; }, 20, 'it is not moving yet', wake);
  };
  // Until it does what was asked, or the time is over: said either way.
  // nudge: what helps it when nothing has happened after 6 s, and once more after 12.
  const settle = async (out, ok, s, why, nudge = null) => {
    let nudged = 0;
    for (const t0 = Date.now(); Date.now() - t0 < s * 1000;) {
      if (await ok()) return { ...out, ...(nudged ? { helped: nudged } : {}), state: 'verified' };
      if (nudge && nudged < 2 && Date.now() - t0 > 6000 * (nudged + 1)) { nudged++; await nudge().catch(() => {}); }
      await sleep(300);
    }
    return { ...out, state: 'partial', reason: `${why} after ${Math.round(s)} s` };
  };

  return { into: { Ped: {
    async fly(aircraft, { to, circle, follow, land, heightM, radiusM, behindM = 12, speedKmh, wait = false, seconds, altitude, liftIfGrounded } = {}) {
      const r = await fly(this, aircraft, { to, circle, follow, land, heightM, radiusM, behindM, speedKmh, wait, seconds, altitude, liftIfGrounded });
      // "Still on its way" is not what one says of a wreck.
      return r?.state === 'partial' && await wreck(aircraft) ? { ...r, state: 'failed', reason: 'it crashed: what stands around it (poles, wires, trees, houses) was too close. Start from open ground' } : r;
    },
  } } };
}

export const checks = [
  { name: 'a helicopter lands far away in one call, the flight there included', in: ['game'], changes: true, timeoutS: 170, code: tidy('await me.teleport([-5798, -2485, 3]); await sleep(1500); /* On the empty field: at the speedway a stage and tents stand within the rotor\'s reach. */ const heli = await spawn.vehicle("maverick", { at: [-5798, -2461, 2.7], inside: false }), p = await spawn.ped("s_m_x_aa_officeworkermid_00"); await me.enter(heli, "passenger"); await p.fly(heli, { heightM: 60, wait: true, seconds: 30 }); const from = await heli.pos(), to = [from[0] + 260, from[1], 5]; const r = await p.fly(heli, { land: to, wait: true, seconds: 80 }), at = await heli.pos(); log(r, from, at); return r.state === "verified" && Math.hypot(at[0] - to[0], at[1] - to[1]) < 25;') },
  { name: 'flying what does not fly, or two things at once, says why', in: ['sim', 'game'], changes: true, code: `
      const [x, y, z] = await me.pos(), car = await spawn.vehicle("emperor", { at: [x + 8, y, z], inside: false }), p = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00"), why = f => f().then(() => "accepted", e => e.message);
      try {
        const a = await why(() => p.fly(car)), b = await why(() => p.fly(car, { land: true, circle: me })), c = await why(() => p.fly(null)), d = await why(() => p.fly(car, { heightM: 1 }));
        log(a, b, c, d);
        return a.includes("does not fly") && b.includes("one of to, circle, follow and land") && c.includes("helicopter or plane") && d.includes("3 to 2000");
      } finally { await p.delete(); await car.delete(); }` },
  { name: 'game: a pilot takes off, circles, hovers still and lands', in: ['game'], changes: true, code: `
      const stood = await me.pos();
      await me.teleport([-5902.4, -2432.2, 2.7]); await sleep(1200); await world.clear({ radius: 120 });
      const at = [-5798, -2461, 2.7], heli = await spawn.vehicle("maverick", { at, inside: false, keepPrevious: true }), pilot = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00", { at: [at[0] + 6, at[1] + 6, at[2]] });
      try {
        const c = await pilot.fly(heli, { circle: at, radiusM: 40, heightM: 28 });
        const seen = []; for (let i = 0; i < 14; i++) { await sleep(1000); const p = await heli.pos(); seen.push([Math.hypot(p[0] - at[0], p[1] - at[1]), Math.atan2(p[1] - at[1], p[0] - at[0]), p[2] - at[2]]); }
        const last = seen.slice(-8), turned = last.slice(1).reduce((s, v, i) => { let d = v[1] - last[i][1]; if (d < -Math.PI) d += 2 * Math.PI; return s + d; }, 0) * 57.3;
        log("circle", c.state, "radius", last.map(v => v[0].toFixed(0)).join(" "), "height", last.map(v => v[2].toFixed(0)).join(" "), "turned", turned.toFixed(0) + " degrees in 7 s");
        const h = await pilot.fly(heli, { to: at, heightM: 15, wait: true });
        // It says that it has arrived while it still swings in over the spot. When does it stand still: a second in which
        // it moves less than 30 cm? How still it then stands is measured afterwards, afresh.
        const t0 = Date.now(); let settledS = null; for (let was = await heli.pos(); settledS === null && Date.now() - t0 < 15000;) { await sleep(1000); const p = await heli.pos(); if (Math.hypot(...p.map((v, i) => v - was[i])) < 0.3) settledS = (Date.now() - t0) / 1000; was = p; }
        const s = [], spots = []; for (let i = 0; i < 8; i++) { const p = await heli.pos(); spots.push(p); s.push(Math.hypot(p[0] - at[0], p[1] - at[1])); await sleep(400); }
        // Still: over three seconds it stays within a metre and a half of where it was, at the height asked for.
        const drift = Math.max(...spots.map(p => Math.hypot(...p.map((v, i) => v - spots[0][i])))), high = spots.map(p => p[2] - at[2]);
        const l = await pilot.fly(heli, { land: true, wait: true }), end = (await heli.pos())[2] - at[2], rest = await heli.speed(), stands = !!await native.IS_ENTITY_IN_AIR(heli) === false, jobs = (await game.jobs()).filter(j => j.name.startsWith("fly:" + heli.handle) && j.state === "running").length;
        log("hover", h.state, h.reason ?? "", "aside", s.map(v => v.toFixed(1)).join(" "), "drift", drift.toFixed(1), "still after s", settledS, "height", high.map(v => v.toFixed(0)).join(" "), "land", l.state, l.reason ?? "", end.toFixed(1), "speed", rest.toFixed(2), "on the ground", stands, "jobs left", jobs);
        await expect("it circles: 28 to 56 m out, 18 to 45 m up, more than 90 degrees round in 7 s", c.state === "verified" && last.every(v => v[0] > 28 && v[0] < 56 && v[2] > 18 && v[2] < 45) && turned > 90);
        await expect("it hovers still where it was told to: " + drift.toFixed(1) + " m of drift", h.state === "verified" && Math.max(...s) < 6 && settledS !== null && drift < 1.5 && high.every(v => v > 10 && v < 21));
        await expect("it lands: on the ground, at rest, and nothing keeps flying it", l.state === "verified" && end < 3 && stands && rest < 0.5 && jobs === 0);
        return true;
      } finally { await heli.delete(); await pilot.delete(); await me.teleport(stood); }` },
  { name: 'game: a plane takes off from a runway and circles, another lands, and one off the runway is told where to go', in: ['game'], changes: true, timeoutS: 170, code: `
      const stood = await me.pos(), all = [], [ax, ay] = [-5936.3, -2308.4], on = (s, up = 0) => [ax + 0.5703 * s, ay - 0.8215 * s, 1.7 + up], pilot = async s => { const p = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00", { at: [on(s)[0] + 9, on(s)[1] + 6, 1.7] }); all.push(p); return p; };
      await me.teleport([on(40)[0] + 12, on(40)[1] + 8, 2.7]); await sleep(1500); await world.clear({ radius: 200 });
      const craft = async (at, heading) => { const v = await spawn.vehicle("dodo", { at, heading, inside: false, keepPrevious: true }); all.push(v); return v; };
      try {
        const up = await craft(on(6), 214.8), pa = await pilot(20), a = await pa.fly(up, { circle: on(250), heightM: 130 });
        const side = [on(30)[0] + 17, on(30)[1] + 11, 2.4], bus = await spawn.vehicle("bus", { at: [side[0] - 0.819 * 45, side[1] - 0.574 * 45, 2.6], heading: 215, inside: false, keepPrevious: true }); all.push(bus);
        const field = await craft(side, 125), pc = await pilot(60), c = await pc.fly(field, { circle: true }); await bus.delete();
        // The first plane is followed all the while the second one lands: how far out, how high, and how far round it goes.
        const h = [], mid = on(250); let landing = true, round = 0, was = null; const follow = (async () => { while (landing || h.length < 16) { const p = await up.pos(), now = Math.atan2(p[1] - mid[1], p[0] - mid[0]); if (was !== null) round += ((now - was) * 57.3 + 540) % 360 - 180; was = now; h.push([Math.hypot(p[0] - mid[0], p[1] - mid[1]), p[2]]); await sleep(700); } })();
        const down = await craft(on(-800, 62), 214.8), pb = await pilot(50), b = await pb.fly(down, { land: true, wait: true, seconds: 90 }).finally(() => { landing = false; }); await follow;
        const last = h.slice(-16), rest = await down.speed();
        log("up", a.state, a.reason ?? "", "circle", h.map(v => v.map(n => n.toFixed(0)).join("/")).join(" "), "| down", b.state, b.reason ?? "", "stopped after", b.stoppedAfterM, "health", await down.health(), "| beside the runway:", c.state, c.reason ?? "");
        log("asked for a circle of", a.radiusM, "m at", a.speedKmh, "km/h; went round", round.toFixed(0), "degrees in", h.length, "looks; the landed one moves at", rest.toFixed(2));
        await expect("the first took off", a.state === "verified" && a.tookOff && a.radiusM <= 450);
        await expect("it flies round: near the radius asked for and at its height in the last 16 looks, and more than 45 degrees round, all one way", last.every(v => v[0] > a.radiusM * 0.6 && v[0] < a.radiusM * 1.25 && v[1] > 90 && v[1] < 180) && Math.abs(round) > 45);
        await expect("the second stands on the runway, whole and at rest", b.state === "verified" && b.stoppedAfterM > -40 && b.stoppedAfterM < 260 && rest < 1 && await down.health() > 900);
        await expect("the third is told what stands in the way", c.state === "failed" && c.reason.includes("setPos") && c.reason.includes("a vehicle stands there"));
        return true;
      } finally { for (const e of all.reverse()) await e.delete().catch(() => {}); await me.teleport(stood); }` },
];
