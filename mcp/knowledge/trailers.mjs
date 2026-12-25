// Trailers and what pulls them, tried pair by pair in the game (build 1794606036). The community's lists file every trailer
// with the cars and call nearly all of them "Trailer"; what each is was seen in the game.
//
// A coupling is of a kind, and the game couples only the same kind. Pickups, SUVs and many cars have theirs as a part (the
// slot "Towing"), which only some of them are spawned with: vehicle.tow fits it.
const SMALL = 'any car, SUV or pickup with a tow hitch among its parts (vehicle.tow fits it), such as granger, bison, walton, contender, mesa, baller8, landstalker2';
export const PULLS = {
  hitch: { by: SMALL, vehicles: 'aleutian allander animus astron baller2 baller8 bison bison1800 bison900 bison3800 blast bobcatxl bogan buffalo buffalo6 caracara4x4 cavalcade3 contender crawler dorado dubsta feroci ganado granger granger3600lx gresleyxt greta hellion intruder jubilee kamacho landstalker2 lowline mesa montagne montagnepu montagnexl parkland picador rancher rebel reblagts reclaimer reclaimerclassic riata riataclassic sandking_4dr sandkingxt schafter3 schafters tailgater2 toros tulip verus vstr walton xls yosemite1500 yougaxl'.split(' ') },
  bed: { by: 'a pickup with a hitch in its bed (vehicle.tow fits it): bison3800, bobcatxl, sandking_4dr', vehicles: ['bison3800', 'bobcatxl', 'sandking_4dr'] },
  fifth: { by: 'a semi truck: hauler, packer, phantom3', vehicles: ['hauler', 'packer', 'phantom3'] },
  farm: { by: 'a tractor: tractor2, furrowtc2350', vehicles: ['tractor2', 'furrowtc2350'] },
  airport: { by: 'the airport tug: airtug', vehicles: ['airtug'] },
};
const T = (pull, name, ...words) => ({ pull, name, words });
export const TRAILERS = {
  trailers: T('fifth', 'Container Semi-Trailer', 'semi trailer', 'truck trailer', 'lorry trailer', 'container trailer', 'big rig trailer'),
  freighttrailer: T('fifth', 'Flatbed Semi-Trailer', 'flatbed trailer', 'log trailer', 'pipe trailer', 'freight trailer', 'semi trailer'),
  trailergooseneck: T('bed', 'Gooseneck Trailer', 'gooseneck trailer', 'equipment trailer'),
  trailerbox: T('hitch', 'Box Trailer', 'box trailer', 'cargo trailer', 'closed trailer'),
  trailerfuel: T('hitch', 'Fuel Trailer', 'fuel trailer', 'fuel tank trailer'),
  trailerjetfuel: T('hitch', 'Jet Fuel Trailer', 'jet fuel trailer', 'kerosene trailer', 'tank trailer'),
  trailerlivestock: T('hitch', 'Livestock Trailer', 'livestock trailer', 'horse trailer', 'cattle trailer', 'animal trailer'),
  trailerfood: T('hitch', 'Food Trailer', 'food trailer', 'food stand trailer', 'concession trailer'),
  traileradvert: T('hitch', 'Advertising Trailer', 'billboard trailer', 'advertising trailer', 'sign trailer'),
  trailerwyman: T('hitch', 'Tow Dolly', 'tow dolly', 'car dolly'),
  trailergenerator: T('hitch', 'Generator Trailer', 'generator trailer', 'power generator'),
  trailersmall: T('hitch', 'Small Trailer', 'small trailer', 'gas bottle trailer', 'utility trailer', 'garden trailer'),
  trailercar: T('hitch', 'Car Trailer', 'car trailer', 'car hauler', 'car transporter', 'flat trailer'),
  trailerboats1: T('hitch', 'Jet Ski Trailer', 'boat trailer', 'jet ski trailer'),
  trailerboats2: T('hitch', 'Small Boat Trailer', 'boat trailer', 'small boat trailer'),
  trailerboats3: T('hitch', 'Boat Trailer', 'boat trailer'),
  trailerboats4: T('hitch', 'Large Boat Trailer', 'boat trailer', 'large boat trailer'),
  trailerboats5: T('hitch', 'Long Boat Trailer', 'boat trailer', 'big boat trailer'),
  trailermotorbike: T('hitch', 'Motorbike Trailer', 'motorbike trailer', 'motorcycle trailer', 'bike trailer'),
  trailersmoker: T('hitch', 'Barbecue Trailer', 'barbecue trailer', 'smoker trailer', 'bbq trailer'),
  quadtrailer: T('hitch', 'Quad Trailer', 'quad trailer', 'atv trailer'),
  trailertip: T('farm', 'Tipping Trailer', 'tipping trailer', 'tipper trailer', 'dump trailer'),
  baletrailer: T('farm', 'Hay Bale Trailer', 'hay bale trailer', 'hay trailer', 'bale trailer'),
  graintrailer: T('farm', 'Grain Trailer', 'grain trailer', 'grain cart', 'farm trailer'),
  trailerbaggage1: T('airport', 'Closed Baggage Cart', 'baggage cart', 'luggage trailer'),
  trailerbaggage2: T('airport', 'Baggage Cart', 'baggage cart', 'luggage cart', 'luggage trailer'),
  traileruld1: T('airport', 'Air Cargo Dolly', 'air cargo dolly', 'air freight container'),
  traileruld2: T('airport', 'Double Air Cargo Dolly', 'air cargo dolly', 'air freight container'),
};
export const trailerOf = id => TRAILERS[String(id).toLowerCase()] || null;
export const couplingsOf = id => Object.keys(PULLS).filter(k => PULLS[k].vehicles.includes(String(id).toLowerCase()));
