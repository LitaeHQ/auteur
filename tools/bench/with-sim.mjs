// Runs a command against a simulator of its own (AUTEUR_SLOT names it; tools/sim/build.bat builds it):
//   AUTEUR_SLOT=a node tools/bench/with-sim.mjs tools/bench/batch.mjs --write v2 --part 1/3
import { spawn } from 'node:child_process';
import { startSim } from '../sim/session.mjs';
const sim = await startSim(); sim.bridge.close();
const child = spawn(process.execPath, process.argv.slice(2), { stdio: 'inherit', env: process.env });
const code = await new Promise(done => child.on('close', done));
await sim.stop();
process.exit(code ?? 1);
