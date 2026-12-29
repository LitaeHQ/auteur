// What each piece of clothing is: hat, dress, watch, tattoo. The game's item catalogue files every piece under a
// category, but gives the category as a hash only. The names below were recovered by hashing candidate names (joaat):
// "ci_category_wardrobe_hat" stands in the game's own scripts, and the others follow its pattern. About 117 million
// names were tried against the last 15 categories, so 0.4 of them would match by accident; every name kept also
// fits the pieces filed under it. Two categories hold more than one class (left wrist: watches and bracelets;
// underwear: bras and bikini tops), and there the piece's own name decides.

// class: [everyday words for it, the group it belongs to]
export const CLASSES = {
  hat: { words: ['cap'], group: 'headwear' }, helmet: { words: ['crash helmet'], group: 'headwear' },
  mask: { words: ['face mask', 'face covering'], group: 'headwear' }, glasses: { words: ['sunglasses', 'shades', 'spectacles'], group: 'eyewear' },
  headphones: { words: ['earphones', 'earbuds'], group: 'accessories' },
  top: { words: [], group: 'tops' }, shirt: { words: ['button up', 'blouse'], group: 'tops' }, sweater: { words: ['jumper', 'pullover', 'sweatshirt'], group: 'tops' },
  hoodie: { words: ['hooded sweatshirt'], group: 'tops' }, jacket: { words: ['coat'], group: 'outerwear' }, vest: { words: ['gilet', 'waistcoat', 'body warmer'], group: 'outerwear' },
  dress: { words: ['gown', 'frock'], group: 'one-piece' }, jumpsuit: { words: ['playsuit', 'romper', 'overalls', 'coveralls'], group: 'one-piece' }, bodysuit: { words: ['leotard'], group: 'one-piece' },
  trousers: { words: ['pants'], group: 'bottoms' }, shorts: { words: ['short pants'], group: 'bottoms' }, skirt: { words: [], group: 'bottoms' },
  swimwear: { words: ['swimsuit', 'bathing suit', 'beachwear'], group: 'swimwear' }, underwear: { words: ['lingerie', 'undergarment'], group: 'underwear' }, shoes: { words: ['shoe', 'high tops', 'low tops'], group: 'footwear' }, socks: { words: ['hosiery'], group: 'footwear' },
  gloves: { words: ['handwear'], group: 'accessories' }, bag: { words: ['backpack'], group: 'accessories' },
  armour: { words: ['armor', 'body armour', 'body armor', 'bulletproof vest'], group: 'protection' }, costume: { words: ['fancy dress', 'novelty outfit'], group: 'costumes' },
  watch: { words: ['wristwatch', 'timepiece'], group: 'jewellery' }, bracelet: { words: ['bangle', 'wristband'], group: 'jewellery' }, necklace: { words: ['chain', 'pendant', 'choker'], group: 'jewellery' },
  ring: { words: ['finger ring'], group: 'jewellery' }, piercing: { words: ['body jewellery'], group: 'jewellery' }, grill: { words: ['grillz', 'teeth jewellery', 'gold teeth'], group: 'jewellery' },
  hair: { words: ['hairstyle', 'haircut', 'hairdo'], group: 'hair' }, 'hair colour': { words: ['hair color', 'hair dye'], group: 'hair' },
  beard: { words: ['facial hair', 'moustache', 'mustache'], group: 'hair' }, 'beard colour': { words: ['beard color', 'beard dye'], group: 'hair' }, 'body hair': { words: ['chest hair'], group: 'hair' },
  'make-up': { words: ['makeup', 'face paint'], group: 'cosmetics' }, nails: { words: ['nail polish', 'manicure', 'fingernails'], group: 'cosmetics' }, eyebrows: { words: ['brow gel', 'brows'], group: 'cosmetics' },
  tattoo: { words: ['ink', 'body art'], group: 'tattoos' }, body: { words: ['base body'], group: 'body' }, phone: { words: ['smartphone'], group: 'accessories' },
};

