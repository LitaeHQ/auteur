// What of a picture is sharp: the distance a camera focuses on, and how soft the rest gets.
import { tidy } from '../check_tidy.mjs';

export const api = [
  { name: 'cam.focus', sig: 'cam.focus(on, { aperture = 1.8 } = {})  |  cam.focus(null)', returns: '{ distanceM, aperture, state }', changes: 'camera',
    tags: ['depth of field', 'blurry background', 'blurred background', 'bokeh', 'shallow focus', 'rack focus', 'focus pull', 'portrait mode', 'background out of focus', 'soft background', 'focus on her face', 'cinematic blur'],
    summary: 'What the camera of cam.set, cam.lookAt or cam.closeup is sharp on: a person, a thing, a position, or a distance in metres. aperture as on a lens: 1.4 makes the rest very soft, 4 a little, 11 leaves nearly all sharp, 0.5 to 32. The distance is taken once: ask again when they or the camera have moved. A rack focus is one call on the near person and, a moment later, one on the far one. A long lens (cam.set({ fov: 25 })) and a near subject blur more. null makes everything sharp again, cam.release too. The answer is "dispatched": shot() shows it.',
    example: 'const p = await me.pos(); await cam.set({ pos: [p[0] + 1.6, p[1], p[2] + 0.6], target: [p[0], p[1], p[2] + 0.5], fov: 30 }); const r = await cam.focus(me, { aperture: 1.4 }); await sleep(400); const s = await shot(); await cam.release(); return r' },
];

export function install({ GtaError, call1, globals, point, round }) {
  const near = (v, lo, hi, what) => { if (!(Number.isFinite(v) && v >= lo && v <= hi)) throw new GtaError(`cam.focus: ${what} is a number from ${lo} to ${hi}.`); return v; };
  return { into: { cam: {
    async focus(on, { aperture = 1.8, ...rest } = {}) {
      if (Object.keys(rest).length) throw new GtaError(`cam.focus: unknown option ${Object.keys(rest).join(', ')}. Allowed: aperture.`);
      if (on === undefined) throw new GtaError('cam.focus: what is sharp, a person, a thing, a position or metres; null makes everything sharp.');
      near(aperture, 0.5, 32, 'aperture');
      const seen = (await globals.cam.status()).value ?? {};
      if (!seen.exists || !(seen.camId >= 0)) throw new GtaError('cam.focus: there is no camera of Auteur\'s: cam.set({ pos, target }) or cam.lookAt(target) first.');
      if (on === null) { await call1('_CLEAR_CAM_DOF_PARAMS', seen.camId); return { distanceM: null, aperture: null, state: 'dispatched' }; }
      const to = typeof on === 'number' ? null : await point(on);
      const metres = near(to ? Math.hypot(...to.map((v, i) => v - seen.pos[i])) : on, 0.1, 5000, 'the distance in metres');
      await call1('_SET_CAM_FOCUS_DISTANCE', seen.camId, metres);
      // As the game's own scripts give it: the aperture, two numbers they leave alike, and a switch.
      await call1('_SET_CUSTOM_CAM_DOF_PARAMS', seen.camId, { size: 32, struct: { 0: ['float', aperture], 4: ['float', 1.4], 8: ['float', 64], 24: ['i32', 1] } });
      return { distanceM: round(metres, 2), aperture, state: 'dispatched' };
    },
  } } };
}

export const checks = [
  // A soft picture packs smaller than a sharp one of the same thing.
  { name: 'a wide aperture makes the background soft, and it is sharp again afterwards', in: ['game'], changes: true, timeoutS: 60, code: tidy(`const p = await me.pos(); await cam.set({ pos: [p[0] + 1.6, p[1], p[2] + 0.6], target: [p[0], p[1], p[2] + 0.5], fov: 30 });
      try { const size = async () => { await sleep(500); return (await shot({ maxWidth: 640, overlay: false, verdict: false })).bytes; };
        const sharp = await size(), r = await cam.focus(1.6, { aperture: 1.4 }), soft = await size(); await cam.focus(null); const back = await size(); log(r, sharp, soft, back);
        return sharp > 0 && soft < sharp * 0.8 && back > sharp * 0.9 } finally { await cam.release() }`) },
  { name: 'a focus without a camera, or one that makes no sense, is refused', in: ['game'], changes: true, code: 'let n = 0; await cam.release(); for (const f of [() => cam.focus(me), () => cam.focus(2, { aperture: 90 }), () => cam.focus(), () => cam.focus(2, { fstop: 2 })]) try { await f() } catch { n++ } return n === 4' },
];
