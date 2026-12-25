// Opt-in local capture on the harness connection, not on the agent's server.
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';

// Only sibling media files, not paths supplied by a log. Stream long clips in bounded chunks.
// This checks the container signature and identity, not decodability or what the picture shows.
export function fingerprint(file, name, media) {
  if (typeof name !== 'string' || /[\\/:]/.test(name) || !/\.(jpe?g|png|mp4)$/i.test(name))
    throw Error('Use --evidence <filename> for a JPEG, PNG or MP4 beside the trial log');
  const source = path.join(path.dirname(file), name);
  if (!fs.lstatSync(source).isFile()) throw Error('Evidence must be a regular file');
  const fd = fs.openSync(source, 'r');
  try {
    const hash = createHash('sha256'), buf = Buffer.alloc(65536);
    let n = fs.readSync(fd, buf);
    const clip = /\.mp4$/i.test(name) && buf.toString('ascii', 4, 8) === 'ftyp';
    const image = (/\.png$/i.test(name) && buf.toString('hex', 0, 8) === '89504e470d0a1a0a') ||
      (/\.jpe?g$/i.test(name) && buf.toString('hex', 0, 3) === 'ffd8ff');
    if (n < 12 || !(clip || (image && media !== 'clip')))
      throw Error(media === 'clip' ? 'This task needs an MP4 clip' : 'Expected a JPEG, PNG or MP4 signature');
    while (n) {
      hash.update(buf.subarray(0, n));
      n = fs.readSync(fd, buf);
    }
    return hash.digest('hex');
  } finally { fs.closeSync(fd); }
}

// Start before launching the agent or script, finish while the scene still exists.
// Never use an unqualified capture.stop(): it could finish somebody else's take.
// frame: points the camera at what was made before a still is taken (the task's reviewFrame): the view the agent left
// can be one that hides what a viewer has to judge.
export async function beginRecording(run, task, file, seconds, frame = null) {
  if (!task.requiresReview) throw Error('--record requires a visual task');
  const clip = task.reviewMedia === 'clip';
  const name = 'trial-' + randomUUID() + (clip ? '.mp4' : '.png');
  const output = path.resolve(path.dirname(file), name);
  fs.mkdirSync(path.dirname(output), { recursive: true });
  const result = async (code, timeout = 60) => {
    const r = await run(code, timeout);
    if (r?.error || r?.ok === false || !r?.value) throw Error(r?.error || 'No capture response');
    return r;
  };
  const window = (await result('return (await capture.windows()).window')).value;
  if (window.minimized !== false || window.visible !== true || window.cloaked !== false)
    throw Error('Recording needs a visible, unminimized game window');
  let id;
  if (clip) {
    if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 1740) throw Error('Recording requires a timeout of at most 29 minutes');
    const opts = { out: output, maxSeconds: seconds + 60, maxMB: 384, maxWidth: 960, fps: 24, audio: false, overlay: false };
    id = (await result('return (await capture.start(' + JSON.stringify(opts) + ')).clip')).value;
    if (!Number.isSafeInteger(id) || id < 1) throw Error('Missing capture ID');
  }
  return async () => {
    try {
      if (clip) {
        const take = (await result('return await capture.stop(' + id + ', { sheetFrames: 6, attach: false })', 200)).value;
        const { frames, startClockMs, endClockMs } = take;
        if (take.clip !== id || take.path !== output || take.finishError || take.stopped !== 'stopped' ||
            take.file?.ok !== true || !(take.file.videoFrames > 1) || !(take.sheet?.decodedFrames > 1) ||
            frames?.minimized !== 0 || frames.errors !== 0 || !(frames.written - frames.repeated > 1) ||
            !Number.isFinite(startClockMs) || !Number.isFinite(endClockMs) || endClockMs <= startClockMs)
          throw Error('Incomplete recording: ' + (take.finishError || take.sheet?.error || take.stopped || 'missing film metadata'));
        return { name, sha256: fingerprint(file, name, 'clip'), frames, startClockMs, endClockMs, videoFrames: take.file.videoFrames };
      }
      const aimed = frame ? await frame() : null;
      if (frame && !aimed?.value?.view) throw Error('The camera could not be pointed at it: ' + (aimed?.error || 'nothing to point at'));
      const { value, images } = await result('return await capture.observe({ frames: 1, maxWidth: 960, overlay: false })');
      const still = value.frames?.[0];
      if (value.state !== 'captured' || value.via !== 'helper' || !still?.fresh || !Number.isFinite(still.clockMs) ||
          still.issues?.length !== 0 || images?.length !== 1 || images[0].mimeType !== 'image/png')
        throw Error('Missing or stale still: ' + (value.stopped || still?.issues?.join(', ') || 'no fresh PNG'));
      fs.writeFileSync(output, Buffer.from(images[0].data, 'base64'), { flag: 'wx' });
      const sha256 = fingerprint(file, name, 'image-or-clip');
      if (sha256 !== still.sha256) throw Error('PNG differs from helper observation');
      return { name, sha256, clockMs: still.clockMs, width: still.width, height: still.height, ...(aimed ? { view: aimed.value.view } : {}) };
    } catch (e) {
      // A broken recording must never bypass cleanup or be replaced with a different take.
      return { name, error: String(e.message || e) };
    } finally { if (frame) await run('await cam.release(); return true', 20).catch(() => {}); }
  };
}
