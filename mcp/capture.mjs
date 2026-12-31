// The capture helper (capture/build/auteur-capture.exe, built by capture\build.bat): pictures, video and sound of the
// game's window, taken from outside the game. One helper process is started on first use and reused; it ends when
// this process does (its stdin closes), finishing any clip it was recording so the file plays.
//
// It answers one JSON line per request ({ id, ok, ... }); see capture/capture.cpp for the commands. Its times are
// QueryPerformanceCounter milliseconds, the clock process.hrtime reads, so clockMs() here and a frame's clockMs from
// the helper are on one timeline.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { preferences } from './setup.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const HELPER = path.join(ROOT, 'capture', 'build', 'auteur-capture.exe');
// Where clips, bursts and contact sheets are written unless a script names a file: under build/, which git ignores.
// AUTEUR_CAPTURES: another folder, so a test does not meet what was filmed here before.
export const OUT_DIR = process.env.AUTEUR_CAPTURES || path.join(ROOT, 'build', 'captures');

export const clockMs = () => Number(process.hrtime.bigint()) / 1e6;
export const built = () => fs.existsSync(HELPER);

export function outPath(name) {
  // setup.prefer({ folder }) moves all of them.
  const own = preferences().folder, dir = own || OUT_DIR;
  try { fs.mkdirSync(dir, { recursive: true }); } catch (e) { throw own ? Error(`The folder the user prefers for pictures and clips cannot be used (${own}: ${e.code}). Name a file yourself, ask the user for another folder, or go back to Auteur's own: setup.prefer({ folder: null }).`) : e; }
  return path.join(dir, name);
}
export const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);

class Helper {
  constructor() {
    this.pending = new Map();
    this.nextId = 1;
    this.buf = '';
    this.dead = null;
    this.startedAt = Date.now();
    this.child = spawn(HELPER, [], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    this.pid = this.child.pid;
    this.stderr = '';
    this.child.stdout.setEncoding('utf8');
    this.child.stdout.on('data', d => this.#data(d));
    this.child.stderr.on('data', d => { this.stderr = (this.stderr + d).slice(-2000); });
    this.child.on('error', e => this.#die(`the capture helper did not start: ${e.message}`));
    this.child.on('exit', (code, sig) => this.#die(`the capture helper ended (${sig || 'exit code ' + code})${this.stderr.trim() ? ': ' + this.stderr.trim().split(/\r?\n/).pop() : ''}`));
    this.child.stdin.on('error', () => {});
    // The helper never keeps Node running by itself: only a request waiting for its answer does (its timer).
    this.child.unref();
    this.child.stdout.unref?.();
    this.child.stderr.unref?.();
    this.child.stdin.unref?.();
  }
  #data(d) {
    this.buf += d;
    let nl;
    while ((nl = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, nl).trim();
      this.buf = this.buf.slice(nl + 1);
      if (!line) continue;
      let m;
      try { m = JSON.parse(line); } catch { continue; }
      const p = this.pending.get(m.id);
      if (!p) continue;
      this.pending.delete(m.id);
      clearTimeout(p.timer);
      p.resolve(m);
    }
  }
  #die(why) {
    if (this.dead) return;
    this.dead = why;
    for (const p of this.pending.values()) { clearTimeout(p.timer); p.reject(new Error(why)); }
    this.pending.clear();
  }
  request(cmd, params = {}, timeoutMs = 15000) {
    if (this.dead) return Promise.reject(new Error(this.dead));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(`the capture helper did not answer "${cmd}" within ${Math.round(timeoutMs / 1000)} s`)); }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.child.stdin.write(JSON.stringify({ ...params, id, cmd }) + '\n');
    });
  }
  stop() { try { this.child.stdin.end(); } catch { /* gone */ } }
}

let helper = null;
const crashes = [];  // when the helper died, so one that keeps dying is left alone (stills fall back to PowerShell)

// Sends one command; throws with the helper's reason when it answers ok: false, or when it cannot be used at all.
export async function call(cmd, params = {}, { timeoutMs = 15000 } = {}) {
  if (!built()) throw new Error('the capture helper is not built (run capture\\build.bat)');
  if (helper && helper.dead) {
    crashes.push(Date.now());
    helper = null;
  }
  while (crashes.length && crashes[0] < Date.now() - 120000) crashes.shift();
  if (crashes.length >= 3) throw new Error('the capture helper ended 3 times in two minutes; it is not started again for now');
  let grace = 0;
  if (!helper) {
    helper = new Helper();
    // A new helper first starts its D3D device and Windows Graphics Capture (about 1 s, longer on a busy machine or
    // while an antivirus looks at a newly built helper): its first answer gets that time on top.
    grace = 30000;
  }
  const m = await helper.request(cmd, params, timeoutMs + grace);
  if (!m.ok) { const e = new Error(m.error || `${cmd} failed`); e.answer = m; throw e; }
  return m;
}

export function status() {
  return {
    built: built(), helper: HELPER,
    running: !!(helper && !helper.dead), pid: helper && !helper.dead ? helper.pid : null,
    lastEnd: helper && helper.dead ? helper.dead : null, recentCrashes: crashes.length, outDir: OUT_DIR,
  };
}

export function shutdown() { if (helper) helper.stop(); helper = null; }
