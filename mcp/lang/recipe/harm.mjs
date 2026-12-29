// A script takes nothing from the player that the request does not order: it passes no mission, writes no save, clears no street, gives
// no stars and kills nobody because a sentence only speaks of it ("dont skip this mission", "before the explosion", "after I get five
// stars"). tools/check/check-script-harm.mjs goes over all scripts help can write with words of its own.
const HARMFUL = /\bstory\.(?!status|missions|running|phone|way|find|snapshot|addMoney\((?!-))\w+\(|\bmission\.stop\(|\bgame\.(?:save|restore)\(|\bscene\.back\(|\bworld\.(?:clear|population|explode|fire|brawl)\(|\.delete\(|\blaw\.(?:setWanted|dispatch)\(|\.(?:fight|shoot|kill)\(|\.setHealth\(0\)/;
// What a clause says not to do. "Without" and "no" may be the order itself ("a street without people"), so they count only before a doing word.
const NEGATED = /\b(?:do not|dont|don't|never|no longer|instead of|rather than|personne ne|niemand|nadie|nessuno|ningu[eé]m|nobody (?:should|must|may|can)|no ?one (?:should|must|may|can)|without \w+ing|i (?:might|may|could))\b[^,;.]*/g;
// Named as a moment or as a subject: "the fire", "film it after the stars", "what happens if I ...".
const NAMED = /^(?:and |then )*(?:the|that|this|those|my) \w+(?: \w+)?$|\b(?:before|after|during|since) (?:the|that|this|my) \w+$|\b(?:what (?:happens|would)|tell me (?:about|what|how|if|when|why)|how (?:do|can|to|long|much)|remind me)\b/;
export const doesHarm = code => HARMFUL.test(code);
// The step without what it says not to do; null when nothing is left that could be an order.
export function ordered(step, goal) {
  const left = step.toLowerCase().replace(NEGATED, ' ').replace(/\s+/g, ' ').trim();
  if (left.split(' ').length < 2 && left !== step.trim().toLowerCase() || NAMED.test(left)) return null;
  // "After I get five stars, remind me": what the player does by themselves is waited for, not done for them.
  const start = left.split(' ').slice(0, 4).join(' ').replace(/[^\w ]/g, ''), before = String(goal).toLowerCase().replace(/[^\w ]/g, '').replace(/\s+/g, ' ');
  if (/^(?:i|we) /.test(start) && !/^(?:i|we) (?:want|need|would|wanna|gotta|have to|like)\b/.test(start) && new RegExp(`\\b(?:after|before|when|whenever|once|until|if|while|every time|each time|as soon as) ${start}`).test(before)) return null;
  return left;
}
