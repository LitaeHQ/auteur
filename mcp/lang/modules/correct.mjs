// Intent checking and correction: compare what a scene should be with what the game reads back,
// fix the parts that are wrong, read again, within a time budget; every change goes through an undo journal, and the
// answer says in plain words what still looks wrong.
//
// An expectation: { name, read: async () => value, want, look?: async (picture, ctx) => bool | { ok, why },
//   fix?: async (actual, attempt, ctx) => void }; read and want can be left out when look is given.
//   want: a value (deep equal; numbers within 1e-6, a number equals a numeric string or BigInt of the same integer),
//   a predicate (v => verdict), { near, tol } (number or [x,y,z]; a 2-part near compares x, y only), { min, max },
//   or { angle, tol } (degrees, wraps round 360). A verdict is true, { ok, why }, text (a failure reason), or any
//   other value: truthy passes, falsy fails.

import { randomUUID } from 'node:crypto';
import { apart } from '../attitude.mjs';

export const api = [
  {
    name: 'intent.expect',
    sig: 'await intent.expect(spec)',
    returns: '{ ok, passed: [name], failed: [{ name, want, got, why }], results: [{ name, ok, got, want, why }] }',
    tags: ['intent', 'expect', 'verify', 'check', 'readback', 'compare', 'what looks wrong', 'assert scene'],
    summary: 'Reads every expectation of spec once and compares it with what is wanted. Each expectation is { name, read: async () => value, want } where want is a value (deep equal, no text coercion), a predicate function (may be async; true / { ok, why } / text = failure reason / other truthy passes), { near, tol } (a number or [x, y, z] within tol, metres for positions; [x, y] compares x, y only), { min, max }, or { angle, tol } (degrees, wrapping round 360); NaN fails every number shape. An expectation may instead (or also) have look: async (picture, { got, vision, colourIn, changedFrom }) => bool | { ok, why }, judged on a picture of the game taken for it (a PNG without the overlay: picture.saved its file, picture.data base64). colourIn(box, colour) measures how much of a normalized [left, top, right, bottom] box has that colour (vision.colourIn: { fraction, matched, pixels, mean }); changedFrom(earlierPicture, box) how much of it differs from an earlier picture (vision.diff). To hold a scene to a sentence, use read: intent.reads.looks({ car }, "a red car, not covered"), want: intent.looksRight: it records and judges a picture (vision.take, vision.judge) and fails with what looks wrong, or with what cannot be told. Hold the camera still (cam.lookAt) so boxes mean the same place in every picture. Names must differ. A read that throws counts as failed with the error as why; a test that throws says "test threw". intent.reads has ready-made reads (pos, heading, health, inShot, ...).',
    example: 'const r = await intent.expect([{ name: "player healthy", read: intent.reads.health(me), want: { min: 150 } }, { name: "facing north", read: intent.reads.heading(me), want: { angle: 0, tol: 20 } }]); return r.failed;',
  },
  {
    name: 'intent.correct',
    sig: 'await intent.correct(spec, { budgetMs = 8000, maxAttempts = 3, picture = false, settleMs = 150, keepBest = false, journal: object } = {})',
    returns: '{ ok, state, passed, failed, attempts, elapsedMs, pictures, undo: token | null, changes, wrong, log, rounds, bestAttempt? }',
    tags: ['intent', 'correct', 'fix', 'adjust', 'retry', 'until right', 'verify and fix', 'self correct', 'what looks wrong', 'compare with picture', 'keep best', 'regression', 'rollback'],
    summary: 'Read all expectations, call fix(actual, attempt, { journal, want, why }) on failing parts, settle, check all again. Pass keepBest: true to accept only rounds that improve a supplied check or reduce a near/range/angle error without worsening another check (read and look count separately). Record each change before making it, every round: await journal.entity(e), await journal.vehicle(v), or journal.add(name, restore) capturing the CURRENT value. Rejected rounds are rolled back newest first and checked again. rounds shows gains, losses and rollback problems; bestAttempt is the last accepted round (0 = original). Stop on missing baseline evidence or uncertain rollback. undo restores the original, not the last round. journal: j collects into your own journal. picture: true captures before/after. With keepBest, pictures require fresh timestamped helper frames; look requires one per pass including rollback. Only the supplied checks are judged, not visual correctness in general. With keepBest, budgetMs includes pictures and reserves a quarter (up to 1500 ms) for rollback; a timed out fix cannot be cancelled, so check the partial report and retry undo after it settles. Without keepBest, retry up to maxAttempts and budgetMs, pictures outside that budget.',
    example: 'const car = (await world.vehicles(30))[0]; const to = await me.pos(); const r = await intent.correct([{ name: "car beside me", read: intent.reads.pos(car), want: { near: [to[0] + 3, to[1], to[2]], tol: 1.5 }, fix: async (got, n, { journal }) => { await journal.entity(car); await intent.place(car, [to[0] + 3, to[1], to[2]]); } }], { budgetMs: 5000, keepBest: true }); if (r.undo) await intent.undo(r.undo); return r;',
  },
  {
    name: 'intent.journal',
    sig: 'intent.journal(label?) -> { token, entity(e), vehicle(v), add(name, restore), entries() }  |  await intent.undo(token | "all")  |  intent.journals()',
    returns: 'journal: { token, entries() }; undo: { undone: [name], checked: [pose or vehicle look read back], failed: [name: why], token }',
    tags: ['undo', 'journal', 'rollback', 'put back', 'restore', 'revert a fix', 'intent'],
    summary: 'An undo journal for changes made while correcting a scene. entity(e) records its position and how it is turned, tilt and all (put back with SET_ENTITY_COORDS_NO_OFFSET and SET_ENTITY_ROTATION, checked within 0.1 m and 1 degree), vehicle(v) its readable look (requires a complete verified Vehicle.snapshot; checks kit, slots and fitted parts again after all restores; dirt is not included), add(name, restore) any other undo as a function (throw or return false / { ok: false } on failure; if returning an envelope, only state "verified" confirms it). The first record of the same thing wins, so repeated fixes still undo to the state before the first; a record whose state cannot be read throws and records nothing. intent.undo replays a journal newest first in the same game and addon instance and closes it (recording into it afterwards throws); entries whose undo fails stay, so undo can be called again. The token must be a journal token or the literal "all" (anything else throws); "all" and intent.journals() only see records for this game session. Offline records are script-local. A changed player blocks the recorded player pose until the original character returns. Custom callbacks must guard their own targets.',
    example: 'const j = intent.journal("move"); await j.entity(me); const [x, y, z] = await me.pos(); await intent.place(me, [x + 2, y, z]); const u = await intent.undo(j.token); return u;',
  },
  {
    name: 'intent.place',
    sig: 'intent.reads.pos(e) | heading(e) | health(e) | model(e) | attachedTo(e) | speed(e) | inShot(e) | native(name, ...args)  |  await intent.place(e, [x, y, z], heading?)',
    returns: 'async () => value, for an expectation\'s read',
    tags: ['readback', 'read', 'intent', 'expect', 'in shot', 'visible', 'on screen'],
    summary: 'Ready-made reads for expectations: pos ([x, y, z], metres), heading (degrees, 0 north), health, model (hash), attachedTo (handle or 0), speed (m/s), inShot (true when the entity is on screen: spatial.inShot when that module is present, else IS_ENTITY_ON_SCREEN), native(name, ...args) any getter. intent.place(e, pos, heading) takes degrees and moves an entity exactly (a typical fix).',
    example: 'return await intent.expect([{ name: "me on screen", read: intent.reads.inShot(me), want: true }]);',
  },
];

