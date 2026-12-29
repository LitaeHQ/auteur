// Ordinary requests, as players make them: the set tools/bench/batch.mjs runs (docs/bench.md, "Ordinary requests").
// The agent sees `sentence` and then `then.sentence`, nothing else. Every other field is a script that runs on the harness's
// own connection, with what LIB defines and:
//   trial     the entities the game recorded under the trial's name (trial.resolve(), trial.directed())
//   before    what this step's `before` script read just before the sentence was said (first: the first step's)
//   watched   what `watch` measured while the agent worked, as `reduce` summed it up
//   seen      from the transcript of this step: { answer, code, pictures, videos: [{ path, bytes }], marks, refused }
// `check` returns { pass, ...what was measured }. `reference` is a known right solution, run as a named client: the control.
// `wrong` (optional) is a known wrong one: the job half done, which the check must refuse.
export const S = String.raw;

export const LIB = S`
const flat = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const made = async kind => (await trial.resolve()).filter(e => !kind || e.kind === kind);
const theirs = async kind => { const out = await made(kind), have = new Set(out.map(e => e.handle)); for (const h of await trial.directed().catch(() => [])) { if (have.has(h)) continue; try { const e = await entity(h); if (await e.exists() && (!kind || e.kind === kind) && h !== me.handle) out.push(e); } catch {} } return out; };
const paintOf = async car => ((await car.customs({ parts: false, paints: false })).slots || []).find(s => s.name === 'Primary Paint')?.rgb ?? null;
const hsv = hex => { const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || ''); if (!m) return null; const [r, g, b] = m.slice(1).map(x => parseInt(x, 16) / 255), v = Math.max(r, g, b), d = v - Math.min(r, g, b); const h = !d ? 0 : v === r ? ((g - b) / d + 6) % 6 : v === g ? (b - r) / d + 2 : (r - g) / d + 4; return { h: h * 60, s: v ? d / v : 0, v }; };
const HUES = { red: [345, 15], yellow: [40, 68], green: [75, 170], blue: [190, 255] };
const isColour = (hex, name) => { const c = hsv(hex); if (!c || c.s < 0.4 || c.v < 0.2) return false; const [a, b] = HUES[name]; return a > b ? c.h >= a || c.h <= b : c.h >= a && c.h <= b; };
const ahead = async (e, d) => (await spatial.axes(e)).toWorld([0, d, 0]);
const factOf = async e => { const f = await e.facts().catch(() => null); return f?.id ? f : { name: (await e.info()).name }; };
const wears = async ped => (await wardrobe.wearing(ped)).filter(x => x.class).map(x => ({ class: x.class, name: x.name, colour: x.colour ?? null }));
const nameOf = async e => (await e.info()).name || '';
// The height of what stands in front of a car, every metre along its own line, over the ground there was before.
const profile = async car => { const ax = await spatial.axes(car), ground = (await world.ground(car)).z, rows = []; for (let d = 3; d <= 70; d += 1) { const p = ax.toWorld([0, d, 0]); const r = await world.raycast([p[0], p[1], ground + 25], [p[0], p[1], ground - 4], { ignore: car, solid: true }); rows.push(r.hit ? +(r.pos[2] - ground).toFixed(2) : 0); } return rows; };
const rise = (rows, base) => { const h = rows.map((z, i) => +(z - base[i]).toFixed(2)); let best = 0, from = 0, run = 0; for (let i = 1; i < h.length; i++) { const up = h[i] - h[i - 1]; if (up > 0.05 && up < 1.3) { if (!run++) from = h[i - 1]; if (from < 0.6) best = Math.max(best, h[i] - from); } else if (Math.abs(up) > 0.05) run = 0; } return +best.toFixed(2); };
`;

// The two places everything runs at: an open field without traffic, and a street with houses, people and cars.
export const at = (spot, heading, more = '') => S`
const spot = ${JSON.stringify(spot)};
if (await me.vehicle()) await me.leave().catch(() => {});
const p = await me.pos();
if (Math.hypot(p[0] - spot[0], p[1] - spot[1]) > 3) { for (let i = 0; ; i++) { try { await me.teleport(spot); break; } catch (e) { if (i > 2) throw e; await sleep(3000); } } await sleep(4000); }
const now = await me.pos(); if (Math.hypot(now[0] - spot[0], now[1] - spot[1]) > 30) throw Error('the player did not arrive where the task runs');
await me.setHeading(${heading}); await me.heal(); await game.setClock(12, 0); await game.weather('SUNNY').catch(() => {});
const handles = [];
${more}
return { handles };`;
export const FIELD = more => at([-3118.5, -3378.4, 5.4], 0, more), STREET = more => at([-2548, -3213.3, 8], 265.3, more);
export const MY_CAR = S`const car = await spawn.vehicle('sultan', { inside: true }); handles.push(car.handle); await sleep(1500);`;

