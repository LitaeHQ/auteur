// What a Windows program or library says about itself in its file: the libraries it needs, and its version. Read only.
import fs from 'node:fs';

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

// The FileVersion of a file's version resource ("0.35.0"), or null when it has none.
export function fileVersion(file) {
  const b = fs.readFileSync(file), at = b.indexOf(Buffer.from('FileVersion\0', 'utf16le'));
  return at < 0 ? null : /^\0*(\d+(?:\.\d+)*)/.exec(b.toString('utf16le', at + 24, at + 88))?.[1] ?? null;
}
