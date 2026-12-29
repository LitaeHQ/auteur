// Work of one client under way while another pauses the game, in the running game:
//   node tools/check/check-pause.mjs [seconds of pause, 0 for the control] [menu | freeze | dialog]
// A job, a timeline, a car on its way, a plain wait and a wait whose time runs out are started; then the pause comes, a
// third client connects during it, and everything has to go on from where it was and end once. The addon ends the pause.
// "dialog": the world stands still behind a page with Retry and Got It, and the policy has to answer that page while it does.
// On a computer too busy to draw frames the game's clock falls behind, pause or no pause, and the checks of times fail.
import { LanguageHost } from '../../mcp/lang/host.mjs';
import { imageWriter } from '../save-image.mjs';

const seconds = Number(process.argv[2] ?? 5), dialog = process.argv[3] === 'dialog', freeze = dialog || process.argv[3] === 'freeze';
const WORK = `
  const home = await me.pos(); await me.teleport([-1078, 959, 6.5]); await sleep(2500);
  // The streets of a place just come to are there a moment later, longer on a busy computer.
  const line = await until(async () => { const l = (await world.street(await me.pos(), { lineM: 260 })).line; return l?.some(q => Math.hypot(q[0] + 1221.6, q[1] - 946.3) < 25) && l; }, { timeout: 15000, every: 500 }), from = line.findIndex(q => Math.hypot(q[0] + 1221.6, q[1] - 946.3) < 25), start = line[from];
  const stop = line.slice(from).find(q => Math.hypot(q[0] - start[0], q[1] - start[1]) > 90);
  await me.teleport([start[0], start[1] - 12]); await sleep(1500);
  let car = null;  // refused for a moment when the lane has just moved here and the model is not in
  for (let i = 0; i < 5 && !car; i++) car = await spawn.vehicle("bogan", { at: start, heading: Math.atan2(-(line[from + 2][0] - start[0]), line[from + 2][1] - start[1]) * 180 / Math.PI, inside: false }).catch(async e => { if (i === 4) throw e; await sleep(1500); });
  const driver = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00", { at: [start[0] + 4, start[1], start[2]] });
  let show;
  try {
    await car.put(driver, "driver");
    const timer = async () => (await native.batch([["GET_GAME_TIMER"]]))[0], both = async () => native.batch([["GET_GAME_TIMER"], ["GET_FRAME_COUNT"]]), t0 = Date.now(), [w0, f0] = await both();
    const took = async p => { const r = await p, wallMs = Date.now() - t0, [w, f] = await both(); return { r, wallMs, worldMs: w - w0, frames: f - f0 }; };
    await game.every(100, [["GET_GAME_TIMER"]], { for: 9000, keep: 128, name: "pause-check" });
    show = await timeline.start({ duration: 7, tracks: [{ name: "wave", kind: "value", value: "sin(t)" }], cues: [{ at: 1, calls: [["GET_GAME_TIMER"]] }, { at: 5, calls: [["GET_GAME_TIMER"]] }] });
    const wait = took(sleep(6000)), late = took(until.any({ never: cond.dead(me) }, { timeout: 7000, soft: true }));
    const drive = driver.drive(car, { to: stop, speedKmh: 40 }), there = took(until(cond.near(car, stop, 20), { timeout: 30000 }));
    for (const p of [wait, late, there]) p.catch(() => {});
    const out = { wait: await wait, late: await late, there: await there };
    await drive; await sleep(Math.max(0, 9500 - (await timer() - w0)));
    const job = await game.job("pause-check"), gaps = (job.history || []).map(h => Number(Array.isArray(h) ? h[0] : h?.last?.[0] ?? h?.[0])).filter(Number.isFinite);
    const end = await show.status();
    return { ...out, job: { state: job.state, ticks: job.ticks, times: gaps.length, twice: gaps.length - new Set(gaps).size, longestGapMs: Math.max(0, ...gaps.slice(1).map((v, i) => v - gaps[i])) },
      timeline: { playback: end.playback, endedBy: end.endedBy, cues: end.cues.map(c => c.count), clock: end.clock, problems: end.problems } };
  } finally {
    await show?.stop().catch(() => {}); await game.stopJob("pause-check").catch(() => {});
    await driver.delete(); await car.delete(); await me.teleport(home);
  }`;
