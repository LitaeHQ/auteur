// node tools/check/check-story-jump.mjs [--to "chapter three,chapter five"] [--out file]   (needs a test game with its story at the start)
//
// The big jump, by the call an agent uses: from where the save stands straight to a chapter, far more than a hundred nodes in
// one go. Read back: the chapter by the game's own conditions, the nodes that count as done, that the game made no save, that
// the saves are still held, and that the game goes on with a player who can be used. It is a script of its own and no check
// of the module, as nothing after it would find the story it needs.
import fs from 'node:fs';
import { LanguageHost } from '../../mcp/lang/host.mjs';
import { FREE_A_JUMP } from '../lib/story-stall.mjs';

const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i < 0 ? d : process.argv[i + 1]; };
const host = new LanguageHost(), run = async (code, s) => { const r = await host.run(code, { timeoutMs: s * 1000, whole: true }); if (!r.ok) throw Error(r.error); return r.value; };
const jump = where => `
  const out = { where: ${JSON.stringify(where)} }, words = [];
  await story.holdSaves(1200);
  // A mission that began by itself where the last jump arrived is given up first: a jump works from free roam only.
  for (const end = Date.now() + 40000; Date.now() < end; await sleep(1000)) { const x = await story.status(); if (x.missionInProgress) await story.leave({ confirm: true, seconds: 10 }).catch(() => {}); else if (x.flow.ticking) break; }
  const head = (await events.recent({ limit: 1 })).headSeq, w = await story.way(${JSON.stringify(where)}), t0 = Date.now();
  out.from = w.chapter.chapter; out.between = { missions: w.passes.missions.length, nodes: w.passes.nodes };
  const j = await story.jump(${JSON.stringify(where)}, { confirm: true, seconds: 40 });
  Object.assign(out, { state: j.state, reason: j.reason, chapter: j.chapter, done: j.changes.done.length, s: Math.round((Date.now() - t0) / 1000) });
  if (/not arrived/.test(j.reason || '')) { out.freed = await ${FREE_A_JUMP}(j.output).catch(e => ({ error: e.message })); out.chapterThen = (await story.flags().catch(() => null)); }
  // What breaks a story breaks it in the seconds after: the game is watched for a while and has to go on.
  const f0 = await native.call('GET_FRAME_COUNT'); await sleep(20000); out.frames = await native.call('GET_FRAME_COUNT') - f0;
  const seen = (await events.recent({ since: head })).events.map(e => e.event), s = await story.status();
  out.savesMade = seen.filter(e => /^save_/.test(e)); out.savesHeldForS = s.savesHeldForS; out.running = (await story.running()).mission?.title ?? null; out.health = await me.health();
  out.offered = (await story.missions()).filter(m => m.title).map(m => m.title);
  return out;`;
const rows = [];
let bad = 0;
for (const where of arg('to', 'chapter three,chapter five').split(',').map(t => t.trim())) {
  const r = await run(jump(where), 170).catch(e => ({ where, error: String(e.message).slice(0, 500) })); rows.push(r);
  const wants = { 'the story is there': r.state === 'verified', 'more than 100 nodes done': r.done > 100, 'no save was made': r.savesMade?.length === 0, 'the saves are held': r.savesHeldForS > 0, 'the game goes on': r.frames > 100, 'the player lives': r.health > 0 };
  const failed = Object.entries(wants).filter(([, ok]) => !ok).map(([k]) => k); bad += failed.length ? 1 : 0;
  console.log(failed.length ? 'FAIL' : 'pass', where, failed.length ? `(not: ${failed.join(', ')})` : '', JSON.stringify(r));
  if (r.error) break;
}
if (arg('out')) fs.writeFileSync(arg('out'), JSON.stringify(rows, null, 1));
console.log(`STORY JUMP ${rows.length - bad} of ${rows.length} pass`);
process.exit(bad ? 1 : 0);
