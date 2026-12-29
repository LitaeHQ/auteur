// What Auteur does on a build of the game nobody described: the simulator is told to be one, by a made-up timestamp.
// Everything tied to a build must say that it is off and why, the rest must work, and nothing may stop the process.
// It is NOT a test on a second build of the game: the simulator has none of the game's code.
//
//   node tools/check/verify-unknown-build.mjs            the messages, part by part
//   node tools/check/verify-unknown-build.mjs --suite    and the simulator's whole suite as that build, against the same as itself
// Build first: addon\build.bat, then tools\sim\build.bat.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const BUILD = 1800000000, root = path.join(import.meta.dirname, '..', '..'), base = path.join(root, 'build', 'sim');
const files = ['auteur-sim.exe', 'ViceHook.dll', 'Auteur.asi'];
for (const f of files) if (!fs.existsSync(path.join(base, f))) { console.error('Run addon\\build.bat then tools\\sim\\build.bat first.'); process.exit(2); }
const slotFor = name => {  // a simulator of its own, so that others can run beside it
  const dir = path.join(root, 'build', 'sim-' + name);
  fs.mkdirSync(dir, { recursive: true });
  for (const f of files) fs.copyFileSync(path.join(base, f), path.join(dir, f));
  return dir;
};
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-unknown-')), table = path.join(work, `natives-${BUILD}.json`);
let bad = 0;
const check = (what, ok, detail = '') => { if (!ok) ++bad; console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${detail ? '\n        ' + String(detail).slice(0, 400) : ''}`); };

// The natives of the known build under the made-up number, as tools/data/port-build.mjs would write them for a real one.
const data = path.join(root, 'upstream', 'vicehook', 'data'), db = JSON.parse(fs.readFileSync(path.join(data, fs.readdirSync(data).find(f => /^natives-\d+\.json$/.test(f))), 'utf8'));
fs.writeFileSync(table, JSON.stringify({ ...db, build: { ...db.build, pe_timestamp: BUILD } }));

async function messages() {
  const slot = 'unknown-' + process.pid, own = slotFor(slot);
  process.env.AUTEUR_SLOT = slot;
  process.env.AUTEUR_SIM_BUILD = String(BUILD);
  delete process.env.AUTEUR_NATIVES;
  const sim = await (await import('../sim/session.mjs')).startSim();
  try {
    const { LanguageHost } = await import('../../mcp/lang/host.mjs');
    const run = async (host, code) => { const r = await host.run(code, { timeoutMs: 40000 }).catch(e => ({ ok: false, error: e.message })); return r.ok ? r.value : { failed: String(r.error) }; };

    const bare = await run(new LanguageHost(), 'return await game.status()');
    check('without a table of natives a call to the game is refused, with the build and the one call that makes it', bare.failed?.includes(String(BUILD)) && /await game\.adapt\(\)/.test(bare.failed), bare.failed);
    const first = new LanguageHost(), told = await first.ask('status');
    check('status says the same, and that the game answers', /connected/.test(told.text ?? told) && /await game\.adapt\(\)/.test(told.text ?? told), told.text ?? told);
    const one = await run(first, 'return await game.adapt()');
    check('that call can be made without the table; the simulator says that it has nothing to adapt to', /simulator/.test(one.failed ?? ''), one.failed);
    check('what is only known answers without it', (await run(first, 'return (await native.find("clock hours")).length')) > 0);

    process.env.AUTEUR_NATIVES = table;
    const host = new LanguageHost();
    const b = await run(host, 'return await game.build()');
    check('game.build says which build it is, and that there is no description of it', b.build === BUILD && b.known === false && b.why?.includes(String(BUILD)) && /game\.adapt/.test(b.why), b.why ?? b.failed);
    check('every part is off and says why', b.on === 0 && b.off?.length === b.of && b.of > 20 && b.off.every(p => p.why.includes(String(BUILD))), `${b.off?.length} of ${b.of}`);
    check('clips and scripts say that they are another build\'s; what the scripts tell about natives is not used', b.data?.clips.same === false && b.data.clips.note.includes(String(BUILD)) && b.data.scripts.same === false && b.data['native-meta'].build === null, JSON.stringify(b.data ?? b).slice(0, 380));

    const caps = await run(host, 'return (await game.capabilities()).providers');
    const tied = ['engine.metaped', 'engine.looks', 'engine.body', 'engine.garage'].filter(k => k in caps);
    check('what needs the game\'s code is not available, with a reason', tied.length >= 3 && tied.every(k => caps[k].available === false && caps[k].reason), tied.map(k => `${k}: ${caps[k].reason}`).join(' | '));

    check('what goes by native number alone is available: the camera', caps['engine.camera']?.available === true);

    const work = await run(host, `
      const car = await spawn.vehicle("emerus", { inside: false }), man = await spawn.ped("cs_mandy");
      const at = await man.pos(), to = [at[0] + 2, at[1], at[2]]; await man.setPos(to);
      const moved = Math.hypot(...(await man.pos()).map((x, i) => x - to[i]));
      const seen = await world.vehicles(200), hours = await native.GET_CLOCK_HOURS(), clip = JSON.stringify(await anim.clips("wave", { limit: 1 })).length;
      const out = { car: await car.exists(), moved, seen: seen.length, hours, clip };
      await car.delete(); await man.delete(); return out;`);
    check('what goes by native number works: making, moving, looking, asking', work.car === true && work.moved < 1.5 && work.seen > 0 && Number.isInteger(work.hours) && work.clip > 20, JSON.stringify(work));
    const no = await run(host, 'const r = await metaped.inspect(me); return { ok: r.ok, state: r.state, reason: r.reason }');
    check('a call that needs the game\'s code answers "unsupported", and the reason names the build', no.ok === false && no.state === 'unsupported' && String(no.reason).includes(String(BUILD)), JSON.stringify(no));
    const after = await run(host, 'return (await game.status()).build');
    check('the process is still there afterwards', after === BUILD, JSON.stringify(after));
  } finally { await sim.stop(); fs.rmSync(own, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
}

// The whole suite in parts, once as the simulator is and once as the made-up build: only checks of what is tied to a build may differ.
async function suite(parts) {
  const one = async (name, k, env) => {
    const slot = `unknown-${name}${k}`, dir = slotFor(slot);
    let out = '';
    await new Promise(done => {
      const child = spawn(process.execPath, [path.join(root, 'tools', 'check', 'verify.mjs'), '--sim', '--part', `${k}/${parts}`], { cwd: root, windowsHide: true, env: { ...process.env, AUTEUR_PIPE: undefined, AUTEUR_DATA: undefined, AUTEUR_SIM_BUILD: undefined, AUTEUR_NATIVES: undefined, ...env, AUTEUR_SLOT: slot } });
      for (const s of [child.stdout, child.stderr]) { s.setEncoding('utf8'); s.on('data', t => { out += t; }); }
      child.on('close', done); child.on('error', done);
    });
    fs.writeFileSync(path.join(dir, 'suite.txt'), out);
    if (!/^\d+ passed, \d+ failed/m.test(out)) check(`part ${k} as ${name} came to its end`, false, out.slice(-300));
    const file = path.join(dir, 'data', `verified-${env.AUTEUR_SIM_BUILD ?? 1}.json`);
    return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')).checks : {};
  };
  const all = async (name, env) => Object.assign({}, ...await Promise.all(Array.from({ length: parts }, (_, i) => one(name, i + 1, env))));
  const [itself, made] = [await all('itself', {}), await all('made', { AUTEUR_SIM_BUILD: String(BUILD), AUTEUR_NATIVES: table })];
  const names = Object.keys(itself), good = c => c?.ok === true, count = o => Object.values(o).filter(good).length;
  const worse = names.filter(n => good(itself[n]) && !good(made[n]));
  console.log(`\nThe suite: ${count(itself)} of ${names.length} pass as the simulator itself, ${count(made)} as build ${BUILD}. ${worse.length} pass only as itself:`);
  for (const n of worse) console.log(`  ${n}: ${String(made[n]?.note ?? 'not run').slice(0, 220)}`);
}

try {
  if (process.argv.includes('--suite')) await suite(3); else await messages();
} finally { fs.rmSync(work, { recursive: true, force: true }); }
console.log(bad ? `\n${bad} failed` : '\nall passed');
process.exit(bad ? 1 : 0);
