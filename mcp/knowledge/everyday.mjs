// What a request in everyday words says, as a handful of ideas: "could u hop in that lambo pls" and "enter the car" both come
// down to [enter, vehicle]. api_search.mjs reads the phrases of asks.mjs, the tags of the reference and the request itself
// the same way, and compares the ideas instead of the words. Nothing here names a call.
//
//   stepsOf(text)  the parts of a request that ask for something of their own, in the order they are said
//   ideas(text)    Map(idea -> how much of the request it is, 0 to 1), with .type, .question, .fresh (what it asks to be made)
import { english } from './languages.mjs';

// Forms that no ending gives away: what is said on the left, the word it is a form of on the right.
const IRREGULAR = new Map(('drove drive driven drive ran run shot shoot threw throw thrown throw broke break broken break fell fall fallen fall flew fly flown fly sat sit stood stand lay lie lying lie ' +
  'held hold hid hide hidden hide told tell heard hear took take taken take gave give went go gone go came come brought bring caught catch fought fight stole steal stolen steal wore wear worn wear ' +
  'woke wake sank sink sunk sink swam swim dead die dying die burnt burn lit light spun spin swung swing tore tear torn tear blew blow blown blow threw throw built build men man women woman children child').split(' ').reduce((l, w, i, a) => (i % 2 ? l : [...l, [w, a[i + 1]]]), []));
// "Quieter" and "the darkest" ask for quiet and dark. Only from this list: "water" and "corner" compare nothing.
IRREGULAR.set('priciest', 'pricey').set('pricier', 'pricey');
for (const a of ('quiet loud bright dark fast quick slow big small tall short heavy light strong weak warm cold hot wet dry clean dirty near close wide narrow long high low soft hard smooth rough deep old young new thick thin ' +
  'large tiny fat slim sharp calm angry happy sad nice cheap rich poor busy empty crazy funny scary wild cool safe').split(' ')) {
  const base = /[^aeiou][aeiou][bdgnt]$/.test(a) ? a + a.at(-1) : /[^aeiou]y$/.test(a) ? a.slice(0, -1) + 'i' : a.replace(/e$/, '');
  for (const end of ['er', 'est']) IRREGULAR.set(base + end, a);
}
// Without its last letter each of these would be another word: plan, part, store, count.
const KEPT = new Map(['plane', 'party', 'story', 'county', 'scary', 'building', 'shopping', 'armed'].flatMap(w => [[w, w], [w + 's', w], [w.replace(/y$/, 'ies'), w]]));
export const stem = w => {
  if (KEPT.has(w)) return KEPT.get(w);
  w = IRREGULAR.get(w) || w;
  if (w.length > 4 && /ies$/.test(w)) w = w.slice(0, -3) + 'y';   // allies, parties, bodies
  if (w.length > 5 && /ing$/.test(w)) w = w.slice(0, -3).replace(/([bdfgmnprt])\1$/, '$1');
  else if (w.length > 4 && /ed$/.test(w)) w = w.slice(0, -2).replace(/([bdfgmnprt])\1$/, '$1');
  else if (w.length > 3 && /[^su]s$/.test(w)) w = w.slice(0, -1).replace(/(ch|sh|x|ss)e$/, '$1');
  return w.length > 4 ? w.replace(/[ey]$/, '') : w;
};

// How people write when they are in a hurry.
const HASTY = new Map(Object.entries({ pls: '', plz: '', please: '', thx: '', thanks: '', gimme: 'give me', lemme: 'let me', wanna: 'want to', gonna: 'going to', gotta: 'have to', u: 'you', ur: 'your', r: 'are', tp: 'teleport',
  pic: 'picture', pics: 'pictures', vid: 'video', vids: 'videos', sec: 'seconds', secs: 'seconds', mins: 'minutes', im: 'i am', ive: 'i have', id: 'id', dont: 'do not', doesnt: 'does not', didnt: 'did not', wont: 'will not', cant: 'can not',
  isnt: 'is not', arent: 'are not', shouldnt: 'should not', whats: 'what is', wheres: 'where is', whos: 'who is', hows: 'how is', thats: 'that is', theres: 'there is', hes: 'he is', shes: 'she is', theyre: 'they are', lets: 'let us',
  cuz: 'because', bc: 'because', ppl: 'people', msg: 'message', txt: 'text', w: 'with', rn: 'right now', bg: 'background', fps: 'frame rate', plate: 'plate' }));
