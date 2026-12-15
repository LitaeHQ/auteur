#!/usr/bin/env node
// Auteur (GTA VI Engine Cockpit) MCP server: a running GTA VI as a programmable engine for an AI agent. Plain
// Node, no dependencies: MCP over stdio is newline-delimited JSON-RPC, written out here so there is nothing to
// install or keep up to date.
//
// Names that are an interface and stay as they are: the server answers as "auteur", the pipe is \\.\pipe\auteur,
// and the environment variables are AUTEUR_*. MCP configurations and installed addons depend on them.
//
// This file is only the tools' faces. The language, the game connection and the knowledge base live in the
// language's own thread (lang/worker.mjs), so nothing a script does can hang the server.
import { LanguageHost } from './lang/host.mjs';

const VERSION = '1.0.0';
const SERVER_NAME = 'auteur';  // what MCP clients have this server registered as
const TITLE = 'Auteur (GTA VI Engine Cockpit)';
const PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const lang = new LanguageHost();
class ToolError extends Error {}

const INSTRUCTIONS = `Auteur (GTA VI Engine Cockpit) puts you in the cockpit of a running GTA VI (story mode, offline): a programmable runtime inside the game process, with the engine's own primitives in your hands. Use it whenever the user wants something to happen in the game, or asks about the game.

The game is a language you write in. The run tool executes a script (the body of an async JavaScript function) whose globals are the engine: me, entity, spawn, group, scene, world, looks, metaped, cam, anim, scripts, hooks, trace, mem, native, game, facts, wiki, plus until / cond / check / log / shot. Entities are addressed by handle: nothing has to be "selected", near the player, or clicked. One script does a whole request: look things up, act, wait for the outcome, check it, return what happened.

  const [model] = await facts.query("ped", { where: { tag: "dancer" }, limit: 1 });
  const cast = await spawn.peds(model, 12, { formation: "line", spacing: 0.8, facing: me, hold: true });  // one call: a Group
  await check("all 12 exist", () => cast.length === 12);
  await shot({ focus: cast, distance: 8 });
  return cast.report();

How to work:
1. help and run are all you need. Call help with the goal in the user's words: one answer gives where the player is now, a plan (every part of the request with the engine call that does it, and a script sketch), the answer itself when the game's data holds it (the fastest, the cheapest, the nearest), the things the goal names, the current calls, the game's own scripts about it, a written recipe, and known limits. help("name") prints one call in full; help with no goal prints the whole language. If help says its reading is partial, resolve the gaps before acting.
2. Then write ONE run script for the whole request. Loops are fine. Return or log what the user should hear.
3. Engine first. Act by handle with the language's own calls: spawn.peds / spawn.ped / spawn.vehicle, ped.hold() / face() / wearLook() / setBody() / scenario(), group.*, looks.*, metaped.*, me.switchTo(), me.teleport(), cam.*, anim.*. Headings are DEGREES everywhere in the language; the game's raw heading natives are RADIANS, and native.info(name) states a native's unit and the call to prefer.
4. Knowledge before experiments: facts.query() returns available figures and records. Use explain: true for coverage and compatibility warnings. facts.schema(kind) shows the fields. Model sizes and seat slots are cached and can be missing. Never spawn things to measure them and never answer from other GTA games.
5. How does the game itself do it? Read its own scripts before guessing: scripts.search(words) finds them, scripts.source(name, { search }) shows the lines, scripts.callers(NATIVE) shows the exact arguments the game passes. hooks.watch(natives) records what the game calls live. anim.clips(words) lists animation dictionaries and their clips; a dictionary is an asset, not a playable scenario.
6. Perception is one call: world.scan() returns every vehicle and person around with position, speed, health and driver; world.pools() the engine's own pools where this build has them. Act on many with native.batch([...]) in one frame.
7. Waiting belongs in the game: until.near(), until.native(), until.any({ arrived: cond.near(...), wrecked: cond.dead(...) }) are checked inside the game subject to the frame budget and cost one request. Never loop with sleep to watch something. For a recurring task within the frame budget, game.every(); for text on the player's screen, game.hud().
8. Say what should be true afterwards with check("label", fn): the result lists each check as passed or failed, and that is what you report. A call that returns without an error has been verified by the language itself where it could be (a seat, a teleport, a switch); an error says what to use instead. An answer of unsupported, failed, decided: false or supported: false is the truth about this build: report it, never present it as done.
9. Any native: every entity has the game's natives as methods (car.$.SET_VEHICLE_DOORS_LOCKED(2), ped.task.WANDER_STANDARD(10, 10)), and native.NAME(...) reaches all 6,829. native.find() shows each one's trust; one that never ran here is a guess: say so before relying on it and never try one while the player is flying or falling. The game remembers natives it stopped inside and refuses them.
10. A script the user should not wait for (a long drive, "tell me when") is run with background: true; routines lists and stops those.

Be direct: do what was asked and report what the game answered, checks included. This is a single-player game; most changes are undone by the same call. Say so when something is not easily undone (deleting vehicles or peds, mem.write).`;

