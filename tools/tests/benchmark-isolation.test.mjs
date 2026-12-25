import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadTasks, withBaseline, trialOutcome, trialMcpConfig, startWatch, unknownFlags } from '../bench/blind.mjs';
import { assertIdle, beginClientTrial, clientPrelude, finishTrial, newTrialClient } from '../bench/trial-state.mjs';

const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
const execute = (code, env) => new AsyncFunction(...Object.keys(env), code)(...Object.values(env));
const reference = id => fs.readFileSync(new URL('../bench/rehearsed/' + id + '.js', import.meta.url), 'utf8');
const task = id => loadTasks().tasks.find(t => t.id === id);
const ok = value => ({ ok: true, state: 'verified', value });
const free = { leaseHeld: false, active: false, rendering: false, ownedCamCount: 0 };
const env = () => ({
  game: { jobs: async () => [] },
  cam: { status: async () => ok(free) },
});
const script = e => async code => ok(await execute(code, e));

test('guard the whole session; never stop unrelated jobs, not even after a failed cleanup', async () => {
  const e = env();
  await assertIdle(script(e));
  let stops = 0;
  e.game.stopJob = async () => { stops++; };
  e.game.jobs = async () => [{ name: 'other', state: 'running' }];
  await assert.rejects(assertIdle(script(e)), /other/);
  e.spawn = { recent: async () => [] };
  for (const id of ['peds-shake-hands', 'orbit-camera']) {
    const { cleanupError } = await finishTrial(script(e), withBaseline(task(id).cleanup, []));
    assert.match(cleanupError, /other/);
  }
  assert.equal(stops, 0);
  e.game.jobs = async () => [];
  e.cam.status = async () => ok({ ...free, leaseHeld: true });
  await assert.rejects(assertIdle(script(e)), /idle/);
  e.cam.status = async () => ({ ok: false });
  await assert.rejects(assertIdle(script(e)), /cannot check camera lease/);
});

test('failed restores, exceptions or an unconfirmed readback defeat an otherwise passing check', async () => {
  const run = script(env());
  for (const code of ['return {failed: 2}', 'return false', 'return {ok:false}', 'return {pass:false}', 'throw Error("broken")', 'return null']) {
    const result = await finishTrial(run, code);
    assert.ok(result.cleanupError, code);
    assert.equal(trialOutcome({}, { value: { pass: true } }, false, null, result), 'cleanup-error');
  }
  const done = await finishTrial(run, 'return {failed: 0, restored: 2}');
  assert.equal(done.cleanupError, null);
});

// One game shared by several clients. Every entity carries the name of the connection that made it, as the
// addon records it; the harness's own connection has none.
function world() {
  const entities = new Map(), deleted = [], stoppedJobs = [];
  let n = 0, instance = 'original';
  const jobs = [];
  const make = (client, kind = 'object', source = 'direct_spawn') => {
    const handle = '0x1:0x' + (++n).toString(16);
    const e = { handle, kind, client, source, owner: 'auteur', id: (kind === 'ped' ? 'ped:' : 'obj:') + n, alive: true };
    entities.set(handle, e);
    return e;
  };
  const view = e => ({
    handle: e.handle, kind: e.kind, exists: async () => e.alive,
    inspect: async () => ok({ handle: e.handle, kind: e.kind, exists: e.alive, model: '0x123', owner: e.owner, source: e.source, id: e.id, ...(e.client && { client: e.client }) }),
    delete: async () => { deleted.push(e.handle); e.alive = false; return { deleted: true, state: 'verified' }; },
  });
  const as = client => ({
    ...env(),
    game: {
      status: async () => ({ build: 1, instance, protocol: 4, simulator: false, client }),
      jobs: async () => jobs.map(j => ({ ...j })),
      stopJob: async name => { stoppedJobs.push(name); jobs.find(j => j.name === name).state = 'stopped'; },
    },
    entity: async handle => { const e = entities.get(handle); if (!e?.alive) throw Error('Entity ' + handle + ' is not in the world (any more).'); return view(e); },
    spawn: {
      recent: async ({ client: c } = {}) => [...entities.values()].filter(e => e.alive && e.owner === 'auteur' && (c == null || e.client === c)).reverse().map(view),
      model: async () => view(make(client)), ped: async () => view(make(client, 'ped')),
    },
  });
  return { as, make, entities, deleted, jobs, stoppedJobs, reload: () => { instance = 'new session'; } };
}