const OBJ = '((?:(?:the|a|an|this|that|those|these|my|his|her|their|all|its|your|every|some|of|two|both|it|him|them|me|us|everyone|everybody|\\w+ing|\\w+) ){1,3}?)';
const re = s => new RegExp(s, 'g');
// Expressions whose words say nothing one by one, or are read as something else: read as the words on the right. In this order.
const SAID = [
  [/\b(?:ocean|shore|bay|beach|sunset) (?=(?:drive|avenue|boulevard|road)\b)/g, 'street '],
  [/\b(?:make |have |let )?(?:it |a |an |the )?(?:start(?:s|ed)? |starts? to )?(rain|snow|hail|storm|thunderstorm|fog)(?:ing)? (?:roll(?:s|ing)? in|starts?|begins?|comes? in)\b/g, '$1 weather'], [/\bstart(?:s|ing)? (?:to )?(rain|snow|hail|storm)(?:ing)?\b/g, '$1 weather'],
  [/\b(?:lower|slam) (?=(?:(?:this|the|my|that|a) )?(?:car|truck|van|suv|pickup|lowrider)\b|it\b.*\b(?:rims?|tyres?|tires?|windows|paint|plate|exhaust|wheels)\b)/g, 'fit suspension '], [/\b(?:lift|raise|jack up) (?:(?:this|the|my|that) )?(?:truck|suv|pickup|suspension)\b(?!.*\b(?:air|sky|crane|metres|meters|rope)\b)/g, 'fit suspension car'],
  // what is asked about, by the way it is asked: what the game has, what the world of the game says of somebody
  [/\b(?:does|do) the game (?:have|know|contain) (?:any |an? )?|^(?:is|are) there (?:any |an? )?(?=.* in (?:the|this) game\b)/g, 'whatq list '], [/^(?:tell me (?:more |something )?about|who (?:is|was) (?=(?:the|mr|mrs)\b(?! (?:guy|man|woman|person|girl|boy|one)\b))|what do you know about)/g, 'whatq wiki '],
  [/\bbut (?:please )?(?:(?:do|does|should) )?(?:not|without|never)\b.*$/g, ''],
  [/\b(?:what|which) (?:is the )?(?:button|key|control)s?\b|\b(?:button|key|control) (?:for|to|that|is)\b/g, 'whatq whichkey'], [/\btoo (?:many|much) (cars|traffic|vehicles|people|peds|pedestrians|npcs)\b/g, 'population not'],
  [/\b(?:can|could) (?:i|we|you) (?:spawn|make|have|create) (?:\d+|more|so many|that many)\b|\bhow many \w+ (?:can|could|fit|at once)\b/g, 'whatq limit count'], [/\b(?:do|does) (?:i|we|he|she|they|jason|lucia|it|the \w+) (?:still |even )?(?:have|own|carry|got)\b/g, 'whatq possess'],
  [/\b(?:muscle|sports?|race|racing|police|cop|super|hyper|luxury|classic|family|electric|convertible|old|vintage|fire) (?=(?:cars?|bikes?|trucks?)\b)/g, (m, i, whole) => (/^(?:police|cop|fire)/.test(m) ? m : '')], [/\bpark(?:s|ed|ing)? (?=(?:the|my|your|his|her|it|that|this|a) (?:car|truck|van|bike|taxi|bus)\b|it\b)/g, 'drive stop '],
  // what the shape of a sentence says: a list is asked for, somebody is near, a thing is made from others
  [/^(?:and )?(?:what|which) (?=(?:\w+ )?\w+s (?:are|do|can|have|has|fit|is|were|could|should|does|exist|will)\b)/g, 'whatq list '], [/\b(?:is|are) (?:there )?(?:anyone|anybody|someone|somebody)(?: \w+ing)?\b/g, 'whatq nearby person'],
  [/\bis (?:he|she|it|that \w+|the \w+) (?:still )?(?:dead|alive|dying)\b/g, 'whatq person health'], [/\bi am (?:broke|poor|out of money)\b|\b(?:be|become|make me) rich\b/g, 'money'], [/\b(?:one|two|three|four|five|\d+)[- ](?:story|storey|stories)\b/g, 'tall'],
  [/\b(?:make|build|create)\b(?! (?:an? )?(?:\w+ )?(?:photo|picture|video|clip|gif|film|screenshot|selfie|copy|song)s?\b)(.{1,40}?)\b(?:out of|from|made of|made from)\b/g, (m, x) => 'build' + x + 'with'], [/\b(?:no ?one|nobody)\b/g, 'not person'], [/\bevery (?:\d+|few|two|three|five|ten|single)? ?(?:seconds?|minutes?|frame|tick|moment)\b|\bover and over\b/g, 'loop'],
  [/\b(?:closer|nearer)\b/g, 'near'], [/\bthe (?:end|edge|middle|start|side|corner|front) of\b/g, 'the'],
  [/\bwhat (?:year|brand|make|model|type) (?:is|are)\b|\bhow old (?:is|are)\b/g, 'whatq info'], [/\btoo loud\b/g, 'off sound'], [/\b(?:loop|repeat) (?=(?:this |the |a |that |my )?(?:song|music|track|sound|tune|animation|anim|dance|video)\b)/g, 'play '],
  [re(`\\b(?:hang|hangs) ${OBJ}(?=(?:from|under|below)\\b)`), 'rope hang $1'], [/\b(my|his|her|their|your) face\b(?! (?:to|the|towards?|away)\b)/g, '$1 facial'], [/\bshould be\b/g, 'make'], [/\b(?:without (?:a |the )?|no )roof\b|\broof down\b|\bopen top\b/g, 'convertible'], [/\bto where (?:i|we|he|she|it|they) \w+(?: \w+)?$/g, 'to place'], [/\bbeam me\b|\bbring (?:me|us)\b(?! (?:the|a|an|my|some|his|her)\b)/g, 'teleport me'], [/\bbreak(?:s|ing)? in(?:to)?\b/g, 'open unlock door into'],
  [/\b(?:spin|spins|spinning|slide|slides|sliding) out\b/g, 'handling grip'], [/^(?:please )?back(?:ed|s)? (?:it |this |everything )?up\b(?= (?:before|now|first|my|the game|everything|this|all))/g, 'save'], [/\bsee(?:s|ing)? through (?=(?:the|his|her|my|a|their) (?:\w+ )?(?:eyes?|scope|window|lens|glasses)\b)/g, 'camera firstperson '],
  [/\bcamera (?:on|onto|to) (?=(?:the|my|his|her|a) )/g, 'attach camera on '], [/\blook(?:s|ing)? at (?:his|her|the|their|your) (?:watch|phone|map|clock)\b/g, 'animation do-act'], [/\bthe positions? of (?=(?:the|these|those|both|two|my)\b)/g, 'the '],
  [/\bturn(?:s|ed|ing)? (?:his|her|their|your|my) backs?\b/g, 'face turn'], [re(`\\b(?:sit|sits|put|puts|place|push|shove|shoves|throw|throws|load|get|gets|help|bring) ${OBJ}(?:in|into|inside) (?=(?:the|a|an|my|his|her|their|our|your|that|this) (?:\\w+ )?(?:car|van|truck|taxi|bus|vehicle|boat|plane|helicopter|cab|bike)\\b)`), 'enter $1'],
  [/\b(?:look )?(?:like|brand|as good as|good as) new\b/g, 'repair'], [/\bwhere (?:can|could|do) (?:i|we|you) (?:buy|get|find)\b/g, 'whatq find where shop'], [/^who (?:voices|voiced|plays|played|made|wrote|developed|created) /g, 'whatq wiki '],
  [/\b(?:two|three|four|six|eight|ten|\d+)[- ]wheel(?:ed|er)?\b/g, 'big'], [/\bdown to (?:his|her|their|my|the)\b/g, 'wear'], [/\bstuck (?:in|under|inside|between|behind)\b/g, 'teleport stuck'],
  [/\b(?:half|quarter|\w+ minutes?) (?:past|to) (?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\d+)\b|\b\d{1,2}:\d\d\b|\b\d{1,2} ?(?:am|pm)\b/g, 'clock'], [/\bhow many (?:miles|kilomet(?:er|re)s|km) (?:per|an) hour\b/g, 'whatq speed'],
  [re(`\\btake(?:s)? ${OBJ}off\\b(?! (?:at|from|to|the ground)\\b)`), 'remove $1'], [/\b(?:health|progress|loading|life) ?bar\b/g, 'hud display'], [/\bturn (?:myself|yourself|himself|herself) in\b/g, 'surrender police'],
  [/\bfrom the (?:sky|air)\b/g, 'camera above'], [/^(?:on|at|after|for|with) (?:every|each) (?!\d)/g, 'whenever '], [/^(?:do|play|repeat) (?:it|this|that) (?:\w+) times\b/g, 'loop'], [/\barms (?:up|in the air|high)\b/g, 'surrender'],
  [/\b(he|she|him|her|them|they|eyes) blinks?\b/g, '$1 wink'], [/\bin mid ?air\b/g, 'freeze'], [/\b(?:which|what) (?:way|direction) (?:does|do|is|are) (.{1,30}?) (?:look|looking|face|facing|point|pointing|pointed)\b/g, 'whatq direction $1'],
  [/\b(him|her|them|he|she|they|everyone|everybody) looks? (?!(?:at|up|down|for|like|around|left|right|over|through|away|into|to|back|out|behind|out|good|as|it|if|and|there|here|where)\b)(?=\w)/g, '$1 '],
  [/\b(?:hold|stand|sit|keep|stay|stays|stands) (?:\w+ )?still\b/g, 'motionless'], [/\bstay(?:s|ing)? (?:behind|with|close to|near|next to) (?=(?:me|him|her|us|them|the)\b)/g, 'follow '], [/\bjumping jacks?\b|\bjump(?:ing)? rope\b/g, 'exercise animation'],
  [/\b(?:broad|wide|big|strong|thick|slim|long|fat|thin|muscular|small)(?:g?er|ner|ter)? (?:shoulders?|arms?|legs?|chest|hips|thighs?|belly|butt|waist)\b/g, 'physique'], [/^(?!(?:if|when|whenever|once|every|as soon)\b)(.+?),? (?:please )?(?:fix|repair) (?:it|that|this)$/g, 'repair $1'],
  [/\b(?:front |back |rear |left |right |passenger |driver )?doors? of (?=(?:the|my|a|his|her|that|this) (?:\w+ )?(?:car|van|truck|taxi|bus|jeep|vehicle|limo)\b)/g, 'car door '], [re(`\\b(?:rip|rips|tear|tears|cut|saw|break) (?:off\\b|${OBJ}off\\b)`), 'remove $1'],
  [/\b(the|a|this|that|gun|clothing|clothes|liquor|toy|grocery|convenience) stores?\b/g, '$1 shop'], [/\bput(?:s|ting)? on (?=(?:a|an|my|his|her|their|some|the) (?!(?:\w+ )?(?:music|song|radio|lights?|tv|siren|show|display|headlights?|flashers?|engine|brakes?|lamp|playlist|track|roof|table|map|wall|floor|ground)\b))/g, 'wear '],
  [/\bcall (?:it|him|her|them) (?!back|off|up|here|over|now|a |an |to |on |in |for )(?=\w+$)/g, 'name '], [/\b(?:freeze|stop|hold) (?:the )?time\b/g, 'hold clock'], [/\btakes? the wheel\b/g, 'enter driver seat'],
  [/^(.+?) with (?:a|the|my) (?:\w+ )?camera\b/g, 'camera $1'], [/\bwho owns\b/g, 'whatq info owner of'],
  [/\b(?:hop|hops|jump|jumps|get|gets|climb|climbs|step|steps|sit|sits) (?:back )?on(?:to)?(?= (?:the|that|this|my|his|her|a|an) (?:\w+ )?(?:bikes?|motorbikes?|motorcycles?|jetskis?|jet ski|boat|bus|horse|scooter|bicycle|quad|atv|train|moped|chopper|harley)\b)/g, 'enter'],
  [/\b(?:out|away) of (?:my|the) (?:sight|way|face|view)\b/g, 'delete'], [/\b(?:get|let us get) out of here\b/g, 'flee teleport'], [/\b(?:let me|i) (?:control|be|become|play as|play)(?= (?:jason|lucia)\b)/g, 'switch character'], [/\bthrow(?:s)? away\b/g, 'delete'],
  [/\b(?:pull|pulls|drive|drives|roll|rolls) up\b/g, 'drive stop'], [/\bstory ?line\b/g, 'video scene'], [/\b(?:walk|walks|go|goes|move|moves|step|steps) away\b/g, 'walk away'], [/\bbig text\b/g, 'text screen'], [/\b(a|an|the|this|that|one|another|old|young|female) (?:cop|policeman|policewoman|police officer|officer|sheriff)\b(?! (?:car|suv|bike|helicopter|station|uniform))/g, '$1 copperson'], [/\bon top of\b/g, 'ontop'], [/\b(?:kick|throw|get|send|chase|drive) (everyone|everybody|them all|all of them|people|the people|the guests|them) out(?: of)?\b/g, 'delete $1'], [/^(?:which|what|find (?:a|the)) native .*$/g, 'whatq native find'],
  [/\blet me drive\b/g, 'enter'], [/\b(?:double|triple|halve|half|change|increase|reduce) the size of\b/g, 'resize'], [/\bguard (?=(?:the|this|my|that|his|her|our) )/g, 'patrol '], [/\barm[- ]?wrestl(?:e|es|ing)\b/g, 'wrestle together'],
  [re(`\\bblow(?:s)? ${OBJ}(?:to pieces|to bits|sky high|apart)\\b`), 'explode $1'], [/\b(?:drop|set|place|put|add) a (?:pin|waypoint|marker|blip)\b/g, 'mark map marker'], [/^who (?:calls|uses)\b/g, 'whatq callers of'],
  [/\b(?:gas|petrol|service|filling) stations?\b/g, 'gasstation'], [/\b(police|fire|train|bus|subway|metro) station\b/g, 'airport'],
  [/\bhides? (?:in|under|inside|among|between)\b/g, 'cover behind'], [/\bthrow(?:s)? (?:a |some )?punch(?:es)?\b/g, 'punch attack'], [/\blight (?:up )?(?=(?:a|an|the|some|two|three|ten|my|his|her) (?:\w+ )?(?:candles?|fires?|torch(?:es)?|campfire|bonfire|cigarettes?|cigars?|match|stove|grill|fuse)\b)/g, 'burn '],
  [/\bget (everyone|everybody|them|them all|people) (?:inside|in|outside|out)$/g, 'walk $1 inside'], [/\bkeep(?:s|ing)? (?:a |your |his |some )?distance\b/g, 'follow distance'],
  [/\b(?:kill|cut) (?:the |that )?(?=(?:music|sound|noise|engine|lights?|radio|siren|alarm)\b)/g, 'off '], [/\b(?:rear|front|back|left|right|passenger) doors\b/g, 'car doors'], [/^(?:please )?pin (?=(?:a|the|my|this|that|his|her) )/g, 'attach '], [/\brun(?:s|ning)? for (?:their|his|her|your|my) (?:life|lives)\b/g, 'flee'],
  // who asks, and how politely, is not what is asked for
  [/\b(?:can|could|would|will) (?:you|u|we|i)(?: please)?(?: just)? /g, ' '], [/\bhow (?:do|can|could|would|should) (?:i|we|you) (?:get|have) (?=\w+ing |\w+ to )/g, 'make '], [/\bhow (?:do|can|could|would|should) (?:i|we|you)\b/g, ' '],
  [/\bi (?:want|need|would like|d like) (?:you )?to\b/g, ' '], [/\b(?:is it possible|would it be possible|am i able|is there a way) (?:to|for \w+ to)\b/g, ' '], [/\bfor me$/g, ' '],
  [/\b(?:right now|all the time|for a (?:moment|while|bit)|from now on|at once|again)\b/g, ' '],
  // phrasal verbs, with what they are done to in between
  [re(`\\b(?:blow|blew|blows|blowing) (?:up\\b|${OBJ}up\\b)`), 'explode $1'], [re(`\\b(?:put|puts) (?:out\\b(?! of)|${OBJ}out\\b(?! of))`), 'extinguish $1'],
  [re(`\\b(?:knock|knocks|knocked) (?:out\\b|${OBJ}(?:out|unconscious)\\b)`), 'unconscious $1'], [/\b(?:pass|passes|passed|black|blacks) out\b|\bout cold\b/g, 'unconscious'],
  [re(`\\b(?:pick|picks|lift|lifts) (?:up\\b|${OBJ}up\\b)`), 'carry $1'], [re(`\\bset (?:fire to|${OBJ}on fire)\\b`), 'burn $1'], [/\bon fire\b|\bin flames\b/g, 'burn fire'],
  [re(`\\bset off ${OBJ}(?=alarm)`), 'on $1'],
  [re(`\\b(?:turn|turns|switch|switches|shut|shuts) (?:off\\b|${OBJ}(?:off|up)\\b)`), 'off $1'], [re(`\\b(?:turn|turns|switch|switches|put) (?:on\\b(?! (?:a|an|my|his|her|some|the) (?:\\w+ )?(?:hat|suit|jacket|shirt|dress|mask|glasses|clothes|shoes|costume|uniform))|${OBJ}on$)`), 'on $1'],
  [/\b(?:get|gets|getting|hop|hops|jump|jumps|climb|climbs|step|steps|sit|sits) (?:back )?(?:in|into|inside|on board)(?= (?:the|that|this|my|his|her|a|an|it|front|back|passenger|driver)\b| ?$)(?! (?:the |that |this |a )?(?:building|house|shop|store|room|bank|club|bar|vault|water|sea|pool|place|bench|chair|sofa|sun))/g, 'enter'],
  [/\b(?:put|puts|place|seat) (me|him|her|them|us) (?:behind the wheel|in (?:the |a |that |my |his )?(?:driver|passenger|front|back|rear)?s? ?seat)\b/g, 'enter $1 seat'], [/\b(?:behind|at) the wheel\b/g, 'enter driver seat'],
  [/\b(?:get|gets|getting|step|steps|climb|climbs|jump|jumps|hop|hops|come|comes) (?:out|off)\b(?: of)?/g, 'exit'], [re(`\\b(?:get|gets|pull|pulls|drag|throw|throws|kick|kicks|take|shove) ${OBJ}out of (?=(?:the |a |that |this |my |his |her |their )?(?:\\w+ )?(?:car|van|truck|taxi|bus|vehicle|boat|plane|helicopter|cab|bike|seat)\\b)`), 'exit $1'], [/\bget (?:me|him|her|them) out of\b/g, 'exit'],
  [/\b(?:put|puts) (?:it |them |everything |all |things |that )?(?:it |all )?back\b|\bback (?:to )?(?:how|the way|like) (?:it|things|everything) (?:was|were)\b|\b(?:take|roll) (?:it |that )?back\b|\bback to normal\b/g, 'restore'],
  [/\bget(?:ting)? rid of\b|\btake away\b|\bmake (?:it|him|her|them|this|that) (?:go away|disappear|vanish)\b/g, 'delete'], [/\b(?:run|runs|running|ran) (?:away|off)\b/g, 'flee'],
  [/\b(?:hang|hangs|hanging|stand|stands|mill|walk|walks|sit|sits) (?:around|about)\b(?! (?:me|him|her|the|my|a)\b)/g, 'wander'], [re(`\\b(?:hang|hangs) ${OBJ}(?=\\bon\\b)`), 'hang $1'],
  [/\bhands? (?:up|in the air)\b|\bon (?:your|his|her|their|the) knees\b|\bkneels?\b|\bgives? up\b|\bstick(?:s)? up\b/g, 'surrender'], [/\bhands behind (?:the |his |her |their |your )?back\b/g, 'handcuff'],
  [/\b(?:fall|falls|fell|falling) (?:over|down|to the ground|on the floor|off)\b|\b(?:trip|trips) (?:over|and fall)?\b|\bgo(?:es)? limp\b|\bto the (?:ground|floor)$/g, 'collapse'], [/\b(?:fall|falls) (?:in|into) (?=love)/g, ''], [/\b(?:fall|falls) asleep\b/g, 'sleep'],
  [/\bduck(?:s|ing)? (?:down|behind)\b|\bbend(?:s)? down\b|\bstay low\b/g, 'crouch'], [/\btake(?:s)? cover\b|\b(?:get|hide|hides|run|runs|crouch|crouches) behind\b/g, 'cover behind'],
  [/\b(?:shake|shakes|shaking) hands\b|\bhigh fives?\b|\bfist bumps?\b/g, 'handshake together'], [/\beach other\b|\bone another\b|\btogether\b/g, 'together'], [/\bout loud\b/g, 'say'],
  [/\b(?:hit|step on|floor) (?:the gas|it)\b|\bfull throttle\b|\bfull speed\b/g, 'accelerate pedal'], [/\b(?:slam|hit) (?:on )?the brakes?\b/g, 'brake pedal'],
  [/\blook(?:s|ing)? (?:like|as)\b/g, 'resemble'], [/\blook(?:s|ing)? (?:at|towards?)\b/g, 'face'], [/\blook(?:s|ing)? (?:for)\b/g, 'find'], [/\bturn(?:s|ed)? (?:around|round|to face|towards?)\b/g, 'face turn'], [re(`\\bturn(?:s|ed)? (?:into\\b|${OBJ}into\\b)`), 'become $1'],
  // where, how far, how much, how many
  [/\b(?:where|which|what|in what)\b(?: \w+){0,6} (?:am i|are we|did i end up|i am)\b(?! (?:wear|carry|hold|look|do|driv|see|sit|play|on\b(?! the)))/g, 'where'],
  [/\bhow far\b/g, 'whatq distance'], [/\bhow (?:fast|quick)\b/g, 'whatq speed'], [/\bhow (?:tall|big|large|wide|long|deep|heavy) (?:is|are|was)\b|\b(?:what|the) size of\b/g, 'whatq dimension'], [/\bhow high\b/g, 'whatq height'],
  [/\bhow much (?:is|does|do|for|would)\b|\bafford\b|\bworth\b/g, 'whatq price'], [/\bhow (?:many|much)\b/g, 'whatq count'], [/\bhow long\b/g, 'whatq duration'], [/\bwhat (?:time|hour)\b/g, 'whatq clock'],
  [/\b(?:is|are) (?:there )?(?:any|a|an) \w+ (?:near|around|close)/g, m => 'whatq nearby ' + m.split(' ').at(-2)],
  [/\b(?:close|near) ?by\b|\baround (?:here|me|us)\b|\bnear (?:me|here|us)\b|\bin the area\b/g, 'nearby'], [/\b(?:the |a )?(?:closest|nearest)\b/g, 'nearest'], [/\bright here\b/g, 'here'],
  [/\bwhat (?:is|are) (.{1,30}?) (?:doing|up to)\b/g, 'whatq doing $1'], [/\bmade (?:out )?of\b/g, 'material'], [/\bupside down\b|\bflipped over\b|\bon (?:its|the|his|her|their) (?:side|back|roof)\b|\bback over\b|\broll(?:ed)? over\b/g, 'flip'],
  [/\b(?:shops?|stores?|bars?|clubs?|restaurants?|banks?|gyms?|diners?|market|pharmacy) (?:is |are |still |now )*(?:open|closed|shut)\b(?! the)/g, 'venue hours'], [/\bopening (?:hours|times?)\b/g, 'venue hours'],
  // things of the screen, the police, the clock
  [/\b(?:take|snap|grab|shoot|get) (?:a |some |an? \w+ )?(?:pictures?|photos?|shots?|screenshots?|selfies?|snapshots?)\b/g, 'photograph'], [/\b(?:make|do) (?:a |an? \w+ )?(?:pictures?|photos?|screenshots?|selfies?)\b/g, 'photograph'], [/\bshow me (?=(?:the|my|his|her|their|this|that) (?!.*\b(?:map|list|price|level|names?|options|way|route|code|script|calls?|controls?|status|number)\b))/g, 'photograph '], [/\bshow me (?:what )?(?:you see|it looks?|how it looks?|what it looks?)\b/g, 'photograph'],
  [/\bslow(?:ed)? ?(?:mo|motion|down)\b|\bbullet ?time\b/g, 'slowmotion'], [/\b(?:speed|speeds) (.{1,20}?)up\b|\bfast forward\b/g, 'faster $1'],
  [/\bpush ?ups?\b|\bsit ?ups?\b/g, 'exercise animation'], [/\btime ?lapse\b/g, 'video time'], [/\btop ?down\b|\bbird ?s? ?eye(?: view)?\b|\bfrom above\b/g, 'camera above'], [/\bout of ammo\b/g, 'ammo not refill'],
  [/\bgod ?mode\b|\b(?:can|could|do|does|will) not (?:die|be (?:hurt|killed)|take (?:any )?damage)\b|\b(?:want|take|no) (?:to )?(?:take )?damage\b(?! of)|\bnever die\b/g, 'invincible'],
  [/\bwanted (?:level|stars?)\b|\b(?:one|two|three|four|five|six|\d) stars?\b|\bstars?\b(?= wanted)/g, 'wanted'], [/\b(?:leave|leaves|let) (me|us) alone\b|\blook(?:s)? (?:away|the other way)\b|\bnot react\b|\bturn a blind eye\b/g, 'ignore $1'],
  [/\b(?:first|1st) ?person\b/g, 'firstperson'], [/\b(?:third|3rd) ?person\b/g, 'thirdperson'], [/\bclose ?ups?\b/g, 'closeup'], [/\btext messages?\b|\bsms\b/g, 'phone message'], [/\b(?:number|licen[cs]e|registration) plates?\b/g, 'plate'],
  [/\bblack and white\b/g, 'filter'], [/\btop speed\b/g, 'speed maximum'], [/\bfull health\b/g, 'heal'], [/\bbod(?:y|ies)\b(?= (?:shape|type|slider))/g, 'physique'], [/\bdead bod(?:y|ies)\b/g, 'corpse'],
  [/\b(?:as soon as|whenever|every time|each time|the moment)\b|^(?:if|when|once) (?!is\b|does\b|did\b|was\b|will\b|are\b|do\b)|\btell me (?:when|if)\b|(?<!^)\bwhen (?=(?:he|she|it|i|they|the|a|an|someone|somebody|my|this|that)\b)|\b(?:let me know|notify me|alert me|warn me)(?: (?:when|if|as soon as))?\b/g, 'whenever '],
  [/\b(?:in|at) the same time\b/g, 'together'], [/\bone after (?:the other|another)\b/g, 'sequence'], [/\bmini ?map\b/g, 'map'], [/\bup and down\b|\bback and forth\b/g, 'patrol'],
  [/\b(?:stop|no more|fewer|less|without|no) (?:spawning )?(?:(?:any|new) )?(?:cars|traffic|vehicles|people|peds|pedestrians|npcs)\b(?! (?:from|chas|shoot|attack|follow))/g, 'population not'],
];

