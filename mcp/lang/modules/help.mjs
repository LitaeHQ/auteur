// help and find inside a script. Agents write `return await help("...")` in one as readily as they use the tools of that
// name, so both answer here with the tool's own text. assist.mjs reads the whole reference, this module's entries too, and
// is loaded when first asked for that reason.
export const api = [
  { name: 'help', sig: 'help(goal: text = "")  |  help({ goal: text, scope: "supplied", sources: list })', returns: 'the text of the help tool',
    tags: ['help', 'reference', 'which call', 'how do I', 'documentation', 'manual', 'list of calls'],
    summary: 'The help tool, inside a script, with the same answer: a goal in plain words names the calls, records and limits that fit; a name ("prefab.build") prints that entry in full; an area or a namespace ("vehicles", "law") lists its calls; nothing asked lists every call by name. Return it as it is: a text inside an object is cut at 6,000 characters.',
    example: 'return await help("make it rain")' },
  { name: 'find', sig: 'find(words, { kind, limit = 12 } = {})', returns: 'the text of the find tool',
    tags: ['find', 'search', 'look up', 'which vehicle', 'which weapon', 'which place', 'which animation'],
    summary: 'The find tool, inside a script, with the same answer: one search over vehicles, weapons, places, peds, animations, natives, scripts, examples and the wiki, best first, as text to read. kind keeps it to one of them ("vehicle", "native", "script", "clip", "api"...). facts.find(words) gives the same records as objects, to go on with in the script; world.find() looks for what Auteur created.',
    example: 'return await find("fire truck", { kind: "vehicle" })' },
];

export function install({ E, s, GtaError }) {
  // Kept on the script, so that the answer comes out whole and as text (Engine.run).
  const say = text => { (s.texts ??= new Set()).add(text); return text; };
  const ask = async (what, args) => {
    const assist = await import('../assist.mjs');
    try { return say(await assist[what](E, args)); } catch (e) { throw e instanceof GtaError ? e : new GtaError(e.message); }
  };
  return { globals: {
    help: async (goal = '', options) => await ask('help', goal && typeof goal === 'object' ? goal : { ...options, goal }),
    find: async (words, options) => {
      const args = words && typeof words === 'object' ? words : { ...options, query: words };
      if (typeof args.query !== 'string' || !args.query.trim()) throw new GtaError('find(words): the words to look for, such as find("fire truck").');
      return await ask('find', args);
    },
  } };
}

export const checks = [
  { name: 'help and find answer inside a script', code: `
    const goal = await help("make it rain"), entry = await help("me.goto"), hits = await find("fire truck", { kind: "vehicle" });
    if (!goal.includes("game.weather(")) throw new Error("the goal does not name the call: " + goal);
    if (!entry.startsWith("me.goto(")) throw new Error("the name does not print its entry: " + entry);
    if (!/^\\d+ match/.test(hits)) throw new Error("find lists nothing: " + hits);
    return true` },
];
