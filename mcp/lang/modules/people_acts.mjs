// What people do with their body when told: raise their hands, cower, crouch, take cover, jump, climb, throw something,
// carry someone, wander about, walk a patrol. Orders of the game itself, each read back from the person who does it.
//
// The numbers of the orders (GET_SCRIPT_TASK_STATUS) and of the game's inner tasks (GET_IS_TASK_ACTIVE) were found by
// giving each order to someone and asking which number answers, on build 1794606036.
import { tidy } from '../check_tidy.mjs';
import { onOff } from '../onoff.mjs';
import { childCheck } from './condition.mjs';

const ORDER = { climb: 19, cower: 28, jump: 112, wanderIn: 248, wander: 252 };
const IN_COVER = 435;  // at the cover, crouched or standing against it

// The postures of someone held up (_TASK_INTIMIDATED_2's third argument), as seen in the game. Of 0 to 9 these are the
// ones that say something different; 2, 4 and 9 are fainter forms of "standing", 0 and 8 of the next two.
const HELD_UP = { standing: 7, kneeling: 1, sitting: 6, crouching: 5 };
const HELD_UP_WORDS = { stand: 'standing', up: 'standing', knees: 'kneeling', 'on their knees': 'kneeling', 'on the knees': 'kneeling', kneel: 'kneeling', sit: 'sitting', 'on the ground': 'sitting', down: 'crouching', bent: 'crouching', huddled: 'crouching' };

// The raised hands of someone being arrested, laid over the first two of these: the game's own hold-up keeps the hands low.
const HANDS_UP = ['gameplay@locomotion@male_type@arrest@handsup@unarmed@normal', 'loop'];

// How one person carries another: the game's settings (its carrydata.zmt), by the state of the one who is carried. With a
// wrong one someone awake dies of being lifted and someone unconscious of being let go, also with the one the game itself
// calls the best. These were tried on all three, with every way of putting down. Someone unconscious in the arms is let go
// by this language and not by the game, which has no setting for that.
const CARRY = {
  shoulder: { awake: 0x6A6466BF, out: 0xD1AC017E, dead: 0x512CE4D6 },
  arms: { awake: 0x6F63975C, out: 0x5C9B0542, dead: 0x5C9B0542 },
  back: { awake: 0x45193DDF },
};
const IN_TRUNK = 0xD1AC017E;  // the kidnapping mission's, for all three
// What the one who carries does meanwhile: up from the knees with the weight, and down to lay them there.
const LIFT = ['gameplay@interaction_ped@carry@dead@pickup_body', 'pickup_ped1'], LAY = ['gameplay@interaction_ped@carry@dead@drop_body', 'drop_ped1'];
const CARRY_WORDS = { 'over the shoulder': 'shoulder', fireman: 'shoulder', 'in the arms': 'arms', bridal: 'arms', 'in front': 'arms', piggyback: 'back', 'on the back': 'back' };
const PUT_DOWN = { gently: 1, drop: 0, throw: 2 };
const CARRIED = 5, IN_VEHICLE = 7;  // GET_CARRIABLE_ENTITY_STATE

