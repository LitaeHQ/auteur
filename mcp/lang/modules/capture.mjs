// Seeing and hearing what a script directs: stills in tens of milliseconds, bursts, contact sheets (a few seconds
// of motion in one picture), clips with the game's own sound, sound alone, and ViceHook's overlay (game.hud,
// game.notify) in the picture. All of it comes from the capture helper (mcp/capture.mjs, capture/), which captures
// the game's window from outside the game: it never runs code in the game or touches its graphics device.
//
// shot() replaces the engine's: same options (focus and the camera director included), the helper's picture when it
// is built and works, and the old PowerShell picture (mcp/screenshot.ps1) when it is not; the answer says which. The
// MCP screenshot tool runs shot(), so it takes the same path.
import path from 'node:path';
import { createHash } from 'node:crypto';
import { crc32, inflateSync } from 'node:zlib';
import * as captureHelper from '../../capture.mjs';
import { parseColour } from './materials.mjs';
import { oneOrAll, aFile } from '../given.mjs';
import { optionKeys, optionsLike } from '../options.mjs';
import { preferences, questionOnce } from '../../setup.mjs';
import { follow } from '../../preferences.mjs';
import { measureHdr, readHdrPng } from '../hdr_png.mjs';
import { readyToRecord } from '../ready_to_record.mjs';
import { band, findIn, level, readWav, tones as strongestTones } from '../sound_measure.mjs';

const MAX_PICTURES = 12;          // pictures one script attaches (a contact sheet is one picture)
const MAX_BYTES = 8 * 1024 * 1024; // their base64, together: a tool result has to stay reasonable to read
const OBSERVE_HEIGHT = 720;

export const api = [
  { name: 'shot', sig: 'shot({ maxWidth = 1280, overlay = true, fresh = false, format = "jpeg", quality = 85, save, attach = true, focus: entity | list, distance, height, angleDeg, fov, cutSettleMs = 450, frames: "auto" | "window" | "game", hdr = false, shows: text, verdict = true } = {})',
    returns: '{ via: "helper" | "game" | "powershell" | "simulator", subjects?: [{ handle, inFrame, screen, top }], width, height, ms, overlay: { requested, included, detail }, window: { minimized, occluded, foreground, coveredBy, width, height }, frame: { clockMs, ageMs }, hdr: { display, frames, toneMapped, sdrWhiteNits?, peakNits?, aboveWhite?, kept? }, saved?, framingVerified?, framingEvidence?, opticalFocusVerified: null, focusVerified?, cutSettle?, freshRequested, camera?, fallbackBecause?, verdict? }',
    tags: ['flow', 'see', 'picture', 'screenshot', 'capture', 'overlay', 'hud'],
    summary: 'Attach a picture of the game window to the result, and say how it was taken. With the capture helper built (capture\\build.bat) a picture takes about 10-30 ms once the capture is warm (the first one about 100 ms), comes from the compositor (so a covered window still shows the game, not what covers it) and includes ViceHook\'s overlay, where game.hud and game.notify text is drawn (overlay: false leaves it out). Of a covered or minimised game, whose overlay ViceHook hides, the helper draws the game.hud text into the picture itself (overlay.drawnBy: "capture helper"); game.notify messages are not in that one. Without the helper, or when it fails, the older PowerShell picture is taken (1-2 s, no overlay) and fallbackBecause says why. A window that gives only black (the computer has no display, or its session is disconnected) is answered with the frame the game itself drew: via "game", 0.3-0.5 s. fresh: true waits (up to 250 ms) for a frame drawn after the call. frames: "game" takes the game\'s own frame instead of its window\'s picture. hdr: true (or a file path) keeps the frame\'s HDR values too: a PNG of 16 bits a colour (PQ, BT.2020) at hdr.kept.path, without the overlay, which capture.light measures; the attached picture is tone-mapped. That needs a game that draws HDR: hdr = on in its settings.ini at its start, and an HDR screen or, on an ordinary one, a game started with the environment variable AUTEUR_HDR_FRAMES=on. hdr.frames says whether this frame was HDR (hdr.display is only the screen), peakNits the brightest pixel in it, aboveWhite the share of its pixels above sdrWhiteNits (203); of an SDR frame nothing is kept, and hdr.kept.why says so. focus points the camera director at an entity, a group, a point [x, y, z] or several entities ([a, b]: aimed at their middle from far enough to hold them all, and two are seen from square to the line between them, on the player\'s side, so neither hides the other; subjects then says for each where it projects and whether it is inside the frame, read while the camera is held) first (distance and height in metres, angleDeg in degrees round the target, fov in degrees), waits the requested cutSettleMs (bounded 0–3000; opt out with 0) after verified aim, then captures and releases. cutSettle describes the completed wait, not a confirmed transition. freshRequested describes the request, not the result; check freshNote and frame separately. framingVerified checks director-reported rendering, projection, and a clear ray at aim time; framingEvidence identifies this observation as not synchronized to the captured pixels. opticalFocusVerified is always null. Deprecated focusVerified is a legacy camera-only hint, not optical focus. save: a file path to keep a copy; with attach: false only the file is made (to compare with vision.diff), and it does not count as one of the script\'s pictures. frame.clockMs is the monotonic clock (process.hrtime, ms) of the frame; frame.ageMs how old it was when taken (a still scene sends no new frames, so a large age there is normal). A minimised window gives its last picture with window.minimized: true, or an error when there is none. A script attaches at most 12 pictures (8 MB): capture.sheet shows motion in one. fresh: true waits for a picture made after the call (up to 0.25 s); a number waits for that many new pictures, which is quicker. shows: "a sentence" checks that the picture shows it, and verdict in the answer says what is right, what is wrong, where, and the code that repairs it (vision.check, about a second and a half more). Without it verdict is there only when something Auteur made in view looks broken (floating, sunk in, no pose, see-through); verdict: false leaves that out.',
    example: 'await game.hud(["Act 1"], { for: 3000 }); const s = await shot(); return [s.via, s.overlay.included, s.window.occluded]' },
  { name: 'capture.observe', sig: 'await capture.observe({ frames = 2, everyMs = 200, maxWidth = 640, maxAgeMs = 250, overlay = false, region = [0,0,1,1], threshold = 12, inside: list, ignoreMoving = false, ignoreShading = false, tint: colour, previous: name | object } = {})',
    returns: '{ state: "captured" | "partial", semanticVerdict: null, requested, attached, frames: [{ image, clockMs, index, fresh, repeated, window, crop, camera, issues, tones?, delta? }], stopped? }',
    tags: ['capture', 'observe', 'see', 'evidence', 'before and after', 'change', 'pixels', 'camera', 'verification'],
    changes: 'images', required: ['state', 'frames', 'attached', 'semanticVerdict'],
    summary: 'Request 1-4 fresh PNGs from the helper without moving the camera. Or pass the original previous report from this script to compare its last frame with the next. Image numbers are 1-based across the script. Wait everyMs (0-2000) between samples. maxWidth 160-960 px, height at most 720. maxAgeMs (1-2000) bounds the time from the camera status reply to the game frame, and from frame to receipt. Partial means evidence is missing or suspect: see stopped, issues and delta.skipped. Camera status and optional overlay are not synchronized to the pixels. A covered window is still captured; a minimized, approximate, stale or repeated frame is not used for a delta. delta.changed counts pixels in normalized [left,top,right,bottom] whose largest RGB channel difference from the preceding image is at least threshold (1-255). delta.changedBox is the normalized rectangle round the dense groups of those pixels (cells about 1/80 of the width with a quarter of their pixels changed, joined when they touch; the largest group and any at least 15% its size; null when nothing is dense): where in the picture the change is, without scattered pixels. ignoreMoving: true leaves out the pixels where the scene moves by itself: those that differed between the earlier frames of this report or of previous (frames taken with ignoreMoving and no change in between), widened by 4 pixels; delta.ignored counts them. Take 3 frames first, then the frame after your change with previous and ignoreMoving. ignoreShading: true counts apart (delta.shaded) the pixels whose red, green and blue all moved the same way while their proportions stayed within 0.12, or from or to near black: a shadow cast or lifted on the same surface, not a different thing drawn there (with inside, only pixels outside that box are tested: within it every change counts). tint: a colour (name, hex or RGB): a pixel then counts as changed only when it gained at least threshold of that colour and ended within 30 degrees of its hue, which finds a recolour that barely moves brightness (tinted glass). inside: a second normalized box; delta.inside.changed counts the changed pixels that fall in it, to compare a change with a projected box (spatial.inPicture does this for an entity). On reliable frames, tones reports regional 8-bit luma percentiles (p05, lower median, p95) and pixel counts near black (≤8) and white (≥247) after any tone mapping, not display brightness. Compare poseChanged too: images are not aligned or interpreted. Neither a pixel change nor captured proves what happened in the scene. Check game readbacks separately.',
    example: 'const before = await capture.observe({ frames: 1 }); await sleep(500); const after = await capture.observe({ frames: 1, previous: before, region: [0.25, 0.25, 0.75, 0.75] }); return { before, after }' },
  { name: 'capture.colourChange', sig: 'capture.colourChange({ before: object, after: object, restored?: object, target: list, control: list, colour, minGain = 16, minFraction = 0.2, maxDrift = 0.05 })',
    returns: '{ state: "measured" | "partial", semanticVerdict: null, score: number | null, isolatedGain: boolean | null, backToBaseline: boolean | null, images, applied?, restoration?, issues }',
    tags: ['capture', 'observe', 'colour', 'color', 'pixels', 'visual', 'compare', 'before and after', 'pink', 'palette', 'isolation', 'control', 'restore', 'correction'],
    required: ['state', 'score', 'isolatedGain', 'backToBaseline', 'semanticVerdict'],
    summary: 'Measure a tint change against a separate untouched region. Use original overlay-free capture.observe reports in one script, fixed camera; compares their last frames. target and control: disjoint normalized [left,top,right,bottom] boxes of at least 16 pixels each. Use 0 ≤ maxDrift < minFraction ≤ 1. colour: a non-grey material name, hex RGB or RGB array. Count pixels gaining at least minGain (12–255) of tint both directly and after normalizing peak RGB to 255, ending within 30° of the requested hue. score is target fraction minus control fraction. isolatedGain needs score ≥ minFraction. Check optional restored against before in BOTH regions. A drift is a pixel moving ≥12 in any RGB channel or ≥minGain in tint. More than maxDrift fraction in the control or a failed restoration makes score null, as do missing or incomparable frames. For intent.correct use a numeric read of score with want:{min:0.2}; throw on null. Measurements concern encoded pixels only. They neither identify objects nor prove an edit, rollback or alignment: inspect attached images and check bindings separately.',
    example: 'const before = await capture.observe({frames:1}); /* apply edit, hold camera */ const after = await capture.observe({frames:1, previous:before}); /* undo edit */ const restored = await capture.observe({frames:1, previous:after}); return capture.colourChange({before,after,restored,target:[0.2,0.3,0.4,0.7],control:[0.6,0.3,0.8,0.7],colour:"pink"})' },
  { name: 'capture.show', sig: 'capture.show({ seconds, as: "pictures" | "video" | "both" | "nothing", ...options } = {})', returns: '{ as, shown: [paths of the files], picture?, video?, instead?, fromPreferences?, askUser? }',
    tags: ['show me', 'show the result', 'see', 'picture', 'video', 'result', 'let me see', 'pictures or video', 'preferences'],
    summary: 'Show the user the result the way they like it, as they saved it with setup.prefer({ show }): pictures (one picture, or with seconds a contact sheet of that time), video (a clip of seconds, 6 if not given), both, or nothing. Give the user the files in shown. as: "pictures" | "video" | "both" says it for this one time. Without the capture helper a video becomes a picture, and instead says why. Other options go to shot (focus, distance, ...) and capture.clip (fps, audio, ...). askUser, when it is there, is a question for the user that is handed out only once.',
    example: 'const r = await capture.show(); return [r.as, r.shown]' },
  { name: 'capture.sheet', sig: 'capture.sheet({ frames = 12, everyMs = 250, width = 1600, columns, overlay = true, format = "jpeg", quality = 82, attach = true, save } = {})',
    returns: '{ path, width, height, columns, rows, frames: [{ i, clockMs, offsetMs, repeated }], stats: { frames, intervalMs, spanMs, repeated, maxLateMs, meanFrameGapMs }, window, overlay, attached, warnings? }',
    tags: ['see', 'picture', 'motion', 'contact sheet', 'storyboard', 'capture', 'animation', 'timing'],
    summary: 'Several frames of the game window, everyMs apart, tiled into ONE picture (attached) with each tile\'s number and time since the first: the way to look at motion (a camera move, an animation, a car chase) without a dozen pictures. frames up to 64; everyMs 0 takes every new frame the game shows. A tile marked "(same frame)" is one the game had not replaced yet (repeated counts them). The file stays at path. Needs the capture helper (no PowerShell fallback).',
    example: 'await cam.lookAt(me, { distance: 6 }); const sheet = await capture.sheet({ frames: 9, everyMs: 333 }); await cam.release(); return sheet.stats' },
  { name: 'capture.burst', sig: 'capture.burst(count = 6, { everyMs = 250, maxWidth = 960, overlay = true, attach = true, format = "jpeg", quality = 85, dir } = {})',
    returns: '{ dir, frames: [{ i, path, clockMs, offsetMs, lateMs, repeated, attached }], stats: { frames, intervalMs, spanMs, repeated, maxLateMs, meanFrameGapMs }, window, overlay, attachedCount, warnings? }',
    tags: ['see', 'picture', 'burst', 'sequence', 'capture', 'timing'],
    summary: 'count separate pictures of the game window, everyMs apart (0: every new frame), each saved as a file; as many as the script\'s picture budget allows are attached (attach: false attaches none). Each frame has the monotonic clockMs of the game frame, so it can be matched with events a script timed with game calls. For looking at motion, capture.sheet is one picture instead of many. Needs the capture helper.',
    example: 'const b = await capture.burst(4, { everyMs: 500 }); return b.frames.map(f => f.offsetMs)' },
  { name: 'capture.clip', sig: 'capture.clip({ seconds = 5, fps = 30, maxWidth = 1280, audio = true, overlay = true, maxMB, out, sheetFrames = 9, soundFrom = "auto", shows: text } = {})  |  capture.start({ maxSeconds = 60, fps, maxWidth, audio, overlay, maxMB, out, soundFrom, frames = "auto", leadMs, count })  |  capture.stop(clip?, { sheetFrames })',
    returns: '{ path, bytes, durationMs, width, height, fps, frames: { written, dropped, repeated, minimized, withOverlay }, silent, soundFrom, sound: { present, peakDb, rmsDb, fromProcessMs, silenceFilledMs, why?, lost? } | "none: why", file: { ok, durationMs, videoFrames, hasAudio, audioMs }, sheet: { path, decodedFrames }, startClockMs, endClockMs, stopped, warnings? }',
    tags: ['video', 'record', 'clip', 'film', 'movie', 'sound', 'audio', 'capture', 'take', 'mp4'],
    summary: 'Record the game window as an MP4 (H.264) with the game\'s own sound (AAC; only the game\'s process, not the rest of the machine), with ViceHook\'s overlay in the picture. frames: "game" takes the game\'s own frames instead of what Windows shows of its window: a window behind others gets only a few new pictures a second from Windows, so "auto" does the same for one that is covered or minimised. Whatever can be read beforehand and would spoil the recording (memory, disk, folder, a game that shows nothing new) is told before it begins; warnings says what the game\'s settings do to it (frame generation, a frame limit below fps, a picture that is not 16:9). leadMs begins the recording that long from now (startClockMs says when), count ends it after so many frames. capture.clip records for seconds and returns when done (keep it under the script\'s timeout_s); capture.start begins a recording that keeps going while the script directs the scene (and after the script ends, until capture.stop or maxSeconds, default 60), capture.stop(clip) ends it (without a clip the newest one this client began; another client\'s is refused with whose it is). The answer never holds the video: it gives the file path, a contact sheet decoded FROM the file (attached: proof the clip plays, and a look at it), what the file holds read back from it (file.videoFrames, file.hasAudio), dropped frames (the helper fell behind), repeated ones (the game showed no new frame), whether there was sound (silent: true when nothing was louder than -50 dBFS, and sound.why). soundFrom is as in capture.sound. The size is fixed at the start (the window fitted in maxWidth); a window resized later is fitted into it. maxMB caps the file size. startClockMs and endClockMs are on the monotonic clock. Needs the capture helper.',
    example: 'const c = await capture.start({ maxSeconds: 30 }); await cam.lookAt(me, { distance: 5 }); await sleep(4000); await cam.release(); const take = await capture.stop(c.clip); return [take.path, take.file.videoFrames, take.silent]' },
  { name: 'capture.sound', sig: 'capture.sound({ seconds = 5, out, soundFrom = "auto" } = {})',
    returns: '{ path, seconds, silent, soundFrom, sound: { present, peakDb, rmsDb, fromProcessMs, silenceFilledMs, why?, lost? }, startClockMs }',
    tags: ['sound', 'audio', 'listen', 'hear', 'speech', 'music', 'capture', 'wav'],
    summary: 'Record only the game\'s sound for seconds (WAV, 16-bit, 48 kHz stereo): what the game\'s process plays, nothing else on the machine. soundFrom "game" copies what the game hands to Windows, at full level even when its user turned it down in the volume mixer; "windows" records what Windows plays for it, after that volume; "auto" takes the first and falls back to the second (the answer says which). A PC without a sound output (headset off) records too: the game then plays to an output of its own that nobody hears, soundFrom says "game, without an output on this PC", and a real output is used as soon as there is one. silent: true means nothing louder than -50 dBFS was heard (sound.why says why), sound.lost says in words what the game played and the recording could not keep (missing when nothing was), peakDb and rmsDb say how loud; fromProcessMs how much came from the game (the rest is silence it did not play). The way to confirm a line of speech, a radio or an effect actually played. Needs the capture helper.',
    example: 'const heard = await capture.sound({ seconds: 3 }); return heard.sound' },
  { name: 'capture.hdr', sig: 'await capture.hdr()', returns: '{ screen, wanted, answering, watching, asked, answered, colourSpacesSet, lastColourSpace, lastResult, why? }',
    tags: ['capture', 'hdr', 'screen', 'display', 'hdr10', 'colour space'],
    summary: 'Whether this game can give HDR pictures, and why not. screen: Windows has a screen in HDR mode. wanted: the game was started with AUTEUR_HDR_FRAMES=on, so on an ordinary screen it is told of an HDR one (answered: how often since the addon was loaded), in its own process only, and the colour space it sets is watched (watching). Without the variable the addon does none of this and only asks Windows about the screens, now. lastColourSpace: what the game set (12 is HDR10, 0 SDR, -1 not seen), lastResult Windows\' answer to that (0 is yes). That a frame is HDR only shot() can say: hdr.frames.',
    example: 'const s = await shot({ frames: "game" }); return [s.hdr?.frames, await capture.hdr()]' },
  { name: 'capture.light', sig: 'await capture.light(file, { region = [0, 0, 1, 1], white = 203 } = {})',
    returns: '{ width, height, peakNits, meanNits, aboveWhite, pixelsAbove, whiteNits, brightestAt: [x, y] }',
    tags: ['capture', 'hdr', 'brightness', 'nits', 'light', 'highlights', 'measure', 'picture'],
    summary: 'How bright an HDR picture is, in nits, read from the file that shot({ hdr: true }) keeps (give hdr.kept.path, or the result of the shot). region is [left, top, right, bottom] from 0 to 1. A pixel counts by its brightest colour. aboveWhite is the share of the pixels above white nits and pixelsAbove their number: 0 for everything an SDR picture could hold. brightestAt is from 0 to 1 too. These are the nits the game asks the screen for, not what a screen shows. Any other picture is refused.',
    example: 'const { outDir } = await capture.status(); const s = await shot({ hdr: true, attach: false, save: outDir + "/light.png" }); return s.hdr.kept.saved ? await capture.light(s, { region: [0.25, 0.25, 0.75, 0.75] }) : s.hdr.kept.why' },
  { name: 'capture.hear', sig: 'capture.hear(recording, { from = 0, to: number, everyMs = 250, band: [lowHz, highHz], like: file, whole = false } = {})',
    returns: '{ seconds, silent, rmsDb, peakDb, over: [{ at, rmsDb, bandDb? }], tones: [{ hz, db }], bandDb?, like?: { match, at, gainDb, heard, why? } }',
    tags: ['sound', 'audio', 'measure', 'loudness', 'level', 'frequency', 'quiet', 'compare', 'verify', 'clip'],
    summary: 'Measure what is in a recording: a clip (its answer or the .mp4; the sound track is decoded from the file) or a WAV. Levels in dBFS for the stretch from..to (seconds from its start) and every everyMs in it, the strongest tones, and with band the level between two frequencies. like: a 16-bit WAV that may be in it: match is 0 to 1 whatever the loudness (above about 0.3 it is there, a different sound stays near 0.1), at says when, gainDb how much quieter than the file. heard is how much of the length of like was compared: below 1 the recording begins or ends in the middle of it (match is then about that part, a different sound can reach 0.25, and why says so), 0 when the recording is too short to tell. whole: true compares only where all of it fits. To find when something happened in a clip, take capture.clock() then and subtract the clip\'s startClockMs.',
    example: 'const c = await capture.start({ maxSeconds: 10 }); await sleep(3000); const take = await capture.stop(c.clip); return await capture.hear(take, { band: [300, 600] })' },
  { name: 'capture.status', sig: 'capture.status()  |  capture.windows()  |  capture.clock()',
    returns: 'status: { built, running, helper, outDir, clips: [...] }; windows: { window, overlays: [{ hwnd, class }], display: { hdr, sdrWhiteNits } }',
    tags: ['capture', 'status', 'window', 'overlay', 'hdr'],
    summary: 'status: whether the capture helper is built and running, where captures are written, and the clips recording now. windows: the game\'s window as the helper sees it (minimised, covered and by what, in front or not), the overlay windows shown over it, and whether its display is HDR (HDR pictures are tone-mapped to SDR and say so).',
    example: 'return [await capture.status(), await capture.windows()]' },
];

