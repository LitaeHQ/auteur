// What a face shows: a mood that stays, a short expression over it, and the list of both. The mood and the clip are
// read back from the ped's own face component (addon: engine.face).
import { getDictClips } from '../../knowledge/clips_index.mjs';
import { joaatExact } from '../method_names.mjs';

// The game's moods, asked for as "mood" + name (its facial request list, and the words its scripts use).
const MOODS = ('normal happy angry furious sad scared panic nervous agitated concerned cautious curious contented excited brave bored disgust approving disapproving judgy awkwardsmile ' +
  'wtf shocked concentration sleeping tired exhausted semiconscious dazed knockout dead sick injuredmedium injuredextreme angryinjured eyeirritation cower underfire ' +
  'drunkmild drunkmedium drunkextreme high stoned tweaker flirtymedium flirtyhigh talking dancinglow dancinglowcool dancingmedium dancinghigh dancinghighcool dancingheadbanging ' +
  'exertionmedium exertionextreme exercisenormal exercisecardioexertion exerciselift exercisemusclerelax exercisemusclecontraction meditation windy aiming aimingleft aimingright aimingextreme ' +
  'scopinglefteye scopingrighteye meleemedium grapple struggle electrocuted drowning deaddrowning panicunderwater swimmingsurface swimmingsubmerged eyesclosednoreactions zero').split(' ');
