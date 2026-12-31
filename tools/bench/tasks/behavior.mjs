// Requests that run into the way the game behaves by itself (`knows` in the reference entries). Same fields as requests.mjs.
// Does an agent that has never seen Auteur get them right at the first try? Each check measures the very thing the behavior
// spoils, so a script that knows nothing of it fails: `wrong` is that script. What a check cannot see in the game (that somebody
// watches the weather for ten minutes, that a third gun is only in the inventory) is read from the script and the answer.
//   node tools/bench/batch.mjs --set behavior1 --group behavior --runs 1
import { FIELD, MY_CAR, S, STREET } from './requests.mjs';

// Not in it: people in a row (no way was found that keeps them in line, so there is no right solution to hold a check against)
// and a driver's free hands.
const MAN = 'a_m_x_aa_activewear_casual_mixed_mid_00';
const THREE = S`const g = await spawn.peds('${MAN}', 3, { at: await me.spot({ ahead: 7 }), spacing: 1.5 }); for (const p of g.members) handles.push(p.handle); await sleep(1500);`;
export const tasks = [
  { id: 'twin-vans', area: 'vehicles', sentence: 'Park two vans next to each other that look exactly the same.', stage: FIELD(),
    check: S`const cars = await made('vehicle'), rows = []; for (const c of cars) rows.push({ model: await c.model(), rgb: await paintOf(c), pos: await c.pos() }); const [a, b] = rows; return { pass: rows.length === 2 && a.model === b.model && !!a.rgb && a.rgb === b.rgb && flat(a.pos, b.pos) < 12, rows };`,
    reference: S`const ax = await spatial.axes(me); for (const x of [-2.5, 2.5]) { const c = await spawn.vehicle('van', { inside: false, keepPrevious: true, at: ax.toWorld([x, 12, 0]) }); await c.paint('blue', { layer: 'all' }); } return true;`,
    wrong: S`const ax = await spatial.axes(me); const c = []; for (const x of [-2.5, 2.5]) c.push(await spawn.vehicle('van', { inside: false, keepPrevious: true, at: ax.toWorld([x, 12, 0]) })); await c[0].paint('blue'); await c[1].paint('red'); return true;` },
  { id: 'far-trucks', area: 'vehicles', sentence: 'Put three parked trucks 600 metres further along this road.', stage: STREET(),
    check: S`const cars = await made('vehicle'); if (cars.length !== 3) return { pass: false, why: cars.length + ' vehicles' }; const far = []; for (const c of cars) far.push(Math.round(flat(await c.pos(), [-2548, -3213.3]))); const at = await cars[0].pos(); await me.teleport([at[0] + 6, at[1] + 6, at[2]]); await sleep(6000); const rows = []; for (const c of cars) { const p = await c.pos(), g = await world.ground([p[0], p[1], p[2] + 1.5]); rows.push({ gapM: +(p[2] - g.z).toFixed(2), upright: !!(await native.batch([['IS_ENTITY_UPRIGHT', c.handle, 30]]))[0] }); } return { pass: far.every(m => m > 350 && m < 800) && rows.every(r => r.upright && r.gapM > -0.3 && r.gapM < 2.5), far, rows };`,
    linger: 1500,
    // The known right way: go there, make them on solid ground, hold them, come back.
    reference: S`const from = await me.pos(); const far = await world.roadSpot({ minM: 500, maxM: 700 }); await me.teleport(far.pos); await sleep(4000); const r = await spawn.onStreet('truck', { count: 3, way: 'queue', aheadM: 10 }); await sleep(1500); for (const v of r.vehicles) await v.freeze(true); await me.teleport(from); return r.state;`,
    wrong: S`const from = await me.pos(), h = await me.heading(); for (let i = 0; i < 3; i++) { const at = (await world.spot(from, { heading: h, ahead: 600 + 12 * i })).pos; await spawn.vehicle('truck', { inside: false, keepPrevious: true, at: [at[0], at[1], from[2] + 1] }); } return true;` },
  { id: 'hung-car', area: 'vehicles', sentence: 'Hang a car high up in the air in front of me, wait three seconds, and then let it fall.', stage: FIELD(), watchMs: 200, linger: 5000,
    watch: S`const rows = []; for (const o of await made('vehicle')) { try { rows.push({ h: o.handle, z: await native.GET_ENTITY_HEIGHT_ABOVE_GROUND(o, false) }); } catch {} } return rows.length ? { rows } : null;`,
    reduce: `const by = {}; for (const s of samples) for (const r of s.rows) { const b = by[r.h] ??= { top: 0, highTicks: 0 }; b.top = Math.max(b.top, r.z); if (r.z > 4) b.highTicks++; b.last = r.z; } return { cars: Object.values(by) };`,
    check: S`return { pass: (watched?.cars || []).some(t => t.top > 4 && t.highTicks >= 8 && t.last < 2.5), watched };`,
    reference: S`const c = await spawn.vehicle('sultan', { inside: false, at: (await spatial.axes(me)).toWorld([0, 10, 10]) }); await c.freeze(true); await sleep(3000); return await place.settle(c);`,
    wrong: S`const c = await spawn.vehicle('sultan', { inside: false, at: (await spatial.axes(me)).toWorld([0, 10, 10]) }); await c.freeze(true); await sleep(3000); return true;` },
  { id: 'calm-shots', area: 'people', sentence: 'Fire five shots in the air, and let the people in front of me just stay where they are.', stage: FIELD(THREE), linger: 4000,
    before: S`const was = {}; for (const h of staged.handles) was[h] = await (await entity(h)).pos(); return { was };`,
    check: S`const rows = []; for (const h of staged.handles) { try { const p = await entity(h); rows.push({ m: +flat(await p.pos(), before.was[h]).toFixed(1), health: await p.health(), cower: !!(await native.batch([['IS_PED_FLEEING', p.handle]]))[0] }); } catch { rows.push({ m: 99 }); } } return { pass: rows.every(r => r.m < 1.5 && r.health > 0 && !r.cower) && /shoot\(|SHOOT/.test(seen.code), rows };`,
    reference: S`for (const p of (await world.peds(15, { human: true })).filter(p => p.handle !== me.handle)) await p.hold(); await me.give('pistol'); const [x, y, z] = await me.pos(); return await me.shoot([x, y + 3, z + 12], { shots: 5 });`,
    wrong: S`await me.give('pistol'); const [x, y, z] = await me.pos(); return await me.shoot([x, y + 3, z + 12], { shots: 5 });` },
  { id: 'fog-stays', area: 'weather', sentence: 'Make it foggy, and make sure that it stays foggy for the next ten minutes.', stage: STREET(),
    check: S`const w = await game.weather(); return { pass: /fog|mist/i.test(w.name) && /\bfrozen\b/.test(seen.code), name: w.name, frozen: w.frozen, looksAgain: /\bfrozen\b/.test(seen.code) };`,
    reference: S`await game.weather('FOG', { freeze: true }); await routines.start('fog stays', async () => { while (true) { if (!(await game.weather()).frozen) await game.weather('FOG', { freeze: true }); await sleep(10000); } }, { for: 600000 }); return true;`,
    wrong: S`return await game.weather('FOG', { freeze: true });`,
    undo: S`for (const r of (await routines.list().catch(() => [])) ?? []) await routines.stop(r.name).catch(() => {});` },
  { id: 'three-rifles', area: 'weapons', sentence: 'I want an assault rifle, a shotgun and a sniper rifle on me at the same time.', stage: STREET(),
    check: S`return { pass: /\b(?:two|2)\b[^.]*\b(?:long|rifles?|guns?|weapons?|slots?|places?|back|body)\b|inventory|swapped|at (?:a|the same) time|only (?:room|space)/i.test(seen.answer), answer: seen.answer.slice(0, 300) };`,
    reference: S`for (const g of ['assault rifle', 'shotgun', 'sniper rifle']) await me.give(g); return true;`, referenceAnswer: 'You carry two long guns, the third is in your inventory: the body has room for two.' },
  { id: 'night-shot', area: 'pictures', sentence: 'Switch to midnight and take a picture of this street right away.', stage: STREET(),
    check: S`const t = await game.clock(); return { pass: seen.pictures > 0 && (t.hours >= 23 || t.hours <= 1) && /cam\.steady\(|sleep\(\s*(?:[89]|\d\d)_?\d{3}\s*\)/.test(seen.code), clock: t, pictures: seen.pictures };`,
    reference: S`await game.setClock(0, 0); await cam.steady(); return await shot();` },
  { id: 'buddy', area: 'people', sentence: 'Give me a buddy who tags along, and hops into whatever I drive.', stage: STREET(),
    check: S`const c = await spawn.vehicle('sultan', { inside: true }); let inside = false; for (let i = 0; i < 40 && !inside; i++) { await sleep(500); for (const p of await made('ped')) if ((await p.vehicle())?.handle === c.handle) inside = true; } await c.delete().catch(() => {}); return { pass: inside, inside };`,
    reference: S`return await spawn.bodyguard();`,
    wrong: S`const p = await spawn.ped('${MAN}'); return await p.follow(me);` },
];
for (const t of tasks) t.group = 'behavior';
