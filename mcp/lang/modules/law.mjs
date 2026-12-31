// The law, crowds, traffic, fires and fights: things the city does by itself, made to happen on cue and put back.
export const api = [
  { name: 'law.status', sig: 'law.status()', returns: '{ stars, maxStars, score, incident, beingArrested, secondsSinceSeen, known: { face, outfit, vehicle } }', tags: ['police', 'wanted level', 'stars', 'cops', 'chase', 'heat', 'law', 'recognised', 'do they know my face', 'outfit known', 'red stars'],
    summary: 'The player\'s wanted level (stars, 0 to 6), the most the game allows now, whether a law incident is open, whether an arrest is under way and how long ago the police last saw the player. known: what the police would recognise. After a chase they remember the player\'s face, outfit or car (the red stars on screen), and the next offence brings the old stars back; other clothes or another car, or law.clear(), end that.', example: 'return await law.status()' },
  { name: 'law.setWanted', sig: 'law.setWanted(stars, { hold = false, seconds = 600, remembered = false } = {})  |  law.clear()  |  law.release()', returns: '{ stars, before, state, holding, known?, incident?, reason? }', changes: 'wanted level', tags: ['police', 'wanted level', 'stars', 'give me stars', 'start a chase', 'lose the cops', 'no police', 'never wanted', 'clear wanted'],
    summary: 'Give the player this many stars (1 to 6), or 0 for none, and read the level back. hold: true keeps it: at 0 the police never start, at a higher level it is raised again whenever it falls, for up to `seconds` (without it the game may drop new stars within seconds of a police visit that just ended). law.release() ends a hold and puts the game\'s limit back; law.clear() is setWanted(0). At 0 the police also forget the player\'s face, outfit and car: known is what they still know, read back, and an open police incident is closed for it unless a script of the game holds it ("partial" then names what is left); remembered: true leaves it with them (red stars on screen: they still look for the face and the outfit).',
    example: 'const r = await law.setWanted(3); await check("three stars", r.stars === 3); return r' },
  { name: 'law.ignorePlayer', sig: 'law.ignorePlayer(on = true)', returns: '{ ignoring, state }', changes: 'police', tags: ['police ignore me', 'invisible to cops', 'police'], summary: 'Police look away from what the player does, until law.ignorePlayer(false). Read back from the player\'s own record.', example: 'return await law.ignorePlayer()' },
  { name: 'law.dispatch', sig: 'law.dispatch(where = me, { wait = 0, wanted = false } = {})', returns: '{ incident, at, officersNearby, nearestM?, stars?, arrivedS?, state }', changes: 'police', tags: ['call the police', 'send cops', 'backup', 'respond', 'dispatch', 'police raid on me'],
    summary: 'Report the player: the game sends its own units, who come by road to the player (not to another place: law.patrol does that) in 15 to 60 seconds. wait: seconds to wait for the first officer within 60 m (then "verified", with arrivedS); on their way the player has the game\'s three stars, and from then on they are held at none for a minute, so nobody is arrested. That ends the visit: most drive on within ten seconds (for police in a scene: law.patrol). They may still know the player: law.clear() makes them forget. wanted: true, or no wait, lets the game give its three stars. The game keeps that incident open for about a minute afterwards: stars given in that time come back as three.', example: 'await me.teleport([-2337.4, -763.5], { layer: "street" }); return await law.dispatch(me, { wait: 60 })' },
  { name: 'law.patrol', sig: 'law.patrol(to = me, { car = "police car", officers = 2, siren = true, from, speedKmh = 70, wait = 0 } = {})', returns: '{ car: Vehicle, officers: Ped[], from, to, distanceM?, arrivedS?, state }', changes: 'police', tags: ['patrol car', 'send a police car', 'police arrive', 'cops drive up', 'police escort', 'squad car', 'sirens approaching'],
    summary: 'A patrol car with officers in it that drives to a place, siren on: for a scene, or for police somewhere else than at the player. It sets off about 120 m away on the nearest road, or at from. car: any vehicle name ("police suv", "Police Buffalo"). wait: seconds to wait until it is within 20 m. The player gets no stars for it. Delete car and officers afterwards.',
    example: 'await me.teleport([-2548.4, -3213.3]); await sleep(4000); const p = await law.patrol(me, { wait: 80 }); return { state: p.state, arrivedS: p.arrivedS, m: p.distanceM, reason: p.reason }' },
  { name: 'law.officers', sig: 'law.officers(radius = 100)', returns: 'Ped[] (nearest first)', tags: ['police nearby', 'cops', 'find police', 'sheriff'], summary: 'The living police around the player, told by their model.', example: 'return (await law.officers()).length' },
  { name: 'world.population',
    knows: [{ name: "walkers and traffic go through the picture", with: ['world.clear', 'film.take', 'film.shoot', 'capture.clip'], when: "video|picture|photograph street; video|picture|photograph population; video|picture|photograph 'nobody|'alone|'lone|'pedestrians -say",
      say: 'Traffic and walkers go on about their way, through the picture too. world.population({ people: 0, scenarioPeople: 0, traffic: 0, parked: 0 }) makes no new ones and world.clear({ kinds: ["vehicles", "peds"], keepMine: true }) takes away who is there. City buses, coaches, trains, vehicles that belong to a place and the staff inside venues still come: no switch of the game stops those, ten can be within 500 m again after six seconds.' }],
    sig: 'world.population({ people, scenarioPeople, traffic, parked, seconds = 600 })  |  world.population(null)', returns: '{ holding, job, seconds, read: { people, scenarioPeople, traffic, parked }, notReached?: [{ name, why }], state, reason? }', changes: 'population', tags: ['traffic density', 'empty streets', 'no traffic', 'no people', 'crowd', 'busy', 'rush hour', 'deserted', 'ghost town', 'density'],
    summary: 'How many people and cars the game puts on the street: 0 none, 1 the usual. Held every frame for `seconds` by the game itself, then the usual returns; null ends it now. read says what the game holds a moment later. It changes what the game makes from now on: use world.clear() as well for a street that is empty at once. What the game\'s scripts own (police, cars of the story) comes at 0 too. notReached (with traffic: 0) names those within 500 m at the moment; world.clear() again takes them away for a while.',
    example: 'await world.population({ people: 0, traffic: 0, parked: 0 }); return await world.clear({ radius: 150, kinds: ["vehicles", "peds"] })' },
  { name: 'world.fire',
    knows: [{ name: "a burning car hardly glows by day", when: "burn vehicle -'light -'paint -not",
      say: 'Fire hurts people and spreads. In a vehicle it starts inside and needs some 4 s to stand in the windows: plain by night, by day only a small glow behind the glass.' }],
    sig: 'world.fire(where, { flames = 60, spread = 5, wait = true } = {})  |  world.extinguish(where = me, radius = 30)', returns: '{ burning, fires, spreadS?, state, reason? }', changes: 'fire', tags: ['fire', 'burn', 'flames', 'set on fire', 'arson', 'extinguish', 'put out'],
    summary: 'Start a fire at a place, or set an entity on fire, and read back that it burns. world.extinguish puts out every fire within radius metres and any entity given. In a vehicle the call waits until flames stand in the windows; wait: false answers at once with "partial".', example: 'const car = await spawn.vehicle("emperor", { inside: false }); const r = await world.fire(car); await sleep(2000); await world.extinguish(car); return r' },
  { name: 'world.slowMotion', sig: 'world.slowMotion(scale = 0.3)  |  world.slowMotion(1)', returns: '{ scale, measured, state }', changes: 'time scale', tags: ['slow motion', 'time scale', 'bullet time', 'slowmo', 'speed of time'],
    summary: 'Run the whole game at this share of its speed (0.05 to 1) until set back to 1. It is measured: game milliseconds that pass in real ones.', example: 'await world.slowMotion(0.25); await sleep(1500); return await world.slowMotion(1)' },
  { name: 'Ped.fight', sig: 'ped.fight(target)  |  ped.flee(from = me)  |  ped.arrest(target = me)', returns: '{ doing, state }', changes: 'ped', tags: ['attack', 'combat', 'brawl', 'hostile', 'run away', 'flee', 'arrest', 'enemy'],
    summary: 'Make a ped attack someone, run from someone or arrest someone. It is read back that they are doing it (combat, fleeing) before it answers; for arrest the game is asked whether one began ("failed" when it did nothing with the order). Giving up is ped.handsUp, fear ped.cower, hiding ped.takeCover.', example: 'const [a, b] = await spawn.peds("a_m_x_aa_activewear_casual_mixed_mid_00", 2, { spacing: 2 }); return await a.fight(b)' },
  { name: 'world.brawl', sig: 'world.brawl({ radius = 30, max = 12, peds } = {})', returns: '{ fighters, pairs, fighting, state }', changes: 'peds', tags: ['riot', 'mass fight', 'chaos', 'everyone fights', 'brawl', 'crowd fight'],
    summary: 'People around the player (or the peds given) start fighting each other in pairs. Answers with how many are really fighting a moment later.', example: 'await spawn.peds("a_m_x_aa_activewear_casual_mixed_mid_00", 4); return await world.brawl({ radius: 40, max: 10 })' },
];

