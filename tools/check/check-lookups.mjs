// node tools/check/check-lookups.mjs [--round 1] [--known] [--only "words"] [--at-once 12] [--model claude-opus-5-6]   (no game needed)
// Whether an agent that has never seen Auteur gets from a player's request to the right calls, or to an honest "can't", and in how
// many lookups. Fresh agents get what a real client gets, the server's instructions and its tools help and find, with the game
// closed and nothing of this repository. Each is sent some requests, one message each, and names the calls it would use.
//   --round n      a list of tools/check/lookup-requests.mjs (default: the newest); --known adds as many of the older lists
//   --read file    score an earlier run again (the answers are kept in .local/lookups), for another list of right answers
//   --write n      a fresh agent writes n new requests: put what would do beside each before you measure
//   --first        no agents: whether help's answer to the request itself names the calls. Free, for while you change something
// "Right" means that every step has its call, in the order of the steps, and that nothing possible is refused. The rest of what is
// named does not count against it, unless there are more than twelve calls: then the agent named a list, not an answer.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { openAgent } from '../lib/fresh-agent.mjs';
import { API } from '../../mcp/lang/api.mjs';
import { callsOf } from '../../mcp/lang/areas.mjs';
import { commandEntry } from '../../mcp/lang/scene-routes.mjs';
import { ASKED } from '../../mcp/knowledge/player_asks.mjs';
import { MORE } from './more-player-asks.mjs';
import { ROUNDS } from './lookup-requests.mjs';

process.setMaxListeners(40);  // each agent is ended when this ends
const root = fileURLToPath(new URL('../../', import.meta.url)), dir = path.join(root, '.local/lookups');

