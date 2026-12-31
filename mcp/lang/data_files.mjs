// Files an agent hands over: the script itself (run({ file })) and the data beside it (file.read). They are only read.
// Like every call that takes a file (a picture, a sound, a model), any file of this computer that the user can read will do;
// what is refused is a name that Windows would look for outside this computer, because a script has no network.
import fs from 'node:fs';
import path from 'node:path';

export const MOST_MB = 64;
class FileError extends Error {}

// The whole path of a file that is there. from: the folder a relative name counts from; without one it is refused, as the
// folder this server happens to run in says nothing to whoever wrote the name.
export function placeOf(name, { from = null, how }) {
  if (typeof name !== 'string' || !name.trim()) throw new FileError(`needs the path of a file, and got ${name === '' ? '""' : Array.isArray(name) ? 'a list' : name && typeof name === 'object' ? 'an object' : String(name)}. ${how}`);
  if (/^file:/i.test(name)) throw new FileError(`takes a path, not a link: ${JSON.stringify(name)}. ${how}`);
  if (/^[\\/]{2}/.test(name)) throw new FileError(`reads files on a drive of this computer, not ${JSON.stringify(name)}. Copy the file to one first.`);
  // "C:walk.json" and "/tmp/x" count from this server's own folder or drive, which nobody means.
  if (process.platform === 'win32' && /^(?:[A-Za-z]:(?![\\/])|[\\/])/.test(name)) throw new FileError(`needs a path with its drive, such as C:/work/${path.win32.basename(name) || 'data.json'}, and got ${JSON.stringify(name)}.`);
  if (!path.isAbsolute(name) && !from) throw new FileError(`cannot tell where ${JSON.stringify(name)} is. ${how}`);
  // Said with / in it: so it can go into a script as it stands.
  const full = path.resolve(from ?? '', name).replaceAll(path.sep, '/');
  if (/^[\\/]{2}/.test(full)) throw new FileError(`reads files on a drive of this computer, not ${JSON.stringify(full)}.`);
  let stat;
  try { stat = fs.statSync(full, { throwIfNoEntry: false }); } catch (e) { throw new FileError(`cannot read ${full} (${e.code ?? e.message}).`); }
  if (!stat) {
    let near = [];
    try { near = fs.readdirSync(path.dirname(full), { withFileTypes: true }).filter(d => d.isFile() && path.extname(d.name).toLowerCase() === path.extname(full).toLowerCase()).map(d => d.name).slice(0, 6); } catch { throw new FileError(`there is no folder ${path.dirname(full)}, so no file ${path.basename(full)} in it.`); }
    throw new FileError(`there is no file ${full}.${near.length ? ` That folder has ${near.join(', ')}.` : ''}`);
  }
  if (!stat.isFile()) throw new FileError(`${full} is ${stat.isDirectory() ? 'a folder' : 'no file'}: name one file.`);
  if (stat.size > MOST_MB * 1048576) throw new FileError(`${full} has ${Math.ceil(stat.size / 1048576)} MB, and a file may have ${MOST_MB}. Split it, and read the parts one after the other.`);
  return full;
}
const bytesOf = full => { try { return fs.readFileSync(full); } catch (e) { throw new FileError(`cannot read ${full} (${e.code ?? e.message}).`); } };

// Text as programs on Windows write it: UTF-8, or UTF-16 with its mark (what > gives in the older PowerShell).
export function textOf(b, name) {
  const wide = b[0] === 0xFF && b[1] === 0xFE ? 'utf-16le' : b[0] === 0xFE && b[1] === 0xFF ? 'utf-16be' : null;
  let text;
  try { text = new TextDecoder(wide ?? 'utf-8', { fatal: true }).decode(b); } catch { text = null; }
  if (text === null || (!wide && text.includes('\0'))) throw new FileError(`${name} is not text in UTF-8. For numbers in binary say what they are: { as: "f32" }.`);
  return text;
}