export const api = [
  { name: 'Ped.handsUp', sig: 'ped.handsUp({ pose = "standing" | "kneeling" | "sitting" | "crouching", facing = me, seconds } = {})', returns: '{ handsUp, pose, state, reason? }', changes: 'the ped\'s task', subject: ['ped', 'player'], required: ['state'],
    tags: ['hands up', 'raise hands', 'surrender', 'hold up', 'hold-up', 'robbery', 'hostage', 'on your knees', 'kneel', 'give up', 'threatened', 'at gunpoint', 'arrest'],
    summary: 'Someone gives up: hands raised at the shoulders, turned to whoever holds them up, frightened, until ped.stop() or for { seconds }. Standing or on the knees with the hands up, sitting on the ground, or bent double ("crouching"). Works on the player and on a group. Read back from the game and from where the hands are.',
    example: 'const p = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00"); return await p.handsUp({ pose: "kneeling" })' },
  { name: 'Ped.cower', sig: 'ped.cower({ from = me, seconds } = {})', returns: '{ cowering, state, reason? }', changes: 'the ped\'s task', subject: ['ped', 'player'], required: ['state'],
    tags: ['cower', 'scared', 'duck down', 'hide in fear', 'frightened', 'shake with fear', 'shield the head', 'crouch in fear', 'terrified'],
    summary: 'Someone ducks down in fear of someone or something and stays like that, until ped.stop() or for { seconds }. For hands in the air ped.handsUp, for hiding behind something ped.takeCover, for running away ped.flee.',
    example: 'const p = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00"); return await p.cower()' },
  { name: 'Ped.crouch', sig: 'ped.crouch(on = true)', returns: '{ crouching, headM, orders?, state, reason? }', changes: 'how the ped moves', subject: ['ped', 'player'], required: ['state'],
    tags: ['crouch', 'crouch walk', 'duck', 'low', 'sneak', 'bend down', 'stand up', 'crouched'],
    summary: 'Someone stands and walks crouched from now on (ped.goTo keeps them low), until ped.crouch(false). headM is how high the head is above the feet. Walking upright but quietly is ped.walkStyle("sneaking").',
    example: 'const p = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00"); return await p.crouch()' },
  { name: 'Ped.takeCover', sig: 'ped.takeCover({ from = me, behind, radius = 15, pace = "run", seconds = 0, wait = 12 } = {})', returns: '{ inCover, at, behind: Entity | "the surroundings", distanceM, tries, state, reason? }', changes: 'the ped\'s task', subject: ['ped'], required: ['state'],
    tags: ['take cover', 'cover', 'hide behind', 'behind the car', 'behind a wall', 'shelter', 'get down behind', 'shootout', 'gunfight', 'stay in cover'],
    summary: 'Someone runs to something solid between them and a threat (from: a person, a place, [x, y, z]) and stays behind it, until ped.stop() or for { seconds }. behind: this car, wall or thing; without it the nearest cover within radius is found: cars, walls, crates. Waits up to { wait } seconds until they are in it. world.cover lists the places without sending anyone.',
    example: 'const p = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00"); return await p.takeCover({ from: me })' },
  { name: 'world.cover', sig: 'world.cover(where = me, { from, radius = 15, max = 6 } = {})', returns: '{ spots: [{ at, distanceM, behind: Entity | "the surroundings", high, straight }], state }', required: ['spots', 'state'],
    tags: ['cover points', 'where to hide', 'hiding place', 'cover from fire', 'shelter', 'out of sight', 'ambush'],
    summary: 'The places near someone where a crouching person is hidden from a threat (from), nearest first, measured with rays in the world as it is now. high: a standing person is hidden too. straight: nothing in the way there. Moves nobody; ped.takeCover sends someone.',
    example: 'const [x, y, z] = await me.pos(); return await world.cover(me, { from: [x + 20, y, z] })' },
  { name: 'Ped.jump', sig: 'ped.jump({ toward } = {})', returns: '{ jumped, distanceM, state, reason? }', changes: 'the ped\'s task', subject: ['ped', 'player'], required: ['state'],
    tags: ['jump', 'leap', 'hop', 'jump over', 'jump up'],
    summary: 'One jump. The player jumps on the spot; anyone else takes a few steps first, since people in the game only jump from a run: forward, or toward a place. For a jump of any height entity.push({ up }).',
    example: 'const p = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00"); return await p.jump()' },
  { name: 'Ped.climb', sig: 'ped.climb({ over: place } = {})', returns: '{ climbed, upM, state, reason? }', changes: 'the ped\'s task', subject: ['ped', 'player'], required: ['state'],
    tags: ['climb', 'climb over', 'climb the fence', 'vault', 'climb on the car', 'get on top', 'climb the wall', 'scale'],
    summary: 'Someone climbs what is right in front of them (over: go to this car, wall or place first): a fence, a wall up to about 2.5 m, the bonnet of a car. upM is how much higher they are afterwards; over a fence they come down on the other side.',
    example: 'const [x, y, z] = await me.pos(); const car = await spawn.vehicle("emperor", { inside: false, at: [x + 8, y, z] }); const p = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00", { at: [x + 4, y, z] }); return await p.climb({ over: car })' },
  { name: 'Ped.throw', sig: 'ped.throw(what, at, { seconds = 4 } = {})', returns: '{ thrown, what, state, reason? }', changes: 'throws a weapon', subject: ['ped'], required: ['state'],
    tags: ['throw', 'grenade', 'molotov', 'throw a grenade', 'throw a ball', 'toss', 'lob', 'petrol bomb', 'hurl', 'cocktail', 'sticky bomb', 'football'],
    summary: 'Someone throws a throwable at a person, a thing or a place: "grenade", "molotov", "sticky bomb", "flash grenade", "football", "basketball", or any throwable weapon by name. They get one if they have none. A grenade goes off about four seconds later and hurts everyone near, the thrower too. A thing that is no weapon: entity.push.',
    example: 'const [x, y, z] = await me.pos(); const p = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00"); return await p.throw("molotov", [x + 20, y, z])' },
  { name: 'Ped.carry', sig: 'ped.carry(who, { how = "shoulder" | "arms" | "back", walk = true, lift = true } = {})  |  ped.putDown({ how = "gently" | "drop" | "throw", into: vehicle } = {})', returns: 'carry: { carrying, how, state, reason? }; putDown: { carrying: null, who, alive, at | into, state, reason? }', changes: 'both people', subject: ['ped', 'player'], required: ['state'],
    tags: ['carry', 'carry a body', 'carry someone', 'lift', 'pick up a person', 'over the shoulder', 'piggyback', 'drag the body', 'put down', 'drop the body', 'throw the body', 'in the trunk', 'hide the body', 'kidnap', 'fireman\'s carry', 'rescue'],
    summary: 'Someone lifts a person, awake, unconscious (ped.knockOut) or dead, over the shoulder, in the arms or on the back, and can walk off with them (ped.goTo). walk: go over to them first; lift: false has them up at once, without the kneeling down and rising. On the back is for people who are awake. putDown lays them down, lets them fall or throws them; into: a vehicle\'s trunk. The living stay alive: awake they get up again, unconscious they stay so. Works for the player as the one who carries. Animals only when they are dead. A thing in the hand is ped.hand.',
    example: 'const g = await spawn.peds("a_m_x_aa_activewear_casual_mixed_mid_00", 2, { spacing: 2 }); const [a, b] = g.members; await b.knockOut(); const r = await a.carry(b); await a.putDown(); return r' },
  { name: 'Vehicle.trunk', sig: 'vehicle.trunk(who)  |  vehicle.trunk()  |  vehicle.trunk(null)', returns: '{ who: [Entity], state, reason? }', changes: 'who lies in the trunk', subject: ['vehicle'], required: ['state'],
    tags: ['trunk', 'boot', 'put in the trunk', 'body in the trunk', 'hide in the trunk', 'lock in the trunk', 'kidnap', 'out of the trunk', 'truck bed'],
    summary: 'Puts a person, alive or dead, curled up in the trunk (the bed of a pickup), as the game does; they ride along. With nothing: who is in there. null: everyone out, behind the car. The lid is vehicle.doors({ open: "trunk" }). vehicle.put(who, "trunk") does the same.',
    example: 'const car = await spawn.vehicle("emperor", { inside: false }); const p = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00"); await p.knockOut(); const r = await car.trunk(p); await car.doors({ open: "trunk" }); return r' },
  { name: 'Ped.wander', sig: 'ped.wander({ around: true | place, radius = 15 } = {})', returns: '{ wandering, movedM, state, reason? }', changes: 'the ped\'s task', subject: ['ped'], required: ['state'],
    tags: ['wander', 'walk around', 'stroll', 'walk about', 'roam', 'pedestrian', 'go on with their life', 'guard an area', 'loiter', 'mill around'],
    summary: 'Someone strolls about by themselves until ped.stop(): along the pavements like any passer-by, or (around: a place or true for where they are) within radius of a point, stopping now and then. A fixed round is ped.patrol.',
    example: 'const p = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00"); return await p.wander({ around: true, radius: 8 })' },
  { name: 'Ped.patrol', sig: 'ped.patrol(points, { pace = "walk" | "jog" | "run", pauseS = 2, loop = true } = {})', returns: '{ patrolling, points, state, reason? }', changes: 'the ped\'s task', subject: ['ped'], required: ['state'],
    tags: ['patrol', 'guard', 'walk a round', 'back and forth', 'sentry', 'walk between', 'pace up and down', 'route on foot', 'keep watch'],
    summary: 'Someone walks from point to point, waits a moment at each and starts over, until ped.stop(). One point: between where they are and there. Two to seven points (places, entities, [x, y, z]). The round is kept by the game itself and goes on when the script has ended.',
    example: 'const p = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00"); const [x, y, z] = await p.pos(); return await p.patrol([[x + 6, y, z]])' },
];

const PACE = { walk: 1, jog: 2, run: 3, sprint: 3 };
const ON_FOOT = 0x00104083;  // TASK_GO_TO_COORD_ANY_MEANS, as the game's scripts and ped.goTo give it
const f32 = v => { const b = Buffer.alloc(4); b.writeFloatLE(v); return BigInt(b.readUInt32LE()); };
const cell = (low, high = 0n) => '0x' + ((BigInt(high) << 32n) | BigInt(low)).toString(16);

