// A sentence about a scene, taken apart into claims that can each be decided. The rule: every word is either part of a
// claim that is measured, or it is handed back by name (notJudged), and then the whole is never a yes. So the lists here
// say what is understood. A word that is on none of them is not waved through, however harmless it looks: "out", "still",
// "into" and "before" once were.

const PEOPLE = { female: 'woman women lady ladies female', male: 'man men guy guys gentleman male', any: 'person people somebody someone anybody pedestrian pedestrians character characters' };
const ANIMALS = { dog: 'dog dogs', cat: 'cat cats', alligator: 'alligator alligators gator', bird: 'bird birds', horse: 'horse horses', cow: 'cow cows cattle', pig: 'pig pigs', deer: 'deer', shark: 'shark sharks', fish: 'fish', raccoon: 'raccoon', iguana: 'iguana', animal: 'animal animals' };
const VEHICLES = { car: 'car cars automobile', truck: 'truck trucks lorry', van: 'van vans', bus: 'bus buses', motorcycle: 'motorcycle motorcycles motorbike', bicycle: 'bicycle bicycles', boat: 'boat boats', helicopter: 'helicopter helicopters chopper', plane: 'plane planes airplane', vehicle: 'vehicle vehicles' };
// Kinds within a kind. That somebody is a woman does not make her a cop: one of these words has to stand in what the
// game's data says about the model (its name, its class), else it is open. word: what it is of | words that show it.
const SPECIAL = new Map();
const special = (of, list) => { for (const x of list.split(',')) { const [w, also = ''] = x.trim().split(':'); for (const one of w.split(' ')) SPECIAL.set(one, { ...of, special: [...w.split(' '), ...also.split(' ')].filter(Boolean) }); } };
special({ kind: 'ped', gender: 'female' }, 'girl girls:teen child kid,waitress,actress,mother mom,bride,policewoman:police cop sheriff,nurse,stripper,queen,grandmother,daughter,sister,wife');
special({ kind: 'ped', gender: 'male' }, 'boy boys:teen child kid,waiter,father dad,groom,policeman:police cop sheriff,fisherman,king,grandfather,son,brother,husband,priest');
special({ kind: 'ped', gender: null }, 'cop cops officer officers police:sheriff swat,worker workers:construction,driver drivers,passenger passengers,player,actor actors,guard guards:security,couple,friends friend,tourist tourists,doctor,lifeguard,mechanic,bartender,clerk,soldier soldiers:army military,gangster gangsters:gang,jogger,surfer,dancer,farmer,child children kid kids:child,teenager:teen,customer,cashier,chef cook,firefighter fireman:fire,paramedic:medic,sheriff,criminal,thief,homeless,businessman businesswoman:business,biker:biker,golfer:golf,hiker,swimmer,pilot,stranger,victim');
for (const [animal, list] of Object.entries({ dog: 'puppy:pup,hound,shepherd', cat: 'kitten', alligator: 'crocodile', bird: 'pigeon,seagull gull,pelican,flamingo,heron,duck,parrot', cow: 'bull,calf', pig: 'hog boar', iguana: 'lizard' })) special({ kind: 'ped', animal }, list);
special({ kind: 'vehicle', type: 'car' }, 'sedan,coupe,taxi cab,suv suvs,jeep,convertible cabriolet,hatchback,limousine limo,ambulance,hearse');
special({ kind: 'vehicle', type: 'truck' }, 'pickup'); special({ kind: 'vehicle', type: 'motorcycle' }, 'scooter moped'); special({ kind: 'vehicle', type: 'boat' }, 'speedboat,yacht,jetski,sailboat,canoe'); special({ kind: 'vehicle', type: 'vehicle' }, 'aircraft,jet,bike bikes:motorcycle bicycle cycle,tractor,trailer');
const COLOURS = 'black white grey red orange yellow green blue purple pink brown';
// One shade of a colour: when it is another colour altogether that shows; which shade it is does not.
const SHADES = { gray: 'grey', silver: 'grey', crimson: 'red', scarlet: 'red', golden: 'yellow', gold: 'yellow', lime: 'green', navy: 'blue', turquoise: 'blue', cyan: 'blue', teal: 'blue', violet: 'purple', magenta: 'pink', tan: 'brown', beige: 'brown' };
const NUMBERS = { a: 1, an: 1, one: 1, two: 2, both: 2, three: 3, four: 4, five: 5, six: 6 };
const index = (table, make) => { const out = new Map(); for (const [k, words] of Object.entries(table)) for (const w of words.split(' ')) out.set(w, make(k)); return out; };
const NOUNS = new Map([...SPECIAL, ...index(PEOPLE, g => ({ kind: 'ped', gender: g === 'any' ? null : g })), ...index(ANIMALS, a => ({ kind: 'ped', animal: a })), ...index(VEHICLES, v => ({ kind: 'vehicle', type: v }))]);
const COLOUR = new Map([...COLOURS.split(' ').map(c => [c, { colour: c }]), ...Object.entries(SHADES).map(([w, c]) => [w, w === 'gray' ? { colour: c } : { colour: c, shade: w }])]);
const COLOUR_WORD = `(?:${[...COLOUR.keys()].join('|')})`;
const PLURAL = /^(women|girls|ladies|men|guys|boys|people|pedestrians|characters|cops|officers|workers|drivers|passengers|actors|guards|couple|friends|tourists|soldiers|gangsters|children|kids|dogs|cats|alligators|birds|horses|cows|cattle|pigs|sharks|animals|cars|trucks|vans|buses|motorcycles|bikes|bicycles|boats|suvs|helicopters|planes|vehicles)$/;
const PRONOUN = { she: ['ped', 'female'], her: ['ped', 'female'], he: ['ped', 'male'], him: ['ped', 'male'], it: ['thing'], they: ['group'], them: ['group'] };
// The only words that may go without a claim: articles, who something belongs to, and what points at the scene itself.
const EMPTY = new Set('the a an am be being his her its their this there here also'.split(' '));