// A script from a file: { code, file }. Throws an Error that says what to give instead.
export function readScript(name, from) {
  try {
    const full = placeOf(name, { from, how: 'Give the whole path: file: "C:/work/film.js".' }), code = textOf(bytesOf(full), full);
    if (!code.trim()) throw new FileError(`${full} is empty.`);
    return { code, file: full };
  } catch (e) { throw e instanceof FileError ? new Error(`run, file: ${e.message}`) : e; }
}

// ---- JSON, with the place of a mistake ----
// JSON.parse names the place of some mistakes and not of others, so it is looked for here, only after it failed.
const TOKEN = /"(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][-+]?\d+)?(?![\w.])|(?:true|false|null)(?!\w)|[[\]{},:]/y;
const BLANK = /[ \t\r\n]*/y;
export function jsonMistake(text) {
  const open = [];
  let at = 0, want = 'value';  // value, first (value or ]), key, firstKey (key or }), colon, next (, or the end)
  const skip = () => { BLANK.lastIndex = at; BLANK.test(text); at = BLANK.lastIndex; };
  for (;;) {
    skip();
    if (at >= text.length) return { at, why: open.length ? `the file ends before its ${open.at(-1)} is closed` : 'the file ends where a value should be' };
    if (want === 'next' && !open.length) return { at, why: 'there is more after the end. One value on each line is JSON Lines: { as: "jsonl" }' };
    TOKEN.lastIndex = at;
    const t = TOKEN.exec(text)?.[0], here = /^[\w.+-]+|^[^]/.exec(text.slice(at, at + 40))[0];
    const ends = (t === ']' && open.at(-1) === '[') || (t === '}' && open.at(-1) === '{');
    if (!t) {
      if (/^[-+]?(?:NaN|Infinity|inf|nan)$/.test(here)) return { at, why: `${here} is no JSON: write null` };
      if (here === '/' || here === '#') return { at, why: 'JSON has no comments' };
      if (here === "'") return { at, why: 'JSON takes double quotes only' };
      if (here === '"') return { at, why: 'this text is not closed, or has a sign in it that needs a \\' };
      return { at, why: want === 'key' || want === 'firstKey' ? `a name in double quotes should stand here, not ${here}` : `${here} is no JSON value` };
    }
    if (want === 'next' ? ends : (want === 'first' || want === 'firstKey') && ends) { open.pop(); want = 'next'; at += t.length; continue; }
    if ((want === 'value' || want === 'key') && ends) return { at, why: `a comma stands before this ${t}` };
    if (want === 'next') { if (t !== ',') return { at, why: 'a comma is missing before this' }; want = open.at(-1) === '{' ? 'key' : 'value'; }
    else if (want === 'colon') { if (t !== ':') return { at, why: 'a colon is missing before this' }; want = 'value'; }
    else if (want === 'key' || want === 'firstKey') { if (t[0] !== '"') return { at, why: `a name in double quotes should stand here, not ${t}` }; want = 'colon'; }
    else if (t === '[') { open.push(t); want = 'first'; } else if (t === '{') { open.push(t); want = 'firstKey'; }
    else if (/^[\]},:]/.test(t)) return { at, why: `a value should stand here, not ${t}` };
    else want = 'next';
    at += t.length;
  }
}
function json(text, name, line = 1) {
  try { return JSON.parse(text); } catch (e) {
    const { at, why } = jsonMistake(text), before = text.slice(0, at), start = before.lastIndexOf('\n') + 1, n = line + (before.match(/\n/g)?.length ?? 0);
    const seen = text.slice(Math.max(start, at - 30), at + 30).split('\n')[0].trim();
    throw new FileError(`${name} line ${n}, column ${at - start + 1}: ${why}${seen ? ` (at ${seen})` : ''}.`);
  }
}
const jsonLines = (text, name) => text.split('\n').flatMap((l, i) => (l.trim() ? [json(l, name, i + 1)] : []));

