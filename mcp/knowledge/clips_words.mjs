// The words people use for what the game names otherwise. Each line is one meaning: any of its words finds the others.
// Only everyday words whose counterpart is really a word in the game's dictionary names; ranking needs no list.
const SAME = [
  'phone telephone mobile smartphone cellphone', 'sofa couch settee', 'smoke cigarette cigar blunt vape', 'sleep nap asleep sleeping bed', 'lying lie lay laying',
  'man male guy men boy', 'woman female lady women girl', 'talk conversation converse chat speak', 'scared afraid fear panic cower', 'angry mad furious agitated',
  'hug embrace', 'gun pistol handgun', 'rifle longarm', 'drunk tipsy wasted', 'photo picture selfie camera', 'swim swimming', 'gym workout exercise workoutbench',
  'greet greeting wave hello', 'clap applaud applause', 'cry sob weeping grieving', 'surrender handsup', 'run jog sprint', 'laptop computer', 'bike bicycle cycling', 'motorbike motorcycle',
  'boat ship', 'helicopter heli chopper', 'pushup pushups pressup', 'pullup pullups chinup', 'throw toss', 'pickup lift grab', 'injured hurt wounded', 'read book magazine reading',
  'argue argument arguing', 'fight fighting melee brawl', 'handshake shakehands', 'stool barstool', 'write writing', 'clean cleaning wipe', 'fish fishing', 'sunbathe sunbathing tan',
  'puke vomit', 'happy cheerful', 'sad depressed', 'bored boredom', 'waiting wait', 'coffee mug', 'beer bottle', 'food eat eating', 'child kid', 'police cop', 'dance dancing dancer',
].map(l => l.split(' '));
export const stem = w => w.length < 5 ? w.replace(/([^s])s$/, '$1') : w.replace(/(?:([^aeiou])\1)?(?:ing|ed)$/, (m, c) => c || '').replace(/(?<=[^s])s$/, '').replace(/(?<=..[^aeiou])e$/, '');

// By the stem of a word: "cigarettes" finds what "cigarette" does.
export const OTHER = new Map();
for (const l of SAME) for (const w of l) OTHER.set(stem(w), [...new Set([...(OTHER.get(stem(w)) || []), ...l.filter(x => x !== w)])]);

// Words that say nothing about the clip, and verbs that only carry the noun after them ("play the piano", "hold a phone").
export const STOP = new Set('a an the and or of to at on in with for by from into onto his her their its my your our some someone something while is are be being who that this it as animation animations anim anims clip clips'.split(' '));
export const LIGHT = new Set('play playing do doing make making use using have having take taking get getting go going hold holding put putting give giving let start keep keeping person people ped character somebody two both couple together me you him us them everybody everyone'.split(' '));
