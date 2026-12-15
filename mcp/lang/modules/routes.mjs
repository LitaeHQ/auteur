// Gather routes to a capability without invoking candidate natives or starting mission scripts.
export const api = [{
  name: 'game.routes',
  sig: 'await game.routes(wordsOrNative, { limit = 4, context = 5 } = {})',
  returns: '{ commands, natives, scripts, source?, gaps }',
  tags: ['engine', 'discover', 'missing', 'unsupported', 'script', 'native', 'research', 'how to', 'example'],
  summary: 'When no command fits, ask once for related commands, native signatures, trust, parameters, real examples, scripts and the code around the first matching call. Works offline with local indexes. Results are leads. Inspect native.info and scripts.source, test a readback, then keep a working solution with ext.define.',
  example: 'return await game.routes("PLAY_ENTITY_SCRIPTED_ANIM", { context: 12 })',
}];

export function install({ globals, know, GtaError }) {
  async function routes(query, { limit = 4, context = 5 } = {}) {
    if (typeof query !== 'string' || !query.trim() || !Number.isInteger(limit) || limit < 1 || limit > 10 ||
        !Number.isInteger(context) || context < 0 || context > 30)
      throw new GtaError('Use search words, limit 1..10 and context 0..30 lines');
    query = query.trim();
    const words = query.replaceAll('_', ' ').trim();
    const gaps = [];
    const K = await know();
    const commands = K ? K.search(words, { kinds: ['api'], relax: true, limit })
      .map(({ name, use }) => ({ name, example: use })) : [];
    if (!K) gaps.push('Command index unavailable');
    const { native, scripts } = globals;
    const matches = native.find(query, limit);
    const natives = matches.map(({ name, signature, trust, preferred, examples, params }) => ({
      name, signature, trust, preferred, example: examples?.[0],
      inputs: params?.map(({ type, name, struct, common }) => ({ type, name, struct, often: common?.[0]?.value })),
      inspect: 'native.info(' + JSON.stringify(name) + ')',
    }));
    if (!natives.length) gaps.push('No native matches. Try fewer words or a subsystem name.');
    const found = await scripts.search(words, { limit, budgetMs: 400 });
    const result = { commands, natives, scripts: (found.results || []).map(({ script, match }) => ({ script, match })), gaps };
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