export function install({ op, calls, call1, handleOf, sleep, until, cond, condOf, holds, point, me, GtaError, Entity, Ped, round, globals }) {
  const HOLD = 'law:hold', POP = 'world:population';
  const one = async (name, ...args) => await call1(name, ...args);
  const stars = async () => Number(await one('GET_PLAYER_WANTED_LEVEL', me)) || 0;
  const stopJob = async name => { try { await globals.game.stopJob(name); } catch { /* it was not running */ } };

  // Makes the police forget the player: the offences of the player and of the car are struck off, as the game's own scripts do it.
  // While an incident is open that changes nothing (seen on 2026-12-24), so what they know is read, and an incident that
  // no script of the game holds is closed. Answers what they know at the end.
  const forget = async () => {
    let now = null, owned = false;
    for (let i = 0; i < 5; i++) {
      const car = await me.vehicle().catch(() => null);
      await calls([{ name: '_ABSOLVE_PED_CRIMES', args: [me, 0, me] }, ...(car ? [{ name: '_ABSOLVE_PED_CRIMES', args: [car, 0, me] }] : [])]).catch(() => {});
      // The first time that is there within a few frames: seen twice, or looked at for 200 ms. After that the game needs its time.
      if (i) await sleep(400);
      for (let t0 = Date.now(), good = 0; good < 2 && (good || !now || !i && Date.now() - t0 < 200);) { now = await law.status(); good = now.known && !Object.values(now.known).some(Boolean) ? good + 1 : 0; if (i) break; }
      if (!now.known) continue;  // not read: tried again, and nothing is closed on a guess
      if (!Object.values(now.known).some(Boolean)) break;
      // The first incident of a session has the number 0; -1 is none.
      const id = now.incident ? Number(await one('_GET_WANTED_INCIDENT_FOR_PED', me, 0, false).catch(() => -1)) : -1;
      if (id >= 0) {
        owned = Number(await one('_GET_WANTED_LAW_INCIDENT_OWNER_THREAD', id, false).catch(() => 0)) > 0;
        if (!owned) await one('DELETE_INCIDENT', id).catch(() => {});
      }
    }
    // What the last round struck off or closed is looked at too: the game takes up to a second and a half over an incident that was open.
    for (const t0 = Date.now(); !owned && now.known && Object.values(now.known).some(Boolean) && Date.now() - t0 < 2500;) { await sleep(150); now = await law.status(); }
    return { known: now.known, incident: now.incident, owned: owned && now.incident, still: Object.keys(now.known ?? {}).filter(k => now.known[k]) };
  };

  const law = {
    async status() {
      const [n, max, score, incident, arrested, seen] = await calls([
        { name: 'GET_PLAYER_WANTED_LEVEL', args: [me] }, { name: 'GET_MAX_WANTED_LEVEL', args: [] }, { name: 'GET_WANTED_SCORE', args: [me] },
        { name: 'IS_LAW_INCIDENT_ACTIVE', args: [me, 0, false] }, { name: 'IS_PLAYER_BEING_ARRESTED', args: [me, true] }, { name: '_GET_TIME_SINCE_LAST_SEEN_BY_LAW', args: [me, 0, false] }]);
      // 1 is unknown to them, 2 and 3 known, as the game's own scripts read it.
      const seenAs = await calls(['IDENTITY', 'APPEARANCE', 'VEHICLE'].map(k => ({ name: '_GET_RECOGNITION_STATE_FOR_PED_' + k, args: [me, 0, !!incident, 0, true, true] }))).catch(() => null);
      return { stars: n, maxStars: max, score, incident: !!incident, beingArrested: !!arrested, secondsSinceSeen: n && Number.isFinite(seen) && seen >= 0 && seen < 1e6 ? round(seen, 1) : null,
        ...(seenAs && { known: { face: seenAs[0] > 1, outfit: seenAs[1] > 1, vehicle: seenAs[2] > 1 } }) };
    },
    async setWanted(want, { hold = false, seconds = 600, remembered = false } = {}) {
      if (!Number.isInteger(want) || want < 0 || want > 6) throw new GtaError('law.setWanted(stars): a whole number, 0 to 6.');
      // A hold that runs ends first: its end puts the limit back that is read here. Ending the watch over earlier stars says nothing where the
      // addon has none yet.
      const [ended] = await Promise.all([op('late.stars', {}).then(r => r.endedMsAgo ?? Infinity, () => 0), op('late.watch', { key: 'law.stars' }).catch(() => {}), stopJob(HOLD)]);
      const [before, max] = await Promise.all([stars(), one('GET_MAX_WANTED_LEVEL').then(Number)]);
      const give = [...(want < before ? [{ name: 'CLEAR_PLAYER_WANTED_LEVEL', args: [me] }] : []), ...(want > 0 && max < want ? [{ name: 'SET_MAX_WANTED_LEVEL', args: [want] }] : []),
        ...(want > 0 && want > (want < before ? 0 : before) ? [{ name: 'VI_RAISE_PLAYER_WANTED_LEVEL', args: [me, want] }] : [])];
      const stand = condOf(['GET_PLAYER_WANTED_LEVEL', me], '==', want), stood = await holds(give, [stand], { timeout: 3000, frames: 3 });
      let now = stood.ok ? want : await stars();
      // No police visit lately: the stars stay. They are watched a while longer all the same, and a notice says when they went.
      const sure = stood.ok && want > 0 && !before && ended > 5000 && await op('late.watch', { key: 'law.stars', ms: 1500, conds: [stand],
        text: `the ${want} star${want === 1 ? '' : 's'} that law.setWanted gave did not last: the game or another script changed them within 1.5 s` }).then(() => true, () => false);
      // Just after another police visit has ended, the game takes new stars away again within a second: they are read once
      // more, and given again while that lasts.
      for (let i = 0; want > 0 && !sure && i < 8; i++) {
        await sleep(700);
        now = await stars();
        if (now) break;
        await one('VI_RAISE_PLAYER_WANTED_LEVEL', me, want);
        await sleep(300);
      }
      // The stars gone, the description stays with the police until the offences are struck off too.
      const left = !want && !remembered ? await forget() : null;
      // Closing an incident makes the game put a star limit of 0 back to 5.
      if (left && Number.isFinite(max) && Number(await one('GET_MAX_WANTED_LEVEL')) !== max) await one('SET_MAX_WANTED_LEVEL', max);
      if (hold) {
        // A limit of 0 that somebody else had set is put back too: made 5, an open incident gave the player three stars.
        const back = Number.isFinite(max) ? max : 5;
        await globals.state.set('law.maxBefore', back);
        await globals.game.every(want ? 1000 : 250, want ? [['SET_MAX_WANTED_LEVEL', want], ['VI_RAISE_PLAYER_WANTED_LEVEL', me, want]] : [['SET_MAX_WANTED_LEVEL', 0], ['CLEAR_PLAYER_WANTED_LEVEL', me]],
          { name: HOLD, for: seconds * 1000, onStop: [['SET_MAX_WANTED_LEVEL', back]] });
      }
      const why = [...(now === want ? [] : ['the game reads another level (a mission, or a place with rules of its own, can hold it)']),
        ...(left && !left.known ? ['what the police still know could not be read'] : []),
        ...(left?.still.length ? [`the police still know the ${left.still.join(', ')}${left.owned ? ': a script of the game holds the incident that is open' : left.incident ? ': an incident is still open' : ''}`] : [])];
      return { stars: now, before, holding: hold, ...(left?.known ? { known: left.known, incident: left.incident } : {}), state: why.length ? 'partial' : 'verified', ...(why.length ? { reason: why.join('; ') } : {}) };
    },
    async clear(options) { return await law.setWanted(0, options); },
    async release() {
      await stopJob(HOLD);
      const max = await globals.state.get('law.maxBefore');
      if (Number.isFinite(max)) { await one('SET_MAX_WANTED_LEVEL', max); await globals.state.delete('law.maxBefore'); }
      return { holding: false, maxStars: Number(await one('GET_MAX_WANTED_LEVEL')), stars: await stars() };
    },
    async ignorePlayer(on = true) {
      if (typeof on !== 'boolean') throw new GtaError('law.ignorePlayer(on): true or false.');
      await one('SET_POLICE_IGNORE_PLAYER', me, on);
      // No native reads it; the flag stands in the player's record, a few frames later. The simulator has no such record.
      let now;
      for (let i = 0; i < 10 && now !== on; i++) { if (i) await sleep(60); now = (await op('settings.read', { entity: await handleOf(me) }).catch(() => ({}))).policeIgnore; if (now === undefined) return { ignoring: on, state: 'dispatched' }; }
      return { ignoring: now, state: now === on ? 'verified' : 'partial', ...(now === on ? {} : { reason: 'the game did not take it' }) };
    },
    async officers(radius = 100) {
      const near = await globals.world.peds(radius);
      const list = Array.isArray(near) ? near : near.peds || [];
      if (!list.length) return [];
      const dead = await calls(list.map(p => ({ name: 'IS_ENTITY_DEAD', args: [p] }))).catch(() => []);
      return list.filter((p, i) => !dead[i] && (/cop|police|sheriff|deputy|swat|_law_|trooper|marshal/i.test(String(p.label || p.modelName || ''))));
    },
    async dispatch(where = me, { wait = 0, wanted = false } = {}) {
      const at = await point(where);
      const ask = () => one('_CREATE_LAW_DISPATCH_RESPONSE_FOR_COORDS', me, at, 0, false, 0, false, false);
      const active = async () => !!(await one('IS_LAW_INCIDENT_ACTIVE', me, 0, false));
      let id = await ask(), running = !!id || await active();
      if (!running) { await sleep(700); id = await ask(); running = !!id || await active(); }  // the game answers 0 just after another incident
      const out = { incident: id, at: at.map(v => round(v, 1)), state: running ? 'dispatched' : 'failed',
        ...(running ? id ? {} : { note: 'a police incident was already running: its units answer' } : { reason: 'the game opened no incident (the police may be switched off here); law.clear() ends an old one' }) };
      if (!(wait > 0) || !running) return { ...out, officersNearby: (await law.officers(80)).length };
      const t0 = Date.now(), limit = Math.min(wait, 180);
      let nearest = null;
      const came = await until(async () => {
        const units = (await law.officers(400)).slice(0, 8);
        const d = await Promise.all(units.map(o => o.distance(at).catch(() => Infinity)));
        nearest = d.length ? round(Math.min(...d), 0) : null;
        return d.some(m => m < 60);
      }, { timeout: limit * 1000, every: 500, soft: true });
      // Officers who find the player at the place take them for the suspect (three stars). Clearing that before they are
      // there calls them off, so it is held at none from the moment they arrive.
      // Forgetting is left to law.clear(). The incident ends within two seconds either way, and most drive on (2026-12-24, four visits).
      if (!wanted && (came || await stars())) await law.setWanted(0, { hold: true, seconds: 60, remembered: true });
      const now = { officersNearby: (await law.officers(80)).length, nearestM: nearest, stars: await stars() };
      return { ...out, ...now, ...(came ? { arrivedS: round((Date.now() - t0) / 1000, 1), state: 'verified' } : { state: 'partial', reason: `no officer came within 60 m in ${limit} s: units need a road near the place` }) };
    },
    async patrol(to = me, { car = 'police car', officers = 2, siren = true, from, speedKmh = 70, wait = 0 } = {}) {
      if (!Number.isInteger(officers) || officers < 1 || officers > 4) throw new GtaError('law.patrol: officers is 1 to 4.');
      const at = await point(to);
      let start = from ? await point(from) : null, heading;
      if (!start) {
        // A road about 120 m off, not in front of the camera if there is a choice.
        const cam = await globals.spatial?.view?.().catch(() => null), look = cam?.forward;
        const spots = [];
        for (let i = 0; i < 8; i++) {
          const a = i * Math.PI / 4, probe = [at[0] + Math.cos(a) * 120, at[1] + Math.sin(a) * 120, at[2]];
          const st = await globals.world.street(probe).catch(() => null), n = st?.node;
          if (n && Math.hypot(n.pos[0] - at[0], n.pos[1] - at[1]) > 60) spots.push({ pos: n.pos, heading: n.headingDeg, front: look ? Math.cos(a) * look[0] + Math.sin(a) * look[1] : 0 });
        }
        spots.sort((a, b) => a.front - b.front);
        if (spots.length) ({ pos: start, heading } = spots[0]);
        else { const g = await globals.world.ground([at[0] - 70, at[1] - 70, at[2]]).catch(() => null); start = [at[0] - 70, at[1] - 70, Number.isFinite(g?.z) ? g.z : at[2]]; heading = -45; }
      }
      const v = await globals.spawn.vehicle(car, { inside: false, at: start, ...(heading !== undefined ? { heading } : {}) });
      const crew = [];
      try {
        for (let i = 0; i < officers; i++) {
          const cop = await globals.spawn.ped(['s_m_x_vb_policeambient_00', 's_f_x_ca_policeambient_00'][i % 2], { at: [start[0] + 3 + i, start[1] + 3, start[2]] });
          crew.push(cop);
          await v.put(cop, ['driver', 'passenger', 1, 2][i]);
        }
        if (siren) await v.lights({ siren: true });
        await crew[0].drive(v, { to: at, speedKmh, style: siren ? 'fast' : 'calm' });
      } catch (e) { for (const p of crew) await p.delete().catch(() => {}); await v.delete().catch(() => {}); throw e; }
      const out = { car: v, officers: crew, from: start.map(n => round(n, 1)), to: at.map(n => round(n, 1)) };
      const t0 = Date.now(), speed = async () => await v.distance(at);
      if (!(wait > 0)) { await sleep(1500); const moved = await v.distance(start); return { ...out, distanceM: round(await speed(), 0), state: moved > 1 ? 'verified' : 'dispatched' }; }
      const near = await until(async () => await speed() < 20, { timeout: Math.min(wait, 180) * 1000, every: 400, soft: true });
      return { ...out, distanceM: round(await speed(), 0), ...(near ? { arrivedS: round((Date.now() - t0) / 1000, 1), state: 'verified' } : { state: 'partial', reason: 'on its way, not within 20 m yet: until.near(car, place, 20) waits on, or the place cannot be reached by road' }) };
    },
  };

  const burning = async (e, at, r = 6) => (e ? !!(await one('IS_ENTITY_ON_FIRE', e)) : Number(await one('GET_NUMBER_OF_FIRES_IN_RANGE', at, r)) > 0);
  const fighting = async p => !!(await one('IS_PED_IN_COMBAT', p, null).catch(async () => await one('GET_IS_TASK_ACTIVE', p, 343).catch(() => false)));

  // The game marks what makes each vehicle: 6 is its ordinary traffic, moving and parked, which the densities govern; 5 what
  // runs by itself (a bus on its line, a train, a forklift at its place) and 8 what a script made, which nothing here stops.
  const notReached = async () => {
    const list = (await globals.world.pools({ kinds: 'vehicles', radius: 500, limit: 200 })).vehicles ?? [];
    const types = list.length ? await calls(list.map(e => ({ name: 'GET_ENTITY_POPULATION_TYPE', args: [e] }))) : [];
    const WHY = { 5: 'runs by itself', 8: 'a script of the game made it, or yours' };
    return (await Promise.all(list.map(async (e, i) => WHY[types[i]] ? { name: (await e.info().catch(() => null))?.name ?? 'gone', why: WHY[types[i]] } : null))).filter(x => x && x.name !== 'gone');
  };

  return {
    globals: { law },
    into: {
      world: {
        async population(spec) {
          if (spec === null) { await stopJob(POP); return { holding: false }; }
          // The people at spots laid out for them (benches, bars) never go above the usual 1: measured with 1.5 and 2.
          const { people, scenarioPeople = people === undefined ? undefined : Math.min(people, 1), traffic, parked = traffic, seconds = 600, ...rest } = spec || {};
          if (Object.keys(rest).length || [people, traffic, parked, scenarioPeople].every(v => v === undefined)) throw new GtaError('world.population({ people, scenarioPeople, traffic, parked, seconds }): 0 is none, 1 the usual. null ends it.');
          const list = [];
          const put = (v, ...names) => { if (v !== undefined) { if (!(v >= 0 && v <= 3)) throw new GtaError('world.population: values from 0 to 3.'); names.forEach(n => list.push([n, Number(v)])); } };
          put(people, 'SET_PED_DENSITY_MULTIPLIER_THIS_FRAME', '_SET_AMBIENT_PED_DENSITY_MULTIPLIER_THIS_FRAME');
          put(scenarioPeople, 'SET_SCENARIO_PED_DENSITY_MULTIPLIER_THIS_FRAME');
          put(traffic, 'SET_VEHICLE_DENSITY_MULTIPLIER_THIS_FRAME', 'SET_RANDOM_VEHICLE_DENSITY_MULTIPLIER_THIS_FRAME');
          put(parked, 'SET_PARKED_VEHICLE_DENSITY_MULTIPLIER_THIS_FRAME');
          await stopJob(POP);  // only now: a request that is refused leaves the one before it as it was
          // The densities alone leave many: at 0 the game still makes people and fills the roads farther out, and those cars
          // drive in. What its own scripts switch off for that keeps its value, so the job puts it back, however it ends.
          const back = [];
          if (people !== undefined && people < 1) { await one('_SET_MAX_AMBIENT_PED_DENSITY_MULTIPLIER', Number(people)); back.push(['_SET_MAX_AMBIENT_PED_DENSITY_MULTIPLIER', 1]); }
          if (traffic === 0) { await calls([{ name: 'DISABLE_AMBIENT_ROAD_POPULATION', args: [true, true] }, { name: '_CLEAR_AMBIENT_ROAD_POPULATION', args: [] }]); back.push(['ENABLE_AMBIENT_ROAD_POPULATION']); }
          const job = await globals.game.every(0, list, { name: POP, for: seconds * 1000, ...(back.length ? { onStop: back } : {}) });
          // What the streets hold now, read from where these natives write it. Only the job keeps it there: the game puts its own back every frame.
          const others = traffic === 0 ? await notReached().catch(() => null) : null, more = others ? { notReached: others } : {};
          const asked = { people, scenarioPeople, traffic, parked }, keys = Object.keys(asked).filter(k => asked[k] !== undefined);
          let now = null, off = keys;
          // Early in a frame the usual can still stand there, so it is looked at a few times.
          for (const t0 = Date.now(); off.length && Date.now() - t0 < 400;) { now = await op('settings.read', { density: true }).catch(() => null); if (!now) break; off = keys.filter(k => Math.abs(now[k] - asked[k]) > 0.02); }
          if (!now) return { holding: true, job: job.name, seconds, ...more, state: 'dispatched' };
          const read = Object.fromEntries(keys.map(k => [k, round(now[k], 2)]));
          return { holding: true, job: job.name, seconds, read, ...more, state: off.length ? 'partial' : 'verified', ...(off.length ? { reason: off.every(k => k === 'scenarioPeople' && asked[k] > 1) ? 'the people at spots laid out for them never go above 1' : `${off.join(' and ')} reads otherwise: a mission or another script holds it` } : {}) };
        },
        async fire(where, { flames = 60, spread = 5, wait = true } = {}) {
          const e = where instanceof Entity ? where : null;
          const at = e ? await e.pos() : await point(where);
          if (e) await one('START_ENTITY_FIRE', e, 1000, -1, 0); else await one('START_SCRIPT_FIRE', at, flames, 0, spread, 0);
          await sleep(400);
          const ok = await burning(e, at), count = async () => Number(await one('GET_NUMBER_OF_FIRES_IN_RANGE', at, 10));
          // The game has a vehicle on fire at once, and nothing is to be seen: it starts small inside. When the fire has spread (more
          // fires are counted, some 4 s later) the flames stand in its windows. Seen by day and by night on 2026-12-24.
          if (ok && e && await one('IS_ENTITY_A_VEHICLE', e).catch(() => false)) {
            const first = await count(), t0 = Date.now(), grown = wait && await until(async () => await count() > first, { timeout: 8000, every: 250, soft: true }), spreadS = round((Date.now() - t0) / 1000 + 0.4, 1);
            // It can spread within a second; in the pictures the flames were plain from the third on.
            if (grown) await sleep(Math.max(0, 2600 - (Date.now() - t0)));
            return { burning: true, fires: await count(), ...(grown ? { spreadS, state: 'verified' } : { state: 'partial', reason: 'the game has it on fire; flames show in its windows some 3 to 5 s after the start' + (wait ? ', and the fire has not spread yet' : '') }) };
          }
          return { burning: ok, fires: await count(), state: ok ? 'verified' : 'failed', ...(ok ? {} : { reason: 'nothing burns there: the place may be water, or the entity fireproof' }) };
        },
        async extinguish(where = me, radius = 30) {
          const at = await point(where);
          await one('STOP_FIRE_IN_RANGE', at, radius);
          if (where instanceof Entity) await one('STOP_ENTITY_FIRE', where, true, true).catch(() => {});
          let left, still;
          for (let t0 = Date.now(), good = 0; good < 3 && (good || Date.now() - t0 < 400);) { [left, still] = await Promise.all([one('GET_NUMBER_OF_FIRES_IN_RANGE', at, radius).then(Number), where instanceof Entity ? burning(where, at) : false]); good = left || still ? 0 : good + 1; }
          return { burning: still || left > 0, fires: left, state: !still && !left ? 'verified' : 'partial' };
        },
        async slowMotion(scale = 0.3) {
          if (!(scale >= 0.05 && scale <= 1)) throw new GtaError('world.slowMotion(scale): 0.05 to 1.');
          await one('SET_TIME_SCALE', scale);
          // Measured over 0.25 s, and again over 0.6 s where that does not agree: the first stretch may still hold frames of the old speed.
          let measured;
          for (const ms of [250, 600]) {
            const t0 = Date.now(), g0 = Number(await one('GET_GAME_TIMER'));
            await sleep(ms);
            measured = (Number(await one('GET_GAME_TIMER')) - g0) / (Date.now() - t0);
            if (Math.abs(measured - scale) < 0.08) break;
          }
          return { scale, measured: round(measured, 2), state: Math.abs(measured - scale) < 0.12 ? 'verified' : 'partial' };
        },
        async brawl({ radius = 30, max = 12, peds } = {}) {
          let list = peds ? [].concat(peds) : await globals.world.peds(radius, { human: true });
          list = (Array.isArray(list) ? list : list.peds || []).filter(p => p instanceof Entity).slice(0, max);
          const alive = await calls(list.map(p => ({ name: 'IS_ENTITY_DEAD', args: [p] })));
          const who = [];
          for (let i = 0; i < list.length; i++) if (!alive[i] && String(await handleOf(list[i])) !== String(await handleOf(me))) who.push(list[i]);
          if (who.length < 2) return { fighters: 0, pairs: 0, fighting: 0, state: 'failed', reason: `there are ${who.length} people within ${radius} m: spawn.peds() makes some` };
          const jobs = who.flatMap((p, i) => { const foe = who[i % 2 ? i - 1 : Math.min(i + 1, who.length - 1)]; return foe === p ? [] : [{ name: 'SET_PED_FLEE_ATTRIBUTES', args: [p, 0, false] }, { name: 'SET_PED_COMBAT_ATTRIBUTES', args: [p, 46, true] }, { name: 'TASK_COMBAT_PED', args: [p, foe, 0, 0, -1, 0] }]; });
          await calls(jobs);
          let busy = 0;
          await until(async () => (busy = (await Promise.all(who.map(fighting))).filter(Boolean).length) >= who.length, { timeout: 4000, every: 400, soft: true });
          return { fighters: who.length, pairs: Math.floor(who.length / 2), fighting: busy, state: busy >= who.length / 2 ? 'verified' : busy ? 'partial' : 'dispatched', ...(busy ? {} : { note: 'none of them fights yet: people indoors, seated or held in place may not' }) };
        },
      },
      Ped: {
        async fight(target) {
          if (!target) throw new GtaError('ped.fight(target): who to attack.');
          await calls([{ name: 'SET_PED_FLEE_ATTRIBUTES', args: [this, 0, false] }, { name: 'SET_PED_COMBAT_ATTRIBUTES', args: [this, 46, true] }, { name: 'TASK_COMBAT_PED', args: [this, target, 0, 0, -1, 0] }]);
          const ok = await until(async () => await fighting(this), { timeout: 2500, every: 200, soft: true });
          return { doing: ok ? 'fighting' : 'asked to fight', state: ok ? 'verified' : 'dispatched' };
        },
        async flee(from = me) {
          await one('TASK_FLEE_PED', this, from, 0, 0);
          const ok = await until(async () => !!(await one('IS_PED_FLEEING', this)), { timeout: 2500, every: 200, soft: true });
          return { doing: ok ? 'fleeing' : 'asked to flee', state: ok ? 'verified' : 'dispatched' };
        },
        async arrest(target = me) {
          await one('TASK_ARREST_PED', this, target);
          // The game may take the order and do nothing with it: whether an arrest began is asked of both sides.
          const began = await until(async () => { const [a, b] = await calls([{ name: '_IS_PED_ARRESTING_ANY_PED', args: [this] }, { name: 'IS_PED_BEING_ARRESTED', args: [target] }]); return !!(a || b); }, { timeout: 4000, every: 200, soft: true });
          return { doing: began ? 'arresting' : 'nothing', state: began ? 'verified' : 'failed', ...(began ? {} : { reason: 'the game took the order and began no arrest' }) };
        },
      },
    },
  };
}

