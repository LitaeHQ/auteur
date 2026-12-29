// node --test tools/tests/look-colours.test.mjs
// Color, print and length of the pieces of a Look: the words, the nearest piece when none is all of it, the shops'
// catalogue, and requests in plain words. A small made-up file stands in for the generated one; the last tests read the
// real file where it is.
import test from 'node:test';
import assert from 'node:assert/strict';
import { lookParts, looksOf, wearsOf, piecesOf, meaning, filterOf, fitting, withLook, askedLook, shopLook, keyOf } from '../../mcp/knowledge/look_parts.mjs';
import { qualifiers, placeOf, sleevesOf, say } from '../../mcp/knowledge/garment_words.mjs';
import { install as looksModule } from '../../mcp/lang/modules/look_parts.mjs';
import { install as wardrobeModule } from '../../mcp/lang/modules/wardrobe.mjs';
import { measure, namesOf } from '../data/garment-looks.mjs';
import { kitFades } from '../lib/ped-files.mjs';
import { printOf } from '../data/garment-prints.mjs';

const garments = [['jacket', 'rain coat'], ['shirt', 'dress shirt'], ['trousers', 'jeans'], ['shorts', 'jeans shorts'], ['shoes', 'sneakers'], ['hat', 'cap'], ['dress', 'dress'], ['jacket', 'cardigan'], ['hair', 'bob']];
const looks = [['blue', '', 'plain', '#2040a0', 1.1, 2], ['white', 'red', 'striped', '#f0f0f0', 0.1, 0.8], ['~blue', '', 'plain', '#304060', 2], ['blue', '', 'plain', '#304060', 0.4], ['white', '', 'plain', '#ffffff'], ['navy', '', 'logo', '#101840'],
  ['black', '', 'floral', '#101010', 0.4, 0], ['red', '', 'plain', '#701020', 0.5, 2], [], ['black', '', 'plain', '#101010', 0.05, 2], ['black', '', 'plain', '#101010', 2]];
//               0 blue rain coat  1 striped shirt 2 jeans  3 shorts 4 sneakers 5 navy cap 6 floral dress 7 red cardigan 8 hair 9 black shirt 10 black jeans
const pieces = [[0, 0], [1, 1], [2, 2], [3, 3], [4, 4], [5, 5], [6, 6], [7, 7], [8, 8], [1, 9], [2, 10]];
const file = { build: 1, garments, looks, pieces, shop: { '0000000A': 1, '0000000B': 7, '0000000C': 9 }, models: {
  [keyOf('model_a')]: '000000010.1.2.4 000000021.2.4.5 000000036.8 000000049.a', [keyOf('model_b')]: '000000117.9.2 000000121.3 00000013*' } };
const use = () => lookParts(file);
use();
const ids = (model, has) => fitting(model, filterOf({ has })).hits;

test('a color, a print and a length are asked of the same piece', () => {
  assert.deepEqual(ids('model_a', 'striped shirt'), [0, 1]);
  assert.deepEqual(ids('model_a', 'striped shirt, short sleeves'), [0, 1]);
  assert.deepEqual(ids('model_a', 'long sleeved striped shirt'), []);
  assert.deepEqual(ids('model_a', 'white sneakers and a blue cap'), [1]);   // the files' navy is a blue
  assert.deepEqual(ids('model_a', 'black cap'), []);
  assert.deepEqual(ids('model_a', 'long blue coat'), [0]);
  assert.deepEqual(ids('model_a', 'short flowery dress'), [2]);
  assert.deepEqual(ids('model_a', 'red and white shirt'), [0, 1]);          // one shirt of two colors
  assert.deepEqual(ids('model_a', 'jeans'), [0, 1, 3]);
  assert.deepEqual(ids('model_b', 'jeans'), [0]);                           // jeans shorts are shorts
});

test('a color alone is about most of the clothes, and the most of it comes first', () => {
  assert.deepEqual(ids('model_a', 'black'), [2, 3]);
  assert.deepEqual(ids('model_b', 'black'), []);                            // one piece of three
  assert.deepEqual(ids('model_a', 'blue'), [0, 1]);
});