export function install(ctx) {
  const { op, calls, call1, handleOf, GtaError, globals, me, sleep, round, point, until, entity, Entity, Ped, Vehicle } = ctx;
  const word = (table, words, v, what) => {
    const s = String(v).toLowerCase().trim(), k = table[s] !== undefined ? s : words?.[s];
    if (!k) throw new GtaError(`${what} "${v}": ${Object.keys(table).join(', ')}.`);
    return k;
  };
  const isMe = async ped => !!await ped.isPlayer?.(), isChild = childCheck(ctx);
  const secs = (s, what) => { if (s !== undefined && !(s > 0 && s <= 3600)) throw new GtaError(`${what}: seconds is more than 0, at most 3600; nothing means until ped.stop().`); return s; };
  const status = async (ped, n) => Number(await call1('GET_SCRIPT_TASK_STATUS', ped, n, true));
  const active = async (ped, n) => { const s = await status(ped, n); return s === 0 || s === 1; };
  const head = async ped => { const b = (await ped.bones(['SKEL_Head', 'SKEL_L_Foot', 'SKEL_R_Foot', 'SKEL_L_Hand', 'SKEL_R_Hand']).catch(() => null))?.bones ?? []; return b.length === 5 ? { head: b[0].pos[2], feet: Math.min(b[1].pos[2], b[2].pos[2]), hands: Math.min(b[3].pos[2], b[4].pos[2]) } : null; };
  // Someone who acts must be free to move and not be drawn away by what happens around them (a shot, a body, a fire).
  const free = async ped => {
    if (await isMe(ped)) return;
    if (await call1('_IS_ENTITY_FROZEN', ped)) await ped.freeze(false);
    await globals.game.stopJob(`follow:${await handleOf(ped)}`).catch(() => {});
    await calls([{ name: 'SET_BLOCKING_OF_NON_TEMPORARY_EVENTS', args: [ped, true] }, { name: 'SET_PED_KEEP_TASK', args: [ped, true] }]);
  };
  const endLater = async (ped, seconds) => {
    const name = 'acting-' + String(await handleOf(ped)).slice(-8);
    await globals.game.stopJob(name).catch(() => {});
    if (seconds) await globals.game.every(500, [['DOES_ENTITY_EXIST', ped]], { for: Math.round(seconds * 1000), name, onStop: [['CLEAR_PED_TASKS', ped, true, true]] });
  };
  const alive = async (ped, what) => { if (await call1('IS_ENTITY_DEAD', ped)) throw new GtaError(`${what}: they are ${await call1('DOES_ENTITY_EXIST', ped) ? 'dead' : 'gone'}.`); };

  const handsUp = async (ped, { pose = 'standing', facing = me, seconds } = {}) => {
    const how = word(HELD_UP, HELD_UP_WORDS, pose, 'ped.handsUp: pose');
    secs(seconds, 'ped.handsUp'); await alive(ped, 'ped.handsUp'); await free(ped);
    const who = facing && (await handleOf(facing)) !== (await handleOf(ped)) ? facing : null, raised = ['standing', 'kneeling'].includes(how);
    if (!raised) await globals.anim.stop(ped, ...HANDS_UP).catch(() => {});  // of an earlier pose
    await call1('_TASK_INTIMIDATED_2', ped, who, HELD_UP[how], false, false, false, false, false);
    await endLater(ped, seconds);
    let on = false, up = false, arms = null;
    for (let i = 0; i < 30 && !(on && up); i++) {
      await sleep(150);
      on = !!await call1('_IS_PED_INTIMIDATED', ped);
      // Standing and kneeling they raise their arms as well, once the game has them held up.
      if (on && arms === null) arms = raised ? await globals.anim.layer(ped, ...HANDS_UP, { layer: 'arms', loop: true, blendIn: 0.35, blendOut: 0.35 }).then(r => r.playing !== false, () => false) : false;
      const b = await head(ped);
      up = !!b && (how === 'standing' || b.head - b.feet < 1.35) && (!arms || b.head - b.hands < 0.45);
    }
    return { handsUp: on, pose: how, ...(seconds ? { seconds } : {}), state: on && up ? 'verified' : 'partial', ...(on ? (up ? {} : { reason: 'the game has them held up, and the posture is not reached yet' }) : { reason: 'the game does not hold them up (in a vehicle, or busy with something that cannot be broken off?)' }) };
  };
  const cower = async (ped, { from = me, seconds } = {}) => {
    secs(seconds, 'ped.cower'); await alive(ped, 'ped.cower'); await free(ped);
    const who = from && (await handleOf(from).catch(() => null)) !== (await handleOf(ped)) ? from : null;
    await call1('TASK_COWER', ped, -1, who instanceof Entity ? who : null, 0);
    await endLater(ped, seconds);
    let on = false, low = false;
    for (let i = 0; i < 25 && !(on && low); i++) { await sleep(150); on = await active(ped, ORDER.cower); const b = await head(ped); low = !!b && b.head - b.feet < 1.4; }
    return { cowering: on && low, ...(seconds ? { seconds } : {}), state: on && low ? 'verified' : on ? 'partial' : 'failed', ...(on && low ? {} : { reason: on ? 'they were told, and are not down yet' : 'the order was not taken (in a vehicle?)' }) };
  };
  const crouch = async (ped, asked = true) => {
    const on = onOff(asked, 'ped.crouch', GtaError);
    await alive(ped, 'ped.crouch');
    if (!(await isMe(ped)) && await call1('_IS_ENTITY_FROZEN', ped)) await ped.freeze(false);
    await call1('TASK_SET_CROUCH_MOVEMENT', ped, on ? 1 : 0, false);
    // Past the limit it is known; read on until the head is at rest, so headM says how low they really are.
    let h = null, ok = false;
    // The game drops the order now and then (1 of 40 people, who took it when it was given again); those who take it are down
    // within 2.5 seconds. So it is given again after every 3.5 seconds without, three times in all.
    let orders = 1;
    for (let i = 0, last, since = Date.now(); i < 90; i++) { if (!ok && orders < 3 && Date.now() - since > 3500) { await call1('TASK_SET_CROUCH_MOVEMENT', ped, on ? 1 : 0, false); orders++; since = Date.now(); } await sleep(120); const b = await head(ped); last = h; h = b && b.head - b.feet; ok = h !== null && (on ? h < 1.35 : h > 1.4); if (ok && last !== null && Math.abs(h - last) < 0.015) break; }
    return { crouching: ok ? !!on : !on, headM: h === null ? null : round(h, 2), ...(orders > 1 ? { orders } : {}), state: ok ? 'verified' : 'partial', ...(ok ? {} : { reason: `their head is ${h === null ? 'not readable' : round(h, 2) + ' m above the feet'}` }) };
  };

  const spotsNear = async (at, threat, { radius = 15, max = 6, ignore } = {}) => {
    const r = await op('world.cover', { at, threat, radius, max, ...(ignore ? { ignore: await handleOf(ignore) } : {}) }, { timeout: 10000 });
    const spots = await Promise.all(r.spots.map(async s => ({ at: s.at.map(v => round(v, 2)), distanceM: s.distanceM, behind: s.entity ? await entity(s.entity) : 'the surroundings', high: s.high, straight: s.straight })));
    return { spots, state: r.state ?? 'verified', ...(r.warnings?.length ? { warnings: r.warnings } : {}) };
  };
  const inCover = async ped => !!await call1('GET_IS_TASK_ACTIVE', ped, IN_COVER);
  // TASK_ENTER_COVER takes its record by value, sixteen cells; the fields were read from the game's own scripts.
  const enterCover = async (ped, at, threat, speed, ms) => await call1('TASK_ENTER_COVER', ...String(await handleOf(ped)).split(':'), '0x0', '0x0', '0x0', '0x0',
    cell(0, 1), cell(BigInt(ms) & 0xFFFFFFFFn, 0x0101), cell(f32(0.5), f32(speed)), cell(f32(2.5)), cell(f32(threat[0]), f32(threat[1])), cell(f32(threat[2])), cell(f32(at[0]), f32(at[1])), cell(f32(at[2])), cell(0, 0x00010101), '0x0');
  const takeCover = async (ped, { from = me, behind, radius = 15, pace = 'run', seconds = 0, wait = 12 } = {}) => {
    if (await isMe(ped)) return { inCover: false, state: 'unsupported', reason: 'the player takes cover with the button: me.press("cover")' };
    if (!PACE[pace]) throw new GtaError(`ped.takeCover: pace "${pace}": walk, jog or run.`);
    await alive(ped, 'ped.takeCover');
    const threat = await point(from), pos = await ped.pos();
    let list;
    if (behind !== undefined) {
      // Its far side, seen from the threat: the cover nearest to a point behind it, on it if it is a thing.
      const mid = await point(behind), d = [mid[0] - threat[0], mid[1] - threat[1]], len = Math.hypot(...d) || 1, want = behind instanceof Entity ? await handleOf(behind) : null;
      const near = [mid[0] + d[0] / len * 1.6, mid[1] + d[1] / len * 1.6, mid[2] + 0.5], found = await spotsNear(near, threat, { radius: 6, max: 16, ignore: ped });
      list = want ? found.spots.filter(s => s.behind !== 'the surroundings' && s.behind.handle === want) : found.spots;
      if (!list.length) return { inCover: false, at: null, behind: null, tries: 0, state: 'failed', reason: 'nothing there hides a crouching person from that side (too low, too narrow, or no room behind it). world.cover lists what does' };
    } else {
      list = (await spotsNear(pos, threat, { radius, max: 6, ignore: ped })).spots;
      if (!list.length) return { inCover: false, at: null, behind: null, tries: 0, state: 'failed', reason: `no cover from there within ${radius} m: a larger radius, or behind: a car or a wall` };
    }
    await free(ped);
    let tries = 0;
    const some = list.slice(0, 3);
    for (const s of some) {
      tries++;
      await enterCover(ped, s.at, threat, PACE[pace], seconds ? Math.round(seconds * 1000) : -1);
      const way = Math.hypot(...s.at.map((v, i) => v - pos[i])), limit = (tries === some.length ? wait : Math.max(4, Math.min(wait, 3.5 + way / (PACE[pace] * 1.3)))) * 1000;  // the last one gets all the time there is
      if (await until(async () => await inCover(ped), { timeout: limit, every: 200, soft: true })) {
        const at = await ped.pos();
        return { inCover: true, at: at.map(v => round(v, 2)), behind: s.behind, distanceM: round(Math.hypot(at[0] - s.at[0], at[1] - s.at[1]), 2), tries, state: 'verified' };
      }
    }
    return { inCover: false, at: list[0].at, behind: list[0].behind, tries, state: 'partial', reason: 'they were sent, and are not in cover: no way there on foot, or it needs longer (wait)' };
  };

  const jump = async (ped, { toward } = {}) => {
    await alive(ped, 'ped.jump');
    const from = await ped.pos(), jumping = async () => !!await call1('IS_PED_JUMPING', ped);
    let seen = false;
    if (await isMe(ped)) {
      if (toward !== undefined) await me.face(toward);
      await me.press('jump');
      for (let i = 0; i < 25 && !seen; i++) { seen = await jumping(); if (!seen) await sleep(40); }
    } else {
      await free(ped);
      const h = await ped.heading() * Math.PI / 180, to = toward !== undefined ? await point(toward) : [from[0] - Math.sin(h) * 14, from[1] + Math.cos(h) * 14, from[2]];
      const d = [to[0] - from[0], to[1] - from[1]], len = Math.hypot(...d) || 1, ahead = [from[0] + d[0] / len * Math.max(len, 12), from[1] + d[1] / len * Math.max(len, 12), from[2]];
      await call1('TASK_GO_TO_COORD_ANY_MEANS', ped, ahead, 3, 'none', false, ON_FOOT, -1);
      // In stride: more than a jog. From a standstill the order does nothing.
      await until(async () => Number(await call1('GET_ENTITY_SPEED', ped)) > 3, { timeout: 3500, every: 60, soft: true });
      await call1('TASK_JUMP', ped, true);
      for (let i = 0; i < 25 && !seen; i++) { seen = await jumping(); if (!seen) await sleep(40); }
      await until(async () => !(await jumping()), { timeout: 2500, every: 80, soft: true });
      await call1('TASK_STAND_STILL', ped, 1500);
    }
    const at = await ped.pos();
    return { jumped: seen, distanceM: round(Math.hypot(at[0] - from[0], at[1] - from[1]), 1), state: seen ? 'verified' : 'failed', ...(seen ? {} : { reason: 'they did not jump: something in the way, in a vehicle, or held?' }) };
  };
  const climb = async (ped, { over } = {}) => {
    await alive(ped, 'ped.climb');
    await free(ped);
    const reach = async () => {
      const to = await point(over);
      if (await isMe(ped)) await me.face(over);
      else {
        await call1('TASK_GO_TO_COORD_ANY_MEANS', ped, to, 1, 'none', false, ON_FOOT, -1);
        // Until they are against it: no more ground gained.
        let last = await ped.pos(), still = 0;
        for (let i = 0; i < 45 && still < 3; i++) { await sleep(200); const p = await ped.pos(); still = i > 4 && Math.hypot(p[0] - last[0], p[1] - last[1]) < 0.05 ? still + 1 : 0; last = p; }
        await call1('CLEAR_PED_TASKS', ped, true, false);
        await call1('TASK_TURN_PED_TO_FACE_COORD', ped, to, 0);
        await sleep(700);
      }
    };
    let climbing = false, from, top;
    // Where they come to stand the game may find no edge (a wheel arch, a corner): then they step up to it once more.
    for (let turn = 0; turn < (over === undefined ? 1 : 3) && !climbing; turn++) {
      if (over !== undefined) await reach();
      from = await ped.pos(); top = from[2];
      await call1('TASK_CLIMB', ped, true);
      for (let i = 0; i < 50; i++) {
        await sleep(100);
        const [c, v, p] = await Promise.all([call1('IS_PED_CLIMBING', ped), call1('IS_PED_VAULTING', ped), ped.pos()]);
        climbing ||= !!c || !!v; top = Math.max(top, p[2]);
        if (climbing ? !c && !v && i > 3 : i > 14) break;
      }
    }
    await sleep(300);
    const to = await ped.pos(), up = round(to[2] - from[2], 2), moved = Math.hypot(to[0] - from[0], to[1] - from[1]), ok = climbing && (top - from[2] > 0.3 || moved > 0.8);
    return { climbed: ok, upM: up, topM: round(top - from[2], 2), state: ok ? 'verified' : 'failed', ...(ok ? {} : { reason: 'nothing right in front of them that can be climbed: turn them to it (ped.face), or over: the thing' }) };
  };

  const throwIt = async (ped, what, at, { seconds = 4 } = {}) => {
    if (what === undefined || at === undefined) throw new GtaError('ped.throw(what, at): what ("grenade", "molotov", "football") and where to.');
    if (await isMe(ped)) return { thrown: false, state: 'unsupported', reason: 'the player throws with the buttons: me.give("Frag Grenade"), me.aim(at), then me.press("attack")' };
    await alive(ped, 'ped.throw');
    const name = { grenade: 'Frag Grenade', 'hand grenade': 'Frag Grenade', frag: 'Frag Grenade', 'molotov cocktail': 'Molotov', 'petrol bomb': 'Molotov', 'fire bomb': 'Molotov', flashbang: 'Flash Grenade', 'stun grenade': 'Flash Grenade', c4: 'Sticky Bomb', bomb: 'Sticky Bomb', ball: 'Basketball' }[String(what).toLowerCase().trim()] ?? what;
    await free(ped);
    const g = await ped.give(name);
    if (!Number(await call1('_IS_WEAPON_THROWABLE', Number(g.hash)))) return { thrown: false, what: g.weapon ?? name, state: 'unsupported', reason: `${g.weapon ?? name} is not a throwable weapon. Throwables: Frag Grenade, Molotov, Sticky Bomb, Flash Grenade, Basketball, Football, Mini Football, Volleyball` };
    // In the hand first: told a moment too early they only aim.
    await sleep(700);
    const from = await ped.pos(), to = at instanceof Entity ? null : await point(at), inAir = async () => !!await call1('IS_PROJECTILE_TYPE_WITHIN_DISTANCE', from, Number(g.hash) | 0, 60, false);
    const before = await inAir();  // one that lies there already hides the next one
    // 0x00: 1 fires, 0 aims. Told to fire with a throwable in the hand, someone throws it.
    await call1('TASK_SHOOT_WITH_WEAPON', ped, { size: 0x80, struct: { 0x00: ['i32', 1], ...(to ? { 0x30: ['vector3', to] } : { 0x04: ['entity', at] }), 0x40: ['i32', Math.round(seconds * 1000)], 0x50: ['float', 1], 0x5C: ['i32', 1] } });
    const gone = before ? null : await until(inAir, { timeout: seconds * 1000 + 1500, every: 60, soft: true });
    if (before) await sleep(1800);
    await call1('CLEAR_PED_TASKS', ped, true, false);  // one throw
    return { thrown: before ? null : !!gone, what: g.weapon ?? name, state: gone ? 'verified' : before ? 'dispatched' : 'failed', ...(gone ? {} : { reason: before ? 'they were told to throw; another one lies within 60 m, so this one cannot be told from it' : `it was not thrown within ${seconds} s: too near, out of sight, or in a vehicle?` }) };
  };

  const stateOf = async who => Number(await call1('GET_CARRIABLE_ENTITY_STATE', who));
  const carriedBy = async who => { const w = await call1('_GET_CHARACTER_CARRYING_PED', who); return w?.handle ?? null; };
  const load = async (who, cfg) => {
    await call1('_REQUEST_CARRIABLE_CONFIG', cfg, who);
    return !!await until(async () => await call1('_HAS_REQUESTED_CARRIABLE_CONFIG_LOADED', cfg, who), { timeout: 4000, every: 80, soft: true });
  };
  const human = async who => !!await call1('IS_PED_HUMAN', who);
  const conditionOf = async who => { const [dead, out] = await calls([{ name: 'IS_ENTITY_DEAD', args: [who] }, { name: 'WAS_PED_KNOCKED_OUT', args: [who] }]); return dead ? 'dead' : out ? 'out' : 'awake'; };
  const healthOf = async who => Number(await call1('GET_ENTITY_HEALTH', who));
  // Being knocked out again leaves them with 10; what they had comes back.
  const heal = async (who, health) => { if (health > 0 && !await call1('IS_ENTITY_DEAD', who) && await healthOf(who) < health - 1) await call1('SET_ENTITY_HEALTH', who, Math.round(health), 0); };
  // Out of the game's hands before it can end the carrying itself, and unconscious again in the same frame.
  const letGo = async (who, was) => await calls([
    ...(was === 'dead' ? [] : [{ name: 'CLEAR_PED_TASKS_IMMEDIATELY', args: [who, false, true] }]), { name: 'DETACH_CARRIABLE_ENTITY', args: [who, false, false] },
    ...(was === 'out' ? [{ name: 'TASK_KNOCKED_OUT', args: [who, -1, true] }] : []),
  ]);
  const LIVING_ANIMAL = 'the game carries animals only when they are dead, and a living one would die of being lifted. entity.attachTo keeps a living one with someone';
  const carrying = new Map();  // who carries whom and how, as told by this language
  const carry = async (ped, who, { how = 'shoulder', walk = true, lift = true } = {}) => {
    if (!(who instanceof Ped)) throw new GtaError('ped.carry(who): a person or an animal. A thing goes in the hand with ped.hand.');
    if (await handleOf(who) === await handleOf(ped)) throw new GtaError('ped.carry: someone cannot carry themselves.');
    const kind = word(CARRY, CARRY_WORDS, how, 'ped.carry: how');
    if (await isMe(who)) return { carrying: null, state: 'unsupported', reason: 'the player cannot be carried' };
    await alive(ped, 'ped.carry');
    const was = await conditionOf(who), person = await human(who), mine = await handleOf(ped);
    if (await stateOf(who) === CARRIED && await carriedBy(who) === mine) return { carrying: who, how: carrying.get(mine)?.kind ?? kind, state: 'verified', note: 'they carry them already' };
    if (!person && was !== 'dead') return { carrying: null, state: 'unsupported', reason: LIVING_ANIMAL };
    const cfg = person ? CARRY[kind][was] : Number(await call1('_GET_CURRENT_OPTIMAL_CARRY_CONFIG', who, 1)) >>> 0;
    if (!cfg) return { carrying: null, state: 'unsupported', reason: person ? `someone ${was === 'out' ? 'unconscious' : 'dead'} cannot be carried on the back: over the shoulder or in the arms` : 'the game has no way of carrying this animal' };
    if (await who.vehicle()) return { carrying: null, state: 'failed', reason: 'they are in a vehicle: ped.getOut() first' };
    if (walk && !(await isMe(ped)) && await ped.distance(who) > 1.6) await ped.goTo(who, { withinM: 1.2, seconds: 25 }).catch(() => {});
    if (walk && await ped.distance(who) > 6) return { carrying: null, state: 'failed', reason: `${round(await ped.distance(who), 1)} m away: they could not get there (walk: false lifts from anywhere)` };
    await free(ped);
    if (was === 'awake') await free(who);
    else if (await call1('_IS_ENTITY_FROZEN', who)) await who.freeze(false);
    if (!(await load(who, cfg))) return { carrying: null, state: 'failed', reason: 'the game did not load its way of carrying' };
    const rises = lift && person && kind === 'shoulder', health = await healthOf(who);
    if (rises) await globals.anim.dictionary(LIFT[0]).catch(() => {});
    await call1('TASK_CARRIABLE', who, cfg, ped, 0, 1024);
    const up = rises ? globals.anim.play(ped, ...LIFT, { durationMs: 4300, blendIn: 0, blendOut: 0.3, flags: [0, 1, 0] }).catch(() => null) : null;
    const on = await until(async () => await stateOf(who) === CARRIED && await carriedBy(who) === mine, { timeout: 4000, every: 60, soft: true });
    if (up) { await up; if (on) await sleep(1900); }  // on their feet again
    const now = await conditionOf(who);
    if (on) carrying.set(mine, { who, kind, health });
    const ok = on && (now !== 'dead' || was === 'dead');
    return { carrying: on ? who : null, how: kind, state: ok ? 'verified' : on ? 'partial' : 'failed', ...(ok ? {} : { reason: on ? 'they died of being lifted' : 'they were not lifted: do their hands hold a weapon, or are they carrying someone already?' }) };
  };
  const putDown = async (ped, { how = 'gently', into } = {}) => {
    const way = word(PUT_DOWN, { down: 'gently', lay: 'gently', 'let go': 'drop', toss: 'throw' }, how, 'ped.putDown: how'), mine = await handleOf(ped);
    if (into !== undefined && into !== null && !(into instanceof Vehicle)) throw new GtaError('ped.putDown({ into }): a vehicle; they go in its trunk.');
    let { who, kind, health } = carrying.get(mine) ?? {};
    if (!who || await carriedBy(who).catch(() => null) !== mine) {
      const first = await call1('_GET_FIRST_ENTITY_PED_IS_CARRYING', ped).catch(() => null);
      who = first?.handle ? await entity(first.handle) : null; kind = undefined;
      if (!(who instanceof Ped)) who = null;
    }
    carrying.delete(mine);
    if (!who) return { carrying: null, who: null, state: 'failed', reason: 'they carry nobody' };
    if (into) {
      const r = await intoTrunk(into, who);
      return { carrying: r.who.length ? null : who, who, into, state: r.state, ...(r.reason ? { reason: r.reason } : {}) };
    }
    const was = await conditionOf(who), start = await head(who);
    health ??= await healthOf(who);
    if (was === 'out' && kind !== 'shoulder') {
      // The game would end this with them dead: bend down with them, and let go at the lowest point.
      if (way === 'gently' && await globals.anim.play(ped, ...LAY, { durationMs: 2260, blendIn: 0.25, blendOut: 0.3, flags: [0, 1, 0] }).then(r => r.state === 'verified', () => false)) await sleep(1250);
      await letGo(who, was);
    } else await call1('_TASK_DROP_CARRIED_ENTITY', ped, { size: 0x80, struct: { 0: ['i32', PUT_DOWN[way]], 4: ['entity', who] } });
    const off = await until(async () => await carriedBy(who) !== mine, { timeout: 7000, every: 80, soft: true });
    // Down: the head at the height of a lying person, or they stand on their own feet already.
    if (off) await until(async () => { const b = await head(who); return !b || !start || b.head < start.feet - 0.1 || b.head - b.feet < 0.6; }, { timeout: 4000, every: 120, soft: true });
    await sleep(off ? 700 : 0);
    const now = await conditionOf(who), lives = now !== 'dead';
    if (off && lives) await heal(who, health);
    const ok = off && (lives || was === 'dead');
    return { carrying: off ? null : who, who, alive: lives, at: (await who.pos()).map(v => round(v, 2)), state: ok ? 'verified' : 'partial', ...(ok ? {} : { reason: off ? 'they did not survive it' : 'they still hold on to them after seven seconds' }) };
  };
  const intoTrunk = async (car, who) => {
    if (await isMe(who)) return { who: [], state: 'unsupported', reason: 'the player cannot be put in a trunk' };
    if (await isChild(who)) throw new GtaError('vehicle.trunk(who): not a child.');
    const was = await conditionOf(who), person = await human(who);
    if (!person && was !== 'dead') return { who: [], state: 'unsupported', reason: LIVING_ANIMAL };
    const cfg = person ? IN_TRUNK : Number(await call1('_GET_CURRENT_OPTIMAL_CARRY_CONFIG', who, 1)) >>> 0;
    if (await who.vehicle()) return { who: [], state: 'failed', reason: 'they sit in a vehicle: ped.getOut() first' };
    if (was === 'awake') await free(who);
    else if (await call1('_IS_ENTITY_FROZEN', who)) await who.freeze(false);
    if (!cfg || !(await load(who, cfg))) return { who: [], state: 'unsupported', reason: 'the game has no way of putting this one in a trunk' };
    // Off the shoulder of whoever has them, and in the same frame to the car: the order alone does nothing for someone who is carried.
    const own = await handleOf(car), from = await carriedBy(who);
    await calls([...(from && from !== own ? [...(was === 'dead' ? [] : [{ name: 'CLEAR_PED_TASKS_IMMEDIATELY', args: [who, false, true] }]), { name: 'DETACH_CARRIABLE_ENTITY', args: [who, false, false] }] : []), { name: 'TASK_CARRIABLE', args: [who, cfg, car, 0, 16] }]);
    const on = await until(async () => await stateOf(who) === IN_VEHICLE && await carriedBy(who) === own, { timeout: 4000, every: 80, soft: true });
    if (on) (inTrunk.get(own) ?? inTrunk.set(own, new Map()).get(own)).set(who.handle, who);
    return { who: on ? [who] : [], state: on ? 'verified' : 'failed', ...(on ? {} : { reason: 'this vehicle takes nobody that way: it has no trunk the game knows, or it is full' }) };
  };
  const inTrunk = new Map();  // vehicle handle -> its people
  const trunk = async (car, who) => {
    const own = await handleOf(car);
    if (who !== undefined && who !== null) {
      if (!(who instanceof Ped)) throw new GtaError('vehicle.trunk(who): a person or an animal, null for everyone out, or nothing to see who is in it.');
      return await intoTrunk(car, who);
    }
    const near = await globals.world.peds({ radius: 12, at: car }).catch(() => []), seen = new Map([...(inTrunk.get(own) ?? []), ...near.map(p => [p.handle, p])]), there = [];
    for (const p of seen.values()) if (await carriedBy(p).catch(() => null) === own) there.push(p);
    if (who === undefined) return { who: there, state: 'verified' };
    const had = new Map();
    for (const p of there) { const was = await conditionOf(p); had.set(p, [was, await healthOf(p)]); await letGo(p, was === 'dead' ? was : 'awake'); }
    const left = [];
    for (const p of there) if (!await until(async () => await carriedBy(p) !== own, { timeout: 2500, every: 100, soft: true })) left.push(p);
    // Let go, they are still inside the car's body: behind it there is room.
    const size = await car.size?.().catch(() => null), back = (size?.lengthM ?? 5) / 2 + 1, h = await car.heading() * Math.PI / 180, c = await car.pos();
    for (const [i, p] of there.filter(p => !left.includes(p)).entries()) { await p.setPos([c[0] + Math.sin(h) * back + Math.cos(h) * i, c[1] - Math.cos(h) * back + Math.sin(h) * i, c[2] + 0.3]).catch(() => {}); if (had.get(p)[0] === 'out') await call1('TASK_KNOCKED_OUT', p, -1, true); await sleep(500); await heal(p, had.get(p)[1]); }
    inTrunk.delete(own);
    return { who: left, out: there.filter(p => !left.includes(p)), state: left.length ? 'partial' : 'verified', ...(left.length ? { reason: 'not everyone came out' } : {}) };
  };

  const wander = async (ped, { around, radius = 15 } = {}) => {
    if (await isMe(ped)) throw new GtaError('That is the player: me.goto moves the player.');
    if (!(radius >= 1.5 && radius <= 300)) throw new GtaError('ped.wander({ radius }): 1.5 to 300 metres.');
    await alive(ped, 'ped.wander'); await free(ped);
    const from = await ped.pos(), mid = around === undefined || around === null || around === false ? null : around === true ? from : await point(around);
    if (mid) await call1('TASK_WANDER_IN_AREA', ped, mid, radius, 3, 6, false);
    else await call1('TASK_WANDER_STANDARD', ped, 40000, 0);
    const order = mid ? ORDER.wanderIn : ORDER.wander;
    let moved = 0, on = false;
    for (let i = 0; i < 40 && moved < 0.8; i++) { await sleep(200); on = await active(ped, order); const p = await ped.pos(); moved = Math.hypot(p[0] - from[0], p[1] - from[1]); if (!on && i > 5) break; }
    return { wandering: on, movedM: round(moved, 1), ...(mid ? { around: mid.map(v => round(v, 1)), radius } : {}), state: on && moved >= 0.8 ? 'verified' : on ? 'partial' : 'failed', ...(on ? (moved >= 0.8 ? {} : { reason: 'the game took the order; in eight seconds they have not set off' }) : { reason: 'the order was not taken (no pavement or floor they can walk on here?)' }) };
  };
  const patrol = async (ped, points, { pace = 'walk', pauseS = 2, loop = true } = {}) => {
    if (await isMe(ped)) throw new GtaError('That is the player: me.goto moves the player.');
    if (!PACE[pace]) throw new GtaError(`ped.patrol: pace "${pace}": walk, jog or run.`);
    if (!(pauseS >= 0 && pauseS <= 120)) throw new GtaError('ped.patrol({ pauseS }): 0 to 120 seconds at each point.');
    const list = !Array.isArray(points) || typeof points[0] === 'number' ? [points] : points;
    if (!list.length || list.length > 7 || list[0] === undefined) throw new GtaError('ped.patrol(points): one to seven places.');
    await alive(ped, 'ped.patrol');
    const from = await ped.pos(), at = [];
    for (const p of list) { const q = await point(p), g = await globals.world.ground(q).catch(() => null); at.push(g && Math.abs(g.z - q[2]) < 3 ? [q[0], q[1], g.z + 0.1] : q); }
    if (at.length === 1) at.push([from[0], from[1], from[2] - 0.9]);
    await free(ped); await endLater(ped);
    const id = { use: 'id', as: 'i32' };
    const r = await globals.native.batch([
      ['OPEN_SEQUENCE_TASK', { name: 'id', buf: 8 }],
      ...at.flatMap(p => [['TASK_GO_TO_COORD_ANY_MEANS', null, p, PACE[pace], 'none', false, ON_FOOT, -1], ...(pauseS ? [['TASK_STAND_STILL', null, Math.round(pauseS * 1000)]] : [])]),
      ...(loop ? [['SET_SEQUENCE_TO_REPEAT', id, 1]] : []), ['CLOSE_SEQUENCE_TASK', id], ['TASK_PERFORM_SEQUENCE', ped, id], ['CLEAR_SEQUENCE_TASK', { use: 'id' }],
    ]);
    if (!Number(r[0]?.bufs?.[0]?.cells?.[0] ?? 0)) return { patrolling: false, points: at.length, state: 'failed', reason: 'the game gave no sequence (all of them are in use)' };
    let step = -1, moved = 0;
    for (let i = 0; i < 25 && (step < 0 || moved < 0.5); i++) { await sleep(200); step = Number(await call1('GET_SEQUENCE_PROGRESS', ped)); const p = await ped.pos(); moved = Math.hypot(p[0] - from[0], p[1] - from[1]); }
    const ok = step >= 0 && moved >= 0.5;
    return { patrolling: step >= 0, points: at.map(p => p.map(v => round(v, 1))), state: ok ? 'verified' : step >= 0 ? 'partial' : 'failed', ...(ok ? {} : { reason: step >= 0 ? 'the round is kept, and they have not set off in five seconds (already at the first point, or no way there on foot)' : 'the order was not taken' }) };
  };

  const each = async (group, f) => { const out = await Promise.all(group.members.map(f)); return { count: out.length, ...out[0], state: out.every(r => r.state === 'verified') ? 'verified' : 'partial', ...(out.every(r => r.state === 'verified') ? {} : { reason: out.find(r => r.reason)?.reason }) }; };
  const stop = Ped.prototype.stop, put = Vehicle.prototype.put;
  return { into: {
    Ped: {
      async handsUp({ pose = 'standing', facing = me, seconds } = {}) { return await handsUp(this, { pose, facing, seconds }); },
      async cower({ from = me, seconds } = {}) { return await cower(this, { from, seconds }); },
      async crouch(on = true) { return await crouch(this, on); },
      async takeCover({ from = me, behind, radius = 15, pace = 'run', seconds = 0, wait = 12 } = {}) { return await takeCover(this, { from, behind, radius, pace, seconds, wait }); },
      async jump({ toward } = {}) { return await jump(this, { toward }); },
      async climb({ over } = {}) { return await climb(this, { over }); },
      async throw(what, at, { seconds = 4 } = {}) { return await throwIt(this, what, at, { seconds }); },
      async carry(who, { how = 'shoulder', walk = true, lift = true } = {}) { return await carry(this, who, { how, walk, lift }); },
      async putDown({ how = 'gently', into } = {}) { return await putDown(this, { how, into }); },
      async wander({ around, radius = 15 } = {}) { return await wander(this, { around, radius }); },
      async patrol(points, { pace = 'walk', pauseS = 2, loop = true } = {}) { return await patrol(this, points, { pace, pauseS, loop }); },
      // The raised arms are a layer of their own, which the game's order to stop leaves up.
      async stop(...args) { await endLater(this).catch(() => {}); await call1('CLEAR_PED_TASKS', this, true, true).catch(() => {});
        // Without its driver's order a car rolls on, faster and faster: whoever is at the wheel brakes.
        const car = await this.vehicle?.().catch(() => null), driver = car && await call1('GET_PED_IN_VEHICLE_SEAT', car, -1), held = driver?.handle === await handleOf(this) && !/helicopter|plane/.test(await car.type?.().catch(() => '') ?? '');
        const r = await stop.apply(this, args); if (!held) return r;
        await call1('BRING_VEHICLE_TO_HALT', car, 8, 3, false, false);
        let kmh = await car.speed(); for (const end = Date.now() + 6000; kmh > 2 && Date.now() < end; kmh = await car.speed()) await sleep(200);
        return { stopped: kmh <= 2, speedKmh: round(kmh, 1), state: kmh <= 2 ? 'verified' : 'partial', ...(kmh <= 2 ? {} : { reason: 'it brakes and still rolls' }) };
      },
    },
    Vehicle: {
      async trunk(who) { return await trunk(this, who); },
      async put(ped, seat = 'driver') {
        if (!/^(?:trunk|boot)$/i.test(String(seat))) return await put.call(this, ped, seat);
        const r = await trunk(this, ped);
        return { seat: r.who.length ? 'trunk' : null, state: r.state, ...(r.reason ? { reason: r.reason } : {}) };
      },
    },
    world: {
      async cover(where = me, { from, radius = 15, max = 6 } = {}) {
        if (from === undefined) throw new GtaError('world.cover(where, { from }): from is what to hide from: a person, a place or [x, y, z].');
        if (!(radius >= 1.5 && radius <= 30)) throw new GtaError('world.cover({ radius }): 1.5 to 30 metres.');
        return await spotsNear(await point(where), await point(from), { radius, max, ...(where instanceof Entity ? { ignore: where } : {}) });
      },
    },
    Group: {
      async handsUp({ pose = 'standing', facing = me, seconds } = {}) { return await each(this, p => handsUp(p, { pose, facing, seconds })); },
      async cower({ from = me, seconds } = {}) { return await each(this, p => cower(p, { from, seconds })); },
      async crouch(on = true) { return await each(this, p => crouch(p, on)); },
      async wander({ around, radius = 15 } = {}) { return await each(this, p => wander(p, { around, radius })); },
      async takeCover({ from = me, behind, radius = 15, pace = 'run', seconds = 0, wait = 12 } = {}) { return await each(this, p => takeCover(p, { from, behind, radius, pace, seconds, wait })); },
    },
  } };
}

