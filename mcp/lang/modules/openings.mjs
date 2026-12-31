// Doors, doorways and windows: what each opening around a point is, measured in the world, not guessed from its size.
import { openingsNear, openingsOf, openingKey, survey } from '../../knowledge/openings.mjs';

export const api = [
  { name: 'world.openings', sig: 'world.openings(where = me, { radius = 20, max = 12, walkable, interior: any, settleS = 5 } = {})', in: ['game'],
    returns: '{ openings: [{ kind, walkable, pos, outDeg, widthM, heightM, stepM, closedBy?, locked?, door?, blockedBy?, standAt, interior, distanceM, from }], measured, filed }',
    tags: ['door', 'doorway', 'doors', 'entrance', 'exit', 'way in', 'way out', 'window', 'windows', 'opening', 'walk through', 'get in', 'shop front', 'balcony'],
    summary: 'The ways between inside and outside near a point, nearest first, each measured with rays through it and the floor on both sides: "doorway" (open, one can walk through), "door" (shut by a door: closedBy; one that is not locked opens to a push, or with (await world.door(opening.door)).open() when it slides), "blocked" (something else stands in it: blockedBy), "window" (shut low, open above, or high in the wall), "drop" (no floor to step onto), "step" (open, but behind a ledge too high to walk up: climb it), "narrow", "shut" (a pane or a wall). pos is the middle of its lower edge, outDeg the heading out, standAt a point a metre outside. Pass a place, an interior or [x, y, z]; far from the player it answers from the survey or the files (from says which). walkable: true keeps doorways, and doors that are not locked and have a floor on through them (null: a door the game has no record of). Posts, doors and other things come in some seconds after a jump: it measures no sooner than settleS seconds after the last me.teleport or me.goto.',
    example: 'const { openings } = await world.openings(me, { walkable: true }); const door = openings[0]; if (door) await me.goto(door.standAt); return door' },
];

const DOOR = /door|gate|shutter|entrance|turnstile/i;
const round = (v, n = 2) => Math.round(v * 10 ** n) / 10 ** n;
export const headingOut = out => round((Math.atan2(-out[0], out[1]) * 180 / Math.PI + 360) % 360, 1);

// What the addon measured, in words, with the names of the things that stand in it. doors: the game's own records of the
// doors around, by entity: they tell a door from any other thing, and whether it is locked. One that is not opens to a push, or
// with door.open() when it slides; a way in it is only where the floor goes on through it.
export function readOpening(v, nameOf, doors = new Map()) {
  const things = (v.things || []).map(t => ({ name: nameOf(t.model) || t.model, rays: t.rays, entity: t.entity })).sort((a, b) => b.rays - a.rays);
  const known = things.filter(t => doors.has(String(t.entity))), locked = known.length ? known.every(t => doors.get(String(t.entity)).locked) : undefined;
  const door = known[0] || things.find(t => DOOR.test(t.name));
  let kind = v.kind;
  if (kind === 'closed') kind = door ? 'door' : 'blocked';
  else if (kind === 'shut' && door) kind = 'door';
  else if (kind === 'opening without a floor on both sides') kind = 'drop';
  return { kind, walkable: kind === 'doorway' || (kind === 'door' && (locked === undefined ? null : !locked && v.stepInM != null && Math.max(v.stepInM, v.stepOutM) <= 0.45)), ...(kind === 'door' && locked !== undefined ? { locked, door: doors.get(String(known[0].entity)).id } : {}), fitsM: v.widthM, stepM: v.stepM, ...(v.stepInM == null ? {} : { highestStepM: Math.max(v.stepInM, v.stepOutM) }), ...(kind === 'step' ? { stepInM: v.stepInM } : {}), standAt: v.standAt, standRoom: v.standRoom, floorOutZ: v.floorOutZ,
    ...(kind === 'door' ? { closedBy: door.name } : kind === 'blocked' && things.length ? { blockedBy: things[0].name } : {}) };
}

