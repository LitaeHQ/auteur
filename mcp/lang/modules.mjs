// Language modules: every .mjs file in mcp/lang/modules/ adds to the GTA language without editing engine.mjs or
// api.mjs. A module exports:
//
//   api      reference entries, exactly like those in api.mjs ({ name, sig, returns, tags, summary, example }).
//            An entry with the name of an existing one replaces it. Optional per entry: changes (what it changes in
//            the world, for the verification contract), required (result fields that must be present).
//   install  (ctx) => ({ globals, into }) called once per script.
//            globals: new top-level names ({ prefab: { build() {} } }).
//            into:    members added to (or replacing those of) what exists: a namespace (world, cam, game, spawn,
//                     anim, native is not one), or a class (Entity, Ped, Vehicle, Player, Group) whose methods use
//                     `this` as the entity. { world: { raycast() {} }, Entity: { async scale(n) {} } }
//   checks   scripts for tools/check/verify.mjs, in its format ({ name, code, in?: ['sim' | 'game'], changes?: true, timeoutS?: 90 }).
//
// ctx (see scope() in engine.mjs for each): E the engine, s the session, req(op, params, opts) one request to the
// addon, op(name, params, opts) the same with its envelope settled (throws with the reason when the addon says
// unsupported / failed / refused; returns the value with .state), calls([{ name, args }]) natives in one frame,
// call1(name, ...args), cond, until, awaitConds, sleep, log, check, the classes Entity / Ped / Vehicle / Player /
// Group, me, entity(handle), typed(handle), handleOf(entity), point(where), vec(p), GtaError, round, deg, files,
// know() the knowledge base, and globals: every global of the language, other modules' included (read it when a
// call runs, not while installing).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'modules');

export const MODULES = [];
export const MODULE_PROBLEMS = [];  // a module that does not load is left out and named here (status shows it)
for (const file of fs.existsSync(DIR) ? fs.readdirSync(DIR).filter(f => f.endsWith('.mjs')).sort() : []) {
  const name = file.slice(0, -4);
  try {
    const m = await import(pathToFileURL(path.join(DIR, file)).href);
    MODULES.push({ name, api: Array.isArray(m.api) ? m.api : [], install: typeof m.install === 'function' ? m.install : null, checks: Array.isArray(m.checks) ? m.checks : [] });
  } catch (e) {
    MODULE_PROBLEMS.push(`language module "${name}" did not load: ${(e && e.message) || e}`);
  }
}
