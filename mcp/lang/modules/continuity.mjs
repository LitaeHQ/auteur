// Read the cast together, independently of any task/timeline that drives it.
// Each pose is observed *somewhere* inside the request's host-clock interval.
// Do not credit transport time as dwell or infer the pose between samples.
import { axesFromRotation, toLocal } from './spatial.mjs';

const tags = ['continuity', 'blocking', 'formation', 'drift', 'dwell', 'motion history', 'pose sequence'];
export const api = [{
  name: 'continuity.watch', sig: 'continuity.watch(roles, { samples = 12, everyMs = 200, maxGapMs = 3 * everyMs } = {})', tags,
  returns: '{ state: "sampled" | "partial", source, sampled, requested, roles, spanMs, gaps, reason?, semanticVerdict: null }',
  required: ['state', 'source', 'sampled', 'requested'],
  summary: 'Read-only. Track 1..6 named entities together in each of 2..120 batches, sleeping 50..2000 ms between. Changes nothing. Rejects lost subjects, changed models/player or session. Host time, not simulation ticks. Keep the original result to ask multiple continuity.analyse questions or retrieve continuity.frames in this script. Gaps and incomplete reads never give a clean pass. Poses do not prove visible action.',
  example: 'const t = await continuity.watch({lead:me}); return continuity.analyse(t, {sequence:[{role:"lead", metric:"travelM", min:2}, {role:"lead", metric:"travelM", max:0.5}]})',
}, {
  name: 'continuity.analyse', sig: 'continuity.analyse(takeOrFrames, { always?, sequence?, maxGapMs? })', tags,
  returns: '{ state: "observed" | "contradicted" | "not_observed" | "inconclusive", source, sampled, spanMs, gaps, always, sequence, semanticVerdict: null }',
  required: ['state', 'source', 'always', 'sequence'],
  summary: 'Test sampled constraints on an original watch result, or offline on provided frames (startMs,endMs,poses:{name:{pos,rotDeg}}). always checks every sample; sequence needs separate ordered witnesses. Each rule: {role, metric, min?, max?, relativeTo?}. travelM is displacement since first pose; turnDeg is shortest 3D rotation since then; distanceM to another role or xyz; driftM is change of offset, twistDeg of orientation, in another role’s moving frame. Sequence beats may group simultaneous rules as {all:[...],holdMs?}. Host intervals bound dwell; no interpolation. See docs/continuity.md.',
  example: 'const t = await continuity.watch({lead:me, partner:other}); return continuity.analyse(t, {always:[{role:"partner",metric:"driftM",relativeTo:"lead",max:0.3}], sequence:[{role:"lead",metric:"travelM",min:3}]})',
}, {
  name: 'continuity.at', sig: 'continuity.at(take, clockMs)', tags,
  returns: '{ state: "overlap" | "bracketed" | "gap" | "outside", source, clockMs, indices, semanticVerdict: null }',
  summary: 'Locate a host timestamp, e.g. a capture.observe clockMs, inside the original watch. Returns zero-based indices for an overlapping request or the two adjacent reads. A gap is too wide to trust. No interpolation or claim the image matches a pose. Check the original capture independently.',
  example: 'const [t,p] = await Promise.all([continuity.watch({lead:me}), capture.observe({frames:1})]); return p.frames.filter(f => f.fresh).map(f => continuity.at(t,f.clockMs))',
}, {
  name: 'continuity.frames', sig: 'continuity.frames(take, { start = 0, limit = 8 } = {})', tags,
  returns: '[{ startMs, endMs, poses: { role: { pos, rotDeg } } }]',
  summary: 'Copy raw samples from a same-script watch, zero-based; limit 1..120. Read around a witness or violation. On the same host clock, compare intervals to timeline.clock.playingMs or capture.observe frame clockMs, never assume simultaneous rendering. Replayed copies count only as provided data.',
  example: 'const t = await continuity.watch({lead:me}, {samples:4}); return continuity.frames(t)',
}];