// Words that carry nothing by themselves. The verbs among them say only that something is wanted.
const EMPTY = new Set(('a an the this that these those it its is are was were be been being am i im me my mine myself we us our you your yours he his she they their theirs who whom whose what which when where why how ' +
  'do does did done doing have has had having can could will would shall should may might must to of in on at by for from with into onto as and or but if then than so too very just only also there here because while though ' +
  'want wants need needs let lets like make makes making made get gets getting got give gives put puts set sets go goes going some any all every each one thing things something anything somebody someone ' +
  'gta game now right up out over down away along apart instead else soon together about some more way really bit little lot kind sort whole entire meter meters metre metres foot feet inch km kilometer kilometers kilometre second seconds minute minutes hour hours percent degree degrees times hey ok okay well yeah maybe actually even still ever yet much many well new own really guy s t re ve ll d m').split(' '));
for (const w of ['guy', 'game', 'more']) EMPTY.delete(w);
const PLACE_WORD = /^(?:on|onto|in|into|inside|at|above|over|under|below|behind|near|through|across|along|beside|next|between|against|outside|before|after|during|from|around)$/;

// Ideas: the name of each and the words people use for it. A word may stand under several. A "+" gives what else the idea is.
const IDEAS = `
spawn: spawn create summon generate conjure appear materialize materialise cheat bring
delete: delete remove clear despawn destroy erase wipe disappear vanish trash
move: move shift nudge relocate reposition slide drag position
teleport: teleport warp travel visit
walk: walk run stroll jog sprint approach march step
follow: follow tail accompany companion
enter: enter board steal hijack jack
exit: exit leave outside
drive: drive race chauffeur ride autopilot cruise steer trip route
fly: fly hover land pilot circle airborne
stop: stop cancel quit end halt abort finish cease
hold: freeze frozen still stay stand wait motionless unmoving
push: push shove launch fling kick boost hurl catapult knock ram crash hit collide smash+break
throw: throw toss lob hurl chuck
carry: carry lift hoist haul rescue
attach: attach load glue strap mount stick fasten weld bolt
detach: detach unhook unhitch untie loosen release free
repair: repair fix mend broken wreck wrecked damage+hurt
paint: paint respray repaint colour color recolour recolor spray coat
colour: colour color red blue green yellow orange purple pink black white gold golden silver grey gray brown navy matte chrome turquoise beige metallic
wash: wash clean dirty dirt mud muddy filthy dusty rinse shiny
open: open unlatch ajar
close: close shut closed
lock: lock locked
unlock: unlock
build: build construct assemble contraption combine building+make structure
place: place position arrange align snap
kill: kill murder assassinate shoot+gunfire die
shoot: shoot fire+gunfire gunfire shot bullet sniper+shoot headshot
aim: aim point gunpoint
attack: attack fight punch beat brawl riot hostile enemy combat war kill
arrest: arrest bust handcuff
handcuff: handcuff cuff handcuffs restrain bound
surrender: surrender
cower: cower afraid terrified panic fear scared
crouch: crouch duck prone crawl sneak
cover: cover hide shelter hiding
climb: climb vault scale+climbing
jump: jump leap hop bounce
patrol: patrol pace guard+guarding sentry rounds round watchman
start: start begin launch+start
wander: wander stroll roam loiter
flee: flee escape panic
calm: calm relax relaxed peaceful
unconscious: unconscious faint knockout
wake: wake revive awake
collapse: collapse ragdoll stumble trip tumble slip
drunk: drunk tipsy wasted hammered
wet: wet soak drip sweat sweaty
wound: wound blood bloody bruise bleed injure injured limp
say: say speak talk tell shout yell whisper scream voice word sentence hello announce
voice: voice line speech recorded
dance: dance animation
animation: animation anim clip gesture emote perform pose+posture act
sit: sit bench+furniture stool+furniture seat chair+furniture lie sleep lean
wave: wave clap cheer nod applaud salute greet bow
smile: smile laugh wink frown grin kiss expression face+expression yawn cry
mood: mood angry happy sad bored scared look+appear emotion furious nervous nice love
handshake: handshake hug embrace kiss greet
posture: pose bend raise tilt bone arm leg elbow knee neck finger
wear: wear dress clothes clothing outfit costume suit jacket shirt trousers shoe hat cap uniform bikini glasses sunglasses mask dress coat tie hoodie pants jeans skirt swimsuit garment
hair: hair haircut hairstyle beard hairdo
physique: muscular muscle fat thin slim belly physique skinny buff curvy
heal: heal health medic patch bleed
invincible: invincible immortal unkillable indestructible
weapon: weapon gun rifle pistol shotgun sniper+weapon launcher grenade knife bat smg minigun uzi molotov revolver armed arm+arming+weapon
ammo: ammo ammunition bullet magazine round reload
recoil: recoil accuracy spread
money: money cash dollar million rich buck funds pay wallet balance account
police: police cop cops policeman officer sheriff swat fed law patrol+policecar
wanted: wanted star heat bounty
ignore: ignore blind unnoticed
dispatch: dispatch backup report 911
vehicle: vehicle car truck van bus taxi cab suv pickup limo motorcycle motorbike bike scooter bicycle tank ambulance jeep lambo lamborghini ferrari porsche bmw audi mercedes tesla mustang supercar convertible sedan ride lorry automobile auto
aircraft: plane helicopter jet chopper heli aircraft airplane airliner cargobob
boat: boat yacht ship jetski speedboat
trailer: trailer caravan
person: person ped npc man woman girl boy guy dude lady character pedestrian him her them he she people everyone everybody crowd audience gang civilian bystander bodyguard guard waiter waitress nurse doctor driver soldier hostage cashier bartender dancer worker fella bloke folks jason lucia cop policeman officer zombie clown
crowd: crowd gang group people audience mob army everybody everyone squad crew guest customer
animal: animal dog cat bird shark alligator crocodile horse cow pig deer rat wolf snake dolphin seagull pet puppy
bodyguard: bodyguard protect security defend
corpse: corpse
thing: object prop item box crate barrel cone table lamp sofa couch bottle container dumpster tree statue barrier fence plank cup furniture piano fridge tv
solid: collision solid
furniture: chair table sofa couch bench bed desk
make: make
building: building house shop bank store tower skyscraper villa mansion garage restaurant hotel warehouse apartment church barn shed
place name: beach airport harbour harbor marina downtown docks dock pier city hospital park island swamp stadium mall casino hills square bridge
door: door gate vault hatch
way in: entrance way+entry doorway inside
window: window windshield windscreen glass
light: light lamp headlight headlights flashlight beam bulb lighting
siren: siren alarm horn honk blinker indicator hazard blink+blinker
wheel: wheel rim rims hubcap alloy
tyre: tyre tire tyres tires puncture
part: spoiler bumper exhaust turbo part upgrade tune tuning mod kit customise customize hood+bonnet skirt
handling: handling grip drift slide+handling ice skid power horsepower acceleration suspension brake traction faster corner heavier slippery
speed: speed fast quick velocity
engine: engine motor
pedal: pedal throttle accelerate burnout rev reverse
trunk: trunk boot
bonnet: hood bonnet
seat: seat passenger driver
plate: plate
tint: tint tinted dark+darkness
radio: radio station dj
tow: tow tug trailer pull
rope: rope cable leash tie string chain cord tether
size: size big small giant huge tiny enormous scale resize shrink grow bigger smaller massive mini gigantic large enlarge half twice
invisible: invisible transparent hide+hidden visible ghost
material: material texture shader surface wood metal
picture: picture photo image poster logo painting banner billboard mural graffiti sign wallpaper canvas
photograph: photograph screenshot snapshot selfie photo+photograph picture+photograph shot+photograph
closeup: closeup zoom portrait
video: video film record movie clip+recording footage recording mp4 gif capture
camera: camera cam angle view lens drone cinematic
orbit: orbit circle around spin turntable
firstperson: firstperson pov
thirdperson: thirdperson
filter: filter contrast saturation grade sepia vintage tone brightness bright exposure vision
sound: sound audio noise loud volume mute silence quiet
music: music song mp3 tune+song track playlist
listen: hear listen audible
text: text write letter caption subtitle title word+text message+text
screen: screen hud display overlay
message: message notification popup toast hint
objective: objective instruction
counter: counter timer countdown score speedometer
ask: choose choice option prompt question pick select menu ask
button: button key press control keyboard hotkey pad
map: map radar waypoint blip marker pin mark gps minimap
clock: clock time night day noon midnight morning evening sunset sunrise dawn dusk afternoon hour daylight oclock
weather: weather rain storm thunder fog foggy sunny cloudy hurricane lightning mist drizzle hail sandstorm snow windy overcast tornado
pause: pause
resume: resume continue unpause
dialog: dialog dialogue+dialog popup window+dialog
slowmotion: slowmotion slow matrix
explode: explode explosion bomb detonate boom blast nuke
burn: burn fire flame ignite torch arson
extinguish: extinguish
effect: effect particle smoke spark steam firework confetti dust splash fog+smoke bubble glitter flame+effect
population: population traffic pedestrian density busy empty deserted crowded rush ghosttown street+population
mission: mission quest job heist chapter story+mission
skip: skip pass+skip
save: save autosave
remember: remember store keep saved+remember memorize
restore: restore undo revert reset original stock old+restore
script: script code decompiled
native: native function
event: happen event happened
possess: possess carry+carry
whichkey: whichkey button+button
best: best worst top favourite favorite
turn: tilt lean+sit angle+camera
explode: airstrike bombing
place name: lighthouse county+where
where: county spot+find location ping+map
picture: ad advert advertisement
walk: jog jogging wander+wander tiptoe hurry rush
map: ping
whenever: whenever trigger rule hotkey react
until: until
loop: repeat loop constantly every+repeat
count: count number total amount
limit: limit maximum max capacity
price: price cost cheap expensive value
distance: distance far
dimension: dimension measure tall wide long height+dimension
height: height altitude
where: where location position+location neighbourhood neighborhood area district coordinate
nearby: nearby near surround
nearest: nearest closest
find: find search locate look+search list
list: list all+list available exist
info: info information detail spec name model called+name
venue: bar club nightclub restaurant gym diner cafe shop store pub
hours: hours
ground: ground floor
roof: roof rooftop ceiling
street: street road highway avenue block lane
water: water sea ocean lake river pool swim
hand: hand finger holding hold+hand
body: body corpse
friend: friend friendly ally buddy team
enemy: enemy rival hate hostile
side: side team gang faction versus vs rival
compare: compare difference between+compare different change+compare
wiki: wiki lore who+wiki background history
check: check verify sure test confirm
drink: drink beer coffee wine whiskey
smoke: smoke cigarette cigar
phone: phone mobile
party: party concert festival rave
lie: lie sleep
update: update version patch build+version
sequence: sequence choreography schedule
fall: fall drop settle rest
drop: drop
ramp: ramp
person: brother sister mother father wife husband girlfriend boyfriend lover victim killer robber thief burglar criminal gangster thug dealer biker tourist jogger swimmer surfer lifeguard cook chef barman barmaid barkeeper bouncer dj+dj singer musician guitarist drummer band+crowd actor actress model+look clerk salesman shopkeeper seller vendor mechanic pilot+fly sailor captain fisherman farmer cowboy priest preacher teacher student kid+ child baby teenager granny grandma grandpa elder paramedic firefighter fireman agent detective spy ninja pirate wizard king queen boss worker builder homeless hobo beggar prisoner inmate sniper assassin stranger neighbour neighbor passerby passenger+seat fan clone+spawn twin double+spawn duplicate+spawn companion+bodyguard partner attacker enemy+enemy opponent friend+friend santa human individual figure+statue
crowd: soldiers troops soldier+person fans tourists dancers bikers gangsters guests visitors protesters party+party swarm bunch horde queue gathering
animal: puppy kitten goat sheep chicken duck goose pigeon parrot flamingo pelican eagle fish turtle iguana lizard gator croc python spider+spider monkey bear fox coyote panther boar hog raccoon rabbit whale manatee stingray crab frog insect butterfly+effect hound poodle bulldog
vehicle: lorry semi rig minivan hatchback coupe roadster hotrod muscle racecar hypercar bugatti maserati mclaren corvette camaro chevy ford dodge nissan toyota honda audi rolls bentley hummer buggy quad atv go-kart kart gokart moped scooter vespa harley chopper+aircraft tractor bulldozer forklift digger excavator crane firetruck hearse campervan camper rv wheels+wheel golfcart hovercraft train tram subway metro sub submarine
aircraft: airplane aeroplane biplane seaplane fighter glider blimp zeppelin drone+camera copter gunship cessna boeing learjet
boat: jetski dinghy canoe kayak raft sailboat catamaran ferry cruiser vessel tugboat airboat
vehicle: garbage+thing dumptruck+thing towtruck
thing: trash garbage guitar piano drum violin trumpet cube block brick plank board pole pipe pallet chest suitcase bag backpack basket bucket vase plate+plate bowl glass+drink mug book newspaper laptop computer+screen monitor+screen keyboard clock+clock umbrella tent parasol sunbed swing slide trampoline fountain bin trash+trash skip barbecue grill stove oven sink toilet bath bathtub hottub shower mirror carpet rug curtain pillow blanket mattress shelf cupboard wardrobe+wear cabinet drawer fan heater generator speaker+music microphone stage+build podium balloon gift present toy teddy skeleton+body skull coffin gravestone flag+picture ball football basketball dice coin gem diamond crown trophy sword shield ladder ramp container dinosaur robot rocket cannon catapult obstacle roadblock blockade sandbag hedge bush plant flower palm log rock stone boulder pebble igloo snowman
furniture: armchair recliner stool wardrobe bookcase nightstand counter+counter
wear: wearing trousers pants boots boot+trunk sneakers trainers heels sandals flipflops socks gloves scarf belt necklace earring ring watch bracelet jewelry jewellery helmet cap beanie sombrero crown vest+armour blouse sweater jumper pullover tshirt tee polo blazer tuxedo gown robe pyjamas pajamas underwear swimwear swimsuit trunks shorts leggings tights overalls jumpsuit cape cloak poncho wig+hair tattoo piercing makeup lipstick backpack+thing attire apparel getup dressed
undress: undress shirtless
hair: shave mustache moustache ponytail bald mohawk dreadlocks braids afro stubble goatee sideburns eyebrow barber trim hairdresser
physique: biceps bicep abs chest shoulder waist hips butt breast curves weight+weight overweight chubby obese lean+thin toned ripped strong+strong athletic body+body
posture: lift+carry twist shoulder wrist fist thumb foot toe chin jaw shrug stretch crossed fold limb joint
wound: scratch bandage gash hurt+heal burnt gory gore
heal: sick hurt dying hospital+hospital cure regenerate hp medkit firstaid ambulance+vehicle pain health
kill: kill eliminate execute slaughter finish+stop neutralize waste+drunk behead dead death
dead: dead die death died alive deceased
attack: slap hit kick strike stab strangle choke wrestle box+thing tackle headbutt smack whack bash assault ambush mug+drink duel boxing
sit: seated sofa+furniture lounge recline relax+calm rest+settle nap sleep+lie squat kneel+surrender lie+lie
exercise: exercise pushup pushups situps workout yoga stretch+posture squat jumping+jump gym+venue train+vehicle lift+carry
do-act: eat drink+drink smoke+smoke sing pray juggle meditate type sweep paint+paint fish+animal read write+text work hammer dig shower+wash brush think cough sneeze vomit puke spit pee
animation: exercise workout pushup situp yoga eat sing pray juggle meditate moonwalk breakdance twerk backflip somersault salute motion routine+sequence move+move choreography mime
music: band+person guitar+thing piano+thing drum+thing violin+thing trumpet+thing rap rock+thing jazz hiphop techno reggae salsa disco tunes beat anthem
sound: noise beep bang ring+phone thunder+weather echo voice+voice scream+say howl bark roar whistle+do-act hum loudspeaker speaker volume louder quieter
say: talk chat converse conversation argue discuss greet hello hi goodbye swear curse insult joke story+story lines+voice reply answer sing+do-act read+do-act pronounce comment introduce warn order+drink
voice: accent cue ambient
size: supersize oversized shrunken little+small colossal immense vast+vast wide+dimension thick thicker longer shorter taller miniature magnify reduce expand proportion
colour: rainbow violet magenta cyan teal lime crimson scarlet maroon bronze copper pastel neon+light coloured multicolour lilac indigo ivory cream dark+darkness camouflage camo stripes
light: neon glow lit spotlight torch+burn lantern candle candlelight strobe laser streetlight chandelier shine glowing illuminate lamps lights dim beam+beam ledlights
burn: bonfire campfire blaze smoulder ablaze inferno lighter cook+person torch
explode: grenade+throw c4 dynamite missile rpg+weapon tnt mine kaboom detonation blowup
weapon: ak ak47 m4 carbine rpg glock deagle musket crossbow bow sword machete axe hammer crowbar taser flamethrower bazooka minigun railgun parachute+parachute armoury arsenal explosive c4 pistols firearm handgun silencer scope suppressor
parachute: parachute skydive
ammo: clip+animation shells cartridge rounds bullets mag reload refill+refill
recoil: accurate precision steady sway kickback stability
damage: damage harm strength strong stronger powerful deadly lethal weak range farther further
wanted: wanted chased+chase fugitive
chase: chase pursuit pursue hunt chased
police: police pig+animal fed fbi noose trooper patrolman detective sirens+siren
money: rich broke poor funds salary coins bill banknote banknotes wealth wealthy millionaire billionaire cent pesos euro pound loan fee bribe earn
price: price expensive cheapest costs pricey bargain fee+money
weather: rainy raining storms stormy thunderstorm windy breeze snow snowy blizzard snowstorm heatwave cyclone downpour tropical clouds cloud wet+wet dry clear+delete sun+clock sunshine sunlight+clock moonlight+clock lightning flood+water
clock: tomorrow yesterday today o'clock am+am noon midday nighttime daytime early late morning+morning hours+hours sun moon moonlight dark darkness daybreak nightfall dinnertime lunchtime calendar date season
video: videos timelapse montage shoot+shoot take+take tape vlog stream broadcast footage reel cinematography screenrecord animation+animation
photograph: photos picture+photograph shot+photograph selfie polaroid snap screengrab portrait screencap
camera: fisheye telephoto focal fov lens tripod shaky shake blur bokeh focus topdown overhead birdseye wideangle dolly pan crane+vehicle cinematics viewpoint perspective framing
filter: colours contrast hue saturate desaturate tint+tint washed dull vivid colorful colourful grayscale greyscale monochrome vignette blur noir retro vintage dreamy horror trippy psychedelic cartoon cinematic+camera exposure overexposed underexposed look+look nightvision thermal
effect: snowflake snowflakes flakes sparkle sparkles ash ember embers bubbles leaves petal petals feather mist+weather blood+wound splatter magic portal beam laser cloud+weather fireflies vapour vapor fumes explosion+explode sparkler fountain+thing geyser
building: skyscraper mansion villa cabin hut shack bunker castle pyramid church cathedral factory lighthouse tent+thing treehouse tunnel stadium airport+place-name police-station headquarters school library museum theater theatre cinema hangar
build: created+spawn craft stack pile fortress fort bunker wall+wall tower+building castle pyramid treehouse scaffold structure raft+boat contraption invention gadget trap machine
wall: wall barrier+thing fence+thing
place name: prison jail hospital museum zoo farm field forest swamp desert+empty mountain hill hills island islands keys boardwalk marina harbour bay coast riverbank lagoon resort countryside suburb town downtown uptown ghetto hood+bonnet slums racetrack track+music raceway golfcourse nightclub+venue casino station+radio motel church school university
venue: supermarket pharmacy clinic barber hairdresser salon cinema theatre pawnshop gunstore ammunation petrol gasstation arcade bakery cafe coffeeshop pizzeria laundromat motel bowling
street: lane crossroad intersection junction roundabout sidewalk pavement pavement alley parking lot driveway motorway bridge+building
find: locate where+where looking spot track+chase
know: know who information explain describe tell+say identify recognize recognise
map: maps destination radar+map route+drive directions navigation compass
stop: pause+pause cancel stopped quit cease discontinue interrupt break+repair
restore: undo undone redo rollback default normal factory before+before earlier
delete: despawn cleanup clean+wash gone+gone kill+kill purge trash destroy scrap rid
spawn: spawned spawning deliver order+drink conjure clone copy duplicate drop+drop add+add introduce+say
hold: paralyze paralyse immobile stationary still stuck pose+pose petrify
move: closer farther+far bring+bring pull+tow carry+carry replace transfer transport shift backwards forwards forward sideways left right higher lower rotate+turn turn+turn
turn: turn rotate spin twist face heading direction tilt
jump: dive+swim backflip+somersault hurdle bunny bounce bounces
swim: swim dive float snorkel underwater
fall: falling dropped plummet plunge sink
flee: flees fleeing evacuate scatter runaway scream+say panicking
scared: scared scary creepy spooky afraid terrified frightened horrified spooked
sleep: sleep asleep nap snore bed+furniture rest+settle
cry: cry sob weep tears+tear
animal-sound: bark howl meow
mission: missions heists quests objectives+objective tasks+task job+job side+side checkpoint walkthrough
story: story chapter campaign plot storyline ending finale act+animation prologue
restart: restart retry redo again+again reload+ammo
script: programmed rockstar implement logic scripted algorithm coded developers
status: running+walk status state active working alive+dead online fps
undo: undo revert undone oops
three: model+info 3dmodel polygon
three: 3d mesh blender obj stl glb fbx
move: swap exchange raise lower lift elevate
smile: facial
hold: float
picture: flyer leaflet sticker decal
build: decorate furnish
video: intro trailer+trailer outro
do-act: shiver tremble yawn+smile vomit throw-up sneeze scratch knit cheat+spawn
camera: see+look watch+watch
person: claus swat+police butcher tailor florist hunter ranger knight vampire witch ghost+invisible
part: nitro nos stripe livery intercooler antenna
drive: sail
photograph: postcard
sound: gunshot+gunfire footstep doorbell applause siren+siren engine-noise
message: warning alert
sound: chirp chirping tweet
crowd: flock herd pack
person: boxers
exit: eject
repair: dent
colour: sky+filter
weather: sky
do-act: whistle
person: copperson
police: copperson+person
material: marble granite concrete steel iron aluminium aluminum plastic leather velvet fabric cloth wooden stone+thing ceramic tile tiles asphalt gravel lava fur silk denim+wear bamboo foil crystal pearl diamond+thing ice+handling cork cardboard carbon
part: hydraulics fender grille mirror mirrors bodykit widebody intake muffler roofrack bullbar winch stereo+radio supercharger chrome+colour interior dashboard steering bumpers spoilers mudflaps
vehicle: cab van+van wagon hauler gokart dirtbike motocross motorhome lowrider limousine cabrio coupe racer dragster steamroller cement+material convoy+chase motorboat+boat jetskis+boat
delete: junk garbage+thing rubbish litter debris evict banish yeet
thing: junk rubbish litter debris gazebo pavilion marquee kiosk stall booth vending locker safe+lock cart trolley pram stroller wheelchair surfboard skateboard+vehicle rollerblades+wear anchor barrels crates ladder scaffolding mattress hammock hot-dog pizza burger cake sandwich apple banana coconut pumpkin watermelon candle pan pot kettle knife+weapon fork spoon microwave dishwasher radio+radio console+game tv television projector+light tripod+camera easel canvas+picture fountain birdbath gnome mannequin hydrant mailbox postbox bollard streetlamp trafficlight signpost+picture parasol deckchair+furniture sandcastle lifebuoy buoy net goal hoop billiard pooltable arcade slotmachine jukebox+music turntable+orbit
crowd: team+team club+venue staff+worker parade procession marchers cheerleaders+dance choir+music orchestra+music
person: bartenders boyfriend+friend judge mayor politician journalist reporter cameraman+camera photographer+photograph influencer model+look athlete boxer+attack wrestler runner+walk cyclist+vehicle skater gardener cleaner janitor plumber electrician carpenter welder painter+paint trucker cabbie courier postman mailman deliveryman garbageman butler maid nanny monk nun bride+wear groom+wear wife+friend lady gentleman madam mister sir villain hero superhero gunman hitman shooter+gunfire marksman smuggler dealer dealer informant snitch rat+animal witness suspect tourists immigrant sailor pirate captain diver+swim stuntman+jump acrobat+jump juggler mime magician
animal: gull heron osprey flamingos hawk owl vulture crow raven bat+weapon squirrel hamster mole otter beaver seal walrus orca jellyfish octopus lobster shrimp piranha barracuda swordfish marlin tuna bass bull goats donkey mule zebra lion tiger leopard elephant giraffe camel gorilla ape chimp kangaroo hippo rhino
do-act: gesture+animation meditating drinking eating smoking praying cooking cook fishing hammering sweeping mopping mop digging welding reading writing typing texting+phone drawing+picture painting+paint singing whistling applauding stretching warmup shadowbox flex kneel shiver sunbathe tan pickpocket hitchhike begging busk panhandle selfie+photograph toast drool snoring facepalm shrugging
walk: hike trot wade crawl+crouch waddle strut swagger limp stumble+collapse wander+wander tread parade
move: hop+jump scoot haul+carry budge heave yank hoist raise dump
push: bump nudge+move topple tip+turn overturn+flip knock+attack catapult slingshot rocket+weapon punt slam
stop: interrupt cut+remove abort freeze+hold shut
kill: destroy+explode snuff wipeout slay massacre slaughter+attack
attack: jump+jump maul bite claw bully harass assault+weapon provoke headlock duel+shoot
scared: frighten spook intimidate threaten+aim worry worried anxious nervous+mood
mood: worried anxious jealous proud ashamed shy confused surprised shocked disgusted grumpy cheerful joyful depressed miserable furious+attack irritated annoyed relaxed+calm confident arrogant smug sleepy+sleep tired+sleep excited thrilled desperate lonely heartbroken romantic flirty suspicious
smile: grin smirk pout blush sneer sigh gasp yawn blink+light stare+face glare squint chew lick tongue eyebrow lips
sound: racket ringtone jingle click buzz squeak crackle rumble explosion+explode gunshots crash+push applause+wave chatter+say barking+animal meow+animal traffic+population waves+water wind+weather rain+weather
music: rap+radio jazz+radio rock+radio classical+radio country+radio salsa latin electronic edm bass+animal melody soundtrack orchestra playlist anthem lullaby metal+material funk soul blues disco reggaeton
weather: hurricane drizzle downpour hail sleet frost frosty chilly humid heat scorching gale gust overcast smog haze hazy misty rainbow+colour monsoon thundery starry+clock
clock: evening nightfall twilight daybreak noon+noon midnight lunchtime teatime o-clock monday tuesday wednesday thursday friday saturday sunday january december winter summer autumn spring
building: hotel motel bungalow condo penthouse office+venue headquarters barracks station+place-name temple mosque windmill silo greenhouse shed stable+animal dock+place-name terminal carpark
place-name: clouds+height border county+where village town downtown centre center+place border lighthouse+building waterfall cave cliff canyon valley mountain peak coastline reef sandbank mangrove wetlands everglades plantation orchard vineyard ranch+building barnyard cemetery graveyard playground campsite marketplace market+venue plaza boulevard+street avenue+street
screen: fps+status interface overlay popup+message scoreboard speedo speedometer+speed crosshair reticle
text: slogan headline quote sentence+say paragraph letters handwriting font credits+video intertitle
camera: skyline+photograph pan zoom+closeup dolly crane+vehicle gimbal handheld viewfinder panning panorama+photograph tilt+turn steady+hold
status: fps ping lag laggy stutter performance connected connection
money: bankrupt loot wage wages savings dough+food bucks grand millions fortune debt salary tax bank+shop
price: cheap costly costs pricey valued discount
hold: hover motionless hang+rope suspend levitate rigid anchor+attach
attach: tether+rope clip+video bind tape strapped tied+rope taped nailed nail screw pin+map hook+tow latch bolted welded
exit: hop+jump alight dismount disembark bail
enter: mount+attach straddle saddle carjack commandeer hijacking
fly: levitate glide soar helicopter+aircraft takeoff ascend descend touchdown
drive: chauffeur commute cruise cruising joyride roadtrip parallel-park overtake swerve+turn tailgate+follow u-turn+turn
jump: stunt+drive ramp+build vault+climb backflip+animation
size: shrunk miniaturize blow-up inflate widen lengthen fatten bulky mammoth titanic humongous ginormous wee petite
fire: fireplace
thing: lantern candle chandelier streetlight
sound: racket
light: underglow underlight
picture: drawing sketch doodle artwork meme
wear: tux raincoat
weather: gloomy dreary
filter: gloomy eerie grim+mood
weapon: armed
possess: armed
statue: statue sculpture
`.trim().split('\n').map(l => { const i = l.indexOf(':'); return [l.slice(0, i).replace(/ /g, '-'), l.slice(i + 1).trim().split(/\s+/)]; });

