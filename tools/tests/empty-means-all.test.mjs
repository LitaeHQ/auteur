// A name that is given but names nothing (empty, null, of the wrong kind, unknown) is refused. It used to be read as "no
// name at all", which for these calls means everything: the whole person undressed, every client's effects stopped. Asked
// of the addon itself, in a simulator of this test's own, and of the language on top of it.
import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../..'), slot = `empty-${process.pid}`, dir = path.join(root, 'build', `sim-${slot}`);
let sim, host, ask, run;
before(async () => {
  fs.mkdirSync(dir, { recursive: true });
  for (const f of ['auteur-sim.exe', 'ViceHook.dll', 'Auteur.asi']) fs.copyFileSync(path.join(root, process.env.AUTEUR_SIM_FROM ?? (f === 'Auteur.asi' ? 'addon/build' : 'build/sim'), f), path.join(dir, f));
  process.env.AUTEUR_SLOT = slot;
  sim = await (await import('../sim/session.mjs')).startSim();
  host = new (await import('../../mcp/lang/host.mjs')).LanguageHost();
  ask = (op, params) => sim.bridge.request(op, params).then(r => ({ state: r.state, value: r.value, reason: r.reason }), e => ({ refused: e.message }));
  run = async (code, timeoutMs = 20000) => { const r = await host.run(code, { timeoutMs }); assert.ok(r.ok, r.error); return r.value; };
});
after(async () => { await sim?.stop(); fs.rmSync(dir, { recursive: true, force: true }); });

const refused = async (op, params, says) => {
  const r = await ask(op, params);
  assert.ok(r.refused, `${op} ${JSON.stringify(params)} was taken: ${JSON.stringify(r)}`);
  assert.match(r.refused, says, `${op} ${JSON.stringify(params)}`);
};
// Let through by the look at the request; what the simulator then makes of it (done, failed, no such thing) is not the question here.
const taken = async (op, params) => { const r = await ask(op, params); assert.ok(!r.refused && r.state, `${op} ${JSON.stringify(params)}: ${JSON.stringify(r)}`); };
const person = async () => await run(`const p = await spawn.ped('a_f_x_aa_activewear_casual_mixed_mid_00', { hold: true }); return p.handle`);
const worn = async ped => (await ask('metaped.components', { ped })).value.components.map(c => c.category);

test('metaped.strip: categories that name nothing take nothing off', async () => {
  const ped = await person(), on = await worn(ped);
  assert.ok(on.includes('shirts') && on.includes('pants'), on.join());
  for (const categories of [[], '', null, 5.5e9, {}, [null], [''], ['shirtz'], ['shirts', 'nonsense'], '0x12345678'])
    await refused('metaped.strip', { ped, categories }, /shirts.*hats/s);
  assert.deepEqual(await worn(ped), on);
  assert.equal((await ask('metaped.strip', { ped, categories: 'shirts' })).state, 'verified');
  assert.deepEqual(await worn(ped), on.filter(c => c !== 'shirts'));
  assert.equal((await ask('metaped.strip', { ped, categories: ['shoes'] })).state, 'verified');
  assert.ok((await worn(ped)).includes('pants'));
  await refused('metaped.strip', { ped, categories: ['hats'], stayUndressed: true }, /stayUndressed/);
  assert.ok((await worn(ped)).includes('pants'));
  await ask('metaped.strip', { ped });
  assert.ok(!(await worn(ped)).includes('pants'), 'without categories everything goes');
});

test('group.apply strip: the same for a whole group', async () => {
  const ped = await person(), on = await worn(ped);
  await ask('group.create', { name: 'empty-test', entities: [ped] });
  await refused('group.apply', { name: 'empty-test', action: 'strip', categories: [] }, /categories/);
  assert.deepEqual(await worn(ped), on);
});

test('hook.unwatch: a name that is none ends no watch', async () => {
  const native = '0x6C660BB25792A0F9';
  for (const name of ['one', 'two']) await ask('hook.watch', { name, natives: [native], for_ms: 60000 });
  const running = async () => (await ask('hook.list', {})).value.watches.filter(w => w.running).map(w => w.name).sort();
  assert.deepEqual(await running(), ['one', 'two']);
  for (const name of ['', null, 7, {}, 'three']) await refused('hook.unwatch', { name }, /"one".*"two"/);
  for (const p of [{}, { all: false }, { natives: [] }, { natives: 'x' }, { natives: [null] }]) await refused('hook.unwatch', p, /natives/);
  assert.deepEqual(await running(), ['one', 'two']);
  await ask('hook.unwatch', { name: 'one' });
  assert.deepEqual(await running(), ['two']);
  await ask('hook.unwatch', { all: true });
  assert.deepEqual(await running(), []);
});

