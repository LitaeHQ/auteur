// A clip cut down to one arm. The game's bone filters know the arms only as a pair, and its clips move both, so whoever drives, holds something or
// leans on something lost the other hand to every gesture. A bone that a clip has no track for stays with what the body does anyway: so the clip is made
// again without the rest.
import crypto from 'node:crypto';
import { ClipError, KINDS, animationOf, clipOf, decode, joaat } from './clip-pack.mjs';

export const ONE_ARM = { rightArm: 'SKEL_R_CLAVICLE', leftArm: 'SKEL_L_CLAVICLE' };
// Leaving the other bones out is not all: whoever drives with the engine running has both hands held on the wheel, whatever a clip does with the arms
// (measured: the hand moved 8 cm in a wave of 60). What lets go of one is in the clip: a tag for each hand says how much it is held, and the game's own
// clips of a driver who does something with one hand have it at 0 there for as long as it is away. The names of its fields are not known, their hashes are.
const HOLD = { leftArm: 0x5dce3bfe, rightArm: 0x3c31f816 }, NONE = [0x0346bc37, 0x1dd06e38, 0x2028c70e, 0x67b98c71, 0x7ae9fcfc, 0xa5f6d578, 0xacab5ac9, 0xc5b03292], UNSET = [0x26eafe5b, 0x2abd6c34, 0x3a93156f, 0x673b8ec4, 0x869af3be, 0x886bd0b4, 0x8fced612, 0x980ea26e, 0xc6b62ea6], float = v => { const b = Buffer.alloc(4); b.writeFloatLE(v); return b.readUInt32LE(0); };
// (Not understood: with a tag beside it that holds the other hand on, no hand moved in one run and did in two others. Without it each of 11 tries did.)
export const letGo = arm => ({ name: HOLD[arm], from: 0, to: 1, values: [...NONE.map(name => ({ name, type: 1, value: 0 })), ...UNSET.map(name => ({ name, type: 1, value: float(-1) })), { name: 0x20fdfc74, type: 12, value: 0x30ac337f }, { name: 0x815a9dee, type: 12, value: 0x04bee39e }, { name: 0xdcc26aaa, type: 12, value: 0x30ac337f }, { name: 0xe7125eef, type: 3, value: 0 }].sort((a, b) => a.name - b.name) });
// bones: the skeleton, [{ name, up }]; all that hangs on a root, the fingers too.
export function bonesUnder(bones, root) {
  const up = new Map(bones.map(b => [b.name, b.up]));
  return new Set(bones.filter(b => { for (let n = b.name; n; n = up.get(n)) if (n === root) return true; return false; }).map(b => joaat(b.name)));
}
// c: a clip as readClips gives it; rows: its values by "bone:kind" at 30 frames a second, or null to read them from the clip itself.
// arm: whose hand is let go of.
export function cutTo(c, keep, { rows = null, name, arm = null }) {
  const out = [];
  for (const { animation: a } of c.parts) {
    const own = rows ? null : decode(a), kept = a.tracks.map((t, i) => ({ t, i })).filter(({ t }) => keep.has(t.bone) && (t.kind === KINDS.bonerotation || t.kind === KINDS.bonetranslation));
    if (!kept.length) continue;
    const tracks = kept.map(k => k.t), values = kept.map(({ t, i }) => { const v = rows ? { frames: rows.get(t.bone + ':' + t.kind) } : own[i]; if (!v || (!v.still && !v.frames)) throw new ClipError(`${c.name}: its values cannot be read`); return v; });
    const frames = Math.max(2, ...values.map(v => v.frames?.length ?? 0));
    // The game tells one list of tracks from another by this number. It is not known how the game's own are made, so it is one of its own for each list.
    const signature = crypto.createHash('sha256').update(tracks.map(t => `${t.bone}:${t.kind}:${t.type}`).join()).digest().readUInt32LE(0);
    out.push(animationOf({ name: `pack:/${name}_${out.length}.anim`, tracks, values, frames, seconds: c.seconds, signature, flags: a.flags & ~0x10 }));
  }
  if (!out.length) throw new ClipError(`${c.name} does not move that arm`);
  return clipOf(name, out, arm ? [letGo(arm)] : []);
}
