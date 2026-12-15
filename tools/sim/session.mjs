import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

// AUTEUR_SLOT: this session's own simulator folder and pipe, so several can run at once (see tools/sim/build.bat).
const slot = process.env.AUTEUR_SLOT || '';
export const dir = fileURLToPath(new URL(`../../build/sim${slot ? '-' + slot : ''}/`, import.meta.url));
export async function startSim() {
  const exe = path.join(dir, 'auteur-sim.exe');
  if (!fs.statSync(exe, { throwIfNoEntry: false })?.isFile()) throw Error('Run addon\\build.bat then tools\\sim\\build.bat first.');
  Object.assign(process.env, {
    AUTEUR_PIPE: '\\\\.\\pipe\\auteur-sim' + (slot ? '-' + slot : ''),
    AUTEUR_DATA: path.join(dir, 'data'),
  });
  const child = spawn(exe, ['900'], { cwd: dir, windowsHide: true, stdio: 'ignore' });
  const exited = once(child, 'exit');
  const kill = () => child.kill();
  process.on('exit', kill);
  await delay(1200);
  const { Bridge, PIPE } = await import('../../mcp/bridge.mjs');
  if (PIPE !== process.env.AUTEUR_PIPE) throw Error('Import the bridge after starting the simulator.');
  const bridge = new Bridge();
  await bridge.connect();
  if (bridge.hello.pid !== child.pid || !bridge.hello.simulator) throw Error('Wrong simulator. Stop other simulator sessions first.');
  // kill(): the game process ends at once, as in a crash: nothing is said on the pipe first.
  return { bridge, dir, kill, async stop() {
    bridge.close();
    fs.writeFileSync(path.join(dir, 'sim.stop'), '');
    await Promise.race([exited, delay(1800)]);
    if (child.exitCode == null) kill();
    process.off('exit', kill);
  } };
}
