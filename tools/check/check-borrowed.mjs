// Does the world load as before after each kind of scene, however its script ended? In the game:
//   node tools/check/check-borrowed.mjs [words of the kinds to run] [--save folder for the pictures]
// Every kind borrows something of the game at one place and ends (returns, fails, or its connection drops). Then the
// player is put at another place, kilometres away, and three things are measured there, against the same before any scene:
// what the addon still holds (borrowed.list), whether the game says a focus or a loaded place is set, and how much fine
// detail the picture of a wall and a street has. A world that no longer loads shows both as a blur.
import fs from 'node:fs';
import path from 'node:path';
import { LanguageHost } from '../../mcp/lang/host.mjs';
import { Bridge } from '../../mcp/bridge.mjs';
import { decodePng } from '../../mcp/lang/modules/capture.mjs';

const VIEW = [1778.15, 338.28, 2.05], STAGE = [-2690.5, -6150.5, 4.4], SCENE = '0xB2CD3A5D';
const args = process.argv.slice(2), at = args.indexOf('--save'), folder = at < 0 ? null : args.splice(at, 2)[1];
const only = args.map(w => w.toLowerCase());
let taken = 0;
const ENDS = { returns: 'return 1', fails: 'throw new Error("on purpose")', drops: 'log("up"); await sleep(60000)' };

const SCENE_ON = `await me.teleport(${JSON.stringify(STAGE)}); await sleep(1500); const p = await me.pos();
  const a = await spawn.ped('businessman', { at: [p[0] + 1, p[1], p[2]], hold: true }), b = await spawn.ped('businessman', { at: [p[0], p[1] + 1, p[2]], hold: true });
  const r = await anim.scene.play('${SCENE}', { roles: { jason: me, lucia: a, '0xE606E158': b }, flags: 544, vars: { '0xCA6B19E8': '0x4E6FE844' }, origin: false, wait: 'start', release: false, timeoutMs: 15000 });
  if (r.state !== 'running') throw new Error('the scene did not start: ' + (r.reason || r.state)); await sleep(3000);`;
const PLACE_ON = `await me.teleport(${JSON.stringify(STAGE)}); await sleep(1500);
  await native.call('SET_FOCUS_POS_AND_VEL', ${JSON.stringify(STAGE)}, [0, 0, 0]); await native.call('LOAD_SCENE_START_SPHERE', ${JSON.stringify(STAGE)}, 80, 0);
  const i = await native.call('GET_INTERIOR_FROM_ENTITY', me); if (i) await native.call('PIN_INTERIOR_IN_MEMORY', i); await sleep(1500);`;
const kinds = [{ name: 'a scene of the game that plays on with the player beside it, who then leaves', code: `${SCENE_ON} return 1`, playsOn: true }];
for (const [end, code] of Object.entries(ENDS)) kinds.push({ name: `a scene of the game, its script ${end}`, drops: end === 'drops', code: `${SCENE_ON} ${code}` });
for (const [end, code] of Object.entries(ENDS)) kinds.push({ name: `focus, loaded place and interior, its script ${end}`, drops: end === 'drops', code: `${PLACE_ON} ${code}` });

const bridge = new Bridge();
const held = async () => (await bridge.request('borrowed.list', {})).value.borrowed.map(b => `${b.what} ${b.key}`.trim());
// The mean step between neighbouring pixels in brightness, twice derived: what a blur takes away first.
function detail({ width: w, height: h, channels: n, px }) {
  const L = (x, y) => { const k = (y * w + x) * n; return 0.299 * px[k] + 0.587 * px[k + 1] + 0.114 * px[k + 2]; };
  let sum = 0, count = 0;
  for (let y = h >> 3; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { sum += Math.abs(4 * L(x, y) - L(x - 1, y) - L(x + 1, y) - L(x, y - 1) - L(x, y + 1)); count++; }
  return sum / count;
}
async function look() {
  const host = new LanguageHost();
  try {
    const r = await host.run(`await game.clock(12, 0); await me.teleport(${JSON.stringify(VIEW)}); await sleep(4500);
      await cam.set({ pos: [${VIEW[0] - 1}, ${VIEW[1] - 3}, ${VIEW[2] + 1.5}], target: [${VIEW[0] + 3}, ${VIEW[1] + 25}, ${VIEW[2] + 2}], fov: 60 }); await sleep(600);
      await shot({ maxWidth: 1280, format: 'png', overlay: false, fresh: true, verdict: false }); await cam.release();
      return { focus: await native.call('_IS_FOCUS_SET'), loading: await native.call('IS_LOAD_SCENE_ACTIVE') }`, { timeoutMs: 40000 });
    if (!r.ok) throw new Error(r.error);
    const image = r.images?.[0];
    if (!image) throw new Error('no picture');
    if (folder) { fs.mkdirSync(folder, { recursive: true }); fs.writeFileSync(path.join(folder, `${String(++taken).padStart(2, '0')}.png`), Buffer.from(image.data, 'base64')); }
    return { ...r.value, detail: detail(decodePng(Buffer.from(image.data, 'base64'))) };
  } finally { host.close(); }
}
async function run(kind) {
  const host = new LanguageHost(), t0 = Date.now(), before = (await held()).length;
  const work = host.run(kind.code, { timeoutMs: 45000 }).catch(e => ({ ok: false, error: e.message }));
  if (kind.drops) {   // the thread is ended in the middle of its script, once it holds something
    while ((await held()).length <= before && Date.now() - t0 < 30000) await new Promise(r => setTimeout(r, 250));
    await new Promise(r => setTimeout(r, 4000));
    host.close(); await work; return;
  }
  const r = await work; host.close();
  if (!r.ok && !/on purpose/.test(r.error)) throw new Error(r.error);
}

let failed = 0;
const say = (ok, text) => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); };
const base = await look(), again = await look();
const floor = 0.7 * Math.min(base.detail, again.detail);
console.log(`before: detail ${base.detail.toFixed(1)} and ${again.detail.toFixed(1)}; a picture under ${floor.toFixed(1)} counts as not loaded`);
for (const kind of kinds.filter(k => !only.length || only.every(w => k.name.toLowerCase().includes(w)))) {
  try {
    await run(kind);
    if (kind.playsOn) {   // asked to start, not to stop: the end of the script alone does not cut it off
      await new Promise(r => setTimeout(r, 5000));
      if (!(await held()).some(h => h.startsWith('scene'))) throw new Error('the scene was cut off while the player was beside it');
    }
    const now = await look(), left = await held();
    say(!left.length && !now.focus && !now.loading && now.detail >= floor,
      `${kind.name}: detail ${now.detail.toFixed(1)}, focus ${now.focus}, place loading ${now.loading}, still held: ${left.join(', ') || 'nothing'}`);
  } catch (e) { say(false, `${kind.name}: ${e.message}`); }
}
bridge.close();
process.exit(failed ? 1 : 0);
