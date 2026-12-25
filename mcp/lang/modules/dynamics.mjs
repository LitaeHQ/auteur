// One vehicle's physics, a posed body, weapon numbers and named engine fields: what the game's natives do not reach,
// through the running ViceHook (addon/src/engine/hostsdk.cpp). Every setter answers with what it was before.
import { onOff } from '../onoff.mjs';
import { oneOrAll } from '../given.mjs';
export const BONES = {
  head: 'SKEL_HEAD', neck: 'SKEL_NECK_1', chest: 'SKEL_SPINE3', spine: 'SKEL_SPINE2', waist: 'SKEL_SPINE0', pelvis: 'SKEL_PELVIS',
  leftShoulder: 'SKEL_L_CLAVICLE', leftUpperArm: 'SKEL_L_UPPERARM', leftForearm: 'SKEL_L_FOREARM', leftHand: 'SKEL_L_HAND',
  rightShoulder: 'SKEL_R_CLAVICLE', rightUpperArm: 'SKEL_R_UPPERARM', rightForearm: 'SKEL_R_FOREARM', rightHand: 'SKEL_R_HAND',
  leftThigh: 'SKEL_L_THIGH', leftCalf: 'SKEL_L_CALF', leftFoot: 'SKEL_L_FOOT', rightThigh: 'SKEL_R_THIGH', rightCalf: 'SKEL_R_CALF', rightFoot: 'SKEL_R_FOOT',
};

