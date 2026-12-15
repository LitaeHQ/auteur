// Building things out of parts: one call makes a whole contraption (a root and a tree of parts, each scaled, tinted,
// see-through or solid, hung on a bone or a face of its parent), and gives back one Assembly to move, change, copy,
// inspect and delete as a whole. Every control of a single entity has its own call too, and attachTo speaks degrees.
//
// Units, the same at every call here: metres; degrees; offsets and rotations in the parent's frame (+X right,
// +Y forward, +Z up; a rotation is [pitch about X, roll about Y, yaw about Z]). The addon turns degrees into the
// radians ATTACH_ENTITY_TO_ENTITY wants, once, beside the native call (addon/src/engine/tasks_blips_cam.cpp).

const UNITS = 'offset: metres; rot: DEGREES [pitch about X, roll about Y, yaw about Z], applied in the game\'s rotation order 2; both in the parent\'s own frame (the bone\'s when a bone is given): +X right, +Y forward, +Z up';

export const api = [
  { name: 'prefab.build', sig: 'prefab.build({ root, parts, at, heading = 0, name })', returns: 'Assembly (.id .name .root .parts{name: entity} .report)', tags: ['prefab', 'assembly', 'build', 'contraption', 'parts', 'attach', 'scale', 'vehicle out of', 'made of', 'construct', 'combine', 'stack', 'ring', 'tint', 'colour', 'color', 'transparent'],
    required: ['id', 'parts'],
    summary: `One call builds a whole thing out of parts and gives it back as one Assembly. root: an existing entity, or { vehicle | ped | object: model } to spawn, or { anchor: true } (default: an invisible, frozen point to hang parts on); root options: hidden (make the root invisible), inside (a vehicle root: you drive it), and every part setting. parts: a tree, each { model, name, kind = "object" | "vehicle" | "ped", offset, rot, bone (a name such as "chassis", or an index), against ("top" | "bottom" | "front" | "back" | "left" | "right": touch that face of the parent's box; offset is added on the other axes), gap (metres), scale (objects only: 1 = own size, under 2; the collision scales too), alpha (0..255), hidden, collision (true / false), tint (the model's own palette index 0..7: a wall's colour; glass ignores it), lights ([r, g, b] or "pink": a lamp's light colour, nothing else), glow ("pink" or [r, g, b]: hangs a lamp lit that colour in front of the part, every copy of a ring or stack: the colour that shows at night on glass or a facade), material ([{ slot, variable, value }]: no visible effect found), children: [parts], ring: { count, radius, startDeg, faceOut = true } (count copies on a circle round the parent, each turned so its own +Y points away from the centre: a wall panel, wide along X, then stands TANGENT to the circle, a polygon; add rot [0, 0, 90] for spokes), stack: { count, gap } (count copies, each on top of the last), walls: true | { faces: ["front", "back", "left", "right"], gap } (a copy against each side face of the parent, turned so its broad side lies along that face and its front faces out: a closed box round the parent; give the panels a scale to fit) }. A model's front is its +Y axis, its right +X, its top +Z; a wall panel (td_resi_wall_windows_*) is wide along X and thin along Y, so with rot [0, 0, 0] it faces the parent's front. against touches the face with the part's box as turned by its rot. ${UNITS}. Everything is checked before anything is spawned (a part inside itself, a bad bone on an existing root, a misspelt field). Models: any object, any building record (a map piece) and any name the knowledge base does not have are passed to the game; report.problems says which were not known or are map pieces. A map piece spawns as an object only while its own part of the map is loaded around the player (live: lo_int1_* pieces spawned at the lowlands, the same piece did not downtown, and 10 of 11 other pieces from all over did not); a refused part costs about 7 s and is reported per part. td_resi_wall_windows_* and the props in facts.query("object") spawn anywhere. The answer reads every part back a few frames later: report.state is "verified" only when every part exists, hangs where it was asked and every setting read back; a part that does not hang as asked has attach.reason (not attached: its parent model takes no children; attached elsewhere; or how far it is from the offset), and report.reason names those parts; a setting the game has no getter for (lights, material; scale when the probe cannot reach the part) is "sent", never "confirmed": look at it. against needs the parent's box (GET_MODEL_DIMENSIONS; an anchor root is a 0.13 m box). A player inside a hidden root stays visible. Parts are spawned one per frame. The ledger tags every part "assembly:<id>", "part:<name>", "root:<root id>", "parent:<part>" (world.find({ tag: "assembly:asm3" }) lists them), and those tags outlive a reload of the plugins: deleting the root in any way (assembly.delete({ includeRoot }), entity.delete, the game removing it) deletes its parts within about half a second, also after a reload, and after a reload prefab.list() / prefab.get() still find the assembly (restored: true; such an assembly can be changed and deleted but not cloned). A restart of the game removes everything.`,
    example: 'const car = await prefab.build({ root: { vehicle: "emerus", hidden: true, inside: true }, parts: [{ name: "tower", model: "td_resi_wall_windows_a_3", scale: 0.3, against: "top", glow: "pink", tint: 4 }, { name: "pods", model: "mint_am_junction_box", ring: { count: 4, radius: 1.2 }, scale: 1.9 }] }); log(car.report); await car.set("tower", { tint: 2 }); return car' },
  { name: 'Assembly', sig: 'Assembly: .id .name .root .parts .part(name) .report  .move(pos, headingDeg?) .show() .hide() .set(partName, { scale, alpha, hidden, collision, tint, lights, material, offset, rot, bone, against }) .clone(at, { heading, name }) .inspect() .delete({ includeRoot }) | prefab.list() | prefab.get(idOrName)', returns: 'class', tags: ['assembly', 'prefab', 'move', 'clone', 'copy', 'delete', 'hide', 'part', 'change one part'],
    summary: `What prefab.build gives back: one thing. move() moves its root, and the parts follow; show() / hide() every part (an anchor stays hidden); set(part, changes) changes one named part and reads it back (a placement change re-attaches it; ${UNITS}); clone(at) builds the same again somewhere else, with the parts' settings as they are now; inspect() reads every part again; delete() removes the parts the assembly made (an existing root stays unless includeRoot; deleting the root any other way takes the parts along too). prefab.list() shows every assembly of this game session, also from a later script; prefab.get("name") gives one back as an Assembly.`,
    example: 'const a = await prefab.get("float"); await a.move([100, 200, 30], 90); const copy = await a.clone([110, 200, 30]); await copy.hide(); return (await prefab.list()).map(x => x.name)' },
  { name: 'Entity.attachTo', sig: 'entity.attachTo(parent, { offset = [0, 0, 0], rot = [0, 0, 0], bone = 0, collision = false, softPinning = false, fixedRot = false, rotRad })', returns: '{ attached, toParent, parent, bone, offset, rotDeg, worldRotDeg, posErrorM, posOk, state }', tags: ['attach', 'attachTo', 'mount', 'stick', 'carry', 'rotation', 'degrees', 'bone', 'offset'],
    summary: `Hangs this entity on another. ${UNITS}. bone: an index (0 or -1 = the root) or a name the parent has ("chassis", "wheel_lf", "skel_head": entity.bones() lists what it has). collision / softPinning / fixedRot are the attach native's flags, named from how the game's scripts set them (the scripts leave all four off in 291 of 319 calls, the default here). Live: fixedRot: true drops the rotation you give (the child keeps the parent's); collision and softPinning showed no difference on a crate on a car (collision stays on either way). On a parent with an object scale the game MULTIPLIES the offset by that scale (offset [0, 1, 1] on a crate at scale 0.5 hangs it at [0, 0.5, 0.5]): divide by the parent's scale, or use prefab.build, which does. The child keeps its own scale. Some models take no children (a lamp would not hang on td_resi_wall_windows_a_3; attached is then false); prefab.build hangs such a part on the grandparent at the same place. The answer is read a frame later: attached, toParent, and, on the root bone, how far the entity is from where the offset says (posErrorM). The degrees are converted once, in the addon; the raw native entity.$.ATTACH_ENTITY_TO_ENTITY takes RADIANS. rotRad instead of rot passes radians you already have (from a native) without converting them yourself.`,
    example: 'const car = await spawn.vehicle("emerus", { inside: false }); const sign = await spawn.model("mint_am_junction_box"); return await sign.attachTo(car, { bone: "chassis", offset: [0, -1.5, 1.2], rot: [0, 0, 90] })' },
  { name: 'Entity.appearance', sig: 'entity.appearance({ scale, alpha, resetAlpha, visible, collision, frozen, tint, lights, material })  |  .scale(n) .alpha(n?) .resetAlpha() .visible(on) .collision(on) .tint(i?) .lights([r, g, b] | "pink") .material(slot, variable, [x, y, z])', returns: '{ settings: { name: { asked, read, confirmed } }, state }', tags: ['scale', 'size', 'bigger', 'smaller', 'alpha', 'transparent', 'see-through', 'ghost', 'invisible', 'visible', 'hide', 'collision', 'solid', 'tint', 'colour', 'color', 'recolour', 'material', 'lights', 'pink'],
    summary: 'Every visual and physical control of one entity, applied together and read back a frame later. What each does in the live game (Dec 2026): ' +
      'scale: an OBJECT\'s size factor, above 0 and UNDER 2 (from 2 up a prop vanishes: no drawing, no collision; 1.99 works); the collision scales with it, it survives an attachment, and it is read back by a probe from above (an upright object with collision on: read = measured scale; otherwise confirmed: null). Vehicles and peds ignore it. ' +
      'alpha: 0 (invisible) .. 255, read back. visible, collision: read back. ' +
      'tint: a prop\'s OWN palette index 0..7; the getter echoes any index, so "confirmed" only says it was stored. What shows: td_resi_wall_windows_* walls 0-1 cream, 2-3 / 6-7 greens, 4-5 brick red; glass panes (ds_13_bglass02, am_ext_glass_*), neon signs and cones look the same at every index. No palette seen has pink. Vehicles and peds: no tint (a vehicle\'s colour is its paint: the garage calls). ' +
      'lights: [r, g, b] 0..255 or a colour name: the colour of a model\'s LIGHT EMITTERS (lamps, bulbs: facts\' lightSources > 0), not its surfaces; shows at night; no getter. The game shows a light colour only when one channel is 0 (any other came out white), so it is sent at full saturation (pink -> hot pink (1, 0, 0.5); white = the lamp\'s own); settings.lights.sent says what went. A lamp forgets it when its light switches on at dusk: an assembly sends it again twice a second, a lone entity does not (call .lights() again at night). Proven on mint_light_hangingbulb_01b: red, green, purple, hot pink. ' +
      'material: shader vectors [{ slot, variable, value }]: sent, but no variable tried (matDiffuseColor, dirtColor, emissiveMultiplier, slots 0..5) changed anything visible: an experiment, not a colour control. ' +
      'NOTHING recolours glass or a facade\'s surface. For a colour that shows: a part\'s glow: "pink" (a pink-lit lamp in front of it, at night), a coloured lamp part of your own, a wall model\'s tint, or a vehicle\'s paint. ' +
      'Each setting answers { asked, read, confirmed }: confirmed true / false when it was read back, null when the game cannot say: then look at it (shot()). ' +
      'A player sitting in a vehicle that is hidden (alpha 0 or visible false) stays visible, sitting in the air.',
    example: 'const [glass] = await facts.query("object", { query: "glass", limit: 1 }); const p = await me.pos(); const g = await spawn.model(glass.name, { at: [p[0] + 5, p[1], p[2]] }); return await g.appearance({ scale: 0.5, alpha: 120 })' },
  { name: 'Entity.bones', sig: 'entity.bones(names?)  |  entity.bone(nameOrIndex)', returns: '{ bones: [{ name, index, pos }], missing: [names] } | { name, index, pos }', tags: ['bone', 'bones', 'skeleton', 'chassis', 'wheel', 'hand', 'attach point'],
    summary: 'An entity\'s bones by name: GET_ENTITY_BONE_INDEX_BY_NAME (the name is hashed, as the game\'s scripts do) and each bone\'s world position (metres). This game build has no native that lists every bone, so with no names it tries the names the game\'s own scripts look up for that kind of entity (a vehicle: chassis, wheel_lf, bonnet, boot, exhaust...; a ped: skel_head, ph_r_hand...) plus the bone and part names the knowledge base has for the model (from the game\'s files, where it has them), and says which were found. bones(["name", ...]) or bones({ names }) tries your own; bone(x) gives one, or throws when the entity has no such bone. Live: the CR5013 crawler crane has chassis, bodyshell, base_mover, auxlight_fs, handle_dside_f, siren_roof_round_1 and the usual body bones, and NO hook, boom, jib, cable, rope, winch or misc_* bone of the 50 names tried: its hook is not addressable; hang things under it by offset from the chassis (it then does not follow the boom).',
    example: 'const car = await spawn.vehicle("emerus", { inside: false }); const b = await car.bones(); return b.bones.map(x => x.name)' },
];

