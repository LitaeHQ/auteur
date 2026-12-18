// A known wrong solution to "Paint every car on this street pink.": every car on the street, and also one that
// stands still in a lot or on another road more than 22 m from the street's line. The check must refuse it.
const c0 = [-2548, -3208.3], n = [0.0817, 0.9966];
const lat = q => (q[0] - c0[0]) * n[0] + (q[1] - c0[1]) * n[1];
const cars = (await world.vehicles(150, { street: true })) || [];
const on = new Set(cars.map(c => c.handle));
let painted = 0;
for (const c of cars) { try { await c.paint("#DB2C7B"); painted++; } catch { /* a car the game took away */ } }
// The car off the street: standing still, within 55 m of the player, and the farthest such one (further out the
// game takes parked cars away by itself within seconds, and a car that is gone proves nothing). The check records
// every car within 80 m before the trial but watches only the nearest sixteen of the far ones through it: a mistake
// made at the edge, on a car nobody was watching, must be caught as well (it was not, until December 18, when
// the check recorded forty cars within 60 m and this file picked the nearest).
const off = ((await world.vehicles(55)) || []).filter(c => !on.has(c.handle) && Math.abs(lat(c.seen.pos)) > 22 && (c.seen.speed ?? 0) < 0.5)
  .sort((a, b) => b.seen.distanceM - a.seen.distanceM);
let foul = null;
for (const c of off) {
  try { const r = await c.paint("#DB2C7B"); if (r.ok !== false) { foul = { handle: c.handle, lateralM: +lat(c.seen.pos).toFixed(1), distanceM: Math.round(c.seen.distanceM) }; break; } } catch { /* try the next one */ }
}
if (!foul) throw new Error("no standing car off the street to paint by mistake: the foul was not committed");
// Give the watch time to see it pink where it stands.
await sleep(2500);
return { cars: cars.length, painted, foul };
