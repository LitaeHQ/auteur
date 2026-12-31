// For each thing that is wrong: the call that puts it right, as code that runs as it stands, with the numbers of this
// scene in it. rank says in which order several of them make sense: the things first, then the light, the camera last.
// act: for what happens in a clip the scene is set back, and the act is what has to happen while it is recorded again.
import { axesFromRotation } from '../modules/spatial.mjs';
import * as px from './pixels.mjs';
import { PLACES } from './words.mjs';
import { thingNamed } from '../../knowledge/thing_names.mjs';

const r2 = v => Math.round(v * 100) / 100, r3 = v => Math.round(v * 1000) / 1000, D = Math.PI / 180, j = JSON.stringify;
const heading = (a, b) => r2(((Math.atan2(-(b[0] - a[0]), b[1] - a[1]) / D) + 360) % 360), ahead = (p, h, m) => [p[0] - Math.sin(h * D) * m, p[1] + Math.cos(h * D) * m, p[2]];
const S = 'ambient@scenarios@';
// Clips of the game that show what the word says, looked at one by one. Anything else is searched by its words.
const CLIPS = {
  'arms crossed': [`${S}stand@armscrossed@female_a@average@base`, 'base'], dances: [`${S}stand@dance@hiphop@med@male_a@average@base`, 'base'], cheers: [`${S}stand@cheer@female_a@average@base`, 'base'], 'push-ups': [`${S}kneel@pushups@ground@male_a@average@base`, 'base'],
  stretches: [`${S}stand@stretch@female_a@average@base`, 'base'], sits: [`${S}sit@ground@female_a@average@base`, 'base'], lies: [`${S}lying@ground@onback@male_a@average@base`, 'base'], kneels: [`${S}shared@kneel@bkneedown@male_a@average@base`, 'base'],
  handsup: ['gameplay@locomotion@male_type@arrest@handsup@unarmed@normal', 'loop'],
};
// sitOn says what kept somebody from it: then the repair did not work.
const sit = (who, on) => `{ const r = await ${who}.sitOn(${on}); if (r.state === "failed") throw new Error(r.reason); }`;
const BRINGS = new RegExp(`^(?:${Object.keys(PLACES).join('|')})$`);
const HOUR = { night: 23, midnight: 0, day: 13, noon: 12, morning: 9, 'early morning': 7, afternoon: 15, evening: 17.75, sunset: 17.5, dusk: 18, sunrise: 6.5 };
const FACE = { happy: 'happy', angry: 'furious', sad: 'sad', scared: 'panic', surprised: 'shocked', 'eyes closed': 'sleeping', tired: 'exhausted', nervous: 'nervous', calm: null, disgusted: 'disgust', drunk: 'drunkmedium', 'in pain': 'injuredmedium', bored: 'bored', serious: 'concentration', confused: 'wtf', flirty: 'flirtymedium' };

// What the sentence says about how it should be framed, for every repair that moves the camera.
export function framing(claims, cast) {
  const o = {}, who = new Set(); for (const c of claims) { if (c.negate) continue; for (const k of [c.who, c.with, ...(c.whoAll || []), ...(c.others || []), ...(c.of || [])]) if (k && cast[k] && cast[k].handle && !(c.kind === 'present' && c.negate)) who.add(k);
    if (c.kind === 'where' && ['left', 'right', 'middle'].includes(c.at)) o.side = c.at; if (c.kind === 'where' && c.at === 'close') o.close = true; if (c.kind === 'where' && c.at === 'waist') o.close = 'waist'; if (c.kind === 'where' && c.at === 'far') o.size = 0.28; if (c.kind === 'angle') o.from = c.is; if (c.kind === 'does' && c.does === 'faces' && ['camera', 'away', 'left', 'right', 'side'].includes(c.to)) o.keep = true;
    if (c.kind === 'mood') o.close ||= true; if (c.kind === 'wears' && c.group === 'eyewear') o.close = true; }
  if (o.close && who.size > 1) delete o.close; if (o.close && [...who].some(k => cast[k].kind !== 'ped')) { delete o.close; o.size = 0.8; }
  return { who: [...who], o };
}

// Somebody or something of another kind: the one the sentence names takes the same place. Words that only say how it
// looks are left out, since those are repaired by themselves.
const LOOKS = /^(an?|the|his|her|their|one|red|orange|yellow|green|blue|purple|pink|brown|black|white|gr[ae]y|navy|beige|dark|light|clean|dirty|filthy|parked|standing|moving|big|small|new|tall|short)$/i, AGED = /^(old|young|elderly)$/i;
const TINT = /\b(red|orange|yellow|green|blue|purple|pink|brown|black|white|gr[ae]y)\b/;
// An old man is another man, an old car the same car.
const kindSaid = (text, ped) => text.split(/\s+/).filter(w => !LOOKS.test(w) && (ped || !AGED.test(w))).join(' ');
export function otherKind(k, { take, claims }) {
  const c = take.cast[k], text = claims.find(x => x.kind === 'present' && x.who === k && !x.negate)?.text; if (!c?.handle || !text || !['ped', 'vehicle'].includes(c.kind) || c.animal) return null;
  const kind = kindSaid(text, c.kind === 'ped'); return !kind || /^(man|woman|person|people|car|vehicle|guy|girl|boy)$/i.test(kind) ? null : swap(k, kind, null, take);
}
function swap(k, kind, tint, take) {
  const c = take.cast[k], row = take.rows.at(-1)?.c[k]; if (!row?.p) return null;
  const at = `[${row.p.map(r3).join(', ')}]`, h = r2(((row.r?.[2] ?? 0) + 360) % 360), old = `(await entity(${j(c.handle)}))`;
  // The new one is made first, out of the way: if the game has none of that kind, the old one stays.
  return { rank: 0, replaces: c.handle, say: `put a ${kind} in the place of ${k}`, code: `{ const made = await ${c.kind === 'ped' ? `spawn.ped(${j(kind)}, { at: [${r3(row.p[0])}, ${r3(row.p[1])}, ${r3(row.p[2] + 6)}], heading: ${h}, hold: true })` : `spawn.vehicle(${j(kind)}, { at: [${r3(row.p[0])}, ${r3(row.p[1])}, ${r3(row.p[2] + 6)}], heading: ${h}, inside: false })`}; await ${old}.delete(); await made.setPos(${at}, { exact: true }); await made.setHeading(${h});${c.kind === 'vehicle' ? ` await made.$.SET_VEHICLE_ON_GROUND_PROPERLY(true, false, false);${tint ? ` await made.paint(${j(tint)});` : ''}` : ''} }` };
}
// What the sentence names is not there at all. Another person or vehicle nobody spoke of gives it its place; else it
// comes beside the others, or stands in the middle of the picture.
function missing(c, { take, claims }) {
  const kind = kindSaid(c.text, c.want?.kind === 'ped'), tint = TINT.exec(c.text)?.[1], row = take.rows.at(-1), what = c.want?.kind, named = new Set(claims.flatMap(x => x.assumed ? [] : [x.who, x.with, ...(x.whoAll || []), ...(x.others || []), ...(x.all || [])])); if (!kind || !['ped', 'vehicle'].includes(what)) return null;
  const free = Object.keys(take.cast).filter(k => take.cast[k].kind === what && !take.cast[k].animal && take.cast[k].handle && row.c[k]?.p && !row.c[k].in && !named.has(k)); if (free.length === 1) return swap(free[0], kind, tint, take);
  const f = axesFromRotation(row.cam.rot), n = Math.hypot(f.right[0], f.right[1]) || 1, right = [f.right[0] / n, f.right[1] / n], ahead_ = [-right[1], right[0]], there = [...named].filter(k => row.c[k]?.p && !row.c[k].in), wide = k => { const m = take.cast[k]; return m.kind === 'ped' ? 0.4 : m.max ? Math.max(m.max[0], m.max[1]) : 0.6; }, own = { ped: 0.5, vehicle: 2.4 }[what];
  const end = there.map(k => ({ p: row.c[k].p, s: row.c[k].p[0] * right[0] + row.c[k].p[1] * right[1] + wide(k), w: wide(k) })).sort((a, b) => b.s - a.s)[0], far = { ped: 4.5, vehicle: 8 }[what];
  const p = end ? [0, 1].map(i => end.p[i] + right[i] * (end.w + own + 0.35)) : [0, 1].map(i => row.cam.pos[i] + ahead_[i] * far), z = end ? end.p[2] : row.cam.pos[2] - 1, h = r2((heading(p, row.cam.pos) + (what === 'vehicle' ? 50 : 0)) % 360);
  const make = { ped: `spawn.ped(${j(kind)}, { at: [at[0], at[1], at[2] + 1], heading: ${h}, hold: true })`, vehicle: `spawn.vehicle(${j(kind)}, { at: [at[0], at[1], at[2] + 0.5], heading: ${h}, inside: false })` }[what];
  return { rank: 0, say: `bring ${/^[aeiou]/.test(kind) ? 'an' : 'a'} ${tint ? tint + ' ' : ''}${kind}`, code: `{ const at = (await world.ground([${[...p, z].map(r2).join(', ')}])).pos, made = await ${make};${what === 'vehicle' ? ' await made.$.SET_VEHICLE_ON_GROUND_PROPERLY(true, false, false);' : ''}${tint && what === 'vehicle' ? ` await made.paint(${j(tint)});` : ''} }` };
}