export function install(ctx) {
  const { op, me, GtaError, point, files } = ctx;
  const nameOf = m => files?.modelName?.(m) || null;
  const clampM = v => Math.min(60, Math.max(0.2, v));
  const measure = o => op('world.opening', { at: o.pos, out: o.out, widthM: clampM(o.widthM), heightM: clampM(o.heightM) });

  async function openings(where = me, { radius = 20, max = 12, walkable, interior, settleS = 5 } = {}) {
    if (!(radius > 0 && radius <= 200)) throw new GtaError('world.openings: radius is 1 to 200 m.');
    if (!Number.isInteger(max) || max < 1 || max > 60) throw new GtaError('world.openings: max is 1 to 60.');
    if (!(settleS >= 0 && settleS <= 20)) throw new GtaError('world.openings: settleS is 0 to 20 seconds.');
    let list, at;
    const id = interior || (where && typeof where === 'object' && where.kind === 'interior' ? where.id : null);
    if (id) { list = openingsOf(String(id)); at = await me.pos(); list = list.map(o => ({ ...o, distanceM: round(Math.hypot(...o.pos.map((v, i) => v - at[i]))) })).sort((a, b) => a.distanceM - b.distanceM); }
    else { at = Array.isArray(where) ? where : await point(where); list = openingsNear(at, radius); }
    const filed = list.length, found = survey(ctx.s?.h?.game_build)?.openings || {}, mine = await me.pos(), out = [];
    let measured = 0;
    // Only where there is something near enough to measure.
    const early = (ctx.arrivedAt?.() ?? 0) + settleS * 1000 - Date.now();
    if (early > 0 && list.some(o => Math.hypot(o.pos[0] - mine[0], o.pos[1] - mine[1]) < 80)) await ctx.sleep(early);
    let records = null;  // read once, when something stands in an opening
    const doorsAround = async () => new Map((await op('door.list', { center: mine, radius: 100, max: 512 }).catch(() => ({ doors: [] }))).doors.filter(d => d.entity).map(d => [String(d.entity), d]));
    // Walls and floors are there only around the player. Eight at a time: the addon answers them within a frame or two.
    for (let i = 0; i < list.length && out.length < max; i += 8) {
      const part = list.slice(i, i + 8);
      const seen = await Promise.all(part.map(o => (Math.hypot(o.pos[0] - mine[0], o.pos[1] - mine[1]) < 80 ? measure(o) : null)));
      if (!records && seen.some(v => v?.things?.length)) records = await doorsAround();
      for (const [k, o] of part.entries()) {
        if (out.length >= max) break;
        const base = { pos: o.pos, outDeg: headingOut(o.out), widthM: o.widthM, heightM: o.heightM, sillM: o.sillM, interior: o.id, distanceM: o.distanceM };
        const v = seen[k]; let row = null;
        if (v && v.collisionLoaded !== false && v.interiorReady !== false) { row = { ...readOpening(v, nameOf, records || undefined), ...base, from: 'measured now' }; measured++; }
        if (!row) {
          const s = found[openingKey(o)];
          row = s ? { kind: s.kind, walkable: s.walkable, stepM: s.stepM, standAt: s.standAt, ...(s.closedBy ? { closedBy: s.closedBy } : {}), ...(s.locked === undefined ? {} : { locked: s.locked }), ...(s.blockedBy ? { blockedBy: s.blockedBy } : {}), ...base, from: 'the survey of this build' }
            : { kind: { door: 'door', opening: 'doorway or tall window', elevator: 'elevator door', window: 'window' }[o.files], walkable: o.files === 'door' ? true : o.files === 'opening' ? null : false, ...base, from: 'the map files: not measured' };
        }
        if (walkable === undefined || row.walkable === walkable) out.push(row);
      }
    }
    return { openings: out, measured, filed };
  }
  return { into: { world: { openings } } };
}

