import fs from 'node:fs';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

export const stageMotionProfile = 'stage-motion-v1';

// AUTEUR_SLOT: this session's own simulator folder and pipe, so several can run at once (see tools/sim/build.bat).
const slot = process.env.AUTEUR_SLOT || '';
export const dir = fileURLToPath(new URL(`../../build/sim${slot ? '-' + slot : ''}/`, import.meta.url));

export function simArguments(profile, activeSlot) {
  if (profile === undefined) return ['900'];
  if (profile !== stageMotionProfile) throw Error('Unknown simulator profile: ' + profile);
  if (!/^stage-motion-[a-f0-9]{12}$/.test(activeSlot)) throw Error('The stage motion profile requires a fresh dedicated slot.');
  return ['900', '--profile', profile];
}

export function requireProfile(profile, output) {
  if (profile !== stageMotionProfile ||
      !String(output).split(/\r?\n/).includes(`Auteur simulator profile: ${profile} (synthetic)`))
    throw Error('The newly started simulator did not confirm the requested synthetic profile.');
  return profile;
}

// map: with the real map, as an agent's script needs it (truth/a_map.inc). Without it the world is made up and always the
// same, which is what the checks of the simulator itself count on.
export async function startSim({profile, map} = {}) {
  const args = simArguments(profile, slot);
  const exe = path.join(dir, 'auteur-sim.exe');
  if (!fs.statSync(exe, { throwIfNoEntry: false })?.isFile()) throw Error('Run addon\\build.bat then tools\\sim\\build.bat first.');
  Object.assign(process.env, {
    AUTEUR_PIPE: '\\\\.\\pipe\\auteur-sim' + (slot ? '-' + slot : ''),
    AUTEUR_DATA: path.join(dir, 'data'),
    AUTEUR_SETUP: path.join(dir, 'data'),  // its checks save setups: never among the user's own
  });
  // Tests end the simulator on purpose, as a crash would (verify-regressions kills it inside a wait). The addon of
  // the next one would read that death as "the native it was in stops the game" and refuse the native from then on
  // (it was DOES_ENTITY_EXIST once: every wait in every later session failed). A simulator starts with no such past.
  for (const f of ['Auteur.now', 'Auteur.refused']) fs.rmSync(path.join(dir, f), { force: true });
  // The language keeps its own copy of the same conclusion (learned-<build>.json, "stopped").
  const data = path.join(dir, 'data');
  for (const f of fs.existsSync(data) ? fs.readdirSync(data).filter(f => /^learned-\d+\.json$/.test(f)) : []) {
    try {
      const learned = JSON.parse(fs.readFileSync(path.join(data, f), 'utf8'));
      if (learned.stopped && Object.keys(learned.stopped).length) { learned.stopped = {}; fs.writeFileSync(path.join(data, f), JSON.stringify(learned)); }
    } catch { /* unreadable: the language starts it afresh */ }
  }
  const child = spawn(exe, args, { cwd: dir, env: { ...process.env, AUTEUR_SIM_MAP: map ? '1' : undefined }, windowsHide: true, stdio: profile ? ['ignore','pipe','inherit'] : 'ignore' });
  let banner = '', childError;
  if (child.stdout) {
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => { banner = (banner + chunk).slice(-4096); });
  }
  const done = new Promise(resolve => {
    child.once('close', resolve);
    child.once('error', error => { childError = error; resolve(); });
  });
  const kill = () => child.kill();
  process.on('exit', kill);
  let bridge;
  try {
    // It answers as soon as its pipe is there, after a tenth of a second, or after ten seconds on a computer that has all its hands full. Looking at
    // the list of pipes does not take one of its places.
    const name = process.env.AUTEUR_PIPE.split('\\').at(-1), until = Date.now() + 60000;
    while (!childError && child.exitCode === null && Date.now() < until && !fs.readdirSync('\\\\.\\pipe\\').includes(name)) await delay(20);
    if (childError || child.exitCode !== null) throw childError || Error('Simulator exited before startup: ' + child.exitCode + '\n' + banner);
    const { Bridge, PIPE } = await import('../../mcp/bridge.mjs');
    if (PIPE !== process.env.AUTEUR_PIPE) throw Error('Import the bridge after starting the simulator.');
    bridge = new Bridge();
    await bridge.connect();
    if (bridge.hello.pid !== child.pid || !bridge.hello.simulator) throw Error('Wrong simulator. Stop other simulator sessions first.');
    const confirmedProfile = profile ? requireProfile(profile, banner) : undefined;
    // kill(): the game process ends at once, as in a crash: nothing is said on the pipe first.
    return { bridge, dir, kill, profile: confirmedProfile, async stop() {
      try {
        bridge.close();
        if (child.exitCode === null && child.signalCode === null) {
          fs.writeFileSync(path.join(dir, 'sim.stop'), '');
          await Promise.race([done, delay(1800)]);
        }
      } finally {
        if (child.exitCode === null && child.signalCode === null) {
          kill();
          await Promise.race([done, delay(1800)]);
          if (child.exitCode === null && child.signalCode === null) throw Error('The dedicated simulator did not exit.');
        }
        process.off('exit', kill);
      }
    } };
  } catch (error) {
    bridge?.close();
    if (child.exitCode === null && child.signalCode === null) kill();
    await Promise.race([done, delay(1800)]);
    process.off('exit', kill);
    throw error;
  }
}
