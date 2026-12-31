// Changing time and weather is global. Bracket every take with readbacks, then restore only
// the controls we attempted. The names are starting points, not predictions about sunlight.
import { sheet } from '../judge/pixels.mjs';
import { decodePng } from './capture.mjs';
import { BASE_WEATHER, sameWeather } from './scene_state.mjs';

const presets = {
  dawn: ['06:15', 'MISTY'], noon: ['12:00', 'SUNNY'], soft: ['15:00', 'OVERCAST'],
  'golden-hour': ['18:15', 'SUNNY'], twilight: ['19:40', 'CLOUDS'], 'neon-rain': ['22:30', 'RAIN'],
};

export const api = [{
  name: 'game.lightPlan', sig: 'game.lightPlan(looks?)',
  returns: '[{ name, time: "HH:MM", weather? }]',
  tags: ['lighting', 'presets', 'cinematic', 'weather', 'golden hour', 'dusk', 'sunrise', 'sunset', 'night', 'time of day'],
  summary: 'Offline. List the six lighting presets or preview 1–6 looks for game.lightStudy: a preset name, a plain "HH:MM", { preset, name?, time?, weather? } or { time, name?, weather? }. Local 24 h HH:MM and base weather names only. Omit weather throughout for a clock-only study. These are starting points, not solar calculations.',
  example: 'return game.lightPlan(["dawn", { preset: "golden-hour", time: "17:45" }, "neon-rain"])',
}, {
  name: 'game.lightStudy', sig: 'await game.lightStudy(looks, { region, targetLuma, settleMs = 6000, take } = {})',
  returns: '{ state, before?, baseline?, takes: [{ look, start, frame?, result?, end, ok }], sheet?: { image, columns, order }, restore, nearest, semanticVerdict: null, stopped? }',
  tags: ['lighting', 'compare shots', 'cinematography', 'exposure', 'sky', 'mood', 'day and night', 'golden hour', 'rain', 'clock', 'undo', 'best time of day', 'which hour', 'several hours side by side', 'choose the sun', 'where the sun stands', 'time of day comparison'],
  changes: 'clock, optional weather and still images', required: ['state', 'takes', 'restore', 'semanticVerdict'],
  summary: 'The same picture at several hours, or in several weathers, side by side, to choose the sun: give times (["07:00", "12:00", "18:30"]) or game.lightPlan looks and hold the camera. The last picture is a sheet of all of them, in the order sheet.order says. Capture a baseline then a fresh picture per look; region [left,top,right,bottom] in 0..1. Optional targetLuma (0..255) picks nearest median only after a complete comparison. Or supply take: async (look, index) => ({ok: true, ...}) instead of pictures. settleMs (150..15000) lets the game\'s exposure adapt before each picture: from night to noon that takes about 6 s, a shorter wait gives stills that are too bright or too dark (with take the wait is 600). Check time (±1 game minute) and stable weather before and after each take. Stop on mismatch. Attempt exact weather hash and clock restoration even on a failed take. Weather setters clear overrides that cannot be restored; omit weather on every custom look to change only time (the weather is set again only when the hour changed it). A hard stop can prevent cleanup. Inspect pictures: no semantic verdict.',
  example: 'return await game.lightStudy(["07:00", "10:00", "12:00", "15:00", "18:00", "19:30"])',
}];

const isObject = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const reason = e => String(e?.message ?? e).slice(0, 240);
const hhmm = (h, m) => [h, m].map(n => String(n).padStart(2, '0')).join(':');
const split = time => time.split(':').map(Number);
function nearTime(time, asked) {
  const minutes = ([h, m]) => h * 60 + m;
  const d = Math.abs(minutes(split(time)) - minutes(split(asked)));
  return Math.min(d, 1440 - d) <= 1;
}

