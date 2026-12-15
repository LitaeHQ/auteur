// Auteur MCP - the pipe to the game: one JSON request per line, one JSON response per line (see addon/src/auteur.cpp).
import net from 'node:net';

export const PIPE = process.env.AUTEUR_PIPE || '\\\\.\\pipe\\auteur';

export class GameError extends Error {}

export class Bridge {
  constructor() {
    this.sock = null;
    this.connecting = null;
    this.buf = '';
    this.nextId = 1;
    this.pending = new Map();
    this.hello = null;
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
  async #open() {
    let last;
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        const sock = await new Promise((resolve, reject) => {
          const s = net.connect(PIPE);
          s.once('connect', () => { s.removeAllListeners('error'); resolve(s); });
          s.once('error', reject);
        });
        this.#attach(sock);
        this.hello = await this.request('hello', {}, { timeout: 5000, noConnect: true });
        return;
      } catch (e) {
        last = e;
        this.#drop();
        await new Promise(r => setTimeout(r, 400));
      }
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
      for (let i; (i = this.buf.indexOf('\n')) >= 0;) {
        const line = this.buf.slice(0, i);
        this.buf = this.buf.slice(i + 1);
        if (!line.trim()) continue;
        let msg;
        try { msg = JSON.parse(line); } catch { continue; }
        const p = this.pending.get(msg.id);
        if (!p) continue;
        this.pending.delete(msg.id);
        clearTimeout(p.timer);
        if (msg.ok) p.resolve(msg.result);
        else p.reject(new GameError(msg.error || 'the game refused the request'));
      }
    });
    const gone = () => { if (this.sock === sock) this.#drop(new GameError('the connection to the game closed (the game quit, or its plugins are reloading)')); };
    sock.on('close', gone);
    sock.on('error', gone);
  }

  #drop(err) {
    if (this.sock) { try { this.sock.destroy(); } catch { /* gone already */ } }
    this.sock = null;
    this.hello = null;
    for (const p of this.pending.values()) { clearTimeout(p.timer); p.reject(err || new GameError('the connection to the game closed')); }
    this.pending.clear();
  }

  async request(op, params = {}, { timeout = 20000, noConnect = false, signal } = {}) {
    if (!noConnect) await this.connect();
    if (!this.sock) throw new GameError('not connected to the game');
    signal?.throwIfAborted();
    const id = this.nextId++;
    const cancel = () => {
      if (this.hello?.protocol >= 3 && op !== 'cancel' && this.pending.has(id)) this.request('cancel', { target: id }, { noConnect: true }).catch(() => {});
    };
    signal?.addEventListener('abort', cancel, { once: true });
    return await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        cancel();
        this.pending.delete(id);
        reject(new GameError(`the game didn't answer "${op}" within ${Math.round(timeout / 1000)} s: it is paused, loading or frozen (requests are served once per game frame). What was asked may still happen when it resumes.`));
      }, timeout);
      this.pending.set(id, { resolve, reject, timer });
      this.sock.write(JSON.stringify({ id, op, ...params }) + '\n');
    }).finally(() => signal?.removeEventListener("abort", cancel));
  }

  close() { this.#drop(); }
}
