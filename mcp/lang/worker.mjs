// The GTA language's own thread. Scripts run here, with their own connection to the game, so a script that never
// yields (while (true) {}) can be ended by ending the thread, and the MCP server itself never hangs. Everything
// that needs the game or the knowledge base is answered here too.
import { parentPort } from 'node:worker_threads';
import { instructions } from '../instructions.mjs';
import { Engine } from './engine.mjs';
import * as assist from './assist.mjs';

const engine = new Engine();

parentPort.on('message', async msg => {
  const reply = (result, error) => parentPort.postMessage({ id: msg.id, result, error });
  try {
    switch (msg.cmd) {
      case 'cancel': return engine.running.get(msg.requestId)?.stop('cancelled');
      case 'run': return reply(await engine.run(msg.code, msg.opts || {}));
      case 'start': { const r = engine.start(msg.name, msg.code, msg.opts || {}); return reply({ name: r.name, state: r.state }); }
      case 'stop': return reply({ stopped: engine.stop(msg.name) });
      case 'routines': return reply(engine.listRoutines());
      case 'reference': return reply(await assist.reference(engine));
      case 'orient': return reply(await assist.orient(engine, msg.goal));
      case 'find': return reply(await assist.find(engine, msg.args || {}));
      case 'status': return reply(await assist.status(engine));
      case 'wiki': return reply(await assist.wiki(engine, msg.args || {}));
      case 'capabilities': return reply(await assist.capabilities(engine));
      case 'inspect': return reply(await assist.inspect(engine, msg.args || {}));
      case 'probe': return reply(await assist.probe(engine, msg.args || {}));
      case 'record': return reply(await assist.record(engine, msg.args || {}));
      case 'requests': return reply(engine.bridge.sent);
      case 'instructions': return reply(instructions());
      default: return reply(null, `unknown command ${msg.cmd}`);
    }
  } catch (e) {
    reply(null, (e && e.message) || String(e));
  }
});
