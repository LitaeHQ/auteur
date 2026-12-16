// The game's anim scenes (multi-actor scripted sequences: a greeting, a handshake, a sit-down) driven the
// way its own scripts drive them: through the AnimScene engine methods (SetEntity, SetString, SetOrigin, Load,
// Start...), which the addon calls directly. And any engine method on any script object: scripts.call.
import { joaat } from '../../natives.mjs';
import { methodName, joaatExact } from '../method_names.mjs';

export const api = [{
  name: 'anim.scene.play',
  sig: 'await anim.scene.play(scene, { roles: { role: ped }, vars: { key: value }, origin?: [x,y,z] | { pos, rot } | ped | false, at?: ped, flags = 0, wait = "end" | "start", release = true, read?: [key], timeoutMs = 60000 })',
  returns: '{ state: "completed" | "running" | "stopped" | "failed", scene, roles: { role: boundPed }, origin, duration, phase, outputs?, moved?, warnings, reason? }',
  tags: ['animscene', 'scene', 'cutscene', 'sync scene', 'multi actor', 'interaction', 'sit', 'play', 'direct', 'game scene', 'cast'],
  summary: 'Play one of the game\'s own anim scenes with your cast, the way its scripts do: create it, bind each role to a ped (role names such as "jason" or hashes such as "0x2913C629"; "player"/me for the player), set its variables, place it, load, start and (wait: "end") wait until it finishes, then give it back. vars picks the setter by value: true/false SetBool, an integer SetInt, a fraction SetFloat, a name or "0x..." hash SetString ({ float: 1 } / { int: 1 } / { hash: "x" } force one). Without origin the scene plays where its actors are: at `at`, else the first role that is not the player, at that ped\'s feet and heading. A scene\'s authored origin can be a place across the map, which carries the cast there: origin: false keeps it anyway. read lists GetHashString keys to read when the scene ends (a scene that picks a variant for the next one reports it there). anim.scene.recipe(scene) answers which roles and variables the game sets for it.',
  example: 'const ped = (await world.peds(6)).find(p => p.handle !== me.handle); if (!ped) return "No actor nearby"; return await anim.scene.play("0x8BD45BC8", { roles: { brian: ped }, wait: "end" })',
}, {
  name: 'anim.scene.recipe',
  sig: 'await anim.scene.recipe(scene, { limit = 6 } = {})',
  returns: '{ scene, sites: [{ script, line, function, var, flags, roles: [{ role, entity, line, elsewhere? }], vars: [{ kind, key, value, line }], origin: [line], start: [line], other }] }',
  tags: ['animscene', 'scene', 'recipe', 'roles', 'how does the game', 'script', 'setup'],
  summary: 'How the game sets up an anim scene, read from its decompiled scripts (no game call, about a second): every place a script creates it, the flags it passes, the roles it binds and to what (the player, the partner, a ped field), the strings, bools, floats and ints it sets, and the lines where it places and starts it. A role or value the script writes as a literal comes back hashed and named (Hash("jason") is { hash: "0x257E5BAC", name: "jason" }); one it computes keeps the expression; a helper that picks between names gives oneOf. Calls outside the creating function are marked elsewhere (often a later stage of the same scene, sometimes another scene in the same field). scripts.source(script, { line }) reads the code around one.',
  example: 'return await anim.scene.recipe("0x8BD45BC8")',
}, {
  name: 'anim.scene.create',
  sig: 'const sc = await anim.scene.create(scene, { flags = 0 } = {})  |  anim.scene.of("scene:3")',
  returns: 'an AnimScene: sc.id, sc.hash, sc.warnings (a role the scene accepted but GetPed does not read back: an object or vehicle role), and the methods bind(roles), unbind(role), set(vars), get(key, "hash" | "bool" | "float"), origin(pos, rot?) or origin(ped), start({ reset, timeoutMs }), state(), wait({ until: "end" | "running", timeoutMs }), stop(mode), ped(role), methods(), call(name, ...args), release()',
  tags: ['animscene', 'scene', 'create', 'bind', 'role', 'origin', 'engine method', 'object'],
  summary: 'An anim scene as an object, step by step, for what anim.scene.play does not cover: bind roles one at a time, set variables between stages, read what the scene reports (get), stop it early, chain one scene into the next. Every method is one direct engine call with the result read back (bind reads the role\'s ped back with GetPed; start checks IsRunning). The scene belongs to a game script thread and dies with it; release() gives it back when you are done. sc.call(name, ...args) reaches any of its 110 engine methods (sc.methods() lists them, named).',
  example: 'const sc = await anim.scene.create("0x8BD45BC8"); const ped = (await world.peds(6)).find(p => p !== me); await sc.bind({ brian: ped }); await sc.origin(ped); await sc.start(); const end = await sc.wait(); await sc.release(); return end',
}, {
  name: 'scripts.call',
  sig: 'await scripts.call(object, method, ...args)  |  scripts.methods(object)  |  scripts.release(object)',
  returns: 'call: { result, kind, cells, method: { name, hash, slot, argCells, resultCells } }; methods: { typeToken, count, methods: [{ slot, name, hash, argCells, resultCells, kinds }] }; release: envelope',
  tags: ['engine method', 'method', 'script object', 'type', 'vm', 'reflection', 'call', 'animscene', 'object'],
  summary: 'Call an engine method of a script object (an anim scene, any object animscene.create or the scripts made and pinned) by name ("SetEntity"), hash ("0x9F72484A") or "slot:61", the way the game\'s scripts call it: the addon resolves the method from the object\'s type and calls its handler with the object as `this`. object: an objectId ("scene:3"), an AnimScene, or { address } for a raw object. Arguments: a Ped/Entity (two cells), [x, y, z] (a packed vector, two cells), an integer, a fraction (a float), true/false, a name (hashed like Hash("name")) or "0x...". A name the object\'s type has twice (overloads) resolves to the one whose argument cell count matches, as the addon picks it; a name the mined list lacks still resolves by its case-sensitive hash. A ledger id ("ped:3") argument is looked up as that entity. A whole number is an int cell: pass { float: 1 } for a float parameter. result: decoded by what the method returns, known by its name (GetFloat, GetPhase... a float; GetBool, Is*, Has*, Was* true/false; GetHashString, GetHash "0x..."; GetPed, GetVehicle, GetObject an Entity or null; GetVector3 and *Pos [x, y, z]); any other one-cell result is a signed 32-bit int (cells keeps all 64 bits), any other two-cell result is { cells, asEntity, asVec } (both views; nothing guessed). kind says which. scripts.methods lists every method of the object\'s type with the names the scripts use.',
  example: 'const sc = await anim.scene.create("0x8BD45BC8"); const r = await scripts.call(sc, "IsLoaded", 0); await sc.release(); return r.result',
}];

