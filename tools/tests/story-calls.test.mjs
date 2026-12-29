// The calls that move the story, against an addon that keeps a small story of its own: what each asks for, what it reads
// back, and that it says "verified" only when the story really shows it. The game itself is asked in the module's checks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { install } from '../../mcp/lang/modules/story.mjs';
import { install as installMap } from '../../mcp/lang/modules/story_map.mjs';

const hex = n => '0x' + n.toString(16).toUpperCase().padStart(8, '0');
const A = { node: hex(0xA1), guid: '0x1:0x1', name: '0x000000AA', title: 'The Errand', at: [100, 0, 5], next: hex(0xB1) }, B = { node: hex(0xB1), guid: '0x2:0x2', name: '0x000000BB', title: 'The Ferry', at: [900, 0, 5], next: hex(0xC1) };
// A graph as the addon reads it: both missions in a row, then the node that chapter 2 has while it is on, and one that lies behind.
const TWO = '0x63F7F2EB', TAG = '0x' + [0].map(() => { let h = 0; for (const c of Buffer.from('contenttag')) { h = (h + c) >>> 0; h = (h + (h << 10)) >>> 0; h = (h ^ (h >>> 6)) >>> 0; } h = (h + (h << 3)) >>> 0; h = (h ^ (h >>> 11)) >>> 0; return (h + (h << 15)) >>> 0; })[0].toString(16).toUpperCase().padStart(8, '0');
const graph = { build: 'test', entry: '0x00000001', count: 5, contents: { [A.guid]: A, [B.guid]: B }, rows: [{ node: '0x00000001', ports: { p: [A.node] } }, { node: A.node, guid: A.guid, ports: { p: [B.node] } }, { node: B.node, guid: B.guid, ports: { p: [hex(0xC1)] } }, { node: hex(0xC1), ports: { p: [hex(0xD2)] } }, { node: hex(0xD2), ports: {}, has: { [TAG]: TWO } }] };

