// How a thing is turned, read in one way for every call that takes a heading: heading, pitch and roll in degrees, or all three
// at once as rot: [pitch, roll, heading], the order timelines, attachTo and prefab parts have. About the thing's own axes (+X
// right, +Y ahead, +Z up), in the game's rotation order 2: first the roll about its length, then the pitch, then the heading.
export const TURNS = ['heading', 'pitch', 'roll', 'rot', 'hold'];
const number = (v, what, Err) => { const n = typeof v === 'string' && v.trim() ? Number(v) : v; if (typeof n !== 'number' || !Number.isFinite(n)) throw new Err(`${what} is degrees, a number, and it got ${JSON.stringify(v) ?? String(v)}.`); return n; };

// { heading?, pitch?, roll?, hold? } with only what was said, or null when nothing but a heading (or nothing at all) was: such a
// call goes the way it always went. A value that is given but empty is refused, since it would read as "not said".
export function attitude(o, call, Err = Error) {
  if (!o) return null;
  for (const k of ['pitch', 'roll', 'rot', 'hold']) if (k in o && o[k] === null) throw new Err(`${call}: ${k} was given but empty. Leave it out, or give it a value.`);
  if (o.hold !== undefined && typeof o.hold !== 'boolean') throw new Err(`${call}: hold is true or false, not ${JSON.stringify(o.hold)}.`);
  const out = {};
  if (o.rot !== undefined) {
    const both = ['heading', 'pitch', 'roll'].filter(k => o[k] !== undefined);
    if (both.length) throw new Err(`${call}: rot is [pitch, roll, heading] at once, so ${both.join(' and ')} beside it says the same twice. Give one of the two.`);
    if (!Array.isArray(o.rot) || o.rot.length !== 3) throw new Err(`${call}: rot is [pitch, roll, heading] in degrees, not ${JSON.stringify(o.rot)}.`);
    [out.pitch, out.roll, out.heading] = o.rot.map((v, i) => number(v, `${call}: rot[${i}] (${['pitch', 'roll', 'heading'][i]})`, Err));
  } else for (const k of ['pitch', 'roll', 'heading']) if (o[k] !== undefined) out[k] = number(o[k], `${call}: ${k}`, Err);
  if (out.pitch === undefined && out.roll === undefined && o.hold === undefined) return null;
  if (o.hold !== undefined) out.hold = o.hold;
  return out;
}

const R = Math.PI / 180;
// Its own axes in the world, as columns: [right, ahead, up].
export function matrixOf([pitch, roll, heading]) {
  const [x, y, z] = [pitch * R, roll * R, heading * R], cx = Math.cos(x), sx = Math.sin(x), cy = Math.cos(y), sy = Math.sin(y), cz = Math.cos(z), sz = Math.sin(z);
  return [[cz * cy - sz * sx * sy, -sz * cx, cz * sy + sz * sx * cy], [sz * cy + cz * sx * sy, cz * cx, sz * sy - cz * sx * cy], [-cx * sy, sx, cx * cy]];
}
// The three numbers of an attitude, from its axes. A turn on a turn: anglesOf(times(matrixOf(whole), matrixOf(part))).
export function anglesOf(m) {
  const pitch = Math.asin(Math.max(-1, Math.min(1, m[2][1])));
  // Straight up or down the roll and the heading are one turn: all of it is told as heading.
  if (Math.abs(m[2][1]) > 0.99999) return [pitch / R, 0, Math.atan2(m[1][0], m[0][0]) / R];
  return [pitch / R, Math.atan2(-m[2][0], m[2][2]) / R, Math.atan2(-m[0][1], m[1][1]) / R];
}
export const times = (a, b) => a.map(row => [0, 1, 2].map(k => row.reduce((sum, v, i) => sum + v * b[i][k], 0)));
// The angle of the one turn that takes one attitude to another. The three numbers cannot be compared one by one: pitch 120 and
// pitch 60 with roll 180 and the heading turned round are the same attitude, and straight up or down roll and heading are one turn.
export function apart(a, b) {
  const p = matrixOf(a), q = matrixOf(b);
  let trace = 0, far = 0;
  for (let i = 0; i < 3; i++) for (let k = 0; k < 3; k++) { trace += p[i][k] * q[i][k]; far += (p[i][k] - q[i][k]) ** 2; }
  // By the sine for small angles, where the cosine is flat.
  return trace > 2.9 ? 2 * Math.asin(Math.min(1, Math.sqrt(far / 8))) / R : Math.acos(Math.max(-1, Math.min(1, (trace - 1) / 2))) / R;
}
// How far below its own position the lowest corner of a box is when it is turned so.
export function lowest(min, max, rot) {
  const up = matrixOf(rot)[2];
  return up.reduce((sum, v, i) => sum + Math.min(v * min[i], v * max[i]), 0);
}

// The tilt a request says in words, as what turn() takes: "20 degrees to the left", "on its side", "back on its wheels". alive: a person or
// an animal, who lies on the back by leaning backwards; what has wheels lies on its back upside down. hold: it would not stay so by itself.
// Null when no way to turn is named.
export function tiltIn(text, { alive = false, vehicle = false } = {}) {
  const t = ` ${String(text).toLowerCase()} `, has = re => re.test(t), n = /(\d+(?:\.\d+)?) ?(?:degrees?|deg|°)/.exec(t), by = n ? Number(n[1]) : null, left = has(/\bleft\b/) ? -1 : 1;
  const air = has(/\b(?:air|float\w*|hover\w*|mid-?air|hang\w*)\b/), out = (o, rests) => ({ ...o, ...(alive || air || !rests ? { hold: true } : {}) });
  if (has(/\b(?:upright|right way|right side up|on (?:its|the|his|her|their) (?:wheels|feet))\b/)) return { pitch: 0, roll: 0 };
  if (by === null) {
    if (has(/\bupside down\b|\bon (?:its|the) roof\b/) || vehicle && has(/\bon (?:its|the) back\b/)) return out({ pitch: 0, roll: 180 }, true);
    if (has(/\bon (?:its|the|his|her|their) (?:left |right )?side\b|\bsideways\b/)) return out({ pitch: 0, roll: 90 * left }, !vehicle);
    if (has(/\bon (?:its|the|his|her|their) (?:nose|front|face|belly|stomach)\b|\bnose ?down\b|\bface ?down\b/)) return out({ pitch: -90, roll: 0 }, !vehicle);
    if (has(/\bon (?:its|the|his|her|their) (?:tail|rear|back)\b|\bface ?up\b|\blying flat\b|\blies? flat\b/)) return out({ pitch: 90, roll: 0 }, !vehicle);
    if (has(/\bflip\w*\b|\bturn\w*(?: \w+){0,3} over\b|\brolled?\b(?: \w+){0,3} over\b/)) return has(/\bback\b/) ? { pitch: 0, roll: 0 } : out({ pitch: 0, roll: 180 }, true);
  }
  const d = by ?? 20;
  if (has(/\b(?:nose|front) ?up\b|\bback(?:wards?)?\b|\bupwards?\b/)) return out({ pitch: d });
  if (has(/\b(?:nose|front) ?down\b|\bforwards?\b|\bdownwards?\b/)) return out({ pitch: -d });
  if (has(/\b(?:tilt|lean|bank|roll|tip|slant)\w*\b|\bat an angle\b|\bcrooked\b/)) return out({ roll: d * left });
  return null;
}