// A value as one readable line of JSON, or a few when it is long.
function compact(v) {
  const flat = JSON.stringify(v);
  if (flat === undefined) return 'done';
  if (flat.length <= 400) return flat;
  const pretty = JSON.stringify(v, null, 1).replace(/\[\n\s+(-?[\d.]+),\n\s+(-?[\d.]+)(?:,\n\s+(-?[\d.]+))?\n\s+\]/g, (_, a, b, c) => (c === undefined ? `[${a}, ${b}]` : `[${a}, ${b}, ${c}]`));
  return pretty.length > 14000 ? pretty.slice(0, 14000) + '\n... (cut: return less, select fewer fields, or log the part you need)' : pretty;
}

const TOOLS = [
  {
    name: 'help',
    description: 'Auteur (GTA VI Engine Cockpit). Start here: with run, this is all you need. Give the goal in the user\'s words ("spawn 20 dancers in a line facing me, never flee", "switch to Jason", "fastest motorcycle", "how does the game start a lap dance") and get, in one answer: where the player is and what is around right now; a plan that covers every part of the request (what to spawn, how to arrange it, which look, how it should behave) with the engine call for each part and a script sketch; the answer itself when the game\'s data holds it; the things the goal names with the call for each; the current calls with their signatures; the game\'s own decompiled scripts about it; a written recipe; and known limits. A name of the language ("spawn.peds", "wearLook", "hooks", "until") gives that entry in full. No goal: the whole language reference. Works with the game closed for everything that is knowledge.',
    inputSchema: { type: 'object', properties: { goal: { type: 'string', description: 'What the user wants, in plain words; or a name of the language.' } }, additionalProperties: false },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'run',
    description: 'Run a script in the GTA language against the game engine: the body of an async JavaScript function whose globals are me (the player, a Ped), entity, spawn (spawn.peds for a whole cast), group, scene, world, looks, metaped, cam, anim, scripts (the game\'s live threads and its decompiled sources), hooks, trace, mem, native, game, facts, wiki, until, cond, check, expect, sleep, log, shot, wardrobe. Entities are acted on by handle (ped.hold(), ped.face(me), ped.wearLook(i), ped.setBody({...}), me.switchTo("Jason")); headings are degrees. Returns the script\'s return value, its log lines, each check as passed or failed, the game\'s own messages and any pictures. One script does a whole request: look up, act, wait for the outcome, check. Example: const cast = await spawn.peds("cs_mandy", 5, { formation: "line", facing: me, hold: true }); await check("five exist", () => cast.length === 5); return cast.report(); Knowledge calls (facts.*, wiki.*, scripts.search / source / callers, anim.clips, native.find / info) also run with the game closed.',
    inputSchema: {
      type: 'object',
      properties: {
        code: { type: 'string', description: 'The script. Use await on every call that touches the game; return or log() what you want back.' },
        timeout_s: { type: 'integer', minimum: 1, maximum: 3600, default: 60, description: 'Stop the script after this long.' },
        background: { description: 'true (or a name) to keep the script running after this call returns: a long drive, a watch, a timer. See routines.', type: ['boolean', 'string'] },
      },
      required: ['code'], additionalProperties: false,
    },
  },
  {
    name: 'find',
    description: 'One search over everything known about the game, by words: vehicles, weapons, places, interiors, areas, peds, clothing, animations (scenarios, and clip dictionaries marked as assets), radio stations, weather types, the game\'s natives (with units where they matter), the language, example scripts, wiki pages; with kind "script" the game\'s own decompiled scripts (by name, by the names they use, by the natives they call), and with kind "clip" its animation dictionaries and clips. Each match comes with the call that uses it. kind narrows it. For a ranking or a filter ("fastest", "under $50,000", "near me") use help or facts.query in a script instead.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Words to look for.' },
        kind: { type: 'string', description: 'Only this kind: vehicle, weapon, weapontype, place, interior, area, ped, clothing, animation, object, radio, weather, native, api, example, script (the game\'s decompiled scripts), clip (animation dictionaries and clips), wiki.' },
        limit: { type: 'integer', minimum: 1, maximum: 60, default: 12 },
      },
      required: ['query'], additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'status',
    description: 'Is the game reachable and what is going on in it: the player (where, in what, health), what is around, the game clock, the engine addon\'s version, game-side jobs and background routines running, what an earlier game session was doing if it stopped, and what the knowledge base holds (records, decompiled scripts, animation clips) with build compatibility warnings.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'screenshot',
    description: 'A picture of the game window as it is now, to see the result of what you did. Don\'t take one only to confirm what a return value or a check already says.',
    inputSchema: { type: 'object', properties: { max_width: { type: 'integer', minimum: 320, maximum: 2560, default: 1280 } }, additionalProperties: false },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'wiki',
    description: 'gta.wiki, the GTA encyclopedia (local copy of all 25,000 articles, GTA VI pages first): search it with query, or read a page as plain text with title (and section). For what something is, where it is found, how a mission or feature works, story unlocks. Pages can describe other GTA games: each says which.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Words to search for.' },
        title: { type: 'string', description: 'Exact page title to read.' },
        section: { type: 'string', description: 'Only this section of the page.' },
        max_chars: { type: 'integer', minimum: 500, maximum: 30000, default: 6000 },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'routines',
    description: 'Background scripts started by run with background: their state, latest log lines, checks and result. Pass stop to end one.',
    inputSchema: { type: 'object', properties: { stop: { type: 'string', description: 'Name of the routine to stop.' } }, additionalProperties: false },
  },
  {
    name: 'inspect',
    description: 'Inspect a live entity, group, ledger, MetaPed appearance components, active appearance policy, activity/AnimScene readiness, or pending operations without running a full script.',
    inputSchema: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['entity', 'group', 'ledger', 'metaped', 'policy', 'activity', 'operations', 'capabilities'], default: 'entity', description: 'What to inspect.' },
        target: { type: 'string', default: 'me', description: 'Entity handle, ledger id ("ped:1"), group name, activity name, or "me".' },
        name: { type: 'string', description: 'Optional group name when kind is "group".' },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'probe',
    description: 'Plan or execute a bounded, explicitly audited engine experiment (camera, script threads, MetaPed, AnimScene, ground, anim dict, script reflection) and view its build-scoped evidence.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['plan', 'run'], default: 'plan', description: '"plan" lists supported probes without executing; "run" executes one named probe with cleanup.' },
        name: { type: 'string', description: 'Probe name from probe(action:"plan").' },
        dict: { type: 'string', description: 'Optional animation dictionary name for anim_dict_load.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'record',
    description: 'Start, check, or stop a recording of engine operations with an optional ViceHook native trace, for activity discovery and replay. In a script, hooks.watch(natives) records the game\'s own native calls with arguments where the addon has its hook engine.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['start', 'status', 'stop'], default: 'status' },
        include: { type: 'array', items: { type: 'string' }, description: 'Optional native namespaces or names to arm in ViceHook tracer (e.g. ["TASK", "ANIMSCENE", "SCRIPT"]).' },
        duration: { type: 'integer', minimum: 500, maximum: 300000, default: 15000, description: 'Capture duration hint in ms.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'capabilities',
    description: 'What the engine addon running in the game can do in this build: each provider (spawn, looks, body, metaped, camera, animation, script VM, hooks, memory, pools...) with whether it is available, its operations, and the reason where it is not. The answer to "is this unsupported here or did I call it wrong".',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
  },
];