const C = (name, cls, opts = {}) => ({ name: name && 'ci_category_' + name, class: cls, ...opts });
// The catalogue's categories. by: 'name' where the category holds several classes. A category without a recovered
// name is named here by what is filed under it, and says so.
export const CATEGORIES = {
  '0xE1452659': C('wardrobe_top', 'top'), '0x290B0496': C('wardrobe_shirt', 'shirt'), '0xDBA10E76': C('wardrobe_sweatshirt', 'sweater'), '0x5E5F46BD': C('wardrobe_hoodies', 'hoodie'),
  '0x6F58734F': C('wardrobe_coats', 'jacket'), '0x74F87004': C('wardrobe_gilets', 'vest'), '0x1D2C5001': C('wardrobe_armor_torso', 'armour'),
  '0x983D1002': C('wardrobe_full_dress', 'dress', { by: 'name' }), '0xCBD6DCE3': C('wardrobe_bodysuit', 'bodysuit', { by: 'name' }), '0x918A2899': C('wardrobe_swimwear', 'swimwear', { by: 'name' }),
  '0x341EAB3C': C('wardrobe_undergarments_upper', 'underwear', { by: 'name' }), '0xF49EA382': C('wardrobe_undergarments_lower', 'underwear', { by: 'name' }), '0xD6D02F82': C('wardrobe_basebottom', 'trousers', { by: 'name' }),
  '0x53215604': C('wardrobe_pants', 'trousers'), '0x192CC69E': C('wardrobe_shorts', 'shorts'), '0x782A5093': C('wardrobe_skirt', 'skirt'),
  '0xCE9D7306': C('wardrobe_footwear', 'shoes'), '0xEB0A5F65': C(null, 'socks'), '0x9989398B': C('wardrobe_gloves', 'gloves'),
  '0x851EBBD3': C('wardrobe_hat', 'hat'), '0x47D7C9DA': C('wardrobe_helmet', 'helmet'), '0x04D4C7F4': C('wardrobe_mask', 'mask'), '0x3D13303B': C('wardrobe_eyewear', 'glasses'), '0x84C9A47F': C('wardrobe_headphones', 'headphones'),
  '0x4A82D6BD': C('wardrobe_wristwear_left', 'watch', { by: 'name' }), '0x2FC8935F': C('wardrobe_wristwear_right', 'bracelet', { by: 'name' }), '0xD6F7C02E': C('wardrobe_necklace', 'necklace'),
  '0x1385E609': C('wardrobe_rings_right', 'ring'), '0x0C1E65EE': C('wardrobe_piercing', 'piercing'), '0xAE8A68C5': C('wardrobe_teeth_accs', 'grill'),
  '0x9D0E96C2': C('wardrobe_parachute', 'bag'), '0x08FF18F5': C('wardrobe_phone', 'phone'), '0xEF6BCA4D': C('wardrobe_gender', 'body'), '0x857A36BB': C(null, 'costume', { by: 'name' }),
  '0x81DA4472': C('tattoo', 'tattoo'), '0xA8D87F11': C('hair_style', 'hair'), '0xA666BB3D': C('hair_color', 'hair colour'), '0x7C51462A': C(null, 'beard'), '0x46495AE7': C(null, 'beard colour'),
  '0x2282608F': C(null, 'body hair'), '0x4BDD4939': C(null, 'make-up'), '0x33F2E126': C(null, 'eyebrows'), '0x2610E645': C('wardrobe_fingernails', 'nails'),
};

