// Seeing and hearing what a script directs: stills in tens of milliseconds, bursts, contact sheets (a few seconds
// of motion in one picture), clips with the game's own sound, sound alone, and ViceHook's overlay (game.hud,
// game.notify) in the picture. All of it comes from the capture helper (mcp/capture.mjs, capture/), which captures
// the game's window from outside the game: it never runs code in the game or touches its graphics device.
//
// shot() replaces the engine's: same options (focus and the camera director included), the helper's picture when it
// is built and works, and the old PowerShell picture (mcp/screenshot.ps1) when it is not; the answer says which. The
// MCP screenshot tool runs shot(), so it takes the same path.
import path from 'node:path';
import * as cap from '../../capture.mjs';

const MAX_PICTURES = 12;          // pictures one script attaches (a contact sheet is one picture)
const MAX_BYTES = 8 * 1024 * 1024; // their base64, together: a tool result has to stay reasonable to read

export const api = [
  { name: 'shot', sig: 'shot({ maxWidth = 1280, overlay = true, fresh = false, format = "jpeg", quality = 85, save, focus, distance, height, angleDeg, fov } = {})',
    returns: '{ via: "helper" | "powershell" | "simulator", width, height, ms, overlay: { requested, included, detail }, window: { minimized, occluded, foreground, coveredBy, width, height }, frame: { clockMs, ageMs }, hdr: { display, toneMapped }, saved?, focusVerified?, camera?, fallbackBecause? }',
    tags: ['flow', 'see', 'picture', 'screenshot', 'capture', 'overlay', 'hud'],
    summary: 'Attach a picture of the game window to the result, and say how it was taken. With the capture helper built (capture\\build.bat) a picture takes about 10-30 ms once the capture is warm (the first one about 100 ms), comes from the compositor (so a covered window still shows the game, not what covers it) and includes ViceHook\'s overlay, where game.hud and game.notify text is drawn (overlay: false leaves it out). Without the helper, or when it fails, the older PowerShell picture is taken (1-2 s, no overlay) and fallbackBecause says why. fresh: true waits (up to 250 ms) for a frame drawn after the call. focus points the camera director at an entity, group or [x, y, z] first (distance and height in metres, angleDeg in degrees round the target, fov in degrees), waits a few frames for the new view, takes the picture and gives the camera back; focusVerified says whether the game reported the camera rendering. save: a file path to keep a copy. frame.clockMs is the monotonic clock (process.hrtime, ms) of the frame; frame.ageMs how old it was when taken (a still scene sends no new frames, so a large age there is normal). A minimised window gives its last picture with window.minimized: true, or an error when there is none. A script attaches at most 12 pictures (8 MB): capture.sheet shows motion in one.',
    example: 'await game.hud(["Act 1"], { for: 3000 }); const s = await shot(); return [s.via, s.overlay.included, s.window.occluded]' },
  { name: 'capture.sheet', sig: 'capture.sheet({ frames = 12, everyMs = 250, width = 1600, columns, overlay = true, format = "jpeg", save } = {})',
    returns: '{ path, width, height, columns, rows, frames: [{ i, clockMs, offsetMs, repeated }], stats: { frames, intervalMs, spanMs, repeated, maxLateMs, meanFrameGapMs }, window, overlay, attached }',
    tags: ['see', 'picture', 'motion', 'contact sheet', 'storyboard', 'capture', 'animation', 'timing'],
    summary: 'Several frames of the game window, everyMs apart, tiled into ONE picture (attached) with each tile\'s number and time since the first: the way to look at motion (a camera move, an animation, a car chase) without a dozen pictures. frames up to 64; everyMs 0 takes every new frame the game shows. A tile marked "(same frame)" is one the game had not replaced yet (repeated counts them). The file stays at path. Needs the capture helper (no PowerShell fallback).',
    example: 'await cam.lookAt(me, { distance: 6 }); const sheet = await capture.sheet({ frames: 9, everyMs: 333 }); await cam.release(); return sheet.stats' },
  { name: 'capture.burst', sig: 'capture.burst(count = 6, { everyMs = 250, maxWidth = 960, overlay = true, attach = true, format = "jpeg" } = {})',
    returns: '{ dir, frames: [{ i, path, clockMs, offsetMs, lateMs, repeated, attached }], stats: { frames, intervalMs, spanMs, repeated, maxLateMs, meanFrameGapMs }, window, overlay, attachedCount }',
    tags: ['see', 'picture', 'burst', 'sequence', 'capture', 'timing'],
    summary: 'count separate pictures of the game window, everyMs apart (0: every new frame), each saved as a file; as many as the script\'s picture budget allows are attached (attach: false attaches none). Each frame has the monotonic clockMs of the game frame, so it can be matched with events a script timed with game calls. For looking at motion, capture.sheet is one picture instead of many. Needs the capture helper.',
    example: 'const b = await capture.burst(4, { everyMs: 500 }); return b.frames.map(f => f.offsetMs)' },
  { name: 'capture.clip', sig: 'capture.clip({ seconds = 5, fps = 30, maxWidth = 1280, audio = true, overlay = true, maxMB, out, sheetFrames = 9 } = {})  |  capture.start({ maxSeconds = 60, fps, maxWidth, audio, overlay, maxMB, out })  |  capture.stop(clip?, { sheetFrames })',
    returns: '{ path, bytes, durationMs, width, height, fps, frames: { written, dropped, repeated, minimized, withOverlay }, sound: { present, peakDb, rmsDb, fromProcessMs, silenceFilledMs } | "none: why", file: { ok, durationMs, videoFrames, hasAudio, audioMs }, sheet: { path, decodedFrames }, startClockMs, endClockMs, stopped }',
    tags: ['video', 'record', 'clip', 'film', 'movie', 'sound', 'audio', 'capture', 'take', 'mp4'],
    summary: 'Record the game window as an MP4 (H.264) with the game\'s own sound (AAC; only the game\'s process, not the rest of the machine), with ViceHook\'s overlay in the picture. capture.clip records for seconds and returns when done (keep it under the script\'s timeout_s); capture.start begins a recording that keeps going while the script directs the scene (and after the script ends, until capture.stop or maxSeconds, default 60), capture.stop(clip) ends it. The answer never holds the video: it gives the file path, a contact sheet decoded FROM the file (attached: proof the clip plays, and a look at it), what the file holds read back from it (file.videoFrames, file.hasAudio), dropped frames (the helper fell behind), repeated ones (the game showed no new frame), whether there was sound (sound.present: louder than -50 dBFS at some point) and why there was none. The size is fixed at the start (the window fitted in maxWidth); a window resized later is fitted into it. maxMB caps the file size. startClockMs and endClockMs are on the monotonic clock. Needs the capture helper.',
    example: 'const c = await capture.start({ maxSeconds: 30 }); await cam.lookAt(me, { distance: 5 }); await sleep(4000); await cam.release(); const take = await capture.stop(c.clip); return [take.path, take.file.videoFrames, take.sound.present]' },
  { name: 'capture.sound', sig: 'capture.sound({ seconds = 5, out } = {})',
    returns: '{ path, seconds, sound: { present, peakDb, rmsDb, fromProcessMs, silenceFilledMs }, startClockMs }',
    tags: ['sound', 'audio', 'listen', 'hear', 'speech', 'music', 'capture', 'wav'],
    summary: 'Record only the game\'s sound for seconds (WAV, 16-bit, 48 kHz stereo): what the game\'s process plays, nothing else on the machine. sound.present says whether anything louder than -50 dBFS was heard, peakDb and rmsDb how loud; fromProcessMs how much came from the game (the rest is silence it did not play). The way to confirm a line of speech, a radio or an effect actually played. Needs the capture helper.',
    example: 'const heard = await capture.sound({ seconds: 3 }); return heard.sound' },
  { name: 'capture.status', sig: 'capture.status()  |  capture.windows()',
    returns: 'status: { built, running, helper, outDir, clips: [...] }; windows: { window, overlays: [{ hwnd, class }], display: { hdr, sdrWhiteNits } }',
    tags: ['capture', 'status', 'window', 'overlay', 'hdr'],
    summary: 'status: whether the capture helper is built and running, where captures are written, and the clips recording now. windows: the game\'s window as the helper sees it (minimised, covered and by what, in front or not), the overlay windows shown over it, and whether its display is HDR (HDR pictures are tone-mapped to SDR and say so).',
    example: 'return [await capture.status(), await capture.windows()]' },
];

