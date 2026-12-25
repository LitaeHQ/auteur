// Coloured things are deleted and the addon is reloaded in the same frame or a few after it, while the game still draws them. What they left in
// the game's table of own materials has to be taken out by the next module: something new at such an address would be drawn
// with another thing's materials, which ends the game (materials-notes.md, 5.1).
//   node tools/acceptance/materials-reload.mjs       (Windows; reloads the plugins of the running game)
// The list that one module hands to the next is a named piece of the game's memory; it is watched from outside, so a run in
// which nothing was handed over does not count. The control is a coloured thing that stays: it gets its own look back.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { LanguageHost } from '../../mcp/lang/host.mjs';
import { Bridge } from '../../mcp/bridge.mjs';

// How long after the deletes the reload is sent. In their own frame the things still count as there and get their look back; a
// frame or two later they are gone and still drawn, and only then something is handed over. The last round looks at everything.
const GAPS = [10, 20, 30, 40, 55, 70], PLACES = 4096, SIZE = 8 + PLACES * 24;  // KeptLeft in materials.cpp
const COMMON = `const KINDS = ['prop_am_con_crate_01a', 'prop_am_cs_stripper_one_piece_01a', 'td_resi_wall_windows_a_3', 'mint_wall_glass_bk_sm_ent_02a'];
// Our entries only: the game has copies of its own in the same table, and marks their draw data with a bit that ours never have.
const entries = async () => { const u = async (a, t) => (await mem.read(a, t)).value, groups = Number(await u('base+0x876FE30', 'u32')), at = BigInt(await u('base+0x876FE38', 'u64')); let n = 0;
  for (let g = 0; g < groups; g++) { const h = String((await mem.read('0x' + (at + BigInt(g * 0x110)).toString(16), 0x110)).hex).replace(/[^0-9a-f]/gi, ''), b = Uint8Array.from(h.match(/../g).map(x => parseInt(x, 16))), v = new DataView(b.buffer);
    for (let i = 0; i < 16; i++) if (!(b[i] & 0x80)) { const key = v.getBigUint64(16 + i * 16, true); let flags = 0; try { flags = Number(await u('0x' + (key + 0x127n).toString(16), 'u8')); } catch {} if (!(flags & 0x10)) n++; } }
  return n; }, p = await me.pos();
const look = async e => { const m = await e.materials({ params: false }); return { own: !!m.clonedInstance, at: m.drawHandler, list: m.shaders.map(s => s.hash).join(), tex: m.shaders.map(s => s.textures.map(t => t.texObj).join()).join(';') }; };
const make = async n => await Promise.all(Array.from({ length: n }, async (_, i) => { const e = await spawn.model(KINDS[i % 4], { at: [p[0] + (i % 4) * 5 - 7.5, p[1] + 10 + (i >> 2) * 4, p[2] + 3] }); await e.freeze(true); return e; }));`;
const run = async (code, data) => { const host = new LanguageHost(); try { const r = await host.run(`${COMMON}\nconst IN = ${JSON.stringify(data ?? null)};\n${code}`, { timeoutMs: 60000 }); if (!r.ok) throw Error(r.error); return r.value; } finally { const w = host.worker; host.worker = null; await w?.terminate(); } };
const again = async (what, ms = 15000) => { const end = Date.now() + ms; for (;;) try { return await what(); } catch (e) { if (Date.now() > end) throw e; await new Promise(r => setTimeout(r, 300)); } };
let failed = 0;
const expect = (label, ok, got) => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${got === undefined ? '' : '  ' + JSON.stringify(got)}`); };

let raw = new Bridge(), watch, standing = [], handed = 0;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-reload-')), out = [];
try {
  await raw.connect(); const { pid } = raw.hello;
  fs.writeFileSync(path.join(dir, 'watch.ps1'), `$m = [IO.MemoryMappedFiles.MemoryMappedFile]::OpenExisting("Local\\AuteurOwnMaterials-${pid}-${SIZE}", 'Read'); $v = $m.CreateViewAccessor(0, ${SIZE}, 'Read')