// What the piece's own name says: [pattern, class or null (the category's own), type]. The first that fits counts.
const T = (re, type, cls = null) => ({ re, type, class: cls });
const TYPES = {
  hat: [T(/\bbeanie\b/i, 'beanie'), T(/\bvisor\b/i, 'visor'), T(/\b(cowboy|stetson)\b.*hat/i, 'cowboy hat'), T(/bucket hat/i, 'bucket hat'), T(/boonie/i, 'boonie hat'), T(/panama|fedora|straw|raffia/i, 'sun hat'), T(/headscarf|bandana|durag/i, 'headscarf'), T(/headband/i, 'headband'), T(/\bcap\b/i, 'baseball cap'), T(/\bhat\b/i, 'hat')],
  helmet: [T(/motorcycle|biker/i, 'motorcycle helmet'), T(/bicycle/i, 'bicycle helmet'), T(/skate/i, 'skate helmet'), T(/flight/i, 'flight helmet')],
  mask: [T(/ski mask/i, 'ski mask'), T(/bandana/i, 'bandana'), T(/gaiter|face wrap/i, 'neck gaiter'), T(/respirator/i, 'respirator'), T(/surgical/i, 'surgical mask'), T(/headscarf/i, 'headscarf'), T(/hockey/i, 'hockey mask'), T(/diving/i, 'diving mask'), T(/\bmask\b/i, 'novelty mask')],
  glasses: [T(/aviators/i, 'aviators'), T(/headset/i, 'headset'), T(/shades|sunglasses|navigators/i, 'sunglasses'), T(/glasses/i, 'glasses')],
  headphones: [T(/earbuds/i, 'earbuds'), T(/headphones/i, 'headphones'), T(/jersey/i, 'jersey', 'top')],
  top: [T(/t-shirt/i, 't-shirt'), T(/long sleeve/i, 'long sleeve top'), T(/crop/i, 'crop top'), T(/tank|cami/i, 'tank top'), T(/jersey/i, 'jersey'), T(/corset|bustier/i, 'corset'), T(/bralette/i, 'bralette'), T(/neck/i, 'turtleneck'), T(/sweatshirt/i, 'sweatshirt', 'sweater'), T(/polo/i, 'polo shirt'), T(/shirt/i, 'shirt')],
  shirt: [T(/hawaiian|resort|cuban|bowling|floral/i, 'short sleeve shirt'), T(/polo/i, 'polo shirt'), T(/blouse/i, 'blouse'), T(/jersey/i, 'jersey'), T(/shrug/i, 'shrug'), T(/denim/i, 'denim shirt'), T(/flannel|plaid|check/i, 'flannel shirt'), T(/shirt/i, 'shirt')],
  sweater: [T(/sweatshirt/i, 'sweatshirt'), T(/sweater/i, 'sweater')], hoodie: [T(/zip/i, 'zip hoodie'), T(/hoodie/i, 'hoodie')],
  jacket: [T(/blazer|suit jacket/i, 'blazer'), T(/cardigan/i, 'cardigan'), T(/shrug/i, 'shrug'), T(/windbreaker/i, 'windbreaker'), T(/bomber/i, 'bomber jacket'), T(/denim|trucker/i, 'denim jacket'), T(/biker|racer|racing/i, 'leather jacket'), T(/fur/i, 'fur jacket'), T(/track/i, 'track jacket'), T(/coat/i, 'coat'), T(/jacket/i, 'jacket')],
  vest: [T(/gilet/i, 'gilet')], armour: [T(/chest guard/i, 'chest guard'), T(/armor/i, 'body armour')],
  dress: [T(/romper/i, 'romper', 'jumpsuit'), T(/jumpsuit/i, 'jumpsuit', 'jumpsuit'), T(/mini dress/i, 'mini dress'), T(/maxi dress/i, 'maxi dress'), T(/dress/i, 'dress')],
  bodysuit: [T(/hazmat/i, 'hazmat suit', 'jumpsuit'), T(/coveralls/i, 'coveralls', 'jumpsuit'), T(/unitard/i, 'unitard'), T(/bodysuit/i, 'bodysuit')],
  swimwear: [T(/swimsuit/i, 'swimsuit'), T(/bodysuit|net sleeveless/i, 'bodysuit', 'bodysuit')],
  trousers: [T(/jeans/i, 'jeans'), T(/cargo/i, 'cargo trousers'), T(/sweatpants|joggers|track/i, 'joggers'), T(/leggings/i, 'leggings'), T(/chinos/i, 'chinos'), T(/suit|dress pants|tailored/i, 'suit trousers'), T(/pants/i, 'trousers')],
  shorts: [T(/swim|board/i, 'swim shorts'), T(/denim|cutoffs|jean/i, 'denim shorts'), T(/cargo/i, 'cargo shorts'), T(/basketball/i, 'basketball shorts'), T(/shorts|pants/i, 'shorts')],
  skirt: [T(/sarong/i, 'sarong'), T(/mini/i, 'mini skirt'), T(/maxi/i, 'maxi skirt'), T(/skirt/i, 'skirt')],
  shoes: [T(/boots?\b/i, 'boots'), T(/stiletto|heels|pump/i, 'high heels'), T(/flip flops|flops/i, 'flip-flops'), T(/slides|ugglies/i, 'slides'), T(/sandals/i, 'sandals'), T(/loafers|brogues|oxfords/i, 'dress shoes'), T(/slip-ons|espadrilles|flats/i, 'slip-on shoes'), T(/shoes?\b(?<!running shoes)/i, 'shoes'), T(/./, 'trainers')],
  socks: [T(/socks/i, 'socks')], gloves: [T(/gloves/i, 'gloves')], bag: [T(/parachute/i, 'parachute')], phone: [T(/./, 'smartphone')],
  watch: [T(/bangle/i, 'bangle', 'bracelet'), T(/bracelet/i, 'bracelet', 'bracelet'), T(/digital/i, 'digital watch'), T(/./, 'watch')],
  bracelet: [T(/bangle/i, 'bangle'), T(/wristband/i, 'wristband'), T(/bracelet/i, 'bracelet')],
  necklace: [T(/choker/i, 'choker'), T(/pendant/i, 'pendant'), T(/chain/i, 'chain'), T(/necklace/i, 'necklace')], ring: [T(/rings?\b/i, 'ring')],
  piercing: [T(/nose|septum/i, 'nose ring'), T(/brow/i, 'eyebrow piercing'), T(/medusa|beauty mark/i, 'lip piercing'), T(/earring|earlobe|helix|tragus|lobe|flat|rook|conch/i, 'earrings')],
  grill: [T(/grill/i, 'grill')],
  hair: [T(/braid|cornrow|locs|dreads|twists/i, 'braids'), T(/bun|knot|updo/i, 'bun'), T(/ponytail/i, 'ponytail'), T(/bob|lob\b/i, 'bob'), T(/mohawk|hawk/i, 'mohawk'), T(/mullet/i, 'mullet'), T(/buzz|fade|shaved|crop|clipped/i, 'short hair'), T(/wave|curl/i, 'wavy hair'), T(/./, 'hairstyle')],
  beard: [T(/stubble|shadow|growth/i, 'stubble'), T(/mustache|chevron(?! beard)/i, 'moustache'), T(/goatee/i, 'goatee'), T(/./, 'beard')],
  costume: [T(/onesie/i, 'onesie'), T(/towel/i, 'towel'), T(/workout/i, 'workout outfit')],
  underwear: [T(/bikini bottoms?/i, 'bikini bottoms', 'swimwear'), T(/bikini/i, 'bikini top', 'swimwear'), T(/leggings/i, 'leggings', 'trousers'), T(/tights/i, 'tights'), T(/briefs|boxers/i, 'briefs'), T(/\bbra\b/i, 'bra'), T(/t-shirt/i, 't-shirt', 'top'), T(/bustier|bandeau|tube top|top\b/i, 'crop top', 'top')],
  body: [T(/./, 'body')], tattoo: [T(/./, 'tattoo')], 'make-up': [T(/./, 'make-up')], nails: [T(/./, 'nail polish')], eyebrows: [T(/./, 'brow gel')], 'hair colour': [T(/./, 'hair dye')], 'beard colour': [T(/./, 'beard dye')], 'body hair': [T(/./, 'chest hair')],
};

