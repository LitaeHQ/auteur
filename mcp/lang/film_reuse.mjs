// A take of which only the changed frames are filmed again. This file knows no game: it says which frames those are, how
// the untouched ones and the new ones are joined, and whether a join can be seen.
//   reuse       the old take's marks and the new shot's -> what is kept, what is filmed, and why a take has to be filmed whole
//   weighJoin   what the pictures around a join say (filmJumps of the capture helper) -> can it be seen
//   weighTints  by how much the whole picture takes on another colour from one new frame to the next (filmTints) -> where it jumps
//   worth       what filming again would take beside a whole take
//   aimHeld     the point a camera that follows somebody looked at in the old take, so that both takes frame a moment alike
//   weighPops   what a join brings into one small place at once (filmPops) -> can that be seen
import { stretches } from './film_plan.mjs';

// Frames filmed again beside a changed one although they did not change. There both takes show the same moment from the same
// place, and the film goes over from one to the other in even steps: where they agree nothing happens, and a leaf in the wind that
// is only in one of them fades instead of coming at once. Twenty frames: clouds that drifted since the old take still showed over twelve.
export const OVERLAP = 20;
// And between these and the change some that are of the new take alone, so that a camera that sets off at once does it as in a whole take.
export const CLEAR = 3;
const NEAR = 2 * (OVERLAP + CLEAR);  // a pause between two changes that is shorter than this is not worth two joins
const MOSTLY = 0.85;   // from here on a whole take costs hardly more

const range = (a, b) => Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => a + i);

// old: { marks, scenes, frames }, now: { marks, scenes, cuts: [frame at which the camera cuts], world }.
// scenes are the marks of the world without the camera: where only the camera changed, everybody goes the way they went before.
// Gives { changed: [[a, b]], film: [[a, b]], keep: [frame], joins: [{ at, side, overlap: [a, b], cut }], whole, why, follows }.
export function reuse(old, now, { overlap = OVERLAP, whole = null } = {}) {
  const n = now.marks.length, differs = f => old.marks[f] !== now.marks[f], frames = range(0, n - 1).filter(differs), cuts = new Set(now.cuts ?? []);
  const changed = stretches(frames), all = why => ({ changed, film: [[0, n - 1]], keep: [], joins: [], whole: true, why, follows: 0 });
  if (whole) return all(whole);
  if (!frames.length) return { changed, film: [], keep: range(0, n - 1), joins: [], whole: false, why: old.marks.length === n ? 'no picture changes' : `only the length changes: ${n} of ${old.marks.length} frames`, follows: n };
  if (!frames[0] && old.scenes?.[0] !== now.scenes?.[0]) return all('it begins in another way: who is there, where they stand, the hour, the weather or the lights are others from the first frame on');
  // How far the world is still the one of the old take: until there everybody is kept on the way they went.
  const parts = range(0, n - 1).findIndex(f => old.scenes?.[f] !== now.scenes?.[f]), follows = parts < 0 ? n : parts;
  // Where the world runs and has become another one, no later frame can be an old one, whatever its mark says.
  const spans = [];
  for (const [a, b] of now.world === 'runs' && follows < n ? [...changed.filter(([a]) => a < follows), [follows, n - 1]] : changed) {
    const last = spans.at(-1);
    if (last && a - last[1] <= NEAR) last[1] = Math.max(b, last[1]); else spans.push([a, b]);
  }
  const film = [], joins = [];
  for (const [a, b] of spans) {
    const beside = overlap + CLEAR;
    let from = a, to = b;
    // So near to the beginning or the end that no more than the margin is left there: that is filmed too, and there is no join.
    if (a <= beside) from = 0;
    else {
      // Right at a cut of the camera there is nothing to join: the picture jumps there anyway.
      const cut = range(Math.max(1, a - beside), a).reverse().find(f => cuts.has(f));
      from = cut ?? a - beside;
      joins.push({ at: a, side: 'in', overlap: [from, cut === undefined ? a - 1 - CLEAR : a - 1], cut: cut !== undefined });
    }
    if (b + beside >= n - 1) to = n - 1;
    else {
      const cut = range(b + 1, Math.min(n - 1, b + 1 + beside)).find(f => cuts.has(f));
      to = cut === undefined ? b + beside : cut - 1;
      joins.push({ at: b + 1, side: 'out', overlap: [cut === undefined ? b + 1 + CLEAR : b + 1, to], cut: cut !== undefined });
    }
    film.push([from, to]);
  }
  const count = film.reduce((s, [a, b]) => s + b - a + 1, 0);
  if (count >= n * MOSTLY) return all(`${frames.length} of ${n} frames change, and with the frames beside them for the joins a whole take costs hardly more`);
  const again = new Set(film.flatMap(([a, b]) => range(a, b)));
  return { changed, film, keep: range(0, n - 1).filter(f => !again.has(f)), joins, whole: false, why: null, follows };
}

