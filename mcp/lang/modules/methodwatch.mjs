// Help for hooks.methods (engine.mjs): watching the game's own engine type method calls.
export const api = [{
  name: 'hooks.methods',
  sig: 'await hooks.methods(typeOrObj?, { ms = 1000, limit = 40, script, method, source = false } = {})',
  returns: '{ ms, calls, counts: "census" | "ring", events, distinct, dropped?, otherTypes?, typeToken?, typeMethods?, watch: { before, during, after, removed, quietAfterStop, reason? }, types: [{ type, count, methods }], scripts: [{ script, hash, count, methods, source?: { decompiled, file, namedMethodsSeen, inSource, notInSource, where } }], methods: [{ type?, method, hash?, token?, tokenForm?, slot?, rva?, argc, retc, count, scripts: [{ script, n }], sample? }], note? }',
  tags: ['hook', 'hooks', 'watch', 'method', 'methods', 'engine method', 'animscene', 'wiretap', 'discovery', 'census'],
  summary: 'Watch the game\'s own calls of engine type methods (AnimScene.SetEntity and the like) for ms, then count them by type, by method and by the script that made them. Off by default: the addon puts a detour on the game\'s method invoker only for the window and takes it out afterwards, also when the script is cancelled. calls and every count are exact (counts: "census"): each call adds one to a table keyed by calling script and method, which never drops; events is how many calls the ring still held with their arguments (sample), and dropped how many it overwrote. script (a script name or hash) and method (a method name or hash) narrow what the ring keeps, so the arguments of a rare call survive a busy window; the counts still cover every script. scripts names each caller from the decompiled scripts when it has a name there (story000, gunnut), else by hash. source: true compares the named methods each script was seen calling with what its decompiled text (and the programs it imports) calls: inSource of namedMethodsSeen, where they are, and notInSource for the ones the decompiler left unnamed at the call. watch is the stop read back from the game: the invoker\'s first bytes before, during and after the window ("original", "detour"), removed when they are the game\'s own bytes again, and quietAfterStop when the call total did not move between two reads after the stop. Given an object (an AnimScene, "scene:3", "0x..." or { address }), keeps that type\'s methods (slot, name) and counts the rest as otherTypes. When nothing was recorded the note says so: either no script called an engine method in the window, or the running addon does not hook the method invoker (0x03DE2250 on build 1794606036).',
  example: 'const r = await hooks.methods(undefined, { ms: 500, source: true }); return { calls: r.calls, removed: r.watch.removed, scripts: r.scripts.map(s => [s.script, s.count, s.source && s.source.inSource]) }',
}];

export const checks = [{
  name: 'empty method window reports no events in the simulator', in: ['sim'],
  code: `const r = await hooks.methods(undefined, { ms: 60 });
    log(r);
    return r.events === 0 && r.distinct === 0 && r.methods.length === 0 && !!r.note;`,
}, {
  // The game's own scripts run all the time: story000, storyhubs, realestate and gunnut are threads of this save.
  name: 'engine method calls of the running game scripts are counted exactly, match their decompiled source, and the watch is removed', in: ['game'], changes: true,
  code: `const threads = async () => { const th = await scripts.threads(); return (th.value || th).threads || []; };
    // A script may start and end within the window, so what runs is read all through it. And when one busy script fills
    // the ring, too few calls of the others are in it to compare with their source: another window then.
    const compared = a => a.scripts.filter(s => s.source && s.source.decompiled && s.source.namedMethodsSeen > 0);
    let a, running;
    for (let i = 0; i < 4; i++) {
      running = await threads(); let open = true;
      const window = hooks.methods(undefined, { ms: 500, source: true, limit: 60 }).finally(() => { open = false; });
      while (open) running.push(...await threads());
      a = await window; running.push(...await threads());
      if (compared(a).reduce((n, s) => n + s.source.namedMethodsSeen, 0) >= 10) break;
    }
    log({ calls: a.calls, counts: a.counts, events: a.events, dropped: a.dropped, distinct: a.distinct, watch: a.watch, scripts: a.scripts });
    if (!(a.calls > 0 && a.counts === 'census')) return false;
    // Exact: the rows add up to the total, by script and by type, with nothing uncounted.
    const sum = xs => xs.reduce((n, x) => n + x.count, 0);
    if (sum(a.scripts) !== a.calls || sum(a.types) !== a.calls) return false;
    // The watch was in place during the window and is gone after it, read from the game.
    if (!(a.watch.before === 'original' && a.watch.during === 'detour' && a.watch.after === 'original' && a.watch.removed === true && a.watch.quietAfterStop === true)) return false;
    // Known scripts: every caller with a name is a thread the game reports running, and at least one is.
    const hashes = running.map(t => String(t.hash).toUpperCase());
    const named = a.scripts.filter(s => !/^0x/.test(s.script));
    log({ runningThreads: hashes, named: named.map(s => [s.script, s.hash]) });
    if (!named.length || !named.every(s => hashes.includes(s.hash.toUpperCase()))) return false;
    // What they were seen calling is what their decompiled text calls.
    const src = compared(a);
    const seen = sum(src.map(s => ({ count: s.source.namedMethodsSeen }))), inSrc = sum(src.map(s => ({ count: s.source.inSource })));
    log({ compared: src.length, namedMethodsSeen: seen, inSource: inSrc });
    if (!(seen >= 10 && inSrc / seen >= 0.9)) return false;
    // A narrowed window keeps exactly one script's calls in the ring, so none are lost, and counts stay whole.
    // One that calls all the time and does not fill the ring: a script with a few calls may be over by now.
    const one = named.filter(s => s.count < 4000).sort((x, y) => y.count - x.count)[0];
    const b = await hooks.methods(undefined, { ms: 400, script: one.script });
    const row = b.scripts.find(s => s.script === one.script);
    log({ narrowed: one.script, events: b.events, counted: row && row.count, dropped: b.dropped, watch: b.watch });
    if (!(row && b.events === row.count && !b.dropped && b.calls > row.count && b.watch.removed === true)) return false;
    // And a method by name: the ring holds only that method's calls, with their arguments.
    const m = a.methods.find(x => !/^0x/.test(x.method) && x.count > 20);
    const c = await hooks.methods(undefined, { ms: 300, method: m.method });
    const rows = c.methods.filter(x => x.method === m.method);
    log({ method: m.method, events: c.events, counted: sum(rows), sample: rows[0] && rows[0].sample, watch: c.watch });
    return rows.length > 0 && rows.some(x => Array.isArray(x.sample)) && c.events <= sum(rows) && c.events > 0 && c.watch.removed === true
      && (await game.status()).inGame !== false;`,
}];
