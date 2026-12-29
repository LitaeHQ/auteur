// Auteur MCP - the way to a build of the game this Auteur was not made with, without a compiler. After an update of the game its
// code stands somewhere else. The porting tool (tools/port) finds it again in the exe that is installed, with fingerprints that
// were taken while a known build ran; what it finds goes to the addon as a file beside ViceHook.dll, which the addon checks
// before it uses any of it (addon/src/engine/builds/from_file.h). game.adapt() is the one call that does all of this.
//
// Everything of it stands in the game's mods folder, so it belongs to that game and outlasts an update of Auteur:
//   Auteur.prints-<build>-<list>.json.gz   the fingerprints, taken once in the background while that build runs
//   Auteur.build-<build>.txt        the description of a newer build; Auteur.tried-<build>.txt: its parts on trial
//   Auteur.seen.json                which game, ViceHook and program were there last: what changed since
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { localSettings } from './setup.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url)), TOOL = path.join(HERE, '..', 'tools', 'data', 'port-build.mjs');
const SHARED_PRINTS = path.join(HERE, '..', 'tools', 'port', 'fingerprints.json.gz');
const stat = f => { try { return fs.statSync(f); } catch { return null; } };
export const buildFile = (mods, build) => path.join(mods, `Auteur.build-${build}.txt`);
const seenFile = mods => path.join(mods, 'Auteur.seen.json');

// The build and the size a program's header names, or null when it is none.
export function headerOf(file) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const b = Buffer.alloc(4096), n = fs.readSync(fd, b, 0, 4096, 0), pe = b.readUInt32LE(0x3C);
    if (n < 1024 || b.readUInt16LE(0) !== 0x5A4D || pe > 3000 || b.readUInt32LE(pe) !== 0x4550) return null;
    return { stamp: b.readUInt32LE(pe + 8), imageSize: b.readUInt32LE(pe + 24 + 56) };
  } catch { return null; } finally { if (fd !== undefined) fs.closeSync(fd); }
}

// ---- what changed -------------------------------------------------------------------------------------------
// The three that are updated apart from each other: the game, ViceHook, and the program that runs the game (a launcher's).
// { game, viceHook, program } of now, of last time (null the first time), and in words what changed and what to do about it.
export function whatChanged(hello, source, parts, { remember = true } = {}) {
  const f = source?.process ? stat(source.process) : null;
  const now = { build: hello.game_build, viceHook: hello.vicehook, program: f ? { file: path.basename(source.process), size: f.size, at: Math.round(f.mtimeMs) } : null };
  let last = null;
  try { last = JSON.parse(fs.readFileSync(seenFile(hello.mods_dir), 'utf8')); } catch { /* the first time */ }
  const out = [], what = [];
  if (last && last.build !== now.build) { what.push('game'); out.push(`The game was updated: build ${last.build} before, ${now.build} now.`); }
  if (last && last.viceHook !== now.viceHook) { what.push('ViceHook'); out.push(`ViceHook was changed: ${last.viceHook} before, ${now.viceHook} now.`); }
  if (last?.program && now.program && (last.program.file !== now.program.file || last.program.size !== now.program.size || last.program.at !== now.program.at)) { what.push('program'); out.push(`The program that runs the game was changed (${now.program.file}): its launcher was updated, or another one is used.${last.build === now.build ? ' The game itself is the same build.' : ''}`); }
  const next = nextStep(hello, source, parts, what);
  if (remember && (!last || what.length)) try { fs.writeFileSync(seenFile(hello.mods_dir), JSON.stringify({ ...now, seen: new Date().toISOString() })); } catch { /* a folder that cannot be written: told again next time */ }
  return { changed: what, words: out, next, now, last, first: !last };
}
function nextStep(h, source, parts, what) {
  if (parts && !parts.known) return parts.refused ? `The description Auteur made for this build is not used (${parts.refused}). await game.adapt() makes it again.` : 'Auteur does not know this build of the game yet: what goes through the game\'s own code is off. await game.adapt() finds it again, in one call.';
  if (source && !source.viceHookBuild) return 'ViceHook does not know this build of the game: its own spawning, weapon and story tools stay off until there is a newer ViceHook (https://github.com/0x000NULL/vicehook). Auteur\'s parts do not depend on that.';
  const off = parts?.parts?.filter(p => !p.on) ?? [];
  if (what.length && off.length) return `${off.length} of ${parts.of} parts are off: (await game.build()).off says why.`;
  const changed = parts?.code?.changed?.filter(c => !c.hooked) ?? [];
  if (what.includes('program') && changed.length) return `The launcher changes routines Auteur uses (${changed.map(c => c.name).join(', ')}): those parts are off. await game.build() names them.`;
  return what.length ? 'Nothing has to be done: every part is on.' : null;
}

