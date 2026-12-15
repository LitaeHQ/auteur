// Calls Auteur MCP tools from a terminal, the way an agent does: node tools/mcp-call.mjs [--init] <tool> '<json arguments>' ...
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const srv = spawn(process.execPath, [fileURLToPath(new URL('../mcp/server.mjs', import.meta.url))], { windowsHide: true, cwd: fileURLToPath(new URL('../',import.meta.url)), stdio: ['pipe', 'pipe', 'inherit'] });
let buf = '', id = 0; const waiting = new Map();
srv.stdout.on('data', d => { buf += d; for (let i; (i = buf.indexOf('\n')) >= 0;) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); waiting.get(m.id)?.(m); waiting.delete(m.id); } });
export const rpc = (method, params) => new Promise(res => { const n = ++id; waiting.set(n, res); srv.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: n, method, params }) + '\n'); });
const init = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '0' } });
srv.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
export const cancel = requestId => srv.stdin.write(JSON.stringify({jsonrpc:'2.0',method:'notifications/cancelled',params:{requestId}})+'\n');
export const call = async (name,args) => (await rpc('tools/call',{name,arguments:args})).result;
export const close = () => srv.stdin.end();
if (import.meta.main) {
if (process.argv[2] === '--init') { console.log(JSON.stringify(init.result).slice(0, 400)); const t = await rpc('tools/list', {}); console.log(t.result.tools.map(x => x.name).join(', ')); }
for (let i = process.argv[2] === '--init' ? 3 : 2; i < process.argv.length; i += 2) {
  const t0 = Date.now();
  const r = await rpc('tools/call', { name: process.argv[i], arguments: JSON.parse(process.argv[i + 1] || '{}') });
  console.log(`\n### ${process.argv[i]} ${process.argv[i + 1] || ''}  (${Date.now() - t0} ms)${r.result?.isError ? '  [isError]' : ''}`);
  for (const c of r.result?.content || [{ type: 'text', text: JSON.stringify(r.error) }]) {
    if (c.type === 'image') { fs.writeFileSync('auteur-shot.jpg', Buffer.from(c.data, 'base64')); console.log(`[image ${c.mimeType}, ${Math.round(c.data.length * 0.75 / 1024)} KB -> auteur-shot.jpg]`); }
    else console.log(c.text);
  }
}
close();
}
