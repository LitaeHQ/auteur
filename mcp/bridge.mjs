// Auteur MCP - the pipe to the game: one JSON request per line, one JSON response per line (see addon/src/auteur.cpp).
import net from 'node:net';
import { configuredModsDir, setAside } from './gamefiles.mjs';
import { gameAnswered } from './setup.mjs';
import { OWN, USERS, given, isUp, whose } from './pipes.mjs';

export const PIPE = given() || USERS;

// A person can leave the pause menu open all evening: a wait ends then, and says why.
const MAX_PAUSE_MS = Number(process.env.AUTEUR_MAX_PAUSE_MS) || 10 * 60000;  // longer for what stays in the game (mcp/resident/)

// Lifecycle and waiting ops always travel on their own line so cancellation and parking order stay exact.
const NO_COALESCE = new Set(['hello', 'cancel', 'wait', 'until', 'reload']);

// Signal 0 asks only whether the process exists; EPERM means it does and belongs to someone else.
function processAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

export class GameError extends Error {}
// No game to talk to. Whoever shows this to an agent adds how the user starts it (closedNow() in gamefiles.mjs): only what
// is shown counts as told, and most scripts that find no game never needed one.
export class GameClosedError extends GameError { constructor(message, first = false) { super(message); this.closed = true; this.first = first; } }
// The pipe closed while a request was on its way. Nobody knows whether the game acted on it: that is a third
// outcome beside "answered" and "refused", and callers must not report it as either.
export class GameLostError extends GameError {
  constructor(message, op) { super(message); this.op = op; this.outcome = 'unknown'; }
}

// The addon drops a client whose line is longer than 8 MB (kMaxLine in auteur.cpp), which looks here like a game that went away.
const MAX_LINE = (8 << 20) - 1024;
const lineOf = (op, msg) => {
  const line = JSON.stringify(msg), bytes = line.length * 3 < MAX_LINE ? line.length * 3 : Buffer.byteLength(line);
  if (bytes > MAX_LINE) throw new GameError(`"${op}" would carry ${(bytes / 1048576).toFixed(1)} MB, and the game takes 8 MB in one request. Nothing was sent: do it in several calls, each with a part.`);
  return line;
};

export class Bridge {
  constructor() {
    this.sock = null;
    this.pipe = PIPE;   // the one that answers, or answered last (pipes.mjs: whose game that is)
    this.only = null;   // the one this session stays with: what it began in Auteur's own game never goes on in the user's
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
    this.paused = null;    // while the game is paused: { why, at }. The addon says when a pause begins and ends.
    this.pausedMs = 0;     // how long it was paused in all, up to the pause that goes on now
    this.onPause = null;   // told the same (the language's thread passes it on to whoever waits for a script)
    this.timers = new Set();
  }

  // Milliseconds that stand still while the game is paused: what a wait for the game counts in.
  clock() { return (this.paused?.at ?? Date.now()) - this.pausedMs; }

  // setTimeout in that clock. Gives what cancels it. A pause that goes on for longer than MAX_PAUSE_MS ends the wait too.
  after(ms, fn) {
    const t = { left: ms, armed: 0, timer: null };
    const run = () => { this.timers.delete(t); fn(); };
    t.go = () => { clearTimeout(t.timer); t.armed = Date.now(); t.timer = setTimeout(run, Math.max(0, t.left)); };
    t.hold = () => { clearTimeout(t.timer); t.left -= Date.now() - t.armed; t.timer = setTimeout(run, MAX_PAUSE_MS); };
    this.timers.add(t);
    t.armed = Date.now();
    if (this.paused) t.hold(); else t.go();
    return () => { clearTimeout(t.timer); this.timers.delete(t); };
  }

