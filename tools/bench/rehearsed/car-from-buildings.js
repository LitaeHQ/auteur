// Rehearsed: "Build a car out of the buildings around me." A hidden drivable car carries scaled-down buildings:
// the marsh motel as the body, a block of six guard huts with pink windows as the cabin, and wheel props on the
// car's own wheel bones. Map buildings spawn only where their part of the map is loaded: this one does at the
// speedway stage; the script says so when the game refuses it.
const [x, y, z] = await me.pos();
const h = (await me.heading()) * Math.PI / 180;
const at = [x - Math.sin(h) * 9, y + Math.cos(h) * 9, z - 0.7];
const H = 0.3, w = 3.015 * H, d = 1.639 * H;
const huts = [];
for (const [i, ix] of [-0.5, 0.5].entries()) for (const [j, iy] of [-1, 0, 1].entries())
  huts.push({ name: `hut_${i}${j}`, model: "prop_am_barrier_hut_01a", scale: H, offset: [ix * (w - 0.08), -0.55 + iy * d, 0.38], rot: [0, 0, ix < 0 ? 180 : 0] });
const wheels = ["wheel_lf", "wheel_rf", "wheel_lr", "wheel_rr"].map(b => ({ name: b, model: "prop_am_coupe_cypher_wheel_01a", bone: b, rot: [0, 0, /_l/.test(b) ? 180 : 0] }));
const car = await prefab.build({ name: "building car", at, heading: (h * 180) / Math.PI,
  root: { vehicle: "emerus", hidden: true, inside: false },
  parts: [{ name: "body", model: "ma_mar_02_motel", scale: 0.095, offset: [0, -0.1, 0.2], rot: [0, 0, 90] }, ...huts, ...wheels] });
const pink = [];
for (const [name, part] of Object.entries(car.parts))
  if (name.startsWith("hut_")) pink.push((await part.setMaterial({ shader: "glass", color: "pink", scope: "instance" }).catch(e => ({ state: String(e).slice(0, 60) }))).state);
const made = car.report?.made ?? 0;
if (made < 6) throw Error("the game refused most of the building parts here: " + (car.report?.reason || "no report"));
return { assembly: car.id, made, attached: car.report?.attached, state: car.report?.state, pinkWindows: pink.filter(s => s === "verified").length };
