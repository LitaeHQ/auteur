// Compiles the addon and the capture helper, and only what is new.
//
//   node tools/build-cpp.mjs addon --current     exit 0 when the program there was made of exactly these sources
//   node tools/build-cpp.mjs addon               compiles, links, and writes down what it was made of
//   node tools/build-cpp.mjs capture ...         the same for the capture helper
//
// addon\build.bat and capture\build.bat call it: they find the compiler, this decides what it has to do.
//
// A source is compiled again when its own text, a header it really includes, its options or the compiler changed: by
// content, not by date. A checkout, a merge or another worktree gives every file a new date, and a date compiled all of
// them (about three minutes of processor time for the addon). Each object is also kept in a folder that all checkouts on
// this computer share, under a hash of all of that, so what one of them compiled the others copy.
//
//   AUTEUR_FULL=1            compile everything, and look at nothing that was kept
//   AUTEUR_OBJECTS=<folder>  where the shared objects are (else auteur-objects in the temp folder); 0 shares nothing
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = f => fs.readFileSync(f);
const sha = (...parts) => { const h = createHash('sha256'); for (const p of parts) h.update(String(p.length)).update('\0').update(p); return h.digest('hex'); };
const KEEP_DAYS = 14, KEEP_BYTES = 2 * 2 ** 30;