test('fx.stop, weapon.stats and pose.clear: "all" is a word of its own', async () => {
  for (const p of [{}, { fx: null }, { fx: 0 }, { fx: '' }, { fx: 'smoke' }, { fx: 1.5 }, { fx: null, all: true }]) await refused('fx.stop', p, /all: true/);
  await taken('fx.stop', { all: true }); await refused('fx.stop', { fx: 3 }, /there is no effect 3/);
  for (const weapon of [0, '', null, {}, '0x0']) await refused('weapon.stats', { weapon, reset: true }, /all: true/);
  await refused('weapon.stats', { reset: true }, /all: true/); await refused('weapon.stats', { all: true }, /all: true/);
  await taken('weapon.stats', { reset: true, all: true }); await taken('weapon.stats', { weapon: 'WEAPON_PISTOL', reset: true });
  const entity = await person();
  for (const bone of [0, '', null, {}, []]) await refused('pose.clear', { entity, bone }, /SKEL_HEAD/);
  await taken('pose.clear', { entity }); await taken('pose.clear', { entity, bone: 'SKEL_HEAD' });
});

test('world.clear: what cannot be read deletes nothing', async () => {
  const car = await run(`return (await spawn.vehicle('emerus', { inside: false })).handle`);
  for (const p of [{ keep: null }, { keep: car }, { keep: [null] }, { keep: ['lost'] }, { kinds: [] }, { kinds: null }, { radius: null }, { radius: 'near' }, { keepMine: null }, { keepMine: 'yes' }])
    await refused('world.clear', p, /world\.clear/);
  assert.equal((await ask('entity.inspect', { entity: car })).value.exists ?? true, true);
  assert.equal(await run(`return await (await entity(${JSON.stringify(car)})).exists()`), true);
});

test('garage.restore and materials.restore: a lost snapshot or parameter does not fall back', async () => {
  const vehicle = await run(`return (await spawn.vehicle('emerus', { inside: false })).handle`);
  const answers = [];
  for (const snapshot of [null, '', {}, 'red']) answers.push(await ask('garage.restore', { vehicle, snapshot }));
  for (const param of [null, '', {}]) answers.push(await ask('materials.restore', { entity: vehicle, param }));
  for (const r of answers) assert.match(r.refused ?? JSON.stringify(r), /leave it out/);
});

test('the language refuses a name that got lost, before anything is asked of the game', async () => {
  const r = await run(`
    const p = await spawn.ped('a_f_x_aa_activewear_casual_mixed_mid_00', { hold: true }), car = await spawn.vehicle('emerus', { inside: false }), g = await group([p], 'lost');
    await hooks.watch(['GET_ENTITY_COORDS'], { name: 'kept', for: 60000 });
    let lost; const why = {}, calls = {
      strip: x => p.strip({ categories: x }), groupStrip: x => g.strip({ categories: x }), stripList: x => metaped.strip(p, { categories: x }), stripWho: x => metaped.strip(x), undress: x => wardrobe.undress(x), metapedRestore: x => metaped.restore(x),
      hooks: x => hooks.stop(x), fx: x => fx.stop(x), fxNow: x => fx.stop(x, { now: true }), resetStats: x => weapons.resetStats(x), unpose: x => p.unpose(x),
      stopJob: x => game.stopJob(x), stopRule: x => game.stopRule(x), pictures: x => picture.free(x), meshes: x => mesh.free(x), carRestore: x => car.restore(x),
      material: x => car.restoreMaterials({ param: x }), clearKeep: x => world.clear({ keep: x }), clearKinds: x => world.clear({ kinds: x }), clearRadius: x => world.clear({ radius: x }) };
    for (const [n, f] of Object.entries(calls)) for (const x of [lost, null]) { let said = 'TAKEN'; try { await f(x); } catch (e) { said = e.message; } (why[n] ??= []).push(said); }
    return { why, watching: (await hooks.list()).watches.filter(w => w.running).map(w => w.name) }`);
  const wrong = Object.entries(r.why).filter(([, l]) => !l.every(s => /names nothing|given but empty|which is nobody|needs somebody/.test(s)));
  assert.deepEqual(wrong, []);
  assert.deepEqual(r.watching, ['kept']);
});

