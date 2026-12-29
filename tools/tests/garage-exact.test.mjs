// vehicle.paint with exact: an order that does not take is taken back on every way out, and the answer says
// "verified" only when the colour the body follows was written. The game is a stand-in that answers as the addon does.
import test from 'node:test';
import assert from 'node:assert/strict';
import { install, api } from '../../mcp/lang/modules/garage.mjs';

const PRIMARY = '0xFDB508CB', UNDER = '0xACE68306', PAINTS = ['0xC1000001:#4EC553', '0xC1000002:#CA3DCC', '0xC1000003:#FFFFFF'];
function garage({ filled = true, matches = true, body = 3, left = 0, fit = null, restored = {}, endsAfterFit = false, under = null, sticks = false, fender = null, doors = null } = {}) {
  let ended = false;
  const orders = [], sizes = [];
  let own = false, item = '0xC1000003';
  const answers = {
    'garage.catalog': () => ({ value: { paintsIn: { [PRIMARY]: PAINTS } } }),
    'garage.inspect': () => ({ value: { slots: [{ slot: PRIMARY, item }, ...(under === null ? [] : [{ slot: UNDER, item: under }]), ...(fender ? [{ slot: '0x15C4CA9B', item: fender, ownColour: true }, { slot: '0x4FD7AD01', item: '0x1771567A', ownColour: true }] : []), ...(doors ? [{ slot: '0x00137DC6', item: doors, ownColour: true }] : [])] } }),
    // Every fit of a request is answered, as the addon does it; one that did not take makes the whole answer partial.
    'garage.fit': ({ fits }) => {
      sizes.push(fits.length);
      if (fit && fits[0].slot !== UNDER) return fit;
      const done = fits.map(f => {
        if (f.slot === UNDER) { if (!sticks) under = f.item ?? '0x00000000'; return { slot: UNDER, took: !sticks, after: under }; }
        item = f.item; ended = endsAfterFit;
        return { slot: PRIMARY, item, took: true, after: item };
      });
      return { state: done.every(f => f.took) ? 'verified' : 'partial', value: { fits: done } };
    },
    'garage.restore': ({ snapshot }) => ({ state: restored.state ?? 'verified', reason: restored.reason, value: { fits: [], exact: snapshot?.exact ?? null } }),
    'paint.exact': p => {
      orders.push(p.do);
      if (ended) throw new Error('the script ended');
      if (p.do === 'set') own = true;
      if (p.do === 'clear') own = false;
      const held = own && filled && matches;
      return { value: { own, fills: filled ? 1 : 0, coatsPainted: held ? 3 : 0, bodyPainted: held ? body : 0, left, matching: held ? 3 : 0, stored: [0, 255, 134], holds: [0, 255, 192], kept: p.do === 'keep', inMemory: held ? [[0, 255, 134]] : [] } };
    },
  };
  const ctx = {
    req: async (op, params) => ({ ok: true, state: 'verified', warnings: [], ...answers[op](params) }),
    handleOf: async () => '0x1', GtaError: Error, sleep: async ms => { ahead += ms; }, files: {}, E: {},
  };
  const made = install(ctx), paint = find(made, 'paint'), restore = find(made, 'restore');
  return { orders, fitted: () => sizes, own: () => own, under: () => under, paint: (...a) => paint.call({ handle: '0x1' }, ...a), restore: (...a) => restore.call({ handle: '0x1' }, ...a) };
}
// A sleep only moves the clock on: the paint waits three seconds for an answer that never comes.
let ahead = 0; const now = Date.now; Date.now = () => now() + ahead; test.after(() => { Date.now = now; });
function find(o, name, depth = 0) {
  if (!o || typeof o !== 'object' || depth > 4) return null;
  if (typeof o[name] === 'function') return o[name];
  for (const v of Object.values(o)) { const f = find(v, name, depth + 1); if (f) return f; }
  return null;
}

