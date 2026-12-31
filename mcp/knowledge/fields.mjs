// What is known about each kind of thing, field by field: its unit, where the figure comes from, and the everyday
// words that mean "order by this" ("fastest", "cheapest"). One table, read by the builder (which fills the fields),
// by facts.schema() (which shows them, with how many records have each), by facts.query() (which asks the running
// game for the ones marked live) and by help(), which turns "the fastest motorcycle" into a query.
//
// from: 'files' = the game's own definitions, as dumped by ragetools/vi-data from the installed game's archives;
//       'catalog' = the game's item catalog (names, prices, descriptions); 'dump' = DurtyFree's gta-vi-data-dumps;
//       'wiki' = gta.wiki (may describe another GTA: the record says which);
//       'live' = asked of the running game when a query needs it, remembered per game build.
//       'tried' = tried out in the running game while this was written (trailers.mjs).
// live: 'model' = the game answers for a model without anything appearing; 'instance' = one has to exist for a moment.
// best: which end "the best one" means; words: [word, direction] where direction -1 is highest first.
export const FIELDS = {
  vehicle: {
    // The skeleton of the vehicle's model (its .zft as glTF): [[name, parent index, x, y, z]] in the model's own space.
    bones: { unit: '[[name, parent index, x, y, z]] model space, x right, y forward, z up', from: 'files' }, boneCount: { numeric: ['bones'], from: 'files' },
    name: { from: 'catalog' }, model: { from: 'dump' },
    class: { from: 'dump', facet: true }, type: { from: 'dump', facet: true }, make: { from: 'catalog', facet: true },
    year: { numeric: ['year'], from: 'dump' }, description: { from: 'catalog' },
    topSpeedKmh: { defaultUnit: true, unit: 'km/h', from: 'files', words: [['fastest', -1], ['fast', -1], ['quickest', -1], ['top speed', -1], ['speed', -1], ['slowest', 1], ['slow', 1]] },
    accel0to60s: { unit: 's', from: 'files', words: [['acceleration', 1], ['accelerates', 1], ['off the line', 1]] },
    brakingM: { unit: 'm from 60 mph', from: 'files', words: [['braking', 1], ['brakes', 1]] },
    turnRadiusM: { unit: 'm', from: 'files', words: [['turning', 1], ['agile', 1], ['nimble', 1]] },
    massKg: { unit: 'kg', from: 'files', words: [['heaviest', -1], ['heavy', -1], ['lightest', 1], ['light', 1], ['weight', -1]] },
    price: { defaultUnit: true, unit: '$', from: 'catalog', words: [['expensive', -1], ['priciest', -1], ['cheapest', 1], ['cheap', 1], ['price', -1], ['cost', -1], ['worth', -1]] },
    sellPrice: { unit: '$', from: 'catalog' },
    rating: { unit: 'of 1000', from: 'files', words: [['best', -1], ['top', -1], ['worst', 1]] },
    ratingSpeed: { from: 'files' }, ratingHandling: { from: 'files', words: [['handling', -1], ['handles', -1], ['grip', -1]] },
    ratingAcceleration: { from: 'files' }, ratingBrakes: { from: 'files' },
    offroadRating: { unit: 'of 1000', from: 'files', words: [['offroad', -1], ['off road', -1], ['off-road', -1]] },
    strength: { unit: '0..1', from: 'files', words: [['toughest', -1], ['strongest', -1], ['armoured', -1], ['armored', -1], ['durable', -1]] },
    electric: { from: 'files', facet: true }, takeOffSpeedKmh: { unit: 'km/h', from: 'files' },
    swankness: { unit: '1..5', from: 'dump', words: [['fanciest', -1], ['luxurious', -1], ['luxury', -1], ['poshest', -1]] },
    lengthM: { unit: 'm', from: 'live', live: 'model', words: [['longest', -1], ['biggest', -1], ['largest', -1], ['big', -1], ['huge', -1], ['smallest', 1], ['small', 1], ['tiny', 1], ['shortest', 1]] },
    widthM: { unit: 'm', from: 'live', live: 'model', words: [['widest', -1], ['narrowest', 1]] },
    heightM: { unit: 'm', from: 'live', live: 'model', words: [['tallest', -1], ['lowest', 1]] },
    seatSlots: { numeric: ['seats', 'seat', 'seat slots'], unit: 'seat slots (some are not real seats)', from: 'live', live: 'model', words: [['most seats', -1], ['seats', -1], ['passengers', -1]] },
    seats: { unit: 'seats', from: 'wiki' },
    tows: { from: 'tried' }, towedBy: { from: 'tried' },
    // What the model is made of, read from its shaders in the game's files (tools/data/extract-assets.mjs). glassBy says
    // whether glass comes from a shader with the reflection slot or from the model's name alone.
    materials: { from: 'files' }, glass: { from: 'files', facet: true }, glassBy: { from: 'files', facet: true }, glassShaders: { from: 'files' },
    emissive: { from: 'files', facet: true }, emissiveShaders: { from: 'files' }, tintSlot: { from: 'files', facet: true },
    lightSources: { unit: 'lights in its extensions', from: 'files', words: [['most lights', -1], ['brightest', -1]] },
    modelKind: { from: 'files', facet: true }, shaderCount: { numeric: ['shaders'], from: 'files' }, parts: { from: 'files' },
  },
  weapon: {
    name: { from: 'catalog' }, category: { from: 'catalog', facet: true }, class: { from: 'catalog', facet: true },
    subclass: { from: 'catalog', facet: true }, fireMode: { from: 'catalog', facet: true }, caliber: { from: 'catalog', facet: true },
    manufacturer: { from: 'catalog', facet: true }, description: { from: 'catalog' },
    price: { defaultUnit: true, unit: '$', from: 'catalog', words: [['expensive', -1], ['cheapest', 1], ['cheap', 1], ['price', -1], ['best', -1]] },
  },
  place: {
    name: { from: 'files' }, category: { from: 'files', facet: true }, region: { from: 'files', facet: true },
    district: { from: 'files', facet: true }, interior: { from: 'files', facet: true }, pos: { unit: '[x, y, z]', from: 'files' },
    posKind: { from: 'files', facet: true }, arrival: { unit: '[x, y, z] feet height', from: 'files' }, arrivalKind: { from: 'files', facet: true }, arrivalProven: { from: 'measured' }, arrivalLeaves: { from: 'measured', facet: true }, arrivalPart: { from: 'measured' }, arrivalException: { from: 'measured' }, arrivalSource: { from: 'measured' },
    entrance: { unit: '[x, y, z] outside a door, feet height', from: 'files' }, entranceKind: { from: 'files', facet: true }, entranceSource: { from: 'files' },
    streetSide: { unit: '[x, y, z] 4 m out from the entrance', from: 'files' }, floors: { unit: '[{ z, name }]', from: 'files' },
    floorCount: { numeric: ['floors', 'storeys', 'stories'], from: 'files', words: [['most floors', -1], ['tallest', -1]] },
    interiors: { from: 'files' }, inside: { unit: '[x, y, z] 1 m inside', from: 'files' }, insideSource: { from: 'files' }, entranceWidthM: { unit: 'm', from: 'files' },
    distanceM: { unit: 'm', from: 'query', words: [['nearest', 1], ['closest', 1], ['near', 1], ['nearby', 1], ['farthest', -1], ['furthest', -1]] },
  },
  interior: {
    name: { from: 'files' }, group: { from: 'files', facet: true }, pos: { unit: '[x, y, z]', from: 'files' }, rooms: { from: 'files' },
    posKind: { from: 'files', facet: true }, arrival: { unit: '[x, y, z] feet height', from: 'files' }, arrivalKind: { from: 'files', facet: true }, arrivalProven: { from: 'measured' }, arrivalLeaves: { from: 'measured', facet: true }, arrivalPart: { from: 'measured' }, arrivalException: { from: 'measured' }, arrivalSource: { from: 'measured' },
    entrance: { unit: '[x, y, z] outside a door, feet height', from: 'files' }, entranceKind: { from: 'files', facet: true }, entranceSource: { from: 'files' },
    streetSide: { unit: '[x, y, z] 4 m out from the entrance', from: 'files' }, floors: { unit: '[{ z, name }]', from: 'files' },
    floorCount: { numeric: ['floors', 'storeys', 'stories'], from: 'files', words: [['most floors', -1], ['tallest', -1]] },
    origin: { unit: '[x, y, z] where the game places the interior', from: 'files' }, headingDeg: { unit: 'degrees', from: 'files' },
    doorsOutside: { numeric: ['doors'], from: 'files', words: [['most doors', -1]] }, openingsOutside: { from: 'files' }, elevatorsOutside: { from: 'files' }, windowsOutside: { from: 'files' }, portalsOutside: { from: 'files' }, lightSources: { from: 'files' },
    inside: { unit: '[x, y, z] 1 m inside the entrance or the elevator door', from: 'files' }, insideSource: { from: 'files' }, entranceWidthM: { unit: 'm', from: 'files' },
    roomCount: { numeric: ['rooms'], from: 'files', words: [['biggest', -1], ['largest', -1], ['most rooms', -1]] }, sizeM: { unit: 'm across', from: 'files', words: [['biggest', -1], ['largest', -1], ['smallest', 1]] },
    distanceM: { unit: 'm', from: 'query', words: [['nearest', 1], ['closest', 1], ['near', 1]] },
    // Each room's name (found by hashing candidate names against the hash the files keep; "unnamed 0x..." when none
    // matched), its centre on its floor in the world and its size.
    roomPoints: { unit: '[{ name, centre: [x, y, z] floor height, sizeM }]', from: 'files' }, roomsNamed: { from: 'files' },
  },
  area: {
    name: { from: 'files' }, areaKind: { from: 'files', facet: true }, region: { from: 'files', facet: true }, county: { from: 'files', facet: true },
    pos: { unit: '[x, y]', from: 'files' }, sizeM: { unit: 'm across', from: 'files', words: [['biggest', -1], ['largest', -1], ['smallest', 1]] },
    distanceM: { unit: 'm', from: 'query', words: [['nearest', 1], ['closest', 1]] },
  },
  // The engine's own weapon definitions. They carry the stats, under the engine's names (WEAPON_PISTOL_CIVILIAN):
  // the shop names above are not in them, so the two are separate kinds rather than a guessed join.
  weapontype: {
    name: { from: 'files' }, group: { from: 'files', facet: true }, caliber: { from: 'files', facet: true },
    damage: { unit: 'per hit', from: 'files', words: [['strongest', -1], ['most damage', -1], ['powerful', -1], ['damage', -1], ['deadliest', -1], ['weakest', 1]] },
    rangeM: { unit: 'm', from: 'files', words: [['longest range', -1], ['range', -1]] },
    clipSize: { unit: 'rounds', from: 'files', words: [['biggest magazine', -1], ['magazine', -1], ['clip', -1], ['ammo', -1]] },
    reloadS: { unit: 's', from: 'files', words: [['reload', 1]] },
    fireRateRpm: { unit: 'rounds/min', from: 'files', words: [['fastest firing', -1], ['fire rate', -1], ['rate of fire', -1]] },
  },
  ped: {
    name: { from: 'dump' }, model: { from: 'dump' }, ageGroup: { from: 'dump', facet: true },
    gender: { from: 'files', facet: true }, isStory: { from: 'files', facet: true },
    wealth: { from: 'files', facet: true }, personality: { from: 'dump', facet: true }, unnamed: { from: 'files', facet: true }, wears: { from: 'files' }, castIn: { from: 'files' }, usedByScripts: { from: 'files' }, dressesLike: { unit: 'model (likeness of the wardrobes, 0..1)', from: 'files' }, outfitCount: { from: 'files' },
    size: { from: 'dump', facet: true }, scale: { from: 'dump', words: [['biggest', -1], ['largest', -1], ['smallest', 1], ['tallest', -1]] },
  },
  clothing: {
    name: { from: 'catalog' }, category: { from: 'catalog', facet: true },
    // What the piece is (clothing_classes.mjs). classSure: certain (the game's category means one class), high (its name decides), low.
    class: { from: 'catalog', facet: true }, type: { from: 'catalog', facet: true }, for: { from: 'catalog', facet: true }, colourName: { from: 'catalog', facet: true },
    gameCategory: { from: 'catalog', facet: true }, classFrom: { from: 'catalog' }, classSure: { from: 'catalog', facet: true },
    price: { defaultUnit: true, unit: '$', from: 'catalog', words: [['expensive', -1], ['cheapest', 1]] }, colour: { from: 'catalog' },
  },
  animation: {
    name: { from: 'files' }, category: { from: 'files', facet: true },
    scenarioGroup: { from: 'files', facet: true }, scenarioType: { from: 'files', facet: true }, prop: { from: 'files', facet: true },
  },
  blip: {
    name: { from: 'files' }, category: { from: 'files', facet: true }, color: { from: 'files', facet: true },
    kindType: { from: 'files', facet: true },
  },
  object: {
    name: { from: 'files' }, group: { from: 'files', facet: true }, breakable: { from: 'files', facet: true },
    sizeM: { unit: 'm (longest side)', from: 'files', words: [['biggest', -1], ['largest', -1], ['huge', -1], ['smallest', 1], ['tiny', 1]] },
    heightM: { unit: 'm', numeric: ['m tall', 'metres tall', 'meters tall', 'm high'], from: 'files', words: [['tallest', -1]] }, widthM: { unit: 'm', from: 'files' }, lengthM: { unit: 'm', from: 'files' },
    // What the model is made of, read from its shaders in the game's files (tools/data/extract-assets.mjs). glassBy says
    // whether glass comes from a shader with the reflection slot or from the model's name alone.
    materials: { from: 'files' }, glass: { from: 'files', facet: true }, glassBy: { from: 'files', facet: true }, glassShaders: { from: 'files' },
    emissive: { from: 'files', facet: true }, emissiveShaders: { from: 'files' }, tintSlot: { from: 'files', facet: true },
    lightSources: { unit: 'lights in its extensions', from: 'files', words: [['most lights', -1], ['brightest', -1]] },
    modelKind: { from: 'files', facet: true }, shaderCount: { numeric: ['shaders'], from: 'files' }, parts: { from: 'files' },
    placedCount: { numeric: ['placed'], from: 'files', words: [['most common', -1], ['commonest', -1]] }, placedInside: { from: 'files' },
    bones: { unit: '[[name, parent index, x, y, z]] in the model\'s own space (x right, y forward, z up)', from: 'files' }, boneCount: { numeric: ['bones'], from: 'files' },
  },
  // Map pieces at least 6 m tall (buildings, towers, bridges, structures; not terrain, cables or railings), by model
  // name, with their box, what they are made of, and where the map places them (pos: the model's origin; topZ: the top
  // of its box there, the height of its roof or spire above the sea).
  building: {
    name: { from: 'files' }, area: { from: 'files', facet: true }, category: { from: 'files', facet: true },
    pos: { unit: '[x, y, z] the model\'s origin as placed', from: 'files' }, posKind: { from: 'files' },
    topZ: { unit: 'm above sea level (top of the model)', from: 'files', words: [['highest roof', -1], ['highest', -1]] },
    roof: { unit: '[x, y, z] above the origin at the top of the box', from: 'files' }, roofKind: { from: 'files' },
    baseZ: { unit: 'm above sea level (bottom of the model)', from: 'files' }, headingDeg: { unit: 'degrees', from: 'files' }, placedCount: { from: 'files' },
    distanceM: { unit: 'm', from: 'query', words: [['nearest', 1], ['closest', 1], ['near', 1], ['nearby', 1]] },
    heightM: { unit: 'm', numeric: ['m tall', 'metres tall', 'meters tall', 'm high'], from: 'files', words: [['tallest', -1], ['highest', -1], ['lowest', 1]] },
    widthM: { unit: 'm', from: 'files' }, lengthM: { unit: 'm', from: 'files' },
    sizeM: { unit: 'm (longest side)', from: 'files', words: [['biggest', -1], ['largest', -1], ['smallest', 1]] }, lodDistM: { unit: 'm', from: 'files' },
    // What the model is made of, read from its shaders in the game's files (tools/data/extract-assets.mjs). glassBy says
    // whether glass comes from a shader with the reflection slot or from the model's name alone.
    materials: { from: 'files' }, glass: { from: 'files', facet: true }, glassBy: { from: 'files', facet: true }, glassShaders: { from: 'files' },
    emissive: { from: 'files', facet: true }, emissiveShaders: { from: 'files' }, tintSlot: { from: 'files', facet: true },
    lightSources: { unit: 'lights in its extensions', from: 'files', words: [['most lights', -1], ['brightest', -1]] },
    modelKind: { from: 'files', facet: true }, shaderCount: { numeric: ['shaders'], from: 'files' }, parts: { from: 'files' },
  },
  // Things the map's pieces make up, recognised by the names of the models placed there: runways (from the lines of
  // their lights), cranes, piers, bridges, parking, helipads, hangars, marinas, lighthouses, water towers, stadiums.
  feature: {
    name: { from: 'files' }, featureType: { from: 'files', facet: true }, area: { from: 'files', facet: true },
    pos: { unit: '[x, y, z] centre of the pieces', from: 'files' }, posKind: { from: 'files' },
    lengthM: { unit: 'm', from: 'files', words: [['longest', -1], ['shortest', 1]] }, widthM: { unit: 'm', from: 'files' },
    headingDeg: { unit: 'degrees of the long side', from: 'files' }, topZ: { unit: 'm above sea level', from: 'files', words: [['tallest', -1], ['highest', -1]] },
    pieceCount: { from: 'files' }, pieces: { from: 'files' }, nearPlace: { from: 'files', facet: true }, nearPlaceM: { unit: 'm', from: 'files' },
    ends: { unit: '[[x, y, z], [x, y, z]] the two ends of a runway', from: 'files' }, arrival: { unit: '[x, y, z]', from: 'files' }, arrivalKind: { from: 'files' },
    distanceM: { unit: 'm', from: 'query', words: [['nearest', 1], ['closest', 1], ['near', 1], ['nearby', 1]] },
  },
  // Every placement of a building or a prop in the map (data/instances.bin, read on demand): ask with model (or
  // query) and/or near with within: facts.query("placement", { model: "...", near: me, within: 300 }).
  placement: {
    model: { from: 'files' }, modelKind: { from: 'files', facet: true }, pos: { unit: '[x, y, z]', from: 'files' },
    headingDeg: { unit: 'degrees, as entity.heading() gives it', from: 'files' }, topZ: { unit: 'm above sea level', from: 'files' }, scale: { unit: '[xy, z]', from: 'files' },
    interior: { from: 'files' }, room: { from: 'files' },
    distanceM: { unit: 'm', from: 'query', words: [['nearest', 1], ['closest', 1]] },
  },
  radio: { name: { from: 'files' }, onWheel: { from: 'files', facet: true }, trackCount: { from: 'files', words: [['most tracks', -1], ['most songs', -1]] }, minutes: { unit: 'min', from: 'files' } },
  weather: {
    name: { from: 'files' }, category: { from: 'files', facet: true }, rain: { unit: '0..1', from: 'files', words: [['rainiest', -1], ['wettest', -1]] },
    fog: { unit: '0..1', from: 'files', words: [['foggiest', -1]] }, wind: { unit: 'max', from: 'files', words: [['windiest', -1]] }, nice: { from: 'files', facet: true },
  },
  native: {
    name: {}, namespace: { facet: true }, trust: { facet: true }, signature: {},
  },
};

