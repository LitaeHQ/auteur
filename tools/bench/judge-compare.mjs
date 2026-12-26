// How often is vision.judge right? Compares what it decides on recorded takes with how each take was made (the truth)
// and with verdicts of somebody who saw only the pictures.
//
//   node tools/bench/judge-compare.mjs --set <truth.json> [--takes <dir>] [--verdicts <form.json>…] [--part tune|test] [--out <report.json>] [--shard 1/4]
//   node tools/bench/judge-compare.mjs --merge <report.json>… [--verdicts …]        reports of shards put together
//
// truth.json: { scenes: [{ id, item?, sentence, kind, right, how, part }] }. id is the take's folder, item its number in the
// blind set, kind the claim the scene is about, right whether the scene shows the sentence, part "tune" for scenes the
// limits were set on. A form is a list of { item, overall, claims: [{ text, verdict }] } with yes, no or cannot tell.
// Nothing here changes a take, a form or the truth. A number without its interval says little about sixty scenes, so
// every share has its 95% interval (Wilson).
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { decodePng } from '../../mcp/lang/modules/capture.mjs';
import { claimsOf, expected } from '../../mcp/lang/judge/sentence.mjs';
import { measure, decide, conclude } from '../../mcp/lang/judge/decide.mjs';

export function wilson(k, n, z = 1.96) {
  if (!n) return [0, 1];
  const p = k / n, d = 1 + z * z / n, m = (p + z * z / (2 * n)) / d, w = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d;
  return [Math.max(0, m - w), Math.min(1, m + w)];
}
// pairs: [{ is: yes | no | cannot tell (decided), was: yes | no (what it is held against) }]
export function tally(pairs) {
  const list = pairs.filter(p => p.was === 'yes' || p.was === 'no'), n = list.length, of = (is, was) => list.filter(p => p.is === is && p.was === was).length, share = (k, m) => ({ k, n: m, share: m ? k / m : null, interval: wilson(k, m) });
  const yes = list.filter(p => p.was === 'yes').length, no = n - yes, agree = of('yes', 'yes') + of('no', 'no'), open = of('cannot tell', 'yes') + of('cannot tell', 'no');
  return { n, agree: share(agree, n), agreeOfDecided: share(agree, n - open), falseYes: share(of('yes', 'no'), no), falseNo: share(of('no', 'yes'), yes), cannotTell: share(open, n), leftOut: pairs.length - n };
}
const pct = s => s.share === null ? '-'.padStart(18) : `${String(Math.round(100 * s.share)).padStart(3)}% (${s.k}/${s.n}) ${Math.round(100 * s.interval[0])}-${Math.round(100 * s.interval[1])}`.padStart(22);
export function table(title, groups) {
  const lines = [title, `${''.padEnd(16)}${['agrees', 'of what it decided', 'false yes', 'false no', 'cannot tell'].map(h => h.padStart(22)).join('')}`];
  for (const [name, pairs] of groups) { const t = tally(pairs); if (t.n) lines.push(`${name.slice(0, 15).padEnd(16)}${[t.agree, t.agreeOfDecided, t.falseYes, t.falseNo, t.cannotTell].map(pct).join('')}`); }
  return lines.join('\n');
}
// The claim of a take that its scene is about: by its kind; what is right or wrong there is known.
export const aboutOf = (scene, claims) => { const same = claims.filter(c => c.kind === scene.kind); return same.find(c => !c.assumed) || (scene.about ? same.find(c => c.claim.startsWith(scene.about)) : same[0]) || null; };

function judgeTake(dir, scene) {
  const T = JSON.parse(fs.readFileSync(path.join(dir, 'take.json'), 'utf8')), said = claimsOf(scene.sentence, T.cast);
  const list = said.claims.concat(expected(T.cast, said.claims).map((c, i) => ({ ...c, id: said.claims.length + i })));
  const claims = decide(measure(T, f => decodePng(fs.readFileSync(path.join(dir, f)))), list);
  return { ...conclude(claims, said.notJudged), claims, notJudged: said.notJudged };
}
const word = v => { const s = String(v ?? '').trim().toLowerCase(); return s === 'yes' || s === 'no' ? s : s ? 'cannot tell' : null; };

