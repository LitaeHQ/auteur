// What players ask for that this game or Auteur cannot do, so that help says so instead of naming a call that only sounds
// like it. Each: when (is it what is asked? the request in plain English, and its ideas from everyday.mjs), why, and what
// comes nearest. Only limits that are shown (docs/status.md, or the call's own text) stand here: "I found nothing" is no limit.
import { ideas, spelledOut } from './everyday.mjs';

const MODEL = /\b(?:blender|3d|obj|glb|stl|mesh|imported)\b|\b(?:my|own|custom)\b.*\b(?:model|shape|sculpture)\b/;
// Making a thing another size: said outright, or as "make it giant". "A big truck" and "a huge crowd" only describe one.
const RESIZED = /\b(?:shrink|into an? (?:giant|dwarf|colossus|miniature|tiny \w+|huge \w+|giant \w+)|enlarge|resize|scale (?:up|down|the|my|him|her)|(?:\w+|\d+) times (?:as |its |his |her |the )?(?:big|size|normal|large|tall)|(?:twice|double|half|triple) (?:as (?:big|tall|large)|the size|his size|her size|its size)|(?:the )?size of an? \w+|as (?:small|big|tall|large|tiny|huge) as|\d+ (?:m|meters?|metres?|feet|foot|cm|centimet(?:er|re)s?) (?:tall|high|big|small)|(?:one|two|three|four|five|six|ten|twenty|fifty) (?:meters?|metres?|feet) (?:tall|high|big))\b/;
const MAKE_SIZE = /\b(?:make|turn|let|want|grow|have)\b(?!.*\b(?:wheels?|rims?|spoiler|engine|muscles?|arms?|belly|hair|crowd|group|picture|text|face)\b).*\b(?:giant|gigantic|huge|enormous|tiny|miniature|minuscule|bigger|smaller|taller|shorter)\b\s*(?:$|and\b|than\b|like\b|please\b|for\b|again\b|until\b)/;
// "A giant dog": somebody of a size that nobody in the game has. A big dog there may be, and a giant crowd is many people.
const GIANT = /^(?:please |spawn |make |create |give me |i want |add |let |a |an |some |the |two |three )*(?:giant|gigantic|colossal|tiny|miniature|mini|microscopic|dwarf|\d+ (?:m|meters?|metres?|feet|foot) (?:tall|high|big)) (?!(?:\w+ )?(?:crowd|group|army|gang|audience|party|mob|statue|picture|poster|bodyguard car)\b)\w+/;
// What is to be resized is the first thing said: "shrink that woman to the size of a mouse" is about the woman.
const KEEPS_SIZE = m => m.type === 'person' || m.type === 'vehicle';

