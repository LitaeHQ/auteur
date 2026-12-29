// The way to a new build of the game (mcp/adapt.mjs) without a game: what is told after an update, and when the way ends early.
// The whole way, with the addon's own code and the game's exe, is tools/data/port-try.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FIRST, PART_CHECKS } from '../lib/adapt-checks.mjs';
import { adapt, buildFile, headerOf, learnPrints, whatChanged } from '../../mcp/adapt.mjs';
import { needsText, readNeeds, runtimeText, sumOf, readBuild } from '../port/builds.mjs';

const folder = async f => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adapt-test-')); try { return await f(dir); } finally { fs.rmSync(dir, { recursive: true, force: true }); } };
const program = (file, stamp, size) => { const b = Buffer.alloc(4096); b.writeUInt16LE(0x5A4D, 0); b.writeUInt32LE(0x80, 0x3C); b.writeUInt32LE(0x4550, 0x80); b.writeUInt32LE(stamp, 0x88); b.writeUInt32LE(size, 0x80 + 24 + 56); fs.writeFileSync(file, b); return file; };
const all = (on, more = {}) => ({ known: true, from: 'addon', needs: '0x00000000000000AB', on, of: 3, parts: [1, 2, 3].map(i => ({ part: 'p' + i, on: i <= on, ...(i <= on ? {} : { why: 'gone' }) })), code: { changed: [] }, ...more });

test('the three that are updated apart are told apart, once, with what to do', () => folder(dir => {
  const exe = program(path.join(dir, 'game.exe'), 10, 4096), h = { mods_dir: dir, game_build: 10, vicehook: '0x350' }, source = { process: exe, viceHookBuild: 'known' };
  const first = whatChanged(h, source, all(3));
  assert.deepEqual([first.first, first.changed, first.words, first.next], [true, [], [], null]);
  assert.deepEqual(whatChanged(h, source, all(3)).changed, [], 'nothing changed');

  const game = whatChanged({ ...h, game_build: 11 }, { ...source, viceHookBuild: '' }, { ...all(0), known: false });
  assert.deepEqual(game.changed, ['game']);
  assert.match(game.words.join(' '), /build 10 before, 11 now/);
  assert.match(game.next, /await game\.adapt\(\)/);
  assert.deepEqual(whatChanged({ ...h, game_build: 11 }, source, all(3)).changed, [], 'told once');

  const hook = whatChanged({ ...h, game_build: 11, vicehook: '0x360' }, { ...source, viceHookBuild: '' }, all(3));
  assert.deepEqual(hook.changed, ['ViceHook']);
  assert.match(hook.next, /newer ViceHook/, 'ViceHook does not know the build');

  fs.appendFileSync(exe, 'more');
  const launcher = whatChanged({ ...h, game_build: 11, vicehook: '0x360' }, source, all(3, { code: { changed: [{ name: 'ped_resolve', hooked: false }] } }));
  assert.deepEqual(launcher.changed, ['program']);
  assert.match(launcher.words.join(' '), /launcher.*same build/);
  assert.match(launcher.next, /ped_resolve/);
  fs.appendFileSync(exe, 'more');
  assert.match(whatChanged({ ...h, game_build: 11, vicehook: '0x360' }, source, all(2)).next, /1 of 3 parts are off/);
  fs.appendFileSync(exe, 'more');
  assert.match(whatChanged({ ...h, game_build: 11, vicehook: '0x360' }, source, all(3)).next, /Nothing has to be done/);
}));

const pipe = (h, answers) => { const asked = []; return { asked, hello: h, async connect() {}, close() {}, async request(op) { asked.push(op); if (!answers[op]) throw new Error('unexpected ' + op); return { value: answers[op] }; } }; };

test('on a build that is known nothing is done, and the simulator and an older addon are told', async () => folder(async dir => {
  const h = { mods_dir: dir, game_build: 12, instance: 'a' };
  fs.writeFileSync(path.join(dir, 'natives-12.json'), '{}');
  const known = pipe(h, { 'build.parts': all(3) });
  assert.equal((await adapt(known, { nativesDir: dir })).state, 'known');
  assert.deepEqual(known.asked, ['build.parts']);
  await assert.rejects(adapt(pipe({ ...h, simulator: true }, {})), /simulator/);
  await assert.rejects(adapt(pipe(h, { 'build.parts': { ...all(3), needs: undefined } }), { nativesDir: dir }), /older than this server/);
}));

