// Things players name that this game does not have: cars by their real makers or from GTA V, weapons, animals and clothes of
// other games. An agent that only hears "nothing indexed" searches on, or refuses. So help and find say that it is not there and
// give the nearest thing that is, ready to use. Everything named as near is looked up in the game's own lists by
// tools/tests/absent.test.mjs. The lists of vehicles, weapons, animals and shop clothes are complete, so "not there" is known.
const vehicle = (re, near, note) => ({ kind: 'vehicle', re, near, note }), weapon = (re, near, note) => ({ kind: 'weapon', re, near, note });
const ped = (re, near, note) => ({ kind: 'ped', re, near, note }), object = (re, near, note) => ({ kind: 'object', re, near, note }), clothing = (re, near, note) => ({ kind: 'clothing', re, near, note });

// "A baby manatee": the grown animal is the nearest there is.
const GROWN = [[/manatee/i, 'crm_manatee_florida_m_00'], [/gator/i, 'crr_alligator_american_m_00'], [/crocodile/i, 'crr_crocodile_american_m_00'], [/dolphin/i, 'crm_dolphin_bottlenosecommon_m_00'], [/whale/i, 'crm_whale_humpback_m_00'],
  [/shark/i, 'crf_shark_nurse_m_00'], [/bear/i, 'crm_bear_blackamerican_m_00'], [/deer|fawn/i, 'crm_deer_whitetailed_f_00'], [/tiger/i, 'crm_tiger_bengal_m_00'], [/turtle/i, 'crr_turtle_boxflorida_m_00'], [/horse|foal/i, 'crm_horse_generic_m_00'],
  [/cow|cal(?:f|ves)/i, 'crm_cattle_holstein_f_00'], [/goat/i, 'crm_goat_alpine_f_00'], [/monkey/i, 'crm_monkey_capuchinwhiteheaded_m_00'], [/pig/i, 'crm_pig_yorkshireamerican_m_00'], [/dog|pupp/i, 'crm_dog_chihuahua_m_00'], [/cat|kitten/i, 'crm_cat_feral_m_00']];
const YOUNG = /bab(?:y|ies) (?:manatee|alligator|gator|crocodile|dolphin|whale|shark|bear|deer|tiger|turtle|horse|cow|goat|monkey|pig|dog|cat)s?|pupp(?:y|ies)|kittens?|foals?|fawns?/;