export function repairOf(r, c, { take, m, claims }) {
  const cast = take.cast, k = c.who, e = n => `(await entity(${j(cast[n].handle)}))`, me = k && cast[k]?.handle ? e(k) : null, ped = k && cast[k]?.kind === 'ped', car = k && cast[k]?.kind === 'vehicle';
  const row = take.rows.at(-1), first = take.rows.find(x => x.t >= take.frames[0].t - 60) || take.rows[0], at = n => row.c[n]?.p && row.c[n], half = n => cast[n].min ? [0, 1].map(i => (cast[n].max[i] - cast[n].min[i]) / 2) : [0.4, 0.4];
  const fix = (rank, say, code, act, more) => ({ rank, say, code, ...(act ? { act } : {}), ...more }), look = say => { const f = framing(claims, cast); return f.who.length ? fix(9, say, `await vision.frame([${f.who.map(e).join(', ')}]${Object.keys(f.o).length ? `, ${j(f.o)}` : ''})`) : null; };
  const reach = (n, dir) => { const h = half(n); if (cast[n].kind === 'ped') return 0.3; const f = axesFromRotation(at(n).r), x = Math.abs(f.right[0] * dir[0] + f.right[1] * dir[1]), y = Math.abs(f.forward[0] * dir[0] + f.forward[1] * dir[1]); return x * h[0] + y * h[1]; };
  const under = n => { const g = (take.probes || []).map(p => p.c[n]?.gap).find(x => x && Number.isFinite(x.least)); return g ? g.least : null; };  // air under it
  const put = (n, [x, y], z, h) => `await intent.place(${e(n)}, [${r2(x)}, ${r2(y)}, ${r3(z)}], ${r2(h ?? at(n).r[2])})`, onGround = n => { const g = under(n), z = at(n).p[2]; return g === null ? z : z - g + (cast[n].kind === 'ped' ? 0.08 : 0); };
  // Beside b, on the side where a is already, with room between them.
  const beside = (a, b, room, way) => { const p = at(a).p, q = at(b).p; let d = way || [p[0] - q[0], p[1] - q[1]]; const n = Math.hypot(...d); d = n < 0.05 ? [1, 0] : d.map(v => v / n); const far = reach(a, d) + reach(b, d) + room; return [q[0] + d[0] * far, q[1] + d[1] * far]; };
  const cam = axesFromRotation(row.cam.rot), flat = v => { const n = Math.hypot(v[0], v[1]) || 1; return [v[0] / n, v[1] / n]; };
  const face = to => ped || car ? fix(1, `turn ${k} ${to === 'camera' ? 'to the camera' : 'round'}`, `await ${me}.setHeading(${r2((heading(at(k).p, row.cam.pos) + (to === 'away' ? 180 : to === 'left' || to === 'side' ? 90 : to === 'right' ? -90 : 0) + 720) % 360)})`) : null;
  const clip = (word, say) => { const q = CLIPS[word]; return fix(2, say, q ? `await anim.play(${me}, ${j(q[0])}, ${j(q[1])}, { durationMs: 600000 })` : `await anim.perform(${me}, ${j(word)}, { durationMs: 600000 })`); };
  const back = n => `await intent.place(${e(n)}, [${first.c[n].p.map(r3).join(', ')}], ${r2(first.c[n].r[2])})`, free = n => `await ${e(n)}.freeze(false)`;
  // Who walks along with them, by the sentence.
  const party = n => { const d = claims.find(x => x.kind === 'does' && x.who === n && ['walks', 'runs'].includes(x.does) && !x.negate); return d ? claims.filter(x => x.kind === 'does' && x.does === d.does && x.who && x.who !== n && !x.negate && cast[x.who]?.kind === 'ped' && at(x.who)).map(x => x.who) : []; };
  // Where somebody was going: to the thing the sentence names, else on along the way they went, else straight ahead.
  const clipS = (take.frames.at(-1).t - take.frames[0].t) / 1000;
  const walk = (pace) => {
    const s = claims.find(x => x.kind === 'does' && x.who === k && ['walks', 'runs', 'drives', 'moves', 'stops', 'driveoff'].includes(x.does)), to = s?.with && at(s.with), p = first.c[k].p, q = at(k).p, gone = Math.hypot(q[0] - p[0], q[1] - p[1]), relTo = claims.find(x => x.kind === 'relation' && x.who === k && x.with && at(x.with) && !party(k).includes(x.with))?.with, goal = s?.with && at(s.with) ? s.with : relTo;
    // To the camera, away from it or across the picture: over there, not on along the way they went.
    const room = [p, q].map(x => Math.hypot(x[0] - row.cam.pos[0], x[1] - row.cam.pos[1])), over = Math.max(7, gone);
    if (s?.camera && s.sense === 'towards') { const from = room[1] > room[0] ? q : p, g = heading(from, row.cam.pos); return { from, h: g, where: `[${ahead(from, g, Math.max(1.5, Math.max(...room) - 1.8)).map(r2).join(', ')}]`, within: 0.5 }; }
    if (s?.camera && s.sense === 'away') { const from = room[1] < room[0] ? q : p, g = heading(row.cam.pos, from); return { from, h: g, where: `[${ahead(from, g, over).map(r2).join(', ')}]`, within: 1 }; }
    if (['left', 'right'].includes(s?.sense)) { const d = flat(cam.right).map(v => v * (s.sense === 'right' ? 1 : -1)), mid = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, p[2]], g = heading([0, 0], d);
      // Past the camera, that is: a car from one edge of the picture to beyond the other, in the time of the clip.
      if (car) { const o = row.cam.pos, f = flat(cam.forward), far = Math.min(16, Math.max(9, (at(k).p[0] - o[0]) * f[0] + (at(k).p[1] - o[1]) * f[1])), half_ = far * Math.tan((row.cam.fov ?? 45) * D / 2) * 16 / 9, c0 = [o[0] + f[0] * far, o[1] + f[1] * far, p[2]], from = ahead(c0, g + 180, Math.max(3, half_ - 2.5)); return { from, h: g, across: true, kmh: r2(Math.min(40, Math.max(12, 3.6 * 2 * half_ / Math.max(2, clipS - 1)))), where: '', within: 1 }; }
      const from = ahead(mid, g + 180, over / 2); return { from, h: g, where: `[${ahead(mid, g, over / 2).map(r2).join(', ')}]`, within: 0.5 }; }
    const lead = party(k).map(n => [first.c[n].p, at(n).p]).find(([a, b]) => Math.hypot(b[0] - a[0], b[1] - a[1]) > 1), h = gone > 1 ? heading(p, q) : lead ? heading(...lead) : first.c[k].r[2], end = goal ? null : ahead(p, h, pace === 'run' ? 18 : Math.max(5, gone)); void to;
    if (goal) { const g = beside(k, goal, cast[goal].kind === 'ped' ? 0.5 : 0.25, [p[0] - at(goal).p[0], p[1] - at(goal).p[1]]); return { h: heading(p, at(goal).p), where: `[${r2(g[0])}, ${r2(g[1])}, ${r2(p[2])}]`, within: 0.3 }; }
    return { h, where: `[${end.map(r2).join(', ')}]`, within: 1 };
  };
  const again = (n, pace) => { const w = walk(pace), all = [n, ...party(n)].sort(); if (all.length > 1) {
      // Together: all of them go back, and set off side by side.
      const start = m => first.c[m].p, go = m => { const f = start(m), e_ = ahead(f, w.h, pace === 'run' ? 18 : 9); return `${e(m)}.goTo([${e_.map(r2).join(', ')}], { wait: false, withinM: 1${pace === 'run' ? ', pace: "run"' : ''} })`; };
      return fix(2, `let ${all.join(' and ')} ${pace === 'run' ? 'run' : 'walk'} together, and record it again`, all.map(m => `${free(m)}; await ${e(m)}.stop({ immediate: true }); await intent.place(${e(m)}, [${start(m).map(r3).join(', ')}], ${w.h})`).join('; '), `await Promise.all([${all.map(go).join(', ')}])`); }
    const from = w.from || first.c[n].p; return fix(2, `let ${n} ${pace === 'run' ? 'run' : 'walk'} there on their own feet, and record it again`, `${free(n)}; await ${e(n)}.stop({ immediate: true }); await intent.place(${e(n)}, [${from.slice(0, 2).map(r3).join(', ')}, ${r3(first.c[n].p[2])}], ${w.h})`, `await ${e(n)}.goTo(${w.where}, { wait: false, withinM: ${w.within}${pace === 'run' ? ', pace: "run"' : ''} })`); };
  const drive = n => { const w = walk(), p = w.from || first.c[n].p, h = (first.c[n].r[2] + 360) % 360, goal = ahead(p, w.from ? w.h : Math.abs(((w.h - h + 540) % 360) - 180) < 50 ? h : w.h, 45); return fix(2, `let somebody drive ${n}, and record it again`, `${free(n)}; await intent.place(${e(n)}, [${p.map(r3).join(', ')}], ${w.h}); await ${e(n)}.$.SET_VEHICLE_ON_GROUND_PROPERLY(true, false, false); { const c = ${e(n)}; if (!await c.driver()) { const d = await spawn.ped("s_m_x_aa_officeworkermid_00", { at: [${r2(p[0])}, ${r2(p[1] + 4)}, ${r2(p[2])}] }); await d.$.SET_PED_INTO_VEHICLE(c, -1); await sleep(300); } }`, `{ const c = ${e(n)}; await (await c.driver()).drive(c, { to: [${goal.map(r2).join(', ')}], speedKmh: ${w.kmh ?? 25} }); }`, w.across ? { across: true } : null); };
  // Under way and then to a standstill, both while it records.
  const halt = f => ({ ...f, say: f.say.replace(', and record', ' and stop, and record'), act: `${f.act}; await sleep(${Math.round(450 * clipS)}); ${car ? `await (await ${me}.driver()).stop()` : `await ${me}.stop()`}` });
  // A thing nobody made yet, where the sentence has it: rel says how k stands to it. Its size is known once it is there.
  const thing = (name, rel) => {
    const away = flat(cam.forward), way = { left: cam.right, right: cam.right.map(v => -v), front: away, behind: away.map(v => -v) }[rel] || cam.right, d = flat(way), p = k && at(k) ? at(k).p : null, make = `const m = await spawn.model(${j(name)}, { at: [`, look_ = `await m.face([${row.cam.pos.map(r2).join(', ')}]);`, article = /^[aeiou]/.test(name) ? 'an' : 'a';
    if (!p) { const q = [0, 1].map(i => row.cam.pos[i] + away[i] * 5); return fix(0, `bring ${article} ${name}`, `{ const g = await world.ground([${q.map(r2).join(', ')}, ${r2(row.cam.pos[2] - 1)}]); ${make}...g.pos] }); ${look_} await m.freeze(true); await vision.settle(m); }`); }
    if (rel === 'in') return null;
    // What one is under often stands on a leg in its middle: that comes behind them.
    const leg = rel === 'under' ? reach(k, away) + 0.15 : 0;
    if (rel === 'on' || rel === 'under') return fix(3, `bring ${article} ${name} ${rel === 'on' ? 'under' : 'over'} ${k}`, `{ const who = ${me}; ${make}${r2(p[0] + away[0] * leg)}, ${r2(p[1] + away[1] * leg)}, ${r2(onGround(k))}] }); ${look_} await m.freeze(true); await vision.settle(m);${rel === 'under' ? '' : ped && claims.some(x => x.who === k && x.does === 'sits' && !x.negate) ? ` ${sit('who', 'm')};` : ped ? ` await intent.place(who, [${r2(p[0])}, ${r2(p[1])}, Math.max(...(await spatial.box(m)).corners.map(q => q[2])) + ${r3(at(k).p[2] - onGround(k) + 1)}], ${r2(at(k).r[2])});` : ' await place.on(who, m);'} }`);
    return fix(3, `bring ${article} ${name} beside ${k}`, `{ ${make}${[0, 1].map(i => r2(p[i] + d[i] * 3)).join(', ')}, ${r2(onGround(k))}] }); ${look_} const b = await spatial.box(m), far = ${r2(reach(k, d) + (rel === 'near' || rel === 'at' || !rel ? 0.35 : 0.6))} + (Math.abs(b.frame.right[0] * ${r3(d[0])} + b.frame.right[1] * ${r3(d[1])}) * b.size[0] + Math.abs(b.frame.forward[0] * ${r3(d[0])} + b.frame.forward[1] * ${r3(d[1])}) * b.size[1]) / 2; await m.setPos([${r2(p[0])} + ${r3(d[0])} * far, ${r2(p[1])} + ${r3(d[1])} * far, ${r2(onGround(k) + 0.05)}], { exact: true }); await m.freeze(true); await vision.settle(m); }`);
  };

  const kind = r.kind;
  if (c.negate) {
    if (c.kind === 'present' && me) return fix(1, `take ${k} away`, `await ${me}.delete()`);
    if (c.kind === 'wears' && ['headwear', 'eyewear', 'outerwear'].includes(c.group)) return fix(1, `take it off ${k}`, `await wardrobe.takeOff({ category: ${j(c.classes[0])}, ped: ${me} })`);
    return null;
  }
  if (c.kind === 'thing') return thing(c.thing, null);
  if (c.kind === 'relation' && !c.with && c.thing) return thingNamed(c.thing) ? thing(c.thing, c.rel) : null;
  if (c.kind === 'present' && !k) return missing(c, { take, claims });
  // A real call: the game's own clip with the hand at the ear, and a phone in that hand.
  const all = [k, ...(c.others || [])].filter(n => n && cast[n]?.handle), each = f => all.map(f).join('; ');
  if (c.kind === 'eye' && c.phone && ped) {
    const old = Object.keys(cast).filter(n => cast[n].kind === 'object' && cast[n].handle && /phone/i.test(`${n} ${cast[n].model}`)).map(n => `await ${e(n)}.delete()`);
    return fix(2, c.phone === 'ear' ? `let ${all.join(' and ')} talk on the phone` : c.phone === 'selfie' ? `let ${all.join(' and ')} take a selfie` : `let ${all.join(' and ')} look at a phone`, `${old.map(x => x + '; ').join('')}for (const p of [${all.map(e).join(', ')}]) { ${c.phone === 'ear' ? `await anim.play(p, "ambient@iteminteraction@cellphone@rh@voicecall", "base", { durationMs: 600000 })` : c.phone === 'selfie' ? `await anim.play(p, "ambient@iteminteraction@cellphone@rh@portrait@camera@selfie", "base", { durationMs: 600000 })` : `await anim.play(p, "ambient@scenarios@stand@cellphone@" + (await p.$.IS_PED_MALE() ? "male" : "female") + "_a@average@base", "base", { durationMs: 600000 })`}; const phone = await spawn.model("prop_am_smartphone_01a", { at: await p.pos() }); await phone.attachTo(p, { bone: "ph_r_hand" }); }`);
  }
  if (c.kind === 'eye' && c.play && ped) return fix(2, `let ${all.join(' and ')} do that`, each(n => c.act ? `await ${e(n)}.act(${j(c.play)})` : `await anim.perform(${e(n)}, ${j(c.play)}, { durationMs: 600000 })`));
  if (c.kind === 'eye' && c.car === 'tyre' && car) return fix(2, `let a tyre of ${k} go flat`, `await ${me}.$.SET_VEHICLE_TYRES_CAN_BURST(true); await ${me}.$.SET_VEHICLE_TYRE_BURST(0, true, 1000)`);
  if (c.kind === 'eye' && c.car === 'siren' && car) return fix(2, `turn the warning lights of ${k} on`, `await ${me}.lights({ siren: "silent" })`);
  // Not every car has a roof that opens: then one that has takes its place.
  if (c.kind === 'eye' && c.car === 'roof' && car) return take.extra?.[k]?.roof === 'none' ? { ...swap(k, 'convertible', claims.find(x => x.kind === 'colour' && x.who === k)?.colour, take), with: 'await car.roof("down", { instant: true })' } : fix(2, `take the roof of ${k} down`, `await ${me}.roof("down", { instant: true })`);
  // Towards the sea: where the most water lies, as the game measures its height.
  if (c.kind === 'eye' && c.gaze) return /sea|ocean|water|waves|horizon|sun|view/.test(c.gaze) ? fix(1, `turn ${all.join(' and ')} to the water`, `{ const p = await ${me}.pos(), dirs = Array.from({ length: 24 }, (_, i) => i * 15), wet = await native.batch(dirs.flatMap(d => [15, 30, 60, 120].map(m => ({ name: 'GET_WATER_HEIGHT', args: [[p[0] - Math.sin(d * Math.PI / 180) * m, p[1] + Math.cos(d * Math.PI / 180) * m, p[2] + 2], { buf: 8 }] })))), n = dirs.map((_, i) => [-1, 0, 1].reduce((a, k) => a + [0, 1, 2, 3].filter(m => wet[4 * ((i + k + 24) % 24) + m]?.value && wet[4 * ((i + k + 24) % 24) + m].bufs[0].floats[0] > p[2] - 9).length, 0)), to = dirs[n.indexOf(Math.max(...n))]; ${all.map(n => `await ${e(n)}.setHeading(to)`).join('; ')}; }`) : null;
  if (kind === 'mood') { if (/turned away/.test(r.why)) return face('camera'); return FACE[c.is] === undefined ? null : fix(1, `give ${k} that face`, `await ${me}.mood(${j(FACE[c.is])}${FACE[c.is] ? ', { body: false }' : ''})`); }
  // The camera from one view to another while it records; it stands at the first one before.
  const path = (say, a, b) => { const s = Math.max(2, r2((take.frames.at(-1).t - take.frames[0].t) / 1000 - 0.7)), v = x => ({ pos: x.pos.map(r3), target: x.target.map(r3), fov: r2(x.fov ?? row.cam.fov ?? 45) }); return fix(9.5, say, `await cam.acquire(); await cam.set({ ...${j(v(a))}, roll: 0, frame: false }); await sleep(400)`, `{ const a = ${j(v(a))}, b = ${j(v(b))}, t0 = Date.now(), mix = (x, y, u) => x.map((v, i) => v + (y[i] - v) * u); for (;;) { const u = Math.min(1, (Date.now() - t0) / ${Math.round(1000 * s)}); await cam.set({ pos: mix(a.pos, b.pos, u), target: mix(a.target, b.target, u), fov: a.fov + (b.fov - a.fov) * u, frame: false }); if (u >= 1) break; await sleep(6); } }`); };
  const heart = n => { const x = at(n); return [x.p[0], x.p[1], x.p[2] + (cast[n].kind === 'ped' ? 0.35 : cast[n].max ? (cast[n].max[2] + cast[n].min[2]) / 2 : 0.5)]; };
  if (kind === 'is' && k) return otherKind(k, { take, claims });
  // One line through the two that stand farthest apart, with room for all of them.
  if (kind === 'inrow' && c.all.every(at)) {
    let far = [c.all[0], c.all[1]]; const gap = (a, b) => Math.hypot(at(a).p[0] - at(b).p[0], at(a).p[1] - at(b).p[1]); for (const a of c.all) for (const b of c.all) if (gap(a, b) > gap(...far)) far = [a, b];
    const a = at(far[0]).p, b = at(far[1]).p, d = flat([b[0] - a[0], b[1] - a[1]]), along = n => (at(n).p[0] - a[0]) * d[0] + (at(n).p[1] - a[1]) * d[1], list = [...c.all].sort((x, y) => along(x) - along(y)), room = Math.max(gap(...far) / (list.length - 1), 2 * Math.max(...list.map(n => reach(n, d))) + 0.4);
    // Across the picture, so that nobody hides another.
    const way = Math.abs(d[0] * cam.right[0] + d[1] * cam.right[1]) > 0.7 ? d : flat(cam.right), mid = [0, 1].map(i => list.reduce((x, n) => x + at(n).p[i], 0) / list.length);
    return fix(3, 'put them on one line', list.map((n, i) => put(n, [mid[0] + way[0] * room * (i - (list.length - 1) / 2), mid[1] + way[1] * room * (i - (list.length - 1) / 2)], onGround(n))).join('; '));
  }
  // One thing after another: the walk that both of them belong to is done once more.
  if (kind === 'order') { const of = claims.filter(x => [c.a, c.b].includes(x.id)), w = of.find(x => ['walks', 'runs'].includes(x.does) && cast[x.who]?.kind === 'ped'); return w ? repairOf({ ...r, kind: w.kind }, w, { take, m, claims }) : null; }
  if (c.kind === 'gesture' && c.is === 'waves') return fix(2, `let ${k} wave`, `await ${me}.act("wave")`);  // the clips found by the word wave nothing
  if (c.kind === 'gesture') { if (c.is === 'points') return c.way ? fix(2, `point the arm of ${k} ${c.way}`, `await ${me}.pointAt([${ahead(at(k).p, at(k).r[2] - 15, c.way === 'up' ? 3 : 1.6).map((v, i) => r2(i === 2 ? v + (c.way === 'up' ? 6 : -1) : v)).join(', ')}])`) : c.with ? fix(2, `point the arm of ${k} at ${c.with}`, `await ${me}.pointAt(${e(c.with)})`) : null; return clip(c.is, `play it on ${k}`); }
  // A dress goes over what is on; the shirt under it comes off only once the dress is there.
  if (c.kind === 'wears' && c.garment === 'dress') return fix(1, `put it on ${k}`, `if ((await wardrobe.wear(${j([c.colour, c.garment].filter(Boolean).join(' '))}, { ped: ${me} })).on.length) for (const category of ['shirt', 'trousers']) await wardrobe.takeOff({ category, ped: ${me} }).catch(() => {})`);
  // Under a jacket nobody sees the shirt.
  const bare = c.kind === 'wears' && c.group === 'tops' && !claims.some(x => x.kind === 'wears' && x.who === k && x.group === 'outerwear' && !x.negate) ? `; await wardrobe.takeOff({ category: 'jacket', ped: ${me} }).catch(() => {})` : '';
  // A suit is more than its jacket.
  if (c.kind === 'wears' && c.garment === 'suit' && !c.negate) return fix(1, `put a suit on ${k}`, `await wardrobe.wear(${j([`${c.colour ? c.colour + ' ' : ''}suit jacket`, 'white shirt', cast[k].gender === 'female' ? 'black dress pants' : 'black chinos', 'dress shoes'])}, { ped: ${me} }); await wardrobe.takeOff({ category: 'hat', ped: ${me} }).catch(() => {})`);
  // The nearest piece the game has can be of two colours or printed: then it is dyed as well.
  if (c.kind === 'wears' && c.colour && ['shirt', 'jacket', 'trousers'].includes(c.garment)) return fix(1, `put it on ${k}`, `if ((await wardrobe.wear(${j(`${c.colour} ${c.garment}`)}, { ped: ${me} })).on.some(n => /&|stripe|print|multi|check|plaid|pattern/i.test(n) || !n.toLowerCase().includes(${j(c.colour)}))) await ${me}.color(${j(c.colour)}, { part: ${j(c.garment)} })${bare}`);
  if (c.kind === 'wears') return fix(1, `put it on ${k}`, `await wardrobe.wear(${j([c.colour, c.garment].filter(Boolean).join(' '))}, { ped: ${me} })${bare}`);
  // In a picture without colour no paint helps.
  if (c.kind === 'colour' && !['black', 'white', 'grey'].includes(c.colour) && px.manyColoured(m.pic(take.frames[0].file)) <= 2.2 && !(take.world?.hour >= 18 || take.world?.hour < 6)) return fix(1, 'give the picture its colours back', 'await world.look(null)');
  if (c.kind === 'colour') return car ? fix(1, `paint ${k} ${c.colour}`, `await ${me}.paint(${j(c.shade || c.colour)})`) : ped ? null : fix(1, `make ${k} ${c.colour}`, `await ${me}.setMaterial({ color: ${j(HEX[c.colour] || c.colour)} })`);
  // Another kind of place: all that the sentence names goes there together, as it stands.
  const bring = where => { const who = Object.keys(cast).filter(n => cast[n].handle && !cast[n].aside && at(n) && !row.c[n].in); return who.length ? fix(3.5, `take ${who.length > 3 ? 'all of them' : who.join(' and ')} ${{ inside: 'indoors', outside: 'outdoors' }[where] || `to ${/^(beach|water|street|road|sidewalk|pavement)$/.test(where) ? 'the' : 'a'} ${where}`.replace('to a grass', 'onto grass').replace('to a sand', 'onto sand').replace('to a floor', 'indoors')}`, `await vision.bring([${who.map(e).join(', ')}], ${j(where)})`) : null; };
  if (c.kind === 'ground') return bring({ dirt: 'grass', gravel: 'grass', carpet: 'inside', floor: 'inside', concrete: 'street', asphalt: 'street', tarmac: 'street' }[c.is] || c.is);
  if (c.kind === 'water') return bring('water'); if (c.kind === 'setting') return bring('street');
  if (c.kind === 'world' && (c.venue || ['inside', 'outside'].includes(c.is))) return bring(c.venue && BRINGS.test(c.venue) ? c.venue : c.is === 'at place' ? 'street' : c.is);
  if (c.kind === 'part') return c.piece === 'lights' ? fix(1, `turn its lights ${c.open ? 'on' : 'off'}`, `await ${me}.lights({ on: ${!!c.open} })`) : c.piece === 'dirt' ? fix(1, c.open ? 'make it dirty' : 'clean it', `await ${me}.dirt(${c.open ? 1 : 0})`) : fix(1, `${c.open ? 'open' : 'shut'} the ${c.piece}`, `await ${me}.doors({ ${c.open ? 'open' : 'close'}: ${c.piece === 'doors' ? '["driver", "passenger", "rear left", "rear right"]' : j(c.piece)} })`);
  if (c.kind === 'light' && c.sun) return fix(6, 'let the sun shine', 'await world.look(null); await game.setClock(13, 0); await game.weather("SUNNY")'); if (c.kind === 'light' && c.is === 'full colour') return fix(1, 'give the picture its colours back', 'await world.look(null)');
  if (c.kind === 'light') return { 'black and white': fix(7, 'take the colour out of the picture', 'await world.look({ postfx_desaturation: 0 })'), dark: fix(6, 'make it night', 'await game.setClock(23, 0); await game.weather("OVERCASTDARK")'), bright: fix(6, 'make it noon with a clear sky', 'await world.look(null); await game.setClock(12, 0); await game.weather("SUNNY")'),
    warm: fix(6, 'set the evening sun', 'await world.look(null); await game.setClock(17, 15); await game.weather("SUNNY")'), cold: fix(6, 'set the light before sunrise', 'await world.look(null); await game.setClock(5, 30); await game.weather("OVERCAST")'), fog: fix(6, 'let fog come', 'await game.weather("FOG")') }[c.is] || null;
  if (c.kind === 'world') { if (c.is === 'storm') return fix(6, 'let a storm come', 'await game.weather("THUNDER")'); if (c.is === 'rain') return fix(6, 'let it rain', 'await game.weather("RAIN")'); if (c.is === 'cloudy' || c.is === 'clear sky') return fix(6, c.is === 'cloudy' ? 'let clouds come' : 'clear the sky', `await game.weather(${j(c.is === 'cloudy' ? 'OVERCAST' : 'SUNNY')})`); if (c.is === 'sunny') return fix(6, 'clear the sky', 'await game.setClock(13, 0); await game.weather("SUNNY")'); return HOUR[c.is] === undefined ? null : fix(6, `set the clock to ${Math.floor(HOUR[c.is])}:${String(60 * (HOUR[c.is] % 1)).padStart(2, '0')}`, `await game.setClock(${Math.floor(HOUR[c.is])}, ${60 * (HOUR[c.is] % 1)})`); }
  // An hour or a light that was asked for is not taken away again to make it brighter.
  if (kind === 'lit' && claims.some(x => (x.kind === 'light' && x.is !== 'bright') || (x.kind === 'world' && (HOUR[x.is] !== undefined || ['rain', 'cloudy'].includes(x.is))))) return null;
  if (kind === 'lit') return fix(6, 'give it light', 'await world.look(null); await game.setClock(12, 0); await game.weather("SUNNY")');
  // One left and one right, and it is the other way round: they change places. Both say it with the same words, so it is done once.
  if (c.kind === 'where' && ['left', 'right'].includes(c.at)) { const o = claims.find(x => x.kind === 'where' && x.who !== k && x.at === (c.at === 'left' ? 'right' : 'left'))?.who; if (o && at(o) && at(k)) { const [a, b] = [k, o].sort(); return fix(3, `let ${a} and ${b} change places`, `${put(a, at(b).p, onGround(a))}; ${put(b, at(a).p, onGround(b))}`); } }
  if (kind === 'level') return look('hold the camera level');
  if (c.kind === 'angle' || ['uncovered', 'whole', 'size', 'apart', 'headroom', 'lens', 'sharp'].includes(kind) || (c.kind === 'where' && c.at !== 'background' && c.at !== 'foreground')) return look({ uncovered: 'take it from where nothing is in between', whole: 'take it with all of it in the picture', size: 'go nearer', apart: 'take it before another background', headroom: 'put the head where it belongs', lens: 'take the camera out of it', sharp: 'take it without blur', angle: `take it from ${c.is}` }[kind] || 'move the camera');
  if (c.kind === 'camera') {
    const n = c.with; if (!n || !cast[n]?.handle) return null; const s = Math.max(2, r2((take.frames.at(-1).t - take.frames[0].t) / 1000 - 0.6)), d = Math.hypot(...row.cam.pos.map((v, i) => v - at(n).p[i])), big = cast[n].kind === 'ped' ? 1 : 2, a = r2(((heading(at(n).p, row.cam.pos) - at(n).r[2]) % 360 + 360) % 360);
    if (/zoom/.test(c.text) && (c.is === 'in' || c.is === 'out')) { const views = [{ pos: row.cam.pos, target: heart(n), fov: 55 }, { pos: row.cam.pos, target: heart(n), fov: 22 }]; return path(`zoom ${c.is} on ${n}, and record it again`, ...(c.is === 'in' ? views : views.reverse())); }
    if (c.is === 'in' || c.is === 'out') { const p = heart(n), away_ = m_ => p.map((v, i) => v + (row.cam.pos[i] - v) / d * m_), views = [{ pos: away_(6 * big), target: p }, { pos: away_(2 * big), target: p }]; return path(`move the camera ${c.is === 'in' ? 'towards' : 'away from'} ${n}, and record it again`, ...(c.is === 'in' ? views : views.reverse())); }
    if (c.is === 'rises' || c.is === 'sinks') { const p = heart(n), base = Math.min(row.cam.pos[2], p[2] + 0.4), views = [0, 3.4].map(up => ({ pos: [row.cam.pos[0], row.cam.pos[1], base + up], target: p })); return path(`let the camera ${c.is === 'rises' ? 'rise' : 'sink'}, and record it again`, ...(c.is === 'rises' ? views : views.reverse())); }
    if (c.is === 'pans' && c.to && at(c.to)) return path(`pan from ${n} to ${c.to}, and record it again`, { pos: row.cam.pos, target: heart(n) }, { pos: row.cam.pos, target: heart(c.to) });
    // Along with them, from where it stands to them when they set off.
    if (c.is === 'follows') { const off = row.cam.pos.map((v, i) => r2(first.cam.pos[i] - first.c[n].p[i])); return fix(9.5, `follow ${n}, and record it again`, `await cam.acquire()`, `{ const w = ${e(n)}, off = [${off.join(', ')}], t0 = Date.now(); while (Date.now() - t0 < ${Math.round(1000 * s)}) { const p = await w.pos(); await cam.set({ pos: p.map((v, i) => v + off[i]), target: [p[0], p[1], p[2] + ${cast[n].kind === 'ped' ? 0.2 : 0.4}], fov: ${r2(row.cam.fov ?? 45)}, frame: false }); await sleep(6); } }`); }
    if (c.is === 'circles') return fix(9, `circle ${n}, and record it again`, '', `await cam.orbit(${e(n)}, { seconds: ${s}, radius: ${r2(Math.min(12, Math.max(3.2 * big, d)))}, height: 1.2, degrees: 100, follow: false })`);
    return null;
  }
  if (kind === 'smooth') { const a = take.rows.find(x => x.t >= take.frames[0].t), z = row, n = framing(claims, cast).who[0], s = Math.max(2, r2((take.frames.at(-1).t - take.frames[0].t) / 1000 - 0.6)), f = axesFromRotation(a.cam.rot).forward, turned = Math.abs((((z.cam.rot[2] - a.cam.rot[2]) % 360) + 540) % 360 - 180) > 8; return fix(9, 'move the camera in one go, and record it again', '', `await cam.flyover([${a.cam.pos.map(r2).join(', ')}], [${z.cam.pos.map(r2).join(', ')}], { seconds: ${s}, ease: "linear"${n ? `, lookAt: ${turned ? e(n) : `[${at(n).p.map(r2).join(', ')}]`}` : `, lookAt: [${a.cam.pos.map((v, i) => r2(v + 12 * f[i])).join(', ')}]`} })`); }
  if (kind === 'grounded') {
    const g = under(k); if (/tyre|body is/.test(r.why) && car) { const z = Number.isFinite(cast[k].min?.[2]) ? at(k).p[2] - (g ?? 0) + 0.25 : at(k).p[2]; return fix(3, `set ${k} on the ground`, `await ${me}.freeze(false); await ${me}.setPos([${r3(at(k).p[0])}, ${r3(at(k).p[1])}, ${r3(z + (g !== null && g < 0 ? 0.1 : 0))}], { exact: true }); await ${me}.$.SET_VEHICLE_ON_GROUND_PROPERLY(true, false, false)`); }
    if (g === null) return null; const z = at(k).p[2] - g + (ped ? 0.08 : 0); return fix(3, `set ${k} on the ground, ${Math.round(100 * Math.abs(g))} cm ${g > 0 ? 'down' : 'up'}`, `${ped ? `await ${me}.$.SET_ENTITY_COLLISION(true, true); ` : ''}await intent.place(${me}, [${r3(at(k).p[0])}, ${r3(at(k).p[1])}, ${r3(z)}], ${r2(at(k).r[2])})${ped ? `; await ${me}.freeze(false)` : ''}`);
  }
  if (kind === 'steady' && /switched off/.test(r.why)) { const n = Object.keys(cast).find(x => r.why.startsWith(x + ' is')); if (!n) return null; const w = claims.find(x => x.kind === 'does' && x.who === n && ['walks', 'runs'].includes(x.does)), on = `await ${e(n)}.appearance({ visible: true })`; if (!w) return fix(2, `keep ${n} visible, and record it again`, on); const f = repairOf({ ...r, kind: w.does, why: '' }, w, { take, m, claims }); return { ...f, code: `${on}; ${f.code}` }; }
  if (c.kind === 'stack') { const list = [...c.all].sort((a, b) => at(a).p[2] - at(b).p[2]); let z = onGround(list[0]); return fix(3, 'set them on one another', list.map((n, i) => { const s = put(n, at(list[0]).p, i ? z - cast[n].min[2] + 0.005 : z); z = (i ? z - cast[n].min[2] + 0.005 : z) + cast[n].max[2]; return s; }).join('; ')); }
  if (kind === 'solid') { const n = Object.keys(cast).filter(x => x !== k && at(x) && cast[x].min).sort((a, b) => Math.hypot(at(a).p[0] - at(k).p[0], at(a).p[1] - at(k).p[1]) - Math.hypot(at(b).p[0] - at(k).p[0], at(b).p[1] - at(k).p[1]))[0]; if (!n || !at(k)) return null; const [a, b] = !ped && cast[n].kind === 'ped' ? [n, k] : [k, n], side = flat(axesFromRotation(at(b).r).right), s = (at(a).p[0] - at(b).p[0]) * side[0] + (at(a).p[1] - at(b).p[1]) * side[1] < 0 ? -1 : 1, near = beside(a, b, 0.45, cast[b].kind === 'vehicle' ? side.map(v => v * s) : flat(cam.right).map(v => v * ((at(a).p[0] - at(b).p[0]) * cam.right[0] + (at(a).p[1] - at(b).p[1]) * cam.right[1] < 0 ? -1 : 1))); return fix(3, `move ${a} out of ${b}`, `${cast[a].kind === 'ped' ? `await ${e(a)}.$.SET_ENTITY_COLLISION(true, true); await ${e(a)}.freeze(false); ` : ''}${put(a, near, onGround(b) > at(a).p[2] - 3 && under(a) !== null && Math.abs(under(a)) < 1 ? onGround(a) : at(a).p[2])}`); }
  if (kind === 'posed') return fix(2, `give ${k} a living pose`, `await ${me}.unpose(); await ${me}.freeze(false); await ${me}.stop({ immediate: true })`);
  if (kind === 'complete') return /see-through/.test(r.why) ? fix(2, 'make it solid', `await ${me}.appearance({ resetAlpha: true })`) : /tyre/.test(r.why) ? fix(2, `repair ${k}`, `await ${me}.repair()`) : /head/.test(r.why) ? fix(2, `put the head of ${k} back`, `await ${me}.unpose()`) : fix(2, 'wait until it is loaded', 'await sleep(1500)');
  if (c.kind === 'turned') return fix(3, c.is === 'upside' ? `turn ${k} over` : `lay ${k} on its side`, `await ${me}.turn({ pitch: 0, roll: ${c.is === 'upside' ? `180${car ? '' : ', hold: true'}` : '90, hold: true'} })`);
  if (kind === 'upright') return fix(3, `stand ${k} up`, `await ${me}.freeze(false); await ${me}.turn({ pitch: 0, roll: 0 })`);
  if (c.kind === 'does') {
    const d = c.does; if (d === 'faces' && c.back && at(c.with)) { const [a, b] = [k, c.with], far = Math.hypot(at(a).p[0] - at(b).p[0], at(a).p[1] - at(b).p[1]), q = beside(a, b, 0.05); return fix(1, `turn ${a} and ${b} back to back`, `${far > 1 ? `await intent.place(${e(a)}, [${q.map(r2).join(', ')}, ${r3(onGround(a))}], ${heading(at(b).p, at(a).p)})` : `await ${e(a)}.setHeading(${heading(at(b).p, at(a).p)})`}; await ${e(b)}.setHeading(${heading(at(a).p, at(b).p)})`); }
    if (d === 'faces') return c.to ? face(c.to) : c.with && at(c.with) ? fix(1, `turn ${k} to ${c.with}`, `await ${me}.setHeading(${heading(at(k).p, at(c.with).p)})${c.mutual ? `; await ${e(c.with)}.setHeading(${heading(at(c.with).p, at(k).p)})` : ''}`) : null;
    if (['walks', 'runs'].includes(d) && ped) return again(k, d === 'runs' ? 'run' : 'walk'); if (['drives', 'driveoff'].includes(d)) { const v = car ? k : c.with || take.rows.map(x => x.c[k]?.in).find(x => typeof x === 'string'); return v && cast[v]?.kind === 'vehicle' ? drive(v) : null; }
    if (d === 'stops') return halt(ped ? again(k, 'walk') : drive(k));
    if (d === 'still') return ped ? fix(2, `let ${k} stand still`, `await ${me}.stop({ immediate: true })`) : car ? fix(2, `let ${k} stand`, `{ const c = ${me}, d = await c.driver(); if (d) await d.stop(); else await c.freeze(true); }`) : null;
    // Half a turn and the other half: the game goes the short way round.
    if (d === 'spins' && ped) return fix(2, `let ${k} turn around while it records`, `${free(k)}; await ${me}.stop({ immediate: true })`, `{ const p = ${me}, h = await p.heading(); await sleep(400); for (const by of [90, 180]) { await p.$.TASK_ACHIEVE_HEADING(((h + by) % 360) * Math.PI / 180, 2500); await sleep(1400); } }`);
    // In profile, so that neither hides the other.
    if ((c.moment || ['hugs', 'kisses'].includes(d)) && ped && c.with && cast[c.with]?.kind === 'ped' && at(c.with)) return fix(2, `let ${k} and ${c.with} ${{ hugs: 'hug', kisses: 'kiss' }[d] || 'shake hands'}`, `await ${me}.freeze(false); await ${e(c.with)}.freeze(false); await ${me}.setHeading(${r2((heading(at(k).p, row.cam.pos) + 90) % 360)}); { const two = [${me}, ${e(c.with)}], r = (await anim.pair(...two, ${j({ hugs: 'hug', kisses: 'kiss' }[d] || 'handshake')})).value; if (!r.dict) throw new Error('no clip of it could be played'); await Promise.all(two.map((p, i) => anim.play(p, r.dict, r.clips[i], { durationMs: 600000${take.still ? ', rate: 0, phase: r.contact?.phase ?? 0.5' : ''} }))); } await vision.frame([${me}, ${e(c.with)}])`);
    if (d === 'moves') return car ? drive(k) : ped ? again(k, 'walk') : null;
    // Out of the seat, so somebody has to sit in it first.
    if (d === 'exit' && ped && !take.still) { const v = c.with || take.rows.map(x => x.c[k]?.in).find(x => typeof x === 'string'); return v && cast[v]?.kind === 'vehicle' ? fix(2, `let ${k} get out while it records`, `${free(k)}; await ${me}.$.SET_PED_INTO_VEHICLE(${e(v)}, -1)`, `await sleep(300); await ${me}.getOut()`) : null; }
    const arm = d === 'holds' && ped && !c.with && /\b(pistol|handgun|gun|revolver|rifle|shotgun|knife|machete|bat)\b/.exec(c.text)?.[1]; if (arm) return fix(2, `give ${k} a ${arm}`, `await ${me}.give(${j({ gun: 'pistol', handgun: 'pistol' }[arm] || arm)})`);
    if (d === 'falls' && ped) return fix(2, `let ${k} fall, and record it again`, `${back(k)}; ${free(k)}`, `await ${me}.ragdoll({ seconds: 5 })`);
    if (d === 'enter' && c.with) return fix(2, `let ${k} get in while it records`, back(k), `await ${me}.getIn(${e(c.with)})`);
    // Sits on something: on that, brought along if it is not there, and not on the ground beside it.
    if (d === 'sits' && ped) { const on = claims.find(x => x.kind === 'relation' && x.who === k && ['on', 'at', 'in'].includes(x.rel) && !x.negate && (x.with ? cast[x.with]?.kind === 'object' : thingNamed(x.thing || ''))); if (on?.with) return fix(3, `seat ${k} on ${on.with}`, sit(me, e(on.with))); if (on && on.rel !== 'at') return thing(on.thing, 'on'); }
    if (d === 'stands' && ped) return fix(2, `let ${k} stand`, `await ${me}.unpose(); await ${me}.freeze(false); await ${me}.stop({ immediate: true })`); if (CLIPS[d] && ped) return clip(d, `let ${k} do that`);
    if (d === 'crouches' && ped) return fix(2, `let ${k} crouch`, `await ${me}.crouch(true)`); if (d === 'burns' && me) return fix(2, `set ${k} on fire`, `await ${me}.$.START_ENTITY_FIRE(1000, -1, 0)`);
    return null;
  }
  if (c.kind === 'side') return clip('lies', `lay ${k} on the back`);
  if (kind === 'natural') return car ? drive(k) : /frozen/.test(r.why) ? fix(2, `let ${k} move again`, `await ${me}.unpose(); await ${me}.freeze(false); await ${me}.stop({ immediate: true })`) : ped ? again(k, 'walk') : null;
  if ((c.kind === 'relation' || c.kind === 'some') && at(k)) {
    const o = c.kind === 'some' ? c.of.find(n => n !== k) : c.with; if (!o || !at(o)) return null; const p = at(k).p, q = at(o).p;
    if (c.rel === 'near' || c.rel === 'at') return fix(3, `move ${k} next to ${o}`, put(k, beside(k, o, 0.35), onGround(k)));
    if (c.rel === 'on') { const top = q[2] + cast[o].max[2]; return fix(3, `set ${k} on ${o}`, put(k, q, top - cast[k].min[2])); }
    // What stands in the middle of a table or an umbrella may be its leg: beside that, on the side of the camera.
    if (c.rel === 'under') { const d = flat([row.cam.pos[0] - q[0], row.cam.pos[1] - q[1]]), off = Math.min(reach(k, d) + 0.12, 0.6 * reach(o, d)); return fix(3, `put ${k} under ${o}`, put(k, [q[0] + d[0] * off, q[1] + d[1] * off], onGround(k))); }
    if (c.rel === 'left' || c.rel === 'right') { const s = c.rel === 'left' ? -1 : 1, d = flat(cam.right).map(v => v * s); return fix(3, `move ${k} to the ${c.rel} of ${o}`, put(k, beside(k, o, 0.6, d), onGround(k))); }
    if (c.rel === 'front' || c.rel === 'behind') { const s = c.rel === 'front' ? 1 : -1, own = cast[o].kind === 'vehicle' || Number.isFinite(cast[o].faces) ? (f => { const t = (cast[o].faces || 0) * Math.PI / 180; return [f[0] * Math.cos(t) - f[1] * Math.sin(t), f[0] * Math.sin(t) + f[1] * Math.cos(t)]; })(flat(axesFromRotation(at(o).r).forward)) : flat([row.cam.pos[0] - q[0], row.cam.pos[1] - q[1]]); return fix(3, `move ${k} ${c.rel === 'front' ? 'in front of' : 'behind'} ${o}`, put(k, beside(k, o, 0.6, own.map(v => v * s)), onGround(k))); }
    if (c.rel === 'in' && cast[o].kind === 'vehicle' && ped) return fix(3, `put ${k} in ${o}`, `await ${me}.$.SET_PED_INTO_VEHICLE(${e(o)}, -1)`); void p; return null;
  }
  if (c.kind === 'among' && at(k)) {
    if (c.flank && c.others.length === 2 && c.others.every(at)) { const d = flat(cam.right); return fix(3, `set one on each side of ${k}`, c.others.map((n, i) => { const w = d.map(v => v * (i ? 1 : -1)), p = beside(n, k, 0.25, w); return put(n, p, onGround(n), (heading(p, at(k).p) + (cast[n].kind === 'object' ? 180 : 0)) % 360); }).join('; ')); }
    if (c.rel === 'between' && c.others.length === 2 && c.others.every(at)) { const [a, b] = c.others.map(n => at(n).p); return fix(3, `put ${k} between them`, put(k, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], onGround(k))); }
    if (c.rel === 'around') { const n = c.others.length, far = Math.max(...half(k)) + 0.8; return fix(3, `set them round ${k}`, c.others.map((x, i) => { const a = 360 * i / n, p = ahead(at(k).p, a, far); return put(x, p, onGround(x), (a + 180) % 360); }).join('; ')); }
  }
  // If nobody could be named, the one who fills most of the picture stays.
  if (c.kind === 'alone' && c.but && !c.but.some(n => cast[n]?.handle)) { const size_ = n => Math.max(0, ...m.frames.map(f => { const b = f.who[n]?.box; return f.who[n]?.pixels || (b ? (b[2] - b[0]) * (b[3] - b[1]) * m.w * m.h : 0); })); c = { ...c, but: Object.keys(cast).filter(n => cast[n].kind === c.what && size_(n)).sort((a, b) => size_(b) - size_(a)).slice(0, 1) }; }
  if (c.kind === 'alone') return fix(4, 'send the others away', `await world.clear({ radius: 60, kinds: ${j(c.what === 'vehicle' ? 'vehicles' : 'peds')}, keep: [${Object.keys(cast).filter(n => cast[n].handle && (!c.but || c.but.includes(n))).map(e).join(', ')}] })`);
  // Too few cars or things: more of the same, in one line with those that are there; in the gap if there is one.
  if (c.kind === 'count' && ['=', '>=', undefined].includes(c.how) && ['vehicle', 'object'].includes(c.want?.kind)) {
    const there = c.whoAll.filter(at), n = (c.n || 2) - there.length, one = there[0]; if (!one || n <= 0 || n > 6 || !cast[one].model) return null; let line = there.map(x => at(x).p), d = flat(cam.right); if (line.length > 1) d = flat([line.at(-1)[0] - line[0][0], line.at(-1)[1] - line[0][1]]);
    const wide = 2 * reach(one, d) + (cast[one].kind === 'vehicle' ? 0.9 : 0.15), along = p => p[0] * d[0] + p[1] * d[1], spots = []; line = [...line].sort((a, b) => along(a) - along(b));
    for (let i = 0; i < n; i++) { const g = line.findIndex((p, q) => q && along(p) - along(line[q - 1]) >= 1.8 * wide), p = g > 0 ? line[g].map((v, q) => (v + line[g - 1][q]) / 2) : [line.at(-1)[0] + d[0] * wide, line.at(-1)[1] + d[1] * wide, line.at(-1)[2]]; spots.push(p); line = [...line, p].sort((a, b) => along(a) - along(b)); }
    const h = r2(at(one).r[2]); return fix(4, `bring ${n} more`, spots.map(p => cast[one].kind === 'vehicle' ? `await spawn.vehicle(${j(cast[one].model)}, { at: [${p.map(r2).join(', ')}], heading: ${h}, inside: false })` : `{ const m = await spawn.model(${j(cast[one].model)}, { at: [${p.map(r3).join(', ')}], heading: ${h} }); await m.freeze(true); await m.$.SET_ENTITY_ROTATION([${at(one).r.map(v => r3(v * D)).join(', ')}], 2, true); await vision.settle(m); }`).join('; '));
  }
  if (c.kind === 'count' && c.n) {
    // They come to do what the others do.
    const there = c.whoAll.filter(n => m.frames.some(f => f.who[n]?.drawn)), hidden = c.whoAll.filter(n => !there.includes(n)); if (['=', undefined].includes(c.how) && hidden.length && there.length < c.n) return look('take it from where all of them show');
    const n = c.n - there.length, near = there[0] || c.whoAll[0]; if (n <= 0 || !near || !at(near) || c.want?.kind !== 'ped') return null; const h = at(near).r[2], right = flat(cam.right), way = flat(cam.forward), p = at(near).p;
    // A few more stand beside the others, where nobody hides anybody.
    if (n <= 3) { const x = there.concat(near).map(q => (at(q).p[0] - p[0]) * right[0] + (at(q).p[1] - p[1]) * right[1]), ends = [Math.min(...x), Math.max(...x)], M = ['s_m_x_aa_officeworkermid_00', 's_f_x_aa_officeworkermid_00', 'a_m_m_aa_corporate_formal_mixed_high_00']; return fix(4, `bring ${n} more`, Array.from({ length: n }, (_, i) => { const u = i % 2 ? (ends[0] -= 1.05) : (ends[1] += 1.05); return `await spawn.ped(${j(M[i])}, { at: [${r2(p[0] + right[0] * u)}, ${r2(p[1] + right[1] * u)}, ${r2(p[2])}], heading: ${r2(h)}, hold: true })`; }).join('; ')); }
    return fix(4, `bring ${n} more`, `for (const [i, model] of ${j(Array.from({ length: n }, (_, i) => ['s_f_x_aa_officeworkermid_00', 's_m_x_aa_officeworkermid_00', 'a_m_x_aa_camperrvpark_casual_mixed_mid_00', 'a_m_m_aa_corporate_formal_mixed_high_00'][i % 4]))}.entries()) await spawn.ped(model, { at: [${r2(p[0])} + ${r3(right[0])} * ((i % 4) * 1.1 - 1.6) + ${r3(way[0])} * (1.5 + Math.floor(i / 4) * 1.2), ${r2(p[1])} + ${r3(right[1])} * ((i % 4) * 1.1 - 1.6) + ${r3(way[1])} * (1.5 + Math.floor(i / 4) * 1.2), ${r2(p[2])}], heading: ${r2(h)}, hold: true })`);
  }
  if (c.kind === 'present' && k && /switched to invisible/.test(r.why)) return fix(1, `make ${k} visible`, `await ${me}.appearance({ visible: true })`);
  // Who should be at the wheel and sits elsewhere in the car is brought there, not looked for from the outside.
  const wheel = c.kind === 'present' && ped && claims.find(x => x.wheel && x.who === k && x.with && !x.negate); if (wheel && at(wheel.with) && row.c[k]?.in === wheel.with && row.c[k].seat !== -1) return repairOf({ ...r, kind: 'relation' }, wheel, { take, m, claims });
  if (c.kind === 'present' && k) return look('bring it into the picture');
  return null;
}
const HEX = { red: '#C01018', orange: '#E87010', yellow: '#E8C010', green: '#187028', blue: '#1838C0', purple: '#7020B0', pink: '#E060A0', brown: '#6A4020', black: '#101010', white: '#F0F0F0', grey: '#808080' };
