// Checks for things a person asks for in one breath (jobs, time and weather, lines, scenes, fights, clips, faces, shots,
// a car's looks) that until now were only shown by the answer of the call itself. Each reads the game's own natives,
// bones, camera or picture before, during and after, and has a control beside it that must not change. They add no calls.
//   node tools/check/verify.mjs --all --only "proof_direct:"
const START = `
      const flat = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]), far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
      const MAN = "a_m_x_aa_activewear_casual_mixed_mid_00";
      const soon = async (is, ms = 4000) => { for (const end = Date.now() + ms; ;) { if (await is()) return true; if (Date.now() > end) return false; await sleep(100); } };
      // How far hands, feet and head move against the pelvis: a body that only stands and breathes stays under a few centimetres.
      const LIMBS = ["SKEL_Pelvis", "SKEL_Head", "SKEL_L_Hand", "SKEL_R_Hand", "SKEL_L_Foot", "SKEL_R_Foot"];
      const stance = async p => { const b = (await p.bones(LIMBS)).bones.map(q => q.pos); return b.slice(1).map(q => q.map((v, i) => v - b[0][i])); };
      const moves = async (people, ms = 2000) => { const first = await Promise.all(people.map(stance)), most = people.map(() => 0); for (const end = Date.now() + ms; Date.now() < end;) { await sleep(90); (await Promise.all(people.map(stance))).forEach((s, i) => s.forEach((q, k) => { most[i] = Math.max(most[i], far(q, first[i][k])); })); } return most.map(v => +v.toFixed(3)); };`;
const game = (name, code, more = {}) => ({ name: 'game: ' + name, in: ['game'], changes: true, code: START + code, ...more });
const both = (name, code) => game(name, code, { name, in: ['sim', 'game'] });