function runResult(r) {
  const parts = [];
  if (r.logs && r.logs.length) parts.push(r.logs.join('\n'));
  if (r.ok) parts.push(r.value === undefined ? '=> done' : '=> ' + compact(r.value));
  else parts.push('ERROR: ' + r.error);
  if (r.checks && r.checks.length) {
    const failed = r.checks.filter(c => !c.ok).length;
    parts.push(`Checks (${r.checks.length - failed} passed, ${failed} FAILED):\n` + r.checks.map(c => `  ${c.ok ? 'passed' : 'FAILED'}: ${c.label}${c.got !== undefined ? `  (got ${JSON.stringify(c.got)})` : ''}`).join('\n'));
  }
  if (r.said && r.said.length) parts.push('The game log said:\n' + r.said.map(l => '  ' + l).join('\n'));
  parts.push(`(${r.ms} ms; ${r.calls} request(s) to the game carrying ${r.natives ?? 0} native call(s))`);
  const content = (r.images || []).map(im => ({ type: 'image', data: im.data, mimeType: im.mimeType }));
  content.push({ type: 'text', text: parts.join('\n') });
  return content;
}

const handlers = {
  async help({ goal } = {}) {
    if (!goal || !goal.trim()) return await lang.ask('reference');
    return await lang.ask('orient', { goal });
  },

  async run({ code, timeout_s = 60, background }, requestId) {
    if (typeof code !== 'string' || !code.trim()) throw new ToolError('"code" is the script: the body of an async function in the GTA language (help lists what it can use).');
    if (background) {
      const name = typeof background === 'string' ? background : 'routine';
      await lang.start(name, code, { timeoutMs: Math.min(Math.max(timeout_s, 60), 3600) * 1000 });
      return `Started "${name}" in the background. It keeps running after this call; routines shows its log and result, routines with stop: "${name}" ends it.`;
    }
    const r = await lang.run(code, { requestId, timeoutMs: Math.min(Math.max(timeout_s, 1), 600) * 1000 });
    const content = runResult(r);
    if (!r.ok) { const e = new ToolError(content[content.length - 1].text); e.content = content; throw e; }
    return content;
  },

  async find(args) {
    if (!args || typeof args.query !== 'string' || !args.query.trim()) throw new ToolError('"query" is the words to look for.');
    return await lang.ask('find', { args });
  },

  async status() { return await lang.ask('status', {}, 45000); },

  async screenshot({ max_width = 1280 } = {}) {
    const r = await lang.run(`await shot({ maxWidth: ${Number(max_width) || 1280} })`, { timeoutMs: 40000 });
    if (!r.ok) throw new ToolError(r.error);
    return (r.images || []).map(im => [{ type: 'image', data: im.data, mimeType: im.mimeType }, { type: 'text', text: im.note || 'the game window' }]).flat();
  },

  async wiki(args = {}) { return await lang.ask('wiki', { args }); },
  async capabilities() { return await lang.ask('capabilities'); },
  async inspect(args = {}) { return await lang.ask('inspect', { args }); },
  async probe(args = {}) { return await lang.ask('probe', { args }); },
  async record(args = {}) { return await lang.ask('record', { args }); },

  async routines({ stop } = {}) {
    if (stop) await lang.stop(stop);
    const list = await lang.routines();
    if (!list.length) return 'No background routines.';
    return list.map(r => {
      let line = `${r.name}: ${r.state}, ${r.seconds} s`;
      if (r.result) line += r.result.ok ? `, returned ${compact(r.result.value)}` : `, error: ${r.result.error}`;
      if (r.checks && r.checks.length) line += '\n' + r.checks.map(c => `    ${c.ok ? 'passed' : 'FAILED'}: ${c.label}`).join('\n');
      return line + (r.logs.length ? '\n' + r.logs.map(l => '    ' + l).join('\n') : '');
    }).join('\n');
  },
};

