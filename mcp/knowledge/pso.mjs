// Reading the XML vicerpf writes for the game's PSO resources (map placements .zmap, archetype definitions .ztyp).
// GTA VI stores most member names of these structures as hashes only, so the XML says <_0xD9EF8236> where GTA V's
// files said <bbMin>. MEMBERS below names the hashes this code relies on. Each was identified from the files
// themselves, not guessed from GTA V alone: the hash is the joaat of GTA V's member name where one matched
// (archetypes, entities, rooms, portals, corners), else by its values across many files (a box minimum is always
// below its maximum, an archetype's sphere radius matches the vi-data dump's bs_radius, a portal's two room
// indices stay inside the interior's room list). tools/extract-assets.mjs reports how many records each name read.
import fs from 'node:fs';

export const MEMBERS = {
  archetypes: '_0x018A3B1B', entities: '_0xCCAB9307', rooms: '_0xCD20D7A8', portals: '_0x89F7E992', corners: '_0x4F42AEB3',
  bbMin: '_0xD9EF8236', bbMax: '_0xE78AA618', bsCentre: '_0xD61872FF', bsRadius: '_0x82E8C5DE', lodDist: '_0xBF74DFA7',
  assetType: '_0x069004B2', textureDictionary: '_0x66D9CB52', drawableDictionary: '_0x96B4753E', physicsDictionary: '_0x9A77C7C5',
  hdTextureDist: '_0xAD5D5B4C', archetypeKind: '_0x07D164A8', drawable64: '_0x99D56B7B', fragment64: '_0xD76AC020',
  entityArchetype: '_0xA023A02C',
  roomFrom: '_0xF470D2FD', roomTo: '_0x9B649621', attached: '_0x8E05312C', portalCount: '_0x41E225B3',
};

// A small tree: { tag, type, attrs, text, kids }. The files vicerpf writes put one element per line, but nothing
// here depends on that.
export function parseXml(text) {
  const root = { tag: '#root', kids: [] }, stack = [root];
  const re = /<(\/?)([A-Za-z_][\w.:-]*)([^>]*?)(\/?)>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>/g;
  let m, last = 0;
  while ((m = re.exec(text))) {
    const top = stack[stack.length - 1];
    if (m.index > last && top.tag !== '#root') { const t = text.slice(last, m.index).trim(); if (t) top.text = (top.text || '') + t; }
    last = re.lastIndex;
    if (!m[2]) continue;
    if (m[1]) { stack.pop(); continue; }
    const attrs = {};
    for (const a of m[3].matchAll(/([\w:-]+)="([^"]*)"/g)) attrs[a[1]] = a[2];
    const node = { tag: m[2], attrs, kids: [] };
    top.kids.push(node);
    if (!m[4]) stack.push(node);
  }
  return root;
}
export const parseFile = file => parseXml(fs.readFileSync(file, 'utf8'));

export const child = (n, tag) => n?.kids.find(k => k.tag === tag);
export const items = (n, tag) => child(n, tag)?.kids.filter(k => k.tag === 'Item') ?? [];
export const val = (n, tag) => child(n, tag)?.text;
export const nums = (n, tag) => (val(n, tag) ?? '').split(',').map(Number).filter(Number.isFinite);
export const int = (n, tag) => { const v = val(n, tag); return v === undefined ? undefined : /^0x/i.test(v) ? parseInt(v, 16) : Number(v); };
// A name hash as the files print it: 0x1234ABCD, or 0 for none.
export const hash = (n, tag) => { const v = val(n, tag); return v && v !== '0x00000000' ? v.toUpperCase().replace('0X', '0x') : null; };

// Every element anywhere below n with this tag.
export function* walk(n, tag) {
  for (const k of n.kids) { if (k.tag === tag) yield k; yield* walk(k, tag); }
}