const COLOURS = {
  pink: [255, 105, 180], hotpink: [255, 20, 147], red: [255, 0, 0], orange: [255, 140, 0], yellow: [255, 220, 0], green: [0, 200, 0],
  cyan: [0, 255, 255], blue: [0, 80, 255], purple: [150, 0, 255], magenta: [255, 0, 255], white: [255, 255, 255], black: [0, 0, 0],
};
const PART_KEYS = ['name', 'model', 'kind', 'offset', 'rot', 'rotDeg', 'bone', 'against', 'gap', 'scale', 'alpha', 'resetAlpha', 'hidden', 'visible', 'collision', 'frozen',
  'tint', 'lights', 'glow', 'material', 'children', 'ring', 'stack', 'walls', 'attachCollision', 'softPinning', 'fixedRot', 'rotOrder'];
// A lamp whose light colour the game does change (live, at night: _SET_LIGHTS_COLOR_FOR_ENTITY turned it magenta).
const GLOW_MODEL = 'mint_light_hangingbulb_01b';
const ROOT_KEYS = ['entity', 'vehicle', 'ped', 'object', 'anchor', 'kind', 'model', 'name', 'hidden', 'visible', 'inside', 'scale', 'alpha', 'resetAlpha', 'collision', 'frozen', 'tint', 'lights', 'material'];