export const checks = [
  // B38 Jobs, holds, conditions, parallel waits
  both('a job ticks until it is stopped, a hold puts its value back over another write at its next turn, a wait ends when its condition comes true and not before, and three waits at once end in their own order', `
      const p = await me.pos(), boxes = []; for (let i = 0; i < 3; i++) boxes.push(await spawn.model("prop_am_con_crate_01a", { at: [p[0] + 3 + 2 * i, p[1] + 5, p[2]] }));
      const alpha = async b => Number(await native.GET_ENTITY_ALPHA(b)), paint = (b, v) => native.call("SET_ENTITY_ALPHA", b, v, false), low = b => cond.native(["GET_ENTITY_ALPHA", b], "<", 100), tag = "direct" + Date.now(); let hold = false;
      try {
        await game.every(0, [["GET_GAME_TIMER"]], { for: 30000, name: tag });
        const ticks = async () => (await game.job(tag)).ticks; await sleep(400); const a = await ticks(); await sleep(400); const b = await ticks(); await game.stopJob(tag); const c = await ticks(); await sleep(500); const d = await ticks();
        log("ticks", a, b, "| stopped", c, d);
        await expect("the job ticked on, and not once more after it was stopped", a > 3 && b > a + 3 && d === c);
        await game.every(0, [["SET_ENTITY_ALPHA", boxes[0], 90, false]], { for: 30000, name: tag + "h" }); hold = true; await sleep(200);
        // The other write can be seen until the hold has had its next turn (a frame, now and then two); after that turn it cannot.
        const held = [], turns = async () => (await game.job(tag + "h")).ticks; for (let i = 0; i < 8; i++) { await paint(boxes[0], 255); const n = await turns(), t = Date.now(), again = await soon(async () => await turns() > n, 2000); held.push([again && await alpha(boxes[0]), Date.now() - t]); }
        await game.stopJob(tag + "h"); hold = false; await sleep(150); await paint(boxes[0], 255); await sleep(200); const free = await alpha(boxes[0]);
        log("held", held, "| let go", free);
        await expect("each time the hold has run again its 90 is back", held.length === 8 && held.every(v => v[0] === 90));
        await expect("control: once let go the same write lasts", free === 255);
        for (const q of boxes) await paint(q, 255); await sleep(150);
        const t0 = Date.now(), done = [], waits = boxes.map((q, i) => until.any({ low: low(q) }, { timeout: 12000, soft: true }).then(r => done.push({ box: i, fired: r.fired, ms: Date.now() - t0 })));
        await sleep(1200); const early = done.length, told = {};
        for (const i of [2, 0, 1]) { told[i] = Date.now() - t0; await paint(boxes[i], 40); await sleep(600); }
        await Promise.all(waits); log("waits", done, "changed at", told);
        await expect("none of the three ended before anything changed", early === 0);
        await expect("they ended in the order the boxes changed: 2, 0, 1", done.map(x => x.box).join() === "2,0,1" && done.every(x => x.fired === "low"));
        await expect("each within half a second of its own change", done.every(x => x.ms >= told[x.box] && x.ms < told[x.box] + 550));
        const never = await until.any({ low: cond.native(["GET_ENTITY_ALPHA", boxes[0]], ">", 300) }, { timeout: 700, soft: true });
        await expect("a wait for what never comes says that its time ran out", never.timedOut === true && !never.fired);
        return true;
      } finally { if (hold) await game.stopJob(tag + "h").catch(() => {}); await game.stopJob(tag).catch(() => {}); for (const q of boxes) await q.delete().catch(() => {}); }`),

  // B39 Time, weather, snapshot / restore
  game("the clock and the weather are set, read by the game's own natives, and put back by a snapshot together with where the player stood", `
      const read = async () => { const [h, m, w, f] = await native.batch([["GET_CLOCK_HOURS"], ["GET_CLOCK_MINUTES"], ["GET_PREV_WEATHER_TYPE_HASH_NAME"], ["GET_ENTITY_COORDS", me, false]]); return { min: h * 60 + m, weather: Number(w) >>> 0, pos: f }; };
      const apart = (a, b) => Math.abs((a - b + 2160) % 1440 - 720), kept = await game.snapshot(), a = await read(); let back = null;
      try {
        const want = /RAIN|THUNDER/.test((await game.weather()).name) ? "SUNNY" : "THUNDER", hour = (Math.floor(a.min / 60) + 11) % 24;
        const w = await game.weather(want), c = await game.setClock(hour, 20); await me.teleport([a.pos[0] + 7, a.pos[1], a.pos[2]], { exact: true }); await sleep(300);
        const b = await read(); back = await game.restore(kept); await sleep(300); const z = await read();
        log({ want, said: [w.state, c.state], before: a, changed: b, after: z, back: [back.state, back.restored, back.failed] });
        await expect("the game's own weather is another one than before", b.weather !== a.weather);
        await expect("the game's own clock stands at the hour asked for, eleven hours off", apart(b.min, hour * 60 + 20) <= 3 && apart(b.min, a.min) > 300);
        await expect("the player stands seven metres away", flat(a.pos, b.pos) > 6);
        await expect("restored: the weather, the clock and the place are the ones from before", back.state === "verified" && z.weather === a.weather && apart(z.min, a.min) <= 5 && flat(a.pos, z.pos) < 1.5);
        return true;
      } finally { if (!back) await game.restore(kept).catch(() => {}); }`),

  // B41 Speech lines
  game("a recorded line is heard from the player by the game's own word for it, ends by itself, and a line that voice lacks never starts", `
      const speaks = async () => !!(await native.IS_ANY_SPEECH_PLAYING(me)); await soon(async () => !(await speaks()), 8000);
      const watch = async ms => { const t0 = Date.now(), on = []; while (Date.now() - t0 < ms) { if (await speaks()) on.push(Date.now() - t0); await sleep(60); } return on; };
      const quiet = await watch(1500), lines = {};
      for (const cue of [0x080AD4ED, 0x3780E306]) { const r = await me.speak(cue), on = await watch(6000); lines[cue.toString(16)] = { said: [r.accepted, r.playing, r.state], samples: on.length, fromMs: on[0], toMs: on.at(-1) }; await soon(async () => !(await speaks()), 6000); }
      const no = await me.speak(0x12345678), none = await watch(2000);
      log("quiet before", quiet.length, lines, "a line he lacks", [no.accepted, no.state], none.length);
      await expect("nobody spoke before", quiet.length === 0);
      await expect("each of the two lines was accepted and playing in several readings", Object.values(lines).every(l => l.said[0] && l.said[1] && l.samples >= 3));
      await expect("each ended by itself", Object.values(lines).every(l => l.toMs < 5900));
      await expect("control: the line he lacks is declined and nothing is ever playing", no.accepted === false && no.state === "failed" && none.length === 0);
      return true;`),

  // B42 Game anim scenes on cue, B52 Anim scenes with your cast
  game("one of the game's own anim scenes starts on its cue and not before, with the actor who was cast: the game says he plays it, and a second time his body is in the same pose at the same moment, which his double beside him never is", `
      const [x, y, z] = await me.pos(), actor = await spawn.ped("cs_mandy", { hold: true, at: [x + 3, y + 4, z] }), other = await spawn.ped("cs_mandy", { hold: true, at: [x + 7, y + 4, z] }); let sc, started = false, stopped = null;
      const plays = async p => !!(await native.IS_ENTITY_PLAYING_ANIM_SCENE(p, 31, null)), CUE = 1.5;
      try {
        await sleep(800); sc = await anim.scene.create("0x8BD45BC8"); await sc.bind({ brian: actor }); await sc.origin(actor); const home = await actor.pos(), loaded = await sc.load();
        // The body as the distances between pelvis, head, hands and feet: turning or being moved leaves them alone, another pose does not.
        const shape = async p => { const b = (await p.bones(LIMBS)).bones.map(q => q.pos), l = []; for (let i = 0; i < b.length; i++) for (let j = i + 1; j < b.length; j++) l.push(far(b[i], b[j])); return l; }, other_ = (a, b) => +Math.max(...a.map((v, i) => Math.abs(v - b[i]))).toFixed(3), stood = await Promise.all([actor, other].map(shape));
        const rows = [], t0 = Date.now(); let on = true, startAt = null;
        const watch = (async () => { while (on) { const s = (Date.now() - t0) / 1000, [a, b, pose, double] = await Promise.all([plays(actor), plays(other), shape(actor), shape(other)]); rows.push({ s, end: (Date.now() - t0) / 1000, a, b, pose, double }); await sleep(15); } })();
        const seq = await anim.sequence({ actors: { lead: actor }, duration: 4, cues: [{ at: CUE, run: async () => { startAt = (Date.now() - t0) / 1000; started = true; await sc.start(); return true; } }, { at: 2.4, run: async () => { const c = await sc.checkCast({ brian: actor }), w = await sc.checkCast({ brian: other }); return { ok: c.state === "verified" && w.state === "mismatch", cast: c.state, wrong: w.state }; } }] });
        on = false; await watch;
        const early = rows.filter(r => r.end < startAt), late = rows.filter(r => r.s > startAt + 0.7), first = rows.find(r => r.a), wentM = far(await actor.pos(), home); await shot({ focus: actor, maxWidth: 960, overlay: false, save: (await capture.status()).outDir + "/direct-scene.jpg" });
        log({ seq: seq.state, reason: seq.reason, loaded, startAt, first: first?.s, early: early.length, late: [late.length, late.filter(r => r.a).length], double: rows.filter(r => r.b).length, wentM, cues: seq.cues?.map(c => [c.at, c.lateMs, c.result]) });
        await expect("the sequence ran, and the scene had the actor cast and not his double", seq.state !== "failed" && seq.cues.length === 2);
        await expect("before the cue the game said in every reading that he plays no scene", early.length >= 8 && early.every(r => !r.a));
        await expect("within 0.7 s after it, and from then on, that he does", !!first && first.s - startAt < 0.7 && late.length >= 8 && late.every(r => r.a));
        await expect("control: his double never plays one", rows.every(r => !r.b));
        stopped = await sc.stop(); started = false; const over = await soon(async () => !(await plays(actor)), 4000);
        await expect("stopped: the game says he plays none any more", over); await sc.release(); sc = null;
        // The same scene again from the same place. A scene is the same every time; a man who stands about is not.
        await actor.setPos(home); await sleep(1500); const rest = await shape(actor); sc = await anim.scene.create("0x8BD45BC8"); await sc.bind({ brian: actor }); await sc.origin(actor); await sc.load();
        const again = [], t1 = Date.now(); started = true; await sc.start(); while (Date.now() - t1 < 2400) { again.push({ s: (Date.now() - t1) / 1000, pose: await shape(actor) }); await sleep(60); }
        const pairs = late.map(r => { const s = r.s - startAt, q = again.reduce((m, v) => Math.abs(v.s - s) < Math.abs(m.s - s) ? v : m); return { off: Math.abs(q.s - s), same: other_(r.pose, q.pose), double: other_(r.double, q.pose), rest: other_(rest, q.pose) }; }).filter(q => q.off < 0.2);
        const same = Math.max(...pairs.map(q => q.same)), apart = Math.min(...pairs.map(q => q.double)), before = Math.min(...pairs.map(q => q.rest));
        log({ compared: pairs.length, sameM: same, doubleM: apart, standingM: before });
        await expect("in both plays his body is in the same pose at the same moment, within 3 cm", pairs.length >= 8 && same < 0.03);
        await expect("control: standing, he and his double were never in it, by 10 cm at least", apart > 0.1 && before > 0.1);
        return true;
      } finally { try { if (sc && started) await sc.stop(); } catch {} finally { if (sc) await sc.release().catch(() => {}); await actor.delete().catch(() => {}); await other.delete().catch(() => {}); } }`),

  // B45 Ambient events: police, fights, fires
  game("a fight costs health and leaves a man alone who stands free beside it, and a burning car burns by the game's own word while its twin does not", `
      const [x, y, z] = await me.pos(), made = [], keep = e => (made.push(e), e);
      try {
        await law.clear(); const a = keep(await spawn.ped(MAN, { at: [x + 5, y + 5, z] })), b = keep(await spawn.ped(MAN, { at: [x + 6.5, y + 5, z] })), c = keep(await spawn.ped(MAN, { at: [x + 5.7, y + 8, z] }));
        const all = [a, b, c], health = () => Promise.all(all.map(p => p.health())), fights = async () => (await Promise.all(all.map(p => native.IS_PED_IN_COMBAT(p, null)))).map(Boolean);
        await sleep(600); const h0 = await health(), f0 = await fights(); await a.fight(b); await b.fight(a); let seen = [false, false, false], h1 = h0;
        await soon(async () => { const f = await fights(); seen = seen.map((s, i) => s || f[i]); h1 = await health(); return seen[0] && seen[1] && (h1[0] < h0[0] || h1[1] < h0[1]); }, 25000); const awayM = [await c.distance(a), await c.distance(b)];
        // He is free, three metres off. Told to fight at the end he does: he could have, and the reading would have shown it.
        await c.fight(a); const could = await soon(async () => (await fights())[2], 8000);
        log("fight", { before: f0, seen, h0, h1, awayM, could });
        await expect("nobody fought before", f0.every(v => !v));
        await expect("both fight, and at least one of them has lost health", seen[0] && seen[1] && (h1[0] < h0[0] || h1[1] < h0[1]));
        await expect("the third man, free to join, did not fight and is unhurt", !seen[2] && h1[2] === h0[2]);
        await expect("control: told to, he fights as well", could);
        for (const p of all) await p.delete();
        const car = keep(await spawn.vehicle("emperor", { inside: false, at: [x - 8, y + 16, z + 0.6] })), twin = keep(await spawn.vehicle("emperor", { inside: false, at: [x - 24, y + 16, z + 0.6], keepPrevious: true }));
        await sleep(600); const burns = async () => [!!(await native.IS_ENTITY_ON_FIRE(car)), !!(await native.IS_ENTITY_ON_FIRE(twin)), Number(await native.GET_NUMBER_OF_FIRES_IN_RANGE(await car.pos(), 6))];
        const none = await burns(), f = await world.fire(car); await sleep(500); const on = await burns(), o = await world.extinguish(car); await sleep(500); const off = await burns();
        log("fire", { none, on, off, said: [f.state, f.burning, o.state, o.burning] });
        await expect("before: neither car burns", !none[0] && !none[1] && none[2] === 0);
        await expect("on fire: that car burns, with flames round it, and its twin does not", on[0] && !on[1] && on[2] > 0);
        await expect("put out: nothing burns", !off[0] && off[2] === 0);
        return true;
      } finally { for (const e of made) await e.delete().catch(() => {}); await law.clear().catch(() => {}); }`),

  game('police called to a place are officers who were not there before, and the stars the player gets while they drive are held at none once they are there', `
      const from = await me.pos(), COP = /police|cop|sheriff|swat|trooper/i, level = async () => Number(await native.GET_PLAYER_WANTED_LEVEL("player")), limit = Number(await native.GET_MAX_WANTED_LEVEL());
      const near = async () => { const l = (await world.scan({ radius: 60 })).peds, n = await Promise.all(l.map(async p => p.seen?.name ?? await p.name().catch(() => ""))); return l.filter((p, i) => COP.test(String(n[i])) || COP.test(String(p.seen?.model ?? ""))).map(p => String(p.handle)); };
      try {
        await me.teleport([-2992, -334, 6]); await law.clear(); await world.clear({ radius: 250, kinds: ["vehicles", "peds"] });
        // A run of checks holds the limit at 0, and then no star can come from anywhere: here it is the game's own, and the police see the player.
        await native.call("SET_MAX_WANTED_LEVEL", 5); const before = await near(), way = [], knows = s => !!s.known && Object.values(s.known).some(Boolean); let driving = true, knew = false;
        const watch = (async () => { while (driving) { const s = await law.status(); way.push(s.stars); knew = knows(s); await sleep(250); } })(), d = await law.dispatch(me, { wait: 90 }); driving = false; await watch; const after = await near(), held = [];
        for (let i = 0; i < 40; i++) { held.push(await level()); await sleep(200); } const later = await law.status(), stayed = await near();
        log({ knew, later, stayed: stayed.filter(h => after.includes(h)).length, before, after, said: [d.state, d.officersNearby, d.arrivedS], limitBefore: limit, onTheWay: { readings: way.length, most: Math.max(...way), first: way.findIndex(v => v > 0) }, there: { readings: held.length, most: Math.max(...held) } });
        await expect("no officer was there", before.length === 0);
        await expect("now one is, by the models of the people within 60 m, and the call says so", after.length > 0 && d.state === "verified");
        await expect("for eight seconds with them there the player has no star in any reading", held.length === 40 && held.every(v => v === 0));
        await expect("the police knew the player when they came: the case in which stars would come back", knew);
        await expect("control: on their way the game had given him stars, so without the hold there would be some", way.some(v => v > 0));
        return true;
      } finally { await law.release(); await native.call("SET_MAX_WANTED_LEVEL", 0); await law.clear(); await native.call("SET_MAX_WANTED_LEVEL", limit); await world.clear({ radius: 250, kinds: ["vehicles", "peds"] }); await me.teleport(from); }`),

  // B49 Clip search, play, check, stop; B51 Full-body clips on NPCs
  game("words find a clip, a bystander plays it with his whole body by the game's own word for it, and stops when told; the man beside him stands still", `
      // Away from the road, where a passing car makes a man who stands still move.
      const home = await me.pos(); await me.teleport([-2822.85, -281.13, 3.71]); await sleep(800); await world.clear({ radius: 60 });
      const [x, y, z] = await me.pos(), made = []; for (const dx of [3, 6]) made.push(await spawn.ped(MAN, { at: [x + dx, y + 4, z], hold: true, heading: 180 }));
      const [p, still] = made, key = v => /^0x/i.test(v) ? Number(v) : { joaat: v };
      const plays = (q, s) => native.IS_ENTITY_PLAYING_ANIM(q, key(s.dict), key(s.clip), 1).then(Boolean);
      try {
        // Someone just made still finds his feet for a moment: that is no standing still.
        const heads = () => Promise.all([p, still].map(async q => { const l = []; for (let i = 0; i < 12; i++) { l.push((await stance(q))[0][2]); await sleep(120); } return +l.sort((a, b) => a - b)[6].toFixed(2); }));
        await sleep(2500); const calm = await moves([p, still], 1500), up = await heads();
        const r = await anim.perform(p, "pushups", { durationMs: 20000 }); await expect("words found a clip that started: " + (r.selected?.clip ?? r.reason), !!r.selected);
        const s = r.selected, during = [await plays(p, s), await plays(still, s)], down = await heads(), body = await moves([p, still], 2500); await shot({ focus: [p, still], maxWidth: 960, overlay: false, save: (await capture.status()).outDir + "/direct-pushups.jpg" });
        const dance = { dict: "gameplay@locomotion@male_character@jason@special@dance@rock@relationship@with_lucia@style_a@loop", clip: "jason_0_loop_rf" };
        await anim.stop(p, s.dict, s.clip); await sleep(500); const after = await plays(p, s);
        const d0 = await plays(p, dance), d = await anim.play(p, dance.dict, dance.clip, { durationMs: 20000 }); await sleep(400);
        const d1 = await plays(p, dance), feet0 = (await p.bones(["SKEL_L_Foot", "SKEL_R_Foot", "SKEL_L_Hand", "SKEL_R_Hand"])).bones.map(b => b.pos), most = [0, 0, 0, 0];
        for (const end = Date.now() + 3000; Date.now() < end;) { await sleep(90); (await p.bones(["SKEL_L_Foot", "SKEL_R_Foot", "SKEL_L_Hand", "SKEL_R_Hand"])).bones.forEach((b, i) => { most[i] = Math.max(most[i], far(b.pos, feet0[i])); }); }
        await anim.stop(p, dance.dict, dance.clip); await sleep(500); const d2 = await plays(p, dance);
        log({ found: s, calm, during, headAbovePelvisM: { before: up, during: down }, body, after, dance: [d0, d1, d2, d.state], feetAndHandsM: most.map(v => +v.toFixed(2)) });
        await expect("he plays it and the man beside him does not", during[0] && !during[1]);
        // Not how far each moves, before or beside him: a man who only stands lifts an arm now and then, to shade his eyes.
        await expect("he moves: " + body[0], body[0] > 0.06); await expect("before, both stand upright: " + up, up[0] > 0.45 && up[1] > 0.45);
        await expect("he is down on hands and feet, his head no more than 0.35 m above his pelvis, and the man beside him upright: " + down, down[0] < 0.35 && down[1] > 0.45);
        await expect("stopped: he plays it no more", after === false);
        await expect("a dance by its name: not before, then, and not after", !d0 && d1 && !d2);
        await expect("it moves both feet and both hands", most[0] > 0.08 && most[1] > 0.08 && most[2] > 0.08 && most[3] > 0.08);
        return true;
      } finally { for (const e of made) await e.delete().catch(() => {});  await me.teleport(home).catch(() => {}); }`),

  // B50 Multi-actor sequences with a camera
  game('two people and a camera go through one sequence: both play while the camera travels past them, frame by frame, and afterwards neither plays and the picture is the game\'s own', `
      const [x, y, z] = await me.pos(), dict = "0xF72F8FF5", clip = "var04", a = await spawn.ped("cs_mandy", { at: [x + 3, y + 6, z], hold: true }), b = await spawn.ped("cs_mandy", { at: [x + 5, y + 6, z], hold: true });
      const plays = async () => (await Promise.all([a, b].map(q => native.IS_ENTITY_PLAYING_ANIM(q, Number(dict), { joaat: clip }, 1)))).map(Boolean);
      try {
        await sleep(600); const c = [x + 4, y + 6, z + 0.4], A = [x + 1, y, z + 1], B = [x + 7, y, z + 1], before = await plays(), t = await cam.trace({ seconds: 20 }); let mid, frame, pose;
        const r = await anim.sequence({ actors: { one: a, two: b }, duration: 3, timeline: { tracks: [{ name: "cam", kind: "camera", keys: [{ at: 0, pos: A, target: c, fov: 50 }, { at: 3, pos: B, target: c, fov: 50 }] }] },
          cues: [{ at: 0.2, actor: "one", dict, clip, checkAt: [1, 2.2] }, { at: 0.2, actor: "two", dict, clip, checkAt: [1, 2.2] }, { at: 1.5, checkCamera: true }, { at: 1.6, run: async () => { [mid, frame] = await Promise.all([plays(), spatial.inShot([a, b], { occlusion: false })]); return true; } }] });
        const { rows } = await t.stop(), shown = rows.filter(q => q.script && q.sent && q.s > 0 && q.s < 3), off = shown.map(q => far(q.pos, A.map((v, i) => v + (B[i] - v) * q.s / 3))), after = await plays();
        log({ state: r.state, reason: r.reason, notVerified: [...r.cues, ...r.cleanup].filter(q => q.result?.state !== "verified").map(q => [q.kind, q.label || q.actor, q.result?.state, q.error || q.result?.reason, q.result?.problems]), before, mid, after, frames: shown.length, worstM: Math.max(...off), wentM: far(shown[0].pos, shown.at(-1).pos), inFrame: frame?.map(f => [f.onScreen, f.screenBox]), end: rows.at(-1).ownOnScreen });
        await expect("the sequence ended well", r.state !== "failed" && r.cues.every(q => !q.error));
        await expect("neither played before, both in the middle, neither after", !before.some(Boolean) && mid.every(Boolean) && !after.some(Boolean));
        await expect("the camera travelled the six metres, never more than 5 cm off its path in any frame", shown.length > 30 && Math.max(...off) < 0.05 && far(shown[0].pos, shown.at(-1).pos) > 5.5);
        await expect("both were in the picture in the middle of it", frame.every(f => f.onScreen && f.screenBox));
        await expect("afterwards the picture is the game's own camera's", !rows.at(-1).script && rows.at(-1).ownOnScreen);
        return true;
      } finally { await a.delete().catch(() => {}); await b.delete().catch(() => {}); }`),

  // B55 Facial cues (props in hand: moving.mjs, the bottle)
  game('an expression changes the face, four times in turn with the face at rest, and it goes back every time; two moods are held as asked', `
      // Away from the road: someone hit by a car wears the mood of the injured, and no other.
      const home = await me.pos(); await me.teleport([-2822.85, -281.13, 3.71]); await sleep(800); await world.clear({ radius: 60 });
      const [x, y, z] = await me.pos(), p = await spawn.ped(MAN, { hold: true, at: [x + 3, y + 3, z], heading: 180 }), dir = (await capture.status()).outDir;
      // The distances between the bones of the face: turning the head or breathing leaves them alone, only the face changes them.
      const id = async n => Number(await native.GET_ENTITY_BONE_INDEX_BY_NAME(p, { joaat: n }));
      try {
        const head = await id("skel_head"), clav = await id("skel_r_clavicle"), idx = Array.from({ length: Math.max(0, clav - head - 1) }, (_, i) => head + 1 + i); let pairs = null;
        await expect("the person has bones in the face: " + idx.length, idx.length > 30);
        const read = async () => { const v = await native.batch(idx.map(i => ["GET_WORLD_POSITION_OF_ENTITY_BONE", p, i])); if (!pairs) { pairs = []; for (let i = 0; i < v.length; i++) for (let j = i + 1; j < v.length; j++) { const u = far(v[i], v[j]); if (u > 0.01 && u < 0.2) pairs.push([i, j]); } } return pairs.map(([i, j]) => far(v[i], v[j]) * 1000); };
        // A face at rest twitches and blinks by as much as a face that is made, so one comparison says little. Each face is
        // read four times, in turn with rest, as the middle of nine readings.
        const face = async () => { const l = []; for (let i = 0; i < 9; i++) { l.push(await read()); await sleep(100); } return l[0].map((_, q) => l.map(v => v[q]).sort((a, b) => a - b)[4]); };
        // How far one set of stretches stands apart from the others, against how far each set is from itself. A distance that
        // changes by a millimetre or more counts one, so that a single large twitch does not decide it.
        const table = w => { const d = w.map(() => []); for (let a = 0; a < w.length; a++) for (let b = a + 1; b < w.length; b++) { let n = 0; for (let q = 0; q < pairs.length; q++) n += Math.min(1, Math.abs(w[a][q] - w[b][q])); d[a][b] = d[b][a] = n / pairs.length; } return d; };
        const apart = (d, set) => { const inn = d.map((_, i) => set.includes(i)); let a = 0, an = 0, i = 0, n = 0, o = 0, on = 0; for (let x = 0; x < d.length; x++) for (let y = x + 1; y < d.length; y++) if (inn[x] !== inn[y]) { a += d[x][y]; an++; } else if (inn[x]) { i += d[x][y]; n++; } else { o += d[x][y]; on++; } return a / an - (i / n + o / on) / 2; };
        const choose = (n, k) => { const out = [], go = (s, l) => { if (l.length === k) return void out.push(l); for (let i = s; i < n; i++) go(i + 1, [...l, i]); }; go(0, []); return out; };
        // The first four stretches are the ones asked about. Is that the most telling way to pick four of them all?
        const first = w => { const d = table(w), sets = choose(w.length, 4), real = apart(d, [0, 1, 2, 3]); return { real: +real.toFixed(4), otherwise: +Math.max(...sets.filter(t => t[3] !== 3 && !(w.length === 8 && t[0] === 4)).map(t => apart(d, t))).toFixed(4), ways: sets.length }; };
        const rest = [], got = { tongue: [], angry: [], sleeping: [] }, said = []; let seen = null;
        // The game moves a face as it should only while it is in the picture: so the camera stays on it all the time.
        await cam.closeup(p, "face"); await sleep(1500); await read();
        for (let r = 0; r < 4; r++) {
          rest.push(await face());
          const e = await p.expression("tongue out", { seconds: 4 }); said.push(e.state); await sleep(700);
          if (!r) seen = await shot({ maxWidth: 960, overlay: false, fresh: true, save: dir + "/direct-face-tongue.jpg" });
          got.tongue.push(await face()); await sleep(3500); rest.push(await face());
          for (const m of ["angry", "sleeping"]) { const o = await p.mood(m); await sleep(1300); got[m].push(await face()); if (!r && m === "sleeping") await shot({ maxWidth: 960, overlay: false, fresh: true, attach: false, save: dir + "/direct-face-sleeping.jpg" }); said.push(o.state === "verified" && (await p.mood()).mood === m ? "verified" : o.state); }
          await p.mood(null); await sleep(1500);
        }
        // "happy" is not among them: on this man it moved too little to tell from chance (111 distances against 258, then 776 against 739).
        // Each face against the eight stretches at rest. Of the 495 ways to pick four of those twelve, the four real ones have
        // to stand apart most: twitches alone do that once in 495 times.
        const n = Object.fromEntries(Object.entries(got).map(([k, l]) => [k, first([...l, ...rest])])), moods = first([...got.angry, ...got.sleeping]), left = +apart(table(rest), [1, 3, 5, 7]).toFixed(4),
          far4 = table([...got.tongue, ...rest]), mean = (a, b) => { let s = 0; for (const i of a) for (const k of b) s += far4[i][k]; return +(s / a.length / b.length).toFixed(4); }, after = [5, 7, 9, 11], home4 = { fromRestBefore: mean(after, [4, 6, 8, 10]), fromTongue: mean(after, [0, 1, 2, 3]) };
        log({ bones: idx.length, distances: pairs.length, apart: n, angryAgainstSleeping: moods, restAfterTongueAgainstBefore: left, restAfterTongue: home4, said, picture: seen.saved });
        await expect("the game holds every expression and mood asked for", said.length === 12 && said.every(s => s === "verified"));
        // Asked of the tongue alone. A mood against rest is too little for the bones: "sleeping" closes the eyes, and lids are no bones; "angry" stood apart in four runs of eight, and the two from each other in six of eight. They are read back and logged; that they show is for pictures.
        for (const [k, v] of Object.entries(n)) if (k === "tongue") await expect(k + ": its four stretches stand apart from rest, more than any other four of the twelve: " + v.real + " against " + v.otherwise, v.real > v.otherwise);
        await expect("it goes back: after the tongue the face is nearer to the rest before than to the tongue", home4.fromRestBefore < home4.fromTongue);
        return true;
      } finally { await cam.release().catch(() => {}); await p.delete().catch(() => {}); await me.teleport(home).catch(() => {}); }`),

  // B58 Orbit (re-offset: timeline.mjs; focus: capture.mjs)
  game('an orbit goes once round the player at its distance, looking at him in every frame, and a half turn goes half round', `
      const p = await me.pos(), turn = (a, b) => ((a - b + 540) % 360) - 180, got = {};
      for (const degrees of [360, 180]) {
        const t = await cam.trace({ seconds: 25 }), h = await cam.orbit(me, { seconds: 5, radius: 6, height: 1.5, degrees }); try { for (let i = 0; i < 90 && (await h.status()).playback === "playing"; i++) await sleep(100); } finally { await h.stop(); }
        const rows = (await t.stop()).rows.filter(r => r.script && r.sent && r.s > 0), at = rows.map(r => Math.atan2(r.pos[1] - p[1], r.pos[0] - p[0]) * 57.29578), r = rows.map(q => flat(q.pos, p));
        let round = 0, back = 0; for (let i = 1; i < at.length; i++) { const d = turn(at[i], at[i - 1]); round += d; if (d < -0.05) back++; }
        const aim = rows.map(q => { const want = Math.atan2(-(p[0] - q.pos[0]), p[1] - q.pos[1]) * 57.29578; return Math.abs(turn(q.rot[2], want)); });
        got[degrees] = { frames: rows.length, round: +round.toFixed(1), back, radius: [Math.min(...r), Math.max(...r)].map(v => +v.toFixed(2)), aimDeg: +Math.max(...aim).toFixed(2) };
      }
      log(got);
      await expect("a full turn: 360 degrees round, never backwards", got[360].frames > 60 && Math.abs(got[360].round - 360) < 10 && got[360].back === 0);
      await expect("control: a half turn is 180", Math.abs(got[180].round - 180) < 8);
      await expect("six metres away and looking at him in every frame", Object.values(got).every(g => g.radius[0] > 5.8 && g.radius[1] < 6.2 && g.aimDeg < 3));
      return true;`),

  // B59 Contact sheets (HDR is not shown here: this computer's screen is not an HDR one)
  game('a contact sheet holds its frames in order: each is the view the camera had at that moment, and none of the other five', `
      const [x, y, z] = await me.pos(), clock = await game.clock(), dir = (await capture.status()).outDir, eye = [x, y, z + 30]; let h;
      // A picture as the colours of twenty fields of its middle, less its average: the light may change, the view may not.
      const fields = (file, [l, t, r, b]) => { const c = []; for (let v = 0; v < 4; v++) for (let u = 0; u < 5; u++) { const X = q => l + (r - l) * (0.1 + 0.8 * q / 5), Y = q => t + (b - t) * (0.1 + 0.8 * q / 4); c.push(vision.tones(file, [X(u), Y(v), X(u + 1), Y(v + 1)]).mean); } const m = [0, 1, 2].map(k => c.reduce((n, q) => n + q[k], 0) / c.length); return c.map(q => q.map((n, k) => n - m[k])); };
      const unlike = (a, b) => a.reduce((n, q, i) => n + far(q, b[i]), 0) / a.length;
      try {
        await game.setClock(12, 0); await cam.set({ pos: eye, rot: [-12, 0, 0], fov: 50 }); await cam.steady(); await shot({ maxWidth: 320, overlay: false, fresh: true, attach: false, save: dir + "/direct-sheet-first.jpg" }); await cam.release();
        const t = await cam.trace({ seconds: 25 }); h = await timeline.start({ duration: 12, tracks: [{ name: "cam", kind: "camera", keys: [0, 1, 2, 3, 4, 5, 6].map(i => ({ at: i * 2, pos: eye, rot: [-12, 0, ((i * 80 + 180) % 360) - 180], fov: 50 })) }] }); await sleep(300);
        const s = await capture.sheet({ frames: 6, everyMs: 700, columns: 3, width: 960, format: "png", overlay: false, save: dir + "/direct-sheet.png" }); await h.stop(); h = null; const rows = (await t.stop()).rows.filter(r => r.script);
        // Where the camera was at the moment of each frame, from the trace; then a still from there, taken afterwards.
        const views = s.frames.map(f => rows.reduce((m, r) => Math.abs(r.clockMs - f.clockMs) < Math.abs(m.clockMs - f.clockMs) ? r : m)), stills = [];
        for (const [i, v] of views.entries()) { await cam.set({ pos: v.pos, rot: v.rot, fov: v.fov }); await sleep(900); stills.push(fields((await shot({ maxWidth: 320, format: "png", overlay: false, fresh: true, attach: false, save: dir + "/direct-sheet-still-" + i + ".png" })).saved, [0, 0, 1, 1])); }
        const tiles = s.frames.map((_, i) => fields(s.path, [(i % 3) / 3, Math.floor(i / 3) / 2, (i % 3 + 1) / 3, (Math.floor(i / 3) + 1) / 2])), table = tiles.map(a => stills.map(b => +unlike(a, b).toFixed(1))), nearest = table.map(l => l.indexOf(Math.min(...l)));
        log({ offsets: s.frames.map(f => f.offsetMs), awayMs: views.map((v, i) => Math.round(v.clockMs - s.frames[i].clockMs)), yaw: views.map(v => Math.round(v.rot[2])), nearest, table, path: s.path });
        await expect("six frames in two rows of three, each its own", s.frames.length === 6 && s.columns === 3 && s.rows === 2 && s.frames.every(f => !f.repeated));
        await expect("they are 0.7 s apart, within 0.1 s", s.frames.every((f, i) => Math.abs(f.offsetMs - 700 * i) < 100));
        await expect("the trace has the camera at the moment of each frame", views.every((v, i) => Math.abs(v.clockMs - s.frames[i].clockMs) < 60));
        await expect("each frame is most like the still from its own moment, clearly more than like any other", table.every((l, i) => nearest[i] === i && l.every((n, k) => k === i || n > 1.25 * l[i])));
        return true;
      } finally { if (h) await h.stop().catch(() => {}); await cam.release().catch(() => {}); await game.setClock(clock.hours, clock.minutes); }`),

  // B62 Shot grammar: coverage and reverse angles (the dolly zoom: live_proofs.mjs)
  game('two people are covered in three shots cut one after the other: both together, over one shoulder and the reverse, each on its side of the frame in all three; a camera across the line swaps them', `
      const [x, y, z] = await me.pos(), a = await spawn.ped(MAN, { at: [x + 3, y + 7, z], heading: 270, hold: true }), b = await spawn.ped(MAN, { at: [x + 5, y + 7, z], heading: 90, hold: true });
      try {
        await sleep(700); const [pa, pb] = await Promise.all([a.pos(), b.pos()]), eye = 0.6, m = [(pa[0] + pb[0]) / 2, pa[1], pa[2]], up = (p, dx, dy, h) => [p[0] + dx, p[1] + dy, p[2] + h];
        // The line runs from a to b (east). All three cameras stand south of it, so a stays left and b right.
        const S = { master: [up(m, 0, -4, 0.8), up(m, 0, 0, 0.3), 45], overA: [up(pa, -1.1, -0.55, eye + 0.15), up(pb, 0, 0, eye), 40], overB: [up(pb, 1.1, -0.55, eye + 0.15), up(pa, 0, 0, eye), 40], across: [up(m, 0, 4, 0.8), up(m, 0, 0, 0.3), 45] }, names = Object.keys(S), t = await cam.trace({ seconds: 20 }), seen = {}, dir = (await capture.status()).outDir;
        const h = await timeline.start({ duration: 6, tracks: [{ name: "cam", kind: "camera", keys: names.flatMap((n, i) => [{ at: i * 1.5, pos: S[n][0], target: S[n][1], fov: S[n][2], ...(i ? { cut: true } : {}) }, { at: i * 1.5 + 1.45, pos: S[n][0], target: S[n][1], fov: S[n][2] }]) }] });
        try { for (const [i, n] of names.entries()) { while (((await h.status()).seconds ?? 0) < i * 1.5 + 0.45) await sleep(40); const f = await spatial.inShot([a, b], { occlusion: false }); seen[n] = f.map(q => q.screenBox && +((q.screenBox[0] + q.screenBox[2]) / 2).toFixed(3)); seen[n].size = f.map(q => q.screenBox && +(q.screenBox[3] - q.screenBox[1]).toFixed(2)); await shot({ maxWidth: 640, save: dir + "/direct-coverage-" + n + ".jpg", attach: n !== "across", overlay: false }); } } finally { await h.stop(); }
        const rows = (await t.stop()).rows.filter(r => r.script && r.timeline), at = names.map((n, i) => { const l = rows.filter(r => r.s > i * 1.5 + 0.1 && r.s < i * 1.5 + 1.4); return l.length ? Math.max(...l.map(r => far(r.pos, S[n][0]))) : null; });
        log({ seen, sizes: Object.fromEntries(names.map(n => [n, seen[n].size])), offM: at, dir });
        await expect("in every frame of each shot the camera stood where that shot is", at.every(v => v !== null && v < 0.1));
        for (const n of ["master", "overA", "overB"]) await expect(n + ": both are in the picture, a left of b", seen[n][0] !== null && seen[n][1] !== null && seen[n][0] < seen[n][1]);
        await expect("over a's shoulder a is the bigger one, over b's b is", seen.overA.size[0] > seen.overA.size[1] && seen.overB.size[1] > seen.overB.size[0]);
        await expect("control: from across the line a stands right of b", seen.across[0] > seen.across[1]);
        return true;
      } finally { await a.delete().catch(() => {}); await b.delete().catch(() => {}); }`),

  // B63 Customs, paint, tint, parts, presets; B64 Snapshot / restore
  game("paint, tint, a part and a preset each change what the game lists for one car and nothing on its twin, and restoring a snapshot brings every slot back", `
      const [x, y, z] = await me.pos(), car = await spawn.vehicle("lowline", { inside: false, at: [x + 4, y + 10, z + 0.5] }), twin = await spawn.vehicle("lowline", { inside: false, at: [x + 12, y + 10, z + 0.5], keepPrevious: true });
      const list = async c => { const v = (await c.parts()).value; return { ...Object.fromEntries(v.parts.map(p => [p.slot, p.item])), fitted: [...v.fitted].map(String).sort().join() }; }, differ = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k => a[k] !== b[k]);
      try {
        await car.paint("navy"); await sleep(800); const c0 = await list(car), t0 = await list(twin), snap = (await car.snapshot()).value.snapshot, steps = {}; let last = c0;
        const step = async (name, run) => { const r = await run(); await sleep(400); const now = await list(car); steps[name] = { state: r.state, took: r.state === "verified" || !!r.value?.layers?.[0]?.took, slots: differ(last, now) }; last = now; };
        await step("paint", () => car.paint("hot pink")); await step("tint", () => car.windowTint("pink"));
        const all = await car.customs({ paints: false }), slot = all.slots.find(s => s.parts?.length > 1 && s.group === "Body") ?? all.slots.find(s => s.parts?.length > 1 && !/Paint/.test(s.group)), part = slot.parts.find(p => p.item !== slot.item);
        await step("part", () => car.fit(part.item)); const inSlot = Object.values(last).join().includes(String(part.item));
        const mixed = await list(car), r = await car.restore(snap); await sleep(500); const back = await list(car);
        const presets = (await car.presets()).value.presets, tries = []; let preset = null; for (const p of presets.slice(0, 4)) { const was = await list(car), a = await car.applyPreset(p.preset); await sleep(400); const d = differ(was, await list(car)); tries.push([p.name ?? p.preset, a.state, d.length]); if (d.length) { preset = a.state; break; } }
        const r2 = await car.restore(snap); await sleep(500); const again = await list(car), t1 = await list(twin);
        log({ steps, part: [slot.name, part.name ?? part.item, inSlot], changed: differ(c0, mixed).length, restore: [r.state, differ(c0, back)], presets: tries, again: [r2.state, differ(c0, again)], twin: differ(t0, t1) });
        for (const n of ["paint", "tint", "part"]) await expect(n + ": taken (a colour the catalogue only comes near is called partial), and another item in the game's list", steps[n].took && steps[n].slots.length > 0);
        await expect("the part asked for is in the list", inSlot);
        await expect("restore: every slot and every fitted part is as it was", r.state === "verified" && differ(c0, back).length === 0);
        await expect("a preset changes it as well, and restore undoes that too", !!preset && differ(c0, again).length === 0);
        await expect("control: nothing changed on the twin", differ(t0, t1).length === 0);
        return true;
      } finally { await car.delete().catch(() => {}); await twin.delete().catch(() => {}); }`),

  // B68 Route and arrival checks
  game('an arrival is only called one when the car was there: the stop driven to is reached, a place off the way and a stop in the wrong order are not', `
      const home = await me.pos(); await me.teleport([-1078, 959, 6.5]); await sleep(2500);
      const line = (await world.street(await me.pos(), { lineM: 260 })).line, from = line.findIndex(q => Math.hypot(q[0] + 1221.6, q[1] - 946.3) < 25), start = line[from], stop = line.slice(from).find(q => flat(q, start) > 90), near = line.slice(from).find(q => flat(q, start) > 40);
      await me.teleport([start[0], start[1] - 12]); await sleep(2000);
      const car = await spawn.vehicle("bogan", { at: start, heading: Math.atan2(-(line[from + 2][0] - start[0]), line[from + 2][1] - start[1]) * 180 / Math.PI, inside: false }), driver = await spawn.ped(MAN, { at: [start[0] + 4, start[1], start[2]] });
      try {
        await car.put(driver, "driver"); const d = [stop[0] - start[0], stop[1] - start[1]], n = Math.hypot(...d), aside = [near[0] - d[1] / n * 60, near[1] + d[0] / n * 60, near[2]], o = { radiusM: 15, timeoutMs: 40000, stallMs: 15000 };
        const [there, off, order] = await Promise.all([journey.drive(driver, car, [stop], { ...o, speedKmh: 40 }), journey.watch(driver, car, [aside], { ...o, settleMs: 0 }), journey.watch(driver, car, [stop, near], { ...o, settleMs: 0 })]);
        const end = await car.pos(), off2 = flat(end, stop);
        log({ there: [there.arrived, there.reached, there.reason], fromStopM: off2, off: [off.arrived, off.reached, off.reason, off.legs?.[0]?.nearestM], order: [order.arrived, order.reached, order.reason] });
        await expect("it arrived, and the car itself stands within 15 m of the stop", there.arrived && off2 < 16);
        await expect("control: a place 60 m beside the road was never reached", off.arrived === false && off.reached === 0 && !!off.reason);
        await expect("control: the same stops in the wrong order do not count as arrived", order.arrived === false && order.reached <= 1);
        return true;
      } finally { await driver.delete().catch(() => {}); await car.delete().catch(() => {}); await me.teleport(home); }`),

  // B73 Picture-based checks: a shell of panels round a car, from three angles. One check a side: a script may attach
  // twelve pictures and each comparison takes five. Crates, as a wall with a window in it hardly hides anything.
  ...["front", "left", "right"].map(side => game('a car shelled with panels, seen from the ' + side + ': the panel of that side is in the picture where its box says, and a crate beside it does not pass for it', `
      const side = "${side}", p0 = await me.pos(); if (flat(p0, [-3118.5, -3378.4]) > 150) { await me.goto("Boone Speedway"); await sleep(5000); } const was = await game.clock(); await game.setClock(12, 0); await cam.steady();
      const p = await me.pos(), car = await spawn.vehicle("emerus", { inside: false, keepPrevious: true, at: [p[0] + 9, p[1], p[2]] }), walls = {}; let crate, r;
      try {
        await car.freeze(true); for (const [i, f] of ["front", "left", "right"].entries()) { walls[f] = await spawn.model("prop_am_con_crate_01a", { at: [p[0] + 9, p[1], p[2] + 25 + i * 6] }); await walls[f].freeze(true); }
        r = await place.around(walls, car, ["front", "left", "right"]); await sleep(800);
        const at = await walls[side].pos(), c = await car.pos(), d = [at[0] - c[0], at[1] - c[1]], n = Math.hypot(...d) || 1, out = [d[0] / n, d[1] / n];
        crate = await spawn.model("prop_am_con_crate_01a", { at: [c[0] - out[1] * 5.5, c[1] + out[0] * 5.5, c[2] + 0.2] }); await crate.freeze(true);
        await cam.set({ pos: [c[0] + out[0] * 9, c[1] + out[1] * 9, c[2] + 1.6], target: [c[0], c[1], c[2] + 0.4], fov: 55 }); await sleep(1200);
        const own = await spatial.inPicture(walls[side]), other = await spatial.inPicture(walls[side], { boxOf: crate }), short = v => ({ agrees: v.agrees, projected: v.projected, picture: v.picture, inside: v.inside, contained: v.contained, reason: v.reason, changed: v.changedPixels, restored: v.restored });
        log(side, r.state, { own: short(own), other: short(other) });
        await expect("the panels were fitted", r.state === "verified" && Object.keys(r.placed).length === 3);
        await expect("hiding the panel changes the picture where its box is, and showing it brings the picture back", own.agrees === true && own.restored === true);
        await expect("control: held against the box of the crate, which is in the frame, the same pixels are refused", Array.isArray(other.projected) && other.agrees === false);
        return true;
      } finally { await cam.release().catch(() => {}); for (const w of [...Object.values(walls), crate]) if (w) await w.delete().catch(() => {}); await car.delete().catch(() => {}); await game.setClock(was.hours, was.minutes); }`)),

  // B76 One-liners: me.goto, paint, anim.perform
  game('three one-liners each do the whole job: go to a place by its name, paint a car a colour, dance; each read from the game', `
      const from = await me.pos(), clock = await game.clock(), [place] = await facts.places({ query: "Boone Speedway", limit: 1 }), dir = (await capture.status()).outDir; let car;
      // Pink in a picture of the door: red well above green, and blue above green by a good part of that. Red has the first and not the second.
      // Measured against the same door painted white, or the warm sun and the blue sky would count as paint.
      const under = (c, white) => c.map((v, i) => v / Math.max(1, white[i])), pink = ([r, g, b]) => r - g > 0.15 && (b - g) / (r - g) > 0.2;
      try {
        if (flat(from, place.coords) < 400) await me.teleport([-2530, -3225, 8.4]);  // whatever ran before may have left them there
        const a = flat(await native.GET_ENTITY_COORDS(me, false), place.coords); await me.goto("Boone Speedway"); const b = flat(await native.GET_ENTITY_COORDS(me, false), place.coords), ground = Number(await native.GET_ENTITY_HEIGHT_ABOVE_GROUND(me, true)); await sleep(2500);
        car = await spawn.vehicle("lowline", { inside: false }); const slot = async () => (await car.parts()).value.parts.find(q => q.slot === "0xFDB508CB")?.item, door = async (n, side) => { await cam.lookAt(car, { distance: 6, angleDeg: side, height: 0.8 }); await sleep(900); const [f] = await spatial.inShot([car], { occlusion: false }), [l, t, r, b] = f.screenBox, u = await shot({ maxWidth: 640, format: "png", overlay: false, fresh: true, attach: false, save: dir + "/direct-paint-" + n + ".png" }); return vision.tones(u.saved, [l + (r - l) * 0.35, t + (b - t) * 0.45, l + (r - l) * 0.65, t + (b - t) * 0.7]).mean; };
        await car.paint("red"); await game.setClock(10, 0); await cam.steady();
        // From the side the sun is on: in the shade the paint shows the sky more than its own colour.
        const sides = [[90, await door("red-90", 90)], [-90, await door("red-270", -90)]].sort((q, w) => w[1][0] - q[1][0]), [side, red] = sides[0]; await car.paint("white"); const white = await door("white", side), p0 = await slot(), paint = await car.paint("hot pink"), after = await door("pink", side), p1 = await slot(); await cam.release();
        const d = await anim.perform(me, "hiphop headbobbing"), on = d.selected && !!(await native.IS_ENTITY_PLAYING_ANIM(me, /^0x/i.test(d.selected.dict) ? Number(d.selected.dict) : { joaat: d.selected.dict }, /^0x/i.test(d.selected.clip) ? Number(d.selected.clip) : { joaat: d.selected.clip }, 1)); if (d.selected) await anim.stop(me, d.selected.dict, d.selected.clip);
        log({ awayM: [a, b], ground, paint: [p0, p1, paint.state], door: { side, red, white, after, pinkAsPaint: under(after, white).map(v => +v.toFixed(2)), redAsPaint: under(red, white).map(v => +v.toFixed(2)) }, clip: d.selected, on });
        await expect("the player was elsewhere, and is within 15 m of the place now, on the ground", a > 300 && b < 15 && ground < 2);
        await expect("another paint is in the game's list for the car, and it is the one the call named", p0 !== p1 && p1 === paint.value.layers[0].item);
        await expect("in the picture the door is pink", pink(under(after, white)));
        await expect("control: painted red, by the same measure it was not", under(red, white)[0] - under(red, white)[1] > 0.15 && !pink(under(red, white)));
        await expect("the game says the player plays the clip that was found", on === true);
        return true;
      } finally { await cam.release().catch(() => {}); await game.setClock(clock.hours, clock.minutes); if (car) await car.delete().catch(() => {}); await me.teleport(from, { timeoutMs: 20000 }).catch(() => {}); }`),

  // B44 Timeline cues and holds: a stage-motion take
  game('two props go through a score of two beats: each stands at its mark in both holds, read apart from the take, one that is not in the score stays, and nothing is left', `
      const [x, y, z] = await me.pos(), M = "prop_am_con_crate_01a", o = [x + 2, y + 9, z + 1.5], other = await spawn.model(M, { at: [x - 5, y + 9, z + 1] }); await other.freeze(true); await sleep(400);
      const spec = { origin: o, headingDeg: 0, props: { one: { model: M, offset: [0, 0, 0], radiusM: 1.4 }, two: { model: M, offset: [3, 0, 0], radiusM: 1.4 } }, beats: [{ poses: { one: { offset: [0, 2, 0], yawDeg: 45 }, two: { offset: [3, -2, 0] } }, holdS: 1.2 }, { poses: { one: { offset: [0, 2, 1] }, two: { offset: [3, 0, 0], yawDeg: 90 } }, holdS: 1.2 }] };
      try {
        // The run of checks keeps the traffic away with a job of its own: let go here, and taken up again by the run afterwards.
        await world.population(null); const others = (await game.jobs()).filter(j => j.state === "running").map(j => j.name);
        // A job that runs keeps the take from starting; the same job, ended and still in the list, does not.
        await game.every(200, [["GET_GAME_TIMER"]], { name: "proof-stage", for: 60000 });
        const busy = await stage.motionTake(spec, { confirmClearStage: true }).catch(e => ({ ok: false, reason: e.message })); await game.stopJob("proof-stage");
        const kept = (await game.jobs()).find(j => j.name === "proof-stage");
        await expect("control: no take while a job runs", busy.ok === false && /other jobs are active.*proof-stage/.test(busy.reason || "") && kept && kept.state === "stopped");
        const plan = stage.motionPlan(spec), had = new Set((await spawn.recent()).map(e => String(e.handle))), s0 = await other.pos(), rows = []; let on = true;
        // A second pair of eyes: where every new prop is, read while the take runs and not from its answer.
        const watch = (async () => { while (on) { const l = (await spawn.recent()).filter(e => !had.has(String(e.handle))); rows.push(await Promise.all(l.map(e => e.pos().catch(() => null)))); await sleep(120); } })();
        const r = await stage.motionTake(spec, { confirmClearStage: true }).catch(e => ({ ok: false, reason: e.message })); on = false; await watch; await sleep(300);
        const marks = plan.moves.map(m => Object.values(m.poses).map(q => q.pos)), held = marks.map(ms => rows.filter(l => l.length === 2 && ms.every(m => l.some(q => q && far(q, m) < 0.15))).length), left = (await spawn.recent()).filter(e => !had.has(String(e.handle)));
        log({ state: r.state, reason: r.reason, others, held, samples: rows.length, movedOther: far(await other.pos(), s0), left: left.length, cleanup: r.cleanup });
        await expect("the take says it was observed", r.ok === true);
        await expect("in both holds both props stood on their marks, in several readings of our own", held.every(n => n >= 3));
        await expect("control: the prop that is not in the score did not move", far(await other.pos(), s0) < 0.02);
        await expect("nothing of it is left", left.length === 0);
        return true;
      } finally { await other.delete().catch(() => {}); }`),
];
