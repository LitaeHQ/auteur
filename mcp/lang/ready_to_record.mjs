// Ready to record: the one check before every kind of recording (capture.clip, start, burst, sheet and sound; film.shoot,
// film.take in each of its ways). Whatever can be read beforehand and would spoil the take halfway is read here, not in each
// recorder: how the game runs, its window, its memory, the disk, who has the camera.
//
//   gather   what is so now. A fact that cannot be read is left out, and then decides nothing.
//   judge    what follows from it for this recording: another way (frames), a sentence that goes with the answer (warnings), or
//            the one sentence that says what to change (stop). setting: only another start of the game changes it. Knows no game: tested as it is.
//   readyToRecord   both, and throws what judge stops for, before anything in the game was touched.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { otherGame } from '../setup.mjs';

const GB = 2 ** 30, MB = 2 ** 20;
const LEAST_MEMORY = 1 * GB;    // free below this, Windows takes memory from the game while it is recorded
const SPARE_DISK = 300 * MB;    // what the disk keeps beside the recording
const LOOKED = 0.5;             // seconds the game has to be watched for, to say how it runs
const MADE = 1.3;               // pictures shown to a frame worked out: from here on some are made up in between
const r1 = v => Math.round(v * 10) / 10, gb = v => `${r1(v / GB)} GB`;

// Bytes a recording needs at the most: what the helper asks the encoder for, and pictures as they came out in takes of the game.
export function bytesFor({ kind, seconds = 0, count = 0, fps = 30, width = 1280, height = 720, format = 'jpeg' }) {
  if (kind === 'sound') return seconds * 192000;
  const pixels = width * height, video = s => s * (Math.min(20e6, Math.max(1.5e6, pixels * fps * 0.1)) / 8 + 24000);
  return kind === 'exact' || kind === 'pictures' ? count * pixels * (format === 'png' ? 3 : 0.6) + (kind === 'exact' ? video(count / fps) : 0) : video(seconds);
}

// job: { kind: "clip" | "pictures" (burst, sheet) | "live" | "exact" | "play" (no pictures) | "sound", seconds, count, fps, maxWidth, format, frames, file | dir }
export function judge(facts, job) {
  const { pace, window: w, tap } = facts, out = { warnings: [] }, stop = why => ({ ...out, stop: why });
  const drawn = !['play', 'sound'].includes(job.kind), directs = ['live', 'exact', 'play'].includes(job.kind), films = ['clip', 'live'].includes(job.kind);
  if (directs && facts.filming) return stop('another take is being filmed now: wait until film.status() says that it is finished, or end it with film.stop()');
  if (directs && facts.camera) return stop(`the camera is held${facts.camera.owner ? ` as "${facts.camera.owner}"` : ''}: cam.release() lets it go, or wait for the shot that has it`);
  if (facts.dir?.why) return stop(`nothing can be written to ${facts.dir.path} (${facts.dir.why}): name another file or folder (out)`);
  if (facts.memory !== undefined && facts.memory < LEAST_MEMORY && job.kind !== 'play') return stop(`only ${gb(facts.memory)} of memory is free, and the game can end while it is recorded: close other programs first (${gb(LEAST_MEMORY)} is the least)`);
  if (drawn) {
    if (pace && pace.seconds >= LOOKED && !pace.presents && tap) return stop(`the game has shown no new picture for ${r1(pace.seconds)} s: it is loading or stands still. Record when it runs again`);
    if (facts.black && directs) return stop('the game\'s screen is faded to black: wait for the picture, or bring it back with native.call("DO_SCREEN_FADE_IN", 500)');
    // Windows has few new pictures of a window behind others, and none of a minimised one. The game draws all the same.
    const hidden = w && (w.minimized ? 'minimised' : w.cloaked ? 'on another desktop' : w.occluded ? 'behind other windows' : null);
    const own = job.frames === 'game' || (job.frames !== 'window' && (!!hidden || job.kind === 'live' || job.kind === 'exact'));
    if (own && !tap && facts.tapWhy) {
      if (job.kind === 'exact' || job.frames === 'game') return stop(`the game's own frames are not to be had (${facts.tapWhy})${job.kind === 'exact' ? ': film it live, film.take(shot, { way: "live" })' : ''}`);
      if (hidden && !w.occluded) return stop(`the game's window is ${hidden} and its own frames are not to be had (${facts.tapWhy}): bring the window back first`);
      if (hidden) out.warnings.push(`the game's window is ${hidden}: Windows gives few new pictures of it. Uncover it for a smooth recording`);
      out.frames = 'window';
    } else if (own) out.frames = 'game';
    else if (job.frames === 'window' && w?.minimized) return stop('the game\'s window is minimised, and Windows has no picture of it: leave out frames: "window", or bring the window back');
  }
  const size = out.frames === 'game' && tap?.width ? tap : w?.width ? w : tap?.width ? tap : null;
  if (facts.disk !== undefined && job.kind !== 'play') {
    const k = size ? Math.min(1, (job.maxWidth ?? size.width) / size.width) : 1;
    const need = bytesFor({ ...job, ...(size ? { width: size.width * k, height: size.height * k } : {}) });
    if (facts.disk < need + SPARE_DISK) return stop(`the recording may need ${gb(need)} and the disk of ${facts.dir?.path ?? 'its folder'} has ${gb(facts.disk)} free: make room, or name a file on another disk (out)`);
  }
  if (drawn && size) {
    const shape = size.width / size.height;
    if (job.kind !== 'pictures' && (shape < 1.6 || shape > 1.9)) out.warnings.push(`the game's picture is ${size.width} x ${size.height}, not 16:9, and the film gets that shape: crop it afterwards, or change the game's resolution`);
    if (['live', 'exact'].includes(job.kind) && size.width < 1280) out.warnings.push(`the game's picture is only ${size.width} x ${size.height}, and the film gets no sharper: a higher resolution in the game's settings changes that`);
  }
  if (pace?.frames > 1 && pace.seconds >= LOOKED) {
    out.gameFps = r1(1000 / pace.frameMs);
    const each = pace.presents / pace.frames;
    if (each >= MADE) {
      out.madeUp = r1(each);
      if (films) out.warnings.push(`frame generation is on: of ${Math.round(each)} pictures the game works out one, and the others are made up in between and can smear. For the game's own pictures alone film.take(shot, { final: true })`), out.setting = true;
    }
    if (films && job.fps > out.gameFps * 1.05) out.setting = true, out.warnings.push(`the game works out ${Math.round(out.gameFps)} frames a second and the recording has ${job.fps}: some pictures come twice. ${job.kind === 'live' ? 'film.take(shot, { final: true }) gives each its own' : `fps: ${Math.max(1, Math.floor(out.gameFps))}, or film.take(shot, { final: true }) gives each its own`}`);
  }
  return out;
}

