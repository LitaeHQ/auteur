// The state a person is in (drunk, wet, sweating, limping, bloody, muddy, cuffed, out cold) and how they walk.
// The natives that set these answer nothing, so what stands afterwards is read from the person (addon: engine.person).
import { onOff } from '../onoff.mjs';
import { joaatExact } from '../method_names.mjs';

const hash = name => joaatExact(name) >>> 0;
const hex = n => '0x' + (n >>> 0).toString(16).toUpperCase().padStart(8, '0');

// What the game can put on skin and clothes: its damage packs. They have no readable names; what each one looks like was
// seen in the game, one by one, on 2026-12-23.
const MARKS = {
  'beaten up': 0x2222B503, 'bloody nose': 0x8D3EDA83, 'bloody forehead': 0x4085675F, 'bloody head': 0xC151A17E, 'cut eyebrow': 0xD3ED6CB2, 'cut nose': 0x9CBAFDCC, 'grazed temple': 0xB297C3A6,
  'bloody hands': 0xFA2CAD42, 'cut right arm': 0x14744A93, 'cut left arm': 0x3749287E, 'scraped knee': 0x1FF0A05D, 'blood spatter': 0xBFA268A1, 'covered in blood': 0x854DA60E,
  'bullet hole': 0x8974AC5B, 'stomach wound': 0xECDB5427, 'chest wound': 0x94FADC9C, 'thigh wound': 0xFBF2B807, 'leg wound from behind': 0xAE151C59, 'crash injuries': 0xC60948EC, scorched: 0x44FEF28F,
  muddy: 0x3FA888EC, 'covered in mud': 0xA4D3D345, 'mud splash': 0xBD2F3424, oil: 0xC7C5E084, 'pink dye': 0xF0F08370, sludge: 0xE792CBAE, dusty: 0x60A51342,
};
const MARK_WORDS = {
  'black eye': 'beaten up', 'black eyes': 'beaten up', beaten: 'beaten up', bruised: 'beaten up', bruises: 'beaten up', bruise: 'beaten up', 'split lip': 'beaten up', nosebleed: 'bloody nose', 'nose bleed': 'bloody nose', 'broken nose': 'bloody nose', 'bloody mouth': 'bloody nose',
  'blood on the face': 'bloody forehead', 'bloody face': 'bloody forehead', 'cut forehead': 'bloody forehead', 'head wound': 'bloody head', 'blood on the hands': 'bloody hands', 'cut arm': 'cut right arm', 'arm wound': 'cut right arm', 'wounded arm': 'cut right arm',
  blood: 'blood spatter', bloody: 'blood spatter', 'blood splatter': 'blood spatter', splattered: 'blood spatter', 'drenched in blood': 'covered in blood', 'soaked in blood': 'covered in blood', gory: 'covered in blood', 'very bloody': 'covered in blood',
  'bullet wound': 'stomach wound', 'gunshot wound': 'stomach wound', gunshot: 'stomach wound', shot: 'stomach wound', bleeding: 'stomach wound', stabbed: 'stomach wound', 'stab wound': 'stomach wound', 'belly wound': 'stomach wound', 'shot in the stomach': 'stomach wound', 'shot in the chest': 'chest wound', 'shotgun wound': 'chest wound',
  'leg wound': 'thigh wound', 'shot in the leg': 'thigh wound', 'car crash': 'crash injuries', crash: 'crash injuries', injured: 'crash injuries', wounded: 'crash injuries', scrapes: 'crash injuries', burnt: 'scorched', burned: 'scorched', soot: 'scorched', sooty: 'scorched', explosion: 'scorched', blast: 'scorched',
  mud: 'muddy', dirty: 'muddy', dirt: 'muddy', filthy: 'covered in mud', 'very muddy': 'covered in mud', oily: 'oil', greasy: 'oil', tar: 'oil', dye: 'pink dye', 'dye pack': 'pink dye', slime: 'sludge', paint: 'sludge', chemicals: 'sludge', dust: 'dusty',
};
const MARK_OF = new Map(Object.entries(MARKS).map(([k, v]) => [v, k]));