// Colour words for a swatch: the nearest of these, by distance in Lab. Women shop for "red", not for "#8E1B22".
const NAMED = { black: [['#101010'], ['#2A2A2A']], white: [['#F4F4F2'], ['#DADADA']], grey: [['#808080'], ['#ABABAB'], ['#505050']], red: [['#C01C22'], ['#7E1A1E'], ['#D8443E']], orange: [['#E07B28'], ['#C85A1E']], yellow: [['#E8CC38'], ['#F0E28A']],
  green: [['#2E7D3A'], ['#1F4A2C'], ['#7DB55C'], ['#5C6B35']], teal: [['#1E7C7C'], ['#2F4F50']], blue: [['#2850B0'], ['#5C94D0'], ['#A8C8E4'], ['#495C78']], navy: [['#1C2440']], purple: [['#6A3A94'], ['#A78AC8'], ['#45285E']], pink: [['#E87CAC'], ['#F2BBCB'], ['#C81E82']],
  brown: [['#6B4428'], ['#4A3020'], ['#966A44']], beige: [['#D8C4A0'], ['#EDE4D0'], ['#B8A484']] };
// The swatches behind each word, and a colour's place in Lab, where a distance is about what an eye sees (tools/data/garment-looks.mjs).
export const COLOUR_SWATCHES = Object.fromEntries(Object.entries(NAMED).map(([name, list]) => [name, list.map(([hex]) => hex)]));
export const labOf = hex => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => (v > 0.04045 ? ((v + 0.055) / 1.055) ** 2.4 : v / 12.92));
  const f = t => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047), y = f(0.2126 * r + 0.7152 * g + 0.0722 * b), z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
};
const POINTS = Object.entries(NAMED).flatMap(([name, list]) => list.map(([hex]) => [name, labOf(hex)]));
export function colourWord(hex) {
  if (!/^#[0-9a-f]{6}$/i.test(hex || '')) return null;
  const p = labOf(hex);
  return POINTS.map(([n, q]) => [n, Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])]).sort((a, b) => a[1] - b[1])[0][0];
}
// The shop's own colour words in a variant's name ("Burgundy", "Dark Teal").
const SAID = { black: /\bblack\b/i, white: /\b(white(?! gold)|ivory)\b/i, grey: /\b(gr[ae]y|charcoal|slate|silver)\b/i, red: /\b(red|burgundy|crimson|scarlet|maroon|ruby|cherry|oxblood)\b/i, orange: /\b(orange|apricot|coral|rust|ginger)\b/i, yellow: /\b(yellow|mustard|lemon|gold)\b/i,
  green: /\b(green|olive|mint|lime|khaki)\b/i, teal: /\b(teal|aqua\w*|turquoise|cyan)\b/i, blue: /\b(blue|indigo|denim|cobalt|navy)\b/i, navy: /\bnavy\b/i, purple: /\b(purple|lilac|violet|lavender|plum|mauve)\b/i, pink: /\b(pink|magenta|fuchsia|rose)\b/i, brown: /\b(brown|tan|chocolate|walnut|camel)\b/i, beige: /\b(beige|cream|sand|taupe|stone|nude)\b/i };
