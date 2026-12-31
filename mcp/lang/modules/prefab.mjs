// Building things out of parts: one call makes a whole contraption (a root and a tree of parts, each scaled, tinted,
// see-through or solid, hung on a bone or a face of its parent), and gives back one Assembly to move, change, copy,
// inspect and delete as a whole. Every control of a single entity has its own call too, and attachTo speaks degrees.
//
// Units, the same at every call here: metres; degrees; offsets and rotations in the parent's frame (+X right,
// +Y forward, +Z up; a rotation is [pitch about X, roll about Y, yaw about Z]). The addon turns degrees into the
// radians ATTACH_ENTITY_TO_ENTITY wants, once, beside the native call (addon/src/engine/tasks_blips_cam.cpp).

import { nearestOf } from '../options.mjs';
import { onOff } from '../onoff.mjs';
import { TURNS, attitude } from '../attitude.mjs';
import { turnOf } from '../../knowledge/fronts.mjs';
const UNITS = 'offset: metres; rot: DEGREES [pitch about X, roll about Y, yaw about Z], applied in the game\'s rotation order 2; both in the parent\'s own frame (the bone\'s when a bone is given): +X right, +Y forward, +Z up';

export const api = [
  { name: 'prefab.build', sig: 'prefab.build({ root: any, parts: list, at, heading = 0, pitch, roll, rot, hold, name, shows: text })', returns: 'Assembly (.id .name .root .parts{name: entity} .report)', tags: ['on the back of', 'out of props', 'turn it into', 'vehicle with something on it', 'prefab', 'assembly', 'build', 'contraption', 'parts', 'attach', 'scale', 'vehicle out of', 'made of', 'construct', 'combine', 'stack', 'ring', 'tint', 'colour', 'color', 'transparent'],
    required: ['id', 'parts'],
    summary: `One call builds a whole thing out of parts and gives it back as one Assembly. pitch, roll or rot tilt the whole of it, hold: true keeps it so (entity.turn). root: an existing entity, or { vehicle | ped | object: model } to spawn, or { anchor: true } (default: an invisible, frozen point to hang parts on); root options: hidden (make the root invisible), inside (a vehicle root: you drive it; report.driver is who the game says sits at the wheel), and every part setting. parts: a tree, each { model, name, kind = "object" | "vehicle" | "ped", offset, rot, bone (a name such as "chassis", or an index), against ("top" | "bottom" | "front" | "back" | "left" | "right": touch that face of the parent's box; offset is added on the other axes), gap (metres), scale (objects only: 1 = own size, up to 20; the collision scales too), sizeM (instead of scale: the longest side in metres, or [right, forward, up] to fit inside), centre ([x, y, z]: where the middle of the part's box comes, instead of offset; a map piece has its origin anywhere, so place it by centre), alpha (0..255), hidden, collision (true / false), tint (the model's own palette index 0..7: a wall's colour; glass ignores it), lights ([r, g, b] or "pink": a lamp's light colour, nothing else), glow ("pink" or [r, g, b]: hangs a lamp lit that colour in front of the part, every copy of a ring or stack: the colour that shows at night on glass or a facade), material ([{ slot, variable, value }]: no visible effect found), children: [parts], ring: { count, radius, startDeg, faceOut = true } (count copies on a circle round the parent, each turned so its own +Y points away from the centre: a wall panel, wide along X, then stands TANGENT to the circle, a polygon; add rot [0, 0, 90] for spokes), stack: { count, gap } (count copies, each on top of the last), walls: true | { faces: ["front", "back", "left", "right"], gap } (a copy against each side face of the parent, turned so its broad side lies along that face and its front faces out: a closed box round the parent; give the panels a scale to fit) }. A model's front is its +Y axis, its right +X, its top +Z; a wall panel (td_resi_wall_windows_*) is wide along X and thin along Y, so with rot [0, 0, 0] it faces the parent's front. against touches the face with the part's box as turned by its rot. ${UNITS}. Everything is checked before anything is spawned (a part inside itself, a bad bone on an existing root, a misspelt field). Models: any object, any building record (a map piece) and any name the knowledge base does not have are passed to the game; report.problems says which were not known or are map pieces. A map piece spawns as an object only while its own part of the map is loaded around the player; prefab.pieces() lists those (live: lo_int1_* pieces spawned at the lowlands, the same piece did not downtown, and 10 of 11 other pieces from all over did not); a refused part costs about 7 s and is reported per part. td_resi_wall_windows_* and the props in facts.query("object") spawn anywhere. The answer reads every part back a few frames later: report.state is "verified" only when every part exists, hangs where it was asked and every setting read back; a part that does not hang as asked has attach.reason (not attached: its parent model takes no children; attached elsewhere; or how far it is from the offset), and report.reason names those parts; a setting that cannot be read back (scale when the probe cannot reach the part; lights on a model without a lamp) is "sent", never "confirmed": look at it. against needs the parent's box (GET_MODEL_DIMENSIONS; an anchor root is a 0.13 m box). A player inside a hidden root stays visible. Parts are spawned one per frame. The ledger tags every part "assembly:<id>", "part:<name>", "root:<root id>", "parent:<part>" (world.find({ tag: "assembly:asm3" }) lists them), and those tags outlive a reload of the plugins: deleting the root in any way (assembly.delete({ includeRoot = false }), entity.delete, the game removing it) deletes its parts within about half a second, also after a reload, and after a reload prefab.list() / prefab.get() still find the assembly (restored: true; such an assembly can be changed and deleted but not cloned). A restart of the game removes everything.`,
    example: 'const car = await prefab.build({ root: { vehicle: "emerus", hidden: true, inside: true }, parts: [{ name: "tower", model: "td_resi_wall_windows_a_3", scale: 0.3, against: "top", glow: "pink", tint: 4 }, { name: "pods", model: "mint_am_junction_box", ring: { count: 4, radius: 1.2 }, scale: 1.9 }] }); log(car.report); await car.set("tower", { tint: 2 }); return car' },
  { name: 'prefab.car', sig: 'prefab.car({ body: any, cabin: any, base = "emerus", at, heading, pitch, roll, rot, hold, lengthM = 5, windows: colour, inside = false, wheel: any, name } = {})', returns: 'Assembly (.root is the hidden vehicle, .parts the buildings and the wheels; .report.windows by part, .report.driver)',
    tags: ['car made of', 'car out of', 'car out of buildings', 'made of buildings', 'building car', 'drivable', 'scaled-down', 'miniature', 'pink windows', 'house on wheels', 'vehicle out of'], changes: 'spawns a car made of other things', required: ['id', 'parts'],
    summary: 'A car you can drive that is made of buildings: a hidden vehicle carries them and drives. Without body and cabin, near [-2548, -3213] (Lowlands), it has the shape of a car: seven copies of a yellow shop are hood, middle and boot with their doors and windows along both sides and the tail, the tiled roof of an apartment block is the lid of hood and boot, a glass skylight is the cabin with a sloping windscreen, and vents, wall lamps and red lamps make nose and tail (parts hood_left, hood_right, body_*, boot_*, tail, lids, cabin, headlamp_*, taillamp_*, grille_1..3, mirror_*, wheel_*). Elsewhere, or with your own body and cabin (any two models, prefab.pieces lists buildings), it is simpler: a long low piece with a shorter one on top, set by the middle of their boxes; the cabin is let down onto the roof where the shape of that roof is known (else report.problems says it stands on the box). lengthM: metres, 5 fits the default vehicle. wheel: a wheel model with its outer face on its left side (-X), which is how the wheel props of the game are made. windows: a colour for all glass (this copy only): a name is taken a little lighter, as tinted glass, [r, g, b] exactly; on a building not pictured before report.reason says that the colour may not show and where buildings are that do show it. inside: true puts the player at the wheel. report says what was read back; look at it with shot({ focus: car.root }).',
    example: 'const car = await prefab.car({ windows: "pink", inside: true }); await shot({ focus: car.root, distance: 7, height: 1.6, angleDeg: 35 }); return car.report' },
  { name: 'prefab.pieces', sig: 'prefab.pieces({ glass: true, words, minM = 0, maxM, minWidthM = 0, longness: [lo, hi], tallness: [lo, hi], limit = 40 } = {})', returns: '{ here, asked, pieces: [{ model, area, longM, wideM, heightM, longness, tallness, glass, longAxis }] }',
    tags: ['buildings around me', 'building models', 'which buildings', 'map pieces', 'spawn a building', 'house', 'miniature', 'small buildings', 'nearby buildings'], required: ['pieces'],
    summary: 'Which pieces of the map (whole buildings, walls, roofs) the game can make as an object where the player is now. A map piece can only be made while its part of the map is loaded; this asks the game about all of them at once (about 3 s), where one refused spawn costs 7 s. longness is length over width, tallness height over width: a car body is about 3 long and 0.5 tall, a cabin 1.7 long. glass: the number of glass materials (windows that take a colour); longAxis: which of the model\'s own axes is the long one. Then prefab.build with sizeM and centre.',
    example: 'const { pieces } = await prefab.pieces({ glass: true, minWidthM: 6, maxM: 60 }); return pieces.slice(0, 10)' },
  { name: 'Assembly', sig: 'Assembly: .id .name .root .parts .part(name) .report  .move(pos, headingDeg? | { heading, pitch, roll, rot, hold }) .show() .hide() .set(partName: name, { scale, alpha, hidden: true, collision, tint: number, lights: colour | null, material: list, offset, rot, bone, against: name | null, gap: number }) .clone(at, { heading, pitch, roll, rot, hold, name }) .inspect() .delete({ includeRoot }) | prefab.list() | prefab.get(idOrName)', returns: 'class', tags: ['assembly', 'prefab', 'move', 'clone', 'copy', 'delete', 'hide', 'part', 'change one part'],
    summary: `What prefab.build gives back: one thing. move() moves its root, and the parts follow, tilted too (move(pos, { pitch: 10, hold: true })); root.turn() tilts it where it is; show() / hide() every part (an anchor stays hidden); set(part, changes) changes one named part and reads it back (a placement change re-attaches it; ${UNITS}); clone(at) builds the same again somewhere else, with the parts' settings as they are now; inspect() reads every part again (.parts: the same list as report.parts, as it is now); delete() removes the parts the assembly made (an existing root stays unless includeRoot; deleting the root any other way takes the parts along too). prefab.list() shows every assembly of this game session, also from a later script; prefab.get("name") gives one back as an Assembly.`,
    example: 'const p = await me.pos(), a = await prefab.build({ name: "float", at: [p[0] + 5, p[1], p[2]], parts: [{ name: "crate", model: "prop_am_con_crate_01a" }] }); await a.move([p[0] + 8, p[1], p[2]], 90); const copy = await a.clone([p[0] + 11, p[1], p[2]]); await copy.hide(); return (await prefab.list()).map(x => x.name)' },
  { name: 'Entity.attachTo', sig: 'entity.attachTo(parent, { offset = [0, 0, 0], rot = [0, 0, 0], bone = 0, collision = false, softPinning = false, fixedRot = false, rotRad })', returns: '{ attached, toParent, parent, bone, offset, rotDeg, worldRotDeg, posErrorM, posOk, state }', tags: ['attach', 'attachTo', 'mount', 'stick', 'carry', 'rotation', 'degrees', 'bone', 'offset'],
    summary: `Hangs this entity on another. ${UNITS}. bone: an index (0 or -1 = the root) or a name the parent has ("chassis", "wheel_lf", "skel_head": entity.bones() lists what it has). collision / softPinning / fixedRot are the attach native's flags, named from how the game's scripts set them (the scripts leave all four off in 291 of 319 calls, the default here). Measured in all 16 combinations of the native's four flags, a cone on a frozen crate: none of them changes a thing. The rotation you give always counts, the child turns and tilts with the parent, and it stays solid, whether collision is given or not. For the parent's own direction leave rot at [0, 0, 0]; to let things pass through it, entity.appearance({ collision: false }). On a parent with an object scale the game MULTIPLIES the offset by that scale (offset [0, 1, 1] on a crate at scale 0.5 hangs it at [0, 0.5, 0.5]): divide by the parent's scale, or use prefab.build, which does. The child keeps its own scale. Some models take no children (a lamp would not hang on td_resi_wall_windows_a_3; attached is then false); prefab.build hangs such a part on the grandparent at the same place. The answer is read a frame later: attached, toParent, and, on the root bone, how far the entity is from where the offset says (posErrorM). The degrees are converted once, in the addon; the raw native entity.$.ATTACH_ENTITY_TO_ENTITY takes RADIANS. rotRad instead of rot passes radians you already have (from a native) without converting them yourself.`,
    example: 'const car = await spawn.vehicle("emerus", { inside: false }); const sign = await spawn.model("mint_am_junction_box"); return await sign.attachTo(car, { bone: "chassis", offset: [0, -1.5, 1.2], rot: [0, 0, 90] })' },
  { name: 'Entity.appearance', sig: 'entity.appearance({ scale, alpha, resetAlpha, visible, collision, frozen, tint: number, lights: colour | null, material: list, color })  |  .scale(n) .alpha(n?) .resetAlpha() .visible(on) .collision(on) .tint(i?) .lights([r, g, b] | "pink") .material(slot, variable, [x, y, z])', returns: '{ settings: { name: { asked, read, confirmed } }, state }', tags: ['scale', 'size', 'bigger', 'smaller', 'alpha', 'transparent', 'see-through', 'ghost', 'invisible', 'visible', 'hide', 'collision', 'solid', 'tint', 'colour', 'color', 'recolour', 'material', 'lights', 'pink'],
    summary: 'Every visual and physical control of one entity, applied together and read back a frame later. What each does in the live game (Dec 2026): ' +
      'scale: an OBJECT\'s size factor, above 0, up to 20 (measured at 2, 3 and 5; a crate and a chair at 10 and 20); the collision, the box it is left out of the picture by and the distance it is drawn at grow with it (another prop of the model stays as it is; 1 puts it back), it survives an attachment, and it is read back by a probe from above (an upright object with collision on: read = measured scale; otherwise confirmed: null). Vehicles and peds keep their size (entity.appearance refuses it there). ' +
      'alpha: 0 (invisible) .. 255, read back. visible, collision: read back. ' +
      'tint: a prop\'s OWN palette index 0..7; the getter echoes any index, so "confirmed" only says it was stored. What shows: td_resi_wall_windows_* walls 0-1 cream, 2-3 / 6-7 greens, 4-5 brick red; glass panes (ds_13_bglass02, am_ext_glass_*), neon signs and cones look the same at every index. No palette seen has pink. Vehicles and peds: no tint (a vehicle\'s colour is its paint: the garage calls). ' +
      'lights: [r, g, b] 0..255 or a colour name: the colour of a model\'s LIGHT EMITTERS (lamps, bulbs: facts\' lightSources > 0), not its surfaces; shows at night, and is read back from the lamps themselves (settings.lights.read, one colour per light; entity.settings() reads them at any time). Every colour works, pale ones too. A lamp forgets it when its light switches on at dusk: an assembly sends it again twice a second, a lone entity does not (call .lights() again at night). Proven on mint_light_hangingbulb_01b: magenta, pink, blue, red. ' +
      'material: shader vectors [{ slot, variable, value }]: read back from the entity\'s list of shader variables; most things a script makes have no such list and drop it (confirmed: false), and no variable tried (matDiffuseColor, dirtColor, emissiveMultiplier, slots 0..5) changed anything visible: an experiment, not a colour control. ' +
      'color (or colour): any #rrggbb or colour name on every surface of this one entity, the same as entity.setMaterial({ color }): settings.color.perShader says per shader exact, nearest or not possible and why; entity.restoreMaterials() takes it off. ' +
      'Each setting answers { asked, read, confirmed }: confirmed true / false when it was read back, null when the game cannot say: then look at it (shot()). ' +
      'A player sitting in a vehicle that is hidden (alpha 0 or visible false) stays visible, sitting in the air.',
    example: 'const [glass] = await facts.query("object", { query: "glass", limit: 1 }); const p = await me.pos(); const g = await spawn.model(glass.name, { at: [p[0] + 5, p[1], p[2]] }); return await g.appearance({ scale: 0.5, alpha: 120 })' },
  { name: 'Entity.bones', sig: 'entity.bones(names?)  |  entity.bone(nameOrIndex)', returns: '{ bones: [{ name, index, pos, from? }], missing: [names], state } | { name, index, pos, from? }', tags: ['bone', 'bones', 'skeleton', 'chassis', 'wheel', 'hand', 'attach point'],
    summary: 'An entity\'s bones by name. The skeleton of a prop is often not alive (yet) in the game, which then has no place for its bones: such a bone has from: "files" (where the model has it at rest) or pos: null, and state is partial. How: GET_ENTITY_BONE_INDEX_BY_NAME (the name is hashed, as the game\'s scripts do) and each bone\'s world position (metres). This game build has no native that lists every bone, so with no names it tries the names the game\'s own scripts look up for that kind of entity (a vehicle: chassis, wheel_lf, bonnet, boot, exhaust...; a ped: skel_head, ph_r_hand...) plus the bone and part names the knowledge base has for the model (from the game\'s files, where it has them), and says which were found. bones(["name", ...]) or bones({ names }) tries your own; bone(x) gives one, or throws when the entity has no such bone. Live: the CR5013 crawler crane has chassis, bodyshell, base_mover, auxlight_fs, handle_dside_f, siren_roof_round_1 and the usual body bones, and NO hook, boom, jib, cable, rope, winch or misc_* bone of the 50 names tried: its hook is not addressable; hang things under it by offset from the chassis (it then does not follow the boom).',
    example: 'const car = await spawn.vehicle("emerus", { inside: false }); const b = await car.bones(); return b.bones.map(x => x.name)' },
];

