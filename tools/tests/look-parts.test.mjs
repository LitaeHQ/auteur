// node --test tools/tests/look-parts.test.mjs
// What a Look consists of: reading the file, the words, with and without, what is not known. A small made-up file
// stands in for the generated one, so no game data is needed; the last test reads the real file where it is.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { lookParts, looksOf, wearsOf, meaning, filterOf, fitting, withLook, askedLook, keyOf } from '../../mcp/knowledge/look_parts.mjs';
import { install } from '../../mcp/lang/modules/look_parts.mjs';

const garments = [['hat', 'cap', '', 'cap'], ['hat', 'cowboy hat', '', 'hat'], ['jacket', 'suit jacket'], ['jacket', 'trench coat'], ['trousers', 'jeans', '', 'pants'], ['shirt', 'dress shirt', 'long sleeve'], ['glasses', 'aviators', '', 'sunglasses'], ['tie', 'tie'], ['shoes', 'sneakers', '', 'shoes'], ['jumpsuit', 'scuba suit']];
const file = { build: 1, garments, models: { [keyOf('model_a')]: '000000010.4.8 000000021.3.4.6 000000032.4.5.7 00000004*', [keyOf('model_b')]: '000000112.4.8 000000129' } };
lookParts(file);
const ids = (model, ask) => fitting(model, filterOf(ask)).hits;

test('a Look tells what it consists of, by kind', () => {
  assert.deepEqual(wearsOf(looksOf('model_a')[2]), { jacket: 'suit jacket', trousers: 'jeans', shirt: 'dress shirt (long sleeve)', tie: 'tie' });
  assert.equal(looksOf('model_a')[3].whole, true);
  assert.equal(looksOf('no_such_model'), null);
});

test('with and without, by kind, group, narrower name and everyday word', () => {
  assert.deepEqual(ids('model_a', { has: 'hat' }), [0, 1]);
  assert.deepEqual(ids('model_a', { has: ['hat', 'coat'] }), [1]);
  assert.deepEqual(ids('model_a', { has: ['hat', 'long coat'] }), [1]);
  assert.deepEqual(ids('model_a', { lacks: 'hat' }), [2]);
  assert.deepEqual(ids('model_a', { has: 'pants', lacks: ['glasses', 'tie'] }), [0]);
  assert.deepEqual(ids('model_a', { has: 'cap' }), [0]);           // not every hat
  assert.deepEqual(ids('model_a', { has: 'outerwear' }), [1, 2]);  // a group of the wardrobe
  assert.deepEqual(ids('model_a', { has: 'long sleeve' }), [2]);
  assert.deepEqual(ids('model_a', { has: 'sunglasses' }), [1]);
  assert.deepEqual(ids('model_b', { has: 'suit' }), [0]);          // a scuba suit is no suit
  assert.deepEqual(ids('model_a', { has: 'trainers' }), [0]);
});

test('a Look whose pieces are not known fits neither with nor without, and is counted', () => {
  assert.equal(fitting('model_a', filterOf({ lacks: 'hat' })).unknown, 1);
  assert.equal(fitting('model_a', filterOf({ has: 'hat' })).unknown, 1);
});

