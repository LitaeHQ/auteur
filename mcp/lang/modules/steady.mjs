// cam.steady: waits until the picture stands still. After a jump of the hour, the weather, the place or the camera the light goes
// on settling for a moment, and a picture taken in it is neither the old light nor the new one: colors compared across it are wrong.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
export const api = [{
  name: 'cam.steady',
  sig: 'cam.steady({ box = [0, 0, 1, 1], within = 2, timeout = 12 } = {})',
  returns: '{ steady, tookMs, change, pictures, state: "verified" | "partial", reason? }',
  tags: ['wait for the light', 'settled', 'steady picture', 'stable light', 'picture still changing', 'before a screenshot', 'compare two pictures', 'exposure', 'after changing the time', 'after changing the weather'],
  summary: 'Waits until the picture no longer changes, before a picture that is compared or judged: after a new hour, weather, place or camera the light goes on settling for a moment. It looks at small pictures of the game until several in a row over 0.6 s are alike in brightness and color, part by part. ' +
    'box: only this part of the picture counts ([left, top, right, bottom], 0 to 1), so that a road or people in the rest do not keep it waiting. within: how many of 255 levels a part may still change. timeout in seconds; when it runs out the answer is "partial" with the change that was left, and what moves in the picture is the likely reason.',
  example: 'await game.setClock(21, 0); await cam.lookAt(me, { distance: 5, height: 1.5 }); const s = await cam.steady(); const p = await shot(); await cam.release(); return s;',
}];

const N = 6;  // parts across and down
let looks = 0;
export function install({ GtaError, globals, sleep }) {
  const parts = ([l, t, r, b]) => Array.from({ length: N * N }, (_, i) => [l + (r - l) * (i % N) / N, t + (b - t) * Math.floor(i / N) / N, l + (r - l) * (i % N + 1) / N, t + (b - t) * (Math.floor(i / N) + 1) / N]);
  const steady = async (opts = {}) => {
    const { box = [0, 0, 1, 1], within = 2, timeout = 12 } = opts;
    if (!Array.isArray(box) || box.length !== 4 || !box.every(v => Number.isFinite(v) && v >= 0 && v <= 1) || box[2] - box[0] < 0.02 || box[3] - box[1] < 0.02) throw new GtaError('cam.steady: box is [left, top, right, bottom] of the picture, each 0 to 1.');
    if (!(within > 0 && within <= 50)) throw new GtaError('cam.steady: within is how many levels of 255 may still change, above 0 to 50.');
    if (!(timeout > 0 && timeout <= 60)) throw new GtaError('cam.steady: timeout is in seconds, up to 60.');
    const cells = parts(box), t0 = Date.now(), seen = [];
    // A picture nobody is shown is kept as a file: one, written over each time, and gone at the end.
    const save = path.join(os.tmpdir(), `auteur-steady-${process.pid}-${++looks}.png`);
    try { for (;;) {
      const pic = await globals.shot({ format: 'png', maxWidth: 320, overlay: false, fresh: true, attach: false, verdict: false, save }), at = Date.now();
      if (pic?.error || !pic) throw new GtaError(`cam.steady: there is no picture to look at (${pic?.error ?? 'none came'})`);
      seen.push({ at, tones: cells.map(c => globals.vision.tones(pic, c).mean) });
      // Against every picture of the last 0.6 s, not only the one before: a slow drift is small from one to the next.
      const now = seen.at(-1), last = seen.filter(s => at - s.at <= 1200), first = last.find(s => at - s.at >= 600);
      const change = Math.max(0, ...last.map(s => Math.max(...s.tones.map((c, i) => Math.max(...c.map((v, k) => Math.abs(v - now.tones[i][k])))))));
      // Light that settles moves the whole picture one way, a little at a time: within the limit now, and well past it seconds later.
      const whole = s => [0, 1, 2].map(k => s.tones.reduce((sum, c) => sum + c[k], 0) / s.tones.length);
      const drift = first ? Math.max(...whole(now).map((v, k) => Math.abs(v - whole(first)[k]))) : 0;
      const out = { tookMs: at - t0, change: Math.round(change * 10) / 10, pictures: seen.length };
      if (first && last.length >= 3 && change <= within && drift <= within / 4) return { steady: true, ...out, state: 'verified' };
      if (at - t0 > timeout * 1000) return { steady: false, ...out, state: 'partial', reason: `after ${timeout} s a part of the picture still changes by ${out.change} of 255: something moves in it (box leaves it out), or the light does` };
      await sleep(150);
    } } finally { fs.rmSync(save, { force: true }); }
  };
  return { into: { cam: { steady } } };
}

export const checks = [
  { name: 'game: after a jump from night to noon the picture is called steady when it is, and the next ones are like it', in: ['game'], changes: true, code: `
      const p = await me.pos(), was = await game.clock(), dir = (await capture.status()).outDir, box = [0.1, 0.2, 0.9, 0.9];
      const pic = async n => (await shot({ format: "png", maxWidth: 320, overlay: false, fresh: true, attach: false, save: dir + "/steady-" + n + ".png" })).saved;
      try {
        await cam.lookAt([p[0], p[1] + 5, p[2] - 0.6], { distance: 3, height: 7 }); await game.setClock(23, 0); const dark = await cam.steady({ box }), night = vision.tones(await pic("night"), box).mean;
        await game.setClock(12, 0); const s = await cam.steady({ box }), first = vision.tones(await pic("first"), box).mean; await sleep(2500); const later = vision.tones(await pic("later"), box).mean;
        const off = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
        log(dark, s, off(first, later), off(night, later));
        await expect("both were called steady", dark.state === "verified" && s.state === "verified");
        await expect("noon is another light than night", off(night, later) > 25);
        await expect("a picture 2.5 s later is like the first", off(first, later) < 4);
        return true;
      } finally { await cam.release(); await game.setClock(was.hours, was.minutes); }` },
];
