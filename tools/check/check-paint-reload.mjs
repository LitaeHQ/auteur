// A car that wears an exact colour while the plugins reload, in the running game:
//   node tools/check/check-paint-reload.mjs
// Two cars get a colour, then the plugins reload with both in the world. The addon has three of the game's instructions
// pointed at itself for this: after the reload each has to name the game's own routine again, and nothing in either car's
// data may point into the module that is gone. The game must live, work the cars' paint out again on its own, and take an
// exact colour from the new module. What the cars look like is measured before, after, and after the game's own repaint.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Bridge } from '../../mcp/bridge.mjs';
import { LanguageHost } from '../../mcp/lang/host.mjs';

// The three instructions (build 1794606036): where each is, how many bytes stand before its distance, and what it names.
const SITES = [['materials', 0x0082CFA1, 1, 0x03775B90], ['layers', 0x03777900, 1, 0x03779000], ['jobs done', 0x03775EC8, 3, 0x03775F10]];
const HEAD = `const SITES = ${JSON.stringify(SITES)}, NAMES = ["paint-reload-a", "paint-reload-b"], PRIMARY = "0xFDB508CB";
const bytes = async (addr, n) => { const h = (await mem.read(addr, n)).hex.replace(/[^0-9a-f]/gi, ""); return Array.from({ length: n }, (_, i) => parseInt(h.slice(2 * i, 2 * i + 2), 16)); };
const u64 = (b, o) => { let v = 0n; for (let i = 7; i >= 0; i--) v = v * 256n + BigInt(b[o + i]); return v; };
const base = BigInt((await mem.module()).base);
const names = async () => { const out = {}; for (const [n, at, head, to] of SITES) { const b = await bytes("base+0x" + at.toString(16), head + 4), rel = (b[head] | b[head + 1] << 8 | b[head + 2] << 16 | b[head + 3] << 24); out[n] = { goes: at + head + 4 + rel, own: at + head + 4 + rel === to }; } return out; };
// The addon's own range: a redirected instruction goes to the stub page, whose word at +0x10 is a function in the addon;
// the addon's header is the first one found going down from there, 64 KB at a time.
const addon = async goes => {
  const fn = u64(await bytes("0x" + (base + BigInt(goes) + 0x10n).toString(16), 8), 0);
  for (let at = fn - fn % 0x10000n, i = 0; i < 1024; i++, at -= 0x10000n) {
    const h = await bytes("0x" + at.toString(16), 0x400); if (h[0] !== 0x4D || h[1] !== 0x5A) continue;
    const pe = h[0x3C] | h[0x3D] << 8; if (pe > 0x380 || h[pe] !== 0x50 || h[pe + 1] !== 0x45) continue;
    const size = BigInt((h[pe + 0x50] | h[pe + 0x51] << 8 | h[pe + 0x52] << 16 | h[pe + 0x53] << 24) >>> 0);
    if (fn < at + size) return ["0x" + at.toString(16), "0x" + (at + size).toString(16)];
  }
  throw Error("the addon's own header was not found");
};
const cars = async () => Promise.all(NAMES.map(n => entity(n)));
const BOX = [[0.325, 0.71, 0.42, 0.742], [0.72, 0.606, 0.775, 0.63]];
const tones = async n => { await sleep(700); const s = await shot({ format: "png", maxWidth: 960, overlay: false, fresh: true, attach: false, save: (await capture.status()).outDir + "/paint-reload-" + n + ".png" }); return BOX.map(b => vision.tones(s, b).mean.map(Math.round)); };
const place = async () => await state.get("paint-reload.at");
const watch = async () => { const p = await place(); await cam.set({ pos: [p[0] + 4.5, p[1] + 7.5, p[2] + 3], target: [p[0] + 4.5, p[1] + 16, p[2]], fov: 55 }); await sleep(700); };
`;
const PAINT = HEAD + `const p0 = await me.pos(); if (Math.hypot(p0[0] + 3118.5, p0[1] + 3378.4) > 150) { await me.goto("Boone Speedway"); await sleep(4000); }
await game.setClock(12, 0); const p = await me.pos(); await state.set("paint-reload.at", p);
for (const [k, x] of [2, 7].entries()) { const c = await spawn.vehicle("buffalo", { inside: false, at: [p[0] + x, p[1] + 16, p[2]], heading: 20 }); await c.name(NAMES[k]); await c.dirt(0); await c.paint("white"); }
await watch(); const clean = await names(), white = await tones("white"), [a, b] = await cars();
const r = [await a.paint("#FF00FF", { exact: true }), await b.paint("#00FFC0", { exact: true })];
const out = { clean, white, states: r.map(x => x.state), under: r.map(x => x.value.layers[0].item), redirected: await names(), exact: await tones("exact") };
out.module = await addon(out.redirected.materials.goes);
await cam.release(); return out;`;
// Every pointer-sized word of the car's object and of its shader effect, against the range of the module that is gone.
// Both hold pointers into the game's own image, so a count of none there would mean the wrong place was read.
const AFTER = HEAD + `const [a, b] = await cars(), out = { alive: [await a.exists(), await b.exists()], names: await names(), pointers: [] };
const gone = GONE.map(BigInt), game = [base, base + BigInt((await mem.module()).size)];
for (const c of [a, b]) {
  const e = await garage.raw("paint.effect", c), hits = []; let words = 0, ofGame = 0;
  for (const [what, at, n] of [["object", e.vehicle, 0x1000], ["effect", e.effect, 0x8B8]]) { const d = await bytes(at, n); for (let o = 0; o + 8 <= n; o += 8) { words++; const v = u64(d, o); if (v >= gone[0] && v < gone[1]) hits.push(what + "+0x" + o.toString(16)); if (v >= game[0] && v < game[1]) ofGame++; } }
  out.pointers.push({ words, ofGame, hits });
}
out.own = await Promise.all([a, b].map(async c => (await garage.raw("paint.exact", c)).own));
await watch(); out.look = await tones("after-reload");
// The game works the paint out by itself: another part of the same slot and back, without the new module's redirects.
for (const c of [a, b]) { const now = (await c.parts()).value.parts.find(x => x.slot === PRIMARY).item; (out.slots ||= []).push(now); await c.setColour(PRIMARY, "white"); await c.fit(now, { slot: PRIMARY }); }
out.stillOwn = await names(); out.repainted = await tones("own-repaint");
const r = await a.paint("#FFFF00", { exact: true }); out.again = [r.state, r.value.exact.left]; out.yellow = await tones("exact-again");
await cam.release(); return out;`;
const CLEAN = `for (const n of ["paint-reload-a", "paint-reload-b"]) await (await entity(n).catch(() => null))?.delete().catch(() => {}); await state.delete("paint-reload.at"); return true;`;

