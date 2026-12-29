// node tools/data/survey-missions.mjs run [--seconds 540] [--only <words>] [--again <verdict>]   starts and gives up every mission and beat on offer (needs a test game)
// node tools/data/survey-missions.mjs story [--chapters 1,2] [--titles 'a|b'] [--seconds 540]   the same for every titled mission of the story: jumps to it first
// node tools/data/survey-missions.mjs table                                                      what was found, as a table, and the totals
//
// A jump only goes forward, so "story" takes the missions in the order of the story; one that lies behind waits for the next
// fresh game. Runs side by side take other chapters: each keeps its own note of what it is trying.
//
// Each beat is started by the call an agent uses (story.start), looked at, given up (story.leave), and the whole story is
// compared with what it was before. One line is written per beat as it is done, so any number of runs, each in a fresh game,
// add up. The beat that is being tried is written down first: when the game ends there, the next run says so and goes on.
// One run takes as long as --seconds says, 25 minutes at most, as others wait for the game too.
// The game's saves are held all the while. Kept in build/mission-survey (--dir): what is in it came out of the game.
import fs from 'node:fs';
import path from 'node:path';
import { LanguageHost } from '../../mcp/lang/host.mjs';
import { FREE_A_JUMP } from '../lib/story-stall.mjs';

const ROOT = path.resolve(import.meta.dirname, '..', '..'), [what = 'table', ...rest] = process.argv.slice(2);
const opt = (n, d) => { const i = rest.indexOf('--' + n); return i < 0 ? d : rest[i + 1]; };
const DIR = path.resolve(ROOT, opt('dir', 'build/mission-survey')), ROWS = path.join(DIR, 'rows.jsonl'), NOW = path.join(DIR, `now-${opt('chapters', 'all').replace(/\W/g, '')}.json`);
const rows = () => { const last = new Map(); try { for (const l of fs.readFileSync(ROWS, 'utf8').split('\n').filter(Boolean)) { const r = JSON.parse(l); last.set(r.node, r.stuck ? { ...r, stuck: (Number(last.get(r.node)?.stuck) || 0) + 1 } : r); } } catch (e) { if (e.code !== 'ENOENT') throw e; } return last; };
const add = r => fs.appendFileSync(ROWS, JSON.stringify(r) + '\n');
// started: its script is at a stage. ready: its script is there and waits for something. The story has to be the same afterwards.
// Once in a game, with the first mission that is left, a branch of its own goes on by itself, whichever mission that was: steps
// that hold no mission. The mission itself is on offer again; the table says "and a side step went on".
export const sideOnly = r => !!r.diff && r.offered && r.free && r.health > 0 && !r.diff.undone.length && !r.diff.opened.length && [...r.diff.done, ...r.diff.closed].length <= 3 && [...r.diff.done, ...r.diff.closed].every(n => !n.mission);
export const verdict = r => r.ended ? 'ended the game' : r.stuck ? 'the jump did not end' : r.error ? 'error' : r.start?.state === 'verified' ? (r.clean ? 'started and left' : sideOnly(r) ? 'started and left, and a side step went on' : 'started, not left cleanly') : r.start?.state === 'partial' ? (r.clean ? 'ready, waits' : 'ready, not left cleanly') : 'not started';