const xyz = v => Array.isArray(v) && v.length === 3 && Array.from(v).every(n => Number.isFinite(n) && Number.isFinite(Math.fround(n)));
const distance = (a,b) => Math.hypot(a[0]-b[0], a[1]-b[1], a[2]-b[2]);
const frame = p => ({ pos:p.pos, ...axesFromRotation(p.rotDeg) });
const local = (p, anchor) => toLocal(frame(anchor), p.pos);
function orientation(p,anchor) {
  const f = frame(p);
  if (!anchor) return f;
  const basis = { ...frame(anchor), pos:[0,0,0] };
  return { right:toLocal(basis,f.right), forward:toLocal(basis,f.forward), up:toLocal(basis,f.up) };
}
function turn(a,b,from,to) {
  const x = orientation(a,from), y = orientation(b,to);
  // Frobenius distance between orientations = sqrt(8) * sin(theta/2).
  const d = Math.hypot(...['right','forward','up'].map(k => distance(x[k], y[k])));
  return 360 / Math.PI * Math.asin(Math.min(1, d / Math.sqrt(8)));
}
const stamp = h => JSON.stringify([h?.instance, h?.pid, h?.game_build, !!h?.simulator]);
const span = (a,b) => ({ min: Math.max(0, b.startMs-a.endMs), max: a === b ? 0 : b.endMs-a.startMs });
const canonical = h => typeof h === 'string' && /^0x[\da-f]{1,16}:0x[\da-f]{1,16}$/i.test(h)
  ? h.split(':').map(cell => BigInt(cell).toString(16)).join(':') : null;
const modelOK = m => Number.isInteger(m) && m !== 0 || typeof m === 'string' && /^0x[\da-f]+$/i.test(m) && Number.parseInt(m,16) !== 0;

