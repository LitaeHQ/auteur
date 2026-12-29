// Calls that answer at once and watch on: what does not last after the answer has to be told, and what lasts must not be.
//
//   node tools/check/check-late.mjs          against the simulator (build it first: docs/testing.md)
//   node tools/check/check-late.mjs --game   in the running game
const sim = process.argv.includes('--game') ? null : await (await import('../sim/session.mjs')).startSim();
const { LanguageHost } = await import('../../mcp/lang/host.mjs'), host = new LanguageHost();
const run = async code => { const r = await host.run(code, { timeoutMs: 40000 }).catch(e => ({ ok: false, error: e.message })); if (!r.ok) throw new Error(r.error); return r; };
// A notice travels with the next answer of the game: whatever was told while the watch went on comes with this one.
const told = async () => (await run('await sleep(1900); await me.pos(); return true')).notices ?? [];
const late = t => /did not last|fell from there/.test(t);  // and not what the game says of its police
let bad = 0;
const say = (name, ok, got) => { if (!ok) bad++; console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok ? '' : ': ' + JSON.stringify(got)}`); };
try {
  await run('await law.setWanted(0); await me.teleport([-2548, -3208.3]); await sleep(5500); return true'); await told();
  const near = 'const p = await me.pos(); const r = await me.teleport([p[0] + 12, p[1]]);';
  let r = await run(near + ' return { state: r.state, ms: r.timings.tookMs, on: r.watchedOnMs ?? null }'), n = await told();
  say('a teleport close by answers soon, watches on, and says nothing when it lasts', r.value.state === 'verified' && r.value.on > 0 && !n.some(late), [r.value, n]);
  r = await run('const r = await law.setWanted(2); return { state: r.state, stars: r.stars, reason: r.reason ?? null }'); n = await told();
  say('stars that stay are not spoken of', r.value.state === 'verified' && !n.some(late), [r.value, n]);
  await run('await law.setWanted(0); await sleep(5500); return true');
  r = await run('const r = await law.setWanted(2); await native.call("CLEAR_PLAYER_WANTED_LEVEL", [me]); return r.state'); n = [...(r.notices ?? []), ...await told()];
  say('stars that go right after the answer are told', r.value === 'verified' && n.some(t => /did not last/.test(t)), n);
  await run('await law.setWanted(2); await law.setWanted(0); return true'); n = await told();
  say('stars taken away by the next call are no news', !n.some(late), n);
  // Last: whoever has just fallen through the world gets stars seconds late, which is the game's doing and no watch's.
  r = await run(near + ' const q = await me.pos(); await me.setPos([q[0], q[1], q[2] - 8]); await sleep(200); return r.state'); n = [...(r.notices ?? []), ...await told()];
  say('somebody who falls right after the answer is told', n.some(t => /fell from there/.test(t)), n);
  await run('await me.teleport([-2548, -3208.3]); return true');
} catch (e) { say('the script', false, e.message); } finally { await run('await law.setWanted(0); return true').catch(() => {}); await sim?.stop(); }
process.exit(bad ? 1 : 0);
