// How a script's native calls become cells for the game: named buffers, their values passed on, and places in memory.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Natives, buildCalls, joaat, modelKey, hex } from '../../mcp/natives.mjs';

const natives = new Natives(), skip = !natives.load() && 'no native catalogue in this checkout';
const cells = calls => buildCalls(natives, calls).steps.map(s => s.args);
const why = calls => { try { cells(calls); return 'accepted'; } catch (e) { return e.message; } };

test('a value a native wrote can be passed on in the same batch', { skip }, () => {
  const [open, close, clear] = cells([
    { name: 'OPEN_SEQUENCE_TASK', args: [{ buf: 8, name: 's' }] },
    { name: 'CLOSE_SEQUENCE_TASK', args: [{ use: 's', as: 'i32' }] },
    { name: 'CLEAR_SEQUENCE_TASK', args: [{ use: 's' }] },
  ]);
  assert.deepEqual(open, [{ buf: 8, name: 's' }]);
  assert.deepEqual(close, [{ use: 's', offset: 0, as: 'i32' }]);
  assert.deepEqual(clear, [{ use: 's', offset: 0 }]);
});

test('the value must fit in the buffer and in one cell', { skip }, () => {
  const open = { name: 'OPEN_SEQUENCE_TASK', args: [{ buf: 8, name: 's' }] }, close = use => ({ name: 'CLOSE_SEQUENCE_TASK', args: [use] });
  assert.match(why([open, close({ use: 's', as: 'vector3' })]), /as is the type of the value/);
  assert.match(why([open, close({ use: 's', as: 'i32', offset: 6 })]), /offset must be an integer in 0\.\.4/);
  assert.match(why([open, close({ use: 'other', as: 'i32' })]), /unknown buffer other/);
});

test('a number where the scripts always give a place in memory is refused, with what to write instead', { skip }, () => {
  for (const arg of [0, '0x0', 1, false]) assert.match(why([{ name: 'OPEN_SEQUENCE_TASK', args: [arg] }]), /is a place in memory .*buf: 8/, String(arg));
  assert.equal(why([{ name: 'OPEN_SEQUENCE_TASK', args: [0], unsafe: true }]), 'accepted');
  assert.equal(why([{ name: 'OPEN_SEQUENCE_TASK', args: [{ buf: 8 }] }]), 'accepted');
  assert.equal(why([{ name: 'OPEN_SEQUENCE_TASK', args: ['0x7ff612345678'] }]), 'accepted');
});

test('what the language itself passes is still accepted', { skip }, () => {
  assert.equal(why([{ name: 'TASK_ENTER_COVER', args: Array(16).fill('0x0') }]), 'accepted');
  assert.equal(why([{ name: 'TASK_SHOOT_WITH_WEAPON', args: ['player', { struct: { 0: ['i32', 1] }, size: 0x80 }] }]), 'accepted');
  assert.equal(why([{ name: 'GET_ENTITY_COORDS', args: ['player', false] }]), 'accepted');
});

test('a list is laid out as the game\'s scripts lay one out: 8 past a multiple of 16, count at 8, size of an entry at 16, entries from 40', { skip }, () => {
  const entry = n => ({ size: 32, struct: { 0: ['i32', n], 16: ['vector3', [1, 2, 3]] } });
  const [[block]] = cells([{ name: '_ROPE_CREATE', args: [{ size: 16, struct: { 8: ['ptr', { list: [entry(7), entry(8)] }] } }] }]);
  const list = block.struct[0][2];
  assert.equal(block.struct[0][0], 8);
  assert.equal(list.offset, 8);              // the address handed over stands 8 past the start of the block
  assert.equal(list.size, 48 + 2 * 32);
  const at = o => list.struct.find(f => f[0] === o + list.offset);
  assert.deepEqual([at(8)[2], at(16)[2]], [2, 32]);
  assert.deepEqual([at(40)[1], at(72)[1]], ['inline', 'inline']);
  assert.deepEqual(at(40)[2].struct[0], [0, 'i32', 7]);
  assert.deepEqual(at(72)[2].struct[0], [0, 'i32', 8]);
});

test('a list of plain values, and lists that cannot be laid out', { skip }, () => {
  const make = list => why([{ name: '_ROPE_CREATE', args: [{ size: 16, struct: { 8: ['ptr', { list }] } }] }]);
  assert.equal(make([['i32', 1], ['i32', 2]]), 'accepted');
  assert.match(make([]), /1\.\.256 entries/);
  assert.match(make(['x']), /an entry of a list is/);
  assert.match(make([{ size: 16, struct: { 0: ['i32', 1] } }, { size: 32, struct: { 0: ['i32', 1] } }]), /same size/);
});

test('an address can stand some bytes into its block, never past it', { skip }, () => {
  const make = offset => why([{ name: '_ROPE_CREATE', args: [{ size: 32, struct: { 16: ['i32', 1] }, offset }] }]);
  assert.equal(make(16), 'accepted');
  assert.match(make(32), /offset must be an integer in 0\.\.31/);
  assert.match(make(-1), /offset must be an integer/);
});

test('a model is known by the 64-bit key of its name, written plainly or as { model }', { skip }, () => {
  const key = hex(modelKey('cargobob'));
  for (const args of [['cargobob'], [{ model: 'cargobob' }], { model: 'cargobob' }]) assert.deepEqual(cells([{ name: 'IS_MODEL_VALID', args }]), [[key]], JSON.stringify(args));
  assert.deepEqual(cells([{ name: 'REQUEST_MODEL', args: ['cargobob', false] }]), [[key, 0]]);
  assert.deepEqual(cells([{ name: 'REQUEST_MODEL', args: ['0x65A46D35B8A9CFAD', false] }]), [['0x65A46D35B8A9CFAD', 0]]);
  // a name where no model goes stays the game's 32-bit hash
  assert.deepEqual(cells([{ name: '_SET_LENS_MODEL_OF_CAM', args: [1, 'default_lens_models', 'a_lens'] }])[0].slice(1), [joaat('default_lens_models'), joaat('a_lens')]);
  assert.deepEqual(cells([{ name: '_PRELOAD_MOD_ITEM_ASSET', args: ['cmn_towhook_large_01'] }]), [[joaat('cmn_towhook_large_01')]]);
});

test('a point on a circle is worked out in the game, from the place and the thing that goes round it', { skip }, () => {
  const go = to => [{ name: 'TASK_GO_TO_COORD_ANY_MEANS', args: ['0x1:0x2', to, 1, 'none', false, 0, -1] }];
  const [a] = cells(go({ circle: [10, 20, 30], of: '0x1:0x2', radiusM: 5 })), spec = { at: [10, 20, 30], of: ['0x1', '0x2'], r: 5, ahead: 40, up: 0 };
  assert.deepEqual(a.slice(2, 4), [{ circle: spec, part: 0 }, { circle: spec, part: 1 }]);
  const [b] = cells(go({ circle: '0x3:0x4', of: '0x1:0x2', radiusM: 5, aheadDeg: -30, up: 2 }));
  assert.deepEqual(b[2].circle, { round: ['0x3', '0x4'], of: ['0x1', '0x2'], r: 5, ahead: -30, up: 2 });
  assert.match(why(go({ circle: [0, 0, 0], of: '0x1:0x2', radiusM: 0 })), /radiusM is 0 to 5000/);
  assert.match(why(go({ circle: [0, 0], of: '0x1:0x2', radiusM: 5 })), /circle is an entity or \[x, y, z\]/);
  assert.match(why(go({ circle: [0, 0, 0], of: '0x1:0x2', radiusM: 5, speed: 3 })), /a circle has no speed/);
});