test('what no piece is all of names the nearest and what it misses', () => {
  const f = filterOf({ has: 'long red coat' });
  assert.deepEqual(f.none.map(n => [n.nearest, n.missing]), [['red cardigan (to mid-thigh)', ['long']]]);
  const notes = [], rows = withLook([{ id: 'model_a' }, { id: 'model_b' }], { has: 'long red coat' }, s => notes.push(s));
  assert.deepEqual(rows.map(r => [r.id, r.fittingLooks, r.missing]), [['model_b', [0], ['long']]]);
  assert.match(notes.join(), /No Look of the game has "long red coat"/);
  assert.equal(filterOf({ has: 'blue coat' }).none, undefined);
});

test('what is not known is not said to be so', () => {
  const [hair] = looksOf('model_a')[2].parts.filter(p => p.class === 'hair');
  assert.equal(piecesOf({ parts: [hair] })[0].colour, null);
  assert.equal(qualifiers('red hair').asks[0].ok(hair), null);
  assert.match(piecesOf(looksOf('model_a')[0])[2].colourFrom, /worked out/);
  assert.match(piecesOf(looksOf('model_a')[0])[1].colourFrom, /game's own/);
  assert.match(meaning('spaceship').why, /no piece/);
  assert.equal(printOf('0123456789abcdef'), undefined);                    // a picture nobody has looked at
});

test('words are taken apart, and put together again', () => {
  const words = t => { const q = qualifiers(t); return [q.rest, ...q.asks.map(a => a.word)]; };
  assert.deepEqual(words('a long red coat'), ['coat', 'red', 'long']);
  assert.deepEqual(words('short pants'), ['short pants']);                   // a kind of its own
  assert.deepEqual(words('dark blue jeans'), ['jeans', 'dark blue']);
  assert.deepEqual(words('knee length skirt'), ['skirt', 'to the knee']);
  assert.deepEqual(words('three-quarter sleeve top'), ['top', 'three-quarter sleeves']);
  assert.equal(say({ class: 'shirt', name: 'shirt', colour: 'red', print: 'checked', leg: 0.1, sleeve: 0.9 }), 'red checked shirt (short sleeves)');
  assert.deepEqual([placeOf({ class: 'jacket', leg: 1 }), placeOf({ class: 'skirt', leg: 0.3 }), sleevesOf({ class: 'shirt', sleeve: 1.5 }), sleevesOf({ class: 'hat', sleeve: 1.5 })], ['knee', 'thigh', 'three-quarter', null]);
  assert.deepEqual(wearsOf(looksOf('model_a')[0]).jacket, 'blue rain coat (to the knee)');
});

test('find reads a request about clothes and leaves others alone', () => {
  assert.deepEqual(askedLook('a woman in a long red coat'), { has: ['long red coat'], lacks: [], rest: 'a woman' });
  assert.deepEqual(askedLook('man in a striped shirt, short sleeves').has, ['striped shirt with short sleeves']);
  assert.deepEqual(askedLook('someone in black and white').has, ['black & white']);
  for (const q of ['a woman in a red car', 'red car', 'people in washington beach']) assert.equal(askedLook(q), null, q);
});

class GtaError extends Error {} class GameError extends Error {}
const looksCalls = () => looksModule({ req: async () => { throw new GameError('the game is not running'); }, GtaError, GameError, handleOf: async p => p, E: { resolve: async (_, id) => ({ id }) }, globals: { facts: { query: async (_, o) => withLook([{ id: 'model_a' }, { id: 'model_b' }], o.look) } } }).into.looks;
test('looks.pieces, looks.query and looks.find answer with the game closed', async () => {
  const L = looksCalls(), p = await L.pieces('model_a', 0);
  assert.deepEqual(p.map(x => x.says), ['blue rain coat (to the knee)', 'white and red striped dress shirt (short sleeves)', 'blue jeans', 'white sneakers']);
  assert.deepEqual([p[0].rgb, p[0].hem, p[0].sleeves, p[1].second], ['#2040a0', 'knee', 'long', 'red']);
  await assert.rejects(L.pieces('model_a', 9), /no Look 9/);
  await assert.rejects(L.pieces('model_b', 2), /list no pieces/);
  const q = await L.query('model_b', { has: 'long red coat' });
  assert.deepEqual([q.looks.length, q.decided, q.nearest.map(x => x.index)], [0, true, [0]]);
  assert.match(q.reason, /nearest: red cardigan/);
  const f = await L.find({ has: 'long red coat' });
  assert.deepEqual([f.models.length, f.nearest[0].model], [0, 'model_b']);
});

test('wardrobe.find sees what the files know of a shop piece', async () => {
  use();
  const rec = (id, name, cls, colourName) => ({ kind: 'clothing', id, name, class: cls, type: cls, tags: [cls, colourName], colourName });
  const all = [rec('0x0000000A', 'Beach Shirt (Red & White)', 'shirt', 'red'), rec('0x0000000B', 'Grandpa Cardigan', 'jacket', 'red'), rec('0x0000000C', 'Office Shirt', 'shirt', 'white'), rec('0x0000000D', 'Plaid Shirt', 'shirt', 'blue'), rec('0x0000000E', 'Long Sleeve Shrug', 'jacket', 'black')], notes = [];
  const W = wardrobeModule({ req: async () => ({}), GtaError, Entity: class {}, know: async () => ({ all: k => (k === 'clothing' ? all : []), get: () => null }), log: s => notes.push(s), E: {} }).into.wardrobe;
  const names = async q => (await W.find(q)).map(r => r.name);
  assert.deepEqual(await names('striped shirt, short sleeves'), ['Beach Shirt (Red & White)']);
  assert.deepEqual(await names('checked shirt'), ['Plaid Shirt']);                  // by its name: the files do not list it
  assert.deepEqual(await names('white shirt'), ['Beach Shirt (Red & White)']);      // the list calls the black one white
  assert.deepEqual(await names('black shirt'), ['Office Shirt']);
  const coat = await W.find('long red coat');
  assert.deepEqual([coat.matched, coat[0].name, coat[0].missing, coat[0].looks], [0, 'Grandpa Cardigan', ['long'], 'red jacket (to mid-thigh)']);
  assert.equal(shopLook('0x0000000D', 'shirt'), null);
});

test('a color is named by what it looks like, one between two by both', () => {
  const is = (rgb, ...names) => assert.deepEqual(namesOf(rgb).slice(0, names.length).sort(), names.sort(), rgb);
  for (const [rgb, name] of [['#000000', 'black'], ['#ffffff', 'white'], ['#c01010', 'red'], ['#1e5aa8', 'blue'], ['#422e23', 'brown'], ['#70c263', 'green'], ['#f0ff01', 'yellow'], ['#737373', 'grey']]) is(rgb, name);
  assert.ok(['black', 'navy'].every(w => namesOf('#1c2530').includes(w)));
  assert.ok(namesOf('#041936').includes('black'));                                // so dark that its blue is hardly seen
  assert.ok(!namesOf('#422e23').includes('purple'));                              // as the tags of some brown boots say
  // Asked by either name it is found.
  const cap = { class: 'hat', name: 'cap', colour: 'navy', also: ['black'] };
  assert.deepEqual(['navy cap', 'blue cap', 'black cap', 'red cap'].map(q => qualifiers(q).asks[0].ok(cap)), [true, true, true, false]);
});

test('how faded an outfit wears a piece is read from its kit file', () => {
  // A kit file of one outfit with two slots, 0xA and 0xB: the first is faded for two thirds by the one list, the second not.
  const b = Buffer.alloc(0x400), U = (o, v) => b.writeUInt32LE(v >>> 0, o), ref = (o, block, at = 0) => b.writeBigUInt64LE(BigInt(block) | BigInt(at) << 20n, o);
  const blocks = [[0xA9D57751, 80, 0x100], [0x100, 24, 0x180], [0x102, 48, 0x200], [5, 8, 0x280], [0x4a, 4, 0x2c0]];
  b.write('0DRP', 0, 'latin1'); b.writeBigUInt64LE(0x60n, 0x38); b.writeUInt16LE(blocks.length, 0x48);
  blocks.forEach(([type, size, at], i) => { U(0x60 + 16 * i, type); U(0x64 + 16 * i, size); b.writeBigUInt64LE(BigInt(at), 0x68 + 16 * i); });
  U(0x100, 0xF00D); ref(0x110, 2); b.writeUInt16LE(1, 0x118); ref(0x128, 3); b.writeUInt16LE(2, 0x130);
  U(0x180, 0x33045A8D); U(0x188, 2); ref(0x190, 4); U(0x280, 0xA); U(0x284, 0xB);
  U(0x200, 0xD0CB1E53); U(0x208, 2); ref(0x210, 5); U(0x218, 0xFC1147BD); U(0x220, 2); ref(0x228, 5, 2); b[0x2c2] = 170;
  assert.deepEqual([...kitFades(b)].map(([id, m]) => [id, [...m]]), [[0xF00D, [[0xA, 170 / 255]]]]);
});

test('a length is measured against the body', () => {
  // A tube round the legs of the female body from the hips down to z, and a sleeve along the arm.
  const tube = z => { const p = []; for (let i = 0; i <= 200; i++) for (const x of [-0.15, 0.15]) p.push(x, 0, 0.3 + (z - 0.3) * i / 200); return Float32Array.from(p); };
  const arm = to => { const p = []; for (let i = 0; i <= 60; i++) { const s = to * i / 60, [a, b, t] = s <= 1 ? [[0.157, 0.015, 0.376], [0.361, -0.013, 0.198], s] : [[0.361, -0.013, 0.198], [0.516, -0.161, 0.046], s - 1]; p.push(...a.map((v, k) => v + (b[k] - v) * t)); } return Float32Array.from(p); };
  assert.ok(Math.abs(measure('dress_f0_000', [tube(-0.51)]).leg - 1) <= 0.05);
  assert.ok(Math.abs(measure('dress_f0_000', [tube(-0.92)]).leg - 2) <= 0.05);
  assert.ok(Math.abs(measure('shirt_f0_000', [tube(-0.1), arm(2)]).sleeve - 2) <= 0.1);
  assert.ok(measure('shirt_f0_000', [tube(-0.1), arm(0.9)]).sleeve < 1.1);
  assert.equal(measure('dress_long_strap_f0_000', [tube(-0.92)]).sleeve, 0);        // a long dress, not long sleeves
});

// Requests as people make them, each with what every person given has to have on. test(pieces) reads the pieces' own fields.
const has = (cls, f = () => true) => ps => ps.some(p => [cls].flat().includes(p.class) && f(p));
const col = (...c) => p => [p.colour, p.second, ...(p.orCalled ?? [])].some(x => c.includes(x)), named = re => p => re.test(p.name), and = (...f) => x => f.every(g => g(x));
const TOPS = ['shirt', 'top', 'sweater', 'hoodie'], OUTER = ['jacket', 'vest'];
export const REQUESTS = [
  ['a woman in a long red coat', has('jacket', and(col('red'), p => p.hem === 'thigh')), 'female', 'long'],
  ['someone with white sneakers and a blue cap', and(has('shoes', and(col('white'), named(/sneaker/))), has('hat', and(col('blue', 'navy'), named(/cap/)))), null],
  ['man in a striped shirt, short sleeves', has('shirt', p => p.print === 'striped' && p.sleeves === 'short'), 'male'],
  ['a man in a grey suit', has('jacket', and(col('grey', 'silver'), named(/suit/))), 'male'],
  ['woman in a short floral dress', has('dress', p => ['floral', 'tropical'].includes(p.print) && p.hem === 'thigh'), 'female'],
  ['woman wearing a long black dress', has('dress', and(col('black'), p => ['calf', 'ankle'].includes(p.hem))), 'female'],
  ['somebody in a blue rain coat', has('jacket', and(col('blue', 'navy'), named(/rain/))), null],
  ['people with a white medical coat', has('jacket', and(col('white'), named(/medical/))), null],
  ['man in camouflage trousers', has('trousers', p => p.print === 'camouflage'), 'male'],
  ['a man with a brown cowboy hat', has('hat', and(col('brown'), named(/cowboy/))), 'male'],
  ['woman in blue jeans and a white t-shirt', and(has('trousers', and(col('blue', 'navy'), named(/jeans/))), has('top', and(col('white'), named(/t-shirt/)))), 'female'],
  ['guy in a hawaiian shirt', has(TOPS, p => ['tropical', 'floral'].includes(p.print)), 'male'],
  ['a man with a black suit jacket and a red tie', and(has('jacket', and(col('black'), named(/suit/))), has('tie', col('red'))), 'male'],
  ['a woman with a red skirt', has('skirt', col('red')), 'female'],
  ['woman with a knee length skirt', has('skirt', p => p.hem === 'knee'), 'female'],
  ['someone wearing a checked shirt', has('shirt', p => p.print === 'checked'), null],
  ['man in an orange hoodie', has('hoodie', col('orange')), 'male'],
  ['a man with a green jacket', has('jacket', col('green', 'olive')), 'male'],
  ['people with a hi-vis vest and a yellow hard hat', and(ps => ps.some(p => /hi-vis/.test(p.name)), has(['hat', 'helmet'], and(col('yellow', 'gold'), named(/safety helmet/)))), null],
  ['woman in a sleeveless white top', has('top', and(col('white'), p => p.sleeves === 'none')), 'female'],
  ['man in dark blue trousers', has('trousers', col('navy', 'blue')), 'male'],
  ['a man with brown boots and jeans', and(has('shoes', and(col('brown'), named(/boot/))), has('trousers', named(/jeans/))), 'male'],
  ['person with a pink dress', has('dress', col('pink')), null],
  ['woman wearing a leopard print top', has('top', p => p.print === 'animal'), 'female'],
  ['man with long sleeves and shorts', and(ps => ps.some(p => p.sleeves === 'long'), has('shorts')), 'male'],
  ['a man in a white shirt without a tie', and(has('shirt', col('white')), ps => !ps.some(p => p.class === 'tie')), 'male'],
];
test('plain requests give the right people, through find, looks.find and facts.peds', async t => {
  lookParts({ build: 0, garments: [], models: new Map() });
  const { default: fs } = await import('node:fs'), dir = new URL('../../mcp/knowledge/data/', import.meta.url), f = fs.existsSync(dir) && fs.readdirSync(dir).find(x => /^looks-\d+\.json$/.test(x));
  const raw = f && JSON.parse(fs.readFileSync(new URL(f, dir), 'utf8')), K = await import('../../mcp/knowledge/index.mjs');
  await K.ready();
  if (!raw?.pieces || !K.all('ped').length) { use(); return t.skip('not made on this machine: node tools/data/look-parts.mjs'); }
  lookParts(raw);
  try {
    const L = looksModule({ req: async () => { throw new GameError('closed'); }, GtaError, GameError, handleOf: async p => p, E: { resolve: async () => null }, globals: { facts: { query: async (_, o) => withLook(K.all('ped', { ...(o.query && { query: o.query }), ...o.where }), o.look) } } }).into.looks;
    const wrong = [], look = (id, i) => piecesOf(looksOf(id)[i]);
    for (const [q, fits, gender, lost] of REQUESTS) {
      const hits = K.search(q, { limit: 5, relax: true }).filter(h => h.kind === 'ped'), rows = K.all('ped', { query: q }).slice(0, 5), ask = askedLook(q);
      const found = await L.find({ has: ask.has, ...(ask.lacks.length && { lacks: ask.lacks }), ...(gender && { where: { gender } }), limit: 5 }), list = lost ? found.nearest : found.models;
      const ways = { find: hits.map(h => [h.id, h.looks[0]]), 'facts.peds': rows.map(r => [r.model || r.id, r.fittingLooks[0]]), 'looks.find': list.map(m => [m.model, m.looks[0].index]) };
      for (const [way, people] of Object.entries(ways)) {
        const bad = people.filter(([id, i]) => !fits(look(id, i)) || (gender && K.get('ped', id)?.gender !== gender));
        if (!people.length || bad.length) wrong.push(`${way}: ${q}: ${people.length ? bad.map(([id, i]) => `${id} ${i}: ${look(id, i).map(p => p.says).join(', ')}`).join(' | ') : 'nobody'}`);
      }
      if (lost && !(rows[0].missing.includes(lost) && found.none[0].missing.includes(lost))) wrong.push(`${q}: does not say that "${lost}" is missing`);
    }
    assert.deepEqual(wrong, []);
  } finally { use(); }
});
