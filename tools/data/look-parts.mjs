// Builds mcp/knowledge/data/looks-<build>.json: what every ready-made Look of every ped model consists of, for
// looks.list, looks.query and looks.find (read by mcp/knowledge/look_parts.mjs),
//
//   node tools/data/look-parts.mjs           writes the file (it says how long that took)
//   node tools/data/look-parts.mjs --check   builds it and says whether the file here is the same
//
// and how each piece looks: its colour, print and length (garment-looks.mjs), for the pieces of the shops' catalogue too.
//
// Three sources, joined on the game's own numbers, so no Look is matched by likeness:
//   kitped_definitions.zmt (packs.rpf)      per model (joaat of its name) a list of 32-byte entries: the Look's id as the
//                                           running game gives it, then the id of an outfit
//   data/peds-catalogue-<build>.tsv         per outfit id its pieces: the part of the body and the drawable's key
//   vicerpf's list of names                 the name of each drawable: "hatcapcasual_mr1_001_regular_ws00_full"
// The build stops when an entry's outfit is not in the catalogue or a model's outfits are not all of one kit.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { ROOT, GAME, VICERPF } from '../vicerpf-client.mjs';
import { joaat, modelKey } from '../../mcp/natives.mjs';
import { RECOVERED } from '../../mcp/knowledge/ped_recovered.mjs';
import { garmentName } from '../../mcp/knowledge/ped_traits.mjs';
import { classOfSlot } from '../../mcp/knowledge/clothing_classes.mjs';
import { garments as garmentsOf, kitFiles, averagesOf, lengthsOf, cat as readEntry, scratch } from './garment-looks.mjs';

const KNOW = path.join(ROOT, 'mcp', 'knowledge'), DATA = path.join(KNOW, 'data');
const fail = why => { console.error(why); process.exit(1); };
const began = Date.now(), hex8 = v => (v >>> 0).toString(16).toUpperCase().padStart(8, '0');

// The parts of the body the kit files know by a hash, by the names whose joaat they are. Those of the wardrobe keep its class.
const WARDROBE = ['hats', 'bandanas', 'haircaps', 'helmets', 'headphones', 'masks', 'wraps', 'shades', 'goggles', 'tanktops', 'tshirts', 'shirts', 'sweatshirts', 'hoodies', 'jackets', 'coats', 'gilets', 'vests', 'armortorso', 'armorarm', 'armorleg',
  'dress', 'fullbody', 'costume', 'swimsuit', 'pants', 'shorts', 'skirts', 'undies', 'bras', 'lingerie', 'socks', 'shoes', 'boots', 'gloves', 'backpacks', 'handbags', 'dufflebags', 'slings', 'parachutes', 'watches', 'bracelets', 'necklaces', 'rings', 'piercings', 'hair', 'beard'];
const MORE = { specs: 'glasses', teethaccs: 'grill', armorloadout: 'armour', bodypiercings: 'piercing', bodysuit: 'bodysuit', bodice: 'top', basetops: 'top', basebottoms: 'underwear', mustache: 'beard', chops: 'beard', stubble: 'beard', wigs: 'hair',
  neckwear: 'neckwear', aprons: 'apron', badges: 'badge', patches: 'patches', pins: 'pin', tags: 'name tag', beltattachments: 'belt gear', beltbuckles: 'belt buckle', holstersleg: 'holster', holstersshoulder: 'holster', holsterswaist: 'holster', suspenders: 'suspenders',
  anklets: 'anklet', hairaccs: 'hair accessory', towel: 'towel', medical: 'bandage', lights: 'light', camera: 'camera' };
// Parts no name was found for, by the pieces filed there: a second wrist, chains, single piercings, and what is fitted on a head.
const NAMELESS = { '192E2C0B': 'bracelet', '30A19102': 'body chain', CC2298F7: 'piercing', '0F327CC6': 'piercing', DF1E409B: 'piercing', '5C2426FA': 'piercing', '93D0787E': 'piercing' };
const classOf = new Map([...WARDROBE.map(n => [hex8(joaat(n)), classOfSlot(n)]), ...Object.entries(MORE).map(([n, c]) => [hex8(joaat(n)), c]), ...Object.entries(NAMELESS)]);
const partHash = p => (p.startsWith('hash_') ? p.slice(5).toUpperCase() : hex8(joaat(p)));
const WHOLE_PERSON = '8821AB7C';  // "..._legacypedcs_..._fullbody": a whole person as one mesh

