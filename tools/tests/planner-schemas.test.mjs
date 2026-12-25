// Does a planner take the fields its schema names? Each schema is asked for through the language, with the game closed, and
// held against the planner itself: a brief without its fields is refused with the list the planner reads, and that list has
// to be the schema's required and optional fields, no more and no less. A schema that drifts from its planner fails here.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Engine } from '../../mcp/lang/engine.mjs';
import { GameError } from '../../mcp/bridge.mjs';

const engine = new Engine();
engine.hello = async () => { throw new GameError('Offline fixture'); };
engine.natives.load = () => false;
const run = async (code, invoked) => {
  const r = await engine.run(code);
  assert.ok(!r.error, String(r.error));
  assert.ok(r.invoked.includes(invoked), `${invoked} was not called`);
  assert.equal(r.calls, 0, 'a schema needs no game');
  return r.value;
};
const refusal = `const said = async f => { try { return 'took it: ' + JSON.stringify(await f()).slice(0, 80); } catch (e) { return e.message; } };`;

const TABLE = {
  alphaDesk: 'auteur.alpha-interchange/1', captionDesk: 'auteur.caption-desk/1', contourProof: 'auteur.contour-proof/1', filteredAtlas: 'auteur.filtered-atlas/1',
  framePulse: 'auteur.frame-pulse/1', gradeDailies: 'auteur.grade-dailies/1', keyArt: 'auteur.key-art/1', materialWitness: 'auteur.material-witness/1',
  matteLedger: 'auteur.matte-ledger/1', pictureMatchback: 'auteur.picture-matchback/1', rackDailies: 'auteur.rack-dailies/1',
};
for (const [name, format] of Object.entries(TABLE)) test(`${name}: the schema names the fields the planner reads`, async () => {
  const v = await run(`${refusal} const s = ${name}.schema(); return { s, none: await said(() => ${name}.plan({ format: s.format })), more: await said(() => ${name}.plan({ ...Object.fromEntries(s.brief.required.map(k => [k, null])), format: s.format, notAField: 1 })), all: await said(() => ${name}.plan({ ...Object.fromEntries(s.brief.required.map(k => [k, null])), format: s.format })) };`, `${name}.schema`);
  assert.equal(v.s.format, format);
  const read = /fields (.+)$/.exec(v.none)?.[1].split(/,\s*/), named = [...v.s.brief.required, ...(v.s.brief.optional || [])];
  assert.deepEqual(read?.toSorted(), named.toSorted());
  assert.equal(v.more, v.none, 'a field the schema does not name is refused with the same list');
  assert.notEqual(v.all, v.none, 'with every required field there, the refusal is about what stands in them');
  assert.ok(!v.all.startsWith('took it'), v.all);
});

test('lensTurnover: a plate brief of the fields of the schema is read, one more field is not', async () => {
  const v = await run(`${refusal} const s = lensTurnover.schema(), b = { format: s.format, title: 'lens', transfer: s.transfer, imageSize: [320, 180], verticalFovDeg: 40, opticalCenter: [0.5, 0.5], plates: [] }; return { s, fits: await said(() => lensTurnover.plan(b)), more: await said(() => lensTurnover.plan({ ...b, notAField: 1 })), small: await said(() => lensTurnover.plan({ ...b, imageSize: [64, 64] })) };`, 'lensTurnover.schema');
  assert.equal(v.s.format, 'auteur.lens-turnover/1');
  assert.match(v.more, /unexpected lens source fields/);
  assert.doesNotMatch(v.fits, /unexpected lens source fields|native image size/);
  assert.match(v.small, /native image size/);
});

for (const [name, format, start] of [['sceneDocket', 'auteur.scene-docket/1', 'start'], ['reviewRelay', 'auteur.review-relay/1', 'start']]) test(`${name}: a field the schema does not name is refused before anything in it is read`, async () => {
  const v = await run(`${refusal} const s = ${name}.schema(), b = { ...Object.fromEntries(s.brief.required.map(k => [k, null])), format: s.format }; const { [s.brief.required.at(-1)]: _, ...less } = b; return { s, all: await said(() => ${name}.${start}(b, {})), more: await said(() => ${name}.${start}({ ...b, notAField: 1 }, {})), less: await said(() => ${name}.${start}(less, {})) };`, `${name}.schema`);
  assert.equal(v.s.format, format);
  assert.notEqual(v.more, v.all, v.all);
  assert.equal(v.more, v.less, 'a field too many and one too few are the same fault');
});

test('firstLook: every required field of the schema is one its plan asks for', async () => {
  const v = await run('return firstLook.schema()', 'firstLook.schema');
  assert.equal(v.format, 'auteur.first-look/1');
  assert.equal(new Set(v.brief.required).size, v.brief.required.length);
  const { readFileSync } = await import('node:fs');
  // The planner refuses with one sentence for all faults of form, so its own list of fields is read from the source.
  const src = readFileSync(new URL('../../mcp/lang/modules/first_look.mjs', import.meta.url), 'utf8');
  for (const k of [...v.brief.required, ...v.brief.optional]) assert.ok(src.split(`'${k}'`).length > 2 || new RegExp(`\\.${k}\\b`).test(src), `${k} is named and never read`);
});
