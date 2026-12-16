import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Keep names used by the language available without a local script index.
// The optional miner adds labels for discovery. Dispatch also accepts hashes.
export const namesFile = path.join(process.env.AUTEUR_DATA || fileURLToPath(new URL('../data/', import.meta.url)), 'method-names.json');
const core = [
  'Load', 'Unload', 'Start', 'Stop', 'Abort', 'Reset', 'Release', 'IsLoaded', 'IsLoading', 'IsMetadataLoaded',
  'IsRunning', 'IsFinished', 'IsPaused', 'IsAborted', 'IsAborting', 'IsAbortPending', 'IsSkipping', 'WasSkipped',
  'WasAborted', 'CanSkip', 'TriggerSkip', 'HasEntityExited', 'OwnsEntity', 'SetEntity', 'RemoveEntity',
  'GetPed', 'GetObject', 'GetVehicle', 'GetBlackboard', 'GetPhase', 'GetDuration', 'SetPaused', 'SetString',
  'GetHashString', 'GetBlendRatio', 'GetExitType', 'GetCameraPosition', 'GetWorldPos', 'GetVelocity',
  ...['Bool', 'Float', 'Int', 'Hash', 'Vector3', 'Rate', 'Origin', 'LocalPos', 'RelativePos', 'ObjectPos']
    .flatMap(key => ['Get' + key, 'Set' + key]),
];
function localNames() {
  try {
    const names = JSON.parse(fs.readFileSync(namesFile, 'utf8'));
    if (Array.isArray(names)) return names.filter(n => typeof n === 'string' && /^[A-Za-z_]\w*$/.test(n));
  } catch (e) {
    if (e.code === 'ENOENT') return [];
  }
  console.warn('Cannot read local engine method names. Using built-in names only.');
  return [];
}
export const METHOD_NAMES = [...new Set([...core, ...localNames()])];

export function joaatExact(s) {
  let h = 0;
  for (const c of Buffer.from(String(s), 'utf8')) { h = (h + c) >>> 0; h = (h + (h << 10)) >>> 0; h = (h ^ (h >>> 6)) >>> 0; }
  h = (h + (h << 3)) >>> 0; h = (h ^ (h >>> 11)) >>> 0; h = (h + (h << 15)) >>> 0;
  return h;
}

let byHash = null;
export function methodName(hash) {
  if (!byHash) { byHash = new Map(); for (const n of METHOD_NAMES) byHash.set(joaatExact(n), n); }
  const h = typeof hash === 'string' ? parseInt(hash, 16) >>> 0 : hash >>> 0;
  return byHash.get(h) || null;
}
