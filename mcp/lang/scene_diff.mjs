// Two readings of a scene, compared: what of each person, car and thing is not as it was, within limits that are written
// here once and told in the answers. Nothing here asks the game; tools/tests/scene-diff.test.mjs holds it to made-up scenes.

// How far something may lie from where it was and still count as in place. Someone who stands shifts their weight, a car
// rocks on its springs; a thing at rest does neither.
export const LIMITS = Object.freeze({
  ped: { metres: 0.15, degrees: 6 }, vehicle: { metres: 0.06, degrees: 1.5 }, object: { metres: 0.02, degrees: 0.7 },
  frozen: { metres: 0.02, degrees: 0.7 }, health: 1, dirt: 0.03, doorAngle: 0.06, bodyHealth: 0.01, scale: 0.005, condition: 0.1, weathered: 0.35, clipSeconds: 0.25, clipPhase: 0.02, cameraMetres: 0.03, cameraDegrees: 0.3,
});

const close = (a, b, tol) => Math.abs((Number(a) || 0) - (Number(b) || 0)) <= tol;
const list = v => [...(v ?? [])].sort();
export const same = (a, b) => canon(a) === canon(b);
// The same text for the same content: the keys in order, numbers to six figures, what is undefined left out.
export function canon(v) {
  if (v === undefined || v === null) return 'null';
  if (typeof v === 'number') return Number.isFinite(v) ? String(Number(v.toPrecision(6))) : 'null';
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`;
  if (typeof v === 'object') return `{${Object.keys(v).sort().filter(k => v[k] !== undefined).map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',')}}`;
  return JSON.stringify(v);
}

// The angle between two rotations of the game's order 2 (about X, then Y, then Z), in degrees. Not the difference of the
// three numbers: near a pitch of 90 degrees very different numbers are one and the same rotation.
function matrix([rx, ry, rz]) {
  const [a, b, c] = [rx, ry, rz].map(d => d * Math.PI / 180), S = Math.sin, C = Math.cos;
  return [
    [C(c) * C(b) - S(c) * S(a) * S(b), -S(c) * C(a), C(c) * S(b) + S(c) * S(a) * C(b)],
    [S(c) * C(b) + C(c) * S(a) * S(b), C(c) * C(a), S(c) * S(b) - C(c) * S(a) * C(b)],
    [-C(a) * S(b), S(a), C(a) * C(b)],
  ];
}
export function turnBetween(p, q) {
  const A = matrix(p), B = matrix(q);
  let trace = 0;
  for (let i = 0; i < 3; i++) for (let k = 0; k < 3; k++) trace += A[i][k] * B[i][k];
  return Math.acos(Math.min(1, Math.max(-1, (trace - 1) / 2))) * 180 / Math.PI;
}
export const metres = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
const headingOff = (a, b) => Math.abs(((a - b + 540) % 360 + 360) % 360 - 180);

// ---- requests: what a client asked for, as the addon noted it ----
// An entity in a request is its handle, or in a native call two cells after each other. `map`: old handle -> new handle.
export function remap(value, map) {
  const cells = new Map([...map].map(([from, to]) => [from.toLowerCase(), to]));
  const walk = v => {
    if (typeof v === 'string') return cells.get(v.toLowerCase()) ?? v;
    if (Array.isArray(v)) {
      const out = [];
      for (let i = 0; i < v.length; i++) {
        const pair = typeof v[i] === 'string' && typeof v[i + 1] === 'string' ? cells.get(`${v[i]}:${v[i + 1]}`.toLowerCase()) : undefined;
        if (pair) { out.push(...pair.split(':')); i++; } else out.push(walk(v[i]));
      }
      return out;
    }
    return v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)])) : v;
  };
  return walk(value);
}
// Every handle a request names, as "0x..:0x..".
export function handlesIn(value, found = new Set()) {
  if (typeof value === 'string') { if (/^0x[0-9a-f]+:0x[0-9a-f]+$/i.test(value)) found.add(value.toLowerCase()); }
  else if (Array.isArray(value)) value.forEach(v => handlesIn(v, found));
  else if (value && typeof value === 'object') Object.values(value).forEach(v => handlesIn(v, found));
  return found;
}

// What a note is about. action: what someone does, of which the last counts. facet: read from the game itself, so the note
// is not needed. setting: has no getter, so the note is all there is. nameOf: native id -> name.
const READ_BACK = /(COORDS|_ROTATION|QUATERNION|_HEADING|VELOCITY|FORWARD_SPEED|SET_ENTITY_HEALTH|INTO_VEHICLE|FREEZE_ENTITY|ENTITY_VISIBLE|ENTITY_ALPHA|ENTITY_COLLISION|INVINCIBLE|CAN_BE_DAMAGED|DOORS?_(OPEN|SHUT|LOCKED|CONTROL|BROKEN)|DOORS_(SHUT|LOCKED)|TYRE_(BURST|FIXED)|ENGINE_(ON|HEALTH)|BODY_HEALTH|TANK_HEALTH|VEHICLE_FIXED|_WINDOW|ON_GROUND_PROPERLY|TINT_INDEX|RELATIONSHIP_GROUP_HASH|CURRENT_PED_WEAPON|_DRUNKNESS|_WETNESS|_SWEAT|DAMAGE_PACK|LOCO_INJURED|INTERIORLIGHT|INDICATOR_LIGHTS|VEHICLE_LIGHTS|SIREN|ALARM|MISSION_ENTITY|NO_LONGER_NEEDED|ANIM_CURRENT_TIME|PLAY_FACIAL|MOTION_TYPE|LOCO_MOTION|FACIAL_MOOD|BLOCKING_OF_NON_TEMPORARY)/;
const TASKS = /^_?(TASK_|CLEAR_PED_TASKS|CLEAR_PED_SECONDARY)/, SETS = /^_?(SET_|DISABLE_|ENABLE_|RESET_|APPLY_|ACTIVATE_|OVERRIDE_|CLEAR_)/;
const ACT_OPS = new Set(['anim.play', 'ped.scenario', 'scenario.use', 'ped.drive', 'ped.fly', 'ped.stop']);
const FACET_OPS = new Set(['entity.freeze', 'entity.attach', 'entity.detach', 'outfit', 'item', 'ammo', 'ped.giveWeapon', 'face.mood', 'vehicle.lamp', 'vehicle.dirt', 'vehicle.plate', 'vehicle.paint', 'vehicle.fit', 'vehicle.removePart', 'vehicle.applyPreset',
  'vehicle.restore', 'vehicle.customs', 'paint.exact', 'garage.fit', 'garage.applyPreset', 'garage.restore', 'garage.dirt', 'handling.set', 'handling.reset', 'looks.apply', 'looks.copy', 'metaped.equip', 'metaped.remove', 'metaped.strip', 'metaped.restore', 'metaped.batch',
  // The threads of clothes: entity.color tells its whole call instead.
  'woven.colour', 'spawn.create', 'face.play', 'ped.ammo', 'bounds.set']);
const TASK_OF = { 'anim.play': r => (r.action ?? 'play') === 'play' };
export function aboutNote(req, nameOf) {
  if (req.op === 'call') {
    const name = nameOf(req.id) ?? '';
    if (TASKS.test(name)) return 'action';
    return !SETS.test(name) || READ_BACK.test(name) ? 'facet' : 'setting';
  }
  if (ACT_OPS.has(req.op)) return !TASK_OF[req.op] || TASK_OF[req.op](req) ? 'action' : req.action === 'stop' ? 'action' : 'facet';
  if (/^(materials\.|setMaterial$|entity\.(appearance|color)$|pose\.)/.test(req.op)) return 'look';
  return FACET_OPS.has(req.op) || /^(entity|garage)\.(inspect|find)/.test(req.op) ? 'facet' : 'setting';
}
// The last thing somebody was told to do: { req, agoMs }, or null when they were told nothing or to stop.
export function lastAction(notes, nameOf) {
  const all = (notes ?? []).filter(n => aboutNote(n.req, nameOf) === 'action');
  const last = all[all.length - 1];
  if (!last || last.req.op === 'ped.stop' || last.req.action === 'stop' || (last.req.op === 'call' && /CLEAR_PED/.test(nameOf(last.req.id) ?? ''))) return null;
  return { req: last.req, agoMs: last.agoMs };
}
// Of the notes, those of one sort, as requests in their order. What restores a look ends what stood before it.
export function requests(notes, sort, nameOf) {
  let out = [];
  for (const n of notes ?? []) {
    if (aboutNote(n.req, nameOf) !== sort) continue;
    if (sort === 'look' && /^(materials\.restore|pose\.clear)$/.test(n.req.op)) { const area = n.req.op.split('.')[0]; if (n.req.shader === undefined && n.req.bone === undefined && n.req.param === undefined) out = out.filter(r => !(r.op.startsWith(area) || (area === 'materials' && /^(setMaterial|entity\.color)$/.test(r.op)))); else out.push(n.req); continue; }
    out.push(n.req);
  }
  return out;
}

// The same thing to do, whatever moment of it a repeat began at.
const asked = ({ phase, durationMs, blendIn, readback, ...rest }) => rest;

// What was asked for the look of something, in two parts that are put back apart: its pose, and its surface. How big it is,
// how clear and whether it shows is read from the game, so a request about only those counts for nothing here.
const READ_ALREADY = new Set(['scale', 'alpha', 'resetAlpha', 'visible', 'collision', 'frozen', 'tint', 'noted', 'readback']);
export function lookOf(reqs) {
  const pose = [], surface = [];
  for (const r of reqs ?? []) {
    if (r.op.startsWith('pose.')) { pose.push(r); continue; }
    const rest = Object.fromEntries(Object.entries(r).filter(([k]) => r.op !== 'entity.appearance' || !READ_ALREADY.has(k)));
    if (r.op !== 'entity.appearance' || Object.keys(rest).some(k => k !== 'op' && k !== 'entity')) surface.push(rest);
  }
  return { pose, surface };
}
const sameSet = (a, b) => same(list((a ?? []).map(canon)), list((b ?? []).map(canon)));

// ---- one entity against its record ----
// want: the record that was kept; now: what is there. Gives { facet: why } for each that is not the same. Only what both
// readings have is compared: what could not be read is no difference (the answer of scene.keep says what could not).
// settled: something was just put back, and a moment has passed: who walks or plays a clip has gone on since.
export function differences(want, now, { settled = false } = {}) {
  const out = {}, both = k => want[k] !== undefined && want[k] !== null && now[k] !== undefined && now[k] !== null;
  const say = (k, why) => { out[k] = why; };
  if (both('dead') && want.dead !== now.dead) say('life', now.dead ? 'is dead' : 'is alive again');
  if (both('health') && !want.dead && !now.dead && !close(want.health, now.health, LIMITS.health)) say('health', `health ${now.health}, was ${want.health}`);

  // Who sits or hangs somewhere is carried by it: their own place says nothing.
  const seatOf = r => (r.seat ? `${r.seat.vehicle}#${r.seat.seat}` : ''), tied = r => r.attached?.to ?? '';
  if (want.kind === 'ped' && want.seat !== undefined && now.seat !== undefined && seatOf(want) !== seatOf(now)) say('seat', now.seat ? (want.seat ? 'sits elsewhere' : 'sits in a vehicle') : 'no longer in the seat');
  if (want.attached !== undefined && now.attached !== undefined && tied(want) !== tied(now)) say('attached', now.attached ? (want.attached ? 'hangs on something else' : 'hangs on something') : 'no longer fixed to it');
  else if (want.attached?.how && now.attached?.how && !same(want.attached.how, now.attached.how)) say('attached', 'hangs there differently');
  if (!want.seat && !want.attached && both('pos')) {
    const lim = want.frozen ? LIMITS.frozen : LIMITS[want.kind] ?? LIMITS.object, off = metres(want.pos, now.pos);
    const turn = want.kind === 'ped' && !want.frozen ? headingOff(want.rot?.[2] ?? 0, now.rot?.[2] ?? 0) : want.rot && now.rot ? turnBetween(want.rot, now.rot) : 0;
    // Somebody under way, or a car that drives, is somewhere else at every look.
    const under = Math.hypot(...(want.vel ?? [0, 0, 0])) > 0.3;
    if (settled && under ? off > 3 + 3 * Math.hypot(...want.vel) : off > lim.metres || turn > lim.degrees || (under && !settled) || out.seat || out.attached) say('place', off > lim.metres ? `${round(off)} m away` : turn > lim.degrees ? `turned ${round(turn)} degrees` : 'was under way');
  }
  for (const [k, why] of [['frozen', 'held in place'], ['visible', 'visible'], ['solid', 'solid'], ['damageable', 'can be hurt'], ['engine', 'engine running'], ['locked', 'locked'], ['siren', 'siren on'], ['alarm', 'alarm on'], ['cuffed', 'cuffed'], ['deaf', 'let alone by what goes on around'], ])
    if (both(k) && !!want[k] !== !!now[k]) say(k, `${why}: ${!!now[k]}, was ${!!want[k]}`);
  if (both('alpha') && !close(want.alpha, now.alpha, 1)) say('alpha', `transparency ${now.alpha}, was ${want.alpha}`);
  if (both('tint') && want.tint !== now.tint) say('tint', `tint ${now.tint}, was ${want.tint}`);
  if (both('scale') && want.scale.some((v, i) => !close(v, now.scale[i], LIMITS.scale * Math.max(1, v)))) say('scale', `size ${now.scale[0]}, was ${want.scale[0]}`);
  if (want.look !== undefined && now.look !== undefined) {
    const a = lookOf(want.look), b = lookOf(now.look);
    if (!sameSet(a.surface, b.surface) || !same(want.materials ?? [], now.materials ?? [])) say('surface', 'colours or materials');
    if (!sameSet(a.pose, b.pose)) say('pose', 'the pose of bones');
  }
  // Only what stood then and stands no more: what was set since has no value to go back to, and is told apart.
  const lost = (want.sets ?? []).filter(r => !(now.sets ?? []).some(x => same(x, r)));
  if (lost.length) say('sets', `${lost.length} setting(s) sent before`);
  if (want.settings !== undefined && now.settings !== undefined) {
    const keys = Object.keys(want.settings).filter(k => now.settings[k] !== undefined && !(typeof want.settings[k] === 'number' ? close(want.settings[k], now.settings[k], 0.01) : same(want.settings[k], now.settings[k])));
    if (keys.length) say('settings', keys.join(', '));
  }

  if (both('worn') && !same(list(want.worn), list(now.worn))) {
    const off = want.worn.filter(x => !now.worn.includes(x)).length, on = now.worn.filter(x => !want.worn.includes(x)).length;
    say('worn', `${off} piece(s) off, ${on} piece(s) more`);
  }
  if (both('condition')) {
    // Rain wets and heat makes sweat by itself: after it was put back it has gone on.
    const c = ['drunk', 'wet', 'sweat', 'limp'].filter(k => !close(want.condition[k], now.condition[k], settled && /wet|sweat/.test(k) ? LIMITS.weathered : LIMITS.condition)), m = !same(list(want.condition.marks), list(now.condition.marks));
    if (c.length || m) say('condition', [...c.map(k => `${k} ${now.condition[k]}, was ${want.condition[k]}`), ...(m ? ['marks'] : [])].join(', '));
  }
  if (both('upset') && now.upset && !want.upset) say('upset', 'flees, cowers or fights');
  for (const k of ['walk', 'mood', 'side']) if (both(k) && want[k] !== now[k]) say(k, `${now[k]}, was ${want[k]}`);
  if (both('weapons') && !same(want.weapons, now.weapons)) {
    const told = r => new Map(r.weapons.map(x => [x.weapon, `${x.rounds}/${x.total}`])), a = told(want), b = told(now);
    say('weapons', [...new Set([...a.keys(), ...b.keys()])].filter(x => a.get(x) !== b.get(x)).slice(0, 4).map(x => `${x}: ${b.get(x) ?? 'none'}, was ${a.get(x) ?? 'none'}`).join('; '));
  }
  if (want.inHand !== undefined && now.inHand !== undefined && (want.inHand ?? '') !== (now.inHand ?? '')) say('inHand', 'another thing in hand');
  if (want.action !== undefined && now.action !== undefined) {
    // What was over by then is nothing to go on with.
    const going = x => (x && x.going !== false ? x : null), a = going(want.action), b = going(now.action);
    if (!a !== !b) say('action', a ? 'no longer does what they did' : 'does something');
    else if (a && !same(asked(a.req), asked(b.req))) say('action', 'does something else');
    else if (a && a.phase !== undefined && b.phase !== undefined && a.going && !settled) { const d = Math.abs(a.phase - b.phase), p = Math.min(d, 1 - d); if (p > LIMITS.clipPhase) say('action', 'at another moment of the clip'); }
  }

  if (both('damage')) {
    const a = want.damage, b = now.damage, bits = [];
    if (!same(a.tyres, b.tyres)) bits.push('tyres');
    if (!same(a.brokenDoors, b.brokenDoors)) bits.push('broken doors');
    for (const k of ['body', 'engine', 'tank']) if (!close(a[k], b[k], LIMITS.bodyHealth)) bits.push(`${k} ${b[k]}, was ${a[k]}`);
    if (b.visible && !a.visible) bits.push('dents');
    if (a.burning !== b.burning) bits.push('fire');
    if (bits.length) say('damage', bits.join(', '));
    // Nothing in the game makes a certain dent: it is told, and not tried.
    if (a.visible && !b.visible) say('dents', 'its dents are gone');
  }
  if (both('windows') && !same(want.windows, now.windows)) say('windows', 'windows');
  if (both('doors') && want.doors.some((v, i) => !close(v, now.doors[i], LIMITS.doorAngle))) say('doors', 'doors');
  if (both('lights') && !same(want.lights, now.lights)) say('lights', 'lights');
  if (both('dirt') && !close(want.dirt, now.dirt, LIMITS.dirt)) say('dirt', `dirt ${round(now.dirt)}, was ${round(want.dirt)}`);
  if (both('garage')) {
    const slots = Object.keys({ ...want.garage.slots, ...now.garage.slots }).filter(k => !same(want.garage.slots?.[k], now.garage.slots?.[k]));
    if (slots.length || !same(want.garage.exact, now.garage.exact)) say('garage', slots.length ? `paint or parts: ${slots.slice(0, 6).join(', ')}` : 'paint');
  }
  if (both('handling')) {
    const keys = Object.keys(want.handling).filter(k => typeof want.handling[k] === 'number' && !close(want.handling[k], now.handling[k], 1e-3 * Math.max(1, Math.abs(want.handling[k]))));
    if (keys.length) say('handling', keys.join(', '));
  }
  return out;
}
const round = v => Math.round(v * 100) / 100;

