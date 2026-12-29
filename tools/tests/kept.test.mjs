// What is built from the knowledge is kept for the next program (mcp/knowledge/kept.mjs): the answers are those of one that
// builds everything itself, and nothing kept outlives a change of the files it was made from.
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { keep, keptOf, keyOf } from '../../mcp/knowledge/kept.mjs';

const root = path.resolve(import.meta.dirname, '../..');
const folder = t => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-kept-test-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true })); return dir; };

test('any change of a program or of the data gives another key, and what changed under a running process gives none', t => {
  const dir = folder(t), put = (name, text) => { fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true }); fs.writeFileSync(path.join(dir, name), text); };
  put('a.mjs', 'one'); put('data/facts.json', '{}');
  const later = Date.now() + 60000, first = keyOf(dir, later);
  assert.equal(keyOf(dir, later), first);
  put('a.mjs', 'two'); const second = keyOf(dir, later);
  fs.utimesSync(path.join(dir, 'data/facts.json'), new Date(1e12), new Date(1e12)); const third = keyOf(dir, later);
  put('b.mjs', ''); const fourth = keyOf(dir, later);
  assert.equal(new Set([first, second, third, fourth]).size, 4);
  put('b.mjs', 'x');
  assert.equal(keyOf(dir, Date.now() - 60000), null);
});

test('what cannot be read is not there, and without a key nothing is kept', t => {
  const dir = folder(t), made = { post: new Map([['car', [1, 2]]]), tokens: ['car'] };
  assert.deepEqual(keep('x', made, { dir, of: 'k' }), made);
  assert.deepEqual(keptOf('x', { dir, of: 'k' }), made);
  assert.equal(keptOf('x', { dir, of: 'other' }), undefined);
  const [file] = fs.readdirSync(dir); fs.truncateSync(path.join(dir, file), 9);
  assert.equal(keptOf('x', { dir, of: 'k' }), undefined);
  keep('y', made, { dir, of: null }); assert.equal(fs.readdirSync(dir).length, 1);
});

test('the first program, the next one and one that keeps nothing answer the same', t => {
  const TEMP = folder(t);
  const code = `const K = await import('./mcp/knowledge/index.mjs'), { rankApi } = await import('./mcp/knowledge/api_search.mjs'); await K.ready();
    const out = []; for (const q of ['paint the car red', 'put jason on the wing', 'police car', 'old woman', 'follow him', 'a dolphin', 'enter car', 'explode it']) out.push(rankApi(q).map(x => [x.a.name, x.score]), K.search(q, { limit: 12 }), K.callsForThings(q));
    const { Natives } = await import('./mcp/natives.mjs'), natives = new Natives(); natives.load();
    for (const q of ['open vehicle door', 'ped speech', 'put a hat on']) out.push(natives.look(q).map(h => [h.item.name, h.missing]));
    console.log(JSON.stringify(out));`;
  const ask = more => execFileSync(process.execPath, ['--input-type=module', '-e', code], { cwd: root, windowsHide: true, encoding: 'utf8', maxBuffer: 1 << 28, env: { ...process.env, TEMP, TMP: TEMP, TMPDIR: TEMP, ...more } });
  const own = ask({ AUTEUR_KEPT: '0' });
  assert.ok(!fs.existsSync(path.join(TEMP, 'auteur-kept')) && own.length > 5000);
  assert.ok(ask() === own, 'the first program');
  const files = fs.readdirSync(path.join(TEMP, 'auteur-kept'));
  for (const name of ['phrases-', 'index-', 'nouns-', 'natives-']) assert.ok(files.some(f => f.startsWith(name)), name + ' is not among ' + files.join());
  assert.ok(ask() === own, 'the next program');
});