// A join is { hard: the first frame of the later take } at a cut of the camera, else { over: [a, b] }: how much of the later take a frame has.
export const shareOf = (way, f) => (way.hard !== undefined ? (f >= way.hard ? 1 : 0) : f < way.over[0] ? 0 : f > way.over[1] ? 1 : (f - way.over[0] + 1) / (way.over[1] - way.over[0] + 2));

// What cannot be told from the steps between two neighbouring frames of a whole take. Some room, because the quietest of them
// have next to nothing in them, and below these numbers nobody sees anything.
const LEAST = { left: 2.5, way: 4, part: 1.5, all: 0.6 }, ROOM = 1.1;
const SAYS = { left: 'something in the picture is another thing at once', way: 'something moves by a jump', part: 'a part of the picture is brighter or darker at once', all: 'the whole picture is brighter or darker at once' };
// steps: the join's own ones; natural: those of the old take in the same frames and beside them, without cuts. own: what the new take has at
// the very same places, or nothing there: a camera that sets off at once does so in a whole take too, and that is no fault of the join.
// Gives { seen, worst: how many times what is natural, why, most, natural, own }.
export function weighJoin(steps, natural, own = []) {
  const top = (l, k) => Math.max(0, ...l.map(s => s[k])), most = {}, usual = {}, over = {};
  for (const k of Object.keys(LEAST)) { most[k] = top(steps, k); usual[k] = top(natural, k); over[k] = Math.max(0, ...steps.map((s, i) => s[k] / Math.max(LEAST[k], ROOM * Math.max(usual[k], own[i]?.[k] ?? 0)))); }
  const mine = own.filter(Boolean), had = mine.length ? { own: Object.fromEntries(Object.keys(LEAST).map(k => [k, top(mine, k)])) } : {};
  const [k, worst] = Object.entries(over).sort((x, y) => y[1] - x[1])[0];
  return { seen: worst > 1, worst: Math.round(worst * 100) / 100, ...(worst > 1 ? { why: SAYS[k] } : {}), most, natural: usual, ...had };
}
const TWICE = 5;       // up to here a body that moves over from one take to the other looks like one; at 11 it has four legs
// at: for every frame at which people and cars could go over whole, and last for going over evenly like the rest: the small place that
// changes most by the join in one step, in times of what it does by itself. twice: how far the bodies are from each other, in the same
// times, after they moved over. Gives { seen, worst, whole: the best frame, or null for evenly, why, spot: { times, by, own, x, y, frame } }.
export function weighPops({ at, twice }) {
  const best = at.reduce((b, r, i) => (r.times < at[b].times && (i < at.length - 1 || twice <= TWICE) ? i : b), 0), spot = at[best];
  return { seen: spot.times > 1, worst: spot.times, whole: best === at.length - 1 ? null : best, spot, ...(spot.times > 1 ? { why: 'something small comes or goes at once' } : {}) };
}

