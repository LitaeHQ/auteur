// Gather routes to a capability without invoking candidates, saved recipes or mission scripts.
import { planFor } from '../../knowledge/intents.mjs';
import { commandEntry, sceneRoutes } from '../scene-routes.mjs';
export const api = [{
  name: 'game.routes',
  sig: 'await game.routes(goalOrNative, { limit = 4, context = 5, mode = "all" | "commands" } = {})',
  returns: '{ paths: [{ topic, before, use, verify, undo?, note }], commands, recipes, natives, scripts, source?, gaps }',
  tags: ['engine', 'discover', 'missing', 'unsupported', 'script', 'native', 'research', 'how to', 'example', 'workflow', 'goal', 'recovery', 'recipes', 'plan'],
  summary: 'Map a goal to scene commands, read-backs, recovery and local recipe leads. No actions run. Use mode: "commands" for a short answer without native or script lookup. Default also finds native signatures, trust, parameters and a real call site where indexed. Paths are complementary leads, not a complete plan or proof that anything works. Read help for exact options, inspect trusted recipes with ext.source and test the outcome.',
  example: 'return await game.routes("Rehearse two dancers, film from three angles and check visibility", { mode: "commands" })',
}];

// Search the current registry, not the reference snapshot taken at startup. No recipe bodies, checks,
// examples, prerequisites or cleanup notes in discovery results. Read the source deliberately before reuse.
const noise = /^(?:and|the|not|that|with|for|this|into|from|want|how|can|make|please|show|then|you|save|using|recipe|reuse|reusable|ext)$/;
function terms(s) {
  const tokens = String(s).replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().match(/[a-z][a-z0-9]{2,}/g) || [];
  return new Set(tokens.map(w => w.length > 3 && !w.endsWith('ss') ? w.replace(/s$/, '') : w).filter(w => !noise.test(w)));
}

function recipesFor(ext, query, limit, gaps) {
  if (typeof ext?.list !== 'function') return [];
  let rows;
  try { rows = ext.list(); }
  catch { gaps.push('Local recipes unavailable. Check ext.list() separately.'); return []; }
  const keywords = [...terms(query)].slice(0, 40);
  const hits = [];
  for (const row of rows) {
    const { name, summary, tags = [], compatibility = 'unknown', checkedHere = false } = row;
    const exact = query.replace(/^ext\./i, '').toLowerCase() === name.toLowerCase();
    const keys = terms([name, ...tags].join(' '));
    const text = terms(summary);
    const matched = keywords.filter(w => keys.has(w) || text.has(w));
    const strong = matched.filter(w => keys.has(w)).length;
    if (!exact && !strong && matched.length < Math.min(2, Math.max(1, keywords.length))) continue;
    hits.push({ score: (exact ? 200 : 0) + strong * 2 + matched.length, name, matched, compatibility, checkedHere,
      inspect: 'ext.source(' + JSON.stringify(name) + ')' });
  }
  return hits.sort((a, b) => b.score - a.score || Number(b.checkedHere) - Number(a.checkedHere) || a.name.localeCompare(b.name))
    .slice(0, limit).map(({ score, ...hit }) => hit);
}