// The game's ways of walking that people have. Those of the first list show from afar; the second are nuances; the third
// are the player's alone.
const WALKS = {
  sneaking: 'stealth', zombie: 'possessed_high', possessed: 'possessed_low', shuffling: 'possessed_corpse', dazed: 'dazed', blinded: 'dye_pack', balancing: 'uneven', pushing: 'pushing_vehicle', 'on fire': 'on_fire', swagger: 'cocky', tired: 'low_stamina', 'half conscious': 'semiconscious_gut',
  scared: 'scared', nervous: 'nervous', anxious: 'anxious', uneasy: 'uneasy', panicked: 'panic', cautious: 'cautious', curious: 'curious', brave: 'brave', angry: 'angry', furious: 'furious', agitated: 'agitated', excited: 'excited', relieved: 'relieved', shocked: 'shocked',
  casual: 'casual', heavy: 'heavy', muscular: 'muscle', sporty: 'jogger', ready: 'ready', tense: 'on_edge', arrested: 'arrested', tall: 'tall', short: 'short', thin: 'thin', 'in heels': 'normal_heels',
  relaxed: 'relaxed', drugged: 'drugged', bored: 'unenthused',
};
const WALK_WORDS = {
  stealth: 'sneaking', stealthy: 'sneaking', sneak: 'sneaking', sneaky: 'sneaking', creeping: 'sneaking', 'on tiptoe': 'sneaking', undead: 'zombie', shuffle: 'shuffling', stumbling: 'dazed', confused: 'dazed', blind: 'blinded', coughing: 'blinded', tightrope: 'balancing', burning: 'on fire',
  cocky: 'swagger', gangster: 'swagger', gangsta: 'swagger', confident: 'swagger', arrogant: 'swagger', strut: 'swagger', exhausted: 'tired', panic: 'panicked', panicking: 'panicked', afraid: 'scared', fearful: 'scared', worried: 'anxious', careful: 'cautious', mad: 'angry', fat: 'heavy', big: 'heavy', overweight: 'heavy',
  muscle: 'muscular', bodybuilder: 'muscular', tough: 'muscular', strong: 'muscular', athletic: 'sporty', jogger: 'sporty', 'on edge': 'tense', heels: 'in heels', 'high heels': 'in heels', stoned: 'drugged', high: 'drugged', happy: 'relieved',
};
// These are conditions, not styles: ped.condition sets them.
const AS_CONDITION = { drunk: { drunk: 0.7 }, tipsy: { drunk: 0.3 }, 'very drunk': { drunk: 1 }, wasted: { drunk: 1 }, limp: { limp: 1 }, limping: { limp: 1 }, injured: { limp: 1 }, hurt: { limp: 1 }, wounded: { limp: 1 } };
const WALK_OF = new Map(Object.entries(WALKS).map(([k, v]) => [hash(v), k]));

