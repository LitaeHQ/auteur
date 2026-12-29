// What a program or library needs before Windows will load it: its import tables, read from the file.
//   node tools/data/pe-imports.mjs addon/build/Auteur.asi capture/build/auteur-capture.exe
// ends with 1 when one of them needs something a clean Windows does not have (the Visual C++ runtime, a debug library).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { peImports } from '../../mcp/pe.mjs';

// Parts of every Windows 10 and 11 (the universal C runtime, api-ms-win-crt, is one since 10), and ViceHook, which loads the addon. A name that is not here is refused until
// somebody has looked at it: "it is on my machine" is what makes a release fail on the next one.
const WINDOWS = new Set(['kernel32', 'user32', 'gdi32', 'advapi32', 'shell32', 'ole32', 'oleaut32', 'combase', 'ws2_32', 'bcrypt', 'shlwapi', 'shcore',
  'version', 'winmm', 'dbghelp', 'psapi', 'd3d11', 'd3d12', 'd2d1', 'dwrite', 'dxgi', 'dwmapi', 'propsys', 'windowscodecs', 'mmdevapi', 'avrt', 'vicehook'].map(n => n + '.dll'));
// Windows too, but not its N editions, until the Media Feature Pack is added.
const MEDIA = new Set(['mf.dll', 'mfplat.dll', 'mfreadwrite.dll']);

export { peImports };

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