const SLEEVED = new Set(['shirt', 'top', 'jacket', 'hoodie', 'sweater']), HEMMED = new Set(['dress', 'skirt']);
// A drawable's name -> [name, cut, more words], or null when it is a part of the body or cannot be seen.
function describe(drawable, cls) {
  if (/^invisible|^cr[abcfimr]_/.test(drawable)) return null;
  const bits = drawable.split('_');
  let g = null;
  // One made for a single character has their name in front: "cs_kenton_hatbeanie_mr1_001_...".
  for (const b of bits) { if (/^[a-z]r?\d$|^\d+$/.test(b)) break; g = /^[a-z]+$/.test(b) ? garmentName(b) : null; if (g && NOUN.test(b)) break; g = null; }
  if (g?.hair) return [g.word.replace(/ hair$/, ''), '', 'hair'];
  const beard = /(?:^|_)(?:beard|mustache|chops|stubble)([a-z]*)_/.exec(drawable);
  if (cls === 'beard') return [{ full: 'full beard', goatee: 'goatee', stache: 'moustache', chevron: 'moustache', stubble: 'stubble', regular: 'stubble', box: 'box beard', pencil: 'pencil beard', mutton: 'mutton chops' }[beard?.[1]] || 'beard', '', 'beard'];
  let cut = '';
  if (SLEEVED.has(cls)) cut = bits.includes('non') ? 'sleeveless' : bits.includes('short') ? 'short sleeve' : bits.includes('long') && cls !== 'jacket' && cls !== 'hoodie' && cls !== 'sweater' ? 'long sleeve' : '';
  if (HEMMED.has(cls) && !/jumpsuit/.test(drawable)) cut = bits.includes('long') ? 'long' : bits.includes('high') ? 'short' : '';
  const more = /shades/.test(drawable) ? 'sunglasses' : /shoes/.test(drawable) ? 'shoes' : /boots/.test(drawable) ? 'boots' : /pants/.test(drawable) ? 'pants' : /hatcap/.test(drawable) ? 'cap' : /hat/.test(bits.find(b => NOUN.test(b)) || '') ? 'hat' : '';
  return [g?.word || cls, cut, more];
}
const NOUN = /^(?:tshirt|shirt|tanktop|sweatshirt|hoodie|jacket|coat|vest|gilet|dress|skirt|pants|shorts|undies|bra(?!celet)|lingerie|swimsuit|bodysuit|bodice|costume|apron|shoes|boots|socks|gloves|hat|helmet|haircap|bandana|wrap|masks|shades|specs|goggles|headphones|badge|patch|pins|belt|holster|armor|backpack|handbags|duffle|neckwear|necklace|bodychain|bracelet|watch|rings|pierc|earring|anklet|suspenders|towel|wig|tag|medical|lights|camera|hair|fitted|slings|scarf|flightsuit|basetops|basebottoms|teethaccs|neck|overalls|fullbody)/;
// Families whose own word says little: [family, name], with the class where the part of the body has none.
const SPOKEN = { fittedheadlamp: ['headlamp', 'light'], fittedshowercap: ['shower cap', 'hat'], basebottomstights: ['tights'], basebottomssports: ['compression shorts'], slingsmedical: ['medical sling'], medicaldressing: ['bandage'], hairaccsband: ['headband'], hairaccessoriescuff: ['hair cuff'],
  neckwearsailortie: ['sailor tie'], fullbodyflightsuit: ['flight suit'], hatvisor: ['visor'], hatbeanie: ['beanie'], hatflatcap: ['flat cap'], hattophat: ['top hat'], shoesflippers: ['flippers'], patchswatgeneric: ['swat patches'], patchpolicegeneric: ['police patches'], undiesswim: ['swim bottoms'], undiesjammers: ['jammers'] };

