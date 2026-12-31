// What a goal asks for, read as labels and constraints rather than as one category.
//
// "spawn six guards in uniform in a line facing me, never flee" is not "a spawn request": it is spawn + formation
// + looks + facing + calm, with a count (6), a formation (line), a facing target (me) and a look filter
// ("in uniform"). Every label that applies is kept, each with the engine call that does it directly, so help
// answers with the whole plan instead of the first keyword it met.
//
//   readIntents(goal)  -> { tags, constraints, parts: [{ text, tags }], multi }
//   planFor(goal)      -> { tags, constraints, steps: [{ tag, hint, apis }], apis, sketch }
//   decomposeGoal / intentHint: the earlier interface, kept for callers that use it (now multi-label).
//
// The hints name the language's own calls (lang/api.mjs).

const RANGE_GUARD = /\b(?:between|from)\s+[^\s,.;]+\s+and\s+[^\s,.;]+/gi;
const NUMBER_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, dozen: 12, twenty: 20, thirty: 30, forty: 40, fifty: 50, hundred: 100 };
const VEHICLE_WORDS = /\b(?:car|cars|vehicle|vehicles|bike|bikes|motorcycle|motorcycles|truck|trucks|plane|planes|jet|jets|airliner|helicopter|helicopters|chopper|boat|boats|tank|tanks|van|vans|bus|buses|ride|scooters?|scootmobiles?|mopeds?|quads?|atv|bicycles?|cranes?|trailers?|trains?|jet ?skis?|yachts?|limos?|taxis?|cabs?)\b/;
const PEOPLE_WORDS = /\b(?:ped|peds|people|person|npc|npcs|dancers?|strippers?|guards?|bodyguards?|cops?|girls?|guys?|men|women|man|woman|characters?|actors?|crowd|cast|animals?|dogs?|cats?|mandys?|jasons?|lucias?|clones?|copies)\b/;

