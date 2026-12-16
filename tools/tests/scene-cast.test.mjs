import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { install, checks } from '../../mcp/lang/modules/scenes.mjs';
import { configure } from '../../mcp/knowledge/scripts_index.mjs';
import { joaat } from '../../mcp/natives.mjs';
import { joaatExact } from '../../mcp/lang/method_names.mjs';
import { byName } from '../../mcp/lang/api.mjs';

// Our own miniature script, not a game dump. Two ways to set up the same scene.
const scene = '0xABC12345';
const source = `void first()
{
  AnimScene s = ANIMSCENE.CREATE_ANIM_SCENE(0xABC12345, 7);
  s.SetEntity(Hash("lead"), PLAYER.PLAYER_PED_ID(), 0);
  s.SetEntity(Hash("guest"), friend, 0);
  s.SetEntity(flag ? Hash("east") : Hash("west"), extra, 0);
  s.SetEntity(keyFromTable, vehicle, 0);
  func_123(s);
}
void func_123(AnimScene arg)
{
  arg.SetEntity(Hash("late"), cameo, 0);
}
void second()
{
  AnimScene s = ANIMSCENE.CREATE_ANIM_SCENE(0xABC12345, 2);
  s.SetEntity(0x77, other, 0);
}`;
const dir = mkdtempSync(join(tmpdir(), 'auteur-cast-'));
writeFileSync(join(dir, 'example.cs'), source);
test.after(() => { configure({ dir: join(dir, 'empty') }); rmSync(dir, { recursive: true, force: true }); });
const hex = n => '0x' + n.toString(16).toUpperCase().padStart(8, '0');
const key = role => hex(joaat(role));
const playing = { IsRunning: true, IsFinished: false, GetPhase: 0.1 };
const ended = { IsRunning: false, IsFinished: true, GetPhase: 1 };
const player = '0x00000000000000aB:0x001';
const guest = '0xabcdeffedcba6543:0x2';
const ok = value => ({ ok: true, state: 'verified', value });

function fixture({ indexed = true, states = [playing, playing, ended], read, responses = {} } = {}) {
  configure({ dir: indexed ? dir : join(dir, 'absent') });
  class Entity {
    constructor(handle) { this.handle = handle; }
    async pos() { return [1, 2, 3]; }
  }
  class Ped extends Entity {}
  const me = new Ped('player'), friend = new Ped(guest);
  const calls = [], bound = new Map();
  let i = 0;
  const req = async (op, params) => {
    calls.push({ op, ...params });
    if (responses[op]) return responses[op](params);
    switch (op) {
      case 'animscene.create': return ok({ objectId: 'scene:3', sceneHash: scene });
      case 'animscene.bind': bound.set(params.role, params.ped); return ok({ readBackMatches: true });
      case 'animscene.start': return ok({ running: true, loadMs: 1 });
      case 'animscene.state': return ok(states[Math.min(i++, states.length - 1)]);
      case 'object.methods': return ok({ methods: [{ hash: hex(joaatExact('GetPed')), argCells: 2, resultCells: 2, slot: 1 }] });
      case 'call': {
        assert.equal(params.method, hex(joaatExact('GetPed')));
        assert.equal(params.args[1], 0);
        const role = params.args[0];
        return read ? read(role) : { cells: bound.get(role).split(':') };
      }
      case 'object.release': return ok({ released: true, unpinned: true });
      default: throw new Error('Unexpected game operation: ' + op);
    }
  };
  const entity = name => {
    calls.push({ op: 'lookup', name });
    if (name === 'guest-id') return friend;
    throw new Error('No actor named ' + name);
  };
  const { into: { anim } } = install({ req, Entity, Ped, me, entity, globals: { anim: {} }, GtaError: Error,
    handleOf: e => e === me ? player : e.handle, round: n => n, sleep: async () => { throw new Error('Unexpected wait'); } });
  const roles = { lead: me, guest: friend };
  return { anim, calls, me, friend, play: opts => anim.scene.play(scene, { roles, origin: false, checkCast: true, ...opts }) };
}

