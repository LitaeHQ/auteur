// node tools/data/survey-effects.mjs   (needs the game; the player goes to the airport's apron)
// Starts every particle effect of the game once and takes it away again: "lasting" (goes on until it is stopped) or "burst"
// (over by itself, or nothing came of it). Adds to mcp/knowledge/data/effects-seen.json, which fx.play and fx.list read.
import fs from 'node:fs';
import path from 'node:path';
import { LanguageHost } from '../../mcp/lang/host.mjs';
import { effects } from '../../mcp/knowledge/effects.mjs';
import { joaat } from '../../mcp/natives.mjs';

const FILE = path.resolve(import.meta.dirname, '..', '..', 'mcp', 'knowledge', 'data', 'effects-seen.json');
const read = () => { try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { return { effects: {} }; } };
const host = new LanguageHost();
const run = async (code, seconds) => { const r = await host.run(code, { timeoutMs: seconds * 1000 }); if (!r.ok) throw new Error(String(r.error).slice(0, 500)); return r.value; };
await run('await law.setWanted(0, { hold: true, seconds: 3000 }); await me.goto([-2822.85, -281.13, 3.71]); await me.setHeading(0); await game.setClock(12, 0); return true', 40);
const t0 = Date.now(), db = read();

{
  // Asked again, fewer at a time, until a round finds no more lasting ones: a start the game had no room for looks like a burst.
  const key = e => e.asset + '/' + e.name, all = effects().filter(e => !e.part).sort((a, b) => (a.asset < b.asset ? -1 : a.asset > b.asset ? 1 : 0));
  let left = all.filter(e => db.effects[key(e)]?.kind !== 'lasting');
  for (const [per, pause] of [[12, 60], [6, 60], [4, 80]]) {
    const before = left.length;
    for (let c = 0; c < left.length; c += 600) {
      const part = left.slice(c, c + 600).map(e => [joaat(e.asset), joaat(e.name)]);
      const got = await run(`
        const list = ${JSON.stringify(part)}, out = [], at = k => [-2849 + (k % 12) * 5, -255, 4];
        const assets = [...new Set(list.map(e => e[0]))]; await native.batch(assets.map(a => ["REQUEST_NAMED_PTFX_ASSET", a]));
        await until(async () => (await native.batch(assets.map(a => ["HAS_NAMED_PTFX_ASSET_LOADED", a]))).every(Boolean), { timeout: 8000 }).catch(() => log("not every file loaded"));
        for (let i = 0; i < list.length; i += ${per}) {
          const b = list.slice(i, i + ${per}), r = await native.batch(b.flatMap((e, k) => [["USE_PARTICLE_FX_ASSET", e[0]], ["_START_PTFX_LOOPED_AT_COORD", e[1], at(k), [0, 0, 0], 1.0, false, false, false, true, 0]]));
          const h = b.map((_, k) => r[k * 2 + 1]), on = h.filter(Boolean); out.push(...h.map(x => (x ? "l" : "b")));
          if (on.length) await native.batch(on.flatMap(x => [["STOP_PARTICLE_FX_LOOPED", x, false], ["REMOVE_PARTICLE_FX", x, false]]));
          await sleep(${pause});
        }
        await native.batch(assets.map(a => ["REMOVE_NAMED_PTFX_ASSET", a])); return out.join("")`, 58);
      [...got].forEach((x, i) => { db.effects[key(left[c + i])] = { kind: x === 'l' ? 'lasting' : 'burst' }; });
      fs.writeFileSync(FILE, JSON.stringify(db));
    }
    left = left.filter(e => db.effects[key(e)].kind !== 'lasting');
    console.log(`${per} at a time: ${before} tried, ${before - left.length} more go on; ${all.length - left.length} of ${all.length} in all, ${Math.round((Date.now() - t0) / 1000)} s`);
    if (before === left.length) break;
  }
}
process.exit(0);
