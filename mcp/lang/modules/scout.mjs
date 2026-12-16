// Read-only location scouting. The floor graph is a hypothesis; even a
// complete set of ray samples is not a swept volume or a navmesh query.
const tags = ['scout', 'floor', 'location', 'staging', 'stage', 'dolly', 'walk', 'path', 'clearance', 'grid'];
const returns = '{ source, origin, stepM, heights, patches, coverage, route, limits }';
const required = ['source', 'origin', 'stepM', 'heights', 'patches', 'coverage', 'limits'];
const indices = 'from and to are zero-based [column,row] in the grid, +X across and +Y down. Omit to for patches only; from defaults to the middle. ';
export const api = [{
  name: 'scout.plan', tags, returns, required,
  sig: 'scout.plan(heights, { origin = [0,0], stepM = 1, maxStepM = 0.25, from, to } = {})',
  summary: 'Offline. Rank staging patches and find a candidate floor path on supplied rows of world Z metres (null excludes a sample). origin is world XY of [0,0]. ' + indices +
    'Four neighbours, no corner cutting. No collision, headroom, movement or sight tests. Use scout.scan for fresh probes.',
  example: 'return scout.plan([[1,1,1],[1,null,1],[1,1,1]], { from:[0,1], to:[2,1] })',
}, {
  name: 'scout.scan', tags: [...tags, 'surface', 'interior', 'roof', 'obstacle', 'reroute'], returns, required,
  sig: 'scout.scan(center, { side = 5, stepM = 1, maxStepM = 0.25, from, to, heightM = 1.9, radiusM = 0.3, rayBudget, ignore } = {})',
  summary: 'Read-only around a loaded [x,y,z] in world metres. Sample a 3, 5 or 7 wide square of floor stacks near Z; rank nearly level staging patches. ' + indices +
    'With to, probe three lanes for midpoint floor support and obstacles along shortlisted paths, detouring on a hit or inconclusive evidence. ignore skips one entity on horizontal rays. rayBudget 9–144 defaults to max(90, route.minRays): nine per grid step before detours. Check route.state, route.retry on incomplete and coverage. Sequential samples, not a walkability or visibility verdict. No visit, load or movement. See docs/scout.md.',
  example: 'return await scout.scan(await me.pos(), { to:[4,2], ignore:me })',
}];

const raysPerEdge = 9; // Three lanes, each with two horizontal rays and one support ray.
const maxRayBudget = 144;

// Shared with the offline budget advisor. Validated endpoints only.
// Four-neighbour distance is a lower bound, never a promise of a path.
export function routeCost(from, to) {
  if (to === undefined) return { minRays: 0, defaultRayBudget: 0 };
  const minRays = raysPerEdge * (Math.abs(to[0] - from[0]) + Math.abs(to[1] - from[1]));
  return { minRays, defaultRayBudget: Math.max(90, minRays) };
}

const directions = [[1,0],[0,1],[-1,0],[0,-1]];
const finite = n => Number.isFinite(n) && Math.abs(n) <= 100000;
const vector = (a, n) => Array.isArray(a) && a.length === n && Array.from(a).every(finite);
const equal = (a, b) => a[0] === b[0] && a[1] === b[1];
const close = (a, b, delta) => Math.abs(a - b) <= delta + 1e-8;
const level = normal => vector(normal, 3) && Math.abs(Math.hypot(...normal) - 1) < 0.02 && normal[2] >= Math.cos(Math.PI / 6);
const key = (a, b) => a.join(',') + '>' + b.join(',');

// Rank by the widest centred square of adjacent samples, then least
// relief, then proximity. Span is between sample centres, never area.
function patches(grid) {
  const { heights, width, height, point, stepM, maxStepM } = grid;
  const ranked = [];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (heights[y][x] === null) continue;
    let radius = 0, relief = 0;
    for (let r = 1; x >= r && y >= r && x+r < width && y+r < height; r++) {
      const square = heights.slice(y-r, y+r+1).flatMap(row => row.slice(x-r, x+r+1));
      if (square.includes(null)) break;
      const diff = Math.max(...square) - Math.min(...square);
      if (diff > maxStepM + 1e-8) break;
      radius = r;
      relief = diff;
    }
    const distance = Math.hypot(x-(width-1)/2, y-(height-1)/2);
    ranked.push({ cell: [x,y], at: point([x,y]), spanM: radius*2*stepM, samples: (2*radius+1)**2, reliefM: relief, distance });
  }
  ranked.sort((a,b) => b.samples-a.samples || a.reliefM-b.reliefM || a.distance-b.distance);
  return ranked.slice(0, 5).map(({ distance, ...patch }) => patch);
}

