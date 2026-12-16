// Cost the collection separately from the answer. Neither method sends a game request.
// Installed after observations.mjs so that preview can reuse its bounded worker cache.
import { routeCost } from './scout.mjs';

const tags = ['observations', 'cost', 'budget', 'sampling', 'survey', 'scout', 'continuity'];
export const api = [{
  name: 'observations.budget', tags,
  sig: 'observations.budget({surveys = 0, scout?, watch?, maxRequests = 325})',
  returns: '{ state: "fits" | "blocked", executed: false, requested, blockers, alternatives, limits }',
  required: ['state','executed','requested','blockers','alternatives','limits'],
  summary: 'Offline. Count sequential addon requests for world.survey reads, scout.scan grid {side,stepM,from,to,rayBudget} and continuity.watch {samples,everyMs}. Detect impossible ray budgets BEFORE probing. Alternatives keep the same XY footprint and marks; fewer columns mean wider gaps. Does not execute, enforce limits, or promise a path. Fixed handles and centre; allow extra for connection, identity and setup. See observations.preview for output size.',
  example: 'return observations.budget({surveys:1, scout:{side:7, from:[0,0], to:[6,6]}, watch:{samples:12}, maxRequests:120})',
}, {
  name: 'observations.preview', tags: [...tags,'large result','snapshot','truncate','projection'],
  sig: 'await observations.preview(snapshot, {keep = [], prefer = [], maxChars = 2400})',
  returns: '{ state: "projection" | "blocked", blockedBy?, snapshot, pages, records, omitted, missing, worldComplete: null }',
  required: ['state','snapshot','pages','records','omitted','missing','worldComplete'],
  summary: 'Offline. Select exact fields within a character cap from observations.open, without sampling again. Pass ordered arrays of paths: keep is mandatory (coverage, gaps, caveats); prefer takes what fits. Empty path [] means the entire value. If any keep field is missing or too big no details are returned. omitted and missing index keep then prefer from zero. Read record.value or parse record.json. Return alone. Same-worker snapshot can be queried again or paged. See docs/observation-budget.md.',
  example: 'const p = await observations.open(await world.survey()); return await observations.preview(p.snapshot,{keep:[["source"],["coverage"],["note"]],prefer:[["nearby",0],["links"]]})',
}];