const COLOURS = {
  pink: [255, 105, 180], hotpink: [255, 20, 147], red: [255, 0, 0], orange: [255, 140, 0], yellow: [255, 220, 0], green: [0, 200, 0],
  cyan: [0, 255, 255], blue: [0, 80, 255], purple: [150, 0, 255], magenta: [255, 0, 255], white: [255, 255, 255], black: [0, 0, 0],
};
const SIDES = ['top', 'bottom', 'front', 'back', 'left', 'right'];
const PART_KEYS = ['name', 'model', 'kind', 'offset', 'rot', 'rotDeg', 'bone', 'against', 'gap', 'scale', 'alpha', 'resetAlpha', 'hidden', 'visible', 'collision', 'frozen',
  'tint', 'lights', 'glow', 'material', 'children', 'ring', 'stack', 'walls', 'centre', 'sizeM', 'attachCollision', 'softPinning', 'fixedRot', 'rotOrder'];
// A lamp whose light colour the game does change (live, at night: _SET_LIGHTS_COLOR_FOR_ENTITY turned it magenta).
const GLOW_MODEL = 'mint_light_hangingbulb_01b';
// Buildings pictured at car size from four corners: closed, with windows on their sides that take a colour. The number is how
// far to turn one so that its closed side is at the driver (an open balcony shows who sits inside) and its front ahead.
// boards: the shaders of boarded-up windows, on nothing else of the building, that take the windows' colour too.
// roof and feet are from the models' own geometry (the game's files), as shares of the model's box with the car's front ahead:
// the roof's height across the car, [from the middle, height], and the points of the cabin's outer walls that hang highest over
// it, [from the middle, height of the wall's foot]. A gable is lower at its sides than the top of its box says.
const GABLE = [[-0.4, 0.872], [-0.06, 0.978], [0.4, 0.847]];
const GOOD_BODY = { tw2_05_apartment_02: { turn: 180, roof: GABLE, boards: [24] }, tw2_05_apartment_03: { turn: 180, roof: GABLE }, tw2_05_apartment_01: { turn: 180, roof: GABLE } };
const GOOD_CABIN = {
  tw2_06_building_04: { turn: 180, feet: [[-0.5, 0], [0.404, 0.148], [0.5, 0]] },
  tw2_06_building_19: { turn: 0, feet: [[-0.5, 0], [0.42, 0.208], [0.454, 0.123]] },
  tw2_05_house_05: { turn: 0, feet: [[-0.4, 0], [0.36, 0.157], [0.443, 0.117]] },
};
export const SHAPES = { body: GOOD_BODY, cabin: GOOD_CABIN };
// The car nobody has to be told is one. Its hood, middle and boot are each a yellow shop with a flat roof, a third of a car
// long: two copies each, turned back to back and 0.1 m apart, so that both sides show the shop's front with its door and
// windows and never its blank wall. One more faces backwards. A long apartment block stands inside all of them, and its tiled
// roof comes out before and behind the cabin as the lids of hood and boot. The cabin is a skylight with a hipped roof: glass
// leaning in on all four sides, with bars between, as a windscreen, side windows and a rear window. Lamps, louvres and mirrors
// are wall lamps and vents of buildings. The nose is the shop's blank wall, so that front and rear differ.
// Metres in the frame of a car whose axles are at y 1.06 and -1.62, their middle at MIDDLE and the hubs at height HUB; +Y ahead, +Z up.
const SHOP = 'tw2_12_structure06', BLOCK = 'tw2_08_resident_08', SKYLIGHT = 'prop_am_skylight_03a', LAMP = 'prop_am_walllight_13a', LOUVRE = 'prop_am_vent_wall_07a', MIRROR = 'prop_am_walllight_06a';
const MIDDLE = -0.28, HUB = 0.049, sides = [['left', -1], ['right', 1]];
export const CAR = [
  ...[['hood', 1.57], ['body', 0], ['boot', -1.57]].flatMap(([n, y]) => sides.map(([side, k]) => ({ name: `${n}_${side}`, model: SHOP, scale: k < 0 ? 0.104 : 0.1039, rot: [0, 0, k * 90], centre: [k * 0.05, y, 0.2] }))),
  { name: 'tail', model: SHOP, scale: 0.104, rot: [0, 0, 0], centre: [0, -1.67, 0.198] },
  { name: 'lids', model: BLOCK, scale: 0.0895, rot: [0, 0, 90], centre: [0, 0, 0.265] },
  { name: 'cabin', model: SKYLIGHT, scale: 0.98, centre: [0, -0.32, 0.81] },
  ...sides.map(([side, k]) => ({ name: `headlamp_${side}`, model: LAMP, scale: 1.35, rot: [0, 0, 180], centre: [k * 0.64, 2.42, 0.3] })),
  ...sides.map(([side, k]) => ({ name: `taillamp_${side}`, model: LAMP, scale: 1.1, centre: [k * 0.69, -2.57, 0.35] })),
  ...[1, 2, 3].map(i => ({ name: `grille_${i}`, model: LOUVRE, scale: 0.33, rot: [0, 0, 180], centre: [(i - 2) * 0.33, 2.42, 0.28] })),
  ...sides.map(([side, k]) => ({ name: `mirror_${side}`, model: MIRROR, scale: 0.38, centre: [k * 0.95, 0.88, 0.6] })),
];
// The shaders that are glass by their looks and not by their name.
const PANES = { [SKYLIGHT]: [0] };
// How high the underside of the cabin's box comes above the underside of the body's, so that no outer wall of the cabin hangs
// over the roof. body and cabin: { wide, tall } in metres. Without a roof line the roof is taken to be flat, at the top of the box.
export function cabinHeight(body, cabin, roof = [[-0.5, 1], [0.5, 1]], feet = [[-0.5, 0], [0.5, 0]]) {
  const at = x => { let i = 1; while (i < roof.length - 1 && x > roof[i][0]) i++; const [a, b] = [roof[i - 1], roof[i]]; return a[1] + (x - a[0]) / (b[0] - a[0]) * (b[1] - a[1]); };
  return Math.min(...feet.map(([x, z]) => at(x * cabin.wide / body.wide) * body.tall - z * cabin.tall)) - 0.01;
}
const ROOT_KEYS = ['entity', 'vehicle', 'ped', 'object', 'anchor', 'kind', 'model', 'name', 'hidden', 'visible', 'inside', 'scale', 'alpha', 'resetAlpha', 'collision', 'frozen', 'tint', 'lights', 'material'];