// All steps have the same horizontal cost. Never infer a diagonal passage
// past a corner, or bridge missing columns using the height of a neighbour.
function shortest({ heights, from, to, maxStepM }, excluded) {
  const queue = [from], parent = new Map([[String(from), null]]);
  for (let i = 0; i < queue.length; i++) {
    const cell = queue[i], [x, y] = cell;
    if (equal(cell, to)) {
      const path = [];
      for (let at = cell; at; at = parent.get(String(at))) path.push(at);
      return path.reverse();
    }
    for (const [dx,dy] of directions) {
      const next = [x+dx,y+dy], z = heights[y+dy]?.[x+dx];
      if (!finite(z) || !close(z, heights[y][x], maxStepM) || parent.has(String(next)) || excluded.has(key(cell, next))) continue;
      parent.set(String(next), cell);
      queue.push(next);
    }
  }
  return null;
}

// A standAt is permission to stand somewhere ELSE, not at this column.
// Don't silently skip a bad floor and promote the roof above it.
function floor(stack, z, heightM) {
  if (stack.collisionLoaded !== true) return { unknown: 'collision' };
  if (stack.probe?.capped !== false || stack.state !== 'verified' || stack.warnings?.length) return { unknown: 'incomplete-stack' };
  const layers = stack.layers;
  if (!Array.isArray(layers) || !layers.length || layers.some(l => !finite(l?.z))) return { unknown: 'missing-layer' };
  const [l, next] = [...layers].sort((a,b) => Math.abs(a.z-z) - Math.abs(b.z-z));
  if (!close(l.z, z, 1.5)) return { excluded: 'outside-height-band' };
  if (next && close(Math.abs(next.z-z), Math.abs(l.z-z), 0.05)) return { unknown: 'ambiguous-layer' };
  if (!['ground','roof','interior','level'].includes(l.kind)) return { excluded: 'not-floor' };
  if (l.interior && l.interiorReady !== true) return { unknown: 'interior-not-ready' };
  if (l.standAt || l.standable === false || stack.waterZ > l.z) return { excluded: 'not-standable-here' };
  if (l.standable !== true || !finite(l.headroomM) || l.headroomM < 0 || !vector(l.normal, 3)) return { unknown: 'missing-clearance' };
  if (l.headroomM < heightM) return { excluded: 'low-ceiling' };
  if (!level(l.normal)) return { excluded: 'slope-or-normal' };
  return { z: l.z, kind: l.kind, headroomM: l.headroomM };
}

function result(g, coverage, route, extra = {}) {
  const { origin, heights, stepM, maxStepM } = g;
  return { source: g.live ? 'addon-samples' : 'supplied', origin, stepM, maxStepM, coverage, route,
    patches: patches(g), heights, ...extra, limits: [
      'Patches rank sampled floor heights, not usable area. No traversal, framing or visibility proof.',
      g.live ? 'Sequential, not simultaneous. Even sampled routes can miss gaps, hazards, corners and moving objects.'
        : 'No game reads. Supplied heights do not establish headroom, collision or current support.',
    ] };
}