// [pattern, item]. Tried in order at every word; what a pattern takes is not looked at again.
const V = (kind, extra = {}) => ({ t: 'verb', kind, ...extra });
// Words that turn a meaning round or limit it. Where "not" belongs to one thing that follows, that claim is judged and
// its answer turned round. Everything else of the kind is not understood here: what stands in the same part of the
// sentence is then left open, never answered as if the word were not there.
const TURNS = /^(?:only|or|nor|neither|either|unless|except|instead|without|nothing|none|nobody|no one|no-one|no|not|never|(?:anything|nothing|everything|all) but|far from|other than|hardly|scarcely|barely|seldom|rarely|almost|nearly|rather than|if|whether|fails? to|failed to|refuses? to|refused to|pretends? to|tries to|tried to|trying to|wants? to|supposed to|as if|as though|about to|no longer|less than|fewer than|more than|at least|at most|exactly|had been|has been|used to|will|would|could|might|may|should|was|were|had|did)\b/;
const COUNTS = /^(?:there (?:is|are) )?(only|exactly|fewer than|less than|more than|at least|at most|no more than|not more than) (one|two|three|four|five|six|\d) /;
const COMPARE = { only: '=', exactly: '=', 'fewer than': '<', 'less than': '<', 'more than': '>', 'at least': '>=', 'at most': '<=', 'no more than': '<=', 'not more than': '<=' };
const CONTRACT = [[/\bcan't\b|\bcannot\b/g, 'can not'], [/\bwon't\b/g, 'will not'], [/\bain't\b/g, 'is not'], [/\b(\w+)n't\b/g, '$1 not'], [/\b(it|she|he|there|that)'s\b/g, '$1 is'], [/\bthey're\b/g, 'they are']];
const GOING = '(?:walk|run|driv|mov|fly|flies)(?:e|es|s|ing|ning)?\\b', PIC = '(?:picture|frame|shot|image|view|photo)';
const PHRASES = [
  // What points at the picture and says nothing of what is in it.
  [new RegExp(`^(?:the |this |a |an )?(?:scene|clip|video|${PIC})(?: shows?| showing| of| where| in which)(?= )`), { t: 'skip' }], [/^(?:we|you)(?: can)? see\b/, { t: 'skip' }], [/^(?:there|here) (?:is|are)\b(?! (?:not|only|no)\b)/, { t: 'skip' }],
  [new RegExp(`^(?:the |this )?(?:scene|clip|video|${PIC})(?= is )`), { t: 'pic' }],
  // How something goes on or begins is part of what is claimed.
  [new RegExp(`^(?:keeps?(?: on)?|continues?(?: to)?|(?:is |are )?still) (?=(?:${GOING}|(?:stand|sit|ly|lie|burn|hold|fac)(?:ting|ing|s)?\\b))`), { t: 'how', how: 'lasts' }], [new RegExp(`^(?:starts?|begins?)(?: to)? (?=${GOING})`), { t: 'how', how: 'starts' }],
  // "stops walking" is one thing, and it is the walker who stops.
  [/^(?:stop|stops|stopping) (?:walking|running|moving)\b/, V('stops', { event: true, self: true })], [/^(?:stop|stops|stopping) driving\b/, V('stops', { event: true, wheels: true })], [/^(?:stop|stops|stopping) (?=\w+ing\b)/, { t: 'turn' }],
  // In time.
  [/^(?:and then|then|after that|afterwards)\b/, { t: 'link', how: 'then' }], [/^before\b/, { t: 'link', how: 'before' }], [/^after\b/, { t: 'link', how: 'after' }], [/^(?:while|as)\b(?! (?:if|though)\b)/, { t: 'link', how: 'while' }], [/^(?:and|but)\b/, { t: 'link', how: 'and' }], [/^,/, { t: 'link', how: 'comma' }], [/^[.;:]/, { t: 'stop' }], [/^(?:which|who|that)(?= (?:is|are|stands?|sits?|lies|walks?|runs?|holds?|faces|burns?|drives)\b)/, { t: 'which' }],
  // Nobody else.
  [new RegExp(`^(?:with )?(?:nobody|no one|no-one) else(?: is)?(?: (?:in (?:the )?${PIC}|around|there))?`), { t: 'alone', what: 'ped' }], [/^(?:with )?no (?:other )?(?:people|pedestrians|persons?)(?: around)?\b/, { t: 'alone', what: 'ped' }], [/^(?:with )?no (?:other )?(?:traffic|cars|vehicles)(?: around)?\b/, { t: 'alone', what: 'vehicle' }], [/^(?:is |are )?alone\b/, { t: 'alone', what: 'ped', only: true }],
  // How the picture is.
  [/^(?:is |are )?(?:not covered|uncovered|unobstructed|in plain view|clearly visible|fully visible|not hidden|with nothing in (?:the way|front))\b/, { t: 'look', kind: 'uncovered' }],
  [new RegExp(`^(?:is |are )?(?:not cut off|uncut|whole|in full|entirely in (?:the )?${PIC}|completely in (?:the )?${PIC}|head to toe|from head to toe|full[- ]body)\\b`), { t: 'look', kind: 'whole' }],
  [/^(?:is |are |in )?(?:sharp|sharp focus|in focus|not blurred|not blurry|crisp)(?: focus)?\b/, { t: 'look', kind: 'sharp' }], [/^(?:is |are )?(?:well[- ]lit|(?:bright|light) enough(?: to see)?|not too dark|clearly lit)\b/, { t: 'look', kind: 'lit' }],
  [/^(?:does not|doesn't|without|no|nothing) flicker(?:s|ing)?\b/, { t: 'look', kind: 'steady' }], [/^(?:with )?(?:no|without)(?: the)?(?: game's)? (?:hud|interface|ui|minimap|radar|text)(?: (?:in the way|on (?:the )?screen))?\b/, { t: 'look', kind: 'clean' }],
  [/^(?:is |are )?(?:not floating|(?:firmly )?on the ground)\b/, { t: 'look', kind: 'grounded' }],
  // What is underfoot, by name: the ground being solid says nothing of what it is made of.
  [/^(?:is |are )?(?:on|in) (?:the |a )?(road|street|grass|sand|sidewalk|pavement|floor|beach|dirt|gravel|concrete|carpet|lawn|asphalt|tarmac)\b/, { t: 'ground' }],
  // Where in the picture.
  [new RegExp(`^(?:is |are )?(?:out of|outside(?: of)?|not in|no longer in) (?:the )?(?:${PIC}|sight)\\b`), { t: 'where', at: 'out' }],
  [new RegExp(`^(?:is |are )?(?:on|at|to) the left(?: (?:side|half))?(?: of the ${PIC})?(?! (?:side|half|of)\\b)\\b`), { t: 'where', at: 'left' }], [new RegExp(`^(?:is |are )?(?:on|at|to) the right(?: (?:side|half))?(?: of the ${PIC})?(?! (?:side|half|of)\\b)\\b`), { t: 'where', at: 'right' }],
  [new RegExp(`^(?:is |are )?(?:in|at) the (?:middle|centre|center)(?: of the ${PIC})?(?! of\\b)\\b`), { t: 'where', at: 'middle' }], [/^(?:is |are )?cent(?:er|re)d\b/, { t: 'where', at: 'middle' }], [/^(?:is |are )?in the background\b/, { t: 'where', at: 'background' }], [/^(?:is |are )?in the foreground\b/, { t: 'where', at: 'foreground' }],
  [/^(?:a |in a |in )?close[- ]?up(?: (?:shot )?of)?\b/, { t: 'where', at: 'close' }], [/^fill(?:s|ing)? the (?:frame|picture)\b/, { t: 'where', at: 'close' }], [/^(?:a |in a )?(?:wide shot|long shot)(?: of)?\b/, { t: 'where', at: 'far' }], [new RegExp(`^(?:(?:is |are )?in (?:the )?${PIC}|(?:is |are )(?:visible|shown|seen)|can be seen)\\b`), { t: 'where', at: 'in' }],
  // When and where in the world.
  [/^at midnight\b/, { t: 'world', is: 'midnight' }], [/^(?:at|by) night\b|^in the night\b/, { t: 'world', is: 'night' }], [/^(?:on|in) a sunny (?:day|morning|afternoon)\b/, { t: 'world', is: 'sunny' }], [/^in the morning\b/, { t: 'world', is: 'morning' }], [/^at noon\b/, { t: 'world', is: 'noon' }], [/^in the afternoon\b/, { t: 'world', is: 'afternoon' }], [/^in the evening\b/, { t: 'world', is: 'evening' }], [/^(?:by day|in (?:broad )?daylight|during the day)\b/, { t: 'world', is: 'day' }],
  [/^at (?:sunset|dusk)\b/, { t: 'world', is: 'sunset' }], [/^at (?:sunrise|dawn)\b/, { t: 'world', is: 'sunrise' }],
  [/^in the (?:pouring )?rain\b|^it (?:is raining|rains)\b/, { t: 'world', is: 'rain' }], [/^indoors\b|^inside a (?:room|building)\b/, { t: 'world', is: 'inside' }], [/^(?:inside|in) (?:a|the) (?:bar|house|shop|store|office|garage|restaurant|club|hotel|kitchen|apartment|warehouse)\b/, { t: 'world', is: 'inside', place: true }], [/^outdoors\b|^outside\b(?! (?:the|a|an|of|his|her|its|their)\b)/, { t: 'world', is: 'outside' }],
  // What people and things do. event: it has a moment; else it holds for a while. go: a direction may follow.
  [/^(?:get|gets|getting|climb|climbs|climbing) (?:into|in)\b|^(?:enter|enters|entering)\b/, V('enter', { object: true, event: true })], [/^(?:get|gets|getting|climb|climbs|climbing) (?:onto|on)\b/, V('enter', { object: true, event: true, onto: true })], [/^(?:get|gets|getting|climb|climbs|climbing) out(?: of)?\b/, V('exit', { object: true, event: true })], [/^(?:exit|exits|exiting|leave|leaves|leaving)\b/, V('exit', { object: true, event: true, needs: true })],
  [/^(?:drive|drives|driving|ride|rides|riding) (?:off|away)\b(?! from\b)/, V('driveoff', { event: true })], [/^(?:drive|drives|driving)\b/, V('drives', { event: true, go: true })], [/^(?:ride|rides|riding)\b/, V('drives', { event: true, go: true, ride: true })],
  [/^(?:come|comes|coming) to (?:a stop|a halt|a standstill)\b|^(?:stop|stops|stopping)\b/, V('stops', { event: true })], [/^(?:park|parks)\b/, V('stops', { event: true, wheels: true })], [/^(?:is |are )?parked\b/, V('still')],
  [/^(?:walk|walks|walking)\b/, V('walks', { event: true, go: true })], [/^(?:run|runs|running)\b/, V('runs', { event: true, go: true })],
  [/^(?:fall|falls|falling)(?: (?:over|down|to the ground))?\b|^(?:collapse|collapses|collapsing)\b/, V('falls', { event: true })], [/^(?:move|moves|moving)\b/, V('moves', { event: true, go: true })], [/^(?:fly|flies|flying)\b/, V('flies', { event: true })],
  [/^(?:is |are )?(?:standing|stand|stands) still\b/, V('still')], [/^(?:stand|stands|standing)\b/, V('stands')], [/^(?:sit|sits|seated)\b|^sitting(?: down)?\b/, V('sits')], [/^(?:lie|lies)\b|^lying(?: down)?\b/, V('lies')], [/^(?:kneel|kneels|kneeling)\b/, V('kneels')], [/^(?:crouch|crouches|crouching|squat|squats)\b/, V('crouches')], [/^(?:is |are )?still\b/, V('still')],
  [/^(?:(?:with |has |have |holding |holds )?(?:his |her |their )?hands|raises? (?:his|her|their) hands) (?:in the air|above (?:his|her|their) heads?)\b/, V('handsup', { above: true })],
  [/^(?:with |has |have |holding |holds )?(?:his |her |their )?hands (?:up|raised)\b|^raises? (?:his|her|their) hands\b/, V('handsup')],
  [/^(?:hold|holds|holding) hands with\b/, V('holdhands', { mutual: true, object: true })], [/^(?:hold|holds|holding) hands\b/, V('holdhands', { mutual: true })], [/^(?:shake|shakes|shaking) hands(?: with)?\b/, V('holdhands', { mutual: true, object: true, event: true, moment: true })], [/^(?:hug|hugs|hugging|embrace|embraces|embracing)\b/, V('hugs', { mutual: true, object: true })], [/^(?:kiss|kisses|kissing)\b/, V('kisses', { mutual: true, object: true })], [/^(?:touch|touches|touching)\b/, V('touches', { mutual: true, object: true })],
  [/^(?:is |are )?(?:face|faces|facing|turned to) (?:the camera|us|the viewer|the lens)\b/, V('faces', { to: 'camera' })], [/^(?:is |are )?(?:look|looks|looking) (?:at|towards?|into) (?:the camera|us|the viewer|the lens)\b/, V('faces', { to: 'camera', eyes: true })], [/^(?:is |are )?(?:face|faces|facing|look|looks|looking|turned) away(?: from (?:the camera|us))?\b(?! from\b)|^(?:with )?(?:his|her|its|their) back to (?:the camera|us)\b|^seen from (?:behind|the back)\b/, V('faces', { to: 'away' })],
  [/^(?:is |are )?(?:face|faces|facing) (?:to the )?left\b/, V('faces', { to: 'left' })], [/^(?:is |are )?(?:face|faces|facing) (?:to the )?right\b/, V('faces', { to: 'right' })], [/^(?:is |are )?(?:face|faces|facing)\b/, V('faces', { object: true, mutual: true })], [/^(?:is |are )?(?:look|looks|looking) (?:at|towards?)\b/, V('faces', { object: true, mutual: true, eyes: true })],
  [/^(?:hold|holds|holding)\b/, V('holds', { object: true })], [/^(?:carry|carries|carrying)\b/, V('holds', { object: true })], [/^(?:is |are )?(?:burning|on fire|in flames)\b|^burns?\b/, V('burns')],
  [/^each other\b|^one another\b/, { t: 'mutual' }],
  // Where things are to each other.
  [/^(?:is |are )?(?:next to|beside|by the side of|alongside|near|close to)(?= )/, { t: 'rel', rel: 'near' }], [/^(?:is |are )?(?:by|at|with)(?! (?:least|most)\b)(?= )/, { t: 'rel', rel: 'at' }], [/^(?:is |are )?(?:on top of|on|upon)(?= (?:the|a|an|his|her|it) )/, { t: 'rel', rel: 'on' }], [/^(?:is |are )?in front of\b/, { t: 'rel', rel: 'front' }], [/^(?:is |are )?behind\b/, { t: 'rel', rel: 'behind' }],
  [/^(?:is |are )?(?:on|to) the left (?:side )?of\b|^(?:is |are )?left of\b/, { t: 'rel', rel: 'left' }], [/^(?:is |are )?(?:on|to) the right (?:side )?of\b|^(?:is |are )?right of\b/, { t: 'rel', rel: 'right' }], [/^(?:is |are )?(?:inside|in)(?= (?:the|a|an|his|her|it)\b)/, { t: 'rel', rel: 'in' }], [/^(?:is |are )?(?:under|below|beneath)\b/, { t: 'rel', rel: 'under' }],
  [/^(?:is|are)\b(?! not\b)/, { t: 'is' }],
];
// Where somebody goes, right after the word for going.
const SENSES = [
  [new RegExp(`^(?:out of|from) (?:the )?${PIC}\\b`), { sense: 'out' }], [/^(?:from (?:the )?left to (?:the )?right|to the right)\b(?! of\b)/, { sense: 'right' }], [/^(?:from (?:the )?right to (?:the )?left|to the left)\b(?! of\b)/, { sense: 'left' }],
  [/^(?:towards?|to|up to) (?:the camera|us)\b/, { sense: 'towards', camera: true }], [/^(?:away )?from (?:the camera|us)\b/, { sense: 'away', camera: true }],
  [/^towards?\b/, { sense: 'towards', object: true }], [/^up to\b/, { sense: 'upto', object: true }], [/^(?:over to|to)\b/, { sense: 'to', object: true }], [/^away from\b/, { sense: 'away', object: true }], [/^from\b/, { sense: 'from', object: true }], [/^(?:past|by)\b/, { sense: 'past', object: true }], [/^with\b/, { sense: 'with', object: true }], [/^(?:away|off)\b/, { sense: 'gone' }],
];