test('a colour the body follows is verified, and keeps its order', async () => {
  const g = garage(), r = await g.paint('#00FFC0', { exact: true });
  assert.equal(r.state, 'verified');
  assert.equal(r.reason, undefined);
  assert.equal(g.own(), true);
  assert.equal(r.value.layers[0].item, '0xC1000001');
  assert.deepEqual(r.value.exact.stored, [0, 255, 134]);
});
test('written, but not where the body takes its colour from: partial, with the reason', async () => {
  const g = garage({ body: 0 }), r = await g.paint('#00FFC0', { exact: true });
  assert.equal(r.state, 'partial');
  assert.match(r.reason, /may still look like/);
});
test('a part of the car kept the paint under it: partial, and says how many places', async () => {
  const g = garage({ left: 2 }), r = await g.paint('#00FFC0', { exact: true });
  assert.equal(r.state, 'partial');
  assert.match(r.reason, /2 places/);
});
test('no coat with the base colour: failed, and the order is taken back', async () => {
  const g = garage({ matches: false }), r = await g.paint('#00FFC0', { exact: true });
  assert.equal(r.state, 'failed');
  assert.match(r.reason, /taken back/);
  assert.equal(g.own(), false);
});
test('the game did not work the paint out: failed, and the order is taken back', async () => {
  const g = garage({ filled: false }), r = await g.paint('#00FFC0', { exact: true });
  assert.equal(r.state, 'failed');
  assert.equal(g.own(), false);
});
test('the paint under it is refused: the error is told, and the order is taken back', async () => {
  const g = garage({ fit: { ok: false, state: 'failed', reason: 'the vehicle is gone' } });
  await assert.rejects(g.paint('#00FFC0', { exact: true }), /the vehicle is gone/);
  assert.equal(g.own(), false);
  assert.equal(g.orders.at(-1), 'clear');
});
test('restore puts an exact colour back, and is verified when the whole car has it', async () => {
  const g = garage(), r = await g.restore({ slots: {}, exact: [0, 255, 192] });
  assert.equal(r.state, 'verified');
  assert.equal(g.own(), true);
  assert.equal(r.value.exact.colour, '#00FFC0');
});
test('restore is partial when the exact colour does not come back, says which and why, and leaves no order', async () => {
  const g = garage({ filled: false }), r = await g.restore({ slots: {}, exact: [0, 255, 192] });
  assert.equal(r.state, 'partial');
  assert.equal(r.ok, false);
  assert.match(r.reason, /#00FFC0 of the snapshot is not back: the game has not worked the paint out/);
  assert.equal(g.own(), false);
});
test('restore is partial when a part of the car kept the paint under it', async () => {
  const g = garage({ left: 2 }), r = await g.restore({ slots: {}, exact: [0, 255, 192] });
  assert.equal(r.state, 'partial');
  assert.match(r.reason, /2 places/);
});
test('restore keeps the reason of the parts beside that of the colour', async () => {
  const g = garage({ filled: false, restored: { state: 'partial', reason: '1 of 9 did not take' } }), r = await g.restore({ slots: {}, exact: [0, 255, 192] });
  assert.equal(r.state, 'partial');
  assert.match(r.reason, /#00FFC0.*1 of 9 did not take/);
});
test('an order is kept only when it took, so a script that ends before that leaves one that lapses', async () => {
  const good = garage(); await good.paint('#00FFC0', { exact: true });
  assert.equal(good.orders.at(-1), 'keep');
  for (const how of [{ matches: false }, { filled: false }, { endsAfterFit: true }]) {
    const g = garage(how); await g.paint('#00FFC0', { exact: true }).catch(() => {});
    assert.equal(g.orders.includes('keep'), false);
  }
});
test('the help explains exact', () => {
  const paint = api.find(a => a.name === 'Vehicle.paint');
  assert.match(paint.summary, /exact: true/);
  assert.match(paint.summary, /"partial"/);
  assert.match(paint.returns, /exact\?:/);
});

// The paint under a car's own, which shows through where the car is worn.
test('painting the body takes the paint under it off, and says so', async () => {
  for (const [colour, opts] of [['#4EC553', {}], ['#4EC553', { layer: 'all' }], ['0xC1000001', {}], [0, '0xC1000001'], ['#00FFC0', { exact: true }]]) {
    const g = garage({ under: '0x9C6EA4FB' }), r = await g.paint(colour, opts);
    assert.equal(g.under(), '0x00000000', JSON.stringify([colour, opts]));
    assert.deepEqual(r.value.under, { before: '0x9C6EA4FB', after: null, fresh: true });
    assert.equal(r.state, 'verified');
  }
});
test('a paint under it that stays is no verified colour', async () => {
  for (const opts of [{}, { exact: true }]) {
    const g = garage({ under: '0x9C6EA4FB', sticks: true }), r = await g.paint(opts.exact ? '#00FFC0' : '#4EC553', opts);
    assert.equal(r.state, 'partial');
    assert.match(r.reason, /look pale/);
    assert.equal(r.value.under.fresh, false);
  }
});
test('a car without a slot for it is not said to have it off', async () => {
  const none = await garage().paint('#4EC553');
  assert.equal(none.state, 'verified');
  assert.deepEqual(none.value.under, { before: null, after: null, fresh: null, note: 'this car has no slot for a paint under its own' });
  const empty = await garage({ under: '0x00000000' }).paint('#4EC553');
  assert.equal(empty.state, 'verified');
  assert.deepEqual(empty.value.under, { before: null, after: null, fresh: true });
});
test('a slot that cannot be read counts as not taken off', async () => {
  const g = garage({ under: 'unknown', sticks: true }), r = await g.paint('#4EC553');
  assert.equal(r.state, 'partial');
});
test('a colour that is refused leaves the paint under it alone, and so does another layer', async () => {
  const g = garage({ under: '0x9C6EA4FB' });
  await assert.rejects(g.paint('sparkly'), /not a colour/);
  await g.paint(1, '0xC1000001');
  assert.equal(g.under(), '0x9C6EA4FB');
});
test('a panel from another car keeps the paint from being verified, and is named', async () => {
  for (const opts of [{}, { exact: true }]) {
    const r = await garage({ under: '0x9C6EA4FB', fender: '0xCD671A2F' }).paint(opts.exact ? '#00FFC0' : '#4EC553', opts);
    assert.equal(r.state, 'partial');
    assert.match(r.reason, /a front fender .* another colour: vehicle\.fit\("none", \{ slot: "0x15C4CA9B" \}\)/);
    assert.deepEqual(r.value.panels, [{ slot: '0x15C4CA9B', name: 'a front fender', item: '0xCD671A2F' }]);
    assert.equal(r.value.under.fresh, true);
  }
  const doors = await garage({ under: '0x9C6EA4FB', doors: '0x4FE9B07D' }).paint('#4EC553');
  assert.equal(doors.state, 'partial');
  assert.match(doors.reason, /the front doors of this car are panels from another car and keep another colour: vehicle\.fit\("none", \{ slot: "0x00137DC6" \}\)/);
  assert.equal((await garage({ under: '0x9C6EA4FB' }).paint('#4EC553')).value.panels, undefined);
});

test('the paint under it goes in the same request as the new one', async () => {
  const g = garage({ under: '0x9C6EA4FB' }), r = await g.paint('#4EC553');
  assert.equal(r.state, 'verified');
  assert.deepEqual(g.fitted(), [2]);
});
test('putting an exact colour back leaves the paint under it as the snapshot has it', async () => {
  const g = garage({ under: '0x9C6EA4FB' }), r = await g.restore({ slots: {}, exact: [0, 255, 192] });
  assert.equal(r.state, 'verified');
  assert.equal(g.under(), '0x9C6EA4FB');
});
