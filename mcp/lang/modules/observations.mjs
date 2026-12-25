// Freeze a caller's read *before* run serialises it. Nothing here resolves an entity,
// issues a request, runs a callback or writes game state. Pages belong to one worker.
import { createHash, randomUUID } from 'node:crypto';
import { isProxy } from 'node:util/types';

const required = ['snapshot', 'sha256', 'page', 'pages', 'next', 'records', 'worldComplete'];
const returns = '{ snapshot, sha256, openedAt, inputBytes, page, pages, next, records: [{ path, value | json | text }], worldComplete: null }';
export const api = [
  {
    name: 'observations.open', sig: 'await observations.open(value)', returns, required,
    tags: ['observation', 'snapshot', 'truncated', 'cut', 'large result', 'page', 'paging', 'cursor', 'json', 'readback', 'material slots'],
    summary: 'Return a large read without cutting JSON. Pass plain JSON, not an Entity or a promise. Return this page alone. Same MCP worker: follow next with observations.page, or filter the frozen input with observations.read(snapshot). Each record holds the value at path (numbers index arrays), exact JSON text in json if normal display would change it, or a long string in ordered text chunks with offset. All pages cover only your input. Carry upstream counts, limits and warnings through; no guarantee of world coverage, freshness, or undo. No game calls. Last four snapshots, ten minutes, 2 MiB each; narrow larger inputs.',
    example: 'const car = (await me.vehicle()) ?? await spawn.vehicle("bogan"); return await observations.open({ handle: car.handle, materials: await car.materials() })',
  },
  {
    name: 'observations.page', sig: 'observations.page(cursor)', returns, required,
    tags: ['observation', 'next page', 'continue', 'cursor', 'truncated', 'pagination'],
    summary: 'Return just this page. Pass next from the previous page, or snapshot for page 1. Retryable, not a new game read. next is null on the last page. Require pages 1 through pages with the same snapshot to cover the input. See observations.open for record formats. On eviction or restart take a new observation, never splice snapshots.',
    example: 'const car = (await me.vehicle()) ?? await spawn.vehicle("bogan"); const o = await observations.open({ materials: await car.materials() }); return o.next ? observations.page(o.next) : o',
  },
  {
    name: 'observations.read', sig: 'observations.read(snapshot)', returns: 'a detached copy of the input to observations.open, for use inside a script',
    tags: ['observation', 'filter', 'snapshot', 'query', 'large result'],
    summary: 'Analyse the original evidence without polling again. Pass the snapshot id from observations.open. Filter, compare or aggregate locally, then return a small result or open a new set of pages. Returning the whole copy directly is subject to normal truncation. Historical data, never a current entity or a rollback plan.',
    example: 'const car = (await me.vehicle()) ?? await spawn.vehicle("bogan"), o = await observations.open({ materials: await car.materials() }); const m = observations.read(o.snapshot).materials; return { counted: m.shaders.length, reported: m.shaderCount }',
  },
];

const MAX_BYTES = 2 * 1024 * 1024;
const TTL = 10 * 60 * 1000;

// JSON.stringify(source) alone silently discards fields and invokes getters/toJSON.
// Walk own data descriptors, budgeting even shared subtrees by their expanded size.
function freezeJSON(source, fail) {
  let bytes = 0, nodes = 0;
  const stack = new Set();
  const out = [];
  function append(text) {
    bytes += Buffer.byteLength(text);
    if (bytes > MAX_BYTES) fail('input exceeds 2 MiB; select a smaller set of rows or fields.');
    out.push(text);
  }
  function visit(v, depth) {
    if (++nodes > 100000 || depth > 32) fail('limit of 100000 values or 32 levels; project fewer fields.');
    if (v === null || typeof v === 'boolean' || Number.isFinite(v) || typeof v === 'string') {
      if (typeof v === 'string' && v.length > MAX_BYTES) fail('string exceeds 2 MiB.');
      append(JSON.stringify(v));
      return;
    }
    if (!v || typeof v !== 'object' || isProxy(v)) fail('expected plain JSON with finite numbers; await reads and project entities to data.');
    if (stack.has(v)) fail('cyclic input; project plain data.');
    stack.add(v);
    const array = Array.isArray(v);
    const proto = Object.getPrototypeOf(v);
    // Values may come from the script VM or the engine, which have different prototypes.
    if (!array && proto && (isProxy(proto) || Object.getPrototypeOf(proto) !== null))
      fail('use plain records, not class instances, entities or promises.');
    const keys = Reflect.ownKeys(v);
    if (array && (keys.pop() !== 'length' || keys.length !== v.length))
      fail('use a dense array; put extra metadata like matched and truncated in a surrounding object.');
    append(array ? '[' : '{');
    for (const [i, k] of keys.entries()) {
      if (typeof k !== 'string' || (array && k !== String(i))) fail('use plain records and dense arrays without extra fields.');
      const field = Object.getOwnPropertyDescriptor(v, k);
      if (!field.enumerable || !('value' in field)) fail('use enumerable data fields, not accessors or hidden properties.');
      if (i) append(',');
      if (!array) {
        if (k.length > 256) fail('key longer than 256 characters; shorten the field name.');
        append(JSON.stringify(k) + ':');
      }
      visit(field.value, depth + 1);
    }
    append(array ? ']' : '}');
    stack.delete(v);
  }
  visit(source, 0);
  return { json: out.join(''), bytes };
}