const fmt = v => {
  if (typeof v === 'function') return 'a test (' + (v.name || 'predicate') + ')';
  if (Array.isArray(v)) return '[' + v.map(x => typeof x === 'number' ? Math.round(x * 100) / 100 : fmt(x)).join(', ') + ']';
  if (typeof v === 'number') return String(Math.round(v * 1000) / 1000);
  if (typeof v === 'bigint') return String(v);
  if (v && typeof v === 'object') return JSON.stringify(v, (k, x) => typeof x === 'number' ? Math.round(x * 1000) / 1000 : typeof x === 'bigint' ? String(x) : x);
  return JSON.stringify(v);
};
const errText = (e, n = 200) => String((e && e.message) || e).slice(0, n);
const finite = x => typeof x === 'number' && Number.isFinite(x);
// A handle can come back as a number on one side and a numeric string ("123", "0x7b") or a BigInt on the other.
const asInt = v => {
  if (typeof v === 'bigint') return v;
  if (typeof v === 'number') return Number.isInteger(v) ? BigInt(v) : null;
  if (typeof v === 'string' && /^(-?\d+|0x[0-9a-f]+)$/i.test(v)) return BigInt(v);
  return null;
};
const deepEq = (a, b) => {
  if (typeof a === 'number' && typeof b === 'number') return a === b || Math.abs(a - b) < 1e-6;
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => deepEq(x, b[i]));
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const ka = Object.keys(a), kb = Object.keys(b);
    return ka.length === kb.length && ka.every(k => Object.prototype.hasOwnProperty.call(b, k) && deepEq(a[k], b[k]));
  }
  if (a === b) return true;
  // Only a number against a numeric string or BigInt (handles, hashes); never String() of anything else.
  const kinds = new Set([typeof a, typeof b]);
  if (kinds.has('number') && (kinds.has('string') || kinds.has('bigint')) || kinds.has('bigint') && kinds.has('string')) {
    const x = asInt(a), y = asInt(b);
    return x !== null && y !== null && x === y;
  }
  return false;
};
const angleError = (a, b) => Math.abs((((a - b) % 360) + 540) % 360 - 180);
const SHAPES = ['angle', 'near', 'min', 'max'];
const shapeOf = want => {
  if (!want || typeof want !== 'object' || Array.isArray(want)) return null;
  const has = SHAPES.filter(k => k in want);
  if (!has.length) return null;
  if (has.includes('angle') && has.length > 1 || has.includes('near') && has.length > 1) return { mixed: has };
  return { kind: has.includes('angle') ? 'angle' : has.includes('near') ? 'near' : 'range' };
};

// What a test (want function or look) answered, as { ok, why }: true, or { ok: true }, or any other truthy value
// that is not text passes; text is a failure with that reason; { ok: false, why } fails with why; falsy fails.
export function verdict(r, said = 'the test said no') {
  if (r === true) return { ok: true };
  if (typeof r === 'string') return { ok: false, why: r || said };
  if (r && typeof r === 'object' && 'ok' in r) return r.ok ? { ok: true } : { ok: false, why: r.why ? String(r.why) : said };
  return r ? { ok: true } : { ok: false, why: said };
}

// { ok, why } for one value against want (a predicate here must answer at once; intent.expect/correct also await one).
export function judge(got, want) {
  if (typeof want === 'function') {
    let r;
    try { r = want(got); } catch (e) { return { ok: false, why: 'test threw: ' + errText(e) }; }
    if (r && typeof r.then === 'function') return { ok: false, why: 'the test is async: use it through intent.expect or intent.correct' };
    return verdict(r);
  }
  const shape = shapeOf(want);
  if (shape?.mixed) return { ok: false, why: `want mixes ${shape.mixed.join(' and ')}: give one of { angle, tol }, { near, tol }, { min, max }` };
  if (shape?.kind === 'angle') {
    if (!finite(got)) return { ok: false, why: typeof got === 'number' ? 'not a number' : 'not an angle' };
    const tol = want.tol ?? 5;
    const d = angleError(got, want.angle);
    return d <= tol ? { ok: true } : { ok: false, why: `${Math.round(d)}° off (allowed ${tol}°)` };
  }
  if (shape?.kind === 'near') {
    const tol = want.tol ?? 0.5;
    if (Array.isArray(want.near)) {
      if (!Array.isArray(got)) return { ok: false, why: 'not a position' };
      // A 2-part near ([x, y]) compares x and y only; otherwise both sides need the same number of parts.
      const n = want.near.length;
      if (n === 2 ? got.length < 2 : got.length !== n) return { ok: false, why: `a position of ${got.length} parts, wanted ${n}` };
      const parts = got.slice(0, n);
      if (!parts.every(finite)) return { ok: false, why: 'not a number' };
      const d = Math.hypot(...parts.map((x, i) => x - want.near[i]));
      return d <= tol ? { ok: true } : { ok: false, why: `${Math.round(d * 100) / 100} m away (allowed ${tol})` };
    }
    if (!finite(got)) return { ok: false, why: 'not a number' };
    const d = Math.abs(got - want.near);
    return d <= tol ? { ok: true } : { ok: false, why: `off by ${Math.round(d * 1000) / 1000} (allowed ${tol})` };
  }
  if (shape?.kind === 'range') {
    if (!finite(got)) return { ok: false, why: 'not a number' };
    if (want.min !== undefined && got < want.min) return { ok: false, why: `below ${want.min}` };
    if (want.max !== undefined && got > want.max) return { ok: false, why: `above ${want.max}` };
    return { ok: true };
  }
  return deepEq(got, want) ? { ok: true } : { ok: false, why: 'different' };
}

// The Engine shares one installed namespace across scripts, even when the game restarts.
// Tokens must not collide with earlier tokens after restarting the language host either.
const BOOKS = new WeakMap();
const MAX_CLOSED = 200;
const RAD = Math.PI / 180;
const degrees = radians => finite(radians) ? (radians / RAD % 360 + 360) % 360 : NaN;
const sessionKey = h => h?.instance || h?.pid
  ? JSON.stringify([h.instance, h.pid, h.game_build, !!h.simulator]) : null;

// Compare errors only within a single check, never add metres to degrees or count a gained
// check against a lost one. Motion inside tolerance is still a pass. Handles are not distances.
function errorOf(got, want) {
  if (Array.isArray(want.near)) {
    const n = want.near.length;
    if (!Array.isArray(got) || (n === 2 ? got.length < n : got.length !== n) || !got.slice(0, n).every(finite)) return NaN;
    return Math.hypot(...want.near.map((v, i) => got[i] - v));
  }
  if (!finite(got)) return NaN;
  switch (shapeOf(want)?.kind) {
    case 'angle': return angleError(got, want.angle);
    case 'range': return Math.max(0, (want.min ?? -Infinity) - got, got - (want.max ?? Infinity));
    case 'near': return Math.abs(got - want.near);
  }
}

function compare(before, after) {
  const gained = [], lost = [], missing = [];
  for (const [i, a] of before.entries()) {
    const b = after[i];
    if (b.unavailable) missing.push(b.name);
    if (a.readOK && !b.readOK || a.lookOK && !b.lookOK || b.error > a.error) lost.push(a.name);
    if (b.readOK && !a.readOK || b.lookOK && !a.lookOK || b.error < a.error) gained.push(a.name);
  }
  return { gained, lost, missing };
}

// Do not start another action when time is up. Racing a promise does not cancel it:
// keep a timed-out writer's journal locked until it has actually stopped.
async function within(run, ms, what, writer) {
  if (ms === Infinity) return run();
  const late = () => Object.assign(new Error(`${what} took longer than the ${Math.max(0, Math.round(ms))} ms left in the budget`), { late: true });
  if (ms <= 0) throw late();
  let timer;
  const work = Promise.resolve().then(run);
  const timeout = new Promise((_, no) => {
    timer = setTimeout(() => {
      if (writer) {
        writer.pending = true;
        const unlock = () => { writer.pending = false; };
        work.then(unlock, unlock);
      }
      no(late());
    }, ms);
  });
  try { return await Promise.race([work, timeout]); } finally { clearTimeout(timer); }
}