export function install(ctx) {
  const { s, req, files, GtaError, Group, Entity, handleOf, sleep, me } = ctx;

  const budget = () => {
    const bytes = s.images.reduce((n, im) => n + (im.data ? im.data.length : 0), 0);
    return { left: MAX_PICTURES - s.images.length, bytesLeft: MAX_BYTES - bytes };
  };
  const ensureRoom = what => {
    const b = budget();
    if (b.left <= 0 || b.bytesLeft <= 0) throw new GtaError(`A script can attach at most ${MAX_PICTURES} pictures (${MAX_BYTES / 1048576} MB) and this one has used them, so ${what} cannot be attached. capture.sheet tiles many frames into one picture; capture.burst({ attach: false }) and shot({ save }) keep files without attaching.`);
  };
  const game = () => {
    if (s.offline) throw new GtaError(`The game is not running, so there is no window to capture (${s.offline.message}).`);
    if (!s.h || !s.h.pid) throw new GtaError('The game process is not known (no answer from the game yet).');
    return s.h.pid;
  };
  const needHelper = what => {
    if (s.h && s.h.simulator) throw new GtaError(`${what} needs a window, and the simulator has none (shot() returns the simulator's test picture).`);
    if (!cap.built()) throw new GtaError(`${what} needs the capture helper, which is not built: run capture\\build.bat (MSVC). shot() still works through PowerShell without it.`);
    return game();
  };
  const fromFile = async p => (await import('node:fs')).readFileSync(p).toString('base64');

  // The camera director, as the engine's shot() used it: a group is aimed at its centre.
  const aim = async ({ focus, distance, height, angleDeg, fov }) => {
    let target = focus;
    if (focus instanceof Group) {
      const infos = await focus.inspect();
      const alive = infos.filter(x => x.exists && Array.isArray(x.pos));
      if (alive.length) target = [0, 1, 2].map(k => alive.reduce((a, x) => a + x.pos[k], 0) / alive.length);
    } else if (focus instanceof Entity) target = await handleOf(focus);
    // The director measures angleDeg from the target's own heading (0 is in front of it), and a thing spawned
    // "ahead of the player" faces away from the player: its front is its far side, often with a wall behind it.
    // With no angle asked for, the camera goes on the player's side of the target, looking the way the player looks
    // at it. (A picture of the player themself keeps the director's default: from the front.)
    let angle = angleDeg;
    if (angle === undefined && !(focus instanceof Entity && focus.handle === 'player')) {
      try {
        const [at, heading, mine] = await Promise.all([
          Array.isArray(target) ? target : focus.pos(), focus instanceof Entity ? focus.heading() : 0, me.pos()]);
        const d = Math.hypot(mine[0] - at[0], mine[1] - at[1]);
        if (d > 0.5) angle = (((Math.atan2(-(mine[0] - at[0]), mine[1] - at[1]) * 180 / Math.PI) - heading) % 360 + 360) % 360;
      } catch { /* the director's default then */ }
    }
    return await req('camera.lookAt', {
      target,
      ...(distance !== undefined ? { distance } : {}), ...(height !== undefined ? { height } : {}),
      ...(angle !== undefined ? { angleDeg: Math.round(angle * 10) / 10 } : {}), ...(fov !== undefined ? { fov } : {}),
    }).catch(e => ({ ok: false, state: 'failed', reason: e.message, value: { focusVerified: false } }));
  };

  const summary = r => {
    const w = r.window || {};
    const bits = [`${r.width}x${r.height} of a ${r.sourceWidth}x${r.sourceHeight} window`, `${r.ms} ms`];
    if (r.overlay) bits.push(r.overlay.included ? 'overlay included' : r.overlay.requested ? 'no overlay shown' : 'overlay left out');
    if (w.minimized) bits.push('MINIMISED: the last picture it showed');
    else if (w.occluded) bits.push(`covered by ${w.coveredBy || 'another window'} (the picture is the game's own)`);
    if (r.hdr && r.hdr.toneMapped) bits.push('HDR tone-mapped to SDR');
    return 'Game window (capture helper): ' + bits.join(', ') + '.';
  };

  async function shot(opts = {}) {
    const { maxWidth = 1280, overlay = true, fresh = false, format = 'jpeg', quality = 85, save, focus } = opts;
    ensureRoom('another picture');
    const camInfo = focus !== undefined ? await aim(opts) : null;
    try {
      let img, info;
      let fallbackBecause = null;
      if (s.h && !s.h.simulator && !s.offline && s.h.pid && cap.built()) {
        try {
          const r = await cap.call('still', {
            pid: s.h.pid, maxWidth, overlay, format, quality, fresh,
            // After a camera cut the game shows the new view a frame or two later.
            ...(camInfo ? { settleFrames: 4, settleMaxMs: 600 } : {}),
          }, { timeoutMs: 10000 });
          img = { data: r.data, mimeType: r.mimeType, note: summary(r) };
          info = { via: 'helper', width: r.width, height: r.height, sourceWidth: r.sourceWidth, sourceHeight: r.sourceHeight, ms: r.ms, bytes: r.bytes,
            overlay: r.overlay, window: r.window, frame: r.frame, hdr: r.hdr, warm: r.warm,
            ...(r.notes ? { notes: r.notes } : {}), ...(r.freshNote ? { freshNote: r.freshNote } : {}), ...(r.border ? { border: r.border } : {}) };
        } catch (e) { fallbackBecause = e.message; }
      } else if (s.h && !s.h.simulator && !s.offline) fallbackBecause = cap.built() ? 'the game process is not known' : 'the capture helper is not built (capture\\build.bat)';
      if (!img) {
        const t0 = Date.now();
        try {
          img = await files.screenshot(s.h, { maxWidth });
        } catch (e) {
          throw new GtaError(`No picture: ${e.message}${fallbackBecause ? ` (the capture helper failed first: ${fallbackBecause})` : ''}`);
        }
        const simulator = !!(s.h && s.h.simulator);
        info = { via: simulator ? 'simulator' : 'powershell', ms: Date.now() - t0,
          overlay: { requested: !!overlay, included: false, detail: [simulator ? 'the simulator has no window' : 'the PowerShell picture leaves out layered windows, where ViceHook draws game.hud and game.notify text'] },
          ...(fallbackBecause ? { fallbackBecause } : {}) };
        img.note = `${img.note || 'the game window'} (${info.via}${fallbackBecause ? `; the capture helper was not used: ${fallbackBecause}` : ''})`;
      }
      if (save && img.data) {
        const fs = await import('node:fs');
        const p = path.resolve(String(save));
        fs.mkdirSync(path.dirname(p), { recursive: true });
        fs.writeFileSync(p, Buffer.from(img.data, 'base64'));
        info.saved = p;
      }
      if (camInfo) {
        img.focusVerified = !!(camInfo.value && camInfo.value.focusVerified);
        info.focusVerified = img.focusVerified;
        info.camera = camInfo;
        // What the director found about the framing, said at the top where it is read.
        const fr = camInfo.value && (camInfo.value.framing || camInfo.value);
        if (fr && fr.onScreen === false) info.warning = 'the target is not on screen in this picture';
        else if (fr && fr.occluded === true) info.warning = `something stands between the camera and the target${fr.occludedBy ? ' (' + fr.occludedBy + ')' : ''}: pass angleDeg (0 = in front of the target, 90 = its left) or a larger height for another side`;
      }
      img.via = info.via;
      s.images.push(img);
      return info;
    } finally {
      if (camInfo) await req('camera.release', {}).catch(() => {});
    }
  }

  // Attaches pictures from files while the budget lasts; says for each whether it was.
  const attachFiles = async (list, note) => {
    let n = 0;
    for (const f of list) {
      const b = budget();
      f.attached = false;
      if (b.left <= 0) continue;
      const data = await fromFile(f.path);
      if (data.length > b.bytesLeft) continue;
      s.images.push({ data, mimeType: f.mimeType || 'image/jpeg', note: note(f) });
      f.attached = true;
      n++;
    }
    return n;
  };

  const capture = {
    async sheet({ frames = 12, everyMs = 250, width = 1600, columns, overlay = true, format = 'jpeg', quality = 82, save, attach = true } = {}) {
      const pid = needHelper('capture.sheet');
      if (attach) ensureRoom('the contact sheet');
      const out = save ? path.resolve(String(save)) : cap.outPath(`sheet-${cap.stamp()}.${format === 'png' ? 'png' : 'jpg'}`);
      const n = Math.max(1, Math.min(64, frames | 0));
      const r = await cap.call('sheet', { pid, count: n, intervalMs: everyMs, width, ...(columns ? { columns } : {}), overlay, format, quality, out },
        { timeoutMs: 15000 + n * (everyMs + 200) });
      const res = { path: r.path, width: r.width, height: r.height, columns: r.columns, rows: r.rows, frames: r.frames, stats: r.stats,
        window: r.window, overlay: r.overlay, hdr: r.hdr, ms: r.ms };
      res.attached = attach ? (await attachFiles([{ path: r.path, mimeType: r.mimeType }], () => `Contact sheet: ${n} frames ${everyMs} ms apart, read left to right, top to bottom (${r.path}).`)) > 0 : false;
      return res;
    },

    async burst(count = 6, { everyMs = 250, maxWidth = 960, overlay = true, attach = true, format = 'jpeg', quality = 85, dir } = {}) {
      const pid = needHelper('capture.burst');
      const n = Math.max(1, Math.min(240, count | 0));
      const outDir = dir ? path.resolve(String(dir)) : cap.outPath(`burst-${cap.stamp()}`);
      (await import('node:fs')).mkdirSync(outDir, { recursive: true });
      const r = await cap.call('burst', { pid, count: n, intervalMs: everyMs, maxWidth, overlay, format, quality, outDir, prefix: 'frame' },
        { timeoutMs: 15000 + n * (everyMs + 300) });
      const framesOut = r.frames.map(f => ({ i: f.i, path: f.path, clockMs: f.clockMs, offsetMs: f.offsetMs, lateMs: f.lateMs, repeated: f.repeated, mimeType: f.mimeType }));
      const attachedCount = attach ? await attachFiles(framesOut, f => `Burst frame ${f.i + 1} of ${n}, +${f.offsetMs} ms${f.repeated ? ' (same game frame as the one before)' : ''}.`) : 0;
      for (const f of framesOut) delete f.mimeType;
      const res = { dir: outDir, frames: framesOut, stats: r.stats, window: r.window, overlay: r.overlay, hdr: r.hdr, attachedCount, ms: r.ms };
      if (attach && attachedCount < n) res.note = `${n} frames saved in ${outDir}; ${attachedCount} attached (a script attaches at most ${MAX_PICTURES} pictures). capture.sheet shows them in one picture.`;
      return res;
    },

    async start({ maxSeconds = 60, fps = 30, maxWidth = 1280, audio = true, overlay = true, maxMB, out } = {}) {
      const pid = needHelper('capture.start');
      const file = out ? path.resolve(String(out)) : cap.outPath(`clip-${cap.stamp()}.mp4`);
      const r = await cap.call('clipStart', { pid, out: file, maxSeconds, fps, maxWidth, audio, overlay, ...(maxMB ? { maxMB } : {}) }, { timeoutMs: 15000 });
      return { clip: r.clip, path: r.path, width: r.width, height: r.height, fps: r.fps, maxMs: r.maxMs, sound: r.sound, encoder: r.encoder,
        startClockMs: r.startClockMs, window: r.window, ...(r.border ? { border: r.border } : {}) };
    },

    async stop(clip, { sheetFrames = 9, sheetWidth = 1280, attach = true } = {}) {
      needHelper('capture.stop');
      const id = clip && typeof clip === 'object' ? clip.clip : clip;
      const r = await cap.call('clipStop', { ...(id ? { clip: id } : {}), }, { timeoutMs: 120000 })
        .catch(e => { throw new GtaError(`capture.stop: ${e.message}`); });
      const res = r.result;
      // The sheet is made from the finished file (decoded back), so it is asked for once the file is closed.
      const sheetPath = res.path.replace(/\.mp4$/i, '') + '-sheet.jpg';
      if (sheetFrames > 0) {
        try {
          const sh = await cap.call('clipSheet', { path: res.path, out: sheetPath, sheetFrames, sheetWidth }, { timeoutMs: 60000 });
          res.sheet = { path: sh.path, decodedFrames: sh.decodedFrames, from: sh.from };
          if (attach && budget().left > 0) res.sheet.attached = (await attachFiles([{ path: sh.path, mimeType: sh.mimeType }], () => `Contact sheet of the clip ${res.path}, decoded from the file (${sh.decodedFrames} frames).`)) > 0;
        } catch (e) { res.sheet = { error: e.message }; }
      }
      return res;
    },

    async clip({ seconds = 5, fps = 30, maxWidth = 1280, audio = true, overlay = true, maxMB, out, sheetFrames = 9 } = {}) {
      const c = await capture.start({ maxSeconds: seconds + 5, fps, maxWidth, audio, overlay, maxMB, out });
      let result;
      try {
        await sleep(Math.max(0, seconds) * 1000);
      } finally {
        // Stopped here even when the script is being stopped, so the file is finished and plays.
        result = await capture.stop(c.clip, { sheetFrames });
      }
      return result;
    },

    async sound({ seconds = 5, out } = {}) {
      const pid = needHelper('capture.sound');
      const file = out ? path.resolve(String(out)) : cap.outPath(`sound-${cap.stamp()}.wav`);
      const r = await cap.call('sound', { pid, seconds, out: file }, { timeoutMs: 15000 + seconds * 1000 });
      return { path: r.path, seconds: r.seconds, ms: r.ms, sound: r.sound, startClockMs: r.startClockMs, format: r.format };
    },

    async status() {
      const st = cap.status();
      if (st.running) {
        try { st.clips = (await cap.call('clipStatus', {}, { timeoutMs: 5000 })).clips; } catch (e) { st.clips = `unknown: ${e.message}`; }
      } else st.clips = [];
      st.clockMs = Math.round(cap.clockMs());
      return st;
    },

    async windows() {
      const pid = needHelper('capture.windows');
      const r = await cap.call('windows', { pid }, { timeoutMs: 10000 });
      return { window: r.window, class: r.class, overlays: r.overlays, display: r.display };
    },
  };

  return { globals: { shot, capture } };
}

