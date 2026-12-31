// What people are doing, and the spots the game has laid out for doing it: the bar stools, counters, benches and walls
// that make a place live. A place's routine is these spots with people on them; this module reads it, and fills it.
export const api = [
  { name: 'world.activity', sig: 'world.activity(where = me, { radius = 40, animals = false } = {})', returns: '{ doing: { "activity": count }, people: [{ ped, doing, at, distanceM }], free: [{ doing, point, pos, headingDeg, distanceM }], state }',
    tags: ['what are people doing', 'venue', 'routine', 'bar', 'club', 'customers', 'staff', 'bartender', 'seats', 'free seat', 'bench', 'scenario points', 'activity', 'hanging out', 'atmosphere'],
    summary: 'What goes on in a place: everyone within radius of `where` (the player only when no place is given) with what they are doing, in the game\'s own names ("sit_barstool_atbar_drink", "stand_counter_shopkeeper"), and the free spots laid out there with what each is for. A venue fills by itself a few seconds after the player arrives. ped.usePoint(spot) or world.staff() puts someone of yours on a spot.',
    example: 'await me.goto("Jacob\'s Tavern"); await sleep(4000); const a = await world.activity(); return { doing: a.doing, free: a.free.length }' },
  { name: 'world.staff', sig: 'world.staff(where = me, { people, doing: name, count = 6, radius = 30, warp = true } = {})', returns: '{ placed: [{ ped, doing, pos, how }], asked, state, clear() }', changes: 'peds',
    tags: ['fill the bar', 'put a bartender behind the counter', 'populate', 'extras', 'customers', 'crowd', 'guests', 'venue routine', 'make the place busy', 'background actors', 'staff', 'sit people down'],
    summary: 'Fill the free spots of a place with people of your own, each doing what the spot is for: guests on the bar stools, someone at the counter, smokers against the wall. people: a ped model or a list of them (default: the kinds of people already there, else passers-by). doing: a word an activity must hold ("sit", "bar", "smoke"). It reads back that each is doing it; clear() takes them away.',
    example: 'await me.goto("Jacob\'s Tavern"); await sleep(3000); const s = await world.staff(me, { doing: "sit", count: 4 }); const r = { state: s.state, placed: s.placed.map(p => p.doing) }; await s.clear(); return r' },
  { name: 'Ped.doing', sig: 'ped.doing()  |  ped.usePoint(spot, { warp = true } = {})', returns: 'doing: { doing, hash, point, state }; usePoint: { doing, how: "spot" | "placed", state }', changes: 'ped',
    tags: ['what is he doing', 'current activity', 'is he sitting', 'scenario', 'sit down there', 'take that seat', 'use the bench'],
    summary: 'What this ped is doing now, in the game\'s name for it (null when it only walks or stands), and the spot it is on. usePoint puts it on a free spot from world.activity().free: at once, or walking there with warp: false. how: "spot" when the game took it onto the spot, "placed" when the spot is kept for others and the ped does the same thing there.',
    example: 'const [p] = await world.peds(40); return p ? await p.doing() : "nobody near"' },
];

const IDLE = 0x6C8555B7;  // "code": moved by the game's code, on no spot

