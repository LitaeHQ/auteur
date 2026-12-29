// What else can be decided about a scene: a face, a gesture, what somebody wears, the light and the colours of the picture,
// how the camera stands and moves, and what looks broken (a glide, a statue, arms straight out, a missing head, a car on its roof).
// Each rests on what the game knows of that frame wherever it knows it; the picture is asked where the game cannot be.
// decide.mjs calls this with its own tools and adds what comes back to the claims it can decide.
import { axesFromRotation, toLocal } from '../modules/spatial.mjs';
import * as px from './pixels.mjs';

export const MORE = {
  crossedYes: 0.3, crossedNo: 0.42, pointYes: 22, pointNo: 42, straight: 0.88, moves: 0.18, stillMs: 0.06, frozenM: 0.004, frozenS: 1.8, slide: 0.62, walkFast: 0.45, popM: 0.45, popPose: 0.45,
  tiny: 0.085, blends: 9, small: 0.12, rollNo: 4, rollYes: 2.5, lowHead: 0.6, greyYes: 2.2, greyNo: 4, darkYes: 58, darkNo: 92, brightYes: 95, brightNo: 60, warmYes: 1.24, warmNo: 1.06, coldYes: 0.95, coldNo: 1.12, face: 0.035,
};
// The moods the game has, by what somebody would call the face.
export const FACES = {
  happy: 'happy excited contented awkwardsmile approving flirtymedium flirtyhigh brave', angry: 'angry furious agitated meleemedium angryinjured disapproving', sad: 'sad', scared: 'scared panic shocked nervous cower underfire panicunderwater',
  surprised: 'shocked wtf', 'eyes closed': 'sleeping eyesclosednoreactions knockout dead semiconscious', tired: 'tired exhausted sleeping', nervous: 'nervous concerned scared cautious panic', calm: 'normal contented', disgusted: 'disgust', drunk: 'drunkmild drunkmedium drunkextreme',
  'in pain': 'injuredmedium injuredextreme angryinjured', bored: 'bored tired', serious: 'normal concentration stoic angry brave', confused: 'wtf curious', flirty: 'flirtymedium flirtyhigh',
};
const has = (list, w) => String(list || '').split(' ').includes(w);
const dist = (a, b) => Math.hypot(...a.map((v, i) => v - b[i])), sub = (a, b) => a.map((v, i) => v - b[i]), dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
const r2 = v => Math.round(v * 100) / 100, median = a => { const s = a.filter(Number.isFinite).sort((x, y) => x - y); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; };
const degrees = c => Math.acos(Math.min(1, Math.max(-1, c))) * 180 / Math.PI, bend = v => (((v % 360) + 540) % 360) - 180;

