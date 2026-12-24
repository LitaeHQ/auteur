// The MCP server's side of the GTA language: keeps the worker thread, sends it work, ends it when a script hangs.
import os from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';

// Compiling the language takes about a third of the time a new thread needs before its first answer. Node keeps the
// compiled code on disk when told where, checked against the source and Node's version each time. This is the folder
// Node itself uses by default. NODE_COMPILE_CACHE moves it; NODE_DISABLE_COMPILE_CACHE=1 turns it off.
const COMPILED = process.env.NODE_COMPILE_CACHE || path.join(os.tmpdir(), 'node-compile-cache');

export class LanguageHost {
  constructor() { this.worker = null; this.nextId = 1; this.pending = new Map(); }

  #ensure() {
    if (this.worker) return this.worker;
    const w = new Worker(new URL('./worker.mjs', import.meta.url), { env: { ...process.env, NODE_COMPILE_CACHE: COMPILED } });
    w.on('message', m => { const p = this.pending.get(m.id); if (!p) return; this.pending.delete(m.id); clearTimeout(p.timer); m.error ? p.reject(new Error(m.error)) : p.resolve(m.result); });
    const gone = why => {
      if (this.worker === w) this.worker = null;
      for (const [id, p] of this.pending) if (p.w === w) { this.pending.delete(id); clearTimeout(p.timer); p.reject(new Error(why)); }
    };
    w.on('error', e => gone(`the script engine failed: ${e.message}`));
    w.on('exit', () => gone('the script engine stopped'));
    w.unref();
    return (this.worker = w);
  }

  // hardMs: when the worker hasn't answered by then (a script that never yields), the thread is ended. Background
  // routines running in it end with it, and the answer says so.
  #send(msg, hardMs) {
    const w = this.#ensure();
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = hardMs ? setTimeout(() => {
        this.pending.delete(id);
        this.worker = null;
        w.terminate();
        reject(new Error('The script never gave control back (a loop without an await?), so it was ended. Background routines were ended with it.'));
      }, hardMs) : null;
      this.pending.set(id, { resolve, reject, timer, w });
      w.postMessage({ id, ...msg });
    });
  }

  cancel(requestId) { this.worker?.postMessage({ cmd: "cancel", requestId }); }
  run(code, { timeoutMs = 120000, requestId } = {}) { return this.#send({ cmd: 'run', code, opts: { timeoutMs, requestId } }, timeoutMs + 20000); }
  start(name, code, { timeoutMs } = {}) { return this.#send({ cmd: 'start', name, code, opts: { timeoutMs } }, 15000); }
  stop(name) { return this.#send({ cmd: 'stop', name }, 15000); }
  routines() { return this.#send({ cmd: 'routines' }, 15000); }
  ask(cmd, extra = {}, ms = 60000) { return this.#send({ cmd, ...extra }, ms); }
}