// Decode only the helper's non-interlaced RGB(A) PNGs, as in capture/test.mjs. Bound inflation by
// the requested image size. A truncated picture or unknown filter is not a black, unchanged frame.
export function decodeStill(r, maxWidth) {
  return decodePngStill(r, maxWidth, false);
}

// Explicit offline authored-layer byte transport. The capture/helper API
// above remains opaque-only and cannot opt into this path.
export function decodeTransparentStill(r, maxWidth) {
  return decodePngStill(r, maxWidth, true);
}

// Any 8-bit RGB(A) non-interlaced PNG up to 1920 x 1200 (a saved game picture): { width, height, px, channels }.
export function decodePng(png) {
  if (!Buffer.isBuffer(png) || png.length < 33 || png.toString('hex', 0, 8) !== '89504e470d0a1a0a') throw Error('not a PNG');
  const width = png.readUInt32BE(16), height = png.readUInt32BE(20);
  if (width < 1 || width > 1920 || height < 1 || height > 1200) throw Error('unexpected picture dimensions');
  return { width, height, ...decodePngStill({ width, height, data: png, mimeType: 'image/png', bytes: png.length }, 1920, true, 1200) };
}
// The change between two decoded pictures of one size, as capture.observe counts it.
export function comparePixels(before, after, region, threshold, opts = {}) {
  const wrap = d => ({ px: d.px, channels: d.channels, frame: { width: d.width, height: d.height } });
  return pixelDelta(wrap(before), wrap(after), region, threshold, opts.inside, null, !!opts.ignoreShading, opts.tintAxis || null);
}
export { tintDirection };

function decodePngStill(r, maxWidth, allowAlpha, maxHeight = OBSERVE_HEIGHT) {
  const { width: w, height: h } = r;
  if (!Number.isInteger(w) || w < 1 || w > maxWidth || !Number.isInteger(h) || h < 1 || h > maxHeight)
    throw Error('unexpected picture dimensions');
  const png = Buffer.isBuffer(r.data) ? r.data : Buffer.from(r.data, 'base64');
  if (r.mimeType !== 'image/png' || png.length !== r.bytes || png.toString('hex', 0, 8) !== '89504e470d0a1a0a')
    throw Error('missing or truncated PNG');
  let channels, end = false;
  const parts = [];
  for (let i = 8; i + 12 <= png.length;) {
    const n = png.readUInt32BE(i), type = png.toString('latin1', i + 4, i + 8), stop = i + 8 + n;
    if (stop + 4 > png.length || crc32(png.subarray(i + 4, stop)) !== png.readUInt32BE(stop)) throw Error('damaged PNG chunk');
    const b = png.subarray(i + 8, stop);
    if (type === 'IHDR') {
      if (i !== 8 || n !== 13 || b.readUInt32BE(0) !== w || b.readUInt32BE(4) !== h ||
          b[8] !== 8 || ![2, 6].includes(b[9]) || b[10] || b[11] || b[12]) throw Error(w <= 1 && h <= 1 ? 'the simulator draws no picture: only the game can show it' : 'unsupported PNG header');
      channels = b[9] === 2 ? 3 : 4;
    } else if (type === 'IDAT') parts.push(b);
    else if (type === 'IEND') { end = n === 0 && stop + 4 === png.length; break; }
    i = stop + 4;
  }
  if (!channels || !parts.length || !end) throw Error('incomplete PNG');
  const stride = w * channels, size = h * (1 + stride);
  const raw = inflateSync(Buffer.concat(parts), { maxOutputLength: size });
  if (raw.length !== size) throw Error('incomplete PNG rows');
  const px = Buffer.alloc(stride * h);
  for (let y = 0, i = 0, j = 0; y < h; y++) {
    const filter = raw[i++];
    if (filter > 4) throw Error('unknown PNG filter');
    for (let x = 0; x < stride; x++, j++) {
      const a = x >= channels ? px[j - channels] : 0, b = y ? px[j - stride] : 0;
      let n = raw[i++];
      if (filter === 1) n += a;
      if (filter === 2) n += b;
      if (filter === 3) n += (a + b) >> 1;
      if (filter === 4) {
        const c = y && x >= channels ? px[j - stride - channels] : 0;
        const p = a + b - c, da = Math.abs(p - a), db = Math.abs(p - b), dc = Math.abs(p - c);
        n += da <= db && da <= dc ? a : db <= dc ? b : c;
      }
      px[j] = n;
      if (!allowAlpha && channels === 4 && x % 4 === 3 && px[j] !== 255) throw Error('unexpected transparency in the game picture');
    }
  }
  return { px, channels, sha256: createHash('sha256').update(png).digest('hex') };
}

const regionPixels = ({ width: w, height: h }, region) => [
  Math.floor(region[0] * w), Math.floor(region[1] * h), Math.ceil(region[2] * w), Math.ceil(region[3] * h),
];

// Nearest-rank percentiles of encoded RGB luma. These are counts in the picture as
// attached, not scene luminance, nits, or an inference about what the pixels depict.
function tones({ frame, px, channels }, region) {
  const regionPx = regionPixels(frame, region), [left, top, right, bottom] = regionPx;
  const histogram = new Uint32Array(256), pixels = (right - left) * (bottom - top);
  let nearBlack = 0, nearWhite = 0;
  for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) {
    const i = (y * frame.width + x) * channels;
    const value = Math.round((2126 * px[i] + 7152 * px[i + 1] + 722 * px[i + 2]) / 10000);
    histogram[value]++;
    if (value <= 8) nearBlack++;
    if (value >= 247) nearWhite++;
  }
  const percentile = percent => {
    let count = 0;
    for (let i = 0; i < histogram.length; i++) {
      count += histogram[i];
      if (100 * count >= percent * pixels) return i;
    }
  };
  return { regionPx, pixels, p05: percentile(5), median: percentile(50), p95: percentile(95), nearBlack, nearWhite };
}