export function more({ m, say, YES, NO, UNSURE, withPicture, all, now, single, at, isPed, viewOf, project, headingTo, turn, best, T0, T1, speeds }) {
  const { take, frames } = m, L = { ...MORE, ...m.limits }, know = k => (take.extra || {})[k] || {}, G = { basis: ['game'] };
  const mid = () => frames[Math.floor(frames.length / 2)], bonesOf = (r, k) => r.c[k]?.b || null, on = f => ({ basis: ['game'], frame: f });
  const headAt = (f, k) => { const b = f.state?.c[k]?.b; if (!b?.head || !b?.neck) return null; const v = viewOf(f.state.cam, m.w / m.h), q = project(v, b.head); return q ? { q, tall: 0.25 / (q[2] * 2 * v.ty), away: turn(f.state.c[k].r[2], headingTo(f.state.c[k].p, f.state.cam.pos)) } : null; };

  // ---- people ----
  const mood = claim => {
    const k = claim.who, x = know(k), f = best(k) || mid(), h = headAt(f, k);
    if (h && h.away > 105) return say(claim, NO, 'the face is turned away from the camera, so nobody can see it', on(f.i));
    if (!x.mood || !FACES[claim.is]) return say(claim, UNSURE, x.mood ? `the game has no mood called ${claim.is}` : 'the mood was not read', { frame: f.i });
    const fits = has(FACES[claim.is], x.mood), numbers = { mood: x.mood };
    if (fits && (!h || h.tall < L.face)) return say(claim, UNSURE, `the game has them ${x.mood}, but the face is too small in the picture to show it`, { ...on(f.i), numbers });
    if (fits) return withPicture(say(claim, YES, `the game has them ${x.mood}, and the face is towards the camera`, { ...on(f.i), numbers }), k);
    if (x.faceClip) return say(claim, UNSURE, `the mood is ${x.mood}, and a face clip plays over it that the game does not name`, { ...on(f.i), numbers });
    return withPicture(say(claim, NO, `the face the game gives them is "${x.mood}"`, { ...on(f.i), numbers }), k);
  };
  // How fast hands, elbows, head and feet go round the pelvis: walking somewhere does not count.
  const stir = k => {
    const v = now().map(r => bonesOf(r, k)?.pelvis ? { t: r.t, b: bonesOf(r, k) } : null).filter(Boolean); if (v.length < 4) return null;
    let far = 0; const way = {}; for (const n of ['lhand', 'rhand', 'head', 'lfoot', 'rfoot', 'lelbow', 'relbow', 'chest']) { let s = 0; const q = v.filter(x => x.b[n]).map(x => sub(x.b[n], x.b.pelvis)); for (let i = 1; i < q.length; i++) s += dist(q[i], q[i - 1]); for (const p of q) far = Math.max(far, dist(p, q[0])); way[n] = s; }
    const s = (v.at(-1).t - v[0].t) / 1000; return { seconds: s, perS: Math.max(...Object.values(way)) / s, far };
  };
  const hangs = b => b?.lhand && b.rhand && b.pelvis && b.lhand[2] < b.pelvis[2] + 0.06 && b.rhand[2] < b.pelvis[2] + 0.06 && b.chest[2] - b.pelvis[2] > 0.2;
  const gesture = claim => {
    const k = claim.who, d = claim.is, list = now().map(r => bonesOf(r, k)).filter(b => b?.pelvis && b.chest); if (!list.length) return say(claim, UNSURE, 'the bones could not be read');
    const share = test => list.filter(test).length / list.length, f = best(k)?.i ?? 0;
    if (d === 'arms crossed') {
      const v = median(list.map(b => Math.max(dist(b.lhand, b.relbow), dist(b.rhand, b.lelbow)))), numbers = { handToOtherElbowM: r2(v) };
      return withPicture(say(claim, v <= L.crossedYes ? YES : v >= L.crossedNo ? NO : UNSURE, `the hands are ${Math.round(100 * v)} cm from the other arm's elbow`, { ...on(f), numbers }), k);
    }
    if (d === 'points') {
      const arm = b => ['l', 'r'].map(s => { const a = sub(b[s + 'hand'], b[s + 'elbow']), n = dist(b[s + 'hand'], b[s + 'elbow']), out = Math.hypot(b[s + 'hand'][0] - b.chest[0], b[s + 'hand'][1] - b.chest[1]); return { from: b[s + 'elbow'], dir: a.map(v => v / n), out }; });
      if (claim.with) {
        const v = median(now().map(r => { const b = bonesOf(r, k), e = r.c[claim.with]; if (!b?.lhand || !e?.p) return NaN; const c = take.cast[claim.with], up = c.max && !isPed(claim.with) ? (c.max[2] + c.min[2]) / 2 : 0, to = [e.p[0], e.p[1], e.p[2] + up]; return Math.min(...arm(b).filter(a => a.out > 0.35).map(a => { const w = sub(to, a.from), flat = w.map((x, i) => i < 2 ? x : 0); return Math.min(degrees(dot(a.dir, w) / Math.hypot(...w)), degrees((a.dir[0] * flat[0] + a.dir[1] * flat[1]) / Math.max(1e-6, Math.hypot(a.dir[0], a.dir[1]) * Math.hypot(...flat))) + 6); }), 180); }));
        if (v === null) return say(claim, UNSURE, 'where the arm goes could not be read');
        return withPicture(say(claim, v <= L.pointYes ? YES : v >= L.pointNo ? NO : UNSURE, v >= 180 ? 'no arm is stretched out' : `the stretched arm is ${Math.round(v)} degrees off ${claim.with}`, { ...on(f), numbers: { offDeg: Math.round(v) } }), k, claim.with);
      }
      // Up at the sky the hand is over the head and next to nothing out to the side.
      if (claim.way) { const v = median(list.map(b => { const up = arm(b).filter((a, i) => a.out > 0.35 || b[(i ? 'r' : 'l') + 'hand'][2] > b.chest[2] + 0.15).map(a => Math.asin(Math.max(-1, Math.min(1, a.dir[2]))) * 180 / Math.PI); return up.length ? (claim.way === 'up' ? Math.max(...up) : Math.min(...up)) : NaN; })); if (v === null) return withPicture(say(claim, NO, 'no arm is stretched out', on(f)), k); const s = claim.way === 'up' ? v : -v; return withPicture(say(claim, s >= (claim.way === 'up' ? 35 : 12) ? YES : s <= 0 ? NO : UNSURE, `the stretched arm goes ${Math.abs(Math.round(v))} degrees ${v < 0 ? 'down' : 'up'}`, { ...on(f), numbers: { upDeg: Math.round(v) } }), k); }
      const out = share(b => arm(b).some((a, i) => a.out > 0.45 || b[(i ? 'r' : 'l') + 'hand'][2] > b.head?.[2])); return out < 0.2 ? withPicture(say(claim, NO, 'no arm is stretched out', on(f)), k) : say(claim, UNSURE, 'an arm is stretched out; whether that is pointing, an eye has to say', { frame: f });
    }
    if (d === 'hands on hips') { const v = median(list.map(b => Math.max(...['l', 'r'].map(s => Math.hypot(b[s + 'hand'][0] - b.pelvis[0], b[s + 'hand'][1] - b.pelvis[1], b[s + 'hand'][2] - b.pelvis[2] - 0.08))))), out = share(b => ['l', 'r'].every(s => dist(b[s + 'elbow'], b[s + 'hand']) > 0.15 && b[s + 'hand'][2] > b.pelvis[2] - 0.05)); return v <= 0.27 && out > 0.6 ? withPicture(say(claim, YES, 'both hands are at the hips', on(f)), k) : v > 0.45 || out < 0.2 ? withPicture(say(claim, NO, 'the hands are not at the hips', on(f)), k) : say(claim, UNSURE, 'the hands are near the hips', { frame: f }); }
    const plays = take.plays?.[k]?.[d]; if (plays?.clip) return withPicture(say(claim, YES, `the game plays ${plays.clip.split('@').slice(-4).join(' ')} on them`, { ...on(f), numbers: { clip: plays.clip } }), k);
    if (plays?.all && plays.asked >= 5) return withPicture(say(claim, NO, `the game has ${plays.asked} clips of that name, and none of them plays on them`, on(f)), k);
    // The rest has no measure of its own. What the bones do say is when it cannot be: the arms hang, or nothing moves.
    if (claim.arms && share(hangs) > 0.85) return withPicture(say(claim, NO, 'both arms hang down', on(f)), k);
    if (claim.moving && !single) { const s = stir(k); if (s && s.perS < L.moves) return withPicture(say(claim, NO, `nothing of the body moves faster than ${r2(s.perS)} m/s`, { ...on(f), numbers: { fastestLimbMs: r2(s.perS) } }), k); }
    return say(claim, UNSURE, 'what the body does there has no measure here', { frame: f });
  };

  // ---- clothes: what is on, as the game lists it, and the colour of the place where it is worn ----
  const PLACE = { headwear: ['top', 'neck'], tops: ['neck', 'pelvis'], outerwear: ['neck', 'pelvis'], 'one-piece': ['neck', 'knee'], bottoms: ['pelvis', 'shin'], footwear: ['ankle', 'end'] };
  const patchOf = (f, k, group) => {
    const e = f.state?.c[k], b = e?.b, w = f.who[k], span = PLACE[group]; if (!b?.pelvis || !w?.mask || !span) return null; const v = viewOf(f.state.cam, m.w / m.h), y = p => { const q = p && project(v, p); return q ? q[1] : null; };
    const lift = (p, z) => p && [p[0], p[1], p[2] + z], Y = { top: 0, neck: y(lift(b.neck, group === 'headwear' ? 0.14 : -0.02)), pelvis: y(b.pelvis), knee: y(b.lknee), shin: y(b.lknee && b.lfoot && b.lknee.map((x, i) => (x + b.lfoot[i]) / 2)), ankle: y(lift(b.lfoot, 0.1)), end: 1 };
    const [a, z] = span.map(n => Y[n]); if (a === null || z === null || z <= a) return null; const out = Uint8Array.from(w.mask); out.fill(0, 0, Math.max(0, Math.round(a * m.h)) * m.w); out.fill(0, Math.min(m.h, Math.round(z * m.h)) * m.w);
    // The arms hang beside the body and are skin: only what lies within the shoulders counts.
    if (group === 'tops' || group === 'outerwear') { const q = [b.lelbow, b.relbow].map(p => p && project(v, p)?.[0]), c = project(v, b.chest)?.[0]; if (c !== undefined && q.every(Number.isFinite)) { const half = Math.max(0.012, Math.min(0.6 * Math.max(...q.map(x => Math.abs(x - c))), 0.1)); for (let yy = 0; yy < m.h; yy++) for (let x = 0; x < m.w; x++) if (Math.abs(x / m.w - c) > half) out[yy * m.w + x] = 0; } }
    return out;
  };
  const wears = claim => {
    const k = claim.who, list = know(k).wears, f = best(k) || mid(), here = { frame: f.i }; if (!list) return say(claim, UNSURE, 'what they wear was not read', here);
    const fit = list.filter(x => claim.classes.includes(x.class)), numbers = { wears: list.filter(x => x.class).map(x => [x.colour, x.class].filter(Boolean).join(' ')).slice(0, 12) };
    if (!fit.length) {
      const shown = list.some(x => x.class && x.group === claim.group), sure = shown || ['headwear', 'eyewear'].includes(claim.group);
      return sure ? say(claim, NO, `the game has no ${claim.garment} on them${shown ? `, but ${list.filter(x => x.group === claim.group).map(x => x.class).join(' and ')}` : ''}`, { ...on(f.i), numbers }) : say(claim, UNSURE, `the game's list of what they wear names no ${claim.garment}, and holds pieces without a name`, { ...here, numbers });
    }
    if (!claim.colour) return withPicture(say(claim, YES, `the game has ${/s$/.test(claim.garment) ? '' : 'a '}${claim.garment} on them`, { ...on(f.i), numbers }), k);
    const said = fit.map(x => x.colour).filter(Boolean), mask = patchOf(f, k, claim.group), n = mask ? mask.reduce((a, v) => a + v, 0) : 0;
    if (n >= 60) {
      const pic = m.pic(f.file), s = px.coloursIn(pic, mask, ['black', 'white', 'grey'].includes(claim.colour) ? px.lightOf(pic) : undefined).shares, want = s[claim.colour], near = Math.max(0, ...px.NEAR[claim.colour].map(c => s[c])), top = Object.entries(s).sort((a, b) => b[1] - a[1])[0], tone = px.tonesIn(pic, mask); numbers.share = r2(want); numbers.most = `${top[0]} ${r2(top[1])}`;
      const o = { basis: ['picture', 'game'], frame: f.i, numbers }, names = said.length && said.some(c => c === claim.colour || (c === 'navy' && claim.colour === 'blue') || (c === 'beige' && claim.colour === 'brown'));
      const light = claim.colour === 'white' ? s.white + s.grey >= 0.45 && tone.p80 >= 140 : claim.colour === 'black' ? s.black + 0.5 * s.grey >= 0.45 && tone.median < 75 : claim.colour === 'grey' ? s.grey >= 0.4 : want >= 0.3 && want >= near;
      const deep = names && !['black', 'white', 'grey'].includes(claim.colour) && tone.median < 70 && ['black', 'brown', claim.colour, ...px.NEAR[claim.colour]].includes(top[0]);  // a dark shade: the game's name for it decides
      if (deep) return say(claim, YES, `it is a dark ${claim.colour} by the shop's name, and the picture does not say otherwise`, o);
      const never = claim.colour === 'white' ? tone.p80 < 90 || 1 - s.white - s.grey > 0.7 : claim.colour === 'black' ? tone.median > 110 : want < 0.06 && near < 0.25;
      if (light && (names || !said.length)) return say(claim, YES, `${Math.round(100 * want)}% of where it is worn looks ${claim.colour}`, o);
      if ((never && !names) || (said.length && !names && want < 0.08 && !['black', 'white', 'grey'].includes(claim.colour))) return say(claim, NO, `where it is worn most looks ${top[0]}`, o);
      return say(claim, UNSURE, `where it is worn ${Math.round(100 * want)}% looks ${claim.colour} and most ${top[0]}${said.length ? `; the shop calls it ${said.join(' and ')}` : ''}`, o);
    }
    return say(claim, UNSURE, `${claim.garment} is on; its colour cannot be measured here`, { ...here, numbers });
  };

  // ---- vehicles: what stands open, what is lit, how dirty ----
  const part = claim => {
    const x = know(claim.who), f = best(claim.who)?.i ?? 0;
    if (claim.piece === 'lights') return typeof x.lights !== 'boolean' ? say(claim, UNSURE, 'whether the lights are on was not read', { frame: f }) : withPicture(say(claim, x.lights === claim.open ? YES : NO, `its headlights are ${x.lights ? 'on' : 'off'}`, on(f)), claim.who);
    if (claim.piece === 'dirt') return !Number.isFinite(x.dirt) ? say(claim, UNSURE, 'how dirty it is was not read', { frame: f }) : withPicture(say(claim, claim.open ? (x.dirt >= 0.55 ? YES : x.dirt <= 0.25 ? NO : UNSURE) : x.dirt <= 0.15 ? YES : x.dirt >= 0.45 ? NO : UNSURE, `the game has it ${Math.round(100 * x.dirt)}% dirty`, { ...on(f), numbers: { dirt: r2(x.dirt) } }), claim.who);
    const d = x.doors, names = claim.piece === 'doors' ? Object.keys(d || {}).filter(n => !['hood', 'trunk'].includes(n)) : [claim.piece]; if (!d || !names.length || names.some(n => !Number.isFinite(d[n]))) return say(claim, UNSURE, `whether the ${claim.piece} is open was not read`, { frame: f });
    const open = names.filter(n => d[n] > 0.35), shut = names.filter(n => d[n] < 0.08), ok = claim.open ? (claim.every ? open.length === names.length : open.length > 0) : shut.length === names.length, not = claim.open ? (claim.every ? shut.length > 0 : shut.length === names.length) : open.length > 0;
    return withPicture(say(claim, ok ? YES : not ? NO : UNSURE, `open: ${open.join(', ') || 'none'}; shut: ${shut.join(', ') || 'none'}`, { ...on(f), numbers: d }), claim.who);
  };

  // ---- the light and the colours of the whole picture ----
  let seen = null; const looks = () => {
    if (seen) return seen; const d = m.pic(mid().file), t = px.tonesIn(d); let c = 0, n = 0; const s = [0, 0, 0];
    for (let i = 0; i < d.px.length; i += 4 * d.channels) { const a = [d.px[i], d.px[i + 1], d.px[i + 2]]; c += Math.max(...a) - Math.min(...a); for (let k = 0; k < 3; k++) s[k] += a[k]; n++; }
    return seen = { colourfulness: r2(c / n), median: t.median, p95: t.p95, warmth: r2(s[0] / Math.max(1, s[2])) };
  };
  const light = claim => {
    const v = looks(), f = mid().i, o = { basis: ['picture'], frame: f, numbers: v }, w = take.world || {};
    if (claim.is === 'black and white') { const c = r2(px.manyColoured(m.pic(mid().file))); return say(claim, c <= L.greyYes ? (v.p95 >= 60 ? YES : UNSURE) : c >= L.greyNo ? NO : UNSURE, c <= L.greyYes ? 'it has no colour but one tint' : `its colours lie ${c} of 255 off one tint`, { ...o, numbers: { ...v, colours: c } }); }
    // A picture without colour but one tint, by day, had it taken out.
    if (claim.is === 'full colour') { const c = r2(px.manyColoured(m.pic(mid().file))); return say(claim, c >= L.greyNo ? YES : c <= L.greyYes && v.p95 >= 60 ? NO : UNSURE, `its colours lie ${c} of 255 off one tint`, { ...o, numbers: { ...v, colours: c } }); }
    if (claim.sun && !w.inside && /(^|_)(CLOUDS|OVERCAST|OVERCASTDARK|RAIN|DRIZZLE|THUNDER|THUNDERSTORM|SHOWER|HURRICANE|FOG|MISTY)$/i.test(w.weather || '')) return say(claim, NO, `no sun comes through: the weather is ${w.weather}`, { ...o, basis: ['game'] });
    if (claim.sun && v.median > L.brightNo && !/(^|_)(SUNNY|HIGHPRESSURE|CLEAR)$/i.test(w.weather || '')) return say(claim, UNSURE, `whether the sun comes through is not known: the weather is ${w.weather || 'not known'}`, o);
    if (claim.is === 'dark') return say(claim, v.median <= L.darkYes ? YES : v.median >= L.darkNo ? NO : UNSURE, `half of the picture lies under ${v.median} of 255`, o);
    if (claim.is === 'bright') return say(claim, v.median >= L.brightYes ? YES : v.median <= L.brightNo ? NO : UNSURE, `half of the picture lies over ${v.median} of 255`, o);
    if (claim.is === 'warm') return say(claim, v.warmth >= L.warmYes ? YES : v.warmth <= L.warmNo ? NO : UNSURE, `red is ${v.warmth} times blue`, o);
    if (claim.is === 'cold') return say(claim, v.warmth <= L.coldYes ? YES : v.warmth >= L.coldNo ? NO : UNSURE, `red is ${v.warmth} times blue`, o);
    if (claim.is === 'fog') { const is = /FOG|MIST|HAZE|SMOG/i.test(w.weather || ''); return say(claim, !w.weather || w.inside ? UNSURE : is ? YES : NO, `the weather is ${w.weather || 'not known'}`, { ...o, basis: ['game'] }); }
    return say(claim, UNSURE, 'a mood of a picture has no measure here', { frame: f });
  };

  // ---- the camera ----
  const camOf = r => ({ pos: r.cam.pos, pitch: bend(r.cam.rot[0]), roll: bend(r.cam.rot[1]), yaw: r.cam.rot[2], fov: r.cam.fov });
  const angle = claim => { const p = median(now().map(r => camOf(r).pitch)), o = { ...on(mid().i), numbers: { pitchDeg: r2(p) } }, up = claim.is === 'above'; return say(claim, up ? (p <= -30 ? YES : p >= -16 ? NO : UNSURE) : p >= 8 ? YES : p <= 0 ? NO : UNSURE, `the camera looks ${Math.abs(Math.round(p))} degrees ${p < 0 ? 'down' : 'up'}`, o); };
  const level = claim => { const r = median(now().map(x => Math.abs(camOf(x).roll))), steep = Math.abs(median(now().map(x => camOf(x).pitch))) > 60; return say(claim, steep || r <= L.rollYes ? YES : r >= L.rollNo ? NO : UNSURE, steep ? 'it looks straight down or up: there is no horizon' : `the horizon hangs by ${r2(r)} degrees`, { ...on(mid().i), numbers: { rollDeg: r2(r) } }); };
  const camera = claim => {
    if (single) return say(claim, UNSURE, 'one picture cannot show how the camera moves: record a clip');
    const v = all.map(r => ({ t: r.t, ...camOf(r), to: claim.with && r.c[claim.with]?.p })), a = v[0], z = v.at(-1); let way = 0, swept = 0, about = 0; for (let i = 1; i < v.length; i++) { way += dist(v[i].pos, v[i - 1].pos); swept += bend(v[i].yaw - v[i - 1].yaw); if (v[i].to) about += bend(headingTo(v[i].to, v[i].pos) - headingTo(v[i - 1].to, v[i - 1].pos)); }
    const d0 = a.to && dist(a.pos, a.to), d1 = z.to && dist(z.pos, z.to), o = { ...on(frames.length - 1), numbers: { wayM: r2(way), turnedDeg: Math.round(swept), ...(a.to ? { fromM: r2(d0), toM: r2(d1), roundDeg: Math.round(about) } : {}) } }, d = claim.is;
    if (d === 'still') return say(claim, way < 0.08 && Math.abs(swept) < 1 ? YES : way > 0.3 || Math.abs(swept) > 4 ? NO : UNSURE, `it goes ${r2(way)} m and turns ${Math.round(swept)} degrees`, o);
    if (d === 'pans') return say(claim, Math.abs(swept) >= 10 && way < 1 ? YES : Math.abs(swept) < 3 ? NO : UNSURE, `it turns ${Math.round(swept)} degrees`, o);
    if (d === 'rises' || d === 'sinks') { const up = (z.pos[2] - a.pos[2]) * (d === 'rises' ? 1 : -1); return say(claim, up > 0.6 && up > 0.4 * way ? YES : up < 0.2 ? NO : UNSURE, `it goes ${r2(Math.abs(z.pos[2] - a.pos[2]))} m ${z.pos[2] < a.pos[2] ? 'down' : 'up'}`, o); }
    if (d === 'moves') return say(claim, way > 0.8 ? YES : way < 0.2 ? NO : UNSURE, `it goes ${r2(way)} m`, o);
    if (!a.to) return say(claim, UNSURE, 'what it moves about is not one of the cast', o);
    // Nearer by going there or through the lens: what counts is how much larger they get.
    if (d === 'in' || d === 'out') { const wide = c => Math.tan((c.fov || 45) * Math.PI / 360), lens = wide(z) / wide(a), g = d1 / d0 * lens, k = d === 'in' ? g : 1 / g; return say(claim, k <= 0.8 ? YES : k >= 0.95 ? NO : UNSURE, `from ${r2(d0)} to ${r2(d1)} m of ${claim.with}${Math.abs(lens - 1) > 0.03 ? `, and the lens from ${r2(a.fov)} to ${r2(z.fov)} degrees` : ''}`, o); }
    if (d === 'circles') return say(claim, Math.abs(about) >= 45 ? YES : Math.abs(about) <= 15 ? NO : UNSURE, `it goes ${Math.round(Math.abs(about))} degrees round ${claim.with}`, o);
    // It goes along: who is followed goes somewhere, and stays in the picture all the way.
    if (d === 'follows') {
      const v_ = v.filter(x => x.to), gone = v_.length > 1 ? dist(v_[0].to, v_.at(-1).to) : 0, held = frames.filter(q => { const b = q.who[claim.with]?.box; return b && (b[0] + b[2]) / 2 > 0.1 && (b[0] + b[2]) / 2 < 0.9; }).length / frames.length;
      if (gone < 0.8) return say(claim, UNSURE, `${claim.with} goes nowhere to be followed`, o); const moved = way > 0.3 * gone || Math.abs(swept) > 6;
      return say(claim, !moved ? NO : held >= 0.85 ? YES : held < 0.6 ? NO : UNSURE, moved ? `it goes ${r2(way)} m and turns ${Math.round(swept)} degrees; ${claim.with} is in the picture ${Math.round(100 * held)}% of the time` : 'it stands still', o);
    }
    if (d === 'past') return say(claim, way > 0.8 ? YES : way < 0.2 ? NO : UNSURE, `it goes ${r2(way)} m`, o);
    return say(claim, UNSURE, 'that move has no measure here', o);
  };

  // ---- what stands among others ----
  const flat = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const among = claim => {
    const r = now()[Math.floor(now().length / 2)], p = r.c[claim.who]?.p, them = claim.others.map(n => r.c[n]?.p).filter(Boolean); if (!p || !them.length) return say(claim, UNSURE, 'not all of them are there');
    // On each side of it: seen from it, one is over there and the other opposite.
    if (claim.flank && them.length === 2) { const a = Math.abs(bend(headingTo(p, them[0]) - headingTo(p, them[1]))); return withPicture(say(claim, a >= 135 ? YES : a <= 100 ? NO : UNSURE, `seen from it they stand ${Math.round(a)} degrees apart`, { ...on(0), numbers: { apartDeg: Math.round(a) } }), claim.who); }
    if (claim.rel === 'between') { if (them.length !== 2) return say(claim, UNSURE, 'between needs two'); const [a, b] = them, d = [b[0] - a[0], b[1] - a[1]], n = d[0] ** 2 + d[1] ** 2, u = ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / Math.max(1e-6, n), side = Math.abs((p[0] - a[0]) * d[1] - (p[1] - a[1]) * d[0]) / Math.max(1e-3, Math.sqrt(n)); return withPicture(say(claim, u > 0.15 && u < 0.85 && side < Math.max(1, 0.35 * Math.sqrt(n)) ? YES : u < 0.02 || u > 0.98 ? NO : UNSURE, `at ${Math.round(100 * u)}% of the way from one to the other, ${r2(side)} m aside`, { ...on(0), numbers: { along: r2(u), asideM: r2(side) } }), claim.who); }
    // Round something: near it, and not all on one side.
    const far = them.map(q => flat(q, p)), dirs = them.map(q => headingTo(p, q)).sort((a, b) => a - b), gap = Math.max(...dirs.map((d, i) => ((dirs[(i + 1) % dirs.length] - d) + 360) % 360 || 360)); return withPicture(say(claim, Math.max(...far) < 3.5 && gap <= 200 ? YES : Math.max(...far) > 6 || gap > 260 ? NO : UNSURE, `${them.length} within ${r2(Math.max(...far))} m, the largest open side ${Math.round(gap)} degrees`, { ...on(0), numbers: { farthestM: r2(Math.max(...far)), openDeg: Math.round(gap) } }), claim.who);
  };

  // ---- taken for granted: the subject is there to be seen ----
  const size = claim => { const k = claim.who, f = best(k) || frames.find(f => f.who[k]?.box); if (!f) return say(claim, UNSURE, 'it is not in the picture'); const b = f.who[k].shape?.box || f.who[k].box, v = Math.max(b[2] - b[0], b[3] - b[1]) * (take.cast[k].animal || !['ped', 'vehicle'].includes(take.cast[k].kind) ? 1.8 : 1); return say(claim, v < L.tiny ? NO : v >= L.small ? YES : UNSURE, `it takes ${Math.round(100 * v)}% of the picture${v < L.tiny ? ': too small to see what it is' : ''}`, { basis: ['picture', 'game'], frame: f.i, numbers: { size: r2(v) } }); };
  // Dark clothes before a dark wall: it is there, and nobody finds it.
  const apart = claim => { const k = claim.who, f = best(k); if (!f) return say(claim, UNSURE, 'its pixels are not known', { frame: 0 }); const v = px.outline(m.pic(f.file), f.who[k].mask, m.w, m.h); if (!v) return say(claim, UNSURE, 'it is too small to look at its outline', { frame: f.i }); const o = { basis: ['picture'], frame: f.i, numbers: { atTheEdge: Math.round(v.median) } }; return v.median < L.blends && v.upper < 2 * L.blends ? say(claim, NO, `at its outline it differs from what is behind it by only ${Math.round(v.median)} of 255`, o) : say(claim, YES, `at its outline it differs from what is behind it by ${Math.round(v.median)} of 255`, o); };
  const headroom = claim => { const k = claim.who, f = best(k) || mid(), h = headAt(f, k); if (!h) return say(claim, UNSURE, 'where the head is was not read'); const y = h.q[1], low = f.who[k]?.points, cut = low ? 1 - low.inFrame / Math.max(1, low.all) : 0; return say(claim, y > L.lowHead && cut > 0.3 ? NO : YES, y > L.lowHead && cut > 0.3 ? `the head is at ${Math.round(100 * y)}% of the height, with nothing but background over it, and the body is cut off below` : `the head is at ${Math.round(100 * y)}% of the height`, { ...on(f.i), numbers: { head: r2(y) } }); };
  const lens = claim => {
    const k = claim.who, c = take.cast[k]; for (const f of frames) { const e = f.state?.c[k], cam = f.state?.cam.pos; if (!e?.p) continue;
      if (isPed(k)) { const near = Math.min(...Object.values(e.b || {}).map(p => dist(p, cam))); if (near < 0.22) return say(claim, NO, `the camera is ${Math.round(100 * near)} cm from the body: it cuts into it`, on(f.i)); continue; }
      if (!c.min) continue; const l = toLocal({ pos: e.p, ...axesFromRotation(e.r) }, cam), in_ = l.every((v, i) => v > c.min[i] + 0.12 && v < c.max[i] - 0.12); if (in_) return say(claim, NO, `the camera is inside ${k}`, on(f.i)); }
    return say(claim, YES, 'the camera is outside of it', on(0));
  };

  // ---- taken for granted: nothing looks broken ----
  const posed = claim => {
    // Upright, that is: who lies there may have the arms anywhere.
    const k = claim.who, straight = b => b.head && b.pelvis && b.head[2] - b.pelvis[2] > 0.4 && ['l', 'r'].every(s => { const h = b[s + 'hand'], e = b[s + 'elbow'], c = b.chest; if (!h || !e || !c) return false; const out = Math.hypot(h[0] - c[0], h[1] - c[1]), arm = dist(h, e) + dist(e, c); return out > 0.55 && out / arm > L.straight && Math.abs(h[2] - c[2]) < 0.3; }) && dot(sub(b.lhand, b.chest), sub(b.rhand, b.chest)) < -0.2, wide = b => { if (!b.lelbow || !b.relbow || !b.head || !b.pelvis || b.head[2] - b.pelvis[2] < 0.4) return false; const tall = b.head[2] - b.pelvis[2], level = (e, h) => Math.abs(h[2] - e[2]) < 0.35 * dist(h, e); return dist(b.lhand, b.rhand) > 2.2 * tall && level(b.lelbow, b.lhand) && level(b.relbow, b.rhand) && [b.lhand, b.rhand].every(h => h[2] > b.chest[2] - 0.1 && h[2] < b.head[2]); }, list = now().map(r => bonesOf(r, k)).filter(b => b?.chest && b.lhand); if (!list.length) return say(claim, UNSURE, 'the bones could not be read');
    const n = list.filter(b => straight(b) || wide(b)).length / list.length; return n > 0.7 ? withPicture(say(claim, NO, 'both arms are straight out to the sides: a body that plays no animation', on(best(k)?.i ?? 0)), k) : say(claim, YES, 'the body is in a pose of its own', on(0));
  };
  const complete = claim => {
    const k = claim.who, x = know(k), f = best(k), o = on(f?.i ?? 0);
    if (Number.isFinite(x.alpha) && x.alpha < 250) return withPicture(say(claim, NO, `it is see-through: ${Math.round(x.alpha / 2.55)}% of it is drawn`, { ...o, numbers: { alpha: x.alpha } }), k);
    if (x.drawn === false) return say(claim, NO, 'the game has not loaded what it looks like yet', o);
    if (take.cast[k].kind === 'vehicle') return x.burst ? withPicture(say(claim, NO, 'a tyre is flat', o), k) : say(claim, YES, 'its tyres are whole', o);
    // In a clip the picture and the reading are a moment apart: somebody who runs is no longer quite where the bones say.
    if (!single && speeds(k).some(x => x.v > 0.4)) return say(claim, YES, 'it moves too much to look for the head', o);
    if (!isPed(k) || take.cast[k].animal || !f?.who[k].mask) return say(claim, YES, 'it is drawn in full', o);
    // The head stands a hand's breadth over its bone. Is it drawn there, while the chest is?
    const b = f.state.c[k].b, h = headAt(f, k); if (!b?.head || !b.neck || !b.chest || !h || h.tall * m.h < 9) return say(claim, YES, 'too small to look for the head', o);
    const v = viewOf(f.state.cam, m.w / m.h), up = sub(b.head, b.neck), n = Math.max(0.01, Math.hypot(...up)), over = d => b.head.map((q, i) => q + up[i] / n * d), spots = [over(0.05), over(0.12)].map(p => project(v, p)), rad = Math.max(1, Math.round(h.tall * m.h * 0.12)), inside = q => q && q[0] > 0.01 && q[0] < 0.99 && q[1] > 0.01 && q[1] < 0.99;
    if (!spots.every(inside)) return say(claim, YES, 'the head is outside the picture', o); const drawn = spots.map(q => px.patch(f.who[k].mask, m.w, m.h, q, rad)), chest = px.patch(f.who[k].mask, m.w, m.h, project(v, b.chest), rad), blocked = f.who[k].points?.list?.slice(0, 2).some(p => p.seen === false), numbers = { headDrawn: r2(drawn[0]), topDrawn: r2(drawn[1]), chestDrawn: r2(chest) };
    // At night hiding a dark head changes nothing in the picture either.
    if (drawn[1] < 0.15 && drawn[0] < 0.5 && px.tonesIn(m.pic(f.file), f.who[k].mask).p95 < 60) return say(claim, UNSURE, 'too dark to look for the head', { frame: f.i, numbers });
    return drawn[1] < 0.15 && drawn[0] < 0.5 && chest > 0.6 && !blocked ? say(claim, NO, 'where the head should be nothing of it is drawn', { basis: ['picture', 'game'], frame: f.i, numbers }) : say(claim, YES, 'the head is there', { ...o, numbers });
  };
  const over = claim => {
    const k = claim.who, up = r => r.c[k]?.r ? axesFromRotation(r.c[k].r).up[2] : null, v = median(now().map(up).filter(x => x !== null)); if (v === null) return say(claim, UNSURE, 'how it lies was not read');
    // How a thing lies in its own model is not known: a vehicle's is.
    const sure = m.take.cast[k].kind === 'vehicle', yes = claim.is === 'upside' ? v < -0.6 : Math.abs(v) < 0.5, no = claim.is === 'upside' ? v > -0.2 : Math.abs(v) > 0.8;
    // Turned over it still lies on something: the rays under it tell how much air there is.
    const air = (m.take.probes || []).map(p => p.c[k]?.gap?.least).find(Number.isFinite) ?? null;
    if (sure && yes && !(air !== null && air < 0.15)) return say(claim, air !== null && air > 0.3 ? NO : UNSURE, air === null ? 'it is turned over, and whether it lies on the ground was not measured' : `it is turned over, but hangs ${r2(air)} m above the ground`, { ...on(best(k)?.i ?? 0), numbers: { tiltDeg: Math.round(degrees(v)), airM: r2(air ?? 0) } });
    return withPicture(say(claim, sure && yes ? YES : sure && no ? NO : UNSURE, `it is tilted by ${Math.round(degrees(v))} degrees`, { ...on(best(k)?.i ?? 0), numbers: { tiltDeg: Math.round(degrees(v)) } }), k);
  };
  const upright = claim => { const k = claim.who, up = r => r.c[k]?.r ? axesFromRotation(r.c[k].r).up[2] : null, v = median(now().map(up).filter(x => x !== null)); if (v === null) return say(claim, UNSURE, 'how it stands was not read'); return withPicture(say(claim, v < 0.5 ? NO : v > 0.8 ? YES : UNSURE, v < -0.5 ? 'it is upside down' : v < 0.5 ? 'it lies on its side' : 'it stands upright', { ...on(best(k)?.i ?? 0), numbers: { tiltDeg: Math.round(degrees(v)) } }), k); };

  // ---- taken for granted in a clip: it moves as such things move ----
  const natural = claim => {
    const k = claim.who; if (single) return say(claim, UNSURE, 'one picture cannot show how it moves');
    const v = speeds(k), rows = now().filter(r => r.c[k]?.p), out = r => !r.c[k].in; if (v.length < 6) return say(claim, UNSURE, 'too short to measure movement');
    // A jump: farther between two readings than it went before and after, and not a step the readings missed.
    const step = i => { const dt = (rows[i].t - rows[i - 1].t) / 1000, d = dist(rows[i].c[k].p, rows[i - 1].c[k].p); return { dt, d, v: d / Math.max(0.004, dt) }; };
    // Through a car door the game moves somebody in one step, and who is put on their mark stands there before it begins.
    const seat = rows.filter(r => r.c[k].in || r.c[k].entering).map(r => r.t), door = t => seat.some(x => Math.abs(x - t) < 2500), mark = i => rows[i].t - T0 < 700 && step(i - 1).v < 0.3;
    for (let i = 2; i + 1 < rows.length; i++) { const a = step(i - 1), b = step(i), c = step(i + 1), usual = Math.max(a.v, c.v, isPed(k) ? 1 : 2); if (b.d > L.popM && b.d > 2.5 * usual * Math.max(b.dt, 0.03) && b.dt < 0.6 && !door(rows[i].t) && !mark(i)) return say(claim, NO, `it jumps ${r2(b.d)} m from one moment to the next`, { ...on(at(rows[i].t)), numbers: { jumpM: r2(b.d), inMs: Math.round(1000 * b.dt) } }); }
    const going = v.filter(x => x.v > (isPed(k) ? L.walkFast : 1.2));
    if (!isPed(k)) {
      if (take.cast[k].kind !== 'vehicle' || !/^(car|truck|van|bus|motorcycle|bicycle)$/.test(take.cast[k].type || 'car') || going.length < 5) return say(claim, YES, 'nothing about its movement is out of the ordinary', on(0));
      const side = []; for (let i = 3; i + 3 < rows.length; i++) { const d = sub(rows[i + 3].c[k].p, rows[i - 3].c[k].p), n = Math.hypot(d[0], d[1]); if (n > 0.35) side.push(Math.abs(dot(d, axesFromRotation(rows[i].c[k].r).right)) / n); }
      const s = median(side), spin = (take.probes || []).map(p => p.c[k]?.spin).filter(Number.isFinite), idle = spin.length > 2 && spin.filter(x => x < 0.3).length > 0.7 * spin.length;
      if (s !== null && s > 0.7) return withPicture(say(claim, NO, 'it slides sideways', { ...on(at(rows[rows.length >> 1].t)), numbers: { sideways: r2(s) } }), k); if (idle && going.length > 0.5 * v.length) return withPicture(say(claim, NO, 'it moves, and its wheels do not turn', on(at(rows[rows.length >> 1].t))), k);
      return say(claim, YES, 'it goes where its wheels point', on(0));
    }
    // On foot one foot stands still on the ground at any moment. Feet that both go along with the body slide.
    const s = stir(k), feet = []; for (let i = 2; i < rows.length; i++) { const a = rows[i - 2], b = rows[i], dt = (b.t - a.t) / 1000, p = bonesOf(a, k), q = bonesOf(b, k); if (!p?.lfoot || !q?.lfoot || !p.rfoot || !q.rfoot || dt <= 0 || !out(a) || !out(b) || dt > 0.35) continue; const g = n => Math.hypot(q[n][0] - p[n][0], q[n][1] - p[n][1]) / dt; feet.push({ body: flat(q.pelvis, p.pelvis) / dt, least: Math.min(g('lfoot'), g('rfoot')), most: Math.max(g('lfoot'), g('rfoot')) }); }
    const walk = feet.filter(x => x.body > L.walkFast), where = at(rows[rows.length >> 1].t);
    if (walk.length >= 5 && !take.cast[k].animal) { const share = median(walk.map(x => x.least / x.body)); if (share > L.slide) return withPicture(say(claim, NO, `it glides: even the slower foot goes at ${Math.round(100 * share)}% of the speed of the body`, { ...on(where), numbers: { footSpeedShare: r2(share) } }), k); }
    else if (feet.length >= 8) { const swing = median(feet.map(x => x.most)), pace = median(feet.map(x => x.body)); if (swing > 0.9 && pace < 0.25 && stepping(rows, k)) return withPicture(say(claim, NO, 'it walks on the spot: the legs go and the body stays', { ...on(where), numbers: { footMs: r2(swing), bodyMs: r2(pace) } }), k); }
    if (s && s.seconds >= L.frozenS && s.far < L.frozenM && !rows.some(r => r.c[k].in)) return withPicture(say(claim, NO, 'nothing of the body moves, not even a breath: frozen like a statue', { ...on(where), numbers: { largestMoveM: Math.round(s.far * 1e4) / 1e4 } }), k);
    return say(claim, YES, walk.length >= 5 ? 'its feet stand while the body goes over them' : 'it moves as somebody alive does', on(0));
  };
  // Left and right foot ahead by turns, along where the body looks.
  const stepping = (rows, k) => { let n = 0, was = 0; for (const r of rows) { const b = bonesOf(r, k); if (!b?.lfoot || !b.rfoot) continue; const f = axesFromRotation(r.c[k].r).forward, d = dot(sub(b.lfoot, b.rfoot), f), s = d > 0.18 ? 1 : d < -0.18 ? -1 : 0; if (s && s !== was) { if (was) n++; was = s; } } return n >= 2; };
  const smooth = claim => {
    if (single || (take.path || all).length < 8) return say(claim, UNSURE, 'too short to see how the camera moves');
    const v = (take.path || all).map(r => ({ t: r.t, ...camOf(r) })), step = i => { const dt = Math.max(0.004, (v[i].t - v[i - 1].t) / 1000); return { d: dist(v[i].pos, v[i - 1].pos), turn: Math.hypot(bend(v[i].yaw - v[i - 1].yaw), v[i].pitch - v[i - 1].pitch), dt }; };
    // How fast it goes is taken over a third of a second on each side: the game moves a camera in steps of a few frames,
    // and between two readings can lie a pause in which it simply went on.
    const steps = v.map((_, i) => i ? step(i) : null), run = (i, by) => { let d = 0, turn = 0, t = 0; for (let k = i; k > 0 && k < v.length && t < 0.35; k += by) { d += steps[k].d; turn += steps[k].turn; t += steps[k].dt; } return t ? { d: d / t, turn: turn / t } : { d: 0, turn: 0 }; };
    for (let i = 2; i + 1 < v.length; i++) { const a = run(i - 1, -1), b = steps[i], c = run(i + 1, 1), pace = Math.max(a.d, c.d, 0.6), spin = Math.max(a.turn, c.turn, 8); if ((b.d > 0.35 && b.d > 3 * pace * Math.max(b.dt, 0.03)) || (b.turn > 9 && b.turn > 3 * spin * Math.max(b.dt, 0.03))) return say(claim, NO, `the camera jumps ${r2(b.d)} m and ${Math.round(b.turn)} degrees from one moment to the next`, { ...on(at(v[i].t)), numbers: { jumpM: r2(b.d), turnDeg: Math.round(b.turn) } }); }
    return say(claim, YES, 'the camera does not jump', on(0));
  };
  // Which side of a lying body is up: across the hips and along the back gives where the chest points.
  const side = claim => {
    const v = median(now().map(r => { const b = bonesOf(r, claim.who); if (!b?.lelbow || !b.relbow || !b.pelvis || !b.head) return NaN; const a = sub(b.rknee && b.lknee ? b.rknee.map((x, i) => x + b.relbow[i]) : b.relbow, b.lknee && b.rknee ? b.lknee.map((x, i) => x + b.lelbow[i]) : b.lelbow), up = sub(b.neck || b.head, b.pelvis), f = [up[1] * a[2] - up[2] * a[1], up[2] * a[0] - up[0] * a[2], up[0] * a[1] - up[1] * a[0]], n = Math.hypot(...f), lying = Math.abs(up[2]) / Math.hypot(...up) < 0.6; return lying ? f[2] / Math.max(1e-6, n) : NaN; }));
    if (v === null) return say(claim, NO, 'it does not lie', on(0)); const is = v > 0.6 ? 'back' : v < -0.6 ? 'front' : Math.abs(v) < 0.4 ? 'side' : null, o = { ...on(best(claim.who)?.i ?? 0), numbers: { chestUp: r2(v) } };
    return withPicture(say(claim, is === null ? UNSURE : is === claim.is ? YES : NO, is ? `it lies on its ${is}` : 'half on its side', o), claim.who);
  };
  const water = claim => { const d = Object.keys(take.cast).map(k => know(k).waterM).filter(x => x !== undefined); if (!d.length) return say(claim, UNSURE, 'water was not looked for'); const n = Math.min(...d.map(x => x ?? 99)); return say(claim, n <= 20 ? YES : n > 30 ? NO : UNSURE, n < 99 ? `the nearest water is ${Math.round(n)} m away` : 'there is no water within 40 m', { ...on(0), numbers: { waterM: n < 99 ? r2(n) : null } }); };
  // Several in a row: one line goes through them, and they stand apart along it.
  const inrow = claim => {
    const r = now()[0], p = claim.all.map(k => r?.c[k]?.p).filter(Boolean); if (p.length < 3) return say(claim, UNSURE, 'where they all stand could not be read');
    let far = [p[0], p[1]]; for (const a of p) for (const b of p) if (dist(a, b) > dist(...far)) far = [a, b]; const len = Math.hypot(far[1][0] - far[0][0], far[1][1] - far[0][1]) || 1e-6, u = [(far[1][0] - far[0][0]) / len, (far[1][1] - far[0][1]) / len];
    const off = Math.max(...p.map(q => Math.abs((q[0] - far[0][0]) * u[1] - (q[1] - far[0][1]) * u[0]))), along = p.map(q => (q[0] - far[0][0]) * u[0] + (q[1] - far[0][1]) * u[1]).sort((a, b) => a - b), gap = Math.min(...along.slice(1).map((v, i) => v - along[i])), o = { ...on(0), numbers: { offTheLineM: r2(off), closestAlongItM: r2(gap) } };
    return say(claim, off < 0.12 * len && gap > 0.25 ? YES : off > 0.25 * len || gap < 0.1 ? NO : UNSURE, off < 0.12 * len ? 'they stand on one line' : `one of them stands ${r2(off)} m off the line through the others`, o);
  };
  return { inrow, side, turned: over, water, mood, gesture, wears, part, light, angle, level, camera, among, size, apart, headroom, lens, posed, complete, upright, natural, smooth };
}