// The player starts 2 m outside an opening, facing in, and "forward" is held: a straight walk, with no navigation that
// could find a way round. Where they are is read ten times a second: on which side of the opening, and where along it
// they crossed. The same walk at a closed window is the control: they come up to it and stay outside.
const WALK = `
  const walkIn = async first => {
    let o = first;
    const a = o.outDeg * Math.PI / 180, n = [-Math.sin(a), Math.cos(a)], mid = [o.standAt[0] - n[0], o.standAt[1] - n[1]];
    const side = p => (p[0] - mid[0]) * n[0] + (p[1] - mid[1]) * n[1], across = p => (p[1] - mid[1]) * n[0] - (p[0] - mid[0]) * n[1];
    // The place is loaded and this is a few steps away. A teleport, which watches the landing for two seconds, only where they do not stand at once.
    const start = [mid[0] + n[0] * 2, mid[1] + n[1] * 2, o.standAt[2]], off = async () => Math.abs((await me.pos())[2] - 1 - start[2]) > 0.3;
    await me.setPos([start[0], start[1], start[2] + 1]); await sleep(400); if (await off()) await me.teleport(start, { layer: "nearest" });
    await me.setHeading((o.outDeg + 180) % 360); await me.face([mid[0] - n[0] * 3, mid[1] - n[1] * 3, o.standAt[2] + 1]); await sleep(300);
    // Measured again from here: stairs, posts and doors may come in only near by. What it is from here counts.
    const level = (await me.pos())[2] - 1 - o.standAt[2]; if (Math.abs(level) > 0.6) return { kind: o.kind, interior: o.interior, pos: o.pos, skipped: "nothing to stand on in front of it at its level: " + level.toFixed(1) + " m off", cameUp: false };
    const again = (await world.openings(o.pos, { radius: 2, max: 12, settleS: 1.5 })).openings.find(x => x.interior === o.interior && Math.hypot(...x.pos.map((v, i) => v - o.pos[i])) < 0.1 && x.from === "measured now");
    if (again) o = { ...again, was: first.kind };
    const from = side(await me.pos()); let last = from, crossedAt = null, nearest = from, done = false; const walk = [], t0 = Date.now();
    const r = v => v === null ? null : Math.round(v * 100) / 100;
    const held = me.press("forward", { seconds: 2.8 }).finally(() => { done = true; });
    while (!done) { const q = await me.pos(), s = side(q); if (last > 0 && s <= 0) crossedAt = across(q); last = s; nearest = Math.min(nearest, s); walk.push([Date.now() - t0, r(s), r(across(q)), r(q[2] - 1 - o.standAt[2])]); await sleep(100); }
    await held;
    // How they went, for a doorway that was not walked through: ms, metres before the opening, across it, above its floor.
    if (o.kind === "doorway" && last >= -0.4) { const p = await me.pos(), hits = [];
      for (const z of [-0.7, -0.3, 0.1, 0.6]) for (const s of [-0.25, 0, 0.25]) { const a = [p[0] - n[1] * s, p[1] + n[0] * s, p[2] + z], b = [a[0] - n[0] * 1.2, a[1] - n[1] * 1.2, a[2]]; const h = await world.raycast(a, b, { ignore: me, solid: true }), seen = await world.raycast(a, b, { ignore: me }); if (h.hit) hits.push([z, s, r(h.distanceM), seen.hit ? r(seen.distanceM) : "a line of sight meets nothing", h.entity ? h.entityKind + " " + (await h.entity.model().catch(() => "")) : "map"]); }
      log("in front of them", JSON.stringify(hits), "again", JSON.stringify((await world.openings(o.pos, { radius: 3, max: 6 })).openings.map(x => [x.kind, x.pos, x.fitsM, x.closedBy]))); }
    if (o.kind === "doorway" && last >= -0.4) log("stopped", o.interior, JSON.stringify(o.pos), JSON.stringify(walk.filter((_, i) => i % 3 === 0)));
    return { kind: o.kind, ...(o.was !== o.kind ? { was: o.was } : {}), closedBy: o.closedBy, blockedBy: o.blockedBy, locked: o.locked, walkable: o.walkable, door: o.door, interior: o.interior, fitsM: o.fitsM, sillM: o.sillM, stepM: o.stepM, highestStepM: o.highestStepM, from: r(from), to: r(last), crossedAt: r(crossedAt),
      through: last < -0.4 && crossedAt !== null && Math.abs(crossedAt) < o.widthM / 2 + 0.3, cameUp: from - nearest > 0.8, stayedOut: nearest > 0 };
  };
  // Not started (something stands between, or the key was not taken): once more. Still not: it says nothing of the opening.
  const tryIn = async o => { let w = await walkIn(o); if (!w.cameUp && !w.skipped) w = await walkIn(o); return w; };
  // A door that is not locked and did not give way to a push (it slides): opened as an agent would, and walked at again.
  const tryDoor = async o => {
    const w = await tryIn(o); if (!(w.kind === "door" && w.walkable && w.cameUp && !w.through)) return w;
    const d = await world.door(w.door), opened = await d.open();
    // It may slide over half of the opening only: measured again, standAt is in front of the part that is open now.
    const open = (await world.openings(o.pos, { radius: 2, max: 12, settleS: 0 })).openings.find(x => x.interior === o.interior && Math.hypot(...x.pos.map((v, i) => v - o.pos[i])) < 0.1);
    try { return { ...await walkIn(open || o), kind: "door", walkable: true, closedBy: w.closedBy, openedByCall: opened.state }; } finally { await d.release().catch(() => {}); }
  };
  const sample = async (at, kinds, n) => { await me.teleport(at); await sleep(1000); const { openings } = await world.openings(me, { radius: 45, max: 60 });
    return openings.filter(o => o.from === "measured now" && kinds.includes(o.kind) && o.standRoom >= 6 && o.widthM > 0.8 && o.heightM > 0.8 && Math.abs(o.standAt[2] + 1 - at[2]) < 3).slice(0, n); };`;