const ANIMAL_MOODS = 'normal angry happy excited stressed agitated panic stalking submissive sleeping tired exhausted injuredmedium knockout dead'.split(' ');
const MOOD_WORDS = {
  neutral: 'normal', calm: 'normal', relaxed: 'contented', content: 'contented', smiling: 'happy', smile: 'happy', joyful: 'happy', cheerful: 'happy', mad: 'angry', rage: 'furious', enraged: 'furious', crying: 'sad', upset: 'sad',
  afraid: 'scared', frightened: 'scared', fear: 'scared', terrified: 'panic', panicking: 'panic', worried: 'concerned', anxious: 'nervous', suspicious: 'cautious', disgusted: 'disgust', focused: 'concentration', focus: 'concentration', thinking: 'concentration',
  asleep: 'sleeping', sleep: 'sleeping', sleepy: 'tired', 'eyes closed': 'eyesclosednoreactions', unconscious: 'knockout', 'knocked out': 'knockout', hurt: 'injuredmedium', pain: 'injuredmedium', 'in pain': 'injuredmedium', injured: 'injuredmedium', wounded: 'injuredmedium',
  drunk: 'drunkmedium', tipsy: 'drunkmild', wasted: 'drunkextreme', flirty: 'flirtymedium', seductive: 'flirtyhigh', dancing: 'dancingmedium', headbanging: 'dancingheadbanging', 'out of breath': 'exertionextreme', breathless: 'exertionextreme', straining: 'exertionmedium',
  annoyed: 'agitated', irritated: 'agitated', surprised: 'shocked', confused: 'wtf', awkward: 'awkwardsmile', judging: 'judgy', ill: 'sick', stressed: 'stressed', aggressive: 'angry', proud: 'approving',
};
// Moods the rest of the body can show as well: arms held close, a hand on the chest, a heavy walk. The game's emotional
// presets (165 in data/emotional_presets.zmt, these known by name), which it takes for people standing and walking.
const IN_BODY = {
  happy: 'interaction_happy', angry: 'default_angry', furious: 'default_furious', sad: 'default_sad', scared: 'default_scared', panic: 'default_panic', nervous: 'default_nervous', concerned: 'default_anxious', agitated: 'default_agitated', cautious: 'default_cautious', curious: 'default_curious', excited: 'default_excited',
  brave: 'default_brave', tired: 'default_tired', exhausted: 'default_exhausted', shocked: 'default_shocked', wtf: 'default_wtf', drunkmild: 'drunk_tipsy', drunkmedium: 'drunk_medium', drunkextreme: 'drunk_extreme', cower: 'hostage_cower',
};
// Words people use, and the clips that show it, best first (without the game's prefix and number).
const LOOKS = {
  smile: ['smileopen', 'smile', 'opensmile', 'closedsmile'], 'closed smile': ['smile', 'closedsmile'], grin: ['opensmilebig', 'smileopen'], 'big smile': ['opensmilebig', 'smileopen'], smirk: ['smirk'], smug: ['smirk'], laugh: ['laughinghigh', 'excited', 'cheer', 'opensmilebig'],
  cheer: ['cheer', 'excited'], excited: ['excited', 'excitedhigh'], wink: ['wink'], kiss: ['kiss', 'puckerkiss', 'kissyface'], 'open kiss': ['openkiss'], 'duck face': ['duckface', 'ducklip', 'puckerkiss'], pout: ['poutylips', 'ducklip', 'pursedlipsasymml', 'pursedlipsfunnel'], 'blow a kiss': ['puckerkiss', 'lipblow'],
  'tongue out': ['tongueout'], 'bite lip': ['lipbite', 'smilebitelip'], 'bite tongue': ['smilebitetongue', 'bitingtongue'], 'lick lips': ['liplick'], 'show teeth': ['showgrill', 'stbareteeth', 'gritteeth'], 'grit teeth': ['gritteeth'], 'clench jaw': ['jawclench'],
  angry: ['angrylong', 'fakeangry', 'angry'], sneer: ['sneer', 'snarl'], snarl: ['snarl', 'sneer'], annoyed: ['annoyed'], frown: ['browsfurrow', 'disapproving'], sad: ['sad', 'browssad'], cry: ['sad', 'closedeyescrying', 'crying', 'browssad'], scared: ['surprisedscared', 'scaredmouthopen'],
  scream: ['panic', 'panicmouthopen'], gasp: ['surprisedmild', 'shocked', 'appalled'], surprised: ['surprisedmild', 'surprisedhappy'], 'happily surprised': ['surprisedhappy'], shocked: ['shocked', 'appalled'], appalled: ['appalled'], disgusted: ['disgustlong', 'disgust', 'gross'],
  pain: ['painmedium', 'painwincemedium'], wince: ['painwincemedium', 'painwincemild'], agony: ['painextreme'], flinch: ['flinchstartled', 'flinch'], relieved: ['relief'], content: ['contented'], approving: ['approving'], disapproving: ['disapproving'], judging: ['judgy'], curious: ['curiouslong', 'curious'],
  'raise an eyebrow': ['browupl', 'browupr'], 'raise eyebrows': ['browsup', 'browsupeyeswide'], squint: ['squint', 'eyesquint', 'browsnervoussquint'], 'eyes wide': ['eyeswide', 'browsupeyeswide'], 'eyes closed': ['closedeyes'], yawn: ['yawnlong', 'yawnmedium'], 'poker face': ['stoic', 'batemanface'],
  flirty: ['flirtymedium', 'flirtyhigh'], leer: ['leerlong', 'leer'], talk: ['talking'], chew: ['chewingmouthclose', 'chewingmouthclosedr'], swallow: ['swallow', 'gulp'], gulp: ['gulp', 'swallow'], choke: ['choke'], cough: ['choke'], sniff: ['sniffling', 'sniff'], 'puff cheeks': ['cheekspuffmedium', 'cheekspuffhigh'],
  sick: ['feelingsick'], vomit: ['vomitingpuke', 'feelingsick'], pant: ['heavybreathing', 'breathing', 'breath'], 'open mouth': ['mouthopen'], 'purse lips': ['pursedlipsfunnel', 'lippress'], sing: ['mouthopenandclose', 'talking'], die: ['die', 'paindeath'],
};
const LOOK_WORDS = {
  smiling: 'smile', grinning: 'grin', beam: 'big smile', laughing: 'laugh', chuckle: 'laugh', giggle: 'laugh', cheering: 'cheer', winking: 'wink', kissing: 'kiss', pucker: 'kiss', pouting: 'pout', 'stick out tongue': 'tongue out', 'stick tongue out': 'tongue out', 'biting lip': 'bite lip', 'lip bite': 'bite lip', 'licking lips': 'lick lips',
  'bare teeth': 'show teeth', mad: 'angry', furious: 'angry', frowning: 'frown', sadness: 'sad', crying: 'cry', weep: 'cry', afraid: 'scared', fear: 'scared', frightened: 'scared', shout: 'scream', yell: 'scream', screaming: 'scream', surprise: 'surprised', amazed: 'surprised', shock: 'shocked', horrified: 'appalled',
  disgust: 'disgusted', gross: 'disgusted', eww: 'disgusted', ouch: 'pain', hurt: 'pain', wincing: 'wince', startled: 'flinch', relief: 'relieved', sigh: 'relieved', thinking: 'curious', think: 'curious', hmm: 'curious', suspicious: 'squint', 'raised eyebrow': 'raise an eyebrow', 'raise eyebrow': 'raise an eyebrow',
  'close eyes': 'eyes closed', yawning: 'yawn', stoic: 'poker face', neutral: 'poker face', flirt: 'flirty', talking: 'talk', speak: 'talk', chewing: 'chew', coughing: 'cough', sneeze: 'sniff', panting: 'pant', 'out of breath': 'pant', singing: 'sing', disapprove: 'disapproving', approve: 'approving', nauseous: 'sick', throw: 'vomit', puke: 'vomit',
};
// Which clip sets fit whom: their own first, then those that work on them too (men's clips work on women and the other way round).
const H = 'face@face_human@', SETS = ['selfies@loop', 'oneshots', 'moods@layering', 'faceposes', 'items@vomiting@loop@puke'];
const FITS = { jason: ['jason', 'gen_male', 'gen_female'], lucia: ['lucia', 'gen_female', 'gen_male'], gen_male: ['gen_male', 'jason', 'gen_female'], gen_female: ['gen_female', 'lucia', 'gen_male', 'jason'], gen_child: ['gen_child'], gen_baby: ['gen_baby'] };
const BODIES = new Map([['jason@base', 'jason'], ['lucia@base', 'lucia'], ['gen_male@base', 'gen_male'], ['gen_male@moods@base', 'gen_male'], ['gen_female@moods@base', 'gen_female'], ['gen_female@base', 'gen_female'], ['gen_child@base', 'gen_child'], ['gen_baby@base', 'gen_baby']]
  .map(([g, body]) => [joaatExact('facials@' + g) >>> 0, body]));
