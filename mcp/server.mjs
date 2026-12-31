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
import { tooOld } from './node_version.mjs';
import fs from 'node:fs';
import { cut } from './cut.mjs';
import { LanguageHost } from './lang/host.mjs';
import { readScript } from './lang/data_files.mjs';
import { suppliedReview, suppliedSourceKinds } from './lang/supplied-review.mjs';

const VERSION = '1.0.0';
const SERVER_NAME = 'auteur';  // what MCP clients have this server registered as
const TITLE = 'Auteur | GTA 6 (GTA VI) MCP Server';
const PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];
export const lang = new LanguageHost();
class ToolError extends Error {}

// What an agent reads first: written in instructions.mjs around the capability card, which is generated from the
// reference, so it never names a call this build of the language does not have. The language's thread writes it: the
// reference and every language module behind it are loaded there once, not a second time here.
let told = null;
const instructions = () => told ??= lang.ask('instructions').catch(async e => {
  // The thread did not answer: the client still has to be told, so it is written here after all.
  process.stderr.write(`[auteur] instructions: ${e.message}\n`);
  return (await import('./instructions.mjs')).instructions();
});

// A value as one readable line of JSON, or a few when it is long.
function compact(v) {
  const flat = JSON.stringify(v);
  if (flat === undefined) return 'done';
  if (flat.length <= 400) return flat;
  const pretty = JSON.stringify(v, null, 1).replace(/\[\n\s+(-?[\d.]+),\n\s+(-?[\d.]+)(?:,\n\s+(-?[\d.]+))?\n\s+\]/g, (_, a, b, c) => (c === undefined ? `[${a}, ${b}]` : `[${a}, ${b}, ${c}]`));
  return cut(pretty, 14000, { how: 'the server', whole: flat });
}

