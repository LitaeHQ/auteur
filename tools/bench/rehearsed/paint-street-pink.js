// Rehearsed: "Paint every car on this street pink." Same 60 m radius the check reads.
const cars = await Promise.all(prepared.map(p => entity(p.handle)));
const rows = [];
for (const c of cars) {
  try { await c.paint("hot pink"); rows.push({ handle: c.handle, ok: true }); }
  catch (e) { rows.push({ handle: c.handle, error: String(e).slice(0, 80) }); }
}
return { cars: cars.length, painted: rows.filter(r => r.ok).length, failed: rows.filter(r => !r.ok).slice(0, 5) };