// Where a goto to a place or an interior should end, named with the call: its arrival point and what that point is.
const arrivesAt = r => (r.arrivalException ? `  // no good arrival on build ${r.arrivalBuild}: ${r.arrivalException}` : Array.isArray(r.arrival) ? `  // arrival: ${r.arrivalKind} [${r.arrival.join(', ')}]${r.entranceSource ? ' from ' + r.entranceSource : ''}${r.arrivalProven ? '; proven: ' + r.arrivalProven : ''}` : '');

// Kinds that are things in the world a goal can be about, and the call that acts on one.
export const KIND_USE = {
  vehicle: r => `await spawn.vehicle(${JSON.stringify(r.variant ? r.name : r.id)})`,
  ped: r => `await spawn.ped(${JSON.stringify(r.id)})`,
  weapon: r => `await me.give(${JSON.stringify(r.name)})`,
  place: r => `await me.goto(${JSON.stringify(r.name)})${arrivesAt(r)}`,
  interior: r => `await me.goto(${JSON.stringify(r.name)})${arrivesAt(r)}`,
  area: r => `await me.goto(${JSON.stringify(r.name)})`,
  clothing: r => `await wardrobe.wear(${JSON.stringify(r.name)})`,
  object: r => (r.placedCount ? `await facts.query("placement", { model: ${JSON.stringify(r.name)}, near: me, limit: 5 })  // where the map places it (${r.placedCount}×), nearest first. A new one: spawn.model(${JSON.stringify(r.name)})` : `await spawn.model(${JSON.stringify(r.name)})`),
  building: r => (r.pos ? `await me.goto([${r.pos[0]}, ${r.pos[1]}, ${r.baseZ ?? r.pos[2]}])  // the foot of the model's box (may be inside it); its top is at z ${r.topZ}: me.teleport([${r.pos[0]}, ${r.pos[1]}, ${r.topZ}], { layer: "roof" })` : `await spawn.model(${JSON.stringify(r.name)})  // a map piece: whether one spawns as an object is unproven`),
  feature: r => (r.arrival || r.pos ? `await me.goto([${(r.arrival || r.pos).join(', ')}])  // ${r.arrivalKind || r.posKind}` : `await facts.query("feature", { featureType: "runway" })`),
  placement: r => (r.pos ? `await me.goto([${r.pos.join(', ')}])` : `await facts.query("placement", { model: "<model>", near: me, limit: 5 })`),
  blip: r => `await world.blips.add({ pos: await me.pos(), style: ${JSON.stringify(r.id)} })`,
  radio: r => `await facts.get("radio", ${JSON.stringify(r.id)})`,
  weather: r => `await facts.get("weather", ${JSON.stringify(r.id)})`,
};
