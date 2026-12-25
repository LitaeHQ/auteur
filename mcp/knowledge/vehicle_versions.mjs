// The working versions of ordinary vehicles: a police car is a Stanier with the police parts, livery and siren, not a
// model of its own. The names and preset hashes are the V lines of data/garage-names.txt (garage_names.mjs), made on
// this machine from a Kerosene clone; without that file there are simply no versions.
import fs from 'node:fs';
import { GARAGE_NAMES } from './garage_names.mjs';

const plain = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
// The model called towtruck is a box truck as it comes: the crane is a body of its own (seen in the game, and by _VEHICLE_IS_TOW_TRUCK).
const OWN = [{ name: 'Yankee Tow Truck', model: 'towtruck', presets: ['0x0BC580F5', '0xC9BD063C', '0xACB622E5', '0x41E1775D', '0xFFBA5E01', '0x471963A4'] }];
let list = null;
export function vehicleVersions(file = GARAGE_NAMES) {
  if (list) return list;
  list = [...OWN];
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch { return list; }
  for (const line of text.split(/\r?\n/)) {
    const [kind, model, rest] = line.split('|');
    if (kind !== 'V' || !rest) continue;
    const kv = Object.fromEntries(rest.split(';').map(x => x.split('=')));
    const presets = (kv.presets || '').split(',').filter(Boolean);
    // The taxi parts of the Stanier leave it without a body (seen in game, all three presets): a car of four wheels and a sign.
    if (kv.name === 'Taxi Stanier') continue;
    if (kv.name && presets.length) list.push({ name: kv.name.replace(/ \(boat\)$/i, ''), model, presets });
  }
  return list;
}
// What people say without naming a model, and the version that is meant.
const SAID = [
  [/^(?:police|cop|patrol|squad)(?: (?:car|cruiser|vehicle))?$|^cruiser car$|^cop$/, 'Police Stanier'],
  [/^(?:police|cop) (?:suv|jeep|truck)$/, 'Police Granger'], [/^(?:police|cop) (?:boat|speedboat)$/, 'Police Como'],
  [/^(?:police|cop) (?:helicopter|heli|chopper)$/, 'Police Buzzard'], [/^(?:swat|police) (?:van|truck|vehicle)$|^riot van$/, 'Police Riot'],
  [/^(?:taxi|cab|taxi ?cab|yellow cab|taxi (?:car|van|minivan))$/, 'Taxi Minivan'],
  [/^(?:tow ?truck|wrecker|wrecker truck|recovery (?:truck|vehicle)|breakdown (?:truck|van|lorry)|towing truck)$/, 'Yankee Tow Truck'],
  [/^coast ?guard (?:car|suv|truck|jeep)$/, 'Coast Guard Granger 3600LX'], [/^coast ?guard boat$/, 'Police Garda'],
];
// The version a name means, or null: "Police Rhode", "rhode police" and "police car" do, "rhode" does not.
export function versionNamed(what) {
  if (typeof what !== 'string') return null;
  const q = plain(what.replace(/^(?:a|an|the) /i, '')), all = vehicleVersions();
  const sorted = s => plain(s).split(' ').sort().join(' ');
  const said = SAID.find(([re]) => re.test(q));
  return all.find(v => plain(v.name) === q) || all.find(v => sorted(v.name) === sorted(q)) || (said && all.find(v => v.name === said[1])) || null;
}
// Words a model's versions are looked for by (facts.mjs).
const ALSO = { 'Police Stanier': ['police car', 'cop car', 'patrol car'], 'Taxi Minivan': ['taxi', 'cab', 'taxi car'], 'Police Buzzard': ['police helicopter'],
  'Police Como': ['police boat'], 'Yankee Tow Truck': ['tow truck', 'wrecker', 'recovery truck', 'breakdown truck'], 'Police Granger': ['police suv'], 'Police Riot': ['swat van', 'riot van'] };
export const versionAliases = v => [v.name, ...(ALSO[v.name] || [])];
