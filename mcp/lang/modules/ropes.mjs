// Ropes between things, people and places, and one vehicle behind another: by a rope, by the crane of a tow truck, by the
// coupling of a trailer.
//
// A rope is an entity of the game (_ROPE_CREATE) and the game simulates it: it sags, swings, pulls, lifts and can be cut.
// What the fields of its record mean was read from the scripts that make ropes and tried one by one on build 1794606036.
import { toWorld, toLocal } from './spatial.mjs';
import { trailerOf, PULLS } from '../../knowledge/trailers.mjs';

// How ropes can look: the game's own (its renderconfigs.zmt), as they were seen in the game.
const LOOKS = {
  rope: 0x01A63462, 'thin rope': 0x772C00AC, 'thick rope': 0x94819C76, cord: 0xAD1E2E8E, 'climbing rope': 0x7C480082, 'nylon rope': 0x35DB353D,
  'steel cable': 0x87D0C329, wire: 0x43AB24BA, 'electric cable': 0x0B4EBCE9, 'green rope': 0x25DDA17D, 'red rope': 0x3F657341, 'striped rope': 0xA89C1CE8,
  'velvet rope': 0xC10F98D2, hawser: 0x512993E3, 'fishing line': 0x6242E8AA,
};
const LOOK_WORDS = { hemp: 'rope', 'tow rope': 'rope', lasso: 'rope', twine: 'cord', string: 'cord', 'white rope': 'climbing rope', nylon: 'nylon rope', leash: 'nylon rope', strap: 'nylon rope', 'black rope': 'nylon rope', cable: 'steel cable', steel: 'steel cable', 'tow cable': 'steel cable', 'winch cable': 'steel cable', 'power cable': 'electric cable', 'electric wire': 'electric cable', hose: 'electric cable', 'ship rope': 'thick rope', 'mooring rope': 'thick rope', 'barrier rope': 'velvet rope', velvet: 'velvet rope' };

// Where on a person or an animal: the game's bone numbers, compared with the bones by name on both.
const ON_BODY = { 'right hand': 22798, 'left hand': 34606, neck: 14284, chest: 14413, waist: 56200, 'left foot': 45454, 'right foot': 33646 };
const BODY_WORDS = { hand: 'right hand', hands: 'right hand', throat: 'neck', collar: 'neck', body: 'chest', torso: 'chest', hips: 'waist', belt: 'waist', harness: 'waist', foot: 'right foot', feet: 'right foot', ankle: 'right foot', ankles: 'right foot', leg: 'right foot' };
const ON_CAR = ['front', 'rear', 'roof', 'belly'], CAR_WORDS = { back: 'rear', behind: 'rear', nose: 'front', bonnet: 'front', hood: 'front', bow: 'front', stern: 'rear', top: 'roof', bottom: 'belly', under: 'belly' };

// The slot of a vehicle's parts that holds its hitch.
const TOWING = '0x8D608FF1';
const HAND = { sig: 'end: a person or animal (their right hand), a vehicle (the end that faces the other), a thing, a place, [x, y, z], or { on, at } with at: "left hand", "neck", "waist", "right foot"... for a body, "front", "rear", "roof", "belly" for a vehicle, or [x, y, z] metres in its own frame' };
export const api = [
  { name: 'world.rope', sig: 'world.rope(from: place | object, to: place | object, { lengthM, look = "rope", thicknessM, pulls = true } = {})  |  world.ropes({ on: entity } = {})', in: ['game'], returns: 'Rope: { rope, look, lengthM, from, to, state, reason? }; world.ropes: [Rope]', required: ['state'], changes: 'a new rope, and what hangs on it',
    tags: ['rope', 'cable', 'tie', 'tie up', 'tie together', 'tether', 'leash', 'dog on a leash', 'hang', 'hang from', 'dangle', 'suspend', 'swing', 'string between', 'tug of war', 'moor the boat', 'fishing line', 'steel cable', 'velvet rope', 'barrier', 'clothesline', 'power line', 'lasso', 'water ski'],
    summary: 'A rope of the game\'s own between two ends: it sags, swings, pulls and carries. Each ' + HAND.sig + '. lengthM: how long (without it just long enough). look: ' + Object.keys(LOOKS).join(', ') + '. pulls: false is a rope that only shows. Something light hangs from [x, y, z] in the air; a frozen thing does not move. Then rope.setLength, rope.cut, rope.letGo, rope.delete. world.ropes lists those that are there. Towing a vehicle: vehicle.tow.',
    example: 'const [x, y, z] = await me.pos(); const bike = await spawn.vehicle("bmx", { at: [x + 4, y, z + 1], inside: false }); return await world.rope([x + 4, y, z + 4], bike, { lengthM: 2 })' },
  { name: 'Rope.setLength', sig: 'rope.setLength(metres, { seconds } = {})', in: ['game'], returns: '{ lengthM, spanM, state, reason? }', required: ['state'], changes: 'the rope, and what hangs on it',
    tags: ['winch', 'winch up', 'reel in', 'hoist', 'pull up', 'lower down', 'let down', 'shorten the rope', 'lengthen', 'longer rope', 'lift with the rope', 'haul'],
    summary: 'Make a rope longer or shorter, at once or over { seconds }, like a winch: what hangs on it goes up or down, what stands at its end is pulled along. spanM is how far apart the ends are afterwards. The state is verified when that shows it (a taut rope); a slack one shows nothing.',
    example: 'const [x, y, z] = await me.pos(); const bike = await spawn.vehicle("bmx", { at: [x + 4, y, z + 1], inside: false }); const r = await world.rope([x + 4, y, z + 5], bike, { lengthM: 3 }); return await r.setLength(1, { seconds: 4 })' },
  { name: 'Rope.cut', sig: 'rope.cut({ atM: metres } = {})', in: ['game'], returns: '{ cut, pieces: [Rope, Rope], state, reason? }', required: ['state'], changes: 'the rope',
    tags: ['cut the rope', 'snap', 'break the rope', 'sever', 'slice through', 'drop what hangs', 'cut loose', 'cut free'],
    summary: 'Cut a rope through, in the middle or atM metres from its first end: what hung on it falls, and both pieces stay on their own ends.',
    example: 'const [x, y, z] = await me.pos(); const bike = await spawn.vehicle("bmx", { at: [x + 4, y, z + 1], inside: false }); const r = await world.rope([x + 4, y, z + 4], bike); await sleep(1000); return await r.cut()' },
  { name: 'Rope.letGo', sig: 'rope.letGo(end: name | entity = "to")  |  rope.read()  |  rope.delete()', in: ['game'], returns: 'letGo: { letGo, state, reason? }; read: { exists, broken, look, lengthM, from, to, spanM, taut }', changes: 'one end of the rope',
    tags: ['untie', 'release', 'let go of the rope', 'loosen', 'unhook', 'is the rope still there', 'take the rope away'],
    summary: 'Untie one end: "from", "to", or whoever is on it (an entity). The rope stays on the other. rope.read() tells how it is now; rope.delete() takes it away altogether.',
    example: 'const [x, y, z] = await me.pos(); const bike = await spawn.vehicle("bmx", { at: [x + 4, y, z + 1], inside: false }); const r = await world.rope([x + 4, y, z + 4], bike); await r.letGo(bike); return await r.read()' },
  { name: 'Vehicle.tow', sig: 'vehicle.tow(what, { by: name, lengthM, lift = 0.3 } = {})  |  vehicle.tow()  |  vehicle.tow(null)', in: ['game'], returns: '{ towing: Entity | null, by: "rope" | "hook" | "trailer hitch", rope?, moved?, towedBy?, state, reason? }', required: ['state'], changes: 'both vehicles',
    tags: ['tow', 'tow truck', 'towing', 'tow away', 'pull a car', 'trailer', 'hitch', 'hook up the trailer', 'attach the trailer', 'detach the trailer', 'unhitch', 'semi truck', 'boat trailer', 'caravan', 'hook the car', 'drag behind', 'pull along', 'breakdown', 'winch', 'sling load', 'lift a car', 'airlift', 'carry under the helicopter', 'helicopter hook', 'cargobob'],
    summary: 'Hang a vehicle or a thing behind this one, as fits: a trailer on the coupling, anything on the hook of a tow truck (spawn.vehicle("tow truck")), else on a rope of lengthM metres (5). by: "rope", "hook" or "hitch" says how. If it stands elsewhere it is put behind first (moved: true). Any helicopter lifts any vehicle on a hook under its belly: it has to be in the air over it, so first await pilot.fly(heli, { to: car, heightM: 14, wait: true }); then it goes along with pilot.fly, rope.setLength winches it up and down, and heli.tow(null) lets go (lower it first, or it falls). vehicle.tow() says what it pulls or what pulls it; vehicle.tow(null) lets go.',
    example: 'const truck = await spawn.vehicle("tow truck", { inside: false }); const car = await spawn.vehicle("emperor", { inside: false }); return await truck.tow(car)' },
];

