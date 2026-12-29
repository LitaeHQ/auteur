// Is this a good place to stand: a solid floor under the feet, not in a wall, not sinking, and a way out on foot.
// tools/data/survey-arrivals.mjs asks it at every arrival point of the map; an agent can ask it about anybody, anywhere.
import { openingsNear } from '../../knowledge/openings.mjs';

export const api = [
  { name: 'world.footing', sig: 'world.footing(who = me, { settleS = 2, way = true } = {})',
    returns: '{ good, problems: string[], pos, floor: { z, feetAboveM, material } | null, movedM, sankM, inWater, interior: { id, name } | null, blockedSides, headroomM, way: { to: "road" | "doorway" | "open ground", lengthM, pos } | null, state }', required: ['good', 'problems', 'state'],
    tags: ['stand', 'standing', 'floor', 'stuck', 'in a wall', 'inside a wall', 'falling', 'sinking', 'reachable', 'way out', 'trapped', 'safe spot', 'arrival'],
    summary: 'Whether someone stands well where they are, measured: a floor right under the feet, no wall through the body, no sinking or sliding over settleS seconds, and a way out on foot from the game\'s navigation: to a doorway near by, else to the nearest road, else over at least 12 m of ground. Where the navigation knows no way, the ground is felt out with probes step by step: way.by is then "probes", and jumpDownM a jump down on it. It takes about two seconds. problems says in words what is wrong; good is true when there is none. It moves nobody.',
    example: 'await me.goto("Vice City Beach"); return await world.footing()' },
  { name: 'world.drawnRoom', sig: 'world.drawnRoom()', returns: '{ left, largest, ranges, of: 25000, state }', required: ['left', 'state'],
    tags: ['memory', 'store full', 'long session', 'crash', 'how much can the game still draw'],
    summary: 'How full the store of the game for what it draws is, which ends the game when it overflows: free places, the longest run of them in one piece (a list needs one piece) and in how many pieces they are. The game ends itself when a list finds no room. me.goto and me.teleport watch it on every way.',
    example: 'return await world.drawnRoom()' },
];

const DIRS = Array.from({ length: 8 }, (_, i) => [Math.cos(i * Math.PI / 4), Math.sin(i * Math.PI / 4)]);
export const JUMP = 4;  // metres down that a person jumps without coming to harm
const REACH = 0.25;   // a wall nearer than this to the middle of the body stands in it
const r2 = v => Math.round(v * 100) / 100;
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// What the numbers mean, apart from the game so that it can be checked without one.
export function judge(m) {
  const out = [];
  if (!m.floor && !m.inWater) out.push('no floor under the feet');
  else if (m.floor && !m.inWater && Math.abs(m.floor.feetAboveM) > 0.4) out.push(m.floor.feetAboveM > 0 ? `the feet are ${r2(m.floor.feetAboveM)} m above the floor` : `the feet are ${r2(-m.floor.feetAboveM)} m in the floor`);
  if (m.sankM > 0.3) out.push(`sank ${r2(m.sankM)} m`);
  if (m.movedM > 0.8) out.push(`was moved ${r2(m.movedM)} m`);
  if (m.inWater) out.push('in water');
  // Blocked on five sides of eight, or squeezed between two pairs of opposite sides: inside something, not beside it.
  const b = m.blocked, pairs = [0, 1, 2, 3].filter(i => b[i] && b[i + 4]).length;
  // Three sides whose surface is met only from outside: the body is behind it, in the solid.
  if (b.filter(Boolean).length >= 5 || pairs >= 2 || (m.behind || 0) >= 3) out.push('in a wall');
  if (m.headroomM !== null && m.headroomM < 1.5) out.push(`only ${r2(m.headroomM)} m of room under a ceiling`);
  if (m.way && m.way.to === 'open ground' && m.inside) out.push('only the floor of a closed interior in reach: no way out found');
  if (m.way === null) out.push(m.refused ? 'the way out could not be measured' : 'no way out on foot');
  return out;
}