export function coloursOf(item) {
  const said = Object.keys(SAID).filter(k => SAID[k].test(item.variant || ''));
  return said.length ? said : [colourWord(item.swatch)].filter(Boolean);
}

const FEMALE = '0x207EC4AF', MALE = '0xBA83522E';  // ci_tag_clothing_female, ci_tag_clothing_male
// An item of the catalogue -> { class, type, group, for, colours, from, sure }.
// sure: 'certain' = the game's category means one class and the piece's name agrees or is silent; 'high' = the category
// holds several classes and the name says which; 'low' = the name says something else than the category, or nothing.
export function classify(item) {
  const cat = CATEGORIES[item.subcategoryHash];
  if (!cat) return null;
  const label = item.baseName || item.displayName || item.name || '';
  const rule = (TYPES[cat.class] || []).find(t => t.re.test(label));
  const cls = rule?.class || cat.class;
  const conflict = !cat.by && rule?.class && rule.class !== cat.class;
  const tags = item.tags || [], f = tags.includes(FEMALE), m = tags.includes(MALE);
  return {
    class: cls, type: rule?.type || cls, group: CLASSES[cls].group, ...(f !== m && { for: f ? 'women' : 'men' }), colours: coloursOf(item),
    gameCategory: cat.name || item.subcategoryHash,
    from: cat.by || conflict ? "the game's category and the piece's name" : "the game's category",
    sure: conflict || (cat.by && !rule) ? 'low' : cat.by ? 'high' : 'certain',
  };
}
// The words a class is found by, with its type and colours.
export const wordsOf = c => [...new Set([c.class, c.type, ...CLASSES[c.class].words, c.group, ...c.colours, ...(c.for ? [c.for, c.for === 'women' ? 'female' : 'male'] : [])])];
// What an everyday word means: one class ("pants" -> trousers), a group of classes ("bottoms" -> trousers, shorts and
// skirts), a type ("cowboy hat"), or null. A class's own name and a group's name come before everyday words, as
// written before the singular and plural of each: "top" is the class, "tops" the group with shirts and sweaters.
const GROUPS = new Map([...new Set(Object.values(CLASSES).map(c => c.group))].map(g => [g, g]));
for (const [word, group] of [['jewelry', 'jewellery'], ['accessory', 'accessories'], ['onepiece', 'one-piece'], ['one piece', 'one-piece']]) GROUPS.set(word, group);
// More words people say, by the class or the type they mean. Kept apart from CLASSES: those words are written into every
// record when the facts are built, these are only read here.
const SAID_CLASS = {
  hat: 'headgear', helmet: 'hard hat', mask: 'disguise', glasses: 'specs, eyeglasses, goggles, reading glasses, frames', headphones: 'headset, cans, earpiece',
  shirt: 'dress shirt, button down, button up shirt, collared shirt, work shirt, oxford shirt, chemise', sweater: 'knitwear, crewneck, crew neck, woolly, knit, fleece',
  hoodie: 'hoody, hooded top, hooded jumper', jacket: 'overcoat, raincoat, anorak, parka, puffer, puffer jacket, trench coat, mac, outer layer, duffel coat, winter coat, rain jacket',
  vest: 'sleeveless jacket, puffer vest, bodywarmer', dress: 'sundress, ball gown, evening dress, cocktail dress', jumpsuit: 'boiler suit, dungarees, catsuit, one piece suit', trousers: 'slacks, long pants, britches',
  shorts: 'bermudas, hot pants, short trousers', skirt: 'miniskirt, kilt', swimwear: 'swimming costume, bathers, swimmers, beach clothes', underwear: 'undies, knickers, smalls', shoes: 'footgear',
  socks: 'stockings, sock, ankle socks', gloves: 'mittens, mitts', bag: 'rucksack, knapsack', armour: 'kevlar, kevlar vest, flak jacket, bullet proof vest, plate carrier, stab vest', watch: 'wrist watch, timekeeper, rolex',
  bracelet: 'cuff, arm band, armband', necklace: 'neck chain, locket', ring: 'signet ring, wedding ring, engagement ring', piercing: 'stud, body piercing', grill: 'grills, tooth caps', hair: 'wig, hair style, hair cut, toupee', beard: 'whiskers, sideburns, tash',
  'make-up': 'lipstick, eyeshadow, eyeliner, mascara, blusher, war paint', nails: 'nail varnish, false nails', eyebrows: 'eye brows', tattoo: 'tat, tats, tattoos, inked', phone: 'mobile phone, cell phone, cellphone, mobile',
};
const SAID_TYPE = {
  trainers: 'sneakers, sneaker, trainer, running shoes, runners, tennis shoes, gym shoes, sports shoes, kicks, plimsolls, basketball shoes', boots: 'wellies, wellingtons, work boots, hiking boots, combat boots, cowboy boots, ankle boots, biker boots',
  'high heels': 'heels, stilettos, stiletto, pumps, court shoes', 'flip-flops': 'flip flops, flipflops, thongs shoes, beach shoes', 'dress shoes': 'smart shoes, formal shoes, loafers, brogues, oxfords, office shoes', slides: 'sliders, slippers', 'slip-on shoes': 'slip ons, espadrilles, ballet flats',
  'baseball cap': 'snapback, trucker hat, trucker cap, ball cap, peaked cap, baseball hat', beanie: 'bobble hat, woolly hat, woollen hat, knit cap, knitted hat, skull cap, toque, winter hat', 'cowboy hat': 'stetson, western hat, ten gallon hat', 'sun hat': 'straw hat, panama hat, fedora, trilby, beach hat', 'bucket hat': 'fishing hat',
  headscarf: 'scarf, scarves, silk scarf, shawl', 'neck gaiter': 'neck scarf, snood, neck warmer', 'ski mask': 'balaclava, bally', bandana: 'neckerchief, kerchief', 'surgical mask': 'medical mask, covid mask', respirator: 'gas mask',
  'motorcycle helmet': 'motorbike helmet, biker helmet', 'bicycle helmet': 'bike helmet, cycle helmet', aviators: 'pilot glasses, aviator sunglasses',
  't-shirt': 'tee, tee shirt, tees, tshirt, graphic tee', 'tank top': 'vest top, singlet, sleeveless top, wife beater, muscle shirt, camisole', 'polo shirt': 'polo, golf shirt', turtleneck: 'polo neck, roll neck, rollneck, high neck top', jersey: 'sports shirt, football shirt, basketball shirt, team shirt',
  'short sleeve shirt': 'hawaiian shirt, aloha shirt, holiday shirt, beach shirt', 'flannel shirt': 'lumberjack shirt, plaid shirt, checked shirt, check shirt',
  blazer: 'suit jacket, suit, sports jacket, sport coat, tuxedo, dinner jacket, tux', 'leather jacket': 'biker jacket, motorcycle jacket', 'denim jacket': 'jean jacket, jeans jacket', windbreaker: 'windcheater, cagoule, shell jacket', 'track jacket': 'tracksuit, tracksuit top, training jacket',
  'cargo trousers': 'cargo pants, combats, cargos', joggers: 'sweatpants, tracksuit bottoms, jogging bottoms, track pants, trackies, sweats', jeans: 'denims, jean', leggings: 'yoga pants, gym leggings', 'suit trousers': 'dress trousers, dress pants, formal trousers, smart trousers', chinos: 'khakis',
  'swim shorts': 'swimming trunks, trunks, board shorts, swim trunks', 'denim shorts': 'jean shorts, jorts, cutoffs', 'mini dress': 'short dress', 'maxi dress': 'long dress', briefs: 'boxers, boxer shorts, underpants', earrings: 'earring, ear rings, hoops', 'digital watch': 'smart watch, smartwatch',
  onesie: 'pyjamas, pajamas, pjs, sleepsuit', earbuds: 'airpods, ear buds',
};
const EVERYDAY = new Map([...Object.entries(SAID_CLASS).map(([k, v]) => [{ class: k }, v]), ...Object.entries(SAID_TYPE).map(([k, v]) => [{ type: k }, v])].flatMap(([what, list]) => list.split(', ').map(w => [w, what])));
// What no shop of the game sells, although words of it stand in names ("Ribbon Tie Bikini Top"): the word the game's own
// people have it under, and the nearest thing that is sold.
const NOT_SOLD = [[/\bbow ?ties?$/, { worn: 'bow tie', near: 'suit jacket' }], [/\b(?:neck ?)?ties?$/, { worn: 'tie', near: 'suit jacket' }], [/\bcravats?$/, { worn: 'cravat', near: 'suit jacket' }], [/\b(?:belts?|belt buckle)$/, { worn: 'belt', near: 'trousers' }],
  [/\baprons?$/, { worn: 'apron', near: null }], [/\b(?:braces|suspenders)$/, { worn: 'suspenders', near: 'trousers' }], [/\b(?:hi-?vis|high-?vis(?:ibility)?)(?: vest| jacket)?$/, { worn: 'hi-vis vest', near: 'vest' }], [/\blife ?(?:vest|jacket)$/, { worn: 'life vest', near: 'vest' }],
  [/\b(?:name tag|badge|lanyard)$/, { worn: 'name tag', near: null }], [/\b(?:anklets?)$/, { worn: 'anklet', near: 'bracelet' }]];
