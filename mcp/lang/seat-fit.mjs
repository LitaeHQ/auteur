// How a clip comes to rest on a seat, worked out from the clip itself.
//
// Why people floated or sank in: a clip says where the body is from an origin of its own, and that origin is not the same for all. The game's
// sitting scenarios have it on top of the seat, its gestures for people who sit 0.57 m or 1 m above something else, a clip on the ground 1 m above
// the floor. So a clip is never placed by its origin here, but by the body: the thighs come to rest where they rest in the game's own clip of
// somebody on a bench, whose origin is the point on the seat. Nobody moves then where one clip goes over into the next either.
import { place, qmul, qrot, wrap, yawed } from './performance-plan.mjs';

// What rests on a seat: a fifth of the way from hip to knee. Over 38 of the game's clips whose origin is the seat that point is at one height
// within 2 cm on average, 5 at most; the hips are not, for people lean.
const ALONG = 0.2;
const add = (a, b) => a.map((v, i) => v + b[i]), mid = l => [...l].sort((a, b) => a - b)[l.length >> 1];
// How far the feet of somebody who sits are brought up or down to the floor. Further off (a bar stool, a lounger) they stay as the clip has them:
// legs pulled straight at the floor look worse than legs that hang or lie.
const REACH = 0.15;

const chain = (legs, pose) => legs.map(leg => {
  let p = [0, 0, 0], q = [0, 0, 0, 1];
  const at = [];
  for (const b of leg) { p = add(p, qrot(q, pose.get(b.place) ?? b.t)); q = qmul(q, pose.get(b.turn) ?? b.r); at.push(p); }
  return at;
});
const between = legs => [0, 1, 2].map(i => legs.reduce((n, at) => n + (at[2][i] + (at[3][i] - at[2][i]) * ALONG) / 2, 0));
// The point between the thighs that rests on a seat, seen from the person's place in the clip. legs: legsOf(); pose: a frame of a piece.
export const rest = (legs, pose) => between(chain(legs, pose));
// Where that point is through a stretch of a clip, from the clip's origin: the middle of all moments, so that a clip that rocks or breathes is
// not placed by one of them. sways: how far it goes up or down from there; toes: how high the lower foot is over that point.
export function resting(src, legs, from = 0, to = src.n - 1) {
  const n = Math.min(24, Math.max(1, Math.round(to - from))), toes = [], rows = Array.from({ length: n + 1 }, (_, i) => { const k = from + (to - from) * i / n, at = src.at(k), all = chain(legs, src.pose(k)), on = between(all); toes.push(Math.min(...all.map(a => a[5][2])) - on[2]); return add(at.p, qrot(yawed(at.h), on)); });
  const p = [0, 1, 2].map(i => mid(rows.map(r => r[i])));
  return { p, toes: mid(toes), sways: Math.max(...rows.map(r => Math.abs(r[2] - p[2]))) };
}

// A clip made over so that its origin is the point on the seat, as in `like`, the clip of somebody on a bench: the body rests where it does there, and
// whatever the clip did with its origin is in the bones. So one clip goes over into the next on the seat, or into itself, and nobody slides.
// high: how high the seat is over the floor; stands: how high a person's middle is over the seat of `like` when they stand, size: over the floor.
// The stands it gives says where the feet take the floor to be. hangs: they stay as the clip has them.
export function onSeat(src, legs, like, { from = 0, to = src.n - 1, high, stands, size = 1 }) {
  const own = resting(src, legs, from, to), its = resting(like, legs), h = wrap(like.at(0).h - src.at(from).h), low = qrot(yawed(h), own.p), at = { p: its.p.map((v, i) => v - low[i]), h };
  const root = legs[0][0], still = { p: [0, 0, 0], h: like.at(0).h }, takes = stands + own.toes - its.toes, hangs = Math.abs(size - high - takes) > REACH;
  const pose = k => { const o = src.pose(k), w = place(at, src.at(k)), q = yawed(w.h - still.h); o.set(root.place, add(qrot(yawed(-still.h), w.p), qrot(q, o.get(root.place) ?? root.t))); o.set(root.turn, qmul(q, o.get(root.turn) ?? root.r)); return o; };
  return { src: { ...src, name: src.name + ' on a seat', move: src.move.map(() => still), at: () => still, pose }, sways: own.sways, hangs, stands: hangs ? size - high : takes };
}