// re: how it is said, near: ids (for clothes: words that wardrobe.find knows), nearest first. note: what differs, when that is not plain.
const THINGS = [
  vehicle(/lamborghinis?|lambos?|zentorno|aventador|huracan/, ['tempesta', 'vitello', 'infernus2']), vehicle(/ferraris?|turismo(?: r)?/, ['italirsx', 'carbonizzare', 'cheetah2']),
  vehicle(/porsches?/, ['comet7', 'growler', 'cometretro']), vehicle(/bugattis?|chiron|veyron|adder|koenigseggs?|entity xf/, ['thrax', 'zorrusso', 'emerus']), vehicle(/mclarens?|paganis?|t20|osiris/, ['emerus', 'furia', 'zorrusso']),
  vehicle(/bmws?/, ['cypher', 'reblagts', 'sentinelclassic2']), vehicle(/mercedes(?:[- ]benz)?|g[- ]?wagons?/, ['schafter3', 'schafters', 'dubsta']), vehicle(/audis?/, ['tailgater2', 'drafter', 'animus']),
  vehicle(/teslas?|cyber ?trucks?/, ['raiden', 'neon']), vehicle(/ford mustangs?|mustang (?:gt|car)s?|mustangs?(?= (?:car|convertible))/, ['dominator', 'dominator9', 'dominatorclassic']), vehicle(/ford (?:f[- ]?\d+|raptor|bronco|truck)s?|f[- ]?150s?/, ['reclaimer', 'riata', 'ganado']),
  vehicle(/dodge (?:challenger|viper)s?/, ['gauntlet4', 'banshee']), vehicle(/dodge(?: charger)?s?(?= |$)(?! (?:the|bullets|a |it|them|roll|this|that|cars|traffic))/, ['buffalo6', 'buffalo', 'gauntlet4']), vehicle(/corvettes?/, ['coquette4', 'coquette', 'coquette2']),
  vehicle(/camaros?|chev(?:y|rolet)s?/, ['vigero3', 'granger', 'impaler6']), vehicle(/nissans?|skylines?(?= (?:gt|r3|car))|gt[- ]?rs?/, ['elegy', 'penumbra']), vehicle(/toyotas?|supras?/, ['futo', 'asterope2', 'penumbraff']), vehicle(/hondas?|honda civics?/, ['blista2', 'sugoi', 'chavosxs']),
  vehicle(/subarus?|impreza|kurumas?|lancer evo/, ['sultan', 'sugoi']), vehicle(/volkswagens?|vw(?: \w+)?/, ['greta', 'bfinjection4', 'moocher']), vehicle(/jeeps?(?: wranglers?)?/, ['mesa', 'crawler', 'kamacho']), vehicle(/hummers?|humvees?/, ['patriot3', 'ridgway']),
  vehicle(/(?:range|land) rovers?/, ['baller2', 'baller8']), vehicle(/rolls[- ]royces?|bentleys?|aston martins?|maseratis?/, ['paragon', 'windsor2']), vehicle(/cadillacs?|escalades?/, ['cavalcade3', 'vstr', 'devanity']),
  vehicle(/harleys?(?:[- ]davidsons?)?/, ['sovereign107', 'nightblade2', 'cliffhanger']), vehicle(/ducatis?|kawasakis?|yamaha(?: bike)?s?|suzukis?|batis?(?: 801)?|hakuchous?|akumas?/, ['pulsebike', 'sfb1000', 'carbonrs']), vehicle(/vespas?|faggios?/, ['ragno', 'nimbe']),
  vehicle(/deloreans?|deluxos?|jesters?/, ['ruiner', 'elegy'], 'no car of this game flies'), vehicle(/batmobiles?|vigilantes?(?= car)|scramjets?|toreadors?/, ['zorrusso', 'thrax'], 'no car of this game has a rocket or goes under water'),
  vehicle(/oppressors?(?: mk ?(?:2|ii))?|flying (?:motor)?bikes?/, ['pulsebike', 'buzzard'], 'no bike of this game flies: the first is the fastest bike, the second a small armed helicopter'),
  vehicle(/insurgents?/, ['apc', 'riot']), vehicle(/f[- ]?(?:16|22|35)s?|hydras?(?= jet|$)/, ['lazer']), vehicle(/apaches?|akulas?|black ?hawks?/, ['valkyrie', 'buzzard']), vehicle(/khanjalis?|abrams/, ['rhino']),
  vehicle(/limos?|limousines?/, ['windsor2', 'schafters', 'granger3600lx'], 'there is no stretched car'), vehicle(/school ?bus(?:es)?|double[- ]decker(?: bus)?(?:es)?/, ['bus2', 'coach']), vehicle(/ice cream (?:truck|van)s?/, ['taco']), vehicle(/trams?|monorails?/, ['metrotrain2']),
  vehicle(/go[- ]?karts?/, ['caddy2', 'golfcarthotrod', 'bandito']), vehicle(/snow ?mobiles?/, ['blazer4']), vehicle(/garbage trucks?|bin lorry/, ['biff', 'rubble']), vehicle(/cement mixers?/, ['rubble', 'tiptruck']), vehicle(/hovercrafts?/, ['airgator']),
  vehicle(/campers?(?: ?vans?)?|motor ?homes?|(?<=\b(?:an?|my|the) )rv/, ['journey', 'moocher', 'spritz']), vehicle(/formula (?:1|one)(?: cars?)?|f1 cars?/, ['thrax', 'emerus']), vehicle(/submarines?|submersibles?|kosatkas?|strombergs?/, ['dinghy'], 'nothing here drives under water; the player can dive'),
  vehicle(/hot[- ]air balloons?|blimps?|zeppelins?/, ['maverick', 'dodo'], 'nothing lighter than air can be flown; Ped.fly keeps an aircraft slow or still'), vehicle(/hang ?gliders?|gliders?/, ['duster', 'mammatus'], 'there is a parachute as well'),
  vehicle(/jet ?packs?/, ['seasparrow', 'dzy80'], 'nobody flies by themselves; these are the smallest helicopters'), vehicle(/hover ?boards?|segways?|unicycles?/, ['eboost', 'mobilityscooter', 'bmx']), vehicle(/hearses?/, ['granger3600lx', 'burrito']),
  vehicle(/space ?ships?|space ?shuttles?/, ['lazer', 'shamal'], 'nothing goes to space'),

  weapon(/ak[- ]?47s?|aks/, ['Kozlov KZ-59', 'Kozlov Hind']), weapon(/m[- ]?16s?|m4a1|m4s?(?= (?:rifle|carbine)|$)|ar[- ]?15s?/, ['Hillinger M306', 'Duke 556']), weapon(/desert eagles?|deagles?/, ['Fairview Kalinga .50']), weapon(/uzis?/, ['BZI Vatra']),
  weapon(/mp5s?/, ['Vom Feuer VF5']), weapon(/p90s?/, ['AdB PD-90']), weapon(/mini ?guns?|gatling guns?/, ['Goodwin LMG 6', 'AdB M350'], 'no gun with turning barrels; these are its machine guns'), weapon(/flame ?throwers?/, ['Molotov', 'Gas Can']),
  weapon(/light ?sab(?:er|re)s?|katanas?|(?:samurai )?swords?|scythes?/, ['Machete', 'Cleaver']), weapon(/battle ?axes?|hatchets?|axes?/, ['Machete', 'Sledgehammer']),
  weapon(/chain ?saws?/, ['Machete'], 'no weapon, but there is the thing itself to hold: ped.hand("prop_am_chainsaw_01a")'),
  weapon(/cross ?bows?|bows?(?= and arrows?| weapon)(?: and arrows?)?/, ['Arras Bullhead'], 'a speargun'), weapon(/tasers?/, ['Coil Shocker'], 'that is its stun gun'), weapon(/smoke grenades?|tear ?gas/, ['Flash Grenade']),
  weapon(/c4|dynamite|land ?mines?/, ['Sticky Bomb']), weapon(/throwing kni(?:fe|ves)/, ['Combat Knife', 'Molotov'], 'knives stay in the hand'), weapon(/(?:laser|ray|rail|plasma|portal|gravity) ?guns?/, ['Fairview FF-50', 'Coil Shocker']),
  weapon(/(?:water|squirt) ?(?:gun|pistol)s?|super ?soakers?|paint ?ball (?:gun|marker)s?|nerf guns?/, ['Arras Flasher', 'Coil Shocker'], 'nothing here shoots water or paint; the first is a flare gun'), weapon(/nun ?chucks?|whips?(?= weapon|$)/, ['Baton', 'Pipe']), weapon(/slingshots?|boomerangs?/, ['Wheee Disc', 'Baseball Bat']),
  weapon(/frying pans?/, ['Wrench', 'Tennis Racket']), weapon(/grappl(?:e|ing) (?:hook|gun)s?/, ['Arras Bullhead'], 'nothing pulls the player up'),

  clothing(/rain ?coats?|ponchos?|anoraks?/, ['windbreaker']), clothing(/(?:rubber|rain|wellington) boots?|wellies|gumboots?/, ['knee high boots']), clothing(/corduroy (?:suit|jacket|trousers|pants)s?|tweed (?:suit|jacket)s?|tuxedos?|zoot suits?/, ['suit jacket', 'black trousers']),
  clothing(/kilts?/, ['skirt']), clothing(/capes?(?! (?:town|cod))|cloaks?/, ['fur jacket'], 'nothing hangs from the shoulders'), clothing(/crowns?|tiaras?/, ['cowboy hat', 'headband']), clothing(/space ?suits?|astronaut suits?/, ['hazmat suit', 'flight helmet']),
  clothing(/(?:santa|elf) hats?/, ['red beanie']), clothing(/(?:top|bowler|chef|pirate) hats?|sombreros?(?! de )/, ['cowboy hat', 'sun hat']), clothing(/(?:clown|bunny|chicken|animal|gorilla|dinosaur|bear|unicorn|shark|superhero|halloween) (?:costume|suit|outfit|onesie)s?/, ['onesie', 'novelty mask']), clothing(/kimonos?|togas?|bath ?robes?|dressing gowns?/, ['maxi dress', 'cardigan']),
  clothing(/wedding (?:dress|gown)(?:es|s)?/, ['white dress']), clothing(/(?:roller|ice) ?skates?/, ['skate helmet', 'sneakers'], 'nobody skates'), clothing(/wet ?suits?/, ['unitard']), clothing(/knight(?:'?s)? armou?r|suits? of armou?r/, ['body armour']),

  ped(/dinosaurs?|t[- ]?rex|raptors?(?= dinosaur)|godzilla|dragons?/, ['crr_alligator_legendary_m_00', 'crr_crocodile_legendary_m_00']), ped(/unicorns?|donkeys?|zebras?|ponys?|ponies/, ['crm_horse_generic_m_00']), ped(/camels?|(?<!\bse )llamas?|alpacas?/, ['crm_goat_alpine_f_00', 'crm_horse_generic_m_00']),
  ped(/lions?(?! ?fish| statue)|leopards?(?! print| frog| skin|print)|cheetahs?(?= (?:animal|cat))/, ['crm_tiger_bengal_m_00', 'crm_panther_florida_m_00']), ped(/wolf|wolves|were ?wol(?:f|ves)/, ['crm_coyote_m_00', 'crm_dog_shepherdgerman_m_00']), ped(/gorillas?|orangutans?|big ?foot|sasquatch|king kong/, ['crm_chimpanzee_western_m_00', 'crm_bear_blackamerican_m_00']),
  ped(/elephants?|giraffes?|hippos?|hippopotamus|rhinos? animal|rhinoceros/, ['crm_cattle_holstein_f_00', 'crm_bear_polar_f_00']), ped(/pandas?|koalas?/, ['crm_bear_polar_f_00', 'crm_bear_blackamerican_m_00']), ped(/penguins?|ostrich(?:es)?|emus?/, ['crb_dodo_generic_f_00', 'crb_crane_whooping_m_00']),
  ped(/kangaroos?|moose|(?:rein|cari)(?:deer|bou)/, ['crm_deer_whitetailed_m_00']), ped(/seals?(?= (?:animal|swim|on|in))|walrus(?:es)?|sea ?lions?/, ['crm_manatee_florida_m_00', 'crm_otter_riveramericannorth_m_00']), ped(/krakens?|octopus(?:es)?|squids?/, ['crf_ray_mantaoceanicgiant_m_00', 'crf_eel_moraygreen_m_00']), ped(/hamsters?|guinea pigs?|hedgehogs?/, ['crm_mouse_house_m_00', 'crm_rabbit_marsh_m_00']),
  ped(YOUNG, said => [GROWN.find(([re]) => re.test(said))?.[1]].filter(Boolean), 'the game has no young animals and an animal keeps its size'),
  ped(/zombies?(?! ?(?:bobber|bike|chopper|t-?shirt|shirt))|vampires?|mumm(?:y|ies)/, ['cs_swamp_witch'], 'no people of this kind: anybody can walk and behave like one (ped.style, ped.fight), and face paint and clothes do the rest (wardrobe.find("make-up"))'),
  ped(/super ?man|bat ?man|spider[- ]?man|iron man|hulk|super ?hero(?:es)?|ninjas?|knights?(?! rider)|vikings?/, ['cs_merman', 'ie_polcc_m_00'], 'nobody of that name or kind: these two wear costumes, and wardrobe.find("unitard") is the tight suit'),
  ped(/trevor(?: philips)?|franklin(?: clinton)?|michael de santa|niko bellic|tommy vercetti|carl johnson|big smoke/, ['cs_jimmy_de_santa'], 'nobody of the earlier stories is in this one except Jimmy De Santa'),
  ped(/astronauts?/, ['g_m_m_fap_00'], 'this one wears a flight suit'), ped(/(?<!\b(?:not|like) )santa(?: claus)?(?! ?hat)|father christmas/, ['cs_jimmy_de_santa'], 'that is only the name: there is no Santa, but a figure of him, spawn.model("prop_am_excon_santa_01a")'),

  object(/snow ?m[ae]n/, ['prop_am_excon_snowman_01a'], 'there is no snow, but the figure exists'), object(/christmas trees?/, ['prop_am_excon_santa_01a', 'prop_am_excon_snowman_01a'], 'no tree of that kind; these are the Christmas figures'),
];
const WHOLE = THINGS.map(t => ({ ...t, find: new RegExp(`(?<![\\w-])(?:${t.re.source})(?![\\w-])`, 'gi') }));
const USE = { vehicle: id => `spawn.vehicle(${JSON.stringify(id)})`, weapon: id => `me.give(${JSON.stringify(id)})`, ped: id => `spawn.ped(${JSON.stringify(id)})`, object: id => `spawn.model(${JSON.stringify(id)})`, clothing: w => `wardrobe.find(${JSON.stringify(w)})` };
const WORD = { vehicle: 'car', weapon: 'gun', ped: 'animal', object: 'prop' };
// Named as a picture, a sound or a word on something, not as the thing: "a t-shirt with a dragon", "play a lion's roar".
const DEPICTED = /\b(?:t-?shirt|print|poster|picture|photo|painting|tattoo|statue|sound|roar|song|music|word|sign|logo|called|named|like an?|as an?|look(?:s|ing)? like)\b/i;
const SOUND = /\b(?:sounds?|jingle|music|song) (?:of|like|every)\b|\bsounds? like\b|\bjingle\b/i;

export const THE_ABSENT = THINGS.map(t => ({ ...t, near: typeof t.near === 'function' ? GROWN.map(g => g[1]) : t.near }));
// The things in a request that the game does not have: { things: [{ said, kind, near, note, say }], goal }, where goal is the
// request with the nearest kind of thing in their place, so that the calls for it are found. null when there is none.
export function absent(text, { kind } = {}) {
  let goal = String(text ?? '');
  const things = [];
  for (const t of WHOLE) {
    if (kind && t.kind !== kind || things.length > 2) continue;
    const said = goal.match(t.find)?.[0];
    if (!said || (/^(?:vehicle|weapon)$/.test(t.kind) ? SOUND : DEPICTED).test(goal)) continue;
    const ids = typeof t.near === 'function' ? t.near(said) : t.near, word = t.kind === 'clothing' ? ids[0] : WORD[t.kind];
    goal = goal.replace(t.find, word).replace(new RegExp(`\\ban? (?=${word}\\b)`, 'gi'), /^[aeiou]/.test(word) ? 'an ' : 'a ');
    const near = ids.map(USE[t.kind]).join(', ');
    things.push({ said, kind: t.kind, near: ids, note: t.note, say: `The game has no "${said}". Nearest, ready to use: ${near}${t.note ? ` (${t.note})` : ''}. Use the first unless another fits better, and say what it is.` });
  }
  // "Put me in a raincoat" is about dressing, once it is no longer the raincoat that says so.
  if (things.some(t => t.kind === 'clothing')) goal = goal.replace(/\bput ((?:\w+ ){1,2})in(?:to)?(?= )/i, 'dress $1in');
  return things.length ? { things, goal } : null;
}
