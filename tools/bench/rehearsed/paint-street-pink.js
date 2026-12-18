// Rehearsed: "Paint every car on this street pink." The street is the one the player stands on, followed as a
// line; cars in the lots beside it are left alone.
const cars = (await world.vehicles(150, { street: true })) || [];
const rows = [];
for (const c of cars) {
  try { await c.paint("#DB2C7B"); rows.push({ handle: c.handle, ok: true }); }
  catch (e) { rows.push({ handle: c.handle, error: String(e).slice(0, 80) }); }
}
return { cars: cars.length, painted: rows.filter(r => r.ok).length, failed: rows.filter(r => !r.ok).slice(0, 5) };
