// Readiness is an observation, never a lease or permission to run a plan.
// A successful status read is weaker than a player pose, which is not a picture.
import { createHash } from 'node:crypto';
import { commandEntry } from '../scene-routes.mjs';

export const api = [{
  name: 'game.readiness',
  sig: 'await game.readiness(goalOrCalls?, { readOnly = false, requireUndo = false, fixture } = {})',
  returns: '{ state, source, phase, liveWorldObserved, executed: false, plan, missing, probes, evidence, issues, next, limits }',
  required: ['state', 'source', 'liveWorldObserved', 'executed', 'issues', 'next'],
  tags: ['readiness', 'status', 'connected', 'unreachable', 'support', 'missing', 'requirements', 'prerequisites', 'preflight', 'troubleshoot'],
  summary: 'Read-only diagnostic, not permission to start a take. An exact standalone stage.motionTake or practical.take can explain documented prerequisites even when game.plan has no reviewed composition; it does not then probe the game. Check the session, or add a game.plan brief or 1–8 call names to check dependencies, camera and capture needs. No action, camera acquisition or image capture. Read phase with source: a player-readable fixture or simulator never sets liveWorldObserved. observed means matching live status and player pose, NOT Story Mode, permission or success. Offline plans skip live probes. fixture:{status,survey,camera,capture,capabilities} uses supplied data, not game reads. Inspect issues, next and plan.steps.',
  example: 'return await game.readiness(["materials.palette", "cam.orbit"])',
}];

const positive = n => Number.isSafeInteger(n) && n > 0;
const count = n => Number.isSafeInteger(n) && n >= 0 ? n : null;
const record = x => x && typeof x === 'object' && !Array.isArray(x);
const runtime = b => b === true ? 'simulator' : b === false ? 'game' : 'unknown';
const clockOK = t => typeof t === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(t);
// Same identity as world.survey. Do not copy raw process metadata or local paths to the report.
function identity(h) {
  if (!positive(h?.pid) || !positive(h.game_build) || typeof h.instance !== 'string' || !h.instance ||
      typeof h.simulator !== 'boolean') return null;
  return createHash('sha256').update(JSON.stringify([h.pid,h.instance,h.game_build,h.simulator])).digest('hex').slice(0,32);
}

function dependencies(plan) {
  const calls = new Set([...plan.preflight, ...plan.steps.flatMap(x => [x.use, ...x.before, ...x.verify]),
    ...plan.recheck.map(x => x.use), ...plan.finally.map(x => x.use)]);
  // The reviewed light study excludes a custom take callback; the built-in take uses observe.
  if (calls.has('game.lightStudy')) calls.add('capture.observe');
  const helper = [...calls].filter(n => /^capture\.(start|observe|sheet|burst|clip|sound|windows)$/.test(n));
  if (helper.length) calls.add('capture.status');
  return { calls, helper };
}

// Only follow static names from reviewed plans. Check descriptors, not getters, recipes or
// caller-supplied property paths. A help entry alone does not mean a method was installed.
function installed(ctx, name) {
  const [root, ...keys] = name.split('.');
  let obj = /^(Entity|Ped|Vehicle|Player|Group)$/.test(root) ? ctx[root]?.prototype : ctx.globals[root];
  for (const key of keys) {
    let descriptor;
    for (let p = obj; p && p !== Object.prototype && !descriptor; p = Object.getPrototypeOf(p))
      descriptor = Object.getOwnPropertyDescriptor(p, key);
    obj = descriptor?.value;
  }
  return typeof obj === 'function';
}

