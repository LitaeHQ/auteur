// What the game's own files say about each of its 2,715 ped models besides the name: the sex and age, what its outfits
// put on, the cutscenes and missions that cast it, and which other models dress like it. 153 models have no known name;
// this is what they are found by. (The names that were recovered are in ped_recovered.mjs.)
//
//   node mcp/knowledge/ped_traits.mjs            raw/game/ped-traits.json from the files below (about 10 seconds)
//   node mcp/knowledge/ped_traits.mjs --scenes   first reads the scene and mission files out of the game again
//                                                (about a minute and 2 GB of room, given back afterwards)
//
// Reads: data/peds-catalogue-<build>.tsv (made by tools/data/ped-kits.mjs), one row per outfit of each kit file (packs.rpf, character_kits_streamed): kit
// key, outfit id, tags, pieces as slot/item/pack/drawable; raw/peds.json (DurtyFree's dump of metapeds.zmt);
// raw/game/cache/catalogue/ped.json (tools/data/extract-assets.mjs catalogue); and vicerpf's name list, which names every
// one of the 5,655 drawables the kits use.
//
// A kit is known by a 64-bit key and the dump by a 32-bit hash. kitped_definitions.zmt lists each model's outfits under
// its 32-bit hash and the kit file lists the same outfits under its key, which pairs the two: all 218 kits without a
// name found their record, and of the 2,480 named kits paired the same way none got a wrong one.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { joaat, modelKey, hex } from '../natives.mjs';
import { readPedName, split } from './ped_names.mjs';
import { RECOVERED } from './ped_recovered.mjs';

const HERE = import.meta.dirname, at = f => path.join(HERE, f);
const json = f => JSON.parse(fs.readFileSync(at(f), 'utf8'));
const hash8 = v => '0x' + (v >>> 0).toString(16).toUpperCase().padStart(8, '0');

// ---- garments: "pantscargo_mr1_004_..." is a pair of cargo pants ------------------------------------------------------
// The first part of a drawable's name is the kind of piece with its style after it.
const NOUNS = { tshirt: 't-shirt', shirt: 'shirt', tanktop: 'tank top', sweatshirt: 'sweatshirt', hoodie: 'hoodie', jacket: 'jacket', coat: 'coat', vest: 'waistcoat', gilet: 'vest', dress: 'dress', skirt: 'skirt', pants: 'pants', shorts: 'shorts', undies: 'underwear', bra: 'bra', lingerie: 'lingerie', swimsuit: 'swimsuit', bodysuit: 'bodysuit', bodice: 'bodice',
  fullbody: 'suit', costume: 'costume', apron: 'apron', shoes: 'shoes', boots: 'boots', socks: 'socks', gloves: 'gloves', hat: 'hat', helmet: 'helmet', haircap: 'hair cap', bandana: 'bandana', wrap: 'face wrap', masks: 'mask', shades: 'sunglasses', specs: 'glasses', goggles: 'goggles', headphones: 'headphones', badge: 'badge', patches: 'patches', pins: 'pin',
  beltattachment: 'belt gear', beltbuckles: 'belt buckle', holsterswaist: 'holster', holstersshoulder: 'shoulder holster', holstersleg: 'leg holster', holstersarm: 'arm holster', armortorso: 'body armor', armorarm: 'arm armor', armorleg: 'leg armor', armorloadout: 'armor gear', backpack: 'backpack', handbags: 'handbag', dufflebags: 'duffle bag', neckwear: 'neckwear', necklace: 'necklace', bodychains: 'body chain',
  bracelet: 'bracelet', watch: 'watch', rings: 'ring', piercings: 'piercing', anklets: 'anklet', suspenders: 'suspenders', scarf: 'scarf', towel: 'towel', wigs: 'wig', tag: 'name tag', flightsuit: 'flight suit', medical: 'medical', lights: 'light', tape: 'tape', camera: 'camera' };