export const api = [
  { name: 'Ped.condition', sig: 'ped.condition({ drunk: share | true, wet: share | true, sweat: share | true, limp: share | true, marks: name | list, clean: true } = {})', returns: '{ drunk, wet, sweat, limp, marks: [name], bloody, dirty, cuffed, knockedOut, state, reason? }', changes: 'ped', subject: ['ped', 'player'], required: ['state'],
    tags: ['drunk', 'tipsy', 'wasted', 'wet', 'soaked', 'sweaty', 'sweat', 'limp', 'limping', 'injured', 'wounded', 'blood', 'bloody', 'bleeding', 'bruises', 'black eye', 'bloody nose', 'beaten up', 'mud', 'muddy', 'dirty', 'oil', 'burnt', 'soot', 'clean up', 'wash', 'wound', 'gore', 'make-up', 'damage'],
    summary: `The state someone is in, read and set. drunk, wet, sweat, limp: 0 to 1 (true is 1, false 0). marks: what is on their skin and clothes, a name or a list: ${Object.keys(MARKS).map(m => `"${m}"`).join(', ')}. They add up and cost no health. clean: true takes blood, mud and water off first. Everything is read back from the person. Being drunk shows when they walk or stand; wet clothes and sweat dry in minutes. With nothing it only reads.`,
    example: 'const p = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00", { hold: true }); return await p.condition({ marks: ["beaten up", "bloody nose"], limp: 0.7 })' },
  { name: 'Ped.walkStyle', sig: 'ped.walkStyle(style)  |  ped.walkStyle(null)  |  ped.walkStyle()', returns: '{ style, was?, state, reason? }', changes: 'ped', subject: ['ped', 'player'], required: ['state'],
    tags: ['walking style', 'walk like', 'limp', 'swagger', 'zombie', 'sneak', 'drunk walk', 'movement style', 'gait', 'clipset', 'way of walking', 'walk drunk', 'gangster walk', 'stagger', 'shuffle', 'movement clipset', 'strut'],
    summary: `How someone walks and stands from now on. Plain to see: ${Object.keys(WALKS).slice(0, 12).map(w => `"${w}"`).join(', ')}, "drunk", "limping". Nuances: ${Object.keys(WALKS).slice(12, 37).join(', ')}. For the player alone: ${Object.keys(WALKS).slice(37).join(', ')}. null: as usual again. "in heels" and "shocked" only some women have. Says "unsupported" when the game has no such walk for this person. The first time, a walk can take seconds to load. It only sets the style: send them somewhere with ped.goTo. The feeling on the face and in the arms is ped.mood.`,
    example: 'const p = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00"); const s = await p.walkStyle("zombie"); const at = await p.pos(); await p.goTo([at[0] + 5, at[1], at[2]]); return s' },
  { name: 'Ped.knockOut', sig: 'ped.knockOut({ seconds } = {})  |  ped.wakeUp()', returns: '{ knockedOut, lying, health?, state, reason? }', changes: 'ped', subject: ['ped', 'player'], required: ['state'],
    tags: ['knock out', 'unconscious', 'faint', 'pass out', 'out cold', 'collapse', 'lie on the ground', 'sleep on the ground', 'wake up', 'revive', 'get up', 'stand up', 'KO'],
    summary: 'Someone goes down unconscious and stays down, alive, until ped.wakeUp() or for { seconds }. wakeUp has them get up by themselves, which takes about four seconds, with the health they had; someone held (ped.hold) stays standing there, no longer frozen. For a fall they get up from at once use ped.ragdoll; for sleeping in a pose ped.scenario.',
    example: 'const p = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00"); const out = await p.knockOut(); const up = await p.wakeUp(); return { out, up }' },
  { name: 'Ped.ragdoll', sig: 'ped.ragdoll({ seconds = 2, up = 0, toward, kmh = 0 } = {})', returns: '{ ragdoll, seconds, state, reason? }', changes: 'ped', subject: ['ped', 'player'], required: ['state'],
    tags: ['ragdoll', 'fall over', 'fall down', 'trip', 'stumble', 'go limp', 'drop to the ground', 'throw a person', 'slip', 'tumble'],
    summary: 'Someone goes limp and falls, and gets up by themselves after { seconds } (0.2 to 60). up and kmh throw them, upward and towards an entity, place or [x, y, z] (without toward: forward), in km/h. Works on the player.',
    example: 'const p = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00"); return await p.ragdoll({ seconds: 2 })' },
  { name: 'Ped.cuff', sig: 'ped.cuff(on = true)', returns: '{ cuffed, state, reason? }', changes: 'ped', subject: ['ped', 'player'], required: ['state'],
    tags: ['handcuffs', 'cuff', 'handcuff', 'hands behind the back', 'tie up', 'hands tied', 'uncuff', 'free', 'prisoner', 'bound'],
    summary: 'Hands behind the back, cuffed, until ped.cuff(false). They can still walk (ped.goTo) and be put in a car. The police arresting someone is ped.arrest.',
    example: 'const p = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00", { hold: true }); return await p.cuff()' },
];

// Children in the game are left out of drink, drugs, knock-outs and kidnapping. Their faces say who is one.
const CHILD = ['facials@gen_child@base', 'facials@gen_baby@base'].map(hash);
export const childCheck = ({ op, handleOf }) => async ped => { const g = (await op('face.read', { entity: await handleOf(ped) }).catch(() => ({}))).group; return !!g && CHILD.includes(Number(BigInt(g)) >>> 0); };

