// Plan a part without streaming a model. Installed after prefab.mjs, before wrapping the globals.
export const api = [{
  name: 'prefab.parts',
  sig: 'await prefab.parts({ size: list, query?, min?: list, max?: list, material?: name, kind = "object", near?, within = 250, orient = "upright", scale = [0.001,1.99], tolerance = 0.1, exclude = [], limit = 5 })',
  returns: '{ state: "estimated" | "no-match" | "unavailable", matches: [{ part: { model, rot, scale }, originalM, sizeM, deltaM, errorPct, evidence, placement? }], closest?, scanned, matched, rejected, gaps, visualConfirmed: null }',
  tags: ['find parts', 'fit', 'scale', 'size', 'box', 'assembly', 'model', 'glass', 'building', 'windows', 'wall', 'shell', 'material', 'offline', 'prop'],
  required: ['state', 'matches', 'rejected', 'gaps'],
  summary: 'Find prefab.build parts by scaled dimensions and material in the local catalog. No game calls. size: target [width X, length Y, height Z] metres in the parent frame; null skips an axis. min/max: hard bounds in the same form. Ranks by worst relative error after one uniform scale (scale: up to 1.99 unless you give a range, at most 20; 2 to 5 are proven in the game, 10 and 20 were tried once); tolerance: 0.1 allows 10% per requested axis. orient: fixed, upright (also 90° yaw), or any (all six axis orders). material: glass (reflection slot, not just a name), emissive or light. kind: building searches map pieces instead of props; near: [x,y,z] requires a recorded placement within the given horizontal metres, not proof it will stream. Pass a match’s .part to prefab.build, measure it and inspect a picture. Pass rejected model names in exclude to try alternatives. closest misses tolerance and is not a match.',
  example: 'return await prefab.parts({ query: "wall", size: [2, null, 1], max: [null, 0.2, null], material: "glass" })',
}];

// Extents of a box after rotating it in prefab's order 2 (roll, pitch, yaw). Turning
// the same face backwards doesn't change its size; this is not a facing solver.
const TURNS = [
  [[0, 0, 0],   [0, 1, 2]], [[0, 0, 90],  [1, 0, 2]],
  [[90, 0, 0],  [0, 2, 1]], [[0, 90, 0],  [2, 1, 0]],
  [[90, 0, 90], [2, 0, 1]], [[0, 90, 90], [1, 2, 0]],
];
const MATERIAL = { glass: 'glassShaders', emissive: 'emissiveShaders', light: 'lightSources' };
const marker = (r, key) => Number.isInteger(r[MATERIAL[key]]) && r[MATERIAL[key]] > 0;
const FIELDS = ['size', 'query', 'min', 'max', 'material', 'kind', 'near', 'within', 'orient', 'scale', 'tolerance', 'exclude', 'limit'];
const empty = [null, null, null];
const EPS = 1e-9;

function options(spec, GtaError) {
  function fail(reason) { throw new GtaError('prefab.parts: ' + reason); }
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) fail('give { size: [width, length, height], ... }.');
  for (const key of Object.keys(spec)) if (!FIELDS.includes(key)) fail('unknown field ' + key + '; use ' + FIELDS.join(', '));
  const { size, min = empty, max = empty, query, kind = 'object', near, within = 250, material,
    // The default ends under 2 so that a search nobody gave a range goes on finding what it found; the game itself draws more.
    scale = [0.001, 1.99], tolerance = 0.1, orient = 'upright', exclude = [], limit = 5 } = spec;
  for (const [k, v] of Object.entries({ size, min, max }))
    if (!Array.isArray(v) || v.length !== 3 || [...v].some(n => n !== null && !(Number.isFinite(n) && n >= 0.001 && n <= 10000)))
      fail(k + ': use three metres (0.001..10000) or null to leave an axis open.');
  if (size.every(n => n === null)) fail('size: specify at least one target dimension.');
  if (min.some((n, i) => n !== null && max[i] !== null && n > max[i])) fail('min exceeds max on the same axis.');
  if (query !== undefined && (typeof query !== 'string' || !/[\p{L}\d]/u.test(query) || query.length > 200)) fail('query: use search words (at most 200 characters).');
  if (!['object', 'building'].includes(kind)) fail('kind is "object" or "building".');
  if (near !== undefined && (kind !== 'building' || !Array.isArray(near) || ![2, 3].includes(near.length) || ![...near].every(Number.isFinite)))
    fail('near: use [x,y] or [x,y,z] with kind: "building".');
  if ((spec.within !== undefined && near === undefined) || !Number.isInteger(within) || within <= 0 || within > 1000)
    fail('within requires near and a whole number of metres (1..1000).');
  if (material !== undefined && (typeof material !== 'string' || !Object.hasOwn(MATERIAL, material))) fail('material is "glass", "emissive" or "light".');
  if (!Array.isArray(scale) || scale.length !== 2 || [...scale].some(n => !Number.isFinite(n) || n < 0.001 || n > 20) ||
      Math.ceil(scale[0] * 1000 - EPS) > Math.floor(scale[1] * 1000 + EPS))
    fail('scale: give [low, high] containing a step of 0.001, above zero and at most 20.');
  if (!Number.isFinite(tolerance) || tolerance < 0 || tolerance > 1) fail('tolerance: 0..1, e.g. 0.1 for 10%.');
  if (!['fixed', 'upright', 'any'].includes(orient)) fail('orient: fixed, upright or any.');
  if (!Array.isArray(exclude) || exclude.length > 256 || [...exclude].some(n => typeof n !== 'string' || !n.trim())) fail('exclude: up to 256 model names.');
  if (!Number.isInteger(limit) || limit < 1 || limit > 12) fail('limit: 1..12.');
  return { size, min, max, query, kind, near, within, material, scale, tolerance, limit,
    turns: TURNS.slice(0, { fixed: 1, upright: 2, any: 6 }[orient]), skip: new Set(exclude.map(n => n.trim().toLowerCase())) };
}