const LIMITS = [
  { name: 'online',
    when: t => /\b(?:gta online|online mode|multi ?player|co[- ]?op|crossplay|(?:game|online|public|private|gta|my) lobby|(?:join|host|create|open|make) (?:a|the|my|our) lobby|(?:two|2|second|other|real) players?|player (?:two|2))\b/.test(t) || /\b(?:play|go|be|get|join|come|connect)\b.*\bonline\b/.test(t) || /\b(?:friends?|buddy|buddies|brother|sister|mate|mates|cousin|others|someone else|other (?:people|players))\b.*\b(?:join|play|connect|log)\b.*\b(?:my (?:game|world|session|server)|with me)\b/.test(t) || /\bplay (?:together |this )?with (?:my |a |some |other )?(?:real )?(?:friends?|buddy|buddies|brother|sister|mates?|players)\b/.test(t) || /\b(?:friends?|buddy|buddies|brother|sister|mates?|cousin|someone else)\b.*\b(?:join|connect|log ?in|log ?on)\b/.test(t) && /\b(?:join|connect|log ?in|log ?on)\b.*\b(?:me|us|game|world|server|session|in|too)\b/.test(t) || /\b(?:on|from|to|with) (?:(?:an|the)?other|another|a second|my second) (?:pc|computer|laptop)\b/.test(t) || /\b(?:friends?|buddy|brother|sister|mates?|cousin|wife|husband|girlfriend|boyfriend)\b.*\binto (?:my|this|the) (?:game|world|session)\b/.test(t) || /\binvite\b.*\b(?:friends?|players?|buddy|mates?|people|others|someone|somebody)\b.*\b(?:my|the|this) (?:\w+ )?(?:game|session|server|world|mode)\b/.test(t) || /\b(?:my|a|our) (?:friends?|buddy|brother|sister|mates?|cousin)\b (?:\w+ )?join\b/.test(t) || /\b(?:over|via) the (?:internet|network)\b|\bsplit ?screen\b/.test(t),
    why: 'Auteur works in offline Story Mode only: no online play, nobody else can join, and nothing here reaches an online account',
    near: ['spawn.bodyguard', 'spawn.ped', 'story.addMoney'], say: 'people of the game can come along instead (spawn.bodyguard), and money is for the story (story.addMoney)' },
  { name: 'size of the living and of vehicles',
    when: (t, m) => /\bturn (?:me|jason|lucia|him|her|them) into (?:an? )?(?:giant|dwarf|midget|ant)\b/.test(t) || /\bmake (?:me|jason|lucia|him|her|them|my character) (?:\w+ )?(?:taller|shorter|smaller|tiny|giant)\b/.test(t) || /\b(?:make (?:me|jason|lucia|him|her|them|my character)|(?:want to|wanna|let me) be) (?:(?:so|really|very|super|extremely|as|like|\d+ (?:m|metres?|meters?|feet|foot)) )*(?:tall|gigantic|enormous|the size of|\w+ size)\b/.test(t) || /\b(?:toy|mouse|doll|pocket|building|house|skyscraper|ant)[- ]?sized?\b/.test(t) && (m.has('vehicle') || m.has('person')) && !m.question && !m.has('statue') || GIANT.test(t) && m.type === 'person' && !m.question && !m.has('statue') && !m.has('picture') && !m.has('thing') || (RESIZED.test(t) || MAKE_SIZE.test(t)) && KEEPS_SIZE(m) && !['physique', 'wheel', 'part', 'wear', 'hair', 'distance', 'statue'].some(k => (m.get(k) || 0) >= 1) && !m.question && !/\b(?:toy|model|figure|statue|picture|poster) (?:car|of)\b/.test(t),
    why: 'people, animals and vehicles keep their size: the game takes a size only for objects',
    near: ['Entity.appearance', 'wardrobe.body', 'spawn.model'], say: 'an object takes any size up to 20 times (entity.appearance({ scale }): a statue, a prop), and a body its shape (ped.setBody)' },
  { name: 'a character\'s own voice for new words',
    when: (t, m) => /\b(?:say|says|speak|speaks|read|reads)\b.*\b(?:my|this|own|any|custom)\b.*\bin (?:his|her|their|its|jasons?|lucias?) (?:real |own |actual |true )?voice\b/.test(t) || /\b(?:real|own|actual|original|true|his|her) voice\b/.test(t) && (/\b(?:my (?:text|words|sentence|line|script)|this (?:text|sentence|out|line)|what i (?:type|write|typed|wrote)|any (?:text|sentence)|anything|custom|read (?:this|it|out))\b/.test(t)) || /\b(?:clone|copy|imitate|fake|deepfake) (?:\w+ ){0,3}voice\b/.test(t) || /\bai voice of\b/.test(t) || /\b(?:sounds?|exactly) like the (?:\w+ )?actors?\b/.test(t),
    why: 'nobody in the game can speak new words in their own voice: only the lines that were recorded exist in it',
    near: ['Ped.say', 'Ped.speak', 'sound.play'], say: 'ped.say speaks any sentence with a computer voice at their mouth, ped.speak plays a recorded line, sound.play a sound file of yours on them' },
  { name: 'using the phone',
    when: t => /\b(?:real|actual) (?:phone|cell|mobile|number)\b/.test(t) || /\b(?:send|write|text)\b.*\b(?:text message|phone message|sms|text|message|dm) (?:to|for)\b(?! me\b)/.test(t) || /^(?:please |can you )?text (?:my (?:girlfriend|boyfriend|friend|mother|mom|brother|sister|boss|wife|contact)s?|him|her|them|lucia|jason)\b/.test(t) || /\bsend (?!me\b)(?:\w+ ){1,2}a (?:text|message|sms|phone message|text message)\b/.test(t) || /\b(?:call|phone|ring|dial) (?!me\b|the cops|the police|police|cops|a taxi|a cab|an? ambulance|for\b|it\b|this\b|a \w+ ?(?:function|native)|native)(?:up )?(?:\w+ ){1,2}(?:on (?:the|my|his|her) (?:phone|cell|mobile)|by phone|up)\b/.test(t) || /\b(?:phone|ring|dial) (?:my (?:friend|mother|mom|brother|sister|boss|girlfriend|boyfriend|wife|contact)s?|him|her|them|lucia|jason|someone|somebody)\b/.test(t) || /\b(?:make|start) a (?:phone|video) call\b/.test(t) || /\b(?:answer|pick up) the phone\b/.test(t) && !/\b(?:what happens|what if|if i (?:dont|do not|never))\b/.test(t),
    why: 'the phone of the game can only be read: no call sends a message or makes a phone call',
    near: ['story.phone', 'Ped.say', 'me.press'], say: 'story.phone reads the messages there are; for a scene, a person can hold a phone (ped.hand) and speak (ped.say)' },
  { name: 'snow',
    when: t => /\b(?:snow|snowy|snowing|snowfall|blizzard|snowstorm)\b/.test(t) && !/\b(?:leopard|globe|mobile|board|man|ball|white|effect|particles?)\b/.test(t),
    why: 'none of the game\'s 168 kinds of weather has snow, and nothing lays it on the ground',
    near: ['fx.play', 'game.weather'], say: 'HAIL is the nearest weather (game.weather("HAIL")), and fx.play("snow") lets flakes fall at one place' },
  { name: 'gravity of the whole world',
    when: t => /\bgravity\b/.test(t) && /\b(?:moon|mars|space|world|low(?:er)?|less|half|weak(?:er)?|zero|everywhere|everything|no)\b/.test(t) && !/\b(?:car|truck|bike|him|her|them|this|that)\b/.test(t),
    why: 'the gravity of the whole world stays as it is: the game takes the order for another level and everything falls as fast as before',
    near: ['Entity.gravity', 'Entity.push', 'world.slowMotion'], say: 'one thing, car or person at a time can be made weightless (entity.gravity(false)), and pushed up (entity.push)' },
  { name: 'sending things out of the game',
    // "Save it so I can send it to my mates": the user does the sending, and a file is all that is asked for.
    when: t => !/\bso (?:that )?i can (?:send|post|upload|share|show)\b/.test(t) && (/\b(?:send|post|upload|export|publish|share|mail|email|stream|livestream|tweet)\b.*\b(?:e ?mail|inbox|(?:family |my |our |the )?group ?chat|youtube|instagram|tiktok|twitch|twitter|discord|whatsapp|facebook|channel|online|internet|social media|to my (?:gran|grandma|nan|mom|mum|dad|brother|sister|friend|mate|cousin)\w*)\b/.test(t) || /\b(?:spotify|apple music|smart (?:lights?|home|bulbs?)|philips hue|alexa)\b/.test(t)
      || /\b(?:3d print(?:er)?|to (?:my|the) printer|print (?:it|this|that) out|my real (?:phone|life|house|room|bank|car)|(?:the|call|order|get) (?:me )?(?:the |a |some )?real (?:police|cops|pizza|food)|living room lights)\b/.test(t) && !/\blike (?:my|the|a) real\b|\b(?:look|looks|as) (?:\w+ ){0,3}(?:my|the|a) real\b/.test(t) || /\b(?:phone|call|ring|text|tell) my real (?:mum|mom|dad|mother|father|wife|husband|boss|friend|brother|sister)\b|\btv (?:station|channel)s?\b.*\b(?:schedule|broadcast)\b/.test(t)),
    why: 'nothing here reaches other programs, accounts or devices',
    near: ['capture.clip', 'shot', 'sound.play'], say: 'a clip or a picture is a file on this computer, whose path the answer gives, to send by hand; sound.play plays music files of the user\'s own in the game' },
  { name: 'a video of what is already over',
    when: t => /\b(?:record|save|clip|capture|film|get|keep)\b.*\b(?:last|past|previous) (?:\w+ )?(?:seconds?|minutes?)\b|\b(?:last|past) (?:\w+ )?(?:seconds?|minutes?)\b.*\b(?:save it|record it|clip it|get that|recorded)\b/.test(t) && !/\bfor the last\b/.test(t),
    why: 'nothing is recorded before it is asked for, so what has already happened is not on video',
    near: ['capture.clip', 'game.snapshot', 'events.recent'], say: 'from now on capture.clip records, the scene can be played again and filmed (film.shoot), and events.recent says what happened' },
  { name: 'smells and touch',
    when: t => /\b(?:smell|smells|scent)\b.*\b(?:like|of)\b/.test(t) && /\b(?:make|let|game|room)\b/.test(t),
    why: 'a game gives picture and sound, nothing else',
    near: ['sound.play', 'fx.play', 'game.weather'], say: 'the sound of the sea (sound.play), mist and spray (fx.play) and the weather (game.weather) bring a place nearer' },
  { name: 'the map of another game',
    when: t => /\b(?:map|world|city|house|mansion)\b.*\b(?:gta ?(?:5|v|4|iv|3|iii|san andreas)|los santos|liberty city|san andreas)\b|\b(?:gta ?(?:5|v|4|iv)|los santos|liberty city|san andreas)\b.*\b(?:map|visit|drive|fly|go)\b|\b(?:visit|drive to|fly to|go to|take me to) (?:los santos|liberty city|san andreas)\b/.test(t) && !/\b(?:how|compared?|than|bigger|versus|vs)\b/.test(t),
    why: 'this game has the state of Leonida only: no other city or map is in its files',
    near: ['me.goto', 'facts.query', 'prefab.build'], say: 'every place of Leonida can be gone to (me.goto; facts.query("place") lists them), and a building can be put together from props (prefab.build)' },
  { name: 'another story',
    when: t => /\b(?:change|rewrite|alter|make|different|new)\b.*\b(?:ending|end of the (?:story|game))\b/.test(t) || /\bstart (?:a |over with a )?new (?:game|story|playthrough)\b/.test(t),
    why: 'the story\'s own scenes and endings are fixed, and no call starts a new game',
    near: ['story.jump', 'story.flow', 'story.start'], say: 'story.jump goes to any beat there is, story.start begins an offered mission, and a scene of your own can be staged with people, camera and spoken lines' },
  { name: 'faster than real time',
    when: t => /\b(?:game|everything|world)\b.*\b(?:1[1-9]\d|[2-9]\d\d|\d{4}) ?(?:%|percent)/.test(t) && /\bspeed\b/.test(t) || /\b(?:game|world|time|everything) (?:at|on|in) (?:double|triple|twice|two times|three times|\d+ ?x|\d+ times) (?:the |normal )?speed\b/.test(t) || /\b(?:run|speed|play|make|let)\b.*\b(?:game|everything|world|time|whole thing)\b.*\b(?:double|twice|triple|two times|three times|\dx|faster than (?:normal|real)|fast forward)\b/.test(t) && !/\bclock\b|\bday\b|\bnight\b/.test(t) || /\bspeed(?:ing)? (?:up )?(?:the )?(?:whole )?game(?: speed)?(?: up)?\b/.test(t) || /\bfast forward\b/.test(t) || /\btime ?lapse\b/.test(t) && /\bgame speed\b/.test(t),
    why: 'the game runs at its own speed or slower (world.slowMotion takes 0.05 to 1), never faster',
    near: ['world.slowMotion', 'game.clock', 'film.shoot'], say: 'the time of day can be moved on (game.clock), and a video made of single frames can play faster (film.shoot)' },
  { name: 'talking to the people of the game',
    when: t => /\b(?:my|own|real|actual|with a|through the|into the|via) (?:\w+ )?(?:microphone|mic)\b/.test(t) && /\b(?:talk|speak|answer|answers|listen|hear|voice|reply|respond|chat)\b/.test(t),
    why: 'nothing here listens to a microphone, and people of the game answer nobody by themselves',
    near: ['Ped.say', 'hud.ask', 'game.when'], say: 'you can write what is said and have it spoken at their mouth (ped.say), let the player choose an answer on the screen (hud.ask), and let something happen on it (game.when)' },
  { name: 'skill levels',
    when: t => /\b(?:skills?|stats?|abilit(?:y|ies)|level|xp|experience points?|stamina|lung capacity)\b/.test(t) && !/\b(?:infinite|unlimited|endless|never|refill|restore|full|max out) (?:\w+ ){0,3}stamina\b(?! skill)|\bstamina\b.*\bmax (?:it|that) out\b/.test(t) && /\b(?:max|maximum|maxed|raise|increase|level up|improve|full|more|better|100|upgrade|set|give me|unlock)\b/.test(t) && /\b(?:stamina|shooting|driving|flying|stealth|strength|lung|swimming|my|character|player|jason|lucia|all|xp)\b/.test(t) && !/\b(?:wanted|weapon|gun|car|vehicle|story|save|police|star|status|native|water|noise|sound)\b/.test(t),
    why: 'GTA VI has no skill levels of the player that could be set',
    near: ['Entity', 'me.heal', 'Vehicle.handling'], say: 'what a skill would give can often be had directly: no damage (me.invincible), health (me.heal), a car that handles better (vehicle.handling), steadier guns (weapons.stats)' },
  { name: 'more people or vehicles than fit',
    when: (t, m) => { const n = Math.max(0, ...(t.match(/\b\d[\d,.]*\b/g) || []).map(x => +x.replace(/[,.](?=\d{3})/g, '')), /\ba thousand\b|\bthousands\b|\ba million\b|\bmillions\b/.test(t) ? 1000 : 0, /\bhundreds\b/.test(t) ? 200 : 0);
      return n >= 150 && !m.question && (m.has('person') || m.has('vehicle') || m.has('animal')) && !['money', 'distance', 'dimension', 'price', 'speed', 'picture', 'video', 'ammo'].some(k => m.has(k)) && !/\b(?:traffic|population|meters?|metres?|km|kmh|mph|degrees|seconds|hp|horsepower|dollars|bucks|health|frames?|percent|kg|nm|m)\b/.test(t) && /\b(?:spawn|people|cars|cops|zombies|men|women|peds|npcs|soldiers|vehicles|dogs|animals|dancers|guards|tanks|bikes|trucks)\b/.test(t); },
    why: 'there is room for about 120 people and 98 vehicles made by a script at a time',
    near: ['spawn.peds', 'game.limits', 'world.population'], say: 'spawn.peds makes as many as fit in one call, game.limits says how many that is now, and world.population raises the crowd the game makes itself' },
  { name: 'solid shapes of your own',
    when: t => MODEL.test(t) && (/\b(?:solid|collisions?|collide|physical|hitbox|walkable|bump into|physics)\b/.test(t) || /\b(?:stand|walk|climb|drive|sit) (?:up )?(?:on|onto|over|against)\b/.test(t)) && !/\bwalk (?:around|to)\b/.test(t),
    why: 'a 3D shape of your own is only seen: it has no collision, so nobody can stand on it or bump into it',
    near: ['mesh.spawn', 'spawn.model', 'prefab.build'], say: 'put a prop of the game of about that size at the same place and make it invisible (entity.appearance({ visible: false }) keeps its collision)' },
  { name: 'beards and make-up on people of the street',
    when: (t, m) => /\b(?:beards?|mustaches?|moustaches?|facial hair|goatee|stubble|make ?up|lipstick|eyeliner|mascara)\b/.test(t) && m.has('person') && !/\b(?:jasons?|lucias?|me|my|myself|player|which|who|find|has|with a beard|off|remove|shave)\b/.test(t) && !m.question,
    why: 'the game refuses beards and make-up from its catalog on anybody but Jason and Lucia',
    near: ['looks.query', 'looks.find', 'wardrobe.wear'], say: 'somebody who has one already can be found (looks.find) and spawned; Jason and Lucia do take them (wardrobe.wear)' },
  { name: 'other machines',
    when: t => /\b(?:ps ?[45]|play ?station(?: \d)?|xbox(?: series| one)?|nintendo|switch 2|steam deck|geforce now|mac(?:book| ?os)?|linux|iphone|android|console)\b/.test(t) && /\b(?:work|works|run|runs|use|install|play|support|supported|available|possible|have|get|on)\b/.test(t) && !/\b(?:spawn|prop|put|place|controller|pad|hold|button|log|debug)\b/.test(t),
    why: 'Auteur needs the one build of the game it was made for, on a Windows computer with its launcher',
    near: ['game.build', 'setup.get'], say: 'game.build() says which build runs and what works on it' },
  { name: 'the colour of woven clothes that are worn',
    when: (t, m) => /\b(?:any|own|custom|exact|my|this|#[0-9a-f]{6}|rgb)\b.*\bcolou?r\b|\bcolou?r\b.*\b(?:of my own|i want|#[0-9a-f]{6}|rgb)\b|#[0-9a-f]{6}/.test(t) && /\b(?:shirt|sweater|pullover|jumper|jacket|trousers|pants|jeans|dress|skirt|hoodie|clothes|clothing|coat|suit|socks|scarf)\b/.test(t) && m.has('wear'),
    why: 'woven clothes that somebody wears cannot be given a color of your own: the game has them only in the colors of its catalog',
    near: ['wardrobe.wear', 'wardrobe.find', 'Entity.setMaterial'], say: 'wardrobe.find lists the pieces by color and wardrobe.wear puts the nearest one on; skin, shoes and props do take any color (entity.setMaterial)' },
];
// The limit a request runs into: { name, why, near, say }, or null. For a request of several steps, ask for each.
export function cannot(text) {
  const t = spelledOut(text).trim(), m = ideas(text);
  if (!t) return null;
  const hit = LIMITS.find(l => l.when(t, m));
  return hit ? { name: hit.name, why: hit.why, near: hit.near, say: hit.say } : null;
}
export const limitNames = LIMITS.map(l => l.name);
