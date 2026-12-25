// What a ped model's name says about it. The game has 2,715 ped models and no display name for any of them, but the
// names are built to a pattern: a_f_x_aa_activewear_casual_mixed_mid_00 is an ambient woman of any age, anywhere, in
// activewear; s_m_x_vb_policeambient_00 a man in the police of Vice Beach; crm_dog_shepherdgerman_m_00 a German
// shepherd. Words are written together (shopkeeperjewelryhigh), so they are taken apart with the list below. A word the
// list lacks stays as it is written: it can still be searched for.
const GROUPS = { a: 'ambient', s: 'service', g: 'gang', shops: 'shop', crm: 'mammal', crb: 'bird', crf: 'fish', crr: 'reptile', cra: 'amphibian', crc: 'crustacean', cri: 'insect', cs: 'story' };
const AREAS = { vb: 'Vice Beach', kl: 'Key Lento', ap: 'the airport' };
const AGES = { y: 'young', m: 'middle-aged', o: 'old' };
const DRESS = new Set(['casual', 'formal', 'sport', 'swim', 'sexy', 'nude', 'nightlife', 'tourist']);
const CLASS = { low: 'poor', mid: 'middle class', high: 'rich' };

const WORDS = new Set(`active wear mature tennis air boat driver field operator airline attendant airplane pilot alt fashion city rural armored swat
 truck art buyer museum staff athletic attractions attraction maintenance zookeeper bank teller high low mid bar hipster barista cuban franchise hip
 casual events formal bartender dive general sexy basketball beach pop big shot bikini car wash owner bridge burger camper rv park rental cattle rancher
 addict executive mansion recruit tenders cemetery caretaker cleaner clothing shop club coast guard tactical heavy light concession construction supervisor
 worker contractor corporate country restaurant criminal crime inner scammer cyclist housekeeper day elegant deli cafe ethnic healthy delivery food
 independent dirty cops dj hiphop techno dock bus coach ferry private train eccentric raver elite entrepreneur bohemian refined environmental protestors
 equestrian factory skilled farm dairy migrant fast fire fighter station uniform fishing fitness flight school funeral home gas gay mechanic genpop
 basic weird poor redneck retiree shabby snowbird towners golfer caddy gym helipad party arty homeless bum hospital patients hotel bell front desk valet
 house husbands industrial international italian jewelry store junk yard kitchen lab researcher landscaper leisure local revealing logging mannequin marina
 medical milk king motocross race motorcycle classic mountain biker mud municipal service musician rock navy combat dress new ager night promoter hippie
 nudist swinger unstable oceanarium wetsuit office security reception parking ranger pawn penthouse photographer hobby plastic surgery police airport
 ambient bike dispatch helicopter lethal postal prisoner bodyguard end girl psychic recreational hunters host ice cream dinner salon sanitation scooter
 scrap scuba diving warehouse zoo golf marshal prison shooting lodge range electronics keeper artisanal bodega sales convenience market flea sea vendor
 shoe mall thrift liquor shopping skate spa speedway crowd vis sports fan starlet street artist sugar baby daddy swamp folk tattoo parlour patron taxi
 toll booth tourist euro glam vacation tow trailer surf tweaker utilities vagrant shirtless waiting water wealthy old money wilderness winery yacht captain
 crew concierge exterior interior cartel mafia guards influencer
 alligator american legendary two head ninebanded great largemouth rock striped brown black polar wild florida spectacled crested northern koi feral
 short hair channel holstein runaway ufo abduction carolina western lake yellow double land stone whooping mutated tail white tailed boxer stray bull dog
 french catahoula cur collie border fox hound malinois belgian pinscher doberman poodle standard retriever labrador rottweiler shepherd australian german
 terrier pit yorkshire bottlenose common beaked mottled pekin bald golden moray green spotted peregrine gold salt sugar flamingo blow gray red leopard
 southern tree purple magnificent alpine canada goliath atlantic tiger blue laughing herring shouldered eastern heron tricolored thread glossy ibis iguana
 amber jack scrub man war moon rhesus spanish manatee formaldehyde nile capuchin headed round baltimore breasted spot orchard osprey river north barn
 horned panther monk amazon crowned macaw scarlet stoplight indian pelican fin little cotton marsh eagle manta oceanic giant tip hammer nurse gulf coral
 corn cotton mouth king python burmese rattle diamond back snapper snook wood trumpeter caspian bengal cane bedazzled gopher bluefin yellowfin turkey box
 foxhound shorthair yellowtail cottontail rattle snake rattlesnake cottonmouth diamondback softshell hammerhead blacktip largemouth redbreast bluestriped bulldog slice bouncer wait
 jack of hearts bottle gogo dancer dancers strip stripclub decor district onyx tsa tss officer aviation operations billionaire collar blue sketchy curvy uniformed customs
 assistant spender spring breaker aging kooky seaquarium landscapers dalton island twerk little cuba commercial promoter dimez nine mile nineteen barnacle beauties
 cellerica griffith ranch marbles pollo diablo chaceys peewees scooter bros taco bomb sprunk security fleeca burger alderney joes phony raceway ambrosia speedway getaway
 dealer synthetics synthetic heist finale intro setup prep money party hard escort steal helis raid boat chase rob robber drone training montage catering confront pregnant launch stunt plane
 racer dirt racing hub act vehicle challenge thrillbilly club deal scuffle directing dancer smuggler mission foothills port gellhorn kidnap cartel safe antique lab trailer crosstown lockup condo salton switch scene scope
 downtown shepherd eco group mall robbery superbikes supercars lummox pine greyson ranchers redshaws thrill billy janitor construction international entrepreneur environmental patriots recreational driver premium bodyguard photographer the vault staff sara unisex salon cook home homeless ammunation urban sea snapping soft shell humpback orca sperm cockaded bellied bird owl hawk`.split(/\s+/).filter(Boolean));