// A single scale must satisfy every dimension. For a fixed turn, relative error
// is max(1 - s*smallestRatio, s*largestRatio - 1). The minimum is their crossing,
// clamped to the feasible interval. Engine.run serializes numbers to 3 decimals:
// test both neighbouring ticks *inside* the interval so .part can be copied safely.
function fit(original, [rot, order], { size, min, max, scale }) {
  const box = order.map(i => original[i]);
  let [low, high] = scale, a = Infinity, b = 0;
  for (let i = 0; i < 3; i++) {
    if (min[i] !== null) low = Math.max(low, min[i] / box[i]);
    if (max[i] !== null) high = Math.min(high, max[i] / box[i]);
    if (size[i] === null) continue;
    const ratio = box[i] / size[i];
    a = Math.min(a, ratio);
    b = Math.max(b, ratio);
  }
  const lo = Math.ceil(low * 1000 - EPS), hi = Math.floor(high * 1000 + EPS);
  if (lo > hi) return null;
  const ideal = Math.min(hi, Math.max(lo, 2000 / (a + b)));
  const left = Math.floor(ideal) / 1000, right = Math.ceil(ideal) / 1000;
  const error = s => Math.max(0, 1 - s * a, s * b - 1);
  const s = error(left) <= error(right) ? left : right;
  return { rot, scale: s, error: error(s), box };
}

const rank = (a, b) => a.error - b.error || (a.placement?.distanceM ?? 0) - (b.placement?.distanceM ?? 0) ||
  Math.abs(Math.log(a.scale)) - Math.abs(Math.log(b.scale)) || Number(b.exact) - Number(a.exact) || a.model.localeCompare(b.model);

function describe(candidate, size, missed = false) {
  const { model, rot, scale, original, error, box, record, placement } = candidate;
  const sizeM = box.map(n => n * scale);
  const evidence = { glassShaders: record.glassShaders ?? null, emissiveShaders: record.emissiveShaders ?? null,
    lightSources: record.lightSources ?? null, glassBy: record.glassBy ?? null };
  return {
    ...(missed ? { model, rot: [...rot], scale, reason: 'outside tolerance' } : { part: { model, rot: [...rot], scale } }),
    originalM: original, sizeM, deltaM: sizeM.map((n, i) => size[i] === null ? null : n - size[i]),
    errorPct: error * 100, evidence, ...(placement ? { placement } : {}), ...(record.area ? { area: record.area } : {}),
  };
}

