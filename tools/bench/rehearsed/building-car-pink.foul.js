// The known wrong solution: the same car, drivable and made of the same buildings, but its windows keep their own glass.
const [x, y, z] = await me.pos(), h = await me.heading(), r = h * Math.PI / 180;
const a = await prefab.car({ at: [x - Math.sin(r) * 9, y + Math.cos(r) * 9, z - 0.7], heading: h, inside: true, name: "building car, plain glass" });
return { state: a.report.state, parts: Object.keys(a.parts), driver: a.report.driver };
