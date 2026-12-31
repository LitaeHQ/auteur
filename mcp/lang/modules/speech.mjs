import { joaat } from '../../natives.mjs';

export const api = [
  { name: 'Ped.speak', sig: 'ped.speak(cue, { variant = 1, voice, target: entity, style: name } = {})', returns: '{ state, accepted, playing, before, cue, voice, variant, reason }', tags: ['voice', 'speech', 'audio', 'say', 'talk', 'line', 'dialogue'], changes: 'speech',
    summary: 'Make a ped say one of the game\'s own recorded lines. cue is the line\'s hash (or a name, which is hashed): the game\'s scripts know lines only by hash, and scripts.callers("PLAY_PED_AMBIENT_SPEECH_NATIVE") shows which they use where; 0x080AD4ED and 0x3780E306 are lines Jason has. voice is "jason", "lucia" or a hash (default: taken from the ped\'s model, else the ped\'s own voice). The game answers whether this voice has the cue (accepted); verified means it accepted and the ped was speaking a moment later. Which line was said cannot be read back: capture.sound() records it. Text of your own cannot be spoken: only recorded lines exist.',
    example: 'const r = await me.speak(0x080AD4ED); await check("Jason spoke", r.accepted && r.playing); return r' },
  { name: 'hooks.pointer', sig: 'hooks.pointer(nativeName, cellIndex, { for = 5000 } = {})', returns: '{ kind, samples, object?, reason }', tags: ['native', 'pointer', 'managed', 'struct'],
    summary: 'Watch calls from game scripts. Index is zero-based in cells, so the pointer after a ped is 2. A matching type record suggests a managed object. A raw classification is provisional. No matching calls means unknown.',
    example: 'return await hooks.pointer("PLAY_PED_AMBIENT_SPEECH_NATIVE", 2)' },
  { name: 'native', sig: 'native.NAME(...args)  |  native.call(nameOrId, args, opts)  |  native.batch(calls, opts)  |  native.list(NAME, args, { of })', returns: 'decoded result, or { value, bufs?, buffers?, warnings? } when buffers or warnings are present', tags: ['native', 'script function', 'struct', 'pointer', 'ABI'],
    summary: 'Call any of the game\'s 6,829 script natives. Entities accept handles, Entity objects, ledger ids or @names; vectors accept [x,y,z] or {x,y,z}; untyped cells accept {joaat}, {model}, {float}, {str}, {buf:bytes}, {cells:[...]}, {struct:{byteOffset:[type,value]},size} (types: i32/u32/i64/u64/float/hash/vector3/entity/text/ptr/inline), or {objectId} for a live GC-pinned script object. Warns when an angle parameter expects radians and magnitude exceeds 2pi. Refusals hold for every pipe client unless unsafe:true is passed.',
    example: 'return await native.PLAY_PED_AMBIENT_SPEECH_NATIVE(me, { size: 128, struct: { 0x10: ["hash", 0x65A7C535], 0x18: ["i32", 1], 0x2C: ["entity", me] } })' },
  { name: 'native.call', sig: 'native.call(nameOrId, args, { read, ret, unsafe } = {})  |  native.call(nameOrId, ...args)', returns: 'value or { value, bufs?, buffers?, warnings? }', tags: ['native', 'pointer', 'ABI', 'struct', 'buffer', 'readback'],
    summary: 'Call one native by name or 0x id with typed pointer arguments and typed readback. Name any {buf}, {struct} or {cells} buffer with {name:"..."}, then decode bytes written by the native with {read:{bufName:{field:[byteOffset,type]}}} (same scalar, vector3, entity, ptr/u64/i64 types; empty {} returns raw hex). Pass {objectId} directly on each call for a pinned script VM object.',
    example: 'return await native.call("GET_MODEL_DIMENSIONS", [await me.model(), { name: "min", buf: 16 }, { name: "max", buf: 16 }], { read: { min: { xyz: [0, "vector3"] }, max: { xyz: [0, "vector3"] } } })' },
  { name: 'native.batch', sig: 'native.batch(calls, { read, unsafe } = {})', returns: 'results[] (or { results, buffers } when read is given)', tags: ['native', 'batch', 'buffer', 'named', 'pointer', 'ABI'],
    summary: 'Run up to 2,048 native calls in order with optional wait_ms steps, "$k" result references, and named batch-lifetime buffers. Create a buffer with {name:"out", buf:16} (or struct/cells) in an earlier step and pass {use:"out", offset:0} in later steps, including across waits; decode all named buffers on completion with top-level {read:{out:{field:[offset,type]}}}.',
    example: 'const m = await me.model(); return await native.batch([{ name: "GET_MODEL_DIMENSIONS", args: [m, { name: "lo", buf: 16 }, { name: "hi", buf: 16 }] }, { name: "GET_MODEL_DIMENSIONS", args: [m, { use: "lo", offset: 0 }, { use: "hi", offset: 0 }], wait_ms: 10 }], { read: { lo: { xyz: [0, "vector3"] }, hi: { xyz: [0, "vector3"] } } })' },
  { name: 'native.find', sig: 'native.find(query, limit: count | { limit } = 15)  |  native.info(nameOrId)', returns: '{ name, id, signature, params, calls?, examples?, structs?, unit?, audited?, trust, missing? }[]', tags: ['native', 'search', 'info', 'metadata', 'struct', 'units'],
    summary: 'Search natives by name or inspect one native in full. Includes mined metadata from the game\'s decompiled scripts: parameter names, units (rad, m, bool, ...), commonest values passed, real call-site examples, audited defaults, and known struct field layouts at byte offsets.',
    example: 'return [native.find("cam coord", 3).map(n => n.signature), native.info("PLAY_PED_AMBIENT_SPEECH_NATIVE")]' },
  { name: 'native.refusals', sig: 'native.refusals({ add = [], remove = [] } = {})', returns: '{ ids, natives, persisted }', tags: ['native', 'safety'],
    summary: 'Show or update the addon refusal list by native name or id. Persisted beside Auteur.journal and enforced on every pipe route (call, batch, each, until, jobs, native.callDirect). Built-in refusals require an explicit unsafe:true per call.',
    example: 'return await native.refusals()' },
];