// Animals: the face set each has (read in game from one of every kind, 2026-12-23), and whose clips a kind without its own can use.
const ANIMALS = new Map(Object.entries({ '0x3CEDA2F4': 'frog', '0xDA76D5C2': 'rooster', '0x511C54C7': 'dog', '0x6228B9F3': 'rat', '0xEB4554D7': 'bear', '0x80EDDE2E': 'boar', '0x527BCA2C': 'tiger', '0x7DD5F953': 'cattle', '0x57565A3D': 'chimpanzee', '0x054537EA': 'coyote', '0x1364F3B5': 'deer',
  '0xE24513A9': 'alligator', '0xF3ED2AF2': 'sheep', '0x6FC756E0': 'horse', '0x5B2B67E0': 'monkey', '0x0D8D1699': 'opossum', '0xC0BDC69B': 'rabbit', '0x25326B7C': 'raccoon', '0x82C87705': 'monitor', '0x723B77AE': 'snake', '0x688ACA11': 'fish' }).map(([h, kind]) => [Number(h), kind]));
const OWN_CLIPS = ['fox', 'dolphin', 'whale', 'bat', 'squirrel', 'nutria'];
const NAMED = new Map([...new Set([...MOODS, ...ANIMAL_MOODS, ...Object.values(MOOD_WORDS)])].map(m => [joaatExact('mood' + m) >>> 0, m]));

