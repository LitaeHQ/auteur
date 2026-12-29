// What one client may not do to another, and to the user, around pauses, dialogs and held saves, in the running game:
//   node tools/check/check-pause-shared.mjs [names of parts]      parts: zero, policy, mixed, foreign, hold
// The hold part moves the player far away, so that the game asks for an autosave; that is made when the last hold ends: run
// it where that is welcome. (A save asked for through Auteur is not held, only what the game's own scripts ask for.)
import { Bridge } from '../../mcp/bridge.mjs';

const parts = process.argv.slice(2), sleep = ms => new Promise(r => setTimeout(r, ms)), fails = [];
const a = new Bridge(), all = [a];
const client = async () => { const b = new Bridge(); all.push(b); await b.connect(); return b; };
const ask = async (b, op, p = {}) => { const r = await b.request(op, p, { timeout: 25000 }); return r.value ?? r; };
const expect = (what, ok, got) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}  ${JSON.stringify(got)}`); if (!ok) fails.push(what); };
const part = async (name, run) => { if (parts.length && !parts.includes(name)) return; try { await run(); } catch (e) { fails.push(`${name}: ${e.message}`); console.log('FAIL ', name, e.message); } };
const until = async (test, ms) => { for (const t = Date.now(); Date.now() - t < ms;) { if (await test()) return true; await sleep(150); } return false; };
const pages = async () => (await ask(a, 'pause.status')).dialogs;

await a.connect();
const was = (await ask(a, 'pause.status')).policy;
try {
  await part('zero', async () => {
    const b = await client();
    await ask(a, 'saves.hold', { ms: 60000 }); const two = await ask(b, 'saves.hold', { ms: 60000 }), off = await ask(b, 'saves.hold', { ms: 0 });
    const s = await ask(a, 'story.status', { nodes: 0 });
    expect('a hold of one client goes on when another lets go of its own', s.savesHeld === true && two.clients >= 2 && off.clients === two.clients - 1, { holds: [two.clients, off.clients], savesHeld: s.savesHeld, forS: s.savesHeldForS });
  });
  await part('policy', async () => {
    const b = await client(); await ask(b, 'pause.policy', { dialogs: 'leave', afterMs: 1234, menuAfterS: 77 });
    const during = (await ask(a, 'pause.status')).policy; b.close(); await sleep(1000);
    const after = (await ask(a, 'pause.status')).policy;
    expect('control: what a client set counts while it is there', during.dialogs === 'leave' && during.afterMs === 1234 && during.menuAfterS === 77, during);
    expect('what it set is gone when it has left', after.dialogs === was.dialogs && after.afterMs === was.afterMs && after.menuAfterS === was.menuAfterS, after);
  });
  await part('mixed', async () => {
    const first = await client(), second = await client(), read = async () => (await ask(a, 'pause.status')).policy;
    await ask(first, 'pause.policy', { dialogs: 'leave' });
    await ask(second, 'pause.policy', {}); await ask(second, 'pause.policy', { afterMs: 1500 });
    const both = await read(); first.close(); await sleep(1000); const left = await read();
    expect('control: with both there, each one\'s own setting counts', both.dialogs === 'leave' && both.afterMs === 1500, both);
    expect('the first one\'s "off" goes with it, the second one\'s time stays', left.dialogs === 'dismiss' && left.afterMs === 1500, left);
    const third = await client(); await ask(third, 'pause.policy', { dialogs: 'leave', afterMs: 300 }); await ask(second, 'pause.policy', { dialogs: 'dismiss' });
    const last = await read(); second.close(); await sleep(1000); const back = await read();
    expect('two that disagree: the last word wins, for each setting by itself', last.dialogs === 'dismiss' && last.afterMs === 300, last);
    expect('when that one leaves, the word of the one still there counts again', back.dialogs === 'leave' && back.afterMs === 300, back);
    third.close(); await sleep(1000); const none = await read();
    expect('with all of them gone it is as it starts', none.dialogs === 'dismiss' && none.afterMs === 800, none);
  });
  await part('foreign', async () => {
    await ask(a, 'pause.policy', { dialogs: 'dismiss', afterMs: 500, menuAfterS: 0 });
    for (const [text, wanted] of [['Back', true], ['Erneut versuchen', false], ['Beenden', false]]) {
      await until(async () => !(await pages()).length, 10000);
      await ask(a, 'pause.dialog', { heading: 'Auteur check', text: `One button: ${text}`, buttons: [text], seconds: 4 });
      const up = await pages(); await sleep(2000); const later = await pages(), last = (await ask(a, 'pause.status')).answered.at(-1);
      const pressed = !later.length && last?.chose === text;
      expect(`${wanted ? 'control: ' : ''}a lone "${text}" is ${wanted ? 'pressed' : 'not pressed'} by itself`, up.length === 1 && pressed === wanted && (wanted || later[0]?.safe === null), { up: up.length, later: later.length, safe: later[0]?.safe, last: last?.chose });
    }
    await until(async () => !(await pages()).length, 10000);
  });
  await part('hold', async () => {
    let asked = await ask(a, 'saves.hold', { ms: 120000 });
    for (const pos of [[-1102.65, 6487.15, 29.65], [-2548, -3208.3, 9.4]]) {
      if (asked.waiting) break;
      await a.request('world.teleport', { pos, exact: false, layer: 'nearest', timeoutMs: 15000 }, { timeout: 25000 });
      await until(async () => (asked = await ask(a, 'saves.hold', { ms: 120000 })).waiting, 20000);
    }
    const before = (await ask(a, 'pause.status')).saving;
    expect('control: the autosave asked for in a hold waits', asked.waiting === true, asked);
    // ViceHook tries a save it lets go for 10 s and then drops it: 12 s shows both ways a hold can fail.
    const open = await ask(a, 'pause.open', { how: 'freeze', seconds: 12 });
    expect('the game stands still', open.paused === true, open.why);
    await until(async () => !(await ask(a, 'pause.status')).paused, 25000);
    const still = await ask(a, 'saves.hold', { ms: 120000 }), after = (await ask(a, 'pause.status')).saving;
    expect('it still waits after a pause of 12 s, and nothing was written', still.waiting === true && after?.written === before?.written, { waiting: still.waiting, written: [before?.written, after?.written] });
  });
} finally {
  await ask(a, 'pause.policy', { dialogs: was.dialogs, afterMs: was.afterMs, menuAfterS: was.menuAfterS }).catch(() => {});
  const p = await ask(a, 'pause.status').catch(() => ({}));
  if (p.paused || p.dialogs?.length) await ask(a, 'pause.end', { ms: 8000 }).catch(() => {});
  await ask(a, 'saves.hold', { ms: 0 }).catch(() => {});
  for (const b of all) b.close();
}
console.log(fails.length ? `FAILED ${fails.length}: ${fails.join('; ')}` : 'all passed');
process.exit(fails.length ? 1 : 0);