// Measure pretty output, not flat JSON: run pretty-prints large results before cutting at
// 14,000 characters. Allow two extra levels for records[], plus room for the header.
const ROOM = 11000;
const weight = row => JSON.stringify(row, null, 1).replace(/\n/g, '\n  ').length + 4;

function paginate(data, ser, fail) {
  const pages = [];
  let rows = [], used = 0, total = 0;
  function flush() {
    pages.push(JSON.stringify(rows));
    rows = [];
    used = 0;
  }
  function add(row) {
    const size = weight(row);
    total += size;
    if (total > 8 * MAX_BYTES) fail('too much paging overhead; select a smaller subtree.');
    if (size > ROOM) fail('path too long to fit; select a shallower subtree.');
    if (used + size > ROOM || rows.length === 200) flush();
    used += size;
    rows.push(row);
  }
  function split(value, path) {
    const json = JSON.stringify(value);
    // Exactly the depth at which run serialises page.records[i].value. Avoid silently
    // rounding numbers, clipping arrays, or replacing deep values with placeholders.
    if (json.length <= 5800) {
      const row = { path, value };
      if (weight(row) <= ROOM && JSON.stringify(ser(value, 3)) === json) return add(row);
      const encoded = { path, json };
      if (weight(encoded) <= ROOM) return add(encoded);
    }
    if (typeof value === 'string') {
      for (let offset = 0; offset < value.length;) {
        // Even a control character expands to at most six JSON characters.
        let end = Math.min(value.length, offset + 1500);
        if (end < value.length && /[\uD800-\uDBFF]/.test(value[end - 1])) end--;
        add({ path, offset, length: value.length, text: value.slice(offset, end) });
        offset = end;
      }
    } else if (value && typeof value === 'object' && Object.keys(value).length) {
      for (const [key, child] of Object.entries(value)) split(child, [...path, Array.isArray(value) ? Number(key) : key]);
    } else fail('path too long to fit; select a shallower subtree.');
  }
  split(data, []);
  flush();
  return pages;
}

export function install({ GtaError }) {
  const cache = new Map();
  function fail(message) { throw new GtaError('observations: ' + message); }
  function lookup(id) {
    const found = cache.get(id);
    if (!found || Date.now() >= found.openedAt + TTL) {
      cache.delete(id);
      fail('unknown or expired snapshot; open a new observation on this worker. Do not mix pages.');
    }
    return found;
  }
  function page(cursor) {
    if (typeof cursor !== 'string' || !/^obs-[a-f0-9-]{36}(:[1-9]\d{0,7})?$/.test(cursor))
      fail('pass next from the previous page, or snapshot to replay page 1.');
    const [snapshot, index = '1'] = cursor.split(':');
    const { header, pages } = lookup(snapshot);
    const page = Number(index);
    if (page > pages.length) fail('no such page; follow next until it is null.');
    return { ...header, page, pages: pages.length, next: page < pages.length ? snapshot + ':' + (page + 1) : null,
      records: JSON.parse(pages[page - 1]), worldComplete: null };
  }
  async function open(value) {
    const openedAt = Date.now();
    const { json, bytes } = freezeJSON(value, fail);
    // Import lazily: engine imports the module registry at startup.
    const { ser } = await import('../engine.mjs');
    const pages = paginate(JSON.parse(json), ser, fail);
    const snapshot = 'obs-' + randomUUID();
    const header = { snapshot, openedAt, inputBytes: bytes, sha256: createHash('sha256').update(json).digest('hex') };
    if (cache.size >= 4) cache.delete(cache.keys().next().value);
    cache.set(snapshot, { header, openedAt, json, pages });
    return page(snapshot);
  }
  const read = snapshot => JSON.parse(lookup(snapshot).json);
  return { globals: { observations: { open, page, read } } };
}

export const checks = [{
  name: 'read a frozen observation without re-sampling',
  code: 'const rows = [{ pos: [1.234567, 2, 3] }]; const p = await observations.open(rows); rows[0].pos[0] = 9; return observations.page(p.snapshot).sha256 === p.sha256 && observations.read(p.snapshot)[0].pos[0] === 1.234567;',
}];