const fails = [], expect = (what, ok, got) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}  ${JSON.stringify(got)}`); if (!ok) fails.push(what); };
const run = async code => { const r = await new LanguageHost().run(code, { timeoutMs: 45000 }); if (!r.ok) throw Error(r.error); return r.value; };
const hello = async () => { const b = new Bridge(); try { await b.connect(); return { ...b.hello }; } finally { b.close(); } };
const away = (x, y) => Math.max(...x.map((v, i) => Math.abs(v - y[i])));
try {
  const p = await run(PAINT), gone = p.module, was = await hello();
  console.log('old module', gone);
  expect('both cars wear their colour, and the addon has the three instructions', p.states.every(s => s === 'verified') && Object.values(p.redirected).every(x => !x.own), p);
  const r = spawnSync(process.execPath, [path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'reload.mjs'), was.mods_dir], { encoding: 'utf8', timeout: 40000 }), is = await hello();
  expect('the plugins were reloaded in the same game', r.status === 0 && is.pid === was.pid && is.instance !== was.instance, (r.stdout + r.stderr).trim());
  const a = await run(AFTER.replace('GONE', JSON.stringify(gone)));
  expect('both cars are still there', a.alive.every(Boolean), a.alive);
  expect('the three instructions name the game\'s own routines again', Object.values(a.names).every(x => x.own) && Object.values(a.stillOwn).every(x => x.own), a.names);
  expect('nothing in either car points into the module that is gone', a.pointers.every(x => x.words > 700 && x.ofGame > 0 && !x.hits.length), a.pointers);
  expect('the new module knows of no colour of theirs', a.own.every(x => x === false), a.own);
  expect('the slots hold the catalogue paint that was under the colour', a.slots.every((s, i) => s === p.under[i]), [a.slots, p.under]);
  console.log('look', JSON.stringify({ white: p.white, exact: p.exact, afterReload: a.look, afterTheGamesOwnRepaint: a.repainted }));
  console.log(`the colour ${away(a.look[0], p.exact[0]) <= 8 && away(a.look[1], p.exact[1]) <= 8 ? 'stays until the game next works the paint out' : 'does not outlast the reload'}`);
  expect('the game\'s own repaint shows another colour than the exact one', a.repainted.every((t, i) => away(t, p.exact[i]) > 8), a.repainted);
  expect('the new module paints an exact colour, whole', a.again[0] === 'verified' && a.again[1] === 0, [a.again, a.yellow]);
  const end = await hello();
  expect('the game lives', end.pid === was.pid, end.pid);
} catch (e) { expect('it ran to the end', false, e.message); } finally { await run(CLEAN).catch(() => {}); }
console.log(fails.length ? `${fails.length} failed` : 'all passed');
process.exit(fails.length ? 1 : 0);