export function install({ globals, req, GtaError, Entity, handleOf }) {
  const fail = why => { throw new GtaError('scout: ' + why); };
  function limit(name, n, lo, hi, integer = false) {
    if (!finite(n) || n < lo || n > hi || (integer && !Number.isInteger(n)))
      fail(name + ' must be ' + (integer ? 'an integer ' : '') + 'in ' + lo + '..' + hi);
    return n;
  }

  function settings(options, center, rows) {
    const live = center !== undefined;
    const keys = ['from','to','stepM','maxStepM', ...(live ? ['side','heightM','radiusM','rayBudget','ignore'] : ['origin'])];
    if (!options || typeof options !== 'object' || Array.isArray(options)) fail('expected options object');
    for (const k of Object.keys(options)) if (!keys.includes(k)) fail('unknown option ' + k);
    const { stepM = 1, maxStepM = 0.25, side = 5, heightM = 1.9, radiusM = 0.3, rayBudget, ignore } = options;
    limit('stepM', stepM, 0.25, 3);
    limit('maxStepM', maxStepM, 0, 0.4);
    if (live) {
      if (!vector(center, 3)) fail('center must be [x,y,z] in metres');
      if (![3,5,7].includes(side)) fail('side must be 3, 5 or 7');
      limit('heightM', heightM, 1.7, 4);
      limit('radiusM', radiusM, 0.05, 1);
      if (ignore !== undefined && !(ignore instanceof Entity)) fail('ignore must be one entity');
    } else {
      if (!Array.isArray(rows) || !Array.isArray(rows[0])) fail('expected rows of floor heights');
      limit('rows', rows.length, 1, 17);
      limit('columns', rows[0].length, 1, 17, true);
      if (Array.from(rows).some(row => !Array.isArray(row) || row.length !== rows[0].length ||
          Array.from(row).some(z => z !== null && !finite(z)))) fail('use rectangular rows of finite heights or null');
    }
    const width = live ? side : rows[0].length, height = live ? side : rows.length;
    const mid = [Math.floor(width/2), Math.floor(height/2)];
    const { origin = [0,0], from = mid, to } = options;
    if (!vector(origin, 2)) fail('origin must be [x,y] in metres');
    if (to === undefined && (options.from !== undefined || ignore !== undefined || rayBudget !== undefined))
      fail('give to for route options');
    if (to !== undefined) {
      for (const cell of [from, to]) if (!vector(cell, 2) || !cell.every(Number.isInteger) ||
          cell[0] < 0 || cell[1] < 0 || cell[0] >= width || cell[1] >= height)
        fail('from and to must be [column,row] indices inside the grid');
      if (equal(from, to)) fail('from and to must be distinct cells');
    }
    const { minRays, defaultRayBudget } = live ? routeCost(from, to) : {};
    const budget = rayBudget === undefined ? defaultRayBudget : rayBudget;
    if (live && to !== undefined) limit('rayBudget', budget, raysPerEdge, maxRayBudget, true);
    const heights = live ? Array.from({ length: height }, () => Array(width).fill(null)) : rows.map(r => [...r]);
    const xy = live ? mid.map((v,i) => center[i] - v*stepM) : [...origin];
    return { live, heights, width, height, origin: xy, stepM, maxStepM, from: [...from], to: to && [...to],
      point: ([x,y]) => [xy[0]+x*stepM, xy[1]+y*stepM, heights[y][x]], hint: center?.[2], heightM, radiusM, ignore,
      minRays, rayBudget: budget };
  }

  function plan(rows, options = {}) {
    const g = settings(options, undefined, rows);
    const usable = g.heights.flat().filter(finite).length;
    const path = g.to && g.point(g.from)[2] !== null && shortest(g, new Set());
    return result(g, { supplied: g.width*g.height, usable, columnsProbed: 0, rays: 0 },
      !g.to ? null : path ? { state: 'inferred', points: path.map(g.point) } : { state: 'none', reason: 'no-grid-path', points: [] });
  }

  // Test only edges on a shortest remaining path. Cache directional
  // successes within this one scan; remove a suspect edge in both directions.
  async function trace(g, coverage) {
    const excluded = new Set(), sampled = new Set(), rejected = [];
    const ignore = g.ignore && await handleOf(g.ignore);
    const finish = (state, reason, points = []) => ({ state, reason, points, rejectedCount: rejected.length,
      rejected: rejected.slice(0, 6), edgesSampled: sampled.size, minRays: g.minRays, rayBudget: g.rayBudget });
    if ([g.from,g.to].some(cell => g.point(cell)[2] === null)) return finish('none', 'endpoint-unavailable');

    async function edge(a, b) {
      const [x,y,z] = g.point(a), [u,v,w] = g.point(b);
      for (const laneM of [0, -g.radiusM, g.radiusM]) {
        const dx = (a[1]-b[1])*laneM, dy = (b[0]-a[0])*laneM;
        const mx = (x+u)/2+dx, my = (y+v)/2+dy, mz = (z+w)/2;
        for (const lift of [0.35, g.heightM-0.1, null]) {
          const support = lift === null;
          const from = support ? [mx,my,mz+0.55] : [x+dx,y+dy,z+lift];
          const to = support ? [mx,my,mz-0.55] : [u+dx,v+dy,w+lift];
          const flags = support ? 'map,objects' : 'all';
          if (coverage.rays >= g.rayBudget) return { why: 'ray-budget' };
          coverage.rays++;
          const r = await req('world.raycast', { from, to, flags, ...(!support && ignore ? { ignore } : {}) }, { timeout: 10000 });
          if (!r?.ok) fail('world.raycast: ' + (r?.reason || r?.state || 'no answer'));
          const h = r.value;
          const reject = why => ({ why, laneM, lift, ...(vector(h?.pos, 3) ? { hit: h.pos } : {}) });
          if (r.state !== 'verified' || h?.collisionLoaded !== true || typeof h.hit !== 'boolean') return reject('unknown-ray');
          if (!support && h.hit) return reject('obstacle');
          if (support && (!h.hit || !vector(h.pos,3) || !level(h.normal) ||
              !close(h.pos[0],mx,0.03) || !close(h.pos[1],my,0.03) ||
              !close(h.pos[2],z,g.maxStepM) || !close(h.pos[2],w,g.maxStepM))) return reject('support-unconfirmed');
        }
      }
      return null;
    }

    while (true) {
      const path = shortest(g, excluded);
      if (!path) return finish('none', rejected.length ? 'no-sampled-path' : 'no-grid-path');
      let reroute = false;
      for (let i = 1; i < path.length; i++) {
        const a = path[i-1], b = path[i], id = key(a,b);
        if (sampled.has(id)) continue;
        const before = coverage.rays;
        const issue = await edge(a,b);
        if (!issue) { sampled.add(id); continue; }
        if (issue.why === 'ray-budget') {
          // Count whole unsampled edges from their start, not from halfway
          // through the failing edge. Previously cleared directed edges cost
          // nothing on this pass. A fresh scan may see different obstacles.
          let candidateRays = before;
          for (let j = i; j < path.length; j++)
            if (!sampled.has(key(path[j-1],path[j]))) candidateRays += raysPerEdge;
          const retry = { candidateRays, rayBudget: candidateRays <= maxRayBudget ? candidateRays : null,
            note: candidateRays <= maxRayBudget
              ? 'If earlier samples repeat and the remaining edges pass. A fresh scan can differ.'
              : `Candidate exceeds the ${maxRayBudget}-ray cap. Choose closer endpoints and recheck.` };
          return { ...finish('incomplete', issue.why), retry };
        }
        excluded.add(id); excluded.add(key(b,a));
        rejected.push({ from:a, to:b, ...issue });
        reroute = true;
        break;
      }
      if (!reroute) return finish('sampled', 'three-lanes-per-edge', path.map(g.point));
    }
  }

  async function scan(center, options = {}) {
    if (center === undefined) fail('give center [x,y,z] in metres');
    const g = settings(options, center), started = Date.now();
    const coverage = { columnsProbed: 0, usable: 0, excluded: {}, unknown: {}, rays: 0 };
    const columns = [];
    for (let y = 0; y < g.height; y++) for (let x = 0; x < g.width; x++) {
      const pos = g.point([x,y]);
      pos[2] = g.hint;
      const info = floor(await globals.world.surfaces(pos), g.hint, g.heightM);
      coverage.columnsProbed++;
      if (info.z !== undefined) {
        g.heights[y][x] = info.z;
        coverage.usable++;
      } else {
        const counts = info.unknown ? coverage.unknown : coverage.excluded;
        const why = info.unknown || info.excluded;
        counts[why] = (counts[why] || 0) + 1;
      }
      columns.push({ cell:[x,y], ...info });
    }
    const route = g.to ? await trace(g, coverage) : null;
    return result(g, coverage, route, { hintZ: g.hint, radiusM: g.radiusM, heightM: g.heightM,
      elapsedMs: Date.now()-started, columns });
  }
  return { globals: { scout: { plan, scan } } };
}

export const checks = [{
  name: 'supplied floor heights route around a missing sample without claiming clearance',
  code: 'const p = scout.plan([[1,1,1],[1,null,1],[1,1,1]], { from:[0,1], to:[2,1] }); return p.source === "supplied" && p.route.state === "inferred" && p.route.points.length === 5 && !p.coverage.rays',
}, {
  name: 'a small floor scout finds a candidate and accounts for every column',
  code: 'const p = await scout.scan(await me.pos(), { side:3 }); const c = p.coverage; return p.patches.length > 0 && c.usable > 0 && c.columnsProbed === 9 && c.usable + Object.values(c.excluded).concat(Object.values(c.unknown)).reduce((a,b) => a+b, 0) === 9 && p.route === null',
}];
