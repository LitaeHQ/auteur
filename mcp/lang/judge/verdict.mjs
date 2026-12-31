// A short verdict on a take: what is right, what is wrong, where in the picture and what repairs it, and one question
// for whoever can see the picture about all that no measure decides. Without the game, so a take can be judged again.
import { bestReading, expected } from './sentence.mjs';
import { measure, decide, LIMITS } from './decide.mjs';
import { repairOf, otherKind } from './repair.mjs';
import { sheet } from './pixels.mjs';
import { thingNamed } from '../../knowledge/thing_names.mjs';

// Of what is taken for granted: what is worth a question when the measure stands on the line.
const WORTH = new Set(['uncovered', 'lit', 'whole', 'natural', 'complete']);
const ORDER = 'present is count complete lens posed grounded solid upright natural smooth steady clean'.split(' ');
const r2 = v => Math.round(v * 100) / 100;

export function judged(T, load, sentence, { limits = LIMITS } = {}) {
  const m = measure(T, load, limits, { about: true }), fits = said => decide(m, said.claims).reduce((n, r) => n + (r.verdict === 'yes' ? 1 : r.verdict === 'no' ? -20 : 0), 0);
  const said = sentence ? bestReading(sentence, T.cast, fits) : { claims: [], notJudged: [] }, moving = T.frames.length > 1;
  const claims = said.claims.concat(expected(T.cast, said.claims, { fuller: true, moving }).filter(c => !(c.kind === 'clean' && !T.hud) && !(c.kind === 'steady' && !moving)).map((c, i) => ({ ...c, id: said.claims.length + i })));
  return { m, claims, said, results: decide(m, claims) };
}