const glue = s => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
// A clip's plain name: "gm_os_angry_long_01" is "angrylong"; and whether it is a loop, or only the way in or out of one.
function plain(clip) {
  const parts = clip.toLowerCase().split('_').filter(Boolean), out = [];
  if (/^(gm|gf|ja|lu|gc|gb|mt|mk)$/.test(parts[0])) parts.shift();
  if (parts[0] === 'os') parts.shift();
  let loop = false, edge = false, part = false;
  for (const p of parts) {
    if (/^\d+[a-z]?$/.test(p)) continue;
    if (p === 'loop') { loop = true; continue; }
    if (p === 'enter' || p === 'exit') { edge = true; continue; }
    if (p === 'm' || p === 'u') { part = true; continue; }     // the mouth alone, the upper face alone
    out.push(p);
  }
  return { word: out.join('').replace(/^smoke/, 'smoke'), loop, edge, part };
}
const cache = new Map();
function clipsFor(body) {
  if (!cache.has(body)) {
    const dicts = FITS[body] ? FITS[body].flatMap((who, rank) => SETS.map(s => [`${H}${who}@${s}`, rank])) : [[`face@face_creatures@gestures@${body}`, 0]];
    cache.set(body, dicts.flatMap(([dict, rank]) => (getDictClips(dict)?.clips ?? []).map(c => ({ dict, rank, clip: c.clip, seconds: c.duration, ...plain(c.clip) }))));
  }
  return cache.get(body);
}
function choose(body, what, seconds) {
  const all = clipsFor(body).filter(c => !c.edge), said = String(what).toLowerCase().trim(), exact = all.find(c => c.clip === said);
  if (exact) return exact;
  const word = LOOKS[said] ? said : LOOK_WORDS[said], names = word ? LOOKS[word] : [glue(said)];
  for (const n of [...names, ...(word ? [glue(said)] : [])]) {
    const hits = all.filter(c => c.word === n);
    // Whole faces before halves, their own before others', then the one nearest the asked time (or simply the longest up to 6 s).
    if (hits.length) return hits.sort((a, b) => a.part - b.part || a.rank - b.rank || Math.abs((seconds ?? 6) - a.seconds) - Math.abs((seconds ?? 6) - b.seconds))[0];
  }
  const part = glue(word ?? said);
  return part.length > 2 ? all.filter(c => c.word.includes(part)).sort((a, b) => a.word.length - b.word.length || a.rank - b.rank)[0] ?? null : null;
}

// Whose clips fit: the game says which face set someone has. A few kinds of animal share a set and have clips of their own.
const u32 = h => (h === null || h === undefined ? 0 : Number(BigInt.asUintN(32, BigInt(h)))) >>> 0;
async function faceSet(ped, group) {
  const animal = ANIMALS.get(u32(group));
  if (!animal) return BODIES.get(u32(group)) ?? 'gen_male';
  const kind = /^cr[a-z]*_([a-z]+)/.exec(String((await ped.info().catch(() => ({}))).name ?? ''))?.[1];
  return OWN_CLIPS.includes(kind) ? kind : animal;
}
// The clip of an expression for someone, by their face's group (face.read): { dict, clip, seconds }, or null. face_hold.mjs asks too.
export const faceClip = async (ped, group, what) => choose(await faceSet(ped, group), what);

export const api = [
  { name: 'Ped.mood',
    knows: [{ name: "moods hardly show", with: ['Ped.expression'], when: "mood led; mood|scared 'look|'face|'portrait|'expression -sleep -'birthday -'anniversary",
      say: 'A mood does not show on the face reliably: "angry" did in four of eight tries. Where the face has to be seen, hold it: ped.holdFace({ clip: an expression, phase }) or its channels (brows, squint, jaw, smile), and look at it with shot().' }],
    sig: 'ped.mood(mood, { seconds, body = true, force = false } = {})  |  ped.mood()  |  ped.mood(null)', returns: '{ mood, was?, body, state }', changes: 'ped', subject: ['ped', 'player'], required: ['state'],
    tags: ['face', 'facial', 'emotion', 'expression', 'look angry', 'look happy', 'look scared', 'smile', 'sad', 'cry', 'asleep', 'eyes closed', 'drunk face', 'mood', 'feeling'],
    summary: 'The mood someone shows, in the face and, for about twenty moods, in how they stand and walk (body: true in the result; { body: false } for the face alone), read back from them: "happy", "angry", "sad", "scared", "sleeping" (eyes closed), "drunk", "in pain", "flirty", ... (anim.faces() lists all). It stays until ped.mood(null), or for { seconds }. With nothing it says the mood they are in. Animals have moods too ("angry", "happy", "sleeping", "stalking"). For a moment\'s expression (a smirk, a wink, a kiss) use ped.expression. people.mood(mood) does a whole group.',
    example: 'const p = await spawn.ped("a_f_x_aa_activewear_casual_mixed_mid_00", { hold: true }); return await p.mood("happy")' },
  { name: 'Ped.expression', sig: 'ped.expression(what, { seconds, over = false } = {})', returns: '{ expression, clip, dict, seconds, state }', changes: 'ped', subject: ['ped', 'player'], required: ['state'],
    tags: ['face', 'facial', 'smirk', 'wink', 'kiss', 'laugh', 'yawn', 'gasp', 'surprised', 'grin', 'frown', 'tongue out', 'pull a face', 'grimace', 'bark', 'roar', 'face animation', 'react'],
    summary: 'A short expression over the mood: "smile", "smirk", "wink", "laugh", "kiss", "yawn", "surprised", "scream", "tongue out", "raise an eyebrow", ... (anim.faces(words) lists them), or a face clip\'s own name, or { dict, clip } (what anim.load gives for a face of your own). It plays once, and the small looks the game pulls by itself do not end it; { over: true } keeps it from giving way to their speech too. { seconds } repeats it that long. An animal can "bark", "howl", "growl", "roar", "sniff", as its kind has. people.expression(what) does a whole group.',
    example: 'const p = await spawn.ped("a_f_x_aa_activewear_casual_mixed_mid_00", { hold: true }); return await p.expression("wink")' },
  { name: 'anim.faces', sig: 'anim.faces(words?, { of: ped } = {})', returns: '{ moods: [name], expressions: [name], clips? }', tags: ['face', 'facial', 'list expressions', 'moods', 'emotions', 'which faces'],
    summary: 'Every mood (for ped.mood) and expression (for ped.expression) there is, or those with these words, then with the clips too. of: a ped, for what fits them (an animal\'s own).',
    example: 'return await anim.faces("smile")' },
];