// ---- the tool -----------------------------------------------------------------------------------------------
// In a process of its own, so that a script and the game wait for nothing. low: behind everything else on this computer.
function tool(args, { low = false, signal } = {}) {
  return new Promise((done, fail) => {
    let text = '';
    const child = spawn(process.execPath, [TOOL, ...args], { windowsHide: true, signal });
    if (low) try { os.setPriority(child.pid, os.constants.priority.PRIORITY_LOW); } catch { /* it runs all the same */ }
    for (const s of [child.stdout, child.stderr]) { s.setEncoding('utf8'); s.on('data', t => { text += t; }); }
    child.on('error', fail);
    child.on('close', code => {
      const m = /^RESULT (\{.*\})$/m.exec(text);
      if (code === 0 && m) done(JSON.parse(m[1])); else fail(new Error(/^\w*Error: (.*)$/m.exec(text)?.[1] ?? (text.trim().split('\n').slice(-3).join(' ').slice(0, 600) || `the porting tool ended with ${code}`)));
    });
  });
}

// The game's exe on this computer: the one named, else the file Windows loaded the image from, the program itself, or one
// auteur.local.json names. It counts only when its header is the running game's. Else a copy of the image in memory.
async function gameExe(bridge, source, given) {
  const fits = f => { const x = headerOf(f); return x && x.stamp === source.stamp && x.imageSize === source.size; };
  if (given) {
    const x = headerOf(given);
    if (!x) throw new Error(`${given} is no program`);
    if (x.stamp !== source.stamp) throw new Error(`${given} is build ${x.stamp} of the game, and build ${source.stamp} runs`);
    return { file: given, how: 'the file you named' };
  }
  const local = localSettings(), files = [source.image, source.process, local.gameExe].filter(f => typeof f === 'string' && f);
  const file = files.find(fits);
  if (file) return { file, how: 'the game\'s own file' };
  // Nothing on the disk is the program that runs: a layer unpacked or changed it. What is in memory is what counts.
  let d = (await bridge.request('build.dump', { start: true })).value;
  for (const end = Date.now() + 120000; d.state === 'writing' && Date.now() < end;) { await new Promise(r => setTimeout(r, 250)); d = (await bridge.request('build.dump')).value; }
  if (d.state !== 'done') throw new Error(`the game's program is not on the disk, and its copy from memory was not written (${d.state})`);
  return { file: d.file, how: 'a copy of the game\'s memory', dump: source.base, done: () => fs.rmSync(d.file, { force: true }) };
}

// ---- the fingerprints --------------------------------------------------------------------------------------
// Best first: taken for this version of Auteur's list (needs), then the newest.
const printsOf = (mods, needs) => {
  let names = [];
  try { names = fs.readdirSync(mods).filter(f => /^Auteur\.prints-\d+-\w+\.json\.gz$/.test(f)); } catch { /* no such folder */ }
  const files = names.map(f => path.join(mods, f)).sort((a, b) => b.includes(needs.slice(2)) - a.includes(needs.slice(2)) || stat(b).mtimeMs - stat(a).mtimeMs);
  return stat(SHARED_PRINTS) ? [...files, SHARED_PRINTS] : files;
};
let learning = null;
// Takes the fingerprints of the build that runs, once: they are what the next build is searched with. background: only when
// they are not there yet, for this version of Auteur's list. Gives { state, file }.
export async function learnPrints(bridge, { background = false, exe = null } = {}) {
  if (learning) return learning;
  return learning = (async () => {
    const h = bridge.hello, parts = (await bridge.request('build.parts')).value;
    if (h.simulator || !parts.known) return { state: 'not now', why: 'the build that runs is not one Auteur was made with' };
    const file = path.join(h.mods_dir, `Auteur.prints-${h.game_build}-${parts.needs.slice(2)}.json.gz`), lock = file + '.lock';
    if (stat(file)) return { state: 'there', file };
    try { fs.writeFileSync(lock, String(process.pid), { flag: 'wx' }); } catch {
      const s = stat(lock);
      if (s && Date.now() - s.mtimeMs < 15 * 60000) return { state: 'busy', why: 'another session takes them now' };
      fs.rmSync(lock, { force: true });
      return { state: 'busy', why: 'an earlier attempt did not end; the next one starts anew' };
    }
    let from = null;
    try {
      from = await gameExe(bridge, (await bridge.request('build.source')).value, exe);
      const made = await tool([from.file, '--learn', '--prints', file, ...(parts.from === 'file' ? ['--known', buildFile(h.mods_dir, h.game_build)] : []), ...(from.dump ? ['--memory', from.dump] : [])], { low: background });
      // Those of the same build for an older list are of no more use.
      for (const f of fs.readdirSync(h.mods_dir)) if (f.startsWith(`Auteur.prints-${h.game_build}-`) && f.endsWith('.gz') && f !== path.basename(file)) fs.rmSync(path.join(h.mods_dir, f), { force: true });
      return { state: 'taken', file, functions: made.functions };
    } finally { from?.done?.(); fs.rmSync(lock, { force: true }); }
  })().finally(() => { learning = null; });
}