// ---- the sources ------------------------------------------------------------------------------------------------------
const cat = fs.readdirSync(DATA).filter(f => /^peds-catalogue-\d+\.tsv$/.test(f)).sort().at(-1);
if (!cat) fail('mcp/knowledge/data/peds-catalogue-<build>.tsv is not here: node tools/data/ped-kits.mjs makes it.');
if (!GAME) fail('Where are the game\'s own files? Set AUTEUR_GAME_DIR to the folder with its .rpf archives.');
const build = Number(/\d+/.exec(cat)[0]), kits = new Map(), wanted = new Map();
for (const line of fs.readFileSync(path.join(DATA, cat), 'latin1').split('\n').slice(1)) {
  const [kit, outfit, , parts] = line.split('\t');
  if (!parts) continue;
  const list = [];
  for (const p of parts.split(',')) { const [part, item, variant, d] = p.split('/'); if (d?.startsWith('hash_')) { const k = d.slice(5).toUpperCase(); list.push([part === 'none' ? null : partHash(part), k, item, variant]); wanted.set(k, null); } }
  const key = kit.slice(5).toLowerCase();
  (kits.get(key) ?? kits.set(key, new Map()).get(key)).set(parseInt(outfit.slice(5), 16) >>> 0, list);
}
// The pieces themselves, from the kit files, and those the shops sell: what the item catalogue calls clothing.
const tmp = scratch();
process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true }));
const shelf = readEntry(GAME, 'packs.rpf/packs/base/data/character_kits_streamed.zmt'), [streamed, averages] = await Promise.all([kitFiles(GAME, tmp), averagesOf(GAME)]);
const cloth = garmentsOf(function* () { yield shelf; yield* streamed(); }, readEntry(GAME, 'data.rpf/data/pedgarmentpresets_v2.zmt'), readEntry(GAME, 'packs.rpf/packs/base/data/settings.zmt'), averages);
const num = v => (v.startsWith('hash_') ? parseInt(v.slice(5), 16) : joaat(v)) >>> 0, BASE = num('base');
const listed = path.join(KNOW, 'raw', 'vi-data', 'items.json'), sold = (fs.existsSync(listed) ? JSON.parse(fs.readFileSync(listed, 'utf8')).items : []).filter(i => i.category === 'clothing').map(i => parseInt(i.id, 16) >>> 0).filter(id => cloth.items.has(id));
const soldAs = new Map(sold.map(id => [id, cloth.drawable(id)?.toUpperCase()]).filter(x => x[1]));
for (const d of soldAs.values()) if (!wanted.has(d)) wanted.set(d, null);
for (const line of fs.readFileSync(process.env.VICERPF_NAMES || path.join(process.env.LOCALAPPDATA || '', 'vicerpf', 'names.txt'), 'latin1').split(/\r?\n/)) {
  if (!/_\d/.test(line)) continue;  // every piece has a number in its name; most of a million names do not
  const name = line.replace(/\.[^.]*$/, '').toLowerCase(), key = name && modelKey(name).toString(16).toUpperCase().padStart(16, '0');
  if (wanted.get(key) === null) wanted.set(key, name);
}
const zmt = execFileSync(VICERPF, ['cat', path.join(GAME, 'packs.rpf/packs/base/data/kitped_definitions.zmt')], { maxBuffer: 1 << 28 });

