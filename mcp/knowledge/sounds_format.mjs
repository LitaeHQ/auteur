// How the catalogue of the game's sounds is kept (tools/data/index-sounds.mjs makes it, sounds_index.mjs reads it): per file a row
// [entry, sounds], and per sound its number, its measured values in one short list, and its name where that is known.
export const FORMAT = 1;
// audio.rpf/sfx/core.ambience.waveloaded.rpf/x.awc is of the group "ambience": what the archives are called says how the game
// loads them, and only the first word what they are about.
export const groupOf = entry => entry.startsWith('pack/') ? 'minigame' : /\/core\.([a-z]+)/.exec(entry)?.[1] ?? 'other';
export function pack({ build, files }) {
  return { format: FORMAT, build, files: files.map(f => [f.entry, f.sounds.map(s => [s.id, s.s, s.db, s.tint, s.hz ?? 0, s.beat ?? 0, s.on ?? 0, (s.steady ? 1 : 0) | (s.silent ? 2 : 0), s.ch ?? 1, ...(s.name ? [s.name] : [])])]) };
}
export function open(doc) {
  if (doc?.format !== FORMAT) throw Error(`sounds: format ${doc?.format} is not read here`);
  return { build: doc.build, files: doc.files.map(([entry, sounds]) => ({ entry, group: groupOf(entry), name: entry.slice(entry.lastIndexOf('/') + 1).replace(/\.awc$/, ''),
    sounds: sounds.map(([id, s, db, tint, hz, beat, on, is, ch, name]) => ({ id, s, db, tint, ...(hz ? { hz } : {}), ...(beat ? { beat, on } : {}), ...(is & 1 ? { steady: true } : {}), ...(is & 2 ? { silent: true } : {}), ch, ...(name ? { name } : {}) })) })) };
}