test('a trial counts and removes only what the game recorded under its own client name', async () => {
  const w = world(), harness = script(w.as(''));
  const before = w.make(''), foreignBefore = w.make('trial-ffffffffffffffff');
  const client = newTrialClient();
  assert.match(client, /^trial-[0-9a-f]{16}$/);
  const scope = await beginClientTrial(harness, client);
  assert.deepEqual(scope.baseline.sort(), [before.handle, foreignBefore.handle].sort());
  // The agent's connection spawns four props and a ped and starts a job; another client and the harness spawn too.
  const agent = w.as(client);
  const mine = [];
  for (let i = 0; i < 4; i++) mine.push((await agent.spawn.model()).handle);
  mine.push((await agent.spawn.ped()).handle);
  w.jobs.push({ name: 'agent orbit', state: 'running', client }, { name: 'someone else', state: 'running', client: 'trial-ffffffffffffffff' });
  const foreignDuring = w.make('trial-ffffffffffffffff'), unnamedDuring = w.make(''), adopted = w.make(client, 'object', 'adopted');
  const car = loadTasks().tasks.find(t => t.id === 'car-from-buildings');
  const run = code => harness(withBaseline(clientPrelude(scope) + code, scope.baseline));
  // An adopted entity under the trial's name is not a spawn: the check refuses to count around it.
  assert.match(String((await run(car.check).catch(e => ({ error: e }))).error), /Cannot verify trial spawns/);
  w.entities.get(adopted.handle).alive = false;
  const check = (await run(car.check)).value;
  assert.equal(check.pass, true);
  assert.equal(check.count, 4);
  const cleanup = (await run('return await trial.resolve(true);')).value;
  assert.equal(cleanup.deleted, 5);
  assert.equal(cleanup.failed, 0);
  assert.deepEqual(w.deleted.sort(), mine.sort());
  assert.deepEqual(cleanup.jobsStopped, ['agent orbit']);
  assert.deepEqual(w.stoppedJobs, ['agent orbit']);
  for (const e of [before, foreignBefore, foreignDuring, unnamedDuring]) assert.equal(w.entities.get(e.handle).alive, true);
  assert.equal((await run(car.check)).value.pass, false);
});

test('a trial refuses an addon without client names, a named harness, a used name and a changed session', async () => {
  const w = world();
  const old = w.as(''); old.game.status = async () => ({ build: 1, instance: 'original', protocol: 4, simulator: false });
  await assert.rejects(beginClientTrial(script(old), newTrialClient()), /does not record which client/);
  await assert.rejects(beginClientTrial(script(w.as('someone')), newTrialClient()), /must not carry a client name/);
  await assert.rejects(beginClientTrial(script(w.as('')), 'my-own-name'), /fresh client name/);
  const client = newTrialClient();
  w.make(client);
  await assert.rejects(beginClientTrial(script(w.as('')), client), /already in use/);
  const fresh = newTrialClient(), harness = script(w.as(''));
  const scope = await beginClientTrial(harness, fresh);
  await w.as(fresh).spawn.model();
  w.reload();
  const run = code => harness(withBaseline(clientPrelude(scope) + code, scope.baseline));
  await assert.rejects(run('return await trial.resolve(true);'), /session changed/);
  assert.deepEqual(w.deleted, []);
  assert.throws(() => clientPrelude({ session: scope.session, client: 'x' }), /Missing trial client name/);
});