export function install({ req, handleOf, Entity, Ped, me, entity, globals, sleep, GtaError, round }) {
  const hex = n => '0x' + (Number(n) >>> 0).toString(16).toUpperCase().padStart(8, '0');
  const asHash = v => {
    if (typeof v === 'number') return hex(v);
    const s = String(v).trim();
    if (/^0x[0-9a-f]{1,8}$/i.test(s)) return hex(parseInt(s, 16));
    if (/^-?\d+$/.test(s)) return hex(Number(s));
    return hex(joaat(s));
  };
  const f32 = new DataView(new ArrayBuffer(4));
  const floatBits = x => { f32.setFloat32(0, x, true); return f32.getUint32(0, true); };
  const bitsFloat = b => { f32.setUint32(0, Number(BigInt.asUintN(32, BigInt(b))), true); return f32.getFloat32(0, true); };
  const vecCells = ([x, y, z]) => ['0x' + ((BigInt(floatBits(y)) << 32n) | BigInt(floatBits(x))).toString(16), '0x' + floatBits(z).toString(16)];
  const isEntity = v => v instanceof Entity || (v && typeof v === 'object' && typeof v.handle === 'string');
  const HANDLE = /^(0x[0-9a-f]+):(0x[0-9a-f]+)$/i;
  const ent = x => (globals.entity || entity)(x);
  // An entity with a real handle: a plain { handle } or a ledger id ("ped:3") is looked up (the player stays me).
  const asEnt = async v => {
    if (v === 'player' || v === 'me' || v === me || (v && v.handle === 'player')) return me;
    if (v instanceof Entity && HANDLE.test(v.handle) && typeof v.then !== 'function') return v;
    return await ent(isEntity(v) ? v.handle : String(v));
  };
  const entCells = async v => {
    let h = isEntity(v) ? await handleOf(v) : v === 'player' || v === 'me' ? await handleOf(me) : String(v);
    if (!HANDLE.test(h)) h = await handleOf(await asEnt(v));
    const m = HANDLE.exec(h);
    if (!m) throw new GtaError(`Not an entity handle: ${h}`);
    return [m[1], m[2]];
  };
  // One argument as the cells an engine method takes.
  const cellsOf = async v => {
    if (v === null || v === undefined) return [0];
    if (typeof v === 'boolean') return [v ? 1 : 0];
    if (typeof v === 'number') return [Number.isInteger(v) ? v : { f: v }];
    if (isEntity(v) || v === 'player' || v === 'me') return entCells(v);
    if (Array.isArray(v) && v.length === 3 && v.every(Number.isFinite)) return vecCells(v);
    if (typeof v === 'string') {
      if (HANDLE.test(v)) return entCells(v);
      if (/^0x[0-9a-f]+$/i.test(v) || /^\$\d+(\.\d+)?$/.test(v)) return [v];
      // A ledger id is an entity (two cells), never a name to hash.
      if (/^[a-z]+:\d+$/i.test(v)) {
        try { return await entCells(await asEnt(v)); }
        catch (e) { throw new GtaError(`"${v}" looks like an entity id but is not one (${e.message}): pass entity("${v}") for an entity, or { hash: "${v}" } to hash the text`); }
      }
      return [asHash(v)];
    }
    if (typeof v === 'object' && ('f' in v || 'objectId' in v || 'cells' in v || 's' in v)) return [v];
    if (typeof v === 'object' && 'float' in v) return [{ f: Number(v.float) }];
    if (typeof v === 'object' && 'int' in v) return [Math.trunc(Number(v.int))];
    if (typeof v === 'object' && 'hash' in v) return [asHash(v.hash)];
    throw new GtaError(`An engine method argument must be an entity, [x, y, z], a number, true/false, a name or "0x...": got ${JSON.stringify(v)}`);
  };
  const isAddress = o => (typeof o === 'string' && /^0x[0-9a-f]+$/i.test(o)) || (o && typeof o === 'object' && !(o instanceof AnimScene) && !o.objectId && o.address);
  const thisOf = o => {
    if (o instanceof AnimScene) return { objectId: o.id };
    if (typeof o === 'string') return /^0x[0-9a-f]+$/i.test(o) ? o : { objectId: o };
    if (o && typeof o === 'object' && o.objectId) return { objectId: o.objectId };
    if (o && typeof o === 'object' && o.address) return String(o.address);
    throw new GtaError('scripts.call needs an object: an objectId ("scene:3"), an AnimScene, or { address: "0x..." }');
  };
  const objectId = o => o instanceof AnimScene ? o.id : typeof o === 'string' ? o : o && (o.objectId || o.address);

  // Methods are cached per objectId only: a raw address can be reused by another object (of another type) after GC.
  const methodCache = new Map();
  const methodsOf = async (o, allowType = false) => {
    const key = isAddress(o) ? null : objectId(o);
    if (key && methodCache.has(key)) return methodCache.get(key);
    const t = allowType && o?.type != null ? { type: o.type }
      : allowType && o?.record != null ? { record: o.record } : thisOf(o);
    const r = await req('object.methods', typeof t === 'string' ? { address: t } : t);
    if (!r || r.ok === false || !r.value) throw new GtaError(`object.methods: ${(r && (r.reason || r.error)) || 'no answer'}`);
    const v = { ...r.value, methods: r.value.methods.map(m => ({ name: methodName(m.hash), ...m })) };
    if (key) methodCache.set(key, v);
    return v;
  };
  // Every descriptor the selector names: a type can hold one name more than once with different cell counts.
  const candidatesOf = (list, sel) => {
    const s = String(sel);
    if (/^slot:\d+$/.test(s)) return list.methods.filter(m => m.slot === Number(s.slice(5)));
    if (/^0x[0-9a-f]{1,8}$/i.test(s)) return list.methods.filter(m => (parseInt(m.hash, 16) >>> 0) === (parseInt(s, 16) >>> 0));
    // A name the mined list lacks still matches by its case-sensitive hash, the way the addon resolves names.
    const h = joaatExact(s);
    return list.methods.filter(m => m.name === s || (parseInt(m.hash, 16) >>> 0) === h);
  };
  // The overload the addon would call: argCells equal to the cells given (pad: the smallest that takes them all).
  const pickOverload = (cands, n, pad) => {
    const exact = cands.find(m => m.argCells === n);
    if (exact || !pad) return exact || null;
    return cands.filter(m => m.argCells >= n).sort((a, b) => a.argCells - b.argCells)[0] || null;
  };

  // What a method returns is not in its descriptor (kinds are its arguments'): it is known by name.
  const FLOAT_RESULTS = new Set(['GetFloat', 'GetPhase', 'GetRate', 'GetTime', 'GetDuration', 'GetBlendRatio', 'GetTemperature', 'GetThrottle', 'GetTimeStep', 'GetVolumeFloat', 'Mass', 'BodyMass']);
  const BOOL_RESULTS = new Set(['GetBool', 'GetVolumeBool', 'CanSkip', 'OwnsEntity', 'Pressed']);
  const HASH_RESULTS = new Set(['GetHashString', 'GetHash']);
  const ENTITY_RESULTS = new Set(['GetPed', 'GetVehicle', 'GetObject']);
  const VEC_RESULTS = new Set(['GetVector3', 'GetWorldPos', 'GetLocalPos', 'GetRelativePos', 'GetObjectPos', 'GetCameraPosition', 'GetVelocity', 'LinearVelocity', 'GetWindVelocity']);
  const u32 = c => Number(BigInt.asUintN(32, BigInt(c)));
  const asEntityView = cells => BigInt(cells[0]) || BigInt(cells[1] || 0) ? new Entity(`${cells[0]}:${cells[1]}`) : null;
  // The packed layout vecCells writes: cell 0 is y<<32 | x, cell 1 is z.
  const asVecView = cells => { const a = BigInt(cells[0]); return [bitsFloat(a & 0xFFFFFFFFn), bitsFloat(a >> 32n), bitsFloat(cells[1] || 0)].map(n => round(n, 4)); };
  const decode = (m, cells) => {
    if (!cells || !cells.length) return { kind: 'none', result: undefined };
    const name = m.name || '';
    if (FLOAT_RESULTS.has(name)) return { kind: 'float', result: round(bitsFloat(cells[0]), 4) };
    if (BOOL_RESULTS.has(name) || /^(Is|Has|Was)[A-Z]/.test(name)) return { kind: 'bool', result: u32(cells[0]) !== 0 };
    if (HASH_RESULTS.has(name)) return { kind: 'hash', result: hex(u32(cells[0])) };
    if (ENTITY_RESULTS.has(name) && cells.length >= 2) return { kind: 'entity', result: asEntityView(cells) };
    if (VEC_RESULTS.has(name) && cells.length >= 2) return { kind: 'vector', result: asVecView(cells) };
    if (cells.length >= 2 || m.resultCells >= 2) return { kind: 'cells', result: { cells, asEntity: asEntityView(cells), asVec: asVecView(cells) } };
    // Signed 32-bit: a 64-bit value or a pointer is only whole in cells.
    return { kind: 'int', result: Number(BigInt.asIntN(32, BigInt(cells[0]))) };
  };
  // pad: fill missing trailing arguments with 0 (the flags most setters end with).
  const callMethod = async (o, method, args, { pad = false } = {}) => {
    const list = await methodsOf(o);
    const cands = candidatesOf(list, method);
    if (!cands.length) throw new GtaError(`${objectId(o) || 'the object'} has no method "${method}": scripts.methods(obj) lists them`);
    const cells = [];
    for (const a of args) cells.push(...await cellsOf(a));
    const m = pickOverload(cands, cells.length, pad);
    if (!m) {
      const counts = [...new Set(cands.map(c => c.argCells))].sort((a, b) => a - b).join(' or ');
      throw new GtaError(`${cands[0].name || cands[0].hash} takes ${counts} argument cell(s) after the object, got ${cells.length} (an entity and a vector are two cells each; a whole number is one int cell, { float: 1 } sends a float)`);
    }
    while (cells.length < m.argCells) cells.push(0);
    const r = await req('call', { method: m.hash, this: thisOf(o), args: cells });
    if (!r || !Array.isArray(r.cells)) throw new GtaError(`${m.name || m.hash}: ${(r && (r.error || r.reason)) || 'no answer'}`);
    const d = decode(m, r.cells);
    return { result: d.result, kind: d.kind, cells: r.cells, method: { name: m.name, hash: m.hash, slot: m.slot, argCells: m.argCells, resultCells: m.resultCells } };
  };

  const settledValue = (r, what) => {
    if (r && r.ok !== false && r.state !== 'failed' && r.state !== 'unsupported' && r.state !== 'refused' && r.state !== 'unavailable') return r.value || {};
    throw new GtaError(`${what}: ${(r && (r.reason || r.error)) || 'no answer'}`);
  };
  const posOf = async e => { const x = typeof e.pos === 'function' ? e : await asEnt(e); return await x.pos(); };
  const headingOf = async e => { if (!(e instanceof Entity)) e = await asEnt(e); const h = await globals.native.GET_ENTITY_HEADING(e); return typeof h === 'number' ? h : Number(h) || 0; };

  class AnimScene {
    constructor(id, info = {}) { this.id = id; this.hash = info.sceneHash || info.hash || null; this.roles = {}; this.info = info; this.warnings = []; }
    toJSON() { return { scene: this.hash, objectId: this.id, roles: this.roles }; }
    async methods() { return await methodsOf(this); }
    async call(method, ...args) { return await callMethod(this, method, args); }
    async bind(roles) {
      const out = {};
      for (const [role, who] of Object.entries(roles || {})) {
        if (who === null || who === undefined) throw new GtaError(`bind ${role}: no ped given for this role`);
        const h = await handleOf(who === 'player' || who === 'me' ? me : isEntity(who) ? who : entity(String(who)));
        // A scene made a moment ago takes no roles for its first few frames: the game's scripts bind on later
        // frames and never see it. Ask again for up to 1.5 s while the scene refuses (accepted: false); an entity
        // that does not exist is not worth asking again for.
        const t0 = Date.now();
        for (;;) {
          const r = await req('animscene.bind', { objectId: this.id, role: asHash(role), ped: h });
          if (r && r.ok !== false && r.state !== 'failed') {
            const v = settledValue(r, `bind ${role}`);
            // partial: SetEntity accepted, GetPed does not read it back (an object or vehicle role): kept, said.
            if (r.state === 'partial' || v.readBackMatches === false) this.warnings.push(`bind ${role}: ${r.reason || `the scene reads back ${v.readBack} for the role, not ${h}`}`);
            break;
          }
          const fresh = r && r.value && r.value.accepted === false;
          if (!fresh || Date.now() - t0 > 1500) settledValue(r, `bind ${role}${fresh ? ' (asked for 1.5 s)' : ''}`);
          await sleep(60);
        }
        this.roles[role] = h;
        out[role] = h;
      }
      return out;
    }
    async unbind(role) {
      // Bound through another wrapper (anim.scene.of(id)): the scene itself says who has the role.
      let h = this.roles[role];
      if (!h) { const p = await this.ped(role).catch(() => null); if (p) h = await handleOf(p); }
      if (!h) throw new GtaError(`No ped is bound to ${role} (GetPed reads none; an object or vehicle role is unbound through the wrapper that bound it)`);
      const v = settledValue(await req('animscene.bind', { objectId: this.id, role: asHash(role), ped: h, remove: true }), `unbind ${role}`);
      delete this.roles[role];
      return v;
    }
    async set(vars, { flag = 0 } = {}) {
      const done = {};
      for (const [key, raw] of Object.entries(vars || {})) {
        let method, value = raw;
        if (typeof raw === 'boolean') method = 'SetBool';
        else if (typeof raw === 'number') method = Number.isInteger(raw) ? 'SetInt' : 'SetFloat';
        else if (raw && typeof raw === 'object' && 'float' in raw) { method = 'SetFloat'; value = Number(raw.float); }
        else if (raw && typeof raw === 'object' && 'int' in raw) { method = 'SetInt'; value = Math.trunc(Number(raw.int)); }
        else if (raw && typeof raw === 'object' && 'bool' in raw) { method = 'SetBool'; value = !!raw.bool; }
        else { method = 'SetString'; value = asHash(raw && typeof raw === 'object' && 'hash' in raw ? raw.hash : raw); }
        if (method === 'SetFloat') value = { f: value };
        await callMethod(this, method, [asHash(key), value, flag], { pad: true });
        done[key] = { method, value: raw };
      }
      return done;
    }
    async get(key, kind = 'hash') {
      const method = { hash: 'GetHashString', string: 'GetHashString', bool: 'GetBool', float: 'GetFloat' }[kind];
      if (!method) throw new GtaError('get(key, kind): kind is "hash", "bool" or "float"');
      const r = await callMethod(this, method, [asHash(key)], { pad: true });
      const c = r.cells[0];
      // By the getter's own return type, whatever the decoder made of it.
      return kind === 'hash' || kind === 'string' ? hex(u32(c)) : kind === 'bool' ? u32(c) !== 0 : round(bitsFloat(c), 4);
    }
    // origin(ped): at the ped's feet with its heading. origin([x,y,z], [rx,ry,rz]) or origin({ pos, rot }).
    async origin(where, rot) {
      let pos, r;
      if (isEntity(where) || where === 'player' || where === 'me') {
        const e = await asEnt(where);
        const p = await posOf(e);
        pos = [p[0], p[1], p[2] - (e instanceof Ped ? 1.0 : 0)];
        r = [0, 0, await headingOf(e)];
      } else if (Array.isArray(where)) { pos = where; r = rot || [0, 0, 0]; }
      else if (where && where.pos) { pos = where.pos; r = where.rot || (where.heading != null ? [0, 0, where.heading] : [0, 0, 0]); }
      else throw new GtaError('origin(ped) or origin([x, y, z], [rx, ry, rz]) or origin({ pos, rot | heading })');
      await callMethod(this, 'SetOrigin', [pos, r, 2]);
      this.placed = { pos: pos.map(n => round(n, 3)), rot: r.map(n => round(n, 2)) };
      return this.placed;
    }
    async start({ reset = false, timeoutMs = 15000 } = {}) {
      return settledValue(await req('animscene.start', { objectId: this.id, reset, timeoutMs }), `start ${this.hash || this.id}`);
    }
    async state() { return settledValue(await req('animscene.state', { objectId: this.id }), `state ${this.id}`); }
    async wait({ until = 'end', timeoutMs = 60000, everyMs = 250 } = {}) {
      const t0 = Date.now();
      let st;
      for (;;) {
        st = await this.state();
        if (until === 'running' ? st.IsRunning : (st.IsFinished || (!st.IsRunning && !st.IsLoading))) break;
        if (Date.now() - t0 > timeoutMs) return { ...st, timedOut: true, waitedMs: Date.now() - t0 };
        await sleep(everyMs);
      }
      return { ...st, waitedMs: Date.now() - t0 };
    }
    // Abort takes effect on the scene's next update: read it back until it stops running (up to 1.5 s).
    async stop(mode = 0) {
      const v = settledValue(await req('animscene.stop', { objectId: this.id, mode }), `stop ${this.id}`);
      const t0 = Date.now();
      let st = { IsRunning: v.running };
      while (st.IsRunning && Date.now() - t0 < 1500) { await sleep(50); st = await this.state(); }
      return { aborted: v.aborted, running: !!st.IsRunning, waitedMs: Date.now() - t0 };
    }
    async ped(role) { const r = await callMethod(this, 'GetPed', [asHash(role), 0]); return r.result; }
    async release() { methodCache.delete(this.id); return await req('object.release', { objectId: this.id }); }
  }

  const create = async (scene, { flags = 0 } = {}) => {
    const r = await req('animscene.create', { scene: asHash(scene), flags: hex(flags) });
    const v = settledValue(r, `create ${asHash(scene)}`);
    if (!v.objectId) throw new GtaError(`create ${asHash(scene)}: the scene was made but not pinned`);
    return new AnimScene(v.objectId, v);
  };

  const play = async (scene, { roles = {}, vars = {}, origin, at, flags = 0, wait = 'end', release = true, read = [], timeoutMs = 60000, reset = false } = {}) => {
    const warnings = [];
    // One deadline for the whole play: loading and waiting share timeoutMs.
    const deadline = Date.now() + timeoutMs;
    let sc, timedOut = false;
    try { sc = await create(scene, { flags }); }
    catch (e) { return { scene: asHash(scene), state: 'failed', reason: e.message, warnings }; }
    const out = { scene: sc.hash, objectId: sc.id };
    try {
      const bound = await sc.bind(roles);
      out.roles = bound;
      if (Object.keys(vars).length) out.vars = await sc.set(vars);
      // Where it plays. Without one the scene keeps its authored origin, which can be anywhere on the map.
      const cast = Object.values(roles).map(w => w === 'player' || w === 'me' ? me : isEntity(w) ? w : entity(String(w)));
      if (origin !== false) {
        const anchor = origin !== undefined ? origin : at || cast.find(e => e !== me && e.handle !== 'player') || cast[0] || me;
        out.origin = await sc.origin(anchor);
      } else warnings.push('origin: false keeps the scene\'s authored origin: the cast moves to wherever the scene was made for');
      const before = [];
      for (const e of cast) before.push(await posOf(e).catch(() => null));
      const started = await sc.start({ reset, timeoutMs: Math.max(200, Math.min(deadline - Date.now(), 20000)) });
      out.loadMs = started.loadMs;
      let st = await sc.state();
      out.duration = st.GetDuration;
      if (wait === 'end') {
        st = await sc.wait({ until: 'end', timeoutMs: Math.max(0, deadline - Date.now()) });
        if (st.timedOut) { timedOut = true; warnings.push(`the scene still ran after ${timeoutMs} ms`); }
      }
      out.phase = st.GetPhase;
      out.state = st.IsFinished ? 'completed' : st.IsRunning ? 'running' : 'stopped';
      if (read.length) { out.outputs = {}; for (const k of read) out.outputs[k] = await sc.get(k).catch(e => `(${e.message})`); }
      const moved = {};
      for (let i = 0; i < cast.length; i++) {
        if (!before[i]) continue;
        const p = await posOf(cast[i]).catch(() => null);
        if (!p) continue;
        const d = Math.hypot(p[0] - before[i][0], p[1] - before[i][1], p[2] - before[i][2]);
        if (d > 3) moved[Object.keys(roles)[i]] = round(d, 1);
      }
      if (Object.keys(moved).length) {
        out.moved = moved;
        if (Object.values(moved).some(d => d > 25)) warnings.push('a bound ped ended far from where it started: the scene\'s origin is not where the cast is (pass origin)');
      }
    } catch (e) {
      out.state = 'failed';
      out.reason = e.message;
    } finally {
      if (sc.warnings.length) warnings.push(...sc.warnings);
      // A failed scene is always given back. A running one is given back when it was to be waited for to its end
      // (wait: "end" that timed out: stopped first); wait: "start" with release keeps it for the caller.
      if (release && timedOut && out.state === 'running') {
        await sc.stop().catch(e => warnings.push(`stop: ${e.message}`));
        out.state = 'stopped';
        warnings.push('stopped and released at the deadline (timeoutMs)');
      }
      if (out.state === 'failed' || (release && out.state !== 'running')) {
        const rr = await sc.release().catch(e => ({ ok: false, reason: e.message }));
        out.released = !!rr && rr.ok !== false && rr.state !== 'failed';
        if (!out.released) { out.sceneObject = sc; warnings.push(`release failed (${(rr && (rr.reason || rr.error)) || 'no answer'}): the scene is still held; sceneObject.release() gives it back`); }
      } else {
        out.sceneObject = sc;
        if (out.state === 'running') warnings.push(`the scene is still running and held: ${sc.id}; sceneObject.release() (or anim.scene.release("${sc.id}")) gives it back`);
      }
    }
    out.warnings = warnings;
    return out;
  };

  const recipe = async (scene, opts = {}) => {
    const S = await import('../../knowledge/scripts_index.mjs');
    return await S.animSceneRecipe(asHash(scene), opts);
  };

  const prev = globals.anim.scene || {};
  const pedState = async (ped, sceneId = 0) => await req('animscene.state', { ped: await handleOf(ped ?? me), sceneId });
  const sceneApi = {
    play, recipe, create,
    of: id => new AnimScene(String(id)),
    describe: prev.describe || (async name => await req('animscene.describe', { scene: asHash(name) })),
    // state(sceneOrPed): an AnimScene or "scene:N" reads the scene; a ped reads what scene it is in.
    state: async (x, sceneId = 0) => x instanceof AnimScene ? await x.state() : typeof x === 'string' && /^scene:/.test(x) ? await new AnimScene(x).state() : await pedState(x, sceneId),
    bind: async (sc, roles) => await (sc instanceof AnimScene ? sc : new AnimScene(String(sc))).bind(roles),
    start: async (sc, opts) => await (sc instanceof AnimScene ? sc : new AnimScene(String(sc))).start(opts),
    stop: async (sc, mode) => await (sc instanceof AnimScene ? sc : new AnimScene(String(sc))).stop(mode),
    release: async sc => await (sc instanceof AnimScene ? sc : new AnimScene(String(sc))).release(),
  };

  return {
    into: {
      anim: { scene: sceneApi },
      scripts: {
        methods: async o => await methodsOf(o, true),
        call: async (o, method, ...args) => await callMethod(o, method, args),
        release: async o => { const id = objectId(o); methodCache.delete(id); return await req('object.release', { objectId: id }); },
        // Filters reach the addon now (before, only limit did): { identityHash, nameJoaat | name, moduleHash, limit, offset }.
        types: async (opts = {}) => await req('script.types', typeof opts === 'number' ? { limit: opts } : { limit: 64, ...opts, ...(opts.name && !/^0x/i.test(String(opts.name)) ? { name: asHash(opts.name) } : {}) }),
      },
    },
  };
}