// The pixels that differ between two frames of an untouched scene (moving leaves, water, a blinking light),
// widened by radius pixels each way: where the picture changes by itself.
function movingMask(before, after, threshold, into, radius = 4) {
  const w = after.frame.width, h = after.frame.height;
  const raw = new Uint8Array(w * h), wide = new Uint8Array(w * h), out = into || new Uint8Array(w * h);
  for (let n = 0; n < w * h; n++) {
    const i = n * before.channels, j = n * after.channels;
    if (Math.abs(before.px[i] - after.px[j]) >= threshold || Math.abs(before.px[i + 1] - after.px[j + 1]) >= threshold ||
        Math.abs(before.px[i + 2] - after.px[j + 2]) >= threshold) raw[n] = 1;
  }
  for (let y = 0; y < h; y++) for (let x = 0, run = 0; x < w + radius; x++) {
    if (x < w && raw[y * w + x]) run = 2 * radius + 1;
    if (run > 0 && x - radius >= 0 && x - radius < w) wide[y * w + x - radius] = 1;
    if (run > 0) run--;
  }
  for (let x = 0; x < w; x++) for (let y = 0, run = 0; y < h + radius; y++) {
    if (y < h && wide[y * w + x]) run = 2 * radius + 1;
    if (run > 0 && y - radius >= 0 && y - radius < h) out[(y - radius) * w + x] = 1;
    if (run > 0) run--;
  }
  return out;
}

// Did this pixel take on the colour whose direction is axis (tintDirection)? A gain of at least minGain along it,
// also at matched peak intensity (a brighter picture of an already tinted surface is not a gain), ending within
// 30 degrees of that hue.
function gainsTint(bp, i, ap, j, axis, minGain) {
  const [cr, cg, cb] = axis;
  const r = ap[j], g = ap[j + 1], b = ap[j + 2];
  const gain = (r - bp[i]) * cr + (g - bp[i + 1]) * cg + (b - bp[i + 2]) * cb;
  if (gain < minGain) return false;
  const tint = r * cr + g * cg + b * cb;
  if (255 * (tint / Math.max(1, r, g, b) - (tint - gain) / Math.max(1, bp[i], bp[i + 1], bp[i + 2])) < minGain) return false;
  const grey = (r + g + b) / 3, energy = (r - grey) ** 2 + (g - grey) ** 2 + (b - grey) ** 2;
  return tint >= minGain && tint * tint >= 0.75 * (cr * cr + cg * cg + cb * cb) * energy;
}

function pixelDelta(before, after, region, threshold, inside, ignore, shading, tint) {
  const w = after.frame.width, h = after.frame.height;
  let ignored = 0, shaded = 0;
  const [left, top, right, bottom] = regionPixels(after.frame, region);
  const box = inside ? regionPixels(after.frame, inside) : null;
  const cell0 = Math.max(4, Math.round(w / 80)), grid = new Uint16Array(Math.ceil(w / cell0) * Math.ceil(h / cell0)), gw0 = Math.ceil(w / cell0);
  let changed = 0, peak = 0, within = 0;
  for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) {
    if (ignore && ignore[y * w + x]) { ignored++; continue; }
    const i = (y * w + x) * before.channels, j = (y * w + x) * after.channels;
    let d = 0;
    for (let c = 0; c < 3; c++) d = Math.max(d, Math.abs(before.px[i + c] - after.px[j + c]));
    peak = Math.max(peak, d);
    if (tint ? !gainsTint(before.px, i, after.px, j, tint, threshold) : d < threshold) continue;
    const inBox = !!box && x >= box[0] && x < box[2] && y >= box[1] && y < box[3];
    // With an inside box, only what lies outside it is tested for shading: in the box any change is the thing itself.
    if (shading && !tint && !inBox) {
      // The same surface lit differently (a shadow cast or lifted, a reflection gone): brightness moves, the
      // proportions of red, green and blue hardly do. Counted apart, not as a change of what is drawn there.
      // A deep shadow is nearly black and has no colour balance to compare: there, all three moving the same way is enough.
      const sa = before.px[i] + before.px[i + 1] + before.px[i + 2], sb = after.px[j] + after.px[j + 1] + after.px[j + 2];
      const d0 = after.px[j] - before.px[i], d1 = after.px[j + 1] - before.px[i + 1], d2 = after.px[j + 2] - before.px[i + 2];
      const together = (d0 >= -3 && d1 >= -3 && d2 >= -3) || (d0 <= 3 && d1 <= 3 && d2 <= 3);
      if (together && (Math.min(sa, sb) < 45 || Math.hypot(before.px[i] / sa - after.px[j] / sb, before.px[i + 1] / sa - after.px[j + 1] / sb, before.px[i + 2] / sa - after.px[j + 2] / sb) < 0.12)) { shaded++; continue; }
    }
    changed++; grid[Math.floor(y / cell0) * gw0 + Math.floor(x / cell0)]++;
    if (inBox) within++;
  }
  // Where the change is: the frame is cut into cells (about 80 across); a cell counts when a quarter of its pixels
  // changed, touching cells form groups, and the rectangle holds the largest group with every group at least 15%
  // its size. Scattered pixels (leaves, noise, a bird) form no group and do not stretch it.
  let changedBox = null;
  if (changed >= 16) {
    const cell = Math.max(4, Math.round(w / 80)), gw = Math.ceil(w / cell), gh = Math.ceil(h / cell);
    const on = new Uint8Array(gw * gh);
    for (let n = 0; n < gw * gh; n++) {
      const size = (Math.min(w, (n % gw + 1) * cell) - (n % gw) * cell) * (Math.min(h, (Math.floor(n / gw) + 1) * cell) - Math.floor(n / gw) * cell);
      if (grid[n] * 4 >= size) on[n] = 1;
    }
    const groups = [], seen = new Uint8Array(gw * gh);
    for (let start = 0; start < gw * gh; start++) {
      if (!on[start] || seen[start]) continue;
      const g = { n: 0, x0: gw, y0: gh, x1: 0, y1: 0 }, stack = [start];
      seen[start] = 1;
      while (stack.length) {
        const c = stack.pop(), cx = c % gw, cy = Math.floor(c / gw);
        g.n++; g.x0 = Math.min(g.x0, cx); g.x1 = Math.max(g.x1, cx + 1); g.y0 = Math.min(g.y0, cy); g.y1 = Math.max(g.y1, cy + 1);
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const nx = cx + dx, ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= gw || ny >= gh || !on[ny * gw + nx] || seen[ny * gw + nx]) continue;
          seen[ny * gw + nx] = 1; stack.push(ny * gw + nx);
        }
      }
      groups.push(g);
    }
    if (groups.length) {
      const most = Math.max(...groups.map(g => g.n)), kept = groups.filter(g => g.n >= 0.15 * most);
      const x0 = Math.min(...kept.map(g => g.x0)) * cell, y0 = Math.min(...kept.map(g => g.y0)) * cell;
      const x1 = Math.min(w, Math.max(...kept.map(g => g.x1)) * cell), y1 = Math.min(h, Math.max(...kept.map(g => g.y1)) * cell);
      changedBox = [x0 / w, y0 / h, x1 / w, y1 / h].map(v => Number(v.toFixed(4)));
    }
  }
  return { regionPx: [left, top, right, bottom], pixels: (right - left) * (bottom - top), changed, peak, changedBox, ...(ignore ? { ignored } : {}), ...(shading ? { shaded } : {}),
    ...(box ? { inside: { box: [...inside], regionPx: box, pixels: Math.max(0, box[2] - box[0]) * Math.max(0, box[3] - box[1]), changed: within } } : {}) };
}

const vec3 = v => Array.isArray(v) && v.length === 3 && Array.from(v).every(Number.isFinite);
const cameraKnown = c => c.status === 'verified' && typeof c.exists === 'boolean' && typeof c.rendering === 'boolean' &&
  Number.isSafeInteger(c.camId) && (c.exists ? c.camId >= 0 : c.camId === -1) &&
  c.exists === c.rendering && vec3(c.pos) && vec3(c.rot) && Number.isFinite(c.fov) && c.fov > 0 && c.fov < 180;

// Windows rounds the size of a window on a scaled display: one pixel in a side of more than 500 is that, not another crop.
const sameSide = (a, b) => a === b || (Math.abs(a - b) === 1 && b > 500);

function describeStill(r, opts, camera, requestedMs, receivedMs, before) {
  const { width, height, sourceWidth, sourceHeight, overlay, hdr, frame, bars } = r;
  // Black bars around the picture were cut away: what the window shows of the game is that much smaller.
  const w = bars && r.window ? { ...r.window, width: r.window.width - bars.left - bars.right, height: r.window.height - bars.top - bars.bottom, bars } : r.window;
  const { clockMs, index, ageMs } = frame || {};
  const issues = [];
  const timed = Number.isFinite(clockMs) && Number.isFinite(ageMs) && ageMs >= 0;
  // The game's own frame: what it drew, whole, whatever state its window is in.
  const own = r.source === 'game';
  const ageAtReceiptMs = timed ? receivedMs - clockMs : null;
  // Helper times are rounded to 0.1 ms. Check the receive clock too: an old frame can sit in transit.
  const fresh = timed && !r.freshNote && (own || w?.minimized === false) && clockMs > requestedMs && ageAtReceiptMs >= -0.1 &&
    ageAtReceiptMs <= opts.maxAgeMs && ageMs <= opts.maxAgeMs && ageMs <= ageAtReceiptMs + 0.2;
  if (!fresh) issues.push('freshness-unconfirmed');
  if (!Number.isSafeInteger(index) || index < 1) issues.push('missing-frame-index');
  if (w?.minimized && !own) issues.push('minimized');
  if (own ? !w?.hwnd : !w?.hwnd || w.exists !== true || w.visible !== true || w.cloaked !== false || typeof w.minimized !== 'boolean')
    issues.push('window-unavailable');
  // The helper deliberately uses the whole last surface when minimized. Its normal client crop
  // may also be approximate during a resize, even when width and height happen to match again.
  const scale = Math.min(1, opts.maxWidth / sourceWidth, OBSERVE_HEIGHT / sourceHeight);
  const client = (own || w?.minimized === false) && Number.isInteger(sourceWidth) && sourceWidth > 0 && Number.isInteger(sourceHeight) && sourceHeight > 0 &&
    (own || (sameSide(w.width, sourceWidth) && sameSide(w.height, sourceHeight))) && !r.notes?.length &&
    width === Math.max(1, Math.round(sourceWidth * scale)) && height === Math.max(1, Math.round(sourceHeight * scale));
  if (!client) issues.push('uncertain-client-crop');
  if (overlay?.requested !== opts.overlay || overlay.included !== opts.overlay) issues.push('overlay-mismatch');
  if (typeof hdr?.display !== 'boolean' || typeof hdr.toneMapped !== 'boolean' ||
      ((hdr.display || hdr.toneMapped) && !Number.isFinite(hdr.sdrWhiteNits)) || (hdr.toneMapped && !Number.isFinite(mappedTo(hdr)))) issues.push('unknown-hdr');
  if (!cameraKnown(camera)) issues.push('camera-unconfirmed');
  if (timed && clockMs - requestedMs > opts.maxAgeMs) issues.push('camera-status-too-old');
  const prev = before?.frame;
  const repeated = w?.hwnd && prev?.window?.hwnd === w.hwnd && Number.isFinite(prev.clockMs) && timed ? clockMs === prev.clockMs : null;
  if (repeated) issues.push('repeated-clock');
  if (prev && clockMs < prev.clockMs) issues.push('clock-regressed');
  if (prev && prev.window?.hwnd === w?.hwnd && index <= prev.index) issues.push('frame-index-not-advanced');
  return { clockMs, index, ageMs, requestedMs, receivedMs, ageAtReceiptMs, fresh, repeated, issues,
    width, height, sourceWidth, sourceHeight, source: r.source || 'window', window: w, crop: client ? 'client' : 'uncertain', overlay, hdr, camera,
    ...(r.freshNote ? { freshNote: r.freshNote } : {}), ...(r.notes ? { notes: r.notes } : {}) };
}

// What became the brightest of a tone-mapped picture. peakNits is measured and changes with every frame; a report of before
// that was so has the screen's peak there.
const mappedTo = hdr => hdr.mappedToNits ?? hdr.peakNits;

function compareStills(before, after, opts) {
  const a = before.frame, b = after.frame;
  const result = { fromImage: a.image, sameEncodedBytes: before.sha256 === after.sha256 };
  if (a.issues.length || b.issues.length) return { ...result, skipped: 'unreliable-frame' };
  if (a.window.hwnd !== b.window.hwnd || a.source !== b.source || a.width !== b.width || a.height !== b.height ||
      a.sourceWidth !== b.sourceWidth || a.sourceHeight !== b.sourceHeight) return { ...result, skipped: 'window-or-size-changed' };
  if (a.overlay.included !== b.overlay.included || a.hdr.display !== b.hdr.display || a.hdr.toneMapped !== b.hdr.toneMapped ||
      a.hdr.sdrWhiteNits !== b.hdr.sdrWhiteNits || mappedTo(a.hdr) !== mappedTo(b.hdr)) return { ...result, skipped: 'composition-changed' };
  const pose = c => [c.camId, c.rendering, ...c.pos, ...c.rot, c.fov];
  const old = pose(a.camera);
  return { ...result, poseChanged: pose(b.camera).some((n, i) => n !== old[i]), gapMs: b.clockMs - a.clockMs,
    ...(opts ? pixelDelta(before, after, opts.region, opts.threshold, opts.inside, opts.ignore, opts.ignoreShading, opts.tintAxis) : {}) };
}

