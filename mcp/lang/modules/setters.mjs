// What was set, read back from somewhere else. A call that says "verified" has read its own work; here every such call is
// held against a second reader: a native, the game's own record of the thing, or a measurement. Each row of PAIRS is one
// setting. A check per area walks through its rows and asks four things of each: the value changed to what was asked, an
// impossible request to the same living thing is refused and changes nothing (asked before the change and after it), the
// call said "verified", and the old value came back. Rows whose only reader is the call itself have a check of their own.
// docs/readback.md is made from the same rows (tools/data/audit-setters.mjs).

// The fields of settings.read under the names the calls use.
const named = r => {
  const l = r.lamps, on = l && (l.held.headlights ? l.on.headlights : 'auto');
  return {
    kind: r.kind,
    ...(r.kind === 'ped' ? {
      keepTask: r.keepTask, canRagdoll: r.canRagdoll, ragdollFromPlayer: r.ragdollFromPlayerImpact, ragdollBlocking: r.ragdollBlocking,
      ability: r.combatAbility, range: r.combatRange, targetLoss: r.targetLoss, knockedOffVehicle: r.knockedOffVehicle,
      driverAbility: r.driverAbility, driverAggressiveness: r.driverAggressiveness, ...(r.policeIgnore === undefined ? {} : { policeIgnore: r.policeIgnore }),
    } : {}),
    ...(l ? { lights: { on, indicators: l.on.hazard ? 'hazard' : l.on.left ? 'left' : l.on.right ? 'right' : 'off', inside: l.on.cabin } } : {}),
    ...(r.sirenForTraffic === undefined ? {} : { sirenForTraffic: r.sirenForTraffic }),
    ...(r.lights ? { emitters: r.lights.map(x => x.rgb) } : {}),
    ...(r.shaderVectors?.length ? { shaderVectors: r.shaderVectors } : {}),
    state: r.state,
    ...(r.warnings?.length ? { warnings: r.warnings } : {}),  // a record that could not be read is named here
  };
};

export const api = [
  { name: 'Entity.settings', sig: 'entity.settings()', returns: '{ kind, keepTask?, canRagdoll?, ragdollFromPlayer?, ragdollBlocking?, ability?, range?, targetLoss?, knockedOffVehicle?, driverAbility?, driverAggressiveness?, policeIgnore?, lights?: { on, indicators, inside }, sirenForTraffic?, emitters?: [[r, g, b]], shaderVectors?, state, warnings? }',
    tags: ['getter', 'read back', 'is it set', 'headlights on', 'indicator', 'combat ability', 'keep task', 'can ragdoll', 'police ignore', 'light colour', 'what is set'],
    summary: 'The settings of a person, vehicle or prop that no native reads, from the game\'s own records of it. People: keepTask, canRagdoll, ability, range and targetLoss (as ped.behavior sets them), driverAbility and driverAggressiveness, and policeIgnore for the player. Vehicles: lights as vehicle.lights sets them (on: "auto" when the game decides). Things with lamps: emitters, the colour of each light. It changes nothing.',
    example: 'const car = await spawn.vehicle("bogan"); await car.lights({ on: true, indicators: "left" }); return (await car.settings()).lights' },
];

export function install({ req, settled, handleOf }) {
  return { into: { Entity: { async settings() { const r = await req('settings.read', { entity: await handleOf(this) }); return named({ ...settled('settings.read', r), warnings: r.warnings }); } } } };
}

// Every row: what is set by which call and option, what reads it, and the code for it. `read` gives the value, `set` changes
// it, `want` judges the new value (v) against the old (b), `bad` is the impossible request, `back` puts the old value (b) back.
// `tol`: how far two readings of the same value may lie apart. `slow`: seconds the game may take over it.
const AGAIN = 'asked again';  // read by the call itself, without a value, in a request of its own: a weaker proof, and named as such
const row = (area, call, option, sets, getter, code) => ({ area, call, option, sets, getter, ...code });
const E = (...a) => row('entities', ...a), P = (...a) => row('people', ...a), V = (...a) => row('vehicles', ...a), W = (...a) => row('world', ...a), S = (...a) => row('screen and player', ...a), A = (...a) => row(AGAIN, ...a),
  D = (...a) => row(AGAIN + ' about cars, guns and fields', ...a), L = (...a) => row('how a car looks', ...a), T = (...a) => row('places, ties and materials', ...a), M = (...a) => row('more of people', ...a), N = (...a) => row('more of the world', ...a), C = (...a) => row('camera, map and player', ...a), O = (...a) => row('doors', ...a), G = (...a) => row('groups and assemblies', ...a), Q = (...a) => row('what players ask for', ...a), R = (...a) => row(AGAIN + ' about what players ask for', ...a);
