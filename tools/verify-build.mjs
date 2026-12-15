// Build, signature, and native override verification for Auteur.
// Verifies:
//  1. Every native ID in addon/src/engine/builds/b1794606036.h exists in upstream/vicehook/data/natives-1794606036.json.
//  2. Every entry in SIGNATURE_OVERRIDES (mcp/natives.mjs) matches natives-1794606036.json parameter count.
//  3. addon/build/Auteur.asi exists and PE headers are valid x64 DLL.
//  4. Signature byte arrays in b1794606036.h are present and non-empty.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SIGNATURE_OVERRIDES } from '../mcp/natives.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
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
const asiPath = path.join(root, 'addon', 'build', 'Auteur.asi');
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

// 4. Verify signature byte structs in b1794606036.h are present and non-empty
const sigs = [...bHeader.matchAll(/constexpr\s+Sig\s+(k\w+Sig)\s*=\s*\{([^;]+)\};/g)];
check('build 1794606036 byte signatures', sigs.length >= 14, `${sigs.length} verified instruction byte signatures`);

console.log(`\nverify-build: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