export function install(ctx) {
  const { op, calls, call1, handleOf, GtaError, Ped, globals, sleep, round, point } = ctx;
  const read = async (ped, marks) => await op('person.read', { entity: await handleOf(ped), ...(marks ? { marks } : {}) });
  const u32 = h => (h ? Number(BigInt(h)) >>> 0 : 0);
  const amount = (v, name) => {
    if (v === undefined) return undefined;
    const n = v === true ? 1 : v === false || v === null ? 0 : v;
    if (!(typeof n === 'number' && n >= 0 && n <= 1)) throw new GtaError(`ped.condition: ${name} is 0 to 1 (or true, false), and it got ${JSON.stringify(v)}.`);
    return n;
  };
  const markOf = m => {
    if (typeof m === 'number') return m >>> 0;
    const s = String(m).toLowerCase().trim(), name = MARKS[s] !== undefined ? s : MARK_WORDS[s];
    if (/^0x[0-9a-f]{1,8}$/.test(s)) return Number(s) >>> 0;
    if (!name) {
      const near = [...new Set([...Object.keys(MARKS), ...Object.keys(MARK_WORDS)].filter(k => s.split(/\s+/).some(w => w.length > 3 && k.includes(w.slice(0, 5)))).map(k => MARK_WORDS[k] ?? k))];
      throw new GtaError(`ped.condition: no mark "${m}". ${near.length ? `Near it: ${near.join(', ')}. ` : ''}There are: ${Object.keys(MARKS).join(', ')}.`);
    }
    return MARKS[name];
  };
  const isChild = childCheck(ctx);

  const now = async ped => {
    const [seen, v] = await Promise.all([
      read(ped, Object.values(MARKS).map(hex)),
      calls(['_HOW_DRUNK_IS_PED', '_GET_PED_WETNESS_AMOUNT', '_GET_PED_SWEAT', '_IS_BLOODY', '_IS_DIRTY', 'IS_PED_CUFFED', 'WAS_PED_KNOCKED_OUT'].map(name => ({ name, args: [ped] }))),
    ]);
    return { drunk: round(Number(v[0]) || 0, 2), wet: round(Number(v[1]) || 0, 2), sweat: round(Math.max(0, Number(v[2]) || 0), 2), limp: round(seen.limp ?? 0, 2), marks: (seen.marks ?? []).map(h => MARK_OF.get(u32(h)) ?? h), bloody: !!v[3], dirty: !!v[4], cuffed: !!v[5], knockedOut: !!v[6], simulated: seen.state !== 'verified' };
  };
  const condition = async (ped, { drunk, wet, sweat, limp, marks, clean } = {}) => {
    const want = { drunk: amount(drunk, 'drunk'), wet: amount(wet, 'wet'), sweat: amount(sweat, 'sweat'), limp: amount(limp, 'limp') };
    const packs = marks === undefined || marks === null ? [] : [].concat(marks).map(markOf);
    if (want.drunk > 0 && await isChild(ped)) throw new GtaError('ped.condition({ drunk }): not on a child.');
    const list = [];
    if (clean) list.push(['CLEAR_PED_BLOOD_DAMAGE', ped], ['CLEAR_PED_DAMAGE_DECAL_BY_ZONE', ped, 17, hash('all')], ['CLEAR_PED_ENV_DIRT', ped], ['CLEAR_PED_WETNESS', ped], ['_CLEAR_PED_SWEAT', ped]);
    if (want.drunk !== undefined) list.push(want.drunk ? ['_SET_PED_DRUNKNESS', ped, true, want.drunk] : ['_RESET_PED_DRUNKNESS', ped]);
    if (want.wet !== undefined) list.push(...(want.wet ? [['_SET_PED_WETNESS_AMOUNT', ped, want.wet], ['_SET_PED_HAIR_WETNESS', ped, want.wet], ['_SET_OUTFIT_WETNESS_LEVEL', ped, want.wet]] : [['CLEAR_PED_WETNESS', ped], ['_SET_PED_HAIR_WETNESS', ped, 0]]));
    if (want.sweat !== undefined) list.push(want.sweat ? ['SET_PED_SWEAT', ped, want.sweat] : ['_CLEAR_PED_SWEAT', ped]);
    if (want.limp !== undefined) list.push(['_FAKE_SET_PED_LOCO_INJURED', ped, want.limp > 0, want.limp || 1]);
    for (const p of packs) list.push(['APPLY_PED_DAMAGE_PACK', ped, p, 1, 1]);
    if (list.length) await calls(list.map(([name, ...args]) => ({ name, args })));
    const asked = Object.entries(want).filter(([, v]) => v !== undefined);
    const wrong = s => [
      ...asked.filter(([k, v]) => Math.abs(s[k] - v) > 0.15).map(([k, v]) => `${k} reads ${s[k]}, not ${v}`),
      ...packs.filter(p => !s.marks.some(m => m === (MARK_OF.get(p) ?? hex(p)))).filter(p => MARK_OF.has(p)).map(p => `"${MARK_OF.get(p)}" is not on them`),
      ...(clean && !packs.length && (s.marks.length || s.bloody) ? ['something is still on them'] : []),
    ];
    let s = await now(ped);
    // Marks are drawn at the end of a frame, and the rest settles within a few.
    for (let i = 0; i < 12 && list.length && !s.simulated && wrong(s).length; i++) { await sleep(60); s = await now(ped); }
    const { simulated, ...out } = s, bad = list.length ? wrong(s) : [];
    return { ...out, state: simulated ? (list.length ? 'dispatched' : 'partial') : bad.length ? 'partial' : 'verified', ...(bad.length && !simulated ? { reason: bad.join('; ') } : {}) };
  };

  const walkNow = async ped => { const s = await read(ped), h = u32(s.walk); return { style: h ? WALK_OF.get(h) ?? hex(h) : 'normal', hash: h, seen: s.state === 'verified', limp: s.limp }; };
  const walkStyle = async (ped, style) => {
    const before = await walkNow(ped);
    if (style === undefined) return { style: before.style, state: before.seen ? 'verified' : 'partial' };
    if (Array.isArray(style) || (style && typeof style === 'object')) throw new GtaError('ped.walkStyle(style) says how they walk, as a word: "sneaking", "zombie", "swagger". To send them somewhere: ped.goTo(where).');
    const said = String(style ?? 'normal').toLowerCase().trim().replace(/ walk(ing)?$/, '');
    if (style === null || said === 'normal' || said === 'usual') {
      const old = before.hash ? [{ name: '_REMOVE_MOTION_TYPE_ASSET', args: [before.hash, ped] }] : [];
      await calls([{ name: '_CLEAR_PED_DESIRED_LOCO_MOTION_TYPE', args: [ped] }, ...old]);
      if (before.limp || Number(await call1('_HOW_DRUNK_IS_PED', ped)) > 0) await condition(ped, { limp: 0, drunk: 0 });
      let s = await walkNow(ped);
      for (let i = 0; i < 6 && s.seen && s.hash; i++) { await sleep(60); s = await walkNow(ped); }
      return { style: s.style, was: before.style, state: !s.seen ? 'dispatched' : s.hash ? 'partial' : 'verified' };
    }
    const cond = AS_CONDITION[said];
    if (cond) { const c = await condition(ped, cond), key = Object.keys(cond)[0]; return { style: said, was: before.style, [key]: c[key], state: c.state, ...(c.reason ? { reason: c.reason } : {}) }; }
    const name = WALKS[said] !== undefined ? said : WALK_WORDS[said], type = name ? hash(WALKS[name]) : /^0x[0-9a-f]{1,8}$/.test(said) ? Number(said) >>> 0 : hash(said.replace(/ /g, '_'));
    if (name && ['drugged'].includes(name) && await isChild(ped)) throw new GtaError(`ped.walkStyle("${style}"): not on a child.`);
    await call1('_REQUEST_PED_VIA_MOTION_TYPE_ASSET', type, ped);
    // A walk the game has can take long to load on a busy computer. Only one that is not for everybody, or not on the
    // list, is given up after three seconds: for those, not loading is the game's answer.
    const known = name || Object.values(WALKS).includes(said), certain = known && !['relaxed', 'drugged', 'bored', 'in heels', 'shocked'].includes(name), until = Date.now() + (certain ? 15000 : 3000);
    let loaded = false;
    while (!(loaded = !!await call1('HAS_MOTION_TYPE_ASSET_LOADED', type, ped)) && before.seen && Date.now() < until) await sleep(100);
    if (!loaded && before.seen) {
      if (certain) return { style: before.style, state: 'failed', reason: `the "${name ?? said}" walk did not load within 15 seconds: ask again` };
      return { style: before.style, state: 'unsupported', reason: known ? `the game has no "${name ?? said}" walk for this person${['relaxed', 'drugged', 'bored'].includes(name) ? ' (only for the player)' : ['in heels', 'shocked'].includes(name) ? ' (only for some women)' : ''}` : `no such way of walking. There are: ${[...Object.keys(WALKS), 'drunk', 'limping'].join(', ')}` };
    }
    await call1('_SET_PED_DESIRED_LOCO_MOTION_TYPE', ped, type);
    let s = await walkNow(ped);
    for (let i = 0; i < 6 && s.seen && s.hash !== type; i++) { await sleep(60); s = await walkNow(ped); }
    return { style: s.seen ? s.style : name ?? said, was: before.style, state: !s.seen ? 'dispatched' : s.hash === type ? 'verified' : 'partial', ...(s.seen && s.hash !== type ? { reason: `they walk "${s.style}": something else keeps that` } : {}) };
  };

  // How high the head is above the hips: about half a metre on someone upright, near nothing on someone lying down.
  const lying = async ped => { const b = (await ped.bones(['SKEL_Head', 'SKEL_Pelvis']).catch(() => null))?.bones ?? []; return b.length === 2 ? Math.abs(b[0].pos[2] - b[1].pos[2]) < 0.3 : null; };
  // ped.hold freezes someone and keeps them from falling, and getting up needs both. They stay where they are afterwards.
  const isHeld = async ped => !!await call1('_IS_ENTITY_FROZEN', ped);
  const loosen = ped => [['FREEZE_ENTITY_POSITION', ped, false], ['SET_PED_CAN_RAGDOLL', ped, true], ['SET_PED_CAN_RAGDOLL_FROM_PLAYER_IMPACT', ped, true], ['CLEAR_RAGDOLL_BLOCKING_FLAGS', ped, 17]];
  const wake = (ped, held) => [...(held ? loosen(ped) : []), ['_REMOVE_KNOCKED_OUT_STATE', ped], ['TASK_STAND_STILL', ped, held ? -1 : 5000]];
  const jobOf = async ped => 'knockout-' + String(await handleOf(ped)).slice(-8), HEALTH_BACK = [['-health', 400], ['-health2', 4500]];
  const healthy = new Map();  // what someone's health was before they were knocked out
  const knockOut = async (ped, { seconds } = {}) => {
    if (seconds !== undefined && !(seconds >= 1 && seconds <= 3600)) throw new GtaError('ped.knockOut({ seconds }): 1 to 3600, or nothing for until ped.wakeUp().');
    const key = String(await handleOf(ped)), health = Number(await call1('GET_ENTITY_HEALTH', ped)), held = await isHeld(ped);
    if (await call1('IS_ENTITY_DEAD', ped)) return { knockedOut: false, lying: true, state: 'failed', reason: 'they are dead' };
    if (await isChild(ped)) throw new GtaError('ped.knockOut: not a child.');
    if (health > 20) healthy.set(key, health);
    await call1('TASK_KNOCKED_OUT', ped, -1, true);
    let out = false, down = null;
    for (let i = 0; i < 30; i++) { await sleep(120); out = !!await call1('WAS_PED_KNOCKED_OUT', ped); down = await lying(ped); if (out && down !== false) break; }
    // The game leaves them with 10 health, and then the least bump kills them. They keep what they had.
    if (out && health > 20) await call1('SET_ENTITY_HEALTH', ped, Math.round(health), 0);
    if (seconds) {
      // Waking up leaves them with half their health, at times once more when they are on their feet: the rest comes back after either.
      const job = await jobOf(ped), ms = Math.round(seconds * 1000), awake = globals.cond.native(['WAS_PED_KNOCKED_OUT', ped], '==', false);
      await globals.game.every(500, [['DOES_ENTITY_EXIST', ped]], { for: ms, name: job, onStop: wake(ped, held) });
      for (const [name, heldMs] of HEALTH_BACK) await globals.game.when(awake, { then: [['SET_ENTITY_HEALTH', ped, Math.round(healthy.get(key) ?? 100), 0]], heldMs, for: ms + 20000, name: job + name });
    }
    return { knockedOut: out, lying: down, ...(seconds ? { seconds } : {}), state: out && down ? 'verified' : 'partial', ...(out ? {} : { reason: 'the game does not call them knocked out (in a vehicle, or held by a script?)' }) };
  };
  const wakeUp = async ped => {
    const key = String(await handleOf(ped)), job = await jobOf(ped), run = list => calls(list.map(([name, ...args]) => ({ name, args })));
    const health = healthy.get(key) ?? Math.max(100, Number(await call1('GET_ENTITY_HEALTH', ped)));
    for (const j of ['', ...HEALTH_BACK.map(b => b[0])]) await globals.game.stopJob(job + j).catch(() => {});
    await run(wake(ped, await isHeld(ped)));
    healthy.delete(key);
    let out = true, down = true;
    for (let i = 0; i < 45; i++) { await sleep(200); out = !!await call1('WAS_PED_KNOCKED_OUT', ped); down = await lying(ped); if (!out && down === false) break; }
    // The game leaves them with half their health, and sets that again while they get up: so theirs comes back last.
    let has = 0;
    for (let i = 0; i < 6 && Math.abs(has - health) > 1; i++) { await call1('SET_ENTITY_HEALTH', ped, Math.round(health), 0); await sleep(120); has = Number(await call1('GET_ENTITY_HEALTH', ped)); }
    const ok = !out && !down;
    return { knockedOut: out, lying: down, health: has, state: ok ? 'verified' : 'partial', ...(ok ? {} : { reason: out ? 'the game still calls them knocked out' : 'still on the ground after nine seconds' }) };
  };
  const ragdoll = async (ped, { seconds = 2, up = 0, toward, kmh = 0 } = {}) => {
    if (!(seconds >= 0.2 && seconds <= 60)) throw new GtaError('ped.ragdoll({ seconds }): 0.2 to 60.');
    if (![up, kmh].every(v => Number.isFinite(v) && Math.abs(v) <= 400)) throw new GtaError('ped.ragdoll: up and kmh are km/h, at most 400.');
    const ms = Math.round(seconds * 1000), held = await isHeld(ped);
    if (held) { await calls(loosen(ped).map(([name, ...args]) => ({ name, args }))); await sleep(50); }
    const taken = await call1('_REQUEST_RAGDOLL_FOR_PED', ped, { struct: { 0: ['hash', 'relax'], 4: ['i32', ms], 8: ['i32', ms] }, size: 128 });
    let on = false;
    for (let i = 0; i < 15 && !(on = !!await call1('IS_PED_RAGDOLL', ped)); i++) await sleep(40);
    if (on && (up || kmh)) {
      const from = await ped.pos(), to = toward !== undefined ? await point(toward) : null, h = to ? null : await ped.heading() * Math.PI / 180;
      const d = to ? [to[0] - from[0], to[1] - from[1]] : [-Math.sin(h), Math.cos(h)], len = Math.hypot(...d) || 1;
      await call1('SET_ENTITY_VELOCITY', ped, [d[0] / len * kmh / 3.6, d[1] / len * kmh / 3.6, up / 3.6]);
    }
    if (held) await call1('TASK_STAND_STILL', ped, -1);  // for when they are up again
    return { ragdoll: on, seconds, state: on ? 'verified' : 'failed', ...(on ? {} : { reason: (taken?.value ?? taken) ? 'the game took it but they did not fall' : 'the game refused it (in a vehicle, or not allowed to fall?)' }) };
  };
  const cuff = async (ped, asked = true) => {
    const on = onOff(asked, 'ped.cuff', GtaError);
    await call1(on ? '_CUFF_PED' : 'UNCUFF_PED', ped);
    if (!on) await call1('SET_ENABLE_HANDCUFFS', ped, false, false);
    let cuffed = !on;
    for (let i = 0; i < 10 && cuffed !== !!on; i++) { await sleep(60); cuffed = !!await call1('IS_PED_CUFFED', ped); }
    return { cuffed, state: cuffed === !!on ? 'verified' : 'partial', ...(cuffed === !!on ? {} : { reason: `the game says they are ${cuffed ? 'still' : 'not'} cuffed` }) };
  };

  const each = async (group, f) => { const out = await Promise.all(group.members.map(f)); return { count: out.length, ...out[0], state: out.every(r => r.state === 'verified') ? 'verified' : 'partial' }; };
  const into = { condition, walkStyle, knockOut, wakeUp, ragdoll, cuff };
  return { into: {
    Ped: {
      async condition({ drunk, wet, sweat, limp, marks, clean } = {}) { return await condition(this, { drunk, wet, sweat, limp, marks, clean }); },
      async walkStyle(style) { return await walkStyle(this, style); },
      async knockOut({ seconds } = {}) { return await knockOut(this, { seconds }); },
      async wakeUp() { return await wakeUp(this); },
      async ragdoll({ seconds = 2, up = 0, toward, kmh = 0 } = {}) { return await ragdoll(this, { seconds, up, toward, kmh }); },
      async cuff(on = true) { return await cuff(this, on); },
    },
    Group: Object.fromEntries(Object.entries(into).map(([name, f]) => [name, { async [name](...args) { return await each(this, p => f(p, ...args)); } }[name]])),
  } };
}

