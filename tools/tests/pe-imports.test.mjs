// The release may only need what a clean Windows has. The reader is tried on made-up files (one of them needs the Visual
// C++ runtime, one a debug library that is loaded late), then on Windows' own, then on the programs built here.
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { peImports, missingOnCleanWindows } from '../data/pe-imports.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
// The smallest x64 library with one section, at address 0x1000 and file offset 0x200, that holds both import tables.
function library(names, late = [], machine = 0x8664) {
  const b = Buffer.alloc(0x800), pe = 0x40, opt = pe + 24, at = rva => rva - 0x1000 + 0x200;
  b.write('MZ'); b.writeUInt32LE(pe, 0x3c); b.write('PE\0\0', pe, 'latin1');
  b.writeUInt16LE(machine, pe + 4); b.writeUInt16LE(1, pe + 6); b.writeUInt16LE(240, pe + 20);
  b.writeUInt16LE(0x20b, opt); b.writeUInt32LE(16, opt + 108);
  const sec = opt + 240; b.write('.rdata', sec); b.writeUInt32LE(0x600, sec + 8); b.writeUInt32LE(0x1000, sec + 12); b.writeUInt32LE(0x600, sec + 16); b.writeUInt32LE(0x200, sec + 20);
  let text = 0x1300;
  for (const [list, dir, rva, size, nameAt] of [[names, 1, 0x1000, 20, 12], [late, 13, 0x1180, 32, 4]]) {
    if (!list.length) continue;
    b.writeUInt32LE(rva, opt + 112 + 8 * dir);
    list.forEach((n, i) => { b.writeUInt32LE(text, at(rva) + i * size + nameAt); b.write(n + '\0', at(text), 'latin1'); text += n.length + 1; });
  }
  return b;
}
test('import tables are read, and what a clean Windows lacks is named', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-pe-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = (n, b) => { const f = path.join(dir, n); fs.writeFileSync(f, b); return f; };
  const good = file('good.asi', library(['ViceHook.dll', 'KERNEL32.dll', 'api-ms-win-core-winrt-l1-1-0.dll', 'MFPlat.DLL']));
  assert.deepEqual(peImports(good).map(i => i.dll), ['ViceHook.dll', 'KERNEL32.dll', 'api-ms-win-core-winrt-l1-1-0.dll', 'MFPlat.DLL']);
  assert.deepEqual(missingOnCleanWindows(good), []);
  assert.deepEqual(missingOnCleanWindows(file('bad.asi', library(['KERNEL32.dll', 'VCRUNTIME140.dll', 'MSVCP140.dll'], ['ucrtbased.dll']))), ['VCRUNTIME140.dll', 'MSVCP140.dll', 'ucrtbased.dll']);
  assert.throws(() => peImports(file('x86.dll', library(['KERNEL32.dll'], [], 0x14c))), /not a 64-bit/);
  assert.throws(() => peImports(file('text.dll', 'hello')), /not a program/);
});
test("a program of Windows itself is read", { skip: process.platform !== 'win32' }, () => {
  assert.ok(peImports(path.join(process.env.SystemRoot, 'System32', 'PING.EXE')).length > 2);
});
for (const f of ['addon/build/Auteur.asi', 'capture/build/auteur-capture.exe']) {
  const file = path.join(ROOT, f);
  test(`${path.basename(f)} needs nothing a clean Windows lacks`, { skip: !fs.existsSync(file) && 'not built here' }, () => assert.deepEqual(missingOnCleanWindows(file), []));
}