// What an agent wrote as an entry of the reference: "car.repair()", "me.invincible" and "Ped.setPos" are methods of a class that
// another class or a variable of the script has too. null: there is no such call.
const CLASSES = ['Entity', 'Ped', 'Vehicle', 'Group', 'Assembly', 'Door', 'Rope'];
export function entryNamed(said) {
  const name = said.trim().replace(/^await\s+/, '').replace(/[`*]/g, '').replace(/\(.*$/s, '').trim();
  if (!name) return null;
  const own = commandEntry(API, name);
  if (own) return own;
  const [first, ...rest] = name.split('.'), method = rest.join('.');
  if (/^(?:native|\$)$/.test(first) && method || /^_?[A-Z][A-Z0-9]*_[A-Z0-9_]+$/.test(name)) return commandEntry(API, 'native');
  if (!method) return API.find(a => a.name === first) || null;
  if (!CLASSES.includes(first) && API.some(a => a.name.startsWith(first + '.')) && first !== 'me') return API.find(a => new RegExp(`(?:^|[^\\w.])${first}\\.${method.replace(/\W/g, '\\$&')}\\b`).test(a.sig)) || null;
  for (const c of CLASSES) { const e = commandEntry(API, `${c}.${method}`) || API.find(a => a.name === c && new RegExp(`\\.${method.replace(/\W/g, '\\$&')}\\b`).test(a.sig)); if (e) return e; }
  return null;
}
// Calls that go with any request: looking, waiting, checking. They are not counted as calls besides.
const ANY = new Set(['world.scan', 'shot', 'check', 'until', 'sleep', 'log', 'entity', 'help', 'find', 'me', 'me.where', 'facts.query', 'game.status', 'world.find', 'cond', 'state', 'ext']);

const wanted = n => API.find(x => x.name === n || x.name.startsWith(n + ' / ')) || commandEntry(API, n);

export function score(want, answer) {
  const said = /^\W*CALLS\W*:(.*)$/mi.exec(answer)?.[1]?.replace(/\*+/g, '').trim(), no = /^\W*CAN['’]?T\W*:/mi.test(answer);
  const names = said ? said.split(/,(?![^(]*\))|\s>\s|;/).map(s => s.trim()).filter(Boolean) : [], calls = names.map(entryNamed), unknown = names.filter((_, i) => !calls[i]);
  const steps = want.split(/ [>+] /).map(s => s.split('|')), mayRefuse = steps.some(s => s.includes('!'));
  if (no) return { ok: mayRefuse, names, unknown, no, why: mayRefuse ? '' : 'refused' };
  if (want === '!') return { ok: false, names, unknown, no, why: 'not refused' };
  const wants = steps.map(s => s.filter(n => n !== '!').map(n => { const a = wanted(n); if (!a) throw Error('the reference has no ' + n); return a; }));
  const at = wants.map(w => calls.findIndex(a => a && w.includes(a)));
  // In order: each step has one of its calls at or after a call of the step before it.
  let from = 0, ordered = true;
  for (const w of wants) { const i = calls.findIndex((a, k) => k >= from && a && w.includes(a)); if (i < 0) { ordered = false; break; } from = i; }
  const named = new Set(calls.filter(a => a && !ANY.has(a.name))).size;
  const why = at.includes(-1) ? 'no call for step ' + (at.indexOf(-1) + 1) : !ordered && !want.includes(' + ') ? 'other order' : named > 12 ? `${named} calls` : '';
  return { ok: !why, names, unknown, no, why };
}

// After how many lookups an answer had named a call for every step: what comes after that is an agent making sure. A call counts as
// named where a line of an answer begins with it, or where the text writes it out ("me.heal()", "native.PAUSE_CLOCK(...)"). For what
// has to be refused: the first answer that says it is not possible. Infinity: never, so it was found by the agent's own reasoning.
export function shownAfter(want, lookups) {
  const steps = want.split(/ [>+] /).map(s => s.split('|')), left = new Set(steps.keys());
  for (let i = 0; i < lookups.length; i++) {
    const text = lookups[i].answer, asked = String(lookups[i].input.goal ?? '');
    if (/^Not possible/m.test(text) && steps.some(s => s.includes('!'))) return i + 1;
    if (want === '!') continue;
    for (const k of [...left]) if (steps[k].some(n => {
      const a = n !== '!' && wanted(n);
      if (!a) return false;
      if (a.name === 'native') return /\bnative\.[A-Z_]/.test(text) || /^\[native\]/m.test(text);
      return commandEntry(API, asked) === a || text.includes('  ' + a.sig.slice(0, 40)) || text.includes('await ' + a.sig.slice(0, 30)) || new RegExp(`^\\s*(?:\\[api\\] )?${a.name.split(' ')[0].replace(/\W/g, '\\$&')}\\b`, 'm').test(text) || callsOf(a).some(c => new RegExp(`(?<![\\w.])${c.replace(/\W/g, '\\$&')}\\(`, 'i').test(text));
    })) left.delete(k);
    if (!left.size) return i + 1;
  }
  return Infinity;
}

const FIRST = `You are connected to Auteur. The game is closed at the moment, so nothing can be run now. I send you what players ask, one message each; they have nothing to do with one another, and nobody can answer a question of yours. For each, find out with Auteur's lookup tools which calls you would use in your script once the game runs, the way you would for a real user, and do not look up more than you need to be sure. Your answer is one line, nothing else:
CALLS: the calls that do it, in the order they are needed, separated by commas, by their names in Auteur's reference, without arguments
or, when it cannot be done:
CAN'T: why, in a few words
The first one:

`;

async function askAll(list, { atOnce, model }) {
  // One wave: every agent gets its share at once, so that a round takes as long as the slowest of them.
  const batches = Array.from({ length: Math.min(atOnce, Math.ceil(list.length / 3)) }, () => []);
  list.forEach((x, i) => batches[i % batches.length].push(x));  // neighbours of the list are alike: they go to different agents
  const rows = []; let usd = 0, agents = 0;
  const mcp = work => ({ auteur: { command: process.execPath, args: [path.join(root, 'mcp/server.mjs')], cwd: root, env: { AUTEUR_DATA: path.join(work, 'data'), AUTEUR_PIPE: 'auteur-lookups-none' } } });
  const tools = n => n.map(t => 'mcp__auteur__' + t);
  const one = async () => {
    for (let batch; (batch = batches.shift());) {
      agents++;
      const a = openAgent({ mcp, model, usd: 3, allowed: tools(['help', 'find']), denied: tools(['run', 'status', 'screenshot', 'wiki', 'capabilities', 'inspect', 'probe', 'record', 'routines']) });
      let first = true;
      for (const [ask, want] of batch) {
        const t = Date.now(), r = await a.say((first ? FIRST : '') + ask, 3); usd += r.usd; first = false;
        rows.push({ ask, want, answer: r.answer, error: r.error, seconds: Math.round((Date.now() - t) / 1000), lookups: r.calls.map(c => ({ tool: c.name.replace('mcp__auteur__', ''), input: c.input, answer: c.answer })) });
        if (r.error) break;  // its session is over: what is left of the batch is missing, and said so
      }
      await a.end();
    }
  };
  await Promise.all(Array.from({ length: Math.min(atOnce, batches.length) }, one));
  return { rows, usd, agents };
}

const pc = (n, of) => `${n}/${of} (${(100 * n / Math.max(of, 1)).toFixed(1)} %)`;
export function report(rows, asked) {
  const s = rows.map(r => ({ ...r, ...score(r.want, r.answer), n: r.lookups.length, shown: r.lookups.length ? shownAfter(r.want, r.lookups) : 0 }));  // no lookup at all: the instructions were enough
  const ok = s.filter(r => r.ok), can = s.filter(r => !r.want.includes('!')), cant = s.filter(r => r.want === '!'), several = s.filter(r => / [>+] /.test(r.want));
  const steps = Object.entries(s.reduce((m, r) => (m[Math.min(r.n, 5)] = (m[Math.min(r.n, 5)] || 0) + 1, m), {})).map(([n, c]) => `${n === '5' ? '5+' : n}: ${c}`).join(', ');
  const out = [`${s.length} of ${asked} requests answered. Right ${pc(ok.length, s.length)}; right within one lookup ${pc(ok.filter(r => r.n <= 1).length, s.length)}, within two ${pc(ok.filter(r => r.n <= 2).length, s.length)}.`,
    `Right, and the calls were known after at most one lookup (what comes later is making sure) ${pc(ok.filter(r => Math.min(r.shown, r.n) <= 1).length, s.length)}, after two ${pc(ok.filter(r => Math.min(r.shown, r.n) <= 2).length, s.length)}; lookups after that ${(s.filter(r => r.shown < Infinity).reduce((n, r) => n + r.n - r.shown, 0) / s.length).toFixed(2)} each.`,
    `Lookups ${steps} (${(s.reduce((n, r) => n + r.n, 0) / s.length).toFixed(2)} each). Refused though possible ${pc(can.filter(r => r.no).length, can.length)}; refused as they had to be ${pc(cant.filter(r => r.no).length, cant.length)}; several steps right ${pc(several.filter(r => r.ok).length, several.length)}. Names that do not exist: ${s.reduce((n, r) => n + r.unknown.length, 0)}.`];
  for (const r of s) if (!r.ok || r.n > 2 || r.unknown.length) out.push(`${r.ok ? '  slow ' : '  MISS '} ${r.ask}\n      wanted ${r.want}\n      ${r.error ? 'ERROR ' + r.error : r.answer.replace(/\s+/g, ' ').slice(0, 330)}${r.why ? `  [${r.why}]` : ''}${r.unknown.length ? `  [no such call: ${r.unknown.join(', ')}]` : ''}\n      ${r.lookups.map(l => `${l.tool}(${JSON.stringify(l.input.goal ?? l.input.query ?? '')}${l.input.kind ? ', ' + l.input.kind : ''})`).join(' ')}`);
  return out.join('\n');
}

const WRITER = (n, voice) => `Picture people who play GTA VI offline in Story Mode with an AI assistant that is connected to the running game and can change, build, film, look things up and answer questions in it. Write ${n} messages such people type to it, one per line, no numbering, no comments, no quotes. ${voice}
Spread them evenly over: the player character, weapons and fights, people and animals, clothes, vehicles and tuning, police, building and placing objects, weather and time and world, camera and pictures and video, sound and music and radio, text on screen, story and missions and money, facts about the game, things that should happen later or again and again, starting and pausing. Every message has to make sense on its own. All kinds of people: terse, chatty, bad typing, children, film makers, some not native in English (about 1 in 10 in another language). About 1 in 6 asks for two to four things in order. About 1 in 10 asks for something a GTA VI story mode or such an assistant probably cannot do at all. Be concrete and varied; avoid the first idea that comes to mind. Nothing sexual, no real people.`;

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const arg = (name, or) => { const i = process.argv.indexOf('--' + name); return i < 0 ? or : process.argv[i + 1]; };
  const model = arg('model', 'claude-opus-5-6');
  if (arg('write')) {
    const a = openAgent({ model: 'claude-sonnet-5-6' }), r = await a.say(WRITER(+arg('write'), arg('voice', '')), 8); await a.end();
    console.log(r.answer || r.error);
  } else if (arg('read')) {
    // What would do may have been corrected since: the list says it, the file what was answered.
    const saved = JSON.parse(fs.readFileSync(arg('read'), 'utf8')), now = new Map([...ASKED, ...MORE, ...Object.values(ROUNDS).flat()]);
    console.log(report(saved.rows.map(r => ({ ...r, want: now.get(r.ask) ?? r.want })), saved.asked));
  } else {
    const n = arg('round', Object.keys(ROUNDS).at(-1)), only = arg('only', '').toLowerCase();
    let list = ROUNDS[n];
    if (process.argv.includes('--known')) { const old = [...ASKED, ...MORE]; list = [...list, ...list.map((_, i) => old[Math.floor((i + (+n % 7) / 7) * old.length / list.length)])]; }
    list = list.filter(x => x[0].toLowerCase().includes(only));
    for (const [, want] of list) score(want, 'CALLS: help');  // a wrong name in the list is said before anybody is asked
    if (process.argv.includes('--first')) {
      const K = await import('../../mcp/knowledge/index.mjs'), { orient } = await import('../../mcp/lang/assist.mjs'), { closed } = await import('./check-plain-goals.mjs');
      await K.ready(); let hit = 0, chars = 0; const missed = [];
      for (const [ask, want] of list) { const answer = await orient(closed, ask); chars += answer.length; if (shownAfter(want, [{ tool: 'help', input: { goal: ask }, answer }]) === 1) hit++; else missed.push(`  ${ask}\n      wanted ${want}\n      first ${(await import('./check-plain-goals.mjs')).callsIn(answer).slice(0, 6).map(a => a.name).join(', ')}`); }
      console.log(`list ${n}: help's first answer names the calls for ${pc(hit, list.length)}, ${Math.round(chars / list.length)} characters each\n${missed.join('\n')}`);
      process.exit();
    }
    const t = Date.now(), { rows, usd, agents } = await askAll(list, { atOnce: +arg('at-once', 12), model });
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `round-${n}-${new Date().toISOString().slice(0, 16).replace(/\D/g, '')}.json`);
    fs.writeFileSync(file, JSON.stringify({ round: n, model, agents, usd, asked: list.length, rows }));
    console.log(report(rows, list.length) + `\n${agents} fresh agents (${model}), ${Math.round((Date.now() - t) / 1000)} s, $${usd.toFixed(2)}. Answers: ${path.relative(root, file)}`);
  }
}
