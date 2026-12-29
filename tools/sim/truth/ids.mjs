// The ids of natives that the simulator's files name and ViceHook's database has no name for, from the local natives
// database (mcp/knowledge/data/natives.json) into ids.json, which is kept with the source so that a build needs no local data.
//   node tools/sim/truth/ids.mjs
import fs from 'node:fs';
import path from 'node:path';

const here = import.meta.dirname, root = path.join(here, '..', '..', '..'), data = path.join(root, 'upstream', 'vicehook', 'data'), file = path.join(here, 'ids.json');
const db = JSON.parse(fs.readFileSync(path.join(data, fs.readdirSync(data).find(f => /^natives-\d+\.json$/.test(f))), 'utf8')).natives;
const local = JSON.parse(fs.readFileSync(path.join(root, 'mcp/knowledge/data/natives.json'), 'utf8')).natives, byName = new Map();
for (const [id, n] of Object.entries(local)) for (const name of [n.n, ...(n.a ?? [])]) if (!byName.has(name)) byName.set(name, id);
const used = new Set(fs.readdirSync(here).filter(f => f.endsWith('.inc')).flatMap(f => [...fs.readFileSync(path.join(here, f), 'utf8').matchAll(/\bSIM_NATIVE\((\w+)\)/g)].map(m => m[1])));
const known = new Set(Object.values(db).map(n => BigInt(n.id))), out = {}, none = [];
for (const name of [...used].sort()) if (!db[name]) { const id = byName.get(name); if (id && known.has(BigInt(id))) out[name] = id; else none.push(name); }
fs.writeFileSync(file, JSON.stringify(out, null, 1) + '\n');
console.log(`${Object.keys(out).length} ids written${none.length ? `; not known: ${none.join(', ')}` : ''}`);
process.exitCode = none.length ? 1 : 0;
