// What a program or library needs before Windows will load it: its import tables, read from the file.
//   node tools/data/pe-imports.mjs addon/build/Auteur.asi capture/build/auteur-capture.exe
// ends with 1 when one of them needs something a clean Windows does not have (the Visual C++ runtime, a debug library).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Parts of every Windows 10 and 11 (the universal C runtime, api-ms-win-crt, is one since 10), and ViceHook, which loads the addon. A name that is not here is refused until
// somebody has looked at it: "it is on my machine" is what makes a release fail on the next one.
const WINDOWS = new Set(['kernel32', 'user32', 'gdi32', 'advapi32', 'shell32', 'ole32', 'oleaut32', 'combase', 'ws2_32', 'bcrypt', 'shlwapi', 'shcore',
  'version', 'winmm', 'dbghelp', 'psapi', 'd3d11', 'd3d12', 'd2d1', 'dwrite', 'dxgi', 'dwmapi', 'propsys', 'windowscodecs', 'mmdevapi', 'avrt', 'vicehook'].map(n => n + '.dll'));
// Windows too, but not its N editions, until the Media Feature Pack is added.
const MEDIA = new Set(['mf.dll', 'mfplat.dll', 'mfreadwrite.dll']);

export function peImports(file) {
  const b = fs.readFileSync(file);
  if (b.length < 0x40 || b.toString('latin1', 0, 2) !== 'MZ') throw new Error(`${file} is not a program or library`);
  const pe = b.readUInt32LE(0x3c);
  if (b.toString('latin1', pe, pe + 4) !== 'PE\0\0') throw new Error(`${file} is not a program or library`);
  const machine = b.readUInt16LE(pe + 4), sections = b.readUInt16LE(pe + 6), opt = pe + 24, table = opt + b.readUInt16LE(pe + 20);
  if (machine !== 0x8664 || b.readUInt16LE(opt) !== 0x20b) throw new Error(`${file} is not a 64-bit (x64) file`);
  const at = rva => {
    for (let i = 0; i < sections; i++) {
      const s = table + 40 * i, va = b.readUInt32LE(s + 12), raw = b.readUInt32LE(s + 16);
      if (rva >= va && rva < va + raw) return rva - va + b.readUInt32LE(s + 20);
    }
    throw new Error(`${file}: address 0x${rva.toString(16)} is in no section`);
  };
  const text = rva => { const o = at(rva); return b.toString('latin1', o, b.indexOf(0, o)); };
  const directory = n => (n < b.readUInt32LE(opt + 108) ? b.readUInt32LE(opt + 112 + 8 * n) : 0);
  const out = [];
  // Ordinary imports (directory 1, name at 12, 20 bytes each) and delayed ones (13, name at 4, 32 bytes each).
  for (const [dir, nameAt, size, delayed] of [[1, 12, 20, false], [13, 4, 32, true]]) {
    const rva = directory(dir);
    if (rva) for (let o = at(rva); b.readUInt32LE(o + nameAt); o += size) out.push({ dll: text(b.readUInt32LE(o + nameAt)), delayed });
  }
  return out;
}

export function missingOnCleanWindows(file) {
  return peImports(file).map(i => i.dll).filter(d => { const n = d.toLowerCase(); return !WINDOWS.has(n) && !MEDIA.has(n) && !/^api-ms-win-(core|crt|eventing|security)-/.test(n); });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let bad = 0;
  for (const f of process.argv.slice(2)) {
    const need = peImports(f), missing = missingOnCleanWindows(f);
    console.log(`${path.basename(f)}: ${need.map(i => i.dll).join(', ')}`);
    if (missing.length) { bad++; console.log(`  NOT part of a clean Windows: ${missing.join(', ')}`); }
  }
  process.exitCode = bad || process.argv.length < 3 ? 1 : 0;
}
