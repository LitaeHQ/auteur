// Auteur (GTA VI Engine Cockpit) - the GTA language: what a script given to the `run` tool can use. This list is
// the single source of truth for the reference (`help`), for the knowledge index, and for the checks in
// tools/verify.mjs (engine.mjs implements exactly these names).
//
// A script is the body of an async JavaScript function. Everything below is a global. Calls that touch the game are
// async: `await` them. The script's return value is the tool's answer.
//
// The engine's own primitives come first (entities by handle, casts, looks, the player, animation, the game's
// scripts, hooks, memory), then knowledge (see ORDER below).
//
import { MODULES } from './modules.mjs';

export const API = [
  // ---- flow -------------------------------------------------------------------------------------------------
  { name: 'sleep', sig: 'sleep(ms)', returns: 'void', tags: ['flow', 'wait'],
    summary: 'Wait while the game keeps running. Prefer until.* when there is something to wait for.', example: 'await sleep(500)' },
  { name: 'until', sig: 'until(fn, { timeout = 10000, every = 100 })  |  until.native([NAME, ...args], cmp, value, { timeout })  |  until.near(entity, where, meters, { timeout })  |  until.any({ name: condition, ... }, { timeout, soft })', returns: 'until(fn): fn\'s truthy value. until.native / near: the number that was read. until.any: { fired: name, value, waitedMs }', tags: ['flow', 'wait', 'condition', 'arrive', 'watch'],
    summary: 'Wait for something. until.native / until.near / until.any are checked inside the game as the frame budget permits and cost one request however long they wait (an arrival, a speed, a death, whichever comes first); until(fn) polls a JavaScript condition from outside. They throw when the time is up; until.any with soft: true returns { timedOut: true } instead.',
    example: 'const car = await me.vehicle(); const r = await until.any({ arrived: cond.near(car, [-1990, -1060, 5], 40), wrecked: cond.dead(car), stuck: cond.slower(car, 1) }, { timeout: 120000 }); return r.fired' },
  { name: 'cond', sig: 'cond.native([NAME, ...args], cmp, value)  |  cond.near(entity, [x,y,z], meters)  |  cond.far(...)  |  cond.gone(entity)  |  cond.dead(entity)  |  cond.faster(entity, kmh)  |  cond.slower(entity, kmh)  |  cond.inVehicle(ped, yes = true)  |  cond.inSeat(vehicle, seat, ped)  |  cond.higher(entity, m)  |  cond.lower(entity, m)', returns: 'a condition for until.any(), until() and game.every(..., { until })', tags: ['flow', 'condition', 'watch'],
    summary: 'A condition the game itself checks: a native\'s result compared with a value (cmp is ==, !=, <, <=, >, >=). The shorthands are the common ones; cond.native takes any native that returns a number, a switch or an entity.',
    example: 'await until(cond.faster(await me.vehicle(), 100), { timeout: 30000 })' },
  { name: 'log', sig: 'log(...values)', returns: 'void', tags: ['flow'],
    summary: 'Add a line to the result (objects are shown as JSON).', example: 'log("speed", await car.speed())' },
  { name: 'check', sig: 'check(label, valueOrFn)  |  expect(label, valueOrFn)', returns: 'boolean', tags: ['flow', 'verify', 'check', 'outcome'],
    summary: 'Say what the request should have brought about and whether it did: the result lists every check as passed or failed, so the answer reports the outcome and not only what was sent. expect() is a check that stops the script when it fails.',
    example: 'const car = await spawn.vehicle("emerus"); await check("I am driving it", async () => (await me.seat()) === -1); return await car.info()' },
  { name: 'shot', sig: 'shot({ maxWidth = 1280 } = {})', returns: 'void', tags: ['flow', 'see', 'picture', 'screenshot'],
    summary: 'Attach a picture of the game window to the result.', example: 'await shot()' },

  // ---- game -------------------------------------------------------------------------------------------------
  { name: 'game.status', sig: 'game.status()', returns: '{ build, protocol, instance, simulator, addonBuilt, clock: "HH:MM", fps, gameSideJobs, waitingRequests }', tags: ['game'],
    summary: 'What is running: the game build, the addon\'s protocol and when the loaded addon binary was compiled (addonBuilt: tells one build of the addon from the next), the game clock and what the addon is busy with.', example: 'return await game.status()' },
  { name: 'game.clock', sig: 'game.clock()  |  game.setClock(hours, minutes = 0)', returns: '{ hours, minutes }', tags: ['game', 'time', 'clock', 'night', 'day', 'sunset'],
    summary: 'The in-game time of day; setClock changes it.', example: 'await game.setClock(19, 30)' },
  { name: 'game.notify', sig: 'game.notify(text)', returns: 'void', tags: ['game', 'message'],
    summary: 'Show a message in the corner of the game.', example: 'await game.notify("Done")' },
  { name: 'game.hud', sig: 'game.hud(lines, { for = 15000, x = 0.5, y = 0.07, size = 0.022, name = "hud", values })', returns: '{ name, forMs }', tags: ['game', 'hud', 'text', 'screen', 'overlay', 'show'],
    summary: 'Lines of text on the game\'s screen for a while, drawn inside the game as the frame budget allows. {0}, {1}... in a line are live numbers: values lists a native for each, read at each tick, with an optional { mul, dp } last.',
    example: 'const car = await me.vehicle(); await game.hud(["Autopilot on", "{0} km/h"], { for: 60000, values: [["GET_ENTITY_SPEED", car, { mul: 3.6, dp: 0 }]] })' },
  { name: 'game.every', sig: 'game.every(ms, calls, { for = 60000, until, name, onStop, keep = 0 })', returns: '{ name, state }', tags: ['game', 'job', 'loop', 'repeat', 'every frame', 'hold', 'keep', 'watch', 'background'],
    summary: 'A small program that runs inside the game with no round trips: calls (native calls [NAME, ...args] and { text } lines to draw) run as the frame budget allows (ms 0 requests every frame), for at most `for` ms, until a condition holds, or until stopped; onStop runs once at the end. For holding something (a speed, an invincibility, a frozen ped), watching for something, sampling. game.job(name) reads its state and its last results (keep: N keeps N samples); game.jobs() lists; game.stopJob(name) ends one.',
    example: 'const car = await me.vehicle(); await game.every(0, [["SET_VEHICLE_FORWARD_SPEED", car, 60, false]], { for: 10000, until: cond.dead(car), name: "boost" })' },
  { name: 'game.addressed', sig: 'game.addressed(client)', returns: '{ client, handles: ["0x..:0x.."], directed: [handle], by: { handle: [{ what, reads }] }, dropped }', tags: ['game', 'client', 'session', 'who', 'acted on', 'touched', 'directed'],
    summary: 'The entities a named client\'s requests addressed by handle, oldest first: what it acted on, whether it made them or found them (a passer-by it moved and animated). A client is a connection that gave the game a name (AUTEUR_CLIENT; game.status().client is this connection\'s). Being listed something (world.peds, spawn.recent) does not count, a request that names the handle does, reads included: by says what named each one (a native by name, or an operation such as anim.play:play; reads is true for one that only asks: GET_..., IS_..., an inspect), and directed lists the handles that something other than a read named. The newest 512 per client are kept (dropped counts the rest); what a client created is spawn.recent({ client }).', example: 'const me1 = (await game.status()).client; return me1 ? await game.addressed(me1) : "this connection has no client name"' },
  { name: 'game.job', sig: 'game.job(name)  |  game.jobs()  |  game.stopJob(name?)', returns: '{ name, state, ticks, fired?, last, history? }', tags: ['game', 'job'],
    summary: 'A game-side job\'s state (running, done, fired, timed_out, stopped, replaced, failed), how often it ran, which condition ended it and its last results. stopJob() with no name stops all.', example: 'return await game.job("boost")' },
  { name: 'game.log', sig: 'game.log({ lines = 30, filter })', returns: 'string[]', tags: ['game', 'log', 'debug'],
    summary: 'The latest lines of the game\'s mod log (ViceHook.log): what plugins logged, errors, faults.', example: 'return await game.log({ filter: "spawn" })' },

  // ---- me (the player) --------------------------------------------------------------------------------------
  { name: 'me', sig: 'me', returns: 'Ped', tags: ['player'],
    summary: 'The player as a Ped (see Ped and Entity): me.pos(), me.vehicle(), me.health(), me.seat()...', example: 'const [x, y, z] = await me.pos()' },
  { name: 'me.where', sig: 'me.where()', returns: '{ pos, areas: string[] smallest first, nearest: { name, distanceM } }', tags: ['player', 'where', 'location', 'position'],
    summary: 'Where the player is in the game\'s own names: the neighbourhood, city and county the position lies in, and the nearest named place.', example: 'return await me.where()' },
  { name: 'me.teleport', sig: 'me.teleport([x, y, z?], { exact = false } = {})', returns: '{ pos }', tags: ['player', 'teleport', 'coordinates'],
    summary: 'Go to coordinates. Without z (or with exact false) the engine finds the ground, waits for the world to load and rolls back when the landing fails; a vehicle you are in comes along. exact: true puts you at that exact point (interiors, roofs, mid-air). Throws when the player did not end up there.',
    example: 'await me.teleport([-1990, -1060])' },
  { name: 'me.goto', sig: 'me.goto(place)', returns: '{ place, pos }', tags: ['player', 'teleport', 'place', 'go', 'travel', 'interior'],
    summary: 'Teleport to a named place: a map location, an interior (you are put inside it), or an area (its centre). A name that fits several places about equally is an error that lists them, never a silent pick; pass a record from facts.query() to choose.',
    example: 'await me.goto("Vice City International Airport")' },
  { name: 'me.give', sig: 'me.give(weapon)', returns: '{ weapon, carried }', tags: ['player', 'weapons', 'gun'],
    summary: 'Put a weapon in the player\'s hands with full ammo (name, alias such as "rpg", or a record from facts.weapons()). carried says whether the game now lists it.',
    example: 'await me.give("rpg")' },
  { name: 'me.weapons', sig: 'me.weapons()', returns: 'string[] (names)', tags: ['player', 'weapons'],
    summary: 'What the player carries.', example: 'return await me.weapons()' },
  { name: 'me.heal', sig: 'me.heal()', returns: 'void', tags: ['player', 'health'],
    summary: 'Full health and vitals.', example: 'await me.heal()' },
  { name: 'me.enter', sig: 'me.enter(vehicle, seat = "driver")', returns: '{ seat }', tags: ['player', 'vehicle', 'seats', 'passenger'],
    summary: 'The player is moved to the vehicle, wherever it is. Put the player in a seat of a vehicle at once (checked inside the game). seat: "driver", "passenger", or a seat index (-1 driver, 0 front passenger, 1.. rear).',
    example: 'await me.enter(car, "passenger")' },
  { name: 'me.leave', sig: 'me.leave()', returns: '{ onFoot }', tags: ['player', 'vehicle', 'exit'],
    summary: 'Put the player on foot beside the vehicle they are in.', example: 'await me.leave()' },
  { name: "me.switchTo", sig: "me.switchTo(who, { keepPosition = true } = {})", returns: "{ character, ped, switched, already?, from, to, broughtIntoWorld, method, was }", tags: ["player","protagonist","switch","jason","lucia","character","swap","become"],
    summary: "Become the other story character for real: who is \"Jason\" or \"Lucia\". This is the game's own protagonist switch (the persistent character is brought into the world and control and camera move to it), not a model or outfit change: afterwards me IS that ped, with their own inventory and state. keepPosition puts them where you stood. It returns once the game reports the switch (switched: true; already: true when you were that character), and throws with the game's reason when it refuses (a mission, a cutscene, a fade) or cannot bring the character in. To only look like someone, use me.wearLook(index, donorModel).",
    example: "const r = await me.switchTo(\"Jason\"); await check(\"I am Jason\", () => r.switched && r.character === \"Jason\"); return r" },

  // ---- entities ---------------------------------------------------------------------------------------------
  { name: 'Entity', sig: 'Entity: .handle .exists() .pos() .heading() .speed() .model() .name() .health() .info() .inspect() .setPos([x,y,z]) .move([x,y,z], headingDeg?) .setHeading(deg) .face(targetOrDeg) .setHealth(n) .freeze(on) .invincible(on) .attachTo(other, { offset, rot, bone }) .detach() .distance(otherOrPos) .delete() .$', returns: 'class', tags: ['entity', 'heading', 'degrees', 'rotate', 'move', 'attach'],
    summary: 'Anything in the world, addressed by its handle. heading is in DEGREES everywhere in the language (0 = north, counter-clockwise), speed in km/h; info() reads everything in one game call; inspect() is the engine\'s own record of it. entity.$.NATIVE_NAME(...rest) calls any native that takes the entity as its first argument (car.$.SET_VEHICLE_DOORS_LOCKED(2)): those take the game\'s raw units, and its heading natives are RADIANS (entity.$.SET_ENTITY_HEADING(180) is wrong; entity.setHeading(180) is south).',
    example: 'const i = await car.info()  // { name, model, pos, heading, speedKmh, health, maxHealth, heightAboveGroundM, dead }' },
  { name: 'Ped', sig: 'Ped extends Entity: .looks() .wearLook(index, donorModel?) .hold({ freeze = true, resistKnockdown = true }) .release() .face(targetOrDeg) .body() .setBody({ control: value }) .scenario(nameOrHash, opts) .scenarioState() .behavior(style) .metaped() .strip() .equip(item) .vehicle() .seat() .isPlayer() .drive(vehicle, { to, speedKmh, style }) .fly(plane, opts) .stopDriving() .stop() .task', returns: 'class', tags: ['entity', 'ped', 'drive', 'autopilot', 'task', 'ai', 'npc', 'look', 'looks', 'hold', 'calm', 'flee', 'face', 'body', 'shape', 'appearance'],
    summary: 'A person or animal, the player included (me is a Ped). ' +
      'ped.looks(): the Looks this ped\'s model has ({ count, looks: [{ index, id }] }); a Look is one complete authored variant of a model (outfit, hair, the lot). ' +
      'ped.wearLook(index, donorModel?): wear one, applied to this ped by handle; with donorModel, a Look of another model (me.wearLook(0, "cs_mandy") makes the player look like Mandy). ' +
      'ped.hold(): stay exactly here and stay calm: blocks flee, combat and other reactions, keeps the task, resists knockdown and freezes in place (freeze: false leaves physics on); ped.release() undoes it. ' +
      'ped.face(targetOrDeg): turn in place toward an entity, a position, or to a heading in degrees. ' +
      'ped.body() reads the body-shape controls ({ values: { control: number } }) and ped.setBody({ control: value }) sets them, on any ped; me.setBody(...) is the player. ' +
      'ped.scenario(nameOrHash, { atPosition, heading }) starts a scenario and scenarioState() says whether it runs; metaped() / strip() / equip(item) are the clothing components (see metaped). ' +
      'drive() seats them as driver and gives them the game\'s own driving task: to is [x, y, z] or a place name; with no to a car cruises. style: calm, fast, aggressive, offroad. The result reports observed speed above 4 km/h. A stalled car with its driver still seated gets one retry. Check moving and note. ped.task.NAME(...rest) gives any of the game\'s 400 tasks (TASK_NAME(ped, ...rest)): native.find("task ...") lists them with their arguments. A plane on the ground is first put 900 m up (the game\'s pilot cannot take off).',
    example: 'const guard = await spawn.bodyguard(); const car = await me.vehicle(); await me.enter(car, "passenger"); return await guard.drive(car, { to: "Vice City International Airport", style: "fast" })' },
  { name: 'Vehicle', sig: 'Vehicle extends Entity: .seats() .occupants() .put(ped, seat) .driver() .type() .topSpeed() .facts() .repair() .engine(on)', returns: 'class', tags: ['entity', 'vehicle', 'seats'],
    summary: 'A vehicle. seats() lists the seat slots the game has for it ({ seat, role, ped, free }; some slots of a car are not real seats, and put() says when one refuses); put(ped, seat) seats a ped at once and waits until the seat holds them; type() is car, boat, helicopter or plane; facts() is everything on file about its model (speed, mass, price...).',
    example: 'for (const s of await car.seats()) log(s.seat, s.ped ? await s.ped.name() : "empty")' },
  { name: 'entity', sig: 'entity(handle)', returns: 'Entity | Ped | Vehicle', tags: ['entity'],
    summary: 'Wrap a handle string ("0x..:0x..") from an earlier result.', example: 'const car = await entity("0xEED7A9CCC9AE0CEB:0x200446B1F1275")' },

  // ---- spawn ------------------------------------------------------------------------------------------------
  { name: 'spawn.vehicle', sig: 'spawn.vehicle(what, { inside = true, keepPrevious = false, at, heading } = {})', returns: 'Vehicle', tags: ['spawn', 'vehicle', 'car'],
    summary: 'With no at, it is put where there is room near the player: dry floor outdoors with nothing in between, ahead if that is free, else to a side or behind (the log says where and why); with at: [x, y, z] it goes exactly there, and the log warns when that is in water, inside a building or has no floor. Create a vehicle through the engine and return it: beside the player, or at [x, y, z] with a heading in degrees. what: a name ("Rhino Tank"), a model ("rhino"), an everyday word ("tank"), or a record from facts.query(). inside: seat the player as driver. keepPrevious: false removes the last spawned vehicle first.',
    example: 'const tank = await spawn.vehicle("tank")' },
  { name: 'spawn.ped', sig: 'spawn.ped(what, { at, heading, hold = false, tags } = {})', returns: 'Ped', tags: ['spawn', 'ped', 'npc', 'animal'],
    summary: 'Create one person or animal through the engine and return it: in front of the player, or at [x, y, z] with a heading in degrees; hold: true makes it stay put and calm from its first frame. An option it does not have ({ pos }, { position }) is refused before anything is made, with the name it has here (the place is at). what: a model ("cs_mandy"), a name, an everyday word, or a record from facts.query("ped", ...). For several, use spawn.peds.', example: 'const cop = await spawn.ped("police", { hold: true })' },
  { name: "spawn.peds", sig: "spawn.peds(modelOrList, count = 1, { formation = \"line\", spacing, cols, at, heading, facing, hold = false, name, tags } = {})  |  spawn.peds(modelOrList, { count, ...same })", returns: "Group ({ name, members: Ped[], length }; see Group)", tags: ["spawn","peds","crowd","cast","many","formation","line","grid","circle","arc","row","batch","actors","npc"],
    summary: "Create a whole cast in one call, already arranged, and get it as a Group. modelOrList: one model for all of them, or a list with one model per ped (a list sets the count). formation: \"line\" (side by side), \"grid\" (cols), \"circle\" or \"arc\"; spacing in metres (about 0.7 is shoulder to shoulder); at: where the formation is centred (default: in front of the player); facing: me, an entity or a position they all turn to, or heading in degrees; hold: true keeps each one in place and calm (never flees or fights). Any count: the engine creates 64 at a time, and a larger cast is made in batches and laid out as ONE formation. The Group holds only the peds that really exist: compare group.length with what you asked for. Then cast.face(), cast.scenario(), ped.wearLook() per member.",
    example: "const cast = await spawn.peds(\"cs_brian_heder\", 6, { formation: \"line\", spacing: 0.7, facing: me, hold: true }); await check(\"all 6 exist\", () => cast.length === 6); return cast.report()" },
  { name: 'spawn.bodyguard', sig: 'spawn.bodyguard({ type, weapons, toughness, model, at } = {})', returns: 'Ped', tags: ['spawn', 'ped', 'bodyguard', 'guard', 'driver', 'pilot'],
    summary: 'Spawn a friendly companion ped directly through the engine (added to the player group, optionally armed and invincible) and return them as a Ped that can follow, ride along, be seated, or given the wheel.', example: 'const guard = await spawn.bodyguard({ toughness: "Invincible", weapons: "ak47" })' },
  { name: 'spawn.model', sig: 'spawn.model(modelName, { kind = "object", at, heading = 0 } = {})', returns: 'Entity | Vehicle | Ped', tags: ['spawn', 'object', 'prop', 'model'],
    summary: 'Create any model by its name through ViceHook itself: an object (one of the game\'s 26,000 props: facts.query("object", { query: "ramp" }) finds them, with sizes), or any vehicle or ped model. at: [x, y, z], default in front of the player.', example: 'const [ramp] = await facts.query("object", { query: "scaffold ramp", limit: 1 }); return await spawn.model(ramp.name)' },
  { name: 'spawn.recent', sig: 'spawn.recent({ client }?)', returns: '(Vehicle | Ped | Entity)[] newest first, each with .source and, when a named client made it, .client', tags: ['spawn', 'earlier', 'previous', 'existing', 'again', 'my car', 'who made', 'client', 'ownership'],
    summary: 'What Auteur has created in this game process and that still exists, newest first: from any script, also one that did not create it (the ledger outlives scripts, server restarts and reloads of the plugins). world.find() filters by kind, model, name, tag and distance. Several clients can direct one game: a server started with AUTEUR_CLIENT=<name> names its connection to the game once, when it connects, and everything that connection creates (spawns, assembly parts, what its jobs and timelines spawn) is recorded under that name; a script cannot change it. client: "name" lists only that client\'s work, client: "" what no named client made; game.status().client is this connection\'s own name.', example: 'return (await spawn.recent()).length' },

  // ---- world ------------------------------------------------------------------------------------------------
  { name: 'world.scan', sig: 'world.scan({ radius = 150, hops = 1, kinds = "all", extra } = {})', returns: '{ me: { ped, pos, heading, health, vehicle, areas }, vehicles: Vehicle[], peds: Ped[] } nearest first; each has .seen = { pos, distanceM, speedKmh, health, heading, dead?, occupied / driver | inVehicle }', tags: ['world', 'nearby', 'around', 'perception', 'see', 'everyone', 'every car', 'traffic'],
    summary: 'Everything around the player in one frame and one request: every vehicle and person the game\'s AI knows of (its own lists, widened by the lists of the peds found: hops), each with name, position, distance, speed, health and who drives what. extra: more natives to ask of each ([NAME, "$e", ...args]; their answers are in .seen.extra). Act on many of them in one more request with native.batch().',
    example: 'const w = await world.scan({ radius: 120 }); await native.batch(w.vehicles.filter(v => v.seen.occupied).map(v => ["SET_VEHICLE_ENGINE_ON", v, false, true, false])); return w.vehicles.map(v => v.toJSON())' },
  { name: 'world.vehicles', sig: 'world.vehicles(radius = 100, { street: true | { of, marginM = 12 } }?)  |  world.peds(radius = 60, { female | male, human }?)', returns: 'Vehicle[] | Ped[] nearest first, each with .seen (with street: also seen.street { id, lateralM })', tags: ['world', 'vehicle', 'ped', 'nearby', 'street', 'road', 'cars on this street'],
    summary: 'The vehicles, or the people and animals, around the player (world.scan() of one kind), read in one frame: each has .seen with pos, distanceM, heading, health and speed, so use those rather than calling .pos() on each (one request instead of one per entity). world.vehicles(r, { street: true }) keeps the vehicles on the street the player is on (see world.street: within marginM of that street\'s own line, so cars on a crossing road or in a lot beside it are left out; it is an error where there is no named street). world.peds(r, { female: true }) or { male: true } reads every ped\'s sex in the same frame and keeps those; { human: true } keeps people and leaves animals out ({ human: false } the reverse), and seen.human says which. A nearby "ped" is often a bird, a dog or a snake: ask for humans when a role, a seat or a line of speech needs a person.', example: 'const [p] = await world.peds(10, { female: true }); return p && p.seen' },
  { name: "world.pools", sig: "world.pools({ kinds = \"all\", limit } = {})", returns: "{ supported, peds: Ped[], vehicles: Vehicle[], objects: Entity[], counts, source, reason? }", tags: ["world","pool","pools","all","every","entities","whole map","everyone"],
    summary: "Every ped, vehicle and object the engine itself holds, read from its entity pools: not only what is near the player or what the AI lists know. An addon build without a verified pool walker for this game build answers supported: false with the reason, and this call then returns what world.scan() reaches (source: \"world.scan\") so a script still gets entities and can see which it got. Never treat a scan as \"everything\": check source.",
    example: "const w = await world.pools({ kinds: \"peds\" }); log(w.source, w.peds.length); return w.counts" },
  { name: 'world.explode', sig: 'world.explode(where, { type = 2, size = 1, audible = true } = {})', returns: '{ at, state: "dispatched" }', tags: ['world', 'explosion', 'explode', 'blow up'],
    summary: 'An explosion at a position, an entity or a named place. The game gives nothing to read an explosion back by, so the answer is "dispatched": check its effect (cond.dead(target), health) when it matters.', example: 'await world.explode(await entity(handle))' },


  // ---- natives ----------------------------------------------------------------------------------------------
  { name: 'native', sig: 'native.NAME(...args)  |  native.call(nameOrId, args, { ret, unsafe })  |  native.batch([[NAME, ...args], ...])  |  native.list(NAME, args, { of })', returns: 'decoded result (batch: one per call, all in the same game frame; list: the elements of a list the native hands back)', tags: ['native', 'script function'],
    summary: 'Call any of the game\'s 6,829 script natives. Entities, vectors [x,y,z], numbers, booleans, text; { joaat }, { model }, { float }, { buf } for untyped cells. A native the game stopped or hung inside before is refused (unless unsafe: true); a fault is caught and reported with the native\'s signature.',
    example: 'const fast = await native.GET_VEHICLE_ESTIMATED_MAX_SPEED(car)' },
  { name: 'native.find', sig: 'native.find(query, limit = 15)  |  native.info(name)', returns: '{ name, signature, trust, about? }[]', tags: ['native', 'search'],
    summary: 'Search natives by name. trust says what backs each one: it ran here before without a fault, how sure its name is, or that it is refused. native.info(name) is one native in full: its id, parameters, and where it matters its unit and the call to prefer (unit: "rad", preferred: "ped.setHeading(degrees)" for the heading and camera-rotation natives, which take and return RADIANS), and audited: { names, defaults, minArgs } for natives whose trailing arguments may be left out (IS_PED_USING_ANY_SCENARIO(ped) reads as (ped, false)). GET_PLAYER_INDEX() is the int a native wants for "player".', example: 'return [native.find("vehicle door"), native.info("SET_ENTITY_HEADING")]' },

  // ---- knowledge --------------------------------------------------------------------------------------------
  { name: 'facts.query', sig: 'await facts.query(kind, { where, sort, select, limit, group, near, within, query, explain, measure, ...filter } = {})', returns: 'records (or the selected fields); group: { value: count }; explain: { rows or groups, matched, ranked, warnings, fields?: { unit, from, known, of } }', tags: ['facts', 'query', 'best', 'fastest', 'compare', 'rank', 'list'],
    summary: 'One query over anything known. kind: vehicle, weapon, weapontype, place, interior, area, ped, clothing, animation, object (props), blip, radio, weather, native, api, example. where: { field: value } or { field: [">", 200] } (also >=, <, <=, !=, "in", "has", ["between", [low, high]] inclusive) or a function. sort: a field, "-" first for highest first. near: a position, an entity or a place name (adds distanceM, nearest first). Figures come from the game\'s own files (speed, mass, price, ratings...); size and seat slots use cached measurements. To load one model, use measure: true and where: { id: record.id }. Missing observations are reported in the log and explain.warnings. facts.schema(kind) lists a kind\'s fields.',
    example: 'return await facts.query("vehicle", { where: { class: "motorcycle" }, sort: "-topSpeedKmh", select: ["topSpeedKmh", "accel0to60s", "price"], limit: 5 })' },
  { name: 'facts.schema', sig: 'await facts.schema(kind?)', returns: '{ records, fields: { name: { type, known, of, unit?, from?, values? } } }', tags: ['facts', 'schema', 'fields'],
    summary: 'What can be asked: the fields of a kind, how many records have each, their unit and source, and for a field with few values (class, category, region) those values with counts. With no kind: every kind.', example: 'return (await facts.schema("vehicle")).fields.class.values' },
  { name: 'facts.find', sig: 'await facts.find(query, { kinds, limit = 10 } = {})', returns: 'hits: { kind, id, name, summary, use }[]', tags: ['facts', 'search'],
    summary: 'Search everything known by words: things, the language, examples, wiki pages. kinds narrows it.', example: 'return await facts.find("rocket launcher")' },
  { name: 'facts.get', sig: 'await facts.get(kind, id)  |  facts.count(kind, { by, ...query })  |  facts.where(posOrEntity?)', returns: 'the full record | a number or { value: count } | { pos, areas, nearest }', tags: ['facts'],
    summary: 'Everything on file about one thing; how many of a kind (by: per value of a field); the named areas a position lies in.', example: 'return await facts.count("vehicle", { by: "class" })' },
  { name: 'facts.vehicles', sig: 'await facts.vehicles(q)  |  facts.weapons(q)  |  facts.places(q)  |  facts.peds(q)', returns: 'records', tags: ['facts', 'vehicle', 'weapons', 'places', 'ped'],
    summary: 'facts.query with the kind filled in.', example: 'const [airport] = await facts.places({ query: "H J Edwards Airport" }); if (airport) await me.goto(airport)' },
  { name: 'wiki.search', sig: 'await wiki.search(query, { limit = 8 } = {})  |  wiki.page(title, { section, maxChars = 6000 })', returns: '{ title, snippet, url, games }[]  |  { title, url, text, sections, infobox }', tags: ['wiki', 'lore', 'story', 'mission'],
    summary: 'gta.wiki from the local copy (all 25,000 articles, GTA VI pages first): search, or read a page as plain text with its infobox as fields.', example: 'return (await wiki.page("Nimbus")).infobox' },

  // ---- wardrobe (the player's clothing by piece; the engine's own MetaPed and body operations) ----------------
  // For any ped by handle, the player included, the direct calls are ped.wearLook / ped.strip / metaped.* / ped.setBody.
  { name: 'wardrobe.wear', sig: 'await wardrobe.wear(...pieces)', returns: '{ on: string[], notListed: { name, why }[] }', tags: ['wardrobe', 'clothing', 'outfit', 'dress', 'wear'],
    summary: 'Put clothing, hair, makeup or accessories on the player, several pieces in one call: each is equipped by its item id and reported as on, or with the reason it was not. Pieces are names, item ids ("0x..."), or records from facts.query("clothing", ...).', example: 'const [piece] = await facts.find("black mini skirt", { kinds: ["clothing"], limit: 1 }); return await wardrobe.wear(piece)' },
  { name: 'wardrobe.wearing', sig: 'await wardrobe.wearing(ped?)  |  wardrobe.takeOff(...pieces)  |  wardrobe.undress(ped?)  |  wardrobe.dress(ped?)  |  wardrobe.restore()  |  wardrobe.for(ped)', returns: '{ name, slot }[]', tags: ['wardrobe', 'clothing', 'undress', 'outfit'],
    summary: 'What the character has on (its MetaPed components); take single pieces off; take everything off; put the clothes back (dress, or restore for the player). With a ped, the same for that ped; wardrobe.for(ped) gives inspect / equip / remove / strip / restore / policy bound to it.', example: 'return await wardrobe.wearing()' },
  { name: 'wardrobe.body', sig: 'await wardrobe.body({ control: value, ... }, ped?)', returns: 'envelope', tags: ['wardrobe', 'body', 'shape', 'slider'],
    summary: 'Body-shape controls of the player (or of a ped), several at once: ped.setBody under another name. (await me.body()).value.values lists the controls and their values.', example: 'const now = (await me.body()).value.values; return await wardrobe.body({ [Object.keys(now)[0]]: 0.5 })' },

  // ---- Protocol 4 runtime (direct handle-addressed engine APIs) -----------------------------
  { name: 'Group', sig: 'group(entities, name?) -> Group: .name .members .length .inspect() .layout({ formation, spacing, at, heading }) .hold() .release() .face(targetOrDeg) .scenario(nameOrHash, opts) .strip(opts) .freeze(on) .delete() .report()', returns: 'Group', tags: ['group', 'formation', 'choreography', 'line', 'crowd', 'scene', 'cast', 'batch'],
    summary: 'Several entities acted on as one: what spawn.peds returns, or group(entities) over peds that already exist (from world.scan, spawn.ped...). layout() arranges them in a line/grid/circle/arc; hold() makes all of them stay put and calm, release() lets them go; face(target | degrees) turns them; scenario() starts the same scenario on each; strip() undresses all of them in one settled operation; delete() removes them. report() is what the last operation did, per member. Nothing here touches the player.',
    example: 'const cast = await spawn.peds("cs_brian_heder", 9, { formation: "line", spacing: 0.9, facing: me, hold: true }); await cast.freeze(true); return cast.report()' },
  { name: 'scene', sig: 'scene.start(name, { groups, entities, rules })  |  scene.status(name)  |  scene.stop(name, { cleanup = true })', returns: 'envelope', tags: ['scene', 'choreography', 'cleanup'],
    summary: 'Tracks participants, groups, and reactive rules as a single named scene with deterministic teardown.',
    example: 'await scene.start("runway", { groups: [cast.name] }); await scene.stop("runway", { cleanup: true })' },
  { name: 'metaped', sig: 'metaped.inspect(ped)  |  metaped.probe(ped, item)  |  metaped.equip(ped, item)  |  metaped.remove(ped, item)  |  metaped.strip(peds, opts)  |  metaped.restore(ped)  |  metaped.policy(ped, { stayUndressed, lockHair, lockCosmetics, lockBody })', returns: 'envelope', tags: ['metaped', 'wardrobe', 'npc', 'undress', 'appearance', 'clothing'],
    summary: 'Direct handle-addressed MetaPed appearance control for ANY ped (player or NPC): inspect components, probe item compatibility before equipping, update clothing on multiple peds in one shared-settling call, and manage independent clothing/hair/cosmetic policies.',
    example: 'return await metaped.inspect(me)' },
  { name: 'cam', sig: 'cam.acquire()  |  cam.lookAt(target, { distance, height, angleDeg, fov })  |  cam.closeup(ped, part)  |  cam.status()  |  cam.release()', returns: 'envelope', tags: ['camera', 'shot', 'focus', 'visual'],
    summary: 'Exclusive-lease safe camera director. Never moves the player as a fallback; reports director framing separately from unverified optical focus and always restores on release or disconnect. shot({ focus: target }) wraps acquire -> lookAt -> capture -> release.',
    example: 'await shot({ focus: cast, distance: 6 })' },
  { name: 'anim', sig: 'anim.resolve(query, opts)  |  anim.clips(queryOrDict, { limit, clipsPerDict })  |  anim.scenario(ped, nameOrHash, opts)  |  anim.scenarios(opts)  |  anim.usePoint(ped, point)  |  anim.dictionary(dict, "status" | "request" | "load" | "remove")  |  anim.play(ped, dict, clip)  |  anim.state(ped)  |  anim.scene.play(scene, { roles, vars, origin }) / .recipe(scene) / .create(scene) / .of(id) / .state(sceneOrPed) / .describe(scene)', returns: 'resolve: { candidates: [{ mechanism: "scenario" | "dictionary", playable, ... }], animscene }; clips: { available, dicts: [{ dict, clipCount, clips: [{ clip, duration }] }] }; the rest: envelope', tags: ['animation', 'anim', 'scenario', 'animscene', 'activity', 'sequence', 'clip', 'clips', 'dictionary', 'dance', 'emote', 'scene'],
    summary: 'Animation, by mechanism, each said for what it is. A SCENARIO is something a ped can be told to do by hash (anim.scenario / ped.scenario; anim.scenarios() finds scenario points in the world, anim.usePoint() sends a ped to one). A clip DICTIONARY is an asset: anim.clips(words) searches the game\'s clip dictionaries and lists the clips inside one with durations; a dictionary name is never a playable scenario, and anim.play(ped, dict, clip) streams it and checks playback. anim.perform(ped, words) searches and tries clips. anim.sequence directs your own cast. An ANIMSCENE is the game\'s own multi-actor scripted sequence (a greeting, a sit-down): anim.scene.recipe(hash) reads how the game\'s scripts set one up (roles, variables), anim.scene.play(hash, { roles, vars }) plays it with your cast where they stand, and anim.scene.create gives a scene object to drive step by step (see help("anim.scene.play")). anim.resolve(query) sorts what matches a word into those mechanisms. To see how the game itself starts one: scripts.callers("CREATE_ANIM_SCENE") and scripts.search(words).',
    example: 'return await anim.resolve("flirty", { actor: ped })' },
  { name: 'scripts', sig: 'scripts.threads()  |  scripts.describe(nameOrHash)  |  scripts.start(nameOrHash)  |  scripts.status(threadId)  |  scripts.stop(threadId)  |  scripts.types({ identityHash, name, moduleHash, limit })  |  scripts.type(hash)  |  scripts.methods(object)  |  scripts.call(object, method, ...args)  |  scripts.release(object)', returns: 'envelope', tags: ['script', 'vm', 'reflection', 'activity', 'thread', 'running'],
    summary: 'The game\'s script VM as it runs: the live threads, one script\'s state, starting and stopping a script, and the VM\'s managed object types. What a script DOES is in its source: scripts.search / scripts.source.',
    example: 'return await scripts.threads()' },
  { name: "scripts.source", sig: "scripts.search(query, { limit = 10 })  |  scripts.source(nameOrHash, { search, maxChars = 6000, line, context = 2 })  |  scripts.callers(nativeName, { limit = 20 })  |  scripts.index()", returns: "search: { indexed, results: [{ script, hash, match: \"name\" | \"uses\" | \"calls\" | \"text\", hits, via }] }; source: { found, script, totalLines, text, matches?, matchLines?, nextLine? }; callers: { scripts, calls, callers: [{ script, count, lines, sample }] }", tags: ["script","scripts","source","decompiled","decompile","mission","trigger","how","game logic","callers","read","search","native usage"],
    summary: "Read GTA VI's own scripts, decompiled: how the game itself does a thing, with the exact natives and arguments its authors wrote. scripts.search(words) finds scripts by their name, by the names and texts they use (ped and scene names, Hash(\"...\")), by the natives they call, and last by plain text. scripts.source(name, { search }) shows the matching lines with line numbers (\"123>\" marks a match; search may be \"/regex/\"); without search it reads the code from the top, or from { line }. scripts.callers(\"CREATE_ANIM_SCENE\") lists which scripts call a native, how often, with a sample line: the surest way to learn a native's real arguments. Works with the game closed. indexed: false means the scripts were not decompiled on this machine yet (the reason says how), never that the game has no such script. Names the decompiler had no text for stand as hashes (0x1234ABCD): searching a word also looks for its hash.",
    example: "const hits = await scripts.search(\"handshake\", { limit: 5 }); const src = await scripts.source(hits.results[0].script, { search: hits.results[0].via[0] }); return { hits: hits.results.map(r => r.script), lines: src.text }" },
  { name: "hooks", sig: "hooks.watch(what, { for = 15000, max = 2000, args = true, name } = {})  |  hooks.read(name?, { since, limit = 200 })  |  hooks.top(name?, { limit = 40 })  |  hooks.list()  |  hooks.stop(name?)", returns: "watch: { name, watching, state }; read: { calls: [{ t, native, thread, script, args, ret }], dropped }; list: watches; stop: { stopped }", tags: ["hook","hooks","watch","wiretap","trace","intercept","record","capture","discovery","native calls","what does the game call"],
    summary: "Watch what the game itself calls. hooks.watch(what) records every call of the natives named: a native (\"CREATE_ANIM_SCENE\"), a namespace (\"ANIMSCENE\", \"TASK\"), or a list; each record has the time, the script thread and script that called, the arguments and the return value, in call order. Start a watch, make the thing happen in the game (or let the game do it), then hooks.read() and replay the same calls yourself with native.* . for: how long it records; hooks.stop() ends it early. This needs the addon's in-process hook engine: an addon built without it makes these calls throw with that reason (game.capabilities() lists what a build has), and trace.start({ include }) is then the older, capped recorder. With scripts.callers() it answers \"how does the game do X\" from both sides: the source and the live calls.",
    example: "await hooks.watch([\"ANIMSCENE\", \"TASK_START_SCENARIO_IN_PLACE_HASH\"], { for: 20000, name: \"scene-watch\" }); await sleep(20000); return (await hooks.read(\"scene-watch\")).calls.slice(0, 40)" },
  { name: "mem", sig: "mem.module()  |  mem.read(address, typeOrBytes = 16, { count = 1 } = {})  |  mem.scan(pattern, { limit = 8 } = {})  |  mem.write(address, value, { type, confirm })", returns: "module: { base, size, build }; read: { address, value | values | hex }; scan: { matches: address[] }; write: { written }", tags: ["memory","mem","read","write","pointer","address","offset","struct","scan","pattern","rva","engine"],
    summary: "The game's memory, for what no native exposes. address: a number or \"0x...\" string, or \"base+0x1234\" for an offset in the game's image (mem.module() gives base and size). mem.read(address, type): type is u8, u16, u32, u64, i32, f32, f64, ptr or cstr, or a byte count for raw hex; count reads an array. mem.scan(\"48 8B ?? 05\") finds a byte pattern in the image (?? is any byte). mem.write changes memory and can crash the game or corrupt a save: it only runs with { confirm: true }, and the user should hear so first. Reads are guarded (a bad address is an error, not a crash). This needs the addon's memory provider: a build without it throws with that reason.",
    example: "const m = await mem.module(); return await mem.read(\"base+0x0\", \"u16\")" },
  { name: "looks", sig: "looks.list(pedOrModel)  |  looks.query(pedOrModel, { has, lacks, where, limit })  |  looks.wear(ped, index, donorModel?)  |  looks.copy(fromPed, toPed, index = 0)", returns: "list: { count, looks: [{ index, id, ... }] }; query: { looks, of, decided, reason? }; wear / copy: { applied, index }", tags: ["look","looks","variant","outfit","appearance","model","wear","character","clothing","accessories"],
    summary: "A Look is one complete authored variant of a ped model: its outfit, hair and accessories together. A model has from one to over a hundred. looks.list(ped) lists a live ped's; looks.list(\"model_name\") a model's, where the addon can read them without a ped. looks.wear(ped, index) is ped.wearLook(index): applied to that ped by handle, any ped. looks.copy(from, to) dresses one ped as another. looks.query filters by what a Look consists of (has / lacks: words for parts, such as \"hat\" or \"jacket\"; where: a function of the look) and answers decided: false with the reason when this addon build lists Looks by index and id only: then wear a Look on one ped and read ped.metaped() to see its parts.",
    example: "const ped = await spawn.ped(\"cs_brian_heder\", { hold: true }); const { looks: list } = (await looks.list(ped)).value; await ped.wearLook(list[list.length - 1].index); return (await ped.metaped()).value" },
  { name: 'trace', sig: 'trace.start({ include, duration })  |  trace.status()  |  trace.stop()', returns: 'envelope', tags: ['trace', 'record', 'replay', 'discovery'],
    summary: 'Records Auteur operations losslessly and optionally coordinates ViceHook native tracing for activity discovery.',
    example: 'await trace.start({ include: ["TASK", "ANIMSCENE"], duration: 15000 }); const rep = await trace.stop(); return rep' },
  { name: 'game.when', sig: 'game.when(trigger, { then, once, cooldownMs, debounceMs, forMs, name })  |  game.rules()  |  game.stopRule(name)  |  game.capabilities()  |  game.stats()  |  game.evidence()', returns: 'envelope', tags: ['game', 'rule', 'trigger', 'reactive', 'capabilities', 'probe'],
    summary: 'Declarative game-side reactive rules (rising/falling edges, cooldowns, cleanup) plus live capability, stats, and evidence inspection.',
    example: 'return await game.capabilities()' },
];