// Every file a source includes, over all its headers. Conditions are not weighed, so it is rather one too many than one too
// few. System headers are not among them: they belong to the compiler, which counts by itself. A name that is a macro can be
// any header beside the file, so all of those count.
export function closure(source, folders) {
  const seen = new Set(), open = [path.resolve(source)];
  while (open.length) {
    const file = open.pop(); if (seen.has(file)) continue; seen.add(file);
    for (const m of read(file).toString('utf8').matchAll(/^[ \t]*#[ \t]*(?:include|import)[ \t]*(?:"([^"\n]+)"|<([^>\n]+)>|(\w+))/gm)) {
      if (m[3]) { for (const f of fs.readdirSync(path.dirname(file))) if (/\.(h|inl|inc)$/.test(f)) open.push(path.join(path.dirname(file), f)); continue; }
      const at = [path.dirname(file), ...folders].map(d => path.resolve(d, m[1] ?? m[2])).find(f => fs.statSync(f, { throwIfNoEntry: false })?.isFile());
      if (at) open.push(at);
    }
  }
  return [...seen].sort();
}

// What an object depends on. A define of ours (/DAUTEUR_...) counts only for a source that uses its name, and an include
// folder only by what was found there: its path is another one in every worktree.
export function objectKey(source, { folders, flags, compiler }) {
  const files = closure(source, folders).map(f => [f, read(f)]), text = files.map(([, b]) => b.toString('utf8')).join('\n');
  const own = flags.filter(f => { if (f.startsWith('/I')) return false; const name = /^\/D(AUTEUR_\w+)/.exec(f)?.[1]; return !name || new RegExp(`\\b${name}\\b`).test(text); });
  return sha(compiler, own.join('\n'), path.basename(source), ...files.flatMap(([f, b]) => [path.basename(f), b]));
}

// The compiler that a build would use: its file as it is now, and the version of the Windows SDK beside it.
export function compilerId(cl, sdk) { const s = fs.statSync(cl); return `${cl.toLowerCase()} ${s.size} ${s.mtimeMs} ${sdk}`; }
const inUse = f => { try { fs.closeSync(fs.openSync(f, 'r+')); return false; } catch (e) { return e.code === 'EBUSY' || e.code === 'EPERM' || e.code === 'EACCES'; } };
export function aside(file) {
  const dir = path.dirname(file), old = `${path.basename(file)}.old-`;
  for (const n of fs.existsSync(dir) ? fs.readdirSync(dir) : []) if (n.startsWith(old)) try { fs.rmSync(path.join(dir, n)); } catch { /* that one runs still */ }
  if (fs.existsSync(file) && inUse(file)) fs.renameSync(file, path.join(dir, old + Date.now()));
}
const findCl = () => (process.env.PATH ?? process.env.Path ?? '').split(';').map(d => path.join(d, 'cl.exe')).find(f => fs.existsSync(f));

// The shared folder. A write goes under another name first, so nobody ever copies half an object.
export function store(dir) {
  if (!dir) return { get: () => false, put: () => {}, tidy: () => {} };
  const at = key => path.join(dir, key.slice(0, 2), key + '.obj');
  return {
    get(key, to) { try { fs.copyFileSync(at(key), to); const now = new Date(); fs.utimesSync(at(key), now, now); return true; } catch { return false; } },
    put(key, from) { try { const f = at(key), tmp = `${f}.${randomUUID()}`; fs.mkdirSync(path.dirname(f), { recursive: true }); fs.copyFileSync(from, tmp); try { fs.renameSync(tmp, f); } finally { fs.rmSync(tmp, { force: true }); } } catch { /* a full disk or a lock: the build itself is fine */ } },
    // Not used for two weeks goes; over two gigabytes, the longest unused go first.
    tidy(days = KEEP_DAYS, bytes = KEEP_BYTES) {
      try {
        const all = fs.readdirSync(dir, { recursive: true }).map(f => path.join(dir, f)).map(f => ({ f, s: fs.statSync(f, { throwIfNoEntry: false }) })).filter(x => x.s?.isFile()).sort((a, b) => b.s.mtimeMs - a.s.mtimeMs);
        let sum = 0; for (const { f, s } of all) { sum += s.size; if (Date.now() - s.mtimeMs > days * 864e5 || sum > bytes) fs.rmSync(f, { force: true }); }
      } catch { /* somebody else tidies */ }
    },
  };
}
const shared = () => (process.env.AUTEUR_OBJECTS === '0' ? null : process.env.AUTEUR_OBJECTS || path.join(os.tmpdir(), 'auteur-objects'));

const cpps = (dir, sub) => fs.readdirSync(path.join(dir, sub)).filter(f => f.endsWith('.cpp')).sort().map(f => path.join(sub, f));

export const SOUND_PART = ['src/ownoutput.h', 'src/soundtap.h', 'src/json.h', 'src/engine/ownoutput.cpp', 'src/engine/ownoutput_objects.cpp', 'src/engine/soundtap.cpp'];

// The two programs. Paths are from their own folder.
export const PROJECTS = {
  addon() {
    const dir = path.join(root, 'addon'), slot = process.env.AUTEUR_SLOT, sdk = path.join(process.env.VICEHOOK_SDK || path.join(root, 'upstream/vicehook/sdk'), 'inc'), out = path.join(dir, slot ? 'build-' + slot : 'build');
    // What the sound part is made of, as a hash: that part stays in a running game when the addon is loaded anew, and says
    // so when it is not this one's (src\ownoutput.h). Line endings do not count.
    const sound = createHash('sha256').update(SOUND_PART
      .map(f => read(path.join(dir, f)).toString('utf8').replace(/^\uFEFF/, '')).join('').replaceAll('\r', '')).digest('hex').slice(0, 16);
    return {
      dir, out, folders: [path.join(dir, 'src'), sdk], also: ['build.bat', 'ViceHook.def'],
      flags: ['/c', '/std:c++17', '/O2', '/EHsc', '/MT', '/LD', '/utf-8', '/W3', '/MP', '/Brepro', '/D_CRT_SECURE_NO_WARNINGS', `/DAUTEUR_SOUND_SOURCES="${sound}"`, '/Isrc', '/I' + sdk],
      // Tells this build from the next (hello and the journal carry it): the source that holds it is always compiled.
      stamp: () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `/DAUTEUR_BUILT="${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}"`; },
      programs: [{ file: 'Auteur.asi', sources: ['src/auteur.cpp', ...cpps(dir, 'src/engine'), ...cpps(dir, 'src/runtime')], link: ['/DLL', '/Brepro', `/IMPLIB:${path.join(out, 'Auteur.lib')}`, `/LIBPATH:${out}`, 'ViceHook.lib', 'user32.lib'] }],
    };
  },
  capture() {
    const dir = path.join(root, 'capture'), out = path.resolve(dir, process.env.AUTEUR_CAPTURE_OUT || 'build');
    const flags = ['/c', '/O2', '/EHsc', '/MT', '/utf-8', '/W3', '/MP', '/DUNICODE', '/D_UNICODE', '/D_CRT_SECURE_NO_WARNINGS'];
    return {
      dir, out, folders: [dir], also: ['build.bat'], flags,
      programs: [
        { file: 'auteur-capture.exe', flags: ['/std:c++20', '/permissive-'], sources: ['capture', 'grab', 'tap', 'hudtext', 'soundtap', 'media', 'cut', 'common'].map(n => n + '.cpp'),
          link: ['/SUBSYSTEM:CONSOLE', ...'d3d11 dxgi d2d1 dwrite dwmapi user32 gdi32 ole32 oleaut32 windowscodecs runtimeobject mfplat mfreadwrite mfuuid mf mmdevapi propsys winmm'.split(' ').map(l => l + '.lib')] },
        { file: 'auteur-testwin.exe', flags: ['/std:c++17'], sources: ['testwin.cpp'], link: ['/SUBSYSTEM:CONSOLE', 'user32.lib', 'gdi32.lib', 'winmm.lib'] },
      ],
    };
  },
};

