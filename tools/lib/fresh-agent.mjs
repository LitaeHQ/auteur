// A fresh headless agent that knows nothing of Auteur but what its MCP server tells it, kept open for one message after another.
// The one runner of what is measured with agents: tools/check/check-lookups.mjs, and the trials in tools/bench.
//   const a = openAgent({ mcp, model, allowed }); const { answer, calls } = await a.say('a sentence', 3); await a.end();
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync, spawn } from 'node:child_process';

export const killTree = pid => { try { process.platform === 'win32' ? execSync(`taskkill /pid ${pid} /T /F`, { stdio: 'ignore' }) : process.kill(-pid, 'SIGKILL'); } catch { /* ended by itself */ } };

// mcp: the servers of its MCP configuration, or a function that gets the agent's own empty folder and returns them. allowed and
// denied: names of tools. builtIn: Claude Code's own tools it has ('' for none, null: all it comes with). log: a file for the raw stream; timed: each line of it is { t, msg }, t in
// milliseconds since the message was sent, and say() gives those lines too as `events`. system: a text added to its instructions.
export function openAgent({ mcp = {}, model = 'claude-opus-5-6', allowed = [], denied = [], builtIn = '', usd = 2, log = null, system = '', timed = false } = {}) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-fresh-')), config = path.join(work, 'mcp.json');
  fs.writeFileSync(config, JSON.stringify({ mcpServers: typeof mcp === 'function' ? mcp(work) : mcp }));
  if (log) fs.mkdirSync(path.dirname(log), { recursive: true });
  const out = log ? fs.createWriteStream(log) : null;
  // It must not know that it was started from inside another agent's session.
  const env = { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^CLAUDE(?!_CODE_OAUTH)/.test(k))), CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' };
  const child = spawn('claude', ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--model', model, '--max-budget-usd', String(usd), ...(system ? ['--append-system-prompt', system] : []),
    '--strict-mcp-config', '--mcp-config', config, '--setting-sources', 'project', '--no-session-persistence', ...(builtIn === null ? [] : ['--tools', builtIn]),
    ...(allowed.length ? ['--allowedTools', allowed.join(',')] : []), ...(denied.length ? ['--disallowedTools', denied.join(',')] : [])],
  { cwd: work, stdio: ['pipe', 'pipe', 'pipe'], env, windowsHide: true, detached: process.platform !== 'win32' });
  let events = [], stamped = [], t0 = Date.now(), buf = '', err = '', over = false, done = null, spent = 0;
  const finish = () => { over = true; done?.(); };
  child.on('error', e => { err += e; finish(); }); child.on('close', finish);
  child.stdin.on('error', () => {}); child.stderr.on('data', d => { err = (err + d).slice(-600); });
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', d => {
    buf += d;
    for (let i; (i = buf.indexOf('\n')) >= 0;) {
      const l = buf.slice(0, i); buf = buf.slice(i + 1);
      let msg; try { msg = JSON.parse(l); } catch { continue; }
      events.push(msg); if (timed) stamped.push({ t: Date.now() - t0, msg }); out?.write((timed ? JSON.stringify(stamped.at(-1)) : l) + '\n');
      if (msg.type === 'result') done?.();
    }
  });
  const onExit = () => killTree(child.pid); process.on('exit', onExit);
  return {
    init: null,
    // One message, and what it did with it: its last words, its tool calls with what they answered, what it cost.
    async say(sentence, minutes = 3) {
      events = []; stamped = []; t0 = Date.now(); let late = false;
      if (!over) await new Promise(r => {
        const timer = setTimeout(() => { late = true; killTree(child.pid); done(); }, minutes * 60000);
        done = () => { clearTimeout(timer); r(); };
        child.stdin.write(JSON.stringify({ type: 'user', message: { role: 'user', content: sentence } }) + '\n');
      });
      done = null;
      const end = events.findLast(e => e.type === 'result'), calls = new Map();
      for (const e of events) for (const c of Array.isArray(e.message?.content) ? e.message.content : []) {
        if (c.type === 'tool_use') calls.set(c.id, { name: c.name, input: c.input, answer: '' });
        if (c.type === 'tool_result' && calls.has(c.tool_use_id)) calls.get(c.tool_use_id).answer = Array.isArray(c.content) ? c.content.map(p => p.text ?? '').join('\n') : String(c.content ?? '');
      }
      this.init ??= events.find(e => e.subtype === 'init') ?? null;
      const usdNow = (end?.total_cost_usd ?? spent) - spent; spent += usdNow;
      return { answer: String(end?.result ?? ''), calls: [...calls.values()], usd: usdNow, ...(timed && { events: stamped, late, stderr: err.slice(-200) }), error: end && !end.is_error ? null : late ? 'time is up' : end?.subtype || 'no answer: ' + err.slice(-200) };
    },
    async end() {
      child.stdin.end();
      for (let i = 0; i < 40 && !over; i++) await new Promise(r => setTimeout(r, 100));
      if (!over) killTree(child.pid);
      process.off('exit', onExit); out?.end();
      try { fs.rmSync(work, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }); } catch { /* still held by a process that is ending: an empty temp folder is no reason to lose the answers */ }
    },
  };
}