export function install({ globals, GtaError, sleep, s }) {
  const fail = why => { throw new GtaError('Lighting: ' + why); };
  const fields = (x, allowed) => {
    if (!isObject(x)) fail('expected an object');
    for (const k of Object.keys(x)) if (!allowed.includes(k)) fail('unknown field ' + k);
  };
  function lightPlan(looks = Object.keys(presets)) {
    const list = Array.isArray(looks) ? looks : [looks];
    if (!list.length || list.length > 6) fail('choose 1–6 looks');
    const rows = Array.from(list, item => {
      const row = typeof item === 'string' ? (/^\d\d?:\d\d$/.test(item) ? { time: item.padStart(5, '0') } : { preset: item }) : item;
      fields(row, ['preset', 'name', 'time', 'weather']);
      const { preset } = row;
      if (preset !== undefined && (typeof preset !== 'string' || !Object.hasOwn(presets, preset)))
        fail('presets: ' + Object.keys(presets).join(', '));
      const [t, sky] = preset ? presets[preset] : [];
      const { time = t, weather = sky, name = preset ?? time } = row;
      if (typeof time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) fail('time must be HH:MM (00:00–23:59)');
      if (typeof name !== 'string' || !name.trim() || name.length > 80) fail('name must be 1–80 characters');
      if (weather === undefined) return { name, time };
      if (typeof weather !== 'string' || !BASE_WEATHER.includes(weather.toUpperCase()))
        fail('choose a base weather: ' + BASE_WEATHER.join(', '));
      return { name, time, weather: weather.toUpperCase() };
    });
    if (rows.some(x => !!x.weather !== !!rows[0].weather)) fail('set weather on all looks, or omit it throughout');
    return rows;
  }

  const clock = async () => {
    const { hours, minutes } = await globals.game.clock();
    if (!Number.isInteger(hours) || hours < 0 || hours > 23 || !Number.isInteger(minutes) || minutes < 0 || minutes > 59)
      fail('invalid clock readback');
    return hhmm(hours, minutes);
  };
  const sky = async () => {
    const { name, hash, next, nextHash } = await globals.game.weather();
    if (![hash, nextHash].every(h => Number.isInteger(h) && h > 0 && h <= 0xffffffff) || !name || !next)
      fail('missing weather readback');
    return { weather: name, hash, next, nextHash };
  };
  const read = async () => ({ time: await clock(), ...await sky() });
  const stable = r => r.hash === r.nextHash;
  const holds = (r, look, before) => nearTime(r.time, look.time) && stable(r) &&
    (look.weather ? sameWeather(look.weather, r.weather) : r.hash === before.hash);

  // Try both restorations independently. A setter can fail *after* applying a change. Check
  // again after both writes: one successful dispatch or one matching family isn't enough.
  async function restore(before, touched) {
    const errors = [], result = { state: 'partial', errors };
    const attempt = async (label, fn) => {
      try { await fn(); } catch (e) { errors.push(label + ': ' + reason(e)); }
    };
    if (touched.weather) await attempt('weather', () => globals.game.weather(before.hash));
    if (touched.clock) await attempt('time', () => globals.game.setClock(...split(before.time)));
    await attempt('settle', () => sleep(150));
    if (touched.clock) await attempt('time readback', async () => {
      result.time = await clock();
      if (!nearTime(result.time, before.time)) errors.push('expected ' + before.time + ', read ' + result.time);
    });
    if (touched.weather) await attempt('weather readback', async () => {
      Object.assign(result, await sky());
      if (!stable(result) || result.hash !== before.hash) errors.push('original weather hash not stable');
    });
    if (!errors.length) result.state = 'verified';
    return result;
  }

  // The pictures of all looks as one, in the order they were asked for. The study stands without it.
  function sideBySide(report) {
    if (report.takes.length < 2) return;
    try {
      const pictures = report.takes.map(t => ({ picture: decodePng(Buffer.from(s.images[t.frame.image - 1].data, 'base64')) }));
      const columns = Math.min(3, pictures.length), made = sheet(pictures, { columns }), order = report.takes.map(t => t.look.name);
      s.images.push({ data: made.png.toString('base64'), mimeType: 'image/png', note: `Side by side, ${columns} in a row: ${order.join(', ')}` });
      report.sheet = { image: s.images.length, columns, order };
    } catch (e) { report.sheet = { stopped: reason(e) }; }
  }

  // This namespace is shared by scripts on one Engine. Do not interleave two studies.
  // A cancelled script could still be waiting on a user callback. Its dead session
  // cannot make another game request; the next script must not be locked out forever.
  let running;
  async function lightStudy(looks, options = {}) {
    if (running && !running.signal?.aborted) fail('another game.lightStudy is running; await it first');
    if (looks === undefined) fail('pass looks from game.lightPlan()');
    const plan = lightPlan(looks);
    fields(options, ['take', 'settleMs', 'region', 'targetLuma']);
    // The eye of the game adapts to a jump of the clock with a time constant of 1.4 s, measured from 23:00 to 12:00: after
    // 0.7 s the picture was twice as bright as it ended, after 1.8 s half as bright again.
    const { take, settleMs = take ? 600 : 6000, region = [0, 0, 1, 1], targetLuma } = options;
    if (!Number.isInteger(settleMs) || settleMs < 150 || settleMs > 15000) fail('settleMs must be 150–15000');
    if (take !== undefined && typeof take !== 'function') fail('take must be a callback');
    if (take && (options.region !== undefined || targetLuma !== undefined)) fail('region and targetLuma require picture mode');
    if (!take && typeof globals.capture?.observe !== 'function') fail('need capture.observe or a take callback');
    if (!Array.isArray(region) || region.length !== 4 || !Array.from(region).every(x => Number.isFinite(x) && x >= 0 && x <= 1)
      || region[0] >= region[2] || region[1] >= region[3]) fail('region must be [left, top, right, bottom] within 0..1');
    if (targetLuma !== undefined && (!Number.isInteger(targetLuma) || targetLuma < 0 || targetLuma > 255))
      fail('targetLuma must be an integer from 0 to 255');

    const crop = [...region], touched = {};
    const report = { state: 'partial', requested: plan.length, settleMs, takes: [], restore: { state: 'not-needed' },
      semanticVerdict: null, nearest: null, ...(take ? {} : { region: crop, targetLuma }) };
    if (plan[0].weather) report.limit = 'Weather overrides, persistence and cycle progress cannot be restored.';
    let previous;
    async function picture(record) {
      const shot = await globals.capture.observe({ frames: 1, region: crop, previous });
      const f = shot.frames[0];
      // A full camera/window report per take can hide the restore result beyond MCP's
      // output limit. Keep the attachment number, time, identity and comparison evidence.
      if (f) {
        const { image, clockMs, sha256, fresh, issues, tones, delta } = f;
        record.frame = { image, clockMs, sha256, fresh, issues, tones, ...(delta ? { delta } : {}) };
      }
      if (shot.state !== 'captured' || !f?.fresh || f.issues.length)
        fail(shot.stopped || f?.issues.join(', ') || f?.delta?.skipped || 'unconfirmed picture');
      if (previous && f.delta?.poseChanged !== false) fail('camera changed or comparison unavailable; hold the camera still');
      if (targetLuma !== undefined && !Number.isInteger(f.tones?.median)) fail('missing region tones');
      previous = shot;
    }

    const owner = running = { signal: s?.controller?.signal };
    try {
      // Check the helper and the fixed view before changing any controls.
      if (!take) await picture(report.baseline = {});
      const before = report.before = await read();
      if (!stable(before)) fail('weather is already transitioning; hold one first: await game.weather("SUNNY")');
      for (const [index, look] of plan.entries()) {
        const row = { look, ok: false };
        report.takes.push(row);
        if (look.weather) {
          touched.weather = true;
          await globals.game.weather(look.weather);
        }
        touched.clock = true;
        await globals.game.setClock(...split(look.time));
        await sleep(settleMs);
        row.start = await read();
        // The game's own timetable changes the weather with the hour, also one that was asked for. Hours are compared under one sky.
        if (!look.weather && nearTime(row.start.time, look.time) && !holds(row.start, look, before)) {
          touched.weather = true;
          await globals.game.weather(before.hash);
          await sleep(settleMs);
          row.start = await read();
        }
        if (!holds(row.start, look, before)) fail('look did not settle; check clock and weather holds');
        if (take) row.result = await take({ ...look }, index);
        else await picture(row);
        row.end = await read();
        if (!holds(row.end, look, before) || row.start.hash !== row.end.hash) fail('clock or weather drifted during take');
        if (take && row.result?.ok !== true) fail('take must confirm its own result with { ok: true }');
        row.ok = true;
      }
    } catch (e) {
      report.stopped = reason(e);
    } finally {
      try {
        if (touched.clock || touched.weather) report.restore = await restore(report.before, touched);
      } finally { if (running === owner) running = undefined; }
    }
    if (report.stopped === undefined && report.restore.state === 'verified') {
      report.state = 'verified';
      if (!take) sideBySide(report);
      if (targetLuma !== undefined) {
        for (const { look, frame } of report.takes) {
          const error = Math.abs(frame.tones.median - targetLuma);
          if (!report.nearest || error < report.nearest.error)
            report.nearest = { look, image: frame.image, median: frame.tones.median, error };
        }
      }
    }
    const { takes, ...summary } = report;
    return { ...summary, takes };
  }
  return { into: { game: { lightPlan, lightStudy } } };
}

export const checks = [{
  name: 'lighting: check two looks then restore, including after a failed take', in: ['sim'], changes: true,
  code: `
    const plan = game.lightPlan(['dawn', 'neon-rain']);
    const first = await game.lightStudy(plan, { take: async look => ({ ok: (await game.weather()).name.endsWith(look.weather) }) });
    const negative = await game.lightStudy({ time: '00:00' }, { take: async () => { throw Error('missed'); } });
    return first.state === 'verified' && first.takes.length === 2 && first.restore.hash === first.before.hash &&
      negative.state === 'partial' && /missed/.test(negative.stopped) && negative.restore.state === 'verified';`,
}];
