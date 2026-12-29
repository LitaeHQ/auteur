// Cues by name, each with its way back: what happens in a scene ("rain", "blackout of traffic", "a fight breaks out")
// as one word, and one token that undoes it, also from a later script. Every cue is made of the language's own calls
// and is as sure as they are: its state is theirs.
import { noLostOptions } from '../given.mjs';
export const api = [
  { name: 'cue.play', sig: 'cue.play(name, { at = me, count, seconds, strength, ... } = {})', returns: '{ token, cue, state, did }', changes: 'the world, as the cue says', required: ['token', 'state'],
    tags: ['cue', 'trigger', 'make it happen', 'event', 'scene', 'on cue', 'ambient', 'set the mood', 'atmosphere', 'chaos', 'scripted event', 'reversible'],
    summary: 'Make something happen by its name and get a token that undoes it (cue.undo, also from a later script): "rain", "storm", "sunny", "fog", "night", "noon", "sunset", "slow motion", "ghost town", "rush hour", "fight", "fire", "stars", "crowd", "dark picture", "bright picture", "car alarm", "doors open". cue.list() says what each does and takes. In a timeline or a rule use the calls themselves.',
    example: 'const night = await cue.play("night"), f = await cue.play("fight", { count: 2 }); await sleep(3000); await cue.undo(f); return await cue.undo(night)' },
  { name: 'cue.undo', sig: 'cue.undo(token | "all")  |  cue.playing()  |  cue.list()', returns: '{ undone, state } | { token, cue, at }[] | { name, about, takes }[]', changes: 'puts back what the cue changed', required: [],
    tags: ['cue', 'undo', 'end the cue', 'stop the rain', 'stop the scene', 'put back', 'which cues'],
    summary: 'Undo one cue by its token (or the answer of cue.play), or all that are still on, newest first; list what is on, or what there is. What a cue made (people, flames) goes, what it changed (weather, clock, traffic) goes back to what it was.',
    example: 'await cue.play("rain"); log(await cue.playing()); return await cue.undo("all")' },
];

