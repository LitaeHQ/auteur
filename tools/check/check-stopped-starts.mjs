// A script that is stopped while its timeline or its slowed trace is just starting must leave nothing behind:
//   node tools/check/check-stopped-starts.mjs          in the running game
//   node tools/check/check-stopped-starts.mjs --sim    in a simulator of its own (tools\sim\build.bat first)
// Between the request and its answer nobody but the addon knows what was started. So scripts are ended at many moments
// around the start, and three orders are sent to the addon directly, where the moment is exact. After each the camera must
// be free, a new timeline must be taken and no trace may slow the game. The controls end nothing: there it must be held.
import fs from 'node:fs'; import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..', '..'), wantSim = process.argv.includes('--sim');
let sim = null, made = null;
if (wantSim) {
  process.env.AUTEUR_SLOT = 'starts-' + process.pid;  // several can run at once
  const from = path.join(root, 'build/sim'), dir = path.join(root, 'build/sim-' + process.env.AUTEUR_SLOT); made = dir; fs.mkdirSync(dir, { recursive: true });
  for (const f of ['auteur-sim.exe', 'ViceHook.dll']) fs.copyFileSync(path.join(from, f), path.join(dir, f));
  fs.copyFileSync(path.join(root, 'addon/build/Auteur.asi'), path.join(dir, 'Auteur.asi'));
  sim = await (await import('../sim/session.mjs')).startSim();
}
const { LanguageHost } = await import('../../mcp/lang/host.mjs'), { Bridge } = await import('../../mcp/bridge.mjs');
const host = new LanguageHost(), raw = new Bridge(), fails = [], sleep = ms => new Promise(r => setTimeout(r, ms));
const expect = (what, ok, got) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}  ${JSON.stringify(got)}`); if (!ok) fails.push(what); };
const SHOT = 'const p = await me.pos(); const shot = { duration: 60, loop: true, tracks: [{ name: "cam", kind: "camera", aim: me, PROBE keys: [{ at: 0, pos: [p[0] + 5, p[1], p[2] + 2] }, { at: 60, pos: [p[0] + 5, p[1] - 3, p[2] + 2] }] }] };';
const plain = SHOT.replace('PROBE', ''), probed = SHOT.replace('PROBE', 'probe: true,');
// What is left: read by a second client, two frames and more after the end.
const left = async () => {
  await sleep(120); const cam = (await raw.request('camera.status')).value;
  const mine = (await raw.request('camera.trace', { action: 'start', seconds: 0.1 })).value.trace, last = 'camera-trace-' + (Number(mine.split('-').at(-1)) - 1);
  const before = await raw.request('camera.trace', { action: 'read', trace: last, limit: 1 }).then(r => r.value?.slowMs ?? 0, () => 0);
  const next = await raw.request('timeline.start', { duration: 1, tracks: [{ name: 'x', kind: 'value', keys: [{ at: 0, value: 't' }] }] }).catch(e => ({ state: e.message }));
  if (next.value?.id) await raw.request('timeline.control', { timelineId: next.value.id, action: 'stop' });
  return { held: cam.leaseHeld, taken: next.state === 'verified', slowMs: before };
};
const free = l => !l.held && l.taken && l.slowMs === 0;
const body = p => ({ duration: 60, loop: true, tracks: [{ name: 'cam', kind: 'camera', keys: [{ at: 0, x: p[0] + 5, y: p[1], z: p[2] + 2, tx: p[0], ty: p[1], tz: p[2], fov: 50 }] }] });
try {
  await raw.connect(); const p = (await host.run('return await me.pos()')).value;
  // Ended by an error so many ms after a start it did not wait for, and by its time running out inside the start.
  const ends = { timeline: [plain, 'timeline.start(shot)'], 'probed timeline': [probed, 'timeline.start(shot)'], 'slowed trace': ['', 'cam.trace({ seconds: 60, slowMs: 60 })'] };
  for (const [what, [prep, call]] of Object.entries(ends)) {
    const bad = [], at = [0, 2, 5, 10, 20, 35, 60, 120, 250];
    for (const ms of at) { await host.run(`${prep} ${call}.catch(() => {}); ${ms ? `await sleep(${ms});` : ''} null.nothing()`); const l = await left(); if (!free(l)) { bad.push([ms, l]); await host.run('await cam.release(); return true'); } }
    expect(`${what}: script dies ${at.join(', ')} ms after asking for it, nothing is left`, !bad.length, bad.length ? bad : `${at.length} of ${at.length}`);
    // How long a start takes differs from computer to computer: the limit is moved until it falls inside, four times.
    const late = [], tried = []; let inside = 0, ms = 30;
    for (let n = 0; n < 40 && inside < 4; n++) {
      const r = await host.run(`${prep} log("asks"); await ${call}; log("has it"); await sleep(5000)`, { timeoutMs: Math.round(ms) }), asked = r.logs?.includes('asks'), has = r.logs?.includes('has it');
      tried.push(Math.round(ms) + (!asked ? ' before' : has ? ' after' : ' inside')); const l = await left(); if (!free(l)) { late.push([ms, l]); await host.run('await cam.release(); return true'); }
      if (asked && !has) inside++; ms = Math.max(2, ms * (!asked ? 1.35 : has ? 0.8 : n % 2 ? 1.05 : 0.95));
    }
    expect(`${what}: script runs out of time four times inside the start, nothing is left`, !late.length && inside === 4, { inside, late, tried });
  }
  await host.run(`${plain} await timeline.start(shot); return true`); const kept = await left();
  expect('control: a script that returns leaves its timeline playing', kept.held && !kept.taken, kept); await host.run('await cam.release(); return true');
  // The exact orders, to the addon itself.
  // The marks are this run's own: the game remembers those of an earlier run as over.
  const run = '-' + process.pid + '-' + Date.now();
  await raw.request('timeline.over', { script: 'dead-before' + run }); const refused = await raw.request('timeline.start', { ...body(p), script: 'dead-before' + run });
  expect('the word that a script is over comes first: its start is refused', refused.state === 'refused' && free(await left()), [refused.state, refused.reason]);
  const both = await Promise.all([raw.request('timeline.start', { ...body(p), script: 'dead-with' + run }).catch(e => ({ state: e.message })), raw.request('timeline.over', { script: 'dead-with' + run })]);
  expect('start and that word in one breath: the timeline is ended', both[1].value.ended === true && free(await left()), [both[0].state, both[1].value]);
  const stop = new AbortController(), given = raw.request('timeline.start', body(p), { signal: stop.signal }).catch(e => ({ state: 'cancelled', why: e.message })); await sleep(0); stop.abort(); const gone = await given;
  expect('a start without a mark, cancelled before its answer, ends its timeline', gone.state !== 'verified' && free(await left()), gone.state);
  const other = await raw.request('timeline.start', { ...body(p), script: 'alive' + run }); await raw.request('timeline.over', { script: 'dead-with' + run }); const still = (await raw.request('camera.status')).value.leaseHeld;
  expect('control: the word about one script does not end the timeline of another', other.state === 'verified' && still === true, [other.state, still]);
  await raw.request('timeline.over', { script: 'alive' + run });
  // Four traces run at most. Those of scripts that are over make room; those of one that still runs do not.
  const four = async mark => { const got = []; for (let i = 0; i < 4; i++) got.push((await raw.request('camera.trace', { action: 'start', seconds: 60, script: mark })).value?.trace); return got; }, end = ids => Promise.all(ids.filter(Boolean).map(trace => raw.request('camera.trace', { action: 'stop', trace })));
  await four('left' + run); await raw.request('camera.trace', { action: 'fullspeed', script: 'left' + run }); const live = await four('live' + run), fifth = await raw.request('camera.trace', { action: 'start', seconds: 1, script: 'fifth' + run });
  expect('four traces of a script that is over make room for four more; a ninth beside four of a live script is refused', live.every(Boolean) && fifth.state === 'refused', [live, fifth.state]); await end(live);
  await raw.request('camera.trace', { action: 'fullspeed', script: 'slow-over' + run }); const slow = await raw.request('camera.trace', { action: 'start', seconds: 5, slowMs: 60, script: 'slow-over' + run });
  expect('a slowed trace asked for by a script that is over runs at full speed', slow.state === 'verified' && slow.value.slowMs === 0, slow.value); await raw.request('camera.trace', { action: 'stop', trace: slow.value.trace });
} catch (e) { fails.push(e.message); console.log('FAIL ', e.stack); }
console.log(fails.length ? `FAILED ${fails.length}: ${fails.join('; ')}` : 'all passed');
raw.close(); await sim?.stop(); if (made) try { fs.rmSync(made, { recursive: true, maxRetries: 5, retryDelay: 200 }); } catch { /* still held for a moment: it holds nothing of value */ }
process.exit(fails.length ? 1 : 0);