export const api = [
  { name: 'Vehicle.handling', sig: 'vehicle.handling()  |  vehicle.handling({ mass, grip, speedCap, turnCap, brakeForce, handbrakeForce, brakeBias, steeringLock, tractionBias, lowSpeedTractionLoss, upshift, wheelMass, gearRatios, estimatedTopSpeed })  |  vehicle.resetHandling()', returns: '{ handling, units }  |  { before, after, refused, written?, state, reason? }', changes: 'vehicle',
    tags: ['physics', 'drift', 'slippery', 'heavy', 'light', 'top speed', 'limit speed', 'tune', 'grip', 'brakes', 'gears', 'steering', 'acceleration', 'handling', 'mass'],
    summary: 'Read or change how this one vehicle drives; others of its model keep theirs. Each value is read again a few frames later. mass kg; speedCap m/s (its real top speed: 8 means 29 km/h); turnCap rad/s; grip x (1 stock, 0.5 slides, 2 sticks; it works in every frame, but on a car that moves or has just been made the game reads 1 in between: the answer is then "partial" and says so; on one that stands still it can read as set); brakeForce, handbrakeForce, lowSpeedTractionLoss x; steeringLock rad; brakeBias (how much of the braking the front wheels do) and tractionBias 0..1; upshift is the rev fraction it shifts at; gearRatios [reverse, 1st, ...] (null leaves a gear). estimatedTopSpeed steers AI drivers and estimates only. Held until resetHandling(). For more power than stock use lower mass and higher gear ratios, or MODIFY_VEHICLE_TOP_SPEED.',
    example: 'const car = await spawn.vehicle("banshee"); const r = await car.handling({ grip: 0.45, mass: 900 }); await check("nothing refused", !r.refused.length); return r' },
  { name: 'Vehicle.tyres', sig: 'vehicle.tyres()', returns: '{ wheels: [{ radiusM, spinRadS, groundSpeedMs, loadN, driveShare, driven }] }', tags: ['wheelspin', 'slip', 'suspension load', 'airborne', 'telemetry', 'wheels', 'drivetrain'],
    summary: 'What each wheel is doing this frame: how fast it turns (groundSpeedMs above the car\'s speed is wheelspin), the load on it (0 is off the ground) and its share of the drive. Read only. vehicle.wheels() is for rims.',
    example: 'const car = (await me.vehicle()) ?? await spawn.vehicle("bogan"); const t = await car.tyres(); return { onGround: t.wheels.every(w => w.loadN > 0), slipMs: Math.max(...t.wheels.map(w => w.groundSpeedMs)) - await car.speed() / 3.6 }' },
  { name: 'Vehicle.pedals', sig: 'vehicle.pedals({ gas, brake, seconds = 1 })', returns: '{ speedBefore, speedAfter, speedTop, frames, framesTaken, state } (m/s)', changes: 'vehicle', tags: ['accelerate', 'throttle', 'brake', 'burnout', 'launch', 'drive', 'stop the car', 'floor it'],
    summary: 'Press the gas or the brake (0..1) for some seconds, through the game\'s own driver input, whoever is driving: no key presses. Returns when it is over with the speed before, after and at its highest. Gas and brake together hold a burnout. Someone must be at the wheel; gas starts the engine. "partial" means the gas was taken but nothing moved (held, stuck, blocked).',
    example: 'const car = await spawn.vehicle("banshee"); const go = await car.pedals({ gas: 1, seconds: 3 }); const stop = await car.pedals({ brake: 1, seconds: 2 }); return { go, stop }' },
  { name: 'Vehicle.plate', sig: 'vehicle.plate()  |  vehicle.plate("TEXT")', returns: '{ plate, state }', changes: 'vehicle', tags: ['licence plate', 'license plate', 'number plate', 'registration', 'text on car'],
    summary: 'Read the licence plate, or write 1 to 8 of A-Z, 0-9 and space on it. The game takes a plate only in the first second after the vehicle is made: call it right after spawn.vehicle. Later it fails and says so.',
    example: 'const car = await spawn.vehicle("banshee"); return await car.plate("AUTEUR")' },
  { name: 'Vehicle.sirenForTraffic', sig: 'vehicle.sirenForTraffic(on = true)', returns: '{ on, state }', changes: 'vehicle', tags: ['siren', 'emergency', 'traffic yields', 'pull over', 'right of way'],
    summary: 'Traffic ahead treats this vehicle as one with its siren on, without sound or lights. Read back from the vehicle\'s own record; vehicle.settings() says it at any time.', example: 'const car = (await me.vehicle()) ?? await spawn.vehicle("bogan"); return await car.sirenForTraffic()' },
  { name: 'Entity.field', sig: 'entity.field(name, value?)  |  world.field(name, value?)', returns: '{ name, about, value, before?, state }', changes: 'entity', tags: ['engine value', 'gearbox', 'gear', 'rpm', 'engine speed', 'sprint speed', 'run speed', 'snow', 'season', 'raw field', 'internal'],
    summary: 'Read or write an engine field by name, checked against this build\'s code. Vehicle: vehicle.gearbox.current_gear, .target_gear, .gear_count, .final_drive, vehicle.engine.speed / idle_speed / redline_speed (rad/s, x 9.549 = rpm), vehicle.top_speed_modifier, vehicle.siren.state. Ped: ped.locomotion.low_0..3 and high_0..3 (m/s; 3 is the sprint), ped.knock_off_vehicle. World: weather.snow_level (0..1; -0.01 gives it back), weather.season (0 winter .. 3 autumn), weather.season_part, weather.forced_type, weather.frozen. A write is raw. It is read again a few frames later: "partial" says that the game has set its own value again.',
    example: 'const car = (await me.vehicle()) ?? await spawn.vehicle("bogan"); const rpm = (await car.field("vehicle.engine.speed")).value * 9.549; return Math.round(rpm)' },
  { name: 'Ped.pose', sig: 'ped.pose({ bone: [x, y, z] deg | { rot, move, scale } })  |  ped.unpose(bone?)', returns: '{ set, refused, moved: { bone: metres }, state }', changes: 'ped', tags: ['bones', 'raise arm', 'turn head', 'lean', 'bend', 'gesture', 'look', 'big head', 'scale body part', 'skeleton', 'pose', 'posture'],
    summary: `Turn, move or scale bones on top of whatever the ped is playing, every frame until unpose(). rot is degrees about the bone's own axes, move metres (up to 1), scale 0.1 to 4 (a number or [x,y,z]). Names: ${Object.keys(BONES).join(', ')}, or any SKEL_ name. The bones below follow: turning an upper arm carries the hand. moved says how far each posed bone's end went, measured on the body (relative to the pelvis).`,
    example: 'const p = await spawn.ped("a_f_x_aa_activewear_casual_mixed_mid_00", { hold: true }); const r = await p.pose({ rightUpperArm: [0, -80, 0], head: { scale: 1.6 } }); await shot({ focus: p, distance: 2.5 }); await p.unpose(); return r' },
  { name: 'weapons.stats', sig: 'weapons.stats(weapon)  |  weapons.stats(weapon, { accuracy_spread, recoil_accuracy_max, recoil_error_time, recoil_recovery_rate })  |  weapons.resetStats(weapon?)', returns: '{ stats, before?, refused, state }', changes: 'weapon type', tags: ['recoil', 'accuracy', 'spread', 'no recoil', 'laser', 'gun', 'aim', 'bloom'],
    summary: 'Read or change a weapon type\'s aim numbers (0 to 100): accuracy_spread is how far bullets scatter, recoil_accuracy_max how wide the aim circle blooms, the other two how it recovers. They belong to the weapon type: every ped who holds one shoots with them until resetStats(weapon); resetStats() puts every weapon type back.',
    example: 'const r = await weapons.stats("pistol", { accuracy_spread: 0, recoil_accuracy_max: 0 }); return r' },
  { name: 'Ped.magazine', sig: 'ped.magazine()  |  ped.magazine(weapon, { rounds, total })', returns: '{ weapons: [{ weapon, name, magazineSize, rounds, total, inHand }], state }', changes: 'ped', tags: ['ammo', 'reload', 'bullets', 'rounds', 'empty gun', 'clip', 'magazine', 'which gun is in hand'],
    summary: 'The rounds in the magazine and in total for each weapon the ped has out, and which one is in the hand (inHand), from the game\'s ammo records; or set them for one (rounds no more than the magazine holds). A holstered weapon without an object is not listed.',
    example: 'await me.give("pistol"); return await me.magazine("pistol", { rounds: 1, total: 1 })' },
];

