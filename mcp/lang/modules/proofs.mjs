// One row for every small call that no other check shows by its effect. A row makes the call and reads the game (not
// the call's own answer) before and after; it says true, or what it saw instead. All rows of a table run, also when
// one fails, so one log names everything that is wrong. They add no calls. node tools/check/verify.mjs --all --only "proofs:"
const START = `
      const MAN = "a_m_x_aa_activewear_casual_mixed_mid_00", WOMAN = "a_f_x_aa_activewear_casual_mixed_mid_00", bad = [];
      const row = async (what, run) => { let saw; try { saw = await run(); } catch (e) { saw = "threw: " + String(e.message).slice(0, 300); }
        await check(what, saw === true); if (saw !== true) { bad.push(what); log("NOT SO: " + what + " | " + String(JSON.stringify(saw)).slice(0, 700)); } };
      const flat = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]), far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
      const turn = (a, b) => Math.abs((a - b + 540) % 360 - 180);
      const soon = async (is, ms = 4000) => { for (const end = Date.now() + ms; ;) { if (await is()) return true; if (Date.now() > end) return false; await sleep(120); } };
      const pieces = async p => (await metaped.components(p)).value.components.map(c => String(c.item).toLowerCase()).sort();
      const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);`;
const table = code => `${START}
${code}
      await expect("every row of the table holds", bad.length === 0);
      return true;`;
const game = (name, code) => ({ name: `proofs: ${name}`, in: ['game'], changes: true, code: table(code) });

