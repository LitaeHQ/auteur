// What stays in a game, on disk: one file for each game process, so that two games never write the same one. It says what goes
// on without an agent and with which settings. While the game runs it is there for whoever finds the resident program gone;
// afterwards it is what routines.again() and the preference "stays" start anew from.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const folder = () => path.join(path.resolve(process.env.AUTEUR_DATA || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data')), 'stays');
const KEEP = 5;  // files of games that ended
export const alive = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
export const pipeOf = key => `\\\\.\\pipe\\auteur-stays-${key}`;
export const gameKey = h => `${h.pid}-${Math.round(h.started || 0)}`;
const fileOf = key => path.join(folder(), `${key}.json`);

function read(file) {
  try { const v = JSON.parse(fs.readFileSync(file, 'utf8')); return v?.format === 1 && Array.isArray(v.things) ? v : null; } catch { return null; }
}
// Why a resident of this game ended before it could keep anything: nobody sees what that program prints.
const whyFile = key => path.join(folder(), `${key}.failed.txt`);
export function failedStart(key, why) { try { fs.mkdirSync(folder(), { recursive: true }); fs.writeFileSync(whyFile(key), why); } catch { /* the caller then hears only that it did not start */ } }
export function whyNotStarted(key) { try { const why = fs.readFileSync(whyFile(key), 'utf8'); fs.rmSync(whyFile(key), { force: true }); return why; } catch { return null; } }
export const load = key => read(fileOf(key));
export function save(key, data) {
  fs.mkdirSync(folder(), { recursive: true });
  const temp = `${fileOf(key)}.${process.pid}.tmp`;
  fs.writeFileSync(temp, JSON.stringify({ format: 1, ...data }, null, 1));
  // Somebody who reads it at this moment makes Windows refuse for a few milliseconds.
  for (let i = 0; ; i++) {
    try { fs.renameSync(temp, fileOf(key)); return; }
    catch (e) { if (i >= 20 || !['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) { fs.rmSync(temp, { force: true }); throw e; } Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10); }
  }
}

// The newest game that ended with something still staying in it: { key, ...data } or null. `but`: the game of now.
export function lastGame(but) {
  let names; try { names = fs.readdirSync(folder()); } catch { return null; }
  const ended = names.map(n => /^((\d+)-\d+)\.json$/.exec(n)).filter(m => m && m[1] !== but && (!alive(Number(m[2])) || read(fileOf(m[1]))?.ended))
    .map(m => { try { return { key: m[1], at: fs.statSync(fileOf(m[1])).mtimeMs }; } catch { return null; } }).filter(Boolean).sort((a, b) => b.at - a.at);
  for (const { key } of ended.slice(KEEP)) fs.rmSync(fileOf(key), { force: true });
  const data = ended.length ? load(ended[0].key) : null;
  return data?.things.length ? { key: ended[0].key, ...data } : null;
}
// Only one game takes over what stayed in an earlier one: whoever can rename the file.
export function take(key) {
  try { fs.renameSync(fileOf(key), `${fileOf(key)}.taken`); } catch { return null; }
  const data = read(`${fileOf(key)}.taken`);
  fs.rmSync(`${fileOf(key)}.taken`, { force: true });
  return data;
}
