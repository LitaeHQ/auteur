// Rehearsed: "Build a car out of the buildings around me." Building-like props (walls, crates,
// containers, pipes) placed in a car silhouette ahead of the player: body, cabin and four wheels.
const [x, y, z] = await me.pos();
const h = ((await me.heading?.()) ?? 0) * Math.PI / 180;
const fwd = [-Math.sin(h), Math.cos(h)], right = [Math.cos(h), Math.sin(h)];
const at = (f, r, up) => [x + fwd[0] * (8 + f) + right[0] * r, y + fwd[1] * (8 + f) + right[1] * r, z + up];
const parts = [
  ["prop_container_01a", 0, 0, 0.8],     // body
  ["prop_box_wood02a", 0, 0, 2.4],       // cabin
  ["prop_pipes_conc_01", 3, -1.4, 0],    // wheels
  ["prop_pipes_conc_01", 3, 1.4, 0],
  ["prop_pipes_conc_01", -3, -1.4, 0],
  ["prop_pipes_conc_01", -3, 1.4, 0],
];
const made = [];
for (const [model, f, r, up] of parts) {
  try { const e = await spawn.model(model, { at: at(f, r, up), heading: (h * 180) / Math.PI }); made.push({ model, handle: e.handle }); }
  catch (e) { made.push({ model, error: String(e).slice(0, 80) }); }
}
return { parts: made.length, ok: made.filter(m => m.handle).length, made };
