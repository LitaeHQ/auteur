// Auteur MCP - what is read straight from the game's folder: the mod log, the addon's journal, and pictures of the
// game window. `h` is the bridge's hello (h.mods_dir, h.pid).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { modelKey, hex } from './natives.mjs';
import { closedText, crashLogs, gameDirs, localSettings } from './setup.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

export function logPath(h) { return path.join(h.mods_dir, 'ViceHook.log'); }
// The mods folder of the configured game (auteur.local.json, else the saved setup), for when no game has answered yet in this session.
export function configuredModsDir() {
  for (const gameDir of gameDirs()) for (const sub of ['mods', path.join('runtime', 'mods')]) {
    const dir = path.join(gameDir, sub);
    if (fs.existsSync(path.join(dir, 'ViceHook.dll'))) return { mods_dir: dir };
  }
  return null;
}
// ViceHook 0.32 and newer leave a plugin out of the next start after its code ended the game or kept faulting. Its list has a
// line for each: file|size and write time|kind|time|where. Another Auteur.asi than the one that crashed gets a new chance.
// null: it is not on the list. h needs mods_dir.
export function setAside(h) {
  try {
    const line = fs.readFileSync(path.join(h.mods_dir, 'ViceHook-setaside.txt'), 'utf8').split(/\r?\n/).map(l => l.split('|')).find(l => /^auteur\.asi$/i.test(l[0]));
    if (!line) return null;
    const now = fs.statSync(path.join(h.mods_dir, line[0]), { bigint: true }), written = now.mtimeNs / 100n + 116444736000000000n, word = v => v.toString(16).toUpperCase().padStart(8, '0');
    if (line[1] !== '-' && line[1] !== `${now.size.toString(16).toUpperCase()}-${word(written >> 32n)}${word(written & 0xffffffffn)}`) return null;
    return { kind: line[2], time: line[3] || '', where: line[4] || '' };
  } catch { return null; }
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
  return r ? (r.title ? `${r.title} (${r.model})` : r.model) : propNames().get(String(key)) || null;
}