const known = new Map();  // stem -> [[idea, share]]
for (const [idea, words] of IDEAS) for (const raw of words) {
  const [w, part] = raw.split('+');
  // "Zombies" ends like "bodies" and is no form of "zomby": the plural is kept as it is read, too.
  for (const s of new Set([stem(w), stem(w + 's')])) {
    const list = known.get(s) || [];
    // The word an idea is named by is that idea whole. "photo+photograph" says the word is this idea too, but less.
    if (!list.some(x => x[0] === idea)) list.push([idea, part ? 0.55 : 1]);
    known.set(s, list);
  }
}
export const knownWord = s => known.has(s);
// What kind of thing an idea is, for a request about a thing and a call that works on another kind of thing.
export const TYPES = new Map(Object.entries({ vehicle: 'vehicle', aircraft: 'vehicle', boat: 'vehicle', trailer: 'vehicle', person: 'person', crowd: 'person', animal: 'person', bodyguard: 'person', corpse: 'person', thing: 'thing', furniture: 'thing', statue: 'thing',
  door: 'door', weapon: 'weapon', building: 'building', camera: 'camera', animation: 'animation', mission: 'mission', script: 'script', rope: 'rope', picture: 'picture' }));
const MORE = { aircraft: ['vehicle'], boat: ['vehicle'], trailer: ['vehicle'], animal: ['person'], bodyguard: ['person'], crowd: ['person'], corpse: ['person', 'body'], furniture: ['thing'], statue: ['thing'] };
const PERSONAL = new Set(['person', 'him', 'her', 'them', 'he', 'she']);

