import fs from 'node:fs';
import path from 'node:path';

export const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

export function hasEvidence(directory, filename) {
  try {
    if (path.basename(filename) !== filename || !filename) return false;
    const stat = fs.lstatSync(path.join(directory, filename));
    return stat.isFile() && stat.size > 0;
  } catch {
    return false;
  }
}

// A passing measurement is not a visual verdict. A partial run (including
// --keep, which skips cleanup) is not eligible for full acceptance.
export function acceptanceOutcome(rows) {
  if (rows.some(r => r.pass !== true)) return 'failed';
  if ([1, 2, 3, 4, 5, 6, 7].every(n => rows.some(r => r.stage === n))) return 'pending_visual_review';
  return 'incomplete';
}
