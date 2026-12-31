// Does help bring along how the game behaves, for a request that runs into it? Without a game:
//
//   node tools/check/check-behavior.mjs            the requests the facts were worked on with
//   node tools/check/check-behavior.mjs --all      the held-back ones too: only to measure, never to work on the facts with
//   node tools/check/check-behavior.mjs "a request"   what one request gets
import { facts } from '../../mcp/knowledge/behavior.mjs';
import { FRESH, HELD_BACK, LAST, LOOKED_AT, WITHOUT } from '../../mcp/knowledge/behavior_asks.mjs';
import * as K from '../../mcp/knowledge/index.mjs';

const brought = text => facts().filter(f => text.includes(f.say)).map(f => f.name);
const args = process.argv.slice(2), own = args.filter(a => !a.startsWith('--'));
if (own.length) {
  for (const q of own) console.log(K.orient(q).text);
  process.exit();
}
let longest = 0;
const measure = (title, list) => {
  let right = 0, more = 0;
  console.log(`\n${title}`);
  for (const [q, name] of list) {
    const text = K.orient(q).text, names = brought(text);
    longest = Math.max(longest, text.length);
    right += names.includes(name); more += names.filter(n => n !== name).length;
    console.log(`  ${names.includes(name) ? 'yes' : 'NO '}  ${q}  [${name}]${names.some(n => n !== name) ? `  also: ${names.filter(n => n !== name).join(', ')}` : ''}`);
  }
  console.log(`  ${right} of ${list.length} answers hold the fact, ${more} other facts came along`);
};
measure('Looked at', LOOKED_AT);
if (args.includes('--all')) { measure('Held back (read once, then three misses were repaired)', HELD_BACK); measure('Fresh (read once, then six were repaired)', FRESH); measure('Last (read once, nothing repaired after it)', LAST); }
const noisy = WITHOUT.map(q => [q, brought(K.orient(q).text)]).filter(([, n]) => n.length);
console.log(`\nRequests that run into nothing: ${noisy.length} of ${WITHOUT.length} got a fact${noisy.map(([q, n]) => `\n  ${q}  ${n.join(', ')}`).join('')}`);
console.log(`Longest answer: ${longest} characters`);
process.exit();