export function install({ op, call1, E, handleOf, sleep, round, GtaError, files, globals }) {
  const hex8 = n => '0x' + (n >>> 0).toString(16).toUpperCase().padStart(8, '0');
  const weaponKey = async weapon => {
    if (typeof weapon === 'number') return hex8(weapon);
    if (/^0x[0-9a-f]{1,8}$/i.test(String(weapon))) return String(weapon);
    const rec = weapon && typeof weapon === 'object' ? weapon : await E.resolve('weapon', weapon).catch(() => null);
    const id = rec && (rec.hash || rec.id);
    if (!id) throw new GtaError(`No weapon called "${weapon}". facts.weapons() lists them.`);
    return typeof id === 'number' ? hex8(id) : String(id);
  };
  const weaponName = h => { const w = files.weaponList().find(x => (x.hash >>> 0) === (Number(h) >>> 0)); return w ? w.name : null; };
  const field = async (entity, name, value) => {
    const on = { name, ...(entity ? { entity: await handleOf(entity) } : {}) };
    if (value === undefined) return await op('field', on);
    const r = await op('field', { ...on, value });
    // The addon reads in the frame it wrote in; many of these the game works out again in every frame.
    await sleep(120);
    const now = (await op('field', on)).value;
    return Math.abs(now - r.value) <= 1e-3 * Math.max(1, Math.abs(r.value)) ? r : { ...r, value: now, written: r.value, state: 'partial', reason: 'it was written, and the game has set its own value again since' };
  };
  const boneName = b => BONES[b] || (/^SKEL_|^MH_|^RB_|^IK_|^PH_|^FB_|^FACIAL_/i.test(b) ? b.toUpperCase() : null);
  // Where bones are in the pelvis's own frame, so that walking does not read as posing.
  const places = async (ped, names) => {
    const all = await ped.bones(['SKEL_PELVIS', ...names]).catch(() => null);
    const list = Array.isArray(all) ? all : all?.bones;
    if (!list) return null;
    const at = n => list.find(b => String(b.name).toUpperCase() === n)?.world || list.find(b => String(b.name).toUpperCase() === n)?.pos;
    const root = at('SKEL_PELVIS');
    return root ? Object.fromEntries(names.map(n => [n, at(n) ? at(n).map((v, i) => v - root[i]) : null])) : null;
  };
  // A bone turned about itself stays where it is; what shows the turn is the next bone down.
  const END = { SKEL_L_CLAVICLE: 'SKEL_L_UPPERARM', SKEL_L_UPPERARM: 'SKEL_L_FOREARM', SKEL_L_FOREARM: 'SKEL_L_HAND', SKEL_R_CLAVICLE: 'SKEL_R_UPPERARM', SKEL_R_UPPERARM: 'SKEL_R_FOREARM', SKEL_R_FOREARM: 'SKEL_R_HAND',
    SKEL_L_THIGH: 'SKEL_L_CALF', SKEL_L_CALF: 'SKEL_L_FOOT', SKEL_R_THIGH: 'SKEL_R_CALF', SKEL_R_CALF: 'SKEL_R_FOOT', SKEL_SPINE0: 'SKEL_SPINE3', SKEL_SPINE2: 'SKEL_SPINE3', SKEL_SPINE3: 'SKEL_NECK_1', SKEL_NECK_1: 'SKEL_HEAD' };

  return {
    globals: { weapons: {
      async stats(weapon, values) { return { weapon: String(weapon), ...await op('weapon.stats', { weapon: await weaponKey(weapon), ...(values ? { values } : {}) }) }; },
      async resetStats(...args) {
        const weapon = oneOrAll(args, 'weapons.resetStats', 'a weapon (facts.weapons() lists them)', GtaError);
        return await op('weapon.stats', { ...(weapon === undefined ? { all: true } : { weapon: await weaponKey(weapon) }), reset: true });
      },
    } },
    into: {
      Vehicle: {
        async handling(values) {
          const entity = await handleOf(this);
          if (!values) return await op('handling.get', { entity });
          // ViceHook takes any number for these two; outside this range they mean nothing.
          for (const [k, [least, most]] of Object.entries({ upshift: [0.05, 1], estimatedTopSpeed: [0.1, 1000] })) if (values[k] !== undefined && !(values[k] >= least && values[k] <= most)) throw new GtaError(`vehicle.handling: ${k} is ${least} to ${most}.`);
          const r = await op('handling.set', { entity, values });
          // The addon reads in the frame it wrote in. What stands some frames later is what counts.
          await sleep(120);
          const now = (await op('handling.get', { entity })).handling, at = k => { const n = /^gearRatios\[(\d+)\]$/.exec(k); return n ? now.gearRatios?.[n[1]] : now[k]; };
          const took = Object.keys(r.after).filter(k => !r.refused.includes(k)), after = Object.fromEntries(Object.keys(r.after).map(k => [k, at(k) ?? null]));
          const lost = took.filter(k => !(Math.abs(after[k] - r.after[k]) <= 1e-3 * Math.max(1, Math.abs(r.after[k]))));
          if (!lost.length) return { ...r, after };
          // ViceHook writes the grip after the scripts of every frame; the wheels use it, and the game puts 1 back before the next.
          const why = lost.map(k => (k === 'grip' ? 'grip is put on the wheels in every frame and the game sets it back to 1 after using it, so a script reads 1: how the car brakes and turns shows it' : `the game has set ${k} back to ${after[k]}`));
          return { ...r, after, written: Object.fromEntries(lost.map(k => [k, r.after[k]])), state: 'partial', reason: [r.reason, ...why].filter(Boolean).join('; ') };
        },
        async resetHandling() { return await op('handling.reset', { entity: await handleOf(this) }); },
        async tyres() { return await op('vehicle.wheels', { entity: await handleOf(this) }); },
        async pedals({ gas, brake, seconds = 1 } = {}) { if (gas > 0) await this.engine(true); return await op('vehicle.pedal', { entity: await handleOf(this), ...(gas !== undefined ? { gas } : {}), ...(brake !== undefined ? { brake } : {}), ms: seconds * 1000 }, { timeout: seconds * 1000 + 8000 }); },
        async plate(text) { return await op('vehicle.plate', { entity: await handleOf(this), ...(text !== undefined ? { text: String(text) } : {}) }); },
        async sirenForTraffic(on = true) { return await op('vehicle.sirenTraffic', { entity: await handleOf(this), on: onOff(on, 'vehicle.sirenForTraffic', GtaError) }); },
      },
      Entity: { async field(name, value) { return await field(this, name, value); } },
      world: { async field(name, value) { return await field(null, name, value); } },
      Ped: {
        async magazine(weapon, { rounds, total } = {}) {
          // A fresh gun holds one round more than its magazine, the one in the chamber; the game takes no more than the magazine.
          let over = false;
          if (weapon !== undefined && rounds !== undefined) {
            const key = Number(await weaponKey(weapon)) >>> 0, find = async () => (await op('ammo', { entity: await handleOf(this) })).weapons.find(w => (Number(w.weapon) >>> 0) === key);
            let has = await find();
            // Someone just given a gun has it before it is out, and only then has it a magazine.
            for (const until = Date.now() + 5000; !has && Date.now() < until && await call1('HAS_PED_GOT_WEAPON', this, key, 0, false); has = await find()) await sleep(100);
            if (has && rounds === has.magazineSize + 1) { rounds = has.magazineSize; over = true; }
          }
          const r = await op('ammo', { entity: await handleOf(this), ...(weapon !== undefined && rounds !== undefined ? { weapon: await weaponKey(weapon), rounds, total: total ?? rounds } : {}) });
          const list = r.weapons.map(w => ({ ...w, name: weaponName(w.weapon) }));
          const only = weapon !== undefined && rounds === undefined ? Number(await weaponKey(weapon)) >>> 0 : null;
          return { ...r, ...(over ? { note: 'the round in the chamber is not counted: the magazine is full' } : {}), weapons: only === null ? list : list.filter(w => (Number(w.weapon) >>> 0) === only) };
        },
        async pose(spec) {
          if (!spec || typeof spec !== 'object' || Array.isArray(spec)) throw new GtaError('ped.pose({ rightUpperArm: [0, -80, 0], head: { scale: 1.5 } }).');
          const bones = Object.entries(spec).map(([b, v]) => {
            const name = boneName(b);
            if (!name) throw new GtaError(`ped.pose: no bone "${b}". Names: ${Object.keys(BONES).join(', ')}, or a SKEL_ name.`);
            const s = Array.isArray(v) ? { rot: v } : v;
            const bad = Object.keys(s || {}).filter(k => !['rot', 'move', 'scale'].includes(k));
            if (!s || typeof s !== 'object' || bad.length) throw new GtaError(`ped.pose: ${b} takes [x, y, z] degrees or { rot, move, scale }${bad.length ? `, not ${bad.join(', ')}` : ''}.`);
            return { asked: b, bone: name, ...s };
          });
          const seen = [...new Set(bones.flatMap(b => [b.bone, END[b.bone]]).filter(Boolean))];
          const before = await places(this, seen);
          const r = await op('pose.bones', { entity: await handleOf(this), bones: bones.map(({ asked, ...b }) => b) });
          await sleep(120);
          const after = await places(this, seen);
          const gone = n => (before?.[n] && after?.[n] ? Math.hypot(...before[n].map((v, i) => v - after[n][i])) : 0);
          const moved = Object.fromEntries(bones.map(b => [b.asked, before && after ? round(Math.max(gone(b.bone), END[b.bone] ? gone(END[b.bone]) : 0), 3) : null]));
          return { ...r, moved, state: r.state === 'dispatched' && Object.values(moved).some(m => m > 0.01) ? 'verified' : r.state };
        },
        async unpose(...args) {
          const asked = oneOrAll(args, 'ped.unpose', `a bone (${Object.keys(BONES).join(', ')}, or a SKEL_ name)`, GtaError);
          const bone = asked === undefined ? null : typeof asked === 'number' ? asked : boneName(String(asked));
          if (asked !== undefined && !bone) throw new GtaError(`ped.unpose: no bone "${asked}". Names: ${Object.keys(BONES).join(', ')}, or a SKEL_ name.`);
          return await op('pose.clear', { entity: await handleOf(this), ...(bone ? { bone } : {}) });
        },
      },
    },
  };
}