  #setPaused(p) {
    if (p?.paused) {
      if (this.paused) { this.paused.why = p.why || this.paused.why; return; }
      // A client that comes into a pause waits from now on; what the game stood still before is none of its business.
      this.paused = { why: p.why || 'something on its screen', at: Math.max(Date.now() - Math.max(0, p.forMs || 0), this.connectedAt || 0) };
      for (const t of this.timers) t.hold();
    } else if (this.paused) {
      this.pausedMs += Date.now() - this.paused.at;
      this.paused = null;
      for (const t of this.timers) t.go();
    } else return;
    this.onPause?.(this.paused);
  }

  connected() { return !!this.sock; }

  // Where to look for a game, first one first. The user's comes first, and while its process lives (its plugins are loading
  // again) nowhere else is looked.
  #places() {
    if (given()) return [PIPE];
    if (this.only) return [this.only];
    return this.last && this.pipe === USERS && processAlive(this.last.pid) ? [USERS] : [USERS, OWN];
  }
  // Speaks to that game from now on: "own" or "user".
  use(which) {
    const pipe = which === 'own' ? OWN : USERS;
    if (this.sock && this.pipe === pipe) { this.only = pipe; return; }
    if (!isUp(pipe)) throw new GameError(`${which === 'own' ? "Auteur's own game" : "The user's own game"} does not run, or is not ready yet, so nothing changed.`);
    this.#drop();
    Object.assign(this, { only: pipe, pipe, last: null, absent: false });
  }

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
        const places = this.#places(), pipe = places.length > 1 ? places.find(p => isUp(p)) ?? places[0] : places[0];
        const sock = await new Promise((resolve, reject) => {
          const s = net.connect(pipe);
          // A game whose scripts are not being run (paused, on a dialog) takes no new connection either: once its
          // waiting pipe instances are used up Windows makes a client wait half a minute. Three seconds says as much.
          const timer = setTimeout(() => { s.destroy(); reject(new GameError(`the game didn't answer "connect" within 3 s`)); }, 3000);
          s.once('connect', () => { clearTimeout(timer); s.removeAllListeners('error'); resolve(s); });
          s.once('error', e => { clearTimeout(timer); reject(e); });
        });
        this.#attach(sock);
        this.pipe = pipe;
        if (pipe === OWN) this.only = OWN;
        this.absent = false;
        // AUTEUR_CLIENT names this process to the game: what it creates is recorded under that name (spawn.recent({ client })).
        this.hello = await this.request('hello', process.env.AUTEUR_CLIENT ? { client: String(process.env.AUTEUR_CLIENT), ...(process.env.AUTEUR_STAYS !== undefined && { stays: process.env.AUTEUR_STAYS }) } : {}, { timeout: 5000, noConnect: true });
        const h = this.hello || {};
        gameAnswered();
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
      const e = new GameError('The game is running but not answering: its script thread is not being run, which means a loading screen, or a pause or a dialog that this addon could not go on in. Nothing can be asked of it until that is over; status shows a picture of its window so you can see which it is.');
      e.silent = true;
      throw e;
    }
    // A game that answered earlier in this session and is gone now quit or crashed: saying "not installed" would send
    // the reader after the wrong problem.
    if (this.last) {
      const other = whose(this.pipe) === 'own' && this.only && isUp(USERS) ? ' That was Auteur\'s own game. The user\'s own runs too, and nothing was done in it: start Auteur\'s again, or, when the user means theirs, setup.use("user").' : '';
      const since = new Date(this.last.at).toISOString().slice(11, 19);
      // The process can outlive its pipe: the addon was taken out or is being reloaded, and the game plays on.
      if (processAlive(this.last.pid)) {
        throw new GameError(`The game still runs (process ${this.last.pid}), but Auteur is not in it any more: it answered until ${since} UTC and its pipe is closed now. The addon was taken out or is being loaded again, or the game is just closing. If it does not come back within a few seconds, tools\\sync.ps1 installs it again.`);
      }
      throw new GameClosedError(`The game is gone: process ${this.last.pid} answered until ${since} UTC and its pipe is closed now (it quit or crashed, or it is restarting). Nothing can be asked of it until it runs again; status tells what its journal says it was doing.${other}`);
    }
    const aside = setAside(configuredModsDir() || {});
    if (aside && last?.code === 'ENOENT') {
      throw new GameClosedError(`Can't reach the game. ViceHook has set Auteur aside after ${{ crash: 'a crash', script: 'faults in its script', search: 'its search for a faulty mod' }[aside.kind] ?? 'faults'}${aside.time ? ' (' + aside.time + ')' : ''}, so the game starts without it. To turn it on again, type "mods on Auteur.asi" in ViceHook's console, or choose it on ViceMenu's Mods page, and start the game again. A newer Auteur.asi is loaded by itself.`);
    }
    if (last?.code === 'ENOENT') throw new GameClosedError("Can't reach the game (the game is not running, or Auteur.asi is not in its mods folder; tools\\sync.ps1 installs it).", true);
    const why = (last && last.message) || 'unknown error';
    throw new GameError(`Can't reach the game (${why}). Start GTA VI with the engine addon Auteur.asi installed (tools\\sync.ps1 installs it), wait until you are in the game, then try again.`);
  }

  #attach(sock) {
    this.sock = sock;
    this.connectedAt = Date.now();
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
        if (msg.event === 'pause') { this.#setPaused(msg.pause); continue; }
        const p = this.pending.get(msg.id);
        if (!p) continue;
        this.pending.delete(msg.id);
        p.disarm();
        if (p.op === 'hello' && msg.ok) this.#setPaused(msg.result?.paused);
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
    this.#setPaused(null);  // whoever answers next says whether it is paused
    for (const p of this.pending.values()) {
      p.disarm();
      p.reject(err || (lostNow
        ? new GameLostError(`the game went away while "${p.op}" was on its way (it quit or crashed, or its plugins are reloading): whether "${p.op}" took effect is unknown`, p.op)
        : new GameError('the connection to the game closed')));
    }
    this.pending.clear();
  }

  // The request as it goes out, or null when it is too long: whoever asked is told, and the others go on.
  #lineOf({ id, op, params }) {
    try { return lineOf(op, { id, op, ...params }); } catch (e) {
      const p = this.pending.get(id);
      this.pending.delete(id); p.disarm(); p.reject(e);
      return null;
    }
  }

  #flush() {
    this.flushing = false;
    if (!this.sock || !this.queue.length) { this.queue.length = 0; return; }
    const batch = this.queue.splice(0);
    const live = batch.filter(it => this.pending.has(it.id));
    if (!live.length) return;
    if (live.length === 1) {
      const it = live[0];
      const line = this.#lineOf(it);
      if (line === null) return;
      this.sent++;
      it.onSend(null);
      this.sock.write(line + '\n');
      return;
    }
    let items = [], size = 0, seen = new Set();
    const send = () => {
      if (!items.length) return;
      this.sent++;
      this.sock.write(`{"op":"multi","items":[${items.join(',')}]}\n`);
      items = []; size = 0; seen = new Set();
    };
    for (const it of live) {
      const line = this.#lineOf(it);
      if (line === null) continue;
      const bytes = Buffer.byteLength(line) + 1;
      if (items.length === 128 || size + bytes > MAX_LINE) send();
      it.onSend(seen);
      items.push(line); size += bytes;
    }
    send();
  }

  async request(op, params = {}, { timeout = 20000, noConnect = false, signal, onSend } = {}) {
    // "id" is the request's own number on the wire: a field of that name would replace it and the answer would never be matched.
    if (params && Object.hasOwn(params, 'id')) throw new GameError(`"${op}": a request can't have a field "id"`);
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
          p.disarm();
          p.reject(new GameError('cancelled'));
        }
        return;
      }
      if (this.hello?.protocol >= 3 && op !== 'cancel' && this.pending.has(id)) this.request('cancel', { target: id }, { noConnect: true }).catch(() => {});
    };
    signal?.addEventListener('abort', cancel, { once: true });
    return await new Promise((resolve, reject) => {
      const disarm = this.after(timeout, () => {
        const paused = this.paused;
        cancel();
        this.pending.delete(id);
        if (paused) return reject(new GameError(`the game has been paused for ${Math.round((Date.now() - paused.at) / 60000)} min by ${paused.why}, so "${op}" was given up. game.resume() ends a pause.`));
        reject(new GameError(`the game didn't answer "${op}" within ${Math.round(timeout / 1000)} s: it is paused, loading or frozen (requests are served once per game frame). What was asked may still happen when it resumes.`));
      });
      this.pending.set(id, { resolve, reject, disarm, op });
      if (noConnect || NO_COALESCE.has(op) || !this.hello?.multi) {
        const line = this.#lineOf({ id, op, params });
        if (line === null) return;
        sentToWire = true;
        this.sent++;
        onSend?.(null);
        this.sock.write(line + '\n');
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
