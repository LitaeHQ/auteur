// Is an actor that a client had out of sight visible again, however that client ends? (addon/src/engine/unseen.cpp)
//
//   node tools/check/check-unseen.mjs          in the running game: also with clients killed in the middle of vision.take
//   node tools/check/check-unseen.mjs --sim    in a simulator of its own (built by tools/sim/build.bat): the addon's part alone
//
// Another process hides the actor and is killed, so nothing of it is left to put things right. The control does the same
// with the bare native, as vision.take did before December 24: there the actor stays invisible.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SELF = fileURLToPath(import.meta.url), ROOT = path.resolve(path.dirname(SELF), '..', '..'), SIM = process.argv.includes('--sim'), child = process.argv.indexOf('--child');
const wait = ms => new Promise(r => setTimeout(r, ms));
let sim = null, own = null;
if (SIM && child < 0) {
  const from = path.join(ROOT, 'build/sim'), slot = 'unseen-' + process.pid, dir = own = path.join(ROOT, 'build/sim-' + slot); process.env.AUTEUR_SLOT = slot;  // several can run at once
  fs.mkdirSync(dir, { recursive: true }); for (const f of ['auteur-sim.exe', 'ViceHook.dll', 'Auteur.asi']) fs.copyFileSync(path.join(from, f), path.join(dir, f));
  sim = await (await import('../sim/session.mjs')).startSim();
}
const { Bridge } = await import('../../mcp/bridge.mjs'), { Natives, buildCalls, readCalls } = await import('../../mcp/natives.mjs'), { LanguageHost } = await import('../../mcp/lang/host.mjs');
const natives = new Natives(); natives.load?.(); const bridge = new Bridge();
const native = async (name, ...args) => { const { steps, plan } = buildCalls(natives, [{ name, args }]), r = readCalls(plan, (await bridge.request('batch', { steps })).results)[0]; if (r.error) throw Error(`${name}: ${r.error}`); return r.result; };

if (child > 0) {
  const [mode, handle] = process.argv.slice(child + 1), entity = { handle };
  if (mode === 'take') { const host = new LanguageHost(); console.log('ready'); await host.run(`const e = await entity(${JSON.stringify(handle)}); for (;;) await vision.take({ man: e }, {})`, { timeoutMs: 60000 }).catch(e => console.log('ended', e.message)); }
  else { if (mode === 'hold') await bridge.request('entity.unseen', { entities: [handle], seconds: 30 }); else await native('SET_ENTITY_VISIBLE', entity, false); console.log('ready'); }
  setInterval(() => {}, 1000);
} else {
  const host = new LanguageHost(), run = async code => { const r = await host.run(code, { timeoutMs: 40000 }); if (!r.ok) throw Error(r.error); return r.value; }, failed = [];
  const say = (what, ok, more = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${what}${more === '' ? '' : ': ' + more}`); if (!ok) failed.push(what); };
  const start = (mode, handle) => new Promise((resolve, reject) => { const p = spawn(process.execPath, [SELF, '--child', mode, handle], { env: process.env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }); let text = ''; const t = setTimeout(() => { p.kill(); reject(Error('the other client did not start: ' + text)); }, 30000);
    const on = d => { text += d; if (/ready/.test(text)) { clearTimeout(t); resolve(p); } }; p.stdout.on('data', on); p.stderr.on('data', on); });
  const kill = p => new Promise(r => { p.once('exit', r); p.kill('SIGKILL'); });
  let handle = null;
  try {
    handle = await run('const p = await me.pos(); const e = await spawn.ped("cs_cal", { at: [p[0] + 3, p[1], p[2]], hold: true }); await sleep(500); return e.handle');
    const e = { handle }, seen = () => native('IS_ENTITY_VISIBLE', e), soon = async () => { for (let i = 0; i < 40; i++) { if (await seen()) return i * 50; await wait(50); } return null; };
    say('it is visible to begin with', await seen() === true);
    const a = await start('hold', handle); say('another client has it out of sight', await seen() === false);
    const no = await bridge.request('entity.unseen', { entities: [handle] }).then(() => 'taken', x => x.message); say('meanwhile a second client is refused', /another client/.test(no), no);
    await kill(a); const ms = await soon(); say('that client killed: visible again', ms !== null, ms === null ? 'not in 2 s' : `within ${ms + 50} ms`);
    const b = await start('bare', handle); say('control: another client hides it with the bare native', await seen() === false); await kill(b); await wait(1500);
    say('control: that client killed: still invisible', await seen() === false);
    const kept = await bridge.request('entity.unseen', { entities: [handle] }); await bridge.request('entity.unseen', { hide: false }); say('one that was invisible before is left as it was', kept.value.wasInvisible.length === 1 && await seen() === false); await native('SET_ENTITY_VISIBLE', e, true);
    await bridge.request('entity.unseen', { entities: [handle], seconds: 1 }); const off = await seen(); await wait(1600); say('the time is up: visible again', off === false && await seen() === true);
    if (!SIM) {
      // The real thing: killed at different moments of a take, each time after it was seen out of sight at least once.
      let caught = 0; const left = [];
      for (let i = 0; i < 6; i++) { const p = await start('take', handle); let gone = false; for (let k = 0; k < 600 && !gone; k++) { gone = !(await seen()); if (!gone) await wait(10); } if (gone) { caught++; await wait(i * 15); } await kill(p); const back = await soon(); if (back === null) { left.push(i); await native('SET_ENTITY_VISIBLE', e, true); } }
      say('killed during vision.take, while it was out of sight: visible again each time', caught >= 5 && !left.length, `${caught} of 6 caught while out of sight, ${left.length} left invisible`);
      // A script stopped by its time limit, its client alive.
      let hidden = 0, stay = 0;
      for (let i = 0; i < 4; i++) { let on = true; const r = host.run(`const e = await entity(${JSON.stringify(handle)}); for (;;) await vision.take({ man: e }, {})`, { timeoutMs: 4000 + i * 270 }).then(x => x, () => null).finally(() => { on = false; }); while (on) { if (!(await seen())) hidden++; await wait(15); } await r; if ((await soon()) === null) { stay++; await native('SET_ENTITY_VISIBLE', e, true); } }
      say('a script stopped in vision.take: visible again', hidden > 0 && !stay, `seen out of sight ${hidden} times, ${stay} of 4 left invisible`);
    }
  } catch (x) { say('the check ran to its end', false, x.message); }
  finally { if (handle) await run(`const e = await entity(${JSON.stringify(handle)}); if (e) await e.delete(); return true`).catch(x => console.log('not removed:', x.message)); if (sim) { await sim.stop(); fs.rmSync(own, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } }
  console.log(failed.length ? `FAILED ${failed.length}: ${failed.join('; ')}` : 'ALL PASS'); process.exit(failed.length ? 1 : 0);
}