// `deaf`: the addon says it did it, and the story stays as it was.
// `talk`: the script of the first mission lies ready at its marker, and only talking to its person begins it.
function world({ deaf = false, talk = false, opening = 0 } = {}) {
  const s = { active: new Set([A.node, hex(0x10)]), done: new Set(['0x00000001']), flags: {}, running: null, thread: 1, stage: 1, wallet: 50, health: 100, pos: [500, 0, 5], changed: null, held: 0, lines: [] };
  const begin = (m, stage) => { s.running = m; s.stage = stage; s.thread++; }, pass = m => { s.active.delete(m.node); s.done.add(m.node); s.active.add(m.next); s.flags[m.name] = 7; s.running = null; };
  const answer = {
    'story.status': () => ({ flow: { running: true, ticking: !s.running && !s.opening, busy: false, activeNodes: s.active.size }, money: { wallet: s.wallet }, savesHeld: !!s.changed || s.held > 0, storyChanged: s.changed && { by: s.changed, agoS: 0 } }),
    'story.nodes': p => ({ missions: [A, B].filter(m => s.active.has(m.node) && s.alone !== m).map(m => ({ ...m, stateFlags: s.flags[m.name] ?? 0, unlocked: true, waiting: true })), activeIds: [...s.active], doneIds: [...s.done], ticking: !s.running,
      asked: p.names ? { flags: Object.fromEntries(p.names.map(n => [n, s.flags[n] ?? 0])) } : Object.fromEntries((p.nodes || []).map(n => [n, s.active.has(n) ? 'active' : s.done.has(n) ? 'done' : 'none'])) }),
    'story.running': () => ({ missions: s.running ? [{ ...s.running, ...(s.alone === s.running ? { node: null } : {}), kind: 'mission', stage: hex(s.stage), phase: 1, script: '0x5', thread: s.thread, hostState: 8 }] : [], content: s.ready && !s.running ? [{ guid: s.ready.guid, name: s.ready.name, title: s.ready.title, script: '0x5' }] : s.running ? [{ guid: s.running.guid, name: s.running.name, title: s.running.title, script: '0x5' }] : [], objective: s.running ? 'Go there' : null, state: 'verified' }),
    'story.act': p => {
      if (deaf) return {};
      if (p.action === 'pass') { pass(s.running); s.changed = 'story.pass'; } else if (p.action === 'leave') s.running = null;
      else if (p.action === 'retry') begin(s.running, s.stage); else if (p.action === 'skip') { begin(s.running, s.stage + 1); s.changed = 'story.skip'; } else begin(s.running, 1);
      return {};
    },
    'story.flow': p => {
      s.lines.push(p.line); const [verb, ...nodes] = p.line.split(' ');
      if (!deaf && verb === 'jump') { for (const n of s.active) s.done.add(n); s.active = new Set(nodes); s.changed = 'flow'; }
      if (!deaf && verb === 'pass') { pass([A, B].find(m => m.node === nodes[0])); s.changed = 'flow'; }
      return { output: `flow: ${verb}` };
    },
    'story.flags': p => ({ flags: Object.fromEntries(p.flags.map(f => [f, f === (s.active.has(hex(0xD2)) ? TWO : '0x01612DBB')])) }),
    'saves.hold': p => { s.held = p.ms; if (p.keepStory) s.changed = null; return { held: s.held > 0 }; },
    'money.add': p => { const before = s.wallet; s.wallet += p.amount; return { before, after: s.wallet, amount: p.amount, state: 'verified' }; },
  };
  class GtaError extends Error {}
  const op = async (name, p) => ({ ...answer[name](p), state: 'verified' }), req = async (name, p) => ({ ok: true, state: 'verified', value: answer[name](p) });
  const go = async p => { if (s.opening) s.moved++; s.pos = [p[0], p[1], p[2] ?? 5]; if (Math.hypot(p[0] - A.at[0], p[1] - A.at[1]) < 1 && s.active.has(A.node) && !s.running && !deaf) { if (talk) s.ready = A; else begin(A, 1); } };
  const me = { pos: async () => s.pos, vehicle: async () => null, teleport: go, health: async () => s.health, setHealth: async v => { s.health = v; if (!deaf) s.running = null; } };
  const globals = { me, native: { call: async () => 0 } };
  if (talk) {
    // The nearer one belongs to the story too, but the mark is on the other: that is whom the mission waits for.
    const peds = { p1: { label: 'cs_keeper', at: [101, 0, 5], mark: 0 }, p2: { label: 'a_m_somebody', at: [108, 0, 5], mark: 3 } }; s.pressed = [];
    globals.world = { scan: async () => ({ peds: Object.entries(peds).map(([handle, p]) => ({ handle, label: p.label })) }) };
    globals.native.batch = async list => list.map(([n, h]) => (n === 'GET_ENTITY_COORDS' ? peds[h].at : peds[h].mark));
    me.goto = async who => { s.beside = who.handle; return { offM: 1 }; }; me.setHeading = async () => {};
    me.press = async (c, { seconds }) => { s.pressed.push(c); if (c === 'INPUT_INTERACT_LOCKON') { s.holds = true; await new Promise(r => setTimeout(r, seconds * 20)); s.holds = false; } else if (s.holds && s.beside === 'p2') { if (opening) { s.opening = true; s.moved = 0; setTimeout(() => { s.opening = false; begin(A, 1); }, opening); } else begin(A, 1); } };
  }
  const ctx = { op, req, GtaError, E: { storyGraph: graph, storyQuietMs: { any: 5, afterJump: 10 } }, s: { h: { game_build: 'test' } }, globals, Ped: class { constructor(h) { this.handle = h; } }, sleep: () => new Promise(r => setTimeout(r, 1)) }, { story } = install(ctx).globals;
  globals.story = story; Object.assign(story, installMap(ctx).into.story);
  return { s, story, begin, globals };
}
const yes = { confirm: true, seconds: 0.3 };