$was = -1; $t = [Diagnostics.Stopwatch]::StartNew(); while ($t.Elapsed.TotalSeconds -lt 200) { $n = $v.ReadUInt32(0); if ($n -ne $was) { $was = $n; [Console]::Out.WriteLine("count $n"); [Console]::Out.Flush() } }`);
  watch = spawn('pwsh', ['-NoProfile', '-File', path.join(dir, 'watch.ps1')], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  watch.stdout.on('data', d => out.push(...String(d).match(/count \d+/g)?.map(x => Number(x.slice(6))) ?? [])); let trouble = ''; watch.stderr.on('data', d => { trouble += d; });
  await again(async () => { if (!out.length) throw Error('the list cannot be watched: ' + trouble.trim().slice(0, 300)); });
  const reload = async (handles, gap) => {
    // The bridge gathers requests and sends a reload at once, so the deletes are given the time to be sent before it.
    const instance = raw.hello.instance, from = out.length, deletes = handles.map(h => raw.request('entity.delete', { entity: h, force: true }, { timeout: 3000 }));
    await new Promise(setImmediate); const t = performance.now(); while (performance.now() - t < gap) await new Promise(setImmediate);
    await Promise.allSettled([...deletes, raw.request('reload', {}, { timeout: 3000 })]);
    raw.close(); raw = new Bridge();
    await again(async () => { await raw.connect(); if (raw.hello.instance === instance) { raw.close(); throw Error('still the module from before'); } });
    if (raw.hello.pid !== pid) throw Error('another game answers: the one from before ended');
    const most = Math.max(0, ...out.slice(from)); if (most) handed++; return most;
  };
  for (const gap of GAPS) {
    const was = await run(`const start = await entries(), es = await make(8); await Promise.all(es.map(e => e.setMaterial({ color: '#D020C0' }))); return { start, entries: await entries(), all: es.map(e => e.handle) };`);
    standing = was.all; const most = await reload(was.all, gap); standing = [];
    const left = await again(() => run('await sleep(500); return await entries();'));
    expect(`reloaded ${gap} ms after the deletes: no entry is left`, was.start === 0 && was.entries === 8 && left === 0, { coloured: was.entries, handedOver: most, after: left });
  }
  {
    const was = await run(`const start = await entries(), es = await make(20), stay = es.slice(0, 4), own = await Promise.all(stay.map(look)); await Promise.all(es.map(e => e.setMaterial({ color: '#D020C0' }))); await sleep(500);
return { start, entries: await entries(), all: es.map(e => e.handle), own, at: (await Promise.all(es.map(look))).map(x => x.at) };`);
    console.log(`      twenty coloured, entries ${was.start} -> ${was.entries}; deleting sixteen and reloading`);
    standing = was.all; const most = await reload(was.all.slice(4), 0);
    standing = was.all.slice(0, 4); console.log('      the new module answers; handed over: ' + most);
    // New things take the places at once, and are looked at before and after a colour of their own.
    const now = await again(() => run(`await sleep(700); const left = await entries(), stay = await Promise.all(IN.stay.map(async h => await look(await entity(h)))), wrong = []; let reused = 0;
const plain = {}; stay.forEach((s, i) => { plain[KINDS[i]] = s.list; }); const es = await make(16); try { await Promise.all(es.map(async (e, i) => { const a = await look(e); if (IN.at.includes(a.at)) reused++; await e.setMaterial({ color: '#1E9646' }); const b = await look(e); if (a.own || a.list !== plain[KINDS[i % 4]] || b.list !== a.list) wrong.push(i); })); await sleep(300); } finally { for (const e of es) await e.delete(); }
await sleep(700); return { left, stay, wrong, reused, end: await entries() };`, { stay: standing, at: was.at }));
    const brief = { coloured: was.entries - was.start, handedOver: most, before: was.start, after: now.left, reused: now.reused, end: now.end };
    expect(`all twenty had an entry, and none is left after the reload`, was.start === 0 && was.entries === 20 && now.left === 0 && now.end === 0, brief);
    expect(`the ones that stayed have their own look back`, now.stay.every((s, i) => !s.own && s.tex === was.own[i].tex));
    expect(`new things have their own model's materials`, now.wrong.length === 0, now.wrong);
    await run(`for (const h of IN) await (await entity(h)).delete({ force: true });`, standing); standing = [];
  }
  expect('at least once a module left entries of things still drawn to the next one, or this has shown nothing', handed > 0, { rounds: handed, seen: out });
} catch (e) { failed++; console.log('FAIL  ' + e.message); }
finally {
  if (standing.length) await run(`for (const h of IN) try { const e = await entity(h); if (await e.exists()) await e.delete({ force: true }); } catch {}`, standing).catch(() => {});
  watch?.kill(); raw.close(); fs.rmSync(dir, { recursive: true, force: true });
}
console.log(failed ? `${failed} failed` : 'all held');
process.exit(failed ? 1 : 0);