export function install({ globals, know, GtaError }) {
  async function routes(query, { limit = 4, context = 5, mode = 'all' } = {}) {
    if (typeof query !== 'string' || !query.trim() || !Number.isInteger(limit) || limit < 1 || limit > 10 ||
        !Number.isInteger(context) || context < 0 || context > 30 || !['all', 'commands'].includes(mode))
      throw new GtaError('Use search words, limit 1..10, context 0..30 lines and mode "all" or "commands"');
    query = query.trim();
    const words = query.replaceAll('_', ' ').trim();
    // Import at call time: the reference is built from these modules.
    const { API } = await import('../api.mjs');
    const plan = planFor(query);
    const { paths, gaps, replaced } = sceneRoutes(query, plan, API);
    // Keep requests outside the scene vocabulary visible too. A routed clause is not evidence that
    // an unrelated request ("... then fold the sky") was understood. Never splice goal text into code.
    if (paths.length) {
      const clauses = query.split(/\s*(?:;|\b(?:and then|then)\b)\s*/i).filter(Boolean);
      for (const clause of clauses.slice(0, 8)) {
        const part = planFor(clause);
        if (!part.tags.length && !commandEntry(API, clause) && !sceneRoutes(clause, part, API).paths.length)
          gaps.push('No scene path recognised for ' + JSON.stringify(clause.slice(0, 120)) + '. Search this separately.');
      }
      if (clauses.length > 8) gaps.push('Only the first eight clauses checked for missing paths.');
    }
    const commands = [];
    function add(name) {
      const entry = commandEntry(API, name);
      if (!entry || commands.length >= limit || commands.some(c => c.name === entry.name)) return;
      commands.push({ name: entry.name, ...(mode === 'all' ? { example: entry.example } : { sig: entry.sig }) });
    }
    add(query);
    for (const p of paths) add(p.use);
    if (paths.length) for (const s of plan.steps) if (!replaced.has(s.tag))
      for (const name of s.apis) add(name);
    for (const p of paths) for (const name of [...p.before, ...p.verify, p.undo].filter(Boolean)) add(name);
    if (!commands.length && !gaps.length) {
      const K = await know();
      if (K) for (const hit of K.search(words, { kinds: ['api'], relax: true, limit })) add(hit.name);
      else gaps.push('Command index unavailable');
    }
    const recipes = recipesFor(globals.ext, query, limit, gaps);
    if (!commands.length && !recipes.length) gaps.push('No command or local recipe matched. Search shorter phrases separately.');
    if (mode === 'commands') return { paths, commands, recipes, natives: [], scripts: [], gaps };
    const { native, scripts } = globals;
    const matches = native.find(query, limit).filter(n => !n.missing);  // a route fits every word
    const natives = matches.map(({ name, signature, trust, preferred, examples, params }) => ({
      name, signature, trust, preferred, example: examples?.[0],
      inputs: params?.map(({ type, name, struct, common }) => ({ type, name, struct, often: common?.[0]?.value })),
      inspect: 'native.info(' + JSON.stringify(name) + ')',
    }));
    if (!natives.length) gaps.push('No native matches. Try fewer words or a subsystem name.');
    const found = await scripts.search(words, { limit, budgetMs: 400 });
    const result = { paths, commands, recipes, natives, scripts: (found.results || []).map(({ script, match }) => ({ script, match })), gaps };
    if (!found.indexed) gaps.push(found.reason || 'Script index unavailable');
    else {
      for (const n of natives.slice(0, 3)) {
        const { callers } = await scripts.callers(n.name, { limit: 1 });
        const hit = callers?.[0], line = hit?.lines?.[0];
        if (!line) continue;
        const source = await scripts.source(hit.script, { line: Math.max(1, line - context), maxChars: 12000 });
        if (!source.found) continue;
        const rows = source.text.split('\n'), center = line - source.fromLine;
        if (!rows[center]) continue;
        result.source = { native: n.name, script: hit.script, line,
          text: rows.slice(0, center + context + 1).map(s => s.slice(0, 320)).join('\n'),
          more: 'await scripts.callers(' + JSON.stringify(n.name) + ')' };
        break;
      }
      if (!result.source) gaps.push('No call site found for the first three candidates. Try scripts.search with related terms.');
    }
    return result;
  }
  return { into: { game: { routes } } };
}

export const checks = [{
  name: 'discover native signatures without calling the candidate',
  code: `const r = await game.routes("GET_ENTITY_COORDS", { limit: 2 });
    return r.natives.some(n => n.name === "GET_ENTITY_COORDS" && n.signature) && r.natives.length <= 2;`,
}];
