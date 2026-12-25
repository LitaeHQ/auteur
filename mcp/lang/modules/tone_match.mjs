// Reanalyse saved capture.observe reports, including across scripts. These are supplied data:
// we have neither the original pixels nor a live session. Never turn a score into visual proof.
export const api = [{
  name: 'capture.matchTones', sig: 'capture.matchTones(reference, candidates, tolerances)',
  returns: '{ state: "compared" | "partial", source: "provided", semanticVerdict: null, pick: index | null, reference, candidates: [{ state, reason?, referenceImage?, usedPct, worst? }] }',
  tags: ['visual continuity', 'exposure', 'lighting', 'contrast', 'shadows', 'highlights', 'match shots', 'compare takes', 'offline'],
  summary: 'Offline. Compare one capture.observe reference report to 1–6 candidate reports (array). Require complete overlay-free bursts, same region, dimensions and HDR settings. Choose tolerances: p05, median, p95, span (p95 minus p05) in 1–255 encoded luma steps; nearBlackPct, nearWhitePct in 0.01–100 percentage points. For each burst find ONE reference frame minimizing the worst error over all selected metrics and frames. usedPct is the percent of tolerance used, rounded up; ≤100 is within. worst gives signed drift (candidate minus reference) per metric. pick: zero-based closest within tolerance, first on ties, null if none or ANY comparison inconclusive. Provided summaries only; no colour, identity, pose, fresh-game or aesthetic verdict.',
  example: 'const ref = await capture.observe({frames:2}); /* change view */ const take = await capture.observe({frames:3}); return capture.matchTones(ref, [take], {median:10, span:18, nearWhitePct:1.5})',
}];

const levels = ['p05', 'median', 'p95', 'span'];
const tails = ['nearBlackPct', 'nearWhitePct'];
const int = (x, lo, hi) => Number.isSafeInteger(x) && x >= lo && x <= hi;
const positive = x => Number.isFinite(x) && x > 0;
const same = (a, b) => a.every((v, i) => v === b[i]);

function validTones(t, w, h) {
  if (!Array.isArray(t?.regionPx) || t.regionPx.length !== 4) return false;
  const [l, u, r, b] = t.regionPx;
  if (!int(l, 0, w - 1) || !int(u, 0, h - 1) || !int(r, l + 1, w) || !int(b, u + 1, h)) return false;
  const { pixels, p05, median, p95, nearBlack, nearWhite } = t;
  if (pixels !== (r - l) * (b - u) || pixels < 16 || !int(nearBlack, 0, pixels) ||
      !int(nearWhite, 0, pixels - nearBlack) || !int(p05, 0, 255) || !int(median, p05, 255) || !int(p95, median, 255)) return false;
  // A near-black count covering the fifth percentile cannot coexist with a bright p05.
  return [[5, p05], [50, median], [95, p95]].every(([p, value]) => {
    const rank = Math.ceil(p * pixels / 100);
    return (value <= 8) === (rank <= nearBlack) && (value >= 247) === (rank > pixels - nearWhite);
  });
}

// Keep only bounded numeric data, never caller notes, filenames or pixels. Different views are
// intentional; image numbers are local to the script, not global frame identifiers.
function inspect(report) {
  if (report?.via !== 'helper' || report.state !== 'captured' || report.stopped ||
      !int(report.requested, 1, 4) || report.attached !== report.requested ||
      !Array.isArray(report.frames) || report.frames.length !== report.requested)
    return { reason: 'need-complete-observation' };
  const maxAge = report.settings?.maxAgeMs;
  if (!int(maxAge, 1, 2000)) return { reason: 'missing-freshness-window' };
  const frames = [];
  let format;
  for (const [i, f] of report.frames.entries()) {
    const reject = reason => ({ reason, frame: i });
    const prev = report.frames[i - 1];
    if (f?.fresh !== true || f.repeated === true || !Array.isArray(f.issues) || f.issues.length || f.delta?.skipped ||
        !positive(f.clockMs) || !int(f.index, 1, Number.MAX_SAFE_INTEGER) || !int(f.image, 1, 12) ||
        (prev && (f.clockMs <= prev.clockMs || f.index <= prev.index || f.image <= prev.image)))
      return reject('unreliable-frame');
    const lag = f.receivedMs - f.clockMs;
    if (!Number.isFinite(f.requestedMs) || !Number.isFinite(f.receivedMs) || !Number.isFinite(f.ageMs) ||
        f.clockMs <= f.requestedMs || f.clockMs - f.requestedMs > maxAge || lag < -0.1 || lag > maxAge ||
        f.ageMs < 0 || f.ageMs > maxAge || f.ageMs > lag + 0.2 || (prev && f.requestedMs < prev.receivedMs))
      return reject('unreliable-clock');
    if (f.overlay?.included !== false || f.overlay.requested !== false) return reject('need-overlay-off');
    const { width, height, sourceWidth, sourceHeight, hdr, tones: t } = f;
    if (f.window?.exists !== true || f.window.minimized !== false || f.window.cloaked !== false ||
        f.window.visible !== true || f.window.width !== sourceWidth || f.window.height !== sourceHeight ||
        f.crop !== 'client' || !int(width, 1, 960) || !int(height, 1, 720) ||
        !int(sourceWidth, width, Number.MAX_SAFE_INTEGER) || !int(sourceHeight, height, Number.MAX_SAFE_INTEGER))
      return reject('uncertain-size-or-crop');
    if (typeof hdr?.display !== 'boolean' || typeof hdr.toneMapped !== 'boolean' ||
        ((hdr.display || hdr.toneMapped) && !positive(hdr.sdrWhiteNits)) || (hdr.toneMapped && !positive(hdr.mappedToNits ?? hdr.peakNits)))
      return reject('unknown-hdr');
    if (!validTones(t, width, height)) return reject('need-consistent-tones-at-least-16-pixels');
    const key = [width, height, sourceWidth, sourceHeight, ...t.regionPx, hdr.display, hdr.toneMapped, hdr.sdrWhiteNits, hdr.mappedToNits ?? hdr.peakNits];
    if (format && !same(format, key)) return reject('region-size-or-hdr-changed');
    format = key;
    frames.push({ image: f.image, clockMs: f.clockMs, p05: t.p05, median: t.median, p95: t.p95,
      span: t.p95 - t.p05, nearBlackPct: t.nearBlack, nearWhitePct: t.nearWhite });
  }
  return { frames, format, pixels: report.frames[0].tones.pixels };
}

