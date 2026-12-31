// The names of sounds that the files only give a number: the lower 29 bits of the joaat of the name. A single fit in a file of
// hundreds is chance (tens of thousands of words are tried), so a name only counts when a numbered row of three from its
// start fits (..._01, _02, _03): by chance that happens once in many millions of tries.
const add = (h, s) => { for (let i = 0; i < s.length; i++) { h = (h + s.charCodeAt(i)) | 0; h = (h + (h << 10)) | 0; h ^= h >>> 6; } return h; };
const end = h => { h = (h + (h << 3)) | 0; h ^= h >>> 11; h = (h + (h << 15)) | 0; return (h >>> 0) & 0x1fffffff; };
export const soundHash = name => end(add(0, name.toLowerCase()));
const ENDINGS = 'loop start stop end open close closed impact hit shot tail near far mid distant interior exterior int ext left right front rear back low high med medium light heavy soft hard fast slow short long a b c d e f l r on off beep reverse horn alarm siren idle main layer mech rattle squeak creak slide drop pickup grab land swing whoosh click press release push pull button switch lock unlock engine exhaust ignition wind water rain metal wood glass plastic concrete grass sand debris oneshot'.split(' ');
const MORE = ['', '_loop', '_l', '_r', '_a', '_b', '_c', '_start', '_stop', '_close', '_far', '_near', '_mid', '_int', '_ext', '_heavy', '_light', '_soft', '_hard'];

// Gives sounds of `files` their name where it is found; answers how many.
export function nameRows(files) {
  const words = new Set(ENDINGS); for (const f of files) for (const w of f.name.toLowerCase().split(/[._]/)) if (/^[a-z]/.test(w)) words.add(w);
  let named = 0;
  for (const f of files) {
    const by = new Map(f.sounds.filter(s => /^[0-9a-f]{8}$/.test(s.id)).map(s => [parseInt(s.id, 16), s])); if (by.size < 3) continue;
    const name = f.name.toLowerCase(), bases = new Set([name, name.replace(/\./g, '_'), ...name.split('.'), name.split('.').slice(1).join('_')].filter(Boolean));
    const row = (text, h) => {
      for (const [zero, bar] of [[2, '_'], [1, '_'], [2, '']]) {
        const no = i => bar + String(i).padStart(zero, '0');
        if (!by.has(end(add(h, no(1)))) || !by.has(end(add(h, no(2)))) || !by.has(end(add(h, no(3))))) continue;
        for (let i = 1; i < 100; i++) { const s = by.get(end(add(h, no(i)))); if (!s) break; if (!s.name) { s.name = text + no(i); named++; } }
      }
    };
    for (const b of bases) {
      const h = add(0, b); row(b, h);
      for (const w of words) for (const m of MORE) row(`${b}_${w}${m}`, add(h, `_${w}${m}`));
    }
  }
  return named;
}