const LONGEST = Math.max(...[...WORDS].map(w => w.length));

// The fewest words that spell the text, letters no word covers kept together and counted against it.
export function split(text) {
  const best = [{ cost: 0, words: [] }];
  for (let i = 1; i <= text.length; i++) {
    const prev = best[i - 1], tail = prev.words.at(-1);
    best[i] = { cost: prev.cost + 3, words: tail?.loose ? [...prev.words.slice(0, -1), { w: tail.w + text[i - 1], loose: true }] : [...prev.words, { w: text[i - 1], loose: true }] };
    for (let n = 2; n <= Math.min(LONGEST, i); n++) {
      const w = text.slice(i - n, i);
      if (!WORDS.has(w) || !best[i - n]) continue;
      const cost = best[i - n].cost + 1;
      if (cost < best[i].cost) best[i] = { cost, words: [...best[i - n].words, { w }] };
    }
  }
  const words = best[text.length].words;
  // Mostly letters nothing covers: a name of its own, better whole.
  const loose = words.filter(x => x.loose).reduce((s, x) => s + x.w.length, 0);
  return loose > text.length / 3 ? [text] : words.map(x => x.w);
}

export function readPedName(id) {
  const parts = String(id).toLowerCase().split('_').filter(Boolean);
  const group = GROUPS[parts[0]];
  const gender = parts.slice(1).includes('f') ? 'female' : parts.slice(1).includes('m') ? 'male' : null;
  const out = { group: group ?? null, gender, tags: [], words: [], animal: false };
  if (!group) return out;
  if (/^cr/.test(parts[0])) {
    // crm_dog_shepherdgerman_m_00: the kind, then the breed with its noun first ("german shepherd" is said the other way).
    const kind = parts[1], breed = parts[2] && !/^[mf]$|^\d+$/.test(parts[2]) ? split(parts[2]).filter(w => w !== 'generic') : [];
    out.animal = true;
    out.words = [...new Set([...breed.toReversed(), kind])];
    out.name = out.words.join(' ').replace('bull pit', 'pit bull').replace(/^man o? ?war$/, 'man of war');
    out.tags = [group, 'animal', kind, ...(breed.includes('stray') ? ['stray'] : [])];
    return out;
  }
  // A story character's or a gang's name is a name, not words to take apart.
  const take = group === 'story' || group === 'gang' ? p => [p] : split;
  let rest = parts.slice(1).filter(p => !/^\d+$/.test(p));
  if (/^[mf]$/.test(rest[0])) rest = rest.slice(1);
  if (/^[xymo]$/.test(rest[0]) && group !== 'gang') { if (AGES[rest[0]]) out.age = AGES[rest[0]]; rest = rest.slice(1); } else if (group === 'gang' && /^[xymo]$/.test(rest[0])) rest = rest.slice(1);
  if (rest[0]?.length === 2) { if (AREAS[rest[0]]) out.area = AREAS[rest[0]]; rest = rest.slice(1); }
  for (const p of rest) {
    if (p === 'mixed') continue;
    if (CLASS[p]) { out.wealth = CLASS[p]; continue; }
    if (DRESS.has(p)) out.dress = p;
    for (const w of take(p)) if (!out.words.includes(w)) out.words.push(w);
  }
  out.name = out.words.join(' ');
  out.tags = [group, ...(out.words.includes('police') ? ['cop', 'officer'] : []), ...(out.words.includes('fighter') ? ['firefighter', 'fireman'] : []),
    ...(out.words.join(' ').includes('shop keeper') ? ['shopkeeper', 'cashier'] : []), ...(out.words.includes('emt') ? ['paramedic', 'medic'] : []), ...(out.words.includes('medical') ? ['nurse', 'doctor'] : []),
    ...(out.words.join(' ').includes('body guard') || out.words.includes('bodyguard') ? ['bodyguard'] : []), ...(out.words.includes('retiree') ? ['old', 'elderly'] : [])];
  return out;
}
