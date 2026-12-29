// What a first question has to build out of the knowledge (indexes, the meaning of every phrase of the reference) takes a
// second of a processor, in every program that asks one. It only follows from the files of this folder, so it is kept in
// the folder for temporary files, under a name made from them: another file here, another name, and it is built anew.
//
//   keptOf(name)       what was kept under this name (plain data, Maps and Sets), or undefined
//   keep(name, made)   keeps it, and gives it back
//
// AUTEUR_KEPT=0 builds everything itself. A file that cannot be read or written costs the time and nothing else.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import v8 from 'node:v8';
import { createHash } from 'node:crypto';

const here = import.meta.dirname;
export const DIR = path.join(os.tmpdir(), 'auteur-kept');
const WEEK = 7 * 86400000;

// The text of the programs, and of the data (some hundred MB) the names, sizes and times. null when one of them is newer
// than this process: it may have read the one before.
export function keyOf(dir = here, began = Date.now() - process.uptime() * 1000) {
  const key = createHash('sha256').update(process.version);
  for (const [folder, whole] of [[dir, true], [path.join(dir, 'data'), false]]) for (const name of fs.readdirSync(folder).sort()) {
    const file = path.join(folder, name), at = fs.statSync(file);
    if (at.isDirectory()) continue;
    if (at.mtimeMs > began || at.ctimeMs > began) return null;
    key.update(`\n${name} ${at.size} `).update(whole ? fs.readFileSync(file) : String(at.mtimeMs));
  }
  return key.digest('hex').slice(0, 24);
}

let key;
// Called once the knowledge is read whole: nothing is kept of a part of it.
export function prepare() {
  if (key !== undefined) return;
  key = null;
  if (process.env.AUTEUR_KEPT !== '0') try { key = keyOf(); } catch { /* built each time */ }
}

// A key of its own for what is not made from this folder: of all that it is made from, the program's text included.
export const keyFrom = (...texts) => { if (process.env.AUTEUR_KEPT === '0') return null; const h = createHash('sha256').update(process.version); for (const t of texts) h.update('\n').update(t); return h.digest('hex').slice(0, 24); };

export function keptOf(name, { dir = DIR, of = key } = {}) {
  if (of) try { return v8.deserialize(fs.readFileSync(path.join(dir, `${name}-${of}.bin`))); } catch { /* not there yet, or not whole */ }
}
export function keep(name, made, { dir = DIR, of = key } = {}) {
  if (of) try {
    const file = path.join(dir, `${name}-${of}.bin`);
    fs.mkdirSync(dir, { recursive: true });
    const part = `${file}.${process.pid}`;
    fs.writeFileSync(part, v8.serialize(made));
    fs.renameSync(part, file);
    for (const old of fs.readdirSync(dir)) if (old.startsWith(name + '-') && Date.now() - fs.statSync(path.join(dir, old)).mtimeMs > WEEK) fs.rmSync(path.join(dir, old), { force: true });
  } catch { /* the next one builds it again */ }
  return made;
}