// Project the colour onto the plane perpendicular to the grey axis. The positive
// weights sum to 1, negatives to -1: white/black both score zero and the full
// 8-bit channel range bounds each projection. This is not a perceptual colour space.
function tintDirection(rgb) {
  const grey = (rgb[0] + rgb[1] + rgb[2]) / 3;
  const axis = rgb.map(x => x - grey);
  const scale = axis.reduce((sum, x) => sum + Math.max(x, 0), 0);
  return axis.map(x => x / scale);
}

function tintDelta(before, after, regionPx, axis, minGain) {
  const [left, top, right, bottom] = regionPx;
  const [cr, cg, cb] = axis;
  const cosLimitSquared = 0.75 * (cr * cr + cg * cg + cb * cb); // 30° either side
  const pixels = (right - left) * (bottom - top);
  let gained = 0, drifted = 0, sum = 0;
  for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) {
    const n = y * after.frame.width + x, i = n * before.channels, j = n * after.channels;
    const r = after.px[j], g = after.px[j + 1], b = after.px[j + 2];
    const dr = r - before.px[i], dg = g - before.px[i + 1], db = b - before.px[i + 2];
    const gain = dr * cr + dg * cg + db * cb;
    sum += gain;
    if (Math.max(Math.abs(dr), Math.abs(dg), Math.abs(db)) >= 12 || Math.abs(gain) >= minGain) drifted++;
    if (gain < minGain) continue;
    // Removing a complementary tint might merely make the region grey. Require
    // both a gain and chroma of the requested hue in the resulting pixel.
    const tint = r * cr + g * cg + b * cb;
    // A brighter picture of an already tinted surface can gain raw chroma
    // without changing colour. Also require a gain at matched peak intensity.
    const normalizedGain = 255 * (tint / Math.max(1, r, g, b) -
      (tint - gain) / Math.max(1, before.px[i], before.px[i + 1], before.px[i + 2]));
    if (normalizedGain < minGain) continue;
    const grey = (r + g + b) / 3;
    const energy = (r - grey) ** 2 + (g - grey) ** 2 + (b - grey) ** 2;
    if (tint >= minGain && tint * tint >= cosLimitSquared * energy) gained++;
  }
  return { regionPx, pixels, gained, gainedFraction: gained / pixels, drifted, driftFraction: drifted / pixels, meanGain: sum / pixels };
}

// Aim diagnostics arrive before capture. A projected target and clear
// ray are not optical focus, nor are they registered to captured pixels.
function directorFraming(aim) {
  const value = aim.value || {}, f = value.framing || {};
  const b = x => typeof x === 'boolean' ? x : null;
  const rendering = b(value.rendering), onScreen = b(f.onScreen);
  const occlusionChecked = b(f.occlusionChecked), occluded = b(f.occluded);
  const aimVerified = aim.state === 'verified' && aim.ok !== false;
  const framingVerified = !aimVerified ? null
    : rendering === false || onScreen === false || (occlusionChecked === true && occluded === true) ? false
    : rendering === true && onScreen === true && occlusionChecked === true && occluded === false ? true : null;
  return { framingVerified, framingEvidence: { source: 'director-projection-and-raycast',
    observedAt: 'camera-aim', synchronizedToCapture: false, aimVerified, rendering, onScreen, occlusionChecked, occluded },
    // Preserve the wire boolean for existing camera clients only.
    focusVerified: typeof value.focusVerified === 'boolean' ? value.focusVerified : framingVerified === true,
    opticalFocusVerified: null };
}

// What the last look at the game's window gave (kept between scripts): black means its own frames are used.
const seen = { pid: 0, black: false, until: 0 };

// What a recording's sound answer adds in words. A track full of silence is a file like any other: only the level tells.
// own: the game played to an output of its own, because the PC has none: then the PC's outputs explain nothing.
export function withSilence(sound, outputs, own = false) {
  if (!sound || typeof sound !== 'object' || !sound.silent) return sound;
  if (own) outputs = undefined;
  const why = outputs && outputs.endpoints === 0 ? 'this PC has no active sound output, so the game has nowhere to play to'
    : outputs && outputs.sessions === 0 ? 'the game has opened no sound output (it does so when it starts: connect one and restart it)'
      : sound.fromProcessMs < 50 ? 'the game sent no sound in that time'
        : 'the game played, but nothing louder than -50 dBFS';
  return { ...sound, why };
}

// Which of the sources a recording had, in the answer. The helper knows of the tap, not of where the game played to.
const NO_OUTPUT = 'game, without an output on this PC';
export const fromWhere = (from, own) => own && from === 'game' ? NO_OUTPUT : from || 'windows';
const ownOutput = new Set();  // clips that began without an output
// Each client records with a capture helper of its own, which knows only that client's clips; their numbers start at 1 in
// every one. So a clip carries whose it is, and one of another client is told from this client's clip of the same number.
const CLIENT = process.env.AUTEUR_CLIENT ? `client "${process.env.AUTEUR_CLIENT}"` : `the client of process ${process.pid}`;
const awaited = new Set();  // clips a capture.clip is waiting for, by path: it ends them itself
// Which of this client's clips capture.stop ends: the one given, or without any the newest that capture.start began.
export function whichClip(args, clips, { client = CLIENT, waited = awaited, Err = Error } = {}) {
  const given = oneOrAll(args, 'capture.stop', 'what capture.start gave, or its number', Err, 'the newest one this client began');
  const said = clips.map(c => `${c.clip} (${c.path})`).join(', ') || 'none';
  if (given === undefined) {
    const free = clips.filter(c => !waited.has(c.path));
    if (!free.length) throw new Err(clips.length ? 'capture.stop: what records now is a capture.clip, which ends by itself. Name the clip to end it sooner: ' + said + '.' : 'capture.stop: this client records no clip.');
    return free.reduce((a, b) => (b.clip > a.clip ? b : a)).clip;
  }
  const id = typeof given === 'object' ? given.clip : Number(given);
  if (!Number.isInteger(id) || id < 1) throw new Err(`capture.stop takes what capture.start gave, or its number. This client's clips: ${said}.`);
  const own = clips.find(c => c.clip === id), path = typeof given === 'object' ? given.path : undefined;
  if (typeof given === 'object' && ((given.owner !== undefined && given.owner !== client) || (own && path !== undefined && own.path !== path)))
    throw new Err(`capture.stop: that clip is of ${given.owner ?? 'another client'}, and is recorded by its own capture helper: only that client can end it (it also ends at its maxSeconds, or when that client leaves). This client's clips: ${said}.`);
  if (!own) throw new Err(`capture.stop: no clip ${id} of this client is recording. Its clips: ${said}.`);
  return id;
}

// What the game played and the recording does not hold is said where its level is: a recording with holes looks whole.
export const withLosses = (sound, lost) => lost && sound && typeof sound === 'object' ? { ...sound, lost } : sound;