export function install(ctx) {
  const { GtaError, globals: G, me, point, entity, handleOf, sleep } = ctx;
  const ok = (state, did, back) => ({ state, did, back });
  const worst = l => (l.every(s => s === 'verified') ? 'verified' : l.some(s => s === 'verified' || s === 'partial' || s === 'dispatched') ? 'partial' : 'failed');
  const settles = async (is, ms) => { for (const end = Date.now() + ms; ;) { if (await is()) return 'verified'; if (Date.now() > end) return 'partial'; await sleep(100); } };
  // Weather and clock: the game's snapshot is taken first and only that part of it goes back.
  const weather = name => ({ about: `${name} weather`, takes: 'seconds: of transition', play: async ({ seconds = 0 }) => { const s = await G.game.snapshot(), r = await G.game.weather(name, { transitionS: seconds, freeze: true }); return ok(r.state, `weather ${name}`, { snapshot: s }); }, undo: async b => (await G.game.restore(b.snapshot, { only: ['weather'] })).state });
  const clock = (h, about) => ({ about, play: async () => { const s = await G.game.snapshot(); await G.game.setClock(h, 0); const c = await G.game.clock(); return ok(Math.abs((c.hours ?? c.h) - h) < 1 ? 'verified' : 'partial', `clock ${h}:00`, { snapshot: s }); }, undo: async b => (await G.game.restore(b.snapshot, { only: ['clock'] })).state });
  // Letting go of the exposure only says that it was let go: whether the picture is back is read, against what it was before.
  const exposure = async () => (await G.world.lookValue('postfx_exposure')).value;
  const picture = (value, about) => ({ about, takes: 'strength: 0 to 3', play: async ({ strength = 1 }) => { const was = await exposure(), r = await G.world.look({ postfx_exposure: value * strength }); return ok(r.state, `exposure ${value * strength}`, { was }); },
    undo: async b => { await G.world.look({ postfx_exposure: null }); return await settles(async () => Math.abs(await exposure() - b.was) < 0.25, 3000); } });
  const streets = async () => await ctx.op('settings.read', { density: true });
  const crowd = (o, about) => ({ about, takes: 'seconds: how long at most (600)', play: async ({ seconds = 600 }) => { const was = await streets().catch(() => null), r = await G.world.population({ ...o, seconds }); return ok(r.holding ? r.state || 'dispatched' : 'failed', JSON.stringify(o), { was }); },
    undo: async b => { const r = await G.world.population(null); if (r.holding) return 'failed'; if (!b.was) return 'dispatched'; // The game's own numbers move with the hour, so "as before" is not asked of them: only that ours no longer stand there.
      return await settles(async () => { const now = await streets(); return Object.keys(o).every(k => Math.abs(now[k] - b.was[k]) < 0.05 || Math.abs(now[k] - o[k]) > 0.05); }, 3000); } });
  const gone = async list => { let left = 0; for (const h of list) { const e = entity(h); await e.delete().catch(() => {}); if (await e.exists().catch(() => false)) left++; } return left ? 'partial' : 'verified'; };
  const around = async (at, n, r = 4) => { const p = await point(at); return Array.from({ length: n }, (_, i) => [p[0] + Math.cos(i / n * 6.28) * r, p[1] + Math.sin(i / n * 6.28) * r, p[2]]); };
  const MODELS = ['a_m_x_aa_activewear_casual_mixed_mid_00', 'a_f_x_aa_activewear_casual_mixed_mid_00'];
  const people = async (at, n, r) => { const out = []; for (const [i, p] of (await around(at, n, r)).entries()) out.push(await G.spawn.ped(MODELS[i % 2], { at: p })); return out; };
  const nearestCar = async at => (at instanceof ctx.Vehicle ? at : (await me.vehicle()) || (await G.world.vehicles(30))[0]) || (() => { throw new GtaError('cue: no vehicle within 30 m; pass at: a vehicle.'); })();

  const CUES = {
    rain: weather('RAIN'), storm: weather('THUNDERSTORM'), sunny: weather('SUNNY'), fog: weather('FOG'),
    night: clock(0, 'midnight'), noon: clock(12, 'midday'), sunset: clock(20, 'the evening sun'),
    'slow motion': { about: 'time runs slower', takes: 'strength: the speed, 0.05 to 1 (0.3)', play: async ({ strength = 0.3 }) => { const r = await G.world.slowMotion(strength); return ok(r.state, `speed ${r.measured}`, {}); }, undo: async () => (await G.world.slowMotion(1)).state },
    'ghost town': crowd({ people: 0, scenarioPeople: 0, traffic: 0, parked: 0 }, 'no new people or traffic; those there leave as they go'),
    'rush hour': crowd({ people: 2, traffic: 3 }, 'more people and traffic'),
    'dark picture': picture(-1, 'the picture gets darker'), 'bright picture': picture(1, 'the picture gets brighter'),
    fight: { about: 'people appear and fight each other', takes: 'count: 2 to 12 (2), at', play: async ({ at = me, count = 2 }) => { const l = await people(at, Math.max(2, Math.min(12, count)), 5); const back = { made: await Promise.all(l.map(handleOf)) }; const s = []; for (let i = 0; i < l.length; i++) s.push((await l[i].fight(l[i ^ 1] || l[0])).state); return ok(worst(s), `${l.length} fighting`, back); }, undo: async b => await gone(b.made) },
    crowd: { about: 'people appear and stand around', takes: 'count: 1 to 40 (8), at', play: async ({ at = me, count = 8 }) => { const l = await people(at, Math.max(1, Math.min(40, count)), 3 + count / 5); return ok('verified', `${l.length} people`, { made: await Promise.all(l.map(handleOf)) }); }, undo: async b => await gone(b.made) },
    fire: { about: 'flames at a place or on a thing', takes: 'at (8 m ahead of the player)', play: async ({ at }) => { let where = at; if (!where) { const p = await me.pos(), h = (await me.heading()) * Math.PI / 180; where = [p[0] - Math.sin(h) * 8, p[1] + Math.cos(h) * 8, p[2]]; } const p = await point(where), r = await G.world.fire(where); return ok(r.state, 'burning', { at: p }); }, undo: async b => (await G.world.extinguish(b.at, 20)).state },
    stars: { about: 'the police want the player', takes: 'count: 1 to 6 (2)', play: async ({ count = 2 }) => { const r = await G.law.setWanted(count, { hold: false }); return ok(r.state, `${r.stars} stars`, { was: r.before || 0 }); }, undo: async b => { await G.law.release().catch(() => {}); return (await (b.was ? G.law.setWanted(b.was) : G.law.clear())).state; } },
    'car alarm': { about: 'the alarm of the nearest vehicle goes off', takes: 'at: a vehicle', play: async ({ at }) => { const v = await nearestCar(at), r = await v.lights({ alarm: true }); return ok(r.alarm ? 'verified' : 'dispatched', r.alarm ? 'alarm on' : 'alarm asked for; the game does not say it sounds', { car: await handleOf(v) }); }, undo: async b => { const e = entity(b.car); if (!await e.exists()) return 'verified'; const r = await (await e).lights({ alarm: false }); return r.alarm ? 'partial' : 'verified'; } },
    'doors open': { about: 'the front doors of the nearest vehicle open', takes: 'at: a vehicle', play: async ({ at }) => { const v = await nearestCar(at), r = await v.doors({ open: ['driver', 'passenger'] }); return ok(r.state, `open: ${r.doors.driver}, ${r.doors.passenger}`, { car: await handleOf(v) }); }, undo: async b => { const e = entity(b.car); if (!await e.exists()) return 'verified'; return (await (await e).doors({ close: ['driver', 'passenger'] })).state; } },
  };
  const KEY = 'cue:on';
  const on = async () => (await G.state.get(KEY)) || [];
  const find = name => CUES[String(name).toLowerCase().trim()] || null;
  async function undoOne(t) {
    const list = await on(), c = list.find(x => x.token === t);
    if (!c) throw new GtaError(`cue.undo: no cue "${t}" is on. On now: ${list.map(x => x.token).join(', ') || 'none'}.`);
    const state = await CUES[c.cue].undo(c.back).catch(e => `failed: ${e.message}`);
    if (!/^failed/.test(state)) await G.state.set(KEY, (await on()).filter(x => x.token !== t));
    return state;
  }
  return { globals: { cue: {
    async play(name, opts = {}) {
      const c = find(name);
      if (!c) throw new GtaError(`cue.play: no cue "${name}". There are: ${Object.keys(CUES).join(', ')}.`);
      noLostOptions(opts, Object.keys(opts || {}), 'cue.play', GtaError);
      const cue = String(name).toLowerCase().trim(), r = await c.play(opts || {}), list = await on();
      const n = Math.max(0, ...list.map(x => Number(x.token.split('#')[1]) || 0)) + 1, token = `${cue}#${n}`;
      await G.state.set(KEY, [...list, { token, cue, at: new Date().toISOString(), back: r.back }]);
      return { token, cue, state: r.state, did: r.did };
    },
    async undo(token) {
      if (token === 'all') { const out = {}; for (const c of (await on()).reverse()) out[c.token] = await undoOne(c.token); return { undone: out, state: worst(Object.values(out).length ? Object.values(out) : ['verified']) }; }
      const t = token?.token ?? token, state = await undoOne(t);
      return { undone: t, state };
    },
    async playing() { return (await on()).map(({ back, ...c }) => c); },
    async list() { return Object.entries(CUES).map(([name, c]) => ({ name, about: c.about, takes: c.takes || '' })); },
  } } };
}

