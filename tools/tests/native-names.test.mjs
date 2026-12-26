// The names ViceHook gave natives without one (native-names.json) reach the language, and take no name away.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Natives } from '../../mcp/natives.mjs';

const data = new URL('../../upstream/vicehook/data/', import.meta.url), read = f => JSON.parse(fs.readFileSync(new URL(f, data), 'utf8'));
const given = read('native-names.json').names, own = read('natives-1794606036.json').natives;
const db = new Natives();
assert.ok(db.load(1794606036));

test('every name ViceHook gives finds its native, unless another native has that name', () => {
  const lost = given.filter(x => { const n = db.find(x.name); return !n || BigInt(n.id) !== BigInt(x.id); });
  for (const x of lost) assert.ok(db.find(x.name), x.name + ' is not found');
  assert.ok(lost.length < given.length / 50, `${lost.length} of ${given.length} belong to another native: ${lost.slice(0, 5).map(x => x.name)}`);
});
test('every name of its database still finds the same native', () => {
  for (const [name, n] of Object.entries(own)) { const got = db.find(name); assert.ok(got && BigInt(got.id) === BigInt(n.id), name); }
});
test('a name found wrong stays usable and says so', () => {
  const x = given.find(x => x.was && own[x.was]), n = db.find(x.was);
  assert.equal(BigInt(n.id), BigInt(x.id)); assert.equal(db.find(x.name), n); assert.match(n.note, /wrong/);
});
test('without the file nothing changes', () => {
  const dir = fs.mkdtempSync(new URL('../../build/names-', import.meta.url)), was = process.env.AUTEUR_NATIVES;
  try {
    fs.copyFileSync(new URL('natives-1794606036.json', data), dir + '/natives-1794606036.json');
    process.env.AUTEUR_NATIVES = dir + '/natives-1794606036.json';
    const bare = new Natives(); assert.ok(bare.load(1794606036)); assert.equal(bare.list.length, db.list.length);
    assert.equal(bare.find('PLAYER_PED_ID').id, db.find('PLAYER_PED_ID').id);
  } finally { if (was === undefined) delete process.env.AUTEUR_NATIVES; else process.env.AUTEUR_NATIVES = was; fs.rmSync(dir, { recursive: true, force: true }); }
});
