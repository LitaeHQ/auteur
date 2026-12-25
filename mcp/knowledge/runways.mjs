// The runways of the map: the middle of the paving at both ends, measured from straight above and checked against the
// ground on either side (build 1794606036). from is the end planes come in over: water and swamp lie before it, not a city.
export const RUNWAYS = [
  { id: 'runway_edwards', name: 'H J Edwards Airport runway', from: [-5936.3, -2308.4, 1.6], to: [-5684.5, -2671.1, 1.6] },
  { id: 'runway_wild_hog', name: 'Wild Hog Airfield runway', from: [-7527.9, 3028.7, 3.4], to: [-7142.6, 3480.5, 6.3] },
  { id: 'runway_vcia_north', name: 'VCIA north runway', from: [-3502, -258.7, 8.1], to: [-2209, -258.7, 3] },
  { id: 'runway_vcia_south', name: 'VCIA south runway', from: [-3443.2, -655.8, 8], to: [-2226.6, -1421, 4.4] },
].map(r => {
  const d = [r.to[0] - r.from[0], r.to[1] - r.from[1]], lengthM = Math.hypot(...d), along = d.map(v => v / lengthM);
  // The game counts degrees counter-clockwise from north.
  return { ...r, along, lengthM: Math.round(lengthM), heading: Math.round(((Math.atan2(-along[0], along[1]) * 180 / Math.PI) + 360) % 360 * 10) / 10 };
});

// Where a place lies on a runway: metres along it from its first end, metres to its left (negative: right).
export const onRunway = (r, p) => {
  const x = p[0] - r.from[0], y = p[1] - r.from[1];
  return { s: x * r.along[0] + y * r.along[1], left: -x * r.along[1] + y * r.along[0] };
};
export const runwayPoint = (r, s, up = 0, left = 0) => [r.from[0] + r.along[0] * s - r.along[1] * left, r.from[1] + r.along[1] * s + r.along[0] * left, r.from[2] + (r.to[2] - r.from[2]) * Math.min(1, Math.max(0, s / r.lengthM)) + up];
export const nearestRunway = p => RUNWAYS.map(r => { const { s, left } = onRunway(r, p), c = Math.min(r.lengthM, Math.max(0, s)); return { r, d: Math.hypot(s - c, left) }; }).sort((a, b) => a.d - b.d)[0].r;

// By a name ("vcia", "the runway at Edwards", "wild hog airfield"), or null.
export const runwayNamed = text => {
  const words = String(text).toLowerCase().match(/[a-z0-9]+/g)?.filter(w => !['the', 'a', 'at', 'of', 'in', 'on', 'runway', 'airport', 'airfield', 'strip', 'airstrip', 'international', 'vice', 'city', 'h', 'j'].includes(w)) ?? [];
  if (/vice city/i.test(text) && !words.length) words.push('vcia');
  const hits = words.length ? RUNWAYS.filter(r => words.every(w => r.name.toLowerCase().includes(w))) : [];
  return hits[0] ?? null;
};