const STYLES = { crewneck: 'crew neck', vneck: 'v-neck', flipflops: 'flip flops', hivis: 'hi-vis', gstring: 'g-string', lifevest: 'life', fannypack: 'fanny pack', boilersuit: 'boiler', cateye: 'cat eye', capcasual: 'cap', caparmy: 'army cap', kneehigh: 'knee high', hotpants: 'hot', bowtie: 'bow tie', policegeneric: 'police', policeofficer: 'police officer', highwaypatrolsheriff: 'highway patrol sheriff', heatresistant: 'heat resistant', turtleneck: 'turtleneck', motorcross: 'motocross', sneakers: 'sneakers', courts: 'court', heels: 'heels', nolapel: '', swimming: 'swim', baby: 'cropped' };
// A style that is the whole word for the piece: "sneakers", not "sneakers shoes".
const WHOLE = { sneakers: 1, flipflops: 1, sandals: 1, loafers: 1, slippers: 1, clogs: 1, slides: 1, brogues: 1, moccasin: 'moccasins', leggings: 1, jeans: 1, chinos: 1, cargo: 0, cardigan: 1, blazer: 1, blouse: 1, playsuit: 1, jumpsuit: 1, thong: 1, boxers: 1, briefs: 1, aviators: 1, romper: 1, overalls: 1, boxerbriefs: 'boxer briefs' };
const BODY = /^(head|cs|hc|cr[abcfimr]|player|brows|lashes|eye|teeth|hand|feet|foot|body|chesthair|leghair|armpit|genital|fingernails|toenails|pussybow|sc[a-z]*|u|s01|invisible|legacypedworld|gore|goreh|special|dirtycop|basetops|basebottoms|torso|lower|upper|base|tail|mustache|beard|chops|none)/;
const ORDER = Object.keys(NOUNS).sort((a, b) => b.length - a.length);
export function garmentName(drawable) {
  const fam = String(drawable).split('_')[0];
  const hair = /^hair(?!cap|accs)(.*)$/.exec(fam);
  if (hair) return hair[1] ? { word: hair[1] + ' hair', hair: true } : null;
  const noun = ORDER.find(n => fam.startsWith(n));
  if (!noun) return BODY.test(fam) || !/^[a-z]+$/.test(fam) ? null : { word: fam };
  const style = fam.slice(noun.length);
  if (!style || /^(casual|generic|multi|assort)$/.test(style)) return { word: NOUNS[noun] };
  if (noun === 'tag') return { word: 'name tag' };
  if (WHOLE[style] && !(noun === 'shorts' && /jeans|chinos/.test(style))) return { word: WHOLE[style] === 1 ? STYLES[style] || style : WHOLE[style] };
  if (STYLES[style] === '') return { word: NOUNS[noun] };
  return { word: noun === 'neckwear' ? STYLES[style] || style : noun === 'hat' && /^cap/.test(style) ? STYLES[style] || 'cap' : `${STYLES[style] || style} ${NOUNS[noun]}` };
}

