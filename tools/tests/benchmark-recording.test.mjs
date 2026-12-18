// No game, capture helper or external agent. Use the actual runner with a disposable fixture host.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import os from 'node:os';
import { beginRecording } from '../bench/record.mjs';
import { trialOutcome } from '../bench/blind.mjs';

const dirFor = t => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-bench-'));
  t.after(() => fs.rmSync(d, { recursive: true, force: true }));
  return d;
};
const window = { minimized: false, visible: true, cloaked: false };
const clip = { requiresReview: true, reviewMedia: 'clip' };
const still = { requiresReview: true, reviewMedia: 'image-or-clip' };
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;

test('still evidence binds only a fresh helper PNG to this trial', async t => {
  const dir = dirFor(t);
  const bytes = Buffer.from('89504e470d0a1a0a0000000d', 'hex');
  const hash = createHash('sha256').update(bytes).digest('hex');
  const state = { state: 'captured', via: 'helper', frames: [{ issues: [], clockMs: 42, fresh: true, sha256: hash }] };
  const capture = { windows: async () => ({ window }), observe: async () => state };
  const run = async code => ({
    value: await new AsyncFunction('capture', code)(capture),
    images: [{ data: bytes.toString('base64'), mimeType: 'image/png' }],
  });
  const start = () => beginRecording(run, still, path.join(dir, 'trials.jsonl'), 30);
  const finish = await start();
  assert.deepEqual(fs.readdirSync(dir), []);
  const rec = await finish();
  assert.equal(rec.sha256, hash);
  assert.deepEqual(fs.readFileSync(path.join(dir, rec.name)), bytes);
  state.frames[0].fresh = false;
  const stale = await (await start())();
  assert.match(stale.error, /stale still/);
  assert.equal(trialOutcome(still, { value: { pass: true } }, false, null, { recording: stale }), 'capture-error');
  assert.equal(trialOutcome(still, { value: { pass: true } }, false, null, { recording: rec }), 'review');
  state.frames[0].fresh = true;
  state.frames[0].sha256 = 'wrong';
  assert.match((await (await start())()).error, /differs/);
});

test('reject minimized trials before filming; never fall back to an unqualified stop', async t => {
  const file = path.join(dirFor(t), 'trials.jsonl');
  let calls = 0;
  const capture = {
    windows: async () => ({ window: { ...window, minimized: true } }),
    start: async () => { calls++; return {}; },
    stop: async () => { throw Error('unexpected stop'); },
  };
  const run = async code => ({ value: await new AsyncFunction('capture', code)(capture) });
  await assert.rejects(beginRecording(run, clip, file, 90), /unminimized/);
  assert.equal(calls, 0);
  capture.windows = async () => ({ window });
  await assert.rejects(beginRecording(run, clip, file, 1750), /29 minutes/);
  await assert.rejects(beginRecording(run, clip, file, 90), /No capture response/);
  await assert.rejects(beginRecording(run, {}, file, 90), /visual task/);
  assert.equal(calls, 1);
});

