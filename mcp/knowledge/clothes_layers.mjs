// Which clothes lie over which, from the skin outward, and what the parts of a body are called.
//
// The numbers only order kinds of one family against each other. Where two families meet (a shirt and trousers, trousers and
// boots) either may lie on top, and only what shows through in the middle of the other is wrong.
import { joaat } from '../natives.mjs';

const TOP = { bras: 1, basetops: 1, lingerie: 1, swimsuit: 1, tanktops: 2, tshirts: 3, shirts: 4, dress: 4, fullbody: 4, sweatshirts: 5, hoodies: 5, vests: 6, gilets: 7, jackets: 8, coats: 9, armortorso: 10 };
const LEG = { undies: 1, basebottoms: 2, socks: 2, pants: 4, shorts: 4, skirts: 5 };
const HANGS = 5;  // from this level on a top is never tucked in
const HEAD = { hair: 1, haircaps: 2, bandanas: 3, hats: 5, helmets: 6 };
const FAMILIES = { top: TOP, leg: LEG, head: HEAD };
const LOOSE = { boots: 'foot', shoes: 'foot', gloves: 'hand', neckwear: 'neck', wraps: 'neck', aprons: 'apron', suspenders: 'strap', backpacks: 'bag', bagstraps: 'bag', holstersshoulder: 'strap', beltbuckles: 'belt', beltattachments: 'belt', masks: 'face' };
// The parts of the body itself, which the game keeps in the same list. It leaves out what clothes cover; what it does draw
// must not come through them, and nothing can be pushed below it.
const SKIN = [0x3817131D, 0x44925BFD, joaat('heads') >>> 0];  // trunk and arms, legs and feet, head and neck
const plain = category => String(category || '').replace(/^(alt|proxy)(?=[a-z])/, '');

// { family, level } of a category ("jackets"), or null for what is no cloth (rings, eyes) and is not looked at.
export function layerOf(category) {
  const c = plain(category);
  if (c === 'skin') return { family: 'skin', level: 0 };
  for (const [family, levels] of Object.entries(FAMILIES)) if (c in levels) return { family, level: levels[c] };
  return c in LOOSE ? { family: LOOSE[c], level: 0 } : null;
}
// Two of one family, the one of them right under the other.
export const lies = (a, b) => { const A = layerOf(a), B = layerOf(b); return !!A && !!B && A.family === B.family && A.level < B.level && ['top', 'leg'].includes(A.family); };
// Bags, and belts with pouches on them, keep their shape: one of the two is lifted, nothing is pushed in.
export const hangs = (a, b) => layerOf(b)?.family === 'bag' || [a, b].some(c => layerOf(c)?.family === 'belt');
// Straps and pouches: nowhere far from an edge.
export const slim = (a, b) => [a, b].some(c => ['bag', 'belt', 'strap'].includes(layerOf(c)?.family));
// What it means that a is seen on top of b: 'wrong', 'either' or null (as it should be).
export function seenOver(a, b) {
  const A = layerOf(a), B = layerOf(b);
  if (!A || !B) return null;
  if (A.family === 'skin' || B.family === 'skin') return A.family === 'skin' && ['top', 'leg', 'foot'].includes(B.family) ? 'wrong' : null;
  // A bag hangs over everything a body is dressed in.
  if (A.family === 'bag' || B.family === 'bag') return B.family === 'bag' && ['top', 'leg'].includes(A.family) ? 'wrong' : null;
  // So does what hangs on a belt; only a buckle lies under a shirt as well.
  if (plain(b) === 'beltattachments') return ['top', 'leg'].includes(A.family) ? 'wrong' : null;
  if (plain(a) === 'beltattachments') return null;
  // A hoodie, a jacket, a robe hang over the trousers; a T-shirt or a shirt can be tucked in.
  if (B.family === 'leg' && A.family === 'top' && A.level >= HANGS) return null;
  if (A.family === 'leg' && B.family === 'top' && B.level >= HANGS) return 'wrong';
  if (A.family !== B.family) return A.family === 'head' && A.level < 2 || B.family === 'head' && B.level < 2 ? null : 'either';
  return A.level < B.level ? 'wrong' : null;
}

const BONES = [['SKEL_Head', 'head'], ['SKEL_Neck1', 'neck'], ['SKEL_Spine5', 'chest'], ['SKEL_Spine3', 'waist'], ['SKEL_Spine1', 'belly'], ['SKEL_Pelvis', 'hips'],
  ['SKEL_L_UpperArm', 'left shoulder'], ['SKEL_R_UpperArm', 'right shoulder'], ['SKEL_L_Forearm', 'left elbow'], ['SKEL_R_Forearm', 'right elbow'], ['SKEL_L_Hand', 'left wrist'], ['SKEL_R_Hand', 'right wrist'],
  ['SKEL_L_Thigh', 'left hip'], ['SKEL_R_Thigh', 'right hip'], ['SKEL_L_Calf', 'left knee'], ['SKEL_R_Calf', 'right knee'], ['SKEL_L_Foot', 'left ankle'], ['SKEL_R_Foot', 'right ankle']];
export const MARKS = BONES.map(([bone, name]) => ({ hash: joaat(bone) >>> 0, name }));

// The game keeps a category as the hash of its name: 0xB7174333 -> "tshirts". Kinds that are no cloth stay null.
const NAMED = new Map([...Object.values(FAMILIES).flatMap(f => Object.keys(f)), ...Object.keys(LOOSE)].flatMap(n => ['', 'alt', 'proxy'].map(p => [joaat(p + n) >>> 0, n])));
export const categoryOf = hash => NAMED.get(Number(hash) >>> 0) || (SKIN.includes(Number(hash) >>> 0) ? 'skin' : null);