// ---- building raw/game/ped-traits.json --------------------------------------------------------------------------------
function catalogueFile() {
  const f = fs.readdirSync(at('data')).find(f => /^peds-catalogue-\d+\.tsv$/.test(f));
  if (!f) throw Error('data/peds-catalogue-<build>.tsv is not here: the outfits of the ped kit files are read from it');
  return at('data/' + f);
}
function readKits() {
  const kits = new Map();
  for (const line of fs.readFileSync(catalogueFile(), 'latin1').split('\n').slice(1)) {
    const [kit, outfit, , pieces] = line.split('\t');
    if (!pieces || !kit.startsWith('hash_')) continue;
    const k = kits.get(kit.slice(5)) ?? kits.set(kit.slice(5), { outfits: [], items: new Set() }).get(kit.slice(5));
    const drawables = new Set();
    for (const p of pieces.split(',')) { k.items.add(p); const d = p.split('/')[3]; if (d?.startsWith('hash_')) drawables.add(d.slice(5).toUpperCase()); }
    k.outfits.push({ id: parseInt(outfit.slice(5), 16) >>> 0, drawables });
  }
  return kits;
}
// 64-bit key -> name, for the keys asked for, out of vicerpf's list.
function nameKeys(wanted, namesFile) {
  const out = new Map();
  for (const line of fs.readFileSync(namesFile, 'latin1').split(/\r?\n/)) {
    if (!/_(full|alt_\d+)(\.|$)/.test(line)) continue;  // how the drawables' names end; the rest of the million are other files
    const name = line.replace(/\.[^.]*$/, ''), key = modelKey(name).toString(16).toUpperCase().padStart(16, '0');
    if (wanted.has(key)) out.set(key, name);
  }
  return out;
}
// kit key -> 32-bit hash, by the outfits both list (see the top of the file). named: [[key, hash]] of the known names.
function pairHashes(zmt, kits, dump, named) {
  const hashes = new Set(dump.map(d => d.Hash >>> 0)), owner = new Map();
  for (const [k, v] of kits) for (const o of v.outfits) owner.set(o.id, owner.has(o.id) && owner.get(o.id) !== k ? null : k);
  const rows = [], where = new Map();
  let first = 0;
  for (let i = 0; i + 4 <= zmt.length; i += 4) { const k = owner.get(zmt.readUInt32LE(i)); if (k) { first ||= i; (where.get(k) ?? where.set(k, []).get(k)).push(i); } }
  for (let o = 0; o + 24 <= first; o += 8) {
    const h = zmt.readUInt32LE(o), n = zmt.readUInt32LE(o + 8), ref = zmt.readBigUInt64LE(o + 16);
    if (hashes.has(h) && !zmt.readUInt32LE(o + 4) && n === zmt.readUInt32LE(o + 12) && n <= 500) rows.push({ h, n, block: Number(ref & 0xfffffn), off: Number(ref >> 20n) });
  }
  const keyOf = new Map(named.map(([k, h]) => [h, k])), at32 = new Map([...where].flatMap(([k, l]) => l.map(i => [i, k]))), pairs = new Map();
  for (const block of new Set(rows.map(r => r.block))) {
    const mine = rows.filter(r => r.block === block), votes = new Map();
    for (const r of mine) if (r.n) for (const i of where.get(keyOf.get(r.h)) || []) votes.set(i - r.off, (votes.get(i - r.off) || 0) + 1);
    const base = [...votes].sort((a, b) => b[1] - a[1])[0]?.[0];
    if (base === undefined) continue;
    for (const r of mine) {
      const seen = new Map();
      for (let i = 0; i < r.n; i++) { const k = at32.get(base + r.off + i * 32); if (k) seen.set(k, (seen.get(k) || 0) + 1); }
      const top = [...seen].sort((a, b) => b[1] - a[1])[0];
      if (top && top[1] * 2 >= r.n) pairs.set(top[0], r.h);
    }
  }
  return pairs;
}
// The models that share the most pieces, weighed by how rare each piece is (0 nothing in common, 1 the same wardrobe).
function likeness(kits, nameOf, of) {
  const count = new Map();
  for (const k of kits.values()) for (const i of k.items) count.set(i, (count.get(i) || 0) + 1);
  const weight = i => Math.log(kits.size / count.get(i)), total = new Map(), holders = new Map();
  for (const [key, k] of kits) { let w = 0; for (const i of k.items) { w += weight(i); if (nameOf.get(key) && count.get(i) > 1 && count.get(i) < 400) (holders.get(i) ?? holders.set(i, []).get(i)).push(key); } total.set(key, w); }
  const out = new Map();
  for (const key of of) {
    const shared = new Map();
    for (const i of kits.get(key).items) for (const o of holders.get(i) || []) if (o !== key) shared.set(o, (shared.get(o) || 0) + weight(i));
    out.set(key, [...shared].map(([o, w]) => [nameOf.get(o), Math.round(1000 * w / (total.get(key) + total.get(o) - w)) / 1000]).sort((a, b) => b[1] - a[1]).filter(x => x[1] >= 0.05).slice(0, 3));
  }
  return out;
}
// Which files mention a model by its 64-bit key.
function mentions(dir, keys, out) {
  const low = new Map([...keys].map(k => { const b = Buffer.from(k, 'hex').reverse(); return [b.readUInt32LE(0), [b.readUInt32LE(4), k]]; }));
  for (const e of fs.readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!e.isFile()) continue;
    const b = fs.readFileSync(path.join(e.parentPath, e.name)), name = e.name.replace(/\.\w+$/, '');
    for (let i = 0; i + 8 <= b.length; i += 4) {
      const x = low.get(b.readUInt32LE(i));
      if (x && b.readUInt32LE(i + 4) === x[0]) (out[x[1]] ??= new Set()).add(name);
    }
  }
}