export const checks = [
  { name: 'game: stars are given, held at none and released', in: ['game'], changes: true, code: `
      const start = await law.status();
      try {
        const two = await law.setWanted(2);
        const none = await law.setWanted(0, { hold: true, seconds: 20 });
        await sleep(600);
        const kept = await law.status();
        const free = await law.release();
        log(start, two, none, kept, free);
        return two.stars === 2 && two.state === "verified" && none.stars === 0 && kept.stars === 0 && kept.maxStars === 0 && free.maxStars > 0;
      } finally { await law.release(); await law.clear(); }` },
  { name: 'game: a car burns and is put out', in: ['game'], changes: true, code: `
      const car = await spawn.vehicle("emperor", { inside: false });
      try { await car.move((await me.pos()).map((v, i) => v + [0, 14, 1][i])).catch(() => {}); const f = await world.fire(car); const out = await world.extinguish(car); log(f, out); return f.burning && !out.burning; } finally { await car.delete(); }` },
  { name: 'game: two people fight when told, one runs when told', in: ['game'], changes: true, code: `
      const g = await spawn.peds("a_m_x_aa_activewear_casual_mixed_mid_00", 2, { spacing: 2 }); const [a, b] = g.members;
      try { const f = await a.fight(b); const r = await b.flee(a); log(f, r); return f.state === "verified" && r.state === "verified"; } finally { for (const p of [a, b]) await p.delete(); }` },
  { name: 'game: slow motion is measured and undone', in: ['game'], changes: true, code: 'const s = await world.slowMotion(0.3); const n = await world.slowMotion(1); log(s, n); return s.state === "verified" && n.state === "verified"' },
  { name: 'game: a cleared player is unknown to the police again', in: ['game'], changes: true, code: `
      // Somebody has to see the player, or there is nothing to remember: an officer of our own, since the street can be empty.
      await law.clear(); const [x, y, z] = await me.pos(), cop = await spawn.ped("cop", { at: [x + 7, y, z] }); await cop.face(me); await sleep(500);
      const a = (await law.status()).known; const two = await law.setWanted(2, { hold: true, seconds: 30 }); await until(async () => (await law.status()).known.face, { timeout: 25000, every: 300, soft: true });
      await sleep(3000);  // what they saw in the first second or two does not last
      await law.clear({ remembered: true }); await sleep(600); const b = await law.status(); await cop.delete();
      await law.clear(); await sleep(600); const c = await law.status(); log(a, two, b, c);
      return !a.face && b.stars === 0 && b.known.face && b.known.outfit && c.stars === 0 && !c.known.face && !c.known.outfit` },
  { name: 'game: police sent to a place drive there, without stars', in: ['game'], changes: true, code: `
      const from = await me.pos();
      try {
        await me.teleport([-2992, -334, 6]); await law.clear(); await world.clear({ radius: 250, kinds: ["vehicles", "peds"] });
        const ask = await law.ignorePlayer(true);
        const d = await law.dispatch(me, { wait: 90 });
        const stars = (await law.status()).stars;
        log(ask, d, stars);
        return ask.state === "verified" && ask.ignoring && d.state === "verified" && d.officersNearby > 0 && stars === 0;
      } finally { await law.ignorePlayer(false); await law.clear(); await world.clear({ radius: 250, kinds: ["vehicles", "peds"] }); await me.teleport(from); }` },
  { name: 'game: a patrol car with its siren on drives up to a place', in: ['game'], changes: true, code: `
      let p; try { p = await law.patrol(me, { wait: 90 }); const on = await native.IS_VEHICLE_SIREN_ON(p.car), inside = await Promise.all(p.officers.map(o => o.vehicle())), stars = (await law.status()).stars;
        log(p.state, p.arrivedS, p.distanceM, p.from, on, stars); return p.state === "verified" && on && inside.every(Boolean) && stars === 0; }
      finally { if (p) { for (const o of p.officers) await o.delete(); await p.car.delete(); } }` },
  // Counted is what these numbers govern. Buses, trains, vans, police, staff at work and the story come anyway (measured on
  // December 24: ten vehicles after six seconds, not one of them ordinary traffic); they are listed, not counted.
  { name: 'game: the streets stay empty while population is held at none, and fill again after', in: ['game'], changes: true, code: `
      // Told apart by what the game says made each: 6 is ordinary traffic; 5 and 8 are what the call says it does not reach.
      const cars = async () => { const l = (await world.pools({ kinds: "vehicles", radius: 500, limit: 200 })).vehicles ?? []; const t = l.length ? await native.batch(l.map(e => ["GET_ENTITY_POPULATION_TYPE", e])) : []; const names = async ok => (await Promise.all(l.filter((e, i) => ok(Number(t[i]))).map(e => e.info().then(x => x.name, () => null)))).filter(Boolean); return { ordinary: t.filter(x => Number(x) === 6).length, names }; };
      const walkers = async () => { const l = (await world.pools({ kinds: "peds", radius: 500, limit: 200 })).peds ?? [], v = l.length ? await native.batch(l.flatMap(e => [["IS_ENTITY_A_MISSION_ENTITY", e], ["IS_PED_IN_ANY_VEHICLE", e, false, false, false]])) : []; return l.filter((e, i) => !v[2 * i] && !v[2 * i + 1]).length; };
      const many = o => until(async () => { const c = (await cars()).ordinary; return c > 12 && c; }, { timeout: 25000, every: 500, ...o });
      try {
        await world.population(null); const usual = await many();
        const held = await world.population({ people: 0, traffic: 0, seconds: 60 }); await world.clear({ radius: 1000, kinds: ["vehicles", "peds"] });
        await sleep(6000); const c = await cars(), foot = await walkers(), others = await c.names(t => t === 5 || t === 8);
        // Asked again now, the call names what came all the same.
        const again = await world.population({ people: 0, traffic: 0, seconds: 60 }), named = again.notReached.map(x => x.name), missed = others.filter(n => !named.includes(n));
        const free = await world.population(null), after = await many({ soft: true });
        log("ordinary cars", usual, "->", c.ordinary, "->", after, "on foot", foot, "not reached", others, "named", again.notReached);
        await expect("ordinary traffic is gone while it is held: " + c.ordinary, held.holding && held.state === "verified" && c.ordinary <= 3);
        await expect("hardly anybody walks: " + foot, foot <= 15);
        await expect("the call names what it does not reach; it left out " + missed.join(), missed.length <= 1);
        await expect("ordinary traffic comes back after: " + after, !free.holding && after > 12);
        return true;
      } finally { await world.population(null); }` },
  { name: 'game: people told to brawl really fight', in: ['game'], changes: true, code: `
      const from = await me.pos(); await me.teleport([-2992, -334, 6]);
      const g = await spawn.peds("a_m_x_aa_activewear_casual_mixed_mid_00", 4, { spacing: 2 });
      try { const b = await world.brawl({ peds: g.members }); log(b); return b.fighters === 4 && b.pairs === 2 && b.fighting >= 3; } finally { for (const p of g.members) await p.delete(); await me.teleport(from); }` },
];