const M = '"a_m_x_aa_activewear_casual_mixed_mid_00"';
const WHO = `const [x, y, z] = await me.pos(), p = await spawn.ped(${M}, { at: [x + 3, y + 1, z] }); try { `;
const END = ' } finally { await p.delete(); }';
export const checks = [
  { name: 'a wrong pose, way of carrying or number of points says what there is', in: ['sim', 'game'], changes: true, code: WHO + `
      const why = f => f().then(() => "accepted", e => e.message);
      const a = await why(() => p.handsUp({ pose: "flying" })), b = await why(() => p.carry("a box")), c = await why(() => p.patrol([])), d = await why(() => p.cower({ seconds: -1 })), e = await why(() => world.cover(me)), f = await why(() => p.putDown({ how: "sideways" })), g = await why(() => p.throw("grenade"));
      log(a, b, c, d, e, f, g);
      return a.includes("kneeling") && b.includes("ped.hand") && c.includes("one to seven") && d.includes("0 or more") && e.includes("what to hide from") && f.includes("gently") && g.includes("where to")` + END },
  { name: 'game: hands up in every pose, cowering and crouching, and up again', in: ['game'], changes: true, code: WHO + `
      const out = {}; for (const pose of ["standing", "kneeling", "sitting", "crouching"]) out[pose] = await p.handsUp({ pose });
      const s = await p.stop(); let down = 0; for (let i = 0; i < 20 && down < 0.6; i++) { await sleep(250); const b = (await p.bones(["SKEL_Head", "SKEL_R_Hand"])).bones; down = b[0].pos[2] - b[1].pos[2]; }
      const c = await p.cower(), c2 = await p.cower({ seconds: 2 }); await sleep(3500); const after = await p.$._IS_PED_INTIMIDATED();
      const k = await p.crouch(), u = await p.crouch(false);
      log(out, s.state, down, c, c2, k, u);
      return down > 0.6 && Object.values(out).every(r => r.state === "verified") && c.state === "verified" && c2.state === "verified" && !after && k.state === "verified" && k.headM < 1.35 && u.state === "verified" && u.headM > 1.4` + END },
  { name: 'game: cover is found behind a car, and taken; a place without cover says so', in: ['game'], changes: true, code: `
      const [x, y, z] = await me.pos(), car = await spawn.vehicle("dubsta", { at: [x + 10, y, z], heading: (await me.heading()), inside: false }), p = await spawn.ped(${M}, { at: [x + 14, y + 3, z] });
      try {
        await car.freeze(true); await sleep(500);
        const list = await world.cover(p, { from: me }), a = await p.takeCover({ from: me, behind: car }), still = await p.$.GET_IS_TASK_ACTIVE(435);
        const s = await p.stop(); await sleep(800); const b = await p.takeCover({ from: me }), none = await p.takeCover({ from: me, behind: [x + 60, y, z + 40] });
        log(list.spots.length, list.spots[0], a, s.state, b, none);
        return list.spots.length > 0 && a.state === "verified" && a.behind.handle === car.handle && still && b.state === "verified" && none.state === "failed" && /hides/.test(none.reason);
      } finally { await p.delete(); await car.delete(); }` },
  { name: 'game: a jump, a climb onto a car, a stroll and a round', in: ['game'], changes: true, code: `
      const [x, y, z] = await me.pos(), car = await spawn.vehicle("emperor", { at: [x + 9, y, z], heading: 0, inside: false }), p = await spawn.ped(${M}, { at: [x + 4, y, z], heading: 270 });
      try {
        await car.freeze(true); await sleep(500);
        const c = await p.climb({ over: car }); await p.setPos([x - 4, y, z]); await p.setHeading(90); await sleep(600);
        const j = await p.jump(), w = await p.wander({ around: true, radius: 6 }), at = await p.pos(), r = await p.patrol([[at[0] + 4, at[1], at[2]]], { pauseS: 0.5 });
        const seen = new Set(); for (let i = 0; i < 40 && seen.size < 4; i++) { await sleep(400); seen.add(Number(await p.$.GET_SEQUENCE_PROGRESS())); }
        const s = await p.stop();
        log(c, j, w, r, [...seen], s.state);
        return c.state === "verified" && j.state === "verified" && w.state === "verified" && r.state === "verified" && seen.size >= 3;
      } finally { await p.delete(); await car.delete(); }` },
  { name: 'a driver who is told to stop stops the car, and it stays', in: ['game'], changes: true, timeoutS: 60, code: tidy('const road = await world.roadSpot({ minM: 5, maxM: 200 }); const car = await spawn.vehicle("bogan", { at: road.pos, heading: road.headingDeg, inside: false }), p = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00"); await car.put(p, "driver"); await p.drive(car, { speedKmh: 40 }); await until(async () => await car.speed() > 15, { timeout: 12000 }).catch(() => {}); const was = await car.speed(), r = await p.stop(); await sleep(2500); const now = await car.speed(); log(was, r, now); return was > 8 && r.state === "verified" && now < 3;') },
  { name: 'game: awake, unconscious and dead people are carried every way there is, and the living stay alive', in: ['game'], changes: true, code: `
      // On the empty speedway: where a run starts is a road, and a car that comes by hurts who lies on it.
      const home = await me.pos(); await me.goto("Boone Speedway"); await sleep(2500); await world.clear({ radius: 60 });
      const [x, y, z] = await me.pos(), all = [], cases = [["awake", "shoulder", "gently"], ["awake", "arms", "drop"], ["awake", "back", "gently"], ["out", "shoulder", "gently"], ["out", "shoulder", "throw"], ["out", "arms", "gently"], ["dead", "shoulder", "drop"], ["dead", "arms", "gently"]];
      try {
        const out = await Promise.all(cases.map(async ([was, how, way], i) => {
          const px = x - 4 - (i % 4) * 4, py = y + Math.floor(i / 4) * 5, [a, b] = await Promise.all([spawn.ped(${M}, { at: [px, py, z] }), spawn.ped(${M}, { at: [px + 1, py + 1, z], hold: true })]); all.push(a, b);
          if (was === "out") await b.knockOut(); if (was === "dead") { await b.$.SET_ENTITY_HEALTH(0, 0); await sleep(1500); }
          const hp = await b.health(), up = await a.carry(b, { how }), over = (await b.bone("SKEL_Pelvis")).pos[2] - (await a.bone("SKEL_Pelvis")).pos[2], down = await a.putDown({ how: way }), c = await b.condition();
          // Someone limp hangs lower in the arms, 0.32 m below the hips that carry; on the ground it would be 0.8 m.
          const ok = up.state === "verified" && over > (was === "awake" ? -0.3 : -0.5) && down.state === "verified" && down.alive === (was !== "dead") && c.knockedOut === (was === "out") && Math.abs(await b.health() - hp) < 12;
          return [was, how, way, ok, up.state, up.reason, +over.toFixed(2), down.state, down.reason, down.alive, c.knockedOut, hp, await b.health()];
        }));
        const [a] = all, none = await a.putDown();
        const corpse = await spawn.ped(${M}, { at: [x - 2, y + 9, z] }), dog = await spawn.ped("crm_dog_boxerstray_m_00", { at: [x - 5, y + 9, z] }); all.push(corpse, dog); await corpse.$.SET_ENTITY_HEALTH(0, 0); await sleep(800);
        const back = await a.carry(corpse, { how: "back" }), pet = await a.carry(dog), petAlive = !await dog.$.IS_ENTITY_DEAD();
        log(out.map(r => r.join(" ")), none, back, pet);
        return out.every(r => r[3]) && pet.state === "unsupported" && petAlive && none.state === "failed" && /nobody/.test(none.reason) && back.state === "unsupported" && /shoulder or in the arms/.test(back.reason);
      } finally { await Promise.all(all.map(p => p.delete())); await me.teleport(home).catch(() => {}); }` },
  { name: 'game: carried off on foot, into the trunk and out again', in: ['game'], changes: true, code: `
      const [x, y, z] = await me.pos(), car = await spawn.vehicle("emperor", { at: [x - 12, y + 4, z], inside: false }), a = await spawn.ped(${M}, { at: [x - 3, y, z] }), b = await spawn.ped(${M}, { at: [x - 5, y - 1, z] }), c = await spawn.ped(${M}, { at: [x - 5, y + 3, z] });
      try {
        await b.knockOut();
        const up = await a.carry(b), g = await a.goTo([x - 10, y + 1, z], { seconds: 14 }), with1 = await a.distance(b), t = await a.putDown({ into: car }), list = await car.trunk(), k = (await b.condition()).knockedOut;
        const out = await car.trunk(null), k2 = await b.condition(), hp = await b.health(), empty = await car.trunk(), seat = await car.put(c, "trunk"), out2 = await car.trunk(null); await sleep(2500);
        const c2 = await c.condition(), up2 = (await c.bone("SKEL_Head")).pos[2] - (await c.bone("SKEL_Pelvis")).pos[2];
        log(up.state, up.reason, g.state, with1, t, list.who.length, k, out.state, k2.knockedOut, hp, empty.who.length, seat, out2.state, c2.knockedOut, up2);
        return up.state === "verified" && g.state === "verified" && with1 < 1.3 && t.state === "verified" && list.who.length === 1 && k && out.state === "verified" && out.out.length === 1 && k2.knockedOut && hp > 50 && empty.who.length === 0 && seat.seat === "trunk" && out2.state === "verified" && !c2.knockedOut && up2 > 0.3;
      } finally { await a.delete(); await b.delete(); await c.delete(); await car.delete(); }` },
  { name: 'game: a molotov is thrown and burns, and what cannot be thrown is told', in: ['game'], changes: true, code: `
      const [x, y, z] = await me.pos(), p = await spawn.ped(${M}, { at: [x + 3, y + 3, z] });
      try { const a = await p.throw("molotov", [x + 18, y + 3, z]); await sleep(2500); const fire = Number(await native.call("GET_NUMBER_OF_FIRES_IN_RANGE", [x + 18, y + 3, z], 8).then(r => r?.value ?? r)), b = await p.throw("pistol", [x + 18, y + 3, z]); log(a, fire, b); return a.state === "verified" && a.what === "Molotov" && fire > 0 && b.state === "unsupported"; } finally { await p.delete(); await world.extinguish([x + 22, y + 3, z]).catch(() => {}); }` },
];