// ---- kitped_definitions.zmt -------------------------------------------------------------------------------------------
// A model's row is its hash, 0, the number of its Looks twice, and where they stand (block in the low 20 bits, offset
// above). The blocks' own places are not in a table we can read, so each is found as the one place where every entry of
// every row names an outfit of the catalogue and each row's outfits are all of one kit.
const dump = JSON.parse(fs.readFileSync(path.join(KNOW, 'raw', 'peds.json'), 'utf8')), hashes = new Set(dump.map(d => d.Hash >>> 0));
const kitsOf = new Map();
for (const [key, outfits] of kits) for (const id of outfits.keys()) (kitsOf.get(id) ?? kitsOf.set(id, []).get(id)).push(key);
const ENTRY = 32, entry = i => (i + ENTRY <= zmt.length ? kitsOf.get(zmt.readUInt32LE(i + 4)) : undefined);
let first = 0;
while (first < zmt.length && !(entry(first) && entry(first + ENTRY) && entry(first + 2 * ENTRY))) first += 8;
const rows = [];
for (let o = 0; o + 24 <= first; o += 8) {
  const hash = zmt.readUInt32LE(o), n = zmt.readUInt32LE(o + 8), ref = zmt.readBigUInt64LE(o + 16);
  if (hashes.has(hash) && !zmt.readUInt32LE(o + 4) && n === zmt.readUInt32LE(o + 12) && n <= 500) rows.push({ hash, n, block: Number(ref & 0xfffffn), off: Number(ref >> 20n) });
}
const kitOfRow = (r, base) => {
  let left = null;
  for (let i = 0; i < r.n; i++) { const k = entry(base + r.off + i * ENTRY); if (!k) return null; left = left ? left.filter(x => k.includes(x)) : k; if (!left.length) return null; }
  return left;
};
const models = new Map(), placed = [];
// kit key -> the joaat of its model's name, where the name is known
const nameOf = new Map(JSON.parse(fs.readFileSync(path.join(KNOW, 'raw', 'game', 'cache', 'catalogue', 'ped.json'), 'utf8')).map(p => [p.key, p.id]).concat(RECOVERED.map(n => [modelKey(n).toString(16).padStart(16, '0'), n])).filter(x => x[1]).map(([k, n]) => [k, joaat(n) >>> 0]));
for (const [block, mine] of Map.groupBy(rows.filter(r => r.n), r => r.block)) {
  const bases = [];
  for (let base = first - 4096 < 0 ? 0 : first - 4096; base < zmt.length; base += 8) if (mine.every(r => kitOfRow(r, base))) bases.push(base);
  if (bases.length !== 1) fail(`kitped_definitions.zmt: block ${block} (${mine.length} models) fits ${bases.length} places, not one: its layout is not the one this was written for.`);
  for (const r of mine) placed.push({ ...r, base: bases[0], fits: kitOfRow(r, bases[0]) });
}
// A few outfits stand in more than one kit. The model's own name decides then, else the one kit no other model has.
const take = (r, key) => { models.set(key, Array.from({ length: r.n }, (_, i) => { const at = r.base + r.off + i * ENTRY; return [zmt.readUInt32LE(at), zmt.readUInt32LE(at + 4)]; })); r.done = true; };
for (const r of placed) { const key = r.fits.find(k => nameOf.get(k) === r.hash); if (key) take(r, key); }
for (let again = true; again;) { again = false; for (const r of placed) if (!r.done) { const free = r.fits.filter(k => !models.has(k) && !nameOf.has(k)); if (free.length === 1) { take(r, free[0]); again = true; } } }
const open = placed.filter(r => !r.done);

