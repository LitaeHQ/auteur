// "The nearest gun shop": the kinds of place people ask for, by the names they use for them. A kind is found in two lists:
// the places on the map (by the type their page gives) and the venues of the game's files (by the kind of their interior).
import { findVenues } from './venues.mjs';

// words people use | types of the map's places | kinds of venue
const LINES = `
gun shop, gun store, weapon shop, weapon store, weapons shop, weapons store, arms dealer, ammunation, gunsmith | weaponshop | gun shop
clothes shop, clothing shop, clothes store, clothing store, fashion store, boutique | clothesshop clothingstore fashion | clothes shop
shoe shop, shoe store | | shoe shop
jeweller, jeweler, jewelry store, jewellery shop, jewelry shop | jewelshop | jeweller
gas station, petrol station, filling station, fuel station, tankstation | gasoline | gas station
convenience store, corner shop, corner store, 24/7 | | convenience store
supermarket, grocery store, grocery shop, food store | supermarket grocerystore | convenience store
liquor store, off licence, bottle shop | | liquor store
electronics shop, electronics store, tv shop | elecstore | electronics shop
pawn shop, pawnbroker | pawnshop | pawn shop
car dealer, car dealership, car showroom, car shop, car store | dealership | car dealer
mod shop, garage, tuning shop, body shop, car customs, repair shop, car repair, mechanic, workshop | modshop vehiclecustoms | garage
hairdresser, barber, barber shop, barbershop, hair salon, salon | barbershop hair_salon salon | hair salon
tattoo parlour, tattoo parlor, tattoo shop, tattoo studio | tattooparlor | tattoo parlour
bank | bank | bank
hospital, medical center, medical centre, emergency room | hospital | hospital
pharmacy, drugstore, chemist | | pharmacy
police station, police department, cop shop, police | | police station
fire station, fire department | | fire station
prison, jail | prison | prison
hotel | hotel hotel_chain | hotel
motel | motel | motel
bar, pub | bar | bar
nightclub, night club, disco, club, dance club | nightclub | nightclub
strip club | stripclub | strip club
restaurant, place to eat | restaurant diner seafood_restaurant deli | diner or cafe
diner, cafe, coffee shop | diner cafe | diner or cafe
fast food, fast food restaurant, burger place, burger joint | fastfood | fast food
gym, fitness center, fitness centre | gym | gym
mall, shopping mall, shopping center, shopping centre | shoppingcenter | mall
casino | casino |
race track, racetrack, racing circuit | racetrack |
military base, army base | militarybase | 
church, chapel | | church
marina, harbour, harbor, boat dock | marina | marina
bowling alley | | bowling alley
laundry, laundromat | | laundry
golf course | | golf course
cemetery, graveyard | | cemetery
stadium | stadium | stadium
zoo | zoo |
`;
const plain = s => String(s).toLowerCase().replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
const key = s => plain(s).replace(/ /g, '_');
const KINDS = LINES.trim().split('\n').map(l => { const [words, types, venues] = l.split('|').map(x => x.trim()); return { words: words.split(', '), types: new Set(types ? types.split(' ') : []), venue: venues || null }; });
const by = new Map(); for (const k of KINDS) for (const w of k.words) if (!by.has(w)) by.set(w, k);

// The kind of place a phrase names as a whole ("the nearest gun shop", "gas stations"), or null: "Lombank" names none.
export function placeKind(phrase) {
  const w = plain(phrase).replace(/^(?:the|a|an|any|some|my)\s+/, '').replace(/^(?:nearest|closest|nearby|next)\s+/, '').replace(/\s+(?:near me|nearby|around here|here)$/, '');
  return by.get(w) ?? by.get(w.replace(/s$/, '')) ?? by.get(w.replace(/ies$/, 'y')) ?? null;
}
// Every place of that kind, from both lists; one that is in both is given once, as the map's place (it knows its door).
export function placesOfKind(kind, places) {
  const mine = places.filter(r => r.wiki?.type && kind.types.has(key(r.wiki.type)) && typeof r.x === 'number');
  const rest = kind.venue ? findVenues({ kind: kind.venue, limit: 1000 }).filter(v => v.kind === kind.venue && !mine.some(r => Math.hypot(r.x - v.pos[0], r.y - v.pos[1]) < 45)) : [];
  return [...mine, ...rest.map(v => {
    const known = places.find(r => plain(r.name) === plain(v.name) && typeof r.x === 'number' && Math.hypot(r.x - v.pos[0], r.y - v.pos[1]) < 60);
    return known ?? { kind: 'place', id: `venue:${key(v.name)}@${Math.round(v.pos[0])},${Math.round(v.pos[1])}`, name: v.name, category: v.kind, tags: [v.kind], x: v.pos[0], y: v.pos[1], z: v.pos[2], coords: v.pos, pos: v.pos, posKind: 'a venue of the game\'s files (the middle of its interior or grounds)' };
  })];
}