export function install({ globals, GtaError }) {
  const fail = why => { throw new GtaError('observations: ' + why); };
  function options(o, keys) {
    if (!o || typeof o !== 'object' || Array.isArray(o) || (Object.getPrototypeOf(o) && Object.getPrototypeOf(Object.getPrototypeOf(o))) ||
        Object.keys(o).some(k => !keys.includes(k)))
      fail('expected options with ' + keys.join(', '));
    return o;
  }
  function count(n, lo, hi, label) {
    if (!Number.isInteger(n) || n < lo || n > hi) fail(label + ' must be an integer in ' + lo + '..' + hi);
    return n;
  }

  function budget(opts) {
    const { surveys = 0, scout, watch, maxRequests = 325 } = options(opts, ['surveys','scout','watch','maxRequests']);
    count(surveys, 0, 12, 'surveys');
    count(maxRequests, 0, 10000, 'maxRequests');
    if (!surveys && scout === undefined && watch === undefined) fail('specify surveys, scout or watch');
    const { samples = watch === undefined ? 0 : 12, everyMs = 200 } =
      watch === undefined ? {} : options(watch, ['samples','everyMs']);
    if (watch !== undefined) count(samples, 2, 120, 'samples');
    count(everyMs, 50, 2000, 'everyMs');
    const sleepMs = Math.max(0, samples-1) * everyMs;
    const { side = scout === undefined ? 0 : 5, stepM = 1, to, from, rayBudget } =
      scout === undefined ? {} : options(scout, ['side','stepM','from','to','rayBudget']);
    if (scout !== undefined && ![3,5,7].includes(side)) fail('side must be 3, 5 or 7');
    // Keep all suggested spacings representable by run's three-decimal display.
    if (!Number.isFinite(stepM) || stepM < 0.25 || stepM > 3 || Number(stepM.toFixed(3)) !== stepM)
      fail('stepM must be 0.25..3 metres in whole millimetres');
    const start = from === undefined ? [side>>1,side>>1] : from;
    if (to !== undefined) {
      for (const cell of [start,to]) {
        if (!Array.isArray(cell) || cell.length !== 2) fail('use [column,row] endpoints');
        for (const i of cell) count(i, 0, side-1, 'cell index');
      }
      if (start[0] === to[0] && start[1] === to[1]) fail('use distinct endpoints');
      if (rayBudget !== undefined) count(rayBudget, 9, 144, 'rayBudget');
    } else if (from !== undefined || rayBudget !== undefined) fail('give to for route options');

    // With four-neighbour steps a successful path cannot be shorter than
    // Manhattan distance. Every accepted edge requires 3 lanes × 3 rays.
    const candidates = [];
    for (const width of [side, ...[5,3].filter(n => n < side)]) {
      const columns = width*width;
      const fixed = surveys + columns + samples;
      const stepMm = width ? Math.round(stepM*1000)*(side-1)/(width-1) : 0;
      if (!Number.isInteger(stepMm) || stepMm > 3000) continue;
      const grid = width ? { side:width, stepM:stepMm/1000 } : null;
      let minRays = 0, cap = 0;
      if (to !== undefined) {
        const remap = cell => cell.map(i => i*(width-1)/(side-1));
        grid.from = remap(start);
        grid.to = remap(to);
        if (![...grid.from,...grid.to].every(Number.isInteger)) continue;
        const cost = routeCost(grid.from,grid.to);
        minRays = cost.minRays;
        cap = width === side ? rayBudget ?? cost.defaultRayBudget : minRays;
      }
      const make = rays => ({
        scout: to !== undefined ? { ...grid, rayBudget:rays } : grid,
        columns, minRays, minRequestsForFullSample:fixed+minRays, requestCeiling:fixed+rays,
      });
      candidates.push(make(cap));
      if (width === side && cap !== minRays) candidates.push(make(minRays));
    }
    const [requested, ...choices] = candidates;
    const blockers = [];
    if (requested.minRays > (requested.scout?.rayBudget ?? 0)) blockers.push('insufficient-route-rays');
    if (requested.requestCeiling > maxRequests) blockers.push('request-ceiling');
    const alternatives = choices.filter(c => c.requestCeiling <= maxRequests);
    return {
      state:blockers.length ? 'blocked' : 'fits', executed:false, surveys, watchBatches:samples, sleepMs,
      maxRequests, requested, blockers, alternatives,
      limits:[
        'Sequential addon operations only. Excludes connection, player refresh, lookups, retries, probe internals and display. No enforcement.',
        'Minimum assumes a complete take and shortest open path. Failures can cost less. Minimum rays leave no spare for detours. Coarser grids can miss obstacles.',
        'Keep the same centre and other settings. Check coverage, route.state and gaps; no visibility or motion proof.',
        sleepMs >= 60000 ? 'Raise run timeout_s: planned sleeps alone reach the default 60s.' : 'Allow for latency beyond planned sleeps.',
      ],
    };
  }

  async function preview(snapshot, opts) {
    const { keep = [], prefer = [], maxChars = 2400 } = options(opts, ['keep','prefer','maxChars']);
    count(maxChars, 768, 13000, 'maxChars');
    if (!Array.isArray(keep) || !Array.isArray(prefer)) fail('use arrays of paths');
    count(keep.length+prefer.length, 1, 24, 'path count');
    const requiredCount = keep.length;
    const paths = [...keep,...prefer].map(path => {
      if (!Array.isArray(path) || path.length > 32) fail('pass paths up to 32 keys deep');
      return Array.from(path, k => {
        if (typeof k === 'string' && k.length <= 256 || Number.isSafeInteger(k) && k >= 0) return k;
        fail('use string keys or nonnegative array indices');
      });
    });
    const data = globals.observations.read(snapshot);
    const { pages, inputBytes, sha256, openedAt } = globals.observations.page(snapshot);
    const result = {
      state:'projection', snapshot, pages, inputBytes, sha256, openedAt, worldComplete:null,
      records:[], omitted:[], missing:[],
    };
    const pending = [];
    paths.forEach((path, i) => {
      let value = data;
      for (const k of path) {
        if (value === null || typeof value !== 'object' || Array.isArray(value) !== (typeof k === 'number') || !Object.hasOwn(value,k)) {
          result.missing.push(i);
          return;
        }
        value = value[k];
      }
      result.omitted.push(i);
      pending.push({ path, value, i });
    });
    // Match the exact depth at which run serialises records[].value. For a
    // lossy display use JSON text like observations.page, or omit the field.
    const { ser } = await import('../engine.mjs');
    for (const { path, value, i } of pending) {
      const json = JSON.stringify(value);
      if (json.length > maxChars) continue;
      const exact = JSON.stringify(ser(value,3)) === json;
      if (!exact && json.length > 6000) continue;
      const record = exact ? { path, value } : { path, json };
      const next = { ...result, records:[...result.records,record], omitted:result.omitted.filter(n => n !== i) };
      // A conservative upper bound: server formatting also compacts short vectors.
      if (JSON.stringify(next,null,1).length <= maxChars) Object.assign(result,next);
    }
    const blockedBy = Math.min(...result.missing,...result.omitted);
    if (blockedBy < requiredCount) {
      result.blockedBy = { index:blockedBy, why:result.missing.includes(blockedBy) ? 'missing' : 'does-not-fit' };
      result.state = 'blocked';
      result.records = [];
      result.omitted = pending.map(p => p.i);
    }
    return result;
  }

  return { into:{ observations:{ budget, preview } } };
}

export const checks = [{
  name:'budget and project a saved observation without changing the route or claiming world coverage',
  code:'const b=observations.budget({scout:{side:7,from:[0,0],to:[6,6],rayBudget:90}}); const p=await observations.open(b); const r=await observations.preview(p.snapshot,{keep:[["requested","minRays"]]}); return b.state==="blocked" && r.records[0].value===108 && r.worldComplete===null',
}];
