// Auteur MCP - what is read straight from the game's folder: the mod log, the addon's journal, and pictures of the
// game window. `h` is the bridge's hello (h.mods_dir, h.pid).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { modelKey, hex } from './natives.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

export function logPath(h) { return path.join(h.mods_dir, 'ViceHook.log'); }
// The mods folder of the configured game (auteur.local.json), for when no game has answered yet in this session.
export function configuredModsDir() {
  try {
    const { gameDir } = JSON.parse(fs.readFileSync(path.join(HERE, '..', 'auteur.local.json'), 'utf8'));
    for (const sub of ['mods', path.join('runtime', 'mods')]) {
      const dir = path.join(gameDir, sub);
      if (fs.existsSync(path.join(dir, 'ViceHook.dll'))) return { mods_dir: dir };
    }
  } catch { /* not configured */ }
  return null;
}
export function logSize(h) { try { return fs.statSync(logPath(h)).size; } catch { return 0; } }

function tail(file, from, cap) {
  const size = fs.statSync(file).size;
  if (size <= from) return '';
  const len = Math.min(size - from, cap);
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, size - len);
    return buf.toString('utf8');
  } finally { fs.closeSync(fd); }
}

// What the addon wrote to ViceHook.log since `from`, and any line that reports a fault.
export function logSince(h, from, { max = 12 } = {}) {
  try {
    const out = [];
    for (const line of tail(logPath(h), from, 256 * 1024).split(/\r?\n/)) {
      const m = /^\[[\d:.]+\] (\[Auteur\] )?(.*)$/.exec(line);
      if (!m) continue;
      if (!m[1] && !/faulted|not in this game build/.test(m[2])) continue;
      const text = m[2].length > 300 ? m[2].slice(0, 300) + '...' : m[2];
      if (out[out.length - 1] !== text) out.push(text);
    }
    return out.length > max ? [`(${out.length - max} earlier lines left out)`, ...out.slice(-max)] : out;
  } catch { return []; }
}

export function logTail(h, { lines = 40, filter } = {}) {
  const file = logPath(h);
  let all = tail(file, Math.max(0, fs.statSync(file).size - 512 * 1024), 512 * 1024).split(/\r?\n/).filter(Boolean);
  all = all.filter(l => !/\] (script ticks:|focus:|overlay: another program)/.test(l));
  if (filter) { const f = filter.toLowerCase(); all = all.filter(l => l.toLowerCase().includes(f)); }
  return { file, lines: all.slice(-lines) };
}

// Model names for 64-bit keys, from the knowledge base (facts.json).
const models = { loaded: false, map: new Map() };
function loadModels() {
  if (models.loaded) return;
  models.loaded = true;
  let records = [];
  try { records = JSON.parse(fs.readFileSync(path.join(HERE, 'knowledge', 'data', 'facts.json'), 'utf8')).records || []; } catch { /* not built yet */ }
  for (const r of records) {
    if (r.kind !== 'vehicle' && r.kind !== 'ped') continue;
    const name = String(r.model || r.id || '').trim();
    if (!name) continue;
    const key = r.key && /^0x/i.test(String(r.key)) ? hex(BigInt(String(r.key))) : hex(modelKey(name));
    const title = r.name && r.name.toLowerCase() !== name.toLowerCase() ? r.name : null;
    if (!models.map.has(key)) models.map.set(key, { model: name, key, kind: r.kind, type: r.type || '', title });
  }
}
export function modelRecord(key) { loadModels(); return models.map.get(String(key)) || null; }
export function modelName(key) {
  const r = modelRecord(key);
  return r ? (r.title ? `${r.title} (${r.model})` : r.model) : null;
}

// Weapon list: [{ hash (number), name }], from the knowledge base (facts.json).
let weapons = null;
export function weaponList() {
  if (weapons) return weapons;
  let records = [];
  try { records = JSON.parse(fs.readFileSync(path.join(HERE, 'knowledge', 'data', 'facts.json'), 'utf8')).records || []; } catch { /* not built yet */ }
  const seen = new Map();
  for (const r of records) {
    if (r.kind !== 'weapon') continue;
    const m = /^0x([0-9a-f]{1,8})$/i.exec(String(r.hash || r.id || ''));
    if (!m) continue;
    const hash = parseInt(m[1], 16) >>> 0;
    if (!seen.has(hash)) seen.set(hash, { hash, name: r.name || m[0] });
  }
  return (weapons = [...seen.values()]);
}

