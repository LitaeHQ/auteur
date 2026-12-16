// Intent checking and correction (roadmap item 3): compare what a scene should be with what the game reads back,
// fix the parts that are wrong, read again, within a time budget; every change goes through an undo journal, and the
// answer says in plain words what still looks wrong.
//
// An expectation: { name, read: async () => value, want, look?: async (picture, ctx) => bool | { ok, why },
//   fix?: async (actual, attempt, ctx) => void }; read and want can be left out when look is given.
//   want: a value (deep equal; numbers within 1e-6, a number equals a numeric string or BigInt of the same integer),
//   a predicate (v => verdict), { near, tol } (number or [x,y,z]; a 2-part near compares x, y only), { min, max },
//   or { angle, tol } (degrees, wraps round 360). A verdict is true, { ok, why }, text (a failure reason), or any
//   other value: truthy passes, falsy fails.

export const api = [
  {
    name: 'intent.expect',
    sig: 'await intent.expect(spec)',
    returns: '{ ok, passed: [name], failed: [{ name, want, got, why }], results: [{ name, ok, got, want, why }] }',
    tags: ['intent', 'expect', 'verify', 'check', 'readback', 'compare', 'what looks wrong', 'assert scene'],
    summary: 'Reads every expectation of spec once and compares it with what is wanted. Each expectation is { name, read: async () => value, want } where want is a value (deep equal, no text coercion), a predicate function (may be async; true / { ok, why } / text = failure reason / other truthy passes), { near, tol } (a number or [x, y, z] within tol, metres for positions; [x, y] compares x, y only), { min, max }, or { angle, tol } (degrees, wrapping round 360); NaN fails every number shape. An expectation may instead (or also) have look: async (picture, { got, vision, colourIn }) => bool | { ok, why }, judged on a picture of the game (picture.data is base64 JPEG, picture.saved its file; colourIn(box, colour) calls vision.colourIn on it when the vision module is there). Names must differ. A read that throws counts as failed with the error as why; a test that throws says "test threw". intent.reads has ready-made reads (pos, heading, health, inShot, ...).',
    example: 'const r = await intent.expect([{ name: "player healthy", read: intent.reads.health(me), want: { min: 150 } }, { name: "facing north", read: intent.reads.heading(me), want: { angle: 0, tol: 20 } }]); return r.failed;',
  },
  {
    name: 'intent.correct',
    sig: 'await intent.correct(spec, { budgetMs = 8000, maxAttempts = 3, picture = false, settleMs = 150 } = {})',
    returns: '{ ok, passed: [name], failed: [{ name, want, got, why, attempts }], attempts, elapsedMs, pictures: [{ when, via, saved? }], undo: token, wrong: "plain words", log: [...] }',
    tags: ['intent', 'correct', 'fix', 'adjust', 'retry', 'until right', 'verify and fix', 'self correct', 'what looks wrong', 'compare with picture'],
    summary: 'The check-and-fix loop: read all expectations, call fix(actual, attempt, { journal, want, why }) for each failing one that has a fix, wait settleMs, read again, and repeat until all pass, maxAttempts rounds are done or budgetMs runs out (each read and fix is raced against what is left of the budget; pictures do not count against it). A round where every fix threw still counts and the loop goes on. Fixes should record what they change first (journal.entity(e), journal.vehicle(v), journal.add(name, restore)) so intent.undo(token) puts everything back; the answer\'s undo is that token, or null when nothing was recorded. Pass journal: j to collect into your own journal (it is never dropped by correct). picture: true takes one shot() before and one after. Expectations with look are judged on a picture taken before and after every round (so keep maxAttempts small: a script attaches at most 12 pictures). wrong is a sentence per failing part: what was wanted, what the game showed and why.',
    example: 'const car = (await world.vehicles(30))[0]; const to = await me.pos(); const r = await intent.correct([{ name: "car beside me", read: intent.reads.pos(car), want: { near: [to[0] + 3, to[1], to[2]], tol: 1.5 }, fix: async (got, n, { journal }) => { await journal.entity(car); await intent.place(car, [to[0] + 3, to[1], to[2]]); } }], { budgetMs: 5000 }); await intent.undo(r.undo); return r;',
  },
  {
    name: 'intent.journal',
    sig: 'intent.journal(label?) -> { token, entity(e), vehicle(v), add(name, restore), entries() }  |  await intent.undo(token | "all")  |  intent.journals()',
    returns: 'journal: { token, entries() }; undo: { undone: [name], failed: [name: why], token }',
    tags: ['undo', 'journal', 'rollback', 'put back', 'restore', 'revert a fix', 'intent'],
    summary: 'An undo journal for changes made while correcting a scene. entity(e) records its position and heading (put back with SET_ENTITY_COORDS_NO_OFFSET and SET_ENTITY_HEADING), vehicle(v) its whole look (Vehicle.snapshot, put back with Vehicle.restore), add(name, restore) any other undo as a function. The first record of the same thing wins, so repeated fixes still undo to the state before the first; a record whose state cannot be read throws and records nothing. intent.undo replays a journal newest first and closes it (recording into it afterwards throws); entries whose undo fails stay, so undo can be called again. The token must be a journal token or the literal "all" (anything else throws); "all" undoes every journal still open in this language host. intent.journals() lists open journals with records.',
    example: 'const j = intent.journal("move"); await j.entity(me); const [x, y, z] = await me.pos(); await intent.place(me, [x + 2, y, z]); const u = await intent.undo(j.token); return u;',
  },
  {
    name: 'intent.place',
    sig: 'intent.reads.pos(e) | heading(e) | health(e) | model(e) | attachedTo(e) | speed(e) | inShot(e) | native(name, ...args)  |  await intent.place(e, [x, y, z], heading?)',
    returns: 'async () => value, for an expectation\'s read',
    tags: ['readback', 'read', 'intent', 'expect', 'in shot', 'visible', 'on screen'],
    summary: 'Ready-made reads for expectations: pos ([x, y, z], metres), heading (degrees), health, model (hash), attachedTo (handle or 0), speed (m/s), inShot (true when the entity is on screen: spatial.inShot when that module is present, else IS_ENTITY_ON_SCREEN), native(name, ...args) any getter. intent.place(e, pos, heading) moves an entity exactly (a typical fix).',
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
    const d = Math.abs((((got - want.angle) % 360) + 540) % 360 - 180);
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

// Journals outlive one script (install runs per script; the engine stays), so they are kept per engine: another
// host process, or another engine in this one, never sees or undoes them.
const BOOKS = new WeakMap();
const NO_ENGINE = {};
const MAX_CLOSED = 200;

// Runs p, or gives up after ms (the work itself cannot be stopped; it is only no longer waited for).
const within = (p, ms, what) => {
  let t;
  const late = new Promise((_, no) => { t = setTimeout(() => no(Object.assign(new Error(`${what} took longer than the ${Math.round(ms)} ms left in the budget`), { late: true })), Math.max(0, ms)); });
  return Promise.race([Promise.resolve(p), late]).finally(() => clearTimeout(t));
};

export function install({ globals, GtaError, handleOf, E }) {
  const g = () => globals;
  const nat = (name, ...args) => g().native[name](...args);
  const asHandle = async e => {
    if (handleOf && e && typeof e === 'object') { try { return String(await handleOf(e)); } catch { /* a plain object */ } }
    return String(e?.handle ?? e);
  };
  const key0 = E || NO_ENGINE;
  if (!BOOKS.has(key0)) BOOKS.set(key0, { all: new Map(), next: 1 });
  const book = BOOKS.get(key0);
  const open = () => [...book.all.values()].filter(st => !st.closed);
  const forget = () => {
    const closed = [...book.all.values()].filter(st => st.closed);
    for (const st of closed.slice(0, Math.max(0, closed.length - MAX_CLOSED))) book.all.delete(st.token);
  };

  function journal(label = 'changes') {
    const token = 'undo:' + book.next++;
    const st = { token, label: String(label), list: [], seen: new Set(), closed: false };  // list: { name, key, restore }
    book.all.set(token, st);
    const alive = what => {
      if (st.closed) throw new GtaError(`journal ${token} was undone already: ${what} would never be undone. Start a new intent.journal().`);
    };
    const add = (name, restore, key = name) => {
      alive(`"${name}"`);
      if (typeof restore !== 'function') throw new GtaError('journal.add(name, restore): restore must be a function');
      if (st.seen.has(key)) return false;
      st.seen.add(key); st.list.push({ name, key, restore });
      return true;
    };
    return {
      token, label: st.label,
      add: (name, restore) => add(String(name), restore),
      async entity(e) {
        alive('this entity');
        const h = await asHandle(e);
        const key = 'entity:' + h;
        if (st.seen.has(key)) return false;
        const [pos, heading] = await g().native.batch([['GET_ENTITY_COORDS', e, false], ['GET_ENTITY_HEADING', e]]);
        if (!Array.isArray(pos) || pos.length < 3 || !pos.slice(0, 3).every(finite) || !finite(heading))
          throw new GtaError(`journal.entity: could not read where ${h} is (got ${fmt(pos)}, heading ${fmt(heading)}); nothing recorded`);
        const at = pos.slice(0, 3);
        return add(`place of ${h}`, async () => place(e, at, heading), key);
      },
      async vehicle(v) {
        alive('this vehicle');
        if (!v || typeof v.snapshot !== 'function' || typeof v.restore !== 'function') throw new GtaError('journal.vehicle(v): v must be a Vehicle (snapshot and restore)');
        const hv = await asHandle(v), key = 'vehicle:' + hv;
        if (st.seen.has(key)) return false;
        const snap = await v.snapshot();
        if (!snap || snap.ok === false) throw new GtaError(`journal.vehicle: the look of ${hv} could not be read${snap?.reason || snap?.error ? ` (${snap.reason || snap.error})` : ''}; nothing recorded`);
        const look = snap.value ?? snap;
        if (!look || typeof look !== 'object') throw new GtaError(`journal.vehicle: the snapshot of ${hv} is empty; nothing recorded`);
        return add(`look of vehicle ${hv}`, async () => {
          const r = await v.restore(look);
          if (r && r.ok === false) throw new Error(r.reason || r.error || 'Vehicle.restore said no');
          return r;
        }, key);
      },
      entries: () => st.list.map(x => x.name),
      get closed() { return st.closed; },
    };
  }

  // Replays one journal newest first. What fails to undo stays in the journal (it stays open), so it can be tried again.
  async function replay(st, undone, failed) {
    const keep = [];
    for (const x of [...st.list].reverse()) {
      try { await x.restore(); undone.push(x.name); } catch (e) { failed.push(`${x.name}: ${errText(e)}`); keep.unshift(x); }
    }
    st.list = keep;
    st.seen = new Set(keep.map(x => x.key));
    if (!keep.length) st.closed = true;
  }

  async function undo(token) {
    if (typeof token !== 'string') throw new GtaError(`intent.undo: pass a token from intent.correct/journal or the literal "all" (got ${fmt(token)}${token === null ? ': intent.correct recorded nothing, so there is nothing to undo' : ''})`);
    const undone = [], failed = [];
    if (token === 'all') {
      for (const st of open().reverse()) await replay(st, undone, failed);
    } else {
      const st = book.all.get(token);
      if (!st) throw new GtaError(`intent.undo: no journal ${JSON.stringify(token)}; pass a token from intent.correct/journal or the literal "all"`);
      if (st.closed) failed.push(`${token}: undone already`);
      else await replay(st, undone, failed);
    }
    forget();
    return { token, undone, failed, ok: !failed.length };
  }

  async function place(e, [x, y, z], heading) {
    const calls = [['SET_ENTITY_COORDS_NO_OFFSET', e, [x, y, z], false, false, false]];
    if (typeof heading === 'number') calls.push(['SET_ENTITY_HEADING', e, heading]);
    await g().native.batch(calls);
    return { pos: [x, y, z], heading };
  }

  const reads = {
    pos: e => async () => nat('GET_ENTITY_COORDS', e, false),
    heading: e => async () => nat('GET_ENTITY_HEADING', e),
    health: e => async () => nat('GET_ENTITY_HEALTH', e),
    model: e => async () => nat('GET_ENTITY_MODEL', e),
    attachedTo: e => async () => nat('GET_ENTITY_ATTACHED_TO', e),
    speed: e => async () => nat('GET_ENTITY_SPEED', e),
    inShot: e => async () => {
      const sp = g().spatial;
      if (sp && typeof sp.inShot === 'function') {
        const r = await sp.inShot(e);
        const row = Array.isArray(r) ? r[0] : (r?.value?.[0] ?? r?.results?.[0] ?? r?.entities?.[0] ?? r);
        return typeof row === 'object' && row !== null ? !!(row.onScreen ?? row.inShot ?? row.visible) : !!row;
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
  async function readOne(x, { ms = Infinity, shot } = {}) {
    const base = { name: x.name, want: 'want' in x ? x.want : 'the picture to pass its look' };
    let got, ok = true, why;
    if (typeof x.read === 'function') {
      try { got = await (ms === Infinity ? x.read() : within(x.read(), ms, 'the read')); }
      catch (e) { return { ...base, ok: false, got: undefined, why: 'read failed: ' + errText(e) }; }
      if (typeof x.want === 'function') {
        try { ({ ok, why } = verdict(await x.want(got))); } catch (e) { ok = false; why = 'test threw: ' + errText(e); }
      } else ({ ok, why } = judge(got, x.want));
    }
    if (x.look) {
      let lk;
      if (!shot || shot.error) lk = { ok: false, why: 'no picture to look at' + (shot?.error ? ': ' + shot.error : '') };
      else {
        try { lk = verdict(await (ms === Infinity ? x.look(shot, lookCtx(x, got, shot)) : within(x.look(shot, lookCtx(x, got, shot)), ms, 'the look'))); }
        catch (e) { lk = { ok: false, why: 'look threw: ' + errText(e) }; }
      }
      if (!lk.ok) why = why ? `${why}; the picture: ${lk.why}` : `the picture: ${lk.why}`;
      ok = ok && lk.ok;
      if (typeof x.read !== 'function') got = lk.ok ? 'a picture that passes' : 'a picture that does not';
    }
    return { ...base, ok, got, ...(ok ? {} : { why }) };
  }
  // What a look gets besides the picture: the read value (if any), and the vision module when it is installed.
  const lookCtx = (x, got, shot) => {
    const vision = g().vision;
    return { got, want: x.want, vision, colourIn: vision && typeof vision.colourIn === 'function' ? (box, colour) => vision.colourIn(shot, box, colour) : undefined };
  };

  async function expect(spec) {
    validate(spec);
    const shot = spec.some(x => x.look) ? await takePicture('now', []) : null;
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
  let shots = 0;
  async function takePicture(when, pictures) {
    let rec;
    try {
      const os = await import('node:os'), path = await import('node:path'), fs = await import('node:fs');
      const dir = path.join(os.tmpdir(), 'auteur-intent');
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, `${process.pid}-${Date.now()}-${++shots}.jpg`);
      const s = (await g().shot({ maxWidth: 960, quality: 75, save: file })) || {};
      rec = { when, via: s.via, ...(s.width ? { width: s.width, height: s.height } : {}) };
      const saved = s.saved || (fs.existsSync(file) ? file : null);
      if (saved) { rec.saved = saved; rec.data = fs.readFileSync(saved).toString('base64'); rec.mimeType = 'image/jpeg'; }
    } catch (e) { rec = { when, error: errText(e, 160) }; }
    pictures.push(Object.fromEntries(Object.entries(rec).filter(([k]) => k !== 'data')));
    return rec;
  }

  async function correct(spec, { budgetMs = 8000, maxAttempts = 3, picture: pic = false, settleMs = 150, journal: jr } = {}) {
    validate(spec);
    let st, j;
    if (jr !== undefined) {
      st = jr && book.all.get(jr.token);
      if (!st) throw new GtaError('intent.correct: journal must be one from intent.journal()');
      if (st.closed) throw new GtaError(`intent.correct: journal ${jr.token} was undone already; start a new intent.journal()`);
      j = jr;
    } else { j = journal('intent.correct'); st = book.all.get(j.token); }
    const looks = spec.some(x => x.look);
    const pictures = [], log = [], tries = spec.map(() => 0);
    // Pictures: with looks, one per pass (the 'before' one, then one after each round's fixes); with picture: true
    // and no looks, one before and one after. They are taken outside the budget.
    let shot = pic || looks ? await takePicture('before', pictures) : null;
    let spent = 0, t = Date.now();
    const lap = () => { spent += Date.now() - t; t = Date.now(); };
    const left = () => { lap(); return budgetMs - spent; };
    const readAll = async () => {
      const out = [];
      for (const x of spec) out.push(await readOne(x, { ms: Math.max(1, left()), shot: looks ? shot : null }));
      return out;
    };
    let results = await readAll();
    let attempts = 0, why = '';
    const fixable = () => results.some((r, i) => !r.ok && spec[i].fix);
    while (fixable()) {
      if (attempts >= maxAttempts) { why = `stopped after ${maxAttempts} round(s) (maxAttempts)`; break; }
      if (left() <= 0) { why = `the budget of ${budgetMs} ms ran out`; break; }
      attempts++;
      let fixed = 0, threw = 0, outOfTime = false;
      for (let i = 0; i < spec.length; i++) {
        const r = results[i], x = spec[i];
        if (r.ok || !x.fix) continue;
        const ms = left();
        if (ms <= 0) { log.push(`round ${attempts}: budget ran out before fixing "${r.name}"`); outOfTime = true; break; }
        tries[i]++;
        try { await within(x.fix(r.got, attempts, { journal: j, want: x.want, why: r.why }), ms, `the fix of "${r.name}"`); fixed++; log.push(`round ${attempts}: fixed "${r.name}" (${r.why})`); }
        catch (e) { threw++; log.push(`round ${attempts}: fix of "${r.name}" ${e?.late ? 'ran out of budget' : 'threw'}: ${errText(e, 160)}`); }
      }
      if (!fixed && !outOfTime) log.push(`round ${attempts}: every fix threw (${threw}); trying again while rounds and budget last`);
      if (fixed && settleMs > 0) { const ms = left(); if (ms > 0) await g().sleep(Math.min(settleMs, ms)); }
      if (outOfTime && !fixed) { why = `the budget of ${budgetMs} ms ran out`; break; }
      lap();
      if (looks) shot = await takePicture(`after round ${attempts}`, pictures);
      t = Date.now();
      // Re-read everything: a fix can break another part.
      results = await readAll();
    }
    lap();
    if (why) log.push(why);
    if (pic && !looks) await takePicture('after', pictures);
    const s = summarise(spec, results, tries);
    const byName = new Map(spec.map(x => [x.name, x]));
    const wrong = s.failed.length
      ? s.failed.map(f => `"${f.name}" still looks wrong: wanted ${f.want}, the game shows ${f.got} (${f.why})${byName.get(f.name).fix ? '' : ', and there is no fix for it'}.`).join(' ')
      : 'Everything matches what was intended.';
    // A journal correct() made and nothing went into is closed and dropped; a journal passed in stays the caller's.
    if (jr === undefined && !st.list.length) { st.closed = true; book.all.delete(st.token); }
    return { ok: s.ok, passed: s.passed, failed: s.failed, attempts, elapsedMs: spent, pictures, undo: st.list.length ? j.token : null, changes: j.entries(), wrong, log };
  }

  const journals = () => open().filter(st => st.list.length).map(st => ({ token: st.token, label: st.label, changes: st.list.map(x => x.name) }));
  return { globals: { intent: { expect, correct, journal, undo, journals, reads, place, judge } } };
}

export const checks = [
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
const car = { handle: "0xfake:0x1", snapshot: async () => ({ ok: true, value: { ...look } }), restore: async (s) => { restored.push(s); look = { ...s }; return { ok: true } } };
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
];
