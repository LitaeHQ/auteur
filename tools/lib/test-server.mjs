// One MCP server for the test files of four jobs of tools/test.mjs.
//
// Some 340 test files end with a question to a server that has no game: help, find, a plan. Loading the language and the
// knowledge for each of them was a third of the processor time of the whole suite. Here they are loaded once. A file
// still gets a server of its own as far as it can tell: the same mcp/server.mjs, loaded anew, with an engine of its own
// (mcp/lang/worker.mjs), spoken to in the same lines. What the files share is what any two questions of one session
// share: the read files and the indexes made from them. `node tools/test.mjs --own-servers` starts a process for each.
//
// tools/mcp-call.mjs comes here only from a test whose surroundings are the usual ones (shareable): nobody's pipe, a data
// folder that is not there, and no other setting than the run has.
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { MessageChannel } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const windows = process.platform === 'win32';
const address = id => (windows ? '\\\\.\\pipe\\' + id : path.join(os.tmpdir(), id));
// Set by the test, so different in each; everything else has to be as this server was started.
const OWN = ['AUTEUR_PIPE', 'AUTEUR_DATA', 'AUTEUR_BENCH', 'AUTEUR_TEST_SERVER', 'AUTEUR_TEST_SETTINGS'];
export const settings = (env = process.env) => JSON.stringify(Object.entries(env).filter(([k, v]) => /^(AUTEUR|NODE)_/i.test(k) && !/^NODE_TEST/i.test(k) && !OWN.includes(k) && v !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)));

export function shareable(env = process.env) {
  if (!env.AUTEUR_TEST_SERVER || env.AUTEUR_BENCH !== '1' || !env.AUTEUR_PIPE || !env.AUTEUR_DATA) return null;
  if (settings(env) !== env.AUTEUR_TEST_SETTINGS || fs.existsSync(env.AUTEUR_DATA)) return null;
  if (windows) { try { if (fs.readdirSync('//./pipe/').includes(env.AUTEUR_PIPE.replace(/^.*[\\/]/, ''))) return null; } catch { return null; } }
  else if (fs.existsSync(env.AUTEUR_PIPE)) return null;
  return env.AUTEUR_TEST_SERVER;
}

// Starts one. Gives the environment for a test file, what it wrote to stderr since the last look, and its end.
export async function startServer(env) {
  const at = address('auteur-test-server-' + randomUUID()), nothing = 'auteur-test-nothing-' + randomUUID();
  const said = [];
  const p = spawn(process.execPath, [fileURLToPath(import.meta.url), at], { cwd: root, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...env, AUTEUR_BENCH: '1', AUTEUR_PIPE: address(nothing), AUTEUR_DATA: path.join(os.tmpdir(), nothing + '-absent') } });
  p.stderr.on('data', d => said.push(d));
  const up = await new Promise(done => { p.stdout.once('data', () => done(true)); p.once('error', () => done(false)); p.once('exit', () => done(false)); });
  return {
    get alive() { return up && p.exitCode === null && p.signalCode === null; },
    env: { AUTEUR_TEST_SERVER: at, AUTEUR_TEST_SETTINGS: settings(env) },
    said: () => Buffer.concat(said.splice(0)).toString('utf8'),
    end: () => p.kill(),
  };
}

if (import.meta.main) {
  const { serve } = await import('../../mcp/lang/worker.mjs');
  process.setMaxListeners(0);  // each engine saves what it learned at the end
  let n = 0;
  const server = net.createServer(async socket => {
    socket.on('error', () => {});
    const { port1, port2 } = new MessageChannel();  // a copy is made of what goes through, as between two threads
    const before = new Set(process.listeners('exit')), end = serve(port1);
    const mine = process.listeners('exit').filter(l => !before.has(l));
    port2.terminate = () => port2.close();
    const one = await import('../../mcp/server.mjs?client=' + ++n);
    one.lang.open = () => port2;
    one.out.write = line => { if (!socket.destroyed) socket.write(line); };
    one.listen(socket);
    socket.once('close', () => { end(); port1.close(); port2.close(); for (const l of mine) process.off('exit', l); });
  });
  server.listen(process.argv[2], () => process.stdout.write('up\n'));
  // Its end is the end of the run that started it, however that came about.
  process.stdin.on('end', () => process.exit()).on('error', () => process.exit()).resume();
}
