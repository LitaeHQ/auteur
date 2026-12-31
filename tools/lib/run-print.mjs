// Prints what a script of the language answered, the same for the game (tools/gta-run.mjs) and the simulator (tools/sim-run.mjs).
import fs from 'node:fs';
import path from 'node:path';
import { imageWriter } from '../save-image.mjs';
import { readScript } from '../../mcp/lang/data_files.mjs';

// The arguments both programs take: "<code>" or a .js file, seconds, --out <file>.
export function runArguments(args) {
  args = [...args];
  const at = args.indexOf('--out'), out = at < 0 ? null : args.splice(at, 2)[1];
  if (at >= 0 && !out) { console.error('--out needs a file name'); process.exit(2); }
  const arg = args[0] || '';
  let script = { code: arg };
  if (/\.m?js$/.test(arg) && fs.existsSync(arg)) try { script = readScript(path.resolve(arg)); } catch (e) { console.error(e.message); process.exit(2); }
  return { ...script, seconds: Number(args[1] || 60), out };
}

export async function printRun(r, { out = null, how = 'gta-run' } = {}) {
  for (const l of r.logs || []) console.log('log |', l);
  const text = String(JSON.stringify(r.value, null, 1));
  if (r.ok && out) fs.writeFileSync(out, text);
  if (r.ok && text.length > 6000) {
    const { cut, saveWhole } = await import('../../mcp/cut.mjs');
    console.log('=>', cut(text, 6000, { how, save: whole => out ?? saveWhole(whole) }));
  } else if (r.ok) console.log('=>', text + (out ? `\n(written to ${out})` : '')); else console.log('ERROR:', r.error);
  if (r.left && r.left.length) console.log('still in the world, made by this script:', r.left.join('; '));
  if (r.said && r.said.length) console.log('said |', r.said.join('\n     | '));
  const save = imageWriter();
  for (const image of r.images || []) console.log(save(image));
  console.log(`(${r.ms} ms, ${r.calls} game calls)`);
}