test('nothing that moves the story goes without confirm', async () => {
  const { s, story, begin } = world(); begin(A, 1);
  for (const f of ['pass', 'leave', 'fail', 'skip', 'retry', 'restart']) await assert.rejects(story[f](), /confirm: true/, f);
  s.running = null;
  await assert.rejects(story.jump(B.node), /confirm: true/);
  await assert.rejects(story.start('The Errand'), /confirm: true/);
  assert.deepEqual(s.lines, []); assert.equal(s.changed, null);
});
test('a mission that waits for a talk is begun by it: whoever has the mark is held first, then talked to', async () => {
  const { s, story } = world({ talk: true }), r = await story.start('The Errand', { confirm: true, seconds: 5 });
  assert.equal(r.state, 'verified', r.reason); assert.equal(r.mission.title, 'The Errand');
  assert.deepEqual(r.met.map(m => [m.who, m.marked, m.talked]), [['a_m_somebody', true, true]]);
  assert.equal(s.pressed[0], 'INPUT_INTERACT_LOCKON'); assert.equal(s.pressed.length, 2);
});
test('the opening a talk has begun is left alone: nobody is taken away from it', async () => {
  const { s, story } = world({ talk: true, opening: 300 }), r = await story.start('The Errand', { confirm: true, seconds: 9 });
  assert.equal(r.state, 'verified', r.reason); assert.equal(s.moved, 0);
});
test('a mission that one of the two leads plays alone is started as that lead', async () => {
  for (const [who, wanted] of [['Lucia Caminos', ['Lucia']], ['Jason Duval (Cutscene only), Lucia Caminos', ['Lucia']], ['Jason Duval, Lucia Caminos', []], [null, []]]) {
    const { story, globals } = world(), became = []; story.find = async () => [{ title: 'The Errand (Mission)', who }];
    globals.me.switchTo = async w => { became.push(w); return { character: w, switched: true }; };
    const r = await story.start('The Errand', yes);
    assert.equal(r.state, 'verified', r.reason); assert.deepEqual(became, wanted, String(who)); assert.deepEqual(r.as, wanted.length ? { character: 'Lucia' } : undefined);
  }
});
test('a mission the story begins by itself is known as the one that runs, though it was never on offer', async () => {
  const { story, s, begin } = world(); s.alone = B; s.active.add(B.node); begin(B, 1);
  const r = await story.running(); assert.equal(r.inProgress, true); assert.equal(r.mission.title, 'The Ferry'); assert.equal(r.mission.node, B.node);
  const on = await story.start('The Ferry', yes); assert.equal(on.state, 'verified'); assert.equal(on.already, true);
  assert.equal((await story.leave(yes)).state, 'verified'); assert.equal((await story.running()).inProgress, false);
  await assert.rejects(story.start('The Ferry', yes), /begins it by itself/);
});
test('a mission is started by its title, begun again, moved on and given up, and the story is as it was', async () => {
  const { story, s } = world(), before = await story.snapshot();
  const on = await story.start('the errand', yes);
  assert.equal(on.state, 'verified'); assert.equal(on.mission.title, 'The Errand'); assert.equal(on.objective, 'Go there');
  const again = await story.retry(yes); assert.equal(again.state, 'verified'); assert.equal(again.now.stage, on.mission.stage);
  const next = await story.skip(yes); assert.equal(next.state, 'verified'); assert.notEqual(next.now.stage, on.mission.stage); assert.match(next.saves, /^held/);
  const first = await story.restart(yes); assert.equal(first.state, 'verified'); assert.equal(first.now.stage, on.mission.stage);
  const off = await story.leave(yes); assert.equal(off.state, 'verified');
  assert.equal(s.running, null); assert.ok((await story.changes(before)).same);
});
test('a pass closes the beat and opens the next one; the saves wait until they are let go', async () => {
  const { story } = world(); await story.start(A.node, yes);
  const p = await story.pass(yes);
  assert.equal(p.state, 'verified'); assert.deepEqual(p.changes.done.map(n => n.node), [A.node]); assert.deepEqual(p.changes.opened.map(n => n.node), [B.node]); assert.match(p.saves, /^held/);
  const ferry = await story.pass({ mission: 'The Ferry', ...yes }); assert.equal(ferry.state, 'verified'); assert.equal(ferry.node, B.node);
  await story.holdSaves(0, { keepStory: true }); assert.equal((await story.status()).storyChanged, null);
});
test('a failed mission stays on offer', async () => {
  const { story, s } = world(); await story.start(A.node, yes);
  const f = await story.fail(yes); assert.ok(f.died); assert.equal(f.state, 'verified'); assert.ok(f.changes.same); assert.ok(s.active.has(A.node));
});
test('a jump moves the story, says what changed, and is not made out of a running mission', async () => {
  const { story, s, begin } = world(); begin(A, 1);
  await assert.rejects(story.jump(B.node, yes), /free roam/); s.running = null;
  const before = await story.snapshot(), j = await story.jump(B.node, yes);
  assert.equal(j.state, 'verified'); assert.match(j.saves, /^held/); assert.deepEqual(j.changes.opened.map(n => n.node), [B.node]); assert.deepEqual((await story.changes(before)).done.length, 2);
});
test('"chapter two" and a mission by its title are places to jump to; what lies between is said first', async () => {
  const { story, s } = world(), w = await story.way('chapter two');
  assert.deepEqual([w.what, w.node, w.here, w.chapter.chapter], ['chapter 2', hex(0xD2), false, 1]); assert.deepEqual(w.passes.missions.sort(), ['The Errand', 'The Ferry']); assert.equal(w.passes.nodes, 3); assert.deepEqual(s.lines, []);
  await assert.rejects(story.jump('chapter two'), /2 missions can count as played[\s\S]*confirm: true/);
  const j = await story.jump({ chapter: 2 }, yes); assert.equal(j.state, 'verified'); assert.equal(j.chapter.chapter, 2); assert.deepEqual(s.lines, [`jump ${hex(0xD2)}`]);
  const again = await story.jump('Chapter 2', yes); assert.ok(again.already); assert.equal(s.lines.length, 1);
  await assert.rejects(story.jump('The Errand', yes), /lies behind/);
  const b = world(); assert.deepEqual((await b.story.jump('the ferry', yes)).passed, ['The Errand']); assert.deepEqual(b.s.lines, [`jump ${B.node}`]);
  await assert.rejects(b.story.jump('chapter nine', yes), /Chapters: 1 to 5/); await assert.rejects(b.story.jump('0x99', yes), /no node 0x00000099/); await assert.rejects(b.story.jump(Array(41).fill(B.node), yes), /at most 40 nodes/);
});
test('an addon that says yes while the story stays as it was is not believed', async () => {
  const { story, begin } = world({ deaf: true });
  begin(A, 1);
  for (const f of ['pass', 'leave', 'fail', 'skip', 'retry', 'restart']) assert.equal((await story[f](yes)).state, 'partial', f);
  const none = world({ deaf: true }); assert.equal((await none.story.jump(B.node, yes)).state, 'partial'); assert.equal((await none.story.start(A.node, yes)).state, 'failed');
});
test('without a mission, ending one is an error that says so', async () => {
  const { story } = world();
  for (const f of ['pass', 'leave', 'fail', 'skip', 'retry', 'restart']) await assert.rejects(story[f](yes), /no story mission is running/, f);
  await assert.rejects(story.changes({}), /story\.snapshot/);
});
test('what is on offer is found by words, with its node, and started by them; words that fit nothing name what is on offer', async () => {
  const { story, s } = world(); s.active.add(B.node);
  const [m] = await story.find('the ferry'); assert.deepEqual([m.title, m.offered, m.node], ['The Ferry', true, B.node]);
  assert.equal((await story.start('ferry', { confirm: true, seconds: 0.05 })).offered.title, 'The Ferry');
  await assert.rejects(story.start('zeppelin', yes), /No mission fits[\s\S]*On offer: The /);
  await assert.rejects(story.find(''), /what the mission is about/);
});