const evidence = c => [...(c.words || []), ...(c.is || []), ...String(c.model || '').toLowerCase().split(/[^a-z]+/)].map(w => String(w).toLowerCase());
// Is this one of that kind? 'yes', 'no', or 'open' with what is not known.
export function kindOf(want, c) {
  if (want.kind !== c.kind) return { is: 'no' };
  const has = want.special && evidence(c).some(w => want.special.includes(w)), open = what => ({ is: 'open', what });
  if (want.kind === 'ped') {
    if (!!want.animal !== !!c.animal) return { is: 'no' };
    if (want.animal && want.animal !== 'animal' && c.animal !== want.animal && !evidence(c).includes(want.animal)) return { is: 'no' };
    if (want.gender && c.gender && c.gender !== want.gender) return { is: 'no' };
    if (want.gender && !c.gender) return open('whether it is a man or a woman is not known');
  } else if (want.kind === 'vehicle' && want.type !== 'vehicle' && !has) {
    const said = evidence(c), body = ['truck', 'van', 'bus'].filter(t => said.includes(t) || c.type === t).concat(said.some(w => ['pickup', 'commercial', 'industrial'].includes(w)) ? ['truck'] : []), four = t => ['car', 'truck', 'van', 'bus'].includes(t);
    if (!c.type) return open('what kind of vehicle it is is not known');
    if (c.type !== want.type && !(four(c.type) && four(want.type))) return { is: 'no' };
    if (four(want.type) && (want.type === 'car' ? body.length : !body.includes(want.type))) return open(want.type === 'car' ? `the game's data calls it a ${body[0]}` : `the game's data does not say that it is a ${want.type}`);
  }
  return want.special && !has ? open('nothing in the game\'s data of its model says so') : { is: 'yes' };
}

