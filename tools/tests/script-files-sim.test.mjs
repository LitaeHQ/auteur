// A script of several hundred KB with an animation of tens of thousands of numbers beside it, over MCP, as an agent hands it over:
// played in the simulator and read back, and kept in the game with stay. Needs the built simulator.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { agent, built, game, until } from './resident-kit.mjs';

test('a long script plays a file of numbers, and one that stays reads its data again', { skip: !built && 'the simulator is not built' }, async () => {
  const g = await game('files'), sim = await g.start(), a = await agent('files');
  try {
    const put = (name, text) => { fs.writeFileSync(path.join(g.dir, name), text); return path.join(g.dir, name); };
    const frames = Array.from({ length: 90 }, (_, f) => Array.from({ length: 120 }, (_, i) => [4 + i % 12 + Math.sin(f / 9 + i), 4 + Math.floor(i / 12), 2 + Math.cos(f / 9 + i)].map(n => Math.round(n * 1000) / 1000)));
    put('dance.json', JSON.stringify(frames));
    const long = Array.from({ length: 5000 }, (_, i) => `const step${i} = x => x + ${i}; // one of the many lines of a long script`).join('\n');
    const film = put('film.js', `${long}
const frames = await file.read("dance.json"), [x, y, z] = await me.pos(), at = o => [x + o[0], y + o[1], z + o[2]];
const cones = await Promise.all(frames[0].map(o => spawn.model("prop_am_roadcone_01a", { at: at(o) })));
await Promise.all(cones.map(c => c.freeze(true)));
for (const f of frames) await Promise.all(f.map((o, i) => native.SET_ENTITY_COORDS_NO_OFFSET(cones[i], at(o), false, false, false, 0)));
const off = await Promise.all(cones.map(async (c, i) => { const p = await c.pos(), q = at(frames.at(-1)[i]); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); }));
await check("all stand where the last frame says", Math.max(...off) < 0.05);
return { numbers: frames.flat(2).length, last: step4999(1) };`);
    assert.ok(fs.statSync(film).size > 300000);
    const r = await a.tool('run', { file: film, timeout_s: 60 });
    assert.ok(r.ok, r.text); assert.match(r.text, /"numbers":32400,"last":5000/); assert.match(r.text, /passed: all stand where/);

    put('words.txt', 'from the file');
    const stay = put('stay.js', 'log(await file.read("words.txt"));\nawait sleep(1500);\nlog(await file.read("gone.txt"));');
    const s = await a.tool('run', { file: stay, stay: 'reader' });
    assert.ok(s.ok, s.text);
    const said = await until('it reads and fails', async () => { const t = (await a.tool('routines')).text; return /line 3 of stay\.js/.test(t) && t; });
    assert.match(said, /from the file/); assert.match(said, /there is no file .*gone\.txt/);
    await a.tool('routines', { stop: 'reader' });

    // Begun from inside a script, with an undo that reads as well.
    const inner = put('inner.js', 'return await routines.start("inner", async () => { log(await file.read("words.txt")); await sleep(60000); }, { stay: true, undo: async () => { await file.read("words.txt"); } });');
    const i = await a.tool('run', { file: inner });
    assert.ok(i.ok, i.text);
    await until('it reads', async () => /inner: stays[^]*from the file/.test((await a.tool('routines')).text));
    const ended = await a.tool('routines', { stop: 'inner' });
    assert.ok(ended.ok, ended.text); assert.doesNotMatch(ended.text, /undo failed/);
  } finally { await a.kill(); await sim.stop(); g.clean(); }
});