const SPOTS = [['Parlor Apts', [-1331.7, 708.3, 4.7]], ['a house by the lake', [-6502, 3786, 11]], ['H J Edwards Airport', [-5939.2, -2415.9, 2.6]]];
export const checks = SPOTS.map(([where, at]) => ({
  name: `game: the player walks in through the doorways of ${where} and not through its closed windows`, in: ['game'], changes: true, timeoutS: 120, code: `${WALK}
      const home = await me.pos();
      try {
        const doors = await sample(${JSON.stringify(at)}, ["doorway", "door"], 6), panes = await sample(${JSON.stringify(at)}, ["window", "shut"], 6), went = [], stopped = [];
        for (const o of doors) if (went.filter(w => w.cameUp).length < 5) went.push(await tryDoor(o)); for (const o of panes) if (stopped.filter(w => w.cameUp).length < 2) stopped.push(await tryIn(o));
        const all = [...went, ...stopped], tried = all.filter(w => w.cameUp && (w.kind === "doorway" || (w.kind === "door" && w.walkable === true))), met = all.filter(w => w.cameUp && (["window", "shut", "blocked"].includes(w.kind) || (w.kind === "door" && w.walkable === false)));
        log(JSON.stringify(went)); log(JSON.stringify(stopped));
        await expect("ways in, and closed windows and doors, the player came up to: " + tried.length + ", " + met.length + " of " + all.length, tried.length >= 2 && met.length >= 1);
        await expect("each doorway and each door called walkable was walked through, and crossed between its sides", tried.every(w => w.through));
        await expect("at each window, and each door that is locked or over a ledge, they came up to it and stayed outside", met.every(w => w.stayedOut && !w.through));
        await expect("what stands in an opening is named", all.every(w => (w.kind === "door" ? w.closedBy : w.kind === "blocked" ? w.blockedBy : true)));
      } finally { await me.teleport(home); } return true` })).concat([{
  name: 'game: the player does not get up the ledges that world.openings calls no way in', in: ['game'], changes: true, timeoutS: 120, code: `${WALK}
      const home = await me.pos();
      try {
        // A bare ledge at a row of shops, and one under a door that is not locked: that door is opened first, so that it is the
        // ledge that stops them and not the door.
        const went = [];
        for (const at of [[-1473, 2751, 10], [-6502, 3786, 11]]) for (const o of (await sample(at, ["step", "door"], 12)).filter(o => (o.kind === "step" ? o.stepInM >= 0.55 : o.locked === false && !o.walkable)).slice(0, 2)) {
          const d = o.kind === "door" ? await world.door(o.door) : null, opened = d && await d.open();
          try { const w = await tryIn(o); went.push({ ...w, asked: o.kind, ...(opened ? { doorOpen: opened.open } : {}) }); } finally { if (d) await d.release().catch(() => {}); }
        }
        const met = went.filter(w => w.cameUp && (w.asked === "step" || w.doorOpen > 0.8)); log(JSON.stringify(went));
        await expect("ledges the player came up to: " + met.length + " of " + went.length, met.length >= 2);
        await expect("none was walked up, and none is called walkable, with its door open either", met.every(w => !w.through && !w.walkable));
      } finally { await me.teleport(home); } return true` }]);