// cast: { name: { kind: 'ped' | 'vehicle' | 'object' | 'effect', gender?, animal?, type?, model?, words?, is?, called? } }
export function claimsOf(sentence, cast) {
  const plain = CONTRACT.reduce((t, [re, to]) => t.replace(re, to), String(sentence).toLowerCase().replace(/[’‘]/g, "'"));
  const text = plain.replace(/["“”!?()]/g, ' ').replace(/\s+/g, ' ').trim(), names = Object.keys(cast);
  const items = [], notJudged = []; let rest = text;
  // What one of the cast may be called: its name, the words given with it, and for a thing the last word of its model
  // ("mint_kitchen_table_01a" is a table). The other words of a model are no names: "beach" in that of a woman is a place.
  const known = new Map();
  for (const k of names) { const c = cast[k]; known.set(k.toLowerCase(), k); for (const w of [...(c.called || []), ...(c.kind === 'object' || c.kind === 'effect' ? (c.words || []).slice(-1) : [])]) if (!NOUNS.has(w) && !COLOUR.has(w) && !known.has(w)) known.set(w, k); }
  const cut = n => { rest = rest.slice(n).replace(/^ +/, ''); };
  // A word not understood just before what is said of somebody ("is scarcely red", "mimes walking") may turn that round:
  // the claim is then left open. How something is done ("slowly") does not.
  let strange = null, article = false;
  const push = it => { if (strange && !['not', 'none', 'compare', 'is'].includes(it.t)) { it.odd = strange; strange = null; } items.push(it); };
  const nounAt = words => {
    // "the big red car": up to four words before the noun, none of which starts a phrase of its own.
    const adj = [];
    for (let i = 0; i < words.length && i < 5; i++) {
      const w = words[i].replace(/[^a-z0-9'-]/g, ''), two = i + 1 < words.length ? w + ' ' + words[i + 1].replace(/[^a-z0-9'-]/g, '') : null, done = /[,.;]$/.test(words[i]);
      if (two && known.has(two) && !done) return { n: i + 2, key: known.get(two), adj };
      if (known.has(w)) return { n: i + 1, key: known.get(w), adj, word: w, noun: NOUNS.get(w) };
      if (NOUNS.has(w) && !done && NOUNS.has((words[i + 1] || '').replace(/[^a-z]/g, ''))) { adj.push(w); continue; }  // "a police car"
      if (NOUNS.has(w)) return { n: i + 1, noun: NOUNS.get(w), word: w, adj, plural: PLURAL.test(w) };
      if (done || /^(?:is|are|and|who|which|that|the|a|an)$/.test(w) || PRONOUN[w] || (i && PHRASES.some(([re]) => re.test(words.slice(i).join(' '))))) return null;
      adj.push(w);
    }
    return null;
  };
  const DET = /^(the|a|an|his|her|their|its|this|that|one|two|both|three|four|five|six)\s+/;
  while (rest) {
    const m = DET.exec(rest);
    if (!items.length && /^(?:it|this|that) is (?=an? )/.test(rest)) { cut(rest.indexOf(' is ') + 4); continue; }  // "it is a red car": the scene
    // "in red", "wearing red", "painted red": the colour of what was named; "in a red car" is where somebody is.
    const worn = new RegExp(`^(?:is |are )?(?:dressed in|wearing|wears|in|painted) (?:an? )?(?=${COLOUR_WORD}\\b)`).exec(rest); if (worn && !nounAt(rest.slice(worn[0].length).split(' '))) { cut(worn[0].length); article = false; continue; }
    let hit = null;
    for (const [re, item] of PHRASES) { const x = re.exec(rest); if (x && x[0]) { hit = { x, item }; break; } }
    // "at", "in" and "on" a thing of the cast that has the name of a place: the thing is meant.
    if (hit && (hit.item.t === 'ground' || hit.item.place)) { const w = hit.x[0].trim().split(' ').pop(); if (known.has(w)) hit = { x: /^(?:is |are )?\w+/.exec(rest), item: { t: 'rel', rel: /^(?:is |are )?on\b/.test(rest) ? 'on' : 'in' } }; }
    if (hit) {
      const said = hit.x[0].trim(), it = { ...hit.item, text: said }; cut(hit.x[0].length); article = false;
      if (it.t === 'skip') continue;
      if (it.t === 'turn') notJudged.push(said);
      if (it.t === 'ground') it.is = hit.x[1];
      if (it.place) notJudged.push(said.split(' ').pop());
      if (it.go) for (const [re, way] of SENSES) { const x = re.exec(rest); if (x) { Object.assign(it, way, { text: `${said} ${x[0]}` }); cut(x[0].length); break; } }
      push(it); continue;
    }
    const much = COUNTS.exec(rest); if (much) { push({ t: 'compare', how: COMPARE[much[1]], n: NUMBERS[much[2]] ?? Number(much[2]), text: much[0].trim() }); cut(much[0].length); continue; }
    // "no dog", "without a hat": the thing is wanted absent. "is not red", "never gets in": what follows, turned round.
    const none = /^(?:there (?:is|are) )?(?:no|without)(?: (?:a|an|any|the))? /.exec(rest); if (none && nounAt(rest.slice(none[0].length).split(' '))) { push({ t: 'none', text: none[0].trim() }); cut(none[0].length); continue; }
    const not = /^(?:(?:is|are|does|do) )?(?:not|never) (?!only\b|always\b|every)/.exec(rest); if (not) { push({ t: 'not', text: not[0].trim() }); cut(not[0].length); continue; }
    const odd = TURNS.exec(rest); if (odd) { push({ t: 'turn', text: odd[0] }); notJudged.push(odd[0]); cut(odd[0].length); continue; }
    const words = (m ? rest.slice(m[0].length) : rest).split(' '), np = nounAt(words);
    if (np) {
      const said = words.slice(0, np.n).join(' ').replace(/[,.;]$/, '');
      const many = NUMBERS[m?.[1]] > 1 ? NUMBERS[m[1]] : NUMBERS[np.adj[0]] > 1 ? NUMBERS[np.adj.shift()] : null;  // "three women", "the three women"
      push({ t: 'np', ...np, count: many, text: (m ? m[0] : '') + said });
      cut((m ? m[0].length : 0) + said.length); article = false; continue;
    }
    const w = /^\S+/.exec(rest)[0], bare = w.replace(/[^a-z0-9'-]/g, '');
    if (PRONOUN[bare]) push({ t: 'pro', who: PRONOUN[bare], text: bare });
    else if (COLOUR.has(bare)) push({ t: 'colour', ...COLOUR.get(bare), text: bare });
    else if (bare === 'both') push({ t: 'both' });
    else if (bare && !EMPTY.has(bare)) { notJudged.push(bare); items.push({ t: 'unknown', text: bare, noun: article }); if (!/.ly$/.test(bare)) strange = bare; }
    article = /^(?:the|a|an)$/.test(bare) || (article && !items.length);
    cut(Math.max(1, w.replace(/[,.;:]+$/, '').length));
  }

  const claims = [], seen = new Set(), missing = [], open = new Map(), clauses = [];
  let odd = null, ante = null, last = null, group = [], lastPed = null, lastThing = null, subject = [], pending = null, link = null, afterVerb = false, said = false, part = 0, not = false, none = false, compare = null, how = null, is = false, outer = null, turnedLast = false, namedHere = false;
  // A clause is what stands between two links; what it says about time is settled when all are known.
  const begin = (by, lead = null) => { namedHere = false; clauses.push({ by, lead, claims: [] }); return clauses.at(-1); }; begin(null);
  const unjudged = w => { if (!notJudged.includes(w)) notJudged.push(w); };
  const add = c => {
    c.id = claims.length; const whole = c.kind !== 'present' && c.kind !== 'count';
    if (not && whole) { c.negate = true; c.text = 'not: ' + c.text; }
    if (odd && !c.unsure && whole) c.unsure = `"${odd}" before it is not understood here and may change what it means`;
    Object.defineProperty(c, 'part', { value: part, enumerable: false }); claims.push(c); if (whole && c.kind !== 'is') { clauses.at(-1).claims.push(c); said = true; } return c;
  };
  const people = g => names.filter(n => cast[n].kind === 'ped' && !cast[n].animal && (!cast[n].gender || cast[n].gender === g));
  const resolve = it => {
    if (it.key) return [it.key];
    if (it.t === 'pro') {
      const [k, g] = it.who; if (k === 'group') return group.length > 1 ? group : subject.length > 1 ? subject : [];
      if (k === 'thing') return lastThing ? [lastThing] : [];
      const all = people(g); return lastPed && all.includes(lastPed) ? [lastPed] : all.length === 1 ? all : [];
    }
    const all = names.filter(n => kindOf(it.noun, cast[n]).is !== 'no');
    if (it.plural || it.count) return all;
    if (all.length > 1) {
      const sure = all.filter(n => kindOf(it.noun, cast[n]).is === 'yes'); if (sure.length === 1 && it.noun.special) return sure;
      const c = it.adj.map(a => COLOUR.get(a)?.colour).find(Boolean), by = all.filter(n => c && (cast[n].words || []).concat(cast[n].called || []).includes(c)); if (by.length === 1) return by; it.unsure = all; return [];
    }
    return all;
  };
  const coloursOf = (it, who) => {
    for (const k of who) for (const a of it.adj) if (COLOUR.has(a)) add({ kind: 'colour', who: k, ...COLOUR.get(a), text: it.text });
    for (const a of it.adj) if (!COLOUR.has(a) && !EMPTY.has(a) && !(who.length && who.every(k => cast[k].kind === 'vehicle' && evidence(cast[k]).includes(a)))) unjudged(a);
  };
  const mention = it => {
    const who = resolve(it);
    if (it.t === 'pro') { if (!who.length) add({ kind: 'present', who: null, text: it.text, unsure: `whom or what "${it.text}" means is not known: use the name` }); }
    else {
      const doubt = it.noun && who.map(k => kindOf(it.noun, cast[k])).find(x => x.is === 'open');
      if (none) {
        none = false; const coloured = it.adj.length > 0;
        if (it.unsure || coloured || doubt || who.length > 1) add({ kind: 'present', who: null, text: `no ${it.text}`, unsure: doubt ? `whether ${who[0]} is ${it.text}: ${doubt.what}` : `"no ${it.text}" is not one thing of the cast` }); else { add({ kind: 'present', who: who[0] ?? null, want: it.noun, negate: true, text: `not: ${it.text}` }); for (const k of who) seen.add(k); }
        for (const a of it.adj) if (!COLOUR.has(a) && !EMPTY.has(a)) unjudged(a); return [];
      }
      if (compare) { add({ kind: 'count', whoAll: who, want: it.noun, n: compare.n, how: compare.how, text: `${compare.text} ${it.text}`, ...(doubt ? { unsure: doubt.what } : {}) }); compare = null; it.count = null; it.plural = false; }
      if (it.unsure) add({ kind: 'present', who: null, text: it.text, unsure: `the cast has ${it.unsure.length} that this could be (${it.unsure.join(', ')}): use their names` });
      else if (!who.length) { add({ kind: 'present', who: null, want: it.noun, text: it.text }); missing.push(it.text); }
      if (it.count || it.plural) add({ kind: 'count', whoAll: who, want: it.noun, n: it.count, text: it.text, ...(doubt ? { unsure: doubt.what } : {}) });
      for (const k of who) {
        if (!seen.has(k)) { seen.add(k); add({ kind: 'present', who: k, text: it.text }); }
        // The name says what it is, and the game may know better: a thing called "taxi" is not one by its name.
        const fit = it.noun ? kindOf(it.noun, cast[k]) : { is: 'yes' }; if (fit.is !== 'yes') { unjudged(it.word); add({ kind: 'is', who: k, fit: fit.is, text: `${k} is ${/^[aeiou]/.test(it.word) ? 'an' : 'a'} ${it.word}`, ...(fit.is === 'open' ? { unsure: fit.what } : {}) }); if (fit.is === 'no') notJudged.splice(notJudged.indexOf(it.word), 1); }
      }
      coloursOf(it, who);
    }
    for (const k of who) { if (cast[k].kind === 'ped') lastPed = k; else lastThing = k; }
    ante = who;
    return who;
  };
  // "she drives up and stops" is about the car, "he walks up and stops" about him: what was last said of how they go tells.
  const vehicleOf = who => who.some(k => cast[k].kind === 'vehicle') ? who.filter(k => cast[k].kind === 'vehicle') : lastThing && cast[lastThing].kind === 'vehicle' ? [lastThing] : names.filter(n => cast[n].kind === 'vehicle').slice(0, 1);
  const rides = who => {
    if (who.some(k => cast[k].kind === 'vehicle')) return true;
    const by = claims.findLast(c => c.kind === 'does' && !c.negate && (['drives', 'driveoff', 'enter', 'exit', 'walks', 'runs'].includes(c.does) || (c.does === 'moves' && cast[c.who]?.kind === 'vehicle')));
    return !!by && !['exit', 'walks', 'runs'].includes(by.does);
  };
  const settle = who => { // what a verb or a relation was waiting for has come, or something else has
    const p = pending; pending = null; if (!p) return;
    if (p.t === 'rel') {
      for (const a of p.who) for (const b of who) add({ kind: 'relation', who: a, rel: p.rel, with: b, text: `${a} ${p.text} ${b}`, ...(a === b ? { unsure: 'both words mean the same one of the cast' } : {}) });
      if (!who.length || !p.who.length) add({ kind: 'relation', who: p.who[0] ?? null, rel: p.rel, with: null, text: `${p.text} ${p.named || ''}`.trim(), unsure: p.who.length ? `"${p.named || p.text}" is not one thing of the cast` : 'nobody of the cast fits who this is about' });
    } else for (const c of p.claims) {
      c.with = who[0] ?? null; if (p.named) c.text += ' ' + p.named;
      if (who.length !== 1 || who[0] === c.who) c.unsure ??= who.length > 1 ? 'more than one of the cast is meant' : `"${p.named || p.text}" is not one other thing of the cast`;
    }
  };
  for (let i = 0; i < items.length; i++) {
    const it = items[i], next = items[i + 1], turned = not, wasIs = is; is = false;
    odd = it.odd && ['verb', 'colour', 'look', 'where', 'world', 'alone', 'ground', 'rel'].includes(it.t) ? it.odd : null;
    if (it.t === 'is') { is = true; continue; }
    if (it.t === 'not') { not = true; is = wasIs || /^(?:is|are)\b/.test(it.text); continue; } if (it.t === 'none') { none = true; continue; } if (it.t === 'compare') { compare = it; continue; }
    if (it.t === 'how') { how = it; continue; }
    if (it.t === 'turn') { open.set(part, [...(open.get(part) || []), it.text]); continue; }
    if (it.t === 'pic') { subject = []; group = []; last = null; continue; }
    if (it.t === 'unknown') { if (pending) { pending.named = it.text; settle([]); } else if (it.noun && !said) { subject = []; group = []; last = null; } continue; }
    if (it.t === 'both') { if (subject.length !== 2) unjudged('both'); continue; }
    if (it.t === 'which') { if (ante?.length) { outer ??= { subject, group }; subject = ante; group = ante; last = ante; afterVerb = false; } else unjudged(it.text); continue; }
    if (how && it.t !== 'verb') { unjudged(how.text); how = null; }
    if (it.t === 'stop' || (it.t === 'link' && it.how !== 'and')) part++;
    // "not standing and holding a crate": how far the "not" reaches is open.
    if (turnedLast && it.t !== 'link') { if (['verb', 'colour', 'rel', 'where', 'ground'].includes(it.t) && clauses.at(-1).by === 'and' && !wasIs && !/^(?:is|are) /.test(it.text || '')) odd ??= 'not'; turnedLast = false; }
    if (it.t === 'np' || it.t === 'pro') {
      if (pending) { pending.named = it.text; const p = pending, who = mention(it); pending = p; settle(who); afterVerb = true; last = who; if (turned) not = false; continue; }
      if (wasIs && it.t === 'np' && subject.length) { // "the woman is a cop"
        for (const k of subject) { const fit = it.noun ? kindOf(it.noun, cast[k]) : { is: it.key === k ? 'yes' : 'open', what: 'that is another one of the cast' }; add({ kind: 'is', who: k, fit: fit.is, text: `${k} is ${it.text}`, ...(fit.is === 'open' ? { unsure: fit.what } : {}) }); if (fit.is === 'open' && it.word) unjudged(it.word); }
        if (turned && it.adj.length) unjudged(it.adj.join(' ')); else coloursOf(it, subject); not = false; said = true; continue;
      }
      if (wasIs && !subject.length) unjudged('is');  // "is the car red" asks
      const who = mention(it);
      group = link === 'and' && namedHere && last && !said && !afterVerb ? [...new Set([...group, ...last, ...who])] : who;
      if (said && link === null && !turned && it.t === 'np') { // a thing named after something was said, without a word that ties it: "walks the dog"
        if (clauses.at(-1).claims.some(c => c.kind === 'does') && !clauses.at(-1).lead) unjudged(it.text); else begin('comma', null), said = false; }
      subject = group; last = who; afterVerb = false; link = null; namedHere = true;
    } else if (it.t === 'verb') {
      const wheels = it.kind === 'stops' && (it.wheels || (!it.self && rides(subject))), who = wheels ? vehicleOf(subject) : subject, words = it.kind === 'faces' && it.eyes;
      const base = { kind: 'does', does: it.kind, event: !!it.event }; for (const k of ['to', 'above', 'sense', 'moment', 'camera', 'onto', 'ride', 'needs']) if (it[k]) base[k] = it[k]; if (words) base.eyes = true; if (wheels && subject.length && subject.every(k => cast[k].kind === 'ped')) base.by = subject[0]; if (how) base[how.how] = true;
      const label = `${how ? how.text + ' ' : ''}${it.text}`; how = null;
      if (it.mutual && who.length > 1 && !(it.object && next && (next.t === 'np' || next.t === 'pro'))) add({ ...base, who: who[0], with: who[1], ...(who.length > 2 ? { all: who } : {}), mutual: true, text: `${who.join(' and ')} ${label}` });
      else {
        const made = (who.length ? who : [null]).map(k => add({ ...base, who: k, text: `${k ?? 'somebody'} ${label}`, ...(k ? {} : { unsure: 'nobody of the cast fits who does this' }) }));
        // "the man drives the car": what he drives comes right after.
        if (next && (next.t === 'np' || next.t === 'pro' || next.t === 'unknown') && (it.object || (['drives'].includes(it.kind) && !it.sense))) pending = { t: 'verb', claims: made, text: it.text };
        else if (it.object && !['enter', 'exit'].includes(it.kind) || it.needs) for (const c of made) c.unsure ??= `${it.text} what: it is not said, or not known`;
      }
      afterVerb = true;
    } else if (it.t === 'mutual') { const c = claims.findLast(x => x.kind === 'does'); if (c && ['holdhands', 'hugs', 'kisses', 'touches', 'faces'].includes(c.does) && subject.length > 1) { if (!c.mutual) { c.who = subject[0]; c.with = subject[1]; c.mutual = true; c.unsure = undefined; } } else unjudged(it.text); }
    else if (it.t === 'rel') pending = { t: 'rel', rel: it.rel, text: it.text, who: afterVerb || !last?.length || /^(?:is|are) /.test(it.text) ? subject : last };
    else if (it.t === 'where') {
      if (it.at === 'close' || it.at === 'far') { if (last?.length) for (const k of last) add({ kind: 'where', who: k, at: it.at, text: `${k} ${it.text}` }); else if (items.slice(i + 1).some(x => x.t === 'np')) items.splice(items.findIndex((x, j) => j > i && x.t === 'np') + 1, 0, it); else unjudged(it.text); }
      else {
        const who = last?.length && !afterVerb ? last : subject; if (!who.length) unjudged(it.text);
        if (it.at === 'out' || (it.at === 'in' && not)) { // then it is not wanted in it either
          const away = !(it.at === 'out' && not); not = false; for (const k of who) { const c = claims.find(c => c.kind === 'present' && c.who === k); if (away && c) { c.negate = true; c.text = `not in the picture: ${k}`; } } said = true;
        } else for (const k of who) add({ kind: 'where', who: k, at: it.at, text: `${k} ${it.text}` });
      }
    }
    else if (it.t === 'look') { const who = it.kind === 'clean' || it.kind === 'steady' ? [null] : last?.length && !afterVerb ? last : subject.length ? subject : [null]; for (const k of who) add({ kind: it.kind, who: k, text: `${k ?? 'the picture'} ${it.text}` }); }
    else if (it.t === 'ground') { const who = last?.length && !afterVerb ? last : subject; if (!who.length) unjudged(it.is); for (const k of who) add({ kind: 'ground', who: k, is: it.is, text: `${k} ${it.text}` }); }
    else if (it.t === 'world') add({ kind: 'world', is: it.is, text: it.text });
    else if (it.t === 'alone') add({ kind: 'alone', what: it.what, whose: it.only ? [...subject] : null, text: it.text });
    else if (it.t === 'colour') { // "the car is red", "in a red dress"
      const who = (wasIs || afterVerb || !last?.length) ? subject : last, cloth = items[i + 1]?.t === 'unknown' || items[i - 1]?.t === 'unknown'; if (!who.length) unjudged(it.text);
      for (const k of who) add({ kind: 'colour', who: k, colour: it.colour, ...(it.shade ? { shade: it.shade } : {}), text: `${k} is ${it.shade || it.colour}`, ...(cast[k].kind === 'ped' && cloth ? { part: 'clothes' } : {}) });
    } else if (it.t === 'link') {
      const here = clauses.at(-1); if (pending) settle([]);
      if (outer && it.how !== 'and') { ({ subject, group } = outer); outer = null; }
      if (!here.claims.length) { // nothing was said yet: "Anna, Bella and Carla", or a word of time that leads: "before she gets in, ..."
        if (['before', 'after', 'while', 'then'].includes(it.how)) { if (here.by && here.by !== 'and' && here.by !== 'comma') unjudged(it.text); if (clauses.length === 1 || here.by === null) here.lead = it.how; else here.by = it.how; } else link = 'and';
      } else { begin(it.how); link = null; said = false; last = subject; afterVerb = false; }
    } else if (it.t === 'stop') { if (pending) settle([]); begin('stop'); group = []; afterVerb = false; link = null; said = false; last = null; outer = null; }
    if (turned && not) { if (['verb', 'where', 'look', 'world', 'alone', 'colour', 'ground'].includes(it.t)) { not = false; turnedLast = true; } else if (it.t === 'np' && !pending && claims.at(-1)?.negate) not = false; else if (it.t === 'stop' || it.t === 'link') { not = false; open.set(part, [...(open.get(part) || []), 'not']); } }
  }
  if (pending) { unjudged(pending.text); settle([]); } if (how) unjudged(how.text);
  if (not || none || compare) { const w = not ? 'not' : none ? 'no' : compare.text; open.set(part, [...(open.get(part) || []), w]); unjudged(w); }

  // Time. An event has a moment, so two of them have an order; a state ("faces the camera") tied to one has to hold then.
  const isEvent = c => c.kind === 'does' && c.event && !c.negate, isState = c => !isEvent(c) && ['does', 'relation', 'where'].includes(c.kind);
  const LEAD = { before: 'after', after: 'then', while: 'while', then: 'then' }, tail = [];
  for (let i = 1; i < clauses.length; i++) {
    const b = clauses[i], led = clauses[i - 1].lead && !clauses[i - 1].used ? LEAD[clauses[i - 1].lead] : null; let by = b.by; if (b.lead) by = b.lead;
    if ((by === 'comma' || by === 'and') && led) { by = by === 'and' ? 'and' : led; if (b.by === 'comma') clauses[i - 1].used = true; else { b.lead = clauses[i - 1].lead; } }
    if (by === 'stop' || by === null) by = 'and'; if (by === 'comma') by = 'and';
    const a = clauses.slice(0, i).findLast(c => c.claims.some(isEvent)) || clauses[i - 1], ea = a.claims.filter(isEvent), eb = b.claims.filter(isEvent), sb = b.claims.filter(isState), sa = clauses[i - 1].claims.filter(isState);
    for (const x of ea) for (const y of eb) {
      if (by === 'while') tail.push({ kind: 'together', a: x.id, b: y.id, text: `${x.text} while ${y.text}` });
      else if (by === 'after') tail.push({ kind: 'order', a: y.id, b: x.id, text: `${y.text} before ${x.text}` });
      else tail.push({ kind: 'order', a: x.id, b: y.id, ...(by === 'and' ? { loose: true } : {}), text: `${x.text}, then ${y.text}` });
    }
    if (by === 'and') { const w = clauses[i - 1].claims.find(c => c.when && isState(c))?.when; if (w && !eb.length) for (const s of sb) s.when = w; continue; }
    const tie = (list, how, to) => { for (const s of list) { s.when = { how, of: to.id }; s.text += ` ${how === 'during' ? 'while' : how} ${to.text}`; } };
    if (ea.length && !eb.length) tie(sb, { then: 'after', before: 'after', after: 'before', while: 'during' }[by], ea.at(-1));
    else if (eb.length && !a.claims.some(isEvent)) tie(sa, { then: 'before', before: 'before', after: 'after', while: 'during' }[by], eb[0]);
    else if (!ea.length && !eb.length && by !== 'while') for (const s of [...sa, ...sb]) s.unsure ??= `"${by}" between two things that last is not judged here`;
    if (ea.length && eb.length && sa.length && clauses[i - 1] !== a && by !== 'while') for (const s of sa) s.unsure ??= `when this has to hold ("${by}") is not judged here`;
    // What a colour or a place is "then" or "before" is a change, and that is not looked for.
    if (by !== 'while') for (const c of b.claims) if (!isEvent(c) && !isState(c)) c.unsure ??= `"${by}" makes this a change, which is not judged here`;
  }
  part = -1; not = false; odd = null; for (const c of tail) add(c);
  for (const c of claims) if (open.has(c.part) && !c.unsure) c.unsure = `"${open.get(c.part)[0]}" changes what this part of the sentence means in a way that is not judged here`;
  if (open.size && !claims.length) for (const w of [...open.values()].flat()) unjudged(w);
  // Who else of the cast may be there is known when all are named.
  for (const c of claims) if (c.kind === 'alone') { c.but = c.whose?.length ? c.whose : [...seen]; delete c.whose; }
  return { sentence: String(sentence), claims, notJudged: [...new Set(notJudged)], ...(missing.length ? { notInCast: missing } : {}) };
}

// What a request takes for granted about everything it names, whether it says so or not.
export function expected(cast, claims) {
  const out = [], has = (kind, who) => claims.some(c => c.kind === kind && c.who === who);
  const says = (who, f) => claims.some(c => c.who === who && !c.negate && f(c));
  // Behind a car one is covered, a close-up cuts, and what flies is not on the ground. What should not be there needs nothing.
  const unwanted = (kind, who) => claims.some(c => c.kind === 'present' && c.who === who && c.negate) || (kind === 'uncovered' && says(who, c => c.kind === 'relation' && ['behind', 'under', 'in'].includes(c.rel))) || (kind === 'whole' && says(who, c => (c.kind === 'where' && c.at === 'close') || c.sense === 'out')) || (kind === 'grounded' && (says(who, c => ['flies', 'falls'].includes(c.does)) || claims.some(c => c.does === 'holds' && c.with === who && !c.negate)));
  const named = Object.keys(cast).filter(k => claims.some(c => c.who === k || c.with === k || c.whoAll?.includes(k) || c.all?.includes(k)));
  for (const who of named) for (const kind of ['uncovered', 'whole', 'sharp', 'lit', 'grounded', 'solid']) if (!has(kind, who) && !unwanted(kind, who) && !(cast[who].kind === 'effect' && kind !== 'uncovered')) out.push({ kind, who, assumed: true, text: `${who} ${{ uncovered: 'is not covered', whole: 'is not cut off', sharp: 'is sharp', lit: 'is lit well enough to see', grounded: 'neither floats nor sinks in', solid: 'does not stick in anything else' }[kind]}` });
  for (const kind of ['steady', 'clean']) if (!has(kind, null)) out.push({ kind, who: null, assumed: true, text: kind === 'steady' ? 'nothing flickers' : 'the game\'s own interface is not in the picture' });
  return out;
}
