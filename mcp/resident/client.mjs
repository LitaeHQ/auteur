// How a script, or the MCP server, speaks to the resident program of the game it is connected to (resident.mjs): one line of
// JSON for each question, over a pipe named after the game process. Nobody there: ask() gives null, or starts it.
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { PIPE } from '../bridge.mjs';
import { preferences } from '../setup.mjs';
import { alive, gameKey, lastGame, load, pipeOf, whyNotStarted } from './store.mjs';

const PROGRAM = fileURLToPath(new URL('./resident.mjs', import.meta.url));
// It is there within a second; a computer with too much to do took over 15. When it cannot start, it says why at once.
const START_MS = 60000;

export class Stays {
  constructor(bridge) { this.bridge = bridge; this.sock = null; this.key = null; this.nextId = 1; this.pending = new Map(); }

  #drop(why) {
    const s = this.sock; this.sock = null; s?.destroy();
    for (const p of this.pending.values()) { clearTimeout(p.timer); p.reject(Object.assign(new Error(why), { gone: true })); }
    this.pending.clear();
  }
  async #open(key) {
    const s = await new Promise((resolve, reject) => { const c = net.connect(pipeOf(key)); c.once('connect', () => resolve(c)); c.once('error', reject); });
    let buf = '';
    s.setEncoding('utf8'); s.unref();
    s.on('data', chunk => {
      buf += chunk;
      for (let i; (i = buf.indexOf('\n')) >= 0;) {
        const m = JSON.parse(buf.slice(0, i)), p = this.pending.get(m.id); buf = buf.slice(i + 1);
        if (!p) continue;
        this.pending.delete(m.id); clearTimeout(p.timer);
        if (m.error) p.reject(new Error(m.error)); else p.resolve(m.result);
      }
    });
    const gone = () => { if (this.sock === s) { const why = whyNotStarted(key); this.#drop(`the program that keeps what stays in the game ended while it was asked${why ? `: ${why}` : ''}`); } };
    s.on('error', gone); s.on('close', gone);
    this.sock = s; this.key = key;
  }
  // Its own process, which outlives this one: started by a step in between that ends at once, so that ending this server
  // with everything below it does not find the resident. Two that start one at the same moment: the second finds the pipe taken.
  #start(h) {
    const { AUTEUR_CLIENT, AUTEUR_AGENT, NODE_TEST_CONTEXT, ...env } = process.env;
    for (const k of ['AUTEUR_DATA', 'AUTEUR_SETUP']) if (env[k]) env[k] = path.resolve(env[k]);
    spawn(process.execPath, [PROGRAM, '--launch'], { cwd: os.tmpdir(), detached: true, windowsHide: true, stdio: 'ignore', env: { ...env, AUTEUR_PIPE: PIPE, AUTEUR_STAYS_GAME: gameKey(h) } }).unref();
  }
  async game() { await this.bridge.connect(); return this.bridge.hello; }

  // Whether somebody is there; with start: true there is one afterwards.
  async reach(start = false) {
    const h = await this.game(), key = gameKey(h);
    if (this.sock && this.key === key) return true;
    if (this.sock) this.#drop('another game answers now');
    const nobody = e => ['ENOENT', 'ECONNREFUSED'].includes(e.code);
    try { await this.#open(key); return true; } catch (e) { if (!nobody(e)) throw e; if (!start) return false; }
    whyNotStarted(key);  // of an earlier try
    this.#start(h);
    for (const until = Date.now() + START_MS; ; await new Promise(r => setTimeout(r, 60))) {
      try { await this.#open(key); return true; }
      catch (e) {
        if (!nobody(e)) throw e;
        const why = whyNotStarted(key);
        if (why || Date.now() > until) throw new Error(`The program that keeps things going in the game did not start${why ? `: ${why}` : ` within ${START_MS / 1000} s`}. So nothing stays.`);
      }
    }
  }
  async ask(cmd, args = {}, opts = {}) {
    // It went away a moment ago and this end had not heard of it yet; its pipe may even take a call or two more while Windows
    // clears the program away. What only reads is asked again until somebody answers or nobody is there.
    for (const until = Date.now() + 5000; ; await new Promise(r => setTimeout(r, 50))) {
      try { return await this.#ask(cmd, args, opts); }
      catch (e) { if (!e.gone || !['list', 'info'].includes(cmd) || Date.now() > until) throw e; }
    }
  }
  async #ask(cmd, args, { start = false, timeout = 90000 } = {}) {
    if (!(await this.reach(start))) return null;
    const id = this.nextId++;
    return await new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(`the program that keeps what stays in the game did not answer "${cmd}" within ${Math.round(timeout / 1000)} s`)); }, timeout);
      this.pending.set(id, { resolve, reject, timer });
      this.sock.write(JSON.stringify({ id, cmd, ...args }) + '\n');
    });
  }

  keep(thing) { return this.ask('keep', { thing: { by: process.env.AUTEUR_AGENT || process.env.AUTEUR_CLIENT || 'an agent', ...thing } }, { start: true }); }
  // Everything that stays, and what is only on file: "lost" (its keeper was ended from outside while this game runs on), "saved"
  // (it stayed in the last game). Nothing is started for this.
  async list() {
    const there = await this.ask('list');
    const key = gameKey(this.bridge.hello), row = state => t => ({ name: t.name, kind: t.kind, state, by: t.by, since: t.since, ...(t.why ? { why: t.why } : {}), ...(t.error ? { error: t.error } : {}) });
    const known = new Set(), out = [];
    const add = rows => { for (const r of rows) if (!known.has(r.name)) { known.add(r.name); out.push(r); } };
    add(there ?? []);
    if (!there) add((load(key)?.things ?? []).map(row('lost')));
    add((lastGame(key)?.things ?? []).map(row('saved')));
    return out;
  }
  // The player said yes to it for every game (setup.prefer({ stays })): the first program that meets a new game starts the resident,
  // which starts what stayed. Without that yes nothing is started here.
  async comeBack() {
    if (preferences().stays !== 'every game') return;
    const key = gameKey(await this.game()), last = lastGame(key);
    if (!load(key) && last?.things.some(t => t.again !== false)) await this.reach(true);
  }
}
export { alive, gameKey };