// What the language modules add (mcp/lang/modules/*.mjs): an entry named like an existing one takes its place.
for (const m of MODULES) for (const a of m.api) {
  const entry = { tags: [], returns: '', ...a, module: m.name };
  const at = API.findIndex(x => x.name === entry.name);
  if (at >= 0) API[at] = entry; else API.push(entry);
}

// A reference entry may describe several spellings. Only completed calls are
// candidates for verification. A successful dispatch alone says nothing about the world.
const changes = {
  'game.clock': 'clock', 'game.notify': 'notification', 'game.hud': 'job', 'game.every': 'job', 'game.job': 'job',
  'me.teleport': 'position', 'me.goto': 'position', 'me.give': 'inventory', 'me.heal': 'health',
  'me.enter': 'seat', 'me.leave': 'seat', Entity: 'entity', Ped: 'tasks', Vehicle: 'occupants',
  'world.explode': 'world',
  native: 'depends on native', 'wardrobe.wear': 'clothing', 'wardrobe.wearing': 'clothing',
  'wardrobe.body': 'body controls', log: 'log', check: 'checks', shot: 'images',
  'spawn.peds': 'entities', 'me.switchTo': 'player ped', looks: 'appearance', hooks: 'hooks', mem: 'memory',
};
const required = {
  'me.teleport': ['pos'], 'me.goto': ['pos', 'place'], 'me.enter': ['seat'], 'me.leave': ['onFoot'],
  'me.give': ['weapon'], 'me.where': ['pos'], 'world.scan': ['vehicles', 'peds'],
  'game.status': ['build'], 'game.every': ['name', 'state'], 'game.hud': ['name'],
  'wardrobe.wear': ['on', 'notListed'],
  entity: ['handle'], 'spawn.peds': ['members'],
};
export const operations = new Map();
for (const a of API) {
  const creates = a.name.startsWith('spawn.') && a.name !== 'spawn.recent' && a.name !== 'spawn.peds';
  const methods = [...a.sig.matchAll(/(?:^|\|\s*)(?:await )?([\w.]+)\(/g)].map(m => m[1]);
  a.contract = {
    methods, needs: /^(facts|wiki)/.test(a.name) ? 'knowledge' : 'session',
    changes: creates ? 'entity' : a.changes || changes[a.name] || null,
    verify: { truthy: ({'me.leave':'onFoot','me.give':'carried'})[a.name], required: creates ? ['handle'] : a.required || required[a.name] || [], result: a.returns, check: 'assert outcome in caller' },
  };
  for (const method of [a.name, ...methods]) operations.set(method, a);
}

// ORDER: the order help prints the reference in, and so what an agent reads first. The engine's own primitives lead.
const ORDER = [
  /^(sleep|until|cond|log|check|shot)$/,                     // a script's own flow
  /^me(\.|$)/, /^(Entity|Ped|Vehicle|entity)$/,             // the player and anything by handle
  /^spawn\./, /^(Group|scene)$/, /^(looks|metaped)$/,        // casts and how they look
  /^(cam|anim)$/, /^(scripts|scripts\.source|hooks|trace|mem)$/,  // camera, animation, the game's scripts, hooks, memory
  /^world\./, /^game\./, /^native/,                          // the world, the game, any native
  /^(facts|wiki)\./,                                         // what is known
  /^wardrobe\./,                                             // the player's clothing by piece
];
const rank = a => { const i = ORDER.findIndex(re => re.test(a.name)); return i < 0 ? ORDER.length - 2 : i; };
API.sort((a, b) => rank(a) - rank(b));  // stable: entries keep their order within a group

export const byName = new Map(API.map(a => [a.name, a]));