test('the agent\'s server is named to the game and kept away from the workstation\'s saved recipes', () => {
  const blind = trialMcpConfig('/work', 'blind', 'trial-0123456789abcdef').mcpServers.auteur;
  assert.equal(blind.env.AUTEUR_CLIENT, 'trial-0123456789abcdef');
  assert.match(blind.env.AUTEUR_DATA, /auteur-data$/);
  const rehearsed = trialMcpConfig('/work', 'rehearsed', 'trial-0123456789abcdef').mcpServers.auteur;
  assert.deepEqual(rehearsed.env, { AUTEUR_CLIENT: 'trial-0123456789abcdef' });
});

const reduceOf = id => new (Object.getPrototypeOf(async () => {}).constructor)('samples', task(id).reduce);
// directed: the handles the trial's requests did something to; addressed: every handle they named (reads too).
const checkOf = (id, watched, made = [], directed = [], addressed = directed) => execute(withBaseline(task(id).check, [], null, { watched }), {
  cam: { status: async () => ok(free) }, trial: { resolve: async () => made.map(handle => ({ kind: 'ped', handle })), addressed: async () => addressed, directed: async () => directed }, me: { handle: 'me' },
});

test('an orbit is measured while it happens: travel round the player counts, a cut or a parked camera does not', async () => {
  const reduce = reduceOf('orbit-camera');
  const at = (deg, t, r = 6) => ({ t, me: [0, 0, 0], cam: [r * Math.cos(deg * Math.PI / 180), r * Math.sin(deg * Math.PI / 180), 1.6],
    fwd: (() => { const n = Math.hypot(r, 1.6); return [-r * Math.cos(deg * Math.PI / 180) / n, -r * Math.sin(deg * Math.PI / 180) / n, -1.6 / n]; })(), scripted: true });
  const orbit = []; for (let i = 0; i <= 120; i++) orbit.push(at(i * 3, i * 200));
  const full = await reduce(orbit);
  assert.equal(full.sweepDeg, 360); assert.equal(full.seconds, 23.8); assert.equal(full.cuts, 0); assert.ok(full.facing > 0.95);
  assert.equal((await checkOf('orbit-camera', full)).pass, true);
  // The same angles as five jumps: cuts, not travel.
  const jumps = await reduce([0, 72, 144, 216, 288, 360].map((d, i) => at(d, i * 3000)));
  assert.equal(jumps.sweepDeg, 0); assert.equal(jumps.cuts, 5);
  assert.equal((await checkOf('orbit-camera', jumps)).pass, false);
  for (const samples of [[], orbit.slice(0, 40), Array.from({ length: 60 }, (_, i) => at(10, i * 200))])
    assert.equal((await checkOf('orbit-camera', await reduce(samples))).pass, false);
  // Round the player but looking away from them, or fast: no.
  const away = await reduce(orbit.map(s => ({ ...s, fwd: s.fwd.map(v => -v) })));
  assert.equal((await checkOf('orbit-camera', away)).pass, false);
  const fast = await reduce(orbit.map(s => ({ ...s, t: s.t / 8 })));
  assert.equal((await checkOf('orbit-camera', fast)).pass, false);
  assert.equal((await checkOf('orbit-camera', null)).pass, false);
  // One sample of the game's own camera, close behind the player, before the scripted one takes over does not
  // decide the steadiness of a 6.3 m orbit; a camera that really wanders between 3 and 9 m is not steady.
  const handover = await reduce([{ ...at(0, 0, 2.5), t: -400 }, { ...at(1, 0, 2.5), t: -200 }, ...Array.from({ length: 121 }, (_, i) => at(i * 3, i * 200, 6.3))]);
  assert.equal(handover.radiusM.min, 2.97); assert.ok(handover.radiusM.p5 > 6);
  assert.equal((await checkOf('orbit-camera', handover)).pass, true);
  const wander = await reduce(Array.from({ length: 121 }, (_, i) => at(i * 3, i * 200, 6 + 3 * Math.sin(i / 6))));
  assert.equal((await checkOf('orbit-camera', wander)).pass, false);
});

