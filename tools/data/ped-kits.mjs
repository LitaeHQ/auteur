// Builds mcp/knowledge/data/peds-catalogue-<build>.tsv: one row per outfit of every ped kit in the game's own files,
// with the pieces it wears (kit, character, tags, parts as slot/item/pack/drawable, source). ped_traits.mjs and
// facts.mjs read it. The rows are what `openrage-cli rpf9 catalogue peds` prints, with one change: how many names it
// prints depends on the name list it has, so a kit or drawable it gives by name is written as the key of that name
// (hash_<16 digits>), which is what the game's files hold. Two files are the same when their rows are, the folder part
// of the source aside, which OpenRage gives by name or as a hash.
//
//   node tools/data/ped-kits.mjs --check           reads the game's files again and says whether the file here is the same
//   node tools/data/ped-kits.mjs                   writes the file when it is not there yet; one that differs is left alone
//   node tools/data/ped-kits.mjs --replace         writes it over the one that is there
//   --build <number>                          the build in the file's name (default: the one of data/scripts-<build>)
//
// Needs OpenRage in tools/ext/openrage/ and the game's folder (AUTEUR_GAME_DIR, see tools/vicerpf-client.mjs).
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { ROOT, GAME } from '../vicerpf-client.mjs';
import { modelKey } from '../../mcp/natives.mjs';

const HEADER = 'kit\tcharacter\ttags\tparts\tsource', DATA = path.join(ROOT, 'mcp', 'knowledge', 'data');
const args = process.argv.slice(2), has = f => args.includes(f);
const fail = why => { console.error(why); process.exit(1); };

const EXT = path.join(ROOT, 'tools', 'ext', 'openrage');
const tool = (fs.existsSync(EXT) ? fs.readdirSync(EXT) : []).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).reverse()
  .map(d => path.join(EXT, d, 'openrage-cli.exe')).find(f => fs.existsSync(f));
if (!tool) fail('OpenRage is not in tools/ext/openrage/<version>/openrage-cli.exe.');
if (!GAME) fail('Where are the game\'s own files? Set AUTEUR_GAME_DIR to the folder with its .rpf archives.');
const build = has('--build') ? args[args.indexOf('--build') + 1] : fs.readdirSync(DATA).map(f => /^scripts-(\d+)$/.exec(f)?.[1]).filter(Boolean).sort().at(-1);
if (!/^\d+$/.test(build || '')) fail('Which build? --build <number>.');

// OpenRage opens the archives with the game's own program, as vicerpf does (the same rule as in ped_traits.mjs).
const exe = fs.readdirSync(GAME).find(f => /^(game_.*master|GTA6?.*)\.exe$/i.test(f));
if (!exe) fail(`No game program in ${GAME}: OpenRage needs it to open the archives.`);

const out = path.join(DATA, `peds-catalogue-${build}.tsv`), fresh = out + '.new';
const key = v => (v === 'none' || /^hash_[0-9a-f]{16}$/i.test(v) ? v : 'hash_' + modelKey(v).toString(16).padStart(16, '0'));
const keyed = line => {
  const [kit, character, tags, parts = '', source = ''] = line.split('\t');
  const pieces = parts.split(',').map(p => { const q = p.split('/'); if (q.length === 4) q[3] = key(q[3]).replace(/[0-9a-f]{16}$/i, h => h.toUpperCase()); return q.join('/'); });
  const at = source.lastIndexOf('/');
  return [key(kit), character, tags, pieces.join(','), source.slice(0, at + 1) + key(source.slice(at + 1))].join('\t');
};
const rowsOf = f => fs.readFileSync(f, 'latin1').split('\n').slice(1).filter(Boolean).map(keyed);
const sumOf = rows => { const h = createHash('sha256'); for (const l of rows) h.update(l.replace(/\t[^\t]*\/([^\t/]*)$/, '\t$1') + '\n'); return h.digest('hex'); };
const fd = fs.openSync(fresh, 'w');
const r = spawnSync(tool, ['rpf9', 'catalogue', 'peds', path.join(GAME, 'packs.rpf'), '--exe', path.join(GAME, exe)], { stdio: ['ignore', fd, 'pipe'], encoding: 'utf8', windowsHide: true });
fs.closeSync(fd);
try {
  const head = fs.readFileSync(fresh, 'latin1').split('\n', 1)[0].trimEnd();
  if (r.status !== 0 || head !== HEADER) throw Error(`openrage-cli gave no ped catalogue (exit ${r.status}): ${(r.stderr || head).slice(-600)}`);
  const rows = rowsOf(fresh), there = fs.existsSync(out), rowsSha256 = sumOf(rows), same = there && sumOf(rowsOf(out)) === rowsSha256;
  fs.writeFileSync(fresh, [HEADER, ...rows].join('\n') + '\n', 'latin1');
  console.log(JSON.stringify({ tool: path.basename(path.dirname(tool)), outfits: rows.length, kits: new Set(rows.map(l => l.split('\t')[0])).size, rowsSha256, file: path.basename(out), there, same, said: (r.stderr || '').trim().slice(-300) }));
  if (has('--check')) process.exitCode = same ? 0 : 1;
  else if (!same && fs.existsSync(out) && !has('--replace')) { console.error('The file that is there differs and was left alone; --replace writes over it.'); process.exitCode = 1; }
  else if (!same) { fs.renameSync(fresh, out); console.log('written'); }
} catch (e) { console.error(e.message); process.exitCode = 1;
} finally { fs.rmSync(fresh, { force: true }); }