export function install(ctx) {
  const { globals, me, sleep, calls, GtaError, req, op, handleOf } = ctx;

  // until: when to stop looking (cut: true then, which is not the same as none).
  async function wayOut(who, p, until = Infinity) {
    const tries = [];
    const doors = openingsNear(p, 45).filter(o => o.files !== 'window' && Math.abs(o.pos[2] - p[2] + 1) < 12)
      .map(o => ({ to: 'doorway', pos: [o.pos[0] + o.out[0] * 1.3, o.pos[1] + o.out[1] * 1.3, o.pos[2] + 1] })).filter(d => dist(d.pos, p) > 3).slice(0, 3);
    // The nearest road (world.street speaks only of the street one stands on). The game looks for one only a short way
    // round the point it is asked at: 15 m off it was found, 40 m off not. So it is asked at rings of points as well.
    const findRoad = async () => {
      const at = [p, ...[20, 40, 60, 85, 115, 150].flatMap((d, k) => Array.from({ length: 6 + 2 * k }, (_, i) => { const t = (i + (k % 2) / 2) * 2 * Math.PI / (6 + 2 * k); return [p[0] + d * Math.cos(t), p[1] + d * Math.sin(t), p[2]]; }))];
      const r = await globals.native.batch(at.map(q => ({ name: 'GET_CLOSEST_VEHICLE_NODE_WITH_HEADING', args: [q, { buf: 24 }, { buf: 8 }, 1, 3.0, false] })));
      const nodes = r.filter(x => x?.bufs && (x.value === true || x.result === true || x.value === 1)).map(x => [0, 1, 2].map(i => Buffer.from(x.bufs[0].hex.slice(i * 8, i * 8 + 8), 'hex').readFloatLE(0)));
      const near = nodes.map(q => [dist([q[0], q[1], q[2] + 1], p), q]).sort((x, y) => x[0] - y[0])[0];
      return near ? { to: 'road', pos: [near[1][0], near[1][1], near[1][2] + 1] } : null;
    };
    // Doorways first, then the road, then ground one can walk over.
    tries.push(...doors, { to: 'road', find: findRoad });
    tries.push(...[0, 2, 4, 6].map(i => ({ to: 'open ground', pos: [p[0] + DIRS[i][0] * 15, p[1] + DIRS[i][1] * 15, p[2]] })));
    const why = [], room = !!(await calls([{ name: 'GET_INTERIOR_FROM_ENTITY', args: [who] }]))[0]; let refused = 0, about = null;
    for (const step of tries) {
      if (Date.now() > until) return { way: null, tried: why, refused, cut: true };
      const t = step.find ? await step.find() || { none: 'the game named none within some 150 m' } : step;
      if (t.none) { why.push('road: ' + t.none); continue; }
      const w = await globals.world.path(who, t.pos, { ped: who }).catch(e => ({ reason: e.message }));
      const near = w.points?.length ? dist(w.points.at(-1), [t.pos[0], t.pos[1], t.pos[2] - 1]) : Infinity;
      // The way to a road may end at its kerb, and open ground need only be crossed for 12 m.
      const enough = t.to === 'road' ? near < 8 : t.to === 'doorway' ? near < 2 : w.lengthM >= 12;
      // Over the floor of a room is no way out of it: something better may come.
      if (enough && room && t.to === 'open ground') { about ??= { way: { to: t.to, lengthM: w.lengthM, pos: t.pos.map(r2) }, refused }; continue; }
      if (enough) return { way: { to: t.to, lengthM: w.lengthM, pos: t.pos.map(r2), endsShortM: r2(near) }, tried: why.length ? why : undefined, refused };
      if (w.state !== 'verified') refused++;
      why.push(`${t.to}: ${w.points?.length ? `ends ${r2(near)} m short` : w.reason || 'none'}`);
    }
    // The game's navigation knows no way over many a yard and bank. So the ground is felt out as well, step by step
    // (engine/arrive.cpp, Stroll); a jump down of up to JUMP metres does a person little harm.
    const felt = await op('world.stroll', { pos: [p[0], p[1], p[2] - 1], ignore: await handleOf(who), jumpM: JUMP, ...(until < Infinity ? { maxMs: Math.max(300, until - Date.now()) } : {}) }, { timeout: 15000 }).catch(e => ({ error: e.message }));
    if (felt?.way) return { way: { ...felt.way, path: felt.path }, tried: why, refused };
    why.push(`felt out: ${felt?.error || (felt?.capped ? 'no end in reach' : `shut in after ${felt?.cells} steps`)}`);
    if (about) return { ...about, tried: why };
    // A request the game turned down, or a search that failed or did not finish, is not a "no".
    return { way: null, tried: why, refused };
  }

  ctx.wayOut = wayOut;  // goto.mjs asks it where the quick look found none

  async function footing(who = me, { settleS = 2, way = true } = {}) {
    if (!(settleS >= 0 && settleS <= 20)) throw new GtaError('world.footing: settleS is 0 to 20 seconds.');
    if (!(who instanceof ctx.Ped)) throw new GtaError('world.footing: a person (me or a Ped).');
    const t0 = Date.now(), ignore = await handleOf(who), a = await who.pos();
    const ray = (from, to) => req('world.raycast', { from, to, flags: 'map,objects,glass', ignore }, { timeout: 10000 }).then(r => (r?.ok ? r.value : null)).catch(() => null);
    const inside = (await calls([{ name: 'GET_INTERIOR_FROM_ENTITY', args: [who] }]))[0];
    const out = way ? await wayOut(who, a) : { way: undefined };
    const left = settleS * 1000 - (Date.now() - t0);
    if (left > 0) await sleep(left);
    const p = await who.pos(), z = p[2] + 0.15;
    // Outward from the middle of the body, and back inward: a line that starts inside a solid thing does not meet it.
    const [down, up, room, wet, ...sides] = await Promise.all([
      ray([p[0], p[1], p[2] + 0.2], [p[0], p[1], p[2] - 2.6]), ray(p, [p[0], p[1], p[2] + 3]),
      globals.world.interior(p).catch(() => null), calls([{ name: 'IS_ENTITY_IN_WATER', args: [who] }]),
      ...DIRS.flatMap(([x, y]) => [ray([p[0], p[1], z], [p[0] + x * 0.6, p[1] + y * 0.6, z]), ray([p[0] + x * 0.6, p[1] + y * 0.6, z], [p[0], p[1], z])]),
    ]);
    if (!down) return { good: false, problems: ['the floor could not be probed'], pos: p.map(r2), state: 'unsupported' };
    const blocked = DIRS.map((_, i) => [sides[2 * i], sides[2 * i + 1]].some(h => h?.hit && Math.hypot(h.pos[0] - p[0], h.pos[1] - p[1]) < REACH));
    const behind = DIRS.filter((_, i) => sides[2 * i + 1]?.hit && !sides[2 * i]?.hit).length;
    const m = { behind, floor: down.hit ? { z: r2(down.pos[2]), feetAboveM: r2(p[2] - 1 - down.pos[2]), material: down.material } : null, inWater: !!wet[0],
      sankM: Math.max(0, a[2] - p[2]), movedM: Math.hypot(p[0] - a[0], p[1] - a[1]), blocked, headroomM: up?.hit ? r2(up.pos[2] - p[2] + 1) : null, way: out.way, refused: out.refused, inside: !!inside };
    const problems = judge(m), i = room?.interior;
    return { good: !problems.length, problems, pos: p.map(r2), floor: m.floor, movedM: r2(m.movedM), sankM: r2(m.sankM), inWater: m.inWater,
      interior: inside && i ? { id: i.id, name: i.name, nameHash: i.nameHash } : null, blockedSides: blocked.filter(Boolean).length, behindSides: behind, headroomM: m.headroomM,
      ...(way ? { way: out.way, ...(out.tried ? { tried: out.tried } : {}) } : {}), watchedS: r2((Date.now() - t0) / 1000), state: 'verified' };
  }
  return { into: { world: { footing, async drawnRoom() { return await op('world.drawnRoom', {}); } } } };
}