// The folder the recording goes to: whether it can be written to, and what is free there.
export async function folderOf(job) {
  const target = job.dir ?? (job.file ? path.dirname(job.file) : null);
  if (!target) return {};
  let at = path.resolve(target);
  while (!fs.existsSync(at) && path.dirname(at) !== at) at = path.dirname(at);
  const probe = path.join(at, `.auteur-${process.pid}-${Date.now()}`);
  try { fs.writeFileSync(probe, ''); } catch (e) { return { dir: { path: at, why: e.code ?? e.message } }; } finally { fs.rmSync(probe, { force: true }); }
  const disk = await fs.promises.statfs(at).then(s => s.bavail * s.bsize, () => undefined);
  return { dir: { path: at }, ...(disk === undefined ? {} : { disk }) };
}

async function gather({ req, calls, sleep }, cap, job, pid) {
  const quiet = p => Promise.resolve().then(p).catch(e => ({ failed: e.message })), drawn = !['play', 'sound'].includes(job.kind), directs = ['live', 'exact', 'play'].includes(job.kind);
  const watch = async () => {
    const ask = () => quiet(() => req('frame.tap', { ms: 10000 }, { timeout: 20000 }));  // a street that is still loading can stop the game for longer than 5 s
    let r = await ask();
    const seen = r?.value?.pace?.seconds;
    if (seen !== undefined && seen < LOOKED) { await sleep(Math.ceil((LOOKED - seen) * 1000) + 50); r = await ask(); }
    const v = r?.value ?? {}, why = r?.failed ?? (r?.ok === false || ['failed', 'unsupported', 'unavailable'].includes(r?.state) ? r.reason || r.state : null);
    return why ? { tapWhy: why } : { tap: { width: v.width, height: v.height }, ...(v.pace ? { pace: v.pace } : {}) };
  };
  const [frames, seen, state, camera, take, folder] = await Promise.all([
    drawn ? watch() : {},
    drawn ? quiet(() => cap.call('windows', { pid }, { timeoutMs: 10000 })) : {},
    drawn && calls ? quiet(() => calls([{ name: 'IS_SCREEN_FADED_OUT', args: [] }])) : [],
    directs ? quiet(() => req('camera.status', {})) : {},
    directs ? quiet(() => req('film.status', { since: 0 })) : {},
    job.kind === 'play' ? {} : folderOf(job),
  ]);
  const free = seen?.memory?.free, commit = seen?.memory?.commit;
  return { ...frames, ...folder, memory: Math.min(...[os.freemem(), free, commit].filter(Number.isFinite)),
    ...(seen?.window?.exists ? { window: seen.window } : {}), ...(Array.isArray(state) ? { black: state[0] === true } : {}),
    ...(camera?.value?.leaseHeld === true ? { camera: { owner: camera.value.leaseOwner } } : {}),
    filming: ['starting', 'measuring', 'ready', 'playing', 'filming', 'restoring'].includes(take?.value?.state) };
}

// What a recorder does first. fail(why) throws in its own name. Gives { frames?, gameFps?, madeUp?, warnings }.
export async function readyToRecord(ctx, cap, job, fail) {
  const { stop, setting, ...ready } = judge(await gather(ctx, cap, job, ctx.s.h?.pid), job);
  if (stop) fail(`${stop}. Nothing was recorded, and nothing in the game was changed`);
  // Whose game this is decides what the agent may do about a setting.
  if (setting) ready.warnings.push(otherGame('Only the game\'s own settings change that.', ctx.E?.bridge?.pipe));
  return ready;
}