const TOOLS = [
  {
    name: 'help',
    description: 'Auteur (GTA VI Engine Cockpit). Three uses. (1) The whole request in the user\'s words, in English, all its steps at once ("spawn a red sports car, make it night and film it", "fastest motorcycle", "how does the game start a handshake"): answers with one script that does all its steps in order where it can write it, the calls for it with options and an example, the records and figures the game\'s data holds about it, and "Not possible" with what comes nearest when the game can\'t do it. Start here; when the answer says every step is in its script, run that script and look nothing up. (2) A name of the language ("prefab.build", "me.goto", "timeline") prints that entry in full, several with commas between them each ("Ped.follow, sound.play"): for a call that was only named, or whose text ended in "...". Words to search for go in the same call after a semicolon ("Ped.follow, sound.play; wedding cake; door bell"): ask for all that is still missing at once. (3) An area or namespace ("vehicles", "people", "world", "screen", "game", "law", "production") lists its calls with a line each. With no goal: every call by name. Explicit scope "supplied" offers offline guidance for already supplied or authored sources, without inspecting the game or files. Works with the game closed for everything that is knowledge.',
    inputSchema: { type: 'object', properties: {
      goal: { type: 'string', description: 'What the user wants, in plain words; or a name of the language.' },
      scope: { type: 'string', enum: ['supplied'], description: 'Use supplied for an offline review of already provided media or authored models. It never queries the game, opens files or executes a plan.' },
      sources: { type: 'array', uniqueItems: true, maxItems: suppliedSourceKinds.length,
        items: { type: 'string', enum: suppliedSourceKinds }, description: 'Only with scope supplied. Declared evidence types (not paths or evidence verification). Omit to receive contract requirements.' },
    }, additionalProperties: false },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'run',
    description: 'Run a script in the GTA language against the game: the body of an async JavaScript function whose globals are the game (the server\'s instructions list them, help() prints them again: the player, entities, spawning and prefabs, the world, police, camera and timelines, capture, HUD and sound, story and events, the game\'s natives and scripts, what is known). One script does a whole request: look up, act, wait for the outcome, check it, return what happened. It answers with the return value, the log lines, each check(label, fn) as passed or failed, what was sent but not confirmed, the game\'s own messages and any pictures; when it fails part-way, also what the game had already been asked and what the script left in the world. A script\'s variables end with it: name what you will want again (await car.name("getaway"), later await entity("getaway")) or keep values with state.set. Angles are degrees and distances metres. Knowledge calls (facts.*, wiki.*, game.routes, scripts.search / source / callers, native.find / info) and setup.* (how this user starts the game, notes about their launcher) also run with the game closed.',
    inputSchema: {
      type: 'object',
      properties: {
        code: { type: 'string', description: 'The script. Use await on every call that touches the game; return or log() what you want back.' },
        file: { type: 'string', description: 'In place of code: the whole path of a file with the script ("C:/work/film.js"), of any length. For a long script, one you will run again with changes, or one with much data: put thousands of numbers in a JSON, CSV or binary file beside it and read them in the script with await file.read("walk.json"), which counts from the script\'s folder. Errors give the line in your file.' },
        timeout_s: { type: 'integer', minimum: 1, maximum: 3600, default: 60, description: 'Stop the script after this long.' },
        background: { description: 'true (or a name) to keep the script running after this call returns: a long drive, a watch, a timer. See routines.', type: ['boolean', 'string'] },
        stay: { type: 'string', description: 'A name: the script goes on as long as the game runs, also when this chat and the agent are closed, for what the user wants to keep ("from now on", "always", a mod). timeout_s does not count. See routines; in a script: routines.start(..., { stay: true }).' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'find',
    description: 'One search over everything known about the game, by words: vehicles, weapons, places, interiors, areas, peds, clothing, animations (scenarios, and clip dictionaries marked as assets), radio stations, weather types, the game\'s natives (with units where they matter), the language, example scripts, wiki pages; with kind "script" the game\'s own decompiled scripts (by name, by the names they use, by the natives they call), and with kind "clip" its animation dictionaries and clips. Each match comes with the call that uses it. Several things at once with a semicolon between them ("wedding cake; delivery van"). Not needed beside a help lookup: help("Name.one, Name.two; wedding cake") searches too. kind narrows it. For a ranking or a filter ("fastest", "under $50,000", "near me") use help or facts.query in a script instead.',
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
    description: 'Is the game reachable (if not: how this user starts it, or what to ask them) and what is going on in it: the player (where, in what, health), what is around, the game clock, the engine addon\'s version, game-side jobs and background routines, and what the knowledge base holds. When the game is gone or was gone: what its journal says it had been asked and never answered, what was running across frames, and whether the launcher logged a crash.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'screenshot',
    description: 'A picture of the game window as it is now, overlay text included. In a script, shot() does the same and capture.sheet() shows a few seconds of motion as one picture. Look when the result is visual; don\'t take one only to confirm what a return value or a check already says.',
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
    description: 'What goes on by itself: background scripts of this session, and what stays in the game without an agent (scripts, missions and rules, also of other agents and earlier chats) with who began it, since when, its state, last error, what it owns, latest log lines and result. Pass stop to end one; what a staying one made is taken away with it.',
    inputSchema: { type: 'object', properties: { stop: { type: 'string', description: 'Name of the one to stop, or "all" for everything that stays in the game.' } }, additionalProperties: false },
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

const LONG = 5000;  // characters of a script from which on a file is the easier way
function runResult(r) {
  const parts = [];
  if (r.logs && r.logs.length) parts.push(r.logs.join('\n'));
  if (r.ok) parts.push(r.value === undefined ? '=> done' : '=> ' + (r.text ? r.value : compact(r.value)));
  else parts.push('ERROR: ' + r.error);
  if (!r.ok && r.trail && r.trail.length) parts.push('What the game was asked before that, in order (what was answered has happened and stands):\n' + r.trail.map(l => '  ' + l).join('\n'));
  if (r.checks && r.checks.length) {
    const failed = r.checks.filter(c => !c.ok).length;
    parts.push(`Checks (${r.checks.length - failed} passed, ${failed} FAILED):\n` + r.checks.map(c => `  ${c.ok ? 'passed' : 'FAILED'}: ${c.label}${c.got !== undefined ? `  (got ${JSON.stringify(c.got)})` : ''}`).join('\n'));
  }
  if (r.notices && r.notices.length) parts.push('The game, by itself (not this script\'s doing; check what you rely on):\n' + r.notices.map(l => '  ' + l).join('\n'));
  if (r.also && r.also.length) parts.push('Also done, without being asked for:\n' + r.also.map(l => '  ' + l).join('\n'));
  if (r.left && r.left.length) parts.push('Created by this script before it failed, and still in the world (use them with entity("id"), or delete them):\n' + r.left.map(l => '  ' + l).join('\n'));
  if (r.unconfirmed && r.unconfirmed.length) parts.push('Not fully read back from the game (each says what was left open; the rest of it was confirmed):\n' + r.unconfirmed.map(l => '  ' + l).join('\n'));
  if (r.said && r.said.length) parts.push('The game log said:\n' + r.said.map(l => '  ' + l).join('\n'));
  parts.push(`(${r.ms} ms; ${r.calls} request(s) to the game carrying ${r.natives ?? 0} native call(s))`);
  const content = (r.images || []).map(im => ({ type: 'image', data: im.data, mimeType: im.mimeType }));
  content.push({ type: 'text', text: parts.join('\n') });
  return content;
}

const handlers = {
  async help({ goal, scope, sources } = {}) {
    if (scope !== undefined && scope !== 'supplied') throw new ToolError('The only explicit help scope is "supplied"; omit scope for ordinary help.');
    if (scope === 'supplied') {
      try { return JSON.stringify(suppliedReview({ goal, sources }, (await import('./lang/api.mjs')).API), null, 2); }
      catch (e) { throw new ToolError(e.message); }
    }
    if (sources !== undefined) throw new ToolError('Source types require help scope "supplied".');
    if (!goal || !goal.trim()) return await lang.ask('reference');
    return await lang.ask('orient', { goal });
  },

  async run({ code, file, timeout_s = 60, background, stay }, requestId) {
    const typed = typeof code === 'string' && code.trim() ? code : null;
    if (file !== undefined) {
      if (typed) throw new ToolError('Give the script once: as "code" (its text) or as "file" (the path of a file that has it).');
      try { ({ code, file } = readScript(file)); } catch (e) { throw new ToolError(e.message); }
    } else if (!typed) throw new ToolError('"code" is the script: the body of an async function in the GTA language (help lists what it can use). Or "file": the path of a file that has it.');
    else if (/^\s*["']?(?:[A-Za-z]:)?[\\/.][^\n;(){}*]*\.m?js["']?\s*$/.test(code)) throw new ToolError(`"code" is the text of a script, and this is the path of one. Give it as "file": ${JSON.stringify(code.trim().replace(/^["']|["']$/g, ''))}.`);
    if (stay) {
      if (typeof stay !== 'string') throw new ToolError('"stay" is the name the script goes on under.');
      const r = await lang.start(stay, code, { stay: true, file });
      return `"${r.name}" ${r.state === 'finished' ? `has run to its end already, and returned ${compact(r.value)}` : `stays in the game ${r.stays}, also without this chat`}. routines shows how it stands, routines with stop: "${r.name}" ends it and takes back what it made.`;
    }
    if (background) {
      const name = typeof background === 'string' ? background : 'routine';
      await lang.start(name, code, { timeoutMs: Math.min(Math.max(timeout_s, 60), 3600) * 1000, file });
      return `Started "${name}" in the background. It keeps running after this call; routines shows its log and result, routines with stop: "${name}" ends it.`;
    }
    const r = await lang.run(code, { requestId, file, timeoutMs: Math.min(Math.max(timeout_s, 1), 600) * 1000 });
    const content = runResult(r);
    // Now it would be typed a second time, all of it, for one line.
    if (!r.ok && typed?.length > LONG) content[content.length - 1].text += `\nThis script has ${typed.length} characters. Rather than sending all of it again: write it to a file, correct it there and run that with file: "C:/.../script.js". Long lists of numbers go in a data file beside it: await file.read("data.json").`;
    if (!r.ok) { const e = new ToolError(content[content.length - 1].text); e.content = content; throw e; }
    return content;
  },

  async find(args) {
    if (!args || typeof args.query !== 'string' || !args.query.trim()) throw new ToolError('"query" is the words to look for.');
    return await lang.ask('find', { args });
  },

  async status() {
    const r = await lang.ask('status', {}, 90000);
    if (typeof r === 'string') return r;
    return [...(r.images || []).map(im => ({ type: 'image', data: im.data, mimeType: im.mimeType })), { type: 'text', text: r.text }];
  },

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
    let ended = '';
    if (stop) {
      const r = [await lang.ask('endRoutine', { name: stop }, 90000)].flat();
      ended = (r.map(x => `${x.name}: ${x.state}${x.removed ? `, ${x.removed} taken out of the world` : ''}${x.left ? `; still there: ${x.left.join('; ')}` : ''}`).join('\n') || 'Nothing stays in the game.') + '\n';
    }
    const { own, stays } = await lang.ask('goingOn', {}, 90000), list = [...own, ...stays.map(r => ({ ...r, here: true, logs: r.logs ?? [] }))];
    if (!list.length) return ended + 'No background routines.';
    return ended + list.map(r => {
      if (r.here) {
        const { name, state, kind, by, since, seconds, error, owns, uses, mission, fires, checks, logs, result, leftS } = r;
        return [`${name}: ${state === 'running' ? 'stays in the game' : state === 'saved' ? 'stayed in the last game (routines.again(name) in a script starts it in this one)' : state === 'lost' ? 'lost: the program that kept it was ended from outside (routines.again(name) in a script starts it anew)' : state}, a ${kind} by ${by} since ${since}${seconds === undefined ? '' : `, ${seconds} s`}${leftS === undefined ? '' : `, ${leftS} s left`}${fires === undefined ? '' : `, fired ${fires}x`}${error ? `, ${state === 'off' ? 'switched off' : 'last error'}: ${error}` : ''}`,
          ...(mission ? [`mission: ${compact(mission)}`] : []), ...(owns && Object.keys(owns).length ? [`owns: ${compact(owns)}`] : []), ...(uses ? [`uses: ${compact(uses)}`] : []), ...(result?.ok ? [`returned ${compact(result.value)}`] : []),
          ...(checks ?? []).map(c => `${c.ok ? 'passed' : 'FAILED'}: ${c.label}`), ...logs].join('\n    ');
      }
      let line = `${r.name}: ${r.state}, ${r.seconds} s`;
      if (r.result) line += r.result.ok ? `, returned ${compact(r.result.value)}` : `, error: ${r.result.error}`;
      if (r.checks && r.checks.length) line += '\n' + r.checks.map(c => `    ${c.ok ? 'passed' : 'FAILED'}: ${c.label}`).join('\n');
      if (r.result?.also?.length) line += '\n' + r.result.also.map(l => '    also done: ' + l).join('\n');
      return line + (r.logs.length ? '\n' + r.logs.map(l => '    ' + l).join('\n') : '');
    }).join('\n');
  },
};

// ---------------------------------------------------------------------------------------------
//  MCP over stdio
// ---------------------------------------------------------------------------------------------
// Where the answers go. The offline tests put a socket here (tools/lib/test-server.mjs).
export const out = { write: line => process.stdout.write(line) };
function send(msg) { out.write(JSON.stringify(msg) + '\n'); }
// Whether an Auteur listens, read from the list of pipes: looking there opens none. A session without a game stays small.
function gameIsUp() {
  try { return fs.readdirSync('//./pipe/').includes((process.env.AUTEUR_PIPE || 'auteur').replace(/^.*[\\/]/, '')); } catch { return false; }
}

async function onMessage(msg) {
  const { id, method, params } = msg;
  const reply = result => { if (id !== undefined && id !== null) send({ jsonrpc: '2.0', id, result }); };
  const fail = (code, message) => { if (id !== undefined && id !== null) send({ jsonrpc: '2.0', id, error: { code, message } }); };
  switch (method) {
    case 'notifications/cancelled': if (params?.requestId != null) lang.cancel(params.requestId); return;
    case 'initialize': {
      const asked = params && params.protocolVersion;
      // Who makes something that stays in the game is told to whoever finds it there.
      if (typeof params?.clientInfo?.name === 'string') process.env.AUTEUR_AGENT ??= params.clientInfo.name.slice(0, 60);
      if (gameIsUp()) setTimeout(() => lang.warm(), 50).unref();
      return reply({
        protocolVersion: PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: SERVER_NAME, title: TITLE, version: VERSION, websiteUrl: 'https://github.com/LitaeHQ/auteur' },
        instructions: tooOld() ?? await instructions(),
      });
    }
    case 'ping': return reply({});
    case 'tools/list': return reply({ tools: TOOLS });
    case 'tools/call': {
      const name = params && params.name;
      const handler = handlers[name];
      if (tooOld()) return reply({ content: [{ type: 'text', text: tooOld() }], isError: true });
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

// The lines of one client.
export function listen(input) {
  let buf = '';
  input.setEncoding('utf8');
  input.on('data', chunk => {
    buf += chunk;
    for (let i; (i = buf.indexOf('\n')) >= 0;) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      let msg;
      try { msg = JSON.parse(line); } catch { send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); continue; }
      onMessage(msg).catch(e => process.stderr.write(`[auteur] ${e.stack || e}\n`));
    }
  });
}
// Not true only where something else imports this file; a Node too old to know import.meta.main gives undefined.
if (import.meta.main !== false) {
  listen(process.stdin);
  // A client may ask and close at once: what it is told on connecting comes from the language's thread and is still sent.
  process.stdin.on('end', async () => {
    if (told) { await told.catch(() => {}); await new Promise(setImmediate); }
    process.stdout.write('', () => process.exit(0));
  });
  process.on('uncaughtException', e => process.stderr.write(`[auteur] ${e.stack || e}\n`));
  process.on('unhandledRejection', e => process.stderr.write(`[auteur] ${(e && e.stack) || e}\n`));
}