export function install({ E, s, handleOf, Entity, calls, sleep, GtaError }, now = () => Number(process.hrtime.bigint()) / 1e6) {
  const takes = new WeakMap();
  const fail = why => { throw new GtaError('continuity: ' + why); };
  function record(o, keys) {
    if (!o || typeof o !== 'object' || Array.isArray(o)) fail('expected a record');
    for (const k of Object.keys(o)) if (keys && !keys.includes(k)) fail('unknown field: ' + k);
    return o;
  }
  function limit(name, n, lo, hi) {
    if (!Number.isInteger(n) || n < lo || n > hi) fail(name + ' must be an integer in ' + lo + '..' + hi);
    return n;
  }
  function names(o) {
    const keys = Object.keys(record(o));
    limit('role count', keys.length, 1, 6);
    for (const k of keys) if (!/^[a-z][a-z0-9_]{0,31}$/i.test(k) || k in Object.prototype) fail('invalid role: ' + k);
    return keys;
  }
  function original(t) {
    const data = takes.get(t);
    if (!data || data.session !== s.controller) fail('use the original watch result in this script or provide sample frames to analyse');
    return data;
  }
  function frames(t, opts = {}) {
    const { rows } = original(t);
    const { start = 0, limit: count = 8 } = record(opts, ['start','limit']);
    limit('start', start, 0, rows.length);
    limit('limit', count, 1, 120);
    return structuredClone(rows.slice(start, start+count));
  }
  function at(t, clockMs) {
    const { rows, maxGapMs, source } = original(t);
    if (!Number.isFinite(clockMs) || clockMs < 0) fail('use a finite nonnegative clockMs');
    const result = (state, indices) => ({ state, indices, clockMs, source, semanticVerdict:null });
    const i = rows.findIndex(row => row.endMs >= clockMs);
    if (i < 0 || clockMs < rows[0].startMs) return result('outside', []);
    if (clockMs >= rows[i].startMs)
      return result(rows[i].endMs - rows[i].startMs > maxGapMs ? 'gap' : 'overlap', [i]);
    return result(span(rows[i-1], rows[i]).max > maxGapMs ? 'gap' : 'bracketed', [i-1,i]);
  }
  function provided(rows) {
    limit('frame count', rows.length, 2, 120);
    const roles = names(rows[0]?.poses);
    let last = -1;
    for (const row of rows) {
      const { startMs, endMs, poses } = record(row, ['startMs','endMs','poses']);
      if (!(Number.isFinite(startMs) && Number.isFinite(endMs) && startMs >= 0 && startMs > last && endMs >= startMs && endMs <= Number.MAX_SAFE_INTEGER))
        fail('expected increasing non-overlapping startMs..endMs');
      last = endMs;
      if (names(poses).some(r => !roles.includes(r)) || roles.length !== Object.keys(poses).length) fail('roles changed');
      for (const r of roles) {
        const { pos, rotDeg } = record(poses[r], ['pos','rotDeg']);
        if (!xyz(pos) || !xyz(rotDeg)) fail(r + ' needs finite xyz pos and rotDeg');
      }
    }
    return { source:'provided', rows, roles, requested:rows.length, maxGapMs:600 };
  }
  function summary({ source, rows, requested, maxGapMs, roles, reason }) {
    const gaps = [];
    for (let i=1; i<rows.length; i++) if (span(rows[i-1], rows[i]).max > maxGapMs) gaps.push(i);
    return { source, requested, sampled:rows.length, roles:[...roles], maxGapMs, gaps,
      spanMs:rows.length ? span(rows[0], rows.at(-1)) : null, ...(reason && { reason }), semanticVerdict:null };
  }

  async function watch(roles, opts = {}) {
    const { samples = 12, everyMs = 200, maxGapMs = 3 * everyMs } = record(opts, ['samples','everyMs','maxGapMs']);
    limit('samples', samples, 2, 120);
    limit('everyMs', everyMs, 50, 2000);
    limit('maxGapMs', maxGapMs, everyMs, 10000);
    const keys = names(roles), subjects = keys.map(k => roles[k]);
    if (subjects.some(e => !(e instanceof Entity))) fail('use named entities, e.g. {lead:me}');
    const data = { source:s.offline ? 'unavailable' : s.h.simulator ? 'simulator' : 'game', rows:[], roles:keys,
      requested:samples, maxGapMs, session:s.controller };
    const finish = reason => {
      data.reason = reason;
      const out = summary(data);
      out.state = reason || out.gaps.length ? 'partial' : 'sampled';
      takes.set(out, data);
      return out;
    };
    if (s.offline) return finish('offline');
    if (!s.h.instance && !s.h.pid) return finish('session_unknown');
    const key = stamp(s.h), changed = () => s.lost || key !== stamp(E.bridge.hello) || key !== stamp(s.h);
    const player = subjects.findIndex(e => e.handle === 'player');
    const pinned = await Promise.all(subjects.map(handleOf));
    if (pinned.some(h => !canonical(h) || canonical(h) === '0:0')) return finish('use_fixed_handles');
    if (new Set(pinned.map(canonical)).size !== pinned.length) fail('each role must be a distinct entity');
    const batch = pinned.flatMap(h => {
      const e = new Entity(h);
      return [{ name:'DOES_ENTITY_EXIST', args:[e] }, { name:'GET_ENTITY_MODEL', args:[e] },
        { name:'GET_ENTITY_COORDS', args:[e,false] }, { name:'GET_ENTITY_ROTATION', args:[e,2] }];
    });
    if (player >= 0) batch.push({ name:'PLAYER_PED_ID', args:[] });
    const models = [];
    for (let i=0; i<samples; i++) {
      if (i) await sleep(everyMs);
      if (changed()) return finish('session_changed');
      const startMs = now();
      let values;
      try { values = await calls(batch); }
      catch (err) {
        if (s.stopped) throw err;
        return finish('read_error: ' + String(err.message || err).slice(0,200));
      }
      const endMs = now();
      if (changed()) return finish('session_changed');
      if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs || i && startMs <= data.rows.at(-1).endMs)
        return finish('clock_error');
      if (!Array.isArray(values) || values.length !== batch.length) return finish('incomplete_batch');
      if (player >= 0 && canonical(values.at(-1)?.handle ?? values.at(-1)) !== canonical(pinned[player])) return finish('player_changed');
      const poses = {};
      for (const [j,k] of keys.entries()) {
        const [exists, model, pos, raw] = values.slice(j*4, j*4+4);
        if (exists !== true) return finish(k + ': missing');
        if (!modelOK(model) || !xyz(pos) || !xyz(raw)) return finish(k + ': invalid_readback');
        if (i && model !== models[j]) return finish(k + ': model_changed');
        models[j] = model;
        poses[k] = { pos:[...pos], rotDeg:s.h.simulator ? [...raw] : raw.map(x => x*180/Math.PI) };
      }
      data.rows.push({ startMs, endMs, poses });
    }
    return finish();
  }

  function analyse(input, opts) {
    const data = Array.isArray(input) ? provided(input) : original(input);
    const { always = [], sequence = [], maxGapMs = data.maxGapMs } = record(opts, ['always','sequence','maxGapMs']);
    limit('maxGapMs', maxGapMs, 1, data.source === 'provided' ? 10000 : data.maxGapMs);
    if (!Array.isArray(always) || !Array.isArray(sequence)) fail('always and sequence must be arrays');
    limit('check count', always.length + sequence.length, 1, 12);
    const { rows, roles } = data, out = summary({ ...data, maxGapMs });
    const partial = !!out.reason || out.gaps.length > 0;
    function rule(raw) {
      const { role, relativeTo:ref, metric, min = 0, max = Infinity } = record(raw, ['role','relativeTo','metric','min','max']);
      if (!roles.includes(role)) fail('unknown role ' + role);
      if (raw.min === undefined && raw.max === undefined || !Number.isFinite(min) || min < 0 ||
        raw.max !== undefined && !Number.isFinite(max) || max < min) fail('use finite min and/or max with 0 <= min <= max');
      const pair = roles.includes(ref) && ref !== role;
      if (metric === 'distanceM' ? !pair && !xyz(ref) : ['driftM','twistDeg'].includes(metric) ? !pair :
        !['travelM','turnDeg'].includes(metric) || ref !== undefined)
        fail('use distanceM to another role or xyz, driftM/twistDeg relativeTo another role, or travelM/turnDeg without relativeTo');
      const values = rows.map(({ poses }) => {
        const p = poses[role], base = rows[0].poses[role];
        if (metric === 'distanceM') return distance(p.pos, pair ? poses[ref].pos : ref);
        if (metric === 'driftM') return distance(local(p,poses[ref]), local(base,rows[0].poses[ref]));
        if (metric === 'twistDeg') return turn(p,base,poses[ref],rows[0].poses[ref]);
        if (metric === 'turnDeg') return turn(p,base);
        return distance(p.pos,base.pos);
      });
      const pass = i => values[i] >= min && values[i] <= max;
      const stats = { ...raw, range:values.length ? [Math.min(...values),Math.max(...values)] : null };
      return { values, pass, stats };
    }
    out.always = Array.from(always, raw => {
      const { values, pass, stats } = rule(raw);
      const at = values.findIndex((_,i) => !pass(i));
      if (at >= 0) return { ...stats, state:'contradicted', at, value:values[at] };
      return { ...stats, state:partial ? 'inconclusive' : 'observed' };
    });
    const beats = Array.from(sequence, raw => {
      if (!Object.hasOwn(record(raw),'all')) return { tests:[rule(raw)], holdMs:0 };
      const { all, holdMs = 0 } = record(raw,['all','holdMs']);
      if (!Array.isArray(all)) fail('all needs an array of simultaneous rules');
      limit('simultaneous rules', all.length, 1, 4);
      limit('holdMs', holdMs, 0, 240000);
      return { tests:Array.from(all, rule), holdMs };
    });
    // Earliest finishing match leaves the largest suffix for every subsequent beat.
    // Retry an unconfirmed sequence with optimistic timing bounds: a slow round trip
    // must not turn a possibly long enough hold into a definitive miss.
    function match(bound) {
      let next = 0;
      return beats.map(({ tests, holdMs }) => {
        const beat = { all:tests.map(t => t.stats), holdMs };
        if (next === null) return { ...beat, state:'blocked' };
        let start = null, best = null;
        for (let i=next; i<rows.length; i++) {
          if (!tests.every(t => t.pass(i))) { start = null; continue; }
          if (start === null || out.gaps.includes(i)) start = i;
          const spanMs = span(rows[start], rows[i]);
          const run = { from:start, to:i, spanMs };
          if (spanMs[bound] >= holdMs) {
            next = i+1;
            return { ...beat, state:'observed', witness:run };
          }
          if (!best || best.spanMs[bound] < spanMs[bound]) best = run;
        }
        next = null;
        return { ...beat, state:'not_observed', longest:best };
      });
    }
    out.sequence = match('min');
    const missed = out.sequence.findIndex(b => b.state === 'not_observed');
    if (missed >= 0 && (partial || match('max')[missed].state === 'observed')) out.sequence[missed].state = 'inconclusive';
    out.state = out.always.some(r => r.state === 'contradicted') ? 'contradicted'
      : partial ? 'inconclusive' : missed >= 0 ? out.sequence[missed].state : 'observed';
    return out;
  }

  return { globals:{ continuity:{ watch, analyse, frames, at } } };
}