// The world around: clock, weather, police, picture.
export function worldDifferences(want, now, { settled = false } = {}) {
  const out = {};
  const minutes = c => c.hours * 60 + c.minutes, d = Math.abs(minutes(want.clock) - minutes(now.clock));
  // A minute of the game is two seconds: since it was set, the clock has run on.
  if (Math.min(d, 1440 - d) > (settled ? 3 : 1)) out.clock = `${now.clock.hours}:${String(now.clock.minutes).padStart(2, '0')}, was ${want.clock.hours}:${String(want.clock.minutes).padStart(2, '0')}`;
  if (want.weather.hash !== now.weather.hash || !!want.weather.frozen !== !!now.weather.frozen) out.weather = `${now.weather.name}${now.weather.frozen ? ' (held)' : ''}, was ${want.weather.name}${want.weather.frozen ? ' (held)' : ''}`;
  if (want.wanted !== now.wanted) out.wanted = `${now.wanted} stars, was ${want.wanted}`;
  if (!close(want.timeScale, now.timeScale, 0.01)) out.timeScale = `time runs at ${now.timeScale}, was ${want.timeScale}`;
  const cam = c => (c?.active ? c : null), a = cam(want.camera), b = cam(now.camera);
  if (!a !== !b) out.camera = b ? 'a camera of a script shows' : 'no camera of a script';
  else if (a && !a.moving && (metres(a.pos, b.pos) > LIMITS.cameraMetres || turnBetween(a.rot, b.rot) > LIMITS.cameraDegrees || !close(a.fov, b.fov, 0.2))) out.camera = `${round(metres(a.pos, b.pos))} m, ${round(turnBetween(a.rot, b.rot))} degrees, ${round(b.fov - a.fov)} of zoom off`;
  if (!same(want.picture, now.picture)) out.picture = 'the look of the picture';
  const jobs = r => Object.fromEntries((r.jobs ?? []).map(j => [j.name, { steps: j.steps, every: j.every, when: j.when, while: j.while, conds: j.conds, on_stop: j.on_stop }]));
  const ja = jobs(want), jb = jobs(now), names = Object.keys({ ...ja, ...jb }).filter(n => !same(ja[n], jb[n]));
  if (names.length) out.jobs = names.join(', ');
  const fx = r => list((r.effects ?? []).map(e => canon(e.req)));
  if (!same(fx(want), fx(now))) out.effects = `${now.effects?.length ?? 0} going, was ${want.effects?.length ?? 0}`;
  const line = t => { if (!t) return null; const { script, ...r } = t.req; return r; };
  if (!same(line(want.timeline), line(now.timeline))) out.timeline = want.timeline ? 'the timeline is over or another one' : 'a timeline runs';
  if (want.state !== undefined && !same(want.state, now.state)) out.state = Object.keys({ ...want.state, ...now.state }).filter(k => !same(want.state[k], now.state[k])).join(', ');
  return out;
}