export function install({ calls, call1, req, handleOf, point, me, sleep, until, GtaError, Entity, Ped, round, globals, know }) {
  let names = null;
  const nameOf = async hash => {
    if (!names) {
      names = new Map();
      const K = await know().catch(() => null);
      for (const r of K ? K.all('animation') : []) if (r.hash) names.set(Number(r.hash) >>> 0, r.name.replace(/ \(0x[0-9A-F]+\)$/i, ''));
    }
    const h = Number(hash) >>> 0;
    return !h || h === IDLE ? null : names.get(h) ?? '0x' + h.toString(16).toUpperCase().padStart(8, '0');
  };
  const typesOf = async peds => await calls(peds.flatMap(p => [{ name: 'IS_PED_USING_ANY_SCENARIO', args: [p] }, { name: '_GET_SCENARIO_POINT_TYPE_PED_IS_USING', args: [p] }]));
  // The kinds of spot that are on furniture, found only when asked for by kind: seats first of all.
  let seats = null;
  const points = async (at, radius) => {
    await nameOf(1);
    seats ??= [...names].filter(([, n]) => /^(?:sit|lean|kneel|lay|stand_counter|prop_)/i.test(n)).map(([h]) => h).slice(0, 1000);
    const [r, onThings] = await Promise.all([req('scenario.find', { at, radius, limit: 256 }), seats.length ? req('scenario.find', { at, radius, types: seats }) : null]);
    if (!r.ok) throw new GtaError('world.activity: ' + (r.reason || 'the spots of this place could not be read'));
    const list = [], had = new Set();
    for (const p of [...r.value.points, ...(onThings?.ok ? onThings.value.points : [])]) {
      if (had.has(p.point)) continue;
      had.add(p.point);
      list.push({ doing: await nameOf(p.type), type: p.type, point: p.point, pos: p.pos.map(v => round(v, 2)), headingDeg: round(p.headingDeg, 0), distanceM: round(Math.hypot(...p.pos.map((v, i) => v - at[i])), 1), ...(p.user ? { user: p.user } : {}), ...(p.active === false ? { active: false } : {}) });
    }
    return list.sort((a, b) => a.distanceM - b.distanceM);
  };
  // Everyone within radius of the place asked about, wherever the player is: out of the engine's own pool of peds. world.peds
  // measures from the player, so it answered for the wrong place whenever `where` was another one.
  const peopleNear = async (at, radius, animals) => {
    const all = await globals.world.pools({ kinds: 'peds', center: at, radius, limit: 512 });
    let list = all.peds;
    if (!all.supported) {
      // No pool to walk: the lists around the player, wide enough to reach the place, then only those at the place.
      const far = Math.hypot(...(await me.pos()).map((v, i) => v - at[i]));
      const near = await globals.world.peds(Math.ceil(far + radius));
      list = (Array.isArray(near) ? near : near.peds || []);
    }
    list = list.filter(p => p.seen?.pos && Math.hypot(...p.seen.pos.map((v, i) => v - at[i])) <= radius);
    // The pool holds the player as well, who is not part of what goes on there.
    const mine = String(await handleOf(me)).toLowerCase();
    list = list.filter(p => String(p.handle).toLowerCase() !== mine);
    if (animals || !list.length) return list;
    const human = await calls(list.map(p => ({ name: 'IS_PED_HUMAN', args: [p] })));
    return list.filter((_, i) => human[i]);
  };
  const doing = async ped => {
    const [on, type] = await typesOf([ped]);
    const name = on ? await nameOf(type) : null;
    return { doing: name, hash: name ? '0x' + (Number(type) >>> 0).toString(16).toUpperCase().padStart(8, '0') : null };
  };
  const use = async (ped, spot, { warp = true, only } = {}) => {
    const handle = typeof spot === 'string' ? spot : spot?.point;
    // A spot out of the map's files has no handle: its place and what it is for are enough.
    if (!handle && !(Array.isArray(spot?.pos) && spot.type)) throw new GtaError('ped.usePoint(spot): a spot from (await world.activity()).free, or its point.');
    if (spot.user) throw new GtaError('ped.usePoint: somebody is on that spot. world.activity().free lists the ones nobody is on.');
    const busy = async ms => await until(async () => (await doing(ped)).doing, { timeout: ms, every: 150, soft: true });
    let on = false, how = 'spot';
    if (spot.pos) {
      // By place, as the game does it for spots on furniture: a ped sent to one of those by its handle never arrives. It
      // takes the ped in a frame or two or not at all; what it then does is read, since one stool offers several things.
      await call1(warp ? 'TASK_USE_NEAREST_SCENARIO_TO_COORD_WARP' : 'TASK_USE_NEAREST_SCENARIO_TO_COORD', ped, spot.pos, 1.5, -1, false, false, false, false);
      on = await busy(warp ? 700 : 20000);
      // "Nearest" may be the stool beside it, where somebody else sits or is about to: then this is not the spot asked for.
      if (on && warp) { const p = await ped.pos(); if (Math.hypot(p[0] - spot.pos[0], p[1] - spot.pos[1]) > 0.5) on = false; }
    } else {
      const r = await req('scenario.use', { ped: await handleOf(ped), point: handle, warp });
      on = r.ok && await busy(warp ? 2500 : 20000);
    }
    // only: the activities that will do. Two spots can lie within reach of each other, and the nearest may be the other one.
    if (on && only && !only.includes((await doing(ped)).hash)) on = false;
    if (!on && warp && spot.pos && spot.type) {
      // Some spots are kept for a kind of person or an hour of the day and turn others away. The activity itself can be done
      // there all the same.
      const r = await req('ped.scenario', { ped: await handleOf(ped), scenario: spot.type, pos: spot.pos, heading: spot.headingDeg });
      on = r.ok && (only ? await until(async () => only.includes((await doing(ped)).hash), { timeout: 2500, every: 150, soft: true }) : await busy(1500));
      how = 'placed';
    }
    const now = await doing(ped);
    return { ...now, ...(on ? { how } : {}), state: on ? 'verified' : warp ? 'failed' : 'dispatched', ...(on ? {} : { reason: warp ? 'the ped did not take the spot' : 'on its way, or it cannot get there' }) };
  };

  return {
    into: {
      world: {
        async activity(where = me, { radius = 40, animals = false } = {}) {
          const at = await point(where);
          const [people, spots] = await Promise.all([peopleNear(at, radius, animals), points(at, radius)]);
          const types = people.length ? await typesOf(people) : [];
          const out = [], count = {};
          for (let i = 0; i < people.length; i++) {
            const name = types[2 * i] ? await nameOf(types[2 * i + 1]) : null;
            const p = people[i].seen?.pos;
            out.push({ ped: people[i], doing: name, ...(name ? { type: '0x' + (Number(types[2 * i + 1]) >>> 0).toString(16).toUpperCase().padStart(8, '0') } : {}), ...(p ? { at: p.map(v => round(v, 2)), distanceM: round(Math.hypot(...p.map((v, k) => v - at[k])), 1) } : {}) });
            const key = name ?? 'nothing in particular';
            count[key] = (count[key] || 0) + 1;
          }
          return { doing: Object.fromEntries(Object.entries(count).sort((a, b) => b[1] - a[1])), people: out, free: spots.filter(s => !s.user && s.active !== false && s.doing && !/^(?:animal|player$|layout$|itemuse$)/i.test(s.doing) && !out.some(o => o.at && Math.hypot(...o.at.map((v, k) => (v - s.pos[k]) * (k === 2 ? 0.4 : 1))) < 0.7)), spots: spots.length, state: 'verified' };
        },
        async staff(where = me, { people, doing: word, count = 6, radius = 30, warp = true } = {}) {
          if (!Number.isInteger(count) || count < 1 || count > 24) throw new GtaError('world.staff: count is 1 to 24.');
          const at = await point(where), now = await globals.world.activity(at, { radius });
          const want = word ? String(word).toLowerCase() : null;
          const spots = now.free.filter(s => !want || s.doing.toLowerCase().includes(want));
          if (!spots.length) return { placed: [], asked: count, state: 'failed', reason: now.free.length ? `none of the ${now.free.length} free spots is for "${word}": they are for ${[...new Set(now.free.map(s => s.doing))].slice(0, 12).join(', ')}` : `the game has no free spot within ${radius} m`, clear: async () => 0 };
          const there = [...new Set(now.people.map(p => p.ped.label).filter(l => /^a_/.test(l || '')))];
          const models = people ? [].concat(people) : there.length ? there : ['a_f_x_aa_genpopbasic_mixed_mixed_low_00', 'a_m_x_aa_genpopbasic_mixed_mixed_low_00'];
          const placed = [], failed = [], taken = [];
          // Two spots on one stool (sitting there, sitting there with a drink) take one person.
          const next = () => { while (spots.length) { const s = spots.shift(); if (taken.every(p => Math.hypot(...p.map((v, i) => v - s.pos[i])) >= 0.6)) { taken.push(s.pos); return s; } } return null; };
          for (let round = 0; round < 3 && placed.length < count; round++) {
            const now = [];
            while (now.length < count - placed.length) { const s = next(); if (!s) break; now.push(s); }
            if (!now.length) break;
            await Promise.all(now.map(async (spot, i) => {
              let ped;
              try {
                ped = await globals.spawn.ped(models[(placed.length + i) % models.length], { at: spot.pos, heading: spot.headingDeg });
                const r = await use(ped, spot, { warp });
                if (r.state === 'failed') throw new Error(r.reason);
                placed.push({ ped, doing: r.doing ?? spot.doing, pos: spot.pos, how: r.how ?? 'walking there' });
              } catch (e) { failed.push(`${spot.doing}: ${e.message}`); if (ped) await ped.delete().catch(() => {}); }
            }));
            // The game takes "the nearest spot", and can move a ped to the stool beside the one meant after it has said yes:
            // then two sit in one another. Whoever is not on their own spot, or on somebody else's, goes, and a next spot is tried.
            if (warp && placed.length) {
              await sleep(600);
              const at = await Promise.all(placed.map(p => p.ped.pos().catch(() => null)));
              for (let i = placed.length - 1; i >= 0; i--) {
                const here = at[i], off = here ? Math.hypot(here[0] - placed[i].pos[0], here[1] - placed[i].pos[1]) : Infinity;
                if (off <= 0.6 && at.every((q, k) => k === i || k >= placed.length || !q || Math.hypot(q[0] - here[0], q[1] - here[1], q[2] - here[2]) > 0.4)) continue;
                const [p] = placed.splice(i, 1); at.splice(i, 1); failed.push(`${p.doing}: the ped ended up on another spot`); await p.ped.delete().catch(() => {});
              }
            }
          }
          return { placed, asked: count, state: placed.length >= count ? 'verified' : placed.length ? 'partial' : 'failed', ...(placed.length < count ? { reason: failed.length ? failed.slice(0, 3).join('; ') : `no more free spots fit within ${radius} m` } : {}),
            clear: async () => { let n = 0; for (const p of placed) { await p.ped.delete().catch(() => {}); n++; } return n; } };
        },
      },
      Ped: {
        async doing() { const d = await doing(this); return { ...d, state: 'verified' }; },
        async usePoint(spot, options) { return await use(this, spot, options); },
      },
    },
  };
}