export const checks = [
  { name: 'every cue is listed with what it does, and an unknown one is refused by name', code: 'const l = await cue.list(); let why = ""; try { await cue.play("earthquake"); } catch (e) { why = e.message; } return l.length >= 15 && l.every(c => c.about) && /no cue "earthquake"/.test(why)' },
  { name: 'game: rain, night, slow motion and a dark picture are each seen on, undone one by one, and everything is as it was', in: ['game'], changes: true, code: `
      const exposure = async () => (await world.lookValue("postfx_exposure")).value, pace = async () => await native._GET_SCRIPT_TIME_SCALE();
      const minutes = c => (c.hours ?? c.h) * 60 + (c.minutes ?? c.m), apart = (a, b) => Math.abs((a - b + 2160) % 1440 - 720);
      const w0 = (await game.weather()).name, c0 = minutes(await game.clock()), s0 = await pace(); let done = false;
      await expect("it does not rain and time runs as usual to begin with: " + w0 + ", " + s0, !/RAIN/.test(w0) && Math.abs(s0 - 1) < 0.02);
      try {
        const rain = await cue.play("rain"), w1 = (await game.weather()).name;
        const night = await cue.play("night"), c1 = minutes(await game.clock());
        const slow = await cue.play("slow motion"), s1 = await pace(); await sleep(400);
        const e0 = await exposure(), dark = await cue.play("dark picture"), e1 = await exposure();
        log("on:", w1, c1, s1, e0, e1, [rain, night, slow, dark].map(x => x.state));
        await expect("each says verified", [rain, night, slow, dark].every(x => x.state === "verified"));
        await expect("the game rains, says midnight, runs at 0.3 and shows exposure -1", /RAIN/.test(w1) && apart(c1, 0) < 10 && Math.abs(s1 - 0.3) < 0.02 && Math.abs(e1 + 1) < 0.05 && Math.abs(e1 - e0) > 0.3);
        await expect("all four are listed", (await cue.playing()).length === 4);
        const back = []; for (const t of [dark, slow]) back.push((await cue.undo(t)).state);
        const e2 = await exposure(), s2 = await pace(), still = (await game.weather()).name;
        await expect("the picture and the pace are back: " + [e2, s2], Math.abs(e2 - e0) < 0.25 && Math.abs(s2 - 1) < 0.02);
        await expect("the two others are still on", /RAIN/.test(still) && (await cue.playing()).length === 2);
        const rest = await cue.undo("all"), w2 = await game.weather(), c2 = minutes(await game.clock()); done = true;
        log("back:", back, rest, w2, c2, "was", w0, c0);
        await expect("every undo says verified, not partial", back.every(s => s === "verified") && rest.state === "verified" && Object.keys(rest.undone).length === 2);
        await expect("the weather and the clock are what they were, and nothing is on", (w2.name === w0 || w2.next === w0) && apart(c2, c0) < 15 && (await cue.playing()).length === 0);
        return true;
      } finally { if (!done) await cue.undo("all").catch(() => {}); }` },
  { name: 'game: a fight, a fire, stars, open doors and an alarm happen on cue, each read from the game, and are taken back', in: ['game'], changes: true, code: `
      const p = await me.pos(), car = await spawn.vehicle("dubsta", { inside: false, at: [p[0] - 6, p[1] - 4, p[2]] }); let done = false;
      const read = async () => { const [stars, driver, passenger, alarm] = await native.batch([["GET_PLAYER_WANTED_LEVEL", "player"], ["GET_VEHICLE_DOOR_ANGLE_RATIO", car, 0], ["GET_VEHICLE_DOOR_ANGLE_RATIO", car, 1], ["IS_VEHICLE_ALARM_ACTIVATED", car]]); return { stars, driver, passenger, alarm: !!alarm, fires: await native.GET_NUMBER_OF_FIRES_IN_RANGE(p, 25), ours: (await spawn.recent()).length }; };
      const none = r => r.stars === 0 && r.driver < 0.05 && r.passenger < 0.05 && !r.alarm && r.fires === 0;
      try {
        await sleep(500);
        const before = await read(); await expect("nothing of it to begin with: " + JSON.stringify(before), none(before));
        const on = {};
        for (const [n, o] of [["stars", { count: 1 }], ["fight", {}], ["fire", {}], ["doors open", { at: car }], ["car alarm", { at: car }]]) on[n] = await cue.play(n, o);
        const mid = await read(), back = await cue.undo("all"); done = true; await sleep(300); const after = await read();
        log(Object.values(on).map(x => [x.cue, x.state, x.did]), mid, back, after);
        await expect("every cue says verified", Object.values(on).every(x => x.state === "verified"));
        await expect("one star, two more people, flames, both doors open, the alarm on", mid.stars === 1 && mid.ours === before.ours + 2 && mid.fires > 0 && mid.driver > 0.5 && mid.passenger > 0.5 && mid.alarm);
        await expect("every undo says verified and all of it is gone", back.state === "verified" && none(after) && after.ours === before.ours);
        return true;
      } finally { if (!done) await cue.undo("all").catch(() => {}); await car.delete(); }` },
  { name: 'game: the other cues, each played, read from the game and undone', in: ['game'], changes: true, code: `
      const p = await me.pos(), exposure = async () => (await world.lookValue("postfx_exposure")).value, hour = async () => { const c = await game.clock(); return (c.hours ?? c.h) + (c.minutes ?? c.m) / 60; };
      const people = async () => (await spawn.recent()).length, density = async () => { let far = 1; for (let i = 0; i < 10; i++) { const r = await mem.read("base+0x6DD5880", "f32"), v = r.value ?? r; if (Math.abs(v - 1) > Math.abs(far - 1)) far = v; await sleep(20); } return far; }; // early in a frame the usual 1 still stands there
      const weather = async () => (await game.weather()).name, near = (a, b, t) => Math.abs(a - b) < t, wrong = [], rows = [];
      const same = (a, b, t) => typeof a === "string" ? a === b : near(a, b, t);
      // The weather and the hour the check starts from are none of those it asks for.
      // In the rush hour cars come down the very street the player stands in.
      const kept = await game.snapshot(); await me.invincible(true); await game.weather("OVERCAST", { freeze: true }); await game.setClock(9, 30);
      try {
        for (const [name, opts, read, want, tol] of [
          ["storm", {}, weather, v => /THUNDER/.test(v)], ["sunny", {}, weather, v => /SUNNY/.test(v)], ["fog", {}, weather, v => /FOG/.test(v)],
          ["noon", {}, hour, v => near(v, 12, 0.3), 0.4], ["sunset", {}, hour, v => near(v, 20, 0.3), 0.4],
          ["bright picture", {}, exposure, v => near(v, 1, 0.05), 0.25],
          ["crowd", { count: 5 }, people, (v, b) => v === b + 5, 0.1],
          ["ghost town", {}, density, v => v < 0.02, 0.05], ["rush hour", {}, density, v => near(v, 2, 0.02), 0.05]]) {
          const b = await read(), on = await cue.play(name, opts), v = await read(), off = await cue.undo(on), a = await read();
          rows.push([name, b, on.state, v, off.state, a]);
          const bad = [want(b, b) && "it was so before", !want(v, b) && "not in the game", on.state !== "verified" && "says " + on.state, off.state !== "verified" && "undo says " + off.state, !same(a, b, tol) && "not as it was"].filter(Boolean);
          if (bad.length) wrong.push(name + ": " + bad.join(", "));
        }
      } finally { await cue.undo("all").catch(() => {}); await game.restore(kept, { only: ["weather", "clock"] }); await world.clear({ radius: 60, kinds: ["vehicles"] }).catch(() => {}); await me.invincible(false); }
      log(rows); await expect("nine cues change the game and are undone" + (wrong.length ? ", not: " + wrong.join(" | ") : ""), !wrong.length);
      return true` },
];