const WHO = 'const [x, y, z] = await me.pos(), p = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00", { at: [x + 3, y + 1, z], hold: true }); try { ';
const END = ' } finally { await p.delete(); }';
export const checks = [
  { name: 'a wrong mark, amount or walk says what there is', in: ['sim', 'game'], changes: true, code: `
      const why = f => f().then(() => "accepted", e => e.message);
      const a = await why(() => me.condition({ marks: "lipstick" })), b = await why(() => me.condition({ drunk: 3 })), c = await why(() => me.walkStyle([1, 2, 3])), d = await why(() => me.knockOut({ seconds: 0 }));
      log(a.slice(0, 120), b, c, d);
      return a.includes("covered in blood") && b.includes("0 to 1") && c.includes("ped.goTo") && d.includes("1 to 3600")` },
  { name: 'game: drunk, wet, sweating, limping, and all of it off again', in: ['game'], changes: true, code: WHO + `
      const a = await p.condition({ drunk: 0.8, wet: 1, sweat: 0.6, limp: 0.5 }), b = await p.condition(), c = await p.condition({ drunk: 0, limp: 0, clean: true });
      log(a, b, c);
      return a.state === "verified" && b.drunk > 0.6 && b.limp === 0.5 && c.state === "verified" && c.drunk === 0 && c.limp === 0 && c.wet < 0.05` + END },
  { name: 'game: every mark is taken, read by name and washed off', in: ['game'], changes: true, code: WHO + `
      const names = ${JSON.stringify(Object.keys(MARKS))}, bad = [];
      for (const m of names) { const r = await p.condition({ clean: true, marks: m }); if (r.state !== "verified" || !r.marks.includes(m)) bad.push([m, r.marks, r.reason]); }
      const two = await p.condition({ clean: true, marks: ["black eye", "nosebleed"] }), off = await p.condition({ clean: true });
      log(bad, two, off);
      return !bad.length && two.marks.includes("beaten up") && two.marks.includes("bloody nose") && off.state === "verified" && !off.marks.length` + END },
  { name: 'game: ways of walking are taken and read, one the person does not have is told, null takes it off', in: ['game'], changes: true, code: WHO + `
      const bad = []; for (const w of ["sneaking", "zombie", "swagger", "dazed", "blinded", "balancing", "tired", "scared"]) { const r = await p.walkStyle(w); if (r.state !== "verified" || r.style !== w) bad.push([w, r]); }
      const none = await p.walkStyle("drugged"), odd = await p.walkStyle("moonwalk"), drunk = await p.walkStyle("very drunk"), off = await p.walkStyle(null), now = await p.walkStyle(), c = await p.condition();
      log(bad, none, odd, drunk, off, now, c);
      return !bad.length && none.state === "unsupported" && /only for the player/.test(none.reason) && odd.state === "unsupported" && /There are/.test(odd.reason) && drunk.state === "verified" && drunk.drunk === 1 && off.state === "verified" && now.style === "normal" && c.drunk === 0` + END },
  { name: 'game: knocked out and up again, by hand and after a time', in: ['game'], changes: true, code: WHO + `
      const h = await p.health(), a = await p.knockOut(), b = await p.wakeUp(), h2 = await p.health(), c = await p.knockOut({ seconds: 2 });
      let up = null; for (let i = 0; i < 24 && !up; i++) { await sleep(500); const s = await p.condition(); if (!s.knockedOut) { const q = await p.bones(["SKEL_Head", "SKEL_Pelvis"]); if (q.bones[0].pos[2] - q.bones[1].pos[2] > 0.35) up = i / 2; } }
      log(h, a, b, h2, c, up);
      return a.state === "verified" && b.state === "verified" && Math.abs(h2 - h) < 5 && c.state === "verified" && up !== null && await (async () => { await sleep(2500); return Math.abs(await p.health() - h) < 5; })()` + END },
  { name: 'game: limp, thrown into the air, and cuffed', in: ['game'], changes: true, code: WHO + `
      const a = await p.ragdoll({ seconds: 1 }); await sleep(4000);
      const z0 = (await p.pos())[2], b = await p.ragdoll({ seconds: 1, up: 30 }); let top = 0; for (let i = 0; i < 10; i++) { top = Math.max(top, (await p.pos())[2] - z0); await sleep(80); }
      const c = await p.cuff(), d = (await p.condition()).cuffed, e = await p.cuff(false);
      log(a, b, top, c, d, e);
      return a.state === "verified" && b.state === "verified" && top > 1 && c.state === "verified" && d && e.state === "verified"` + END },
];