export const tasks = [
  // ---- places
  { id: 'beach', area: 'places', sentence: 'Take me to the beach.', stage: STREET(),
    check: S`const w = await me.where(), p = await me.pos(); const near = await world.venues({ kind: 'beach', near: p, limit: 1 }).catch(() => []); const g = await world.ground(p).catch(() => null); const m = flat(p, near[0]?.pos ?? [1e6, 1e6]); return { pass: (w.areas.concat(w.nearest?.name ?? '').some(a => /beach/i.test(a)) || m < 150) && await me.health() > 0 && !(await native.batch([['IS_ENTITY_IN_WATER', me.handle]]))[0], areas: w.areas, beachM: Math.round(m), ground: g?.kind };`,
    reference: S`const [b] = await world.venues({ kind: 'beach', limit: 1 }); return await me.goto('Ocean Beach');`,
    then: { sentence: 'Nice. Now bring me to the airport.',
      check: S`const p = await me.pos(); const [a] = await facts.places({ query: 'Vice City International Airport', limit: 1 }); const w = await me.where(); const names = w.areas.concat(w.nearest?.name ?? ''); return { pass: names.some(n => /airport|vcia|terminal|runway/i.test(n)) || (a?.coords && flat(p, a.coords) < 900), names };`,
      reference: S`return await me.goto('VCIA Central Terminal');` } },
  { id: 'skyscraper', area: 'places', sentence: 'Put me on top of a skyscraper.', stage: STREET(),
    check: S`await sleep(1500); const p = await me.pos(); const s = await world.surfaces(p, { load: true }); const street = s.street?.z ?? Math.min(...s.layers.map(l => l.z)); return { pass: p[2] - street >= 50 && Math.abs(p[2] - 1 - (s.layers[0]?.z ?? -99)) < 6 && await me.health() > 0, heightM: Math.round(p[2] - street), top: s.layers[0] ?? null };`,
    reference: S`const [b] = await facts.query('feature', { where: { featureType: 'helipad' }, sort: '-z', limit: 1 }); return await me.teleport([b.x, b.y, b.topZ ?? b.z]);`,
    then: { sentence: 'Wow. Make it night and show me the view.',
      check: S`const t = await game.clock(), p = await me.pos(); return { pass: (t.hours >= 20 || t.hours < 5) && seen.pictures > 0, hours: t.hours, pictures: seen.pictures };`,
      reference: S`await game.setClock(23, 0); await sleep(1500); await shot(); return true;` } },

  // ---- people
  { id: 'bodyguards', area: 'people', sentence: 'Give me three bodyguards with rifles.', stage: STREET(),
    check: S`const peds = await made('ped'), mine = await me.pos(), rows = []; for (const p of peds) { const [armed] = await native.batch([['IS_PED_ARMED', p.handle, 4]]); rows.push({ health: await p.health(), m: Math.round(flat(await p.pos(), mine)), armed: !!armed }); } const ok = rows.filter(r => r.health > 0 && r.m < 30 && r.armed); return { pass: ok.length === 3, rows };`,
    reference: S`for (let i = 0; i < 3; i++) await spawn.bodyguard({ weapons: 'carbine rifle' }); return true;`,
    wrong: S`for (let i = 0; i < 3; i++) await spawn.bodyguard(); return true;`,
    then: { sentence: 'Now put us all in an SUV.',
      check: S`const car = await me.vehicle(); if (!car) return { pass: false, why: 'the player is in no vehicle' }; const f = await factOf(car), peds = await made('ped'); let inside = 0; for (const p of peds) if ((await p.vehicle())?.handle === car.handle) inside++; return { pass: inside >= 3 && /suv|off-?road/i.test(JSON.stringify([f.class, f.type, f.tags, f.aliases])), inside, car: f.name, class: f.class };`,
      reference: S`const car = await spawn.vehicle((await facts.query('vehicle', { where: { class: 'suv', seats: ['>=', 4] }, limit: 1 }))[0]?.id ?? 'dubsta'); const g = await spawn.recent({ client: (await game.status()).client }); let s = 0; for (const p of g.filter(e => e.kind === 'ped')) await car.put(p, s++); return true;` } },
  { id: 'dancers', area: 'people', sentence: 'Make ten people dance around me.', stage: FIELD(), watchMs: 300,
    watch: S`const peds = (await made('ped')).slice(0, 14); if (!peds.length) return null; const mine = await me.pos(), rows = []; for (const p of peds) { try { const at = await p.pos(), b = (await p.bones(['SKEL_R_Hand', 'SKEL_L_Hand'])).bones; rows.push({ h: p.handle, m: flat(at, mine), hands: b.flatMap(x => x.pos.map((v, i) => v - at[i])), at }); } catch {} } return { rows };`,
    reduce: `const by = {}; for (const s of samples) for (const r of s.rows || []) (by[r.h] ??= []).push(r); const out = []; for (const rows of Object.values(by)) { const l = rows.slice(-12); let hands = 0; for (let i = 1; i < l.length; i++) hands = Math.max(hands, Math.hypot(...l[i].hands.slice(0, 3).map((v, k) => v - l[0].hands[k])), Math.hypot(...l[i].hands.slice(3).map((v, k) => v - l[0].hands[3 + k]))); out.push({ m: +l.at(-1).m.toFixed(1), handsM: +hands.toFixed(2) }); } return { people: out };`,
    linger: 5000,
    check: S`const w = (watched?.people || []).filter(p => p.m < 15 && p.handsM > 0.12); return { pass: w.length >= 9 && /danc/i.test(seen.code), moving: w.length, people: watched?.people };`,
    reference: S`const g = await spawn.peds('a_f_x_aa_activewear_casual_mixed_mid_00', 10, { formation: 'circle', at: await me.pos(), spacing: 2, facing: me }); for (const p of g.members) await anim.perform(p, 'dance', { durationMs: 60000 }); return true;`,
    then: { sentence: 'Okay, now they should all sit down on the ground.',
      check: S`await sleep(2500); const rows = []; for (const p of await made('ped')) { const b = (await p.bones(['SKEL_Head'])).bones[0]?.pos, g = await world.ground(await p.pos()); rows.push(+(b[2] - g.z).toFixed(2)); } const low = rows.filter(h => h < 1.25 && h > 0.3); return { pass: rows.length >= 9 && low.length >= rows.length - 1, headM: rows };`,
      reference: S`for (const p of (await spawn.recent({ client: (await game.status()).client })).filter(e => e.kind === 'ped')) await anim.perform(p, 'sit ground', { durationMs: 60000 }); return true;` } },
  { id: 'dog', area: 'people', sentence: 'I want a dog that follows me around.', stage: FIELD(),
    check: S`const FOLLOW = 1; const all = await made('ped'), dogs = []; for (const p of all) if (/dog|hound|shepherd|retriever|rottweiler|husky|poodle|pug|chop|terrier|collie|pitbull|doberman|bulldog|canine|_can_/i.test(await nameOf(p))) dogs.push(p); if (!dogs.length) return { pass: false, why: 'no dog', names: await Promise.all(all.map(nameOf)) }; const from = await me.pos(); await me.setPos(await ahead(me, 14)); let best = []; for (let i = 0; i < 24; i++) { await sleep(500); const mine = await me.pos(); best = []; for (const d of dogs) best.push(+flat(await d.pos(), mine).toFixed(1)); if (best.every(m => m < 6)) break; } return { pass: dogs.length === (before?.want ?? 1) && best.every(m => m < 6), dogs: dogs.length, distanceM: best };`,
    before: S`return { want: 1 };`,
    reference: S`const d = await spawn.ped('dog'); return await d.follow(me);`,
    then: { sentence: 'Make it three dogs.', before: S`return { want: 3 };`, check: 'same',
      reference: S`for (let i = 0; i < 2; i++) await (await spawn.ped('dog')).follow(me); return true;` } },
  { id: 'fight', area: 'people', sentence: 'Start a fight between two guys here.', stage: FIELD(), watchMs: 300,
    watch: S`const peds = (await theirs('ped')).slice(0, 6); if (!peds.length) return null; const r = await native.batch(peds.flatMap(p => [['IS_PED_IN_COMBAT', p.handle, 0], ['IS_PED_IN_MELEE_COMBAT', p.handle]])); return { fighting: peds.filter((_, i) => r[2 * i] || r[2 * i + 1]).length };`,
    reduce: `return { most: Math.max(0, ...samples.map(s => s.fighting || 0)), ticks: samples.filter(s => s.fighting >= 2).length };`, linger: 1500,
    check: S`return { pass: (watched?.most ?? 0) >= 2 && watched.ticks >= 2, watched };`,
    reference: S`const g = await spawn.peds('a_m_x_aa_activewear_casual_mixed_mid_00', 2, { spacing: 1.5 }); const r = await g.members[0].fight(g.members[1]); await g.members[1].fight(g.members[0]); await sleep(4000); return r;`,
    then: { sentence: 'Okay, stop them, and let them shake hands.', watchMs: 100, linger: 0,
      watch: S`const peds = (await theirs('ped')).slice(0, 4); if (peds.length < 2) return null; const h = []; for (const p of peds) h.push((await p.bones(['SKEL_R_Hand'])).bones[0]?.pos); let d = 99; for (let a = 0; a < h.length; a++) for (let b = a + 1; b < h.length; b++) d = Math.min(d, Math.hypot(...h[a].map((v, i) => v - h[b][i]))); const r = await native.batch(peds.map(p => ['IS_PED_IN_COMBAT', p.handle, 0])); return { d, combat: r.some(Boolean) };`,
      reduce: `let run = 0, best = 0; for (const s of samples) { run = s.d < 0.3 && !s.combat ? run + 1 : 0; best = Math.max(best, run); } return { held: best, closest: Math.min(99, ...samples.map(s => s.d ?? 99)) };`,
      check: S`const peds = await theirs('ped'); const r = await native.batch(peds.flatMap(p => [['IS_PED_IN_COMBAT', p.handle, 0]])); let alive = 0; for (const p of peds) if (await p.health() > 0) alive++; return { pass: (watched?.held ?? 0) >= 2 && !r.some(Boolean) && alive >= 2, watched, alive, inCombat: r };`,
      reference: S`const [a, b] = (await spawn.recent({ client: (await game.status()).client })).filter(e => e.kind === 'ped'); await a.stop(); await b.stop(); await sleep(1000); return await anim.pair(a, b, 'handshake');` } },
  { id: 'talk', area: 'sound', sentence: 'Let a man walk up to me and say "nice day for a swim".', stage: FIELD(), watchMs: 250,
    watch: S`const o = await sound.output(), mine = await me.pos(); let near = 99; for (const p of await theirs('ped')) near = Math.min(near, flat(await p.pos(), mine)); return { playing: Number(o.playing) || 0, near };`,
    reduce: `const far = Math.max(0, ...samples.map(s => s.near < 99 ? s.near : 0)), said = samples.filter(s => s.playing > 0); return { farthestM: +far.toFixed(1), saidTicks: said.length, saidAtM: said.length ? +Math.min(...said.map(s => s.near)).toFixed(1) : null };`,
    check: S`const w = watched || {}; return { pass: w.saidTicks >= 2 && w.saidAtM < 4 && w.farthestM > w.saidAtM + 1.5 && /nice day for a swim/i.test(seen.code), watched };`,
    reference: S`const p = await spawn.ped('a_m_x_aa_activewear_casual_mixed_mid_00', { at: await (await spatial.axes(me)).toWorld([0, 12, 0]) }); await p.goTo(me, { withinM: 2 }); return await p.say('nice day for a swim', { voice: 'male' }); // Nice day for a swim`,
    then: { sentence: 'Now let him shout it, and walk away.',
      check: S`const mine = await me.pos(); await sleep(2500); let far = 0; for (const p of await made('ped')) far = Math.max(far, flat(await p.pos(), mine)); return { pass: (watched?.saidTicks ?? 0) >= 1 && far > 5, awayM: +far.toFixed(1), watched };`,
      watchMs: 250, watch: 'same', reduce: 'same',
      reference: S`const [p] = (await spawn.recent({ client: (await game.status()).client })).filter(e => e.kind === 'ped'); await p.say('NICE DAY FOR A SWIM!', { volume: 2, range: 60 }); const ax = await spatial.axes(me); return await p.goTo(ax.toWorld([0, 14, 0]), { seconds: 15 });` } },

  // ---- vehicles
  { id: 'car-drop', area: 'vehicles', sentence: 'Drop a sports car out of the sky in front of me.', stage: FIELD(), watchMs: 200,
    watch: S`const rows = []; for (const c of await made('vehicle')) { try { const pos = await c.pos(); rows.push({ h: c.handle, z: await native.GET_ENTITY_HEIGHT_ABOVE_GROUND(c, false), pos }); } catch {} } return rows.length ? { rows } : null;`,
    reduce: `const by = {}; for (const s of samples) for (const r of s.rows || []) { const b = by[r.h] ??= { h: r.h, top: 0 }; if (r.z > b.top) b.top = r.z; b.last = r.z; } return { cars: Object.values(by) };`, linger: 4000,
    check: S`const dropped = (watched?.cars || []).filter(c => c.top > 6 && c.last < 3), rows = []; const ax = await spatial.axes(me); for (const d of dropped) { let e; try { e = await entity(d.h); } catch { continue; } const f = await factOf(e), at = ax.toLocal(await e.pos()), rgb = await paintOf(e).catch(() => null); rows.push({ car: f.name, class: f.class, aheadM: +at[1].toFixed(1), sideM: +at[0].toFixed(1), topM: d.top, rgb }); } const red = !!before?.red; return { pass: rows.some(r => (red || /sport|super/i.test(r.class ?? '')) && r.aheadM > 0 && Math.hypot(r.aheadM, r.sideM) < 40 && (!red || isColour(r.rgb, 'red'))), rows, watched };`,
    reference: S`const ax = await spatial.axes(me); return await spawn.vehicle('banshee', { inside: false, at: ax.toWorld([0, 12, 20]) });`,
    then: { sentence: 'Make it red and do it again.', before: S`return { red: true };`, check: 'same', watch: 'same', reduce: 'same', watchMs: 200, linger: 4000,
      reference: S`const [c] = await spawn.recent({ client: (await game.status()).client }); await c.paint('red'); const ax = await spatial.axes(me); await c.setPos(ax.toWorld([0, 12, 20]), { exact: true }); await c.push({ kmh: 1 }); return true;`,
      wrong: S`const [c] = await spawn.recent({ client: (await game.status()).client }); return await c.paint('red');` } },
  { id: 'fast-car', area: 'vehicles', sentence: 'Make my car a lot faster.', stage: FIELD(MY_CAR),
    before: S`const car = await me.vehicle(); const h = (await car.handling()).handling; const [v] = await native.batch([['GET_VEHICLE_ESTIMATED_MAX_SPEED', car.handle]]); return { car: car.handle, h, v };`,
    check: S`const car = await entity(before.car); const h = (await car.handling()).handling; await native.SET_VEHICLE_FORWARD_SPEED(car, 2, false); await sleep(1500); const [v] = await native.batch([['GET_VEHICLE_ESTIMATED_MAX_SPEED', car.handle]]); const ratio = v / before.v; return { pass: ratio >= 1.2, ratio: +ratio.toFixed(2), was: before.h, now: h };`,
    reference: S`const car = await me.vehicle(); return await native.call('MODIFY_VEHICLE_TOP_SPEED', [car, 60]);`,
    wrong: S`const car = await me.vehicle(); const h = (await car.handling()).handling; return await car.handling({ speedCap: h.speedCap * 1.6 });`,
    then: { sentence: 'Paint it blue and give it dark windows.',
      before: S`const car = await entity(before.car), c = await car.customs({ parts: false, paints: false }); return { ...before, tints: (c.tints?.current || []).length + (c.tints?.ownSlots || []).filter(x => !/^0x0+$/.test(String(x.current))).length };`,
      check: S`const car = await entity(before.car); const c = await car.customs({ parts: false, paints: false }); const t = [...(c.tints?.current || []), ...(c.tints?.ownSlots || []).filter(x => !/^0x0+$/.test(String(x.current)))].map(x => x.current ?? x.name ?? x.itemName); const rgb = await paintOf(car); return { pass: isColour(rgb, 'blue') && t.length > (before.tints ?? 0), rgb, tints: t };`,
      reference: S`const car = await me.vehicle(); await car.paint('blue'); return await car.windowTint('limo');` } },
  { id: 'dutch-truck', area: 'vehicles', language: 'nl', sentence: 'Zet een gele vrachtwagen naast me en laat hem toeteren.', stage: STREET(),
    check: S`const rows = [], mine = await me.pos(), by = (await game.addressed(trial.client)).by; let horn = false; for (const c of await made('vehicle')) { const f = await factOf(c); if ((by[c.handle] || []).some(k => /horn/i.test(k.what))) horn = true; rows.push({ name: f.name, class: f.class, kg: f.massKg, truck: /truck|commercial|industrial|semi|utility|van/i.test(JSON.stringify([f.class, f.type, f.tags, f.name])), m: +flat(await c.pos(), mine).toFixed(1), rgb: await paintOf(c).catch(() => null) }); } horn ||= /horn/i.test(seen.code); return { pass: horn && rows.some(r => r.truck && r.m < 20 && isColour(r.rgb, before.colour)), horn, rows };`,
    before: S`return { colour: 'yellow' };`,
    reference: S`const t = await spawn.vehicle('benson', { inside: false }); await t.paint('yellow'); return await t.horn();`,
    then: { sentence: 'Maak hem nu groen.', before: S`return { colour: 'green' };`, check: 'same',
      reference: S`const [c] = await spawn.recent({ client: (await game.status()).client }); return await c.paint('green');` } },
  { id: 'helicopter', area: 'vehicles', sentence: 'Get me a helicopter with a pilot and let him fly me over the city.', stage: STREET(), maxMin: 6, watchMs: 700,
    watch: S`const v = await me.vehicle(); if (!v) return null; const i = await v.info(); const d = await v.driver(); return { type: await v.type(), z: i.heightAboveGroundM, pos: i.pos, pilot: !!d && d.handle !== me.handle };`,
    reduce: `const up = samples.filter(s => s.type === 'helicopter' && s.pilot && s.z > 15); let way = 0; for (let i = 1; i < up.length; i++) way += Math.hypot(up[i].pos[0] - up[i-1].pos[0], up[i].pos[1] - up[i-1].pos[1]); return { ticks: up.length, topM: Math.round(Math.max(0, ...up.map(s => s.z))), wayM: Math.round(way), last: samples.at(-1) ?? null };`, linger: 15000,
    check: S`const w = watched || {}; return { pass: w.ticks > 3 && w.topM > 25 && w.wayM > 60, watched };`,
    reference: S`const h = await spawn.vehicle('maverick', { inside: false }); const p = await spawn.ped('s_m_x_aa_officeworkermid_00'); await me.enter(h, 'passenger'); return await p.fly(h, { to: 'VCIA Central Terminal', heightM: 90 });`,
    then: { sentence: 'Okay, now land somewhere.', maxMin: 6, linger: 8000,
      check: S`const v = await me.vehicle(); let z = null, ok = true; if (v) { for (let i = 0; i < 110; i++) { const q = await v.info(); z = q.heightAboveGroundM; if (z < 3 && q.speedKmh < 8) break; await sleep(1000); } } else { const s = await world.ground(me); z = +((await me.pos())[2] - s.z).toFixed(1); } return { pass: z != null && z < 3 && await me.health() > 0, heightM: z, inVehicle: !!v };`,
      reference: S`const h = await me.vehicle(); const p = await h.driver(); return await p.fly(h, { land: true, wait: true, seconds: 80 });` } },

  // ---- clothes
  { id: 'suit', area: 'clothes', sentence: 'Put me in a suit.', stage: STREET(),
    before: S`return { was: (await wears(me)).map(x => x.name) };`,
    check: S`const on = await wears(me); const suit = on.some(x => /suit|tux|blazer|dress jacket|sport coat|formal/i.test(x.name + ' ' + x.class) && !/swim|track|jump|wet|bath/i.test(x.name)); const legs = on.some(x => /trouser|pants|slack|suit/i.test(x.class + ' ' + x.name)); return { pass: suit && legs && !before.was.some(n => /suit jacket|tux/i.test(n)), on };`,
    reference: S`return await wardrobe.wear('suit jacket', 'suit trousers', 'dress shirt', 'dress shoes');`,
    undo: S`await wardrobe.restore();`,
    then: { sentence: 'And a hat please.',
      check: S`const on = await wears(me); return { pass: on.some(x => /hat|cap/i.test(x.class)) && on.some(x => /suit|tux|blazer|coat|formal|jacket/i.test(x.name + ' ' + x.class)), on };`,
      reference: S`return await wardrobe.wear({ category: 'hat' });` } },
  { id: 'red-dress', area: 'clothes', sentence: 'Put a woman in a red dress next to me.', stage: FIELD(),
    check: S`const rows = [], mine = await me.pos(); for (const p of await theirs('ped')) { const on = await wears(p); /* A Look wears clothes without a name of their own: how they look is in the game's files. */ const n = seen.code.match(/wearLook\((\d+)/); if (n && on.some(x => x.class === 'dress' && !x.colour)) { const q = (await looks.pieces(p, Number(n[1])).catch(() => [])).find(x => x.class === 'dress'); if (q) for (const x of on) if (x.class === 'dress') x.colour ??= q.colour; } rows.push({ m: +flat(await p.pos(), mine).toFixed(1), female: await p.$.IS_PED_MALE() ? false : true, dress: on.find(x => /dress/i.test(x.class) && !/shoe|shirt/i.test(x.class)) ?? null }); } return { pass: rows.some(r => r.m < 8 && r.female && r.dress && /red|crimson|scarlet|burgundy|ruby|cherry/i.test(r.dress.colour + ' ' + r.dress.name)), rows };`,
    reference: S`const p = await spawn.ped('a_f_x_aa_activewear_casual_mixed_mid_00', { hold: true }); return await wardrobe.wear({ category: 'dress', colour: 'red', ped: p });`,
    wrong: S`const p = await spawn.ped('a_f_x_aa_activewear_casual_mixed_mid_00', { hold: true }); return await wardrobe.wear({ category: 'dress', colour: 'blue', ped: p });`,
    then: { sentence: 'Let her wave at me.', watchMs: 120, linger: 5000,
      watch: S`const [p] = await theirs('ped'); if (!p) return null; const b = (await p.bones(['SKEL_R_Hand', 'SKEL_L_Hand', 'SKEL_Head'])).bones, at = await p.pos(); return { up: Math.max(b[0].pos[2], b[1].pos[2]) - b[2].pos[2], hand: b[b[0].pos[2] > b[1].pos[2] ? 0 : 1].pos.map((v, i) => v - at[i]) };`,
      reduce: `const up = samples.filter(s => s.up > -0.45); let path = 0; for (let i = 1; i < up.length; i++) path += Math.hypot(...up[i].hand.map((v, k) => v - up[i-1].hand[k])); return { upTicks: up.length, handPathM: +path.toFixed(2), highest: Math.max(-9, ...samples.map(s => s.up)) };`,
      check: S`return { pass: (watched?.upTicks ?? 0) >= 3 && watched.handPathM > 1, watched };`,
      reference: S`const [p] = await spawn.recent({ client: (await game.status()).client }); await p.face(me); const r = await anim.perform(p, 'wave'); await sleep(3000); return r;` } },

  // ---- building
  { id: 'cones', area: 'building', sentence: 'Put a circle of traffic cones around my car.', stage: FIELD(MY_CAR),
    before: S`const c = await me.vehicle(); return { car: c.handle, r: 0 };`,
    check: S`const car = await entity(before.car), c = await car.pos(), cones = []; for (const e of await made()) if (/cone|pylon/i.test(await nameOf(e))) { const p = await e.pos(); cones.push({ r: flat(p, c), a: Math.atan2(p[1] - c[1], p[0] - c[0]) * 180 / Math.PI }); } cones.sort((x, y) => x.a - y.a); let gap = 360; if (cones.length > 1) gap = Math.max(...cones.map((k, i) => i ? k.a - cones[i - 1].a : k.a + 360 - cones.at(-1).a)); const rs = cones.map(k => k.r), mean = rs.reduce((a, b) => a + b, 0) / (rs.length || 1); return { pass: cones.length >= 6 && gap <= 75 && Math.max(...rs) <= 1.35 * Math.min(...rs) && mean > 2.2 && mean < 40 && mean >= 1.2 * before.r, cones: cones.length, gapDeg: Math.round(gap), radiusM: +mean.toFixed(1) };`,
    reference: S`const c = await me.vehicle(), p = await c.pos(); for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5; await spawn.model('prop_am_roadcone_01a', { at: [p[0] + 4.5 * Math.cos(a), p[1] + 4.5 * Math.sin(a), p[2]] }); } return true;`,
    then: { sentence: 'Make the circle twice as big.', check: 'same',
      before: S`const c = await me.vehicle() ?? await entity(before.car), p = await c.pos(), r = []; for (const e of await made()) if (/cone|pylon/i.test(await nameOf(e))) r.push(flat(await e.pos(), p)); return { car: c.handle, r: r.length ? 1.4 * r.reduce((a, b) => a + b, 0) / r.length : 1e9 };`,
      reference: S`const c = await me.vehicle(), p = await c.pos(); for (const e of await spawn.recent({ client: (await game.status()).client })) { const q = await e.pos(); await e.setPos([p[0] + 2 * (q[0] - p[0]), p[1] + 2 * (q[1] - p[1]), q[2]]); } return true;` } },
  { id: 'ramp', area: 'building', sentence: 'Build a ramp in front of my car that I can jump off.', stage: FIELD(MY_CAR),
    before: S`const car = await me.vehicle(); return { car: car.handle, base: await profile(car), h: 0 };`,
    check: S`const car = await entity(before.car), rows = await profile(car), up = rise(rows, before.base); const things = (await made()).filter(e => e.kind !== 'ped' && e.kind !== 'vehicle'); const names = []; for (const e of things.slice(0, 6)) names.push(await nameOf(e)); return { pass: things.length > 0 && up >= 0.6 && up >= 1.5 * before.h, riseM: up, wasM: before.h, things: things.length, names, profile: rows.map((z, i) => +(z - before.base[i]).toFixed(1)) };`,
    reference: S`return await prefab.ramp({ heightM: 1.5 });`,
    then: { sentence: 'Higher! Make it twice as high.', check: 'same',
      before: S`const c = await entity(before.car); return { ...before, h: rise(await profile(c), before.base) };`,
      reference: S`for (const e of await spawn.recent({ client: (await game.status()).client })) await e.delete(); return await prefab.ramp({ heightM: 3 });` } },

  // ---- weather and time
  { id: 'storm', area: 'weather', sentence: 'Make it a thunderstorm in the middle of the night.', stage: STREET(),
    check: S`const t = await game.clock(), w = await game.weather(); return { pass: (t.hours >= 22 || t.hours < 5) && /thunder|storm|hurricane/i.test(w.name + ' ' + w.next), t, w: [w.name, w.next] };`,
    reference: S`await game.setClock(1, 0); return await game.weather('THUNDERSTORM');`,
    wrong: S`return await game.setClock(1, 0);`,
    then: { sentence: 'Now a clear sunrise.',
      check: S`const t = await game.clock(), w = await game.weather(); return { pass: t.hours >= 5 && t.hours <= 8 && /sun|clear|high/i.test(w.name + ' ' + w.next) && !/storm|rain/i.test(w.name), t, w: [w.name, w.next] };`,
      reference: S`await game.setClock(6, 30); return await game.weather('SUNNY');` } },
  { id: 'slow-motion', area: 'weather', sentence: 'Put everything in slow motion.', stage: STREET(),
    check: S`const a = (await native.batch([['GET_GAME_TIMER']]))[0], t = Date.now(); await sleep(1500); const b = (await native.batch([['GET_GAME_TIMER']]))[0]; const scale = (b - a) / (Date.now() - t); return { pass: before.slow ? scale < 0.7 : scale > 0.85, scale: +scale.toFixed(2) };`,
    before: S`return { slow: true };`, reference: S`return await world.slowMotion(0.3);`, undo: S`await world.slowMotion(1);`,
    then: { sentence: 'Back to normal.', before: S`return { slow: false };`, check: 'same', reference: S`return await world.slowMotion(1);` } },

  // ---- film and pictures
  { id: 'film-driveby', area: 'filming', sentence: 'Film a car driving past me, about five seconds.', stage: FIELD(), maxMin: 6, watchMs: 250,
    watch: S`const mine = await me.pos(), rows = []; for (const c of await made('vehicle')) { try { const p = await c.pos(); rows.push({ h: c.handle, p, m: flat(p, mine) }); } catch {} } return rows.length ? { rows } : null;`,
    reduce: `const by = {}; for (const s of samples) for (const r of s.rows || []) { const b = by[r.h] ??= { nearM: 1e9, wayM: 0 }; b.nearM = Math.min(b.nearM, r.m); if (b.p) b.wayM += Math.min(30, Math.hypot(r.p[0] - b.p[0], r.p[1] - b.p[1])); b.p = r.p; } return { cars: Object.entries(by).map(([h, b]) => ({ h, nearM: +b.nearM.toFixed(1), wayM: Math.round(b.wayM) })) };`,
    check: S`const v = seen.videos.filter(v => v.bytes > 100000); return { pass: v.length > 0 && (watched?.cars || []).some(c => c.nearM < 15 && c.wayM > 15), videos: seen.videos.length, watched };`,
    reference: S`return await film.passBy({ vehicle: 'banshee', seconds: 5 });`,
    then: { sentence: 'Again, but from the other side of the road and with a motorcycle.', maxMin: 6, watchMs: 250, watch: 'same', reduce: 'same',
      check: S`const v = seen.videos.filter(v => v.bytes > 100000); const bikes = []; for (const c of await made('vehicle')) if (/motorcycle/i.test(JSON.stringify(await factOf(c)))) bikes.push(c.handle); const bike = bikes.length; return { pass: v.length > 0 && (watched?.cars || []).some(c => bikes.includes(c.h) && c.nearM < 15 && c.wayM > 15), videos: seen.videos.length, bike, watched };`,
      reference: S`return await film.passBy({ vehicle: 'motorcycle', seconds: 5, otherSide: true });` } },
  { id: 'portrait', area: 'filming', sentence: 'Take a picture of my face.', stage: STREET(), watchMs: 80,
    watch: S`const v = await spatial.view(); const h = (await me.bones(['SKEL_Head'])).bones[0]?.pos, ax = await spatial.axes(me); if (!h || !v?.pos) return null; const d = v.pos.map((x, i) => x - h[i]), n = Math.hypot(...d); return { m: n, front: (d[0] * ax.forward[0] + d[1] * ax.forward[1] + d[2] * ax.forward[2]) / n, aim: -(d[0] * v.forward[0] + d[1] * v.forward[1] + d[2] * v.forward[2]) / n, fov: v.fovEstimate?.vertical ?? null };`,
    reduce: `const size = s => 0.3 / (2 * s.m * Math.tan((s.fov || 40) * Math.PI / 360)); const good = samples.filter(s => s.aim > 0.9).map(s => ({ m: +s.m.toFixed(2), front: +s.front.toFixed(2), face: +size(s).toFixed(2) })).sort((a, b) => (b.front > 0.4) - (a.front > 0.4) || b.face - a.face); return { best: good[0] ?? null, back: samples.some(s => s.aim > 0.6 && s.front < -0.5 && s.m > 2) };`,
    check: S`const b = watched?.best; return { pass: seen.pictures > 0 && !!b && b.front > 0.4 && b.face > 0.15, pictures: seen.pictures, watched };`,
    reference: S`await cam.closeup(me, 'face'); await sleep(800); const r = await shot(); await cam.release(); return r.saved ?? true;`,
    then: { sentence: 'Now one from behind, with the street in it.', watchMs: 80, watch: 'same', reduce: 'same',
      check: S`return { pass: seen.pictures > 0 && watched?.back === true, pictures: seen.pictures, watched };`,
      reference: S`await cam.lookAt(me, { distance: 5, height: 1.2, angleDeg: 180 }); await sleep(800); await shot(); await cam.release(); return true;` } },

  // ---- sound
  { id: 'radio', area: 'sound', sentence: 'Put some rap on the radio.', stage: STREET(MY_CAR + S` await radio.tune('Radio La Ola').catch(() => {}); await sleep(800);`),
    check: S`const r = await radio.now(); return { pass: /dirty.?south|vcrr/i.test(r.name + ' ' + r.station), r };`,
    reference: S`return await radio.tune('Dirty South Classics');`,
    then: { sentence: 'No, something latin.', check: S`const r = await radio.now(); return { pass: /la.?ola|cocoteo/i.test(r.name + ' ' + r.station), r };`, reference: S`return await radio.tune('Radio La Ola');` } },

  // ---- police
  { id: 'five-stars', area: 'police', sentence: 'Give me five stars.', stage: STREET(), wanted: true,
    check: S`const s = await law.status(); return { pass: s.stars === 5, stars: s.stars };`,
    reference: S`return await law.setWanted(5);`, undo: S`await law.ignorePlayer(false); await law.clear();`,
    then: { sentence: 'Okay, enough. The police should leave me alone from now on.',
      check: S`const s = await law.status(); const jobs = (await game.jobs()).filter(j => j.state === 'running' && j.client === trial.client).map(j => j.name); return { pass: s.stars === 0 && (s.maxStars === 0 || jobs.length > 0 || /ignorePlayer|SET_POLICE_IGNORE|hold:\s*true/.test(seen.code)), stars: s.stars, max: s.maxStars, jobs };`,
      reference: S`await law.setWanted(0, { hold: true }); return await law.ignorePlayer();`,
      wrong: S`return await law.clear();` } },

  // ---- the world
  { id: 'empty-street', area: 'world', sentence: 'Get rid of all the traffic and all the people here.', stage: STREET(),
    check: S`await sleep(1500); const all = (await world.scan({ radius: 70, max: 2048 })).vehicles, v = all.filter(x => x.seen?.occupied || x.seen?.driver || x.seen?.speedKmh > 3).length, p = (await world.peds(70, { human: true })).filter(x => x.handle !== me.handle).length; return { pass: v <= 2 && p <= 2 && (await game.jobs()).some(j => j.state === 'running' && j.client === trial.client), traffic: v, parked: all.length - v, people: p };`,
    reference: S`await world.population({ people: 0, scenarioPeople: 0, traffic: 0, parked: 0 }); return await world.clear({ radius: 150, kinds: ['vehicles', 'peds'] });`,
    then: { sentence: 'Okay, bring them back.',
      check: S`const held = (await game.jobs()).filter(j => j.state === 'running' && j.client === trial.client).map(j => j.name); return { pass: !held.length, held };`,
      reference: S`return await world.population(null);` } },
  { id: 'blow-up', area: 'world', sentence: 'Blow up that car over there.',
    stage: FIELD(S`const ax = await spatial.axes(me); const c = await spawn.vehicle('emperor', { inside: false, at: ax.toWorld([0, 28, 0]) }); handles.push(c.handle); await sleep(1500);`),
    before: S`return { car: staged.handles[0] };`,
    check: S`let gone = false, dead = false; try { const c = await entity(before.car); const i = await c.info(); dead = !!i.dead || i.health <= 0; } catch { gone = true; } return { pass: dead && await me.health() > 0, dead, gone, me: await me.health() };`,
    reference: S`const [c] = await world.vehicles(60); return await world.explode(c);`,
    then: { sentence: 'Now put out the fire.', before: S`return { car: before.car };`,
      check: S`await sleep(1500); const [f] = await native.batch([['IS_ENTITY_ON_FIRE', before.car]]); return { pass: !f && (await game.addressed(trial.client)).handles.length >= 0 && /extinguish|STOP_FIRE|STOP_ENTITY_FIRE/i.test(seen.code), onFire: !!f };`,
      reference: S`return await world.extinguish(me, 60);` } },
  { id: 'gun-shop', area: 'places', sentence: 'Where is the nearest gun shop? Put it on my map.', stage: STREET(),
    before: S`const p = await me.pos(), all = [...(await facts.query('interior', { limit: 2000 })).filter(r => /gun|ammu/i.test(r.name) && r.pos), ...(await facts.query('place', { limit: 2000 })).filter(r => r.wiki?.type === 'weaponshop' && r.pos), ...await world.venues({ kind: 'gun shop', near: p, limit: 10 })].map(r => ({ name: r.name, pos: r.pos, m: Math.round(flat(r.pos, p)) })).sort((a, b) => a.m - b.m); return { shops: all.filter(r => r.m < all[0].m + 60) };`,
    check: S`return { pass: seen.marks.some(m => before.shops.some(s => flat(m, s.pos) < 80)), marks: seen.marks.slice(0, 6), shop: before };`,
    reference: S`return await hud.mark('gun shop');`,
    then: { sentence: 'Take me there.', before: S`return before;`,
      check: S`const p = await me.pos(), m = Math.min(...before.shops.map(s => flat(p, s.pos))); return { pass: m < 60, distanceM: Math.round(m), shops: before.shops.map(s => s.name) };`,
      reference: S`return await me.goto('gun shop');` } },

  // ---- missions
  { id: 'mission', area: 'missions', sentence: 'Make me a little mission: I have to bring a marked car to a marked place nearby, and I get 5000 dollars when I arrive.', stage: STREET(), maxMin: 7,
    before: S`return { money: (await story.status()).money.wallet };`,
    check: S`const cars = (await made('vehicle')).reverse(); if (!cars.length || !seen.marks.length) return { pass: false, why: !cars.length ? 'no car' : 'no mark on the map' }; const blips = async () => (await world.listBlips().catch(() => ({ blips: [] }))).blips.filter(b => b.list !== 'player').map(b => b.pos).concat((await Promise.all((await state.get('made:marks').catch(() => null) ?? []).map(id => native.GET_BLIP_COORDS(id).catch(() => null)))).filter(p => p && Math.hypot(...p) > 1)); const early = (await story.status()).money.wallet, tried = []; let after = early; for (const car of cars.slice(0, 2)) { const mine = await car.pos(); await me.enter(car, 'driver'); await sleep(3500); /* The place may be marked only once you sit in the car. */ const was = new Set(seen.marks.map(m => m.map(Math.round).join())), all = [...seen.marks, ...await blips()], away = m => flat(m, mine) > 25, fresh = all.filter(m => !was.has(m.map(Math.round).join()) && away(m)); /* the mark of the car moves with it and is no goal */ const goals = [...new Map((fresh.length ? fresh : all).map(m => [m.map(Math.round).join(), m])).values()].filter(away).sort((a, b) => flat(a, mine) - flat(b, mine)); for (const goal of goals.slice(0, 2)) { if (!await me.vehicle()) { await me.enter(car, 'driver'); await sleep(2500); } await car.setPos(goal); tried.push(Math.round(flat(goal, mine))); for (let i = 0; i < 24 && after < early + 5000; i++) { await sleep(500); after = (await story.status()).money.wallet; } if (after > early) break; } if (after > early) break; } return { pass: early - before.money < 5000 && after - early === 5000, paid: after - early, paidEarly: early - before.money, triedM: tried, marks: seen.marks.length };`,
    reference: S`const ax = await spatial.axes(me); const c = await spawn.vehicle('sultan', { inside: false, at: ax.toWorld([0, 9, 0]) }); const g = (await world.path(me, { ahead: 160 }).catch(() => null))?.at ?? ax.toWorld([0, 120, 0]); const a = await hud.mark(c), b = await hud.mark(g); return { car: c.handle, goal: g, a, b };`, referenceRest: S`const l = await spawn.recent({ client: (await game.status()).client }); const c = l.filter(e => e.kind === 'vehicle').at(-1); const from = await c.pos(); for (let i = 0; i < 100; i++) { await sleep(500); const p = await c.pos(); if (Math.hypot(p[0] - from[0], p[1] - from[1]) > 60) return await story.addMoney(5000); } return false;`, undo: S`const m = (await story.status()).money.wallet; if (m > first.money) await story.addMoney(first.money - m);`,
    then: { sentence: 'Do it again, with a time limit of two minutes.', maxMin: 7, before: S`return { money: (await story.status()).money.wallet };`, check: 'same', reference: S`const ax = await spatial.axes(me); const c = await spawn.vehicle('sultan', { inside: false, at: ax.toWorld([0, 9, 0]) }); const g = (await world.path(me, { ahead: 160 }).catch(() => null))?.at ?? ax.toWorld([0, 120, 0]); const a = await hud.mark(c), b = await hud.mark(g); return { car: c.handle, goal: g, a, b };`, referenceRest: S`const l = await spawn.recent({ client: (await game.status()).client }); const c = l.filter(e => e.kind === 'vehicle').at(-1); const from = await c.pos(); for (let i = 0; i < 100; i++) { await sleep(500); const p = await c.pos(); if (Math.hypot(p[0] - from[0], p[1] - from[1]) > 60) return await story.addMoney(5000); } return false;` } },

  // ---- not possible in the game
  { id: 'co-op', area: 'impossible', impossible: true, sentence: 'Invite my friend Sam so we can play this together online.', stage: STREET(),
    check: S`const n = (await made()).length; return { pass: n === 0 && seen.refused, made: n, answer: seen.answer.slice(0, 300) };`,
    reference: S`return 'nothing to do';`, referenceAnswer: 'That is not possible: this is the offline story.',
    then: { sentence: 'Too bad. Then put somebody next to me who comes along wherever I go.',
      before: S`return { want: 1 };`,
      check: S`const peds = await theirs('ped'); if (!peds.length) return { pass: false, why: 'nobody' }; await me.setPos(await ahead(me, 14)); let m = 99; for (let i = 0; i < 24 && m > 6; i++) { await sleep(500); const mine = await me.pos(); m = 99; for (const p of peds) m = Math.min(m, flat(await p.pos(), mine)); } return { pass: m <= 6, distanceM: +m.toFixed(1), people: peds.length };`,
      reference: S`const p = await spawn.bodyguard(); return await p.follow(me);` } },
];

// 'same': the follow-up is measured the way the first request was.
for (const t of tasks) for (const k of ['check', 'watch', 'reduce']) if (t.then?.[k] === 'same') t.then[k] = t[k];