test('an exe of another build is refused, by name', async () => folder(async dir => {
  const h = { mods_dir: dir, game_build: 13, instance: 'a' }, wrong = program(path.join(dir, 'old.exe'), 12, 4096), answers = { 'build.parts': { ...all(0), known: false }, 'build.source': { stamp: 13, size: 4096, process: wrong, image: null } };
  fs.writeFileSync(path.join(dir, 'Auteur.prints-12-00000000000000AB.json.gz'), '');
  assert.deepEqual(headerOf(wrong), { stamp: 12, imageSize: 4096 });
  assert.equal(headerOf(import.meta.filename), null);
  await assert.rejects(adapt(pipe(h, answers), { nativesDir: dir, exe: wrong }), /build 12 of the game, and build 13 runs/);
  await assert.rejects(adapt(pipe(h, answers), { nativesDir: dir, exe: import.meta.filename }), /is no program/);
  assert.ok(!fs.existsSync(buildFile(dir, 13)), 'nothing was written');
}));

test('fingerprints are taken once, by one session, and only of a build that is known', async () => folder(async dir => {
  const h = { mods_dir: dir, game_build: 14 };
  assert.equal((await learnPrints(pipe(h, { 'build.parts': { ...all(0), known: false } }))).state, 'not now');
  const file = path.join(dir, 'Auteur.prints-14-00000000000000AB.json.gz');
  fs.writeFileSync(file + '.lock', '1');
  assert.equal((await learnPrints(pipe(h, { 'build.parts': all(3) }))).state, 'busy');
  fs.rmSync(file + '.lock');
  fs.writeFileSync(file, '');
  assert.equal((await learnPrints(pipe(h, { 'build.parts': all(3) }))).state, 'there');
}));

test('the file for the addon: its sums are of all it says, and it reads back as it was', () => folder(dir => {
  assert.equal(sumOf(''), '0xCBF29CE484222325');
  assert.equal(sumOf('a'), '0xAF63DC4C8601EC8C', 'FNV-1a, 64 bits');
  assert.equal(needsText('ADDRESS(a, fn, 0, "one, two (x)")   // a remark\n// NEED(x, y)\nNEED(p,  a)\nHOOK(a, 3, "r15 rax", 0xA8, 0xC0)\n'), 'ADDRESS a fn 0 one, two (x)\nNEED p a\nHOOK a 3 r15 rax 0xA8 0xC0\n');
  const needs = readNeeds(), some = needs.addresses.find(a => a.kind === 'data').id, code = needs.addresses.find(a => a.kind === 'fn').id, field = needs.fields[0].id;
  const build = { stamp: 15, imageSize: 0x9000, textEnd: 0x5000, at: new Map([[code, { rva: 0x1000, bytes: '48 83 EC 28 C3' }], [some, { rva: 0x6000, bytes: '', seen: [{ rva: 0x1100, bytes: '48 8B 05 ?? ?? ?? ??' }] }]]), fields: new Map([[field, { value: 0x40, state: 'found' }]]), layout: new Map(needs.features.filter(f => !f.whole).map(f => [f.id, 'same'])) };
  const text = runtimeText(build, needs, 'a test'), file = path.join(dir, 'x.txt');
  fs.writeFileSync(file, text);
  const back = readBuild(file), end = text.lastIndexOf('END ');
  assert.equal(text.slice(end), `END ${sumOf(text.slice(0, end))}\n`);
  assert.deepEqual([back.stamp, back.at.get(some).seen, back.fields.get(field).value, back.layout.size], [15, [{ rva: 0x1100, bytes: '48 8B 05 ?? ?? ?? ??' }], 0x40, build.layout.size]);
  assert.ok(text.includes(`NEEDS ${needs.sum}\n`));
}));

test('every part of a description has a check in the game that goes through it, and every piece names one', async () => {
  const { MODULES } = await import('../../mcp/lang/modules.mjs'), { CORE_CHECKS } = await import('../lib/core-checks.mjs');
  const names = [...CORE_CHECKS.map(c => c.name), ...MODULES.flatMap(m => m.checks.filter(c => !c.in || c.in.includes('game')).map(c => `${m.name}: ${c.name}`))];
  assert.deepEqual(Object.keys(PART_CHECKS).sort(), readNeeds().features.map(f => f.id).sort());
  const lines = fs.readFileSync(new URL('../lib/adapt-checks.mjs', import.meta.url), 'utf8').match(/^  \w+(?=: \[)/gm);
  assert.equal(new Set(lines).size, lines.length, 'a part is listed twice: the first line is lost');
  for (const [part, pieces] of Object.entries({ ...PART_CHECKS, first: [FIRST] })) for (const piece of pieces) {
    assert.ok(!piece.includes(','), `${part}: a piece with a comma is two for verify.mjs: ${piece}`);
    assert.ok(names.some(n => n.includes(piece)), `${part}: no check in the game is called: ${piece}`);
  }
});