test('the real script index keeps setups, conditional roles, helper calls and unknown keys distinct', async () => {
  const { anim, calls } = fixture();
  const p = await anim.scene.planCast(scene, { roles: { [key('lead').toLowerCase()]: 'not resolved', east: 'extra', other: 1 } });
  assert.equal(p.indexed, true);
  assert.equal(p.sites.length, 2);
  const [a, b] = p.sites;
  assert.equal(a.script, 'example');
  assert.equal(a.line, 3);
  assert.deepEqual(a.missing, ['guest']);
  assert.deepEqual(a.extra, ['other']);
  assert.deepEqual(a.roles[0].matched, [key('lead').toLowerCase()]);
  assert.deepEqual(a.roles[2].matched, ['east']);
  assert.equal(a.roles[4].elsewhere, 'func_123');
  assert.deepEqual(b.missing, ['0x00000077']);
  assert.deepEqual(b.extra, [key('lead').toLowerCase(), 'east', 'other']);
  assert.equal((await anim.scene.planCast(scene, { limit: 1 })).partial, true);
  assert.deepEqual(calls, []);
});

test('missing index is explicit, and the language example and verification check work offline', async () => {
  const { anim, me, calls } = fixture({ indexed: false });
  const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
  const run = body => new AsyncFunction('anim', 'me', body)(anim, me);
  const plan = await run(byName.get('anim.scene.planCast').example);
  assert.equal(plan.indexed, false);
  assert.match(plan.reason, /not indexed/);
  assert.deepEqual(plan.sites, []);
  assert.equal(await run(checks.find(c => c.name.startsWith('cast plan')).code), true);
  assert.deepEqual(calls, []);
});

test('ambiguous duplicate roles or malformed checks never create a scene', async () => {
  const { anim, calls, play, me } = fixture();
  await assert.rejects(play({ roles: { lead: me, [key('lead')]: me } }), /both bind/);
  await assert.rejects(play({ roles: { lead: null } }), /No actor/);
  await assert.rejects(play({ roles: { '0x0': me } }), /32-bit hash/);
  await assert.rejects(play({ checkCast: 'true' }), /true or false/);
  await assert.rejects(anim.scene.planCast(scene, { limit: 13 }), /1\.\.12/);
  assert.deepEqual(calls, []);
});

test('play checks both actors after start, compares 64-bit handles exactly and releases at the end', async () => {
  const { calls, play } = fixture({ read: h => ({ cells: h === key('lead') ? ['0xAB', '0x1'] : guest.split(':') }) });
  const r = await play();
  assert.equal(r.state, 'completed');
  assert.equal(r.cast.state, 'verified');
  assert.deepEqual(r.cast.plan.sites[0].missing, []);
  assert.deepEqual(r.cast.plan.sites[0].confirmed, ['lead', 'guest']);
  assert.deepEqual(r.cast.plan.sites[1].confirmed, []);
  assert.deepEqual(r.cast.roles.map(x => x.expected), [player, guest]);
  assert.deepEqual(r.cast.roles.map(x => x.state), ['matched', 'matched']);
  assert.deepEqual(calls.map(x => x.op), ['animscene.create', 'animscene.bind', 'animscene.bind', 'animscene.start',
    'animscene.state', 'object.methods', 'call', 'call', 'animscene.state', 'animscene.state', 'object.release']);
  assert.equal(r.released, true);
});

test('a scene can finish with the wrong actor even after both initial binds matched', async () => {
  const { play } = fixture({ read: h => ({ cells: h === key('lead') ? player.split(':') : ['0xabcdeffedcba6542', '0x2'] }) });
  const r = await play();
  assert.equal(r.state, 'completed');
  assert.equal(r.cast.state, 'mismatch');
  assert.deepEqual(r.cast.plan.sites[0].confirmed, ['lead']);
  assert.deepEqual(r.cast.plan.sites[0].unconfirmed, ['guest']);
  assert.equal(r.cast.roles[1].actual, '0xabcdeffedcba6542:0x2');
  assert.ok(r.warnings.some(w => /different actor/.test(w)));
  assert.equal(r.released, true);
});

test('GetPed returning nothing or failing is not a cast match, and both rows survive', async () => {
  const { play } = fixture({ read: h => { if (h === key('lead')) throw new Error('read unavailable'); return { cells: ['0x0', '0x0'] }; } });
  const r = await play();
  assert.equal(r.cast.state, 'unconfirmed');
  assert.match(r.cast.roles[0].reason, /read unavailable/);
  assert.match(r.cast.roles[1].reason, /no ped/);
  assert.equal(r.released, true);
});