// answers: { [number of the item]: 'yes' | 'no', broken: text } from the eye that looked.
export function verdictOf({ m, claims, said, results }, sentence, answers = null) {
  const T = m.take, of = r => claims.find(c => c.id === r.id), missing = new Set(results.filter(r => r.kind === 'present' && r.verdict === 'no').map(r => of(r).who));
  // What is not there is one mistake, not eight; and what the camera is inside of is not also cut off.
  const lens = new Set(results.filter(r => r.kind === 'lens' && r.verdict === 'no').map(r => of(r).who));
  const bad = results.filter(r => r.verdict === 'no' && !(r.kind !== 'present' && missing.has(of(r).who) && of(r).who) && !(r.kind === 'whole' && lens.has(of(r).who)));
  bad.sort((a, b) => !!a.assumed - !!b.assumed || (ORDER.indexOf(a.kind) + 99) % 99 - (ORDER.indexOf(b.kind) + 99) % 99);
  const wrong = bad.map(r => item(m, r, of(r), claims)), items = asks(results, of, said, m);
  // A word of what somebody or something is, "police" of "a police car", belongs to the one whose name it stands in.
  const named = q => (q.who || []).map(k => ({ what: q.text, repair: otherKind(k, { take: T, claims }) || undefined }));
  if (answers) {
    for (const q of items) { const a = String(answers[q.n] ?? '').trim(); q.answer = /^(y|true|1|right)/i.test(a) ? 'yes' : /^(n|false|0|wrong)/i.test(a) ? 'no' : null; q.saw = a.replace(/^(?:no|false|wrong)\b[\s:,.;-]*/i, ''); }
    for (const q of items) if (q.answer === 'no') { const why = q.saw ? `seen by eye: ${q.saw}` : 'seen by eye', of_ = (q.ids || []).map(id => claims.find(c => c.id === id)); if (of_.length) for (const c of of_) wrong.push({ ...item(m, { ...results.find(r => r.id === c.id), verdict: 'no', why }, c, claims), by: 'eye' }); else for (const x of q.who ? named(q) : q.things?.length ? q.things.map(w => ({ what: `a ${w}`, repair: repairOf({ kind: 'thing', why }, { kind: 'thing', thing: w }, { take: T, m, claims }) || undefined })) : [{ what: q.text }]) wrong.push({ ...x, why, by: 'eye' }); }
    if (answers.broken && !/^(no|none|nothing|false)?[.]?$/i.test(String(answers.broken).trim())) wrong.push({ what: String(answers.broken), why: 'seen by eye', by: 'eye' });
  }
  const open = items.filter(q => !q.answer), right = results.filter(r => r.verdict === 'yes' && !r.assumed).map(r => r.claim).concat(items.filter(q => q.answer === 'yes').map(q => q.text));
  // Something is wrong already: what the sentence says and nobody has decided yet is asked all the same, so that all of it
  // is repaired at once. Doubts about what nobody asked for wait until then.
  const said_ = !wrong.length ? open : open.filter(q => !(q.ids || []).some(id => claims.find(c => c.id === id)?.assumed) && !wrong.some(w => w.what === q.text));
  return { verdict: wrong.length ? 'wrong' : open.length ? 'look' : 'right', right: [...new Set(right)].filter(t => !wrong.some(w => w.what === t)), wrong, ...(said_.length ? { ask: { question: ask(sentence, said_, T), items: said_ } } : {}) };
}
function item(m, r, c, claims) {
  const f = m.frames[r.frame ?? 0], k = c.who, box = k && f ? f.who[k]?.shape?.box || f.who[k]?.box : null, fix = repairOf(r, c, { take: m.take, m, claims });
  return { what: r.claim, why: r.why, ...(box ? { where: box.map(r2) } : {}), ...(m.frames.length > 1 && f ? { atS: f.atS } : {}), ...(fix ? { repair: { ...fix, ...(c.assumed ? { assumed: true } : {}) } } : {}) };
}
// "man 2" says nothing to who looks at a picture: which one that is does. Of several of a kind it is said from the left.
function shownAs(m) {
  const names = Object.keys(m.take.cast), f = m.frames[0], out = {}, mid = k => { const b = f.who[k]?.shape?.box || f.who[k]?.box; return b ? (b[0] + b[2]) / 2 : 9; };
  for (const k of names) { const w = /^(.+) \d+$/.exec(k)?.[1]; if (!w) continue; const all = names.filter(n => n.startsWith(w + ' ') && /^\d+$/.test(n.slice(w.length + 1)) && !m.take.cast[n].aside && mid(n) < 9).sort((a, b) => mid(a) - mid(b)), i = all.indexOf(k); if (all.length > 1 && i >= 0) out[k] = i === 0 ? `the ${w} on the left` : i === all.length - 1 ? `the ${w} on the right` : all.length === 3 ? `the ${w} in the middle` : `the ${['', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh'][i]} ${w} from the left`; }
  return text => Object.keys(out).sort((a, b) => b.length - a.length).reduce((t, k) => t.replace(new RegExp(`\\b${k}\\b`, 'g'), out[k]), text);
}
function asks(results, of, said, m) {
  const out = [], shown = shownAs(m), add = (text, o = {}) => { if (out.length < 7 && !out.some(q => q.text === text)) out.push({ n: out.length + 1, text, ...o }); };
  // Words nothing was made of say something of the picture as a whole: the sentence itself is the question then. But "an
  // old man", "a striped umbrella": a word that stands in somebody's name is asked of them alone.
  const venues = new Set(said.claims.map(c => c.venue)), words = said.notJudged.filter(w => !venues.has(w) && !/^(of|on|in|at|to|and|with|for|up|down|by|from|over|i|you|his|her|then|just|some)$/.test(w));
  const named = said.claims.filter(c => c.kind === 'present' && c.who && !c.negate && !c.unsure), has = (c, w) => c.text.toLowerCase().split(/[^a-z0-9'-]+/).includes(w), loose = words.filter(w => !named.some(c => has(c, w)));
  if (loose.length || (said.notJudged.length && !said.claims.length)) add(`all of the sentence holds, also "${loose.join(', ') || said.notJudged.join(', ')}"`, { whole: true, things: loose.filter(w => thingNamed(w) && !said.claims.some(c => c.thing === w)) });
  for (const c of named) { const its = words.filter(w => has(c, w)); if (its.length) { const who = named.filter(d => d.text === c.text).map(d => d.who); add(who.length > 1 ? `the ${who[0].replace(/ \d+$/, '')}s are ${c.text}` : c.text.replace(/^(?:the|his|her|their) /, 'a '), { who, words: its }); } }
  // One question about all of whom the same is said.
  const open = results.filter(r => r.verdict === 'cannot tell'), rest = r => { const c = of(r); return c.who ? `${c.kind}|${r.claim.replace(c.who, '')}` : `${c.kind}|${r.claim}`; };
  for (const r of open) {
    const c = of(r); if (r.assumed) { if (WORTH.has(r.kind) && !/one picture|too few|too dark to look|not measured|could not be read|too short/.test(r.why)) add(shown(r.claim), { ids: [r.id] }); continue; }
    if ((c.kind === 'does' && c.eyes && words.length) || (['present', 'is'].includes(c.kind) && words.some(w => has(c, w))) || (c.kind === 'is' && named.some(d => d.who === c.who && words.some(w => has(d, w))))) continue;
    const same = open.filter(q => !q.assumed && of(q).who && rest(q) === rest(r)), all = c.who && same.length > 1 && r.claim.startsWith(c.who) ? same : [r], text = all.length > 1 ? `${all.map(q => shown(of(q).who)).join(' and ')}${r.claim.slice(c.who.length)}` : shown(r.claim);
    add(text, { ids: all.map(q => q.id), ...(['light', 'world', 'setting', 'ground', 'water', 'alone', 'count', 'camera'].includes(c.kind) ? { whole: true } : {}) });
  }
  return out;
}
const ask = (sentence, items, T) => `${T.frames.length > 1 ? 'The pictures are moments of one clip, in order. ' : ''}It should show: "${sentence}". For each: yes, or no and what there is instead. ${items.map(q => `${q.n}. ${q.text}?`).join(' ')} And is anything plainly broken: floating, sunk in, inside something else, parts missing?`;

// The smallest picture that answers it: cut to those it is about, one frame, or six in order for a clip.
export function eyePicture({ m, claims }, items) {
  const about = new Set(items.flatMap(q => (q.who || []).concat((q.ids || []).flatMap(id => { const c = claims.find(c => c.id === id); return c ? [c.who, c.with, ...(c.others || []), ...(c.all || [])] : []; }))).filter(k => k && m.take.cast[k])), whole = items.some(q => q.whole) || !about.size;
  const n = m.frames.length, list = n === 1 ? [m.frames[0]] : Array.from({ length: Math.min(6, n) }, (_, i) => m.frames[Math.round(i * (n - 1) / (Math.min(6, n) - 1))]);
  let box = [0, 0, 1, 1]; if (!whole) {
    const b = list.flatMap(f => [...about].map(k => f.who[k]?.shape?.box || f.who[k]?.box)).filter(Boolean);
    if (b.length) { const l = Math.min(...b.map(x => x[0])), t = Math.min(...b.map(x => x[1])), r = Math.max(...b.map(x => x[2])), d = Math.max(...b.map(x => x[3])), pad = 0.12 * Math.max(r - l, d - t) + 0.02, w = Math.max(0.3, r - l + 2 * pad), h = Math.max(0.4, d - t + 2 * pad), cx = (l + r) / 2, cy = (t + d) / 2; const slide = (c, s) => { const a = Math.min(Math.max(0, c - s / 2), Math.max(0, 1 - s)); return [a, Math.min(1, a + s)]; }; const [x0, x1] = slide(cx, w), [y0, y1] = slide(cy, h); box = [x0, y0, x1, y1]; }
  }
  const pics = list.map(f => crop(m.pic(f.file), box)); return { ...sheet(pics.map(picture => ({ picture })), { columns: n === 1 ? 1 : 3, tileWidth: n === 1 ? 640 : 340 }), box: box.map(r2), frames: list.map(f => f.atS) };
}
function crop(d, [l, t, r, b]) {
  const x0 = Math.floor(l * d.width), y0 = Math.floor(t * d.height), w = Math.max(8, Math.floor((r - l) * d.width)), h = Math.max(8, Math.floor((b - t) * d.height)), px = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h && y0 + y < d.height; y++) for (let x = 0; x < w && x0 + x < d.width; x++) { const i = ((y0 + y) * d.width + x0 + x) * d.channels, k = (y * w + x) * 3; px[k] = d.px[i]; px[k + 1] = d.px[i + 1]; px[k + 2] = d.px[i + 2]; }
  return { width: w, height: h, channels: 3, px };
}