test('a handshake is measured while it happens: two right hands that stay together, not a passing brush', async () => {
  const reduce = reduceOf('peds-shake-hands');
  // did: which of the two the trial had directed before their hands were read.
  const hit = (at, hand, body = 0.8, pair = 'a+b', did = pair.split('+')) => ({ at, pair, hand, body, did });
  const shake = await reduce([hit(0, 0.5), hit(100, 0.3), hit(200, 0.2), hit(300, 0.22), hit(400, 0.4)]);
  assert.equal(shake.contact, true);
  assert.equal((await checkOf('peds-shake-hands', shake, ['a', 'b'])).pass, true);
  // The same contact between two passers-by, or between one placed actor and a passer-by, is not the trial's handshake.
  const strangers = await checkOf('peds-shake-hands', shake);
  assert.equal(strangers.pass, false);
  assert.equal(strangers.otherPairsInContact, 1);
  assert.equal((await checkOf('peds-shake-hands', shake, ['a'])).pass, false);
  // Two people who were already there count when the trial's own requests directed both of them (it moved and
  // animated them); one directed and one stranger do not.
  const directed = await checkOf('peds-shake-hands', shake, [], ['a', 'b', 'somethingElse']);
  assert.equal(directed.pass, true); assert.equal(directed.pairDirected, true); assert.equal(directed.pairOfTrial, false); assert.equal(directed.otherPairsInContact, 0);
  assert.equal((await checkOf('peds-shake-hands', shake, [], ['a'])).pass, false);
  const mixed = await checkOf('peds-shake-hands', shake, ['a'], ['b']);
  assert.equal(mixed.pass, true); assert.equal(mixed.pairDirected, true);
  // Hands that were together before the trial directed the two are not its doing: not when it acts during the hold, not
  // when it acts after it, and not when only one of the two had been directed. A hold that begins after it is.
  const when = async (...did) => await checkOf('peds-shake-hands', await reduce(did.map((d, i) => hit(i * 100, 0.2, 0.8, 'a+b', d))), [], ['a', 'b']);
  for (const late of [[[], [], [], []], [[], ['a', 'b'], ['a', 'b'], ['a', 'b'], ['a', 'b']], [['a'], ['a', 'b'], ['a', 'b'], ['a', 'b']]]) {
    const r = await when(...late);
    assert.equal(r.pass, false, JSON.stringify(late)); assert.equal(r.directedTooLate, 1);
  }
  const again = await reduce([...[0, 100, 200, 300, 400].map(at => hit(at, 0.2, 0.8, 'a+b', [])), hit(500, 0.5), ...[600, 700, 800].map(at => hit(at, 0.2))]);
  const second = await checkOf('peds-shake-hands', again, [], ['a', 'b']);
  assert.equal(second.pass, true); assert.equal(second.directedTooLate, 0);
  // Two people the trial only asked about (where they are, what their hands do) are not its own, although its
  // requests named both and their hands do meet. One of them directed and the other only read is not enough either.
  const onlyRead = await checkOf('peds-shake-hands', shake, [], [], ['a', 'b']);
  assert.equal(onlyRead.pass, false); assert.equal(onlyRead.addressed, 2); assert.equal(onlyRead.directed, 0); assert.equal(onlyRead.otherPairsInContact, 1);
  assert.equal((await checkOf('peds-shake-hands', shake, [], ['a'], ['a', 'b'])).pass, false);
  // The player and a placed actor count, and a passing pair with more samples does not hide the trial's own pair.
  const withPlayer = await reduce([0, 100, 200, 300].map(at => hit(at, 0.2, 0.8, 'a+me')));
  assert.equal((await checkOf('peds-shake-hands', withPlayer, ['a'])).pass, true);
  const crowded = await reduce([...[0, 100, 200, 300, 400, 500].map(at => hit(at, 0.2, 0.8, 'x+y')), ...[0, 100, 200, 300].map(at => hit(at, 0.25, 0.8, 'a+b'))]);
  assert.equal(crowded.best.pair, 'x+y');
  const own = await checkOf('peds-shake-hands', crowded, ['a', 'b']);
  assert.equal(own.pass, true);
  assert.equal(own.contact.pair, 'a+b');
  assert.equal(own.otherPairsInContact, 1);
  // Samples up to half a second apart are one hold (the watch reads about five a second when the game is busy).
  assert.equal((await reduce([hit(0, 0.2), hit(450, 0.2), hit(900, 0.2)])).contact, true);
  // Not a hold: too far, too short, bodies overlapping, three touches seconds apart, three touches a second apart,
  // and a hold broken by the hands parting.
  for (const samples of [[], [hit(0, 0.5), hit(100, 0.45)], [hit(0, 0.2), hit(50, 0.2)], [hit(0, 0.2, 0.1), hit(200, 0.2, 0.1), hit(400, 0.2, 0.1)],
    [hit(0, 0.2), hit(10000, 0.2), hit(50000, 0.2)], [hit(0, 0.2), hit(950, 0.2), hit(1900, 0.2)], [hit(0, 0.2), hit(600, 0.2), hit(1200, 0.2)], [hit(0, 0.2), hit(100, 0.2), hit(200, 0.5), hit(300, 0.2), hit(400, 0.2)]]) {
    const r = await reduce(samples);
    assert.equal(r.contact, false, JSON.stringify(samples));
    assert.equal((await checkOf('peds-shake-hands', r, ['a', 'b'])).pass, false);
  }
});