// A deliberately partial map of provider operations required by reviewed workflows.
// Do not extrapolate from similar method names. Some language calls use no provider at all.
const operations = new Map(Object.entries({
  'Entity.inspect': ['entity.inspect'],
  'Entity.materials': ['materials.inspect'],
  'materials.palette': ['materials.inspect', 'materials.overrides', 'materials.set', 'materials.restore'],
  'Vehicle.windowTint': ['vehicle.snapshot', 'vehicle.restore'],
  'anim.scene.play': ['animscene.create','animscene.start','animscene.state','animscene.stop','object.release'],
  'cam.inspect': ['camera.acquire','camera.lookAt','camera.release'],
  'cam.status': ['camera.status'],
  'timeline.status': ['timeline.start','timeline.control'],
  'timeline.probe': ['timeline.probe'],
}));
function providerReport(needed, providers) {
  const result = { advertised:[], unavailable:[], unknown:[], experimental:[] };
  const rows = record(providers) ? Object.values(providers) : [];
  for (const op of needed) {
    const reports = rows.filter(r => Array.isArray(r?.ops) && r.ops.includes(op));
    const r = reports.length === 1 ? reports[0] : null;
    if (r?.available === false) result.unavailable.push(op);
    else if (r?.available !== true) result.unknown.push(op);
    else {
      result.advertised.push(op);
      if (r.level === 'experimental') result.experimental.push(op);
    }
  }
  return result;
}

function cameraState(r) {
  if (r?.ok !== true || r.state !== 'verified' || !r.value) return 'unknown';
  const { active, exists, rendering, leaseHeld, ownedCamCount } = r.value;
  const flags = [active, exists, rendering, leaseHeld];
  if (flags.includes(true) || positive(ownedCamCount)) return 'busy';
  return flags.every(f => f === false) && ownedCamCount === 0 ? 'idle' : 'unknown';
}

// Advisory evidence for an exact, installed standalone tool not yet composable by game.plan.
// This is not a second plan registry. No action specs, binding, provider checks or live reads.
function standaloneAdvice(use, fixture) {
  const camera = fixture?.camera;
  const state = cameraState(camera);
  const checks = [];
  const add = (name, sample, need) => checks.push({name, sample, need});
  if (use === 'stage.motionTake') {
    add('camera', state === 'idle' ? 'fits' : state === 'busy' ? 'conflicts' : 'unknown',
      'Confirm an idle camera. A held view is not allowed.');
    // hello counts running jobs in one sample; the take reads job.list itself and refuses while one is running.
    add('jobs', count(fixture?.status?.gameSideJobs) > 0 ? 'conflicts' : 'unknown',
      'No job in game.jobs() may be running when the take starts; ended ones do not matter. A count from an earlier sample does not prove it.');
    add('capture', 'not-required', 'This take checks sampled poses and cleanup, not images.');
    add('stage', 'unknown', 'Check the clear loaded area, on-foot player and actual model bounds. The ordinary simulator model bounds exceed the take limit; the optional stage-motion-v1 profile uses a synthetic model only.');
  } else {
    const c = camera?.ok === true && camera.state === 'verified' ? camera.value : null;
    const pose = v => Array.isArray(v) && v.length === 3 && Array.from(v).every(n => Number.isFinite(n) && Math.abs(n) <= 1e6);
    const held = c?.exists === true && c.rendering === true && c.leaseHeld === true &&
      Number.isSafeInteger(c.camId) && c.camId >= 0 && typeof c.leaseOwner === 'string' && c.leaseOwner.length > 0 &&
      pose(c.pos) && pose(c.rot) && Number.isFinite(c.fov) && c.fov >= 1 && c.fov <= 179;
    const notHeld = [c?.exists, c?.rendering, c?.leaseHeld].includes(false);
    add('camera', held ? 'fits' : notHeld ? 'conflicts' : 'unknown',
      'Use your own rendering, leased camera. Confirm the nominated camera, owner and fixed pose independently; one sample cannot verify them.');
    const clock = fixture?.status?.clock;
    const hour = clockOK(clock) ? Number(clock.slice(0,2)) : null;
    const night = hour === null ? null : hour >= 21 || hour < 5;
    add('clock', night === true ? 'fits' : night === false ? 'conflicts' : 'unknown',
      'Use in-game 21:00–04:59 at a loaded site with stable weather. Do not change the clock as a preflight side effect.');
    const built = fixture?.capture?.built;
    add('capture-helper', built === true ? 'fits' : built === false ? 'conflicts' : 'unknown',
      'A built capture helper is required; that alone does not establish a usable window or fresh pixels.');
    add('window', fixture?.status?.simulator === true ? 'conflicts' : 'unknown',
      'Needs a visible, uncloaked, unminimized game window. The simulator cannot provide live images. This diagnostic does not read a window.');
  }
  return { use, sampleSource: fixture === undefined ? 'none' : 'fixture', checks,
    note:'Each sample verdict applies only to its own supplied field. No same-session, current state, Story Mode or permission is established.' };
}

