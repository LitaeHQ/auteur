// The way out of an arrival point, looked for harder than world.footing does: tools/data/survey-arrivals.mjs ways runs this
// in the game at the points where footing reached open ground only, or nothing.
//
//   1. the doorway the point lies at: walked through by the player, with "forward" held. A door that the game keeps
//      locked is opened with door.open() and walked through then, which is said (openedByCall),
//      and counts only where nothing below is found.
//   2. roads and doorways around, many instead of the nearest one: over the nearest there may be a flyover or a fence.
//   3. a way in legs: the game answers for some 150 m around the player only. Each leg starts where the last one ended.
//
//   4. a lift of the game's own: called, stepped into, ridden, and the way sought from the floor it goes to (way.lift).
//   5. over the water, for ships and islets: a boat is put at the water's edge, boarded and driven off (way.to: boat).
//
// WAYS is code of the language: it defines leave(), which moves the player and returns { way, tried, doors }.
export const WAYS = `
  const f32 = (b, i) => { const u = new Uint8Array(4); for (let k = 0; k < 4; k++) u[k] = parseInt(b.hex.substr((i + k) * 2, 2), 16); return new DataView(u.buffer).getFloat32(0, true); };
  const flat = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]), r1 = v => Math.round(v * 10) / 10;
  const roadsAround = async (p, R) => { const s = R / 12, q = [];
    for (let i = -12; i <= 12; i++) for (let j = -12; j <= 12; j++) q.push([p[0] + i * s, p[1] + j * s, p[2]]);
    const m = new Map();
    for (let i = 0; i < q.length; i += 125) for (const x of await native.batch(q.slice(i, i + 125).map(a => ({ name: "GET_CLOSEST_VEHICLE_NODE_WITH_HEADING", args: [a, { buf: 24 }, { buf: 8 }, 1, 3.0, false] }))))
      if (x?.bufs && (x.value === true || x.value === 1)) { const n = [0, 4, 8].map(k => f32(x.bufs[0], k)); m.set(n.map(Math.round).join(), n); }
    return [...m.values()].sort((a, b) => flat(a, p) + 3 * Math.abs(a[2] - p[2]) - flat(b, p) - 3 * Math.abs(b[2] - p[2])); };
  const apart = (list, d, n) => { const out = []; for (const x of list) { if (out.length >= n) break; if (out.every(o => flat(o, x) >= d)) out.push(x); } return out; };
  // Straight through one opening, from the side the player is on. The door swings or slides by the game's own rules.
  const cross = async (o, from) => {
    const a = o.outDeg * Math.PI / 180, n = [-Math.sin(a), Math.cos(a)], side = p => (p[0] - o.pos[0]) * n[0] + (p[1] - o.pos[1]) * n[1], along = p => (p[1] - o.pos[1]) * n[0] - (p[0] - o.pos[0]) * n[1];
    const s = side(from) >= 0 ? 1 : -1, far = [o.pos[0] - n[0] * s * 3, o.pos[1] - n[1] * s * 3, from[2]];
    await me.face(far); await me.setHeading((Math.atan2(-(far[0] - from[0]), far[1] - from[1]) * 180 / Math.PI + 360) % 360); await sleep(250);
    let done = false, last = side(await me.pos()) * s, at = null; const begin = last;
    const held = me.press("forward", { seconds: 2.6 }).finally(() => { done = true; });
    while (!done) { const q = await me.pos(), v = side(q) * s; if (last > 0 && v <= 0) at = along(q); last = v; await sleep(80); }
    await held; const end = await me.pos();
    return { through: last < -0.4 && at !== null && Math.abs(at) < o.widthM / 2 + 0.3 && Math.abs(end[2] - from[2]) < 1.5, from: r1(begin), to: r1(last), end: end.map(r1) };
  };
  // From one of the points reached on foot: water within reach, a way on foot to its edge, a boat put there, boarded by
  // the game's own task and driven off. The boat is ours: that is said, and nothing here is called a foot route.
  const byBoat = async froms => { let why = "no water within 60 m";
    for (const f of froms.slice().reverse().slice(0, 3)) { let wet = null;
      for (const r of [8, 15, 25, 40, 60]) { for (let i = 0; i < 10 && !wet; i++) { const x = f[0] + r * Math.cos(i * Math.PI / 5), y = f[1] + r * Math.sin(i * Math.PI / 5), g = await world.surfaces([x, y]).catch(() => null), L = g?.layers || [], w = L.find(l => l.kind === "water");
          if (w && !L.some(l => l.kind !== "water" && l.z > w.z - 1.2)) wet = [x, y, w.z]; } if (wet) break; }
      if (!wet) continue;
      await me.teleport([f[0], f[1], f[2] - (f === froms[0] ? 1 : 0)], { layer: "nearest" });
      // Water is no ground to walk on: a way to the shore on the line to it, as near as one leads.
      const own = (await me.pos()).map((v, i) => (i === 2 ? v - 1 : v)); let w = { points: [], lengthM: 0 }, e = own;
      for (const k of [1, 0.85, 0.7, 0.5]) { const x = own[0] + (wet[0] - own[0]) * k, y = own[1] + (wet[1] - own[1]) * k, L = (await world.surfaces([x, y]).catch(() => null))?.layers || [], l = L.filter(l => l.kind !== "water").sort((a, b) => Math.abs(a.z - own[2]) - Math.abs(b.z - own[2]))[0], v = await world.path(me, [x, y, (l ? l.z : wet[2]) + 1]), q = v.points?.at(-1); if (q && flat(q, wet) < flat(e, wet) - 1) { e = q; w = v; } if (flat(e, wet) < 8) break; }
      if (flat(e, wet) > 25) { why = "the way on foot ends " + r1(flat(e, wet)) + " m from the water"; continue; }
      const boat = await spawn.vehicle("dinghy", { at: [wet[0], wet[1], wet[2] + 0.5], inside: false });
      try { if (w.points?.length) await me.teleport(e, { layer: "nearest" }); await sleep(800);
        await native.call("TASK_ENTER_VEHICLE", me, boat, 14000, -1, 2, 1); await until(cond.inSeat(boat, -1, me), { timeout: 14000 }).catch(() => {});
        if (!await me.vehicle()) { why = "a boat lay " + r1(flat(e, wet)) + " m from the end of the way, and the player did not get in"; continue; }
        const a = await boat.pos(); await me.press("accelerate", { seconds: 6 }); const b = await boat.pos(), sailedM = r1(flat(a, b));
        if (sailedM < 20) { why = "boarded, but it went only " + sailedM + " m"; continue; }
        return { way: { to: "boat", lengthM: r1(w.lengthM + flat(e, wet)), walkM: r1(w.lengthM), swamOrJumpedM: r1(flat(e, wet)), sailedM, pos: wet.map(r1) } };
      } finally { await me.teleport(e, { layer: "nearest" }).catch(() => {}); await boat.delete().catch(() => {}); } }
    return { why }; };
  // The game's own lifts: a door model stands on each floor, and only some have a car. Called to this floor, stepped into on
  // foot, sent to the next one, and the player's own height read. A door without a car is a picture of a lift.
  const byLift = async p => { const own = (await world.scan({ radius: 30, kinds: "objects" })).objects.filter(o => /elevator_door/i.test(o.label || "")); let why = null, moved = false;
    for (const o of own.slice(0, 4)) { const q = await o.pos(); if (Math.abs(q[2] - p[2] + 1) > 1.6) continue;
      const id = await native.call("_FIND_ELEVATOR_AT_COORDS", q), car = id ? await native.call("_GET_CAR_ENTITY_OF_ELEVATOR", id).catch(() => null) : null, c = car?.pos ? await car.pos().catch(() => null) : null;
      if (!c || flat(c, q) > 3) { why = (o.label || "a lift door") + ": a door with no car behind it" + (c ? " (the nearest car is " + r1(flat(c, q)) + " m away)" : ""); continue; }
      const w = await world.path(me, [c[0], c[1], p[2]]), e = w.points?.at(-1); if (!e || flat(e, c) > 4) { if (flat(p, c) > 3) { why = "no way on foot to the lift"; continue; } }
      const front = e && flat(e, c) <= 4 ? e : [p[0], p[1], p[2] - 1]; await me.teleport(front, { layer: "nearest" }); moved = true;
      const ratio = () => native.call("_GET_OPEN_RATIO_OF_ELEVATOR_DOORS", id), h = async () => (await car.pos())[2]; let mine = null; const at = {};
      const now = Number(await native.call("_GET_CURRENT_FLOOR_OF_ELEVATOR", id)), here = Math.abs(await h() + 1 - p[2]) < 0.8;
      // The car shuts its doors for some seconds before it moves: standing still says nothing until then.
      for (const f of here ? [now] : [0, 1, 2, 3].filter(f => f !== now)) { await native.call("_CALL_ELEVATOR_TO_FLOOR", id, f, true); for (let i = 0; i < 22 && Math.abs(await h() + 1 - p[2]) >= 0.8; i++) await sleep(500); at[f] = r1(await h()); if (Math.abs(await h() + 1 - p[2]) < 0.8) { mine = f; break; } }
      if (mine === null) { why = "its car does not come to this floor: " + JSON.stringify(at); continue; }
      for (let i = 0; i < 10 && await ratio() < 0.8; i++) await sleep(400);
      const open = await ratio(); if (open < 0.6) { why = "its car came, and the doors stayed shut (" + r1(open) + ")"; continue; }
      await me.face([c[0], c[1], p[2]]); await me.setHeading((Math.atan2(front[0] - c[0], c[1] - front[1]) * 180 / Math.PI + 360) % 360); await sleep(200);
      // The car's own point is its door sill, and whoever stands there holds the doors open: a metre further in.
      const len = flat(front, c) || 1, din = [(c[0] - front[0]) / len, (c[1] - front[1]) / len], deep = q => (q[0] - c[0]) * din[0] + (q[1] - c[1]) * din[1], isIn = async () => (await native.call("_IS_ENTITY_IN_ELEVATOR", id, me)) === true;
      for (let i = 0; i < 10 && !(await isIn() && deep(await me.pos()) > 0.7) && deep(await me.pos()) < 1.1; i++) await me.press("forward", { seconds: 0.35 });
      if (!await isIn()) { why = "the player did not get into the car (" + r1(flat(await me.pos(), c)) + " m off)"; continue; }
      for (const f of mine ? [mine - 1, 0, mine + 1] : [1, 2]) { await native.call("_CALL_ELEVATOR_TO_FLOOR", id, f, true); for (let i = 0; i < 28 && Math.abs((await me.pos())[2] - p[2]) < 2; i++) await sleep(500); if (Math.abs((await me.pos())[2] - p[2]) >= 2) { mine = [mine, f]; break; } }
      let z = (await me.pos())[2]; for (let i = 0; i < 20; i++) { await sleep(500); const y = (await me.pos())[2]; if (Math.abs(y - z) < 0.02) break; z = y; }
      const rodeM = r1((await me.pos())[2] - p[2]); if (!Array.isArray(mine) || Math.abs(rodeM) < 2) { why = "in the car, and it did not leave this floor"; continue; }
      for (let i = 0; i < 10 && await ratio() < 0.8; i++) await sleep(400);
      const inCar = await me.pos(), l = flat(front, c) || 1, d = [(front[0] - c[0]) / l, (front[1] - c[1]) / l];
      for (const s of [1, -1]) { const to = [inCar[0] + d[0] * s * 3, inCar[1] + d[1] * s * 3, inCar[2]]; await me.face(to); await me.setHeading((Math.atan2(inCar[0] - to[0], to[1] - inCar[1]) * 180 / Math.PI + 360) % 360); await sleep(200); await me.press("forward", { seconds: 1.8 });
        const at2 = await me.pos(), gone = -deep(at2) * s; if (gone > (s > 0 ? 0.7 : 2.6) && !await isIn()) return { at: at2, lift: { door: o.label, floors: mine, rodeM, walkM: r1(w.lengthM || flat(front, p)) } }; }
      why = "rode " + rodeM + " m, and did not get out of the car"; }
    return why ? { why, moved } : null; };
  const leave = async (doorsFar, budgetMs = 34000) => {
    const t0 = Date.now(), left = () => budgetMs - (Date.now() - t0), p = await me.pos(), tried = [], doors = []; let byCall = null;
    const back = () => me.teleport([p[0], p[1], p[2] - 1], { layer: "nearest" });
    const near = (await world.openings(me, { radius: 30, max: 40, settleS: 2 })).openings.filter(o => o.from === "measured now" && ["door", "doorway"].includes(o.kind) && Math.abs(o.pos[2] - p[2] + 1) < 1.3);
    const seen = [];
    for (const o of near) { if (left() < 14000 || seen.length >= 4) break; if (seen.some(q => flat(q, o.pos) < 0.6)) continue; seen.push(o.pos);
      const a = o.outDeg * Math.PI / 180, n = [-Math.sin(a), Math.cos(a)], s = (p[0] - o.pos[0]) * n[0] + (p[1] - o.pos[1]) * n[1] >= 0 ? 1 : -1, pre = [o.pos[0] + n[0] * s * 1.3, o.pos[1] + n[1] * s * 1.3, p[2]];
      const row = { interior: o.interior, kind: o.kind, closedBy: o.closedBy, locked: o.locked, distanceM: r1(flat(o.pos, p)) }; let lengthM = flat(pre, p), at = p; doors.push(row);
      if (flat(o.pos, p) > 3) { const w = await world.path(me, pre);
        if (w.walkable) { lengthM = w.lengthM; await me.teleport([pre[0], pre[1], pre[2] - 1], { layer: "nearest" }); at = await me.pos(); }
        // Some interiors have no navigation at all: straight to it on foot then, when nothing stands between.
        else { const clear = async z => !(await world.raycast([p[0], p[1], p[2] + z], [pre[0], pre[1], p[2] + z], { ignore: me, solid: true })).hit; if (flat(pre, p) > 25 || !await clear(0) || !await clear(-0.5)) { row.result = "no way to it"; continue; }
          for (let i = 0; i < 8 && flat(await me.pos(), pre) > 0.8; i++) { const q = await me.pos(); await me.setHeading((Math.atan2(q[0] - pre[0], pre[1] - q[1]) * 180 / Math.PI + 360) % 360); await me.face([pre[0], pre[1], q[2]]); await me.press("forward", { seconds: Math.min(3, Math.max(0.3, flat(q, pre) / 1.8)) }); }
          at = await me.pos(); if (flat(at, pre) > 1.2) { row.result = "walked towards it, stopped " + r1(flat(at, pre)) + " m before it"; await back(); continue; } row.onFoot = true; lengthM = flat(pre, p); } }
      let w = o.locked ? { through: false } : await cross(o, at), opened;
      if (!w.through && o.kind === "door" && o.door) { const d = await world.door(o.door).catch(() => null);
        if (d) { try { await me.teleport([at[0], at[1], at[2] - 1], { layer: "nearest" }); opened = (await d.open()).state; w = await cross(o, at); } catch (e) { row.error = e.message.slice(0, 120); } finally { await d.release().catch(() => {}); } } }
      row.result = w.through ? "walked through" : "not passed"; row.walk = [w.from, w.to];
      if (w.through && !(opened && byCall)) { const i = await world.interior(me).catch(() => null); const way = { to: "doorway", lengthM: r1(lengthM), walked: true, ...(opened ? { openedByCall: true, wasLocked: o.locked === true } : {}), door: o.closedBy || null, beyond: i?.interior?.name || i?.interior?.nameHash || (i?.inside ? "an interior" : "outside") };
        // A door that only a call opened is no way on foot by itself: kept, while roads and other doorways are looked for.
        if (!opened) return { way, tried, doors }; byCall = way; }
      await back(); }
    const reach = async (from, t) => { const w = await world.path(me, [t.pos[0], t.pos[1], t.pos[2] + 1]).catch(e => ({ reason: e.message })), end = w.points?.at(-1); const short = end ? Math.hypot(end[0] - t.pos[0], end[1] - t.pos[1], end[2] - t.pos[2]) : Infinity;
      return { ok: short < (t.to === "road" ? 8 : 2), w, end, short }; };
    const targets = async (q, asked) => { const roads = apart((await roadsAround(q, 300)).filter(a => !asked.some(b => flat(a, b) < 25)), 35, 5).map(pos => ({ to: "road", pos })), ds = apart(doorsFar.filter(d => flat(d, q) < 160 && Math.abs(d[2] - q[2]) < 12 && flat(d, p) > 3 && !asked.some(b => flat(d, b) < 3)).sort((a, b) => flat(a, q) - flat(b, q)), 6, 3).map(pos => ({ to: "doorway", pos }));
      return [...roads, ...ds].sort((a, b) => flat(a.pos, q) - flat(b.pos, q)); };
    const overland = async (start, spare) => { let here = start, total = 0, goal = null, goals = []; const legs = [], been = [start], asked = [];
    while (left() > spare && legs.length < 14) {
      for (const t of await targets(here, asked)) { if (left() < 2500) break; asked.push(t.pos); const r = await reach(here, t);
        if (r.ok) return { way: { to: t.to, lengthM: r1(total + r.w.lengthM), pos: t.pos.map(r1), ...(legs.length ? { legs: legs.length + 1, via: legs } : {}) }, total, legs };
        tried.push([t.to, t.pos.map(Math.round), r.end ? r1(r.short) + " m short" : r.w.reason || "none"]); }
      if (!goal) { const all = [...(await roadsAround(start, 700)), ...(await roadsAround(start, 2500))].filter(a => !tried.some(t => flat(t[1], a) < 40)), d = doorsFar.filter(d => flat(d, start) > 30); goals = apart([...all, ...d].sort((a, b) => flat(a, start) - flat(b, start)), 150, 6); goal = goals.shift(); if (!goal) { tried.push(["nothing to walk to within 2500 m"]); break; } }
      const dir = Math.atan2(goal[1] - here[1], goal[0] - here[0]); let best = null;
      for (const [d, k] of [[100, 0], [100, 0.7], [100, -0.7], [45, 0], [45, 1.2], [45, -1.2], [45, 2.2], [45, -2.2]]) { if (left() < 2500) break;
        const g = await world.surfaces([here[0] + d * Math.cos(dir + k), here[1] + d * Math.sin(dir + k)]).catch(() => null), z = g?.layers?.filter(l => l.standable !== false && l.kind !== "water").map(l => l.z).sort((a, b) => Math.abs(a - here[2]) - Math.abs(b - here[2]))[0];
        if (z === undefined) continue; const w = await world.path(me, [here[0] + d * Math.cos(dir + k), here[1] + d * Math.sin(dir + k), z + 1]).catch(() => null), e = w?.points?.at(-1);
        if (!e || w.lengthM < 15 || been.some(b => flat(b, e) < 12)) continue;
        if (!best || flat(e, goal) < flat(best.e, goal)) best = { e, w }; if (flat(best.e, goal) < flat(here, goal) - 30) break; }
      if (!best) { tried.push(["leg " + (legs.length + 1), here.map(Math.round), "no leg leads on"]); if (legs.length && goals.length) { goal = goals.shift(); continue; } break; }
      total += best.w.lengthM; legs.push(best.e.map(r1)); been.push(best.e);
      try { await me.teleport(best.e, { layer: "nearest" }); } catch (e) { tried.push(["leg", best.e.map(Math.round), e.message.slice(0, 120)]); break; }
      here = await me.pos(); if (Math.hypot(here[0] - best.e[0], here[1] - best.e[1], here[2] - 1 - best.e[2]) > 2.5) { tried.push(["leg", best.e.map(Math.round), "not set down at its end"]); break; }
      await sleep(500);
    }
    return { way: null, total, legs }; };
    // A lift within reach is asked first where nothing else is on this floor: it is short, and says no at once.
    const lifted = await byLift(p).catch(e => ({ why: e.message.slice(0, 160) }));
    if (lifted?.at) { const o = await overland(lifted.at, 1000); if (o.way) return { way: { ...o.way, lengthM: r1(o.way.lengthM + lifted.lift.walkM), lift: lifted.lift }, tried: tried.slice(-14), doors }; tried.push(["from the floor the lift went to", lifted.lift]); }
    else if (lifted) tried.push(["lift", lifted.why]);
    if (lifted?.at || lifted?.moved) await back();
    const { way: found, total, legs } = await overland(p, 3000);
    if (found) return { way: found, tried, doors };
    // No way over land at all: over the water, when a boat can lie beside the end of a way on foot.
    if (!byCall && left() > -12000) { const b = await byBoat([p, ...legs]).catch(e => ({ error: e.message.slice(0, 160) })); if (b?.way) return { way: { ...b.way, ...(legs.length ? { via: legs } : {}) }, tried: tried.slice(-14), doors }; if (b) tried.push(["boat", b.error || b.why]); }
    return { way: byCall, tried: tried.slice(-14), doors, ...(legs.length ? { gotM: r1(total), legs } : {}) };
  };`;