// Compare percentages as integer pixel counts against hundredths of a percentage point.
// Do not compare rounded MCP numbers or subtract separately rounded fractions.
function compare(ref, take, tolerances, pixels) {
  const worst = {};
  let ratio = 0;
  for (const [key, tolerance] of Object.entries(tolerances)) {
    const tail = tails.includes(key);
    const frame = take.frames.reduce((a, b) => Math.abs(b[key] - ref[key]) > Math.abs(a[key] - ref[key]) ? b : a);
    const diff = frame[key] - ref[key];
    const num = Math.abs(diff) * (tail ? 10000 : 1);
    const den = tail ? Math.round(tolerance * 100) * pixels : tolerance;
    ratio = Math.max(ratio, num / den);
    const units = n => tail ? 100 * n / pixels : n;
    worst[key] = { image: frame.image, target: units(ref[key]), value: units(frame[key]),
      drift: units(diff), usedPct: Math.ceil(100 * num / den) };
  }
  return { ratio, state: ratio <= 1 ? 'within' : 'outside', referenceImage: ref.image,
    usedPct: Math.max(...Object.values(worst).map(w => w.usedPct)), worst };
}

export function install({ GtaError }) {
  const fail = why => { throw new GtaError('capture.matchTones: ' + why); };
  function matchTones(reference, candidates, tolerances) {
    if (!Array.isArray(candidates) || !int(candidates.length, 1, 6)) fail('supply 1–6 candidate reports');
    if (!tolerances || typeof tolerances !== 'object' || Array.isArray(tolerances) || !Object.keys(tolerances).length)
      fail('choose one or more tolerances');
    const limits = {};
    for (const [key, v] of Object.entries(tolerances)) {
      if (levels.includes(key)) {
        if (!int(v, 1, 255)) fail(key + ' must be 1–255 integer luma steps');
      } else if (tails.includes(key)) {
        if (!positive(v) || v > 100 || Math.round(v * 100) / 100 !== v) fail(key + ' must be 0.01–100 percentage points, at most two decimals');
      } else fail('unknown tolerance; choose ' + [...levels, ...tails].join(', '));
      limits[key] = v;
    }
    const ref = inspect(reference), takes = Array.from(candidates, inspect);
    const report = { state: 'partial', source: 'provided', semanticVerdict: null, pick: null, tolerances: limits,
      reference: ref.reason ? ref : { images: ref.frames.map(f => f.image), regionPx: ref.format.slice(4, 8), pixels: ref.pixels },
      note: 'Supplied regional luma summaries only. Check the original pictures for alignment, colour and subject.' };
    let best = Infinity;
    report.candidates = takes.map((take, index) => {
      const unknown = reason => ({ state: 'inconclusive', usedPct: null, reason });
      if (ref.reason) return unknown('unsupported-reference');
      if (take.reason) return { ...unknown(take.reason), frame: take.frame ?? null };
      if (!same(ref.format, take.format)) return unknown('region-size-or-hdr-mismatch');
      if (take.frames.some(f => ref.frames.some(r => r.clockMs === f.clockMs))) return unknown('reference-frame-reused');
      // One actual reference frame per take. Never synthesize a target by borrowing
      // e.g. shadows from one exposure and highlights from another.
      const options = ref.frames.map(r => compare(r, take, limits, ref.pixels));
      const { ratio, ...row } = options.reduce((a, b) => b.ratio < a.ratio ? b : a);
      if (ratio <= 1 && ratio < best) { best = ratio; report.pick = index; }
      return row;
    });
    if (report.candidates.some(c => c.state === 'inconclusive')) report.pick = null;
    else report.state = 'compared';
    return report;
  }
  return { into: { capture: { matchTones } } };
}

export const checks = [{
  name: 'a missing tone reference cannot select a take',
  code: 'const r = capture.matchTones(null, [null], {median:10}); return r.state === "partial" && r.pick === null && r.semanticVerdict === null',
}];
