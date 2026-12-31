// Through the real server with no game: help and find inside a script answer as the tools do, an unknown name gets a few
// close calls and not the whole list, and the calls marked as needing no game run without one.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const id = 'auteur-help-in-scripts-' + randomUUID();
process.env.AUTEUR_PIPE = process.platform === 'win32' ? '\\\\.\\pipe\\' + id : join(tmpdir(), id);
process.env.AUTEUR_DATA = join(tmpdir(), id);
process.env.AUTEUR_SETUP = join(tmpdir(), id);  // the example of setup.save is run: never among the user's own
process.env.AUTEUR_BENCH = '1';
const { call, close } = await import('../mcp-call.mjs');
const { API } = await import('../../mcp/lang/api.mjs');
const { isCore, worksWithoutGame } = await import('../../mcp/lang/areas.mjs');
after(() => close());
const text = async (name, args) => (await call(name, args)).content.map(c => c.text ?? '').join('\n');
const run = code => text('run', { code });

test('help and find in a script give the text of the tools', async () => {
  for (const goal of ['make it rain', 'law', 'me.goto', 'production', '']) {
    const told = await run(`return await help(${JSON.stringify(goal)})`);
    assert.ok(told.startsWith('=> ' + await text('help', { goal }) + '\n('), goal + ': ' + told.slice(0, 200));
  }
  const supplied = { goal: 'review a storyboard', scope: 'supplied' };
  assert.ok((await run(`return await help(${JSON.stringify(supplied)})`)).startsWith('=> ' + await text('help', supplied)));
  assert.ok((await run('return await find("fire truck", { kind: "vehicle", limit: 3 })')).startsWith('=> ' + await text('find', { query: 'fire truck', kind: 'vehicle', limit: 3 })));
  assert.match(await run('return await find()'), /the words to look for/);
  assert.match(await run('return await help("x", { sources: ["video"] })'), /require help scope/);
});
test('a script\'s own help or find goes before the global one', async () => {
  assert.match(await run('const find = 3, help = 4; return find + help'), /^=> 7/);
});
test('an unknown name gets the closest calls and how to search', async () => {
  for (const [name, want] of [['spawnVehicle', 'spawn.vehicle'], ['camera', 'cam'], ['wether', 'game.weather'], ['goto', 'me.goto'], ['Vehicles', 'world.vehicles'], ['qzxv', '']]) {
    const said = (await run(`return ${name}(1)`)).split('\n')[0];
    assert.match(said, new RegExp(`${name} is not defined`));
    assert.ok(said.includes(want), said);
    assert.match(said, /help\("what you want to do"\)/);
    assert.ok(said.length < 330, said);
  }
});
test('the calls marked [no game needed] run without a game', async () => {
  const marked = API.filter(a => !a.dynamic && a.example && worksWithoutGame(a.name));
  assert.ok(marked.length > 700, String(marked.length));
  // An example may use a value its caller has to bring; what it may not do is ask for the game.
  // log and check are shown on a car, and looks.find goes on to make the person: they are tried on their own below.
  // capture.matchTones is shown on two pictures of the game taken first; tone-match.test.mjs runs it without a game on reports.
  const parts = marked.filter((a, i) => (isCore(a.name) || i % 12 === 0) && !['log', 'check', 'looks.find', 'capture.matchTones'].includes(a.name));
  for (const a of parts) assert.doesNotMatch(await run(a.example), /^ERROR: .*(?:still work with the game closed|Can't reach the game)/m, a.name);
  assert.match(await run('return (await looks.find({ has: "hat", limit: 1 })).models.length'), /\b1\b/);
  assert.match(await run('log("hello"); return await check("two is two", 2 === 2)'), /hello[\s\S]*passed: two is two/);
});
