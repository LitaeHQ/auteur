// A client for `vicerpf mcp <game>`: one vicerpf process kept open, so the game's keys and the name list are read
// once and each conversion after that costs only the entry itself (a separate `vicerpf convert` per entry spends
// about 1.5 s starting). Read-only: the server is started without --out, so it offers no tool that writes.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const ROOT = path.resolve(import.meta.dirname, '..');
// The newest of the versions unpacked in tools/ext/vicerpf/ (vicerpf-v<version>-windows-x64, as its releases are named).
const EXT = path.join(ROOT, 'tools', 'ext', 'vicerpf');
const versionOf = d => (/^vicerpf-v(\d+)\.(\d+)\.(\d+)-/.exec(d) || []).slice(1).map(Number);
const newest = (fs.existsSync(EXT) ? fs.readdirSync(EXT) : []).filter(d => versionOf(d).length === 3 && fs.existsSync(path.join(EXT, d, 'vicerpf.exe')))
  .sort((a, b) => { const x = versionOf(a), y = versionOf(b); return y[0] - x[0] || y[1] - x[1] || y[2] - x[2]; })[0];
export const VICERPF = path.join(EXT, newest || 'vicerpf-v0.9.8-windows-x64', 'vicerpf.exe');
export const VICERPF_VERSION = newest ? versionOf(newest) : null;
// The folder with the game's own files (its .rpf archives): AUTEUR_GAME_DIR, or "gameFiles" in auteur.local.json.
// Else the one Tequila's launcher starts, or Vodka's before it. No other default: it differs per machine (and from "gameDir" there, which is where the mods folder is).
function gameFilesDir() {
  if (process.env.AUTEUR_GAME_DIR) return process.env.AUTEUR_GAME_DIR;
  try { const local = JSON.parse(fs.readFileSync(path.join(ROOT, 'auteur.local.json'), 'utf8')); if (local.gameFiles) return local.gameFiles; } catch { /* no local file */ }
  // The launcher keeps the folder it starts the game from. Only read.
  for (const app of ['app.tequila.launcher', 'app.skuza.vodka']) try { const dir = JSON.parse(fs.readFileSync(path.join(process.env.APPDATA, app, 'launcher-config.json'), 'utf8')).paths?.gameDir; if (dir && fs.existsSync(path.join(dir, 'levels.rpf'))) return dir; } catch { /* no such launcher */ }
  return null;
}
export const GAME = gameFilesDir();

export function openVicerpf({ game = GAME, out } = {}) {
  if (!game) throw new Error('Where are the game\'s own files? Set AUTEUR_GAME_DIR to the folder with its .rpf archives, or put "gameFiles": "<that folder>" in auteur.local.json.');
  const proc = spawn(VICERPF, ['mcp', game, ...(out ? ['--out', out] : [])], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  const waiting = new Map();
  let next = 1, buf = '', stderr = '';
  proc.stderr.on('data', d => { stderr = (stderr + d).slice(-4000); });
  proc.stdout.on('data', d => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      let msg;
      try { msg = JSON.parse(line); } catch { continue; }
      const w = waiting.get(msg.id);
      if (!w) continue;
      waiting.delete(msg.id);
      msg.error ? w.reject(Error(msg.error.message || JSON.stringify(msg.error))) : w.resolve(msg.result);
    }
  });
  proc.on('exit', code => { for (const w of waiting.values()) w.reject(Error(`vicerpf mcp ended (${code}): ${stderr.trim().slice(-500)}`)); waiting.clear(); });
  const rpc = (method, params) => new Promise((resolve, reject) => {
    const id = next++;
    waiting.set(id, { resolve, reject });
    proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });
  const ready = rpc('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'auteur-extract', version: '1' } })
    .then(r => { proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n'); return r; });
  // A tool's text answer; a tool that reports an error throws it.
  async function call(name, args) {
    await ready;
    const r = await rpc('tools/call', { name, arguments: args });
    const text = (r.content || []).filter(c => c.type === 'text').map(c => c.text).join('\n');
    if (r.isError) throw Error(text.slice(0, 500));
    return text;
  }
  proc.stdin.on('error', () => {});  // a process that already ended: its exit handler has rejected what was waiting
  return { call, tools: async () => { await ready; return (await rpc('tools/list', {})).tools; }, close: () => ready.finally(() => proc.stdin.end()), proc };
}