// Everything the finished programs depend on besides the compiler, whose id is written beside it.
export function plan(p, compiler) {
  const objects = p.programs.flatMap(g => g.sources.map(source => ({ source, program: g.file, obj: path.join(p.out, path.basename(source, '.cpp') + '.obj'), key: objectKey(path.join(p.dir, source), { folders: p.folders, flags: [...p.flags, ...(g.flags ?? [])], compiler }) })));
  const links = p.programs.map(g => [g.file, ...g.link].join('\n')), whole = sha(...objects.map(o => o.key), ...links, ...p.also.map(f => read(path.join(p.dir, f))), read(fileURLToPath(import.meta.url)));
  return { objects, whole };
}
const madeOf = p => { try { return JSON.parse(read(path.join(p.out, 'made-of.json')).toString('utf8')); } catch { return null; } };
const programsAre = (p, made) => p.programs.every(g => { try { return sha(read(path.join(p.out, g.file))) === made.programs[g.file]; } catch { return false; } });

export function current(p) {
  const made = madeOf(p); if (process.env.AUTEUR_FULL === '1' || !made) return false;
  try { if (compilerId(made.cl, made.sdk) !== made.compiler || plan(p, made.compiler).whole !== made.whole || !programsAre(p, made)) return false; } catch { return false; }
  // Others go by the date of a program (pack-release.ps1 -NoBuild, sync.ps1): it is as new as these sources.
  const now = new Date(); for (const g of p.programs) try { fs.utimesSync(path.join(p.out, g.file), now, now); } catch { /* in use: it keeps its date */ }
  return true;
}

function build(p) {
  const cl = findCl(); if (!cl) { console.error('cl.exe is not on PATH: run build.bat, which finds it.'); return 1; }
  const sdk = process.env.WindowsSDKVersion ?? '', compiler = compilerId(cl, sdk), full = process.env.AUTEUR_FULL === '1', kept = store(full ? null : shared()), before = full ? null : madeOf(p);
  const run = (exe, args) => spawnSync(exe, args, { cwd: p.dir, stdio: 'inherit', windowsHide: true }).status ?? 1;
  const { objects, whole } = plan(p, compiler), stamp = p.stamp?.(), stamped = o => stamp && closure(path.join(p.dir, o.source), p.folders).some(f => read(f).includes('AUTEUR_BUILT'));
  fs.rmSync(path.join(p.out, 'made-of.json'), { force: true });  // until this build has ended well, nothing is known of what is here
  let same = 0, copied = 0; const compile = [];
  for (const o of objects) {
    if (stamped(o)) { o.stamped = true; compile.push(o); }
    else if (before?.objects?.[o.source]?.key === o.key && fs.existsSync(o.obj) && sha(read(o.obj)) === before.objects[o.source].sha) same++;
    else if (kept.get(o.key, o.obj)) copied++;
    else compile.push(o);
  }
  for (const g of p.programs) {
    const mine = compile.filter(o => o.program === g.file); if (!mine.length) continue;
    const code = run(cl, ['/nologo', ...p.flags, ...(g.flags ?? []), ...(stamp ? [stamp] : []), `/Fo${p.out}\\`, ...mine.map(o => o.source.replaceAll('/', '\\'))]); if (code) return code;
  }
  // A program that runs cannot be written over, but it can be moved: whoever uses it goes on with the old one.
  for (const g of p.programs) aside(path.join(p.out, g.file));
  for (const g of p.programs) { const code = run(path.join(path.dirname(cl), 'link.exe'), ['/NOLOGO', `/OUT:${path.join(p.out, g.file)}`, ...objects.filter(o => o.program === g.file).map(o => o.obj), ...g.link]); if (code) return code; }
  // A source that was saved while the compiler ran is not what its hash says: such an object is not kept, and the next build looks again.
  const after = plan(p, compiler), steady = new Set(after.objects.filter((o, i) => o.key === objects[i]?.key).map(o => o.source));
  for (const o of compile) if (!o.stamped && steady.has(o.source)) kept.put(o.key, o.obj);
  if (after.whole === whole) fs.writeFileSync(path.join(p.out, 'made-of.json'), JSON.stringify({ cl, sdk, compiler, whole, programs: Object.fromEntries(p.programs.map(g => [g.file, sha(read(path.join(p.out, g.file)))])), objects: Object.fromEntries(objects.map(o => [o.source, { key: o.key, sha: sha(read(o.obj)) }])) }));
  kept.tidy();
  console.log(`Compiled ${compile.length} of ${objects.length} sources; ${same} were as before, ${copied} came from the shared objects.`);
  return 0;
}

if (import.meta.main) {
  const [name, how, ...rest] = process.argv.slice(2);
  if (!Object.hasOwn(PROJECTS, name ?? '') || (how && how !== '--current') || rest.length) { console.error('node tools/build-cpp.mjs addon|capture [--current]'); process.exit(2); }
  const p = PROJECTS[name](); process.exitCode = how ? (current(p) ? 0 : 1) : build(p);
}
