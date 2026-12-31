// Scripts and data from files: what file.read gives for each kind, what it says of a file that is wrong, and the way through the run tool.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { jsonMistake, readData, readScript } from '../../mcp/lang/data_files.mjs';
import { describe } from '../../mcp/lang/mistakes.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-files-'));
const put = (name, data) => { fs.writeFileSync(path.join(dir, name), data); return name; };
const read = (name, opts) => readData(name, opts, dir);
const why = f => { try { f(); } catch (e) { return e.message; } return 'accepted'; };
after(() => fs.rmSync(dir, { recursive: true, force: true }));

test('text, JSON and lines, as programs on Windows write them', () => {
  assert.deepEqual(read(put('a.json', '\ufeff{"a": [1, 2.5]}')), { a: [1, 2.5] });
  assert.deepEqual(read(put('w.json', Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('[1, "é"]', 'utf16le')]))), [1, 'é']);
  assert.deepEqual(read(put('a.jsonl', '{"n":1}\r\n\r\n{"n":2}\n')), [{ n: 1 }, { n: 2 }]);
  assert.equal(read(put('a.srt', 'hello\r\nyou')), 'hello\r\nyou');
  assert.deepEqual(read('a.srt', { as: 'lines' }), ['hello', 'you']);
  assert.match(why(() => read(put('b.dat', Buffer.from([1, 0, 255, 200])))), /not text in UTF-8.*as: "f32"/);
});

test('a table: names, quotes, numbers, and what only looks like a number', () => {
  assert.deepEqual(read(put('t.csv', 'name,x,id\r\n"Cone, ""big""\nred",-1.5e2,007\r\nsecond,,12345678901234567890\r\n')),
    [{ name: 'Cone, "big"\nred', x: -150, id: '007' }, { name: 'second', x: null, id: '12345678901234567890' }]);
  assert.deepEqual(read(put('n.csv', '1,2\n3,4')), [[1, 2], [3, 4]]);
  assert.deepEqual(read(put('h.csv', '2019,2020\n3,4'), { header: true }), [{ 2019: 3, 2020: 4 }]);
  assert.deepEqual(read(put('s.csv', 'a;b\n1,5;2')), [{ a: 1.5, b: 2 }]);
  assert.deepEqual(read(put('t.tsv', 'a\tb\n"1"\t2')), [{ a: '1', b: 2 }]);
  assert.match(why(() => read(put('o.csv', 'a,b\n"x\ny",2\n3\n'))), /o\.csv line 4 has 1 cell, and the first line has 2/);
  assert.match(why(() => read(put('q.csv', 'a,b\n1,"open\n2,3'))), /q\.csv line 2: .*never closed/);
  assert.match(why(() => read(put('d.csv', 'a,a\n1,2'))), /"a" a second time.*header: false/);
});

test('numbers in binary, plain and from numpy', () => {
  put('p.f32', Buffer.from(new Float32Array([1, 2, 3, 4, 5, 6.5]).buffer));
  assert.deepEqual(read('p.f32', { columns: 3 }), [[1, 2, 3], [4, 5, 6.5]]);
  assert.match(why(() => read('p.f32', { columns: 4 })), /6 numbers, which do not make whole rows of 4/);
  assert.match(why(() => read('p.f32', { as: 'f64', columns: 0 })), /1 or more/);
  assert.match(why(() => read(put('odd.bin', Buffer.alloc(5)), { as: 'i16' })), /5 bytes, which is no whole count of i16/);
  const npy = (descr, shape, body) => { const h = `{'descr': ${descr}, 'fortran_order': False, 'shape': ${shape}, }\n`, head = Buffer.from('\x93NUMPY\x01\x00\0\0', 'latin1'); head.writeUInt16LE(h.length, 8); return Buffer.concat([head, Buffer.from(h, 'latin1'), body]); };
  assert.deepEqual(read(put('n.npy', npy("'<i2'", '(2, 1, 2)', Buffer.from(new Int16Array([1, -2, 3, 4]).buffer)))), [[[1, -2]], [[3, 4]]]);
  assert.match(why(() => read(put('o.npy', npy("'|O'", '(1,)', Buffer.alloc(8))))), /astype\("float32"\)/);
  assert.match(why(() => read(put('c.npy', npy("'<i2'", '(3,)', Buffer.alloc(4))))), /not whole/);
});

test('a mistake in JSON is named with its line, and what is right for JSON.parse has none', () => {
  const wrong = [['{\n "a": 1\n "b": 2}', 3, 'a comma is missing'], ['[1,\n2,\n]', 3, 'a comma stands before'], ['[1,\nNaN]', 2, 'write null'], ["{\n'a': 1}", 2, 'double quotes only'],
    ['{"a": [1, 2', 1, 'ends before its ['], ['{\n// x\n}', 2, 'no comments'], ['{"a":1}\n{"a":2}', 2, 'jsonl'], ['{a: 1}', 1, 'a name in double quotes'], ['{"a" 1}', 1, 'a colon is missing'], ['["a\nb"]', 1, 'not closed'], ['[1}', 1, 'a comma is missing'], ['', 1, 'should be']];
  for (const [text, line, say] of wrong) {
    assert.throws(() => JSON.parse(text));
    const said = why(() => read(put('x.json', text)));
    assert.ok(said.includes(`x.json line ${line}, column `) && said.includes(say), `${JSON.stringify(text)}: ${said}`);
    assert.ok(Number.isInteger(jsonMistake(text).at));
  }
});

