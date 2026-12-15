// Identity and memory: how one script finds what an earlier one made.
//
// Every run is a fresh script: no variable survives it. What does survive is in the game (the ledger of the addon:
// ids, names and tags, kept even across a reload of the plugins) and in `state` (values kept by this server for
// as long as the same game process runs).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DATA = process.env.AUTEUR_DATA || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'data');
const HANDLE = /^(0x[0-9a-f]+):(0x[0-9a-f]+)$/i;

export const api = [
  { name: 'entity', sig: 'entity(handleOrIdOrName)  |  Entity.name(name)  |  Entity.tag(...tags)  |  Entity.untag(...tags)', returns: 'await entity(x): a Ped, Vehicle or Entity', tags: ['entity', 'handle', 'name', 'earlier', 'previous', 'again', 'existing', 'my car', 'the one i spawned', 'remember', 'tag'],
    required: ['handle'],
    summary: 'Anything in the world by reference: a handle ("0x..:0x.."), a ledger id ("veh:2") or a name a script gave it. A script\'s variables end with the script, so name what you will want again: await car.name("getaway") now, await entity("getaway") in any later script (names are unique, not case-sensitive, kept as long as the game runs, and survive a reload of the plugins; giving a name to another entity moves it). tag() marks several things as belonging together ("stage", "cast") for world.find({ tag }). An entity that no longer exists is an error that says so.',
    example: 'const car = await spawn.vehicle("emerus", { inside: false }); await car.name("getaway");  // a later script: const car = await entity("getaway"); return await car.pos()' },
  { name: 'world.find', sig: 'world.find({ name, tag, tags, kind, model, owner, near, within, sort = "newest", limit = 64 } = {})', returns: 'entities (Ped / Vehicle / Entity), each with .id .name .tags and .seen = { pos, distanceM, ageS, owner }; the array has .matched .truncated .searched', tags: ['world', 'find', 'earlier', 'previous', 'again', 'existing', 'spawned', 'mine', 'my car', 'last', 'ledger', 'tag', 'name'],
    summary: 'Find what Auteur created or scripts named, from any script: "the car I spawned earlier" is world.find({ kind: "vehicle", limit: 1 }) (newest first). Filters: name, tag (or tags: all of them), kind ("ped" | "vehicle" | "object"), model (a model name), near (a position or entity) with within (metres; with no near: of the player), owner ("auteur": created through Auteur; "user": named or tagged by a script; "ambient": only seen by a scan; "any"; default auteur and user). It searches the ledger, not the world: for everything around use world.scan() or world.pools(). The array says how many matched and whether the limit cut it.',
    example: 'const [car] = await world.find({ kind: "vehicle", limit: 1 }); if (!car) return "nothing spawned yet"; return [car.id, car.label, car.seen.distanceM]' },
  { name: 'state', sig: 'state.get(key, fallback?)  |  state.set(key, value)  |  state.delete(key)  |  state.keys()', returns: 'the value | void | boolean | string[]', tags: ['state', 'remember', 'memory', 'variable', 'between scripts', 'earlier', 'keep', 'store'],
    summary: 'Values kept between scripts: a script\'s variables end with it, state does not. Any JSON value, and entities (kept by handle and given back as entities; an entity that is gone comes back as null). Kept for as long as the same game process runs, also across a restart of this server; a new game process starts empty, because nothing from the old world exists in it.',
    example: 'await state.set("stage", { centre: await me.pos(), built: true });  // a later script: const stage = await state.get("stage")' },
];