export function compare(rows, forms = []) {
  const byKind = f => { const g = new Map(); for (const r of rows) { const p = f(r); if (!p) continue; if (!g.has(r.kind)) g.set(r.kind, []); g.get(r.kind).push(p); } return [['all', [...g.values()].flat()], ...[...g].sort((a, b) => a[0].localeCompare(b[0]))]; };
  const out = [], truth = r => r.right ? 'yes' : 'no', about = r => aboutOf(r, r.claims);
  out.push(table('The call against how the scene was made: the claim the scene is about', byKind(r => ({ is: about(r)?.verdict ?? 'cannot tell', was: truth(r) }))));
  out.push(table('The call against how the scene was made: the whole sentence, with what it takes for granted', [['all', rows.map(r => ({ is: r.verdict, was: truth(r) }))], ['right scenes', rows.filter(r => r.right).map(r => ({ is: r.verdict, was: 'yes' }))], ['near misses', rows.filter(r => !r.right).map(r => ({ is: r.verdict, was: 'no' }))]]));
  const pictured = rows.filter(r => about(r)?.basis?.includes('picture')), only = rows.filter(r => about(r) && !about(r).basis?.includes('picture') && about(r).verdict !== 'cannot tell');
  out.push(table('The same claim by what it rests on', [['with picture', pictured.map(r => ({ is: about(r).verdict, was: truth(r) }))], ['game state only', only.map(r => ({ is: about(r).verdict, was: truth(r) }))]]));
  for (const { name, form } of forms) {
    const at = new Map(form.map(f => [f.item, f])), see = r => at.get(r.item);
    const perClaim = new Map(); for (const r of rows) for (const c of r.claims) { const v = word(see(r)?.claims?.find(x => x.text === c.claim)?.verdict); if (!v) continue; if (!perClaim.has(c.kind)) perClaim.set(c.kind, []); perClaim.get(c.kind).push({ is: c.verdict, was: v }); }
    out.push(table(`The call against the blind verdicts of ${name}, claim by claim (what the viewer could not tell is left out)`, [['all', [...perClaim.values()].flat()], ...[...perClaim].sort((a, b) => a[0].localeCompare(b[0]))]));
    out.push(table(`The call against the blind verdicts of ${name}: the whole sentence`, [['all', rows.filter(r => word(see(r)?.overall)).map(r => ({ is: r.verdict, was: word(see(r).overall) }))]]));
    out.push(table(`The blind verdicts of ${name} against how the scene was made: what a viewer sees of the near misses`, byKind(r => word(see(r)?.overall) ? { is: word(see(r).overall), was: truth(r) } : null)));
  }
  return out.join('\n\n');
}

async function main() {
  const { values: o } = parseArgs({ options: { set: { type: 'string' }, takes: { type: 'string' }, verdicts: { type: 'string', multiple: true }, part: { type: 'string' }, out: { type: 'string' }, shard: { type: 'string' }, merge: { type: 'string', multiple: true } } });
  const forms = (o.verdicts || []).map(f => ({ name: path.basename(f, '.json'), form: (x => Array.isArray(x) ? x : x.items)(JSON.parse(fs.readFileSync(f, 'utf8'))) }));
  let rows = [];
  if (o.merge) rows = o.merge.flatMap(f => JSON.parse(fs.readFileSync(f, 'utf8')).rows);
  else {
    if (!o.set) throw Error('--set <truth.json> or --merge <report.json>');
    const [k, n] = (o.shard || '1/1').split('/').map(Number), set = JSON.parse(fs.readFileSync(o.set, 'utf8')), takes = o.takes || set.takes;
    for (const [i, s] of set.scenes.entries()) {
      if (i % n !== k - 1) continue;
      const dir = path.join(takes, s.id); if (!fs.existsSync(path.join(dir, 'take.json'))) { console.log(`${s.id}: no take`); continue; }
      const r = judgeTake(dir, s); rows.push({ ...s, verdict: r.verdict, claims: r.claims, notJudged: r.notJudged });
    }
  }
  if (o.part) rows = rows.filter(r => r.part === o.part);
  if (o.out) fs.writeFileSync(o.out, JSON.stringify({ at: new Date().toISOString(), rows }, null, 1));
  for (const r of rows) { const a = aboutOf(r, r.claims), ok = a?.verdict === (r.right ? 'yes' : 'no'), extra = r.claims.filter(c => c.verdict === 'no' && c !== a); if (!ok || (r.right && extra.length)) console.log(`${r.id} ${r.part || ''} "${r.sentence}" (${r.how}) wanted ${r.right ? 'yes' : 'no'} on ${r.kind}, got ${a?.verdict ?? 'no such claim'}: ${a?.why ?? ''}${extra.length ? ' | also no: ' + extra.map(c => `${c.claim} (${c.why})`).join('; ') : ''}`); }
  console.log(`\n${rows.length} scenes${o.part ? `, part "${o.part}"` : ''}\n\n${compare(rows, forms)}`);
}
if (import.meta.main) main().catch(e => { console.error(e.message); process.exitCode = 1; });