export function install({ op, call1, calls, sleep, handleOf, GtaError, Ped, globals }) {
  const read = async ped => await op('face.read', { entity: await handleOf(ped) });
  const bodyOf = async ped => await faceSet(ped, (await read(ped)).group);
  const words = body => (FITS[body] ? Object.keys(LOOKS).filter(k => choose(body, k)) : [...new Set(clipsFor(body).filter(c => !c.edge).map(c => c.word))]);
  const tellMood = h => (u32(h) ? NAMED.get(u32(h)) ?? '0x' + u32(h).toString(16).toUpperCase().padStart(8, '0') : null);
  // The body's part: asked for before the face, whose own mood then stands over the one that comes with it.
  const bodyShows = async (ped, preset) => {
    if (!preset) { await call1('_PED_CLEAR_LOCO_MOTION', ped); return false; }
    const h = joaatExact(preset) >>> 0;
    await calls([{ name: '_REQUEST_PED_EMOTIONAL_PRESET', args: [ped, h] }, { name: '_PED_EMOTIONAL_PRESET_LOCO_MOTION', args: [ped, h, 0, -1, 4] }]);
    for (let i = 0; i < 6; i++) { const r = await op('person.read', { entity: await handleOf(ped) }).catch(() => null); if (!r || r.state !== 'verified') return null; if (u32(r.feeling) === h) return true; await sleep(i < 4 ? 15 : 100); }
    return false;
  };
  const setMood = async (ped, mood, { seconds, body = true, force = false } = {}) => {
    if (mood === undefined) { const now = await read(ped); return { mood: tellMood(now.mood) ?? 'normal', state: 'verified' }; }
    const entity = await handleOf(ped), job = 'mood-' + String(entity).slice(-8);
    if (mood === null) { const before = await read(ped); await bodyShows(ped, null); const r = await op('face.mood', { entity, clear: true }, { timeout: 12000 }); return { mood: tellMood(r.mood) ?? 'normal', was: tellMood(before.mood) ?? 'normal', state: r.state }; }
    const said = String(mood).toLowerCase().trim(), name = /^0x[0-9a-f]+$/.test(said) ? said : MOOD_WORDS[said] ?? glue(said).replace(/^mood/, '');
    if (/flirty/.test(name) && /child|baby/.test(await bodyOf(ped))) throw new GtaError(`ped.mood("${mood}"): not on a child.`);
    const known = MOODS.includes(name) || NAMED.has(u32('0x' + joaatExact('mood' + name).toString(16))) || name.startsWith('0x');
    const near = () => { const hits = [...new Set([...Object.keys(MOOD_WORDS), ...MOODS])].filter(m => glue(m).includes(name.slice(0, 4))); return hits.length ? `Near it: ${hits.slice(0, 8).join(', ')}.` : 'anim.faces() lists them.'; };
    const [before, kindOf] = await Promise.all([read(ped), bodyOf(ped)]), shown = FITS[kindOf] ? await bodyShows(ped, body ? IN_BODY[name] : null) : false;
    let r;
    try { r = await op('face.mood', { entity, mood: name.startsWith('0x') ? name : 'mood' + name, rank: force ? 6 : 4, ...(known ? { waitMs: 5000 } : {}) }, { timeout: 12000 }); } catch (e) {  // one the game knows gets time: a busy computer is slow to show it
      if (!/no such mood/.test(e.message)) throw e;
      // Asking for one that does not exist takes the old one off the face: it goes back.
      if (before.mood) { const old = tellMood(before.mood); await op('face.mood', { entity, mood: before.mood, rank: 4 }).catch(() => {}); if (body && FITS[await bodyOf(ped).catch(() => null)]) await bodyShows(ped, IN_BODY[old] ?? null).catch(() => {}); }
      const kind = await bodyOf(ped).catch(() => null);
      throw new GtaError(`ped.mood("${mood}"): ${known ? `this kind of face has no such mood.${FITS[kind] ? '' : ` An animal's: ${ANIMAL_MOODS.join(', ')}.`}` : `the game has no such mood. ${near()}`}`);
    }
    if (seconds > 0) await globals.game.every(500, [['DOES_ENTITY_EXIST', ped]], { for: Math.round(seconds * 1000), name: job, onStop: [['_CLEAR_PLAYER_FACIAL_MOOD', ped], ['_PED_CLEAR_LOCO_MOTION', ped]] });
    else await globals.game.stopJob(job).catch(() => {});
    return { mood: tellMood(r.mood), was: tellMood(before.mood) ?? 'normal', body: !!shown, ...(seconds > 0 ? { seconds } : {}), state: r.state };
  };
  const express = async (ped, what, { seconds, over = false } = {}) => {
    const own = what && typeof what === 'object' && what.dict && what.clip ? what : null;  // a clip of one's own, as anim.load gives it, or any pair
    if (!own && (typeof what !== 'string' || !what.trim())) throw new GtaError('ped.expression(what): a word such as "smile", "wink", "yawn". anim.faces() lists them.');
    if (seconds !== undefined && !(seconds > 0 && seconds <= 600)) throw new GtaError('ped.expression(what, { seconds }): more than 0, at most 600.');
    const body = await bodyOf(ped), c = own ? { dict: own.dict, clip: own.clip, seconds: own.seconds ?? getDictClips(own.dict)?.clips.find(x => x.clip === own.clip)?.duration ?? 2 } : choose(body, what, seconds);
    if (!c) throw new GtaError(`ped.expression("${what}"): ${clipsFor(body).length ? `no such expression for them. There are: ${words(body).slice(0, 60).join(', ')}.` : FITS[body] ? 'the list of the game\'s clips is not on this PC yet (node mcp/knowledge/build.mjs).' : `the game has no face clips for this kind of animal (${body}); ped.mood works.`}`);
    await globals.anim.dictionary(c.dict, 'load');
    const entity = await handleOf(ped), lasts = seconds ?? c.seconds, again = lasts > c.seconds + 0.05;
    if (again && over) throw new GtaError(`ped.expression(what, { over }): a repeated clip can be ended by the game. This one is ${c.seconds} s: ask for at most that, or make a longer one with anim.load.`);
    // The script call gives rank 1, which any other clip ends; the game was seen to give its own small looks 9, and speech has 10. The repeats
    // below come from the native, which only knows 1, so a first clip of a higher rank would keep them off.
    const r = await op('face.play', { entity, dict: c.dict, clip: c.clip, rank: over ? 20 : 10, ...(again ? { stands: 1 } : {}) });
    // Longer than the clip: it is asked for again just before it ends, inside the game.
    if (again) await globals.game.every(Math.max(200, Math.round(c.seconds * 1000) - 120), [['PLAY_FACIAL_ANIM', ped, { joaat: c.clip }, { joaat: c.dict }]], { for: Math.max(1, Math.round((lasts - c.seconds) * 1000)), name: 'face-' + String(entity).slice(-8) });
    return { expression: own ? c.clip : what, clip: c.clip, dict: c.dict, seconds: Math.round(lasts * 100) / 100, state: r.state };
  };
  const each = async (group, f) => { const out = []; for (const p of group.members) out.push(await f(p)); return { count: out.length, ...out[0], state: out.every(r => r.state === 'verified') ? 'verified' : 'partial' }; };
  return { into: {
    Ped: {
      async mood(mood, { seconds, body, force } = {}) { return await setMood(this, mood, { seconds, body, force }); },
      async expression(what, options) { return await express(this, what, options); },
    },
    Group: {
      async mood(mood, { seconds, body, force } = {}) { return await each(this, p => setMood(p, mood, { seconds, body, force })); },
      async expression(what, options) { return await each(this, p => express(p, what, options)); },
    },
    anim: {
      async faces(query, { of } = {}) {
        if (of !== undefined && !(of instanceof Ped)) throw new GtaError('anim.faces: of is a person or an animal of the game, whose faces are listed.');
        const body = of instanceof Ped ? await bodyOf(of) : 'gen_female', human = !!FITS[body], q = glue(query ?? '');
        const has = s => glue(s).includes(q), moods = human ? MOODS : ANIMAL_MOODS;
        const clips = q ? clipsFor(body).filter(c => !c.edge && (c.word.includes(q) || c.clip.includes(q) || (LOOKS[LOOK_WORDS[query] ?? query] ?? []).includes(c.word))) : [];
        return {
          moods: [...new Set([...moods.filter(has), ...(q ? Object.keys(MOOD_WORDS).filter(has).map(w => MOOD_WORDS[w]).filter(m => moods.includes(m)) : [])])],
          expressions: words(body).filter(has),
          ...(q ? { clips: clips.slice(0, 40).map(c => ({ clip: c.clip, dict: c.dict, seconds: c.seconds })) } : { note: 'also words close to these ("mad", "terrified", "giggle"); anim.faces(words) lists the clips behind them' }),
        };
      },
    },
  } };
}

