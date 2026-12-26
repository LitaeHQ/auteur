// Whether the game's own camera is back after a client that held it is gone, in the running game:
//   node tools/check/check-camera.mjs
// One client traces the camera frame by frame and only watches. Another starts a timeline that loops for a minute and
// is then lost, in four ways: it stops the timeline (the plain case), its script dies on an error, its script runs out of
// time, and its whole process is killed. A fifth round is the control: nobody goes away, and the camera must NOT be back.
// Then a client slows the game with a trace (cam.trace({ slowMs })) and is lost in the same ways: the frames must be as
// short again as before, while its trace goes on.
// Each round compares the rendered camera with the game's own and with where it was before, and takes a picture.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { LanguageHost } from '../../mcp/lang/host.mjs';
import { imageWriter } from '../save-image.mjs';

const SHOT = `const p = await me.pos(); const h = await timeline.start({ duration: 60, loop: true, tracks: [{ name: "cam", kind: "camera", aim: me, keys: [
  { at: 0, pos: [p[0] + 5, p[1] + 3, p[2] + 2.5], fov: 40 }, { at: 60, pos: [p[0] + 5, p[1] - 3, p[2] + 2.5], fov: 40 }] }] }); await sleep(700);`;
const SLOW = 'const t = await cam.trace({ seconds: 60, slowMs: 90 }); log(t.trace); await sleep(6000);';
const HELD = process.argv[2] === '--held', SLOWED = process.argv[2] === '--slowed';
if (HELD || SLOWED) {
  // The client that is killed: it says when it holds the camera, and never ends by itself.
  const mine = new LanguageHost();
  if (SLOWED) setTimeout(() => console.log('holding'), 6000);  // its script is still running then: only the process ends it
  const r = await mine.run(HELD ? SHOT + ' return h.id' : SLOW + ' await sleep(60000)', { timeoutMs: 70000 });
  console.log(r.ok ? 'holding ' + r.value : 'failed ' + r.error);
  setInterval(() => {}, 1000);
} else {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const watcher = new LanguageHost(), save = imageWriter(), fails = [];
  const expect = (what, ok, got) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}  ${JSON.stringify(got)}`); if (!ok) fails.push(what); };
  const ask = async (code, ms = 20000) => { const r = await watcher.run(code, { timeoutMs: ms }); if (!r.ok) throw Error(r.error); return r; };
  // How a client is lost. Each answers once the loss is under way; the trace says when the camera came back.
  const ways = {
    'stopped by its client': async other => { const r = await other.run(SHOT + ' await h.stop(); return true'); if (!r.ok) throw Error(r.error); },
    'its script died on an error': async other => { const r = await other.run(SHOT + ' null.nothing()'); if (r.ok || !/nothing/.test(r.error)) throw Error('the script did not die as meant: ' + r.error); },
    'its script ran out of time': async other => { const r = await other.run(SHOT + ' await sleep(30000)', { timeoutMs: 2500 }); if (r.ok || !/stopped after/.test(r.error)) throw Error('the script did not run out of time: ' + r.error); },
    'its process was killed': async () => {
      const child = spawn(process.execPath, [fileURLToPath(import.meta.url), '--held'], { stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true });
      try {
        const said = await new Promise((ok, no) => { child.stdout.once('data', d => ok(String(d))); child.once('exit', () => no(Error('the client ended before it held the camera'))); setTimeout(() => no(Error('the client never held the camera')), 25000).unref(); });
        if (!/^holding/.test(said)) throw Error(said);
      } finally { child.kill('SIGKILL'); }
    },
    'control, nobody went away': async other => { const r = await other.run(SHOT + ' return true'); if (!r.ok) throw Error(r.error); },
  };
  let other = null;
  try {
    // The player stands still, so the game's own camera stays where it is and "back" can be compared with "before".
    const from = (await ask('const p = await me.pos(); await me.teleport([-2548, -3208.3]); await sleep(2000); return p')).value;
    for (const [way, lose] of Object.entries(ways)) {
      other = new LanguageHost();
      const id = (await ask('return (await cam.trace({ seconds: 60 })).trace')).value;
      await sleep(400);
      await lose(other);
      await sleep(900);
      const seen = await ask(`const t = await cam.traced(${JSON.stringify(id)}, { stop: true }), d = (a, b) => Math.hypot(...a.map((v, i) => v - b[i])), on = t.rows.filter(r => r.script);
        const lastOn = t.rows.findLastIndex(r => r.script), after = t.rows.slice(lastOn + 1), first = t.rows[0], last = t.rows.at(-1);
        await shot({ maxWidth: 640 });
        return { rows: t.rows.length, missed: t.missed, held: on.length, timelineFrames: t.rows.filter(r => r.timeline).length, framesAfter: after.length,
          fromBeforeM: d(last.pos, first.pos), fromOwnM: d(last.pos, last.own), shotFromOwnM: on.length ? d(on.at(-1).pos, on.at(-1).own) : 0, fov: [first.fov, on.at(-1)?.fov, last.fov], script: last.script, own: last.ownOnScreen,
          status: (await cam.status()).value.leaseHeld }`);
      const v = seen.value; for (const i of seen.images || []) console.log(way + ':', save(i));
      expect(`${way}: the script camera was on screen first, metres from the game's own`, v.held > 15 && v.shotFromOwnM > 1, [v.held, v.shotFromOwnM]);
      if (way.startsWith('control')) expect(`${way}: the camera is still the timeline's`, v.script && !v.own && v.framesAfter === 0 && v.fromOwnM > 1, v);
      else expect(`${way}: the game's own camera is back where it was`, !v.script && v.own && v.framesAfter > 5 && v.fromOwnM < 0.05 && v.fromBeforeM < 0.3 && Math.abs(v.fov[2] - v.fov[0]) < 1 && !v.status, v);
      if (way.startsWith('control')) await other.run('await cam.release(); return true');
    }
    // The slowed game. The watcher's own trace gives the frame times; the middle one is taken, one hitch counts for nothing.
    const pace = async () => (await ask(`const t = await cam.trace({ seconds: 5 }); await sleep(1500); const { rows } = await t.stop(), d = rows.slice(1).map((r, i) => r.clockMs - rows[i].clockMs).sort((a, b) => a - b); return +d[d.length >> 1].toFixed(1)`)).value;
    // The game finds its own pace again in a second or two after every frame was made long: measured at most four times, all are printed.
    const settled = async before => { const seen = []; do seen.push(await pace()); while (seen.at(-1) >= before * 1.5 + 5 && seen.length < 4); return seen; };
    const losses = {
      'its script returned': o => o.run(SLOW + ' return true'),
      'its script died on an error': o => o.run(SLOW + ' null.nothing()'),
      'its script ran out of time': o => o.run(SLOW + ' await sleep(30000)', { timeoutMs: 7500 }),
    };
    for (const [way, lose] of Object.entries(losses)) {
      other = new LanguageHost(); const before = await pace(), run = lose(other); await sleep(700);
      let during = await pace(); if (during < 85) during = await pace();  // a new client may need a second before its script starts
      const said = await run, id = String(said.logs).match(/camera-trace-\d+/)?.[0];
      if (!id) throw Error('the slowing script never started its trace: ' + said.error);
      const { goes, slowMs } = (await ask(`const t = await cam.traced("${id}"); return { goes: t.running, slowMs: t.slowMs }`)).value, after = await settled(before);
      expect(`slowed, ${way}: slow while it ran, as fast as before afterwards, its trace still going`, during >= 85 && slowMs === 0 && after.at(-1) < before * 1.5 + 5 && goes === true, { before, during, after, goes, slowMs });
      await ask(`await cam.traced("${id}", { stop: true }); return true`);
    }
    const quick = await pace(), child = spawn(process.execPath, [fileURLToPath(import.meta.url), '--slowed'], { stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true });
    let during;
    try { await new Promise((ok, no) => { child.stdout.once('data', ok); child.once('exit', () => no(Error('the slowing client ended by itself'))); }); during = await pace(); } finally { child.kill('SIGKILL'); }
    await sleep(700); const after = await settled(quick);
    expect('slowed, its process was killed: slow while it lived, as fast as before afterwards', during >= 85 && after.at(-1) < quick * 1.5 + 5, { before: quick, during, after });
    await ask(`await me.teleport(${JSON.stringify(from)}); return true`);
  } catch (e) { fails.push(e.message); console.log('FAIL ', e.message); }
  console.log(fails.length ? `FAILED ${fails.length}: ${fails.join('; ')}` : 'all passed');
  process.exit(fails.length ? 1 : 0);
}