const EASE = 12;       // frames in which the camera goes over from the old take's point to the living one
// What the camera of a take looked at in this frame: the point of its line of sight that is as far away as whoever it follows.
export function sawAt(row, who) {
  const c = row?.cam, w = row?.where?.[who];
  if (!c || !w) return null;
  const pitch = c[3] * Math.PI / 180, yaw = c[5] * Math.PI / 180, far = Math.hypot(w[0] - c[0], w[1] - c[1]);
  if (far < 0.5 || Math.abs(c[3]) > 60) return null;  // from right above, how far away they are says nothing about the line
  return [c[0] - Math.sin(yaw) * far, c[1] + Math.cos(yaw) * far, c[2] + Math.tan(pitch) * far];
}
// A camera on somebody's head goes with every sway of it, and nobody sways alike twice: the whole picture would stand some pixels
// elsewhere in the new take. So as long as the world is the old one the camera looks where it looked then, and behind that it goes over
// to the living head. cam: { aim, aimOn: [[anchor, share]], on }, rows: frame -> row of the old take, who: the place of the anchor in where.
export function aimHeld(cam, rows, n, follows, who) {
  if (!cam.aim || cam.on || cam.aimOn?.length !== 1 || cam.aimOn[0][1] !== 1 || n >= follows + EASE) return null;
  const at = sawAt(rows.get(n) ?? rows.get(follows - 1), who), living = n < follows ? 0 : (n - follows + 1) / (EASE + 1);
  return at && { aim: at.map((v, k) => v * (1 - living) + cam.aim[k] * living), aimOn: living ? [[cam.aimOn[0][0], living]] : [] };
}

// Of 52 recorded takes one had a fault: the new pictures were warmer until the game snapped back, 9.3 of 255 in one step. The largest
// step of the others was 2.9, also where a camera sets off at once.
const TINT = 5;
// steps: of filmTints, the first one from frame `first` to the next. free: frames at which the shot itself changes the light, or cuts.
// Gives [{ frame: the first one in the other colour, by }], the largest first.
export function weighTints(steps, first = 0, free = []) {
  const at = i => first + i + 1, off = new Set(free.flatMap(f => [f, f + 1])), use = steps.map((_, i) => !off.has(at(i))), found = [];
  // The largest one first, and then without it: the step beside a jump is no jump because of that.
  for (;;) {
    let most = null;
    steps.forEach((s, i) => {
      if (!use[i]) return;
      const beside = [i - 1, i + 1].filter(j => use[j]).map(j => steps[j]), by = Math.max(...s.map((v, c) => Math.abs(v - (beside.length ? beside.reduce((q, b) => q + b[c], 0) / beside.length : 0))));
      if (by > TINT && by > (most?.by ?? 0)) most = { i, by };
    });
    if (!most) return found;
    use[most.i] = false;
    found.push({ frame: at(most.i), by: Math.round(most.by * 10) / 10 });
  }
}

const LITTLE = 0.25;   // a refilm that saves less of the time than this is hardly worth its joins
// plan: of reuse(); count: frames of the film; wholeS: what a whole take of it takes. A take needs about 2 s around its pictures, one with
// joins 4 s more, and a frame that is only stepped 0.09 s. Gives { aboutS, note? }.
export function worth(plan, count, wholeS) {
  if (!(wholeS > 0) || plan.whole || !plan.film.length) return {};
  const filmed = plan.film.reduce((s, [a, b]) => s + b - a + 1, 0), each = Math.max(0.05, (wholeS - 2) / count), aboutS = Math.round(6 + filmed * each + (plan.film.at(-1)[1] + 1 - filmed) * 0.09), saves = 1 - aboutS / wholeS;
  return { aboutS, ...(saves < LITTLE ? { note: `little is saved: ${filmed} of ${count} frames in about ${aboutS} s, a whole take needs about ${Math.round(wholeS)} s and has no joins (film.take(shot, { final: true })). It is worth it in a longer film or for a shorter change` } : {}) };
}