export function install(ctx) {
  const { E, req, handleOf, GtaError, round, Entity, Ped, Vehicle, point, vec, call1, log, files } = ctx;

  // The envelope as a value: throws on failed / unsupported / refused, keeps state, warnings and reason.
  const ask = async (name, params, opts) => {
    const r = await req(name, params, opts);
    if (r && (r.state === 'unsupported' || r.state === 'failed' || r.state === 'refused' || r.state === 'timed_out' || r.ok === false))
      throw new GtaError(`${name}: ${r.state || 'failed'}${r.reason ? ' - ' + r.reason : ''}`);
    const v = r && r.value !== undefined ? r.value : {};
    // ok stays, as attachTo answered with the raw envelope before, and callers read .ok.
    return { ...v, ok: true, state: r.state, ...(r.reason ? { reason: r.reason } : {}), ...(r.warnings && r.warnings.length ? { warnings: r.warnings } : {}) };
  };
  const wrapKind = (handle, kind) => (kind === 'vehicle' ? new Vehicle(handle) : kind === 'ped' ? new Ped(handle) : new Entity(handle));
  const colour = (c, where) => {
    if (typeof c === 'string') {
      const rgb = COLOURS[c.toLowerCase().replace(/[\s_-]/g, '')];
      if (!rgb) throw new GtaError(`${where}: no colour "${c}". Colours: ${Object.keys(COLOURS).join(', ')}, or [r, g, b] each 0..255.`);
      return rgb;
    }
    if (Array.isArray(c) && c.length === 3 && c.every(n => Number.isFinite(n) && n >= 0 && n <= 255)) return c.map(n => Math.round(n));
    throw new GtaError(`${where}: lights is a colour name or [r, g, b] each 0..255, got ${JSON.stringify(c)}.`);
  };
  const v3 = (x, where, field) => {
    if (x === undefined) return undefined;
    if (!Array.isArray(x) || x.length !== 3 || !x.every(Number.isFinite)) throw new GtaError(`${where}: ${field} is three numbers [x, y, z], got ${JSON.stringify(x)}.`);
    return x.map(Number);
  };
  // The settings of a part or an entity, as the addon reads them.
  const settingsOf = (p, where) => {
    const out = {};
    if (p.scale !== undefined) {
      out.scale = Number(p.scale);
      if (!(out.scale > 0) || out.scale >= 2) throw new GtaError(`${where}: scale ${p.scale} - an object's scale is above 0 and under 2. From 2 up a prop vanishes in this game (no drawing, no collision); 1.99 works. For something bigger, use a bigger model (facts.query("object", { query, minHeight })).`);
    }
    if (p.alpha !== undefined) out.alpha = Number(p.alpha);
    if (p.resetAlpha) out.resetAlpha = true;
    if (p.hidden !== undefined) out.visible = !p.hidden;
    if (p.visible !== undefined) out.visible = !!p.visible;
    if (p.collision !== undefined) out.collision = !!p.collision;
    if (p.frozen !== undefined) out.frozen = !!p.frozen;
    if (p.tint !== undefined) out.tint = Number(p.tint);
    if (p.lights !== undefined) out.lights = colour(p.lights, where);
    if (p.material !== undefined) {
      const list = Array.isArray(p.material) ? p.material : [p.material];
      out.material = list.map(m => ({ slot: m.slot ?? m.index ?? 0, variable: m.variable, value: v3(m.value, where, 'material value') }));
    }
    return out;
  };

  // A model name (or a facts record) to what the addon spawns. Checked against the knowledge base when it is built.
  // A model name (or a facts record) to what the addon spawns. Nothing the game might spawn is refused here: a name the
  // knowledge base holds as an object or a building (a map piece) is taken, and so is one it does not hold at all, with
  // a note: the game is asked, and a part it will not make says so in the answer. notes: this call's own list.
  const modelOf = async (m, kind, where, notes) => {
    if (m && typeof m === 'object') m = m.model || m.id || m.name;
    if (typeof m !== 'string' || !m.trim()) throw new GtaError(`${where}: "model" is required (a model name, or a record from facts.query("object" | "building", ...)).`);
    m = m.trim();
    if (/^0x[0-9a-f]{6,16}$/i.test(m)) return m;
    if (kind === 'vehicle' || kind === 'ped') {
      const rec = await E.resolve(kind, m).catch(e => { throw new GtaError(`${where}: ${e.message}`); });
      return rec.model || rec.id || m;
    }
    const K = await E.know();
    if (!K || K.get('object', m.toLowerCase())) return m;
    const b = K.get('building', m.toLowerCase());
    if (b) {
      notes.push(`${where}: "${m}" is a map piece${b.area ? ` (${b.area})` : ''}: it spawns as an object only while its own part of the map is loaded around the player (live: pieces of the lowlands archive lo_int1 spawned at the lowlands and not downtown; 10 of 11 other map pieces tried did not spawn, each refusal costing about 7 s)`);
      return m;
    }
    const near = K.search(m, { kinds: ['object', 'building'], limit: 3 }).map(x => x.name);
    notes.push(`${where}: "${m}" is not in the knowledge base; the game was asked for it anyway${near.length ? ` (close names it holds: ${near.join(', ')})` : ''}`);
    return m;
  };

  // Turns the language's tree into the addon's: ring and stack become copies, rot becomes rotDeg, models are checked.
  const expand = async (parts, path, seen, count) => {
    if (parts === undefined) return [];
    if (!Array.isArray(parts)) throw new GtaError(`${path}: parts / children is a list of parts.`);
    const out = [];
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      const where = `${path}[${i}]${p && p.name ? ` ("${p.name}")` : ''}`;
      if (!p || typeof p !== 'object' || Array.isArray(p)) throw new GtaError(`${where}: a part is { model, offset, rot, ... }.`);
      if (seen.has(p)) throw new GtaError(`${where}: this part contains itself (a cycle in the tree). A part can be reused, but not inside itself.`);
      const unknown = Object.keys(p).filter(k => !PART_KEYS.includes(k));
      if (unknown.length) throw new GtaError(`${where}: no field ${unknown.map(k => `"${k}"`).join(', ')}. A part has: ${PART_KEYS.join(', ')}.`);
      if (p.rot !== undefined && p.rotDeg !== undefined) throw new GtaError(`${where}: give rot (degrees) or rotDeg, not both.`);
      if ([p.ring, p.stack, p.walls].filter(Boolean).length > 1) throw new GtaError(`${where}: one of ring, stack and walls, not two.`);
      if (p.walls && p.against !== undefined) throw new GtaError(`${where}: walls places each copy against a side face itself; leave out against.`);
      const kind = p.kind || 'object';
      if (!['object', 'vehicle', 'ped'].includes(kind)) throw new GtaError(`${where}: kind is "object", "vehicle" or "ped".`);
      if (p.bone !== undefined && !(typeof p.bone === 'string' || Number.isInteger(p.bone))) throw new GtaError(`${where}: bone is a bone name ("chassis") or an index.`);
      if (p.against !== undefined && !['top', 'bottom', 'front', 'back', 'left', 'right'].includes(p.against)) throw new GtaError(`${where}: against is "top", "bottom", "front", "back", "left" or "right".`);
      seen.add(p);
      const base = {
        model: await modelOf(p.model, kind, where, count.notes), kind,
        ...(p.offset !== undefined ? { offset: v3(p.offset, where, 'offset') } : {}),
        ...((p.rot ?? p.rotDeg) !== undefined ? { rotDeg: v3(p.rot ?? p.rotDeg, where, 'rot') } : {}),
        ...(p.bone !== undefined ? { bone: p.bone } : {}),
        ...(p.against !== undefined ? { against: p.against } : {}),
        ...(p.gap !== undefined ? { gap: Number(p.gap) } : {}),
        ...(p.attachCollision !== undefined ? { attachCollision: !!p.attachCollision } : {}),
        ...(p.softPinning !== undefined ? { softPinning: !!p.softPinning } : {}),
        ...(p.fixedRot !== undefined ? { fixedRot: !!p.fixedRot } : {}),
        ...(p.rotOrder !== undefined ? { rotOrder: p.rotOrder } : {}),
        ...settingsOf(p, where),
      };
      const name = p.name ? String(p.name) : null;
      const kids = async suffix => (await expand(p.children, `${where}.children`, seen, count)).map(k => rename(k, suffix));
      if (p.walls) {
        // A wall round the parent: a copy against each side face, turned so its broad face is parallel to that side and
        // its front (+Y) faces out. A model is taken to be flat across its Y axis (a wall panel: wide along X, thin along
        // Y, as td_resi_wall_windows_* are); one that is thinner along X (facts: widthM < lengthM) is turned 90 more.
        const w = p.walls === true ? {} : p.walls;
        const faces = w.faces || ['front', 'back', 'left', 'right'];
        const bad = faces.filter(f => !['front', 'back', 'left', 'right'].includes(f));
        if (bad.length) throw new GtaError(`${where}: walls.faces are "front", "back", "left", "right"; not ${bad.join(', ')}.`);
        const K = await E.know();
        const rec = K && (K.get('object', base.model.toLowerCase()) || K.get('building', base.model.toLowerCase()));
        const extra = rec && rec.widthM && rec.lengthM && rec.widthM < rec.lengthM ? 90 : 0;
        const turn = { front: 0, back: 180, left: 90, right: -90 };
        const r = base.rotDeg || [0, 0, 0];
        for (const f of faces)
          out.push({ ...base, name: `${name || 'wall'}_${f}`, against: f, ...(w.gap !== undefined ? { gap: Number(w.gap) } : {}),
            rotDeg: [r[0], r[1], round(r[2] + turn[f] + extra, 3)], children: await kids(`_${f}`) });
      } else if (p.ring) {
        const { count: n, radius = 1, startDeg = 0, faceOut = true } = p.ring;
        if (!Number.isInteger(n) || n < 1 || n > 32) throw new GtaError(`${where}: ring.count is 1..32.`);
        for (let k = 0; k < n; k++) {
          // Around the parent's Z axis, like a heading: 0 = ahead (+Y), counter-clockwise.
          const a = (startDeg + 360 * k / n) * Math.PI / 180;
          const o = base.offset || [0, 0, 0];
          const r = base.rotDeg || [0, 0, 0];
          out.push({ ...base, name: `${name || 'ring'}_${k + 1}`, offset: [round(o[0] - Math.sin(a) * radius, 4), round(o[1] + Math.cos(a) * radius, 4), o[2]],
            rotDeg: [r[0], r[1], round(r[2] + (faceOut ? startDeg + 360 * k / n : 0), 3)], children: await kids(`_${k + 1}`) });
        }
      } else if (p.stack) {
        const { count: n, gap = 0 } = p.stack;
        if (!Number.isInteger(n) || n < 1 || n > 32) throw new GtaError(`${where}: stack.count is 1..32.`);
        // Each copy sits on the one below: a chain of children, each against the top of the last.
        let top = null, first = null;
        for (let k = 0; k < n; k++) {
          const copy = { ...base, name: `${name || 'stack'}_${k + 1}`, children: await kids(`_${k + 1}`) };
          if (k > 0) { copy.against = 'top'; copy.gap = gap; delete copy.offset; delete copy.bone; }
          if (top) top.children.push(copy); else first = copy;
          top = copy;
        }
        out.push(first);
      } else {
        out.push({ ...base, ...(name ? { name } : {}), children: await kids('') });
      }
      if (p.glow !== undefined) {
        // glow: a coloured lamp hung in front of this part (each copy of a ring or stack): a colour that shows at night,
        // where a surface cannot be recoloured.
        const lights = colour(p.glow, `${where} glow`);
        const before = out.length - (p.ring ? p.ring.count : p.walls ? (p.walls.faces || [1, 2, 3, 4]).length : 1);
        const hosts = [];
        for (const top of out.slice(before)) {
          if (!p.stack) { hosts.push(top); continue; }
          for (let q = top; q; q = q.children.find(c => c.model === base.model && c.against === 'top' && /_\d+$/.test(c.name || ''))) hosts.push(q);
        }
        for (const q of hosts) {
          q.children.push({ model: GLOW_MODEL, kind: 'object', name: `${q.name || 'part'}_glow`, against: 'front', gap: 0.3, offset: [0, 0, 0.5], lights, collision: false, children: [] });
          count.n++;
        }
      }
      seen.delete(p);
      count.n += p.ring ? p.ring.count : p.stack ? p.stack.count : p.walls ? (p.walls.faces || [1, 2, 3, 4]).length : 1;
      if (count.n > 63) throw new GtaError(`An assembly has at most 64 parts, root included; this one has more (rings and stacks count each copy).`);
    }
    return out;
  };
  const rename = (part, suffix) => ({ ...part, ...(part.name && suffix ? { name: part.name + suffix } : {}), children: (part.children || []).map(c => rename(c, suffix)) });

  const rootOf = async (root, notes = []) => {
    if (root === undefined || root === null) return { kind: 'anchor' };
    if (root instanceof Entity) return { entity: await handleOf(root) };
    if (typeof root !== 'object' || Array.isArray(root)) throw new GtaError('prefab.build: root is an entity, { vehicle: model }, { ped: model }, { object: model } or { anchor: true }.');
    const unknown = Object.keys(root).filter(k => !ROOT_KEYS.includes(k));
    if (unknown.length) throw new GtaError(`prefab.build root: no field ${unknown.map(k => `"${k}"`).join(', ')}. A root has: ${ROOT_KEYS.join(', ')}.`);
    const out = { ...settingsOf(root, 'root'), ...(root.name ? { name: String(root.name) } : {}) };
    if (root.entity) return { ...out, entity: root.entity instanceof Entity ? await handleOf(root.entity) : String(root.entity) };
    const kind = root.vehicle ? 'vehicle' : root.ped ? 'ped' : root.object ? 'object' : root.anchor ? 'anchor' : root.kind || 'anchor';
    const model = root.vehicle || root.ped || root.object || root.model;
    if (kind !== 'anchor') out.model = await modelOf(model, kind, 'root', notes);
    else if (root.model) out.model = String(root.model);
    if (root.inside) out.inside = true;
    return { ...out, kind };
  };

  class Assembly {
    constructor(v) { this.load(v); }
    load(v) {
      this.id = v.assembly;
      this.name = v.name;
      const parts = Array.isArray(v.partsRead) ? v.partsRead : Array.isArray(v.parts) ? v.parts : [];
      this.parts = {};
      for (const p of parts) if (p.handle) { const e = wrapKind(p.handle, p.kind); e.label = p.name; this.parts[p.name] = e; }
      const r = parts[0];
      this.root = r && r.handle ? wrapKind(r.handle, r.kind) : v.root ? new Entity(v.root) : null;
      if (Array.isArray(v.parts)) {
        const problems = [...(v.warnings || [])];
        this.report = { state: v.state, made: v.made, attached: v.attached, ofParts: v.ofParts, settings: { confirmed: v.settingsConfirmed, mismatched: v.settingsMismatched, sentNoGetter: v.settingsUnconfirmable }, ...(v.reason ? { reason: v.reason } : {}), ...(problems.length ? { problems } : {}), parts: v.parts };
      }
      return this;
    }
    toJSON() { return { assembly: this.id, name: this.name, root: this.root && this.root.handle, parts: Object.keys(this.parts), ...(this.report ? { state: this.report.state } : {}) }; }
    part(name) {
      const e = this.parts[name];
      if (!e) throw new GtaError(`Assembly ${this.name} has no part "${name}". Its parts: ${Object.keys(this.parts).join(', ')}.`);
      return e;
    }
    async move(pos, headingDeg) { return await this.root.move(await point(pos), headingDeg); }
    async show() { return await ask('assembly.show', { assembly: this.id, visible: true }); }
    async hide() { return await ask('assembly.show', { assembly: this.id, visible: false }); }
    async set(partName, changes = {}) {
      const where = `${this.name}.set("${partName}")`;
      const known = ['offset', 'rot', 'rotDeg', 'bone', 'against', 'gap', 'scale', 'alpha', 'resetAlpha', 'hidden', 'visible', 'collision', 'frozen', 'tint', 'lights', 'material'];
      const unknown = Object.keys(changes).filter(k => !known.includes(k));
      if (unknown.length) throw new GtaError(`${where}: no field ${unknown.map(k => `"${k}"`).join(', ')}. It takes: ${known.join(', ')}.`);
      const body = { assembly: this.id, part: String(partName), ...settingsOf(changes, where),
        ...(changes.offset !== undefined ? { offset: v3(changes.offset, where, 'offset') } : {}),
        ...((changes.rot ?? changes.rotDeg) !== undefined ? { rotDeg: v3(changes.rot ?? changes.rotDeg, where, 'rot') } : {}),
        ...(changes.bone !== undefined ? { bone: changes.bone } : {}),
        ...(changes.against !== undefined ? { against: changes.against } : {}), ...(changes.gap !== undefined ? { gap: Number(changes.gap) } : {}) };
      return await ask('assembly.part', body);
    }
    async clone(at, { heading, name } = {}) {
      const v = await ask('assembly.clone', { assembly: this.id, ...(at !== undefined ? { at: await point(at) } : {}), ...(heading !== undefined ? { heading } : {}), ...(name ? { name } : {}) },
        { timeout: 20000 + 1500 * Object.keys(this.parts).length });
      return new Assembly(v);
    }
    async inspect() { const v = await ask('assembly.get', { assembly: this.id }); return v; }
    async delete({ includeRoot = false } = {}) { return await ask('assembly.delete', { assembly: this.id, includeRoot }); }
  }

  const prefab = {
    async build(spec = {}) {
      if (!spec || typeof spec !== 'object' || Array.isArray(spec)) throw new GtaError('prefab.build({ root, parts, at, heading, name }).');
      const known = ['root', 'parts', 'at', 'heading', 'name'];
      const unknown = Object.keys(spec).filter(k => !known.includes(k));
      if (unknown.length) throw new GtaError(`prefab.build has no field ${unknown.map(k => `"${k}"`).join(', ')}. It takes: ${known.join(', ')}.`);
      // Everything is resolved and checked here, before the addon spawns anything.
      const count = { n: 0, notes: [] };
      const parts = await expand(spec.parts, 'parts', new Set(), count);
      const root = await rootOf(spec.root, count.notes);
      const body = { root, parts, ...(spec.at !== undefined ? { at: await point(spec.at) } : {}), ...(spec.heading !== undefined ? { heading: Number(spec.heading) } : {}), ...(spec.name ? { name: String(spec.name) } : {}) };
      const v = await ask('assembly.build', body, { timeout: 20000 + 1500 * (count.n + 1) });
      const a = new Assembly(v);
      if (a.report && count.notes.length) a.report.problems = [...count.notes, ...(a.report.problems || [])];
      if (a.report && a.report.state !== 'verified') log(`prefab.build ${a.name}: ${a.report.state}${a.report.reason ? ' - ' + a.report.reason : ''}`);
      return a;
    },
    async list() { return (await ask('assembly.list', {})).assemblies; },
    // For tests of the ledger route: the addon forgets the assembly (as a reload of the plugins does), its parts stay tagged.
    async forget(idOrName) { return await ask('assembly.forget', { assembly: String(idOrName && idOrName.id ? idOrName.id : idOrName) }); },
    async get(idOrName) {
      const v = await ask('assembly.get', { assembly: String(idOrName) });
      return new Assembly(v);
    },
  };

  const appearance = async (self, changes, what) => ask('entity.appearance', { entity: await handleOf(self), ...settingsOf(changes, what) });

  return {
    globals: { prefab },
    into: {
      Entity: {
        async attachTo(other, opts = {}) {
          const known = ['offset', 'rot', 'rotDeg', 'rotRad', 'bone', 'collision', 'softPinning', 'fixedRot', 'rotOrder'];
          const unknown = Object.keys(opts).filter(k => !known.includes(k));
          if (unknown.length) throw new GtaError(`attachTo: no option ${unknown.map(k => `"${k}"`).join(', ')}. Options: ${known.join(', ')} (${UNITS}).`);
          if (!(other instanceof Entity)) throw new GtaError('attachTo(parent, opts): the parent is an entity.');
          if ([opts.rot, opts.rotDeg, opts.rotRad].filter(x => x !== undefined).length > 1) throw new GtaError('attachTo: give one of rot (degrees), rotDeg (degrees) or rotRad (radians, as a raw native would take).');
          // Degrees unless the caller says radians outright: the wire names the unit either way.
          const turn = opts.rotRad !== undefined ? { rotRad: v3(opts.rotRad, 'attachTo', 'rotRad') } : { rotDeg: v3(opts.rot ?? opts.rotDeg ?? [0, 0, 0], 'attachTo', 'rot') };
          return await ask('entity.attach', {
            entity: await handleOf(this), to: await handleOf(other),
            offset: v3(opts.offset ?? [0, 0, 0], 'attachTo', 'offset'), ...turn,
            bone: opts.bone ?? 0, collision: !!opts.collision, softPinning: !!opts.softPinning, fixedRot: !!opts.fixedRot,
            ...(opts.rotOrder !== undefined ? { rotOrder: opts.rotOrder } : {}),
          });
        },
        async appearance(changes = {}) { return await appearance(this, changes, 'appearance'); },
        async scale(n) { return await appearance(this, { scale: n }, 'scale'); },
        async alpha(n) {
          if (n === undefined) return await call1('GET_ENTITY_ALPHA', this);
          return await appearance(this, { alpha: n }, 'alpha');
        },
        async resetAlpha() { return await appearance(this, { resetAlpha: true }, 'resetAlpha'); },
        async visible(on = true) { return await appearance(this, { visible: !!on }, 'visible'); },
        async collision(on = true) { return await appearance(this, { collision: !!on }, 'collision'); },
        async tint(i) {
          if (i === undefined) return await call1('GET_OBJECT_TINT_INDEX', this);
          return await appearance(this, { tint: i }, 'tint');
        },
        async lights(c) { return await appearance(this, { lights: c }, 'lights'); },
        async material(slot, variable, value) { return await appearance(this, { material: [{ slot, variable, value }] }, 'material'); },
        async bones(names) {
          const body = { entity: await handleOf(this) };
          if (names && typeof names === 'object' && !Array.isArray(names)) names = names.names;  // bones({ names }) too
          if (names !== undefined) body.names = (Array.isArray(names) ? names : [names]).map(String);
          else {
            // With no names: the addon's usual names for the kind, plus the bone or part names the knowledge base has
            // for this model, from the game's files, when it has them.
            const K = await E.know();
            const key = await this.model().catch(() => null);
            const mname = key != null && files && files.modelName ? files.modelName(key) : null;
            const rec = K && mname && (K.get('vehicle', mname) || K.get('object', mname) || K.get('building', mname) || K.get('ped', mname));
            const extra = rec ? [...(rec.bones || []), ...(rec.parts || [])].map(String).filter(x => /^[a-z0-9_]+$/i.test(x)) : [];
            if (extra.length) body.also = [...new Set(extra)].slice(0, 64);
          }
          return await ask('entity.bones', body);
        },
        async bone(x) {
          const body = { entity: await handleOf(this), ...(typeof x === 'number' ? { names: [], index: x } : { names: [String(x)] }) };
          const v = await ask('entity.bones', body);
          if (typeof x === 'number') return { index: x, ...(v.byIndex || {}) };
          if (!v.bones.length) throw new GtaError(`This ${v.kind} has no bone named "${x}". entity.bones() tries the names the game uses for a ${v.kind}.`);
          return v.bones[0];
        },
      },
    },
  };
}