export function install(ctx) {
  const { E, s, globals, GtaError } = ctx;
  async function readiness(input, options = {}) {
    const bad = why => { throw new GtaError('game.readiness: ' + why); };
    if (!record(options) || Object.keys(options).some(k => !['readOnly','requireUndo','fixture'].includes(k)))
      bad('options: readOnly, requireUndo and fixture');
    const { readOnly = false, requireUndo = false, fixture } = { ...options };
    if (typeof readOnly !== 'boolean' || typeof requireUndo !== 'boolean') bad('policies must be boolean');
    const replay = fixture !== undefined;
    if (replay && (!record(fixture) || Object.keys(fixture).some(k => !['status','survey','camera','capture','capabilities'].includes(k))))
      bad('fixture expects saved status, survey, camera, capture or capabilities results');

    const offline = s.offline || s.h?.offline;
    const source = replay ? 'fixture' : offline ? 'unavailable' : runtime(s.h?.simulator);
    const issues = [], probes = [], evidence = {};
    const out = { state:'partial', source, phase:'not-probed', liveWorldObserved:false, executed:false,
      plan:null, missing:[], probes, evidence, issues, next:null,
      limits:'Snapshot only. Only listed provider operations checked. No proof of offline Story Mode, permission, exclusive control, target identity, visible pixels or action success.' };
    const issue = (level, code, advice) => issues.push({level, code, advice});
    const block = (code, advice) => issue('block', code, advice);
    const gap = (code, advice) => issue('unknown', code, advice);
    const finish = (state, next) => {
      const first = issues.find(x => ['session-lost','unreachable','silent'].includes(x.code)) ||
        issues.find(x => x.code === 'no-window') || issues.find(x => x.level === 'block') || issues[0];
      out.state = first ? (first.level === 'block' ? 'blocked' : 'partial') : state;
      const scope = source === 'fixture' ? 'Supplied fixture only; no live game was checked. '
        : source === 'simulator' ? 'Simulator only; no live game was checked. ' : '';
      out.next = scope + (first?.advice || next);
      return out;
    };

    let needsCamera = false, checkCapture = false, mutates = false, helper = [], needed = [];
    if (input !== undefined) {
      if (!installed(ctx, 'game.plan')) {
        out.missing = ['game.plan'];
        block('planner-missing', 'Restore the planning module. Do not infer a contract from a similar name.');
        return finish();
      }
      const p = await globals.game.plan(input, {readOnly, requireUndo});
      out.plan = { state:p.state, source:p.source, steps:[], blockers:p.blockers };
      if (p.state !== 'draft') {
        const { API } = await import('../api.mjs');
        const names = p.source === 'explicit' ? (Array.isArray(input) ? input : [input.trim()]) : [];
        const absent = names.flatMap((n,i) => commandEntry(API,n) ? [] : [i+1]);
        if (absent.length) block('not-listed', 'Action(s) ' + absent.join(', ') + ' not in static help. Check spelling and game.routes; no conclusion about engine support.');
        const use = names.length === 1 ? names[0] : null;
        if ((use === 'stage.motionTake' || use === 'practical.take') && !absent.length && installed(ctx,use))
          evidence.standalone = standaloneAdvice(use, fixture);
        block('plan-blocked', evidence.standalone
          ? 'Review plan.blockers and evidence.standalone for the documented single-tool prerequisites. No game probes or proposed actions ran.'
          : 'Review plan.blockers. Supply reviewed exact calls that satisfy the requested policies.');
        return finish();
      }
      const deps = dependencies(p);
      helper = deps.helper;
      needed = [...new Set([...deps.calls].flatMap(name => operations.get(name) || []))];
      needsCamera = deps.calls.has('cam.status');
      checkCapture = deps.calls.has('capture.status');
      mutates = p.steps.some(x => x.effect !== 'read' && x.effect !== 'offline');
      out.plan.steps = p.steps.map(({id,use,effect,need,proof,loss,inputSteps}) => ({id,use,effect,need,proof,
        ...(loss ? {loss} : {}), ...(inputSteps ? {inputSteps} : {})}));
      out.plan.requiresHelperFor = helper;
      out.missing = [...deps.calls].filter(n => !installed(ctx,n));
      if (out.missing.length) {
        block('not-installed', 'Restore missing language methods before the take, including its checks and recovery.');
        return finish();
      }
      if (p.steps.every(x => x.effect === 'offline'))
        return finish('offline-plan', 'No live probe needed. Check inputs and local data; this does not verify results.');
    }

    async function read(key, name, fn) {
      if (replay) return Object.hasOwn(fixture,key) ? fixture[key] : undefined;
      if (!installed(ctx,name)) {
        out.missing.push(name);
        block('not-installed', 'Missing ' + name + '. Restore the corresponding module before probing.');
        return;
      }
      probes.push(name);
      try { return await fn(); }
      catch { s.controller?.signal.throwIfAborted(); return undefined; }
    }

    if (checkCapture) {
      const c = await read('capture','capture.status',() => globals.capture.status());
      const built = typeof c?.built === 'boolean' ? c.built : null;
      // The helper also lists stopped clips until their owner collects them.
      const clips = Array.isArray(c?.clips) && c.clips.length <= 256 && Array.from(c.clips).every(x => typeof x?.running === 'boolean')
        ? c.clips.filter(x => x.running).length : null;
      evidence.capture = { built, running:typeof c?.running === 'boolean' ? c.running : null, clips };
      if (helper.length && built === false)
        block('helper-missing', 'The reviewed take needs the capture helper. Check its build and capture.status before retrying.');
      else if (helper.length && (built !== true || clips === null || evidence.capture.running === null))
        gap('helper-unknown', 'Check capture.status. Build and current recording state are not both known.');
      if (helper.length && clips > 0)
        block('recording-busy', 'A recording was reported. Wait for its owner. Do not stop or reuse another take.');
    }
    if (!replay && offline) {
      out.phase = s.offline?.silent ? 'silent' : 'unreachable';
      block(out.phase, 'No current answer. Process state is unknown. Check the local session, then retry in a new run; offline planning still works.');
      return finish();
    }

    const h = s.h, key = identity(h);
    function changed() {
      if (replay || !key || (!s.lost && key === identity(E.bridge.hello) && key === identity(s.h))) return false;
      out.phase = 'session-lost';
      out.liveWorldObserved = false;
      delete evidence.world;
      delete evidence.camera;
      delete evidence.providers;
      block('session-lost', 'The session was lost or changed. Discard old handles and repeat in a new run.');
      return true;
    }
    if (changed()) return finish();
    const st = await read('status','game.status',() => globals.game.status());
    if (changed()) return finish();
    out.phase = 'status-unconfirmed';
    if (!positive(st?.build) || !positive(st.protocol) || typeof st.simulator !== 'boolean' ||
        !clockOK(st.clock) ||
        typeof st.instance !== 'string' || !st.instance) {
      gap('status-unconfirmed', replay ? 'Supply a complete status result for this fixture.'
        : 'No complete game.status result. Check status and the matching build before a new run.');
      return finish();
    }
    if (!replay && (!key || st.instance !== h.instance || st.build !== h.game_build ||
        st.protocol !== h.protocol || runtime(st.simulator) !== source)) {
      gap('identity-unconfirmed', 'Handshake and status do not establish the same runtime. Do not reuse earlier evidence.');
      return finish();
    }
    evidence.status = { build:st.build, protocol:st.protocol, clock:st.clock, jobs:count(st.gameSideJobs), waiting:count(st.waitingRequests) };
    out.phase = 'status-only';
    if (st.protocol < 4) {
      block('protocol', 'The player probe requires protocol 4 discovery. Check addon compatibility.');
      return finish();
    }
    if (mutates && (evidence.status.jobs > 0 || evidence.status.waiting > 0))
      gap('work-in-flight', 'The addon reports jobs or waiting requests. Identify their owner and check for overlap first.');
    if (st.simulator && helper.length) block('no-window', 'Simulator results cannot supply a game window for the required capture checks.');
    const start = Date.now();
    const w = await read('survey','world.survey',() => globals.world.survey({radius:5,limit:1,kinds:'peds'}));
    if (changed()) return finish();
    if (w?.schema !== 'auteur.survey/1' || w.source?.op !== 'world.discover' || w.source.runtime !== runtime(st.simulator) ||
        w.source.build !== st.build || w.me?.kind !== 'ped' ||
        (!replay && (w.source.session !== key || !positive(w.source.receivedAtMs) ||
          w.source.receivedAtMs < start || w.source.receivedAtMs > Date.now())) ||
        w.me.isPlayer === false || !Array.isArray(w.me.pos) || w.me.pos.length !== 3 ||
        ![0,1,2].every(i => Number.isFinite(w.me.pos[i]) && Math.abs(w.me.pos[i]) <= 1e7)) {
      gap('player-unconfirmed', replay ? 'Supply a matching player survey for this fixture. Saved status alone cannot establish a live player.'
        : 'Status alone does not show a loaded player. Check world.survey after loading; never guess subjects from stale handles.');
      return finish();
    }
    out.phase = 'player-readable';
    out.liveWorldObserved = !replay && source === 'game';
    evidence.world = { sampleComplete:w.coverage?.complete === true, dead:typeof w.me.dead === 'boolean' ? w.me.dead : null };
    if (w.me.dead === true) block('player-dead', 'Wait for a playable session and recheck the player before staging.');
    if (needed.length) {
      const caps = await read('capabilities','game.capabilities',() => globals.game.capabilities());
      if (changed()) return finish();
      const matched = caps && ['instance','build','protocol','simulator'].every(k => caps[k] === st[k]);
      const report = providerReport(needed, matched ? caps.providers : null);
      evidence.providers = report;
      if (report.unavailable.length)
        block('provider-unavailable', 'The runtime reports a required provider unavailable. Check game.capabilities; a language method alone cannot supply it.');
      if (report.unknown.length)
        gap('provider-unknown', 'No unambiguous same-session advertisement for every mapped operation. Recheck game.capabilities.');
    }
    if (needsCamera) {
      const c = await read('camera','cam.status',() => globals.cam.status());
      if (changed()) return finish();
      evidence.camera = cameraState(c);
      if (evidence.camera === 'busy') block('camera-busy', 'Wait for the camera owner. Do not release someone else’s camera.');
      if (evidence.camera === 'unknown') gap('camera-unknown', 'Get a verified idle cam.status before taking control.');
    }
    return out.liveWorldObserved
      ? finish('observed', 'Confirm offline Story Mode and sole control independently. Review game.plan, verify subjects and collect fresh outcome evidence.')
      : finish('rehearsal', 'Recheck in ordinary offline Story Mode without fixture before any live take.');
  }
  return { into:{ game:{ readiness } } };
}

export const checks = [
  { name:'readiness: distinguish simulator and matching game player evidence without executing a take',
    code:'const r = await game.readiness("world.survey"); log(r); return r.phase === "player-readable" && r.executed === false && ((r.source === "game" && r.state === "observed" && r.liveWorldObserved) || (r.source === "simulator" && r.state === "rehearsal" && !r.liveWorldObserved))' },
];
