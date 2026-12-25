// Auteur MCP - the pipe to the game: one JSON request per line, one JSON response per line (see addon/src/auteur.cpp).
import net from 'node:net';

export const PIPE = process.env.AUTEUR_PIPE || '\\\\.\\pipe\\auteur';

// Lifecycle and waiting ops always travel on their own line so cancellation and parking order stay exact.
const NO_COALESCE = new Set(['hello', 'cancel', 'wait', 'until', 'reload']);

export class GameError extends Error {}
// The pipe closed while a request was on its way. Nobody knows whether the game acted on it: that is a third
// outcome beside "answered" and "refused", and callers must not report it as either.
export class GameLostError extends GameError {
  constructor(message, op) { super(message); this.op = op; this.outcome = 'unknown'; }
}

export class Bridge {
  constructor() {
    this.sock = null;
    this.connecting = null;
    this.buf = '';
    this.nextId = 1;
    this.sent = 0;      // actual pipe messages written (coalesced multi counts as one)
    this.queue = [];
    this.flushing = false;
    this.pending = new Map();
    this.hello = null;
    this.last = null;   // the last game process that answered: { pid, instance, mods_dir, game_build, at }. Kept after it is gone.
    this.absent = false;  // the last round of attempts found no pipe at all
    this.lost = null;   // the last time the pipe closed under us: { at, pid, inFlight: [op] }
    this.notices = [];  // what the game reported of its own doing: { seq, kind, text, at }, oldest first
    this.noticesTold = 0;  // how many of those a script has been shown
  }

  connected() { return !!this.sock; }

  async connect() {
    if (this.sock) return;
    if (!this.connecting) {
      this.connecting = this.#open().finally(() => { this.connecting = null; });
    }
    await this.connecting;
  }

  // A reload of the plugins (Insert, or a new build) closes the pipe for a few seconds: try for a moment before giving up.
  // Where no game has answered yet and a full round found no pipe at all, there is no reload to wait out: from then on one
  // look is enough, so a session without a game does not stand still for two seconds before each answer. AUTEUR_OFFLINE=1
  // says so from the start (offline tests).
  async #open() {
    let last, silent = 0, missing = 0;
    const tries = !this.last && (this.absent || process.env.AUTEUR_OFFLINE === '1') ? 1 : 6;
    for (let attempt = 0; attempt < tries && silent < 2; attempt++) {
      try {
        const sock = await new Promise((resolve, reject) => {
          const s = net.connect(PIPE);
          // A game whose scripts are not being run (paused, on a dialog) takes no new connection either: once its
          // waiting pipe instances are used up Windows makes a client wait half a minute. Three seconds says as much.
          const timer = setTimeout(() => { s.destroy(); reject(new GameError(`the game didn't answer "connect" within 3 s`)); }, 3000);
          s.once('connect', () => { clearTimeout(timer); s.removeAllListeners('error'); resolve(s); });
          s.once('error', e => { clearTimeout(timer); reject(e); });
        });
        this.#attach(sock);
        this.absent = false;
        // AUTEUR_CLIENT names this process to the game: what it creates is recorded under that name (spawn.recent({ client })).
        this.hello = await this.request('hello', process.env.AUTEUR_CLIENT ? { client: String(process.env.AUTEUR_CLIENT) } : {}, { timeout: 5000, noConnect: true });
        const h = this.hello || {};
        this.last = { pid: h.pid, instance: h.instance, mods_dir: h.mods_dir, game_build: h.game_build, at: Date.now() };
        return;
      } catch (e) {
        last = e;
        if (/didn't answer/.test(e.message || '')) silent++;
        if (e.code === 'ENOENT') missing++;
        this.#drop();
        if (attempt + 1 < tries) await new Promise(r => setTimeout(r, 400));
      }
    }
    this.absent = missing === tries;
    // The pipe is there and nothing answers on it: the game runs, but not its scripts. That is a pause, a loading
    // screen, or a dialog waiting for a key (the game shows "Couldn't autosave" that way), not a game that is gone.
    if (last && last.code !== 'ENOENT' && /didn't answer/.test(last.message || '')) {
      const e = new GameError('The game is running but not answering: its script thread is not being run, which means a pause menu, a loading screen, or a dialog on its screen that waits for a key. Nothing can be asked of it until that is over; status shows a picture of its window so you can see which it is.');
      e.silent = true;
      throw e;
    }
    // A game that answered earlier in this session and is gone now quit or crashed: saying "not installed" would send
    // the reader after the wrong problem.
    if (this.last) {
      const since = new Date(this.last.at).toISOString().slice(11, 19);
      throw new GameError(`The game is gone: process ${this.last.pid} answered until ${since} UTC and its pipe is closed now (it quit or crashed, or it is restarting). Nothing can be asked of it until it runs again; status tells what its journal says it was doing.`);
    }
    const why = last && last.code === 'ENOENT'
      ? 'the game is not running, or Auteur.asi is not in its mods folder'
      : (last && last.message) || 'unknown error';
    throw new GameError(`Can't reach the game (${why}). Start GTA VI with the engine addon Auteur.asi installed (tools\\sync.ps1 installs it), wait until you are in the game, then try again.`);
  }