// ---------------------------------------------------------------------------------------------
//  MCP over stdio
// ---------------------------------------------------------------------------------------------
function send(msg) { process.stdout.write(JSON.stringify(msg) + '\n'); }

async function onMessage(msg) {
  const { id, method, params } = msg;
  const reply = result => { if (id !== undefined && id !== null) send({ jsonrpc: '2.0', id, result }); };
  const fail = (code, message) => { if (id !== undefined && id !== null) send({ jsonrpc: '2.0', id, error: { code, message } }); };
  switch (method) {
    case 'notifications/cancelled': if (params?.requestId != null) lang.cancel(params.requestId); return;
    case 'initialize': {
      const asked = params && params.protocolVersion;
      return reply({
        protocolVersion: PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: SERVER_NAME, title: TITLE, version: VERSION },
        instructions: INSTRUCTIONS,
      });
    }
    case 'ping': return reply({});
    case 'tools/list': return reply({ tools: TOOLS });
    case 'tools/call': {
      const name = params && params.name;
      const handler = handlers[name];
      if (!handler) return fail(-32602, `Unknown tool: ${name}. Tools: ${TOOLS.map(t => t.name).join(', ')}.`);
      const args = (params && params.arguments) || {};
      const meter = process.env.AUTEUR_BENCH === '1';
      const start = meter ? await lang.ask('requests') : 0;
      try {
        const out = await handler(args, id);
        const requests = meter ? (await lang.ask('requests')) - start : undefined;
        const content = typeof out === 'string' ? [{ type: 'text', text: out }] : out;
        return reply({ content, ...(meter ? { _meta: { requests } } : {}) });
      } catch (e) {
        if (!(e instanceof ToolError)) process.stderr.write(`[auteur] ${name}: ${e.stack || e}\n`);
        const content = e.content || [{ type: 'text', text: e.message || String(e) }];
        return reply({ content, isError: true, ...(meter ? { _meta: { requests: (await lang.ask('requests')) - start } } : {}) });
      }
    }
    default:
      if (id === undefined || id === null) return;  // a notification (initialized, cancelled...)
      return fail(-32601, `Method not found: ${method}`);
  }
}

let stdinBuf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => {
  stdinBuf += chunk;
  for (let i; (i = stdinBuf.indexOf('\n')) >= 0;) {
    const line = stdinBuf.slice(0, i).trim();
    stdinBuf = stdinBuf.slice(i + 1);
    if (!line) continue;
    let msg;
    try { msg = JSON.parse(line); } catch { send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); continue; }
    onMessage(msg).catch(e => process.stderr.write(`[auteur] ${e.stack || e}\n`));
  }
});
process.stdin.on('end', () => process.exit(0));
process.on('uncaughtException', e => process.stderr.write(`[auteur] ${e.stack || e}\n`));
process.on('unhandledRejection', e => process.stderr.write(`[auteur] ${(e && e.stack) || e}\n`));