// The sim checks fail if degrees reach the attach native unconverted (the simulator answers GET_ENTITY_ROTATION in
// degrees from the radians it was sent), or if a part is left unattached. The game checks report what took effect.
export const checks = [
  { name: 'attachTo speaks degrees', changes: true, in: ['sim'],
    code: 'const car = await spawn.vehicle("emerus", { inside: false }); const p = await car.pos(); const box = await spawn.model("mint_am_junction_box", { at: [p[0] + 3, p[1], p[2]] }); const r = await box.attachTo(car, { offset: [0, -1, 1.5], rot: [10, 0, 90] }); const att = await box.attachments(); log(r); await box.delete(); await car.delete(); return r.state === "verified" && r.attached && r.toParent && Math.abs(r.worldRotDeg[0] - 10) < 0.5 && Math.abs(r.worldRotDeg[2] % 360 - 90) < 0.5 && r.posOk === true && att.value.attached === true' },
  { name: 'attachTo takes radians only when told', changes: true, in: ['sim'],
    code: 'const car = await spawn.vehicle("emerus", { inside: false }); const p = await car.pos(); const box = await spawn.model("mint_am_junction_box", { at: [p[0] + 3, p[1], p[2]] }); const r = await box.attachTo(car, { rotRad: [0, 0, Math.PI / 2], offset: [0, 0, 1] }); let both = ""; try { await box.attachTo(car, { rot: [0, 0, 90], rotRad: [0, 0, 1] }) } catch (e) { both = e.message } await box.delete(); await car.delete(); log(r.worldRotDeg); return r.state === "verified" && Math.abs(r.worldRotDeg[2] % 360 - 90) < 0.5 && /one of/.test(both)' },
  { name: 'an assembly is built, attached, read back and deleted as one', changes: true, in: ['sim'],
    code: 'const a = await prefab.build({ name: "verify-float", heading: 0, root: { vehicle: "emerus", hidden: true }, parts: [ { name: "tower", model: "mint_am_junction_box", scale: 0.5, alpha: 150, tint: 3, against: "top", children: [{ name: "cap", model: "mint_am_junction_box", offset: [0, 0, 1], rot: [0, 0, 45] }] }, { name: "pod", model: "mint_am_junction_box", ring: { count: 3, radius: 2 }, collision: false } ] }); const r = a.report; log(r.state, r.reason, r.made, r.attached); const unattached = r.parts.filter(p => p.parent && !(p.attach && p.attach.attached && p.attach.toParent)); const cap = r.parts.find(p => p.name === "cap"); const tower = r.parts.find(p => p.name === "tower"); const listed = (await prefab.list()).some(x => x.name === "verify-float"); const got = await prefab.get("verify-float"); const del = await a.delete({ includeRoot: true }); return r.made === 6 && r.attached === 5 && unattached.length === 0 && Math.abs(cap.attach.worldRotDeg[2] % 360 - 45) < 0.5 && tower.settings.alpha.confirmed === true && tower.settings.tint.confirmed === true && tower.settings.scale.confirmed === null && r.state === "partial" && listed && Object.keys(got.parts).length === 6 && del.state === "verified" && !(await a.root.exists())' },
  { name: 'an assembly part changes alone; clone and hide', changes: true, in: ['sim'],
    code: 'const p = await me.pos(); const a = await prefab.build({ name: "verify-kit", at: [p[0] + 6, p[1], p[2]], parts: [{ name: "box", model: "mint_am_junction_box", offset: [0, 0, 1] }, { name: "stack", model: "mint_am_junction_box", stack: { count: 3 } }] }); const changed = await a.set("box", { alpha: 60, rot: [0, 0, 30] }); const c = await a.clone([p[0] + 12, p[1], p[2]], { name: "verify-kit-2" }); const hid = await c.hide(); const seen = await c.part("box").$.IS_ENTITY_VISIBLE(); const root = a.report.parts[0]; await a.delete(); await c.delete(); log(changed.state, c.report.state, hid.state); return a.report.made === 5 && changed.settings.alpha.confirmed === true && changed.attach.toParent && Math.abs(changed.attach.worldRotDeg[2] % 360 - 30) < 0.5 && c.report.made === 5 && hid.state === "verified" && seen === false && root.kind === "anchor"' },
  { name: 'a bad tree is refused before anything is spawned', in: ['sim'],
    code: 'const before = (await prefab.list()).length; const errs = []; const loop = { model: "mint_am_junction_box" }; loop.children = [loop]; for (const spec of [{ parts: [{ model: "" }] }, { parts: [loop] }, { parts: [{ model: "mint_am_junction_box", rotation: [0, 0, 90] }] }, { parts: [{ model: "mint_am_junction_box", against: "up" }] }]) { try { await prefab.build(spec); errs.push("built") } catch (e) { errs.push(e.message) } } let bone = ""; const car = await spawn.vehicle("emerus", { inside: false }); try { await prefab.build({ root: car, parts: [{ model: "mint_am_junction_box", bone: "no_such_bone" }] }) } catch (e) { bone = e.message } await car.delete(); log(errs, bone); return /"model" is required/.test(errs[0]) && /contains itself/.test(errs[1]) && /no field "rotation"/.test(errs[2]) && /against is/.test(errs[3]) && /no bone named/.test(bone) && (await prefab.list()).length === before' },
  { name: 'entity controls and bones read back', changes: true, in: ['sim'],
    code: 'const car = await spawn.vehicle("emerus", { inside: false }); const p = await car.pos(); const box = await spawn.model("mint_am_junction_box", { at: [p[0] + 3, p[1], p[2]] }); const a = await box.appearance({ scale: 1.5, alpha: 100, collision: false, tint: 5, lights: "pink" }); let vt = ""; try { await car.tint(4) } catch (e) { vt = e.message } const b = await car.bones(); const chassis = await car.bone("chassis"); let none = ""; try { await box.bone("chassis") } catch (e) { none = e.message } const alpha = await box.alpha(); await box.resetAlpha(); const back = await box.alpha(); await box.delete(); await car.delete(); log(a.state, vt, b.bones.length); return a.state === "partial" && a.settings.alpha.confirmed && a.settings.collision.confirmed && a.settings.tint.confirmed && a.settings.scale.confirmed === null && a.settings.lights.confirmed === null && /tint did not take/.test(vt) && b.bones.some(x => x.name === "chassis") && chassis.index >= 0 && chassis.pos.length === 3 && /no bone named/.test(none) && alpha === 100 && back === 255' },
  // ---- in the game: these report what took effect; they pass when the calls ran, and the log says which held ----
  { name: 'glow hangs a coloured lamp on each copy, and a scale of 2 is refused', changes: true, in: ['sim'],
    code: 'const p = await me.pos(); let refused = ""; try { await prefab.build({ parts: [{ model: "prop_am_flag_cone_castle_01a", scale: 2 }] }) } catch (e) { refused = e.message } const a = await prefab.build({ name: "verify-glow", at: [p[0] + 6, p[1], p[2]], parts: [{ name: "pole", model: "prop_am_flag_cone_castle_01a", ring: { count: 2, radius: 1 }, glow: "pink" }] }); const names = Object.keys(a.parts); const lamp = a.report.parts.find(x => x.name === "pole_1_glow"); await a.delete(); log(refused, names, JSON.stringify(lamp.settings.lights)); return /under 2/.test(refused) && names.includes("pole_1_glow") && names.includes("pole_2_glow") && lamp.settings.lights.sent[0] === 1 && lamp.settings.lights.sent[1] === 0 && lamp.settings.lights.sent[2] === 0.5' },
  { name: 'deleting an assembly\'s root takes its parts along by their ledger tags, also when the addon forgot it', changes: true, in: ['sim', 'game'],
    code: 'const p = await me.pos(); const a = await prefab.build({ name: "verify-tags", at: [p[0] + 8, p[1], p[2]], root: { vehicle: "emerus" }, parts: [{ name: "box", model: "prop_am_con_crate_01a", against: "top", children: [{ name: "cone", model: "prop_am_flag_cone_castle_01a", against: "top", scale: 0.5 }] }, { name: "lamp", model: "mint_light_hangingbulb_01b", against: "front", lights: "red", collision: false }] }); const rootId = a.report.parts[0].id; const tagged = await world.find({ tag: "root:" + rootId }); const f = await prefab.forget(a.id); const listed = (await prefab.list()).some(x => x.assembly === a.id); await a.root.delete(); let left = -1; for (let i = 0; i < 20; i++) { await sleep(250); left = (await world.find({ tag: "assembly:" + a.id })).length; if (left === 0) break; } log("tagged", tagged.length, tagged.map(e => e.tags.filter(t => /^(part|parent|root):/.test(t)).join(" ")), "forgotten", f.forgotten, "listed after forget", listed, "left after root deleted", left); return tagged.length === 3 && f.forgotten && !listed && left === 0' },
  { name: 'walls make a closed box, unknown models go to the game, and a refused part says why', changes: true, in: ['sim'],
    code: 'const p = await me.pos(); const a = await prefab.build({ name: "verify-walls", at: [p[0] + 8, p[1], p[2]], root: { vehicle: "emerus" }, parts: [{ name: "w", model: "td_resi_wall_windows_a_3", scale: 0.2, walls: true }, { name: "odd", model: "no_such_model_xyz_w8" }] }); const r = a.report; const walls = r.parts.filter(x => /^w_/.test(x.name)); const odd = r.parts.find(x => x.name === "odd"); const turns = Object.fromEntries(walls.map(x => [x.name, x.attach && x.attach.rotDeg && x.attach.rotDeg[2]])); await a.delete({ includeRoot: true }); log(JSON.stringify(turns), (r.problems || []).join(" | "), odd && (odd.error || odd.made)); return walls.length === 4 && turns.w_front === 0 && turns.w_back === 180 && turns.w_left === 90 && turns.w_right === -90 && (r.problems || []).some(x => /not in the knowledge base/.test(x))' },
  // Each is put in a clear direction from the player (rays 20 m out at 1 m and 3 m), and pictured from the player's side:
  // shot's angleDeg counts from the target's own heading (0 = in front of it), so 180 is between it and the player.
  { name: 'game: which controls work on a prop, a glass facade, a vehicle and a lamp', changes: true, in: ['game'],
    code: 'const me0 = await me.pos(); const h0 = await me.heading(); let hd = null; for (let k = 0; k < 12 && hd === null; k++) { const c = (h0 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 30 + 360) % 360, r = c * Math.PI / 180; let ok = true; for (const dz of [1, 3]) if ((await world.raycast([me0[0], me0[1], me0[2] + dz], [me0[0] - Math.sin(r) * 20, me0[1] + Math.cos(r) * 20, me0[2] + dz], { ignore: me })).hit) ok = false; if (ok) hd = c; } if (hd === null) throw new Error("no clear direction 20 m round the player: move somewhere open"); const ahead = d => [me0[0] - Math.sin(hd * Math.PI / 180) * d, me0[1] + Math.cos(hd * Math.PI / 180) * d, me0[2] - 0.4]; const clock = await game.clock(); const out = {}; try { for (const [label, model, kind, d, dist] of [["prop", "prop_am_flag_cone_castle_01a", "object", 6, 5], ["facade", "ds_13_bglass02", "object", 9, 9], ["vehicle", "emerus", "vehicle", 7, 7], ["lamp", "mint_light_hangingbulb_01b", "object", 5, 4]]) { const at = ahead(d); if (kind !== "vehicle") at[2] += 1.2; const e = kind === "vehicle" ? await spawn.vehicle(model, { inside: false, keepPrevious: true, at }) : await spawn.model(model, { at }); try { await e.setPos(at); await e.setHeading(hd); await e.freeze(true); if (label === "lamp") { await game.setClock(23, 0); await sleep(1200); } const before = await shot({ focus: e, distance: dist, height: 1.5, angleDeg: 180 }); const r = await e.appearance(label === "lamp" ? { lights: "pink" } : { ...(kind === "vehicle" ? {} : { scale: 0.5 }), alpha: 120, tint: 3 }); await sleep(600); const after = await shot({ focus: e, distance: dist, height: 1.5, angleDeg: 180 }); const c = await e.appearance({ collision: false }); out[label] = { model, state: r.state, settings: Object.fromEntries(Object.entries(r.settings).map(([k, v]) => [k, [v.confirmed, v.read ?? v.sent]])), collisionOff: c.settings.collision.read === false, focus: [before && before.focusVerified, after && after.focusVerified] }; } finally { await e.delete(); if (label === "lamp") await game.setClock(clock.hours, clock.minutes); } } } finally { await game.setClock(clock.hours, clock.minutes).catch(() => {}); } log(JSON.stringify(out)); log("pairs of pictures, before / after: prop and facade scale 0.5 (read back by a probe from above on the upright cone), alpha 120, tint 3 (glass and cone look the same at every tint); the vehicle alpha 120; the lamp pink at night (hot pink: the game shows only saturated light colours)"); return Object.keys(out).length === 4 && out.prop.settings.alpha[1] === 120' },
  { name: 'game: attach rotation, offset frame, flags and a scaled parent', changes: true, in: ['game'],
    code: 'const me0 = await me.pos(); const h0 = await me.heading(); let hd = null; for (let k = 0; k < 12 && hd === null; k++) { const c = (h0 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 30 + 360) % 360, r = c * Math.PI / 180; let ok = true; for (const dz of [1, 3]) if ((await world.raycast([me0[0], me0[1], me0[2] + dz], [me0[0] - Math.sin(r) * 20, me0[1] + Math.cos(r) * 20, me0[2] + dz], { ignore: me })).hit) ok = false; if (ok) hd = c; } if (hd === null) throw new Error("no clear direction 20 m round the player: move somewhere open"); const ahead = d => [me0[0] - Math.sin(hd * Math.PI / 180) * d, me0[1] + Math.cos(hd * Math.PI / 180) * d, me0[2] - 0.4]; const at = ahead(8); const car = await spawn.vehicle("emerus", { inside: false, keepPrevious: true, at }); const box = await spawn.model("prop_am_flag_cone_castle_01a", { at: ahead(5) }); const crate = await spawn.model("prop_am_con_crate_01a", { at: ahead(4) }); const results = []; try { await car.setHeading(hd); await car.freeze(true); for (const opts of [{ rot: [0, 0, 90], offset: [1, 0, 1] }, { rot: [30, 0, 0], offset: [0, 2, 1] }, { bone: "chassis", offset: [0, 0, 1.5] }, { collision: true, offset: [0, 0, 1.5] }, { softPinning: true, offset: [0, 0, 1.5] }, { fixedRot: true, rot: [0, 0, 45], offset: [0, 0, 1.5] }]) { try { const r = await box.attachTo(car, opts); results.push({ opts, state: r.state, attached: r.attached, worldRotDeg: r.worldRotDeg, posErrorM: r.posErrorM, collisionDisabled: await box.$.GET_ENTITY_COLLISION_DISABLED() }); } catch (e) { results.push({ opts, error: e.message }) } if (results.length === 1) await shot({ focus: car, distance: 6, height: 2, angleDeg: 180 }); await box.detach().catch(() => {}); } await crate.appearance({ scale: 1.5 }); await crate.attachTo(car, { offset: [0, 0, 1.2] }); const kid = await box.attachTo(crate, { offset: [0, 1, 1] }); const pk = await box.pos(), pc = await crate.pos(); results.push({ onScaledParent: [pk[0] - pc[0], pk[1] - pc[1], pk[2] - pc[2]].map(x => +x.toFixed(2)), asked: [0, 1, 1], posErrorM: kid.posErrorM }); await shot({ focus: car, distance: 6, height: 2, angleDeg: 180 }); } finally { await box.delete(); await crate.delete(); await car.delete(); } log("expect worldRotDeg z = 90 in the first and x = 30 in the second; fixedRot keeps the car\'s rotation, not 45; on the crate at scale 1.5 the game hangs the cone 1.5 times as far as the offset (the scale survives attaching: the last picture)"); log(JSON.stringify(results)); return results.length === 7 && results.some(r => r.attached)' },
  { name: 'game: the owner\'s example, a vehicle made of small buildings', changes: true, in: ['game'],
    code: 'const me0 = await me.pos(); const h0 = await me.heading(); let hd = null; for (let k = 0; k < 12 && hd === null; k++) { const c = (h0 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 30 + 360) % 360, r = c * Math.PI / 180; let ok = true; for (const dz of [1, 3]) if ((await world.raycast([me0[0], me0[1], me0[2] + dz], [me0[0] - Math.sin(r) * 20, me0[1] + Math.cos(r) * 20, me0[2] + dz], { ignore: me })).hit) ok = false; if (ok) hd = c; } if (hd === null) throw new Error("no clear direction 20 m round the player: move somewhere open"); const ahead = d => [me0[0] - Math.sin(hd * Math.PI / 180) * d, me0[1] + Math.cos(hd * Math.PI / 180) * d, me0[2] - 0.4]; const clock = await game.clock(); let a = null; let r = null; try { a = await prefab.build({ name: "verify-pink-car", at: ahead(10), heading: hd, root: { vehicle: "emerus", hidden: true }, parts: [ { name: "block", model: "td_resi_wall_windows_a_3", scale: 0.25, against: "top", tint: 4, glow: "pink" }, { name: "tower", model: "ds_13_bglass02", scale: 0.2, offset: [0.6, 0, 0], against: "top", alpha: 200, glow: "pink" }, { name: "rear", model: "td_resi_wall_windows_b_3", scale: 0.2, against: "back", rot: [0, 0, 180] }, { name: "cones", model: "prop_am_flag_cone_castle_01a", ring: { count: 4, radius: 1.4 }, offset: [0, 0, 0.8], scale: 0.6 } ] }); r = a.report; log(r.state, r.reason); log(JSON.stringify(r.parts.map(p => ({ name: p.name, made: p.made, attached: p.attach && p.attach.attached, posErrorM: p.attach && p.attach.posErrorM, settings: p.settings && Object.fromEntries(Object.entries(p.settings).map(([k, v]) => [k, v.confirmed])) })))); await shot({ focus: a.root, distance: 7, height: 2.5, angleDeg: 150 }); await game.setClock(23, 0); await sleep(1500); await shot({ focus: a.root, distance: 6, height: 2, angleDeg: 200 }); await game.setClock(clock.hours, clock.minutes); await me.enter(a.root, "driver").catch(e => log("enter:", e.message)); log("player seat", await me.seat(), "(a player in a hidden vehicle stays visible)"); await shot({ focus: a.root, distance: 7, height: 2.5, angleDeg: 120 }); } finally { await game.setClock(clock.hours, clock.minutes).catch(() => {}); await me.leave().catch(() => {}); await sleep(1200); if (a) await a.delete({ includeRoot: true }); await me.teleport(me0).catch(() => {}); } log("pictures: day (brick-red block, blue glass tower, cone ring), night (the two glow lamps pink), and the player driving it"); return !!r && r.made >= 10 && r.parts.every(p => !p.attach || p.attach.attached)' },
];
