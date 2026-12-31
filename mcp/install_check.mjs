// What is wrong with an install, in the order it has to be put right, each with the next step: setup.check(), status and
// tools/check-install.mjs. It only looks. A made-up file is written (and taken away) in one case: the addon has to be
// installed, and whether that will be allowed is not something Windows tells without a try.
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { setAside } from './gamefiles.mjs';
import { tooOld } from './node_version.mjs';
import { fileVersion, peImports } from './pe.mjs';
import { gameIsUp, given, nameOf } from './pipes.mjs';
import { fullPath, gameDirs, known, localProblem, setupFile } from './setup.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const VICEHOOK = '0.32.0', PROTOCOL = 4, VICEHOOK_AT = 'https://github.com/0x000NULL/vicehook#install';
const there = f => { try { return fs.statSync(f); } catch { return null; } };
const read = f => { try { return fs.readFileSync(f, 'utf8'); } catch { return null; } };
const sha = f => createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const older = (a, b) => { const [x, y] = [a, b].map(v => v.split('.').map(Number)); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0); return false; };
export const serverVersion = (root = ROOT) => /const VERSION = '([^']+)'/.exec(read(path.join(root, 'mcp', 'server.mjs')) || '')?.[1] ?? null;

// Libraries a program names that Windows would not find: not a part of Windows here, and not beside it. api-ms-win-* are
// names Windows resolves by itself.
export function missingLibraries(file, folders, system = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32')) {
  return peImports(file).filter(x => !x.delayed).map(x => x.dll).filter(n => !/^(api|ext)-ms-win-|^vicehook\.dll$/i.test(n) && ![system, path.dirname(file), ...folders].some(d => there(path.join(d, n))));
}
const howToGet = names => (names.some(n => /^(vcruntime|msvcp|concrt|vcomp)\d+/i.test(n)) ? 'Install Microsoft\'s Visual C++ runtime (https://aka.ms/vs/17/release/vc_redist.x64.exe)'
  : names.some(n => /^mf/i.test(n)) ? 'This is an N edition of Windows: add the "Media Feature Pack" (Settings > System > Optional features) and restart Windows' : 'Repair Windows ("sfc /scannow" in a terminal opened as administrator)');

function mayWrite(dir) {
  const f = path.join(dir, `auteur-write-${randomUUID()}.tmp`);
  try { fs.writeFileSync(f, '', { flag: 'wx' }); fs.rmSync(f); return true; } catch { return false; }
}
// What ViceHook wrote about Auteur.asi at its last start, when that was no success.
function loadTrouble(mods) {
  const lines = (read(path.join(mods, 'ViceHook.log')) || '').split(/\r?\n/).filter(l => /plugin Auteur\.asi/i.test(l)), last = lines.findLastIndex(l => /plugin Auteur\.asi loaded/i.test(l));
  return lines.slice(last + 1).find(l => /did not load|not loaded/i.test(l))?.replace(/^\[[^\]]*\] /, '') ?? null;
}