export const checks = [
  { name: 'game: a bar has people busy at different things of their own, and three of its free seats take a guest of ours each', in: ['game'], changes: true, code: `
      const from = await me.pos(); let s;
      try {
        await (await world.venue("Jacob's Tavern")).goto();
        const busy = a => Object.keys(a.doing).filter(k => k !== "nothing in particular");
        const a = await until(async () => { const r = await world.activity(); return busy(r).length > 1 && r; }, { timeout: 20000, every: 1000, soft: true }) || await world.activity();
        log(a.doing, "free", a.free.length, "of", a.spots);
        await expect("people of the game's own do two or more different things there: " + busy(a), busy(a).length > 1);
        const seats = a.free.filter(f => /sit/i.test(f.doing)); await expect("there are free seats: " + seats.length, seats.length >= 3);
        const there = new Set(a.people.map(p => String(p.ped.handle)));
        s = await world.staff(me, { doing: "sit", count: 3 }); await sleep(1500);
        const now = await Promise.all(s.placed.map(async p => { const [d, q, using] = await Promise.all([p.ped.doing(), p.ped.pos(), native.IS_PED_USING_ANY_SCENARIO(p.ped)]); return { doing: d.doing, using: !!using, offM: Math.min(...seats.map(f => Math.hypot(q[0] - f.pos[0], q[1] - f.pos[1]))), theirs: there.has(String(p.ped.handle)), at: q }; }));
        log(s.state, s.reason, now);
        await expect("three guests who were not there before", s.state === "verified" && now.length === 3 && now.every(r => !r.theirs));
        await expect("each sits, by the game's own word for it, on a seat that was free", now.every(r => r.using && /sit/i.test(r.doing || "") && r.offM < 1));
        await expect("no two on one seat", now.every((r, i) => now.slice(i + 1).every(q => Math.hypot(r.at[0] - q.at[0], r.at[1] - q.at[1]) > 0.4)));
        const none = await world.staff(me, { doing: "scuba", count: 2 }); await expect("an activity no spot is for: nobody is placed, and it says so", none.state === "failed" && none.placed.length === 0 && /none of the/.test(none.reason));
        await s.clear(); const gone = await Promise.all(s.placed.map(p => p.ped.exists())); s = null; await expect("they are taken away again", gone.every(x => x === false));
        return true;
      } finally { if (s) await s.clear(); await me.teleport(from, { timeoutMs: 20000 }).catch(e => log('the way back:', e.message)); }` },
];
