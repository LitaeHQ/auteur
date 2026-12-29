// Run the operator guide as a new MCP caller, not by importing the methods it describes.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('stdio: carry the operator plan through lookup and a closed game, then retry a timed-out rehearsal', { timeout:300000 }, async () => {
  const guide = readFileSync(new URL('../../docs/operator-loop.md', import.meta.url), 'utf8');
  const scripts = Array.from(guide.matchAll(/```js\r?\n([\s\S]*?)```/g), m => m[1]);
  const plan = scripts.find(s => s.includes('game.plan('));
  const rehearsal = scripts.find(s => s.includes('coverage.edit('));
  assert.ok(plan && rehearsal, 'Missing the operator guide’s observation or rehearsal example');

  const id = 'auteur-operator-' + randomUUID();
  process.env.AUTEUR_PIPE = process.platform === 'win32' ? '\\\\.\\pipe\\' + id : join(tmpdir(), id);
  process.env.AUTEUR_DATA = join(tmpdir(), id + '-absent');
  process.env.AUTEUR_BENCH = '1';
  const { call, close } = await import('../mcp-call.mjs');
  async function run(code, maxChars = 14000) {
    const r = await call('run', { code });
    const text = r.content.find(x => x.type === 'text').text;
    assert.ok(!r.isError, text);
    assert.equal(r._meta.requests, 0);
    assert.match(text, /0 request\(s\) to the game carrying 0 native call\(s\)/);
    const body = text.slice(text.indexOf('=> ') + 3, text.lastIndexOf('\n('));
    assert.ok(body.length <= maxChars);
    return JSON.parse(body);
  }
  try {
    const p = await run(plan);
    assert.equal(p.state, 'draft');
    assert.equal(p.executed, false);
    const observe = p.steps.map(s => s.use);
    assert.deepEqual(observe, ['world.survey','world.select','continuity.watch','continuity.analyse']);

    // The full vocabulary can exist even though no current world is readable.
    const names = [...observe, 'blocking.fit','coverage.edit','capture.observe','coverage.audit'];
    const [lookup, ready] = await Promise.all([
      run('return await game.contracts(' + JSON.stringify(names) + ',{maxChars:4096})', 4096),
      run('return await game.readiness(' + JSON.stringify(observe) + ',{readOnly:true})'),
    ]);
    assert.deepEqual(lookup.available.map(c => c.name), names);
    assert.deepEqual(lookup.unresolved, []);
    assert.equal(ready.source, 'unavailable');
    assert.equal(ready.state, 'blocked');
    assert.equal(ready.executed, false);
    assert.equal(ready.liveWorldObserved, false);
    assert.ok(ready.issues.some(i => i.code === 'unreachable'));

    // Wait inside the script, not on the host: the handshake can outlast the script budget.
    const late = await call('run', { code:'await sleep(5000);\n' + rehearsal, timeout_s:1 });
    assert.equal(late.isError, true);
    assert.equal(late._meta.requests, 0);
    assert.match(late.content[0].text, /timeout_s/);
    assert.deepEqual(await run(rehearsal), { shift:[0,2,0], views:[0,1], executed:false });
  } finally { close(); }
});
