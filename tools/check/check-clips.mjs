// Holds the clip catalogue against the running game: whether the game has the dictionaries the catalogue lists and lacks
// those it calls absent, and, for a random sample over all groups, whether the clip is there with the length we claim.
//   node tools/check/check-clips.mjs [--sample 220] [--new-since <older catalogue.json>] [--seed 1]
// --new-since takes the sample only from dictionaries an older catalogue lacks. Needs a running game (AUTEUR_PIPE).
// The game has no call for a clip's length, so the clip is played and its phase read against the game's clock.
import fs from 'node:fs';
import { LanguageHost } from '../../mcp/lang/host.mjs';
import { open } from '../../mcp/knowledge/clips_format.mjs';
import { dataFor } from '../../mcp/knowledge/build_data.mjs';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const want = Number(arg('sample', 220));
let seed = Number(arg('seed', 1)) || 1;
const random = () => (seed = seed * 48271 % 2147483647) / 2147483647;
const x = open(JSON.parse(fs.readFileSync(dataFor('clips').file, 'utf8'))), older = arg('new-since', null);
const before = new Set(older ? open(JSON.parse(fs.readFileSync(older, 'utf8'))).names : []);
const group = d => d.split('@').slice(0, 2).join('@').replace(/^cin@.*/, 'cin').replace(/^([^@]*)$/, '(plain name)');

// One clip of one dictionary of every group in turn, until there are enough.
const groups = new Map();
x.names.forEach((n, i) => { if (!before.has(n) && x.starts[i + 1] > x.starts[i]) (groups.get(group(n)) ?? groups.set(group(n), []).get(group(n))).push(i); });
const sample = [];
for (let left = true; left && sample.length < want;) {
  left = false;
  for (const [g, list] of groups) {
    if (!list.length || sample.length >= want) continue;
    left = true;
    const i = list.splice(Math.floor(random() * list.length), 1)[0], ids = [];
    for (let k = x.starts[i]; k < x.starts[i + 1]; k++) { const c = x.clip(k); if (c.duration >= 0.4 && ['person', 'unknown'].includes(c.kind) && !/^(ib|prop)_|cam/i.test(c.clip)) ids.push(c); }
    if (ids.length) { const c = ids[Math.floor(random() * ids.length)]; sample.push([x.names[i], c.clip, c.duration, g]); }
  }
}
const host = new LanguageHost();
const run = async (code, s) => { const r = await host.run(code, { timeoutMs: s * 1000 }); if (!r.ok) throw Error(r.error); return r.value; };

// A string of 0 and 1: a long list in an answer is cut, and what is cut off must not read as "no".
const exists = async names => {
  let out = '';
  for (let i = 0; i < names.length; i += 4000) out += await run(`const names = ${JSON.stringify(names.slice(i, i + 4000))}; let out = "";
    for (let i = 0; i < names.length; i += 200) out += (await native.batch(names.slice(i, i + 200).map(n => ["DOES_ANIM_DICT_EXIST", { joaat: n }]))).map(v => v === true || v === 1 ? 1 : v === false || v === 0 ? 0 : "?").join("");
    return out;`, 100);
  if (out.length !== names.length || /[^01]/.test(out)) throw Error(`the game answered for ${out.length} of ${names.length} names`);
  return [...out].map(Number);
};
const listed = x.names.filter(n => !before.has(n)), a = await exists(listed), b = await exists(x.absent);
if (process.argv.includes('--list')) console.log(JSON.stringify(x.absent.filter((_, i) => b[i])));
const lost = listed.filter((_, i) => !a[i]), there = x.absent.filter((_, i) => b[i]);
console.log(`dictionaries the game has: ${listed.length - lost.length} of ${listed.length} listed${older ? ' as new' : ''}${lost.length ? ', not ' + lost.slice(0, 5).join(', ') : ''}; ${there.length} of ${x.absent.length} called absent${there.length ? ', as ' + there.slice(0, 5).join(', ') : ''}`);