// Which catalogue a word is in ("cheetah": vehicle), for things no list here can hold: index.mjs gives it, having the data.
let catalogue = () => null;
export const useCatalogue = fn => { catalogue = fn; cache.clear(); };
// A word that nothing knows may be a known one with a slip of the finger in it: one letter wrong, missing, too many, or two
// changed places. The nearest known one is taken, the one most used first.
let vocabulary = () => [];
export const useVocabulary = fn => { vocabulary = fn; slips.clear(); cache.clear(); };
const slips = new Map();
const SOUNDS = new Set('sc sz ck ei ea ae ie iy ou fv ao dt gj ue'.split(' '));
const off = (v, w) => {
  if (Math.abs(v.length - w.length) > 1) return 9;
  let i = 0; while (i < v.length && v[i] === w[i]) i++;
  if (v.slice(i) === w.slice(i + 1) || v.slice(i + 1) === w.slice(i)) return 1;
  if (v[i] === w[i + 1] && v[i + 1] === w[i] && v.slice(i + 2) === w.slice(i + 2)) return 1;
  if (v.slice(i + 1) !== w.slice(i + 1)) return 9;
  return SOUNDS.has(v[i] + w[i]) || SOUNDS.has(w[i] + v[i]) ? 0.9 : 1.3;  // "invinsible" is spelled by ear
};
export function meant(w) {
  if (w.length < 4 || /\d/.test(w) || known.has(stem(w)) || EMPTY.has(w)) return w;
  if (slips.has(w)) return slips.get(w);
  if (COMMON.has(w)) return w;
  const vocab = vocabulary();
  let best = w;
  if (!(vocab.has?.(stem(w))) && !catalogue(stem(w))) {
    let least = 9;
    for (const list of [WORDS, vocab.keys?.() || []]) for (const v of list) {
      if (v.length < 4 || (w.length < 5 && v.length < 5) || /\d/.test(v)) continue;
      const d = off(v, w) + (v[0] === w[0] ? 0 : 0.5) + (list === WORDS ? 0 : 0.2);
      if (d < Math.min(least, 1.7)) { least = d; best = v; }
    }
  }
  if (slips.size > 5000) slips.clear();
  slips.set(w, best);
  return best;
}
// Everyday words that no call is about: known, so that nobody takes "skill" for a slipped "kill".
const COMMON = new Set(('skill skills level levels friend friends brother sister mother father family world after again against alone along already always another answer apart asleep away awful badly basic because become been before began behind being believe belongs below ' +
  'beside best better beyond blame bored born boss both bother brain brand break breath brief bring broad brother buddy bunch business cannot care careful case cause certain chance chapter charge cheers choice clearly clever coast code coin column comes common complete concrete ' +
  'control cook cool copy corner correct could country couple course cousin crack crazy cross current curve daily damn date dear decide decent deliver demo desert design detail device different dinner direct doctor double doubt dozen draft dream each early earth easily east easy edge ' +
  'effort either else email empty enough episode equal error evil exact example except excuse expert extra fail fair fake false famous fancy fashion fault favour feel feels feeling few fields fill fine finger fits flat focus food fool force forever forget form fresh front full funny future gather ' +
  'giant glad glory good grade grand grass great group grow guess habit half hall handle happen hard hardly harm hate have heart heavy hello help here hero high hint hits home hope horror host hotel house huge human hundred hungry hurry hurt idea ideal inch inner input inside instead into invite issue ' +
  'item itself join joke jungle just keep kids kill kind king kinds kitchen knock know known labour lady lake lamp language large last late later laugh lazy lead leaf learn least left legal less lesson letter lifts like limit line link list little live lives local lonely long look loop lord lose loses lost ' +
  'lots love lovely lower luck lunch magic main major male mall many march mark market match mate mates matter maybe mean means meet metal middle might mind mine minor miss mixed mode modern moment month mood moon most mostly mother mouth much must myself nail name narrow nasty near neat neck need nerve never next nice ' +
  'nobody noble none noon normal north nose note notes nothing notice number obvious occur odd offer office often once only onto open opposite orders other ought ours outer outside over owner pack page pain pair paper parent part party pass past patch path peace people perfect perhaps period photo phrase piece pieces pile place ' +
  'plain plan planet plant plastic play player please plenty plus pocket point pool poor popular possible post pour power press pretty price prince print prison private prize process produce proper proud prove public pull pure purple purpose push quality queen quick quiet quite quote race raise range rare rate rather reach ' +
  'read reader ready real reality really reason record regular related remain remind rent reply rest result return rich right ring rise river road rock role room root rope rough round route royal rubber ruin rule rural sadly safe safely said salt same sample sand save says scale scary scene school score season second secret seems ' +
  'seen self sell send sense series serious serve service seven several shadow shake shall shame shape share sharp shine shock shore short should show shown sick side sight signal silly silver similar simple since single sixth skin sleep slight slow small smart smell smooth soft soldier solid some song soon sorry sort soul ' +
  'south space spare speak special spell spend spider split spoke sport spot spread spring square stable stage stairs stand star start state station stay steep still stone store storm story strange street strong stuck student study stuff stupid style such sudden sugar sunday super supply sure surface surprise swear sweet swim ' +
  'switch system tail talent talk taste teach team tell tells tend term test than thank that their them then there these thick thief thing think third this those though three through throw thus tick ticket till time tiny title today toilet tomorrow tone tonight took tool topic total touch tough tour toward tower town toys track trade train ' +
  'travel treat tree trial trick tried true truly trust truth trying turn twelve twenty twice twin type ugly uncle under union unique unit unless until upon upper upset urban urge used useful user usual valley value various vast very video view village virus visit voice vote wage wait wake wall want ward warm warn wash waste watch water ' +
  'wave ways weak wealth week weird welcome well went west what wheel when where which while whole whom whose wide wife wild will wind wine wing winner winter wish with within without wonder wooden word work works world worry worse worst worth would wrap write wrong wrote yard year yellow yesterday young your yours zero internet').split(' '));
