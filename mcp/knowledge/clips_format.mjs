// How the clip catalogue is kept on disk and in memory: names as three long strings, and a fixed number of bytes per clip.
// 478,000 clips as objects would take some 100 MB of memory; this way they take about their size on disk.
export const FORMAT = 2;
export const KINDS = ['unknown', 'person', 'face', 'animal', 'camera', 'object'];
export const LAYERS = [null, 'upper body', 'arms', 'head', 'additive'];
const BYTES = 9;  // name (3), milliseconds (3), what it moves (2), marks (1)
const NONE = 0xffffff;

const joaat = s => { let h = 0; for (const c of s.toLowerCase()) { h = (h + c.charCodeAt(0)) >>> 0; h = (h + (h << 10)) >>> 0; h = (h ^ (h >>> 6)) >>> 0; } h = (h + (h << 3)) >>> 0; h = (h ^ (h >>> 11)) >>> 0; return (h + (h << 15)) >>> 0; };
const ROTATION = 0x98e1750c, CAMERA_APPROVED = joaat('CameraApproved');
const BONES = { legs: ['SKEL_L_Thigh', 'SKEL_R_Thigh'], spine: ['SKEL_Spine0', 'SKEL_Spine3'], arms: ['SKEL_L_UpperArm', 'SKEL_R_UpperArm'], hands: ['SKEL_L_Finger00', 'SKEL_R_Finger00'], head: ['SKEL_Head'] };
const PART = new Map(Object.entries(BONES).flatMap(([part, names]) => names.map(n => [joaat(n), part])));

// The files do not mark a clip as looping. The game's own names do: of 28 such clips whose poses were decoded, 27 end in
// the pose they began with, and of 44 enter, exit and transition clips none did.
const ENDS = /(^|_)(enter|exit|intro|outro|trans(ition)?|start|stop|blend|to)(_|$)/, LOOPS = /(^|_)(idle|loop(ed|ing)?)(_|$)|^base(_|$)/;
export const loopsByName = clip => { const n = clip.toLowerCase(); return LOOPS.test(n) && !ENDS.test(n); };

