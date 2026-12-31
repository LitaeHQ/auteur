// The GTA language's own thread. Scripts run here, with their own connection to the game, so a script that never
// yields (while (true) {}) can be ended by ending the thread, and the MCP server itself never hangs. Everything
// that needs the game or the knowledge base is answered here too.
import { parentPort } from 'node:worker_threads';
import { instructions } from '../instructions.mjs';
import { Engine } from './engine.mjs';
import * as assist from './assist.mjs';
import { callables } from './callables.mjs';
import * as files from '../gamefiles.mjs';


// Before anybody asks: what the first request would wait for (the knowledge base read and indexed, the natives, the names
// of models), a few milliseconds at a time, so that a request that comes meanwhile goes first. The game is not asked.
async function warm(engine) {
  const breathe = () => new Promise(r => setImmediate(r));
  try {
    const K = await engine.know();
    await breathe();
    if (!engine.natives.list.length) engine.natives.load();
    for (const load of [() => files.modelName('0'), () => files.weaponList()]) { await breathe(); load(); }
    for (const step of K?.warming() ?? []) { void step; await breathe(); }
    await callables(engine);  // the names of all methods
  } catch { /* the first request says what is wrong */ }
}

async function answer(engine, port, msg) {
  const reply = (result, error) => port.postMessage({ id: msg.id, result, error });
  try {
    switch (msg.cmd) {
      case 'cancel': return engine.running.get(msg.requestId)?.stop('cancelled');
      case 'warm': return await warm(engine);
      case 'run': return reply(await engine.run(msg.code, msg.opts || {}));
      case 'start': if (msg.opts?.stay) return reply(await engine.stays.keep({ kind: 'script', name: msg.name, spec: { code: msg.code, ...(msg.opts.file ? { file: msg.opts.file } : {}) }, forMs: msg.opts.timeoutMs ?? null, replace: !!msg.opts.replace, ...(/0x[0-9a-f]{4,16}:0x[0-9a-f]+/i.test(msg.code) ? { again: false, why: 'it names a car, person or thing of this game, so it cannot begin again in the next' } : {}) }));
      { const r = engine.start(msg.name, msg.code, msg.opts || {}); return reply({ name: r.name, state: r.state }); }
      case 'stop': return reply({ stopped: engine.stop(msg.name) });
      // With what stays in the game, whoever began it. Without a game only this server's own.
      case 'goingOn': return reply({ own: engine.listRoutines(), stays: await engine.stays.list().catch(() => []) });
      case 'endRoutine': return reply(await engine.stopRoutine(msg.name === 'all' ? undefined : msg.name));
      case 'routines': return reply(engine.listRoutines());
      case 'reference': return reply(await assist.overview(engine));
      case 'orient': return reply(await assist.orient(engine, msg.goal));
      case 'find': return reply(await assist.find(engine, msg.args || {}));
      case 'status': return reply(await assist.status(engine));
      case 'wiki': return reply(await assist.wiki(engine, msg.args || {}));
      case 'capabilities': return reply(await assist.capabilities(engine));
      case 'inspect': return reply(await assist.inspect(engine, msg.args || {}));
      case 'probe': return reply(await assist.probe(engine, msg.args || {}));
      case 'record': return reply(await assist.record(engine, msg.args || {}));
      case 'requests': return reply(engine.bridge.sent);
      case 'lost': return reply(engine.bridge.lost);
      case 'instructions': return reply(instructions());
      default: return reply(null, `unknown command ${msg.cmd}`);
    }
  } catch (e) {
    reply(null, files.explain(e));
  }
}

// One client: an engine of its own, asked through the port. Gives what ends it.
export function serve(port) {
  const engine = new Engine(), late = e => engine.lateFailure(e);
  // Something in a script failed and nobody waited for it: told to that script. Unhandled, it ended this thread with all scripts.
  process.on('unhandledRejection', late);
  // The host's own limit on a script stands still with the game's pauses too.
  engine.bridge.onPause = paused => port.postMessage({ paused });
  port.on('message', msg => answer(engine, port, msg));
  return () => { process.off('unhandledRejection', late); for (const s of engine.running.values()) s.stop('the client left'); for (const name of engine.routines.keys()) engine.stop(name); };
}
if (parentPort) serve(parentPort);
