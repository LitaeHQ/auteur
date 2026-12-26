// An order to end a mission lives no longer than the client that gave it, and never longer than its time limit:
//   node tools/check/check-story-orders.mjs [mission title, "Lab Fees"]
// Starts that mission (this changes the story: only in a game whose save may be thrown away). An order waits here
// two seconds before it may run (afterMs), which gives its client time to leave. The last order is the control: the same
// one, from a client that stays, does end the mission.
import net from 'node:net';
import { LanguageHost } from '../../mcp/lang/host.mjs';

const sleep = ms => new Promise(r => setTimeout(r, ms)), fails = [];
const expect = (what, ok, got) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}  ${JSON.stringify(got)}`); if (!ok) fails.push(what); };
const main = new LanguageHost();
const run = async (code, timeoutMs = 20000) => { const r = await main.run(code, { timeoutMs }); if (!r.ok) throw Error(r.error); return r.value; };
const mission = async () => (await run('return await story.running()')).mission;
// A client of its own on the pipe, that can go away in the middle of a request.
const client = async () => {
  const s = net.connect(process.env.AUTEUR_PIPE || '\\\\.\\pipe\\auteur');
  await new Promise((yes, no) => { s.once('connect', yes); s.once('error', no); });
  s.setEncoding('utf8'); s.on('error', () => {});
  let text = '', answered = null; const answer = new Promise(r => { answered = r; });
  s.on('data', d => { text += d; for (let i; (i = text.indexOf('\n')) >= 0; text = text.slice(i + 1)) { let m; try { m = JSON.parse(text.slice(0, i)); } catch { continue; } if (m.id === 1) answered(m.ok === false ? { state: 'error', reason: m.error } : m.result); } });
  return { order: (script, afterMs, limitMs) => { s.write(JSON.stringify({ id: 1, op: 'story.act', action: 'leave', confirm: true, script, afterMs, limitMs }) + '\n'); return Promise.race([answer, sleep(16000).then(() => ({ state: 'no answer' }))]); }, go: () => s.destroy() };
};
try {
  const s = await run(`await story.holdSaves(900); const s = await story.start(${JSON.stringify(process.argv[2] || 'Lab Fees')}, { confirm: true }); return { state: s.state, r: await story.running() }`, 100000);
  expect('the mission runs', s.state === 'verified' && !!s.r.mission, [s.state, s.r.mission?.title, s.r.mission?.stage]);

  const script = s.r.mission?.script; if (!script) throw Error('no mission to give orders to');
  const leaver = await client(); let early = null; leaver.order(script, 2000).then(r => { early = r; });
  await sleep(500); expect('the order waits', early === null, early); leaver.go();
  await sleep(3000);
  let m = await mission(); expect('its client left before it ran: the mission goes on', !!m, m && [m.title, m.stage, m.phase]);

  // 3.5 s after the first order, inside its limit of 2 + 6 s: a new one is taken, so the first was withdrawn and did not
  // run out. The new one gets no time to run in at all (limitMs 0), so it must run out and do nothing.
  const waiter = await client(), t = Date.now(), late = await waiter.order(script, 2000, 0), took = Date.now() - t; waiter.go();
  expect('a new order is taken, and runs out at its limit', late.state === 'timed_out' && took > 1900 && took < 5000, [late.state, late.reason, took]);
  m = await mission(); expect('it did nothing: the mission goes on', !!m, m && [m.title, m.stage, m.phase]);

  // It waits longer than the 6 s limit: the limit counts from when it may run.
  const stayer = await client(), t2 = Date.now(), done = await stayer.order(script, 8000); expect('control: the order of a client that stays is carried out, after the 8 s it was to wait', done.state === 'dispatched' && Date.now() - t2 > 7900, [done.state, done.reason, Date.now() - t2]);
  let over = false; for (let i = 0; i < 20 && !over; i++) { over = !(await mission()); if (!over) await sleep(1000); } stayer.go();
  expect('control: it ended the mission', over, over);
} catch (e) { fails.push(e.message); console.log('FAIL ', e.message); }
console.log(fails.length ? `FAILED ${fails.length}: ${fails.join('; ')}` : 'all passed');
process.exit(fails.length ? 1 : 0);