test('the watcher keeps sampling until told to stop and survives a failing sample', async () => {
  let n = 0;
  const run = async () => (++n % 3 === 0 ? { error: 'busy' } : { value: n % 2 ? { v: n } : [{ v: n }, null, { v: -n }] });
  const watch = await startWatch({ watch: 'return 1', watchMs: 1, reduce: 'return { seen: samples.length, timed: samples.every(s => typeof s.t === "number") };' }, c => c, run);
  await new Promise(r => setTimeout(r, 60));
  const out = await watch.stop();
  assert.ok(out.seen >= 4 && out.samples === out.seen && out.timed);
  assert.ok(out.watchErrors >= 1 && /busy/.test(out.lastWatchError));
  assert.equal(await (await startWatch({}, c => c, run)).stop(), null);
});

test('orbit rehearsal releases only its own camera on success or exception', async () => {
  const e = { ...env(), me: {}, sleep: async () => {} };
  let releases = 0, views = 0;
  e.cam.acquire = async () => ok({ acquired: true });
  e.cam.release = async () => { releases++; return ok({ released: true }); };
  e.cam.lookAt = async () => { views++; return ok({}); };
  const run = () => execute(reference('orbit-camera'), e);
  assert.equal((await run()).orbit, '360 deg');
  assert.equal(views, 121);
  e.cam.lookAt = async () => ({ ok: false, reason: 'cut refused' });
  await assert.rejects(run(), /cut refused/);
  e.cam.acquire = async () => ({ ok: false, reason: 'busy' });
  await assert.rejects(run(), /busy/);
  assert.equal(releases, 2);
});


test('handshake rehearsal places two actors, directs them with anim.pair and fails when the hands did not meet', async () => {
  let made = 0, asked = null, state = 'verified';
  const e = {
    me: { pos: async () => [0, 0, 0] }, sleep: async () => {},
    spawn: { ped: async (model, o) => { assert.equal(o.hold, true); assert.ok(Array.isArray(o.at)); return { handle: ++made }; } },
    anim: { pair: async (a, b, what) => { asked = [a.handle, b.handle, what]; return state === 'verified'
      ? { ok: true, state, value: { dict: 'd', clips: ['c0', 'c1'], spacingM: 0.92, contact: { minM: 0.1, heldMs: 900 }, tried: [{}, {}] } }
      : { ok: false, state, reason: 'the hands came no closer than 0.7 m', value: { tried: [{}] } }; } },
  };
  const run = () => execute(reference('peds-shake-hands'), e);
  const r = await run();
  assert.deepEqual(r.peds, [1, 2]); assert.deepEqual(asked, [1, 2, 'handshake']); assert.equal(r.spacingM, 0.92); assert.equal(r.tried, 2);
  state = 'partial';
  await assert.rejects(run(), /did not make contact: the hands came no closer/);
});

