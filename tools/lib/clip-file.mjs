// Reads a clip dictionary (.zcd) as `vicerpf extract` writes it: the clips, their length, their marks and which bones the
// animations under them move. Only the records are read, never the frames, so 62,000 files take about a minute.
// The layout was read from the files and checked against `vicerpf convert` (names, frames, tracks) and
// `openrage-cli rpf9 catalogue clips` (names, lengths). Offsets are of build 1794606036; a file that does not fit throws.
const BASE = 0x50000000;
const CLIPS = 0x48;                                                     // the hash table of clips: buckets, how many
const CLIP = { name: 0x28, type: 0x20, properties: 0x48, groups: 0x68, groupCount: 0x70, seconds: 0x78 };
const ANIM = { flags: 0x20, frames: 0x24, seconds: 0x28, name: 0x30, tracks: 0x60, trackCount: 0x68 };

export function readClips(d) {
  const N = d.length;
  const ptr = o => { if (o < 0 || o + 8 > N || d.readUInt32LE(o + 4)) return null; const v = d.readUInt32LE(o); return v < BASE || v - BASE >= N ? null : v - BASE; };
  const text = o => { if (o == null) return ''; const e = d.indexOf(0, o); return d.toString('latin1', o, e < 0 ? N : e); };
  // A name of up to 15 letters stands in the record itself, with its length in the last of the 16 bytes; else a pointer.
  const string = o => d[o + 15] & 0x80 ? d.toString('latin1', o, o + (d[o + 15] & 0x7f)) : text(ptr(o));
  // One use of an animation: which one, and from where to where in it.
  const use = at => { const a = ptr(at); return a == null ? null : { ...animation(a), from: d.readFloatLE(at + 0x28), to: d.readFloatLE(at + 0x2c) }; };
  const animation = a => {
    const at = ptr(a + ANIM.tracks), n = d.readUInt16LE(a + ANIM.trackCount), tracks = [];
    for (let i = 0; at != null && i < n && at + 12 * i + 12 <= N; i++) tracks.push([d.readUInt32LE(at + 12 * i), d.readUInt32LE(at + 12 * i + 4)]);
    return { name: string(a + ANIM.name), flags: d.readUInt16LE(a + ANIM.flags), frames: d.readUInt16LE(a + ANIM.frames), seconds: d.readFloatLE(a + ANIM.seconds), tracks };
  };
  const clip = c => {
    const r = { name: string(c + CLIP.name), type: d.readUInt32LE(c + CLIP.type), seconds: d.readFloatLE(c + CLIP.seconds), marks: [], animations: [], at: c };
    // Each property points back to its table, 16 bytes before the hash of its name.
    const p = ptr(c + CLIP.properties);
    if (p != null) for (let i = p + 0x28, left = d.readUInt32LE(p + 0x18), end = Math.min(N - 0x14, p + 0x100 + left * 0x48); i < end && left > 0; i += 8)
      if (ptr(i) === p) { r.marks.push(d.readUInt32LE(i + 0x10)); left--; }
    if (r.type === 2) {
      const g = ptr(c + CLIP.groups);
      for (let i = 0, n = d.readUInt16LE(c + CLIP.groupCount); g != null && i < n; i++) {
        const rows = ptr(g + 0x18 * i), m = d.readUInt16LE(g + 0x18 * i + 8);
        for (let k = 0; rows != null && k < m; k++) { const a = use(rows + 0x38 * k); if (a) r.animations.push(a); }
      }
    } else if (r.type === 1) {  // a clip that is one animation: the use stands in the clip, which has no length of its own
      const a = use(c + CLIP.groups);
      r.seconds = Math.max(0, d.readFloatLE(c + CLIP.groups + 0x2c) - d.readFloatLE(c + CLIP.groups + 0x28));
      if (a) r.animations.push(a);
    } else throw Error(`a clip of the unknown kind ${r.type}`);
    return r;
  };
  const out = [], buckets = ptr(CLIPS), n = d.readUInt32LE(CLIPS + 8);
  if (buckets == null) { if (!d.readUInt32LE(CLIPS + 0x10)) return out; throw Error('no clip table'); }
  for (let i = 0; i < n; i++) for (let e = ptr(buckets + 8 * i), guard = 0; e != null && guard++ < 1e5; e = ptr(e + 16)) { const c = ptr(e + 8); if (c != null) out.push(clip(c)); }
  if (out.length !== d.readUInt32LE(CLIPS + 0x10)) throw Error(`read ${out.length} of ${d.readUInt32LE(CLIPS + 0x10)} clips`);
  return out;
}