// The addon's journal (Auteur.journal beside ViceHook.dll): the requests a game process was given, each marked
// when it finished. A process whose last request has no mark died or hung while running it.
// Lines are "<date> <time> <pid> <mark> <request number> <text>" (older ones have no number); marks: > started,
// < ended, x ended with an error, ! faulted, # a note.
function journalLines(h) {
  const file = path.join(h.mods_dir, 'Auteur.journal');
  const out = [];
  for (const line of tail(file, Math.max(0, fs.statSync(file).size - 512 * 1024), 512 * 1024).split(/\r?\n/)) {
    const m = /^(\S+ \S+) (\d+) ([><x!#]) (?:(\d+) )?(.*)$/.exec(line);
    if (m) out.push({ at: m[1], pid: m[2], mark: m[3], seq: m[4] || '', text: m[5] });
  }
  return out;
}
export function lastUnfinished(h, { exceptPid } = {}) {
  try {
    const open = new Map();  // pid and request number -> the request waiting for its mark
    for (const l of journalLines(h)) {
      if (l.mark === '#') continue;
      const key = l.pid + ' ' + l.seq;
      if (l.mark === '>') open.set(key, { at: l.at, pid: Number(l.pid), request: l.text });
      else open.delete(key);
    }
    // Only a process's newest open request: older ones were waiting (a parked wait is not what stopped a game).
    const last = new Map();
    for (const o of open.values()) last.set(o.pid, o);
    return [...last.values()].filter(o => o.pid !== exceptPid);
  } catch { return []; }
}

// "died process N stopped inside native 0x..": written by the addon at its next start when the marker file shows the
// process before it never came back from a native.
export function diedInside(h) {
  try {
    return journalLines(h).filter(l => l.mark === '#').flatMap(l => {
      const match = /^died process (\d+) stopped inside native (0x[\da-f]+) build (\d+)$/i.exec(l.text);
      return match ? [{ at: l.at, pid: Number(match[1]), native: match[2], build: match[3] }] : [];
    });
  } catch { return []; }
}

// "ended process N with operations in flight: a x, b build B": written by the addon at its next start when the
// marker shows the process before it ended without unloading while operations that take frames were running.
export function endedInFlight(h) {
  try {
    return journalLines(h).filter(l => l.mark === '#').flatMap(l => {
      const m = /^ended process (\d+) with operations in flight: (.*) build (\d+)$/i.exec(l.text);
      return m ? [{ at: l.at, pid: Number(m[1]), ops: m[2].split(', ').filter(x => x && x !== '...'), build: m[3] }] : [];
    });
  } catch { return []; }
}

// The launcher's own crash log, where there is one. Vodka writes blocks of
//   unix time <seconds>, process <pid>
//   larp: unhandled exception 0xc0000005 at <module>+0x<rva> (read 0x8: nothing mapped there)
// AUTEUR_CRASH_LOG names another file; auteur.local.json may hold "crashLog".
function crashLogFiles() {
  const out = [];
  if (process.env.AUTEUR_CRASH_LOG) out.push(process.env.AUTEUR_CRASH_LOG);
  try { const local = JSON.parse(fs.readFileSync(path.join(HERE, '..', 'auteur.local.json'), 'utf8')); if (local.crashLog) out.push(local.crashLog); } catch { /* no local file */ }
  for (const base of [process.env.APPDATA && path.join(process.env.APPDATA, 'app.skuza.vodka', 'data'), process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'larp', 'data')]) {
    if (!base) continue;
    try { for (const title of fs.readdirSync(base)) out.push(path.join(base, title, 'crashes.log')); } catch { /* not this launcher */ }
  }
  return out.filter(f => { try { return fs.statSync(f).isFile(); } catch { return false; } });
}
export function crashes() {
  const out = [];
  for (const file of crashLogFiles()) {
    try {
      const text = tail(file, Math.max(0, fs.statSync(file).size - 256 * 1024), 256 * 1024);
      for (const m of text.matchAll(/^unix time (\d+), process (\d+)\r?\n([^\r\n]*)/gm)) out.push({ atMs: Number(m[1]) * 1000, pid: Number(m[2]), what: m[3].trim().slice(0, 200), file });
    } catch { /* unreadable: no crash known from it */ }
  }
  return out;
}

// What is known of game processes that are gone: the requests the journal shows unanswered, the operations the
// marker had in flight, and the launcher's crash entry for that process when there is one. Newest last.
// h needs mods_dir (a hello, or what the bridge kept of the last game that answered).
export function deadProcesses(h, { exceptPid } = {}) {
  let lines;
  try { lines = journalLines(h); } catch { return []; }
  const procs = new Map();
  const of = pid => { if (!procs.has(pid)) procs.set(pid, { pid, lastAt: '', open: new Map(), inFlight: [] }); return procs.get(pid); };
  for (const l of lines) {
    if (l.mark === '#') continue;
    const p = of(Number(l.pid));
    p.lastAt = l.at;
    if (l.mark === '>') p.open.set(l.seq, { at: l.at, request: l.text });
    else p.open.delete(l.seq);
  }
  for (const e of endedInFlight(h)) of(e.pid).inFlight = e.ops;
  // "started process N addon built <stamp>": which build of the addon each process ran (older journals have none).
  for (const l of lines) {
    const m = l.mark === '#' && /^started process (\d+) addon built (\S+)/.exec(l.text);
    if (m && procs.has(Number(m[1]))) procs.get(Number(m[1])).built = m[2];
  }
  const crashed = crashes();
  const out = [];
  for (const p of procs.values()) {
    if (p.pid === exceptPid) continue;
    const crash = crashed.filter(c => c.pid === p.pid).pop() || null;
    const unfinished = [...p.open.values()];
    if (!unfinished.length && !p.inFlight.length && !crash) continue;
    out.push({ pid: p.pid, lastAt: p.lastAt, unfinished, inFlight: p.inFlight, crash, built: p.built || null });
  }
  return out.sort((a, b) => (a.lastAt < b.lastAt ? -1 : 1));
}
// The operation a journaled request names, with the few parameters that tell one from another.
export function requestOp(text) {
  try {
    const r = JSON.parse(text);
    if (!r || typeof r.op !== 'string') return null;
    const brief = {};
    for (const k of ['weapon', 'model', 'kind', 'name', 'what']) if (r[k] !== undefined) brief[k] = r[k];
    return { op: r.op, brief: Object.keys(brief).length ? JSON.stringify(brief) : '' };
  } catch { return null; }
}

// The game process the marker file names, when it is still running: for looking at the window of a game that does
// not answer (h needs mods_dir). null when there is no such process.
export function markedProcess(h) {
  try {
    const b = fs.readFileSync(path.join(h.mods_dir, 'Auteur.now'));
    if (b.length < 28 || b.readUInt32LE(0) !== 0x574E534B) return null;
    const pid = b.readUInt32LE(4);
    process.kill(pid, 0);  // throws when no such process
    return pid;
  } catch { return null; }
}

// The marker (Auteur.now): the native this game process is inside right now, or null when it is between calls.
// When the game stops answering, this says where it is stuck.
export function insideNative(h) {
  try {
    const b = fs.readFileSync(path.join(h.mods_dir, 'Auteur.now'));
    if (b.length < 28 || b.readUInt32LE(24) !== h.game_build || b.readUInt32LE(0) !== 0x574E534B) return null;
    const pid = b.readUInt32LE(4), state = b.readUInt32LE(16);
    if (pid !== h.pid || state !== 1) return null;
    return '0x' + b.readBigUInt64LE(8).toString(16).toUpperCase();
  } catch { return null; }
}

export function screenshot(h, { maxWidth = 1280 } = {}) {
  // The headless simulator exercises attachment transport with a labelled, one-pixel fixture.
  if (h.simulator) return { mimeType: 'image/png', note: 'Simulator fixture', data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=' };
  const out = path.join(os.tmpdir(), `auteur-shot-${process.pid}-${Date.now()}.jpg`);
  return new Promise((resolve, reject) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(HERE, 'screenshot.ps1'),
      '-ProcessId', String(h.pid), '-Out', out, '-MaxWidth', String(maxWidth)], { timeout: 30000, windowsHide: true },
    (err, stdout, stderr) => {
      if (err) return reject(new Error((stderr || err.message).trim().split(/\r?\n/)[0]));
      try {
        const data = fs.readFileSync(out).toString('base64');
        try { fs.unlinkSync(out); } catch { /* a temp file */ }
        resolve({ data, mimeType: 'image/jpeg', note: stdout.trim() });
      } catch (e) { reject(e); }
    });
  });
}
