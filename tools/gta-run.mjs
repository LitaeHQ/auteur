// Runs a GTA-language script from a terminal: node tools/gta-run.mjs "<code>"   (or a file path ending in .js)
import fs from 'node:fs';
import { imageWriter } from './save-image.mjs';
import { LanguageHost } from '../mcp/lang/host.mjs';
const arg = process.argv[2] || '';
const code = /\.js$/.test(arg) && fs.existsSync(arg) ? fs.readFileSync(arg, 'utf8') : arg;
const host = new LanguageHost();
const r = await host.run(code, { timeoutMs: Number(process.argv[3] || 60) * 1000 }).catch(e => ({ ok: false, error: e.message, logs: [], said: [], images: [] }));
for (const l of r.logs || []) console.log('log |', l);
if (r.ok) console.log('=>', String(JSON.stringify(r.value, null, 1)).slice(0, 6000)); else console.log('ERROR:', r.error);
if (r.left && r.left.length) console.log('still in the world, made by this script:', r.left.join('; '));
if (r.said && r.said.length) console.log('said |', r.said.join('\n     | '));
const save = imageWriter();
for (const image of r.images || []) console.log(save(image));
console.log(`(${r.ms} ms, ${r.calls} game calls)`);
process.exit(0);