export function install(ctx) {
  const { op, calls, call1, handleOf, GtaError, globals, me, sleep, round, point, entity, files, Entity, Ped, Vehicle } = ctx;
  const plain = s => String(s).toLowerCase().trim();
  const hex = n => '0x' + (n >>> 0).toString(16).toUpperCase().padStart(8, '0');
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const frozen = async e => !!await call1('_IS_ENTITY_FROZEN', e).catch(() => false);
  const kindOf = async e => (e instanceof Vehicle ? 'vehicle' : e instanceof Ped ? 'ped' : 'thing');
  const lookOf = look => {
    if (typeof look === 'number' || /^0x[0-9a-f]{1,8}$/i.test(String(look))) return { name: hex(Number(look)), id: Number(look) };
    const s = plain(look), name = LOOKS[s] !== undefined ? s : LOOK_WORDS[s];
    if (!name) throw new GtaError(`world.rope: look "${look}": ${Object.keys(LOOKS).join(', ')}.${/chain/.test(s) ? ' The game has no chain; "steel cable" comes closest.' : ''}`);
    return { name, id: LOOKS[name] };
  };

  // ---- the two ends ----
  // What was asked for: { on: Entity, at? } or { place: [x, y, z] }.
  const wanted = async (e, which) => {
    if (e === undefined || e === null) throw new GtaError(`world.rope(from, to): ${which} is missing. ${HAND.sig}.`);
    if (e instanceof Entity) return { on: e };
    if (typeof e === 'object' && !Array.isArray(e) && e.on !== undefined) {
      const on = e.on instanceof Entity ? e.on : await entity(e.on), stray = Object.keys(e).filter(k => !['on', 'at'].includes(k));
      if (stray.length) throw new GtaError(`world.rope: ${which} has no ${stray.join(', ')}. ${HAND.sig}.`);
      return { on, at: e.at };
    }
    return { place: await point(e) };
  };
  // Where it is tied on: a bone of a body, or a point of the thing's own frame. toward: where the other end is, for a side.
  const tie = async (end, toward) => {
    if (end.place) return { at: end.place, world: end.place };
    const { on, at } = end, kind = await kindOf(on);
    if (kind === 'ped') {
      if (Array.isArray(at)) throw new GtaError('world.rope: on a body, at is a word: ' + Object.keys(ON_BODY).join(', ') + '.');
      const s = at === undefined ? 'right hand' : plain(at), name = typeof at === 'number' ? at : ON_BODY[s] !== undefined ? s : BODY_WORDS[s];
      if (name === undefined) throw new GtaError(`world.rope: at "${at}" on a body: ${Object.keys(ON_BODY).join(', ')}.`);
      const bone = typeof at === 'number' ? at : ON_BODY[name];
      return { on, bone, at: [0, 0, 0], name, world: await call1('GET_PED_BONE_COORDS', on, bone, [0, 0, 0]) };
    }
    const b = await globals.spatial.box(on), { min, max } = b, l = toLocal(b.frame, toward), done = (p, name) => ({ on, at: p, ...(name ? { name } : {}), world: toWorld(b.frame, p) });
    if (Array.isArray(at)) return done(at.map(Number), 'its own point');
    const above = l[2] - max[2], below = min[2] - l[2], aside = Math.hypot(Math.max(min[0] - l[0], 0, l[0] - max[0]), Math.max(min[1] - l[1], 0, l[1] - max[1]));
    if (kind === 'vehicle') {
      const s = at === undefined ? (above > 0.8 && above > aside ? 'roof' : below > 0.8 && below > aside ? 'belly' : l[1] >= (min[1] + max[1]) / 2 ? 'front' : 'rear') : plain(at), name = ON_CAR.includes(s) ? s : CAR_WORDS[s];
      if (!name) throw new GtaError(`world.rope: at "${at}" on a vehicle: ${ON_CAR.join(', ')}, or [x, y, z] in its own frame.`);
      const bar = min[2] + Math.min(0.55, (max[2] - min[2]) / 2);  // the height of a tow bar
      return done(name === 'front' ? [0, max[1] - 0.08, bar] : name === 'rear' ? [0, min[1] + 0.08, bar] : [0, name === 'roof' ? Math.min(0, max[1]) : 0, name === 'roof' ? max[2] : min[2] + 0.15], name);
    }
    if (at !== undefined) throw new GtaError('world.rope: on a thing, at is [x, y, z] in its own frame.');
    // A pole is tied round its middle line at the height of the other end; anything else at the nearest point of its box.
    const size = [0, 1, 2].map(i => max[i] - min[i]), clamp = i => Math.min(max[i], Math.max(min[i], l[i]));
    if (size[2] > 2.2 && size[2] > 3 * Math.min(size[0], size[1])) return done([0, 0, Math.min(max[2] - 0.1, Math.max(min[2] + 0.3, l[2]))]);
    if (above > aside) return done([(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, max[2]], 'top');
    return done([clamp(0), clamp(1), clamp(2)]);
  };
  const about = async end => (end.place ? end.place : end.on === me ? await me.pos() : await end.on.pos());

  // ---- the rope itself ----
  const END = (i, t) => ({ size: 224, struct: {
    0x00: ['u32', 1], 0x10: ['u32', 1], 0x1C: ['i32', 2], 0x20: ['i32', i], ...(t.on ? { 0x80: ['entity', t.on], 0x90: ['i32', t.bone ?? 0] } : {}),
    0xA0: ['u32', 1], 0xB0: ['vector3', t.at], 0xD0: ['u32', (t.on ? 1 : 0) | (t.bone ? 0x100 : 0)] } });
  const create = async (a, b, { lengthM, look, thicknessM, pulls }) => {
    const r = await call1('_ROPE_CREATE', { size: 240, struct: {
      0x00: ['u32', 1], 0x04: ['hash', hex(look.id)], 0x08: ['ptr', { list: [END(0, a), END(1, b)] }], 0x10: ['u32', 1], 0x14: ['float', lengthM],
      ...(thicknessM ? { 0xA0: ['u32', 1], 0xA4: ['float', thicknessM] } : {}), 0xC4: ['u32', 1],
      // 0xD4 and 0xE0 as every script sets them (without 0xE0 a rope falls from its place); 0xD6: it pulls, without it is only drawn
      0xD4: ['u32', pulls ? 0x01010101 : 0x0101], 0xE0: ['u32', 0x0101] } });
    const got = r?.value ?? r, handle = got?.handle ?? got;
    if (!handle || /^0x0+(:0x0+)?$/.test(String(handle))) throw new GtaError('world.rope: the game made no rope.');
    return String(handle);
  };
  const attached = async (rope, e) => !!await call1('_ROPE_IS_ATTACHED_TO_ENTITY', rope, e);
  // Kept with the rope in the ledger, so a later script knows what it is.
  const tagsOf = r => ['rope', `rope.m=${round(r.lengthM, 2)}`, `rope.look=${r.look}`, ...['from', 'to'].map(k => `rope.${k}=${r[k] instanceof Entity ? r[k].handle : r[k].map(v => round(v, 1)).join(',')}`), ...(r.tow ? ['rope.tow'] : []), ...['load', 'hook'].filter(k => r[k]).map(k => `rope.${k}=${r[k].handle}`)];

  class Rope extends Entity {
    constructor(handle, info = {}) { super(handle); this.label = `${info.look ?? 'rope'}`; Object.assign(this, info); }
    toJSON() { return { rope: this.handle, look: this.look, lengthM: this.lengthM, from: this.from, to: this.load ?? this.to, ...(this.state ? { state: this.state } : {}), ...(this.reason ? { reason: this.reason } : {}), ...(this.warnings?.length ? { warnings: this.warnings } : {}) }; }
    async ends() {
      const at = async (k) => { const e = this[k]; if (!(e instanceof Entity)) return e ?? null; const t = this.ties?.[k]; if (!await e.exists()) return null; if (t?.bone) return await call1('GET_PED_BONE_COORDS', e, t.bone, [0, 0, 0]); return t ? await call1('GET_OFFSET_FROM_ENTITY_IN_WORLD_COORDS', e, t.at) : await e.pos(); };
      return await Promise.all([at('from'), at('to')]);
    }
    async read() {
      const exists = await this.exists();
      if (!exists) return { exists, broken: null, look: this.look, lengthM: this.lengthM, from: this.from, to: this.to };
      const [broken, ...on] = await Promise.all([call1('_ROPE_IS_BROKEN', this), ...['from', 'to'].map(async k => (this[k] instanceof Entity ? await attached(this, this[k]).catch(() => false) : !(this.free || []).includes(k)))]), [a, b] = await this.ends(), spanM = a && b ? round(dist(a, b), 2) : null;
      return { exists, broken: !!broken, look: this.look, lengthM: this.lengthM, from: on[0] ? this.from : null, to: on[1] ? this.load ?? this.to : null, ...(on[0] && on[1] && !broken ? { spanM, taut: spanM !== null && this.lengthM !== undefined ? spanM > this.lengthM * 0.96 : null } : { spanM: null, taut: false }) };
    }
    async setLength(metres, { seconds } = {}) {
      if (!(metres >= 0.2 && metres <= 200)) throw new GtaError('rope.setLength(metres): 0.2 to 200.');
      if (seconds !== undefined && !(seconds > 0 && seconds <= 600)) throw new GtaError('rope.setLength: seconds is more than 0, at most 600.');
      const was = this.lengthM ?? metres, before = (await this.read()).spanM, speed = seconds ? Math.max(0.02, Math.abs(metres - was) / seconds) : 0;
      // The game's own winch: a length measured from the first end (unit 2: metres), taken at once (1) or at a speed (2).
      await call1('_ROPE_SET_LENGTH', this, { size: 40, struct: { 0x00: ['float', metres], 0x04: ['u32', 1], 0x10: ['u32', 2], 0x14: ['u32', 0], ...(speed ? { 0x1C: ['float', speed] } : {}), 0x20: ['u32', speed ? 2 : 1] } }, 0);
      this.lengthM = metres; await op('entity.tag', { entity: this.handle, remove: [`rope.m=${round(was, 2)}`], add: [`rope.m=${round(metres, 2)}`] }).catch(() => {});
      await sleep(Math.min(30000, (seconds ?? 0) * 1000 + 700));
      let spanM = null; for (let i = 0; i < 12; i++) { spanM = (await this.read()).spanM; if (spanM === null || spanM <= metres * 1.08 + 0.1) break; await sleep(250); }
      const pulled = spanM !== null && before !== null && spanM <= metres * 1.08 + 0.1 && (metres < before ? before - spanM > 0.05 : spanM > before + 0.05);
      return { lengthM: metres, spanM, state: pulled ? 'verified' : spanM !== null && spanM > metres * 1.08 + 0.1 ? 'partial' : 'dispatched', ...(pulled ? {} : { reason: spanM !== null && spanM > metres * 1.08 + 0.1 ? 'the ends are still further apart: what hangs on it does not come along (held, stuck or too heavy)' : 'the rope is slack, so its length does not show' }) };
    }
    async cut({ atM } = {}) {
      const len = this.lengthM ?? 2;
      if (atM !== undefined && !(atM > 0 && atM < len)) throw new GtaError(`rope.cut({ atM }): between 0 and ${round(len, 2)} metres.`);
      const m = atM ?? len / 2, r = await call1('_ROPE_BREAK', this, { size: 24, struct: { 0x00: ['float', m], 0x04: ['u32', 1], 0x10: ['u32', 2], 0x14: ['u32', 0] } });
      const got = r?.value ?? r, second = got?.handle ?? got;
      await sleep(250);
      const broken = !!await call1('_ROPE_IS_BROKEN', this);
      if (broken) await unhook(this);
      const rest = second && !/^0x0+(:0x0+)?$/.test(String(second)) ? new Rope(String(second), { look: this.look, lengthM: round(len - m, 2), from: null, to: this.to, ties: this.ties }) : null;
      if (broken) { this.lengthM = round(m, 2); this.to = null; }
      this.pieces = rest ? [this, rest] : [this];
      if (rest) await op('entity.track', { entity: rest.handle, owner: 'auteur', tags: ['rope', 'rope.piece', `rope.look=${this.look}`] }).catch(() => {});
      return { cut: broken, pieces: this.pieces, state: broken && rest ? 'verified' : broken ? 'partial' : 'failed', ...(broken ? {} : { reason: 'the game did not break it' }) };
    }
    async letGo(end = 'to') {
      let k = end;
      if (end instanceof Entity) { const h = await handleOf(end); k = ['from', 'to'].find(w => this[w] instanceof Entity && this[w].handle === h); if (!k) throw new GtaError('rope.letGo: that is on neither end of this rope.'); }
      if (!['from', 'to'].includes(k)) throw new GtaError('rope.letGo(end): "from", "to", or the entity on it.');
      if (k === 'to' && this.load) { const e = this.load, off = await unhook(this, true); return { letGo: e, state: off ? 'verified' : 'failed', ...(off ? {} : { reason: 'the game still has it on the hook' }) }; }
      const e = this[k];
      if (e instanceof Entity) await call1('_ROPE_RELEASE_ENTITY', this, e); else await call1('_ROPE_RELEASE_FROM_END', this, k === 'from' ? 0 : 1);
      this.free = [...(this.free || []), k];
      await sleep(150);
      const on = e instanceof Entity ? await attached(this, e) : null;
      return { letGo: e, state: on === false ? 'verified' : on === null ? 'dispatched' : 'failed', ...(on ? { reason: 'the game still has it tied there' } : {}) };
    }
    async delete() { await unhook(this); return await super.delete(); }
  }
  // What hangs on a rope's hook comes off it; the hook goes too, unless it stays on the rope.
  const unhook = async (r, keep = false) => {
    const { load, hook } = r;
    if (load && await load.exists()) { await call1('DETACH_ENTITY', load, true, true); await calls([{ name: 'ACTIVATE_PHYSICS', args: [load] }]).catch(() => {}); await sleep(60); }
    const off = !load || !await load.exists() || !hook || !await hook.exists() || !await call1('IS_ENTITY_ATTACHED_TO_ENTITY', load, hook);
    if (off) { await op('entity.tag', { entity: r.handle, remove: [`rope.load=${load?.handle}`], add: [] }).catch(() => {}); r.load = null; }
    if (hook && !keep) { await hook.delete().catch(() => {}); r.hook = null; }
    return off;
  };

  const rope = async (from, to, { lengthM, look = 'rope', thicknessM, pulls = true, tow } = {}) => {
    const how = lookOf(look), [f, t] = [await wanted(from, 'from'), await wanted(to, 'to')];
    if (f.on && t.on && await handleOf(f.on) === await handleOf(t.on)) throw new GtaError('world.rope: both ends are on the same thing.');
    if (lengthM !== undefined && !(lengthM >= 0.2 && lengthM <= 200)) throw new GtaError('world.rope({ lengthM }): 0.2 to 200 metres.');
    if (thicknessM !== undefined && !(thicknessM >= 0.001 && thicknessM <= 1)) throw new GtaError('world.rope({ thicknessM }): 0.001 to 1 metre (a tow rope is about 0.03).');
    const a = await tie(f, await about(t)), b = await tie(t, a.world), span = dist(a.world, b.world);
    if (span > 200) throw new GtaError(`world.rope: the ends are ${Math.round(span)} m apart; a rope is at most 200 m.`);
    const len = lengthM ?? round(Math.max(0.3, span * 1.03 + 0.05), 2), warnings = [];
    if (lengthM !== undefined && span > lengthM + 0.3 && pulls) warnings.push(`the ends are ${round(span, 1)} m apart and the rope is ${lengthM} m: it pulls them together`);
    // What lies asleep does not notice a rope: wake what can move, and say what is held.
    for (const e of [f.on, t.on]) if (e) { if (await frozen(e)) warnings.push(`${e.label || 'one end'} is held (frozen): the rope does not move it; entity.freeze(false) lets it go`); else if (await kindOf(e) !== 'ped') await calls([{ name: 'ACTIVATE_PHYSICS', args: [e] }]).catch(() => {}); }
    const keep = async e => (e === me || e.handle === 'player' ? new Ped(await handleOf(me)) : e), F = f.on ? await keep(f.on) : f.place, T = t.on ? await keep(t.on) : t.place;
    const r = new Rope(await create({ ...a, on: a.on && F }, { ...b, on: b.on && T }, { lengthM: len, look: how, thicknessM, pulls }), { look: how.name, lengthM: len, from: F, to: T });
    Object.defineProperty(r, 'ties', { value: { from: { bone: a.bone, at: a.at }, to: { bone: b.bone, at: b.at } }, enumerable: false, writable: true });
    if (tow) r.tow = true;
    await op('entity.track', { entity: r.handle, owner: 'auteur', tags: tagsOf(r) }).catch(() => {});
    let on = [];
    for (let i = 0; i < 10; i++) { await sleep(60); on = await Promise.all([F, T].filter(e => e instanceof Entity).map(e => attached(r, e))); if (await r.exists() && on.every(Boolean)) break; }
    r.state = await r.exists() && on.every(Boolean) ? 'verified' : 'partial';
    if (r.state !== 'verified') r.reason = 'the game has the rope, and one end is not tied on';
    if (warnings.length) r.warnings = warnings;
    return r;
  };
  const ropes = async ({ on } = {}) => {
    const v = await op('entity.find', { tag: 'rope', owner: 'any', kind: 'any', limit: 256 }), out = [];
    const want = on === undefined ? null : on instanceof Entity ? on : await entity(on);
    for (const e of v.entities) {
      const get = k => e.tags.find(t => t.startsWith(`rope.${k}=`))?.slice(6 + k.length), end = k => { const s = get(k); return s === undefined ? null : s.includes(':') ? entity(s).then(x => x, () => null) : s.split(',').map(Number); };
      const r = new Rope(e.handle, { look: get('look') ?? 'rope', lengthM: get('m') === undefined ? undefined : Number(get('m')), from: await end('from'), to: await end('to') });
      if (e.tags.includes('rope.tow')) r.tow = true;
      for (const k of ['load', 'hook']) if (get(k)) r[k] = await end(k);
      if (!want || await attached(r, want).catch(() => false)) out.push(r);
    }
    return out;
  };

  // ---- one behind the other ----
  // The model's own name: the files give "Boat Trailer (trailerboats3)".
  const nameOf = async e => { const n = files.modelName(await e.model().catch(() => null)) || e.label || ''; return n.match(/\(([^()]+)\)$/)?.[1] ?? n; };
  const isTrailer = async e => e instanceof Vehicle && !!trailerOf(await nameOf(e));
  const isHeli = async e => (await e.type().catch(() => '')) === 'helicopter' || /heli/.test(String(await e.type().catch(() => '')));
  const hitched = async car => { const r = await call1('GET_VEHICLE_TRAILER_VEHICLE', car, { buf: 16 }), c = r?.bufs?.[0]?.cells; return await call1('IS_VEHICLE_ATTACHED_TO_TRAILER', car) && c && c[0] !== '0x0' ? new Vehicle(`${c[0]}:${c[1]}`) : null; };
  const hooked = async car => { if (!await call1('_VEHICLE_IS_TOW_TRUCK', car)) return null; const e = await call1('GET_ENTITY_ATTACHED_TO_TOW_TRUCK', car), h = e?.handle ?? e; return h && !/^0x0+(:0x0+)?$/.test(String(h)) ? await entity(String(h)).then(x => x, () => null) : null; };
  const roped = async car => (await ropes({ on: car })).filter(r => r.tow && r.from instanceof Entity && r.from.handle === car.handle);
  const towing = async car => {
    const t = await hitched(car); if (t) return { towing: t, by: 'trailer hitch' };
    const h = await hooked(car); if (h) return { towing: h, by: 'hook' };
    const [r] = await roped(car); if (r) return { towing: r.load ?? r.to, by: r.hook ? 'hook' : 'rope', rope: r };
    return null;
  };
  const letGo = async car => {
    const was = await towing(car);
    if (!was) return { towing: null, state: 'verified', was: null };
    if (was.by === 'hook' && !was.rope) await call1('DETACH_VEHICLE_FROM_TOW_TRUCK', car, was.towing);
    if (was.by === 'trailer hitch') await call1('DETACH_VEHICLE_FROM_TRAILER', car);
    for (const r of await roped(car)) await r.delete();
    let left = was; for (let i = 0; i < 10 && left; i++) { await sleep(100); left = await towing(car); }
    return { towing: null, was: was.towing, by: was.by, state: left ? 'failed' : 'verified', ...(left ? { reason: 'the game still has it behind' } : {}) };
  };
  // Straight behind the one that pulls, gapM between the two.
  const behind = async (car, what, gapM) => {
    const [a, b] = await Promise.all([globals.spatial.box(car), globals.spatial.box(what)]);
    const p = toWorld(a.frame, [0, a.min[1] - gapM - b.max[1], 0]), h = await car.heading();
    const g = await globals.world.ground([p[0], p[1], a.frame.pos[2] + 1.5]).catch(() => null), z = g && Math.abs(g.z - a.frame.pos[2]) < 5 ? g.z - b.min[2] + 0.05 : p[2];
    await what.setPos([p[0], p[1], z], { heading: h, exact: true });
    await call1('SET_VEHICLE_ON_GROUND_PROPERLY', what, true, false, false).catch(() => {});
    await sleep(150);
  };
  const gap = async (car, what) => {
    const [a, b] = await Promise.all([globals.spatial.box(car), globals.spatial.box(what)]), rear = toWorld(a.frame, [0, a.min[1], a.min[2] + 0.5]), front = toWorld(b.frame, [0, b.max[1], b.min[2] + 0.5]);
    return { m: dist(rear, front), behind: toLocal(a.frame, front)[1] < a.min[1] + 0.2, inLine: Math.abs(toLocal(a.frame, front)[0]) < 1.2 && a.frame.forward[0] * b.frame.forward[0] + a.frame.forward[1] * b.frame.forward[1] > 0.9 };
  };
  // Under a helicopter. Roped straight on, a load turns over and over in the air; on a hook of its own, with the weight and
  // the drag that were tried for it, it hangs within some 35 degrees and swings out.
  const hang = async (heli, load, asked) => {
    const [h, b] = await Promise.all([globals.spatial.box(heli), globals.spatial.box(load)]), belly = toWorld(h.frame, [0, 0, h.min[2]]), top = toWorld(b.frame, [0, 0, b.max[2]]), tall = b.max[2] - b.min[2], out = { towing: null, by: 'hook' };
    const g = await globals.world.ground([belly[0], belly[1], belly[2] - 0.3]).catch(() => null), room = g ? belly[2] - g.z : 100, gapM = belly[2] - top[2], under = Math.hypot(belly[0] - top[0], belly[1] - top[1]) < 12 && gapM > 0.8 && gapM < 60;
    if (room < tall + 1.6) return { ...out, state: 'failed', reason: `the helicopter is only ${round(Math.max(0, room), 1)} m up. In the air over it, it takes the load: await pilot.fly(heli, { to: load, heightM: ${Math.ceil(tall + 9)}, wait: true })` };
    // The hook comes down on to the load where that stands; one from elsewhere is brought under the helicopter, as far down as
    // there is room for.
    const put = !under || asked !== undefined && asked < dist(belly, top) - 0.5, len = put ? Math.min(asked ?? 6, Math.max(0.8, room - tall - 0.5)) : 0;
    const at = put ? [belly[0], belly[1], belly[2] - len] : [top[0], top[1], top[2] + 0.2], heading = await load.heading();
    const hook = await globals.spawn.model('prop_am_code_tow_hook_01a', { at, heading });
    await hook.setPos(at, { heading, exact: true });
    await call1('SET_OBJECT_PHYSICS_PARAMS', hook, 300, 1, [0, 0.2, 0], [50, 50, 50], -1, -1, -1);
    const r = await rope({ on: heli, at: 'belly' }, { on: hook, at: [0, 0, 0.1] }, { lengthM: round(put ? len : Math.max(0.5, dist(belly, at) + 0.05), 2), look: 'steel cable', tow: true });
    await load.attachTo(hook, { offset: [0, 0, -b.max[2] - 0.2] });
    await hook.freeze(false);
    Object.assign(r, { load, hook });
    await op('entity.tag', { entity: r.handle, remove: [], add: [`rope.load=${load.handle}`, `rope.hook=${hook.handle}`] });
    const on = await call1('IS_ENTITY_ATTACHED_TO_ENTITY', load, hook), ok = !!on && r.state === 'verified';
    if (put) ctx.also?.('vehicle.tow', 'the load stood elsewhere and was brought to the hook');
    return { ...out, towing: on ? load : null, rope: r, ...(put ? { moved: true } : {}), state: ok ? 'verified' : 'failed', ...(ok ? {} : { reason: r.reason ?? 'the hook did not take it' }) };
  };
  const tow = async (car, what, { by, lengthM: asked, lift = 0.3 } = {}) => {
    const lengthM = asked ?? 5;
    if (what === undefined) { const t = await towing(car), r = await call1('_GET_VEHICLE_TOWING_VEHICLE', car, { buf: 16 }), c = r?.bufs?.[0]?.cells; return { towing: null, by: null, ...t, ...((r?.value ?? r) && c && c[0] !== '0x0' ? { towedBy: new Vehicle(`${c[0]}:${c[1]}`) } : {}), state: 'verified' }; }
    if (what === null) return await letGo(car);
    const other = what instanceof Entity ? what : await entity(what);
    if (other instanceof Ped) throw new GtaError('vehicle.tow: a person is not towed; world.rope(vehicle, ped) ties them to it.');
    if (await handleOf(other) === await handleOf(car)) throw new GtaError('vehicle.tow: that is the same vehicle.');
    if (!(lengthM >= 0.5 && lengthM <= 60)) throw new GtaError('vehicle.tow({ lengthM }): 0.5 to 60 metres of rope.');
    if (!(lift >= 0 && lift <= 1)) throw new GtaError('vehicle.tow({ lift }): 0 (the crane down) to 1 (up).');
    const want = by === undefined ? null : { rope: 'rope', cable: 'rope', hook: 'hook', crane: 'hook', hitch: 'trailer hitch', 'trailer hitch': 'trailer hitch', trailer: 'trailer hitch' }[plain(by)];
    if (by !== undefined && !want) throw new GtaError(`vehicle.tow({ by }): "${by}": rope, hook or hitch.`);
    const heli = await isHeli(car), crane = !!await call1('_VEHICLE_IS_TOW_TRUCK', car), how = want ?? (heli ? 'hook' : await isTrailer(other) ? 'trailer hitch' : crane ? 'hook' : 'rope');
    if (how === 'hook' && !crane && !heli) return { towing: null, by: how, state: 'unsupported', reason: 'this vehicle has no crane: spawn.vehicle("tow truck") has one, and any vehicle can pull with { by: "rope" }' };
    if (await towing(car)) await letGo(car);
    if (await frozen(other)) await other.freeze(false);
    if (other instanceof Vehicle) await calls([{ name: 'SET_VEHICLE_HANDBRAKE', args: [other, false] }, { name: 'SET_VEHICLE_DISABLE_TOWING', args: [other, false] }]).catch(() => {});
    if (heli && how === 'hook') return await hang(car, other, asked);
    const g = await gap(car, other), out = { towing: null, by: how };
    if (how === 'rope') {
      if (!(g.behind && g.m <= Math.max(lengthM, 12))) { await behind(car, other, lengthM * 0.9); out.moved = true; }
      const r = await rope({ on: car, at: heli ? 'belly' : 'rear' }, { on: other, at: other instanceof Vehicle && !heli ? 'front' : undefined }, { lengthM: Math.max(lengthM, out.moved ? 0 : g.m * 1.02), look: 'rope', tow: true });
      return { ...out, towing: other, rope: r, state: r.state, ...(r.reason ? { reason: r.reason } : {}) };
    }
    if (how === 'hook') {
      if (!(g.behind && g.m < 3.5 && g.inLine)) { await behind(car, other, 1.2); out.moved = true; }
      await calls([{ name: 'SET_VEHICLE_DISABLE_TOWING', args: [car, false] }, { name: '_ATTACH_ENTITY_TO_TOW_TRUCK', args: [car, other, true, 0, 0] }]);
      let on = null; for (let i = 0; i < 12 && !on; i++) { await sleep(150); on = await hooked(car); }
      if (on) { await call1('SET_VEHICLE_TOW_TRUCK_ARM_POSITION', car, lift); await sleep(900); }
      const ok = !!on && on.handle === other.handle;
      return { ...out, towing: ok ? other : null, lift, state: ok ? 'verified' : 'failed', ...(ok ? {} : { reason: 'the hook did not take it (nothing it can be lifted by?); { by: "rope" } pulls anything' }) };
    }
    // The game couples a trailer only to what has the right hitch. On pickups, SUVs and cars that is a part, which most are
    // spawned without: it is fitted when the kit has one.
    const kind = trailerOf(await nameOf(other)), slot = async () => (await car.customs().catch(() => null))?.slots?.find(q => q.slot === TOWING);
    await behind(car, other, 0.3); out.moved = true;
    const couple = async ms => { let on = null; for (const t0 = Date.now(); !on && Date.now() - t0 < ms;) { await call1('ATTACH_VEHICLE_TO_TRAILER', car, other, 0); for (let i = 0; i < 4 && !on; i++) { await sleep(60); on = await hitched(car); } } return on; };
    let on = await couple(300);
    if (!on && kind && ['hitch', 'bed'].includes(kind.pull)) {
      const s = await slot(), part = s?.parts?.find(p => (kind.pull === 'bed' ? /pickupbed/i : /ball tow hitch|^tow hitch|towbar/i).test(p.name || ''));
      if (part) {
        const f = await car.fit(part.item, { slot: TOWING }).catch(e => ({ state: 'failed', reason: e.message }));
        if (f.state === 'verified') { out.fitted = part.name; await sleep(250); on = await couple(2500); }
      }
    }
    if (!on) on = await couple(900);  // a trailer let go a moment ago is taken again after a while
    const ok = !!on && on.handle === other.handle;
    if (ok) await call1('SET_TRAILER_LEGS_RAISED', other).catch(() => {});
    return { ...out, towing: ok ? other : null, state: ok ? 'verified' : 'failed', ...(ok ? {} : { reason: `this vehicle has no hitch for that trailer. ${kind ? `It goes behind ${PULLS[kind.pull].by}. ` : ''}{ by: "rope" } pulls it anyway` }) };
  };

  return { classes: { Rope }, into: {
    world: { rope: async (from, to, { lengthM, look = 'rope', thicknessM, pulls = true } = {}) => await rope(from, to, { lengthM, look, thicknessM, pulls }), ropes: async ({ on } = {}) => await ropes({ on }) },
    Vehicle: { async tow(what, { by, lengthM, lift = 0.3 } = {}) { return await tow(this, what, { by, lengthM, lift }); } },
  } };
}

export const checks = [
  { name: 'a rope or a tow that cannot be says why', in: ['sim', 'game'], changes: true, code: `
      const [x, y, z] = await me.pos(), car = await spawn.vehicle("emperor", { at: [x + 8, y, z], inside: false }), why = f => f().then(() => "accepted", e => e.message);
      try {
        const a = await why(() => world.rope(car)), b = await why(() => world.rope(car, [x, y, z + 3], { look: "chain" })), c = await why(() => world.rope(me, { on: me, at: "neck" })), d = await why(() => world.rope({ on: car, at: "moon" }, [x, y, z])), e = await why(() => car.tow(car)), f = await why(() => car.tow([1, 2, 3].join())), g = await why(() => world.rope(car, [x, y, z], { lengthM: 900 }));
        log(a, b, c, d, e, f, g);
        return a.includes("to is missing") && b.includes("steel cable") && c.includes("same thing") && d.includes("front, rear, roof, belly") && e.includes("same vehicle") && f !== "accepted" && g.includes("0.2 to 200");
      } finally { await car.delete(); }` },
  { name: 'game: a bike on a rope hangs, is winched up and falls when the rope is cut', in: ['game'], changes: true, code: `
      const [x, y, z] = await me.pos(), all = [];
      try {
        const bike = await spawn.vehicle("bmx", { at: [x - 5, y + 3, z + 1], inside: false, keepPrevious: true }); all.push(bike);
        const r = await world.rope([x - 5, y + 3, z + 4.5], bike, { lengthM: 2.5 }); all.push(r); await sleep(900);
        const read = await r.read(), h1 = (await bike.pos())[2] - z, w = await r.setLength(1, { seconds: 2 }), h2 = (await bike.pos())[2] - z, on = (await world.ropes({ on: bike })).length;
        const two = await world.rope([x - 5, y + 4, z + 4.5], bike); all.push(two); const both = (await world.ropes({ on: bike })).length, untied = await two.letGo(bike), one = (await world.ropes({ on: bike })).length, cut = await r.cut(); all.push(...cut.pieces); await sleep(1300);
        const h3 = (await bike.pos())[2] - z, after = await r.read();
        log("second rope", two.state, "untied", untied.state, "on it", both, one); log("rope", r.state, "taut", read.taut, "height", h1.toFixed(1), "winched", w.state, h2.toFixed(1), "ropes on it", on, "cut", cut.state, h3.toFixed(1), "broken", after.broken);
        return r.state === "verified" && both === 2 && untied.state === "verified" && one === 1 && h1 > 0.7 && w.state === "verified" && h2 > h1 + 0.8 && on === 1 && cut.state === "verified" && after.broken && h3 < h2 - 1;
      } finally { for (const e of all.reverse()) await e.delete().catch(() => {}); }` },
  { name: 'game: a tow truck, a trailer and a rope each take something behind, pull it and let go', in: ['game'], changes: true, code: `
      // Two lanes that are free for forty metres, wherever the player stands. A rope lies slack at first: the truck drives until its load has moved.
      const stood = await me.pos(); await me.teleport([-2541, -3214.5, 9.4]); await sleep(1000);
      const [x, y, z] = await me.pos(), all = [], car = async (id, dx, dy) => { const v = await spawn.vehicle(id, { at: [x + dx, y + dy, z + 0.3], heading: 90, inside: false, keepPrevious: true }); all.push(v); return v; };
      await world.clear({ radius: 60 });
      try {
        const truck = await car("tow truck", -10, 1), wreck = await car("emperor", -30, 1), pickup = await car("bison", -10, 6), trailer = await car("trailersmall", -30, 6);
        const drive = async (cars, behind) => { const p0 = await Promise.all(behind.map(v => v.pos())); const g = await Promise.all(cars.map(v => v.pedals({ gas: 0.7, seconds: 3 }))); log("pedals", g.map(r => r.state + " " + r.speedTop).join(", ")); return (await Promise.all(behind.map(v => v.pos()))).map((p, i) => Math.hypot(p[0] - p0[i][0], p[1] - p0[i][1])); };
        const [a, b] = await Promise.all([truck.tow(wreck), pickup.tow(trailer)]), reads = [await truck.tow(), await pickup.tow()].map(r => r.by), went = await drive([truck, pickup], [wreck, trailer]);
        const off = [await truck.tow(null), await pickup.tow(null)]; await trailer.delete(); await pickup.delete();
        // A rope pulls what neither fits; the hook of the truck is empty again.
        const c = await truck.tow(wreck, { by: "rope", lengthM: 4 }), read = (await truck.tow()).by; let along = 0; for (let i = 0; i < 4 && along <= 2; i++) along += (await drive([truck], [wreck]))[0]; const last = await truck.tow(null), left = await truck.tow();
        log([a, b, c].map(r => r.by + " " + r.state + (r.reason ? " " + r.reason : "")).join(", "), "| reads", reads.join(", ") + ", " + read, "| pulled along", [...went, along].map(v => v.toFixed(1)).join(" "), "| let go", [...off, last].map(r => r.state).join(" "));
        return [a, b, c].every(r => r.state === "verified") && a.by === "hook" && b.by === "trailer hitch" && c.by === "rope" && reads.join() === "hook,trailer hitch" && read === "rope" && [...went, along].every(v => v > 2) && [...off, last].every(r => r.state === "verified") && left.towing === null;
      } finally { for (const e of all.reverse()) await e.delete().catch(() => {}); await me.teleport(stood); }` },
  { name: 'game: a helicopter lifts a car on its hook, carries it and sets it down', in: ['game'], changes: true, code: `
      const stood = await me.pos(), all = [], [ax, ay] = [-5936.3, -2308.4], on = s => [ax + 0.5703 * s, ay - 0.8215 * s, 1.7];
      await me.teleport([on(265)[0] + 13, on(265)[1] + 9, 2.7]); await sleep(1500); await world.clear({ radius: 150 });
      try {
        const heli = await spawn.vehicle("maverick", { at: on(225), inside: false, keepPrevious: true }); all.push(heli);
        const car = await spawn.vehicle("emperor", { at: on(240), heading: 60, inside: false, keepPrevious: true }), pilot = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00", { at: on(216) }); all.push(car, pilot);
        const early = await heli.tow(car); await sleep(600); const z0 = (await car.pos())[2];
        await pilot.fly(heli, { to: car, heightM: 12, wait: true }); const t = await heli.tow(car), read = await heli.tow();
        const f = await pilot.fly(heli, { to: on(300), heightM: 24 }); let top = 0; for (let i = 0; i < 12; i++) { await sleep(600); top = Math.max(top, (await car.pos())[2] - z0); }
        await pilot.fly(heli, { to: on(300), heightM: 3 + t.rope.lengthM, wait: true, seconds: 12 }); const off = await heli.tow(null); await sleep(1800);
        const b = await spatial.box(car), end = b.frame.pos[2] - z0;
        log("too low:", early.state, "| took it:", t.state, t.reason ?? "", "cable", t.rope?.lengthM, "| reads", read.by, "| carrying", !!f.carrying, "| highest", top.toFixed(1), "| let go", off.state, "| stands", end.toFixed(1), "upright", b.frame.up[2].toFixed(2));
        return early.state === "failed" && /pilot.fly/.test(early.reason) && t.state === "verified" && read.by === "hook" && read.towing.handle === car.handle && top > 3 && off.state === "verified" && end < 1.5 && b.frame.up[2] > 0.8;
      } finally { for (const e of all.reverse()) await e.delete().catch(() => {}); await me.teleport(stood); }` },
];
