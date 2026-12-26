// A changed story never gets into the save by itself: whoever ends a hold, and whichever client leaves.
//   node tools/check/check-story-saves.mjs [mission title, "Gear Up"]
// Passes that mission without playing it, ends every hold and lets every client go, and looks whether the game saves.
// The last step is the control: the change is kept on purpose, and only then the game's saves go on. It writes a save:
// only for a game whose saves may be thrown away, and which is started again from its own copy afterwards.
import { LanguageHost } from '../../mcp/lang/host.mjs';

const sleep = ms => new Promise(r => setTimeout(r, ms)), fails = [];
const expect = (what, ok, got) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}  ${JSON.stringify(got)}`); if (!ok) fails.push(what); };
const as = host => async (code, timeoutMs = 20000) => { const r = await host.run(code, { timeoutMs }); if (!r.ok) throw Error(r.error); return r.value; };
const SAVES = 'const s = await story.status(); return { held: s.savesHeld, holdsS: s.savesHeldForS, changed: s.storyChanged }';
const saved = since => `return (await events.recent({ since: ${since} })).events.filter(e => /^save_/.test(e.event)).map(e => e.event)`;
const stays = new LanguageHost(), run = as(stays), leaves = new LanguageHost();
try {
  const seq = await run('return (await events.recent({ limit: 1 })).headSeq');
  const mission = JSON.stringify(process.argv[2] || 'Gear Up');
  const p = await as(leaves)(`await story.holdSaves(60); return await story.pass({ mission: ${mission}, confirm: true })`, 60000);
  expect('the story is changed: a mission passed', p.state === 'verified' && !p.changes.same, [p.state, p.changes?.closed, p.changes?.opened?.length]);
  expect('the answer says that the saves are held, and how the change is kept', /^held: the changed story.*keepStory/.test(p.saves), p.saves);
  await leaves.worker.terminate(); await sleep(1500);  // its connection goes with it
  // Every timed hold is ended, of every client: what is left is what the addon does for the changed story.
  await run('return await story.holdSaves(0, { everyone: true })');
  let s = await run(SAVES); expect('its client left and every hold is ended: the saves are held all the same', s.held && s.holdsS === 0 && !!s.changed, s);
  // Far teleports make long frames. A hold that is only renewed frame by frame lapsed in one, and the waiting save was made.
  const far = await run('const from = await me.pos(); for (const m of (await story.missions()).filter(m => m.title && m.at).slice(-2)) await me.teleport(m.at); await me.teleport(from, { exact: true }); return (await story.holdSaves(0)).waiting', 60000);
  expect('a save the game asked for is waiting meanwhile', far === true, far);
  await sleep(10000);
  s = await run(SAVES); expect('after long frames and 10 s', s.held && !!s.changed, s);
  const none = await run(saved(seq)); expect('the game has not saved', !none.length, none);
  const kept = await run('const h = await story.holdSaves(0, { keepStory: true, everyone: true }); return { h, s: await story.status() }');
  expect('control: kept on purpose, the lock is off', kept.s.storyChanged === null && !kept.s.savesHeld, [kept.h, kept.s.savesHeld]);
  const waited = await run('return await story.status()'); console.log('      ', JSON.stringify(waited).slice(0, 300));
  let now = []; for (let i = 0; i < 30 && !now.length; i++) { now = await run(saved(seq)); if (!now.length) await sleep(1000); }
  expect('control: and then the game saves', now.includes('save_started'), now);
} catch (e) { fails.push(e.message); console.log('FAIL ', e.message); }
console.log(fails.length ? `FAILED ${fails.length}: ${fails.join('; ')}` : 'all passed');
process.exit(fails.length ? 1 : 0);