// hello: what the game answered, null when it did not. reached: the error it was met with. quick: leave out what only
// somebody who builds Auteur sees all the time (status asks this way). pipe: the one that answers. ours: it is Auteur's own game,
// which takes its files from the install at each start, so the install is what is looked at.
export function checkInstall({ hello = null, reached = null, parts = [], ours = false, pipe = given() ?? 'auteur', root = ROOT, node = process.versions.node, system, quick = false } = {}) {
  const problems = [], optional = [], fine = [];
  const bad = (what, next) => problems.push({ what, next }), maybe = (what, next) => optional.push({ what, next }), good = what => fine.push(what);
  const here = `in ${root}`, sync = dir => `Run ${here}: powershell -ExecutionPolicy Bypass -File tools\\sync.ps1${dir ? ` -GameDir "${dir}"` : ''}`;

  const old = tooOld(node);
  if (old) bad(old.split(': it needs')[0], old.slice(old.indexOf('Install the current'))); else good(`Node.js ${node}`);

  // ---- the game folder
  const broken = localProblem(), k = known();
  if (broken) bad(broken, 'Repair the file, or delete it and run tools\\sync.ps1 again: it holds only the game folder and optional paths.');
  if (k.problem) bad(k.problem, `Repair ${setupFile()}, or move it aside.`);
  const dirs = hello?.mods_dir && !hello.simulator && !ours ? [path.dirname(hello.mods_dir)] : gameDirs().map(d => fullPath(d));
  const mods = hello?.mods_dir && !hello.simulator && !ours ? hello.mods_dir : dirs.flatMap(d => [path.join(d, 'mods'), path.join(d, 'runtime', 'mods')]).find(d => there(path.join(d, 'ViceHook.dll')));
  const game = mods ? path.dirname(mods) : dirs.find(d => there(d));
  if (hello?.simulator) good('the simulator answers, so no game folder is looked at');
  else if (!dirs.length && broken) { /* said above: that file has it */ }
  else if (!dirs.length) bad('Auteur does not know where the game is.', `Start the game, so that it is found, or have its folder at hand (the one with "mods" in it). ${sync()} (add -GameDir "<folder>" when the game is closed)`);
  else if (!game) bad(`The game folder is gone: there is nothing at ${dirs[0]}.`, `Find where the game is now. ${sync('<the new folder>')}`);
  else if (!mods) bad(`ViceHook is not installed: there is no mods\\ViceHook.dll in ${game}.`, `If this is the right folder, install ViceHook there (${VICEHOOK_AT}) and start the game once. If not: ${sync('<the right folder>')}`);
  else {
    good(`game folder ${game}`);
    installedFiles();
  }

  function installedFiles() {
    const hook = path.join(mods, 'ViceHook.dll'), asi = path.join(mods, 'Auteur.asi'), libs = f => { try { return missingLibraries(f, [mods, game], system); } catch (e) { return e; } };
    const need = (f, name) => {
      const gone = libs(f);
      if (gone instanceof Error) bad(`${name} is damaged (${gone.message.slice(gone.message.indexOf(' is ') + 1) || gone.message}).`, name === 'ViceHook.dll' ? `Install ViceHook again (${VICEHOOK_AT}).` : sync(game));
      else if (gone.length) bad(`${name} cannot be loaded: this Windows has no ${gone.join(', ')}.`, `${howToGet(gone)}, then start the game again.`);
      else return true;
    };
    let v = null; try { v = fileVersion(hook); } catch { /* said below */ }
    if (need(hook, 'ViceHook.dll')) {
      if (v && older(v, VICEHOOK)) bad(`ViceHook ${v} is too old: with it many calls answer "unsupported". Auteur needs ${VICEHOOK} or newer.`, `Close the game, install the new ViceHook (${VICEHOOK_AT}), start the game.`);
      else good(`ViceHook ${v ?? '(version unknown)'}`);
    }
    if (!there(asi)) {
      return bad(`The addon is not installed: Auteur.asi is not in ${mods}.`, mayWrite(mods) ? sync(game) : `This user may not write to that folder. Open a terminal as administrator, or give your user the right to change the folder (Properties > Security). Then: ${sync(game)}`);
    }
    if (!need(asi, 'Auteur.asi')) return;
    const aside = setAside({ mods_dir: mods });
    if (aside) bad(`ViceHook has set Auteur aside after ${{ crash: 'a crash', script: 'faults in its script', search: 'its search for a faulty mod' }[aside.kind] ?? 'faults'}${aside.time ? ` (${aside.time})` : ''}: the game starts without it.`, 'Type "mods on Auteur.asi" in ViceHook\'s console (or choose it on ViceMenu\'s Mods page) and start the game again.');
    else if (!hello) { const t = loadTrouble(mods); if (t) bad(`ViceHook did not load the addon at its last start: ${t}.`, `Install a newer ViceHook (${VICEHOOK_AT}), then ${sync(game)}`); }
    // Which build is it? A release knows the one it brought; a clone the one it built.
    let own = null; try { own = JSON.parse(read(path.join(root, 'prebuilt', 'manifest.json'))).files['Auteur.asi']; } catch { /* a clone */ }
    const made = path.join(root, 'addon', 'build', 'Auteur.asi'), now = sha(asi), same = [own, there(made) && sha(made)].filter(Boolean);
    if (same.length && !same.includes(now)) {
      const text = `The installed Auteur.asi is another build than the one this Auteur ${own ? 'brought' : 'built'} (${serverVersion(root)}).`;
      if (own) bad(text, sync(game)); else if (!quick) maybe(text, `Only when something is missing or odd: ${sync(game)}`);
    } else good(same.length ? 'Auteur.asi is the build that belongs to this server' : 'Auteur.asi is there (nothing here to compare it with)');
    // Loaded before the file was replaced?
    if (hello?.built && !ours && !fs.readFileSync(asi).includes(Buffer.from(String(hello.built), 'latin1'))) bad(`The game runs an older Auteur.asi (${hello.built}) than the file that is installed.`, 'Press Insert in the game, or start it again.');
  }

  // ---- the server and the addon that answers
  const version = serverVersion(root);
  if (hello) {
    if ((hello.protocol || 1) < PROTOCOL || (hello.auteur && version && hello.auteur !== version && !hello.simulator)) bad(`The addon in the game (${hello.auteur ?? 'version unknown'}, protocol ${hello.protocol || 1}) and this server (${version}, protocol ${PROTOCOL}) are not the same version.`, `${sync(game)}. If the game answers with the newer one already, end this agent session and start a new one.`);
    else good(`the game answers on the pipe "${nameOf(pipe)}"`);
  } else {
    const up = gameIsUp(), closed = reached?.closed || !reached;
    if (up && !closed) bad(`A game holds the pipe "${nameOf(pipe)}" and does not answer.`, 'It is loading, paused or shows a dialog: look at its window (status has a picture), end that, and ask again.');
    else if (given() && !up) maybe(`No game listens on the pipe "${nameOf(pipe)}", which AUTEUR_PIPE names.`, 'The game uses "auteur" unless it was started with the same AUTEUR_PIPE. Take the variable out of the agent\'s MCP settings if you did not mean it.');
    else good(up ? 'the pipe is there' : 'no game runs, or none with Auteur in it: that alone is no fault of the install');
  }
  if (!k.problem && !k.setup?.start) maybe('How the user starts the game is not saved.', k.prefers.ask === 'never' ? 'Find it out, then setup.save({ start }).' : 'Ask them once, then setup.save({ start: "<a command, or the steps in words>" }).');

  // ---- the rest of this folder
  const helper = path.join(root, 'capture', 'build', 'auteur-capture.exe');
  if (!there(helper)) bad('The capture helper is missing: pictures are slow, and there are no clips and no sound.', `${sync(game)}. If it is gone again afterwards, an antivirus took it: allow ${helper}.`);
  else {
    let gone = []; try { gone = missingLibraries(helper, [], system); } catch { gone = null; }
    if (!gone) bad('The capture helper is damaged.', `Delete ${helper}, then ${sync(game)}`);
    else if (gone.length) bad(`The capture helper cannot start: this Windows has no ${gone.join(', ')}. There are no fast pictures, clips or sound.`, `${howToGet(gone)}.`);
    else good('the capture helper');
  }
  const data = f => path.join(root, 'mcp', 'knowledge', 'data', f), step = 'node mcp\\knowledge\\build.mjs --all';
  const lacks = [['facts.json', 'vehicles, places, people by name'], ['wiki.sqlite', 'the wiki'], ['natives.json', 'the natives\' descriptions']].filter(([f]) => !(there(data(f))?.size > 2));
  if (lacks.length) bad(`Downloaded data is missing: ${lacks.map(([f, what]) => `${what} (${f})`).join(', ')}. The game can be controlled, but little is found by name.`, `Run ${here}: ${step} (about four minutes; run it again if it stops, it goes on where it was)`);
  else good('the downloaded data');
  const natives = path.join(root, 'upstream', 'vicehook', 'data');
  if (!process.env.AUTEUR_NATIVES && !(() => { try { return fs.readdirSync(natives).some(f => /^natives-\d+\.json$/.test(f)); } catch { return false; } })())
    bad(`The list of the game's natives is missing (${natives}).`, there(path.join(root, '.git')) ? `Run ${here}: git submodule update --init` : 'Unpack the whole release again over this folder.');
  else good('the list of natives');
  if (!there(data('material-names.json'))) maybe('The names of the game\'s materials were not read out: a color on some props and people is refused.', 'docs\\install.md, "Optional: more from your own game files": vicerpf, then node tools\\data\\extract-material-names.mjs');
  for (const p of parts) bad(`Part of the language did not load: ${p}`, 'Unpack the release again over this folder (or restore the file with git), and start a new agent session.');
  return { ok: !problems.length, problems, ...(quick ? {} : { optional, fine }) };
}

// For status: nothing when all is well.
export function installLines(given) {
  let r; try { r = checkInstall({ ...given, quick: true }); } catch (e) { return [`The install could not be checked: ${e.message}`]; }
  return r.problems.length ? [`Wrong with this install (${r.problems.length}), first things first; setup.check() has all of it:`, ...r.problems.map((p, i) => `  ${i + 1}. ${p.what} Next: ${p.next}`)] : [];
}
