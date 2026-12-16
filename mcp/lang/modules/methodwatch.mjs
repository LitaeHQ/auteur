// Help for hooks.methods (engine.mjs): watching the game's own engine type method calls.
export const api = [{
  name: 'hooks.methods',
  sig: 'await hooks.methods(typeOrObj?, { ms = 1000, limit = 40 } = {})',
  returns: '{ ms, events, distinct, dropped?, partial?, unread?, otherTypes?, typeToken?, typeMethods?, types: [{ type, count, methods }], methods: [{ type?, method, hash?, token?, tokenForm?, slot?, rva?, argc, retc, count, scripts: [{ script, n }], sample }], note? }',
  tags: ['hook', 'hooks', 'watch', 'method', 'methods', 'engine method', 'animscene', 'wiretap', 'discovery'],
  summary: 'Watch the game\'s own calls of engine type methods (AnimScene.SetEntity and the like) for ms, then count them by type and method. Off by default: the addon logs method calls only during the window, and the watch is always disarmed afterwards (also when the script is cancelled). Events from the method invoker hook carry the method\'s token and the descriptor\'s name hash, so each row is named (method, from the names in the decompiled scripts; the hash when unnamed); events from the older VM call window hook carry only the handler RVA and are named only when an object is given. Given an object (an AnimScene, "scene:3", "0x..." or { address }), keeps that type\'s methods (slot, name) and counts the rest as otherTypes. The method ring is read in pages until drained; dropped counts calls the ring overwrote before they were read. When nothing was recorded the note says so: either no script called an engine method in the window, or the running addon does not hook the method invoker (0x03DE2250 on build 1794606036).',
  example: 'return await hooks.methods(undefined, { ms: 1000 })',
}];

export const checks = [{
  name: 'empty method window reports no events in the simulator', in: ['sim'],
  code: `const r = await hooks.methods(undefined, { ms: 60 });
    log(r);
    return r.events === 0 && r.distinct === 0 && r.methods.length === 0 && !!r.note;`,
}];
