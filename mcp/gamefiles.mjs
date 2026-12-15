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