// Eight people at once. What did not play or did not fit is played once more by one person alone, who is read longer: a
// start that waited for its dictionary, or a clip so long that its phase hardly moves, says nothing about the clip.
const play = async (jobs, people, readings) => await run(`
  const work = ${JSON.stringify(jobs)}, rows = [], id = n => ({ joaat: n });
  const [px, py, pz] = await me.pos(), peds = [];
  try {
    for (let k = 0; k < ${people}; k++) peds.push(await spawn.ped("cs_cal", { hold: true, at: [px + 4 + 2.5 * (k % 4), py + 4 + 3 * Math.floor(k / 4), pz] }));
    while (work.length) {
      const round = peds.map(ped => ({ ped, job: work.shift() })).filter(q => q.job).map(({ ped, job: [dict, clip, claimed, group] }) => ({ ped, row: { dict, clip, claimed, group }, seen: [] }));
      rows.push(...round.map(q => q.row));
      await Promise.all(round.map(async q => { try { const r = await anim.play(q.ped, q.row.dict, q.row.clip, { durationMs: 8000, blendIn: 0.05 }); q.row.played = r.value?.playing === true; if (!q.row.played) q.row.why = r.reason ?? r.state; } catch (e) { q.row.why = e.message; } }));
      const live = round.filter(q => q.row.played);
      // All of them and the clock in one frame, many times.
      for (let i = 0; live.length && i < ${readings}; i++) {
        const got = (await native.batch([["GET_GAME_TIMER"], ...live.map(q => ["GET_ENTITY_ANIM_CURRENT_TIME", q.ped, id(q.row.dict), id(q.row.clip)])])).map(Number);
        live.forEach((q, k) => q.seen.push([got[0], got[k + 1]])); await sleep(15);
      }
      for (const q of live) {
        // The clip's own pace, from the first moment its phase moved to the last. The game moves some people only every
        // few frames, so a reading in between is an old one. The run ends where the clip turns over or stops.
        const moved = [];
        for (const [i, [t, p]] of q.seen.entries()) { if (!i || p === q.seen[i - 1][1]) continue; if (p < q.seen[i - 1][1] || p >= 1) break; moved.push([t, p]); }
        const [first, last] = [moved[0], moved.at(-1)];
        q.row.measured = moved.length >= 3 ? Math.round((last[0] - first[0]) / (last[1] - first[1])) / 1000 : null; q.row.steps = moved.length;
      }
      await Promise.all(live.map(q => anim.stop(q.ped, q.row.dict, q.row.clip).catch(() => {})));
    }
  } finally { for (const p of peds) await p.delete().catch(() => {}); }
  return rows;`, 170);
let rows = [];
for (let i = 0; i < sample.length; i += 48) rows.push(...await play(sample.slice(i, i + 48), 8, 32));
const off = r => Math.abs(r.measured / r.claimed - 1), fits = r => r.measured && off(r) <= 0.05, again = rows.filter(r => !fits(r));
rows = rows.filter(fits);
for (const r of again) rows.push(...await play([[r.dict, r.clip, r.claimed, r.group]], 1, 90));
const played = rows.filter(r => r.measured), good = rows.filter(fits);
console.log(`sample: ${rows.length} clips in ${new Set(rows.map(r => r.group)).size} groups; played ${played.length}; length within 5% ${good.length} (${again.length} played a second time); median difference ${(100 * (played.map(off).sort((m, n) => m - n)[played.length >> 1] ?? NaN)).toFixed(2)}%`);
for (const r of rows.filter(r => !good.includes(r)).slice(0, 25)) console.log(`  ${r.dict} / ${r.clip}: claimed ${r.claimed} s, ${r.measured ? 'measured ' + r.measured + ' s over ' + r.steps + ' readings' : 'not played: ' + (r.why ?? 'it ended before it was read')}`);
process.exit(lost.length || there.length || good.length < rows.length ? 1 : 0);
