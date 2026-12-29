// The small C++ programs of the tests (tools/tests/native), built once for as long as nothing they are made of changes.
//
// A test writes a batch file that calls the compiler, and gives it here instead of to cmd. The first time it is run, and the
// compiler names every file it included. What came out is kept with the contents of all of these, of the sources and of the
// libraries named in the command. The next time it is copied when each is still the same to the byte, and so are the command
// and the compiler. Anything else builds anew, and a build that fails is never kept.
// AUTEUR_TEST_BUILDS=0 (node tools/test.mjs --own-servers) builds always; AUTEUR_TEST_BUILDS names another folder.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';

const store = () => process.env.AUTEUR_TEST_BUILDS === '0' ? null : process.env.AUTEUR_TEST_BUILDS || path.join(os.tmpdir(), 'auteur-test-builds');
const sha = data => createHash('sha256').update(data).digest('hex');
const isFile = f => fs.statSync(f, { throwIfNoEntry: false })?.isFile();
const names = dir => { try { return fs.readdirSync(dir).sort(); } catch { return []; } };
const KITS = path.join(process.env['ProgramFiles(x86)'] || '', 'Windows Kits', '10', 'Include');
// "Note: including file:   C:\...", in the language of the compiler.
const INCLUDED = /^[^:\r\n]+:[^:\r\n]+:\s+((?:[A-Za-z]:|\.)[\\/][^\r\n]*?)\s*$/;

function plan(bat) {
  const dir = path.dirname(bat), text = fs.readFileSync(bat, 'utf8'), studio = /call "([^"]+)[\\/]VC[\\/]Auxiliary/i.exec(text)?.[1];
  const made = [...text.matchAll(/\/Fe:"?([^\s"]+)"?/g)].map(m => m[1]);
  // The compiler's own files are not read each time: another version of them stands in another folder.
  const tools = studio ? names(path.join(studio, 'VC', 'Tools', 'MSVC')) : [], key = sha(JSON.stringify([1, text, studio, tools, names(KITS)]));
  const own = f => !(studio && f.toLowerCase().startsWith(studio.toLowerCase())) && !f.toLowerCase().startsWith(path.dirname(KITS).toLowerCase());
  return { dir, text, made, key, own, place: store() && made.length ? path.join(store(), key) : null };
}
// A path in the test's own folder, which has another name each time, is kept from there.
const local = (dir, f) => { const full = path.resolve(dir, f), r = path.relative(dir, full); return r.startsWith('..') || path.isAbsolute(r) ? full : './' + r; };

function kept(p) {
  if (!p.place) return null;
  try {
    const note = JSON.parse(fs.readFileSync(path.join(p.place, 'made-of.json'), 'utf8'));
    for (const [f, was] of note.from) if (sha(fs.readFileSync(path.resolve(p.dir, f))) !== was) return null;
    for (const [f, was] of note.made) if (sha(fs.readFileSync(path.join(p.place, f))) !== was) return null;
    for (const [f] of note.made) fs.copyFileSync(path.join(p.place, f), path.join(p.dir, f));
    return { status: 0, code: 0, stdout: note.said, stderr: '', out: note.said, kept: true };
  } catch { return null; }  // there is none, or a file it was made of is gone
}
function keep(p, before, status, stdout, stderr) {
  const lines = stdout.split(/\r?\n/), said = lines.filter(l => !(INCLUDED.test(l) && isFile(path.resolve(p.dir, INCLUDED.exec(l)[1])))).join('\n');
  const r = { status, code: status, stdout: said, stderr, out: said + stderr };
  if (!p.place || status !== 0 || !p.made.every(f => isFile(path.join(p.dir, f)))) return r;
  const from = new Map(before);
  for (const l of lines) { const f = INCLUDED.exec(l)?.[1], full = f && path.resolve(p.dir, f); if (full && isFile(full) && p.own(full)) { const at = local(p.dir, full); if (!from.has(at)) from.set(at, sha(fs.readFileSync(full))); } }
  try {
    const next = p.place + '.' + randomUUID();
    fs.mkdirSync(next, { recursive: true });
    for (const f of p.made) fs.copyFileSync(path.join(p.dir, f), path.join(next, f));
    fs.writeFileSync(path.join(next, 'made-of.json'), JSON.stringify({ from: [...from], made: p.made.map(f => [f, sha(fs.readFileSync(path.join(next, f)))]), said }));
    fs.rmSync(p.place, { recursive: true, force: true });
    fs.renameSync(next, p.place);
    for (const f of names(store())) { const old = path.join(store(), f); if (Date.now() - fs.statSync(old).mtimeMs > 14 * 86400000) fs.rmSync(old, { recursive: true, force: true }); }
  } catch { /* another run keeps the same one */ }
  return r;
}
// What the command names itself: sources and libraries.
function given(p) {
  const words = [...p.text.matchAll(/"([^"\r\n]+)"|([^\s"]+)/g)].map(m => m[1] ?? m[2]), dirs = [...p.text.matchAll(/\/LIBPATH:"?([^"\r\n]+?)"?(?=\s|$)/g)].map(m => m[1]);
  const files = words.filter(w => /\.(?:c|cpp|cc|h|lib|def|rc)$/i.test(w)).flatMap(w => [path.resolve(p.dir, w), ...dirs.map(d => path.resolve(d, w))]).filter(f => isFile(f) && p.own(f));
  return files.map(f => [local(p.dir, f), sha(fs.readFileSync(f))]);
}
const env = () => ({ ...process.env, CL: `${process.env.CL || ''} /showIncludes`.trim() }), ask = bat => ['cmd.exe', ['/d', '/c', bat]];

export function buildOnceSync(bat) {
  const p = plan(bat), had = kept(p); if (had) return had;
  const before = given(p), r = spawnSync(...ask(bat), { encoding: 'utf8', env: env(), windowsHide: true, maxBuffer: 1 << 28, timeout: 600000 });
  return keep(p, before, r.status, r.stdout ?? '', (r.stderr ?? '') + (r.error?.message ?? ''));
}
export async function buildOnce(bat) {
  const p = plan(bat), had = kept(p); if (had) return had;
  const before = given(p), said = ['', ''], c = spawn(...ask(bat), { env: env(), windowsHide: true, timeout: 600000 });
  [c.stdout, c.stderr].forEach((s, i) => s.setEncoding('utf8').on('data', d => { said[i] += d; }));
  const status = await new Promise(done => { c.on('error', e => { said[1] += e.message; done(1); }); c.on('close', done); });
  return keep(p, before, status, ...said);
}
