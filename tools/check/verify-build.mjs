// Build, signature, and native override verification for Auteur.
// Verifies:
//  1. Every native ID in addon/src/engine/builds/b1794606036.h exists in upstream/vicehook/data/natives-1794606036.json.
//  2. Every entry in SIGNATURE_OVERRIDES (mcp/natives.mjs) matches natives-1794606036.json parameter count.
//  3. addon/build/Auteur.asi exists and PE headers are valid x64 DLL.
//  4. Signature byte arrays in b1794606036.h are present and non-empty.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SIGNATURE_OVERRIDES } from '../../mcp/natives.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
let pass = 0, fail = 0;
function check(label, ok, detail = '') {
  ok ? pass++ : fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? ' — ' + detail : ''}`);
}

const rawDb = JSON.parse(fs.readFileSync(path.join(root, 'upstream', 'vicehook', 'data', 'natives-1794606036.json'), 'utf8'));
const natives = rawDb.natives || {};
const byId = new Map();
for (const [name, rec] of Object.entries(natives)) byId.set(String(rec.id).toLowerCase(), { name, ...rec });
check('load natives-1794606036.json', Object.keys(natives).length > 6000, `${Object.keys(natives).length} natives`);

// 1. Verify all 64-bit native IDs in b1794606036.h exist in natives-1794606036.json
const bHeader = fs.readFileSync(path.join(root, 'addon', 'src', 'engine', 'builds', 'b1794606036.h'), 'utf8');
const natSection = bHeader.split('namespace nat {')[1]?.split('}  // namespace nat')[0] || '';
const ids = [...natSection.matchAll(/constexpr\s+uint64_t\s+(\w+)\s*=\s*(0x[0-9A-Fa-f]+)ull;/g)];
const missingIds = [];
for (const [, cname, hexId] of ids) {
  if (!byId.has(hexId.toLowerCase())) missingIds.push(`${cname}=${hexId}`);
}
check(`b1794606036.h native IDs (${ids.length})`, missingIds.length === 0, missingIds.length ? `missing: ${missingIds.join(', ')}` : 'all present in natives-1794606036.json');

// 1b. Native ids a module declares in its own file: `constexpr uint64_t kNatX = 0x...ull;  // NATIVE_NAME`.
// The id must exist in this build, and a name in the comment must be that id's name in the database (where the
// database has one), so an id cannot drift from what the code says it is.
const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(path.join(dir, e.name)) : /\.(cpp|h)$/.test(e.name) ? [path.join(dir, e.name)] : []));
const local = [], localIssues = [];
for (const file of walk(path.join(root, 'addon', 'src'))) {
  if (/builds[\\/]/.test(file)) continue;
  for (const m of fs.readFileSync(file, 'utf8').matchAll(/constexpr\s+uint64_t\s+(kNat\w+)\s*=\s*(0x[0-9A-Fa-f]+)ull;[ \t]*(?:\/\/[ \t]*(\w+))?/g)) {
    local.push(m[1]);
    const rec = byId.get(m[2].toLowerCase());
    if (!rec) localIssues.push(`${path.basename(file)} ${m[1]}=${m[2]}: not in the database`);
    // The database names a native it has no name for "_0x<id>": there the comment's name is the only one there is.
    else if (m[3] && !/^_0x/i.test(rec.name) && m[3] !== rec.name) localIssues.push(`${path.basename(file)} ${m[1]}: comment says ${m[3]}, the id is ${rec.name}`);
  }
}
check(`native IDs declared in modules (${local.length})`, localIssues.length === 0, localIssues.slice(0, 8).join('; ') || 'each id matches the name beside it');

// 2. Verify SIGNATURE_OVERRIDES names and parameter counts
const overrideIssues = [];
for (const [name, ov] of Object.entries(SIGNATURE_OVERRIDES)) {
  const rec = natives[name];
  if (!rec) { overrideIssues.push(`${name}: not found`); continue; }
  const params = rec.params || [];
  if (ov.names.length !== params.length) {
    overrideIssues.push(`${name}: override names=${ov.names.length} vs db params=${params.length}`);
  }
}
check(`SIGNATURE_OVERRIDES parameter audit (${Object.keys(SIGNATURE_OVERRIDES).length})`, overrideIssues.length === 0, overrideIssues.join('; ') || 'all parameter counts match');

// 3. Verify Auteur.asi PE header
const asiPath = path.join(root, 'addon', process.env.AUTEUR_SLOT ? 'build-' + process.env.AUTEUR_SLOT : 'build', 'Auteur.asi');
if (fs.existsSync(asiPath)) {
  const buf = fs.readFileSync(asiPath);
  const mz = buf.toString('ascii', 0, 2) === 'MZ';
  const peOff = buf.readUInt32LE(0x3c);
  const pe = buf.toString('ascii', peOff, peOff + 4) === 'PE\0\0';
  const machine = buf.readUInt16LE(peOff + 4);
  check('Auteur.asi x64 PE artifact', mz && pe && machine === 0x8664, `${(buf.length / 1024).toFixed(1)} KiB, machine=0x${machine.toString(16)}`);
} else {
  check('Auteur.asi x64 PE artifact', false, 'addon/build/Auteur.asi missing — run addon\\build.bat');
}

// 4. Every address and field the addon names (builds/needs.h) stands in the description of this build, with the code's bytes.
const { readNeeds, readBuild, lacks, FOLDER } = await import('../port/builds.mjs');
const needs = readNeeds(), described = readBuild(path.join(FOLDER, 'where_1794606036.h'));
const without = needs.features.filter(f => lacks(f, described).length).map(f => f.id), bare = needs.addresses.filter(a => a.kind !== 'data' && !described.at.get(a.id)?.bytes).map(a => a.id);
check(`build 1794606036 description (${described.at.size} addresses, ${described.fields.size} fields)`, !without.length && !bare.length, without.concat(bare).join(', ') || 'complete, each routine with its bytes');

console.log(`\nverify-build: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