const handling = 'the car\'s own memory (vehicle.handling() without values)', slots = 'the slots as the game holds them (vehicle.snapshot())';
const settings = 'the game\'s record (entity.settings)';
export const PAIRS = [
  E('Entity.setPos', '', 'place', 'GET_ENTITY_COORDS', { read: 'native.GET_ENTITY_COORDS(box, false)', set: 'box.setPos([b[0] + 2, b[1] + 1, b[2] + 1], { exact: true })', want: 'far(v, b, 1.5)', bad: 'box.setPos(["here", 1, 2])', back: 'box.setPos(b, { exact: true })', tol: 0.15 }),
  E('Entity.face', '', 'heading', 'GET_ENTITY_HEADING', { read: '(async () => await native.GET_ENTITY_HEADING(box) * 180 / Math.PI)()', set: 'box.face((b + 90) % 360)', want: 'Math.abs(((v - b + 540) % 360) - 180 - 90) < 3', bad: 'box.face(["here", 1, 2])', back: 'box.face(b)', tol: 3 }),
  E('Entity.setHealth', '', 'health', 'GET_ENTITY_HEALTH', { read: 'native.GET_ENTITY_HEALTH(ped)', set: 'ped.setHealth(60)', want: 'v === 60', bad: 'ped.setHealth("plenty")', back: 'ped.setHealth(b)' }),
  E('Entity.freeze', '', 'frozen in place', '_IS_ENTITY_FROZEN', { read: 'native._IS_ENTITY_FROZEN(car)', set: 'car.freeze(true)', want: '!!v && !b', bad: 'car.freeze("maybe")', back: 'car.freeze(false)' }),
  E('Entity.invincible', '', 'takes damage', 'GET_ENTITY_CAN_BE_DAMAGED', { read: 'native.GET_ENTITY_CAN_BE_DAMAGED(car)', set: 'car.invincible(true)', want: '!v && !!b', bad: 'car.invincible("maybe")', back: 'car.invincible(false)' }),
  E('Entity.attachTo', 'and detach', 'fixed to another entity', 'IS_ENTITY_ATTACHED_TO_ENTITY', { read: 'native.IS_ENTITY_ATTACHED_TO_ENTITY(box, car)', set: 'box.attachTo(car, { offset: [0, 0, 2] })', want: '!!v && !b', bad: 'box.attachTo(car, { offset: ["up", 0, 0] })', back: 'box.detach()', also: ['Entity.detach'] }),
  E('Entity.appearance', 'alpha', 'transparency', 'GET_ENTITY_ALPHA', { read: 'native.GET_ENTITY_ALPHA(box)', set: 'box.appearance({ alpha: 120 })', want: 'Math.abs(v - 120) <= 1', bad: 'box.appearance({ alpha: "half" })', back: 'box.appearance({ resetAlpha: true })', also: ['Entity.appearance resetAlpha'] }),
  E('Entity.appearance', 'visible', 'visible', 'IS_ENTITY_VISIBLE', { read: 'native.IS_ENTITY_VISIBLE(box)', set: 'box.appearance({ visible: false })', want: '!v && !!b', bad: 'box.appearance({ visible: "maybe" })', back: 'box.appearance({ visible: true })' }),
  E('Entity.appearance', 'collision', 'solid', 'GET_ENTITY_COLLISION_DISABLED', { read: 'native.GET_ENTITY_COLLISION_DISABLED(box)', set: 'box.appearance({ collision: false })', want: '!!v && !b', bad: 'box.appearance({ collision: "maybe" })', back: 'box.appearance({ collision: true })' }),
  E('Entity.appearance', 'frozen', 'frozen in place', '_IS_ENTITY_FROZEN', { read: 'native._IS_ENTITY_FROZEN(car)', set: 'car.appearance({ frozen: true })', want: '!!v && !b', bad: 'car.appearance({ frozen: "maybe" })', back: 'car.appearance({ frozen: false })' }),
  E('Entity.appearance', 'tint', 'colour variant of the model', 'GET_OBJECT_TINT_INDEX', { read: 'native.GET_OBJECT_TINT_INDEX(box)', set: 'box.appearance({ tint: 3 })', want: 'v === 3', bad: 'box.appearance({ tint: -4 })', back: 'box.appearance({ tint: b })' }),
  E('Entity.appearance', 'scale', 'size', 'the object\'s own scale (entity.viewBox)', { read: '(async () => (await box.viewBox()).scale)()', set: 'box.appearance({ scale: 1.5 })', want: 'v.every(n => Math.abs(n - 1.5) < 0.01)', bad: 'box.appearance({ scale: -2 })', back: 'box.appearance({ scale: 1 })', tol: 0.01 }),
  E('Entity.appearance', 'lights', 'colour of its lamps', settings, { read: '(async () => (await lamp.settings()).emitters)()', set: 'lamp.appearance({ lights: [255, 0, 0] })', want: 'v.length > 0 && v.every(c => c[0] > 200 && c[1] < 10 && c[2] < 10)', bad: 'lamp.appearance({ lights: "no such colour" })', back: 'lamp.appearance({ lights: b[0] })', tol: 3 }),

  P('Ped.hold', 'and release', 'keeps the task, cannot be knocked down', settings, { read: 'pick(ped, "keepTask", "canRagdoll", "ragdollFromPlayer")', set: 'ped.hold()', want: 'v.keepTask && !v.canRagdoll && !v.ragdollFromPlayer', bad: 'ped.hold({ freeze: "maybe" })', back: 'ped.release()', also: ['Ped.release'] }),
  P('Ped.behavior', 'ability', 'how well they fight', settings, { read: 'pick(fighter, "ability")', set: 'fighter.behavior({ ability: b.ability === 2 ? 0 : 2 })', want: 'v.ability === (b.ability === 2 ? 0 : 2)', bad: 'fighter.behavior({ ability: 7 })', back: 'fighter.behavior(b)' }),
  P('Ped.behavior', 'movement', 'whether they advance', 'GET_PED_COMBAT_MOVEMENT', { read: 'native.GET_PED_COMBAT_MOVEMENT(ped)', set: 'ped.behavior({ movement: b === 2 ? 1 : 2 })', want: 'v === (b === 2 ? 1 : 2)', bad: 'ped.behavior({ movement: 9 })', back: 'ped.behavior({ movement: b })' }),
  P('Ped.behavior', 'range', 'how close they fight', 'GET_PED_COMBAT_RANGE', { read: 'native.GET_PED_COMBAT_RANGE(ped)', set: 'ped.behavior({ range: b === 3 ? 0 : 3 })', want: 'v === (b === 3 ? 0 : 3)', bad: 'ped.behavior({ range: 4 })', back: 'ped.behavior({ range: b })' }),
  P('Ped.behavior', 'targetLoss', 'what they do when they lose someone', settings, { read: 'pick(ped, "targetLoss")', set: 'ped.behavior({ targetLoss: b.targetLoss === 1 ? 2 : 1 })', want: 'v.targetLoss === (b.targetLoss === 1 ? 2 : 1)', bad: 'ped.behavior({ targetLoss: 5 })', back: 'ped.behavior(b)' }),
  ...[['drunk', '_HOW_DRUNK_IS_PED'], ['wet', '_GET_PED_WETNESS_AMOUNT'], ['sweat', '_GET_PED_SWEAT']].map(([k, n]) => P('Ped.condition', k, k, n, { read: `native.${n}(tipsy)`, set: `tipsy.condition({ ${k}: 0.8 })`, want: 'Math.abs(v - 0.8) < 0.15', bad: `tipsy.condition({ ${k}: 4 })`, back: `tipsy.condition({ ${k}: b < 0.02 ? 0 : b })`, tol: 0.1 })),
  P('Ped.cuff', '', 'hands cuffed', 'IS_PED_CUFFED', { read: 'native.IS_PED_CUFFED(ped)', set: 'ped.cuff()', want: '!!v && !b', bad: 'ped.cuff("maybe")', back: 'ped.cuff(false)', slow: 4 }),
  P('Ped.crouch', '', 'crouching', 'measured: the head less than 1.35 m above the feet', { read: 'low(squat)', set: 'squat.crouch()', want: 'v && !b', bad: 'squat.crouch("maybe")', back: 'squat.crouch(false)', slow: 4 }),
  P('Ped.side', '', 'whose side they are on', 'GET_PED_RELATIONSHIP_GROUP_HASH', { read: 'native.GET_PED_RELATIONSHIP_GROUP_HASH(ped)', set: 'ped.side("friend")', want: 'v !== b', bad: 'ped.side("the moon")', back: 'ped.side(sideBefore)' }),
  P('Ped.hand', '', 'what they hold', 'IS_ENTITY_ATTACHED_TO_ENTITY', { read: 'native.IS_ENTITY_ATTACHED_TO_ENTITY(box, ped)', set: 'ped.hand(box)', want: '!!v && !b', bad: 'ped.hand(box, { hand: "third" })', back: 'ped.hand(null)' }),
  A('Ped.magazine', 'rounds', 'rounds in the magazine', 'ped.magazine() without values', { read: 'rounds()', set: 'ped.magazine("Klose K17", { rounds: 3, total: 60 })', want: 'v === 3', bad: 'ped.magazine("Klose K17", { rounds: -5, total: 60 })', back: 'ped.magazine("Klose K17", { rounds: b, total: 60 })' }),
  A('Ped.walkStyle', '', 'way of walking', 'ped.walkStyle() without a style', { read: '(async () => (await ped.walkStyle()).style)()', set: 'ped.walkStyle("zombie")', want: 'v === "zombie" && b !== v', bad: 'ped.walkStyle("like a teapot")', back: 'ped.walkStyle(null)', slow: 3 }),
  A('Ped.mood', '', 'mood on the face', 'quiet.mood() without a mood', { read: '(async () => (await quiet.mood()).mood)()', set: 'quiet.mood("angry")', want: 'v === "angry" && b !== v', bad: 'quiet.mood("like a teapot")', back: 'quiet.mood(null)', slow: 3 }),
  P('Vehicle.put', 'and getOut', 'who sits where', 'IS_PED_SITTING_IN_VEHICLE', { read: 'native.IS_PED_SITTING_IN_VEHICLE(ped, car)', set: 'car.put(ped, "driver")', want: '!!v && !b', bad: 'car.put(ped, "roof")', back: 'ped.getOut()', slow: 6 }),
  A('weapons.stats', 'accuracy_spread', 'how wide a gun shoots', 'weapons.stats(weapon) without values', { read: '(async () => (await weapons.stats("Klose K17")).stats.accuracy_spread)()', set: 'weapons.stats("Klose K17", { accuracy_spread: b + 2 })', want: 'Math.abs(v - b - 2) < 0.01', bad: 'weapons.stats("no such gun at all", { accuracy_spread: 1 })', back: 'weapons.resetStats("Klose K17")', tol: 0.001 }),
  P('Ped.knockOut', 'and wakeUp', 'unconscious', 'WAS_PED_KNOCKED_OUT', { read: 'native.WAS_PED_KNOCKED_OUT(fighter)', set: 'fighter.knockOut()', want: '!!v && !b', bad: 'fighter.knockOut({ seconds: -1 })', back: 'fighter.wakeUp()', slow: 4, also: ['Ped.wakeUp'] }),

  V('Vehicle.doors', 'open', 'how far a door stands open', 'GET_VEHICLE_DOOR_ANGLE_RATIO', { read: 'native.GET_VEHICLE_DOOR_ANGLE_RATIO(car, 0)', set: 'car.doors({ open: "driver" })', want: 'v > 0.3', bad: 'car.doors({ open: "roof" })', back: 'car.doors({ close: "driver" })', tol: 0.05, slow: 3, also: ['Vehicle.doors close'] }),
  V('Vehicle.doors', 'lock', 'locked', 'GET_VEHICLE_DOOR_LOCK_STATUS', { read: '(async () => await native.GET_VEHICLE_DOOR_LOCK_STATUS(car) > 1)()', set: 'car.doors({ lock: true })', want: 'v && !b', bad: 'car.doors({ lock: "maybe" })', back: 'car.doors({ lock: false })' }),
  V('Vehicle.windows', '', 'window whole and up', 'IS_VEHICLE_WINDOW_INTACT', { read: 'native.IS_VEHICLE_WINDOW_INTACT(car, 0)', set: 'car.windows("down", "driver")', want: '!v && !!b', bad: 'car.windows("sideways")', back: 'car.windows("up", "driver")', slow: 3 }),
  ...[['on', 'true', '"dim"', '"auto"'], ['indicators', '"left"', '"up"', '"off"'], ['indicators', '"right"', '"up"', '"off"'], ['indicators', '"hazard"', '"up"', '"off"'], ['inside', 'true', null, 'false']]
    .map(([k, v, bad, off]) => V('Vehicle.lights', `${k}: ${v}`, { on: 'headlights', indicators: 'indicators', inside: 'cabin light' }[k], settings, { read: `(async () => (await car.settings()).lights.${k})()`, set: `car.lights({ ${k}: ${v} })`, want: `v === ${v} && v !== b`, bad: bad ? `car.lights({ ${k}: ${bad} })` : 'car.lights({ inside: "maybe" })', back: `car.lights({ ${k}: ${off} })` })),
  V('Vehicle.lights', 'on: false', 'headlights held off', settings, { read: '(async () => (await car.settings()).lights.on)()', set: 'car.lights({ on: false })', want: 'v === false && b !== v', bad: 'car.lights({ on: 3 })', back: 'car.lights({ on: "auto" })' }),
  V('Vehicle.lights', 'siren: "silent"', 'siren lights', 'IS_VEHICLE_SIREN_ON', { read: 'native.IS_VEHICLE_SIREN_ON(police)', set: 'police.lights({ siren: "silent" })', want: '!!v && !b', bad: 'police.lights({ siren: "loud" })', back: 'police.lights({ siren: false })' }),
  V('Vehicle.lights', 'alarm', 'alarm sounding', 'IS_VEHICLE_ALARM_ACTIVATED', { read: 'native.IS_VEHICLE_ALARM_ACTIVATED(car)', set: 'car.lights({ alarm: true })', want: '!!v && !b', bad: 'car.lights({ alarm: "maybe" })', back: 'car.lights({ alarm: false })' }),
  V('Vehicle.sirenForTraffic', '', 'traffic gives way as to a siren', 'the game\'s list of such vehicles (entity.settings)', { read: '(async () => (await car.settings()).sirenForTraffic)()', set: 'car.sirenForTraffic(true)', want: 'v === true && b === false', bad: 'car.sirenForTraffic("maybe")', back: 'car.sirenForTraffic(false)' }),
  V('Vehicle.engine', '', 'engine running', 'GET_IS_VEHICLE_ENGINE_RUNNING', { read: 'native.GET_IS_VEHICLE_ENGINE_RUNNING(car)', set: 'car.engine(true)', want: '!!v && !b', bad: 'car.engine("maybe")', back: 'car.engine(false)', slow: 4 }),
  V('Vehicle.handling', 'mass', 'mass', '_GET_ENTITY_MASS', { read: 'native._GET_ENTITY_MASS(car)', set: 'car.handling({ mass: b * 2 })', want: 'Math.abs(v - b * 2) < 2', bad: 'car.handling({ mass: -5 })', back: 'car.resetHandling()', tol: 0.5 }),

  W('world.slowMotion', '', 'speed of time', '_GET_SCRIPT_TIME_SCALE', { read: 'native._GET_SCRIPT_TIME_SCALE()', set: 'world.slowMotion(0.5)', want: 'Math.abs(v - 0.5) < 0.02', bad: 'world.slowMotion(-1)', back: 'world.slowMotion(1)', tol: 0.02 }),
  W('game.setClock', '', 'time of day', 'GET_CLOCK_HOURS', { read: 'native.GET_CLOCK_HOURS()', set: 'game.setClock((b + 5) % 24, 10)', want: 'v === (b + 5) % 24', bad: 'game.setClock(77, 0)', back: 'game.setClock(b, 0)' }),
  W('game.weather', '', 'weather', 'GET_PREV_WEATHER_TYPE_HASH_NAME', { read: 'native.GET_PREV_WEATHER_TYPE_HASH_NAME()', set: 'game.weather(/OVERCAST/i.test(weatherBefore.name) ? "SUNNY" : "OVERCAST")', want: 'v !== b', bad: 'game.weather("raining frogs")', back: 'game.weather(weatherBefore.name)' }),
  W('world.look', '{ variable: value }', 'one variable of the picture\'s look', 'world.lookValue', { read: '(async () => (await world.lookValue("postfx_exposure")).value)()', set: 'world.look({ postfx_exposure: b + 3 })', want: 'v - b > 2', bad: 'world.look({ no_such_variable: 1 })', back: 'world.look(null)', tol: 0.6 }),
  W('world.population', 'people', 'how many people the streets get', 'the number itself in the game\'s memory', { read: 'density()', set: 'world.population({ people: 0.25, seconds: 40 })', want: 'Math.abs(v - 0.25) < 0.01', bad: 'world.population({ people: 9 })', back: 'world.population(null)', tol: 0.01 }),
  W('law.setWanted', '', 'wanted level', 'GET_PLAYER_WANTED_LEVEL', { read: 'native.GET_PLAYER_WANTED_LEVEL(me)', set: 'law.setWanted(2)', want: 'v === 2', bad: 'law.setWanted(9)', back: 'law.clear()', slow: 3 }),
  W('law.ignorePlayer', '', 'police look away', settings, { read: '(async () => (await me.settings()).policeIgnore)()', set: 'law.ignorePlayer(true)', want: 'v === true && b === false', back: 'law.ignorePlayer(false)', bad: 'law.ignorePlayer("maybe")' }),

  S('hud.mark', '', 'mark on the map', 'DOES_BLIP_EXIST', { read: '(async () => mark ? !!await native.DOES_BLIP_EXIST(mark.mark) : false)()', set: '(async () => (mark = await hud.mark(car)))()', want: 'v && !b', bad: 'hud.mark(car, { scale: "big" })', back: '(async () => { await hud.unmark(mark); mark = null; })()' }),
  S('hud.mark', 'icon', 'which icon the mark has', 'the blip itself (settings.read)', { read: '(async () => iconOf(mark))()', set: '(async () => (mark = await hud.mark(car, { icon: "0x929328BB" })))()', want: 'v === 0x929328BB && v !== b', bad: 'hud.mark(car, { icon: true })', back: '(async () => { await hud.unmark(mark); mark = null; })()' }),
  S('hud.mark', 'scale', 'how large the mark is drawn', 'the blip itself, against a mark without a size', { read: '(async () => mark ? await sizeOf(mark) / await sizeOf(plainMark) : 1)()', set: '(async () => (mark = await hud.mark(car, { scale: 2 })))()', want: 'Math.abs(v - 2) < 0.01', bad: 'hud.mark(car, { scale: 40 })', back: '(async () => { await hud.unmark(mark); mark = null; })()' }),
  A('hud.label', '', 'a text of the game', 'hud.label(name)', { read: '(async () => (await hud.label("CT_CONTACTS")).text)()', set: 'hud.label("CT_CONTACTS", "Audit")', want: 'v === "Audit" && b !== v', bad: 'hud.label("", "Audit")', back: 'hud.label("CT_CONTACTS", null)' }),
  S('cam.set', 'fov', 'field of view', 'GET_FINAL_RENDERED_CAM_FOV', { read: 'native.GET_FINAL_RENDERED_CAM_FOV()', set: 'cam.set({ pos: [p[0], p[1] - 6, p[2] + 2], target: p, fov: 28 })', want: 'Math.abs(v - 28) < 1', bad: 'cam.set({ pos: ["a"], target: p })', back: 'cam.release()', tol: 6, slow: 3 }),
  S('cam.view', '', 'first or third person', '_IS_IN_FULL_FIRST_PERSON_MODE', { read: 'native._IS_IN_FULL_FIRST_PERSON_MODE()', set: 'cam.view("first")', want: '!!v && !b', bad: 'cam.view("sideways")', back: 'cam.view("game")', slow: 3 }),

  // ---- options a second reader was missing for until 24 December, evening ----
  // How one car drives: the values stand in the car's own memory, and are asked for again in a later request.
  ...[['speedCap', 'top speed', '20'], ['turnCap', 'how fast it may turn', '2'], ['brakeForce', 'force of the brakes', 'b * 0.5'], ['handbrakeForce', 'force of the handbrake', 'b * 0.5'], ['steeringLock', 'how far the wheels turn', '0.4'], ['brakeBias', 'share of the braking at the front', '0.3'], ['tractionBias', 'share of the drive at the front', '0.6'], ['lowSpeedTractionLoss', 'wheelspin at the start', '1.1'], ['upshift', 'when it shifts up', '0.8'], ['wheelMass', 'mass of a wheel', '40'], ['estimatedTopSpeed', 'top speed as drivers of the game estimate it', '30']]
    .map(([k, what, to]) => D('Vehicle.handling', k, what, handling, { read: `drives("${k}")`, set: `car.handling({ ${k}: ${to} })`, want: `Math.abs(v - (${to})) < 0.001 && v !== b`, bad: `car.handling({ ${k}: -5 })`, back: 'car.resetHandling()', tol: 0.001, also: ['Vehicle.resetHandling'] })),
  D('Vehicle.handling', 'gearRatios', 'gear ratios', handling, { read: 'drives("gearRatios")', set: 'car.handling({ gearRatios: [null, 2] })', want: 'Math.abs(v[1] - 2) < 0.001 && Math.abs(b[1] - 2) > 0.1 && v[2] === b[2]', bad: 'car.handling({ gearRatios: [null, 0] })', back: 'car.resetHandling()', tol: 0.001 }),
  D('Entity.field', 'value', 'a field of a vehicle', 'entity.field(name) without a value', { read: '(async () => (await car.field("vehicle.top_speed_modifier")).value)()', set: 'car.field("vehicle.top_speed_modifier", b + 5)', want: 'v === b + 5', bad: 'car.field("vehicle.top_speed_modifier", "fast")', back: 'car.field("vehicle.top_speed_modifier", b)' }),
  D('world.field', 'value', 'a field of the world', 'world.field(name) without a value', { read: '(async () => (await world.field("weather.snow_level")).value)()', set: 'world.field("weather.snow_level", 0.3)', want: 'Math.abs(v - 0.3) < 0.001 && v !== b', bad: 'world.field("weather.snow_level", "deep")', back: 'world.field("weather.snow_level", b)', tol: 0.001 }),
  ...['recoil_accuracy_max', 'recoil_error_time', 'recoil_recovery_rate'].map(k => D('weapons.stats', k, 'how a gun recovers', 'weapons.stats(weapon) without values', { read: `(async () => (await weapons.stats("Klose K17")).stats.${k})()`, set: `weapons.stats("Klose K17", { ${k}: b + 1 })`, want: 'Math.abs(v - b - 1) < 0.01', bad: `weapons.stats("Klose K17", { ${k}: 500 })`, back: 'weapons.resetStats("Klose K17")', tol: 0.001, also: ['weapons.resetStats'] })),

  // How a car looks: vehicle.snapshot() asks the game for every slot, apart from the calls that fill them.
  ...[['', 'paint', 'primary', '"red"'], ['layer', 'second paint', 'secondary', '"white", { layer: "secondary" }']].map(([o, what, slot, args]) => L('Vehicle.paint', o, what, slots, { read: `slot("${slot}")`, set: `car.paint(${args})`, want: 'v !== b && v !== "0x00000000"', bad: o ? 'car.paint("white", { layer: "roof" })' : 'car.paint("no such colour")', back: 'car.restore(look0)', slow: 3, also: ['Vehicle.restore'] })),
  L('Vehicle.paint', 'exact', 'a colour of its own', 'vehicle.snapshot(): the exact colour held for the car', { read: '(async () => (await car.snapshot()).value.snapshot.exact)()', set: 'car.paint("#3FA7D6", { exact: true })', want: '!b && String(v) === "63,167,214"', bad: 'car.paint("no such colour", { exact: true })', back: 'car.restore(look0)', slow: 4 }),
  L('Vehicle.setColour', '', 'colour of one slot', slots, { read: 'slot("secondary")', set: 'car.setColour("0x96853611", "yellow")', want: 'v !== b', bad: 'car.setColour("0x96853611", "no such colour")', back: 'car.restore(look0)', slow: 3 }),
  L('Vehicle.windowTint', '', 'window tint', slots, { read: 'slot("tint")', set: 'car.windowTint(0.7)', want: 'v !== b', bad: 'car.windowTint("no such tint")', back: 'car.restore(look0)', slow: 3 }),
  L('Vehicle.wheels', '', 'rims', slots, { read: 'slot("rims")', set: 'car.wheels(otherRim)', want: 'v !== b && v === otherRim', bad: 'car.wheels("no such rim")', back: 'car.restore(look0)', slow: 3 }),
  L('Vehicle.wheels', 'colour', 'colour of the rims', slots, { read: 'slot("rimColour")', set: 'car.wheels(otherRim, { colour: "red" })', want: 'v !== b', bad: 'car.wheels(otherRim, { colour: "no such colour" })', back: 'car.restore(look0)', slow: 3 }),
  L('Vehicle.fit', 'and slot', 'a part of the car', slots, { read: 'slot(partSlot)', set: 'car.fit(otherPart, { slot: partSlot })', want: 'v !== b && v === otherPart', bad: 'car.fit("no such part", { slot: partSlot })', back: 'car.restore(look0)', slow: 3, also: ['Vehicle.fit slot'] }),
  L('Vehicle.removePart', '', 'a part taken off', slots, { read: 'slot(partSlot)', set: '(async () => { await car.fit(otherPart, { slot: partSlot }); return car.removePart(otherPart); })()', want: '/^0x0+$/.test(v)', bad: 'car.removePart("no such part")', back: 'car.restore(look0)', slow: 3 }),
  L('Vehicle.dirt', '', 'dirt on the car', 'GET_VEHICLE_DIRT_LEVEL', { read: 'native.GET_VEHICLE_DIRT_LEVEL(car)', set: 'car.dirt(b > 0.5 ? 0.1 : 0.9)', want: 'Math.abs(v - (b > 0.5 ? 0.1 : 0.9)) < 0.01', bad: 'car.dirt("filthy")', back: 'car.dirt(b)', tol: 0.02 }),

  // Where things are, what they hang on, and what they are made of.
  ...[['Entity.setPos', 'heading', 'box.setPos(where0, { heading: 70, exact: true })', 'box.setPos(where0, { heading: "north", exact: true })', 'box.setPos(where0, { heading: b, exact: true })'], ['Entity.move', '', 'box.move(where0, 70, { exact: true })', 'box.move(["here", 1, 2], 70)', 'box.move(where0, b, { exact: true })'], ['Entity.setHeading', '', 'box.setHeading(70)', 'box.setHeading("north")', 'box.setHeading(b)']]
    .map(([call, o, set, bad, back]) => T(call, o, 'heading', 'GET_ENTITY_HEADING', { read: '(async () => await native.GET_ENTITY_HEADING(box) * 180 / Math.PI)()', set, want: 'Math.abs(((v - 70 + 540) % 360) - 180) < 3 && Math.abs(((b - 70 + 540) % 360) - 180) > 20', bad, back, tol: 3 })),
  T('Ped.face', '', 'which way someone looks', 'GET_ENTITY_HEADING', { read: '(async () => await native.GET_ENTITY_HEADING(still) * 180 / Math.PI)()', set: 'still.face((b + 90) % 360)', want: 'Math.abs(((v - b + 540) % 360) - 180 - 90) < 4', bad: 'still.face(["here", 1, 2])', back: 'still.face(b)', tol: 4 }),
  T('Entity.attachTo', 'offset', 'where it hangs', 'GET_OFFSET_FROM_ENTITY_GIVEN_WORLD_COORDS', { read: '(async () => native.GET_OFFSET_FROM_ENTITY_GIVEN_WORLD_COORDS(car, await native.GET_ENTITY_COORDS(hung, false)))()', set: 'hung.attachTo(car, { offset: [0.5, -1, 4] })', want: 'Math.hypot(v[0] - 0.5, v[1] + 1, v[2] - 4) < 0.05 && far(v, b, 0.5)', bad: 'hung.attachTo(car, { offset: [0.5, "back", 4] })', back: 'hung.attachTo(car, { offset: [0, 0, 3] })', tol: 0.05 }),
  ...[['rot', '[0, 0, 60]', '["left", 0, 0]'], ['rotDeg', '[0, 0, 60]', '["left", 0, 0]'], ['rotRad', '[0, 0, Math.PI / 3]', '["left", 0, 0]']].map(([k, v, bad]) => T('Entity.attachTo', k, 'how it is turned', 'GET_ENTITY_HEADING of both', { read: '(async () => ((await native.GET_ENTITY_HEADING(hung) - await native.GET_ENTITY_HEADING(car)) * 180 / Math.PI + 720) % 360)()', set: `hung.attachTo(car, { offset: [0, 0, 3], ${k}: ${v} })`, want: 'Math.abs(v - 60) < 2', bad: `hung.attachTo(car, { offset: [0, 0, 3], ${k}: ${bad} })`, back: 'hung.attachTo(car, { offset: [0, 0, 3] })', tol: 2 })),
  T('Entity.attachTo', 'bone', 'which bone it hangs on', 'measured: how far it is from the hand', { read: '(async () => { const h = (await still.bones(["SKEL_R_Hand"])).bones[0].pos, a = await native.GET_ENTITY_COORDS(ball, false); return Math.hypot(h[0] - a[0], h[1] - a[1], h[2] - a[2]) < 0.2; })()', set: 'ball.attachTo(still, { bone: "SKEL_R_Hand" })', want: 'v && !b', bad: 'ball.attachTo(still, { bone: "SKEL_NO_SUCH_BONE" })', back: 'ball.attachTo(still, { offset: [0, 0, 1.5] })' }),
  T('Entity.viewBox', 'min and max', 'the box it is left out of the picture by', 'the object\'s own scale and box (entity.viewBox())', { read: '(async () => { const x = await box.viewBox(); return [...x.box.min, ...x.box.max]; })()', set: 'box.viewBox({ min: [-3, -3, -3], max: [3, 3, 3] })', want: 'v.every((n, i) => Math.abs(n - (i < 3 ? -3 : 3)) < 0.01)', bad: 'box.viewBox({ min: [3, 3, 3], max: [-3, -3, -3] })', back: 'box.viewBox("model")', tol: 0.01, also: ['Entity.viewBox max'] }),
  ...['color', 'colour'].map(k => T('Entity.setMaterial', k, 'colour of a material', 'entity.materials(): the texture bound', { read: 'textureOf(wall)', set: `wall.setMaterial({ ${k}: "#3FA7D6" })`, want: 'v !== b', bad: `wall.setMaterial({ ${k}: "no such colour" })`, back: 'wall.restoreMaterials()', slow: 3, also: ['Entity.restoreMaterials'] })),
  T('Entity.color', '', 'colour of a thing, with its texture kept', 'entity.materials(): the texture bound', { read: 'textureOf(wall)', set: 'wall.color("dark green")', want: 'v !== b', bad: 'wall.color("no such colour")', back: 'wall.restoreMaterials()', slow: 3 }),
  T('Entity.setMaterial', 'param and value', 'a number of a material', 'entity.materials(): the parameter', { read: 'bumps(glass)', set: 'glass.setMaterial({ shader: "glass", param: "Bumpiness", value: 2.5 })', want: 'Math.abs(v - 2.5) < 0.01 && Math.abs(b - 2.5) > 0.1', bad: 'glass.setMaterial({ shader: "glass", param: "NoSuchParameter", value: 2.5 })', back: 'glass.restoreMaterials()', tol: 0.001, also: ['Entity.setMaterial value', 'Entity.setMaterial shader'] }),
  T('Entity.setMaterial', 'texture', 'a texture of a material', 'entity.materials(): the texture bound', { read: 'textureOf(crate)', set: 'crate.setMaterial({ shader: 0, texture: { from: glass } })', want: 'v !== b', bad: 'crate.setMaterial({ shader: 0, texture: { from: "no such model at all" } })', back: 'crate.restoreMaterials()', slow: 3 }),
  T('Entity.setMaterial', 'replace', 'another thing\'s material in the place of one', 'entity.materials(): the kind of material', { read: 'kindOf(crate)', set: 'crate.setMaterial({ shader: 0, replace: { from: "mint_art_canvas_03a" } })', want: 'v !== b && v === "0xBCF03FC1"', bad: 'crate.setMaterial({ shader: 0, replace: { from: "no such model at all" } })', back: 'crate.restoreMaterials()', slow: 3 }),
  T('Entity.setMaterial', 'tint', 'colour variant of the model', 'GET_OBJECT_TINT_INDEX', { read: 'native.GET_OBJECT_TINT_INDEX(box)', set: 'box.setMaterial({ tint: 3 })', want: 'v === 3 && b !== 3', bad: 'box.setMaterial({ tint: -4 })', back: 'box.setMaterial({ tint: b })' }),
  T('Entity.setPicture', '', 'a picture on it', 'entity.materials(): the texture bound', { read: 'textureOf(crate)', set: 'crate.setPicture("#D63F3F")', want: 'v !== b', bad: 'crate.setPicture("C:/no/such/picture.png")', back: 'crate.restoreMaterials()', slow: 3 }),
  T('Entity.appearance', 'color', 'colour of the materials', 'entity.materials(): the texture bound', { read: 'textureOf(wall)', set: 'wall.appearance({ color: "#3FA7D6" })', want: 'v !== b', bad: 'wall.appearance({ color: "no such colour" })', back: 'wall.restoreMaterials()', slow: 3 }),
  T('Entity.name', '', 'name it is found by', 'world.find({ name })', { read: '(async () => (await world.find({ name: "setters-box" })).length)()', set: 'box.name("setters-box")', want: 'v === 1 && b === 0', bad: 'box.name({ no: "name" })', back: 'box.name("setters-box-was")', says: null }),
  T('Entity.tag', 'and untag', 'tag it is found by', 'world.find({ tag })', { read: '(async () => (await world.find({ tag: "setters-tag" })).length)()', set: 'box.tag("setters-tag")', want: 'v === 1 && b === 0', bad: 'box.tag({ no: "tag" })', back: 'box.untag("setters-tag")', says: null, also: ['Entity.untag'] }),

  // More of what a person is.
  M('Ped.hold', 'freeze', 'frozen in place', '_IS_ENTITY_FROZEN', { read: 'native._IS_ENTITY_FROZEN(ped)', set: 'ped.hold({ freeze: true })', want: '!!v && !b', bad: 'ped.hold({ freeze: "maybe" })', back: 'ped.release()', also: ['Ped.release'] }),
  M('Ped.hold', 'resistKnockdown', 'cannot be knocked down', settings, { read: 'pick(ped, "canRagdoll")', set: 'ped.hold({ resistKnockdown: true, freeze: false })', want: '!v.canRagdoll && b.canRagdoll', bad: 'ped.hold({ resistKnockdown: "maybe" })', back: 'ped.release()' }),
  M('Ped.calm', '', 'pays no heed to what happens', '_GET_BLOCKING_OF_NON_TEMPORARY_EVENTS', { read: 'native._GET_BLOCKING_OF_NON_TEMPORARY_EVENTS(ped)', set: 'ped.calm()', want: '!!v && !b', bad: 'ped.calm({ freeze: "maybe" })', back: 'ped.release()' }),
  M('Ped.calm', 'freeze', 'frozen in place', '_IS_ENTITY_FROZEN', { read: 'native._IS_ENTITY_FROZEN(ped)', set: 'ped.calm({ freeze: true })', want: '!!v && !b', bad: 'ped.calm({ freeze: "maybe" })', back: 'ped.release()' }),
  M('Ped.condition', 'marks and clean', 'blood on them', '_IS_BLOODY', { read: 'native._IS_BLOODY(ped)', set: 'ped.condition({ marks: firstMark })', want: '!!v && !b', bad: 'ped.condition({ marks: "no such mark" })', back: 'ped.condition({ clean: true })', slow: 3, also: ['Ped.condition clean'] }),
  D('Ped.magazine', 'total', 'rounds in the magazine and beside it', 'ped.magazine() without values', { read: '(async () => (await rounds(), (await ped.magazine("Klose K17")).weapons[0].total))()', set: 'ped.magazine("Klose K17", { rounds: 5, total: b === 40 ? 50 : 40 })', want: 'v === (b === 40 ? 50 : 40)', bad: 'ped.magazine("Klose K17", { rounds: 5, total: -9 })', back: 'ped.magazine("Klose K17", { rounds: 5, total: b })' }),
  D('Ped.condition', 'limp', 'they limp', 'ped.condition() without values', { read: '(async () => (await ped.condition()).limp)()', set: 'ped.condition({ limp: 0.8 })', want: 'Math.abs(v - 0.8) < 0.15 && b < 0.1', bad: 'ped.condition({ limp: 4 })', back: 'ped.condition({ limp: 0 })', tol: 0.1 }),
  D('sound.output', 'own', 'whether a player of its own is used', 'sound.output() without a value', { read: '(async () => (await sound.output()).own)()', set: 'sound.output({ own: !b })', want: 'v === !b', bad: 'sound.output({ own: "maybe" })', back: 'sound.output({ own: b })', says: null }),
  ...[['volume', '{ volume: 0.05 }', '{ volume: "loud" }', '{ volume: 0.2 }'], ['at', '{ at: [p[0] + 9, p[1] + 9, p[2]] }', '{ at: ["there", 1, 2] }', '{ at: p }']].map(([k, to, bad, back]) => D('sound.set', k, 'how loud a sound is at the camera', 'sound.set(sound) without values: the player\'s own loudness', { read: 'loud()', set: `sound.set(tune, ${to})`, want: 'v < b * 0.8', bad: `sound.set(tune, ${bad})`, back: `sound.set(tune, ${back})`, tol: 0.03, says: null })),
  ...[['rot', '[0, -80, 0]', '["up", 0, 0]', 'far(v, b, 0.15)'], ['move', '[0.3, 0, 0]', '["up", 0, 0]', 'far(v, b, 0.1)'], ['scale', '2', '90', 'far(v, b, 0.05)']].map(([k, to, bad, want]) => M('Ped.pose', k, { rot: 'a limb turned', move: 'a limb moved', scale: 'size of a limb' }[k], 'measured: where the elbow is from the shoulder and the pelvis', { read: `${k === 'move' ? 'shoulder' : 'elbow'}(posed)`, set: `posed.pose({ rightUpperArm: { ${k}: ${to} } })`, want, bad: `posed.pose({ rightUpperArm: { ${k}: ${bad} } })`, back: 'posed.unpose()', tol: 0.05, slow: 2, also: ['Ped.unpose'] })),
  M('Ped.setBody', 'control', 'shape of the body', 'ped.body()', { read: '(async () => (await quiet.body()).value.values.hip_fat ?? 0)()', set: 'quiet.setBody({ hip_fat: b > 0.5 ? 0.1 : 0.9 })', want: 'Math.abs(v - (b > 0.5 ? 0.1 : 0.9)) < 0.03', bad: 'quiet.setBody({ hip_fat: "wide" })', back: 'quiet.setBody({ hip_fat: b })', tol: 0.03, also: ['Ped.setBody'] }),
  M('Ped.strip', '', 'what they wear', 'metaped.components', { read: 'pieces(quiet)', set: 'quiet.strip()', want: 'v.length < b.length', bad: 'quiet.strip({ categories: "no such thing" })', back: 'metaped.restore(quiet)', slow: 5, says: null, also: ['metaped.restore'] }),
  M('wardrobe.wear', '', 'a hat', 'metaped.components', { read: 'hats(quiet)', set: 'wardrobe.wear("black hat", { ped: quiet })', want: 'v.length === 1 && b.length === 0', bad: 'wardrobe.wear({ category: "no such garment", ped: quiet })', back: 'wardrobe.takeOff("hat", { ped: quiet })', slow: 6, says: null }),
  M('wardrobe.takeOff', '', 'no hat', 'metaped.components', { read: '(async () => { if (!hatOn) { hatOn = true; await wardrobe.wear("black hat", { ped: quiet }); } return hats(quiet); })()', set: 'wardrobe.takeOff("hat", { ped: quiet })', want: 'v.length === 0 && b.length === 1', bad: 'wardrobe.takeOff("no such garment", { ped: quiet })', back: 'wardrobe.wear("black hat", { ped: quiet })', slow: 6, says: null }),
  M('Ped.hand', 'hand', 'which hand holds it', 'measured: how far it is from the left hand', { read: '(async () => { const h = (await quiet.bones(["PH_L_Hand"])).bones[0].pos, a = await native.GET_ENTITY_COORDS(ball, false); return Math.hypot(h[0] - a[0], h[1] - a[1], h[2] - a[2]) < 0.15; })()', set: 'quiet.hand(ball, { hand: "left" })', want: 'v && !b', bad: 'quiet.hand(ball, { hand: "third" })', back: '(async () => { await quiet.hand(null); await ball.setPos([p[0], p[1] + 7, p[2] + 2]); })()' }),
  M('Ped.strip', 'categories', 'one kind of clothes off', 'metaped.components', { read: 'kinds(quiet)', set: 'quiet.strip({ categories: ["shoes"] })', want: 'b.includes("shoes") && b.every(k => v.includes(k) === (k !== "shoes"))', bad: 'quiet.strip({ categories: ["shoes", "no such thing"] })', back: 'metaped.restore(quiet)', slow: 5, says: null }),
  ...[['Ped.strip', 'quiet.strip({'], ['metaped.strip', 'metaped.strip(quiet, {'], ['metaped.policy', 'metaped.policy(quiet, {']].map(([call, c]) => M(call, 'stayUndressed', 'they stay undressed', 'metaped.policy without options', { read: 'stays(quiet)', set: `${c} stayUndressed: true })`, want: 'v && !b', bad: `${c} stayUndressed: "maybe" })`, back: '(async () => { await metaped.policy(quiet, { stayUndressed: false }); await metaped.restore(quiet); })()', slow: 5, says: null })),
  M('metaped.strip', '', 'what they wear', 'metaped.components', { read: 'pieces(quiet)', set: 'metaped.strip(quiet)', want: 'v.length < b.length', bad: 'metaped.strip(quiet, { categories: "no such thing" })', back: 'metaped.restore(quiet)', slow: 5, says: null }),
  M('metaped.strip', 'categories', 'one kind of clothes off', 'metaped.components', { read: 'kinds(quiet)', set: 'metaped.strip(quiet, { categories: ["shoes"] })', want: 'b.includes("shoes") && b.every(k => v.includes(k) === (k !== "shoes"))', bad: 'metaped.strip(quiet, { categories: ["shoes", "no such thing"] })', back: 'metaped.restore(quiet)', slow: 5, says: null }),
  M('metaped.remove', '', 'one piece off, and on again by metaped.equip', 'metaped.components', { read: 'pieces(shod)', set: 'metaped.remove(shod, shoe)', want: 'b.includes(shoe) && !v.includes(shoe)', bad: 'metaped.remove(shod, "0x00000001")', back: 'metaped.equip(shod, shoe)', slow: 5, says: null, also: ['metaped.equip'] }),
  M('Ped.equip', '', 'one piece on again', 'metaped.components', { read: 'pieces(shod)', set: 'metaped.remove(shod, shoe)', want: 'b.includes(shoe) && !v.includes(shoe)', bad: 'shod.equip("0x00000001")', back: 'shod.equip(shoe)', slow: 5, says: null }),
  M('world.sides', 'and feeling', 'what two sides think of each other', 'GET_RELATIONSHIP_BETWEEN_PEDS', { read: 'native.GET_RELATIONSHIP_BETWEEN_PEDS(ped, quiet)', set: 'world.sides({ red: [ped], blue: [quiet] }, { feeling: "hate" })', want: 'v !== b', bad: 'world.sides({ red: [ped], blue: [quiet] }, { feeling: "love" })', back: '(async () => { await ped.side(sideBefore); await quiet.side(sideBefore); })()', also: ['world.sides feeling'] }),

  // Several people at once, and things built of parts: read from each of them.
  G('Group.freeze', '', 'all frozen in place', '_IS_ENTITY_FROZEN of each', { read: 'each(e => native._IS_ENTITY_FROZEN(e))', set: 'team.freeze(true)', want: 'v.every(Boolean) && !b.some(Boolean)', bad: 'team.freeze("maybe")', back: 'team.freeze(false)', says: null }),
  G('Group.hold', 'and release', 'all pay no heed to what happens', '_GET_BLOCKING_OF_NON_TEMPORARY_EVENTS of each', { read: 'each(e => native._GET_BLOCKING_OF_NON_TEMPORARY_EVENTS(e))', set: 'team.hold()', want: 'v.every(Boolean) && !b.some(Boolean)', bad: 'team.hold({ freeze: "maybe" })', back: 'team.release()', says: null, also: ['Group.release'] }),
  G('Group.hold', 'freeze', 'all frozen in place', '_IS_ENTITY_FROZEN of each', { read: 'each(e => native._IS_ENTITY_FROZEN(e))', set: 'team.hold({ freeze: true })', want: 'v.every(Boolean) && !b.some(Boolean)', bad: 'team.hold({ freeze: "maybe" })', back: 'team.release()', says: null }),
  G('Group.hold', 'resistKnockdown', 'none can be knocked down', settings + ' of each', { read: 'each(async e => (await e.settings()).canRagdoll)', set: 'team.hold({ resistKnockdown: true, freeze: false })', want: '!v.some(Boolean) && b.every(Boolean)', bad: 'team.hold({ resistKnockdown: "maybe" })', back: 'team.release()', says: null }),
  G('Group.strip', '', 'what each of them wears', 'metaped.components of each', { read: 'each(kinds)', set: 'team.strip()', want: 'v.every((x, i) => x.length < b[i].length && !x.includes("shoes"))', bad: 'team.strip({ categories: "no such thing" })', back: 'each(async e => { const r = await metaped.restore(e); if (r.state !== "verified") throw Error("metaped.restore: " + r.state + ": " + (r.reason ?? JSON.stringify(r.value).slice(0, 120))); })', slow: 5, says: null }),
  G('Group.strip', 'categories', 'one kind of clothes off each', 'metaped.components of each', { read: 'each(kinds)', set: 'team.strip({ categories: ["shoes"] })', want: 'v.every((x, i) => b[i].includes("shoes") && b[i].every(k => x.includes(k) === (k !== "shoes")))', bad: 'team.strip({ categories: ["shoes", "no such thing"] })', back: 'each(async e => { const r = await metaped.restore(e); if (r.state !== "verified") throw Error("metaped.restore: " + r.state + ": " + (r.reason ?? JSON.stringify(r.value).slice(0, 120))); })', slow: 5, says: null }),
  G('Assembly.set', 'lights', 'one part: the colour of its lamps', settings + ' of the part', { read: '(async () => (await lit.part("lamp").settings()).emitters)()', set: 'lit.set("lamp", { lights: [255, 0, 0] })', want: 'v.length > 0 && v.every(c => c[0] > 200 && c[1] < 10 && c[2] < 10) && b.every(c => c[1] > 200)', bad: 'lit.set("lamp", { lights: "no such colour" })', back: 'lit.set("lamp", { lights: [255, 255, 255] })', tol: 3, says: null }),
  G('Assembly.set', 'resetAlpha', 'one part: solid again', 'GET_ENTITY_ALPHA', { read: 'native.GET_ENTITY_ALPHA(lit.part("dim"))', set: 'lit.set("dim", { resetAlpha: true })', want: 'v === 255 && Math.abs(b - 120) <= 1', bad: 'lit.set("dim", { resetAlpha: "maybe" })', back: 'lit.set("dim", { alpha: 120 })', tol: 1, says: null }),
  ...[['bone', 'on another bone', 'a', '{ bone: "wheel_lf", offset: [0, 0, 1] }', '{ bone: "no_such_bone" }', '{ bone: "chassis", offset: [0, 0, 3] }', 'v[1] - b[1] > 1'], ['against', 'against a side of the root', 'a', '{ against: "left" }', '{ against: "nowhere" }', '{ against: null }', 'v[0] - b[0] < -1'], ['gap', 'how far off that side', 's', '{ against: "left", gap: 1 }', '{ against: "left", gap: "wide" }', '{ against: "left", gap: 0 }', 'Math.abs(v[0] - b[0] + 1) < 0.05']]
    .map(([k, what, part, to, bad, back, want]) => G('Assembly.set', k, 'one part: ' + what, 'GET_OFFSET_FROM_ENTITY_GIVEN_WORLD_COORDS', { read: `hangs("${part}")`, set: `rig.set("${part}", ${to})`, want, bad: `rig.set("${part}", ${bad})`, back: `rig.set("${part}", ${back})`, tol: 0.05, says: null })),
  G('Group.strip', 'stayUndressed', 'they stay undressed', 'metaped.policy of each', { read: 'each(stays)', set: 'team.strip({ stayUndressed: true })', want: 'v.every(Boolean) && !b.some(Boolean)', bad: 'team.strip({ stayUndressed: "maybe" })', back: 'each(async e => { await metaped.policy(e, { stayUndressed: false }); await metaped.restore(e); })', slow: 5, says: null }),
  G('Group.face', '', 'which way they look', 'GET_ENTITY_HEADING of each', { read: 'each(async e => await native.GET_ENTITY_HEADING(e) * 180 / Math.PI)', set: 'team.face((b[0] + 90) % 360)', want: 'v.every(x => Math.abs(((x - b[0] + 540) % 360) - 180 - 90) < 5)', bad: 'team.face(["here", 1, 2])', back: 'team.face(b[0])', tol: 6, slow: 3 }),
  G('Assembly.hide', 'and show', 'the whole thing out of sight', 'IS_ENTITY_VISIBLE of a part', { read: '(async () => !!await native.IS_ENTITY_VISIBLE(built.part("a")))()', set: 'built.hide()', want: '!v && b', bad: 'built.set("no such part", { hidden: true })', back: 'built.show()', also: ['Assembly.show'] }),
  G('Assembly.move', '', 'where the whole thing stands', 'GET_ENTITY_COORDS of a part', { read: 'native.GET_ENTITY_COORDS(built.part("a"), false)', set: 'built.move([p[0] + 3, p[1] + 14, p[2] + 6], 0)', want: 'far(v, b, 2.5)', bad: 'built.move(["there", 1, 2])', back: 'built.move([p[0], p[1] + 14, p[2] + 6], 0)', tol: 0.1 }),
  ...[['scale', '1.5', '-2', '1', '(async () => (await built.part("a").viewBox()).scale[0])()', 'Math.abs(v - 1.5) < 0.01'], ['alpha', '120', '"half"', '255', 'native.GET_ENTITY_ALPHA(built.part("a"))', 'Math.abs(v - 120) <= 1'], ['hidden', 'true', '"maybe"', 'false', '(async () => !!await native.IS_ENTITY_VISIBLE(built.part("a")))()', '!v && b'], ['collision', '!!b', '"maybe"', '!b', '(async () => !!await native.GET_ENTITY_COLLISION_DISABLED(built.part("a")))()', 'v !== b'], ['tint', '3', '-4', 'b', 'native.GET_OBJECT_TINT_INDEX(built.part("a"))', 'v === 3 && b !== 3'], ['offset', '[0, 0, 3]', '["up", 0, 0]', '[0, 0, 1]', '(async () => (await native.GET_ENTITY_COORDS(built.part("a"), false))[2] - (await built.root.pos())[2])()', 'Math.abs(v - 3) < 0.1 && Math.abs(b - 1) < 0.1'],
    ['visible', 'false', '"maybe"', 'true', '(async () => !!await native.IS_ENTITY_VISIBLE(built.part("a")))()', '!v && b'], ['frozen', '!b', '"maybe"', 'b', '(async () => !!await native._IS_ENTITY_FROZEN(built.part("a")))()', 'v !== b'],
    ...['rot', 'rotDeg'].map(k => [k, '[0, 0, 90]', '["round", 0, 0]', '[0, 0, 0]', '(async () => await native.GET_ENTITY_HEADING(built.part("a")) * 180 / Math.PI)()', 'Math.abs(((v - b + 540) % 360) - 180 - 90) < 3'])]
    .map(([k, to, bad, back, read, want]) => G('Assembly.set', k, `one part: ${k}`, { scale: 'the object\'s own scale', alpha: 'GET_ENTITY_ALPHA', hidden: 'IS_ENTITY_VISIBLE', collision: 'GET_ENTITY_COLLISION_DISABLED', tint: 'GET_OBJECT_TINT_INDEX', offset: 'GET_ENTITY_COORDS of the part and the root', visible: 'IS_ENTITY_VISIBLE', frozen: '_IS_ENTITY_FROZEN', rot: 'GET_ENTITY_HEADING of the part', rotDeg: 'GET_ENTITY_HEADING of the part' }[k], { read, set: `built.set("a", { ${k}: ${to} })`, want, bad: `built.set("a", { ${k}: ${bad} })`, back: `built.set("a", { ${k}: ${back} })`, tol: k.startsWith('rot') ? 3 : 0.05, says: null, ...(k === 'alpha' ? { back: 'built.set("a", { resetAlpha: true })' } : {}) })),
  G('state.set', 'and delete', 'a value kept for later scripts', 'state.get(key)', { read: 'state.get("setters-key", null)', set: 'state.set("setters-key", 41)', want: 'v === 41 && b === null', bad: 'state.set("setters-key", () => 1)', back: 'state.delete("setters-key")', says: null, also: ['state.delete'] }),

  // More of the world, and of the picture.
  N('game.setClock', 'minutes', 'minute of the day', 'GET_CLOCK_MINUTES', { read: 'native.GET_CLOCK_MINUTES()', set: 'game.setClock(12, (b + 25) % 60)', want: '(v - b + 60) % 60 >= 25 && (v - b + 60) % 60 <= 27', bad: 'game.setClock(12, 77)', back: 'game.setClock(12, b)', tol: 2, says: null }),
  N('law.setWanted', 'hold', 'the level is kept', 'GET_MAX_WANTED_LEVEL', { read: 'native.GET_MAX_WANTED_LEVEL()', set: 'law.setWanted(b === 2 ? 1 : 2, { hold: true, seconds: 30 })', want: 'v === (b === 2 ? 1 : 2)', bad: 'law.setWanted(9, { hold: true })', back: '(async () => { await law.clear(); await law.release(); })()', slow: 4, also: ['law.release', 'law.clear'] }),
  ...['scenarioPeople', 'traffic', 'parked'].map(k => N('world.population', k, `how much of it the streets get: ${k}`, 'the number itself in the game\'s memory', { read: `densityOf("${k}")`, set: `world.population({ ${k}: 0.25, seconds: 40 })`, want: 'Math.abs(v - 0.25) < 0.01', bad: `world.population({ ${k}: 9 })`, back: 'world.population(null)', tol: 0.05 })),
  N('world.look', 'modifier', 'a look over the whole picture', 'GET_TIMECYCLE_MODIFIER_INDEX', { read: '(async () => await native.GET_TIMECYCLE_MODIFIER_INDEX() === nightVision)()', set: 'world.look("EquipmentNightVision", { strength: 0.5 })', want: 'v && !b', bad: 'world.look("no such look at all")', back: 'world.look(null)' }),
  N('world.fire', 'and extinguish', 'fires near a place', 'GET_NUMBER_OF_FIRES_IN_RANGE', { read: '(async () => await native.GET_NUMBER_OF_FIRES_IN_RANGE(fireAt, 8) > 0)()', set: 'world.fire(fireAt, { flames: 20, spread: 0 })', want: 'v && !b', bad: 'world.fire(["there", 1, 2])', back: 'world.extinguish(fireAt, 15)', slow: 4, also: ['world.extinguish'] }),
  N('story.addMoney', '', 'money in the wallet', 'story.status(): the game\'s own accounts', { read: '(async () => (await story.status()).money.wallet)()', set: 'story.addMoney(25)', want: 'v === b + 25', bad: 'story.addMoney("lots")', back: 'story.addMoney(-25)' }),
  N('story.holdSaves', '', 'the game writes no save', 'story.status()', { read: '(async () => shortHold && (await story.status()).savesHeldForS)()', set: 'story.holdSaves(3600)', want: 'v > 3580 && b < 3580', bad: 'story.holdSaves(7200)', back: 'story.holdSaves(60)', tol: 20 }),
  ...[['auto', '(await game.paused()).policy.dialogs', 'b === "leave" ? "dismiss" : "off"', '"maybe"', 'v !== b'], ['afterMs', '(await game.paused()).policy.afterMs', 'b + 700', '"soon"', 'v === b + 700'], ['closeMenuAfter', '(await game.paused()).policy.menuAfterS', 'b + 90', '"soon"', 'v === b + 90'], ['saveWait', '(await game.paused()).policy.savePatienceS', 'b + 20', '"soon"', 'v === b + 20']]
    .map(([k, read, to, bad, want]) => N('game.dialogs', k, 'how dialogs and menus are answered', 'game.paused(): the policy as the addon follows it', { read: `(async () => ${read})()`, set: `game.dialogs({ ${k}: ${to} })`, want, bad: `game.dialogs({ ${k}: ${bad} })`, back: `game.dialogs({ ${k}: ${k === 'auto' ? 'b === "leave" ? "off" : "dismiss"' : 'b'} })` })),
  // What players ask of themselves, the world and their car (gaps_player, gaps_world, your_car).
  Q('Ped.endless', 'stamina', 'stamina is not used up', '_GET_STAMINA_DEPLETION_MULTIPLIER', { read: 'native._GET_STAMINA_DEPLETION_MULTIPLIER(ped)', set: 'ped.endless({ stamina: true })', want: 'v === 0 && b === 1', bad: 'ped.endless({ stamina: "maybe" })', back: 'ped.endless({ stamina: false })' }),
  Q('game.daySpeed', 'dayMinutes', 'how long a day lasts', 'GET_MILLISECONDS_PER_GAME_MINUTE', { read: 'native.GET_MILLISECONDS_PER_GAME_MINUTE()', set: 'game.daySpeed({ dayMinutes: 48 })', want: 'v === 2000 && b !== v', bad: 'game.daySpeed({ dayMinutes: "long" })', back: 'game.daySpeed("normal")' }),
  Q('game.daySpeed', 'stopped', 'the time of day stands still', '_IS_CLOCK_PAUSED', { read: 'native._IS_CLOCK_PAUSED()', set: 'game.daySpeed({ stopped: true })', want: '!!v && !b', bad: 'game.daySpeed({ stopped: "maybe" })', back: 'game.daySpeed({ stopped: false })' }),
  Q('world.water', 'levelM', 'how high all water stands', 'GET_WATER_HEIGHT_NO_WAVES', { read: '(async () => (await native.call("GET_WATER_HEIGHT_NO_WAVES", [[2300, 1290, 2], { buf: 8, name: "z" }], { read: { z: { v: [0, "float"] } } })).buffers.z.fields.v)()', set: 'world.water({ levelM: 2 })', want: 'Math.abs(v - b - 2) < 0.05', bad: 'world.water({ levelM: "high" })', back: 'world.water({ levelM: 0 })', tol: 0.05 }),
  Q('Ped.armour', '', 'the armor they have', '_GET_PED_ARMOUR_ON_BODY_PART', { read: '(async () => Math.max(0, await native._GET_PED_ARMOUR_ON_BODY_PART(me, 1)))()', set: 'me.armour(100)', want: 'v > 50 && b === 0', bad: 'me.armour("plenty")', back: 'me.armour(0)', slow: 5 }),
  Q('me.vision', '', 'seeing by warmth', 'GET_USINGSEETHROUGH', { read: 'native.GET_USINGSEETHROUGH()', set: 'me.vision("heat")', want: '!!v && !b', bad: 'me.vision("x-ray")', back: 'me.vision("normal")' }),
  Q('me.ability', '', 'the meter of the special ability', '_GET_PLAYER_SPECIAL_ABILITY_METER', { read: 'native._GET_PLAYER_SPECIAL_ABILITY_METER(me, 0)', set: 'me.ability(b > 10 ? 10 : 90)', want: 'Math.abs(v - b) > 3', bad: 'me.ability(140)', back: 'me.ability(b / 20 * 100)', tol: 1.5 }),
  Q('Vehicle.roof', '', 'the roof of a convertible', 'GET_CONVERTIBLE_ROOF_STATE', { read: 'native.GET_CONVERTIBLE_ROOF_STATE(cabrio)', set: 'cabrio.roof("down", { instant: true })', want: 'v === 2 && b === 0', bad: 'cabrio.roof("sideways")', back: 'cabrio.roof("up", { instant: true })' }),
  // Somebody made by a script has endless ammo already, so theirs is ended and given back.
  ...[['ammo', false], ['magazine', true]].map(([k, on]) => R('Ped.endless', k, `whether ${k} runs out`, 'ped.endless() without options', { read: `(async () => (await ped.endless()).${k})()`, set: `ped.endless({ ${k}: ${on} })`, want: `v === ${on} && b === ${!on}`, bad: `ped.endless({ ${k}: "maybe" })`, back: `ped.endless({ ${k}: ${!on} })` })),
  R('Entity.gravity', '', 'whether it falls', 'entity.gravity() without a word', { read: '(async () => (await box.gravity()).gravity)()', set: 'box.gravity(true)', want: 'v === true && b === false', bad: 'box.gravity("maybe")', back: 'box.gravity(false)' }),
  R('world.water', 'waves', 'how rough the sea is', 'world.water() without options', { read: '(async () => (await world.water()).waves)()', set: 'world.water({ waves: 9 })', want: 'v === 9 && b === "weather"', bad: 'world.water({ waves: 40 })', back: 'world.water({ waves: "weather" })' }),
  R('world.wind', 'atLeastKmh', 'the least wind', 'world.wind() without options', { read: '(async () => (await world.wind()).atLeastKmh)()', set: 'world.wind({ atLeastKmh: 36 })', want: 'v === 36 && b === 0', bad: 'world.wind({ atLeastKmh: 400 })', back: 'world.wind("normal")' }),
  R('world.wind', 'toward', 'where the wind blows to', 'world.wind() without options', { read: '(async () => (await world.wind()).toward ?? null)()', set: 'world.wind({ toward: 90 })', want: 'v === 90 && b === null', bad: 'world.wind({ toward: "east" })', back: 'world.wind("normal")' }),
  R('Vehicle.fuel', '', 'what is in the tank', 'vehicle.fuel() without a number', { read: '(async () => (await car.fuel()).percent)()', set: 'car.fuel(20)', want: 'Math.abs(v - 20) < 1 && b > 30', bad: 'car.fuel(140)', back: 'car.fuel(b)', tol: 1 }),
  N('game.every', 'and stopJob', 'work done over and over', 'game.job(name)', { read: '(async () => (await game.jobs()).some(j => j.name === "setters-job" && j.state === "running"))()', set: 'game.every(200, [["GET_GAME_TIMER"]], { name: "setters-job", for: 20000 })', want: 'v && !b', bad: 'game.every(200, [["NO_SUCH_NATIVE_AT_ALL"]], { name: "setters-job", for: 20000 })', back: 'game.stopJob("setters-job")', says: null, also: ['game.stopJob', 'game.every name'] }),
  N('game.weather', 'freeze', 'the weather is held', 'the game\'s weather state (world.field("weather.frozen"))', { read: '(async () => thawed && (await world.field("weather.frozen")).value)()', set: 'game.weather(weatherBefore.name, { freeze: true })', want: 'v === 1 && b === 0', bad: 'game.weather(weatherBefore.name, { freeze: "maybe" })', back: 'game.weather(weatherBefore.name, { freeze: false })' }),
  N('game.weather', 'transitionS', 'the weather it is turning to', 'GET_PREV_ and GET_NEXT_WEATHER_TYPE_HASH_NAME', { read: '(async () => thawed && [Number(await native.GET_PREV_WEATHER_TYPE_HASH_NAME()), Number(await native.GET_NEXT_WEATHER_TYPE_HASH_NAME())])()', set: '(async () => { const r = await game.weather(/OVERCAST/i.test(weatherBefore.name) ? "SUNNY" : "OVERCAST", { transitionS: 3 }); if (Number(await native.GET_PREV_WEATHER_TYPE_HASH_NAME()) === Number(await native.GET_NEXT_WEATHER_TYPE_HASH_NAME())) throw new Error("it changed at once"); return r; })()', want: 'v[0] !== b[0]', says: null, slow: 6, bad: 'game.weather("OVERCAST", { transitionS: "slow" })', back: 'game.weather(weatherBefore.name)' }),
  N('mem.write', '', 'a number in the game\'s memory (the icon of a mark)', 'mem.read, by way of the game\'s own list of marks', { read: 'iconOf(ownMark)', set: 'mem.write(ownMark.at, 0x929328BB, { type: "u32", confirm: true })', want: 'v === 0x929328BB && v !== b', bad: 'mem.write(ownMark.at, 1, { type: "u32" })', back: 'mem.write(ownMark.at, b, { type: "u32", confirm: true })', says: null }),
  N('radio.tune', '', 'the station', '_GET_PLAYER_RADIO_STATION_HASH', { read: '(async () => seated && Number(await native._GET_PLAYER_RADIO_STATION_HASH()) >>> 0)()', set: 'radio.tune(b === 0xF3992334 ? "Back Country Radio" : "AfroBank FM")', want: 'v === (b === 0xF3992334 ? 0xF2082835 : 0xF3992334)', bad: 'radio.tune("no such station at all")', back: 'radio.tune(b === 0 ? null : "0x" + b.toString(16))', slow: 4 }),
  O('Door.open', 'share', 'how far a door stands open', 'the game\'s record of the door (door.state())', { read: '(async () => (await door.state()).open)()', set: 'door.open({ share: 0.5, instant: true })', want: 'Math.abs(v - 0.5) < 0.05 && b < 0.05', bad: 'door.open({ share: 40 })', back: 'door.close({ instant: true })', tol: 0.05, slow: 3, also: ['Door.close'] }),
  O('Door.lock', '', 'a door is locked', 'the game\'s record of the door (door.state())', { read: '(async () => (await door.state()).locked)()', set: 'door.lock()', want: 'v && !b', bad: 'door.close({ lock: "maybe" })', back: 'door.unlock()', slow: 3, also: ['Door.unlock'] }),
  C('cam.set', 'pos', 'where the camera stands', 'GET_FINAL_RENDERED_CAM_COORD', { read: 'native.GET_FINAL_RENDERED_CAM_COORD()', set: 'cam.set({ pos: [p[0], p[1] - 9, p[2] + 4], target: p })', want: 'far(v, b, 1) && !far(v, [p[0], p[1] - 9, p[2] + 4], 0.2)', bad: 'cam.set({ pos: ["a"], target: p })', back: 'cam.release()', tol: 0.5, slow: 3, also: ['cam.release', 'cam.set'] }),
  ...[['rot', 0, 'cam.set({ pos: [p[0], p[1] - 9, p[2] + 4], rot: [-25, 0, 40] })', 'cam.set({ pos: [p[0], p[1] - 9, p[2] + 4], rot: ["down", 0, 40] })', 'Math.abs(v[0] + 25) < 1 && Math.abs(v[2] - 40) < 1'], ['roll', 1, 'cam.set({ pos: [p[0], p[1] - 9, p[2] + 4], rot: [-10, 0, 0], roll: 20 })', 'cam.set({ pos: [p[0], p[1] - 9, p[2] + 4], rot: [-10, 0, 0], roll: "over" })', 'Math.abs(Math.abs(v[1]) - 20) < 1'], ['target', 2, 'cam.set({ pos: [p[0] - 9, p[1], p[2] + 1], target: p })', 'cam.set({ pos: [p[0] - 9, p[1], p[2] + 1], target: ["him"] })', 'Math.abs(Math.abs(v[2]) - 90) < 3']]
    .map(([k, , set, bad, want]) => C('cam.set', k, { rot: 'how the camera is turned', roll: 'how it leans', target: 'what it looks at' }[k], 'GET_FINAL_RENDERED_CAM_ROT', { read: 'camTurn()', set, want: `${want} && JSON.stringify(v) !== JSON.stringify(b)`, bad, back: 'cam.release()', tol: 1.5, slow: 3 })),
  ...[['distance', '{ distance: 7 }', '{ distance: "far" }', 'Math.abs(Math.hypot(v[0] - p[0], v[1] - p[1]) - 7) < 1.2'], ['height', '{ distance: 5, height: 3 }', '{ height: "high" }', 'v[2] - p[2] > 2.4 && v[2] - p[2] < 4'], ['angleDeg', '{ distance: 6, angleDeg: 180 }', '{ angleDeg: "behind" }', '(v[0] - p[0]) * -Math.sin(facing) + (v[1] - p[1]) * Math.cos(facing) < -4']]
    .map(([k, o, bad, want]) => C('cam.lookAt', k, 'where the camera stands', 'GET_FINAL_RENDERED_CAM_COORD', { read: 'native.GET_FINAL_RENDERED_CAM_COORD()', set: `cam.lookAt(me, ${o})`, want, bad: `cam.lookAt(me, ${bad})`, back: 'cam.release()', tol: 0.5, slow: 3, also: ['cam.lookAt'] })),
  C('cam.lookAt', 'fov', 'field of view', 'GET_FINAL_RENDERED_CAM_FOV', { read: 'native.GET_FINAL_RENDERED_CAM_FOV()', set: 'cam.lookAt(me, { fov: 28 })', want: 'Math.abs(v - 28) < 1', bad: 'cam.lookAt(me, { fov: "wide" })', back: 'cam.release()', tol: 6, slow: 3 }),
  C('hud.mark', '', 'where the mark stands', 'GET_BLIP_COORDS', { read: '(async () => mark ? native.GET_BLIP_COORDS(mark.mark) : [0, 0, 0])()', set: '(async () => (mark = await hud.mark([p[0] + 40, p[1] + 25, p[2]])))()', want: '!far(v.slice(0, 2), [p[0] + 40, p[1] + 25], 1)', bad: 'hud.mark(["there", 1, 2])', back: '(async () => { await hud.unmark(mark); mark = null; })()', also: ['hud.unmark'] }),
  C('me.teleport', '', 'where the player is', 'GET_ENTITY_COORDS', { read: 'native.GET_ENTITY_COORDS(me, false)', set: 'me.teleport([p[0] + 4, p[1] + 3, p[2]], { exact: true })', want: 'far(v, b, 3)', bad: 'me.teleport(["there", 1, 2])', back: 'me.teleport(p, { exact: true })', tol: 1, slow: 3, says: null }),
];

