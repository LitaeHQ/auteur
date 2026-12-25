import test from 'node:test';
import assert from 'node:assert/strict';
import { install, api } from '../../mcp/lang/modules/capture.mjs';

const rendering = (framing = {}, value = {}) => ({ ok: true, state: 'verified', value: {
  rendering: true, framing: { onScreen: true, occlusionChecked: true, occluded: false, ...framing }, ...value
} });
// Before the first picture of a game's window comes one small look at whether that window gives any picture at all.
const isLook = q => q.maxWidth === 160 && q.overlay === false;
const context = (answer = rendering(), { reply = {}, helperFailure = null, sleepFailure = null } = {}) => {
  const events = [], s = { h: { pid: 3 }, images: [] };
  const still = {
    data: 'c3ludGhldGljIGZpeHR1cmU=', mimeType: 'image/png', width: 8, height: 8,
    sourceWidth: 8, sourceHeight: 8, ms: 1, bytes: 17,
    overlay: { requested: false, included: false }, window: { minimized: false },
    frame: { clockMs: 42, ageMs: 0 }, ...reply
  };
  const cap = { built: () => true, async call(cmd, request) {
    if (isLook(request)) return { black: false };
    events.push(['still', cmd, request.fresh]); if (helperFailure) throw helperFailure; return still;
  } };
  const ctx = {
    s, Group: class {}, Entity: class {}, GtaError: Error,
    me: {}, files: { async screenshot() {
      events.push(['fallback']); return { data: still.data, mimeType: still.mimeType };
    } },
    sleep: async ms => { events.push(['wait', ms]); if (sleepFailure) throw sleepFailure; },
    req: async name => {
      events.push([name]); if (name === 'camera.lookAt') return answer;
      if (name === 'frame.save') return { ok: false, state: 'unsupported', reason: 'no frame of the game here' };
      assert.equal(name, 'camera.release'); return { state: 'verified' };
    }
  };
  const { globals: { shot } } = install(ctx, cap);
  return { s, events, shot: options => shot({ focus: [0, 3, 0], angleDeg: 0, ...options }) };
};

test('separate a completed cut settle, camera-at-aim framing, requested fresh still and unknown optical focus', async () => {
  const f = context(), r = await f.shot({ fresh: true });
  assert.deepEqual(f.events, [['camera.lookAt'], ['wait', 450], ['still', 'still', true], ['camera.release']]);
  assert.deepEqual(r.cutSettle, { requestedMs: 450, waitCompleted: true, transitionVerified: null });
  assert.equal(r.freshRequested, true);
  assert.equal(r.frame.clockMs, 42);
  assert.equal(r.framingVerified, true);
  assert.deepEqual(r.framingEvidence, {
    source: 'director-projection-and-raycast', observedAt: 'camera-aim', synchronizedToCapture: false,
    aimVerified: true, rendering: true, onScreen: true, occlusionChecked: true, occluded: false
  });
  assert.equal(r.focusVerified, true);
  assert.equal(r.opticalFocusVerified, null);
  assert.equal(f.s.images[0].opticalFocusVerified, null);
  const shot = api.find(x => x.name === 'shot');
  assert.match(shot.sig, /cutSettleMs = 450/);
  assert.match(shot.summary, /not optical focus/);
});

test('missing ray, occluded or off-screen target, and failed aim cannot earn explicit framing from the legacy flag', async () => {
  const cases = [
    [rendering({ occlusionChecked: false, occluded: null }, { focusVerified: true }), null],
    [rendering({ occluded: true }, { focusVerified: true }), false],
    [rendering({ onScreen: false }, { focusVerified: true }), false],
    [rendering({}, { rendering: false, focusVerified: true }), false],
    [{ ...rendering({}, { focusVerified: true }), ok: false }, null],
    [{ ...rendering({}, { focusVerified: true }), state: 'failed' }, null]
  ];
  for (const [reply, expected] of cases) {
    const f = context(reply), r = await f.shot({ cutSettleMs: 0 });
    assert.equal(r.framingVerified, expected);
    assert.equal(r.focusVerified, true); // wire compatibility for the historical camera hint
    assert.equal(r.opticalFocusVerified, null);
    // A target reported off screen right after the cut is asked about once more: the first answer can be for the
    // frame before the new view rendered. Every other answer is taken as given.
    const asked = reply.ok !== false && reply.value.framing.onScreen === false ? [['camera.lookAt'], ['camera.lookAt']] : [['camera.lookAt']];
    assert.deepEqual(f.events, [...asked, ['still', 'still', false], ['camera.release']]);
    if (reply.ok === false || reply.state !== 'verified') assert.equal(r.cutSettle, undefined);
  }
  const legacyOnly = context({ state: 'verified', value: { focusVerified: true } });
  assert.equal((await legacyOnly.shot({ cutSettleMs: 0 })).framingVerified, null);
});

test('verified aim does not cause a stale, minimized or fallback still to gain freshness or optical evidence', async () => {
  const stale = context(rendering(), { reply: { freshNote: 'last known frame', window: { minimized: true } } });
  const a = await stale.shot({ fresh: true, cutSettleMs: 50 });
  assert.equal(a.framingVerified, true);
  assert.equal(a.opticalFocusVerified, null);
  assert.equal(a.freshRequested, true);
  assert.equal(a.freshNote, 'last known frame');
  assert.equal(a.window.minimized, true);
  const f = context(rendering(), { helperFailure: Error('no helper frame') });
  const b = await f.shot({ fresh: true, cutSettleMs: 4000 });
  assert.equal(b.via, 'powershell');
  assert.equal(b.freshRequested, true);
  assert.equal(b.frame, undefined);
  assert.equal(b.opticalFocusVerified, null);
  assert.equal(b.framingEvidence.synchronizedToCapture, false);
  assert.deepEqual(f.events, [['camera.lookAt'], ['wait', 3000], ['still', 'still', true], ['frame.save'], ['fallback'], ['camera.release']]);
});

test('an aborted timed settle releases the camera without a helper call or attachment', async () => {
  const f = context(rendering(), { sleepFailure: Error('stopped') });
  await assert.rejects(() => f.shot({ fresh: true }), /stopped/);
  assert.deepEqual(f.events, [['camera.lookAt'], ['wait', 450], ['camera.release']]);
  assert.equal(f.s.images.length, 0);
});


test('warnings attribute negatives to verified aim, not pixels in the attached image', async () => {
  const away = await context(rendering({ onScreen: false })).shot({ cutSettleMs: 0 });
  assert.equal(away.warning, 'the director reported the target off screen before capture');
  const cover = await context(rendering({ occluded: true, occludedBy: 'test screen' })).shot({ cutSettleMs: 0 });
  assert.match(cover.warning, /director reported an occluded aim-time ray \(test screen\)/);
  assert.doesNotMatch(cover.warning, /(?:this picture|captured pixels)/i);
  const unknown = await context(rendering({ occlusionChecked: false, occluded: true })).shot({ cutSettleMs: 0 });
  assert.equal(unknown.warning, undefined);
  const failed = await context({ ...rendering({ onScreen: false }), ok: false }).shot({ cutSettleMs: 0 });
  // A failed aim is said, as a fact about the camera, still not about the pixels.
  assert.match(failed.warning, /^the camera director did not aim at the focus \(/);
  assert.doesNotMatch(failed.warning, /(?:this picture|captured pixels)/i);
});
