// A simulator of its own for a test of what stays in the game (mcp/resident/), and MCP servers as separate programs beside it.
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

const root = path.join(import.meta.dirname, '../..'), base = path.join(root, 'build/sim'), parts = ['auteur-sim.exe', 'ViceHook.dll', 'Auteur.asi'];
export const built = process.platform === 'win32' && parts.every(f => fs.existsSync(path.join(base, f)));

export async function game(name, env = {}) {
  const slot = process.env.AUTEUR_SLOT = `stays-${name}-${process.pid}`, dir = path.join(root, 'build', 'sim-' + slot);
  fs.mkdirSync(dir, { recursive: true });
  for (const f of parts) fs.copyFileSync(path.join(base, f), path.join(dir, f));
  Object.assign(process.env, env);
  const { startSim } = await import('../sim/session.mjs');
  return { dir, start: () => startSim(), clean() { try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }); } catch { /* left for the next clean-up */ } } };
}

// An agent's MCP server, spoken to as a client does.
export async function agent(name) {
  const p = spawn(process.execPath, [path.join(root, 'mcp/server.mjs')], { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true, env: { ...process.env, AUTEUR_AGENT: undefined } });
  const waiting = new Map(); let buf = '', n = 0;
  p.stdout.setEncoding('utf8');
  p.stdout.on('data', d => { buf += d; for (let i; (i = buf.indexOf('\n')) >= 0;) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); waiting.get(m.id)?.(m); waiting.delete(m.id); } });
  const rpc = (method, params) => new Promise((resolve, reject) => { const id = ++n; waiting.set(id, resolve); p.once('exit', () => reject(Error('the server ended'))); p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); });
  p.setMaxListeners(0);
  await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name, version: '1' } });
  const tool = async (tool, args = {}) => { const r = (await rpc('tools/call', { name: tool, arguments: args })).result; return { ok: !r.isError, text: r.content.map(c => c.text ?? '').join('\n') }; };
  return {
    tool, run: async (code, more) => { const r = await tool('run', { code, ...more }); if (!r.ok) throw Error(r.text); return r.text; },
    // As a client ends its server that does not go by itself: the whole tree of programs below it.
    kill: () => p.exitCode !== null || p.signalCode !== null ? Promise.resolve() : new Promise(done => { p.once('exit', done); spawnSync('taskkill', ['/PID', String(p.pid), '/T', '/F'], { windowsHide: true }); }),
  };
}
export const alive = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
export async function until(what, f, ms = 20000) { for (const end = Date.now() + ms; ; await new Promise(r => setTimeout(r, 100))) { const v = await f(); if (v) return v; if (Date.now() > end) throw Error(`not within ${ms / 1000} s: ${what}`); } }