const WORDS = [...new Set(IDEAS.flatMap(([, l]) => l.map(w => w.split('+')[0])))];

export const splitWords = t => String(t || '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
export function plainText(text, ours = false) {
  let t = String(text || '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().replace(/[’`]/g, "'").normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  t = t.replace(/n't\b/g, 'nt').replace(/'(?=\w)/g, '');
  if (!ours) t = english(t, w => known.has(stem(w)) || EMPTY.has(w));
  t = t.replace(/[a-z]+/g, w => HASTY.get(w) ?? (HASTY.has(w) ? '' : w));
  return t;
}
const spelled = t => t.replace(/[a-z]{4,}/g, meant);
export const spelledOut = t => spelled(plainText(t));
export const idioms = t => SAID.reduce((s, [r, to]) => s.replace(r, typeof to === 'function' ? to : (...m) => to.replace(/\$1/g, m.slice(1).find((x, i) => typeof x === 'string' && i < m.length - 3) || '')), String(t)).replace(/\s+/g, ' ').trim();

const ASKS_SOMETHING = /^(?:and )?(?:what|whats|which|who|whos|whose|where|when|why|how|is|are|am|was|were|does|do(?= (?:i|we|they|you)\b)|did|has|have(?= (?:i|we|they)\b))\b|\?\s*$|\bwhatq\b/;
const NEW = /^(?:a|an|some|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|hundred|many|several|few|dozen|couple|another|\d+)$/;
const NOT = /^(?:no|not|never|without|less|fewer|off|none|nobody|nothing|non)$/;

const DOES = new Set(('delete move teleport walk follow enter exit drive fly stop hold push throw carry attach detach repair paint wash open close lock unlock shoot aim attack arrest handcuff surrender cower crouch cover climb jump patrol wander flee calm unconscious wake collapse say dance ' +
  'wave smile handshake sit wear heal photograph video orbit explode burn extinguish restore tow lie fall').split(' '));
// What decides by itself, whatever else is said: "when he dies open the door" is a rule, and about no door.
export const RULES = ['whenever', 'loop', 'whichkey'];
const nounNext = w => { const l = known.get(stem(w)) || []; return !l.length || l.some(x => x[1] === 1 && (TYPES.has(x[0]) || THINGY.has(x[0]))); };
const THINGY = new Set('sound music picture video text weather wear hair light door window money mission rope effect street building place-name venue map wheel part radio party shot'.split(' '));
// What is there already: it is pointed at, or everybody knows it.
const THERE = /^(?:the|my|your|his|her|their|our|this|that|these|those|its|he|she|they|him|them|it|all|every\w*|both)$/, KNOWN = /^(?:jason|lucia|people|folks|everyone|everybody|cops?|police|copperson|traffic|civilians|npcs?|peds?|pedestrians|he|she|they|him|her|them)$/, STATES = /\b(?:is|are|was|were|keeps?|wont|does|has|got)\b/;
const LOOKS = new Set(['colour', 'size', 'mood', 'material', 'fast', 'speed', 'wet', 'drunk', 'weight', 'best']);  // "yellow cab": how it is, not what to do
const cache = new Map();
// For a phrase whose ideas were found before, by another process.
export const meansOf = (text, found) => { cache.set(text, found); return found; };
// ours: a phrase of the reference, in English and without slips: nothing to look up for that.
export function ideas(text, ours = false) {
  const had = cache.get(text);
  if (had) return had;
  const out = new Map(), plain = ours ? plainText(text, true) : spelled(plainText(text)), t = idioms(plain), wants = /^(?:please |let us |let there be |i (?:want|need) |just |now )*(make|build|put|place|drop|add|give|get|want|need|have|a|an|some|two|three|four|five|ten|\d+|more)\b/.exec(t);
  out.question = ASKS_SOMETHING.test(plain.trim()) || ASKS_SOMETHING.test(t);
  out.types = []; out.words = []; out.bare = true;  // bare: it names a kind of thing and says nothing about it
  const put = (idea, share) => { if ((out.get(idea) || 0) < share) out.set(idea, share); };
  // An adjective before its noun describes it: "a scary sound" is about the sound.
  const tokens = t.split(/[^a-z0-9]+/).filter(Boolean);
  // "I want fireworks" names something new without saying "a".
  let where = 1, fresh = /^(?:please )?(?:i (?:want|need)|give me|spawn|create) (?!to\b|the\b|my\b|this\b|that\b)/.test(t), seen = 0;
  const lead = [];  // what the first verb says is to be done
  tokens.forEach((w, i) => {
    // "A huge truck" describes the truck; "make the truck huge" asks for its size.
    const told = /^(?:an?|some|two|three|really|very|that|this|the)$/.test(tokens[i - 1] || '') && tokens[i + 1] && !EMPTY.has(tokens[i + 1]) && !PLACE_WORD.test(tokens[i + 1]);
    if (w === 'whatq') return;
    if (w === 'where') { put('where', i ? 0.7 : 1); return; }
    if ((w === 'who' || w === 'whose') && !i) { put('person', 0.6); return; }
    if (w === 'like') { if (seen) where = 0.6; return; }
    // "A video of him dancing" is a video, whatever is on it.
    if (seen === 1 && /^(?:of|from|over|above|behind|inside)$/.test(w) && ['video', 'photograph', 'picture', 'sound', 'camera'].some(k => out.get(k) === 1)) { where = 0.5; return; }
    if (w === 'with' && seen) { where = Math.min(where, 0.6); return; }
    if (NOT.test(w)) { put('not', 0.8); return; }
    if (NEW.test(w)) { fresh = true; return; }
    if (/^(?:the|my|this|that|his|her|their|its|these|those)$/.test(w)) fresh = false;
    if (PLACE_WORD.test(w)) { if (seen) where = 0.5; if (EMPTY.has(w) || PLACE_WORD.test(w)) return; }
    const self = w === 'me' || w === 'myself' || w === 'us';
    if (self) { put('self', 0.4); return; }
    const pronoun = PERSONAL.has(w) && w !== 'person';
    if (w === 'her' && tokens[i + 1] && !EMPTY.has(tokens[i + 1]) && !PLACE_WORD.test(tokens[i + 1])) { put('person', 0.3); return; }
    if (EMPTY.has(w) && !pronoun) return;
    if (/est$/.test(w) && IRREGULAR.has(w) && !/^(?:near|clos|new|old|young)est$/.test(w)) put('best', 1);
    const s = stem(w);
    let list = known.get(s);
    const kinds = (!list || list.every(x => x[0] === 'info')) && !COMMON.has(w) ? catalogue(s) : null;
    if (kinds) list = [...(list || []), ...kinds.map(k => [k, 1])];
    seen++;
    out.words.push(s);
    // A word stands for its idea, and a little for itself: "taxi" is a vehicle, and a phrase that says taxi fits better.
    // "Garbage truck", "beach house", "crowd noise": what it is stands last.
    if (list?.some(x => TYPES.has(x[0]) && x[1] === 1) && /^(?:noises?|sounds?)$/.test(tokens[i + 1] || '')) { put(s, 0.45 * where); return; }
    const heads = (known.get(stem(tokens[i + 1] || '')) || []).filter(x => x[1] === 1).map(x => TYPES.get(x[0]));
    if (list?.some(x => TYPES.get(x[0]) === 'person' && x[1] === 1) && !PERSONAL.has(w) && heads.some(x => x === 'vehicle' || x === 'building')) { put(s, 0.45 * where); return; }
    if (list?.some(x => TYPES.get(x[0]) === 'thing' && x[1] === 1) && (known.get(stem(tokens[i + 1] || '')) || []).some(x => x[1] === 1 && ['vehicle', 'building', 'person'].includes(TYPES.get(x[0]))) && !PERSONAL.has(tokens[i + 1])) { put(s, 0.45 * where); return; }
    const adjective = list && !list.some(x => TYPES.has(x[0])) && (told ? nounNext(tokens[i + 1]) : !i && heads.length && list.every(x => LOOKS.has(x[0])));
    if (!list || list.some(x => !TYPES.has(x[0]))) out.bare = false;
    put(s, list ? (adjective ? 0.2 : 0.45) * where : 0.9 * where);
    for (const [idea, share] of list || []) {
      const v = share * where * (pronoun ? 0.6 : adjective ? 0.4 : 1);
      put(idea, v);
      for (const m of MORE[idea] || []) put(m, v * 0.8);
      const type = TYPES.get(idea);
      if (type && share === 1 && !out.types.some(x => x.type === type)) out.types.push({ type, share: v, fresh, idea, at: i });
      if (type && fresh && share === 1) { put('new', where); }
    }
    if (!lead.length && where === 1) for (const [idea, share] of list || []) if (share === 1 && (DOES.has(idea) || idea === 'spawn')) lead.push(idea);
    if (list?.some(x => TYPES.has(x[0]))) fresh = false;
  });
  out.type = out.types[0]?.type;
  // What a word means hangs on what it is done to: a man raises his hand, a car is raised; a hat on a statue is worn by nobody.
  if (out.type && out.type !== 'person' && !out.has('person') && !out.has('hand')) {
    if (out.has('posture') && out.type !== 'camera') { out.set('posture', 0.2); put('move', 0.8); }
    if (out.has('wear') && (out.type === 'thing' || out.type === 'vehicle') && /\bon(?:to)?\b/.test(t)) { out.set('wear', 0.3); put('attach', 0.8); }
  }
  // "Put jason on the wing": said of a thing or somebody that is there, that is to set it down somewhere.
  if (!out.question && !out.types[0]?.fresh && !out.has('wear') && /^(?:please |then |and )*(?:put|set|place|lay) .+ (?:on|onto|in|into|under|behind|beside|between|next to|at) /.test(t) && ![...out].some(([k, v]) => v >= 0.9 && DOES.has(k))) put('place', 0.8);
  // "Make a chair bigger", "make a crate invisible": what stands behind the thing says how it is to become. It is to be changed, and that
  // there has to be one first is no more than the way there.
  const thing = out.types[0], behind = thing?.fresh && /^(?:make|get|want)$/.test(wants?.[1]) ? tokens.slice(thing.at + 1) : [], stop = behind.findIndex(w => PLACE_WORD.test(w) || /^(?:and|with|for|of|that|who|which|like|to)$/.test(w));
  const become = out.question ? [] : (stop < 0 ? behind : behind.slice(0, stop)).map(w => known.get(stem(w)) || []).filter(l => l.some(x => x[1] === 1) && (l.some(x => LOOKS.has(x[0])) || !l.some(x => TYPES.has(x[0]) || THINGY.has(x[0])))).flat().filter(x => x[1] === 1).map(x => x[0]);
  if (become.length) { out.changes = become; out.set('new', Math.min(out.get('new') ?? 0, 0.3)); }
  // "Paint" is not said when the colour is: "make the bottle green".
  if (out.question && out.has('list')) out.delete('new');
  if (!out.question && (!out.types[0]?.fresh || out.changes) && out.has('colour') && (known.get(stem(tokens.at(-1))) || []).some(x => x[0] === 'colour')) { put('paint', 0.7); if (out.types[0]?.type === 'thing') put('material', 0.8); }
  // Somebody has to do what no list here has a word for: that is a gesture, if it is anything.
  if (!out.question && out.types.length === 1 && out.types[0].type === 'person' && !out.types[0].fresh && out.words.some(x => !known.has(x)) && ![...out].some(([k, v]) => v >= 0.9 && known.has(k) && !TYPES.has(k))) { put('animation', 0.8); put('do-act', 0.6); }
  if (out.question && out.has('whenever') && !/^\W*whenever/.test(t)) out.delete('whenever');  // "what happens when I ..." is no rule
  // "Snipers on the roofs", "grandma with a bag": somebody or something named, and nothing asked of it. That is to be made.
  const named = out.types[0];
  if (named && !named.fresh && named.share >= 0.9 && !out.question && ['person', 'vehicle', 'thing'].includes(named.type) && !out.has('not') && !out.has('self') && tokens.length > 1 && !STATES.test(t) && !tokens.slice(0, named.at).some(w => THERE.test(w)) && !KNOWN.test(tokens[named.at]) && !LIGHT.test(t)
    && ![...out].some(([k, v]) => v >= 0.9 && (DOES.has(k) || VERBAL.has(k)))) { named.fresh = true; put('new', 1); put('spawn', 0.4); }
  // "Make a ladder", "a bench by the sea": the first thing said is new, and nothing else is asked of it. That is to make it.
  const first = out.types[0];
  if (!out.changes && wants && first?.fresh && first.share >= 0.8 && ![...out.keys()].some(k => DOES.has(k) && out.get(k) >= 0.9)) { put('spawn', 0.55); if (wants[1] === 'make' || wants[1] === 'build') put('build', first.type === 'thing' || first.type === 'building' ? 0.7 : 0.2); }
  // "Film the party" is about filming: the first verb of a request says more than what it is done to.
  if (!out.question && out.size > 2) for (const k of lead) if (out.get(k) >= 1) out.set(k, 1.25);
  for (const rule of RULES) if (out.has(rule)) out.set(rule, 1.7);   // a rule is a rule whatever it is about
  out.type = first?.type;
  if (cache.size > 20000) cache.clear();
  cache.set(text, out);
  return out;
}

// ---- the steps of a request ------------------------------------------------------------------------------------
const VERBAL = new Set(('spawn delete move teleport walk follow enter exit drive fly stop hold push throw carry attach detach repair paint wash open close lock unlock build place shoot aim attack arrest handcuff surrender cower crouch climb jump patrol ' +
  'wander flee calm unconscious wake collapse say dance wave smile handshake sit wear heal photograph video orbit pause resume explode burn extinguish save restore skip tow dispatch slowmotion weather clock music sound lie remember fall listen ignore').split(' '));
const LIGHT = /\b(?:make|makes|give|gives|put|puts|get|gets|let|lets|take|takes|show|shows|play|plays|add|call|send|turn|set|go|goes|start|starts|bring|have|has|switch|change|use|pick|drop|buy|look|press|hit|load|throw|raise|cut|break|swap|check|find|tell|ask|leave|reload|mark|tie|fill|start|record|film|order|orders|steal|rob|dress|hang|pull|pulls|want)\b/;
const BEGINS = /^(?:an?|two|three|four|five|six|seven|eight|nine|ten|some|\d+) \S+ \S+/;  // "five cops surround me"
const acts = part => { const m = ideas(part); return LIGHT.test(part) || (BEGINS.test(part) && ['person', 'vehicle'].includes(m.type) && m.types[0].fresh && m.words.length > 1) || [...m.keys()].some(k => VERBAL.has(k) && m.get(k) >= 0.9); };
// Whether words ask for something to be done, or only name something: "make a chair bigger", and not "red sports car".
export const isWish = t => { const p = plainText(t).trim(); return !!ideas(p).changes || LIGHT.test(p.split(' ')[0]) || acts(p) && !ideas(p).types.some(x => x.at === 0); };
// "Every time I get in a car, put the radio off", "play a bonk when I punch somebody": { when, then, before? }, what sets it off and what is
// to happen. null for anything else. Without a comma the second half starts at the first word that asks for something.
const SETS_OFF = 'whenever|when(?!ever)|every time|each time|any time|anytime|as soon as|as long as|the moment|next time|if|once(?= (?:i|he|she|it|the|we|they|someone)\\b)|every (?:\\w+ ){0,2}(?:second|minute|hour|day|night|morning|evening|week|monday|tuesday|wednesday|thursday|friday|saturday|sunday)s?|in (?:\\w+ ){1,3}(?:second|minute|hour)s?';
const ASKS = 'put|play|turn|make|show|give|set|spawn|start|stop|send|change|switch|have|let|add|call|slow|film|record|take|write|say|tell|remind|pause|save|blow|explode|heal|zoom|open|close|bring|drop|teleport|kill|delete|get rid|i want|do';
const FIRST = new RegExp(`^(?:and |then |please |ok |can you |could you )*((?:only )?(?:${SETS_OFF})\\b[^,;:]*?)(?:\\s*[,;:]\\s*(?:then |just |please |can you )*|(?<!\\b(?:i|we|he|she|it|they|you|to|and|dont|not|can|will|would|my|the|an?|this|that|your|his|her|their|our|last|new|no))\\s+(?=(?:${ASKS})\\b))(.{4,})$`), LAST = new RegExp(`^(.{4,}?),?\\s+(?:but |and )?(?:only |just )?((?:${SETS_OFF})\\b.{2,})$`);
export function ruleOf(text) {
  const t = plainText(text).trim().replace(/,? (?:but |and )?only then$|,? every single time$|,? just once$/, ''), first = FIRST.exec(t), last = !first && LAST.exec(t), inner = last && FIRST.exec(last[2]);
  // "Start a countdown and when it ends blow up the boat": the rule is the second half, before: what is done at once.
  // "Even if", "see if", "tell me if I can clear it": nothing waits for that.
  if (!first && /\b(?:even|as|tell me|let me know|see|check|know|ask|and|or|but|figure out|wonder|say) if\b(?!.*\b(?:when|whenever|every time|each time)\b)/.test(t) && !/\band if\b[^,]*(?:,|\b(?:put|play|turn|make|show|give|spawn|start|stop|send|bring|save)\b)/.test(t)) return null;
  const rule = first ? { when: first[1], then: first[2] } : inner ? { when: inner[1], then: inner[2], before: last[1] } : last ? { when: last[2], then: last[1] } : null;
  // "A fisherman who complains whenever I walk past": he is made at once, and only what he does waits.
  const made = rule && !rule.before && !first && /^((?:please )?(?:spawn|create|add|put|give me|get me|i want|i need|have|make me) (?:an?|two|three|four|five|some|\d+) .{3,}?) (?:who|that) (.{4,})$/.exec(rule.then);
  if (made) { rule.before = made[1]; rule.then = 'he ' + made[2]; }
  // "Lower it, tint the windows, and make it pop when I shift": only the last of them waits.
  const tail = rule && !rule.before && !first && /^(?:when|if|once|as soon as|the moment)\b/.test(rule.when) && /^(.{4,})(?:[.;] |, (?:and |then )?| and then | then )(.{4,})$/.exec(rule.then);
  if (tail && acts(tail[1]) && acts(tail[2])) { rule.before = tail[1]; rule.then = tail[2]; }
  // "What happens if", "how does it know when": a question about it, nothing to be done.
  return rule && !/^(?:what|why|how|who|where|which|is|are|does|did|do you|tell me what)\b/.test(rule.then) && (made || acts(rule.then)) ? rule : null;
}
export function stepsOf(text) {
  const t = plainText(text).trim();
  // "Blow it up after ten seconds": the waiting comes first.
  const late = /^(.+?),? after ((?:\w+ )?\w+ (?:seconds?|minutes?))$/.exec(t);
  if (late && acts(late[1])) return ['wait ' + late[2], ...stepsOf(late[1])];
  // "Pause it, but first save": what comes first is said last.
  const first = /^(.{4,}?),? but (?:first|before that|before you do) (.{4,})$/.exec(t);
  if (first && acts(first[2])) return [...stepsOf(first[2]), ...stepsOf(first[1])];
  // "after X, do Y" and "do Y after X": what comes first is done first. "When X, do Y" is one rule, not two steps.
  if (/^(?:if|when|whenever|every time|each time|as soon as|once|once i)\b/.test(t) || /\b(?:tell me|let me know) (?:when|if)\b/.test(t)) return [t];
  const turned = /^(.+?),? (?:after|once) ((?:\w+ ){1,}.+)$/.exec(t), before = /^(.+?),? before ((?:\w+ ){1,}.+)$/.exec(t);
  const s = turned && acts(turned[1]) && acts(turned[2]) ? turned[2] + ' ; ' + turned[1] : before && acts(before[1]) && acts(before[2]) ? before[1] + ' ; ' + before[2] : t;
  const rough = s.replace(/\b(?:and then|then|afterwards|after that|and after that|next up|followed by|later(?! *$))\b/g, '; then ').replace(/\bslow(?: ?motion|mo)\b (?=(?!and\b|with\b|;)[a-z])/g, 'slow motion ; ').replace(/ with (?=(?:the |a )?(?:camera|music|slow))/g, ' ; ').replace(/ while (?=(?:he|she|they|everybody|everyone) \w)/g, ' ; ').replace(/\b((?:film|record|video|capture)\b[^;,]*?) in (?=slow ?motion\b)/g, '$1 ; ').replace(/ while (?=(?:the camera|music|it))/g, ' ; ').replace(/\b,? also\b(?=.)/g, ' ; then ').replace(/[.!:]\s+/g, ' ; ').replace(/ and (?=(?:what|whats|which|how (?:much|many|far|long|old|fast)|is there|are there|who|when|can i) )/g, (m, i, all) => (/(?:^|; )(?:and )?(?:what|whats|which|how|is|are|who|when|do i)\b[^;]*$/.test(all.slice(0, i)) ? ' ; ' : m))
    .split(/\s*[;,]\s*(?:and\s+)?/).map(x => x.trim()).filter(Boolean);
  const out = [];
  for (const part of rough) {
    const bits = part.split(/\s+and\s+/);
    let have = bits[0];
    for (const b of bits.slice(1)) {
      if (acts(b) && acts(have) && ideas(b).words.length) { out.push(have); have = b; } else have += ' and ' + b;
    }
    out.push(have);
  }
  // A part that asks for nothing by itself ("in a red dress", "two of them") belongs to the one before.
  const whole = [];
  for (const q of out) { const p = q.replace(/^then /, ''), alone = p === q; if (!p) continue; if (whole.length && alone && !acts(p) && !ideas(p).types.some(x => x.fresh)) whole[whole.length - 1] += ', ' + p; else if (ideas(p).size) whole.push(p); }
  return whole.length ? whole : [t];
}
