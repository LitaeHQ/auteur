// End-to-end MCP smoke test: no simulator, game, local recipes or catalogue required.
import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

test('stdio: discover the right kind of trip or lighting study, rehearse and undo without a game', { timeout: 300000 }, async () => {
  const name = 'auteur-stdio-' + randomUUID();
  process.env.AUTEUR_PIPE = process.platform === 'win32' ? '\\\\.\\pipe\\' + name : join(tmpdir(), name);
  process.env.AUTEUR_DATA = join(tmpdir(), name + '-absent');
  process.env.AUTEUR_BENCH = '1';
  const { call, close } = await import('../mcp-call.mjs');
  const ask = async (tool, args, error = false) => {
    const r = await call(tool, args);
    const text = r.content.find(c => c.type === 'text').text;
    assert.equal(!!r.isError, error, text);
    assert.equal(r._meta.requests, 0);
    return text;
  };
  const goals = [
    ['Track a delivery van past two waypoints and confirm it comes to a stop.', 'journey.watch'],
    ['Have a taxi stop twice along my route, then film the passenger stepping out in the rain.', 'journey.drive'],
    ['Preview a route for my taxi with three stops', 'journey.plan'],
    ['Do not drive the NPC car, just watch the stops', 'journey.watch'],
    ['Find out if sunset or dawn makes the shop sign easier to read. Put the clock back.', 'game.lightStudy'],
    ['List lighting presets without changing the scene', 'game.lightPlan'],
  ];
  try {
    const code = `
      const calls = [];
      for (const goal of ${JSON.stringify(goals.map(([goal]) => goal))}) {
        const r = await game.routes(goal, { mode: 'commands' });
        calls.push([r.paths[0]?.use, r.commands[0]?.name]);
      }
      const trip = await journey.plan([[0,40,0],[0,90,0]]);
      const looks = game.lightPlan(['dawn', 'neon-rain']);
      const cues = anim.rehearse({ actors:['a','b'], duration:3, cues:['a','b'].map(actor =>
        ({ at:0, actor, dict:'demo', clip:'demo', checkAt:[0.5,1] })) });
      let width = 1;
      const r = await intent.correct([
        { name:'width', read:()=>width, want:2,
          fix(got,n,{journal}) { journal.add('resize',()=>{width=got}); width=n===1?4:2; } },
        { name:'in frame', read:()=>width<3, want:true }
      ], { keepBest:true, settleMs:0 });
      const corrected = width;
      const undo = await intent.undo(r.undo);
      return { calls, dwell:trip.stops.map(x=>x.settleMs), looks:looks.length,
        cues:cues.batches.map(x=>[x.at,x.cues.length]), rounds:r.rounds.map(x=>x.accepted),
        corrected, restored:width, undo:undo.ok, journals:intent.journals().length };`;
    const [out] = await Promise.all([
      ask('run', { code }),
      ask('run', { code: 'return await journey.plan([[0,0,0],[1,1,1]])' }, true),
      ask('run', { code: 'return game.lightPlan([{time:"25:65"}])' }, true),
      ...goals.map(async ([goal, expected]) => assert.ok((await ask('help', { goal })).includes(expected), goal)),
    ]);
    assert.match(out, /0 request\(s\) to the game carrying 0 native call\(s\)/);
    assert.deepEqual(JSON.parse(out.slice(out.indexOf('=> ') + 3, out.lastIndexOf('\n('))), {
      calls: goals.map(([, expected]) => [expected, expected]), dwell:[0,750], looks:2,
      cues:[[0,2],[0.5,2],[1,2]], rounds:[false,true], corrected:2, restored:1, undo:true, journals:0,
    });
  } finally { close(); }
});