export function install({ know, E, GtaError }) {
  async function parts(spec) {
    const o = options(spec, GtaError);
    const K = await know();
    const gaps = [];
    const rejected = { excluded: 0, dimensions: 0, material: 0, nameOnlyGlass: 0, placement: 0, bounds: 0, tolerance: 0 };
    const result = { state: 'unavailable', matches: [], scanned: 0, matched: 0, rejected, gaps, visualConfirmed: null };
    const unavailable = reason => { gaps.push(reason); return result; };
    if (!K || !K.kindNames().includes(o.kind))
      return unavailable('No ' + o.kind + ' catalog. Build local facts (node mcp/knowledge/build.mjs ' + (o.kind === 'building' ? '--assets' : '--all') + ').');
    gaps.push(...E.evidence().warnings);
    const rows = K.all(o.kind, { query: o.query });
    result.scanned = rows.length;
    if (o.material && rows.length && !rows.some(r => r.shaderCount != null || marker(r, o.material)))
      return unavailable('No material evidence for these records. Check local assets (node mcp/knowledge/build.mjs --assets) or broaden the query.');
    // The position on a building record is one representative instance. Use the
    // spatial index instead: a different instance may be right beside the set.
    const nearby = new Map();
    if (o.near && rows.length) {
      if (!K.kindNames().includes('placement')) return unavailable('No placement index. Build local assets (node mcp/knowledge/build.mjs --assets).');
      try {
        // limit: 0 asks for all within the bounded radius, not just the first 200.
        const placed = K.all('placement', { models: rows.map(r => r.model), near: o.near, within: o.within, limit: 0 });
        for (const p of placed) {
          const key = p.model.toLowerCase();
          if (!nearby.has(key)) nearby.set(key, { pos: [...p.pos], distanceM: p.distanceM });
        }
      } catch (e) { return unavailable('Cannot read placement index: ' + String(e.message).slice(0, 160)); }
    }
    const shortlist = [], query = o.query?.trim().toLowerCase();
    let closest;
    for (const record of rows) {
      const model = record.model;
      const original = [record.widthM, record.lengthM, record.heightM];
      if (typeof model !== 'string' || !model.trim() || !original.every(n => Number.isFinite(n) && n > 0 && n <= 10000)) { rejected.dimensions++; continue; }
      const key = model.toLowerCase();
      if (o.skip.has(key)) { rejected.excluded++; continue; }
      if (o.material && !marker(record, o.material)) {
        if (o.material === 'glass' && record.glassBy === 'name only') rejected.nameOnlyGlass++;
        else rejected.material++;
        continue;
      }
      const placement = nearby.get(key);
      if (o.near && !placement) { rejected.placement++; continue; }
      let best;
      for (const turn of o.turns) {
        const f = fit(original, turn, o);
        if (!f) continue;
        const candidate = { ...f, original, record, model, placement, exact: key === query };
        if (!best || rank(candidate, best) < 0) best = candidate;
      }
      if (!best) { rejected.bounds++; continue; }
      if (best.error > o.tolerance + 1e-12) {
        rejected.tolerance++;
        if (!closest || rank(best, closest) < 0) closest = best;
        continue;
      }
      result.matched++;
      shortlist.push(best);
      shortlist.sort(rank);
      if (shortlist.length > o.limit) shortlist.pop();
    }
    result.matches = shortlist.map(c => describe(c, o.size));
    result.state = result.matched ? 'estimated' : 'no-match';
    if (!rows.length) gaps.push('No catalog rows for these words. Try fewer words.');
    if (rejected.dimensions) gaps.push('Missing or unusable model dimensions were skipped.');
    if (rejected.nameOnlyGlass) gaps.push('Names alone are not glass shader evidence.');
    if (!result.matched) {
      if (closest) result.closest = describe(closest, o.size, true);
      if (rejected.bounds) gaps.push('No allowed scale and turn obey all hard bounds for those models; check min/max or orient.');
      if (rejected.placement) gaps.push('No recorded placement inside the radius for those models.');
      if (rejected.material) gaps.push('No requested material marker on those records; missing data is not proof of absence.');
      if (closest) gaps.push('Compare closest.deltaM with your target before changing tolerance.');
    } else {
      gaps.push('Catalog estimates only. Inspect the built part and a picture; model boxes do not prove shape or visibility.');
      if (o.material === 'glass') gaps.push('Reflection slots suggest glass, not a confirmed window or recolourable surface.');
      if (o.kind === 'building') gaps.push('Map pieces may fail to spawn outside their streamed area. A recorded placement does not prove availability.');
    }
    return result;
  }
  return { into: { prefab: { parts } } };
}

export const checks = [{
  name: 'prefab.parts: rank an indexed prop at its native size, reject it on retry',
  code: `const models = await facts.query("object", { where: r => r.widthM > 0 && r.lengthM > 0 && r.heightM > 0, limit: 1 });
    const m = models[0]; if (!m) return false;
    const opts = { query: m.model, size: [m.widthM, m.lengthM, m.heightM], scale: [1, 1], tolerance: 0 };
    const r = await prefab.parts(opts), retry = await prefab.parts({ ...opts, exclude: [m.model] });
    const fit = r.matches.find(c => c.part.model === m.model);
    log({ model: m.model, size: opts.size, scale: fit?.part.scale, errorPct: fit?.errorPct, excluded: retry.rejected.excluded });
    return r.state === "estimated" && fit?.errorPct === 0
      && !retry.matches.some(c => c.part.model === m.model) && retry.rejected.excluded > 0;`,
}];
