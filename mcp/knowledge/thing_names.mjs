// What people call things, against the names the game's props have ("traffic cone" is a roadcone there). The first
// model of a line is the one meant when only the word is given; the others are kinds of the same thing.
const LINES = `
traffic cone, road cone, safety cone, pylon, cone | roadcone_01a roadcone_01b roadcone_02a
road barrier, police barrier, barricade, roadblock, barrier | barrier_noentry_01a barrier_warning_board_01c barrier_concrete_04a
concrete barrier, jersey barrier | barrier_concrete_04a
rope barrier, velvet rope | barrier_rope_01d
campfire, bonfire, fire pit, firepit | scrap_bonfire_2x2 firepit_06a firepit_01a
tent, camping tent | camping_tent_s_01a camping_tent_l_01b
party tent, gazebo, pavilion | gazebo_02a gazebo_07a gazebo_10a
sofa, couch, settee | sofa_02a_3s sofa_07a_2s sofa_11a_3s sofa_corner_01b
armchair, easy chair | chair_arm_01a chair_arm_12a
chair, plastic chair, garden chair | chair_plastic_03b
office chair, desk chair | chair_office_01b chair_office_06a
sun lounger, beach chair, deck chair, sunbed, lounger | lounger_01a lounger_03a lounger_23a
bench, park bench | bench_01a bench_04a bench_11a
table, dining table | table_dining_05d table_dining_02b table_dining_08a
picnic table | table_picnic_01a table_picnic_02a
parasol, beach umbrella, sun umbrella, umbrella | parasol_beach_02a parasol_01a
television, tv, flat screen | tv_04b tv_10a tv_01b
flowers, bunch of flowers | ped_basket_flowers_01a garden_flower_01a
crate, wooden crate, wooden box | crate_wood_04a crate_wood_18a crate_wood_09a
barrel, oil drum, metal barrel, oil barrel | barrel_metal_01a
plastic barrel | barrel_plastic_01a barrel_plastic_03a
dumpster, skip, rubbish container | dumpster_02d dumpster_07b
trash can, garbage can, rubbish bin, bin, dustbin | bin_01b bin_02a bin_06a
tire, tyre, car tire, car tyre | tyre_racing_02c
pile of tires, tire stack, tyre pile | rub_tyre_pile_04a
stepladder, ladder | stepladder_08a stepladder_04a
speaker, loudspeaker, music speaker | speaker_stage_01d speaker_stage_01c speaker_05a
disco ball, mirror ball | disco_ball_01a mirrorball_01a disco_ball_02a
work light, floodlight, spotlight | worklight_02a worklight_01b floodlight_03a
street light, street lamp, lamp post, streetlight | streetlight_05a streetlight_01a streetlight_11a
balloons, balloon, party balloons | balloon_bunch_01a balloon_cluster_01a balloon_bunch_01b
beach ball, ball | beachball_01a
football, american football | football_01a
barbecue, bbq, grill | bbq_06a bbq_03a bbq_01a
cooler, cool box, ice box | coolbox_04a coolbox_05a
bed, double bed | bed_queen_02a bed_double_ornate_01c
piano, grand piano | piano_01a
keyboard, synthesizer | piano_keyboard_02a
guitar, acoustic guitar | guitar_acoustic_01a
bass guitar | guitar_bass_01a
statue, sculpture | statue_flower_01a sculpture_losewood_01a
fountain | garden_fountain_01a
cash machine, atm | atm_fleeca_02a atm_lombank_01a
vending machine, snack machine | vending_snacks_01a
soda machine, drinks machine | vending_soda_01a vending_soda_02a
stop sign | sign_stop_01a
chain link fence, wire fence, fence | fence_chainlink_04b fence_chainlink_10d
wooden fence | fence_wood_14c fence_wood_res_03b
hay bale, haystack, straw bale | haybale_02a haybale_01a haybale_stack_02a
sandbags, sandbag wall | range_sandbag_01a range_sandbag_04a
brick | brick_01a
pallet, wooden pallet | pallet_02a pallet_pile_01a
toilet | toilet_01c
surfboard, surf board | surfboard_01a surfboard_02a surfboard_03a
inflatable flamingo, pool float | inflatable_flamingo_01a inflatable_turtle_01a
garden flamingo, plastic flamingo, lawn flamingo | garden_ornament_flamingo_01a
desk, writing desk | desk_office_06a desk_cheap_01a
briefcase | bag_briefcase_01a
pizza, pizza box | food_box_pizza_01a
steel plate, metal plate, flat plate | steel_sheet_01a steel_sheet_02a
bollard, traffic post | bollard_04a bollard_11a
fire hydrant, hydrant | firehydrant_01a firehydrant_02a
bike rack | bikerack_03a
cardboard box, moving box, box | box_cardboard_10a box_cardboard_20a
`;
export const THINGS = LINES.trim().split('\n').map(l => { const [words, models] = l.split(' | '); return { words: words.split(', '), models: models.split(' ').map(m => 'prop_am_' + m) }; });

const plain = s => String(s).toLowerCase().replace(/[-_]+/g, ' ').replace(/^(?:a|an|the|some|few)\s+/, '').replace(/\s+/g, ' ').trim();
const by = new Map(); for (const t of THINGS) for (const w of t.words) if (!by.has(w)) by.set(w, t.models[0]);
// The prop a plain word means, or null: "traffic cones" -> prop_am_roadcone_01a.
export const thingNamed = what => { const w = plain(what); return by.get(w) ?? by.get(w.replace(/es$/, '')) ?? by.get(w.replace(/s$/, '')) ?? null; };
// The words of each prop, for the search.
export const wordsOfThings = () => { const out = new Map(); for (const t of THINGS) for (const m of t.models) out.set(m, [...(out.get(m) ?? []), ...t.words]); return out; };
// The other way round: what people call a prop. A kind this list has not (table_dining_44x) goes by the names of its
// nearest relation, and one it knows nothing of by a word of its own model that names a thing.
const stem = m => String(m).toLowerCase().replace(/(?:_\d+[a-z]*)+(?:_.*)?$/, ''), kinds = new Map(); for (const t of THINGS) for (const m of t.models) if (!kinds.has(stem(m))) kinds.set(stem(m), t.words);
export function kindOfThing(model) {
  const words = wordsOfThings().get(String(model).toLowerCase()) ?? kinds.get(stem(model)); if (words) return { word: words.find(w => !w.includes(' ') && String(model).toLowerCase().includes(w)) ?? words[0].split(' ').at(-1), also: words };
  const own = String(model).toLowerCase().split('_').find(w => w.length > 2 && by.has(w)); return own ? { word: own, also: [own] } : null;
}
