// The checks that belong to no module of the language: the core (entities, waits, jobs, spawning, driving). Written like the
// `checks` of a module and kept apart from tools/check/verify.mjs, so that tools/data/coverage.mjs can tell whether a pass on file
// was of the check as it stands now.
// in: where it can run ('sim', 'game'; default both).
export const CORE_CHECKS = [
  { name: 'attachment', in: ['sim'], code: 'await shot(); return true', image: true },
  { name: 'entity roundtrip and vehicle shorthand', code: 'const [v] = await facts.vehicles({limit:1}); const handle = await native.PLAYER_PED_ID(); const p = await entity(handle); return v.kind === "vehicle" && (await p.isPlayer()) && (await p.exists())' },
  { name: 'wardrobe by piece and body controls', in: ['sim'], code: 'const [piece] = await facts.find("black mini skirt",{kinds:["clothing"],limit:1}); const result = await wardrobe.wear(piece); const worn = (await metaped.components(me)).value.components.some(c => c.item.toLowerCase() === piece.id.toLowerCase()); const listed = (await wardrobe.wearing()).length; const control = Object.keys((await me.body()).value.values)[0]; await wardrobe.body({ [control]: 0.4 }); const set = (await me.body()).value.values[control]; await wardrobe.takeOff(piece); const off = !(await metaped.components(me)).value.components.some(c => c.item.toLowerCase() === piece.id.toLowerCase()); await wardrobe.body({ [control]: 0 }); log(piece.name, result, control, set); return result.on.includes(piece.name) && worn && listed > 0 && Math.abs(set - 0.4) < 0.01 && off' },
  { name: 'conditional job expiry', in: ['sim'], code: 'await game.every(0,[["GET_CLOCK_HOURS"]],{for:200,name:"expiry",until:cond.dead(me)}); await sleep(400); return (await game.job("expiry")).state==="timed_out"' },
  { name: 'flow', code: 'await sleep(60); log("hello"); await check("true is true", true); return (await check("a function", async () => 1 + 1 === 2))' },
  { name: 'game status and clock', changes: true, code: 'const s = await game.status(); const c = await game.clock(); await game.setClock((c.hours + 3) % 24, 15); const d = await game.clock(); await game.setClock(c.hours, c.minutes); return typeof s.build === "number" && d.minutes === 15 && d.hours === (c.hours + 3) % 24' },
  { name: 'a notice is accepted, and the log gives the lines asked for', changes: true, code: 'await game.notify("Auteur check"); const l = await game.log({ lines: 5 }), one = await game.log({ lines: 1 }); return l.length > 0 && l.length <= 5 && one.length === 1 && l.every(x => typeof x === "string")' },
  { name: 'me', code: 'const i = await me.info(); const w = await me.where(); return i.exists && i.pos.length === 3 && typeof i.health === "number" && Array.isArray(w.areas) && (await me.distance(i.pos)) < 1' },
  { name: 'scan', code: 'const w = await world.scan({ radius: 250 }); const v = await world.vehicles(250); const p = await world.peds(250), few = await world.scan({ radius: 1 }); log(w.vehicles.length, "vehicles", w.peds.length, "peds"); return w.me.pos.length === 3 && w.vehicles.every(x => x.seen.distanceM <= 250 && typeof x.seen.speedKmh === "number") && Math.abs(v.length - w.vehicles.length) <= 3 + w.vehicles.length / 10 && Math.abs(p.length - w.peds.length) <= 3 + w.peds.length / 5 && few.vehicles.length + few.peds.length <= w.vehicles.length + w.peds.length'  /* traffic comes and goes between two reads */ },
  { name: 'scan reaches past one list', in: ['sim'], code: 'const near = await world.scan({ radius: 300, hops: 0 }); const wide = await world.scan({ radius: 300, hops: 2 }); log(near.vehicles.length, "then", wide.vehicles.length); return wide.vehicles.length > near.vehicles.length' },
  { name: 'natives', code: 'const [a, b] = await native.batch([["GET_CLOCK_HOURS"], ["GET_ENTITY_HEALTH", me]]); const one = await native.GET_ENTITY_COORDS(me, false); const f = native.find("entity coords"); const i = native.info("GET_ENTITY_COORDS"); return typeof a === "number" && typeof b === "number" && one.length === 3 && f.length > 0 && /ran here|trusted/.test(i.trust)' },
  { name: 'entity natives as methods', code: 'const h = await me.$.GET_ENTITY_HEALTH(); const up = await me.$.getEntityHeightAboveGround(false); return typeof h === "number" && typeof up === "number"' },
  { name: 'facts', code: 'const top = await facts.query("vehicle", { where: { class: "motorcycle" }, sort: "-topSpeedKmh", select: ["topSpeedKmh", "price"], limit: 3 }); const ex = await facts.query("vehicle", { where: { topSpeedKmh: [">", 200] }, sort: "price", limit: 2, explain: true }); const s = await facts.schema("vehicle"); const n = await facts.count("vehicle", { by: "class" }); const near = await facts.query("interior", { near: me, limit: 2 }); log(top.map(v => v.name + " " + v.topSpeedKmh)); return top.length === 3 && top[0].topSpeedKmh >= top[1].topSpeedKmh && ex.fields.topSpeedKmh.from === "files" && s.fields.class.values.motorcycle > 0 && n.motorcycle > 0 && near[0].distanceM <= near[1].distanceM && (await facts.get("vehicle", "emerus")).massKg > 0 && (await facts.find("rocket launcher")).length > 0' },
  { name: 'facts the game is asked for', code: '{const [rec]=await facts.vehicles({where:{class:"plane"},limit:1});await facts.vehicles({where:{id:rec.id},measure:true,select:["lengthM"]})} const big = await facts.query("vehicle", { where: { class: "plane" }, sort: "-lengthM", select: ["lengthM", "seatSlots"], limit: 3 }); log(big.map(v => v.name + " " + v.lengthM + " m")); return big.length > 0 && big[0].lengthM > 0' },
  { name: 'wiki', code: 'const hits = await wiki.search("airliner cabin"); const page = await wiki.page("Jet", { maxChars: 500 }); return hits.length > 0 && page.text.length > 50' },
  { name: 'conditions in the game', code: 'const t0 = Date.now(); const r = await until.any({ never: cond.dead(me), clock: cond.native(["GET_CLOCK_HOURS"], ">=", 0) }, { timeout: 5000 }); const soft = await until.any({ never: cond.gone(me) }, { timeout: 300, soft: true }); const near = await until.near(me, await me.pos(), 5, { timeout: 2000 }); return r.fired === "clock" && soft.timedOut === true && near < 5' },
  { name: 'a wait does not hold other requests', code: 'const slow = until.any({ never: cond.gone(me) }, { timeout: 1500, soft: true }); const t0 = Date.now(); const h = await me.health(); const quick = Date.now() - t0; const r = await slow; log("a read during the wait took", quick, "ms"); return quick < 700 && r.timedOut' },
  { name: 'jobs and the HUD', changes: true, code: 'await game.every(0, [["GET_CLOCK_MINUTES"], ["GET_ENTITY_HEALTH", me]], { for: 4000, name: "verify-job", keep: 5 }); await game.hud(["Auteur check", "health {0}"], { for: 1500, name: "verify-hud", values: [["GET_ENTITY_HEALTH", me]] }); await sleep(500); const j = await game.job("verify-job"); const all = await game.jobs(); await game.stopJob("verify-job"); const after = await game.job("verify-job"); await game.stopJob("verify-hud"); log(j.ticks, "ticks"); return j.state === "running" && j.ticks > 5 && typeof j.last[1] === "number" && j.history.length === 5 && all.length >= 2 && after.state === "stopped"' },
  { name: 'a job that ends on a condition', changes: true, code: 'await game.every(0, [["GET_CLOCK_MINUTES"]], { for: 8000, name: "verify-until", until: { started: cond.native(["GET_ENTITY_HEALTH", me], ">", 0) } }); await sleep(300); const j = await game.job("verify-until"); return j.state === "fired" && j.fired === "started"' },

  { name: 'a spawn option that means one thing is taken for it, and one that means nothing is refused before anything is made', changes: true, code: `const p = await me.pos(), at = [p[0] + 9, p[1], p[2]], far = [];
for (const f of [() => spawn.vehicle("sultan", { pos: at, inside: false }), () => spawn.vehicle("sultan", { position: at, inside: false }), () => spawn.vehicle("sultan", { coords: at, inside: false }), () => spawn.vehicle("sultan", at)]) { const e = await f(); far.push(Math.round(await e.distance(at))); await e.delete(); }
const said = {}, before = (await spawn.recent()).length;
for (const [k, f] of Object.entries({ ped: () => spawn.ped("businessman", { zzz: 1 }), vehicle: () => spawn.vehicle("sultan", { zzz: 3 }), peds: () => spawn.peds("businessman", 2, { zzz: 1 }), model: () => spawn.model("prop", { zzz: 1 }) })) { try { await f(); said[k] = "made"; } catch (e) { said[k] = e.message; } }
log(far, said);
// One of the four puts the player in the car, which is gone by now.
await me.teleport(p, { exact: true });
return far.every(d => d < 6) && Object.values(said).every(m => /no option "zzz"/.test(m) && /Nothing was spawned/.test(m)) && (await spawn.recent()).length === before` },
  { name: 'what a named client addressed: a client nobody is has addressed nothing, and the name must be given', code: `let refused = ""; try { await game.addressed(""); } catch (e) { refused = e.message; }
const r = await game.addressed("nobody-" + Date.now());
log(refused, r);
return /client is the name/.test(refused) && Array.isArray(r.handles) && r.handles.length === 0 && r.dropped === 0` },
  { name: 'spawn a vehicle, seats', changes: true, code: 'const home0 = await me.pos(); try { return await (async () => { const car = await spawn.vehicle("emerus"); const seats = await car.seats(); await expect("I drive it", async () => (await me.seat()) === -1); await me.enter(car, "passenger"); const seat = await me.seat(); const type = await car.type(); const f = await car.facts(); const left = await me.leave(); const recent = await spawn.recent(); const gone = await car.delete(); log(seats.length, "seats", type, f && f.topSpeedKmh); return seats.length >= 2 && seat === 0 && type === "car" && left.onFoot && recent.length >= 1 && gone.deleted })(); } finally { try { await me.teleport(home0, { exact: true }); } catch { /* the check itself has answered */ } }' },
  { name: 'a seat that refuses says so', changes: true, in: ['sim'], code: 'const car = await spawn.vehicle("granger", { inside: false }); try { await car.put(me, 2); return "seat 2 took the ped" } catch (e) { return /didn.t take the ped/.test(e.message) } finally { await car.delete() }' },
  { name: 'spawn people, hand over the wheel', changes: true, code: 'const home0 = await me.pos(); try { return await (async () => { const car = await spawn.vehicle("granger"); const guard = await spawn.bodyguard(); const d = await guard.drive(car, { style: "calm" }); const mySeat = await me.seat(); const moving = await until.any({ moving: cond.faster(car, 5) }, { timeout: 15000, soft: true }); await guard.stopDriving(); await me.leave(); const ped = await spawn.ped((await facts.query("ped",{limit:1}))[0]); const livePed = await ped.exists(); log(d, mySeat, moving); await car.delete(); await guard.delete(); if (ped && ped.delete) await ped.delete(); return livePed && d.driving === "car" && mySeat === 0 && moving.fired === "moving" })(); } finally { try { await me.teleport(home0, { exact: true }); } catch { /* the check itself has answered */ } }' },
  { name: 'drive to a place and arrive', changes: true, in: ['sim'], code: 'const car = await spawn.vehicle("emerus"); const guard = await spawn.bodyguard(); const [x, y, z] = await car.pos(); const to = [x + 120, y + 60, z]; const d = await guard.drive(car, { to, speedKmh: 120 }); const r = await until.any({ arrived: cond.near(car, to, 15), wrecked: cond.dead(car) }, { timeout: 30000 }); await car.delete(); await guard.delete(); return d.moving && r.fired === "arrived"' },
  { name: 'a model is made at the heading asked for', changes: true, code: 'const p = await me.pos(); const [prop] = await facts.query("object", { query: "airport barrier", limit: 1 }); const thing = await spawn.model(prop.name, { at: [p[0] + 4, p[1], p[2]], heading: 70 }); try { const h = await thing.heading(); log(h); return Math.abs((h - 70 + 540) % 360 - 180) < 2 } finally { await thing.delete() }' },
  { name: 'spawn a model directly', changes: true, code: 'const p = await me.pos(); const [prop] = await facts.query("object", { query: "airport barrier", limit: 1 }); const thing = await spawn.model(prop.name, { at: [p[0] + 4, p[1], p[2]] }); const there = await thing.exists(); const d = await thing.distance(me); await thing.delete(); return there && d < 12' },
  { name: 'hold something every frame', changes: true, code: 'const home0 = await me.pos(); try { return await (async () => { const car = await spawn.vehicle("emerus"); await game.every(0, [["SET_VEHICLE_FORWARD_SPEED", car, 20, false]], { for: 3000, name: "verify-push" }); const v = await until.native(["GET_ENTITY_SPEED", car], ">", 10, { timeout: 4000 }); await game.stopJob("verify-push"); await me.leave(); await car.delete(); return v > 10 })(); } finally { try { await me.teleport(home0, { exact: true }); } catch { /* the check itself has answered */ } }' },
  { name: 'teleport', changes: true, code: `const start = await me.pos();
let arrived;
try {
  const g = await me.goto("Vice City International Airport");
  arrived = g.pos.length === 3 && await me.distance(g.pos) < 8;
} finally {
  await me.teleport(start, { exact: true });
}
return arrived && await me.distance(start) < 8` },
  { name: 'an ambiguous place is an error that lists the choices, or says which it took', changes: true, code: 'const home = await me.pos(); try { const r = await me.goto("beach"); if (/people mean first/.test(r.arrivedBy)) return r.state === "verified" } catch (e) { return /several|No place/.test(e.message) } finally { await me.teleport(home, { exact: true }) } return "it picked one silently"' },
  { name: 'weapons', changes: true, in: ['game'], code: 'const g = await me.give("rpg"); const have = await me.weapons(); await me.setHealth(60); const hurt = await me.health(); await me.heal(); const p = await me.info(); await expect("hurt first: " + hurt, hurt < p.maxHealth); log(g, have.length); return p.health >= p.maxHealth && g.weapon === "Hauners H-AT" && g.carried === true && have.includes("Hauners H-AT")' },
  { name: 'weapon list, heal, and a give of what is no weapon', changes: true, in: ['sim'], code: 'const have = await me.weapons(); await me.setHealth(60); await me.heal(); const p = await me.info(); let why = ""; try { await me.give("0x12345678") } catch (e) { why = e.message } log(why); return Array.isArray(have) && p.health >= p.maxHealth && why !== ""' },
  { name: 'act on everything around at once', changes: true, in: ['sim'], code: 'const w = await world.scan({ radius: 200, hops: 2 }); const moving = w.vehicles.filter(v => v.seen.speedKmh > 1); await native.batch(moving.map(v => ["SET_VEHICLE_FORWARD_SPEED", v, 0, false])); await world.explode(w.vehicles[0]); const dead = await w.vehicles[0].$.IS_ENTITY_DEAD(); log(moving.length, "stopped"); return dead === true' },
  { name: 'refusal is visible without dispatch', code: 'return /refused/.test(native.info("GET_CLOSEST_VEHICLE").trust)' },
  { name: 'wardrobe', changes: true, in: ['game'], code: 'const on = await wardrobe.wearing(); return Array.isArray(on) && on.length > 0' },
  { name: 'groups, metaped and scene', changes: true, in: ['sim'], code: 'const cast = await spawn.peds("cs_mandy", 4, { formation: "line", spacing: 1.5, facing: me, hold: true }); const g2 = new Group("sub", [cast.members[0]]); const before = await metaped.inspect(cast.members[0]); const strip = await cast.strip(); const after = await metaped.components(cast.members[0]); const sc = await scene.start("verify-scene", { groups: [cast.name] }); const st = await scene.status("verify-scene"); await scene.stop("verify-scene"); await cast.delete(); return cast.length === 4 && g2.length === 1 && before.ok && strip.ok && after.value.components.length < before.value.components.length && sc.ok && st.ok' },
  { name: 'cam, anim, scripts, trace and rules', changes: true, in: ['sim'], code: 'const ped = await spawn.ped("cs_mandy"); const cr = await cam.closeup(ped, "face"); const cs = await cam.status(); await cam.release(); const pts = await anim.scenarios({ radius: 50 }); const as = await anim.sceneState(me); const th = await scripts.threads(); const tr = await trace.start({ duration: 5 }); await sleep(50); const trs = await trace.stop(); const r = await game.when(cond.native(["GET_CLOCK_HOURS"], ">=", 0), { name: "verify-rule", then: [["GET_CLOCK_MINUTES"]] }); await sleep(100); const rule = await game.job("verify-rule"); await game.stopRule("verify-rule"); await ped.delete(); return cr.ok && cs.ok && pts.ok && as.ok && th.ok && tr.ok && trs.ok && r.name === "verify-rule" && rule.fires === 1' },
  { name: 'hooks, mem, pools, looks, switchTo and scripts', changes: true, in: ['sim'], code: 'const sw = await me.switchTo("lucia"); const ped = await spawn.ped("cs_mandy"); const lk = await looks.list(ped); const lq = await looks.query(ped); const wp = await world.pools({ radius: 300 }); const hw = await hooks.watch(["CREATE_ANIM_SCENE"]); const hr = await hooks.read(); const hl = await hooks.list(); const hs = await hooks.stop(); const mm = await mem.module(); const mr = await mem.read("base+0x0", "u64"); const ms = await mem.scan("48 8B ?? 05"); const si = await scripts.search("CREATE_ANIM_SCENE", { limit: 2 }); const ss = await scripts.source("0x0045711D", { maxChars: 200 }); const cl = await anim.clips("gameplay@sports@pool@proto@outro"); await ped.delete(); return !!sw && lk.ok && !!lq && !!wp && typeof wp.counts.peds === "number" && !!hw && !!hr && !!hl && !!hs && !!mm && !!mr && !!ms && !!si && !!ss && !!cl.available' },
];
// Use open water and a clear takeoff area. Speed alone can just mean a fall.
for (const [kind, model, pos] of [
  ['boat', 'azure', [-2372.55, -5507.46, 0]],
  ['helicopter', 'buzzard', [-2822.85, -281.13, 4.42]],
]) CORE_CHECKS.push({
  name: `pilot a ${kind} toward a waypoint`, changes: true, in: ['game'],
  code: `const origin = await me.pos();
const boat = ${kind === 'boat'};
let v, pilot;
try {
  await me.teleport(${JSON.stringify(pos)}, boat ? { air: true } : {});
  await sleep(1200);
  const [x,y,z] = await me.pos();
  v = await spawn.vehicle("${model}", { inside: false, at: [x+8,y,boat ? 0 : z+1] });
  pilot = await spawn.bodyguard();
  const start = await v.pos(), to = [start[0],start[1]+400,start[2]];
  const d = await pilot.drive(v, { to });
  let end, progress;
  for (let i=0; i<40; ++i) {
    await sleep(1000);
    end = await v.pos();
    progress = 400 - Math.hypot(end[0]-to[0],end[1]-to[1]);
    if (progress > 25) break;
  }
  log(d.driving, start, end, progress);
  return d.driving === "${kind}" && d.moving && progress > 25 && (boat || end[2] > start[2]+5);
} finally {
  try { if (pilot) await pilot.delete(); }
  finally {
    try { if (v) await v.delete(); }
    finally { await me.teleport(origin, { exact: true }); }
  }
}`,
});
