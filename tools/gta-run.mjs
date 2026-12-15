// Runs a GTA-language script from a terminal: node tools/gta-run.mjs "<code>"   (or a file path ending in .js)
import fs from 'node:fs';
import { LanguageHost } from '../mcp/lang/host.mjs';
const arg = process.argv[2] || '';
const code = /\.js$/.test(arg) && fs.existsSync(arg) ? fs.readFileSync(arg, 'utf8') : arg;
const host = new LanguageHost();
const r = await host.run(code, { timeoutMs: Number(process.argv[3] || 60) * 1000 }).catch(e => ({ ok: false, error: e.message, logs: [], said: [], images: [] }));
for (const l of r.logs || []) console.log('log |', l);
if (r.ok) console.log('=>', JSON.stringify(r.value, null, 1).slice(0, 6000)); else console.log('ERROR:', r.error);
if (r.said && r.said.length) console.log('said |', r.said.join('\n     | '));
if (r.images && r.images.length) { r.images.forEach((im, i) => fs.writeFileSync(`auteur-shot-${i}.jpg`, Buffer.from(im.data, 'base64'))); console.log(`[${r.images.length} picture(s) saved]`); }
console.log(`(${r.ms} ms, ${r.calls} game calls)`);
process.exit(0);