const one = (m, jump) => `
  let m = ${JSON.stringify(m)}; const t0 = Date.now(), out = {};
  const quiet = async () => { for (const end = Date.now() + 25000; Date.now() < end; await sleep(1000)) { const x = await story.status(); if (x.missionInProgress) await story.leave({ confirm: true, seconds: 10 }).catch(() => {}); else if (x.flow.ticking) return true; } return false; };
  // One that the story begins by itself is back at once after it was given up, and holds up all the others. The saves are held
  // and the game is a test game: it is passed, and the story goes on from there.
  const freed = async () => { if (await quiet()) return true; const on = (await story.running()).mission; if (!on) return false; const p = await story.pass({ confirm: true, seconds: 40 }).catch(e => ({ state: 'failed', reason: e.message.slice(0, 200) })); out.passedFirst = { title: on.title || on.name, state: p.state, reason: p.reason }; return await quiet(); };
  // An opening that stands still for ever holds the whole story. Dying ends a mission, so it is tried on one of these too.
  const revive = async () => { await me.setHealth(0).catch(() => {}); await sleep(3000); await until(async () => (await me.health()) > 0, { timeout: 30000 }).catch(() => {}); await sleep(3000); return out.freedByDeath = await quiet(); };
  if (!await freed() && !await revive()) return { ...out, held: (await story.running()).mission?.title || 'the story stands still' };
  if (${!!jump}) {
    const w = await story.way(m.title); out.way = { missions: w.passes.missions.length, nodes: w.passes.nodes, here: w.here, chapter: w.chapter };
    if (w.behind) return { skip: 'behind' };
    if (!w.here) { const j = await story.jump(m.title, { confirm: true, seconds: 40 }); out.jump = { stillLoaded: j.stillLoaded, state: j.state, reason: j.reason, done: j.changes.done.length, s: Math.round((Date.now() - t0) / 1000) };
      // A jump that does not end holds the whole story: nothing more can be learned in this game, except what it was doing.
      if (/not arrived/.test(j.reason || '')) {
        out.freed = await ${FREE_A_JUMP}(j.output).catch(e => ({ error: e.message }));
        return { ...out, stuck: true, start: { state: 'failed', reason: 'the jump to it did not end' }, at: { pos: await me.pos(), health: await me.health(), car: !!(await me.vehicle()), story: await story.status().catch(e => e.message), running: await story.running().catch(e => e.message), flow: String((await story.flow().catch(e => ({ output: e.message }))).output).slice(0, 1500) } }; } }
    // Beats go on closing for a while after a long jump: until they rest, a start would be compared with a moving story.
    if (out.jump) { let was = ''; for (let n = 0, still = 0; n < 15 && still < 4; n++) { const x = await story.snapshot(), now = x.done.length + ' ' + x.active.length; still = now === was ? still + 1 : 0; was = now; await sleep(1500); } }
    // Some missions begin by themselves once the story is at them: this one, or another that has to be over first.
    let on = await story.running(); for (const end = Date.now() + 6000; !on.mission && Date.now() < end; on = await story.running()) await sleep(1000);
    if (on.mission && on.mission.node !== w.node) { out.itself = on.mission.title || on.mission.name; out.itselfOver = await freed(); if ((await story.running()).mission) return { ...out, blocked: true, start: { state: 'failed', reason: 'another mission began by itself and could not be ended: ' + out.itself } }; }
    else if (on.mission) {
      const before = await story.snapshot(); out.start = { state: 'verified', itself: true, s: Math.round((Date.now() - t0) / 1000) }; out.running = { mission: on.mission, objective: on.objective }; m = { ...m, node: w.node }; out.m = { node: w.node };
      const l = await story.leave({ confirm: true }).catch(e => ({ state: 'failed', reason: e.message.slice(0, 300) })); out.leave = { state: l.state, reason: l.reason };
      await sleep(2500); const after = await story.running(); out.again = after.mission?.node === w.node; if (out.again) await quiet();
      const x = await story.status(), d = await story.changes(before); out.free = !x.missionInProgress && x.flow.ticking; out.same = d.same; if (!d.same) out.diff = { done: d.done, opened: d.opened.slice(0, 8), closed: d.closed.slice(0, 8), undone: d.undone.slice(0, 8) };
      out.offered = (await story.way(m.title)).here; out.health = await me.health(); out.clean = l.state === 'verified' && out.offered && d.same && out.health > 0; out.s = Math.round((Date.now() - t0) / 1000); return out;
    }
    const o = (await story.missions()).find(x => x.node === w.node) || (await story.missions()).find(x => x.title === m.title); if (!o) return { ...out, start: { state: 'failed', reason: 'after the jump it is not on offer' + (on.objective ? '; on the screen: ' + on.objective : ''), at: await story.running().then(x => ({ ready: x.ready, content: x.content })) } };
    m = { ...m, ...o }; out.m = o; if (!o.at) return { ...out, start: { state: 'failed', reason: 'it has no marker: the story starts it itself' } };
  }
  const before = await story.snapshot();
  if ((await me.health()) <= 0) await until(async () => (await me.health()) > 0, { timeout: 20000 }).catch(() => {});
  const s = await story.start(m.node, { confirm: true, seconds: ${Number(opt('wait', 40))} });
  out.start = { state: s.state, reason: s.reason, s: Math.round((Date.now() - t0) / 1000), script: s.script?.name, ...(s.as ? { as: s.as } : {}), ...(s.met ? { met: s.met } : {}), ...(s.needs ? { needs: s.needs } : {}), changes: { done: s.changes.done.length, opened: s.changes.opened.length } };
  let r = await story.running();
  // An opening scene can last a minute; only after it the mission is at a stage, and can be given up.
  // It is skipped as a player skips it.
  if (s.opening) { const cut = async () => native.call('IS_CUTSCENE_PLAYING').catch(e => e.message); out.scene = { playing: await cut(), skips: 0 };
    for (const end = Date.now() + 60000; !r.mission && Date.now() < end; r = await story.running()) { if (!(await story.status()).flow.ticking) { await me.press('INPUT_SKIP_CUTSCENE', { seconds: 1.5 }).catch(e => { out.scene.no = e.message.slice(0, 200); }); out.scene.skips++; } await sleep(1000); }
    out.scene.after = { playing: await cut(), ticking: (await story.status()).flow.ticking }; if (r.mission) Object.assign(s, { state: 'verified' }), Object.assign(out.start, { state: 'verified', reason: null, opening: Math.round((Date.now() - t0) / 1000) }); }
  for (const end = Date.now() + 6000; s.state === 'verified' && !r.objective && Date.now() < end; r = await story.running()) await sleep(700);
  out.running = { mission: r.mission && { id: r.mission.id, name: r.mission.name, kind: r.mission.kind, stage: r.mission.stage, phase: r.mission.phase }, ready: (r.ready || []).map(x => [x.name, x.title, x.kind, x.stage]), objective: r.objective, content: r.content.length };
  const p = await me.pos();
  out.people = (await world.scan({ radius: 25, kinds: ['peds'] }).catch(() => null))?.peds?.slice(0, 6).map(x => String(x.label ?? x.name ?? '')).filter(Boolean) ?? null;
  if (r.mission) { const l = await story.leave({ confirm: true, seconds: 70 }).catch(e => ({ state: 'failed', reason: e.message.slice(0, 300) })); out.leave = { state: l.state, reason: l.reason }; }
  // Away from the marker, so that it does not begin again, and until the story ticks with nothing running.
  await me.teleport([p[0] + 260, p[1]]).catch(() => {});
  const free = await (async () => { for (const end = Date.now() + 20000; Date.now() < end; await sleep(1000)) { const x = await story.status(); if (!x.missionInProgress && x.flow.ticking) return true; } return false; })();
  const d = await story.changes(before); out.free = free; out.same = d.same; if (!d.same) out.diff = { done: d.done, opened: d.opened.slice(0, 8), closed: d.closed.slice(0, 8), undone: d.undone.slice(0, 8) };
  out.offered = (await story.missions()).some(x => x.node === m.node); out.health = await me.health(); out.clean = free && d.same && out.offered && out.health > 0; out.s = Math.round((Date.now() - t0) / 1000);
  return out;`;

