// A clip cut down to one arm: only that arm is in it, moving as it did, and its hand is let go of. Made up, no game files needed.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { KINDS, animationOf, clipOf, decode, joaat, pack } from '../../mcp/lang/clip-pack.mjs';
import { ONE_ARM, bonesUnder, cutTo } from '../../mcp/lang/part-clip.mjs';

const BONES = [['SKEL_ROOT', null], ['SKEL_Spine', 'SKEL_ROOT'], ['SKEL_R_CLAVICLE', 'SKEL_Spine'], ['SKEL_R_UpperArm', 'SKEL_R_CLAVICLE'], ['SKEL_R_Hand', 'SKEL_R_UpperArm'], ['SKEL_L_CLAVICLE', 'SKEL_Spine'], ['SKEL_L_UpperArm', 'SKEL_L_CLAVICLE']].map(([name, up]) => ({ name, up }));
const turn = d => [0, 0, Math.sin(d / 114.59156), Math.cos(d / 114.59156)], FRAMES = 31;
const clip = names => clipOf('both', [animationOf({ name: 'pack:/both.anim', seconds: 1, frames: FRAMES, signature: 7, flags: 0, tracks: names.map(n => ({ bone: joaat(n), kind: KINDS.bonerotation, type: 0 })), values: names.map((_, k) => ({ frames: Array.from({ length: FRAMES }, (_, i) => turn(i + 10 * k)) })) })]);

test('one arm is left of the clip, moves as before, and its hand alone is let go of', () => {
  const names = BONES.map(b => b.name), whole = clip(names), before = decode(whole.parts[0].animation), marks = new Set();
  for (const [arm, side] of [['rightArm', '_R_'], ['leftArm', '_L_']]) {
    const c = cutTo(whole, bonesUnder(BONES, ONE_ARM[arm]), { name: arm, arm }), a = c.parts[0].animation, want = names.filter(n => n.includes(side));
    assert.deepEqual(a.tracks.map(t => t.bone).sort(), want.map(joaat).sort());
    decode(a).forEach((v, i) => v.frames.forEach((q, f) => { const old = before[names.findIndex(n => joaat(n) === a.tracks[i].bone)].frames[f]; assert.ok(Math.abs(q.reduce((n, x, k) => n + x * old[k], 0)) > 0.99999, `${arm}, track ${i}, frame ${f}`); }));
    const { tags } = pack(c);
    assert.equal(tags.length, 1); assert.deepEqual([tags[0].from, tags[0].to], [0, 1]); marks.add(tags[0].name);
    assert.notEqual(a.signature, whole.parts[0].animation.signature);
  }
  assert.equal(marks.size, 2);
});
test('a clip without that arm is refused in plain words', () => {
  assert.throws(() => cutTo(clip(['SKEL_ROOT', 'SKEL_L_UpperArm']), bonesUnder(BONES, ONE_ARM.rightArm), { name: 'x', arm: 'rightArm' }), /does not move that arm/);
});