// The names of everything else that has a model: props, buildings, map pieces (some 99,000). A key is a hash of the
// name, so they are hashed once and kept beside the knowledge base (hashing takes a second, reading them back 30 ms).
let props = null;
function propNames() {
  if (props) return props;
  props = new Map();
  const at = f => path.join(HERE, 'knowledge', 'data', f), sources = ['facts-models.json', 'instances.json'].map(at).filter(f => fs.existsSync(f));
  if (!sources.length) return props;
  const file = at('model-names.tsv'), newest = Math.max(...sources.map(f => fs.statSync(f).mtimeMs));
  try {
    if (fs.existsSync(file) && fs.statSync(file).mtimeMs > newest) {
      for (const l of fs.readFileSync(file, 'utf8').split('\n')) { const i = l.indexOf('\t'); if (i > 0) props.set(l.slice(0, i), l.slice(i + 1)); }
      return props;
    }
    for (const f of sources) {
      const j = JSON.parse(fs.readFileSync(f, 'utf8'));
      for (const n of f.endsWith('instances.json') ? (j.models || []).map(m => m[0]) : (j.records || j || []).map(r => r.model || r.id)) {
        if (typeof n !== 'string' || /^0x|^hash_/i.test(n)) continue;
        const key = hex(modelKey(n));
        if (!props.has(key)) props.set(key, n);
      }
    }
    const tmp = file + '.' + process.pid;
    fs.writeFileSync(tmp, [...props].map(([k, n]) => k + '\t' + n).join('\n'));
    fs.renameSync(tmp, file);
  } catch { /* names are a help, never a reason to fail */ }
  return props;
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

// The runtime's own crash log, where there is one. Tequila, and Vodka before it, write blocks of
//   unix time <seconds>, process <pid>
//   larp: unhandled exception 0xc0000005 at <module>+0x<rva> (read 0x8: nothing mapped there)
// AUTEUR_CRASH_LOG names another file; auteur.local.json may hold "crashLog", and so may a saved setup (setup.save).
// The folders named below are the older way, for a setup that does not say.
function crashLogFiles() {
  const out = [];
  if (process.env.AUTEUR_CRASH_LOG) out.push(process.env.AUTEUR_CRASH_LOG);
  if (localSettings().crashLog) out.push(localSettings().crashLog);
  out.push(...crashLogs());
  // The test games of tools/game.ps1 keep theirs in their lanes.
  const lanes = path.join(HERE, '..', '.local', 'lanes');
  let own = [];
  try { own = fs.readdirSync(lanes).map(n => path.join(lanes, n, 'data')); } catch { /* no lanes here */ }
  for (const base of [...own, ...['app.tequila.launcher', 'app.skuza.vodka'].map(n => process.env.APPDATA && path.join(process.env.APPDATA, n, 'data')), process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'larp', 'data')]) {
    if (!base) continue;
    try { for (const title of fs.readdirSync(base)) out.push(path.join(base, title, 'crashes.log')); } catch { /* not this launcher */ }
  }
  const seen = new Set();
  return out.filter(f => { const key = path.resolve(f).toLowerCase(); return !seen.has(key) && seen.add(key); }).filter(f => { try { return fs.statSync(f).isFile(); } catch { return false; } });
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

// What the addon wrote when the game stood still (addon/src/engine/stall.cpp), or null.
function stoodStill(h) {
  try {
    const file = path.join(h.mods_dir, 'Auteur.stall.txt'), m = /^(\d+-\d+-\d+ \d+:\d+:\d+) process (\d+): no frame of ours for ([\d.]+) s/.exec(fs.readFileSync(file, 'utf8').slice(0, 300));
    return m && { file, atMs: Date.parse(m[1].replace(' ', 'T')), pid: Number(m[2]), forS: Math.round(Number(m[3])) };
  } catch { return null; }
}

// What is known of game processes that are gone: the requests the journal shows unanswered, the operations the
// marker had in flight, and the launcher's crash entry for that process when there is one. Newest last.
// h needs mods_dir (a hello, or what the bridge kept of the last game that answered).
// Two games can run from one folder and then share the journal and the marker: a process that still runs, or that wrote
// on after a note called it ended, has not ended, whatever it left open at this moment.
const runs = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
export function deadProcesses(h, { exceptPid, isRunning = runs } = {}) {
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
  for (const e of endedInFlight(h)) { const p = of(e.pid); if (!(p.lastAt > e.at)) p.inFlight = e.ops; }
  // "started process N addon built <stamp>": which build of the addon each process ran (older journals have none).
  for (const l of lines) {
    const m = l.mark === '#' && /^started process (\d+) addon built (\S+)/.exec(l.text);
    if (m && procs.has(Number(m[1]))) procs.get(Number(m[1])).built = m[2];
  }
  const crashed = crashes(), still = stoodStill(h);
  const out = [];
  for (const p of procs.values()) {
    if (p.pid === exceptPid) continue;
    const crash = crashed.filter(c => c.pid === p.pid).pop() || null;
    // Windows gives numbers out again: a crash logged after the last thing this process wrote means it is gone all the same.
    if (!(crash && crash.atMs + 1000 >= Date.parse(p.lastAt.replace(' ', 'T'))) && isRunning(p.pid)) continue;
    // The game ends itself when its main loop stands still for 30 s, and its log then shows only the thread that did that.
    if (crash && still?.pid === p.pid && still.atMs <= crash.atMs + 1000 && crash.atMs - still.atMs < 60000) crash.what += `; it had stood still for ${still.forS} s before that, and the game ends itself then (${still.file} has what each of its threads did)`;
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

// The running game when nothing has answered yet (still loading, at a menu, or stuck): the process the marker names,
// else the one started from the configured game folder. A title's launcher is not the game. null when there is none,
// undefined when Windows did not say in time.
export function runningGame() {
  const where = configuredModsDir();
  if (!where) return null;
  const marked = markedProcess(where);
  const dir = path.basename(where.mods_dir).toLowerCase() === 'mods' ? path.dirname(where.mods_dir) : where.mods_dir;
  let names = [];
  // mods, or runtime\mods: the program is beside it, or beside runtime. Never the folder above, which holds other games.
  const dirs = path.basename(dir).toLowerCase() === 'runtime' ? [dir, path.dirname(dir)] : [dir];
  try { names = dirs.flatMap(d => fs.readdirSync(d)).filter(f => /\.exe$/i.test(f) && !/launcher|setup|install|unins/i.test(f)).map(f => f.toLowerCase()); } catch { return marked; }
  try {
    // (Not tasklist: on a busy computer its full list was seen to take over 20 seconds, this one three.)
    const rows = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "Get-Process | ForEach-Object { $_.ProcessName + '.exe,' + $_.Id }"], { encoding: 'utf8', timeout: 60000, windowsHide: true, maxBuffer: 8 << 20 })
      .split(/\r?\n/).map(l => /^(.+),(\d+)$/.exec(l)).filter(m => m && names.includes(m[1].toLowerCase()));
    const pids = rows.map(m => Number(m[2]));
    return pids.includes(marked) ? marked : pids[0] || null;
  } catch { return marked || undefined; }
}

// What an agent is shown when there is no game to talk to: the reason, then how this user starts it (setup.mjs). `running`
// is a process of the saved game folder, when one was found: a game that is still starting has no pipe yet, and an agent
// that is told "not running" then would start a second one.
export function closedReason(e, { mods = null, running }) {
  if (!e.first) return e.message;
  if (running) return `Can't reach the game, but process ${running} from the saved game folder is running and no Auteur answers. It may still be starting, be only a launcher or a test game, or have been started without Auteur.asi${mods && !fs.existsSync(path.join(mods, 'Auteur.asi')) ? ` (it is not in ${mods}: tools\\sync.ps1 installs it)` : ''}. Look at it and ask status again before you start anything: do not start the game twice.`;
  if (running === undefined) return "Can't reach the game: no Auteur answers, and Windows did not say in time whether the game runs. Look yourself before you start it: do not start the game twice.";
  if (mods && fs.existsSync(path.join(mods, 'Auteur.asi'))) return "Can't reach the game (the game is not running).";
  if (mods) return `Can't reach the game (the game is not running, and Auteur.asi is not in ${mods}: tools\\sync.ps1 installs it).`;
  return e.message;
}
let lookedFor = { pid: null, at: 0 };
export function closedNow(e) {
  const mods = configuredModsDir()?.mods_dir || null;
  // Asking Windows for its processes takes half a second, and seconds on a busy computer. A pipe of its own (simulator, test game) is another game than this one.
  const ask = e.first && mods && !process.env.AUTEUR_PIPE && process.env.AUTEUR_OFFLINE !== '1';
  if (ask && Date.now() - lookedFor.at > 5000) lookedFor = { pid: runningGame(), at: Date.now() };
  const running = ask ? lookedFor.pid : null;
  return { why: closedReason(e, { mods, running }), how: closedText(Date.now(), running !== null) };
}
// Any error of a tool as text, with the above when there is no game.
export function explain(e) {
  if (!e?.closed) return (e && e.message) || String(e);
  const { why, how } = closedNow(e);
  return `${why}\n${how}`;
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
  // The headless simulator exercises attachment transport with a labelled, one-pixel RGB fixture.
  if (h.simulator) return { mimeType: 'image/png', note: 'Simulator fixture', data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNomLAAAANEAbF61zYUAAAAAElFTkSuQmCC' };
  if (!h.pid) return Promise.reject(new Error('the game is not running, so there is no window to picture'));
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
