// The calls a name that does not exist was probably meant to be: for the error a script gets, a few names and not the list.
import { API } from './api.mjs';
import { callsOf, isCore } from './areas.mjs';
import { rankApi } from '../knowledge/api_search.mjs';

// How many letters have to change, be added, be left out or trade places to make one word of the other.
function apart(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
  }
  return d[a.length][b.length];
}

export function closestCalls(name, limit = 4) {
  const want = String(name).toLowerCase(), found = new Map();
  if (want.length < 2) return [];
  const slips = want.length < 4 ? 0 : want.length < 7 ? 1 : 2;
  const add = (call, far) => { if (!found.has(call) || found.get(call) > far) found.set(call, far); };
  for (const a of API) for (const call of callsOf(a)) {
    const behind = isCore(a.name) ? 0 : 5, parts = call.toLowerCase().split('.'), last = parts.at(-1);
    if (parts[0] === want) add(call, behind);                                   // another case of the letters
    else if (last === want) add(call, behind + 0.5);                            // goto: me.goto
    else if (parts.join('') === want) add(call, behind + 0.5);                  // spawnVehicle: spawn.vehicle
    else if (apart(parts[0], want) <= slips) add(call.split('.')[0], behind + 1);
    else if (last.length > 3 && apart(last, want) <= slips) add(call, behind + 1.5);
    else if (parts.length === 1 && want.length > 3 && call.length > 2 && want.startsWith(call.toLowerCase())) add(call, behind + 1.5);  // camera: cam
    else if (want.length > 3 && last.includes(want)) add(call, behind + 2);
  }
  const near = [...found].sort((a, b) => a[1] - b[1] || a[0].length - b[0].length), list = near.filter(x => x[1] < 5).map(x => x[0]);
  // A name of several words says what it should do: createVehicle, setWeather.
  if (list.length < limit) for (const x of rankApi(want === name ? name : String(name).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' '), { limit })) if (x.core && !list.includes(x.a.name)) list.push(x.a.name);
  return [...list, ...near.filter(x => x[1] >= 5).map(x => x[0])].slice(0, limit);
}