export const checks = [
  game('a group walks, is held, let go, laid out, turned, frozen and set to something as one, and a scene takes it along', `
      const g = await spawn.peds(MAN, 4, { formation: "line", spacing: 2 }), peds = [...g]; let other;
      const where = () => Promise.all(peds.map(p => p.pos())), moved = (a, b) => a.map((p, i) => flat(p, b[i]));
      try {
        const home = await where(), mid = [0, 1, 2].map(k => home.reduce((n, p) => n + p[k], 0) / 4);
        await row("inspect names the four people of the group", async () => { const l = await g.inspect(); return l.length === 4 || l; });
        // The game's own order: ped.wander() would let go of who is held.
        const roam = () => native.batch(peds.map(p => ({ name: "TASK_WANDER_STANDARD", args: [p, 40000, 0] })));
        const walk = async () => { const a = await where(); await roam(); return await soon(async () => moved(a, await where()).every(m => m > 0.8), 8000) || moved(a, await where()); };
        await row("nobody holds them: all four wander off", walk);
        await row("held: none of them moves, though told to wander", async () => { await g.hold(); const a = await where(); await roam(); await sleep(1800); const m = moved(a, await where()); return m.every(d => d < 0.15) || m; });
        await row("let go: the same order moves all four", async () => { await g.release(); return await walk(); });
        await g.hold();
        await row("laid out in a circle: each 2 m from its middle, on the ground, facing 90", async () => {
          await g.layout({ formation: "circle", at: mid, spacing: 2, heading: 90, groundSnap: true }); await sleep(300);
          const p = await where(), h = await Promise.all(peds.map(q => q.heading())), r = p.map(q => flat(q, mid)), gaps = p.map((q, i) => flat(q, p[(i + 1) % 4]));
          return r.every(d => Math.abs(d - 2) < 0.3) && gaps.every(d => d > 2.3 && d < 3.3) && h.every(d => turn(d, 90) < 8) || { r, gaps, h }; });
        await row("turned: each looks at the player", async () => { await g.release(); await g.face(me); const to = await me.pos();
          const off = async () => { const p = await where(), h = await Promise.all(peds.map(q => q.heading())); return p.map((q, i) => turn(h[i], Math.atan2(-(to[0] - q[0]), to[1] - q[1]) * 57.29578)); };
          return await soon(async () => (await off()).every(d => d < 20)) || await off(); });
        await row("frozen: a push moves none of them; not frozen: it moves them all", async () => {
          const shove = async () => { const a = await where(); await native.batch(peds.map(p => ({ name: "SET_ENTITY_VELOCITY", args: [p, [0, 0, 4]] }))); let top = [0, 0, 0, 0]; for (let i = 0; i < 6; i++) { await sleep(80); const b = await where(); top = top.map((t, k) => Math.max(t, b[k][2] - a[k][2])); } return top; };
          await g.freeze(true); const held = await shove(); await g.freeze(false); const free = await shove(); return held.every(d => d < 0.05) && free.every(d => d > 0.1) || { held, free }; });
        await sleep(1200);
        await row("a scenario: each of them is reported in it, and was in none before", async () => {
          await Promise.all(peds.map(p => p.stop())); await sleep(500);
          const active = () => Promise.all(peds.map(async p => (await p.scenarioState()).value?.active === true)), was = await active();
          // Scenarios the game's own scripts give a person where they stand; which of them starts depends on the model.
          const tried = []; for (const s of ["0xA1784D18", "0x1B0344F7", "0xA98783F1", "0x739EC644", "0x34958448"]) { const r = await g.scenario(s); if (await soon(async () => (await active()).every(Boolean), 2500)) return !was.some(Boolean) || { was }; tried.push([s, r.state, await active()]); }
          return { was, tried }; });
        await row("stripped: every one of them has fewer pieces on, and a man outside the group keeps his", async () => {
          other = await spawn.ped(MAN, { hold: true }); const outside = await pieces(other), was = await Promise.all(peds.map(pieces)); await g.strip();
          return await soon(async () => (await Promise.all(peds.map(pieces))).every((l, i) => l.length < was[i].length)) && same(outside, await pieces(other)) || { was: was.map(l => l.length), now: (await Promise.all(peds.map(pieces))).map(l => l.length) }; });
        await row("report has the answer to what was asked of the group last, which the game bears out, and another group has its own", async () => {
          const frozen = async () => (await Promise.all(peds.map(p => native._IS_ENTITY_FROZEN(p)))).filter(Boolean).length, twin = await group([peds[0]], "proof twin " + Date.now()), before = twin.report().last ?? null;
          const a = await g.freeze(true), said = g.report(), n = await frozen(), b = await g.freeze(false), then = g.report(), m = await frozen(), after = twin.report().last ?? null; await twin.delete({ deleteEntities: false });
          return said.last === a && then.last === b && a !== b && said.group === g.name && said.count === peds.length && n === 4 && m === 0 && a.ok === true && b.ok === true && before === null && after === null && twin.report().count === 1 || { said, then, n, m, before, after }; });
        await row("a scene that holds the group runs, and takes the four along when it stops, not the man outside", async () => {
          const name = "proof " + Date.now(); await scene.start(name, { groups: [g.name] }); const on = (await scene.status(name)).value.state; await scene.stop(name); const off = (await scene.status(name)).value.state;
          const left = async () => (await Promise.all(peds.map(p => p.exists()))).filter(Boolean).length; await soon(async () => (await left()) === 0);
          return on === "running" && off === "stopped" && (await left()) === 0 && (await other.exists()) || { on, off, left: await left(), other: await other.exists() }; });
        const two = await group([other], "proof two");
        await row("a group is deleted with its people", async () => { await two.delete(); return await soon(async () => !(await other.exists())); });
      } finally { for (const p of [...peds, other]) if (p) await p.delete().catch(() => {}); }`),

  game('looks, body and clothes of one person are changed, copied, taken off and put back', `
      const a = await spawn.ped(MAN, { hold: true }), b = await spawn.ped(MAN, { hold: true }), w = await spawn.ped(WOMAN, { hold: true });
      try {
        const list = (await looks.list(a)).value;
        await row("the looks of a model are the same read from a person and by its name, and another model has others", async () => {
          const byName = (await looks.list(MAN)).value, ids = v => v.looks.map(l => l.id).join(), hers = (await w.looks()).value; return list.count > 2 && ids(list) === ids(byName) && ids(hers) !== ids(list) && ids((await a.looks()).value) === ids(list) || [list.count, byName.count, hers.count]; });
        await row("looks.query narrows them", async () => { const q = await looks.query(a, { where: l => l.index === 1 }); return q.looks.length === 1 && q.looks[0].id === list.looks[1].id && q.of === list.count || q; });
        let worn;
        await row("another look puts other pieces on him, and the man beside him keeps his", async () => { await looks.wear(a, 0); await b.wearLook(0); await sleep(300); const one = await pieces(a), his = await pieces(b);
          for (let i = 1; i < list.count && i < 6; i++) { await looks.wear(a, i); if (await soon(async () => !same(await pieces(a), one), 1500)) { worn = i; break; } } return worn > 0 && same(await pieces(b), his) || { worn, one, now: await pieces(a) }; });
        await row("that look copied to the other man gives him the same pieces", async () => { const before = same(await pieces(a), await pieces(b)); await looks.copy(a, b, worn); return !before && await soon(async () => same(await pieces(a), await pieces(b))) || { before, a: await pieces(a), b: await pieces(b) }; });
        await row("ped.wearLook puts the first look back on", async () => { await b.wearLook(0); return await soon(async () => !same(await pieces(a), await pieces(b))); });
        await row("a body control is set, read back, and only on him; one that his look does not have is refused and changes nothing", async () => {
          const val = async p => (await p.body()).value.values, was = await val(a), his = await val(b), tried = []; let good = 0, wrong = 0;
          for (const k of [...new Set([...Object.keys(was).slice(0, 2), "back_muscle", "hip_fat"])]) { const to = (was[k] ?? 0) > 0.5 ? 0.1 : 0.9, r = await a.setBody({ [k]: to }), mid = (await val(a))[k]; let back;
            if (r.state === "verified") { await wardrobe.body({ [k]: was[k] ?? 0 }, a); back = (await val(a))[k]; if (Math.abs(mid - to) < 0.02 && Math.abs(back - (was[k] ?? 0)) < 0.02) good++; else wrong++; } else if (mid !== was[k]) wrong++;
            tried.push([k, was[k], to, r.state, mid, back]); }
          return good > 0 && !wrong && JSON.stringify(await val(b)) === JSON.stringify(his) || tried; });
        const hats = await wardrobe.find({ category: "hat", for: "men" }, { limit: 8 }), low = id => String(id).toLowerCase();
        let hat;
        await row("probe says which hat he can wear, and equip puts that one on", async () => { const seen = []; for (const h of hats) { const p = await metaped.probe(a, h.id).catch(e => ({ state: e.message })); seen.push(p.state); if (p.ok === false) continue; if ((await pieces(a)).includes(low(h.id))) continue; await a.equip(h.id).catch(() => {}); await sleep(200); await metaped.equip(a, h.id).catch(() => {}); if (await soon(async () => (await pieces(a)).includes(low(h.id)), 1500)) { hat = low(h.id); return true; } } return seen; });
        await row("remove takes that hat off and nothing else", async () => { const was = await pieces(a); await metaped.remove(a, hat); return await soon(async () => { const now = await pieces(a); return !now.includes(hat) && was.filter(x => x !== hat).every(x => now.includes(x)); }) || { hat, was, now: await pieces(a) }; });
        await row("ped.metaped reads the same pieces", async () => { const m = JSON.stringify((await a.metaped()).value).toLowerCase(), l = await pieces(a); return l.every(x => m.includes(x)) || [l, m.slice(0, 400)]; });
        const dressed = await pieces(a), hers = await pieces(w);
        await row("strip takes his clothes off and restore puts on again what he wore", async () => { await a.strip(); const less = await soon(async () => (await pieces(a)).length < dressed.length), mid = (await pieces(a)).length, said = await metaped.restore(a); return less && await soon(async () => same(await pieces(a), dressed)) || { less, mid, said: [said.state, said.reason, said.value], now: await pieces(a), dressed }; });
        await row("metaped.strip and wardrobe.restore's way for a person (dress) do the same for her", async () => { await metaped.strip(w); const less = await soon(async () => (await pieces(w)).length < hers.length); await wardrobe.dress(w); return less && await soon(async () => same(await pieces(w), hers)) || { less, hers, now: await pieces(w) }; });
        await row("wardrobe.undress and wardrobe.for(ped) act on that person", async () => { await wardrobe.undress(w); const less = await soon(async () => (await pieces(w)).length < hers.length); await wardrobe.for(w).restore(); return less && await soon(async () => same(await pieces(w), hers)) && same(await pieces(a), dressed); });
        await row("wardrobe.takeOff takes off what is on of a kind", async () => { const shoes = await wardrobe.wearing(w, { category: "footwear" }), was = await pieces(w); if (!shoes.length) return "she wears no shoes: " + JSON.stringify(await wardrobe.wearing(w)); await wardrobe.takeOff({ category: "footwear", ped: w }); return await soon(async () => !(await wardrobe.wearing(w, { category: "footwear" })).length) && (await pieces(w)).length < was.length || shoes; });
      } finally { for (const p of [a, b, w]) await p.delete().catch(() => {}); }`),

  game('the camera is held, moved in, checked and given back, and each shot is where its name says, read from the picture\'s own camera', `
      const p = await spawn.ped(MAN, { hold: true }), at = await p.pos(), h = await p.heading(); let bus;
      const eye = async () => { const [pos, fov, on] = await native.batch([{ name: "GET_FINAL_RENDERED_CAM_COORD", args: [] }, { name: "GET_FINAL_RENDERED_CAM_FOV", args: [] }]); return { pos, fov }; };
      const stands = async (want, tol, ms = 2500) => { let d; await soon(async () => (d = far((await eye()).pos, want)) < tol, ms); return d; };
      const at_ = async (shot, t) => { await shot.pause(); await shot.seek(t); await sleep(250); return (await eye()).pos; };
      try {
        const before = (await eye()).pos;
        await row("while one holds the camera another is refused it, and gets it after release", async () => {
          const take = async owner => { try { const r = await cam.acquire({ owner }); return r.ok === false ? r.state : "got it"; } catch (e) { return "refused: " + e.message; } }, holder = async () => { const v = (await cam.status()).value; return v.leaseHeld ? v.leaseOwner : null; };
          const none = await holder(), a = await take("proofs"), h1 = await holder(), b = await take("someone else"), h2 = await holder(); await cam.release(); const h3 = await holder(), c = await take("someone else"), h4 = await holder(); await cam.release();
          return none === null && a === "got it" && h1 === "proofs" && /refused/.test(b) && h2 === "proofs" && h3 === null && c === "got it" && h4 === "someone else" || { none, a, h1, b, h2, h3, c, h4 }; });
        await row("closeup of the face stands less than 1.2 m from the head, of the body farther, and both look at him", async () => {
          const head = (await p.bone("skel_head")).pos; await cam.closeup(p, "face"); await sleep(400); const face = far((await eye()).pos, head); await cam.closeup(p, "body"); await sleep(400); const body = far((await eye()).pos, at);
          return face > 0.4 && face < 1.2 && body > 1.8 && body < 3.6 || { face, body }; });
        await row("frame finds him in the picture, and not when the camera looks away", async () => { const seen = (await cam.frame(p)).value, e = await eye(); await cam.set({ pos: e.pos, rot: [0, 0, (Math.atan2(-(at[0] - e.pos[0]), at[1] - e.pos[1]) * 57.29578) + 180] }); await sleep(300); const away = (await cam.frame(p)).value;
          return seen.onScreen === true && seen.inFrontOfCamera === true && away.onScreen === false || { seen, away }; });
        await row("released: the picture is the game's own again", async () => { await cam.release(); const d = await stands(before, 3, 4000); return d < 3 || d; });
        await row("push goes from 8 m to 3 m of him, in front of him", async () => { const s = await cam.push(p, { seconds: 2, from: 8, to: 3, height: 1.5 }); try { const a = await at_(s, 0), b = await at_(s, 2), side = turn(Math.atan2(-(a[0] - at[0]), a[1] - at[1]) * 57.29578, h);
          return Math.abs(flat(a, at) - 8) < 0.4 && Math.abs(flat(b, at) - 3) < 0.4 && side < 6 || { a: flat(a, at), b: flat(b, at), side }; } finally { await s.stop(); } });
        await row("flyover starts and ends where asked, and is 3 m higher in the middle", async () => { const A = [at[0] - 10, at[1], at[2] + 6], B = [at[0] + 10, at[1], at[2] + 6], s = await cam.flyover(A, B, { lookAt: p, seconds: 2, arc: 3 }); try { const a = await at_(s, 0), m = await at_(s, 1), b = await at_(s, 2);
          return far(a, A) < 0.4 && far(b, B) < 0.4 && Math.abs(m[2] - A[2] - 3) < 0.4 || { a, m, b, A, B }; } finally { await s.stop(); } });
        await row("establish stands far enough off to see 40 m round, to the west of it, above it", async () => { const s = await cam.establish({ center: at, radius: 40 }, { seconds: 2, fov: 60, elevationDeg: 20, sky: 20, angleDeg: 90, drift: 0 }); try { const a = await at_(s, 1); return Math.abs(far(a, at) - s.shot.distanceM) < 2 && a[0] < at[0] - 60 && a[2] > at[2] + 20 || { a, at, shot: s.shot }; } finally { await s.stop(); } });
        await row("a trace that is read by its number has a row for each frame, with the place the picture was taken from", async () => { const t = await cam.trace({ seconds: 3 }); await cam.lookAt(p, { distance: 4 }); await sleep(900); const now = (await eye()).pos; await sleep(200); const r = await cam.traced(t.trace); await t.stop(); await cam.release();
          return r.rows.length > 10 && r.rows.some(q => far(q.pos, now) < 0.2) && r.rows.some(q => far(q.pos, now) > 0.5) || { rows: r.rows.length, now, first: r.rows[0], last: r.rows.at(-1) }; });
        await row("timeline.status follows the playhead and says when it has ended", async () => { const s = await timeline.start({ duration: 1.5, tracks: [{ name: "v", kind: "value", value: "t" }] }); await sleep(500); const a = await timeline.status(s); await sleep(1600); const b = await timeline.status(s); return a.playback === "playing" && a.seconds > 0.2 && a.seconds < 1.4 && b.playback === "completed" || { a, b }; });
        await row("probe finds a bus in the way of the camera, and nothing when the bus is gone", async () => {
          /* rays meet vehicles only near the player */ const up = [at[0], at[1], at[2] + 9], plan = { duration: 2, tracks: [{ name: "cam", kind: "camera", target: [up[0], up[1] + 20, up[2]], keys: [{ at: 0, pos: [up[0] - 12, up[1], up[2]] }, { at: 2, pos: [up[0] + 12, up[1], up[2]] }] }] };
          bus = await spawn.vehicle("bus", { inside: false, at: up }); await bus.freeze(true); await bus.setPos(up); await sleep(400); const hit = await timeline.probe(plan); await bus.delete(); bus = null; await sleep(300); const free = await timeline.probe(plan);
          return !hit.clear && hit.hits.some(x => x.kind === "path" && x.what === "vehicle") && free.clear || { hit: hit.hits, free: free.hits }; });
        await row("inspect goes round him to the four sides asked, sees him from each, and lets the camera go", async () => { const r = await cam.inspect(p, { angles: [0, 90, 180, 270] }), off = r.views.map(v => turn(Math.atan2(-(v.pos[0] - at[0]), v.pos[1] - at[1]) * 57.29578, v.angleDeg)); const c = (await cam.status()).value; return r.views.length === 4 && off.every(d => d < 8) && r.released && c.rendering !== true || { r, off, c }; });
      } finally { await cam.release().catch(() => {}); if (bus) await bus.delete().catch(() => {}); await p.delete().catch(() => {}); }`),

  game('things are aligned, snapped, measured again, hidden and shown', `
      const [x, y, z] = await me.pos(), made = [], keep = e => (made.push(e), e), up = [x, y, z + 60];
      const visible = e => native.IS_ENTITY_VISIBLE(e);
      try {
        const car = keep(await spawn.vehicle("bogan", { inside: false, at: [x + 6, y + 6, z + 1] })); await car.freeze(true);
        const crate = keep(await spawn.model("prop_am_con_crate_01a", { at: [x + 12, y, z] })), cone = keep(await spawn.model("prop_am_roadcone_01a", { at: [x + 14, y, z] }));
        let token;
        await row("align sets the crate on the roof at its own size: its underside is at the car's top", async () => { const r = await place.align(crate, car, { face: "top" }); token = r.undo; await sleep(300); const c = await spatial.box(crate), b = await spatial.box(car), low = Math.min(...c.corners.map(q => q[2])), top = Math.max(...b.corners.map(q => q[2])); return Math.abs(low - top) < 0.12 && flat(c.centre, b.centre) < 0.3 || { low, top, off: flat(c.centre, b.centre), state: r.state }; });
        await row("recheck finds it in place, and not after it was taken down", async () => { const a = await place.recheck(token); await crate.detach(); await crate.setPos([x + 12, y, z + 2]); await sleep(200); const b = await place.recheck(token).catch(e => ({ ok: false, state: e.message })); return a.ok === true && b.ok === false || { a: a.state, b: b.state, problems: a.problems }; });
        await row("snap puts the cone on the left front wheel", async () => { const wheel = (await car.bone("wheel_lf")).pos, was = far(await cone.pos(), wheel); await place.snap(cone, "wheel_lf", { parent: car }); await sleep(200); const now = far(await cone.pos(), (await car.bone("wheel_lf")).pos); return was > 2 && now < 0.08 || { was, now }; });
        const kit = await prefab.build({ name: "proof kit " + Date.now(), root: { model: "prop_am_con_crate_01a" }, at: [x - 6, y + 6, z], parts: [{ name: "cone", model: "prop_am_roadcone_01a", offset: [0, 0, 1.2] }] });
        try { await row("an assembly is hidden, shown again, and its part goes along when it is moved", async () => { const cone = kit.part("cone"); const a = await visible(cone); await kit.hide(); await sleep(150); const b = await visible(cone); await kit.show(); await sleep(150); const c = await visible(cone), from = await cone.pos(); await kit.move([x - 6, y + 10, z], 90); await sleep(300); const to = await cone.pos(); return a && !b && c && Math.abs(flat(from, to) - 4) < 0.5 || { a, b, c, from, to }; }); }
        finally { const cone = kit.part("cone"); await kit.delete({ includeRoot: true }); await row("deleted: its part is gone", async () => await soon(async () => !(await cone.exists()))); }
      } finally { for (const e of made) await e.delete().catch(() => {}); }`),

  game('a shape, a picture and a paint are there in the picture, and not once they are given back', `
      // High in the air before a grey noon sky, looked at from the south, so that nothing else has these colours. What the
      // calls say of themselves is not asked: the pixels are, and each time beside a thing that nothing was done to.
      const [x, y, z] = await me.pos(), at = [x, y, z + 32], made = [], keep = e => (made.push(e), e), was = await game.weather(), clock = await game.clock(), dir = (await capture.status()).outDir, stamp = Date.now(); let n = 0;
      const snap = async () => await shot({ format: "png", maxWidth: 960, overlay: false, attach: false, fresh: true, save: dir + "/proofs-" + stamp + "-" + (n++) + ".png" });
      const eye = async (off, to = at) => { await cam.set({ pos: [to[0], to[1] - off, to[2]], target: to, fov: 50 }); await cam.steady({ timeout: 8 }); };
      const boxes = async (...e) => (await spatial.inShot(e, { occlusion: false })).map(i => i.screenBox), has = (pic, box, colour) => vision.colourIn(pic, box, colour).fraction;
      try {
        await game.weather("OVERCAST", { freeze: true }); await game.setClock(12, 0); await cam.steady({ timeout: 10 });
        await row("a shape is loaded, stands in the picture at its own size where its model is placed, and free takes it off the list", async () => {
          // Two metres wide, one deep, a tip 1.5 m up: seen from 6 m the near edge is 5.5 m off and the tip 6 m.
          const m = await mesh.load({ vertices: [[-1, -0.5, 0], [1, -0.5, 0], [1, 0.5, 0], [-1, 0.5, 0], [0, 0, 1.5]], triangles: [[0, 1, 4], [1, 2, 4], [2, 3, 4], [3, 0, 4], [0, 2, 1], [0, 3, 2]] }, { picture: "#FF00FF", gloss: 0 });
          const mid = [at[0], at[1], at[2] + 0.75]; await eye(6, mid); const empty = await snap(), e = keep(await spawn.model(m.model, { at, heading: 0 })); await e.freeze(true); await e.setPos(at);
          const high = 2 * Math.tan(25 / 57.29578), wide = high * 16 / 9, want = [2 / (5.5 * wide), 0.75 / (5.5 * high) + 0.75 / (6 * high)]; let d, pink = 0;
          await soon(async () => { const p = await snap(); d = vision.diff(empty, p); if (d.changedBox) pink = has(p, d.changedBox, "#FF00FF"); const b = d.changedBox; return b && pink > 0.3 && Math.abs((b[2] - b[0]) / want[0] - 1) < 0.15 && Math.abs((b[3] - b[1]) / want[1] - 1) < 0.15; }, 15000);
          const b = d.changedBox, size = b && [b[2] - b[0], b[3] - b[1]], before = b && has(empty, b, "#FF00FF"); await e.delete(); await sleep(300); const gone = b && has(await snap(), b, "#FF00FF");
          const listed = async () => (await mesh.list()).shapes.some(s => s.model === m.model), on = await listed(); await mesh.free(m.model); const off = await listed();
          return pink > 0.3 && size.every((v, i) => Math.abs(v / want[i] - 1) < 0.15) && before < 0.02 && gone < 0.02 && on && !off || { model: m.model, pink, size, want, before, gone, on, off }; });
        await row("a picture hung in the world is red in its own box, one beside it is not; it is on the list, and not after free", async () => {
          await eye(6); const keys = async () => (await picture.list()).pictures.map(p => p.key), had = await keys(), empty = await snap();
          const r = await picture.hang("#E01010", { at: [at[0] - 1.6, at[1], at[2]], heading: 180, widthM: 2 }); keep(r.entity); const g = await picture.hang("#10B030", { at: [at[0] + 1.6, at[1], at[2]], heading: 180, widthM: 2 }); keep(g.entity);
          const [br, bg] = await boxes(r.entity, g.entity); let see = {}; await soon(async () => { const p = await snap(); see = { red: has(p, br, "#E01010"), green: has(p, bg, "#10B030"), redInGreen: has(p, bg, "#E01010"), greenInRed: has(p, br, "#10B030") }; return see.red > 0.5 && see.green > 0.5; }, 12000);
          const on = (await keys()).filter(k => !had.includes(k)); for (const k of on) await picture.free(k); const off = (await keys()).filter(k => !had.includes(k)); await r.entity.delete(); const before = has(empty, br, "#E01010"); let gone; await soon(async () => (gone = has(await snap(), br, "#E01010")) < before + 0.02);
          await g.entity.delete(); return see.red > 0.5 && see.green > 0.5 && see.redInGreen < 0.02 && see.greenInRed < 0.02 && before < 0.1 && gone < before + 0.02 && on.length === 2 && !off.length || { see, before, gone, on, off }; });
        await row("materials.restoreAll takes the paint off two things that were painted, and one that was not looks the same all along", async () => {
          const things = []; for (const dx of [-2.2, 0, 2.2]) { const e = keep(await spawn.model("prop_am_con_crate_01a", { at: [at[0] + dx, at[1], at[2]] })); await e.freeze(true); things.push(e); }
          await eye(7); await sleep(600); const b = await boxes(...things), look = async () => { const p = await snap(); return b.map(q => has(p, q, "#D020C0")); }, before = await look();
          await things[0].setMaterial({ color: "#D020C0" }); await things[2].setMaterial({ color: "#D020C0" }); let on; await soon(async () => { on = await look(); return on[0] > 0.3 && on[2] > 0.3; });
          await materials.restoreAll(); let off; await soon(async () => { off = await look(); return off.every(v => v < 0.03); });
          return before.every(v => v < 0.03) && on[0] > 0.3 && on[2] > 0.3 && on[1] < 0.03 && off.every(v => v < 0.03) || { before, on, off }; });
      } finally { for (const e of made) await e.delete().catch(() => {}); await materials.restoreAll().catch(() => {}); await cam.release().catch(() => {}); await game.weather(was.name).catch(() => {}); await game.setClock(clock.hours, clock.minutes).catch(() => {}); }`),

  game('rules fire on what happens and stop when told, a calm man stays where another runs, and a change is undone from its journal', `
      const [x, y, z] = await me.pos(), made = [], keep = e => (made.push(e), e), tag = "proof" + Date.now() + "-";
      const fires = async n => (await game.job(tag + n)).fires, rule = (n, when, more = {}) => game.when(when, { then: [["GET_GAME_TIMER"]], once: false, for: 60000, name: tag + n, ...more });
      try {
        const hurt = keep(await spawn.ped(MAN, { hold: true }));
        await row("cond.hurt: set off when he is hurt, not before", async () => { const full = await hurt.health(); await rule("hurt", cond.hurt(hurt, full - 10)); await sleep(500); const a = await fires("hurt"); await hurt.setHealth(full - 40); const b = await soon(async () => (await fires("hurt")) === 1); return a === 0 && b || { a, b, full }; });
        await row("cond.wanted: set off by two stars, not by one", async () => { await law.clear(); await rule("wanted", cond.wanted(2)); await law.setWanted(1); await sleep(600); const a = await fires("wanted"); await law.setWanted(2); const b = await soon(async () => (await fires("wanted")) === 1); await law.clear(); return a === 0 && b || { a, b }; });
        await row("cond.control: set off by that button of the game, not by another", async () => { await rule("jump", cond.control("jump")); await me.press("sprint"); await sleep(300); const a = await fires("jump"); await me.press("jump", { seconds: 0.4 }); const b = await soon(async () => (await fires("jump")) >= 1); return a === 0 && b || { a, b }; });
        await row("tryKey sets off the rule of that key, not of another", async () => { await rule("key", cond.key("K")); await controls.tryKey("J"); await sleep(300); const a = await fires("key"); await controls.tryKey("K"); const b = await soon(async () => (await fires("key")) === 1); return a === 0 && b || { a, b }; });
        await row("game.rules lists the rule, and stopRule ends it: the same key does nothing more", async () => { const on = (await game.rules()).some(r => r.name === tag + "key" && r.state === "running"); const was = await fires("key"); await game.stopRule(tag + "key"); await controls.tryKey("K"); await sleep(400); const now = (await game.rules()).find(r => r.name === tag + "key"); return on && now?.state !== "running" && (now?.fires ?? was) === was || { on, was, now }; });
        await row("of two men near a blast the calm one stays and the other runs", async () => {
          const far0 = [x + 30, y, z], calm = keep(await spawn.ped(MAN, { at: [x + 14, y, z] })), other = keep(await spawn.ped(MAN, { at: [x + 14, y + 5, z] })); await calm.calm(); await sleep(600); const a = await calm.pos(), b = await other.pos(); await world.explode([x + 30, y + 2, z]);
          const ran = await soon(async () => flat(await other.pos(), b) > 5, 7000), stayed = flat(await calm.pos(), a); return ran && stayed < 1.5 || { ran, other: flat(await other.pos(), b), stayed }; });
        await row("a journal is listed, puts the man back where he was, and is gone after", async () => { const from = await hurt.pos(), j = intent.journal("proof"); await j.entity(hurt); const on = JSON.stringify(await intent.journals()).includes(j.token); await intent.place(hurt, [from[0] + 3, from[1], from[2]]); const went = flat(await hurt.pos(), from); await intent.undo(j.token); await sleep(200); return on && went > 2.5 && flat(await hurt.pos(), from) < 0.3 && !JSON.stringify(await intent.journals()).includes(j.token) || { on, went, now: flat(await hurt.pos(), from), list: await intent.journals() }; });
        await row("a survey finds the car on the side it stands, and two surveys tell which thing moved and how far", async () => {
          const c = keep(await spawn.vehicle("bogan", { inside: false, at: [x, y - 9, z + 0.6] })), still = keep(await spawn.model("prop_am_con_crate_01a", { at: [x - 5, y - 5, z] })); await still.freeze(true); await sleep(1200);
          const h = await me.heading(), a = await world.survey({ radius: 25, limit: 12 }), found = world.select(a, { kind: "vehicle", withinM: 14 }).matches.some(m => m.handle === c.handle), none = world.select(a, { kind: "vehicle", withinM: 2 }).matches.some(m => m.handle === c.handle);
          const p0 = await c.pos(); await c.setPos([p0[0], p0[1] - 4, p0[2]]); await sleep(400); const ch = world.changes(a, await world.survey({ radius: 25, limit: 12 })), mine = JSON.stringify(ch.changed);
          return found && !none && mine.includes(c.handle) && !mine.includes(still.handle) || { found, none, changed: ch.changed }; });
        await row("the seats name the man who sits in them, and nobody before", async () => { const c = made.find(e => e.wheels), man = keep(await spawn.ped(MAN)); const a = await c.driver(), none = (await c.occupants()).length; await c.put(man, "driver"); const d = await c.driver(), l = await c.occupants(); return a === null && none === 0 && d?.handle === man.handle && l.length === 1 && (l[0].ped.handle ?? l[0].ped) === man.handle || { a, none, d, l }; });
        await row("top speed: a sports car has more of it than a bus", async () => { const fast = keep(await spawn.vehicle("emerus", { inside: false })), slow = keep(await spawn.vehicle("bus", { inside: false })), a = await fast.topSpeed(), b = await slow.topSpeed(); return a > b + 50 || { a, b }; });
      } finally { for (const n of ["hurt", "wanted", "jump", "key"]) await game.stopRule(tag + n).catch(() => {}); await law.clear().catch(() => {}); for (const e of made) await e.delete().catch(() => {}); }`),

  game('the game\'s own calls, scripts, memory and running numbers are read as they are', `
      const NAME = "GET_ENTITY_COORDS", tag = "proof" + Date.now();
      try {
        await row("a watch records the calls the scripts make of that native and no other, and is empty of new ones once stopped", async () => {
          const none = (await hooks.list()).watches.length; await hooks.watch([NAME], { for: 20000, name: tag }); const on = JSON.stringify(await hooks.list()).includes(tag); await sleep(1500);
          const r = await hooks.read(tag), t = await hooks.top(tag), only = r.calls.every(c => new RegExp(NAME).test(c.native)); await hooks.stop(tag); const off = (await hooks.list()).watches.some(w => w.name === tag && w.running !== false); const a = (await hooks.top(tag).catch(() => ({ events: 0 }))).events; await sleep(700); const b = (await hooks.top(tag).catch(() => ({ events: 0 }))).events;
          return on && r.calls.length > 0 && only && t.top.length === 1 && t.top[0].count >= r.calls.length && !off && a === b || { none, on, n: r.calls.length, only, top: t.top, off, a, b }; });
        await row("a trace holds the operation made while it ran, and not the one made after", async () => { await trace.start({ duration: 20000 }); const on = (await trace.status()).value.active; await req_probe(); const r = (await trace.stop()).value; const off = (await trace.status()).value.active; const ops = r.events.map(e => e.op); return on === true && off === false && ops.includes("camera.status") && !ops.includes("looks.list") || { on, off, ops: ops.slice(0, 40) }; async function req_probe() { await cam.status(); } });
        const threads = (await scripts.threads()).value.threads, live = threads.find(t => t.active && t.hash && !/^0x0+$/.test(t.hash));
        await row("a running script is described as there and running under its thread; a made-up name as not there", async () => { const a = (await scripts.describe(live.hash)).value, b = (await scripts.describe("no_such_script_of_ours")).value; return a.exists && JSON.stringify(a.runningThreads).includes(String(live.id)) && !b.exists && !b.runningThreads.length || { live, a, b }; });
        await row("the state of a thread: that one runs under that name, a made-up number does not", async () => { const a = (await scripts.status(live.id)).value, b = await scripts.status(987654).then(r => r.value, () => ({ active: false })); return a.active === true && a.hash === live.hash && b.active === false || { a, b }; });
        await row("a second copy of a running script is refused, and a script of the game's own is not ended", async () => { const n = async () => (await scripts.threads()).value.threads.length, was = await n(); const a = await scripts.start(live.hash).catch(e => ({ ok: false, e: e.message })), b = await scripts.stop(live.id).catch(e => ({ ok: false, e: e.message })); return a.ok === false && b.ok === false && (await scripts.status(live.id)).value.active === true || { a, b, was, now: await n() }; });
        await row("a type of the script machine is found again by its number", async () => { const l = (await scripts.types(40)).value.types, t = l.find(q => q.identityHash && !/^0x0+$/.test(q.identityHash) && l.filter(o => o.identityHash === q.identityHash).length === 1); const r = (await scripts.type(t.identityHash)).value; const same = [].concat(r.types ?? r).find(q => q.identityHash === t.identityHash);
          // The token counts within one script program, and which program is asked changes when one of them ends: the record in memory is the type.
          return !!same && same.record === t.record && same.nameJoaat === t.nameJoaat || { t, r }; });
        await row("the index of decompiled scripts holds one that is running now", async () => { const i = await scripts.index(); let hit = null; for (const t of threads.slice(0, 40)) { const s = await scripts.source(t.hash, { maxChars: 200 }); if (s.found) { hit = s.script; break; } } return i.indexed && i.scripts > 300 && !!hit || { i, hit }; });
        await row("a pattern taken from the game's code is found where it was taken, one that is nowhere is not", async () => { const m = await mem.module(), at = "base+0x55E2EBC", hexed = (await mem.read(at, 28)).hex.match(/../g).join(" "), r = await mem.scan(hexed), none = await mem.scan("DE AD BE EF 13 37 C0 DE DE AD BE EF 13 37 C0 DE"); return r.matches.some(q => q.rva === "0x55E2EBC") && none.matches.length === 0 && /^4D5A/i.test((await mem.read(m.base, 2)).hex) || { r, none }; });
        await row("a native called by its name says what the same thing says of itself", async () => (await native.GET_ENTITY_HEALTH(me)) === (await me.health()) && (await native.GET_ENTITY_HEALTH(me)) > 0);
        await row("native.list gives the people a native writes into its list: those the world's own list has near the player", async () => { const l = await native.list("GET_PED_NEARBY_PEDS", [me, { buf: 16 }, 0]), all = (await world.peds(200)).map(p => p.handle), kind = await native.batch(l.map(p => ({ name: "IS_ENTITY_A_PED", args: [p] }))); return l.length > 0 && kind.every(Boolean) && l.some(p => all.includes(p.handle)) || { l: l.map(p => p.handle), all: all.slice(0, 8) }; });
        await row("a native put on the refusal list is refused, and works again when taken off", async () => { const name = "GET_ENTITY_HEIGHT_ABOVE_GROUND", works = async () => await native.call(name, [me]).then(() => true, () => false); const a = await works(); let b; await native.refusals({ add: [name] }); try { b = await works(); } finally { await native.refusals({ remove: [name] }); } return a && b === false && await works() || { a, b, list: await native.refusals() }; });
        await row("what the addon can do names this build and this very game, and says it has the camera", async () => { const c = await game.capabilities(), s = await game.status(), p = c.providers || {}; return Number(c.build) === Number(s.build) && c.instance === s.instance && Object.values(p).some(q => q.available && q.ops.includes("camera.status")) || { build: c.build, status: s.build, i: c.instance, j: s.instance }; });
        await row("its count of operations grows by those made in between", async () => { const a = await game.stats(); for (let i = 0; i < 5; i++) await cam.status(); const b = await game.stats(); return b.totalOps >= a.totalOps + 5 && b.uptimeMs > a.uptimeMs || { a, b }; });
      } finally { await hooks.stop(tag).catch(() => {}); await trace.stop().catch(() => {}); }`),

  game('the data on file is true of the game: weapons, people and places found by a word', `
      let p;
      try {
        await row("a weapon found by a word is the one the player then holds, and was not in hand before", async () => { const [w] = await facts.weapons({ query: "pump shotgun" }), held = async () => Number(await native.GET_SELECTED_PED_WEAPON(me)) >>> 0, want = Number(w.hash) >>> 0, a = await held(); await me.give(w); return a !== want && await soon(async () => (await held()) === want) || { w: w.name, want, a, now: await held() }; });
        await row("a person found by a word can be made and is that model", async () => { const [r] = await facts.peds({ query: "police" }); p = await spawn.ped(r, { hold: true }); const got = (await p.info()).name, mine = (await me.info()).name; return got === r.model && mine !== r.model || { want: r.model, got, mine }; });
        await row("the areas of a place found by a word hold its own region, and another region's do not", async () => { const all = await facts.places({ limit: 400 }), one = all.find(q => q.region && q.coords), other = all.find(q => q.region && q.region !== one.region && q.coords); const a = JSON.stringify(await facts.where(one.coords)), b = JSON.stringify(await facts.where(other.coords)); return a.includes(one.region) && b.includes(other.region) && a !== b || { one: [one.name, one.region], a: a.slice(0, 400), other: [other.name, other.region], b: b.slice(0, 400) }; });
        await row("a paint's own colour finds that paint first, and another colour finds another", async () => { const pink = (await garage.colour("#FF69B4")).nearest[0], again = (await garage.colour(pink.rgb)).nearest[0], green = (await garage.colour("#00AA00")).nearest[0]; return again.item === pink.item && again.deltaE < 1 && pink.deltaE > 1 && green.item !== pink.item || { pink, again, green }; });
        await row("a voice of the list speaks, one that is not there is refused", async () => { const l = await sound.voices(), a = await p.say("One two.", { voice: l[0].name, volume: 0, wait: false, face: false }), b = await p.say("One two.", { voice: "Nobody At All", volume: 0, wait: false, face: false }).then(() => true, () => false); await sound.stop(a).catch(() => {}); return l.length > 0 && a.seconds > 0.2 && b === false || { l, a, b }; });
      } finally { if (p) await p.delete().catch(() => {}); await me.weapons?.().catch(() => {}); }`),

  game('a hint and a tip are in the picture while they are shown and not before or after', `
      const dir = (await capture.status()).outDir, pic = n => shot({ format: "png", maxWidth: 960, fresh: true, attach: false, overlay: false, save: dir + "/proof-hud-" + n + ".png" }).then(r => r.saved);
      const cells = []; for (let i = 0; i < 12; i++) for (let j = 0; j < 9; j++) cells.push([i / 12, j / 9, (i + 1) / 12, (j + 1) / 9]);
      // On the apron of the airfield: on the road where a run starts, cars drive through the picture.
      const home = await me.pos(); await me.teleport([-2822.85, -281.13, 3.71]); await sleep(800); await world.clear({ radius: 60 }); const [x, y, z] = await me.pos();
      // The apron is closed to the public: without this the stars and "Crime reported" come into the picture halfway.
      await law.setWanted(0, { hold: true }); await sleep(1500);
      try {
        // Straight down on the ground a little aside: nothing moves there, so what appears is what was shown. (The clouds do.)
        await cam.set({ pos: [x + 6, y, z + 3], rot: [-89, 0, 0], fov: 40 }); await sleep(1500);
        for (const kind of ["hint", "tip"]) await row(kind + " appears, and is gone when cleared or over", async () => {
          const a = await pic(kind + "-a"); await sleep(250); const b = await pic(kind + "-b"), s = await hud[kind]("AUTEUR PROOF " + kind.toUpperCase(), { seconds: 4 }); await sleep(1500); const on = await pic(kind + "-on"); await hud.clear(s).catch(() => {}); await sleep(3800); const off = await pic(kind + "-off");
          const d = (p, q, box) => vision.diff(p, q, box).fraction, new_ = cells.filter(c => d(a, b, c) < 0.03 && d(b, on, c) > 0.08), stay = new_.filter(c => d(b, off, c) > 0.08);
          return new_.length > 0 && stay.length === 0 || { state: s.state, cells: new_.length, stay: stay.length, most: Math.max(...cells.map(c => d(b, on, c))), noise: Math.max(...cells.map(c => d(a, b, c))) }; });
      } finally { await cam.release().catch(() => {}); await me.teleport(home).catch(() => {}); await law.release().catch(() => {}); }`),

  game('a clip and a spot: what a man plays and where he sits are read from him', `
      const made = [], home = await me.pos();
      try {
        const p = await spawn.ped(MAN, { hold: true }); made.push(p); const dict = "gameplay@sports@pool@proto@outro", clip = "outro_fwd_0";
        await row("anim.playing says yes while he plays the clip, no before and after, and no of the man beside him", async () => {
          const other = await spawn.ped(MAN, { hold: true }); made.push(other); const plays = async m => { const r = await anim.playing(m, dict, clip); return (r?.value?.playing ?? r?.playing ?? r) === true; };
          const a = await plays(p); await anim.play(p, dict, clip, { durationMs: 20000 }); const b = await plays(p), his = await plays(other); await anim.stop(p, dict, clip); await sleep(400); const c = await plays(p); return !a && b && !his && !c || { a, b, his, c }; });
        await row("anim.resolve finds that dictionary by its words, and says a dictionary is not played by its name", async () => { const r = await anim.resolve("pool outro"); return JSON.stringify(r).includes("sports@pool") && r.candidates.filter(c => c.mechanism === "dictionary").every(c => c.playable === false) || r; });
        await row("a man sent to a spot laid out near the player is on it and does what it is for; before he was elsewhere and did nothing", async () => {
          await me.goto("Vice City Beach"); await sleep(2500); const tried = [], kinds = new Set();
          // One of each kind: a kind that is kept for others turns every man away, and the nearest six were twice of such kinds.
          for (const s of ((await anim.scenarios({ radius: 60, limit: 40 })).value.points || []).filter(q => !q.user && !kinds.has(q.type) && kinds.add(q.type)).slice(0, 10)) { const m = await spawn.ped(MAN, { at: [s.pos[0] + 2, s.pos[1], s.pos[2] + 1] }); made.push(m); const was = (await m.scenarioState()).value.active, far0 = flat(await m.pos(), s.pos); let said; try { said = await anim.usePoint(m, s); } catch (e) { said = e.message; }
            if (await soon(async () => flat(await m.pos(), s.pos) < 1.2 && (await m.scenarioState()).value.active === true, 4000)) return !was && far0 > 1.5 && said.state === "verified" || { was, far0, said }; tried.push([s.type, flat(await m.pos(), s.pos), said]); }
          return tried; });
        await row("anim.scenario starts one for him where he stands; anim.state says so while it lasts, and the man beside him is in none", async () => {
          const state = async m => (await anim.state(m)).value, native_ = async m => !!await native.IS_PED_ACTIVE_IN_SCENARIO(m, 0), other = await spawn.ped(MAN, { hold: true }); made.push(other); await p.release(); await p.stop(); await sleep(400); const was = await state(p), tried = [];
          for (const s of ["0xA1784D18", "0x1B0344F7", "0xA98783F1", "0x739EC644", "0x34958448"]) { const r = await anim.scenario(p, s); if (await soon(async () => (await state(p)).active, 2500)) { const seen = await native_(p), his = await state(other); await p.stop(); const over = await soon(async () => !(await state(p)).active, 8000); return !was.active && seen && !his.active && over || { was, seen, his, over }; } tried.push([s, r.state]); } return { was, tried }; });
        await row("an item given is counted and the game says he has it; before it was neither, and another man has none", async () => {
          const id = "0x5875B5DC", who = async m => ({ n: (await m.items(id)).count, has: !!await native.HAS_PED_GOT_WEAPON(m, 0x5875B5DC, 0, false) }), other = await spawn.ped(MAN, { hold: true }); made.push(other);
          const a = await who(p), r = await p.giveItem(id, 1), b = await who(p), his = await who(other); return a.n === 0 && !a.has && b.n > 0 && b.has && his.n === 0 && !his.has || { a, b, his, r }; });
      } finally { await me.teleport(home).catch(() => {}); for (const e of made) await e.delete().catch(() => {}); }`),

  game('rims and the colour of a part change on one car and not on its twin, clothes stay off when told so, and the nearest places of a kind come first', `
      const made = [], keep = e => (made.push(e), e);
      try {
        const slotOf = async (c, id) => (await c.customs()).slots.find(s => s.slot === id)?.item;
        await row("wheels puts other rims on the car, the twin keeps its own", async () => { const tried = [];
          for (const m of ["sultan", "banshee", "emerus"]) { const c = keep(await spawn.vehicle(m, { inside: false })), s = (await c.customs()).slots.find(q => /^rims$/i.test(q.name || "")); if (!s || (s.parts || []).length < 2) { tried.push([m, s?.parts?.length ?? "no rims slot"]); continue; }
            const twin = keep(await spawn.vehicle(m, { inside: false })), was = await slotOf(c, s.slot), his = await slotOf(twin, s.slot), other = s.parts.findIndex(q => q.item !== was); await c.wheels(other); const now = await slotOf(c, s.slot); return now === s.parts[other].item && now !== was && (await slotOf(twin, s.slot)) === his || { m, was, now, want: s.parts[other].item }; }
          return tried; });
        await row("setColour puts the part of that colour in the slot, the twin keeps its own", async () => { const tried = [];
          for (const m of ["sultan", "banshee", "emerus"]) { const c = keep(await spawn.vehicle(m, { inside: false })), s = (await c.customs()).slots.find(q => (q.parts || []).filter(x => x.rgb && x.item !== q.item).length > 1 && new Set(q.parts.map(x => x.rgb)).size > 2); if (!s) { tried.push([m, "no slot whose parts have colours"]); continue; }
            const twin = keep(await spawn.vehicle(m, { inside: false })), old = s.parts.find(x => x.item === s.item), to = s.parts.find(x => x.rgb && x.rgb !== old?.rgb), his = await slotOf(twin, s.slot); await c.setColour(s.slot, to.rgb); const now = await slotOf(c, s.slot), part = s.parts.find(x => x.item === now); return now !== s.item && part?.rgb === to.rgb && (await slotOf(twin, s.slot)) === his || { m, slot: s.name, was: s.item, now, part, to }; }
          return tried; });
        const p = keep(await spawn.ped(MAN, { hold: true })), dressed = await pieces(p);
        await row("the policy of staying undressed undresses him and nobody else, takes off what is put on him, and stops when it is taken back", async () => {
          const other = keep(await spawn.ped(MAN, { hold: true })), his = await pieces(other), n = async () => (await pieces(p)).length, fewer = () => soon(async () => (await n()) < dressed.length, 5000);
          await metaped.policy(p, { stayUndressed: true }); const bare = await fewer(), least = await n(); await metaped.policy(p, { stayUndressed: false });
          // Dressed by hand while it is off he stays dressed; the same clothes while it is on come off again.
          const dress = async () => { for (const i of dressed) await metaped.equip(p, i).catch(() => {}); }; await dress(); await sleep(2000); const kept = await n(), whole = same(await pieces(p), dressed);
          await metaped.policy(p, { stayUndressed: true }); await dress(); const again = await fewer(); await metaped.policy(p, { stayUndressed: false }); const r = await metaped.restore(p), back = same(await pieces(p), dressed);
          return bare && whole && again && r.state === "verified" && back && same(await pieces(other), his) || { dressed: dressed.length, bare, least, kept, whole, again, restored: r.state, back, his: same(await pieces(other), his) }; });
        await row("a policy that does nothing is refused by name", async () => { try { await metaped.policy(p, { lockHair: true }); return "it was taken"; } catch (e) { return /lockHair/.test(e.message) || e.message; } });
        await row("told to stay undressed he does, and dressed again he wears what he wore", async () => { await metaped.policy(p, { stayUndressed: true }); await p.strip(); await soon(async () => (await pieces(p)).length < dressed.length); await sleep(2500); const off = (await pieces(p)).length; await metaped.policy(p, { stayUndressed: false }); const said = await metaped.restore(p); return off < dressed.length && await soon(async () => same(await pieces(p), dressed)) || { off, dressed: dressed.length, now: (await pieces(p)).length, said: [said.state, said.reason, said.value] }; });
        await row("venues of a kind are that kind, nearest first from where one stands, others from elsewhere", async () => { const l = await world.venues({ kind: "gym", limit: 5 }), at = await me.pos(), d = l.map(v => flat(v.pos, at)), away = l.at(-1).pos, from = await world.venues({ kind: "gym", limit: 5, near: away }); return l.length > 2 && l.every(v => v.kind === "gym") && d.every((v, i) => (!i || v >= d[i - 1]) && Math.abs(v - l[i].distanceM) < 1.5) && from[0].name === l.at(-1).name && from[0].name !== l[0].name || { l: l.map(v => [v.name, v.kind, v.distanceM]), d, from: from[0] }; });
      } finally { for (const e of made) await e.delete().catch(() => {}); }`),

  game('the player becomes the other of the two, by the game\'s own word for who that is, and is the first again afterwards', `
      const who = async () => { const [ped, man] = await native.batch([{ name: "PLAYER_PED_ID", args: [] }, { name: "IS_PED_MALE", args: ["$1"] }]); return { ped: ped.handle ?? ped, man, model: await me.model() }; };
      const was = await who(), to = was.man ? "Lucia" : "Jason", back = was.man ? "Jason" : "Lucia";
      try {
        await row("the switch: another ped, of the other sex and model, is the player", async () => { await me.switchTo(to); const now = await who(); return now.ped !== was.ped && now.man === !was.man && now.model !== was.model || { was, now }; });
        await row("asked for the one who already is, nobody changes", async () => { const a = await who(), r = await me.switchTo(to), b = await who(); return a.ped === b.ped && r.already === true || { a, b, r }; });
      } finally { await me.switchTo(back); }
      await row("and back: the first model again", async () => { const now = await who(); return now.man === was.man && now.model === was.model || { was, now }; });`),
];
