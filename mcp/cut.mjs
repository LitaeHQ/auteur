// A long result is shown up to a limit. What was left out is said, with its length, and the whole of it is in a file:
// running the script again for the rest would do once more whatever the script did in the game.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const KEEP = 20;  // so many of the last long results stay on disk
export function saveWhole(text, dir = path.join(os.tmpdir(), 'auteur-results')) {
  fs.mkdirSync(dir, { recursive: true });
  const old = fs.readdirSync(dir).filter(f => /^result-\d+-\d+\.json$/.test(f)).sort((a, b) => Number(a.split('-')[1]) - Number(b.split('-')[1]));
  for (const f of old.slice(0, Math.max(0, old.length - KEEP + 1))) fs.rmSync(path.join(dir, f), { force: true });
  const file = path.join(dir, `result-${Date.now()}-${process.pid}.json`);
  fs.writeFileSync(file, text);
  return file;
}
// The words "(cut:" stay: many tests read them to know that nothing was cut.
// whole: the text the file gets, when what is shown was laid out differently.
export function cut(text, limit, { how, save = saveWhole, whole = text } = {}) {
  if (text.length <= limit) return text;
  let kept;
  try { kept = `the whole is in ${save(whole)}`; } catch (e) { kept = `the whole could not be written to a file (${e.message})`; }
  return `${text.slice(0, limit)}\n... (cut: ${how} shows the first ${limit} of ${text.length} characters; ${kept}. Or return less: select fewer fields, or log the part you need.)`;
}
