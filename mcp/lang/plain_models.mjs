// What an everyday word for somebody or for a vehicle means when it is no name in the game: an ordinary passer-by, a uniform or a
// trade, an ordinary car. Searched for by their letters, "car" was a Caracara 4x4, "boat" a boat trailer and "truck" an ambulance.
const table = rows => Object.fromEntries(Object.entries(rows).flatMap(([id, words]) => words.split(' ').map(w => [w.replaceAll('|', ' '), id])));

export const SOMEBODY = table({
  a_m_x_aa_daywear_casual_mixed_mid_00: 'man guy male dude fellow person someone somebody anyone civilian pedestrian passer-by passerby bystander stranger citizen human adult npc ped neighbor neighbour',
  a_f_x_aa_daywear_casual_mixed_mid_00: 'woman lady female gal',
  s_m_x_kc_policeambient_00: 'cop policeman officer police|officer police|man patrolman',
  s_f_x_bv_policeambient_00: 'policewoman police|woman female|cop female|officer',
  s_m_x_aa_armoredswat_00: 'swat swat|officer soldier',
  a_m_x_aa_criminalcity_casual_mixed_mid_00: 'thug gangster criminal robber gang|member crook mugger',
  s_m_x_aa_officeworkermid_00: 'businessman office|worker',
  s_m_x_aa_medicalstaff_00: 'doctor',
  a_m_o_aa_genpopretireecasual_mixed_mixed_mid_00: 'old|man old|guy grandpa grandfather',
  a_f_o_aa_genpopretireecasual_mixed_mixed_mid_00: 'old|woman old|lady grandma grandmother granny',
  s_m_x_privatesecuritybodyguard_00: 'guard security|guard security bouncer',
});
export const VEHICLE = table({
  bogan: 'car vehicle automobile ride auto', bison: 'truck pickup pickup|truck pick-up', burrito: 'van', clarion: 'boat speedboat motorboat', avarus: 'motorbike motorcycle motor|bike motor|cycle', seashark: 'jet|ski jetski',
});
const plain = w => String(w).trim().toLowerCase().replace(/^(?:a|an|some|the|random|normal|ordinary|regular) /, '');
export const everyday = (kind, word) => (kind === 'ped' ? SOMEBODY : kind === 'vehicle' ? VEHICLE : null)?.[plain(word)] ?? null;