export function install({ globals, req, sleep, GtaError }) {
  // What the game's own scripts put in the speech parameters (1,173 call sites; byte offsets): 0x10 the cue's hash,
  // 0x14 the voice (Hash("jason"), Hash("lucia"), or 0 for the ped's own), 0x18 a variant (1 in most calls), 0x1C a
  // hash that is 0xF85DD899 in 560 of 661 uses, 0x20 / 0x24 / 0x28 small numbers (1, 2 and 1 most often), 0x2C a
  // ped (whom it is said to). Checked in the game: with those values the native accepts a cue the voice has and
  // speech is playing a moment later; a cue the voice does not have is declined (it answers false). The type is a
  // class of the script VM, but the native takes a plain block of bytes laid out like it.
  const voiceOf = async ped => {
    const model = String((await ped.model().catch(() => '')) || '').toLowerCase();
    return /jason/.test(model) ? 'jason' : /lucia/.test(model) ? 'lucia' : 0;
  };
  async function speak(cue, { variant = 1, target, voice, style = 0xF85DD899 } = {}) {
    const hash = typeof cue === 'string' && /^0x[0-9a-f]+$/i.test(cue) ? Number(cue) :
      typeof cue === 'string' && cue.trim() ? joaat(cue) : cue;
    if (!Number.isInteger(hash) || hash <= 0 || hash > 0xffffffff) throw new GtaError('speak needs a cue name or nonzero uint32 hash');
    const v = voice === undefined ? await voiceOf(this) : voice;
    const params = { size: 0x60, struct: {
      0x10: ['hash', hash], 0x14: ['hash', v || 0], 0x18: ['i32', variant], 0x1C: ['hash', style], 0x20: ['i32', 1], 0x24: ['i32', 2], 0x28: ['i32', 1],
      0x2C: ['entity', target === undefined ? this : target],
    } };
    const [before, response] = await globals.native.batch([
      ['IS_ANY_SPEECH_PLAYING', this], ['PLAY_PED_AMBIENT_SPEECH_NATIVE', this, params],
    ]);
    const accepted = !!(response && response.value !== undefined ? response.value : response);
    // One wait inside the game for speech to start, not a poll from outside.
    const started = accepted && (await globals.until.any({ speaking: globals.cond.native(['IS_ANY_SPEECH_PLAYING', this], '==', true) }, { timeout: 700, soft: true })).fired === 'speaking';
    return { state: !accepted ? 'failed' : started && !before ? 'verified' : started ? 'partial' : 'dispatched', accepted, before: !!before, playing: started, cue: '0x' + hash.toString(16).toUpperCase().padStart(8, '0'), voice: v || 'the ped\'s own', variant,
      reason: !accepted ? 'The game declined this cue: this voice has no such line (or not this variant). Cues are hashes the game\'s scripts pass: scripts.callers("PLAY_PED_AMBIENT_SPEECH_NATIVE") shows them in context; 0x080AD4ED and 0x3780E306 are lines Jason has.' :
        !started ? 'The game accepted the cue; no speech was seen playing within 0.7 s.' : before ? 'Speech was already playing before, so this cannot tell the new line from the old.' : 'The game accepted the cue and the ped was speaking a moment later. Which line it is cannot be read back: listen with capture.sound().' };
  }

  async function pointer(name, index, { for: ms = 5000 } = {}) {
    const { hooks, native } = globals;
    const id = native.info(name).id;
    if (!Number.isInteger(index) || index < 0 || index >= 16) throw new GtaError('Hook argument cell index must be 0..15');
    const active = await hooks.list();
    const previous = active.hooks?.find(h => BigInt(h.nativeId) === BigInt(id) && h.log);
    if (previous && !previous.inspectObjects) throw new GtaError('This native is already watched without object inspection. Stop that watch first.');
    const since = (await hooks.read({ limit: 1 })).headSeq;
    const span = Math.min(30000, Math.max(100, ms));
    if (!previous) await hooks.watch(name, { inspectObjects: true, for: span + 5000 });
    try {
      await sleep(span);
      const events = (await hooks.read({ native: id, since, limit: 1000 })).calls || [];
      const hits = events.filter(c => c.args?.[index] && BigInt(c.args[index]) >= 0x100000000n && BigInt(c.args[index]) < 0x800000000000n);
      const object = hits.find(c => c.object?.argIndex === index)?.object;
      if (object) return { kind: 'managed', samples: hits.length, object, reason: 'The hook captured a type record at offset zero on entry.' };
      const raw = hits.filter(c => !c.object || c.object.argIndex > index);
      if (raw.length >= 3) return { kind: 'raw', samples: raw.length, provisional: true,
        reason: 'Repeated pointers without a recognized header. A missed hook read or an unfamiliar type record can look identical.' };
      return { kind: 'unknown', samples: hits.length, reason: 'Insufficient unobscured pointer samples. Trigger the game action during the watch.' };
    } finally { if (!previous) await hooks.stop(name); }
  }
  return { into: { Ped: { speak }, hooks: { pointer } } };
}