async function build({ scenes }) {
  const { VICERPF, GAME } = await import('../../tools/vicerpf-client.mjs');
  const out = at('raw/game/ped-traits.json'), sceneFile = at('raw/game/ped-scenes.json');
  const list = json('raw/game/cache/catalogue/ped.json'), keys = new Set(list.map(p => p.key));
  if (scenes || !fs.existsSync(sceneFile)) {
    const tmp = at('raw/game/cache/ped-scenes'), exe = fs.readdirSync(GAME).find(f => /^(game_.*master|GTA6?.*)\.exe$/i.test(f)), found = { scenes: {}, missions: {} };
    // [archive, entries, what a mention there means]
    for (const [archive, pattern, what] of [['pack/story000/story000.rpf', '*.zas', 'scenes'], ['anim.rpf', '*.zas', 'scenes'], ['pack/story000/story000_script.rpf', '*scriptlayout*', 'missions']]) {
      fs.rmSync(tmp, { recursive: true, force: true });
      fs.mkdirSync(tmp, { recursive: true });
      execFileSync(VICERPF, ['extract', path.join(GAME, archive), ...(exe ? ['--exe', path.join(GAME, exe)] : []), '-r', '-p', pattern, '-o', tmp], { stdio: 'ignore', maxBuffer: 1 << 26 });
      mentions(tmp, keys, found[what]);
      console.log(archive, pattern, Object.keys(found[what]).length, 'models mentioned');
    }
    fs.rmSync(tmp, { recursive: true, force: true });
    const plain = o => Object.fromEntries(Object.entries(o).map(([k, s]) => [k, [...s].sort()]));
    fs.writeFileSync(sceneFile, JSON.stringify({ scenes: plain(found.scenes), missions: plain(found.missions) }));
  }
  const cast = JSON.parse(fs.readFileSync(sceneFile, 'utf8')), kits = readKits(), dump = json('raw/peds.json');
  const recovered = new Map(RECOVERED.map(n => [modelKey(n).toString(16).padStart(16, '0'), n]));
  const nameOf = new Map(list.map(p => [p.key, p.id || recovered.get(p.key) || '']));
  const wanted = new Set([...kits.values()].flatMap(k => k.outfits.flatMap(o => [...o.drawables])));
  const drawables = nameKeys(wanted, process.env.VICERPF_NAMES || path.join(process.env.LOCALAPPDATA || '', 'vicerpf', 'names.txt'));
  const zmt = execFileSync(VICERPF, ['cat', path.join(GAME, 'packs.rpf/packs/base/data/kitped_definitions.zmt')], { maxBuffer: 1 << 28 });
  const pairs = pairHashes(zmt, kits, dump, list.filter(p => p.id).map(p => [p.key, joaat(p.id) >>> 0]));
  let right = 0, wrong = 0;
  for (const [k, h] of pairs) { const n = nameOf.get(k); if (n) (joaat(n) >>> 0) === h ? right++ : wrong++; }
  // Which decompiled scripts name the model by its key.
  const scripts = {}, dir = fs.readdirSync(at('data')).find(f => /^scripts-\d+$/.test(f));
  const spelled = new Map([...keys].map(k => [k.toUpperCase().replace(/^0+/, ''), k]));
  if (dir) for (const f of fs.readdirSync(at('data/' + dir))) for (const m of fs.readFileSync(at(`data/${dir}/${f}`), 'utf8').matchAll(/0x([0-9A-Fa-f]{12,16})\b/g)) { const k = spelled.get(m[1].toUpperCase().replace(/^0+/, '')); if (k) (scripts[k] ??= new Set()).add(f.replace(/\.cs$/, '')); }
  const like = likeness(kits, nameOf, [...kits.keys()].filter(k => !nameOf.get(k)));
  const peds = {};
  for (const [key, k] of kits) {
    const share = new Map();
    for (const o of k.outfits) {
      const words = new Set();
      for (const d of o.drawables) { const n = drawables.get(d), g = n && garmentName(n); if (g && !g.hair) words.add(g.word); }
      for (const w of words) share.set(w, (share.get(w) || 0) + 1);
    }
    const n = k.outfits.length, h = pairs.get(key) ?? (nameOf.get(key) ? joaat(nameOf.get(key)) >>> 0 : undefined);
    peds[key] = { ...(nameOf.get(key) && { name: nameOf.get(key) }), ...(h !== undefined && { hash: hash8(h) }), outfits: n,
      wears: [...share].map(([w, c]) => [w, Math.round(100 * c / n)]).filter(x => x[1] >= 15).sort((a, b) => b[1] - a[1]).slice(0, 12),
      ...(cast.scenes[key] && { scenes: cast.scenes[key].filter(s => !/^[0-9a-f]{16}$/.test(s)).slice(0, 12) }), ...(cast.missions[key] && { missions: cast.missions[key].slice(0, 12) }),
      ...(scripts[key] && { scripts: [...scripts[key]].slice(0, 12) }), ...(like.get(key)?.length && { like: like.get(key) }) };
  }
  fs.writeFileSync(out, JSON.stringify({ from: "the game's ped kit files, kitped_definitions.zmt, scene files and scripts", peds }));
  const un = Object.values(peds).filter(p => !p.name);
  console.log(`ped-traits.json: ${Object.keys(peds).length} models; drawables named ${drawables.size} of ${wanted.size}; hashes paired: ${right} named right, ${wrong} wrong; without a name ${un.length}, of them with a hash ${un.filter(p => p.hash).length}, garments ${un.filter(p => p.wears.length).length}, scenes or missions ${un.filter(p => p.scenes || p.missions).length}, scripts ${un.filter(p => p.scripts).length}`);
}