test('where a file may be', () => {
  assert.match(why(() => readData('a.json')), /has no folder.*whole path/);
  assert.match(why(() => read('b.json')), /there is no file .*b\.json\. That folder has .*a\.json/);
  assert.match(why(() => read('none/b.json')), /there is no folder/);
  assert.match(why(() => read('.')), /is a folder/);
  for (const far of ['//server/share/a.json', '\\\\.\\pipe\\auteur', '\\\\?\\C:\\a.json']) assert.match(why(() => read(far)), /drive of this computer/);
  if (process.platform === 'win32') for (const loose of ['C:a.json', '/tmp/a.json']) assert.match(why(() => read(loose)), /path with its drive/);
  assert.match(why(() => read(undefined)), /got undefined/);
  assert.match(why(() => read('a.json', { as: 'xml' })), /as is one of json/);
  assert.match(why(() => readScript('film.js')), /whole path/);
});

test('an error that repeats a file of numbers is said short, and at once', () => {
  const t = performance.now(), said = describe(Error(`call 1: ${'x'.repeat(3e6)} takes`), true, { code: 'a()', file: 'C:\\w\\film.js', sess: { logs: [] }, natives: null, globals: [] });
  assert.ok(said.length < 3000, String(said.length)); assert.ok(performance.now() - t < 3000);
});

test('the run tool takes a file, and its errors name the line there', async () => {
  const { call, close } = await import('../mcp-call.mjs');
  const run = async args => { const r = await call('run', args); return r.content.map(c => c.text).join('\n'); };
  try {
    const long = Array.from({ length: 4000 }, (_, i) => `const v${i} = ${i}; // a line of a long script, like many others in it`).join('\n');
    const at = name => path.join(dir, name);
    put('film.js', `\ufeff${long}\nconst w = await file.read("a.json");\nreturn [v3999, w.a[1]];`); put('bad.js', `${long}\nconst w = await file.read("a.json");\nw.fly();`);
    assert.ok(fs.statSync(at('film.js')).size > 200000);
    const [good, bad, typed, asPath, both, none, required] = await Promise.all([run({ file: at('film.js') }), run({ file: at('bad.js') }), run({ code: `${long}\nnope()` }), run({ code: at('film.js') }), run({ code: 'return 1', file: at('film.js') }), run({}), run({ code: 'return require("fs")' })]);
    assert.match(good, /=> \[3999,2\.5\]/);
    assert.match(bad, /\[line 4002 of bad\.js: w\.fly\(\);\]/);
    assert.match(typed, /\[line 4001: nope\(\)\]/); assert.match(typed, /write it to a file/);
    assert.match(asPath, /Give it as "file"/); assert.match(both, /script once/); assert.match(none, /"file"/); assert.match(required, /file\.read/);
    assert.match(await run({ code: 'return (await help("my script is too long to send")).includes("file.read(")' }), /=> true/);
  } finally { close(); }
});

test('a request the game would drop the connection for is refused, and the ones beside it go out', async () => {
  const PIPE = process.platform === 'win32' ? '\\\\.\\pipe\\auteur-large-' + randomUUID() : path.join(dir, 'large.sock'), was = process.env.AUTEUR_PIPE;
  process.env.AUTEUR_PIPE = PIPE;
  const { Bridge } = await import('../../mcp/bridge.mjs?large').catch(() => import('../../mcp/bridge.mjs')), lines = [], socks = [];
  const server = net.createServer(s => {
    let buf = ''; socks.push(s); s.setEncoding('utf8'); s.on('error', () => {});
    s.on('data', d => { buf += d; for (let i; (i = buf.indexOf('\n')) >= 0; buf = buf.slice(i + 1)) { const l = buf.slice(0, i), m = JSON.parse(l); lines.push(Buffer.byteLength(l)); for (const x of m.items ?? [m]) s.write(JSON.stringify({ id: x.id, ok: true, result: { pid: 1, instance: 'x', multi: true, n: x.text?.length } }) + '\n'); } });
  });
  await new Promise(r => server.listen(PIPE, r));
  const b = new Bridge(), ask = n => b.request('batch', { text: 'é'.repeat(n) }).then(r => r.n, e => e.message);
  try {
    const [big, a, c, d] = await Promise.all([ask(5e6), ask(2e6), ask(2.5e6), ask(10)]);
    assert.match(big, /would carry 9\.5 MB, and the game takes 8 MB.*Nothing was sent/);
    assert.deepEqual([a, c, d], [2e6, 2.5e6, 10]);
    assert.ok(lines.every(n => n <= 8 << 20), lines.join());
    assert.match(await ask(5e6), /Nothing was sent/);
  } finally { b.close(); for (const s of socks) s.destroy(); server.close(); if (was === undefined) delete process.env.AUTEUR_PIPE; else process.env.AUTEUR_PIPE = was; }
});