// A vector turned the way the game turns an attached part: roll about Y, then pitch about X, then yaw about Z. As a size
// (whole = true) it gives the box round the turned box.
function turned([x, y, z], [rx, ry, rz], whole = false) {
  const [a, b, c] = [rx, ry, rz].map(d => d * Math.PI / 180), S = Math.sin, C = Math.cos;
  const m = [
    [C(c) * C(b) - S(c) * S(a) * S(b), -S(c) * C(a), C(c) * S(b) + S(c) * S(a) * C(b)],
    [S(c) * C(b) + C(c) * S(a) * S(b), C(c) * C(a), S(c) * S(b) - C(c) * S(a) * C(b)],
    [-C(a) * S(b), S(a), C(a) * C(b)],
  ];
  return m.map(r => (whole ? Math.abs(r[0] * x) + Math.abs(r[1] * y) + Math.abs(r[2] * z) : r[0] * x + r[1] * y + r[2] * z));
}

export function install(ctx) {
  const { E, req, handleOf, GtaError, round, Entity, Ped, Vehicle, me, point, vec, call1, calls, log, files } = ctx;
  // The game answers an entity's rotation in radians, the simulator in degrees; worldRotDeg is degrees everywhere.
  const inDegrees = v => {
    if (!v || typeof v !== 'object' || ctx.s?.h?.simulator) return v;
    if (Array.isArray(v)) return v.map(inDegrees);
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'worldRotDeg' ? x.map(r => round(r * 180 / Math.PI, 2)) : inDegrees(x)]));
  };

  // The envelope as a value: throws on failed / unsupported / refused, keeps state, warnings and reason.
  const ask = async (name, params, opts) => {
    const r = await req(name, params, opts);
    if (r && (r.state === 'unsupported' || r.state === 'failed' || r.state === 'refused' || r.state === 'timed_out' || r.ok === false))
      throw new GtaError(`${name}: ${r.state || 'failed'}${r.reason ? ' - ' + r.reason : ''}`);
    const v = r && r.value !== undefined ? inDegrees(r.value) : {};
    // ok stays, as attachTo answered with the raw envelope before, and callers read .ok.
    return { ...v, ok: true, state: r.state, ...(r.reason ? { reason: r.reason } : {}), ...(r.warnings && r.warnings.length ? { warnings: r.warnings } : {}) };
  };
  // What the knowledge base has on the model of an entity, with its skeleton from the game's files.
  const recordOf = async e => {
    const K = await E.know(), key = await e.model().catch(() => null), name = key != null && files && files.modelName ? files.modelName(key) : null;
    return K && name && (K.get('vehicle', name) || K.get('object', name) || K.get('building', name) || K.get('ped', name)) || null;
  };
  // The game answers [0, 0, 0] for every bone of a prop, the root too, until its skeleton has come alive: under a second for
  // some that are in view, never for others. Such an answer is no place: the files say where the bone is in the model.
  const placeBones = async (e, v, bones) => {
    const dead = bones.filter(b => b.pos && b.pos.every(x => x === 0));
    if (!dead.length || Math.hypot(...await e.pos()) < 5) return v;
    const rec = await recordOf(e), own = b => (rec?.bones || []).find((r, i) => Array.isArray(r) && (b.name ? r[0].toLowerCase() === b.name.toLowerCase() : i === b.index));
    const known = dead.map(b => [b, own(b)]).filter(([, r]) => r), at = known.length ? await calls(known.map(([, r]) => ({ name: 'GET_OFFSET_FROM_ENTITY_IN_WORLD_COORDS', args: [e, r.slice(2, 5)] }))) : [];
    for (const b of dead) { b.pos = null; b.from = 'none'; }
    known.forEach(([b], i) => { b.pos = vec(at[i]).map(x => round(x, 3)); b.from = 'files'; });
    const lost = dead.length - known.length;
    v.state = 'partial';
    v.warnings = [...(v.warnings || []), `the game gives no place for ${dead.length} bone(s): the skeleton of this thing is not alive (yet). ${known.length ? 'from: "files" is where the model has the bone at rest, at its own size: a door that stands open or a part that moved is not seen. ' : ''}${lost ? lost + ' are not on file either: pos is null. ' : ''}`.trim()];
    return v;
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
      if (!(out.scale > 0) || out.scale > 20) throw new GtaError(`${where}: scale ${p.scale} - an object's scale is above 0 and at most 20. For something bigger, use a bigger model (facts.query("object", { query, minHeight })).`);
    }
    if (p.alpha !== undefined) out.alpha = Number(p.alpha);
    if (p.resetAlpha !== undefined && onOff(p.resetAlpha, `${where}: resetAlpha`, GtaError)) out.resetAlpha = true;
    if (p.hidden !== undefined) out.visible = !onOff(p.hidden, `${where}: hidden`, GtaError);
    if (p.visible !== undefined) out.visible = onOff(p.visible, `${where}: visible`, GtaError);
    if (p.collision !== undefined) out.collision = onOff(p.collision, `${where}: collision`, GtaError);
    if (p.frozen !== undefined) out.frozen = onOff(p.frozen, `${where}: frozen`, GtaError);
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

  // The model's own box, before anything is spawned. The game has it for every prop, and for a map piece only while its part
  // of the map is loaded: a box of zeros is a piece it cannot make here.
  const boxOf = async (model, where) => {
    let asked = false;
    // A model the game has but has not loaded yet has a box of zeros too (a skylight, a second after a teleport): it is asked
    // for and given a few seconds. IS_MODEL_IN_CDIMAGE says at once when there is nothing to wait for.
    let lo, hi;
    for (const start = Date.now(); ; await new Promise(r => setTimeout(r, 100))) {
      const [r, known] = await calls([{ name: 'GET_MODEL_DIMENSIONS', args: [model, { buf: 32 }, { buf: 32 }] }, { name: 'IS_MODEL_IN_CDIMAGE', args: [model] }]);
      const f = i => (r && r.bufs && r.bufs[i] ? r.bufs[i].floats.slice(0, 3) : [0, 0, 0]);
      lo = f(0); hi = f(1);
      if (hi.some((x, i) => x - lo[i] > 0.001)) { if (asked) await calls([{ name: 'SET_MODEL_AS_NO_LONGER_NEEDED', args: [model] }]); break; }
      if (!known || Date.now() - start > 6000) break;
      if (!asked) { asked = true; await calls([{ name: 'REQUEST_MODEL', args: [model, false] }]); }
    }
    if (!hi.some((x, i) => x - lo[i] > 0.001)) throw new GtaError(`${where}: the game does not have "${model}" here, so sizeM and centre cannot be worked out. A map piece can be made only near where it stands: prefab.pieces() lists the ones that can be made here now.`);
    return { size: hi.map((x, i) => x - lo[i]), centre: hi.map((x, i) => (x + lo[i]) / 2) };
  };
  // sizeM: the scale that makes the longest side that long. centre: where the middle of the box comes, instead of the
  // model's origin, which on a map piece can be anywhere, also far outside it.
  const placeByBox = async (p, base, kind, where) => {
    if (kind !== 'object') throw new GtaError(`${where}: sizeM and centre are for objects; a ${kind} has its own size and stands on its origin.`);
    const box = await boxOf(base.model, where);
    if (p.sizeM !== undefined) {
      if (p.scale !== undefined) throw new GtaError(`${where}: give scale or sizeM, not both.`);
      const want = [].concat(p.sizeM);
      if (!want.every(x => Number.isFinite(x) && x > 0) || ![1, 3].includes(want.length)) throw new GtaError(`${where}: sizeM is the longest side in metres, or [right, forward, up]: the largest size that fits inside that.`);
      const t = turned(box.size, base.rotDeg || [0, 0, 0], true);
      base.scale = Math.floor(1e4 * (want.length === 1 ? want[0] / Math.max(...box.size) : Math.min(...want.map((x, i) => x / t[i])))) / 1e4;
      if (!(base.scale > 0) || base.scale > 20) throw new GtaError(`${where}: "${base.model}" is ${box.size.map(x => round(x, 2)).join(' x ')} m, so sizeM ${JSON.stringify(p.sizeM)} needs scale ${base.scale}; a scale is above 0 and at most 20. Take a model nearer that size.`);
    }
    if (p.centre !== undefined) {
      if (p.offset !== undefined || p.against !== undefined || p.walls || p.ring || p.stack) throw new GtaError(`${where}: centre says where the part goes by itself: leave out offset, against, ring, stack and walls.`);
      const c = turned(box.centre.map(x => x * (base.scale ?? 1)), base.rotDeg || [0, 0, 0]);
      base.offset = v3(p.centre, where, 'centre').map((x, i) => round(x - c[i], 4));
    }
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
      if (p.against !== undefined && !SIDES.includes(p.against)) throw new GtaError(`${where}: against is "top", "bottom", "front", "back", "left" or "right".`);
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
      if (p.sizeM !== undefined || p.centre !== undefined) await placeByBox(p, base, kind, where);
      const name = p.name ? String(p.name) : null;
      const kids = async suffix => (await expand(p.children, `${where}.children`, seen, count)).map(k => rename(k, suffix));
      if (p.walls) {
        // A wall round the parent: a copy against each side face, turned so its broad face is parallel to that side and
        // its front (its +Y side where none is known) faces out. A model is taken to be flat across its Y axis (a wall panel: wide along X, thin along
        // Y, as td_resi_wall_windows_* are); one that is thinner along X (facts: widthM < lengthM) is turned 90 more.
        const w = p.walls === true ? {} : p.walls;
        const faces = w.faces || ['front', 'back', 'left', 'right'];
        const bad = faces.filter(f => !['front', 'back', 'left', 'right'].includes(f));
        if (bad.length) throw new GtaError(`${where}: walls.faces are "front", "back", "left", "right"; not ${bad.join(', ')}.`);
        const K = await E.know();
        const rec = K && (K.get('object', base.model.toLowerCase()) || K.get('building', base.model.toLowerCase()));
        const thin = rec && rec.widthM && rec.lengthM && rec.widthM < rec.lengthM ? 90 : 0, front = base.rotDeg ? 0 : turnOf(base.model);
        // The side that is its front looks out, where that is known and is one of its two broad sides.
        const extra = front && (front % 180 !== 0) === (thin === 90) ? -front : thin;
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
            rotDeg: [r[0], r[1], round(r[2] + (faceOut ? startDeg + 360 * k / n - (base.rotDeg ? 0 : turnOf(base.model)) : 0), 3)], children: await kids(`_${k + 1}`) });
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
    constructor(v) { this._load(v); }
    _load(v) {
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
    async move(pos, way) { return await this.root.setPos(await point(pos), way && typeof way === 'object' ? way : way !== undefined ? { heading: way } : {}); }
    async show() { return await ask('assembly.show', { assembly: this.id, visible: true }); }
    async hide() { return await ask('assembly.show', { assembly: this.id, visible: false }); }
    async set(partName, changes = {}) {
      const where = `${this.name}.set("${partName}")`;
      const known = ['offset', 'rot', 'rotDeg', 'bone', 'against', 'gap', 'scale', 'alpha', 'resetAlpha', 'hidden', 'visible', 'collision', 'frozen', 'tint', 'lights', 'material'];
      const unknown = Object.keys(changes).filter(k => !known.includes(k));
      if (unknown.length) throw new GtaError(`${where}: no field ${unknown.map(k => `"${k}"`).join(', ')}. It takes: ${known.join(', ')}.`);
      // null takes the part away from the side again: it hangs by its offset alone.
      if (changes.against !== undefined && changes.against !== null && !SIDES.includes(changes.against)) throw new GtaError(`${where}: against is "top", "bottom", "front", "back", "left" or "right", or null for none.`);
      if (changes.gap !== undefined && !(typeof changes.gap === 'number' && Number.isFinite(changes.gap))) throw new GtaError(`${where}: gap is a number of metres, got ${JSON.stringify(changes.gap)}.`);
      const body = { assembly: this.id, part: String(partName), ...settingsOf(changes, where),
        ...(changes.offset !== undefined ? { offset: v3(changes.offset, where, 'offset') } : {}),
        ...((changes.rot ?? changes.rotDeg) !== undefined ? { rotDeg: v3(changes.rot ?? changes.rotDeg, where, 'rot') } : {}),
        ...(changes.bone !== undefined ? { bone: changes.bone } : {}),
        ...(changes.against !== undefined ? { against: changes.against ?? '' } : {}), ...(changes.gap !== undefined ? { gap: Number(changes.gap) } : {}) };
      return await ask('assembly.part', body);
    }
    async clone(at, { heading, name, ...way } = {}) {
      const odd = Object.keys(way).filter(k => !TURNS.includes(k)); if (odd.length) throw new GtaError(`${this.name}.clone: unknown option ${odd.join(', ')}. It takes name, ${TURNS.join(', ')}.`);
      const tilt = attitude({ ...(heading !== undefined ? { heading } : {}), ...way }, 'Assembly.clone', GtaError); heading = tilt?.heading ?? heading;
      const v = await ask('assembly.clone', { assembly: this.id, ...(at !== undefined ? { at: await point(at) } : {}), ...(heading !== undefined ? { heading } : {}), ...(name ? { name } : {}) },
        { timeout: 20000 + 1500 * Object.keys(this.parts).length });
      const a = new Assembly(v); if (tilt) await ctx.turning.made(a.root, tilt, 'Assembly.clone', log);
      return a;
    }
    // The addon answers parts as a number and the list beside it; a caller who asks for parts wants the list.
    async inspect() {
      const { partsRead, ...v } = await ask('assembly.get', { assembly: this.id });
      return Array.isArray(partsRead) ? Object.defineProperty({ ...v, count: v.parts, parts: partsRead }, 'partsRead', { value: partsRead }) : v;
    }
    async delete({ includeRoot = false } = {}) { return await ask('assembly.delete', { assembly: this.id, includeRoot }); }
  }

  // Who sits at the wheel of a vehicle root, as the game answers; the player is put there when the first try did not take.
  const driverOf = async vehicle => {
    const mine = await handleOf(me);
    const read = async () => { const d = await call1('GET_PED_IN_VEHICLE_SEAT', vehicle, -1); return d && d.handle ? d.handle : null; };
    let ped = await read(), again = false, reason;
    if (ped !== mine) {
      again = true;
      try { await vehicle.put(me, 'driver'); } catch (e) { reason = e.message; }
      ped = await read();
    }
    return { seat: -1, ped, player: ped === mine, ...(again ? { putAgain: true } : {}), ...(ped === mine ? {} : { reason: reason || (ped ? `ped ${ped} sits there` : 'the seat is empty') }) };
  };

  // The windows of a building are seldom drawn by a shader with glass in its name: standard_alpha is a pane one can see
  // through, and a shader ending in _interior a window with a painted room behind it (an apartment block has mostly those).
  const paintGlass = async (part, color, boards = [], whole = false) => {
    if (whole) return await part.setMaterial({ shader: boards, color, scope: 'instance' });
    const panes = (await part.materials({ params: false })).shaders.filter(x => x.role === 'glass' || /alpha|interior/.test(x.name || '') && !/decal/.test(x.name || ''));
    if (!panes.length) throw new GtaError('no window panes among its materials');
    return await part.setMaterial({ shader: [...panes.map(x => x.index), ...boards], color, scope: 'instance' });
  };

  // A colour by its name, as glass has it: mixed with a little white. A flat full pink on every pane looked to somebody who was
  // told nothing like a texture that is missing. [r, g, b] is taken as it is.
  const onGlass = c => (typeof c === 'string' && COLOURS[c.toLowerCase().replace(/[\s_-]/g, '')] ? colour(c, 'prefab.car windows').map(x => Math.round(x + (255 - x) * 0.14)) : c);
  // The car of CAR, for a vehicle whose axles are elsewhere: moved to the middle and the height of its own, and to the length
  // asked for.
  const carParts = async (base, lengthM) => {
    const K = await E.know(), bones = K?.get('vehicle', String(base).toLowerCase())?.bones || [], bone = n => bones.find(b => b[0] === n) || [], y = n => bone(n)[3];
    const hub = (bone('wheel_lf')[4] + bone('wheel_lr')[4]) / 2, up = Number.isFinite(hub) ? hub - HUB : 0;
    const middle = Number.isFinite(y('wheel_lf')) && Number.isFinite(y('wheel_lr')) ? (y('wheel_lf') + y('wheel_lr')) / 2 : MIDDLE, k = lengthM / 5, floor = -0.13;
    return CAR.map(p => ({ ...p, scale: round(p.scale * k, 4), centre: [p.centre[0] * k, middle + p.centre[1] * k, up + floor + (p.centre[2] - floor) * k].map(x => round(x, 4)), collision: false }));
  };

  const prefab = {
    async build(spec = {}) {
      if (!spec || typeof spec !== 'object' || Array.isArray(spec)) throw new GtaError('prefab.build({ root, parts, at, heading, name }).');
      const known = ['root', 'parts', 'at', 'name', 'shows', ...TURNS];
      const unknown = Object.keys(spec).filter(k => !known.includes(k));
      if (unknown.length) throw new GtaError(`prefab.build has no field ${unknown.map(k => `"${k}"`).join(', ')}. It takes: ${known.join(', ')}.`);
      const tilt = attitude(spec, 'prefab.build', GtaError); if (tilt?.heading !== undefined) spec = { ...spec, heading: tilt.heading };
      // Everything is resolved and checked here, before the addon spawns anything.
      const count = { n: 0, notes: [] };
      const parts = await expand(spec.parts, 'parts', new Set(), count);
      const root = await rootOf(spec.root, count.notes);
      const body = { root, parts, ...(spec.at !== undefined ? { at: await point(spec.at) } : {}), ...(spec.heading !== undefined ? { heading: Number(spec.heading) } : {}), ...(spec.name ? { name: String(spec.name) } : {}) };
      const v = await ask('assembly.build', body, { timeout: 20000 + 1500 * (count.n + 1) });
      const a = new Assembly(v);
      // The parts hang on the root: they turn with it.
      if (tilt) { const r = await ctx.turning.made(a.root, tilt, 'prefab.build', log); if (a.report) { a.report.turned = r; if (r.state !== 'verified' && a.report.state === 'verified') Object.assign(a.report, { state: 'partial', reason: r.reason }); } }
      if (a.report && count.notes.length) a.report.problems = [...count.notes, ...(a.report.problems || [])];
      if (root.inside && a.report) {
        // Asking for a seat is not sitting in it: the game is asked who has the wheel once everything hangs. A ped that
        // did not land there (the seat is asked for in the frame the vehicle appears) is put there again, with a readback.
        const d = await driverOf(a.root);
        a.report.driver = d;
        if (!d.player) {
          a.report.state = 'partial';
          a.report.reason = [a.report.reason, `the player is not in the driver's seat (${d.reason})`].filter(Boolean).join('; ');
        }
      }
      if (a.report && a.report.state !== 'verified') log(`prefab.build ${a.name}: ${a.report.state}${a.report.reason ? ' - ' + a.report.reason : ''}`);
      // What it should look like was said: look at it. Otherwise only whether it stands as things stand.
      const seen = ctx.carry && a.report && (spec.shows ? await ctx.carry.built(a, String(spec.shows)) : await ctx.carry.health([a.root].filter(Boolean))); if (seen) a.report.verdict = seen;
      return a;
    },
    // A car whose body is made of other things. The vehicle underneath is hidden and drives, and wheel props hang on its wheel
    // bones, outside the body. By itself it is the car of CAR; with a body or cabin of the caller's own, or where the game has
    // not all of those pieces, a long low piece is hood, sides and boot in one and a shorter one on top is the cabin.
    async car({ body, cabin, base = 'emerus', at, heading, pitch, roll, rot, hold, lengthM = 5, windows, inside = false, name, wheel = 'prop_am_coupe_cypher_wheel_01a' } = {}) {
      const where = 'prefab.car';
      let list = null;
      const choose = async (given, longness, tallness, ideal, what, good, not) => {
        if (given !== undefined) return typeof given === 'object' ? given.model || given.name : String(given);
        list ??= (await prefab.pieces({ glass: true, minWidthM: 6, maxM: 60, limit: 1000 })).pieces;
        // Whole blocks only: a piece named after one detail of a building is a shell with holes in it.
        const fit = list.filter(r => r.model !== not && r.longness >= longness[0] && r.longness <= longness[1] && r.tallness >= tallness[0] && r.tallness <= tallness[1] && !/sign|det$|_det_|wall|glass|frame|roof|decal|shelter|court|park|fakeint|scrap/i.test(r.model));
        // Names say what is whole: an apartment block or a house has four sides, a "structure" is often one part of a block.
        const rank = r => (r.model in good ? Object.keys(good).indexOf(r.model) - 100 : /apartment|house|motel|hotel|building|bld|resident|office/i.test(r.model) ? 1 : 2);
        fit.sort((a, b) => rank(a) - rank(b) || Math.abs(a.longness - ideal) - Math.abs(b.longness - ideal));
        if (!fit.length) throw new GtaError(`${where}: no building near here has the shape of a ${what}. Give ${what}: a model name (prefab.pieces() lists what can be made here), or go where there are more buildings.`);
        return fit[0].model;
      };
      // The whole car, when nothing else is asked for and the game has all of its pieces here.
      const models = [...new Set(CAR.map(p => p.model))], whole = body === undefined && cabin === undefined && (await calls(models.map(m => ({ name: 'IS_MODEL_IN_CDIMAGE', args: [m] })))).every(Boolean);
      let low, top, shell;
      if (whole) shell = await carParts(base, lengthM);
      else {
        low = await choose(body, [2.4, 3.3], [0.3, 0.7], 3, 'body', GOOD_BODY); top = await choose(cabin, [1.2, 2.1], [0.25, 0.62], 1.7, 'cabin', GOOD_CABIN, low);
        const lie = async (model, long) => {
          const { size } = await boxOf(model, where), k = long / Math.max(size[0], size[1]);
          return { model, k, rot: [0, 0, (size[0] >= size[1] ? 90 : 0) + ((GOOD_BODY[model] ?? GOOD_CABIN[model])?.turn ?? 0)], tall: size[2] * k, wide: Math.min(size[0], size[1]) * k };
        };
        const b = await lie(low, lengthM), c = await lie(top, lengthM * 0.56);
        const floor = -0.15, up = cabinHeight(b, c, GOOD_BODY[low]?.roof, GOOD_CABIN[top]?.feet);
        shell = [
          { name: 'body', model: low, scale: round(b.k, 4), rot: b.rot, centre: [-0.04, -0.1, floor + b.tall / 2], collision: false },
          { name: 'cabin', model: top, scale: round(c.k, 4), rot: c.rot, centre: [-0.04, -0.1 - lengthM * 0.06, floor + up + c.tall / 2], collision: false },
        ];
      }
      const collision = false;
      const parts = [
        ...shell,
        // A wheel prop shows its outer face on its left side (-X). The game turns the right wheel bones of a car half round, but on
        // some cars only when somebody gets in, and nothing else tried does it. So a right bone carries two wheels back to back:
        // one of them shows its outer face whichever way the bone stands. The second is a hair smaller, to stay behind the first.
        ...['wheel_lf', 'wheel_rf', 'wheel_lr', 'wheel_rr'].map(bone => ({ name: bone, model: wheel, bone, collision })),
        ...['wheel_rf', 'wheel_rr'].map(bone => ({ name: `${bone}_back`, model: wheel, bone, rot: [0, 0, 180], scale: 0.99, collision })),
      ];
      const a = await prefab.build({ root: { vehicle: base, hidden: true, ...(inside ? { inside: true } : {}) }, parts, ...(at !== undefined ? { at } : {}), ...Object.fromEntries(Object.entries({ heading, pitch, roll, rot, hold }).filter(([, v]) => v !== undefined)), ...(name ? { name } : {}) });
      // A vehicle nobody has touched yet hangs where it was made until something wakes it: set it on its wheels.
      if (!(await call1('SET_VEHICLE_ON_GROUND_PROPERLY', a.root, true, false, false))) a.report.problems = [...(a.report.problems || []), 'the game found no ground under it to stand on'];
      if (!whole && !GOOD_BODY[low]?.roof) a.report.problems = [...(a.report.problems || []), `the shape of the roof of ${low} is not known, so the cabin stands on the top of its box: where the roof slopes, lower it with car.set("cabin", { offset })`];
      if (whole) {
        // The warning about map pieces is for those who name one: the game was asked for these before anything was made.
        if (a.report.problems) a.report.problems = a.report.problems.filter(x => !/is a map piece/.test(x));
        if (!a.report.problems?.length) delete a.report.problems;
        const red = await Promise.all(sides.map(([side]) => a.parts[`taillamp_${side}`]?.setMaterial({ color: 'red', scope: 'instance' }).then(r => r.state, e => `failed: ${e.message}`)));
        if (red.some(x => x !== 'verified')) a.report.problems = [...(a.report.problems || []), `the tail lamps are not (all) red: ${red.join(', ')}`];
      }
      if (windows !== undefined) {
        const did = {}, why = [], tone = onGlass(windows), glazed = whole ? CAR.filter(p => p.model === SHOP || PANES[p.model]).map(p => p.name) : ['body', 'cabin'];
        for (const n of glazed) if (a.parts[n]) {
          const own = whole && PANES[CAR.find(p => p.name === n).model];
          did[n] = await paintGlass(a.parts[n], tone, own || (n === 'body' ? GOOD_BODY[low]?.boards : undefined), !!own).then(r => { if (r.reason) why.push(`${n}: ${r.reason}`); return r.state; }, e => `failed: ${e.message}`);
        }
        a.report.windows = did;
        if (Object.values(did).some(x => x !== 'verified')) {
          a.report.state = 'partial';
          if (why.length) a.report.reason = [a.report.reason, `windows of the ${why.join('; ')}`].filter(Boolean).join('; ');
        }
        // The game holding the colour is not the colour being seen: a motel that has panes among its materials showed none
        // of it from any side. Only the buildings listed above were pictured with coloured windows.
        const unseen = whole ? [] : [[low, GOOD_BODY, 'body'], [top, GOOD_CABIN, 'cabin']].filter(([m, good]) => !(m in good));
        if (unseen.length) {
          a.report.state = 'partial';
          a.report.reason = [a.report.reason, `the colour is set on ${unseen.map(([m, , part]) => `the ${part} ${m}`).join(' and ')}, but nobody has seen it show there: take a picture. ${body === undefined && cabin === undefined ? 'Round [-2548, -3213] there are buildings whose windows do show it' : `Ones that do show it: ${[...Object.keys(GOOD_BODY), ...Object.keys(GOOD_CABIN)].join(', ')}`}`].filter(Boolean).join('; ');
        }
      }
      return a;
    },
    // Which map pieces the game can make here, now. A map piece is a model only while its part of the map is loaded round
    // the player; IS_MODEL_IN_CDIMAGE says so at once, where a refused spawn costs seven seconds.
    async pieces({ glass, minM = 0, maxM = Infinity, minWidthM = 0, longness, tallness, words, limit = 40 } = {}) {
      const K = await E.know();
      if (!K) throw new GtaError('prefab.pieces: the knowledge base is not built.');
      const within = (x, r) => r === undefined || (x >= r[0] && x <= r[1]);
      const want = words === undefined ? null : words instanceof RegExp ? words : new RegExp(String(words).trim().split(/[\s,]+/).map(w => w.replace(/[^a-z0-9_]/gi, '')).filter(Boolean).join('|'), 'i');
      const rows = K.select('building', {}).rows.map(r => {
        const long = Math.max(r.widthM, r.lengthM), wide = Math.min(r.widthM, r.lengthM);
        return { model: r.name, area: r.area, longM: long, wideM: wide, heightM: r.heightM, longness: round(long / wide, 2), tallness: round(r.heightM / wide, 2), glass: r.glassShaders || 0, longAxis: r.widthM >= r.lengthM ? 'x' : 'y' };
      }).filter(r => r.longM > 0 && r.wideM >= minWidthM && r.longM >= minM && r.longM <= maxM && (glass === undefined || (r.glass > 0) === !!glass) && within(r.longness, longness) && within(r.tallness, tallness) && (!want || want.test(r.model)));
      const here = [];
      for (let i = 0; i < rows.length; i += 200) {
        const part = rows.slice(i, i + 200), known = await calls(part.map(r => ({ name: 'IS_MODEL_IN_CDIMAGE', args: [r.model] })));
        part.forEach((r, k) => { if (known[k]) here.push(r); });
      }
      here.sort((a, b) => b.glass - a.glass || a.longM - b.longM);
      return { here: here.length, asked: rows.length, pieces: here.slice(0, limit) };
    },
    async list() { return (await ask('assembly.list', {})).assemblies; },
    // For tests of the ledger route: the addon forgets the assembly (as a reload of the plugins does), its parts stay tagged.
    async forget(idOrName) { return await ask('assembly.forget', { assembly: String(idOrName && idOrName.id ? idOrName.id : idOrName) }); },
    async get(idOrName) {
      const v = await ask('assembly.get', { assembly: String(idOrName) }).catch(async e => {
        const all = /no assembly/.test(e.message) ? await this.list().catch(() => []) : [];
        e.message += nearestOf(idOrName, all.flatMap(a => [a.name, a.id]).filter(Boolean)); throw e;
      });
      return new Assembly(v);
    },
  };

  const appearance = async (self, changes, what) => ask('entity.appearance', { entity: await handleOf(self), ...settingsOf(changes, what) });

  return {
    globals: { prefab }, classes: { Assembly },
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
            bone: opts.bone ?? 0, ...Object.fromEntries(['collision', 'softPinning', 'fixedRot'].map(k => [k, onOff(opts[k] ?? false, `attachTo: ${k}`, GtaError)])),
            ...(opts.rotOrder !== undefined ? { rotOrder: opts.rotOrder } : {}),
          }).catch(async e => { if (/has no bone named/.test(e.message)) await other.bone(opts.bone); throw e; });
        },
        async appearance(changes = {}) {
          const { color, colour = color, ...rest } = changes ?? {};
          if (colour === undefined) return await appearance(this, changes, 'appearance');
          // A colour goes through the materials, which say per shader what took it. The other settings go first: a scale or
          // an alpha does not touch the materials.
          const other = Object.keys(rest).length ? await appearance(this, rest, 'appearance') : null, c = await this.setMaterial({ color: colour });
          return { ...(other ?? {}), settings: { ...(other?.settings ?? {}), color: { asked: colour, read: c.colour ?? null, confirmed: c.state === 'verified', route: c.route, perShader: c.perShader } },
            state: c.state === 'verified' ? other?.state ?? 'verified' : 'partial', ...(c.reason ? { reason: [other?.reason, c.reason].filter(Boolean).join('; ') } : {}) };
        },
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
            const rec = await recordOf(this);
            const extra = rec ? [...(rec.bones || []).map(b => Array.isArray(b) ? b[0] : b), ...(rec.parts || [])].map(String).filter(x => /^[a-z0-9_]+$/i.test(x)) : [];
            if (extra.length) body.also = [...new Set(extra)].slice(0, 256);
          }
          const v = await ask('entity.bones', body);
          return await placeBones(this, v, v.bones || []);
        },
        async bone(x) {
          const body = { entity: await handleOf(this), ...(typeof x === 'number' ? { names: [], index: x } : { names: [String(x)] }) };
          const v = await ask('entity.bones', body);
          await placeBones(this, v, [...(v.bones || []), ...(v.byIndex ? [v.byIndex] : [])]);
          if (typeof x === 'number') return { index: x, ...(v.byIndex || {}) };
          if (!v.bones.length) throw new GtaError(`This ${v.kind} has no bone named "${x}".${nearestOf(x, (await ask('entity.bones', { entity: body.entity }).catch(() => ({}))).bones?.map(b => b.name) ?? [])} entity.bones() tries the names the game uses for a ${v.kind}.`);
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
    code: 'const car = await spawn.vehicle("emerus", { inside: false, heading: 0 }); const p = await car.pos(); const box = await spawn.model("mint_am_junction_box", { at: [p[0] + 3, p[1], p[2]] }); const r = await box.attachTo(car, { offset: [0, -1, 1.5], rot: [10, 0, 90] }); const att = await box.attachments(); log(r); await box.delete(); await car.delete(); return r.state === "verified" && r.attached && r.toParent && Math.abs(r.worldRotDeg[0] - 10) < 0.5 && Math.abs(r.worldRotDeg[2] % 360 - 90) < 0.5 && r.posOk === true && att.value.attached === true' },
  { name: 'attachTo takes radians only when told', changes: true, in: ['sim'],
    code: 'const car = await spawn.vehicle("emerus", { inside: false, heading: 0 }); const p = await car.pos(); const box = await spawn.model("mint_am_junction_box", { at: [p[0] + 3, p[1], p[2]] }); const r = await box.attachTo(car, { rotRad: [0, 0, Math.PI / 2], offset: [0, 0, 1] }); let both = ""; try { await box.attachTo(car, { rot: [0, 0, 90], rotRad: [0, 0, 1] }) } catch (e) { both = e.message } await box.delete(); await car.delete(); log(r.worldRotDeg); return r.state === "verified" && Math.abs(r.worldRotDeg[2] % 360 - 90) < 0.5 && /one of/.test(both)' },
  { name: 'an assembly is built, attached, read back and deleted as one', changes: true, in: ['sim'],
    code: 'const a = await prefab.build({ name: "verify-float", heading: 0, root: { vehicle: "emerus", hidden: true }, parts: [ { name: "tower", model: "mint_am_junction_box", scale: 0.5, alpha: 150, tint: 3, against: "top", children: [{ name: "cap", model: "mint_am_junction_box", offset: [0, 0, 1], rot: [0, 0, 45] }] }, { name: "pod", model: "mint_am_junction_box", ring: { count: 3, radius: 2 }, collision: false } ] }); const r = a.report; log(r.state, r.reason, r.made, r.attached); const unattached = r.parts.filter(p => p.parent && !(p.attach && p.attach.attached && p.attach.toParent)); const cap = r.parts.find(p => p.name === "cap"); const tower = r.parts.find(p => p.name === "tower"); const listed = (await prefab.list()).some(x => x.name === "verify-float"); const got = await prefab.get("verify-float"); const del = await a.delete({ includeRoot: true }); return r.made === 6 && r.attached === 5 && unattached.length === 0 && Math.abs(cap.attach.worldRotDeg[2] % 360 - 45) < 0.5 && tower.settings.alpha.confirmed === true && tower.settings.tint.confirmed === true && tower.settings.scale.confirmed === null && r.state === "partial" && listed && Object.keys(got.parts).length === 6 && del.state === "verified" && !(await a.root.exists())' },
  { name: 'an assembly part changes alone; clone and hide', changes: true, in: ['sim'],
    code: 'const p = await me.pos(); const a = await prefab.build({ name: "verify-kit", at: [p[0] + 6, p[1], p[2]], parts: [{ name: "box", model: "mint_am_junction_box", offset: [0, 0, 1] }, { name: "stack", model: "mint_am_junction_box", stack: { count: 3 } }] }); const changed = await a.set("box", { alpha: 60, rot: [0, 0, 30] }); const c = await a.clone([p[0] + 12, p[1], p[2]], { name: "verify-kit-2" }); const hid = await c.hide(); const seen = await c.part("box").$.IS_ENTITY_VISIBLE(); const root = a.report.parts[0]; await a.delete(); await c.delete(); log(changed.state, c.report.state, hid.state); return a.report.made === 5 && changed.settings.alpha.confirmed === true && changed.attach.toParent && Math.abs(changed.attach.worldRotDeg[2] % 360 - 30) < 0.5 && c.report.made === 5 && hid.state === "verified" && seen === false && root.kind === "anchor"' },
  { name: 'a colour that is only the nearest one is partial, and what was bound is read', changes: true, in: ['sim'],
    code: 'const p = await me.pos(); const box = await spawn.model("mint_am_junction_box", { at: [p[0] + 3, p[1], p[2]] }); try { const r = await box.appearance({ color: "#12ab34" }), c = r.settings.color; log(r.state, r.reason, c); const nearest = c.perShader.some(x => x.result === "nearest"); await expect("the simulator has no texture of the exact colour", nearest); return r.state === "partial" && c.confirmed === false && c.asked === "#12ab34" && typeof c.read === "string" && c.read.toLowerCase() !== "#12ab34" && /not exactly/.test(r.reason) } finally { await box.delete() }' },
  { name: 'a bad tree is refused before anything is spawned', in: ['sim'],
    code: 'const before = (await prefab.list()).length; const errs = []; const loop = { model: "mint_am_junction_box" }; loop.children = [loop]; for (const spec of [{ parts: [{ model: "" }] }, { parts: [loop] }, { parts: [{ model: "mint_am_junction_box", rotation: [0, 0, 90] }] }, { parts: [{ model: "mint_am_junction_box", against: "up" }] }]) { try { await prefab.build(spec); errs.push("built") } catch (e) { errs.push(e.message) } } let bone = ""; const car = await spawn.vehicle("emerus", { inside: false }); try { await prefab.build({ root: car, parts: [{ model: "mint_am_junction_box", bone: "no_such_bone" }] }) } catch (e) { bone = e.message } await car.delete(); log(errs, bone); return /"model" is required/.test(errs[0]) && /contains itself/.test(errs[1]) && /no field "rotation"/.test(errs[2]) && /against is/.test(errs[3]) && /no bone named/.test(bone) && (await prefab.list()).length === before' },
  { name: 'entity controls and bones read back', changes: true, in: ['sim'],
    code: 'const car = await spawn.vehicle("emerus", { inside: false }); const p = await car.pos(); const box = await spawn.model("mint_am_junction_box", { at: [p[0] + 3, p[1], p[2]] }); const a = await box.appearance({ scale: 1.5, alpha: 100, collision: false, tint: 5, lights: "pink" }); let vt = ""; try { await car.tint(4) } catch (e) { vt = e.message } const b = await car.bones(); const chassis = await car.bone("chassis"); let none = ""; try { await box.bone("chassis") } catch (e) { none = e.message } const alpha = await box.alpha(); await box.resetAlpha(); const back = await box.alpha(); await box.delete(); await car.delete(); log(a.state, vt, b.bones.length); return a.state === "partial" && a.settings.alpha.confirmed && a.settings.collision.confirmed && a.settings.tint.confirmed && a.settings.scale.confirmed === null && a.settings.lights.confirmed === null && /tint did not take/.test(vt) && b.bones.some(x => x.name === "chassis") && chassis.index >= 0 && chassis.pos.length === 3 && /no bone named/.test(none) && alpha === 100 && back === 255' },
  { name: 'game: a part changes alone, a clone stands beside it and hides, and bones are read', changes: true, in: ['game'],
    code: 'const p = await me.pos(); const a = await prefab.build({ name: "verify-live-kit", at: [p[0] + 6, p[1], p[2]], parts: [{ name: "box", model: "prop_am_con_crate_01a", offset: [0, 0, 1] }, { name: "stack", model: "prop_am_con_crate_01a", offset: [2, 0, 0], stack: { count: 2 } }] }); let c = null; const car = await spawn.vehicle("bogan", { at: [p[0] - 7, p[1], p[2]], inside: false }); try { const other = await a.part("stack_1").pos(); const changed = await a.set("box", { alpha: 60, rot: [0, 0, 30] }); await sleep(400); c = await a.clone([p[0] + 14, p[1], p[2]], { name: "verify-live-kit-2" }); const apart = await a.part("box").distance(c.part("box")); const hid = await c.hide(); const seen = await c.part("box").$.IS_ENTITY_VISIBLE(), first = await a.part("box").$.IS_ENTITY_VISIBLE(); const bones = await car.bones(), wheel = bones.bones.find(b => /wheel_lf/.test(b.name)) ?? bones.bones[0], at = await car.bone(wheel.name); const still = await a.part("stack_1").distance(other); log(changed.state, changed.settings, changed.attach?.worldRotDeg, c.report.state, apart, hid.state, seen, first, bones.bones.length, wheel.name, at.pos, still); return changed.settings.alpha.confirmed === true && still < 0.05 && c.report.made === a.report.made && Math.abs(apart - 8) < 0.3 && !seen && !!first && bones.bones.length > 10 && await car.distance(at.pos) < 6 } finally { await a.delete(); if (c) await c.delete(); await car.delete() }' },
  // ---- in the game: these report what took effect; they pass when the calls ran, and the log says which held ----
  { name: 'glow hangs a coloured lamp on each copy, and a scale of 21 is refused', changes: true, in: ['sim'],
    code: 'const p = await me.pos(); let refused = ""; try { await prefab.build({ parts: [{ model: "prop_am_flag_cone_castle_01a", scale: 21 }] }) } catch (e) { refused = e.message } const a = await prefab.build({ name: "verify-glow", at: [p[0] + 6, p[1], p[2]], parts: [{ name: "pole", model: "prop_am_flag_cone_castle_01a", ring: { count: 2, radius: 1 }, glow: "pink" }] }); const names = Object.keys(a.parts); const lamp = a.report.parts.find(x => x.name === "pole_1_glow"); await a.delete(); log(refused, names, JSON.stringify(lamp.settings.lights)); return /at most 20/.test(refused) && names.includes("pole_1_glow") && names.includes("pole_2_glow") && lamp.settings.lights.asked.join() === "255,105,180"' },
  { name: 'deleting an assembly\'s root takes its parts along by their ledger tags, also when the addon forgot it', changes: true, in: ['sim', 'game'],
    code: 'const p = await me.pos(); const a = await prefab.build({ name: "verify-tags", at: [p[0] + 8, p[1], p[2]], root: { vehicle: "emerus" }, parts: [{ name: "box", model: "prop_am_con_crate_01a", against: "top", children: [{ name: "cone", model: "prop_am_flag_cone_castle_01a", against: "top", scale: 0.5 }] }, { name: "lamp", model: "mint_light_hangingbulb_01b", against: "front", lights: "red", collision: false }] }); const rootId = a.report.parts[0].id; const tagged = await world.find({ tag: "root:" + rootId }); const f = await prefab.forget(a.id); const listed = (await prefab.list()).some(x => x.assembly === a.id); await a.root.delete(); let left = -1; for (let i = 0; i < 20; i++) { await sleep(250); left = (await world.find({ tag: "assembly:" + a.id })).length; if (left === 0) break; } log("tagged", tagged.length, tagged.map(e => e.tags.filter(t => /^(part|parent|root):/.test(t)).join(" ")), "forgotten", f.forgotten, "listed after forget", listed, "left after root deleted", left); return tagged.length === 3 && f.forgotten && !listed && left === 0' },
  // Which of its broad sides looks out is known from the files of the game or not, so the four are held against each other.
  { name: 'walls make a closed box, unknown models go to the game, and a refused part says why', changes: true, in: ['sim'],
    code: 'const p = await me.pos(); const a = await prefab.build({ name: "verify-walls", at: [p[0] + 8, p[1], p[2]], root: { vehicle: "emerus" }, parts: [{ name: "w", model: "td_resi_wall_windows_a_3", scale: 0.2, walls: true }, { name: "odd", model: "no_such_model_xyz_w8" }] }); const r = a.report; const walls = r.parts.filter(x => /^w_/.test(x.name)); const odd = r.parts.find(x => x.name === "odd"); const turns = Object.fromEntries(walls.map(x => [x.name, x.attach && x.attach.rotDeg && x.attach.rotDeg[2]])); await a.delete({ includeRoot: true }); log(JSON.stringify(turns), (r.problems || []).join(" | "), odd && (odd.error || odd.made)); const from = n => ((turns[n] - turns.w_front) % 360 + 360) % 360; return walls.length === 4 && turns.w_front % 180 === 0 && from("w_back") === 180 && from("w_left") === 90 && from("w_right") === 270 && (r.problems || []).some(x => /not in the knowledge base/.test(x))' },
  // Each is put in a clear direction from the player (rays 20 m out at 1 m and 3 m), and pictured from the player's side:
  // shot's angleDeg counts from the target's own heading (0 = in front of it), so 180 is between it and the player.
  { name: 'game: which controls work on a prop, a glass facade, a vehicle and a lamp', changes: true, in: ['game'],
    code: 'const me0 = await me.pos(); const h0 = await me.heading(); let hd = null; for (let k = 0; k < 12 && hd === null; k++) { const c = (h0 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 30 + 360) % 360, r = c * Math.PI / 180; let ok = true; for (const dz of [1, 3]) if ((await world.raycast([me0[0], me0[1], me0[2] + dz], [me0[0] - Math.sin(r) * 20, me0[1] + Math.cos(r) * 20, me0[2] + dz], { ignore: me })).hit) ok = false; if (ok) hd = c; } if (hd === null) throw new Error("no clear direction 20 m round the player: move somewhere open"); const ahead = d => [me0[0] - Math.sin(hd * Math.PI / 180) * d, me0[1] + Math.cos(hd * Math.PI / 180) * d, me0[2] - 0.4]; const clock = await game.clock(); const out = {}; try { for (const [label, model, kind, d, dist] of [["prop", "prop_am_flag_cone_castle_01a", "object", 6, 5], ["facade", "ds_13_bglass02", "object", 9, 9], ["vehicle", "emerus", "vehicle", 7, 7], ["lamp", "mint_light_hangingbulb_01b", "object", 5, 4]]) { const at = ahead(d); if (kind !== "vehicle") at[2] += 1.2; const e = kind === "vehicle" ? await spawn.vehicle(model, { inside: false, keepPrevious: true, at }) : await spawn.model(model, { at }); try { await e.setPos(at); await e.setHeading(hd); await e.freeze(true); if (label === "lamp") { await game.setClock(23, 0); await cam.steady(); } const before = await shot({ focus: e, distance: dist, height: 1.5, angleDeg: 180 }); const r = await e.appearance(label === "lamp" ? { lights: "pink" } : { ...(kind === "vehicle" ? {} : { scale: 0.5 }), alpha: 120, tint: 3 }); await sleep(600); const after = await shot({ focus: e, distance: dist, height: 1.5, angleDeg: 180 }); const c = await e.appearance({ collision: false }); out[label] = { model, state: r.state, settings: Object.fromEntries(Object.entries(r.settings).map(([k, v]) => [k, [v.confirmed, v.read ?? v.sent]])), collisionOff: c.settings.collision.read === false, focus: [before && before.focusVerified, after && after.focusVerified] }; } finally { await e.delete(); if (label === "lamp") await game.setClock(clock.hours, clock.minutes); } } } finally { await game.setClock(clock.hours, clock.minutes).catch(() => {}); } log(JSON.stringify(out)); log("pairs of pictures, before / after: prop and facade scale 0.5 (read back by a probe from above on the upright cone), alpha 120, tint 3 (glass and cone look the same at every tint); the vehicle alpha 120; the lamp pink at night"); const off = Object.entries(out).flatMap(([k, o]) => [o.state !== "verified" && k + " says " + o.state, !o.collisionOff && k + " stays solid", ...Object.entries(o.settings).filter(([, v]) => v[0] !== true).map(([n]) => k + ": " + n + " not read back")].filter(Boolean)); const tint = ["vehicle says partial", "vehicle: tint not read back"]; await expect("a vehicle has no tint, and the answer says that it did not take", out.vehicle.settings.tint[0] === false && tint.every(t => off.includes(t))); const rest = off.filter(t => !tint.includes(t)); await expect("every other control asked for is read back on each of the four: " + rest.join(", "), Object.keys(out).length === 4 && !rest.length); await expect("the lamp has the pink that was asked for", out.lamp.settings.lights[1].every(c => c.join() === "255,105,180")); return out.prop.settings.alpha[1] === 120 && out.prop.settings.scale[1] === 0.5 && out.vehicle.settings.alpha[1] === 120 && "lights" in out.lamp.settings' },
  { name: 'game: attach rotation, offset frame, flags and a scaled parent', changes: true, in: ['game'],
    code: 'const me0 = await me.pos(); const h0 = await me.heading(); let hd = null; for (let k = 0; k < 12 && hd === null; k++) { const c = (h0 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 30 + 360) % 360, r = c * Math.PI / 180; let ok = true; for (const dz of [1, 3]) if ((await world.raycast([me0[0], me0[1], me0[2] + dz], [me0[0] - Math.sin(r) * 20, me0[1] + Math.cos(r) * 20, me0[2] + dz], { ignore: me })).hit) ok = false; if (ok) hd = c; } if (hd === null) throw new Error("no clear direction 20 m round the player: move somewhere open"); const ahead = d => [me0[0] - Math.sin(hd * Math.PI / 180) * d, me0[1] + Math.cos(hd * Math.PI / 180) * d, me0[2] - 0.4]; const at = ahead(8); const car = await spawn.vehicle("emerus", { inside: false, keepPrevious: true, at }); const box = await spawn.model("prop_am_flag_cone_castle_01a", { at: ahead(5) }); const crate = await spawn.model("prop_am_con_crate_01a", { at: ahead(4) }); const results = []; const inCar = async e => { const [c, f, b] = await Promise.all([spatial.axes(car), spatial.axes(e), e.pos()]), dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2], o = c.pos ?? await car.pos(), d = b.map((v, i) => v - o[i]); return { ahead: [c.right, c.forward, c.up].map(a => +dot(a, f.forward).toFixed(2)), at: [c.right, c.forward, c.up].map(a => +dot(a, d).toFixed(2)) }; }; try { await car.setHeading(hd); await car.freeze(true); for (const opts of [{ rot: [0, 0, 90], offset: [1, 0, 1] }, { rot: [30, 0, 0], offset: [0, 2, 1] }, { bone: "chassis", offset: [0, 0, 1.5] }, { collision: true, offset: [0, 0, 1.5] }, { softPinning: true, offset: [0, 0, 1.5] }, { fixedRot: true, rot: [0, 0, 45], offset: [0, 0, 1.5] }]) { try { const r = await box.attachTo(car, opts); results.push({ opts, state: r.state, attached: r.attached, worldRotDeg: r.worldRotDeg, posErrorM: r.posErrorM, collisionDisabled: !!await box.$.GET_ENTITY_COLLISION_DISABLED(), ...await inCar(box) }); } catch (e) { results.push({ opts, error: e.message }) } if (results.length === 1) await shot({ focus: car, distance: 6, height: 2, angleDeg: 180 }); await box.detach().catch(() => {}); } await crate.appearance({ scale: 1.5 }); await crate.attachTo(car, { offset: [0, 0, 1.2] }); const kid = await box.attachTo(crate, { offset: [0, 1, 1] }); const pk = (await inCar(box)).at, pc = (await inCar(crate)).at; results.push({ onScaledParent: [pk[0] - pc[0], pk[1] - pc[1], pk[2] - pc[2]].map(x => +x.toFixed(2)), asked: [0, 1, 1], posErrorM: kid.posErrorM }); await shot({ focus: car, distance: 6, height: 2, angleDeg: 180 }); } finally { await box.delete(); await crate.delete(); await car.delete(); } log("expect worldRotDeg z = 90 in the first and x = 30 in the second; the flags change nothing: with fixedRot the thing still has its own 45 degrees, and it is solid with and without collision; on the crate at scale 1.5 the game hangs the cone 1.5 times as far as the offset (the scale survives attaching: the last picture)"); log(JSON.stringify(results)); const like = (a, b, t = 0.06) => !!a && a.every((v, i) => Math.abs(v - b[i]) < t), [yaw, pitch, bone, solid, soft, fixed, kid] = results, from = (a, b) => a.at.map((v, i) => v - b.at[i]); await expect("all six are attached where they were asked", results.length === 7 && results.slice(0, 6).every(r => r.attached && r.posErrorM < 0.05)); await expect("90 degrees of yaw points it to the left of the car, 30 of pitch upward", like(yaw.ahead, [-1, 0, 0]) && like(pitch.ahead, [0, 0.87, 0.5])); await expect("fixedRot does not take the 45 degrees away, as the help says", like(fixed.ahead, [-0.71, 0.71, 0])); await expect("the offsets are metres to the right, ahead and up in the frame of the car", like(from(pitch, yaw), [-1, 2, 0])); await expect("it is solid with collision: true and without it, as the help says", solid.collisionDisabled === false && yaw.collisionDisabled === false); await expect("on a crate at scale 1.5 it hangs 1.5 times as far", like(kid.onScaledParent, [0, 1.5, 1.5], 0.1)); return true' },
  // The outer face of the wheel prop is its left side (-X): with the rotation read back, each corner of the car needs a wheel that
  // points it away from the car, both before anybody got in and after a drive, as the game may turn the right wheel bones in
  // between. The last step turns the front left one half round, as the left ones once were, and the reading has to say so.
  { name: 'the wheels of a car made of buildings show their outer face on both sides', changes: true, in: ['sim', 'game'],
    code: `const home = await me.pos(), heading = await me.heading(), street = [-2548, -3213.3, 8], deg = 265.3;
let a = null;
const outward = async () => {
  const parts = (await a.inspect()).parts.filter(p => /^wheel_/.test(p.name)), turn = await a.root.heading() * Math.PI / 180, best = {};
  for (const p of parts) {
    const [x, y, z] = p.attach.worldRotDeg.map(d => d * Math.PI / 180), S = Math.sin, C = Math.cos, corner = p.name.slice(0, 8);
    const left = [-(C(z) * C(y) - S(z) * S(x) * S(y)), -(S(z) * C(y) + C(z) * S(x) * S(y))], out = (corner[6] === 'r' ? 1 : -1) * (left[0] * C(turn) + left[1] * S(turn));
    if (!best[corner] || out > best[corner].out) best[corner] = { out: Math.round(out * 100) / 100, by: p.name };
  }
  return best;
};
const all = w => Object.keys(w).length === 4 && Object.values(w).every(x => x.out > 0.9);
try {
  for (let i = 0; ; i++) { try { await me.teleport(street); break; } catch (e) { if (i > 2) throw e; await sleep(2000); } }
  a = await prefab.car({ body: 'tw2_05_apartment_02', cabin: 'tw2_06_building_04', at: [street[0], street[1], street[2] + 1], heading: deg, name: 'verify-car-wheels' });
  await sleep(500);
  const now = await outward();
  await expect('each corner shows the outer face of a wheel', all(now));
  await me.enter(a.root, 'driver');
  await me.press({ gas: 0.4 }, { seconds: 1 }); await me.press('brake', { seconds: 1 }); await sleep(500);
  const driven = await outward();
  await expect('and so after somebody got in and drove', all(driven));
  await a.set('wheel_lf', { rot: [0, 0, 180] });
  await sleep(300);
  const turned = await outward();
  log('outward: 1 is straight out, -1 straight in; untouched', now, 'driven', driven, 'front left turned round:', turned.wheel_lf);
  await expect('a wheel turned half round is seen to face in', turned.wheel_lf.out < -0.9);
  return true;
} finally {
  await me.leave().catch(() => {});
  if (a) await a.delete({ includeRoot: true }).catch(() => {});
  await me.teleport(home); await me.setHeading(heading);
}` },
  // The seat is read from the game (who is at the wheel of the root, and whether the player is in that vehicle), never taken
  // from the call that asked for it. The same reading has to say no while the car is empty and after the player got out.
  { name: 'game: the player sits at the wheel of the hidden root before, during and after a drive', changes: true, in: ['game'],
    code: `const home = await me.pos(), heading = await me.heading();
const street = [-2548, -3213.3, 8], deg = 265.3, rad = deg * Math.PI / 180;
let a = null;
const mine = (await me.ref()).handle ?? await me.ref();
const wheel = async car => {
  const [driver, inside, pos, speed, seen] = await native.batch([['GET_PED_IN_VEHICLE_SEAT', car, -1], ['IS_PED_IN_VEHICLE', me, car, false, false, true],
    ['GET_ENTITY_COORDS', car, false], ['GET_ENTITY_SPEED', car], ['IS_ENTITY_VISIBLE', car]]);
  return { me: !!driver && (driver.handle ?? driver) === mine && !!inside, pos, speed, rootSeen: !!seen };
};
const build = more => prefab.build({ name: 'verify-driver', at: [street[0] - Math.sin(rad) * 7, street[1] + Math.cos(rad) * 7, street[2]], heading: deg,
  root: { vehicle: 'emerus', hidden: true, ...more }, parts: [{ name: 'hut', model: 'prop_am_barrier_hut_01a', scale: 0.45, against: 'top', collision: false }] });
try {
  for (let i = 0; ; i++) { try { await me.teleport(street); break; } catch (e) { if (i > 2) throw e; await sleep(2000); } }
  a = await build({});
  const empty = await wheel(a.root);
  await me.enter(a.root, 'driver');
  await sleep(500);
  const before = await wheel(a.root), rows = [];
  let on = true;
  const watch = (async () => { while (on) { rows.push(await wheel(a.root)); await sleep(100); } })();
  try { await me.press({ gas: 0.7 }, { seconds: 4 }); await me.press('brake', { seconds: 1 }); } finally { on = false; await watch; }
  const after = await wheel(a.root), moving = rows.filter(r => r.speed > 2);
  await me.leave();
  await sleep(300);
  const left = await wheel(a.root);
  await a.delete({ includeRoot: true });
  a = await build({ inside: true });
  const built = a.report.driver, second = await wheel(a.root);
  await expect('empty car: nobody at the wheel', !empty.me);
  await expect('before the drive: the player at the wheel', before.me);
  await expect('during the drive: samples while it moved', moving.length >= 5);
  await expect('during the drive: the player at the wheel in every sample', rows.every(r => r.me));
  await expect('the car moved more than 10 m', Math.hypot(after.pos[0] - before.pos[0], after.pos[1] - before.pos[1]) > 10);
  await expect('after the drive: the player at the wheel', after.me);
  await expect('the root is hidden all along', !before.rootSeen && !after.rootSeen && rows.every(r => !r.rootSeen));
  await expect('after getting out: nobody at the wheel', !left.me);
  await expect('inside: true puts the player at the wheel, and the report says so', second.me && built?.player === true);
  log('samples', rows.length, 'moving', moving.length, 'moved', Math.hypot(after.pos[0] - before.pos[0], after.pos[1] - before.pos[1]).toFixed(1), 'm; built inside:', JSON.stringify(built));
  return true;
} finally {
  await me.leave().catch(() => {});
  if (a) await a.delete({ includeRoot: true }).catch(() => {});
  await me.teleport(home); await me.setHeading(heading);
}` },
  // The buildings are hidden for one picture and the pink is taken off for another: what the car shows and what is pink on
  // it is measured on the pictures. Whether it looks like a car is for eyes: the pictures are attached.
  { name: 'game: a car made of buildings with pink windows covers the hidden car, and its pink comes and goes', changes: true, in: ['game'], image: true,
    code: `const home = await me.pos(), heading = await me.heading(), clock = await game.clock();
const street = [-2548, -3213.3, 8], deg = 265.3, rad = deg * Math.PI / 180, dir = (await capture.status()).outDir || 'C:/Temp', run = Date.now().toString(36);
let a = null;
try {
  for (let i = 0; ; i++) { try { await me.teleport(street); break; } catch (e) { if (i > 2) throw e; await sleep(2000); } }
  await game.setClock(12, 0); await cam.steady();
  const { pieces } = await prefab.pieces({ minWidthM: 6, maxM: 60, limit: 1000 });
  const far = (await facts.query('building', { where: { area: 'north beach' }, limit: 1, select: ['name'] })), away = (far.rows ?? far)[0].name;
  let refused = '';
  try { await prefab.build({ parts: [{ model: away, sizeM: 3 }] }); } catch (e) { refused = e.message; }
  await expect('a piece from another part of the map is refused before anything is made', /does not have/.test(refused));
  a = await prefab.car({ at: [street[0] - Math.sin(rad) * 8, street[1] + Math.cos(rad) * 8, street[2] - 0.5], heading: deg, windows: 'pink', name: 'verify-building-car' });
  const shell = Object.entries(a.parts).filter(([n, e]) => e.handle !== a.root.handle && !/^wheel_/.test(n)).map(([, e]) => e), named = n => a.report.parts.filter(p => n.test(p.name)).map(p => p.model);
  const shops = named(/^(hood|body|boot)_|^(tail|lids)$/);
  await expect('hood, middle, boot, tail and lids are whole buildings the game said it has here', shops.length === 8 && shops.every(m => pieces.some(p => p.model === m)));
  await expect('every part was made and hangs where it was asked', a.report.made === a.report.parts.length && a.report.parts.every(p => !p.attach || p.attach.attached));
  // The shape of a car, measured on every part where the game has it now: hood, cabin and boot one behind the other, the cabin
  // the highest, lamps and grille on the nose only, red lamps on the tail, everything within 0.05 m of its place.
  const kit = a.report.parts.filter(p => p.attach && !/^wheel_/.test(p.name)), frame = await spatial.axes(a.root), at = {};
  for (const p of kit) { const b = await spatial.box(a.part(p.name), { scale: p.settings.scale.asked }), l = spatial.toLocal(frame, b.centre), s = p.settings.scale.asked; at[p.name] = { x: l[0], y: l[1], z: l[2], tall: b.size[2], off: p.attach.posErrorM }; }
  const y = n => at[n].y, astray = Math.max(...kit.map(p => at[p.name].off ?? 9));
  log('parts', JSON.stringify(Object.fromEntries(Object.entries(at).map(([n, v]) => [n, [v.x, v.y, v.z].map(x => +x.toFixed(2))]))), 'furthest from its place', astray, 'm');
  await expect('every part is within 0.05 m of its place', kit.length === 18 && astray < 0.05);
  await expect('hood, middle and boot lie one behind the other', y('hood_left') > y('body_left') + 1.4 && y('body_left') > y('boot_left') + 1.4 && y('tail') < y('boot_left'));
  await expect('the cabin stands behind the hood and above it all', y('cabin') < y('hood_left') - 1 && y('cabin') > y('boot_left') + 0.8 && at.cabin.z - at.cabin.tall / 2 > at.body_left.z + 0.2);
  await expect('lamps and grille are on the nose, red lamps on the tail', ['headlamp_left', 'headlamp_right', 'grille_1', 'grille_2', 'grille_3'].every(n => y(n) > y('hood_left') + 0.7) && ['taillamp_left', 'taillamp_right'].every(n => y(n) < y('boot_left') - 0.7));
  // An empty street: a car passing between two pictures would count as part of this one.
  await world.population({ people: 0, scenarioPeople: 0, traffic: 0, parked: 0 });
  await world.clear({ radius: 120, kinds: ['vehicles', 'peds'], keepMine: true });
  await cam.lookAt(a.root, { distance: 7.5, height: 1.8, angleDeg: 35 });
  await cam.steady({ box: [0.3, 0.45, 0.7, 0.95] });
  // The wind in the trees behind it would count as part of the car too.
  await world.slowMotion(0.05); await sleep(300);
  const take = async (n, attach = false) => (await shot({ format: 'png', maxWidth: 960, overlay: false, fresh: true, attach, save: dir + '/auteur-building-car-' + n + '-' + run + '.png' })).saved;
  const pink = await take('pink', true);
  for (const e of shell) await e.visible(false);
  await sleep(400);
  const bare = await take('bare');
  for (const e of shell) await e.visible(true);
  for (const e of shell) if (!/lamp_/.test(e.label)) await e.restoreMaterials().catch(() => {});
  await sleep(500);
  const plain = await take('plain', true);
  await world.slowMotion(1); await cam.release();
  const cover = vision.diff(pink, bare), box = cover.changedBox;
  await expect('the buildings show in the picture, whole', !!box && cover.fraction > 0.03 && box[0] > 0.01 && box[1] > 0.01 && box[2] < 0.99 && box[3] < 0.99);
  const on = vision.colourIn(pink, box, 'pink', { minTint: 45 }).fraction, off = vision.colourIn(plain, box, 'pink', { minTint: 45 }).fraction, none = vision.colourIn(bare, box, 'pink', { minTint: 45 }).fraction;
  log('windows', a.report.windows, a.report.reason ?? '', 'covers', cover.fraction, 'box', box, 'pink', on, 'own glass', off, 'buildings hidden', none);
  await expect('pink shows on them', on > 0.008);
  await expect('and is gone with their own glass back, and with the buildings hidden', off < on / 4 && none < on / 4);
  return true;
} finally {
  await world.slowMotion(1).catch(() => {});
  await world.population(null).catch(() => {});
  await cam.release().catch(() => {});
  if (a) await a.delete({ includeRoot: true }).catch(() => {});
  await game.setClock(clock.hours, clock.minutes);
  await me.teleport(home); await me.setHeading(heading);
}` },
  { name: 'game: the owner\'s example, a vehicle made of small buildings', changes: true, in: ['game'],
    code: 'const me0 = await me.pos(); const h0 = await me.heading(); let hd = null; for (let k = 0; k < 12 && hd === null; k++) { const c = (h0 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 30 + 360) % 360, r = c * Math.PI / 180; let ok = true; for (const dz of [1, 3]) if ((await world.raycast([me0[0], me0[1], me0[2] + dz], [me0[0] - Math.sin(r) * 20, me0[1] + Math.cos(r) * 20, me0[2] + dz], { ignore: me })).hit) ok = false; if (ok) hd = c; } if (hd === null) throw new Error("no clear direction 20 m round the player: move somewhere open"); const ahead = d => [me0[0] - Math.sin(hd * Math.PI / 180) * d, me0[1] + Math.cos(hd * Math.PI / 180) * d, me0[2] - 0.4]; const clock = await game.clock(); let a = null; let r = null; let seated = false; try { a = await prefab.build({ name: "verify-pink-car", at: ahead(10), heading: hd, root: { vehicle: "emerus", hidden: true }, parts: [ { name: "block", model: "td_resi_wall_windows_a_3", scale: 0.25, against: "top", tint: 4, glow: "pink" }, { name: "tower", model: "ds_13_bglass02", scale: 0.2, offset: [0.6, 0, 0], against: "top", alpha: 200, glow: "pink" }, { name: "rear", model: "td_resi_wall_windows_b_3", scale: 0.2, against: "back", rot: [0, 0, 180] }, { name: "cones", model: "prop_am_flag_cone_castle_01a", ring: { count: 4, radius: 1.4 }, offset: [0, 0, 0.8], scale: 0.6 } ] }); r = a.report; log(r.state, r.reason); log(JSON.stringify(r.parts.map(p => ({ name: p.name, made: p.made, attached: p.attach && p.attach.attached, posErrorM: p.attach && p.attach.posErrorM, settings: p.settings && Object.fromEntries(Object.entries(p.settings).map(([k, v]) => [k, v.confirmed])) })))); await shot({ focus: a.root, distance: 7, height: 2.5, angleDeg: 150 }); await game.setClock(23, 0); await cam.steady(); await shot({ focus: a.root, distance: 6, height: 2, angleDeg: 200 }); await game.setClock(clock.hours, clock.minutes); await me.enter(a.root, "driver"); const at = await native.call("GET_PED_IN_VEHICLE_SEAT", a.root, -1); seated = !!at && (at.handle ?? at) === ((await me.ref()).handle ?? await me.ref()) && (await me.seat()) === -1; log("player at the wheel", seated, "(a player in a hidden vehicle stays visible)"); await shot({ focus: a.root, distance: 7, height: 2.5, angleDeg: 120 }); } finally { await game.setClock(clock.hours, clock.minutes).catch(() => {}); await me.leave().catch(() => {}); await sleep(1200); if (a) await a.delete({ includeRoot: true }); await me.teleport(me0).catch(() => {}); } log("pictures: day (brick-red block, blue glass tower, cone ring), night (the two glow lamps pink), and the player driving it"); return seated && !!r && r.made >= 10 && r.parts.every(p => !p.attach || p.attach.attached)' },
];