export const checks = [{
  // Knowledge only: answers with the game closed, from the decompiled scripts when they are on this machine.
  name: 'scene recipe reads the roles a game scene binds',
  code: 'const r = await anim.scene.recipe("0x8BD45BC8"); log(r.indexed, r.sites && r.sites.length); return r.indexed === false || r.sites.some(s => s.roles.some(x => x.role.hash === "0x2913C629"))',
}, {
  name: 'a scene that cannot be made fails with the reason and leaves nothing behind', in: ['sim'],
  code: 'const r = await anim.scene.play("0x12345678", { roles: { jason: me } }); let why = ""; try { await anim.scene.create("0x12345678") } catch (e) { why = e.message } let bad = ""; try { await scripts.call("scene:999", "IsLoaded", 0) } catch (e) { bad = e.message } log(r.reason, why, bad); return r.state === "failed" && typeof r.reason === "string" && why.length > 0 && bad.length > 0',
}, {
  // A game scene (0x8BD45BC8, keysbossplanedinnerdateintro: roles brian + player), its brian role played on the nearest
  // ped where it stands, then stopped and given back. 0x8BD45BC8: recipe only, live check pending.
  name: 'a game anim scene plays with a bound cast, reads its state and is released', in: ['game'], changes: true,
  code: 'const d = (await world.peds(15)).find(p => p.handle !== me.handle); if (!d) { log("no ped nearby"); return false } const sc = await anim.scene.create("0x8BD45BC8"); try { await sc.bind({ brian: d }); await sc.origin(d); await sc.start(); const st = await sc.state(); const back = await sc.ped("brian"); const loaded = await scripts.call(sc, "IsLoaded", 0); const m = await scripts.methods(sc); const stop = await sc.stop(); log(st.GetDuration, back && back.handle, loaded.result, m.count, stop.running); return st.IsRunning === true && back && back.handle === d.handle && loaded.result === true && m.count > 100 && stop.running === false } finally { await sc.release() }',
}];