export function install({ globals, GtaError, handleOf, E, s, Entity, Vehicle, me }) {
  const g = () => globals;
  const nat = (name, ...args) => g().native[name](...args);
  const asHandle = async e => {
    // handleOf(me) may use a per-script cache. Ask again before an undo, and use
    // a *concrete* handle for the writes even if the player switches mid-request.
    const h = e?.handle === 'player' && me?.ref ? await me.ref()
      : handleOf && e && typeof e === 'object' ? await handleOf(e) : e?.handle ?? e;
    if (!h || h === 'player') throw new GtaError('journal: cannot resolve the current entity');
    return String(h);
  };
  const host = E ?? {};
  if (!BOOKS.has(host)) BOOKS.set(host, { all: new Map() });
  const book = BOOKS.get(host);
  // s is a proxy for the currently running script. Never read it while installing.
  const scope = () => s ? sessionKey(s.h) ?? s.controller : E?._helloKey ?? host;
  const matches = st => st.scope === scope() && (!E?.bridge?.hello || !s || sessionKey(E.bridge.hello) === st.scope);
  const guard = st => {
    if (!matches(st)) throw new GtaError(`journal ${st.token} belongs to a different game session; no replay across restarts or reloads`);
  };
  const open = () => [...book.all.values()].filter(st => !st.closed && matches(st));
  const forget = () => {
    const closed = [...book.all.values()].filter(st => st.closed);
    for (const st of closed.slice(0, Math.max(0, closed.length - MAX_CLOSED))) book.all.delete(st.token);
  };

  // Garage envelopes also set ok:true for "partial" and "dispatched". Never
  // authorize a change from an incomplete snapshot: restore cannot fill holes.
  const readLook = async (target, hv) => {
    const snap = await target.snapshot();
    const value = snap?.value, look = value?.snapshot;
    const slots = look?.slots, parts = look?.parts;
    const fail = why => { throw new GtaError(`journal.vehicle: the look of ${hv} could not be read (${why})`); };
    if (snap?.ok !== true || snap.state !== 'verified')
      fail(snap?.reason || snap?.error || snap?.state || 'snapshot not verified');
    if (snap.warnings?.length) fail(snap.warnings.join('; '));
    if (!slots || typeof slots !== 'object' || Array.isArray(slots) || !Array.isArray(parts)
        || (!Object.keys(slots).length && !parts.length)) fail('empty or invalid snapshot');
    if (look.unread?.length || look.partsSource === '' || look.partsSource === 'native'
        || (value.slots !== undefined && value.slots !== Object.keys(slots).length)
        || (value.parts !== undefined && value.parts !== parts.length)
        || [...Object.values(slots), ...parts].some(x => !x || x === 'unknown'))
      fail('unread slots or incomplete fitted parts');
    return structuredClone(look);
  };
  // Fitted parts can come back in a different order; timestamps are not appearance.
  const appearance = ({ vehicle, kit, slots, parts }) => ({ vehicle, kit, slots, parts: [...parts].sort() });

  function journal(label = 'changes') {
    const token = 'undo:' + randomUUID();
    const st = { token, scope: scope(), label: String(label), list: [], seen: new Set(), closed: false };  // list: { name, key, restore }
    guard(st);
    // Drop old closures once another game is connected, not on a temporary outage.
    if (sessionKey(s?.h)) {
      for (const [id, old] of book.all)
        if (!old.busy && !old.pending && !matches(old)) book.all.delete(id);
    }
    book.all.set(token, st);
    if (s?.controller && !sessionKey(s.h))
      s.controller.signal.addEventListener('abort', () => book.all.delete(token), { once: true });
    const alive = what => {
      guard(st);
      if (st.closed) throw new GtaError(`journal ${token} was undone already: ${what} would never be undone. Start a new intent.journal().`);
    };
    // A guarded round records its own baseline even if the outer journal already
    // knows this entity. This also covers a caller using j directly inside fix().
    const current = () => st.trial ?? st;
    const seen = key => {
      if (!current().seen.has(key)) return false;
      if (st.trial) st.trial.records++;
      return true;
    };
    const add = (name, restore, key = name, verify) => {
      alive(`"${name}"`);
      if (typeof restore !== 'function') throw new GtaError('journal.add(name, restore): restore must be a function');
      if (seen(key)) return false;
      if (st.trial) st.trial.records++;
      current().seen.add(key); current().list.push({ name, key, restore, verify });
      return true;
    };
    st.journal = {
      token, label: st.label,
      add: (name, restore) => add(String(name), restore),
      async entity(e) {
        alive('this entity');
        const h = await asHandle(e);
        const key = 'entity:' + h;
        if (seen(key)) return false;
        const target = Entity && e instanceof Entity ? new Entity(h) : e;
        const read = async () => {
          const [pos, raw] = await g().native.batch([['GET_ENTITY_COORDS', target, false], ['GET_ENTITY_ROTATION', target, 2]]);
          return [pos, Array.isArray(raw) && raw.length === 3 && raw.every(finite) ? raw.map(v => (s?.h?.simulator ? v : v / RAD)) : null];
        };
        const [pos, rot] = await read();
        if (!Array.isArray(pos) || pos.length < 3 || !pos.slice(0, 3).every(finite) || !rot)
          throw new GtaError(`journal.entity: could not read where ${h} is (got ${fmt(pos)}, turned ${fmt(rot)}); nothing recorded`);
        const at = pos.slice(0, 3);
        return add(`place of ${h}`, async () => {
          if (await asHandle(e) !== h) throw new GtaError('target changed; switch back to the original character before retrying');
          if (target.exists && !await target.exists()) throw new GtaError('entity no longer exists');
          guard(st);
          await g().native.batch([['SET_ENTITY_COORDS_NO_OFFSET', target, at, false, false, false, -1], ['SET_ENTITY_ROTATION', target, rot.map(v => v * RAD), 2, true]]);
          return { pos: at, rot };
        }, key, async () => {
          const [p, a] = await read();
          if (!judge(p, { near: at, tol: 0.1 }).ok || !a || apart(a, rot) > 1)
            throw new GtaError(`restore not confirmed: expected ${fmt(at)} turned ${fmt(rot)}, read ${fmt(p)} turned ${fmt(a)}`);
        });
      },
      async vehicle(v) {
        alive('this vehicle');
        if (!v || typeof v.snapshot !== 'function' || typeof v.restore !== 'function') throw new GtaError('journal.vehicle(v): v must be a Vehicle (snapshot and restore)');
        const hv = await asHandle(v), key = 'vehicle:' + hv;
        if (seen(key)) return false;
        const target = Vehicle && v instanceof Vehicle ? new Vehicle(hv) : v;
        const look = await readLook(target, hv);
        return add(`look of vehicle ${hv}`, async () => {
          if (await asHandle(v) !== hv) throw new GtaError('vehicle target changed');
          guard(st);
          const r = await target.restore(structuredClone(look));
          if (r?.ok !== true || r.state !== 'verified' || r.value?.unknown || r.value?.missed)
            throw new GtaError(r?.reason || r?.error || `Vehicle.restore not confirmed (${r?.state ?? 'no verified answer'})`);
          return r;
        }, key, async () => {
          const after = await readLook(target, hv);
          if (!deepEq(appearance(look), appearance(after)))
            throw new GtaError('restore not confirmed: vehicle, kit, slots or fitted parts differ');
        });
      },
      entries: () => st.list.map(x => x.name),
      get closed() { return st.closed; },
    };
    return st.journal;
  }

  // Merge only the first snapshot of each item. A rejected checkpoint that could
  // not be proved restored is kept too, so the caller still has a path home.
  function retain(st, trial) {
    for (const entry of trial.list) {
      if (st.seen.has(entry.key)) continue;
      st.seen.add(entry.key);
      st.list.push(entry);
    }
  }

  // Check poses and vehicle looks AFTER all writes. An earlier entry can disturb either.
  // Distinguish functions that ran successfully from transforms we actually read back.
  async function restoreEntries(list, st, left = () => Infinity) {
    const order = [...list].reverse(), failed = [], checked = [], retry = new Set();
    const fail = (entry, e) => { failed.push(`${entry.name}: ${errText(e)}`); retry.add(entry); };
    for (const entry of order) {
      if (st.pending) { fail(entry, 'a previous restore is still running'); continue; }
      try {
        guard(st);
        const answer = await within(entry.restore, left(), `restore of "${entry.name}"`, st);
        if (answer === false || answer?.ok === false || (answer && typeof answer === 'object' && 'state' in answer && answer.state !== 'verified'))
          throw new GtaError(answer?.reason || answer?.error || answer?.state || 'restore said no');
      } catch (e) { fail(entry, e); }
    }
    for (const entry of order) {
      if (!entry.verify || retry.has(entry)) continue;
      if (st.pending) { fail(entry, 'cannot check while a restore is running'); continue; }
      try {
        guard(st);
        await within(entry.verify, left(), `readback of "${entry.name}"`);
        checked.push(entry.name);
      } catch (e) { fail(entry, e); }
    }
    return { failed, checked, undone: order.filter(x => !retry.has(x)).map(x => x.name), keep: list.filter(x => retry.has(x)) };
  }

  async function replay(st, result) {
    if (!matches(st)) { result.failed.push(`${st.token}: different game session; nothing replayed`); return; }
    if (st.busy || st.pending) { result.failed.push(`${st.token}: a change is still running; retry undo after it settles`); return; }
    st.busy = true;
    try {
      const { failed, checked, undone, keep } = await restoreEntries(st.list, st);
      result.failed.push(...failed);
      result.checked.push(...checked);
      result.undone.push(...undone);
      st.list = keep;
      st.seen = new Set(keep.map(x => x.key));
      if (!keep.length) st.closed = true;
    } finally { st.busy = false; }
  }

  async function undo(token) {
    if (typeof token !== 'string') throw new GtaError(`intent.undo: pass a token from intent.correct/journal or the literal "all" (got ${fmt(token)}${token === null ? ': intent.correct recorded nothing, so there is nothing to undo' : ''})`);
    const result = { token, undone: [], checked: [], failed: [] };
    if (token === 'all') {
      for (const st of open().reverse()) await replay(st, result);
    } else {
      const st = book.all.get(token);
      if (!st) throw new GtaError(`intent.undo: no journal ${JSON.stringify(token)}; pass a token from intent.correct/journal or the literal "all"`);
      if (st.closed) result.failed.push(`${token}: undone already`);
      else await replay(st, result);
    }
    forget();
    return { ...result, ok: !result.failed.length };
  }

  async function place(e, [x, y, z], heading) {
    if (![x, y, z].every(finite) || (heading !== undefined && !finite(heading)))
      throw new GtaError('intent.place: give [x, y, z] in metres and optionally a finite heading in degrees');
    const calls = [['SET_ENTITY_COORDS_NO_OFFSET', e, [x, y, z], false, false, false, -1]];
    if (heading !== undefined) calls.push(['SET_ENTITY_HEADING', e, (heading % 360) * RAD]);
    await g().native.batch(calls);
    return { pos: [x, y, z], heading };
  }

  const reads = {
    // What the picture shows of a sentence, short enough for a report. The cast and options are those of vision.take.
    looks: (cast, sentence, opts) => async () => { const r = await globals.vision.judge(await globals.vision.take(cast, opts), sentence); return { verdict: r.verdict, wrong: r.wrong, unsure: r.unsure, notJudged: r.notJudged, sheet: r.sheet?.path }; },
    pos: e => async () => nat('GET_ENTITY_COORDS', e, false),
    heading: e => async () => degrees(await nat('GET_ENTITY_HEADING', e)),
    health: e => async () => nat('GET_ENTITY_HEALTH', e),
    model: e => async () => nat('GET_ENTITY_MODEL', e),
    attachedTo: e => async () => nat('GET_ENTITY_ATTACHED_TO', e),
    speed: e => async () => nat('GET_ENTITY_SPEED', e),
    inShot: e => async () => {
      const sp = g().spatial;
      if (sp && typeof sp.inShot === 'function') {
        const r = await sp.inShot(e);
        const row = Array.isArray(r) ? r[0] : (r?.value?.[0] ?? r?.results?.[0] ?? r?.entities?.[0] ?? r);
        const visible = typeof row === 'object' && row !== null ? (row.onScreen ?? row.inShot ?? row.visible) : row;
        if (typeof visible !== 'boolean' && visible !== 0 && visible !== 1)
          throw new GtaError('spatial.inShot supplied no on-screen verdict');
        return !!visible;
      }
      return !!(await nat('IS_ENTITY_ON_SCREEN', e));
    },
    native: (name, ...args) => async () => nat(name, ...args),
  };

  const validate = spec => {
    if (!Array.isArray(spec) || !spec.length) throw new GtaError('intent: spec is a list of { name, read, want, fix?, look? }');
    const names = new Set();
    for (const x of spec) {
      if (!x || typeof x.name !== 'string') throw new GtaError(`intent: each expectation needs a name (text) (got ${fmt(x && x.name)})`);
      const hasRead = x.read !== undefined || 'want' in x;
      if (hasRead && (typeof x.read !== 'function' || !('want' in x)))
        throw new GtaError(`intent: "${x.name}" needs both read (async function) and want, or neither (with look)`);
      if (x.look !== undefined && typeof x.look !== 'function') throw new GtaError(`intent: look of "${x.name}" must be a function (picture) => bool | { ok, why }`);
      if (!hasRead && !x.look) throw new GtaError(`intent: "${x.name}" needs read and want, or look (a test of the picture)`);
      if (x.fix !== undefined && typeof x.fix !== 'function') throw new GtaError(`intent: fix of "${x.name}" must be a function`);
      const shape = hasRead ? shapeOf(x.want) : null;
      if (shape?.mixed) throw new GtaError(`intent: want of "${x.name}" mixes ${shape.mixed.join(' and ')}; give one of { angle, tol }, { near, tol }, { min, max }`);
      if (names.has(x.name)) throw new GtaError(`intent: two expectations are named "${x.name}"; names must differ`);
      names.add(x.name);
    }
  };

  // One expectation: its read against want, and its look against the picture of this pass (both when both given).
  async function readOne(x, { left = () => Infinity, shot, strict = false } = {}) {
    const r = { name: x.name, want: 'want' in x ? x.want : 'the picture to pass its look', ok: true };
    if (typeof x.read === 'function') {
      try { r.got = await within(() => x.read(), left(), 'the read'); }
      catch (e) { return { ...r, ok: false, unavailable: true, why: 'read failed: ' + errText(e) }; }
      if (strict && (r.got === undefined || typeof r.got === 'number' && !finite(r.got)))
        return { ...r, ok: false, unavailable: true, why: 'read returned no usable value' };
      try {
        const test = typeof x.want === 'function'
          ? verdict(await within(() => x.want(r.got), left(), 'the test')) : judge(r.got, x.want);
        r.ok = r.readOK = test.ok;
        if (!test.ok) r.why = test.why;
        if (shapeOf(x.want)) {
          r.error = test.ok ? 0 : errorOf(r.got, x.want);
          if (!finite(r.error)) r.unavailable = true;
        }
      } catch (e) { return { ...r, ok: false, unavailable: true, why: 'test threw: ' + errText(e) }; }
    }
    if (x.look) {
      let lk;
      if (!shot?.data || shot.error) {
        r.unavailable = true;
        lk = { ok: false, why: 'no picture to look at' + (shot?.error ? ': ' + shot.error : '') };
      } else {
        try {
          const answer = await within(() => x.look(shot, lookCtx(x, r.got, shot)), left(), 'the look');
          if (strict && typeof answer !== 'boolean' && typeof answer?.ok !== 'boolean')
            throw new GtaError('look must give a boolean or { ok: boolean, why }');
          lk = verdict(answer);
        } catch (e) { r.unavailable = true; lk = { ok: false, why: 'look threw: ' + errText(e) }; }
      }
      if (!lk.ok) r.why = r.why ? `${r.why}; the picture: ${lk.why}` : `the picture: ${lk.why}`;
      r.lookOK = lk.ok;
      r.ok = r.ok && lk.ok;
      if (typeof x.read !== 'function') r.got = lk.ok ? 'a picture that passes' : 'a picture that does not';
    }
    return r;
  }
  // What a look gets besides the picture: the read value (if any), and the vision module when it is installed.
  const lookCtx = (x, got, shot) => {
    const vision = g().vision;
    return { got, want: x.want, vision, colourIn: vision && typeof vision.colourIn === 'function' ? (box, colour, opts) => vision.colourIn(shot, box, colour, opts) : undefined,
      changedFrom: vision && typeof vision.diff === 'function' ? (earlier, box, opts) => vision.diff(earlier, shot, box, opts) : undefined };
  };

  async function expect(spec) {
    validate(spec);
    const shot = spec.some(x => x.look) ? await takePicture('now', [], undefined, false, true) : null;
    const results = [];
    for (const x of spec) results.push(await readOne(x, { shot }));
    return summarise(spec, results);
  }

  const summarise = (spec, results, tries = []) => ({
    ok: results.every(r => r.ok),
    passed: results.filter(r => r.ok).map(r => r.name),
    failed: results.map((r, i) => [r, i]).filter(([r]) => !r.ok).map(([r, i]) => ({ name: r.name, want: fmt(r.want), got: fmt(r.got), why: r.why, ...(tries[i] ? { attempts: tries[i] } : {}) })),
    results: results.map(r => ({ ...r, want: fmt(r.want) })),
  });

  // A picture of the game for the answer and for looks: { when, via, saved?, data?, mimeType?, width?, height? }.
  // data (base64) is read back from the saved copy; the answer's pictures list leaves it out.
  // pixels: a look will measure the picture (vision.*), so it is taken as a PNG, which decodes without loss; the
  // overlay is left out so game.hud text is not measured as scene.
  async function takePicture(when, pictures, left = () => Infinity, strict = false, pixels = false) {
    let rec;
    try {
      const os = await import('node:os'), path = await import('node:path'), fs = await import('node:fs');
      const dir = path.join(os.tmpdir(), 'auteur-intent');
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, `${randomUUID()}.${pixels ? 'png' : 'jpg'}`);
      const s = (await within(() => g().shot(pixels ? { maxWidth: 640, format: 'png', overlay: false, fresh: true, save: file } : { maxWidth: 960, quality: 75, fresh: true, save: file }), left(), 'the picture')) || {};
      rec = { when, via: s.via, ...(s.width ? { width: s.width, height: s.height } : {}) };
      const saved = s.saved || (fs.existsSync(file) ? file : null);
      if (saved) { rec.saved = saved; rec.data = fs.readFileSync(saved).toString('base64'); rec.mimeType = /\.png$/i.test(saved) ? 'image/png' : 'image/jpeg'; }
      if (finite(s.frame?.clockMs)) rec.frameMs = s.frame.clockMs;
      if (!rec.data) rec.error = 'capture returned no image data';
      else if (strict && s.window?.minimized) rec.error = 'the game window is minimized';
      // A fallback can transport an image but cannot prove when it was drawn. Compare against
      // earlier timestamps too: a missing frame between a trial and its rollback must not reset the clock.
      else if (strict && (s.via !== 'helper' || !finite(rec.frameMs) || rec.frameMs <= 0))
        rec.error = 'no fresh frame: keepBest requires a timestamped capture helper picture';
      else if (strict && (s.freshNote || pictures.some(p => p.frameMs >= rec.frameMs))) rec.error = 'no fresh frame arrived';
    } catch (e) { rec = { when, error: errText(e, 160) }; }
    pictures.push(Object.fromEntries(Object.entries(rec).filter(([k]) => k !== 'data')));
    return rec;
  }

  async function correct(spec, { budgetMs = 8000, maxAttempts = 3, picture: pic = false, settleMs = 150, journal: jr, keepBest = false } = {}) {
    validate(spec);
    if (!finite(budgetMs) || budgetMs < 0 || budgetMs > 2147483647 || !finite(settleMs) || settleMs < 0 ||
        !Number.isSafeInteger(maxAttempts) || maxAttempts < 0 || typeof keepBest !== 'boolean')
      throw new GtaError('intent.correct: use a finite nonnegative budgetMs and settleMs, a nonnegative integer maxAttempts and a boolean keepBest');
    const j = jr === undefined ? journal('intent.correct') : jr;
    const st = j && book.all.get(j.token);
    if (!st || j !== st.journal) throw new GtaError('intent.correct: journal must be one from intent.journal()');
    guard(st);
    if (st.closed) throw new GtaError(`intent.correct: journal ${j.token} was undone already; start a new intent.journal()`);
    if (st.pending || st.busy) throw new GtaError(`intent.correct: journal ${j.token} is still in use`);
    st.busy = true;
    try {
      return await run();
    } finally {
      if (st.trial) { retain(st, st.trial); delete st.trial; }
      st.busy = false;
      if (jr === undefined && !st.list.length && !st.pending) { st.closed = true; book.all.delete(st.token); }
    }

    async function run() {
      const looks = spec.some(x => x.look);
      const pictures = [], log = [], rounds = [], tries = spec.map(() => 0);
      const start = performance.now();
      let excluded = 0, attempts = 0, bestAttempt = 0, stop = '', uncertain = '';
      const elapsed = () => performance.now() - start - excluded;
      const left = () => budgetMs - elapsed();
      // Leave room to put a bad candidate back even if one of its tests never returns.
      const working = () => left() - (keepBest ? Math.min(1500, budgetMs / 4) : 0);
      const picture = async (when, remaining) => {
        const before = performance.now();
        const shot = await takePicture(when, pictures, keepBest ? remaining : undefined, keepBest, looks);
        if (!keepBest) excluded += performance.now() - before;
        return shot;
      };
      const observe = async (when, remaining) => {
        const shot = looks || (pic && when === 'before') ? await picture(when, remaining) : null;
        const out = [];
        for (const x of spec) out.push(await readOne(x, { left: remaining, shot, strict: keepBest }));
        return out;
      };
      const settle = async remaining => {
        if (settleMs > 0) await within(() => g().sleep(settleMs), remaining(), 'settling');
      };
      const evidence = rows => rows.map(({ name, ok, got, why, readOK, lookOK, error }) =>
        ({ name, ok, got: fmt(got), why, readOK, lookOK, error }));
      let results = await observe('before', left);
      if (keepBest && (results.some(r => r.unavailable) || pictures[0]?.error))
        uncertain = 'Baseline evidence unavailable; no fixes attempted.';

      while (!uncertain && results.some((r, i) => !r.ok && spec[i].fix)) {
        if (attempts >= maxAttempts) { stop = `stopped after ${maxAttempts} round(s) (maxAttempts)`; break; }
        if (working() <= 0) { stop = `no more time for fixes in the budget of ${budgetMs} ms`; break; }
        // Snapshot values, not aliases a fix might edit in place. Never use rounded report text for proof.
        let prior;
        if (keepBest) {
          try { prior = structuredClone(results.map(r => r.got)); }
          catch { uncertain = 'Cannot snapshot the readback; use plain values in read.'; break; }
          st.trial = { seen: new Set(), list: [], records: 0 };
        }
        attempts++;
        const round = { attempt: attempts, before: evidence(results), errors: [], unrecorded: [] };
        rounds.push(round);
        let fixed = 0;
        for (const [i, x] of spec.entries()) {
          const r = results[i];
          if (r.ok || !x.fix) continue;
          if (working() <= 0) { round.errors.push(`no time left for "${x.name}"`); break; }
          tries[i]++;
          const count = st.trial?.records;
          try {
            guard(st);
            const answer = await within(() => x.fix(r.got, attempts, { journal: j, want: x.want, why: r.why }),
              working(), `the fix of "${x.name}"`, st);
            if (keepBest && (answer === false || answer?.ok === false))
              throw new GtaError(answer?.reason || answer?.error || 'fix said no');
            fixed++;
            log.push(`round ${attempts}: tried "${x.name}" (${r.why})`);
          } catch (e) { round.errors.push(`fix of "${x.name}" ${e?.late ? 'ran out of budget' : 'threw'}: ${errText(e, 160)}`); }
          if (keepBest && st.trial.records === count) round.unrecorded.push(x.name);
          if (st.pending || keepBest && (round.errors.length || round.unrecorded.length)) break;
        }
        if (!st.pending && (fixed || st.trial?.list.length)) {
          try { await settle(working); } catch (e) { round.errors.push(errText(e)); }
        }
        for (const message of round.errors) log.push(`round ${attempts}: ${message}`);
        if (st.pending) {
          if (st.trial) { retain(st, st.trial); delete st.trial; }
          uncertain = 'A timed-out fix may still write; check the scene and retry undo after it settles.';
          results = results.map(r => ({ name: r.name, want: r.want, ok: false, why: uncertain }));
          round.accepted = false;
          break;
        }
        const candidate = await observe(`after round ${attempts}`, working);
        Object.assign(round, compare(results, candidate), { after: evidence(candidate) });
        if (!keepBest) { results = candidate; continue; }

        const trial = st.trial;
        round.accepted = !!round.gained.length && !round.lost.length && !round.missing.length &&
          !round.errors.length && !round.unrecorded.length;
        if (round.accepted) {
          retain(st, trial);
          delete st.trial;
          results = candidate;
          bestAttempt = attempts;
          log.push(`round ${attempts}: kept progress on ${round.gained.join(', ')}`);
          continue;
        }

        // Re-run the WHOLE spec on the restored scene. A resolved restore, or the same number
        // of passing checks, does not establish that the earlier result was recovered.
        log.push(`round ${attempts}: rejected (${round.lost.length ? 'lost ' + round.lost.join(', ') : 'no safe progress'})`);
        const restored = await restoreEntries(trial.list, st, left);
        const rollback = round.rollback = { ok: false, replayed: restored.undone, checked: restored.checked, failed: restored.failed };
        if (round.unrecorded.length) rollback.failed.push(`no journal record for ${round.unrecorded.join(', ')}; record before changing it`);
        if (!st.pending && trial.list.length) {
          try { await settle(left); } catch (e) { rollback.failed.push(errText(e)); }
        }
        const actual = await observe(`after rollback ${attempts}`, left);
        rollback.after = evidence(actual);
        for (const [i, r] of actual.entries()) {
          const initial = results[i];
          if (r.unavailable || r.readOK !== initial.readOK || r.lookOK !== initial.lookOK || !deepEq(r.got, prior[i]))
            rollback.failed.push(`"${r.name}" not restored: expected ${fmt(prior[i])}, got ${fmt(r.got)}${r.why ? ' (' + r.why + ')' : ''}`);
        }
        results = actual;
        rollback.ok = !rollback.failed.length;
        if (!rollback.ok) {
          // Explicit failed entries stay retryable without repeating successful callbacks.
          // If all callbacks claimed success but the scene differs, none is exonerated.
          retain(st, restored.keep.length ? { list: restored.keep } : trial);
          uncertain = 'Rollback not confirmed: ' + rollback.failed.join('; ') + '. Check the scene' +
            (st.list.length ? ' and retry undo to restore the original.' : '.');
        } else log.push(`round ${attempts}: rollback matched the supplied checks`);
        delete st.trial;
      }
      if (pic && !looks) {
        const shot = await picture('after', left);
        if (keepBest && shot.error && !uncertain) uncertain = 'Final picture unavailable: ' + shot.error;
      }
      if (stop || uncertain) log.push(stop || uncertain);
      const s = summarise(spec, results, tries);
      const byName = new Map(spec.map(x => [x.name, x]));
      const problems = s.failed.map(f => `"${f.name}" still looks wrong: wanted ${f.want}, the game shows ${f.got} (${f.why})${byName.get(f.name).fix ? '' : ', and there is no fix for it'}.`);
      if (uncertain) problems.push(uncertain);
      const ok = s.ok && !uncertain;
      return { ok, state: ok ? 'verified' : 'partial', passed: s.passed, failed: s.failed, attempts,
        elapsedMs: Math.round(elapsed()), pictures, undo: st.list.length || st.pending ? j.token : null,
        changes: j.entries(), wrong: problems.join(' ') || 'Everything matches the supplied checks.', log, rounds,
        ...(keepBest ? { bestAttempt } : {}) };
    }
  }

  // For want beside reads.looks. What cannot be told is not taken for right.
  const looksRight = r => r?.verdict === 'yes' ? { ok: true } : { ok: false, why: r?.verdict === 'no' ? r.wrong.join('; ') : `cannot tell: ${(r?.unsure || ['no judgment']).join('; ')}` };
  const journals = () => open().filter(st => st.list.length || st.pending).map(st => ({ token: st.token, label: st.label, changes: st.list.map(x => x.name) }));
  return { globals: { intent: { expect, correct, journal, undo, journals, reads, place, judge, looksRight } } };
}