test('no argument at all still means every one', async () => {
  const r = await run(`await hooks.watch(['GET_ENTITY_COORDS'], { name: 'a', for: 60000 }); await hooks.watch(['GET_ENTITY_COORDS'], { name: 'b', for: 60000 }); await hooks.stop();
    const left = (await hooks.list()).watches.filter(w => w.running).length, said = {};
    for (const [n, f] of Object.entries({ fx: () => fx.stop(), fxAll: () => fx.stop('all', { now: true }), weapons: () => weapons.resetStats() })) try { said[n] = (await f()).state; } catch (e) { said[n] = e.message; }
    return { left, stopped: await game.stopJob(), said }`);
  assert.equal(r.left, 0);
  assert.equal(typeof r.stopped, 'number');
  for (const s of Object.values(r.said)) assert.match(s, /^verified$|simulator|ViceHook|unsupported/);
});

// Left out, somebody is the player in these calls, and their help says so. Given and undefined or null it is a mistake:
// a person who was never made must not become the player. The first test finds the calls, so a new one cannot be forgotten.
const LOST = {
  'world.footing': 'world.footing(x)', 'cue.play': 'cue.play("crowd", { at: x })', 'world.doors': 'world.doors(x)', 'world.door': 'world.door(x)', 'law.dispatch': 'law.dispatch(x)', 'law.patrol': 'law.patrol(x)',
  'world.extinguish': 'world.extinguish(x)', 'ped.flee': 'p.flee(x)', 'ped.arrest': 'p.arrest(x)', 'looks.save': 'looks.save(x)', 'looks.worn': 'looks.worn(x)', 'ped.follow': 'p.follow(x)',
  'world.path': 'world.path([0, 0, 0], [9, 0, 0], { ped: x })', 'world.openings': 'world.openings(x)', 'ped.handsUp': 'p.handsUp({ facing: x })', 'ped.cower': 'p.cower({ from: x })', 'ped.takeCover': 'p.takeCover({ from: x })',
  'world.cover': 'world.cover(x, { from: [0, 0, 0] })', 'world.activity': 'world.activity(x)', 'world.staff': 'world.staff(x)', 'cam.orbit': 'cam.orbit(x, { seconds: 1 })', 'cam.push': 'cam.push(x, { seconds: 1 })',
  'cam.flyover': 'cam.flyover([0, 0, 9], [9, 0, 9], { lookAt: x })', 'world.venue': 'world.venue(x)', 'world.venues': 'world.venues({ near: x })', 'world.street': 'world.street(x)', 'world.interior': 'world.interior(x)',
  'wardrobe.wearing': 'wardrobe.wearing(x)', 'wardrobe.undress': 'wardrobe.undress(x)', 'wardrobe.dress': 'wardrobe.dress(x)', 'wardrobe.body': 'wardrobe.body({}, x)', 'wardrobe.clipping': 'wardrobe.clipping(x)', 'wardrobe.fit': 'wardrobe.fit(x)', 'facts.where': 'facts.where(x)', 'world.roadSpot': 'world.roadSpot({ from: x })', 'ped.goAway': '(await spawn.ped("a_f_x_aa_activewear_casual_mixed_mid_00")).goAway({ from: x })', 'film.passBy': 'film.passBy({ of: x })', 'film.walk': 'film.walk({ of: x })', 'spawn.onStreet': 'spawn.onStreet("bogan", { of: x })', 'cam.behind': 'cam.behind(x)', 'cam.lookOut': 'cam.lookOut(x)',
};
// Calls that name whom they act on, and never guess it; and the player where the help says it in words.
const NAMED = ['metaped.inspect(x)', 'metaped.components(x)', 'metaped.probe(x, hat)', 'metaped.equip(x, hat)', 'metaped.remove(x, hat)', 'metaped.strip(x)', 'metaped.restore(x)', 'metaped.policy(x)', 'metaped.policy(x, { stayUndressed: true })',
  'looks.list(x)', 'looks.query(x, {})', 'looks.wear(x, 0)', 'looks.put(x, "none")', 'looks.takeOff(x, hat)', 'wardrobe.for(x).strip()', 'wardrobe.wearing({ ped: x })', 'wardrobe.takeOff("hat", { ped: x })', 'wardrobe.wear("red dress", { ped: x })',
  'anim.sceneState(x)', 'anim.scene.state(x)', 'fx.play("smoke", { on: x })', 'game.when({ trigger: "dead", subject: x }, { then: [["GET_GAME_TIMER"]] })', 'entity(x).heal()', 'cam.orbit({ entity: x })'];