export function install(ctx, cap = captureHelper) {
  const { s, req, files, GtaError, Group, Entity, handleOf, sleep, me } = ctx;

  const budget = () => {
    const bytes = s.images.reduce((n, im) => n + (im.data ? im.data.length : 0), 0);
    return { left: MAX_PICTURES - s.images.length, bytesLeft: MAX_BYTES - bytes };
  };
  const ensureRoom = what => {
    const b = budget();
    if (b.left <= 0 || b.bytesLeft <= 0) throw new GtaError(`A script can attach at most ${MAX_PICTURES} pictures (${MAX_BYTES / 1048576} MB) and this one has used them, so ${what} cannot be attached. capture.sheet tiles many frames into one picture; capture.burst({ attach: false }) and shot({ save, attach: false }) keep files without attaching.`);
  };
  const game = () => {
    if (s.offline) throw new GtaError(`The game is not running, so there is no window to capture (${s.offline.message}).`);
    if (!s.h || !s.h.pid) throw new GtaError('The game process is not known (no answer from the game yet).');
    return s.h.pid;
  };
  // The sound track of a clip, decoded once however many measure it, also at the same time.
  const tracks = new Map();
  const trackOf = async file => {
    const { statSync, existsSync } = await import('node:fs');
    let stamp; try { const st = statSync(file); stamp = `${file}|${st.size}|${st.mtimeMs}`; } catch { throw new GtaError(`capture.hear: there is no file ${file}.`); }
    const have = tracks.get(stamp);
    if (have) { const wav = await have; if (existsSync(wav)) return wav; }
    const wav = `${file.replace(/\.[^.\\/]+$/, '')}-track-${unique()}.wav`;
    const made = cap.call('track', { path: file, out: wav }, { timeoutMs: 60000 }).then(() => wav, e => { tracks.delete(stamp); throw new GtaError(`capture.hear: ${e.message}`); });
    tracks.set(stamp, made);
    return await made;
  };
  // Several sessions record into one folder, also within one second.
  let recordings = 0;
  const unique = () => `${cap.stamp()}-${process.pid}-${++recordings}`;
  const needHelper = what => {
    if (s.h && s.h.simulator) throw new GtaError(`${what} needs a window, and the simulator has none (shot() returns the simulator's test picture).`);
    if (!cap.built()) throw new GtaError(`${what} needs the capture helper, which is not built: run capture\\build.bat (MSVC). shot() still works through PowerShell without it.`);
    return game();
  };
  // The one check before every recording. Its warnings go with the answer.
  const ready = (call, job) => readyToRecord(ctx, cap, job, why => { throw new GtaError(`${call}: ${why}.`); });
  // For a call that puts people and cars in their places before it records: asked first, so nobody is moved for nothing.
  ctx.readyToFilm = (call, { seconds, fps = 30, maxWidth = 1280 }) => { needHelper(call); return ready(call, { kind: 'clip', seconds, fps, maxWidth, file: cap.outPath('clip.mp4') }); };
  const told = (r, { warnings }) => (warnings.length ? Object.assign(r, { warnings: [...new Set([...(r.warnings ?? []), ...warnings])] }) : r);
  const fromFile = async p => (await import('node:fs')).readFileSync(p).toString('base64');

  // Where the sound comes from. "game": what it hands to Windows, copied by the addon, whatever its volume in Windows'
  // mixer is. "windows": what Windows plays for it, after that volume. The tap counts only when both ways are hooked: the
  // game's own mix (spatial) and mixed streams (files and speech); half of the sound would pass for all of it.
  const soundSource = async (from = 'auto') => {
    if (!['auto', 'game', 'windows'].includes(from)) throw new GtaError(`soundFrom is "auto", "game" or "windows", not ${JSON.stringify(from)}.`);
    if (from === 'windows') return {};
    const ask = () => req('sound.tap', { ms: 10000 }, { timeout: 8000 }).catch(e => ({ ok: false, reason: e.message }));
    let r = await ask(); const how = r.value?.hooks || {};
    // A PC without a sound output: the addon gives the game one of its own, and the game takes it within a tenth of a second.
    if (r.ok !== false && r.value?.output?.from === 'auteur') {
      for (let i = 0; i < 20 && !r.value?.output?.playing; ++i) { await sleep(150); r = await ask(); }
      if (r.value?.output?.playing) return { soundTap: true, own: true };
      if (from === 'game') throw new GtaError('The game\'s own sound is not to be had: this PC has no active sound output, and the game does not take the one it was given.');
      return {};
    }
    if (r.ok !== false && ['getBuffer', 'releaseBuffer', 'objectBuffer', 'begin', 'end', 'releaseObject', 'releaseSpatial', 'releaseMixed'].every(k => how[k] === 'hooked')) return { soundTap: true };
    if (from === 'game') throw new GtaError(`The game's own sound is not to be had: ${r.reason || r.value?.output?.why || how.plainWhy || how.spatialWhy || JSON.stringify(how)}`);
    return {};
  };

  // Where the pictures come from. The window is asked first. Black all over means that Windows has no picture of it (a
  // monitor that is off, a locked or disconnected session): then the game's own frames are taken, as fast, for a minute
  // before the window is looked at again. frames: "window" | "game" asks for one of the two.
  const fromGame = async () => { const r = await req('frame.tap', { ms: 10000 }, { timeout: 5000 }); if (!r.ok) throw new Error(r.reason || r.state); return { tap: true }; };
  const source = async (pid, frames = 'auto') => {
    if (!['auto', 'window', 'game'].includes(frames)) throw new GtaError(`frames is "auto", "window" or "game", not ${JSON.stringify(frames)}.`);
    if (frames === 'window') return {};
    if (frames === 'game') return await fromGame().catch(e => { throw new GtaError(`The game's own frames are not to be had: ${e.message}`); });
    if (seen.pid !== pid || seen.until < Date.now()) {
      const r = await cap.call('still', { pid, maxWidth: 160, overlay: false }, { timeoutMs: 10000 }).catch(e => ({ black: true, why: e.message }));
      Object.assign(seen, { pid, black: !!r.black, until: Date.now() + (r.black ? 60000 : 20000) });
    }
    return seen.black ? await fromGame().catch(() => ({})) : {};
  };
  // A picture command of the helper, from the source that has a picture now.
  const grab = async (cmd, params, opts, frames) => {
    const from = await source(params.pid, frames);
    const r = await cap.call(cmd, { ...params, ...from }, opts);
    if (r.black && !from.tap && (frames ?? 'auto') === 'auto') {  // it went black since the last look
      Object.assign(seen, { pid: params.pid, black: true, until: Date.now() + 60000 });
      const own = await fromGame().catch(() => null);
      if (own) return await cap.call(cmd, { ...params, ...own }, opts);
    }
    return r;
  };
  const OWN = 'the game\'s own frame: Windows has no picture of its window now (a monitor that is off, a locked or disconnected session)';

  // The camera director, as the engine's shot() used it: a group is aimed at its centre.
  // The director projects the target in the frame it cuts on, and now and then that frame is still the old view:
  // a target the camera was just pointed at comes back "off screen". Asked again, the same camera answers for the
  // view it now renders.
  const look = async params => {
    const ask = () => req('camera.lookAt', params).catch(e => ({ ok: false, state: 'failed', reason: e.message, value: { focusVerified: false } }));
    const first = await ask();
    return first.ok !== false && first.value?.framing?.onScreen === false ? await ask() : first;
  };
  const aim = async ({ focus, distance, height, angleDeg, fov }) => {
    let target = focus;
    // Several things at once ([a, b]): the camera aims at their middle from far enough to hold them all, and for
    // two it stands square to the line between them, on the player's side, so neither hides the other.
    if (Array.isArray(focus) && focus.length && focus.every(x => x instanceof Entity)) {
      const pts = await Promise.all(focus.map(x => x.pos()));
      const mid = [0, 1, 2].map(k => pts.reduce((a, q) => a + q[k], 0) / pts.length);
      const spread = Math.max(0, ...pts.map(q => Math.hypot(q[0] - mid[0], q[1] - mid[1], q[2] - mid[2])));
      let angle = angleDeg;
      if (angle === undefined) {
        const mine = await me.pos();
        let side = [mine[0] - mid[0], mine[1] - mid[1]];
        if (pts.length === 2) {
          const v = [pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]], square = [-v[1], v[0]];
          if (Math.hypot(...square) > 0.05) side = square[0] * side[0] + square[1] * side[1] < 0 ? [-square[0], -square[1]] : square;
        }
        if (Math.hypot(...side) > 0.05) angle = ((Math.atan2(-side[0], side[1]) * 180 / Math.PI) % 360 + 360) % 360;
      }
      return await look({
        target: mid, distance: distance ?? Math.max(2.5, Math.round((spread * 2.2 + 2) * 10) / 10), ...(height !== undefined ? { height } : {}),
        ...(angle !== undefined ? { angleDeg: Math.round(angle * 10) / 10 } : {}), ...(fov !== undefined ? { fov } : {}),
      });
    }
    if (Array.isArray(focus) ? !(focus.length === 3 && focus.every(Number.isFinite)) : !(focus instanceof Group || focus instanceof Entity || typeof focus === 'string'))
      throw new GtaError('shot: focus is an entity, a group, several entities ([a, b]) or a point [x, y, z]. Nothing was pictured.');
    if (focus instanceof Group) {
      const infos = await focus.inspect();
      const alive = infos.filter(x => x.exists && Array.isArray(x.pos));
      if (alive.length) target = [0, 1, 2].map(k => alive.reduce((a, x) => a + x.pos[k], 0) / alive.length);
    } else if (focus instanceof Entity) target = await handleOf(focus);
    // The director measures angleDeg from the target's own heading (0 is in front of it), and a thing spawned
    // "ahead of the player" faces away from the player: its front is its far side, often with a wall behind it.
    // With no angle asked for, the camera goes on the player's side of the target, looking the way the player looks
    // at it. (A picture of the player themself keeps the director's default: from the front.)
    // Of a thing the front is meant, which is mostly not its heading.
    const front = focus instanceof Entity && !(focus instanceof ctx.Ped || focus instanceof ctx.Vehicle) ? await focus.front?.({ look: false }).catch(() => null) : null;
    let angle = angleDeg === undefined ? undefined : angleDeg + (front?.turnDeg ?? 0);
    if (angle === undefined && !(focus instanceof Entity && focus.handle === 'player')) {
      try {
        const [at, heading, mine] = await Promise.all([
          Array.isArray(target) ? target : focus.pos(), focus instanceof Entity ? focus.heading() : 0, me.pos()]);
        const d = Math.hypot(mine[0] - at[0], mine[1] - at[1]);
        if (d > 0.5) angle = (((Math.atan2(-(mine[0] - at[0]), mine[1] - at[1]) * 180 / Math.PI) - heading) % 360 + 360) % 360;
        // From where the player stands it may have no surface at all: then from its front.
        if (d > 0.5 && front?.front === 'known' && front.bareDeg.some(b => Math.abs(((b - heading - angle) % 360 + 540) % 360 - 180) <= 45)) angle = front.turnDeg;
      } catch { /* the director's default then */ }
    }
    const seen = await look({
      target,
      ...(distance !== undefined ? { distance } : {}), ...(height !== undefined ? { height } : {}),
      ...(angle !== undefined ? { angleDeg: Math.round(angle * 10) / 10 } : {}), ...(fov !== undefined ? { fov } : {}),
    });
    // A name nobody has: the picture would show whatever the game's own camera looks at.
    if (seen.ok === false && typeof focus === 'string') throw new GtaError(`shot: the camera could not aim at "${focus}" (${seen.reason || seen.state}). Nothing was pictured.`);
    return seen;
  };

  const summary = r => {
    const w = r.window || {};
    const bits = [`${r.width}x${r.height} of a ${r.sourceWidth}x${r.sourceHeight} ${r.source === 'game' ? 'frame' : 'window'}`, `${r.ms} ms`];
    if (r.overlay) bits.push(r.overlay.included ? 'overlay included' : r.overlay.requested ? 'no overlay shown' : 'overlay left out');
    if (r.source === 'game') bits.push(OWN);
    else if (w.minimized) bits.push('MINIMISED: the last picture it showed');
    else if (w.occluded) bits.push(`covered by ${w.coveredBy || 'another window'} (the picture is the game's own)`);
    if (r.hdr && r.hdr.toneMapped) bits.push('HDR tone-mapped to SDR');
    return 'Game window (capture helper): ' + bits.join(', ') + '.';
  };

  // The frame as the game drew it, saved from its swap chain by the addon and brought to size by the helper.
  async function ownFrame({ maxWidth, overlay, format, quality }) {
    const t0 = Date.now(), r = await req('frame.save', { overlay: !!overlay }, { timeout: 15000 });
    if (!r.ok || !r.value?.path) throw new Error(r.reason || 'the game\'s own frame could not be saved');
    try { return { ...await cap.call('file', { path: r.value.path, maxWidth, format, quality }), ms: Date.now() - t0 }; }
    finally { (await import('node:fs')).rmSync(r.value.path, { force: true }); }
  }

  let hdrShots = 0;
  async function shot({ maxWidth = 1280, overlay = true, fresh = false, format = 'jpeg', quality = 85, save, attach = true, focus, distance, height, angleDeg, fov, cutSettleMs, frames, hdr = false, shows, verdict = true } = {}) {
    if (hdr !== true && hdr !== false && typeof hdr !== 'string') throw new GtaError('shot: hdr is true, false or a path for the file with the HDR values.');
    if (hdr && frames !== undefined && frames !== 'game') throw new GtaError('shot({ hdr }) keeps the values of the game\'s own frame: leave frames out, or say "game".');
    if (attach) ensureRoom('another picture');
    else if (!save) throw new GtaError('shot({ attach: false }) keeps the picture as a file only: give save, a path.');
    const camInfo = focus !== undefined ? await aim({ focus, distance, height, angleDeg, fov }) : null;
    try {
      let cutSettle;
      const framing = camInfo && directorFraming(camInfo);
      if (framing?.framingEvidence.aimVerified) {
        // Observed cut transitions can outlast the helper's frame settling.
        // This is a timed wait only, not a measurement of the resulting image.
        const requestedMs = Number.isFinite(cutSettleMs) ? Math.max(0, Math.min(3000, cutSettleMs)) : 450;
        if (requestedMs) await sleep(requestedMs);
        s.controller?.signal.throwIfAborted();
        cutSettle = { requestedMs, waitCompleted: true, transitionVerified: null };
      }
      // Several subjects: where each one projects in the view the camera now renders (its middle and the top of
      // its head or roof), read while the camera is still held. A subject outside the frame is said, by name.
      let subjects = null;
      if (camInfo && camInfo.ok !== false && Array.isArray(focus) && focus.length && focus.every(x => x instanceof Entity) && ctx.globals?.native?.batch) {
        try {
          const pts = await Promise.all(focus.map(x => x.pos()));
          const ask = pts.flatMap(q => [q, [q[0], q[1], q[2] + 0.75]]).map(q => ({ name: 'GET_SCREEN_COORD_FROM_WORLD_COORD', args: [q, { buf: 8 }, { buf: 8 }] }));
          const got = await ctx.globals.native.batch(ask);
          const at = r => { const x = r?.bufs?.[0]?.floats?.[0], y = r?.bufs?.[1]?.floats?.[0], on = r?.value !== false && Number.isFinite(x) && Number.isFinite(y) && x >= 0 && x <= 1 && y >= 0 && y <= 1; return { on, xy: on ? [Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000] : null }; };
          subjects = focus.map((x, i) => { const mid = at(got[2 * i]), top = at(got[2 * i + 1]); return { handle: x.handle, inFrame: mid.on && top.on, screen: mid.xy, top: top.xy }; });
        } catch { subjects = null; }
      }
      let hdrOut = null;
      if (hdr) {
        needHelper('shot({ hdr })');
        hdrOut = hdr === true ? cap.outPath(`hdr-${cap.stamp()}-${++hdrShots}.png`) : path.resolve(hdr);
        (await import('node:fs')).mkdirSync(path.dirname(hdrOut), { recursive: true });
      }
      let img, info;
      let fallbackBecause = null;
      // A game that is loading or at a menu has a window before it answers: that is when a picture is wanted most.
      if (s.h && !s.h.simulator && s.h.pid && cap.built()) {
        try {
          const r = await grab('still', {
            pid: s.h.pid, maxWidth, overlay, format, quality, fresh: fresh === true, ...(Number.isInteger(fresh) && fresh > 0 ? { settleFrames: fresh, settleMaxMs: 400 } : {}), ...(hdrOut ? { hdrOut } : {}),
            // After a camera cut the game shows the new view a frame or two later.
            ...(camInfo ? { settleFrames: 4, settleMaxMs: 600 } : {}),
          }, { timeoutMs: 10000 }, hdr ? 'game' : frames);
          img = { data: r.data, mimeType: r.mimeType, note: summary(r) };
          info = { via: 'helper', source: r.source || 'window', width: r.width, height: r.height, sourceWidth: r.sourceWidth, sourceHeight: r.sourceHeight, ms: r.ms, bytes: r.bytes,
            overlay: r.overlay, window: r.window, frame: r.frame, hdr: r.hdr, warm: r.warm, ...(r.bars ? { bars: r.bars } : {}),
            ...(r.black ? { black: true } : {}), ...(r.notes ? { notes: r.notes } : {}), ...(r.freshNote ? { freshNote: r.freshNote } : {}), ...(r.border ? { border: r.border } : {}) };
        } catch (e) { if (hdr) throw new GtaError(`No HDR picture: ${e.message}`); fallbackBecause = e.message; }
        // Still nothing (the game's frames could not be shared): one frame through a file, as ViceHook saves it. A game that
        // really shows black gives a black frame there too.
        if (!img || (info.black && info.source !== 'game')) {
          const own = await ownFrame({ maxWidth, overlay, format, quality }).catch(e => ({ failed: e.message }));
          if (own.data && !(info?.black && own.black)) {
            img = { data: own.data, mimeType: own.mimeType, note: `The game's own frame, ${own.width}x${own.height}: Windows has no picture of its window now (${fallbackBecause || 'a disconnected or locked session, or a monitor that is off'}).` };
            info = { via: 'game', width: own.width, height: own.height, sourceWidth: own.sourceWidth, sourceHeight: own.sourceHeight, ms: own.ms, bytes: own.bytes,
              overlay: { requested: !!overlay, included: false, detail: ['this frame holds ViceHook\'s overlay only when ViceHook.ini has [overlay] in_frame=1'] }, ...(info?.window ? { window: info.window } : {}) };
          } else if (info?.black) info.warning = own.black ? 'the picture is black, and so is the game\'s own frame: the game shows nothing now (a fade, a loading screen)' : `the picture is black (${own.failed})`;
        }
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
      info.freshRequested = !!fresh;
      info.opticalFocusVerified = null;
      if (camInfo) {
        Object.assign(img, framing);
        Object.assign(info, framing, { camera: camInfo, ...(cutSettle ? { cutSettle } : {}) });
        // The director looked at aim time, not at the attached picture.
        const fr = framing.framingEvidence;
        if (subjects) { info.subjects = subjects; const out = subjects.filter(x => !x.inFrame).length; if (out) info.warning = `${out} of the ${subjects.length} subjects asked for project outside the frame (subjects says which): pass a larger distance`; }
        if (info.warning) { /* said above */ }
        else if (camInfo.ok === false) info.warning = `the camera director did not aim at the focus (${camInfo.reason || (camInfo.state && camInfo.state !== 'verified' ? camInfo.state : 'no reason given')})`;
        else if (fr.aimVerified && fr.onScreen === false) info.warning = 'the director reported the target off screen before capture';
        else if (fr.aimVerified && fr.occlusionChecked === true && fr.occluded === true) {
          const blocker = camInfo.value.framing.occludedBy;
          info.warning = `the director reported an occluded aim-time ray${blocker ? ' (' + blocker + ')' : ''}: pass angleDeg (0 = in front of the target, 90 = its left) or a larger height for another side`;
        }
      }
      img.via = info.via;
      if (attach) s.images.push(img);
      else if (!img.data) throw new GtaError('No picture was taken. Check the game window.');
      else info.attached = false;
      // Does it show what was asked for, and does nothing look broken? Judged while the camera still stands there.
      const said = shows ? await ctx.carry?.check(shows) : attach && verdict ? await ctx.carry?.health() : null; if (said) info.verdict = said;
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

  // The engine shares its globals between scripts. Pair only with an original result in this
  // script, never with an agent-supplied timestamp, a stale attachment index or an editable pose.
  const baselines = new WeakMap();
  async function observe(options = {}) {
    const invalid = why => { throw new GtaError('capture.observe: ' + why); };
    if (!options || typeof options !== 'object' || Array.isArray(options)) invalid('expected an options object');
    const { frames = 2, everyMs = 200, maxWidth = 640, maxAgeMs = 250, overlay = false,
      region = [0, 0, 1, 1], threshold = 12, previous, inside, ignoreMoving = false, ignoreShading = false, tint, ...unknown } = options;
    if (Object.keys(unknown).length) invalid('unknown option ' + Object.keys(unknown)[0]);
    for (const [name, value, low, high] of [['frames', frames, 1, 4], ['everyMs', everyMs, 0, 2000],
      ['maxWidth', maxWidth, 160, 960], ['maxAgeMs', maxAgeMs, 1, 2000], ['threshold', threshold, 1, 255]]) {
      if (!Number.isInteger(value) || value < low || value > high) invalid(name + ' must be an integer from ' + low + ' to ' + high);
    }
    if (typeof overlay !== 'boolean') invalid('overlay must be true or false');
    if (typeof ignoreMoving !== 'boolean' || typeof ignoreShading !== 'boolean') invalid('ignoreMoving and ignoreShading must be true or false');
    if (!Array.isArray(region) || region.length !== 4 || !Array.from(region).every(x => Number.isFinite(x) && x >= 0 && x <= 1) ||
        region[0] >= region[2] || region[1] >= region[3]) invalid('region must be [left, top, right, bottom] within 0..1, with positive area');
    if (inside !== undefined && (!Array.isArray(inside) || inside.length !== 4 || !Array.from(inside).every(x => Number.isFinite(x) && x >= 0 && x <= 1) ||
        inside[0] >= inside[2] || inside[1] >= inside[3])) invalid('inside must be [left, top, right, bottom] within 0..1, with positive area');
    const base = baselines.get(previous);
    if (previous !== undefined && (!base || base.images !== s.images)) invalid('previous must be the original capture.observe result from this script');
    let tintAxis = null;
    if (tint !== undefined) {
      const { rgba } = parseColour(tint, 'capture.observe', GtaError);
      const rgb = rgba.slice(0, 3);
      if (Math.max(...rgb) - Math.min(...rgb) < 0.1) invalid('tint must be a colour, not a grey');
      tintAxis = tintDirection(rgb);
    }
    const settings = { everyMs, maxWidth, maxAgeMs, overlay, region: [...region], threshold, ...(tintAxis ? { tint, tintAxis } : {}), ...(inside ? { inside: [...inside] } : {}), ...(ignoreMoving ? { ignoreMoving } : {}), ...(ignoreShading ? { ignoreShading } : {}) };
    // Where the scene moves by itself: carried from the previous report, grown by this report's own frame pairs.
    let moving = ignoreMoving && base?.moving ? base.moving : null;
    const report = { state: 'partial', semanticVerdict: null, via: 'helper', requested: frames, attached: 0, settings, frames: [],
      note: 'Image evidence only. Camera status precedes each request, not synchronized to the pixels. Changes may be camera motion, lighting or unrelated activity.' };
    let before = base?.last;
    const pid = needHelper('capture.observe');
    const { instance, game_build: build } = s.h;
    report.process = { pid, build };
    for (let i = 0; i < frames; i++) {
      const { left, bytesLeft } = budget();
      if (left <= 0 || bytesLeft <= 0) { report.stopped = 'picture budget exhausted'; break; }
      if (i && everyMs) await sleep(everyMs);
      s.controller?.signal.throwIfAborted();
      // Start graphics capture before sampling camera status. On a cold helper startup
      // can take longer than the entire freshness window. Both clocks must agree.
      if (!i) {
        const start = cap.clockMs();
        try {
          const ping = await cap.call('ping', {}, { timeoutMs: 5000 });
          if (!ping.graphicsCapture) throw Error(ping.why || 'graphics capture unavailable');
          if (!Number.isFinite(ping.clockMs) || ping.clockMs < start - 2 || ping.clockMs > cap.clockMs() + 2)
            throw Error('helper clock does not match the script clock');
          report.helperVersion = ping.version;
        } catch (e) { report.stopped = 'capture helper: ' + e.message; break; }
        s.controller?.signal.throwIfAborted();
      }
      // On a busy computer a picture can come later than maxAgeMs allows. One that is only late is taken again, camera and all.
      let r, decoded, frame;
      for (let again = 0; again < 3; again++) {
        const status = await req('camera.status', {}, { timeout: 2000 }).catch(e => ({ state: 'failed', reason: e.message }));
        s.controller?.signal.throwIfAborted();
        if (s.lost) { report.stopped = String(s.lost); break; }
        const { exists, rendering, camId, pos, rot, fov, mode, targetEntity } = status?.value || {};
        const requestedMs = cap.clockMs();
        const camera = { status: status?.ok === false ? 'failed' : status?.state, exists, rendering, camId, pos, rot, fov, mode, targetEntity,
          ...(status?.reason ? { reason: status.reason } : {}) };
        try {
          r = await grab('still', { pid, maxWidth, maxHeight: OBSERVE_HEIGHT, overlay, area: 'client', format: 'png', fresh: true }, { timeoutMs: 5000 });
        } catch (e) { report.stopped = 'capture helper: ' + e.message; break; }
        const receivedMs = cap.clockMs();
        s.controller?.signal.throwIfAborted();
        // Another capture in this script could have filled the budget while this one waited.
        if (!r || typeof r.data !== 'string' || !r.data) { report.stopped = 'no picture from capture helper'; break; }
        const room = budget();
        if (room.left <= 0 || room.bytesLeft < r.data.length) { report.stopped = 'picture exceeds remaining attachment budget'; break; }
        try { decoded = decodeStill(r, maxWidth); }
        catch (e) { report.stopped = 'invalid helper picture: ' + e.message; break; }
        frame = describeStill(r, settings, camera, requestedMs, receivedMs, before);
        const late = frame.clockMs > requestedMs && (frame.ageAtReceiptMs > maxAgeMs || (frame.ageAtReceiptMs >= -0.1 && frame.issues.includes('camera-status-too-old')));
        if (!late || r.freshNote || !frame.issues.every(x => x === 'freshness-unconfirmed' || x === 'camera-status-too-old')) break;
      }
      if (report.stopped) break;
      frame.image = s.images.length + 1;
      frame.sha256 = decoded.sha256;
      const current = { ...decoded, frame };
      if (!frame.issues.length) frame.tones = tones(current, settings.region);
      if (before) {
        const usable = moving && moving.length === current.frame.width * current.frame.height ? moving : null;
        frame.delta = compareStills(before, current, usable ? { ...settings, ignore: usable } : settings);
        // Frames of one report are of a scene left alone: what differs between them is the scene's own movement.
        if (ignoreMoving && i && !frame.delta.skipped && !frame.issues.length)
          moving = movingMask(before, current, threshold, usable ? Uint8Array.from(usable) : null);
      }
      else if (!i && base) frame.delta = { skipped: 'previous-capture-incomplete' };
      s.images.push({ data: r.data, mimeType: r.mimeType, via: 'helper', note: 'Observation ' + frame.image + ': ' + (frame.issues.join(', ') || 'captured') });
      report.frames.push(frame);
      report.attached++;
      before = current;
    }
    if (report.attached === frames && report.frames.every(f => !f.issues.length && !f.delta?.skipped)) report.state = 'captured';
    const last = report.attached === frames ? { ...before, frame: structuredClone(before.frame) } : null;
    baselines.set(report, { images: s.images, last, moving, captured: report.state === 'captured',
      pid, instance, build });
    return report;
  }

  // The original reports are keys, not evidence. Use the private snapshots and
  // decoded pixels even if a script has edited the returned report in the meantime.
  function colourChange(options) {
    const fail = why => { throw new GtaError('capture.colourChange: ' + why); };
    if (!options || typeof options !== 'object' || Array.isArray(options)) fail('expected an options object');
    const { before, after, restored, target, control, colour, color, minGain = 16, minFraction = 0.2, maxDrift = 0.05, ...unknown } = options;
    if (Object.keys(unknown).length) fail('unknown field ' + Object.keys(unknown)[0]);
    if ((colour === undefined) === (color === undefined)) fail('specify exactly one colour or color');
    const { rgba } = parseColour(colour ?? color, 'capture.colourChange', GtaError);
    const rgb = rgba.slice(0, 3);
    if (!rgb.every(x => Number.isFinite(x) && x >= 0 && x <= 1) || rgba[3] !== 1 ||
        Math.max(...rgb) - Math.min(...rgb) < 1 / 255) fail('use an opaque, non-grey RGB colour');
    if (!Number.isInteger(minGain) || minGain < 12 || minGain > 255) fail('minGain must be an integer from 12 to 255');
    if (!Number.isFinite(maxDrift) || !Number.isFinite(minFraction) || maxDrift < 0 || maxDrift >= minFraction || minFraction > 1)
      fail('use fractions with 0 <= maxDrift < minFraction <= 1');
    for (const box of [target, control]) {
      if (!Array.isArray(box) || box.length !== 4 || !Array.from(box).every(v => Number.isFinite(v) && v >= 0 && v <= 1) ||
          box[0] >= box[2] || box[1] >= box[3]) fail('target and control must be [left, top, right, bottom] in 0..1 with positive area');
    }
    const names = restored === undefined ? ['before', 'after'] : ['before', 'after', 'restored'];
    const originals = [before, after, restored];
    const refs = names.map((name, i) => {
      const ref = baselines.get(originals[i]);
      if (!ref || ref.images !== s.images) fail(name + ' must be an original capture.observe result from this script');
      return ref;
    });
    const report = { state: 'partial', semanticVerdict: null, score: null, isolatedGain: null, backToBaseline: null,
      images: refs.map(r => r.last?.frame.image ?? null), issues: [], settings: { rgb, target: [...target], control: [...control], minGain, minFraction, maxDrift },
      note: 'Fixed-pose pixel evidence only. Check alignment, objects and bindings separately.' };
    for (const [i, ref] of refs.entries()) {
      if (!ref.captured || !ref.last) report.issues.push(names[i] + ': incomplete or unreliable observation');
      else if (ref.last.frame.overlay.included) report.issues.push(names[i] + ': use overlay:false');
      if (ref.pid !== refs[0].pid || ref.instance !== refs[0].instance || ref.build !== refs[0].build)
        report.issues.push(names[i] + ': game-session-changed');
    }
    if (report.issues.length) return report;
    const samples = refs.map(ref => ref.last);
    for (let i = 1; i < samples.length; i++) {
      const a = samples[i - 1], b = samples[i];
      const delta = compareStills(a, b);
      if (delta.skipped) report.issues.push(names[i] + ': ' + delta.skipped);
      else if (delta.poseChanged) report.issues.push(names[i] + ': camera-pose-changed');
      if (b.frame.image <= a.frame.image || b.frame.index <= a.frame.index || b.frame.clockMs <= a.frame.clockMs ||
          b.frame.requestedMs < a.frame.receivedMs) report.issues.push(names[i] + ': samples not strictly sequential');
    }
    if (report.issues.length) return report;
    const [t, c] = [target, control].map(box => regionPixels(samples[0].frame, box));
    if (t[0] < c[2] && c[0] < t[2] && t[1] < c[3] && c[1] < t[3]) fail('target and control overlap after pixel rounding');
    if ([t, c].some(([l, u, r, b]) => (r - l) * (b - u) < 16)) fail('use at least 16 pixels in each region');
    const axis = tintDirection(rgb);
    const measure = frame => ({
      target: tintDelta(samples[0], frame, t, axis, minGain),
      control: tintDelta(samples[0], frame, c, axis, minGain),
    });
    report.state = 'measured';
    report.frames = samples.map(({ frame }) => ({ image: frame.image, clockMs: frame.clockMs, sha256: frame.sha256 }));
    const applied = report.applied = measure(samples[1]);
    if (applied.control.driftFraction > maxDrift) report.issues.push('control drifted during edit');
    if (samples[2]) {
      const undo = report.restoration = measure(samples[2]);
      report.backToBaseline = undo.target.driftFraction <= maxDrift && undo.control.driftFraction <= maxDrift;
      if (!report.backToBaseline) report.issues.push('regions did not return to baseline');
    }
    if (!report.issues.length) {
      // Divide once to preserve exact thresholds, e.g. 21/100 - 1/100 >= 0.2.
      const { target: a, control: b } = applied;
      report.score = (a.gained * b.pixels - b.gained * a.pixels) / (a.pixels * b.pixels);
    }
    report.isolatedGain = report.score !== null && report.score >= minFraction;
    return report;
  }

  const capture = {
    observe, colourChange,
    async hdr() {
      const r = await req('frame.hdr', {}, { timeout: 5000 });
      if (!r.ok) throw new GtaError(`capture.hdr: ${r.reason || r.state}`);
      return r.value;
    },
    async light(file, { region = [0, 0, 1, 1], white = 203 } = {}) {
      const p = typeof file === 'string' ? file : file?.hdr?.kept?.path;
      if (!p) throw new GtaError(`capture.light: give the path of a picture shot({ hdr: true }) kept${file?.hdr?.kept?.why ? '. This shot kept none: ' + file.hdr.kept.why : ''}.`);
      try {
        const pic = readHdrPng(aFile(p, 'capture.light', 'a picture that shot({ hdr: true }) kept', Error));
        return { width: pic.width, height: pic.height, ...measureHdr(pic, { region, white }) };
      } catch (e) { throw new GtaError(e.message.startsWith('capture.light') ? e.message : `capture.light: ${e.message}`); }
    },
    async sheet({ frames = 12, everyMs = 250, width = 1600, columns, overlay = true, format = 'jpeg', quality = 82, save, attach = true } = {}) {
      const pid = needHelper('capture.sheet');
      if (attach) ensureRoom('the contact sheet');
      const out = save ? path.resolve(String(save)) : cap.outPath(`sheet-${cap.stamp()}.${format === 'png' ? 'png' : 'jpg'}`);
      const n = Math.max(1, Math.min(64, frames | 0));
      const can = await ready('capture.sheet', { kind: 'pictures', count: 1, maxWidth: width, format, file: out });
      const r = await grab('sheet', { pid, count: n, intervalMs: everyMs, width, ...(columns ? { columns } : {}), overlay, format, quality, out },
        { timeoutMs: 15000 + n * (everyMs + 200) }, can.frames);
      const res = { path: r.path, width: r.width, height: r.height, columns: r.columns, rows: r.rows, frames: r.frames, stats: r.stats,
        source: r.source || 'window', window: r.window, overlay: r.overlay, hdr: r.hdr, ms: r.ms };
      res.attached = attach ? (await attachFiles([{ path: r.path, mimeType: r.mimeType }], () => `Contact sheet: ${n} frames ${everyMs} ms apart, read left to right, top to bottom (${r.path}).`)) > 0 : false;
      return told(res, can);
    },

    async burst(count = 6, { everyMs = 250, maxWidth = 960, overlay = true, attach = true, format = 'jpeg', quality = 85, dir } = {}) {
      const pid = needHelper('capture.burst');
      const n = Math.max(1, Math.min(240, count | 0));
      const outDir = dir ? path.resolve(String(dir)) : cap.outPath(`burst-${cap.stamp()}`);
      const can = await ready('capture.burst', { kind: 'pictures', count: n, maxWidth, format, dir: outDir });
      (await import('node:fs')).mkdirSync(outDir, { recursive: true });
      const r = await grab('burst', { pid, count: n, intervalMs: everyMs, maxWidth, overlay, format, quality, outDir, prefix: 'frame' },
        { timeoutMs: 15000 + n * (everyMs + 300) }, can.frames);
      const framesOut = r.frames.map(f => ({ i: f.i, path: f.path, clockMs: f.clockMs, offsetMs: f.offsetMs, lateMs: f.lateMs, repeated: f.repeated, mimeType: f.mimeType }));
      const attachedCount = attach ? await attachFiles(framesOut, f => `Burst frame ${f.i + 1} of ${n}, +${f.offsetMs} ms${f.repeated ? ' (same game frame as the one before)' : ''}.`) : 0;
      for (const f of framesOut) delete f.mimeType;
      const res = { dir: outDir, frames: framesOut, stats: r.stats, source: r.source || 'window', window: r.window, overlay: r.overlay, hdr: r.hdr, attachedCount, ms: r.ms };
      if (attach && attachedCount < n) res.note = `${n} frames saved in ${outDir}; ${attachedCount} attached (a script attaches at most ${MAX_PICTURES} pictures). capture.sheet shows them in one picture.`;
      return told(res, can);
    },

    async start({ maxSeconds = 60, fps = 30, maxWidth = 1280, audio = true, overlay = true, maxMB, out, soundFrom, frames, leadMs, count } = {}) {
      const pid = needHelper('capture.start');
      const file = out ? path.resolve(String(out)) : cap.outPath(`clip-${unique()}.mp4`);
      const can = await ready('capture.start', { kind: 'clip', seconds: maxSeconds, fps, maxWidth, frames, file });
      (await import('node:fs')).mkdirSync(path.dirname(file), { recursive: true });
      const { own, ...tap } = audio ? await soundSource(soundFrom) : {};
      const r = await grab('clipStart', { pid, out: file, maxSeconds, fps, maxWidth, audio, overlay, ...(maxMB ? { maxMB } : {}), ...(leadMs ? { leadMs } : {}), ...(count ? { frames: count } : {}), ...tap }, { timeoutMs: 15000 }, can.frames ?? frames);
      if (own) ownOutput.add(r.path);
      return told({ clip: r.clip, path: r.path, owner: CLIENT, width: r.width, height: r.height, fps: r.fps, maxMs: r.maxMs, sound: r.sound, ...(r.soundTapWhy ? { soundNote: r.soundTapWhy } : {}), encoder: r.encoder,
        startClockMs: r.startClockMs, source: r.source || 'window', window: r.window, ...(r.border ? { border: r.border } : {}) }, can);
    },

    async stop(...args) {
      const { sheetFrames = 9, sheetWidth = 1280, attach = true } = args[1] ?? {};
      needHelper('capture.stop');
      const { clips } = cap.status().running ? await cap.call('clipStatus', {}, { timeoutMs: 5000 }).catch(e => { throw new GtaError(`capture.stop: ${e.message}`); }) : { clips: [] };
      const id = whichClip(args, clips, { Err: GtaError });
      const r = await cap.call('clipStop', { clip: id }, { timeoutMs: 120000 })
        .catch(e => { throw new GtaError(`capture.stop: ${e.message}`); });
      const { outputs, soundLost, ...res } = r.result;
      const own = ownOutput.delete(res.path) && res.soundFrom === 'game';
      if (res.soundFrom) res.soundFrom = fromWhere(res.soundFrom, own);
      res.sound = withLosses(withSilence(res.sound, outputs, own), soundLost);
      res.silent = typeof res.sound !== 'object' || !!res.sound.silent;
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

    async clip({ seconds = 5, fps = 30, maxWidth = 1280, audio = true, overlay = true, maxMB, out, sheetFrames = 9, soundFrom, shows } = {}) {
      const c = await capture.start({ maxSeconds: seconds + 5, fps, maxWidth, audio, overlay, maxMB, out, soundFrom });
      let result, verdict;
      awaited.add(c.path);
      try {
        // While it records, the judge looks along: nobody is hidden for it, so nobody blinks in the clip.
        const look = shows && ctx.carry ? ctx.carry.check(shows, { seconds: Math.min(40, Math.max(1, seconds - 0.4)), hide: false }).catch(e => ({ verdict: 'look', failed: e.message })) : null;
        await sleep(Math.max(0, seconds) * 1000); verdict = look;
      } finally {
        // Stopped here even when the script is being stopped, so the file is finished and plays.
        try { result = await capture.stop(c.clip, { sheetFrames }); } finally { awaited.delete(c.path); }
      }
      verdict = await verdict;  // the clip is as long as it was asked for, whatever the judge still thinks about
      return { ...result, source: c.source, ...(c.warnings ? { warnings: c.warnings } : {}), ...(verdict ? { verdict } : {}) };
    },

    async sound({ seconds = 5, out, soundFrom } = {}) {
      const pid = needHelper('capture.sound');
      const file = out ? path.resolve(String(out)) : cap.outPath(`sound-${unique()}.wav`);
      await ready('capture.sound', { kind: 'sound', seconds, file });
      (await import('node:fs')).mkdirSync(path.dirname(file), { recursive: true });
      const { own, ...tap } = await soundSource(soundFrom);
      const r = await cap.call('sound', { pid, seconds, out: file, ...tap }, { timeoutMs: 15000 + seconds * 1000 });
      const heard = withLosses(withSilence(r.sound, r.outputs, own && r.from === 'game'), r.soundLost);
      return { path: r.path, seconds: r.seconds, ms: r.ms, silent: !!heard.silent, soundFrom: fromWhere(r.from, own), ...(r.soundTapWhy ? { soundNote: r.soundTapWhy } : {}), sound: heard, startClockMs: r.startClockMs, format: r.format };
    },

    async hear(recording, { from = 0, to, everyMs = 250, band: range, like, whole = false } = {}) {
      const file = path.resolve(String(typeof recording === 'object' && recording ? recording.path : recording));
      let wav = file;
      if (!/\.wav$/i.test(file)) {
        needHelper('capture.hear');
        wav = await trackOf(file);
      }
      const wrap = f => { try { return readWav(f); } catch (e) { throw new GtaError(`capture.hear: ${e.message}`); } };
      const s = wrap(wav), end = Math.min(to ?? Infinity, s.mono.length / s.rate);
      if (!(from >= 0 && from < end)) throw new GtaError(`capture.hear: from ${from} to ${to ?? 'the end'} is not in this recording of ${(s.mono.length / s.rate).toFixed(2)} s.`);
      if (range && !(Array.isArray(range) && range[0] >= 0 && range[1] > range[0])) throw new GtaError('capture.hear: band is [lowHz, highHz].');
      const r = v => Math.round(v * 1000) / 1000, all = level(s, from, end), step = Math.max(100, everyMs) / 1000, over = [];
      for (let t = from; t + step <= end + 1e-6 && over.length < 400; t += step) over.push({ at: r(t), rmsDb: level(s, t, t + step).rmsDb, ...(range ? { bandDb: band(s, ...range, t, t + step) } : {}) });
      const cut = { rate: s.rate, mono: s.mono.subarray(Math.round(from * s.rate), Math.round(end * s.rate)) };
      const found = like ? findIn(cut, wrap(path.resolve(String(like))), { whole }) : null;
      return { seconds: r(end - from), silent: all.peakDb <= -50, ...all, over, tones: all.peakDb <= -50 ? [] : strongestTones(s, from, end), ...(range ? { bandDb: band(s, ...range, from, end) } : {}),
        ...(found ? { like: { ...found, at: r(found.at + from) } } : {}), track: wav };
    },

    // The clock of startClockMs and of a frame's clockMs, now.
    clock: () => cap.clockMs(),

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

  // What the user always wants fills in what the script did not say, and the answer names it.
  const FILE = { shot: 'save', sheet: 'save', burst: 'dir', start: 'out', clip: 'out', sound: 'out' };
  const following = (name, fn, map, at = 0) => optionsLike(async (...args) => {
    const wants = preferences(), { options, used } = follow(wants, args[at] ?? {}, map), given = [...args];
    if (Object.keys(used).length) given[at] = options;
    if (wants.folder && options[FILE[name]] === undefined && name !== 'shot') used.folder = wants.folder;
    const r = await fn(...given);
    return Object.keys(used).length && r && typeof r === 'object' ? Object.assign(r, { fromPreferences: used }) : r;
  }, fn);
  const STILL = { overlay: 'overlay' }, MOVING = { overlay: 'overlay', maxWidth: 'videoWidth', fps: 'videoFps' };
  const plainShot = shot, shotAsWanted = following('shot', plainShot, STILL);
  capture.sheet = following('sheet', capture.sheet, STILL);
  capture.burst = following('burst', capture.burst, STILL, 1);
  capture.clip = following('clip', capture.clip, MOVING);
  capture.start = following('start', capture.start, MOVING);
  capture.sound = following('sound', capture.sound, {});
  capture.show = async ({ seconds, as, ...options } = {}) => {
    const { options: { as: way = 'pictures' }, used } = follow(preferences(), { as }, { as: 'show' });
    if (!['pictures', 'video', 'both', 'nothing'].includes(way)) throw new GtaError(`capture.show: as is "pictures", "video", "both" or "nothing", not ${JSON.stringify(way)}.`);
    if (seconds !== undefined && !(seconds > 0 && seconds <= 600)) throw new GtaError('capture.show: seconds is more than 0 and at most 600.');
    const out = { as: way, shown: [] }, merged = {};
    const take = r => { Object.assign(merged, r.fromPreferences); delete r.fromPreferences; return r; };
    const noFilm = way === 'video' || way === 'both' ? (s.h?.simulator ? 'the simulator has no window to film' : cap.built() ? null : 'the capture helper is not built (setup.check() says how to get it)') : null;
    if (noFilm) { out.as = 'pictures'; out.instead = `a picture and no video: ${noFilm}`; }
    if ((way === 'video' || way === 'both') && !noFilm) { out.video = take(await capture.clip({ seconds: seconds ?? 6, ...options })); out.shown.push(out.video.path); }
    if (way === 'pictures' || way === 'both' || noFilm) {
      const time = seconds && !noFilm && way === 'pictures' && !s.h?.simulator && cap.built();
      out.picture = take(time ? await capture.sheet({ everyMs: Math.round(seconds * 1000 / 12), ...options }) : await shotAsWanted({ save: cap.outPath(`show-${unique()}.${s.h?.simulator ? 'png' : 'jpg'}`), ...options }));
      out.shown.push(out.picture.path ?? out.picture.saved);
    }
    if (used.as) merged.show = used.as;
    if (Object.keys(merged).length) out.fromPreferences = merged;
    const question = as === undefined && !used.as ? questionOnce() : null;
    if (question) out.askUser = question;
    return out;
  };
  optionsLike(capture.show, [...new Set(['seconds', 'as', ...[shot, capture.clip, capture.sheet].flatMap(f => optionKeys(f)[0])])]);

  return { globals: { shot: shotAsWanted, capture } };
}

export const checks = [
  { name: 'a recording says beforehand what would spoil it, and leaves nothing behind then', in: ['game'], changes: true,
    code: `const at = await me.pos(), dir = (await capture.status()).outDir, shot1 = { seconds: 1, camera: [{ at: 0, pos: [at[0], at[1] - 5, at[2] + 2], target: at }] }, out = dir + "/check-ready-" + Date.now();
const why = async f => { try { await f(); return "nothing was refused"; } catch (e) { return e.message; } };
try {
  await cam.set({ pos: [at[0] + 4, at[1], at[2] + 2], target: at, fov: 40 });
  for (const way of ["exact", "live"]) { const said = await why(() => film.take(shot1, { way, out })); await expect(way + ", the camera is held: " + said, /cam\\.release\\(\\)/.test(said) && /nothing in the game was changed/.test(said)); }
  await expect("the camera that was held is still there", (await cam.status()).value.rendering === true);
} finally { await cam.release().catch(() => {}); }
const b = await capture.burst(4, { everyMs: 0, attach: false, dir: out + "/made/for/it" });
log(b.source, b.window, b.warnings, b.stats);
await expect("a covered or minimised window is taken from the game itself", b.source === "game" || !(b.window.occluded || b.window.minimized));
await expect("four pictures, each a new one", b.frames.length === 4 && b.stats.repeated === 0);
return true;` },
  { name: 'fixed-view target and control can be compared without claiming a colour verdict', in: ['game'], changes: true, image: true,
    code: `// A view that holds still: the game's own camera glides after a teleport, a turn or a released camera, so the
// comparison is made through a scripted camera that stays where it is put.
let before, after;
try {
  await cam.lookAt(me, { distance: 5, height: 1.2 }); await sleep(700);
  before = await capture.observe({ frames: 1 });
  after = await capture.observe({ frames: 1, previous: before });
} finally { await cam.release().catch(() => {}); }
const r = capture.colourChange({ before, after, target: [0.2,0.3,0.4,0.7], control: [0.6,0.3,0.8,0.7], colour: "pink" });
log(r); return r.state === "measured" && r.semanticVerdict === null && r.backToBaseline === null && r.applied.target.pixels >= 16;` },
  { name: 'fresh observations compare pixels, not intent', in: ['game'], image: true,
    code: 'const r = await capture.observe(); log(r.state, r.stopped, r.frames.map(f => [f.issues, f.delta])); return r.state === "captured" && r.semanticVerdict === null && r.attached === 2 && r.frames.every(f => f.fresh) && r.frames[1].delta.pixels > 0' },
  // The simulator has no window: shot() takes the fallback path and attaches its one-pixel test picture.
  { name: 'shot falls back without a window', in: ['sim'], image: true,
    code: 'const r = await shot(); const st = await capture.status(); log(r); let why = "", whyB = ""; try { await capture.sheet() } catch (e) { why = e.message } try { await capture.burst(2) } catch (e) { whyB = e.message } return r.via === "simulator" && r.overlay.included === false && typeof st.built === "boolean" && /simulator has none/.test(why) && /simulator has none/.test(whyB)' },
  // In the game: the helper path, warm and fast, with the window state reported.
  { name: 'still through the helper is fast', in: ['game'], image: true,
    code: 'const a = await shot({ maxWidth: 640 }); const b = await shot({ maxWidth: 640 }); log(a.via, a.ms, b.ms, a.window, a.hdr); return a.via === "helper" && b.ms < 150 && b.width === 640 && typeof b.frame.clockMs === "number"' },
  // game.hud text is drawn in ViceHook's overlay window: the picture must include it. ViceHook hides that window while
  // another program covers the game; the capture helper then draws the addon's own list of the text into the picture
  // (capture/hudtext.cpp). Both ways are held to the same places and the same brightness, and each must say which it was.
  { name: 'hud text is in the picture, also of a game that another window covers', in: ['game'], changes: true, image: true,
    code: `await game.hud(["AUTEUR CAPTURE CHECK"], { for: 12000, size: 0.05, name: "verify-capture-hud" });
try {
  await until(async () => { const w = await capture.windows(); return w.overlays.length > 0 || w.window?.occluded || w.occluded; }, { timeout: 4000, every: 200, soft: true });
  await sleep(300);
  const dir = (await capture.status()).outDir, pic = (n, o) => shot({ format: "png", maxWidth: 960, fresh: true, save: dir + "/check-hud-" + n + ".png", ...o });
  const on = await pic("on", {}), off = await pic("off", { overlay: false });
  await game.stopJob("verify-capture-hud"); await sleep(500); const gone = await pic("gone", {});
  // Where the text is drawn (its dark bar runs from 0.33 to 0.67, just under the top): white letters on a darkened picture.
  const box = [0.36, 0.068, 0.64, 0.13], put = vision.diff(off.saved, on.saved, box).fraction, left = vision.diff(off.saved, gone.saved, box).fraction, light = vision.tones(on.saved, box).luma, plain = vision.tones(off.saved, box).luma;
  // Far from the text the two pictures are the same scene: the change is the text, not the picture.
  const aside = vision.diff(off.saved, on.saved, [0.02, 0.068, 0.3, 0.13]).fraction, covered = !!on.window.occluded || !!on.window.minimized;
  log("covered", covered, on.overlay, on.ms, "drawn", put, "aside", aside, "left after", left, "luma with", light, "without", plain);
  await expect("asked for, it is in the picture; not asked for, it is not", on.via === "helper" && on.overlay.included === true && off.overlay.included === false);
  await expect("a covered game says that the helper drew the text", covered ? on.overlay.drawnBy === "capture helper" : on.overlay.drawnBy === undefined);
  await expect("letters show where they were asked for: " + put, put > 0.25 && light.p95 > 200 && light.p05 < plain.p05);
  await expect("and not beside them: " + aside, aside < put / 3);
  await expect("and are gone from there when the job is stopped: " + left, left < put / 3 && (!covered || gone.overlay.included === false));
  return true;
} finally { await game.stopJob("verify-capture-hud"); }` },
  // HDR pictures need a game that draws HDR: `hdr = on` at its start, with an HDR screen or AUTEUR_HDR_FRAMES=on. In a game
  // nobody asked HDR of these two prove nothing and say so (notApplicable): not counted as passed. In one that was started
  // with AUTEUR_HDR_FRAMES=on an SDR frame is a failure.
  { name: 'hdr is tone-mapped and reported', in: ['game'], image: true,
    code: `const r = await shot({ hdr: true, maxWidth: 1280, format: "png", overlay: false }), told = await capture.hdr(), h = r.hdr;
log(h, told, r.ms);
if (!h.frames) {
  await expect("a game started with AUTEUR_HDR_FRAMES=on draws HDR", told.wanted === false);
  await expect("an SDR frame is not called HDR, and nothing is kept of it", h.toneMapped === false && h.peakNits === undefined && h.kept.saved === false && told.lastColourSpace !== 12);
  return { notApplicable: "this game draws SDR and was not started for HDR frames (screen in HDR mode: " + told.screen + ")" };
}
await expect("the frame is HDR10, as the game set it on its swap chain", /^HDR10/.test(h.format) && told.watching && told.lastColourSpace === 12 && told.lastResult === 0);
await expect("and tone-mapped, with its measure", h.toneMapped === true && h.sdrWhiteNits === 203 && h.peakNits > 0 && h.peakNits <= 10000);
const light = await capture.light(r);
await expect("the file that was kept is that frame: " + light.peakNits + " of " + h.peakNits + " nits", light.width === r.width && light.peakNits <= h.peakNits * 1.01 && light.peakNits > h.peakNits * 0.3);
return true;` },
  { name: 'an hdr still holds light above SDR white where a lamp shines, and none without it', in: ['game'], changes: true, image: true,
    code: `const first = await shot({ hdr: true, maxWidth: 640, attach: false, save: (await capture.status()).outDir + "/check-hdr-first.png" });
if (!first.hdr.frames) {
  await expect("a game started with AUTEUR_HDR_FRAMES=on draws HDR", (await capture.hdr()).wanted === false);
  return { notApplicable: "this game draws SDR and was not started for HDR frames: " + first.hdr.kept.why };
}
const clock = await game.clock(), at = await me.pos(), p = [at[0], at[1], at[2] + 250];
let car;
try {
  // The night sky, then a car alone in it, seen from in front and a little below, so that no lamp of the town is in the picture.
  await game.setClock(1, 0);
  await cam.set({ pos: [p[0], p[1] + 8, p[2] - 1.6], target: [p[0], p[1], p[2] + 1.4], fov: 45 });
  const take = async () => {
    await cam.steady({ timeout: 20 });  // the night falls in seconds, and the eye of the camera gets used to it
    const s = await shot({ hdr: true, maxWidth: 1920, format: "png", overlay: false, fresh: true });
    return { all: await capture.light(s), lamps: await capture.light(s, { region: [0.3, 0.35, 0.7, 0.85] }), hdr: s.hdr };
  };
  const sky = await take();
  car = await spawn.vehicle("bogan");
  await car.freeze(true); await car.setPos(p); await car.setHeading(0);
  await car.lights({ on: true });
  const lit = await take();
  await car.lights({ on: false });
  const off = await take();
  await car.delete(); car = null;
  const after = await take();
  log("sky", sky.all, "on", lit.all, lit.lamps, "off", off.all, "sky", after.all, lit.hdr);
  for (const [when, x] of [["before", sky], ["after", after]]) await expect("the sky alone, " + when + ": not one pixel above SDR white (" + x.all.peakNits + " nits)", x.all.pixelsAbove === 0 && x.hdr.aboveWhite === 0 && x.all.peakNits <= 204);
  await expect("lamps on: far above it (" + lit.lamps.peakNits + " nits, " + lit.lamps.pixelsAbove + " pixels)", lit.lamps.peakNits > 2 * 203 && lit.lamps.pixelsAbove > 1000 && lit.hdr.peakNits > 2 * 203);
  // The dark lamp's chrome can glint in a pixel or two once the camera has got used to the night.
  await expect("lamps off: at most a glint (" + off.all.pixelsAbove + " pixels)", off.all.pixelsAbove <= 5);
  return true;
} finally {
  await car?.delete().catch(() => {});
  await cam.release().catch(() => {});
  await game.setClock(clock.hours, clock.minutes).catch(() => {});
}` },
  // focus: the camera director aims, the helper waits a few frames for the new view, the camera is given back.
  { name: 'shot with focus through the camera director', in: ['game'], changes: true, image: true,
    code: `const dir = (await capture.status()).outDir, pic = (n, o = {}) => shot({ format: "png", maxWidth: 640, overlay: false, fresh: true, save: dir + "/check-focus-" + n + ".png", ...o });
const eye = async () => await native.GET_FINAL_RENDERED_CAM_COORD(), p = await me.pos(), e0 = await eye(), was = await pic("game");
const r = await pic("focus", { focus: me, distance: 4, height: 1, angleDeg: 0 }); await sleep(900);
const st = (await cam.status()).value, e1 = await eye(), back = await pic("back"), at = r.camera?.value?.pos || r.camera?.value?.camera?.pos || null;
let none = ""; try { await shot({ focus: "nobody by that name" }); } catch (e) { none = e.message; }
const changed = vision.diff(was.saved, r.saved).fraction, again = vision.diff(was.saved, back.saved).fraction;
log(r.focusVerified, r.framingVerified, r.camera, at, "changed", changed, "after", again, st, none.slice(0, 80));
await expect("the camera stood 4 m from the player and the player is framed", r.via === "helper" && r.focusVerified === true && r.camera?.state === "verified" && (!at || Math.abs(Math.hypot(at[0] - p[0], at[1] - p[1]) - 4) < 0.6));
await expect("the picture is another one than the game's own view: " + changed, changed > 0.3);
await expect("the game's camera is back where it was", !st.leaseHeld && !st.rendering && Math.hypot(...e1.map((v, i) => v - e0[i])) < 0.7);
await expect("a focus that is nobody is refused", none.length > 0);
return true;` },
  { name: 'shot frames two actors at once from square to the line between them, both read back inside the frame on either side of its middle, and refuses a focus it cannot use', in: ['game'], changes: true, image: true,
    code: `const p = await me.pos(); const out = {}; const a = await spawn.ped("cs_cal", { hold: true, at: [p[0] + 5, p[1], p[2]] }); const pa = await a.pos();
const b = await spawn.ped("cs_brian_heder", { hold: true, at: [pa[0], pa[1] + 1.25, pa[2]] });
try {
  await a.face(b); await b.face(a); await sleep(600);
  const [qa, qb] = [await a.pos(), await b.pos()];
  const r = await shot({ focus: [a, b] }); const v = r.camera.value || {}; const c = v.pos || v.camera?.pos || v.from || null;
  out.cam = { ok: r.camera.ok, state: r.camera.state, reason: r.camera.reason, pos: c }; out.warning = r.warning ?? null; out.framing = r.framingVerified; out.subjects = r.subjects;
  if (c) { const d = q => Math.hypot(c[0] - q[0], c[1] - q[1]); out.d = [d(qa), d(qb)].map(x => +x.toFixed(2)); }
  let err = ""; try { await shot({ focus: [a, "x"] }); } catch (e) { err = e.message; } out.err = err;
} finally { await a.delete(); await b.delete(); }
log(JSON.stringify(out));
return out.cam.ok === true && out.warning === null && !!out.d && Math.abs(out.d[0] - out.d[1]) < 0.4 && out.d[0] > 2 && out.d[0] < 8 && /several entities/.test(out.err)
  && Array.isArray(out.subjects) && out.subjects.length === 2 && out.subjects.every(x => x.inFrame === true)
  && Math.abs(out.subjects[0].screen[0] - out.subjects[1].screen[0]) > 0.08 && (out.subjects[0].screen[0] - 0.5) * (out.subjects[1].screen[0] - 0.5) < 0;` },
  { name: 'burst saves and attaches two frames', in: ['game'], image: true,
    code: 'const r = await capture.burst(2, { everyMs: 150 }); log(r.stats); return r.attachedCount === 2 && r.frames.length === 2 && r.frames.every(f => f.attached && f.path) && r.frames[0].path !== r.frames[1].path && r.stats.intervalMs === 150' },
  { name: 'contact sheet of the game', in: ['game'], image: true,
    code: 'const r = await capture.sheet({ frames: 6, everyMs: 200, width: 1200 }); log(r.stats); return r.attached && r.frames.length === 6 && r.stats.maxLateMs < 100' },
  { name: 'clip with the game sound', in: ['game'], image: true,
    code: 'const r = await capture.clip({ seconds: 3, sheetFrames: 4 }); log(r.frames, r.sound, r.file); const h = await capture.hear(r); log("decoded", h.rmsDb, h.peakDb, r.silent ? r.sound.why : ""); await expect("the clip is not silent", !r.silent && !h.silent); await expect("the decoded track is as loud as what was recorded", Math.abs(h.peakDb - r.sound.peakDb) < 6); return r.file.ok && r.file.videoFrames >= 45 && r.file.hasAudio && r.sheet.decodedFrames === 4' },
  { name: 'sound of the game alone', in: ['game'],
    code: 'const r = await capture.sound({ seconds: 2 }); log(r.sound); const h = await capture.hear(r), part = await capture.hear(r, { from: 0.5, to: 1.5 }); log(h.rmsDb, h.peakDb, h.tones, part.seconds, part.over.length); await expect("a stretch of it is one second: " + part.over.length + " of " + h.over.length + " levels", part.over.length >= 3 && part.over.length < h.over.length); await expect("something is heard", !r.silent && !h.silent && h.peakDb > -50); return r.ms >= 1990 && Math.abs(h.peakDb - r.sound.peakDb) < 6' },
];