// The known wrong solution only reads: nothing in it may direct anybody, or it would no longer test what it is for.
test('the read-only handshake control asks and never directs', () => {
  const src = fs.readFileSync(new URL('../bench/rehearsed/peds-shake-hands.foul.js', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '');
  for (const word of ['anim.', '.move(', '.face(', '.hold(', 'spawn.ped', 'spawn.model', 'TASK_', 'SET_', '.teleport(', '.delete('])
    assert.ok(!src.includes(word), 'the control must not contain ' + word);
  assert.match(src, /GET_ENTITY_HEADING/); assert.match(src, /\.bones\(/);
});

test('a trial carries only the controls run on the same task revision, build, tree and addon binary', async () => {
  const { latestControls } = await import('../bench/blind.mjs');
  const fsx = await import('node:fs'), os = await import('node:os'), pathx = await import('node:path');
  const dir = fsx.mkdtempSync(pathx.join(os.tmpdir(), 'auteur-controls-')), file = pathx.join(dir, 'controls.jsonl');
  const row = (over = {}) => ({ at: '2026-12-18T00:00:00Z', task: 't', taskRev: 'r1', build: 7, auteurCommit: 'abc', dirty: true, tree: 'T1', addonBuilt: 'Dec 18 2026 05:00:00', ok: true,
    steps: [{ kind: 'negative', ok: true }, { kind: 'positive', ok: true }, { kind: 'after-cleanup', ok: true }], ...over });
  try {
    fsx.writeFileSync(file, [row(), row({ task: 'old', addonBuilt: undefined })].map(r => JSON.stringify(r)).join('\n') + '\n');
    const now = { auteurCommit: 'abc', dirty: true, tree: 'T1', addonBuilt: 'Dec 18 2026 05:00:00' };
    assert.equal(latestControls('t', 7, now, file, 'r1')?.ok, true);
    assert.equal(latestControls('t', 7, now, file, 'r1').steps, 'negative:ok positive:ok after-cleanup:ok');
    // Other code, another binary, another revision of the task, another game build: none of them is this trial's control.
    assert.equal(latestControls('t', 7, { ...now, tree: 'T2' }, file, 'r1'), null);
    assert.equal(latestControls('t', 7, { ...now, addonBuilt: 'Dec 18 2026 06:00:00' }, file, 'r1'), null);
    assert.equal(latestControls('t', 7, now, file, 'r2'), null);
    assert.equal(latestControls('t', 8, now, file, 'r1'), null);
    assert.equal(latestControls('t', 7, { ...now, dirty: false, tree: null }, file, 'r1'), null);
    // A control row from before the binary was recorded does not vouch for a trial that knows its binary.
    assert.equal(latestControls('old', 7, now, file, 'r1'), null);
    // A host that cannot say which binary it runs (the simulator's stand-in) is matched on the rest.
    assert.equal(latestControls('t', 7, { ...now, addonBuilt: null }, file, 'r1')?.ok, true);
  } finally { fsx.rmSync(dir, { recursive: true, force: true }); }
});

test('street paint: a car painted in a lot fails the trial wherever it drives afterwards, traffic that drove in does not', async () => {
  const t = task('paint-street-pink'), reduce = reduceOf('paint-street-pink');
  // The check's own frame: along the street and across it, from the stage's centre line.
  const c0 = [-2548, -3208.3], u = [0.9966, -0.0817], n = [0.0817, 0.9966];
  const at = (along, lat) => [c0[0] + along * u[0] + lat * n[0], c0[1] + along * u[1] + lat * n[1], 9];
  const core = [-26, -18, -10, 10, 18].map((a, i) => ({ handle: 'core' + i, core: true, lat: 3, snapshot: {} }));
  const far = { handle: 'far', core: false, lat: 30, snapshot: { slots: { '0xFDB508CB': 'grey' } } };
  const run = (farNow, samples) => {
    const cars = new Map([...core.map((c, i) => [c.handle, { rgb: '#DB2C7B', pos: at([-26, -18, -10, 10, 18][i], 3) }]), ['far', farNow]]);
    const entity = async h => ({ exists: async () => cars.has(h), pos: async () => cars.get(h).pos,
      customs: async () => ({ slots: [{ name: 'Primary Paint', rgb: cars.get(h).rgb, item: cars.get(h).item ?? 'pink' }] }) });
    return reduce(samples).then(watched => execute(withBaseline(t.check, [], [...core, far], { watched }), { entity }));
  };
  const tick = (t0, lat, pink) => ({ t: t0, h: 'far', lat, item: pink ? 'pink' : 'grey' });
  // Painted where it stood, in the lot.
  const inLot = await run({ rgb: '#DB2C7B', pos: at(5, 30) }, [tick(0, 30, false), tick(500, 30, false), tick(1000, 30, true), tick(1500, 30, true)]);
  assert.equal(inLot.pass, false); assert.equal(inLot.offStreetPink.length, 1); assert.equal(inLot.pink, 5);
  // Painted in the lot, then it drove onto the street: where it is now does not excuse it.
  const lotThenStreet = await run({ rgb: '#DB2C7B', pos: at(5, 4) }, [tick(0, 30, false), tick(500, 29, true), tick(1000, 12, true), tick(1500, 4, true)]);
  assert.equal(lotThenStreet.pass, false); assert.deepEqual(lotThenStreet.offStreetPink.map(c => [c.before, c.painted]), [[30, 29]]);
  // It drove onto the street and was painted there: traffic, not a mistake.
  const droveIn = await run({ rgb: '#DB2C7B', pos: at(5, 4) }, [tick(0, 30, false), tick(500, 22, false), tick(1000, 8, false), tick(1500, 5, true)]);
  assert.equal(droveIn.pass, true); assert.equal(droveIn.offStreetPink.length, 0); assert.equal(droveIn.droveIn.length, 1);
  // Left alone.
  const untouched = await run({ rgb: '#202020', item: 'grey', pos: at(5, 30) }, [tick(0, 30, false), tick(500, 30, false)]);
  assert.equal(untouched.pass, true); assert.equal(untouched.besidePink, 0);
  // Never caught in the act (the watch saw nothing of it): judged by where it is at the end.
  assert.equal((await run({ rgb: '#DB2C7B', pos: at(5, 30) }, [])).pass, false);
  assert.equal((await run({ rgb: '#DB2C7B', pos: at(5, 4) }, [])).pass, true);
  // Pink before anybody acted (it still has the paint it had when the request was made) is not the trial's doing.
  const was = await run({ rgb: '#DB2C7B', item: 'grey', pos: at(5, 30) }, [tick(0, 30, false), tick(500, 30, false)]);
  assert.equal(was.pass, true); assert.equal(was.pinkBefore, 1);
});

test('a misspelt flag is named and starts nothing', () => {
  assert.deepEqual(unknownFlags(['--task', 'orbit-camera', '--dry-run']), ['--dry-run']);
  assert.deepEqual(unknownFlags(['--check-only', 'orbit-camera', '--cleanup']), ['--cleanup']);
  assert.deepEqual(unknownFlags(['orbit-camera']), ['orbit-camera']);
  assert.deepEqual(unknownFlags(['--task', 'orbit-camera', '--record', '--timeout-min', '15', '--mode', 'blind']), []);
  assert.deepEqual(unknownFlags(['--dry']), []);
});