async function run(mode) {
  fs.mkdirSync(DIR, { recursive: true });
  const until = Date.now() + Math.min(Number(opt('seconds', 540)), 1500) * 1000, host = new LanguageHost(), script = async (code, s) => { const r = await host.run(code, { timeoutMs: s * 1000, whole: true }); if (!r.ok) throw Error(r.error); return r.value; };
  try { const m = JSON.parse(fs.readFileSync(NOW, 'utf8')); add({ ...m, ended: true }); fs.rmSync(NOW); console.log('the game ended last time at', m.title || m.node); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  const list = await script('await story.holdSaves(3000); return await story.missions()', 60), done = rows(), story = mode === 'story' ? await titled(script) : null, words = opt('only', '').toLowerCase(), titles = opt('titles', '').toLowerCase().split('|').filter(Boolean), again = opt('again', null);
  const due = (story || list).filter(m => (story || m.at) && (!titles.length || titles.includes(String(m.title).toLowerCase())) && (!words || `${m.title} ${m.id} ${m.node}`.toLowerCase().includes(words)) && (words || !done.has(m.node) || done.get(m.node).stuck === 1 || (again !== null && verdict(done.get(m.node)).includes(again))));
  add({ node: 'offer', at: new Date().toISOString(), all: list.length, marked: list.filter(m => m.at).length }); console.log(`${list.length} on offer, ${due.length} to do`);
  for (const m of due) {
    if (Date.now() > until - 60000) break;
    fs.writeFileSync(NOW, JSON.stringify(m));
    const r = await script(one(m, !!story), story ? 260 : 170).catch(e => ({ error: String(e.message).slice(0, 400) }));
    // A game that is gone answers nothing: then this beat is the one it ended at.
    const alive = await script('return (await story.status()).flow !== undefined', 20).catch(() => false);
    if (!alive) { console.log('NO GAME after', m.title || m.node, r.error || ''); process.exit(5); }
    // A jump from before this run that never ended says nothing about this mission.
    if (/a jump is still|busy 1/.test(r.error || '')) { fs.rmSync(NOW, { force: true }); console.log('STUCK before this mission: the rest needs a fresh game'); process.exit(6); }
    if (r.held) { fs.rmSync(NOW, { force: true }); console.log('HELD by', r.held, JSON.stringify(r.passedFirst || ''), ': the rest needs a fresh game'); process.exit(6); }
    if (r.skip) { fs.rmSync(NOW, { force: true }); console.log(`${r.skip}:`, m.title); continue; }
    const { m: offered, ...said } = r; add({ ...m, ...offered, ...said, node: m.node, title: m.title }); fs.rmSync(NOW, { force: true }); console.log(verdict(r).padEnd(26), m.title || m.id || m.node, r.running?.objective || '', r.start?.reason || r.error || '');
    // Tried once more in a fresh game: it may have been what was played before it.
    if (r.stuck) { console.log('STUCK: the rest needs a fresh game. What it waited for:', JSON.stringify([...new Set((r.freed?.nodes || []).map(n => n.t))].slice(0, 12))); process.exit(6); }
  }
  process.exit(0);
}
// Every mission with a title that has a place in the story's graph, in the order the story comes to them.
async function titled(script) {
  const wanted = opt('chapters', null)?.split(',').map(Number);
  // What comes before a mission has fewer nodes before it than the mission has: in that order no jump passes one that is still to do.
  return script(`const g = await story.graph(), into = new Map(), bare = t => t.toLowerCase().replace(/ \\((mission|optional)\\)$/, '');
    for (const r of g.rows) for (const b of Object.values(r.ports).flat()) (into.get(b) || into.set(b, []).get(b)).push(r.node);
    const before = n => { const s = new Set([n]); for (const q = [n]; q.length;) for (const a of into.get(q.pop()) || []) if (!s.has(a)) s.add(a), q.push(a); return s.size; };
    const list = []; for (const c of [1, 2, 3, 4, 5]) for (const m of await story.find({ chapter: c })) { const at = g.rows.filter(r => r.guid && g.contents[r.guid]?.title && bare(g.contents[r.guid].title) === bare(m.title)).map(r => [before(r.node), r.node]).sort((a, b) => a[0] - b[0])[0]; if (at) list.push({ title: bare(m.title) === m.title.toLowerCase() ? m.title : m.title.replace(/ \\([^)]*\\)$/, ''), node: at[1], chapter: c, far: at[0] }); else log('not in the graph:', m.title); }
    return list.sort((a, b) => a.far - b.far)`, 60).then(l => l.filter(m => !wanted || wanted.includes(m.chapter)));
}
function table() {
  const all = [...rows().values()].filter(r => r.node !== 'offer'), count = {};
  for (const r of all) (count[verdict(r)] ??= []).push(r);
  for (const [v, l] of Object.entries(count).sort((a, b) => b[1].length - a[1].length)) { console.log(`\n${v}: ${l.length}`); for (const r of l) console.log('  ', [r.title || r.id || r.name, r.node, r.running?.mission?.kind || '', r.running?.objective || '', r.start?.reason || r.error || '', r.clean === false ? JSON.stringify({ free: r.free, same: r.same, offered: r.offered, diff: r.diff }).slice(0, 200) : ''].filter(Boolean).join(' | ')); }
  console.log(`\n${all.length} beats tried: ${Object.entries(count).map(([v, l]) => `${l.length} ${v}`).join(', ')}`);
}
if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) { if (what === 'run' || what === 'story') await run(what); else if (what === 'table') table(); else { console.error('run, story or table'); process.exit(2); } }
