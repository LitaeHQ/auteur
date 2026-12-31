// The MCP server's side of the GTA language: keeps the worker thread, sends it work, ends it when a script hangs.
import os from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';

// A little more than the bridge's own limit on a pause, so that the script says why it ended.
const MAX_PAUSE_MS = 10.5 * 60000;

// Compiling the language takes about a third of the time a new thread needs before its first answer. Node keeps the
// compiled code on disk when told where, checked against the source and Node's version each time. This is the folder
// Node itself uses by default. NODE_COMPILE_CACHE moves it; NODE_DISABLE_COMPILE_CACHE=1 turns it off.
const COMPILED = process.env.NODE_COMPILE_CACHE || path.join(os.tmpdir(), 'node-compile-cache');

export class LanguageHost {
  // env, limits: of the thread, for a host that keeps something in the game (mcp/resident/). onGone: told why, when the thread ended
  // without close().
  constructor({ env = null, limits } = {}) { this.env = env; this.limits = limits; this.onGone = null; this.paused = null; this.worker = null; this.nextId = 1; this.pending = new Map(); }

  // The thread itself. The offline tests give another one here (tools/lib/test-server.mjs).
  open() { return new Worker(new URL('./worker.mjs', import.meta.url), { env: { ...(this.env ?? process.env), NODE_COMPILE_CACHE: COMPILED }, ...(this.limits ? { resourceLimits: this.limits } : {}) }); }

  #ensure() {
    if (this.worker) return this.worker;
    const w = this.open();
    w.on('message', m => { if ('paused' in m) return this.#pause(m.paused); const p = this.pending.get(m.id); if (!p) return; this.pending.delete(m.id); clearTimeout(p.timer); m.error ? p.reject(new Error(m.error)) : p.resolve(m.result); });
    const gone = why => {
      if (this.worker === w) { this.worker = null; this.paused = null; this.onGone?.(why); }
      for (const [id, p] of this.pending) if (p.w === w) { this.pending.delete(id); clearTimeout(p.timer); p.reject(new Error(why)); }
    };
    w.on('error', e => gone(`the script engine failed: ${e.message}`));
    w.on('exit', () => gone('the script engine stopped'));
    w.unref();
    return (this.worker = w);
  }

  // The game paused or went on (mcp/bridge.mjs): a script that waits for it is not one that never yields.
  #pause(paused) {
    if (!!paused === !!this.paused) return;
    this.paused = paused;
    for (const p of this.pending.values()) {
      if (!p.timer) continue;
      clearTimeout(p.timer);
      if (paused) p.left -= Date.now() - p.armed;
      p.armed = Date.now();
      p.timer = setTimeout(p.end, Math.max(0, p.left) + (paused ? MAX_PAUSE_MS : 0));
    }
  }

  // hardMs: when the worker hasn't answered by then (a script that never yields), the thread is ended. Background
  // routines running in it end with it, and the answer says so.
  #send(msg, hardMs) {
    const w = this.#ensure();
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const end = () => {
        this.pending.delete(id);
        this.worker = null; this.paused = null;
        w.terminate();
        reject(new Error('The script never gave control back (a loop without an await?), so it was ended. Background routines were ended with it. A loop that looks at the game waits in between. Try: await until(async () => (await me.speed()) < 1, { timeout: 5000, soft: true })'));
      };
      const p = { resolve, reject, w, end, left: hardMs, armed: Date.now(), timer: null };
      if (hardMs) p.timer = setTimeout(end, hardMs + (this.paused ? MAX_PAUSE_MS : 0));
      this.pending.set(id, p);
      w.postMessage({ id, ...msg });
    });
  }

  // Starts the language and lets it load what the first request would otherwise wait for. Nothing is sent to the game.
  warm() { this.#ensure().postMessage({ cmd: 'warm' }); }
  cancel(requestId) { this.worker?.postMessage({ cmd: "cancel", requestId }); }
  // file: where the code came from, when it was a file (data_files.mjs): its errors name it, and file.read counts from its folder.
  run(code, { timeoutMs = 120000, requestId, whole, file, folder } = {}) { return this.#send({ cmd: 'run', code, opts: { timeoutMs, requestId, whole, file, folder } }, timeoutMs + 20000); }
  start(name, code, { timeoutMs, stay, file, folder } = {}) { return this.#send({ cmd: 'start', name, code, opts: { timeoutMs, stay, file, folder } }, stay ? 60000 : 15000); }
  stop(name) { return this.#send({ cmd: 'stop', name }, 15000); }
  routines() { return this.#send({ cmd: 'routines' }, 15000); }
  close() { const w = this.worker; this.worker = null; w?.terminate(); }
  ask(cmd, extra = {}, ms = 60000) { return this.#send({ cmd, ...extra }, ms); }
}