test('never certify an empty, already-ended or interrupted sample', async () => {
  const missing = await fixture().play({ roles: {} });
  assert.equal(missing.cast.state, 'unconfirmed');
  const short = fixture({ states: [ended] });
  assert.equal((await short.play()).cast.state, 'unconfirmed');
  assert.ok(!short.calls.some(x => x.op === 'call'));
  for (const after of [ended, { IsRunning: null }, { IsRunning: true, IsAborted: true }]) {
    const r = await fixture({ states: [playing, after, ended] }).play();
    assert.equal(r.cast.state, 'unconfirmed');
    assert.match(r.cast.reason, /stay running/);
    assert.deepEqual(r.cast.plan.sites[0].confirmed, []);
  }
});

test('a running scene can be checked again without a recipe, even from a new wrapper', async () => {
  const { anim, calls, play, me } = fixture({ indexed: false, states: [playing] });
  const r = await play({ wait: 'start', roles: { lead: me, guest: 'guest-id' } });
  assert.equal(r.state, 'running');
  assert.equal(calls.filter(x => x.op === 'lookup').length, 1);
  assert.equal(r.cast.plan.indexed, false);
  assert.equal(r.cast.state, 'verified');
  assert.equal((await r.sceneObject.checkCast()).state, 'verified');
  const reopened = anim.scene.of(r.objectId);
  assert.equal((await reopened.checkCast()).state, 'unconfirmed');
  assert.equal((await reopened.checkCast(r.roles)).state, 'verified');
  assert.equal(calls.filter(x => x.op === 'object.release').length, 0);
  await reopened.release();
  assert.equal(calls.at(-1).op, 'object.release');
});

test('creation and bind failures keep the preflight but never imply a runtime read', async () => {
  for (const op of ['animscene.create', 'animscene.bind']) {
    const { play, calls } = fixture({ responses: { [op]: () => ({ ok: false, state: 'failed', reason: 'declined' }) } });
    const r = await play();
    assert.equal(r.state, 'failed');
    assert.equal(r.cast.state, 'unconfirmed');
    assert.equal(r.cast.plan.sites.length, 2);
    assert.ok(!calls.some(x => x.op === 'call'));
    assert.equal(calls.some(x => x.op === 'object.release'), op === 'animscene.bind');
  }
});

test('ordinary play stays opt-in: no new recipe or method requests', async () => {
  const { play, calls } = fixture({ states: [playing, ended] });
  const r = await play({ checkCast: false });
  assert.equal(r.state, 'completed');
  assert.ok(!('cast' in r));
  assert.ok(!calls.some(x => x.op === 'object.methods' || x.op === 'call'));
});

test('even plausible method data is not evidence if the method read failed', async () => {
  const { play } = fixture({ read: h => ({ ok: false, error: 'unsupported', cells: (h === key('lead') ? player : guest).split(':') }) });
  const r = await play();
  assert.equal(r.cast.state, 'unconfirmed');
  assert.match(r.cast.roles[0].reason, /unsupported/);
  assert.deepEqual(r.cast.plan.sites[0].confirmed, []);
});

test('missing direct roles and unsupplied alternatives do not trigger probes or unfairly fail a supplied actor', async () => {
  const { play, calls, me } = fixture();
  const r = await play({ roles: { lead: me } });
  assert.equal(r.cast.state, 'verified');
  assert.deepEqual(r.cast.plan.sites[0].missing, ['guest']);
  assert.deepEqual(r.cast.plan.sites[0].confirmed, ['lead']);
  assert.deepEqual(calls.filter(c => c.op === 'call').map(c => c.args[0]), [key('lead')]);
});

test('a timed-out scene with no stop readback is not reported stopped or released', async () => {
  const { play, calls } = fixture({ states: [playing], responses: {
    'animscene.stop': () => ({ ok: true, state: 'partial', value: { aborted: true, running: null } }),
  } });
  const r = await play({ timeoutMs: 0 });
  assert.equal(r.state, 'running');
  assert.equal(r.sceneObject.id, 'scene:3');
  assert.ok(calls.some(c => c.op === 'animscene.stop'));
  assert.ok(!calls.some(c => c.op === 'object.release'));
  assert.ok(r.warnings.some(w => /not confirmed/.test(w)));
});

test('failed and partial releases never turn into verified cleanup', async () => {
  for (const failed of [false, true]) {
    const { play } = fixture({ responses: {
      'object.release': () => ({ ok: !failed, state: failed ? 'refused' : 'partial', value: { released: !failed, unpinned: false } }),
    } });
    const r = await play();
    assert.equal(r.released, false);
    assert.equal(!!r.sceneObject, failed);
    assert.ok(r.warnings.some(w => /release/.test(w)));
  }
});