// ---- in the knowledge base --------------------------------------------------------------------------------------------
const AGE = { AGE_YOUNG: 'young', AGE_OLD: 'old', AGE_ADULT: '' };
const PERSONALITY = { gen_pop: '', service: 'staff', stripper: 'stripper', shopkeeper: 'shopkeeper', body_builder: 'bodybuilder', gang_ptt: 'gang member', gang_polillanegra: 'Polilla Negra gang member', coastguard: 'coast guard', hipster: 'hipster', biker: 'biker', criminal: 'criminal', tourist: 'tourist', fashionista: 'fashionista', bouncer: 'bouncer' };
// "moneypartyhardintro" and "scripted@story@ban_safe@ig6_adult_shoot": the words in a mission's or scene's name.
const JEWEL = /ring|piercing|necklace|bracelet|watch|anklet|earphones/;
const telling = w => [...w.filter(x => !JEWEL.test(x[0])), ...w.filter(x => JEWEL.test(x[0]))];
const spoken = s => s.replace(/^(cine|scripted|scenario)@(story|leadin|leadout|contact_interaction|interactive_events|non_interactive_events|switch_scenes|businesses)?@?/, '').split(/[@_]+/).filter(p => p && !/^(ig|mcs|p|t|rs|x|e)?\d+\w*$/.test(p)).flatMap(split).filter((w, i, a) => a.indexOf(w) === i).join(' ');
export function traitsOf(key) {
  if (!traitsOf.data) { try { traitsOf.data = json('raw/game/ped-traits.json').peds; } catch { traitsOf.data = {}; } }
  return traitsOf.data[String(key).replace(/^0x/i, '').toLowerCase().padStart(16, '0')] || null;
}
// The names both hashes confirm, for facts.mjs.
export function recoveredNames(catalogue, dump, problems) {
  const keys = new Set(catalogue.unnamed), hashes = new Set(dump.map(d => d.Hash >>> 0)), good = [];
  for (const n of RECOVERED) keys.has(modelKey(n).toString(16).padStart(16, '0')) && hashes.has(joaat(n) >>> 0) ? good.push(n) : problems.push(`ped_recovered.mjs: "${n}" matches no unnamed ped model of this build: left out`);
  return good;
}
// The records of the models that still have no name, and what the files say about every ped.
export function applyPedTraits(records, catalogue, dump, record, problems) {
  const byHash = new Map(dump.map(d => [d.HexHash?.toUpperCase().replace('0X', '0x'), d])), counts = { recovered: 0, nameless: 0, described: 0 };
  const have = new Map(records.filter(r => r.kind === 'ped').map(r => [modelKey(r.id).toString(16).padStart(16, '0'), r]));
  for (const key of catalogue.unnamed) {
    if (have.has(key)) { counts.recovered++; continue; }
    const t = traitsOf(key), d = t && byHash.get(t.hash), id = hex(BigInt('0x' + key));
    const r = record('ped', id, id, undefined, 'game files (kit without a known name)');
    Object.assign(r, { model: id, key: id, unnamed: true, ...(t?.hash && { hash: t.hash }) });
    if (d) {
      r.gender = /female/.test(d.FragName) ? 'female' : 'male';
      Object.assign(r, { ageGroup: d.AgeGroup, size: d.PedSize, scale: d.Scale, sources: [...r.sources, 'DurtyFree/peds.json'] });
      // What it is: the personality the game gives it, else what it wears.
      const role = PERSONALITY[d.Personality] || '';
      r.name = `unnamed ${[AGE[d.AgeGroup], r.gender === 'female' ? 'woman' : 'man'].filter(Boolean).join(' ')}${role ? ', ' + role : ''}${!role && t.wears.length ? ` in ${telling(t.wears).slice(0, 2).map(w => w[0]).join(' and ')}` : ''} ${id}`;
      r.tags.push(r.gender, 'unnamed', ...(role ? [role] : []));
      if (AFFLUENCE[d.Affluence]) r.wealth = AFFLUENCE[d.Affluence];
      if (d.Personality) r.personality = d.Personality;
      if (t.like) r.dressesLike = t.like.map(([n, s]) => `${n} (${s})`);
    } else problems.push(`ped ${id}: no record in the ped dump`);
    r.aliases.push(id, ...r.tags.filter(Boolean));
    counts.nameless++;
    have.set(key, r);
  }
  for (const [key, r] of have) {
    // A story character's name says nothing of its sex; the body its kit is built on does. Where the name does say it,
    // the two agree for 2,015 of 2,016 models; for the other, ex_dtchdt_m_02, the game says what the name says.
    if (!r.gender && !r.animal) {
      const body = /_(fe)?male/.exec(byHash.get('0x' + (joaat(r.id) >>> 0).toString(16).toUpperCase().padStart(8, '0'))?.FragName || '');
      const sex = readPedName(r.id).gender || (body && (body[1] ? 'female' : 'male'));
      if (sex) { r.gender = sex; r.tags.push(sex); r.aliases.push(sex); }
    }
    const t = traitsOf(key);
    if (!t) continue;
    if (t.wears.length) r.wears = t.wears.map(w => w[0]);
    r.outfitCount = t.outfits;
    const seen = [...(t.missions || []), ...(t.scenes || [])];
    if (seen.length) r.castIn = seen.slice(0, 8);
    if (t.scripts) r.usedByScripts = t.scripts;
    const text = [t.wears.length && 'wears ' + telling(t.wears).slice(0, 8).map(w => w[0]).join(', '), seen.length && 'in ' + [...new Set(seen.map(spoken))].slice(0, 5).join(', '), r.unnamed && r.dressesLike && 'dresses like ' + t.like.map(([n]) => readPedName(n).name || n).join(', ')].filter(Boolean).join('; ');
    if (text) { r.description = r.description ? r.description + '; ' + text : text; counts.described++; }
  }
  return counts;
}
const AFFLUENCE = { AFF_POOR: 'poor', AFF_RICH: 'rich' };

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) await build({ scenes: process.argv.includes('--scenes') });