export const notSold = text => { const t = String(text).toLowerCase().trim(); return NOT_SOLD.find(([re]) => re.test(t))?.[1] ?? null; };
export const saidWords = () => [...EVERYDAY.keys()];
export const classesOf = group => Object.keys(CLASSES).filter(k => CLASSES[k].group === group);
export function classNamed(word) {
  const w = String(word).toLowerCase().trim(), one = x => x.replace(/s$/, '');
  if (Object.hasOwn(CLASSES, w)) return { class: w };
  const groupOf = g => (classesOf(g).length === 1 ? { class: classesOf(g)[0] } : { group: g });
  if (GROUPS.has(w)) return groupOf(GROUPS.get(w));
  for (const k of Object.keys(CLASSES)) if (one(k) === one(w)) return { class: k };
  for (const [g, group] of GROUPS) if (one(g) === one(w)) return groupOf(group);
  for (const [k, v] of Object.entries(CLASSES)) if (v.words.some(x => x === w || one(x) === one(w))) return { class: k };
  for (const list of Object.values(TYPES)) for (const t of list) if (t.type === w || one(t.type) === one(w)) return { type: t.type };
  return EVERYDAY.get(w) ?? EVERYDAY.get(one(w)) ?? null;
}

// The part of a person's look (MetaPed category) a piece goes on -> its class. The engine keeps this per piece, apart
// from the item catalogue, so it also tells the class of what the game's own people wear and no shop sells. The "alt"
// and "proxy" forms of a part (a second hat, a stand-in for a far away person) are the same part.
const SLOTS = {
  hats: 'hat', bandanas: 'hat', haircaps: 'hat', helmets: 'helmet', headphones: 'headphones', masks: 'mask', wraps: 'mask', shades: 'glasses', goggles: 'glasses',
  tanktops: 'top', tshirts: 'top', basetops: 'top', shirts: 'shirt', sweatshirts: 'sweater', hoodies: 'hoodie', jackets: 'jacket', coats: 'jacket', gilets: 'vest', vests: 'vest', armortorso: 'armour', armorarm: 'armour', armorleg: 'armour',
  dress: 'dress', fullbody: 'jumpsuit', costume: 'costume', swimsuit: 'swimwear', pants: 'trousers', shorts: 'shorts', skirts: 'skirt', basebottoms: 'underwear', undies: 'underwear', bras: 'underwear', lingerie: 'underwear',
  socks: 'socks', shoes: 'shoes', boots: 'shoes', gloves: 'gloves', backpacks: 'bag', handbags: 'bag', dufflebags: 'bag', slings: 'bag', parachutes: 'bag',
  watches: 'watch', bracelets: 'bracelet', necklaces: 'necklace', rings: 'ring', piercings: 'piercing', teeth: 'grill', hair: 'hair', beard: 'beard', fingernails: 'nails', haircolor: 'hair colour',
  // Parts whose names are not known: what the game put there when a piece of the class was put on.
  '0xAA762282': 'glasses', '0x93D8D754': 'costume', '0xCC2298F7': 'piercing', '0xDF1E409B': 'piercing', '0xB1B19590': 'grill', '0xC9469A2B': 'eyebrows', '0x435C1AA9': 'beard colour', '0x775184B7': 'body hair', '0xBBA335B4': 'tattoo',
};
export const classOfSlot = slot => SLOTS[String(slot || '').replace(/^(alt|proxy)/, '')] || null;