// What one clip moves, from the animations under it: "<rig>@<skeleton>@...". A cutscene clip points at animations in another
// file, so only its name tells.
export function factsOf(clip, { animations = [], marks = [] } = {}) {
  const n = clip.toLowerCase(), first = animations[0]?.name.replace(/^pack:\//i, '').toLowerCase().split('@') ?? [];
  const rig = first[0] ?? '', moves = (first[1] ?? '').replace(/-.*/, '');
  let kind = 'unknown';
  if (marks.includes(CAMERA_APPROVED) || moves === 'player' || /(^|_)cam(era)?(_|\d|$)/.test(n)) kind = 'camera';
  else if (/^face_/.test(rig.replace(/^zzz_fast_/, '')) || /_face(_|$)/.test(n)) kind = 'face';
  else if (/^(biped|female|male_\w+|kid|infant)$/.test(moves)) kind = 'person';
  else if (/^(mammal|bird|reptile|fish|horse)/.test(rig) || /^cr[a-z]_/.test(moves)) kind = 'animal';
  else if (moves || /^(ib|prop)_/.test(n)) kind = 'object';
  let layer = null;
  if (kind === 'person') {
    const has = new Set();
    for (const a of animations) for (const [bone, track] of a.tracks) if (track === ROTATION && PART.has(bone)) has.add(PART.get(bone));
    if (/(^|_)add(itive)?(_|$)/.test(n)) layer = 'additive';
    else if (has.size && !has.has('legs')) layer = has.has('spine') && has.has('arms') ? 'upper body' : has.has('arms') || has.has('hands') ? 'arms' : 'head';
  }
  return { kind, moves: kind === 'object' || kind === 'animal' ? moves || n.replace(/\^.*$/, '') : '', layer, loops: loopsByName(clip) };
}

// A "mega" dictionary packs others: its clip "<dictionary>/<clip>" belongs to that dictionary, which the game knows and
// plays by its own name, and not by the name of the file. Here each clip goes to the dictionary it is played from.
export function unfold(dicts) {
  const out = new Map(), inside = new Map();
  for (const [dict, clips] of dicts) {
    out.set(dict, clips.filter(c => !c.clip.includes('/')));
    for (const c of clips) {
      const at = c.clip.lastIndexOf('/'), d = c.clip.slice(0, at).toLowerCase();
      if (at >= 0) (inside.get(d) ?? inside.set(d, new Map()).get(d)).set(c.clip.slice(at + 1), { ...c, clip: c.clip.slice(at + 1), loops: loopsByName(c.clip.slice(at + 1)) });
    }
  }
  for (const [d, clips] of inside) { const own = out.get(d) ?? [], has = new Set(own.map(c => c.clip)); out.set(d, [...own, ...[...clips.values()].filter(c => !has.has(c.clip))]); }
  return out;
}

const list = s => s ? s.split('\n') : [];
export function pack({ build, dicts, absent = [] }) {
  const names = [...dicts.keys()].sort(), clipNames = new Map(), moved = new Map([['', 0]]);
  const id = (m, k) => { let i = m.get(k); if (i === undefined) m.set(k, i = m.size); return i; };
  const total = names.reduce((n, d) => n + dicts.get(d).length, 0), counts = Buffer.alloc(names.length * 2), rows = Buffer.alloc(total * BYTES);
  let at = 0;
  names.forEach((d, i) => {
    const clips = [...dicts.get(d)].sort((a, b) => a.clip < b.clip ? -1 : a.clip > b.clip ? 1 : 0);
    if (clips.length > 0xffff) throw Error(`${d} has ${clips.length} clips`);
    counts.writeUInt16LE(clips.length, i * 2);
    for (const c of clips) {
      const kind = KINDS.indexOf(c.kind ?? 'unknown'), layer = LAYERS.indexOf(c.layer ?? null), m = id(moved, c.moves || '');
      if (kind < 0 || layer < 0 || m > 0xffff) throw Error(`${d}/${c.clip}: unknown facts`);
      rows.writeUIntLE(id(clipNames, c.clip), at, 3);
      rows.writeUIntLE(Number.isFinite(c.seconds) && c.seconds >= 0 ? Math.min(NONE - 1, Math.round(c.seconds * 1000)) : NONE, at + 3, 3);
      rows.writeUInt16LE(m, at + 6);
      rows[at + 8] = kind | layer << 3 | (c.loops ? 64 : 0);
      at += BYTES;
    }
  });
  return { format: FORMAT, build, totalDicts: names.length, totalClips: total, names: names.join('\n'), clipNames: [...clipNames.keys()].join('\n'), moved: [...moved.keys()].join('\n'),
    counts: counts.toString('base64'), rows: rows.toString('base64'), absent: absent.join('\n') };
}

// Opens what pack() made, or the catalogue as it was before ({ dicts: { name: [[clip, seconds]] } }), which has no facts and
// does not know which names are missing from the build.
export function open(doc) {
  if (!doc.format) {
    const dicts = new Map(Object.entries(doc.dicts || {}).map(([d, clips]) => [d.toLowerCase(), clips.map(([clip, seconds]) => ({ clip, seconds, loops: loopsByName(clip) }))]));
    return { ...open(pack({ build: doc.build, dicts })), complete: false };
  }
  if (doc.format !== FORMAT) throw Error(`the clip catalogue has format ${doc.format}, this reads ${FORMAT}: node tools/data/index-clips.mjs`);
  const names = list(doc.names), clipNames = list(doc.clipNames), moved = doc.moved.split('\n');
  const counts = Buffer.from(doc.counts, 'base64'), rows = Buffer.from(doc.rows, 'base64'), starts = new Uint32Array(names.length + 1);
  for (let i = 0; i < names.length; i++) starts[i + 1] = starts[i] + counts.readUInt16LE(i * 2);
  if (starts[names.length] * BYTES !== rows.length) throw Error('the clip catalogue is cut off');
  return {
    build: doc.build, complete: true, names, clipNames, starts, totalDicts: names.length, totalClips: starts[names.length], absent: list(doc.absent),
    nameId: i => rows.readUIntLE(i * BYTES, 3),
    kind: i => rows[i * BYTES + 8] & 7,
    loops: i => (rows[i * BYTES + 8] & 64) !== 0,
    clip(i) {
      const o = i * BYTES, ms = rows.readUIntLE(o + 3, 3), m = rows[o + 8];
      return { clip: clipNames[rows.readUIntLE(o, 3)], duration: ms === NONE ? null : ms / 1000, kind: KINDS[m & 7], moves: moved[rows.readUInt16LE(o + 6)] || null, layer: LAYERS[m >> 3 & 7], loops: (m & 64) !== 0 };
    },
  };
}