export const checks = [
  // The simulator has no window: shot() takes the fallback path and attaches its one-pixel test picture.
  { name: 'shot falls back without a window', in: ['sim'], image: true,
    code: 'const r = await shot(); const st = await capture.status(); log(r); let why = "", whyB = ""; try { await capture.sheet() } catch (e) { why = e.message } try { await capture.burst(2) } catch (e) { whyB = e.message } return r.via === "simulator" && r.overlay.included === false && typeof st.built === "boolean" && /simulator has none/.test(why) && /simulator has none/.test(whyB)' },
  // In the game: the helper path, warm and fast, with the window state reported.
  { name: 'still through the helper is fast', in: ['game'], image: true,
    code: 'const a = await shot({ maxWidth: 640 }); const b = await shot({ maxWidth: 640 }); log(a.via, a.ms, b.ms, a.window, a.hdr); return a.via === "helper" && b.ms < 150 && b.width === 640 && typeof b.frame.clockMs === "number"' },
  // game.hud text is drawn in ViceHook's overlay: the picture must include that window. Logged: the overlay detail
  // (which window, how old its picture), and whether a picture without it differs (the text is really there).
  { name: 'hud text is in the picture', in: ['game'], changes: true, image: true,
    code: `await game.hud(["AUTEUR CAPTURE CHECK"], { for: 8000, size: 0.05, name: "verify-capture-hud" });
try {
  // ViceHook hides the overlay when another window covers the game.
  const untilMs = Date.now() + 6000;
  do {
    await sleep(200);
    if ((await capture.windows()).overlays.length) break;
  } while (Date.now() < untilMs);
  const on = await shot({ fresh: true, save: "build/captures/check-hud-on.jpg" });
  const off = await shot({ overlay: false, save: "build/captures/check-hud-off.jpg" });
  log(on.overlay, on.ms, off.bytes);
  if (!on.overlay.included && on.window.occluded) throw Error("ViceHook hides the HUD while the game is covered. Run this check with the game in plain view.");
  return on.via === "helper" && on.overlay.included === true && off.overlay.included === false;
} finally { await game.stopJob("verify-capture-hud"); }` },
  // The game runs on an HDR display here: 16-bit frames, tone-mapped, and said so. Logged: the display's SDR white and
  // peak as Windows reports them, and the time a 4K HDR still takes.
  { name: 'hdr is tone-mapped and reported', in: ['game'], image: true,
    code: 'await shot({ maxWidth: 1280 }); const r = await shot({ maxWidth: 1280 }); log(r.hdr, r.ms, r.sourceWidth, r.sourceHeight, r.window); return r.via === "helper" && (r.hdr.display ? r.hdr.toneMapped === true : r.hdr.toneMapped === false) && r.ms < 150' },
  // focus: the camera director aims, the helper waits a few frames for the new view, the camera is given back.
  { name: 'shot with focus through the camera director', in: ['game'], changes: true, image: true,
    code: 'const r = await shot({ focus: me, distance: 4, height: 1 }); log(r.focusVerified, r.camera && r.camera.state, r.ms); const st = await cam.status(); return r.via === "helper" && typeof r.focusVerified === "boolean"' },
  { name: 'burst saves and attaches two frames', in: ['game'], image: true,
    code: 'const r = await capture.burst(2, { everyMs: 150 }); log(r.stats); return r.attachedCount === 2 && r.frames.length === 2 && r.frames.every(f => f.attached && f.path) && r.frames[0].path !== r.frames[1].path && r.stats.intervalMs === 150' },
  { name: 'contact sheet of the game', in: ['game'], image: true,
    code: 'const r = await capture.sheet({ frames: 6, everyMs: 200, width: 1200 }); log(r.stats); return r.attached && r.frames.length === 6 && r.stats.maxLateMs < 100' },
  { name: 'clip with the game sound', in: ['game'], image: true,
    code: 'const r = await capture.clip({ seconds: 3, sheetFrames: 4 }); log(r.frames, r.sound, r.file); return r.file.ok && r.file.videoFrames >= 60 && r.file.hasAudio && r.sheet.decodedFrames === 4' },
  { name: 'sound of the game alone', in: ['game'],
    code: 'const r = await capture.sound({ seconds: 2 }); log(r.sound); return r.ms >= 1990 && typeof r.sound.peakDb === "number"' },
];