export const checks = [
  { name: 'game: one car is made heavy and slippery, its twin is not, and both go back', in: ['game'], changes: true, code: `
      const a = await spawn.vehicle("banshee", { inside: false, keepPrevious: true }), b = await spawn.vehicle("banshee", { inside: false, keepPrevious: true });
      try {
        const stock = (await b.handling()).handling;
        const r = await a.handling({ mass: stock.mass * 2, grip: 0.5, speedCap: 12 }), solid = await a.handling({ mass: stock.mass * 2, speedCap: 12 });
        const twin = (await b.handling()).handling;
        const back = (await a.resetHandling()).handling;
        log(r, solid, twin.mass, back.mass);
        // Whether the grip can be read between frames depends on the car being at rest: the call says which it was, and the
        // check on braking shows that it works.
        return (r.after.grip === 0.5 ? r.state === "verified" : r.state === "partial" && r.written.grip === 0.5 && /grip/.test(r.reason)) && !("mass" in r.written) && solid.state === "verified" && Math.abs(r.after.mass - stock.mass * 2) < 1 && twin.mass === stock.mass && twin.grip === stock.grip && Math.abs(back.mass - stock.mass) < 1 && Math.abs(back.grip - stock.grip) < 0.01;
      } finally { await a.delete(); await b.delete(); }` },
  { name: 'game: a car at half grip rolls on when it brakes, seconds after it was set, its twin stops as ever, and given back it stops like the twin', in: ['game'], changes: true, timeoutS: 100, code: `
      await me.goto("Boone Speedway"); await sleep(3000);
      const at = await me.pos(), heading = await me.heading(), all = [], cars = {};
      // From the same place at the same speed: the metres until it stands, under a full brake.
      const metres = async car => {
        await car.setPos(at, { heading }); await me.enter(car); await car.engine(true); await sleep(900);
        await car.$.SET_VEHICLE_FORWARD_SPEED(18, false); await sleep(150);
        const from = await car.pos(), kmh = await car.speed(); await car.pedals({ brake: 1, seconds: 3 });
        const to = await car.pos(), m = Math.hypot(to[0] - from[0], to[1] - from[1]); await me.leave();
        // Off the line again: a car left standing there is run into by the next one, which then stops short.
        await car.setPos(car.parked, { heading }); return { kmh, m: Math.round(m * 100) / 100 };
      };
      try {
        const p = [at[0], at[1], at[2] + 0.5]; for (const k of ["changed", "twin"]) { all.push(cars[k] = await spawn.vehicle("banshee", { at: [p[0] + 12 * all.length + 12, p[1], p[2]], inside: false, keepPrevious: true })); cars[k].parked = await cars[k].pos(); }
        // Two cars of one model stop a metre or more apart, so each is held against itself. Now and then the brake takes hold some
        // 0.4 s late, which is 7 m: a delay only ever makes a way longer, so the shorter of two is what the tyres can do. At half
        // grip both have to be longer.
        const { changed, twin } = cars, best = async car => { const a = await metres(car), b = await metres(car); return a.m < b.m ? a : b; }, before = await best(changed), twinBefore = await best(twin);
        const set = await changed.handling({ grip: 0.5 }); let bad = ""; try { await changed.handling({ grip: 0 }); } catch (e) { bad = e.message; }
        await sleep(2000);
        const half = await metres(changed), other = await best(twin), again = await metres(changed);
        await changed.resetHandling(); const back = await best(changed);
        log({ set: [set.state, set.written, set.after, set.reason], bad, before, twinBefore, half, other, again, back });
        await expect("every run began at the same speed", [before, twinBefore, half, other, again, back].every(r => Math.abs(r.kmh - before.kmh) < 6));
        await expect("a grip of 0 is refused", /refused|out of range/.test(bad));
        await expect("at half grip it rolls at least a fifth further, both times: " + [half.m, again.m], [half, again].every(r => r.m > before.m * 1.2 && r.m > other.m * 1.2));
        await expect("the twin and the car given back each stop as they did before: " + [twinBefore.m, other.m, before.m, back.m], Math.abs(other.m - twinBefore.m) < twinBefore.m * 0.12 && Math.abs(back.m - before.m) < before.m * 0.12);
        return true;
      } finally { await me.leave().catch(() => {}); for (const c of all) await c.delete().catch(() => {}); }` },
  { name: 'game: the pedals drive and stop a car, and the speed cap holds', in: ['game'], changes: true, code: `
      const car = await spawn.vehicle("banshee");
      try {
        await sleep(500);
        await car.handling({ speedCap: 8 });
        const go = await car.pedals({ gas: 1, seconds: 3 });
        const t = await car.tyres();
        const stop = await car.pedals({ brake: 1, seconds: 1.5 });
        log(go, stop, t.wheels.length);
        return go.state === "verified" && go.speedTop > 4 && go.speedTop < 9.5 && t.wheels.length === 4 && t.wheels.some(w => w.driven) && stop.speedAfter < go.speedAfter;
      } finally { await me.leave().catch(() => {}); await car.delete(); }` },
  { name: 'game: a raised arm is measured on the body and comes back down', in: ['game'], changes: true, code: `
      const p = await spawn.ped("a_f_x_aa_activewear_casual_mixed_mid_00", { hold: true });
      try {
        const up = await p.pose({ rightUpperArm: [0, -80, 0] });
        await p.unpose();
        let bad = ""; try { await p.pose({ elbow: [1, 2, 3] }) } catch (e) { bad = e.message }
        log(up, bad);
        return up.state === "verified" && up.moved.rightUpperArm > 0.08 && /no bone "elbow"/.test(bad);
      } finally { await p.delete(); }` },
  { name: 'game: a lost bone or weapon puts nothing back, one that is named only itself', in: ['game'], changes: true, code: `
      const p = await spawn.ped("a_f_x_aa_activewear_casual_mixed_mid_00", { hold: true }), spread = async w => (await weapons.stats(w)).stats.accuracy_spread;
      const pair = []; for (const w of ["Klose K17", "AdB M350", "AdB FRA", "AdB PD-90"]) if (pair.length < 2 && Number.isFinite(await spread(w).catch(() => NaN))) pair.push(w);
      const was = [await spread(pair[0]), await spread(pair[1])], near = (a, b) => Math.abs(a - b) < 0.01;
      // How high each elbow is against its own shoulder, where the pose turns the arm: against the pelvis a lean of the
      // body counted as well. A standing person sways, so each height is the middle of twelve readings over a second.
      const once = async () => { const b = (await p.bones(["SKEL_R_UPPERARM", "SKEL_L_UPPERARM", "SKEL_R_FOREARM", "SKEL_L_FOREARM"])).bones ?? await p.bones(["SKEL_R_UPPERARM", "SKEL_L_UPPERARM", "SKEL_R_FOREARM", "SKEL_L_FOREARM"]), at = n => { const x = b.find(y => String(y.name).toUpperCase() === n); return x.world || x.pos; }; return [at("SKEL_R_FOREARM")[2] - at("SKEL_R_UPPERARM")[2], at("SKEL_L_FOREARM")[2] - at("SKEL_L_UPPERARM")[2]]; };
      const hand = async () => { await sleep(400); const l = []; for (let n = 0; n < 12; n++) { l.push(await once()); await sleep(80); } return [0, 1].map(k => l.map(x => x[k]).sort((a, b) => a - b).slice(5, 7).reduce((a, b) => a + b) / 2); };
      try {
        const down = await hand(); await p.pose({ rightUpperArm: [0, -80, 0], leftUpperArm: [0, -80, 0] }); await sleep(200); const up = await hand();
        await weapons.stats(pair[0], { accuracy_spread: was[0] + 5 }); await weapons.stats(pair[1], { accuracy_spread: was[1] + 5 });
        let refused = 0, lost; for (const f of [() => p.unpose(lost), () => p.unpose(null), () => p.unpose("elbow"), () => p.unpose("SKEL_NO_SUCH_BONE"), () => weapons.resetStats(lost), () => weapons.resetStats(null), () => weapons.resetStats("no such gun at all")]) try { await f(); } catch { refused++; }
        await sleep(200); const still = await hand(), kept = [await spread(pair[0]), await spread(pair[1])];
        await p.unpose("rightUpperArm"); await weapons.resetStats(pair[0]); await sleep(200); const one = await hand(), after = [await spread(pair[0]), await spread(pair[1])];
        log({ down, up, still, one, was, kept, after, refused });
        const moved = i => Math.abs(up[i] - down[i]) > 0.05;
        await expect("seven lost names are refused", refused === 7); await expect("both arms had moved and stayed", moved(0) && moved(1) && [0, 1].every(i => Math.abs(still[i] - up[i]) < 0.04));
        await expect("both weapons kept their number", near(kept[0], was[0] + 5) && near(kept[1], was[1] + 5));
        await expect("only the named arm went back", Math.abs(one[0] - down[0]) < 0.04 && Math.abs(one[1] - up[1]) < 0.04); await expect("only the named weapon went back", near(after[0], was[0]) && near(after[1], was[1] + 5)); return true;
      } finally { for (const w of pair) await weapons.resetStats(w); await p.unpose().catch(() => {}); await p.delete(); }` },
  { name: 'game: a gun is emptied to one round and its spread removed and restored', in: ['game'], changes: true, code: `
      await me.give("pistol");
      const m = await me.magazine();
      const w = m.weapons.find(x => x.rounds > 0) || m.weapons[0];
      const one = await me.magazine(w.weapon, { rounds: 1, total: w.total });
      const now = one.weapons.find(x => x.weapon === w.weapon);
      const s = await weapons.stats(w.weapon, { accuracy_spread: 0 });
      const back = await weapons.resetStats(w.weapon);
      await me.magazine(w.weapon, { rounds: w.rounds, total: w.total });
      log(w, now, s.before, s.stats, back.stats);
      return now.rounds === 1 && s.stats.accuracy_spread === 0 && Math.abs(back.stats.accuracy_spread - s.before.accuracy_spread) < 1e-4;` },
  { name: 'game: engine fields read and an unknown one is refused by name', in: ['game'], code: 'const s = await world.field("weather.season"); let bad = ""; try { await world.field("weather.nope") } catch (e) { bad = e.message } log(s, bad); return s.value >= 0 && s.value <= 3 && /no field of that name/.test(bad)' },
];
