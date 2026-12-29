// Checks that need the running game and belong to no single module: things that were only ever shown offline or in
// the simulator. They add no calls. node tools/check/verify.mjs --all --only "live_proofs:"
import { tidy } from '../check_tidy.mjs';
export const checks = [
  { name: 'game: a second vehicle never takes away a first one that was not made for the player to sit in', in: ['game'], changes: true, code: tidy(`
      const made = [];
      try {
        const parked = await spawn.vehicle("dubsta", { inside: false }); made.push(parked);
        const mine = await spawn.vehicle("banshee"); made.push(mine);
        const other = await spawn.vehicle("emerus", { inside: false }); made.push(other);
        const next = await spawn.vehicle("banshee"); made.push(next);
        await sleep(600);
        const there = await Promise.all([parked, mine, other, next].map(v => v.exists()));
        log(there);
        return there.join() === "true,false,true,true";
      } finally { await me.leave().catch(() => {}); for (const v of made) await v.delete().catch(() => {}); }`) },
  { name: 'game: things made one after the other with no spot given each get room of their own', in: ['game'], changes: true, code: `
      await world.clear({ radius: 60 }); const made = [];
      try {
        for (const id of ["maverick", "emperor", "bus", "bison"]) made.push(await spawn.vehicle(id, { inside: false, keepPrevious: true }));
        for (const who of ["a man", "a woman", "a man"]) made.push(await spawn.ped(who, { hold: true }));
        const at = await Promise.all(made.map(e => e.pos())), gap = (i, j) => Math.hypot(at[i][0] - at[j][0], at[i][1] - at[j][1]);
        const cars = [0, 1, 2, 3], people = [4, 5, 6], least = (a, b) => Math.min(...a.flatMap(i => b.filter(j => j > i).map(j => gap(i, j))));
        log("vehicles apart by", least(cars, cars).toFixed(1), "people by", least(people, people).toFixed(1), "| where", made.map(e => e.placed ?? "ahead").join("; "));
        return least(cars, cars) > 6 && least(people, people) > 1;
      } finally { for (const e of made) await e.delete().catch(() => {}); }` },
  { name: 'game: parts of an assembly are changed, hidden and cloned, each read back alone', in: ['game'], changes: true, code: `
      const p = await me.pos(); let a, b;
      try {
        a = await prefab.build({ root: { model: "prop_am_con_crate_01a" }, at: [p[0] + 3, p[1] + 4, p[2]], parts: [
          { name: "cone", model: "prop_am_roadcone_01a", offset: [0, 0, 1.2] }, { name: "small", model: "prop_am_roadcone_01a", offset: [0.8, 0, 1.2], scale: 0.5 }] });
        const before = await Promise.all(["cone", "small"].map(async n => (await a.part(n).pos())[2]));
        const set = await a.set("cone", { offset: [0, 0, 1.8] });
        await sleep(100);
        const after = await Promise.all(["cone", "small"].map(async n => (await a.part(n).pos())[2]));
        b = await a.clone([p[0] - 3, p[1] + 4, p[2]]);
        await b.hide(); await sleep(100);
        const seen = await Promise.all([a, b].map(async x => await native.IS_ENTITY_VISIBLE(x.part("cone"))));
        const apart = await a.part("cone").distance(b.part("cone"));
        log(set.state, before, after, seen, apart);
        return Math.abs(after[0] - before[0] - 0.6) < 0.05 && Math.abs(after[1] - before[1]) < 0.02 && seen[0] === true && seen[1] === false && Math.abs(apart - 6) < 0.2;
      } finally { if (b) await b.delete({ includeRoot: true }); if (a) await a.delete({ includeRoot: true }); }` },
  // The camera checks read cam.trace: the final rendered camera in every frame of the game. A row shows the picture of the
  // frame before it, and the frame numbers show that none was left out where it matters.
  ...[['', 0], [' at under 20 frames a second', 55]].map(([slowly, slowMs]) => ({
    name: `game: a cut jumps between two frames that follow each other, at its time, and the same keys without it glide${slowly}`, in: ['game'], changes: true, code: `
      const p = await me.pos(), d = (a, b) => Math.hypot(...a.map((v, i) => v - b[i])), got = {};
      const film = async cut => {
        const t = await cam.trace({ seconds: 20, slowMs: ${slowMs} });
        const h = await timeline.start({ duration: 2.4, tracks: [{ name: "cam", kind: "camera", keys: [
          { at: 0, pos: [p[0] + 5, p[1], p[2] + 1.5], target: p, fov: 50 }, { at: 0.8, pos: [p[0] + 4, p[1], p[2] + 1.5], target: p, fov: 50 },
          { at: 1.6, pos: [p[0], p[1] + 6, p[2] + 2], target: p, fov: 35, cut }, { at: 2.4, pos: [p[0], p[1] + 5, p[2] + 2], target: p, fov: 35 }] }] });
        try { for (let i = 0; i < 100 && (await h.status()).playback !== "completed"; i++) await sleep(100); } finally { var end = await h.stop(); }
        const { rows } = await t.stop(), shown = rows.filter((r, i) => r.script && rows[i - 1]?.sent && r.timeline);
        // The two poses either side of the key at 1.6 s, and every picture that shows neither side's own path.
        const old = [p[0] + 4, p[1], p[2] + 1.5], next = [p[0], p[1] + 6, p[2] + 2], between = shown.filter(r => d(r.pos, old) > 1.05 && d(r.pos, next) > 1.05).length;
        const at = shown.findIndex((r, i) => i && d(r.pos, shown[i - 1].pos) > 3), a = shown[at - 1], b = shown[at];
        const pace = shown.slice(1).map((r, i) => r.clockMs - shown[i].clockMs).sort((x, y) => x - y);
        return { frames: shown.length, between, frameMs: +pace[pace.length >> 1].toFixed(1), biggest: +Math.max(...shown.slice(1).map((r, i) => d(r.pos, shown[i].pos))).toFixed(2),
          jump: b ? { m: +d(a.pos, b.pos).toFixed(2), frames: b.frame - a.frame, fov: [a.fov, b.fov], offM: +d(b.pos, next).toFixed(3), s: [a.s, b.s], ms: +(b.clockMs - a.clockMs).toFixed(1) } : null, said: end.tracks[0].cuts };
      };
      const cut = await film(true), glide = await film(false);
      log("cut", cut, "| glide", glide);
      const c = cut.said[0];
      await expect("the camera jumped the whole way, 7.2 m, from one frame to the very next", cut.jump && cut.jump.m > 6.5 && cut.jump.frames === 1);
      await expect("no picture shows anything between the two shots", cut.between === 0);
      await expect("the first picture after it is the new pose, field of view and all", cut.jump.offM < 0.35 && Math.abs(cut.jump.fov[0] - 50) < 0.5 && Math.abs(cut.jump.fov[1] - 35) < 0.5);
      await expect("it came at 1.6 s: in the first frame at or after it", cut.said.length === 1 && c.sentAtS >= 1.6 && c.afterMs < c.stepMs + 0.01 && c.frames === 1 && c.offM < 0.05);
      ${slowMs ? 'await expect("the frames were slow", cut.frameMs >= 50 && glide.frameMs >= 50);' : ''}
      // The way takes 0.8 s, and a third of it at least is far from both ends: how many pictures that is depends on how fast the computer draws.
      await expect("control: without the cut the camera passes through the space between, in many small steps", glide.jump === null && glide.between >= Math.max(3, Math.floor(280 / glide.frameMs)) && glide.biggest < 2.2 && !glide.said?.length);
      return true;` })),
  { name: 'game: cues fire once, in the first frame at or after their time, and their effect is in the world at most two frames later', in: ['game'], changes: true, code: `
      const p = await me.pos(), box = await spawn.model("prop_am_con_crate_01a", { at: [p[0] - 4, p[1] - 4, p[2]] });
      try {
        await box.setAlpha?.(255); const times = [0.4, 1, 1.05, 1.7], alpha = [60, 110, 160, 210];
        const t = await cam.trace({ seconds: 20, read: [["GET_ENTITY_ALPHA", box]] });
        const h = await timeline.start({ duration: 2.2, tracks: [{ name: "clock", kind: "value", value: "t" }], cues: times.map((at, i) => ({ at, calls: [["SET_ENTITY_ALPHA", box, alpha[i], false]] })) });
        let st; for (let i = 0; i < 60; i++) { st = await h.status(); if (st.playback === "completed") break; await sleep(100); }
        const { rows, missed } = await t.stop(), num = r => r.read?.[0];
        const line = times.map((at, i) => {
          const c = st.cues[i], k = rows.findIndex(r => num(r) === alpha[i]), row = rows.find(r => r.frame === c.frame), before = rows.filter(r => r.timeline && r.frame <= c.frame && r.s < c.at - 0.0005).at(-1);
          return { at, fired: c.count, atS: +c.at.toFixed(3), lateMs: +((c.at - at) * 1000).toFixed(1), beforeS: before ? before.s : null, apart: before ? c.frame - before.frame : null, seenAfterFrames: k < 0 ? null : rows[k].frame - c.frame, tooSoon: rows.some(r => num(r) === alpha[i] && r.frame < c.frame) };
        });
        log("cues", line, "missed", missed, "first", rows[0]?.read);
        await expect("every cue fired once", line.every(c => c.fired === 1));
        await expect("in the first frame at or after its time: the frame before was still short of it", line.every(c => c.atS >= c.at - 0.0005 && c.beforeS !== null && c.beforeS < c.at + 0.0001 && c.apart <= 1));
        await expect("the box was changed at most two frames after the cue, and never sooner", line.every(c => c.seenAfterFrames !== null && c.seenAfterFrames >= 0 && c.seenAfterFrames <= 2 && !c.tooSoon));
        return true;
      } finally { await box.delete(); }` },
  { name: 'game: a camera path through a van is moved clear of it, and the room round the path it really took is measured', in: ['game'], changes: true, code: `
      const p = await me.pos(), van = await spawn.vehicle("bison", { inside: false, at: [p[0] + 5, p[1] + 5, p[2]], heading: 90 });
      try {
        await sleep(1200); const c = await van.pos();
        const play = async avoid => {
          const keys = [0, 0.5, 1, 1.5, 2].map(at => ({ at, pos: [c[0], c[1] - 5 + 5 * at, c[2] + 0.2] }));
          const t = await cam.trace({ seconds: 20 }), h = await timeline.start({ duration: 2, tracks: [{ name: "cam", kind: "camera", aim: me, avoid, probe: true, keys }] });
          try { for (let i = 0; i < 60 && (await h.status()).playback !== "completed"; i++) await sleep(100); } finally { await h.stop(); }
          const shown = (await t.stop()).rows.filter(r => r.script), step = Math.max(1, Math.ceil(shown.length / 70)), room = await cam.clearance(shown.filter((r, i) => i % step === 0), { radius: 1.5 });
          return { check: { clear: h.pathCheck.clear, used: h.pathCheck.used, lift: h.pathCheck.maxLiftM, steps: h.pathCheck.adjustments }, crossed: room.crossed.map(x => x.by), leastM: room.leastM, leastBy: room.leastBy, points: room.points, unanswered: room.unanswered, topM: +(Math.max(...shown.map(r => r.pos[2])) - c[2]).toFixed(2) };
        };
        const through = await play(undefined), clear = await play(true);
        log("through", through, "| avoiding", clear);
        await expect("control: as asked, the camera went through the van, and both the check before and the rays after say so", !through.check.clear && through.crossed.some(b => /vehicle/.test(b)));
        await expect("avoid moved the path and found it clear", clear.check.clear && clear.check.steps.length > 0);
        await expect("the path the camera then took goes through nothing and keeps 0.25 m from everything", clear.crossed.length === 0 && clear.unanswered === 0 && (clear.leastM === null || clear.leastM >= 0.25) && clear.points > 20);
        return true;
      } finally { await van.delete(); }` },
  { name: 'game: when a timeline ends or is stopped the very next picture is the game\'s own camera, where it was before; one that holds keeps it', in: ['game'], changes: true, code: `
      await sleep(800); const p = await me.pos(), d = (a, b) => Math.hypot(...a.map((v, i) => v - b[i])), got = {};
      const start = (duration, hold) => timeline.start({ duration, hold, tracks: [{ name: "cam", kind: "camera", aim: me, keys: [{ at: 0, pos: [p[0] + 6, p[1] + 2, p[2] + 3], fov: 30 }] }] });
      for (const way of ["end", "stop", "hold"]) {
        const t = await cam.trace({ seconds: 20, read: [["GET_ENTITY_HEADING", me], ["GET_GAMEPLAY_CAM_RELATIVE_HEADING"], ["GET_ENTITY_COORDS", me, false]] }); await sleep(150); const h = await start(way === "stop" ? 30 : 0.8, way === "hold");
        try {
          if (way === "stop") { await sleep(600); await h.stop(); } else for (let i = 0; i < 60 && (await h.status()).playback !== "completed"; i++) await sleep(50);
          await sleep(500); const { rows } = await t.stop(), first = rows[0], last = rows.at(-1), k = rows.findLastIndex(r => r.script), after = rows.slice(k + 1);
          // The last picture of the shot, and how many frames later the picture is the game's own again.
          const shotAt = rows.findLastIndex(r => d(r.pos, r.own) > 1), back = rows[shotAt + 1];
          got[way] = { held: rows.filter(r => r.script).length, apartM: +d(rows[Math.max(0, k)].pos, rows[Math.max(0, k)].own).toFixed(2), framesToBack: back ? back.frame - rows[shotAt].frame : null, offOwnM: +d(last.pos, last.own).toFixed(3), offBeforeM: +d(last.pos, first.pos).toFixed(3), fov: [first.fov, last.fov], script: last.script, own: last.ownOnScreen, after: after.length,
            ownCamera: [first, rows[rows.findIndex(r => r.script)], rows[shotAt], back, last].map(r => r && [...r.own.map((v, i) => +(v - p[i]).toFixed(2)), ...r.read.slice(0, 2).map(v => +Number(v).toFixed(2)), +d(r.read[2], p).toFixed(2)]) };
        } finally { await h.stop(); }
      }
      log(got);
      for (const way of ["end", "stop"]) {
        const g = got[way];
        await expect(way + ": the shot was on screen, metres from the game's own camera", g.held > 8 && g.apartM > 2);
        await expect(way + ": the picture after the last one of the shot is the game's own camera's", g.framesToBack === 1 && !g.script && g.own && g.after > 5);
        await expect(way + ": where it was before, with its own field of view", g.offOwnM < 0.05 && g.offBeforeM < 0.3 && Math.abs(g.fov[1] - g.fov[0]) < 1);
      }
      await expect("control: a shot that holds is still on screen half a second after its end", got.hold.script && !got.hold.own && got.hold.offOwnM > 2 && got.hold.after === 0);
      await expect("after stop the camera is nobody's", (await cam.status()).value.leaseHeld === false);
      return true;` },
  { name: 'game: a dolly zoom keeps the person the same size in every frame that measured them, nearly all of them, while the lens opens; the same move without it does not', in: ['game'], changes: true, code: `
      // Not the player: they shift and duck a little on their own, which changes their size in the picture.
      const who = await spawn.ped("cs_mandy", { hold: true });
      try {
      await who.setHeading(await me.heading()); await sleep(1000);
      const p = await who.pos(), h = (await who.heading()) * Math.PI / 180, f = [-Math.sin(h), Math.cos(h)];
      const w = 2 * 8 * Math.tan(12.5 * Math.PI / 180), fovAt = d => 2 * Math.atan(w / 2 / d) * 180 / Math.PI, got = {};
      for (const zoom of [true, false]) {
        const keys = []; for (let i = 0; i <= 24; i++) { const d = 8 - 5.5 * i / 24; keys.push({ at: i / 8, pos: [p[0] + f[0] * d, p[1] + f[1] * d, p[2]], target: p, fov: zoom ? fovAt(d) : 25 }); }
        const t = await cam.trace({ seconds: 20, watch: who }), show = await timeline.start({ duration: 3, tracks: [{ name: "cam", kind: "camera", keys }] });
        try { for (let i = 0; i < 80 && (await show.status()).playback !== "completed"; i++) await sleep(100); } finally { await show.stop(); }
        const shown = (await t.stop()).rows.filter(r => r.script && r.timeline), rows = shown.filter(r => r.size), size = rows.map(r => r.size), least = Math.min(...size), most = Math.max(...size);
        await expect("the trace measured the person in at least 95% of the frames shown: " + rows.length + " of " + shown.length, rows.length > 30 && rows.length >= 0.95 * shown.length);
        got[zoom ? "zoom" : "plain"] = { frames: rows.length, least, most, ratio: +(most / least).toFixed(3), fov: [rows[0].fov, rows.at(-1).fov], size: size.filter((_, i) => i % Math.ceil(size.length / 12) === 0) };
      }
      log(got);
      await expect("the lens opened from 25 to about 70 degrees", got.zoom.fov[0] < 27 && got.zoom.fov[1] > 65);
      await expect("in every frame that measured them the person was the same size, within 6%", got.zoom.frames > 30 && got.zoom.ratio < 1.06);
      await expect("control: the same move with one lens makes them three times as tall", got.plain.ratio > 2.5);
      return true;
      } finally { await who.delete(); }` },
  { name: 'game: a car horn at known times is in the sound decoded from a clip, not in its pauses and not in the same clip without it', in: ['game'], changes: true, code: `
      // The horn's pitch is learned on the first blast only: of its strongest tones, the one that rises most above the
      // second before it (the loudest one may be the street's). The second blast, the pauses and a clip of the same car without a
      // horn are then judged in that band, so the band is not picked from the sound it has to prove.
      const [x, y, z] = await me.pos(), car = await spawn.vehicle("bison", { inside: false, at: [x + 5, y, z] });
      const film = async honk => {
        const c = await capture.start({ maxSeconds: 14, maxWidth: 640 }), at = []; let take;
        try {
          for (let i = 0; i < 3; i++) {
            await sleep(1500); at.push((capture.clock() - c.startClockMs) / 1000);
            if (honk) await native.call("_PLAY_VEHICLE_HORN_FOR_DURATION", car, 1000);
            await sleep(1000);
          }
          await sleep(900);
        } finally { take = await capture.stop(c.clip, { sheetFrames: 0 }); }
        return { take, at };
      };
      try {
        await sleep(1500);
        const horn = await film(true), quiet = await film(false);
        await expect("neither clip is silent", !horn.take.silent && !quiet.take.silent && horn.take.file.hasAudio);
        const heard = (f, t, band) => capture.hear(f.take, { from: t + 0.2, to: t + 0.9, ...(band ? { band } : {}) });
        const around = hz => [hz * 0.96, hz * 1.04], first = horn.at[0]; let pitch = 0, most = -Infinity;
        for (const t of (await heard(horn, first)).tones) {
          const rise = (await heard(horn, first, around(t.hz))).bandDb - (await heard(horn, first - 1, around(t.hz))).bandDb;
          if (rise > most) { most = rise; pitch = t.hz; }
        }
        const band = around(pitch), db = { blast: [], pause: [], without: [] };
        for (const t of horn.at) { db.blast.push((await heard(horn, t, band)).bandDb); db.pause.push((await heard(horn, t - 1, band)).bandDb); }
        for (const t of quiet.at) db.without.push((await heard(quiet, t, band)).bandDb);
        log("the horn is at", pitch, "Hz", db, horn.take.sound, horn.take.path);
        const later = Math.min(...db.blast.slice(1)), else_ = Math.max(...db.pause, ...db.without);
        await expect("the later blasts stand 10 dB above every pause and above the clip without a horn", later > else_ + 10);
        return true;
      } finally { await car.delete().catch(() => {}); }` },
  { name: 'game: a boat is driven to a point on open water and a helicopter to one in the air: both arrive, and a boat nobody steers does not', in: ['game'], changes: true, code: `
      // A dock in the Keys. North of it the water is open from 85 m on, 4 to 6 m deep (measured on rings round it).
      const home = await me.pos(); await me.teleport([-2352.7, -5522.4, 7]); await sleep(3000);
      const p = await me.pos(), made = [], who = "a_m_x_aa_activewear_casual_mixed_mid_00", add = async x => { const e = await x; made.push(e); return e; }, flat = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
      try {
        // The ground under the water is loaded for some 120 m only; farther out no ground is found, which is no obstacle.
        const depth = async (x, y) => { const l = await world.surfaces([x, y]).catch(() => null), under = l?.layers.filter(k => k.kind !== "water").map(k => k.z) ?? []; return l?.waterZ == null ? 0 : under.length ? l.waterZ - Math.max(...under) : 9; };
        const w = { at: [-2352.7, -5522.4 + 85, 0.3], d: [0, 1], deg: 0 }, deep = await Promise.all([0, 25, 50, 75, 105].map(m => depth(w.at[0], w.at[1] + m)));
        await expect("there is open water for the boat: " + deep.map(v => v.toFixed(1)).join(", ") + " m deep on its way", deep.every(v => v > 1.5));
        const heli = await add(spawn.vehicle("maverick", { inside: false, at: [p[0] + 10, p[1] + 30, p[2] + 60] })), pilot = await add(spawn.ped(who, { at: [p[0] + 10, p[1] + 30, p[2] + 70] }));
        const hTo = [p[0] + 150, p[1] + 110, p[2] + 70], h0 = await heli.distance(hTo);
        await pilot.drive(heli, { to: hTo, speedKmh: 120 });
        const boat = await add(spawn.vehicle("dinghy", { inside: false, at: [w.at[0], w.at[1], w.at[2] + 0.5], heading: w.deg })), cap = await add(spawn.ped(who, { at: [w.at[0], w.at[1], w.at[2] + 3] }));
        // The same boat with nobody in it, abreast of the first: what wind and waves do alone.
        const idle = await add(spawn.vehicle("dinghy", { inside: false, at: [w.at[0] - w.d[1] * 18, w.at[1] + w.d[0] * 18, w.at[2] + 0.5], heading: w.deg, keepPrevious: true }));
        const bTo = [w.at[0] + w.d[0] * 100, w.at[1] + w.d[1] * 100, w.at[2]], b0 = flat(await boat.pos(), bTo), i0 = await idle.pos();
        await cap.drive(boat, { to: bTo, speedKmh: 50 });
        const boatThere = await until(async () => { const d = flat(await boat.pos(), bTo); return d <= 12 && { d }; }, { timeout: 40000, every: 200, soft: true });
        const drift = flat(await idle.pos(), i0), afloat = !!await native.IS_ENTITY_IN_WATER(boat), steer = (await boat.driver())?.handle === cap.handle;
        const heliThere = await until(async () => { const d = await heli.distance(hTo); return d <= 25 && { d }; }, { timeout: 35000, every: 200, soft: true });
        const up = await native.GET_ENTITY_HEIGHT_ABOVE_GROUND(heli, true), flies = (await heli.driver())?.handle === pilot.handle;
        log({ boat: { from: b0, reached: boatThere?.d ?? flat(await boat.pos(), bTo), afloat, steer, idleDriftedM: drift }, heli: { from: h0, reached: heliThere?.d ?? await heli.distance(hTo), up, flies } });
        await expect("the boat came from " + b0.toFixed(0) + " m to within 12 m, afloat, with its driver at the wheel", b0 > 80 && !!boatThere && afloat && steer);
        await expect("the boat nobody steers drifted " + drift.toFixed(1) + " m only", drift < 15);
        await expect("the helicopter came from " + h0.toFixed(0) + " m to within 25 m, in the air, with its pilot", h0 > 150 && !!heliThere && up > 20 && flies);
        return true;
      } finally { for (const e of made.reverse()) await e.delete().catch(() => {}); await me.teleport(home); }` },
  { name: 'game: a plate is written, the engine is read by field, and a silent siren is asked for', in: ['game'], changes: true, code: `
      // Two cars get different plates and a third none; what is done to the first car is read on the third as well.
      const [x, y, z] = await me.pos(), made = [], put = async dx => { const c = await spawn.vehicle("banshee", { inside: false, keepPrevious: true, at: [x + dx, y + 6, z] }); made.push(c); return c; };
      try {
        const car = await put(0), said = await car.plate("AUTEUR"), second = await put(5), said2 = await second.plate("PROOF7"), other = await put(10);
        // The game makes up a car's own plate a moment after the car: until then it reads as nothing.
        await until(async () => (await other.plate()).plate.trim(), { timeout: 8000, every: 200, soft: true });
        const plates = await Promise.all(made.map(async c => (await c.plate()).plate.trim()));
        log("plates", plates, said.state, said2.state);
        await expect("each car shows the plate it was given", plates[0] === "AUTEUR" && plates[1] === "PROOF7");
        await expect("a car that was given none has another", plates[2].length > 0 && !["AUTEUR", "PROOF7"].includes(plates[2]));
        const rpm = async c => (await c.field("vehicle.engine.speed")).value * 9.549, runs = async c => !!await native.GET_IS_VEHICLE_ENGINE_RUNNING(c);
        await car.engine(false); await until(async () => !(await runs(car)) && await rpm(car) < 100, { timeout: 8000, soft: true });
        const off = { runs: await runs(car), rpm: await rpm(car) };
        await car.engine(true); await until(async () => await runs(car) && await rpm(car) > 200, { timeout: 8000, soft: true });
        const on = { runs: await runs(car), rpm: await rpm(car), idle: (await car.field("vehicle.engine.idle_speed")).value * 9.549 }, still = { runs: await runs(other), rpm: await rpm(other) };
        log("engine off", off, "on", on, "the car beside it", still);
        await expect("the field reads as good as nothing while the game says that the engine is off", !off.runs && off.rpm < 100);
        await expect("and the speed of an idling engine when the game says that it runs", on.runs && on.rpm > 200 && on.rpm < 12000 && on.idle > 200 && on.idle < 3000 && on.rpm > on.idle * 0.5);
        await expect("the car beside it, whose engine is off, reads nothing", !still.runs && still.rpm < 100);
        const list = async () => await Promise.all([car, other].map(async c => (await c.settings()).sirenForTraffic));
        const before = await list(); await car.sirenForTraffic(); const during = await list(); await car.sirenForTraffic(false); const after = await list();
        log("in the game's list of cars that traffic gives way to: before", before, "during", during, "after", after);
        await expect("the game lists this car, and only it, while it is asked for", before.join() === "false,false" && during.join() === "true,false" && after.join() === "false,false");
        return true;
      } finally { for (const c of made) await c.delete().catch(() => {}); }` },
  { name: 'game: what the player carries is counted, and the story graph and loaded pictures are read', in: ['game'], changes: true, code: `
      const [x, y, z] = await me.pos(), gun = 0x5875B5DC, id = "0x5875B5DC", made = [];
      const counted = async w => ({ items: (await w.items(id)).count, native: !!await native.HAS_PED_GOT_WEAPON(w, gun, 0, false) });
      try {
        // The player may have it or not, which only the game knows: the count has to agree. The change is made on a new man.
        const man = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00", { hold: true, at: [x + 3, y, z] }); made.push(man);
        const other = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00", { hold: true, at: [x + 5, y, z] }); made.push(other);
        const mine = await counted(me), before = await counted(man); await man.giveItem(id, 1); const after = await counted(man), his = await counted(other), mine2 = await counted(me);
        log("player", mine, "man before", before, "after", after, "the other man", his);
        await expect("the player's count agrees with the game's own answer", (mine.items > 0) === mine.native && mine2.items === mine.items);
        await expect("none before, counted after it was given, by both", before.items === 0 && !before.native && after.items > 0 && after.native);
        await expect("the man beside him has none", his.items === 0 && !his.native);
        // ViceHook's command and the addon's own reading of the graph are two ways to the same nodes.
        const active = (await story.snapshot()).active, bare = s => String(s).replace(/^0x/i, "").toUpperCase().padStart(8, "0"), text = (await story.flow()).output, all = (await story.flow("active 2000")).output, few = await story.flow("active 5");
        const ids = s => (s.match(/\\b[0-9A-F]{8}\\b(?= )/g) || []), said = Number(/active nodes (\\d+)/.exec(text)?.[1]), listed = new Set(ids(all.split("is used)")[1] || ""));
        log("active nodes: flow says", said, "and lists", listed.size, ", the graph has", active.length, "; five of them:", few.state);
        await expect("as many active nodes as the graph has", active.length > 0 && Math.abs(said - active.length) <= 2);
        await expect("and the same ones", active.filter(n => listed.has(bare(n))).length >= active.length - 2 && listed.size <= active.length + 2);
        await expect("a short list is short and says so", ids(few.output.split("is used)")[1] || "").length === 5 && few.state === "partial");
        let none = "it was found"; try { await story.flow("node 0x00000BAD"); } catch (e) { none = e.message; }
        await expect("a node there is not is refused", /not active/.test(none));
        const keys = async () => (await picture.list()).pictures.map(p => p.key), was = await keys(), hung = await picture.hang("red", { at: [x, y + 5, z + 1.5], heading: 0 }); made.push(hung.entity); const now = await keys(), added = now.filter(k => !was.includes(k));
        log("pictures before", was, "and added", added);
        await expect("a picture that is hung is on the list, and was not before", added.length === 1);
        await picture.free(added[0]); await expect("given back it is off the list, and the others are still on it", (await keys()).join() === was.join());
        return true;
      } finally { for (const e of made) await e.delete().catch(() => {}); }` },
  { name: 'game: every plain setter says what the game holds afterwards', in: ['game'], changes: true, code: tidy(`
      // Each call is judged by the game's own answer before and after it, never by its own: the two have to differ, and a
      // man and a car beside them, to which nothing is done, have to stay as they were.
      const [x, y, z] = await me.pos(), people = "a_m_x_aa_activewear_casual_mixed_mid_00", made = [], keep = e => (made.push(e), e), clock = await game.clock();
      const p = keep(await spawn.ped(people, { hold: true, at: [x + 4, y, z] })), q = keep(await spawn.ped(people, { hold: true, at: [x + 4, y - 4, z] }));
      const car = keep(await spawn.vehicle("banshee", { inside: false, keepPrevious: true, at: [x + 9, y, z] })), twin = keep(await spawn.vehicle("banshee", { inside: false, keepPrevious: true, at: [x + 9, y - 7, z] }));
      const N = { health: e => native.GET_ENTITY_HEALTH(e), frozen: async e => !!await native._IS_ENTITY_FROZEN(e), heading: async e => ((await native.GET_ENTITY_HEADING(e)) * 57.29578 + 360) % 360, /* the native counts in radians */ runs: async e => !!await native.GET_IS_VEHICLE_ENGINE_RUNNING(e), dead: async e => !!await native.IS_ENTITY_DEAD(e),
        whole: async e => Math.min(await native.GET_VEHICLE_ENGINE_HEALTH(e), await native.GET_VEHICLE_BODY_HEALTH(e)), sits: async () => !!await native.IS_PED_SITTING_IN_VEHICLE(me, car), place: e => native.GET_ENTITY_COORDS(e, true), hour: async () => (await native.GET_CLOCK_HOURS()) * 60 + await native.GET_CLOCK_MINUTES() };
      const wrong = [], turn = (a, b) => Math.abs((a - b + 540) % 360 - 180), near = (a, b, d) => Math.hypot(a[0] - b[0], a[1] - b[1]) < d;
      const set = async (what, read, call, good) => { const before = await read(); let r, after; try { r = await call(); await until(async () => good(after = await read(), before), { timeout: 3000, every: 100, soft: true }); } catch (e) { r = { state: "threw: " + e.message }; }
        const ok = r?.state === "verified" && good(after, before) && JSON.stringify(after) !== JSON.stringify(before); await check(what, ok); if (!ok) wrong.push([what, r?.state, before, after]); };
      const hurt = async who => { const h = await N.health(who); await world.bullet((await who.pos()).map((v, i) => v + [0, 2.5, 0.2][i]), who, { damage: 15 }); await sleep(400); return h - await N.health(who); };
      try {
        await car.engine(false); await sleep(300);
        const others = async () => [await N.health(q), await N.frozen(q), Math.round(await N.heading(q)), await N.dead(q), await N.runs(twin), await N.frozen(twin), (await N.whole(twin)).toFixed(2)], alone = await others();
        const h = await N.heading(p), at = await N.place(p), full = await N.health(p), spot = [at[0], at[1] + 2], aim = (h + 120) % 360;
        await set("ped.freeze(false)", () => N.frozen(p), () => p.freeze(false), v => v === false);
        await set("ped.freeze()", () => N.frozen(p), () => p.freeze(), v => v === true);
        await set("ped.setHealth", () => N.health(p), () => p.setHealth(full - 30), v => v === full - 30);
        await set("ped.setHeading", () => N.heading(p), () => p.setHeading(aim), v => turn(v, aim) < 3);
        await set("ped.setPos", () => N.place(p), () => p.setPos(spot), (v, b) => near(v, spot, 0.4) && !near(v, b, 1.5));
        const safe = await p.invincible(), held = await hurt(p), unsafe = await p.invincible(false), lost = await hurt(p);
        if (!(safe.state === "verified" && unsafe.state === "verified" && held === 0 && lost > 0)) wrong.push(["ped.invincible: the same bullet costs nothing, then something", safe.state, held, unsafe.state, lost]);
        await set("car.freeze()", () => N.frozen(car), () => car.freeze(), v => v === true);
        await set("car.freeze(false)", () => N.frozen(car), () => car.freeze(false), v => v === false);
        await set("car.engine()", () => N.runs(car), () => car.engine(), v => v === true);
        await set("car.engine(false)", () => N.runs(car), () => car.engine(false), v => v === false);
        await set("car.put(me)", N.sits, () => car.put(me), v => v === true);
        await set("me.leave", N.sits, () => me.leave(), v => v === false);
        const to = (Math.floor(await N.hour() / 60) + 5) % 24;
        await set("game.setClock", N.hour, () => game.setClock(to, 30), v => v >= to * 60 + 30 && v < to * 60 + 34);
        const most = await N.health(me); await me.setHealth(most - 40);
        await set("me.heal", () => N.health(me), () => me.heal(), (v, b) => v >= most && b < most);
        const sound = await N.whole(car); await native.SET_VEHICLE_ENGINE_HEALTH(car, sound * 0.3); await native.SET_VEHICLE_BODY_HEALTH(car, sound * 0.3); await sleep(100);
        await set("car.repair", () => N.whole(car), () => car.repair(), (v, b) => v > sound * 0.95 && b < sound * 0.5);
        await set("ped.setHealth(0)", () => N.dead(p), () => p.setHealth(0), v => v === true);
        const alone2 = await others();
        log(wrong.length ? wrong : "each of them changed what the game answers", "| the man and the car beside them", alone, alone2);
        await expect("every setter changed what the game itself answers, to what was asked", wrong.length === 0);
        await expect("the man and the car beside them stayed as they were", alone.join() === alone2.join());
        return true;
      } finally { await me.leave().catch(() => {}); await game.setClock(clock.hours, clock.minutes).catch(() => {}); for (const e of made) await e.delete().catch(() => {}); }`) },
  { name: 'game: what was frozen is still frozen after it was turned, and what was loose is loose', in: ['game'], changes: true, code: `
      const [x, y, z] = await me.pos(), made = [], up = z + 60, seen = {}, wrong = [];
      const read = async e => { const [frozen, h] = await native.batch([{ name: "_IS_ENTITY_FROZEN", args: [e] }, { name: "GET_ENTITY_HEADING", args: [e] }]); return { frozen: !!frozen, deg: (h * 57.29578 + 360) % 360 }; };
      const off = (a, b) => Math.abs((a - b + 540) % 360 - 180);
      const make = { man: at => spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00", { at, hold: true }), crate: at => spawn.model("prop_am_con_crate_01a", { at }), car: at => spawn.vehicle("banshee", { inside: false, keepPrevious: true, ...(at && { at }) }) };
      try {
        let k = 0;
        for (const [name, f] of Object.entries(make)) for (const frozen of [true, false]) {
          /* what is loose stands on the ground where there is room for it: in the air it would tumble, against a wall it would be pushed */ const e = await f(frozen || name !== "car" ? [x + 6 * k++, y + 6, frozen ? up : z] : undefined); made.push(e); await e.freeze(frozen); if (!frozen) await sleep(1500); const was = await read(e), to = (was.deg + 120) % 360; await e.setHeading(to); const now = await read(e);
          seen[name + (frozen ? " frozen" : " loose")] = [was.frozen, now.frozen, Math.round(off(now.deg, to)), Math.round(off(now.deg, was.deg))];
          if (!(was.frozen === frozen && now.frozen === frozen && off(now.deg, to) < 4 && off(now.deg, was.deg) > 100)) wrong.push(name + (frozen ? " frozen" : " loose"));
        }
        log("frozen before, after, degrees off, degrees turned", seen); await expect("each is turned, and as fast or as loose as before" + (wrong.length ? ", not: " + wrong.join(", ") : ""), Object.keys(seen).length === 6 && !wrong.length); return true;
      } finally { for (const e of made) await e.delete().catch(() => {}); }` },
  { name: 'game: people and animals stand on the floor, wherever the height given was', in: ['game'], changes: true, code: `
      const [x, y, z] = await me.pos(), floor = (await world.ground([x + 4, y])).z, out = {};
      for (const [name, model, tall] of [["person", "a_m_x_aa_activewear_casual_mixed_mid_00", 1], ["dog", "crm_dog_shepherdgerman_m_00", 0.42]]) for (const [how, at] of [["floor", [x + 4, y, floor]], ["me.pos()", [x + 4, y, z]], ["nothing", undefined]]) {
        const p = await spawn.ped(model, { hold: true, ...(at ? { at } : {}) });
        try {
          const g = async () => { const q = await p.pos(); return q[2] - (await world.ground([q[0], q[1]])).z; };
          const stood = await g(); await p.setPos([x + 5, y + 1, z]); out[name + " " + how] = [+stood.toFixed(2), +(await g()).toFixed(2), tall];
        } finally { await p.delete(); }
      }
      log(out);
      return Object.values(out).every(([a, b, tall]) => Math.abs(a - tall) < 0.12 && Math.abs(b - tall) < 0.12)` },
];