export const checks = [
  { name: 'game: standing well is told from hanging in the air, being in the floor and being in the sea', in: ['game'], changes: true, code: `
      const home = await me.pos(); let a;
      try {
        await me.teleport([-2548, -3208.3]); await sleep(1000);
        a = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00", { hold: true }); await sleep(500);
        const s = await a.pos(), good = await world.footing(a); await a.freeze(true);
        // setPos() stands them on the floor again: this puts them where it says.
        const put = z => native.call("SET_ENTITY_COORDS_NO_OFFSET", a, [s[0], s[1], z], false, false, false, -1.0);
        await put(s[2] + 6); const air = await world.footing(a, { settleS: 0.5, way: false });
        await put(s[2] - 0.9); const sunk = await world.footing(a, { settleS: 0.5, way: false });
        await put(s[2]); const back = await world.footing(a, { settleS: 0.5, way: false });
        log(JSON.stringify({ good, air: air.problems, sunk: sunk.problems, back: back.problems }));
        await expect("on the floor: good, with a way out", good.good && good.way && good.way.lengthM > 2);
        await expect("6 m up: no floor", !air.good && air.problems.includes("no floor under the feet"));
        await expect("0.9 m down: not good", !sunk.good);
        await expect("put back: good again", back.good);
        // The player in open water beside a houseboat: wet, and with nothing to stand on.
        await me.teleport([-780.4, -1971.1], { layer: "water" }); const sea = await world.footing(me, { settleS: 0.5, way: false }); log("in the water", JSON.stringify(sea.problems));
        await expect("in the sea: said, and not good", !sea.good && sea.inWater && sea.problems.includes("in water"));
      } finally { if (a) await a.delete(); await me.teleport(home); } return true` },
  { name: 'game: me.goto owns up when it landed at another height than the place, and not at an ordinary door', in: ['game'], changes: true, code: `
      const home = await me.pos();
      try {
        // An interior on file 146 m up that is not in the world in free play, and the door of a gas station.
        const [ufo] = await facts.query("interior", { where: { id: "int_ufo_1_gfa_bespoke" }, limit: 1 }), [gas] = await facts.query("interior", { where: { id: "tw2_05_gas_1_gf" }, limit: 1 });
        const a = await me.goto(gas).catch(e => ({ error: e.message })), b = await me.goto(ufo).catch(e => ({ error: e.message }));
        log(JSON.stringify([a.state, a.surfaceZ, a.warnings, a.error])); log(JSON.stringify([b.state, b.surfaceZ, b.warnings, b.error]));
        await expect("the door: arrived at its height", a.state === "verified" && Math.abs(a.surfaceZ - gas.arrival[2]) < 1 && !(a.warnings || []).some(w => /landed/.test(w)));
        await expect("the other: refused with a reason, or partial with the metres it missed by", b.error ? /cannot be arrived at/.test(b.error) : b.state === "partial" && b.warnings.some(w => /landed [0-9.]+ m below|good place to stand is [0-9.]+ m from the point asked for/.test(w)));
      } finally { await me.teleport(home); } return true` },
  { name: 'game: me.goto lands well at proven places, and says so', in: ['game'], changes: true, code: `
      const home = await me.pos(), build = String((await game.status()).build);
      const all = (await facts.query("place", { limit: 1000 })).filter(r => r.arrivalProven && String(r.arrivalBuild) === build);
      await expect("this build was surveyed: " + all.length + " proven places", all.length > 100);
      try {
        // Other ones each time, spread over the list, so that the check is not three places learned by heart.
        const k = Math.floor(Math.random() * all.length), out = [];
        for (let i = 0; i < 3; i++) { const r = all[(k + i * Math.floor(all.length / 3)) % all.length], g = await me.goto(r), f = await world.footing(); out.push({ place: r.name, id: r.id, said: g.proven, good: f.good, problems: f.problems, way: f.way }); }
        log(JSON.stringify(out));
        await expect("all three are good, and the call says they are proven", out.every(x => x.good && x.said));
      } finally { await me.teleport(home); } return true` },
  { name: 'game: the ways out that are not a plain walk are what the records say: a door, a door that must be opened, a part of the map that is off', in: ['game'], changes: true, timeoutS: 120, code: `
      const home = await me.pos(), build = String((await game.status()).build);
      const all = (await facts.query("interior", { limit: 2000 })).filter(r => String(r.arrivalBuild) === build), pick = l => l[Math.floor(Math.random() * l.length)];
      const walked = all.filter(r => /a doorway [01] m away, walked through$/.test(r.arrivalProven || "") && !r.arrivalLeaves), shut = all.filter(r => /^door/.test(r.arrivalLeaves || "") && /the door beside it .* is locked/.test(r.arrivalProven)), off = all.filter(r => r.arrivalPart);
      await expect("records of each kind: " + [walked.length, shut.length, off.length].join(), walked.length && shut.length && off.length);
      // Straight at the door beside the arrival point, with "forward" held.
      const beside = async locked => { const p = await me.pos(), l = (await world.openings(me, { radius: 4, max: 12, settleS: 3 })).openings.filter(o => ["door", "doorway"].includes(o.kind) && o.from === "measured now" && Math.abs(o.pos[2] - p[2] + 1) < 1.3 && (!locked || (o.locked && o.door))); return l[0]; };
      const push = async (o, from) => { await me.teleport([from[0], from[1], from[2] - 1], { layer: "nearest" }); const a = o.outDeg * Math.PI / 180, n = [-Math.sin(a), Math.cos(a)], side = p => (p[0] - o.pos[0]) * n[0] + (p[1] - o.pos[1]) * n[1], s = side(await me.pos()) >= 0 ? 1 : -1, p = await me.pos(), to = [o.pos[0] - 3 * s * n[0], o.pos[1] - 3 * s * n[1], p[2]];
        await me.face(to); await me.setHeading((Math.atan2(p[0] - to[0], to[1] - p[1]) * 180 / Math.PI + 360) % 360); await sleep(300); await me.press("forward", { seconds: 2.6 }); return Math.round(side(await me.pos()) * s * 100) / 100; };
      try {
        const a = pick(walked), ga = await me.goto(a), fa = await world.footing(me, { way: false }), da = await beside(), pa = await me.pos(), wa = da && await push(da, pa);
        log("walked", a.id, fa.problems, da?.kind, da?.closedBy, wa);
        await expect(a.id + ": stands well, says proven, and the door beside it gives way: " + wa + " m", fa.good && ga.proven && da && wa < -0.4);
        const b = pick(shut), gb = await me.goto(b), db = await beside(true), pb = await me.pos(), no = db && await push(db, pb); await me.teleport([pb[0], pb[1], pb[2] - 1], { layer: "nearest" });
        await expect(b.id + ": a locked door stands beside the point", !!db); const d = await world.door(db.door); let yes; try { await d.open(); yes = await push(db, pb); } finally { await d.release().catch(() => {}); }
        log("opened", b.id, gb.proven, no, yes);
        await expect(b.id + ": shut, the door stops the player (" + no + " m before it); after door.open() they pass (" + yes + " m)", no > 0 && yes < -0.4);
        const c = pick(off), at = c.origin, h = c.arrivalPart.hash, ask = async () => { const r = await native.batch([{ name: "IS_IPL_ACTIVE_HASH", args: [h] }]); return r[0]?.value ?? r[0]; }, there = async () => (await world.interior(at).catch(() => null))?.interior?.name === c.name;
        await me.teleport([at[0], at[1], at[2] + 1], { exact: true }).catch(() => {}); await me.freeze(true); await sleep(1500);
        const before = [await ask(), await there()]; await native.call("REQUEST_IPL_HASH", h); await until(async () => await ask() === true && await there(), { timeout: 8000 }).catch(() => {}); const after = [await ask(), await there()]; await native.call("REMOVE_IPL_HASH", h); await sleep(500); const end = await ask();
        log("part", c.id, c.arrivalPart.name, before, after, end);
        await expect(c.id + ": not there in free play, there once its part of the map is asked for", !before[0] && !before[1] && after[0] === true && after[1] && !end);
      } finally { await me.freeze(false); await me.teleport(home); } return true` },
];