  #attach(sock) {
    this.sock = sock;
    this.buf = '';
    sock.setEncoding('utf8');
    sock.on('data', chunk => {
      this.buf += chunk;
      let start = 0;
      for (let i; (i = this.buf.indexOf('\n', start)) >= 0; start = i + 1) {
        const line = this.buf.slice(start, i);
        if (!line.trim()) continue;
        let msg;
        try { msg = JSON.parse(line); } catch { continue; }
        if (this.last) this.last.at = Date.now();
        // What the game did by itself since this client was last told (the player died, the scripts stood still...).
        if (Array.isArray(msg.notices)) { this.notices.push(...msg.notices); if (this.notices.length > 200) this.notices.splice(0, this.notices.length - 200); }
        const p = this.pending.get(msg.id);
        if (!p) continue;
        this.pending.delete(msg.id);
        clearTimeout(p.timer);
        if (msg.ok) p.resolve(msg.result);
        else p.reject(new GameError(msg.error || 'the game refused the request'));
      }
      if (start > 0) this.buf = this.buf.slice(start);
    });
    const gone = () => { if (this.sock === sock) this.#drop(null, true); };
    sock.on('close', gone);
    sock.on('error', gone);
  }

  // lostNow: the other end closed the pipe (as opposed to us closing it, or a connection attempt failing).
  #drop(err, lostNow = false) {
    if (this.sock) { try { this.sock.destroy(); } catch { /* gone already */ } }
    this.sock = null;
    this.queue.length = 0;
    this.flushing = false;
    if (lostNow) this.lost = { at: Date.now(), pid: this.hello?.pid, inFlight: [...this.pending.values()].map(p => p.op).filter(op => op !== 'hello' && op !== 'cancel') };
    this.hello = null;
    for (const p of this.pending.values()) {
      clearTimeout(p.timer);
      p.reject(err || (lostNow
        ? new GameLostError(`the game went away while "${p.op}" was on its way (it quit or crashed, or its plugins are reloading): whether "${p.op}" took effect is unknown`, p.op)
        : new GameError('the connection to the game closed')));
    }
    this.pending.clear();
  }

  #flush() {
    this.flushing = false;
    if (!this.sock || !this.queue.length) { this.queue.length = 0; return; }
    const batch = this.queue.splice(0);
    const live = batch.filter(it => this.pending.has(it.id));
    if (!live.length) return;
    if (live.length === 1) {
      const it = live[0];
      this.sent++;
      it.onSend(null);
      this.sock.write(JSON.stringify({ id: it.id, op: it.op, ...it.params }) + '\n');
      return;
    }
    for (let i = 0; i < live.length; i += 128) {
      const chunk = live.slice(i, i + 128);
      this.sent++;
      const seen = new Set();
      const items = chunk.map(it => {
        it.onSend(seen);
        return { id: it.id, op: it.op, ...it.params };
      });
      this.sock.write(JSON.stringify({ op: 'multi', items }) + '\n');
    }
  }

  async request(op, params = {}, { timeout = 20000, noConnect = false, signal, onSend } = {}) {
    if (!noConnect) await this.connect();
    if (!this.sock) throw new GameError('not connected to the game');
    signal?.throwIfAborted();
    const id = this.nextId++;
    let sentToWire = false;
    const cancel = () => {
      if (!sentToWire) {
        const p = this.pending.get(id);
        if (p) {
          this.pending.delete(id);
          clearTimeout(p.timer);
          p.reject(new GameError('cancelled'));
        }
        return;
      }
      if (this.hello?.protocol >= 3 && op !== 'cancel' && this.pending.has(id)) this.request('cancel', { target: id }, { noConnect: true }).catch(() => {});
    };
    signal?.addEventListener('abort', cancel, { once: true });
    return await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        cancel();
        this.pending.delete(id);
        reject(new GameError(`the game didn't answer "${op}" within ${Math.round(timeout / 1000)} s: it is paused, loading or frozen (requests are served once per game frame). What was asked may still happen when it resumes.`));
      }, timeout);
      this.pending.set(id, { resolve, reject, timer, op });
      if (noConnect || NO_COALESCE.has(op) || !this.hello?.multi) {
        sentToWire = true;
        this.sent++;
        onSend?.(null);
        this.sock.write(JSON.stringify({ id, op, ...params }) + '\n');
      } else {
        this.queue.push({ id, op, params, onSend: seen => { sentToWire = true; onSend?.(seen); } });
        if (!this.flushing) {
          this.flushing = true;
          queueMicrotask(() => this.#flush());
        }
      }
    }).finally(() => signal?.removeEventListener("abort", cancel));
  }

  close() { this.#drop(); }
}
