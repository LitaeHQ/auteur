// A copy of the language, the checks and what they read, for a run that goes on for an hour while the files here are edited and
// others land. Text is copied. Large files that nobody edits by hand are linked, so a copy costs seconds and a few megabytes;
// they are links to files and never to folders, so deleting a copy cannot reach the originals.
import fs from 'node:fs';
import path from 'node:path';

const PARTS = ['mcp', 'tools', 'capture/build', 'upstream/kerosene/data', 'upstream/vicehook/data', 'addon/build/Auteur.asi', 'auteur.local.json'];
const LARGE = 64 * 1024, TEXT = /\.(mjs|js|json|ps1|md|txt|bat)$/i;
// The run writes here: what it learns stays its own.
const WRITTEN = /^mcp\/data(\/|$)/;
// A build writes over its program in the same file, and a link would hand the run the new one.
const BUILT = /\.(exe|dll|asi)$/i;

export function freeze(root, to) {
  let copied = 0, linked = 0;
  const one = rel => {
    const from = path.join(root, rel); if (!fs.existsSync(from)) return;
    const st = fs.statSync(from);
    if (st.isDirectory()) { fs.mkdirSync(path.join(to, rel), { recursive: true }); for (const n of fs.readdirSync(from)) one(rel + '/' + n); return; }
    fs.mkdirSync(path.dirname(path.join(to, rel)), { recursive: true });
    if (!WRITTEN.test(rel) && !BUILT.test(rel) && (st.size > LARGE * 16 || st.size > LARGE && !TEXT.test(rel))) try { fs.linkSync(from, path.join(to, rel)); linked++; return; } catch { /* another disk: copied */ }
    fs.copyFileSync(from, path.join(to, rel)); copied++;
  };
  for (const p of PARTS) one(p);
  return { copied, linked };
}