test('every call whose help makes somebody the player is in the list above', async () => {
  const { API } = await import('../../mcp/lang/api.mjs');
  const said = API.flatMap(a => a.sig.split(/\s+\|\s+(?=(?:await )?[\w.]+\()/)).map(s => /^(?:await )?([\w.]+)\((.*)/s.exec(s)).filter(m => m && /= me\b|\bped\?|\bposOrEntity\?/.test(m[2])).map(m => m[1]);
  assert.ok(said.length > 25, String(said.length));
  assert.deepEqual([...new Set(said)].filter(n => !LOST[n]), []);
});

test('no call falls back to the player out of sight', () => {
  const files = ['engine.mjs', ...fs.readdirSync(path.join(root, 'mcp/lang/modules')).map(f => 'modules/' + f)].filter(f => f.endsWith('.mjs'));
  const hidden = files.flatMap(f => fs.readFileSync(path.join(root, 'mcp/lang', f), 'utf8').split('\n').map((l, i) => [`${f}:${i + 1}`, l])).filter(([, l]) => /\?\? me\b(?!\.)/.test(l) && !/^\s*(example|code|summary):/.test(l)).map(([at, l]) => `${at} ${l.trim()}`);
  // Each of these looks first at what was given, and refuses it when empty: { ped } of wardrobe.*, { away } of door.open,
  // and oneOrAll, which answers undefined only when the call had no argument at all.
  const looked = [/opts\.ped \?\? me/, /away \?\? me/, /oneOrAll\(args, .*\) \?\? me/, /example: '/];
  assert.deepEqual(hidden.filter(l => !looked.some(r => r.test(l))), []);
});

test('somebody who was never made does not become the player', async () => {
  const calls = [...Object.values(LOST), ...NAMED];
  const r = await run(`const p = await spawn.ped('a_f_x_aa_activewear_casual_mixed_mid_00', { hold: true }), hat = '0xB614F943', said = {}; let lost;
    const mine = async () => JSON.stringify([(await metaped.components(me)).value, (await metaped.policy(me)).value, await me.health()]), before = await mine();
    const calls = { ${calls.map((c, i) => `${i}: async x => await ${c}`).join(', ')} };
    for (const [i, f] of Object.entries(calls)) for (const x of [lost, null]) (said[i] ??= []).push(await Promise.race([f(x).then(() => 'TAKEN', e => e.message), sleep(250).then(() => 'TAKEN, and at work')]));  // a refusal is there at once
    return { said, same: before === await mine() }`, 60000);
  const wrong = calls.map((c, i) => [c, r.said[i]]).filter(([, l]) => !l.every(s => /which is nobody|which names nothing|given but empty|needs somebody|^entity\(x\) takes a handle|^Expected a position/.test(s)));
  assert.deepEqual(wrong, []);
  assert.ok(r.same, 'the player is as before');
});

test('left out, it is still the player; me and somebody else are taken as they are', async () => {
  const r = await run(`const p = await spawn.ped('a_f_x_aa_activewear_casual_mixed_mid_00', { hold: true }), n = l => l.length;
    return { mine: n(await wardrobe.wearing()), me: n(await wardrobe.wearing(me)), option: n(await wardrobe.wearing({ ped: me })), hers: n(await wardrobe.wearing(p)), byHandle: (await metaped.inspect(p.handle)).state, where: (await facts.where()).pos.length, orbit: typeof await cam.orbit({ seconds: 0.2 }).then(h => h.stop(), e => e.message) }`);
  assert.ok(r.mine > 0 && r.mine === r.me && r.mine === r.option && r.hers > 0, JSON.stringify(r));
  assert.equal(r.byHandle, 'verified'); assert.equal(r.where, 3);
});

test('the old names of three natives once taken for the hiding of the HUD are refused, and say what does it', async () => {
  for (const name of ['_ACTIVATE_HUD_CONTEXT', '_DEACTIVATE_HUD_CONTEXT', '_CLEAR_CURRENT_HUD_CONTEXTS']) {
    const r = await host.run(`return await native.call("${name}")`, { timeoutMs: 9000 });
    assert.ok(!r.ok && /is refused: .*hud\.visible\(false\)/.test(r.error), r.error);
  }
});