// Settings whose value no script can read between two frames, measured by a check of their own.
export const MEASURED = [
  { call: 'Vehicle.handling', option: 'grip', sets: 'grip of the tyres', getter: 'measured: how far the car rolls under a full brake, against its twin', check: 'dynamics: game: a car at half grip rolls on when it brakes, seconds after it was set, its twin stops as ever, and given back it stops like the twin' },
];

// What a row proves, as the audit counts it: "Call" for the call itself, "Call option" for one of its options. An option
// is told in words here ("on: true", "min and max", "and release"); `also` names what the way back or the set shows as well.
export const unitsOf = p => {
  const names = p.option.replace(/^and .*$/, '').replace(/:.*$/, '').replace(/[{}"]/g, ' ').split(/ and |\s+/).filter(Boolean);
  return [...new Set([...(names.length && !['modifier'].includes(names[0]) ? names.map(o => `${p.call} ${o}`) : [p.call]), ...(p.also || [])])];
};

// What cannot be read, cannot be put back, or does nothing, and what was tried for it (December 24, build 1794606036).
export const EXCEPTIONS = [
  { call: 'story.addMoney', what: 'Money can be put in the stash and not taken out', tried: 'With to: "stash" 2,480 became 2,505 and the wallet, checking and savings stayed. The same call with -25 was refused by the game. checking was refused both ways: the story had not opened it.', says: 'verified for what went in, failed for what cannot go. The check leaves 25 in the stash of a game that writes no save.' },
  { call: 'Entity.setMaterial', what: 'A tint is not among what restoreMaterials() takes back', tried: 'After setMaterial({ tint: 3 }) restoreMaterials() restored 0 and GET_OBJECT_TINT_INDEX went on saying 3.', says: 'Set the number it had again: setMaterial({ tint: 0 }).' },
  { call: 'Vehicle.plate', what: 'A plate can be read but not put back', tried: 'Four plates on one new car, 0, 46, 78 and 108 ms after it was made: the first was taken and read back, the other three were refused.', says: 'The first answers verified, any later one is refused.' },
  { call: 'Vehicle.handling', what: 'Grip reads 1 between two frames', tried: 'Grip 0.5 on a car: 0.5 in the frame it was set, then 1 in every reading of a script while somebody sat in it, standing, driving and braking. On one car parked with nobody in it, it read 0.5 later too. ViceHook writes it to each wheel after the scripts of every frame, the wheels use it, and the game puts 1 back before the next. It works all the same: from 60 km/h a car rolled 27 to 28 m in eight stops over half a minute, also after it was left and entered again, and 16 m before and after; its twin beside it kept its 16 m.', says: 'partial, with written: { grip } and the reason, unless it reads as set. The check on braking in dynamics.mjs measures it, seconds after it was set.' },
  { call: 'Entity.attachTo', what: 'Whether a thing that hangs is solid, and how it is pinned (collision, softPinning, fixedRot)', tried: 'Hung with collision false, true and false again: GET_ENTITY_COLLISION_DISABLED said false each time, and a ray through it hit it each time. With fixedRot and softPinning on and off entity.attachments() gave the same record; no native names either.', says: 'verified is about the parent, the place and the turn. Only true and false are taken.' },
  { call: 'world.look', what: 'The strength of a look', tried: 'GET_TIMECYCLE_MODIFIER_INDEX names the look that is on; among the natives of this build SET_TIMECYCLE_MODIFIER_STRENGTH has no counterpart that reads.', says: 'strength is what was asked for; single variables ({ variable: value }) are read back.' },
  { call: 'Entity.appearance', what: 'A shader vector cannot be taken off again (material)', tried: 'Written to three pigeons: it stood in the list of the entity for as long as it was watched, and the list only grew. No native removes an entry, and most things a script makes have no such list.', says: 'confirmed, when it stands in the entity\'s list; else confirmed: false.' },
  { call: 'Ped.magazine', what: 'Two counts of the same rounds', tried: 'With { rounds: 5, total: 40 } the record of the gun says 5 and 40, and GET_PED_AMMO_BY_TYPE goes on saying 100: that one counts what the person owns.', says: 'ped.magazine() reads the gun, ped.ammo() what they own.' },
  { call: 'Ped.arrest', what: 'The game begins no arrest', tried: 'TASK_ARREST_PED on an ordinary person, on one with their hands up, on the player, and on the player with one star; _IS_PED_ARRESTING_ANY_PED, IS_PED_BEING_ARRESTED, 700 inner tasks and 700 order numbers were read before and after: nothing changed and the officer did not move.', says: 'failed, unless one of the two getters says that an arrest began.' },
  { call: 'world.listBlips', what: 'Which entity a blip follows, from the blip', tried: 'No native names it. The other way round works: GET_BLIP_FROM_ENTITY gave the blip that hud.mark had made for the entity.', says: 'entity: null; hud.mark says follows: true.' },
  { call: 'Ped.magazine', what: 'A gun that holds more than its magazine size', tried: 'A fresh Klose K17 on a person held 17 rounds with a magazine of 12. Setting 17 again is refused.', says: 'Refused with the reason; up to the magazine size it is set and read back.' },
  { call: 'Ped.magazine', what: 'A gun in the hand that the list left out', tried: 'Until 24 December 7 of 21 runs of the check found no gun a moment after ped.give. Nobody had lost it: it was in the hand, 14 cm from the bone, and the record of the weapon did not name its owner. It is now found by the object the game itself names in the hand (60 of 60).', says: 'the gun, with its rounds.' },
  { call: 'Ped.crouch', what: 'Someone who does not take the posture', tried: 'It failed 3 of 15 runs of the check on 24 December and could not be made to fail since: 228 of 228 people went down on the first order, within a second, also right after ped.hold and release, being drunk, wet and cuffed. The cause of the three is not known.', says: 'partial, with the height of the head; the order is given three times.' },
  { call: 'Entity.appearance', what: 'The two different colours of one lamp', tried: 'A bulb had two lights, 255,197,85 and 255,255,255. The native gives every light of the entity the same colour.', says: 'The colour set is read back per light; entity.settings() before the change tells what they were.' },
  { call: 'game.notify', what: 'A message on the screen', tried: 'No native found that says which message is up.', says: 'dispatched. hud.objective is read back.' },
];

// How the calls answer whose reading stands where the audit does not look: in the runtime's own files, or in another call.
export const READ_ELSEWHERE = {
  'me.enter': 'vehicle.put: the seat the game gives',
  'Entity.move': 'entity.setPos: the place a frame later',
  'Entity.setHeading': 'entity.face: the heading two frames later',
  'Ped.face': 'entity.face: the heading two frames later',
  'Entity.delete': 'whether the entity still exists, three frames later',
  'Ped.scenario': 'anim.scenario: whether they are in it',
  'law.clear': 'law.setWanted: the stars',
  'game.every': 'the job as the addon holds it (game.job)', 'game.job': 'the job as the addon holds it', 'game.jobs': 'the jobs as the addon holds them', 'game.stopJob': 'the job as the addon holds it',
  'cue.play': 'the calls inside the cue, each with its own answer', 'cue.playing': 'changes nothing by itself', 'cue.list': 'changes nothing',
  'spatial.inPicture': 'changes nothing that lasts: it takes a picture',
  'native.NAME': 'nothing: a raw native answers what the game answers',
  ...Object.fromEntries(['undress', 'dress', 'restore', 'for', 'body'].map(k => ['wardrobe.' + k, 'wardrobe.wear and takeOff: the pieces the person wears'])),
};

// Runs in the game: `pairs` is the list below, made of the rows' own code.
const RUN = `
  const far = (a, b, m) => Math.hypot(...a.map((x, i) => x - b[i])) > m;
  const same = (a, b, tol = 0) => Array.isArray(a) && Array.isArray(b) ? a.length === b.length && a.every((x, i) => same(x, b[i], tol)) : typeof a === "number" && typeof b === "number" ? Math.abs(a - b) <= tol : a && b && typeof a === "object" ? Object.keys(a).every(k => same(a[k], b[k], tol)) : (a ?? null) === (b ?? null) || (typeof a === "boolean" && Number(a) === b) || (typeof b === "boolean" && Number(b) === a);
  const settle = async (read, ok, s) => { const until = Date.now() + s * 1000; let v = await read(); while (!ok(v) && Date.now() < until) { await sleep(80); v = await read(); } return v; };
  const refusal = async f => { try { const r = await f(); return ["failed", "unsupported", "partial", "refused"].includes(r?.state) || r?.ok === false ? r.state + (r.reason ? ": " + r.reason : "") : null; } catch (e) { return "refused: " + String(e.message).slice(0, 90); } };
  const wrong = [], rows = [], short = x => { const s = JSON.stringify(x); return s && s.length > 160 ? s.slice(0, 150) + "..." : x; };
  // Pairs on different subjects go side by side, those on the same one in turn: a lane is a list of pairs that touch each other.
  await Promise.all(lanes.map(async lane => { for (const q of lane.map(i => pairs[i])) {
    const miss = [], s = q.slow ?? 1.5; let b, v, end, told, no;
    try {
      b = await q.read();
      // Asked for twice: from the old value and from the new one. A call that takes any word for "on" changes the first.
      const early = await refusal(q.bad);
      if (!early) miss.push("the impossible request was not refused before the change");
      await sleep(100);
      if (!same(await q.read(), b, q.tol)) miss.push("the impossible request changed the old value");
      const r = await q.set(b);
      told = r?.state;
      v = await settle(q.read, x => q.want(x, b), s);
      if (!q.want(v, b)) miss.push("it did not change as asked");
      if (q.says !== null && told !== "verified") miss.push("the call says " + told + (r?.reason ? ": " + String(r.reason).slice(0, 160) : ""));
      no = await refusal(q.bad);
      if (!no) miss.push("the impossible request was not refused");
      await sleep(100);
      const still = await q.read();
      if (!q.want(still, b)) miss.push("the impossible request changed it");
    } catch (e) { miss.push("error: " + String(e.message).slice(0, 160)); }
    try { await q.back(b); end = await settle(q.read, x => same(x, b, q.tol), s + 1); if (!same(end, b, q.tol)) miss.push("it did not come back"); } catch (e) { miss.push("not put back: " + String(e.message).slice(0, 120)); }
    rows.push({ pair: q.name, before: short(b), set: short(v), refused: no, after: short(end), says: told, ok: !miss.length });
    if (miss.length) wrong.push(q.name + ": " + miss.join("; "));
  } }));
  log(JSON.stringify(rows));
  log(rows.length - wrong.length + " of " + rows.length + " pairs hold" + (wrong.length ? ". Not: " + wrong.join(" | ") : ""));
  await expect("every pair changes, refuses, says so and comes back: " + (wrong.join(" | ") || rows.length + " pairs"), !wrong.length);
  return true;`;

// What the rows of an area need, made beside the player and taken away again.
const NEED = {
  car: 'const car = await add(spawn.vehicle("bogan", { at: [p[0] + 6, p[1], p[2]], inside: false, keepPrevious: true }));',
  ped: 'const ped = await add(spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00", { at: [p[0] - 3, p[1] + 2, p[2]] }));',
  cabrio: 'const cabrio = await add(spawn.vehicle("convertible", { at: [p[0] - 12, p[1] + 6, p[2]], inside: false, keepPrevious: true }));',
  box: 'const box = await add(spawn.model("prop_am_bin_04e", { at: [p[0], p[1] + 4, p[2] + 1] })); await box.freeze(true);',
  lamp: 'const lamp = await add(spawn.model("mint_light_hangingbulb_01b", { at: [p[0], p[1] + 3, p[2] + 2] })); await lamp.freeze(true); await lamp.appearance({ lights: [255, 255, 255] });',
  quiet: 'const quiet = await add(spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00", { at: [p[0] - 7, p[1] + 2, p[2]], hold: true }));',
  // Being drunk makes somebody stagger and fall, for a while after it is taken off too: nobody else's posture is read from them.
  tipsy: 'const tipsy = await add(spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00", { at: [p[0] - 9, p[1] + 5, p[2]] }));',
  squat: 'const squat = await add(spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00", { at: [p[0] - 9, p[1] - 1, p[2]] }));',
  // Somebody who only stands moves an arm by up to a metre now and then. Held in one frame of a clip the body stands still (measured on 8 people: by nothing at all).
  posed: `const posed = await add(spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00", { at: [p[0] - 7, p[1] - 3, p[2]], hold: true })); await anim.play(posed, "ambient@scenarios@stand@applysuntanlotion@male_a@average@idles@idle_lo", "idle_c", { rate: 0, durationMs: 120000 });
    await (async () => { const at = async () => (await posed.bones(["SKEL_PELVIS", "SKEL_R_UPPERARM", "SKEL_R_FOREARM"])).bones.flatMap(b => b.pos); let was = await at(); await until(async () => { await sleep(250); const now = await at(), still = Math.max(...now.map((v, i) => Math.abs(v - was[i]))) < 0.002; was = now; return still; }, { timeout: 8000, every: 50 }); })();`,
  // The lower of the two feet: somebody who shifts their weight lifts one, and was called crouched for it.
  low: 'const low = async e => { const { bones } = await e.bones(["SKEL_Head", "SKEL_L_Foot", "SKEL_R_Foot"]), [h, l, r] = bones.map(b => b.pos[2]); return h - Math.min(l, r) < 1.35; };',
  // The game makes the record of how someone fights when it is first needed; this one has it from the start.
  fighter: 'const fighter = await add(spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00", { at: [p[0] - 5, p[1] + 4, p[2]] })); await fighter.behavior({ ability: 1 });',
  police: 'const police = await add(spawn.vehicle("police car", { at: [p[0] - 9, p[1], p[2]], inside: false, keepPrevious: true }));',
  // A fresh gun can hold more than the magazine size the game names for it, and only up to that size can be set.
  rounds: `const gave = await ped.give("Klose K17");
    try { await ped.magazine("Klose K17", { rounds: 10, total: 60 }); } catch (e) { log("the gun: ", gave, (await ped.magazine()).weapons, await ped.ammo("Klose K17"), "at", await ped.pos(), "player", p, "dead", await native.IS_ENTITY_DEAD(ped), "in water", await native.IS_ENTITY_IN_WATER(ped), "doing", await ped.doing().catch(x => x.message), "exists", await ped.exists()); throw e; }
    const rounds = async () => (await ped.magazine("Klose K17")).weapons[0]?.rounds;`,
  sideBefore: 'const sideBefore = (await ped.side()).side;',
  // The longest hold of any client counts, so this one's is made short first and its own old one is given back at the end.
  shortHold: 'const shortHold = true, heldFor = (await story.status()).savesHeldForS; await story.holdSaves(60); made.push({ delete: () => story.holdSaves(Math.min(3600, heldFor)) });',
  weatherBefore: 'const weatherBefore = await game.weather();',
  // Early in a frame the usual can still stand there, so four frames are looked at.
  density: 'const density = async () => { let least = 9; for (let i = 0; i < 4; i++) { const r = await mem.read("base+0x6DD5880", "f32"); least = Math.min(least, r.value ?? r); await sleep(20); } return least; };',
  mark: 'let mark = null;',
  // From the pool of blips by hand, so that it is not the call's own way of reading it.
  iconOf: 'const num = async (a, t) => { const r = await mem.read("0x" + a.toString(16), t); return BigInt(r.value ?? r); }; const iconOf = async m => { if (!m) return 0; const base = BigInt((await mem.module()).base), pool = await num(base + 0x7BC6828n, "u64"), items = await num(pool, "u64"), size = await num(pool + 8n, "u32"); return Number(await num(items + BigInt(m.mark >> 8) * size + 0x100n, "u32")); };',
  drives: 'const drives = async k => (await car.handling()).handling[k];',
  // A car may come with a panel from another car, and its paint is then "partial": here it has its own.
  look0: 'await Promise.all(["0x00137DC6", "0x15C4CA9B", "0x32418394", "0x659DA09B", "0xB55E9119", "0xE7A4B1F5", "0x8D48FD33"].map(slot => car.fit("none", { slot }))); await sleep(300); const look0 = (await car.snapshot()).value.snapshot;',
  slot: 'const SLOT = { primary: "0xFDB508CB", secondary: "0x96853611", rims: "0x975AC445" }, slot = async k => { const s = (await car.snapshot()).value.snapshot.slots; return k === "rimColour" ? ["0x37F76518", "0xDD63A61F", "0x4FDCEC19", "0x838441F1", "0x5DEA4CAC", "0x8AC08784"].map(x => s[x]).join() : k === "tint" ? ["0xA008B82C", "0x8ECA95B0", "0xA6C3459D", "0x8FA5BFC6", "0x75139CD6", "0x312AAB15"].map(x => s[x]).join() : s[SLOT[k] ?? k]; };',
  otherRim: 'const otherRim = (await car.customs({ paints: false })).slots.find(x => x.slot === "0x975AC445").parts.find(x => x.item !== look0.slots["0x975AC445"]).item;',
  partSlot: 'const body = (await car.customs({ paints: false })).slots.find(x => x.parts?.length > 1 && x.group === "Body"), partSlot = body.slot, otherPart = body.parts.find(x => x.item !== body.item).item;',
  where0: 'const where0 = await box.pos();',
  hung: 'const hung = await add(spawn.model("prop_am_bin_04e", { at: [p[0] + 6, p[1], p[2] + 6] })); await hung.attachTo(car, { offset: [0, 0, 3] });',
  still: 'const still = await add(spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00", { at: [p[0] - 5, p[1] - 3, p[2]], hold: true }));',
  ball: 'const ball = await add(spawn.model("prop_am_bin_04e", { at: [p[0], p[1] + 7, p[2] + 2] })); await ball.freeze(true);',
  crate: 'const crate = await add(spawn.model("prop_am_con_crate_01a", { at: [p[0] - 2, p[1] + 9, p[2] + 1] })); await crate.freeze(true);',
  glass: 'const glass = await add(spawn.model("ds_13_bglass02", { at: [p[0] + 4, p[1] + 12, p[2]] })); await glass.freeze(true);',
  wall: 'const wall = await add(spawn.model("prop_am_barrier_concrete_01a", { at: [p[0] - 6, p[1] + 9, p[2] + 1] })); await wall.freeze(true);',
  kindOf: 'const kindOf = async e => (await e.materials({ params: false, textures: false })).shaders[0].hash;',
  textureOf: 'const textureOf = async e => (await e.materials({ params: false })).shaders.flatMap(s => s.textures.map(t => t.texObj)).join();',
  bumps: 'const bumps = async e => (await e.materials()).shaders.find(s => s.role === "glass").params.find(x => x.name === "Bumpiness").value;',
  firstMark: 'const firstMark = "covered in blood";',
  elbow: 'const elbow = async e => { const b = (await e.bones(["SKEL_R_UPPERARM", "SKEL_R_FOREARM"])).bones; return [0, 1, 2].map(k => b[1].pos[k] - b[0].pos[k]); };',
  shoulder: 'const shoulder = async e => { const b = (await e.bones(["SKEL_PELVIS", "SKEL_R_UPPERARM"])).bones; return [0, 1, 2].map(k => b[1].pos[k] - b[0].pos[k]); };',
  hatOn: 'let hatOn = false;',
  hats: 'await wardrobe.takeOff("hat", { ped: quiet }); const hats = async e => (await metaped.components(e)).value.components.filter(c => c.category === "hats").map(c => c.item);',
  tune: 'const tune = await sound.play("C:/Windows/Media/tada.wav", { at: p, volume: 0.2, range: 25, loop: true }); made.push({ delete: () => sound.stop(tune) }); await cam.set({ pos: [p[0], p[1] - 2, p[2] + 1], target: p }); made.push({ delete: () => cam.release() }); await sleep(300);',
  loud: 'const loud = async () => (await sound.set(tune, {})).volumeHere;',
  thawed: 'const thawed = true, frozen0 = (await world.field("weather.frozen")).value; await native._SET_WEATHER_TYPE_FROZEN(false); made.push({ delete: () => native._SET_WEATHER_TYPE_FROZEN(!!frozen0) }); await sleep(100);',
  seated: 'const seated = true; const ride = await add(spawn.vehicle("bogan", { at: [p[0] + 6, p[1], p[2]], inside: false, keepPrevious: true })); await me.enter(ride); await ride.engine(true); await sleep(2500); made.unshift({ delete: () => me.leave() });',
  door: 'await me.goto([-2352.7, -5522.4, 7.0]); await until(async () => (await world.doors(me, { radius: 25 })).length > 1, { timeout: 15000 }); const door = await world.door(); await door.close({ instant: true }); await door.unlock(); made.push({ delete: () => door.release() });',
  plainMark: 'const plainMark = await hud.mark([p[0] + 70, p[1], p[2]]); made.push({ delete: () => hud.unmark(plainMark) }); const sizeOf = async m => { const base = BigInt((await mem.module()).base), pool = await num(base + 0x7BC6828n, "u64"); const r = await mem.read("0x" + (await num(pool, "u64") + BigInt(m.mark >> 8) * await num(pool + 8n, "u32") + 0xE8n).toString(16), "f32"); return Number(r.value ?? r); };',
  ownMark: 'const ownMark = await hud.mark([p[0] + 60, p[1], p[2]]); { const base = BigInt((await mem.module()).base), pool = await num(base + 0x7BC6828n, "u64"); ownMark.at = "0x" + (await num(pool, "u64") + BigInt(ownMark.mark >> 8) * await num(pool + 8n, "u32") + 0x100n).toString(16); } made.push({ delete: () => hud.unmark(ownMark) });',
  team: 'const team = await add(spawn.peds("a_m_x_aa_activewear_casual_mixed_mid_00", 2, { at: [p[0] - 8, p[1] + 5, p[2]] }));',
  each: 'const each = f => Promise.all(team.members.map(f));',
  built: 'const built = await prefab.build({ root: { anchor: true }, parts: [{ name: "a", model: "prop_am_bin_04e", offset: [0, 0, 1] }], at: [p[0], p[1] + 14, p[2] + 6], heading: 0, name: "setters-built" }); made.push({ delete: () => built.delete({ includeRoot: true }) });',
  lit: 'const lit = await prefab.build({ root: { anchor: true }, parts: [{ name: "lamp", model: "mint_light_hangingbulb_01b", offset: [0, 0, 1] }, { name: "dim", model: "prop_am_bin_04e", offset: [2, 0, 1] }], at: [p[0] + 5, p[1] + 14, p[2] + 6], heading: 0, name: "setters-lit" }); made.push({ delete: () => lit.delete({ includeRoot: true }) }); await lit.set("lamp", { lights: [255, 255, 255] }); await lit.set("dim", { alpha: 120 });',
  hangs: 'const rig = await prefab.build({ root: { model: "bogan" }, parts: [{ name: "a", model: "prop_am_bin_04e", offset: [0, 0, 3] }, { name: "s", model: "prop_am_bin_04e", offset: [0, 0, 3], against: "left" }], at: [p[0] + 8, p[1] + 20, p[2]], heading: 0, name: "setters-rig" }); made.push({ delete: () => rig.delete({ includeRoot: true }) }); const hangs = async n => await native.GET_OFFSET_FROM_ENTITY_GIVEN_WORLD_COORDS(rig.root, await native.GET_ENTITY_COORDS(rig.part(n), false));',
  stays: 'const stays = async e => (await metaped.policy(e)).value.stayUndressed;',
  // The shoes of some looks do not go back on one by one (1 of 12 people; metaped.restore brings those back with the whole outfit),
  // so somebody is taken whose shoes do. Who they are is not what is checked.
  shoe: `let shod, shoe; for (let i = 0; i < 6 && !shoe; i++) { shod = await add(spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00", { at: [p[0] - 5, p[1] - 5, p[2]], hold: true })); const own = (await metaped.components(shod)).value.components.find(c => c.category === "shoes")?.item;
    if (own) { await metaped.remove(shod, own); if ((await metaped.equip(shod, own, { waitMs: 3000 })).state === "verified") shoe = own; } if (!shoe) await shod.delete(); } if (!shoe) throw Error("nobody of six whose shoes go back on");`,
  kinds: 'const kinds = async e => [...new Set((await metaped.components(e)).value.components.map(c => c.category))].sort();',
  pieces: 'const pieces = async e => (await metaped.components(e)).value.components.map(c => c.item).sort();',
  densityOf: 'const AT = { scenarioPeople: "base+0x6DD588C", traffic: "base+0xA4A7D14", parked: "base+0xA4A7D20" }, densityOf = async k => { let least = 9; for (let i = 0; i < 4; i++) { const r = await mem.read(AT[k], "f32"); least = Math.min(least, r.value ?? r); await sleep(20); } return least; };',
  nightVision: 'await world.look("EquipmentNightVision", { strength: 0.5 }); await sleep(150); const nightVision = await native.GET_TIMECYCLE_MODIFIER_INDEX(); await world.look(null); await sleep(150);',
  fireAt: 'const fireAt = [p[0] + 9, p[1] + 9, p[2]];',
  camTurn: 'const camTurn = async () => (await native.GET_FINAL_RENDERED_CAM_ROT(2)).map(v => v * (Math.abs(v) <= 6.3 ? 180 / Math.PI : 1));',
  facing: 'const facing = (await me.heading()) * Math.PI / 180;',
  pick: 'const pick = async (e, ...keys) => { const s = await e.settings(); return Object.fromEntries(keys.map(k => [k, s[k]])); };',
};
// Which pairs may not run at the same time: those that share somebody or something made for them, directly or through another
// need, and all those that touch the player, the camera, the screen or the world.
const uses = (text, k) => new RegExp(`(?<![\\w.])${k}\\b(?!:)`).test(text);
const MADE = Object.keys(NEED).filter(k => /\badd\(|made\.(push|unshift)\(/.test(NEED[k]));
export const lanesOf = rows => {
  const reach = r => {
    let text = [r.read, r.set, r.want, r.bad, r.back].join(' '); const got = new Set();
    for (let more = true; more;) { more = false; for (const k of Object.keys(NEED)) if (!got.has(k) && uses(text, k)) { got.add(k); text += ' ' + NEED[k]; more = true; } }
    const own = [r.read, r.set, r.want, r.bad, r.back].join(' ');
    return new Set([...got].filter(k => MADE.includes(k)).concat(/(?<![\w.])(me|world|cam|game|hud|story|law|fx|sound|weapons|materials)\b/.test(own) || ![...got].some(k => MADE.includes(k)) ? ['the world'] : []));
  };
  let lanes = [];
  rows.forEach((r, i) => { const has = reach(r), hit = lanes.filter(l => [...has].some(k => l.has.has(k))); lanes = lanes.filter(l => !hit.includes(l)); lanes.push({ has: new Set([...has, ...hit.flatMap(l => [...l.has])]), list: [...hit.flatMap(l => l.list), i].sort((a, b) => a - b) }); });
  return lanes.map(l => l.list);
};
export const codeOf = rows => {
  const all = rows.map(r => [r.read, r.set, r.want, r.bad, r.back].join(' ')).join(' '), need = Object.keys(NEED).filter(k => new RegExp(`(?<![\\w.])${k}\\b(?!:)`).test(all));
  // How fast the day goes is set back to the usual, and a clock that was held would run on: it is held again, at its hour.
  const day = /\bgame\.daySpeed\b/.test(all);
  return `const p = await me.pos(), made = [];${day ? ' const hour = await game.clock(), held = !!(await native._IS_CLOCK_PAUSED());' : ''} const add = async x => { const e = await x; made.push(e); return e; };
  try { ${need.map(k => NEED[k]).join(' ')} await sleep(500);
  const pairs = [${rows.map(r => `{ name: ${JSON.stringify(r.call + (r.option ? ' ' + r.option : ''))}, read: async () => ${r.read}, set: async b => ${r.set}, want: (v, b) => ${r.want}, bad: async () => ${r.bad}, back: async b => ${r.back}${r.tol ? `, tol: ${r.tol}` : ''}${r.slow ? `, slow: ${r.slow}` : ''}${r.says === null ? ', says: null' : ''} }`).join(',\n')}], lanes = ${JSON.stringify(lanesOf(rows))};${RUN}
  } finally { ${day ? 'await game.setClock(hour.hours, hour.minutes); if (held) await native.PAUSE_CLOCK(true, false); ' : ''}for (const e of made) await e.delete().catch(() => {}); if (await me.distance(p) > 1) await me.teleport(p, { exact: true }); }`;
};
export const AREAS = [...new Set(PAIRS.map(r => r.area))];
export const checkOf = area => area.startsWith(AGAIN) ? `readback, ${area}: set, refused and restored, read by the same call without a value` : `readback, ${area}: set, refused and restored, each read by another way`;
export const checks = [...AREAS.map(area => ({ name: checkOf(area), in: ['game'], changes: true, code: codeOf(PAIRS.filter(r => r.area === area)) })),
  { name: 'readback, how someone fights: every word and every number stands as the same number, other words are refused', in: ['game'], changes: true, code: `
      const p = await me.pos(), ped = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00", { at: [p[0] - 5, p[1] + 4, p[2]] });
      try {
        const WORDS = { ability: ["poor", "average", "professional"], movement: ["stationary", "defensive", "will advance", "will retreat"], range: ["near", "medium", "far", "very far"], targetLoss: ["exit task", "never lose target", "search for target"] };
        const NO = [-1, 1.5, 9, "close", "2", "", true, null];
        const now = async k => k === "movement" ? Number(await native.GET_PED_COMBAT_MOVEMENT(ped)) : k === "range" ? Number(await native.GET_PED_COMBAT_RANGE(ped)) : (await ped.settings())[k];
        const wrong = []; let held = 0, refused = 0;
        for (const [k, words] of Object.entries(WORDS)) {
          // Word and number in turn, and each time from another value, so that one that sets nothing shows.
          for (let n = 0; n < words.length; n++) for (const v of [words[n], n]) {
            await ped.behavior({ [k]: (n + 1) % words.length });
            const r = await ped.behavior({ [k]: v }), is = await now(k);
            if (r.state === "verified" && is === n) held++; else wrong.push(k + " " + JSON.stringify(v) + ": " + r.state + ", reads " + is);
          }
          const before = await now(k);
          for (const v of NO) { const said = await ped.behavior({ [k]: v }).then(r => r.state, e => "refused: " + e.message), is = await now(k); if (/^refused/.test(said) && is === before) refused++; else wrong.push(k + " " + JSON.stringify(v) + ": " + String(said).slice(0, 60) + ", reads " + is); }
        }
        log(held, refused, wrong);
        await expect("28 words and numbers stand, 32 others are refused and change nothing: " + wrong.join(" | "), held === 28 && refused === 32 && !wrong.length);
        return true;
      } finally { await ped.delete(); }` },
  { name: 'readback, something deleted: no call says it was done', in: ['game'], changes: true, code: `
      const p = await me.pos(), ped = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00", { at: [p[0] - 5, p[1], p[2]] }), car = await spawn.vehicle("bogan", { at: [p[0] + 12, p[1], p[2]], inside: false, keepPrevious: true });
      const all = { face: () => ped.face(90), freeze: () => ped.freeze(true), invincible: () => ped.invincible(true), visible: () => ped.appearance({ visible: false }), hold: () => ped.hold(), cuff: () => ped.cuff(), crouch: () => ped.crouch(), lock: () => car.doors({ lock: true }), lights: () => car.lights({ inside: true }), siren: () => car.sirenForTraffic(true), engine: () => car.engine(true), mark: () => hud.mark(car) };
      await ped.delete(); await car.delete();
      const said = {}; for (const [k, f] of Object.entries(all)) said[k] = await f().then(r => r?.state ?? "no state", e => "refused: " + String(e.message).slice(0, 60));
      log(said); const wrong = Object.keys(said).filter(k => !/^(failed|refused|unsupported|partial)/.test(said[k]));
      await expect("none of " + Object.keys(all).length + " calls claims it: " + wrong.join(), !wrong.length); return true;` },
  { name: 'readback, what has no old value to go back to: an explosion, a pale lamp, a shader vector, an arrest that does not begin, a mood that does not exist', in: ['game'], changes: true, code: `
      const p = await me.pos(), made = [], add = async x => { const e = await x; made.push(e); return e; };
      try {
        const at = [p[0] + 30, p[1] + 30, p[2] + 25], there = () => native.IS_EXPLOSION_IN_SPHERE(2, at, 3);
        const quiet = await there(), boom = await world.explode(at, { size: 0.3, audible: false });
        await sleep(1500);
        await expect("an explosion is seen while it lasts and not before or after", !quiet && boom.state === "verified" && !await there());
        const lamp = await add(spawn.model("mint_light_hangingbulb_01b", { at: [p[0], p[1] + 3, p[2] + 2] })); await lamp.freeze(true);
        const pink = await lamp.appearance({ lights: [255, 105, 180] }), seen = (await lamp.settings()).emitters;
        await expect("a pale colour stands in every light of the lamp as it was asked", pink.settings.lights.confirmed === true && seen.length > 0 && seen.every(c => c.join() === "255,105,180"));
        const bird = await add(spawn.ped("crb_pigeon_rock_m_00", { at: [p[0] + 3, p[1] + 3, p[2] + 1] })); await sleep(400);
        const vector = async () => ((await bird.settings()).shaderVectors ?? []).filter(x => /185F047C/i.test(x.variable)).map(x => x.value), none = await vector();
        // What a script made may have no such list; then the call has to say that nothing was taken.
        let wrote; try { wrote = (await bird.appearance({ material: [{ slot: 4, variable: "matDiffuseColor", value: [0.1, 0.2, 0.3] }] })).state; } catch (e) { wrote = "failed: " + e.message; } await sleep(200); const stands = await vector();
        const there3 = stands.some(v => Math.abs(v[0] - 0.1) < 0.001 && Math.abs(v[2] - 0.3) < 0.001);
        log("shader vector", none, wrote, stands);
        await expect("a shader vector is called taken when it stands in the entity's own list, and only then", !none.length && (there3 ? wrote === "verified" : /did not take/.test(wrote)));
        const cop = await add(spawn.ped("s_m_x_vb_policeambient_00", { at: [p[0] - 4, p[1], p[2]] })), man = await add(spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00", { at: [p[0] - 4, p[1] + 3, p[2]], hold: true }));
        const arrest = await cop.arrest(man), really = await native._IS_PED_ARRESTING_ANY_PED(cop);
        await expect("an arrest is reported as the game has it", (arrest.state === "verified") === !!really);
        await man.mood("angry"); let refused = ""; try { await man.mood("like a teapot"); } catch (e) { refused = e.message; }
        const mood = (await man.mood()).mood;
        log(boom, pink.settings.lights, seen, arrest, refused.slice(0, 80), mood);
        await expect("a mood that does not exist is refused and the old one stays", refused && mood === "angry");
        return true;
      } finally { for (const e of made) await e.delete().catch(() => {}); }` },
];