const READ = 'const a = Date.now(), p = await game.paused(), j = await game.job("pause-check"), at = await me.pos(), v = (await native.batch([["GET_GAME_TIMER"]]))[0]; return { ms: Date.now() - a, paused: p.paused, why: p.why, ready: p.serving.ready, ticks: j.ticks, timer: v, at }';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const worker = new LanguageHost(), other = new LanguageHost(), late = new LanguageHost(), save = imageWriter(), fails = [];
const expect = (what, ok, got) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}  ${JSON.stringify(got)}`); if (!ok) fails.push(what); };
const near = (v, want, by) => Math.abs(v - want) <= by;
try {
  const work = worker.run(WORK, { timeoutMs: 60000 }); work.catch(() => {});
  let going = null, over = false; work.finally(() => { over = true; }).catch(() => {});
  for (let i = 0; i < 100 && !going && !over; i++) { going = (await other.run('return (await game.jobs()).some(j => j.name === "pause-check" && j.state === "running")')).value; if (!going) await sleep(300); }
  if (!going) { const r = await work.catch(e => ({ error: e.message })); throw Error('the work never started: ' + (r.error || JSON.stringify(r.value))); }
  await sleep(1500);
  let forS = 0; const before = seconds ? (await other.run('return (await game.paused()).stoodStillMs')).value : 0;
  if (seconds) {
    const opened = await other.run(`return await game.pause({ seconds: ${seconds}, freeze: ${freeze} })`, { timeoutMs: 15000 });
    expect('the game is paused', opened.ok && opened.value.paused && opened.value.state === 'verified', opened.ok ? [opened.value.why, opened.value.closesInS] : opened.error);
    if (dialog) {
      const up = await other.run(`return await game.dialogs({ auto: "dismiss", afterMs: ${(seconds - 1.5) * 1000}, show: { heading: "Auteur check", text: "Work goes on behind this.", buttons: ["Retry", "Got It"], seconds: ${seconds} } })`, { timeoutMs: 15000 });
      expect('a page is up over it, with Got It as its safe button', up.ok && up.value.dialogs.length === 1 && up.value.dialogs[0].safe === 'Got It', up.ok ? up.value.dialogs : up.error);
    }
    const one = await other.run(READ), picture = seconds >= 5 ? await other.run('return await shot({ source: "game" })', { timeoutMs: 15000 }) : null;
    const two = await other.run(READ), third = await late.run('const p = await game.paused(); return { why: p.why, forS: p.forS, at: await me.pos() }', { timeoutMs: 10000 });
    expect('reads are answered during the pause, and the world stands still in them', one.ok && two.ok && one.value.paused && two.value.paused && one.value.timer === two.value.timer && one.value.ticks === two.value.ticks && Math.max(one.value.ms, two.value.ms) < 1500, [one.value ?? one.error, two.value ?? two.error]);
    if (picture) { expect('a picture is taken during the pause', picture.ok && picture.images?.length, picture.ok ? picture.value : picture.error); for (const i of picture.images || []) console.log(save(i)); }
    expect('a client that connects during the pause is told and answered', third.ok && !!third.value.why && third.value.at?.length === 3, third.value ?? third.error);
    const t = Date.now();
    for (;;) { const p = await other.run('return await game.paused()', { timeoutMs: 8000 }); if (p.ok && !p.value.paused) { forS = (p.value.stoodStillMs - before) / 1000; break; } if (Date.now() - t > (seconds + 12) * 1000) throw Error('the pause did not end: ' + JSON.stringify(p.value ?? p.error)); await sleep(200); }
  }
  if (dialog) {
    const p = await other.run('const p = await game.paused(); return { up: p.dialogs.length, last: p.answered.at(-1) }'), l = p.value?.last;
    expect('the policy answered the page with Got It, and it is gone', p.ok && p.value.up === 0 && l?.heading === 'Auteur check' && l.chose === 'Got It' && l.by === 'policy', p.ok ? p.value : p.error);
  }
  const r = await work; if (!r.ok) throw Error('the work failed: ' + r.error);
  const v = r.value; console.log(JSON.stringify(v));
  const stood = v.wait.wallMs - v.wait.worldMs;
  if (seconds) expect('the time the world stood still is the length of the pause', near(stood, seconds * 1000, 2500), { stood, forS });
  else expect('control: nothing stood still', Math.abs(stood) < 400, stood);
  expect('a wait of 6 s took 6 s of the world', near(v.wait.worldMs, 6000, 700), v.wait.worldMs);
  expect('a wait that never comes true ran out', v.late.r.timedOut === true, v.late.r);
  expect('it ran out after 7 s of the world', near(v.late.worldMs, 7000, 900), v.late.worldMs);
  expect('the car arrived', v.there.worldMs < 30000, v.there);
  // How many ticks fit in its 9 s depends on the frame rate; that none is missing shows in the gaps, which together make up the 9 s.
  expect('the job ran to its end, each tick once, with no gap', v.job.state === 'timed_out' || v.job.state === 'done' ? v.job.ticks <= 92 && v.job.twice === 0 && v.job.longestGapMs <= 250 && v.job.ticks * v.job.longestGapMs >= 8500 : false, v.job);
  expect('the timeline ended once by itself and fired each cue once', v.timeline.cues.every(c => c === 1), v.timeline);
} catch (e) { fails.push(e.message); console.log('FAIL ', e.message); } finally {
  // Whatever went wrong: no lane is left behind a menu.
  if (dialog) await other.run('return await game.dialogs({ auto: "dismiss", afterMs: 800 })', { timeoutMs: 8000 }).catch(() => {});
  const r = await other.run('const p = await game.paused(); return p.paused || p.dialogs.length ? await game.resume() : { state: "running" }', { timeoutMs: 15000 }).catch(e => ({ ok: false, error: e.message }));
  console.log('left', JSON.stringify(r.ok ? { state: r.value.state, reason: r.value.reason } : r.error));
}
console.log(fails.length ? `FAILED ${fails.length}: ${fails.join('; ')}` : `all passed (${seconds} s ${seconds ? dialog ? 'dialog' : freeze ? 'freeze' : 'menu' : 'control'})`);
process.exit(fails.length ? 1 : 0);
