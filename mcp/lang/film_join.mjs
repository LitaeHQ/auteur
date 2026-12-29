// The joins of a take of which only a part is filmed again: watched while it is filmed. As soon as the first new pictures are on the
// disk it is known whether they go on from the old ones, and behind the last changed frame filming goes on only until an old
// picture follows a new one without a jump. The capture helper measures (filmJumps), film_reuse.mjs says what it means.
import fs from 'node:fs';
import path from 'node:path';
import { CLEAR, OVERLAP, shareOf, weighJoin, weighPops } from './film_reuse.mjs';

const BESIDE = 10;  // frames of the old take before and after a join that say what is natural there
export const nameOf = (n, ext = 'jpg') => `${String(n).padStart(5, '0')}.${ext}`;
const numbers = (a, b) => Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => a + i);

// plan: what reuse() gave; count: frames of the film; cuts: where the camera cuts; from, to: the folders of the old take and the new one;
// bodies(n): where people and cars are in frame n, as [left, top, right, bottom] from 0 to 1: they go over
// whole, at one frame, or move from the one place to the other.
export function joiner({ cap, plan, count, cuts = [], from, to, bodies = () => [], ext = 'jpg', quality = 92 }) {
  const isCut = new Set(cuts), spans = plan.film.map(([a, b], i) => ({ a, b, start: plan.joins.find(j => j.side === 'in' && j.at > a - 1 && j.at <= b) ?? null, end: plan.joins.find(j => j.side === 'out' && j.at > a && j.at <= b + 1) ?? null, way: { in: null, out: null }, i }));
  const old = n => path.join(from, nameOf(n, ext)), fresh = n => path.join(to, nameOf(n, ext)), told = [], temp = path.join(to, 'join');
  const ask = async files => (await cap.call('filmJumps', { files }, { timeoutMs: 60000 })).steps;
  const usual = new Map();
  // What the old take has from one frame to the next in the very frames of a join and beside them, leaving out the steps a cut has a hand in.
  async function natural(from, to) {
    const at = `${from}-${to}`;
    if (usual.has(at)) return usual.get(at);
    const a = Math.max(0, from - BESIDE), b = Math.min(plan.oldFrames - 1, to + BESIDE + 1), l = numbers(a, b);
    // Step i of the answer goes from picture i + 1 to picture i + 2, and is held against the ones on both sides of it.
    const steps = l.length < 4 ? [] : (await ask(l.map(old))).filter((_, i) => ![0, 1, 2, 3].some(k => isCut.has(a + i + k) && k > 0));
    usual.set(at, steps);
    return steps;
  }
  // The frames of the old take around a join, as far as the camera does not cut in them.
  const around = (a, b) => { let x = a, y = b; while (x > 0 && x > a - 6 && !isCut.has(x)) x--; while (y < plan.oldFrames - 1 && y < b + 7 && !isCut.has(y + 1)) y++; return numbers(x, y).map(old); };
  // side 'in': old before, new after. 'out': new before, old after. news: the first and the last new picture there is.
  async function weigh([a, b], side, news) {
    const [first, then] = side === 'in' ? [old, fresh] : [fresh, old], l = numbers(a - 2, b + 2), mixed = numbers(a, b), way = { over: [a, b] };
    fs.mkdirSync(temp, { recursive: true });
    const made = n => path.join(temp, `${side}-${a}-${b}-${nameOf(n, ext)}`), pair = { a: mixed.map(first), b: mixed.map(then), keep: mixed.map(bodies) };
    const small = weighPops(await cap.call('filmPops', { ...pair, around: around(a, b) }, { timeoutMs: 60000 }));
    await cap.call('filmBlend', { ...pair, ...(small.whole === null ? {} : { whole: small.whole }), out: mixed.map(made), shares: mixed.map(n => shareOf(way, n)), quality }, { timeoutMs: 60000 });
    // Each step of the change has the same small part of the difference, so what is wrong shows in the quiet ones too, also where the
    // new camera sets off at once in one of them.
    const l2 = l.filter(n => n >= news[0] && n <= news[1]), own = l2.length < 4 ? [] : [...new Array(l2[0] - l[0]), ...await ask(l2.map(fresh))];
    const large = weighJoin(await ask(l.map(n => (n < a ? first : n > b ? then : made)(n))), await natural(a, b), own), worse = small.seen && small.worst > large.worst ? small : large;
    return { way: { ...way, made }, large, small, seen: large.seen || small.seen, worst: Math.max(large.worst, small.worst), ...(worse.why ? { why: worse.why } : {}) };
  }
  const note = (span, join, best) => {
    span.way[join.side === 'in' ? 'in' : 'out'] = best.way;
    const l = best.large, p = best.small;
    told.push({ atFrame: best.way.hard ?? best.way.over[0], side: join.side, ...(best.way.hard !== undefined ? { how: 'at a cut of the camera' } : { how: `spread over ${best.way.over[1] - best.way.over[0] + 1} frames`, timesNatural: l.worst, jump: l.most, natural: l.natural, ...(l.own ? { newTake: l.own } : {}), smallPlace: p.spot }), ...(best.seen ? { seen: true, why: best.why } : {}) });
  };
  let now = 0, tried = -1;
  return {
    spans, told,
    // have: the numbers of the new pictures on the disk. Gives { whole: why } when the beginning does not fit, { skip: [a, b] }
    // for frames that are not needed any more, or null. Looks at each picture once.
    async look(have) {
      const s = spans[now];
      if (!s) return null;
      if (s.start && !s.way.in) {
        const [a, b] = s.start.overlap, need = s.start.cut ? s.a : Math.min(count - 1, b + 2);
        if (!numbers(s.a, need).every(n => have.has(n))) return null;
        const best = s.start.cut ? { way: { hard: s.a } } : await weigh([a, b], 'in', [s.a, need]);
        note(s, s.start, best);
        if (best.seen) return { whole: `the new pictures do not go on from the old ones at frame ${s.start.at}: ${best.why} (${best.worst} times what is natural there)`, at: s.start.at };
      }
      if (!s.end) return null;
      const next = spans[now + 1], last = next ? next.a - 1 : count - 1;
      const done = best => { note(s, s.end, best); s.b = (best.way.hard ?? best.way.over[1] + 1) - 1; now++; tried = -1; return { skip: [s.b + 1, last], b: s.b }; };
      if (s.end.cut) return have.has(s.b) ? done({ way: { hard: s.b + 1 } }) : null;
      // From the last changed frame on, each new picture is one more place to go over to the old take: every third is tried.
      const top = Math.max(-1, ...have);
      for (let h = Math.max(s.end.at, tried + 1); h <= Math.min(top + 1, plan.oldFrames - 2, count - 2); h++) {
        if (!have.has(h - 1) || !have.has(h - 2)) return null;
        if (isCut.has(h)) return done({ way: { hard: h } });
        tried = h;
        const first = s.end.at + CLEAR;
        if (h - OVERLAP < first || (h - OVERLAP - first) % 3) continue;
        const w = await weigh([h - OVERLAP, h - 1], 'out', [s.a, top]);
        if (!w.seen) return done(w);
      }
      // Up to the next change nothing fitted: they become one piece.
      if (next && have.has(next.a)) { next.a = s.a; next.start = s.start; next.way.in = s.way.in; s.merged = true; told.push({ atFrame: s.end.at, side: 'out', how: 'none was good enough, so it was filmed on into the next change' }); now++; tried = -1; }
      return null;
    },
    // Which take each frame of the film is from, once it is over. Puts the old and the mixed pictures into the new folder.
    async finish() {
      const share = new Array(count).fill(0), mixed = [];
      for (const s of spans.filter(x => !x.merged)) {
        for (const n of numbers(s.a, s.end && !s.way.out ? count - 1 : s.b)) {
          let v = s.way.in ? shareOf(s.way.in, n) : 1;
          if (s.way.out) v = Math.min(v, 1 - shareOf(s.way.out, n));
          share[n] = Math.max(share[n], v);
          for (const w of [s.way.in, s.way.out]) if (w?.over && n >= w.over[0] && n <= w.over[1]) mixed.push([n, w.made(n)]);
        }
      }
      for (const [n, file] of mixed) fs.renameSync(file, fresh(n));
      fs.rmSync(temp, { recursive: true, force: true });
      for (const n of numbers(0, count - 1)) if (!share[n]) {
        fs.rmSync(fresh(n), { force: true });
        try { fs.linkSync(old(n), fresh(n)); } catch { fs.copyFileSync(old(n), fresh(n)); }  // another disk
      }
      return share;
    },
  };
}
export { OVERLAP };