export function install(ctx) {
  const { E, s, req, op, typed, handleOf, GtaError, round, Entity, Ped, Vehicle } = ctx;

  // ---- state: one file per data folder, valid for one game process ----
  const file = path.join(DATA, 'state.json');
  const load = () => {
    if (E.stateStore && E.stateStore.pid === s.h.pid) return E.stateStore;
    let saved = null;
    try { saved = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* none yet */ }
    E.stateStore = saved && saved.pid === s.h.pid && saved.values && typeof saved.values === 'object' ? saved : { pid: s.h.pid, values: {} };
    return E.stateStore;
  };
  const save = store => { try { fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(file, JSON.stringify(store)); } catch { /* kept in memory */ } };
  const online = what => { if (s.offline || !s.h || !s.h.pid) throw new GtaError(`${what} belongs to a running game, and the game is not reachable.`); };
  // Entities are kept as { $entity: handle } and given back as entities; everything else must be plain JSON.
  const pack = v => {
    if (v instanceof Entity) return { $entity: v.handle === 'player' ? s.player : v.handle };
    if (Array.isArray(v)) return v.map(pack);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, pack(x)]));
    if (typeof v === 'function' || typeof v === 'symbol' || typeof v === 'bigint') throw new GtaError(`state keeps JSON values and entities, not a ${typeof v}.`);
    return v;
  };
  const unpack = async v => {
    if (Array.isArray(v)) return await Promise.all(v.map(unpack));
    if (v && typeof v === 'object') {
      if (typeof v.$entity === 'string') return await typed(v.$entity).catch(() => null);
      return Object.fromEntries(await Promise.all(Object.entries(v).map(async ([k, x]) => [k, await unpack(x)])));
    }
    return v;
  };
  const state = {
    async get(key, fallback) { online('state'); const v = load().values[String(key)]; return v === undefined ? fallback : await unpack(v); },
    async set(key, value) { online('state'); const store = load(); store.values[String(key)] = pack(value); save(store); },
    async delete(key) { online('state'); const store = load(); const had = String(key) in store.values; delete store.values[String(key)]; save(store); return had; },
    async keys() { online('state'); return Object.keys(load().values); },
  };

  // ---- entities by id or name ----
  const wrapFound = it => {
    const e = it.kind === 'vehicle' ? new Vehicle(it.handle) : it.kind === 'ped' ? new Ped(it.handle) : new Entity(it.handle);
    e.id = it.id;
    if (it.name) e.name_ = it.name;
    e.tags = it.tags || [];
    e.label = ctx.files.modelName(it.model) || (it.model ? `model ${it.model}` : undefined);
    e.seen = { ...(it.pos ? { pos: it.pos.map(n => round(n, 2)) } : {}), ...(it.distanceM !== undefined ? { distanceM: it.distanceM } : {}), ageS: it.ageS, owner: it.owner };
    return e;
  };
  const entity = ref => {
    const h = typeof ref === 'object' && ref ? ref.handle || ref.vehicle || ref.ped || ref.entity || ref.id : ref;
    if (typeof h !== 'string' || !h.trim()) throw new GtaError(`entity(x) takes a handle ("0x..:0x.."), a ledger id ("veh:2") or a name, got ${JSON.stringify(ref)}.`);
    if (HANDLE.test(h.trim()) || h === 'player') {  // usable at once, and awaitable for its real type
      const base = new Entity(h.trim());
      base.then = (resolve, reject) => typed(h.trim()).then(resolve, reject);
      return base;
    }
    // An id or a name is looked up in the game: only awaiting it gives the entity.
    const lookup = async () => {
      const r = await req('entity.resolve', { entity: h }).catch(e => { throw new GtaError(`entity("${h}"): nothing has that id or name (${e.message}). world.find() lists what Auteur created and what scripts named.`); });
      if (!r || r.ok === false || !r.value || !r.value.handle) throw new GtaError(`entity("${h}") no longer exists${r && r.reason ? ': ' + r.reason : ''}. world.find() lists what is still there.`);
      const v = r.value;  // the resolve already says what it is: no second question to the game
      const e = v.kind === 'vehicle' ? new Vehicle(v.handle) : v.kind === 'ped' ? new Ped(v.handle) : new Entity(v.handle);
      e.id = v.id;
      if (v.model) e.label = ctx.files.modelName(v.model) || `model ${v.model}`;
      return e;
    };
    return { handle: h, then: (resolve, reject) => lookup().then(resolve, reject) };
  };

  return {
    globals: { state, entity },
    into: {
      Entity: {
        // Give it a name a later script can ask for; with no argument, the name it has.
        async name(name) {
          if (name === undefined) return (await op('entity.resolve', { entity: await handleOf(this) })).name ?? null;
          const r = await op('entity.name', { entity: await handleOf(this), name: String(name) });
          this.id = r.id;
          return { name: r.name, id: r.id, handle: r.handle, ...(r.movedFrom ? { movedFrom: r.movedFrom } : {}) };
        },
        async tag(...tags) { return (await op('entity.tag', { entity: await handleOf(this), add: tags.flat().map(String) })).tags; },
        async untag(...tags) { return (await op('entity.tag', { entity: await handleOf(this), remove: tags.flat().map(String) })).tags; },
      },
      world: {
        async find(q = {}) {
          if (!q || typeof q !== 'object' || Array.isArray(q)) throw new GtaError('world.find({ name, tag, kind, model, near, within, owner, sort, limit }).');
          const known = ['name', 'tag', 'tags', 'kind', 'model', 'owner', 'near', 'within', 'sort', 'limit'];
          const unknown = Object.keys(q).filter(k => !known.includes(k));
          if (unknown.length) throw new GtaError(`world.find has no filter ${unknown.map(k => `"${k}"`).join(', ')}. Filters: ${known.join(', ')}.`);
          const params = { ...q };
          if (q.near instanceof Entity) params.near = await handleOf(q.near);
          if (q.model && typeof q.model === 'object') params.model = q.model.model || q.model.id || q.model.name;
          const v = await op('entity.find', params);
          const out = v.entities.map(wrapFound);
          return Object.assign(out, { matched: v.matched, truncated: v.truncated, searched: v.searched, goneSinceLastSeen: v.goneSinceLastSeen });
        },
      },
    },
  };
}

export const checks = [
  { name: 'a name outlives the script that gave it', changes: true, in: ['sim'], code: 'const car = await spawn.vehicle("emerus", { inside: false }); const named = await car.name("Verify Getaway"); await car.tag("verify", "stage"); await state.set("verify-car", { car, note: 7 }); return named.name === "Verify Getaway" && /^veh:/.test(named.id)' },
  { name: 'a later script finds it by name, id, tag and state', changes: true, in: ['sim'], code: 'const byName = await entity("verify getaway"); const [newest] = await world.find({ kind: "vehicle", limit: 1 }); const tagged = await world.find({ tag: "stage" }); const byId = await entity(newest.id); const kept = await state.get("verify-car"); const same = [newest.handle, byId.handle, tagged[0].handle, kept.car.handle].every(h => h === byName.handle); const near = await world.find({ within: 500, kind: "vehicle" }); log(newest.id, newest.label, tagged.matched, near.length); await byName.delete(); const after = await world.find({ tag: "stage" }); let gone = ""; try { await entity("verify getaway") } catch (e) { gone = e.message } return same && kept.note === 7 && byName.kind === "vehicle" && tagged.matched === 1 && near.length >= 1 && after.length === 0 && /no longer exists|nothing has that/.test(gone)' },
  { name: 'state keeps values and says so when it has none', code: 'await state.set("verify-n", [1, { a: 2 }]); const v = await state.get("verify-n"); const none = await state.get("verify-missing", "fallback"); const had = await state.delete("verify-n"); return v[1].a === 2 && none === "fallback" && had === true && !(await state.keys()).includes("verify-n")' },
];