// One entry per label. re: what in the goal means it. apis: the calls that do it. hint: one line, engine first.
// Order is the order a script does them in.
const TAGS = [
  { tag: 'switch', re: /\b(?:switch(?:ing)? (?:to|from|me|protagonists?|characters?)|swap (?:to|me|protagonists?|characters?)|(?:play|spawn me|control|be) as (?:the real )?(?:jason|lucia)|other protagonist|real (?:jason|lucia)|protagonist)\b/,
    apis: ['me.switchTo'],
    hint: c => 'me.switchTo(' + (c.who ? JSON.stringify(c.who) : '"Jason" | "Lucia"') + ') is the real protagonist switch (the story character, at your spot): not a model change.' },
  { tag: 'become', re: /\b(?:turn (?:me|myself) into|become|make me (?:look like |into )?|look like|model changer|change (?:my )?model|dress(?:ed)? (?:me )?(?:up )?as)\b/,
    apis: ['Ped', 'looks'],
    hint: () => 'To look like someone: me.wearLook(index, donorModel) wears that model\'s Look on the player directly (looks.list(model) lists them); facts.query("ped", { query }) finds the model. me.switchTo() is for Jason/Lucia themselves.' },
  { tag: 'teleport', re: /\b(?:teleport|tp|warp|goto|go to|take me to|bring me to|put me (?:at|on top of|back at))\b/,
    apis: ['me.goto', 'me.teleport'],
    hint: () => 'me.goto(placeName, { arrive: "auto" | "inside" | "street" | "roof" | "under" | "behind" | "aboard", with: people }) lands at the place\'s entrance by default and says which surface it chose; me.teleport([x, y, z?], { layer }) picks a layer by height (world.surfaces(pos) lists the layers there). Both hold until the world is loaded, report a fall and roll back; a vehicle you are in comes along.' },
  { tag: 'spawn', re: /\b(?:spawn(?:ing|ed)?|summon|create|bring in|populate|generate|place \d+|put \d+|add \d+|line up|get me (?:all|every|\d+)|give me \d+)\b/,
    apis: c => (c.subject === 'vehicle' ? ['spawn.vehicle'] : c.count > 1 || c.formation || c.plural ? ['spawn.peds'] : c.subject === 'ped' ? ['spawn.ped', 'spawn.peds'] : ['spawn.vehicle', 'spawn.ped', 'spawn.model']),
    hint: c => (c.subject === 'vehicle'
      ? 'spawn.vehicle(what, { at, heading, inside }) creates it through the engine; facts.query("vehicle", ...) picks the model.'
      // What is to be spawned was not said in a word this knows: it can be any of the three, and the data says which.
      : c.subject !== 'ped' && !(c.count > 1 || c.formation || c.plural)
      ? 'spawn.vehicle(what) for a vehicle, spawn.ped(what) for a person or animal, spawn.model(name) for a prop: facts.find(words) says which kind the thing is (it takes partial matches) and gives the record to pass. With no at, a spawn is put where there is room near the player.'
      : `spawn.peds(modelOrList, ${c.count || 'count'}, { formation, spacing, facing, hold }) creates the whole cast in one call and returns a Group${c.count > 64 ? ' (' + c.count + ' is fine: created in batches, laid out as one formation)' : ''}; facts.query("ped", { query }) finds models.`) },
  { tag: 'formation', re: /\b(?:in a (?:line|row|grid|circle|ring|arc|semicircle|queue)|line|row|rows|grid|circle|ring|arc|semi-?circle|formation|shoulder to shoulder|side by side|single[- ]file|lined? up|queue|spaced|apart)\b/,
    apis: ['spawn.peds', 'Group'],
    hint: c => `Formation is an option, not a loop: { formation: "${c.formation || 'line'}"${c.spacing ? ', spacing: ' + c.spacing : ', spacing'} } on spawn.peds, or group.layout({ formation, spacing, at, heading }) for peds that already exist.` },
  { tag: 'looks', re: /\b(?:looks?|variants?|bare[- ]?chested|topless|shirtless|appearance|outfit variants?|same outfit|different outfits?|wearing|dressed in|in (?:a |her |his |their )?(?:bikini|underwear|lingerie|uniform|suit|swimsuit))\b/,
    apis: ['looks', 'Ped'],
    hint: () => 'A model\'s variants are Looks: looks.list(pedOrModel) lists them with what each wears, looks.query(pedOrModel, { has: ["hat"], lacks: ["glasses"] }) picks by pieces, looks.find({ has, lacks }) finds the characters that have such a Look; ped.wearLook(index) wears one.' },
  { tag: 'strip', re: /\b(?:undress(?:ed|ing)?|naked|nude|take (?:it |them |everything )?off|taking off|without (?:any )?cloth\w*|no cloth\w*|cloth(?:es|ing) (?:off|removed)|remove (?:all )?(?:the |their |her |his |my )?cloth\w*|strip (?:them|her|him|me|all|every\w*|the)|stripped)\b/,
    apis: ['metaped'],
    hint: () => 'metaped.strip(pedOrGroupOrList) (or group.strip() / ped.strip()) removes clothing by handle, many peds in one settled call; metaped.policy(ped, { stayUndressed }) keeps it.' },
  { tag: 'body', re: /\b(?:body (?:shape|slider\w*|type|fat|muscle)|sliders?|muscle|physique|breasts?|butt|curv\w+|slim|skinny|buff)\b/,
    apis: ['Ped'],
    hint: () => 'ped.body() reads the body-shape controls of any ped and ped.setBody({ control: value }) sets them (the player too: me.setBody).' },
  { tag: 'calm', re: /\b(?:never (?:flee\w*|run\w*|scared|leave|react|attack)|(?:don'?t|do not|won'?t|not|no|without) (?:flee\w*|run(?:ning)?(?: away)?|scared|react\w*|panic\w*|attack\w*|mov\w+)|stay (?:calm|put|in place|there|still)|keep (?:them|her|him|it) (?:calm|still|there|in place)|calm|stand still|hold (?:still|position|their position)|frozen|freeze|not hostile|non-?hostile|peaceful|passive|ignore me)\b/,
    apis: ['Ped', 'Group'],
    hint: () => 'ped.hold() / group.hold() (or hold: true at spawn) blocks flee and combat reactions, keeps the task and freezes in place; ped.release() undoes it. One call, no per-frame native loop.' },
  { tag: 'face', re: /\b(?:fac(?:e|es|ing)(?! paint| mask)|look(?:ing)? at|turn(?:ed|ing)? (?:to|toward|towards|around)|toward(?:s)? me|same (?:way|direction)|heading|pointing (?:at|toward|towards))\b/,
    apis: ['Ped', 'Group'],
    hint: c => `ped.face(${c.facing === 'me' ? 'me' : 'target | degrees'}) / group.face(...) (or facing at spawn) turns them; entity.face(target) and spawn.model(name, { facing }) turn a prop by its real front (a screen, a seat), entity.front() says which side that is; headings in the language are DEGREES. The raw natives (SET_/GET_ENTITY_HEADING, GET_GAMEPLAY_CAM_ROT) are RADIANS: native.info(name) shows the unit.` },
  { tag: 'heal', re: /\b(?:heal|full health|restore (?:my )?(?:health|vitals)|revive)\b/,
    apis: ['me.heal'],
    hint: () => 'me.heal() restores health and vitals directly and keeps clothes and appearance.' },
  { tag: 'stats', re: /\b(?:max(?:ed)? stats|stats|stamina|god ?mode|invincib\w+|abilities|unlimited (?:ammo|stamina|focus))\b/,
    apis: ['Entity'],
    hint: () => 'entity.invincible(true) / setHealth work on any entity by handle, the player included (me). GTA VI has no skill-stat sliders.' },
  { tag: 'weapons', re: /\b(?:weapons?|guns?|loadout|ammo|explosives?|rifles?|pistols?|shotguns?|smgs?|snipers?|launchers?|rpg|armed|bombs?|grenades?|stick(?:y|ies)|molotovs?|kni(?:fe|ves)|throwables?|\bar\b)\b/,
    apis: ['me.give', 'facts.query'],
    hint: () => 'me.give(weapon) / ped.give(weapon) by name or record answers with what was read back (carried, equipped, ammo before and after, what was swapped out); me.ammo(weapon) reads it again; facts.query("weapon", ...) lists shop items and "weapontype" the engine figures. The player carries at most two long guns: a third replaces one.' },
  { tag: 'activity', re: /\b(?:lap ?dance|private dance|dance|dancing|animations?|anim|anims|animscenes?|anim ?scenes?|emotes?|scenarios?(?! scripted)|pose|posing|activity|activities|perform\w*|sit(?:ting)?|lean(?:ing)?)\b/,
    apis: ['anim.perform', 'anim.play', 'anim.sequence', 'anim', 'scripts.search'],
    hint: () => 'anim.perform(ped, words) finds and checks a clip. anim.play(ped, dict, clip) plays an exact match. anim.sequence directs several actors. anim.resolve(query) also finds scenarios. game.routes(words) finds deeper script examples.' },
  { tag: 'camera', re: /\b(?:screenshots?|shots?|pictures?|photos?|camera|close-?up|zoom|focus on|film|frames?|multiple angles|multi-angle)\b/,
    apis: ['shot', 'cam', 'cam.inspect', 'capture.observe'],
    hint: () => 'shot({ focus: entityOrGroup, distance }) frames one picture and restores the view. cam.inspect(subject, { planOnly: true }) samples angles without moving the camera; use { pictures: true } for actual views. capture.observe({ frames: 2 }) compares fresh pixels, not what caused a change. Use a timeline for motion.' },
  { tag: 'sequence', re: /\b(?:rehears(?:e|al|ing)|cue sheet|fly-?by|fly-?through|fly (?:around|over|past)|orbit(?:s|ing)?|pan(?:s|ning)?|dolly|tracking shot|camera (?:move|path|sweep|pan|orbit|follow)\w*|move the camera|cinematic|cut-?scenes?|sequence|timeline|key-?frames?|scripted (?:scene|scenario|sequence|event)|choreograph\w*|slow(?:ly)? (?:circle|rotate|zoom|move)\w*|over \d+ (?:s|sec|seconds?)|\d+[- ]?(?:s|sec|seconds?)\b(?: long)?|every frame|spin(?:s|ning)?|follow(?:s|ing)? (?:me|the|it|him|her))\b/,
    apis: ['timeline', 'anim.rehearse', 'anim.sequence', 'controller', 'cam'],
    hint: () => 'anim.rehearse({ actors, cues, duration }) checks scheduling offline; anim.sequence runs the cast with checkAt times in seconds. Use timeline(...) for timed motion: camera tracks (keyframed position, target or rotation, field of view, with easing, cuts, following an entity), entity tracks (position, rotation, attachment offset, any number a native takes such as scale or alpha), cues at a time or on a condition, and it restores what it took over. controller(...) is a behaviour computed every frame ("6 m behind the car and 2 m up"). Never drive a camera or a motion with sleep loops from outside.' },
  { tag: 'record', re: /\b(?:video|record(?:s|ed|ing)?|clip|film(?:ed|ing)?|footage|mp4|movie|sound|audio|listen|contact sheet|show me (?:how|what) it (?:looked|looks)|what (?:it|that) looked like)\b/,
    apis: ['capture.clip', 'capture.sheet', 'capture.sound', 'shot'],
    hint: () => 'capture.clip({ seconds }) records an MP4 with game sound. A scene with actors, a camera move and lines is film.take(shot), tried first with film.rehearse(shot). To direct during recording, use const take = await capture.start() and await capture.stop(take.clip) in finally. capture.sheet({ frames, everyMs }) shows motion in one picture; capture.sound() records audio alone; shot() takes a still.' },
  { tag: 'build', re: /\b(?:made (?:out )?of|out of|build(?:ing)? (?:me )?(?:a|an|the)\b|construct\w*|assembl\w+|contraption|attach(?:ed|ing|es)?|mount(?:ed|ing)?|stick (?:it|them|a|an)|weld\w*|stack(?:ed|ing)?|on top of (?:the|a|my|each)|scal(?:e|ed|ing)(?: (?:it|them|down|up))?|bigger|smaller|giant|huge|tiny|miniature|shrink\w*|enlarge\w*|transparent|see-?through|invisible|ghost(?:ly)?)\b/,
    apis: ['prefab.build', 'prefab.parts', 'Assembly', 'Entity.attachTo', 'Entity.appearance'],
    hint: () => 'prefab.parts({ size, material }) finds candidate models by estimated box size in metres and material clues. Pass the selected .part in the parts array of prefab.build({ root, parts }) for one Assembly. Parts can have offset, rot in degrees, scale, alpha, tint, a bone or a layout against a parent face. Check the assembly report and a picture. For one entity: entity.attachTo(parent, { offset, rot, bone }) and entity.appearance({ scale, alpha, visible, collision, tint }).' },
  { tag: 'paint', re: /\b(?:paint(?:ed|ing|job)?|respray|recolou?r\w*|colou?r(?:ed|s)?|tint(?:ed|s|ing)?|(?:hot |neon |bright |dark |light )?(?:pink|red|blue|green|yellow|orange|purple|black|white|gold|silver|chrome)\b(?= |$)|wheels|rims|spoiler|livery|liveries|bodykit|body kit|customi[sz]e\w*|mod(?:s|ded|ify)? (?:the|my|a|this) (?:car|vehicle|bike))\b/,
    apis: ['Vehicle.paint', 'Entity.color', 'Vehicle.windowTint', 'Vehicle.customs', 'Entity.appearance'],
    hint: () => 'On a vehicle: vehicle.paint(colour) takes a name, hex or RGB and fits the nearest paint of the game\'s catalogue (it says which and how far off; { exact: true } gives the body that very RGB), vehicle.windowTint(...), vehicle.wheels / fit / applyPreset, and vehicle.customs() lists everything that can be changed on that vehicle. On anything else: entity.color("dark green") gives any colour and keeps its grain, weave, holes and gloss; entity.appearance({ alpha, lights }) for the rest.' },
  { tag: 'again', re: /\b(?:the (?:car|ped|one|thing|vehicle|bike|guy|girl|npc|prop|object)s? (?:i|we|you) (?:just )?(?:spawned|made|created|built|placed|had)|(?:i|we|you) (?:spawned|made|created|built) (?:earlier|before)|earlier|previous(?:ly)?|from before|that (?:same )?(?:car|ped|vehicle|one)|the same (?:car|ped|vehicle|one)|my last (?:car|vehicle|spawn)|still there|what did (?:i|we|you) (?:spawn|make))\b/,
    apis: ['entity', 'world.find', 'state'],
    hint: () => 'A script\'s variables end with it, the world does not: world.find({ kind: "vehicle", limit: 1 }) is the newest thing of that kind Auteur created, world.find({ tag }) / entity("name") find what a script named or tagged (await car.name("getaway") when you make it), state.get / state.set keep values between scripts. Never spawn a replacement for something that still exists.' },
  { tag: 'speech', re: /\b(?:say(?:s|ing)?|speak(?:s|ing)?|talk(?:s|ing)?|voice(?: lines?)?|speech|dialogue|shout(?:s|ing)?|yell(?:s|ing)?|scream(?:s|ing)?|greet(?:s|ing)?|insult(?:s|ing)?)\b/,
    apis: ['Ped.say', 'Ped.speak', 'capture.sound'],
    hint: () => 'ped.speak(cue) plays one of the game\'s own recorded lines (a cue is a hash; scripts.callers("PLAY_PED_AMBIENT_SPEECH_NATIVE") shows which the game uses where) and says whether the voice has it and whether the ped spoke. For words of your own use ped.say("..."): a computer voice, heard at the ped, not the character\'s own. capture.sound() records what was said.' },
  { tag: 'surface', re: /\b(?:roof(?:top)?s?|inside|interior|indoors|entrance|entry|front door|lobby|floor|storey|story|level \d+|street level|ground level|top of|on top|upstairs|downstairs|basement)\b/,
    apis: ['me.goto', 'world.surfaces', 'world.interior'],
    hint: () => 'Which layer matters: me.goto(place, { arrive: "inside" | "street" | "roof" }) chooses it (the default is the place\'s entrance), world.surfaces(pos) lists every layer over a point (roof, floors of an interior, street, water) with heights, and place records carry entrance, inside and floors where the game\'s files gave them.' },
  { tag: 'everyone', re: /\b(?:every(?:one|body)|every (?:ped|person|car|vehicle|npc)|all (?:the )?(?:peds|people|cars|vehicles|npcs|objects|entities)|whole (?:map|city|world)|entire (?:map|city|world)|pools?|around me|nearby)\b/,
    apis: ['world.scan', 'world.pools'],
    hint: () => 'world.scan({ radius }) reads everything the AI knows nearby in one frame; world.pools() walks the engine\'s own entity pools when the addon has them (it says so when it does not). Act on many with native.batch([...]).' },
  { tag: 'together', re: /\b(?:shak(?:e|es|ing) (?:each other'?s? )?hands?|hand ?shakes?|hugs?|hugging|embrac(?:e|es|ing)|high[- ]?fives?|fist[- ]?bumps?|greet(?:s|ing)? (?:each other|one another)|(?:two|both|2) (?:peds?|people|characters|actors|npcs|men|women|guys) [^.]{0,40}(?:together|each other|one another))\b/,
    apis: ['anim.pair', 'shot'],
    hint: () => 'anim.pair(a, b, "handshake") does the whole thing in one call: it finds the game\'s own two-person clip pair for the words, stands b in front of a at the distance the clips need, starts both halves in the same frame and measures whether their right hands met (value.contact: minM, heldMs; state "verified" only when they did). { picture: true } takes a picture of both the moment the hands meet. The two: spawn.ped(model, { at, hold: true }) twice, or two of world.peds(r, { human: true }). Playing the two clips yourself with anim.play or anim.sequence needs the spacing the clips were made for (about 1.25 m for the greeting handshake); at another spacing the hands miss.' },
  { tag: 'street', re: /\b(?:(?:on|along|down|in) (?:this|the|that|my|our) (?:street|road|block|avenue|highway)|this (?:street|road)|which (?:street|road)|street name|same (?:street|road))\b/,
    apis: ['world.street', 'world.vehicles'],
    hint: () => 'world.vehicles(radius, { street: true }) gives the vehicles on the street the player is on (the same street id, within 12 m of the road line; { street: { marginM } } widens it to the lots beside it). world.street() says which street that is (the game gives an id, not a readable name), whether the point is on the carriageway and where the nearest road node is; where there is no street it says so, and the vehicle filter throws rather than guess.' },
  { tag: 'spatial', re: /\b(?:in (?:the )?(?:shot|frame|view)|on screen|(?:is|are) (?:it|they|the \w+) (?:visible|in (?:shot|frame|view))|how (?:big|large|tall|wide|long|high|deep)|size of|dimensions?|bounding box|bounds|extents?|which (?:side|way) is (?:the )?(?:front|back|top)|front of|back of|rear of|left of|right of|next to|in front of|behind|above|below|beside|distance between|how far (?:apart|from)|relative to)\b/,
    apis: ['spatial.box', 'spatial.inShot', 'spatial.relation', 'spatial.axes', 'spatial.regions'],
    hint: () => 'spatial.box(entity) gives model dimensions in metres. spatial.axes(entity) gives right, forward and up; spatial.regions(entity) gives one box per material (glass, paint), which { confirm: true } checks against the picture. spatial.inShot(entity) reports on-screen status and estimates framing from the unscaled box, not visible mesh pixels. spatial.relation(a, b) compares boxes.' },
  { tag: 'placement', re: /\b(?:fit (?:a |an |the |it |them )?\w+ (?:to|into|in|on|onto|against)|(?:put|place|attach|stick|mount|snap|align)(?: \w+){0,4} (?:to|on|onto|against|at) the (?:front|back|rear|top|side|left|right|wall|roof|floor|ground)|align(?:ed|ing)?|snap(?:ped|ping)? (?:to|it|them|onto)|flush (?:with|against)|around (?:the|it|him|her|me)|arrange (?:\w+ )?around)\b/,
    apis: ['place.fit', 'place.align', 'place.snap', 'place.around', 'place.undo'],
    hint: () => 'place.fit(child, parent, { face }) fits model boxes; place.align keeps the original size by default. place.snap(child, point) positions the origin; place.snap(child, bone, { parent }) targets a bone. place.around(parts, parent) checks placed parts after assembly. Read state and measurements; await place.undo(token) in the same script to restore.' },
  { tag: 'verify', re: /\b(?:check (?:it|that|if|whether)|verify|make sure|did (?:it|that) work|(?:it|that) worked|fix (?:it|that)|correct (?:it|that)|if (?:it|that) (?:failed|didn'?t)|expect(?:ed|ation)?|try again|retry)\b/,
    apis: ['intent.expect', 'intent.correct', 'intent.journal'],
    hint: () => 'await intent.expect([{ name, read, want }]) checks each observation. Add fix to failing checks for intent.correct(spec, { keepBest: true }); record each change in the supplied journal before making it. Inspect rounds and rollback failures. Only supplied checks count.' },
  { tag: 'undo', re: /\b(?:undo(?: (?:that|it|the last|last))?|revert|roll ?back|take (?:that|it) back|put (?:it|that|them) back|go back to how it was)\b/,
    apis: ['intent.journal', 'place.undo'],
    hint: () => 'intent.journal() creates a journal; intent.journals() lists open ones with records. Use await intent.undo(token) for journaled changes or await place.undo(token) in the same script for placement. Check the result; a partial restore is not a pass.' },
  { tag: 'layer', re: /\b(?:upper[- ]?body|while (?:walking|running|driving|moving|sitting|standing)|(?:on|as) (?:a |an )?(?:layer|overlay)|layer(?:ed|s)?|at the same time as|on top of (?:the|his|her|their) (?:walk|movement|anim\w*)|wave while|blend(?:ed)? (?:with|over))\b/,
    apis: ['anim.layer', 'anim.layers', 'anim.stopLayer'],
    hint: () => 'anim.layer(ped, dict, clip, { layer: "upper" }) attempts an upper-body layer. Check known pairs with anim.layers(ped, [[dict, clip]]) and stop one with anim.stopLayer(ped, dict, clip). Playback does not prove which body parts moved.' },
  { tag: 'scene', re: /\b(?:anim(?:ation)? ?scenes?|game(?:'s)? (?:own )?scenes?|(?:play|do|perform|act out) (?:a |the )?(?:\w+ )?scene together|together in a scene|scene (?:with|between|for) (?:two|both|\d+)|(?:two|both|\d+) peds? (?:play|do|act)|set(?:s)? up (?:this|that|the|an?) (?:anim(?:ation)? )?scene|scene recipe|how (?:does|do) the game (?:set up|build|play|stage))\b/,
    apis: ['anim.scene.play', 'anim.scene.planCast', 'anim.scene.recipe', 'anim.scene.create'],
    hint: () => 'anim.scene.recipe(name) shows scripted setups. anim.scene.planCast(name, { roles }) checks clues before playback. For anim.scene.play(name, { roles, checkCast: true }), map each role name to its ped. Check cast.state separately from playback and release. anim.scene.create(name) gives step-by-step control.' },
  { tag: 'engine', re: /\b(?:engine (?:method|function|call)s?|call (?:an? |the )?(?:engine|game) (?:method|function)|(?:game|engine|script) methods?|scripts\.call|what is the game (?:calling|doing|running)|what(?:'s| is) (?:being )?called(?: right)? now|(?:most|top) called|hot (?:methods|functions))\b/,
    apis: ['scripts.call', 'hooks.methods'],
    hint: () => 'scripts.call(method, ...args) calls one of the engine\'s script methods directly (scripts.methods lists them where available); hooks.methods({ for }) records which engine methods the game calls right now and how often (hooks.top where available ranks them).' },
  { tag: 'discovery', re: /\b(?:native hooks?|hook(?:ing)? (?:the |a |into |up )?(?:game|natives?|functions?|scripts?)|hooks\.watch|wiretap|intercept|trace (?:the|what|which|natives?|calls?)|tracing|watch what|(?:what|which) (?:natives? )?(?:does|did|do) the game (?:call|do|run|use)|(?:which|what) natives?|reverse[- ]engineer\w*|sniff|log (?:the )?(?:calls|natives))\b/,
    apis: ['game.routes', 'hooks', 'trace', 'scripts.source'],
    hint: () => 'hooks.watch(namespacesOrNatives, { for }) records the natives the game itself calls, with arguments, while the thing happens (hooks.read() returns them); then scripts.callers(native) and scripts.source(name, { search }) show the game\'s own code for it.' },
  { tag: 'scripts', re: /\b(?:scripts?|decompil\w+|missions?|triggers?|how (?:does|do|is|are) (?:the game|gta|it|missions?)|game logic|source code|script (?:thread|vm)|threads?|what calls|callers?)\b/,
    apis: ['scripts.search', 'scripts.source', 'scripts'],
    hint: () => 'The game\'s own scripts are readable: scripts.search(words) finds them by name, by the names they use and the natives they call; scripts.source(name, { search }) reads the lines; scripts.callers(NATIVE) shows how the game passes its arguments. Live threads: scripts.threads().' },
  { tag: 'memory', re: /\b(?:memory|pointers?|address(?:es)?|offsets?|structs?|bytes|pattern scan|signature scan|aob|read (?:the )?(?:value|field|flag)s? (?:at|from)|rva|engine (?:struct|field|flag)s?)\b/,
    apis: ['mem', 'world.pools'],
    hint: () => 'mem.read(address, type) / mem.scan(pattern) / mem.module() read the game\'s memory with guarded access; mem.write needs { confirm: true }. The addon says when it was built without them.' },
];
const BY_TAG = new Map(TAGS.map(t => [t.tag, t]));
// The same hints in a line each, for a goal that carries many labels at once (help has a size limit).
const BRIEF = {
  switch: "me.switchTo(\"Jason\" | \"Lucia\"): the real protagonist switch, not a model change.",
  become: "me.wearLook(index, donorModel) wears another model's Look on the player; facts.query(\"ped\", { query }) finds the model.",
  teleport: "me.goto(place, { arrive }) lands at the entrance (or inside / street / roof) and says the surface; me.teleport([x, y, z?], { layer }); a fall is reported and rolled back.",
  spawn: "spawn.peds(models, count, opts) -> Group: any count in one call (batches of 64, one formation); models from facts.query(\"ped\", { query }).",
  formation: "formation / spacing / at are spawn.peds options; group.layout({ ... }) rearranges peds that exist.",
  looks: "ped.looks() lists a model's Looks, ped.wearLook(index) wears one; looks.query(ped, { has, lacks }) picks by the pieces each consists of, looks.find({ has, lacks }) finds characters.",
  strip: "metaped.strip(pedOrGroupOrList) / group.strip(): clothing off by handle, many peds in one settled call.",
  body: "ped.body() reads and ped.setBody({ control: value }) sets the body shape of any ped.",
  calm: "hold: true at spawn, ped.hold() / group.hold(): stays put, never flees or fights; release() undoes it.",
  face: "facing: me at spawn, ped.face(target | degrees) / group.face(): the language speaks DEGREES; raw heading natives are RADIANS (native.info).",
  camera: "shot({ focus: entityOrGroup, distance }) frames a still. cam.inspect checks angles; capture.observe compares fresh pixels, not intent.",
  sequence: "anim.rehearse checks the schedule only; anim.sequence directs actors with checkAt times. timeline({ tracks, cues }) plays motion inside the game.",
  record: "capture.clip({ seconds }) records video with the game's sound; capture.sheet() shows motion as one picture; shot() is one still.",
  build: "prefab.parts({ size, material }) estimates a fit. Pass .part in prefab.build({ root, parts }); check the assembly and a picture.",
  paint: "vehicle.paint(colour) fits the nearest catalogue paint and says how far off; vehicle.windowTint, vehicle.customs() lists what can change; anything else: entity.color(colour), which keeps its texture.",
  again: "world.find({ kind, tag, limit }) / entity(\"name\") find what earlier scripts made; state.get / set keep values; never spawn a replacement.",
  speech: "ped.say(text) speaks words of your own in a computer voice at the ped; ped.speak(cueHash) plays a recorded line of the game and says whether the voice has it; capture.sound() records it.",
  together: "anim.pair(a, b, \"handshake\", { picture }) plays the game's two-person clip pair at the spacing it needs and measures whether the hands met.",
  surface: "me.goto(place, { arrive: \"inside\" | \"street\" | \"roof\" }); world.surfaces(pos) lists the layers over a point.",
  activity: "anim.perform(ped, words) finds and checks a clip. anim.sequence directs a cast. anim.resolve also finds scenarios.",
  discovery: "game.routes(words) combines commands, native signatures and game code. hooks.watch(natives, { for }) then hooks.read(): what the game itself calls; scripts.callers(native) shows its source.",
  scripts: "scripts.search(words) / scripts.source(name, { search }) / scripts.callers(NATIVE) read the game's decompiled scripts.",
  spatial: "spatial.box(e), spatial.axes(e), spatial.relation(a, b) describe model geometry. spatial.inShot(e) estimates framing, not visible mesh pixels.",
  placement: "place.fit(child, parent, { face }) fits boxes. place.snap targets a point or bone. place.around(parts, parent) checks the assembly. Same script: await place.undo(token).",
  verify: "intent.expect([{ name, read, want }]) checks observations. For intent.correct(spec, { keepBest: true }), journal changes before applying them.",
  undo: "intent.journals() lists open journals. Use await intent.undo(token) for recorded changes or await place.undo(token) in the same script for placement.",
  layer: "anim.layer(ped, dict, clip, { layer: \"upper\" }) is experimental. Check anim.layers(ped, [[dict, clip]]); stop with anim.stopLayer(ped, dict, clip).",
  scene: "anim.scene.planCast(name, { roles }) checks clues. anim.scene.play(name, { roles, checkCast: true }) takes a role-to-ped map; read cast.state separately.",
  engine: "scripts.call(method, ...args) calls an engine script method; hooks.methods({ for }) records what the game calls right now.",
  everyone: "world.scan({ radius }) nearby in one frame; world.pools() the engine's own pools where the addon has them."
};
// The earlier single-label names, for callers that still switch on them.
const LEGACY = { strip: 'metaped.strip', become: 'become_or_wear_look', stats: 'stats_abilities', weapons: 'weapon_loadout', camera: 'camera_capture', calm: 'choreography', face: 'choreography', scripts: 'discovery' };

function protectSpans(text) {
  const saved = [];
  let s = String(text || '');
  s = s.replace(/"[^"]*"|'[^']*'/g, m => { saved.push(m); return `__SPAN_${saved.length - 1}__`; });
  s = s.replace(RANGE_GUARD, m => { saved.push(m); return `__SPAN_${saved.length - 1}__`; });
  return { s, restore: x => x.replace(/__SPAN_(\d+)__/g, (_, i) => saved[Number(i)]) };
}

function tagsOf(text) {
  const low = String(text || '').toLowerCase();
  return TAGS.filter(t => t.re.test(low)).map(t => t.tag);
}

// The numbers and choices a goal states: { count, plural, subject, formation, spacing, facing, calm, look, who, strip }.
export function constraintsOf(goal) {
  const low = String(goal || '').toLowerCase();
  const c = {};
  // How many: a number in front of what is made ("six guards", "20 actors", "nine peds"), not a time or a speed.
  const digits = /(?:^|[^\w.:$])(\d{1,4})(?![\w.:%]|\s*(?:km|kph|mph|m\b|meters?|metres?|am\b|pm\b|o'?clock|seconds?|minutes?|hours?|degrees?|deg\b|%))/.exec(low);
  const word = new RegExp('\\b(' + Object.keys(NUMBER_WORDS).join('|') + ')\\b(?!\\s*(?:of the|by one|at a time))').exec(low);
  if (digits) c.count = Number(digits[1]);
  else if (word && /\b(?:spawn|summon|create|line|row|get me|give me|bring|add|place|put)\b/.test(low)) c.count = NUMBER_WORDS[word[1]];
  if (/\b(?:all|every|each|many|several|multiple|a (?:bunch|group|crowd|line|row) of)\b/.test(low) || /\b(?:peds|people|npcs|dancers|strippers|guards|cops|girls|guys|men|women|characters|clones|copies|mandys)\b/.test(low)) c.plural = true;
  if (VEHICLE_WORDS.test(low) && !PEOPLE_WORDS.test(low)) c.subject = 'vehicle';
  else if (PEOPLE_WORDS.test(low)) c.subject = 'ped';
  // Formation and spacing.
  if (/\b(?:grid|rows|ranks|block)\b/.test(low)) c.formation = 'grid';
  else if (/\b(?:circle|ring|surround(?:ing)? me)\b/.test(low) && !/\bsemi-?circle\b/.test(low)) c.formation = 'circle';
  else if (/\b(?:arc|semi-?circle|half[- ]circle)\b/.test(low)) c.formation = 'arc';
  else if (/\b(?:line|row|shoulder to shoulder|side by side|single[- ]file|lined? up|queue)\b/.test(low)) c.formation = 'line';
  const apart = /(\d+(?:\.\d+)?)\s*(?:m|meters?|metres?)\s*(?:apart|spacing|between)/.exec(low);
  if (apart) c.spacing = Number(apart[1]);
  else if (/\bshoulder to shoulder\b/.test(low)) c.spacing = 0.7;
  // Which way they face.
  if (/\b(?:facing|face|faces|looking at|look at|toward|towards|turned to) (?:me|the player|us|the camera)\b/.test(low)) c.facing = 'me';
  else if (/\baway from (?:me|the player)\b/.test(low)) c.facing = 'away';
  else if (/\bsame (?:way|direction)\b/.test(low)) c.facing = 'same';
  else { const d = /\bfac(?:e|ing) (north|south|east|west)\b/.exec(low); if (d) c.facing = { north: 0, west: 90, south: 180, east: 270 }[d[1]]; }
  if (BY_TAG.get('calm').re.test(low)) c.calm = true;
  const look = /\b(bare[- ]?chested|topless|shirtless|in (?:a |her |his |their )?(?:bikini|underwear|lingerie|uniform|suit|swimsuit))\b/.exec(low);
  if (look) c.look = look[1];
  // Who to be: the one named after "to" / "as" ("switch from Lucia to the real Jason"), else the last one named.
  const who = /\b(?:to|as|into|become|be)\s+(?:the\s+)?(?:real\s+)?(jason|lucia)\b/.exec(low) || [...low.matchAll(/\b(jason|lucia)\b/g)].pop();
  if (who) c.who = who[1][0].toUpperCase() + who[1].slice(1);
  return c;
}

// The goal as clauses, each with every label that applies to it, and the labels and constraints of the whole.
export function readIntents(goal) {
  const raw = String(goal || '').trim();
  if (!raw) return { tags: [], constraints: {}, parts: [], multi: false };
  const { s, restore } = protectSpans(raw);
  const clauses = s.split(/\s*(?:;|\bthen\b|\band then\b|\bplus\b|,\s*(?:and\s+)?|\s+\band\b\s+|\s*&\s*)\s*/i).map(p => restore(p).trim()).filter(Boolean);
  const parts = [];
  for (const text of clauses) {
    const tags = tagsOf(text);
    // A clause with no label of its own belongs to the one before it ("six guards in a line, in uniform").
    if (!tags.length && parts.length) { parts[parts.length - 1].text += ', ' + text; continue; }
    parts.push({ text, tags });
  }
  // Labels are read from the whole goal too: a phrase a split cut in two ("line up ... , facing me") still counts.
  const all = tagsOf(raw);
  const tags = TAGS.map(t => t.tag).filter(t => all.includes(t) || parts.some(p => p.tags.includes(t)));
  const constraints = constraintsOf(raw);
  // What the constraints imply even where no trigger word stood: a count of people is a spawn of several.
  if (constraints.look && !tags.includes('looks')) tags.push('looks');
  if (constraints.facing !== undefined && !tags.includes('face')) tags.push('face');
  if (constraints.formation && !tags.includes('formation')) tags.push('formation');
  // A number only counts as "how many" where something is made or arranged ("under 200 km/h" is not a cast of 200).
  if (!tags.includes('spawn') && !tags.includes('formation')) delete constraints.count;
  if (!tags.includes('formation')) delete constraints.formation;
  const ordered = TAGS.map(t => t.tag).filter(t => tags.includes(t));
  return { tags: ordered, constraints, parts, multi: ordered.length > 1 || parts.filter(p => p.tags.length).length > 1 };
}

// The one call a cast request amounts to, written out from the constraints.
function sketchOf(tags, c) {
  if (!tags.includes('spawn') || c.subject === 'vehicle') return null;
  if (!(tags.includes('formation') || tags.includes('calm') || tags.includes('face') || tags.includes('looks') || (c.count || 0) > 1)) return null;
  const opts = [];
  opts.push(`formation: "${c.formation || 'line'}"`);
  if (c.spacing) opts.push(`spacing: ${c.spacing}`);
  if (c.facing === 'me') opts.push('facing: me');
  else if (typeof c.facing === 'number') opts.push(`heading: ${c.facing}`);
  if (c.calm) opts.push('hold: true');
  const lines = [`const cast = await spawn.peds(models, ${c.count || 'count'}, { ${opts.join(', ')} });   // models: one name or a list, from facts.query("ped", { query })`];
  if (tags.includes('looks')) lines.push(`for (const p of cast.members) { const { looks } = (await p.looks()).value; await p.wearLook(/* index of the look wanted${c.look ? ': ' + c.look : ''} */ 0); }`);
  if (tags.includes('strip')) lines.push('await cast.strip();');
  if (c.facing === 'same' || c.facing === 'away') lines.push(`await cast.face(${c.facing === 'away' ? '((await me.heading()) + 180) % 360' : 'await me.heading()'});   // degrees`);
  lines.push('await check("all there", () => cast.length === ' + (c.count || 'count') + '); return cast.report();');
  return lines.join('\n');
}

// Everything help needs for the action side of a goal: which labels, which numbers, which calls, in order.
export function planFor(goal) {
  const { tags, constraints, parts, multi } = readIntents(goal);
  const steps = tags.map(tag => {
    const t = BY_TAG.get(tag);
    return { tag, hint: t.hint(constraints), brief: BRIEF[tag] || t.hint(constraints), apis: typeof t.apis === 'function' ? t.apis(constraints) : t.apis };
  });
  const apis = [...new Set(steps.flatMap(s => s.apis))];
  return { tags, constraints, parts, multi, steps, apis, sketch: sketchOf(tags, constraints) };
}

// The words of a goal that only said what to do or how to arrange it: taken out before the goal is read as a
// question of the game's data, so "spawn" is never mistaken for a category of some catalogue.
export function withoutActions(goal, tags = readIntents(goal).tags) {
  let s = String(goal || '');
  for (const tag of tags) {
    if (['weapons', 'activity', 'scripts', 'everyone', 'stats', 'body', 'looks', 'memory', 'heal', 'build', 'paint', 'surface', 'speech', 'again', 'sequence', 'record'].includes(tag)) continue;  // their words name things the data has
    s = s.replace(new RegExp(BY_TAG.get(tag).re.source, 'gi'), ' ');
  }
  return s.replace(/\b(?:in a|me|them|her|him)\b\s*(?=[,.;]|$)/gi, ' ').replace(/\s*,\s*(?=,|$)/g, ' ').replace(/\s{2,}/g, ' ').trim();
}

// ---- the earlier interface --------------------------------------------------------------------------------
// decomposeGoal(goal).intents: one entry per clause, with `operation` (its first label, under the name it had) and
// now `tags` (all of them); `tags` and `constraints` of the whole goal beside it.
export function decomposeGoal(goal) {
  const { tags, constraints, parts, multi } = readIntents(goal);
  const intents = parts.map(p => ({ operation: p.tags.length ? LEGACY[p.tags[0]] || p.tags[0] : 'query', tags: p.tags, text: p.text }));
  return { intents, multi, tags, constraints };
}

// The hint for a label, or for an intent of decomposeGoal (every label it has, joined).
export function intentHint(intent, constraints = {}) {
  const tags = typeof intent === 'string' ? [intent] : intent && intent.tags && intent.tags.length ? intent.tags : intent && intent.operation ? [Object.keys(LEGACY).find(k => LEGACY[k] === intent.operation) || intent.operation] : [];
  const hints = tags.map(t => BY_TAG.get(t)).filter(Boolean).map(t => t.hint(constraints));
  return hints.length ? hints.join(' ') : null;
}