export const checks = [
  { name: 'a place can be the first argument of a native, with or without more after it, and a list is still the arguments', in: ['sim', 'game'], code: `
    const at = await me.pos(), one = await native.call("GET_NUMBER_OF_FIRES_IN_RANGE", at, 5), two = await native.call("GET_NUMBER_OF_FIRES_IN_RANGE", [at, 5]), three = await native.call("GET_INTERIOR_AT_COORDS", at), four = await native.call("GET_INTERIOR_AT_COORDS", [at]);
    const five = await native.call("GET_RATIO_OF_CLOSEST_POINT_ON_LINE", at, [at[0] - 3, at[1], at[2]], [at[0] + 3, at[1], at[2]], true), why = await native.call("GET_NUMBER_OF_FIRES_IN_RANGE", [at]).then(() => "", e => e.message);
    log(one, two, three, four, five, why.slice(-40));
    return one === two && three === four && [one, two, three, four].every(v => typeof v === "number") && typeof five === "number" && /got 1/.test(why)` },
  { name: 'typed ABI ledger name and id', in: ['sim'], changes: true, code: `
    const ped = await spawn.ped("cs_mandy");
    try {
      await ped.name("ABI reader");
      const [named] = await world.find({name:"ABI reader"});
      const result = await native.call("PLAY_PED_AMBIENT_SPEECH_NATIVE", ["@abi reader",
        {name:"line",size:128,struct:{16:["hash","0x65A7C535"],24:["i32",1],44:["entity",named.id]}}
      ], {read:{line:{target:[44,"entity"],cue:[16,"hash"]}}});
      return result.value && result.buffers.line.fields.target === ped.handle && result.buffers.line.fields.cue === 0x65A7C535;
    } finally { await ped.delete() }
  ` },
  { name: 'typed ABI empty hook sample', in: ['sim'], code: `
    const r = await hooks.pointer("PLAY_PED_AMBIENT_SPEECH_NATIVE", 2, {for:100});
    return r.kind === "unknown" && r.samples === 0;
  ` },
  { name: 'typed ABI validation and units', in: ['sim'], changes: true, code: `
    const fn = "PLAY_PED_AMBIENT_SPEECH_NATIVE";
    try { await native.call(fn, [me,{struct:{4:["u32",1]},size:5}]); return false }
    catch(e) { if (!e.message.includes(fn) || !e.message.includes("size")) throw e }
    try { await native.call(fn, [me,{struct:{0:["u64",-1]}}]); return false }
    catch(e) { if (!/out of range/.test(e.message)) throw e }
    try { await native.call(fn, [me,{struct:{"":["i32",1]}}]); return false }
    catch(e) { if (!/offset/.test(e.message)) throw e }
    const initial = await native.GET_ENTITY_HEADING(me);
    try {
      const w1 = await native.SET_ENTITY_HEADING(me, 180);
      const w2 = await native.call("ATTACH_ENTITY_TO_ENTITY", [me, me, 0, [0,0,0], {x:0,y:0,z:90}, false, false, false, false, 2]);
      return Boolean(w1.warnings?.[0]?.includes("radians") && w2.warnings?.[0]?.includes("radians"));
    } finally { await native.SET_ENTITY_HEADING(me,initial) }
  ` },
  { name: 'typed ABI mined metadata', in: ['sim'], code: `
    const cam = native.info("SET_CAM_COORD");
    const att = native.info("ATTACH_ENTITY_TO_ENTITY");
    const sp = native.info("PLAY_PED_AMBIENT_SPEECH_NATIVE");
    const found = native.find("SET_CAM_COORD", 3);
    const camP3 = cam.params[2];
    const attRot = att.params[4];
    const spStruct = sp.structs?.[sp.params[1]?.struct];
    return camP3?.type === "bool" && camP3?.common?.some(c => c.value === "TRUE") &&
      attRot?.unit === "rad" &&
      sp.structOffsets === "bytes" && !!spStruct?.fields?.["0x10"] && !!spStruct?.fields?.["0x18"] && spStruct?.fields?.["0x2C"]?.type === "entity" &&
      found.some(x => x.name === "SET_CAM_COORD" && x.examples?.length > 0);
  ` },
  { name: 'typed ABI speech bytes', in: ['sim'], code: `const r = await me.speak(0x65A7C535, {target:me}); return r.accepted && r.playing && r.state === 'verified'` },
  { name: 'typed ABI pointers', in: ['sim'], code: `
    const fn = "PLAY_AMBIENT_SPEECH_FROM_POSITION_NATIVE";
    const arg = {name:"input",struct:{
      0:["vector3",[1.5,-2,3]],12:["inline",{struct:{0:["u64",0xFEDCBA9876543210n]}}],
      20:["text","outer"],28:["ptr",{cells:[{str:"inner"},{buf:16,name:"out"}]}],
      36:["i64",-9007199254740993n],44:["float",1.25],48:["u32",4000000000]
    }};
    const {results,buffers} = await native.batch([
      {name:fn,args:[[-321,0,0],arg],read:{out:{before:[8,"i32"]}}},
      {name:fn,args:[[-322,0,0],{use:"out",offset:8}],wait_ms:5}
    ],{read:{out:{first:[0,"u64"],last:[8,"i32"]},input:{signed:[36,"i64"],f:[44,"float"],u:[48,"u32"],xyz:[0,"vector3"]}}});
    const p = buffers.input.fields;
    // Also verify reference example for native.call readback + old-style {buf} readback
    const m = await me.model();
    const dims = await native.call("GET_MODEL_DIMENSIONS", [m, {name:"min",buf:16}, {name:"max",buf:16}], {read:{min:{xyz:[0,"vector3"]},max:{xyz:[0,"vector3"]}}});
    return results[0].value && results[0].buffers.out.fields.before === 0 && results[1] &&
      buffers.out.hex.toLowerCase() === '1032547698badcfed6ffffff00000000' && buffers.out.fields.last === -42 &&
      BigInt(buffers.out.fields.first) === 0xFEDCBA9876543210n && p.signed === "-9007199254740993" &&
      p.f === 1.25 && p.u === 4000000000 && p.xyz.join() === '1.5,-2,3' &&
      Array.isArray(dims.buffers?.min?.fields?.xyz) && dims.bufs?.length === 2;
  ` },
  { name: 'typed ABI refusal by id', in: ['sim'], code: `
    const n = "GET_CLOCK_HOURS", id = native.info(n).id;
    if ((await native.refusals()).natives.includes(n)) return false;
    try {
      await native.refusals({add:[n]});
      try { await native.call(id,[],{ret:"int"}); return false } catch(e) { if (!/refused/.test(e.message)) throw e }
      const allowed = await native.call(id,[],{ret:"int",unsafe:true});
      return typeof allowed === "number";
    } finally { await native.refusals({remove:[n]}) }
  ` },
  // Checked in the game (build 1794606036): Jason has the cue 0x080AD4ED, and a cue no voice has is declined.
  { name: 'game: a line the voice has is spoken, one it lacks is declined', in: ['game'], changes: true, code: `
    await until.any({ quiet: cond.native(["IS_ANY_SPEECH_PLAYING", me], "==", false) }, { timeout: 6000, soft: true });
    const r = await me.speak(0x080AD4ED);
    await sleep(2500);
    const none = await me.speak(0x12345678);
    log(r, none); return r.accepted && r.playing && none.accepted === false && none.state === "failed" ? true : [r, none];
  ` },
];
