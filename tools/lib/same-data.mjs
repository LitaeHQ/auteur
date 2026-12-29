// assert.deepEqual for pictures, sound, files and long lists: the same comparison, and when it fails the first place that
// differs. The report of deepEqual itself puts every element on a line and looks for the shortest way from one to the
// other: some thousand that differ take 20 GB of memory.
import assert from 'node:assert/strict';
import { isDeepStrictEqual, inspect } from 'node:util';

const short = x => { const s = ArrayBuffer.isView(x) || Array.isArray(x) ? `${x.constructor.name}(${x.length})` : inspect(x, { depth: 1, maxArrayLength: 4, maxStringLength: 80, breakLength: Infinity }); return s.length > 200 ? s.slice(0, 200) + '…' : s; };
const listed = x => Array.isArray(x) || ArrayBuffer.isView(x);
function where(a, b, at = '') {
  if (listed(a) && listed(b) && a.constructor === b.constructor) {
    if (a.length !== b.length) return `${at || 'it'} has ${a.length} elements instead of ${b.length}`;
    for (let i = 0; i < a.length; i++) if (!Object.is(a[i], b[i]) && !isDeepStrictEqual(a[i], b[i])) return where(a[i], b[i], `${at}[${i}]`);
  } else if (a && b && typeof a === 'object' && typeof b === 'object' && Object.getPrototypeOf(a) === Object.getPrototypeOf(b)) {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (!(k in a) || !(k in b) || !isDeepStrictEqual(a[k], b[k])) return where(a[k], b[k], `${at}.${k}`);
  }
  return `${at || 'it'} is ${short(a)} instead of ${short(b)}`;
}
export function sameData(got, want, what = '') {
  if (!isDeepStrictEqual(got, want)) assert.fail(`${what ? what + ': ' : ''}the first difference: ${where(got, want)}`);
}
