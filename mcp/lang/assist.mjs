// What the MCP tools around `run` answer with: the reference, orientation for a goal, one search over everything,
// the game's status. They live beside the engine (in its thread) because they need what it holds: the pipe, the
// natives database, the knowledge base. Each one that looks at the game does so by running a script of the language.
import { API } from './api.mjs';
import { commandEntry, sceneRoutes, routeLines } from './scene-routes.mjs';
import { areaCard, card, production as productionCard } from './card.mjs';
import { productionClauses } from './production-leads.mjs';
import { MODULE_PROBLEMS } from './modules.mjs';
import * as files from '../gamefiles.mjs';
import { planFor } from '../knowledge/intents.mjs';

// The game's decompiled scripts and its clip catalogue: read when asked, absent on a machine that has not exported them.
const lazy = file => { let p; return () => (p ??= import(new URL('../knowledge/' + file, import.meta.url)).catch(() => null)); };
const scriptsIndex = lazy('scripts_index.mjs');
const clipsIndex = lazy('clips_index.mjs');
// Words of a question about the game's scripts that say it is a question, not what it is about.
const NOT_A_TOPIC = new Set('how does do did the game gta its it is are was what which when where why who a an and or of to in on for with by from that this these those start starts started trigger triggers triggered run runs running call calls called use uses used work works happen happens script scripts mission missions native natives code source logic decompiled show find read me my i you can could would should any some all'.split(' '));

// Scripts of the game that are about a goal: [{ script, match, via }], or a reason when there is no index to ask.
async function scriptsAbout(goal) {
  const S = await scriptsIndex();
  if (!S) return null;
  const st = S.scriptsStatus();
  if (!st.indexed) return { missing: st.reason };
  const words = String(goal).toLowerCase().split(/[^a-z0-9_@]+/).filter(w => w.length > 2 && !NOT_A_TOPIC.has(w));
  if (!words.length) return { hits: [] };
  const seen = new Map();
  const take = r => { for (const x of r.results || []) if (!seen.has(x.script)) seen.set(x.script, { script: x.script, match: x.match, via: (x.via || []).slice(0, 2) }); };
  take(await S.searchScripts(words.join(' '), { limit: 3, content: false }));
  // Nothing has all the words: the longest ones on their own (a name is rarely the whole phrase).
  if (!seen.size && words.length > 1) {
    // Names in the game's scripts run words together ("handshake", "pool_table", "storyhubs").
    const pairs = words.slice(0, -1).flatMap((w, i) => [w + words[i + 1], w + '_' + words[i + 1]]);
    for (const p of pairs) { if (seen.size >= 4) break; take(await S.searchScripts(p, { limit: 2, content: false })); }
    if (!seen.size) for (const w of [...words].filter(w => w.length >= 5).sort((a, b) => b.length - a.length).slice(0, 2)) take(await S.searchScripts(w, { limit: 2, content: false }));
  }
  return { hits: [...seen.values()].slice(0, 4), total: st.scripts };
}

const statusOf = (a, ev) => {
  const e = ev && ev.entries && ev.entries[a.name];
  if (!e) return 'no verification for this build';
  return e.ok ? `checked ${e.where === 'game' ? 'in game' : 'against the simulator'} ${String(e.at).slice(0, 10)}` : `FAILED its check ${e.where === 'game' ? 'in game' : 'against the simulator'} ${String(e.at).slice(0, 10)}: ${e.note || ''}`;
};
const apiLine = (a, ev) => `${a.sig}${a.returns && a.returns !== 'void' && a.returns !== 'class' ? '  -> ' + a.returns : ''}\n    ${a.summary}  [${statusOf(a, ev)}]${a.example ? '\n    e.g. ' + a.example : ''}`;

// help() with nothing asked: every call by name and where to go on. help("all") is the reference itself, all of it.
export async function overview(engine) {
  const K = await engine.know();
  const kinds = K ? '\n\nRecords facts.query(kind, ...) knows: ' + Object.entries(K.schema()).filter(([, v]) => v.records).map(([k, v]) => `${k} ${v.records}`).join(', ') + '.' : '';
  return 'The GTA language: a script for the run tool is the body of an async JavaScript function with these as globals. help("name") prints one in full, help("vehicles") (any word in [brackets], or a namespace such as "law") lists an area with a line each, help("production") the offline planning tools, help("all") the whole reference (long).\n\n' + card() + kinds;
}