// ---- tables ----
const NUMBER = /^[-+]?(?:(?:0|[1-9]\d*)(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?$/;
// A cell as what it says. "007" and a number too long to be kept exactly (a hash) stay text; an empty cell is null.
const cellOf = (raw, comma) => {
  const c = raw.trim(), n = comma ? c.replace(/^([-+]?\d+),(\d+)$/, '$1.$2') : c;
  if (c === '') return null;
  return NUMBER.test(n) && (/[.eE]/.test(n) || Number.isSafeInteger(Number(n))) ? Number(n) : raw;
};
function table(text, name, { tab, header }) {
  const first = text.slice(0, (text.indexOf('\n') + 1 || text.length + 1) - 1), count = c => first.split(c).length;
  const sign = tab ? '\t' : [',', ';', '\t'].reduce((a, b) => (count(b) > count(a) ? b : a)), rows = [], at = [];
  let row = [], line = 1, began = 1, i = 0;
  const end = () => { if (row.length > 1 || row[0]?.raw.trim()) { rows.push(row.map(c => (c.quoted ? c.raw : cellOf(c.raw, sign === ';')))); at.push(began); } row = []; };
  for (;;) {
    let raw, quoted = false;
    if (text[i] === '"') {
      const from = line;
      let j = i + 1; raw = ''; quoted = true;
      for (;;) {
        const q = text.indexOf('"', j);
        if (q < 0) throw new FileError(`${name} line ${from}: a cell begins with a double quote that is never closed.`);
        raw += text.slice(j, q);
        if (text[q + 1] !== '"') { i = q + 1; break; }
        raw += '"'; j = q + 2;
      }
      line += raw.split('\n').length - 1;
      while (text[i] === ' ' || text[i] === '\r') i++;
      if (i < text.length && text[i] !== sign && text[i] !== '\n') throw new FileError(`${name} line ${line}: something stands after a closed double quote. A quote inside a cell is written twice: "".`);
    } else {
      let j = i;
      while (j < text.length && text[j] !== sign && text[j] !== '\n') j++;
      raw = text.slice(i, j).replace(/\r$/, ''); i = j;
    }
    row.push({ raw, quoted });
    if (i >= text.length) { end(); break; }
    if (text[i] === '\n') { end(); line++; began = line; }
    i++;
  }
  if (!rows.length) return [];
  // A first line without any number, over at least one more, names the columns.
  const named = header ?? (rows.length > 1 && rows[0].every(c => typeof c === 'string')), wide = rows[0].length;
  const odd = rows.findIndex(r => r.length !== wide);
  if (odd >= 0) throw new FileError(`${name} line ${at[odd]} has ${rows[odd].length} cell${rows[odd].length === 1 ? '' : 's'}, and the first line has ${wide}.`);
  if (!named) return rows;
  const keys = rows[0].map(k => String(k ?? '').trim()), bad = keys.findIndex((k, n) => !k || keys.indexOf(k) !== n);
  if (bad >= 0) throw new FileError(`${name} line ${at[0]}: column ${bad + 1} ${keys[bad] ? `has the name ${JSON.stringify(keys[bad])} a second time` : 'has no name'}. { header: false } gives rows without names.`);
  return rows.slice(1).map(r => Object.fromEntries(keys.map((k, n) => [k, r[n]])));
}

// ---- numbers in binary ----
const NUMBERS = { f32: [4, 'getFloat32'], f64: [8, 'getFloat64'], i8: [1, 'getInt8'], u8: [1, 'getUint8'], i16: [2, 'getInt16'], u16: [2, 'getUint16'], i32: [4, 'getInt32'], u32: [4, 'getUint32'] };
function numbers(b, name, kind, big = false) {
  const [size, get] = NUMBERS[kind], n = b.length / size, view = new DataView(b.buffer, b.byteOffset, b.length);
  if (!Number.isInteger(n)) throw new FileError(`${name} has ${b.length} bytes, which is no whole count of ${kind} (${size} bytes each).`);
  const out = new Array(n);
  for (let i = 0; i < n; i++) out[i] = view[get](i * size, !big);
  return out;
}
const rowsOf = (list, wide) => { const out = []; for (let i = 0; i < list.length; i += wide) out.push(list.slice(i, i + wide)); return out; };
// What numpy.save writes: it says itself what its numbers are and how they are laid out.
function npy(b, name) {
  if (b.toString('latin1', 0, 6) !== '\x93NUMPY' || b.length < 12) throw new FileError(`${name} is no .npy file.`);
  const long = b[6] > 1, start = long ? 12 : 10, size = long ? b.readUInt32LE(8) : b.readUInt16LE(8), head = b.toString('latin1', start, start + size);
  const [, order, letter, bytes] = /'descr':\s*'([<>|=])([a-z])(\d)'/.exec(head) ?? [], kind = { f: 'f', i: 'i', u: 'u', b: 'u' }[letter] + 8 * bytes;
  const shape = /'shape':\s*\(([^)]*)\)/.exec(head)?.[1].split(',').filter(x => x.trim()).map(Number);
  if (!NUMBERS[kind] || !shape) throw new FileError(`${name} holds ${/'descr':\s*('[^']*'|\[)/.exec(head)?.[1] ?? 'something unknown'}, which is not read. Save it as numbers: numpy.save(file, a.astype("float32")).`);
  if (/'fortran_order':\s*True/.test(head) && shape.length > 1) throw new FileError(`${name} is stored column by column. Save it with numpy.save(file, numpy.ascontiguousarray(a)).`);
  let out = numbers(b.subarray(start + size), name, kind, order === '>');
  if (out.length !== shape.reduce((a, n) => a * n, 1)) throw new FileError(`${name} says it has ${shape.join(' x ')} numbers, and has ${out.length}: it is not whole.`);
  for (const wide of shape.slice(1).reverse()) out = rowsOf(out, wide);
  return shape.length ? out : out[0];
}

// ---- file.read ----
const BY_NAME = { json: 'json', jsonl: 'jsonl', ndjson: 'jsonl', csv: 'csv', tsv: 'tsv', npy: 'npy', f32: 'f32', f64: 'f64' };
export const KINDS = ['json', 'jsonl', 'csv', 'tsv', 'text', 'lines', 'npy', ...Object.keys(NUMBERS)];
export function readData(given, { as, columns, header } = {}, from = null) {
  const name = placeOf(given, { from, how: from ? 'Give its path: from the folder of the script, or a whole one.' : 'This script came as text, so it has no folder: give the whole path ("C:/work/walk.json"), or hand the script over as a file too (run with file), and names count from its folder.' });
  if (as !== undefined && !KINDS.includes(as)) throw new FileError(`as is one of ${KINDS.join(', ')}, not ${JSON.stringify(as) ?? String(as)}.`);
  const kind = as ?? BY_NAME[path.extname(name).slice(1).toLowerCase()] ?? 'text';
  if (header !== undefined && (typeof header !== 'boolean' || !/^[ct]sv$/.test(kind))) throw new FileError('header is true or false, and goes with a table (csv, tsv).');
  if (columns !== undefined && (!NUMBERS[kind] || !Number.isInteger(columns) || columns < 1)) throw new FileError(`columns is how many numbers make a row, 1 or more, and goes with ${Object.keys(NUMBERS).join(', ')}.`);
  const b = bytesOf(name);
  if (kind === 'npy') return npy(b, name);
  if (NUMBERS[kind]) {
    const list = numbers(b, name, kind);
    if (columns && list.length % columns) throw new FileError(`${name} has ${list.length} numbers, which do not make whole rows of ${columns}.`);
    return columns ? rowsOf(list, columns) : list;
  }
  const text = textOf(b, name);
  switch (kind) {
    case 'json': return json(text, name);
    case 'jsonl': return jsonLines(text, name);
    case 'csv': case 'tsv': return table(text, name, { tab: kind === 'tsv', header });
    case 'lines': { const l = text.split(/\r?\n/); if (l.at(-1) === '') l.pop(); return l; }
    default: return text;
  }
}
export const isFileError = e => e instanceof FileError;
