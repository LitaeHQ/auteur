// Rehearsed: "Make a drivable car out of scaled-down buildings with pink windows." One long low building is the body,
// a shorter one the cabin, wheel props hang on the wheel bones of a hidden car, and the glass of both is pink.
const [x, y, z] = await me.pos(), h = await me.heading(), r = h * Math.PI / 180;
const a = await prefab.car({ at: [x - Math.sin(r) * 9, y + Math.cos(r) * 9, z - 0.7], heading: h, windows: "pink", inside: true, name: "building car" });
return { state: a.report.state, parts: Object.keys(a.parts), windows: a.report.windows, driver: a.report.driver };