export async function reference(engine) {
  await engine.hello().catch(() => {});
  const ev = engine.evidence().verified;
  const K = await engine.know();
  let kinds = '';
  if (K) {
    const s = K.schema();
    kinds = '\n\nWhat facts.query() knows (kind: records; facts.schema(kind) lists fields, units, sources and values):\n  ' +
      Object.entries(s).filter(([, v]) => v.records).map(([k, v]) => `${k}: ${v.records}`).join(', ');
  }
  return 'Auteur (GTA VI Engine Cockpit): the GTA language. A script for the run tool is the body of an async JavaScript function. These are its globals; every call that touches the game is awaited; the returned value is the answer. The engine\'s own calls come first (entities by handle, casts, looks, animation, the game\'s scripts, hooks, memory), then knowledge and the player\'s wardrobe. Headings are degrees everywhere here; the game\'s raw heading natives are radians (native.info says so).\n\n' +
    API.map(a => apiLine(a, ev)).join('\n') + kinds;
}

function entry(goal, ev) {
  const g = goal.trim().replace(/\(.*$/, '').toLowerCase();
  if (/\s/.test(goal.trim())) return null;
  // Full method names (including grouped signatures and class methods) must win over loose suffixes.
  const direct = commandEntry(API, goal);
  if (direct) return apiLine(direct, ev);
  const named = API.filter(a => a.name.toLowerCase() === g || a.name.toLowerCase().endsWith('.' + g) || new RegExp(`\\.${g.replace(/[^\w]/g, '')}\\(`, 'i').test(a.sig));
  return named.length ? named.map(a => apiLine(a, ev)).join('\n') : null;
}

// The game as it is this moment, in one script: who and where the player is, what is around, what is running.
const LOOK = `
const [w, st] = await Promise.all([world.scan({ radius: 120 }), game.status()]);  // asked together: one trip to the game
const veh = w.me.vehicle ? await w.me.vehicle.info() : null;
const jobs = st.gameSideJobs ? (await game.jobs()).filter(j => j.state === "running").map(j => j.name) : [];
return { st, me: w.me, veh, vehicles: w.vehicles.slice(0, 5).map(v => v.toJSON()), nVehicles: w.vehicles.length, nPeds: w.peds.length, jobs };`;

export async function look(engine) {
  const r = await engine.run(LOOK, { timeoutMs: 12000 });
  if (!r.ok) return { down: r.error };
  return r.value;
}

function nowLine(v, K) {
  const pos = v.me.pos.map(n => Math.round(n));
  const areas = (v.me.areas || []).slice(0, 2).join(', ');
  const near = K ? K.nearestPlace(v.me.pos) : null;
  let s = `Now: the player is ${v.veh ? `in a ${v.veh.name} (${Math.round(v.veh.speedKmh)} km/h${v.veh.heightAboveGroundM > 8 ? `, ${Math.round(v.veh.heightAboveGroundM)} m up` : ''})` : 'on foot'}`;
  s += `${areas ? ' in ' + areas : ''} at [${pos.join(', ')}]${near && near.distanceM < 400 ? ` (${near.distanceM} m from ${near.name})` : ''}, game clock ${v.st.clock}`;
  s += `; ${v.nVehicles} vehicle(s) and ${v.nPeds} person(s) around`;
  if (v.vehicles.length) s += ` (nearest: ${v.vehicles.slice(0, 3).map(x => `${x.name} ${Math.round(x.distanceM)} m`).join(', ')})`;
  if (v.jobs && v.jobs.length) s += `; game-side jobs running: ${v.jobs.join(', ')}`;
  return s + '.';
}

export async function orient(engine, goal) {
  const word = String(goal).trim().toLowerCase();
  if (word === 'all' || word === 'reference') return await reference(engine);
  if (word === 'card') return await overview(engine);
  if (word === 'production') return productionCard();
  // An area or a namespace: its calls, a line each, with the entry of the same name in full above it ("cam").
  const area = /^[a-z]\w*$/i.test(word) && !['entity', 'ped', 'vehicle', 'me'].includes(word) ? areaCard(word) : null;
  if (area) {
    const own = API.find(a => a.name.toLowerCase() === word);
    return (own ? apiLine(own, engine.evidence().verified) + '\n\n' : '') + area;
  }
  // Pure authored production requests neither need nor benefit from probing
  // the current game. Exact method help retains its original path and evidence.
  const production = productionClauses(goal);
  if (production.length && production.every(p => p.specs.length) && !commandEntry(API, goal)) {
    const leads = routeLines(sceneRoutes(goal, planFor(goal), API));
    return 'Offline production leads (supplied input only; no game requests or execution):\n' +
      leads.slice(0, 7).join('\n') + '\nUse help("method.name") for the exact input contract.';
  }
  const down = await engine.hello().then(() => null, e => e);
  const K = await engine.know();
  const named = entry(goal, engine.evidence().verified);
  if (named) return named;
  const v = down ? { down: down.message } : await look(engine);
  const now = v.down ? `Now: the game is not reachable (${String(v.down).split('.')[0]}). What follows is from the knowledge base.` : nowLine(v, K);
  if (!K) {
    const leads = routeLines(sceneRoutes(goal, planFor(goal), API));
    return now + '\n\nThe knowledge base is not built (node mcp/knowledge/build.mjs --all).\n\n' +
      (leads.length ? 'Scene leads only (not executed):\n' + leads.slice(0, 7).join('\n') : await reference(engine));
  }
  if (!engine.natives.list.length) engine.natives.load();
  K.attach({ natives: engine.natives, trust: n => engine.trust(n) });
  // A goal about how the game does something, or about an activity, is answered from the game's own scripts too.
  const tags = planFor(goal).tags;
  const scripts = tags.some(t => t === 'scripts' || t === 'discovery' || t === 'activity') ? await scriptsAbout(goal).catch(() => null) : null;
  return K.orient(goal, { now, near: v.down ? undefined : v.me.pos, scripts }).text;
}

// One search over everything: things of the game, natives, the language, examples, the wiki.
export async function find(engine, { query, kind, limit = 12 }) {
  // The game's own scripts, decompiled: by name, by the names and texts they use, by the natives they call.
  if (kind === 'script' || kind === 'scripts') {
    const S = await scriptsIndex();
    const r = S ? await S.searchScripts(query, { limit }) : { indexed: false, reason: 'mcp/knowledge/scripts_index.mjs is missing', results: [] };
    if (!r.indexed) return `The game's scripts are not indexed: ${r.reason}`;
    if (!r.results.length) return `${r.reason || 'No decompiled script matches "' + query + '".'}`;
    return `${r.total} decompiled script(s) for "${query}", best first (scripts.source(name, { search }) in a run script reads the lines):\n` + r.results.map(x =>
      `[script] ${x.script}  (${x.hash}, ${Math.round(x.sizeBytes / 1024)} KB${x.functions ? ', ' + x.functions + ' functions' : ''})\n    ${x.match}${x.hits ? ' x' + x.hits : ''}${x.via && x.via.length ? ': ' + x.via.join(', ') : ''}${x.snippet ? '\n    line ' + x.line + ': ' + x.snippet : ''}\n    await scripts.source(${JSON.stringify(x.script)}${x.via && x.via.length ? ', { search: ' + JSON.stringify(String(x.via[0]).replace(/^[A-Z0-9]+\./, '')) + ' }' : ''})`).join('\n') + (r.partial ? '\n(' + r.note + ')' : '');
  }
  // Animation dictionaries and the clips inside them: assets, each said as such.
  if (kind === 'clip' || kind === 'clips') {
    const C = await clipsIndex();
    if (!C || !C.clipsIndexSummary().available) return 'The animation clip catalogue is not on this machine yet (mcp/knowledge/data/clips-<build>.json, read out of the game\'s anim archives).';
    const r = C.searchClips(query, { limit, clipsPerDict: 6 });
    if (!r.matches || !r.matches.length) return `No animation dictionary or clip has all the words of "${query}": try fewer, or a part of the name.`;
    return `${r.matches.length} animation dictionar${r.matches.length === 1 ? 'y' : 'ies'} for "${query}" (assets: a dictionary holds clips, it is not a playable scenario; anim.clips(name) lists all of one):\n` + r.matches.map(m =>
      `[clip dictionary] ${m.dict}  (${m.clipCount} clips)\n    ${(m.clips || m.matchedClips || []).map(c => c.clip + (c.duration ? ' ' + Math.round(c.duration * 10) / 10 + ' s' : '')).join(', ')}`).join('\n');
  }
  const K = await engine.know();
  if (!engine.natives.list.length) engine.natives.load();
  const lines = [];
  const kinds = kind ? [kind] : null;
  if (K) {
    K.attach({ natives: engine.natives, trust: n => engine.trust(n) });
    if (kind && !K.kindNames().includes(kind) && kind !== 'wiki') throw new Error(`Unknown kind "${kind}". Kinds: ${[...K.kindNames(), 'script', 'clip', 'wiki'].join(', ')}.`);
    const hits = K.search(query, { kinds: kinds || undefined, limit, relax: true });
    for (const h of hits) {
      // An animation hit is said for what it is: a scenario a ped can be given, or a clip dictionary (an asset).
      const what = h.mechanism === 'dictionary' ? 'animation dictionary, asset only' : h.mechanism === 'scenario' ? 'scenario' : h.kind;
      let line = `[${what}] ${h.name}${h.partial ? `  (fits only "${h.matched.join('", "')}" of the words asked)` : ''}`;
      if (h.use) line += `\n    ${h.use}`;
      if (h.summary) line += `\n    ${String(h.summary).replace(/\s+/g, ' ').slice(0, 220)}`;
      if (h.trust) line += `\n    trust: ${h.trust}`;
      lines.push(line);
    }
  }
  if (!kind && engine.natives.list.length) {
    const nh = engine.natives.search(query, 4);
    for (const n of nh) lines.push(`[native] ${engine.natives.signature(n)}\n    trust: ${engine.trust(n.name)}${n.desc ? '\n    ' + n.desc : ''}`);
  }
  if (!lines.length) return `Nothing indexed under "${query}"${kind ? ` among ${kind}s` : ''}. That is not proof the game lacks it: try other words, a broader kind, or help with the goal in plain words.`;
  return `${lines.length} match(es) for "${query}"${kind ? ` (${kind})` : ''}, best first:\n` + lines.join('\n');
}

export async function status(engine) {
  const lines = [];
  let h;
  try { h = await engine.hello(); } catch (e) {
    // With the game gone its journal is still on disk: what it was asked last, and whether it crashed, is the first
    // thing to know. The folder is the one the last game that answered reported, or the configured game folder.
    const where = engine.bridge.last?.mods_dir ? engine.bridge.last : files.configuredModsDir();
    // A game that runs and does not answer is looked at instead: its window says why (a dialog, a loading screen).
    if (e.silent && where) {
      const pid = files.markedProcess(where);
      const picture = pid ? await files.screenshot({ pid }, { maxWidth: 1100 }).catch(() => null) : null;
      const text = `Game: running${pid ? ` (process ${pid})` : ''} but not answering. ${e.message}${picture ? '\nThe picture is its window as it is now.' : ''}\nWhat is known still answers meanwhile (help, find, wiki, and in run: facts.*, scripts.search / source / callers, native.find / info).`;
      return picture ? { text, images: [picture] } : text;
    }
    const gone = where ? files.deadProcesses(where).slice(-2).map(deadLine) : [];
    return `Game: not reachable. ${e.message}\n${gone.length ? gone.join('\n') + '\n' : ''}What is known still answers with the game closed (help, find, wiki, and in run: facts.*, scripts.search / source / callers, anim.clips, native.find / info).\n${await indexesLine()}`;
  }
  lines.push(`Game: connected (build ${h.game_build}, ViceHook ${h.vicehook}, Auteur engine addon ${h.auteur}, protocol ${h.protocol || 1}${h.frame_ms ? `, ${Math.round(1000 / h.frame_ms)} fps` : ''})`);
  const stop = await engine.bridge.request('pause.status', {}, { timeout: 3000 }).then(r => r?.value ?? r, () => null);
  if (stop?.paused || stop?.dialogs?.length) lines.push(`PAUSED${stop.why ? ` by ${stop.why}` : ''}${stop.forMs ? ` for ${Math.round(stop.forMs / 1000)} s` : ''}: the world stands still, reads are answered, and what waits goes on afterwards.${(stop.dialogs || []).map(d => ` On the screen: "${d.heading}" ${d.text.replace(/\s+/g, ' ')} [${d.buttons.map(k => k.text).join(' | ')}].`).join('')} game.resume() ends it.`);
  if (h.sound_older) lines.push(`Sound: ${h.sound_older}.`);
  if ((h.protocol || 1) < 4) lines.push('The addon in the game is older than this server: run tools\\sync.ps1.');
  const K = await engine.know();
  const v = await look(engine);
  if (v.down) lines.push(`The player could not be read: ${v.down}`);
  else {
    lines.push(nowLine(v, K).replace(/^Now: /, ''));
    lines.push(`Player ped ${v.me.ped}, health ${v.me.health}, heading ${v.me.heading} deg${v.veh ? `; vehicle ${v.veh.vehicle} (${v.veh.name}), health ${v.veh.health}/${v.veh.maxHealth}` : ''}`);
  }
  try {
    const jobs = (await engine.bridge.request('job.list', {})).jobs;
    for (const j of [...jobs.filter(x => x.state === 'running'), ...jobs.filter(x => x.state !== 'running').slice(-2)])
      lines.push(`Game-side job "${j.name}": ${j.state}, ran ${j.ticks}x${j.left_ms !== undefined ? `, ${Math.round(j.left_ms / 1000)} s left` : ''}${j.error ? `, error: ${j.error}` : ''}`);
  } catch { /* an older addon */ }
  for (const p of MODULE_PROBLEMS) lines.push(`Part of the language is missing: ${p}`);
  for (const r of engine.listRoutines()) lines.push(`Routine "${r.name}": ${r.state}, ${r.seconds} s`);
  for (const n of engine.bridge.notices.slice(-4)) lines.push(`The game, by itself, ${Math.round((Date.now() - n.at) / 1000)} s ago: ${n.text}`);
  for (const dead of files.deadProcesses(h, { exceptPid: h.pid }).slice(-2)) lines.push(deadLine(dead));
  const endings = Object.entries(engine.learned.data.endings || {}).filter(([, e]) => e.crashed);
  if (endings.length) lines.push(`Operations that were under way when the game crashed (evidence, not proof): ${endings.map(([op, e]) => `${op} ${e.crashed}x (last ${e.last}, ${e.built && e.built === h.built ? 'with this build of the addon' : 'with another build of the addon than the one running'})`).join('; ')}`);
  const stopped = Object.entries(engine.learned.data.stopped);
  if (stopped.length) lines.push(`Natives refused because the game stopped inside them: ${stopped.map(([n, s]) => `${n} (${s.why})`).join('; ')}`);
  if (K) {
    const st = K.status();
    for (const warning of engine.evidence().warnings) lines.push('Compatibility: ' + warning);
    lines.push(`Knowledge: ${Object.entries(st.counts).filter(([, n]) => n).map(([kk, n]) => `${n} ${kk}`).join(', ')}${st.gameData ? `; game data ${st.gameData.build}` : ''}`);
    for (const p of st.problems.slice(0, 3)) lines.push(`Knowledge note: ${p}`);
  } else lines.push('Knowledge base: not built (node mcp/knowledge/build.mjs --all).');
  lines.push(await indexesLine());
  return lines.join('\n');
}

// One game process that is gone, as a line: when its journal ends, what it had been asked and not answered, what the
// addon had running across frames, and the launcher's crash entry when there is one.
function deadLine(d) {
  const asked = d.unfinished.slice(-2).map(u => { const r = files.requestOp(u.request); return r ? `${r.op}${r.brief ? ' ' + r.brief : ''}` : u.request.slice(0, 120); });
  const parts = [];
  if (asked.length) parts.push(`unanswered: ${asked.join('; ')}`);
  if (d.inFlight.length) parts.push(`running across frames: ${d.inFlight.join(', ')}`);
  parts.push(d.crash ? `the launcher logged a crash: ${d.crash.what}` : 'no crash entry found for it (it may have been closed, or the launcher keeps no crash log)');
  return `An earlier game process (${d.pid}, journal ends ${d.lastAt}) ended with work under way: ${parts.join('; ')}.`;
}

// What is on this machine of the game's own files, read out for agents: decompiled scripts and animation clips.
async function indexesLine() {
  const S = await scriptsIndex(), C = await clipsIndex();
  const st = S ? S.scriptsStatus() : null, cl = C && C.clipsIndexSummary ? C.clipsIndexSummary() : null;
  return 'Game files: ' + (st && st.indexed ? `${st.scripts} decompiled scripts (${st.named} named, build ${st.build})` : 'scripts not decompiled yet') + '; ' +
    (cl && cl.available ? `${cl.totalClips} animation clips in ${cl.totalDicts} dictionaries` : 'no animation clip catalogue yet');
}

export async function wiki(engine, { query, title, section, max_chars = 6000 }) {
  const K = await engine.know();
  if (!K) throw new Error('The wiki index is not built yet (node mcp/knowledge/build.mjs --all).');
  if (title) {
    const pg = await K.wikiPage(title, { section, maxChars: max_chars });
    if (!pg || !pg.text) return `No page "${title}" on gta.wiki. Search with query instead.`;
    const box = pg.infobox && Object.keys(pg.infobox).length ? 'Infobox: ' + JSON.stringify(pg.infobox) + '\n\n' : '';
    const secs = pg.sections && pg.sections.length ? `\n\nSections: ${pg.sections.filter(Boolean).join(' | ')}` : '';
    return `${pg.title}  (${pg.url}${pg.source ? ', ' + pg.source : ''}${pg.games && pg.games.length ? ', games: ' + pg.games.join(' ') : ''})\n\n${box}${pg.text}${secs}`;
  }
  if (!query) throw new Error('Give "query" to search gta.wiki, or "title" to read a page.');
  const hits = await K.wikiSearch(query, { limit: 8 });
  if (!hits.length) return `Nothing on gta.wiki for "${query}".`;
  return hits.map(x => `${x.title}${x.games && x.games.length ? `  [${[].concat(x.games).join(', ')}]` : ''}\n    ${String(x.snippet || '').replace(/\s+/g, ' ').slice(0, 260)}`).join('\n');
}

export async function capabilities(engine) {
  let h;
  try { h = await engine.hello(); } catch (e) { return JSON.stringify({ reachable: false, error: e.message }, null, 2); }
  const caps = await engine.bridge.request('capabilities', {}).catch(e => ({ error: e.message }));
  const ev = engine.evidence();
  return JSON.stringify({
    reachable: true,
    protocol: h.protocol,
    instance: h.instance,
    game_build: h.game_build,
    capabilities: caps,
    warnings: ev.warnings,
  }, null, 2);
}

export async function inspect(engine, { target = 'me', kind = 'entity', name } = {}) {
  await engine.hello();
  if (kind === 'group' || name) {
    const r = await engine.bridge.request('group.inspect', { name: name || target });
    return JSON.stringify(r, null, 2);
  }
  if (kind === 'ledger') {
    const r = await engine.bridge.request('ledger.list', { kind: target === 'me' ? 'all' : target });
    return JSON.stringify(r, null, 2);
  }
  if (kind === 'metaped') {
    const handle = target === 'me' ? (await engine.run('return await me.ref()')).value : target;
    const r = await engine.bridge.request('metaped.inspect', { ped: handle });
    return JSON.stringify(r, null, 2);
  }
  if (kind === 'policy') {
    const handle = target === 'me' ? (await engine.run('return await me.ref()')).value : target;
    const r = await engine.bridge.request('policy.get', { ped: handle });
    return JSON.stringify(r, null, 2);
  }
  if (kind === 'activity') {
    const K = await engine.know();
    const hits = K ? K.search(target, { kinds: ['animation'], limit: 10 }) : [];
    const sc = await engine.bridge.request('animscene.describe', { scene: target }).catch(() => null);
    return JSON.stringify({ query: target, catalog: hits, animscene: sc }, null, 2);
  }
  if (kind === 'operations') {
    const r = await engine.bridge.request('operation.list', {});
    return JSON.stringify(r, null, 2);
  }
  if (kind === 'capabilities') return await capabilities(engine);
  const handle = target === 'me' ? (await engine.run('return await me.ref()')).value : target;
  const r = await engine.bridge.request('entity.inspect', { entity: handle });
  return JSON.stringify(r, null, 2);
}

export async function probe(engine, { action = 'plan', name, dict } = {}) {
  await engine.hello();
  if (action === 'run') {
    if (!name) throw new Error('probe(action: "run") requires "name" (call action: "plan" to list supported probes).');
    const r = await engine.bridge.request('probe.run', { name, ...(dict ? { dict } : {}) });
    const ev = await engine.bridge.request('evidence.list', {}).catch(() => null);
    return JSON.stringify({ probe: r, evidence: ev }, null, 2);
  }
  const r = await engine.bridge.request('probe.plan', name ? { name } : {});
  return JSON.stringify(r, null, 2);
}

export async function record(engine, { action = 'status', include, duration } = {}) {
  await engine.hello();
  if (action === 'start') {
    const r = await engine.bridge.request('trace.start', { ...(include ? { include } : {}), ...(duration ? { duration } : {}) });
    return JSON.stringify(r, null, 2);
  }
  if (action === 'stop') {
    const r = await engine.bridge.request('trace.stop', {});
    return JSON.stringify(r, null, 2);
  }
  const r = await engine.bridge.request('trace.status', {});
  return JSON.stringify(r, null, 2);
}