export const checks = [
  { name: 'a wrong mood or expression says what there is', in: ['sim', 'game'], changes: true, code: `
      const all = await anim.faces(), smile = await anim.faces("smile");
      const no = await me.expression("xyzzy").then(() => "accepted", e => e.message), long = await me.expression("smile", { seconds: 0 }).then(() => "accepted", e => e.message);
      log(all.moods.length, all.expressions.length, smile, no.slice(0, 200));
      return all.moods.length > 60 && all.moods.includes("sleeping") && /There are: .*smile|not on this PC/.test(no) && long.includes("at most 600")` },
  { name: 'a mood is taken, read and cleared', in: ['sim', 'game'], changes: true, code: `
      const p = await spawn.ped("a_f_x_aa_activewear_casual_mixed_mid_00", { hold: true });
      try {
        const a = await p.mood("mad"), b = await p.mood(), c = await p.mood("asleep"), d = await p.mood(null), e = await p.mood();
        log(a, b, c, d, e);
        return a.mood === "angry" && b.mood === "angry" && a.was === "normal" && c.mood === "sleeping" && c.was === "angry" && d.was === "sleeping" && e.mood !== "sleeping" && [a, c, d].every(r => r.state === "verified");
      } finally { await p.delete(); }` },
  { name: 'game: a mood for a while, one the game does not have, an expression held, an animal', in: ['game'], changes: true, code: `
      const [x, y, z] = await me.pos(), p = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00", { hold: true, at: [x + 2, y, z] }), dog = await spawn.ped("crm_dog_shepherdgerman_m_00", { hold: true, at: [x, y + 2, z] });
      try {
        const a = await p.mood("happy", { seconds: 1 }); await sleep(2000);
        const later = await p.mood(), bad = await p.mood("nonsense").then(() => "accepted", e => e.message);
        const wink = await p.expression("wink"), kept = await p.expression("yawn", { seconds: 5 });
        const inBody = await p.mood("scared"), faceOnly = await p.mood("sad", { body: false });
        const angry = await dog.mood("angry"), howl = await dog.expression("howl"), not = await dog.mood("flirty").then(() => "accepted", e => e.message);
        log(a, later, bad, wink, kept, inBody, faceOnly, angry, howl, not);
        return inBody.mood === "scared" && inBody.body === true && faceOnly.mood === "sad" && faceOnly.body === false && a.mood === "happy" && later.mood !== "happy" && bad.includes("no such mood") && wink.state === "verified" && /wink/.test(wink.clip) && kept.seconds === 5 && angry.mood === "angry" && /howl/.test(howl.clip) && howl.state === "verified" && not.includes("An animal's");
      } finally { await p.delete(); await dog.delete(); }` },
];
