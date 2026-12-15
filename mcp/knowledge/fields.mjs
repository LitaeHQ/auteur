// What is known about each kind of thing, field by field: its unit, where the figure comes from, and the everyday
// words that mean "order by this" ("fastest", "cheapest"). One table, read by the builder (which fills the fields),
// by facts.schema() (which shows them, with how many records have each), by facts.query() (which asks the running
// game for the ones marked live) and by help(), which turns "the fastest motorcycle" into a query.
//
// from: 'files' = the game's own definitions, as dumped by ragetools/vi-data from the installed game's archives;
//       'catalog' = the game's item catalog (names, prices, descriptions); 'dump' = DurtyFree's gta-vi-data-dumps;
//       'wiki' = gta.wiki (may describe another GTA: the record says which);
//       'live' = asked of the running game when a query needs it, remembered per game build.
// live: 'model' = the game answers for a model without anything appearing; 'instance' = one has to exist for a moment.
// best: which end "the best one" means; words: [word, direction] where direction -1 is highest first.
export const FIELDS = {
  vehicle: {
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
    distanceM: { unit: 'm', from: 'query', words: [['nearest', 1], ['closest', 1], ['near', 1], ['nearby', 1], ['farthest', -1], ['furthest', -1]] },
  },
  interior: {
    name: { from: 'files' }, group: { from: 'files', facet: true }, pos: { unit: '[x, y, z]', from: 'files' }, rooms: { from: 'files' },
    roomCount: { numeric: ['rooms'], from: 'files', words: [['biggest', -1], ['largest', -1], ['most rooms', -1]] }, sizeM: { unit: 'm across', from: 'files', words: [['biggest', -1], ['largest', -1], ['smallest', 1]] },
    distanceM: { unit: 'm', from: 'query', words: [['nearest', 1], ['closest', 1], ['near', 1]] },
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
    size: { from: 'dump', facet: true }, scale: { from: 'dump', words: [['biggest', -1], ['largest', -1], ['smallest', 1], ['tallest', -1]] },
  },
  clothing: {
    name: { from: 'catalog' }, category: { from: 'catalog', facet: true },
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
    heightM: { unit: 'm', from: 'files', words: [['tallest', -1]] }, widthM: { unit: 'm', from: 'files' }, lengthM: { unit: 'm', from: 'files' },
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

// Kinds that are things in the world a goal can be about, and the call that acts on one.
export const KIND_USE = {
  vehicle: r => `await spawn.vehicle(${JSON.stringify(r.variant ? r.name : r.id)})`,
  ped: r => `await spawn.ped(${JSON.stringify(r.id)})`,
  weapon: r => `await me.give(${JSON.stringify(r.name)})`,
  place: r => `await me.goto(${JSON.stringify(r.name)})`,
  interior: r => `await me.goto(${JSON.stringify(r.name)})`,
  area: r => `await me.goto(${JSON.stringify(r.name)})`,
  clothing: r => `await wardrobe.wear(${JSON.stringify(r.name)})`,
  object: r => `await spawn.model(${JSON.stringify(r.name)})`,
  blip: r => `await world.blips.add({ pos: await me.pos(), style: ${JSON.stringify(r.id)} })`,
  radio: r => `await facts.get("radio", ${JSON.stringify(r.id)})`,
  weather: r => `await facts.get("weather", ${JSON.stringify(r.id)})`,
};