test('what can not be decided says why', () => {
  assert.match(meaning('red hat').why, /not its colour.*"hat"/);
  assert.match(meaning('spaceship').why, /no piece the game's files name/);
  assert.match(filterOf({ has: ['hat', 'spaceship'] }).undecided, /spaceship/);
  assert.throws(() => withLook([{ id: 'model_a' }], { has: undefined }), /has: undefined/);
  assert.throws(() => withLook([{ id: 'model_a' }], {}), /has and lacks/);
  assert.throws(() => withLook([{ id: 'model_a' }], 'hat'), /look is/);
});

test('find reads a request about people, and leaves other requests alone', () => {
  assert.deepEqual(askedLook('which character has a look with a hat and a long coat'), { has: ['hat', 'long coat'], lacks: [], rest: 'which character' });
  const w = askedLook('woman with a cowboy hat without glasses');
  assert.deepEqual([w.has, w.lacks, w.rest], [['cowboy hat'], ['glasses'], 'woman']);
  for (const q of ['car with a spoiler', 'a man', 'house in vice beach', 'police in washington beach']) assert.equal(askedLook(q), null, q);
});

const session = live => {
  class GtaError extends Error {} class GameError extends Error {}
  const req = async (op, { model, ped }) => { if (!live) throw new GameError('the game is not running'); return { ok: true, state: 'verified', value: { model: model ?? '0x' + keyOf('model_a'), looks: live(model ?? ped) } }; };
  const rows = [{ kind: 'ped', id: 'model_a', name: 'A' }, { kind: 'ped', id: 'model_b', name: 'B' }];
  return install({ req, GtaError, GameError, handleOf: async p => p, know: async () => null, E: { resolve: async (_, id) => ({ id }) }, globals: { facts: { query: async (_, o) => withLook(rows, o.look) } } }).into.looks;
};

test('with the game closed a model\'s Looks come from the files, and say so', async () => {
  const looks = session(null), l = await looks.list('model_a');
  assert.equal(l.state, 'from files');
  assert.deepEqual(l.value.parts.unknown, [3]);
  assert.equal(l.value.looks[0].wears.hat, 'cap');
  const q = await looks.query('model_a', { has: 'hat', lacks: 'glasses' });
  assert.deepEqual([q.decided, q.looks.map(x => x.index), q.unknown, q.of], [true, [0], 1, 4]);
  await assert.rejects(looks.list('no_such_model'), /not running|no_such_model/);
});

test('a live list is joined by the id of a Look, not by its place', async () => {
  const looks = session(() => [{ index: 0, id: '0x00000003' }, { index: 1, id: '0x00000099' }, { index: 2, id: '0x1' }]);
  const l = (await looks.list('0x1:0x2')).value;
  assert.deepEqual(l.looks.map(x => x.wears && Object.keys(x.wears)), [['jacket', 'trousers', 'shirt', 'tie'], null, ['hat', 'trousers', 'shoes']]);
  const q = await looks.query('0x1:0x2', { lacks: 'hat' });
  assert.deepEqual([q.looks.map(x => x.index), q.unknownLooks], [[0], [1]]);
});

test('Looks nothing is known about are not decided; a word nobody knows neither', async () => {
  const none = session(() => [{ index: 0, id: '0x99' }]);
  const q = await none.query('0x1:0x2', { has: 'hat' });
  assert.equal(q.decided, false);
  assert.match(q.reason, /wear one/);
  assert.equal((await none.query('0x1:0x2')).decided, true);  // nothing asked of the pieces
  assert.match((await session(null).query('model_a', { has: 'red hat' })).reason, /colour/);
});

test('looks.find names the characters, the best share first', async () => {
  const r = await session(null).find({ has: 'suit', lacks: 'hat' });
  assert.deepEqual(r.models.map(m => [m.model, m.matching, m.of, m.looks[0].index]), [['model_b', 1, 2, 0], ['model_a', 1, 4, 2]]);
  const none = await session(null).find({ has: ['cap', 'tie'] });
  assert.deepEqual([none.matched, none.decided, none.alone], [0, true, { cap: 1, tie: 1 }]);
  await assert.rejects(session(null).find({}), /has or lacks/);
});

test('the generated file holds every model and reads fast', t => {
  const dir = new URL('../../mcp/knowledge/data/', import.meta.url), f = fs.existsSync(dir) && fs.readdirSync(dir).find(x => /^looks-\d+\.json$/.test(x));
  if (!f) return t.skip('not made on this machine: node tools/data/look-parts.mjs');
  const t0 = process.cpuUsage(), raw = JSON.parse(fs.readFileSync(new URL(f, dir), 'utf8'));
  lookParts(raw);
  const used = process.cpuUsage(t0), ms = (used.user + used.system) / 1000, D = lookParts();
  assert.ok(D.models.size > 2700 && ms < 500, `${D.models.size} models in ${ms.toFixed(0)} ms`);
  for (const model of ['cs_brian_heder', 'player_story000_00', 's_m_x_aa_securityguard_00']) assert.ok(looksOf(model).filter(l => !l.whole).every(l => l.parts.length && l.parts.every(Boolean)), model);
  lookParts(file);
});