// ---- the way itself ----------------------------------------------------------------------------------------
async function reload(bridge) {
  const { instance, pid } = bridge.hello;
  const said = await bridge.request('reload');
  if (!said.reloading) throw new Error('ViceHook did not load the addon anew');
  bridge.close();
  for (const end = Date.now() + 30000; Date.now() < end;) {
    await new Promise(r => setTimeout(r, 250));
    try { await bridge.connect(); } catch { continue; }
    if (bridge.hello?.pid !== pid) throw new Error('the game was started anew meanwhile');
    if (bridge.hello.instance && bridge.hello.instance !== instance) return;
    bridge.close();
  }
  throw new Error('the addon did not come back after it was loaded anew');
}

// { again, retry, exe, learnLive(parts, add) }: finds the running build's description and switches the addon to it.
// learnLive reads the last offsets in the running game (the language does that) and gives them as { name: offset }.
export async function adapt(bridge, { again = false, retry = false, exe = null, learnLive = null, onStep = () => {}, nativesDir = path.join(HERE, 'data') } = {}) {
  const t0 = Date.now(), steps = [], step = (name, more) => { steps.push({ step: name, ms: Date.now() - t0, ...more }); onStep(name); };
  await bridge.connect();
  const h = bridge.hello;
  if (h.simulator) throw new Error('this is the simulator, which has none of the game\'s code: there is nothing to adapt to');
  const ask = async () => (await bridge.request('build.parts')).value;
  let parts = await ask();
  if (parts.needs === undefined) throw new Error('the addon in the game is older than this server: install the one that came with it (tools\\sync.ps1)');
  if (retry && (await bridge.request('build.retry')).value.again) { await reload(bridge); parts = await ask(); step('the parts that were set aside are tried again'); }
  const natives = path.join(nativesDir, `natives-${h.game_build}.json`), haveNatives = () => stat(natives) || stat(path.join(HERE, '..', 'upstream', 'vicehook', 'data', path.basename(natives)));
  if (parts.known && haveNatives() && !again) return { state: 'known', build: h.game_build, from: parts.from, parts, steps };

  const source = (await bridge.request('build.source')).value, prints = printsOf(h.mods_dir, parts.needs);
  if (!prints.length) throw Object.assign(new Error('there are no fingerprints of an earlier build to search with. They are taken by themselves while a build Auteur knows is running, and this computer has not had that yet. An Auteur that knows this build needs none: look for a newer one. Or, with the exe of an earlier build: node tools/data/port-build.mjs <that exe> --learn, then game.adapt() again'), { code: 'NO_PRINTS' });
  const from = await gameExe(bridge, source, exe);
  step('read ' + from.how);
  const file = buildFile(h.mods_dir, h.game_build);
  let made;
  try { made = await tool([from.file, '--runtime', file, '--prints', prints[0], ...(haveNatives() ? [] : ['--natives', natives]), ...(from.dump ? ['--memory', from.dump] : [])]); } finally { from.done?.(); }
  step('searched it', { addresses: made.addresses, fields: made.fields });
  if (!parts.known || parts.from === 'file') { await reload(bridge); parts = await ask(); step('the addon uses what was found'); }
  if (!parts.known) return { state: 'failed', build: h.game_build, why: parts.refused || parts.why, made, parts, steps };
  // The few offsets that no search in the code finds are read off the running game, and asked for once in a build.
  if (learnLive && parts.from === 'file' && made.live.length) {
    const found = await learnLive(made.live).catch(e => ({ why: e.message }));
    const got = Object.entries(found).filter(([, v]) => Number.isInteger(v));
    if (got.length) {
      await tool([file, '--add', got.map(([k, v]) => `${k}=${v}`).join(',')]);
      await reload(bridge); parts = await ask();
      step('read off the running game', { fields: got.map(([k]) => k) });
    }
    if (found.why) steps.push({ step: 'not read off the running game', why: found.why });
  }
  return { state: 'adapted', build: h.game_build, from: parts.from, made, parts, steps, ms: Date.now() - t0 };
}

// Asked once of every game process that answers: what was updated since the last one, and what to do about it. A build Auteur
// knows gets its fingerprints taken in the background, for the update after it. null: nothing to say (the simulator, an older addon).
export async function updates(bridge) {
  const h = bridge.hello;
  if (!h || h.simulator || !h.mods_dir) return null;
  const parts = (await bridge.request('build.parts', {}, { timeout: 5000 })).value;
  if (parts.needs === undefined) return null;
  const source = (await bridge.request('build.source', {}, { timeout: 5000 })).value, out = whatChanged(h, source, parts);
  // Not in a test's game (its pipe has a name of its own): only in the one that is played.
  if (parts.known && !process.env.AUTEUR_PIPE) setTimeout(() => { if (bridge.connected()) learnPrints(bridge, { background: true }).catch(() => {}); }, 60000).unref();
  return out;
}