// The picture checks stage themselves on open ground with no traffic, at noon; boxOn projects a region's corners.
const STAGE = `const stage = async () => { const p = await me.pos(); if (Math.hypot(p[0] + 3118.5, p[1] + 3378.4) > 150) { await me.goto("Boone Speedway"); } const was = await game.clock(); await game.setClock(12, 0); await cam.steady({ timeout: 8 }); return was; };
const boxOn = async corners => { const pts = await native.batch(corners.map(c => ({ name: "GET_SCREEN_COORD_FROM_WORLD_COORD", args: [c, { buf: 8 }, { buf: 8 }] }))); const xy = pts.map(p => [p.bufs[0].floats[0], p.bufs[1].floats[0]]); return [Math.min(...xy.map(p => p[0])), Math.min(...xy.map(p => p[1])), Math.max(...xy.map(p => p[0])), Math.max(...xy.map(p => p[1]))]; };`;
export const checks = [
  {
    name: 'keep a better camera distance when a later fix loses the subject',
    code: `let distance = 10;
const r = await intent.correct([
  { name: "closer", read: () => distance, want: { near: 2, tol: 0.1 },
    fix: (got, n, { journal }) => { journal.add("distance", () => { distance = got }); distance = n === 1 ? 5 : 2 } },
  { name: "subject in shot", read: () => distance >= 4, want: true }
], { keepBest: true, maxAttempts: 2, settleMs: 0 });
const kept = !r.ok && r.bestAttempt === 1 && distance === 5 && r.rounds[1].rollback.ok;
const u = await intent.undo(r.undo);
return kept && u.ok && distance === 10;`,
  },
  {
    name: 'correct a fake readback within the budget, report what stays wrong, undo',
    code: `let x = 0, colour = "red"; const was = { x, colour };
const j = intent.journal("fake");
const r = await intent.correct([
  { name: "x near 10", read: async () => x, want: { near: 10, tol: 0.5 }, fix: async (got) => { j.add("x", () => { x = was.x }); x += (10 - got) * 0.7 } },
  { name: "colour blue", read: async () => colour, want: "blue", fix: async () => { j.add("colour", () => { colour = was.colour }); colour = "blue" } },
  { name: "never fixable", read: async () => 1, want: v => v > 5 },
], { budgetMs: 3000, maxAttempts: 5, settleMs: 0, journal: j });
const fixedThenUndone = r.passed.includes("x near 10") && r.passed.includes("colour blue") && r.failed.length === 1 && /never fixable/.test(r.wrong);
const u = await intent.undo(r.undo);
const e = await intent.expect([{ name: "angle", read: async () => 355, want: { angle: 5, tol: 15 } }, { name: "pos", read: async () => [0, 0, 0], want: { near: [3, 4, 0], tol: 1 } }]);
log(r.attempts, r.wrong);
return fixedThenUndone && r.attempts >= 2 && x === 0 && colour === "red" && u.ok && u.undone.length === 2 && e.passed[0] === "angle" && /5 m away/.test(e.failed[0].why);`,
  },
  {
    name: 'correct keeps a journal passed in, refuses an undone one, and judges strictly',
    code: `const j = intent.journal("kept");
const r = await intent.correct([{ name: "already right", read: async () => 1, want: 1, fix: async () => {} }], { journal: j, settleMs: 0 });
let n = 0; j.add("n", () => { n = 0 }); n = 5;
const u = await intent.undo(j.token);
let refused = false; try { j.add("late", () => {}) } catch (e) { refused = /undone already/.test(e.message) }
let noToken = false; try { await intent.undo(undefined) } catch (e) { noToken = /literal "all"/.test(e.message) }
let unknown = false; try { await intent.undo("undo:nope") } catch (e) { unknown = /no journal/.test(e.message) }
const J = intent.judge;
const strict = !J(NaN, { min: 150 }).ok && !J(NaN, { angle: 0 }).ok && !J([1, 2], "1,2").ok && !J(1, "1x").ok && J(123, "0x7b").ok && !J(true, "true").ok && !J(null, "null").ok && !J([1, 2, 3], { near: [1, 2, 3, 4] }).ok && J([1, 2, 50], { near: [1, 2] }).ok;
let dup = false; try { await intent.expect([{ name: "a", read: async () => 1, want: 1 }, { name: "a", read: async () => 1, want: 1 }]) } catch (e) { dup = /named "a"/.test(e.message) }
let mixed = false; try { await intent.expect([{ name: "m", read: async () => 1, want: { min: 0, near: 1 } }]) } catch (e) { mixed = /mixes/.test(e.message) }
const t = await intent.expect([{ name: "throws", read: async () => 1, want: v => v.a.b }, { name: "truthy", read: async () => [1], want: v => v.length }]);
log(r.undo, u, refused, noToken, unknown, strict, dup, mixed, t.failed);
return r.ok && r.undo === null && u.ok && u.undone[0] === "n" && n === 0 && refused && noToken && unknown && strict && dup && mixed && /test threw/.test(t.failed[0]?.why) && t.passed.includes("truthy");`,
  },
  {
    name: 'correct undoes a vehicle look through journal.vehicle',
    code: `let look = { paint: "red" }; const restored = [];
const car = { handle: "0xfake:0x1",
  snapshot: async () => ({ ok: true, state: "verified", value: { snapshot: { slots: { ...look }, parts: [] } } }),
  restore: async (s) => { restored.push(s); look = { ...s.slots }; return { ok: true, state: "verified" } } };
const r = await intent.correct([{ name: "car blue", read: async () => look.paint, want: "blue", fix: async (got, n, { journal }) => { await journal.vehicle(car); await journal.vehicle(car); look = { paint: "blue" } } }], { settleMs: 0 });
const blue = look.paint === "blue";
const u = await intent.undo(r.undo);
const bad = { handle: "0xfake:0x2", snapshot: async () => ({ ok: false, reason: "no kit" }), restore: async () => ({ ok: true }) };
const j = intent.journal("bad"); let refused = false; try { await j.vehicle(bad) } catch (e) { refused = /could not be read/.test(e.message) }
log(r.changes, u, restored);
return r.ok && blue && r.changes.length === 1 && u.ok && look.paint === "red" && restored.length === 1 && refused && j.entries().length === 0;`,
  },
  {
    name: 'correct judges the picture with look',
    image: true,
    code: `let lit = false; const seen = [];
const r = await intent.correct([{ name: "lamp lit in the picture", look: async (pic, { colourIn }) => { seen.push(!!pic && !pic.error); return lit || { ok: false, why: "lamp dark" } }, fix: async () => { lit = true } }], { settleMs: 0, maxAttempts: 2 });
log(r.pictures, r.log, r.wrong);
return r.ok && r.attempts === 1 && seen.length === 2 && seen.every(Boolean) && r.pictures.length === 2 && !("data" in r.pictures[0]);`,
  },
  {
    name: 'move the player to an intended spot through the journal and undo it',
    changes: true,
    code: `const start = await me.pos(); const to = [start[0] + 2, start[1], start[2]];
const r = await intent.correct([{ name: "player 2 m east", read: intent.reads.pos(me), want: { near: to, tol: 1 }, fix: async (got, n, { journal }) => { await journal.entity(me); await intent.place(me, to); } }], { budgetMs: 4000, settleMs: 100 });
const u = await intent.undo(r.undo); await sleep(100);
const back = await me.distance(start);
log(r.attempts, r.wrong, back);
return r.ok && r.attempts === 1 && u.ok && back < 1;`,
  },
  // The same loop on the game itself: a real thing moved 2 m, a part that stays wrong, the original put back.
  {
    name: 'in the game: a panel is moved 2 m into place, a turn that falls short is reported with what remains, and undo puts it back',
    in: ['game'], changes: true,
    code: `const f0 = await spatial.axes(me);
const panel = await spawn.model("prop_am_shopfront_01b", { at: f0.toWorld([0, 9, 0.1]) });
let r, mid, u, back, start, h0, to, wantH;
try {
  await panel.freeze(true); await sleep(500);
  start = await panel.pos(); h0 = await panel.heading();
  to = [start[0] + 2, start[1], start[2]]; wantH = (h0 + 90) % 360;
  r = await intent.correct([
    { name: "panel 2 m east", read: intent.reads.pos(panel), want: { near: to, tol: 0.25 },
      fix: async (got, n, { journal }) => { await journal.entity(panel); await intent.place(panel, to); } },
    { name: "panel turned 90 degrees", read: intent.reads.heading(panel), want: { angle: wantH, tol: 5 },
      fix: async (got, n, { journal }) => { await journal.entity(panel); await intent.place(panel, await panel.pos(), (got + 25) % 360); } },
  ], { budgetMs: 8000, maxAttempts: 2, settleMs: 150 });
  mid = { off: await panel.distance(to), heading: await panel.heading() };
  u = await intent.undo(r.undo); await sleep(200);
  back = { off: await panel.distance(start), heading: await panel.heading() };
} finally { await panel.delete(); }
log({ ok: r.ok, state: r.state, passed: r.passed, failed: r.failed, attempts: r.attempts, wrong: r.wrong, mid, undo: u, back });
const left = r.failed[0];
return r.ok === false && r.state === "partial" && r.passed.join() === "panel 2 m east" && r.failed.length === 1 && left.name === "panel turned 90 degrees"
  && /4\\d° off/.test(left.why) && r.attempts === 2 && /still looks wrong/.test(r.wrong) && mid.off < 0.25 && Math.abs(mid.heading - (h0 + 50) % 360) < 2
  && u.ok && u.failed.length === 0 && back.off < 0.1 && Math.abs(((back.heading - h0 + 540) % 360) - 180) < 1;`,
  },
  {
    name: 'in the game: a check that measures the captured picture fails before the fix, passes after it, and the picture is the same again after undo',
    in: ['game'], changes: true, image: true,
    code: `STAGE
const was = await stage(); const car = await spawn.vehicle("sultan", { inside: false }); let r, u, restored, applied, base = null, first = null, box; const seen = [];
try {
  await sleep(1200);
  await car.paint("white"); await sleep(700);
  await cam.lookAt(car, { distance: 6, angleDeg: 40, height: 1.4 }); await sleep(700);
  box = (await spatial.inShot([car], { occlusion: false }))[0].screenBox; const control = [0.02, 0.75, 0.22, 0.98];
  r = await intent.correct([{ name: "the car reads pink in the picture",
    look: async (pic, { colourIn }) => { const c = colourIn(box, "#DB2C7B"), k = colourIn(control, "#DB2C7B"); if (base === null) { base = c.fraction; first = pic; } seen.push([c.fraction, k.fraction]);
      return c.fraction >= base + 0.04 ? true : { ok: false, why: Math.round(c.fraction * 100) + "% of the car's box is pink" }; },
    fix: async (got, n, { journal }) => { await journal.vehicle(car); await car.paint("#DB2C7B"); } }],
    { picture: true, settleMs: 900, maxAttempts: 3, budgetMs: 20000 });
  const last = r.pictures[r.pictures.length - 1];
  applied = { car: vision.diff(first, last.saved, box, { colour: "#DB2C7B" }), control: vision.diff(first, last.saved, control).fraction };
  u = await intent.undo(r.undo); await sleep(900);
  const after = await shot({ format: "png", maxWidth: 640, overlay: false, fresh: true, save: (await capture.status()).outDir + "/correct-look-restored.png" });
  restored = { pink: vision.colourIn(after.saved, box, "#DB2C7B").fraction, changed: vision.diff(first, after.saved, box).fraction, file: after.saved };
} finally { await cam.release().catch(() => {}); await car.delete(); await game.setClock(was.hours, was.minutes); }
const shown = seen[seen.length - 1];
log({ box, seen, weather: await game.weather().catch(() => null), ok: r.ok, attempts: r.attempts, pictures: r.pictures.map(p => [p.when, p.saved, p.mimeType]), applied, undo: u, restored });
return r.ok === true && r.attempts <= 2 && seen[0][0] < 0.02 && shown[0] >= seen[0][0] + 0.04 && shown[1] <= seen[0][1] + 0.005
  && r.pictures.length >= 2 && r.pictures.every(p => p.mimeType === "image/png" && !!p.saved) && r.pictures[0].when === "before"
  && applied.car.fraction >= 0.02 && applied.car.changed >= 800 && applied.control < 0.005 && !!applied.car.changedBox
  && applied.car.changedBox[0] >= box[0] - 0.02 && applied.car.changedBox[2] <= box[2] + 0.02 && applied.car.changedBox[1] >= box[1] - 0.02 && applied.car.changedBox[3] <= box[3] + 0.02
  && u.ok && u.failed.length === 0 && u.checked.length === 1 && restored.pink <= seen[0][0] + 0.01 && restored.changed < 0.02;`.replace('STAGE', STAGE),
  },
  {
    name: 'in the game: a scene of a car and three panels is corrected with keepBest: a round that knocks one part away is rolled back, the next is kept, and undo restores every part and the picture',
    in: ['game'], changes: true, image: true,
    code: `STAGE
const was = await stage(); const car = await spawn.vehicle("sultan", { inside: false }); const made = []; let r, u, fin, back, first = null, box, start; const seen = [];
try {
  await sleep(1500);
  const f = await spatial.axes(car), h = await car.heading();
  const mk = async l => { const e = await spawn.model("prop_am_shopfront_01b", { at: f.toWorld(l), heading: h }); await e.freeze(true); made.push(e); return e; };
  const A = await mk([5.5, 0.5, -0.4]), B = await mk([-5.5, 2, -0.4]), C = await mk([0, 7, -0.4]);
  const toA = f.toWorld([3.5, 0, -0.4]), toB = f.toWorld([-3.5, 0, -0.4]);
  await cam.lookAt(f.toWorld([0, 2, 0.8]), { pos: f.toWorld([0, -13, 4.5]) }); await sleep(800);
  start = { A: await A.pos(), B: await B.pos() };
  box = await boxOn((await spatial.regions(C)).regions.find(x => x.role === "glass").corners);
  r = await intent.correct([
    { name: "panel A stands 3.5 m right of the car", read: intent.reads.pos(A), want: { near: toA, tol: 0.3 },
      fix: async (got, n, { journal }) => { await journal.entity(A); await intent.place(A, toA, h); } },
    { name: "panel B stands 3.5 m left of the car", read: intent.reads.pos(B), want: { near: toB, tol: 0.3 },
      // A clumsy first try: it puts B right and knocks panel A 6 m away.
      fix: async (got, n, { journal }) => { await journal.entity(B); await intent.place(B, toB, h); if (n === 1) { await journal.entity(A); await intent.place(A, f.toWorld([9.5, 3, -0.4]), h); } } },
    { name: "the far panel's glass reads pink in the picture",
      // Sunlit tinted glass renders warmer than the named colour (about 30 degrees of hue off at noon): 40 keeps the reading steady.
      look: async (pic, { colourIn }) => { first ||= pic; const c = colourIn(box, "pink", { hueDeg: 40 }); seen.push(c.fraction); return c.fraction >= 0.3 ? true : { ok: false, why: Math.round(c.fraction * 100) + "% of its glass box is pink" }; },
      fix: async (got, n, { journal }) => { journal.add("glass of the far panel", async () => (await C.restoreMaterials()).state === "verified"); await C.setMaterial({ shader: "glass", color: "pink" }); } },
    { name: "the car stays in frame", read: async () => (await spatial.inShot([car], { occlusion: false }))[0].coverage, want: { min: 0.02 } },
  ], { keepBest: true, maxAttempts: 3, budgetMs: 40000, settleMs: 500, picture: true });
  fin = { A: await A.distance(toA), B: await B.distance(toB) };
  u = await intent.undo(r.undo); await sleep(600);
  const after = await shot({ format: "png", maxWidth: 640, overlay: false, fresh: true, save: (await capture.status()).outDir + "/correct-scene-restored.png" });
  back = { A: await A.distance(start.A), B: await B.distance(start.B), pink: vision.colourIn(after.saved, box, "pink", { hueDeg: 40 }).fraction, changed: vision.diff(first, after.saved).fraction, overrides: (await materials.overrides()).count };
} finally { await cam.release().catch(() => {}); for (const e of made) await e.delete().catch(() => {}); await car.delete(); await game.setClock(was.hours, was.minutes); }
const rounds = r.rounds.map(x => ({ attempt: x.attempt, accepted: x.accepted, gained: x.gained, lost: x.lost, rollback: x.rollback && { ok: x.rollback.ok, replayed: x.rollback.replayed.length } }));
log({ ok: r.ok, attempts: r.attempts, bestAttempt: r.bestAttempt, passed: r.passed, wrong: r.wrong, rounds, seen, fin, pictures: r.pictures.map(p => [p.when, p.saved]), undo: u, back });
return r.ok === true && r.attempts === 2 && r.bestAttempt === 2 && r.passed.length === 4
  && rounds[0].accepted === false && rounds[0].lost.join() === "panel A stands 3.5 m right of the car" && rounds[0].rollback.ok === true && rounds[0].rollback.replayed >= 3
  && rounds[1].accepted === true && rounds[1].lost.length === 0 && rounds[1].gained.length === 3
  && fin.A < 0.3 && fin.B < 0.3 && seen[0] < 0.05 && seen[seen.length - 1] >= 0.3
  && u.ok && u.failed.length === 0 && back.A < 0.1 && back.B < 0.1 && back.pink < 0.05 && back.changed < 0.02 && back.overrides === 0;`.replace('STAGE', STAGE),
  },
];