// ---- the file ---------------------------------------------------------------------------------------------------------
const garments = new Map(), byFamily = new Map(), unnamed = new Set(), unread = new Map();
const family = n => n.split('_').find(b => NOUN.test(b)) || '';
for (const outfits of kits.values()) for (const list of outfits.values()) for (const [part, d] of list) { const c = part && classOf.get(part), n = wanted.get(d); if (c && n && family(n)) byFamily.set(family(n), c); }
const garment = (part, d) => {
  const name = wanted.get(d);
  if (!name) { if (part === null || classOf.has(part)) unnamed.add(d); return null; }
  const spoken = SPOKEN[family(name)] ?? (/^piercinginv/.test(name) ? ['piercing'] : undefined);
  // A piece filed under no part of the body has the class its kind has everywhere else.
  let cls = spoken?.[1] ?? (part ? classOf.get(part) : byFamily.get(family(name)));
  if (!cls) { if (NOUN.test(name) && !/^hair/.test(name)) unread.set(name, part); return null; }
  if (cls === 'neckwear' && /tie_|cravat/.test(name)) cls = 'tie';
  if (cls === 'underwear' && /bikini|swim|jammers/.test(name)) cls = 'swimwear';
  if (cls === 'dress' && /jumpsuit|playsuit|romper/.test(name)) cls = 'jumpsuit';
  const g = (x => x && [cls, spoken?.[0] ?? x[0], x[1], x[2]])(describe(name, cls));
  return g && g.join('\t').replace(/\t+$/, '');
};
// How long a piece is matters for these; a watch or a mask has no length.
const MEASURED = /(?:^|_)(?:coat|jacket|gilet|dress|skirt|pants|shorts|shirt|tshirt|tanktop|sweatshirt|hoodie|bodysuit|bodice|fullbody|costume|swimsuit|boots|socks|basebottoms|apron)/;
const { lengths, problems } = await lengthsOf(GAME, tmp, [...new Set(wanted.values())].filter(n => n && MEASURED.test(n) && !n.startsWith('invisible')));
// The hem of a shirt that is tucked in is under the trousers, and a jacket tied round the waist has none: not given.
// A piece's looks: [colour ("~" before one that was worked out, not given), second colour, print, rgb, leg, sleeve, the other name for a colour between two].
const TIED = /_tied_/, TUCKED = /(?:shirt|tanktop|sweat).*_(?:tu|ft|ht)_/, SHAFT = /(?:^|_)(?:boots|socks|basebottoms)/;
// Hair is not dyed by these files, and what a style says of an untagged bit of metal is not its colour: both stay unknown.
const NO_COLOUR = /^(?:hair|beard)$/, METAL = /^(?:piercing|necklace|ring|watch|bracelet|anklet|grill|badge|patches|pin|name tag|belt gear|belt buckle|body chain|headphones|light|camera|glasses|holster)$/;
const FOOT = /shoes|boots|sandals|slippers|heels|sneakers|loafers|flippers/;
const looksLike = (item, variant, d, cls = '', fade = 0) => {
  if (NO_COLOUR.test(cls)) return '';
  const told = cloth.of(item, variant, FOOT.test(cls), fade), l = told && !told.named && METAL.test(cls) ? { ...told, colour: null, rgb: null } : told, name = wanted.get(d) ?? '', m = TIED.test(name) ? null : lengths.get(name);
  if (!l && !m) return '';
  const row = [l?.colour ? (l.named ? '' : '~') + l.colour : '', l?.second ?? '', l?.print ?? '', l?.rgb ?? '', m ? (SHAFT.test(name) && !/tights|sports|leggings/.test(name) ? m.top : TUCKED.test(name) ? '' : m.leg) : '', m && !SHAFT.test(name) ? m.sleeve : '', l?.also ?? ''];
  return row.join('\t').replace(/\t+$/, '');
};
const seen = new Map(), piece = ([p, d, item, variant], outfit) => {
  const fade = cloth.fadeOf(outfit, num(item)), k = `${p}/${d}/${item}/${variant}/${fade}`;
  if (!seen.has(k)) { const w = garment(p, d); seen.set(k, w && w + '\n' + looksLike(num(item), num(variant), d, w.split('\t', 1)[0], fade)); }
  return seen.get(k);
};
const count = new Map(), described = new Map();
let whole = 0, looks = 0;
for (const [key, list] of models) described.set(key, list.map(([id, outfit]) => {
  const parts = kits.get(key).get(outfit);
  looks++;
  if (parts.some(([p]) => p === WHOLE_PERSON)) { whole++; return [id, null]; }
  const g = [...new Set(parts.map(x => piece(x, outfit)).filter(Boolean))];
  for (const x of g) count.set(x, (count.get(x) || 0) + 1);
  return [id, g];
}));
if (unnamed.size) fail(`${unnamed.size} pieces have no name in vicerpf's list, so what they are is not known: ${[...unnamed].slice(0, 5).join(', ')}.`);
// The most worn first: their numbers are the shortest. A piece is a garment and a look; both stand once, each in its own list.
const garmentList = new Map(), lookList = new Map(), numbered = (map, k) => { if (!map.has(k)) map.set(k, map.size); return map.get(k); };
const pieces = [...count].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([g], i) => { garments.set(g, i.toString(36)); const [w, l] = g.split('\n'); return [numbered(garmentList, w), numbered(lookList, l)]; });
const shop = Object.fromEntries([...soldAs].map(([id, d]) => [hex8(id), looksLike(id, BASE, d)]).filter(x => x[1]).sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([id, l]) => [id, numbered(lookList, l)]));
const cells = r => r.split('\t').map((v, i) => ((i === 4 || i === 5) && v !== '' ? Number(v) : v));
const out = { build, from: 'kitped_definitions.zmt, the ped kit files, their style presets and meshes', garments: [...garmentList.keys()].map(g => g.split('\t')), looks: [...lookList.keys()].map(cells), pieces, shop,
  models: Object.fromEntries([...described].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([key, list]) => [key, list.map(([id, g]) => hex8(id) + (g ? g.map(x => garments.get(x)).join('.') : '*')).join(' ')])) };
const file = path.join(DATA, `looks-${build}.json`), text = JSON.stringify(out), there = fs.existsSync(file) && fs.readFileSync(file, 'utf8') === text;
if (!process.argv.includes('--check')) fs.writeFileSync(file, text);
else if (!there) process.exitCode = 1;
console.log(JSON.stringify({ file: path.basename(file), same: there, bytes: text.length, models: models.size, kits: kits.size, withoutLooks: [...kits.keys()].filter(k => !models.has(k)).length, looks, garments: garmentList.size, pieces: pieces.length, waysTheyLook: lookList.size, shop: Object.keys(shop).length, measured: lengths.size, ...(problems.length && { problems }), seconds: Math.round((Date.now() - began) / 100) / 10, wholePersons: whole, modelsOpen: open.map(r => [hex8(r.hash), r.n, r.fits.length]), notRead: [...unread].slice(0, 20) }));