test('the rehearsed CLI brackets motion and always cleans up, even on a bad recording', t => {
  const root = dirFor(t);
  const bench = path.join(root, 'tools/bench');
  for (const name of ['blind.mjs', 'record.mjs', 'trial-state.mjs', 'tasks/blind.json', 'rehearsed/orbit-camera.js', 'rehearsed/run.mjs']) {
    const target = path.join(bench, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(new URL('../bench/' + name, import.meta.url), target);
  }
  fs.mkdirSync(path.join(root, 'mcp/lang'), { recursive: true });
  fs.writeFileSync(path.join(root, 'mcp/lang/host.mjs'), `
    import fs from 'node:fs';
    import assert from 'node:assert/strict';
    // The reference script runs in a process of its own (a named client), so what happened is kept in files.
    const read = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
    const events = { push: e => fs.writeFileSync('events.json', JSON.stringify([...read('events.json', []), e])), };
    if (!process.env.AUTEUR_CLIENT) { fs.rmSync('events.json', { force: true }); fs.rmSync('released.json', { force: true }); }
    let out;
    const ok = value => ({ ok: true, state: 'verified', value });
    const cam = {
      acquire: async () => { events.push('orbit'); return ok({acquired:true}); },
      lookAt: async () => ok({}),
      status: async () => { events.push('read'); return ok({leaseHeld:false, active:false, rendering:false, ownedCamCount:0}); },
      release: async () => { fs.writeFileSync('released.json', 'true'); return ok({released:true}); },
    };
    const game = { jobs: async () => [], status: async () => ({build: 1, instance: 'one', protocol: 4, simulator: false, client: process.env.AUTEUR_CLIENT || ''}),
      clock: async () => ({hours: 12, minutes: 0}), setClock: async () => {} };
    let at = [0, 0, 0];   // the task's stage moves the player to its ground and checks that it arrived
    const me = { pos: async () => at, vehicle: async () => null, teleport: async to => { at = [...to]; } };
    const spawn = { recent: async () => [] };
    const entity = async () => { throw Error('none'); };
    const capture = {
      windows: async () => ({window: { visible:true, minimized:false, cloaked:false }}),
      start: async opts => {
        events.push('start');
        assert.equal(opts.audio,false);
        assert.equal(opts.overlay,false);
        assert.equal(opts.maxSeconds,150);
        out = opts.out;
        return {clip:9};
      },
      stop: async id => {
        assert.equal(id,9);
        assert.ok(read('released.json', false));
        events.push('stop');
        fs.writeFileSync(out, Buffer.from('000000206674797069736f6d','hex'));
        return { clip:id, path:out, stopped:process.env.STOP_TEST, startClockMs:1, endClockMs:3000,
          frames:{written:60,repeated:0,minimized:0,errors:0}, file:{videoFrames:60,ok:true},sheet:{decodedFrames:6} };
      },
    };
    const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
    export class LanguageHost {
      async run(code) {
        try { return ok(await new AsyncFunction('cam','game','spawn','capture','sleep','me','entity',code)(cam,game,spawn,capture,async()=>{}, me, entity)); }
        catch (e) { return { ok: false, error: String(e.message || e) }; }
      }
    }
  `);
  const cli = (reason, expect, record = true) => {
    const r = spawnSync(process.execPath, ['tools/bench/rehearsed/run.mjs', 'orbit-camera', ...(record ? ['--record'] : [])],
      { cwd: root, env: { ...process.env, STOP_TEST: reason }, encoding: 'utf8' });
    assert.equal(r.status, expect, r.stderr || r.stdout);
    const events = JSON.parse(fs.readFileSync(path.join(root, 'events.json'), 'utf8'));
    if (record) {
      assert.ok(events.indexOf('start') > -1 && events.indexOf('start') < events.indexOf('orbit'));
      assert.ok(events.indexOf('stop') > events.indexOf('orbit'));
      // After the film stops: the task's cleanup reads the camera, then the harness's own idle readback does.
      assert.deepEqual(events.slice(-3), ['stop', 'read', 'read']);
    } else assert.equal(events.includes('start'), false);
    return JSON.parse(r.stdout);
  };
  const recorded = cli('stopped', 0);
  assert.equal(recorded.outcome, 'review');
  assert.match(recorded.recording.name, /^trial-.+\.mp4$/);
  assert.match(recorded.recording.sha256, /^[a-f0-9]{64}$/);
  assert.equal(recorded.recording.videoFrames, 60);
  assert.equal(recorded.cleanupError, null);
  const short = cli('reached its size cap', 1);
  assert.equal(short.outcome, 'capture-error');
  assert.match(short.recording.error, /size cap/);
  assert.equal(short.cleanupError, null);
  assert.equal(cli('stopped', 0, false).recording, undefined);
});
